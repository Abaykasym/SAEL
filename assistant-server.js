"use strict";

const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const { siteImagePath } = require("./site-assets");
const { journalRecord, applyEdit } = require("./assistant-journal");
const { historyPage } = require("./assistant-history");
const { createDigest } = require("./assistant-digest");
const { quoteFileRoute, handleQuoteFile, handoffBrowserToken } = require("./quote-discussions");
const ID = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const MAX_MESSAGES = 80;
const BODY_LIMIT = 8192;
const PRESENCE_MS = 75000;
// Browsers can schedule timers in a background support tab only once per minute.
const SUPPORT_PRESENCE_MS = 150000;
const WAIT_MS = 120000;
const RETENTION_DAYS = Math.min(365, Math.max(1, Number(process.env.ASSISTANT_RETENTION_DAYS) || 30));
const CHAT_SESSION_COOKIE = "sael_chat_v1";
const CHAT_SESSION_MS = Math.min(RETENTION_DAYS, 30) * 86400000;
const MAX_CHAT_SESSIONS = 8;
const MESSAGES = {
  digest_recipients: "Укажите до 20 разных адресов электронной почты. Для включённой рассылки нужен хотя бы один адрес.",
  digest_conflict: "Настройки рассылки уже изменены. Загрузите актуальный список и повторите правку.",
  proposal_pdf_required: "Выберите готовое коммерческое предложение в формате PDF.",
  proposal_too_large: "Размер PDF превышает 10 МБ.",
  quote_link_conflict: "Эта заявка уже передана в другой диалог.",
  quote_contact_conflict: "У текущего диалога другой контакт. Начните новую беседу для этой заявки.",
  conversation_exists: "В этом браузере уже выбран другой диалог. Обновите окно чата.",
  not_found: "Диалог не найден или срок хранения истёк.", consent_required: "Подтвердите согласие на обработку данных диалога.",
  invalid_request: "Проверьте данные запроса.", request_too_large: "Сообщение слишком большое.", text_required: "Введите сообщение длиной до 1500 символов.",
  rate_limited: "Слишком много сообщений. Подождите немного и повторите.", assistant_disabled: "Помощник временно отключён. Свяжитесь с лабораторией напрямую.",
  conversation_closed: "Диалог завершён. Создайте новый диалог.", message_in_progress: "Предыдущее сообщение ещё обрабатывается.", conversation_limit: "Достигнут лимит сообщений диалога. Начните новый диалог.",
  contact_required: "Для обратной связи укажите email или телефон.", contact_invalid: "Проверьте имя, email и телефон.",
  staff_unavailable: "Для ответа включите статус присутствия в панели диалогов.", already_claimed: "Диалог уже принят другим сотрудником.",
  claim_required: "Сначала примите диалог в работу.", forbidden_origin: "Адрес запроса не совпадает с адресом сайта.",
  capacity_reached: "Сервис диалогов временно занят. Свяжитесь с лабораторией напрямую.", store_unavailable: "Сервис диалогов временно недоступен.",
  method_not_allowed: "Метод запроса не поддерживается."
};
const TEXT = {
  ru: { unavailable: "ИИ-помощник временно недоступен. Вы можете запросить связь со специалистом SAEL или отправить запрос на КП через форму сайта.", waiting: "Запрос передан в очередь. Сотрудник подключится после принятия диалога. Пока диалог не принят, ответ специалиста не гарантирован.", callback: "Сейчас живой оператор недоступен. Запрос на обратную связь сохранён; специалист рассмотрит его в рабочее время лаборатории.", active: "К диалогу подключился специалист SAEL.", closed: "Диалог завершён.", welcome: "Здравствуйте! Я ИИ-помощник SAEL. Помогу найти услугу и подготовить запрос. В рабочее время можно запросить подключение специалиста." },
  kg: { unavailable: "ИИ жардамчы убактылуу жеткиликсиз. SAEL адисине кайрылууну же сайттагы форма аркылуу коммерциялык сунушту сурасаңыз болот.", waiting: "Сурамыңыз кезекке коюлду. Кызматкер диалогду кабыл алгандан кийин кошулат. Кабыл алынганга чейин адистин жообу кепилденбейт.", callback: "Учурда оператор жеткиликсиз. Байланышуу сурамы сакталды; адис лабораториянын иш убактысында карап чыгат.", active: "Диалогго SAEL адиси кошулду.", closed: "Диалог аяктады.", welcome: "Саламатсызбы! Мен SAEL ИИ жардамчысымын. Кызматты таап, сурам даярдоого жардам берем. Иш убактысында адиске кошулууну сурасаңыз болот." },
  en: { unavailable: "The AI assistant is temporarily unavailable. You can request a SAEL specialist or use the website quotation form.", waiting: "Your request is queued. A specialist will join after accepting the conversation. A live reply is not guaranteed until it is accepted.", callback: "No live operator is available now. Your callback request has been saved for a specialist to review during laboratory working hours.", active: "A SAEL specialist has joined the conversation.", closed: "The conversation has ended.", welcome: "Hello! I am SAEL's AI assistant. I can help you find a service and prepare a request. During office hours you can request a specialist." }
};

