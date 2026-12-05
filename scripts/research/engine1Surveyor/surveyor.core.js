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
  // geometry (OWNER-LOCKED Dec 4 2026 17:04 AZ, ENGINE1.md item 9) — takes priority over spacing labels
  minZoneWidthPts: 35,    // top to bottom
  maxZoneWidthPts: 40,    // owner "preferred up to ~40": wider nodes are trimmed to 40 around the midline (null = off)
  minEdgeGapPts: 40,      // top of one zone -> bottom of the next
  // round numbers (owner, ENGINE1.md item 10)
  roundStepPts: 100,
  roundEdgeExtendPts: 10, // a 100-level within 10 pts outside an edge extends that edge to include it
  roundMidPts: 5,         // midline candidates within 5 pts of a 100 ...
  roundMidBonus: 0.05,    // ... get this bonus on the 0..1 midline score (logged)
  // scope (owner)
  windowPts: 150,
  typicalSpacingPts: 81,
  // registry matching (docs/engine1/ZONE_REGISTRY.md)
  matchMidPts: 10,
  matchOverlap: 0.5,
  borderlineMidPts: 20,
  borderlineOverlap: 0.3,
  trackMidPts: 10,        // walk-forward: same proposal if same type and midline within 10 pts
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
const rankZone = (z) => (z.type === "TIME" ? 10 + z.strength : z.evidence.wickCount);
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
      logGeo(c.z, "ROUND_EXTEND", { edge: c.edge, from: c.z[c.edge], to: L });
      c.z[c.edge] = L;
      break;
    }
  }
  return list;
}

// Width: preferred maximum (owner: "up to ~40 where the volume edges support it"). A wider zone is
// trimmed to maxZoneWidthPts centred on its midline, kept inside the original edges.
export function trimToPreferredWidth(z, cfg = SURVEYOR_CONFIG) {
  if (!cfg.maxZoneWidthPts) return z;
  const w = z.high - z.low;
  if (w <= cfg.maxZoneWidthPts) return z;
  const half = cfg.maxZoneWidthPts / 2;
  let lo = Math.max(z.low, z.mid - half);
  let hi = lo + cfg.maxZoneWidthPts;
  if (hi > z.high) { hi = z.high; lo = hi - cfg.maxZoneWidthPts; }
  logGeo(z, "TRIM", { from: [z.low, z.high], to: [tick(lo), tick(hi)], reason: `width ${+w.toFixed(2)} > ${cfg.maxZoneWidthPts}: trimmed around the midline ${z.mid}` });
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

// Edge gap: minimum minEdgeGapPts between neighbours (sorted high -> low). Tighten both facing
// edges toward each zone's volume peak (never past the peak or midline, never below the minimum
// width); if still short, merge and keep the stronger zone.
export function enforceEdgeGaps(zones, cfg = SURVEYOR_CONFIG) {
  const list = [...zones].sort((a, b) => b.mid - a.mid);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i + 1 < list.length; i++) {
      const up = list[i], dn = list[i + 1];
      let gap = up.low - dn.high;
      if (gap >= cfg.minEdgeGapPts) continue;
      const capUp = Math.max(0, Math.min(peakOf(up), up.mid, up.high - cfg.minZoneWidthPts) - up.low);
      const capDn = Math.max(0, dn.high - Math.max(peakOf(dn), dn.mid, dn.low + cfg.minZoneWidthPts));
      const need = cfg.minEdgeGapPts - gap;
      if (capUp + capDn >= need) {
        let takeUp = Math.min(capUp, need / 2), takeDn = Math.min(capDn, need / 2);
        if (takeUp + takeDn < need) { const rest = need - takeUp - takeDn; if (capUp - takeUp >= rest) takeUp += rest; else takeDn += rest; }
        takeUp = Math.ceil(takeUp * 4) / 4; takeDn = Math.ceil(takeDn * 4) / 4;
        if (takeUp) { logGeo(up, "TIGHTEN", { edge: "low", from: up.low, to: up.low + takeUp, reason: `edge gap ${+gap.toFixed(2)} < ${cfg.minEdgeGapPts}` }); up.low = tick(up.low + takeUp); }
        if (takeDn) { logGeo(dn, "TIGHTEN", { edge: "high", from: dn.high, to: dn.high - takeDn, reason: `edge gap ${+gap.toFixed(2)} < ${cfg.minEdgeGapPts}` }); dn.high = tick(dn.high - takeDn); }
        gap = up.low - dn.high;
      }
      if (gap < cfg.minEdgeGapPts - 1e-9) {
        const [keep, gone] = rankZone(up) >= rankZone(dn) ? [up, dn] : [dn, up];
        absorb(keep, gone, `EDGE_GAP_UNDER_${cfg.minEdgeGapPts}`);
        logGeo(keep, "MERGE", { absorbed: { type: gone.type, low: gone.low, high: gone.high, mid: gone.mid }, reason: `edge gap ${+gap.toFixed(2)} < ${cfg.minEdgeGapPts} after tightening` });
        list.splice(list.indexOf(gone), 1);
        changed = true;
        break;
      }
    }
  }
  return list;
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
    out.push({ level: L, status: "FLAGGED_ROUND_LEVEL", nearestZone: near ? [near.low, near.high] : null, nearestEdgeDistPts: near ? +dist.toFixed(2) : null });
  }
  return out;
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

