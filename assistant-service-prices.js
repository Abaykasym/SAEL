"use strict";

const labels = {
  ru: {
    prices: "Прайс-лист SAEL",
    examples: "Примеры опубликованных тарифов",
    choose: "Для расчёта КП укажите материал, нужные показатели и количество проб.",
    unknown: "Уточните у специалиста SAEL, выполняется ли такое исследование и сколько оно стоит. В запросе укажите материал и нужные показатели.",
    confirm: "По этой задаче нужен отдельный расчёт. Укажите материал, объём работ и нужные показатели в запросе КП."
  },
  kg: {
    prices: "SAEL баалары",
    examples: "Жарыяланган баалардан мисалдар",
    choose: "Коммерциялык сунуш үчүн материалды, керектүү көрсөткүчтөрдү жана үлгүлөрдүн санын көрсөтүңүз.",
    unknown: "Мындай изилдөө жүргүзүлөбү жана баасы канча экенин SAEL адисинен тактаңыз. Кайрылууда материалды жана керектүү көрсөткүчтөрдү көрсөтүңүз.",
    confirm: "Бул тапшырманын баасы өзүнчө эсептелет. Коммерциялык сунуш сураганда материалды, иштин көлөмүн жана керектүү көрсөткүчтөрдү көрсөтүңүз."
  },
  en: {
    prices: "SAEL price list",
    examples: "Examples from the published price list",
    choose: "For a quotation, specify your material, the measurements required and the number of samples.",
    unknown: "Please ask a SAEL specialist to confirm whether this test is offered and what it costs. Include the material and the measurements you need.",
    confirm: "This request needs a quotation. Please specify the material, scope and required measurements."
  }
};

// These are selectors for examples, never a copy of the tariff. All text,
// prices and supplements come from the currently visible CMS price documents.
const examples = {
  preparation: [/^p5a\b/i, /^p5b$/i],
  "precious-metals": [/^au-icp21$/i, /^ag1$/i, /^pgm1$/i],
  "multi-element": [/^ar\/ut$/i, /^ma\/ut$/i, /^ar\/es\/g$/i],
  metallurgy: [/^br$/i, /flotat|флотац/i],
  environment: [/^w1$/i, /^s1\b/i, /^d1\b/i]
};
const materialExamples = [
  ["water", [/^w1$/i, /^w2$/i, /^w6$/i]],
  ["soil", [/^s1\b/i]],
  ["dust", [/^d1\b/i]]
];

const filler = new Set([
  "а и в на по из за при для у с к от ли или мне нас вы вас могу мы что сколько стоит стоят пожалуйста саэл sael",
  "the a an what which for at in of on to do does how it this that your my our are is would you much and i we please can me tell want need accept with by using under",
  "ал эми мындай ушундай ушул анын бир канча кандай турат жана боюнча үчүн да бул керек менен болот"
].join(" ").split(" "));
const fillerPatterns = [
  /^(?:стоимост|цен[ауыие]?$|тариф|расцен|прайс|узна|хоч|хот|интерес|нуж|ваш|подскаж|тако|это|эту|како|каки|пример|обойд|мож|провод|провес|определ|пакет|материал|образец|образц|анализ[а-я]*$|испытан|услуг|исслед|метод|отправ|переда|принима|лаборатори)/u,
  /^(?:как|код(?:у|а|ом|ы)?|проб(?:а|у|ы|е|ам|ами|ах)?)$/u,
  /^(?:codes?|samples?|tests?|testing|analysis|analyses|methods?|prices?|pricing|rates?|costs?|quotes?|fees?|packages?|services?|laboratory|measur(?:e|ing|ement|ements)|determin(?:e|ing|ation))$/u,
  /^(?:үлгү|кызмат|баа|изилд|сыноо|талдоо|аныкт(?:оо|а)|ыкма|усул|өткөрөсүңөр|канчадан$)/u
];

const serviceWords = {
  preparation: /^(?:пробоподгот|подготов|prepar|prep$|sample$|даярд)/u,
  "precious-metals": /^(?:драгоцен|благородн|металл|precious|metal|баалуу|руд(?:[аеуы]|адагы|адан|аны)?$|ores?$)/u,
  "multi-element": /^(?:многоэлем|геохим|multi$|multielem|element|geochem|көп$|элемент|руд(?:[аеуы]|аны|ада|анын)?$|кенди$|ores?$|пород|rocks?$)/u,
  metallurgy: /^(?:металлург|metallurg|руд(?:[аеуы]|адагы|адан|аны)?$|ores?$|кенди$)/u,
  environment: /^(?:экологи|окружающ|сред[аеуы]$|environment|ecolog|айлана|чөйрө)/u,
  inspection: /^(?:инспек|отбор|inspection|sampling|көзөмөл)/u
};

// Equivalent words in the question and in the published row must match even
// when the grammatical case, trade name, or script differs.
const vocabulary = [
  /^золот|^gold$|^алтын|^au$/u, /^серебр|^silver$|^күмүш|^ag$/u,
  /^платин|^platinum$|^pt$/u, /^паллади|^palladium$|^pd$/u,
  /^мышьяк|^arsenic$|^as$/u, /^свин[це]|^lead$|^pb$/u,
  /^вод[аеыу]|^wat(?:er|ers)$|^суу/u, /^почв|^soils?$|^топура/u,
  /^пыл[ьи]|^dust$|^чаң/u, /^раствор[её]н|^dissolved$|^эриген$/u,
  /^фильтр|^filter|^чыпка/u, /^пробир|^fire$|^assays?$|^пробирдик$/u,
  /^керн|^cores?$/u, /^пород|^rocks?$|^тек(?:тер|тин)?$/u,
  /^флотац|^flotat/u, /^гравитац|^gravity$/u,
  /^колон|^column|^колонна/u, /^бутыл|^bottl|^бөтөлкө/u,
  /^выщелач|^leach|^эритүү/u, /^металл|^metals?$/u,
  /^мутност|^turbidity$|^ылайлуулук/u, /^электропровод|^conductivity$|^өткөрүмдүүлүк/u
];

