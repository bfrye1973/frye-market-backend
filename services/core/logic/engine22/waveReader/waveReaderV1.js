// Engine 22 WAVE READER AI (owner 12/10 12:31 AZ "lets get you started building a ai bot like engine 3 is currently doing").
// Piggybacks on Engine 3's live Chart Reader: same pictures (reused, never redrawn), same Claude call (callClaude / costUsd from
// routes/engine3ChartReader.js), same "describe only" checks. SHADOW: its read is saved, shown and alerted; it changes nothing in
// trading, creates no permission and never changes a label or anchor.
//
// Cadence: every 10m close right after Engine 3's pictures (onPicture), plus immediate extra reads on events (poll(): #708 status
// change, gate KILLED / UNKNOWN = EMERGENCY, stand-down new extreme; wake(): Engine 3 wakeNow). Never when Globex is closed.
// Fail-safe: AI off / slow / down / over cap = no read; the system runs on code alone and nothing ever waits for it.

import fs from "node:fs";
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callClaude, costUsd } from "../../../routes/engine3ChartReader.js";
import { renderPng } from "../../engine3/picture/renderPng.js";
import { pictureDir } from "../../../routes/engine3Picture.js";
import { aggregate, normalize1m } from "../../engine3/picture/candles.js";
import { waveReaderSettings } from "./switches.js";
import { buildWaveOverlayV1 } from "./buildWaveOverlayV1.js";
import { buildSystemPrompt, buildFactsText, codeCountLines, trimDoc, WAVE_READER_VERSION } from "./prompt.js";
import { checkWaveRead } from "./parseRead.js";
import { eventSignatureV1, detectEventsV1, marketOpenV1 } from "./cadence.js";
import { dispatchWaveReaderAlertsV1 } from "./alerts.js";
import { sendPushover } from "../../alerts/pushover.js";
import { loadKnowledgeV1, knowledgeText } from "../knowledge/loadKnowledgeV1.js";

