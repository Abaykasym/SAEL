/* SAEL visitor assistant: consent-gated conversations and explicit staff handoff. */
(function () {
  "use strict";
  if (window.saelAssistantMounted || !["http:", "https:"].includes(location.protocol)) return;
  window.saelAssistantMounted = true;
  const STORAGE_KEY = "sael-assistant-session-v1", MAX_TEXT = 1500;
  const PRESENCE_REFRESH_MS = 15000;
  const INTERACTION_REFRESH_MS = 5000;
  const DEFAULT_PORTRAIT = "/assets/sael-professor-kg.webp";
  const copy = {
    ru: {
      launcher: "Помощник SAEL", close: "Свернуть чат", title: "Помощник SAEL", ai: "ИИ-помощник", knowledge: "Справочник SAEL", staff: "Специалист SAEL", you: "Вы", system: "Статус обращения", sources: "Источники", welcome: "Помогу найти услугу, расценки и требования к образцам. При необходимости вопрос можно передать специалисту SAEL.",
      disclosureAi: "Для подготовки ответа ИИ-помощник передаёт сообщения в OpenAI.", disclosureKnowledge: "Помощник подбирает ответы из материалов SAEL.", consent: "Согласен на обработку сообщений для ответа на мой вопрос.", question: "Ваш вопрос", placeholder: "Услуга, метод, материал или требования к образцам…", send: "Отправить", sending: "Отправляем…", thinking: "Готовим ответ…", suggestLabel: "С чего начать", suggestions: ["Как выбрать нужный анализ?", "Где посмотреть цены?", "Как подготовить и отправить образцы?"],
      human: "Связаться со специалистом", humanNeeded: "Для этого вопроса полезна консультация специалиста SAEL.", online: "Специалисты доступны", offline: "Можно оставить запрос на ответ", hours: "Время работы специалистов", bishkek: "Бишкек", weekdays: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"], contacts: "Контакты лаборатории", phone: "Позвонить", email: "Написать в лабораторию",
      handoffTitle: "Передать вопрос специалисту", handoffLive: "Запрос поступит в очередь специалистов. Ответ появится в этом чате после подключения сотрудника.", handoffOffline: "Сейчас сотрудник не подключён. Оставьте email или телефон, чтобы SAEL мог ответить в рабочее время.", name: "Ваше имя", emailField: "Email", phoneField: "Телефон", contactRequired: "Укажите email или телефон для ответа.", nameRequired: "Укажите ваше имя.", handoffConsent: "Согласен передать указанные контакты и историю обращения специалисту SAEL для ответа.", handoffSubmit: "Передать запрос", handoffSending: "Передаём…", cancel: "Отмена",
      waiting: "Запрос передан в очередь специалистов. Ответ появится здесь, когда сотрудник подключится.", active: "К диалогу подключился специалист SAEL.", staffAway: "Сейчас сотрудник не подключён. Диалог сохранён; можно оставить контакт для ответа специалиста.", callback: "Запрос сохранён. SAEL сможет ответить в рабочее время по указанным контактам.", closed: "Диалог завершён. Для нового вопроса начните новый диалог.", end: "Завершить диалог", endTitle: "Завершить этот диалог?", endDescription: "После завершения отправлять сообщения в этот диалог будет нельзя.", endConfirm: "Завершить", newChat: "Новый диалог", unavailable: "Помощник временно недоступен. Свяжитесь с лабораторией напрямую.", error: "Не удалось выполнить запрос. Попробуйте ещё раз или свяжитесь с лабораторией.", expired: "Сессия диалога истекла. Начните новый диалог и подтвердите согласие на обработку сообщений.", rateLimited: "Слишком много запросов. Попробуйте через некоторое время.", inProgress: "Предыдущий ответ ещё готовится. Подождите немного.", noQuestion: "Введите вопрос.", consentRequired: "Подтвердите согласие на обработку сообщений.", handoffConsentRequired: "Подтвердите согласие на передачу контактов специалисту.", note: "Метод, срок и итоговую стоимость подтвердит специалист SAEL.", loading: "Загружаем диалог…", notSent: "Сообщение не отправлено.", minimizeHint: "Свернуть чат. Переписку можно открыть снова в этом браузере."
    },
    kg: {
      launcher: "SAEL жардамчысы", close: "Чатты жыйноо", title: "SAEL жардамчысы", ai: "ЖИ жардамчысы", knowledge: "SAEL маалымдамасы", staff: "SAEL адиси", you: "Сиз", system: "Кайрылуунун абалы", sources: "Булактар", welcome: "Кызматты, бааларды жана үлгүлөргө талаптарды табууга жардам берем. Зарыл болсо, суроону SAEL адисине өткөрүүгө болот.",
      disclosureAi: "ЖИ жардамчысы жооп даярдоо үчүн билдирүүлөрүңүздү OpenAI кызматына жөнөтөт.", disclosureKnowledge: "Жардамчы жоопторду SAEL материалдарынан тандайт.", consent: "Суроомо жооп берүү үчүн билдирүүлөрүмдү иштетүүгө макулмун.", question: "Сурооңуз", placeholder: "Кызмат, метод, материал же үлгүлөргө талаптар…", send: "Жөнөтүү", sending: "Жөнөтүлүүдө…", thinking: "Жооп даярдалууда…", suggestLabel: "Эмнеден баштоо керек", suggestions: ["Керектүү анализди кантип тандайм?", "Бааларды кайдан көрүүгө болот?", "Үлгүлөрдү кантип даярдап, жөнөтөм?"],
      human: "Адиске кайрылуу", humanNeeded: "Бул суроо боюнча SAEL адиси менен кеңешүү пайдалуу.", online: "Адистер жеткиликтүү", offline: "Жооп алуу үчүн суроо калтырсаңыз болот", hours: "Адистердин иш убактысы", bishkek: "Бишкек", weekdays: ["Жк", "Дш", "Шш", "Шр", "Бш", "Жм", "Иш"], contacts: "Лабораториянын байланыштары", phone: "Чалуу", email: "Лабораторияга жазуу",
      handoffTitle: "Суроону адиске өткөрүү", handoffLive: "Кайрылуу адистердин кезегине берилет. Кызматкер кошулганда жооп ушул чатта көрүнөт.", handoffOffline: "Азыр кызматкер чатка кошулган эмес. SAEL иш убактысында жооп бере алышы үчүн email же телефон калтырыңыз.", name: "Атыңыз", emailField: "Email", phoneField: "Телефон", contactRequired: "Жооп үчүн email же телефон көрсөтүңүз.", nameRequired: "Атыңызды көрсөтүңүз.", handoffConsent: "Жооп алуу үчүн байланыштарымды жана кайрылуунун тарыхын SAEL адисине өткөрүүгө макулмун.", handoffSubmit: "Кайрылууну өткөрүү", handoffSending: "Өткөрүлүүдө…", cancel: "Жокко чыгаруу",
      waiting: "Кайрылуу адистердин кезегине берилди. Кызматкер кошулганда жооп ушул жерде көрүнөт.", active: "Диалогго SAEL адиси кошулду.", staffAway: "Азыр кызматкер чатка кошулган эмес. Диалог сакталды; жооп үчүн байланыш калтырууга болот.", callback: "Кайрылуу сакталды. SAEL көрсөтүлгөн байланыштар аркылуу иш убактысында жооп бере алат.", closed: "Диалог аяктады. Жаңы суроо үчүн жаңы диалог баштаңыз.", end: "Диалогду аяктоо", endTitle: "Бул диалогду аяктайсызбы?", endDescription: "Аяктагандан кийин бул диалогго билдирүү жөнөтүү мүмкүн болбойт.", endConfirm: "Аяктоо", newChat: "Жаңы диалог", unavailable: "Жардамчы убактылуу жеткиликсиз. Лаборатория менен түз байланышыңыз.", error: "Сурам аткарылган жок. Кайра аракет кылыңыз же лаборатория менен байланышыңыз.", expired: "Диалогдун сессиясы бүттү. Жаңы диалог баштап, билдирүүлөрдү иштетүүгө макулдугуңузду ырастаңыз.", rateLimited: "Сурамдар өтө көп. Бир аздан кийин кайра аракет кылыңыз.", inProgress: "Мурунку жооп даярдалып жатат. Бир аз күтүңүз.", noQuestion: "Суроо жазыңыз.", consentRequired: "Билдирүүлөрдү иштетүүгө макулдугуңузду ырастаңыз.", handoffConsentRequired: "Байланыштарды адиске өткөрүүгө макулдугуңузду ырастаңыз.", note: "Методду, мөөнөттү жана акыркы бааны SAEL адиси ырастайт.", loading: "Диалог жүктөлүүдө…", notSent: "Билдирүү жөнөтүлгөн жок.", minimizeHint: "Чатты жыйноо. Кат алышууну бул браузерден кайра ача аласыз."
    },
    en: {
      launcher: "SAEL assistant", close: "Minimize chat", title: "SAEL assistant", ai: "AI assistant", knowledge: "SAEL knowledge base", staff: "SAEL specialist", you: "You", system: "Conversation status", sources: "Sources", welcome: "I can help you find services, prices and sample requirements. You can also refer your question to a SAEL specialist.",
      disclosureAi: "The AI assistant sends messages to OpenAI to prepare replies.", disclosureKnowledge: "The assistant answers using SAEL materials.", consent: "I agree to the processing of my messages to answer my question.", question: "Your question", placeholder: "Service, method, material or sample requirements…", send: "Send", sending: "Sending…", thinking: "Preparing a reply…", suggestLabel: "Where to start", suggestions: ["How do I choose an analysis?", "Where can I find the prices?", "How do I prepare and send samples?"],
      human: "Contact a specialist", humanNeeded: "A SAEL specialist can help with this question.", online: "Specialists are available", offline: "You can leave a request for a reply", hours: "Specialist working hours", bishkek: "Bishkek", weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], contacts: "Laboratory contacts", phone: "Call the laboratory", email: "Email the laboratory",
      handoffTitle: "Refer your question to a specialist", handoffLive: "Your request will join the specialists’ queue. Their reply will appear here after a staff member joins.", handoffOffline: "No staff member is connected right now. Leave an email address or phone number so SAEL can reply during working hours.", name: "Your name", emailField: "Email", phoneField: "Phone", contactRequired: "Provide an email address or phone number for the reply.", nameRequired: "Enter your name.", handoffConsent: "I agree to share these contact details and the conversation history with a SAEL specialist for a reply.", handoffSubmit: "Send the request", handoffSending: "Sending…", cancel: "Cancel",
      waiting: "Your request is in the specialists’ queue. A reply will appear here when a staff member joins.", active: "A SAEL specialist has joined the conversation.", staffAway: "No staff member is connected right now. Your conversation is saved; you can leave contact details for a reply.", callback: "Your request has been saved. SAEL can reply during working hours using the contact details provided.", closed: "This conversation has ended. Start a new conversation for another question.", end: "End conversation", endTitle: "End this conversation?", endDescription: "You will no longer be able to send messages in this conversation.", endConfirm: "End conversation", newChat: "New conversation", unavailable: "The assistant is temporarily unavailable. Please contact the laboratory directly.", error: "The request could not be completed. Try again or contact the laboratory.", expired: "Your conversation session has expired. Start a new conversation and confirm your consent to message processing.", rateLimited: "Too many requests. Please try again in a moment.", inProgress: "The previous reply is still being prepared. Please wait a moment.", noQuestion: "Enter a question.", consentRequired: "Confirm your consent to message processing.", handoffConsentRequired: "Confirm your consent to share the contact details with a specialist.", note: "A SAEL specialist will confirm the method, turnaround and final price.", loading: "Loading conversation…", notSent: "The message was not sent.", minimizeHint: "Minimize the chat. You can reopen this conversation in this browser."
    }
  };
  const archiveNotice = {
    ru: "Для контроля качества SAEL сохраняет переписку и может отправлять её ответственным сотрудникам по электронной почте.",
    kg: "Тейлөөнүн сапатын текшерүү үчүн SAEL кат алышууну сактайт жана жооптуу кызматкерлерге электрондук почта аркылуу жөнөтүшү мүмкүн.",
    en: "SAEL saves this chat and may email it to designated staff for quality review."
  };
  const liveCopy = {
    ru: { quick: "Чат со специалистом", contactInvalid: "Проверьте имя, email и телефон.", availableCount: "Специалисты онлайн", off: "Офлайн", unknown: "Проверяем статус", initial: "Ваш вопрос специалисту", additional: "Дополнить вопрос", consentDirect: "Согласен на обработку моего вопроса и контактов сотрудниками SAEL для ответа.", chat: "Переписка с лабораторией" },
    kg: { quick: "Адис менен чат", contactInvalid: "Атыңызды, email жана телефонуңузду текшериңиз.", availableCount: "Онлайн адистер", off: "Офлайн", unknown: "Абалы текшерилүүдө", initial: "Адиске сурооңуз", additional: "Суроону толуктоо", consentDirect: "Жооп алуу үчүн суроомду жана байланыш маалыматтарымды SAEL кызматкерлеринин иштеп чыгуусуна макулмун.", chat: "Лаборатория менен кат алышуу" },
    en: { quick: "Chat with a specialist", contactInvalid: "Check your name, email and phone number.", availableCount: "Specialists online", off: "Offline", unknown: "Checking availability", initial: "Your question for the specialist", additional: "Add to your question", consentDirect: "I agree to SAEL staff processing my question and contact details to reply.", chat: "Chat with the laboratory" }
  };
  const state = {
    config: null, configRequest: null, lastConfig: 0, lastConfigAttempt: 0, open: false, panelRequest: 0, openingDirect: false,
    id: "", direct: false, restoreFailed: false, conversation: null, generation: 0, messageSignature: "",
    busy: false, creating: false, creation: null, restoring: false, poll: null, pollBusy: false,
    errorKey: "", errorText: "", consent: false, endOpen: false, ending: false,
    handoffOpen: false, handoffMode: "chat", handoffBusy: false, pendingHandoff: null, mailAccepted: false,
    pendingMessage: null, forgetting: false
  };
  const refs = {};
  let previousSession;
  let sessionRequest;
  const sessionCopy = {
    ru: { resumeChat: "Специалист увидит вашу переписку. При желании дополните вопрос.", addEmail: "Укажите адрес, на который специалист сможет ответить.", replyTo: "Адрес для ответа", emailRequestText: "Прошу ответить на моё обращение по электронной почте.", proposalDownload: "Скачать подписанное КП", retry: "Повторить", restoreError: "Не удалось загрузить переписку. Проверьте соединение и повторите попытку.", newThread: "Новая беседа", forgetTitle: "Начать новую беседу?", forgetDetails: "После подтверждения этот браузер потеряет доступ к прежней переписке.", emailOption: "Получить ответ по почте", liveOption: "Перейти в чат со специалистом" },
    kg: { resumeChat: "Адис кат алышууну көрө алат. Кааласаңыз, сурооңузду толуктаңыз.", addEmail: "Адистин жообун алуу үчүн электрондук почтаңызды көрсөтүңүз.", replyTo: "Жооп алуу үчүн дарек", emailRequestText: "Кайрылуума электрондук почта аркылуу жооп берүүңүздү өтүнөм.", proposalDownload: "Кол коюлган коммерциялык сунушту жүктөп алуу", retry: "Кайталап көрүү", restoreError: "Кат алышуу жүктөлгөн жок. Байланышты текшерип, кайталап көрүңүз.", newThread: "Жаңы маек", forgetTitle: "Жаңы маек баштайсызбы?", forgetDetails: "Ырастагандан кийин бул браузерден мурунку кат алышууну ачуу мүмкүн болбойт.", emailOption: "Жоопту электрондук почтадан алуу", liveOption: "Адис менен түз маекке өтүү" },
    en: { resumeChat: "The specialist will see your conversation. You can add a note if you wish.", addEmail: "Enter the email address where the specialist can reply.", replyTo: "Reply email address", emailRequestText: "Please reply to my enquiry by email.", proposalDownload: "Download signed quotation", retry: "Try again", restoreError: "Your conversation could not be loaded. Check your connection and try again.", newThread: "New conversation", forgetTitle: "Start a new conversation?", forgetDetails: "Once you confirm, this browser will lose access to the previous conversation.", emailOption: "Get a reply by email", liveOption: "Switch to live chat" }
  };
  const emailCopy = {
    ru: {
      off: "Оффлайн", mailTitle: "Написать в поддержку", mailIntro: "Оставьте сообщение и ваш email. Специалист SAEL сможет ответить вам по почте.", mailMessage: "Ваше сообщение", mailReply: "Email для ответа", mailRequired: "Укажите email для ответа.", mailSubmit: "Отправить сообщение", mailSaved: "Обращение сохранено в кабинете поддержки SAEL. Вы указали email для ответа.", mailAccepted: "Обращение сохранено. Почтовый сервер принял уведомление для службы поддержки SAEL.", mailFollowUp: "Написать ещё"
    },
    kg: {
      off: "Оффлайн", mailTitle: "Колдоо кызматына жазуу", mailIntro: "Билдирүүңүздү жана электрондук почта дарегиңизди калтырыңыз. SAEL адиси сизге электрондук почта аркылуу жооп бере алат.", mailMessage: "Билдирүүңүз", mailReply: "Жооп алуу үчүн электрондук почта", mailRequired: "Жооп алуу үчүн электрондук почта дарегиңизди көрсөтүңүз.", mailSubmit: "Билдирүүнү жөнөтүү", mailSaved: "Кайрылуу SAEL колдоо кызматында сакталды. Жооп алуу үчүн электрондук почта дарегиңиз көрсөтүлдү.", mailAccepted: "Кайрылуу сакталды. Почта сервери SAEL колдоо кызматына жөнөтүлгөн билдирүүнү кабыл алды.", mailFollowUp: "Дагы жазуу"
    },
    en: {
      off: "Offline", mailTitle: "Email the support team", mailIntro: "Leave your message and email address so a SAEL specialist can reply by email.", mailMessage: "Your message", mailReply: "Reply email address", mailRequired: "Enter an email address for the reply.", mailSubmit: "Send message", mailSaved: "Your message has been saved in the SAEL support inbox with your reply email address.", mailAccepted: "Your message has been saved. The mail server accepted the notification for the SAEL support team.", mailFollowUp: "Send another message"
    }
  };
  function lang() { const value = typeof document!=="undefined" ? document.documentElement?.lang : "ru"; return value === "ky" || value === "kg" ? "kg" : value === "en" ? "en" : "ru"; }
  function t(key) { return sessionCopy[lang()][key] || emailCopy[lang()][key] || liveCopy[lang()][key] || copy[lang()][key] || copy.ru[key] || key; }
  function localized(value, fallback) { return typeof value === "string" ? value : value && (value[lang()] || value.ru || value.en) || fallback || ""; }
  function node(tag, className, text) { const result = document.createElement(tag); if (className) result.className = className; if (text !== undefined) result.textContent = text; return result; }
  function button(className, action) { const result = node("button", className); result.type = "button"; result.addEventListener("click", action); return result; }
  function safeSource(value, sourceLocale) { try { const url = new URL(window.saelRoutes?.localLink(String(value || ""), sourceLocale, location.pathname) || String(value || ""), document.baseURI); return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : ""; } catch { return ""; } }
  function readPreviousSession() {
    try {
      const value = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
      if (value && typeof value.id === "string" && /^[0-9a-f-]{36}$/i.test(value.id) && typeof value.token === "string" && /^[A-Za-z0-9_-]{40,60}$/.test(value.token)) return value;
    } catch {}
    return null;
  }
  function discardPreviousSession() {
    previousSession = null;
    try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
  }
  function rememberPanel(open) {
    try {
      if (open) sessionStorage.setItem("sael-assistant-panel", state.direct ? "specialist" : "assistant");
      else sessionStorage.removeItem("sael-assistant-panel");
    } catch {}
  }
  function savedPanel() { try { return sessionStorage.getItem("sael-assistant-panel"); } catch { return null; } }
  function stopPolling() { if (state.poll) clearTimeout(state.poll); state.poll = null; }
  function clearConversation() {
    state.generation++;
    Object.assign(state, { id: "", conversation: null, consent: false, handoffOpen: false, endOpen: false, messageSignature: "", pendingHandoff: null, pendingMessage: null, mailAccepted: false });
    if (refs.input) {
      for (const field of [refs.input, refs.topic, refs.name, refs.email, refs.phone]) field.value = "";
      refs.handoffConsent.checked = false;
      refs.log.replaceChildren();
    }
    stopPolling();
  }
  function expire() { clearConversation(); state.errorKey = "expired"; state.errorText = ""; render(); }
  function missingConversation(error) {
    return (error.status === 404 && error.code === "not_found") || (error.status === 401 && error.code === "unauthorized");
  }
  function errorFor(error) { if (error.code === "contact_required") return "contactRequired"; if (error.code === "contact_invalid") return "contactInvalid"; if (error.status === 429) return "rateLimited"; if (error.code === "message_in_progress") return "inProgress"; if (error.code === "consent_required") return "consentRequired"; return "error"; }
  async function request(path, options) {
    const settings = { method: "GET", credentials: path === "/api/assistant/config" ? "omit" : "same-origin", cache: "no-store", ...options, headers: { Accept: "application/json", ...(path !== "/api/assistant/config" && { "X-Chat-Session": "1" }), ...(options?.headers || {}) } };
    if (settings.body && typeof settings.body !== "string") { settings.body = JSON.stringify(settings.body); settings.headers["Content-Type"] = "application/json"; }
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), path === "/api/assistant/config" ? 7000 : 45000);
    settings.signal = controller.signal;
    try {
      const response = await fetch(path, settings); let data = {};
      try { data = await response.json(); } catch {}
      if (!response.ok) { const error = new Error("assistant_request_failed"); error.status = response.status; error.code = data.error || data.code || ""; throw error; }
      return data;
    } finally { clearTimeout(timer); }
  }
  function acceptConversation(value) {
    const conversation = value?.conversation || value;
    if (!conversation || !Array.isArray(conversation.messages)) return;
    if (state.id && conversation.id && state.id !== conversation.id) return;
    const current = state.conversation;
    if (current && Date.parse(conversation.updatedAt) < Date.parse(current.updatedAt)) return;
    if (current && conversation.updatedAt === current.updatedAt && conversation.messages.length < current.messages.length) return;
    state.conversation = conversation; state.id = conversation.id || state.id;
  }
  function restoreSession() {
    if (sessionRequest) return sessionRequest;
    const generation = state.generation;
    sessionRequest = (async () => {
      let result = await request("/api/assistant/session");
      if (!Object.hasOwn(result, "conversation")) throw new Error("invalid_session_response");
      if (!result.conversation && previousSession) {
        const {id, token} = previousSession;
        try {
          result = await request("/api/assistant/conversations/" + encodeURIComponent(id) + "/resume",
            { method: "POST", headers: { "X-Chat-Token": token }, body: {} });
        } catch (error) {
          if (error.code === "conversation_exists") result = await request("/api/assistant/session");
          else if (!missingConversation(error)) throw error;
        }
      }
      if (generation !== state.generation) return;
      if (result.conversation && (!result.conversation.id || !Array.isArray(result.conversation.messages))) throw new Error("invalid_session_response");
      if (state.id && result.conversation?.id !== state.id) clearConversation();
      if (result.conversation) acceptConversation(result);
      discardPreviousSession();
    })().finally(() => { sessionRequest = null; });
    return sessionRequest;
  }
  function refreshConfig() {
    if (!state.configRequest) {
      state.lastConfigAttempt = Date.now();
      state.configRequest = request("/api/assistant/config").then(result => {
        state.config = result.settings ? { ...result.settings, ...result } : result;
        state.lastConfig = Date.now();
      }).catch(error => {
        state.lastConfig = 0;
        if (state.config) render();
        throw error;
      }).finally(() => { state.configRequest = null; });
    }
    return state.configRequest;
  }
  function presenceKnown() { return state.lastConfig > 0 && Date.now() - state.lastConfig < 2 * PRESENCE_REFRESH_MS; }
  function staffAvailable() { return presenceKnown() && !!state.config?.staffOnline; }
  function needsEmailForm() {
    const thread = state.conversation;
    return !staffAvailable() || (thread?.status === "waiting" && thread.callbackSuggested) ||
      (thread?.status === "active" && thread.staffConnected === false);
  }
  async function refreshConversation() {
    if (!state.id) return;
    const generation = state.generation, id = state.id;
    try { const result = await request("/api/assistant/conversations/" + encodeURIComponent(id)); if (generation === state.generation && id === state.id) acceptConversation(result); }
    catch (error) { if (missingConversation(error) && generation === state.generation) expire(); else throw error; }
  }
  function schedulePoll() {
    stopPolling();
    if (document.hidden) return;
    const liveConversation = state.open && state.id && state.conversation?.status !== "closed";
    if (!liveConversation && !state.config?.specialistEnabled && !(state.open && state.restoreFailed)) return;
    state.poll = setTimeout(async function () {
      state.poll = null;
      if (state.busy || state.handoffBusy || state.ending || state.pollBusy || document.hidden) { schedulePoll(); return; }
      if (state.open && state.restoreFailed) { await openPanel(state.direct); return; }
      state.pollBusy = true;
      try { if (Date.now() - state.lastConfig >= PRESENCE_REFRESH_MS) await refreshConfig(); if (liveConversation) await refreshConversation(); render(); }
      catch { /* Keep the conversation and draft available during a temporary polling failure. */ }
      finally { state.pollBusy = false; schedulePoll(); }
    }, liveConversation ? 5000 : PRESENCE_REFRESH_MS);
  }
  function statusText() {
    const status = state.conversation?.status;
    if (["active", "waiting"].includes(status) && (state.conversation?.callbackSuggested || status === "active" && state.conversation.staffConnected === false)) return t("staffAway");
    if (status === "callback" && state.conversation.contact?.email) return t(state.mailAccepted ? "mailAccepted" : "mailSaved");
    if (["waiting", "active", "callback", "closed"].includes(status)) return t(status);
    if (state.restoring) return t("loading");
    if (state.openingDirect) return t("unknown");
    if (state.busy) return t("thinking");
    if (state.config?.enabled === false && !state.config?.specialistEnabled && !state.handoffOpen) return t("unavailable");
    if (state.conversation?.needsHuman || state.conversation?.messages.some(message => message.needsHuman)) return t("humanNeeded");
    return "";
  }
  function hoursText() {
    const hours = state.config?.hours || {}, days = Array.isArray(hours.weekdays) ? hours.weekdays.filter(day => Number.isInteger(day) && day >= 0 && day <= 6) : [1, 2, 3, 4, 5];
    const names = t("weekdays"); const consecutive = days.length > 1 && days.every((day, index) => index === 0 || day === days[index - 1] + 1);
    const dayText = consecutive ? names[days[0]] + "–" + names[days.at(-1)] : days.map(day => names[day]).join(", ");
    return dayText + " · " + String(hours.start || "08:00") + "–" + String(hours.end || "17:00") + ", " + (hours.timezone === "Asia/Bishkek" || !hours.timezone ? t("bishkek") : hours.timezone);
  }
  function renderContacts() {
    refs.contacts.replaceChildren();
    const settings = state.config || {}, phone = String(settings.phone ?? ""), email = String(settings.email ?? "");
    const links = node("div", "sael-assistant-contact-links");
    const number = phone.replace(/[^+0-9]/g, "");
    if (/^\+?[0-9]{5,20}$/.test(number)) { const link = node("a", "", phone); link.href = "tel:" + number; link.setAttribute("aria-label", t("phone") + ": " + phone); links.append(link); }
    if (/^[^\s@?\r\n]+@[^\s@?\r\n]+\.[^\s@?\r\n]+$/.test(email)) { const link = node("a", "", email); link.href = "mailto:" + email; link.setAttribute("aria-label", t("email") + ": " + email); links.append(link); }
    refs.contacts.hidden = !links.childElementCount;
    if (links.childElementCount) refs.contacts.append(node("p", "sael-assistant-contacts-title", t("contacts")), links);
  }
  function renderMessages() {
    const messages = state.conversation?.messages || [], signature = lang() + ":" + JSON.stringify(messages);
    if (state.messageSignature === signature) return;
    state.messageSignature = signature;
    const nearBottom = refs.scroll.scrollHeight - refs.scroll.scrollTop - refs.scroll.clientHeight < 140;
    refs.log.replaceChildren();
    for (const message of messages) {
      const actor = message.actor || message.role || "assistant";
      const row = node("article", "sael-assistant-message sael-assistant-message-" + (["user", "assistant", "staff", "system"].includes(actor) ? actor : "assistant"));
      const mode = message.mode || state.conversation?.mode;
      const staffCaption = message.staffName && message.staffName !== "Специалист SAEL" ? message.staffName + " · " + t("staff") : t("staff");
      const caption = actor === "user" ? t("you") : actor === "staff" ? staffCaption : actor === "system" ? t("system") : mode === "knowledge" ? t("knowledge") : mode === "ai" ? t("ai") : t("launcher");
      const header = node("div", "sael-assistant-message-meta"); header.append(node("b", "", caption));
      const date = new Date(message.createdAt);
      if (!Number.isNaN(date.getTime())) { const stamp = node("time"); stamp.dateTime = date.toISOString(); try { stamp.textContent = new Intl.DateTimeFormat(lang() === "kg" ? "ky-KG" : lang(), { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bishkek" }).format(date); } catch { stamp.textContent = ""; } header.append(stamp); }
      const sourceLocale = ["kg", "en", "ru"].includes(message.locale) ? message.locale : lang();
      const body = node("div", "sael-assistant-message-text", String(message.text || "")); body.lang = sourceLocale === "kg" ? "ky" : sourceLocale; row.append(header, body);
      if (actor === "staff" && message.proposal && typeof message.proposal.reference === "string" &&
          /^SAEL-(?:[A-F0-9]{24}|\d{8}-\d{5})$/.test(message.proposal.reference) && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(message.proposal.version)) {
        const link = node("a", "sael-assistant-proposal", t("proposalDownload") + " · " + message.proposal.reference + " (PDF)");
        link.href = new URL("/api/assistant/conversations/" + encodeURIComponent(state.id) + "/quotes/" + encodeURIComponent(message.proposal.reference) + "/proposal/" + encodeURIComponent(message.proposal.version), location.origin).href;
        link.download = "";
        row.append(link);
      }
      if (Array.isArray(message.sources) && message.sources.length) {
        const sources = node("div", "sael-assistant-sources"); sources.append(node("span", "", t("sources")));
        for (const source of message.sources) { const href = safeSource(source.url, sourceLocale); if (!href) continue; const link = node("a", "", localized(source.title, href)); link.href = href; link.hreflang = sourceLocale === "kg" ? "ky" : sourceLocale; link.target = "_blank"; link.rel = "noopener noreferrer"; sources.append(link); }
        if (sources.childNodes.length > 1) row.append(sources);
      }
      refs.log.append(row);
    }
    if (nearBottom || state.busy) refs.scroll.scrollTop = refs.scroll.scrollHeight;
  }
  function renderPortrait() {
    const source = state.config?.avatar || DEFAULT_PORTRAIT;
    if (refs.professor.dataset.portrait === source) return;
    refs.professor.dataset.portrait = source;
    refs.professor.hidden = false;
    refs.professor.src = source;
  }
  function render() {
    if (!refs.root || typeof document==="undefined" || !document.documentElement) return;
    renderPortrait();
    const closed = state.conversation?.status === "closed", hasConversation = !!state.conversation;
    const sessionBlocked = state.restoring || state.restoreFailed;
    const savedContact = state.conversation?.contact;
    const specialistEnabled = !!state.config?.specialistEnabled;
    const staffThread = hasConversation && !["ai", "closed"].includes(state.conversation.status);
    const manual = state.openingDirect || state.handoffOpen || staffThread || !state.config?.enabled;
    const known = presenceKnown(), online = staffAvailable();
    const count = online ? (state.config.onlineCount || 1) : 0;
    const availability = !known ? t("unknown") : online ? "ONLINE" : t("off");
    if (state.handoffOpen && state.pendingHandoff?.mode !== "chat" && presenceKnown() && needsEmailForm()) state.handoffMode = "email";
    const emailForm = state.handoffMode === "email";
    refs.quickStaff.hidden = state.open || !specialistEnabled;
    refs.quickLabel.textContent = t("quick");
    refs.quickStaff.setAttribute("aria-label", t("quick") + " · " + availability);
    refs.quickStaff.setAttribute("aria-expanded", String(state.open));
    refs.quickStaff.title = availability;
    refs.quickStaff.classList.toggle("is-online", online);
    refs.quickStatus.textContent = availability;
    refs.quickStatus.hidden = refs.quickStaff.hidden;
    for (const entry of document.querySelectorAll("[data-specialist-chat]")) {
      entry.hidden = !specialistEnabled;
      entry.classList.toggle("is-online", online);
      entry.title = availability;
      entry.setAttribute("aria-expanded", String(state.open));
      entry.textContent = t("human") + " · " + availability;
    }
    refs.root.lang = lang() === "kg" ? "ky" : lang();
    refs.launcherLabel.textContent = t("launcher"); refs.launcher.setAttribute("aria-label", t("launcher")); refs.launcher.setAttribute("aria-expanded", String(state.open));
    refs.panel.hidden = !state.open; refs.launcher.hidden = state.open || !state.config?.enabled;
    refs.title.textContent = manual ? t("chat") : localized(state.config?.title, t("title")); refs.close.setAttribute("aria-label", t("close")); refs.close.title = t("minimizeHint");
    refs.mode.textContent = state.conversation?.status === "active" && state.conversation.staffConnected !== false ? t("staff") : manual ? t("quick") : state.config?.aiConfigured ? t("ai") : t("knowledge");
    refs.availability.textContent = online ? t("availableCount") + ": " + count : availability;
    refs.availability.classList.toggle("is-online", online);
    refs.hoursLabel.textContent = t("hours"); refs.hours.textContent = hoursText();
    refs.welcome.textContent = localized(state.config?.welcome, t("welcome")); refs.welcome.hidden = hasConversation || manual;
    refs.disclosure.textContent = (state.config?.aiConfigured ? t("disclosureAi") : t("disclosureKnowledge")) + " " + archiveNotice[lang()];
    refs.disclosure.hidden = hasConversation || manual;
    refs.consentRow.hidden = hasConversation || manual || sessionBlocked; refs.consentLabel.textContent = t("consent"); refs.consent.checked = state.consent;
    const needsConsent = !hasConversation && !state.consent && state.errorKey === "consentRequired";
    refs.consentRow.classList.toggle("is-required", needsConsent);
    const consentHint = needsConsent ? t("consentRequired") : "";
    if (refs.consentHint.textContent !== consentHint) refs.consentHint.textContent = consentHint;
    if (needsConsent) {
      refs.consent.setAttribute("aria-invalid", "true");
      refs.consent.setAttribute("aria-describedby", refs.consentHint.id);
    } else {
      refs.consent.removeAttribute("aria-invalid");
      refs.consent.removeAttribute("aria-describedby");
    }
    refs.suggestions.hidden = hasConversation || manual || sessionBlocked; refs.suggestions.setAttribute("aria-label", t("suggestLabel"));
    if (refs.suggestions.dataset.locale !== lang()) { refs.suggestions.dataset.locale = lang(); refs.suggestions.replaceChildren(); for (const question of t("suggestions")) { const suggestion = button("sael-assistant-suggestion", function () { refs.input.value = question; inputChanged(); refs.input.focus(); }); suggestion.textContent = question; refs.suggestions.append(suggestion); } }
    const status = statusText(); refs.status.textContent = status; refs.status.hidden = !status;
    refs.error.textContent = state.restoreFailed ? t("restoreError") : needsConsent ? "" : state.errorText || (state.errorKey ? t(state.errorKey) : "");
    refs.retry.hidden = !state.restoreFailed;
    refs.retry.textContent = t("retry");
    refs.error.hidden = !refs.error.textContent;
    refs.label.textContent = t("question"); refs.input.placeholder = t("placeholder"); refs.send.textContent = state.busy ? t("sending") : t("send");
    refs.compose.hidden = sessionBlocked || state.openingDirect || state.handoffOpen || closed || (!hasConversation && !state.config?.enabled);
    refs.input.disabled = closed || sessionBlocked || state.creating || (staffThread ? !specialistEnabled : !state.config?.enabled);
    refs.send.disabled = state.busy || refs.input.disabled || !refs.input.value.trim();
    refs.compose.setAttribute("aria-busy", String(state.busy)); refs.counter.textContent = refs.input.value.length + " / " + MAX_TEXT; refs.note.textContent = t("note");
    const callback = state.conversation?.status === "callback";
    const away = ["waiting", "active"].includes(state.conversation?.status) && state.conversation.callbackSuggested;
    refs.human.textContent = t(callback && online ? "liveOption" : (callback || away) ? "emailOption" : "human");
    refs.human.hidden = sessionBlocked || state.openingDirect || state.handoffOpen || !specialistEnabled || closed ||
      (staffThread && !away && !(callback && (online || !savedContact?.email)));
    refs.human.disabled = state.busy || state.creating || state.handoffBusy;
    refs.human.title = availability;
    refs.human.setAttribute("aria-label", refs.human.textContent + " · " + availability);
    refs.human.classList.toggle("is-online", online);
    refs.end.textContent = t("end"); refs.end.hidden = !hasConversation || closed || sessionBlocked; refs.end.disabled = state.busy || state.handoffBusy || state.ending;
    refs.newChat.textContent = t("newThread"); refs.newChat.hidden = !hasConversation || sessionBlocked;
    refs.newChat.disabled = state.busy || state.creating || state.handoffBusy || state.ending;
    refs.handoff.hidden = !state.handoffOpen;
    refs.handoffTitle.textContent = t(emailForm ? "mailTitle" : "handoffTitle");
    if (savedContact) refs.handoffIntro.textContent = !emailForm ? t("resumeChat") : savedContact.email ? t("replyTo") + " · " + savedContact.email : t("addEmail");
    else refs.handoffIntro.textContent = t(emailForm ? "mailIntro" : "handoffLive");
    refs.nameLabel.textContent = t("name") + " *";
    refs.nameLabel.parentElement.hidden = !!savedContact?.name;
    refs.emailLabel.parentElement.hidden = !!savedContact?.email || (!!savedContact && !emailForm);
    refs.handoffConsent.parentElement.hidden = !!savedContact?.consentAt;
    refs.emailLabel.textContent = emailForm ? t("mailReply") + " *" : t("emailField");
    refs.email.required = emailForm;
    refs.phoneLabel.parentElement.hidden = emailForm || !!savedContact;
    refs.phone.disabled = emailForm;
    refs.phoneLabel.textContent = t("phoneField");
    refs.handoffConsentLabel.textContent = hasConversation ? t("handoffConsent") : t("consentDirect") + " " + archiveNotice[lang()];
    refs.topic.required = !hasConversation || (emailForm && !savedContact);
    refs.topicLabel.textContent = t(hasConversation && savedContact ? "additional" : emailForm ? "mailMessage" : hasConversation ? "additional" : "initial") + (refs.topic.required ? " *" : "");
    refs.handoffSend.textContent = t(state.handoffBusy ? "handoffSending" : emailForm ? "mailSubmit" : "handoffSubmit");
    refs.handoffSend.disabled = state.handoffBusy || state.busy; refs.handoffCancel.textContent = t("cancel");
    refs.endConfirm.hidden = !state.endOpen; refs.endTitle.textContent = t(state.forgetting ? "forgetTitle" : "endTitle"); refs.endDescription.textContent = t(state.forgetting ? "forgetDetails" : "endDescription"); refs.endAccept.textContent = t(state.forgetting ? "newThread" : "endConfirm"); refs.endAccept.disabled = state.ending; refs.endCancel.textContent = t("cancel");
    renderContacts(); renderMessages();
  }
  function inputChanged() {
    if (state.errorKey !== "consentRequired") state.errorKey = "";
    state.errorText = "";
    render();
  }
  function promptForConsent() {
    state.errorKey = "consentRequired";
    state.errorText = "";
    render();
    refs.consent.focus();
  }
  async function ensureConversation() {
    if (state.id) return true;
    if (state.creation) return state.creation;
    if (!state.consent) { promptForConsent(); return false; }
    const generation = state.generation; state.creating = true; render();
    state.creation = (async function () {
      try {
        const result = await request("/api/assistant/conversations", { method: "POST", body: { locale: lang(), consent: true } });
        if (generation !== state.generation) return false;
        if (!(result.id || result.conversation?.id)) throw new Error("invalid_conversation_response");
        acceptConversation(result); return true;
      } finally { state.creating = false; state.creation = null; render(); }
    })();
    return state.creation;
  }
  async function sendMessage() {
    if (state.busy || refs.input.disabled) return;
    const text = refs.input.value.trim();
    if (!text) { state.errorKey = "noQuestion"; render(); refs.input.focus(); return; }
    if (!state.conversation && !state.consent) { promptForConsent(); return; }
    state.busy = true; state.errorKey = ""; state.errorText = ""; stopPolling(); render();
    try {
      if (!await ensureConversation()) return;
      const id = state.id, generation = state.generation;
      if (!state.pendingMessage || state.pendingMessage.id !== id || state.pendingMessage.text !== text) {
        state.pendingMessage = { id, text, key: randomRequestId() };
      }
      const result = await request("/api/assistant/conversations/" + encodeURIComponent(id) + "/messages", { method: "POST", body: { text, clientMessageId: state.pendingMessage.key } });
      if (generation !== state.generation || id !== state.id) return;
      acceptConversation(result); state.pendingMessage = null; if (refs.input.value.trim() === text) refs.input.value = "";
    } catch (error) {
      if (missingConversation(error) && state.id) expire();
      else if (error.code === "conversation_exists") await openPanel(state.direct);
      else { state.errorKey = errorFor(error); state.errorText = ""; if (error.code === "conversation_closed") { await refreshConversation().catch(function () {}); state.errorKey = "closed"; } }
    } finally { state.busy = false; render(); schedulePoll(); if (state.open && !refs.input.disabled) refs.input.focus(); }
  }
  function randomRequestId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  async function requestHandoff() {
    if (state.openingDirect || state.restoring || state.busy || state.handoffBusy) return;
    const opening = state.panelRequest;
    state.openingDirect = true; render();
    try {
      await refreshConfig().catch(() => {});
      if (state.id) await refreshConversation();
      if (!state.open || opening !== state.panelRequest) return;
      const thread = state.conversation;
      if (thread?.status === "closed" || (["active", "waiting"].includes(thread?.status) && !thread.callbackSuggested)) return;
      openHandoff(thread?.status === "callback" && staffAvailable() ? "chat" : undefined);
    } catch { if (state.open && opening === state.panelRequest) state.errorKey = "error"; }
    finally { if (opening === state.panelRequest) { state.openingDirect = false; render(); } }
  }
  function openHandoff(mode) {
    if (state.busy || state.handoffBusy) return;
    if (!state.config?.specialistEnabled || state.restoring || state.restoreFailed) return;
    state.errorKey = ""; state.errorText = "";
    const emailDraft = state.handoffMode === "email" && refs.topic.value.trim();
    state.handoffMode = mode || state.pendingHandoff?.mode || (emailDraft || needsEmailForm() ? "email" : "chat");
    const contact = state.conversation?.contact;
    if (contact?.name) refs.name.value = contact.name;
    if (contact?.email) refs.email.value = contact.email;
    if (contact?.phone) refs.phone.value = contact.phone;
    state.handoffOpen = true; state.endOpen = false;
    if (!refs.topic.value.trim()) refs.topic.value = refs.input.value;
    if (state.handoffMode === "email" && !refs.topic.value.trim() && state.conversation?.status === "ai") {
      refs.topic.value = state.conversation.messages.findLast(message => message.actor === "user")?.text || "";
    }
    refs.handoffConsent.checked = !!contact?.consentAt || refs.handoffConsent.checked;
    render();
    (contact?.name ? state.handoffMode === "email" && !contact.email ? refs.email : refs.topic : refs.name).focus();
  }
  async function handoff(event) {
    event.preventDefault(); if (state.handoffBusy || state.busy) return;
    const emailForm = state.handoffMode === "email";
    const contact = { name: refs.name.value.trim(), email: refs.email.value.trim(), phone: refs.phone.value.trim(), consent: refs.handoffConsent.checked };
    if (refs.topic.required && !refs.topic.value.trim()) { state.errorKey = "noQuestion"; render(); refs.topic.focus(); return; }
    if (!contact.name) { state.errorKey = "nameRequired"; render(); refs.name.focus(); return; }
    if (emailForm && !contact.email) { state.errorKey = "mailRequired"; render(); refs.email.focus(); return; }
    if (!contact.consent) { state.errorKey = "handoffConsentRequired"; render(); refs.handoffConsent.focus(); return; }
    if (!refs.handoffForm.reportValidity()) return;
    state.handoffBusy = true; state.errorKey = ""; stopPolling(); render();
    try {
      const id = state.id, generation = state.generation;
      const body = { name: contact.name, consent: true, contactMode: state.handoffMode }; if (contact.email) body.email = contact.email; if (contact.phone) body.phone = contact.phone;
      const topic = refs.topic.value.trim();
      if (topic) body.text = topic;
      else if (emailForm && state.conversation?.contact) body.text = t("emailRequestText");
      if (!id) { body.intent = "specialist"; body.locale = lang(); }
      if (emailForm || !id) {
        const signature = id + JSON.stringify(body);
        if (state.pendingHandoff?.signature !== signature) {
          state.pendingHandoff = { signature, mode: state.handoffMode, id: randomRequestId() };
        }
        body.clientRequestId = state.pendingHandoff.id;
      }
      const result = await request(id ? "/api/assistant/conversations/" + encodeURIComponent(id) + "/handoff" : "/api/assistant/conversations", { method: "POST", body });
      if (generation !== state.generation || id !== state.id) return;
      if (!id) state.consent = true;
      acceptConversation(result); state.handoffOpen = false; refs.handoffConsent.checked = false;
      state.pendingHandoff = null; state.mailAccepted = result.notificationSent === true;
      if (refs.input.value.trim() === topic) refs.input.value = "";
      refs.topic.value = "";
    } catch (error) {
      if (error.code === "conversation_exists") { state.handoffOpen = false; await openPanel(true); }
      else if (missingConversation(error)) expire();
      else state.errorKey = errorFor(error);
      if (error.code === "contact_required") { state.pendingHandoff = null; state.handoffMode = "email"; state.errorKey = "mailRequired"; await refreshConfig().catch(() => {}); refs.email.focus(); }
    } finally {
      state.handoffBusy = false; render(); schedulePoll();
      if (!state.handoffOpen && state.open) (refs.compose.hidden ? refs.status : refs.input).focus();
    }
  }
  async function endConversation() {
    if (!state.id || state.ending) return;
    state.ending = true; state.errorKey = ""; stopPolling(); render();
    try { const result = await request("/api/assistant/conversations/" + encodeURIComponent(state.id) + "/close", { method: "POST", body: {} }); acceptConversation(result); state.endOpen = false; state.handoffOpen = false; }
    catch (error) { if (missingConversation(error)) expire(); else state.errorKey = errorFor(error); }
    finally { state.ending = false; render(); schedulePoll(); }
  }
  async function forgetConversation() {
    if (!state.id || state.ending) return;
    state.ending = true; render();
    try {
      await request("/api/assistant/session/forget", { method: "POST", body: { id: state.id } });
      clearConversation(); discardPreviousSession(); state.errorKey = "";
      if (state.direct || !state.config?.enabled) openHandoff();
      else { render(); refs.consent.focus(); }
    } catch (error) {
      state.endOpen = false;
      if (error.code === "conversation_exists") await openPanel(state.direct);
      else state.errorKey = errorFor(error);
    } finally { state.ending = false; render(); schedulePoll(); }
  }
  async function openPanel(direct = false) {
    const wantsStaff = direct === true || !state.config?.enabled;
    const opening = ++state.panelRequest;
    state.direct = wantsStaff;
    state.openingDirect = wantsStaff;
    state.open = true; state.handoffOpen = false; state.endOpen = false;
    state.errorKey = ""; state.restoreFailed = false; state.restoring = true;
    rememberPanel(true); render();
    const configRefresh = (wantsStaff || Date.now() - state.lastConfig >= INTERACTION_REFRESH_MS) ? refreshConfig().catch(() => {}) : Promise.resolve();
    try { await restoreSession(); }
    catch { if (state.panelRequest === opening) state.restoreFailed = true; }
    await configRefresh;
    if (!state.open || state.panelRequest !== opening) return;
    state.restoring = false; state.openingDirect = false; render();
    if (state.restoreFailed) refs.retry.focus();
    else if (wantsStaff && (!state.conversation || state.conversation.status === "ai")) openHandoff();
    else if (state.conversation) (refs.compose.hidden ? refs.status : refs.input).focus();
    else refs.consent.focus();
    schedulePoll();
  }
  function closePanel() {
    state.panelRequest++; state.open = false; state.openingDirect = false; state.restoring = false; state.restoreFailed = false;
    state.handoffOpen = false; state.endOpen = false; rememberPanel(false); render(); schedulePoll();
    (state.opener?.isConnected && !state.opener.hidden ? state.opener : refs.quickStaff.hidden ? refs.launcher : refs.quickStaff).focus();
  }
  function showConfirmation(forget) {
    state.forgetting = forget; state.endOpen = true; state.handoffOpen = false; render(); refs.endAccept.focus();
  }
  function build() {
    refs.root = node("div", "sael-assistant"); refs.root.id = "sael-assistant";
    refs.launcher = button("sael-assistant-launcher", function () { state.opener = refs.launcher; openPanel(); }); refs.launcher.setAttribute("aria-controls", "sael-assistant-panel"); refs.launcher.setAttribute("aria-haspopup", "dialog");
    const professor = refs.professor = node("img", "sael-assistant-professor");
    professor.alt = "";
    professor.width = 224;
    professor.height = 224;
    professor.decoding = "async";
    professor.fetchPriority = "low";
    professor.draggable = false;
    professor.addEventListener("error", () => {
      if (professor.getAttribute("src") !== DEFAULT_PORTRAIT) professor.src = DEFAULT_PORTRAIT;
      else professor.hidden = true;
    });
    refs.launcherLabel = node("span", "sael-assistant-launcher-label");
    refs.launcher.append(professor, refs.launcherLabel);
    refs.quickStaff = button("sael-assistant-quick", () => { state.opener = refs.quickStaff; openPanel(true); });
    refs.quickStaff.setAttribute("aria-haspopup", "dialog"); refs.quickStaff.setAttribute("aria-controls", "sael-assistant-panel");
    refs.quickLabel = node("span");
    refs.quickStatus = node("span", "sael-assistant-quick-status");
    refs.quickStaff.append(refs.quickLabel, refs.quickStatus);
    refs.quickStatus.setAttribute("aria-hidden", "true");
    refs.panel = node("section", "sael-assistant-panel"); refs.panel.id = "sael-assistant-panel"; refs.panel.setAttribute("role", "dialog"); refs.panel.setAttribute("aria-modal", "false"); refs.panel.setAttribute("aria-labelledby", "sael-assistant-title"); refs.panel.hidden = true;
    const header = node("header", "sael-assistant-header"), brand = node("div", "sael-assistant-brand");
    const logo = node("img", "sael-assistant-logo"); logo.src = "/assets/sael-logo-mark.svg"; logo.alt = ""; logo.width = 40; logo.height = 40;
    const heading = node("div"); refs.title = node("h2"); refs.title.id = "sael-assistant-title"; refs.mode = node("p", "sael-assistant-mode"); heading.append(refs.title, refs.mode); brand.append(logo, heading);
    refs.close = button("sael-assistant-close", closePanel); refs.close.textContent = "×"; header.append(brand, refs.close);
    refs.scroll = node("div", "sael-assistant-scroll");
    const meta = node("div", "sael-assistant-meta"); refs.availability = node("p", "sael-assistant-availability"); refs.hoursLabel = node("span", "sael-assistant-hours-label"); refs.hours = node("span"); const hours = node("p", "sael-assistant-hours"); hours.append(refs.hoursLabel, refs.hours); meta.append(refs.availability, hours);
    const intro = node("div", "sael-assistant-intro"); refs.welcome = node("p", "sael-assistant-welcome"); refs.disclosure = node("p", "sael-assistant-disclosure"); intro.append(refs.welcome, refs.disclosure);
    refs.suggestions = node("div", "sael-assistant-suggestions");
    refs.log = node("div", "sael-assistant-log"); refs.log.setAttribute("role", "log"); refs.log.setAttribute("aria-live", "polite"); refs.log.setAttribute("aria-relevant", "additions text"); refs.log.setAttribute("aria-label", "SAEL chat");
    refs.status = node("p", "sael-assistant-status"); refs.status.setAttribute("role", "status"); refs.status.tabIndex = -1;
    refs.error = node("p", "sael-assistant-error"); refs.error.setAttribute("role", "alert");
    refs.retry = button("sael-assistant-secondary", () => openPanel(state.direct));
    refs.handoff = node("section", "sael-assistant-handoff"); refs.handoff.hidden = true; refs.handoffTitle = node("h3"); refs.handoffTitle.id = "sael-assistant-handoff-title"; refs.handoff.setAttribute("aria-labelledby", refs.handoffTitle.id); refs.handoffIntro = node("p");
    refs.handoffForm = node("form", "sael-assistant-handoff-form"); refs.handoffForm.addEventListener("submit", handoff);
    function field(key, type, autocomplete, required) { const label = node("label", "sael-assistant-field"), title = node("span"), input = node("input"); input.type = type; input.name = key; input.autocomplete = autocomplete; input.maxLength = key === "name" ? 120 : key === "email" ? 254 : 60; input.required = !!required; label.append(title, input); refs[key] = input; refs[key + "Label"] = title; refs.handoffForm.append(label); }
    field("name", "text", "name", true); field("email", "email", "email", false); field("phone", "tel", "tel", false);
    const topicField = node("label", "sael-assistant-field");
    refs.topicLabel = node("span"); refs.topic = node("textarea"); refs.topic.name = "topic"; refs.topic.rows = 2; refs.topic.maxLength = MAX_TEXT;
    topicField.append(refs.topicLabel, refs.topic); refs.handoffForm.append(topicField);
    const handoffConsentRow = node("label", "sael-assistant-check"); refs.handoffConsent = node("input"); refs.handoffConsent.type = "checkbox"; refs.handoffConsent.required = true; refs.handoffConsentLabel = node("span"); handoffConsentRow.append(refs.handoffConsent, refs.handoffConsentLabel);
    const handoffButtons = node("div", "sael-assistant-form-actions"); refs.handoffSend = node("button", "sael-assistant-primary"); refs.handoffSend.type = "submit"; refs.handoffCancel = button("sael-assistant-secondary", function () { if (!state.config?.enabled && !state.conversation) { closePanel(); return; } state.handoffOpen = false; render(); refs.human.focus(); }); handoffButtons.append(refs.handoffSend, refs.handoffCancel); refs.handoffForm.append(handoffConsentRow, handoffButtons); refs.handoff.append(refs.handoffTitle, refs.handoffIntro, refs.handoffForm);
    refs.endConfirm = node("section", "sael-assistant-end-confirm"); refs.endConfirm.hidden = true; refs.endTitle = node("h3"); refs.endDescription = node("p"); const endButtons = node("div", "sael-assistant-form-actions"); refs.endAccept = button("sael-assistant-primary", () => state.forgetting ? forgetConversation() : endConversation()); refs.endCancel = button("sael-assistant-secondary", function () { state.endOpen = false; render(); (state.forgetting ? refs.newChat : refs.end).focus(); }); endButtons.append(refs.endAccept, refs.endCancel); refs.endConfirm.append(refs.endTitle, refs.endDescription, endButtons);
    refs.contacts = node("div", "sael-assistant-contacts"); refs.scroll.append(meta, intro, refs.suggestions, refs.log, refs.status, refs.error, refs.retry, refs.handoff, refs.endConfirm, refs.contacts);
    const bottom = node("div", "sael-assistant-bottom");
    refs.consentRow = node("label", "sael-assistant-check sael-assistant-message-consent");
    refs.consent = node("input"); refs.consent.type = "checkbox";
    refs.consent.addEventListener("change", function () { state.consent = refs.consent.checked; state.errorKey = ""; render(); });
    refs.consentLabel = node("span"); refs.consentRow.append(refs.consent, refs.consentLabel);
    refs.consentHint = node("p", "sael-assistant-consent-hint");
    refs.consentHint.id = "sael-assistant-consent-hint";
    refs.consentHint.setAttribute("role", "alert");
    refs.compose = node("form", "sael-assistant-compose"); refs.compose.addEventListener("submit", function (event) { event.preventDefault(); sendMessage(); }); refs.label = node("label", "sael-assistant-input-label"); refs.label.htmlFor = "sael-assistant-input";
    refs.input = node("textarea"); refs.input.id = "sael-assistant-input"; refs.input.name = "message"; refs.input.rows = 2; refs.input.maxLength = MAX_TEXT; refs.input.addEventListener("input", inputChanged); refs.input.addEventListener("keydown", function (event) { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); sendMessage(); } });
    const composeActions = node("div", "sael-assistant-compose-actions"); refs.counter = node("span", "sael-assistant-counter"); refs.counter.id = "sael-assistant-counter"; refs.input.setAttribute("aria-describedby", refs.counter.id); refs.send = node("button", "sael-assistant-primary"); refs.send.type = "submit"; composeActions.append(refs.counter, refs.send); refs.compose.append(refs.label, refs.input, composeActions);
    const actions = node("div", "sael-assistant-actions");
    refs.human = button("sael-assistant-human", requestHandoff);
    refs.end = button("sael-assistant-text-button", () => showConfirmation(false));
    refs.newChat = button("sael-assistant-text-button", () => showConfirmation(true));
    actions.append(refs.human, refs.end, refs.newChat);
    refs.note = node("p", "sael-assistant-note"); bottom.append(refs.consentRow, refs.consentHint, refs.compose, actions, refs.note); refs.panel.append(header, refs.scroll, bottom); refs.root.append(refs.launcher, refs.quickStaff, refs.panel); document.body.append(refs.root);
    refs.root.addEventListener("keydown", function (event) { if (event.key === "Escape" && state.open) { event.preventDefault(); event.stopPropagation(); closePanel(); } });
    document.addEventListener("click", function (event) {
      const entry = event.target.closest?.("[data-specialist-chat], a[href='#specialist']");
      if (!entry || !state.config?.specialistEnabled) return;
      event.preventDefault(); state.opener = entry; openPanel(true);
    });
    window.addEventListener("hashchange", function () { if (location.hash === "#specialist" && state.config?.specialistEnabled) openPanel(true); });
    function resumePolling() {
      if (!presenceKnown()) render();
      refreshConfig().then(() => state.open ? refreshConversation() : null).then(render).catch(() => {}).finally(schedulePoll);
    }
    function checkLauncher(event) {
      if (Date.now() - state.lastConfigAttempt < INTERACTION_REFRESH_MS || document.hidden) return;
      if (event.target.closest?.(".sael-assistant-quick, .sael-assistant-human[title], [data-specialist-chat], a[href='#specialist']")) {
        refreshConfig().then(render).catch(() => {});
      }
    }
    document.addEventListener("focusin", checkLauncher);
    document.addEventListener("pointerover", checkLauncher);
    document.addEventListener("visibilitychange", () => { if (document.hidden) stopPolling(); else resumePolling(); });
    window.addEventListener("pageshow", event => { if (event.persisted && !document.hidden) resumePolling(); });
    new MutationObserver(function (changes) { if (changes.some(change => change.attributeName === "lang")) { state.messageSignature = ""; render(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    render();
  }
  async function initialize() {
    try {
      await refreshConfig();
      if (!state.config?.enabled && !state.config?.specialistEnabled) return;
      previousSession = readPreviousSession(); build();
      const saved = savedPanel();
      if ((quoteRequested || location.hash === "#specialist") && state.config.specialistEnabled) openPanel(true);
      else if (saved === "specialist" || saved === "assistant") openPanel(saved === "specialist");
      else schedulePoll();
    }
    catch (error) {
      if (error.status === 404 || error.status === 403) return;
      setTimeout(() => {
        if (document.hidden) document.addEventListener("visibilitychange", initialize, { once: true });
        else initialize();
      }, PRESENCE_REFRESH_MS);
    }
  }
  let quoteRequested = false;
  window.addEventListener("sael:quote-discussion", async () => {
    quoteRequested = true;
    if (sessionRequest) await sessionRequest.catch(() => {});
    if (refs.root && state.config?.specialistEnabled) openPanel(true);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true }); else initialize();
})();