function words(text) {
  return String(text || "").normalize("NFKC").toLowerCase().replace(/ё/g, "е")
    .replace(/\bdrill(?:ing)?[\s-]+cores?\b/gu, "core")
    .replace(/буров(?:ой|ого|ые|ых)\s+(?=керн)/gu, "")
    .replace(/бургулоо\s+(?=керн)/gu, "")
    .replace(/(icp|gc)[\s–-]+(ms|aes|oes|fid)\b/g, "$1$2")
    .replace(/(\d)[, ](?=\d{3}(?:\D|$))/g, "$1")
    .replace(/(\d+(?:[.,]\d+)?)\s*(?:kg|кг|килограмм\p{L}*)(?!\p{L})/gu, (_, weight) => Number(weight.replace(",", ".")) * 1000 + " g")
    .replace(/(\d)\s*(?:g|г|grams?|грамм\p{L}*)(?!\p{L})/gu, "$1 g")
    .match(/[\p{L}\p{N}]+/gu) || [];
}

function term(word) {
  // A typo in a tariff identifier or a numeric measurement must never match
  // another price through the short stems used for descriptive vocabulary.
  if (/\d/u.test(word)) return word;
  const index = vocabulary.findIndex(pattern => pattern.test(word));
  if (index >= 0) return "#" + index;
  if (word === "г" || word === "grams" || word === "грамм") return "g";
  if (word === "кг" || word === "kilograms") return "kg";
  return word.length > 5 ? word.slice(0, 5) : word;
}

function focusedRows(rows, question, serviceId) {
  const query = words(question).filter(word => !filler.has(word) && !fillerPatterns.some(pattern => pattern.test(word)) && !serviceWords[serviceId]?.test(word));
  if (!query.length) {
    const selected = [];
    for (const pattern of examples[serviceId] || []) {
      const match = rows.find(doc => pattern.test(doc.price.code) || pattern.test(doc.title));
      if (match && !selected.includes(match)) selected.push(match);
    }
    return { rows: selected.length ? selected : rows.slice(0, 2), broad: true };
  }
  const terms = [...new Set(query.map(term))];
  if (serviceId === "environment" && terms.length === 1) {
    const group = materialExamples.find(([material]) => term(material) === terms[0]);
    if (group) {
      const choices = group[1].map(pattern => rows.find(doc => pattern.test(doc.price.code))).filter(Boolean);
      if (choices.length) return { rows: choices, broad: choices.length > 1 };
    }
  }
  const requestedMass = /(?:^|\s)(\d+) g(?:\s|$)/.exec(query.join(" "));
  const ranked = rows.map(doc => {
    const nameWords = words(doc.title + " " + doc.price.code);
    const primary = new Set(nameWords.map(term));
    const detail = new Set(words(doc.price.detail).map(term));
    // A quoted aliquot identifies the tariff row. A different number in a
    // detection limit or process description cannot establish an aliquot.
    if (requestedMass && !(" " + nameWords.join(" ") + " ").includes(" " + requestedMass[1] + " g ")) return null;
    if (!terms.every(key => primary.has(key) || detail.has(key))) return null;
    return { doc, score: terms.filter(key => primary.has(key)).length };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  return { rows: ranked.slice(0, 3).map(item => item.doc), broad: false };
}

function servicePriceAnswers({ content, docs, serviceId, question, locale }) {
  const service = docs.find(doc => doc.id === "service-" + serviceId);
  const config = content.services?.find(item => item.id === serviceId);
  if (!service || !config) return [];
  const language = labels[locale] || labels.ru;
  const visible = docs.filter(doc => doc.kind === "price" && doc.price?.category === config.category && doc.price.amount);
  const matches = focusedRows(visible, question, serviceId);
  if (!matches.rows.length) {
    const answerText = serviceId === "inspection" && service.pricingNote ? service.pricingNote + " " + language.confirm : language.unknown;
    return [{ ...service, kind: "answer", answerText, score: 100, needsHuman: true }];
  }
  const lines = matches.rows.map(doc => {
    const { code, amount, detail } = doc.price;
    const header = (code ? code + " — " : "") + doc.title + " — " + amount;
    // Compound charges, alternative units and costs per full test program must
    // travel with the amount. The public row is authoritative for their wording.
    const full = serviceId === "metallurgy" || serviceId === "environment" || (!matches.broad && matches.rows.length === 1);
    return full && detail ? header + ". " + detail : header;
  });
  if (lines.length > 1 || matches.broad) lines.unshift(language.examples);
  const priceNote = content.copy?.[locale]?.["price.note"];
  if (priceNote && matches.rows[0].text.includes(priceNote)) lines.push(priceNote);
  if (matches.broad) lines.push(language.choose);
  const first = matches.rows[0];
  return [{ ...first, kind: "answer", title: language.prices, answerText: lines.join("\n"), score: 100 }];
}

module.exports = { servicePriceAnswers };
