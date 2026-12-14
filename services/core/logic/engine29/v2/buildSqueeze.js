// Engine 29 v2 — Squeeze card, SHADOW ONLY (issue #842, card 3 of the card
// plan with Engine 18; owner decisions Dec 12 "Card rebuild decisions" 1, 3,
// 4, 6 and Dec 13 "Card plan with Engine 18").
//
// States (UP squeeze and DOWN squeeze, finished ES 5m bars only):
//   NONE -> WATCH -> ACTIVE -> AT_RISK -> FAILED, and ENDED when it fades or
//   stops without failing. AT_RISK -> ACTIVE again when a 5m close gets past
//   the risk extreme (RECOVERED).
//
// The new simple 5m rule (manager decision 4; Squeeze v2's owner-locked 10m
// thresholds are NOT reused):
//   - normal range = median high-low of the 5m bars at the same time of day
//     (+-TOD_WINDOW_MIN) in EARLIER sessions of the same contract's bars;
//   - run = consecutive 5m closes in one direction; move = points from the
//     close before the run to the latest close;
//   - WATCH  = move >= WATCH_MOVE_MULT x normal, at >= MIN_SPEED_MULT x normal per bar;
//   - ACTIVE = move >= ACTIVE_MOVE_MULT x normal, >= ACTIVE_MIN_CONSECUTIVE_CLOSES
//              closes in a row, same speed floor.
// AT_RISK (any of, each logged as a reason):
//   - LEVEL_REACHED: the bar reached a level ahead of the squeeze (a Levels &
//     Traps level as it stood when the bar opened, beyond the squeeze's best
//     so far) and did not close past it;
//   - TRAP_AGAINST: Levels & Traps fired BUYERS_TRAPPED (UP) / SELLERS_TRAPPED
//     (DOWN) on the bar; #856: not when that trap points against the ES
//     Active Move (relationToMove AGAINST_MOVE, a WEAK trap) -- logged in
//     ignoredTrapsAgainstMove instead;
//   - STALL: a lower high (UP) / higher low (DOWN) than the squeeze's best and
//     a close that did not progress.
// FAILED = a finished 5m close back past the squeeze's last higher low (UP) /
// last lower high (DOWN). A higher low is a 5m bar low above the previous
// higher low that the next HIGHER_LOW_CONFIRM_BARS finished bars did not trade
// below (finished bars only; no lookahead).
//
// Few stocks joining: no cutoff (owner Dec 12). Engine 25's participation %
// is logged on every state change with its timestamp; it never gates.
// Engine 18 is proof, not the trigger (owner-locked, manager #843): every
// event carries `engine18Proof` (currentRead per minute, gap labels,
// otherSideAbsorbing true / false / NO_DATA); it never changes a state.
// `flow` / `walls` = NOT_AVAILABLE until Engine 18 #835/#836 are live (a null
// bar = no data, never zero).
//
// Two jobs: always-on (events for the chart and the Tracker) and in-zone
// (Engine 26 gate says in an owner zone on a live bar): AT_RISK / FAILED set
// LONG_RISK (UP squeeze) / SHORT_RISK (DOWN squeeze). Evidence only: nobody
// reads the flags yet.
//
// Evidence only: no buy / sell / entry words, no vote.

import { DateTime } from "luxon";
import { finishedBars, ENGINE29_TIMEFRAME_MS } from "./finishedBars.js";
import { globexSessionStartMs } from "./recentLevels.js";
import {
  levelsAt, h1BarsFor, h1SwingsSource, freshnessOf,
  TOUCH_DISTANCE_PTS, WARNING_EXPIRY_BARS, LIVE_BAR_MAX_AGE_MS,
  LEVELS_TRAPS_EVENT_TYPES, LEVELS_TRAPS_WARNINGS, ENGINE29_V2_LEVELS_TRAPS_SCHEMA,
  MOVE_RELATIONS, TRAP_STATES,
} from "./buildLevelsTraps.js";
import { engine18MinutesOf, summarizeEngine18ForCard } from "./engine18Levels.js";
import { NOT_AVAILABLE } from "./readEngine18LevelRecord.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { checkSourceClock } from "./clockSkew.js";

export const ENGINE29_V2_SQUEEZE_SCHEMA = "engine29.vnext.squeeze.v1";
export const ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA = "engine29.vnext.squeeze.memory.v1";

// ---- constants (all logged on the card and on every event; the Tracker tunes them) ----
// Normal 5m range: bars within +-30 min of the bar's ET time of day, from
// earlier sessions in the loaded bars (~2 sessions), at least 10 of them.
export const TOD_WINDOW_MIN = 30;
export const TOD_MIN_SAMPLES = 10;
// WATCH: the run moved 2x a normal 5m range.
export const WATCH_MOVE_MULT = 2.0;
// ACTIVE: the run moved 4x a normal 5m range with at least 2 closes in a row.
export const ACTIVE_MOVE_MULT = 4.0;
export const ACTIVE_MIN_CONSECUTIVE_CLOSES = 2;
// Speed floor for both: on average at least one normal range per bar (keeps a
// slow grind of many small closes out).
export const MIN_SPEED_MULT = 1.0;
// WATCH that has not become ACTIVE after 3 more bars ends.
export const WATCH_MAX_BARS = 3;
// A higher low is confirmed when the next bar does not trade below it.
export const HIGHER_LOW_CONFIRM_BARS = 1;
// ACTIVE / AT_RISK with no new best for 6 bars (30 min) and no failure -> ENDED.
export const FADE_BARS = 6;
// Engine 18 currentRead types that mean "the other side is absorbing"
// (manager #843, #844): exact names only, unknown names ignored. Proof only.
// Engine 18 confirmed: there are no *_CLUSTER versions and no
// ABSORPTION_SELLERS type.
export const ENGINE18_OTHER_SIDE_ABSORBING = Object.freeze({
  UP: Object.freeze(["CEILING_DEFENDED"]),
  DOWN: Object.freeze(["FLOOR_DEFENDED"]),
});
export const ENGINE18_NO_DATA = "NO_DATA";

