"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAnswerer } = require("../assistant-ai");
const content = require("../cms-seed.json");

function visitor() {
  const answer = createAnswerer({ root: __dirname, fetch: null });
  const conversation = { messages: [] };
  return async text => {
    conversation.messages.push({ actor: "user", text });
    const reply = await answer({ text, locale: "ru", content, conversation });
    conversation.messages.push({ actor: "assistant", text: reply.text });
    return reply;
  };
}

test("drill core preparation has a procedure and a contextual price in Russian", async () => {
  const ask = visitor();
  const reply = await ask("Как вы готовите буровой керн к анализу?");
  assert.match(reply.text, /дробление/iu);
  assert.match(reply.text, /истирание/iu);
  assert(reply.sources.some(source => source.url.includes("preparation")));
  assert.match((await ask("а сколько стоит?")).text, /P5a.+USD/u);
  assert.match((await ask("а по срокам?")).text, /пробоподготовка[\s\S]*14 рабочих дней/iu);
});

test("asking about flotation after assaying gold switches methods, prices and turnaround", async () => {
  const ask = visitor();
  await ask("Как определяете золото в руде пробирным методом?");
  assert.match((await ask("а сколько стоит?")).text, /Au-ICP21.+USD/u);
  const method = await ask("Как у вас проводят флотационные испытания?");
  assert.match(method.text, /Outotec.+Denver/u);
  const price = await ask("а сколько стоит?");
  assert.match(price.text, /флотаци[\s\S]*по запросу/iu);
  assert.doesNotMatch(price.text, /Au-ICP|\bUSD\s*\d/u);
  assert.match((await ask("а по срокам?")).text, /металлургические испытания/iu);
});

test("elliptical mass questions replace the previous aliquot only in price context", async () => {
  const ask = visitor();
  const tariff = grams => content.priceEntries.find(row => row.code === "P5a · " + grams + " g").amount;
  const small = await ask("Сколько стоит подготовка керна P5a на 250 г?");
  assert(small.text.includes(tariff(250)));
  const large = await ask("А если 500 граммов?");
  assert(large.text.includes(tariff(500)));
  assert(!large.text.includes(tariff(250)));
  assert((await ask("а сколько стоит?")).text.includes(tariff(500)));
  assert((await ask("А для 0,25 кг?")).text.includes(tariff(250)));
  assert.match((await ask("а по срокам?")).text, /пробоподготовка/iu);
  assert.doesNotMatch((await ask("А для 500 г?")).text, /USD\s*\d/u);
});

test("changing mass never converts a mistyped tariff code into a real tariff", async () => {
  const ask = visitor();
  await ask("Сколько стоит подготовка керна P5q на 250 г?");
  assert.doesNotMatch((await ask("А для 500 г?")).text, /USD\s*\d|P5a/i);
});
