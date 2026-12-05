"use strict";

const crypto = require("node:crypto");
const { QuoteError } = require("./quote-requests");
const stages = ["new", "in_progress", "proposal_sent", "closed"];
const sources = ["quote", "chat", "email"];
const localDay = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Bishkek",year:"numeric",month:"2-digit",day:"2-digit"});
function isDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && validDate(value + "T00:00:00Z")?.slice(0,10) === value;
}
const quoteId = /^quote:(SAEL-(?:[A-F0-9]{24}|\d{8}-\d{5}))$/;
const chatId = /^chat:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const compareDate = (a, b) => (a || "").localeCompare(b || "");
function validDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}
function earliest(...dates) { return dates.filter(Boolean).sort(compareDate)[0] || null; }
function latest(...dates) { return dates.filter(Boolean).sort(compareDate).at(-1) || null; }
function fail(status, code) { throw new QuoteError(status, code); }
function revisionFor(id, quote, chat) {
  return crypto.createHash("sha256").update(JSON.stringify([id, quote?.revision ?? null, chat?.version ?? null])).digest("hex");
}

function project(quote, chat) {
  const reference = quote?.reference || null, conversationId = chat?.id || null;
  const id = reference ? "quote:" + reference : "chat:" + conversationId;
  const receivedAt = validDate(quote?.receivedAt || chat?.requestedAt);
  const linkedAt = reference ? latest(receivedAt, validDate(chat?.linkTimes?.[reference])) : receivedAt;
  const type = reference ? "quote" : chat.requestedVia === "offline" ? "email" : "chat";
  const changes = chat?.journalEdits?.[reference || "chat"];
  const fields = quote?.fields || {}, contact = chat?.contact || {};
  const history = [], seen = new Set();
  function event(date, action, actor, extra = {}) {
    const at = validDate(date);
    if (!at) return;
    const key = JSON.stringify([at, action, extra.status || "", extra.channel || "", actor || ""]);
    if (seen.has(key)) return;
    seen.add(key);
    history.push({ at, action, actor: actor || "", ...extra });
  }
  event(receivedAt, "received");
  for (const row of quote?.history || []) event(row.at, row.action, row.actor, {
    ...(row.status ? { status: row.status } : {}), ...(row.channel ? { channel: row.channel } : {}),
    ...(row.recordedAt ? { recordedAt: row.recordedAt } : {}), ...(Object.hasOwn(row, "owner") ? { owner: row.owner } : {})
  });
  if (quote?.firstResponseAt && !history.some(e => e.action === "responded" && e.at === quote.firstResponseAt)) {
    event(quote.firstResponseAt, "responded", "", { channel: quote.firstResponseChannel });
  }
  const chatEvents = chat?.events || [];
  for (const row of chatEvents) {
    if (row.reference && row.reference !== reference) continue;
    if (reference && !row.reference && (!validDate(row.at) || (linkedAt && validDate(row.at) < linkedAt))) continue;
    if (row.type === "requested" || row.type === "quote_linked") continue;
    if (!["assigned", "claimed", "responded", "proposal_sent", "closed", "status_changed"].includes(row.type)) continue;
    event(row.at, row.type, row.actorName, {
      ...(row.status ? { status: row.status } : {}), ...(row.channel ? { channel: row.channel } : {}),
      ...(row.recordedAt ? { recordedAt: row.recordedAt } : {}), ...(row.type === "assigned" || row.type === "claimed" ? { owner: row.assigneeId ? {id: row.assigneeId, name: row.assigneeName || ""} : null } : {})
    });
  }
  if (changes?.status && changes.statusAt && !history.some(e => e.at === changes.statusAt && e.status === changes.status)) {
    event(changes.statusAt, "status_changed", "", { status: changes.status });
  }
  if (changes?.firstResponseAt && !history.some(e => e.at === changes.firstResponseAt && e.action === "responded")) {
    event(changes.firstResponseAt, "responded", "", { channel: changes.firstResponseChannel || null });
  }
  // Older records may contain immutable timestamps without a dedicated event.
  if (!reference && chat?.firstResponseAt && !history.some(e => e.action === "responded" && e.at === chat.firstResponseAt)) {
    event(chat.firstResponseAt, "responded", "", { channel: chat.firstResponseChannel || null });
  }
  for (const proposal of chat?.proposals || []) {
    if (proposal.reference !== reference || !proposal.sentAt || history.some(e => e.action === "proposal_sent" && e.at === proposal.sentAt)) continue;
    event(proposal.sentAt, "proposal_sent", "", { channel: "proposal" });
  }
  history.sort((a, b) => compareDate(a.at, b.at));
  let status = "new", firstResponseAt = null, firstResponseChannel = null;
  let quotedAt = null, completedAt = null;
  for (const row of history) {
    if (row.action === "status_changed" && stages.includes(row.status)) status = row.status;
    else if (row.action === "closed") status = "closed";
    else if (row.action === "proposal_sent") status = "proposal_sent";
    else if ((row.action === "claimed" || (row.action === "assigned" && row.owner) || row.action === "responded") && status === "new") status = "in_progress";
    if (row.action === "proposal_sent" || row.status === "proposal_sent") quotedAt ||= row.at;
    if (row.action === "closed" || row.status === "closed") completedAt = row.at;
    if (!firstResponseAt && (row.action === "responded" || row.action === "proposal_sent" || row.status === "proposal_sent")) {
      firstResponseAt = row.at;
      firstResponseChannel = row.channel || (row.action === "responded" ? "chat" : "proposal");
    }
  }
  if (!history.some(e => e.action !== "received")) {
    if (quote?.status) status = quote.status;
    else if (chat?.status === "closed") status = "closed";
    else if (chat?.status === "active") status = "in_progress";
  }
  // Never infer a response from a claim, a note, a close or the most recent edit.
  quotedAt = earliest(quotedAt, validDate(quote?.quotedAt), validDate(changes?.quotedAt));
  completedAt = status === "closed" ? latest(completedAt, validDate(quote?.completedAt), validDate(changes?.completedAt)) : null;
  const hasChatAssignment = chat && (chat.assignedAt || chat.assignedTo);
  const owner = hasChatAssignment
    ? (chat.assignedTo ? { id: chat.assignedTo, name: chat.assignedName || "" } : null) : quote?.owner || null;
  const subject = reference ? (fields.research || fields.quote_items?.map(row => row.title || row.code).filter(Boolean).join(", ") || fields.comment || "")
    : chat?.subject || "";
  const updatedAt = latest(receivedAt, validDate(quote?.updatedAt), validDate(chat?.updatedAt), history.at(-1)?.at);
  const item = { id, type, status, reference, conversationId, owner, company: fields.company || "",
    person: fields.person || contact.name || "", email: fields.email || contact.email || "", phone: fields.phone || contact.phone || "",
    subject: String(subject).slice(0, 600), receivedAt, firstResponseAt, firstResponseChannel, quotedAt, completedAt,
    responseSeconds: firstResponseAt && receivedAt && firstResponseAt >= receivedAt ? Math.floor((Date.parse(firstResponseAt) - Date.parse(receivedAt)) / 1000) : null,
    updatedAt, revision: revisionFor(id, quote, chat) };
  return { item, history, quote, chat };
}

