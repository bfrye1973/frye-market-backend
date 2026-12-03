// Engine 22 Scorer (A2, issue #455): touch / reversal / tradeable scoring of published Fib levels,
// a seeded random-level baseline, and the owner confluence rule. RESEARCH ONLY, NOT CALIBRATED.
//
// Rules (all closed 10m bars, no lookahead):
// - Approach side = side of the last closed bar's CLOSE at or before the publish minute.
// - Touch = first closed bar that STARTS at/after the publish minute (and before the level stops being
//   published) whose LOW (approach from above) / HIGH (approach from below) reaches the level. Wicks count.
// - Reversal = a move of >= X points AGAINST the approach, measured from the level, within N SUBSEQUENT
//   closed bars (the touch bar never counts: its high/low order is unknown). X = 10% of the parent wave
//   length; N = 3 (Submicro) / 6 (Micro). Agreed with the Engine 22 GPT (issue #455).
// - Tradeable = MFE / MAE from the level, in the reversal direction, over the 1 / 3 / 6 closed bars
//   after the touch bar (+10 / +30 / +60 min), floored at 0. Gross points, before costs; not a trade signal.
// - Random baseline: for every Fib level, K random levels at uniformly random ratios inside the same
//   map's ratio span (same anchor, same parent length, same publish window), scored the same way.
export const FIB_SCORE_SCHEMA = "engine22.scorer.fibLevelScore.v1";
export const SCORER_VERSION = "A2.1";
export const DEFAULT_SCORER_CONFIG = Object.freeze({
  barMinutes: 10,
  reversalFraction: 0.10,
  reversalBars: Object.freeze({submicro: 3, micro: 6}),
  horizonBars: Object.freeze([1, 3, 6]),
  randomK: 200,
  seed: 455,
  confluenceMaxPoints: 3.0,
  confluencePricePoints: 3.0,
  confluenceStrictTolerance: 3.0,
  confluenceTimeoutBars: 288,
  // Contract roll (ESZ6 -> ESH7): no scoring across it without an adjustment.
  excludeWindows: Object.freeze([Object.freeze({fromUtc: "2026-12-11T00:00:00Z", toUtc: "2026-12-19T00:00:00Z", reason: "ROLL_ESZ6_ESH7"})]),
  // A scenario map stops counting at the close of the first closed 10m bar that breaks it under the
  // card's decider rules (captured at the map's publish). false = score as if never broken (comparison).
  respectDecider: true,
  minSamplePerLevel: 50,
  minSampleConfluence: 50,
});
export const NOT_CALIBRATED = "NOT CALIBRATED";
const MIN = 60_000;
export const tick = v => Math.round(v / 0.25) * 0.25;

// Accepts {time: sec|ms|ISO, high/low/close} or {time, h/l/c}. Returns sorted closed-bar records.
export function normalizeBars(raw, barMinutes = 10) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.bars) ? raw.bars : Array.isArray(raw?.bars?.tenMinute) ? raw.bars.tenMinute : [];
  const out = [];
  for (const b of list) {
    if (!b) continue;
    let t = b.time ?? b.t;
    if (typeof t === "string") t = Date.parse(t);
    else if (typeof t === "number" && t < 1e12) t *= 1000;
    const h = b.high ?? b.h, l = b.low ?? b.l, c = b.close ?? b.c;
    if (![t, h, l, c].every(Number.isFinite) || h < l) continue;
    out.push({startMs: t, endMs: t + barMinutes * MIN, h, l, c});
  }
  out.sort((a, b) => a.startMs - b.startMs);
  return out.filter((b, i) => i === 0 || b.startMs !== out[i - 1].startMs);
}
export const closedBarsAsOf = (bars, asOfMs) => bars.filter(b => b.endMs <= asOfMs);

