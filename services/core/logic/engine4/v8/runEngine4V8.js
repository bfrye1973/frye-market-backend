// Engine 4 v8 — orchestrator. Independent volume participation at the Engine 26 zones.
//   1 Location (same Engine 26 alarm rule as Engine 3 v7: zone or the §8 approach-side buffer
//     max(15% of width, 2 pts), 10m wicks)
//   2 Visit   (same pure v7 trackVisit(), Engine 4's OWN state file; buffer side fixed per visit)
//   3 Volume read per completed 5m bar (volumeRead.js)
//   4 Verdict: BUYERS / SELLERS / NONE (verdict.js, Path A: two distinct completed 5m bars)
// Engine 22 Submicro is read every cycle as context for what volume means (owner rules
// claude/ENGINE4_CONTEXT_RULES.md); it never sets the side. NEVER reads Engine 3's direction, grade or state. Completed bars only; no network calls.
// Published at confluence.context.volume.engine4V8. Authority: the Engine 3 v7 LIVE switch
// (ENGINE3_V7_LIVE_ENABLED, default OFF) reads it as its Engine 4 check; otherwise read-only.
// runEngine4V8Cycle never throws. Kill switch: ENGINE4_V8_ENABLED = no/false/off/0.

import fs from "node:fs";
import path from "node:path";
import { ENGINE4_V8_CONFIG, ENGINE4_V8_VERSION, ENGINE4_V8_LABELS } from "./engine4V8Config.js";
import { buildTodTable } from "./volumeRead.js";
import { updateVerdict } from "./verdict.js";
import { readWaveContext } from "./context.js";
import { readLiquidityContext, readZoneFeedFile } from "./liquidity.js";
import { marketClock } from "./marketClock.js";
import { engine4Engine26VisitEnabled, engine26VisitForZone, useEngine26Visit } from "./engine26Visit.js";
import { readSubmicroCard } from "../../engine3/v7/sourceEngine22.js";
import { readLocation } from "../../engine3/v7/location.js";
import { trackVisit } from "../../engine3/v7/visit.js";
import { completedBars } from "../../engine3/v7/runEngine3V7.js";
import { ENGINE3_V7_CONFIG } from "../../engine3/v7/engine3V7Config.js";
import { archiveRoot, readArchive } from "../../barArchive/esBarArchive.js";

export const ENGINE4_V8_SCHEMA = "engine4.v8.record.v1";
const STATE_SCHEMA = "engine4.v8.state.v1";
const MIN = 60000;
const OFF = new Set(["no", "false", "off", "0"]);
export const ENGINE4_V8_LOG_PREFIX = "[E4 V8 ERROR]";

const GUARANTEES = Object.freeze({ noPermissionCreated: true, noExecution: true, confirmationOnly: true,
  readsEngine3Direction: false, inferredFromOHLCV: true });

export function engine4V8Enabled(env = process.env) {
  const raw = env?.ENGINE4_V8_ENABLED;
  return raw === undefined || raw === null || !OFF.has(String(raw).trim().toLowerCase());
}

// ---- time-of-day history from the shared bar archive (read at most once per 30 min) ----
let todCache = { atMs: null, table: null, days: 0 };
export function resetEngine4V8TodCache() { todCache = { atMs: null, table: null, days: 0 }; }
function todTableFor(now, env, readFn) {
  if (todCache.table && todCache.atMs !== null && now - todCache.atMs < 30 * MIN && now >= todCache.atMs) return todCache;
  const root = archiveRoot(env);
  if (!root) return { table: null, days: 0 };
  const to = new Date(now - 7 * 3600e3).toISOString().slice(0, 10);
  const from = new Date(now - 7 * 3600e3 - 21 * 86400e3).toISOString().slice(0, 10);
  const bars = readFn({ root, tf: "5m", from, to });
  todCache = { atMs: now, table: buildTodTable(bars), days: new Set(bars.map((b) => new Date((b.time - 7 * 3600) * 1000).toISOString().slice(0, 10))).size };
  return todCache;
}

