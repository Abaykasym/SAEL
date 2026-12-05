"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { createCms, validateContent } = require("../cms-server");

function translated(value) { return { ru: value, kg: value, en: value }; }
function seed() {
  return {
    schemaVersion: 1, settings: { siteName: "SAEL" }, copy: translated({ "hero.title": "Test<br><em>SAEL</em>" }),
    services: [{ id: "public-service", status: "published", name: translated("Published") }, { id: "draft-service", status: "draft", name: translated("Do not expose") }],
    priceEntries: [], categories: translated({}), priceTranslations: {},
    serviceContent: { "public-service": { ru: { lead: "Public" } }, "draft-service": { ru: { lead: "Hidden draft body" } } },
    aboutContent: {}, processSteps: translated([]), clientSteps: translated([]), faqs: translated([]),
    pages: [{ id: "home", slug: "home", kind: "home", status: "published", title: translated("Home"), blocks: [] }, { id: "private-page", slug: "private-page", kind: "custom", status: "draft", title: translated("Private"), blocks: [{ id: "private-block", type: "text", text: translated("Draft page body") }] }],
    menus: { header: [{ id: "home-link", label: translated("Home"), url: "/", target: "_self" }], footer: [] },
    sections: [{ id: "hero", page: "home", targetId: "hero", enabled: true, title: "Hero", blocks: [] }],
    documents: [], partners: [], equipment: [], images: []
  };
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
async function readAsset(file) {
  const root = path.join(__dirname, "..");
  try { return await fs.readFile(path.join(root, "assets", file)); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    return fs.readFile(path.join(root, "public", "assets", file));
  }
}
function totp(secret, shift = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let acc = 0, bits = 0; const bytes = [];
  for (const char of secret) { acc = (acc << 5) | alphabet.indexOf(char); bits += 5; if (bits >= 8) { bits -= 8; bytes.push((acc >>> bits) & 255); } }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + shift));
  const digest = crypto.createHmac("sha1", Buffer.from(bytes)).update(counter).digest(), offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, "0");
}
async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "sael-cms-test-"));
  const previous = { CMS_DATA_DIR: process.env.CMS_DATA_DIR, CMS_SETUP_TOKEN: process.env.CMS_SETUP_TOKEN, PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN, CMS_PUBLIC_ORIGIN: process.env.CMS_PUBLIC_ORIGIN, NODE_ENV: process.env.NODE_ENV };
  process.env.CMS_DATA_DIR = path.join(folder, "private"); process.env.CMS_SETUP_TOKEN = "test-bootstrap-code-" + "x".repeat(32); delete process.env.PUBLIC_ORIGIN; delete process.env.CMS_PUBLIC_ORIGIN; delete process.env.NODE_ENV;
  const cms = createCms({ root: folder, publicRoot: path.join(folder, "public"), seed: seed() });
  const origin = "http://127.0.0.1:8020";
  t.after(async () => { assert(path.resolve(folder).startsWith(path.join(path.resolve(os.tmpdir()), "sael-cms-test-"))); await fs.rm(folder, { recursive: true, force: true }); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const state = { cookie: "", csrf: "", origin, cms, folder };
  state.request = async (url, method = "GET", data, extra = {}) => {
    const headers = { Origin: origin, ...(state.cookie ? { Cookie: state.cookie } : {}), ...(state.csrf ? { "X-CSRF-Token": state.csrf } : {}), ...extra };
    let body;
    if (data !== undefined) { if (data instanceof FormData) body = data; else { body = JSON.stringify(data); headers["Content-Type"] = "application/json"; } }
    const encoded = new Request(origin + url, { method, headers, body });
    const buffer = Buffer.from(await encoded.arrayBuffer()), request = new PassThrough();
    request.method = method; request.url = url; request.headers = Object.fromEntries(encoded.headers); request.headers.host = "127.0.0.1:8020"; request.socket = { remoteAddress: "127.0.0.1" };
    const response = { statusCode: 200, headers: new Headers(), writableEnded: false, destroyed: false, setHeader(key, value) { this.headers.set(key, value); }, end(value) { this.body = Buffer.isBuffer(value) ? value : Buffer.from(value || ""); this.writableEnded = true; } };
    queueMicrotask(() => request.end(buffer));
    if (!await cms.handle(request, response, new URL(url, origin).pathname)) { response.statusCode = 404; response.end(); }
    const text = response.body.toString(); let json; try { json = JSON.parse(text); } catch {}
    return { status: response.statusCode, headers: response.headers, text, json, bytes: response.body };
  };
  state.loginResponse = response => { state.cookie = response.headers.get("set-cookie").split(";")[0]; state.csrf = response.json.csrfToken; };
  return state;
}

test("content schema rejects executable HTML, dangerous protocols, prototype keys and duplicate slugs", () => {
  assert.doesNotThrow(() => validateContent(seed()));
  for (const html of ["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "<img src=x onerror=alert(1)", '<a href="jav&#x61;script:alert(1)">bad</a>', '<a href="java&Tab;script:alert(1)">bad</a>', '<span style="background:url(x)">bad</span>']) {
    const data = seed(); data.copy.ru.bad = html; assert.throws(() => validateContent(data), /invalid_content/);
  }
  const polluted = JSON.parse(JSON.stringify(seed()).replace('"siteName":"SAEL"', '"siteName":"SAEL","__proto__":{"admin":true}'));
  assert.throws(() => validateContent(polluted), /invalid_content/);
  const duplicate = seed(); duplicate.pages[1].slug = "home"; assert.throws(() => validateContent(duplicate), /invalid_content/);
  const script = seed(); script.menus.header[0].url = "javascript:alert(1)"; assert.throws(() => validateContent(script), /invalid_content/);
  const asset = seed(); asset.images.push({ id: "bad-image", src: "mailto:test@example.test" }); assert.throws(() => validateContent(asset), /invalid_content/);
});

test("bootstrap, hashed sessions, CSRF, revision conflict, persistence, media and two-factor authentication", async t => {
  const f = await fixture(t), password = "This-is-test-Password-42";
  let response = await f.request("/api/admin/session"); assert.equal(response.json.setupRequired, true); assert.equal(response.json.setupAvailable, true);
  response = await f.request("/api/admin/content"); assert.equal(response.status, 401);
  response = await f.request("/api/admin/setup", "POST", { token: "wrong", username: "admin", password }); assert.equal(response.status, 403);
  response = await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "admin", password }); assert.equal(response.status, 200); f.loginResponse(response);
  assert.match(response.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/); assert.doesNotMatch(response.headers.get("set-cookie"), /; Secure/);
  response = await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "again", password }); assert.equal(response.status, 409);
  const stored = await fs.readFile(path.join(f.cms.dataDir, "auth.json"), "utf8"); assert(!stored.includes(password)); assert(!stored.includes(f.cookie.split("=")[1]));
  response = await f.request("/api/cms/public"); assert.equal(response.status, 200); assert.equal(response.json.content.pages.length, 1); assert.equal(response.json.content.services.length, 1); assert(!response.text.includes("Hidden draft body")); assert(!response.text.includes("Draft page body"));
  let snapshot = (await f.request("/api/admin/content")).json; const revision = snapshot.revision; snapshot.content.copy.ru["hero.title"] = "Edited";
  response = await f.request("/api/admin/content", "PUT", snapshot, { "X-CSRF-Token": "wrong" }); assert.equal(response.status, 403);
  response = await f.request("/api/admin/content", "PUT", snapshot, { Origin: "https://evil.example" }); assert.equal(response.status, 403);
  response = await f.request("/api/admin/content", "PUT", snapshot); assert.equal(response.status, 200); assert.equal(response.json.revision, revision + 1); snapshot = response.json;
  response = await f.request("/api/admin/content", "PUT", { content: snapshot.content, revision }); assert.equal(response.status, 409); assert.equal(response.json.error, "revision_conflict");
  const fresh = createCms({ root: f.folder, publicRoot: path.join(f.folder, "public"), seed: seed() }); assert.equal((await fresh.getContent()).content.copy.ru["hero.title"], "Edited"); assert((await fs.readdir(path.join(f.cms.dataDir, "backups"))).length > 0);
  const bad = new FormData(); bad.set("file", new Blob(["<html>unsafe</html>"], { type: "image/png" }), "fake.png"); response = await f.request("/api/admin/media", "POST", bad); assert.equal(response.status, 415);
  const upload = new FormData(), png = await readAsset("sael-logo-mark.png"); upload.set("file", new Blob([png], { type: "image/png" }), "company.png");
  response = await f.request("/api/admin/media", "POST", upload); assert.equal(response.status, 201); const media = response.json.media; assert.match(media.url, /^\/uploads\/[a-f0-9-]+\.png$/); assert(!response.text.includes("storageName"));
  response = await f.request(media.url); assert.equal(response.status, 200); assert.equal(response.headers.get("content-type"), "image/png");
  snapshot.content.images.push({ id: "new-image", src: media.url, alt: translated("Logo") }); response = await f.request("/api/admin/content", "PUT", snapshot); assert.equal(response.status, 200); snapshot = response.json;
  response = await f.request("/api/admin/media/" + media.id, "DELETE"); assert.equal(response.status, 409); assert.equal(response.json.error, "media_in_use");
  snapshot.content.images = []; response = await f.request("/api/admin/content", "PUT", snapshot); assert.equal(response.status, 200); snapshot = response.json;
  response = await f.request("/api/admin/media/" + media.id, "PATCH", { alt: translated("Updated logo") }); assert.equal(response.status, 200); assert.equal(response.json.media.alt.ru, "Updated logo");
  response = await f.request("/api/admin/media/" + media.id, "DELETE"); assert.equal(response.status, 200); assert.equal((await f.request(media.url)).status, 404);
  response = await f.request("/uploads/../../auth.json"); assert.equal(response.status, 404);
  response = await f.request("/api/admin/totp/setup", "POST", { currentPassword: password }); assert.equal(response.status, 200); const secret = response.json.secret; assert.match(response.json.otpauthUrl, /^otpauth:\/\/totp\//);
  response = await f.request("/api/admin/totp/enable", "POST", { code: totp(secret, -1) }); assert.equal(response.status, 200);
  response = await f.request("/api/admin/login", "POST", { username: "admin", password }); assert.equal(response.status, 401);
  response = await f.request("/api/admin/login", "POST", { username: "admin", password, code: totp(secret) }); assert.equal(response.status, 200);
  response = await f.request("/api/admin/login", "POST", { username: "admin", password, code: totp(secret) }); assert.equal(response.status, 401);
  response = await f.request("/api/admin/totp/disable", "POST", { currentPassword: password, code: totp(secret, 1) }); assert.equal(response.status, 200); assert.equal(response.json.enabled, false);
  response = await f.request("/api/admin/password", "POST", { currentPassword: password, newPassword: "Second-test-Password-456" }); assert.equal(response.status, 200);
  response = await f.request("/api/admin/content"); assert.equal(response.status, 401);
  response = await f.request("/api/admin/login", "POST", { username: "admin", password: "Second-test-Password-456" }); assert.equal(response.status, 200); f.loginResponse(response);
  const audit = await fs.readFile(path.join(f.cms.dataDir, "audit.jsonl"), "utf8"); assert(!audit.includes(password)); assert(!audit.includes(secret)); assert(audit.includes("content_saved"));
  response = await f.request("/api/admin/logout", "POST", {}); assert.equal(response.status, 200); assert.equal((await f.request("/api/admin/content")).status, 401);
});

