"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const content = require("../cms-seed.json");
const {createAnswerer} = require("../assistant-ai");
const {outsideTopic} = require("../assistant-scope");

function chat(locale) {
  const answer = createAnswerer({root: __dirname, fetch: null});
  const conversation = {messages: []};
  return async text => {
    conversation.messages.push({actor: "user", text});
    const reply = await answer({text, content, locale, conversation});
    conversation.messages.push({actor: "assistant", text: reply.text});
    assert.equal(reply.locale, locale);
    return reply;
  };
}

for (const scenario of [
  {
    lang: "kg", weather: "Эртең Бишкекте жамгыр жаайбы?", cook: "Борщту кантип жасайм?", pie: "А пирогду кантип бышырам?",
    tickets: "Футболго билет канча турат?", price: "А баасы канча?", emergency: "Бирөөнүн көкүрөгү ооруп, абалы начарлап жатат.",
    gold: "Рудадагы алтынды пробирдик ыкма менен кантип аныктайсыздар?",
    forecast: /метеокызмат/u, smile: /пробирка/u, recipe: /рецепт/iu, match: /билет/iu, clarify: /материал|үлгү/iu, help: /тез жардам/u
  },
  {
    lang: "en", weather: "What is the weahter in Bishkek?", cook: "How do I cook borscht?", pie: "And how do I bake a pie?",
    tickets: "How much is a tikcet to the footbal match?", price: "How much is that?", emergency: "Someone has chest pain and feels unwell.",
    gold: "How do you determine gold in ore by fire assay?",
    forecast: /forecast/i, smile: /saucepan/i, recipe: /cookbook/i, match: /ticket/i, clarify: /what kind of sample/i, help: /ambulance/i
  }
]) {
  test(scenario.lang + " chat handles everyday topics, asks what the price is for and returns to the named assay", async () => {
    const ask = chat(scenario.lang);
    for (const [question, expected] of [
      [scenario.weather, scenario.forecast], [scenario.cook, scenario.smile], [scenario.tickets, scenario.match],
      [scenario.price, scenario.clarify], [scenario.emergency, scenario.help], [scenario.pie, scenario.recipe]
    ]) {
      const reply = await ask(question);
      assert.match(reply.text, expected);
      assert.deepEqual(reply.sources, []);
      assert.equal(reply.needsHuman, false);
      assert.doesNotMatch(reply.text, /USD|Au-ICP|W6/);
      if (question !== scenario.cook) assert.doesNotMatch(reply.text, scenario.smile);
    }
    await ask(scenario.gold);
    assert.match((await ask(scenario.lang === "en" ? "And how much does it cost?" : "Канча турат?")).text, /Au-ICP21/);
  });
}

test("weather, retail and stadium locations keep their laboratory meaning in both languages", () => {
  for (const q of [
    "Can you test water from a football stadium?", "What would it cost to test a bottle of water from the store?",
    "Футбол аянтындагы сууну текшере аласыздарбы?", "Дүкөндөн алынган сууну талдатуу канча турат?"
  ]) assert.equal(outsideTopic(q), null, q);
  for (const [q, topic] of [
    ["What is silver trading at today?", "exchange"], ["Дүкөндө бир бөтөлкө суу канча турат?", "retail"],
    ["What’s the price of water at the shop?", "retail"], ["Биржада алтын канча турат?", "exchange"],
    ["What medicine should I take?", "medical"], ["Кандай дары ичсем болот?", "medical"]
  ]) assert.equal(outsideTopic(q), topic, q);
});
