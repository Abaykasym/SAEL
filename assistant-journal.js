"use strict";

const { createHash } = require("node:crypto");

function validTime(value) { return typeof value === "string" && Number.isFinite(Date.parse(value)); }
function byTime(a, b) { return Date.parse(a.at) - Date.parse(b.at); }
function person(value) { return typeof value === "string" ? value : value?.fullName || value?.name || value?.username || ""; }

function versioned(record) {
  const { version, ...fields } = record;
  return { ...fields, version: createHash("sha256").update(JSON.stringify(fields)).digest("hex") };
}
function finalize(record) {
  record.events = record.events.filter(event => validTime(event.at)).sort(byTime);
  const first = record.events.find(event => event.type === "responded");
  const quotes = record.events.filter(event => event.type === "proposal_sent");
  record.firstResponseAt = first?.at || null;
  record.firstResponseChannel = first?.channel || null;
  record.proposalSentAt = quotes[0]?.at || null;
  record.acceptedAt = record.events.find(event => event.type === "claimed")?.at || null;
  record.completedAt = record.status === "closed" ? record.events.findLast(event => event.type === "closed" && !event.reference)?.at || null : null;
  return versioned(record);
}

function journalRecord(chat, text, archived = false) {
  const messages = chat.messages || [], localized = text[chat.locale] || text.ru;
  const firstHandoff = messages.find(message => message.actor === "system" &&
    ([localized.waiting, localized.callback].includes(message.text) || /^(Обращение сохранено в службе поддержки|Кайрылууңуз SAEL колдоо кызматына|Your message has been saved for SAEL support)/.test(message.text)));
  const requestedAt = [chat.requestedAt, firstHandoff?.createdAt, chat.handoffConsentAt].filter(validTime).sort((a,b) => Date.parse(a) - Date.parse(b))[0];
  if (!requestedAt) return null;
  const index = firstHandoff ? messages.indexOf(firstHandoff) : messages.length;
  const question = messages.slice(0,index).findLast(msg => msg.actor === "user" && Date.parse(msg.createdAt) <= Date.parse(firstHandoff?.createdAt || requestedAt));
  const requestedVia = chat.requestedVia || (firstHandoff ? firstHandoff.text === localized.waiting ? "chat" : "offline" : null);
  const events = [{ type: "requested", at: requestedAt }];
  const proposals = [], linkTimes = { ...(chat.quoteLinkTimes || {}) }, custom = chat.inquiryEvents || [];
  for (const msg of messages) {
    if (!validTime(msg.createdAt)) continue;
    if (msg.actor === "staff" && Date.parse(msg.createdAt) >= Date.parse(requestedAt)) {
      const actor = { actorId: msg.staffId || null, actorName: msg.staffName || "" };
      const proposal = msg.proposal;
      if (proposal?.reference && proposal?.version) {
        proposals.push({ reference: proposal.reference, version: proposal.version, sentAt: msg.createdAt });
        events.push({ type: "responded", at: msg.createdAt, channel: "proposal", reference: proposal.reference, ...actor },
          { type: "proposal_sent", at: msg.createdAt, reference: proposal.reference, version: proposal.version, ...actor });
      } else events.push({ type: "responded", at: msg.createdAt, channel: "chat", ...actor });
    }
    if (msg.actor === "system" && msg.text === localized.active && !msg.journalEvent) events.push({ type: "claimed", at: msg.createdAt });
    if (msg.actor === "system" && msg.text === localized.closed && !msg.journalEvent) events.push({ type: "closed", at: msg.createdAt });
  }
  for (const reference of chat.quotes || []) {
    if (!validTime(linkTimes[reference])) {
      const link = messages.find(msg => msg.actor === "user" && (
        msg.text === "Прошу подготовить коммерческое предложение по заявке " + reference + "." ||
        msg.text === "Өтүнмө боюнча коммерциялык сунуш даярдап бериңиз — " + reference + "." ||
        msg.text === "Please prepare a quotation for request " + reference + "."));
      if (validTime(link?.createdAt)) linkTimes[reference] = link.createdAt;
    }
    if (linkTimes[reference]) events.push({ type: "quote_linked", reference, at: linkTimes[reference] });
  }
  events.push(...custom);
  const assignment = events.filter(e => e.type === "claimed" || e.type === "assigned").sort(byTime).at(-1);
  const contact = chat.contact || {};
  return finalize({
    id: chat.id, requestedAt, requestedVia,
    subject: archived ? "" : String(chat.inquirySubject || question?.text || "").slice(0, 240),
    contact: archived ? null : { name: contact.name || "", email: contact.email || "", phone: contact.phone || "" },
    quotes: [...(chat.quotes || [])], linkTimes, proposals,
    assignedTo: chat.assignedTo || null, assignedName: chat.assignedName || "",
    assignedAt: chat.journalAssignedAt || (chat.assignedTo ? assignment?.at : null) || null,
    status: chat.status, updatedAt: chat.updatedAt, archived,
    journalEdits: structuredClone(chat.journalEdits || {}), events
  });
}