const reversalBarsFor = (degree, cfg) => cfg.reversalBars[degree] ?? 6;
const excludedAt = (ms, cfg) => (cfg.excludeWindows || []).find(w => ms >= Date.parse(w.fromUtc) && ms < Date.parse(w.toUtc)) || null;
// First closed bar (from publish, before the level left the card) whose CLOSE breaks the map.
export function mapBreakV1(level, closed, cfg = DEFAULT_SCORER_CONFIG) {
  if (!cfg.respectDecider || !Array.isArray(level.breakRules) || !level.breakRules.length) return null;
  const until = level.validToMs ?? Infinity;
  for (const b of closed) {
    if (b.startMs < level.publishFromMs) continue;
    if (b.startMs >= until) break;
    const r = level.breakRules.find(x => (x.type === "CLOSE_ABOVE" ? b.c > x.price : b.c < x.price));
    if (r) return {ruleId: r.id, rulePrice: r.price, atMs: b.endMs, atUtc: new Date(b.endMs).toISOString()};
  }
  return null;
}
// Reference close for the approach side: the last close at or before publish that is not exactly
// at the price (a close exactly at the level says nothing about the side). null = no usable bar.
function refCloseFor(closed, publishMs, price) {
  let ref = null;
  for (const b of closed) { if (b.endMs > publishMs) break; if (b.c !== price) ref = b; }
  return ref;
}
function effectiveValidTo(level, cfg, brk = null) {
  let v = level.validToMs ?? Infinity;
  if (brk && brk.atMs < v) v = brk.atMs;
  for (const w of cfg.excludeWindows || []) { const f = Date.parse(w.fromUtc); if (level.publishFromMs < f && v > f) v = f; }
  return v;
}

/** Score one level (price may be a Fib level or a random control). Pure; bars are closed bars. */
export function scoreLevelV1({level, price = level.price, bars, asOfMs, config = DEFAULT_SCORER_CONFIG}) {
  const cfg = config;
  const base = {price, degree: level.degree};
  if (excludedAt(level.publishFromMs, cfg)) return {...base, status: "EXCLUDED_ROLL_WINDOW", final: true, excluded: true};
  if (!(level.parentLength > 0)) return {...base, status: "NO_PARENT_LENGTH", final: true, excluded: true};
  const X = cfg.reversalFraction * level.parentLength;
  const N = reversalBarsFor(level.degree, cfg);
  const closed = bars.filter(b => b.endMs <= asOfMs);
  const ref = refCloseFor(closed, level.publishFromMs, price);
  if (!ref) return {...base, X, N, status: "NO_REFERENCE_BAR", final: false, excluded: true};
  const side = ref.c > price ? "ABOVE" : "BELOW"; // approach from above (falling into it) or below
  const brk = mapBreakV1(level, closed, cfg);
  if (brk) base.mapBroken = {ruleId: brk.ruleId, rulePrice: brk.rulePrice, atUtc: brk.atUtc};
  const validTo = effectiveValidTo(level, cfg, brk);
  let ti = -1;
  for (let i = 0; i < closed.length; i++) {
    const b = closed[i];
    if (b.startMs < level.publishFromMs) continue;
    if (b.startMs >= validTo) break;
    if (side === "ABOVE" ? b.l <= price : b.h >= price) { ti = i; break; }
  }
  if (ti < 0) {
    const windowClosed = Number.isFinite(validTo) && validTo <= asOfMs;
    return {...base, X, N, side, touched: false, status: windowClosed ? "NO_TOUCH_FINAL" : "NO_TOUCH_OPEN", final: windowClosed};
  }
  const tb = closed[ti];
  const after = closed.slice(ti + 1);
  // Excursions from the level, floored at 0 (0 MAE = price never traded back through the level).
  const fav = b => Math.max(0, side === "ABOVE" ? b.h - price : price - b.l);
  const adv = b => Math.max(0, side === "ABOVE" ? price - b.l : b.h - price);
  let reversal = null, reversalBar = null;
  for (let k = 0; k < Math.min(N, after.length); k++) if (fav(after[k]) >= X) { reversal = true; reversalBar = k + 1; break; }
  if (reversal == null && after.length >= N) reversal = false;
  const horizons = {};
  for (const h of cfg.horizonBars) {
    const key = `m${h * cfg.barMinutes}`;
    if (after.length < h) { horizons[key] = null; continue; }
    const w = after.slice(0, h);
    horizons[key] = {mfe: Math.max(...w.map(fav)), mae: Math.max(...w.map(adv)), closeMove: side === "ABOVE" ? w[h - 1].c - price : price - w[h - 1].c};
  }
  const final = reversal != null && cfg.horizonBars.every(h => horizons[`m${h * cfg.barMinutes}`] != null);
  return {
    ...base, X, N, side, touched: true,
    touchBarStartUtc: new Date(tb.startMs).toISOString(), touchObservedUtc: new Date(tb.endMs).toISOString(),
    minutesToTouch: (tb.endMs - level.publishFromMs) / MIN,
    reversal, reversalBar, horizons,
    status: final ? "TOUCHED_FINAL" : "TOUCHED_PENDING", final,
  };
}

