// Gear Coach — intraday gear test (owner-locked Dec 9 2026). RESEARCH ONLY (pure, no I/O).
//
// The master gear and the meter formula are never changed. This file only blends the existing light
// scores (copied formulas in meterLights.core.js) with different weights and bands, point in time.
//
// Point in time: at each 10m bar close T, a light uses only bars of its timeframe that completed at or
// before T (bar open time + timeframe length <= T), the last 260 of them (live meter limit, min 60).

import { computeTimeframeMeter, weightedMaster, TF_CONFIG } from "./meterLights.core.js";

export const TF_SEC = { "10m": 600, "30m": 1800, "1h": 3600, "4h": 14400 };
// A daily bar stamped D 00:00Z is treated as complete at D 22:00Z (ES cash-session settle + margin).
export const DAILY_COMPLETE_OFFSET_SEC = 22 * 3600;
export const LIGHT_LIMIT = 260;

export function completeAt(tf, barTimeSec) {
  if (tf === "1d") return barTimeSec + DAILY_COMPLETE_OFFSET_SEC;
  return barTimeSec + TF_SEC[tf];
}

// ---------------- blends and bands ----------------

/** Candidate intraday gears (weights by light) + the live master as benchmark. */
export const CANDIDATES = [
  { id: "G1", label: "10m only", weights: { "10m": 1 } },
  { id: "G2", label: "10m 50 / 30m 50", weights: { "10m": 0.5, "30m": 0.5 } },
  { id: "G3", label: "10m 60 / 30m 40", weights: { "10m": 0.6, "30m": 0.4 } },
  { id: "G4", label: "10m 40 / 30m 40 / 1H 20", weights: { "10m": 0.4, "30m": 0.4, "1h": 0.2 } },
  { id: "G5", label: "10m 50 / 30m 30 / 1H 20", weights: { "10m": 0.5, "30m": 0.3, "1h": 0.2 } },
  { id: "MASTER", label: "Live master 10/15/25/30/20 (benchmark)", weights: null },
];

export const GEARS = ["R", "N", "1", "2", "3", "4", "TURBO"];

/**
 * Band sets. Each is the list of lower bounds for N, 1, 2, 3, 4, TURBO (R is everything below N).
 *  A  = the live master gear bands (R < 50, N 50-61.99, 1-4 in 7-pt steps, TURBO 90+).
 *  B  = tighter: R < 47, N 47-54.99, 1-4 in 6-pt steps from 55, TURBO 79+.
 */
export const BAND_SETS = {
  A: { id: "A", label: "master bands (R<50, N 50-62, 7-pt steps, TURBO 90)", lows: [50, 62, 69, 76, 83, 90] },
  B: { id: "B", label: "tight bands (R<47, N 47-55, 6-pt steps, TURBO 79)", lows: [47, 55, 61, 67, 73, 79] },
};

/** Score -> gear index (0 = R ... 6 = TURBO). null score -> null. */
export function gearIndex(score, bandSet = BAND_SETS.A) {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) return null;
  const s = Number(score);
  let g = 0;
  for (let i = 0; i < bandSet.lows.length; i += 1) if (s >= bandSet.lows[i]) g = i + 1;
  return g;
}

export const gearName = (idx) => (idx === null || idx === undefined ? "-" : GEARS[idx]);

/** Weighted blend of light scores (renormalised over lights present, like the live master). */
export function blendScore(lights, weights) {
  if (!weights) return weightedMaster(lights);
  let sum = 0;
  let wsum = 0;
  for (const [tf, w] of Object.entries(weights)) {
    const s = lights[tf]?.score;
    if (!Number.isFinite(s)) continue;
    sum += s * w;
    wsum += w;
  }
  return wsum > 0 ? sum / wsum : null;
}

// ---------------- point-in-time light timeline ----------------

/**
 * barsByTf: { "10m": [...], "30m": [...], "1h": [...], "4h": [...], "1d": [...] } ascending, {time(sec),open,high,low,close,volume}.
 * Returns rows [{ t, lights: { tf: { score, state } }, warm: { tf: barCount } }] for every 10m bar close t in [fromSec, toSec].
 * A light is recomputed only when a new bar of its timeframe completes (same result otherwise).
 */
