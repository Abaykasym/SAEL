"use strict";

// Run explicitly with node --test tests/visitor-history.browser.cjs.
// Requires playwright-core and a local Chrome installation (or CHROME_PATH).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");

const site = path.resolve(__dirname, "..");
const original = "Нужен расчёт стоимости анализа концентрата.";
const additional = "Уточняю количество проб: восемь.";
const reply = "Приняли уточнение о восьми пробах.";

async function browserFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "sael-visitor-history-"));
  const token = randomBytes(36).toString("hex"), password = randomBytes(24).toString("hex");
  const server = spawn(process.execPath, [path.join(site, "server.js")], {
    cwd: site, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "test", SAEL_BIND_HOST: "127.0.0.1", PORT: "0", PUBLIC_ORIGIN: "", CMS_PUBLIC_ORIGIN: "",
      CMS_DATA_DIR: path.join(root, "data"), CMS_SETUP_TOKEN: token, SITE_INDEXING: "false", OPENAI_API_KEY: "",
      SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_SECURE: "false", SMTP_USER: "", SMTP_PASS: "", SAEL_FROM: "site@example.test" }
  });
  const contexts = new Set(), jsErrors = [];
  t.after(async () => {
    await Promise.all([...contexts].map(ctx => ctx.close()));
    if (server.exitCode === null && server.signalCode === null) { const exited = once(server, "exit"); server.kill(); await exited; }
    if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("sael-visitor-history-")) {
      await fs.rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
    }
  });
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Local HTTP server did not start")), 12000);
    let logs = "";
    server.stdout.on("data", chunk => {
      logs += chunk; const port = logs.match(/localhost:(\d+)/)?.[1];
      if (port) { clearTimeout(timeout); resolve("http://127.0.0.1:" + port); }
    });
    server.once("error", reject);
    server.once("exit", code => { clearTimeout(timeout); reject(new Error("Local server exited: " + code)); });
  });
  async function profile(name) {
    const ctx = await chromium.launchPersistentContext(path.join(root, name), {
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
      headless: true
    });
    contexts.add(ctx);
    ctx.on("close", () => contexts.delete(ctx));
    ctx.on("page", page => page.on("pageerror", error => jsErrors.push(String(error))));
    await ctx.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    return ctx;
  }
  async function visit(page, route) {
    const res = await page.goto(origin + route, { waitUntil: "domcontentloaded" });
    assert.equal(res.status(), 200, route);
    await page.locator("#sael-assistant").waitFor();
  }
  async function openChat(page) {
    const panel = page.locator("#sael-assistant-panel");
    await page.locator("#sael-assistant").waitFor();
    // A navigation in the same tab can restore the expanded panel during bootstrap.
    await page.evaluate(() => { const button = document.querySelector(".sael-assistant-quick"); if (!button.hidden) button.click(); });
    await panel.waitFor();
  }
  function history(page, message) {
    return page.locator(".sael-assistant-log").getByText(message, { exact: true }).waitFor({ timeout: 8000 });
  }
  async function session(ctx) {
    const res = await ctx.request.get(origin + "/api/assistant/session");
    assert.equal(res.status(), 200);
    return (await res.json()).conversation;
  }
  return { origin, profile, visit, openChat, history, session, token, password, jsErrors };
}
function scenario(name, verify) {
  test(name, { timeout: 110000 }, async t => {
    const fixture = await browserFixture(t);
    await verify(fixture);
    assert.deepEqual(fixture.jsErrors, []);
  });
}