export const EVENT_LOG_MAX = 500;
export const HISTORY_MAX = 20;
export const PUBLISHED_EVENTS_MAX = 20;
export const RECENTLY_CLEARED_MAX = 10;

export const SQUEEZE_STATES = Object.freeze({
  NONE: "NONE", WATCH: "WATCH", ACTIVE: "ACTIVE", AT_RISK: "AT_RISK", FAILED: "FAILED", ENDED: "ENDED",
});
export const AT_RISK_REASONS = Object.freeze({
  LEVEL_REACHED: "LEVEL_REACHED",
  TRAP_AGAINST: "TRAP_AGAINST",
  STALL: "STALL",
});
export const END_REASONS = Object.freeze({
  CLOSED_PAST_LAST_HIGHER_LOW: "CLOSED_PAST_LAST_HIGHER_LOW", // FAILED (UP)
  CLOSED_PAST_LAST_LOWER_HIGH: "CLOSED_PAST_LAST_LOWER_HIGH", // FAILED (DOWN)
  WATCH_RUN_BROKE: "WATCH_RUN_BROKE",
  WATCH_NOT_CONFIRMED: "WATCH_NOT_CONFIRMED",
  NO_NEW_EXTREME: "NO_NEW_EXTREME",
  SESSION_CHANGE: "SESSION_CHANGE",
  CONTRACT_CHANGE: "CONTRACT_CHANGE",
});

const S = SQUEEZE_STATES;
const BAR_MS = ENGINE29_TIMEFRAME_MS["5m"];
const ET = "America/New_York";
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const toMs = (t) => {
  if (t === null || t === undefined || t === "") return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : Date.parse(String(t));
};
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const sign = (dir) => (dir === "UP" ? 1 : -1);

// ---------- normal 5m range for the time of day ----------

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// `tods` = ET minute of day of each bar (computed once per build).
export function normalRangeAt(bars, tods, i) {
  const barTime = bars[i].time;
  const sessionStart = globexSessionStartMs(barTime);
  const tod = tods[i];
  const ranges = [];
  for (let k = 0; k < bars.length && bars[k].time < sessionStart; k += 1) {
    const b = bars[k];
    if (!fin(b.high) || !fin(b.low)) continue;
    let d = Math.abs(tods[k] - tod);
    d = Math.min(d, 1440 - d);
    if (d <= TOD_WINDOW_MIN) ranges.push(b.high - b.low);
  }
  const pts = ranges.length >= TOD_MIN_SAMPLES ? median(ranges) : null;
  if (!(pts > 0)) {
    return { available: false, reason: ranges.length < TOD_MIN_SAMPLES ? "TOD_BASELINE_TOO_FEW_BARS" : "TOD_BASELINE_ZERO_RANGE", pts: null, samples: ranges.length };
  }
  return { available: true, reason: null, pts: r2(pts), samples: ranges.length, source: "SAME_TIME_OF_DAY_EARLIER_SESSIONS" };
}

const etMinuteOfDay = (ms) => {
  const t = DateTime.fromMillis(ms, { zone: ET });
  return t.hour * 60 + t.minute;
};

// ---------- run (consecutive closes in one direction ending at bar i) ----------

function runAt(bars, i, sessionStart) {
  if (i < 1) return null;
  const step = bars[i].close - bars[i - 1].close;
  if (step === 0 || bars[i - 1].time < sessionStart) return null;
  const dir = step > 0 ? "UP" : "DOWN";
  const d = sign(dir);
  let k = i - 1;
  while (k >= 1 && bars[k - 1].time >= sessionStart && d * (bars[k].close - bars[k - 1].close) > 0) k -= 1;
  return { dir, baseIdx: k, runBars: i - k };
}

function moveNumbers(dir, bars, baseIdx, i, normal) {
  const movePts = sign(dir) * (bars[i].close - bars[baseIdx].close);
  const n = i - baseIdx;
  return {
    runBars: n,
    movePts: r2(movePts),
    moveMult: normal.available ? r2(movePts / normal.pts) : null,
    speedMult: normal.available && n > 0 ? r2(movePts / n / normal.pts) : null,
  };
}

const watchQualifies = (m) => m.moveMult !== null && m.moveMult >= WATCH_MOVE_MULT && m.speedMult >= MIN_SPEED_MULT;
const activeQualifies = (m, consecutive) => m.moveMult !== null && m.moveMult >= ACTIVE_MOVE_MULT
  && m.speedMult >= MIN_SPEED_MULT && consecutive >= ACTIVE_MIN_CONSECUTIVE_CLOSES;