test("setup disabled without bootstrap secret and auth requests rate-limited", async t => {
  const f = await fixture(t); delete process.env.CMS_SETUP_TOKEN;
  let response = await f.request("/api/admin/session"); assert.equal(response.json.setupAvailable, false);
  response = await f.request("/api/admin/setup", "POST", { token: "x", username: "admin", password: "test-password-with-length" }); assert.equal(response.status, 503);
  for (let i = 0; i < 9; i++) { response = await f.request("/api/admin/login", "POST", { username: "admin", password: "invalid" }); assert.equal(response.status, 401); }
  response = await f.request("/api/admin/login", "POST", { username: "admin", password: "invalid" }); assert.equal(response.status, 429); assert.equal(response.headers.get("retry-after"), "900");
});

test("support invitations are scoped to a reserved login, single-use, revocable and independent of CMS sessions", async t => {
  const f = await fixture(t), password = "Support-password-for-test-51";
  const issue = username => f.request("/api/admin/support/invitations", "POST", { username });
  const activate = (username, token, extra) => f.request("/api/support/activate", "POST",
    { username, token, fullName: "Специалист SAEL", email: "staff@example.test", password, ...extra });
  const ready = await f.request("/api/admin/session");
  assert.equal(ready.json.setupRequired, true);
  assert.equal((await f.request("/api/admin/support/accounts")).status, 401);
  f.loginResponse(await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "owner", password }));
  const ownerCookie = f.cookie, ownerCsrf = f.csrf;
  const slots = async () => (await f.request("/api/admin/support/accounts")).json.accounts;
  assert.deepEqual((await slots()).map(row => [row.username, row.state]), [
    ["manager1", "available"], ["manager2", "available"], ["manager3", "available"],
    ["support", "available"], ["support1", "available"], ["support2", "available"]
  ]);
  for (const username of ["support", "support1", "support2"]) {
    assert.equal((await f.request("/api/admin/users", "POST", { username, role: "admin", password })).status, 409);
    const invitation = await issue(username);
    assert.equal(invitation.status, 201);
    assert.equal(invitation.json.username, username);
  }
  assert.equal((await f.request("/api/admin/users", "POST", { username: "MANAGER1", role: "admin", password })).status, 409);
  const a = (await issue("manager1")).json, b = (await issue("manager2")).json;
  assert(a.token && b.token && a.token !== b.token);
  assert.equal((await activate("manager2", a.token)).json.error, "invite_invalid");
  const replaced = (await issue("manager1")).json;
  assert(replaced.token !== a.token);
  assert.equal((await activate("manager1", a.token)).json.error, "invite_invalid");
  assert.equal((await activate("manager1", replaced.token, { fullName: " ", email: "oops" })).json.error, "profile_invalid");
  const both = await Promise.all([activate("manager1", replaced.token), activate("manager1", replaced.token)]);
  assert.deepEqual(both.map(item => item.status).sort(), [200, 400]);
  const logged = both.find(item => item.status === 200);
  assert.match(logged.headers.get("set-cookie"), /^sael_support_session=.*Path=\/api\/support; HttpOnly; SameSite=Strict/);
  assert.equal(logged.json.user.fullName, "Специалист SAEL");
  assert.equal(logged.json.user.role, "support");
  assert.equal(logged.json.user.email, "staff@example.test");
  const operatorCookie = logged.headers.get("set-cookie").split(";")[0];
  const operator = { Cookie: operatorCookie, "X-CSRF-Token": logged.json.csrfToken };
  const combined = { Cookie: ownerCookie + "; " + operatorCookie };
  assert.equal((await f.request("/api/admin/session", "GET", undefined, combined)).json.user.username, "owner");
  assert.equal((await f.request("/api/support/session", "GET", undefined, combined)).json.user.username, "manager1");
  assert.equal((await f.request("/api/admin/login", "POST", { username: "manager1", password })).status, 401);
  assert.equal((await f.request("/api/support/login", "POST", { username: "owner", password })).status, 401);
  assert.equal((await activate("manager1", replaced.token)).json.error, "invite_invalid");
  assert.equal((await issue("manager1")).json.error, "support_account_unavailable");
  assert.equal((await slots())[0].state, "active");
  const pending = (await slots())[1];
  await f.request("/api/admin/users/" + pending.id, "PATCH", { disabled: true });
  await f.request("/api/admin/users/" + pending.id, "PATCH", { disabled: false });
  assert.equal((await slots())[1].state, "expired");
  assert.equal((await activate("manager2", b.token)).json.error, "invite_invalid");
  const own = logged.json.user;
  for (const patch of [{ role: "admin" }, { username: "newname" }, { password }]) {
    assert.equal((await f.request("/api/admin/users/" + own.id, "PATCH", patch)).json.error, "support_reserved");
  }
  assert.equal((await f.request("/api/support/profile", "PATCH", { fullName: "Имя Фамилия", email: "new@example.test" },
    { ...operator, "X-CSRF-Token": ownerCsrf })).status, 403);
  assert.equal((await f.request("/api/support/profile", "PATCH", { fullName: "Имя Фамилия", email: "new@example.test" }, operator)).json.user.email, "new@example.test");
  await f.request("/api/admin/users/" + own.id, "PATCH", { disabled: true });
  assert.equal((await f.request("/api/support/session", "GET", undefined, operator)).json.authenticated, false);
  assert.equal((await f.request("/api/admin/session")).json.authenticated, true);
  for (const file of ["auth.json", "audit.jsonl"]) {
    const data = await fs.readFile(path.join(f.cms.dataDir, file), "utf8");
    for (const secret of [a.token, b.token, replaced.token, password]) assert(!data.includes(secret));
  }
});

