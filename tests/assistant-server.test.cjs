"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os"), { PassThrough } = require("node:stream");
const { createAssistant, normalizeHours, workingHours } = require("../assistant-server");
const { createAnswerer } = require("../assistant-ai");
const published = require("../cms-seed.json");

function content() { return { settings: { phone: "+996313331925", email: "lab@example.test" }, assistant: { enabled: true, title: { ru: "Помощник", kg: "Жардамчы", en: "Assistant" }, welcome: { ru: "Я ИИ-помощник SAEL", kg: "ИИ жардамчы", en: "I am SAEL AI" }, hours: { timezone: "Asia/Bishkek", weekdays: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" }, instructions: "PRIVATE INSTRUCTIONS", knowledge: [{ id: "secret", status: "draft", text: { ru: "PRIVATE DRAFT KNOWLEDGE" } }] } }; }
async function fixture(t, extra = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "sael-assistant-test-")), old = { CMS_DATA_DIR: process.env.CMS_DATA_DIR, PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN, CMS_PUBLIC_ORIGIN: process.env.CMS_PUBLIC_ORIGIN };
  process.env.CMS_DATA_DIR = folder; delete process.env.PUBLIC_ORIGIN; delete process.env.CMS_PUBLIC_ORIGIN;
  let clock = Date.parse("2026-11-09T04:00:00Z"); const notifications = [], calls = [], data = content();
  const options = { root: folder, getContent: async () => ({ content: data }), now: () => clock, aiConfigured: () => true,
    authorizeAdmin: async (req, write) => { if (req.headers.authorization !== "Bearer test-admin") throw Object.assign(new Error("unauthorized"), { status: 401, code: "unauthorized" }); if (write && req.headers["x-csrf-token"] !== "test-csrf") throw Object.assign(new Error("csrf_invalid"), { status: 403, code: "csrf_invalid" }); return { id: req.headers["x-staff-id"] || "staff-1", username: "private-admin@example.test", role: req.headers["x-staff-role"] || "admin" }; },
    answer: async input => { calls.push(input); return { text: "Ответ на основе знаний", sources: [{ id: "service", title: "Услуга", url: "/service.html?service=preparation" }, { id: "evil", title: "Bad", url: "javascript:alert(1)" }], mode: "ai", role: "staff" }; },
    notify: async input => { notifications.push(input); return { sent: true }; }, ...extra };
  const assistant = createAssistant(options), instances = [assistant];
  const api = { assistant, data, notifications, calls, options, setTime: value => { clock = typeof value === "number" ? value : Date.parse(value); }, advance: ms => { clock += ms; }, restart() { const next = createAssistant(options); instances.push(next); return next; } };
  api.request = async (url, method = "GET", input, headers = {}, selected = assistant) => {
    const request = new PassThrough(); request.method = method; request.url = url; request.socket = { remoteAddress: "127.0.0.1" }; request.headers = { host: "127.0.0.1:8020", origin: "http://127.0.0.1:8020", ...headers };
    const bytes = input === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(input)); if (input !== undefined) request.headers["content-type"] = "application/json";
    const response = { statusCode: 200, headers: new Headers(), writableEnded: false, destroyed: false, setHeader(k, v) { this.headers.set(k, v); }, end(v) { this.body = Buffer.isBuffer(v) ? v : Buffer.from(v || ""); this.writableEnded = true; } };
    queueMicrotask(() => request.end(bytes));
    const handled = await selected.handle(request, response, new URL(url, "http://local").pathname); if (!handled) { response.statusCode = 404; response.end(); }
    const text = response.body.toString(); let json; try { json = JSON.parse(text); } catch {}
    return { status: response.statusCode, json, text, headers: response.headers };
  };
  api.create = async (locale = "ru") => { const response = await api.request("/api/assistant/conversations", "POST", { locale, consent: true }); assert.equal(response.status, 201); return { ...response.json, headers: { "x-chat-token": response.json.token } }; };
  api.admin = { authorization: "Bearer test-admin", "x-csrf-token": "test-csrf" };
  t.after(async () => { instances.forEach(instance => instance.close()); await Promise.all(instances.map(instance => instance.ready)); await new Promise(resolve => setTimeout(resolve, 30)); assert(path.resolve(folder).startsWith(path.join(path.resolve(os.tmpdir()), "sael-assistant-test-"))); await fs.rm(folder, { recursive: true, force: true }); for (const [key, value] of Object.entries(old)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  return api;
}

test("visitor chat answers the two reported environmental questions from the relevant service", async t => {
  const f = await fixture(t, {
    getContent: async () => ({content: published}),
    answer: createAnswerer({root: __dirname, fetch: null}),
    aiConfigured: () => false
  });
  const chat = await f.create();
  const endpoint = "/api/assistant/conversations/" + chat.id + "/messages";
  const cases = [
    {question: "Как проводят анализ воды?", terms: [/вод/iu, /ион|металл|физико-хим/iu, /хроматограф|мокр.{1,4} хими|ICP-/iu]},
    {question: "анализ проб окружающей среды", terms: [/вод/iu, /почв/iu, /пыл/iu]}
  ];
  for (const {question, terms} of cases) {
    const response = await f.request(endpoint, "POST", {text: question}, chat.headers);
    assert.equal(response.status, 200);
    const reply = response.json.conversation.messages.at(-1);
    assert.equal(reply.actor, "assistant");
    for (const term of terms) assert.match(reply.text, term, question);
    assert.doesNotMatch(reply.text, /отгрузк|инспекци|флотаци|Zetium|металлург/iu, question);
    assert.match(reply.sources[0]?.url || "", /environment/, question);
    for (const source of reply.sources) assert.doesNotMatch(source.url, /inspection|metallurgy|#services|company-overview/, question);
  }
});

test("admin history includes retained assistant chats and searches messages by Bishkek day", async t => {
  const f = await fixture(t);
  const path = "/api/admin/assistant/history";
  const settings = "/api/admin/assistant/digest";
  const get = (url, headers = f.admin) => f.request(url, "GET", undefined, headers);
  await f.create(); // Greeting only.
  f.setTime("2026-11-09T17:59:55Z");
  const chat = await f.create();
  const base = "/api/assistant/conversations/" + chat.id;
  await f.request(base + "/messages", "POST", {text:"Флотация руды"}, chat.headers);
  f.advance(10000);
  await f.request(base + "/messages", "POST", {text:"А сроки?"}, chat.headers);
  await f.request(base + "/handoff", "POST", {consent:true, name:"Тест", email:"test@example.org"}, chat.headers);
  await f.request(base + "/close", "POST", {}, chat.headers);
  await f.request("/api/assistant/conversations", "POST", {intent:"specialist",consent:true, name:"Тест",
    email:"direct@example.org",text:"Оператору"});
  const second = await f.create("kg");
  await f.request("/api/assistant/conversations/" + second.id + "/messages", "POST", {text:"Суу"}, second.headers);
  const history = await f.request(path, "GET", undefined, f.admin, f.restart());
  assert.equal(history.status, 200);
  assert.equal(history.json.total, 2);
  const closed = history.json.conversations.find(item => item.id === chat.id);
  assert.equal(closed.firstQuestion, "Флотация руды");
  assert.equal(closed.status, "closed");
  assert(closed.requestedAt);
  assert(!history.text.includes("test@example.org"));
  assert(!history.text.includes(chat.token));
  assert.equal((await get(path + "?date=2026-11-09&q=СРОКИ")).json.total, 0);
  assert.equal((await get(path + "?date=2026-11-10&q=СРОКИ")).json.total, 1);
  assert.equal((await get(path + "?q=НА%20ОСНОВЕ%20ЗНАНИЙ")).json.total, 2);
  assert.equal((await get(path + "?date=2026-02-30")).status, 400);
  assert.equal((await get(path + "?page=-1")).status, 400);
  for (const url of [path, settings]) {
    assert.equal((await get(url, {})).status, 401);
    assert.equal((await get(url, {...f.admin, "x-staff-role":"assistant_manager"})).status, 403);
    assert.equal((await get(url.replace("/admin/", "/support/"), {...f.admin, "x-staff-role":"support"})).status, 403);
  }
  f.advance(32 * 86400000);
  assert.equal((await get(path)).json.total, 0);
});

test("a dated initial archive sends yesterday only once to each configured recipient", async t => {
  const messages = [];
  const f = await fixture(t, { digestScheduled: true, sendDigest: async message => { messages.push(message); return true; } });
  const recipients = ["first@example.test", "second@example.test"];
  await fs.writeFile(path.join(f.options.root, "assistant-digest.local.json"), JSON.stringify({ recipients, initialArchiveDate: "2026-11-08" }));
  await f.assistant.runDailyDigest();
  await f.restart().runDailyDigest();
  assert.deepEqual(messages.map(item => item.to), recipients);
  for (const message of messages) assert.equal(message.attachments[0].filename, "SAEL-dialogues-2026-11-08.zip");
});

test("private digest settings require admin, CSRF, distinct mailboxes and a current version", async t => {
  const f = await fixture(t);
  const url = "/api/admin/assistant/digest";
  const before = (await f.request(url, "GET", undefined, f.admin)).json;
  const input = {enabled:true, recipients:["first@example.org","second@example.org"],version:before.version};
  const post = (fields, headers = f.admin) => f.request(url, "POST", fields, headers);
  assert.equal((await post(input, {authorization:f.admin.authorization})).status, 403);
  assert.equal((await post(input, {...f.admin, "x-staff-role":"assistant_manager"})).status, 403);
  for (const recipients of [[],["a@b"],["x@example.org\r\nBcc: other@example.org"],["a@test.org","A@test.org"]]) {
    assert.equal((await post({...input,recipients})).status, 400);
  }
  const updated = await post(input);
  assert.equal(updated.status, 200);
  assert.notEqual(before.version, updated.json.version);
  assert.equal((await post(input)).status, 409);
  assert.deepEqual((await f.request(url, "GET", undefined, f.admin, f.restart())).json.recipients, input.recipients);
  assert(!(await f.request("/api/assistant/config")).text.includes(input.recipients[0]));
  const audit = await fs.readFile(path.join(f.assistant.dataDir,"audit.jsonl"),"utf8");
  assert(audit.includes("digest_settings_updated"));
  assert(!audit.includes(input.recipients[0]));
});

test("daily ZIP covers assistant and specialist messages exactly once across midnight, retries and restarts", async t => {
  const {unzipSync, strFromU8} = require("fflate");
  const mails = [];
  const f = await fixture(t, {digestScheduled:true, sendDigest:async mail => {
    mails.push(mail);
    return mails.length !== 2;
  }});
  const url = "/api/admin/assistant/digest";
  const config = async () => (await f.request(url, "GET", undefined, f.admin)).json;
  const recipients = ["one@example.org","two@example.org"];
  await f.request(url, "POST", {enabled:true,version:(await config()).version,recipients}, f.admin);
  const question = "Сколько дней займёт мой заказ?";
  const chat = await f.create();
  const base = "/api/assistant/conversations/" + chat.id;
  await f.request(base + "/messages", "POST", {text:question}, chat.headers);
  await f.create("en");
  const direct = await f.request("/api/assistant/conversations", "POST", { intent:"specialist", locale:"ru",
    text:"Нужна помощь с доставкой", consent:true, name:"Тест", email:"hidden@example.org"});
  const operator = "/api/admin/assistant/conversations/" + direct.json.id;
  await f.request("/api/admin/assistant/presence", "POST", {online:true}, f.admin);
  await f.request(operator + "/claim", "POST", {}, f.admin);
  await f.request(operator + "/messages", "POST", {text:"Принято специалистом"}, f.admin);
  f.setTime("2026-11-09T18:00:00Z");
  await f.request(base + "/messages", "POST", {text:"Новый день"}, chat.headers);
  f.advance(599999);
  await f.assistant.runDailyDigest();
  assert.equal(mails.length, 0);
  f.advance(1);
  await Promise.all([f.assistant.runDailyDigest(),f.restart().runDailyDigest()]);
  assert.deepEqual(mails.map(mail=>mail.to), recipients);
  const report = mail => {
    const files = unzipSync(mail.attachments[0].content);
    assert.equal(Object.keys(files).length, 1);
    return strFromU8(Object.values(files)[0]);
  };
  assert.equal(mails[0].attachments[0].filename, "SAEL-dialogues-2026-11-09.zip");
  const text = report(mails[0]);
  for (const phrase of [question,"Ответ на основе знаний","Нужна помощь с доставкой","Принято специалистом","Диалогов за сутки — 2"]) {
    assert(text.includes(phrase), phrase);
  }
  for (const phrase of ["Новый день","hidden@example.org",chat.token,"staff-1","browserSessions","tokenHash"]) {
    assert(!text.includes(phrase), phrase);
  }
  assert.equal((await config()).lastRun.status, "partial");
  await f.restart().runDailyDigest();
  assert.equal(mails.length, 2);
  f.advance(1800000);
  await f.restart().runDailyDigest();
  assert.equal(mails.length, 3);
  assert.equal(mails[2].to,recipients[1]);
  assert.equal(mails[1].messageId,mails[2].messageId);
  assert.equal((await config()).lastRun.accepted, 2);
  assert.equal((await config()).lastRun.status,"sent");
  const changed = {version:(await config()).version, enabled:true, recipients:["third@example.org"]};
  await f.request(url, "POST", changed, f.admin);
  f.advance(2 * 86400000);
  await f.restart().runDailyDigest();
  assert.equal(mails.length, 5);
  assert.equal(mails[3].to, changed.recipients[0]);
  assert(report(mails[3]).includes("Новый день"));
  assert(!report(mails[3]).includes(question));
  assert(report(mails[4]).includes("Диалогов за сутки — 0"));
  await f.request(url, "POST", {enabled:false,version:(await config()).version,recipients:[]}, f.admin);
  f.advance(86400000);
  await f.assistant.runDailyDigest();
  assert.equal(mails.length, 5);
});

test("recipient changes stop pending retries and keep earlier archives out of newly added mailboxes", async t => {
  const mails = [];
  const f = await fixture(t, {sendDigest:async message => {
    mails.push([message.to,message.attachments[0].filename]);
    return message.to !== "former@example.org";
  }});
  const url = "/api/admin/assistant/digest";
  async function updateList(recipients) {
    const {version} = (await f.request(url,"GET",undefined,f.admin)).json;
    const saved = await f.request(url,"POST",{enabled:true,version,recipients},f.admin);
    assert.equal(saved.status,200);
  }
  await updateList(["current@example.org","former@example.org"]);
  f.advance(86400000);
  await f.assistant.runDailyDigest();
  f.advance(86400000);
  await updateList(["current@example.org","new@example.org"]);
  await f.restart().runDailyDigest();
  f.advance(86400000);
  await f.assistant.runDailyDigest();
  assert.deepEqual(mails, [
    ["current@example.org","SAEL-dialogues-2026-11-09.zip"],
    ["former@example.org","SAEL-dialogues-2026-11-09.zip"],
    ["current@example.org","SAEL-dialogues-2026-11-10.zip"],
    ["current@example.org","SAEL-dialogues-2026-11-11.zip"],
    ["new@example.org","SAEL-dialogues-2026-11-11.zip"]
  ]);
});

test("working hours use Bishkek weekdays and exclude evening and weekend", () => {
  const hours = normalizeHours({ timezone: "Asia/Bishkek", weekdays: [1, 2, 3, 4, 5], start: "08:00", end: "17:00" });
  assert(workingHours(hours, new Date("2026-11-09T02:00:00Z"))); // Monday 08:00
  assert(!workingHours(hours, new Date("2026-11-09T11:00:00Z"))); // Monday 17:00
  assert(!workingHours(hours, new Date("2026-11-08T04:00:00Z"))); // Sunday 10:00
  assert.equal(normalizeHours({ timezone: "invalid" }).timezone, "Asia/Bishkek");
});

test("private visitor tokens, consent, model identity and persistence", async t => {
  const f = await fixture(t);
  let response = await f.request("/api/assistant/config"); assert.equal(response.status, 200); assert.equal(response.json.isWorkingHours, true); assert.equal(response.json.staffOnline, false); assert.equal(response.json.aiConfigured, true); assert(!response.text.includes("PRIVATE"));
  response = await f.request("/api/assistant/conversations", "GET"); assert.equal(response.status, 405);
  response = await f.request("/api/assistant/conversations", "POST", { locale: "ru" }); assert.equal(response.status, 400);
  const one = await f.create(), two = await f.create("en"), base = "/api/assistant/conversations/" + one.id;
  assert.equal((await f.request(base)).status, 404); assert.equal((await f.request(base, "GET", undefined, two.headers)).status, 404);
  assert.equal((await f.request(base + "?token=" + one.token)).status, 404);
  response = await f.request(base + "/messages", "POST", { text: "Как подготовить образцы?" }, one.headers); assert.equal(response.status, 200);
  const answer = response.json.conversation.messages.at(-1); assert.equal(answer.actor, "assistant"); assert.equal(answer.role, "assistant"); assert.equal(answer.sources.length, 1); assert.equal(f.calls.length, 1); assert.equal(f.notifications.length, 0); assert(!response.text.includes("private-admin"));
  const raw = await fs.readFile(path.join(f.assistant.dataDir, "conversations.json"), "utf8"); assert(!raw.includes(one.token)); assert(!raw.includes(two.token));
  const restarted = f.restart(); response = await f.request(base, "GET", undefined, one.headers, restarted); assert.equal(response.status, 200); assert.equal(response.json.conversation.messages.at(-1).text, "Ответ на основе знаний");
  response = await f.request(base + "/messages", "POST", { text: "x".repeat(1501) }, one.headers); assert.equal(response.status, 400);
  response = await f.request(base + "/close", "POST", {}, one.headers); assert.equal(response.status, 200); assert.equal(response.json.conversation.status, "closed");
  assert.equal((await f.request(base + "/messages", "POST", { text: "after close" }, one.headers)).status, 409);
});

test("a persistent browser session restores its own conversations with contacts, including a closed transcript", async t => {
  const f = await fixture(t), list = "/api/assistant/conversations", session = "/api/assistant/session";
  process.env.PUBLIC_ORIGIN = "https://sael.example.test";
  const modern = { "x-chat-session": "1", origin: process.env.PUBLIC_ORIGIN };
  const contact = { name: "Клиент", email: "visitor@example.test" };
  const created = await f.request(list, "POST", { locale: "ru", intent: "specialist", consent: true,
    contactMode: "email", ...contact, text: "Уточните стоимость" }, modern);
  assert.equal(created.status, 201);
  const cookie = created.headers.get("set-cookie"), value = cookie.split(";")[0];
  assert.match(cookie, /; Path=\/api\/assistant; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure/);
  const browser = { ...modern, cookie: value };
  const id = created.json.id, url = list + "/" + id;
  const stored = await fs.readFile(path.join(f.assistant.dataDir, "conversations.json"), "utf8");
  assert(!stored.includes(value.split("=")[1]));
  assert(!value.includes(contact.email));
  assert.equal((await f.request(session)).json.conversation, null);
  assert.equal((await f.request(session, "GET", undefined, {cookie: "sael_chat_v1=" + "z".repeat(43)})).json.conversation, null);
  assert.equal((await f.request(session, "GET", undefined, browser)).json.conversation.contact.email, contact.email);
  assert.equal((await f.request(url, "GET", undefined, { ...browser, "x-chat-token": "wrong" })).status, 404);
  const followup = await f.request(url + "/messages", "POST", { text: "Ещё один вопрос" }, browser);
  assert.equal(followup.status, 200);
  assert.equal(f.notifications.length, 1);
  const restarted = f.restart();
  const restored = await f.request(session, "GET", undefined, browser, restarted);
  assert.equal(restored.json.conversation.messages.at(-1).text, "Ещё один вопрос");
  assert(!restored.text.includes("tokenHash")); assert(!restored.text.includes("browserSessions")); assert(!restored.text.includes(value.split("=")[1]));
  assert.equal((await f.request(url + "/close", "POST", {}, { ...browser, origin: "https://other.example.test" })).status, 403);
  await f.request(url + "/close", "POST", {}, browser);
  assert.equal((await f.request(session, "GET", undefined, browser)).json.conversation.status, "closed");
  assert.equal((await f.request(url + "/messages", "POST", { text: "Closed" }, browser)).json.error, "conversation_closed");
  const pending = await f.request(list, "POST", { consent: true }, browser);
  assert.equal(pending.status, 409); assert.equal(pending.json.error, "conversation_exists"); assert(!pending.headers.has("set-cookie"));
  const forget = session + "/forget";
  assert.equal((await f.request(forget, "POST", { id }, { ...browser, origin: "https://other.example.test" })).status, 403);
  assert.equal((await f.request(forget, "POST", { id }, browser)).status, 200);
  assert.equal((await f.request(session, "GET", undefined, browser)).json.conversation, null);
  assert.equal((await f.request(url, "GET", undefined, browser)).status, 404);
  const lateResume = await f.request(url + "/resume", "POST", {}, { ...browser, "x-chat-token": created.json.token });
  assert.equal(lateResume.status, 409); assert(!lateResume.headers.has("set-cookie"));
  const next = await f.request(list, "POST", { consent: true }, browser);
  assert.equal(next.status, 201);
  const current = { ...modern, cookie: next.headers.get("set-cookie").split(";")[0] };
  const stale = await f.request(forget, "POST", { id }, current);
  assert.equal(stale.status, 409); assert(!stale.headers.has("set-cookie"));
  const staleResume = await f.request(url + "/resume", "POST", {}, { ...current, "x-chat-token": created.json.token });
  assert.equal(staleResume.status, 409); assert(!staleResume.headers.has("set-cookie"));
  assert.equal((await f.request(session, "GET", undefined, current)).json.conversation.id, next.json.id);
  assert.equal((await f.request(url, "GET", undefined, current)).status, 404);
});

test("legacy bearers migrate without a new discussion and browser access expires even for a retained conversation", async t => {
  const f = await fixture(t);
  const list = "/api/assistant/conversations", session = "/api/assistant/session";
  const old = await f.request(list, "POST", { consent: true });
  assert(!old.headers.has("set-cookie"));
  const { id, token } = old.json, path = list + "/" + id, bearer = { "x-chat-token": token };
  assert.equal((await f.request(path + "/resume", "POST", {})).status, 404);
  assert.equal((await f.request(path + "/resume", "POST", {}, { ...bearer, origin: "http://other.example.test" })).status, 403);
  const migrated = await f.request(path + "/resume", "POST", {}, bearer);
  assert.equal(migrated.status, 200); assert.equal(migrated.json.conversation.id, id);
  const browser = { cookie: migrated.headers.get("set-cookie").split(";")[0] };
  const repeated = await f.request(path + "/resume", "POST", {}, { ...browser, ...bearer });
  assert.equal(repeated.status, 200); assert(!repeated.headers.has("set-cookie"));
  const oldTab = await f.request(list, "POST", { consent: true }, browser);
  assert.equal(oldTab.status, 201); assert(!oldTab.headers.has("set-cookie"));
  f.advance(29 * 86400000);
  assert.equal((await f.request(path + "/messages", "POST", { text: "Обновление" }, browser)).status, 200);
  assert.equal((await f.request(session, "GET", undefined, browser)).json.conversation.id, id);
  f.advance(86400000 + 1);
  assert.equal((await f.request(session, "GET", undefined, browser)).json.conversation, null);
  assert.equal((await f.request(path, "GET", undefined, browser)).status, 404);
  assert.equal((await f.request(path, "GET", undefined, bearer)).status, 200);
});

test("visitor config does not substitute the private routing address for a hidden public address", async t => {
  const f = await fixture(t);
  f.data.settings.email = "";
  f.data.assistant.handoffEmail = "private-routing@example.test";
  f.data.assistant.avatar = "assets/sael-professor-kg.webp";
  const response = await f.request("/api/assistant/config");
  assert.equal(response.status, 200);
  assert.equal(response.json.email, "");
  assert.equal(response.json.avatar, "/assets/sael-professor-kg.webp");
  assert(!response.text.includes(f.data.assistant.handoffEmail));
});

test("live chats require presence, consent and explicit staff claim", async t => {
  const f = await fixture(t), one = await f.create(), base = "/api/assistant/conversations/" + one.id, staff = "/api/admin/assistant/conversations/" + one.id;
  assert.equal((await f.request("/api/admin/assistant/conversations")).status, 401);
  assert.equal((await f.request("/api/admin/assistant/presence", "POST", { online: true }, { authorization: "Bearer test-admin" })).status, 403);
  let response = await f.request("/api/admin/assistant/presence", "POST", { online: true }, f.admin); assert.equal(response.json.available, true);
  response = await f.request(base + "/handoff", "POST", { name: "Visitor", email: "visitor@example.test" }, one.headers); assert.equal(response.status, 400); assert.equal(f.notifications.length, 0);
  response = await f.request(base + "/handoff", "POST", { name: "Visitor", email: "visitor@example.test", consent: true }, one.headers); assert.equal(response.status, 200); assert.equal(response.json.conversation.status, "waiting"); assert.equal(response.json.notificationSent, true); assert.equal(f.notifications.length, 1);
  response = await f.request(base + "/messages", "POST", { text: "Жду специалиста" }, one.headers); assert.equal(response.status, 200); assert.equal(f.calls.length, 0);
  assert.equal((await f.request(staff + "/messages", "POST", { text: "Ответ" }, f.admin)).status, 409);
  response = await f.request(staff + "/claim", "POST", {}, f.admin); assert.equal(response.status, 200); assert.equal(response.json.conversation.status, "active");
  assert.equal((await f.request(staff + "/claim", "POST", {}, { ...f.admin, "x-staff-id": "staff-2" })).status, 409);
  response = await f.request(staff + "/messages", "POST", { text: "Здравствуйте, я специалист SAEL" }, f.admin); assert.equal(response.status, 200);
  response = await f.request(base, "GET", undefined, one.headers); assert.equal(response.json.conversation.messages.at(-1).actor, "staff"); assert(!response.text.includes("private-admin@example.test")); assert(!response.text.includes("staff-1"));
  f.advance(76000); response = await f.request("/api/assistant/config"); assert.equal(response.json.staffOnline, false);
  response = await f.request(base, "GET", undefined, one.headers); assert.equal(response.json.conversation.callbackSuggested, true); assert.equal(response.json.conversation.staffConnected, false);
  assert.equal((await f.request(staff + "/messages", "POST", { text: "Offline answer" }, f.admin)).status, 409);
  response = await f.request(staff + "/close", "POST", {}, f.admin); assert.equal(response.json.conversation.status, "closed");
});

test("closed-hour requests save callbacks accurately and notifications are consent-scoped", async t => {
  const f = await fixture(t, { notify: async () => ({ sent: false }) }); f.setTime("2026-11-08T04:00:00Z");
  const one = await f.create(), base = "/api/assistant/conversations/" + one.id;
  let response = await f.request("/api/assistant/config"); assert.equal(response.json.isWorkingHours, false); assert.equal(response.json.staffOnline, false);
  response = await f.request(base + "/handoff", "POST", { name: "Visitor", consent: true }, one.headers); assert.equal(response.status, 400); assert.equal(response.json.error, "contact_required");
  response = await f.request(base + "/handoff", "POST", { name: "Visitor", phone: "+996555123456", consent: true }, one.headers); assert.equal(response.status, 200); assert.equal(response.json.notificationSent, false); assert.equal(response.json.conversation.status, "callback"); assert.equal(response.json.conversation.callbackSuggested, true);
  response = await f.request("/api/admin/assistant/conversations", "GET", undefined, f.admin); assert.equal(response.json.conversations[0].contact.phone, "+996555123456"); assert(!Object.hasOwn(response.json.conversations[0], "messages"));
  response = await f.request("/api/admin/assistant/presence", "POST", { online: true }, f.admin);
  assert.equal(response.json.available, true); assert.equal(response.json.isWorkingHours, false);
  response = await f.request("/api/admin/assistant/conversations/" + one.id + "/claim", "POST", {}, f.admin); assert.equal(response.status, 200); assert.equal(response.json.conversation.status, "active");
  response = await f.request("/api/admin/assistant/conversations/" + one.id + "/messages", "POST", { text: "Специалист ответил вне рабочего времени" }, f.admin); assert.equal(response.status, 200);
  response = await f.request(base, "GET", undefined, one.headers); assert.equal(response.json.conversation.messages.at(-1).actor, "staff"); assert.equal(response.json.conversation.staffConnected, true);
  response = await f.request("/api/assistant/config"); assert.equal(response.json.staffOnline, true); assert.equal(response.json.isWorkingHours, false); assert(!response.text.includes("staff-1"));
});

test("a retried email form stays a single saved callback even if a specialist comes online", async t => {
  const f = await fixture(t);
  const url = "/api/assistant/conversations";
  const form = { intent: "specialist", locale: "en", name: "Visitor", email: "visitor@example.test", text: "What do I send?", consent: true,
    contactMode: "email", clientRequestId: require("node:crypto").randomUUID() };
  assert.equal((await f.request(url, "POST", {...form, email: "", phone: "+996111222333"})).json.error, "contact_required");
  assert.equal((await f.request(url, "POST", {...form, text: ""})).json.error, "text_required");
  await f.request("/api/admin/assistant/presence", "POST", {online: true}, f.admin);
  const otherProcess = f.restart();
  const replies = await Promise.all([f.request(url, "POST", form), f.request(url, "POST", form, {}, otherProcess)]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 201]);
  const receipt = replies[0].json;
  assert.equal(receipt.id, replies[1].json.id); assert.equal(receipt.token, replies[1].json.token);
  assert.equal(receipt.conversation.status, "callback"); assert.equal(receipt.conversation.messages[0].text, form.text);
  assert.equal(f.notifications.length, 1); assert.equal(f.calls.length, 0);
  const again = await f.request(url, "POST", form);
  assert.equal(again.json.notificationSent, true);
  const stored = await fs.readFile(path.join(f.assistant.dataDir, "conversations.json"), "utf8");
  assert(!stored.includes(form.clientRequestId)); assert(!stored.includes(receipt.token));
  assert(!again.text.includes("requestHash")); assert(!again.text.includes("mailAccepted"));
});

test("a retried first live question remains private, sends one notification and cannot resurrect a forgotten chat", async t => {
  const f = await fixture(t), entry = "/api/assistant/conversations", modern = { "x-chat-session": "1" };
  const presence = "/api/admin/assistant/presence", session = "/api/assistant/session";
  await f.request(presence, "POST", {online: true}, f.admin);
  const input = { locale: "ru", intent: "specialist", name: "Геолог", text: "Уточните метод", consent: true,
    contactMode: "chat", clientRequestId: require("node:crypto").randomUUID() };
  const first = await f.request(entry, "POST", input, modern);
  assert.equal(first.status, 201);
  const id = first.json.id;
  assert.equal(first.json.conversation.status, "waiting");
  await f.request(presence, "POST", {online: false}, f.admin);
  const afterLoss = await f.request(entry, "POST", input, modern);
  assert.equal(afterLoss.status, 200);
  assert.equal(afterLoss.json.id, id);
  assert.equal(afterLoss.json.token, first.json.token);
  assert.equal(f.notifications.length, 1);
  const visitor = { ...modern, cookie: afterLoss.headers.get("set-cookie").split(";")[0] };
  assert.equal((await f.request(session, "GET", undefined, visitor)).json.conversation.id, id);
  const altered = await f.request(entry, "POST", { ...input, name: "Другой посетитель" }, modern);
  assert.equal(altered.json.error, "contact_required");
  assert(!altered.text.includes(id)); assert(!altered.headers.has("set-cookie"));
  // The same nonce with different contact information identifies an independent question.
  const unrelated = await f.request(entry, "POST", { ...input, email: "other@example.test" }, modern);
  assert.equal(unrelated.status, 201);
  assert.notEqual(unrelated.json.id, id);
  await f.request(session + "/forget", "POST", {id}, visitor);
  const replay = await f.request(entry, "POST", input, modern);
  assert.equal(replay.status, 409); assert.equal(replay.json.error, "conversation_exists");
  assert(!replay.headers.has("set-cookie")); assert(!replay.text.includes(first.json.token));
});

test("an existing chat can submit a separate email form without duplicate messages or repeated notifications", async t => {
  const f = await fixture(t), chat = await f.create(), url = "/api/assistant/conversations/" + chat.id + "/handoff";
  const online = {name: "Visitor", consent: true, contactMode: "chat"};
  assert.equal((await f.request(url, "POST", online, chat.headers)).json.error, "contact_required");
  await f.request("/api/admin/assistant/presence", "POST", {online: true}, f.admin);
  assert.equal((await f.request(url, "POST", online, chat.headers)).json.conversation.status, "waiting");
  await f.request("/api/admin/assistant/conversations/" + chat.id + "/claim", "POST", {}, f.admin);
  f.advance(3600001); // A new visit to the same conversation, after the operator has left.
  const form = {name: "Visitor", email: "visitor@example.test", text: "Please reply by email.", consent: true,
    contactMode: "email", clientRequestId: require("node:crypto").randomUUID()};
  const sent = await f.request(url, "POST", form, chat.headers);
  assert.equal(sent.json.conversation.status, "callback"); assert.equal(sent.json.notificationSent, true);
  const again = await f.request(url, "POST", form, chat.headers);
  assert.equal(again.json.notificationSent, true);
  assert.equal(again.json.conversation.messages.filter(item=>item.text === form.text).length, 1);
  assert.equal(f.notifications.length, 2);
  assert.equal(f.notifications[1].contact.email, form.email);
});

test("assistant managers see only conversations shared with staff by the visitor", async t => {
  const f = await fixture(t);
  const manager = { ...f.admin, "x-staff-role": "assistant_manager" };
  const otherManager = { ...manager, "x-staff-id": "staff-2" };
  const list = "/api/admin/assistant/conversations";
  const privateChat = await f.create(), sharedChat = await f.create();
  await f.request("/api/assistant/conversations/" + privateChat.id + "/messages", "POST", { text: "Assistant-only message" }, privateChat.headers);
  assert.equal((await f.request(list, "GET", undefined, f.admin)).json.conversations.length, 2);
  assert.deepEqual((await f.request(list, "GET", undefined, manager)).json.conversations, []);
  assert.equal((await f.request(list + "/" + privateChat.id, "GET", undefined, manager)).status, 404);
  assert.equal((await f.request(list + "/" + privateChat.id + "/close", "POST", {}, manager)).status, 404);
  await f.request("/api/admin/assistant/presence", "POST", { online: true }, manager);
  const visitor = "/api/assistant/conversations/" + sharedChat.id;
  assert.equal((await f.request(visitor + "/handoff", "POST", { name: "Test visitor", consent: true }, sharedChat.headers)).status, 200);
  const adminChat = list + "/" + sharedChat.id;
  const rows = (await f.request(list, "GET", undefined, manager)).json.conversations;
  assert.deepEqual(rows.map(item => item.id), [sharedChat.id]);
  assert.equal((await f.request(adminChat, "GET", undefined, manager)).status, 200);
  assert.equal((await f.request(adminChat + "/claim", "POST", {}, manager)).status, 200);
  assert.equal((await f.request(adminChat + "/close", "POST", {}, otherManager)).status, 409);
  assert.equal((await f.request(adminChat + "/messages", "POST", { text: "Staff response" }, manager)).status, 200);
  assert.equal((await f.request(adminChat + "/close", "POST", {}, manager)).json.conversation.status, "closed");
});

test("an explicit handoff wins over a model response already in progress", async t => {
  let resolveAnswer, started; const beginning = new Promise(resolve => { started = resolve; });
  const f = await fixture(t, { answer: async () => { started(); return new Promise(resolve => { resolveAnswer = resolve; }); } });
  const one = await f.create(), base = "/api/assistant/conversations/" + one.id;
  await f.request("/api/admin/assistant/presence", "POST", { online: true }, f.admin);
  const answer = f.request(base + "/messages", "POST", { text: "Question", clientMessageId: "msg-1" }, one.headers); await beginning;
  let response = await f.request(base + "/messages", "POST", { text: "Question", clientMessageId: "msg-1" }, one.headers); assert.equal(response.status, 200); assert.equal(response.json.conversation.messages.filter(item => item.actor === "user").length, 1);
  response = await f.request(base + "/handoff", "POST", { name: "Visitor", email: "visitor@example.test", consent: true }, one.headers); assert.equal(response.json.conversation.status, "waiting");
  resolveAnswer({ text: "This late AI response must not appear", mode: "ai" }); response = await answer; assert.equal(response.status, 200); assert.equal(response.json.conversation.status, "waiting"); assert(!response.text.includes("This late AI response"));
});

test("rate limits, retention and failure fallback remain honest", async t => {
  const f = await fixture(t, { answer: async () => { throw new Error("PRIVATE PROVIDER SECRET"); } }), one = await f.create(), base = "/api/assistant/conversations/" + one.id;
  let response = await f.request(base + "/messages", "POST", { text: "Question" }, one.headers); assert.equal(response.status, 200); assert.equal(response.json.conversation.mode, "unavailable"); assert.equal(response.json.conversation.needsHuman, true); assert(!response.text.includes("PRIVATE"));
  for (let i = 0; i < 11; i++) assert.equal((await f.request(base + "/messages", "POST", { text: "Question " + i }, one.headers)).status, 200);
  response = await f.request(base + "/messages", "POST", { text: "Too many" }, one.headers); assert.equal(response.status, 429);
  f.advance(31 * 86400000); response = await f.request(base, "GET", undefined, one.headers); assert.equal(response.status, 404);
  const raw = await fs.readFile(path.join(f.assistant.dataDir, "conversations.json"), "utf8"); assert(!raw.includes(one.id));
});

test("a visitor can start a private staff chat directly with the automated assistant switched off", async t => {
  const f = await fixture(t);
  f.data.assistant.enabled = false;
  f.data.assistant.specialistEnabled = true;
  const path = "/api/assistant/conversations";
  const payload = { intent: "specialist", locale: "kg", name: "Visitor", text: "What sample mass do you require?", consent: true };
  assert.equal((await f.request(path, "POST", { ...payload, consent: false })).json.error, "consent_required");
  assert.equal((await f.request(path, "POST", payload)).json.error, "contact_required");
  const start = await f.request(path, "POST", { ...payload, email: "visitor@example.test" });
  assert.equal(start.status, 201);
  const { conversation, token, id } = start.json;
  assert.equal(conversation.status, "callback");
  assert.equal(conversation.locale, "kg");
  assert.deepEqual(conversation.messages.map(message => message.actor), ["user", "system"]);
  assert.equal(f.notifications.length, 1);
  assert.equal(f.notifications[0].conversation.messages[0].text, payload.text);
  await f.request(path + "/" + id + "/messages", "POST", { text: "One more detail" }, { "x-chat-token": token });
  assert.equal(f.calls.length, 0);
  assert.equal((await f.request(path, "POST", { locale: "ru", consent: true })).json.error, "assistant_disabled");
  f.data.assistant.specialistEnabled = false;
  assert.equal((await f.request(path, "POST", payload)).json.error, "assistant_disabled");
});

test("an ordinary operator can take over a disconnected colleague only after administrator reassignment", async t => {
  const f = await fixture(t);
  const otherProcess = f.restart();
  const presence = "/api/admin/assistant/presence";
  const staff = ["staff-one", "staff-two"].map(id => ({ ...f.admin, "x-staff-id": id, "x-staff-role": "assistant_manager" }));
  await Promise.all(staff.map((headers, index) => f.request(presence, "POST", { online: true }, headers, index ? otherProcess : f.assistant)));
  // A second tab belongs to the same specialist. Closing it leaves the first tab online.
  await f.request(presence, "POST", { online: true, client: "second-tab" }, staff[0]);
  assert.equal((await f.request("/api/assistant/config")).json.onlineCount, 2);
  await f.request(presence, "POST", { online: false, client: "second-tab" }, staff[0]);
  const config = await f.request("/api/assistant/config");
  assert.equal(config.json.onlineCount, 2);
  assert(!config.text.includes("staff-one"));
  const start = await f.request("/api/assistant/conversations", "POST", { intent: "specialist", name: "Visitor", consent: true, text: "My question" });
  assert.equal(start.status, 201);
  assert.equal(start.json.conversation.status, "waiting");
  const url = "/api/admin/assistant/conversations/" + start.json.id;
  const claims = await Promise.all(staff.map((headers, index) => f.request(url + "/claim", "POST", {}, headers, index ? otherProcess : f.assistant)));
  assert.deepEqual(claims.map(result => result.status).sort(), [200, 409]);
  const winner = claims.findIndex(result => result.status === 200);
  const other = 1 - winner;
  assert.equal((await f.request(url + "/messages", "POST", { text: "Unexpected second reply" }, staff[other])).status, 409);
  await f.request(presence, "POST", { online: false }, staff[winner]);
  assert.equal((await f.request("/api/assistant/config")).json.onlineCount, 1);
  assert.equal((await f.request(url + "/claim", "POST", {}, staff[other])).status, 409);
  const [entry] = await f.assistant.journalRecords();
  await f.assistant.editJournalConversation(entry.id, { expectedVersion: entry.version, actor: {id:"owner",name:"Admin"}, owner:{id:staff[other]["x-staff-id"],name:"Assigned specialist"} });
  assert.equal((await f.request(url + "/claim", "POST", {}, staff[other])).status, 200);
  await f.request(url + "/messages", "POST", { text: "Reply from the available specialist" }, staff[other]);
  const visitor = await f.request("/api/assistant/conversations/" + start.json.id, "GET", undefined, { "x-chat-token": start.json.token });
  assert.equal(visitor.json.conversation.messages.at(-1).text, "Reply from the available specialist");
  assert(!visitor.text.includes("staff-one"));
  assert(!visitor.text.includes("staff-two"));
  assert.equal(f.calls.length, 0);
});

test("support users receive only shared conversations, identify replies by name and receive visitor event IDs", async t => {
  const f = await fixture(t, {
    authorizeAdmin: async req => {
      const id = req.headers["x-support-id"];
      if (!id) throw Object.assign(new Error("unauthorized"), { status: 401, code: "unauthorized" });
      return { id, role: "support", username: "manager" + id, fullName: id === "1" ? "Акыл Беков" : "manager2", canManageSupportPrices: id === "2" };
    }
  });
  const operator = { "x-support-id": "1" }, colleague = { "x-support-id": "2" };
  const inbox = "/api/support/assistant/conversations", presence = "/api/support/assistant/presence";
  const privateChat = await f.create();
  assert.equal((await f.request("/api/admin/assistant/conversations", "GET", undefined, operator)).status, 403);
  assert.equal((await f.request(inbox)).status, 401);
  assert.equal((await f.request(inbox + "/" + privateChat.id, "GET", undefined, operator)).status, 404);
  await f.request(presence, "POST", { online: true, client: "operator-tab" }, operator);
  await f.request(presence, "POST", { online: true, client: "colleague-tab" }, colleague);
  // Once-a-minute background timer throttling must not disconnect a willing operator.
  f.advance(85000);
  assert.equal((await f.request("/api/assistant/config")).json.onlineCount, 2);
  const start = await f.request("/api/assistant/conversations", "POST", {
    intent: "specialist", name: "Клиент", consent: true, text: "Уточните условия"
  });
  const visitorUrl = "/api/assistant/conversations/" + start.json.id;
  const visitorToken = { "x-chat-token": start.json.token };
  const chat = inbox + "/" + start.json.id;
  const list = () => f.request(inbox, "GET", undefined, operator);
  const first = (await list()).json.conversations[0];
  assert.equal(first.lastVisitorId, start.json.conversation.messages[0].id);
  assert.equal(first.lastVisitorAt, start.json.conversation.messages[0].createdAt);
  assert.equal(first.lastMessage.actor, "system");
  await f.request(visitorUrl + "/messages", "POST", { text: "Уточнение" }, visitorToken);
  const next = (await list()).json.conversations[0];
  assert.notEqual(next.lastVisitorId, first.lastVisitorId);
  assert.equal((await f.request(chat + "/claim", "POST", {}, operator)).status, 200);
  assert.equal((await f.request(chat + "/claim", "POST", {}, colleague)).status, 409);
  assert.equal((await f.request(chat + "/close", "POST", {}, colleague)).status, 409);
  assert.equal((await f.request(chat + "/messages", "POST", { text: "Здравствуйте" }, operator)).status, 200);
  const reply = await f.request(visitorUrl, "GET", undefined, visitorToken);
  assert.equal(reply.json.conversation.messages.at(-1).staffName, "Акыл Беков");
  assert(!reply.text.includes("manager1"));
  assert.equal((await list()).json.conversations[0].lastVisitorId, next.lastVisitorId);
  // After disconnection, the new owner's login cannot become a public message label.
  await f.request(presence, "POST", { online: false, client: "operator-tab" }, operator);
  const ordinary = { "x-support-id": "4" };
  await f.request(presence, "POST", { online:true }, ordinary);
  assert.equal((await f.request(chat + "/claim", "POST", {}, ordinary)).status, 409);
  assert.equal((await f.request(chat + "/claim", "POST", {}, colleague)).status, 200);
  await f.request(chat + "/messages", "POST", { text: "Продолжим" }, colleague);
  const takeover = await f.request(visitorUrl, "GET", undefined, visitorToken);
  assert.equal(takeover.json.conversation.messages.at(-1).staffName, "");
  assert(!takeover.text.includes("manager2"));
  await f.request(presence, "POST", { online:false }, ordinary);
  f.advance(70000);
  assert.equal((await f.request("/api/assistant/config")).json.onlineCount, 0);
});

test("journal starts at the human handoff and archives the facts without credentials or a transcript", async t => {
  const f = await fixture(t);
  const ai = await f.create();
  const visitor = "/api/assistant/conversations/" + ai.id;
  await f.request(visitor + "/messages", "POST", {text: "Расскажите о лаборатории"}, ai.headers);
  assert.deepEqual(await f.assistant.journalRecords(), []);
  f.advance(1200000);
  await f.request(visitor + "/handoff", "POST", { name:"Клиент архива", email:"journal@example.test", phone:"+996555000417", consent:true, text:"Вопрос о воде" }, ai.headers);
  let [entry] = await f.assistant.journalRecords();
  const received = new Date(f.options.now()).toISOString();
  assert.equal(entry.requestedAt, received); assert.equal(entry.requestedVia, "offline");
  assert.equal(entry.firstResponseAt, null); assert.equal(entry.subject, "Вопрос о воде");
  const staff = "/api/admin/assistant/conversations/" + ai.id;
  await f.request("/api/admin/assistant/presence", "POST", {online:true}, f.admin);
  f.advance(60000);
  assert.equal((await f.request(staff + "/claim", "POST", {}, f.admin)).status, 200);
  [entry] = await f.assistant.journalRecords();
  assert.equal(entry.assignedTo, "staff-1"); assert.equal(entry.acceptedAt, new Date(f.options.now()).toISOString());
  assert.equal(entry.firstResponseAt, null);
  f.advance(1000);
  await f.request(staff + "/messages", "POST", {text:"Первый ответ специалиста"}, f.admin);
  const replied = new Date(f.options.now()).toISOString();
  f.advance(2000);
  await f.request(visitor + "/close", "POST", {}, ai.headers);
  const completed = new Date(f.options.now()).toISOString();
  const before = (await f.assistant.journalRecords())[0];
  assert.equal(before.firstResponseAt, replied); assert.equal(before.firstResponseChannel, "chat");
  assert.equal(before.completedAt, completed);
  assert.deepEqual(before.events.map(e => e.type), ["requested","claimed","responded","closed"]);
  f.advance(366 * 86400000);
  const after = (await f.restart().journalRecords())[0];
  assert(after.archived); assert.equal(after.id, ai.id); assert.equal(after.requestedAt, received);
  assert.equal(after.firstResponseAt, replied); assert.equal(after.completedAt, completed);
  assert.equal(after.contact, null); assert.equal(after.subject, ""); assert.equal(after.events.length, 4);
  const archivedBytes = await fs.readFile(path.join(f.assistant.dataDir, "journal-archive", ai.id + ".json"), "utf8");
  for (const privateValue of [ai.token, "Клиент архива", "journal@example.test", "+996555000417", "Вопрос о воде", "Первый ответ специалиста", "tokenHash", "browserSessions", "messages"]) {
    assert(!archivedBytes.includes(privateValue));
    assert(!JSON.stringify(after).includes(privateValue));
  }
  assert.equal((await f.request(visitor, "GET", undefined, ai.headers)).status, 404);
  const newOwner = {id:"next",name:"Другой специалист"};
  const changes = { owner:newOwner, actor:{id:"owner",name:"Admin"}, expectedVersion:after.version };
  const updated = await f.assistant.editJournalConversation(ai.id, changes);
  assert.equal(updated.assignedTo, newOwner.id);
  assert.equal((await f.assistant.journalRecords())[0].version, updated.version);
  await assert.rejects(f.assistant.editJournalConversation(ai.id, changes), {code:"inquiry_conflict"});
  await assert.rejects(f.assistant.withJournalLock(() => null, {id:ai.id,expectedVersion:after.version}), {code:"inquiry_conflict"});
});

test("legacy journal gathers confirmed historical facts and ignores AI-only closures", async t => {
  const f = await fixture(t);
  const privateThread = await f.create(), human = await f.create(), untouched = await f.create();
  await f.request("/api/assistant/conversations/" + privateThread.id + "/close", "POST", {}, privateThread.headers);
  const file = path.join(f.assistant.dataDir,"conversations.json");
  const state = JSON.parse(await fs.readFile(file,"utf8"));
  const legacy = state.conversations.find(row => row.id === human.id);
  legacy.status = "closed"; legacy.contact = { name:"Посетитель",email:"client@example.test",consentAt:"2026-11-09T04:02:00.000Z" };
  legacy.messages.push(
    {actor:"system",createdAt:"2026-11-09T04:02:00.000Z",text:"Сейчас живой оператор недоступен. Запрос на обратную связь сохранён; специалист рассмотрит его в рабочее время лаборатории."},
    {actor:"system",createdAt:"2026-11-09T05:00:00.000Z",text:"К диалогу подключился специалист SAEL."},
    {actor:"staff",createdAt:"2026-11-09T05:01:00.000Z",text:"Ответ",staffName:"Специалист"},
    {actor:"system",createdAt:"2026-11-09T05:15:00.000Z",text:"Диалог завершён."}
  );
  const missing = state.conversations.find(row => row.id === untouched.id);
  missing.handoffConsentAt = legacy.contact.consentAt; missing.contact = legacy.contact; missing.status = "closed";
  await fs.writeFile(file,JSON.stringify(state));
  const records = await f.assistant.journalRecords();
  assert.equal(records.length,2);
  const recovered = records.find(r=>r.id===human.id);
  assert.equal(recovered.requestedAt,legacy.contact.consentAt);
  assert.equal(recovered.firstResponseAt,"2026-11-09T05:01:00.000Z");
  assert.equal(recovered.completedAt,"2026-11-09T05:15:00.000Z");
  const unknown = records.find(r=>r.id===untouched.id);
  assert.equal(unknown.assignedAt,null); assert.equal(unknown.firstResponseAt,null); assert.equal(unknown.completedAt,null);
});

test("backdated journal responses keep actual and recording times, and related quotations keep their own responses", async t => {
  const reference = "SAEL-20261109-00001", earlier = "2026-11-09T02:00:00.000Z";
  const f = await fixture(t,{quoteStore: {
    detail: async () => ({receivedAt:earlier}),
    discussionJournal: async () => ({fields:{person:"Client",email:"visit@example.test",phone:"",language:"ru"},
      owner:{id:"operator",name:"Специалист"},assignedAt:earlier,status:"new",statusAt:earlier})
  }});
  const raw = await f.request("/api/assistant/quote-discussion","POST",{reference,receipt:"fixture-receipt",consent:true});
  assert.equal(raw.status,200);
  let [record] = await f.assistant.journalRecords();
  assert.deepEqual(record.quotes,[reference]); assert.equal(record.assignedTo,"operator");
  assert.equal(record.linkTimes[reference], new Date(f.options.now()).toISOString());
  const patch = { reference, actor:{id:"a",name:"Администратор"}, expectedVersion:record.version, firstResponseChannel:"phone", respondedAt:"2026-11-09T03:00:00.000Z" };
  await assert.rejects(f.assistant.editJournalConversation(record.id,{...patch,respondedAt:"2026-11-09T00:00:00.000Z"}), {code:"inquiry_update_invalid"});
  await assert.rejects(f.assistant.editUnlinkedQuote(reference, () => assert.fail("linked quote must not be independently modified")), {code:"inquiry_conflict"});
  await assert.rejects(f.assistant.editJournalConversation(record.id,patch,() => { throw new Error("abort"); }),/abort/);
  assert.equal((await f.assistant.journalRecords())[0].version,record.version);
  record = await f.assistant.editJournalConversation(record.id,patch);
  const response = record.events.find(e=>e.type==="responded");
  assert.equal(response.reference,reference); assert.equal(response.at,patch.respondedAt);
  assert.equal(response.recordedAt,new Date(f.options.now()).toISOString()); assert.equal(response.actorName,"Администратор");
  assert.equal(record.journalEdits[reference].firstResponseChannel,"phone");
  f.advance(366 * 86400000);
  assert((await f.assistant.journalRecords())[0].archived);
  await assert.rejects(f.assistant.editUnlinkedQuote(reference,()=>assert.fail()),{code:"inquiry_conflict"});
});

test("an abandoned partial lock from a crashed process is recovered", async t => {
  const f = await fixture(t), one = await f.create(), lock = path.join(f.assistant.dataDir, ".write-lock");
  await fs.writeFile(lock, "{partial"); const old = new Date(Date.now() - 180000); await fs.utimes(lock, old, old);
  const response = await f.request("/api/assistant/conversations/" + one.id + "/messages", "POST", { text: "Recovery check" }, one.headers); assert.equal(response.status, 200);
});
