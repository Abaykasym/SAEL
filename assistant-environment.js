"use strict";

// An overview is an answer to a general question. Unrecognised words (for example
// an analyte, a price or a location) leave the question to specific source retrieval.
const materialWords = {
  water: /^(?:water|waters|groundwater|вод[аыуе]|водой|суу(?:ну|нун|га|да|дагы|дан|лар\p{L}*)?)$/u,
  soil: /^(?:soils?|почв(?:а|ы|у|е|ой|ах)?|топура(?:к|кка|кты|ктун|кта|ктан|ктар\p{L}*)|кыртыш\p{L}*)$/u,
  dust: /^(?:dust|пыл[ьиью]+|чаң(?:ды|дын|га|да|дан)?)$/u,
  environment: /^(?:environment(?:al)?|ecological|экологи\p{L}*|айлана|чөйрө\p{L}*)$/u
};
const overviewWords = [
  /^(?:sael|саэл|саел|and|are|at|by|can|could|do|does|for|from|how|i|in|is|of|on|please|the|we|what|which|with|you|your|our|a|an|my|to|me|will|specialists?|staff)$/u,
  /^(?:samples?|test(?:s|ed|ing)?|analys(?:is|es|e|ed|ing)|analyz(?:e|ed|ing)|check(?:s|ed|ing)?|methods?|services?|perform(?:ed)?|conduct(?:ed)?|laborator(?:y|ies)|filters?|collected|accept(?:ed)?|measure(?:d)?|parameters?|analytes?|determine(?:d)?|should|it)$/u,
  /^(?:а|в|вы|и|или|у|на|по|о|об|из|к|для|мы|я|мне|с|что|как|ли|чем|здравствуйте|пожалуйста|расскажите|подскажите|можно|узнать|есть|нужен|нужны|нас|вас|ваш\p{L}*|каки\p{L}*|како\p{L}*|специалист\p{L}*|сотрудник\p{L}*)$/u,
  /^(?:анализ\p{L}*|проб(?:а|ы|у|е|ам|ами|ах)?|образ(?:ец|ц\p{L}*)|лаборатори\p{L}*|исследу\p{L}*|исследова\p{L}*|провод\p{L}*|провер\p{L}*|дела\p{L}*|выполня\p{L}*|тестир\p{L}*|метод\p{L}*|услуг\p{L}*|фильтр\p{L}*|отобран\p{L}*|собран\p{L}*|принима\p{L}*|изуча\p{L}*|определ\p{L}*|показател\p{L}*)$/u,
  /^(?:кантип|кандай|кайсы|эмне|сиздер|кандайча|боюнча|үчүн|жана|саелде|алынган|бересиздерби|болот|кабыл|аласыздарбы|керек|адис\p{L}*|кызматкер\p{L}*|жүргүз\p{L}*|аткар\p{L}*|кыл\p{L}*|үлгү\p{L}*|талда\p{L}*|текшер\p{L}*|изилд\p{L}*|чыпка\p{L}*|ыкма\p{L}*|көрсөткүч\p{L}*|аныкта\p{L}*)$/u
];
const details = {
  result: /^(?:документ\p{L}*|результат\p{L}*|отчет\p{L}*|протокол\p{L}*|results?|reports?|documents?|жыйынты\p{L}*|натыйжа\p{L}*)$/u,
  transport: /^(?:объем\p{L}*|достав\p{L}*|привез\p{L}*|отправ\p{L}*|volume|ship(?:ping)?|deliver|жеткир\p{L}*|көлөм\p{L}*)$/u,
  time: /^(?:срок\p{L}*|долго|времен\p{L}*|turnaround|long|time|мөөнөт\p{L}*|убакыт\p{L}*)$/u
};
const detailModifiers = /^(?:присыла\p{L}*|выда\p{L}*|получ\p{L}*|направля\p{L}*|переда\p{L}*|сколько|нужно|за[йн]\p{L}*|требуется|каковы|receive|get|send|provide|issued?|much|take|канча|алам|алабыз|алсам|жөнөт\p{L}*|бер\p{L}*|созул\p{L}*)$/u;

