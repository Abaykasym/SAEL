"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAnswerer } = require("../assistant-ai");
const seed = require("../cms-seed.json");

// Use the same history shape as assistant-server.aiReply. Source links are
// intentionally absent from history, just as they are after a page reload.
function visitor(content = seed, locale = "ru") {
  const answer = createAnswerer({ root: __dirname, fetch: null });
  const messages = [];
  return async text => {
    messages.push({ actor: "user", text });
    const reply = await answer({ text, content, locale, conversation: { messages } });
    messages.push({ actor: "assistant", text: reply.text });
    return reply;
  };
}

const services = [
  ["preparation", "пробоподготовки", /керн|геологическ|пород/iu, /дроблен|дробят|истирани|сушк/iu],
  ["precious-metals", "анализа драгоценных металлов", /руд|концентрат|пульп/iu, /пробирн|кислотн|выщелач/iu],
  ["multi-element", "многоэлементного анализа", /керн|пород|концентрат/iu, /ICP[-‑–]|XRF/iu],
  ["metallurgy", "металлургических испытаний", /руд|пульп|концентрат/iu, /выщелач|флотаци|гравитаци/iu],
  ["environment", "экологических исследований", /вод[аыуе]|почв|пыль/iu, /ICP[-‑–]|GC[-‑–]|хроматограф|мокр.{1,4}хими/iu],
  ["inspection", "инспекции отгрузки руды", /руд|продукт.{1,5}переработки|концентрат/iu, /отбор|отбира|влажност|пробоподготов/iu]
];

function priceReply(id, reply) {
  assert(reply.sources.length, "a published source for " + id);
  if (id === "inspection") {
    assert.match(reply.text, /расч[её]т|рассчит|рассчиты|запрос|индивидуальн/iu);
    assert.doesNotMatch(reply.text, /USD\s*\d|\$\s*\d/i);
    return;
  }
  const service = seed.services.find(item => item.id === id);
  const rows = seed.priceEntries.filter(item => item.category === service.category);
  // At least one identifiable example with its complete published amount, including
  // per-kg/per-element surcharges, ranges or alternative rates when present.
  assert(rows.some(row => {
    const hasLabel = reply.text.includes(row.title.ru) || (row.code && reply.text.includes(row.code));
    const rates = [row.amountLocalized?.ru, row.amount].filter(amount => amount?.includes("USD"));
    return hasLabel && rates.some(rate => reply.text.includes(rate));
  }), "expected an applicable full tariff in " + reply.text);
}

function turnaroundReply(reply) {
  assert.match(reply.text, /по контракту.+14 рабочих дней/iu);
  assert.match(reply.text, /в остальных случаях сроки согласуются индивидуально/iu);
  assert.match(reply.text, /срочное выполнение.+специальным тарифам/iu);
  assert.doesNotMatch(reply.text, /\b(?:45|90)\s*(?:дн|сут)|гарантируем.{0,24}\d/iu);
}

for (const [id, topic, sampleWords, methodWords] of services) {
  test("visitor receives four in-scope answers about " + id, async () => {
    // Each fully qualified question also has to work when it opens a new chat.
    const samples = await visitor()("Какие пробы вы принимаете для " + topic + "?");
    assert.match(samples.text, sampleWords);
    assert(samples.sources.some(source => source.url?.includes(id)), samples.text);
    const methods = await visitor()("Какие методы применяете для " + topic + "?");
    assert.match(methods.text, methodWords);
    assert(methods.sources.some(source => source.url?.includes(id)), methods.text);
    priceReply(id, await visitor()("Сколько стоит услуга " + topic + "?"));
    turnaroundReply(await visitor()("Какие сроки выполнения " + topic + "?"));
  });
}

test("brief follow-ups retain a service and an explicit new service replaces it", async () => {
  const ask = visitor();
  await ask("Какие пробы нужны для многоэлементного анализа?");
  assert.match((await ask("А как проводится анализ?")).text, /ICP[-‑–]|XRF/i);
  priceReply("multi-element", await ask("А сколько это стоит?"));
  turnaroundReply(await ask("И какие сроки?"));
  assert.match((await ask("Теперь интересует инспекция при отгрузке руды. Какие пробы принимаете?")).text, /руд|концентрат/iu);
  priceReply("inspection", await ask("А сколько это стоит?"));
});

test("sample, method, price and turnaround follow-ups work in English and Kyrgyz", async () => {
  for (const [locale, questions, matrix, method, deadline] of [
    ["en", ["What samples do you accept for precious metals analysis?", "How do you carry out the analysis?", "How much does it cost?", "What is the turnaround time?"], /ore|concentrate|pulp/i, /fire assay|leach|digestion/i, /confirm|depend|agree|quotation|scope/i],
    ["kg", ["Баалуу металлдарды талдоо үчүн кандай үлгүлөрдү кабыл аласыздар?", "Анализ кандай жүргүзүлөт?", "Баасы канча?", "Канча убакыт талап кылынат?"], /руда|концентрат|пульпа/iu, /пробир|эрит|кислота/iu, /такта|макулдаш|жараша|ыраст/iu]
  ]) {
    const ask = visitor(seed, locale);
    assert.match((await ask(questions[0])).text, matrix, locale);
    assert.match((await ask(questions[1])).text, method, locale);
    const cost = await ask(questions[2]);
    assert.match(cost.text, /USD\s*\d/iu, locale);
    assert.doesNotMatch(cost.text, /бутылочн|bottle.roll|USD 33.05/iu, locale);
    assert.match((await ask(questions[3])).text, deadline, locale);
  }
});