scenario("equipment photos load on the home page and full inventory in each language", async ({ profile, visit }) => {
  const browser = await profile("equipment");
  const page = await browser.newPage();
  for (const [lang, width] of [["ru", 1440], ["kg", 360], ["en", 768]]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [suffix, count] of [["", 10], ["about/", 15]]) {
      await visit(page, "/" + lang + "/" + suffix + "#equipment");
      const roller = {ru:"Бутылочный агитатор", kg:"Бөтөлкө аралаштыргычы", en:"Bottle Roller"}[lang];
      const photos = page.locator("#equipment .equipment-photo");
      await page.locator("#equipment").getByRole("heading", { name: roller, exact: true }).waitFor();
      await photos.nth(count - 1).waitFor();
      assert.equal(await photos.count(), count);
      const loaded = await photos.evaluateAll(async images => Promise.all(images.map(async image => {
        image.loading = "eager";
        await image.decode();
        const box = image.getBoundingClientRect();
        return Boolean(image.alt && image.naturalWidth >= 320 && box.width > 120 && box.height > 100
          && box.left >= 0 && box.right <= window.innerWidth + 1);
      })));
      assert(loaded.every(Boolean), lang + suffix + " " + JSON.stringify(loaded));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      if (process.env.SAEL_SCREENSHOTS && lang === "ru") await page.locator("#equipment").screenshot({
        path: path.join(process.env.SAEL_SCREENSHOTS, suffix ? "inventory.png" : "home.png")
      });
      if (!suffix) {
        await page.locator(".search-open").evaluate(button => button.click());
        for (const [query, name] of [["Scalar SAN++", "Skalar SAN++"], ["Agilent 7850 ICP-MS", "Agilent 7850"], [roller, roller], ["Bottle Roll Test", roller]]) {
          await page.locator("#site-search").fill(query);
          const result = page.locator("#search-results a").filter({ hasText: name });
          assert.equal(await result.getAttribute("href", { timeout: 2000 }), "/" + lang + "/about/#equipment");
        }
        await page.keyboard.press("Escape");
      }
    }
  }
});

scenario("an administrator can find a closed assistant conversation and save the daily mailing list", async ({ origin, profile, visit, token, password }) => {
  const visitor = await profile("assistant-customer");
  const page = await visitor.newPage();
  await visit(page, "/ru/");
  await page.locator(".sael-assistant-launcher").click();
  await page.locator(".sael-assistant-message-consent input").check();
  const question = "примерное количество дней на заказ";
  await page.locator("#sael-assistant-input").fill(question);
  await page.locator(".sael-assistant-compose button[type=submit]").click();
  await page.locator(".sael-assistant-log").getByText(/14 рабочих дней/).waitFor({timeout:12000});
  const session = await (await visitor.request.get(origin + "/api/assistant/session")).json();
  const close = await visitor.request.post(origin + "/api/assistant/conversations/" + session.conversation.id + "/close", {
    headers: {Origin:origin}, data:{}
  });
  assert.equal(close.status(), 200);
  const admin = await profile("assistant-admin");
  const setup = await admin.request.post(origin + "/api/admin/setup", {
    headers: {Origin:origin}, data:{token, username:"qaowner", password}
  });
  assert.equal(setup.status(), 200);
  const panel = await admin.newPage();
  panel.setDefaultTimeout(10000);
  await panel.goto(origin + "/admin");
  await panel.locator('#sidebar-nav [data-view="assistantHistory"]').click();
  const results = panel.locator("#assistant-history-results");
  await results.getByText(question).click();
  await results.locator(".history-thread").getByText(/14 рабочих дней/).waitFor();
  const search = panel.locator("#assistant-history-search");
  await search.locator("[name=q]").fill("невстречающееся");
  await search.locator("button[type=submit]").click();
  await results.getByText(/Совпадений нет/).waitFor();
  await search.locator("[name=q]").fill("14 рабочих");
  await search.locator("button[type=submit]").click();
  await results.getByText(question).waitFor();
  await panel.locator("#assistant-digest summary").click();
  const form = panel.locator("#assistant-digest-form");
  const addresses = "email1@example.org\nemail2@example.org";
  await form.locator("[name=enabled]").check();
  await form.locator("textarea").fill(addresses);
  await form.locator("button[type=submit]").click();
  await form.getByText(/Настройки рассылки сохранены/).waitFor();
  await panel.reload();
  await panel.locator('#sidebar-nav [data-view="assistant"]').click();
  await panel.locator('#workspace [data-view="assistantHistory"]').click();
  await panel.locator("#assistant-digest summary").click();
  assert.equal(await form.locator("textarea").inputValue(), addresses);
  await results.getByText(question).click();
  await results.locator(".history-thread").getByText(/14 рабочих дней/).waitFor();
  for (const width of [1280,390,360]) {
    await panel.setViewportSize({width,height:800});
    assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "history overflow at " + width);
  }
});