test("a support invitation coexists with a disabled legacy CMS manager of the same name", async t => {
  const f = await fixture(t), ownerPassword = "Owner-test-Password-21", oldPassword = "Old-manager-Password-22", password = "Support-user-Password-23";
  f.loginResponse(await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "owner", password: ownerPassword }));
  const { user: original } = (await f.request("/api/admin/users", "POST", { username: "old-manager", role: "assistant_manager", password: oldPassword })).json;
  const file = path.join(f.cms.dataDir, "auth.json");
  const read = async () => JSON.parse(await fs.readFile(file, "utf8"));
  const saved = await read();
  saved.users.find(user => user.id === original.id).username = "Support";
  await fs.writeFile(file, JSON.stringify(saved));

  const getSlot = async () => (await f.request("/api/admin/support/accounts")).json.accounts.find(row => row.username === "support");
  const issue = () => f.request("/api/admin/support/invitations", "POST", { username: "support" });
  assert.equal((await getSlot()).state, "conflict");
  assert.equal((await issue()).status, 409);
  assert.equal((await f.request("/api/admin/users/" + original.id, "PATCH", { disabled: true })).status, 200);
  const legacy = (await read()).users.find(row => row.id === original.id);
  assert.equal(legacy.disabled, true);
  assert.equal((await getSlot()).state, "available");
  const invite = await issue();
  assert.equal(invite.status, 201);
  const pending = await getSlot();
  assert.equal(pending.state, "pending");
  assert.notEqual(pending.id, original.id);
  const activated = await f.request("/api/support/activate", "POST", {
    username: "SUPPORT", token: invite.json.token, fullName: "Test Operator", email: "operator@example.test", password
  });
  assert.equal(activated.status, 200);
  assert.equal(activated.json.user.id, pending.id);
  assert.equal(activated.json.user.role, "support");
  assert.equal((await getSlot()).state, "active");
  assert.equal((await issue()).status, 409);
  const login = (portal, pwd) => f.request("/api/" + portal + "/login", "POST", { username: "sUpPoRt", password: pwd });
  assert.equal((await login("admin", password)).status, 401);
  assert.equal((await login("admin", oldPassword)).status, 401);
  assert.equal((await login("support", oldPassword)).status, 401);
  const portal = await login("support", password);
  assert.equal(portal.json.user.id, pending.id);
  const recovery = createCms({ root: f.folder, publicRoot: path.join(f.folder, "public"), seed: seed(), allowHostPasswordReset: true });
  await assert.rejects(recovery.resetAdminPasswordFromHost("SUPPORT", ownerPassword), { message: "user_not_found" });
  assert.deepEqual((await read()).users.find(row => row.id === original.id), legacy);
  f.loginResponse(portal);
  assert.equal((await f.request("/api/support/faq")).status, 200);
  assert.equal((await f.request("/api/admin/content")).status, 401);
});

