// Engine 29 v3 — ES Active Move, SHADOW ONLY (issue #937).
//
// Built from scratch from the owner-approved rule sheet
// docs/engine29/rules/ES_ACTIVE_MOVE_V3.md (Dec 16 2026, 13:22 AZ). The sheet
// is the source of truth; every rule below names the sheet line it comes from.
// It does NOT use the old Active Move card, the 30m Parent
// (resolveDirectionalMoveParent), the range detector or the v1 tactical
// character. Shared generic helpers only: finished-bar filter, Globex session
// clock, round-number step.
//
// One box, owned only by this card. Decisions on finished 10m candles;
// finished 30m candles confirm. Finished bars only, no lookahead: a bar is
// read only once it has finished at `now`, and a 30m bar is applied only at
// its own close. Evidence only: never buy / sell / long / short / GO.
//
// Memory (own state file, activeMoveV3Store.js) keeps the machine between
// builds. The machine restarts at every Globex session (rule 8, "first box of
// a session"), so with no usable memory the card replays the session's
// finished bars and gets the same answer (labelled `recovery`).

import { finishedBars, missingSessionSlots, ENGINE29_TIMEFRAME_MS } from "../v2/finishedBars.js";
import { globexSessionStartMs } from "../v2/recentLevels.js";
import { ROUND_NUMBER_STEP, ROUND_NUMBER_NEAR_PTS } from "../v2/roundNumber.js";
import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";

export const ENGINE29_ACTIVE_MOVE_V3_SCHEMA = "engine29.vnext.activeMoveV3.v1";
export const ENGINE29_ACTIVE_MOVE_V3_MEMORY_SCHEMA = "engine29.vnext.activeMoveV3.memory.v1";

const M10 = ENGINE29_TIMEFRAME_MS["10m"];
const M30 = ENGINE29_TIMEFRAME_MS["30m"];

// Every number on the card. Sheet = written in the owner's rule sheet;
// GUESS = not on the sheet, to be tested (rulebook Part 4).
export const ACTIVE_MOVE_V3_CONSTANTS = Object.freeze({
  BOX_CANDLES: 4, // sheet: "4 finished 10m candles in a row overlap"
  BOX_MAX_WIDTH_MULT: 2, // sheet: "no wider than 2 x a normal 30m candle"
  NORMAL_30M_BARS: 24, // sheet: "average high - low of the last 24 finished 30m candles"
  FADE_GIVEBACK_FRAC: 0.5, // sheet: "gave back more than half of its points (box edge -> best)"
  FAILED_SHOW_10M_BARS: 3, // sheet: "Shown for 30 minutes (3 finished 10m candles)"
  BREAKOUT_MIN_PTS: 2, // sheet (owner Dec 22 2026): breakout close must be at least 2 pts past the edge ...
  BREAKOUT_BOX_FRAC: 0.1, // ... or 10% of the box width past the edge, whichever is bigger
  ROUND_NUMBER_STEP, // sheet: "any 100-level"
  ROUND_NUMBER_NEAR_PTS, // sheet: "inside it or within 15 pts"
  NO_DATA_MISSING_10M_BARS: 2, // GUESS: NO_DATA once 2 finished 10m bars that should exist (Globex hours) are missing
  TRANSITIONS_KEPT: 300, // memory size cap (display only)
});

// Sheet: states and colours.
export const ACTIVE_MOVE_V3_STATES = Object.freeze({
  NO_BOX_YET: "NO_BOX_YET",
  NEGOTIATING: "NEGOTIATING",
  BREAKOUT_UP: "BREAKOUT_UP",
  BREAKOUT_DOWN: "BREAKOUT_DOWN",
  TRENDING_UP: "TRENDING_UP",
  TRENDING_DOWN: "TRENDING_DOWN",
  FADING: "FADING",
  FAILED_BREAKOUT: "FAILED_BREAKOUT",
  CLOSED: "CLOSED",
  NO_DATA: "NO_DATA",
});
const S = ACTIVE_MOVE_V3_STATES;

