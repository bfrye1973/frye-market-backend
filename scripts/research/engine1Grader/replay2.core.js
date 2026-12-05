// Engine 1 Grader — Replay v2 (Sentinel review of PR #609). Pure core, research only. Confirmation only:
// no trading authority, no buy/sell wording; never edits the owner zones file or the registry.
// Counts are DESCRIPTIVE, not probabilities.
//
// v1 measures (one-close HELD vs two-close break, immediate re-arm, whole-zone fight on touch-and-go
// visits) have a strong geometric baseline: a random walk gives ~86% HELD. v2:
//   - FIRST TOUCH per zone per approach; re-arm only after a close >= 1 zone width beyond an edge.
//   - Reaction-based outcome: HELD = price moves >= heldMovePctOfWidth x width beyond the near edge in the
//     bounce direction before a held break (two consecutive 10m closes beyond the far edge) = BROKE;
//     neither by month end = UNRESOLVED.
//   - MIDLINE-FIRST entry (owner method, Engine 3 rule): the first defended 10m close in the midline band
//     (mid +- 15% of width; within 0.5 pt of the midline or on the defender's side; the next close holds).
//     The defense is known only when the next bar closes, so ENTRY = the close of that confirming bar.
//     Reactions +30/+60/+120 min, MFE/MAE over 120 min and zone to zone are counted from entry.
//   - Midline error only on visits that reached the band.
//   - Three sets: REAL zones, RANDOM levels (matched on distance from price at T and on local volume),
//     WALK (the real zones on a random walk built from the month's own shuffled 10m bars: matched
//     volatility, no structure).
//   - Month bootstrap 95% intervals on real - random and real - walk.
import { fightPriceZone } from "./midlineError.js";
import { ENGINE1_RULES as R } from "../engine1Surveyor/engine1Rules.js";
import { rng32, quantile, nextZoneTarget, realTargetDistances, makeBaseline, hasRound } from "./replay.core.js";

export const REPLAY2_CONFIG = Object.freeze({
  windowPts: 150,
  barSec: 600,
  touchReactMins: [10, 30, 60],
  entryReactMins: [30, 60, 120],
  excursionMins: 120,
  heldMovePctOfWidth: 0.5,   // HELD = >= 0.5 x width beyond the near edge in the bounce direction
  rearmWidths: 1,            // re-arm after a close >= 1 width beyond an edge
  bandPctOfWidth: R.midlineBandPctOfWidth,
  holdTolPts: R.holdTolPts,
  stopPctOfWidth: 0.2,
  stopPctOfPrice: 0.0025,
  z2zMaxSessions: 10,
  randomDraws: 10,           // random level copies per real zone per month
  randomCandidates: 40,      // candidates per copy; the closest local volume wins
  randomAvoidWidthFrac: 0.5, // random MIDLINE >= half the real zone's width from every real midline (= outside every real zone)
  distanceBuckets: [0, 50, 100, 150, 250], // |midline - price at T|
  walkDraws: 10,             // random-walk paths per month
  bootstrap: 1000,
  seed: 20261205,
  smallBucket: 30,
});

const r2 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
export const approachBuffer = (z) => Math.max(R.approachBufferPctOfWidth * (z.high - z.low), R.approachBufferMinPts);