test("an applicable published price edit, draft status and formula reach the visitor", async () => {
  const content = structuredClone(seed);
  const entry = content.priceEntries.find(row => row.code === "Au-ICP21");
  entry.amount = "USD 19.73";
  entry.amountLocalized = { ru: entry.amount, en: entry.amount, kg: entry.amount };
  const question = "Сколько стоит анализ золота по коду Au-ICP21?";
  assert.match((await visitor(content)(question)).text, /USD 19\.73/);
  entry.status = "draft";
  assert.doesNotMatch((await visitor(content)(question)).text, /19\.73/);
  const preparation = await visitor()("Сколько стоит пробоподготовка P5a на 250 г?");
  assert.match(preparation.text, /6[.,]30\s*\+\s*1[.,]00\s*\/\s*(?:kg|кг)/i);
});

test("individual flotation pricing is distinct from the bottle-roll program and silver from gold", async () => {
  const flotation = await visitor()("Сколько стоит флотация руды?");
  assert.match(flotation.text, /запрос|соглас|программ|расч[её]т/iu);
  assert.doesNotMatch(flotation.text, /6[,\s]?700|11[,\s]?780/);
  const silver = await visitor()("Сколько стоит анализ серебра в цианидном растворе?");
  assert.match(silver.text, /серебр/iu);
  assert.match(silver.text, /USD 4\.50/i);
  assert.doesNotMatch(silver.text, /USD 8\.20|Au-ICP2/i);
});

test("editing or hiding the sample section removes stale public service details", async () => {
  const content = structuredClone(seed);
  const service = content.services.find(row => row.id === "multi-element");
  service.samples.ru = "Образцы по спецификации SAMPLE-R7.";
  const details = content.serviceContent[service.id].ru;
  details.sampleTags = ["Образцы по спецификации SAMPLE-R7"];
  const question = "Какие пробы принимают для многоэлементного анализа?";
  assert.match((await visitor(content)(question)).text, /SAMPLE-R7/);
  content.sections.find(row => row.page === "service-multi-element" && row.targetId === "detail-samples").enabled = false;
  assert.doesNotMatch((await visitor(content)(question)).text, /SAMPLE-R7/);
  content.pages.find(row => row.kind === "service" && row.serviceId === service.id).status = "draft";
  const hidden = await visitor(content)(question);
  assert(!hidden.sources.some(source => source.url?.includes("service=multi-element")));
});

test("visitors can ask about working days on another language's page, without naming a service", async () => {
  const ask = visitor(seed, "en");
  for (const text of [
    "примерное количество дней на заказ",
    "Сколько рабочих дней нужно на выполнение заказа?",
    "А когда я получу результаты?",
    "Как быстро я могу получить результаты?",
    "Сколько времени занимает анализ?",
    "А кол-во дней по контракту?"
  ]) {
    const reply = await ask(text);
    assert.equal(reply.locale, "ru", text);
    assert.equal(reply.reason, "published_answer", text);
    turnaroundReply(reply);
  }
  for (const [text, locale] of [
    ["How many working days does an order take?", "en"],
    ["How much time does it take to complete my order?", "en"],
    ["How soon will I get my results?", "en"],
    ["Буйрутма канча жумуш күнүндө аткарылат?", "kg"],
    ["Болжол менен канча кун керек?", "kg"]
  ]) {
    const reply = await ask(text);
    assert.equal(reply.locale, locale, text);
    assert.equal(reply.text, seed.faqs[locale][2][1], text);
  }
});

test("a rush fee is not a standard tariff and a later explicit service selects its own price", async () => {
  const ask = visitor();
  await ask("Какая цена анализа воды?");
  for (const text of ["А срочно?", "А сколько стоит?", "Сколько стоит срочный анализ воды?"]) {
    const reply = await ask(text);
    assert.match(reply.text, /специальным тарифам/iu, text);
    assert.doesNotMatch(reply.text, /USD|\bW1\b/iu, text);
  }
  assert.match((await ask("Сколько стоит несрочный анализ воды?")).text, /W1.+USD/iu);
  assert.match((await ask("How much does crushing cost?")).text, /P5b.+USD/iu);
  priceReply("precious-metals", await ask("Сколько стоит анализ золота по коду Au-ICP21?"));
  assert.match((await ask("примерное количество дней на заказ")).text, /драгоценные металлы[\s\S]*14 рабочих дней/iu);
  assert.match((await ask("А сколько стоит?")).text, /Au-ICP21/u);
});

test("turnaround uses the edited turnaround FAQ rather than a time from an unrelated process", async () => {
  const content = structuredClone(seed);
  const publicFaq = content.faqs.ru.find(([question]) => question === "Сколько времени занимает анализ?");
  publicFaq[1] = "Срок зависит от загрузки. При согласовании укажите номер заявки TIME-FAQ-R8.";
  const reply = await visitor(content)("Какие сроки выполнения многоэлементного анализа?");
  assert.match(reply.text, /TIME-FAQ-R8/);
  assert.doesNotMatch(reply.text, /72 часа|90 дней|45 дней/iu);
  assert.equal((await visitor(content)("примерное количество дней на заказ")).text, publicFaq[1]);
});
