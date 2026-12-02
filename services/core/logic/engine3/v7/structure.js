// Engine 3 v7 — the v5 price-action LADDER, ported compactly (R1). Pure, never throws.
// One structure read per timeframe and window; the facts are v5's (evidence/sequenceMomentum.js,
// control/resolveBuyerSellerControl.js), the values are v5's starting values (config `structure`).
//   1m  early recognition (Path B, sustained control, observation)
//   5m  mature structure: progression, control, weakening, opposing control (zone breaks live in zoneState.js)
//   10m broader structure + EMA10 travel (context only)
// Control is de-duplicated: each evidence FAMILY adds once (capped), so one move is never scored
// several times (v5 summed overlapping reaction / follow-through / sequence scores).

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

const range = (b) => b.high - b.low;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r6 = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);

// v5 buildPairFacts: HH / HL / LH / LL, higher / lower close, overlap ratio vs the smaller range.
export function pairFacts(p, c) {
  const small = Math.min(range(p), range(c));
  const ov = Math.max(0, Math.min(p.high, c.high) - Math.max(p.low, c.low));
  return { hh: c.high > p.high, hl: c.low > p.low, lh: c.high < p.high, ll: c.low < p.low,
    hc: c.close > p.close, lc: c.close < p.close, overlap: small > 0 ? ov / small : null };
}

// Rejection wick of one bar: buyers = lower wick >= share of range and close in the upper half (mirror).
export function wickRejection(b, share) {
  const r = range(b);
  if (!(r > 0)) return { buyers: false, sellers: false };
  const lower = Math.min(b.open, b.close) - b.low, upper = b.high - Math.max(b.open, b.close);
  return { buyers: lower / r >= share && b.close >= b.low + r / 2, sellers: upper / r >= share && b.close <= b.low + r / 2 };
}

export function readStructure(bars = [], config = ENGINE3_V7_CONFIG) {
  const c = config.structure;
  const n = Array.isArray(bars) ? bars.length : 0;
  const empty = { bars: n, pairs: 0, upProgress: false, downProgress: false, compression: false, control: { side: "NONE", buyers: 0, sellers: 0, strong: false } };
  if (n < 2) return empty;
  const pf = [];
  for (let i = 1; i < n; i++) pf.push(pairFacts(bars[i - 1], bars[i]));
  const pairs = pf.length, cnt = (k) => pf.filter((x) => x[k]).length;
  const hh = cnt("hh"), hl = cnt("hl"), lh = cnt("lh"), ll = cnt("ll"), hc = cnt("hc"), lc = cnt("lc");
  const needC = Math.ceil(pairs * c.directionalCloseShare), needS = Math.ceil(pairs * c.structuralShare);
  const upProgress = hc >= needC && (hh >= needS || hl >= needS);
  const downProgress = lc >= needC && (ll >= needS || lh >= needS);
  const ovs = pf.map((x) => x.overlap).filter(Number.isFinite);
  const avgOverlap = avg(ovs);
  const split = Math.max(1, Math.floor(n / 2));
  const prior = avg(bars.slice(0, split).map(range)), recent = avg(bars.slice(split).map(range));
  const rangeRatio = prior > 0 && recent !== null ? recent / prior : null;
  const expansion = rangeRatio !== null && rangeRatio >= c.rangeExpansionRatio;
  const contraction = rangeRatio !== null && rangeRatio <= c.rangeContractionRatio;
  const heavyOverlap = avgOverlap !== null && avgOverlap >= c.heavyOverlap;
  const lowOverlap = avgOverlap !== null && avgOverlap <= c.lowOverlap;
  const last = bars[n - 1];
  const wick = [bars[n - 2], last].map((b) => wickRejection(b, c.wickRejectionShare));
  // Weakening opposition (v5 "FADING" / failed opposing progress): the opposite side's pushes shrink
  // and its last push made no new extreme.
  const fading = (down) => {
    const opp = bars.filter((b) => (down ? b.close < b.open : b.close > b.open));
    if (opp.length < 2) return false;
    const [a, b] = opp.slice(-2);
    const ext = down ? Math.min(...bars.slice(0, -1).map((x) => x.low)) : Math.max(...bars.slice(0, -1).map((x) => x.high));
    return range(b) < range(a) && (down ? last.low > ext : last.high < ext);
  };
  const weakeningOpposition = { LONG: fading(true), SHORT: fading(false) };
  const lr = range(last), loc = lr > 0 ? (last.close - last.low) / lr : 0.5;
  const score = (up) => {
    const fam = {
      STRUCTURE: (up ? upProgress : downProgress) ? 35 : 0,
      CLOSE: (up ? last.close > last.open && loc >= 0.6 : last.close < last.open && loc <= 0.4) ? 15 : 0,
      RANGE: expansion && (up ? upProgress : downProgress) ? 15 : 0,
      OVERLAP: lowOverlap && (up ? upProgress : downProgress) ? 10 : 0,
      WICK: wick.some((w) => (up ? w.buyers : w.sellers)) ? 10 : 0,
      OPPOSITION_WEAKENING: weakeningOpposition[up ? "LONG" : "SHORT"] ? 15 : 0,
    };
    return { score: Object.values(fam).reduce((a, b) => a + b, 0), families: Object.keys(fam).filter((k) => fam[k] > 0) };
  };
  const B = score(true), S = score(false);
  const side = B.score >= c.controlMinScore && B.score >= S.score + c.controlMinAdvantage ? "BUYERS"
    : S.score >= c.controlMinScore && S.score >= B.score + c.controlMinAdvantage ? "SELLERS"
    : B.score > 0 || S.score > 0 ? "CONTESTED" : "NONE";
  const top = side === "BUYERS" ? B.score : side === "SELLERS" ? S.score : 0;
  return {
    bars: n, pairs, hh, hl, lh, ll, hc, lc, upProgress, downProgress,
    avgOverlap: r6(avgOverlap), heavyOverlap, lowOverlap, rangeRatio: r6(rangeRatio), expansion, contraction,
    compression: heavyOverlap && contraction, wick: wick[1], weakeningOpposition,
    control: { side, buyers: B.score, sellers: S.score, strong: top >= c.controlStrongScore, buyerFamilies: B.families, sellerFamilies: S.families },
  };
}

