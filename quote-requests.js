"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const REFERENCE = /^SAEL-(?:[A-F0-9]{24}|\d{8}-\d{5})$/;
const bishkekDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bishkek", year: "numeric", month: "2-digit", day: "2-digit"
});
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const UNIT_LABELS = {
  sample: { one: "проба", few: "пробы", many: "проб" },
  test: { one: "испытание", few: "испытания", many: "испытаний" },
  batch: { one: "партия", few: "партии", many: "партий" }, kg: "кг", hour: "ч"
};
const ruPlural = new Intl.PluralRules("ru");
const ruNumber = new Intl.NumberFormat("ru", { maximumFractionDigits: 3 });
function formatQuantity(quantity, unit) {
  const forms = UNIT_LABELS[unit];
  const label = typeof forms === "string" ? forms : forms[ruPlural.select(quantity)];
  return ruNumber.format(quantity) + " " + label;
}

class QuoteError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function selectedAnalyses(raw, content) {
  if (raw === undefined) return [];
  let items;
  try { items = JSON.parse(raw); }
  catch { throw new QuoteError(400, "quote_items_invalid"); }
  if (!Array.isArray(items) || items.length > 150) throw new QuoteError(400, "quote_items_invalid");
  const catalogue = new Map(content.priceEntries.filter(entry => entry.enabled !== false && entry.status !== "draft").map(entry => [entry.id, entry]));
  const seen = new Set();
  return items.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item) || typeof item.id !== "string" ||
        Object.keys(item).some(key => !["id", "quantity", "unit"].includes(key)) || seen.has(item.id)) {
      throw new QuoteError(400, "quote_items_invalid");
    }
    seen.add(item.id);
    const entry = catalogue.get(item.id);
    if (!entry) throw new QuoteError(409, "quote_catalogue_changed");
    const { quantity, unit } = item;
    if (typeof unit !== "string" || !Object.hasOwn(UNIT_LABELS, unit)) throw new QuoteError(400, "quote_unit_invalid");
    if (typeof quantity !== "number" || quantity <= 0 || quantity > 1000000 ||
        Number(quantity.toFixed(3)) !== quantity ||
        (!["kg", "hour"].includes(unit) && !Number.isInteger(quantity))) {
      throw new QuoteError(400, "quote_quantity_invalid");
    }
    const title = typeof entry.title === "string" ? entry.title : entry.title?.ru || entry.title?.en || entry.id;
    const category = content.categories?.ru?.[entry.category] || entry.category || "";
    return { id: entry.id, code: entry.code || "", title, category, quantity, unit };
  });
}

function quoteParameters(fields, content) {
  const urgency = fields.urgency ?? "standard";
  const language = fields.language ?? "ru";
  if (urgency !== "standard" && urgency !== "urgent") throw new QuoteError(400, "urgency_invalid");
  if (!["ru", "kg", "en"].includes(language)) throw new QuoteError(400, "language_invalid");
  if (fields.request_key !== undefined && !UUID.test(fields.request_key)) throw new QuoteError(400, "request_key_invalid");
  if (fields.quote_items !== undefined) {
    if (fields.deadline) {
      const date = new Date(fields.deadline + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.deadline) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== fields.deadline) {
        throw new QuoteError(400, "deadline_invalid");
      }
    }
    if (fields.sample_count && (!/^\d+$/.test(fields.sample_count) || !Number.isSafeInteger(Number(fields.sample_count)) || Number(fields.sample_count) < 1)) {
      throw new QuoteError(400, "sample_count_invalid");
    }
  }
  return { urgency, language, quote_items: selectedAnalyses(fields.quote_items, content) };
}

const sha = data => crypto.createHash("sha256").update(data).digest("hex");
async function readJson(file) { return JSON.parse(await fs.readFile(file, "utf8")); }

