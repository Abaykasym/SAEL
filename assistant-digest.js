"use strict";

const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { validateRecipients } = require("./quote-requests");
const { bishkekDate, dailyArchive } = require("./assistant-history");
const { failureCategory } = require("./scripts/check-mail.cjs");

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const AFTER_MIDNIGHT = 10 * MINUTE;
const LEASE = 10 * MINUTE;
const mailboxKey = address => createHash("sha256").update(address.toLowerCase()).digest("hex");
const shiftDay = (date, count) => new Date(Date.parse(date) + count * DAY).toISOString().slice(0, 10);

function normalizeRecipients(addresses, required, fail) {
  if (!Array.isArray(addresses)) fail(400, "digest_recipients");
  try {
    return validateRecipients(addresses.map(email => ({ email, enabled: true })), required).map(row => row.email);
  } catch {
    fail(400, "digest_recipients");
  }
}

function createDigest({ root, dataDir, read, atomic, serialized, time, fail, retentionDays, snapshot, send, scheduled }) {
  const file = path.join(dataDir, "daily-digest.json");
  const now = () => new Date(time()).toISOString();
  async function load() {
    const saved = await read(file, null);
    if (saved) return saved;
    const env = process.env.ASSISTANT_DIGEST_TO?.trim();
    const initial = env ? { recipients: env.split(/[;,\n]/).map(value => value.trim()).filter(Boolean) }
      : await read(path.join(root, "assistant-digest.local.json"), { recipients: [] });
    const addresses = initial.recipients;
    const recipients = normalizeRecipients(addresses, false, fail);
    // An explicit first-day import is limited to yesterday and never overrides saved settings.
    const today = bishkekDate(time());
    const firstDay = initial.initialArchiveDate === shiftDay(today, -1)
      ? initial.initialArchiveDate : bishkekDate(time() - AFTER_MIDNIGHT);
    return {
      version: "initial", enabled: recipients.length > 0, recipients,
      nextDate: firstDay, runs: []
    };
  }

  function view(state) {
    const last = state.runs.at(-1);
    return {
      enabled: state.enabled, recipients: state.recipients, version: state.version, scheduled,
      lastRun: last ? {
        date: last.date, status: last.status, total: last.targets.length, accepted: last.sent.length,
        conversationCount: last.conversationCount, updatedAt: last.updatedAt
      } : null
    };
  }

  function save(input, actorId) {
    if (typeof input.enabled !== "boolean") fail(400, "invalid_request");
    const recipients = normalizeRecipients(input.recipients, input.enabled, fail);
    return serialized(async () => {
      const state = await load();
      if (input.version !== state.version) fail(409, "digest_conflict");
      const currentDate = bishkekDate(time() - AFTER_MIDNIGHT);
      if (!state.enabled || !input.enabled) state.nextDate = currentDate;
      // A mailbox added during a backlog must not receive previous days' conversations.
      const previousKeys = new Set(state.recipients.map(mailboxKey));
      const keys = new Set(recipients.map(mailboxKey));
      state.startDates = Object.fromEntries([...keys].map(key => [
        key, previousKeys.has(key) ? state.startDates?.[key] || state.nextDate : currentDate
      ]));
      for (const run of state.runs) {
        if (run.status === "sent") continue;
        if (!input.enabled) run.stopped = true;
        run.cancelled = run.targets.filter(key => !keys.has(key) || run.cancelled?.includes(key));
        if (run.targets.every(key => run.sent.includes(key) || run.cancelled.includes(key))) run.stopped = true;
      }
      Object.assign(state, { version: randomUUID(), enabled: input.enabled, recipients, updatedBy: actorId, updatedAt: now() });
      await atomic(file, state);
      return view(state);
    });
  }

  // Persist a short claim before leaving the cross-process lock. SMTP is never run under that lock.
  async function claim() {
    return serialized(async () => {
      const state = await load();
      if (!state.enabled || !state.recipients.length) return null;
      const previousNextDate = state.nextDate;
      const dueBefore = bishkekDate(time() - AFTER_MIDNIGHT);
      const earliest = shiftDay(dueBefore, -retentionDays);
      if (state.nextDate < earliest) state.nextDate = earliest;
      let run = state.runs.find(item => item.date >= earliest && !item.stopped && item.status !== "sent" && item.retryAt <= time());
      while (!run && state.nextDate < dueBefore) {
        const date = state.nextDate;
        state.nextDate = shiftDay(date, 1);
        const targets = state.recipients.map(mailboxKey).filter(key => !state.startDates?.[key] || state.startDates[key] <= date);
        if (!targets.length) continue;
        run = { date, targets, sent: [], attempts: 0, conversationCount: 0 };
        state.runs.push(run);
        state.runs = state.runs.filter(item => item.date >= earliest);
      }
      if (!run) {
        // Remember the first day even if the process sleeps during the next midnight.
        if (state.version === "initial" || state.nextDate !== previousNextDate) {
          if (state.version === "initial") state.version = randomUUID();
          await atomic(file, state);
        }
        return null;
      }
      run.attempts++;
      Object.assign(run, { claim: randomUUID(), status: "sending", updatedAt: now(), retryAt: time() + LEASE });
      await atomic(file, state);
      return { date: run.date, claim: run.claim, targets: run.targets.filter(key => !run.sent.includes(key)) };
    });
  }

  function update(job, change) {
    return serialized(async () => {
      const state = await load();
      const run = state.runs.find(item => item.claim === job.claim);
      if (!run) return null;
      const result = change(run, state);
      run.updatedAt = now();
      await atomic(file, state);
      return result;
    });
  }

  async function deliver(job) {
    try {
      const { conversationCount, ...message } = await dailyArchive(await snapshot(), job.date);
      for (const key of job.targets) {
        const to = await update(job, (run, state) => {
          run.conversationCount = conversationCount;
          run.retryAt = time() + LEASE;
          if (!state.enabled || run.stopped || run.cancelled?.includes(key)) return null;
          return state.recipients.find(email => mailboxKey(email) === key);
        });
        if (!to) continue;
        let accepted = false;
        try {
          accepted = await send({ ...message, to, messageId: "<dialogues-" + job.date + "-" + key.slice(0, 24) + "@sael.kg>" });
        } catch (error) {
          console.error("assistant_digest_mail_failed", job.date, failureCategory(error));
        }
        if (accepted === true) await update(job, run => {
          if (run.targets.includes(key)) run.sent.push(key);
        });
      }
    } catch (error) {
      console.error("assistant_digest_build_failed", job.date, error.code || error.name);
    }
    return update(job, run => {
      delete run.claim;
      if (run.sent.length === run.targets.length) run.status = "sent";
      else run.status = run.sent.length ? "partial" : "failed";
      run.retryAt = time() + Math.min(360, 30 * 2 ** (run.attempts - 1)) * MINUTE;
      return run.status;
    });
  }

  async function runDue() {
    if (typeof send !== "function") throw new Error("digest_sender_missing");
    let complete = true;
    for (;;) {
      const job = await claim();
      if (!job) return complete;
      if (await deliver(job) !== "sent") complete = false;
    }
  }

  return { settings: async () => view(await load()), save, runDue };
}

module.exports = { createDigest };