test("support edits only the chosen FAQ, preserving service content, other languages and concurrent changes", async t => {
  const f = await fixture(t), password = "Support-faq-password-for-test-92";
  f.loginResponse(await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "owner", password }));
  const { token } = (await f.request("/api/admin/support/invitations", "POST", { username: "support2" })).json;
  const activation = await f.request("/api/support/activate", "POST", { username: "support2", token, fullName: "Специалист", email: "staff@example.test", password });
  f.loginResponse(activation);
  const logout = await f.request("/api/support/logout", "POST", {});
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie"), /^sael_support_session=; Path=\/api\/support;/);
  assert.equal((await f.request("/api/support/session")).json.authenticated, false);
  const login = await f.request("/api/support/login", "POST", { username: "Support2", password });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.username, "support2");
  f.loginResponse(login);
  const get = async () => (await f.request("/api/support/faq")).json;
  const save = data => f.request("/api/support/faq", "PUT", data);
  const start = await get(), pair = [["Как передать пробу?", "По согласованию."]];
  assert.deepEqual(Object.keys(start).sort(), ["groups", "revision"]);
  assert(!JSON.stringify(start).includes("Hidden draft body"));
  for (const url of ["/api/admin/content", "/api/admin/support/accounts", "/api/admin/users", "/api/admin/backups", "/api/admin/media"]) {
    assert.equal((await f.request(url)).status, 401);
  }
  const one = { id: "public-service", lang: "ru", revision: start.revision, pairs: pair };
  assert.equal((await save({ ...one, settings: {} })).status, 400);
  assert.equal((await save({ ...one, lang: "invalid" })).status, 400);
  assert.equal((await save({ ...one, id: "unknown-service" })).status, 404);
  assert.equal((await save({ ...one, pairs: [["", ""]] })).status, 400);
  const ok = await save(one);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.groups.find(row => row.id === one.id).faqs.ru, pair);
  assert.deepEqual(ok.json.groups.find(row => row.id === one.id).faqs.en, []);
  assert.equal((await save({ ...one, id: "home" })).json.error, "revision_conflict");
  const homepage = await save({ ...one, id: "home", lang: "kg", revision: ok.json.revision });
  const removed = await save({ ...one, pairs: [], revision: homepage.json.revision });
  assert.equal(removed.status, 200);
  const now = (await f.cms.getContent()).content;
  assert.deepEqual(now.faqs.kg, pair);
  assert.deepEqual(now.serviceContent["public-service"].ru, { lead: "Public", faq: [] });
  assert.deepEqual(now.serviceContent["draft-service"], seed().serviceContent["draft-service"]);
});

