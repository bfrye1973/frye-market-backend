// Engine 29 CHART READER AI (issue #914, owner Dec 16 2026 07:28 AZ: "lets create your own ai agent to read on its own and we
// can train it"). SHADOW ONLY: its read is saved and shown beside the cards; it changes nothing in trading, feeds no vote,
// never says buy / sell / long / short / GO. Independent of Engine 3's reader (Engine 3 does not read Engine 29's cards).
//
// Reuses, never duplicates: Engine 3's pictures (the picture job's onBuilt moment, read-only; the saved PNGs are reused through
// Engine 22's picturePngs, never written or deleted), Engine 3's callClaude / costUsd (the existing ANTHROPIC_API_KEY secret;
// its value is only passed through), Engine 3's number checker (extractJson / factPrices), Engine 22's schedule helpers
// (regular session keyed to New York; :00 / :30 closes otherwise) and picture-number list, Engine 4 feed block readers for facts.
//
// Runs: each 10m close after Engine 3's pictures exist, not before close + ENGINE29_CHART_READER_DELAY_SEC (60). One at a time.
// Never on Engine 3's extra "wake" pictures, never when Globex is closed. Caps survive restarts (today's folder is the ledger).
// Settings: logic/engine29/chartReader/settings.js. Saved: <dir>/YYYY-MM-DD/HHMM.json (+ <dir>/latest.json for the cards).
//
// Routes (under /api/v1):
//   GET /engine29/chart-reader/latest              latest read + status + budget
//   GET /engine29/chart-reader/saved?date=         reads saved that AZ day (HHMM list)
//   GET /engine29/chart-reader/saved/:date/:hhmm   one saved read

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callClaude, costUsd } from "./engine3ChartReader.js";
import { regularSessionAzV1, offHoursReadDueV1, pictureNumbers, picturePngs } from "../logic/engine22/waveReader/waveReaderV1.js";
import { sendPushover } from "../logic/alerts/pushover.js";
import { isEsGlobexSessionOpen } from "../logic/engine29/isEsGlobexSessionOpen.js";
import { readJsonCached, ENGINE29_OUTPUT_FILE } from "../logic/engine29/forEngine4/readEngine29ForEngine4.js";
import { engine29ChartReaderEnabled, engine29ChartReaderSettings, engine29ChartReaderDir } from "../logic/engine29/chartReader/settings.js";
import { chartReaderFacts } from "../logic/engine29/chartReader/facts.js";
import { SYSTEM_PROMPT, ENGINE29_CHART_READER_VERSION, buildUserText, factLines, trimDoc } from "../logic/engine29/chartReader/prompt.js";
import { checkEngine29Read } from "../logic/engine29/chartReader/parseRead.js";

export const ENGINE29_CHART_READ_SCHEMA = "engine29.chartReader.read.v1";
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../docs/engine29/chart");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, HHMM_RE = /^\d{4}$/;
const azStamp = (ms) => { const d = new Date(ms - 7 * 3600e3).toISOString(); return { date: d.slice(0, 10), hhmm: d.slice(11, 16).replace(":", "") }; };
const sessionIsOpen = (fn, ms) => { try { const r = fn(ms); return r === true || r?.open === true; } catch { return false; } };

export function defaultEngine29ChartDocs() {
  const rd = (f) => { try { return fs.readFileSync(path.join(DOCS, f), "utf8"); } catch { return ""; } };
  return { examples: rd("EXAMPLES.md"), lessons: rd("LESSONS.md") };
}

/** Is a read due for the 10m close at closeMs? Pure (session functions injectable). */
export function engine29ReadDue(closeMs, { offHoursEveryMin = 30, sessionOpen = isEsGlobexSessionOpen, regular = regularSessionAzV1 } = {}) {
  // The bar that just closed ran from closeMs - 10 min; the market must have been open for it.
  if (!sessionIsOpen(sessionOpen, closeMs - 60000)) return { due: false, why: "GLOBEX_CLOSED" };
  if (regular(closeMs - 60000)) return { due: true, why: "REGULAR_SESSION" };
  return offHoursReadDueV1(closeMs, offHoursEveryMin) ? { due: true, why: "OFF_HOURS_HALF_HOUR" } : { due: false, why: "OFF_HOURS_NOT_HALF_HOUR" };
}

/** Reads and USD already spent this AZ day, from the day's folder (so the caps survive a restart). */
export function spentTodayEngine29(dir, nowMs) {
  const d = path.join(dir, azStamp(nowMs).date);
  let reads = 0, usd = 0;
  try {
    for (const f of fs.readdirSync(d)) {
      if (!/^\d{4}\.json$/.test(f)) continue;
      try { const r = JSON.parse(fs.readFileSync(path.join(d, f), "utf8")); reads += 1; usd += Number(r.usd) || 0; } catch {}
    }
  } catch {}
  return { reads, usd };
}

