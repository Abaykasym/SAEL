"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const Busboy = require("busboy");
const nodemailer = require("nodemailer");

const ROOT = __dirname;
require("dotenv").config({ path: path.join(ROOT, ".env") });
const PUBLIC_ROOT = fs.existsSync(path.join(ROOT, "public", "styles.css")) ? path.join(ROOT, "public") : ROOT;
const ADMIN_DIR = fs.existsSync(path.join(PUBLIC_ROOT,"admin","index.html")) ? "admin/" : "";
const SUPPORT_DIR = fs.existsSync(path.join(PUBLIC_ROOT, "support", "index.html")) ? "support/" : "";
const { createCms } = require("./cms-server");
const { QuoteError, quoteParameters, createQuoteStore, formatQuantity, quoteDownload } = require("./quote-requests");
const { setHandoffCookie } = require("./quote-discussions");
const cms = createCms({root:ROOT,publicRoot:PUBLIC_ROOT,seed:JSON.parse(fs.readFileSync(path.join(ROOT,"cms-seed.json"),"utf8"))});
const quoteStore = createQuoteStore(cms.dataDir);
const { createAssistant } = require("./assistant-server");
const { createInquiryJournal } = require("./inquiry-journal");
const { defaultAssistant } = require("./assistant-config");
const { sendSupportMail } = require("./support-mail");
const { failureCategory: mailFailureCategory } = require("./scripts/check-mail.cjs");
const { createAnswerer } = require("./assistant-ai");
const { createPublicPages } = require("./public-pages");
const templatesDir = path.join(ROOT,"templates");
const handlePublicPage = createPublicPages(fs.existsSync(templatesDir) ? templatesDir : PUBLIC_ROOT, cms.readSnapshot);
const digestScheduled = process.env.ASSISTANT_DIGEST_SCHEDULE
  ? process.env.ASSISTANT_DIGEST_SCHEDULE === "true"
  : process.env.NODE_ENV === "production";
