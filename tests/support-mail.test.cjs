"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const { EventEmitter } = require("node:events");
const { Writable } = require("node:stream");
const os = require("node:os");
const { sendSupportMail } = require("../support-mail");

test("Linux support mail uses the host envelope sender and reports queue acceptance or rejection", async t => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  const oldHost = process.env.SMTP_HOST, oldFrom = process.env.SAEL_FROM;
  t.after(() => {
    Object.defineProperty(process, "platform", platform);
    if (oldHost === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = oldHost;
    if (oldFrom === undefined) delete process.env.SAEL_FROM; else process.env.SAEL_FROM = oldFrom;
  });
  Object.defineProperty(process, "platform", { ...platform, value: "linux" });
  delete process.env.SMTP_HOST;
  delete process.env.SAEL_FROM;
  t.mock.method(os, "hostname", () => "web.example.test");
  let exitCode = 0;
  const deliveries = [];
  t.mock.method(childProcess, "spawn", (file, args) => {
    const proc = new EventEmitter();
    const delivery = {file, args, body: ""};
    deliveries.push(delivery);
    proc.stdin = new Writable({ write(chunk, encoding, done) { delivery.body += chunk.toString(); done(); } });
    proc.stdin.once("finish", () => setImmediate(() => proc.emit("exit", exitCode, null)));
    return proc;
  });
  const message = { to: "staff@example.test", replyTo: "visitor@example.test", subject: "Support", text: "Please reply." };
  assert.equal(await sendSupportMail(message), true);
  assert.equal(deliveries[0].file, "/usr/sbin/sendmail");
  assert.deepEqual(deliveries[0].args, ["-i", message.to]);
  const unfolded = deliveries[0].body.replace(/\r?\n[ \t]+/g, " ");
  assert.match(unfolded, /From: .*<postmaster@web\.example\.test>/);
  assert.match(deliveries[0].body, /Reply-To: visitor@example\.test/);

  process.env.SAEL_FROM = "website@example.test";
  assert.equal(await sendSupportMail(message), true);
  assert.deepEqual(deliveries[1].args, ["-i", "-f", "website@example.test", message.to]);
  exitCode = 75;
  await assert.rejects(sendSupportMail(message), /exited with code 75/);

  process.env.SMTP_HOST = "smtp.example.test";
  await assert.rejects(sendSupportMail(message, () => { throw new Error("Incomplete SMTP configuration"); }), /Incomplete SMTP/);
  assert.equal(deliveries.length, 3);
});