/** Prices drawn on the pictures: labelled lines (Engine 22's pictureNumbers) + the price-axis ticks (Engine 3's picture range).
 * No bar fetch: zero new data calls. */
export function drawnPrices(pics) {
  const out = pictureNumbers(pics, null);
  for (const v of Object.values(pics?.views || {})) for (const it of v?.model?.items || []) {
    if (it?.t === "text" && /^\d{4}(\.\d+)?$/.test(String(it.s).trim())) out.push(Number(it.s));
  }
  return [...new Set(out.filter((x) => Number.isFinite(x) && x >= 1000))];
}

async function writeAtomic(file, text) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, file);
}

export function makeEngine29ChartReader({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now(), log = console.log,
  readDocs = defaultEngine29ChartDocs, readOutput = () => readJsonCached(ENGINE29_OUTPUT_FILE), send = undefined,
  sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); }), sessionOpen = isEsGlobexSessionOpen } = {}) {
  const S = engine29ChartReaderSettings(env);
  const dir = engine29ChartReaderDir(env);
  const st = { enabled: S.enabled, keyPresent: S.keyPresent, model: S.model, effort: S.effort, day: null, readsToday: 0, usdToday: 0,
    reads: 0, rejected: 0, errors: 0, skippedBudget: 0, skippedSchedule: 0, skippedBusy: 0, skippedWake: 0, lastError: null, lastMs: null, capAlertDay: null };
  let latest = null, running = false;
  if (S.enabled) { const sp = spentTodayEngine29(dir, now()); st.day = azStamp(now()).date; st.readsToday = sp.reads; st.usdToday = sp.usd; }

  async function save(rec) {
    const { date, hhmm } = azStamp(rec.asOfMs);
    const text = JSON.stringify(rec);
    await writeAtomic(path.join(dir, date, `${hhmm}.json`), text);
    await writeAtomic(path.join(dir, "latest.json"), text);
  }

  /** One read for Engine 3's picture moment m. Returns the saved record or null. Never throws. */
  async function onPicture(m) {
    if (!S.enabled || !S.keyPresent) return null;
    if (m?.wake) { st.skippedWake += 1; return null; } // Engine 3's extra pictures: not a 10m close
    if (!m?.pics?.views || !Number.isFinite(m.pics.asOfMs)) return null;
    const asOfMs = m.pics.asOfMs;
    const due = engine29ReadDue(asOfMs, { offHoursEveryMin: S.offHoursEveryMin, sessionOpen });
    if (!due.due) { st.skippedSchedule += 1; return null; }
    if (running) { st.skippedBusy += 1; return null; } // one at a time, no queue
    const day = azStamp(now()).date;
    if (st.day !== day) { st.day = day; st.readsToday = 0; st.usdToday = 0; }
    if (st.readsToday >= S.maxPerDay || st.usdToday >= S.maxUsdPerDay) {
      st.skippedBudget += 1;
      if (st.capAlertDay !== day) { // one phone alert per AZ day
        st.capAlertDay = day;
        const msg = `Engine 29 Chart Reader paused for today: daily cap reached ($${(Math.round(st.usdToday * 100) / 100).toFixed(2)} of $${S.maxUsdPerDay}, ${st.readsToday} of ${S.maxPerDay} reads). It restarts tomorrow (AZ). Engine 29's cards keep running.`;
        log(`[engine29-chart-reader] ${msg}`);
        Promise.resolve().then(() => (send ?? sendPushover)({ title: "Engine 29 Chart Reader: daily cap", message: msg })).catch(() => {});
      }
      return null;
    }
    running = true;
    const started = Date.now();
    let attempt = null;
    try {
      const wait = asOfMs + S.delayMs - now();
      if (wait > 0) await sleep(wait);
      const t = now();
      const output = await Promise.resolve().then(readOutput).catch(() => null);
      const facts = chartReaderFacts({ output, asOfMs, nowMs: t, price: m.pics.price });
      const lines = factLines(facts);
      const d = (await Promise.resolve().then(readDocs).catch(() => null)) || {};
      const asOfIso = new Date(asOfMs).toISOString();
      const text = buildUserText({ asOfIso, price: m.pics.price, lines, examples: trimDoc(d.examples), lessons: trimDoc(d.lessons) });
      // The invented-number check uses the facts WITHOUT the examples / lessons (their prices are history, not facts now).
      const validationFacts = buildUserText({ asOfIso, price: m.pics.price, lines });
      const { images, reused } = picturePngs(m, env);
      attempt = { inputTokens: Math.round((SYSTEM_PROMPT.length + text.length) / 4 + 1600 * images.length) };
      const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model: S.model, system: SYSTEM_PROMPT, images, text, fetchImpl, effort: S.effort, timeoutMs: S.timeoutMs });
      attempt = null;
      const usd = costUsd(S.model, r.usage);
      st.readsToday += 1; st.usdToday += usd; st.reads += 1; st.lastMs = Date.now() - started; st.lastError = null;
      const check = !String(r.text || "").trim()
        ? { ok: false, status: "REJECTED", reasons: [r.stopReason === "max_tokens" ? "NO_ANSWER_RAN_OUT_OF_TOKENS" : "NO_ANSWER"], read: null, unsupportedNumbers: [] }
        : checkEngine29Read(r.text, { factsText: validationFacts, pictureNumbers: drawnPrices(m.pics) });
      if (!check.ok) st.rejected += 1;
      const rec = {
        schema: ENGINE29_CHART_READ_SCHEMA, version: ENGINE29_CHART_READER_VERSION, shadow: true, describesOnly: true, noVote: true, changesTrading: false,
        asOfMs, asOf: asOfIso, readAt: new Date(t).toISOString(), schedule: due.why, price: m.pics.price, picturesReusedFromDisk: reused,
        model: r.model, effort: S.effort, usage: r.usage, usd: Math.round(usd * 10000) / 10000,
        status: check.status, reasons: check.reasons, unsupportedNumbers: check.unsupportedNumbers, read: check.read,
        cardsAtRead: { activeMove: facts.activeMove?.value ?? null, live10m: facts.live10m?.cardState ?? facts.live10m?.value ?? null, oneHour: facts.oneHour?.value ?? null },
        facts, raw: check.ok ? undefined : String(r.text).slice(0, 4000),
      };
      latest = rec;
      await save(rec).catch((e) => log(`[engine29-chart-reader] save failed: ${String(e?.message || e).slice(0, 120)}`));
      return rec;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine29-chart-reader] error: ${st.lastError}`);
      if (attempt) { // a failed / timed-out call still counts toward the caps (estimated, conservative)
        const timedOut = /abort/i.test(st.lastError);
        const usd = costUsd(S.model, { input_tokens: attempt.inputTokens, output_tokens: timedOut ? 16000 : 0 });
        st.readsToday += 1; st.usdToday += usd;
        const fail = { schema: ENGINE29_CHART_READ_SCHEMA, version: ENGINE29_CHART_READER_VERSION, shadow: true, describesOnly: true, noVote: true,
          asOfMs, asOf: new Date(asOfMs).toISOString(), status: "FAILED", error: st.lastError, usd: Math.round(usd * 10000) / 10000, usdEstimated: true, read: null };
        const { date, hhmm } = azStamp(asOfMs);
        await writeAtomic(path.join(dir, date, `${hhmm}.json`), JSON.stringify(fail)).catch(() => {});
      }
      return null;
    } finally { running = false; }
  }
  return {
    onPicture, dir,
    status: () => ({ ...st, maxPerDay: S.maxPerDay, maxUsdPerDay: S.maxUsdPerDay, usdToday: Math.round(st.usdToday * 100) / 100, running }),
    latest: () => latest,
  };
}

export function makeEngine29ChartReaderRouter({ env = process.env, reader: readerOrGetter = null } = {}) {
  const router = express.Router();
  const getReader = () => (typeof readerOrGetter === "function" ? readerOrGetter() : readerOrGetter);
  const dir = () => engine29ChartReaderDir(env);
  const off = (res) => res.json({ ok: true, enabled: false, note: "Engine 29 Chart Reader is off (ENGINE29_CHART_READER_ENABLED)." });
  router.get("/engine29/chart-reader/latest", (req, res) => {
    if (!engine29ChartReaderEnabled(env)) return off(res);
    const r = getReader();
    let read = r?.latest?.() ?? null;
    if (!read) { try { read = JSON.parse(fs.readFileSync(path.join(dir(), "latest.json"), "utf8")); } catch {} }
    return res.json({ ok: true, enabled: true, status: r?.status?.() ?? null, read });
  });
  router.get("/engine29/chart-reader/saved", async (req, res) => {
    if (!engine29ChartReaderEnabled(env)) return off(res);
    const date = String(req.query.date || azStamp(Date.now()).date);
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const d = path.join(dir(), date);
    const files = fs.existsSync(d) ? (await fsp.readdir(d)).filter((f) => /^\d{4}\.json$/.test(f)).sort() : [];
    return res.json({ ok: true, date, reads: files.map((f) => f.slice(0, 4)) });
  });
  router.get("/engine29/chart-reader/saved/:date/:hhmm", async (req, res) => {
    if (!engine29ChartReaderEnabled(env)) return off(res);
    const { date, hhmm } = req.params;
    if (!DATE_RE.test(date) || !HHMM_RE.test(hhmm)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const f = path.join(dir(), date, `${hhmm}.json`);
    if (!fs.existsSync(f)) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    return res.type("application/json").send(await fsp.readFile(f, "utf8"));
  });
  return router;
}