const MAILBOX = /^[a-z\d!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z\d!#$%&'*+\/=?^_`{|}~-]+)*@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/i;
const QUOTE_STAGES = ["new", "in_progress", "proposal_sent", "closed"];
function normalizeQuoteStage(value) {
  if (QUOTE_STAGES.includes(value)) return value;
  if (["processing", "working", "active"].includes(value)) return "in_progress";
  if (["quoted", "sent"].includes(value)) return "proposal_sent";
  if (["completed", "done"].includes(value)) return "closed";
  return "new";
}
function recipients(items, required = true) {
  if (!Array.isArray(items) || items.length > 20) throw new QuoteError(400, "quote_recipient_count");
  const seen = new Set();
  const rows = items.map(item => {
    const email = typeof item?.email === "string" ? item.email.trim() : "";
    if (email.length > 254 || /[\r\n]/.test(item?.email) || !MAILBOX.test(email) || typeof item.enabled !== "boolean") {
      throw new QuoteError(400, "quote_recipient_invalid");
    }
    const key = email.toLowerCase();
    if (seen.has(key)) throw new QuoteError(400, "quote_recipient_duplicate");
    seen.add(key);
    return { email, enabled: item.enabled };
  });
  if (required && !rows.some(row => row.enabled)) throw new QuoteError(400, "quote_recipient_required");
  return rows;
}

async function latestRevision(dir) {
  let names;
  try { names = await fs.readdir(dir); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  const last = names.filter(name => /^\d{10}\.json$/.test(name)).sort().pop();
  return last ? readJson(path.join(dir, last)) : null;
}

// One immutable, complete file per edit retains the actor and time. Linking
// is the cross-process compare-and-swap, including after an application restart.
async function saveRevision(dir, expected, changes, actor, updatedAt) {
  if (!Number.isSafeInteger(expected) || expected < 0 || expected >= 9999999999) throw new QuoteError(400, "invalid_revision");
  if (((await latestRevision(dir))?.revision || 0) !== expected) throw new QuoteError(409, "quote_revision_conflict");
  const record = { ...changes, revision: expected + 1, updatedAt, updatedBy: actor };
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, ".edit-" + crypto.randomUUID());
  await fs.writeFile(temp, JSON.stringify(record), { flag: "wx", mode: 0o600 });
  try { await fs.link(temp, path.join(dir, String(record.revision).padStart(10, "0") + ".json")); }
  catch (error) {
    if (error.code === "EEXIST") throw new QuoteError(409, "quote_revision_conflict");
    throw error;
  } finally { await fs.unlink(temp); }
  return record;
}

function createQuoteStore(dataDir, now = () => new Date()) {
  const base = path.join(dataDir, "quote-requests");
  const keys = path.join(base, ".keys");
  function directory(reference) {
    if (!REFERENCE.test(reference)) throw new QuoteError(404, "quote_not_found");
    return path.join(base, reference);
  }
  async function notification(reference) {
    try { return await readJson(path.join(directory(reference), "notification.json")); }
    catch (error) { if (error.code === "ENOENT") return { delivery: "pending" }; throw error; }
  }
  const routingDir = path.join(base, ".routing");
  async function routing(defaultTo) {
    const stored = await latestRevision(routingDir);
    if (stored) return stored;
    const addresses = String(defaultTo || "").split(/[,;\s]+/).filter(Boolean);
    const defaults = [...new Map(addresses.map(email => [email.toLowerCase(), email])).values()];
    return { revision: 0, recipients: defaults.map(email => ({ email, enabled: true })) };
  }
  async function saveRouting(input, actor) {
    return saveRevision(routingDir, input.revision, { recipients: recipients(input.recipients) }, actor, now().toISOString());
  }
  async function saveWorkflow(reference, input, actor, options = {}) {
    const { workflow } = await detail(reference);
    if (!QUOTE_STAGES.includes(input.stage)) throw new QuoteError(400, "quote_stage_invalid");
    if (typeof input.note !== "string" || input.note.length > 3000) throw new QuoteError(400, "quote_note_invalid");
    const updates = { stage: input.stage, note: input.note.trim(), recipients: recipients(input.recipients, false) };
    if (options.stageConfirmed) updates.stageConfirmed = true;
    if (Object.hasOwn(workflow, "owner")) updates.owner = workflow.owner;
    if (workflow.firstResponseAt) {
      updates.firstResponseAt = workflow.firstResponseAt;
      updates.firstResponseChannel = workflow.firstResponseChannel;
    }
    return saveRevision(path.join(directory(reference), "workflow"), input.revision, updates, actor, now().toISOString());
  }
  async function detail(reference) {
    try {
      const { fingerprint, keyHash, ...record } = await readJson(path.join(directory(reference), "request.json"));
      const [mail, saved] = await Promise.all([notification(reference), latestRevision(path.join(directory(reference), "workflow"))]);
      const email = record.fields.email;
      const workflow = saved || { revision: 0, stage: "new", note: "", recipients: email ? [{ email, enabled: true }] : [] };
      return { ...record, delivery: mail.delivery, notifiedRecipients: mail.recipients || [], rejectedRecipients: mail.rejected || [], workflow };
    } catch (error) {
      if (error.code === "ENOENT") throw new QuoteError(404, "quote_not_found");
      throw error;
    }
  }

  const journalCache = new Map();
  async function journalRecord(reference) {
    const dir = directory(reference), workflowDir = path.join(dir, "workflow");
    let files = [];
    try { files = (await fs.readdir(workflowDir)).filter(name => /^\d{10}\.json$/.test(name)).sort(); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    const revision = files.length ? Number(files.at(-1).slice(0, 10)) : 0, cached = journalCache.get(reference);
    if (cached && cached.revision === revision) return cached;
    let record;
    try { record = await readJson(path.join(dir, "request.json")); }
    catch (error) { if (error.code === "ENOENT") throw new QuoteError(404, "quote_not_found"); throw error; }
    const receivedAt = record.receivedAt || null;
    const entry = { reference, fields: record.fields, receivedAt, revision, status: "new", statusAt: receivedAt,
      owner: null, assignedAt: null, firstResponseAt: null, firstResponseChannel: null, quotedAt: null, completedAt: null,
      updatedAt: receivedAt, history: [] };
    for (const filename of files) {
      const item = await readJson(path.join(workflowDir, filename)), status = normalizeQuoteStage(item.stage);
      const at = item.updatedAt || null, actor = item.updatedBy || "";
      if (at && item.firstResponseAt && !entry.firstResponseAt) {
        entry.firstResponseAt = item.firstResponseAt;
        entry.firstResponseChannel = item.firstResponseChannel || null;
        entry.history.push({ at: item.firstResponseAt, recordedAt: at, action: "responded", actor, channel: entry.firstResponseChannel });
      }
      if (Object.hasOwn(item, "owner") && (entry.owner?.id || null) !== (item.owner?.id || null)) {
        entry.owner = item.owner || null;
        entry.assignedAt = at;
        if (at) entry.history.push({ at, action: "assigned", actor, owner: entry.owner });
      }
      if (status !== entry.status || item.stageConfirmed) {
        entry.status = status;
        entry.statusAt = at;
        if (at) entry.history.push({ at, action: status === "proposal_sent" || status === "closed" ? status : "status_changed", status, actor });
        if (status === "proposal_sent" && at) {
          entry.quotedAt ||= at;
          if (!entry.firstResponseAt) { entry.firstResponseAt = at; entry.firstResponseChannel = "proposal"; }
        }
        entry.completedAt = status === "closed" ? at : null;
      }
      entry.updatedAt = at || entry.updatedAt;
    }
    if (journalCache.size >= 1000 && !journalCache.has(reference)) journalCache.delete(journalCache.keys().next().value);
    journalCache.set(reference, entry);
    return entry;
  }
  async function journalRecords() {
    let dirs;
    try { dirs = await fs.readdir(base, { withFileTypes: true }); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
    const refs = dirs.filter(dir => dir.isDirectory() && REFERENCE.test(dir.name));
    const records = [];
    for (let i = 0; i < refs.length; i += 24) {
      const batch = await Promise.all(refs.slice(i, i + 24).map(async dir => {
        try { return await journalRecord(dir.name); }
        catch (error) { if (error.code === "quote_not_found") return null; throw error; }
      }));
      records.push(...batch.filter(Boolean));
    }
    return records;
  }
  async function editJournal(reference, expected, change, actor) {
    const [{ workflow }, previous] = await Promise.all([detail(reference), journalRecord(reference)]);
    if (workflow.revision !== expected || previous.revision !== expected) throw new QuoteError(409, "inquiry_conflict");
    const at = now().toISOString();
    const accepting = previous.status === "new" && (change.owner || change.firstResponseChannel);
    const stage = change.status || (accepting ? "in_progress" : previous.status);
    const data = { stage, note: workflow.note || "", recipients: workflow.recipients };
    if (change.status) data.stageConfirmed = true;
    if (Object.hasOwn(change, "owner") || previous.assignedAt) data.owner = Object.hasOwn(change, "owner") ? change.owner : previous.owner;
    const channel = previous.firstResponseChannel || change.firstResponseChannel || (stage === "proposal_sent" ? "proposal" : null);
    if (previous.firstResponseAt || channel) {
      data.firstResponseAt = previous.firstResponseAt || change.respondedAt || at;
      data.firstResponseChannel = channel;
    }
    try { await saveRevision(path.join(directory(reference), "workflow"), expected, data, actor, at); }
    catch (error) { if (error.code === "quote_revision_conflict") throw new QuoteError(409, "inquiry_conflict"); throw error; }
    return journalRecord(reference);
  }
  async function discussionJournal(reference, receipt) {
    const fields = await discussionDetails(reference, receipt);
    const { owner, assignedAt, status, statusAt, firstResponseAt, firstResponseChannel, quotedAt, completedAt } = await journalRecord(reference);
    return { fields, owner, assignedAt, status, statusAt, firstResponseAt, firstResponseChannel, quotedAt, completedAt };
  }

  async function nextNumber() {
    const receivedAt = now().toISOString();
    const day = bishkekDay.format(new Date(receivedAt)).replaceAll("-", "");
    const prefix = "SAEL-" + day + "-";
    let first = 1;
    for (const entry of await fs.readdir(base, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith(prefix) && REFERENCE.test(entry.name)) {
        first = Math.max(first, Number(entry.name.slice(prefix.length)) + 1);
      }
    }
    return { prefix, first, receivedAt };
  }

  // All workers and later retries start at the same slot, even across midnight.
  // A hard link publishes the complete proposal without overwriting an earlier one.
  async function numberForKey(keyHash, temp) {
    if (!keyHash) return nextNumber();
    const keyFile = path.join(keys, keyHash);
    try { return await readJson(keyFile); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    await fs.mkdir(keys, { recursive: true, mode: 0o700 });
    const proposed = await nextNumber();
    const staged = path.join(temp, "proposal");
    await fs.writeFile(staged, JSON.stringify(proposed), { mode: 0o600 });
    try {
      await fs.link(staged, keyFile);
      return proposed;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      return readJson(keyFile);
    } finally { await fs.unlink(staged); }
  }

  async function accept(fields, upload, key) {
    const keyHash = key ? sha(key.toLowerCase()) : null;
    const attachment = upload ? { filename: upload.filename, mime: upload.mime, size: upload.size } : null;
    const choices = fields.quote_items.map(({ id, quantity, unit }) => ({ id, quantity, unit }));
    const fingerprint = sha(JSON.stringify([{ ...fields, quote_items: choices }, attachment, upload ? sha(upload.content) : null]));
    if (keyHash) {
      // A browser may retry a submission originally accepted by the old version.
      const legacy = "SAEL-" + keyHash.slice(0, 24).toUpperCase();
      try {
        const old = await readJson(path.join(directory(legacy), "request.json"));
        if (old.fingerprint !== fingerprint) throw new QuoteError(409, "quote_key_conflict");
        return { reference: legacy, created: false };
      } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    await fs.mkdir(base, { recursive: true, mode: 0o700 });
    const temp = await fs.mkdtemp(path.join(base, ".saving-"));
    try {
      const { prefix, first, receivedAt } = await numberForKey(keyHash, temp);
      if (upload) await fs.writeFile(path.join(temp, "attachment"), upload.content, { mode: 0o600 });
      for (let sequence = first; sequence <= 99999; sequence++) {
        const reference = prefix + String(sequence).padStart(5, "0");
        const destination = directory(reference);
        const record = { reference, receivedAt, fields, attachment, fingerprint, keyHash };
        await fs.writeFile(path.join(temp, "request.json"), JSON.stringify(record), { mode: 0o600 });
        try {
          await fs.rename(temp, destination);
          return { reference, created: true };
        } catch (error) {
          if (!["EEXIST", "ENOTEMPTY", "EPERM", "EACCES"].includes(error.code)) throw error;
          let previous;
          try { previous = await readJson(path.join(destination, "request.json")); }
          catch (readError) { if (readError.code === "ENOENT") throw error; throw readError; }
          if (keyHash && previous.keyHash === keyHash) {
            if (previous.fingerprint !== fingerprint) throw new QuoteError(409, "quote_key_conflict");
            return { reference, created: false };
          }
        }
      }
      throw new QuoteError(503, "quote_daily_limit");
    } finally {
      // Only leaf files in our freshly allocated staging directory can exist here.
      for (const leaf of ["attachment", "request.json", "proposal"]) {
        await fs.unlink(path.join(temp, leaf)).catch(error => { if (error.code !== "ENOENT") throw error; });
      }
      await fs.rmdir(temp).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
  }
  async function markDelivery(reference, delivery, recipients = [], rejected = []) {
    const dir = directory(reference);
    const temp = path.join(dir, ".notification-" + crypto.randomUUID());
    try {
      await fs.writeFile(temp, JSON.stringify({ delivery, recipients, rejected }), { flag: "wx", mode: 0o600 });
      await fs.rename(temp, path.join(dir, "notification.json"));
    } finally { await fs.unlink(temp).catch(error => { if (error.code !== "ENOENT") throw error; }); }
  }
  async function list(page) {
    let entries;
    try { entries = await fs.readdir(base, { withFileTypes: true }); }
    catch (error) { if (error.code === "ENOENT") return { requests: [], page, total: 0 }; throw error; }
    const ordered = [];
    const refs = entries.filter(entry => entry.isDirectory() && REFERENCE.test(entry.name));
    for (let start = 0; start < refs.length; start += 32) {
      ordered.push(...await Promise.all(refs.slice(start, start + 32).map(async ({ name }) => ({
        name, time: (await fs.stat(path.join(directory(name), "request.json"))).mtimeMs
      }))));
    }
    ordered.sort((a, b) => b.time - a.time || a.name.localeCompare(b.name));
    const requests = await Promise.all(ordered.slice((page - 1) * 50, page * 50).map(async ({ name }) => {
      const { reference, receivedAt, delivery, workflow, fields } = await detail(name);
      return { reference, receivedAt, delivery, stage: workflow.stage, company: fields.company, person: fields.person, urgency: fields.urgency };
    }));
    return { requests, page, total: refs.length };
  }
  async function download(reference) {
    const { attachment } = await detail(reference);
    if (!attachment) throw new QuoteError(404, "quote_attachment_not_found");
    return { ...attachment, data: await fs.readFile(path.join(directory(reference), "attachment")) };
  }
  async function discussionDetails(reference, receipt) {
    if (!UUID.test(receipt || "")) throw new QuoteError(404, "quote_not_found");
    let record;
    try { record = await readJson(path.join(directory(reference), "request.json")); }
    catch (error) { if (error.code === "ENOENT") throw new QuoteError(404, "quote_not_found"); throw error; }
    if (!record.keyHash || !crypto.timingSafeEqual(Buffer.from(sha(receipt.toLowerCase())), Buffer.from(record.keyHash))) {
      throw new QuoteError(404, "quote_not_found");
    }
    return record.fields;
  }
  function proposalFile(reference, version) {
    if (!UUID.test(version)) throw new QuoteError(404, "proposal_not_found");
    return path.join(directory(reference), "proposal-" + version + ".pdf");
  }
  async function saveProposal(reference, version, pdf) {
    const file = proposalFile(reference, version);
    try { await fs.writeFile(file, pdf, { flag: "wx", mode: 0o600 }); }
    catch (error) {
      if (error.code !== "EEXIST") await fs.unlink(file).catch(() => {});
      throw error;
    }
  }
  async function readProposal(reference, version) {
    return { filename: reference + ".pdf", data: await fs.readFile(proposalFile(reference, version)) };
  }
  return { accept, detail, list, download, markDelivery, routing, saveRouting, saveWorkflow,
    journalRecord, journalRecords, editJournal, discussionJournal, discussionDetails, saveProposal, readProposal, discardProposal: (ref, version) => fs.unlink(proposalFile(ref, version)) };
}

function quoteDownload(res, file) {
  const ascii = file.filename.replace(/[^a-zA-Z0-9._ -]/g, "_");
  res.setHeader("Content-Type", "application/octet-stream");
  const extendedName = ascii === file.filename ? "" : "; filename*=UTF-8''" + encodeURIComponent(file.filename).replace(/'/g, "%27");
  res.setHeader("Content-Disposition", 'attachment; filename="' + ascii + '"' + extendedName);
  res.setHeader("Content-Length", file.data.length);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(file.data);
}

module.exports = { QuoteError, quoteParameters, createQuoteStore, formatQuantity, quoteDownload, validateRecipients: recipients };