scenario("visitors resume one conversation across translated pages, tabs and Chrome restarts", async ({ origin, profile, visit, openChat, history, session, token, password }) => {
  let ctx = await profile("returning");
  const page = await ctx.newPage();
  await visit(page, "/ru/");
  await openChat(page);
  const handoff = page.locator(".sael-assistant-handoff-form");
  await handoff.locator("[name=name]").fill("Тестовый посетитель");
  await handoff.locator("[name=email]").fill("visitor@example.test");
  await handoff.locator("[name=topic]").fill(original);
  await handoff.locator("input[type=checkbox]").check();
  await handoff.locator("button[type=submit]").click();
  await history(page, original);
  const first = await session(ctx);
  assert.equal(first.status, "callback");
  assert(first.id);
  assert((await ctx.cookies()).some(c => c.httpOnly && c.expires > Date.now() / 1000));
  await page.locator(".sael-assistant-close").click();
  await page.locator('a[href="/ru/about/"]').first().click();
  await page.waitForURL("**/ru/about/");
  await openChat(page);
  await history(page, original);
  const form = page.locator(".sael-assistant-compose");
  await form.locator("#sael-assistant-input").fill(additional);
  await form.locator("button[type=submit]").click();
  await history(page, additional);
  assert.equal((await session(ctx)).id, first.id);
  await page.reload({ waitUntil: "domcontentloaded" });
  await openChat(page); await history(page, additional);
  const otherTab = await ctx.newPage();
  for (const url of ["/kg/services/sample-preparation/", "/en/about/"]) {
    await visit(otherTab, url); await openChat(otherTab); await history(otherTab, original); await history(otherTab, additional);
    assert.equal(await otherTab.locator("html").getAttribute("lang"), url.startsWith("/kg") ? "ky" : "en");
  }
  await ctx.close();
  const owner = await fetch(origin + "/api/admin/setup", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ token, username: "qaowner", password }) });
  assert.equal(owner.status, 200);
  const headers = { Origin: origin, Cookie: owner.headers.getSetCookie()[0].split(";")[0], "X-CSRF-Token": (await owner.json()).csrfToken, "Content-Type": "application/json" };
  async function staff(action, input) {
    const res = await fetch(origin + "/api/admin/assistant/" + action, { method: "POST", headers, body: JSON.stringify(input) });
    assert.equal(res.status, 200, action);
  }
  await staff("presence", { online: true });
  await staff("conversations/" + first.id + "/claim", {});
  await staff("conversations/" + first.id + "/messages", { text: reply });
  ctx = await profile("returning");
  const returning = await ctx.newPage();
  await visit(returning, "/en/"); await openChat(returning);
  await history(returning, original); await history(returning, reply);
  assert.equal((await session(ctx)).id, first.id);
  const outsider = await profile("different-visitor"), unrelated = await outsider.newPage();
  await visit(unrelated, "/en/about/"); await openChat(unrelated);
  assert.equal((await session(outsider)) ?? null, null);
  assert(!(await unrelated.locator(".sael-assistant-log").textContent()).includes(original));

  // Replicate the previous release: it returned a bearer token and kept it in the current tab only.
  const legacy = await profile("old-tab"), oldPage = await legacy.newPage();
  const create = await legacy.request.post(origin + "/api/assistant/conversations", { headers: { Origin: origin }, data: { consent: true, locale: "ru" } });
  assert.equal(create.status(), 201);
  const old = await create.json(); assert(old.token && old.id);
  const text = "Вопрос из предыдущей версии кабинета";
  const posted = await legacy.request.post(origin + "/api/assistant/conversations/" + old.id + "/messages", {
    headers: { Origin: origin, "X-Chat-Token": old.token }, data: { text }
  });
  assert.equal(posted.status(), 200);
  await oldPage.addInitScript(({ id, token }) => {
    sessionStorage.setItem("sael-assistant-session-v1", JSON.stringify({ id, token }));
  }, { id: old.id, token: old.token });
  await visit(oldPage, "/ru/"); await oldPage.locator(".sael-assistant-launcher").click(); await history(oldPage, text);
  assert.equal(await oldPage.evaluate(() => sessionStorage.getItem("sael-assistant-session-v1")), null);
  assert.equal((await session(legacy)).id, old.id);
  await legacy.close();
  const migrated = await profile("old-tab"), reopened = await migrated.newPage();
  await visit(reopened, "/kg/"); await reopened.locator(".sael-assistant-launcher").click(); await history(reopened, text);
  assert.equal((await session(migrated)).id, old.id);
});

