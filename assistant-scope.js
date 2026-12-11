"use strict";

// Identify clear everyday requests. Unfamiliar analytes and tariff codes stay
// with knowledge retrieval, which can refer an unconfirmed service to SAEL.
const laboratory = /(?:лаборатор|проб(?:а|ы|у|е|ам|ами|ах|оподготов)(?![а-я])|образ(?:ец|ц[а-я]+)|руд[аыеу](?![а-я])|керн|аккредит|реагент|металлург|геохим|фильтрац|определ[а-я]*\s+содержан|анализ[а-я]*\s+(?:вод|почв|пыл|воздух|металл|проб|кров)|тендер|\b(?:lims|saelglobal|assays?|samples?|ores?|geochem\w*|labs?|laborator\w*|accredit\w*|tender|pfas|xrf|icp)\b|анализге|үлгү|лаборатория|геохимия|аккредитация)/iu;
const emergency = /(?:бол[ьи]\s+в\s+груди|болит\s+(?:в\s+)?груд|не\s+может\s+дышать|задыхаюсь|chest\s+(?:pain|hurts)|pain\s+in\s+(?:my|the|his|her)\s+chest|cannot\s+breathe|can['’]t\s+breathe|көкүрөг?\p{L}*\s+оор|дем\s+ала\s+албай)/iu;
const medical = /(?:каки[ехм]\s+(?:таблетк|лекарств)|чем\s+лечить|что\s+(?:принять|пить)\s+(?:при|от)|как\s+(?:лечить|вылечить|сбить\s+температуру)|what\s+(?:pills?|medicin\w*)|how\s+(?:do\s+i|can\s+i|to)\s+treat|кандай\s+дары|кантип\s+дарыла)/iu;
const exchange = /(?:на\s+бирже|биржев\p{L}*\s+(?:цен|котиров)|котировк|spot\s+price|stock\s+exchange|биржа\p{L}*)/iu;
const seller = /магазин|супермаркет|ломбард|\b(?:shop|store|supermarket|pawnshop)\b|дүкөн/iu;
const retailMaterial = /(?<!\p{L})(?:вод[аыуе]|золот[аоу]|серебр[аоу]|water|gold|silver|суу(?:нун)?|алтын(?:дын)?|күмүш(?:түн)?)(?!\p{L})/iu;
const purchase = /купить|куплю|прода[её]т|цен[ауы]|стоит|стоимость|поч[её]м|\b(?:buy|price|cost|much)\b|баасы|канча турат/iu;
const analyticalTask = /(?:анализ|испытани|определя|определение|определить|опробов|исследован|assays?|\btest(?:s|ing)?\b|analys\w*|талдоо|талдат|аныкта)/iu;
const metalPrice = /^(?:(?:а\s+)?(?:сколько\s+стоит|поч[её]м)\s+(?:золото|серебро)|(?:какая\s+)?цена\s+(?:золота|серебра)|how much is (?:gold|silver)|(?:алтын|күмүш) канча турат)[?!.\s]*$/iu;
const householdTask = /(?:поменять|заменить|починить|настроить|отремонтировать|replace|change|fix|set up|алмаштыр|оңдо)/iu;
const consumerItem = /(?:колес[оа]|автомобил|телевизор|пылесос|кофемашин|wheel|tyre|tire|television|smart\s+tv|дөңгөлөк)/iu;
const topics = [
  ["weather", /(?:погод[а-я]*|прогноз\s+(?:дождя|температуры)|будет\s+ли\s+(?:дождь|снег)|\bweather\b|will\s+it\s+(?:rain|snow)|аба[ -]ырай)/iu],
  ["kitchen", /(?<!\p{L})(?:борщ(?:а|ом|у)?|плов(?:а|ом)?|пирог(?:и|а|ом|ов)?|пицц(?:у|а|ы)|блины|блинчики|палоо)(?!\p{L})|сварить\s+(?:суп|кашу)|\b(?:borsch\w*|pizza|pancakes?|bake a cake)\b|тамак\s+бышыр/iu],
  ["sports", /(?:футбол|хокке[йя]|баскетбол|сч[её]т\s+матча|выиграл\p{L}*.{0,25}матч|\b(?:football|soccer|hockey|basketball)\b|won\s+the\s+(?:match|game)|беттешти.{0,25}жең)/iu],
  ["general", /(?:кто\s+(?:написал|сыграл\s+в\s+фильме)|столиц[а-я]*\s+(?:франции|италии|японии)|\bwho\s+wrote\b|\bcapital\s+of\b|ким\s+жазган|борбор\s+шаар|(?:парол|password|сырсөз).{0,40}(?:телефон|смартфон|phone|wifi|wi-fi)|(?:телефон|смартфон|phone|wifi|wi-fi).{0,40}(?:парол|password|сырсөз))/iu]
];

const replies = {
  ru: {
    emergency: "Если это происходит сейчас, сразу вызовите скорую помощь по местному экстренному номеру. Опишите диспетчеру, что случилось.",
    medical: "По вопросам лечения и выбора лекарств обратитесь к врачу.",
    weather: "За прогнозом погоды лучше заглянуть в метеосервис. Здесь я могу подсказать, как сдать пробы в SAEL.",
    kitchen: "Пробирки оставим для проб, а кастрюли — поварам. Если хотите сдать образец на анализ, какой материал планируете исследовать?",
    kitchenAgain: "За рецептом лучше обратиться к кулинарному справочнику. Я могу помочь с вопросами о лабораторных исследованиях.",
    sports: "Спортивные результаты лучше посмотреть в сводке матчей. Могу помочь с видами анализа и ценами в SAEL.",
    tickets: "Стоимость билета подскажет организатор матча. Здесь можно уточнить цену лабораторного исследования.",
    exchange: "Текущую цену металла можно посмотреть в биржевых котировках. У меня есть информация о стоимости анализа образца в SAEL.",
    retail: "Розничную цену подскажет продавец. Здесь можно узнать стоимость анализа образца в SAEL.",
    clarify: "Вы хотите узнать стоимость лабораторного анализа образца? Если да, какой материал нужно исследовать?",
    general: "Я отвечаю на вопросы о лаборатории SAEL. Какой материал или услуга вас интересует?"
  },
  en: {
    emergency: "If this is happening now, call your local emergency number for an ambulance immediately. Tell the dispatcher what has happened.",
    medical: "Please speak to a healthcare professional for advice on treatment or medication.",
    weather: "A weather service is the place for a forecast. I can help you plan how to submit samples to SAEL.",
    kitchen: "I’ll leave the saucepans to the chefs and stick to sample tubes. What material would you like to have tested?",
    kitchenAgain: "A cookbook can help with recipes. I can help with questions about laboratory testing.",
    sports: "A sports results service can help with the match. I can help with testing options and prices at SAEL.",
    tickets: "The match organizer can confirm ticket prices. I can help with the cost of laboratory testing.",
    exchange: "An exchange can provide the current metal price. I can help with the cost of having a sample tested at SAEL.",
    retail: "The retailer can confirm the purchase price. I can help with the cost of testing a sample at SAEL.",
    clarify: "Are you asking about the cost of testing a sample? If so, what type of material would you like to submit?",
    general: "I answer questions about SAEL’s laboratory. Which material or service are you interested in?"
  },
  kg: {
    emergency: "Эгер бул азыр болуп жатса, дароо жергиликтүү тез жардам кызматына чалыңыз. Диспетчерге эмне болгонун айтып бериңиз.",
    medical: "Дарылануу же дары тандоо боюнча дарыгерге кайрылыңыз.",
    weather: "Аба ырайын метеокызматтан тактап алыңыз. Мен SAELге үлгүлөрдү кантип тапшырууга болорун айтып бере алам.",
    kitchen: "Казанды ашпозчуларга калтыралы, бизде болсо пробирка бар. Кайсы материалды талдаткыңыз келет?",
    kitchenAgain: "Тамактын рецебин ашпозчулук китептен таба аласыз. Мен лабораториялык талдоолор боюнча жардам бере алам.",
    sports: "Беттештин жыйынтыгын спорт жаңылыктарынан көрө аласыз. Мен SAELдеги талдоонун түрлөрү жана баалары боюнча жардам бере алам.",
    tickets: "Билеттин баасын беттештин уюштуруучусунан тактаңыз. Бул жерден лабораториялык талдоонун баасын биле аласыз.",
    exchange: "Металлдын учурдагы баасын биржадан тактаңыз. Мен SAELде үлгүнү талдоонун баасы боюнча жардам бере алам.",
    retail: "Товардын баасын сатуучудан тактаңыз. Бул жерден үлгүнү SAELде талдоонун баасын биле аласыз.",
    clarify: "Үлгүнү лабораторияда талдоонун баасын сурап жатасызбы? Эгер ошондой болсо, кайсы материалды талдаткыңыз келет?",
    general: "Мен SAEL лабораториясы тууралуу суроолорго жооп берем. Кайсы материал же кызмат сизди кызыктырат?"
  }
};

function outsideTopic(question) {
  if (emergency.test(question)) return "emergency";
  if (laboratory.test(question)) return null;
  if (medical.test(question)) return "medical";
  if (exchange.test(question)) return analyticalTask.test(question) ? null : "exchange";
  if (seller.test(question) && retailMaterial.test(question) && purchase.test(question)) return analyticalTask.test(question) ? null : "retail";
  if (householdTask.test(question) && consumerItem.test(question)) return "general";
  const topic = topics.find(([, pattern]) => pattern.test(question))?.[0];
  if (topic === "sports" && /билет|ticket/iu.test(question)) return "tickets";
  return topic || null;
}

function scopeReply(topic, locale, transcript = []) {
  if (topic === "kitchen" && transcript.some(turn => (turn.actor || turn.role) === "assistant" &&
      Object.values(replies).some(copy => copy.kitchen === turn.text))) topic = "kitchenAgain";
  return { text: replies[locale][topic], sources: [], needsHuman: false, reason: "outside_scope", mode: "knowledge" };
}

function ambiguousMetalPrice(question, previousUser) {
  return metalPrice.test(question.trim()) && !(previousUser && (laboratory.test(previousUser) || analyticalTask.test(previousUser)));
}

const bareCostQuestion = /^(?:(?:а\s+)?(?:сколько(?:\s+(?:это|он|она|они))?\s+стоит|цена|поч[её]м)|(?:and\s+)?(?:how much(?:\s+does\s+it\s+cost)?|the price)|(?:ал\s+эми\s+)?(?:канча турат|баасы канча))[?!.\s]*$/iu;

module.exports = { outsideTopic, scopeReply, ambiguousMetalPrice, bareCostQuestion };
