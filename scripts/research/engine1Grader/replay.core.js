// Engine 1 Grader — 6-year walk-forward replay test (owner approved, Dec 5 2026 09:02 AZ).
// Pure core, research only. Confirmation only: no trading authority, no buy/sell wording; never edits
// the owner zones file or the registry. Counts are DESCRIPTIVE, not probabilities.
//
// Per month (survey time T = first bar of the first CME session of the month):
//   1. Zones = Surveyor proposals at T (caller injects the survey; it reads only bars closed by T).
//   2. Visits over [T, next T) on 10m bars: HELD / BROKE / PASS_THROUGH / IN_PROGRESS, reactions at
//      +10/+30/+60 min, MFE/MAE before exit, whole-zone midline error (midlineError.js, 10m only).
//   3. Zone-to-zone: from a visit, does price reach the next zone's near edge before the stop?
//   4. CONTROL: the same number of random zones (same widths, fixed seed) in the same +-150 window,
//      >= 20 pts from every real zone, measured the same way.
// No lookahead: zones at T come from bars < T; the visit state at T uses the last close before T;
// baselines use the 20 CME sessions before the visit's session.
import { fightPriceZone } from "./midlineError.js";
import { ENGINE1_RULES as R } from "../engine1Surveyor/engine1Rules.js";

export const REPLAY_CONFIG = Object.freeze({
  windowPts: 150,          // zones overlapping price +- 150 at T
  barSec: 600,             // 10m bars
  reactMins: [10, 30, 60],
  stopPctOfWidth: 0.2,     // owner's likely stop: far edge + 20% of the zone width
  stopPctOfPrice: 0.0025,  // alternative: far edge + 0.25% of price
  z2zMaxSessions: 10,      // zone-to-zone scan stops after this many CME sessions (UNRESOLVED)
  randomAvoidPts: 20,      // random zones stay >= 20 pts (edge to edge) from every real zone
  randomDraws: 10,         // independent random copies per real zone per month
  randomTries: 2000,
  seed: 20261205,
  smallBucket: 30,         // buckets with fewer visits are flagged
});

const r2 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
export function quantile(a, q) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const p = (s.length - 1) * q;
  const lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
}

// Deterministic PRNG (mulberry32).
export function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const approachBuffer = (z) => Math.max(R.approachBufferPctOfWidth * (z.high - z.low), R.approachBufferMinPts);
const edgeGap = (a, b) => Math.max(a.low - b.high, b.low - a.high); // < 0 = overlap

// Random control zones: for every real zone, randomDraws random copies with the same width, the
// same midline position inside the zone and the same zone-to-zone target distances (next real zone's
// near edge in each direction). Each copy is placed uniformly inside [P - windowPts, P + windowPts]
// and >= randomAvoidPts (edge to edge) from every real zone; copies are independent of each other
// (separate draws). A copy that finds no room after randomTries is counted as unplaced, never forced.
export function realTargetDistances(zone, zones) {
  const up = nextZoneTarget(zone, "ABOVE", zones);
  const dn = nextZoneTarget(zone, "BELOW", zones);
  return { up: up === null ? null : up - zone.high, down: dn === null ? null : zone.low - dn };
}
export function placeRandomZones(realZones, price, rnd, cfg = REPLAY_CONFIG) {
  const lo = price - cfg.windowPts, hi = price + cfg.windowPts;
  const out = [];
  let unplaced = 0;
  for (let d = 0; d < cfg.randomDraws; d++) {
    realZones.forEach((z, zi) => {
      const w = z.high - z.low;
      const midFrac = w > 0 ? (z.mid - z.low) / w : 0.5;
      let ok = null;
      for (let k = 0; k < cfg.randomTries && !ok; k++) {
        const low = Math.round((lo + rnd() * (hi - lo - w)) * 4) / 4;
        const c = { low, high: low + w };
        if (realZones.every((r) => edgeGap(c, r) >= cfg.randomAvoidPts)) ok = c;
      }
      if (!ok) { unplaced += 1; return; }
      out.push({ low: ok.low, high: ok.high, mid: Math.round((ok.low + midFrac * w) * 4) / 4, width: w, type: "RANDOM", draw: d, copiedFrom: zi, targetDist: realTargetDistances(z, realZones) });
    });
  }
  return { zones: out, unplaced, requested: cfg.randomDraws * realZones.length };
}

