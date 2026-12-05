"use strict";

const fs = require("node:fs/promises");
const { constants } = require("node:fs");
const path = require("node:path");

function failureCategory(error) {
  const sendmailExit = /^(?:Sendmail exited with code |Sendmail command not found, process exited with code )(\d{1,3})$/.exec(error?.message || "");
  if (sendmailExit && Number(sendmailExit[1]) <= 255) return "SENDMAIL_EXIT_" + Number(sendmailExit[1]);
  const categories = {
    EAUTH: "AUTH", ETIMEDOUT: "TIMEOUT", EDNS: "DNS", ENOTFOUND: "DNS",
    EAI_AGAIN: "DNS", ECONNECTION: "CONNECTION", ECONNREFUSED: "CONNECTION",
    ECONNRESET: "CONNECTION", ENETUNREACH: "CONNECTION", EHOSTUNREACH: "CONNECTION",
    ETLS: "TLS", CERT_HAS_EXPIRED: "TLS", ERR_TLS_CERT_ALTNAME_INVALID: "TLS",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "TLS", ESOCKET: "SOCKET",
    ENOENT: "MISSING_EXECUTABLE", EACCES: "PERMISSION_DENIED", EPERM: "PERMISSION_DENIED",
    EPIPE: "BROKEN_PIPE", ESENDMAIL: "SENDMAIL", EMESSAGE: "INVALID_MESSAGE", EENVELOPE: "INVALID_ENVELOPE"
  };
  if (Object.hasOwn(categories, error?.code)) return categories[error.code];
  if (Number.isInteger(error?.responseCode) && error.responseCode >= 400 && error.responseCode <= 599) {
    return "SMTP_" + error.responseCode;
  }
  return "OTHER";
}

function loadDependency(name, method) {
  let module;
  try {
    module = require(name);
  } catch (error) {
    const missing = error.code === "MODULE_NOT_FOUND" && error.message.startsWith("Cannot find module '" + name + "'");
    console.log(name.toUpperCase() + ": " + (missing ? "MISSING" : "LOAD_FAILED"));
    return null;
  }
  const compatible = typeof module?.[method] === "function";
  console.log(name.toUpperCase() + ": " + (compatible ? "OK" : "INCOMPATIBLE"));
  return compatible ? module : null;
}

async function checkLocalSendmail(nodemailer) {
  const executablePath = "/usr/sbin/sendmail";
  let state = "OK";
  try {
    if (!(await fs.stat(executablePath)).isFile()) state = "NOT_A_FILE";
    else await fs.access(executablePath, constants.X_OK);
  } catch (error) {
    state = failureCategory(error);
  }
  console.log("LOCAL_SENDMAIL_EXECUTABLE: " + (state === "OK" ? "YES" : "NO"));
  console.log("LOCAL_SENDMAIL_PATH: " + state);
  if (!nodemailer) return;
  // Creating the transport loads the adapter. Only sendMail() would start the MTA.
  try {
    const mailer = nodemailer.createTransport({ sendmail: true, path: executablePath });
    const available = mailer.transporter?.name === "Sendmail" && typeof mailer.sendMail === "function";
    mailer.close();
    console.log("NODEMAILER_SENDMAIL: " + (available ? "OK" : "INCOMPATIBLE"));
  } catch {
    console.log("NODEMAILER_SENDMAIL: UNAVAILABLE");
  }
}

async function run() {
  const dotenv = loadDependency("dotenv", "parse");
  const nodemailer = loadDependency("nodemailer", "createTransport");
  if (!dotenv) {
    await checkLocalSendmail(nodemailer);
    return 1;
  }
  let fileSettings = {};
  try {
    fileSettings = dotenv.parse(await fs.readFile(path.join(__dirname, "..", ".env")));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const env = { ...fileSettings, ...process.env };
  const required = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SAEL_FROM"];
  for (const key of required) console.log(key + ": " + (env[key] ? "SET" : "MISSING"));

  const port = Number(env.SMTP_PORT || 587);
  const validPort = Number.isInteger(port) && port >= 1 && port <= 65535;
  const secure = env.SMTP_SECURE === "true" || port === 465;
  const validMode = ["", "true", "false"].includes(env.SMTP_SECURE || "") && !(port === 587 && secure);
  console.log("SMTP_PORT: " + (validPort ? "VALID" : "INVALID"));
  console.log("TLS_MODE: " + (validMode ? (secure ? "IMPLICIT_TLS" : "STARTTLS") : "INVALID"));

  if (required.some(key => !env[key]) || !validPort || !validMode) {
    console.log("SMTP_VERIFY: BLOCKED_CONFIGURATION");
    await checkLocalSendmail(nodemailer);
    return 1;
  }
  if (!nodemailer) return 1;

  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure, requireTLS: !secure,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    logger: false, debug: false
  });
  try {
    await transport.verify();
    console.log("SMTP_VERIFY: OK");
    return 0;
  } catch (error) {
    console.log("SMTP_VERIFY: FAILED_" + failureCategory(error));
    return 1;
  } finally {
    transport.close();
  }
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; }, () => {
    console.log("SMTP_VERIFY: DIAGNOSTIC_UNAVAILABLE");
    process.exitCode = 1;
  });
}

module.exports = { run, failureCategory };
