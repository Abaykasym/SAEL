"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAnswerer } = require("../assistant-ai");
const content = require("../cms-seed.json");

const conversations = {
  kg: [
    [
      "preparation",
      "Мени үлгүлөрдү даярдоо кызыктырат. Кандай үлгүлөрдү тапшырсам болот?",
      "Бургулоо кернин анализге кантип даярдайсыздар?",
      "P5a пакети боюнча кернди даярдоо канча турат?",
      "Ал канча убакытты алат?"
    ],
    [
      "precious-metals",
      "Баалуу металлдарды талдаткым келет. Кандай үлгүлөрдү кабыл аласыздар?",
      "Рудадагы алтынды кантип аныктайсыздар?",
      "Алтынды пробирдик ыкма менен талдоо канча турат?",
      "Жыйынтыгын качан алсам болот?"
    ],
    [
      "multi-element",
      "Көп элементтүү талдоо үчүн кандай үлгүлөрдү кабыл аласыздар?",
      "Руданы көп элементтүү талдоо кандай жүргүзүлөт?",
      "Мындай талдоонун баасы канча?",
      "Көп элементтүү талдоонун жыйынтыгы канча убакытта даяр болот?"
    ],
    [
      "metallurgy",
      "Металлургиялык сыноолорго кандай үлгүлөр жарайт?",
      "Флотациялык сыноолор кандай жүргүзүлөт?",
      "Ал эми флотациянын баасы канча?",
      "Буга канча убакыт кетет?"
    ],
    [
      "environment",
      "Экологиялык изилдөөлөр үчүн кандай үлгүлөрдү кабыл аласыздар?",
      "Сууну кантип талдайсыздар?",
      "Сууда эриген металлдарды аныктоо канча турат?",
      "Сууну талдоонун жыйынтыгы канча убакытта даяр болот?"
    ],
    [
      "inspection",
      "Кандай материалдардын партиясын инспекциядан өткөрсө болот?",
      "Руданы жөнөтүүдө инспекция кандай жүргүзүлөт?",
      "Мындай инспекция канча турат?",
      "Мөөнөтү кандай?"
    ],
  ],
  en: [
    [
      "preparation",
      "I'm interested in sample preparation. What samples can I send you?",
      "How do you prepare drill core for analysis?",
      "How much does it cost to prepare drill core with the P5a package?",
      "And what's the turnaround time?"
    ],
    [
      "precious-metals",
      "I'd like to have samples tested for precious metals. What kinds of samples do you accept?",
      "How do you determine gold in ore?",
      "How much does a fire assay for gold cost?",
      "When can I get the results?"
    ],
    [
      "multi-element",
      "What samples do you accept for multi-element analysis?",
      "How do you carry out multi-element analysis of ore?",
      "How much does that analysis cost?",
      "What's the turnaround time for multi-element analysis?"
    ],
    [
      "metallurgy",
      "What samples are suitable for metallurgical testing?",
      "How do you carry out flotation tests?",
      "And how much does flotation cost?",
      "How long will it take?"
    ],
    [
      "environment",
      "What samples do you accept for environmental testing?",
      "How do you test water?",
      "How much does it cost to measure dissolved metals in water?",
      "What is the turnaround time for water analysis?"
    ],
    [
      "inspection",
      "What materials can I request a lot inspection for?",
      "How do you inspect an ore shipment before dispatch?",
      "How much does that inspection cost?",
      "What's the turnaround time?"
    ],
  ],
};

const clientQuestions = {
  en: {
    container: "What bottel should I use for a water sample?",
    shipping: "Can I send sampels from another country?",
    quotation: "How can I request a qoute and attach my technical specification?",
    urgent: "Do you offer urgnt testing?",
    hours: "What are your opening hours?",
    report: "How will I receive my resutls?",
    unknownCode: "How much does P5q cost for 500 g?",
    waterTypo: "How do you test wtaer?",
    preparationPrice: "How much does P5a cost for 500 g?",
    handoff: "Could I speak to a specalist?",
    switchLanguage: "Сууну кантип талдайсыздар?",
    waterTurnaround: "How long does it take?",
  },
  kg: {
    container: "Суу улгусун кандай идишке куюшум керек?",
    shipping: "Башка олкодон улгулорду жонотсом болобу?",
    quotation: "Коммерциялык сунушту кантип сурасам болот? Техникалык тапшырманы тиркесем болобу?",
    urgent: "Шашылыш талдоо жасайсыздарбы?",
    hours: "Иш убактынар кандай?",
    report: "Жыйынтыкты кантип алам?",
    unknownCode: "P5q боюнча 500 г үлгү канча турат?",
    waterTypo: "Сууну кантип талдайсынар?",
    preparationPrice: "P5a боюнча 500 г кернди даярдоо канча турат?",
    handoff: "Адис менен суйлошсом болобу?",
    switchLanguage: "How do you test water?",
    waterTurnaround: "Анын мөөнөтү канча?",
  },
};

