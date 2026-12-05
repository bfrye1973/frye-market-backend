// Engine 1 Surveyor — Zone Finder v1 (issue #598). Pure core, research only, SHADOW only.
//
// Owner method (docs/engines/ENGINE1.md, locked Dec 4 2026):
//   1. TIME zone: volume + time profile node. Midline = blend of the volume peak and the
//      price most crossed by candle bodies. Edges where the profile drops off.
//   2. REJECTION zone: >= 3 big wicks (on >= 2 CME sessions) rejecting one price within days, then a
//      fast move away. Edges = wick cluster to body cluster. Midline = where the wicks stall.
//   3. Spacing (midline to midline): < 40 merge (keep stronger); 40-60 only with heavy price
//      action proven at both zones (else merge); 60-85 normal; > 85 = missing zone unless the gap volume is sparse
//      (< ~0.30 of the biggest peak) = AIR POCKET.
//   4. Scope: +-150 pts of price; extend 150 pts past the last zone when it sits within one
//      spacing of the window edge.
//
// Rules: proposals never touch the owner zones file or the registry; no LIVE wiring; no
// buy/sell wording. No lookahead: surveyAsOf(T) only reads bars whose whole interval ended
// by T. Thresholds are starting values (change only with the Engine 1 Manager + owner).

import { ENGINE1_RULES as R } from "./engine1Rules.js";
import { applyRule11 } from "./rule11.core.js";
import { fightPriceZone } from "../engine1Grader/midlineError.js";

export const SURVEYOR_CONFIG = Object.freeze({
  tfSec: 3600,
  binPts: 1,
  smoothBins: 7,          // profile smoothing (centered, zero padded)
  bodySmoothBins: 3,      // body-crossing smoothing (+-1 pt)
  weightVolume: 0.5,      // profile = wV * volume + (1 - wV) * time, each normalized to its max
  peakHalfWindow: 20,     // a node peak is the max within +-20 pts
  minNodeStrength: 0.25,  // node peak >= 0.25 of the biggest peak
  edgeDrop: 0.55,         // edges: walk out while profile >= 0.55 of the node peak and not rising
  edgeRiseTol: 1.02,
  midBlendVolume: 0.5,
  midCoreFrac: 0.8,       // midline candidates: profile >= 0.8 of the node peak    // midline = argmax(b * volume_norm + (1 - b) * bodies_norm) inside the node
  // REJECTION
  minWickPts: 15,
  minWickMedianRangeMult: 0.66,
  minWickRangeFrac: 0.3,
  wickClusterTolPts: 40,  // wick extreme within 40 pts (the merge spacing) of the nearest cluster median
  wickClusterMaxSpanDays: 6,
  minWicks: 3,
  minWickDays: 2,         // distinct CME sessions (17:00 CT boundary)
  fastMoveBars: 8,
  fastMovePts: 50,
  // spacing (owner)
  mergeBelowPts: 40,
  heavyActionBelowPts: 60,
  heavyMinBodyCrossings: 10, // 40-60 pts kept only if BOTH zones prove heavy action (see heavyAction)
  normalMaxPts: 85,
  airPocketMaxRel: 0.3,
  airPocketBorderline: 0.05, // |gap volume - 0.30| < 0.05 = borderline, say so
  // geometry (OWNER-LOCKED Dec 4 2026 17:04 AZ, ENGINE1.md items 8-9) — takes priority over spacing labels
  // Locked numbers come from engine1Rules.js (single source of truth; ENGINE1.md locked rules).
  minZoneWidthPts: R.minWidth,   // top to bottom
  maxZoneWidthPts: R.maxWidth,   // wider nodes are trimmed around the midline (null = off)
  minEdgeGapPts: R.minEdgeGap,   // top of one zone -> bottom of the next
  // round numbers (owner, ENGINE1.md item 10)
  roundStepPts: 100,
  roundEdgeExtendPts: R.roundExtendPts, // a 100 within this many pts outside an edge extends that edge
  roundMidPts: R.roundBonusPts,         // midline candidates within this many pts of a 100 ...
  roundMidBonus: 0.05,    // ... get this bonus on the 0..1 midline score (logged)
  // multi-window candidates (owner decision Dec 4 22:12-22:19 AZ)
  multiWindow: true,
  recentSessions: 20,     // recent window = last 20 CME sessions
  mediumDays: 182,        // medium window = last ~6 months; "all" = all history from --from
  sameLevelPts: 10,       // candidates within 10 pts (midline) = same level
  recentMinRel: 0.1,      // recent profile must reach 0.1 of its in-range max at the level to give edges
  // departure bases: tight 1-5 bar base, then a move away >= 3x the base height
  departureMaxBaseBars: 5,
  departureMinBasePts: 2,
  departureMaxBasePts: 20,
  departureMoveMult: 3,
  departureMinMovePts: 30,
  departureBars: 6,
  minDepartures: 2,       // same-level departures (distinct sessions) needed in a window
  // tiers (labels only; never delete a rule-passing zone)
  majorMinLookLeftScore: 8,
  majorMaxWidthPts: R.majorMaxWidth, // a MAJOR zone may keep volume edges up to this width (owner "50 or more if need")
  bigAirPocketMinPts: 40, // big-picture air pocket: >= 40 pts of all-history/medium profile volume < airPocketMaxRel
  // shift before merge (owner approved)
  maxShiftPts: 10,        // a zone's centre may sit at most 10 pts off its midline/volume peak after a shift
  // answer key
  answerKeyMidPts: 10,
  // scope (owner)
  windowPts: 150,
  typicalSpacingPts: 81,
  // registry matching (docs/engine1/ZONE_REGISTRY.md)
  matchMidPts: 10,
  matchOverlap: 0.5,
  borderlineMidPts: 20,
  borderlineOverlap: 0.3,
  trackMidPts: 10,        // walk-forward: same proposal if same type and midline within 10 pts
  rule11: R.midlineDeadCenter && R.midlineSource === "bodyCrossAllVisits" && R.widthSource === "recentTurns", // owner rule 11
  neverRetire: R.neverRetire, // owner-locked rule 6: formed proposals are kept (RETAINED_NOT_REDRAWN), never dropped
  retainMinSessions: 5,   // a proposal is "formed" once it lasted >= 5 CME sessions (Sentinel #606); shorter = TRANSIENT
  // LOOK LEFT (owner rule Dec 4 11:29 AZ): recurrence of the same negotiated midline across
  // months/years. OHLC only (no volume needed). No cap on the lookback.
  recurTolPts: 10,        // a bar is "at" the midline if its body crosses mid +-10
  recurMinBars: 3,        // an episode counts if price consolidated there >= 3 bars ...
  recurSwingBars: 2,      // ... or turned there (swing high/low over +-2 bars inside the band)
  recurGapDays: 3,        // touches more than 3 days apart = separate episodes
});

export const tick = (x) => Math.round(x * 4) / 4;

// CME trading session date (America/Chicago, session opens 17:00 CT = 16:00 AZ and belongs to
// the next calendar date). Shift by +7 h, then take the Chicago calendar date (DST-safe: the
// clocks change at 02:00 CT Sunday, when no session is open).
const CHI = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" });
export const cmeSession = (timeSec) => CHI.format(new Date((timeSec + 7 * 3600) * 1000));
const median = (a) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function closedBarsAsOf(bars, asOfSec, tfSec = SURVEYOR_CONFIG.tfSec, fromSec = -Infinity) {
  return bars.filter((b) => b.time >= fromSec && b.time + tfSec <= asOfSec);
}

export function smooth(arr, k) {
  if (k <= 1) return arr.slice();
  const h = k >> 1;
  const out = new Array(arr.length).fill(0);
  for (let i = 0; i < arr.length; i++) {
    let s = 0;
    for (let j = i - h; j <= i + h; j++) if (j >= 0 && j < arr.length) s += arr[j];
    out[i] = s / k;
  }
  return out;
}

export const nearestRound = (p, cfg = SURVEYOR_CONFIG) => Math.round(p / cfg.roundStepPts) * cfg.roundStepPts;

const normMax = (a) => {
  const m = Math.max(...a);
  return m > 0 ? a.map((x) => x / m) : a.map(() => 0);
};

// 1-pt profile. Volume and time (1 per bar) are spread evenly over each bar's range.
// norm: optional { lo, hi } price window whose maximum normalizes the profile (the survey range),
// so a heavy node far outside the range does not hide the nodes inside it.
export function buildProfile(bars, cfg = SURVEYOR_CONFIG, norm = null) {
  const lo = Math.floor(Math.min(...bars.map((b) => b.low))) - cfg.smoothBins;
  const hi = Math.floor(Math.max(...bars.map((b) => b.high))) + cfg.smoothBins;
  const n = hi - lo + 1;
  const vol = new Array(n).fill(0);
  const tpo = new Array(n).fill(0);
  const bodies = new Array(n).fill(0);
  for (const b of bars) {
    const i0 = Math.floor(b.low) - lo;
    const i1 = Math.floor(b.high) - lo;
    const w = i1 - i0 + 1;
    for (let i = i0; i <= i1; i++) {
      vol[i] += (b.volume || 0) / w;
      tpo[i] += 1 / w;
    }
    const o = Math.floor(Math.min(b.open, b.close)) - lo;
    const c = Math.floor(Math.max(b.open, b.close)) - lo;
    for (let i = o; i <= c; i++) bodies[i] += 1;
  }
  const volS = smooth(vol, cfg.smoothBins);
  const tpoS = smooth(tpo, cfg.smoothBins);
  const i0 = norm ? Math.max(0, Math.floor(norm.lo) - lo) : 0;
  const i1 = norm ? Math.min(n - 1, Math.floor(norm.hi) - lo) : n - 1;
  const normWin = (a) => {
    let m = 0;
    for (let i = i0; i <= i1; i++) m = Math.max(m, a[i]);
    return m > 0 ? a.map((x) => x / m) : a.map(() => 0);
  };
  const volN = normWin(volS);
  const tpoN = normWin(tpoS);
  const S = normWin(volN.map((v, i) => cfg.weightVolume * v + (1 - cfg.weightVolume) * tpoN[i]));
  return { lo, hi, n, price: (i) => lo + i, idx: (p) => Math.floor(p) - lo, volS, volN, tpoS, S, bodiesS: smooth(bodies, cfg.bodySmoothBins), barCount: bars.length, high: Math.max(...bars.map((b) => b.high)), low: Math.min(...bars.map((b) => b.low)) };
}

