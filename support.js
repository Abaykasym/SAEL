"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const title = document.title;
  const chatApi = "/api/support/assistant/";
  const current = {
    user: null, csrf: "", generation: 0, view: "chats", online: false, presenceBusy: false,
    rows: [], seen: null, unread: new Set(), thread: null, detail: null, detailSignature: "",
    drafts: new Map(), request: 0, sending: false, refreshing: false, refreshAgain: false,
    faq: null, group: "home", lang: "ru", dirty: false, faqSaving: false, faqRequest: 0
  };
  const client = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, "0")).join("");
  const states = { waiting: "В очереди", callback: "Ожидает ответа", active: "В работе", closed: "Завершён", ai: "С помощником" };
  const errors = {
    invalid_credentials: "Проверьте логин, пароль и код подтверждения, если он включён.",
    invite_invalid: "Приглашение недействительно или истекло. Запросите новое у администратора.",
    staff_unavailable: "Включите «Принимать обращения», чтобы ответить.",
    already_claimed: "Диалог уже принял другой сотрудник.", claim_required: "Сначала примите диалог.",
    conversation_closed: "Диалог уже завершён.", revision_conflict: "Материалы изменились. Скопируйте нужные правки, загрузите свежую версию и повторите сохранение.",
    rate_limited: "Слишком много попыток. Повторите позже."
  };
  let pollTimer, heartbeatTimer;
  const inviteParams = new URLSearchParams(location.hash.slice(1));
  const invite = inviteParams.get("activate");
  const invitedUsername = inviteParams.get("username");
  let linkedChat = inviteParams.get("chat");
  if (invite || linkedChat) history.replaceState(null, "", location.pathname + location.search);

  const el = (tag, value, className) => {
    const element = document.createElement(tag);
    if (value != null) element.textContent = value;
    if (className) element.className = className;
    return element;
  };
  const local = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* Browser storage can be disabled. */ } }
  };
  const feedback = (text, error = false) => {
    $("feedback").classList.toggle("error", error);
    $("feedback").textContent = text;
  };
  function readable(err) { return err instanceof TypeError ? "Не удалось связаться с сайтом. Проверьте подключение." : err.message; }

  async function api(path, { method = "GET", body, pdf, keepalive = false } = {}) {
    const headers = {};
    if (pdf) headers["Content-Type"] = "application/pdf";
    else if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && current.csrf) headers["X-CSRF-Token"] = current.csrf;
    const response = await fetch(path, { method, headers, credentials: "same-origin", cache: "no-store", keepalive,
      body: pdf ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 403 && data.error === "forbidden_role" && path === "/api/support/prices" && current.user) {
        current.user.canEditPrices = false; clearPrices(); showView("chats"); feedback("Нет права редактировать прайс.", true);
      }
      if (response.status === 401 && current.user && !path.endsWith("/login")) resetSession("Сессия завершена. Войдите снова.");
      throw new Error(errors[data.error] || data.message || (response.status === 403 ? "Недостаточно прав для этого действия." : "Не удалось выполнить действие. Повторите попытку."));
    }
    return data;
  }
  function authScreen(mode) {
    $("auth-title").textContent = mode === "activate" ? "Активация кабинета" : "Вход в поддержку";
    $("login-form").hidden = mode !== "login";
    $("activate-form").hidden = mode !== "activate";
    $("role-message").hidden = mode !== "role";
    $("auth-error").textContent = "";
  }
  function resetSession(message = "") {
    clearTimeout(pollTimer);
    clearInterval(heartbeatTimer);
    current.generation++;
    current.faqRequest++;
    current.request++;
    Object.assign(current, { user: null, csrf: "", online: false, presenceBusy: false, refreshing: false, refreshAgain: false, rows: [], seen: null, thread: null, detail: null, detailSignature: "", faq: null, dirty: false, faqSaving: false, sending: false, group: "home", lang: "ru" });
    clearPrices();
    window.saelSupportPermissions?.setUser(null, api);
    current.drafts.clear();
    current.unread.clear();
    document.title = title;
    $("profile-form").reset();
    $("reply-form").reset();
    $("login-form").reset();
    $("activate-form").reset();
    $("messages").replaceChildren();
    clearQuoteCards();
    $("threads").replaceChildren();
    $("pairs").replaceChildren();
    $("thread").hidden = true;
    $("no-thread").hidden = false;
    $("desk").classList.remove("detail");
    $("workspace").hidden = true;
    $("account").hidden = true;
    $("display-name").textContent = "";
    $("loading").hidden = true;
    $("auth").hidden = false;
    $("thread-filter").value = "open";
    $("faq-lang").value = "ru";
    $("online").checked = false;
    $("online").disabled = false;
    $("presence-note").textContent = "Вы вне линии";
    feedback("");
    authScreen("login");
    $("auth-error").textContent = message;
  }
  function startSession(data) {
    if (!data.user || data.user.role !== "support") {
      authScreen("role");
      return;
    }
    current.generation++;
    current.user = data.user;
    current.csrf = data.csrfToken;
    $("login-form").reset();
    $("activate-form").reset();
    $("auth").hidden = true;
    $("workspace").hidden = false;
    $("account").hidden = false;
    fillProfile();
    drawNotificationButton();
    updateUnread();
    showView("chats");
    if (linkedChat && inviteParams.get("owner") === current.user.id) {
      selectThread(linkedChat);
      linkedChat = null;
    }
    heartbeatTimer = setInterval(() => {
      if (current.online && !current.presenceBusy) changePresence(true, true);
      if (!document.hidden) refreshPricePermission();
    }, 25000);
  }
  function fillProfile() {
    const user = current.user;
    $("prices-nav").hidden = user.canEditPrices !== true;
    window.saelSupportPermissions?.setUser(current.user, api);
    $("display-name").textContent = user.fullName || user.username;
    $("profile-form").elements.fullName.value = user.fullName || "";
    $("profile-form").elements.email.value = user.email || "";
    $("username-label").textContent = "Логин: " + user.username;
  }
  $("open-activation").onclick = () => { authScreen("activate"); $("activate-form").elements.username.focus(); };
  $("open-login").onclick = () => { authScreen("login"); $("login-form").elements.username.focus(); };
  for (const [id, route] of [["login-form", "login"], ["activate-form", "activate"]]) {
    $(id).onsubmit = async event => {
      event.preventDefault();
      const button = event.currentTarget.querySelector("button[type=submit]");
      if (button.disabled) return;
      const input = Object.fromEntries(new FormData(event.currentTarget));
      button.disabled = true;
      $("auth-error").textContent = "";
      try { startSession(await api("/api/support/" + route, { method: "POST", body: input })); }
      catch (err) { $("auth-error").textContent = readable(err); }
      finally { button.disabled = false; }
    };
  }
  $("logout").onclick = async () => {
    if (!canDiscard() || !discardPrice()) return;
    const button = $("logout");
    button.disabled = true;
    try {
      if (current.online) await changePresence(false);
      await api("/api/support/logout", { method: "POST", body: {} });
      resetSession();
    } catch (err) { feedback(readable(err), true); }
    finally { button.disabled = false; }
  };
  $("profile-form").onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector("button");
    button.disabled = true;
    try {
      const data = await api("/api/support/profile", { method: "PATCH", body: Object.fromEntries(new FormData(form)) });
      current.user = data.user; fillProfile(); feedback("Профиль сохранён.");
    } catch (err) { feedback(readable(err), true); }
    finally { button.disabled = false; }
  };
  function showView(view) {
    current.view = view;
    for (const name of ["chats", "faq", "prices", "profile"]) $(name).hidden = name !== view;
    for (const button of $("navigation").querySelectorAll("button")) {
      if (button.dataset.view === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    feedback("");
    if (view === "faq" && !current.faq) loadFaq();
    if (view === "prices" && !priceDirty) loadPrices();
    if (view === "chats") refresh();
  }
  $("navigation").onclick = event => {
    const view = event.target.closest("button")?.dataset.view;
    if (view && view !== current.view && (view !== "prices" || current.user?.canEditPrices)) showView(view);
  };
  function showPresence(data) {
    $("online").checked = current.online;
    $("presence-note").textContent = !current.online ? "Вы вне линии" : data.available
      ? "Вы на линии · новые обращения будут появляться в кабинете."
      : "Вы на линии · можно ответить на оставленные обращения.";
    drawThreadControls();
  }
  async function changePresence(online, heartbeat = false) {
    if (current.presenceBusy || !current.user) return;
    const generation = current.generation;
    current.presenceBusy = true;
    $("online").disabled = true;
    try {
      const data = await api(chatApi + "presence", { method: "POST", body: { online, client } });
      if (generation !== current.generation) return;
      current.online = online;
      showPresence(data);
      if (!heartbeat) refresh();
    } catch (err) {
      if (generation !== current.generation) return;
      $("online").checked = current.online;
      $("presence-note").textContent = "Сервер не подтвердил смену статуса. Проверьте соединение.";
      if (!heartbeat) feedback(readable(err), true);
    } finally {
      if (generation === current.generation) { current.presenceBusy = false; $("online").disabled = false; }
    }
  }
  $("online").onchange = event => changePresence(event.target.checked);
  window.addEventListener("pagehide", () => {
    if (current.user && current.online) api(chatApi + "presence", { method: "POST", body: { online: false, client }, keepalive: true }).catch(() => {});
  });
  window.addEventListener("pageshow", event => { if (event.persisted && current.online) changePresence(true, true); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && current.user) { refresh(); refreshPricePermission(); } });

  function notificationKey() { return "saelSupportNotify:" + current.user.id; }
  let workerPromise;
  function notificationWorker() {
    if (!navigator.serviceWorker || !window.isSecureContext) return Promise.resolve(null);
    if (!workerPromise) {
      workerPromise = navigator.serviceWorker.register("/support/support-notifications.js", { scope: "/support/" })
        .catch(() => { workerPromise = null; return null; });
    }
    return workerPromise;
  }
  navigator.serviceWorker?.addEventListener("message", event => {
    const message = event.data;
    if (message?.type === "open-support-chat" && message.userId === current.user?.id && typeof message.id === "string") {
      showView("chats"); selectThread(message.id);
    }
  });
  function drawNotificationButton() {
    const button = $("notify");
    if (!("Notification" in window) || !window.isSecureContext) {
      button.disabled = true; button.textContent = "Уведомления в кабинете"; return;
    }
    const enabled = Notification.permission === "granted" && local.get(notificationKey()) === "yes";
    if (enabled) notificationWorker();
    button.setAttribute("aria-pressed", String(enabled));
    button.textContent = enabled ? "Выключить уведомления браузера" : "Включить уведомления браузера";
  }
  $("notify").onclick = async () => {
    try {
      if (!("Notification" in window) || !current.user) return;
      const key = notificationKey();
      if (Notification.permission === "granted" && local.get(key) === "yes") local.set(key, "no");
      else {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") feedback("Разрешите уведомления для этого сайта в настройках браузера. Новые обращения также отмечаются в кабинете.");
        local.set(key, permission === "granted" ? "yes" : "no");
      }
      if (current.user) drawNotificationButton();
    } catch { feedback("Этот браузер показывает новые сообщения только в кабинете."); }
  };
  function notifyVisitor(row, signal, newRequest) {
    if (!("Notification" in window) || Notification.permission !== "granted" || local.get(notificationKey()) !== "yes") return;
    const uid = current.user.id;
    const key = "saelSupportEvent:" + uid;
    const send = async () => {
      if (current.user?.id !== uid) return;
      let recent = [];
      try { recent = JSON.parse(local.get(key) || "[]"); if (!Array.isArray(recent)) recent = []; } catch { recent = []; }
      const eventId = row.id + ":" + signal;
      if (recent.includes(eventId)) return;
      local.set(key, JSON.stringify([...recent.slice(-199), eventId]));
      const subject = newRequest ? "Новое обращение в SAEL" : "Новое сообщение клиента";
      const options = { body: "Откройте переписку в кабинете поддержки.", tag: "sael-" + row.id, icon: "/assets/sael-logo-mark.svg", data: { id: row.id, userId: uid } };
      const reg = await notificationWorker();
      if (current.user?.id !== uid || !current.online) return;
      if (reg?.active && typeof reg.showNotification === "function") {
        try { await reg.showNotification(subject, options); return; } catch { /* Fall back to the desktop constructor. */ }
      }
      try {
        const note = new Notification(subject, options);
        note.onclick = () => { window.focus(); if (current.user?.id === uid) { showView("chats"); selectThread(row.id); } note.close(); };
      } catch { /* The in-app unread badge also works without system notifications. */ }
    };
    if (navigator.locks) navigator.locks.request(key, send).catch(() => {});
    else send();
  }
  function updateUnread() {
    const count = current.unread.size;
    $("unread-count").hidden = !count;
    $("unread-count").textContent = String(count);
    $("unread-count").setAttribute("aria-label", "Непрочитанные диалоги: " + count);
    document.title = count ? "(" + count + ") " + title : title;
  }
  function consume(rows) {
    const next = new Map();
    const previous = current.seen;
    for (const row of rows) {
      const old = previous?.get(row.id);
      const visitor = row.lastVisitorId || (row.lastMessage?.actor === "user" ? row.lastMessage.id : null);
      next.set(row.id, { visitor, requestedAt: row.requestedAt });
      const newRequest = !!row.requestedAt && old?.requestedAt !== row.requestedAt;
      const newMessage = !!visitor && old?.visitor !== visitor;
      if (row.status === "closed" || (row.assignedTo && row.assignedTo !== current.user.id)) { current.unread.delete(row.id); continue; }
      if (!previous || !current.online || !(newRequest || newMessage)) continue;
      const reading = current.thread === row.id && current.view === "chats" && !document.hidden && $("desk").classList.contains("detail");
      if (!reading) { current.unread.add(row.id); notifyVisitor(row, newRequest ? row.requestedAt : visitor, newRequest); }
    }
    for (const id of current.unread) if (!next.has(id)) current.unread.delete(id);
    current.seen = next; current.rows = rows; updateUnread();
  }
  function schedule() {
    clearTimeout(pollTimer);
    if (!current.user || (!current.online && (document.hidden || current.view !== "chats"))) return;
    pollTimer = setTimeout(refresh, current.online ? (document.hidden ? 10000 : 5000) : 15000);
  }
  async function refresh() {
    if (!current.user) return;
    clearTimeout(pollTimer);
    if (current.refreshing) { current.refreshAgain = true; return; }
    const generation = current.generation;
    current.refreshing = true;
    try {
      const data = await api(chatApi + "conversations");
      if (generation !== current.generation) return;
      consume(data.conversations);
      drawList();
      if (current.thread && current.view === "chats" && !document.hidden) {
        const summary = current.rows.find(row => row.id === current.thread);
        if (!summary) clearThread();
        else if (summarySignature(summary) !== current.detailSignature) await loadThread(current.thread, false, summarySignature(summary));
      }
      if (generation === current.generation) $("connection").textContent = "";
    } catch (err) {
      if (generation === current.generation) $("connection").textContent = readable(err);
    } finally {
      if (generation === current.generation) {
        current.refreshing = false;
        if (current.refreshAgain) { current.refreshAgain = false; refresh(); } else schedule();
      }
    }
  }
  function summarySignature(row) { return JSON.stringify([row.updatedAt, row.messageCount, row.status, row.assignedTo, row.staffConnected, row.assignedOnline, row.quotes]); }
  function drawList() {
    const filter = $("thread-filter").value;
    const rows = current.rows.filter(row => filter === "closed" ? row.status === "closed"
      : filter === "mine" ? row.status !== "closed" && row.assignedTo === current.user.id
      : ["waiting", "callback", "active"].includes(row.status));
    const list = $("threads");
    const focused = document.activeElement.closest?.("button[data-id]")?.dataset.id;
    const nodes = rows.map(row => {
      const button = el("button", null, "thread-row");
      button.type = "button"; button.dataset.id = row.id;
      if (current.thread === row.id) button.setAttribute("aria-current", "true");
      button.append(el("strong", row.contact?.name || "Посетитель сайта"), el("small", states[row.status] || "Диалог"));
      if (row.quotes?.length) button.append(el("small", "Заявки · " + row.quotes.join(", "), "thread-quotes"));
      if (row.lastMessage?.text) button.append(el("span", row.lastMessage.text.slice(0, 130), "thread-preview"));
      if (current.unread.has(row.id)) button.append(el("span", "Новое", "unread"));
      return button;
    });
    list.replaceChildren(...(nodes.length ? nodes : [el("p", "Здесь пока нет обращений.", "empty")]));
    if (focused) Array.from(list.children).find(item => item.dataset.id === focused)?.focus({ preventScroll: true });
  }
  $("thread-filter").onchange = drawList;
  $("threads").onclick = event => { const id = event.target.closest("button")?.dataset.id; if (id) selectThread(id); };
  $("refresh").onclick = refresh;
  function clearThread() {
    current.request++; current.thread = null; current.detail = null; current.detailSignature = "";
    clearQuoteCards();
    $("desk").classList.remove("detail"); $("thread").hidden = true; $("no-thread").hidden = false;
    $("no-thread").querySelector("h2").textContent = "Выберите обращение";
  }
  $("back-threads").onclick = () => { clearThread(); drawList(); $("thread-filter").focus(); };
  function selectThread(id) {
    if (id !== current.thread) clearQuoteCards();
    current.thread = id; current.detail = null; current.detailSignature = ""; current.unread.delete(id); updateUnread();
    $("desk").classList.add("detail"); $("thread").hidden = true; $("no-thread").hidden = false;
    $("no-thread").querySelector("h2").textContent = "Загружаем диалог…";
    drawList(); feedback("");
    loadThread(id, true).catch(err => { if (current.thread === id) { clearThread(); feedback(readable(err), true); } });
  }
  async function loadThread(id, focus, signature = "") {
    const request = ++current.request;
    const { conversation } = await api(chatApi + "conversations/" + encodeURIComponent(id));
    if (request !== current.request || id !== current.thread) return;
    current.detailSignature = signature || summarySignature({ ...conversation, messageCount: conversation.messages.length });
    renderThread(conversation, focus);
  }
  function renderThread(row, focus = false) {
    current.detail = row;
    $("thread").hidden = false; $("no-thread").hidden = true;
    $("thread-title").textContent = row.contact?.name || "Посетитель сайта";
    $("thread-meta").textContent = [states[row.status], row.assignedName, (row.locale || "").toUpperCase()].filter(Boolean).join(" · ");
    $("contact").textContent = [row.contact?.email, row.contact?.phone].filter(Boolean).join(" · ");
    const history = $("messages"), atEnd = history.scrollHeight - history.scrollTop - history.clientHeight < 80;
    if (history.dataset.id !== row.id) { history.replaceChildren(); history.dataset.id = row.id; }
    const messages = row.messages || [];
    if (history.childElementCount > messages.length || (history.firstChild && history.firstChild.dataset.id !== messages[0]?.id)) history.replaceChildren();
    for (const message of messages.slice(history.childElementCount)) {
      const article = el("article", null, "message"); article.dataset.id = message.id; article.dataset.actor = message.actor;
      const author = { user: row.contact?.name || "Клиент", staff: message.staffName || "Специалист SAEL", assistant: "Помощник SAEL", system: "Событие" };
      const time = new Date(message.createdAt).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      article.append(el("small", (author[message.actor] || "Событие") + " · " + time), el("p", message.text));
      const proposal = message.proposal;
      if (proposal?.reference && proposal.version) {
        article.append(quoteLink(quoteUrl(row.id, proposal.reference) + "/proposal/" + encodeURIComponent(proposal.version),
          "Скачать КП " + proposal.reference + " · PDF"));
      }
      history.append(article);
    }
    if (atEnd || focus) history.scrollTop = history.scrollHeight;
    const input = $("reply-form").elements.text;
    if (input.dataset.id !== row.id) { input.dataset.id = row.id; input.value = current.drafts.get(row.id) || ""; }
    drawThreadControls();
    if (focus) $("thread-title").focus({ preventScroll: true });
  }
  function drawThreadControls() {
    const row = current.detail;
    if (!row) return;
    const own = row.assignedTo === current.user?.id, active = row.status === "active";
    const allowed = own && active && current.online;
    syncQuoteCards(row, allowed);
    const assignedElsewhere = !!row.assignedTo && !own;
    const mayTakeOver = current.user?.canManageSupportPrices === true && !row.assignedOnline;
    $("claim").hidden = row.status === "closed" || (active && own) || (assignedElsewhere && !mayTakeOver);
    $("claim").disabled = !current.online || current.sending;
    $("close-thread").hidden = row.status === "closed" || (!!row.assignedTo && !own);
    $("close-thread").disabled = current.sending;
    $("reply-form").elements.text.disabled = !allowed || current.sending;
    $("reply-form").querySelector("button").disabled = !allowed || current.sending;
    $("reply-hint").textContent = row.status === "closed" ? "Диалог завершён." : !current.online ? "Для ответа включите приём обращений."
      : allowed ? "" : assignedElsewhere && !mayTakeOver ? "Назначен другой специалист: " + (row.assignedName || "сотрудник поддержки") : "Примите диалог, чтобы ответить.";
  }
  $("reply-form").elements.text.oninput = event => { if (current.thread) current.drafts.set(current.thread, event.target.value); };
  async function threadAction(action) {
    const id = current.thread;
    if (!id || current.sending) return;
    const text = $("reply-form").elements.text.value.trim();
    if (action === "messages" && !text) return;
    if (action === "close" && !confirm("Завершить выбранный диалог? История переписки сохранится.")) return;
    const generation = current.generation;
    current.sending = true; drawThreadControls();
    try {
      const { conversation } = await api(chatApi + "conversations/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: action === "messages" ? { text } : {} });
      if (generation !== current.generation) return;
      if (action === "messages") current.drafts.delete(id);
      if (id === current.thread) {
        current.request++;
        if (action === "messages") $("reply-form").elements.text.value = "";
        renderThread(conversation);
      }
      refresh();
    } catch (err) { if (generation === current.generation) { feedback(readable(err), true); refresh(); } }
    finally { if (generation === current.generation) { current.sending = false; drawThreadControls(); } }
  }
  $("claim").onclick = () => threadAction("claim");
  $("close-thread").onclick = () => threadAction("close");
  $("reply-form").onsubmit = event => { event.preventDefault(); threadAction("messages"); };

  const quoteCards = new Map();
  function quoteUrl(threadId, reference) {
    return chatApi + "conversations/" + encodeURIComponent(threadId) + "/quotes/" + encodeURIComponent(reference);
  }
  function clearQuoteCards() {
    quoteCards.clear();
    $("thread-quote-list").replaceChildren();
    $("thread-quotes").hidden = true;
  }
  function quoteLink(address, label) {
    const link = el("a", label); link.href = address; link.download = ""; return link;
  }
  function showQuoteRequest(container, request, address) {
    const f = request.fields || {}, unit = { sample: "проб.", test: "исп.", batch: "парт.", kg: "кг", hour: "ч" };
    const received = new Date(request.receivedAt);
    const details = [
      ["Дата заявки (Бишкек)", Number.isNaN(received.getTime()) ? "" : received.toLocaleString("ru-RU", { timeZone: "Asia/Bishkek" })],
      ["Компания", f.company], ["Контактное лицо", f.person], ["Электронная почта", f.email], ["Телефон", f.phone], ["Страна", f.country],
      ["Материал", f.sample_type], ["Количество образцов", f.sample_count], ["Описание задачи", f.research], ["Метод", f.method],
      ["Срочность", ({ standard: "Обычный срок", urgent: "Срочно" })[f.urgency]], ["Желаемая дата", f.deadline],
      ["Пожелания", f.comment]
    ].filter(([, value]) => value !== undefined && value !== null && value !== "");
    const lines = ["Заявка " + request.reference], list = el("dl", null, "quote-fields");
    for (const [label, value] of details) {
      list.append(el("dt", label), el("dd", value)); lines.push(label + ": " + value);
    }
    container.append(list);
    const items = Array.isArray(f.quote_items) ? f.quote_items : [];
    if (items.length) {
      const analyses = el("ul"); container.append(el("h5", "Запрошенные исследования"), analyses);
      lines.push("", "Запрошенные исследования");
      for (const item of items) {
        const name = [item.code, item.title || item.id].filter(Boolean).join(" · ");
        const quantity = Number(item.quantity).toLocaleString("ru-RU") + " " + (unit[item.unit] || item.unit || "");
        const line = name + " — " + quantity; analyses.append(el("li", line)); lines.push(line);
      }
    }
    if (request.attachment?.filename) {
      container.append(quoteLink(address + "/attachment", "Скачать ТЗ · " + request.attachment.filename));
      lines.push("Приложенное ТЗ: " + request.attachment.filename);
    }
    const copy = el("button", "Скопировать для бланка"), note = el("p", "", "muted");
    copy.type = "button"; note.setAttribute("role", "status"); container.append(copy, note);
    copy.onclick = async () => {
      const text = lines.join("\n");
      try { await navigator.clipboard.writeText(text); note.textContent = "Данные заявки скопированы."; }
      catch {
        let fallback = container.querySelector("textarea");
        if (!fallback) {
          const label = el("label", "Текст для копирования"); fallback = el("textarea");
          fallback.readOnly = true; fallback.rows = 6; label.append(fallback); container.append(label);
        }
        fallback.value = text; fallback.focus(); fallback.select(); note.textContent = "Текст выделен. Используйте команду «Копировать».";
      }
    };
  }
  function quoteCard(threadId, reference) {
    const address = quoteUrl(threadId, reference), card = el("section", null, "quote-card");
    const heading = el("h4", "Заявка " + reference), open = el("button", "Открыть заявку");
    const details = el("div", null, "quote-detail"), data = el("div", null, "quote-data"), status = el("p");
    open.type = "button"; open.setAttribute("aria-expanded", "false"); open.setAttribute("aria-controls", "staff-quote-" + reference);
    details.id = "staff-quote-" + reference; details.hidden = true; status.setAttribute("role", "status");
    const form = el("form", null, "proposal-form"), label = el("label", "Подписанное КП в формате PDF (до 10 МБ)");
    const file = el("input"), send = el("button", "Отправить подписанное КП в чат", "primary");
    file.type = "file"; file.accept = "application/pdf,.pdf"; file.required = true; send.type = "submit";
    label.append(file); form.append(label, send); details.append(data, form); card.append(heading, open, details, status);
    let loaded = false, sending = false;
    function notice(text, bad = false) { status.textContent = text; status.classList.toggle("error", bad); }
    open.onclick = async () => {
      if (!loaded) {
        if (open.disabled) return;
        open.disabled = true; notice("Загружаем заявку…");
        try {
          const result = await api(address);
          if (!card.isConnected) return;
          showQuoteRequest(data, result.request, address); loaded = true; notice("");
        } catch (error) { notice(readable(error), true); return; }
        finally { open.disabled = false; }
      }
      details.hidden = !details.hidden;
      open.setAttribute("aria-expanded", String(!details.hidden)); open.textContent = details.hidden ? "Открыть заявку" : "Свернуть заявку";
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const document = file.files[0];
      if (sending || !document || form.hidden) return;
      if (!document.size || document.size > 10 * 1024 * 1024) { notice("Выберите непустой PDF размером до 10 МБ.", true); return; }
      if (!/\.pdf$/i.test(document.name) && document.type !== "application/pdf") { notice("Выберите документ PDF.", true); return; }
      if (!confirm("Отправить клиенту файл «" + document.name + "» по заявке " + reference + "?")) return;
      sending = true; send.disabled = file.disabled = true; notice("Отправляем документ…");
      try {
        const result = await api(address + "/proposal", { method: "POST", pdf: document });
        if (!card.isConnected || current.thread !== threadId) return;
        current.request++;
        if (!current.detail || Date.parse(result.conversation.updatedAt) >= Date.parse(current.detail.updatedAt)) renderThread(result.conversation);
        file.value = ""; notice("КП отправлено. Клиент может скачать документ в переписке."); refresh();
      } catch (error) { notice(readable(error), true); }
      finally { sending = false; send.disabled = file.disabled = false; }
    };
    return { card, form };
  }
  function syncQuoteCards(row, canSend) {
    const list = $("thread-quote-list"), references = Array.isArray(row.quotes) ? row.quotes : [];
    if (list.dataset.thread !== row.id) { clearQuoteCards(); list.dataset.thread = row.id; }
    $("thread-quotes").hidden = !references.length;
    for (const [reference, parts] of quoteCards) if (!references.includes(reference)) {
      parts.card.remove(); quoteCards.delete(reference);
    }
    for (const reference of references) {
      if (!quoteCards.has(reference)) {
        const parts = quoteCard(row.id, reference); list.append(parts.card); quoteCards.set(reference, parts);
      }
      quoteCards.get(reference).form.hidden = !canSend;
    }
  }

  let priceData = null, selectedPriceId = null, priceDirty = false, priceSaving = false, priceRequest = 0;
  let priceLoading = false, permissionCheck = null;
  const priceLanguages = { ru: "Русский", kg: "Кыргызча", en: "English" };
  for (const [lang, label] of Object.entries(priceLanguages)) {
    const group = el("fieldset", null, "price-translation");
    group.append(el("legend", label));
    for (const [key, caption] of [["title", "Название услуги"], ["amount", "Стоимость"], ["detail", "Метод / параметры"]]) {
      const field = el("label", caption), input = el(key === "detail" ? "textarea" : "input");
      input.id = "price-" + key + "-" + lang;
      input.maxLength = 10000; input.lang = lang === "kg" ? "ky" : lang;
      if (key === "detail") input.rows = 2;
      field.append(input); group.append(field);
    }
    $("price-locales").append(group);
  }
  function clearPrices() {
    priceRequest++;
    priceData = null; selectedPriceId = null; priceDirty = false; priceSaving = false; priceLoading = false;
    priceControlsBusy(false);
    $("prices-nav").hidden = true;
    $("price-search").value = "";
    $("price-form").reset();
    $("price-form").hidden = true;
    $("price-empty").hidden = false;
    $("price-list").replaceChildren();
    $("price-category").replaceChildren();
    $("price-heading").textContent = "";
  }
  async function refreshPricePermission() {
    const generation = current.generation;
    if (!current.user || permissionCheck === generation) return;
    permissionCheck = generation;
    try {
      const data = await api("/api/support/session");
      if (generation !== current.generation || !current.user) return;
      if (!data.authenticated) { resetSession("Сессия завершена. Войдите снова."); return; }
      current.user.canEditPrices = data.user.canEditPrices === true;
      current.user.canManageSupportPrices = data.user.canManageSupportPrices === true;
      window.saelSupportPermissions?.setUser(current.user, api);
      if (!current.user.canEditPrices && !$("prices-nav").hidden) {
        clearPrices();
        if (current.view === "prices") { showView("chats"); feedback("Администратор отозвал право редактировать прайс.", true); }
      }
      $("prices-nav").hidden = !current.user.canEditPrices;
    } catch { /* Keep the current view while disconnected. */ }
    finally { if (permissionCheck === generation) permissionCheck = null; }
  }
  window.addEventListener("focus", refreshPricePermission);
  function priceControlsBusy(busy) {
    $("price-form").querySelectorAll("input,select,textarea,button").forEach(field => { field.disabled = busy; });
    $("new-price").disabled = $("reload-prices").disabled = busy;
    priceFormControls();
    renderPriceList();
  }
  async function loadPrices() {
    if (!current.user?.canEditPrices || priceSaving || priceLoading) return;
    const serial = ++priceRequest, generation = current.generation;
    priceLoading = true; priceControlsBusy(true);
    try {
      const data = await api("/api/support/prices");
      if (serial !== priceRequest || generation !== current.generation) return;
      const id = selectedPriceId;
      priceData = data;
      openPrice(data.entries.find(row => row.id === id) || null);
    } catch (err) { if (serial === priceRequest) feedback(readable(err), true); }
    finally { if (serial === priceRequest) { priceLoading = false; priceControlsBusy(false); } }
  }
  function renderPriceList() {
    const search = $("price-search").value.trim().toLocaleLowerCase();
    const rows = (priceData?.entries || []).filter(row => !search || [row.code, ...Object.values(row.title)]
      .some(text => String(text || "").toLocaleLowerCase().includes(search)));
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const button = el("button", null, "thread-row"); button.type = "button"; button.dataset.priceId = row.id;
      button.disabled = priceSaving || priceLoading;
      if (row.id === selectedPriceId) button.setAttribute("aria-current", "true");
      button.append(el("strong", row.title.ru || row.title.en || row.code || "Позиция без названия"),
        el("small", [row.code, row.amountLocalized.ru, row.status === "draft" ? "Черновик" : "Опубликовано"].filter(Boolean).join(" · ")));
      fragment.append(button);
    }
    if (!rows.length) fragment.append(el("p", "Позиции не найдены.", "empty"));
    $("price-list").replaceChildren(fragment);
  }
  function priceFormControls() {
    const shared = $("shared-price").checked, published = $("price-status").value === "published";
    $("shared-price-label").hidden = !shared;
    $("shared-price-amount").required = published && shared;
    $("shared-price-amount").disabled = !shared || priceSaving || priceLoading;
    for (const lang of Object.keys(priceLanguages)) {
      const amount = $("price-amount-" + lang);
      amount.parentElement.hidden = shared; amount.disabled = shared || priceSaving || priceLoading;
      amount.required = published && !shared;
      $("price-title-" + lang).required = published;
    }
  }
  function openPrice(row, isNew = false) {
    selectedPriceId = row?.id || null;
    priceDirty = false;
    $("price-form").hidden = !row && !isNew;
    $("price-empty").hidden = !$("price-form").hidden;
    renderPriceList();
    if ($("price-form").hidden) return;
    const categories = priceData.categories.ru || {};
    $("price-category").replaceChildren(...Object.entries(categories).map(([id, label]) => new Option(label, id)));
    if (row?.category && !Object.hasOwn(categories, row.category)) $("price-category").add(new Option(row.category, row.category));
    $("price-category").value = row?.category || Object.keys(categories)[0] || "";
    $("price-code").value = row?.code || "";
    $("price-status").value = row?.status || "draft";
    $("price-heading").textContent = isNew ? "Новая позиция" : row.title.ru || row.code || "Позиция прайса";
    for (const lang of Object.keys(priceLanguages)) {
      $("price-title-" + lang).value = row?.title[lang] || "";
      $("price-detail-" + lang).value = row?.detailLocalized[lang] || "";
      $("price-amount-" + lang).value = row?.amountLocalized[lang] || "";
    }
    $("shared-price").checked = !row || Object.values(row.amountLocalized).every(value => value === row.amountLocalized.ru);
    $("shared-price-amount").value = row?.amountLocalized.ru || "";
    priceFormControls();
  }
  function discardPrice() { return !priceDirty || confirm("Отменить несохранённые изменения позиции прайса?"); }
  function priceInput() {
    const value = key => $(key).value.trim();
    const langFields = key => Object.fromEntries(Object.keys(priceLanguages).map(lang => [lang,
      key === "amount" && $("shared-price").checked ? value("shared-price-amount") : value("price-" + key + "-" + lang)]));
    return { title: langFields("title"), detailLocalized: langFields("detail"), amountLocalized: langFields("amount"),
      category: value("price-category"), code: value("price-code"), status: value("price-status") };
  }
  $("price-list").onclick = event => {
    const id = event.target.closest("button")?.dataset.priceId;
    if (!id || priceSaving || !discardPrice()) return;
    openPrice(priceData.entries.find(row => row.id === id)); $("price-heading").focus();
  };
  $("new-price").onclick = () => {
    if (!priceData || priceSaving || !discardPrice()) return;
    openPrice(null, true); $("price-title-ru").focus();
  };
  $("price-search").oninput = renderPriceList;
  $("price-form").oninput = () => { priceDirty = true; priceFormControls(); };
  $("price-status").onchange = () => { priceDirty = true; priceFormControls(); };
  $("shared-price").onchange = () => {
    if ($("shared-price").checked) $("shared-price-amount").value = $("price-amount-ru").value;
    else for (const lang of Object.keys(priceLanguages)) $("price-amount-" + lang).value = $("shared-price-amount").value;
    priceDirty = true; priceFormControls();
  };
  $("cancel-price").onclick = () => {
    if (!priceSaving && discardPrice()) openPrice(priceData.entries.find(row => row.id === selectedPriceId) || null);
  };
  $("reload-prices").onclick = () => { if (discardPrice()) loadPrices(); };
  $("price-form").onsubmit = async event => {
    event.preventDefault();
    if (!priceData || priceSaving || !current.user?.canEditPrices) return;
    const input = { revision: priceData.revision, entry: priceInput() };
    const original = priceData.entries.find(row => row.id === selectedPriceId);
    if (original) {
      input.id = original.id;
      for (const key of Object.keys(input.entry)) {
        if (JSON.stringify(input.entry[key]) === JSON.stringify(original[key])) delete input.entry[key];
      }
      if (!Object.keys(input.entry).length) { priceDirty = false; feedback("Изменений нет."); return; }
    }
    const serial = ++priceRequest, generation = current.generation;
    priceSaving = true;
    priceControlsBusy(true);
    try {
      const data = await api("/api/support/prices", { method: original ? "PUT" : "POST", body: input });
      if (generation !== current.generation || serial !== priceRequest) return;
      priceData = data;
      openPrice(data.entries.find(row => row.id === data.savedId));
      feedback("Позиция прайса сохранена.");
    } catch (err) { if (generation === current.generation && serial === priceRequest) feedback(readable(err), true); }
    finally {
      if (generation === current.generation && serial === priceRequest) {
        priceSaving = false; priceControlsBusy(false);
      }
    }
  };

  function canDiscard() { return !current.dirty || confirm("Отменить несохранённые изменения вопросов и ответов?"); }
  function enableFaq(enabled) {
    $("faq-group").disabled = $("faq-lang").disabled = !enabled;
    for (const field of $("faq-form").querySelectorAll("input,textarea,button")) field.disabled = !enabled;
    $("reload-faq").disabled = current.faqSaving;
  }
  async function loadFaq() {
    if (current.faqSaving) return;
    const request = ++current.faqRequest;
    enableFaq(false);
    try {
      const data = await api("/api/support/faq");
      if (request !== current.faqRequest) return;
      current.faq = data;
      if (!data.groups.some(group => group.id === current.group)) current.group = data.groups[0]?.id || "home";
      current.dirty = false; drawFaq(); feedback("");
    } catch (err) { if (request === current.faqRequest) feedback(readable(err), true); }
    finally { if (request === current.faqRequest) enableFaq(!!current.faq?.groups.length); }
  }
  function pairEditor(question = "", answer = "") {
    const row = el("fieldset", null, "faq-row");
    const qLabel = el("label", "Вопрос"), aLabel = el("label", "Ответ");
    const q = el("input"), a = el("textarea");
    q.required = a.required = true; q.maxLength = a.maxLength = 10000;
    q.value = question; a.value = answer; a.rows = 3;
    qLabel.append(q); aLabel.append(a);
    const remove = el("button", "Удалить вопрос"); remove.type = "button";
    remove.onclick = () => { row.remove(); current.dirty = true; $("add-pair").focus(); };
    row.append(qLabel, aLabel, remove); $("pairs").append(row); return q;
  }
  function drawFaq() {
    const data = current.faq;
    const options = data.groups.map(g => new Option(g.title?.[current.lang] || g.title?.ru || g.id, g.id));
    $("faq-group").replaceChildren(...options); $("faq-group").value = current.group; $("faq-lang").value = current.lang;
    $("pairs").replaceChildren();
    const group = data.groups.find(g => g.id === current.group);
    for (const [question, answer] of group?.faqs?.[current.lang] || []) pairEditor(question, answer);
  }
  function switchFaq(target) {
    if (!current.faq || !canDiscard()) { $("faq-group").value = current.group; $("faq-lang").value = current.lang; return; }
    if (target === "group") current.group = $("faq-group").value; else current.lang = $("faq-lang").value;
    current.dirty = false; feedback(""); drawFaq();
  }
  $("faq-group").onchange = () => switchFaq("group");
  $("faq-lang").onchange = () => switchFaq("lang");
  $("faq-form").oninput = () => { current.dirty = true; };
  $("add-pair").onclick = () => { current.dirty = true; pairEditor().focus(); };
  $("reload-faq").onclick = () => { if (canDiscard()) loadFaq(); };
  $("faq-form").onsubmit = async event => {
    event.preventDefault();
    if (!current.faq || current.faqSaving) return;
    const pairs = Array.from($("pairs").querySelectorAll(".faq-row"), row => [row.querySelector("input").value.trim(), row.querySelector("textarea").value.trim()]);
    if (pairs.some(pair => pair.some(value => !value))) { feedback("Заполните вопрос и ответ или удалите пустую строку.", true); return; }
    const generation = current.generation;
    current.faqSaving = true; enableFaq(false);
    try {
      const data = await api("/api/support/faq", { method: "PUT", body: { revision: current.faq.revision, id: current.group, lang: current.lang, pairs } });
      if (generation !== current.generation) return;
      current.faq = data; current.dirty = false; drawFaq(); feedback("Вопросы и ответы сохранены на сайте.");
    } catch (err) { if (generation === current.generation) feedback(readable(err), true); }
    finally { if (generation === current.generation) { current.faqSaving = false; enableFaq(true); } }
  };
  window.addEventListener("beforeunload", event => { if (current.dirty || priceDirty) { event.preventDefault(); event.returnValue = ""; } });
  async function bootstrap() {
    try {
      const data = await api("/api/support/session");
      resetSession();
      if (invite) {
        authScreen("activate"); $("activate-form").elements.token.value = invite;
        if (invitedUsername) $("activate-form").elements.username.value = invitedUsername;
      } else if (data.authenticated) startSession(data);
    } catch (err) {
      resetSession(readable(err));
      if (invite) {
        authScreen("activate"); $("activate-form").elements.token.value = invite;
        $("activate-form").elements.username.value = invitedUsername || "";
      }
    }
  }
  bootstrap();
})();
