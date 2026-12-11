"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { prepareMessage } = require("../assistant-language");
const { createAnswerer } = require("../assistant-ai");
const content = require("../cms-seed.json");

const answer = createAnswerer({ root: __dirname, fetch: null });

test("Russian spelling repairs preserve inflections, method codes, quantities and unfamiliar material names", () => {
  const cases = [
    ["Пробы на пробоподгтовку, P5q и P5a, 500 г", "Пробы на пробоподготовку, P5q и P5a, 500 г"],
    ["Склько стоит анлиз методом ICP-MS?", "сколько стоит анализ методом ICP-MS?"],
    ["Флотационые испытания. Как получить резултаты?", "флотационные испытания. Как получить результаты?"],
    ["А срочнно? Можно поговорить со спецаилистом?", "А срочно? Можно поговорить со специалистом?"],
    ["Нужны флотационныее испытания", "Нужны флотационные испытания"],
    ["Как вы проверяете вду?", "Как вы проверяете воду?"],
    ["Как вы проверяете ВДУ и ВДУ-7?", "Как вы проверяете ВДУ и ВДУ-7?"],
    ["вду-7, AR/UT, Au-ICP21, 2.75 кг, соки", "вду-7, AR/UT, Au-ICP21, 2.75 кг, соки"]
  ];
  for (const [typed, expected] of cases) {
    assert.equal(prepareMessage(typed, {}, "ru").question, expected, typed);
  }
});

test("short Russian questions switch back from English while a tariff code alone keeps the conversation language", () => {
  const prior = { messages: [{ actor: "user", text: "How do you test water?" }] };
  for (const text of ["а по срокам?", "а сколько стоит?", "А резултаты?"]) {
    assert.equal(prepareMessage(text, prior, "en").locale, "ru", text);
  }
  assert.equal(prepareMessage("P5q 500 g", prior, "ru").locale, "en");
});

test("Russian practical questions select published information and an explicit human handoff", async () => {
  const cases = [
    ["В какую бутылку налить воду?", /тар.+завис/iu, "service-environment"],
    ["Как отправить образцы из-за рубежа?", /международ.+согласовать/iu, "faq-1"],
    ["Можно получить КП?", /прикрепите ТЗ/iu, "quote-request"],
    ["А срочнно можете сделать анализ?", /условия срочного выполнения согласуются/iu, "faq-3"],
    ["До скольки вы сегодня работаете?", /Пн–Пт.+08:00–17:00/u, "contacts"],
    ["Как я получу резултаты?", /согласованным способом/iu, "home-process"]
  ];
  for (const [text, match, source] of cases) {
    const reply = await answer({ text, locale: "ru", content });
    assert.equal(reply.locale, "ru", text);
    assert.equal(reply.sources[0]?.id, source, text);
    assert.match(reply.text, match, text);
  }
  const mixed = await answer({ text: "Какой у вас телефон и график работы?", locale: "ru", content });
  assert(mixed.text.includes(content.settings.phone));
  const handoff = await answer({ text: "Можно поговорить со спецаилистом?", locale: "ru", content });
  assert.equal(handoff.reason, "user_requested");
  assert.equal(handoff.needsHuman, true);
});
