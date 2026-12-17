"use strict";

// Correct ordinary client vocabulary only. Codes, quantities, units and
// scientific abbreviations stay exactly as the visitor entered them.
const englishVocabulary = (
  "sample samples sampling preparation shipment shipping packaging container bottle " +
  "results report quotation quote request attach attachment specialist urgent turnaround " +
  "laboratory analysis testing water payment price pricing hours address inspection " +
  "flotation methods international internationally country schedule deadline receive days order " +
  "gold silver metals dissolved assay assays"
).split(" ");
const russianVocabulary = (
  "проба пробы пробу образец образцы образцов образцами пробоподготовка пробоподготовки пробоподготовке пробоподготовку " +
  "анализ анализа анализу анализы анализов анализом анализировать исследование исследования испытания испытаний " +
  "золото золота золоту золотом серебро серебра серебре серебру серебром руда руды руде руду " +
  "металлы металлов металлам металлами металлах растворённые растворённых растворенные растворенных " +
  "флотация флотации флотацию флотационный флотационные флотационных флотационного флотационная флотационное " +
  "инспекция инспекцию металлургия металлургии многоэлементный многоэлементного вода воды воду воде " +
  "стоимость сколько стоит сроки срокам сроках срочно срочный срочного срочные количество дней заказ заказа " +
  "результат результаты результата результатов результатам результатами отчёт отчет " +
  "получить запросить прикрепить отправить отправка доставка бутылка бутылку упаковка упаковку " +
  "график работы работаете специалист специалиста специалисту специалистом специалистами " +
  "коммерческое предложение техзадание техническое задание"
).split(" ");
// Apply omissions only to familiar misspellings of whole, inflected words.
// General edit-distance matching would silently change «соки» into «сроки».
const russianTypos = new Map();
for (const [correct, misspelled] of [
  ["пробоподготов", "пробоподгтов"], ["результат", "резултат"], ["анализ", "анлиз"],
  ["флотационн", "флотацион"], ["сколько", "склько"], ["специалист", "специлист"],
  ["стоимость", "стоимсть"], ["прикрепить", "прикрпить"], ["серебр", "сербр"],
  ["золот", "золт"], ["флотац", "флотц"], ["металл", "метал"], ["раствор", "раствр"],
  ["раствор", "раствар"], ["вод", "вдо"], ["руд", "рду"]
]) {
  for (const word of russianVocabulary) {
    if (word.includes(correct)) russianTypos.set(word.replace(correct, misspelled), word);
  }
}
const kyrgyzMaterials = "алтын алтынды алтындын күмүш күмүштү күмүштүн эриген металлдар металлдарды металлдардын".split(" ");
const kyrgyzVocabulary = (
  "үлгү үлгүнү үлгүнүн үлгүсүн үлгүсүнүн үлгүлөр үлгүлөрдү үлгүлөрдүн үлгүлөрү " +
  "өлкө өлкөдөн өлкөлөрдөн жөнөтсөм жөнөтсөк жөнөтө жөнөтүү жөнөтсө жөнөтүлөт " +
  "сүйлөшсөм сүйлөшүү сүйлөшө сүйлөшкүм сүйлөшсөк сүйлөшсөңүз " +
  "мөөнөт мөөнөтү мөөнөттө мөөнөтүн өткөрсө өткөрүү өлчөмү үчүн " +
  "жыйынтык жыйынтыгы жыйынтыгын жыйынтыктар жыйынтыктарды суунун суудагы " +
  "баасы талдоо талдайсыңар талдайсыздар убактыңар убактыңыздар " +
  "айлана чөйрө чөйрөнүн көп элементтүү изилдөөлөр сыноолор лабораториялык " +
  "аныктайсыңар аныктайсыңарбы өткөрөсүңөр өткөрөсүңөрбү үлгүлөргө"
).split(" ").concat(kyrgyzMaterials);
const foldedKyrgyz = word => word.replace(/ө/g, "о").replace(/ү/g, "у").replace(/ң/g, "н");
const kyrgyzKeyboard = new Map(kyrgyzVocabulary.map(word => [foldedKyrgyz(word), word]));
// Common omissions occur together with keyboards that lack ө, ү and ң.
// Match complete words to keep chemical symbols, codes and other nouns intact.
for (const word of kyrgyzMaterials) {
  const folded = foldedKyrgyz(word);
  if (folded.includes("кумуш")) kyrgyzKeyboard.set(folded.replace("кумуш", "кумш"), word);
  if (folded.includes("металлд")) {
    kyrgyzKeyboard.set(folded.replace("металлд", "металд"), word);
    kyrgyzKeyboard.set(folded.replace("металлд", "метлад"), word);
  }
}

const frequentTypos = new Map(Object.entries({
  urgnt: "urgent", specalist: "specialist", specilist: "specialist", qoutation: "quotation",
  contaner: "container", sampel: "sample", sampls: "samples", shippng: "shipping",
  analisys: "analysis", anlysis: "analysis", prce: "price", reslts: "results",
  recieve: "receive", shiping: "shipping", packging: "packaging", flotaton: "flotation",
  enqurey: "enquiry", reqest: "request", turrnaround: "turnaround",
  golld: "gold", glod: "gold", silvr: "silver", disolved: "dissolved"
}));
function swappedLetters(a, b) {
  if (a.length !== b.length) return false;
  let index = 0;
  while (index < a.length && a[index] === b[index]) index++;
  return index + 1 < a.length && a[index] === b[index + 1] && a[index + 1] === b[index] && a.slice(index + 2) === b.slice(index + 2);
}