export function buildLightTimeline(barsByTf, { fromSec, toSec, tfs = Object.keys(TF_CONFIG) } = {}) {
  const ten = (barsByTf["10m"] || []).slice().sort((a, b) => a.time - b.time);
  const closes = ten.map((b) => b.time + TF_SEC["10m"]).filter((t) => t >= fromSec && t <= toSec);
  const state = {};
  for (const tf of tfs) state[tf] = { bars: (barsByTf[tf] || []).slice().sort((a, b) => a.time - b.time), n: 0, lastN: -1, light: null };
  const rows = [];
  for (const t of closes) {
    const lights = {};
    const warm = {};
    for (const tf of tfs) {
      const s = state[tf];
      while (s.n < s.bars.length && completeAt(tf, s.bars[s.n].time) <= t) s.n += 1;
      if (s.n !== s.lastN) {
        const window = s.bars.slice(Math.max(0, s.n - LIGHT_LIMIT), s.n);
        const l = computeTimeframeMeter(tf, window);
        s.light = l.ok ? { score: l.score, state: l.state } : { score: null, state: "neutral" };
        s.count = window.length;
        s.lastN = s.n;
      }
      lights[tf] = s.light;
      warm[tf] = s.count;
    }
    rows.push({ t, lights, warm });
  }
  return rows;
}

/** Gear series for one candidate + band set: [{ t, score, gear }]. */
export function gearSeries(rows, candidate, bandSet) {
  return rows.map((r) => {
    const score = blendScore(r.lights, candidate.weights);
    return { t: r.t, score: score === null ? null : Number(score.toFixed(2)), gear: gearIndex(score, bandSet) };
  });
}

/** Shifts: [{ t, from, to, dir: +1 up / -1 down }]. A null gear neither starts nor ends a shift. */
export function gearShifts(series) {
  const out = [];
  let prev = null;
  for (const p of series) {
    if (p.gear === null) continue;
    if (prev !== null && p.gear !== prev) out.push({ t: p.t, from: prev, to: p.gear, dir: p.gear > prev ? 1 : -1 });
    prev = p.gear;
  }
  return out;
}

/** Index of the last series point with t <= sec (binary search), or -1. */
export function idxAt(series, sec) {
  let lo = 0;
  let hi = series.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].t <= sec) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

export const sideSign = (direction) => (direction === "SHORT" ? -1 : 1);

/** Gear vs trade: WITH (LONG: gear 1+; SHORT: R), AGAINST (LONG: R; SHORT: 1+), NEUTRAL (N), null unknown. */
export function gearRelation(gear, direction) {
  if (gear === null || gear === undefined) return null;
  if (gear === 1) return "NEUTRAL";
  const bull = gear >= 2;
  if (direction === "SHORT") return bull ? "AGAINST" : "WITH";
  return bull ? "WITH" : "AGAINST";
}

/** Minutes since the last shift in the trade direction at or before `sec` (null if none in the series). */
export function minutesSinceFavourShift(shifts, sec, direction) {
  const want = sideSign(direction);
  for (let i = shifts.length - 1; i >= 0; i -= 1) {
    if (shifts[i].t > sec) continue;
    if (shifts[i].dir === want) return (sec - shifts[i].t) / 60;
  }
  return null;
}

/** First shift against the trade strictly after `fromSec` and at or before `toSec`. */
export function firstAgainstShift(shifts, fromSec, toSec, direction) {
  const against = -sideSign(direction);
  return shifts.find((s) => s.t > fromSec && s.t <= toSec && s.dir === against) || null;
}

/** First series point after `fromSec` (<= toSec) where the gear is AGAINST the trade side. */
export function firstAgainstState(series, fromSec, toSec, direction) {
  return series.find((p) => p.t > fromSec && p.t <= toSec && gearRelation(p.gear, direction) === "AGAINST") || null;
}

// ---------------- price outcomes ----------------

/**
 * Did price move `fav` points in favour before `adv` points against, from `entryPrice`, using bars that open
 * at or after entrySec (completed bars only, finest available)? A bar touching both counts as AGAINST first
 * (conservative). Returns "GOOD" | "BAD" | "OPEN".
 */
