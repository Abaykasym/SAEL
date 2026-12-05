"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createCms } = require("../cms-server");
const { createAssistant } = require("../assistant-server");
const { createQuoteStore, quoteParameters } = require("../quote-requests");
const seed = require("../cms-seed.json");

async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "sael-quote-discussion-"));
  const keys = ["CMS_DATA_DIR", "CMS_SETUP_TOKEN", "PUBLIC_ORIGIN", "CMS_PUBLIC_ORIGIN", "NODE_ENV"];
  const old = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.CMS_DATA_DIR = path.join(folder, "private");
  process.env.CMS_SETUP_TOKEN = crypto.randomBytes(32).toString("hex");
  delete process.env.PUBLIC_ORIGIN;
  delete process.env.CMS_PUBLIC_ORIGIN;
  process.env.NODE_ENV = "test";
  const cms = createCms({ root: folder, publicRoot: path.join(folder, "public"), seed });
  const store = createQuoteStore(cms.dataDir);
  let now = Date.now();
  const assistant = createAssistant({ root: folder, quoteStore: store, now: () => now, getContent: cms.readSnapshot,
    authorizeAdmin: cms.authorizeAdmin, filterLivePresence: cms.filterLivePresence, notify: async () => ({ sent: false }) });
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (!await assistant.handle(req, res, pathname) && !await cms.handle(req, res, pathname)) {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    assistant.close();
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    for (const [name, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    assert(path.resolve(folder).startsWith(path.join(path.resolve(os.tmpdir()), "sael-quote-discussion-")));
    await fs.rm(folder, { recursive: true, force: true });
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  async function request(url, data, headers = {}, expected = 200) {
    const raw = Buffer.isBuffer(data);
    const response = await fetch(origin + url, { method: data === undefined ? "GET" : "POST",
      headers: { origin, "content-type": raw ? "application/pdf" : "application/json", ...headers },
      body: data === undefined ? undefined : raw ? data : JSON.stringify(data) });
    const bytes = Buffer.from(await response.arrayBuffer());
    const json = response.headers.get("content-type")?.includes("application/json") ? JSON.parse(bytes) : undefined;
    const allowed = Array.isArray(expected) ? expected : [expected];
    assert(allowed.includes(response.status), url + " returned " + response.status + " " + (json?.error || ""));
    return { json, bytes, headers: response.headers };
  }
  const credentials = response => ({
    cookie: response.headers.get("set-cookie").split(";")[0], "x-csrf-token": response.json.csrfToken
  });
  const password = "Local-quote-support-test-password";
  const admin = credentials(await request("/api/admin/setup", { token: process.env.CMS_SETUP_TOKEN, username: "owner", password }));
  async function support(username) {
    const invite = await request("/api/admin/support/invitations", { username }, admin, 201);
    return credentials(await request("/api/support/activate", { username, token: invite.json.token, fullName: "Сотрудник " + username,
      email: username + "@example.test", password }));
  }
  const proposalFiles = async reference => (await fs.readdir(path.join(cms.dataDir, "quote-requests", reference))).filter(name => name.startsWith("proposal-"));
  return { request, support, store, origin, server, proposalFiles, advance(ms) { now += ms; } };
}

// An unchanged byte-for-byte download represents the supplied signed file. The website does not sign it.
const pdf = revision => Buffer.from("%PDF-1.7\n1 0 obj\n(Signed offer " + revision + ")\nendobj\n%%EOF\n");
function browser(response) { return { cookie: response.headers.get("set-cookie").split(";")[0], "x-chat-session": "1" }; }

test("a lost quote discussion response is recoverable only with the original unexpired form cookie", async t => {
  const f = await fixture(t), entry = "/api/assistant/quote-discussion", session = "/api/assistant/session";
  const fields = { company: "Test", person: "Visitor", email: "visitor@example.test", phone: "", ...quoteParameters({}, null) };
  const form = () => ({ cookie: "sael_quote_link_v1=" + crypto.randomBytes(32).toString("base64url"), "x-chat-session": "1" });
  async function submitted() {
    const receipt = crypto.randomUUID();
    const { reference } = await f.store.accept(fields, null, receipt);
    return { receipt, reference, consent: true };
  }
  const body = await submitted(), seed = form();
  const first = await f.request(entry, body, seed, [200, 201]);
  const id = first.json.conversation.id;
  // Deliberately drop Set-Cookie from the first response. Only the accepted form cookie survives.
  await f.request(entry, body, {}, 409);
  await f.request(entry, body, form(), 409);
  const recovered = await f.request(entry, body, seed);
  const visitor = browser(recovered);
  assert.equal(recovered.json.conversation.id, id);
  assert.deepEqual(recovered.json.conversation.quotes, [body.reference]);
  assert.equal(recovered.json.conversation.messages.length, first.json.conversation.messages.length);
  assert.equal((await f.request(session, undefined, visitor)).json.conversation.id, id);
  const other = browser(await f.request("/api/assistant/conversations", { consent: true }, { "x-chat-session": "1" }, 201));
  await f.request(entry, body, { cookie: other.cookie + "; " + seed.cookie }, 409);
  assert.notEqual((await f.request(session, undefined, other)).json.conversation.id, id);
  await f.request(session + "/forget", { id }, visitor);
  await f.request(entry, body, seed, 409);
  const next = await submitted(), nextSeed = form();
  await f.request(entry, next, nextSeed, [200, 201]);
  f.advance(601000);
  await f.request(entry, next, nextSeed, 409);
});

test("a quote receipt opens private support, staff can read the assignment and send immutable proposal versions", async t => {
  const f = await fixture(t), support1 = await f.support("support1"), support2 = await f.support("support2");
  const fields = { company: "Example Ltd.", person: "Заказчик", email: "client@example.test", phone: "+996555000000",
    ...quoteParameters({ quote_items: JSON.stringify([{ id: seed.priceEntries[0].id, quantity: 7, unit: "sample" }]) }, seed) };
  const assignment = pdf("assignment"), receipt = crypto.randomUUID();
  const { reference } = await f.store.accept(fields, { filename: "Техническое задание.pdf", mime: "application/pdf",
    size: assignment.length, content: assignment }, receipt);
  const entry = "/api/assistant/quote-discussion", inbox = "/api/support/assistant/conversations";
  const session = "/api/assistant/session", versioned = { "x-chat-session": "1" };
  const consent = { reference, receipt, consent: true };
  const wrong = await f.request(entry, { ...consent, receipt: crypto.randomUUID() }, versioned, 404);
  assert(!wrong.headers.has("set-cookie"));
  await f.request(entry, { ...consent, consent: false }, versioned, 400);
  await f.request(entry, { ...consent, receipt: "wrong" }, versioned, [400, 404]);
  const first = await f.request(entry, consent, versioned, [200, 201]);
  const customer = browser(first);
  assert.match(first.headers.get("set-cookie"), /HttpOnly/);
  const restored = (await f.request(session, undefined, customer)).json.conversation;
  const { id } = restored;
  assert.deepEqual(restored.quotes, [reference]);
  await f.request(entry, consent, customer, [200, 201]);
  const retried = (await f.request(session, undefined, customer)).json.conversation;
  assert.equal(retried.id, id);
  assert.deepEqual(retried.quotes, [reference]);
  assert.equal(retried.messages.length, restored.messages.length);
  assert(!JSON.stringify(retried).includes(receipt));
  const topic = inbox + "/" + id, staffQuote = topic + "/quotes/" + reference;
  const guestQuote = "/api/assistant/conversations/" + id + "/quotes/" + reference;
  const presence = "/api/support/assistant/presence";
  await f.request(presence, { online: true, client: "one" }, support1);
  await f.request(presence, { online: true, client: "two" }, support2);
  const list = (await f.request(inbox, undefined, support1)).json.conversations;
  assert.equal(list.filter(row => row.id === id).length, 1);
  await f.request(staffQuote, undefined, {}, 401);
  const detail = (await f.request(staffQuote, undefined, support1)).json.request;
  assert.equal(detail.reference, reference); assert.equal(detail.fields.company, fields.company);
  assert.equal(detail.fields.quote_items[0].quantity, 7);
  assert.equal(detail.attachment.filename, "Техническое задание.pdf");
  assert.deepEqual((await f.request(staffQuote + "/attachment", undefined, support1)).bytes, assignment);
  await f.request(guestQuote + "/attachment", undefined, customer, 404);
  const upload = staffQuote + "/proposal";
  await f.request(upload, pdf("1"), support1, 409);
  await f.request(topic + "/claim", {}, support1);
  await f.request(upload, pdf("1"), support2, 409);
  await f.request(upload, pdf("1"), { ...support1, "x-csrf-token": "invalid" }, 403);
  await f.request(upload, Buffer.from("%PDF-1.7\ntruncated"), support1, 400);
  await f.request(upload, pdf("1"), { ...support1, "content-type": "application/octet-stream" }, 415);

  // The browser disconnected midway; no staff message or partial proposal should be published.
  const accepted = new Promise(resolve => f.server.once("request", resolve));
  const interrupted = http.request(f.origin + upload, { method: "POST", headers: {
    ...support1, origin: f.origin, "content-type": "application/pdf", "content-length": 4096
  } });
  interrupted.on("error", () => {});
  interrupted.write("%PDF-1.7\npartial upload");
  const incoming = await accepted;
  const disconnected = new Promise(resolve => incoming.once("aborted", resolve));
  interrupted.destroy();
  await disconnected;
  const incomplete = (await f.request(topic, undefined, support1)).json.conversation;
  assert(!incomplete.messages.some(row => row.proposal));
  assert.deepEqual(await f.proposalFiles(reference), []);

  const file1 = pdf("1"), file2 = pdf("2");
  const before = await f.request(upload, file1, support1);
  const message = before.json.conversation.messages.find(row => row.proposal);
  assert.equal(message.proposal.reference, reference);
  const v1 = message.proposal.version;
  await Promise.all([f.request(upload, file1, support1), f.request(upload, file1, support1)]);
  const later = await f.request(upload, file2, support1);
  const proposals = later.json.conversation.messages.filter(row => row.proposal);
  assert.equal(proposals.length, 2);
  const v2 = proposals[1].proposal.version;
  assert.notEqual(v1, v2);
  assert.deepEqual((await f.proposalFiles(reference)).sort(), ["proposal-" + v1 + ".pdf", "proposal-" + v2 + ".pdf"].sort());
  const visitor = (await f.request(session, undefined, customer)).json.conversation;
  assert.deepEqual(visitor.messages.filter(row => row.proposal).map(row => row.proposal.version), [v1, v2]);
  assert(!JSON.stringify(visitor).includes("proposalDigest"));
  const other = browser(await f.request("/api/assistant/conversations", { locale: "ru", consent: true }, versioned, 201));
  for (const [version, bytes] of [[v1, file1], [v2, file2]]) {
    const url = guestQuote + "/proposal/" + version;
    await f.request(url, undefined, {}, 404);
    await f.request(url, undefined, other, 404);
    const download = await f.request(url, undefined, customer);
    assert.deepEqual(download.bytes, bytes);
    assert.match(download.headers.get("cache-control"), /no-store/);
    assert.match(download.headers.get("content-disposition"), /^attachment;/);
    assert.equal(download.headers.get("x-content-type-options"), "nosniff");
  }
  await f.request(guestQuote + "/proposal/" + crypto.randomUUID(), undefined, customer, 404);
  await f.request(guestQuote + "/proposal/bad-id", undefined, customer, 404);
  await f.request(topic + "/close", {}, support1);
  await f.request(upload, pdf("3"), support1, 409);
  assert.deepEqual((await f.request(guestQuote + "/proposal/" + v1, undefined, customer)).bytes, file1);
});
