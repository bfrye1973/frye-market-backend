// Engine 3 SHADOW (Builder B2): ONE episode-scoped evidence library for paths
// A/B/C. Pure and deterministic. Facts come only from COMPLETED bars of the
// current visit (bars that start at/after the visit start and close at/before
// the evaluation instant). Every fact has an id (kind + direction + bar close
// time) and a family, and is stored once in a ledger, so one move is never
// counted twice and two evaluations of the same unchanged candle produce the
// same facts (never a second confirmation).
//
// Paths produce CANDIDATES, not directions. The reducer decides.
//   A  normal development: inherited v5 mature control on completed in-visit
//      5m bars (#389 causal control), current 1m control not opposite, no chop.
//   B  strong momentum: >= 2 distinct completed directional 1m bars after the
//      visit extreme, displacement vs the frozen pre-visit 1m ATR, close
//      location, efficiency, higher lows / lower highs. Never one bar.
//   C  pullback/retest (A++ at the midline): MIDLINE hold, broken-edge RETEST
//      (completed 5m full-body break, not reclaimed), SWEEP_REARM after a
//      far-edge sweep that closed back inside. Each needs a fresh response.
// SHORT logic is the LONG logic on mirrored prices, so the two are symmetric.
// No permission, no execution, no authority over any other engine.

import { ENGINE3_SHADOW_CONFIG } from "./engine3ShadowConfig.js";

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const toNum = (x) => (x === null || x === undefined || x === "" ? null : num(Number(x)));
const round = (x) => (x === null ? null : Math.round(x * 1e6) / 1e6);
const OPP = { LONG: "SHORT", SHORT: "LONG" };

export function normalizeCompletedBars(bars, durationMs, evaluationTimeMs, maxBars = 600) {
  const now = num(evaluationTimeMs);
  if (now === null || !Array.isArray(bars)) return [];
  const byStart = new Map();
  for (const b of bars) {
    const t = toNum(b?.time ?? b?.t ?? b?.tSec);
    const o = toNum(b?.open), h = toNum(b?.high), l = toNum(b?.low), c = toNum(b?.close);
    if (t === null || t <= 0 || o === null || h === null || l === null || c === null) continue;
    if (h < l || o > h || o < l || c > h || c < l) continue;
    const startMs = t * 1000;
    if (startMs + durationMs > now) continue; // forming or future: never evidence
    byStart.set(startMs, { startMs, closeTimeMs: startMs + durationMs, open: o, high: h, low: l, close: c });
  }
  return [...byStart.values()].sort((a, b) => a.startMs - b.startMs).slice(-maxBars);
}