function asOfPrice(currentPrice, bars1m, now) {
  const p = Number(currentPrice);
  if (Number.isFinite(p) && p > 0) return { price: p, source: "SNAPSHOT_PRICE" };
  const last = bars1m.at(-1);
  if (last && now - last.closeTimeMs <= 2 * MIN) return { price: last.close, source: "LAST_COMPLETED_1M_CLOSE" };
  return { price: null, source: "NO_AS_OF_PRICE" };
}

function withIds(by, ids) {
  const one = (x) => (x ? { ...x, ...ids } : null);
  return { BUYERS: one(by?.BUYERS), SELLERS: one(by?.SELLERS) };
}

export function buildEngine4V8(args = {}, { env = process.env, readArchiveFn = readArchive, readZoneFeedFn = readZoneFeedFile } = {}) {
  const now = Number(args.evaluationTimeMs);
  const config = args.config ?? ENGINE4_V8_CONFIG;
  const warnings = [];
  if (!Number.isFinite(now)) return { output: emptyRecord(null, "NO_EVALUATION_TIME"), nextState: null };
  const prior = args.priorState?.schema === STATE_SCHEMA && args.priorState?.version === ENGINE4_V8_VERSION ? args.priorState : null;

  const bars1m = completedBars(args.bars1m, MIN, now, 600);
  const bars5m = completedBars(args.bars5m, 5 * MIN, now, config.maxBars5m);
  const bars10m = completedBars(args.bars10m, 10 * MIN, now, 200);
  const asOf = asOfPrice(args.currentPrice, bars1m, now);
  if (asOf.price === null) warnings.push("NO_AS_OF_PRICE");

  // Same location + visit rule as Engine 3 v7 (owner §8: approach-side buffer, side read from completed
  // 10m closes and fixed per visit; UNKNOWN = no buffer). Mirrors runEngine3V7 exactly.
  const locArgs = { engine26LocationCandidate: args.engine26LocationCandidate, engine26ReactionHandoff: args.engine26ReactionHandoff,
    price: asOf.price, last10m: bars10m.at(-1) ?? null, bars10m, now, config: ENGINE3_V7_CONFIG,
    // Engine 26 midline zones ON: Engine 26's visit id and reading area, exactly as Engine 3 v7 (Engine 3 Lead, Dec 8; #677).
    readBandMode: true };
  let location = readLocation({ ...locArgs, priorVisit: prior?.visit ?? null });
  const v = trackVisit({ prior: prior?.visit, location, bars1m, bars10m, now, config: ENGINE3_V7_CONFIG });
  if (v.state?.active && location.zone && location.approachSide !== v.state.active.bufferSide) {
    location = readLocation({ ...locArgs, priorVisit: v.state });
  }
  const g = location.zone ?? null;

  const tod = todTableFor(now, env, readArchiveFn);
  if (!tod.table) warnings.push("TIME_OF_DAY_HISTORY_UNAVAILABLE");
  const newest5m = bars5m.at(-1);
  const stale = !newest5m || now - newest5m.closeTimeMs > config.maxBarAgeMs;
  if (stale) warnings.push("STALE_5M_BARS");

  const zone = g ? { low: g.low, high: g.high, midline: g.midline, band: g.band } : null;
  // Engine 22 Submicro: context only (what volume means), never Engine 4's side (owner rules §1-2).
  const wave = readWaveContext({ engine22WaveStrategy: args.engine22WaveStrategy ?? null, zone, now, seen: prior?.waveSeen ?? null, bars10m });
  if (!wave.available) warnings.push(`SUBMICRO_${wave.reason}`);
  // Engine 18 liquidity at the midline / edges: context only (shadow), never the side (owner Dec 3).
  const liquidity = readLiquidityContext({ feed: readZoneFeedFn(env), zone, price: asOf.price,
    moveSide: wave.moveSide ?? null, now });
  // Same visit as Engine 3 / Engine 6: Engine 26 location v3's visit id + start (switch, default OFF; never from Engine 3).
  const sv = engine4Engine26VisitEnabled(env)
    ? useEngine26Visit(v.view, engine26VisitForZone(args.engine26Location ?? null, zone), prior?.engine26VisitLink ?? null)
    : { view: v.view, source: "OWN_VISIT_RULE (Engine 26 visit switch off)", link: null };
  const verdict = updateVerdict({ prior: prior?.verdict, visit: sv.view, bars5m, zone, todTable: tod.table, wave, config });
  const vw = verdict.view;
  const usable = !stale && asOf.price !== null && v.view.active;
  const output = {
    schema: ENGINE4_V8_SCHEMA, version: ENGINE4_V8_VERSION, ...GUARANTEES, ok: true,
    evaluatedAt: new Date(now).toISOString(),
    read: vw.state === "OFF" ? "OFF" : vw.read,      // named read (owner rules §4)
    readSide: usable ? vw.readSide ?? null : null,
    early: usable ? vw.early : { side: null, fitsWaveEnd: false }, // owner rules §5 (A++)
    named: vw.named ?? null,
    submicroContext: { available: wave.available, reason: wave.reason, wave: wave.wave, phase: wave.phase, moveSide: wave.moveSide,
      expectedNextSide: wave.expectedNextSide, waveEndNearZone: wave.waveEndNearZone, waveEndPrice: wave.waveEndPrice, fibNearZone: wave.fibNearZone, killPrice: wave.killPrice ?? null, countHealth: wave.countHealth, summary: wave.summary ?? null,
      // R5 (owner §11.5): the same Engine 22 Submicro card Engine 3 v7 reads first. Context only: the verdict does not
      // read it (Engine 4 team to decide how volume uses it). Only with the read-order switch on (args.r5Enabled).
      ...(args.r5Enabled === true ? { card: submicroCardForEngine4(readSubmicroCard({ engine22WaveStrategy: args.engine22WaveStrategy ?? null, now, bars10m })) } : {}) },
    marketClock: marketClock(now),
    liquidityContext: { available: liquidity.available, reason: liquidity.reason, sizeClass: liquidity.sizeClass, ahead: liquidity.ahead, tough: liquidity.tough, levels: liquidity.levels, summary: liquidity.summary },
    state: vw.state,
    side: usable ? vw.side : null,                 // BUYERS | SELLERS | null (NONE): CONFIRMED only
    developingSide: vw.developingSide ?? null,
    heldCount: vw.heldCount ?? 0,
    confirmedAtBarCloseMs: vw.confirmedAtBarCloseMs ?? null,
    bar1: vw.bar1 ?? null, bar2: vw.bar2 ?? null,
    // Memory facts for Engine 6 (used only with ENGINE6_E4_MEMORY_ENABLED): last confirmation per side, this visit only.
    lastConfirmedBySide: usable ? withIds(vw.lastConfirmedBySide, { candidateId: args.engine26LocationCandidate?.candidateId ?? null, zoneId: location.zoneId ?? null })
      : { BUYERS: null, SELLERS: null },
    reason: (usable || vw.state === "OFF" ? vw.reason : `${vw.reason} [not usable: ${warnings.join(",")}]`) + (liquidity.available ? `; ${liquidity.summary}` : ""),
    visitId: sv.view.visitId, visitSource: sv.source, visitActive: sv.view.active, visitStartedAt: sv.view.startedAtMs ? new Date(sv.view.startedAtMs).toISOString() : null,
    candidateId: args.engine26LocationCandidate?.candidateId ?? null, zoneId: location.zoneId ?? null,
    zone, alarm: location.alarm, approachSide: v.view.approachSide ?? null, bufferSide: v.state?.active?.bufferSide ?? location.approachSide ?? null,
    position: location.position ?? null, price: asOf.price, priceSource: asOf.source,
    volumeRule: config.volumeRule, todFloor: config.todFloor, timeOfDayHistoryDays: tod.days,
    lastReads: vw.lastReads ?? [], recentBars: vw.recentBars ?? [], history: vw.history ?? [],
    warnings,
    settings: { labels: ENGINE4_V8_LABELS },
    error: null,
  };
  const nextState = { schema: STATE_SCHEMA, version: ENGINE4_V8_VERSION, lastEvaluatedAtMs: now, visit: v.state, verdict: verdict.state, waveSeen: wave.seen ?? {}, engine26VisitLink: sv.link ?? null };
  return { output, nextState };
}