// Consecutive closes in `dir` ending at bar i (within the session).
function consecutiveCloses(bars, i, dir, sessionStart) {
  let n = 0;
  for (let k = i; k >= 1 && bars[k - 1].time >= sessionStart && sign(dir) * (bars[k].close - bars[k - 1].close) > 0; k -= 1) n += 1;
  return n;
}

// ---------- higher lows / lower highs ----------

// Candidate bar j = i - HIGHER_LOW_CONFIRM_BARS (inside the squeeze): its low
// is the new last higher low (UP) when it is above the previous one and no
// later bar up to i traded below it. Mirror for DOWN (lower high).
function updateHigherLow(sq, bars, i) {
  const j = i - HIGHER_LOW_CONFIRM_BARS;
  if (j < 0 || bars[j].time < toMs(sq.runStartBarTime)) return;
  const up = sq.direction === "UP";
  const cand = up ? bars[j].low : bars[j].high;
  if (!fin(cand)) return;
  if (up ? !(cand > sq.lastHigherLow.price) : !(cand < sq.lastHigherLow.price)) return;
  for (let k = j + 1; k <= i; k += 1) if (up ? bars[k].low < cand : bars[k].high > cand) return;
  sq.lastHigherLow = { price: cand, barTime: iso(bars[j].time), confirmedBarTime: iso(bars[i].time) };
}

// ---------- participation (Engine 25, read-only, never gates) ----------

export function participationAt(read, { barCloseMs, now, direction, live }) {
  const off = (reason, extra = {}) => ({ available: false, reason, gated: false, ...extra });
  if (!live) return off("NOT_A_LIVE_BAR");
  if (!read || typeof read !== "object") return off("ENGINE25_NOT_LOADED");
  if (read.contractValid !== true) return off((read.reasonCodes || [])[0] || "ENGINE25_PARTICIPATION_CONTRACT_INVALID");
  const ts = read.diagnostics?.lastKnownIntraday?.sourceTimestamp ?? read.freshness?.intraday?.sourceTimestamp ?? null;
  const tsMs = toMs(ts);
  if (!Number.isFinite(tsMs)) return off("ENGINE25_SOURCE_TIME_UNKNOWN");
  // Engine 25 writes its file with its own clock: up to 60 s skew accepted (#848).
  const clock = checkSourceClock(tsMs, now);
  if (clock.future) return off("ENGINE25_SOURCE_FROM_THE_FUTURE", { sourceTimestamp: ts, clockSkewMs: clock.clockSkewMs });
  const up = Number(read.participation?.upDown?.intradayUp);
  const down = Number(read.participation?.upDown?.intradayDown);
  const total = fin(up) && fin(down) ? up + down : NaN;
  const adv = total > 0 ? r2((up / total) * 100) : null;
  const dec = total > 0 ? r2((down / total) * 100) : null;
  const state = read.freshness?.state ?? null;
  return {
    available: true,
    reason: total > 0 ? null : "ENGINE25_UP_DOWN_COUNTS_MISSING",
    gated: false,
    sourceTimestamp: new Date(tsMs).toISOString(),
    clockSkewMs: clock.clockSkewMs,
    ageAtBarCloseMs: barCloseMs - tsMs, // negative = read after the bar closed (same build)
    readAfterBarClose: tsMs > barCloseMs,
    freshnessState: state,
    stale: state !== "FRESH",
    usableForTrapConfirmation: read.freshness?.usableForTrapConfirmation === true,
    advancingPct: adv,
    decliningPct: dec,
    joiningPct: direction === "UP" ? adv : direction === "DOWN" ? dec : null,
    breadthScore: r2(Number(read.participation?.breadth?.score)),
    breadthLabel: read.participation?.breadth?.label ?? null,
  };
}

// ---------- Engine 18 proof (evidence only, never a trigger) ----------

// otherSideAbsorbing: true / false from the bar's usable minutes (not a gap,
// same contract); NO_DATA when there is no usable minute.
export function engine18ProofForBar(engine18, barTime, contract, direction) {
  if (!engine18 || engine18.available !== true || !Array.isArray(engine18.records)) {
    return { available: false, reason: engine18?.reason ?? engine18?.unavailableReason ?? "ENGINE18_NOT_LOADED", otherSideAbsorbing: ENGINE18_NO_DATA,
      minutes: [], absorbing: [], flow: NOT_AVAILABLE, walls: NOT_AVAILABLE };
  }
  const minutes = engine18MinutesOf(engine18, barTime);
  const usable = minutes.filter((m) => !m.gap && m.contract === contract);
  const absorbing = usable.filter((m) => ENGINE18_OTHER_SIDE_ABSORBING[direction].includes(m.currentRead?.type));
  return {
    available: true,
    reason: null,
    gapRule: "INTERIM_ENGINE29",
    otherSideAbsorbing: usable.length ? absorbing.length > 0 : ENGINE18_NO_DATA,
    usableMinutes: usable.length,
    minutes,
    gapMinutes: minutes.filter((m) => m.gap).length,
    otherContractMinutes: minutes.filter((m) => m.contract && m.contract !== contract).length,
    absorbing: absorbing.map((m) => ({ t: m.t, type: m.currentRead.type, tone: m.currentRead.tone ?? null })),
    flow: NOT_AVAILABLE, // real buyers vs short covering: Engine 18 per-minute bar (#835/#836)
    walls: NOT_AVAILABLE,
  };
}