export const WAVE_READ_RECORD_SCHEMA = "engine22.waveReader.read.v1";
const PERSISTENT = "/var/data/replay";
const BAR = 10 * 60000;
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../docs/engine22");
const VIEWS = ["closeup5m", "dashboard10m", "macro1h"];
const arr = (x) => (Array.isArray(x) ? x : []);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
export const azDate = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 10);
// Contract roll (owner 12/14 "fix the AI bot"): Engine 22 levels are stored in the anchor contract (ESZ6) while the pictures, bars and
// price are the feed contract (ESH7). When wave-read-inputs carries contract.contractGuard.barTranslation, every ENGINE 22 LEVEL in the
// facts (overlay lines / wave ends / NEXT rows, gate kill lines and must holds, stand-down lines, owner anchors) is shown + levelsPlus,
// so the reader compares like with like. Bars, price, pictures and the scanner (built from the bars) are already in the feed contract.
const tick4 = (x) => Math.round(x * 4) / 4;
export function readerPriceFrameV1(inputs, overlay) {
  const bt = inputs?.contract?.contractGuard?.barTranslation;
  const k = Number(bt?.levelsPlus);
  if (!inputs || !Number.isFinite(k) || k === 0) return { inputs, overlay, frame: null };
  const px = (v) => (typeof v === "number" && Number.isFinite(v) ? tick4(v + k) : v);
  const at = (o, key) => (o && typeof o === "object" && key in o ? { ...o, [key]: px(o[key]) } : o);
  const ov = overlay && typeof overlay === "object" ? { ...overlay, degrees: arr(overlay.degrees).map((d) => ({ ...d,
    waveEnd: d.waveEnd ? { ...d.waveEnd, price: px(d.waveEnd.price), levelPrice: px(d.waveEnd.levelPrice) } : d.waveEnd,
    lines: arr(d.lines).map((l) => at(l, "price")),
    next: d.next ? { ...d.next, levels: arr(d.next.levels).map((l) => at(l, "price")) } : d.next })) } : overlay;
  const g = inputs.countGate, sd = inputs.standDown, oa = inputs.ownerAnchors;
  const inp = { ...inputs,
    countGate: g ? { ...g, degreesChecked: arr(g.degreesChecked).map((d) => ({ ...d, killLine: px(d.killLine), killClose: px(d.killClose),
      mustHold: d.mustHold ? at(d.mustHold, "price") : d.mustHold })) } : g,
    standDown: sd ? { ...sd, highSince: at(sd.highSince, "price"), lowSince: at(sd.lowSince, "price"),
      nearestLines: sd.nearestLines ? { ...sd.nearestLines, above: at(sd.nearestLines.above, "price"), below: at(sd.nearestLines.below, "price") } : sd.nearestLines,
      emergency: sd.emergency ? { ...sd.emergency, broke: arr(sd.emergency.broke).map((b) => ({ ...b, line: px(b.line), close: px(b.close) })) } : sd.emergency } : sd,
    ownerAnchors: oa ? { ...oa, anchors: arr(oa.anchors).map((a) => at(a, "price")) } : oa };
  const frame = { from: bt.levelsContract ?? null, to: bt.barsContract ?? null, plus: k,
    label: `PRICE FRAME: every price in these facts is ${bt.barsContract ?? "the feed contract"} (the pictures' contract). Engine 22 levels are stored in ${bt.levelsContract ?? "the anchor contract"} and are shown here +${k.toFixed(2)} (owner-approved roll).` };
  return { inputs: { ...inp, priceFrame: frame }, overlay: ov, frame };
}
// Regular session (owner 12/15): the US stock session, Mon-Fri 09:30-16:00 New York time.
// That is 07:30-14:00 AZ in winter and 06:30-13:00 AZ in summer; keying it to New York
// handles the March / November clock changes (Arizona itself has no DST).
const NY_PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const NY_DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
export function regularSessionAzV1(ms) {
  const p = Object.fromEntries(NY_PARTS.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const dow = NY_DOW[p.weekday], min = Number(p.hour) * 60 + Number(p.minute);
  return dow >= 1 && dow <= 5 && min >= 570 && min < 960;
}
// Off-hours 10m-close reads only on bars whose close is on an N-minute boundary (N=30: closes at :00 and :30).
export function offHoursReadDueV1(ms, everyMin = 30) {
  if (!(everyMin > 10)) return true;
  const barClose = Math.floor(ms / BAR) * BAR; // the 10m close this picture belongs to
  return Math.round(barClose / 60000) % Math.round(everyMin) === 0;
}

export function waveReaderDir(env = process.env) {
  const explicit = String(env.ENGINE22_WAVE_READER_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine22", "wave-reader");
}

/** The Engine 22 Knowledge Base (docs/engine22/knowledge/, owner 12/11): the same files the Learner reads, via the one shared loader. */
export function defaultReadDocs() {
  const k = loadKnowledgeV1({ docsDir: DOCS });
  return { waveRules: k.docs.waveRules, examples: k.docs.examples, lessons: k.docs.lessons, knowledge: knowledgeText(k.docs), knowledgeFiles: k.files, knowledgeMissing: k.missing };
}

/**
 * Prices actually drawn on the pictures (for the invented-number check, Sentinel #761): numbers inside LABELLED lines / levels
 * (overlay, owner zones TOP / MID / BOTTOM, Engine 18, POC — every text item that is not a bare axis tick or the price tag) and
 * the high / low extremes of each view's visible bars (from Engine 3's 1m bars when given).
 */
export function pictureNumbers(pics, bars1m = null) {
  const out = [];
  for (const v of Object.values(pics?.views || {})) {
    for (const it of v.model?.items || []) {
      if (it.t !== "text" || /^\d{4}(\.\d+)?$/.test(String(it.s).trim())) continue; // bare numbers = axis ticks / price tag
      for (const m of String(it.s).replace(/,/g, "").matchAll(/\b(\d{4}(?:\.\d{1,2})?)\b/g)) out.push(Number(m[1]));
    }
    if (Array.isArray(bars1m) && Number.isFinite(v.fromMs)) {
      let lo = Infinity, hi = -Infinity;
      for (const b of normalize1m(bars1m)) if (b.startMs >= v.fromMs && b.startMs + 60000 <= Math.min(v.toMs, pics.asOfMs)) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); }
      if (Number.isFinite(lo)) out.push(lo, hi);
    }
  }
  return [...new Set(out.filter((x) => Number.isFinite(x) && x >= 1000))];
}

/** The PNGs Engine 3's picture job already saved for this moment (same bytes as renderPng); rendered only when a file is missing. */
export function picturePngs(m, env = process.env) {
  const d = new Date(m.pics.asOfMs - 7 * 3600e3).toISOString();
  const dir = path.join(pictureDir(env), d.slice(0, 10)), hhmm = d.slice(11, 16).replace(":", "");
  let reused = 0;
  const images = VIEWS.filter((v) => m.pics.views[v]).map((v) => {
    const f = path.join(dir, `${hhmm}_${v}.png`);
    try { if (fs.existsSync(f)) { reused += 1; return fs.readFileSync(f); } } catch {}
    return renderPng(m.pics.views[v].model);
  });
  return { images, reused };
}