export function favourFirst({ direction, entryPrice, bars, entrySec, fav = 20, adv = 20, untilSec = Infinity }) {
  const sgn = sideSign(direction);
  for (const b of bars) {
    if (b.time < entrySec || b.time > untilSec) continue;
    const up = sgn > 0 ? b.high - entryPrice : entryPrice - b.low;
    const dn = sgn > 0 ? entryPrice - b.low : b.high - entryPrice;
    if (dn >= adv) return "BAD";
    if (up >= fav) return "GOOD";
  }
  return "OPEN";
}

/** Best / worst price (and their times) between two times, from bars. */
export function excursion({ direction, bars, fromSec, toSec }) {
  const sgn = sideSign(direction);
  let best = null;
  let worst = null;
  let bestT = null;
  for (const b of bars) {
    if (b.time < fromSec || b.time > toSec) continue;
    const hiFav = sgn > 0 ? b.high : b.low;
    const loFav = sgn > 0 ? b.low : b.high;
    if (best === null || sgn * (hiFav - best) > 0) { best = hiFav; bestT = b.time; }
    if (worst === null || sgn * (loFav - worst) < 0) worst = loFav;
  }
  return { best, worst, bestT };
}

/** Time of the first giveback of `pts` from the running best, once the trade was at least `pts` in profit (null if none). */
export function givebackTime({ direction, entryPrice, bars, fromSec, toSec, pts = 15 }) {
  const sgn = sideSign(direction);
  let best = entryPrice;
  for (const b of bars) {
    if (b.time < fromSec || b.time > toSec) continue;
    const hiFav = sgn > 0 ? b.high : b.low;
    const loFav = sgn > 0 ? b.low : b.high;
    if (sgn * (hiFav - best) > 0) best = hiFav;
    if (sgn * (best - loFav) >= pts && sgn * (best - entryPrice) >= pts) return { t: b.time, best };
  }
  return null;
}

/**
 * "Exit when the intraday gear turns against" as an extra exit on top of the live exits.
 * legs: [{ qty, exitPrice, exitSec }] (live). Contracts still open at the gear signal exit at the 10m close
 * of the signal bar (signal.price). Returns { livePts, gearPts, changedLegs } in points x contracts.
 */
export function overlayGearExit({ direction, entryPrice, legs, signal }) {
  const sgn = sideSign(direction);
  let livePts = 0;
  let gearPts = 0;
  let changed = 0;
  for (const l of legs) {
    const live = sgn * (l.exitPrice - entryPrice) * l.qty;
    livePts += live;
    if (signal && signal.t < l.exitSec) {
      gearPts += sgn * (signal.price - entryPrice) * l.qty;
      changed += l.qty;
    } else gearPts += live;
  }
  return { livePts, gearPts, changedLegs: changed };
}

// ---------------- sessions and whipsaws ----------------

const AZ_OFFSET_SEC = 7 * 3600; // Arizona = UTC-7, no DST

/** "DAY" for 06:30-13:00 AZ (13:30-20:00Z), else "OVERNIGHT". */
export function sessionOf(sec) {
  const az = new Date((sec - AZ_OFFSET_SEC) * 1000);
  const m = az.getUTCHours() * 60 + az.getUTCMinutes();
  return m >= 390 && m < 780 ? "DAY" : "OVERNIGHT";
}

/** Session instance key: DAY sessions keyed by AZ date; OVERNIGHT keyed by the AZ date it ends on. */
export function sessionKey(sec) {
  const az = new Date((sec - AZ_OFFSET_SEC) * 1000);
  const m = az.getUTCHours() * 60 + az.getUTCMinutes();
  const kind = m >= 390 && m < 780 ? "DAY" : "OVERNIGHT";
  const d = m >= 780 ? new Date(az.getTime() + 86400000) : az;
  return `${kind}:${d.toISOString().slice(0, 10)}`;
}

/**
 * Whipsaw stats over the series rows that have a gear: shifts per session instance (by kind) and the share
 * of shifts reversed (opposite shift) within `reverseMin` minutes.
 */
export function whipsawStats(series, shifts, { reverseMin = 30 } = {}) {
  const sessions = { DAY: new Set(), OVERNIGHT: new Set() };
  for (const p of series) if (p.gear !== null) sessions[sessionOf(p.t)].add(sessionKey(p.t));
  const res = {};
  for (const kind of ["DAY", "OVERNIGHT", "ALL"]) {
    const sh = shifts.filter((s) => kind === "ALL" || sessionOf(s.t) === kind);
    let reversed = 0;
    for (const s of sh) {
      const k = shifts.indexOf(s);
      const nx = shifts[k + 1];
      if (nx && nx.dir === -s.dir && nx.t - s.t <= reverseMin * 60) reversed += 1;
    }
    const n = kind === "ALL" ? sessions.DAY.size + sessions.OVERNIGHT.size : sessions[kind].size;
    res[kind] = { shifts: sh.length, sessions: n, perSession: n ? sh.length / n : null, reversed30: reversed, reversedPct: sh.length ? reversed / sh.length : null };
  }
  return res;
}