// The ladder for one evaluation: completed in-visit bars only.
export function readLadder({ v1 = [], v5 = [], v10 = [], config = ENGINE3_V7_CONFIG } = {}) {
  const c = config.structure;
  const s1 = readStructure(v1.slice(-c.earlyWindow1mBars), config);
  const s5 = readStructure(v5.slice(-c.momentumWindow5mBars), config);
  const s10 = readStructure(v10.slice(-c.momentumWindow5mBars), config);
  // Observed control = the mature 5m read once 2+ in-visit 5m bars exist, else the 1m early read (labelled).
  const mature = s5.pairs >= 1;
  const oc = mature ? s5.control : s1.control;
  return { "1m": s1, "5m": s5, "10m": s10,
    observedControl: { side: oc.side, buyers: oc.buyers, sellers: oc.sellers, strong: oc.strong, tf: mature ? "5m" : "1m", early: !mature } };
}

// 10m EMA10 travel (v5 ema10TravelState, CONTEXT ONLY): after a call, LONG holds while completed 10m
// closes stay >= EMA10 and resets on the first close below (mirror). Never an entry check, never a call.
export function ema10Travel({ dir = null, sinceMs = null, bars10m = [], now = null, period = 10, emaOf }) {
  if ((dir !== "LONG" && dir !== "SHORT") || !Number.isFinite(sinceMs)) return { state: "NONE", contextOnly: true };
  const done = bars10m.filter((b) => b.closeTimeMs <= now);
  let state = "WAITING_FOR_10M_CLOSE", ema = null, gap = null;
  for (let i = 0; i < done.length; i++) {
    if (done[i].closeTimeMs <= sinceMs) continue;
    ema = emaOf(done.slice(0, i + 1).map((b) => b.close), period);
    if (ema === null) continue;
    gap = r6(dir === "LONG" ? done[i].close - ema : ema - done[i].close);
    if (gap < 0) { state = "RESET"; break; }
    state = "HOLDING";
  }
  return { state, ema10: ema, gapPts: gap, contextOnly: true };
}

export default readStructure;