function applyEdit(record, input, now, fail) {
  if (record.version !== input.expectedVersion) fail(409, "inquiry_conflict");
  const reference = input.reference || null;
  if (reference && !record.quotes.includes(reference)) fail(404, "not_found");
  const key = reference || "chat", scoped = reference ? { reference } : {};
  const edits = record.journalEdits[key] || {};
  const added = [];
  const track = (type, data) => added.push({ type, at: now, actorName: person(input.actor), actorId: input.actor?.id || null, ...scoped, ...data });
  let clearClaim = false;
  if (Object.hasOwn(input, "owner") && (record.assignedTo || null) !== (input.owner?.id || null)) {
    record.assignedTo = input.owner?.id || null; record.assignedName = input.owner?.name || ""; record.assignedAt = now;
    // Ownership spans the thread even if the operator was assigned from a linked quotation.
    added.push({ type: "assigned", at: now, actorName: person(input.actor), actorId: input.actor?.id || null,
      assigneeId: record.assignedTo, assigneeName: record.assignedName });
    clearClaim = record.status === "active";
  }
  if (clearClaim) record.status = record.requestedVia === "offline" ? "callback" : "waiting";
  if (input.status) {
    edits.status = input.status; edits.statusAt = now;
    track("status_changed", { status: input.status });
    if (input.status === "proposal_sent" && !edits.quotedAt) {
      edits.quotedAt = now;
      track("proposal_sent", { channel: "proposal" });
    }
    if (input.status === "closed") {
      edits.completedAt = now; track("closed", {});
      if (!reference) record.status = "closed";
    } else {
      edits.completedAt = null;
      if (!reference && record.status === "closed") record.status = record.requestedVia === "offline" ? "callback" : "waiting";
    }
  }
  const channel = input.firstResponseChannel || (input.status === "proposal_sent" ? "proposal" : null);
  if (channel && !edits.firstResponseAt) {
    const reported = input.respondedAt || now;
    const start = reference ? Date.parse(record.linkTimes[reference] || record.requestedAt) : Date.parse(record.requestedAt);
    const prior = record.events.find(event => event.type === "responded" && Date.parse(event.at) >= start &&
      (!reference || !event.reference || event.reference === reference));
    if (!prior || Date.parse(reported) < Date.parse(prior.at)) {
      edits.firstResponseAt = reported; edits.firstResponseChannel = channel;
      track("responded", { at: reported, recordedAt: now, channel });
    }
  }
  if (added.length) {
    if (Object.keys(edits).length) record.journalEdits[key] = edits;
    record.events.push(...added); record.updatedAt = now;
  }
  return { record: finalize(record), added };
}
module.exports = { journalRecord, applyEdit };
