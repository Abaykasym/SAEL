"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { createQuoteStore, quoteParameters, formatQuantity } = require("../quote-requests");
const seed = require("../cms-seed.json");

const first = seed.priceEntries[0];
const second = seed.priceEntries[1];
const line = { id: first.id, quantity: 12, unit: "sample" };

// Reproduce an on-disk request from the original release, before daily numbering existed.
async function seedLegacyQuote(dataDir, fields, key, upload = null) {
  const sha = value => createHash("sha256").update(value).digest("hex");
  const reference = "SAEL-" + sha(key.toLowerCase()).slice(0, 24).toUpperCase();
  const dir = path.join(dataDir, "quote-requests", reference);
  const attachment = upload && { filename: upload.filename, mime: upload.mime, size: upload.size };
  const choices = fields.quote_items.map(({ id, quantity, unit }) => ({ id, quantity, unit }));
  const fingerprint = sha(JSON.stringify([{ ...fields, quote_items: choices }, attachment, upload && sha(upload.content)]));
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "request.json"), JSON.stringify({
    reference, receivedAt: "2026-11-25T09:00:00.000Z", fields, attachment, fingerprint
  }));
  if (upload) await fs.writeFile(path.join(dir, "attachment"), upload.content);
  return reference;
}

test("quote selection uses the published catalogue, bounded quantities, units and valid dates", () => {
  const selected = items => quoteParameters({ quote_items: JSON.stringify(items) }, seed);
  const result = selected([line, { id: second.id, quantity: 2.125, unit: "kg" }]);
  assert.equal(result.quote_items[0].title, first.title.ru);
  assert.equal(result.quote_items[0].code, first.code);
  assert.equal(result.quote_items[1].quantity, 2.125);
  assert.equal(formatQuantity(1, "sample"), "1 проба");
  assert.equal(formatQuantity(2, "batch"), "2 партии");
  assert.equal(formatQuantity(4.125, "kg"), "4,125 кг");
  assert.deepEqual(quoteParameters({}, null), { urgency: "standard", language: "ru", quote_items: [] });
  for (const [items, code] of [
    [[line, line], "quote_items_invalid"], [[{ ...line, title: "client-supplied" }], "quote_items_invalid"],
    [[{ ...line, id: "missing" }], "quote_catalogue_changed"], [[{ ...line, unit: "invalid" }], "quote_unit_invalid"],
    ...[0, -1, 1000001, 2.5, "4"].map(quantity => [[{ ...line, quantity }], "quote_quantity_invalid"]),
    [[{ ...line, quantity: 0.0009, unit: "kg" }], "quote_quantity_invalid"]
  ]) assert.throws(() => selected(items), { code });
  for (const flag of [{ enabled: false }, { status: "draft" }]) {
    assert.throws(() => quoteParameters({ quote_items: JSON.stringify([line]) }, { priceEntries: [{ ...first, ...flag }] }), { code: "quote_catalogue_changed" });
  }
  assert.throws(() => quoteParameters({ quote_items: "[]", deadline: "2027-02-31" }, seed), { code: "deadline_invalid" });
  assert.throws(() => quoteParameters({ urgency: "other" }, seed), { code: "urgency_invalid" });
});

test("concurrent retries of one quote produce one receipt and one staff notification opportunity", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sael-quote-store-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = createQuoteStore(dir);
  const fields = { company: "test", person: "test", ...quoteParameters({ quote_items: JSON.stringify([line]) }, seed) };
  const key = randomUUID();
  const saved = await Promise.all([store.accept(fields, null, key), store.accept(fields, null, key)]);
  assert.equal(saved[0].reference, saved[1].reference);
  assert.equal(saved.filter(item => item.created).length, 1);
  const { reference } = saved[0];
  await assert.rejects(store.accept({ ...fields, company: "different request" }, null, key), { code: "quote_key_conflict" });
  const records = (await fs.readdir(path.join(dir, "quote-requests"))).filter(name => !name.startsWith("."));
  assert.deepEqual(records, [reference]);
  assert.equal((await store.detail(reference)).delivery, "pending");
  await store.markDelivery(reference, "failed");
  assert.equal((await store.list(1)).requests[0].delivery, "failed");
});

