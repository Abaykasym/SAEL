"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {createAnswerer} = require("../assistant-ai");
const {outsideTopic} = require("../assistant-scope");
const seed = require("../cms-seed.json");

function chat(locale = "ru", content = seed) {
  const answer = createAnswerer({root: __dirname, fetch: null});
  const conversation = {messages: []};
  return async text => {
    conversation.messages.push({actor: "user", text});
    const reply = await answer({text, locale, conversation, content});
    conversation.messages.push({actor: "assistant", text: reply.text});
    return reply;
  };
}

test("a clear everyday question gets no laboratory tariff, unrelated source or handoff", async () => {
  const examples = [
    ["ru", "Какая завтра погода в Бишкеке?", /метеосервис/u],
    ["ru", "Кто написал «Войну и мир»?", /лаборатории/u],
    ["ru", "Как поменять колесо на автомобиле?", /лаборатории/u],
    ["ru", "Как настроить телевизор?", /лаборатории/u],
    ["ru", "Как поменять пароль на телефоне?", /лаборатории/u],
    ["kg", "Бүгүн Бишкекте аба ырайы кандай?", /метеокызмат/u],
    ["en", "Who won the football match?", /sports results/i]
  ];
  for (const [lang, text, pattern] of examples) {
    const answer = await chat(lang)(text);
    assert.match(answer.text, pattern);
    assert.equal(answer.locale, lang);
    assert.deepEqual(answer.sources, []);
    assert.equal(answer.needsHuman, false);
  }
});

test("retail and sports prices break tariff context until a client names a new test", async () => {
  const ask = chat();
  for (const outside of ["Сколько стоит билет на футбол?", "Сколько стоит бутылка воды в магазине?", "Сколько стоит золото на бирже?", "Подскажите цену питьевой воды в супермаркете", "Сколько стоит грамм золота в ломбарде?"]) {
    assert.match((await ask("Сколько стоит пробирный анализ золота?")).text, /Au-ICP|Au1/);
    const result = await ask(outside);
    assert.equal(result.reason, "outside_scope");
    assert.deepEqual(result.sources, []);
    assert.doesNotMatch(result.text, /\d|USD/u);
    const clarification = await ask("а сколько стоит?");
    assert.match(clarification.text, /материал/u);
    assert.deepEqual(clarification.sources, []);
    assert.doesNotMatch(clarification.text, /\d|USD/u);
  }
  assert.match((await chat()("Сколько стоит золото?")).text, /анализ.*\?/u);
});

test("medical questions receive neutral guidance and cooking humour appears once per chat", async () => {
  const ask = chat();
  assert.match((await ask("Как сварить борщ?")).text, /кастрюли/u);
  const medical = await ask("Человеку стало плохо. Что делать при боли в груди?");
  assert.match(medical.text, /скорую помощь/u);
  assert.doesNotMatch(medical.text, /пробирк|кастрюл|тариф/iu);
  assert.equal(medical.needsHuman, false);
  assert.deepEqual(medical.sources, []);
  const routine = await ask("Какие таблетки принять от головной боли?");
  assert.match(routine.text, /врачу/u);
  assert.doesNotMatch(routine.text, /скорую|экстрен/u);
  assert.doesNotMatch((await ask("А как испечь пирог?")).text, /кастрюл/u);
});

test("weather, sports and kitchen words do not take over client or analytical questions", () => {
  for (const text of [
    "Как подготовить пробу воды для анализа после дождя?",
    "Как погода влияет на отправку образца?",
    "Какие лекарства обнаруживаете в пробе воды?",
    "Как анализируют пробы воды с футбольного стадиона?",
    "Сколько стоит анализ бутилированной воды из магазина?",
    "Как поменять пароль на телефоне для входа в LIMS?",
    "Как определяют пирогенный углерод?",
    "Кто выиграл тендер на лабораторные услуги?",
    "Можно определить PFAS в воде?", "Сколько стоит P5q?"
  ]) assert.equal(outsideTopic(text), null, text);
});

test("a published editorial answer to the exact everyday question takes priority", async () => {
  const content = structuredClone(seed);
  const question = "Какая завтра погода в Бишкеке?";
  const text = "Условия приёма доставки в непогоду уточняйте по телефону лаборатории.";
  content.assistant.knowledge.push({id: "delivery-weather", status: "published", title: {ru: question}, text: {ru: text}});
  assert.equal((await chat("ru", content)(question)).text, text);
  content.assistant.knowledge.at(-1).status = "draft";
  assert.notEqual((await chat("ru", content)(question)).text, text);
});