const assistant = createAssistant({
  root: ROOT, quoteStore, getContent: cms.readSnapshot, authorizeAdmin: cms.authorizeAdmin,
  filterLivePresence: cms.filterLivePresence, answer: createAnswerer({root:ROOT}),
  aiConfigured: () => !!process.env.OPENAI_API_KEY, notify: notifyAssistantHandoff,
  digestScheduled, sendDigest: message => sendSupportMail(message, mailConfiguration)
});
const inquiryJournal = createInquiryJournal({ quoteStore, cms, assistant });
const PORT = Number(process.env.PORT || 8020);
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_REQUEST_SIZE = MAX_FILE_SIZE + 1024 * 1024;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT = 5;
const rateBuckets = new Map();
const PUBLIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/service.html", ["service.html", "text/html; charset=utf-8"]],
  ["/about.html", ["about.html", "text/html; charset=utf-8"]],
  ["/about.css", ["about.css", "text/css; charset=utf-8"]],
  ["/about-content.js", ["about-content.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/service-details.css", ["service-details.css", "text/css; charset=utf-8"]],
  ["/service-content.js", ["service-content.js", "text/javascript; charset=utf-8"]],
  ["/site-routes.js", ["site-routes.js", "text/javascript; charset=utf-8"]],
  ["/analytics.js", ["analytics.js", "text/javascript; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/quote-builder.js", ["quote-builder.js", "text/javascript; charset=utf-8"]],
  ["/price-translations.js", ["price-translations.js", "text/javascript; charset=utf-8"]],
  ["/cms-client.js", ["cms-client.js", "text/javascript; charset=utf-8"]],
  ["/cms-public.css", ["cms-public.css", "text/css; charset=utf-8"]],
  ["/assistant-client.js", ["assistant-client.js", "text/javascript; charset=utf-8"]],
  ["/assistant.css", ["assistant.css", "text/css; charset=utf-8"]],
  ["/page.html", ["page.html", "text/html; charset=utf-8"]],
  ["/admin", [ADMIN_DIR ? "admin/index.html" : "admin.html", "text/html; charset=utf-8"]],
  ["/admin/", [ADMIN_DIR ? "admin/index.html" : "admin.html", "text/html; charset=utf-8"]],
  ["/admin/admin.css", [ADMIN_DIR+"admin.css", "text/css; charset=utf-8"]],
  ["/admin/admin.js", [ADMIN_DIR+"admin.js", "text/javascript; charset=utf-8"]],
  ["/support", [SUPPORT_DIR ? "support/index.html" : "support.html", "text/html; charset=utf-8"]],
  ["/support/", [SUPPORT_DIR ? "support/index.html" : "support.html", "text/html; charset=utf-8"]],
  ["/support/support.css", [SUPPORT_DIR + "support.css", "text/css; charset=utf-8"]],
  ["/support/support.js", [SUPPORT_DIR + "support.js", "text/javascript; charset=utf-8"]],
  ["/support/support-permissions.js", [SUPPORT_DIR + "support-permissions.js", "text/javascript; charset=utf-8"]],
  ["/support/support-notifications.js", [SUPPORT_DIR + "support-notifications.js", "text/javascript; charset=utf-8"]],
  ["/assets/sael-logo-full.png", ["assets/sael-logo-full.png", "image/png"]],
  ["/assets/sael-logo-mark.png", ["assets/sael-logo-mark.png", "image/png"]],
  ["/assets/sael-logo-full.svg", ["assets/sael-logo-full.svg", "image/svg+xml"]],
  ["/assets/sael-logo-mark.svg", ["assets/sael-logo-mark.svg", "image/svg+xml"]],
  ["/assets/sael-professor.png", ["assets/sael-professor.png", "image/png"]],
  ["/assets/sael-professor-kg.webp", ["assets/sael-professor-kg.webp", "image/webp"]],
  ["/assets/sael-video-poster.jpg", ["assets/sael-video-poster.jpg", "image/jpeg"]],
  ["/assets/source-sael/photos/sample-preparation.jpg", ["assets/source-sael/photos/sample-preparation.jpg", "image/jpeg"]],
  ["/assets/source-sael/photos/precious-metals.jpg", ["assets/source-sael/photos/precious-metals.jpg", "image/jpeg"]],
  ["/assets/source-sael/photos/multi-element.jpg", ["assets/source-sael/photos/multi-element.jpg", "image/jpeg"]],
  ["/assets/source-sael/photos/zetium-minerals.webp", ["assets/source-sael/photos/zetium-minerals.webp", "image/webp"]],
  ["/assets/source-sael/photos/merck-millipore.webp", ["assets/source-sael/photos/merck-millipore.webp", "image/webp"]],
  ...[
    "agilent-7850", "skalar-san-plus", "bottle-roller",
    "gc-ms-perkinelmer", "outotec", "knelson", "agilent-icp-oes", "agilent-7800",
    "agilent-240aa", "leco-lab", "product-dionex-ics-1000", "product-hach", "balance",
    "perkinelmer-clarus", "outotec-labcell", "product-agilent-7800", "product-leco-sc144dr", "product-mettler-ms204ts"
  ].map(name => ["/assets/equipment/" + name + ".webp", ["assets/equipment/" + name + ".webp", "image/webp"]]),
  ["/assets/source-sael/photos/metallurgy.jpg", ["assets/source-sael/photos/metallurgy.jpg", "image/jpeg"]],
  ["/assets/source-sael/photos/environment.jpg", ["assets/source-sael/photos/environment.jpg", "image/jpeg"]],
  ["/assets/source-sael/photos/inspection.jpg", ["assets/source-sael/photos/inspection.jpg", "image/jpeg"]],
  ["/assets/source-sael/certificates/kca-iso-17025.png", ["assets/source-sael/certificates/kca-iso-17025.png", "image/png"]],
  ["/assets/source-sael/certificates/kca-iso-17020.png", ["assets/source-sael/certificates/kca-iso-17020.png", "image/png"]],
  ["/assets/source-sael/certificates/ukas-iso-17025.png", ["assets/source-sael/certificates/ukas-iso-17025.png", "image/png"]],
  ["/assets/source-sael/partners/kumtor.webp", ["assets/source-sael/partners/kumtor.webp", "image/webp"]],
  ["/assets/source-sael/partners/chaarat.png", ["assets/source-sael/partners/chaarat.png", "image/png"]],
  ["/assets/source-sael/partners/kazzinc.png", ["assets/source-sael/partners/kazzinc.png", "image/png"]],
  ["/assets/source-sael/partners/almalyk.jpg", ["assets/source-sael/partners/almalyk.jpg", "image/jpeg"]],
  ["/assets/source-sael/partners/kaz-minerals.png", ["assets/source-sael/partners/kaz-minerals.png", "image/png"]],
  ["/assets/source-sael/partners/polyus.png", ["assets/source-sael/partners/polyus.png", "image/png"]],
  ["/assets/source-sael/partners/rg-gold.png", ["assets/source-sael/partners/rg-gold.png", "image/png"]],
  ["/assets/source-sael/partners/alatau.png", ["assets/source-sael/partners/alatau.png", "image/png"]]
]);
const FILE_TYPES = {
  pdf: { mime: ["application/pdf"], signature: buffer => buffer.subarray(0, 5).toString("ascii") === "%PDF-" },
  xls: { mime: ["application/vnd.ms-excel", "application/x-ole-storage"], signature: isOleFile },
  doc: { mime: ["application/msword", "application/x-ole-storage"], signature: isOleFile },
  xlsx: { mime: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/zip", "application/x-zip-compressed"], signature: buffer => { const entries = zipEntries(buffer); return !!entries && entries.includes("[Content_Types].xml") && entries.includes("xl/workbook.xml"); } },
  docx: { mime: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/zip", "application/x-zip-compressed"], signature: buffer => { const entries = zipEntries(buffer); return !!entries && entries.includes("[Content_Types].xml") && entries.includes("word/document.xml"); } },
  zip: { mime: ["application/zip", "application/x-zip-compressed", "application/octet-stream"], signature: isZipFile }
};

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function isOleFile(buffer) {
  return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
}

function isZipFile(buffer) {
  return zipEntries(buffer) !== null;
}
function zipEntries(buffer) {
  if (buffer.length < 22) return null;
  for (let end = buffer.length - 22; end >= Math.max(0,buffer.length - 65557); end--) {
    if (buffer.readUInt32LE(end) !== 0x06054b50 || end + 22 + buffer.readUInt16LE(end + 20) !== buffer.length) continue;
    if (buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) return null;
    const count = buffer.readUInt16LE(end + 10);
    if (count !== buffer.readUInt16LE(end + 8) || count > 10000) return null;
    const size = buffer.readUInt32LE(end + 12);
    let cursor = buffer.readUInt32LE(end + 16);
    const finish = cursor + size;
    if (finish > end) return null;
    const entries = [];
    for (let i = 0; i < count; i++) {
      if (cursor + 46 > finish || buffer.readUInt32LE(cursor) !== 0x02014b50) return null;
      const length = buffer.readUInt16LE(cursor + 28);
      const next = cursor + 46 + length + buffer.readUInt16LE(cursor + 30) + buffer.readUInt16LE(cursor + 32);
      const local = buffer.readUInt32LE(cursor + 42);
      if (next > finish || local + 30 > end || buffer.readUInt32LE(local) !== 0x04034b50) return null;
      if (buffer.readUInt16LE(cursor + 8) & 1) return null;
      entries.push(buffer.subarray(cursor + 46,cursor + 46 + length).toString("utf8"));
      cursor = next;
    }
    return cursor === finish ? entries : null;
  }
  return null;
}

function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; frame-src https://www.youtube-nocookie.com; form-action 'self'; base-uri 'self'; frame-ancestors 'none'; object-src 'none'");
}

function sendJson(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Length", payload.length);
  res.end(payload);
}

function checkRateLimit(req) {
  const now = Date.now();
  for (const [ip, bucket] of rateBuckets) {
    if (now - bucket.startedAt > RATE_WINDOW_MS) rateBuckets.delete(ip);
  }
  const remote = String(req.socket.remoteAddress || "").replace(/^::ffff:/,"");
  const trusted = String(process.env.TRUST_PROXY_IPS || "").split(",").map(value => value.trim());
  const forwarded = String(req.headers["x-real-ip"] || "").trim();
  const ip = trusted.includes(remote) && net.isIP(forwarded) ? forwarded : remote || "unknown";
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.startedAt > RATE_WINDOW_MS) {
    if (rateBuckets.size >= 10000) throw new HttpError(503,"rate_limiter_busy");
    rateBuckets.set(ip, { startedAt: now, count: 1 });
    return;
  }
  bucket.count += 1;
  if (bucket.count > RATE_LIMIT) throw new HttpError(429, "rate_limited");
}