function overviewTopic(value) {
  const words = String(value || "").toLowerCase().normalize("NFC").replace(/ё/g, "е")
    .replace(/окружающ\p{L}*\s+сред\p{L}*/gu, "environment").match(/[\p{L}\p{N}]+/gu) || [];
  const topics = new Set();
  const qualifiers = Object.entries(details).filter(([, terms]) => words.some(word => terms.test(word))).map(([field]) => field);
  if (!qualifiers.length && /(?:сколько воды|how much water|канча суу)/iu.test(value)) qualifiers.push("transport");
  if (qualifiers.length > 1) return null;
  const [field] = qualifiers;
  for (const word of words) {
    const topic = Object.keys(materialWords).find(key => materialWords[key].test(word));
    if (topic) topics.add(topic);
    else if (field && (details[field].test(word) || detailModifiers.test(word))) continue;
    else if (!overviewWords.some(pattern => pattern.test(word))) return null;
  }
  // Soil or water in an explicitly environmental context is still a material question.
  if (topics.size > 1) topics.delete("environment");
  if (topics.size !== 1) return null;
  const [topic] = topics;
  if (field) return topic === "water" ? "water-" + field : null;
  return topic;
}

const dissolvedMetals = {
  ru: /раствор[её]нн(?:ые|ых|ыми)\s+металл(?:ы|ов|ами)(?!\p{L})/iu,
  en: /\bdissolved metals?\b/iu,
  kg: /(?<!\p{L})эриген\s+металлдар(?:ды|дын)?(?!\p{L})/iu
};

function isDissolvedMetalsMethod(question, analyte) {
  if (!analyte.test(question)) return false;
  // Removing only this analyte and ordinary question wording lets the existing
  // water classifier keep separate prices, deadlines and any other substances.
  const remaining = question.replace(analyte, " ").replace(/(?<!\p{L})(?:если|надо|нужно|хотим|хочу|чтобы)(?!\p{L})/giu, " ");
  return overviewTopic(remaining) === "water";
}

function retrieveEnvironment(content, question, locale, docs) {
  const q = question.toLowerCase().replace(/ё/g, "е");
  const asksIfSafeToDrink = /(?:можно\s+ли.{0,25}пить|пригодн\p{L}*.{0,30}пить|безопасн\p{L}*.{0,30}пить|safe.{0,15}(?:drink|consum)|potab(?:le|ility)|can\s+(?:i|we|you)\s+drink|ичсе.{0,15}болобу|ичүүгө.{0,15}(?:жарактуу|коопсуз))/u.test(q);
  if (asksIfSafeToDrink) return [];
  const analyte = dissolvedMetals[locale];
  const dissolvedMethod = analyte && isDissolvedMetalsMethod(question, analyte);
  const topic = dissolvedMethod ? "water" : overviewTopic(question);
  if (!topic) return null;
  const service = docs.find(doc => doc.id === "service-environment");
  if (!service) return [];
  if (dissolvedMethod) {
    const faq = service.passages.find(item => item.kind === "faq" && isDissolvedMetalsMethod(item.title, analyte));
    const water = service.passages.find(item => item.kind === "faq" && overviewTopic(item.title) === "water" && analyte.test(item.text));
    const method = service.passages.find(item => item.kind === "method" && overviewTopic(item.title) === "water" && analyte.test(item.text));
    const current = faq || water || method;
    return current ? [{ ...service, kind: "answer", text: current.text, score: 10 }] : [];
  }
  const passage = service.passages?.find(item => item.kind === "faq" && overviewTopic(item.title) === topic);
  if (!passage) return null;
  return [{ ...service, kind: "answer", text: passage.text, score: 10 }];
}

// Install newly supplied topics once. Keep an editor's answer when the same
// question is worded differently and leave a deleted service or locale alone.
function installEnvironmentalFaqs(content, seed) {
  const published = content.serviceContent?.environment;
  const defaults = seed.serviceContent?.environment;
  for (const lang of ["ru", "kg", "en"]) {
    const faq = published?.[lang]?.faq;
    if (!Array.isArray(faq) || !Array.isArray(defaults?.[lang]?.faq)) continue;
    const existing = new Set(faq.map(pair => overviewTopic(pair[0])));
    for (const pair of defaults[lang].faq) {
      const topic = overviewTopic(pair[0]);
      if (topic && !existing.has(topic)) {
        faq.push([...pair]);
        existing.add(topic);
      }
    }
  }
}

module.exports = { retrieveEnvironment, installEnvironmentalFaqs };