// First-touch visits. Arming at T: the last close before T outside zone + buffer. After a visit the
// zone re-arms only after a close >= rearmWidths x width beyond an edge (that side).
// Outcome: HELD = a bar after the touch reaches near edge + X in the bounce direction; BROKE = two
// consecutive closes beyond the far edge (checked first on the same bar: conservative for HELD);
// UNRESOLVED at month end. Also: maxDepth (0 = near edge, 1 = far edge) before the outcome,
// reachedBand (a bar's range touched the midline band), and the midline-first entry.
export function firstTouchVisits(zone, B, i0, i1, cfg = REPLAY2_CONFIG) {
  const { low: L, high: H } = zone;
  const W = H - L;
  const mid = Number.isFinite(zone.mid) ? zone.mid : (L + H) / 2;
  const buf = approachBuffer(zone);
  const X = cfg.heldMovePctOfWidth * W;
  const band = cfg.bandPctOfWidth * W;
  const far = cfg.rearmWidths * W;
  const armSide = (c, d) => (c > H + d ? "ABOVE" : c < L - d ? "BELOW" : null);
  let armed = i0 > 0 ? armSide(B[i0 - 1].close, buf) : null;
  const out = [];
  let v = null, beyond = 0;
  const close = (i, outcome) => { v.endIdx = i; v.outcome = outcome; v.entry = midlineEntry(zone, v, B, cfg); out.push(v); v = null; };
  for (let i = i0; i < i1; i++) {
    const b = B[i];
    if (!v) {
      if (armed && b.low <= H && b.high >= L) { v = { side: armed, touchIdx: i, maxDepth: 0, reachedBand: false }; beyond = 0; armed = null; }
      else { const s = armSide(b.close, far); if (s) armed = s; continue; }
    }
    const up = v.side === "ABOVE";
    v.maxDepth = Math.max(v.maxDepth, up ? (H - b.low) / W : (b.high - L) / W);
    if (b.low <= mid + band && b.high >= mid - band) v.reachedBand = true;
    beyond = (up ? b.close < L : b.close > H) ? beyond + 1 : 0;
    if (beyond >= 2) { close(i, "BROKE"); continue; }
    if (i > v.touchIdx && (up ? b.high >= H + X : b.low <= L - X)) { close(i, "HELD"); continue; }
  }
  if (v) close(i1 - 1, "UNRESOLVED");
  return out;
}

// Midline-first entry inside a visit: first close i in the band that holds (within holdTol of the
// midline or on the defender's side) and whose NEXT close holds it (no further than holdTol beyond it
// in the approach direction). Known at the close of bar i+1 = entry. i+1 must be <= the visit's end.
export function midlineEntry(zone, v, B, cfg = REPLAY2_CONFIG) {
  const W = zone.high - zone.low;
  const mid = Number.isFinite(zone.mid) ? zone.mid : (zone.low + zone.high) / 2;
  const band = cfg.bandPctOfWidth * W;
  const up = v.side === "ABOVE";
  for (let i = v.touchIdx; i + 1 <= v.endIdx; i++) {
    const c = B[i].close;
    if (Math.abs(c - mid) > band) continue;
    const sideOk = Math.abs(c - mid) <= cfg.holdTolPts || (up ? c > mid : c < mid);
    if (!sideOk) continue;
    const n = B[i + 1].close;
    if (up ? n >= c - cfg.holdTolPts : n <= c + cfg.holdTolPts) return { defendedIdx: i, idx: i + 1, price: B[i + 1].close, defendedClose: c };
  }
  return null;
}

// Close of the last bar that ended by (end of bar idx) + k min, signed in direction dir from price.
export function reactFrom(B, idx, price, dir, mins, barSec = 600) {
  const tE = B[idx].time + barSec;
  const out = {};
  for (const k of mins) {
    let j = null;
    for (let i = idx + 1; i < B.length && B[i].time + barSec <= tE + k * 60; i++) j = i;
    out[`r${k}`] = j === null ? null : r2(dir * (B[j].close - price));
  }
  return out;
}

// MFE / MAE over the bars after idx that end within `mins` minutes.
export function excursionFrom(B, idx, price, dir, mins, barSec = 600) {
  const tE = B[idx].time + barSec;
  let mfe = 0, mae = 0, n = 0;
  for (let i = idx + 1; i < B.length && B[i].time + barSec <= tE + mins * 60; i++) {
    n++;
    mfe = Math.max(mfe, dir > 0 ? B[i].high - price : price - B[i].low);
    mae = Math.max(mae, dir > 0 ? price - B[i].low : B[i].high - price);
  }
  return n ? { mfe: r2(mfe), mae: r2(mae) } : { mfe: null, mae: null };
}