test("host password reset affects only the selected administrator and keeps their second factor", async t => {
  const f = await fixture(t);
  const username = "owner@example.test";
  const password = "Original-test-only-53";
  const newPassword = "Recovered-test-only-70";
  const manager = { username: "staff@example.test", password: "Manager-test-only-30", role: "assistant_manager" };
  const ownerLogin = await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username, password });
  assert.equal(ownerLogin.status, 200);
  f.loginResponse(ownerLogin);
  const ownerSession = { cookie: f.cookie, csrf: f.csrf };
  assert.equal((await f.request("/api/admin/users", "POST", manager)).status, 201);
  const originalContent = await f.cms.getContent();
  const { secret } = (await f.request("/api/admin/totp/setup", "POST", { currentPassword: password })).json;
  assert.equal((await f.request("/api/admin/totp/enable", "POST", { code: totp(secret) })).status, 200);
  const managerLogin = await f.request("/api/admin/login", "POST", { username: manager.username, password: manager.password });
  assert.equal(managerLogin.status, 200);
  f.loginResponse(managerLogin);

  assert.equal(f.cms.resetAdminPasswordFromHost, undefined);
  const recovery = createCms({ root: f.folder, publicRoot: path.join(f.folder, "public"), seed: seed(), allowHostPasswordReset: true });
  assert.deepEqual(await recovery.resetAdminPasswordFromHost(username, newPassword), { totpEnabled: true });
  assert.deepEqual(await f.cms.getContent(), originalContent);
  assert.equal((await f.request("/api/admin/session")).json.user.username, manager.username);

  Object.assign(f, ownerSession);
  assert.equal((await f.request("/api/admin/session")).json.authenticated, false);
  const code = totp(secret, 1);
  assert.equal((await f.request("/api/admin/login", "POST", { username, password, code })).status, 401);
  assert.equal((await f.request("/api/admin/login", "POST", { username, password: newPassword })).status, 401);
  const recovered = await f.request("/api/admin/login", "POST", { username, password: newPassword, code });
  assert.equal(recovered.status, 200);
  f.loginResponse(recovered);
  const { users } = (await f.request("/api/admin/users")).json;
  assert.deepEqual(users.map(user => user.username).sort(), [username, manager.username].sort());
});

