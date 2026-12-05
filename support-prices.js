"use strict";

const { randomUUID } = require("node:crypto");

const languages = ["ru", "kg", "en"];
const editable = ["category", "code", "status", "title", "detailLocalized", "amountLocalized"];
const onRequest = { ru: "По запросу", kg: "Суроо боюнча", en: "On request" };

function onlyKeys(value, fields) {
  return !!value && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).every(key => fields.includes(key));
}

function viewEntry(row, content) {
  const translated = (values, dictionary, source, lang) =>
    values?.[lang] ?? dictionary?.[source]?.[lang] ?? source ?? "";
  return {
    id: row.id, category: row.category || "", code: row.code || "",
    status: row.status === "draft" || row.enabled === false ? "draft" : "published",
    title: Object.fromEntries(languages.map(lang => [lang, typeof row.title === "string" ? row.title : row.title?.[lang] || ""])),
    detailLocalized: Object.fromEntries(languages.map(lang => [lang,
      translated(row.detailLocalized, content.priceTranslations?.details, row.detail, lang)])),
    amountLocalized: Object.fromEntries(languages.map(lang => [lang, row.amountLocalized?.[lang]
      ?? (row.amount === "По запросу" ? content.copy?.[lang]?.["price.ask"] || onRequest[lang]
        : translated(null, content.priceTranslations?.amounts, row.amount, lang))]))
  };
}

function priceView(state) {
  return {
    revision: state.revision,
    categories: state.content.categories,
    entries: state.content.priceEntries.map(row => viewEntry(row, state.content))
  };
}

function reviseEntry(existing, changes, content, fail) {
  if (!onlyKeys(changes, editable) || !Object.keys(changes).length) fail(400, "invalid_content");
  const row = existing ? { ...existing } : { id: "price-" + randomUUID(), status: "draft" };
  const previous = viewEntry(row, content);
  if (existing) row.status = previous.status;
  for (const key of ["code", "category"]) if (Object.hasOwn(changes, key)) {
    if (typeof changes[key] !== "string" || changes[key].length > 256) fail(400, "invalid_content");
    row[key] = changes[key].trim();
  }
  if ((!existing || changes.category !== undefined) && !Object.hasOwn(content.categories.ru, row.category)) fail(400, "invalid_content");
  for (const field of ["title", "detailLocalized", "amountLocalized"]) {
    if (!Object.hasOwn(changes, field)) continue;
    const value = changes[field];
    if (!onlyKeys(value, languages) || !languages.every(lang => Object.hasOwn(value, lang)
        && typeof value[lang] === "string" && value[lang].length <= 10000)) fail(400, "invalid_content");
    const localized = Object.fromEntries(languages.map(lang => [lang, value[lang].trim()]));
    if (existing && languages.every(lang => localized[lang] === previous[field][lang])) continue;
    row[field] = localized;
    if (field === "detailLocalized") row.detail = localized.en;
    if (field === "amountLocalized") row.amount = localized.en;
  }
  if (Object.hasOwn(changes, "status")) {
    if (!["draft", "published"].includes(changes.status)) fail(400, "invalid_content");
    row.status = changes.status;
    if (row.enabled === false && row.status === "published") row.enabled = true;
  }
  if (!existing && !languages.some(lang => row.title?.[lang])) {
    fail(400, "invalid_content", { message: "Введите название новой позиции прайса." });
  }
  return row;
}

async function handleSupportPrices(req, res, current, ctx) {
  const { auth, authenticatedUser, requireSupport, fail, json } = ctx;
  function authorize(actor) {
    requireSupport(actor);
    if (!ctx.canEditPrices(actor)) fail(403, "forbidden_role");
  }
  authorize(current.user);
  if (req.method === "GET") {
    const state = await ctx.content();
    authorize(authenticatedUser(await auth(), current.item.hash).user);
    json(res, 200, priceView(state));
    return true;
  }
  const creating = req.method === "POST";
  if (!creating && req.method !== "PUT") fail(405, "method_not_allowed");
  const input = await ctx.body(req);
  if (!onlyKeys(input, creating ? ["revision", "entry"] : ["revision", "entry", "id"])
      || !Number.isSafeInteger(input.revision) || (!creating && typeof input.id !== "string")) fail(400, "invalid_content");
  await ctx.content();
  const result = await ctx.mutate(async () => {
    const actor = authenticatedUser(await auth(), current.item.hash).user;
    authorize(actor);
    const previous = await ctx.read(ctx.files.content, null);
    if (!previous || previous.revision !== input.revision) fail(409, "revision_conflict", { revision: previous?.revision });
    const entries = [...previous.content.priceEntries];
    const index = creating ? entries.length : entries.findIndex(row => row.id === input.id);
    if (index < 0) fail(404, "not_found");
    const row = reviseEntry(entries[index], input.entry, previous.content, fail);
    entries[index] = row;
    const updated = { ...previous.content, priceEntries: entries };
    ctx.validateContent(updated);
    const next = { ...previous, content: updated, revision: previous.revision + 1, updatedAt: new Date().toISOString() };
    await ctx.backup(previous);
    await ctx.atomic(ctx.files.content, next);
    await ctx.audit(actor.username, creating ? "support_price_created" : "support_price_updated", { id: row.id, revision: next.revision });
    return { ...priceView(next), savedId: row.id };
  });
  json(res, creating ? 201 : 200, result);
  return true;
}

module.exports = { handleSupportPrices };
