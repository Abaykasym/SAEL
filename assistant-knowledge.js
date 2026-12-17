"use strict";

/* Retrieval contains public, currently visible material and explicitly published assistant knowledge. */
const LANGUAGES = ["ru", "kg", "en"];
const { retrieveEnvironment } = require("./assistant-environment");
const { retrieveClientQuestion } = require("./assistant-client-questions");
const { retrieveService, deadline } = require("./assistant-services");
const STOP = new Set(["как","для","что","это","или","мне","вас","ли","по","на","вы","мы","где","можно","посмотреть","нужно","the","and","what","how","for","can","you","are","with","where","find","do","does","is","of","to","in","my","me","бир","менен","кантип","кайдан","көрүүгө","болот"]);
function plain(value) {
  return String(value ?? "").replace(/<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ").replace(/<[^>]*>/g, " ")
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, entity => ({ "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" })[entity])
    .replace(/\s+/g, " ").trim();
}
function text(value, locale) { return plain(typeof value === "string" ? value : value?.[locale] || ""); }
function publicItem(item) { return !!item && item.status !== "draft" && item.enabled !== false; }
function flatten(value, locale) {
  if (typeof value === "string" || typeof value === "number") return plain(value);
  if (Array.isArray(value)) return value.map(item => flatten(item, locale)).filter(Boolean).join(" · ");
  if (!value || typeof value !== "object") return "";
  if (LANGUAGES.some(lang => Object.hasOwn(value, lang))) return text(value, locale);
  return Object.entries(value).filter(([key]) => !["sourceUrl", "id", "url", "src", "photo", "status", "enabled"].includes(key)).map(([, item]) => flatten(item, locale)).filter(Boolean).join(" · ");
}
// Inflected matrix and service names must match even in short words such as «воды».
// Keep instrument models, chemical symbols and price codes intact.
const wordFamilies = [
  [/^руд(?:а|ы|у|е|ой|ах|ами|анын|аны|ада|адагы|алар\p{L}*)?$|^ores?$/u, "ore"],
  [/^керн(?:ы|а|у|е|ди|дин|ин|инде|деги|дер\p{L}*)?$|^cores?$/u, "core"],
  [/^экологи\p{L}*$/u, "environment"],
  [/^вод(?:а|ы|у|е|ой|ою|ах|ами)?$|^water$|^суу(?:ну|нун|да|га|лар\p{L}*)?$/u, "water"],
  [/^почв\p{L}*$|^soil[s]?$|^топурак\p{L}*$/u, "soil"],
  [/^пыл(?:ь|и|ью|ев\p{L}*)$|^dust$|^чаң\p{L}*$/u, "dust"],
  [/^золот\p{L}*$|^gold$|^алтын\p{L}*$/u, "gold"],
  [/^серебр\p{L}*$|^silver$|^күмүш\p{L}*$/u, "silver"],
  [/^флотац\p{L}*$|^flotat\p{L}*$/u, "flotation"],
  [/^инспек\p{L}*$|^inspect\p{L}*$/u, "inspection"],
  [/^прайс\p{L}*$|^цен(?:а|ы|у|е|ой|ам|ах)?$|^стоимост\p{L}*$|^prices?$|^pricing$|^costs?$|^баа\p{L}*$/u, "price"],
];
function stem(word) {
  const family = wordFamilies.find(([pattern]) => pattern.test(word));
  if (family) return family[1];
  if (/^[а-я]{5,}$/u.test(word)) return word.replace(/(иями|ами|ями|ого|его|ому|ему|ыми|ими|ов|ев|ам|ям|ах|ях|ой|ей|ая|ое|ые|ие|ых|ий|ый|ую|а|ы|и|у|е)$/u, ending => word.length - ending.length >= 3 ? "" : ending);
  return word;
}
const conversational = new Set([
  "пожалуйста","проводят","проводится","проводите","проводить","делают","делается","делаете","вашей","ваша","скажите","расскажите","меня","интересует","такой","такое","которые","какие","какой","какая","какую","ваш","при","сколько","стоит","стоят","применяете","нужна","нужны","чего","саэл","принимаете",
  "sael","do","did","does","please","your","tell","about","which","would","could","these","that","this","the","are","our","what","much","accept",
  "кандай","үчүн","жана","жөнүндө"
]);
const commonSubject = new Set(["анализ","анализы","анализов","анализа","анализу","проб","проба","пробы","пробах","образца","образцов","образцы","образец","лаборатория","лаборатории","исследования","исследование","analysis","analyse","analyze","test","tests","testing","sample","samples","laboratory","laboratories","lab","кызмат","талдоо","талдоону","анализди","үлгү","үлгүлөрдү","үлгүсүн"].map(stem));
function tokens(value) {
  const words = plain(value).normalize("NFKC").toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) || [];
  return [...new Set(words.filter(word => word.length > 1 && !STOP.has(word) && !conversational.has(word)).map(stem))];
}
function visibleBlocks(blocks, locale) {
  return (Array.isArray(blocks) ? blocks : []).filter(publicItem).map(block => [text(block.text, locale), block.type === "list" ? flatten(block.items, locale) : "", block.type === "image" ? text(block.alt, locale) : ""].filter(Boolean).join(" · ")).filter(Boolean).join(" · ");
}
function pageUrl(page) {
  if (!page) return "";
  if (page.kind === "home") return "index.html";
  if (page.kind === "about") return "about.html";
  if (page.kind === "service") return "service.html?service=" + encodeURIComponent(page.serviceId || "");
  if (page.kind === "custom") return "page.html?slug=" + encodeURIComponent(page.slug || "");
  return "";
}
function buildKnowledge(content = {}, requestedLocale = "ru") {
  const locale = LANGUAGES.includes(requestedLocale) ? requestedLocale : "ru", docs = [], copy = content.copy?.[locale] || {}, settings = content.settings || {};
  const pages = (content.pages || []).filter(page => publicItem(page) && page.status === "published" && text(page.title, locale));
  const sections = Array.isArray(content.sections) ? content.sections : [];
  const home = pages.find(page => page.kind === "home"), about = pages.find(page => page.kind === "about");
  const aliases = page => [page.id, page.kind === "service" ? "service:" + page.serviceId : page.kind === "custom" ? "custom:" + page.slug : page.kind];
  function sectionFor(page, targetId) { return page ? sections.filter(section => aliases(page).includes(section.page) && (section.targetId || section.id) === targetId).at(-1) : null; }
  function visible(page, targetId) { return publicItem(sectionFor(page, targetId)); }
  function add(id, title, body, url, kind = "site", tags = "", passages = [], summary = "") {
    title = plain(title); body = plain(body);
    if (!title || !body) return;
    const doc = { id, title, text: body.slice(0, 9000), url: typeof url === "string" ? url : "", kind, tokens: tokens(title + " " + tags + " " + body), titleTokens: tokens(title), tagTokens: tokens(tags), passages, summary };
    docs.push(doc);
    return doc;
  }
  const group = prefix => Object.entries(copy).filter(([key]) => key.startsWith(prefix + ".") && !/(?:cta|link|eyebrow|placeholder|sending|success|error|demo|endpoint|status|\.th\d|\.choose|\.empty|\.prompt|\.code|\.filter|\.search|\.request)/i.test(key)).map(([, value]) => plain(value)).filter(Boolean).join(" · ");
  const servicePages = new Map();
  const services = (content.services || []).filter(service => {
    const page = pages.find(page => page.kind === "service" && page.serviceId === service.id);
    if (!publicItem(service) || !page) return false;
    servicePages.set(service.id, page); return true;
  });
  // Contact details are visible in the shared footer even if the home contact section is hidden.
  const contactUrl = visible(home, "contacts") ? "index.html#contacts" : pageUrl(home || about || pages[0]);
  add("contacts", { ru: "Контакты и режим работы SAEL", kg: "SAEL байланыштары жана иш убактысы", en: "SAEL contact details and office hours" }[locale], [text(settings.address, locale), text(settings.hours, locale), settings.phone, settings.phoneSecondary, settings.email].filter(Boolean).join(" · "), contactUrl, "contact", "адрес контакты телефон почта график часы address contacts phone email opening working hours дарек байланыш телефон иш убактысы");
  if (home) {
    const groups = [["hero", "hero"], ["about", "about"], ["services", "services"], ["quality", "quality"], ["equipment", "equipment"], ["process", "process"], ["clients", "clients"], ["samples", "requirements-band"], ["price", "price"], ["faq", "faq"], ["partners", "partners"], ["contact", "contacts"]];
    for (const [prefix, target] of groups) {
      if (!visible(home, target)) continue;
      const extras = prefix === "about" ? Object.entries(copy).filter(([key]) => key.startsWith("stat.")).map(([, value]) => plain(value)).join(" · ") : prefix === "process" ? flatten(content.processSteps?.[locale], locale) : prefix === "clients" ? flatten(content.clientSteps?.[locale], locale) : "";
      add("home-" + prefix, plain(copy[prefix + ".title"] || prefix), [group(prefix), extras].filter(Boolean).join(" · "), "index.html#" + target);
    }
    if (visible(home, "services")) {
      add("overview-services", plain(copy["services.title"]) || { ru: "Как выбрать анализ SAEL", kg: "SAEL анализин кантип тандоо керек", en: "Choosing a SAEL analysis" }[locale], [plain(copy["services.intro"]), ...services.map(service => text(service.name, locale) + ": " + text(service.desc, locale))].filter(Boolean).join(" · "), "index.html#services", "overview", "выбор выбрать подобрать анализ направление услуги choose select analysis service services керектүү анализди кантип тандайм кызмат кызматтар тандоо");
    }
    if (visible(home, "price")) {
      add("overview-prices", plain(copy["price.title"]) || { ru: "Прайс-лист SAEL", kg: "SAEL баалары", en: "SAEL price list" }[locale], [plain(copy["price.intro"]), plain(copy["price.filter"]), plain(copy["price.note"]), settings.pricePdf ? plain(copy["price.pdf"]) : ""].filter(Boolean).join(" · "), "index.html#price", "overview", "цена цены прайс расценки стоимость посмотреть price prices pricing rates cost costs pricelist баа баалар бааларды баасы нарк");
    }
    if (visible(home, "requirements-band")) add("overview-samples", plain(copy["samples.title"]) || { ru: "Подготовка и отправка образцов", kg: "Үлгүлөрдү даярдоо жана жөнөтүү", en: "Preparing and sending samples" }[locale], group("samples"), "index.html#requirements-band", "overview", "образцы пробы подготовить отправить упаковка prepare preparation send shipment samples sample packaging үлгү үлгүлөрдү даярдап даярдоо жөнөтөм жөнөтүү");
    if (visible(home, "faq")) for (const [index, pair] of (content.faqs?.[locale] || []).entries()) if (Array.isArray(pair)) add("faq-" + index, pair[0], pair[1], "index.html#faq", "faq");
    if (visible(home, "partners")) add("partners", plain(copy["partners.title"]) || "SAEL", (content.partners || []).filter(publicItem).map(item => plain(item.name)).join(" · "), "index.html#partners", "site", "partners clients партнёры клиенты өнөктөштөр кардарлар");
    if (visible(home, "contacts")) add("quote-request", plain(copy["form.eyebrow"] || copy["form.title"]), [plain(copy["form.fileNote"]), plain(copy["form.attach"]), plain(copy["quote.body"])].filter(Boolean).join(" · "), "index.html#request", "site", "техническое задание вложение файл размер запрос предложение technical specification attachment file size quote request document техникалык тапшырма файл өлчөм сунуш");
  }
  for (const service of services) {
    const page = servicePages.get(service.id), details = content.serviceContent?.[service.id]?.[locale] || {}, url = pageUrl(page);
    const body = [text(service.desc, locale), plain(details.lead), flatten(details.facts, locale)];
    if (visible(page, "detail-overview")) body.push(plain(details.overviewTitle), Array.isArray(details.overview) ? flatten(details.overview, locale) : text(service.method, locale));
    if (visible(page, "detail-methods")) body.push(plain(details.methodsTitle), flatten(details.methods, locale));
    if (visible(page, "detail-samples")) body.push(text(service.samples, locale), flatten(details.sampleTags, locale), Array.isArray(details.requirements) ? flatten(details.requirements, locale) : text(service.requirements, locale), plain(details.note));
    if (visible(page, "detail-result")) body.push(plain(details.result) || text(service.result, locale));
    if (visible(page, "detail-faq")) body.push(flatten(details.faq, locale));
    const passages = [];
    if (visible(page, "detail-methods") && Array.isArray(details.methods)) {
      for (const method of details.methods.filter(publicItem)) {
        if (plain(method.title) && plain(method.text)) passages.push({ kind: "method", title: plain(method.title), text: plain(method.text) });
      }
    }
    if (visible(page, "detail-faq") && Array.isArray(details.faq)) {
      for (const pair of details.faq) {
        if (Array.isArray(pair) && plain(pair[0]) && plain(pair[1])) passages.push({ kind: "faq", title: plain(pair[0]), text: plain(pair[1]) });
      }
    }
    const doc = add("service-" + service.id, text(service.name, locale) || text(page.title, locale), body.filter(Boolean).join(" · "), url, "service", service.category, passages, plain(details.lead) || text(service.desc, locale));
    if (doc) {
      doc.serviceId = service.id;
      doc.category = service.category;
      if (visible(page, "detail-samples")) {
        doc.sampleTags = (details.sampleTags || []).map(plain).filter(Boolean);
        doc.sampleDescription = text(service.samples, locale);
        doc.requirements = (details.requirements || []).map(plain).filter(Boolean);
        doc.pricingNote = plain(details.note);
      }
    }
  }
  const allPrices = (content.priceEntries || []).filter(publicItem), homePrices = visible(home, "price"), priceAccess = new Map();
  if (homePrices) for (const item of allPrices) priceAccess.set(item, "index.html?category=" + encodeURIComponent(item.category || "") + "#price");
  else for (const service of services) {
    const page = servicePages.get(service.id); if (!visible(page, "detail-pricing")) continue;
    const catalog = allPrices.filter(item => item.category === service.category), examples = service.id === "metallurgy" ? catalog.slice(-3) : catalog.slice(0, 3);
    for (const item of examples) if (!priceAccess.has(item)) priceAccess.set(item, pageUrl(page) + "#detail-pricing");
  }
  for (const [item, url] of priceAccess) {
    const detail = homePrices ? text(item.detailLocalized, locale) || text(content.priceTranslations?.details?.[item.detail], locale) || (locale === "en" ? plain(item.detail) : "") : "";
    const amount = text(item.amountLocalized, locale) || text(content.priceTranslations?.amounts?.[item.amount], locale) || plain(item.amount);
    const doc = add("price-" + (item.id || item.code || allPrices.indexOf(item)), text(item.title, locale), [plain(item.code), detail, amount, "USD", plain(copy["price.note"])].filter(Boolean).join(" · "), url, "price", plain(item.code), [], [plain(item.code), amount].filter(Boolean).join(" · "));
    if (doc) doc.price = { category: item.category, code: plain(item.code), amount, detail };
  }
  if (about) {
    const details = content.aboutContent?.[locale] || {}, body = [plain(details.lead)];
    for (const [key, label] of [["registration", "one"], ["opening", "two"], ["samples", "three"]]) body.push([plain(copy["stat." + key + "Value"]), plain(copy["stat." + label])].filter(Boolean).join(" "));
    add("about", plain(details.title) || text(about.title, locale), body.filter(Boolean).join(" · "), "about.html");
    const map = [["company-overview", ["overviewTitle", "overview"]], ["company-history", ["historyTitle", "timeline"]], ["company-services", ["capabilitiesTitle", "capabilities"]], ["equipment", ["equipmentTitle", "equipmentIntro"]], ["company-quality", ["qualityTitle", "qualityText", "qualityBullets"]], ["company-next", ["ctaTitle", "ctaText"]]];
    for (const [target, keys] of map) if (visible(about, target)) {
      const values = keys.map(key => key === "capabilities" && Array.isArray(details[key]) ? flatten(details[key].map(item => Array.isArray(item) ? item.slice(0, 2) : item), locale) : flatten(details[key], locale));
      add("about-" + target, plain(details[keys[0]]) || text(about.title, locale), values.join(" · "), "about.html#" + target);
    }
  }
  const homeQuality = visible(home, "quality");
  if (homeQuality) for (const doc of (content.documents || []).filter(publicItem)) add("document-" + doc.id, text(doc.title, locale), text(doc.caption, locale), doc.url || "index.html#certificates", "document", "ISO 17025 17020 аккредитация сертификат certificate accreditation аттестат");
  const homeEquipment = visible(home, "equipment"), aboutEquipment = visible(about, "equipment");
  if (homeEquipment || aboutEquipment) for (const item of (content.equipment || []).filter(publicItem)) {
    if (!aboutEquipment && item.showOnHome === false) continue;
    add("equipment-" + item.id, plain(item.model), [plain(item.type), plain(item.manufacturer), text(item.description, locale)].filter(Boolean).join(" · "), aboutEquipment ? "about.html#equipment" : "index.html#equipment", "equipment");
  }
  for (const page of pages) {
    const blocks = visibleBlocks(page.blocks, locale);
    if (page.kind === "custom") add("page-" + page.id, text(page.title, locale), [text(page.description, locale), blocks].filter(Boolean).join(" · "), pageUrl(page));
    else if (blocks) add("page-blocks-" + page.id, text(page.title, locale), blocks, pageUrl(page));
    for (const section of sections.filter(section => aliases(page).includes(section.page) && publicItem(section))) {
      const body = visibleBlocks(section.blocks, locale); if (!body) continue;
      const target = section.targetId || section.id;
      // Duplicate target IDs follow the last record, exactly as the public renderer does.
      if (sectionFor(page, target) !== section) continue;
      add("section-" + section.id, text(section.title, locale) || text(page.title, locale), body, pageUrl(page) + "#" + encodeURIComponent(target));
    }
  }
  for (const article of content.assistant?.knowledge || []) if (publicItem(article) && article.status === "published") add("knowledge-" + article.id, text(article.title, locale), text(article.text, locale), "", "approved", plain(article.tags));
  return docs;
}
function retrieve(content, question, locale = "ru", conversation) {
  const source = plain(question), query = tokens(source), docs = buildKnowledge(content, locale);
  const specific = /(?:золот|алтын|gold|серебр|silver|күмүш|платин|platin|паллад|pallad|вод[аыуе]|почв|пыл[ьи]|суу|топурак|чаң|water|soil|dust|ICP[\s-]?(?:MS|AES|OES)|пробоподготов|металлург|metallurg|эколог|environment|inspection|инспек|флотац|flotat|выщелач|leach|\b(?:Au|Ag|Pt|Pd)\b|\b[a-z]{1,5}\d+[a-z]?\b)/iu.test(source);
  const priceIntent = /(?:цен[аыуе]|прайс|расцен|стоимост|сколько.{0,20}стоит|\bprices?\b|pricing|price[\s-]?list|\bcosts?\b|\brates?\b|how much|баа|баасы|баалар)/iu.test(source);
  const sampleIntent = /(?:подгот|отправ|упаков|маркир|транспорт|документ|prepare|preparation|send|ship|packag|label|paperwork|documents?|даярд|жөнөт|таңгак|документ)/iu.test(source) && /(?:проб|образ|sample|үлг)/iu.test(source);
  const choiceIntent = /(?:выбра|подобра|choos|select|танда|керектүү.*анализ)/iu.test(source) && !specific;
  const contactIntent = /(?:адрес|телефон|почт|\bemail\b|\baddress\b|\bcontacts?\b|\bphone\b|дарек|байланыш|где.{0,30}(?:наход|лаборат|sael)|where.{0,30}(?:laborator|sael)|кайдасыздар|кайда.{0,30}(?:лаборат|sael)|(?:лаборат|sael).{0,30}кайда)/iu.test(source);
  const hoursIntent = /(?:режим.{0,16}работ|график.{0,16}(?:работ|при[её]м)|час[ыа].{0,8}работ|когда.{0,15}работ|opening hours|working hours|office hours|иш\s*убак)/iu.test(source);
  const normalizedQuestion = source.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const exact = docs.find(doc => ["approved","faq"].includes(doc.kind) && doc.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === normalizedQuestion);
  if (exact) return [{ ...exact, kind: exact.kind === "faq" ? "answer" : exact.kind, score: 100 }];
  const clientAnswer = retrieveClientQuestion(content, source, locale, docs, conversation);
  if (clientAnswer !== null) return clientAnswer;
  function byIds(ids) {
    return ids.flatMap((id, index) => {
      const doc = docs.find(item => item.id === id);
      return doc ? [{ ...doc, score: 100 - index }] : [];
    });
  }
  const resultTopic = /(?:результат|\bresults?\b|жыйынтык)/iu.test(source);
  const delivery = /(?:получ|выда|переда|присыла|пришл|отправ|receive|get |send |sent |ал[ау]|бер[ие])/iu.test(source);
  if (resultTopic && delivery && !specific && !deadline.test(source) && !/(?:сколько|когда|дн[ея]|when|качан)/iu.test(source)) {
    const process = docs.find(doc => doc.id === "home-process");
    const deliverySteps = process && (content.processSteps?.[locale] || []).filter(step => Array.isArray(step) && /(?:результат|передач|reporting|client delivery|жыйынтык|кардарга берүү)/iu.test(plain(step[0]))).map(step => plain(step[1])).filter(Boolean);
    if (deliverySteps?.length) return [{ ...process, kind: "answer", text: deliverySteps.join(" "), score: 100 }];
  }
  if (hoursIntent || (contactIntent && (!specific || /(?:адрес|телефон|\bcontacts?\b|\baddress\b|\bphone\b|дарек)/iu.test(source)))) return byIds(["contacts"]);
  const environmental = retrieveEnvironment(content, source, locale, docs);
  if (environmental !== null) return environmental;
  const serviceAnswer = retrieveService({content, question: source, locale, docs, conversation, tokens});
  if (serviceAnswer !== null) return serviceAnswer;
  if (!query.length) return [];
  const codeWords = query.filter(word => /^(?=[a-z\d]*[a-z])(?=[a-z\d]*\d)[a-z\d]+$/i.test(word));
  if (codeWords.length) {
    const prices = docs.filter(doc => doc.kind === "price" && codeWords.some(code => doc.tagTokens.includes(code)));
    if (prices.length) return prices.slice(0, 6).map(doc => ({ ...doc, score: 100 }));
  }
  const topic = query.filter(word => !commonSubject.has(word) && word !== "price");
  const priceNavigation = /^(?:скачать|лист|прайслист|услуг[а-я]*|расценк[а-я]*|ценник|pdf|download|list|rates?|services?|кызмат\p{L}*)$/u;
  if (priceIntent && !specific && topic.every(word => priceNavigation.test(word))) return byIds(["overview-prices"]);
  if (choiceIntent) return byIds(["overview-services"]);
  if (sampleIntent && !specific) return byIds(["overview-samples", "service-preparation"]);
  if (!topic.length) return query.some(word => commonSubject.has(word)) ? byIds(["overview-services"]) : [];
  // Rare terms such as a model or method identify the subject. Generic «анализ» or
  // «проб» alone must never connect a question to a different field of the laboratory.
  const weights = new Map(topic.map(word => {
    const frequency = docs.filter(doc => doc.tokens.includes(word)).length;
    return [word, 1 + Math.log((docs.length + 1) / (1 + frequency))];
  }));
  const weightOf = terms => terms.reduce((sum, word) => sum + (weights.get(word) || 0), 0);
  const ranked = [];
  for (const doc of docs) {
    if (doc.kind === "price" && !priceIntent) continue;
    const matches = topic.filter(word => doc.tokens.includes(word));
    if (!matches.length || matches.length < Math.ceil(topic.length * 0.75)) continue;
    let score = weightOf(matches) + 2 * weightOf(matches.filter(word => doc.titleTokens.includes(word)));
    if (doc.kind === "approved") score += 2 * weightOf(matches.filter(word => doc.tagTokens.includes(word)));
    let bestPassage = null, bestStrength = 0, matchingMethods = 0;
    for (const passage of doc.passages || []) {
      const heading = tokens(passage.title), hits = matches.filter(word => heading.includes(word));
      if (!hits.length) continue;
      if (passage.kind === "method") matchingMethods++;
      // For a short material query, prefer its named method over a detailed FAQ
      // that mentions the material incidentally (e.g. a question about a container).
      const strength = weightOf(hits) * (1 + hits.length / Math.max(1, heading.length));
      if (strength > bestStrength) { bestStrength = strength; bestPassage = passage; }
    }
    score += bestStrength;
    if (doc.kind === "price" && priceIntent) score *= 2;
    if (doc.kind === "approved") score *= 1.25;
    if (doc.kind === "service" || doc.kind === "equipment") score *= 1.15;
    if (doc.kind === "overview" || doc.kind === "site") score *= 0.7;
    let answerText = bestPassage?.text || doc.text;
    if (doc.kind === "service" && doc.summary) {
      const hasSubject = matches.some(word => doc.titleTokens.includes(word));
      if (!bestPassage || (bestPassage.kind === "method" && (hasSubject || (topic.length === 1 && matchingMethods > 1)))) answerText = doc.summary;
    }
    ranked.push({ ...doc, answerText, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  const relevant = ranked.filter(doc => doc.score >= ranked[0].score * 0.7).slice(0, 4);
  const priceOptions = relevant.filter(doc => doc.kind === "price");
  if (priceIntent && priceOptions.length > 1 && priceOptions[0] === relevant[0] && priceOptions.every(doc => doc.url === priceOptions[0].url)) {
    const intro = { ru: "В опубликованном прайсе есть несколько вариантов. Например", kg: "Жарыяланган баа тизмесинде бир нече вариант бар. Мисалы", en: "The published price list includes several options. For example" }[locale];
    const lines = priceOptions.slice(0, 3).map(doc => doc.title + " — " + doc.summary);
    return [{ ...priceOptions[0], title: { ru: "Прайс-лист SAEL", kg: "SAEL баалары", en: "SAEL price list" }[locale], kind: "answer", answerText: [intro, ...lines].join("\n"), score: 100 }];
  }
  return relevant;
}
module.exports = { buildKnowledge, retrieve };