// Average true range of the `period` completed 1m bars that closed at/before `beforeMs`.
export function atrBefore(bars, beforeMs, period = 14) {
  const old = bars.filter((b) => b.closeTimeMs <= beforeMs);
  if (old.length < period + 1) return null;
  const tr = [];
  for (let i = old.length - period; i < old.length; i++) {
    const c = old[i], p = old[i - 1];
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  const v = tr.reduce((a, b) => a + b, 0) / period;
  return v > 0 ? round(v) : null;
}

// ---- mirroring: SHORT = LONG on negated prices ----------------------------
const flipBar = (b) => ({ ...b, open: -b.open, high: -b.low, low: -b.high, close: -b.close });
const flipG = (g) => ({ ...g, low: -g.high, high: -g.low, midline: -g.midline });
const flipSide = (s) => (s === "ABOVE" ? "BELOW" : s === "BELOW" ? "ABOVE" : s);
function view(dir, { bars, g, approachSide }) {
  if (dir === "LONG") return { bars, g, approachSide };
  return { bars: bars.map(flipBar), g: flipG(g), approachSide: flipSide(approachSide) };
}
const unflip = (dir, price) => (price === null ? null : dir === "LONG" ? price : -price);

// Latest bar with the lowest low (LONG view).
function argminLow(bars, from = 0) {
  let k = -1;
  for (let i = from; i < bars.length; i++) if (k < 0 || bars[i].low <= bars[k].low) k = i;
  return k;
}

// ---- current observed 1m control -----------------------------------------
function longControlScore(bars, atr, g, cfg) {
  const w = bars.slice(-cfg.windowBars);
  if (w.length < cfg.minBars) return false;
  let hc = 0, hl = 0;
  for (let i = 1; i < w.length; i++) { if (w[i].close > w[i - 1].close) hc++; if (w[i].low > w[i - 1].low) hl++; }
  const pairs = w.length - 1;
  const net = w.at(-1).close - w[0].open;
  const minNet = atr !== null ? cfg.minNetAtr * atr : cfg.fallbackNetPctOfWidth * g.width;
  return hc / pairs >= cfg.closeProgression && hl / pairs >= cfg.structureProgression && net >= minNet;
}
export function observed1mControl(bars, atr, g, cfg = ENGINE3_SHADOW_CONFIG.control1m) {
  if (!g || bars.length < cfg.minBars) return "INSUFFICIENT";
  const buyers = longControlScore(bars, atr, g, cfg);
  const sellers = longControlScore(bars.map(flipBar), atr, flipG(g), cfg);
  return buyers && !sellers ? "BUYERS" : sellers && !buyers ? "SELLERS" : "MIXED";
}

// ---- chop -----------------------------------------------------------------
export function detectChop(bars, atr, g, cfg = ENGINE3_SHADOW_CONFIG.chop) {
  const w = bars.slice(-cfg.windowBars);
  if (!g || w.length < cfg.windowBars) return { chop: false, reason: "INSUFFICIENT_BARS" };
  const net = Math.abs(w.at(-1).close - w[0].open);
  let changes = 0, prevSign = 0;
  for (let i = 1; i < w.length; i++) {
    const s = Math.sign(w[i].close - w[i - 1].close);
    if (s !== 0 && prevSign !== 0 && s !== prevSign) changes++;
    if (s !== 0) prevSign = s;
  }
  const maxNet = atr !== null ? cfg.maxNetAtr * atr : cfg.fallbackMaxNetPctOfWidth * g.width;
  const chop = net <= maxNet && changes >= cfg.minCloseDirectionChanges;
  return { chop, netPoints: round(net), closeDirectionChanges: changes, maxNetPoints: round(maxNet) };
}

// ---- completed 5m full-body break state (zone context across visits) -------
// Break = a completed 5m bar with open AND close beyond an edge, right after a
// completed 5m bar that traded in the zone (owner Nov 30). A later completed
// 5m close back inside the zone cancels it.
export function zoneBreakState(bars5m, g, cfg = ENGINE3_SHADOW_CONFIG.pathC) {
  if (!g) return { active: null, history: [] };
  const bars = bars5m.slice(-cfg.breakLookback5mBars);
  let active = null;
  const history = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1];
    const prevTouched = p.high >= g.low && p.low <= g.high;
    const closeInside = b.close >= g.low && b.close <= g.high;
    if (active && closeInside) {
      history.push({ ...active, cancelledAtMs: b.closeTimeMs });
      active = null;
    }
    if (prevTouched && b.open > g.high && b.close > g.high) active = { direction: "UP", edge: g.high, atMs: b.closeTimeMs };
    else if (prevTouched && b.open < g.low && b.close < g.low) active = { direction: "DOWN", edge: g.low, atMs: b.closeTimeMs };
  }
  return { active, history: history.slice(-3) };
}