function submicroCardForEngine4(c) {
  if (!c?.read) return { read: false, reasonIfNot: c?.reasonIfNot ?? "NOT_READ", text: "Submicro not read" };
  return { read: true, wave: c.wave, direction: c.direction, status: c.status, corrective: c.corrective, origin: c.origin,
    levels: c.levels.map((l) => ({ ratio: l.ratio, price: l.price, touched: l.touched, next: l.next === true })), invalidation: c.invalidation,
    expectedNext: c.expectedNext, expectedSide: c.expectedSide, expectation: c.expectation, publishedAt: c.publishedAt, text: c.text };
}

function emptyRecord(now, status, error = null) {
  return { schema: ENGINE4_V8_SCHEMA, version: ENGINE4_V8_VERSION, ...GUARANTEES, ok: error === null,
    evaluatedAt: Number.isFinite(now) ? new Date(now).toISOString() : null, state: "UNKNOWN", side: null, heldCount: 0,
    reason: `Engine 4 v8: ${status}`, warnings: [status], error };
}

// ---- persistence (own file; never shares Engine 3 / v1 / v2 state) ----
const defaultFile = () => process.env.ENGINE4_V8_STATE_FILE || "/var/data/replay/engine4/engine4-v8-es.json";
export function loadEngine4V8State({ filePath = defaultFile() } = {}) {
  try {
    if (!fs.existsSync(filePath)) return { found: false, state: null, reasonCode: "NO_STATE" };
    const st = JSON.parse(fs.readFileSync(filePath, "utf8"))?.state;
    return st?.schema === STATE_SCHEMA ? { found: true, state: st, reasonCode: "STATE_LOADED" } : { found: false, state: null, reasonCode: "STATE_INVALID" };
  } catch { return { found: false, state: null, reasonCode: "STATE_READ_FAILED" }; }
}
export function saveEngine4V8State({ state, filePath = defaultFile() } = {}) {
  if (state?.schema !== STATE_SCHEMA) return { saved: false, reasonCode: "STATE_NOT_VALID" };
  let tmp = null;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ state }), "utf8");
    fs.renameSync(tmp, filePath);
    return { saved: true, reasonCode: "STATE_SAVED" };
  } catch {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* gone */ } }
    return { saved: false, reasonCode: "STATE_SAVE_FAILED" };
  }
}