export const ACTIVE_MOVE_V3_COLOURS = Object.freeze({
  NO_BOX_YET: "gray",
  NEGOTIATING: "yellow",
  BREAKOUT_UP: "green",
  BREAKOUT_DOWN: "red",
  TRENDING_UP: "green",
  TRENDING_DOWN: "red",
  FADING: "yellow",
  FAILED_BREAKOUT: "yellow",
  CLOSED: "gray",
  NO_DATA: "gray",
});

// Order in which the sheet's arrows are checked on one finished 10m candle.
// At most one 10m arrow per candle; then a 30m candle that closed at the same
// time may apply arrow 2 (the sheet does not say; see "Open questions").
export const ACTIVE_MOVE_V3_EVALUATION_ORDER = Object.freeze({
  NO_BOX_YET: ["8 box forms"],
  NEGOTIATING: ["1 close past the edge by the margin"],
  BREAKOUT: ["3 close back inside", "6 new box", "5 fading", "then 2 on a 30m close"],
  TRENDING: ["6 new box", "5 fading"],
  FADING: ["6 new box", "9 close past the other edge", "7 new best close"],
  FAILED_BREAKOUT: ["9 close past the other edge", "4 after 3 finished 10m candles"],
});

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const q4 = (x) => Math.round(x * 4) / 4;
const iso = (ms) => (fin(ms) ? new Date(ms).toISOString() : null);
const toMs = (x) => (x == null ? NaN : typeof x === "number" ? x : Date.parse(x));

const isUp = (st) => st === S.BREAKOUT_UP || st === S.TRENDING_UP;
const isDown = (st) => st === S.BREAKOUT_DOWN || st === S.TRENDING_DOWN;
const isBreakout = (st) => st === S.BREAKOUT_UP || st === S.BREAKOUT_DOWN;
const isTrending = (st) => st === S.TRENDING_UP || st === S.TRENDING_DOWN;

// ---- pure rule pieces (each traceable to the sheet) ----------------------

/** Sheet: "a normal 30m candle is the average high - low of the last 24 finished 30m candles". */
export function normal30mRange(bars30m, atMs, n = ACTIVE_MOVE_V3_CONSTANTS.NORMAL_30M_BARS) {
  const done = bars30m.filter((b) => b.time + M30 <= atMs && fin(b.high) && fin(b.low));
  if (done.length < n) return null;
  const last = done.slice(-n);
  return last.reduce((s, b) => s + (b.high - b.low), 0) / n;
}

/**
 * Sheet: the box forms when 4 finished 10m candles in a row overlap (each
 * candle's range overlaps the common range of the others) and the whole
 * range is no wider than 2 x a normal 30m candle. "Each overlaps the common
 * range of the others" holds exactly when all four share a price:
 * max(lows) <= min(highs). Returns the box or null.
 */
export function tryFormBox(candles, normal30m) {
  const C = ACTIVE_MOVE_V3_CONSTANTS;
  if (candles.length !== C.BOX_CANDLES || !fin(normal30m)) return null;
  if (!candles.every((b) => fin(b.high) && fin(b.low))) return null;
  const high = Math.max(...candles.map((b) => b.high));
  const low = Math.min(...candles.map((b) => b.low));
  const commonLow = Math.max(...candles.map((b) => b.low));
  const commonHigh = Math.min(...candles.map((b) => b.high));
  if (commonLow > commonHigh) return null;
  const width = q4(high - low);
  const widthLimit = C.BOX_MAX_WIDTH_MULT * normal30m;
  if (width > widthLimit) return null;
  const last = candles.at(-1);
  return {
    high,
    low,
    width,
    normal30mRange: Math.round(normal30m * 100) / 100,
    widthLimit: Math.round(widthLimit * 100) / 100,
    formedAt: iso(last.time + M10),
    formedFromBars: candles.map((b) => iso(b.time)),
    rejections: { high: 0, low: 0, highAt: [], lowAt: [] },
  };
}