// ---------- Levels & Traps events, by bar ----------

export function trapsByBar(levelsTraps, contract) {
  const map = new Map();
  if (!levelsTraps || levelsTraps.schema !== ENGINE29_V2_LEVELS_TRAPS_SCHEMA || levelsTraps.available !== true) return { map, available: false };
  const seen = new Set();
  for (const e of [...(levelsTraps.recentEvents || []), ...(levelsTraps.newEvents || [])]) {
    if (!e || seen.has(e.id) || e.contract !== contract) continue;
    seen.add(e.id);
    if (e.type !== LEVELS_TRAPS_EVENT_TYPES.BUYERS_TRAPPED && e.type !== LEVELS_TRAPS_EVENT_TYPES.SELLERS_TRAPPED) continue;
    // #868 two-stage traps: a trap counts once, at its 5m bar (POSSIBLE, or
    // CONFIRMED on the same bar); its later 10m result is not a second trap,
    // and a CANCELLED trap (10m closed beyond the level) is no trap.
    if (e.state === TRAP_STATES.CANCELLED) continue;
    if (e.state === TRAP_STATES.CONFIRMED && e.confirmedSameBar !== true) continue;
    if (!map.has(e.barTime)) map.set(e.barTime, []);
    map.get(e.barTime).push(e);
  }
  return { map, available: true };
}

// ---------- events ----------

function snapshotNumbers(sq, ctx, i) {
  const bar = ctx.bars[i];
  const d = sign(sq.direction);
  const m = moveNumbers(sq.direction, ctx.bars, ctx.idxOf(sq.baseBarTime), i, ctx.normal);
  return {
    close: bar.close,
    high: bar.high,
    low: bar.low,
    normalRangePts: ctx.normal.pts,
    baselineSamples: ctx.normal.samples,
    baselineReason: ctx.normal.reason,
    ...m,
    consecutiveCloses: consecutiveCloses(ctx.bars, i, sq.direction, ctx.sessionStartOf(i)),
    startPrice: sq.startPrice,
    startExtreme: sq.startExtreme,
    best: sq.best.price,
    squeezePts: r2(d * (sq.best.price - sq.startExtreme)),
    pointsFromBest: r2(d * (sq.best.price - bar.close)),
    lastHigherLow: sq.lastHigherLow.price,
    closeVsLastHigherLowPts: r2(d * (bar.close - sq.lastHigherLow.price)),
  };
}

function emit(ctx, sq, from, to, i, reasons = []) {
  const bar = ctx.bars[i];
  const barClose = bar.time + BAR_MS;
  const e = {
    id: `${sq.id}:${to}:${iso(bar.time)}`,
    squeezeId: sq.id,
    direction: sq.direction,
    from,
    to,
    reasons,
    barTime: iso(bar.time),
    barCloseTime: iso(barClose),
    raw: snapshotNumbers(sq, ctx, i),
    participation: participationAt(ctx.participation, { barCloseMs: barClose, now: ctx.now, direction: sq.direction, live: ctx.live(i) }),
    engine18Proof: engine18ProofForBar(ctx.engine18, bar.time, ctx.contract, sq.direction),
    inZone: ctx.inZone(i),
    zoneIds: ctx.inZone(i) ? ctx.zoneIds : [],
    warning: null,
    contract: ctx.contract,
    live: ctx.live(i),
    detectedAt: iso(ctx.now),
  };
  if ((to === S.AT_RISK || to === S.FAILED) && e.inZone === true) {
    e.warning = sq.direction === "UP" ? LEVELS_TRAPS_WARNINGS.LONG_RISK : LEVELS_TRAPS_WARNINGS.SHORT_RISK;
    ctx.st.warnings = ctx.st.warnings.filter((w) => w.squeezeId !== sq.id);
    ctx.st.warnings.push({
      warning: e.warning, squeezeId: sq.id, direction: sq.direction, setBy: to, eventId: e.id,
      riskExtreme: sq.best.price, setBarTime: iso(bar.time), barsSince: 0, expiresAfterBars: WARNING_EXPIRY_BARS, zoneIds: e.zoneIds,
    });
  }
  sq.state = to;
  sq.transitions.push({ to, barTime: e.barTime, reasons: reasons.map((r) => r.reason ?? r) });
  ctx.events.push(e);
  return e;
}

function endSqueeze(ctx, sq, to, i, reason) {
  const e = emit(ctx, sq, sq.state, to, i, [{ reason }]);
  ctx.st.history.push({ ...sq, endedBarTime: e.barTime, endReason: reason });
  ctx.st.current = null;
}

// Warnings set on earlier bars: undone by a close beyond the squeeze's best
// (the risk passed), expired after WARNING_EXPIRY_BARS finished bars.
function ageWarnings(st, bar) {
  const keep = [];
  for (const w of st.warnings) {
    if (toMs(w.setBarTime) >= bar.time) { keep.push(w); continue; }
    const next = { ...w, barsSince: w.barsSince + 1 };
    if (sign(w.direction) * (bar.close - w.riskExtreme) > 0) st.cleared.push({ ...next, clearedBarTime: iso(bar.time), clearReason: "CLOSED_BEYOND_SQUEEZE_BEST" });
    else if (next.barsSince >= WARNING_EXPIRY_BARS) st.cleared.push({ ...next, clearedBarTime: iso(bar.time), clearReason: "EXPIRED_AFTER_N_BARS" });
    else keep.push(next);
  }
  st.warnings = keep;
}

