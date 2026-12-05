"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.join(__dirname, "..");
const fixture = `
  const assert = require("node:assert/strict");
  const fs = require("node:fs/promises");
  const appEnv = ["SMTP_HOST=private.host", "SMTP_USER=private-user", "SMTP_PASS=private-pass",
    "SAEL_FROM=private@example.invalid", "SMTP_PORT=465"].join("\\n");
  fs.readFile = async () => appEnv;
  fs.access = async (name, mode) => {
    assert.equal(name, "/usr/sbin/sendmail");
    assert.equal(mode, require("node:fs").constants.X_OK);
  };
  const smtp = require("nodemailer");
  smtp.createTransport = options => {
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
  require("./scripts/check-mail.cjs");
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