function citesService(reply, id) {
  const slug = id === "preparation" ? "sample-preparation" : id;
  return reply.sources.some(({ url }) => url.includes("service=" + id) || url.includes("/services/" + slug + "/"));
}

function assertClientAnswer(topic, reply, locale) {
  const expectedLocale = topic === "switchLanguage" ? (locale === "en" ? "kg" : "en") : locale;
  assertLanguage(reply.text, expectedLocale);
  switch (topic) {
    case "container": // Container selection before sampling
      assert.match(reply.text, /container|bottle|идиш/iu);
      assert.match(reply.text, /substance|analyte|parameter|preservation|консервация|затка|көрсөткүч/iu);
      break;
    case "shipping": // International shipping
      assert.match(reply.text, /international|another country|эл аралык|башка өлкө/iu);
      assert.match(reply.text, /agree|confirm|in advance|макулдаш|алдын ала/iu);
      break;
    case "quotation":
      assert.match(reply.text, /attach|upload|тирке/iu);
      assert(reply.sources.some(source => source.url.includes("#request")));
      break;
    case "urgent":
      assert.match(reply.text, /urgent|expedit|шашылыш/iu);
      assert.match(reply.text, /confirm|agree|ыраст|макулдаш/iu);
      break;
    case "hours":
      assert.match(reply.text, /08:00.+17:00/u);
      assert.match(reply.text, /Mon|Дүйшөмбү/iu);
      break;
    case "report":
      assert.match(reply.text, /results?|report|жыйынтык|отчет/iu);
      assert.match(reply.text, /agreed|макулдаш/iu);
      break;
    case "unknownCode": // Unrecognised service code must never silently become a known one.
      assert.doesNotMatch(reply.text, /USD\s*\d|\$\s*\d|\bP5a\b/iu);
      assert(reply.needsHuman || /clarify|check|confirm|which|такта|ыраст|кайсы/iu.test(reply.text));
      break;
    case "waterTypo":
    case "switchLanguage":
      assert.match(reply.text, /pH|ICP-AES|ICP-MS/u);
      assert(citesService(reply, "environment"));
      break;
    case "preparationPrice":
      assert.match(reply.text, /6[.,]80\s*\+\s*1[.,]00\s*\/\s*(?:kg|кг)/iu);
      assert.doesNotMatch(reply.text, /6[.,]30\s*\+/u);
      break;
    case "handoff":
      assert.equal(reply.needsHuman, true);
      assert.equal(reply.reason, "user_requested");
      assert.match(reply.text, /specialist|employee|адис|кызматкер/iu);
      break;
    case "waterTurnaround":
      assert.match(reply.text, /water|суу/iu);
      assert.match(reply.text, /turnaround|confirm|мөөнөт|ыраст|убакыт/iu);
      break;
  }
}

const expectations = {
  preparation: { samples: /core|керн/iu, methods: /crush|pulveriz|майдалоо/iu, deadline: /preparation|даярдоо/iu },
  "precious-metals": { samples: /ore|concentrate|руда|концентрат/iu, methods: /fire assay|пробирдик/iu, deadline: /precious|баалуу/iu },
  "multi-element": { samples: /core|rock|керн|тоо тектери/iu, methods: /ICP[-‑–]|XRF/iu, deadline: /multi[- ]element|көп элемент/iu },
  metallurgy: { samples: /ore|concentrate|руда|концентрат/iu, methods: /Outotec[\s\S]*Denver/iu, deadline: /metallurg|металлург/iu },
  environment: { samples: /water|суу/iu, methods: /ICP-(?:AES|MS)/iu, deadline: /water|суу/iu },
  inspection: { samples: /ore|concentrate|руда|концентрат/iu, methods: /sampl|shipment|үлгү|жөнөт/iu, deadline: /inspection|инспекция/iu }
};

function conversation(locale) {
  const messages = [];
  const answer = createAnswerer({ root: __dirname, fetch: null });
  return async function ask(text) {
    messages.push({ actor: "user", text });
    const reply = await answer({ content, locale, text, conversation: { messages } });
    messages.push({ actor: "assistant", text: reply.text });
    return reply;
  };
}