/** Sheet: "any 100-level inside it or within 15 pts". */
export function roundNumbersNearBox(box) {
  if (!box || !fin(box.high) || !fin(box.low)) return [];
  const out = [];
  const from = Math.ceil((box.low - ROUND_NUMBER_NEAR_PTS) / ROUND_NUMBER_STEP) * ROUND_NUMBER_STEP;
  for (let l = from; l <= box.high + ROUND_NUMBER_NEAR_PTS; l += ROUND_NUMBER_STEP) {
    const inside = l >= box.low && l <= box.high;
    const away = inside ? 0 : q4(l > box.high ? l - box.high : box.low - l);
    out.push({ level: l, inBox: inside, ptsOutside: away, label: `${l.toLocaleString("en-US")} round number` });
  }
  return out;
}

const closeSide = (close, box) => (close > box.high ? "UP" : close < box.low ? "DOWN" : "INSIDE");

// Arrow 1 (owner Dec 22 2026): a breakout needs the 10m close at least
// max(2 pts, 10% of the box width) past the edge. A close outside but closer
// than that keeps NEGOTIATING (the box does not move).
export function breakoutMarginPts(box) {
  const C = ACTIVE_MOVE_V3_CONSTANTS;
  return Math.max(C.BREAKOUT_MIN_PTS, C.BREAKOUT_BOX_FRAC * (box.high - box.low));
}
const breakoutSide = (close, box) => {
  const m = breakoutMarginPts(box);
  return close >= box.high + m ? "UP" : close <= box.low - m ? "DOWN" : null;
};

// ---- the machine ---------------------------------------------------------

function emptyMachine(sessionStart) {
  return {
    sessionStart: iso(sessionStart),
    state: S.NO_BOX_YET,
    since: iso(sessionStart),
    box: null,
    move: null,
    failed: null,
    lastClose: null,
    last10mBarTime: null,
    last30mCloseTime: null,
  };
}

function transition(m, log, { to, rule, at, timeframe, bar, detail = null }) {
  const from = m.state;
  m.state = to;
  m.since = iso(at);
  log.push({
    at: iso(at),
    from,
    to,
    rule,
    timeframe,
    barTime: iso(bar.time),
    close: bar.close,
    box: m.box ? { high: m.box.high, low: m.box.low } : null,
    detail,
  });
}

// The 4 candles ending at index i, in a row, inside the session and (for
// arrow 6) all after the breakout candle.
function lastFour(bars10, i, sessionStart, afterBarTime = null) {
  const n = ACTIVE_MOVE_V3_CONSTANTS.BOX_CANDLES;
  if (i + 1 < n) return null;
  const c = bars10.slice(i + 1 - n, i + 1);
  if (c[0].time < sessionStart) return null;
  if (afterBarTime != null && c[0].time <= afterBarTime) return null;
  return c;
}

function newBoxAt(bars10, i, bars30m, sessionStart, afterBarTime) {
  const candles = lastFour(bars10, i, sessionStart, afterBarTime);
  if (!candles) return null;
  const closeAt = bars10[i].time + M10;
  return tryFormBox(candles, normal30mRange(bars30m, closeAt));
}

function startMove(m, dir, bar, at) {
  const edge = dir === "UP" ? m.box.high : m.box.low;
  m.move = {
    direction: dir,
    edge,
    best: dir === "UP" ? bar.high : bar.low,
    bestAt: iso(bar.time),
    breakoutBarTime: iso(bar.time),
    breakoutAt: iso(at),
    confirmedAt: null,
    fadingAt: null,
  };
}

function updateBest(move, bar) {
  if (move.direction === "UP" ? bar.high > move.best : bar.low < move.best) {
    move.best = move.direction === "UP" ? bar.high : bar.low;
    move.bestAt = iso(bar.time);
  }
}

// Sheet arrow 5: more than half of (box edge -> best) given back, on a finished 10m close.
function gaveBackMoreThanHalf(move, close) {
  const pts = move.direction === "UP" ? move.best - move.edge : move.edge - move.best;
  const back = move.direction === "UP" ? move.best - close : close - move.best;
  return pts > 0 && back > ACTIVE_MOVE_V3_CONSTANTS.FADE_GIVEBACK_FRAC * pts;
}