let lastLoggedAtMs = null;
export function runEngine4V8Cycle({ args = {}, load = loadEngine4V8State, save = saveEngine4V8State, logger = (l) => console.error(l), nowMs = Date.now(), env = process.env, readArchiveFn = readArchive } = {}) {
  const errors = [];
  let output = null;
  try {
    const loaded = load();
    if (!["STATE_LOADED", "NO_STATE"].includes(loaded?.reasonCode)) errors.push(`state load: ${loaded?.reasonCode}`);
    const run = buildEngine4V8({ ...args, priorState: loaded?.found ? loaded.state : null }, { env, readArchiveFn });
    output = run.output;
    if (run.nextState) {
      const s = save({ state: run.nextState });
      if (s?.saved !== true) errors.push(`state save: ${s?.reasonCode}`);
    }
  } catch (e) {
    errors.push(`cycle: ${String(e?.message ?? e).slice(0, 300)}`);
    output = emptyRecord(Number(args?.evaluationTimeMs), "V8_ERROR_CAUGHT", errors.join("; "));
  }
  const health = { ok: errors.length === 0 && output?.ok === true, lastError: errors.length ? errors.join("; ") : null, warnings: output?.warnings ?? [] };
  if (errors.length) {
    try { if (lastLoggedAtMs === null || nowMs - lastLoggedAtMs >= MIN) { lastLoggedAtMs = nowMs; logger(`${ENGINE4_V8_LOG_PREFIX} ${health.lastError}`); } } catch { /* never breaks */ }
  }
  return { output: { ...output, health }, health };
}

export default runEngine4V8Cycle;