class AssistantError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }
function fail(status, code) { throw new AssistantError(status, code); }
function hash(value) { return crypto.createHash("sha256").update(value).digest("hex"); }
function equal(a, b) { const aa = Buffer.from(String(a)), bb = Buffer.from(String(b)); return aa.length === bb.length && crypto.timingSafeEqual(aa, bb); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function plain(value, max) { return String(value || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max); }
function staffDisplayName(user) {
  const name = plain(user.fullName, 120).replace(/\s+/g, " ");
  if (!name || name.includes("@") || name.toLowerCase() === String(user.username || "").toLowerCase()) return "";
  return name;
}
function locale(value) { return ["ru", "kg", "en"].includes(value) ? value : "ru"; }
function translated(value, fallback, max = 1500) { return Object.fromEntries(["ru", "kg", "en"].map(lang => [lang, plain(typeof value === "string" ? value : value?.[lang] || fallback[lang], max)])); }
function sourceUrl(value) {
  if (typeof value !== "string" || value.length > 1200 || /[\u0000-\u0020\\<>"'`]/.test(value) || value.startsWith("//")) return "";
  if (value.startsWith("/") || /^(?:index|about|service|page)\.html(?:[?#]|$)/.test(value)) return value;
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : ""; } catch { return ""; }
}
let lastTimezone, lastDateFormat;
function clockFormat(timezone) {
  if (timezone !== lastTimezone) {
    lastDateFormat = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    lastTimezone = timezone;
  }
  return lastDateFormat;
}
function normalizeHours(input) {
  let timezone = typeof input?.timezone === "string" ? input.timezone : "Asia/Bishkek";
  try { clockFormat(timezone); } catch { timezone = "Asia/Bishkek"; }
  const weekdays = Array.isArray(input?.weekdays) ? [...new Set(input.weekdays.filter(day => Number.isInteger(day) && day >= 0 && day <= 6))] : [1, 2, 3, 4, 5];
  const valid = value => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  return { timezone, weekdays, start: valid(input?.start) ? input.start : "08:00", end: valid(input?.end) ? input.end : "17:00" };
}
function workingHours(hours, date) {
  const parts = Object.fromEntries(clockFormat(hours.timezone).formatToParts(date).map(part => [part.type, part.value]));
  const weekday = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday], current = parts.hour + ":" + parts.minute;
  return hours.weekdays.includes(weekday) && hours.start < hours.end && current >= hours.start && current < hours.end;
}

function createAssistant(options) {
  const dataDir = path.join(path.resolve(process.env.CMS_DATA_DIR || path.join(options.root, "data")), "assistant");
  const storeFile = path.join(dataDir, "conversations.json"), presenceFile = path.join(dataDir, "presence.json"), lockFile = path.join(dataDir, ".write-lock");
  const ready = fsp.mkdir(dataDir, { recursive: true, mode: 0o700 }); ready.catch(() => {});
  const limit = Math.min(1000, Math.max(10, Number(process.env.ASSISTANT_MAX_CONVERSATIONS) || 200));
  const buckets = new Map(); let queue = Promise.resolve();
  const time = () => { const value = options.now ? options.now() : Date.now(); return value instanceof Date ? value.getTime() : new Date(value).getTime(); };
  const stamp = () => new Date(time()).toISOString();
  async function read(file, fallback) { try { return JSON.parse(await fsp.readFile(file, "utf8")); } catch (error) { if (error.code === "ENOENT") return clone(fallback); fail(503, "store_unavailable"); } }
  async function atomic(file, data) {
    const encoded = JSON.stringify(data); if (Buffer.byteLength(encoded) > 32 * 1024 * 1024) fail(503, "capacity_reached");
    const temp = file + ".tmp-" + crypto.randomBytes(8).toString("hex"); let handle;
    try { handle = await fsp.open(temp, "wx", 0o600); await handle.writeFile(encoded); await handle.sync(); await handle.close(); handle = null; await fsp.rename(temp, file); }
    finally { if (handle) await handle.close().catch(() => {}); await fsp.unlink(temp).catch(() => {}); }
  }
  async function lock() {
    const start = Date.now();
    for (;;) {
      try { const handle = await fsp.open(lockFile, "wx", 0o600); await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() })); return async () => { await handle.close(); await fsp.unlink(lockFile).catch(() => {}); }; }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        try { const data = JSON.parse(await fsp.readFile(lockFile, "utf8")); if (Date.now() - data.at > 30000) { let alive = true; try { process.kill(data.pid, 0); } catch (e) { if (e.code === "ESRCH") alive = false; } if (!alive) await fsp.unlink(lockFile).catch(() => {}); } }
        catch { try { const stat = await fsp.stat(lockFile); if (Date.now() - stat.mtimeMs > 120000) await fsp.unlink(lockFile).catch(() => {}); } catch {} }
        if (Date.now() - start > 6000) fail(503, "store_unavailable");
        await new Promise(resolve => setTimeout(resolve, 30));
      }
    }
  }
  function serialized(fn) { const operation = queue.catch(() => {}).then(async () => { await ready; const release = await lock(); try { return await fn(); } finally { await release(); } }); queue = operation.catch(() => {}); return operation; }
  async function readStore() {
    const state = await read(storeFile, { schemaVersion: 1, conversations: [] });
    if (!Array.isArray(state.conversations)) fail(503, "store_unavailable");
    return state;
  }
  async function withStore(fn, write = true) {
    // Files are replaced atomically. Reading a current snapshot does not require a writer lock.
    if (!write) {
      const state = await readStore(), cutoff = time() - RETENTION_DAYS * 86400000;
      if (state.conversations.every(item => Date.parse(item.updatedAt) >= cutoff)) return fn(state);
    }
    return serialized(async () => {
      const state = await readStore();
      await retainState(state);
      const result = await fn(state);
      if (write) await atomic(storeFile, state);
      return result;
    });
  }
  const digest = createDigest({
    root: options.root, dataDir, read, atomic, serialized, time, fail, retentionDays: RETENTION_DAYS,
    snapshot: () => withStore(state => state.conversations, false),
    send: options.sendDigest, scheduled: options.digestScheduled === true
  });
  const archiveDir = path.join(dataDir, "journal-archive");
  const validId = new RegExp("^" + ID + "$");
  function archivePath(id) {
    if (!validId.test(id)) fail(404, "not_found");
    return path.join(archiveDir, id + ".json");
  }
  async function archiveSummaries() {
    const files = await fsp.readdir(archiveDir).catch(error => { if (error.code === "ENOENT") return []; throw error; });
    const ids = files.filter(file => file.endsWith(".json")).map(file => file.slice(0, -5)).filter(id => validId.test(id));
    const records = [];
    for (let i = 0; i < ids.length; i += 16) {
      records.push(...await Promise.all(ids.slice(i, i + 16).map(id => read(archivePath(id), null))));
    }
    return records.filter(Boolean);
  }
  async function retainState(state) {
    const cutoff = time() - RETENTION_DAYS * 86400000;
    const expired = state.conversations.filter(item => !(Date.parse(item.updatedAt) >= cutoff));
    if (!expired.length) return;
    for (const chat of expired) {
      const record = journalRecord(chat, TEXT, true);
      if (!record) continue;
      await fsp.mkdir(archiveDir, { recursive: true, mode: 0o700 });
      await atomic(archivePath(chat.id), record);
    }
    // A crash after the archive write is recoverable; remove a transcript only after its summary is durable.
    state.conversations = state.conversations.filter(item => Date.parse(item.updatedAt) >= cutoff);
    await atomic(storeFile, state);
  }
  async function journalRecords() {
    return withStore(async state => {
      const records = new Map((await archiveSummaries()).map(record => [record.id, record]));
      for (const chat of state.conversations) {
        const record = journalRecord(chat, TEXT);
        if (record) records.set(chat.id, record);
      }
      return [...records.values()];
    }, false);
  }
  function editUnlinkedQuote(reference, operation) {
    return serialized(async () => {
      const state = await readStore();
      if (state.conversations.some(chat => chat.quotes?.includes(reference)) ||
          (await archiveSummaries()).some(record => record.quotes.includes(reference))) fail(409, "inquiry_conflict");
      return operation();
    });
  }
  function withJournalLock(operation, guard) {
    return serialized(async () => {
      if (guard) {
        const state = await readStore(); await retainState(state);
        const chat = state.conversations.find(item => item.id === guard.id);
        const record = chat ? journalRecord(chat, TEXT) : await read(archivePath(guard.id), null);
        if (!record || record.version !== guard.expectedVersion) fail(409, "inquiry_conflict");
      }
      return operation();
    });
  }
  function editJournalConversation(id, input, beforeCommit) {
    return serialized(async () => {
      const state = await readStore();
      await retainState(state);
      const chat = state.conversations.find(item => item.id === id);
      const current = chat ? journalRecord(chat, TEXT) : await read(archivePath(id), null);
      if (!current) fail(404, "not_found");
      const now = stamp();
      if (input.respondedAt !== undefined) {
        if (!["phone","email"].includes(input.firstResponseChannel) || typeof input.respondedAt !== "string" || !Number.isFinite(Date.parse(input.respondedAt)) || Date.parse(input.respondedAt) > Date.parse(now)) fail(400, "inquiry_update_invalid");
        if (input.reference && !current.quotes.includes(input.reference)) fail(404, "not_found");
        const start = input.reference ? (await options.quoteStore.detail(input.reference)).receivedAt : current.requestedAt;
        if (Date.parse(input.respondedAt) < Date.parse(start)) fail(400, "inquiry_update_invalid");
        input = { ...input, respondedAt: new Date(input.respondedAt).toISOString() };
      }
      const { record, added } = applyEdit(current, input, now, fail);
      if (beforeCommit) await beforeCommit();
      if (!added.length) return record;
      if (!chat) { await atomic(archivePath(id), record); return record; }
      chat.assignedTo = record.assignedTo; chat.assignedName = record.assignedName; chat.journalAssignedAt = record.assignedAt;
      const closing = chat.status !== "closed" && record.status === "closed";
      chat.status = record.status; chat.updatedAt = record.updatedAt; chat.journalEdits = record.journalEdits;
      (chat.inquiryEvents ||= []).push(...added);
      if (closing) {
        delete chat.aiPending;
        if (chat.messages.length < MAX_MESSAGES) append(chat, "system", TEXT[chat.locale].closed, { journalEvent:true });
      }
      await atomic(storeFile, state);
      return journalRecord(chat, TEXT);
    });
  }
  function closeConversation(chat, user) {
    if (chat.status === "closed") return;
    chat.status = "closed"; chat.updatedAt = stamp(); delete chat.aiPending;
    (chat.inquiryEvents ||= []).push({ type: "closed", at: chat.updatedAt, actorId: user?.id || null, actorName: user ? staffDisplayName(user) || user.username || "" : "" });
    if (chat.messages.length < MAX_MESSAGES) append(chat, "system", TEXT[chat.locale].closed, { journalEvent:true });
  }
  function inheritQuote(chat, reference, saved) {
    if (!saved) return;
    const edits = {};
    for (const key of ["status", "statusAt", "firstResponseAt", "firstResponseChannel", "quotedAt", "completedAt"]) {
      if (saved[key]) edits[key] = saved[key];
    }
    if (Object.keys(edits).length) (chat.journalEdits ||= {})[reference] = edits;
    if (!chat.assignedTo && saved.owner?.id) {
      chat.assignedTo = saved.owner.id; chat.assignedName = saved.owner.name || ""; chat.journalAssignedAt = saved.assignedAt || stamp();
      (chat.inquiryEvents ||= []).push({ type:"assigned", at:chat.journalAssignedAt, assigneeId:chat.assignedTo, assigneeName:chat.assignedName });
    }
  }

  async function presence() {
    const state = await read(presenceFile, []);
    if (!Array.isArray(state)) fail(503, "store_unavailable");
    const active = state.filter(item => item.expiresAt > time());
    return active.length && options.filterLivePresence ? options.filterLivePresence(active) : active;
  }
  async function settings() {
    const snapshot = await options.getContent(), content = snapshot.content || snapshot, source = content.assistant || {};
    const config = {
      enabled: source.enabled === true,
      specialistEnabled: (source.specialistEnabled ?? source.enabled) === true,
      title: translated(source.title, { ru: "Помощник SAEL", kg: "SAEL жардамчысы", en: "SAEL assistant" }, 200),
      welcome: translated(source.welcome, Object.fromEntries(Object.entries(TEXT).map(([lang, value]) => [lang, value.welcome]))),
      avatar: siteImagePath(source.avatar),
      hours: normalizeHours(source.hours),
      phone: plain(content.settings?.phone, 80),
      email: plain(content.settings?.email, 254),
    };
    return { content, config };
  }
  async function availability(config, staffId) {
    const list = await presence(), isWorkingHours = workingHours(config.hours, new Date(time())), mine = staffId ? list.find(item => item.id === staffId && item.online) : null;
    const onlineIds = [...new Set(list.filter(item => item.online).map(item => item.id))];
    const onlineCount = config.specialistEnabled ? onlineIds.length : 0;
    const result = { isWorkingHours, onlineCount, staffOnline: onlineCount > 0, online: !!mine, available: onlineCount > 0 && !!mine, expiresAt: mine?.expiresAt || null };
    Object.defineProperty(result, "onlineIds", { value: onlineIds });
    return result;
  }
  function trustedProxy(req) { const remote = String(req.socket.remoteAddress || "").replace(/^::ffff:/, ""); return String(process.env.CMS_TRUST_PROXY_IPS || process.env.TRUST_PROXY_IPS || "").split(",").map(value => value.trim()).includes(remote); }
  function ip(req) { const supplied = String(req.headers["x-real-ip"] || ""); return trustedProxy(req) && net.isIP(supplied) ? supplied : String(req.socket.remoteAddress || "unknown"); }
  function rate(key, count, window) {
    const now = time(); for (const [id, item] of buckets) if (item.expiresAt <= now) buckets.delete(id);
    const item = buckets.get(key) || { count: 0, expiresAt: now + window }; item.count++; buckets.set(key, item);
    if (item.count > count || buckets.size > 10000) fail(429, "rate_limited");
  }
  function secureRequest(req) {
    return !!req.socket.encrypted || (trustedProxy(req) && String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https");
  }
  function publicOrigin(req) {
    const supplied = String(req.headers.origin || ""); if (!supplied) fail(403, "forbidden_origin");
    let expected = process.env.PUBLIC_ORIGIN || process.env.CMS_PUBLIC_ORIGIN;
    if (!expected) expected = (secureRequest(req) ? "https://" : "http://") + String(req.headers.host || "");
    try { if (new URL(expected).origin !== supplied) fail(403, "forbidden_origin"); } catch (error) { if (error instanceof AssistantError) throw error; fail(403, "forbidden_origin"); }
  }
  async function body(req) {
    if (!String(req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) fail(415, "invalid_request");
    if (Number(req.headers["content-length"]) > BODY_LIMIT) fail(413, "request_too_large");
    let bytes = 0; const chunks = [];
    try { for await (const chunk of req) { bytes += chunk.length; if (bytes > BODY_LIMIT) fail(413, "request_too_large"); chunks.push(chunk); } }
    catch (error) { if (error instanceof AssistantError) throw error; fail(400, "invalid_request"); }
    try { const value = JSON.parse(Buffer.concat(chunks).toString("utf8")); if (!value || Array.isArray(value) || typeof value !== "object") throw new Error(); return value; } catch { fail(400, "invalid_request"); }
  }
  function json(res, status, data) { const encoded = Buffer.from(JSON.stringify(data)); res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Content-Length", encoded.length); res.end(encoded); }
  function append(conversation, actor, text, extra = {}) {
    if (conversation.messages.length >= MAX_MESSAGES) fail(409, "conversation_limit");
    conversation.messages.push({ id: crypto.randomUUID(), actor, role: actor, text: plain(text, actor === "assistant" ? 4000 : 1500), createdAt: stamp(), ...extra }); conversation.updatedAt = stamp();
  }
  function visitorByToken(state, id, req) {
    const token = String(req.headers["x-chat-token"] || "");
    if (!/^[a-zA-Z0-9_-]{40,60}$/.test(token)) fail(404, "not_found");
    const conversation = state.conversations.find(item => item.id === id);
    if (!conversation || !equal(conversation.tokenHash, hash(token))) fail(404, "not_found");
    return conversation;
  }
  function chatCookie(req) {
    const values = String(req.headers.cookie || "").split(";").map(value => value.trim()).filter(value => value.startsWith(CHAT_SESSION_COOKIE + "="));
    if (values.length !== 1) return "";
    const token = values[0].slice(CHAT_SESSION_COOKIE.length + 1);
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : "";
  }
  function browserBinding(state, token) {
    if (!token) return null;
    const digest = hash(token), now = time();
    for (const conversation of state.conversations) {
      const session = conversation.browserSessions?.find(item => item.expiresAt > now && equal(item.hash, digest));
      if (session) return { conversation, session };
    }
    return null;
  }
  function attachBrowser(conversation, token = crypto.randomBytes(32).toString("base64url")) {
    const active = (conversation.browserSessions || []).filter(item => item.expiresAt > time()).slice(-(MAX_CHAT_SESSIONS - 1));
    active.push({ hash: hash(token), expiresAt: time() + CHAT_SESSION_MS });
    conversation.browserSessions = active;
    return token;
  }
  function sendChatCookie(req, res, token) {
    const configured = process.env.PUBLIC_ORIGIN || process.env.CMS_PUBLIC_ORIGIN || "";
    const secure = secureRequest(req) || configured.startsWith("https://") || process.env.NODE_ENV === "production";
    res.setHeader("Set-Cookie", CHAT_SESSION_COOKIE + "=" + token + "; Path=/api/assistant; HttpOnly; SameSite=Strict; Max-Age=" + Math.floor(CHAT_SESSION_MS / 1000) + (secure ? "; Secure" : ""));
  }
  function visitor(state, id, req) {
    if (req.headers["x-chat-token"] !== undefined) return visitorByToken(state, id, req);
    const binding = browserBinding(state, chatCookie(req));
    if (!binding || binding.session.forgotten || binding.conversation.id !== id) fail(404, "not_found");
    return binding.conversation;
  }
  function find(state, id) { const conversation = state.conversations.find(item => item.id === id); if (!conversation) fail(404, "not_found"); return conversation; }
  function sharedMessage(message) { const { staffId, requestHash, mailAccepted, proposalDigest, journalEvent, ...publicMessage } = message; return publicMessage; }
  function view(conversation, available, admin = false, summary = false) {
    const connected = conversation.status === "active" && available.onlineIds.includes(conversation.assignedTo);
    const result = { id: conversation.id, locale: conversation.locale, status: conversation.status, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt,  contact: conversation.contact || null, requestedAt: conversation.requestedAt || null, staffAvailable: available.staffOnline, staffConnected: connected, isWorkingHours: available.isWorkingHours, callbackSuggested: conversation.status === "callback" || (conversation.status === "active" && !connected) || (conversation.status === "waiting" && (!available.staffOnline || time() - Date.parse(conversation.requestedAt) >= WAIT_MS)), needsHuman: !!conversation.needsHuman, mode: conversation.mode || "knowledge" };
    if (conversation.quotes?.length) result.quotes = conversation.quotes;
    if (summary) {
      result.messageCount = conversation.messages.length;
      result.lastMessage = result.messageCount ? sharedMessage(conversation.messages.at(-1)) : null;
      const visitorMessage = conversation.messages.findLast(message => message.actor === "user");
      result.lastVisitorId = visitorMessage?.id || null;
      result.lastVisitorAt = visitorMessage?.createdAt || null;
    } else result.messages = conversation.messages.map(sharedMessage);
    if (admin) { result.assignedOnline = available.onlineIds.includes(conversation.assignedTo); result.assignedTo = conversation.assignedTo || null; result.assignedName = conversation.assignedName || ""; result.notificationSent = !!conversation.notificationSent; }
    return result;
  }
  async function audit(event, conversationId, actorId) {
    const file = path.join(dataDir, "audit.jsonl");
    try { const stat = await fsp.stat(file).catch(() => null); if (stat?.size > 2 * 1024 * 1024) await fsp.rename(file, path.join(dataDir, "audit.previous.jsonl")); await fsp.appendFile(file, JSON.stringify({ at: stamp(), event, conversationId, actorId: actorId || null }) + "\n", { mode: 0o600 }); } catch { console.error("assistant_audit_write_failed"); }
  }
  function handoffContact(input, available) {
    if (input.consent !== true) fail(400, "consent_required");
    if (input.contactMode !== undefined && !["chat", "email"].includes(input.contactMode)) fail(400, "invalid_request");
    if (typeof input.name !== "string" || input.name.length > 120 ||
        (input.email !== undefined && (typeof input.email !== "string" || input.email.length > 254)) ||
        (input.phone !== undefined && (typeof input.phone !== "string" || input.phone.length > 80))) fail(400, "contact_invalid");
    const name = plain(input.name, 120).replace(/[\r\n\t]/g, " "), email = plain(input.email, 254), phone = plain(input.phone, 80).replace(/[\r\n\t]/g, " ");
    if (!name || (email && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(email)) || (phone && phone.replace(/\D/g, "").length < 5)) fail(400, "contact_invalid");
    if (input.contactMode === "email" || (input.contactMode === "chat" && !available.staffOnline)) {
      if (!email) fail(400, "contact_required");
    } else if (!available.staffOnline && !email && !phone) fail(400, "contact_required");
    return { name, email, phone, consentAt: stamp() };
  }
  function emailRequest(input, contact, lang) {
    if (input.contactMode !== "email") return null;
    if (typeof input.text !== "string" || !plain(input.text, 1500) || input.text.length > 1500) fail(400, "text_required");
    return firstRequestKey(input, contact, lang, "email");
  }
  function firstRequestKey(input, contact, lang, channel) {
    if (input.clientRequestId !== undefined && (typeof input.clientRequestId !== "string" || !/^[A-Za-z0-9_-]{32,100}$/.test(input.clientRequestId))) fail(400, "invalid_request");
    const nonce = input.clientRequestId || crypto.randomBytes(32).toString("base64url");
    // Keep existing email receipts compatible. A live request uses its own domain and exact original payload.
    const scope = [nonce, lang, contact.name, contact.email, contact.phone, input.text];
    if (channel === "chat") scope.unshift("direct-chat-v1");
    const token = crypto.createHash("sha256").update(JSON.stringify(scope)).digest("base64url");
    return { token, requestHash: hash(token) };
  }
  function referToStaff(conversation, contact, available, email) {
    const previousRequest = conversation.requestedAt || conversation.handoffConsentAt;
    if (!previousRequest) conversation.requestedVia = email || !available.staffOnline ? "offline" : "chat";
    conversation.contact = contact;
    conversation.handoffConsentAt = contact.consentAt;
    conversation.requestedAt = previousRequest || contact.consentAt;
    delete conversation.aiPending;
    if (email || conversation.status !== "active") {
      const status = !email && available.staffOnline ? "waiting" : "callback";
      if (conversation.status !== status) {
        const emailSaved = {
          ru: "Обращение сохранено в службе поддержки SAEL. Специалист сможет ответить вам по электронной почте.",
          kg: "Кайрылууңуз SAEL колдоо кызматына сакталды. Адис сизге электрондук почта аркылуу жооп бере алат.",
          en: "Your message has been saved for SAEL support. A specialist can reply by email."
        };
        append(conversation, "system", email ? emailSaved[conversation.locale] : TEXT[conversation.locale][status]);
      }
      conversation.status = status;
    }
    conversation.updatedAt = stamp();
    const shouldNotify = !!email || !conversation.notificationAttemptedAt;
    if (shouldNotify) {
      conversation.notificationAttemptedAt = stamp();
      conversation.notificationSent = false;
      conversation.noticeId = email?.requestHash || crypto.randomUUID();
    }
    return shouldNotify;
  }
  async function sendHandoffNotice(conversation, available, content) {
    await audit("handoff_requested", conversation.id);
    if (typeof options.notify !== "function") return false;
    // The request is already in the operator's inbox. Mail failures must not undo it.
    const attempt = Promise.resolve().then(async () => {
      const result = await options.notify({ conversation: view(conversation, available, true), contact: conversation.contact, content });
      if (result?.sent !== true) return false;
      await withStore(state => {
        const current = state.conversations.find(item => item.id === conversation.id);
        if (current) {
          const message = current.messages.find(item => item.requestHash === conversation.noticeId);
          if (message) message.mailAccepted = true;
          if (current.noticeId === conversation.noticeId) current.notificationSent = true;
        }
      });
      return true;
    }).catch(() => { console.error("assistant_notification_failed"); return false; });
    let timer;
    try { return await Promise.race([attempt, new Promise(resolve => { timer = setTimeout(() => resolve(false), 1000); })]); }
    finally { clearTimeout(timer); }
  }
  async function aiReply(conversation, content, nonce) {
    let result;
    const abort = new AbortController(), timeout = setTimeout(() => abort.abort(), 20000); timeout.unref?.();
    try {
      if (typeof options.answer !== "function") throw new Error("not_configured");
      const history = conversation.messages.filter(item => ["user", "assistant"].includes(item.actor)).map(item => ({ actor: item.actor, role: item.actor, text: item.text }));
      const job = options.answer({ text: history.at(-1)?.text || "", locale: conversation.locale, conversation: { id: conversation.id, locale: conversation.locale, messages: history }, content, signal: abort.signal });
      result = await Promise.race([job, new Promise((_, reject) => abort.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true }))]);
    } catch { result = { text: TEXT[conversation.locale].unavailable, mode: "unavailable", needsHuman: true }; }
    finally { clearTimeout(timeout); }
    const text = plain(typeof result === "string" ? result : result?.text, 4000) || TEXT[conversation.locale].unavailable;
    const sources = Array.isArray(result?.sources) ? result.sources.slice(0, 5).map(item => ({ id: plain(item.id, 120), title: plain(item.title, 180), url: sourceUrl(item.url) })).filter(item => item.title && item.url) : [];
    return withStore(state => {
      const current = find(state, conversation.id); if (current.aiPending?.nonce !== nonce) return clone(current);
      delete current.aiPending;
      // A queued or claimed handoff always wins over an in-flight model response.
      if (current.status === "ai") { current.needsHuman = !!result?.needsHuman; current.mode = ["ai", "knowledge", "unavailable"].includes(result?.mode) ? result.mode : "ai"; append(current, "assistant", text, {sources,locale:locale(result?.locale || current.locale),mode:current.mode,needsHuman:current.needsHuman}); }
      return clone(current);
    });
  }
  async function operator(req, write, supportPortal) {
    if (typeof options.authorizeAdmin !== "function") fail(401, "unauthorized");
    const value = await options.authorizeAdmin(req, write, true), user = value?.user || value;
    if (!user?.id) fail(401, "unauthorized");
    const allowed = supportPortal ? user.role === "support" : ["admin", "assistant_manager"].includes(user.role);
    if (!allowed) fail(403, "forbidden_role");
    return user;
  }
  function visibleToOperator(conversation, user) {
    return user.role === "admin" || !!(conversation.handoffConsentAt || (conversation.requestedAt && conversation.contact?.consentAt));
  }
  function findForOperator(state, id, user) {
    const conversation = find(state, id);
    if (!visibleToOperator(conversation, user)) fail(404, "not_found");
    return conversation;
  }
  async function handle(req, res, pathname) {
    const publicPath = pathname.startsWith("/api/assistant/");
    const supportPortal = pathname.startsWith("/api/support/assistant/");
    const operatorPath = supportPortal || pathname.startsWith("/api/admin/assistant/");
    if (!publicPath && !operatorPath) return false;
    try {
      await ready;
      if (publicPath) rate("read:" + ip(req), 240, 60000);
      const { content, config } = await settings(), available = await availability(config);
      if (pathname === "/api/assistant/quote-discussion") {
        if (req.method !== "POST") fail(405, "method_not_allowed");
        publicOrigin(req);
        if (!options.quoteStore || !config.specialistEnabled) fail(503, "assistant_disabled");
        rate("quote-discuss:" + ip(req), 15, 60000);
        const { reference, receipt, consent } = await body(req);
        if (consent !== true) fail(400, "consent_required");
        if (typeof reference !== "string" || typeof receipt !== "string") fail(400, "invalid_request");
        let browserToken, notify = false;
        const fallback = handoffBrowserToken(req, reference, receipt);
        const chat = await withStore(async state => {
          const saved = options.quoteStore.discussionJournal ? await options.quoteStore.discussionJournal(reference, receipt) : null;
          const fields = saved ? saved.fields : await options.quoteStore.discussionDetails(reference, receipt);
          const bound = browserBinding(state, chatCookie(req));
          let current = bound && !bound.session.forgotten ? bound.conversation : null;
          const linked = state.conversations.find(item => item.quotes?.includes(reference));
          if (linked) {
            if (!bound && fallback && linked.handoffRetryUntil > time()) {
              const prior = browserBinding(state, fallback);
              if (prior?.conversation.id === linked.id && !prior.session.forgotten) {
                browserToken = fallback;
                return linked;
              }
            }
            if (current?.id !== linked.id) fail(409, "quote_link_conflict");
            return linked;
          }
          if ((await archiveSummaries()).some(record => record.quotes.includes(reference))) fail(409, "quote_link_conflict");
          if (!current || current.status === "closed") {
            if (state.conversations.length >= limit) fail(503, "capacity_reached");
            current = { id: crypto.randomUUID(), tokenHash: hash(crypto.randomBytes(32)), locale: locale(fields.language),
              status: "ai", createdAt: stamp(), updatedAt: stamp(), consentAt: stamp(), messages: [], mode: "knowledge" };
            browserToken = attachBrowser(current, fallback || undefined);
            if (fallback) current.handoffRetryUntil = time() + 600000;
            state.conversations.push(current);
          } else if (current.contact?.email && current.contact.email.toLowerCase() !== fields.email.toLowerCase()) {
            fail(409, "quote_contact_conflict");
          }
          const contact = { name: fields.person, email: fields.email, phone: fields.phone, consentAt: stamp() };
          const requested = {ru:"Прошу подготовить коммерческое предложение по заявке ",kg:"Өтүнмө боюнча коммерциялык сунуш даярдап бериңиз — ",en:"Please prepare a quotation for request "};
          append(current, "user", requested[current.locale] + reference + ".");
          notify = referToStaff(current, contact, available, null);
          (current.quotes ||= []).push(reference);
          (current.quoteLinkTimes ||= {})[reference] = stamp();
          inheritQuote(current, reference, saved);
          return current;
        });
        if (browserToken) sendChatCookie(req, res, browserToken);
        if (notify) await sendHandoffNotice(chat, available, content);
        json(res, 200, { conversation: view(chat, available) }); return true;
      }
      const quoteFile = pathname.match(quoteFileRoute);
      if (quoteFile && options.quoteStore) {
        await handleQuoteFile(req, res, quoteFile, { store: options.quoteStore, withStore, fail, json, view,
          available, availability, config, operator, findForOperator, visitor, append, staffDisplayName });
        return true;
      }
      if (pathname === "/api/assistant/config") {
        if (req.method !== "GET") fail(405, "method_not_allowed");
        const aiConfigured = typeof options.aiConfigured === "function" ? !!options.aiConfigured() : !!options.aiConfigured;
        json(res, 200, { ...config, isWorkingHours: available.isWorkingHours, staffOnline: available.staffOnline, onlineCount: available.onlineCount, aiConfigured }); return true;
      }
      if (pathname === "/api/assistant/session") {
        if (req.method !== "GET") fail(405, "method_not_allowed");
        const token = chatCookie(req);
        const current = token && await withStore(state => browserBinding(state, token), false);
        json(res, 200, { conversation: current && !current.session.forgotten ? view(current.conversation, available) : null });
        return true;
      }
      if (pathname === "/api/assistant/session/forget") {
        if (req.method !== "POST") fail(405, "method_not_allowed");
        publicOrigin(req);
        const input = await body(req);
        if (typeof input.id !== "string" || !new RegExp("^" + ID + "$").test(input.id)) fail(400, "invalid_request");
        const token = chatCookie(req);
        if (token) await withStore(state => {
          const current = browserBinding(state, token);
          if (!current) return;
          if (current.conversation.id !== input.id) fail(409, "conversation_exists");
          current.session.forgotten = true;
          current.conversation.initialRequestForgotten = true;
        });
        // An old tab must never clear a newer cookie while its HTTP response is in flight.
        json(res, 200, { ok: true });
        return true;
      }
      if (pathname === "/api/assistant/conversations") {
        if (req.method !== "POST") fail(405, "method_not_allowed"); publicOrigin(req); rate("create:" + ip(req), 5, 3600000);
        const input = await body(req); if (input.consent !== true) fail(400, "consent_required");
        const direct = input.intent === "specialist";
        if (!(direct ? config.specialistEnabled : config.enabled)) fail(503, "assistant_disabled");
        const retryableChat = direct && input.contactMode === "chat" && input.clientRequestId !== undefined;
        // An already accepted live question can be retried after the staff member has signed out.
        const contact = direct ? handoffContact(input, retryableChat ? { staffOnline: true } : available) : null;
        if (direct && (typeof input.text !== "string" || !input.text.trim() || input.text.length > 1500)) fail(400, "text_required");
        const lang = locale(input.locale), email = direct ? emailRequest(input, contact, lang) : null;
        const receipt = email || (retryableChat ? firstRequestKey(input, contact, lang, "chat") : null);
        const token = receipt?.token || crypto.randomBytes(32).toString("base64url"), id = crypto.randomUUID();
        const conversation = { id, tokenHash: hash(token), locale: lang, status: "ai", createdAt: stamp(), updatedAt: stamp(), consentAt: stamp(), messages: [], mode: "knowledge" };
        if (direct) {
          append(conversation, "user", input.text, email ? { requestHash: email.requestHash } : {});
          referToStaff(conversation, contact, available, email);
        } else append(conversation, "assistant", config.welcome[lang] || TEXT[lang].welcome);
        let browserToken;
        const saved = await withStore(state => {
          const useBrowser = req.headers["x-chat-session"] === "1";
          const existing = receipt && state.conversations.find(item => item.tokenHash === receipt.requestHash);
          const binding = useBrowser && browserBinding(state, chatCookie(req));
          if (binding && (binding.session.forgotten
            ? existing?.id === binding.conversation.id
            : binding.conversation.id !== existing?.id)) fail(409, "conversation_exists");
          if (existing) {
            if (existing.initialRequestForgotten && (!binding || binding.session.forgotten)) fail(409, "conversation_exists");
            if (useBrowser && (!binding || binding.session.forgotten)) browserToken = attachBrowser(existing);
            return existing;
          }
          if (state.conversations.length >= limit) fail(503, "capacity_reached");
          if (retryableChat && !available.staffOnline) handoffContact(input, available);
          if (useBrowser) browserToken = attachBrowser(conversation);
          state.conversations.push(conversation);
          return conversation;
        });
        if (browserToken) sendChatCookie(req, res, browserToken);
        const created = saved.id === id;
        if (created) await audit("conversation_created", id);
        const notificationSent = direct && (created ? await sendHandoffNotice(saved, available, content) :
          email ? !!saved.messages.find(item => item.requestHash === email.requestHash)?.mailAccepted : !!saved.notificationSent);
        json(res, created ? 201 : 200, { id: saved.id, token, conversation: view(saved, available), ...(direct ? { notificationSent } : {}) }); return true;
      }
      const publicMatch = pathname.match(new RegExp(`^/api/assistant/conversations/(${ID})(?:/(messages|handoff|close|resume))?$`));
      if (publicMatch) {
        const [, id, action] = publicMatch;
        if (!action) {
          if (req.method !== "GET") fail(405, "method_not_allowed"); const conversation = await withStore(state => clone(visitor(state, id, req)), false); json(res, 200, { conversation: view(conversation, available) }); return true;
        }
        if (req.method !== "POST") fail(405, "method_not_allowed"); publicOrigin(req); const input = await body(req);
        if (action === "resume") {
          let browserToken;
          const conversation = await withStore(state => {
            const binding = browserBinding(state, chatCookie(req));
            const current = visitorByToken(state, id, req);
            if (binding && (binding.session.forgotten || binding.conversation.id !== id)) fail(409, "conversation_exists");
            if (!binding) browserToken = attachBrowser(current);
            return clone(current);
          });
          if (browserToken) sendChatCookie(req, res, browserToken);
          json(res, 200, { conversation: view(conversation, available) });
          return true;
        }
        if (action === "close") {
          const conversation = await withStore(state => { const current = visitor(state, id, req); closeConversation(current); return clone(current); });
          await audit("visitor_closed", id); json(res, 200, { conversation: view(conversation, available) }); return true;
        }
        if (action === "messages") {
          rate("message-ip:" + ip(req), 30, 60000); rate("message-conversation:" + id, 12, 60000);
          if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 1500) fail(400, "text_required");
          if (input.clientMessageId !== undefined && (typeof input.clientMessageId !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(input.clientMessageId))) fail(400, "invalid_request");
          const nonce = crypto.randomUUID(); let runAi = false;
          let conversation = await withStore(state => {
            const current = visitor(state, id, req); if (current.status === "closed") fail(409, "conversation_closed");
            if (!(current.status === "ai" ? config.enabled : config.specialistEnabled)) fail(503, "assistant_disabled");
            if (input.clientMessageId && current.messages.some(item => item.clientMessageId === input.clientMessageId)) return clone(current);
            if (current.aiPending && time() - current.aiPending.at < 30000) fail(409, "message_in_progress");
            if (current.messages.length >= MAX_MESSAGES - 1) fail(409, "conversation_limit");
            append(current, "user", input.text, input.clientMessageId ? { clientMessageId: plain(input.clientMessageId, 120) } : {});
            if (current.status === "ai") { current.aiPending = { nonce, at: time() }; runAi = true; }
            return clone(current);
          });
          if (runAi) conversation = await aiReply(conversation, content, nonce);
          json(res, 200, { conversation: view(conversation, await availability(config)) }); return true;
        }
        if (action === "handoff") {
          if (!config.specialistEnabled) fail(503, "assistant_disabled");
          rate("handoff:" + id, 3, 3600000);
          const contact = handoffContact(input, available);
          if (input.text !== undefined && (typeof input.text !== "string" || !input.text.trim() || input.text.length > 1500)) fail(400, "text_required");
          let shouldNotify, previousDelivery;
          const conversation = await withStore(state => {
            const current = visitor(state, id, req);
            const email = emailRequest(input, contact, current.locale);
            const duplicate = email && current.messages.find(item => item.requestHash === email.requestHash);
            if (duplicate) {
              previousDelivery = !!duplicate.mailAccepted;
              return clone(current);
            }
            if (current.status === "closed") fail(409, "conversation_closed");
            if (input.text) append(current, "user", input.text, email ? { requestHash: email.requestHash } : {});
            shouldNotify = referToStaff(current, contact, available, email);
            return clone(current);
          });
          const notificationSent = shouldNotify ? await sendHandoffNotice(conversation, available, content) : (previousDelivery ?? !!conversation.notificationSent);
          json(res, 200, { conversation: view(conversation, available), notificationSent }); return true;
        }
      }
      if (operatorPath) {
        const user = await operator(req, !["GET", "HEAD"].includes(req.method), supportPortal);
        const route = pathname.slice(supportPortal ? "/api/support/assistant/".length : "/api/admin/assistant/".length);
        if (route === "history" || route === "digest") {
          if (supportPortal || user.role !== "admin") fail(403, "forbidden_role");
          if (route === "history") {
            if (req.method !== "GET") fail(405, "method_not_allowed");
            const query = new URL(req.url, "http://localhost").searchParams;
            const page = await withStore(state => historyPage(state.conversations, query, RETENTION_DAYS, fail), false);
            json(res, 200, page);
          } else if (req.method === "GET") {
            json(res, 200, await digest.settings());
          } else if (req.method === "POST") {
            const result = await digest.save(await body(req), user.id);
            await audit("digest_settings_updated", null, user.id);
            json(res, 200, result);
          } else fail(405, "method_not_allowed");
          return true;
        }
        if (route === "presence") {
          if (req.method === "POST") {
            const input = await body(req); if (typeof input.online !== "boolean") fail(400, "invalid_request");
            const client = input.client ?? "legacy";
            if (typeof client !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(client)) fail(400, "invalid_request");
            await serialized(async () => {
              const list = (await presence()).filter(item => item.id !== user.id || (item.client || "legacy") !== client
                || (item.presenceSession && item.presenceSession !== user.presenceSession));
              const ttl = user.role === "support" ? SUPPORT_PRESENCE_MS : PRESENCE_MS;
              if (input.online) list.push({ id: user.id, client, presenceSession: user.presenceSession, online: true, expiresAt: time() + ttl });
              await atomic(presenceFile, list);
            });
          } else if (req.method !== "GET") fail(405, "method_not_allowed");
          json(res, 200, await availability(config, user.id)); return true;
        }
        if (route === "conversations") {
          if (req.method !== "GET") fail(405, "method_not_allowed");
          const conversations = await withStore(state => state.conversations
            .filter(item => visibleToOperator(item, user))
            .map(item => view(item, available, true, true))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), false);
          json(res, 200, { conversations }); return true;
        }
        const match = route.match(new RegExp(`^conversations/(${ID})(?:/(claim|messages|close))?$`));
        if (match) {
          const [, id, action] = match;
          if (!action) { if (req.method !== "GET") fail(405, "method_not_allowed"); const conversation = await withStore(state => clone(findForOperator(state, id, user)), false); json(res, 200, { conversation: view(conversation, available, true) }); return true; }
          if (req.method !== "POST") fail(405, "method_not_allowed"); const input = await body(req);
          // Explicit, unexpired presence determines availability; working hours are informational.
          const conversation = await withStore(async state => {
            const staff = await availability(config, user.id);
            if (action !== "close" && !staff.online) fail(409, "staff_unavailable");
            const current = findForOperator(state, id, user); if (current.status === "closed") fail(409, "conversation_closed");
            if (action === "claim") {
              if (!["waiting", "callback", "active"].includes(current.status)) fail(409, "claim_required");
              const other = current.assignedTo && current.assignedTo !== user.id;
              const lead = user.role === "admin" || (user.role === "support" && user.canManageSupportPrices === true);
              if (other && (!lead || staff.onlineIds.includes(current.assignedTo))) fail(409, "already_claimed");
              const first = current.status !== "active" || current.assignedTo !== user.id;
              if (current.assignedTo !== user.id) current.journalAssignedAt = stamp();
              current.assignedTo = user.id; current.assignedName = staffDisplayName(user) || plain(user.username, 80); current.status = "active"; delete current.aiPending;
              if (first) {
                (current.inquiryEvents ||= []).push({ type:"claimed", at:stamp(), actorId:user.id, actorName:current.assignedName, assigneeId:user.id, assigneeName:current.assignedName });
                append(current, "system", TEXT[current.locale].active, { journalEvent:true });
              }
            } else if (action === "messages") {
              if (current.status !== "active" || current.assignedTo !== user.id) fail(409, "claim_required");
              if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 1500) fail(400, "text_required");
              append(current, "staff", input.text, { staffId: user.id, staffName: staffDisplayName(user) });
            } else {
              if (user.role !== "admin" && current.assignedTo && current.assignedTo !== user.id) fail(409, "already_claimed");
              closeConversation(current, user);
            }
            return clone(current);
          });
          await audit("staff_" + action, id, user.id); json(res, 200, { conversation: view(conversation, await availability(config), true) }); return true;
        }
      }
      fail(404, "not_found");
    } catch (error) {
      if (res.writableEnded || res.destroyed) return true;
      const operational = error instanceof AssistantError || (Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 && !error.errno);
      const status = operational ? error.status : 503, code = operational && typeof error.code === "string" ? error.code : "store_unavailable";
      if (status === 429) res.setHeader("Retry-After", "60");
      if (status >= 500) console.error("assistant_operation_failed", code);
      json(res, status, { error: code, message: MESSAGES[code] || (status < 500 ? error.message : MESSAGES.store_unavailable) }); return true;
    }
  }
  const retentionTimer = setInterval(() => { withStore(() => null, false).catch(() => console.error("assistant_retention_cleanup_failed")); }, 3600000); retentionTimer.unref?.();
  ready.then(() => withStore(() => null, false)).catch(() => console.error("assistant_store_startup_failed"));
  return { handle, ready, dataDir, journalRecords, editJournalConversation, editUnlinkedQuote, withJournalLock,
    runDailyDigest: digest.runDue, close() { clearInterval(retentionTimer); } };
}

module.exports = { createAssistant, normalizeHours, workingHours };