/** One finished 10m candle through the machine (at most one 10m arrow). */
function step10m(m, log, bars10, i, bars30m, sessionStart) {
  const bar = bars10[i];
  const at = bar.time + M10;
  const C = ACTIVE_MOVE_V3_CONSTANTS;
  m.last10mBarTime = iso(bar.time);
  m.lastClose = bar.close;

  if (m.state === S.NO_BOX_YET) {
    // Arrow 8: never guess a box.
    const box = newBoxAt(bars10, i, bars30m, sessionStart, null);
    if (box) {
      m.box = box;
      transition(m, log, { to: S.NEGOTIATING, rule: 8, at, timeframe: "10m", bar, detail: "FIRST_BOX_OF_SESSION" });
    }
    return;
  }

  if (m.state === S.NEGOTIATING || m.state === S.FAILED_BREAKOUT) {
    // Sheet: a wick outside that closes back inside is a REJECTION (counted); the box never moves.
    if (closeSide(bar.close, m.box) === "INSIDE") {
      if (bar.high > m.box.high) { m.box.rejections.high += 1; m.box.rejections.highAt.push(iso(bar.time)); }
      if (bar.low < m.box.low) { m.box.rejections.low += 1; m.box.rejections.lowAt.push(iso(bar.time)); }
    }
  }

  if (m.state === S.NEGOTIATING) {
    // Arrow 1: close past the edge by the breakout margin.
    const side = breakoutSide(bar.close, m.box);
    if (side) {
      startMove(m, side, bar, at);
      transition(m, log, { to: side === "UP" ? S.BREAKOUT_UP : S.BREAKOUT_DOWN, rule: 1, at, timeframe: "10m", bar });
    }
    return;
  }

  if (m.state === S.FAILED_BREAKOUT) {
    // Arrow 9 (owner Dec 22 2026): a close past the OTHER edge by the margin.
    const other = m.failed.direction === "UP" ? "DOWN" : "UP";
    if (breakoutSide(bar.close, m.box) === other) {
      const detail = { reversedFrom: S.FAILED_BREAKOUT, failedDirection: m.failed.direction };
      m.failed = null;
      startMove(m, other, bar, at);
      transition(m, log, { to: other === "UP" ? S.BREAKOUT_UP : S.BREAKOUT_DOWN, rule: 9, at, timeframe: "10m", bar, detail });
      return;
    }
    // Arrow 4: 30 minutes (3 finished 10m candles) after the failure.
    m.failed.candlesSince += 1;
    if (closeSide(bar.close, m.box) !== "INSIDE") m.failed.closesOutside += 1;
    if (m.failed.candlesSince >= C.FAILED_SHOW_10M_BARS) {
      const detail = m.failed.closesOutside ? `CLOSES_OUTSIDE_DURING_FAILED=${m.failed.closesOutside}` : null;
      m.failed = null;
      transition(m, log, { to: S.NEGOTIATING, rule: 4, at, timeframe: "10m", bar, detail });
    }
    return;
  }

  // In a move: BREAKOUT_x, TRENDING_x or FADING.
  const move = m.move;
  const afterBreakout = toMs(move.breakoutBarTime);

  if (isBreakout(m.state) && closeSide(bar.close, m.box) === "INSIDE") {
    // Arrow 3: the box is kept.
    m.failed = { at: iso(at), direction: move.direction, best: move.best, candlesSince: 0, closesOutside: 0 };
    m.move = null;
    transition(m, log, { to: S.FAILED_BREAKOUT, rule: 3, at, timeframe: "10m", bar });
    return;
  }

  // Arrow 6: a new box replaces the box (4 candles after the breakout candle).
  const box = newBoxAt(bars10, i, bars30m, sessionStart, afterBreakout);
  if (box) {
    const ended = { direction: move.direction, edge: move.edge, best: move.best, bestAt: move.bestAt };
    m.box = box;
    m.move = null;
    transition(m, log, { to: S.NEGOTIATING, rule: 6, at, timeframe: "10m", bar, detail: { newBox: true, endedMove: ended } });
    return;
  }

  if (m.state === S.FADING) {
    // Arrow 9 (owner Dec 22 2026): a close past the OTHER edge of the box by the margin.
    const other = move.direction === "UP" ? "DOWN" : "UP";
    if (breakoutSide(bar.close, m.box) === other) {
      const detail = { reversedFrom: S.FADING, endedMove: { direction: move.direction, edge: move.edge, best: move.best, bestAt: move.bestAt } };
      startMove(m, other, bar, at);
      transition(m, log, { to: other === "UP" ? S.BREAKOUT_UP : S.BREAKOUT_DOWN, rule: 9, at, timeframe: "10m", bar, detail });
      return;
    }
    // Arrow 7: a finished 10m close beyond the old best.
    const beyond = move.direction === "UP" ? bar.close > move.best : bar.close < move.best;
    updateBest(move, bar);
    if (beyond) {
      move.fadingAt = null;
      transition(m, log, { to: move.direction === "UP" ? S.TRENDING_UP : S.TRENDING_DOWN, rule: 7, at, timeframe: "10m", bar });
    }
    return;
  }

  // BREAKOUT_x or TRENDING_x: arrow 5.
  updateBest(move, bar);
  if (gaveBackMoreThanHalf(move, bar.close)) {
    move.fadingAt = iso(at);
    move.fadedFrom = m.state;
    transition(m, log, { to: S.FADING, rule: 5, at, timeframe: "10m", bar });
  }
}