test("email accounts and assistant managers have scoped access; deactivation and resets revoke their sessions", async t => {
  const f = await fixture(t);
  const adminPassword = "Admin-test-only-53", initialPassword = "Manager-test-only-30";
  let response = await f.request("/api/admin/setup", "POST", {
    token: process.env.CMS_SETUP_TOKEN, username: "  OWNER@EXAMPLE.TEST  ", password: adminPassword
  });
  assert.equal(response.status, 200);
  assert.equal(response.json.user.username, "owner@example.test");
  f.loginResponse(response);
  const admin = { cookie: f.cookie, csrf: f.csrf }, adminId = response.json.user.id;
  assert.equal((await f.request("/api/admin/users/" + adminId, "PATCH", { disabled: true })).json.error, "last_admin");
  response = await f.request("/api/admin/users/" + adminId, "PATCH", { username: "updated@example.test" });
  assert.equal(response.status, 200);
  assert.equal((await f.request("/api/admin/session")).json.user.username, "updated@example.test");

  const original = (await f.request("/api/admin/content")).json;
  const fullConfig = clone(original.content.assistant);
  const creation = { username: "merch@example.test", password: initialPassword, role: "assistant_manager" };
  response = await f.request("/api/admin/users", "POST", creation, { "X-CSRF-Token": "stale" });
  assert.equal(response.status, 403);
  response = await f.request("/api/admin/users", "POST", creation);
  assert.equal(response.status, 201);
  const manageUrl = "/api/admin/users/" + response.json.user.id;
  assert.equal(response.json.user.role, "assistant_manager");
  assert.equal(response.json.user.disabled, false);
  const userList = await f.request("/api/admin/users");
  assert.equal(userList.json.users.length, 2);
  assert(!userList.text.includes("password"));
  assert(!userList.text.includes("totpSecret"));
  assert.equal((await f.request("/api/admin/users", "POST", { ...creation, username: "MERCH@EXAMPLE.TEST" })).json.error, "username_taken");

  response = await f.request("/api/admin/login", "POST", { username: "MERCH@EXAMPLE.TEST", password: initialPassword });
  assert.equal(response.status, 200);
  f.loginResponse(response);
  const manager = { cookie: f.cookie, csrf: f.csrf };
  assert.equal((await f.cms.authorizeAdmin({ headers: { cookie: manager.cookie } }, false)).role, "assistant_manager");
  assert.equal((await f.request("/api/admin/session")).json.user.role, "assistant_manager");
  for (const endpoint of ["/api/admin/users", "/api/admin/media", "/api/admin/backups"]) {
    assert.equal((await f.request(endpoint)).status, 403, endpoint);
  }
  assert.equal((await f.request(manageUrl, "PATCH", { role: "admin" })).status, 403);
  const restricted = await f.request("/api/admin/content");
  assert.deepEqual(restricted.json.content, { assistant: { knowledge: fullConfig.knowledge } });
  assert.equal((await f.request("/api/admin/content", "PUT", original)).status, 403);
  assert.equal((await f.request("/api/admin/content", "PUT", {
    content: { assistant: { knowledge: [], enabled: false } }, revision: restricted.json.revision
  })).status, 403);
  const article = { id: "samples", status: "published", tags: "volumes", title: translated("Sample volumes"), text: translated("Check the service page") };
  restricted.json.content.assistant.knowledge.push(article);
  response = await f.request("/api/admin/content", "PUT", restricted.json);
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.content.assistant.knowledge.at(-1), article);
  assert.equal((await f.request("/api/admin/content", "PUT", restricted.json)).status, 409);
  Object.assign(f, admin);
  const updated = (await f.request("/api/admin/content")).json.content;
  assert.deepEqual(updated, { ...original.content, assistant: { ...fullConfig, knowledge: response.json.content.assistant.knowledge } });

  const nextPassword = "Updated-test-only-70";
  response = await f.request(manageUrl, "PATCH", { password: nextPassword });
  assert.equal(response.status, 200);
  Object.assign(f, manager);
  assert.equal((await f.request("/api/admin/content")).status, 401);
  assert.equal((await f.request("/api/admin/login", "POST", { username: "merch@example.test", password: initialPassword })).status, 401);
  f.loginResponse(await f.request("/api/admin/login", "POST", { username: "merch@example.test", password: nextPassword }));
  const newManagerSession = { cookie: f.cookie, csrf: f.csrf };
  Object.assign(f, admin);
  assert.equal((await f.request(manageUrl, "PATCH", { disabled: true })).json.user.disabled, true);
  Object.assign(f, newManagerSession);
  assert.equal((await f.request("/api/admin/content")).status, 401);
  await assert.rejects(f.cms.authorizeAdmin({ headers: { cookie: f.cookie } }, false), /unauthorized/);
  assert.equal((await f.request("/api/admin/login", "POST", { username: "merch@example.test", password: nextPassword })).status, 401);
  Object.assign(f, admin);
  assert.equal((await f.request(manageUrl, "PATCH", { disabled: false })).json.user.disabled, false);
  f.loginResponse(await f.request("/api/admin/login", "POST", { username: "merch@example.test", password: nextPassword }));
  assert.equal((await f.request("/api/admin/password", "POST", { currentPassword: nextPassword, newPassword: "Self-service-only-36" })).status, 200);
  assert.equal((await f.request("/api/admin/session")).json.authenticated, false);
  Object.assign(f, admin);
  assert.equal((await f.request("/api/admin/session")).json.authenticated, true);
  const audit = await fs.readFile(path.join(f.cms.dataDir, "audit.jsonl"), "utf8");
  assert.match(audit, /assistant_knowledge_saved/);
  assert(!audit.includes(nextPassword));
});