/** Reads and USD already spent this AZ day, from the day's JSONL (so the caps survive a restart). */
export function spentToday(dir, nowMs) {
  const f = path.join(dir, `${azDate(nowMs)}.jsonl`);
  let reads = 0, usd = 0;
  try {
    for (const line of fs.readFileSync(f, "utf8").split("\n")) { if (!line.trim()) continue; try { const r = JSON.parse(line); reads += 1; usd += Number(r.usd) || 0; } catch {} }
  } catch {}
  return { reads, usd };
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
    errors: 0, skippedBudget: 0, skippedClosed: 0, skippedNoPicture: 0, skippedSameBar: 0, lastError: null, lastMs: null, lastTriggers: null, events: 0 };
  let latest = null, running = false, pending = null, sig = null, timer = null;
  // Caps survive restarts: rebuild today's reads / USD from the day's JSONL.
  if (S.enabled) { const sp = spentToday(dir, now()); st.day = azDate(now()); st.readsToday = sp.reads; st.usdToday = sp.usd; }
  // At most one read per trigger kind per 10m bar (Sentinel #761): flapping signatures cannot chain reads.
  const firedBar = new Map();
  // EMERGENCY episode id: the stand-down episode key / since, else the gate's status since, else a hash of the gate status + reasons with
  // the first 10m bar this reader saw them (stable for the episode, new when the reasons change).
  let seenEpisode = null;
  function emergencyEpisode(inputs, t) {
    const sd = inputs?.standDown, g = inputs?.countGate;
    const sdOn = sd?.active === true, gBad = ["KILLED", "UNKNOWN"].includes(g?.status);
    if (!sdOn && !gBad) { seenEpisode = null; return null; }
    if (sdOn && (sd.episodeKey || sd.sinceUtc)) return String(sd.episodeKey ?? sd.sinceUtc);
    if (gBad && (g.statusSinceUtc || g.sinceUtc)) return `${g.status}:${g.statusSinceUtc ?? g.sinceUtc}`;
    const sig = createHash("sha256").update(JSON.stringify([g?.status ?? "UNKNOWN", arr(g?.reasons).slice().sort()])).digest("hex").slice(0, 12);
    if (!seenEpisode || seenEpisode.sig !== sig) seenEpisode = { sig, bar: new Date(Math.floor(t / BAR) * BAR).toISOString() };
    return `${g?.status ?? "UNKNOWN"}:${sig}@${seenEpisode.bar}`;
  }
  const docs = readDocs || defaultReadDocs;

  async function read(m, triggers) {
    if (!S.enabled || !S.keyPresent) return null;
    const t = now();
    if (!marketOpenV1(t, session)) { st.skippedClosed += 1; return null; }
    const bar = Math.floor(t / BAR);
    triggers = triggers.filter((k) => firedBar.get(k) !== bar);
    // Owner 12/14: outside the regular session the plain 10m-close read runs every offHoursEveryMin (events are never slowed).
    if (triggers.length === 1 && triggers[0] === "TEN_MIN_CLOSE" && !regularSessionAzV1(t) && !offHoursReadDueV1(t, S.offHoursEveryMin)) {
      st.skippedOffHours = (st.skippedOffHours || 0) + 1; return null;
    }
    if (!triggers.length) { st.skippedSameBar += 1; return null; }
    if (running) { pending = [...new Set([...(pending || []), ...triggers])]; return null; }
    if (!m?.pics?.views) { st.skippedNoPicture += 1; return null; }
    const day = azDate(t);
    if (st.day !== day) { st.day = day; st.readsToday = 0; st.usdToday = 0; }
    if (st.readsToday >= S.maxPerDay || st.usdToday >= S.maxUsdPerDay) {
      st.skippedBudget += 1;
      // One phone alert per AZ day when the cap stops the reader (never silent; owner 12/14).
      if (st.capAlertDay !== day) {
        st.capAlertDay = day;
        const msg = `Engine 22 Wave Reader paused for today: daily cap reached ($${(Math.round(st.usdToday * 100) / 100).toFixed(2)} of $${S.maxUsdPerDay}, ${st.readsToday} reads). It restarts tomorrow (AZ). Engine 22's own count, gate and alerts keep running.`;
        log(`[engine22-wave-reader] ${msg}`);
        Promise.resolve().then(() => (send ?? sendPushover)({ title: "Engine 22 Wave Reader: daily cap", message: msg })).catch(() => {});
      }
      return null;
    }
    running = true;
    for (const k of triggers) firedBar.set(k, bar);
    const started = Date.now();
    let attempt = null; // set just before the Claude call: a failed / timed-out call still counts toward the caps
    let counted = null, appended = false; // the call succeeded (already counted) / its record is already in the JSONL
    try {
      const inputs = await Promise.resolve().then(getInputs).catch(() => null);
      const framed = readerPriceFrameV1(inputs, buildWaveOverlayV1(inputs));
      const overlay = framed.frame ? framed.overlay : (m.waveOverlay ?? framed.overlay);
      const { bars, source } = await factsBars({ inputs, nowMs: t, getEngine3Bars1m });
      const d = docs() || {};
      // Event / wake reads can use a picture older than the facts: more than one bar older = labelled, and the facts' price is used.
      const factsMs = Number.isFinite(Date.parse(inputs?.asOf ?? "")) ? Math.min(t, Date.parse(inputs.asOf)) : t;
      const picturesStale = factsMs - m.pics.asOfMs > BAR;
      const factsPrice = fin(inputs?.currentPrice) ? inputs.currentPrice : null;
      const picture = { asOfMs: m.pics.asOfMs, price: m.pics.price, stale: picturesStale, staleMin: Math.round((factsMs - m.pics.asOfMs) / 60000),
        zone: m.zone ? { low: m.zone.low, high: m.zone.high, midline: m.zone.midline } : null, story: m.pics.context?.story ?? [] };
      const factsArgs = { inputs: framed.inputs, overlay, triggers, picture, bars10m: bars, barsSource: source, nowMs: t };
      // Knowledge (handbook, lessons, examples, ratios, graded calls) rides in the system prompt, whole (no 6000-char trim).
      // Older injected readDocs that still return examples / lessons keep working in the facts.
      const text = buildFactsText({ ...factsArgs, examples: d.knowledge ? "" : trimDoc(d.examples), lessons: d.knowledge ? "" : trimDoc(d.lessons) });
      // The invented-number check uses the facts WITHOUT the examples / lessons (their prices are history, not facts for this moment).
      const validationFacts = buildFactsText(factsArgs);
      const { images, reused } = picturePngs(m, env);
      const system = buildSystemPrompt({ waveRules: d.waveRules, knowledge: d.knowledge });
      // Estimated cost of an attempt that returns nothing: its input (text / 4 chars per token + ~1600 per picture) at the model's input
      // price, plus the full output budget when it timed out (it may have been generating). Conservative for the caps.
      attempt = { inputTokens: Math.round((system.length + text.length) / 4 + 1600 * images.length) };
      const r = await callClaude({ apiKey: env.ANTHROPIC_API_KEY, model: S.model, system, images, text, fetchImpl, effort: S.effort, timeoutMs: S.timeoutMs });
      const usd = costUsd(S.model, r.usage);
      attempt = null; counted = { usd }; // counted once here; a later error never counts again
      st.readsToday += 1; st.usdToday += usd; st.reads += 1; st.lastMs = Date.now() - started; st.lastError = null; st.lastTriggers = triggers;
      let bars1m = null;
      if (getEngine3Bars1m) { try { bars1m = await getEngine3Bars1m(); } catch {} }
      const drawn = pictureNumbers(m.pics, bars1m);
      const nextRows = Object.fromEntries(arr(overlay?.degrees).map((x) => [x.degree, arr(x.next?.levels).map((l) => l.price)]));
      const emergencyFacts = inputs?.standDown?.active === true || ["KILLED", "UNKNOWN"].includes(inputs?.countGate?.status);
      const check = !String(r.text || "").trim()
        ? { ok: false, status: "REJECTED", reasons: [r.stopReason === "max_tokens" ? "NO_ANSWER_RAN_OUT_OF_TOKENS" : "NO_ANSWER"], read: null, kinds: [], unsupportedNumbers: [], conflict: null }
        : checkWaveRead(r.text, { factsText: validationFacts, pictureNumbers: drawn, nextRows, emergencyFacts });
      if (!check.ok) st.rejected += 1;
      const rec = {
        schema: WAVE_READ_RECORD_SCHEMA, version: WAVE_READER_VERSION, shadow: true, describesOnly: true, noEffectOnTrading: true, noExecution: true, noPermissionCreated: true,
        id: `${new Date(t).toISOString()}`, asOfMs: t, asOf: new Date(t).toISOString(), triggers, picturesAt: new Date(m.pics.asOfMs).toISOString(), picturesStale, picturePrice: m.pics.price, picturesReusedFromDisk: reused,
        // The grader measures from this price: the facts' price when the pictures are stale, else the picture's.
        price: picturesStale && factsPrice !== null ? factsPrice : m.pics.price, priceSource: picturesStale && factsPrice !== null ? "FACTS_ES_CURRENT_PRICE" : "PICTURE",
        episode: emergencyEpisode(inputs, t),
        model: r.model, usage: r.usage, usd: Math.round(usd * 10000) / 10000, barsSource: source, emergencyFacts,
        codeCount: codeCountLines(overlay),
        codeWaves: Object.fromEntries(arr(overlay?.degrees).map((x) => [x.degree, { wave: x.wave ?? null, direction: x.direction ?? null, stage: x.stage ?? null }])),
        codeWaveEnds: Object.fromEntries(arr(overlay?.degrees).filter((x) => fin(x.waveEnd?.price)).map((x) => [x.degree, { price: x.waveEnd.price, status: x.waveEnd.status, level: x.waveEnd.level ?? null, direction: x.direction ?? null }])),
        gate: inputs?.countGate?.status ?? "UNKNOWN",
        status: check.status, reasons: check.reasons, unsupportedNumbers: check.unsupportedNumbers, kinds: check.kinds, conflict: check.conflict,
        read: check.read, raw: check.ok ? undefined : String(r.text).slice(0, 4000),
      };
      latest = rec;
      try {
        await fsp.mkdir(dir, { recursive: true });
        await fsp.appendFile(path.join(dir, `${azDate(t)}.jsonl`), `${JSON.stringify(rec)}\n`);
        appended = true;
      } catch (e) {
        log(`[engine22-wave-reader] log write failed: ${String(e?.message || e).slice(0, 120)}`);
        // Keep the caps honest across a restart: a minimal line with the real cost (counted once).
        try { await fsp.appendFile(path.join(dir, `${azDate(t)}.jsonl`), `${JSON.stringify({ schema: WAVE_READ_RECORD_SCHEMA, id: rec.id, asOfMs: t, asOf: rec.asOf, status: "LOG_WRITE_FAILED", usd: rec.usd, kinds: [], read: null })}\n`); appended = true; } catch {}
      }
      if (check.ok && rec.kinds.length) dispatchWaveReaderAlertsV1(rec, { env, ...(send ? { send } : {}), claimDir: path.join(dir, "alert-claims"), log }).catch(() => {});
      return rec;
    } catch (e) {
      st.errors += 1; st.lastError = String(e?.message || e).slice(0, 200);
      log(`[engine22-wave-reader] error: ${st.lastError}`);
      if (attempt) {
        const timedOut = /abort/i.test(st.lastError);
        const usd = costUsd(S.model, { input_tokens: attempt.inputTokens, output_tokens: timedOut ? 16000 : 0 });
        st.readsToday += 1; st.usdToday += usd;
        const fail = { schema: WAVE_READ_RECORD_SCHEMA, version: WAVE_READER_VERSION, shadow: true, noEffectOnTrading: true, noExecution: true, noPermissionCreated: true,
          id: new Date(t).toISOString(), asOfMs: t, asOf: new Date(t).toISOString(), triggers, status: "FAILED", error: st.lastError, usd: Math.round(usd * 10000) / 10000,
          usdEstimated: true, kinds: [], read: null };
        try { await fsp.mkdir(dir, { recursive: true }); await fsp.appendFile(path.join(dir, `${azDate(t)}.jsonl`), `${JSON.stringify(fail)}\n`); } catch {}
      } else if (counted && !appended) {
        // The call succeeded (counted once above) but something after it failed before its record was logged: log it once, with the real
        // cost, so a restart counts it exactly once.
        const errRec = { schema: WAVE_READ_RECORD_SCHEMA, version: WAVE_READER_VERSION, shadow: true, noEffectOnTrading: true, noExecution: true, noPermissionCreated: true,
          id: new Date(t).toISOString(), asOfMs: t, asOf: new Date(t).toISOString(), triggers, status: "ERROR_AFTER_READ", error: st.lastError,
          usd: Math.round(counted.usd * 10000) / 10000, kinds: [], read: null };
        try { await fsp.mkdir(dir, { recursive: true }); await fsp.appendFile(path.join(dir, `${azDate(t)}.jsonl`), `${JSON.stringify(errRec)}\n`); } catch {}
      } else if (counted) log(`[engine22-wave-reader] error after the read was logged (not counted again): ${st.lastError}`);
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

/** Overlay provider for Engine 3's picture deps, with a short timeout: a slow snapshot read never delays the pictures (no overlay). */
export function makeWaveOverlayProvider(getInputs, { timeoutMs = 5000 } = {}) {
  return async () => {
    let timer;
    const late = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("WAVE_OVERLAY_TIMEOUT")), timeoutMs); timer.unref?.(); });
    try { return buildWaveOverlayV1(await Promise.race([Promise.resolve().then(getInputs), late])); }
    finally { clearTimeout(timer); }
  };
}