// Mean of the smoothed volume (relative to the biggest peak) over [a, b].
export function gapVolumeRel(profile, a, b) {
  const i0 = Math.max(0, profile.idx(Math.min(a, b)));
  const i1 = Math.min(profile.n - 1, profile.idx(Math.max(a, b)));
  if (i1 < i0) return null;
  let s = 0;
  for (let i = i0; i <= i1; i++) s += profile.volN[i];
  return s / (i1 - i0 + 1);
}

export function findTimeNodes(profile, cfg = SURVEYOR_CONFIG) {
  const { S } = profile;
  const peaks = [];
  for (let i = 0; i < S.length; i++) {
    if (S[i] < cfg.minNodeStrength) continue;
    let isMax = true;
    for (let j = Math.max(0, i - cfg.peakHalfWindow); j <= Math.min(S.length - 1, i + cfg.peakHalfWindow); j++) {
      if (S[j] > S[i] || (S[j] === S[i] && j < i)) { isMax = false; break; }
    }
    if (isMax) peaks.push(i);
  }
  return peaks.map((i) => {
    let a = i;
    while (a > 0 && S[a - 1] >= cfg.edgeDrop * S[i] && S[a - 1] <= S[a] * cfg.edgeRiseTol) a--;
    let z = i;
    while (z < S.length - 1 && S[z + 1] >= cfg.edgeDrop * S[i] && S[z + 1] <= S[z] * cfg.edgeRiseTol) z++;
    // "Volume peak" = peak of the volume + time profile (owner/Manager wording); the pure volume
    // peak is reported as evidence only (it drifts toward a heavier neighbour node).
    let vMax = 0, bMax = 0, vPeak = i, bPeak = i;
    for (let k = a; k <= z; k++) {
      if (profile.volS[k] > vMax) { vMax = profile.volS[k]; vPeak = k; }
      if (profile.bodiesS[k] > bMax) { bMax = profile.bodiesS[k]; bPeak = k; }
    }
    let best = -1, mid = i, bestBase = -1, midNoBonus = i;
    for (let k = a; k <= z; k++) {
      if (S[k] < cfg.midCoreFrac * S[i]) continue; // midline stays in the node core, never on a shoulder
      const base = cfg.midBlendVolume * (S[k] / S[i]) + (1 - cfg.midBlendVolume) * (bMax ? profile.bodiesS[k] / bMax : 0);
      if (base > bestBase) { bestBase = base; midNoBonus = k; }
      const r = nearestRound(profile.price(k), cfg);
      const sc = base + (Math.abs(profile.price(k) - r) <= cfg.roundMidPts ? cfg.roundMidBonus : 0);
      if (sc > best) { best = sc; mid = k; }
    }
    const rMid = nearestRound(profile.price(mid), cfg);
    const roundBonus = Math.abs(profile.price(mid) - rMid) <= cfg.roundMidPts
      ? { level: rMid, bonus: cfg.roundMidBonus, midWithoutBonus: profile.price(midNoBonus), changedMid: mid !== midNoBonus } : null;
    const p = profile.price;
    return {
      type: "TIME",
      low: p(a), high: p(z), mid: p(mid),
      strength: +S[i].toFixed(3),
      evidence: {
        profilePeak: p(i),
        volumeOnlyPeak: p(vPeak),
        mostBodyCrossed: p(bPeak),
        bodyCrossingsAtMid: +profile.bodiesS[mid].toFixed(1),
        nodeStrength: +S[i].toFixed(3),
        volumeAtMidRel: +profile.volN[mid].toFixed(3),
        edgeRule: `profile >= ${cfg.edgeDrop} of the node peak`,
        roundBonus,
      },
    };
  });
}

// REJECTION: clusters of big same-side wicks, then a fast move away (only bars before T).
export function findRejectionZones(bars, cfg = SURVEYOR_CONFIG) {
  if (bars.length < 3) return [];
  const medRange = median(bars.map((b) => b.high - b.low));
  const minWick = Math.max(cfg.minWickPts, cfg.minWickMedianRangeMult * medRange);
  const out = [];
  for (const side of ["LOWER", "UPPER"]) {
    const wicks = [];
    bars.forEach((b, idx) => {
      const range = b.high - b.low;
      const bodyEdge = side === "LOWER" ? Math.min(b.open, b.close) : Math.max(b.open, b.close);
      const extreme = side === "LOWER" ? b.low : b.high;
      const w = Math.abs(bodyEdge - extreme);
      if (range > 0 && w >= minWick && w >= cfg.minWickRangeFrac * range) wicks.push({ idx, time: b.time, extreme, bodyEdge, wick: w });
    });
    const clusters = [];
    for (const w of wicks) {
      let c = null, cd = Infinity;
      for (const k of clusters) {
        const d = Math.abs(median(k.map((x) => x.extreme)) - w.extreme);
        if (d <= cfg.wickClusterTolPts && w.time - k[0].time <= cfg.wickClusterMaxSpanDays * 86400 && d < cd) { c = k; cd = d; }
      }
      if (c) c.push(w);
      else clusters.push([w]);
    }
    for (const c of clusters) {
      const days = new Set(c.map((w) => cmeSession(w.time))); // CME sessions, not UTC days
      if (c.length < cfg.minWicks || days.size < cfg.minWickDays) continue;
      const wickEdge = median(c.map((w) => w.extreme));
      const bodyEdge = median(c.map((w) => w.bodyEdge));
      const last = c[c.length - 1].idx;
      const after = bars.slice(last + 1, last + 1 + cfg.fastMoveBars);
      if (!after.length) continue;
      const away = side === "LOWER" ? Math.max(...after.map((b) => b.close)) - bodyEdge : bodyEdge - Math.min(...after.map((b) => b.close));
      if (away < cfg.fastMovePts) continue;
      const low = side === "LOWER" ? wickEdge : bodyEdge;
      const high = side === "LOWER" ? bodyEdge : wickEdge;
      if (high <= low) continue;
      // Midline = where the wicks stall: the price covered by the most wick spans (centre of the plateau).
      const lo = Math.floor(Math.min(...c.map((w) => Math.min(w.extreme, w.bodyEdge))));
      const hi = Math.ceil(Math.max(...c.map((w) => Math.max(w.extreme, w.bodyEdge))));
      let bestN = -1, from = lo, to = lo;
      for (let p = lo; p <= hi; p++) {
        const k = c.filter((w) => p >= Math.min(w.extreme, w.bodyEdge) && p <= Math.max(w.extreme, w.bodyEdge)).length;
        if (k > bestN) { bestN = k; from = to = p; } else if (k === bestN && to === p - 1) to = p;
      }
      const mid = Math.min(high, Math.max(low, (from + to) / 2));
      out.push({
        type: "REJECTION",
        side,
        low: tick(low), high: tick(high), mid: tick(mid),
        strength: +(c.length / cfg.minWicks).toFixed(2),
        evidence: {
          wickSide: side,
          wicks: c.map((w) => ({ time: w.time, extreme: w.extreme, bodyEdge: w.bodyEdge, wickPts: +w.wick.toFixed(2) })),
          wickCount: c.length,
          sessions: [...days],
          minWickPts: +minWick.toFixed(2),
          wickStallBand: [from, to],
          wicksAtStall: bestN,
          fastMoveAwayPts: +away.toFixed(2),
          fastMoveBars: after.length,
        },
      });
    }
  }
  return out;
}

// Heavy price action at a zone (ENGINE1.md: 40-60 pt spacing only with heavy price action):
// a REJECTION cluster (>= minWicks wicks, or a TIME node carrying one), or a TIME node with
// strength >= minNodeStrength AND >= heavyMinBodyCrossings candle bodies crossing its midline.
export function heavyAction(z, cfg = SURVEYOR_CONFIG) {
  if (z.type === "REJECTION" && z.evidence.wickCount >= cfg.minWicks) return "REJECTION_WICKS";
  if (z.evidence?.alsoRejection) return "REJECTION_WICKS";
  if (z.type === "TIME" && z.strength >= cfg.minNodeStrength && (z.evidence.bodyCrossingsAtMid ?? 0) >= cfg.heavyMinBodyCrossings) return "BODY_CROSSINGS";
  return null;
}

// Owner spacing. Merges < 40, and 40-60 unless both zones prove heavy action (keep stronger;
// TIME beats REJECTION and keeps the rejection as evidence). Labels every neighbour gap.
// Strength for merges (keep the stronger): how many windows found the level (recent / medium /
// all; v1 single-window = 1), then type (TIME > REJECTION > DEPARTURE), then strength. The tier is
// a label only and never decides a merge (owner, Dec 4 22:12 AZ).
const typeRank = (z) => (z.type === "TIME" ? 10 + Math.min(1, z.strength || 0) : z.type === "REJECTION" ? 5 + Math.min(1, (z.evidence?.wickCount || 0) / 100) : 2 + Math.min(1, (z.evidence?.departures || 0) / 100));
export const rankZone = (z) => 100 * (z.windows ? z.windows.length : 1) + typeRank(z);
const peakOf = (z) => (z.type === "TIME" ? z.evidence.profilePeak ?? z.mid : z.mid);
const logGeo = (z, step, detail) => { (z.geometry = z.geometry || []).push({ step, ...detail }); };
const absorb = (keep, gone, reason) => {
  keep.merged = keep.merged || [];
  keep.merged.push({ type: gone.type, low: gone.low, high: gone.high, mid: gone.mid, reason });
  if (gone.type === "REJECTION" && keep.type === "TIME") keep.evidence = { ...keep.evidence, alsoRejection: gone.evidence };
  if (gone.evidence?.alsoRejection && !keep.evidence.alsoRejection) keep.evidence = { ...keep.evidence, alsoRejection: gone.evidence.alsoRejection };
};