test("daily receipts are unique across workers and survive retries after Bishkek midnight and restart", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sael-quote-number-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let time = "2026-12-31T17:59:59.000Z";
  const now = () => new Date(time);
  const fields = { company: "test", ...quoteParameters({}, null) };
  const stores = [createQuoteStore(dir, now), createQuoteStore(dir, now)];
  const keys = Array.from({ length: 8 }, () => randomUUID());
  const records = await Promise.all(keys.map((key, i) => stores[i % 2].accept(fields, null, key)));
  const expected = keys.map((_, i) => "SAEL-20261231-" + String(i + 1).padStart(5, "0"));
  assert.ok(records.every(record => record.created));
  assert.deepEqual(records.map(record => record.reference).sort(), expected);

  time = "2026-12-31T18:00:00.000Z"; // January 1, 00:00 in Bishkek.
  const reopened = createQuoteStore(dir, now);
  assert.deepEqual(await reopened.accept(fields, null, keys[0]), { reference: records[0].reference, created: false });
  await assert.rejects(reopened.accept({ ...fields, company: "changed" }, null, keys[0]), { code: "quote_key_conflict" });
  assert.equal((await reopened.accept(fields, null, randomUUID())).reference, "SAEL-20270101-00001");
  assert.equal((await createQuoteStore(dir, now).accept(fields, null)).reference, "SAEL-20270101-00002");
  assert.equal((await reopened.list(1)).total, keys.length + 2);
});

test("retrying a legacy key reuses its original receipt without creating another quote", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sael-quote-legacy-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const fields = { company: "archived", ...quoteParameters({ quote_items: JSON.stringify([line]) }, seed) };
  const key = randomUUID(), reference = await seedLegacyQuote(dir, fields, key);
  const store = createQuoteStore(dir, () => new Date("2026-12-01T08:00:00Z"));
  assert.deepEqual(await store.accept(fields, null, key), { reference, created: false });
  await assert.rejects(store.accept({ ...fields, company: "changed" }, null, key), { code: "quote_key_conflict" });
  assert.equal((await store.accept(fields, null, randomUUID())).reference, "SAEL-20261201-00001");
  assert.equal((await store.list(1)).total, 2);
});