function createInquiryJournal({ quoteStore, assistant, cms }) {
  async function record(id) {
    const quotes = quoteId.exec(id), chats = chatId.exec(id);
    if (!quotes && !chats) fail(404, "inquiry_not_found");
    const all = await assistant.journalRecords();
    if (quotes) {
      const ref = quotes[1], quote = await quoteStore.journalRecord(ref);
      return project(quote, all.find(row => row.quotes?.includes(ref)));
    }
    const chat = all.find(row => row.id === chats[1]);
    if (!chat || chat.quotes?.length) fail(404, "inquiry_not_found");
    return project(null, chat);
  }
  async function detail(id) {
    const [{item, history}, owners] = await Promise.all([record(id), cms.journalOwners()]);
    return { item, history, owners };
  }
  async function list(params) {
    const page = Number(params.get("page") || 1), pageSize = 50;
    const status = params.get("status") || "", type = params.get("type") || "";
    const ownerId = params.get("ownerId") || "", query = (params.get("q") || "").trim().toLowerCase();
    const from = params.get("from") || "", to = params.get("to") || "";
    if ((from && !isDay(from)) || (to && !isDay(to)) || (from && to && from > to)) fail(400, "inquiry_filter_invalid");
    if (!Number.isSafeInteger(page) || page < 1 || (status && !stages.includes(status))
      || (type && !sources.includes(type)) || ownerId.length > 100 || query.length > 300) fail(400, "inquiry_filter_invalid");
    const [quotes, chats, owners] = await Promise.all([quoteStore.journalRecords(), assistant.journalRecords(), cms.journalOwners()]);
    const byRef = new Map();
    for (const chat of chats) for (const ref of chat.quotes || []) byRef.set(ref, chat);
    const rows = quotes.map(quote => project(quote, byRef.get(quote.reference)).item);
    for (const chat of chats) if (!chat.quotes?.length) rows.push(project(null, chat).item);
    const inPeriod = row => {
      if (!from && !to) return true;
      if (!row.receivedAt) return false;
      const day = localDay.format(new Date(row.receivedAt));
      return (!from || day >= from) && (!to || day <= to);
    };
    const matched = rows.filter(row => inPeriod(row) && (!type || row.type === type)
      && (!ownerId || (row.owner?.id || "unassigned") === ownerId)
      && (!query || [row.reference, row.id, row.subject, row.company, row.person, row.email, row.phone, row.owner?.name].filter(Boolean).join(" ").toLowerCase().includes(query)));
    const counts = Object.fromEntries(stages.map(value => [value, 0]));
    for (const row of matched) counts[row.status]++;
    const selected = matched.filter(row => !status || row.status === status)
      .sort((a,b) => compareDate(b.receivedAt, a.receivedAt) || a.id.localeCompare(b.id));
    const samples = selected.map(row => row.responseSeconds).filter(Number.isFinite).sort((a,b) => a-b);
    const answered = selected.filter(row => row.firstResponseAt).length, n = samples.length, half = Math.floor(n/2);
    const metrics = { answered, awaitingFirstReply: selected.length - answered,
      medianResponseSeconds: n ? (n % 2 ? samples[half] : Math.round((samples[half-1] + samples[half])/2)) : null,
      averageResponseSeconds: n ? Math.round(samples.reduce((sum, x) => sum + x, 0)/n) : null };
    return { items: selected.slice((page - 1)*pageSize, page*pageSize), page, pageSize, total:selected.length, counts, metrics, owners };
  }
  async function update(id, input, actor) {
    if (typeof input.revision !== "string" || Object.keys(input).length < 2
      || Object.keys(input).some(k => !["revision","status","ownerId","firstResponseChannel","respondedAt"].includes(k))
      || (input.status !== undefined && !stages.includes(input.status))
      || (input.firstResponseChannel !== undefined && !["phone","email"].includes(input.firstResponseChannel))) fail(400, "inquiry_update_invalid");
    const data = await record(id);
    if (input.revision !== data.item.revision) fail(409, "inquiry_conflict");
    const change = {};
    if (input.respondedAt !== undefined) {
      if (!input.firstResponseChannel || typeof input.respondedAt !== "string"
        || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(input.respondedAt)
        || !validDate(input.respondedAt) || validDate(input.respondedAt).slice(0,19) !== input.respondedAt.slice(0,19) || !data.item.receivedAt
        || Date.parse(input.respondedAt) < Date.parse(data.item.receivedAt) || Date.parse(input.respondedAt) > Date.now()) fail(400, "inquiry_response_time_invalid");
      if (!data.item.firstResponseAt) change.respondedAt = validDate(input.respondedAt);
    }
    if (input.status && input.status !== data.item.status) change.status = input.status;
    if (input.firstResponseChannel && !data.item.firstResponseAt) change.firstResponseChannel = input.firstResponseChannel;
    if (Object.hasOwn(input,"ownerId") && input.ownerId !== (data.item.owner?.id || null)) {
      const owner = input.ownerId === null ? null : (await cms.journalOwners()).find(row => row.id === input.ownerId);
      if (owner === undefined) fail(400, "owner_invalid");
      change.owner = owner;
    }
    if (!Object.keys(change).length) return { item: data.item };
    async function validateOwner() {
      if (change.owner && !(await cms.journalOwners()).some(owner => owner.id === change.owner.id)) fail(400, "owner_invalid");
    }
    if (data.chat) {
      const beforeCommit = async () => {
        await validateOwner();
        if (data.quote && (await quoteStore.journalRecord(data.quote.reference)).revision !== data.quote.revision) fail(409,"inquiry_conflict");
      };
      await assistant.editJournalConversation(data.chat.id, {reference: data.quote?.reference || null,
        ...change, actor, expectedVersion:data.chat.version}, beforeCommit);
    } else {
      await assistant.editUnlinkedQuote(data.quote.reference, async () => {
        await validateOwner();
        return quoteStore.editJournal(data.quote.reference, data.quote.revision, change, actor.name);
      });
    }
    return { item: (await record(id)).item };
  }
  async function withQuoteStage(quote) {
    const {item} = await record("quote:" + quote.reference);
    return {...quote, workflow:{...quote.workflow, stage:item.status, journalRevision:item.revision}};
  }
  async function withQuoteListStages(page) {
    const chats = await assistant.journalRecords();
    const byRef = new Map();
    for (const chat of chats) for (const ref of chat.quotes || []) byRef.set(ref, chat);
    const requests = await Promise.all(page.requests.map(async row => {
      const quote = await quoteStore.journalRecord(row.reference);
      return {...row, stage:project(quote, byRef.get(row.reference)).item.status};
    }));
    return {...page, requests};
  }
  async function saveQuoteWorkflow(reference, input, actor) {
    const source = await record("quote:" + reference);
    if (input.journalRevision !== undefined && input.journalRevision !== source.item.revision) fail(409,"inquiry_conflict");
    const changed = input.stage !== source.item.status;
    const save = () => quoteStore.saveWorkflow(reference, {...input, stage: changed ? input.stage : source.quote.status},
      actor.name, {stageConfirmed: changed});
    const workflow = source.chat
      ? await assistant.withJournalLock(save, {id:source.chat.id, expectedVersion:source.chat.version})
      : await assistant.editUnlinkedQuote(reference, save);
    const { item } = await record("quote:" + reference);
    return {...workflow, stage:item.status, journalRevision:item.revision};
  }
  return { list, detail, update, withQuoteStage, withQuoteListStages, saveQuoteWorkflow };
}
module.exports = { createInquiryJournal };
