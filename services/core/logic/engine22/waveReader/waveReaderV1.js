// Engine 22 WAVE READER AI (owner 12/10 12:31 AZ "lets get you started building a ai bot like engine 3 is currently doing").
// Piggybacks on Engine 3's live Chart Reader: same pictures (reused, never redrawn), same Claude call (callClaude / costUsd from
// routes/engine3ChartReader.js), same "describe only" checks. SHADOW: its read is saved, shown and alerted; it changes nothing in
// trading, creates no permission and never changes a label or anchor.
//
// Cadence: every 10m close right after Engine 3's pictures (onPicture), plus immediate extra reads on events (poll(): #708 status
// change, gate KILLED / UNKNOWN = EMERGENCY, stand-down new extreme; wake(): Engine 3 wakeNow). Never when Globex is closed.
// Fail-safe: AI off / slow / down / over cap = no read; the system runs on code alone and nothing ever waits for it.

import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callClaude, costUsd } from "../../../routes/engine3ChartReader.js";
import { renderPng } from "../../engine3/picture/renderPng.js";
import { aggregate, normalize1m } from "../../engine3/picture/candles.js";
import { waveReaderSettings } from "./switches.js";
import { buildWaveOverlayV1 } from "./buildWaveOverlayV1.js";
import { buildSystemPrompt, buildFactsText, codeCountLines, trimDoc, WAVE_READER_VERSION } from "./prompt.js";
import { checkWaveRead } from "./parseRead.js";
import { eventSignatureV1, detectEventsV1, marketOpenV1 } from "./cadence.js";
import { dispatchWaveReaderAlertsV1 } from "./alerts.js";

export const WAVE_READ_RECORD_SCHEMA = "engine22.waveReader.read.v1";
const PERSISTENT = "/var/data/replay";
const BAR = 10 * 60000;
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../docs/engine22");
const VIEWS = ["closeup5m", "dashboard10m", "macro1h"];
const arr = (x) => (Array.isArray(x) ? x : []);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
export const azDate = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 10);

