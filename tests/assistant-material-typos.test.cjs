"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { prepareMessage } = require("../assistant-language");
const { createAnswerer } = require("../assistant-ai");
const content = require("../cms-seed.json");

test("material corrections leave codes, measurements, other words and named topic changes intact", () => {
  const clean = text => prepareMessage(text, {}, "ru").question;
  assert.equal(clean("золтоо в рдуе, сербро и растворённые металы"), "золото в руде, серебро и растворённые металлы");
  assert.equal(clean("металы в вдое, PFAS, P5q, Au-ICP21, 0,25 кг"), "металлы в воде, PFAS, P5q, Au-ICP21, 0,25 кг");
  assert.equal(clean("рода, метал, серб, соки"), "рода, метал, серб, соки");
  assert.equal(clean("Вернёмся к образцам."), "Вернёмся к образцам.");
  assert.equal(clean("Вернёмся к пробам PFAS. Какая цена?"), "Вернёмся к пробам PFAS. Какая цена?");
});

test("short price follow-ups use the latest material even when the visitor omits letters", async () => {
  const answer = createAnswerer({ root: __dirname, fetch: null });
  const conversation = { messages: [] };
  const ask = async text => {
    conversation.messages.push({ actor: "user", text });
    const reply = await answer({ text, locale: "ru", content, conversation });
    conversation.messages.push({ actor: "assistant", text: reply.text });
    return reply.text;
  };
  assert.match(await ask("Как определяете золтоо в руде?"), /пробирн/iu);
  assert.match(await ask("а сколько стоит?"), /Au-ICP21/u);
  assert.match(await ask("Определяете растворённые металы в вдое?"), /фильтр[\s\S]*ICP-AES/iu);
  assert.match(await ask("а сколько стоит?"), /W6[\s\S]*3[.,]40/u);
  assert.match(await ask("А сербро в руде?"), /серебра/iu);
  const silver = await ask("а сколько стоит?");
  assert.match(silver, /Ag1/u);
  assert.doesNotMatch(silver, /Au-ICP|W6/u);
  assert.match(await ask("Как проводят флотационые испытания руды?"), /Outotec.+Denver/u);
  assert.match(await ask("а сколько стоит?"), /флотацион[\s\S]*по запросу/iu);
  assert.doesNotMatch(await ask("Сколько стоит P5q на 500 г?"), /USD\s*\d|P5a/u);
  await ask("Можно определить PFAS в воде?");
  assert.doesNotMatch(await ask("а сколько стоит?"), /W6|USD\s*\d/u);
  assert.match(await ask("Вернёмся к пробам. Как определяете золото в руде пробирным методом?"), /пробирн/iu);
  assert.match(await ask("а сколько стоит?"), /Au-ICP21/u);
});