// Round numbers: a 100-level within roundEdgeExtendPts OUTSIDE an edge extends that edge to it.
export function extendToRoundNumbers(z, cfg = SURVEYOR_CONFIG) {
  const step = cfg.roundStepPts;
  const below = Math.floor(z.low / step) * step;
  if (below < z.low && z.low - below <= cfg.roundEdgeExtendPts) { logGeo(z, "ROUND_EXTEND", { edge: "low", from: z.low, to: below }); z.low = below; }
  const above = Math.ceil(z.high / step) * step;
  if (above > z.high && above - z.high <= cfg.roundEdgeExtendPts) { logGeo(z, "ROUND_EXTEND", { edge: "high", from: z.high, to: above }); z.high = above; }
  return z;
}

// Round-number extensions with the geometry re-check: a level goes to the nearest zone edge;
// the extension is kept only if the edge gap to the neighbour stays >= minEdgeGapPts.
export function applyRoundExtensions(zones, cfg = SURVEYOR_CONFIG) {
  const list = [...zones].sort((a, b) => b.mid - a.mid);
  const lo = Math.min(...list.map((z) => z.low)) - cfg.roundEdgeExtendPts;
  const hi = Math.max(...list.map((z) => z.high)) + cfg.roundEdgeExtendPts;
  for (let L = Math.ceil(lo / cfg.roundStepPts) * cfg.roundStepPts; L <= hi; L += cfg.roundStepPts) {
    if (list.some((z) => z.low <= L && L <= z.high)) continue;
    const cands = list
      .map((z) => ({ z, edge: L < z.low ? "low" : "high", d: L < z.low ? z.low - L : L - z.high }))
      .filter((c) => c.d <= cfg.roundEdgeExtendPts)
      .sort((x, y) => x.d - y.d);
    for (const c of cands) {
      const i = list.indexOf(c.z);
      const nb = c.edge === "low" ? list[i + 1] : list[i - 1];
      const gapAfter = nb ? (c.edge === "low" ? L - nb.high : nb.low - L) : Infinity;
      if (gapAfter < cfg.minEdgeGapPts) {
        logGeo(c.z, "ROUND_EXTEND_REJECTED", { edge: c.edge, level: L, reason: `would leave ${+gapAfter.toFixed(2)} pts to the next zone (< ${cfg.minEdgeGapPts})` });
        continue;
      }
      // Width re-check (Sentinel #602): the extended zone must stay within the width limit.
      const cap = maxWidthFor(c.z, cfg);
      const widthAfter = c.edge === "low" ? c.z.high - L : L - c.z.low;
      if (cap && widthAfter > cap + 1e-9) {
        logGeo(c.z, "ROUND_EXTEND_REJECTED", { edge: c.edge, level: L, reason: `would make the zone ${+widthAfter.toFixed(2)} wide (> ${cap}${c.z.tier === "MAJOR" ? ", MAJOR cap" : ""})` });
        continue;
      }
      logGeo(c.z, "ROUND_EXTEND", { edge: c.edge, from: c.z[c.edge], to: L });
      c.z[c.edge] = L;
      break;
    }
  }
  return list;
}

// Width: preferred maximum (owner: "up to ~40 where the volume edges support it"). A wider zone is
// trimmed to maxZoneWidthPts centred on its midline, kept inside the original edges.
export const maxWidthFor = (z, cfg = SURVEYOR_CONFIG) => (z.tier === "MAJOR" && cfg.majorMaxWidthPts ? Math.max(cfg.majorMaxWidthPts, cfg.maxZoneWidthPts || 0) : cfg.maxZoneWidthPts);

// A MAJOR zone may keep its volume edges up to majorMaxWidthPts (logged as WIDE_MAJOR).
export function trimToPreferredWidth(z, cfg = SURVEYOR_CONFIG) {
  if (!cfg.maxZoneWidthPts) return z;
  const w = z.high - z.low;
  const cap = z.tier === "MAJOR" && cfg.majorMaxWidthPts ? cfg.majorMaxWidthPts : cfg.maxZoneWidthPts;
  if (w > cfg.maxZoneWidthPts && w <= cap) {
    logGeo(z, "WIDE_MAJOR", { width: +w.toFixed(2), reason: `MAJOR zone: volume edges need ${+w.toFixed(2)} pts (> ${cfg.maxZoneWidthPts}, allowed up to ${cap})` });
    return z;
  }
  if (w <= cap) return z;
  const half = cap / 2;
  let lo = Math.max(z.low, z.mid - half);
  let hi = lo + cap;
  if (hi > z.high) { hi = z.high; lo = hi - cap; }
  logGeo(z, "TRIM", { from: [z.low, z.high], to: [tick(lo), tick(hi)], reason: `width ${+w.toFixed(2)} > ${cap}${cap > cfg.maxZoneWidthPts ? " (MAJOR cap)" : ""}: trimmed around the midline ${z.mid}` });
  if (cap > cfg.maxZoneWidthPts) logGeo(z, "WIDE_MAJOR", { width: cap, reason: `MAJOR zone kept ${cap} wide (volume edges were ${+w.toFixed(2)})` });
  z.low = tick(lo); z.high = tick(hi);
  return z;
}

// Width: minimum minZoneWidthPts, widened symmetrically around the midline.
export function ensureMinWidth(z, cfg = SURVEYOR_CONFIG) {
  const w = z.high - z.low;
  if (w >= cfg.minZoneWidthPts) return z;
  const half = cfg.minZoneWidthPts / 2;
  const lo = tick(Math.min(z.low, z.mid - half));
  const hi = tick(Math.max(z.high, z.mid + half));
  z.widthAdjusted = { from: [z.low, z.high], to: [lo, hi], reason: `width ${+w.toFixed(2)} < ${cfg.minZoneWidthPts}: widened symmetrically around the midline ${z.mid}` };
  logGeo(z, "WIDEN", z.widthAdjusted);
  z.low = lo; z.high = hi;
  return z;
}

// Resolve one neighbour pair on copies (up above dn). upper = zone above up, lower = zone below dn.
// Tighten toward the volume peaks first (never below the minimum width), then shift (owner
// approved: slide apart, width kept, midline fixed and inside, centre at most maxShiftPts off the
// midline, never into a neighbour's 40-pt room). Returns { ok, up, dn } (copies with logs).
export function fixPair(up0, dn0, upper, lower, cfg = SURVEYOR_CONFIG) {
  const U = { ...up0, geometry: [...(up0.geometry || [])] }, D = { ...dn0, geometry: [...(dn0.geometry || [])] };
  let gap = U.low - D.high;
  if (gap >= cfg.minEdgeGapPts - 1e-9) return { ok: true, up: U, dn: D };
  const split = (need, cU, cD) => {
    let x = Math.min(cU, need / 2), y = Math.min(cD, need / 2);
    if (x + y < need) { const rest = need - x - y; if (cU - x >= rest) x += rest; else y += Math.min(rest, cD - y); }
    return [Math.min(cU, Math.ceil(x * 4) / 4), Math.min(cD, Math.ceil(y * 4) / 4)];
  };
  const g0 = gap;
  {
    const need = cfg.minEdgeGapPts - gap;
    const cU = Math.max(0, Math.min(peakOf(U), U.mid, U.high - cfg.minZoneWidthPts) - U.low);
    const cD = Math.max(0, D.high - Math.max(peakOf(D), D.mid, D.low + cfg.minZoneWidthPts));
    const [tU, tD] = split(need, cU, cD);
    if (tU) { logGeo(U, "TIGHTEN", { edge: "low", from: U.low, to: tick(U.low + tU), reason: `edge gap ${+g0.toFixed(2)} < ${cfg.minEdgeGapPts}` }); U.low = tick(U.low + tU); }
    if (tD) { logGeo(D, "TIGHTEN", { edge: "high", from: D.high, to: tick(D.high - tD), reason: `edge gap ${+g0.toFixed(2)} < ${cfg.minEdgeGapPts}` }); D.high = tick(D.high - tD); }
    gap = U.low - D.high;
  }
  if (gap < cfg.minEdgeGapPts - 1e-9 && cfg.maxShiftPts > 0) {
    const need = cfg.minEdgeGapPts - gap;
    const cUp = (U.low + U.high) / 2, cDn = (D.low + D.high) / 2;
    const sU = Math.max(0, Math.min(cfg.maxShiftPts - (cUp - U.mid), U.mid - U.low, upper ? upper.low - U.high - cfg.minEdgeGapPts : Infinity));
    const sD = Math.max(0, Math.min(cfg.maxShiftPts - (D.mid - cDn), D.high - D.mid, lower ? D.low - lower.high - cfg.minEdgeGapPts : Infinity));
    if (sU + sD >= need - 1e-9) {
      const [x, y] = split(need, sU, sD);
      if (x) { logGeo(U, "SHIFT", { by: x, from: [U.low, U.high], to: [tick(U.low + x), tick(U.high + x)], reason: `edge gap ${+g0.toFixed(2)} < ${cfg.minEdgeGapPts}; midline ${U.mid} kept` }); U.low = tick(U.low + x); U.high = tick(U.high + x); }
      if (y) { logGeo(D, "SHIFT", { by: -y, from: [D.low, D.high], to: [tick(D.low - y), tick(D.high - y)], reason: `edge gap ${+g0.toFixed(2)} < ${cfg.minEdgeGapPts}; midline ${D.mid} kept` }); D.low = tick(D.low - y); D.high = tick(D.high - y); }
      gap = U.low - D.high;
    }
  }
  return { ok: gap >= cfg.minEdgeGapPts - 1e-9, up: U, dn: D, gap: +gap.toFixed(2) };
}