function repeatedLetter(typed, expected) {
  if (typed.length !== expected.length + 1) return false;
  let index = 0;
  while (index < expected.length && typed[index] === expected[index]) index++;
  return index > 0 && typed[index] === typed[index - 1] && typed.slice(index + 1) === expected.slice(index);
}

const commonWords = {
  en: /\b(?:what|which|where|when|how|the|does|our|your|could|would|please|send|can|turnaround|samples?|price|urgent|cost|hello|thanks|water|soil)\b/i,
  kg: /(?:[өүң]|(?:^|[^\p{L}])(?:кантип|канча|кандай|кайсы|качан|улгу\p{L}*|жонот\p{L}*|олко\p{L}*|баасы|иш|баа|болот|болобу|керек|менен|алсам|салам|сууну|суу|кабыл|жыйынтык\p{L}*|талдо\p{L}*|талдай\p{L}*|адис|убакыт\p{L}*)(?!\p{L}))/iu,
  ru: /(?:^|[^\p{L}])(?:как|какие|какой|где|есть|что|здравствуйте|сколько|когда|воду|срок\p{L}*|цен[ауы]|спасибо|подскажите|прайс|лаборатория|анализы|можете|можно|ли|желаю|нужн\p{L}*|ваш\p{L}*|интересует|расскажите|принимаете|отправить|проверить|узнать|подготовить)(?!\p{L})/iu
};

function detectLanguage(value) {
  if (commonWords.kg.test(value)) return "kg";
  if (commonWords.ru.test(value)) return "ru";
  if (commonWords.en.test(value)) return "en";
  const words = value.toLowerCase().split(/[^\p{L}]+/u);
  if (words.some(word => /^(?:стоит|результаты|получить|срочно|работаете|специалистом|стоимость|количество|дней|заказ|заказа)$/u.test(word))) return "ru";
  if (words.some(word => englishVocabulary.includes(word))) return "en";
  return null;
}

function repairText(value) {
  // An explicit return to the laboratory discussion is not an analyte or tariff qualifier.
  // Keep any named material in the lead-in and a standalone topic-change message intact.
  const source = String(value || "").normalize("NFC").replace(
    /^\s*(?:(?:давайте\s+)?верн[её]мся\s+к\s+(?:лабораторным\s+)?(?:пробам|образцам|анализам|исследованиям)|(?:let['’]s\s+(?:go|get)\s+)?back to (?:my |our |the )?samples?|(?:эми\s+)?(?:кайра\s+)?[үу]лг[үу]л[өо]рг[өо]\s+(?:кайра\s+)?келели)\s*[,.:;!?—–-]+\s*(?=\p{L})/iu, "");
  // A per-sample follow-up changes neither the material nor the method.
  // Only rewrite the whole phrase, excluding any stated code or quantity.
  if (/^\s*(?:and\s+)?(?:what(?:['’]s| is)\s+(?:the\s+)?(?:price|cost)|how much|(?:the\s+)?(?:price|cost))\s+(?:per|for (?:a|one)|a)\s+sample\s*[?.!]*\s*$/iu.test(source)) return "How much does it cost?";
  if (/^\s*(?:(?:а|ал эми)\s+)?(?:баасычы|бир\s+[үу]лг[үу](?:н[үу]н баасы канча| канча турат))\s*[?.!]*\s*$/iu.test(source)) return "Канча турат?";
  // The shortened material name is ambiguous alone and may be an initialism.
  const waterQuestion = source.replace(/((?:провер|анализир|исслед|тестир)\p{L}*\s+)(вду)(?![\p{L}\p{N}/-])/giu,
    (original, verb, noun) => noun === noun.toUpperCase() ? original : verb + "воду");
  return waterQuestion.replace(/[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*/gu, token => {
    if (token.length < 4 || /[\d/-]/u.test(token) || token === token.toUpperCase()) return token;
    const word = token.toLowerCase();
    let vocabulary;
    if (/^[a-z]+$/u.test(word)) {
      if (frequentTypos.has(word)) return frequentTypos.get(word);
      vocabulary = englishVocabulary;
    } else if (/^[а-яёөүң]+$/u.test(word)) {
      const keyboard = kyrgyzKeyboard.get(foldedKyrgyz(word));
      if (keyboard) return keyboard;
      const folded = foldedKyrgyz(word);
      const transposed = kyrgyzMaterials.filter(candidate => swappedLetters(folded, foldedKyrgyz(candidate)));
      if (transposed.length === 1) return transposed[0];
      if (russianTypos.has(word)) return russianTypos.get(word);
      vocabulary = /[өүң]/u.test(word) ? kyrgyzVocabulary : russianVocabulary;
    } else return token;
    if (vocabulary.includes(word)) return token;
    // Limit automatic changes to transpositions and repeated keystrokes.
    // Words such as “later”, “ample” and “county” also occur in real requests.
    const candidates = vocabulary.filter(candidate => candidate.length >= 5 &&
      (swappedLetters(word, candidate) || repeatedLetter(word, candidate)));
    return candidates.length === 1 ? candidates[0] : token;
  });
}

function prepareMessage(text, conversation, interfaceLocale) {
  const messages = (conversation?.messages || []).filter(item => (item.actor || item.role) === "user")
    .map(item => ({ ...item, text: repairText(item.text) }));
  const question = repairText(text);
  let locale = detectLanguage(question);
  // A method code alone has no language. Use the latest clearly phrased user
  // message, including after switching languages in an existing conversation.
  for (let i = messages.length - 1; !locale && i >= 0; i--) locale = detectLanguage(messages[i].text);
  return { question, locale: locale || interfaceLocale, conversation: {messages} };
}

module.exports = { prepareMessage };
