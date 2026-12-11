"use strict";

// Correct ordinary client vocabulary only. Codes, quantities, units and
// scientific abbreviations stay exactly as the visitor entered them.
const englishVocabulary = (
  "sample samples sampling preparation shipment shipping packaging container bottle " +
  "results report quotation quote request attach attachment specialist urgent turnaround " +
  "laboratory analysis testing water payment price pricing hours address inspection " +
  "flotation methods international internationally country schedule deadline receive"
).split(" ");
const kyrgyzVocabulary = (
  "үлгү үлгүнү үлгүнүн үлгүсүн үлгүсүнүн үлгүлөр үлгүлөрдү үлгүлөрдүн үлгүлөрү " +
  "өлкө өлкөдөн өлкөлөрдөн жөнөтсөм жөнөтсөк жөнөтө жөнөтүү жөнөтсө жөнөтүлөт " +
  "сүйлөшсөм сүйлөшүү сүйлөшө сүйлөшкүм сүйлөшсөк сүйлөшсөңүз " +
  "мөөнөт мөөнөтү мөөнөттө мөөнөтүн өткөрсө өткөрүү өлчөмү үчүн " +
  "жыйынтык жыйынтыгы жыйынтыгын жыйынтыктар жыйынтыктарды суунун суудагы " +
  "баасы талдоо талдайсыңар талдайсыздар убактыңар убактыңыздар " +
  "айлана чөйрө чөйрөнүн көп элементтүү изилдөөлөр сыноолор лабораториялык"
).split(" ");
const foldedKyrgyz = word => word.replace(/ө/g, "о").replace(/ү/g, "у").replace(/ң/g, "н");
const kyrgyzKeyboard = new Map(kyrgyzVocabulary.map(word => [foldedKyrgyz(word), word]));

const frequentTypos = new Map(Object.entries({
  urgnt: "urgent", specalist: "specialist", specilist: "specialist", qoutation: "quotation",
  contaner: "container", sampel: "sample", sampls: "samples", shippng: "shipping",
  analisys: "analysis", anlysis: "analysis", prce: "price", reslts: "results",
  recieve: "receive", shiping: "shipping", packging: "packaging", flotaton: "flotation",
  enqurey: "enquiry", reqest: "request", turrnaround: "turnaround"
}));
function swappedLetters(a, b) {
  if (a.length !== b.length) return false;
  let index = 0;
  while (index < a.length && a[index] === b[index]) index++;
  return a[index] === b[index + 1] && a[index + 1] === b[index] && a.slice(index + 2) === b.slice(index + 2);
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
  if (value.toLowerCase().split(/[^\p{L}]+/u).some(word => englishVocabulary.includes(word))) return "en";
  return null;
}

function repairText(value) {
  return String(value || "").normalize("NFC").replace(/[\p{L}\p{N}]+(?:[-/][\p{L}\p{N}]+)*/gu, token => {
    if (token.length < 4 || /[\d/-]/u.test(token) || token === token.toUpperCase()) return token;
    const word = token.toLowerCase();
    let vocabulary;
    if (/^[a-z]+$/u.test(word)) {
      if (frequentTypos.has(word)) return frequentTypos.get(word);
      vocabulary = englishVocabulary;
    } else if (/^[а-яёөүң]+$/u.test(word)) {
      const keyboard = kyrgyzKeyboard.get(foldedKyrgyz(word));
      if (keyboard) return keyboard;
      // A Russian word can be one letter away from an unrelated Kyrgyz word.
      // Only repair other Kyrgyz typos when the word contains a Kyrgyz letter.
      if (!/[өүң]/u.test(word)) return token;
      vocabulary = kyrgyzVocabulary;
    } else return token;
    if (vocabulary.includes(word)) return token;
    // Limit automatic changes to transpositions and repeated keystrokes.
    // Words such as “later”, “ample” and “county” also occur in real requests.
    const deduplicated = word.replace(/(.)\1+/gu, "$1");
    const candidates = vocabulary.filter(candidate => candidate.length >= 5 &&
      (swappedLetters(word, candidate) || (word.length === candidate.length + 1 && deduplicated === candidate)));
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