// Edge gap: minimum minEdgeGapPts between neighbours. Zones are placed strongest first; each new
// zone must fit between its placed neighbours (tighten, then shift, see fixPair). A zone that
// cannot fit is merged into the stronger neighbour it collides with (rejection kept as evidence).
export function enforceEdgeGaps(zones, cfg = SURVEYOR_CONFIG) {
  const placed = []; // sorted high -> low by mid
  for (const z0 of [...zones].sort((a, b) => rankZone(b) - rankZone(a) || b.mid - a.mid)) {
    const z = { ...z0, geometry: [...(z0.geometry || [])] };
    let k = placed.findIndex((p) => p.mid < z.mid);
    if (k < 0) k = placed.length;
    const above = placed[k - 1] || null, below = placed[k] || null;
    let A = above, Z = z, Bz = below, fail = null;
    if (A) {
      const r = fixPair(A, Z, placed[k - 2] || null, Bz, cfg);
      if (r.ok) { A = r.up; Z = r.dn; } else fail = { with: above, gap: r.gap };
    }
    if (!fail && Bz) {
      const r = fixPair(Z, Bz, A, placed[k + 1] || null, cfg);
      if (r.ok) { Z = r.up; Bz = r.dn; } else fail = { with: below, gap: r.gap };
    }
    if (fail) {
      const keep = fail.with;
      absorb(keep, z0, `EDGE_GAP_UNDER_${cfg.minEdgeGapPts}`);
      logGeo(keep, "MERGE", { absorbed: { type: z0.type, tier: z0.tier ?? null, low: z0.low, high: z0.high, mid: z0.mid }, reason: `edge gap ${fail.gap} < ${cfg.minEdgeGapPts} even after tightening and shifting; kept the stronger zone` });
      continue;
    }
    if (above) Object.assign(above, { low: A.low, high: A.high, geometry: A.geometry });
    if (below) Object.assign(below, { low: Bz.low, high: Bz.high, geometry: Bz.geometry });
    placed.splice(k, 0, Z);
  }
  return placed;
}

// Owner geometry (priority) then midline spacing labels.
export function applySpacing(zones, profile, cfg = SURVEYOR_CONFIG) {
  // Midline merges: < 40 always; 40-60 unless both zones prove heavy action.
  const rank = rankZone;
  const merged0 = [];
  for (const z of [...zones].sort((a, b) => rank(b) - rank(a))) {
    const near = merged0.find((k) => {
      const d = Math.abs(k.mid - z.mid);
      return d < cfg.mergeBelowPts || (d < cfg.heavyActionBelowPts && !(heavyAction(k, cfg) && heavyAction(z, cfg)));
    });
    if (near) absorb(near, z, Math.abs(near.mid - z.mid) < cfg.mergeBelowPts ? "UNDER_40" : "40_60_NO_HEAVY_ACTION");
    else merged0.push({ ...z, evidence: { ...z.evidence } });
  }
  // Geometry: min width -> min edge gap (tighten, else merge) -> round-number edges, each
  // extension re-checked against the width/gap rules (rejected if it would break the 40-pt gap).
  for (const z of merged0) { trimToPreferredWidth(z, cfg); ensureMinWidth(z, cfg); }
  const kept = enforceEdgeGaps(merged0, cfg);
  applyRoundExtensions(kept, cfg);
  return labelGaps(kept, profile, cfg);
}

// Midline-spacing labels between neighbouring zones (gap volume from the given profile).
export function labelGaps(kept, profile, cfg = SURVEYOR_CONFIG) {
  kept.sort((a, b) => b.mid - a.mid);
  const gaps = [];
  for (let i = 0; i + 1 < kept.length; i++) {
    const up = kept[i], dn = kept[i + 1];
    const dist = up.mid - dn.mid;
    // Gap volume between the zone edges, trimmed by half the smoothing window on each side
    // (smoothing bleeds each node a few points into the gap).
    const trim = cfg.smoothBins >> 1;
    const rel = up.low - dn.high > 2 * trim ? gapVolumeRel(profile, dn.high + trim, up.low - trim) : gapVolumeRel(profile, dn.high, up.low);
    let label;
    if (dist < cfg.heavyActionBelowPts) label = "TIGHT_HEAVY_ACTION";
    else if (dist <= cfg.normalMaxPts) label = "NORMAL";
    else label = rel !== null && rel < cfg.airPocketMaxRel ? "AIR_POCKET" : "MISSING_ZONE";
    const heavy = dist < cfg.heavyActionBelowPts ? { upper: heavyAction(up, cfg), lower: heavyAction(dn, cfg) } : undefined;
    const borderline = label === "AIR_POCKET" || label === "MISSING_ZONE" ? Math.abs(rel - cfg.airPocketMaxRel) < cfg.airPocketBorderline : false;
    gaps.push({ upperMid: up.mid, lowerMid: dn.mid, spacing: +dist.toFixed(2), edgeGap: +(up.low - dn.high).toFixed(2), gapFrom: dn.high, gapTo: up.low, gapVolumeRel: rel === null ? null : +rel.toFixed(3), label, borderline, ...(heavy !== undefined ? { heavyAction: heavy } : {}) });
    if (label === "AIR_POCKET") { up.airPocketBelow = true; dn.airPocketAbove = true; }
  }
  for (const z of kept) { z.airPocketAbove = !!z.airPocketAbove; z.airPocketBelow = !!z.airPocketBelow; z.width = +(z.high - z.low).toFixed(2); }
  return { zones: kept, gaps };
}