// ---- higher-timeframe candles aggregated from completed 1m bars -----------
// Clock-aligned (UTC) buckets; a bucket is used only when it has closed at or
// before the evaluation instant and holds >= minCoverage of its 1m bars.
export function aggregateCompleted(bars1m, bucketMs, evaluationTimeMs, minCoverage = ENGINE3_SHADOW_CONFIG.htf.minCoverage) {
  const now = num(evaluationTimeMs);
  if (now === null) return [];
  const map = new Map();
  for (const b of bars1m) {
    const k = Math.floor(b.startMs / bucketMs) * bucketMs;
    if (k + bucketMs > now) continue;
    const a = map.get(k);
    if (!a) map.set(k, { startMs: k, closeTimeMs: k + bucketMs, open: b.open, high: b.high, low: b.low, close: b.close, n: 1, lastStart: b.startMs, firstStart: b.startMs });
    else {
      if (b.startMs < a.firstStart) { a.open = b.open; a.firstStart = b.startMs; }
      if (b.startMs > a.lastStart) { a.close = b.close; a.lastStart = b.startMs; }
      a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.n += 1;
    }
  }
  const need = Math.ceil((bucketMs / 60000) * minCoverage);
  return [...map.values()].filter((a) => a.n >= need).sort((x, y) => x.startMs - y.startMs)
    .map(({ startMs, closeTimeMs, open, high, low, close }) => ({ startMs, closeTimeMs, open, high, low, close }));
}

// ---- edge story: failed breakout / failed breakdown (owner directive Dec 1)
// Price was inside the zone (completed 5m close inside), pushed beyond an edge,
// then a COMPLETED 5m bar closed back inside, with no completed 5m full-body
// break still standing. That is a rejection, never a with-push call: it
// suppresses path A/B (and RETEST) in the push direction. 1m bars have no
// authority here; 30m/1h rejection candles (aggregated from completed 1m bars)
// and an Engine 18 swept-level record (if wired) are published as evidence.
function failedPushUp(bars5m, htf, g, breakActive, now, cfg) {
  if (breakActive && breakActive.direction === "UP") return null;
  const from = now - cfg.lookbackMs;
  const bars = bars5m.filter((b) => b.closeTimeMs > from);
  let reclaim = -1;
  for (let i = bars.length - 1; i >= 1; i--) {
    const b = bars[i];
    if (!(b.close >= g.low && b.close <= g.high)) continue;
    // excursion: bars right before it that traded above the top
    let j = i - 1, high = -Infinity, sawAbove = false;
    while (j >= 0 && !(bars[j].close >= g.low && bars[j].close <= g.high && bars[j].high <= g.high)) {
      if (bars[j].high > g.high) { sawAbove = true; high = Math.max(high, bars[j].high); }
      j--;
    }
    if (bars[i].high > g.high) { sawAbove = true; high = Math.max(high, bars[i].high); }
    if (!sawAbove || j < 0) continue; // needs a prior completed 5m close inside (not an approach)
    if (bars[i].closeTimeMs - bars[j].closeTimeMs > cfg.maxExcursionMs) continue;
    if (high - g.high < cfg.minExcursionPctOfWidth * g.width) continue;
    // Owner 07:47: WAIT is for a failed push WITHOUT a hold. A later completed
    // 5m close back above the edge supersedes the story.
    if (bars.slice(i + 1).some((x) => x.close > g.high)) return null;
    reclaim = i;
    const rej = (c) => c.high > g.high && c.close <= g.high && c.close >= g.low && c.close < c.open && c.closeTimeMs > bars[j].closeTimeMs;
    return {
      story: "FAILED_BREAKOUT_UP",
      blocks: "LONG",
      excursionExtreme: round(high),
      excursionBeyondEdgePts: round(high - g.high),
      reclaimed5mCloseMs: bars[reclaim].closeTimeMs,
      htfRejection: Object.fromEntries(Object.entries(htf).map(([k, v]) => [k, v.some(rej)])),
    };
  }
  return null;
}
export function detectEdgeStory({ bars1m = [], bars5m = [], g = null, breakState = null, evaluationTimeMs = null, config = ENGINE3_SHADOW_CONFIG } = {}) {
  const now = num(evaluationTimeMs);
  if (!g || now === null) return { active: null };
  const cfg = config.edgeStory;
  const htf = {};
  for (const t of config.htf.edgeStoryRejectionTimeframes) htf[t.label] = aggregateCompleted(bars1m, t.ms, now, config.htf.minCoverage);
  const flipHtf = Object.fromEntries(Object.entries(htf).map(([k, v]) => [k, v.map(flipBar)]));
  const up = failedPushUp(bars5m, htf, g, breakState?.active, now, cfg);
  const brkFlip = breakState?.active ? { ...breakState.active, direction: breakState.active.direction === "UP" ? "DOWN" : "UP" } : null;
  const dnRaw = failedPushUp(bars5m.map(flipBar), flipHtf, flipG(g), brkFlip, now, cfg);
  const down = dnRaw ? { ...dnRaw, story: "FAILED_BREAKDOWN_DOWN", blocks: "SHORT", excursionExtreme: round(-dnRaw.excursionExtreme) } : null;
  const both = [up, down].filter(Boolean).sort((a, b) => b.reclaimed5mCloseMs - a.reclaimed5mCloseMs);
  return { active: both[0] ?? null };
}