scenario("a specialist reads the quotation request and delivers a signed PDF in its own conversation", async ({ origin, profile, visit, openChat, token, password }) => {
  const visitor = await profile("customer"), specialist = await profile("staff");
  const referenceHeaders = { Origin: origin };
  const brief = Buffer.from("%PDF-1.4\nTechnical assignment\n%%EOF\n");
  const order = await visitor.newPage(); await visit(order, "/ru/");
  const form = order.locator("#request-form");
  const entry = (await (await fetch(origin + "/api/cms/public")).json()).content.priceEntries[0];
  await form.locator("#quote-category").selectOption(entry.category);
  await form.locator('#quote-matches button[data-quote-item="' + entry.id + '"]').click();
  await form.locator('input[data-quantity="' + entry.id + '"]').fill("8");
  const fields = { company: "QA Mining", person: "Test Customer", email: "visitor@example.test", phone: "+996000000001",
    sample_type: "Концентрат", sample_count: "8", method: "AAS", comment: "Уточните график" };
  for (const [field, value] of Object.entries(fields)) await form.locator('[name="' + field + '"]').fill(value);
  await form.locator("[name=urgency]").selectOption("urgent");
  await form.locator("[name=technical_assignment]").setInputFiles({ name: "project.pdf", mimeType: "application/pdf", buffer: brief });
  await form.locator("[name=consent]").check();
  const [response] = await Promise.all([order.waitForResponse(r => r.url() === origin + "/api/quote-request"), form.locator("button[type=submit]").click()]);
  assert.equal(response.status(), 200);
  const { reference } = await response.json();
  const discuss = order.locator("#quote-discussion button");
  assert.match(await discuss.innerText(), /Обсудить заявку со специалистом/);
  await discuss.click();
  const panel = order.locator("#sael-assistant-panel");
  await panel.locator(".sael-assistant-message-user").getByText(reference, {exact: false}).waitFor();
  const sessionResult = async () => (await (await visitor.request.get(origin + "/api/assistant/session")).json()).conversation;
  const { id } = await sessionResult();
  await panel.locator(".sael-assistant-close").click(); await discuss.click();
  await panel.locator(".sael-assistant-message-user").getByText(reference, {exact: false}).waitFor();
  const linked = await sessionResult();
  assert.equal(linked.id, id);
  assert.equal(linked.messages.filter(row => row.actor === "user" && row.text.includes(reference)).length, 1);
  const administrator = await profile("journal-admin");
  const setup = await administrator.request.post(origin + "/api/admin/setup", { headers: referenceHeaders, data: { token, username: "qaowner", password } });
  assert.equal(setup.status(), 200);
  async function journalEntry() {
    const response = await administrator.request.get(origin + "/api/admin/inquiries?q=" + encodeURIComponent(reference));
    assert.equal(response.status(), 200);
    const rows = (await response.json()).items;
    assert.equal(rows.length, 1, "A quotation and its discussion are one inquiry");
    assert.equal(rows[0].reference, reference);
    assert.equal(rows[0].conversationId, id);
    return rows[0];
  }
  const incoming = await journalEntry();
  const journalUrl = origin + "/api/admin/inquiries/" + encodeURIComponent(incoming.id);
  assert.equal((await visitor.request.get(journalUrl)).status(), 401);
  assert.equal((await administrator.request.patch(journalUrl, {headers: referenceHeaders, data: {revision: incoming.revision, status: "closed"}})).status(), 403);
  assert.equal(incoming.status, "new");
  assert.equal(incoming.owner, null);
  assert.equal(incoming.firstResponseAt, null);
  assert(Number.isFinite(Date.parse(incoming.receivedAt)));
  const invite = await administrator.request.post(origin + "/api/admin/support/invitations", { headers: { ...referenceHeaders, "X-CSRF-Token": (await setup.json()).csrfToken },
    data: { username: "support2" } });
  assert.equal(invite.status(), 201);
  const active = await specialist.request.post(origin + "/api/support/activate", { headers: referenceHeaders, data: {
    username: "support2", token: (await invite.json()).token, fullName: "Тестовый Специалист", email: "staff@example.test", password
  }});
  assert.equal(active.status(), 200);
  const staff = await specialist.newPage();
  // Capture only text written by the page. The test never touches the desktop clipboard.
  await staff.addInitScript(() => { Object.defineProperty(navigator, "clipboard", { configurable: true,
    value: { writeText: async text => { window.testCopy = text; } } }); });
  await staff.goto(origin + "/support");
  const thread = staff.locator('#threads button[data-id="' + id + '"]');
  await thread.getByText("Заявки · " + reference, { exact: true }).waitFor();
  await thread.click(); await staff.locator("#online").check(); await staff.locator("#claim").click();
  const card = staff.locator(".quote-card").filter({ hasText: reference });
  await card.getByRole("button", { name: "Открыть заявку" }).click();
  const claimed = await journalEntry();
  assert.equal(claimed.status, "in_progress");
  assert.equal(claimed.owner.name, "Тестовый Специалист");
  assert.equal(claimed.firstResponseAt, null, "Claiming a request is not a customer reply");
  for (const field of ["QA Mining", "Концентрат", "Срочно", "8", "Уточните график", "AAS", "visitor@example.test", "+996000000001"]) {
    await card.getByText(field, { exact: true }).waitFor();
  }
  assert((await card.locator("li").textContent()).includes(entry.title.ru));
  const attachment = card.getByRole("link", { name: /Скачать ТЗ/ });
  const [briefDownload] = await Promise.all([staff.waitForEvent("download"), attachment.click()]);
  assert.deepEqual(await fs.readFile(await briefDownload.path()), brief);
  const copy = card.getByRole("button", { name: "Скопировать для бланка" });
  await copy.click();
  assert((await staff.evaluate(() => window.testCopy)).includes(reference));
  await staff.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: undefined }); });
  await copy.click();
  assert((await card.getByRole("textbox", { name: "Текст для копирования" }).inputValue()).includes(entry.code));
  const file = card.locator("input[type=file]");
  const signed = Buffer.from("%PDF-1.4\nSAEL quotation, first version\n%%EOF\n");
  await file.setInputFiles({ name: "signed-offer.pdf", mimeType: "application/pdf", buffer: signed });
  await order.locator("#sael-assistant-input").fill("Сообщение во время подготовки КП.");
  await order.locator(".sael-assistant-compose button[type=submit]").click();
  await panel.locator(".sael-assistant-message-user").getByText("Сообщение во время подготовки КП.", {exact:true}).waitFor();
  await staff.locator("#refresh").click();
  await staff.locator("#messages").getByText("Сообщение во время подготовки КП.", { exact: true }).waitFor();
  assert.equal(await file.evaluate(input => input.files[0].name), "signed-offer.pdf");
  const confirmation = staff.waitForEvent("dialog").then(async prompt => {
    assert(prompt.message().includes("signed-offer.pdf") && prompt.message().includes(reference)); await prompt.accept();
  });
  await Promise.all([confirmation, card.getByRole("button", { name: "Отправить подписанное КП в чат" }).click()]);
  const staffDownload = staff.locator("#messages a[download]").first();
  await staffDownload.waitFor();
  assert.deepEqual(await (await specialist.request.get(origin + await staffDownload.getAttribute("href"))).body(), signed);
  const customer = await visitor.newPage();
  await visit(customer, "/kg/"); await openChat(customer);
  const download = customer.locator('.sael-assistant-log a[href*="/proposal/"]').first();
  await download.waitFor();
  const [fileDownload] = await Promise.all([customer.waitForEvent("download"), download.click()]);
  assert.deepEqual(await fs.readFile(await fileDownload.path()), signed);
  const sent = await journalEntry();
  assert.equal(sent.status, "proposal_sent");
  assert.equal(sent.receivedAt, incoming.receivedAt);
  assert.equal(sent.owner.id, claimed.owner.id);
  assert.equal(sent.firstResponseAt, sent.quotedAt);
  assert(Date.parse(sent.firstResponseAt) >= Date.parse(incoming.receivedAt));
  const adminPage = await administrator.newPage();
  assert.equal((await adminPage.goto(origin + "/admin")).status(), 200);
  const journalButton = adminPage.getByRole("button", { name: /Журнал обращений/ });
  await journalButton.waitFor({timeout:10000}).catch(async error => {
    throw new Error("Admin journal did not open: " + (await adminPage.locator("body").innerText()).slice(0,450) + " (" + error.message + ")");
  });
  await journalButton.click();
  const journalView = adminPage.locator("#workspace");
  await journalView.getByText(reference, { exact: false }).first().waitFor();
  const journalText = await journalView.innerText();
  assert.match(journalText, /Тестовый Специалист/);
  assert.match(journalText, /КП отправлено/);
  await journalView.getByRole("button", {name: reference, exact: true}).click();
  const statusForm = journalView.locator("form").filter({has: adminPage.getByRole("button", {name: "Сохранить изменения"})});
  await statusForm.getByLabel("Статус").selectOption("closed");
  const saved = adminPage.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/api/admin/inquiries/"));
  await statusForm.getByRole("button", {name: "Сохранить изменения"}).click();
  assert.equal((await saved).status(), 200);
  const done = await journalEntry();
  assert.equal(done.status, "closed");
  assert.equal(done.firstResponseAt, sent.firstResponseAt);
  assert.equal(done.owner.id, sent.owner.id);
  assert(Date.parse(done.completedAt) >= Date.parse(sent.quotedAt));
});