// Visits to one zone on 10m bars B[i0 .. i1-1]. Arming: a close outside zone + buffer sets the side
// price comes from. A visit starts on the first armed bar whose range touches the zone [low, high].
// It ends:
//   HELD          a close back beyond the near edge + buffer (left on the side it came from);
//   BROKE         two consecutive closes beyond the far edge, after a fight in the zone;
//   PASS_THROUGH  the same, with no fight (no defended 10m close inside the zone = NO_FIGHT);
//   IN_PROGRESS   still open at i1 (month end).
// fightFn(zone, touchIdx, exitIdx, side) -> fight or null decides BROKE vs PASS_THROUGH.
export function findVisits(zone, B, i0, i1, fightFn) {
  const { low: L, high: H } = zone;
  const b = approachBuffer(zone);
  const sideOfClose = (c) => (c > H + b ? "ABOVE" : c < L - b ? "BELOW" : null);
  let armed = i0 > 0 ? sideOfClose(B[i0 - 1].close) : null;
  const visits = [];
  let v = null, beyond = 0;
  for (let i = i0; i < i1; i++) {
    const bar = B[i];
    if (!v) {
      if (armed && bar.low <= H && bar.high >= L) { v = { side: armed, touchIdx: i }; beyond = 0; }
      else { const s = sideOfClose(bar.close); if (s) armed = s; continue; }
    }
    const c = bar.close;
    const near = v.side === "ABOVE" ? c > H + b : c < L - b;
    const far = v.side === "ABOVE" ? c < L : c > H;
    beyond = far ? beyond + 1 : 0;
    if (near) { visits.push({ ...v, exitIdx: i, outcome: "HELD" }); armed = v.side; v = null; continue; }
    if (beyond >= 2) {
      const fight = fightFn(zone, v.touchIdx, i, v.side);
      visits.push({ ...v, exitIdx: i, outcome: fight ? "BROKE" : "PASS_THROUGH" });
      armed = sideOfClose(c);
      v = null;
    }
  }
  if (v) visits.push({ ...v, exitIdx: i1 - 1, outcome: "IN_PROGRESS" });
  return visits;
}

// Reaction at +k min after the first touch, in the bounce direction, from the near edge: the close of
// the last 10m bar that ended by touch-bar start + k min (no bar beyond that time is read).
export function reactions(zone, v, B, cfg = REPLAY_CONFIG) {
  const dir = v.side === "ABOVE" ? 1 : -1;
  const ref = v.side === "ABOVE" ? zone.high : zone.low;
  const t0 = B[v.touchIdx].time;
  const out = {};
  for (const k of cfg.reactMins) {
    let j = null;
    for (let i = v.touchIdx; i < B.length && B[i].time + cfg.barSec <= t0 + k * 60; i++) j = i;
    // the bar ending at exactly +k must exist (no session gap); else the last bar before it is used
    out[`r${k}`] = j === null ? null : r2(dir * (B[j].close - ref));
  }
  return out;
}

// Max favourable / adverse excursion from the near edge, touch -> exit (inclusive). On the touch bar
// only its close counts as favourable (its high/low may come before the touch); its adverse extreme counts.
export function excursions(zone, v, B) {
  const up = v.side === "ABOVE";
  const ref = up ? zone.high : zone.low;
  let mfe = Math.max(0, up ? B[v.touchIdx].close - ref : ref - B[v.touchIdx].close);
  let mae = 0;
  for (let i = v.touchIdx; i <= v.exitIdx; i++) {
    const bar = B[i];
    mae = Math.max(mae, up ? ref - bar.low : bar.high - ref);
    if (i > v.touchIdx) mfe = Math.max(mfe, up ? bar.high - ref : ref - bar.low);
  }
  return { mfe: r2(mfe), mae: r2(mae) };
}

// Next zone in the bounce direction (from the same zone set): its near edge is the target.
export function nextZoneTarget(zone, side, zones) {
  if (side === "ABOVE") {
    const up = zones.filter((z) => z.low >= zone.high).sort((a, b) => a.low - b.low)[0];
    return up ? up.low : null;
  }
  const dn = zones.filter((z) => z.high <= zone.low).sort((a, b) => b.high - a.high)[0];
  return dn ? dn.high : null;
}

// Zone to zone from the touch: entry reference = near edge; target = next zone's near edge; stop =
// far edge + stopPts. Target hits count from the bar after the touch; a bar that hits both = STOP
// (conservative). Gives up after maxSessions CME sessions (UNRESOLVED).
export function zoneToZone(zone, v, B, target, stopPts, sessOf, cfg = REPLAY_CONFIG) {
  if (target === null) return { result: "NO_TARGET", pts: null };
  const up = v.side === "ABOVE";
  const ref = up ? zone.high : zone.low;
  const stop = up ? zone.low - stopPts : zone.high + stopPts;
  const s0 = sessOf(v.touchIdx);
  for (let i = v.touchIdx; i < B.length; i++) {
    if (sessOf(i) - s0 >= cfg.z2zMaxSessions) break;
    const bar = B[i];
    const hitStop = up ? bar.low <= stop : bar.high >= stop;
    const hitTarget = i > v.touchIdx && (up ? bar.high >= target : bar.low <= target);
    if (hitStop) return { result: "STOP", pts: r2(-Math.abs(ref - stop)), bars: i - v.touchIdx, targetPts: r2(Math.abs(target - ref)) };
    if (hitTarget) return { result: "TARGET", pts: r2(Math.abs(target - ref)), bars: i - v.touchIdx, targetPts: r2(Math.abs(target - ref)) };
  }
  return { result: "UNRESOLVED", pts: null, targetPts: r2(Math.abs(target - ref)) };
}