// ---------- AT_RISK reasons on bar i ----------

function atRiskReasons(sq, ctx, i, bestBefore) {
  const bar = ctx.bars[i];
  const prev = ctx.bars[i - 1];
  const up = sq.direction === "UP";
  const out = [];
  // 1. reached a level ahead of the squeeze and did not close past it
  const reached = levelsAt({
    bars: ctx.bars, barTime: bar.time, submicro: ctx.submicro, zoneGate: ctx.zoneGate, live: ctx.live(i),
    bars1h: ctx.bars1h, engine18: ctx.engine18, contract: ctx.contract,
  }).filter((l) => (up
    ? l.price > bestBefore && bar.high >= l.price - TOUCH_DISTANCE_PTS && bar.close < l.price
    : l.price < bestBefore && bar.low <= l.price + TOUCH_DISTANCE_PTS && bar.close > l.price));
  for (const l of reached) {
    out.push({ reason: AT_RISK_REASONS.LEVEL_REACHED, level: l.price, levelSources: l.sources,
      pastLevelPts: r2(up ? bar.high - l.price : l.price - bar.low), closeBackPts: r2(up ? l.price - bar.close : bar.close - l.price) });
  }
  // 2. a trap against the squeeze on this bar (Levels & Traps card). #856: a
  // trap that points against the ES Active Move (relationToMove AGAINST_MOVE,
  // strength WEAK) does not count; it is logged in ignoredTrapsAgainstMove.
  const against = up ? LEVELS_TRAPS_EVENT_TYPES.BUYERS_TRAPPED : LEVELS_TRAPS_EVENT_TYPES.SELLERS_TRAPPED;
  for (const t of ctx.traps.map.get(iso(bar.time)) || []) {
    if (t.type !== against) continue;
    if (t.relationToMove === MOVE_RELATIONS.AGAINST_MOVE) {
      ctx.ignoredTrapsAgainstMove.push({ squeezeId: sq.id, barTime: iso(bar.time), trapType: t.type, trapEventId: t.id, level: t.level, relationToMove: t.relationToMove });
      continue;
    }
    out.push({ reason: AT_RISK_REASONS.TRAP_AGAINST, trapType: t.type, trapEventId: t.id, level: t.level, levelSources: t.levelSources, relationToMove: t.relationToMove ?? null });
  }
  // 3. stall: lower high (UP) after the run and a close with no progress
  if (prev && (up ? bar.high < bestBefore && bar.close < prev.close : bar.low > bestBefore && bar.close > prev.close)) {
    out.push({ reason: AT_RISK_REASONS.STALL, best: bestBefore, barExtreme: up ? bar.high : bar.low, close: bar.close, prevClose: prev.close });
  }
  return out;
}

// ---------- one bar ----------

function stepSqueeze(ctx, i) {
  const sq = ctx.st.current;
  const bar = ctx.bars[i];
  const up = sq.direction === "UP";
  const d = sign(sq.direction);

  if (globexSessionStartMs(bar.time) !== toMs(sq.sessionStart)) return endSqueeze(ctx, sq, S.ENDED, i, END_REASONS.SESSION_CHANGE);

  updateHigherLow(sq, ctx.bars, i);
  const bestBefore = sq.best.price;
  const newBest = up ? bar.high > bestBefore : bar.low < bestBefore;

  if (sq.state === S.WATCH) {
    if (d * (bar.close - ctx.bars[i - 1].close) <= 0) return endSqueeze(ctx, sq, S.ENDED, i, END_REASONS.WATCH_RUN_BROKE);
    if (newBest) sq.best = { price: up ? bar.high : bar.low, barTime: iso(bar.time) };
    const m = moveNumbers(sq.direction, ctx.bars, ctx.idxOf(sq.baseBarTime), i, ctx.normal);
    if (activeQualifies(m, consecutiveCloses(ctx.bars, i, sq.direction, ctx.sessionStartOf(i)))) {
      emit(ctx, sq, S.WATCH, S.ACTIVE, i, [{ reason: "MOVE_AND_CLOSES_QUALIFY" }]);
      sq.barsSinceBest = 0;
      return checkRisk(ctx, sq, i, bestBefore);
    }
    sq.watchBars += 1;
    if (sq.watchBars >= WATCH_MAX_BARS) return endSqueeze(ctx, sq, S.ENDED, i, END_REASONS.WATCH_NOT_CONFIRMED);
    return null;
  }

  // ACTIVE / AT_RISK
  if (d * (bar.close - sq.lastHigherLow.price) < 0) {
    return endSqueeze(ctx, sq, S.FAILED, i, up ? END_REASONS.CLOSED_PAST_LAST_HIGHER_LOW : END_REASONS.CLOSED_PAST_LAST_LOWER_HIGH);
  }
  if (newBest) { sq.best = { price: up ? bar.high : bar.low, barTime: iso(bar.time) }; sq.barsSinceBest = 0; } else sq.barsSinceBest += 1;
  checkRisk(ctx, sq, i, bestBefore);
  if (ctx.st.current && sq.barsSinceBest >= FADE_BARS) return endSqueeze(ctx, sq, S.ENDED, i, END_REASONS.NO_NEW_EXTREME);
  return null;
}

