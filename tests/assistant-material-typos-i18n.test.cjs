"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createAnswerer} = require("../assistant-ai");
const {prepareMessage} = require("../assistant-language");
const content = require("../cms-seed.json");

const questions = {
  en: {
    gold: "How do you measure golld in ore?", water: "Can you test for dissovled metlas in wtaer?",
    silver: "What about silvr in ore?", flotation: "How do you run flotaton tests on ore?",
    price: "How much is that?", unit: "What's the price per sample?", unitShort: "How much per sample?",
    prepare: "How much does it cost to prepare 500 g of drill core under P5a?",
    wrongCode: "And how much for 500 g under P5q?", unknown: "Can you test water for PFAS?",
    unrelated: "How much is a football ticket?", back: "Back to my samples. How do you determine gold in ore by fire assay?"
  },
  kg: {
    gold: "Рудадагы алытнды кантип аныктайсынар?", water: "Сууда эриген метладарды аныктайсынарбы?",
    silver: "А рудадагы кумшту кантип аныктайсынар?", flotation: "Руданы флотациялык сыноодон кантип откоросунор?",
    price: "Баасычы?", unit: "Бир үлгү канча турат?", unitShort: "Бир улгунун баасы канча?",
    prepare: "500 г кернди P5a пакети менен даярдоо канча турат?",
    wrongCode: "А P5q коду менен 500 г канча турат?", unknown: "Сууда PFAS бар-жогун аныктай аласыздарбы?",
    unrelated: "Футболго билет канча турат?", back: "Эми кайра үлгүлөргө келели. Рудадагы алтынды пробирдик ыкма менен кантип аныктайсыздар?"
  }
};

for (const [locale, q] of Object.entries(questions)) {
  test(locale + " follow-ups use only the active assay and its published charges", async () => {
    const answer = createAnswerer({root: __dirname, fetch: null});
    const conversation = {messages: []};
    const ask = async text => {
      conversation.messages.push({actor: "user", text});
      const reply = await answer({text, locale, content, conversation});
      assert.equal(reply.locale, locale);
      conversation.messages.push({actor: "assistant", text: reply.text});
      return reply.text;
    };
    const checkGold = text => {
      assert.match(text, /Au-ICP21.+14\.50/u);
      assert.doesNotMatch(text, /Ag1|PGM1|W6|P5a/u);
    };
    assert.match(await ask(q.gold), /fire assay|пробирдик/iu);
    checkGold(await ask(q.price));
    assert.match(await ask(q.water), /filter[\s\S]+ICP-AES|чыпкалап[\s\S]+ICP-AES/iu);
    assert.match(await ask(q.unitShort), /W6[\s\S]+40\.60[\s\S]+3\.40/u);
    assert.match(await ask(q.silver), /acid digestion|кислота менен ажыратуу/iu);
    const silver = await ask(q.unit);
    assert.doesNotMatch(silver, /Au-ICP|W6|P5a/u);
    for (const code of ["Ag1", "Ag2", "Ag3"]) {
      const published = content.priceEntries.find(row => row.code === code);
      assert(silver.split("\n").find(line => line.startsWith(code + " —"))?.includes(published.amount));
    }
    assert.match(await ask(q.flotation), /Outotec.*Denver/u);
    assert.match(await ask(q.price), /on request|суроо боюнча/iu);
    assert.match(await ask(q.prepare), /P5a.+500 g.+6\.80 \+ 1\.00\/kg/u);
    assert.doesNotMatch(await ask(q.wrongCode), /P5a|USD\s*\d/u);
    await ask(q.unknown);
    assert.doesNotMatch(await ask(q.price), /W6|USD\s*\d/u);
    await ask(q.unrelated);
    assert.doesNotMatch(await ask(q.unit), /USD\s*\d|P5a|Au-ICP|Ag1|W6/u);
    assert.match(await ask(q.back), /fire assay|пробирдик/iu);
    checkGold(await ask(q.price));
  });
}

test("spelling repairs and shorthand preserve identifiers and analyte qualifiers", () => {
  const en = value => prepareMessage(value, {}, "en").question;
  const kg = value => prepareMessage(value, {}, "kg").question;
  assert.equal(en("gold, good, cold, sold, PFAS, Au-ICP21, P5q, 0.10 g"), "gold, good, cold, sold, PFAS, Au-ICP21, P5q, 0.10 g");
  assert.equal(kg("P5q, W6, PFAS, 500 г"), "P5q, W6, PFAS, 500 г");
  assert.equal(en("Back to my PFAS samples. How much per sample?"), "Back to my PFAS samples. How much per sample?");
  assert.match(kg("Бир улгунун баасы канча P5q?"), /P5q/u);
});