export function waveReaderDir(env = process.env) {
  const explicit = String(env.ENGINE22_WAVE_READER_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine22", "wave-reader");
}

export function defaultReadDocs() {
  const rd = (f) => (fs.existsSync(path.join(DOCS, f)) ? fs.readFileSync(path.join(DOCS, f), "utf8") : "");
  return { waveRules: rd("WAVE_RULES.md"), examples: rd("wavereader/EXAMPLES.md"), lessons: rd("wavereader/LESSONS.md") };
}

/** Price range shown on the pictures (for the invented-number check). Same method as the Chart Reader. */
export function pictureRange(pics) {
  let lo = Infinity, hi = -Infinity;
  for (const v of Object.values(pics?.views || {})) for (const it of v.model?.items || []) if (it.t === "text" && /^\d{4}(\.\d+)?$/.test(String(it.s))) { lo = Math.min(lo, Number(it.s)); hi = Math.max(hi, Number(it.s)); }
  return Number.isFinite(lo) ? { lo, hi } : { lo: null, hi: null };
}

/**
 * Closed 10m bars for the facts. Engine 22's snapshot bars first; if they are empty or stale (more than 20 min behind — as on
 * 12/10 from ~12:10 AZ, while /api/v1/futures/ohlc had bars), Engine 3's picture bars (the same futures provider).
 */
export async function factsBars({ inputs, nowMs, getEngine3Bars1m = null }) {
  const snap = arr(inputs?.bars?.tenMinute).map((b) => ({ t: Date.parse(b.time), o: null, h: b.h, l: b.l, c: b.c })).filter((b) => fin(b.t));
  const last = snap.at(-1);
  if (last && nowMs - (last.t + BAR) <= 20 * 60000) return { bars: snap, source: "ENGINE22_SNAPSHOT_10M (ES_10M_COMPLETED_OHLC)" };
  if (getEngine3Bars1m) {
    try {
      const b1 = await getEngine3Bars1m();
      const done = aggregate(normalize1m(b1), "10m", nowMs).completed.slice(-24).map((c) => ({ t: c.startMs, o: c.open, h: c.high, l: c.low, c: c.close }));
      if (done.length) return { bars: done, source: `ENGINE3_PICTURE_BARS (fallback: Engine 22 snapshot 10m bars ${snap.length ? "stale" : "empty"})` };
    } catch {}
  }
  return { bars: snap, source: snap.length ? "ENGINE22_SNAPSHOT_10M (STALE)" : "NONE" };
}

/** Short published summary (wave-read-inputs `aiWaveRead`, Pushover, routes). */
export function summarizeRead(rec) {
  if (!rec) return null;
  return {
    schema: "engine22.aiWaveRead.v1", shadow: true, noEffectOnTrading: true, noExecution: true, noPermissionCreated: true,
    asOf: rec.asOf, triggers: rec.triggers, status: rec.status, reasons: rec.reasons, kinds: rec.kinds,
    counts: rec.read?.counts ?? null, waveEnds: rec.read?.waveEnds ?? null, emergency: rec.read?.emergency ?? null,
    agreeWithCode: rec.read?.agreeWithCode ?? null, disagreeWhy: rec.read?.disagreeWhy ?? null, changeMyMind: rec.read?.changeMyMind ?? null,
    picturesAt: rec.picturesAt, model: rec.model,
  };
}

export function makeWaveReader({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now(), log = console.log, readDocs = null,
  getInputs = async () => null, getLatestPicture = () => null, getEngine3Bars1m = null, send = undefined, session = undefined } = {}) {
  const S = waveReaderSettings(env);
  const dir = waveReaderDir(env);
  const st = { enabled: S.enabled, keyPresent: S.keyPresent, model: S.model, effort: S.effort, day: null, readsToday: 0, usdToday: 0, reads: 0, rejected: 0,
    errors: 0, skippedBudget: 0, skippedClosed: 0, skippedNoPicture: 0, lastError: null, lastMs: null, lastTriggers: null, events: 0 };
  let latest = null, running = false, pending = null, sig = null, timer = null;
  const docs = readDocs || defaultReadDocs;

  async function read(m, triggers) {
    if (!S.enabled || !S.keyPresent) return null;
    const t = now();
    if (!marketOpenV1(t, session)) { st.skippedClosed += 1; return null; }
    if (running) { pending = [...new Set([...(pending || []), ...triggers])]; return null; }
    if (!m?.pics?.views) { st.skippedNoPicture += 1; return null; }
    const day = azDate(t);
    if (st.day !== day) { st.day = day; st.readsToday = 0; st.usdToday = 0; }
    if (st.readsToday >= S.maxPerDay || st.usdToday >= S.maxUsdPerDay) { st.skippedBudget += 1; return null; }
    running = true;
    const started = Date.now();
    try {
      const inputs = await Promise.resolve().then(getInputs).catch(() => null);
      const overlay = m.waveOverlay ?? buildWaveOverlayV1(inputs);
      const { bars, source } = await factsBars({ inputs, nowMs: t, getEngine3Bars1m });
      const d = docs() || {};
      const picture = { asOfMs: m.pics.asOfMs, price: m.pics.price, zone: m.zone ? { low: m.zone.low, high: m.zone.high, midline: m.zone.midline } : null, story: m.pics.context?.story ?? [] };
      const text = buildFactsText({ inputs, overlay, triggers, picture, bars10m: bars, barsSource: source, examples: trimDoc(d.examples), lessons: trimDoc(d.lessons), nowMs: t });
      const images = VIEWS.filter((v) => m.pics.views[v]).map((v) => renderPng(m.pics.views[v].model));
      const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model: S.model, system: buildSystemPrompt({ waveRules: d.waveRules }), images, text, fetchImpl, effort: S.effort, timeoutMs: S.timeoutMs });
      const usd = costUsd(S.model, r.usage);
      st.readsToday += 1; st.usdToday += usd; st.reads += 1; st.lastMs = Date.now() - started; st.lastError = null; st.lastTriggers = triggers;
      const { lo, hi } = pictureRange(m.pics);
      const nextRows = Object.fromEntries(arr(overlay?.degrees).map((x) => [x.degree, arr(x.next?.levels).map((l) => l.price)]));
      const emergencyFacts = inputs?.standDown?.active === true || ["KILLED", "UNKNOWN"].includes(inputs?.countGate?.status);
      const check = !String(r.text || "").trim()
        ? { ok: false, status: "REJECTED", reasons: [r.stopReason === "max_tokens" ? "NO_ANSWER_RAN_OUT_OF_TOKENS" : "NO_ANSWER"], read: null, kinds: [], unsupportedNumbers: [], conflict: null }
        : checkWaveRead(r.text, { factsText: text, lo, hi, nextRows, emergencyFacts });
      if (!check.ok) st.rejected += 1;
      const rec = {
        schema: WAVE_READ_RECORD_SCHEMA, version: WAVE_READER_VERSION, shadow: true, describesOnly: true, noEffectOnTrading: true, noExecution: true, noPermissionCreated: true,
        id: `${new Date(t).toISOString()}`, asOfMs: t, asOf: new Date(t).toISOString(), triggers, picturesAt: new Date(m.pics.asOfMs).toISOString(), price: m.pics.price,
        model: r.model, usage: r.usage, usd: Math.round(usd * 10000) / 10000, barsSource: source, emergencyFacts,
        codeCount: codeCountLines(overlay),
        codeWaveEnds: Object.fromEntries(arr(overlay?.degrees).filter((x) => fin(x.waveEnd?.price)).map((x) => [x.degree, { price: x.waveEnd.price, status: x.waveEnd.status, direction: x.direction ?? null }])),
        gate: inputs?.countGate?.status ?? "UNKNOWN",
        status: check.status, reasons: check.reasons, unsupportedNumbers: check.unsupportedNumbers, kinds: check.kinds, conflict: check.conflict,
        read: check.read, raw: check.ok ? undefined : String(r.text).slice(0, 4000),
      };
      latest = rec;
      try {
        await fsp.mkdir(dir, { recursive: true });
        await fsp.appendFile(path.join(dir, `${azDate(t)}.jsonl`), `${JSON.stringify(rec)}\n`);
      } catch (e) { log(`[engine22-wave-reader] log write failed: ${String(e?.message || e).slice(0, 120)}`); }
      if (check.ok && rec.kinds.length) dispatchWaveReaderAlertsV1(rec, { env, ...(send ? { send } : {}), claimDir: path.join(dir, "alert-claims"), log }).catch(() => {});
      return rec;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine22-wave-reader] error: ${st.lastError}`);
      return null;
    } finally {
      running = false;
      if (pending) { const p = pending; pending = null; Promise.resolve().then(() => read(getLatestPicture(), p)).catch(() => {}); }
    }
  }

  /** 10m cadence: Engine 3's picture job hands over each new moment (onBuilt). */
  const onPicture = (m, { trigger = "TEN_MIN_CLOSE" } = {}) => read(m, [trigger]);
  /** Engine 3 wakeNow: an extra read on the extra picture. */
  const wake = (m = null) => read(m ?? getLatestPicture(), ["ENGINE3_WAKE"]);
  /** Event poll: diff the published signature; an event reads at once on the latest pictures. */
  async function poll() {
    if (!S.enabled || !S.keyPresent) return null;
    try {
      const inputs = await Promise.resolve().then(getInputs).catch(() => null);
      const cur = eventSignatureV1(inputs);
      const { events, next } = detectEventsV1(sig, cur, { env });
      sig = next;
      if (!events.length) return null;
      st.events += events.length;
      return read(getLatestPicture(), [...new Set(events.map((e) => e.trigger))]);
    } catch (e) { st.lastError = String(e?.message || e).slice(0, 200); return null; }
  }
  function start() {
    if (!S.enabled || timer) return;
    timer = setInterval(() => { poll().catch(() => {}); }, S.pollMs || 30000);
    timer.unref?.();
  }
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  return {
    onPicture, wake, poll, start, stop, dir,
    status: () => ({ ...st, maxPerDay: S.maxPerDay, maxUsdPerDay: S.maxUsdPerDay, usdToday: Math.round(st.usdToday * 100) / 100, running }),
    latest: () => latest, latestSummary: () => summarizeRead(latest),
  };
}
