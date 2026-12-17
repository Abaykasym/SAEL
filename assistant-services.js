"use strict";

const { servicePriceAnswers } = require("./assistant-service-prices");
const { stripStandardModifiers } = require("./assistant-client-questions");

// These identify a visitor's subject. Every answer, method, price and source
// is resolved separately from the current published records in their language.
const serviceNames = [
  ["preparation", /пробоподготов\p{L}*|подготовк\p{L}*\s+(?:геологических\s+)?(?:проб|образц)\p{L}*|sample preparation|үлгү(?:нү|лөрдү)?\s+даярд\p{L}*/iu],
  ["precious-metals", /драг(?:оценн\p{L}*\s+)?металл\p{L}*|благородн\p{L}*\s+металл\p{L}*|precious metals?|баалуу металл\p{L}*/iu],
  ["multi-element", /много[\s-]?элемент\p{L}*|мультиэлемент\p{L}*|multi[\s-]?element\p{L}*|көп[\s-]?элемент\p{L}*/iu],
  ["metallurgy", /металлург\p{L}*|metallurg\p{L}*/iu],
  ["environment", /эколог\p{L}*|окружающ\p{L}*\s+сред\p{L}*|environment\p{L}*|ecolog\p{L}*|айлана[\s-]*чөйрө\p{L}*/iu],
  ["inspection", /инспек\p{L}*|inspect\p{L}*|контрол\p{L}*\s+(?:отгрузк|приемк|партии)|cargo sampling/iu]
];
const materials = [
  ["environment", /^(?:вод[аыуе]|водой|water|groundwater|soil\p{L}*|dust|почв\p{L}*|пыл[ьиью]+|суу\p{L}*|топурак\p{L}*|чаң\p{L}*)$/u],
  ["precious-metals", /^(?:золот\p{L}*|серебр\p{L}*|платин\p{L}*|паллади\p{L}*|gold|silver|platinum|palladium|au|ag|pt|pd|алтын\p{L}*|күмүш\p{L}*|bleg)$/u]
];
const techniqueTopics = [
  ["metallurgy", /(?:цианидн|кислотн)\p{L}*\s+раствор\p{L}*|(?:cyanide|acid) solution|активированн\p{L}*\s+угл\p{L}*|activated carbon|(?:слитк|слиток)/iu],
  ["preparation", /подготовк\p{L}*\s+(?:керн|руд|пород)\p{L}*/iu],
  ["preparation", /(?:готов(?:ите|ят)|подготавлива\p{L}*|подготовить)\s+(?:буров\p{L}*\s+)?(?:керн|руд[уы]|пород[уы])(?!\p{L})/iu],
  ["preparation", /\b(?:prepar(?:e|ing|ation)(?:\s+of)?\s+(?:a\s+|the\s+)?(?:drill\s+)?core|(?:drill\s+)?core(?:\s+samples?)?\s+(?:preparation|(?:is\s+|are\s+)?prepared))\b|керн\p{L}*(?:\s+\p{L}+){0,4}\s+даярд\p{L}*/iu],
  ["metallurgy", /флотац\p{L}*|flotat\p{L}*|бутылочн\p{L}*|bottle[\s-]*roll|колонн\p{L}*\s+выщелач\p{L}*|column leach\p{L}*|гравитационн\p{L}*\s+обогащ\p{L}*/iu],
  ["preparation", /дроблени\p{L}*|истирани\p{L}*|pulveri[sz]\p{L}*|crushing/iu],
  ["precious-metals", /пробирн\p{L}*\s+анализ\p{L}*|fire assay/iu]
];
function words(value) {
  return value.toLowerCase().normalize("NFKC").replace(/ё/g, "е").replace(/\b(what|when|how|where|it|that)['’]s\b/g, "$1 is").match(/[\p{L}\p{N}]+/gu) || [];
}
function tariffCodes(value) {
  return [...value.toLowerCase().matchAll(/(?:^|[^\p{L}\d])([a-z]{1,5}(?:[-–][a-z]{1,5})?\d+[a-z]?)(?![\p{L}\d])/gu)].map(match => match[1]);
}
function namedService(question, docs) {
  const lower = question.toLowerCase().replace(/ё/g, "е");
  const byName = serviceNames.filter(([, re]) => re.test(lower)).map(([id]) => id);
  if (!byName.length) {
    for (const doc of docs) if (doc.serviceId && lower.includes(doc.title.toLowerCase())) byName.push(doc.serviceId);
  }
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) return null;
  const codes = tariffCodes(lower);
  if (codes.length) {
    const categories = new Set(docs.filter(doc => doc.price && tariffCodes(doc.price.code).some(code => codes.includes(code))).map(doc => doc.price.category));
    if (categories.size === 1) {
      const [category] = categories;
      const matching = docs.filter(doc => doc.serviceId && doc.category === category);
      if (matching.length === 1) return matching[0].serviceId;
    }
  }
  const technique = techniqueTopics.find(([, re]) => re.test(lower));
  if (technique) return technique[0];
  const terms = words(lower);
  // The water/soil matrix determines the service for a metal in that matrix.
  const matrix = materials.find(([, re]) => terms.some(term => re.test(term)));
  if (matrix) return matrix[0];
  if (/\bicp[\s-]?(?:ms|aes|oes)\b/iu.test(lower) && /(?:руд[аеуы]?|пород|керн|\bores?\b|\brock|\bcore|кенди)/iu.test(lower)) return "multi-element";
  return null;
}
const price = /прайс|стоимост|расцен|цен[аыуе]|стои[тм]|стоят|почем|\bprices?\b|\bcosts?\b|pricing|how much(?!\s+(?:sample|material|water|soil|time))|баасы|баа(?:сы|лар)?(?:н|га)?(?:ы|да)?\b|канча\s+турат/iu;
const deadline = /срок|срочн|(?:сколько|количество|кол[- ]?во)\s+(?:рабочих\s+)?(?:дн|день|час|времени|ждать)|как\s+(?:долго|быстро)|когда.{0,45}(?:готов|результат|получ|заверш|выполн)|через\s+(?:сколько|недел|день)|how (?:long|soon|quickly|much time)|(?:how many|number of) (?:(?:working|business) )?days|turn[ -]?around|deadline|urgent|when.{0,40}(?:ready|results?|receive|complete)|мөөнөт|убакыт|качан.{0,40}(?:даяр|жыйынтык|алам)|канча\s+(?:жумуш\s+)?к[үу]н/iu;
const specimens = /(?:каки[ехм]|какую|какой|какого|какая|тип|вид|каков).{0,40}(?:проб[а-я]*|образ[а-я]*|материал|сырь[ея])|(?:принима|при[её]м|передать|подойдут|подходит).{0,40}(?:проб|образ|материал)|(?:проб[а-я]*|образ[а-я]*|материал).{0,35}(?:принима|при[её]м|передать|подойдут|можно\s+(?:сдать|прислать))|\b(?:what|which|accept).{0,35}\b(?:materials?|samples?|specimens?|matrices|ores?)\b|\b(?:samples?|materials?).{0,25}\b(?:accept|submit|send|suitable)\b|(?:кандай|кайсы).{0,35}(?:үлгү|материал)|(?:үлгү|материал).{0,30}(?:кабыл|өткөр|жөнөт)/iu;
const methodology = /метод|методик|способ|процесс|этап[а-я]*|как\s+(?:(?:вы|у\s+вас)\s+)?(?:провод|проход|дела|выполн|выпол|исслед|анализ|определ|измер|готов|подготавлива|осуществля|организ)|\bmethods?\b|\bhow\s+(?:do|does|are|is|will|would)|\bprocedures?\b|\bprocess\b|кантип|ыкма|усул|кандай жүргүз/iu;
const asksAmount = /объем|масса|массу|сколько.{0,16}(?:грамм|килограмм|литр)|how much (?:sample|material|water|soil)|volume|quantity|көлөм|масса/iu;
function facet(question) {
  if (price.test(question)) return "price";
  if (deadline.test(question) || /\btime[ -]?frames?\b|жыйынты[кг]\p{L}*.{0,30}качан|качан.{0,30}(?:алсам|алабыз|алса|алынат|бүтөт)/iu.test(question)) return "deadline";
  if (/^\s*(?:and\s+)?(?:what|how) about (?:gold|silver|palladium|platinum)(?: in (?:the )?ore)?[?.!\s]*$/iu.test(question)) return "methods";
  // «Пробоподготовка» names a service, not a request about accepted specimens.
  if (specimens.test(question.replace(/пробоподготов\p{L}*/giu, "")) && !asksAmount.test(question)) return "samples";
  if (methodology.test(question) || /кандай\s+(?:өтөт|аткарылат|аныкталат|даярдалат|талданат)/iu.test(question)) return "methods";
  return null;
}
const followupWords = /^(?:а|и|по|у|за|в|до|из|на|от|вы|это|эт\p{L}*|тот|так\p{L}*|же|сам\p{L}*|потом|можно|ли|примерно|мне|его|ее|он[аои]?|они|мог\p{L}*|мо[ей]|там|для|тогда|ваш\p{L}*|необходим\p{L}*|нуж\p{L}*|сколько|стои\p{L}*|цена|цены|каки\p{L}*|како\p{L}*|кака\p{L}*|каку\p{L}*|когда|как|срок\p{L}*|заним\p{L}*|займ\p{L}*|времен\p{L}*|дн\p{L}*|д[её]нь|долго|быстро|рабоч\p{L}*|готов\p{L}*|буд\p{L}*|стоимост\p{L}*|обойд\p{L}*|получ\p{L}*|перед\p{L}*|результат\p{L}*|ответ\p{L}*|испытани\p{L}*|услуг\p{L}*|выполн\p{L}*|провод\p{L}*|проход\p{L}*|анализ\p{L}*|расцен\p{L}*|исследов\p{L}*|метод\p{L}*|проб(?:а|ы|у|е|ам|ами|ах)?|образ(?:ец|ц\p{L}*)|материал\p{L}*|принима\p{L}*|применя\p{L}*|требу\p{L}*|расскажите|скажите|подскажите|пожалуйста|and|also|so|what|which|the|is|are|a|an|my|can|could|about|for|in|it|that|this|these|those|its|how|much|long|soon|does|do|would|will|you|your|use|used|price|costs?|costing|pricing|turnaround|time|days?|take|when|receive|results?|ready|get|samples?|materials?|methods?|accepted?|accept|work|analysis|analy[sz]ed|perform\p{L}*|test\p{L}*|please|ал|анда|жана|кандай|кайсы|канча|кантип|баа\p{L}*|мөөнөт\p{L}*|качан|турат|үлгү\p{L}*|ыкма\p{L}*|усул\p{L}*|жыйынтык\p{L}*|талд\p{L}*|кабыл|ал(?!тын)\p{L}*|убакыт\p{L}*|жүргүз\p{L}*|сыноо\p{L}*|созул\p{L}*|үчүн|керек)$/u;
const turnaroundWords = [
  /^(?:я|мы|моего|примерн\p{L}*|приблизительн\p{L}*|ориентировочн\p{L}*|средн\p{L}*|обычно|количество|кол|во|заказ(?:а|у|ов|ы)?|контракт\p{L}*|договор\p{L}*|ждать|ожидать|потребуется|дела\p{L}*|час\p{L}*|уходит|уйдет|придут|придет)$/u,
  /^(?:many|working|business|orders?|complete[ds]?|process|takes|usually|be|need|under|contract|roughly|approximately|average|number|of|per|deadline|turn|around|lab)$/u,
  /^(?:к[үу]н\p{L}*|жумуш|буйрутма\p{L}*|буюртма\p{L}*|аткар\p{L}*|болжол\p{L}*|менен|келишим\p{L}*|боюнча)$/u
];
function isTurnaroundWord(word) { return turnaroundWords.some(pattern => pattern.test(word)); }
function isFollowup(question) {
  const terms = words(question);
  const intent = facet(question);
  return !!intent && terms.length <= 18 && terms.every(word =>
    followupWords.test(word) || followupExtras.test(word) || (intent === "deadline" && isTurnaroundWord(word)));
}
const followupExtras = /^(?:через|отчет\p{L}*|протокол\p{L}*|i|we|at|carry|carried|out|done|been|to|reports?|timeframes?|шарт|талап|кылынат|жасалат|өтөт|бул|мындай|ушундай|буга|ага|анын|мунун|эми|болот|кетет|даяр|даярдалат|бүтөт|күндө|жыйынтыг\p{L}*|кандайча)$/u;
const sampleWeight = /(?<![\p{L}\d.,])\d+(?:[.,]\d+)?\s*(?:кг|г|килограмм(?:а|ов)?|грамм(?:а|ов)?|kg|g)(?![\p{L}\d])/iu;
function followupWeight(question) {
  const weight = question.match(sampleWeight)?.[0];
  if (!weight) return "";
  // Only a weight and conversational words can refine the last quoted rate.
  // Extra material names, method codes or measurements belong to a new query.
  const rest = words(question.replace(sampleWeight, ""));
  return rest.every(word => followupWords.test(word) || word === "если") ? weight : "";
}
function priorTopic(question, docs, conversation) {
  const turns = (conversation?.messages || []).filter(turn => (turn.actor || turn.role) === "user").map(turn => turn.text);
  if (turns.at(-1) === question) turns.pop();
  let lastIntent, weight = "";
  for (const previous of turns.slice(-8).reverse()) {
    lastIntent ||= facet(previous);
    const serviceId = namedService(previous, docs);
    if (serviceId) return { serviceId, subject: previous, lastIntent, weight };
    const refinement = followupWeight(previous);
    if (!refinement && !isFollowup(previous)) break;
    weight ||= refinement;
  }
  return null;
}

function direct(doc, answerText, needsHuman = false) {
  return [{ ...doc, kind: "answer", answerText, text: answerText, score: 100, needsHuman }];
}
const headings = {
  ru: { samples: "Виды проб", methods: "Методы и операции", ask: "Для какого направления или материала вы хотите это уточнить?" },
  kg: { samples: "Үлгүнүн түрлөрү", methods: "Ыкмалар жана операциялар", ask: "Кайсы кызмат же материал жөнүндө сурап жатасыз?" },
  en: { samples: "Sample types", methods: "Methods and procedures", ask: "Which service or sample material are you asking about?" }
};
const emphasis = [
  /флотац|flotat/u, /гравитац|gravity|knelson|кнельсон/u, /бутылоч|bottle|бөтөлкө/u, /колонн|column|колонка/u,
  /серебр|silver|күмүш/u, /паллади|palladium|платин|platinum/u, /рассев|ситов|screen|элөө/u, /bleg/u,
  /золот|gold|алтын/u, /дроблен|crush|майдалоо/u, /истиран|pulveri[sz]/u, /сушка|drying|кургатуу/u,
  /вод[аыуе](?!\p{L})|\bwater\b|суу/u, /почв|soil|топурак/u, /пыл[ьи]|dust|чаң/u,
  /wd[\s-]?xrf|рентгенофлуор|x[\s-]ray fluorescen/u, /царск|aqua regia|падыша арагы/u, /лития|lithium|литий/u
];
const genericTechnical = /^(?:исслед\p{L}*|тест\p{L}*|провод\p{L}*|как|как[а-я]*|дела\p{L}*|примен\p{L}*|проход\p{L}*|выпол\p{L}*|опреде\p{L}*|использ\p{L}*|метод\p{L}*|услуг\p{L}*|подготов\p{L}*|отбор\p{L}*|направлен\p{L}*|предлага\p{L}*|интерес\p{L}*|хочу|сдать|заказать|инспек\p{L}*|испытан\p{L}*|анализ\p{L}*|саел|саэл|sael|кабыл|дела\p{L}*|металлург\p{L}*|пробоподготов\p{L}*|analysis|interested|perform\p{L}*|conduct\p{L}*|testing|using|саелде|жасал\p{L}*)$/u;
function supportedQuestion(question, doc, tokens) {
  // For instance, "water" alone is not evidence for "PFAS in water".
  const details = words(question).filter(word => !followupWords.test(word) && !followupExtras.test(word) && !genericTechnical.test(word) && !methodGrammar.test(word));
  const known = new Set(doc.tokens);
  return details.every(word => tokens(word).every(token => known.has(token)));
}
const methodGrammar = /^(?:вас|run|prepar(?:e|ed|ing)|measur(?:e|ed)|determin(?:e|ed)|before|during|анализг[ае]|аныкта\p{L}*|даярд\p{L}*|өткөрөсүңөр(?:бү)?)$/u;

function retrieveService({content, question, locale, docs, conversation, tokens}) {
  let intent = facet(question);
  const weight = followupWeight(question);
  if (!intent && !weight) return null;
  const explicitService = namedService(question, docs);
  const prior = !explicitService && (isFollowup(question) || weight) ? priorTopic(question, docs, conversation) : null;
  if (!intent && prior?.lastIntent === "price") intent = "price";
  if (!intent) return null;
  const serviceId = explicitService || prior?.serviceId;
  if (!serviceId) {
    // With an unrecognised code, generic words like "package" or "drill core"
    // are insufficient evidence for quoting another package or service.
    if (intent === "price" && tariffCodes(question).length) return [];
    if (intent === "deadline" && isFollowup(question)) {
      const general = turnaroundFaq(docs);
      return general ? direct(general, general.text, true) : [];
    }
    const bareMethodPrice = intent === "price" && /\bicp[\s-]?(?:ms|aes|oes)\b/iu.test(question);
    if (isFollowup(question) || bareMethodPrice) {
      const overview = docs.find(doc => doc.id === "overview-services");
      if (!overview) return [];
      return direct(overview, headings[locale].ask + "\n" + docs.filter(doc => doc.serviceId).map(doc => doc.title).join(", ") + ".");
    }
    return null;
  }
  const service = docs.find(doc => doc.serviceId === serviceId);
  if (!service) return [];
  const subject = prior?.subject || question;
  const text = (prior ? subject + " " + question : question).toLowerCase().replace(/ё/g, "е");
  if (intent === "price") {
    const activeWeight = weight || prior?.weight;
    const previousSubject = prior ? words(activeWeight ? subject.replace(sampleWeight, "") : subject)
      .filter(word => !followupWords.test(word) && !followupExtras.test(word) && !isTurnaroundWord(word) && !genericTechnical.test(word) && !methodGrammar.test(word)).join(" ") : "";
    const priceQuestion = stripStandardModifiers([previousSubject, activeWeight, weight ? "" : question].filter(Boolean).join(" "));
    return servicePriceAnswers({content, docs, serviceId, question: priceQuestion, locale});
  }
  if (intent === "deadline") {
    const asksTestDuration = /(?:длится|продолжительность|duration|how long|узактыгы)/iu.test(question) && !/(?:отчет|результат|report|result|жыйынтык|отчёт)/iu.test(question);
    if (serviceId === "metallurgy" && asksTestDuration && /бутылоч|bottle|бөтөлкө/iu.test(subject)) {
      const bottleTest = service.passages.find(p => p.kind === "method" && /бутылоч|bottle|бөтөлкө/iu.test(p.title));
      if (bottleTest) return direct(service, bottleTest.text);
    }
    const isWater = /вод[аыуе](?!\p{L})|\b(?:ground)?water\b|суу/iu;
    const localFaq = service.passages.find(p => p.kind === "faq" && deadline.test(p.title) &&
      (!isWater.test(p.title) || isWater.test(subject)));
    const faq = turnaroundFaq(docs);
    if (localFaq) return direct(service, localFaq.text, true);
    if (faq) return direct(faq, service.title + "\n" + faq.text, true);
    return [];
  }
  const labels = headings[locale];
  if (intent === "samples") {
    if (!service.sampleTags) return [];
    const list = service.sampleTags.join(", ");
    return direct(service, [service.sampleDescription, list && labels.samples + " — " + list + ".", service.requirements[0]].filter(Boolean).join("\n"));
  }
  if (!prior && !supportedQuestion(subject, service, tokens)) return null;
  const methods = service.passages.filter(p => p.kind === "method");
  if (!methods.length) return [];
  const focus = emphasis.find(re => re.test(text) && methods.some(m => re.test(m.title.toLowerCase())));
  if (focus) {
    const method = methods.find(m => focus.test(m.title.toLowerCase()));
    return direct(service, method.title + "\n" + method.text);
  }
  return direct(service, [service.summary, labels.methods + " — " + methods.map(p => p.title).join(", ") + "."].filter(Boolean).join("\n"));
}

function turnaroundFaq(docs) {
  return docs.find(doc => doc.kind === "faq" && deadline.test(doc.title) && !/срочн|urgent|шашылыш/iu.test(doc.title));
}

module.exports = { retrieveService, deadline };