// ---------------- scoring one candidate ----------------

const median = (xs) => {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * events: [{ key, kind: "TRADE"|"CALL", direction, entrySec, outcome: "GOOD"|"BAD"|"OPEN", win: true|false|null,
 *            session, legs?, entryPrice, giveback?: { t } | null, finalExitSec? }]
 * priceAt(sec) -> 10m close of the bar that closed at sec (for gear exits).
 */
export function scoreCandidate({ series, shifts, events, priceAt, sessionFilter = null }) {
  const ev = events.filter((e) => !sessionFilter || e.session === sessionFilter);
  // Entry timing (good events)
  const good = ev.filter((e) => e.outcome === "GOOD");
  const mins = good.map((e) => minutesSinceFavourShift(shifts, e.entrySec, e.direction));
  const within60 = mins.filter((m) => m !== null && m <= 60).length;
  // With / against
  const rel = { WITH: { n: 0, win: 0 }, NEUTRAL: { n: 0, win: 0 }, AGAINST: { n: 0, win: 0 } };
  for (const e of ev) {
    if (e.win === null || e.win === undefined) continue;
    const i = idxAt(series, e.entrySec);
    const r = i >= 0 ? gearRelation(series[i].gear, e.direction) : null;
    if (!r) continue;
    rel[r].n += 1;
    if (e.win) rel[r].win += 1;
  }
  // Recent favour shift (within 60 min before entry) vs not, all events with a known outcome
  const recent = { YES: { n: 0, win: 0 }, NO: { n: 0, win: 0 } };
  for (const e of ev) {
    if (e.win === null || e.win === undefined) continue;
    const m = minutesSinceFavourShift(shifts, e.entrySec, e.direction);
    const k = m !== null && m <= 60 ? "YES" : "NO";
    recent[k].n += 1;
    if (e.win) recent[k].win += 1;
  }
  // Exit timing (real trades with live legs)
  const trades = ev.filter((e) => e.kind === "TRADE" && Array.isArray(e.legs) && e.legs.length);
  const exitRows = [];
  for (const e of trades) {
    const end = e.finalExitSec;
    const sh = firstAgainstShift(shifts, e.entrySec, end, e.direction);
    const st = firstAgainstState(series, e.entrySec, end, e.direction);
    const sig1 = sh ? { t: sh.t, price: priceAt(sh.t) } : null;
    const sig2 = st ? { t: st.t, price: priceAt(st.t) } : null;
    const o1 = overlayGearExit({ direction: e.direction, entryPrice: e.entryPrice, legs: e.legs, signal: sig1 && sig1.price != null ? sig1 : null });
    const o2 = overlayGearExit({ direction: e.direction, entryPrice: e.entryPrice, legs: e.legs, signal: sig2 && sig2.price != null ? sig2 : null });
    const warned = e.giveback ? Boolean(sh && sh.t <= e.giveback.t) : null;
    exitRows.push({ key: e.key, giveback: Boolean(e.giveback), warned, shiftT: sh?.t ?? null, stateT: st?.t ?? null, live: o1.livePts, firstShift: o1.gearPts, againstState: o2.gearPts });
  }
  const gb = exitRows.filter((r) => r.giveback);
  return {
    entry: { good: good.length, withShift: mins.filter((m) => m !== null).length, within60, medianMin: median(mins.filter((m) => m !== null)) },
    relation: rel,
    recent,
    exit: {
      trades: exitRows.length,
      givebacks: gb.length,
      warnedBefore: gb.filter((r) => r.warned).length,
      livePts: exitRows.reduce((a, r) => a + r.live, 0),
      firstShiftPts: exitRows.reduce((a, r) => a + r.firstShift, 0),
      againstStatePts: exitRows.reduce((a, r) => a + r.againstState, 0),
      rows: exitRows,
    },
  };
}