// ---- generic fresh response after a pivot (LONG view) ----------------------
function response(bars, p, cfg) {
  const piv = bars[p];
  const post = bars.slice(p + 1);
  if (!piv || post.length < cfg.minResponseBars) return null;
  if (post.some((b) => b.low <= piv.low)) return null; // higher low must hold
  const ups = post.filter((b) => b.close > b.open);
  if (ups.length < cfg.minResponseDirectionalCloses) return null;
  if (!(post.at(-1).close > piv.high)) return null;
  // Owner A++ (Dec 1): a reaction candle = completed bar with a real body that closes near its high.
  const reaction = post.find((b) => { const r = b.high - b.low; return r > 0 && b.close > b.open && (b.close - b.open) / r >= cfg.reactionMinBodyToRange && (b.close - b.low) / r >= cfg.reactionMinCloseLocation; });
  if (!reaction) return null;
  return { pivot: piv, post, reaction, ids: post.map((b) => b.closeTimeMs) };
}

// ---- path detectors (LONG view; SHORT via mirroring) ----------------------
function pathB(bars, atr, cfg) {
  if (cfg.requireAtr && atr === null) return null;
  const p = argminLow(bars);
  if (p < 0) return null;
  const piv = bars[p];
  const post = bars.slice(p + 1);
  if (post.length < cfg.minDirectionalBars || post.length > cfg.maxBarsAfterPivot) return null;
  const directional = post.filter((b) => {
    const r = b.high - b.low;
    const body = b.close - b.open;
    return r > 0 && body > 0 && body / r >= cfg.minBodyToRange && (b.close - b.low) / r >= cfg.minCloseLocation;
  });
  if (directional.length < cfg.minDirectionalBars) return null;
  // Sustained: most bars after the extreme push the same way (no back-and-forth).
  if (directional.length / post.length < cfg.minDirectionalShare) return null;
  const last = post.at(-1);
  const net = last.close - piv.low;
  if (atr !== null && net < cfg.minNetDisplacementAtr * atr) return null;
  let pathLen = 0, prev = post[0].open;
  for (const b of post) { pathLen += Math.abs(b.close - prev); prev = b.close; }
  const eff = pathLen > 0 ? (last.close - post[0].open) / pathLen : 0;
  if (eff < cfg.minEfficiency) return null;
  const chain = [piv, ...post];
  let hl = 0;
  for (let i = 1; i < chain.length; i++) if (chain[i].low > chain[i - 1].low) hl++;
  if (hl / (chain.length - 1) < cfg.minHigherLowShare) return null;
  if (!(last.close > piv.high)) return null;
  return {
    subtype: "MOMENTUM_1M",
    anchor: piv.low,
    pivotCloseMs: piv.closeTimeMs,
    facts: directional.map((b) => ({ family: "MOMENTUM_1M", kind: "DIRECTIONAL_1M_BAR", barCloseMs: b.closeTimeMs })),
    metrics: { netDisplacementAtr: round(net / atr), efficiency: round(eff), directionalBars: directional.length, barsAfterPivot: post.length },
  };
}

