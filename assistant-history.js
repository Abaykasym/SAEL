"use strict";

const { promisify } = require("node:util");

const day = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bishkek", year: "numeric", month: "2-digit", day: "2-digit"
});
const clock = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Bishkek", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
});
const authors = { assistant: "Помощник SAEL", user: "Клиент", staff: "Специалист", system: "Система" };
const pageSize = 25;

function bishkekDate(time) {
  return day.format(time);
}

function messageDay(message) {
  const time = Date.parse(message.createdAt);
  return Number.isFinite(time) ? bishkekDate(time) : "";
}

function historyPage(conversations, query, retentionDays, fail) {
  const date = query.get("date") || "";
  const value = (query.get("q") || "").trim().toLowerCase();
  const page = Number(query.get("page") || 1);
  if (!Number.isSafeInteger(page) || page < 1 || value.length > 200 ||
      (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date))) fail(400, "invalid_request");

  const rows = [];
  for (const chat of conversations) {
    const first = chat.messages.find(message => message.actor === "user");
    if (!first || !chat.messages.some(message => message.actor === "assistant")) continue;
    if ((value || date) && !chat.messages.some(message =>
      (!date || messageDay(message) === date) && (!value || message.text.toLowerCase().includes(value)))) continue;
    rows.push({
      id: chat.id, locale: chat.locale, status: chat.status, firstQuestion: first.text.slice(0, 240),
      createdAt: chat.createdAt, updatedAt: chat.messages.at(-1).createdAt, messageCount: chat.messages.length,
      requestedAt: chat.requestedAt || chat.handoffConsentAt || null, needsHuman: !!chat.needsHuman
    });
  }
  rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const start = (page - 1) * pageSize;
  return { conversations: rows.slice(start, start + pageSize), total: rows.length, page, pageSize, retentionDays };
}

async function dailyArchive(conversations, date) {
  const lines = ["SAEL · Переписка за " + date + " · Время Бишкека", ""];
  let conversationCount = 0, messageCount = 0;
  for (const chat of conversations) {
    // An automatic greeting alone is not a customer conversation.
    const firstUser = chat.messages.findIndex(message => message.actor === "user");
    if (firstUser < 0) continue;
    const messages = chat.messages.slice(firstUser).filter(message => messageDay(message) === date);
    if (!messages.length) continue;
    conversationCount++;
    lines.push("Диалог " + conversationCount + " · " + chat.id + " · " + chat.locale.toUpperCase());
    for (const message of messages) {
      const author = message.actor === "staff" && message.staffName
        ? "Специалист " + message.staffName : authors[message.actor] || "Сообщение";
      const stamp = clock.format(Date.parse(message.createdAt));
      lines.push("[" + stamp + "] " + author, "  " + message.text.replace(/\r?\n/g, "\r\n  "));
      if (message.proposal?.reference) lines.push("  КП · " + message.proposal.reference);
      messageCount++;
    }
    lines.push("");
  }
  lines.splice(1, 0, "Диалогов за сутки — " + conversationCount + ". Сообщений — " + messageCount + ".");
  const basename = "SAEL-dialogues-" + date;
  const bytes = Buffer.from("\uFEFF" + lines.join("\r\n"), "utf8");
  // Compress outside the chat write lock. No private attachment is written under public/.
  const zip = promisify(require("fflate").zip);
  const content = Buffer.from(await zip({ [basename + ".txt"]: bytes }, { level: 6 }));
  return {
    conversationCount,
    subject: "SAEL · Архив диалогов за " + date,
    text: [
      "Переписка с помощником и специалистами SAEL за " + date + " по времени Бишкека.",
      "Диалогов — " + conversationCount + ". Сообщений — " + messageCount + ".",
      "В приложении ZIP с текстом переписки. Для внутреннего использования."
    ].join("\n"),
    attachments: [{ filename: basename + ".zip", content, contentType: "application/zip" }]
  };
}

module.exports = { historyPage, dailyArchive, bishkekDate };