function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    let parser;
    let settled = false;
    let bytes = 0;
    let chunks = [];
    const fields = Object.create(null);
    let upload = null;
    let fileCount = 0;
    let parseError = null;
    const fail = error => { if (!parseError) parseError = error; };
    const onAbort = () => finish(new HttpError(400, "request_aborted"));
    const onRequestError = () => finish(new HttpError(400, "request_error"));
    const onData = chunk => {
      bytes += chunk.length;
      if (bytes > MAX_REQUEST_SIZE) finish(new HttpError(413, "request_too_large"));
    };
    function finish(error, value) {
      if (settled) return;
      settled = true;
      req.off("aborted", onAbort);
      // Keep the error listener until the request is collected, including errors after abort.
      req.off("data", onData);
      if (error) {
        chunks.length = 0;
        if (parser) { req.unpipe(parser); parser.destroy(); }
        req.resume();
        reject(error);
      } else resolve(value);
    }
    const declared = Number(req.headers["content-length"] || 0);
    if (!Number.isFinite(declared) || declared < 0 || declared > MAX_REQUEST_SIZE) {
      finish(new HttpError(413, "request_too_large"));
      return;
    }
    try {
      parser = Busboy({headers:req.headers, defParamCharset:"utf8", limits:{fileSize:MAX_FILE_SIZE, files:1, fields:18, fieldSize:40 * 1024, parts:20, headerPairs:100}});
    } catch { finish(new HttpError(400, "invalid_multipart")); return; }
    const allowedFields = new Set(["company","person","email","phone","country","sample_count","sample_type","research","method","deadline","comment","consent","website","quote_items","urgency","request_key","language"]);
    parser.on("field", (name,value,info) => {
      if (!allowedFields.has(name) || Object.hasOwn(fields,name) || info.valueTruncated) { fail(new HttpError(400,"invalid_form_fields")); return; }
      fields[name] = value;
    });
    parser.on("file", (name,stream,info) => {
      fileCount++;
      if (fileCount > 1 || name !== "technical_assignment") { fail(new HttpError(400,"unexpected_file")); stream.resume(); return; }
      if (!info.filename) { stream.resume(); return; }
      chunks = [];
      let fileBytes = 0;
      stream.on("data",chunk => { fileBytes += chunk.length; if (!settled && fileBytes <= MAX_FILE_SIZE) chunks.push(chunk); });
      stream.on("limit",() => fail(new HttpError(413,"file_too_large")));
      stream.on("error",() => finish(new HttpError(400,"invalid_file_stream")));
      stream.on("end",() => {
        if (settled) return;
        if (stream.truncated) { fail(new HttpError(413,"file_too_large")); return; }
        upload = {filename:info.filename,mime:info.mimeType,size:fileBytes,content:Buffer.concat(chunks)};
        chunks = [];
      });
    });
    parser.on("filesLimit",() => fail(new HttpError(400,"too_many_files")));
    parser.on("fieldsLimit",() => fail(new HttpError(400,"too_many_fields")));
    parser.on("partsLimit",() => fail(new HttpError(400,"too_many_parts")));
    parser.on("error",() => finish(new HttpError(400,"invalid_multipart")));
    parser.on("close",() => finish(parseError,{fields,upload}));
    req.on("aborted",onAbort);
    req.on("error",onRequestError);
    req.on("data",onData);
    req.pipe(parser);
  });
}