function pathCMidline(bars, g, approachSide, cfg) {
  const p = argminLow(bars);
  if (p < 0) return null;
  const piv = bars[p];
  const hb = g.midlineHalfBand;
  if (piv.low > g.midline + hb || piv.low < g.midline - hb) return null; // pullback reached the band, not deeper
  const prior = approachSide === "ABOVE" || bars.slice(0, p).some((b) => b.close > g.midline + hb);
  if (!prior) return null;
  if (!bars.slice(p).every((b) => b.close >= g.midline - cfg.midlineHoldCloseTolerancePts)) return null; // hold
  const r = response(bars, p, cfg);
  if (!r) return null;
  return {
    subtype: "MIDLINE",
    anchor: piv.low,
    pivotCloseMs: piv.closeTimeMs,
    facts: [
      { family: "MIDLINE_DEFENSE", kind: "MIDLINE_PULLBACK_HELD", barCloseMs: piv.closeTimeMs },
      ...r.ids.map((t) => ({ family: "RESPONSE_1M", kind: "FRESH_RESPONSE_BAR", barCloseMs: t })),
    ],
    metrics: { pivotFromMidline: round(piv.low - g.midline) },
    pivotStartMs: piv.startMs,
    reactionCloseMs: r.reaction.closeTimeMs,
  };
}

function pathCSweep(bars, g, approachSide, cfg) {
  if (approachSide === "BELOW") return null; // far edge for a LONG re-arm is the bottom
  let s = -1;
  for (let i = 0; i < bars.length; i++) if (bars[i].low < g.low && bars[i].close >= g.low) s = i;
  if (s < 0) return null;
  const p = argminLow(bars, s);
  const r = response(bars, p, cfg);
  if (!r || !r.post.every((b) => b.close >= g.low)) return null;
  return {
    subtype: "SWEEP_REARM",
    anchor: bars[p].low,
    pivotCloseMs: bars[p].closeTimeMs,
    facts: [
      { family: "SWEEP_RECLAIM", kind: "FAR_EDGE_SWEEP_CLOSED_INSIDE", barCloseMs: bars[s].closeTimeMs },
      ...r.ids.map((t) => ({ family: "RESPONSE_1M", kind: "FRESH_RESPONSE_BAR", barCloseMs: t })),
    ],
    metrics: { sweepLow: bars[s].low },
  };
}

function pathCRetest(bars, g, approachSide, brk, cfg) {
  if (!brk || brk.direction !== "UP" || approachSide !== "ABOVE") return null;
  const p = argminLow(bars);
  if (p < 0) return null;
  const piv = bars[p];
  if (piv.low < g.high - cfg.retestMaxDepthPctOfWidth * g.width) return null;
  const r = response(bars, p, cfg);
  if (!r) return null;
  return {
    subtype: "RETEST",
    anchor: piv.low,
    pivotCloseMs: piv.closeTimeMs,
    facts: [
      { family: "EDGE_RETEST", kind: "BROKEN_EDGE_RETEST_HELD", barCloseMs: piv.closeTimeMs },
      ...r.ids.map((t) => ({ family: "RESPONSE_1M", kind: "FRESH_RESPONSE_BAR", barCloseMs: t })),
    ],
    metrics: { breakAtMs: brk.atMs, edge: brk.edge },
  };
}