function assertLanguage(text, locale) {
  if (locale === "en") {
    assert.doesNotMatch(text, /\p{Script=Cyrillic}/u);
    assert.match(text, /\b(?:the|are|by|for|we|on|to|and|or|confirm|samples?|required|depends?|Mon|laboratory)\b/i);
  } else {
    // Scientific acronyms, currencies, element symbols and equipment names are international.
    assert.match(text, /[ңөү]/iu);
    assert.doesNotMatch(text, /(?:уточнит|опубликован|по запросу|результаты|стоимость|условия доставки|the laboratory|upon request|per sample|sample preparation)/iu);
  }
}

function assertPrice(reply, service, locale) {
  const { text, sources } = reply;
  if (service === "inspection") {
    assert(citesService(reply, "inspection"));
    assert.match(text, /quotation|quote|scope|location|көлөм|эсептел|сунуш/iu);
    assert.doesNotMatch(text, /USD\s*\d/u);
    return;
  }
  const category = content.services.find(item => item.id === service).category;
  assert(sources.some(source => source.url.includes("category=" + category)), text);
  switch (service) {
    case "preparation":
      for (const row of content.priceEntries.filter(item => /^P5a · [\d,]+ g$/.test(item.code))) {
        assert(text.includes(row.amountLocalized?.[locale] || row.amount), row.code + " with surcharge: " + text);
      }
      break;
    case "precious-metals":
      assert.match(text, /Au-ICP2[12]|Au-AA2[34]|Au1(?:\W|$)/i);
      assert.match(text, /USD\s*\d+(?:[.,]\d+)/iu);
      break;
    case "multi-element":
      assert.match(text, /(?:AR|MA)\/UT/);
      assert.match(text, /\+\s*\d+[.,]\d+\s*\/\s*(?:element|элемент)/iu);
      break;
    case "metallurgy":
      assert.match(text, /flotation|флотаци/iu);
      assert.match(text, /request|quot|agree|суроо|өтүнүч|макулдаш|сунуш/iu);
      assert.doesNotMatch(text, /6[,\s]?700|11[,\s]?780/);
      break;
    case "environment":
      assert.match(text, /\bW6\b/);
      assert.match(text, /40[.,]60/);
      assert.match(text, /3[.,]40/);
      assert.match(text, /filter|чыпк/iu);
      break;
  }
}

for (const [locale, groups] of Object.entries(conversations)) {
  test("a visitor can discuss all six services in one " + locale + " conversation", async t => {
    const ask = conversation(locale);
    for (const [service, samples, methods, price, deadline] of groups) {
      const expected = expectations[service];
      // Each reply enters the same visitor history, even when a subtest fails.
      for (const [facet, question] of Object.entries({ samples, methods, price, deadline })) {
        await t.test(service + " / " + facet, async () => {
          const reply = await ask(question);
          assertLanguage(reply.text, locale);
          assert(reply.sources.length, reply.text);
          if (facet === "price") return assertPrice(reply, service, locale);
          if (facet === "deadline") {
            assert(reply.sources.some(source => source.url.includes("#faq")) || citesService(reply, service));
            assert.match(reply.text, expected.deadline);
            assert.match(reply.text, /confirm|depend|agree|такта|ыраст|макулдаш|жараша/iu);
            assert.match(reply.text, locale === "en" ? /14 working days/iu : /14 жумуш күнү/iu);
            assert.match(reply.text, locale === "en" ? /special rates/iu : /атайын тариф/iu);
            return;
          }
          assert(citesService(reply, service), reply.text);
          assert.match(reply.text, expected[facet]);
        });
      }
    }
    for (const [topic, question] of Object.entries(clientQuestions[locale])) {
      await t.test(question, async () => assertClientAnswer(topic, await ask(question), locale));
    }
  });
}

test("a visitor can switch answer languages without changing page or losing service context", async () => {
  const ask = conversation("ru");
  const first = await ask("How do you test water?");
  assertLanguage(first.text, "en");
  assert(first.sources.some(source => source.title === content.services.find(s => s.id === "environment").name.en));
  const followUp = await ask("Жыйынтыгы канча убакытта даяр болот?");
  assertLanguage(followUp.text, "kg");
  assert.match(followUp.text, /суу/iu);
  const back = await ask("What is the turnaround time?");
  assertLanguage(back.text, "en");
  assert.match(back.text, /water/i);
});