// Seeded PRNG (mulberry32) and a string hash, so the random baseline is reproducible per level.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash32(s) { let h = 2166136261 >>> 0; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; }

// Linear map ratio -> price for a group of levels from one map (exact up to 0.25 rounding).
export function mapLineFor(level, allLevels) {
  const g = allLevels.filter(x => x.groupKey === level.groupKey && x.basis === level.basis);
  const ratios = [...new Set(g.map(x => x.ratio))];
  if (ratios.length < 2) return null;
  const lo = g.reduce((a, b) => (b.ratio < a.ratio ? b : a)), hi = g.reduce((a, b) => (b.ratio > a.ratio ? b : a));
  const slope = (hi.price - lo.price) / (hi.ratio - lo.ratio);
  return {rMin: lo.ratio, rMax: hi.ratio, priceAt: r => tick(lo.price + slope * (r - lo.ratio))};
}

/** Random controls for one level: K outcomes at random ratios in the same map span. */
export function randomControlsV1({level, allLevels, bars, asOfMs, config = DEFAULT_SCORER_CONFIG}) {
  const line = mapLineFor(level, allLevels);
  if (!line) return null;
  const rnd = mulberry32((config.seed ^ hash32(level.id)) >>> 0);
  let touched = "", reversed = "", final = true;
  const mfe30 = [];
  for (let k = 0; k < config.randomK; k++) {
    const r = line.rMin + rnd() * (line.rMax - line.rMin);
    const s = scoreLevelV1({level, price: line.priceAt(r), bars, asOfMs, config});
    if (!s.final) final = false;
    touched += s.touched ? "1" : s.final ? "0" : "-";
    reversed += s.touched && s.reversal != null ? (s.reversal ? "1" : "0") : "-";
    mfe30.push(s.horizons?.m30 ? +(s.horizons.m30.mfe - s.horizons.m30.mae).toFixed(2) : null);
  }
  return {k: config.randomK, seed: config.seed, rMin: line.rMin, rMax: line.rMax, final, touched, reversed, net30: mfe30};
}

export function wilson(k, n, z = 1.96) {
  if (!n) return null;
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return {low: +((c - m) / d).toFixed(3), high: +((c + m) / d).toFixed(3)};
}

/**
 * Summarise final level outcomes (ledger records). Fib vs random: for each replication k, the random
 * rate over the same levels; p = (1 + #{random >= fib}) / (K + 1), one-sided.
 */