/** A finished 30m candle (applied at its own close). Arrow 2 only. */
function step30m(m, log, bar30) {
  const at = bar30.time + M30;
  m.last30mCloseTime = iso(at);
  if (!isBreakout(m.state) || !m.move) return;
  if (closeSide(bar30.close, m.box) === m.move.direction) {
    m.move.confirmedAt = iso(at);
    transition(m, log, { to: m.move.direction === "UP" ? S.TRENDING_UP : S.TRENDING_DOWN, rule: 2, at, timeframe: "30m", bar: bar30 });
  }
}

/**
 * Run the machine over finished bars from `machine` (or from the session
 * start) up to `now`. Pure. Returns { machine, transitions } where
 * `transitions` are the new ones.
 */
export function runActiveMoveV3Machine({ machine = null, bars10m = [], bars30m = [], sessionStart, now }) {
  const m = machine ? JSON.parse(JSON.stringify(machine)) : emptyMachine(sessionStart);
  const log = [];
  const ten = finishedBars(bars10m, "10m", now);
  const thirty = finishedBars(bars30m, "30m", now);
  const from10 = fin(toMs(m.last10mBarTime)) ? toMs(m.last10mBarTime) : -Infinity;
  let last30Close = fin(toMs(m.last30mCloseTime)) ? toMs(m.last30mCloseTime) : sessionStart;
  for (let i = 0; i < ten.length; i += 1) {
    const bar = ten[i];
    if (bar.time < sessionStart || bar.time <= from10) continue;
    const at = bar.time + M10;
    step10m(m, log, ten, i, thirty, sessionStart);
    for (const b30 of thirty) {
      const c = b30.time + M30;
      if (c > last30Close && c <= at) { step30m(m, log, b30); last30Close = c; }
    }
  }
  return { machine: m, transitions: log };
}

// ---- memory --------------------------------------------------------------

function usableMemory(prior, { contract, sessionStart, now }) {
  if (!prior || prior.schema !== ENGINE29_ACTIVE_MOVE_V3_MEMORY_SCHEMA) return { ok: false, reason: "NO_MEMORY" };
  if (prior.contract !== contract) return { ok: false, reason: "CONTRACT_CHANGED" };
  if (toMs(prior.machine?.sessionStart) !== sessionStart) return { ok: false, reason: "NEW_SESSION" };
  const last = toMs(prior.machine?.last10mBarTime);
  if (fin(last) && last + M10 > now) return { ok: false, reason: "MEMORY_FROM_THE_FUTURE" };
  return { ok: true, reason: null };
}