export function surveyAsOf({ bars, asOfSec, fromSec = -Infinity, registry = null, cfg = SURVEYOR_CONFIG, basis = null, leftBars = null, range = null }) {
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
  const profile = buildProfile(B, cfg, normWin);
  const raw = [...findTimeNodes(profile, cfg), ...findRejectionZones(B, cfg)];
  const { zones, gaps } = applySpacing(raw, profile, cfg);
  const scope = range ? { low: range.low, high: range.high, notes: [`fixed range ${range.low}-${range.high}`] } : scopeFor(price, zones, cfg);
  const notes = [...scope.notes];
  if (scope.high > profile.high) notes.push(`no history above ${profile.high}: only REJECTION zones and air pockets can be proposed there`);
  if (scope.low < profile.low) notes.push(`no history below ${profile.low}: only REJECTION zones and air pockets can be proposed there`);
  const proposals = zones
    .filter((z) => z.high >= scope.low && z.low <= scope.high)
    .map((z) => {
      const m = matchRegistry(z, registry, cfg, basis);
      const out = { ...z, matchedStableId: m && m.quality === "MATCH" ? m.stableId : null, registryMatch: m };
      if (leftBars) {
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
  return { asOf: asOfSec, basis, fromSec, unknownBars: unknown, warnings, barsUsed: B.length, firstBar: B[0].time, lastBar: B[B.length - 1].time, price, scope, proposals, gaps: inScopeGaps, roundNumberLevels: rounds, missedOwnerZones: missed, notes };
}

// Walk forward bar by bar (no lookahead) and keep proposal identity: same type and midline
// within trackMidPts of a live proposal = same proposalId, keeps firstProposedAt.
export function walkForward({ bars, fromSec, toSec, stepSec, registry = null, cfg = SURVEYOR_CONFIG, warmupBars = 24, basis = null, leftBars = null, range = null }) {
  const live = [];
  let seq = 0;
  let last = null;
  const times = [];
  for (let t = fromSec + warmupBars * cfg.tfSec; t <= toSec; t += stepSec || cfg.tfSec) times.push(t);
  if (!times.length || times[times.length - 1] !== toSec) times.push(toSec);
  for (const t of times) {
    // Look-left recurrence is only computed at the final step (it does not change identity).
    const r = surveyAsOf({ bars, asOfSec: t, fromSec, registry, cfg, basis, range, leftBars: t === times[times.length - 1] ? leftBars : null });
    for (const p of r.proposals) {
      let k = live.find((x) => x.type === p.type && Math.abs(x.mid - p.mid) <= cfg.trackMidPts);
      if (!k) {
        seq += 1;
        k = { proposalId: `E1S-${p.type === "TIME" ? "T" : "R"}-${String(seq).padStart(3, "0")}`, type: p.type, mid: p.mid, firstProposedAt: new Date(t * 1000).toISOString() };
        live.push(k);
      }
      k.mid = p.mid;
      p.proposalId = k.proposalId;
      p.firstProposedAt = k.firstProposedAt;
    }
    last = r;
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
    const kind = p.type === "TIME" ? `time zone (volume node${p.evidence.alsoRejection ? `, plus ${p.evidence.alsoRejection.wickCount} rejection wicks` : ""})` : `rejection zone (${p.evidence.wickCount} wicks)`;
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
    if (x.step === "TRIM") lines.push(`   Geometry ${p.mid}: trimmed to ${x.to[0]}-${x.to[1]} (${x.reason}).`);
    if (x.step === "WIDEN") lines.push(`   Geometry ${p.mid}: widened to ${x.to[0]}-${x.to[1]} (${x.reason}).`);
    if (x.step === "TIGHTEN") lines.push(`   Geometry ${p.mid}: ${x.edge} edge ${x.from} -> ${x.to} (${x.reason}).`);
    if (x.step === "MERGE") lines.push(`   Geometry ${p.mid}: absorbed ${x.absorbed.type} ${x.absorbed.low}-${x.absorbed.high} (${x.reason}).`);
    if (x.step === "ROUND_EXTEND_REJECTED") lines.push(`   Geometry ${p.mid}: did not extend to ${x.level} (${x.reason}).`);
    if (x.step === "ROUND_EXTEND") lines.push(`   Geometry ${p.mid}: ${x.edge} edge ${x.from} -> ${x.to} to include the round number.`);
  }
  for (const L of r.roundNumberLevels || []) if (L.status !== "IN_ZONE") lines.push(`ROUND ${L.level}: not in a zone (nearest zone ${L.nearestZone ? L.nearestZone.join("-") : "none"}, ${L.nearestEdgeDistPts} pts from its edge).`);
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
export function summarizeZoneHistory(doc) {
  const recs = Array.isArray(doc?.records) ? doc.records : [];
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
    profile5dPoc: doc.profile5d?.poc ?? null,
    note: "Engine 18 live evidence only (from Dec 4 2026 10:30 AZ); not used for proposals",
  };
}