test("simultaneous stale writes produce one save and one conflict", async t => {
  const f = await fixture(t); let response = await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "admin", password: "This-is-test-Password-42" }); f.loginResponse(response);
  const snapshot = (await f.request("/api/admin/content")).json, one = clone(snapshot), two = clone(snapshot); one.content.settings.siteName = "One"; two.content.settings.siteName = "Two";
  const results = await Promise.all([f.request("/api/admin/content", "PUT", one), f.request("/api/admin/content", "PUT", two)]); assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
});

test("draft about/home bodies and unpublished section blocks are excluded from public response", async t => {
  const f = await fixture(t); f.loginResponse(await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "admin", password: "This-is-test-Password-42" }));
  const snapshot = (await f.request("/api/admin/content")).json;
  snapshot.content.pages[0].status = "draft";
  snapshot.content.pages.push({ id: "about", slug: "about", kind: "about", status: "draft", title: translated("Private company title"), blocks: [] });
  snapshot.content.aboutContent = { ru: { lead: "Private company body" } };
  snapshot.content.copy.ru["hero.title"] = "Private hero body";
  snapshot.content.sections[0].blocks = [{ id: "secret", type: "text", text: translated("Private home section") }];
  snapshot.content.sections.push({ id: "disabled", page: "home", enabled: false, blocks: [{ id: "hidden", type: "text", text: translated("Private disabled section") }] });
  assert.equal((await f.request("/api/admin/content", "PUT", snapshot)).status, 200);
  const response = await f.request("/api/cms/public"); assert.equal(response.status, 200);
  for (const text of ["Private company title", "Private company body", "Private hero body", "Private home section", "Private disabled section"]) assert(!response.text.includes(text), text);
});

test("public CMS snapshots support gzip and revalidation without delaying publication changes", async t => {
  const f = await fixture(t);
  const get = headers => f.request("/api/cms/public", "GET", undefined, headers);
  const first = await get({ "Accept-Encoding": "gzip;q=0" });
  assert.equal(first.headers.get("content-encoding"), null);
  const tag = first.headers.get("etag");
  assert.match(first.headers.get("cache-control"), /no-cache/);
  const compressed = await get({ "Accept-Encoding": "br, gzip" });
  assert.equal(compressed.headers.get("vary"), "Accept-Encoding");
  assert.equal(compressed.headers.get("content-encoding"), "gzip");
  assert.equal(compressed.headers.get("etag"), tag);
  assert.deepEqual(require("node:zlib").gunzipSync(compressed.bytes), first.bytes);
  const same = await get({ "If-None-Match": tag });
  assert.equal(same.status, 304);
  assert.equal(same.bytes.length, 0);
  f.loginResponse(await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "editor", password: "password-for-fixture-only" }));
  const snapshot = (await f.request("/api/admin/content")).json;
  snapshot.content.pages[0].status = "draft";
  assert.equal((await f.request("/api/admin/content", "PUT", snapshot)).status, 200);
  const changed = await get({ "If-None-Match": tag });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get("etag"), tag);
  assert.equal(changed.json.content.pages.length, 0);
});

test("legacy and newly published prices, service and home FAQs follow the saved editorial lifecycle", async t => {
  const f = await fixture(t);
  f.loginResponse(await f.request("/api/admin/setup","POST",{ token:process.env.CMS_SETUP_TOKEN, username:"admin", password:"This-is-test-Password-42" }));
  let admin = (await f.request("/api/admin/content")).json;
  const save = async () => {
    const result = await f.request("/api/admin/content","PUT",admin);
    assert.equal(result.status,200,result.json.message);
    admin = result.json;
    return (await f.request("/api/cms/public")).json.content;
  };
  for(const locale of ["ru","kg","en"])admin.content.categories[locale].prep="Preparation";
  const legacy = {id:"existing",category:"prep",code:"P1",title:translated("Sample"),amount:"USD 3"};
  admin.content.priceEntries.push(legacy,{...legacy,id:"quotation-line",status:"draft",title:translated("Draft price")});
  admin.content.faqs.ru.push(["Первый вопрос","Первый ответ"]);
  admin.content.serviceContent["public-service"].ru.faq=[["Как передать пробу?","По инструкции"]];
  let site = await save();
  assert.deepEqual(site.priceEntries.map(p=>p.id),["existing"]);
  assert.equal(site.serviceContent["public-service"].ru.faq[0][1],"По инструкции");
  let line=admin.content.priceEntries[1];
  line.status="published";line.amount="USD 12";line.amountLocalized=translated("USD 12");
  admin.content.faqs.ru[0][1]="Обновлённый ответ";
  site=await save();
  assert.equal(site.priceEntries[1].amountLocalized.kg,"USD 12");
  assert.deepEqual(site.faqs.ru,[["Первый вопрос","Обновлённый ответ"]]);
  admin.content.priceEntries[1].status="draft";
  admin.content.serviceContent["public-service"].ru.faq=[];
  admin.content.faqs.ru=[];
  site=await save();
  assert.equal(site.priceEntries.length,1);
  assert.equal(admin.content.priceEntries.length,2);
  assert.deepEqual(site.faqs.ru,[]);
  assert.deepEqual(site.serviceContent["public-service"].ru.faq,[]);
  admin.content.priceEntries.splice(1,1);
  await save();
  assert.equal(admin.content.priceEntries.length,1);
});