async function localApp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sael-quote-http-"));
  const token = randomUUID();
  // The test transport writes only local files and never opens an SMTP connection.
  const bootstrap = [
    'const fs = require("node:fs/promises"), path = require("node:path");',
    'require("nodemailer").createTransport = () => ({async sendMail(mail) {',
    'if (mail.subject.includes("SMTP-OFFLINE")) throw new Error("Test failure");',
    'await fs.appendFile(path.join(process.env.CMS_DATA_DIR, "mail.jsonl"), JSON.stringify(mail) + "\\n");',
    'return {rejected:mail.subject.includes("PARTIAL-SMTP") ? [mail.to.at(-1)] : []}; }});',
    'require("./server");'
  ].join("\n");
  const proc = spawn(process.execPath, ["-e", bootstrap], {
    cwd: path.join(__dirname, ".."), windowsHide: true,
    env: { ...process.env, NODE_ENV: "test", PORT: "0", SAEL_BIND_HOST: "127.0.0.1", CMS_DATA_DIR: dir,
      PUBLIC_ORIGIN: "", CMS_PUBLIC_ORIGIN: "", CMS_SETUP_TOKEN: token, SMTP_HOST: "test.invalid",
      SMTP_USER: "test", SMTP_PASS: "test", SAEL_FROM: "lab@example.invalid", SAEL_QUOTE_TO: "staff@example.invalid" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  t.after(async () => {
    if (proc.exitCode === null && proc.signalCode === null) { const exited = once(proc, "exit"); proc.kill(); await exited; }
    await fs.rm(dir, { recursive: true, force: true });
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  let output = "";
  try {
    while (!/localhost:\d+/.test(output)) {
      const [chunk] = await once(proc.stdout, "data", { signal: controller.signal });
      output += chunk;
    }
  } finally { clearTimeout(timer); }
  const origin = "http://127.0.0.1:" + output.match(/localhost:(\d+)/)[1];
  async function adminPost(url, payload, session = {}) {
    return fetch(origin + url, {
      method: "POST", headers: { origin, "content-type":"application/json", ...session }, body: JSON.stringify(payload)
    });
  }
  async function submit(input = {}, attachment = false) {
    const form = new FormData();
    const values = { company: "Lab sample", person: "Test", email: "client@example.invalid", phone: "+996000000000", consent: "yes", ...input };
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    if (attachment) form.set("technical_assignment", new Blob(["%PDF-test"], { type:"application/pdf" }), typeof attachment === "string" ? attachment : "task.pdf");
    return fetch(origin + "/api/quote-request", { method:"POST", body: form });
  }
  return { origin, dir, token, adminPost, submit };
}

test("multipart submission reaches private inbox, staff email, localized confirmation and authenticated attachment download", async t => {
  const app = await localApp(t);
  const username = "test-admin", password = randomUUID();
  const setup = await app.adminPost("/api/admin/setup", { token: app.token, username, password });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get("set-cookie").split(";")[0];
  const headers = { cookie, "x-csrf-token": (await setup.json()).csrfToken };
  const url = app.origin + "/api/admin/quote-requests";
  const oldFile = Buffer.from("%PDF-legacy");
  const legacyFields = { company: "Earlier customer", person: "Geologist", ...quoteParameters({}, null) };
  const legacy = await seedLegacyQuote(app.dir, legacyFields, randomUUID(), {
    filename: "earlier.pdf", mime: "application/pdf", size: oldFile.length, content: oldFile
  });
  const payload = { quote_items: JSON.stringify([line]), urgency: "urgent", comment: "Bilingual report",
    deadline: "2027-03-05", language: "en", request_key: randomUUID() };
  const response = await app.submit(payload, true);
  assert.equal(response.status, 200);
  const { reference, canDiscuss } = await response.json();
  assert.equal(canDiscuss, true);
  assert.match(response.headers.get("set-cookie"), /sael_quote_link_v1=[A-Za-z0-9_-]{43}; Path=\/api\/assistant\/quote-discussion; HttpOnly; SameSite=Strict; Max-Age=600/);
  assert.match(reference, /^SAEL-\d{8}-00001$/);
  const again = await app.submit(payload, true);
  assert.equal((await again.json()).reference, reference);
  assert.equal((await fetch(url)).status, 401);
  const createManager = await app.adminPost("/api/admin/users", { username:"manager", password, role:"assistant_manager" }, headers);
  assert.equal(createManager.status, 201);
  const manager = await app.adminPost("/api/admin/login", { username:"manager", password });
  const managerHeaders = { cookie: manager.headers.get("set-cookie").split(";")[0] };
  for (const target of [url, url + "/routing", url + "/" + reference, url + "/" + reference + "/attachment"]) {
    assert.equal((await fetch(target, { headers:managerHeaders })).status, 403);
  }
  const inbox = await (await fetch(url, { headers })).json();
  assert.equal(inbox.total, 2);
  assert.equal(inbox.requests.find(item => item.reference === reference).urgency, "urgent");
  assert.equal(inbox.requests.find(item => item.reference === legacy).company, legacyFields.company);
  const earlier = await fetch(url + "/" + legacy, { headers });
  assert.equal(earlier.status, 200);
  assert.equal((await earlier.json()).request.reference, legacy);
  const earlierFile = await fetch(url + "/" + legacy + "/attachment", { headers });
  assert.equal(earlierFile.headers.get("content-disposition"), 'attachment; filename="earlier.pdf"');
  assert.equal(await earlierFile.text(), oldFile.toString());
  const detail = await fetch(url + "/" + reference, { headers });
  assert.equal(detail.headers.get("cache-control"), "no-store");
  const record = (await detail.json()).request;
  assert.equal(record.reference, reference);
  assert.equal(record.fields.quote_items[0].title, first.title.ru);
  assert.equal(record.fields.deadline, payload.deadline);
  assert.equal(record.fields.comment, payload.comment);
  assert.equal(record.attachment.filename, "task.pdf");
  const attachment = await fetch(url + "/" + reference + "/attachment", { headers });
  assert.equal(attachment.headers.get("content-disposition"), 'attachment; filename="task.pdf"');
  assert.equal(await attachment.text(), "%PDF-test");
  const mails = (await fs.readFile(path.join(app.dir, "mail.jsonl"), "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(mails.length, 2);
  for (const mail of mails) {
    assert.ok(mail.subject.includes(reference));
    assert.ok(mail.text.includes(reference));
  }
  assert.ok(mails[0].text.includes(first.title.ru));
  assert.ok(mails[0].text.includes("12 проб") && mails[0].text.includes("срочно") && mails[0].text.includes(payload.comment));
  assert.ok(mails[1].subject.includes("SAEL received") && mails[1].text.includes(reference));
  assert.equal((await app.submit({ quote_items: "[]", research: "" })).status, 400);
  const fileName = "Задание №2 үлгү.pdf";
  const brief = await app.submit({ quote_items: "[]", company:"SMTP-OFFLINE" }, fileName);
  assert.equal(brief.status, 200);
  const offline = (await brief.json()).reference;
  const fileResponse = await fetch(url + "/" + offline + "/attachment", { headers });
  assert.ok(fileResponse.headers.get("content-disposition").endsWith("filename*=UTF-8''" + encodeURIComponent(fileName)));
  assert.equal(await fileResponse.text(), "%PDF-test");
  let delivery;
  for (let attempt = 0; attempt < 20; attempt++) {
    delivery = (await (await fetch(url + "/" + offline, { headers })).json()).request.delivery;
    if (delivery !== "pending") break;
    await delay(10);
  }
  assert.equal(delivery, "failed");
  assert.equal((await app.submit({ research:"Legacy text request", deadline:"By agreement" })).status, 200);
});

test("admin inquiry API protects visitor records, lists active specialists, records answers and enforces revisions",async t=>{
  const app=await localApp(t), path="/api/admin/inquiries", address=app.origin+path;
  const password=randomUUID(), setup=await app.adminPost("/api/admin/setup",{token:app.token,username:"owner",password});
  const cookie=setup.headers.get("set-cookie").split(";")[0], admin={cookie,"x-csrf-token":(await setup.json()).csrfToken};
  assert.equal((await fetch(address)).status,401);
  const cmsUser=await app.adminPost("/api/admin/users",{username:"content.manager",role:"assistant_manager",password},admin);
  assert.equal(cmsUser.status,201);
  const manager=await app.adminPost("/api/admin/login",{username:"content.manager",password});
  assert.equal((await fetch(address,{headers:{cookie:manager.headers.get("set-cookie").split(";")[0]}})).status,403);
  const invite=await app.adminPost("/api/admin/support/invitations",{username:"support1"},admin);
  const activated=await app.adminPost("/api/support/activate",{username:"support1",token:(await invite.json()).token,
    fullName:"Сотрудник SAEL",email:"staff@example.test",password});
  const support=(await activated.json()).user;
  assert.equal((await fetch(address,{headers:{cookie:activated.headers.get("set-cookie").split(";")[0]}})).status,401);
  const {reference}=await (await app.submit({research:"Первая проба"})).json();
  const page=await fetch(address,{headers:admin});
  assert.equal(page.headers.get("cache-control"),"no-store");
  const initial=await page.json();assert.equal(initial.items.length,1);assert.equal(initial.counts.new,1);
  assert.deepEqual(initial.owners,[{id:support.id,name:support.fullName}]);
  const id="quote:"+reference,item=initial.items[0], rowUrl=address+"/"+encodeURIComponent(id);
  assert.equal(item.id,id);assert.equal(item.responseSeconds,null);
  const patch=(data,headers=admin)=>fetch(rowUrl,{method:"PATCH",headers:{origin:app.origin,"content-type":"application/json",...headers},body:JSON.stringify(data)});
  assert.equal((await patch({revision:item.revision,ownerId:support.id},{cookie})).status,403);
  const assigned=await (await patch({revision:item.revision,ownerId:support.id})).json();
  assert.equal(assigned.item.status,"in_progress");assert.equal(assigned.item.firstResponseAt,null);
  assert.equal((await patch({revision:item.revision,status:"closed"})).status,409);
  assert.equal((await patch({revision:assigned.item.revision,firstResponseChannel:"phone",respondedAt:"2099-01-01T00:00:00Z"})).status,400);
  const answered=await (await patch({revision:assigned.item.revision,firstResponseChannel:"email",respondedAt:item.receivedAt})).json();
  assert.equal(answered.item.firstResponseAt,item.receivedAt);
  assert.equal(answered.item.firstResponseChannel,"email");assert.equal(answered.item.responseSeconds,0);
  const data=await (await fetch(rowUrl,{headers:admin})).json();
  assert(data.history.some(row=>row.action==="responded" && row.actor==="owner" && row.recordedAt));
  assert.equal((await fetch(address+"?from=invalid",{headers:admin})).status,400);
  const stats=await (await fetch(address+"?ownerId="+support.id+"&type=quote",{headers:admin})).json();
  assert.deepEqual(stats.metrics,{answered:1,awaitingFirstReply:0,medianResponseSeconds:0,averageResponseSeconds:0});
});

test("routing and outgoing proposal contacts are separate, private and persist across workers", async t => {
  const app = await localApp(t);
  const setup = await app.adminPost("/api/admin/setup", { token: app.token, username:"reviewer", password:randomUUID() });
  const cookie = setup.headers.get("set-cookie").split(";")[0];
  const headers = { cookie, "x-csrf-token":(await setup.json()).csrfToken };
  const route = "/api/admin/quote-requests/routing";
  const get = async url => (await fetch(app.origin + url,{headers})).json();
  const row = (email,enabled=true) => ({email,enabled});
  const recipients = [row("one@example.invalid"),row("two@example.invalid"),row("paused@example.invalid",false)];
  assert.equal((await fetch(app.origin + route)).status,401);
  assert.deepEqual((await get(route)).recipients,[row("staff@example.invalid")]);
  assert.equal((await app.adminPost(route,{revision:0,recipients},{cookie})).status,403);
  for(const wrong of [[],[row("a@example.invalid",false)],[row("none")],[row("a@example.invalid"),row("A@example.invalid")],
    [row("mail@example.invalid\r\nBcc:hidden@example.invalid")],Array(21).fill(row("a@example.invalid"))]) {
    assert.equal((await app.adminPost(route,{revision:0,recipients:wrong},headers)).status,400);
  }
  const saved=await Promise.all([app.adminPost(route,{revision:0,recipients},headers),app.adminPost(route,{revision:0,recipients},headers)]);
  assert.deepEqual(saved.map(response=>response.status).sort(),[200,409]);
  assert.deepEqual((await createQuoteStore(app.dir).routing("old@example.invalid")).recipients,recipients);
  const receipt=await (await app.submit({research:"Ore"})).json();
  assert.deepEqual(Object.keys(receipt).sort(),["canDiscuss","ok","reference"]);
  assert.equal(receipt.canDiscuss, false);
  const detail="/api/admin/quote-requests/"+receipt.reference;
  const workflowUrl=detail+"/workflow";
  const initial=(await get(detail)).request.workflow;
  assert.deepEqual(initial.recipients,[row("client@example.invalid")]);
  const update={...initial,stage:"in_progress",note:"Clarify quantity",recipients:[...initial.recipients,row("buyer@example.invalid")]};
  assert.equal((await app.adminPost(workflowUrl,update,{cookie})).status,403);
  assert.equal((await app.adminPost(workflowUrl,{...update,stage:"unknown"},headers)).status,400);
  assert.equal((await app.adminPost(workflowUrl,update,headers)).status,200);
  assert.equal((await app.adminPost(workflowUrl,update,headers)).status,409);
  const current=(await get(detail)).request.workflow;
  assert.equal(current.updatedBy,"reviewer");
  assert.equal(current.note,update.note);
  assert.deepEqual(current.recipients,update.recipients);
  const store=createQuoteStore(app.dir);
  assert.equal((await store.list(1)).requests[0].stage,"in_progress");
  for(let attempt=0;attempt<40&&(await store.detail(receipt.reference)).delivery==="pending";attempt++) await delay(10);
  const mails=(await fs.readFile(path.join(app.dir,"mail.jsonl"),"utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(mails.length,2);
  assert.deepEqual(mails[0].to,["one@example.invalid","two@example.invalid"]);
  assert.deepEqual(mails[1].to,{address:"client@example.invalid"});
  assert.deepEqual((await get(detail)).request.notifiedRecipients,mails[0].to);
  const partial=(await (await app.submit({company:"PARTIAL-SMTP",research:"Ore"})).json()).reference;
  for(let attempt=0;attempt<40&&(await store.detail(partial)).delivery==="pending";attempt++) await delay(10);
  assert.equal((await store.detail(partial)).delivery,"partial");
  assert.deepEqual((await store.detail(partial)).rejectedRecipients,["two@example.invalid"]);
  assert.equal((await get(route)).revision,1);
  assert.equal((await fetch(app.origin+"/quote-requests/.routing/0000000001.json")).status,404);
  const publicResponse=await fetch(app.origin+"/api/cms/public");
  assert.equal(publicResponse.status,200);
  const publicContent=await publicResponse.text();
  for(const sensitive of ["one@example.invalid","buyer@example.invalid","Clarify quantity"])assert.ok(!publicContent.includes(sensitive));
});