// Zone to zone from an entry known at the close of bar idx: scan from idx + 1; a bar hitting target
// and stop = STOP; cap maxSessions CME sessions = UNRESOLVED. pts from the entry price.
export function z2zFrom(B, idx, price, dir, target, stop, sessOf, cfg = REPLAY2_CONFIG) {
  if (target === null || target === undefined) return { result: "NO_TARGET", pts: null };
  if (dir > 0 ? price >= target : price <= target) return { result: "AT_TARGET", pts: null }; // entry already past the target
  const s0 = sessOf(idx);
  for (let i = idx + 1; i < B.length; i++) {
    if (sessOf(i) - s0 >= cfg.z2zMaxSessions) break;
    const b = B[i];
    const hs = dir > 0 ? b.low <= stop : b.high >= stop;
    const ht = dir > 0 ? b.high >= target : b.low <= target;
    if (hs) return { result: "STOP", pts: r2(-Math.abs(price - stop)) };
    if (ht) return { result: "TARGET", pts: r2(Math.abs(target - price)) };
  }
  return { result: "UNRESOLVED", pts: null };
}

// Random walk with matched volatility: the month's own 10m bars (B[a..b-1]) in shuffled order, each
// keeping its close-to-close change, open gap, wicks and volume; times and sessions unchanged; starts
// from the last real close before a. Returns a new array (bars before a are the real ones).
export function makeWalk(B, a, b, rnd) {
  const idx = [];
  for (let i = a; i < b; i++) idx.push(i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const W = B.slice(0, b);
  let prev = B[a - 1].close;
  for (let k = 0; k < idx.length; k++) {
    const s = B[idx[k]], p = B[idx[k] - 1].close;
    const open = prev + (s.open - p), close = prev + (s.close - p);
    const uw = s.high - Math.max(s.open, s.close), lw = Math.min(s.open, s.close) - s.low;
    W[a + k] = { ...B[a + k], open, close, high: Math.max(open, close) + uw, low: Math.min(open, close) - lw, volume: s.volume };
    prev = close;
  }
  return W;
}

export const distanceBucket = (d, edges = REPLAY2_CONFIG.distanceBuckets) => {
  for (let k = 0; k + 1 < edges.length; k++) if (d < edges[k + 1]) return k;
  return edges.length - 2;
};

// Random levels matched on distance from price at T (same |distance| bucket, either side) and on
// local volume (volAt(low, high), the 6-month 1h profile before T: the candidate whose volume is
// closest to the real zone's wins among randomCandidates valid ones). Same width and midline position.
// Valid = the random midline is >= randomAvoidWidthFrac x the real zone's width from every real midline
// (outside every real zone; random edges may overlap real edges). An edge-to-edge rule cannot fit
// between real zones (gaps ~40-45 pts), which pushed the control far from price (Sentinel #609 item 4).
// No room = unplaced.
export function placeMatchedRandom(realZones, price, rnd, volAt, cfg = REPLAY2_CONFIG) {
  const out = [];
  let unplaced = 0;
  const E = cfg.distanceBuckets;
  for (let d = 0; d < cfg.randomDraws; d++) {
    realZones.forEach((z, zi) => {
      const w = z.high - z.low;
      const midFrac = w > 0 ? (z.mid - z.low) / w : 0.5;
      const k = distanceBucket(Math.abs(z.mid - price), E);
      const lo = E[k], hi = E[k + 1];
      const target = volAt ? volAt(z.low, z.high) : null;
      let best = null, bestD = Infinity, valid = 0;
      for (let t = 0; t < cfg.randomCandidates * 25 && valid < cfg.randomCandidates; t++) {
        const dist = lo + rnd() * (hi - lo);
        const m = price + (rnd() < 0.5 ? -dist : dist);
        const low = Math.round((m - midFrac * w) * 4) / 4;
        const c = { low, high: low + w };
        const cm = Math.round((low + midFrac * w) * 4) / 4;
        if (!realZones.every((r) => Math.abs(cm - r.mid) >= cfg.randomAvoidWidthFrac * (r.high - r.low))) continue;
        valid++;
        const v = volAt ? volAt(c.low, c.high) : 0;
        const dd = target === null || v === null ? 0 : Math.abs(v - target);
        if (dd < bestD) { bestD = dd; best = { ...c, vol: v }; }
      }
      if (!best) { unplaced++; return; }
      out.push({ low: best.low, high: best.high, mid: Math.round((best.low + midFrac * w) * 4) / 4, width: w, type: "RANDOM", draw: d, copiedFrom: zi, localVol: best.vol, realLocalVol: target, targetDist: realTargetDistances(z, realZones) });
    });
  }
  return { zones: out, unplaced, requested: cfg.randomDraws * realZones.length };
}

// Measure every first-touch visit of `zones` on bars B (one set). targetOf(zone, side) -> price|null.
export function measureSet(set, zones, B, i0, i1, ctx, cfg = REPLAY2_CONFIG) {
  const { sessionOfIdx, baseline, price, roundOffset = 0, altMids, targetOf } = ctx;
  const rows = [];
  for (const zone of zones) {
    const W = zone.high - zone.low;
    for (const v of firstTouchVisits(zone, B, i0, i1, cfg)) {
      const dir = v.side === "ABOVE" ? 1 : -1;
      const near = dir > 0 ? zone.high : zone.low;
      const touch = reactFrom(B, v.touchIdx - 1 >= 0 ? v.touchIdx - 1 : v.touchIdx, near, dir, cfg.touchReactMins, cfg.barSec);
      // midline error on the visit (whole-zone, 10m only), scored only when the visit reached the band
      const base = baseline(v.touchIdx);
      const fz = fightPriceZone(zone, { approachSide: v.side, bars10m: B.slice(v.touchIdx, v.endIdx + 1).map((x) => ({ ...x, closed: true })), baseline10m: base || undefined });
      const alt = altMids ? altMids(zone) : {};
      const midErr = {};
      if (fz && v.reachedBand) {
        midErr.surveyor = r2(Math.abs(fz.price - zone.mid));
        midErr.center = r2(Math.abs(fz.price - (zone.low + zone.high) / 2));
        for (const [k, p] of Object.entries(alt)) midErr[k] = Number.isFinite(p) ? r2(Math.abs(fz.price - p)) : null;
      }
      const target = targetOf(zone, v.side);
      let entry = null;
      if (v.entry) {
        const e = v.entry;
        const stopW = dir > 0 ? zone.low - cfg.stopPctOfWidth * W : zone.high + cfg.stopPctOfWidth * W;
        const stopP = dir > 0 ? zone.low - cfg.stopPctOfPrice * (price - roundOffset) : zone.high + cfg.stopPctOfPrice * (price - roundOffset);
        entry = {
          price: e.price,
          ...reactFrom(B, e.idx, e.price, dir, cfg.entryReactMins, cfg.barSec),
          ...excursionFrom(B, e.idx, e.price, dir, cfg.excursionMins, cfg.barSec),
          z2zW: z2zFrom(B, e.idx, e.price, dir, target, stopW, sessionOfIdx, cfg),
          z2zP: z2zFrom(B, e.idx, e.price, dir, target, stopP, sessionOfIdx, cfg),
        };
      }
      rows.push({
        set,
        zone: { low: zone.low, high: zone.high, mid: zone.mid, width: r2(W), type: zone.type, tier: zone.tier ?? null, lookLeft: zone.recurrenceScore ?? null, roundInside: hasRound({ low: zone.low - roundOffset, high: zone.high - roundOffset }), distP: r2(Math.abs(zone.mid - price)) },
        side: v.side,
        outcome: v.outcome,
        bars: v.endIdx - v.touchIdx + 1,
        maxDepth: r2(v.maxDepth),
        reachedBand: v.reachedBand,
        touch,
        midErr,
        noFight: fz === null,
        entry,
      });
    }
  }
  return rows;
}

// One month: REAL, RANDOM (matched) and WALK (walkDraws shuffled paths, real zones).
// ctx: { B, i0, i1, iEnd (walk/z2z horizon), sessions, sessionOfIdx, price, realZones, rnd, volAt?,
//        altMids?, roundOffset?, sessionsInMonth }
export function replayMonth2(ctx, cfg = REPLAY2_CONFIG) {
  const { B, i0, i1, realZones, rnd, price } = ctx;
  const baseline = ctx.baseline || makeBaseline(B, ctx.sessions, ctx.sessionOfIdx);
  const realTarget = (zone, side) => nextZoneTarget(zone, side, realZones);
  const rows = [];
  const common = { sessionOfIdx: ctx.sessionOfIdx, baseline, price, roundOffset: ctx.roundOffset || 0 };
  rows.push(...measureSet("REAL", realZones, B, i0, i1, { ...common, altMids: ctx.altMids, targetOf: realTarget }, cfg));
  const rnd2 = placeMatchedRandom(realZones, price, rnd, ctx.volAt || null, cfg);
  const randTarget = (zone, side) => { const d = side === "ABOVE" ? zone.targetDist.up : zone.targetDist.down; return d === null ? null : side === "ABOVE" ? zone.high + d : zone.low - d; };
  rows.push(...measureSet("RANDOM", rnd2.zones, B, i0, i1, { ...common, targetOf: randTarget }, cfg));
  const iEnd = ctx.iEnd ?? B.length;
  for (let d = 0; d < cfg.walkDraws; d++) {
    const Wk = makeWalk(B, i0, iEnd, rnd);
    rows.push(...measureSet("WALK", realZones, Wk, i0, i1, { ...common, altMids: ctx.altMids, targetOf: realTarget }, cfg));
  }
  const zoneDays = { REAL: realZones.length * ctx.sessionsInMonth, RANDOM: rnd2.zones.length * ctx.sessionsInMonth, WALK: realZones.length * ctx.sessionsInMonth * cfg.walkDraws };
  return { rows, random: rnd2, zoneDays };
}

// ---- Metrics: ratio of sums (eligible rows -> value), so month bootstrap is exact and fast.
const z2zRes = (x) => x && (x.result === "TARGET" || x.result === "STOP");
export const METRICS2 = [
  { key: "heldPct", label: "HELD % (>= 0.5 width move before a held break)", elig: (r) => r.outcome !== "UNRESOLVED", val: (r) => (r.outcome === "HELD" ? 100 : 0) },
  { key: "unresolvedPct", label: "UNRESOLVED % of visits", elig: () => true, val: (r) => (r.outcome === "UNRESOLVED" ? 100 : 0) },
  { key: "reachedBandPct", label: "reached the midline band %", elig: () => true, val: (r) => (r.reachedBand ? 100 : 0) },
  { key: "entryPct", label: "midline-first entry % of visits", elig: () => true, val: (r) => (r.entry ? 100 : 0) },
  { key: "touchR30", label: "touch reaction +30 (pts, from near edge)", elig: (r) => Number.isFinite(r.touch.r30), val: (r) => r.touch.r30 },
  { key: "touchR60", label: "touch reaction +60", elig: (r) => Number.isFinite(r.touch.r60), val: (r) => r.touch.r60 },
  { key: "entryR30", label: "ENTRY reaction +30 (pts)", elig: (r) => r.entry && Number.isFinite(r.entry.r30), val: (r) => r.entry.r30 },
  { key: "entryR60", label: "ENTRY reaction +60", elig: (r) => r.entry && Number.isFinite(r.entry.r60), val: (r) => r.entry.r60 },
  { key: "entryR120", label: "ENTRY reaction +120", elig: (r) => r.entry && Number.isFinite(r.entry.r120), val: (r) => r.entry.r120 },
  { key: "entryMfe", label: "ENTRY MFE 120 min", elig: (r) => r.entry && Number.isFinite(r.entry.mfe), val: (r) => r.entry.mfe },
  { key: "entryMae", label: "ENTRY MAE 120 min", elig: (r) => r.entry && Number.isFinite(r.entry.mae), val: (r) => r.entry.mae },
  { key: "z2zWinW", label: "ENTRY zone-to-zone win %, stop 20% width", elig: (r) => r.entry && z2zRes(r.entry.z2zW), val: (r) => (r.entry.z2zW.result === "TARGET" ? 100 : 0) },
  { key: "z2zPtsW", label: "  avg pts", elig: (r) => r.entry && z2zRes(r.entry.z2zW), val: (r) => r.entry.z2zW.pts },
  { key: "z2zWinP", label: "ENTRY zone-to-zone win %, stop 0.25%", elig: (r) => r.entry && z2zRes(r.entry.z2zP), val: (r) => (r.entry.z2zP.result === "TARGET" ? 100 : 0) },
  { key: "z2zPtsP", label: "  avg pts", elig: (r) => r.entry && z2zRes(r.entry.z2zP), val: (r) => r.entry.z2zP.pts },
  { key: "midErr", label: "midline error mean (band visits)", elig: (r) => Number.isFinite(r.midErr.surveyor), val: (r) => r.midErr.surveyor },
  { key: "midErr3", label: "midline error <= 3 % (band visits)", elig: (r) => Number.isFinite(r.midErr.surveyor), val: (r) => (r.midErr.surveyor <= R.midlineTargetErr ? 100 : 0) },
];

// Per month: { month: { set: { metricKey: [sum, n] } } } plus zone-day counts.
export function monthStats(rowsByMonth, zoneDaysByMonth, metrics = METRICS2) {
  const out = {};
  for (const [m, rows] of Object.entries(rowsByMonth)) {
    out[m] = {};
    for (const set of ["REAL", "RANDOM", "WALK"]) {
      const s = {};
      const rs = rows.filter((r) => r.set === set);
      for (const mt of metrics) { let sum = 0, n = 0; for (const r of rs) if (mt.elig(r)) { sum += mt.val(r); n++; } s[mt.key] = [sum, n]; }
      s.visitsPerZoneDay = [rs.length, zoneDaysByMonth[m]?.[set] ?? 0];
      out[m][set] = s;
    }
  }
  return out;
}

const ratio = (st, months, set, key) => { let a = 0, b = 0; for (const m of months) { const x = st[m][set][key]; a += x[0]; b += x[1]; } return b ? a / b : null; };

// Point values + month-bootstrap 95% intervals for real - random and real - walk.
export function bootstrapTable(st, keys, { draws = REPLAY2_CONFIG.bootstrap, seed = REPLAY2_CONFIG.seed } = {}) {
  const months = Object.keys(st);
  const rnd = rng32(seed);
  const samples = [];
  for (let d = 0; d < draws; d++) samples.push(months.map(() => months[Math.floor(rnd() * months.length)]));
  const table = {};
  for (const k of keys) {
    const p = (set, ms) => ratio(st, ms, set, k);
    const row = { real: r2(p("REAL", months)), random: r2(p("RANDOM", months)), walk: r2(p("WALK", months)), n: Object.fromEntries(["REAL", "RANDOM", "WALK"].map((s) => [s, months.reduce((t, m) => t + st[m][s][k][1], 0)])) };
    for (const other of ["RANDOM", "WALK"]) {
      const diffs = [];
      for (const ms of samples) { const a = p("REAL", ms), b = p(other, ms); if (a !== null && b !== null) diffs.push(a - b); }
      const pt = row.real !== null && row[other.toLowerCase()] !== null ? p("REAL", months) - p(other, months) : null;
      const lo = quantile(diffs, 0.025), hi = quantile(diffs, 0.975);
      row[`diff_${other.toLowerCase()}`] = { diff: r2(pt), ci95: [r2(lo), r2(hi)], excludesZero: lo !== null && (lo > 0 || hi < 0) };
    }
    row.small = row.n.REAL < REPLAY2_CONFIG.smallBucket;
    table[k] = row;
  }
  return table;
}

// Plain summary of a row subset (for breakdowns): metric values + counts.
export function summarize2(rows, metrics = METRICS2, cfg = REPLAY2_CONFIG) {
  const o = { visits: rows.length, small: rows.length < cfg.smallBucket, entries: rows.filter((r) => r.entry).length };
  for (const mt of metrics) { const xs = rows.filter(mt.elig).map(mt.val); o[mt.key] = r2(mean(xs)); }
  o.smallEntries = o.entries < cfg.smallBucket;
  return o;
}

// Which midline lands closest to the fight on band visits.
export function midlineAlternatives2(rows, set = "REAL") {
  const sc = rows.filter((r) => r.set === set && Number.isFinite(r.midErr.surveyor));
  const keys = [...new Set(sc.flatMap((r) => Object.keys(r.midErr)))];
  const all = sc.filter((r) => keys.every((k) => Number.isFinite(r.midErr[k])));
  const out = { set, visits: all.length, measures: {} };
  for (const k of keys) {
    const xs = all.map((r) => r.midErr[k]);
    out.measures[k] = { median: r2(quantile(xs, 0.5)), p75: r2(quantile(xs, 0.75)), mean: r2(mean(xs)), within3Pct: all.length ? r2((100 * xs.filter((x) => x <= 3).length) / all.length) : null, closest: 0 };
  }
  for (const r of all) { const b = Math.min(...keys.map((k) => r.midErr[k])); for (const k of keys) if (r.midErr[k] === b) out.measures[k].closest++; }
  return out;
}
