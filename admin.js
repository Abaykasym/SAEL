"use strict";
(function () {
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = prefix => (prefix || "item") + "-" + (globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10));
  const langs = ["ru", "kg", "en"];
  const publicationViews = new Set(["priceEntries","documents","equipment","partners","menus"]);
  const state = { content:null, revision:null, csrf:"", user:null, view:"overview", lang:"ru", item:null, menu:"header", sectionPage:"all", dirty:false, busy:false, query:"", copyGroup:"hero", media:[], mediaPath:null, setup:false, setupAvailable:false, totpSecret:null, totpUrl:null, pendingDraft:null };
  const nav = [
    ["overview","Обзор","◫","РАБОЧЕЕ ПРОСТРАНСТВО"],["pages","Страницы","▤"],["sections","Разделы страниц","▥"],["menus","Меню и навигация","☷"],["copy","Тексты сайта","T"],
    ["inquiries","Журнал обращений","▦","ОБЩЕНИЕ С КЛИЕНТАМИ"],["quoteRequests","Заявки на КП","▤"],["assistant","ИИ-помощник","✦"],["assistantHistory","Диалоги с помощником","◷"],["assistantInbox","Диалоги","◌"],
    ["services","Услуги","⚗","МАТЕРИАЛЫ ЛАБОРАТОРИИ"],["priceEntries","Прайс-лист","≡"],["faqs","Частые вопросы","?"],["documents","Документы","▱"],["equipment","Оборудование","⌘"],["partners","Партнёры","◇"],
    ["media","Медиатека","▧","НАСТРОЙКИ"],["images","Изображения сайта","▣"],["aboutContent","О компании","◎"],["processSteps","Этапы анализа","↗"],["clientSteps","Шаги для клиентов","→"],["settings","Общие настройки","⚙"],["backups","История и восстановление","↶"],["users","Пользователи","♙"]
  ];
  const userRoles = { admin:"Администратор", assistant_manager:"Менеджер ИИ-помощника", support:"Специалист поддержки" };
  const managerNav = [
    ["assistantKnowledge","База знаний и обучение","✦","ИИ-ПОМОЩНИК"],
    ["assistantInbox","Диалоги","◌"]
  ];
  const isManager = () => state.user?.role === "assistant_manager";
  const isAdmin = () => state.user?.role === "admin";
  const labels = { id:"Идентификатор",schemaVersion:"Версия структуры",title:"Заголовок",name:"Название",label:"Подпись",description:"Описание",desc:"Краткое описание",text:"Текст",body:"Текст",lead:"Вступительный текст",slug:"Адрес страницы",status:"Публикация",kind:"Тип страницы",serviceId:"Связанная услуга",blocks:"Содержимое раздела",category:"Направление",icon:"Значок",method:"Метод / технология",methods:"Методы и процедуры",methodsTitle:"Заголовок блока методов",samples:"Образцы",sampleTags:"Виды образцов",requirements:"Требования к образцам",result:"Результат для клиента",material:"Материал",photo:"Фотография",src:"Изображение",alt:"Описание изображения (alt)",url:"Ссылка",href:"Ссылка",target:"Открытие ссылки",page:"Страница",enabled:"Показывать раздел",code:"Код услуги",detail:"Метод / параметры — исходный текст",amount:"Стоимость — исходный текст",detailLocalized:"Метод / параметры на сайте",amountLocalized:"Стоимость на сайте",caption:"Подпись",logo:"Логотип",type:"Тип",model:"Модель",manufacturer:"Производитель",showOnHome:"Показывать на главной",selector:"Область на сайте",sourceUrl:"Источник",facts:"Ключевые показатели",overviewTitle:"Заголовок описания",overview:"Описание",note:"Дополнительные условия",faq:"Частые вопросы",equipmentTitle:"Заголовок оборудования",equipmentIntro:"Вступление об оборудовании",historyTitle:"Заголовок истории",history:"История",capabilitiesTitle:"Направления деятельности",capabilities:"Направления деятельности",qualityTitle:"Заголовок о качестве",qualityText:"Текст о качестве",qualityBullets:"Принципы качества",ctaTitle:"Заголовок призыва к действию",ctaText:"Текст призыва к действию",siteName:"Название сайта",phone:"Основной телефон",phoneSecondary:"Дополнительный телефон",email:"Электронная почта",address:"Почтовый адрес",hours:"Режим работы",logoFull:"Полный логотип",logoMark:"Компактный логотип",pricePdf:"Прайс-лист PDF",limsUrl:"LIMS кабинет",videoUrl:"Видео YouTube",mapUrl:"Карта",items:"Пункты списка",level:"Уровень заголовка" };
  const groupLabels = { hero:"Первый экран",about:"О лаборатории",stat:"Показатели",services:"Услуги",service:"Карточки услуг",quality:"Качество",equipment:"Оборудование",process:"Порядок анализа",clients:"Клиентам",sample:"Подготовка образцов",price:"Прайс-лист",quote:"Коммерческое предложение",faq:"Частые вопросы",contact:"Контакты",form:"Форма запроса КП",footer:"Подвал сайта",nav:"Меню",search:"Поиск",detail:"Страницы услуг",serviceUi:"Подписи на страницах услуг",aboutUi:"Подписи страницы компании",partners:"Партнёры",certificates:"Сертификаты",media:"Видео",brand:"Логотип",menu:"Мобильное меню",language:"Переключение языков",visual:"Визуальные подписи" };
  const specialLabels = { "hero.title":"Главный заголовок","hero.lead":"Основное описание","hero.sub":"Дополнительное описание","hero.cta":"Кнопка запроса КП","hero.price":"Кнопка прайса","contact.address":"Адрес лаборатории","contact.hours":"Режим работы","footer.legal":"Юридическое название","nav.cta":"Кнопка запроса КП","partners.title":"Заголовок партнёров","topline":"Верхняя строка сайта","skip":"Ссылка перехода к содержимому" };
  groupLabels.rfq = "Выбор анализов для КП";
  class ApiError extends Error { constructor(message, status, code) { super(message); this.status=status; this.code=code; } }
  function safeUrl(value, mediaOnly) {
    const url=String(value||"").trim();
    if (!url || /[\u0000-\u001f\u007f]/.test(url) || url.startsWith("//") || /^(?:javascript|data|vbscript|file):/i.test(url)) return "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !(mediaOnly ? /^https?:/i : /^(https?:|mailto:|tel:)/i).test(url)) return "";
    return mediaOnly&&!url.startsWith("/")&&!/^[a-z][a-z0-9+.-]*:/i.test(url)?"/"+url.replace(/^\.\//,""):url;
  }
  function titleFor(view) { return view==="assistantKnowledge"?"База знаний помощника":view==="priceCategories"?"Направления прайса":nav.find(item=>item[0]===view)?.[1] || view; }
  const siteImageLabels = { favicon: "Значок вкладки (favicon)", shareImage: "Обложка для ссылок в соцсетях", avatar: "Портрет помощника", image: "Фотография" };
  function labelFor(key) {
    if(key==="seoTitle")return "Заголовок для поиска";
    if(key==="seoDescription")return "Описание для поиска";
    return labels[key] || specialLabels[key] || siteImageLabels[key] || String(key).replace(/([a-z])([A-Z])/g,"$1 $2");
  }
  function local(value) { return value && typeof value==="object" && !Array.isArray(value) ? value[state.lang] || value.ru || value.en || "" : value; }
  function read(path) { return path.reduce((value,key)=>value == null ? undefined : value[key],state.content); }
  function write(path,value) {
    let object=state.content;for(let i=0;i<path.length-1;i++){const key=path[i];if(["__proto__","prototype","constructor"].includes(String(key)))return;object=object[key];if(object==null)return;}
    const key=path[path.length-1];if(["__proto__","prototype","constructor"].includes(String(key)))return;object[key]=value;
    if(path[0]==="copy"&&path.length===3&&["contact.address","contact.hours"].includes(path[2])){
      const name=path[2]==="contact.address"?"address":"hours";state.content.settings[name]=state.content.settings[name]||{};state.content.settings[name][path[1]]=value;
    }
    if(path[0]==="settings"&&path.length===3&&["address","hours"].includes(path[1])){
      const name=path[1]==="address"?"contact.address":"contact.hours";if(state.content.copy?.[path[2]])state.content.copy[path[2]][name]=value;
    }
  }
  function pathAttr(path) { return esc(JSON.stringify(path)); }
  function toast(message,error) { const el=$("#toast"); el.textContent=message; el.classList.toggle("error",!!error); el.hidden=false; clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.hidden=true,5000); }
  async function api(url, options) {
    options=options||{};
    const headers=new Headers(options.headers||{});
    if(options.body && !(options.body instanceof FormData)) { headers.set("Content-Type","application/json"); options.body=JSON.stringify(options.body); }
    if(state.csrf && !["GET","HEAD"].includes(options.method||"GET"))headers.set("X-CSRF-Token",state.csrf);
    const response=await fetch(url,{...options,headers,credentials:"same-origin",cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) {
      if(response.status===401 && state.content) { if(state.dirty)state.pendingDraft={content:clone(state.content),revision:state.revision,userId:state.user?.id,role:state.user?.role};state.content=null;showAuth({setupRequired:false}); }
      throw new ApiError(data.message || ({401:"Войдите в панель заново.",403:"Действие не разрешено. Обновите страницу и войдите заново.",409:"Содержимое изменилось на сервере.",413:"Файл слишком большой. Максимум — 10 МБ.",429:"Слишком много попыток. Повторите позже."}[response.status]) || "Не удалось выполнить действие. Проверьте соединение и повторите.",response.status,data.error);
    }
    return data;
  }
  function setDirty() { state.editSequence=(state.editSequence||0)+1;state.dirty=true;updateSaveState(); }
  function updateSaveState(message,error) {
    $("#save-button").disabled=!state.dirty||state.busy;
    $("#save-state").textContent=message || (state.busy?"Сохраняем…":state.dirty?"Есть несохранённые изменения":"Все изменения сохранены");
    $("#save-state").classList.toggle("dirty",state.dirty&&!error);
    $("#save-state").classList.toggle("error",!!error);
    $("#revision-label").textContent="Версия "+(state.revision==null?"—":String(state.revision));
  }
  function languageSwitch() { return '<div class="lang-switch" role="group" aria-label="Язык редактирования">'+langs.map(lang=>'<button type="button" data-action="language" data-lang="'+lang+'" class="'+(lang===state.lang?"active":"")+'" aria-pressed="'+(lang===state.lang)+'">'+lang.toUpperCase()+'</button>').join("")+'</div>'; }
  function drawNav() {
    const items = isManager() ? managerNav : nav.filter(([id]) => !["users","quoteRequests","inquiries","assistantHistory"].includes(id) || isAdmin());
    $("#sidebar-nav").innerHTML=items.map(([id,name,icon,group])=>(group?'<p class="nav-group-label">'+esc(group)+'</p>':"")+'<button type="button" class="nav-item '+((state.view===id||id==="assistant"&&state.view==="assistantKnowledge")?"active":"")+'" data-action="navigate" data-view="'+id+'" '+((state.view===id||id==="assistant"&&state.view==="assistantKnowledge")?'aria-current="page"':"")+'><span class="nav-icon" aria-hidden="true">'+icon+'</span><span>'+esc(name)+'</span>'+(["pages","services","priceEntries","documents","equipment","partners"].includes(id)?'<span class="nav-count">'+(state.content?.[id]?.length||0)+'</span>':"")+'</button>').join("");
  }
  function showAuth(session) {
    stopOperatorRuntime(false);
    state.journal = null;
    state.user=null;state.users=[];state.media=[];state.mediaPath=null;state.backups=[];
    state.inboxConversations=[];state.inboxDrafts={};state.inboxDetails={};
    state.inboxSelectedId="";state.inboxDetailSignature="";state.inboxQuery="";
    state.operatorPresence=null;state.operatorPresenceError="";
    $("#workspace").replaceChildren();
    $("#media-dialog-content").replaceChildren();
    state.setup=!!session.setupRequired;state.setupAvailable=!!session.setupAvailable;
    document.querySelectorAll("dialog[open]").forEach(dialog=>dialog.close());
    $("#boot-screen").hidden=true;$("#admin-app").hidden=true;$("#auth-screen").hidden=false;
    $("#auth-title").textContent=state.setup?"Первый администратор":"Вход в панель";
    $("#auth-description").textContent=state.setup ? (state.setupAvailable?"Введите код настройки из закрытых параметров сервера и создайте личную учётную запись.":"Доступ ещё не настроен. Задайте CMS_SETUP_TOKEN длиной не менее 32 символов в закрытых переменных сервера, перезапустите приложение и обновите страницу.") : "Введите email или логин своей учётной записи.";
    $("#setup-token-wrap").hidden=!state.setup||!state.setupAvailable;
    $("#setup-token").required=state.setup&&state.setupAvailable;
    if(!state.setup)$("#setup-token").value="";
    $("#auth-password").autocomplete=state.setup?"new-password":"current-password";
    $("#auth-password").minLength=state.setup?12:1;
    $("#setup-password-hint").hidden=!state.setup;
    $("#auth-code-wrap").hidden=state.setup;
    $("#auth-submit").textContent=state.setup?"Создать администратора":"Войти";
    $("#auth-submit").disabled=state.setup&&!state.setupAvailable;
    $("#auth-error").hidden=true;
    if(!state.setup)$("#auth-username").focus();
  }
  async function enterApp(session) {
    state.csrf=session.csrfToken||state.csrf;state.user=session.user||state.user;
    const result=await api("/api/admin/content");if(!result.content||typeof result.content!=="object")throw new Error("Сервер не вернул содержимое сайта.");
    state.content=result.content;state.revision=result.revision;state.dirty=false;
    if(state.pendingDraft){
      const draft=state.pendingDraft;
      if (draft.userId && draft.userId===state.user?.id && draft.role===state.user?.role && confirm("Восстановить несохранённые изменения из этого окна?")) {
        state.content=draft.content;state.revision=draft.revision;state.dirty=true;
      }
      state.pendingDraft=null;
    }
    state.view=isManager()?"assistantKnowledge":"overview";
    state.item=null;state.query="";
    $("#boot-screen").hidden=true;$("#auth-screen").hidden=true;$("#admin-app").hidden=false;
    $("#account-name").textContent=state.user?.username||state.user?.name||"Администратор";
    $("#account-role").textContent=userRoles[state.user?.role]||"Настройки доступа";
    drawNav();render();updateSaveState();
  }
  async function save() {
    if(!state.dirty||state.busy)return;
    const sequence=state.editSequence||0,snapshot=clone(state.content);
    state.busy=true;updateSaveState();
    try { const result=await api("/api/admin/content",{method:"PUT",body:{content:snapshot,revision:state.revision}});state.revision=result.revision;if((state.editSequence||0)===sequence){state.content=result.content||state.content;state.dirty=false;toast("Изменения сохранены. Сайт обновлён.");}else{state.dirty=true;toast("Предыдущие изменения сохранены. Сохраните также новые правки.");}drawNav(); }
    catch(error) { if(error.status===409&&error.code==="revision_conflict")$("#conflict-dialog").showModal();else toast(error.message,true);updateSaveState("Не удалось сохранить",true); }
    finally { state.busy=false;updateSaveState(); }
  }
  function closeSidebar() { document.body.classList.remove("sidebar-open");$("#sidebar-toggle").setAttribute("aria-expanded","false");$("#sidebar-shade").hidden=true;$(".admin-main").inert=false; }
  function navigate(view, recordId) {
    if ((isManager() && !managerNav.some(([id])=>id===view)) || (["users","quoteRequests","inquiries","assistantHistory"].includes(view) && !isAdmin())) return;
    if (digestEdited() && !confirm("Покинуть раздел без сохранения настроек отправки архива?")) return;
    if(view==="quoteRequests"){state.quotePage=1;state.quoteInitialReference=recordId || null;}
    if(view==="assistantInbox" && recordId){
      state.inboxSelectedId=recordId;state.inboxFilter="all";state.inboxQuery="";state.inboxDetailSignature="";
    }
    if(state.view==="assistantInbox"&&view!=="assistantInbox")stopOperatorRuntime(false);
    state.view=view;state.item=null;state.query="";drawNav();render();closeSidebar();$("#workspace").focus();
  }
  function render() {
    $("#view-title").textContent=titleFor(state.view);
    $("#view-eyebrow").textContent=state.view==="overview"?"ПАНЕЛЬ УПРАВЛЕНИЯ":["quoteRequests","inquiries","assistantInbox","assistantHistory"].includes(state.view)?"ОБЩЕНИЕ С КЛИЕНТАМИ":state.view==="settings"?"ПАРАМЕТРЫ САЙТА":"РЕДАКТИРОВАНИЕ КОНТЕНТА";
    const workspace=$("#workspace");
    if(state.view==="overview")workspace.innerHTML=overview();
    else if(state.view==="assistant"){workspace.innerHTML=assistantEditor();refreshAssistantConfig();}
    else if(state.view==="assistantHistory" && isAdmin())openAssistantHistory();
    else if(state.view==="assistantInbox"){workspace.innerHTML=inboxEditor();startOperatorRuntime();}
    else if(state.view==="quoteRequests"){loadQuoteView(state.quoteInitialReference);state.quoteInitialReference=null;}
    else if(state.view==="inquiries")openJournal();
    else if(state.view==="users"){workspace.innerHTML='<div id="users-workspace" aria-live="polite"><p class="media-loading">Загружаем пользователей…</p></div>';loadUsers();}
    else if(state.view==="backups"){workspace.innerHTML='<div id="backups-workspace"><p class="media-loading">Загружаем историю изменений…</p></div>';loadBackups();}
    else if(state.view==="media") { workspace.innerHTML='<div id="media-workspace"><p class="media-loading">Загружаем файлы…</p></div>';loadMedia(false); }
    else if(state.view==="copy")workspace.innerHTML=copyEditor();
    else if(["settings","aboutContent","processSteps","clientSteps"].includes(state.view))workspace.innerHTML=rootEditor(state.view);
    else if(state.view==="priceCategories")workspace.innerHTML=categoryEditor();
    else if(state.item!==null)workspace.innerHTML=recordEditor();
    else workspace.innerHTML=collection();
  }
  function overview() {
    const c=state.content,missing=c.pages?.filter(p=>p.status==="published"&&!langs.every(lang=>p.title?.[lang])).length||0;
    return '<section class="welcome-panel"><div><p class="eyebrow">ВАШ САЙТ · SAEL</p><h2>Всё начинается с содержания.</h2><p>Обновляйте страницы и услуги, управляйте прайсом и документами. Все изменения сохраняются одной кнопкой и сразу появляются на сайте.</p></div><div class="welcome-mark" aria-hidden="true">Sa</div></section>'+
    '<div class="stat-grid">'+[["pages","Страницы сайта"],["services","Направления услуг"],["priceEntries","Позиций в прайсе"],["documents","Документы"]].map(([key,name])=>'<button type="button" class="stat-card" data-action="navigate" data-view="'+key+'"><strong>'+(c[key]?.length||0)+'</strong><span>'+name+' <span aria-hidden="true" >↗</span></span></button>').join("")+'</div>'+
    '<div class="overview-grid"><section class="panel"><h3>Быстрые действия</h3><div class="quick-grid">'+[["pages","＋","Добавить страницу","new-page"],["copy","T","Изменить тексты","navigate"],["priceEntries","≡","Обновить прайс","navigate"],["media","▧","Загрузить документ или фото","navigate"],["menus","☷","Настроить меню","navigate"],["settings","⚙","Обновить контакты","navigate"]].map(([view,icon,name,action])=>'<button type="button" class="quick-action" data-action="'+action+'" data-view="'+view+'"><span aria-hidden="true">'+icon+'</span>'+name+'</button>').join("")+'</div></section><section class="panel"><h3>Перед публикацией</h3><div class="check-row"><span class="check-dot"></span><div>Изменения сохраняются на сервере.<br><span class="muted">Закрытие браузера не удалит сохранённые материалы.</span></div></div><div class="check-row"><span class="check-dot '+(missing?"warning":"")+'"></span><div>Проверьте версии RU / KG / EN.<br><span class="muted">'+(missing?"Есть опубликованные страницы без заголовков на всех языках.":"Заполните перевод для каждого нового материала.")+'</span></div></div><div class="check-row"><span class="check-dot warning"></span><div>Сохраните резервную копию перед большими правками.<br><button type="button" class="text-button" data-action="export">Скачать копию контента</button></div></div><div class="check-row"><span class="check-dot"></span><div>Просматривайте результат на сайте.<br><a class="button-link" href="/" target="_blank" rel="noopener">Открыть главную ↗</a></div></div></section></div>';
  }
  function collectionPath() {
    if(state.view==="assistantKnowledge")return["assistant","knowledge"];
    if(state.view==="menus")return["menus",state.menu];
    if(state.view==="faqs")return state.faqService?["serviceContent",state.faqService,state.lang,"faq"]:["faqs",state.lang];
    return[state.view];
  }
  function records() { return read(collectionPath())||[]; }
  function recordName(item,index) { if(Array.isArray(item))return String(item[0]||"Новый вопрос");return String(local(item.title)||local(item.name)||local(item.label)||item.model||item.id||"Материал "+(index+1)); }
  function statusBadge(item) { const status=item.status || (item.enabled===false?"draft":"published");return '<span class="status-pill '+(status==="draft"?"draft":"")+'">'+(status==="draft"?"Черновик / скрыто":"Опубликовано")+'</span>'; }
  function completeness(item) { const value=item.title||item.name||item.label;return value&&typeof value==="object"?'<span class="lang-completeness">'+langs.map(lang=>'<span class="'+(!value[lang]?"missing":"")+'">'+lang.toUpperCase()+'</span>').join("")+'</span>':""; }
  function collection() {
    if(state.view==="faqs"&&state.faqService&&!state.content.services.some(s=>s.id===state.faqService))state.faqService="";
    if(state.view==="assistantKnowledge")ensureAssistant();
    let sectionFilter="";
    if(state.view==="sections")sectionFilter='<select id="section-page-filter" aria-label="Страница разделов"><option value="all">Все страницы</option>'+(state.content.pages||[]).map(page=>'<option value="'+esc(page.id)+'" '+(state.sectionPage===page.id?"selected":"")+'>'+esc(local(page.title)||page.slug||page.id)+'</option>').join("")+'</select>';
    if(state.view==="faqs")sectionFilter='<label>Страница <select id="faq-page-filter"><option value="">Главная</option>'+state.content.services.map(service=>'<option value="'+esc(service.id)+'" '+(state.faqService===service.id?"selected":"")+'>'+esc(local(service.name)||service.id)+'</option>').join("")+'</select></label>';
    const extras=state.view==="assistantKnowledge"?assistantTabs("knowledge")+'<div class="knowledge-intro"><div><p class="eyebrow">ОБУЧЕНИЕ НА МАТЕРИАЛАХ SAEL</p><h2>Утверждённые ответы для клиентов</h2><p>Помощник использует услуги, прайс и FAQ сайта. Добавьте сюда дополнительные ответы и инструкции для посетителей. Опубликованные материалы попадут в базу знаний после сохранения.</p></div><span class="knowledge-symbol" aria-hidden="true">✦</span></div>':state.view==="menus"?'<div class="tabs"><button type="button" data-action="menu-tab" data-menu="header" class="'+(state.menu==="header"?"active":"")+'">Верхнее меню</button><button type="button" data-action="menu-tab" data-menu="footer" class="'+(state.menu==="footer"?"active":"")+'">Меню в подвале</button></div>':state.view==="priceEntries"?'<div class="tabs"><button type="button" class="active">Позиции прайса</button><button type="button" data-action="navigate" data-view="priceCategories">Направления</button></div>':"";
    const notes={sections:"Порядок строк определяет порядок разделов на выбранной странице. Выключенный раздел скрыт на сайте. В новые разделы можно добавлять заголовки, текст, изображения и кнопки.",menus:"Добавляйте ссылки на страницы и разделы сайта. Используйте стрелки для изменения порядка пунктов.",pages:"Создавайте новые страницы, редактируйте заголовки и содержание. Черновики не публикуются на сайте.",faqs:"Вопросы и ответы редактируются отдельно для каждого языка.",images:"Заменяйте фотографии и логотипы в указанных областях сайта через медиатеку.",services:"Редактор включает карточку услуги и подробное содержание её страницы.",priceEntries:"Цены, коды и условия задаются для каждой позиции. Направления можно менять во вкладке «Направления»."};
    return extras+'<div class="toolbar"><div class="toolbar-left">'+sectionFilter+'<input id="collection-search" class="search-input" type="search" placeholder="Найти материал…" aria-label="Найти материал" value="'+esc(state.query)+'"></div><div class="toolbar-right">'+languageSwitch()+'<button type="button" class="button primary small" data-action="new-record">＋ Добавить</button></div></div>'+(notes[state.view]?'<p class="toolbar-note">'+notes[state.view]+'</p>':"")+
    (records().length?'<table class="collection-table"><thead><tr><th class="order-cell">№</th><th>'+ (state.view==="faqs"?"Вопрос":"Название") +'</th><th class="hide-mobile">Языки / статус</th><th class="action-column"></th></tr></thead><tbody id="record-rows">'+recordRows()+'</tbody></table><p class="collection-caption">Всего: '+records().length+'. Изменения порядка и удаления вступят в силу после сохранения.</p>':'<div class="empty-state"><h3>Здесь пока нет материалов</h3><p>Добавьте первую запись и заполните её содержание на нужных языках.</p><button type="button" class="button primary" data-action="new-record">Добавить материал</button></div>');
  }
  function recordRows() {
    return records().map((item,index)=>{if(state.view==="sections"&&state.sectionPage!=="all"&&item.page!==state.sectionPage)return "";const name=recordName(item,index),sub=item.slug?"/"+item.slug:item.url||item.code||item.category||item.selector||"",photo=safeUrl(item.photo||item.logo||item.src,true),query=(name+" "+sub).toLocaleLowerCase("ru");
      return '<tr data-record-row data-search="'+esc(query)+'"><td class="order-cell">'+String(index+1).padStart(2,"0")+'</td><td><div class="record-title-cell">'+(photo?'<img class="record-thumb" src="'+esc(photo)+'" alt="">':"")+'<div><button type="button" class="record-title" data-action="edit-record" data-index="'+index+'">'+esc(name)+'</button>'+(sub?'<small class="record-subtitle">'+esc(sub)+'</small>':"")+'</div></div></td><td class="hide-mobile">'+(Array.isArray(item)?"":completeness(item)+(publicationViews.has(state.view)||item.status||Object.hasOwn(item,"enabled")?" "+statusBadge(item):""))+'</td><td><div class="row-actions"><button class="move-row" type="button" data-action="move-record" data-index="'+index+'" data-direction="-1" aria-label="Поднять '+esc(name)+'" '+(index===0?"disabled":"")+'>↑</button><button class="move-row" type="button" data-action="move-record" data-index="'+index+'" data-direction="1" aria-label="Опустить '+esc(name)+'" '+(index===records().length-1?"disabled":"")+'>↓</button><button class="edit-button" type="button" data-action="edit-record" data-index="'+index+'">Изменить</button><button type="button" data-action="duplicate-record" data-index="'+index+'" aria-label="Дублировать '+esc(name)+'">⧉</button><button type="button" data-action="delete-record" data-index="'+index+'" aria-label="Удалить '+esc(name)+'">×</button></div></td></tr>';
    }).join("");
  }
  function previewUrl(item) {
    if(state.view==="services")return"/service.html?service="+encodeURIComponent(item.id);
    if(state.view!=="pages")return"";
    if(item.kind==="home")return"/";if(item.kind==="about")return"/about.html";if(item.kind==="service")return"/service.html?service="+encodeURIComponent(item.serviceId||"");
    return"/page.html?slug="+encodeURIComponent(item.slug||"");
  }
  function recordEditor() {
    const list=records(),item=list[state.item];if(!item){state.item=null;return collection();}
    const path=[...collectionPath(),state.item],preview=previewUrl(item);
    if(state.view==="pages")for(const key of ["seoTitle","seoDescription"])item[key]??={ru:"",kg:"",en:""};
    if(publicationViews.has(state.view))item.status??=item.enabled===false?"draft":"published";
    const asideKeys=Array.isArray(item)?[]:["id","status","slug","kind","serviceId"].filter(key=>Object.hasOwn(item,key)||key==="status"&&publicationViews.has(state.view));
    const mainKeys=Array.isArray(item)?[]:Object.keys(item).filter(key=>!asideKeys.includes(key));
    let main;
    if(state.view==="priceEntries") main=priceFields(item,path);
    else if(Array.isArray(item)) main=field(item,path,state.view==="faqs"?"Вопрос и ответ":"Материал",0);
    else main=mainKeys.map(key=>field(item[key],[...path,key],key==="title"&&state.view==="sections"&&!String(item.id).startsWith("cms-")?"Название раздела в панели":labelFor(key),0)).join("");
    let extra="";
    if(state.view==="services"&&state.content.serviceContent?.[item.id])extra='<section class="editor-card"><h2>Подробная страница услуги</h2><p class="editor-help">Описание, методы, требования, показатели и вопросы для выбранного языка.</p>'+field(state.content.serviceContent[item.id],["serviceContent",item.id],"Содержание страницы",0)+'</section>';
    if(state.view==="sections")extra=nativeSectionEditor(item);
    if(state.view==="pages"&&item.kind!=="custom")extra='<section class="editor-card"><h2>Разделы этой страницы</h2><p class="editor-help">Стандартная страница состоит из отдельных разделов. Откройте их, чтобы изменить тексты, порядок и видимость, добавить новые блоки.</p><button type="button" class="button" data-action="page-sections" data-id="'+esc(item.id)+'">Редактировать разделы</button></section>';
    return '<div class="editor-topline"><button type="button" class="text-button" data-action="back-list">← '+esc(titleFor(state.view))+'</button><div class="toolbar-right">'+languageSwitch()+(preview?'<a class="button-link" href="'+esc(preview)+'" target="_blank" rel="noopener">Открыть страницу ↗</a>':"")+'</div></div><div class="editor-layout"><div class="editor-main"><section class="editor-card"><h2>'+esc(recordName(item,state.item))+'</h2>'+main+'</section>'+extra+'</div><aside class="editor-aside"><section class="editor-card"><h3>Свойства материала</h3>'+asideKeys.map(key=>field(item[key],[...path,key],labelFor(key),0)).join("")+'<p class="translation-note">Переключайте RU / KG / EN для редактирования переводов. Сохраните изменения кнопкой в верхней части панели.</p></section><section class="editor-card"><h3>Действия</h3><button type="button" class="text-button" data-action="duplicate-record" data-index="'+state.item+'">Создать копию</button><hr class="section-divider"><button type="button" class="text-button" data-action="delete-record" data-index="'+state.item+'">Удалить материал</button></section></aside></div>';
  }
  function nativeSectionEditor(section) {
    const target=section.targetId||section.id,lang=state.lang,page=state.content.pages.find(page=>page.id===section.page);
    let fields="",links=[];
    if(section.page==="home"){
      const prefixes={hero:["hero","media"],about:["about","stat"],services:["services","service"],quality:["quality","certificates"],equipment:["equipment"],process:["process"],clients:["clients"],"requirements-band":["sample"],price:["price","quote"],faq:["faq"],partners:["partners"],contacts:["contact","form","rfq"]}[target];
      if(!prefixes)return"";
      fields=Object.entries(state.content.copy?.[lang]||{}).filter(([key])=>prefixes.includes(key.split(".")[0])&&!(target==="contacts"&&["contact.address","contact.hours"].includes(key))).map(([key,value])=>'<div class="copy-key">'+esc(key)+'</div>'+copyField(key,value,["copy",lang,key],specialLabels[key]||labelFor(key.slice(key.indexOf(".")+1)))).join("");
      if(target==="contacts")fields=["address","hours","phone","phoneSecondary","email"].map(key=>field(state.content.settings[key],["settings",key],labelFor(key),0)).join("")+fields;
      if(target==="process")fields+=field(state.content.processSteps[lang],["processSteps",lang],"Этапы анализа",0);
      if(target==="clients")fields+=field(state.content.clientSteps[lang],["clientSteps",lang],"Шаги для клиентов",0);
      if(target==="faq")fields+=field(state.content.faqs[lang],["faqs",lang],"Вопросы и ответы",0);
      const destination={services:"services",quality:"documents",equipment:"equipment",price:"priceEntries",partners:"partners"}[target];if(destination)links.push(destination);
    }else if(page?.kind==="about"){
      const keys={"company-overview":["overviewTitle","overview"],"company-history":["historyTitle","timeline"],"company-services":["capabilitiesTitle","capabilities"],equipment:["equipmentTitle","equipmentIntro"],"company-quality":["qualityTitle","qualityText","qualityBullets"],"company-next":["ctaTitle","ctaText"]}[target];
      if(!keys)return"";fields=keys.filter(key=>Object.hasOwn(state.content.aboutContent[lang],key)).map(key=>field(state.content.aboutContent[lang][key],["aboutContent",lang,key],labelFor(key),0)).join("");if(target==="equipment")links.push("equipment");
    }else if(page?.kind==="service"){
      const keys={"detail-overview":["overviewTitle","overview","facts"],"detail-methods":["methodsTitle","methods"],"detail-samples":["sampleTags","requirements"],"detail-result":["result"],"detail-pricing":["note"],"detail-faq":["faq"]}[target],detail=state.content.serviceContent?.[page.serviceId]?.[lang];
      const details=target==="detail-pricing"?[]:target==="detail-samples"?[...keys,"note"]:keys||[];
      if(detail)fields=details.filter(key=>Object.hasOwn(detail,key)).map(key=>field(detail[key],["serviceContent",page.serviceId,lang,key],labelFor(key),0)).join("");
      const uiKeys={"detail-next":["nextTitle","nextText"],"detail-related":["relatedEyebrow","relatedTitle"],"detail-pricing":["priceTitle","priceIntro","inspectionPriceIntro","priceExamples","priceMore"],"detail-faq":["faqTitle"],"detail-result":["resultKicker","resultTitle","qualityLink"]}[target]||[];
      const uiFields=uiKeys.map(key=>"serviceUi."+key).filter(key=>Object.hasOwn(state.content.copy[lang],key)).map(key=>field(state.content.copy[lang][key],["copy",lang,key],labelFor(key.split(".")[1]),0)).join("");
      if(uiFields)fields+='<p class="editor-help">Общие подписи для страниц всех услуг</p>'+uiFields;
      if(target==="detail-pricing")links.push("priceEntries");
    }
    if(!fields&&!links.length)return"";
    return '<section class="editor-card"><h2>Содержание раздела · '+lang.toUpperCase()+'</h2><p class="editor-help">Изменения этих полей обновляют существующий раздел. Дополнительные блоки из редактора выше появятся после его основного содержания.</p>'+fields+(links.length?'<hr class="section-divider"><div class="field-tools">'+links.map(view=>'<button type="button" class="button small" data-action="navigate" data-view="'+view+'">Управлять: '+esc(titleFor(view))+' →</button>').join("")+'</div>':"")+'</section>';
  }
  function rootEditor(key) {
    const descriptions={settings:"Контакты, оформление и ссылки используются по всему сайту.",aboutContent:"История компании, направления деятельности и система качества. Выберите язык для редактирования.",processSteps:"Порядок шагов соответствует порядку показа на главной странице.",clientSteps:"Эти шаги показываются в блоке «Как начать работу»."};
    const value = key === "settings" ? { ...state.content.settings } : state.content[key];
    if (key === "settings") {
      value.favicon ??= "";
      value.shareImage ??= "";
    }
    return '<div class="toolbar"><p class="toolbar-note">'+(descriptions[key]||"")+'</p><div class="toolbar-right">'+languageSwitch()+'</div></div><div class="settings-grid"><section class="editor-card">'+field(value,[key],titleFor(key),0)+'</section></div>';
  }
  function copyEditor() {
    const copy=state.content.copy?.[state.lang]||{},groups=[...new Set(Object.keys(copy).map(key=>key.split(".")[0]))];
    if(state.copyGroup!=="all"&&!groups.includes(state.copyGroup))state.copyGroup=groups[0]||"all";
    return '<div class="toolbar"><div class="toolbar-left"><select id="copy-group" aria-label="Группа текстов"><option value="all">Все группы</option>'+groups.map(group=>'<option value="'+esc(group)+'" '+(state.copyGroup===group?"selected":"")+'>'+esc(groupLabels[group]||group)+'</option>').join("")+'</select><input id="copy-search" class="search-input" type="search" placeholder="Найти текст или подпись…" aria-label="Поиск по текстам"></div><div class="toolbar-right">'+languageSwitch()+'</div></div><p class="toolbar-note">Редактируйте заголовки, описания, подписи и кнопки. Форматирование доступно в текстовых полях; результат можно проверить в предпросмотре.</p><div id="copy-fields">'+Object.keys(copy).filter(key=>state.copyGroup==="all"||key.split(".")[0]===state.copyGroup).map(key=>'<section class="text-entry" data-copy-entry data-search="'+esc((key+" "+copy[key]).toLocaleLowerCase("ru"))+'"><p class="copy-key">'+esc(key)+'</p>'+copyField(key,copy[key],["copy",state.lang,key],specialLabels[key]||labelFor(key.slice(key.indexOf(".")+1)))+'</section>').join("")+'</div>';
  }
  function managedCopyCollection(key) { return /^equipment\.p[1-4]$/.test(key)?"equipment":/^quality\.cert(?:Alt)?(?:Kca17025|Kca17020|Ukas17025)$/.test(key)?"documents":""; }
  function copyField(key,value,path,label) {
    const view=managedCopyCollection(key);
    return view?'<div class="inline-notice">Этот материал редактируется в разделе «'+esc(titleFor(view))+'».<br><button type="button" class="text-button" data-action="navigate" data-view="'+view+'">Открыть '+esc(titleFor(view))+' →</button></div>':field(value,path,label,0,true);
  }
  function categoryEditor() {
    const categories=state.content.categories?.[state.lang]||{};
    return '<div class="tabs"><button type="button" data-action="navigate" data-view="priceEntries">Позиции прайса</button><button type="button" class="active">Направления</button></div><div class="toolbar"><p class="toolbar-note">Название направления показывается в услугах и фильтре прайса.</p><div class="toolbar-right">'+languageSwitch()+'<button type="button" class="button primary small" data-action="new-category">＋ Направление</button></div></div><div class="settings-grid">'+Object.entries(categories).map(([key,value])=>'<section class="text-entry">'+field(value,["categories",state.lang,key],"Название направления",0)+'<div class="field-tools"><small class="muted">'+esc(key)+'</small><button type="button" class="text-button" data-action="delete-category" data-key="'+esc(key)+'">Удалить направление</button></div></section>').join("")+'</div>';
  }
  function isLocalized(value) { return value && typeof value==="object"&&!Array.isArray(value)&&langs.some(lang=>Object.hasOwn(value,lang)); }
  function field(value,path,label,depth,rich) {
    const key=String(path[path.length-1]),binding=pathAttr(path),id="field-"+(++field.counter);
    if(typeof value==="boolean")return '<div class="editor-field"><label class="checkbox-field" for="'+id+'"><input id="'+id+'" type="checkbox" data-path="'+binding+'" data-value-type="boolean" '+(value?"checked":"")+'>'+esc(label)+'</label></div>';
    if(Array.isArray(value)){
      if(path.includes("timeline")&&typeof path.at(-1)==="number"&&value.length===3){
        return value.map((v,i)=>field(v,[...path,i],["Год","Событие","Описание"][i],depth+1)).join("");
      }
      if(typeof path[path.length-1]==="number"&&value.length===2&&(path.includes("faqs")||path.includes("faq")||path.includes("facts")||path.includes("history")||path.includes("capabilities")||path[0]==="processSteps")){
        const pairLabels=path.includes("faqs")||path.includes("faq")?["Вопрос","Ответ"]:path.includes("facts")?["Значение","Подпись"]:["Заголовок","Описание"];
        return '<div class="editor-field">'+value.map((item,index)=>field(item,[...path,index],pairLabels[index],depth+1)).join("")+'</div>';
      }
      return arrayField(value,path,label,depth);
    }
    if(value&&typeof value==="object") {
      if(isLocalized(value)) {
        const rest=Object.keys(value).filter(k=>!langs.includes(k));
        return '<div class="editor-field"><p class="field-separator-label">'+esc(label)+' <small class="muted">· '+state.lang.toUpperCase()+'</small></p>'+field(value[state.lang]??"",[...path,state.lang],typeof value[state.lang]==="object"?"Содержание":label,depth+1,rich)+rest.map(k=>field(value[k],[...path,k],labelFor(k),depth+1)).join("")+'</div>';
      }
      const fields=Object.entries(value).map(([k,v])=>field(v,[...path,k],labelFor(k),depth+1)).join("");
      return depth===0?fields:'<details class="nested-group" '+(depth<2?"open":"")+'><summary>'+esc(label)+'</summary><div class="nested-fields">'+fields+'</div></details>';
    }
    const readonly=["id","kind","serviceId","targetId"].includes(key),number=typeof value==="number",text=String(value??""),hint=key==="id"?"Служебный идентификатор сохраняет связи материалов.":key==="slug"?"Латинские буквы, цифры и дефисы, например sample-requirements.":"";
    let control="";
    if(key==="status")control='<select id="'+id+'" data-path="'+binding+'"><option value="published" '+(text==="published"?"selected":"")+'>Опубликовано</option><option value="draft" '+(text==="draft"?"selected":"")+'>Черновик</option></select>';
    else if(key==="target")control='<select id="'+id+'" data-path="'+binding+'"><option value="_self" '+(text!=="_blank"?"selected":"")+'>В текущей вкладке</option><option value="_blank" '+(text==="_blank"?"selected":"")+'>В новой вкладке</option></select>';
    else if(key==="page"&&path[0]==="sections")control='<select id="'+id+'" data-path="'+binding+'">'+(state.content.pages||[]).map(page=>'<option value="'+esc(page.id)+'" '+(text===page.id?"selected":"")+'>'+esc(local(page.title)||page.slug||page.id)+'</option>').join("")+'</select>';
    else if(key==="category")control='<select id="'+id+'" data-path="'+binding+'">'+Object.entries(state.content.categories?.ru||{}).map(([cat,name])=>'<option value="'+esc(cat)+'" '+(text===cat?"selected":"")+'>'+esc(state.content.categories?.[state.lang]?.[cat]||name)+'</option>').join("")+'</select>';
    else if(key==="level")control='<select id="'+id+'" data-path="'+binding+'" data-value-type="number"><option value="2" '+(Number(value)===2?"selected":"")+'>H2 — заголовок раздела</option><option value="3" '+(Number(value)===3?"selected":"")+'>H3 — подзаголовок</option></select>';
    else if(key==="type"&&path.includes("blocks"))control='<input id="'+id+'" value="'+esc(text)+'" readonly>';
    else {
      const mediaKey=/^(src|photo|logo|logoFull|logoMark|pricePdf)$/.test(key)||Object.hasOwn(siteImageLabels,key),urlKey=mediaKey||/^(url|href|videoUrl|limsUrl|mapUrl|sourceUrl)$/.test(key);
      const multiline=!readonly&&!urlKey&&!number&&(rich||path.includes("seoDescription")||(path.includes("faqs")||path.includes("faq"))&&key==="1"||path[0]==="assistant"&&path.includes("knowledge")&&path.includes("text")||path.includes("blocks")&&path.includes("text")||text.length>100||/\n/.test(text)||/^(text|body|lead|desc|description|overview|result|requirements|note|caption|qualityText|ctaText|equipmentIntro)$/.test(key));
      if(multiline) {
        const formatted=!!rich||path.includes("blocks")&&path.includes("text");
        control=(formatted?'<div class="format-toolbar" data-format-for="'+id+'"><button type="button" data-action="format" data-format="strong" data-field="'+id+'" aria-label="Полужирный"><b>B</b></button><button type="button" data-action="format" data-format="em" data-field="'+id+'" aria-label="Курсив"><i>I</i></button><button type="button" data-action="format" data-format="p" data-field="'+id+'">¶</button><button type="button" data-action="format" data-format="br" data-field="'+id+'">↵</button><button type="button" data-action="format" data-format="a" data-field="'+id+'">Ссылка</button><button type="button" class="preview-toggle" data-action="preview" data-field="'+id+'">Предпросмотр</button></div>':"")+'<textarea id="'+id+'" data-path="'+binding+'" rows="'+(text.length>400?6:3)+'">'+esc(text)+'</textarea>';
      } else if(mediaKey)control='<div class="image-field-row"><input id="'+id+'" value="'+esc(text)+'" data-path="'+binding+'" placeholder="/uploads/файл"><button type="button" class="button small" data-action="pick-media" data-path="'+binding+'">Выбрать файл</button></div>'+(safeUrl(text,true)&&!/\.(pdf|docx?|xlsx?|zip)(?:[?#]|$)/i.test(text)?'<img class="field-image-preview" src="'+esc(safeUrl(text,true))+'" alt="">':"");
      else control='<input id="'+id+'" '+(number?'type="number" step="any" data-value-type="number"':key==="email"?'type="email"':'type="text"')+' value="'+esc(text)+'" data-path="'+binding+'" '+(readonly?"readonly":"")+' '+(key==="slug"?'pattern="[a-z0-9][a-z0-9-]*"':"")+'>';
      if(urlKey&&!mediaKey&&key!=="sourceUrl")control+='<div class="field-tools"><button type="button" class="text-button" data-action="pick-media" data-path="'+binding+'">Выбрать файл из медиатеки</button></div>';
    }
    return '<div class="editor-field"><label for="'+id+'"><span class="field-name"><span>'+esc(label)+'</span></span>'+control+(hint?'<small>'+hint+'</small>':"")+'</label></div>';
  }
  field.counter=0;
  function arrayField(value,path,label,depth) {
    const binding=pathAttr(path),key=String(path[path.length-1]),block=key==="blocks";
    const inner=value.map((item,index)=>'<div class="repeater-item"><div class="repeater-heading"><span>'+esc(Array.isArray(item)&&path.includes("faqs")?(index===0?"Вопрос":"Ответ"):(item&&typeof item==="object"?(local(item.title)||item.type||"Пункт")+" "+(index+1):"Пункт "+(index+1)))+'</span><div class="row-actions"><button type="button" data-action="array-move" data-path="'+binding+'" data-index="'+index+'" data-direction="-1" aria-label="Поднять пункт" '+(index===0?"disabled":"")+'>↑</button><button type="button" data-action="array-move" data-path="'+binding+'" data-index="'+index+'" data-direction="1" aria-label="Опустить пункт" '+(index===value.length-1?"disabled":"")+'>↓</button><button type="button" data-action="array-remove" data-path="'+binding+'" data-index="'+index+'" aria-label="Удалить пункт">×</button></div></div><div class="repeater-fields">'+field(item,[...path,index],path.includes("faqs")?(index===0?"Вопрос":"Ответ"):"Содержание",depth+1,block)+'</div></div>').join("");
    return '<div class="editor-field"><p class="field-separator-label">'+esc(label)+'</p><div class="repeater">'+(inner||'<p class="repeater-empty">Пока нет пунктов.</p>')+'</div><div class="repeater-add">'+(block?'<select aria-label="Тип нового блока" data-block-select="'+esc(JSON.stringify(path))+'"><option value="text">Текст</option><option value="heading">Заголовок</option><option value="image">Изображение</option><option value="button">Кнопка</option><option value="list">Список</option><option value="quote">Цитата</option></select>':"")+'<button type="button" class="button small" data-action="array-add" data-path="'+binding+'">＋ '+(block?"Добавить блок":"Добавить пункт")+'</button></div></div>';
  }
  function blank(value,key) { if(key==="id")return uid("item");if(typeof value==="boolean")return true;if(typeof value==="number")return 0;if(typeof value==="string")return "";if(Array.isArray(value))return[];if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,blank(v,k)]));return""; }
  function blockTemplate(type) { const item={id:uid("block"),type,text:{ru:"",kg:"",en:""}};if(type==="heading")item.level=2;if(type==="image"){item.src="";item.alt={ru:"",kg:"",en:""};}if(type==="button")item.url="";if(type==="list")item.items=[{ru:"",kg:"",en:""}];return item; }
  function newItem() {
    const localized=(text)=>({ru:text||"",kg:"",en:""});
    const id=uid(state.view==="sections"?"cms":state.view==="services"?"service":"item");
    if(state.view==="assistantKnowledge")return{id,title:localized("Новый ответ"),text:localized(""),tags:"",status:"draft"};
    if(state.view==="pages")return{id,slug:"new-page-"+Date.now().toString(36),kind:"custom",title:localized("Новая страница"),description:localized(""),status:"draft",blocks:[]};
    if(state.view==="sections")return{id,page:state.sectionPage!=="all"?state.sectionPage:(state.content.pages.find(page=>page.kind==="home")?.id||"home"),title:localized("Новый раздел"),enabled:true,blocks:[]};
    if(state.view==="menus")return{id,label:localized("Новый пункт"),url:"/",target:"_self"};
    if(state.view==="services")return{id,icon:"flask",category:Object.keys(state.content.categories?.ru||{})[0]||"prep",name:localized("Новая услуга"),desc:localized(""),method:localized(""),samples:localized(""),requirements:localized(""),result:localized(""),material:localized(""),photo:"",status:"draft"};
    if(state.view==="priceEntries")return{id,category:Object.keys(state.content.categories?.ru||{})[0]||"prep",title:localized(""),code:"",detail:"",amount:"",detailLocalized:localized(""),amountLocalized:localized(""),status:"draft"};
    if(state.view==="faqs")return["",""];
    if(state.view==="documents")return{id,title:localized("Новый документ"),url:"",caption:localized("")};
    if(state.view==="partners")return{id,name:"Новый партнёр",logo:"",url:""};
    if(state.view==="equipment")return{id,type:"",model:"Новое оборудование",manufacturer:"",image:"",caption:localized(""),description:localized(""),showOnHome:true};
    if(state.view==="images")return{id,label:"Новое изображение",selector:"",src:"",alt:localized("")};
    return records()[0]?{...blank(records()[0]),id}:{id,title:localized("Новый материал")};
  }
  function ensurePriceLocales(item) {
    if(state.view!=="priceEntries")return;
    if(!item.detailLocalized)item.detailLocalized={ru:state.content.priceTranslations?.details?.[item.detail]?.ru||item.detail||"",kg:state.content.priceTranslations?.details?.[item.detail]?.kg||item.detail||"",en:item.detail||""};
    if(!item.amountLocalized)item.amountLocalized={ru:state.content.priceTranslations?.amounts?.[item.amount]?.ru||item.amount||"",kg:state.content.priceTranslations?.amounts?.[item.amount]?.kg||item.amount||"",en:item.amount||""};
  }
  function priceFields(item,path) {
    const fields=["title","code","category","detailLocalized"].map(key=>field(item[key],[...path,key],labelFor(key),0));
    const amounts=item.amountLocalized;
    const common=langs.every(lang=>amounts[lang]===amounts.en);
    if(common&&!state.localPrice) {
      fields.push('<div class="editor-field"><label>Стоимость для всех языков<input data-shared-amount value="'+esc(amounts.en)+'" placeholder="USD 12.50"></label><button type="button" class="text-button" data-action="translate-price">Указать условия по языкам</button></div>');
    } else {
      fields.push(field(amounts,[...path,"amountLocalized"],labelFor("amountLocalized"),0));
      fields.push('<button type="button" class="text-button" data-action="same-price">Применить эту стоимость ко всем языкам</button>');
    }
    return fields.join("");
  }
  function addRecord() {
    if(state.view==="faqs"&&state.faqService){
      const detail=state.content.serviceContent[state.faqService]??={};
      detail[state.lang]??={};
    }
    let list=read(collectionPath());if(!Array.isArray(list)){write(collectionPath(),[]);list=read(collectionPath());}
    const item=newItem();state.localPrice=false;list.push(item);
    if(state.view==="services") {
      state.content.serviceContent=state.content.serviceContent||{};
      const first=Object.values(state.content.serviceContent).find(v=>v&&v.ru);
      state.content.serviceContent[item.id]=first?blank(first):{ru:{lead:"",overviewTitle:"",overview:[],facts:[],methodsTitle:"",methods:[],sampleTags:[],requirements:[],result:"",note:"",faq:[]},kg:{},en:{}};
      if(first)state.content.serviceContent[item.id].sourceUrl="";
      attachServicePage(item);
    }
    state.item=list.length-1;ensurePriceLocales(item);setDirty();drawNav();render();
  }
  function attachServicePage(service,sourceServiceId) {
    const sourcePage=state.content.pages.find(page=>page.kind==="service"&&page.serviceId===(sourceServiceId||""))||state.content.pages.find(page=>page.kind==="service");
    let templates=sourcePage?(state.content.sections||[]).filter(section=>section.page===sourcePage.id):[];
    if(!templates.length)templates=[["detail-overview","Описание"],["detail-methods","Методы"],["detail-samples","Образцы"],["detail-result","Результат"],["detail-pricing","Стоимость"],["detail-faq","Вопросы"],["detail-next","Запрос КП"],["detail-related","Другие услуги"]].map(([targetId,title])=>({targetId,title,enabled:true,blocks:[]}));
    const page={id:uid("page"),slug:service.id,kind:"service",serviceId:service.id,title:clone(service.name),description:clone(service.desc),status:service.status||"draft",blocks:[]};
    state.content.pages.push(page);state.content.sections=state.content.sections||[];
    state.content.sections.push(...templates.map(template=>({...clone(template),id:uid("section"),page:page.id,targetId:template.targetId||template.id,blocks:(template.blocks||[]).map(block=>({...clone(block),id:uid("block")}))})));
    return page;
  }
  function duplicateRecord(index) {
    const list=records(),original=list[index];if(!original)return;
    const item=clone(original);
    if(!Array.isArray(item)) {
      const oldId=item.id;item.id=uid(state.view==="sections"?"cms":"item");if(item.slug)item.slug+="-copy-"+Date.now().toString(36);
      const name=item.title||item.name||item.label;if(typeof name==="string"){if(item.title)item.title+=" — копия";else if(item.name)item.name+=" — копия";else item.label+=" — копия";}else if(name?.ru)name.ru+=" — копия";
      if(item.status||publicationViews.has(state.view))item.status="draft";
      if(state.view==="pages"&&item.kind!=="custom"){item.kind="custom";delete item.serviceId;item.slug="new-page-"+Date.now().toString(36);}
      if(state.view==="sections"){delete item.targetId;if(typeof item.title==="string")item.title={ru:item.title,kg:"",en:""};}
      if(state.view==="services") {state.content.serviceContent[item.id]=clone(state.content.serviceContent[oldId]||{});attachServicePage(item,oldId);}
      if(item.blocks)item.blocks.forEach(block=>block.id=uid("block"));
    }
    list.splice(index+1,0,item);state.item=index+1;state.localPrice=false;ensurePriceLocales(item);setDirty();drawNav();render();toast("Копия создана. Сохраните изменения после редактирования.");
  }
  function deleteRecord(index) {
    const list=records(),item=list[index];if(!item)return;
    const linkedService=state.view==="pages"&&item.kind==="service";
    if(!confirm("Удалить «"+recordName(item,index)+"»?"+(state.view==="services"?" Будет также удалена связанная страница услуги и её разделы.":linkedService?" Будет также удалена связанная услуга, её содержание и разделы.":"")+" Удаление вступит в силу после сохранения. Предыдущую сохранённую версию можно восстановить в истории."))return;
    if(state.view==="services"||linkedService){
      const serviceId=linkedService?item.serviceId:item.id,pageIds=state.content.pages.filter(page=>page.kind==="service"&&page.serviceId===serviceId).map(page=>page.id);
      delete state.content.serviceContent?.[serviceId];state.content.pages=state.content.pages.filter(page=>!(page.kind==="service"&&page.serviceId===serviceId));state.content.sections=state.content.sections.filter(section=>!pageIds.includes(section.page));
      if(linkedService)state.content.services=state.content.services.filter(service=>service.id!==serviceId);else list.splice(index,1);
    }else{if(state.view==="pages")state.content.sections=state.content.sections.filter(section=>section.page!==item.id);list.splice(index,1);}
    state.item=null;setDirty();drawNav();render();
  }
  function templateForArray(path,list) {
    const key=String(path[path.length-1]);
    if(path[0]==="processSteps"||path[0]==="faqs")return["",""];
    if(key==="methods")return{title:"",text:""};
    if(key==="facts"||key==="faq"||key==="history"||key==="capabilities")return["",""];
    if(key==="timeline")return["","",""];
    if(key==="items")return{ru:"",kg:"",en:""};
    if(list.length)return blank(list[0]);
    return"";
  }
  function richPreview(value) {
    const doc=new DOMParser().parseFromString(String(value),"text/html");
    const allowed=new Set(["P","BR","STRONG","B","EM","I","UL","OL","LI","A","H2","H3","BLOCKQUOTE"]);
    for(const node of [...doc.body.querySelectorAll("*")]) {
      if(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","SVG","MATH","FORM","INPUT","BUTTON","IMG","LINK","META"].includes(node.tagName)){node.remove();continue;}
      if(!allowed.has(node.tagName)){node.replaceWith(...node.childNodes);continue;}
      const href=node.tagName==="A"?safeUrl(node.getAttribute("href"),false):"";
      for(const attr of [...node.attributes])node.removeAttribute(attr.name);
      if(href){node.setAttribute("href",href);node.setAttribute("target","_blank");node.setAttribute("rel","noopener noreferrer");}
    }
    return doc.body.innerHTML;
  }
  async function loadMedia(dialog) {
    try { const result=await api("/api/admin/media");state.media=result.media||[];const target=dialog?$("#media-dialog-content"):$("#media-workspace");if(target)target.innerHTML=mediaView(dialog); }
    catch(error){const target=dialog?$("#media-dialog-content"):$("#media-workspace");if(target)target.innerHTML='<p class="global-error">'+esc(error.message)+'</p>';}
  }
  function mediaView(dialog) {
    const imageOnly = dialog && Object.hasOwn(siteImageLabels,state.mediaPath?.at(-1));
    const files = imageOnly ? state.media.filter(file => /^image\/(jpeg|png|webp)$/.test(file.mime)) : state.media;
    const accept = "image/jpeg,image/png,image/webp" + (imageOnly ? "" : ",application/pdf");
    return '<div class="upload-box"><div><h3>Добавить файл</h3><p>JPG, PNG, WebP'+(imageOnly?"":" или PDF")+' · до 10 МБ</p></div><input type="file" accept="'+accept+'" data-media-upload="'+(dialog?"dialog":"workspace")+'" aria-label="Загрузить файл"></div><div class="media-toolbar"><p class="toolbar-note">Файлов: '+files.length+'</p><input class="search-input" type="search" data-media-search placeholder="Поиск по имени файла…" aria-label="Поиск файлов"></div>'+(files.length?'<div class="media-grid">'+files.map(file=>{
      const url=safeUrl(file.url,true),image=/^image\//.test(file.mime),alt=local(file.alt)||"";
      return '<article class="media-card" data-media-card data-search="'+esc((file.filename+" "+alt).toLocaleLowerCase("ru"))+'"><div class="media-visual">'+(image&&url?'<img src="'+esc(url)+'" alt="'+esc(alt)+'" loading="lazy">':'<span class="file-badge">PDF</span>')+'</div><div class="media-info"><strong>'+esc(file.filename)+'</strong><small>'+esc(file.mime)+' · '+formatBytes(file.size)+'</small><label>Описание / alt<input type="text" value="'+esc(alt)+'" data-media-alt="'+esc(file.id)+'" maxlength="500"></label><div class="row-actions">'+(dialog?'<button type="button" data-action="select-media" data-id="'+esc(file.id)+'">Выбрать</button>':"")+'<button type="button" data-action="save-media-alt" data-id="'+esc(file.id)+'">Сохранить alt</button><button type="button" data-action="copy-media" data-id="'+esc(file.id)+'">Ссылка</button><button type="button" data-action="delete-media" data-id="'+esc(file.id)+'">Удалить</button></div><p class="media-url">'+esc(file.url)+'</p></div></article>';
    }).join("")+'</div>':'<div class="empty-state"><h3>'+ (imageOnly?"Нет подходящих изображений":"Медиатека пока пуста") +'</h3><p>Загрузите нужный файл, затем выберите его в редакторе.</p></div>');
  }
  function formatBytes(size) { return Number(size)>=1048576?(Number(size)/1048576).toFixed(1)+" МБ":Math.max(1,Math.round(Number(size)/1024))+" КБ"; }
  function displayDate(value) { const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString("ru-RU",{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}):"Дата не указана"; }
  const quoteInboxPath = "/api/admin/quote-requests";
  const quoteUnits = {
    sample:{one:"проба",few:"пробы",many:"проб"},test:{one:"испытание",few:"испытания",many:"испытаний"},
    batch:{one:"партия",few:"партии",many:"партий"},kg:"кг",hour:"ч"
  };
  const quotePlural = new Intl.PluralRules("ru");
  function quoteVolume(item) {
    const unit=quoteUnits[item.unit];
    const label=typeof unit==="string" ? unit : unit?.[quotePlural.select(item.quantity)] || item.unit;
    return Number(item.quantity).toLocaleString("ru-RU")+" "+label;
  }
  const quoteDelivery = {pending:"Ожидает отправки",sent:"Принято почтовым сервером",partial:"Часть адресов отклонена почтовым сервером",failed:"Письмо не доставлено"};
  const quoteStages = {new:"Новый запрос",in_progress:"В работе",proposal_sent:"КП отправлено",closed:"Завершено"};
  const quoteDate = new Intl.DateTimeFormat("ru-RU",{timeZone:"Asia/Bishkek",dateStyle:"short",timeStyle:"short"});

  const journalPath = "/api/admin/inquiries";
  const journalStatuses = quoteStages;
  const journalTypes = {quote:"Заявка на КП", chat:"Чат со специалистом", email:"Оффлайн-обращение"};
  const journalChannels = {phone:"Телефон", email:"Электронная почта", chat:"Чат", proposal:"Коммерческое предложение"};
  const journalEvents = {received:"Обращение получено", assigned:"Изменён ответственный", claimed:"Сотрудник принял обращение",  status_changed:"Изменён статус", responded:"Ответ сотрудника", proposal_sent:"КП отправлено", closed:"Обращение завершено"};
  function journalOptions(entries, selected) {
    return entries.map(([value, label]) => '<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(label)+'</option>').join("");
  }
  function journalTime(value) {
    const date = value && new Date(value);
    return date && Number.isFinite(date.getTime()) ? '<time datetime="'+esc(value)+'">'+esc(quoteDate.format(date))+'</time>' : "—";
  }
  function journalDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "—";
    if (seconds < 60) return Math.round(seconds)+" с";
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (!hours) return minutes+" мин";
    if (hours < 24) return hours+" ч "+(minutes % 60)+" мин";
    return Math.floor(hours / 24)+" д "+(hours % 24)+" ч";
  }
  function journalLocalTime(iso) {
    const instant = Date.parse(iso);
    return Number.isFinite(instant) ? new Date(instant+6*60*60*1000).toISOString().slice(0,19) : "";
  }
  function journalTag(status) {
    const key = Object.hasOwn(journalStatuses,status) ? status : "";
    return '<span class="journal-status journal-status-'+key+'">'+esc(journalStatuses[key] || "—")+'</span>';
  }
  function journalOwners(owners, current) {
    const pairs = owners.map(owner => [owner.id, owner.name]);
    if (current && !owners.some(owner=>owner.id===current.id)) pairs.push([current.id,current.name]);
    return pairs;
  }
  function openJournal() {
    if (!isAdmin()) return;
    const journal = state.journal ||= {page:1, q:"", type:"", status:"", ownerId:"", from:"", to:"", owners:[]};
    const workspace = $("#workspace");
    workspace.innerHTML = '<section class="panel journal-panel"><form data-journal-form="filter" class="journal-filters" aria-label="Поиск и фильтры журнала">'+
      '<label>Поиск<input type="search" name="q" maxlength="200" placeholder="Клиент, номер КП, email" value="'+esc(journal.q)+'"></label>'+
      '<label>Статус<select name="status">'+journalOptions([["","Все статусы"],...Object.entries(journalStatuses)],journal.status)+'</select></label>'+
      '<label>Канал<select name="type">'+journalOptions([["","Все каналы"],...Object.entries(journalTypes)],journal.type)+'</select></label>'+
      '<label>Ответственный<select name="ownerId"></select></label>'+
      '<fieldset class="journal-period"><legend>Дата поступления по Бишкеку</legend><label>С даты<input type="date" name="from" value="'+esc(journal.from)+'"></label><label>По дату<input type="date" name="to" value="'+esc(journal.to)+'"></label></fieldset>'+
      '<p class="form-message error" id="journal-period-error" hidden role="alert"></p>'+
      '<div class="journal-controls"><button type="submit" class="button primary">Применить</button><button type="button" class="button" data-action="journal-reset">Сбросить</button></div></form>'+
      '<div id="journal-results" aria-busy="true"></div></section>';
    updateJournalOwnerFilter(journal);
    loadJournalList();
  }
  function updateJournalOwnerFilter(journal) {
    const select = $('[data-journal-form="filter"] select[name="ownerId"]');
    if (!select) return;
    const selected = select.options.length ? select.value : journal.ownerId;
    const pairs = [["","Все сотрудники"],["unassigned","Без ответственного"],...journalOwners(journal.owners)];
    if (selected && !pairs.some(([id]) => id===selected)) pairs.push([selected,"Ранее назначенный сотрудник"]);
    select.innerHTML = journalOptions(pairs,selected);
  }
  function journalTable(rows) {
    if (!rows.length) return '<p class="journal-empty">По выбранным условиям обращений нет.</p>';
    const headings = ["Обращение","Клиент","Статус","Ответственный","Поступило","Первый ответ"];
    const cell = (index, body) => '<td data-heading="'+headings[index]+'">'+body+'</td>';
    return '<table class="journal-table"><caption class="sr-only">Найденные обращения</caption><thead><tr>'+headings.map(h=>'<th scope="col">'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>{
      const title = row.reference || row.subject || journalTypes[row.type] || "Обращение";
      const subtitle = row.reference && row.subject ? row.subject : journalTypes[row.type];
      const contact = row.company || row.person || row.email || row.phone || "—";
      const contactLine = row.company && row.person ? row.person : row.email!==contact ? row.email : "";
      return '<tr>'+cell(0,'<button class="journal-record-link" type="button" data-action="journal-open" data-id="'+esc(row.id)+'">'+esc(title)+'</button><small>'+esc(subtitle)+'</small>')+
        cell(1,esc(contact)+(contactLine?'<small>'+esc(contactLine)+'</small>':""))+cell(2,journalTag(row.status))+
        cell(3,esc(row.owner?.name || "Не назначен"))+cell(4,journalTime(row.receivedAt))+
        cell(5,row.firstResponseAt?journalTime(row.firstResponseAt)+'<small>Через '+esc(journalDuration(row.responseSeconds))+'</small>':'<span class="muted">Ответ не зафиксирован</span>')+'</tr>';
    }).join("")+'</tbody></table>';
  }
  function journalMetrics(metrics) {
    if (!metrics) return "";
    const cards = [
      ["Получили ответ", metrics.answered], ["Без первого ответа", metrics.awaitingFirstReply],
      ["Медиана до ответа", journalDuration(metrics.medianResponseSeconds)], ["Среднее до ответа", journalDuration(metrics.averageResponseSeconds)]
    ];
    return '<section class="journal-metrics" aria-label="Скорость ответа по всем найденным обращениям">'+cards.map(([label,value])=>'<div><span>'+label+'</span><strong>'+esc(value ?? "—")+'</strong></div>').join("")+'</section>';
  }
  async function loadJournalList() {
    const journal = state.journal, host = $("#journal-results");
    if (!host || !journal || !isAdmin()) return;
    const request = journal.listRequest = (journal.listRequest || 0) + 1;
    host.setAttribute("aria-busy","true");
    host.innerHTML = '<p role="status">Загружаем журнал…</p>';
    const query = new URLSearchParams({page:String(journal.page)});
    for (const key of ["q","type","status","ownerId","from","to"]) if (journal[key]) query.set(key,journal[key]);
    try {
      const result = await api(journalPath+"?"+query);
      if (!host.isConnected || request!==journal.listRequest) return;
      journal.page = result.page;
      journal.owners = result.owners || [];
      updateJournalOwnerFilter(journal);
      const pages = Math.max(1,Math.ceil(result.total/result.pageSize));
      if (journal.page>pages) { journal.page=pages; return loadJournalList(); }
      const pager = pages<2 ? "" : '<nav aria-label="Страницы журнала" class="quote-inbox-pages"><button type="button" class="button" data-action="journal-page" data-page="'+(result.page-1)+'" '+(result.page<=1?'disabled':'')+'>Назад</button><span>'+result.page+' / '+pages+'</span><button type="button" class="button" data-action="journal-page" data-page="'+(result.page+1)+'" '+(result.page>=pages?'disabled':'')+'>Далее</button></nav>';
      host.innerHTML = journalMetrics(result.metrics)+'<div class="journal-results-heading"><h2>Обращения · '+esc(result.total)+'</h2><button type="button" class="button small" data-action="journal-refresh">Обновить</button></div>'+
        '<p class="muted">Время указано по Бишкеку. Показатели учитывают все обращения по выбранным фильтрам.</p>'+journalTable(result.items)+pager;
    } catch (error) {
      if (host.isConnected && request===journal.listRequest) host.innerHTML='<p role="alert">'+esc(error.message)+'</p><button type="button" class="button" data-action="journal-refresh">Повторить</button>';
    } finally { if (host.isConnected && request===journal.listRequest) host.setAttribute("aria-busy","false"); }
  }

  function journalHistory(item,history) {
    if (!history.length) return '<p class="muted">Событий пока нет.</p>';
    const firstReply = history.find(event => event.action==="responded" && event.at===item.firstResponseAt);
    return '<ol class="journal-history">'+history.map(event=>{
      const details = [];
      if (event.status && journalStatuses[event.status]) details.push("Статус · "+journalStatuses[event.status]);
      if (Object.hasOwn(event,"owner")) details.push(event.owner ? "Ответственный · "+event.owner.name : "Назначение снято");
      if (journalChannels[event.channel]) details.push("Канал · "+journalChannels[event.channel]);
      if (event.actor) details.push("Сотрудник · "+event.actor);
      const late = event.recordedAt && Math.abs(Date.parse(event.recordedAt)-Date.parse(event.at))>=60000;
      const title = event===firstReply ? "Первый ответ" : (journalEvents[event.action] || "Изменение обращения");
      return '<li>'+journalTime(event.at)+'<div><strong>'+esc(title)+'</strong>'+details.map(detail=>'<small>'+esc(detail)+'</small>').join("")+
        (late?'<small>Внесено '+journalTime(event.recordedAt)+'</small>':"")+'</div></li>';
    }).join("")+'</ol>';
  }
  function journalDetail(item,owners,history) {
    const contact = [item.company,item.person,item.email,item.phone].filter(Boolean).map(esc).join("<br>");
    const fields = [
      ["Канал",esc(journalTypes[item.type] || "—")],["Клиент",contact || "—"],
      ["Поступило",journalTime(item.receivedAt)],["Первый ответ",journalTime(item.firstResponseAt)],
      ["Время до первого ответа",esc(journalDuration(item.responseSeconds))],["Канал первого ответа",esc(journalChannels[item.firstResponseChannel] || "—")],
      ["КП отправлено",journalTime(item.quotedAt)],["Завершено",journalTime(item.completedAt)]
    ];
    const ownerOptions = [["","Без ответственного"],...journalOwners(owners,item.owner)];
    const source = (item.reference?'<button type="button" class="button small" data-action="journal-quote" data-id="'+esc(item.reference)+'">Открыть заявку на КП</button>':"")+
      (item.conversationId?'<button type="button" class="button small" data-action="journal-chat" data-id="'+esc(item.conversationId)+'">Открыть диалог</button>':"");
    const responseForm = item.firstResponseAt ? "" : '<form data-journal-form="response" class="journal-editor"><h3>Ответ вне сайта</h3><p class="muted">После разговора с клиентом или отправки письма зафиксируйте время первого ответа.</p>'+
      '<label>Канал ответа<select name="firstResponseChannel" required><option value="">Выберите канал</option><option value="phone">Телефон</option><option value="email">Электронная почта</option></select></label>'+
      '<label>Фактическое время ответа (Бишкек)<input type="datetime-local" name="respondedAt" step="1" min="'+esc(journalLocalTime(item.receivedAt))+'" aria-describedby="journal-response-time-hint"></label>'+
      '<small class="muted" id="journal-response-time-hint">Оставьте поле пустым, чтобы записать текущее время.</small>'+
      '<button type="submit" class="button">Зафиксировать ответ</button></form>';
    const events = journalHistory(item,history);
    return '<button type="button" class="button small" data-action="journal-list">← К журналу</button>'+
      '<section class="panel journal-panel journal-detail"><header class="journal-results-heading"><h2 tabindex="-1">'+esc(item.reference || item.subject || journalTypes[item.type])+'</h2>'+journalTag(item.status)+'</header>'+
      (item.subject && item.reference ? '<p>'+esc(item.subject)+'</p>':"")+'<dl class="journal-facts">'+fields.map(([label,html])=>'<div><dt>'+label+'</dt><dd>'+html+'</dd></div>').join("")+'</dl>'+
      '<div class="journal-controls">'+source+'</div></section>'+
      '<section class="panel journal-panel"><form data-journal-form="edit" class="journal-editor"><h3>Обработка обращения</h3>'+
      '<label>Ответственный<select name="ownerId">'+journalOptions(ownerOptions,item.owner?.id || "")+'</select></label>'+
      '<label>Статус<select name="status">'+journalOptions(Object.entries(journalStatuses),item.status)+'</select></label>'+
      '<button type="submit" class="button primary">Сохранить изменения</button></form>'+responseForm+'</section>'+
      '<section class="panel journal-panel"><h3>История обращения</h3>'+events+'</section>';
  }
  async function loadJournalRecord(id,notice="",conflict=false) {
    if (!isAdmin() || state.view!=="inquiries") return;
    const journal = state.journal;
    const host = document.createElement("div");
    host.id = "journal-detail";
    host.innerHTML = '<p role="status">Загружаем обращение…</p>';
    $("#workspace").replaceChildren(host);
    journal.item = null;
    try {
      const result = await api(journalPath+"/"+encodeURIComponent(id));
      if (!host.isConnected) return;
      journal.item = result.item;
      journal.owners = result.owners || [];
      host.innerHTML = (notice?'<p class="journal-notice" role="'+(conflict?'alert':'status')+'">'+esc(notice)+'</p>':"")+
        journalDetail(result.item,journal.owners,result.history || []);
      host.querySelector("h2").focus({preventScroll:true});
    } catch (error) {
      if (host.isConnected) host.innerHTML='<p role="alert">'+esc(error.message)+'</p><button type="button" class="button" data-action="journal-list">Вернуться к журналу</button>';
    }
  }
  async function submitJournal(form) {
    const journal = state.journal;
    if (form.dataset.journalForm==="filter") {
      const values = new FormData(form);
      const dateError = form.querySelector("#journal-period-error");
      if (values.get("from") && values.get("to") && values.get("from")>values.get("to")) {
        dateError.textContent = "Конечная дата должна совпадать с начальной датой или быть позже.";
        dateError.hidden = false; form.elements.to.focus(); return;
      }
      dateError.hidden = true;
      for (const key of ["q","status","type","ownerId","from","to"]) journal[key] = String(values.get(key) || "").trim();
      journal.page = 1;
      return loadJournalList();
    }
    const item = journal.item;
    const host = form.closest("#journal-detail");
    if (!item || !host || host.getAttribute("aria-busy")==="true") return;
    const body = {revision:item.revision};
    if (form.dataset.journalForm==="response") {
      const channel = form.elements.firstResponseChannel.value;
      if (!["phone","email"].includes(channel) || item.firstResponseAt) return;
      const confirmText = channel==="phone" ? "Вы уже ответили клиенту по телефону?" : "Вы уже отправили клиенту ответ по электронной почте?";
      const localTime = form.elements.respondedAt.value;
      const instant = localTime ? new Date(localTime+"+06:00") : null;
      if (instant && !Number.isFinite(instant.getTime())) { toast("Проверьте дату и время ответа.",true); return; }
      const timeText = instant ? " Время ответа по Бишкеку — "+quoteDate.format(instant)+"." : " В журнал будет записано текущее время.";
      if (!confirm(confirmText+timeText)) return;
      body.firstResponseChannel = channel;
      if (instant) body.respondedAt = instant.toISOString();
    } else {
      const status = form.elements.status.value, ownerId = form.elements.ownerId.value || null;
      if (ownerId!==(item.owner?.id || null)) body.ownerId = ownerId;
      if (status!==item.status) body.status = status;
      if (!Object.hasOwn(body,"ownerId") && !body.status) { toast("Изменений нет."); return; }
      if (body.status==="proposal_sent" && !confirm("Подтвердите, что коммерческое предложение уже отправлено клиенту.")) return;
    }
    host.setAttribute("aria-busy","true");
    const controls = Array.from(host.querySelectorAll("form input, form select, form button"));
    controls.forEach(control=>{control.disabled=true;});
    try {
      await api(journalPath+"/"+encodeURIComponent(item.id),{method:"PATCH",body});
      if (host.isConnected) await loadJournalRecord(item.id,body.firstResponseChannel?"Первый ответ зафиксирован.":"Изменения сохранены.");
    } catch (error) {
      if (!host.isConnected) return;
      if (error.status===409 && error.code==="inquiry_conflict") {
        await loadJournalRecord(item.id,"Обращение изменил другой сотрудник. Показаны актуальные данные. Проверьте их и повторите нужную правку.",true);
      } else if (error.code==="owner_invalid") {
        await loadJournalRecord(item.id,"Сотрудник больше недоступен для назначения. Выберите другого ответственного.",true);
      } else if (error.code==="inquiry_response_time_invalid") {
        toast("Время ответа должно быть между поступлением обращения и текущим временем по Бишкеку.",true);
        form.elements.respondedAt?.focus();
      } else throw error;
    } finally {
      if (host.isConnected) { host.setAttribute("aria-busy","false"); controls.forEach(control=>{control.disabled=false;}); }
    }
  }
  function journalAction(action,button) {
    switch(action) {
      case "journal-list": return openJournal();
      case "journal-refresh": return loadJournalList();
      case "journal-reset": state.journal=null; return openJournal();
      case "journal-page": state.journal.page=Number(button.dataset.page); return loadJournalList();
      case "journal-open": return loadJournalRecord(button.dataset.id);
      case "journal-quote": return navigate("quoteRequests",button.dataset.id);
      case "journal-chat": return navigate("assistantInbox",button.dataset.id);
    }
  }

  function quoteListMarkup(result) {
    const rows = result.requests.map(request => {
      const urgency = request.urgency==="urgent" ? '<span class="quote-priority">Срочно</span>' : "";
      return '<li><button type="button" class="quote-inbox-entry" data-action="quote-open" data-id="'+esc(request.reference)+'">'+
        '<span><strong>'+esc(request.company)+'</strong><span>'+esc(request.person)+'</span><small>'+esc(request.reference)+'</small></span>'+
        '<span>'+urgency+'<time datetime="'+esc(request.receivedAt)+'">'+esc(quoteDate.format(new Date(request.receivedAt)))+'</time>'+
        '<strong>'+esc(quoteStages[request.stage]||quoteStages.new)+'</strong>'+
        (["failed","partial"].includes(request.delivery)?'<small>'+esc(quoteDelivery[request.delivery])+'</small>':'')+'</span>'+
        '</button></li>';
    }).join("");
    const pages = Math.max(1, Math.ceil(result.total / 50));
    const pager = pages <= 1 ? "" : '<nav class="quote-inbox-pages" aria-label="Страницы заявок">'+
      '<button type="button" class="button" data-action="quote-page" data-page="'+(result.page-1)+'" '+(result.page<=1?"disabled":"")+'>Назад</button>'+
      '<span>'+result.page+' / '+pages+'</span><button type="button" class="button" data-action="quote-page" data-page="'+(result.page+1)+'" '+(result.page>=pages?"disabled":"")+'>Далее</button></nav>';
    return '<section class="panel"><div class="quote-inbox-heading"><h2>Входящие заявки · '+esc(result.total)+'</h2>'+
      '<div class="quote-controls"><button type="button" class="button" data-action="quote-routing">Получатели заявок</button>'+
      '<button type="button" class="button" data-action="quote-list">Обновить</button></div></div>'+
      (rows ? '<ul class="quote-inbox-list">'+rows+'</ul>' : '<p>Когда клиент отправит запрос на коммерческое предложение, он появится здесь.</p>')+
      pager+'</section>';
  }

  function quoteDetailMarkup(request) {
    const f = request.fields;
    const items = (f.quote_items || []).map(item =>
      '<li><span><strong>'+esc(item.title)+'</strong><small>'+esc([item.code,item.category].filter(Boolean).join(" · "))+'</small></span>'+
      '<span>'+esc(quoteVolume(item))+'</span></li>'
    ).join("");
    const details = [
      ["Контактное лицо",f.person],["Электронная почта",f.email],["Телефон",f.phone],["Страна",f.country],
      ["Язык заявки",({ru:"Русский",kg:"Кыргызча",en:"English"})[f.language]],
      ["Тип образцов",f.sample_type],["Всего образцов",f.sample_count],["Описание задачи",f.research],
      ["Предполагаемый метод",f.method],["Желаемая дата",f.deadline],["Дополнительные пожелания",f.comment],
      ["Уведомление сотрудникам",quoteDelivery[request.delivery]||request.delivery],
      ["Адреса сотрудников для этой заявки",(request.notifiedRecipients||[]).join(", ")],
      ["Отклонённые адреса",(request.rejectedRecipients||[]).join(", ")]
    ].filter(([,value])=>value).map(([name,value])=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(value)+'</dd></div>').join("");
    return '<button type="button" class="text-button" data-action="quote-list">← Все заявки</button>'+
      '<article class="editor-card quote-inbox-detail"><header><p class="muted">'+esc(request.reference)+' · '+esc(quoteDate.format(new Date(request.receivedAt)))+' (Бишкек)</p>'+
      '<h2>'+esc(f.company)+'</h2><p>'+ (f.urgency==="urgent"?'<strong class="quote-priority">Срочный запрос</strong>':'Обычный срок')+'</p></header>'+
      (items?'<h3>Запрошенные анализы</h3><ul class="quote-inbox-items">'+items+'</ul>':'')+
      '<dl>'+details+'</dl>'+
      (request.attachment?'<a class="button" download href="'+quoteInboxPath+'/'+encodeURIComponent(request.reference)+'/attachment">Скачать ТЗ · '+esc(request.attachment.filename)+'</a>':'')+
      '</article>'+quoteEditor(request.workflow,request.reference);
  }

  function recipientRow(row = { email:"",enabled:true }) {
    return '<div class="quote-recipient" data-recipient>'+
      '<label><input type="checkbox" data-enabled '+(row.enabled?'checked':'')+'> Получает письмо</label>'+
      '<input type="email" maxlength="254" required aria-label="Электронная почта получателя" placeholder="name@company.kg" value="'+esc(row.email)+'">'+
      '<button type="button" class="button small" data-action="quote-remove-address">Удалить</button></div>';
  }
  function quoteMailLink(record,reference) {
    const addresses=record.recipients.filter(row=>row.enabled).map(row=>row.email);
    if(!addresses.length)return "";
    const href="mailto:"+addresses.map(email=>encodeURIComponent(email).replace("%40","@")).join(",")+
      "?subject="+encodeURIComponent("Коммерческое предложение SAEL · "+reference);
    return '<a class="button" data-quote-draft href="'+esc(href)+'">Открыть письмо в почте</a>';
  }
  function quoteEditor(record,reference) {
    const heading=reference?"Обработка заявки":"Получатели заявок на КП";
    const stages=Object.entries(quoteStages).map(([key,name])=>'<option value="'+key+'" '+(record.stage===key?'selected':'')+'>'+esc(name)+'</option>').join("");
    const intro=reference?"Отметьте представителей клиента. Выбранные адреса попадут в поле «Кому» и будут видны всем получателям письма.":"Отметьте сотрудников SAEL, которым будут приходить новые заявки и приложенные ТЗ.";
    return '<form class="editor-card quote-editor" data-quote-editor data-reference="'+esc(reference||"")+'" data-revision="'+esc(record.revision)+'" data-journal-revision="'+esc(record.journalRevision || "")+'">'+
      '<h2>'+heading+'</h2>'+
      (reference?'<label>Статус заявки<select name="stage">'+stages+'</select></label>'+
      '<label>Внутренняя заметка<textarea name="note" maxlength="3000" rows="3">'+esc(record.note)+'</textarea></label>':'')+
      '<fieldset><legend>'+(reference?'Получатели готового предложения':'Сотрудники для уведомлений')+'</legend><p>'+intro+'</p>'+
      '<div data-quote-addresses>'+record.recipients.map(recipientRow).join("")+'</div>'+
      '<button type="button" class="button small" data-action="quote-add-address">Добавить адрес</button></fieldset>'+
      (reference?'<p>Сохраните получателей, откройте письмо в почте, прикрепите предложение и отправьте. Затем выберите статус «КП отправлено» и сохраните заявку.</p>':'')+
      '<div class="quote-controls"><button type="submit" class="button primary">'+(reference?'Сохранить заявку':'Сохранить получателей')+'</button>'+
      (reference?quoteMailLink(record,reference):'')+'</div>'+
      '<p role="status" data-quote-message></p>'+
      (record.updatedAt?'<small>Изменил(а) '+esc(record.updatedBy)+' · '+esc(quoteDate.format(new Date(record.updatedAt)))+' (Бишкек)</small>':'')+'</form>';
  }
  async function loadQuoteRouting() {
    const target=document.createElement("div");
    target.textContent="Загружаем получателей…";
    $("#workspace").replaceChildren(target);
    try {
      const record=await api(quoteInboxPath+"/routing");
      if(!target.isConnected)return;
      target.innerHTML='<button type="button" class="text-button" data-action="quote-list">← Все заявки</button>'+quoteEditor(record);
      target.querySelector("h2").tabIndex=-1;
      target.querySelector("h2").focus({preventScroll:true});
    } catch(error) {
      if(target.isConnected)target.innerHTML='<p role="alert">'+esc(error.message)+'</p><button type="button" class="button" data-action="quote-list">Вернуться к списку</button>';
    }
  }
  function quoteEdited(form) {
    form.querySelector("[data-quote-draft]")?.setAttribute("hidden","");
    form.querySelector("[data-quote-message]").textContent="Есть несохранённые изменения.";
  }
  async function saveQuoteEditor(form) {
    if(form.dataset.saving)return;
    const reference=form.dataset.reference, message=form.querySelector("[data-quote-message]");
    const recipients=Array.from(form.querySelectorAll("[data-recipient]"),row=>({
      email:row.querySelector('[type="email"]').value.trim(),enabled:row.querySelector("[data-enabled]").checked
    }));
    const payload={revision:Number(form.dataset.revision),recipients};
    if(reference){payload.stage=form.elements.stage.value;payload.note=form.elements.note.value;if(form.dataset.journalRevision)payload.journalRevision=form.dataset.journalRevision;}
    form.dataset.saving="true";
    const controls=Array.from(form.querySelectorAll("input,button,textarea,select"));
    controls.forEach(control=>control.disabled=true);
    try {
      const record=await api(quoteInboxPath+(reference?"/"+encodeURIComponent(reference)+"/workflow":"/routing"),{method:"POST",body:payload});
      if(!form.isConnected)return;
      form.outerHTML=quoteEditor(record,reference);
      toast("Изменения сохранены.");
    } catch(error) {
      const errors={quote_recipient_count:"Допускается до 20 адресов.",quote_recipient_invalid:"Проверьте адрес электронной почты в каждой строке.",
        quote_recipient_duplicate:"Один адрес указан дважды.",quote_recipient_required:"Отметьте хотя бы одного получателя заявок.",
        inquiry_conflict:"Карточка изменилась в журнале обращений. Скопируйте нужные правки и откройте заявку заново.",
        quote_revision_conflict:"Другой администратор уже сохранил изменения. Скопируйте нужные правки и откройте раздел заново."};
      message.textContent=errors[error.code]||error.message;
    } finally {
      delete form.dataset.saving;
      controls.forEach(control=>control.disabled=false);
    }
  }

  async function loadQuoteView(reference) {
    if(!isAdmin() || state.view!=="quoteRequests")return;
    const target = document.createElement("div");
    target.innerHTML='<p role="status">Загружаем '+(reference?"заявку":"список заявок")+'…</p>';
    $("#workspace").replaceChildren(target);
    try {
      const path = reference ? "/"+encodeURIComponent(reference) : "?page="+(state.quotePage||1);
      const result = await api(quoteInboxPath+path);
      if(!target.isConnected)return;
      target.innerHTML = reference ? quoteDetailMarkup(result.request) : quoteListMarkup(result);
      const title=target.querySelector("h2");
      title.tabIndex=-1;
      title.focus({preventScroll:true});
    } catch(error) {
      if(target.isConnected)target.innerHTML='<p role="alert">'+esc(error.message)+'</p><button type="button" class="button" data-action="quote-list">Вернуться к списку</button>';
    }
  }

  async function loadBackups() {
    try{
      const result=await api("/api/admin/backups");state.backups=result.backups||[];
      const target=$("#backups-workspace");if(!target)return;
      target.innerHTML='<div class="toolbar"><p class="toolbar-note">Автоматически сохраняются последние 10 версий содержимого.</p><div class="toolbar-right"><button type="button" class="button small" data-action="refresh-backups">Обновить историю</button><button type="button" class="button small" data-action="export">Скачать текущую копию</button></div></div><div class="inline-notice">Восстановление заменяет тексты, структуру и настройки сайта, создавая новую версию. Текущее сохранённое содержимое также попадёт в историю. Файлы медиатеки хранятся отдельно: для полной резервной копии используйте резервное копирование хостинга.</div>'+
      (state.backups.length?'<table class="collection-table"><thead><tr><th>Версия</th><th>Дата сохранения</th><th class="hide-mobile">Размер</th><th></th></tr></thead><tbody>'+state.backups.map(backup=>'<tr><td><strong>№ '+esc(backup.revision)+'</strong><small class="record-subtitle">'+esc(backup.id)+'</small></td><td>'+esc(displayDate(backup.updatedAt||backup.createdAt))+'</td><td class="hide-mobile">'+formatBytes(backup.size)+'</td><td><button type="button" class="button small" data-action="restore-backup" data-id="'+esc(backup.id)+'">Восстановить</button></td></tr>').join("")+'</tbody></table>':'<div class="empty-state"><h3>История пока пуста</h3><p>Предыдущая версия будет сохранена автоматически после первого изменения содержимого сайта.</p></div>');
    }catch(error){const target=$("#backups-workspace");if(target)target.innerHTML='<p class="global-error">'+esc(error.message)+'</p>';}
  }
  async function pickMedia(path) {state.mediaPath=path;$("#media-dialog-content").innerHTML='<p class="media-loading">Загружаем файлы…</p>';$("#media-dialog").showModal();await loadMedia(true);}
  async function upload(file,dialog,input) {
    if(!file)return;if(file.size>10*1024*1024){toast("Размер файла превышает 10 МБ.",true);return;}
    const form=new FormData();form.append("file",file);input.disabled=true;
    try{await api("/api/admin/media",{method:"POST",body:form});toast("Файл загружен.");await loadMedia(dialog);}
    catch(error){toast(error.message,true);input.disabled=false;input.value="";}
  }
  function exportContent() { const blob=new Blob([JSON.stringify({revision:state.revision,exportedAt:new Date().toISOString(),content:state.content},null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="sael-content-"+new Date().toISOString().slice(0,10)+".json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast("Копия контента скачана."); }
  async function openAccount() { $("#account-dialog").showModal();$("#password-form").reset();$("#password-message").hidden=true;state.totpSecret=null;state.totpUrl=null;await refreshTotp(); }
  let usersLoadSequence = 0;
  async function loadUsers() {
    const workspace = $("#users-workspace");
    if (!workspace || !isAdmin()) return;
    const sequence = ++usersLoadSequence;
    try {
      const [{users, trash = []}, {accounts}] = await Promise.all([api("/api/admin/users"), api("/api/admin/support/accounts")]);
      if (sequence !== usersLoadSequence || $("#users-workspace") !== workspace || !isAdmin()) return;
      state.users = users;
      state.trashedUsers = trash;
      workspace.innerHTML = usersView(users.filter(user => user.role !== "support")) + supportAccountsView(accounts) + usersTrashView(trash);
    } catch(error) {
      if (sequence === usersLoadSequence && $("#users-workspace") === workspace) {
        workspace.innerHTML='<p class="form-message error">'+esc(error.message)+'</p><button type="button" class="button" data-action="users-refresh">Повторить</button>';
      }
    }
  }

  function leadLogin(username) { return /^manager[123]$/i.test(username.trim()); }
  function accountRoleLabel(user) {
    if (user.canManageSupportPrices && user.role === "support") return "Руководитель поддержки";
    return userRoles[user.role] || user.role;
  }

  function trashUserButton(user) {
    const role = accountRoleLabel(user);
    return '<button type="button" class="button small danger-quiet" data-action="users-trash" data-id="'+esc(user.id)+'" aria-label="'+esc("В корзину — "+user.username+", "+role)+'">В корзину</button>';
  }

  function usersView(users) {
    const activeAdmins = users.filter(user => user.role === "admin" && !user.disabled).length;
    const rows = users.map(user => {
      const self = user.id === state.user.id;
      const lastAdmin = user.role === "admin" && !user.disabled && activeAdmins === 1;
      const role = userRoles[user.role] || user.role;
      const edit = '<button type="button" class="button small" data-action="users-edit" data-id="'+esc(user.id)+'" aria-label="Изменить '+esc(user.username)+'">Изменить</button>';
      return '<li class="admin-user-row"><div class="admin-user-name"><strong>'+esc(user.username)+'</strong>'+(self?'<small>Ваша учётная запись</small>':'')+'</div><div class="admin-user-details"><span>'+esc(role)+'</span><span class="status-pill '+(user.disabled?"draft":"")+'">'+(user.disabled?"Доступ отключён":"Доступ открыт")+'</span></div><div class="user-row-actions">'+edit+(self || lastAdmin ? "" : trashUserButton(user))+'</div></li>';
    });
    return '<section class="panel"><div class="toolbar"><div><h2>Пользователи админки</h2><p class="muted">Менеджер ИИ-помощника редактирует базу знаний и отвечает клиентам в диалогах.</p></div><button type="button" class="button primary" data-action="users-new">＋ Добавить пользователя</button></div><ul class="admin-users-list">'+rows.join("")+'</ul></section>';
  }

  function supportAccountsView(accounts) {
    const statuses = {
      available:"Готов к приглашению", pending:"Ожидает активации", expired:"Нужно новое приглашение",
      active:"Работает", disabled:"Доступ отключён", conflict:"Логин занят существующим пользователем"
    };
    const rows = accounts.map(account => {
      const login = esc(account.username);
      const actions = [];
      let permission = account.canManageSupportPrices ? '<small>Руководитель поддержки · редактирует прайс и назначает права</small>' : "";
      if (["available","pending","expired"].includes(account.state)) {
        const label = account.state === "pending" ? "Заменить приглашение" : "Выдать приглашение";
        actions.push('<button type="button" class="button small" data-action="support-invite" data-username="'+login+'" data-state="'+esc(account.state)+'">'+label+'</button>');
      }
      if (account.id && account.state !== "conflict") {
        const disabled = account.state === "disabled";
        if (!account.canManageSupportPrices) permission = '<label class="staff-price-permission"><input type="checkbox" data-support-prices="'+esc(account.id)+'" aria-label="Редактирование прайса для '+login+'"'+(account.canEditPrices?' checked':'')+'>Редактировать прайс-лист</label>';
        actions.push('<button type="button" class="button small" data-action="support-access" data-id="'+esc(account.id)+'" data-disable="'+!disabled+'">'+(disabled?"Включить доступ":"Отключить доступ")+'</button>');
        actions.push(trashUserButton({...account, role:"support"}));
      }
      const profile = [account.fullName, account.email].filter(Boolean).map(esc).join(" · ");
      return '<li class="admin-user-row"><div class="admin-user-name"><strong>'+login+'</strong>'+(profile?'<small>'+profile+'</small>':'')+'</div><div class="support-user-details"><span>'+esc(statuses[account.state] || account.state)+'</span>'+permission+'</div><div class="user-row-actions">'+actions.join("")+'</div></li>';
    });
    return '<section class="panel"><div class="toolbar"><div><h2>Служба поддержки</h2><p class="muted">В <a href="/support" target="_blank" rel="noopener">кабинете поддержки</a> сотрудники отвечают клиентам и редактируют вопросы и ответы. Разрешение на прайс-лист даёт право менять цены, добавлять позиции и снимать их с публикации.</p></div><button type="button" class="button primary" data-action="support-new">＋ Добавить специалиста</button></div><ul class="admin-users-list">'+rows.join("")+'</ul></section>';
  }

  function usersTrashView(users) {
    const rows = users.map(user => {
      const role = accountRoleLabel(user);
      const date = new Date(user.trashedAt).toLocaleDateString("ru-RU");
      return '<li class="admin-user-row"><div class="admin-user-name"><strong>'+esc(user.username)+'</strong><small>'+esc(role)+'</small></div><span class="muted">В корзине с '+esc(date)+'</span><div class="user-row-actions"><button type="button" class="button small" data-action="users-restore" data-id="'+esc(user.id)+'" aria-label="'+esc("Восстановить "+user.username+", "+role)+'">Восстановить</button></div></li>';
    });
    return '<section class="panel"><h2>Корзина пользователей</h2>'+(rows.length ? '<ul class="admin-users-list">'+rows.join("")+'</ul>' : '<p class="muted">Корзина пуста.</p>')+'</section>';
  }

  function showSupportInvitation(result) {
    const link = new URL("/support",location.origin);
    link.hash = new URLSearchParams({activate:result.token,username:result.username}).toString();
    $("#support-invitation-note").textContent = "Вход для "+result.username+". Ссылка действует до "+new Date(result.expiresAt).toLocaleString("ru-RU")+".";
    $("#support-invitation-link").value = link.href;
    $("#support-invitation").showModal();
  }

  async function supportInvite(button) {
    if (button.dataset.state === "pending" && !confirm("Заменить ранее выданную ссылку? Сотруднику понадобится новое приглашение.")) return;
    button.disabled = true;
    try {
      const result = await api("/api/admin/support/invitations",{method:"POST",body:{username:button.dataset.username}});
      showSupportInvitation(result);
      await loadUsers();
    } finally { button.disabled = false; }
  }

  function updateSupportInviteRole(form) {
    const isLead = leadLogin(form.elements.username.value);
    const permission = form.elements.canEditPrices;
    if (permission.disabled === isLead) return;
    permission.checked = isLead;
    permission.disabled = isLead;
    $("#support-create-lead").hidden = !isLead;
  }

  async function createSupportUser(form) {
    if (!isAdmin() || !form.reportValidity()) return;
    const submit = form.querySelector('button[type="submit"]');
    const message = $("#support-create-error");
    message.hidden = true;
    submit.disabled = true;
    try {
      const username = form.elements.username.value.trim();
      const invitation = {username, createOnly:true};
      if (!leadLogin(username)) invitation.canEditPrices = form.elements.canEditPrices.checked;
      const result = await api("/api/admin/support/invitations", {method:"POST", body:invitation});
      $("#support-create-dialog").close();
      showSupportInvitation(result);
      await loadUsers();
    } catch(error) {
      message.textContent = error.message;
      message.hidden = false;
    } finally { submit.disabled = false; }
  }

  async function savePricePermission(input) {
    const allowed = input.checked;
    input.disabled = true;
    try {
      await api("/api/admin/users/"+encodeURIComponent(input.dataset.supportPrices),{method:"PATCH",body:{canEditPrices:allowed}});
      toast(allowed ? "Редактирование прайса разрешено." : "Право редактировать прайс отозвано.");
    } catch(error) {
      input.checked = !allowed;
      toast(error.message, true);
    } finally { input.disabled = false; }
  }

  async function changeUserTrash(button) {
    const restore = button.dataset.action === "users-restore";
    const user = (restore ? state.trashedUsers : state.users).find(entry => entry.id === button.dataset.id);
    if (!user) return;
    const role = accountRoleLabel(user);
    if (!restore && !confirm("Переместить в корзину учётную запись «"+user.username+"» ("+role+")? Сеансы и приглашения этой учётной записи перестанут действовать.")) return;
    button.disabled = true;
    try {
      await api("/api/admin/users/"+encodeURIComponent(user.id)+"/"+(restore?"restore":"trash"),{method:"POST",body:{}});
      await loadUsers();
      toast(restore ? "Учётная запись восстановлена." : "Учётная запись в корзине.");
    } finally { button.disabled = false; }
  }

  async function supportAccess(button) {
    const disabled=button.dataset.disable==="true";
    if (disabled && !confirm("Отключить доступ этого сотрудника к кабинету?")) return;
    button.disabled=true;
    try {
      await api("/api/admin/users/"+encodeURIComponent(button.dataset.id),{method:"PATCH",body:{disabled}});
      await loadUsers();
      toast(disabled?"Доступ отключён.":"Доступ включён.");
    } finally { button.disabled=false; }
  }

  function openUserEditor(id) {
    if (!isAdmin()) return;
    const user=id?state.users?.find(entry=>entry.id===id):null;
    if (id && !user) return;
    const self=user?.id===state.user.id;
    const form=$("#user-form");
    form.reset();
    form.dataset.userId=id||"";
    $("#user-editor-title").textContent=user?"Изменить пользователя":"Добавить пользователя";
    form.elements.username.value=user?.username||"";
    form.elements.role.value=user?.role||"assistant_manager";
    form.elements.role.disabled=self;
    form.elements.access.value=user?.disabled?"disabled":"active";
    form.elements.access.disabled=self||!user;
    $("#user-access-field").hidden=!user;
    form.elements.password.required=!user;
    form.elements.password.disabled=self;
    $("#user-password-field").hidden=self;
    $("#user-password-hint").textContent=user?"Не менее 12 символов. Оставьте поле пустым, чтобы сохранить текущий пароль.":"Не менее 12 символов.";
    $("#user-editor-error").hidden=true;
    $("#user-editor-dialog").showModal();
  }
  async function saveUser(form) {
    if (!isAdmin() || !form.reportValidity()) return;
    const id=form.dataset.userId;
    const fields=new FormData(form);
    const payload={username:String(fields.get("username")).trim()};
    if (fields.has("role")) payload.role=fields.get("role");
    if (id && fields.has("access")) payload.disabled=fields.get("access")==="disabled";
    if (fields.get("password")) payload.password=fields.get("password");
    const submit=form.querySelector('button[type="submit"]');
    const message=$("#user-editor-error");
    message.hidden=true;
    submit.disabled=true;
    try {
      const {user}=await api(id?"/api/admin/users/"+encodeURIComponent(id):"/api/admin/users",{
        method:id?"PATCH":"POST",body:payload
      });
      if (user.id===state.user?.id) {
        state.user=user;
        $("#account-name").textContent=user.username;
      }
      $("#user-editor-dialog").close();
      await loadUsers();
      toast(id?"Настройки пользователя сохранены.":"Пользователь добавлен.");
    } catch(error) {
      message.textContent=error.message;
      message.hidden=false;
    } finally {
      submit.disabled=false;
    }
  }
  function ensureAssistant() {
    if (isManager()) return state.content.assistant;
    const defaults={enabled:true,title:{ru:"Помощник SAEL",kg:"SAEL жардамчысы",en:"SAEL assistant"},welcome:{ru:"Здравствуйте! Чем можем помочь?",kg:"Саламатсызбы! Кантип жардам бере алабыз?",en:"Hello! How can we help?"},instructions:"",hours:{timezone:"Asia/Bishkek",weekdays:[1,2,3,4,5],start:"08:00",end:"17:00"},handoffEmail:"sael.karabalta@saelglobal.com",knowledge:[]};
    const value=state.content.assistant||{};
    state.content.assistant={...defaults,...value,specialistEnabled:value.specialistEnabled ?? value.enabled ?? true,hours:{...defaults.hours,...(value.hours||{})},knowledge:Array.isArray(value.knowledge)?value.knowledge:[]};
    return state.content.assistant;
  }
  function assistantTabs(active) {
    if (isManager()) return "";
    return '<div class="tabs assistant-tabs"><button type="button" data-action="navigate" data-view="assistant" class="'+(active==="settings"?"active":"")+'">Настройки помощника</button><button type="button" data-action="navigate" data-view="assistantKnowledge" class="'+(active==="knowledge"?"active":"")+'">База знаний и обучение</button>'+
      (isAdmin()?'<button type="button" data-action="navigate" data-view="assistantHistory" class="'+(active==="history"?"active":"")+'">Диалоги с помощником</button>':"")+
      '<button type="button" data-action="navigate" data-view="assistantInbox">Диалоги с клиентами ↗</button></div>';
  }
  function assistantTextarea(value,path,label,hint,rows) {
    const id="assistant-field-"+(++field.counter);
    return '<div class="editor-field"><label for="'+id+'">'+esc(label)+'<textarea id="'+id+'" data-path="'+pathAttr(path)+'" rows="'+(rows||4)+'" maxlength="10000">'+esc(value)+'</textarea>'+(hint?'<small>'+esc(hint)+'</small>':"")+'</label></div>';
  }
  function assistantEditor() {
    const a=ensureAssistant(),days=[[1,"Пн"],[2,"Вт"],[3,"Ср"],[4,"Чт"],[5,"Пт"],[6,"Сб"],[0,"Вс"]];
    return assistantTabs("settings")+'<div class="toolbar"><p class="toolbar-note">Помогайте посетителям выбрать услугу и передавайте сложные вопросы специалисту.</p>'+languageSwitch()+'</div><div class="assistant-settings-grid"><div><section class="editor-card"><h2>Помощник на сайте</h2>'+field(a.enabled,["assistant","enabled"],"Включить автоматические ответы помощника",0)+field(a.specialistEnabled,["assistant","specialistEnabled"],"Разрешить обращения к специалистам",0)+field(a.title,["assistant","title"],"Название помощника",0)+field(a.avatar??"",["assistant","avatar"],labelFor("avatar"),0)+'<p class="editor-help">Выберите JPG, PNG или WebP в медиатеке. Пустое поле возвращает стандартный портрет.</p>'+assistantTextarea(a.welcome[state.lang]||"",["assistant","welcome",state.lang],"Первое сообщение · "+state.lang.toUpperCase(),"Приветствие, которое посетитель увидит при открытии чата.",3)+'</section><section class="editor-card"><h2>Правила общения</h2>'+assistantTextarea(a.instructions,["assistant","instructions"],"Как отвечать клиентам","Опишите желаемый тон общения, порядок уточняющих вопросов и ситуации, в которых нужно пригласить специалиста.",7)+'<div class="assistant-note">Услуги, цены и FAQ берутся из материалов сайта. Дополнительные утверждённые ответы добавляются в базу знаний.</div><button type="button" class="button" data-action="navigate" data-view="assistantKnowledge">Открыть базу знаний →</button></section></div><aside><section class="editor-card"><h2>Подключение ИИ</h2><div id="assistant-config-status" role="status"><p class="muted">Проверяем настройки сервера…</p></div><button type="button" class="text-button" data-action="assistant-refresh-config">Проверить состояние</button></section><section class="editor-card"><h2>Рабочее время специалистов</h2><p class="editor-help">Посетители видят этот график. Статус ONLINE появляется, когда хотя бы один специалист принимает обращения в кабинете поддержки.</p><div class="assistant-weekdays" role="group" aria-label="Рабочие дни">'+days.map(([day,name])=>'<label><input type="checkbox" data-assistant-day="'+day+'" '+(a.hours.weekdays.includes(day)?"checked":"")+'><span>'+name+'</span></label>').join("")+'</div><div class="assistant-hours"><label>С<input type="time" data-path="'+pathAttr(["assistant","hours","start"])+'" value="'+esc(a.hours.start)+'"></label><label>До<input type="time" data-path="'+pathAttr(["assistant","hours","end"])+'" value="'+esc(a.hours.end)+'"></label></div><label>Часовой пояс<input type="text" data-path="'+pathAttr(["assistant","hours","timezone"])+'" value="'+esc(a.hours.timezone)+'" placeholder="Asia/Bishkek"></label><label>Почта для обращений<input type="email" data-path="'+pathAttr(["assistant","handoffEmail"])+'" value="'+esc(a.handoffEmail)+'"></label><p class="editor-help">На этот адрес поступают обращения из формы поддержки. Чтобы письма получала вся команда, укажите действующий адрес почтовой группы.</p></section><section class="editor-card"><h3>Передача специалисту</h3><p class="editor-help">Дежурные видят обращения в очереди. Когда все оффлайн, посетитель может написать сообщение и указать email для ответа.</p><button type="button" class="button" data-action="navigate" data-view="assistantInbox">Открыть диалоги</button></section></aside></div>';
  }
  async function refreshAssistantConfig() {
    const target=$("#assistant-config-status");
    try{
      const config=await api("/api/assistant/config");state.assistantConfig=config;
      if(!target||state.view!=="assistant")return;
      target.innerHTML='<div class="assistant-config-line"><span class="connection-dot '+(config.aiConfigured?"online":"")+'"></span><strong>'+(config.aiConfigured?"Ключ ИИ задан на сервере":"Ключ ИИ пока не задан")+'</strong></div><p class="editor-help">'+(config.aiConfigured?"Проверьте ответы помощника в тестовом диалоге на сайте.":"Для ответов ИИ задайте OPENAI_API_KEY в закрытых переменных Plesk и перезапустите приложение.")+'</p><p class="field-hint">Ключ хранится на сервере. Здесь отображается только состояние настройки.</p>';
    }catch(error){if(target&&state.view==="assistant")target.innerHTML='<p class="form-message error">'+esc(error.message)+'</p>';}
  }
  const assistantApi = "/api/admin/assistant/";
  function openAssistantHistory() {
    const workspace = $("#workspace");
    workspace.innerHTML = assistantTabs("history")+
      '<section id="assistant-digest" class="panel assistant-digest" aria-label="Ежедневный архив диалогов"></section>'+
      '<section class="panel journal-panel"><form id="assistant-history-search" class="journal-filters" role="search" aria-label="Поиск диалогов с помощником">'+
      '<label>Поиск по всей переписке<input name="q" type="search" maxlength="200" placeholder="Вопрос или фраза из ответа" autocomplete="off"></label>'+
      '<label>Дата сообщения по Бишкеку<input name="date" type="date"></label>'+
      '<div class="journal-controls"><button class="button primary" type="submit">Найти</button>'+
      '<button class="button" type="reset">Сбросить</button></div></form>'+
      '<div id="assistant-history-results" tabindex="-1"></div></section>';
    const form = $("#assistant-history-search"), host = $("#assistant-history-results");
    let query = "", date = "", currentRequest = 0;
    async function loadPage(page, focus = false) {
      const request = ++currentRequest;
      host.innerHTML = '<p class="media-loading" role="status">Загружаем диалоги…</p>';
      try {
        const result = await api(assistantApi+"history?"+new URLSearchParams({q:query,date,page}));
        if (!host.isConnected || request !== currentRequest) return;
        const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
        if (result.page > pages) return loadPage(pages, focus);
        const pager = pages === 1 ? "" : '<nav class="quote-inbox-pages" aria-label="Страницы диалогов">'+
          '<button type="button" class="button" data-page="'+(result.page-1)+'" '+(result.page===1?"disabled":"")+'>Назад</button>'+
          '<span>Страница '+Number(result.page)+' из '+pages+'</span>'+
          '<button type="button" class="button" data-page="'+(result.page+1)+'" '+(result.page===pages?"disabled":"")+'>Далее</button></nav>';
        const empty = query || date ? "Совпадений нет. Измените дату или поисковый запрос." : "Здесь появятся вопросы посетителей и ответы помощника.";
        const retention = new Intl.NumberFormat("ru-RU", {style:"unit",unit:"day",unitDisplay:"long"}).format(result.retentionDays);
        host.innerHTML = '<div class="journal-results-heading"><h2 aria-live="polite">Диалоги · '+esc(result.total)+'</h2>'+
          '<button class="button small" type="button" data-page="'+Number(result.page)+'">Обновить</button></div>'+
          '<p class="muted">В списке есть и завершённые диалоги, и те, что передали специалистам. Время по Бишкеку. Срок хранения — '+esc(retention)+'.</p>'+
          (result.conversations.map(historyEntry).join("") || '<p class="journal-empty">'+empty+'</p>')+pager;
        for (const row of host.querySelectorAll("details")) {
          row.addEventListener("toggle", () => {
            if (row.open && !row.querySelector(".history-thread").hasChildNodes()) loadHistoryThread(row);
          });
        }
        if (focus) host.focus();
      } catch (error) {
        if (host.isConnected && request === currentRequest) host.innerHTML = '<p role="alert">'+esc(error.message)+'</p>'+
          '<button class="button" type="button" data-page="'+page+'">Повторить</button>';
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      query = form.elements.q.value.trim();
      date = form.elements.date.value;
      loadPage(1);
    };
    form.onreset = () => { query = date = ""; loadPage(1); };
    host.onclick = event => {
      const button = event.target.closest("[data-page]");
      if (button) loadPage(Number(button.dataset.page), true);
    };
    loadDigest($("#assistant-digest"));
    loadPage(1);
  }
  function historyEntry(chat) {
    const status = chat.status==="ai" && chat.needsHuman ? "Рекомендован специалист" : conversationStatus(chat.status);
    return '<details class="history-entry" data-id="'+esc(chat.id)+'"><summary>'+
      '<span class="history-subject"><strong>'+esc(chat.firstQuestion || "Переписка с помощником")+'</strong>'+
      '<small>'+journalTime(chat.updatedAt)+' · '+esc(String(chat.locale).toUpperCase())+' · Сообщений — '+esc(chat.messageCount)+'</small></span>'+
      '<span class="journal-status">'+esc(status)+'</span></summary><div class="history-thread"></div></details>';
  }
  async function loadHistoryThread(row) {
    const thread = row.querySelector(".history-thread");
    thread.innerHTML = '<p role="status">Загружаем переписку…</p>';
    try {
      const {conversation} = await api(assistantApi+"conversations/"+encodeURIComponent(row.dataset.id));
      if (!row.isConnected) return;
      const contact = conversation.contact || {};
      const header = ['Начало диалога '+journalTime(conversation.createdAt)];
      if (conversation.requestedAt) header.push('Передан специалисту '+journalTime(conversation.requestedAt));
      thread.innerHTML = '<p class="muted">'+header.join(" · ")+'</p>'+
        conversation.messages.map(message=>operatorMessage(message,contact,true)).join("");
    } catch (error) {
      if (!row.isConnected) return;
      thread.innerHTML = '<p role="alert">'+esc(error.message)+'</p><button type="button" class="button">Повторить</button>';
      thread.querySelector("button").onclick = () => loadHistoryThread(row);
    }
  }
  function digestEdited() {
    const form = $("#assistant-digest-form");
    if (!form) return false;
    const {enabled, recipients} = form.elements;
    return enabled.checked !== enabled.defaultChecked || recipients.value !== recipients.defaultValue;
  }
  function digestResult(run) {
    if (!run) return '<p class="muted">Первая отправка ещё не состоялась.</p>';
    const statuses = {sent:"Письма приняты",partial:"Часть писем не принята",failed:"Ошибка отправки",sending:"Идёт отправка",empty:"За сутки нет сообщений"};
    const failed = ["partial","failed"].includes(run.status);
    return '<p class="'+(failed?"form-message error":"muted")+'"><strong>'+esc(statuses[run.status] || "Последняя отправка")+'</strong>'+
      ' · Архив за '+esc(run.date.split("-").reverse().join("."))+' · Диалогов — '+esc(run.conversationCount)+
      ' · Принято почтовой системой — '+esc(run.accepted)+' из '+esc(run.total)+' · Обновлено '+journalTime(run.updatedAt)+'</p>';
  }
  async function loadDigest(panel) {
    panel.innerHTML = '<p role="status">Загружаем настройки отправки архива…</p>';
    try {
      const settings = await api(assistantApi+"digest");
      if (panel.isConnected) renderDigest(panel, settings);
    } catch (error) {
      if (!panel.isConnected) return;
      panel.innerHTML = '<p role="alert">'+esc(error.message)+'</p><button type="button" class="button">Повторить</button>';
      panel.querySelector("button").onclick = () => loadDigest(panel);
    }
  }
  function renderDigest(panel, settings, saved = false) {
    const status = !settings.scheduled ? "Автоотправка отключена на сервере" :
      settings.enabled ? "Ежедневно в 00:10 по Бишкеку" : "Рассылка выключена";
    panel.innerHTML = '<details '+(saved?"open":"")+'><summary><strong>Ежедневный архив всех диалогов</strong>'+
      '<span>'+esc(status)+'</span><span class="digest-edit">Настроить рассылку</span></summary>'+
      '<form id="assistant-digest-form" class="quote-editor"><p>Письмо содержит переписку с помощником и специалистами за предыдущие сутки. В дни без сообщений придёт отчёт с нулевым числом диалогов.</p>'+
      '<label class="digest-enabled"><input type="checkbox" name="enabled" '+(settings.enabled?"checked":"")+'>Включить ежедневную отправку</label>'+
      '<label>Получатели архива, по одному адресу в строке<textarea name="recipients" rows="3" autocomplete="off" autocapitalize="none" spellcheck="false">'+esc(settings.recipients.join("\n"))+'</textarea></label>'+
      '<div class="journal-controls"><button class="button primary" type="submit">Сохранить настройки рассылки</button>'+
      '<button class="button" type="button" data-reload>Обновить настройки и статус</button></div>'+
      '<p role="status" class="form-message success" '+(saved?"":"hidden")+'>Настройки рассылки сохранены.</p></form></details>'+
      digestResult(settings.lastRun);
    const form = panel.querySelector("form"), message = form.querySelector('[role="status"]');
    const reload = form.querySelector("[data-reload]");
    reload.onclick = () => {
      if (!digestEdited() || confirm("Загрузить сохранённые настройки и отменить правки рассылки?")) loadDigest(panel);
    };
    form.oninput = () => {
      message.className = "form-message";
      message.textContent = "Сохраните изменения кнопкой «Сохранить настройки рассылки».";
      message.hidden = !digestEdited();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const recipients = form.elements.recipients.value.split(/\r?\n/).map(value=>value.trim()).filter(Boolean);
      const body = {enabled:form.elements.enabled.checked, recipients, version:settings.version};
      for (const field of form.elements) field.disabled = true;
      message.hidden = true;
      try {
        const updated = await api(assistantApi+"digest",{method:"POST",body});
        if (panel.isConnected) renderDigest(panel, updated, true);
      } catch (error) {
        if (!panel.isConnected) return;
        for (const field of form.elements) field.disabled = false;
        message.className = "form-message error";
        message.textContent = error.status===409 ? "Настройки изменил другой администратор. Скопируйте свои правки и обновите настройки." : error.message;
        message.hidden = false;
      }
    };
  }
  function inboxIsVisible() { return !!state.content&&state.view==="assistantInbox"&&document.visibilityState!=="hidden"; }
  function conversationStatus(status) { return({ai:"Отвечает помощник",waiting:"Ожидает специалиста",callback:"Нужен обратный звонок",active:"Специалист в диалоге",closed:"Завершён"})[status]||"Диалог"; }
  function inboxEditor() {
    state.inboxConversations=state.inboxConversations||[];state.inboxDrafts=state.inboxDrafts||{};
    return '<section class="operator-banner"><div><p class="eyebrow">ОПЕРАТОРСКАЯ</p><h2>Разговор продолжается с вами.</h2><p>Принимайте обращения, смотрите историю и отвечайте посетителям прямо из панели.</p></div><span class="operator-banner-symbol" aria-hidden="true">◌</span></section><section class="operator-presence-card"><div id="operator-presence" role="status">'+operatorPresenceMarkup()+'</div><label class="operator-availability"><input id="operator-online" type="checkbox" '+(state.operatorWanted?"checked":"")+'><span><strong>Принимать обращения</strong><small>Пока открыт этот раздел в активной вкладке</small></span></label></section><p class="operator-presence-help">При выходе из раздела или переключении вкладки приём временно отключается. Вне рабочих часов можно отвечать на уже оставленные обращения, но посетителям предлагается оставить контакты.</p><div class="operator-workspace"><aside class="operator-list-panel"><div class="operator-list-toolbar"><div><h3>Обращения <span id="operator-conversation-count">'+state.inboxConversations.length+'</span></h3><button type="button" class="icon-button" data-action="operator-refresh" aria-label="Обновить диалоги">↻</button></div><input id="operator-search" type="search" placeholder="Имя, телефон или сообщение…" aria-label="Поиск диалогов" value="'+esc(state.inboxQuery||"")+'"><select id="operator-status-filter" aria-label="Статус диалогов"><option value="attention">Нужен специалист</option><option value="all">Все диалоги</option><option value="active">В работе</option><option value="closed">Завершённые</option></select></div><div id="operator-list" class="operator-list"><p class="media-loading">Загружаем диалоги…</p></div><p id="operator-poll-status" class="operator-poll-status" role="status">Обновляем каждые 5 секунд, пока раздел открыт.</p></aside><section id="operator-conversation" class="operator-conversation-panel" aria-label="Выбранный диалог"><div class="operator-empty"><span aria-hidden="true">◌</span><h3>Выберите обращение</h3><p>Здесь появятся история разговора, контакты клиента и поле ответа специалиста.</p></div></section></div>';
  }
  function operatorPresenceMarkup() {
    const presence=state.operatorPresence||{},paused=state.operatorWanted&&!inboxIsVisible(),connected=state.operatorWanted&&inboxIsVisible()&&!state.operatorPresenceError&&presence.online;
    const heading=state.operatorPresenceBusy?"Обновляем подключение…":paused?"Приём приостановлен":connected?"Вы подключены к диалогам":"Вы не принимаете новые обращения";
    const schedule=presence.isWorkingHours===true?"Сейчас рабочее время":presence.isWorkingHours===false?"Сейчас вне рабочего времени":"Рабочее время проверяется на сервере";
    const availability=connected&&presence.available?"Посетители могут запросить специалиста.":connected?"Вы подключены. Новым посетителям предлагается оставить контакты.":"Включите приём, когда готовы отвечать.";
    return '<div class="operator-connection"><span class="connection-dot '+(connected?"online":"")+'"></span><div><strong>'+heading+'</strong><p>'+esc(schedule)+' · '+esc(availability)+'</p></div></div>'+(state.operatorPresenceError?'<p class="operator-inline-error">'+esc(state.operatorPresenceError)+'</p>':"");
  }
  function updateOperatorPresence() {
    const target=$("#operator-presence");if(target)target.innerHTML=operatorPresenceMarkup();
    const input=$("#operator-online");if(input){input.checked=!!state.operatorWanted;input.disabled=!!state.operatorPresenceBusy;}
  }
  const presenceClient = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2,"0")).join("");
  async function postOperatorPresence(online,options) {
    const result=await api("/api/admin/assistant/presence",{method:"POST",body:{online:!!online,client:presenceClient},...(options||{})});
    state.operatorPresence=result;state.operatorPresenceError="";return result;
  }
  async function setOperatorAvailability(online) {
    if(online&&!inboxIsVisible())return;
    state.operatorWanted=!!online;state.operatorPresenceBusy=true;updateOperatorPresence();
    try{
      await postOperatorPresence(online);
      if(online&&(!inboxIsVisible()||!state.operatorWanted)){state.operatorPostedOnline=false;await postOperatorPresence(false);}
      else state.operatorPostedOnline=!!online;
    }
    catch(error){state.operatorWanted=false;state.operatorPostedOnline=false;state.operatorPresenceError=error.message;}
    finally{state.operatorPresenceBusy=false;updateOperatorPresence();scheduleOperatorHeartbeat();}
  }
  function scheduleOperatorHeartbeat() {
    clearInterval(state.operatorHeartbeat);state.operatorHeartbeat=null;
    if(!state.operatorWanted||!inboxIsVisible())return;
    state.operatorHeartbeat=setInterval(async()=>{
      if(!state.operatorWanted||!inboxIsVisible()||state.operatorPresenceBusy)return;
      try{await postOperatorPresence(true);if(!inboxIsVisible()||!state.operatorWanted){state.operatorPostedOnline=false;await postOperatorPresence(false);}else state.operatorPostedOnline=true;}
      catch(error){state.operatorPresenceError=error.message;}
      updateOperatorPresence();
    },30000);
  }
  function stopOperatorRuntime(keepWanted,options) {
    clearInterval(state.operatorPoll);clearInterval(state.operatorHeartbeat);state.operatorPoll=null;state.operatorHeartbeat=null;
    state.inboxEpoch=(state.inboxEpoch||0)+1;
    if(!keepWanted)state.operatorWanted=false;
    const posted=state.operatorPostedOnline;state.operatorPostedOnline=false;
    if(posted&&state.csrf)postOperatorPresence(false,options).catch(()=>{}).finally(updateOperatorPresence);
    updateOperatorPresence();
  }
  function startOperatorRuntime() {
    clearInterval(state.operatorPoll);clearInterval(state.operatorHeartbeat);state.inboxEpoch=(state.inboxEpoch||0)+1;
    if(!inboxIsVisible())return;
    const epoch=state.inboxEpoch;state.inboxPollBusy=false;
    if($("#operator-status-filter"))$("#operator-status-filter").value=state.inboxFilter||"attention";
    refreshInbox(epoch);
    state.operatorPoll=setInterval(()=>refreshInbox(epoch),5000);
    if(state.operatorWanted)setOperatorAvailability(true);else updateOperatorPresence();
  }
  function inboxCurrent(epoch) { return inboxIsVisible()&&state.inboxEpoch===epoch; }
  async function refreshInbox(epoch) {
    epoch=epoch===undefined?state.inboxEpoch:epoch;
    if(!inboxCurrent(epoch)||state.inboxPollBusy)return;state.inboxPollBusy=true;
    try{
      const result=await api("/api/admin/assistant/conversations");if(!inboxCurrent(epoch))return;
      state.inboxConversations=result.conversations||[];renderInboxList();
      try{const presence=await api("/api/admin/assistant/presence");if(inboxCurrent(epoch)&&!state.operatorPresenceBusy){state.operatorPresence=presence;updateOperatorPresence();}}catch(error){if(inboxCurrent(epoch)){state.operatorPresenceError=error.message;updateOperatorPresence();}}
      if(state.inboxSelectedId)await refreshSelectedConversation(state.inboxSelectedId,epoch);
      if(inboxCurrent(epoch)&&$("#operator-poll-status"))$("#operator-poll-status").textContent="Обновлено "+new Date().toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})+" · обновляем каждые 5 секунд";
    }catch(error){if(inboxCurrent(epoch)&&$("#operator-poll-status"))$("#operator-poll-status").textContent=error.message;}
    finally{if(state.inboxEpoch===epoch)state.inboxPollBusy=false;}
  }
  function renderInboxList() {
    const target=$("#operator-list");if(!target)return;
    const all=state.inboxConversations||[],query=String(state.inboxQuery||"").toLocaleLowerCase("ru"),filter=state.inboxFilter||"attention";
    const list=all.filter(conversation=>{
      const contact=conversation.contact||{},last=typeof conversation.lastMessage==="string"?conversation.lastMessage:conversation.lastMessage?.text||"";
      const matches=[contact.name,contact.email,contact.phone,last,conversation.id].join(" ").toLocaleLowerCase("ru").includes(query);
      return matches&&(filter==="all"||filter==="attention"&&["waiting","callback","active"].includes(conversation.status)||conversation.status===filter);
    }).sort((a,b)=>({waiting:0,callback:0,active:1,ai:2,closed:3}[a.status]??4)-({waiting:0,callback:0,active:1,ai:2,closed:3}[b.status]??4)||new Date(b.updatedAt)-new Date(a.updatedAt));
    if($("#operator-conversation-count"))$("#operator-conversation-count").textContent=String(all.length);
    target.innerHTML=list.length?list.map(conversation=>{
      const contact=conversation.contact||{},name=contact.name||"Посетитель",last=typeof conversation.lastMessage==="string"?conversation.lastMessage:conversation.lastMessage?.text||"Сообщений пока нет";
      return '<button type="button" class="operator-list-item '+(conversation.id===state.inboxSelectedId?"selected":"")+'" data-action="operator-select" data-id="'+esc(conversation.id)+'"><span class="operator-list-item-top"><strong>'+esc(name)+'</strong><time>'+esc(new Date(conversation.updatedAt||conversation.createdAt).toLocaleDateString("ru-RU",{day:"2-digit",month:"short"}))+'</time></span><span class="operator-status operator-status-'+esc(conversation.status)+'">'+esc(conversationStatus(conversation.status))+'</span><span class="operator-list-preview">'+esc(String(last).slice(0,130))+'</span><span class="operator-list-item-bottom"><span>'+esc((conversation.locale||"ru").toUpperCase())+' · № '+esc(String(conversation.id).slice(-8))+'</span><span>'+Number(conversation.messageCount||0)+' сообщ.</span></span></button>';
    }).join(""):'<div class="operator-list-empty"><strong>Обращений пока нет</strong><p>'+(filter==="attention"?"Запросы специалиста и оставленные контакты появятся здесь. Другие разговоры доступны в фильтре «Все диалоги».":"Измените фильтр или поисковый запрос.")+'</p></div>';
  }
  async function refreshSelectedConversation(id,epoch,force) {
    const result=await api("/api/admin/assistant/conversations/"+encodeURIComponent(id));
    if(!inboxCurrent(epoch)||state.inboxSelectedId!==id)return;
    const conversation=result.conversation;if(!conversation)return;
    state.inboxDetails=state.inboxDetails||{};state.inboxDetails[id]=conversation;
    const signature=JSON.stringify([conversation.status,conversation.assignedTo,conversation.staffConnected,conversation.assignedName,conversation.contact,conversation.messages]);
    if(force||state.inboxDetailSignature!==signature){state.inboxDetailSignature=signature;renderConversation(conversation);}
  }
  async function selectConversation(id) {
    state.inboxSelectedId=id;state.inboxDetailSignature="";renderInboxList();
    $("#operator-conversation").innerHTML='<p class="media-loading">Загружаем историю диалога…</p>';
    try{await refreshSelectedConversation(id,state.inboxEpoch,true);}catch(error){if(state.inboxSelectedId===id&&$("#operator-conversation"))$("#operator-conversation").innerHTML='<p class="global-error">'+esc(error.message)+'</p>';}
  }
  function operatorOwns(conversation) {
    return conversation.status==="active"&&conversation.assignedTo===state.user?.id;
  }
  function operatorMessage(message,contact,history = false) {
    const actor=message.actor||message.role||"system";
    const staff = message.staffName ? "Специалист · "+message.staffName : "Специалист SAEL";
    const who=({user:contact.name||"Посетитель",assistant:"Помощник SAEL",staff,system:"Событие"})[actor]||"Сообщение";
    const time = history ? journalTime(message.createdAt) : '<time>'+esc(new Date(message.createdAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}))+'</time>';
    const sources=Array.isArray(message.sources)?message.sources.filter(source=>safeUrl(source.url,true)).map(source=>'<a href="'+esc(safeUrl(source.url,true))+'" target="_blank" rel="noopener noreferrer">'+esc(local(source.title)||"Источник")+' ↗</a>').join(""):"";
    return '<article class="operator-message operator-message-'+esc(["user","assistant","staff","system"].includes(actor)?actor:"system")+'"><div class="operator-message-meta"><strong>'+esc(who)+'</strong>'+time+'</div><p>'+esc(message.text)+'</p>'+(sources?'<div class="operator-message-sources">'+sources+'</div>':"")+'</article>';
  }
  function renderConversation(conversation) {
    const host=$("#operator-conversation");if(!host||state.inboxSelectedId!==conversation.id)return;
    const previous=$("#operator-reply"),focused=document.activeElement===previous,selection=focused?[previous.selectionStart,previous.selectionEnd]:null,messages=$("#operator-messages"),nearBottom=!messages||messages.scrollHeight-messages.scrollTop-messages.clientHeight<80,oldScroll=messages?.scrollTop||0;
    const contact=conversation.contact||{},own=operatorOwns(conversation),closed=conversation.status==="closed",assigned=conversation.assignedName||"",draft=state.inboxDrafts?.[conversation.id]||"";
    const canClaim = ["waiting","callback"].includes(conversation.status) || (conversation.status === "active" && !own && !conversation.staffConnected);
    const canClose=!closed&&(!isManager()||!conversation.assignedTo||conversation.assignedTo===state.user?.id);
    host.innerHTML='<header class="operator-conversation-header"><div><p class="eyebrow">ДИАЛОГ № '+esc(String(conversation.id).slice(-8))+' · '+esc((conversation.locale||"ru").toUpperCase())+'</p><h3>'+esc(contact.name||"Посетитель сайта")+'</h3><span class="operator-status operator-status-'+esc(conversation.status)+'">'+esc(conversationStatus(conversation.status))+'</span>'+(assigned?'<p class="operator-assigned">Специалист: '+esc(assigned)+'</p>':"")+'</div><div class="operator-conversation-actions">'+(canClaim?'<button type="button" class="button primary small" data-action="operator-claim" data-id="'+esc(conversation.id)+'">'+(conversation.status==="active"?"Продолжить диалог":"Принять диалог")+'</button>':"")+(canClose?'<button type="button" class="button small" data-action="operator-close" data-id="'+esc(conversation.id)+'">Завершить</button>':"")+'</div></header><div class="operator-contact-card">'+(contact.name||contact.phone||contact.email?'<span><small>Контактное лицо</small><strong>'+esc(contact.name||"Не указано")+'</strong></span><span><small>Телефон</small><strong>'+esc(contact.phone||"Не указан")+'</strong></span><span><small>Email</small><strong>'+esc(contact.email||"Не указан")+'</strong></span>':'<p>Контакты ещё не оставлены. Они появятся здесь после согласия посетителя.</p>')+'</div><div id="operator-messages" class="operator-messages" role="log" aria-label="История диалога" aria-live="polite">'+(conversation.messages||[]).map(message=>operatorMessage(message,contact)).join("")+'</div><form id="operator-reply-form" class="operator-reply-form" data-conversation-id="'+esc(conversation.id)+'"><label for="operator-reply">Ответ специалиста</label><textarea id="operator-reply" data-conversation-id="'+esc(conversation.id)+'" rows="3" maxlength="1500" placeholder="'+(own?"Напишите ответ клиенту…":closed?"Этот диалог завершён.":"Сначала примите диалог, чтобы ответить.")+'" '+(!own||state.operatorSendingId===conversation.id?"disabled":"")+'>'+esc(draft)+'</textarea><div class="operator-reply-bottom"><p>'+(own?"Ответ будет отправлен посетителю от имени специалиста SAEL.":closed?"История сохранена для просмотра.":conversation.status==="active"?"Диалог уже принят другим специалистом.":"Нажмите «Принять диалог», чтобы подключиться к разговору.")+'</p><button type="submit" class="button primary small" '+(!own||state.operatorSendingId===conversation.id?"disabled":"")+'>'+(state.operatorSendingId===conversation.id?"Отправляем…":"Отправить ответ")+" →"+'</button></div><p id="operator-reply-error" class="operator-inline-error" role="alert" hidden></p></form>';
    const nextMessages=$("#operator-messages");if(nextMessages)nextMessages.scrollTop=nearBottom?nextMessages.scrollHeight:oldScroll;
    if(focused&&own){const input=$("#operator-reply");input.focus();if(selection)input.setSelectionRange(...selection);}
  }
  async function changeConversation(id,action) {
    if(action==="close"&&!confirm("Завершить этот диалог? История сообщений сохранится."))return;
    const result=await api("/api/admin/assistant/conversations/"+encodeURIComponent(id)+"/"+action,{method:"POST",body:{}});
    if(state.inboxSelectedId===id&&result.conversation){state.inboxDetails=state.inboxDetails||{};state.inboxDetails[id]=result.conversation;state.inboxDetailSignature="";renderConversation(result.conversation);}
    await refreshInbox(state.inboxEpoch);
  }
  async function sendOperatorReply(form) {
    const id=form.dataset.conversationId,input=form.querySelector("textarea"),text=String(input?.value||"").trim();
    if(!id||!text||state.operatorSendingId)return;
    state.inboxDrafts=state.inboxDrafts||{};state.inboxDrafts[id]=input.value;state.operatorSendingId=id;input.disabled=true;form.querySelector('button[type="submit"]').disabled=true;
    try{
      const result=await api("/api/admin/assistant/conversations/"+encodeURIComponent(id)+"/messages",{method:"POST",body:{text}});
      if(String(state.inboxDrafts[id]||"").trim()===text)state.inboxDrafts[id]="";
      if(state.inboxSelectedId===id&&result.conversation){state.inboxDetails=state.inboxDetails||{};state.inboxDetails[id]=result.conversation;state.inboxDetailSignature="";}
      toast("Ответ отправлен посетителю.");
    }catch(error){
      toast(error.message,true);
    }finally{
      state.operatorSendingId=null;
      if(state.inboxSelectedId===id&&state.inboxDetails?.[id])renderConversation(state.inboxDetails[id]);
      refreshInbox(state.inboxEpoch);
    }
  }
  async function refreshTotp() {
    const target=$("#totp-section");if(!target)return;
    try{const result=await api("/api/admin/totp/status");target.innerHTML='<h3>Двухэтапная проверка</h3><p class="muted">'+(result.enabled?"Включена. Для входа нужен код приложения-аутентификатора.":"Дополнительная защита входа одноразовым кодом из приложения-аутентификатора.")+'</p><label>Текущий пароль<input id="totp-password" type="password" autocomplete="current-password"></label>'+(result.enabled?'<label>Код из приложения<input id="totp-disable-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"></label><button type="button" class="button" data-action="totp-disable">Отключить проверку</button>':'<button type="button" class="button" data-action="totp-setup">Настроить проверку</button><div id="totp-enroll"></div>');}
    catch(error){target.innerHTML='<p class="muted">'+esc(error.message)+'</p>';}
  }
  async function onAction(button) {
    const action=button.dataset.action,index=Number(button.dataset.index),path=button.dataset.path?JSON.parse(button.dataset.path):null;
    if(state.restoring){toast("Дождитесь завершения восстановления.");return;}
    if(action==="navigate")return navigate(button.dataset.view);
    if(action.startsWith("journal-") && state.view==="inquiries" && isAdmin())return journalAction(action,button);
    if(action==="quote-list")return loadQuoteView();
    if(action==="quote-routing")return loadQuoteRouting();
    if(action==="quote-add-address"||action==="quote-remove-address"){
      const form=button.closest("[data-quote-editor]"),list=form.querySelector("[data-quote-addresses]");
      if(action==="quote-add-address"){
        if(list.children.length>=20){toast("Допускается до 20 адресов.",true);return;}
        list.insertAdjacentHTML("beforeend",recipientRow());
        list.lastElementChild.querySelector('[type="email"]').focus();
      }else{
        button.closest("[data-recipient]").remove();
        form.querySelector('[data-action="quote-add-address"]').focus();
      }
      quoteEdited(form);return;
    }
    if(action==="quote-open")return loadQuoteView(button.dataset.id);
    if(action==="quote-page"){state.quotePage=Number(button.dataset.page);return loadQuoteView();}
    if(action==="users-new")return openUserEditor();
    if(action==="users-edit")return openUserEditor(button.dataset.id);
    if(action==="users-refresh")return loadUsers();
    if(action==="support-new" && isAdmin()){
      const form = $("#support-create-form");
      form.reset();
      updateSupportInviteRole(form);
      $("#support-create-error").hidden=true;
      $("#support-create-dialog").showModal();
      return;
    }
    if((action==="users-trash" || action==="users-restore") && isAdmin())return changeUserTrash(button);
    if(action==="support-invite" && isAdmin())return supportInvite(button);
    if(action==="support-access" && isAdmin())return supportAccess(button);
    if(action==="support-copy" && isAdmin()){
      const link=$("#support-invitation-link");
      try { await navigator.clipboard.writeText(link.value);toast("Ссылка скопирована."); }
      catch { link.select();toast("Ссылка выделена. Скопируйте её вручную."); }
      return;
    }
    if(action==="assistant-refresh-config")return refreshAssistantConfig();
    if(action==="operator-refresh")return refreshInbox(state.inboxEpoch);
    if(action==="operator-select")return selectConversation(button.dataset.id);
    if(action==="operator-claim")return changeConversation(button.dataset.id,"claim");
    if(action==="operator-close")return changeConversation(button.dataset.id,"close");
    if(action==="page-sections"){state.sectionPage=button.dataset.id;return navigate("sections");}
    if(action==="language"){if(state.view==="faqs"&&state.lang!==button.dataset.lang)state.item=null;state.lang=button.dataset.lang;render();return;}
    if(action==="new-page"){navigate("pages");addRecord();return;}
    if(action==="new-record")return addRecord();
    if(action==="back-list"){state.item=null;render();return;}
    if(action==="menu-tab"){state.menu=button.dataset.menu;state.item=null;render();return;}
    if(action==="edit-record"){state.item=index;state.localPrice=false;ensurePriceLocales(records()[index]);render();return;}
    if(action==="translate-price"){state.localPrice=true;render();return;}
    if(action==="same-price"&&state.view==="priceEntries"){
      const item=records()[state.item],value=item.amountLocalized[state.lang];
      if(!confirm("Записать «"+value+"» в стоимость позиции на русском, кыргызском и английском?"))return;
      item.amount=value;for(const lang of langs)item.amountLocalized[lang]=value;
      state.localPrice=false;setDirty();render();return;
    }
    if(action==="duplicate-record")return duplicateRecord(index);
    if(action==="delete-record")return deleteRecord(index);
    if(action==="move-record"){const list=records(),next=index+Number(button.dataset.direction);if(next<0||next>=list.length)return;[list[index],list[next]]=[list[next],list[index]];setDirty();render();return;}
    if(action==="array-remove"){const list=read(path);list.splice(index,1);setDirty();render();return;}
    if(action==="array-move"){const list=read(path),next=index+Number(button.dataset.direction);if(next<0||next>=list.length)return;[list[index],list[next]]=[list[next],list[index]];setDirty();render();return;}
    if(action==="array-add"){
      const list=read(path);if(!Array.isArray(list))return;
      if(path[path.length-1]==="blocks"){const select=button.parentElement.querySelector("select");list.push(blockTemplate(select?.value||"text"));}
      else list.push(templateForArray(path,list));
      setDirty();render();return;
    }
    if(action==="new-category"){
      const key=prompt("Код направления: латинские буквы, цифры и дефисы (например, water-analysis).");if(key===null)return;
      if(!/^[a-z][a-z0-9-]{1,49}$/.test(key)||["constructor","prototype","__proto__"].includes(key)){toast("Используйте код длиной 2–50 символов: латинские буквы, цифры и дефисы.",true);return;}
      if(Object.hasOwn(state.content.categories.ru,key)){toast("Такой код направления уже существует.",true);return;}
      const name=prompt("Название направления на русском:");if(!name?.trim())return;
      for(const lang of langs)state.content.categories[lang][key]=lang==="ru"?name.trim():"";
      setDirty();render();return;
    }
    if(action==="delete-category"){
      const key=button.dataset.key;if((state.content.services||[]).some(item=>item.category===key)||(state.content.priceEntries||[]).some(item=>item.category===key)){toast("Сначала перенесите услуги и позиции прайса из этого направления.",true);return;}
      if(!confirm("Удалить направление на всех трёх языках?"))return;for(const lang of langs)delete state.content.categories[lang][key];setDirty();render();return;
    }
    if(action==="format"){
      const input=document.getElementById(button.dataset.field);if(!input)return;
      let before="",after="",selection=input.value.slice(input.selectionStart,input.selectionEnd),format=button.dataset.format;
      if(format==="br")before="<br>";else if(format==="a"){const url=prompt("Адрес ссылки:");if(url===null)return;const safe=safeUrl(url,false);if(!safe){toast("Укажите обычную ссылку https://, адрес страницы, mailto: или tel:.",true);return;}before='<a href="'+safe.replace(/"/g,"&quot;")+'">';after="</a>";}else{before="<"+format+">";after="</"+format+">";}
      const start=input.selectionStart,end=input.selectionEnd;input.value=input.value.slice(0,start)+before+selection+after+input.value.slice(end);write(JSON.parse(input.dataset.path),input.value);setDirty();input.focus();input.setSelectionRange(start+before.length,start+before.length+selection.length);return;
    }
    if(action==="preview"){
      const input=document.getElementById(button.dataset.field);if(!input)return;
      let preview=input.parentElement.querySelector(".rich-preview");if(preview){preview.remove();input.hidden=false;button.textContent="Предпросмотр";return;}
      preview=document.createElement("div");preview.className="rich-preview";preview.innerHTML=richPreview(input.value);input.hidden=true;input.insertAdjacentElement("afterend",preview);button.textContent="Редактировать";return;
    }
    if(action==="pick-media")return pickMedia(path);
    if(action==="select-media"){
      const file=state.media.find(item=>item.id===button.dataset.id);if(!file||!state.mediaPath)return;write(state.mediaPath,file.url);setDirty();$("#media-dialog").close();render();return;
    }
    if(action==="copy-media"){const file=state.media.find(item=>item.id===button.dataset.id);if(!file)return;try{await navigator.clipboard.writeText(file.url);toast("Ссылка скопирована.");}catch{prompt("Скопируйте адрес файла:",file.url);}return;}
    if(action==="save-media-alt"){
      const file=state.media.find(item=>item.id===button.dataset.id),input=[...document.querySelectorAll("[data-media-alt]")].find(input=>input.dataset.mediaAlt===button.dataset.id&&input.closest("dialog")?.open!==false);if(!file||!input)return;
      const alt=typeof file.alt==="object"?{...file.alt,[state.lang]:input.value}:input.value;await api("/api/admin/media/"+encodeURIComponent(file.id),{method:"PATCH",body:{alt}});file.alt=alt;toast("Описание файла сохранено.");return;
    }
    if(action==="delete-media"){
      const file=state.media.find(item=>item.id===button.dataset.id);if(!file)return;
      if(JSON.stringify(state.content).includes(file.url)){toast("Файл используется на сайте. Сначала замените его в материалах и сохраните изменения.",true);return;}
      if(!confirm("Удалить файл «"+file.filename+"» из медиатеки?"))return;
      await api("/api/admin/media/"+encodeURIComponent(file.id),{method:"DELETE"});toast("Файл удалён.");await loadMedia($("#media-dialog").open);return;
    }
    if(action==="export")return exportContent();
    if(action==="refresh-backups")return loadBackups();
    if(action==="restore-backup"){
      if(state.dirty){toast("Сначала сохраните текущие изменения кнопкой вверху панели. После этого можно восстановить выбранную версию.",true);return;}
      const backup=state.backups?.find(item=>item.id===button.dataset.id);if(!backup)return;
      if(!confirm("Восстановить версию № "+backup.revision+" от "+displayDate(backup.updatedAt||backup.createdAt)+"? Текущее содержимое сайта будет заменено и сохранено в истории."))return;
      state.restoring=true;state.busy=true;$("#workspace").inert=true;updateSaveState("Восстанавливаем версию…");
      try{
        const result=await api("/api/admin/backups/"+encodeURIComponent(backup.id)+"/restore",{method:"POST",body:{revision:state.revision}});
        state.content=result.content;state.revision=result.revision;state.dirty=false;state.item=null;drawNav();render();toast("Версия восстановлена. Сайт обновлён.");
      }catch(error){if(error.status===409&&error.code==="revision_conflict")$("#conflict-dialog").showModal();else toast(error.message,true);}
      finally{state.restoring=false;state.busy=false;$("#workspace").inert=false;updateSaveState();}
      return;
    }
    if(action==="reload-server"){if(!confirm("Заменить несохранённые изменения актуальной версией с сервера? Сначала скачайте свою копию, если она нужна."))return;const result=await api("/api/admin/content");state.content=result.content;state.revision=result.revision;state.dirty=false;state.item=null;$("#conflict-dialog").close();drawNav();render();updateSaveState();return;}
    if(action==="totp-setup"){
      const currentPassword=$("#totp-password").value;if(!currentPassword){toast("Введите текущий пароль.",true);return;}
      const result=await api("/api/admin/totp/setup",{method:"POST",body:{currentPassword}});state.totpSecret=result.secret;state.totpUrl=result.otpauthUrl;
      $("#totp-enroll").innerHTML='<div class="inline-notice"><p>В приложении Google Authenticator, Microsoft Authenticator или другом TOTP-аутентификаторе добавьте аккаунт вручную и введите ключ:</p><input readonly value="'+esc(result.secret)+'" aria-label="Секретный ключ аутентификатора"><p class="field-hint">Не передавайте этот ключ другим людям. Сохраните его в защищённом хранилище для восстановления доступа.</p></div><label>Код из приложения<input id="totp-enable-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}"></label><button type="button" class="button primary" data-action="totp-enable">Подтвердить и включить</button>';return;
    }
    if(action==="totp-enable"){await api("/api/admin/totp/enable",{method:"POST",body:{code:$("#totp-enable-code").value}});state.totpSecret=null;state.totpUrl=null;toast("Двухэтапная проверка включена.");await refreshTotp();return;}
    if(action==="totp-disable"){await api("/api/admin/totp/disable",{method:"POST",body:{currentPassword:$("#totp-password").value,code:$("#totp-disable-code").value}});toast("Двухэтапная проверка отключена.");await refreshTotp();return;}
  }
  document.addEventListener("click",event=>{
    const close=event.target.closest("[data-close-dialog]");if(close){document.getElementById(close.dataset.closeDialog)?.close();return;}
    const button=event.target.closest("[data-action]");if(!button)return;
    event.preventDefault();Promise.resolve(onAction(button)).catch(error=>toast(error.message,true));
  });
  document.addEventListener("input",event=>{
    const input=event.target;
    if(input.name === "username" && input.form?.id === "support-create-form") updateSupportInviteRole(input.form);
    const quoteForm=input.closest("[data-quote-editor]");
    if(quoteForm){quoteEdited(quoteForm);return;}
    if(Object.hasOwn(input.dataset,"sharedAmount")&&state.view==="priceEntries"){
      const item=records()[state.item];item.amount=input.value;for(const lang of langs)item.amountLocalized[lang]=input.value;
      setDirty();return;
    }
    if(input.id==="operator-reply"){state.inboxDrafts=state.inboxDrafts||{};state.inboxDrafts[input.dataset.conversationId]=input.value;return;}
    if(input.id==="operator-search"){state.inboxQuery=input.value;renderInboxList();return;}
    if(input.dataset.path&&!input.readOnly) {
      const path=JSON.parse(input.dataset.path),previous=read(path),type=input.dataset.valueType,value=type==="boolean"?input.checked:type==="number"?Number(input.value):input.value;write(path,value);
      if(path[0]==="priceEntries"&&path[3]==="en"){
        const item=records()[path[1]];
        if(path[2]==="detailLocalized")item.detail=value;
        if(path[2]==="amountLocalized")item.amount=value;
      }
      if(publicationViews.has(path[0])&&path.at(-1)==="status"){
        const record=read(path.slice(0,-1));
        if(Object.hasOwn(record,"enabled"))record.enabled=value==="published";
      }
      if(path[0]==="services"){
        const service=state.content.services[path[1]],page=state.content.pages.find(page=>page.kind==="service"&&page.serviceId===service.id);
        if(page){if(path[2]==="status")page.status=service.status;if(path[2]==="name")page.title=clone(service.name);if(path[2]==="desc")page.description=clone(service.desc);}
        if(path[2]==="desc"&&langs.includes(path[3])){const detail=state.content.serviceContent?.[service.id]?.[path[3]];if(detail&&(!detail.lead||detail.lead===previous))detail.lead=value;}
      }
      if(path[0]==="pages"){
        const page=state.content.pages[path[1]],service=page.kind==="service"&&state.content.services.find(service=>service.id===page.serviceId);
        if(service){if(path[2]==="status")service.status=page.status;if(path[2]==="title")service.name=clone(page.title);if(path[2]==="description"){service.desc=clone(page.description);const detail=state.content.serviceContent?.[service.id]?.[path[3]];if(detail&&(!detail.lead||detail.lead===previous))detail.lead=value;}}
        if(page.kind==="about"&&langs.includes(path[3])){const about=state.content.aboutContent?.[path[3]];if(about&&path[2]==="title")about.title=value;if(about&&path[2]==="description")about.lead=value;}
      }
      setDirty();return;
    }
    if(input.id==="collection-search"){state.query=input.value;const query=input.value.toLocaleLowerCase("ru");document.querySelectorAll("[data-record-row]").forEach(row=>row.hidden=!row.dataset.search.includes(query));}
    if(input.id==="copy-search"){const query=input.value.toLocaleLowerCase("ru");document.querySelectorAll("[data-copy-entry]").forEach(entry=>entry.hidden=!entry.dataset.search.includes(query));}
    if(Object.hasOwn(input.dataset,"mediaSearch")){const query=input.value.toLocaleLowerCase("ru");const scope=input.closest("dialog")||$("#workspace");scope.querySelectorAll("[data-media-card]").forEach(card=>card.hidden=!card.dataset.search.includes(query));}
  });
  document.addEventListener("change",event=>{
    const input=event.target;
    if(input.hasAttribute("data-support-prices") && isAdmin()){savePricePermission(input);return;}
    if(input.id==="operator-online"){setOperatorAvailability(input.checked).catch(error=>toast(error.message,true));return;}
    if(input.id==="operator-status-filter"){state.inboxFilter=input.value;renderInboxList();return;}
    if(Object.hasOwn(input.dataset,"assistantDay")){
      const assistant=ensureAssistant(),day=Number(input.dataset.assistantDay);
      assistant.hours.weekdays=input.checked?[...new Set([...assistant.hours.weekdays,day])].sort((a,b)=>a-b):assistant.hours.weekdays.filter(value=>value!==day);
      setDirty();return;
    }
    if(input.id==="copy-group"){state.copyGroup=input.value;render();}
    if(input.id==="section-page-filter"){state.sectionPage=input.value;render();}
    if(input.id==="faq-page-filter"){state.faqService=input.value;state.item=null;state.query="";render();}
    if(Object.hasOwn(input.dataset,"mediaUpload"))upload(input.files[0],input.dataset.mediaUpload==="dialog",input).catch(error=>toast(error.message,true));
  });
  $("#save-button").addEventListener("click",save);
  document.addEventListener("submit",event=>{
    if(event.target.matches("[data-journal-form]")){
      event.preventDefault();
      if(isAdmin() && state.view==="inquiries")submitJournal(event.target).catch(error=>toast(error.message,true));
      return;
    }
    if(event.target.matches("[data-quote-editor]")){event.preventDefault();saveQuoteEditor(event.target).catch(error=>toast(error.message,true));return;}
    if(event.target.id==="operator-reply-form"){event.preventDefault();sendOperatorReply(event.target).catch(error=>toast(error.message,true));}
    if(event.target.id==="support-create-form"){event.preventDefault();createSupportUser(event.target);return;}
    if(event.target.id==="user-form"){event.preventDefault();saveUser(event.target);}
  });
  $("#user-editor-dialog").addEventListener("close",()=>$("#user-form").reset());
  $("#support-invitation").addEventListener("close",()=>{$("#support-invitation-link").value="";});
  document.addEventListener("visibilitychange",()=>{if(state.view!=="assistantInbox")return;if(document.visibilityState==="hidden")stopOperatorRuntime(true);else startOperatorRuntime();});
  window.addEventListener("pagehide",()=>stopOperatorRuntime(false,{keepalive:true}));
  $("#sidebar-toggle").addEventListener("click",()=>{const open=!document.body.classList.contains("sidebar-open");document.body.classList.toggle("sidebar-open",open);$("#sidebar-shade").hidden=!open;$("#sidebar-toggle").setAttribute("aria-expanded",String(open));$(".admin-main").inert=open;if(open)$("#admin-sidebar a")?.focus();});
  $("#sidebar-shade").addEventListener("click",closeSidebar);
  $("#account-button").addEventListener("click",()=>openAccount().catch(error=>toast(error.message,true)));
  $("#auth-form").addEventListener("submit",async event=>{
    event.preventDefault();const button=$("#auth-submit"),errorBox=$("#auth-error");button.disabled=true;errorBox.hidden=true;
    try{
      const body={username:$("#auth-username").value.trim(),password:$("#auth-password").value,code:$("#auth-code")?.value||""};if(state.setup)body.token=$("#setup-token").value.trim();
      const result=await api(state.setup?"/api/admin/setup":"/api/admin/login",{method:"POST",body});state.setup=false;$("#auth-form").reset();state.csrf=result.csrfToken||"";await enterApp(result);
    }catch(error){errorBox.textContent=error.message;errorBox.hidden=false;}
    finally{button.disabled=state.setup&&!state.setupAvailable;}
  });
  $("#password-form").addEventListener("submit",async event=>{
    event.preventDefault();const form=event.currentTarget,fields=new FormData(form),message=$("#password-message");message.hidden=true;
    if(state.dirty){message.textContent="Сначала закройте это окно и сохраните изменения содержимого сайта.";message.className="form-message error";message.hidden=false;return;}
    if(fields.get("newPassword")!==fields.get("repeatPassword")){message.textContent="Новые пароли не совпадают.";message.className="form-message error";message.hidden=false;return;}
    try{await api("/api/admin/password",{method:"POST",body:{currentPassword:fields.get("currentPassword"),newPassword:fields.get("newPassword")}});form.reset();$("#account-dialog").close();state.content=null;state.csrf="";showAuth({setupRequired:false});toast("Пароль изменён. Войдите с новым паролем.");}
    catch(error){message.textContent=error.message;message.className="form-message error";message.hidden=false;}
  });
  $("#logout-button").addEventListener("click",async()=>{
    if((state.dirty||digestEdited())&&!confirm("Выйти без сохранения изменений?"))return;
    stopOperatorRuntime(false);
    try{await api("/api/admin/logout",{method:"POST",body:{}});$("#account-dialog").close();state.content=null;state.csrf="";state.dirty=false;showAuth({setupRequired:false});}catch(error){toast(error.message,true);}
  });
  $("#account-dialog").addEventListener("close",()=>{state.totpSecret=null;state.totpUrl=null;$("#totp-section")?.replaceChildren();});
  document.addEventListener("keydown",event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="s"&&state.content){event.preventDefault();save();}if(event.key==="Escape")closeSidebar();});
  window.addEventListener("beforeunload",event=>{if(state.dirty||digestEdited()){event.preventDefault();event.returnValue="";}});
  window.addEventListener("resize",()=>{if(window.innerWidth>760)closeSidebar();});
  async function boot(){try{const session=await api("/api/admin/session");if(session.authenticated)await enterApp(session);else showAuth(session);}catch(error){$("#boot-screen").innerHTML='<span class="brand-mark"><img src="/assets/sael-logo-mark.svg" alt="SAEL"></span><p>'+esc(error.message)+'</p><p>Проверьте, что сайт запущен через server.js, затем обновите страницу.</p>';}}
  boot();
})();