// Every 100-level in the survey range: inside/touching a zone, or listed with the nearest zone.
export function roundNumberLevels(zones, scope, cfg = SURVEYOR_CONFIG) {
  const out = [];
  for (let L = Math.ceil(scope.low / cfg.roundStepPts) * cfg.roundStepPts; L <= scope.high; L += cfg.roundStepPts) {
    const inside = zones.find((z) => z.low <= L && L <= z.high);
    if (inside) { out.push({ level: L, status: "IN_ZONE", zone: [inside.low, inside.high], mid: inside.mid }); continue; }
    let near = null, dist = Infinity;
    for (const z of zones) { const d = L < z.low ? z.low - L : L - z.high; if (d < dist) { dist = d; near = z; } }
    // WATCH: extending a zone to this 100 would have broken the 40-pt edge gap.
    // WATCH line: the level cannot be inside a zone without breaking the owner geometry, i.e. an
    // extension to it was rejected, or it sits in a gap between two zones that is too small to
    // hold its own zone (< minZoneWidth + 2 x minEdgeGap) and is too far to extend to.
    const rejected = zones.some((z) => (z.geometry || []).some((g) => g.step === "ROUND_EXTEND_REJECTED" && g.level === L));
    const above = zones.filter((z) => z.low > L).sort((a, b) => a.low - b.low)[0];
    const below = zones.filter((z) => z.high < L).sort((a, b) => b.high - a.high)[0];
    const room = above && below ? above.low - below.high : Infinity;
    const noRoom = room < cfg.minZoneWidthPts + 2 * cfg.minEdgeGapPts;
    const watch = rejected || noRoom;
    const rejReason = rejected ? zones.flatMap((z) => (z.geometry || []).filter((g) => g.step === "ROUND_EXTEND_REJECTED" && g.level === L).map((g) => g.reason))[0] : null;
    const reason = rejected ? `extending the nearest zone to it ${rejReason ? rejReason.replace(/^would /, "would ") : "would break the owner geometry"}` : noRoom ? `inside the ${+room.toFixed(2)}-pt room between ${below.low}-${below.high} and ${above.low}-${above.high}: too small for its own zone (needs ${cfg.minZoneWidthPts + 2 * cfg.minEdgeGapPts}) and more than ${cfg.roundEdgeExtendPts} pts from an edge` : undefined;
    out.push({ level: L, status: watch ? "WATCH" : "FLAGGED_ROUND_LEVEL", nearestZone: near ? [near.low, near.high] : null, nearestEdgeDistPts: near ? +dist.toFixed(2) : null, ...(reason ? { reason } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Multi-window candidates (owner decision Dec 4 22:12-22:19 AZ).

// Departure bases: a tight 1-5 bar base (height departureMinBasePts..departureMaxBasePts) followed
// within departureBars by a close >= max(3 x height, departureMinMovePts) beyond the base.
// Same-level bases (mid within sameLevelPts) on >= minDepartures distinct sessions = a candidate.
export function findDepartureBases(bars, cfg = SURVEYOR_CONFIG) {
  const bases = [];
  for (let i = 0; i < bars.length; i++) {
    for (let L = cfg.departureMaxBaseBars; L >= 1; L--) {
      if (i + L > bars.length) continue;
      const base = bars.slice(i, i + L);
      const hi = Math.max(...base.map((b) => b.high)), lo = Math.min(...base.map((b) => b.low));
      const h = hi - lo;
      if (h < cfg.departureMinBasePts || h > cfg.departureMaxBasePts) continue;
      const after = bars.slice(i + L, i + L + cfg.departureBars);
      if (!after.length) continue;
      const need = Math.max(cfg.departureMoveMult * h, cfg.departureMinMovePts);
      const up = Math.max(...after.map((b) => b.close)) - hi, dn = lo - Math.min(...after.map((b) => b.close));
      if (up >= need || dn >= need) {
        bases.push({ time: base[0].time, low: lo, high: hi, mid: (lo + hi) / 2, height: h, move: +Math.max(up, dn).toFixed(2), dir: up >= need ? "UP" : "DOWN" });
        i += L - 1;
        break;
      }
    }
  }
  const clusters = [];
  for (const b of bases.sort((x, y) => x.mid - y.mid)) {
    const c = clusters.find((k) => Math.abs(median(k.map((x) => x.mid)) - b.mid) <= cfg.sameLevelPts);
    if (c) c.push(b); else clusters.push([b]);
  }
  return clusters
    .filter((c) => new Set(c.map((b) => cmeSession(b.time))).size >= cfg.minDepartures)
    .map((c) => ({
      type: "DEPARTURE",
      low: tick(median(c.map((b) => b.low))), high: tick(median(c.map((b) => b.high))), mid: tick(median(c.map((b) => b.mid))),
      strength: +(c.length / cfg.minDepartures).toFixed(2),
      evidence: { departures: c.length, sessions: new Set(c.map((b) => cmeSession(b.time))).size, medianBasePts: +median(c.map((b) => b.height)).toFixed(2), medianMovePts: +median(c.map((b) => b.move)).toFixed(2), last: new Date(c[c.length - 1].time * 1000).toISOString() },
    }));
}

// Recent (last N CME sessions), medium (~6 months) and all-history windows of closed bars.
export function splitWindows(B, asOfSec, cfg = SURVEYOR_CONFIG) {
  const sess = [...new Set(B.map((b) => cmeSession(b.time)))];
  const keep = new Set(sess.slice(-cfg.recentSessions));
  return {
    recent: B.filter((b) => keep.has(cmeSession(b.time))),
    medium: B.filter((b) => b.time >= asOfSec - cfg.mediumDays * 86400),
    all: B,
  };
}

// Edges from a profile's volume drop-off around a midline (local peak within +-5 pts).
export function edgesAt(profile, mid, cfg = SURVEYOR_CONFIG) {
  if (!profile) return null;
  const m = profile.idx(mid);
  if (m < 0 || m >= profile.n) return null;
  let p = m;
  for (let k = Math.max(0, m - 5); k <= Math.min(profile.n - 1, m + 5); k++) if (profile.S[k] > profile.S[p]) p = k;
  if (profile.S[p] < cfg.recentMinRel) return null;
  const S = profile.S;
  let a = p, z = p;
  while (a > 0 && S[a - 1] >= cfg.edgeDrop * S[p] && S[a - 1] <= S[a] * cfg.edgeRiseTol) a--;
  while (z < S.length - 1 && S[z + 1] >= cfg.edgeDrop * S[p] && S[z + 1] <= S[z] * cfg.edgeRiseTol) z++;
  return { low: profile.price(a), high: profile.price(z), peak: profile.price(p), peakRel: +S[p].toFixed(3) };
}

// Runs of the profile below airPocketMaxRel inside the range, >= bigAirPocketMinPts long.
export function bigPictureAirPockets(profile, range, windowName, cfg = SURVEYOR_CONFIG) {
  const out = [];
  let start = null, sum = 0;
  const lo = Math.ceil(range.low), hi = Math.floor(range.high);
  for (let p = lo; p <= hi + 1; p++) {
    const i = profile.idx(p);
    const v = p <= hi && i >= 0 && i < profile.n ? profile.volN[i] : Infinity;
    if (v < cfg.airPocketMaxRel) { if (start === null) { start = p; sum = 0; } sum += v; }
    else if (start !== null) {
      if (p - start >= cfg.bigAirPocketMinPts) out.push({ window: windowName, low: start, high: p - 1, avgVolumeRel: +(sum / (p - start)).toFixed(3) });
      start = null;
    }
  }
  return out;
}

const WINDOW_ORDER = ["recent", "medium", "all"];
const TYPE_ORDER = ["TIME", "REJECTION", "DEPARTURE"];

// Union of every window's candidates; within sameLevelPts = one level. The level keeps every
// source; its primary source (midline, type) is the first by window (recent first) then type.
export function unionLevels(cands, cfg = SURVEYOR_CONFIG) {
  const levels = [];
  const prio = (c) => WINDOW_ORDER.indexOf(c.window) * 10 + TYPE_ORDER.indexOf(c.type);
  for (const c of [...cands].sort((a, b) => prio(a) - prio(b))) {
    const lv = levels.find((l) => Math.abs(l.primary.mid - c.mid) <= cfg.sameLevelPts);
    if (lv) lv.sources.push(c); else levels.push({ primary: c, sources: [c] });
  }
  return levels;
}

// Build zones from three windows: midline from the primary source, edges from the RECENT
// window's volume drop-off (medium fallback; a REJECTION-only level keeps its wick/body edges).
export function multiWindowZones(B, asOfSec, range, cfg = SURVEYOR_CONFIG, leftBars = null, basis = null) {
  const W = splitWindows(B, asOfSec, cfg);
  const prof = {};
  const cands = [];
  for (const w of WINDOW_ORDER) {
    const bars = W[w];
    if (bars.length < 10) { prof[w] = null; continue; }
    prof[w] = buildProfile(bars, cfg, range ? { lo: range.low - 50, hi: range.high + 50 } : null);
    for (const c of [...findTimeNodes(prof[w], cfg), ...findRejectionZones(bars, cfg), ...findDepartureBases(bars, cfg)]) cands.push({ ...c, window: w });
  }
  const levels = unionLevels(cands, cfg);
  const zones = levels.map((lv) => {
    const p = lv.primary;
    const z = { type: p.type, low: p.low, high: p.high, mid: p.mid, strength: p.strength, evidence: { ...p.evidence } };
    if (p.type === "REJECTION") z.side = p.side;
    const alsoRej = lv.sources.find((s) => s.type === "REJECTION" && p.type !== "REJECTION");
    if (alsoRej) z.evidence.alsoRejection = alsoRej.evidence;
    const onlyRejection = lv.sources.every((s) => s.type === "REJECTION");
    let edges = null, edgeWindow = null;
    if (!onlyRejection) {
      for (const w of ["recent", "medium"]) { edges = edgesAt(prof[w], z.mid, cfg); if (edges) { edgeWindow = w; break; } }
      if (edges) {
        z.low = Math.min(edges.low, z.mid); z.high = Math.max(edges.high, z.mid);
        z.evidence.profilePeak = edges.peak;
      }
    }
    z.evidence.edgesFrom = edges ? `${edgeWindow} volume drop-off` : p.type === "REJECTION" ? "wick cluster to body cluster" : `${p.window} ${p.type.toLowerCase()} candidate`;
    z.windows = [...new Set(lv.sources.map((s) => s.window))];
    z.sources = lv.sources.map((s) => ({ window: s.window, type: s.type, low: s.low, high: s.high, mid: s.mid, strength: s.strength }));
    // Tier (label only): MAJOR = TIME node on the medium/all-history profile + look-left score >= parameter.
    const bigNode = lv.sources.some((s) => s.type === "TIME" && (s.window === "medium" || s.window === "all"));
    let ll = null;
    if (leftBars) { ll = lookLeft(leftBars, z.mid, basis, asOfSec, cfg); z.evidence.recurrence = ll; z.recurrenceMonths = ll.scored.months; z.recurrenceEpisodes = ll.scored.episodes; z.recurrenceSpanMonths = ll.scored.spanMonths; z.recurrenceScore = ll.scored.score; }
    // Without look-left input MAJOR is never granted: tier UNSCORED (Sentinel #602).
    if (!leftBars) {
      z.tier = "UNSCORED";
      z.tierReason = `no look-left input${bigNode ? " (big-profile node present)" : ""}; ${p.type.toLowerCase()} (${z.windows.join("+")})`;
    } else {
      z.tier = bigNode && ll.scored.score >= cfg.majorMinLookLeftScore ? "MAJOR" : "MINOR";
      z.tierReason = z.tier === "MAJOR" ? `node on the ${lv.sources.filter((s) => s.type === "TIME" && s.window !== "recent").map((s) => s.window).join("+")} profile and look-left score ${ll.scored.score} >= ${cfg.majorMinLookLeftScore}` : bigNode ? `big-profile node but look-left score ${ll.scored.score} < ${cfg.majorMinLookLeftScore}` : `recent-structure ${p.type.toLowerCase()} (${z.windows.join("+")})`;
    }
    return z;
  });
  return { zones, profiles: prof, windows: Object.fromEntries(WINDOW_ORDER.map((w) => [w, W[w].length ? { bars: W[w].length, from: new Date(W[w][0].time * 1000).toISOString(), to: new Date(W[w][W[w].length - 1].time * 1000).toISOString() } : null])) };
}

// Answer key: owner zones vs proposals. HIT = a proposal overlaps the owner zone and its midline
// is within answerKeyMidPts. Every change must keep or improve this score on real data.
export function scoreAgainstOwner(proposals, ownerZones, cfg = SURVEYOR_CONFIG) {
  const rows = ownerZones.map((o) => {
    const om = o.mid ?? (o.low + o.high) / 2;
    let best = null;
    for (const p of proposals) {
      const ov = Math.max(0, Math.min(p.high, o.high) - Math.max(p.low, o.low));
      const d = p.mid - om;
      const hit = ov > 0 && Math.abs(d) <= cfg.answerKeyMidPts;
      const key = (hit ? 0 : 1e6) + Math.abs(d);
      if (!best || key < best.key) best = { key, hit, proposal: { low: p.low, high: p.high, mid: p.mid, type: p.type, tier: p.tier ?? null }, midOffset: +d.toFixed(2), overlapPts: +ov.toFixed(2) };
    }
    return { owner: { low: o.low, high: o.high, mid: om }, hit: !!best?.hit, nearest: best ? best.proposal : null, midOffset: best?.midOffset ?? null, overlapPts: best?.overlapPts ?? null };
  });
  const hits = rows.filter((r) => r.hit).length;
  // Midline error vs the answer key (owner-locked rules 2 and 5): average |proposal mid - owner mid|
  // over the found zones and over every owner zone (nearest proposal). Every code change must keep or
  // lower it on the real-data run.
  const abs = (list) => (list.length ? +(list.reduce((t, r) => t + Math.abs(r.midOffset), 0) / list.length).toFixed(2) : null);
  const withNearest = rows.filter((r) => r.midOffset !== null);
  const midlineError = { avgAbsFound: abs(rows.filter((r) => r.hit)), avgAbsAll: abs(withNearest), perZone: rows.map((r) => ({ ownerMid: r.owner.mid, midOffset: r.midOffset, hit: r.hit })) };
  return { hits, total: rows.length, score: rows.length ? +(hits / rows.length).toFixed(3) : 0, midlineError, rows };
}

// +-150 window; extend 150 pts past the outermost in-window zone when it is within one spacing
// of the edge (the owner's "next 150 pts").
export function scopeFor(price, zones, cfg = SURVEYOR_CONFIG) {
  let lo = price - cfg.windowPts, hi = price + cfg.windowPts;
  const inWin = zones.filter((z) => z.high >= lo && z.low <= hi);
  const notes = [];
  if (inWin.length) {
    const top = Math.max(...inWin.map((z) => z.mid));
    const bot = Math.min(...inWin.map((z) => z.mid));
    if (hi - top <= cfg.typicalSpacingPts) { hi = top + cfg.windowPts; notes.push(`extended up to ${tick(hi)} (last zone ${top} within one spacing of the window edge)`); }
    if (bot - lo <= cfg.typicalSpacingPts) { lo = bot - cfg.windowPts; notes.push(`extended down to ${tick(lo)} (last zone ${bot} within one spacing of the window edge)`); }
  } else {
    notes.push("no zone inside the +-150 window");
  }
  return { low: tick(lo), high: tick(hi), notes };
}

const overlapOfSmaller = (a, b) => {
  const i = Math.max(0, Math.min(a.high, b.high) - Math.max(a.low, b.low));
  const s = Math.min(a.high - a.low, b.high - b.low);
  return s > 0 ? i / s : 0;
};

// Registry entries usable for a survey basis: ACTIVE NEG on the same price basis. Entries on
// another basis are skipped (counted, never compared).
export function registryOnBasis(registry, basis) {
  const active = (registry?.zones || []).filter((r) => r.status === "ACTIVE" && r.kind === "NEG");
  if (!basis) return { usable: active, mismatched: [] };
  return { usable: active.filter((r) => !r.priceBasis || r.priceBasis === basis), mismatched: active.filter((r) => r.priceBasis && r.priceBasis !== basis).map((r) => r.stableId) };
}

// ZONE_REGISTRY rules: one MATCH (mid <= 10, overlap >= 50%) = matched. One BORDERLINE (mid
// 10-20 or overlap 30-50%) = owner decides. More than one candidate = owner decides
// (needsOwnerMatch with all candidates; never pick the nearest).
export function matchRegistry(z, registry, cfg = SURVEYOR_CONFIG, basis = null) {
  const { usable, mismatched } = registryOnBasis(registry, basis);
  const cands = [];
  for (const r of usable) {
    const dm = z.mid - r.mid;
    const ov = overlapOfSmaller(z, r);
    let q = null;
    if (Math.abs(dm) <= cfg.matchMidPts && ov >= cfg.matchOverlap) q = "MATCH";
    else if (Math.abs(dm) <= cfg.borderlineMidPts && ov >= cfg.borderlineOverlap) q = "BORDERLINE";
    if (q) cands.push({ stableId: r.stableId, quality: q, ownerLow: r.low, ownerHigh: r.high, ownerMid: r.mid, midOffset: +dm.toFixed(2), overlapOfSmaller: +ov.toFixed(2) });
  }
  const extra = mismatched.length ? { skippedOtherBasis: mismatched } : {};
  if (!cands.length) return mismatched.length ? { stableId: null, quality: "NONE", needsOwnerMatch: false, candidates: [], ...extra } : null;
  if (cands.length > 1) return { stableId: null, quality: "NEEDS_OWNER_MATCH", needsOwnerMatch: true, candidates: cands, ...extra };
  const c = cands[0];
  return { ...c, needsOwnerMatch: c.quality !== "MATCH", candidates: cands, ...extra };
}

// Recent fight price per zone (rule 11 UNCERTAIN check): median over recent visits of the whole-zone
// measure on closed 10m bars; relative-volume baseline = the 20 sessions before the recent window.
export function recentFightPrice(z, bars10m, recentStartSec, cfg = SURVEYOR_CONFIG) {
  if (!bars10m || !bars10m.length) return null;
  const recent = bars10m.filter((b) => b.time >= recentStartSec);
  const prior = bars10m.filter((b) => b.time < recentStartSec);
  const sess = [...new Set(prior.map((b) => cmeSession(b.time)))].slice(-R.baselineSessions);
  const keep = new Set(sess);
  const pv = prior.filter((b) => keep.has(cmeSession(b.time))).map((b) => b.volume).filter(Number.isFinite);
  const baseline10m = pv.length ? { avgVolume: pv.reduce((a, b) => a + b, 0) / pv.length, medianVolume: median(pv) } : undefined;
  const fights = [];
  let cur = [], last = null;
  const flush = () => { if (cur.length) { const f = fightPriceZone(z, { bars10m: cur.map((b) => ({ ...b, closed: true })), baseline10m }); if (f) fights.push(f.price); } cur = []; };
  for (const b of recent) {
    if (b.high < z.low || b.low > z.high) { if (last !== null && b.time - last > 3600) { flush(); last = null; } continue; }
    if (last !== null && b.time - last > 3600) flush();
    cur.push(b); last = b.time;
  }
  flush();
  return fights.length ? median(fights) : null;
}

export function surveyAsOf({ bars, asOfSec, fromSec = -Infinity, registry = null, cfg = SURVEYOR_CONFIG, basis = null, leftBars = null, range = null, bars10m = null }) {
  const B0 = closedBarsAsOf(bars, asOfSec, cfg.tfSec, fromSec);
  const unknown = B0.filter((b) => b.basis === "UNKNOWN").length;
  const latest = B0[B0.length - 1];
  // Fail loudly: never survey stale data when the newest bars are on an unknown or other contract.
  if (basis && latest && latest.basis && latest.basis !== basis && (latest.basis === "UNKNOWN" || latest.offsetToCurrent === null || latest.offsetToCurrent === undefined)) {
    throw new Error(`surveyor: latest closed bar (${new Date(latest.time * 1000).toISOString()}) is on ${latest.basis}, survey basis is ${basis}; refusing to survey stale data (update the contract map)`);
  }
  const B = basis ? onBasis(B0, basis) : B0; // never mix contracts unadjusted
  if (B.length < 10) return { asOf: asOfSec, basis, fromSec, barsUsed: B.length, price: latest?.close ?? null, scope: { low: null, high: null, notes: [] }, proposals: [], gaps: [], missedOwnerZones: [], warnings: [], notes: ["not enough closed bars"] };
  const price = B[B.length - 1].close;
  // Normalize the profile inside the survey range (fixed --range, else price +- 2 windows).
  const normWin = range ? { lo: range.low - 50, hi: range.high + 50 } : { lo: price - 2 * cfg.windowPts, hi: price + 2 * cfg.windowPts };
  let profile, raw, mw = null;
  if (cfg.multiWindow) {
    mw = multiWindowZones(B, asOfSec, { low: normWin.lo + 50, high: normWin.hi - 50 }, cfg, leftBars, basis);
    raw = mw.zones;
    profile = mw.profiles.recent || mw.profiles.medium || mw.profiles.all; // labels between zones: recent window
  } else {
    profile = buildProfile(B, cfg, normWin);
    raw = [...findTimeNodes(profile, cfg), ...findRejectionZones(B, cfg)];
  }
  let zones, gaps;
  if (cfg.rule11 && mw) {
    // Owner rule 11: midline from the left (older visits), width from the right (recent turns),
    // dead center; spacing tighten evenly -> shift whole zone -> merge.
    const W = splitWindows(B, asOfSec, cfg);
    const recentStart = W.recent.length ? W.recent[0].time : asOfSec;
    const older = B.filter((b) => b.time < recentStart);
    const closed10 = bars10m ? bars10m.filter((b) => b.time + 600 <= asOfSec && b.time >= fromSec) : null;
    const cands = raw.filter((z) => !range || (z.mid >= range.low - 60 && z.mid <= range.high + 60));
    const r11 = applyRule11(cands, { older, recent: W.recent, volumeBars: B, rank: rankZone, fightPriceOf: closed10 ? (z) => recentFightPrice(z, closed10, recentStart, cfg) : null });
    ({ zones, gaps } = labelGaps(r11, profile, cfg));
    for (const z of zones) z.width = +(z.high - z.low).toFixed(2);
  } else ({ zones, gaps } = applySpacing(raw, profile, cfg));
  const scope = range ? { low: range.low, high: range.high, notes: [`fixed range ${range.low}-${range.high}`] } : scopeFor(price, zones, cfg);
  const notes = [...scope.notes];
  if (scope.high > profile.high) notes.push(`no history above ${profile.high}: only REJECTION zones and air pockets can be proposed there`);
  if (scope.low < profile.low) notes.push(`no history below ${profile.low}: only REJECTION zones and air pockets can be proposed there`);
  const proposals = zones
    .filter((z) => z.high >= scope.low && z.low <= scope.high)
    .map((z) => {
      const m = matchRegistry(z, registry, cfg, basis);
      const out = { ...z, matchedStableId: m && m.quality === "MATCH" ? m.stableId : null, registryMatch: m };
      if (leftBars && !out.evidence?.recurrence) {
        const L = lookLeft(leftBars, z.mid, basis, asOfSec, cfg);
        out.evidence = { ...z.evidence, recurrence: L };
        out.recurrenceMonths = L.scored.months;
        out.recurrenceEpisodes = L.scored.episodes;
        out.recurrenceSpanMonths = L.scored.spanMonths;
        out.recurrenceScore = L.scored.score;
      }
      return out;
    });
  const inScopeGaps = gaps.filter((g) => g.upperMid >= scope.low && g.lowerMid <= scope.high);
  // Owner zones in scope that no proposal matches = missed.
  const { usable: regUsable, mismatched } = registryOnBasis(registry, basis);
  if (mismatched.length) notes.push(`${mismatched.length} registry zones are on another price basis than ${basis} and were not compared: ${mismatched.join(", ")}`);
  const missed = regUsable
    .filter((r) => r.high >= scope.low && r.low <= scope.high)
    .filter((r) => !proposals.some((p) => (p.registryMatch?.candidates || []).some((c) => c.stableId === r.stableId)))
    .map((r) => ({ stableId: r.stableId, low: r.low, high: r.high, mid: r.mid }));
  if (basis && B.length < B0.length) notes.push(`${B0.length - B.length} bars on another contract without a known offset were left out (basis ${basis})`);
  const warnings = unknown ? [`${unknown} closed bars have an UNKNOWN contract and were left out`] : [];
  const rounds = roundNumberLevels(proposals, scope, cfg);
  let bigAir = null;
  if (mw) {
    bigAir = [];
    for (const w of ["all", "medium"]) if (mw.profiles[w]) bigAir.push(...bigPictureAirPockets(mw.profiles[w], scope, w, cfg));
    for (const p of proposals) {
      const inside = bigAir.filter((a) => p.mid >= a.low && p.mid <= a.high).map((a) => a.window);
      p.inBigPictureAirPocket = inside.length ? inside : null;
      if (p.tier !== "MAJOR" && inside.length) p.tierReason += `; inside the ${inside.join("/")} big-profile air pocket`;
    }
  }
  return { asOf: asOfSec, basis, fromSec, unknownBars: unknown, warnings, barsUsed: B.length, firstBar: B[0].time, lastBar: B[B.length - 1].time, price, scope, proposals, gaps: inScopeGaps, roundNumberLevels: rounds, bigPictureAirPockets: bigAir, windows: mw ? mw.windows : null, missedOwnerZones: missed, notes };
}

// Walk forward bar by bar (no lookahead) and keep proposal identity: same type and midline
// within trackMidPts of a live proposal = same proposalId, keeps firstProposedAt.
export function walkForward({ bars, fromSec, toSec, stepSec, registry = null, cfg = SURVEYOR_CONFIG, warmupBars = 24, basis = null, leftBars = null, range = null, bars10m = null }) {
  const live = [];
  let seq = 0;
  let last = null;
  const times = [];
  for (let t = fromSec + warmupBars * cfg.tfSec; t <= toSec; t += stepSec || cfg.tfSec) times.push(t);
  if (!times.length || times[times.length - 1] !== toSec) times.push(toSec);
  for (const t of times) {
    // Look-left recurrence is only computed at the final step (it does not change identity).
    const r = surveyAsOf({ bars, asOfSec: t, fromSec, registry, cfg, basis, range, leftBars: t === times[times.length - 1] ? leftBars : null, bars10m: t === times[times.length - 1] ? bars10m : null });
    for (const p of r.proposals) {
      let k = live.find((x) => x.type === p.type && Math.abs(x.mid - p.mid) <= cfg.trackMidPts);
      if (!k) {
        seq += 1;
        k = { proposalId: `E1S-${p.type === "TIME" ? "T" : p.type === "DEPARTURE" ? "D" : "R"}-${String(seq).padStart(3, "0")}`, type: p.type, mid: p.mid, firstProposedAt: new Date(t * 1000).toISOString() };
        live.push(k);
      }
      k.mid = p.mid;
      k.low = p.low; k.high = p.high; k.tier = p.tier ?? null;
      k.lastSeenAt = new Date(t * 1000).toISOString();
      k.timesSeen = (k.timesSeen || 0) + 1;
      (k.sessions = k.sessions || new Set()).add(cmeSession(t - 1));
      p.proposalId = k.proposalId;
      p.firstProposedAt = k.firstProposedAt;
    }
    last = r;
  }
  // Zones are never retired (owner-locked rule 6, engine1Rules.neverRetire): a proposal that was
  // formed earlier but is not redrawn in the final survey is kept and listed, never dropped.
  if (last && cfg.neverRetire !== false) {
    const ids = new Set(last.proposals.map((p) => p.proposalId));
    // Only proposals that lasted >= retainMinSessions CME sessions count as formed; shorter-lived
    // ones are reported separately as transient.
    const gone = live.filter((k) => !ids.has(k.proposalId)).map((k) => ({ proposalId: k.proposalId, type: k.type, low: k.low, high: k.high, mid: k.mid, tier: k.tier, firstProposedAt: k.firstProposedAt, lastSeenAt: k.lastSeenAt, timesSeen: k.timesSeen, sessionsSeen: k.sessions.size }));
    last.retainedProposals = gone.filter((k) => k.sessionsSeen >= cfg.retainMinSessions).map((k) => ({ ...k, status: "RETAINED_NOT_REDRAWN" })).sort((a, b) => b.mid - a.mid);
    last.transientProposals = gone.filter((k) => k.sessionsSeen < cfg.retainMinSessions).map((k) => ({ ...k, status: "TRANSIENT" })).sort((a, b) => b.mid - a.mid);
  }
  return last;
}

// Shadow record shape for the Engine 18 amber toggle.
export function toShadowRecord(p) {
  return {
    proposalId: p.proposalId ?? null,
    type: p.type,
    low: p.low, high: p.high, mid: p.mid, width: p.width ?? +(p.high - p.low).toFixed(2),
    evidence: p.evidence,
    widthAdjusted: p.widthAdjusted ?? null,
    tier: p.tier ?? null,
    windows: p.windows ?? null,
    geometry: p.geometry ?? [],
    airPocketAbove: p.airPocketAbove, airPocketBelow: p.airPocketBelow,
    matchedStableId: p.matchedStableId,
    recurrenceMonths: p.recurrenceMonths ?? null,
    recurrenceEpisodes: p.recurrenceEpisodes ?? null,
    recurrenceSpanMonths: p.recurrenceSpanMonths ?? null,
    recurrenceScore: p.recurrenceScore ?? null,
    firstProposedAt: p.firstProposedAt ?? null,
  };
}

// Plain-language owner note: found / missed / new. Descriptive only.
export function ownerNote(r) {
  const lines = [];
  lines.push(`Price ${r.price}. Looked at ${r.scope.low}-${r.scope.high}.`);
  for (const p of [...r.proposals].sort((a, b) => b.mid - a.mid)) {
    const m = p.registryMatch;
    const kind = (p.tier ? `${p.tier} ` : "") + (p.type === "TIME" ? `time zone (volume node${p.evidence.alsoRejection ? `, plus ${p.evidence.alsoRejection.wickCount} rejection wicks` : ""})` : p.type === "DEPARTURE" ? `departure base (${p.evidence.departures} departures)` : `rejection zone (${p.evidence.wickCount} wicks)`);
    if (m && m.quality === "MATCH") lines.push(`FOUND ${m.stableId} ${m.ownerLow}-${m.ownerHigh}: ${kind} ${p.low}-${p.high}, midline ${p.mid} (${m.midOffset >= 0 ? "+" : ""}${m.midOffset} vs yours).`);
    else if (m && m.quality === "NEEDS_OWNER_MATCH") lines.push(`MORE THAN ONE of your zones fits ${kind} ${p.low}-${p.high} (midline ${p.mid}): ${m.candidates.map((c) => `${c.stableId} ${c.ownerLow}-${c.ownerHigh} (${c.midOffset >= 0 ? "+" : ""}${c.midOffset})`).join(", ")}; your call which one.`);
    else if (m && m.quality === "BORDERLINE") lines.push(`CLOSE to ${m.stableId} ${m.ownerLow}-${m.ownerHigh}: ${kind} ${p.low}-${p.high}, midline ${p.mid} is ${m.midOffset} pts from yours (${m.ownerMid}); your call.`);
    else lines.push(`NEW: ${kind} ${p.low}-${p.high}, midline ${p.mid}; no zone of yours here.`);
    const offs = (m?.candidates || []).filter((c) => Math.abs(c.midOffset) > 5);
    if (p.type === "TIME" && offs.length) {
      const e = p.evidence;
      for (const c of offs) {
        const pts = [e.profilePeak, e.volumeOnlyPeak, e.mostBodyCrossed];
        const side = pts.every((x) => x < c.ownerMid) ? "below" : pts.every((x) => x > c.ownerMid) ? "above" : "around";
        lines.push(`   Why the offset vs ${c.stableId}: the volume+time peak is ${e.profilePeak}, the volume-only peak ${e.volumeOnlyPeak} and the most body-crossed price ${e.mostBodyCrossed}, all ${side} your midline ${c.ownerMid}.`);
      }
    }
    const L = p.evidence.recurrence;
    if (L) {
      const un = L.unadjusted.filter((u) => u.episodes).map((u) => `${u.basis} ${u.episodes} (${u.monthList.join(", ")})`);
      lines.push(`   Look left: ${L.scored.episodes} episodes (${L.scored.sessions} sessions) spanning ${L.scored.spanMonths} months (first to last), score ${L.scored.score}, on ${L.basis}${un.length ? `; older contracts, NOT adjusted, not scored: ${un.join("; ")}` : ""}.`);
    }
  }
  for (const g of r.proposals.flatMap((p) => (p.geometry || []).map((x) => ({ p, x })))) {
    const { p, x } = g;
    if (x.step === "SHIFT") lines.push(`   Geometry ${p.mid}: shifted ${x.by > 0 ? "up" : "down"} ${Math.abs(x.by)} to ${x.to[0]}-${x.to[1]} (${x.reason}).`);
    if (x.step === "WIDE_MAJOR") lines.push(`   Geometry ${p.mid}: wider than 40 (${x.reason}).`);
    if (x.step === "TRIM") lines.push(`   Geometry ${p.mid}: trimmed to ${x.to[0]}-${x.to[1]} (${x.reason}).`);
    if (x.step === "WIDEN") lines.push(`   Geometry ${p.mid}: widened to ${x.to[0]}-${x.to[1]} (${x.reason}).`);
    if (x.step === "TIGHTEN") lines.push(`   Geometry ${p.mid}: ${x.edge} edge ${x.from} -> ${x.to} (${x.reason}).`);
    if (x.step === "MERGE") lines.push(`   Geometry ${p.mid}: absorbed ${x.absorbed.type} ${x.absorbed.low}-${x.absorbed.high} (${x.reason}).`);
    if (x.step === "ROUND_EXTEND_REJECTED") lines.push(`   Geometry ${p.mid}: did not extend to ${x.level} (${x.reason}).`);
    if (x.step === "ROUND_EXTEND") lines.push(`   Geometry ${p.mid}: ${x.edge} edge ${x.from} -> ${x.to} to include the round number.`);
  }
  for (const a of r.bigPictureAirPockets || []) lines.push(`BIG-PICTURE AIR POCKET (${a.window} profile) ${a.low}-${a.high}, volume ${a.avgVolumeRel} of the peak.`);
  for (const L of r.roundNumberLevels || []) if (L.status !== "IN_ZONE") lines.push(`ROUND ${L.level}${L.status === "WATCH" ? " WATCH LINE" : ""}: not in a zone (nearest zone ${L.nearestZone ? L.nearestZone.join("-") : "none"}, ${L.nearestEdgeDistPts} pts from its edge)${L.reason ? `; ${L.reason}` : ""}.`);
  for (const z of r.missedOwnerZones || []) lines.push(`MISSED ${z.stableId} ${z.low}-${z.high}: no node or wick cluster found.`);
  for (const g of r.gaps) {
    if (g.label === "AIR_POCKET") lines.push(`AIR POCKET ${g.gapFrom}-${g.gapTo} (${g.spacing} pts between midlines, volume ${g.gapVolumeRel} of the biggest peak${g.borderline ? ", borderline" : ""}).`);
    if (g.label === "MISSING_ZONE") lines.push(`GAP ${g.lowerMid}->${g.upperMid} is ${g.spacing} pts with volume ${g.gapVolumeRel} of the peak${g.borderline ? " (borderline air pocket)" : ""}: a zone may be missing.`);
    if (g.label === "TIGHT_HEAVY_ACTION") lines.push(`TIGHT ${g.lowerMid}->${g.upperMid} only ${g.spacing} pts, kept because both show heavy price action (${g.heavyAction.upper} / ${g.heavyAction.lower}).`);
  }
  for (const n of r.notes) lines.push(`Note: ${n}.`);
  for (const w of r.warnings || []) lines.push(`WARNING: ${w}.`);
  if (Number.isFinite(r.fromSec)) lines.push(`Note: results depend on where the lookback starts (${new Date(r.fromSec * 1000).toISOString()}); a different start can merge or move nodes.`);
  return lines;
}

// ---------------------------------------------------------------------------------------
// Price basis. Every input series carries its contract basis; contracts are never mixed
// unadjusted. segments: [{ basis, fromSec, toSec, offsetToCurrent|null }] (null = unadjusted).
// segments: [{ basis, fromSec, toSec (null = open-ended), offsetTo: { <basis>: pts } }]. The
// offset to the survey basis is 0 on the same contract, the listed offset if known, else null
// (unadjusted: never mixed in). A legacy offsetToCurrent field is honoured when no basis is given.
export function tagBasis(bars, segments, basis = null) {
  return bars.map((b) => {
    const seg = segments.find((s) => b.time >= s.fromSec && (s.toSec === null || s.toSec === undefined || b.time < s.toSec));
    if (!seg) return { ...b, basis: "UNKNOWN", offsetToCurrent: null };
    let off;
    if (basis) off = seg.basis === basis ? 0 : seg.offsetTo?.[basis] ?? null;
    else off = seg.offsetToCurrent ?? null;
    return { ...b, basis: seg.basis, offsetToCurrent: off };
  });
}

// Bars usable on the current basis: same basis as-is, other bases only with a known offset.
export function onBasis(bars, basis) {
  const out = [];
  for (const b of bars) {
    if (!b.basis || b.basis === basis) out.push(b);
    else if (b.offsetToCurrent !== null && b.offsetToCurrent !== undefined) {
      const o = b.offsetToCurrent;
      out.push({ ...b, open: b.open + o, high: b.high + o, low: b.low + o, close: b.close + o, basis, adjustedFrom: b.basis });
    }
  }
  return out;
}

// Recurrence of a negotiated midline: separate episodes where price consolidated (>= recurMinBars
// bodies crossing mid +- tol) or turned (swing high/low inside the band). OHLC only.
//
// Owner rule (Dec 4 11:37 AZ): "The longer you go back, the more powerful the midline."
// score = log2(1 + spanMonths) * log2(1 + episodes), span = FIRST -> LAST qualifying episode
// (how long the level kept being defended, not its age). A level needs >= 2 episodes to score
// above zero: one old visit is not a recurrence (Sentinel / Engine 1 Manager, Dec 4: repeated
// defenses matter; age alone does not). Starting formula; change only with the Manager + owner.
export function recurrenceScore(spanMonths, episodes) {
  return episodes >= 2 ? +(Math.log2(1 + Math.max(0, spanMonths)) * Math.log2(1 + episodes)).toFixed(3) : 0;
}

export function recurrence(bars, mid, cfg = SURVEYOR_CONFIG, asOfSec = null) {
  const lo = mid - cfg.recurTolPts, hi = mid + cfg.recurTolPts;
  const k = cfg.recurSwingBars;
  const touches = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const body = Math.min(b.open, b.close) <= hi && Math.max(b.open, b.close) >= lo;
    let swing = false;
    if (i >= k && i + k < bars.length) {
      const w = bars.slice(i - k, i + k + 1);
      if (b.low >= lo && b.low <= hi && w.every((x) => x.low >= b.low)) swing = true;
      if (b.high >= lo && b.high <= hi && w.every((x) => x.high <= b.high)) swing = true;
    }
    if (body || swing) touches.push({ time: b.time, body, swing });
  }
  const episodes = [];
  for (const t of touches) {
    const e = episodes[episodes.length - 1];
    if (e && t.time - e.to <= cfg.recurGapDays * 86400) { e.to = t.time; e.bars += t.body ? 1 : 0; e.turns += t.swing ? 1 : 0; e.sessions.add(cmeSession(t.time)); }
    else episodes.push({ from: t.time, to: t.time, bars: t.body ? 1 : 0, turns: t.swing ? 1 : 0, sessions: new Set([cmeSession(t.time)]) });
  }
  const real = episodes.filter((e) => e.bars >= cfg.recurMinBars || e.turns > 0);
  const months = [...new Set(real.map((e) => cmeSession(e.from).slice(0, 7)))]; // session month
  // Sessions only from qualifying episodes; span = first -> last qualifying episode.
  const sessions = new Set(real.flatMap((e) => [...e.sessions])).size;
  const spanDays = real.length ? (real[real.length - 1].to - real[0].from) / 86400 : 0;
  const spanMonths = spanDays / 30.44;
  return {
    mid, tolPts: cfg.recurTolPts,
    episodes: real.length,
    sessions,
    months: months.length,
    spanDays: +spanDays.toFixed(1),
    spanMonths: +spanMonths.toFixed(2),
    score: recurrenceScore(spanMonths, real.length),
    monthList: months,
    episodeList: real.map((e) => ({ fromSession: cmeSession(e.from), toSession: cmeSession(e.to), bodyBars: e.bars, turns: e.turns, sessions: e.sessions.size })),
    lastSeen: real.length ? cmeSession(real[real.length - 1].to) : null,
    firstSeen: real.length ? cmeSession(real[0].from) : null,
  };
}

// Look-left report: recurrence on the current basis (scored) and, separately, raw hits on
// older contracts with no known offset (flagged UNADJUSTED, never scored).
export function lookLeft(leftBars, mid, basis, asOfSec, cfg = SURVEYOR_CONFIG) {
  // A bar is usable only if its timeframe is known and its whole interval ended by T.
  const noTf = leftBars.filter((b) => !(b.tfSec > 0)).length;
  const past = leftBars.filter((b) => b.tfSec > 0 && b.time + b.tfSec <= asOfSec);
  const scored = recurrence(onBasis(past, basis), mid, cfg, asOfSec);
  const other = past.filter((b) => b.basis && b.basis !== basis && (b.offsetToCurrent === null || b.offsetToCurrent === undefined));
  const byBasis = {};
  for (const b of other) (byBasis[b.basis] = byBasis[b.basis] || []).push(b);
  const unadjusted = Object.entries(byBasis).map(([bs, B]) => {
    const r = recurrence(B, mid, cfg, asOfSec);
    return { basis: bs, flag: "UNADJUSTED_CONTRACT_NOT_SCORED", ...r, score: null };
  });
  return { basis, scored, unadjusted, excludedNoTimeframe: noTf };
}

// Engine 18 zone history (evidence only; covers Dec 4 2026 10:30 AZ onward). doc = the per-zone
// response of GET /api/v1/engine18/zone-history?zoneId=... Returns a compact summary or null.
// asOfMs: records after the survey time are dropped (no lookahead).
export function summarizeZoneHistory(doc, asOfMs = Infinity) {
  const all = Array.isArray(doc?.records) ? doc.records : [];
  const recs = all.filter((r) => Number.isFinite(r.t) && r.t <= asOfMs);
  if (!recs.length) return null;
  const last = recs[recs.length - 1];
  const withPoc = [...recs].reverse().find((r) => r.profile && r.profile.poc !== null && r.profile.poc !== undefined) || last;
  const votes = last.levels ? Object.fromEntries(Object.entries(last.levels).map(([k, v]) => [k, v?.vote ?? null])) : null;
  const turns = recs.reduce((n, r) => n + (Array.isArray(r.turns) ? r.turns.length : 0), 0);
  return {
    zoneId: doc.zoneId ?? last.zoneId ?? null,
    stableId: doc.stableId ?? last.stableId ?? null,
    contract: last.contract ?? null,
    lo: last.lo ?? null, hi: last.hi ?? null, mid: last.mid ?? null,
    records: recs.length,
    sessions: [...new Set(recs.map((r) => r.sessionDate).filter(Boolean))],
    from: new Date(recs[0].t).toISOString(),
    to: new Date(last.t).toISOString(),
    inZonePoc: withPoc.profile?.poc ?? null,
    pocVsMidPts: withPoc.profile?.pocVsMidPts ?? null,
    dropOff: withPoc.profile?.dropOff ?? null,
    buyPct: withPoc.profile?.buyPct ?? null,
    votes,
    candleTurns: turns,
    profile5dPoc: Number.isFinite(asOfMs) ? null : doc.profile5d?.poc ?? null, // rolling 5-day profile has no time stamp: dropped when cut at --asof
    droppedAfterAsOf: all.length - recs.length,
    note: "Engine 18 live evidence only (from Dec 4 2026 10:30 AZ); not used for proposals",
  };
}
