"use strict";

const crypto = require("node:crypto");
const { quoteDownload } = require("./quote-requests");

const maxPdfBytes = 10 * 1024 * 1024;
const handoffCookie = "sael_quote_link_v1";
const quoteFileRoute = /^\/api\/(support\/)?assistant\/conversations\/([a-f0-9-]{36})\/quotes\/(SAEL-(?:[A-F0-9]{24}|\d{8}-\d{5}))(?:\/(attachment|proposal)(?:\/([a-f0-9-]{36}))?)?$/;
const sentText = {
  ru: "Специалист отправил подписанное коммерческое предложение по заявке ",
  kg: "Адис өтүнмө боюнча кол коюлган коммерциялык сунушту жөнөттү — ",
  en: "The specialist sent the signed quotation for request "
};

// Issued with the accepted form, before the visitor chooses to open a chat.
// A lost first chat response can be retried only by the same submitting browser.
function setHandoffCookie(req, res) {
  const secure = req.socket.encrypted || process.env.NODE_ENV === "production" ||
    /^https:\/\//i.test(process.env.PUBLIC_ORIGIN || process.env.CMS_PUBLIC_ORIGIN || req.headers.origin || "");
  const seed = crypto.randomBytes(32).toString("base64url");
  res.setHeader("Set-Cookie", handoffCookie + "=" + seed + "; Path=/api/assistant/quote-discussion; HttpOnly; SameSite=Strict; Max-Age=600" + (secure ? "; Secure" : ""));
}

function handoffBrowserToken(req, reference, receipt) {
  const cookies = String(req.headers.cookie || "").split(";").map(v => v.trim()).filter(v => v.startsWith(handoffCookie + "="));
  if (cookies.length !== 1) return null;
  const seed = cookies[0].slice(handoffCookie.length + 1);
  if (!/^[\w-]{43}$/.test(seed)) return null;
  return crypto.createHmac("sha256", seed).update(reference + ":" + receipt.toLowerCase()).digest("base64url");
}

async function readPdf(req, fail) {
  if (String(req.headers["content-type"] || "").split(";")[0].toLowerCase() !== "application/pdf") fail(415, "proposal_pdf_required");
  if (Number(req.headers["content-length"]) > maxPdfBytes) fail(413, "proposal_too_large");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxPdfBytes) fail(413, "proposal_too_large");
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (!/^%PDF-[12]\.\d/.test(buffer.subarray(0, 8).toString("ascii")) ||
      !/%%EOF\s*$/.test(buffer.subarray(-1024).toString("latin1"))) fail(400, "proposal_pdf_required");
  return buffer;
}

async function handleQuoteFile(req, res, match, ctx) {
  const [, support, id, reference, action, version] = match;
  const { store, withStore, fail, json, view, available } = ctx;
  const write = req.method === "POST";
  if (req.method !== "GET" && !write) fail(405, "method_not_allowed");
  if ((!support && (write || action !== "proposal" || !version)) ||
      (write && (action !== "proposal" || version)) || (version && action !== "proposal")) fail(404, "not_found");
  const authorize = async state => {
    const user = support ? await ctx.operator(req, write, true) : null;
    const chat = support ? ctx.findForOperator(state, id, user) : ctx.visitor(state, id, req);
    if (!chat.quotes?.includes(reference)) fail(404, "not_found");
    if (write && (chat.status !== "active" || chat.assignedTo !== user.id)) fail(409, "claim_required");
    if (version && !chat.messages.some(m => m.proposal?.version === version && m.proposal.reference === reference)) fail(404, "not_found");
    return { chat, user };
  };
  await withStore(authorize, false);
  if (!write) {
    if (!action) {
      const { reference, receivedAt, fields, attachment } = await store.detail(match[3]);
      json(res, 200, { request: { reference, receivedAt, fields, attachment } });
    } else if (action === "attachment") quoteDownload(res, await store.download(reference));
    else if (version) quoteDownload(res, await store.readProposal(reference, version));
    else fail(404, "not_found");
    return;
  }
  const pdf = await readPdf(req, fail);
  const digest = crypto.createHash("sha256").update(pdf).digest("hex");
  let storedVersion = null;
  let updated;
  try {
    updated = await withStore(async state => {
      const { chat, user } = await authorize(state);
      if (!(await ctx.availability(ctx.config, user.id)).online) fail(409, "staff_unavailable");
      if (chat.messages.some(m => m.proposal?.reference === reference && m.proposalDigest === digest)) return chat;
      const version = crypto.randomUUID();
      ctx.append(chat, "staff", sentText[chat.locale] + reference + ".", {
        staffId: user.id, staffName: ctx.staffDisplayName(user), proposal: { reference, version }, proposalDigest: digest
      });
      await store.saveProposal(reference, version, pdf);
      storedVersion = version;
      return chat;
    });
  } catch (error) {
    if (storedVersion) await store.discardProposal(reference, storedVersion).catch(() => {});
    throw error;
  }
  json(res, 200, { conversation: view(updated, available, true) });
}

module.exports = { quoteFileRoute, handleQuoteFile, setHandoffCookie, handoffBrowserToken };