// The memory rides on the card as a NON-enumerable property: the job saves
// it, JSON (the published output) never contains it.
function withMemory(card, memory) {
  Object.defineProperty(card, "_memory", { value: memory, enumerable: false });
  return card;
}

export function activeMoveV3MemoryFromCard(card) {
  if (!card || card.schema !== ENGINE29_ACTIVE_MOVE_V3_SCHEMA || !card._memory) return null;
  return card._memory;
}

// ---- card ----------------------------------------------------------------

const fmt = (x) => (fin(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "?");
const signed = (x) => (fin(x) ? `${x >= 0 ? "+" : ""}${fmt(q4(x))}` : "?");

function moveView(move, lastClose) {
  if (!move) return null;
  const up = move.direction === "UP";
  const pointsBest = q4(up ? move.best - move.edge : move.edge - move.best);
  const pointsNow = fin(lastClose) ? q4(up ? lastClose - move.edge : move.edge - lastClose) : null;
  return {
    direction: move.direction,
    boxEdge: move.edge,
    best: move.best,
    bestBarTime: move.bestAt,
    pointsFromEdgeToBest: pointsBest,
    pointsNow,
    halfGivebackLevel: q4(up ? move.best - pointsBest / 2 : move.best + pointsBest / 2),
    breakoutAt: move.breakoutAt,
    breakoutBarTime: move.breakoutBarTime,
    confirmedBy30mAt: move.confirmedAt,
    fadingSince: move.fadingAt,
  };
}

function labelFor(state, { box, move, failed }) {
  const boxTxt = box ? `${fmt(box.low)}–${fmt(box.high)}` : "";
  switch (state) {
    case S.NEGOTIATING: {
      const rn = roundNumbersNearBox(box)[0];
      return `NEGOTIATING — box ${boxTxt}; rejections top ${box.rejections.high} / bottom ${box.rejections.low}${rn ? `; ${rn.label}` : ""}`;
    }
    case S.BREAKOUT_UP:
    case S.BREAKOUT_DOWN:
      return `${state === S.BREAKOUT_UP ? "BREAKOUT UP" : "BREAKOUT DOWN"} — 10m closed ${state === S.BREAKOUT_UP ? "above" : "below"} the box ${boxTxt}; not confirmed yet`;
    case S.TRENDING_UP:
    case S.TRENDING_DOWN:
      return `${state === S.TRENDING_UP ? "TRENDING UP" : "TRENDING DOWN"} — best ${fmt(move.best)} (${signed(move.pointsFromEdgeToBest)} from ${fmt(move.boxEdge)}), now ${signed(move.pointsNow)}`;
    case S.FADING:
      return `FADING — gave back more than half (best ${fmt(move.best)}, ${signed(move.pointsFromEdgeToBest)} from ${fmt(move.boxEdge)}; now ${signed(move.pointsNow)})`;
    case S.FAILED_BREAKOUT:
      return `FAILED BREAKOUT — ${failed?.direction === "UP" ? "up" : "down"} break closed back inside the box ${boxTxt}`;
    case S.NO_BOX_YET:
      return "NO BOX YET — waiting for 4 overlapping 10m candles";
    case S.CLOSED:
      return "CLOSED — ES market closed";
    default:
      return "NO DATA";
  }
}

/**
 * Build the ES Active Move v3 card. Pure (no I/O): bars and memory in, card
 * out. The memory to save is on the card's non-enumerable `_memory`
 * (activeMoveV3MemoryFromCard); it is never published.
 */
export function resolveEngine29EsActiveMoveV3({
  bars10m = [],
  bars30m = [],
  contract = null,
  now = Date.now(),
  priorMemory = null,
  sessionOpen = isEsGlobexSessionOpen,
} = {}) {
  const nowMs = Number(now);
  const C = ACTIVE_MOVE_V3_CONSTANTS;
  const base = {
    schema: ENGINE29_ACTIVE_MOVE_V3_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    ruleSheet: "docs/engine29/rules/ES_ACTIVE_MOVE_V3.md",
    asOf: iso(nowMs),
    contract: contract || null,
    constants: C,
  };
  const open = (() => {
    const r = sessionOpen(nowMs);
    return r === true || (r && typeof r === "object" && r.open === true);
  })();
  const ten = finishedBars(bars10m, "10m", nowMs);
  const thirty = finishedBars(bars30m, "30m", nowMs);
  const lastBar = ten.at(-1) || null;

  if (!contract || !lastBar) {
    return withMemory({
      ...base,
      available: true,
      state: open ? S.NO_DATA : S.CLOSED,
      colour: ACTIVE_MOVE_V3_COLOURS[open ? S.NO_DATA : S.CLOSED],
      label: labelFor(open ? S.NO_DATA : S.CLOSED, {}),
      reason: !contract ? "CONTRACT_UNKNOWN" : "NO_FINISHED_10M_BARS",
      box: null, move: null, failed: null, transitions: [],
    }, priorMemory || null); // hold memory exactly: nothing was observed
  }

  // The session the machine runs in: the current one while Globex is open,
  // else the session of the last finished bar (shown as CLOSED).
  const sessionStart = globexSessionStartMs(open ? nowMs : lastBar.time);
  const mem = usableMemory(priorMemory, { contract, sessionStart, now: nowMs });
  const { machine, transitions: fresh } = runActiveMoveV3Machine({
    machine: mem.ok ? priorMemory.machine : null,
    bars10m: ten,
    bars30m: thirty,
    sessionStart,
    now: nowMs,
  });
  const kept = mem.ok ? priorMemory.transitions || [] : [];
  const transitions = [...kept, ...fresh].slice(-C.TRANSITIONS_KEPT);

  const missing = missingSessionSlots(lastBar.time, nowMs, "10m", sessionOpen);
  const stale = open && fin(missing) && missing >= C.NO_DATA_MISSING_10M_BARS;
  const state = !open ? S.CLOSED : stale ? S.NO_DATA : machine.state;

  const box = machine.box
    ? {
      high: machine.box.high,
      low: machine.box.low,
      width: machine.box.width,
      normal30mRange: machine.box.normal30mRange,
      widthLimit: machine.box.widthLimit,
      formedAt: machine.box.formedAt,
      formedFromBars: machine.box.formedFromBars,
      heldMinutes: Math.max(0, Math.round((lastBar.time + M10 - toMs(machine.box.formedAt)) / 60000)),
      rejections: { high: machine.box.rejections.high, low: machine.box.rejections.low, highAt: machine.box.rejections.highAt.slice(-10), lowAt: machine.box.rejections.lowAt.slice(-10) },
      roundNumbers: roundNumbersNearBox(machine.box),
    }
    : null;
  const move = moveView(machine.move, machine.lastClose);
  const failed = machine.failed
    ? { at: machine.failed.at, direction: machine.failed.direction, best: machine.failed.best,
      tenMinuteCandlesSince: machine.failed.candlesSince, showUntilCandles: C.FAILED_SHOW_10M_BARS }
    : null;

  return withMemory({
    ...base,
    available: true,
    state,
    colour: ACTIVE_MOVE_V3_COLOURS[state],
    label: labelFor(state, { box, move, failed }),
    // The machine state behind CLOSED / NO_DATA (never shown as new).
    machineState: machine.state,
    machineSince: machine.since,
    reason: !open ? "GLOBEX_CLOSED" : stale ? "STALE_10M_BARS" : null,
    session: { start: machine.sessionStart },
    lastFinished10mBar: iso(lastBar.time),
    lastFinished30mClose: machine.last30mCloseTime,
    lastClose: machine.lastClose,
    missing10mBars: missing,
    recovery: mem.ok ? null : { rebuiltFromSessionBars: true, why: mem.reason },
    box,
    move,
    failed,
    transitions: transitions.filter((t) => toMs(t.at) >= sessionStart),
  }, {
    schema: ENGINE29_ACTIVE_MOVE_V3_MEMORY_SCHEMA,
    contract,
    savedAt: iso(nowMs),
    machine,
    transitions,
  });
}

export default resolveEngine29EsActiveMoveV3;