// relVol baseline for a 10m bar = the 20 CME sessions before its own session (never the visit's own
// session). sessions: [{ start, end }] index ranges into B (ascending).
export function makeBaseline(B, sessions, sessionOfIdx, n = R.baselineSessions) {
  const cache = new Map();
  return (idx) => {
    const s = sessionOfIdx(idx);
    if (cache.has(s)) return cache.get(s);
    const vols = [];
    for (let k = Math.max(0, s - n); k < s; k++) for (let i = sessions[k].start; i < sessions[k].end; i++) if (B[i].volume > 0) vols.push(B[i].volume);
    const out = vols.length ? { avgVolume: mean(vols), medianVolume: quantile(vols, 0.5), sessions: Math.min(n, s) } : null;
    cache.set(s, out);
    return out;
  };
}

export const hasRound = (z, step = 100) => Math.floor(z.high / step) * step >= z.low;

// One month: zones (real + random control) and every visit with its measurements.
// ctx: { B (10m bars, closed, one price basis), sessions, sessionOfIdx, i0, i1, price, realZones,
//        rnd, altMids?: (zone) => { name: price }, roundOffset? }
// roundOffset: points to SUBTRACT from these prices to get the traded contract's prices at T (used
// only for the round-100 check and the % stop), when the bars are back-adjusted to a later contract.
export function replayMonth(ctx, cfg = REPLAY_CONFIG) {
  const { B, i0, i1, price, realZones, rnd, sessionOfIdx } = ctx;
  const off = ctx.roundOffset || 0;
  const baseline = ctx.baseline || makeBaseline(B, ctx.sessions, sessionOfIdx);
  const fightOf = (zone, a, b, side) => fightPriceZone(zone, { approachSide: side, bars10m: B.slice(a, b + 1).map((x) => ({ ...x, closed: true })), baseline10m: baseline(a) || undefined });
  const ctrl = placeRandomZones(realZones, price, rnd, cfg);
  const rows = [];
  for (const [set, zones] of [["REAL", realZones], ["RANDOM", ctrl.zones]]) {
    for (const zone of zones) {
      const width = zone.high - zone.low;
      const visits = findVisits(zone, B, i0, i1, fightOf);
      const alt = set === "REAL" && ctx.altMids ? ctx.altMids(zone) : {};
      for (const v of visits) {
        const fz = fightOf(zone, v.touchIdx, v.exitIdx, v.side);
        const err = fz ? fz.price - zone.mid : null;
        const altErr = {};
        if (fz) {
          altErr.surveyor = r2(Math.abs(fz.price - zone.mid));
          altErr.center = r2(Math.abs(fz.price - (zone.low + zone.high) / 2));
          for (const [k, p] of Object.entries(alt)) altErr[k] = Number.isFinite(p) ? r2(Math.abs(fz.price - p)) : null;
        }
        // Real zones: next real zone's near edge. Random copies: the same distance as the real zone they copy.
        const target = set === "REAL" ? nextZoneTarget(zone, v.side, zones)
          : (() => { const d = v.side === "ABOVE" ? zone.targetDist.up : zone.targetDist.down; return d === null ? null : v.side === "ABOVE" ? zone.high + d : zone.low - d; })();
        const z2z = {
          stopW: zoneToZone(zone, v, B, target, cfg.stopPctOfWidth * width, sessionOfIdx, cfg),
          stopP: zoneToZone(zone, v, B, target, cfg.stopPctOfPrice * (price - off), sessionOfIdx, cfg),
        };
        rows.push({
          set,
          time: B[v.touchIdx].time,
          zone: { low: zone.low, high: zone.high, mid: zone.mid, width: r2(width), type: zone.type, tier: zone.tier ?? null, lookLeft: zone.recurrenceScore ?? null, roundInside: hasRound({ low: zone.low - off, high: zone.high - off }) },
          side: v.side,
          outcome: v.outcome,
          bars: v.exitIdx - v.touchIdx + 1,
          ...reactions(zone, v, B, cfg),
          ...excursions(zone, v, B),
          fightPrice: fz ? r2(fz.price) : null,
          midErr: r2(err),
          absMidErr: err === null ? null : r2(Math.abs(err)),
          // > 0 = the fight sat on the approach side of the midline (nearer the edge price came from)
          midErrTowardApproach: err === null ? null : r2(v.side === "ABOVE" ? err : -err),
          // 0 = fight at the near edge (the edge price came from), 1 = at the far edge
          fightDepth: fz ? r2(v.side === "ABOVE" ? (zone.high - fz.price) / width : (fz.price - zone.low) / width) : null,
          noFight: fz === null,
          altErr,
          z2z,
        });
      }
    }
  }
  return { rows, randomZones: ctrl.zones, randomUnplaced: ctrl.unplaced, randomRequested: ctrl.requested };
}