export function summarizeOutcomesV1(records, {minSample = DEFAULT_SCORER_CONFIG.minSamplePerLevel} = {}) {
  const rs = records.filter(r => r && r.final && !r.excluded);
  const touched = rs.filter(r => r.touched);
  const revRes = touched.filter(r => r.reversal != null);
  const reversed = revRes.filter(r => r.reversal).length;
  const net = touched.map(r => r.horizons?.m30).filter(Boolean);
  const mean = a => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : null);
  const out = {
    levels: rs.length, touched: touched.length, touchRate: rs.length ? +(touched.length / rs.length).toFixed(3) : null,
    reversalResolved: revRes.length, reversed, reversalRate: revRes.length ? +(reversed / revRes.length).toFixed(3) : null,
    reversalWilson95: wilson(reversed, revRes.length),
    medianMinutesToTouch: median(touched.map(r => r.minutesToTouch)),
    mfe30Mean: mean(net.map(h => h.mfe)), mae30Mean: mean(net.map(h => h.mae)),
    mfe10Mean: mean(touched.map(r => r.horizons?.m10?.mfe).filter(Number.isFinite)), mae10Mean: mean(touched.map(r => r.horizons?.m10?.mae).filter(Number.isFinite)),
    mfe60Mean: mean(touched.map(r => r.horizons?.m60?.mfe).filter(Number.isFinite)), mae60Mean: mean(touched.map(r => r.horizons?.m60?.mae).filter(Number.isFinite)),
    calibration: revRes.length >= minSample ? "SAMPLE_MINIMUM_MET" : NOT_CALIBRATED,
  };
  const withCtl = rs.filter(r => r.control && r.control.final);
  if (withCtl.length) {
    const K = Math.min(...withCtl.map(r => r.control.k));
    const fibT = withCtl.filter(r => r.touched).length / withCtl.length;
    const fibRR = withCtl.filter(r => r.touched && r.reversal != null);
    const fibR = fibRR.length ? fibRR.filter(r => r.reversal).length / fibRR.length : null;
    const randT = [], randR = [];
    for (let k = 0; k < K; k++) {
      let t = 0, rv = 0, rn = 0;
      for (const r of withCtl) { const c = r.control; if (c.touched[k] === "1") t++; if (c.reversed[k] !== "-") { rn++; if (c.reversed[k] === "1") rv++; } }
      randT.push(t / withCtl.length); randR.push(rn ? rv / rn : null);
    }
    const p = (fib, arr) => { const a = arr.filter(v => v != null); return fib == null || !a.length ? null : +((1 + a.filter(v => v >= fib).length) / (a.length + 1)).toFixed(3); };
    const avg = arr => { const a = arr.filter(v => v != null); return a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3) : null; };
    out.fibVsRandom = {
      levels: withCtl.length, K,
      fibTouchRate: +fibT.toFixed(3), randomTouchRate: avg(randT), pTouch: p(fibT, randT),
      fibReversalRate: fibR == null ? null : +fibR.toFixed(3), fibReversalN: fibRR.length,
      randomReversalRate: avg(randR), pReversal: p(fibR, randR),
      note: "One-sided p: share of random replications at or above the Fib rate. Small samples: descriptive only.",
    };
  }
  return out;
}
const median = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---------------- Confluence rule (owner, 2026-12-01) ----------------
// Parse NEG zones from the owner zone file text (read-only). Midline = (low + high) / 2.
export function parseNegotiatedZones(text) {
  const zones = [];
  for (const m of String(text || "").matchAll(/NEG\s+(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)) {
    const a = +m[1], b = +m[2];
    const low = Math.min(a, b), high = Math.max(a, b);
    const key = `${low}-${high}`;
    if (!zones.some(z => z.key === key)) zones.push({key, low, high, midline: (low + high) / 2});
  }
  return zones;
}
const zonesAt = (versions, ms) => { let v = null; for (const x of versions) { if (x.fromMs <= ms) v = x; else break; } return v ? v.zones : []; };

/**
 * Confluence cases: a published Fib level within 3.00 pts of a zone midline (zone in force at the
 * level's publish time), then price within 3.00 pts of that cluster. Outcome: did the wave end within
 * tolerance of the cluster? Wave end = the extreme reached after the trigger, confirmed by a later closed
 * bar (not the bar that made the extreme) that moves >= X back. Overshoot beyond tolerance = MISS.
 */
export function scoreConfluenceV1({levels, zoneVersions, bars, asOfMs, config = DEFAULT_SCORER_CONFIG}) {
  const cfg = config;
  const versions = [...(zoneVersions || [])].sort((a, b) => a.fromMs - b.fromMs);
  const closed = bars.filter(b => b.endMs <= asOfMs);
  const cases = [];
  for (const L of levels) {
    if (!(L.parentLength > 0) || excludedAt(L.publishFromMs, cfg)) continue;
    for (const z of zonesAt(versions, L.publishFromMs)) {
      const gap = Math.abs(L.price - z.midline);
      if (gap > cfg.confluenceMaxPoints + 1e-9) continue;
      const lo = Math.min(L.price, z.midline), hi = Math.max(L.price, z.midline);
      const X = cfg.reversalFraction * L.parentLength;
      const c = {id: `${L.id}|zone:${z.key}`, levelId: L.id, degree: L.degree, mapPath: L.mapPath, ratio: L.ratio, fibPrice: L.price,
        zone: {low: z.low, high: z.high, midline: z.midline}, gap: +gap.toFixed(2), clusterLow: lo, clusterHigh: hi, X,
        zoneActiveVerified: false, publishFromUtc: L.publishFromUtc};
      const ref = refCloseFor(closed, L.publishFromMs, NaN);
      if (!ref) { cases.push({...c, status: "NO_REFERENCE_BAR", final: false}); continue; }
      const side = ref.c > hi ? "ABOVE" : ref.c < lo ? "BELOW" : "INSIDE";
      if (side === "INSIDE") { cases.push({...c, side, status: "INSIDE_AT_PUBLISH", final: true, excluded: true}); continue; }
      const validTo = effectiveValidTo(L, cfg, mapBreakV1(L, closed, cfg));
      const P = cfg.confluencePricePoints;
      let ti = -1;
      for (let i = 0; i < closed.length; i++) {
        const b = closed[i];
        if (b.startMs < L.publishFromMs) continue;
        if (b.startMs >= validTo) break;
        if (!zonesAt(versions, b.startMs).some(x => x.key === z.key)) break; // zone removed: rule no longer applies
        if (side === "BELOW" ? b.h >= lo - P : b.l <= hi + P) { ti = i; break; }
      }
      if (ti < 0) {
        const fin = Number.isFinite(validTo) && validTo <= asOfMs;
        cases.push({...c, side, status: fin ? "NOT_TRIGGERED_FINAL" : "NOT_TRIGGERED_OPEN", final: fin, triggered: false});
        continue;
      }
      const up = side === "BELOW";
      let ext = up ? closed[ti].h : closed[ti].l;
      let endBar = null, k = 0;
      const beyond = e => (up ? e - hi : lo - e); // overshoot past the cluster in the approach direction
      for (let i = ti + 1; i < closed.length && k < cfg.confluenceTimeoutBars; i++, k++) {
        if (beyond(ext) > X) break;
        const b = closed[i];
        const newExt = up ? b.h > ext : b.l < ext;
        if (newExt) { ext = up ? b.h : b.l; continue; }
        if ((up ? ext - b.l : b.h - ext) >= X) { endBar = b; break; }
      }
      const over = beyond(ext);
      const base = {...c, side, triggered: true, triggerBarStartUtc: new Date(closed[ti].startMs).toISOString(), waveExtreme: ext, overshoot: +over.toFixed(2)};
      if (over > X) cases.push({...base, status: "RESOLVED", final: true, hitX: false, hitStrict: false, how: "OVERSHOOT_BEYOND_X"});
      else if (endBar) cases.push({...base, status: "RESOLVED", final: true, waveEndConfirmedUtc: new Date(endBar.endMs).toISOString(), hitX: over <= X, hitStrict: over <= cfg.confluenceStrictTolerance, how: "REVERSAL_X_CONFIRMED"});
      else if (k >= cfg.confluenceTimeoutBars) cases.push({...base, status: "TIMEOUT_NO_REVERSAL", final: true, excluded: true});
      else cases.push({...base, status: "PENDING", final: false});
    }
  }
  return cases;
}

export function summarizeConfluenceV1(cases, {minSample = DEFAULT_SCORER_CONFIG.minSampleConfluence} = {}) {
  const res = cases.filter(c => c.status === "RESOLVED");
  const hx = res.filter(c => c.hitX).length, hs = res.filter(c => c.hitStrict).length;
  return {
    flagged: cases.filter(c => c.triggered).length, resolved: res.length,
    hitX: hx, hitRateX: res.length ? +(hx / res.length).toFixed(3) : null, wilsonX95: wilson(hx, res.length),
    hitStrict: hs, hitRateStrict: res.length ? +(hs / res.length).toFixed(3) : null,
    minSample, calibration: res.length >= minSample ? "SAMPLE_MINIMUM_MET" : NOT_CALIBRATED,
  };
}