const FIELD_LIMITS = {
  company: 200, person: 160, email: 254, phone: 80, country: 100, sample_count: 20,
  sample_type: 500, research: 5000, method: 500, deadline: 200, comment: 3000
};

function validateRequest(fields, upload, content) {
  const normalized = Object.create(null);
  for (const [name, limit] of Object.entries(FIELD_LIMITS)) {
    const value = String(fields[name] || "").trim();
    if (value.length > limit) throw new HttpError(400, "field_too_long");
    normalized[name] = value;
  }
  Object.assign(normalized, quoteParameters(fields, content));
  if (!normalized.company || !normalized.person || !normalized.email || !normalized.phone ||
      (!normalized.quote_items.length && !normalized.research && !upload)) {
    throw new HttpError(400, "required_fields_missing");
  }
  if (!/^[^\s@,;:<>()"\\]+@[^\s@,;:<>()"\\]+\.[^\s@,;:<>()"\\]{2,}$/.test(normalized.email)) throw new HttpError(400, "invalid_email");
  if (fields.consent !== "yes") throw new HttpError(400, "consent_required");

  if (upload) {
    const extension = path.extname(upload.filename).slice(1).toLowerCase();
    const policy = FILE_TYPES[extension];
    const mime = String(upload.mime || "").toLowerCase();
    if (!policy || (mime !== "application/octet-stream" && !policy.mime.includes(mime))) throw new HttpError(415, "unsupported_file_type");
    if (!upload.size) throw new HttpError(400,"empty_file");
    if (upload.size > MAX_FILE_SIZE) throw new HttpError(413, "file_too_large");
    if (!policy.signature(upload.content)) throw new HttpError(415, "invalid_file_content");
    const name = path.basename(upload.filename.replace(/\\/g, "/"));
    const safeStem = path.parse(name).name.normalize("NFC").replace(/[^\p{L}\p{N}\p{M}№._ -]/gu, "_");
    const stem = Array.from(safeStem).slice(0, 100).join("");
    upload.filename = (stem || "technical-assignment") + "." + extension;
    upload.extension = extension;
  }
  return normalized;
}

function mailConfiguration(recipient = process.env.SAEL_QUOTE_TO) {
  const port = Number(process.env.SMTP_PORT || 587);
  const config = {
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: process.env.SMTP_USER && process.env.SMTP_PASS ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    from: process.env.SAEL_FROM,
    to: recipient
  };
  if (!config.host || !config.from || !config.to?.length || !config.auth) throw new HttpError(503, "mail_not_configured");
  return config;
}

function requestText(reference,fields) {
  return [
    "Новая заявка на коммерческое предложение с сайта SAEL · " + reference,
    "",
    `Компания: ${fields.company}`,
    `Контактное лицо: ${fields.person}`,
    `Email: ${fields.email}`,
    `Телефон: ${fields.phone}`,
    `Страна: ${fields.country || "—"}`,
    `Количество образцов: ${fields.sample_count || "—"}`,
    `Тип образцов: ${fields.sample_type || "—"}`,
    "Выбранные услуги:",
    ...fields.quote_items.map(item => `• ${item.title}${item.code ? " [" + item.code + "]" : ""} — ${formatQuantity(item.quantity, item.unit)}`),
    `Дополнительные исследования: ${fields.research || "—"}`,
    `Предполагаемый метод: ${fields.method || "—"}`,
    `Срочность: ${fields.urgency === "urgent" ? "срочно, требуется согласование" : "обычный порядок"}`,
    `Желаемый срок: ${fields.deadline || "—"}`,
    `Комментарий: ${fields.comment || "—"}`
  ].join("\n");
}

async function deliverRequest(reference, fields, upload, recipients) {
  const mail = mailConfiguration(recipients);
  const transporter = nodemailer.createTransport({
    host: mail.host,
    port: mail.port,
    secure: mail.secure,
    requireTLS: !mail.secure,
    auth: mail.auth,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
  const safeCompany = fields.company.replace(/[\r\n]+/g, " ").slice(0, 100);
  const attachments = upload ? [{ filename: upload.filename, content: upload.content, contentType: upload.mime }] : [];
  let result, staffError;
  try {
    result = await transporter.sendMail({
      from: mail.from,
      to: mail.to,
      replyTo: { name: fields.person.replace(/[\r\n]+/g, " "), address: fields.email },
      subject: `Заявка на КП · ${reference} — ${safeCompany}`,
      text: requestText(reference,fields),
      attachments
    });
  } catch (error) { staffError = error; }

  try {
    const confirmation = {
      ru: ["SAEL получил ваш запрос на КП", "Мы получили вашу заявку. Специалист SAEL рассмотрит выбранные исследования и свяжется с вами.", "Номер заявки"],
      kg: ["SAEL коммерциялык сунуш боюнча өтүнмөңүздү алды", "Өтүнмөңүздү алдык. SAEL адиси суралган изилдөөлөрдү карап чыгып, сиз менен байланышат.", "Өтүнмөнүн номери"],
      en: ["SAEL received your quote request", "We have received your request. An SAEL specialist will review the requested work and contact you.", "Request reference"]
    }[fields.language];
    await transporter.sendMail({
      from: mail.from,
      to: { address: fields.email },
      subject: confirmation[0] + " · " + reference,
      text: confirmation[1] + "\n\n" + confirmation[2] + ": " + reference
    });
  } catch {
    console.error("customer_confirmation_failed");
  }
  if (staffError) throw staffError;
  return result?.rejected || [];
}

async function notifyAssistantHandoff({conversation,contact,content}) {
  const recipient = content.assistant?.handoffEmail ?? defaultAssistant().handoffEmail;
  if (typeof recipient !== "string" || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(recipient)) return {sent:false};
  const origin=process.env.PUBLIC_ORIGIN||process.env.CMS_PUBLIC_ORIGIN||"";
  const transcript=(conversation.messages||[]).slice(-30).map(message=>`${message.actor||message.role}: ${message.text}`).join("\n\n");
  try {
    const subject = conversation.status === "callback" ? "Сообщение в службу поддержки SAEL" : "Запрос на чат со специалистом SAEL";
    const sent = await sendSupportMail({
      to: recipient,
      ...(contact.email ? {replyTo: {name: contact.name, address: contact.email}} : {}),
      subject: subject + " — " + contact.name.slice(0,80),
      text: ["Посетитель попросил связаться с сотрудником SAEL и согласился передать контакты и диалог.",
        `Имя: ${contact.name}`, `Email: ${contact.email || "—"}`, `Телефон: ${contact.phone || "—"}`,
        `Статус: ${conversation.status}`, origin ? `Кабинет службы поддержки: ${origin}/support` : "Кабинет службы поддержки сайта: /support",
        "", transcript].join("\n")
    }, mailConfiguration);
    return {sent};
  } catch (error) {
    const transport = process.env.SMTP_HOST ? "SMTP" : "SENDMAIL";
    console.error("assistant_handoff_notification_failed", transport, mailFailureCategory(error));
    return {sent:false};
  }
}

async function handleQuoteRequest(req, res) {
  try {
    checkRateLimit(req);
    const contentType = String(req.headers["content-type"] || "");
    if (!contentType.toLowerCase().startsWith("multipart/form-data;")) throw new HttpError(415, "multipart_required");
    const { fields, upload } = await parseMultipart(req);
    if (String(fields.website || "").trim()) {
      sendJson(res, 200, { ok: true });
      return;
    }
    const content = fields.quote_items ? (await cms.getContent()).content : null;
    const normalized = validateRequest(fields, upload, content);
    const { reference, created } = await quoteStore.accept(normalized, upload, fields.request_key);
    const canDiscuss = !!(fields.request_key && (content?.assistant?.specialistEnabled ?? content?.assistant?.enabled));
    if (canDiscuss) setHandoffCookie(req, res);
    sendJson(res, 200, { ok: true, reference, canDiscuss });
    if (created) {
      let delivery = "sent";
      let recipients = [], rejected = [];
      try {
        const config = await quoteStore.routing(process.env.SAEL_QUOTE_TO);
        recipients = config.recipients.filter(row => row.enabled).map(row => row.email);
        rejected = await deliverRequest(reference, normalized, upload, recipients);
        if (rejected.length) delivery = "partial";
      }
      catch { delivery = "failed"; console.error("quote_notification_failed", reference); }
      await quoteStore.markDelivery(reference, delivery, recipients, rejected).catch(() => console.error("quote_notification_status_failed", reference));
    }
  } catch (error) {
    if (error instanceof HttpError || error instanceof QuoteError) {
      if (error.status >= 500) console.error(error.code);
      sendJson(res, error.status, { ok: false, error: error.code });
      return;
    }
    console.error("quote_request_storage_failed");
    sendJson(res, 503, { ok: false, error: "quote_storage_unavailable" });
  }
}

async function handleAdminQuoteRequest(req, res, pathname) {
  try {
    const user = await cms.authorizeAdmin(req, req.method !== "GET");
    if (user.role !== "admin") throw new QuoteError(403, "forbidden_role");
    const actor = {id: user.id, name: user.fullName || user.username};
    if (pathname === "/api/admin/inquiries") {
      if (req.method !== "GET") throw new QuoteError(405, "method_not_allowed");
      sendJson(res, 200, await inquiryJournal.list(new URL(req.url, "http://localhost").searchParams));
      return;
    }
    if (pathname.startsWith("/api/admin/inquiries/")) {
      let id;
      try { id = decodeURIComponent(pathname.slice("/api/admin/inquiries/".length)); }
      catch { throw new QuoteError(404, "inquiry_not_found"); }
      if (req.method === "GET") sendJson(res, 200, await inquiryJournal.detail(id));
      else if (req.method === "PATCH") sendJson(res, 200, await inquiryJournal.update(id, await cms.readJsonBody(req), actor));
      else throw new QuoteError(405,"method_not_allowed");
      return;
    }
    if (pathname === "/api/admin/quote-requests/routing") {
      if (req.method === "GET") sendJson(res, 200, await quoteStore.routing(process.env.SAEL_QUOTE_TO));
      else if (req.method === "POST") sendJson(res, 200, await quoteStore.saveRouting(await cms.readJsonBody(req), user.username));
      else throw new QuoteError(405, "method_not_allowed");
      return;
    }
    const workflow = pathname.match(/^\/api\/admin\/quote-requests\/([^/]+)\/workflow$/);
    if (workflow) {
      if (req.method !== "POST") throw new QuoteError(405, "method_not_allowed");
      sendJson(res, 200, await inquiryJournal.saveQuoteWorkflow(workflow[1], await cms.readJsonBody(req), actor));
      return;
    }
    if (req.method !== "GET") throw new QuoteError(405, "method_not_allowed");
    if (pathname === "/api/admin/quote-requests") {
      const page = Number(new URL(req.url, "http://localhost").searchParams.get("page") ?? 1);
      if (!Number.isSafeInteger(page) || page < 1) throw new QuoteError(400, "invalid_page");
      sendJson(res, 200, await inquiryJournal.withQuoteListStages(await quoteStore.list(page)));
      return;
    }
    const match = pathname.match(/^\/api\/admin\/quote-requests\/([^/]+)(\/attachment)?$/);
    if (!match) throw new QuoteError(404, "quote_not_found");
    if (match[2]) {
      quoteDownload(res, await quoteStore.download(match[1]));
    } else {
      sendJson(res, 200, { request: await inquiryJournal.withQuoteStage(await quoteStore.detail(match[1])) });
    }
  } catch (error) {
    if (error.status && error.code) sendJson(res, error.status, { error: error.code });
    else { console.error("quote_inbox_operation_failed"); sendJson(res, 503, { error: "quote_storage_unavailable" }); }
  }
}

function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "method_not_allowed" });
    return;
  }
  const entry = PUBLIC_FILES.get(pathname);
  if (!entry) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not found");
    return;
  }
  const [filename, type] = entry;
  const filePath = path.join(PUBLIC_ROOT, filename);
  fs.readFile(filePath, async (error, content) => {
    if (error) {
      res.statusCode = 500;
      res.end("Server error");
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", pathname.startsWith("/admin") || pathname.startsWith("/support") ? "no-store" : /\.(html|js|css)$/.test(filename) ? "no-cache" : "public, max-age=300");
    res.setHeader("Content-Length", content.length);
    if (req.method === "HEAD") res.end();
    else res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  let pathname;
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
  } catch {
    sendJson(res, 400, { error: "invalid_url" });
    return;
  }
  if (/^\/(?:api\/)?(?:admin|support)(?:\/|$)/.test(pathname)) {
    res.setHeader("X-Robots-Tag","noindex, nofollow, noarchive");
    res.setHeader("Cache-Control","no-store");
  }
  if (pathname === "/api/admin/quote-requests" || pathname.startsWith("/api/admin/quote-requests/")
      || pathname === "/api/admin/inquiries" || pathname.startsWith("/api/admin/inquiries/")) {
    await handleAdminQuoteRequest(req, res, pathname);
    return;
  }
  try { if (await assistant.handle(req,res,pathname)) return; if (await cms.handle(req,res,pathname)) return; }
  catch { console.error("cms_route_failed"); if (!res.headersSent) sendJson(res,503,{ok:false,error:"cms_unavailable"}); else res.end(); return; }
  if (pathname === "/api/quote-request") {
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "method_not_allowed" });
      return;
    }
    void handleQuoteRequest(req, res);
    return;
  }
  try {
    if (await handlePublicPage(req,res,new URL(req.url,"http://localhost"))) return;
    serveStatic(req, res, pathname);
  } catch (error) {
    console.error("public_route_failed", error.code || error.name);
    if (!res.headersSent) sendJson(res,503,{error:"temporarily_unavailable"}); else res.end();
  }
});

server.headersTimeout = 15000;
server.requestTimeout = 30000;
async function dispatchArchives() {
  try {
    return await assistant.runDailyDigest();
  } catch (error) {
    console.error("assistant_digest_unavailable", error.code || error.name);
    return false;
  }
}

if (process.argv.includes("--daily-digest")) {
  dispatchArchives().then(ok => {
    assistant.close();
    process.exitCode = ok ? 0 : 1;
    console.log(ok ? "SAEL digest check completed" : "SAEL digest delivery incomplete");
  });
} else {
  server.listen(PORT, process.env.SAEL_BIND_HOST || undefined, () => console.log(`SAEL site listening on http://localhost:${server.address().port}`));
  if (digestScheduled) {
    void dispatchArchives();
    const timer = setInterval(dispatchArchives, 60000);
    timer.unref();
    server.on("close", () => clearInterval(timer));
  }
}
