"use strict";

const os = require("node:os");
const nodemailer = require("nodemailer");

function localFrom() {
  const host = os.hostname().toLowerCase();
  const validHost = host.length <= 253 && host.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  return { name: "Почта сайта SAEL", address: "postmaster@" + (validHost ? host : "localhost") };
}

// A positive result confirms transport acceptance, not delivery to the shared inbox.
async function sendSupportMail(message, smtpConfiguration) {
  const recipient = message.to.toLowerCase();
  if (process.env.SMTP_HOST) {
    const mail = smtpConfiguration(message.to);
    const smtp = nodemailer.createTransport({
      host: mail.host, port: mail.port, secure: mail.secure, requireTLS: !mail.secure, auth: mail.auth,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000
    });
    const result = await smtp.sendMail({ ...message, from: mail.from });
    return result.accepted?.some(address => String(address).toLowerCase() === recipient) === true;
  }
  if (process.platform !== "linux") return false;
  const from = process.env.SAEL_FROM?.trim();
  const sendmail = nodemailer.createTransport({
    sendmail: true, path: "/usr/sbin/sendmail", newline: "unix",
    // Without a configured From, omit -f so the host MTA selects its own envelope sender.
    ...(from ? {} : { args: [] })
  });
  const result = await sendmail.sendMail({ ...message, from: from || localFrom() });
  return result.response === "Messages queued for delivery"
    && result.envelope?.to?.some(address => String(address).toLowerCase() === recipient) === true;
}

module.exports = { sendSupportMail };
