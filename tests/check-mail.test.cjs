"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.join(__dirname, "..");
const fixture = `
  const assert = require("node:assert/strict");
  const fs = require("node:fs/promises");
  const Module = require("node:module");
  const appEnv = ["SMTP_HOST=private.host", "SMTP_USER=private-user", "SMTP_PASS=private-pass",
    "SAEL_FROM=private@example.invalid", "SMTP_PORT=465"].join("\\n");
  fs.readFile = async () => appEnv;
  fs.stat = async name => {
    assert.equal(name, "/usr/sbin/sendmail");
    if (process.env.CASE === "missing-file") throw Object.assign(new Error("private path"), { code: "ENOENT" });
    return { isFile: () => process.env.CASE !== "directory" };
  };
  fs.access = async (name, mode) => {
    assert.equal(name, "/usr/sbin/sendmail");
    assert.equal(mode, require("node:fs").constants.X_OK);
    if (process.env.CASE === "denied") throw Object.assign(new Error("private path"), { code: "EACCES" });
  };
  const smtp = require("nodemailer");
  smtp.createTransport = options => {
    if (options.sendmail) {
      assert.equal(options.path, "/usr/sbin/sendmail");
      return {
        transporter: { name: process.env.CASE === "wrong-adapter" ? "SMTP" : "Sendmail" },
        sendMail() { throw new Error("must not send"); }, close() {}
      };
    }
    assert.equal(process.env.CASE === "verify" || process.env.CASE === "fail", true);
    assert.equal(options.host, "private.host");
    assert.equal(options.auth.pass, "private-pass");
    assert.equal(options.port, 587);
    assert.equal(options.secure, false);
    assert.equal(options.requireTLS, true);
    assert.equal(options.connectionTimeout, 10000);
    assert.equal(options.greetingTimeout, 10000);
    assert.equal(options.socketTimeout, 20000);
    return {
      async verify() {
        if (process.env.CASE === "fail") throw Object.assign(new Error("private details"), { code: "EAUTH" });
        return true;
      },
      close() {}
    };
  };
  const load = Module._load;
  Module._load = function (name, ...args) {
    if (name === "dotenv" && process.env.CASE === "no-dotenv") {
      throw Object.assign(new Error("Cannot find module 'dotenv'"), { code: "MODULE_NOT_FOUND" });
    }
    if (name === "nodemailer" && process.env.CASE === "bad-nodemailer") return {};
    return load.call(this, name, ...args);
  };
  require("./scripts/check-mail.cjs").run().then(code => { process.exitCode = code; });
`;

function check(mode, settings) {
  const env = { ...process.env, CASE: mode };
  for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SAEL_FROM", "SMTP_PORT", "SMTP_SECURE"])
    delete env[key];
  const result = spawnSync(process.execPath, ["-e", fixture], {
    cwd: root, env: { ...env, ...settings }, encoding: "utf8"
  });
  assert.equal(result.stderr, "");
  assert.doesNotMatch(result.stdout, /private|example\.invalid|sendmail\//i);
  return result;
}

test("missing transport configuration checks the local executable without starting a transport", () => {
  const result = check("blocked", { SMTP_USER: "" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /SMTP_USER: MISSING/);
  assert.match(result.stdout, /SMTP_VERIFY: BLOCKED_CONFIGURATION/);
  assert.match(result.stdout, /LOCAL_SENDMAIL_EXECUTABLE: YES/);
  assert.match(result.stdout, /NODEMAILER_SENDMAIL: OK/);
});

test("distinguishes local executable, permissions, and mail adapter without sending", () => {
  for (const [mode, expected] of [
    ["missing-file", "LOCAL_SENDMAIL_PATH: MISSING_EXECUTABLE"],
    ["denied", "LOCAL_SENDMAIL_PATH: PERMISSION_DENIED"],
    ["directory", "LOCAL_SENDMAIL_PATH: NOT_A_FILE"],
    ["wrong-adapter", "NODEMAILER_SENDMAIL: INCOMPATIBLE"],
    ["no-dotenv", "DOTENV: MISSING"], ["bad-nodemailer", "NODEMAILER: INCOMPATIBLE"]
  ]) {
    const result = check(mode, { SMTP_HOST: "" });
    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes(expected), expected);
  }
});

test("a production log may contain the MTA exit code but no private error text", () => {
  const { failureCategory } = require("../scripts/check-mail.cjs");
  assert.equal(failureCategory(Object.assign(new Error("Sendmail exited with code 75"), { code: "ESENDMAIL" })), "SENDMAIL_EXIT_75");
  assert.equal(failureCategory(Object.assign(new Error("Sendmail command not found, process exited with code 127"), { code: "ESENDMAIL" })), "SENDMAIL_EXIT_127");
  assert.equal(failureCategory(Object.assign(new Error("Sendmail exited with code 75; private content"), { code: "ESENDMAIL" })), "SENDMAIL");
  assert.equal(failureCategory(Object.assign(new Error("private details"), { code: "private secret", responseCode: 550 })), "SMTP_550");
  assert.equal(failureCategory(Object.assign(new Error("private details"), { code: "private secret", responseCode: "private secret" })), "OTHER");
});

test("invalid port or security mode is reported before verification", () => {
  for (const setting of [{ SMTP_PORT: "not-a-port" }, { SMTP_PORT: "587", SMTP_SECURE: "true" }]) {
    const result = check("blocked", setting);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /INVALID/);
    assert.match(result.stdout, /SMTP_VERIFY: BLOCKED_CONFIGURATION/);
  }
});

test("verifies the configured authenticated SMTP connection without sending a message", () => {
  const result = check("verify", { SMTP_PORT: "587" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /SMTP_VERIFY: OK/);
});

test("prints only a known category when the SMTP server rejects credentials", () => {
  const result = check("fail", { SMTP_PORT: "587" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /SMTP_VERIFY: FAILED_AUTH/);
});