function checkRisk(ctx, sq, i, bestBefore) {
  const bar = ctx.bars[i];
  const d = sign(sq.direction);
  if (sq.state === S.AT_RISK && d * (bar.close - sq.atRisk.recoverBeyond) > 0) {
    emit(ctx, sq, S.AT_RISK, S.ACTIVE, i, [{ reason: "RECOVERED_CLOSED_BEYOND_RISK_EXTREME", recoverBeyond: sq.atRisk.recoverBeyond }]);
    sq.atRisk = null;
    return null;
  }
  const reasons = atRiskReasons(sq, ctx, i, bestBefore);
  if (!reasons.length) return null;
  const tagged = reasons.map((r) => ({ ...r, barTime: iso(bar.time) }));
  if (sq.state === S.AT_RISK) { sq.atRisk.reasons.push(...tagged); return null; }
  const levels = tagged.filter((r) => fin(r.level)).map((r) => r.level);
  const recoverBeyond = d > 0 ? Math.max(sq.best.price, ...levels) : Math.min(sq.best.price, ...levels);
  sq.atRisk = { setBarTime: iso(bar.time), recoverBeyond, reasons: tagged };
  return emit(ctx, sq, S.ACTIVE, S.AT_RISK, i, tagged);
}

function detect(ctx, i) {
  const run = runAt(ctx.bars, i, ctx.sessionStartOf(i));
  if (!run || !ctx.normal.available) return null;
  const m = moveNumbers(run.dir, ctx.bars, run.baseIdx, i, ctx.normal);
  const active = activeQualifies(m, consecutiveCloses(ctx.bars, i, run.dir, ctx.sessionStartOf(i)));
  if (!active && !watchQualifies(m)) return null;
  const up = run.dir === "UP";
  const span = ctx.bars.slice(run.baseIdx, i + 1);
  const before = ctx.bars.slice(run.baseIdx + 1, i); // run bars before this one
  const startExtreme = up ? Math.min(...span.map((b) => b.low)) : Math.max(...span.map((b) => b.high));
  const bestBefore = before.length ? (up ? Math.max(...before.map((b) => b.high)) : Math.min(...before.map((b) => b.low))) : ctx.bars[run.baseIdx].close;
  const bar = ctx.bars[i];
  const sq = {
    id: `${ctx.contract}:${run.dir}:${iso(ctx.bars[run.baseIdx + 1].time)}`,
    direction: run.dir,
    state: S.NONE,
    sessionStart: iso(ctx.sessionStartOf(i)),
    baseBarTime: iso(ctx.bars[run.baseIdx].time),
    runStartBarTime: iso(ctx.bars[run.baseIdx + 1].time),
    detectedBarTime: iso(bar.time),
    startPrice: ctx.bars[run.baseIdx].close,
    startExtreme,
    best: { price: up ? Math.max(bestBefore, bar.high) : Math.min(bestBefore, bar.low), barTime: iso(bar.time) },
    lastHigherLow: { price: startExtreme, barTime: null, confirmedBarTime: null },
    barsSinceBest: 0,
    watchBars: 0,
    atRisk: null,
    transitions: [],
  };
  for (let k = run.baseIdx + 1 + HIGHER_LOW_CONFIRM_BARS; k <= i; k += 1) updateHigherLow(sq, ctx.bars, k);
  ctx.st.current = sq;
  emit(ctx, sq, S.NONE, active ? S.ACTIVE : S.WATCH, i, [{ reason: active ? "MOVE_AND_CLOSES_QUALIFY" : "MOVE_QUALIFIES" }]);
  return active ? checkRisk(ctx, sq, i, bestBefore) : null;
}

function processBar(ctx, i) {
  ageWarnings(ctx.st, ctx.bars[i]);
  ctx.normal = normalRangeAt(ctx.bars, ctx.tods, i);
  if (ctx.st.current) stepSqueeze(ctx, i);
  if (!ctx.st.current) detect(ctx, i);
}

// ---------- card ----------

function sessionCounts(events, sessionStart) {
  const counts = { UP: 0, DOWN: 0, FAILED: 0, ENDED: 0, AT_RISK: 0 };
  for (const e of events) {
    if (toMs(e.barTime) < sessionStart) continue;
    if (e.from === S.NONE) counts[e.direction] += 1;
    if (counts[e.to] !== undefined) counts[e.to] += 1;
  }
  return counts;
}

function warningSummary(warnings, cleared) {
  return {
    LONG_RISK: warnings.some((w) => w.warning === LEVELS_TRAPS_WARNINGS.LONG_RISK),
    SHORT_RISK: warnings.some((w) => w.warning === LEVELS_TRAPS_WARNINGS.SHORT_RISK),
    active: warnings,
    clearedThisBuild: cleared,
  };
}