// Descriptive summary of visit rows.
export function summarize(rows, cfg = REPLAY_CONFIG) {
  const n = rows.length;
  const done = rows.filter((r) => r.outcome !== "IN_PROGRESS");
  const cnt = (o) => rows.filter((r) => r.outcome === o).length;
  const pct = (a, b) => (b ? r2((100 * a) / b) : null);
  const avg = (k) => r2(mean(rows.map((r) => r[k]).filter(Number.isFinite)));
  const scored = rows.filter((r) => r.absMidErr !== null).map((r) => r.absMidErr);
  const z = (sel, key) => {
    const xs = sel.map((r) => r.z2z[key]).filter((x) => x.result === "TARGET" || x.result === "STOP");
    const w = xs.filter((x) => x.result === "TARGET").length;
    const un = sel.filter((r) => r.z2z[key].result === "UNRESOLVED").length;
    const nt = sel.filter((r) => r.z2z[key].result === "NO_TARGET").length;
    return { resolved: xs.length, wins: w, winRate: pct(w, xs.length), avgPts: r2(mean(xs.map((x) => x.pts))), avgTargetPts: r2(mean(xs.map((x) => (x.result === "TARGET" ? x.pts : null)).filter(Number.isFinite))), unresolved: un, noTarget: nt };
  };
  const held = rows.filter((r) => r.outcome === "HELD");
  return {
    visits: n,
    small: n < cfg.smallBucket,
    completed: done.length,
    held: cnt("HELD"), broke: cnt("BROKE"), passThrough: cnt("PASS_THROUGH"), inProgress: cnt("IN_PROGRESS"),
    holdPct: pct(cnt("HELD"), done.length), brokePct: pct(cnt("BROKE"), done.length), passPct: pct(cnt("PASS_THROUGH"), done.length),
    react10: avg("r10"), react30: avg("r30"), react60: avg("r60"),
    medReact30: r2(quantile(rows.map((r) => r.r30).filter(Number.isFinite), 0.5)),
    mfe: avg("mfe"), mae: avg("mae"),
    midline: { scored: scored.length, median: r2(quantile(scored, 0.5)), p75: r2(quantile(scored, 0.75)), mean: r2(mean(scored)), within3Pct: pct(scored.filter((x) => x <= R.midlineTargetErr).length, scored.length), noFightPct: pct(rows.filter((r) => r.noFight).length, n), meanTowardApproach: avg("midErrTowardApproach"), medianFightDepth: r2(quantile(rows.map((r) => r.fightDepth).filter(Number.isFinite), 0.5)) },
    z2zHeld: { stopWidth20: z(held, "stopW"), stopPrice025: z(held, "stopP") },
    z2zAll: { stopWidth20: z(rows, "stopW"), stopPrice025: z(rows, "stopP") },
  };
}

export const widthBucket = (w) => (w < 37.5 ? "35-37.5" : w <= 40 ? "37.5-40" : ">40");
export const lookLeftBucket = (s) => (s === null || s === undefined ? "none" : s === 0 ? "0" : s < 4 ? "0-4" : s < 8 ? "4-8" : ">=8");

export function breakdown(rows, keyFn, cfg = REPLAY_CONFIG) {
  const g = new Map();
  for (const r of rows) { const k = keyFn(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  return Object.fromEntries([...g.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([k, rs]) => [k, summarize(rs, cfg)]));
}

// Which midline lands closest to the fight (scored real visits): mean/median/p75 abs error and wins.
export function midlineAlternatives(rows) {
  const scored = rows.filter((r) => r.set === "REAL" && r.absMidErr !== null);
  const keys = [...new Set(scored.flatMap((r) => Object.keys(r.altErr)))];
  const both = scored.filter((r) => keys.every((k) => Number.isFinite(r.altErr[k])));
  const out = { visits: both.length, measures: {} };
  for (const k of keys) {
    const xs = both.map((r) => r.altErr[k]);
    out.measures[k] = { median: r2(quantile(xs, 0.5)), p75: r2(quantile(xs, 0.75)), mean: r2(mean(xs)), within3Pct: both.length ? r2((100 * xs.filter((x) => x <= 3).length) / both.length) : null, closest: 0 };
  }
  for (const r of both) {
    const best = Math.min(...keys.map((k) => r.altErr[k]));
    for (const k of keys) if (r.altErr[k] === best) out.measures[k].closest += 1; // ties count for each
  }
  return out;
}