// Owner update Dec 1 07:47 (B): held zone-top retest on a completed 5m/30m bar.
function pathCEdgeHold(bars5m, bars30m, g, approachSide, visitStartMs, now, cfg) {
  if (approachSide !== "ABOVE") return null;
  const from = now - cfg.edgeHoldLookbackMs;
  const depth = cfg.retestMaxDepthPctOfWidth * g.width;
  // Held = tested the edge, closed at/above it AND in the upper part of its own
  // range (rejected the low); a bar just passing through on the way in is not a hold.
  const loc = (b) => (b.high > b.low ? (b.close - b.low) / (b.high - b.low) : 0);
  // Retest from above: the bar OPENS at/above the edge, dips to it, closes back above.
  // Sentinel #2: only bars (5m, or a whole 30m bucket) that OPENED after the
  // visit start count: pre-visit price and the arrival bar are never a retest.
  const tested = (b) => b.startMs > visitStartMs && b.closeTimeMs > from && b.open >= g.high && b.low <= g.high + g.tolerance && b.low >= g.high - depth &&
    b.close >= g.high && loc(b) >= cfg.edgeHoldMinCloseLocation;
  let best = null;
  for (const [tf, list] of [["5m", bars5m], ["30m", bars30m]]) {
    for (const b of list) if (tested(b) && (!best || b.closeTimeMs > best.bar.closeTimeMs)) best = { tf, bar: b };
  }
  if (!best) return null;
  // A later completed 5m close back inside the zone = the hold failed.
  if (bars5m.some((b) => b.closeTimeMs > best.bar.closeTimeMs && b.close < g.high)) return null;
  return {
    subtype: "EDGE_HOLD",
    anchor: best.bar.low,
    pivotStartMs: best.bar.startMs,
    facts: [{ family: "EDGE_HOLD", kind: `HELD_EDGE_RETEST_${best.tf.toUpperCase()}`, barCloseMs: best.bar.closeTimeMs }],
    metrics: { timeframe: best.tf, holdLow: best.bar.low, holdClose: best.bar.close },
  };
}

// Owner update Dec 1 07:47 (C): repeated defense of one level inside the zone.
export function findRepeatedDefense(bars5m, g, now, cfg) {
  const bars = bars5m.filter((b) => b.closeTimeMs > now - cfg.windowMs);
  const half = cfg.levelTolerancePts / 2;
  let best = null;
  const seen = new Set();
  for (const ref of bars) {
    const L = Math.round((ref.low + half) * 4) / 4;
    if (seen.has(L) || L < g.low || L > g.high) continue;
    seen.add(L);
    const tests = [];
    let lastTestIdx = -1;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      // Sentinel #3c: any completed 5m close below the level = the defense failed: start over.
      if (b.close < L) { tests.length = 0; lastTestIdx = i; continue; }
      if (!(b.low <= L && b.low >= L - cfg.levelTolerancePts)) continue;
      // Sentinel #3b: a test is a dip FROM ABOVE: the previous bar, and some bar
      // since the last test, traded fully above the level (not a rally up through it).
      if (i === 0 || !(bars[i - 1].low > L)) continue;
      if (!bars.slice(lastTestIdx + 1, i).some((x) => x.low > L)) continue;
      // Sentinel #3a: the test counts only once ALL its recovery bars have completed.
      const rec = bars.slice(i, i + 1 + cfg.recoveryBars5m);
      if (rec.length !== 1 + cfg.recoveryBars5m) continue;
      if (!rec.every((x) => x.close >= L)) continue;
      if (!rec.some((x) => x.close >= L + cfg.minRecoveryPts)) continue;
      tests.push(b);
      lastTestIdx = i;
    }
    if (tests.length >= cfg.minTests && (!best || tests.length > best.tests.length ||
        (tests.length === best.tests.length && tests.at(-1).closeTimeMs > best.tests.at(-1).closeTimeMs))) best = { level: L, tests };
  }
  return best;
}
function pathCRepeatedDefense(bars5m, visit1m, g, visitStartMs, now, cfg) {
  const d = findRepeatedDefense(bars5m, g, now, cfg);
  if (!d) return null;
  const latest = d.tests.at(-1);
  if (latest.startMs <= visitStartMs || now - latest.closeTimeMs > cfg.latestTestMaxAgeMs) return null;
  if (visit1m.length && visit1m.at(-1).close < d.level) return null;
  return {
    subtype: "REPEATED_DEFENSE",
    anchor: Math.min(...d.tests.map((b) => b.low)),
    pivotStartMs: latest.startMs,
    facts: d.tests.map((b) => ({ family: "REPEATED_DEFENSE", kind: "LEVEL_TEST_DEFENDED_5M", barCloseMs: b.closeTimeMs })),
    metrics: { levelView: d.level, tests: d.tests.length },
  };
}