const CONSTANTS = Object.freeze({
  todWindowMin: TOD_WINDOW_MIN, todMinSamples: TOD_MIN_SAMPLES,
  watchMoveMult: WATCH_MOVE_MULT, activeMoveMult: ACTIVE_MOVE_MULT, activeMinConsecutiveCloses: ACTIVE_MIN_CONSECUTIVE_CLOSES,
  minSpeedMult: MIN_SPEED_MULT, watchMaxBars: WATCH_MAX_BARS, higherLowConfirmBars: HIGHER_LOW_CONFIRM_BARS,
  fadeBars: FADE_BARS, levelTouchPts: TOUCH_DISTANCE_PTS, warningExpiryBars: WARNING_EXPIRY_BARS,
  liveBarMaxAgeMs: LIVE_BAR_MAX_AGE_MS, engine18OtherSideAbsorbing: ENGINE18_OTHER_SIDE_ABSORBING,
});

export function resolveEngine29Squeeze({
  bars5m = null, // foundations' loadEs5mBars result
  submicro = null, // foundations' readSubmicroLevels result
  zoneGate = null, // foundations' readZoneGate result
  bars1h = null, // { bars, contract }: the anchor's 1h bars (no new data call)
  engine18 = null, // in-process Engine 18 level-record read
  levelsTraps = null, // this build's Levels & Traps card (traps against the squeeze)
  participation = null, // Engine 25 participation read (readEngine25Participation), read-only
  priorMemory = null,
  now = Date.now(),
} = {}) {
  const mem = priorMemory?.schema === ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA ? priorMemory : null;
  const fresh = freshnessOf(bars5m);
  const base = {
    schema: ENGINE29_V2_SQUEEZE_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    evaluatedAt: iso(Number(now)),
    constants: CONSTANTS,
    flow: NOT_AVAILABLE,
    walls: NOT_AVAILABLE,
  };

  // No usable 5m bars: nothing new is read; memory is held, shown as held.
  if (!bars5m || bars5m.available !== true || !normalizeEsContract(bars5m.contract)) {
    const reason = fresh.staleReason || "ES_5M_CONTRACT_UNKNOWN";
    return {
      ...base, available: false, reason, stale: true, staleReason: reason, memoryHeld: true,
      contract: mem?.contract ?? null,
      freshness: { es5mStatus: fresh.status, lastProcessedBarTime: mem?.lastProcessedBarTime ?? null },
      state: mem?.current?.state ?? S.NONE,
      direction: mem?.current?.direction ?? null,
      current: mem?.current ?? null,
      warnings: { ...warningSummary(mem?.warnings || [], []), heldFromMemory: true },
      newEvents: [],
      recentEvents: (mem?.events || []).slice(-PUBLISHED_EVENTS_MAX),
    };
  }

  const contract = normalizeEsContract(bars5m.contract);
  const st = {
    current: mem?.current ? structuredClone(mem.current) : null, // never mutate the prior memory
    warnings: mem?.warnings || [],
    cleared: [],
    history: [],
  };
  let lastProcessed = toMs(mem?.lastProcessedBarTime);
  let contractChange = mem?.contractChange ?? null;
  const contractEvents = [];

  // Contract change: the active squeeze and its warnings are cleared (prices
  // are never mixed). The event log is kept, tagged by contract.
  if (mem?.contract && mem.contract !== contract) {
    if (st.current) {
      const e = {
        id: `${st.current.id}:${S.ENDED}:CONTRACT_CHANGE`, squeezeId: st.current.id, direction: st.current.direction,
        from: st.current.state, to: S.ENDED, reasons: [{ reason: END_REASONS.CONTRACT_CHANGE, from: mem.contract, to: contract }],
        barTime: null, barCloseTime: null, contract: mem.contract, live: true, detectedAt: iso(Number(now)), warning: null,
      };
      contractEvents.push(e);
      st.history.push({ ...st.current, state: S.ENDED, endedBarTime: null, endReason: END_REASONS.CONTRACT_CHANGE });
      st.current = null;
    }
    for (const w of st.warnings) st.cleared.push({ ...w, clearedBarTime: null, clearReason: "CONTRACT_CHANGE" });
    st.warnings = [];
    lastProcessed = NaN;
    contractChange = { from: mem.contract, to: contract, at: iso(Number(now)) };
  }

  const bars = finishedBars(bars5m.bars, "5m", now).filter((b) => fin(b.high) && fin(b.low));
  const sessionStart = globexSessionStartMs(now);
  const h1 = h1BarsFor(bars1h, contract, sessionStart, now);
  const from = Number.isFinite(lastProcessed) ? Math.max(sessionStart, lastProcessed + BAR_MS) : sessionStart;
  const liveFrom = Number(now) - LIVE_BAR_MAX_AGE_MS;
  const index = new Map(bars.map((b, k) => [iso(b.time), k]));
  const sessionOf = new Map();
  const ctx = {
    bars, contract, now: Number(now), st, submicro, zoneGate, engine18, participation,
    bars1h: h1.bars,
    tods: bars.map((b) => etMinuteOfDay(b.time)),
    traps: trapsByBar(levelsTraps, contract),
    ignoredTrapsAgainstMove: [], // #856: logged for the Tracker
    events: [...contractEvents],
    normal: { available: false, reason: "NOT_COMPUTED", pts: null, samples: 0 },
    idxOf: (t) => index.get(t),
    sessionStartOf: (k) => {
      if (!sessionOf.has(k)) sessionOf.set(k, globexSessionStartMs(bars[k].time));
      return sessionOf.get(k);
    },
    live: (k) => bars[k].time + BAR_MS >= liveFrom,
    inZone: (k) => (bars[k].time + BAR_MS >= liveFrom && zoneGate?.available ? zoneGate.inZone === true : null),
    zoneIds: (zoneGate?.zones || []).map((z) => z.id),
  };

  // A remembered squeeze whose start bar is no longer in the loaded bars (long
  // outage) cannot be measured: it goes to history as SQUEEZE_BARS_NOT_LOADED.
  if (st.current && ctx.idxOf(st.current.baseBarTime) === undefined) {
    st.history.push({ ...st.current, state: S.ENDED, endedBarTime: null, endReason: "SQUEEZE_BARS_NOT_LOADED" });
    st.current = null;
  }

  let processed = 0;
  for (let i = 0; i < bars.length; i += 1) {
    if (bars[i].time < from) continue;
    processBar(ctx, i);
    lastProcessed = bars[i].time;
    processed += 1;
  }

  const latest = bars.at(-1) || null;
  const newEvents = ctx.events;
  const allEvents = [...(mem?.events || []), ...newEvents];
  const forContract = allEvents.filter((e) => e.contract === contract);
  const history = [...(mem?.history || []), ...st.history].slice(-HISTORY_MAX);
  const last = history.at(-1) || null;
  const endedOnLatest = last && latest && last.endedBarTime === iso(latest.time);
  const latestNormal = latest ? normalRangeAt(bars, ctx.tods, bars.length - 1) : null;

  return {
    ...base,
    available: true,
    reason: null,
    stale: fresh.staleReason !== null,
    staleReason: fresh.staleReason,
    contract,
    contractChange,
    freshness: {
      es5mStatus: fresh.status,
      lastFinishedBarTime: latest ? iso(latest.time) : null,
      lastProcessedBarTime: Number.isFinite(lastProcessed) ? iso(lastProcessed) : null,
      barsProcessedThisBuild: processed,
    },
    // The card's state: the live squeeze, or FAILED / ENDED on the bar it ended.
    state: st.current ? st.current.state : endedOnLatest ? last.state : S.NONE,
    direction: st.current ? st.current.direction : endedOnLatest ? last.direction : null,
    current: st.current,
    // Proof for the latest finished bar against the live squeeze (evidence only).
    engine18Proof: st.current && latest ? engine18ProofForBar(engine18, latest.time, contract, st.current.direction) : null,
    last,
    sources: {
      baseline: latestNormal,
      engine25: latest
        ? participationAt(participation, { barCloseMs: latest.time + BAR_MS, now, direction: st.current?.direction ?? null, live: ctx.live(bars.length - 1) })
        : { available: false, reason: "NO_FINISHED_5M_BARS" },
      engine18: summarizeEngine18ForCard(engine18, contract, latest ? latest.time + BAR_MS : null),
      levelsTraps: ctx.traps.available
        ? { available: true, trapBarsSeen: ctx.traps.map.size }
        : { available: false, reason: levelsTraps?.reason ?? levelsTraps?.unavailableReason ?? "NOT_LOADED" },
      // #848: same 24-trading-hour window as Levels & Traps (swing prices are on that card).
      h1Swings: (({ swings, ...w }) => w)(h1SwingsSource(h1, latest ? latest.time + BAR_MS : NaN)),
      zoneGate: zoneGate?.available
        ? { available: true, inZone: zoneGate.inZone, zoneIds: ctx.zoneIds, asOf: zoneGate.asOf ?? null }
        : { available: false, reason: zoneGate?.reason ?? "NOT_LOADED", inZone: null },
    },
    warnings: warningSummary(st.warnings, st.cleared),
    // #856: traps against the squeeze that did not count for AT_RISK because
    // they pointed against the ES Active Move (this build's bars).
    ignoredTrapsAgainstMove: ctx.ignoredTrapsAgainstMove,
    historyThisBuild: st.history,
    newEvents,
    recentEvents: forContract.slice(-PUBLISHED_EVENTS_MAX),
    sessionCounts: sessionCounts(forContract, sessionStart),
  };
}

// What is kept between builds (own state file), from this build's card and
// the prior memory. Never from the published output.
export function squeezeMemoryFromCard(card, priorMemory = null) {
  if (!card || card.schema !== ENGINE29_V2_SQUEEZE_SCHEMA || card.available !== true) return null;
  const mem = priorMemory?.schema === ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA ? priorMemory : null;
  const seen = new Set();
  const events = [...(mem?.events || []), ...(card.newEvents || [])].filter((e) => !seen.has(e.id) && seen.add(e.id));
  return {
    schema: ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA,
    savedAt: card.evaluatedAt,
    contract: card.contract,
    contractChange: card.contractChange ?? null,
    lastProcessedBarTime: card.freshness?.lastProcessedBarTime ?? null,
    current: card.current ?? null,
    warnings: card.warnings?.active || [],
    recentlyCleared: [...(mem?.recentlyCleared || []), ...(card.warnings?.clearedThisBuild || [])].slice(-RECENTLY_CLEARED_MAX),
    history: [...(mem?.history || []), ...(card.historyThisBuild || [])].slice(-HISTORY_MAX),
    events: events.slice(-EVENT_LOG_MAX),
  };
}

export default resolveEngine29Squeeze;
