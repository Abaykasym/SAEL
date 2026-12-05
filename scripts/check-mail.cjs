"use strict";

const fs = require("node:fs/promises");
const { constants } = require("node:fs");
const path = require("node:path");

function failureCategory(error) {
  const categories = {
    EAUTH: "AUTH", ETIMEDOUT: "TIMEOUT", EDNS: "DNS", ENOTFOUND: "DNS",
    EAI_AGAIN: "DNS", ECONNECTION: "CONNECTION", ECONNREFUSED: "CONNECTION",
    ECONNRESET: "CONNECTION", ENETUNREACH: "CONNECTION", EHOSTUNREACH: "CONNECTION",
    ETLS: "TLS", CERT_HAS_EXPIRED: "TLS", ERR_TLS_CERT_ALTNAME_INVALID: "TLS",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "TLS", ESOCKET: "SOCKET"
  };
  return Object.hasOwn(categories, error?.code) ? categories[error.code] : "OTHER";
}

async function run() {
  const dotenv = require("dotenv");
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
    const executable = await fs.access("/usr/sbin/sendmail", constants.X_OK).then(() => true, () => false);
    console.log("LOCAL_SENDMAIL_EXECUTABLE: " + (executable ? "YES" : "NO"));
    return 1;
  }

  const transport = require("nodemailer").createTransport({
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

run().then(code => { process.exitCode = code; }, () => {
  console.log("SMTP_VERIFY: DIAGNOSTIC_UNAVAILABLE");
  process.exitCode = 1;
});
