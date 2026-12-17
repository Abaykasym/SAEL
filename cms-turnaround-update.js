"use strict";

// Replace only the original published question/answer pairs. Editors can
// reorder, change or remove an entry without the migration undoing their work.
const formerAnswers = new Map([
  ["Сколько времени занимает анализ?", "Срок зависит от выбранного пакета и загрузки лаборатории. Подтвердите срок при запросе коммерческого предложения."],
  ["Можно ли получить срочный анализ?", "Возможность и условия срочного выполнения согласуются для конкретной задачи."],
  ["Каковы сроки анализа воды?", "Срок зависит от выбранных показателей и загрузки лаборатории. Укажите нужные показатели, количество проб воды и желаемую дату при запросе коммерческого предложения. Лаборатория подтвердит срок для вашего заказа."],
  ["Анализ канча убакытка созулат?", "Мөөнөт тандалган пакетке жана лабораториянын жүктөмүнө жараша болот. Суроо бергенде мөөнөттү тактаңыз."],
  ["Шашылыш анализ мүмкүнбү?", "Шашылыш аткаруунун мүмкүнчүлүгү жана шарттары ар бир тапшырма үчүн макулдашылат."],
  ["Суунун анализи канча убакытка созулат?", "Мөөнөт тандалган көрсөткүчтөргө жана лабораториянын иш жүгүнө жараша болот. Коммерциялык сунуш сураганда кайсы көрсөткүчтөр керектигин, суу үлгүлөрүнүн санын жана жыйынтыкты качан алгыңыз келерин көрсөтүңүз. Лаборатория буйрутмаңыздын мөөнөтүн тактап берет."],
  ["How long does analysis take?", "Turnaround depends on the selected package and laboratory workload. Confirm it when requesting a quotation."],
  ["Can urgent analysis be arranged?", "Urgent turnaround and conditions are confirmed for each specific request."],
  ["How long does a water test take?", "Turnaround depends on the parameters requested and the laboratory’s workload. When requesting a quotation, give the parameters, the number of water samples and the date by which you need the results. The laboratory will confirm the turnaround for your order."]
]);

function updateDefaults(current, defaults) {
  if (!Array.isArray(current) || !Array.isArray(defaults)) return;
  for (const pair of current) {
    const [question, answer] = pair;
    if (formerAnswers.get(question) !== answer) continue;
    const revised = defaults.find(([title]) => title === question);
    if (revised) pair[1] = revised[1];
  }
}

function updateTurnaroundFaqs(content, seed) {
  for (const locale of ["ru", "kg", "en"]) {
    updateDefaults(content.faqs?.[locale], seed.faqs?.[locale]);
    updateDefaults(content.serviceContent?.environment?.[locale]?.faq, seed.serviceContent?.environment?.[locale]?.faq);
  }
}

module.exports = { updateTurnaroundFaqs };
