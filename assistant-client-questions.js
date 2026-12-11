"use strict";

const international = /(?:из\s+другой\s+страны|из-за\s+границы|международн|another\s+country|other\s+countries|international(?:ly)?|abroad|башка\s+өлкө|чет\s+өлкө|эл\s+аралык)/iu;
const shipping = /(?:отправ|достав|пересыл|ship|send|deliver|жөнөт|жеткир)/iu;
const urgent = /(?:срочн|ускоренн|urgent|expedit|rush|шашылыш|тездет)/iu;
const water = /(?:вод[аеыуой]|\bwater\b|суу)/iu;
const container = /(?:тар[аыуе]|бутыл|емкост|bottles?|containers?|идиш|бөтөлкө)/iu;
const quote = /(?:коммерческ\p{L}*\s+предлож|запрос\p{L}*\s+кп|\bquote\b|quotation|commercial\s+proposal|коммерциялык\s+сунуш)/iu;
const attach = /(?:прикреп|прилож|вложен|загруз|техзадани|техническ\p{L}*\s+задани|attach|upload|technical\s+specification|тирке|жүктө|техникалык\s+тапшырма)/iu;
const request = /(?:запрос|получ|оформи|отправ|request|obtain|submit|get|сура|алсам|өтүн)/iu;
const openForm = {
  ru: "Откройте форму «%s».",
  kg: "«%s» формасын ачыңыз.",
  en: "Open the “%s” form."
};

function response(doc, text, needsHuman = false) {
  return doc && text ? [{ ...doc, kind: "answer", text, answerText: text, score: 100, needsHuman }] : [];
}

function retrieveClientQuestion(content, question, locale, docs) {
  const text = question.toLowerCase().replace(/ё/g, "е");
  if (water.test(text) && container.test(text)) {
    const service = docs.find(doc => doc.id === "service-environment");
    const passage = service?.passages.find(p => p.kind === "faq" && water.test(p.title) && container.test(p.title));
    return response(service, passage?.text);
  }
  if (international.test(text) && shipping.test(text)) {
    const faq = docs.find(doc => doc.kind === "faq" && international.test(doc.title) && shipping.test(doc.title));
    return response(faq, faq?.text);
  }
  if (quote.test(text) && (request.test(text) || attach.test(text))) {
    const form = docs.find(doc => doc.id === "quote-request");
    if (!form) return [];
    const copy = content.copy?.[locale];
    const instructions = [copy?.["quote.body"], copy?.["form.fileNote"]].filter(value => typeof value === "string" && value && form.text.includes(value));
    return response(form, [openForm[locale].replace("%s", form.title), ...instructions].join(" "));
  }
  if (urgent.test(text) && !/(?:цен|стои|сколько|price|cost|surcharge|how much|баа|канча)/iu.test(text)) {
    const faq = docs.find(doc => doc.kind === "faq" && urgent.test(doc.title));
    return response(faq, faq?.text, true);
  }
  // Opening hours refer to the published contact information, not a test duration.
  if (/(?:opening hours|office hours|иш\s+убак)/iu.test(text) && !/(?:address|phone|email|дарек|телефон)/iu.test(text)) {
    const contact = docs.find(doc => doc.id === "contacts");
    const hours = content.settings?.hours?.[locale];
    return response(contact, typeof hours === "string" && contact?.text.includes(hours) && hours);
  }
  // Kyrgyz «жыйынтыкты» and «жыйынтыгын» are forms of the same noun.
  // A question about when results will be ready belongs to the turnaround handler.
  if (/жыйынты[кг]|натыйжа/iu.test(text) && /кантип.{0,35}(?:ал|жеткир|жөнөт)/iu.test(text) && !/(?:качан|канча|мөөнөт|убакыт)/iu.test(text)) {
    const process = docs.find(doc => doc.id === "home-process");
    const steps = (content.processSteps?.[locale] || []).filter(step => Array.isArray(step) && /кардарга\s+берүү/iu.test(step[0]) && process?.text.includes(step[1]));
    return response(process, steps.map(step => step[1]).join(" "));
  }
  return null;
}

module.exports = { retrieveClientQuestion };