// Price-valued metrics computed in the mirrored view are reported as real prices.
const PRICE_METRICS = { levelView: "level", holdLow: "holdExtreme", holdClose: "holdClose", sweepLow: "sweepExtreme" };
function unflipMetrics(dir, m) {
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    if (PRICE_METRICS[k]) out[PRICE_METRICS[k]] = round(unflip(dir, v));
    else out[k] = v;
  }
  return out;
}

function finalize(dir, path, c, extra = {}) {
  const facts = c.facts.map((f) => ({ ...f, direction: dir, path, id: `${f.family}|${dir}|${f.barCloseMs}` }));
  const times = facts.map((f) => f.barCloseMs);
  return {
    direction: dir,
    path,
    subtype: c.subtype,
    anchor: round(unflip(dir, c.anchor)),
    facts,
    earliestEvidenceCloseMs: Math.min(...times),
    latestEvidenceCloseMs: Math.max(...times),
    metrics: c.metrics ? unflipMetrics(dir, c.metrics) : null,
    pivotStartMs: c.pivotStartMs ?? null,
    reactionCloseMs: c.reactionCloseMs ?? null,
    ...extra,
  };
}

export function buildEngine3ShadowEvidence({
  g = null,
  approachSide = "UNKNOWN",
  visit1m = [],
  visit5m = [],
  all5m = [],
  atr1m = null,
  causal = null,
  lastFarEdgeBreachAtMs = null,
  edgeStory = null,
  all1m = [],
  visitStartMs = null,
  evaluationTimeMs = null,
  config = ENGINE3_SHADOW_CONFIG,
} = {}) {
  const empty = { LONG: [], SHORT: [] };
  if (!g) return { candidates: empty, ledger: [], observed1m: "INSUFFICIENT", observed5m: null, chop: { chop: false }, breakState: { active: null, history: [] }, latestBarCloseMs: null };
  const observed1m = observed1mControl(visit1m, atr1m, g, config.control1m);
  const chop = detectChop(visit1m, atr1m, g, config.chop);
  const breakState = zoneBreakState(all5m, g, config.pathC);
  const ctl = causal?.control;
  const observed5m = ctl?.controlResolved === true && (ctl?.controlState === "BUYERS_CONTROL" || ctl?.controlState === "SELLERS_CONTROL")
    ? (ctl.controlState === "BUYERS_CONTROL" ? "BUYERS" : "SELLERS") : (ctl ? "MIXED" : null);
  const breach = num(lastFarEdgeBreachAtMs);
  const candidates = { LONG: [], SHORT: [] };
  const m30 = num(evaluationTimeMs) !== null ? aggregateCompleted(all1m, config.pathC.edgeHoldTimeframesMs.at(-1), evaluationTimeMs, config.htf.minCoverage) : [];

  for (const dir of ["LONG", "SHORT"]) {
    const v = view(dir, { bars: visit1m, g, approachSide });
    const brk = breakState.active
      ? { ...breakState.active, direction: dir === "LONG" ? breakState.active.direction : (breakState.active.direction === "UP" ? "DOWN" : "UP") }
      : null;
    const against1m = observed1m === (dir === "LONG" ? "SELLERS" : "BUYERS");
    // Edge story (failed push) blocks A, B and RETEST in the push direction.
    const storyBlocks = edgeStory?.active?.blocks === dir;

    // A: inherited v5 mature control (5m) in this direction.
    if (!storyBlocks && causal?.qualified === true && causal?.observedDirection === dir && !chop.chop && !against1m &&
        visit5m.length >= config.pathA.min5mBars) {
      const fresh5m = breach === null ? visit5m.length : visit5m.filter((b) => b.startMs >= breach).length;
      if (breach === null || fresh5m >= config.pathA.min5mBarsAfterFarEdgeBreach) {
        const last5 = visit5m.at(-1);
        const anchorView = Math.min(...v.bars.map((b) => b.low));
        candidates[dir].push(finalize(dir, "A", {
          subtype: "MATURE_5M_CONTROL",
          anchor: Number.isFinite(anchorView) ? anchorView : null,
          facts: [{ family: "CONTROL_5M", kind: `V5_CONTROL_${causal.control?.quality ?? "QUALIFIED"}`, barCloseMs: last5.closeTimeMs }],
          metrics: { quality: causal.control?.quality ?? null, bars5m: visit5m.length },
        }));
      }
    }
    // B: strong momentum from completed 1m bars.
    if (!chop.chop && !storyBlocks) {
      const b = pathB(v.bars, atr1m, config.pathB);
      if (b) candidates[dir].push(finalize(dir, "B", b));
    }
    // C: midline hold, broken-edge retest, sweep re-arm.
    if (dir === "LONG" || config.pathC.shortMidlineMirrorEnabled) {
      const m = pathCMidline(v.bars, v.g, v.approachSide, config.pathC);
      if (m) candidates[dir].push(finalize(dir, "C", m, { gradePendingOwner: dir === "SHORT" }));
    }
    const rt = storyBlocks ? null : pathCRetest(v.bars, v.g, v.approachSide, brk, config.pathC);
    if (rt) candidates[dir].push(finalize(dir, "C", rt));
    const sw = pathCSweep(v.bars, v.g, v.approachSide, config.pathC);
    if (sw) candidates[dir].push(finalize(dir, "C", sw));
    if (num(visitStartMs) !== null && num(evaluationTimeMs) !== null) {
      const f5 = dir === "LONG" ? all5m : all5m.map(flipBar);
      const f30 = dir === "LONG" ? m30 : m30.map(flipBar);
      const eh = pathCEdgeHold(f5, f30, v.g, v.approachSide, visitStartMs, evaluationTimeMs, config.pathC);
      if (eh) candidates[dir].push(finalize(dir, "C", eh));
      const rd = storyBlocks ? null : pathCRepeatedDefense(f5, v.bars, v.g, visitStartMs, evaluationTimeMs, config.repeatedDefense);
      if (rd) candidates[dir].push(finalize(dir, "C", rd));
    }
  }

  // One ledger: each fact id once, whichever path found it.
  const ledgerMap = new Map();
  for (const dir of ["LONG", "SHORT"]) for (const c of candidates[dir]) for (const f of c.facts) {
    if (!ledgerMap.has(f.id)) ledgerMap.set(f.id, { id: f.id, family: f.family, kind: f.kind, direction: f.direction, barCloseMs: f.barCloseMs, paths: [f.path] });
    else if (!ledgerMap.get(f.id).paths.includes(f.path)) ledgerMap.get(f.id).paths.push(f.path);
  }
  const ledger = [...ledgerMap.values()].sort((a, b) => a.barCloseMs - b.barCloseMs || a.id.localeCompare(b.id));
  return {
    candidates,
    ledger,
    observed1m,
    observed5m,
    observed5mAtMs: visit5m.length ? visit5m.at(-1).closeTimeMs : null,
    chop,
    breakState,
    latestBarCloseMs: visit1m.length ? visit1m.at(-1).closeTimeMs : null,
  };
}

export const oppositeOf = (d) => OPP[d] ?? "NEUTRAL";
export default buildEngine3ShadowEvidence;