test("production requires HTTPS configuration and emits Secure cookie for configured public HTTPS origin", async t => {
  const f = await fixture(t); process.env.NODE_ENV = "production";
  const setup = { token: process.env.CMS_SETUP_TOKEN, username: "admin", password: "This-is-test-Password-42" };
  assert.equal((await f.request("/api/admin/setup", "POST", setup)).status, 426);
  process.env.PUBLIC_ORIGIN = "https://admin.example.test";
  assert.equal((await f.request("/api/admin/setup", "POST", setup)).status, 403);
  const response = await f.request("/api/admin/setup", "POST", setup, { Origin: "https://admin.example.test" });
  assert.equal(response.status, 200); assert.match(response.headers.get("set-cookie"), /; Secure/);
});

test("backups restore deleted pages with CSRF, conflict checks and a new revision", async t => {
  const f = await fixture(t); f.loginResponse(await f.request("/api/admin/setup", "POST", { token: process.env.CMS_SETUP_TOKEN, username: "admin", password: "This-is-test-Password-42" }));
  let snapshot = (await f.request("/api/admin/content")).json;
  snapshot.content.pages.push({ id: "recover-page", slug: "recover-page", kind: "custom", status: "published", title: translated("Recover this page"), blocks: [] });
  let response = await f.request("/api/admin/content", "PUT", snapshot); assert.equal(response.status, 200); snapshot = response.json;
  const recoveryRevision = snapshot.revision;
  snapshot.content.pages = snapshot.content.pages.filter(page => page.id !== "recover-page"); response = await f.request("/api/admin/content", "PUT", snapshot); assert.equal(response.status, 200); snapshot = response.json;
  const deletedRevision = snapshot.revision;
  const backups = (await f.request("/api/admin/backups")).json.backups, chosen = backups.find(item => item.revision === recoveryRevision); assert(chosen); assert(chosen.size > 0); assert(!Object.hasOwn(chosen, "content"));
  const url = "/api/admin/backups/" + chosen.id + "/restore";
  response = await f.request(url, "POST", { revision: deletedRevision }, { "X-CSRF-Token": "invalid" }); assert.equal(response.status, 403);
  response = await f.request(url, "POST", { revision: recoveryRevision }); assert.equal(response.status, 409);
  response = await f.request(url, "POST", { revision: deletedRevision }); assert.equal(response.status, 200); assert.equal(response.json.revision, deletedRevision + 1); assert(response.json.content.pages.some(page => page.id === "recover-page")); snapshot = response.json;
  assert((await f.request("/api/admin/backups")).json.backups.some(item => item.revision === deletedRevision));
  assert.equal((await f.request("/api/admin/backups/content-0000000001-1234567890123.json/restore", "POST", { revision: snapshot.revision })).status, 404);
  assert.equal((await f.request("/api/admin/backups/../../auth.json/restore", "POST", { revision: snapshot.revision })).status, 404);
  for (let i = 0; i < 12; i++) { snapshot.content.settings.siteName = "Revision " + i; response = await f.request("/api/admin/content", "PUT", snapshot); assert.equal(response.status, 200); snapshot = response.json; }
  assert.equal((await f.request("/api/admin/backups")).json.backups.length, 10);
  assert((await fs.readFile(path.join(f.cms.dataDir, "audit.jsonl"), "utf8")).includes("content_restored"));
});

test("a transient file lock retries atomic replacement without deleting saved content",async t=>{
 const state=await fixture(t),rename=fs.rename.bind(fs);let blocked=0;
 t.mock.method(fs,"rename",async(...args)=>{if(blocked<2){blocked++;const error=new Error("simulated temporary scanner lock");error.code="EPERM";throw error;}return rename(...args);});
 const initial=await state.cms.getContent();assert.equal(initial.revision,1);assert.equal(blocked,2);
 const disk=JSON.parse(await fs.readFile(path.join(state.folder,"private","content.json"),"utf8"));assert.equal(disk.revision,1);assert.equal(disk.content.schemaVersion,1);
});

