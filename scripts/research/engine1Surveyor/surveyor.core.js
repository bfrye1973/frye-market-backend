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

const normMax = (a) => {
  const m = Math.max(...a);
  return m > 0 ? a.map((x) => x / m) : a.map(() => 0);
};

// 1-pt profile. Volume and time (1 per bar) are spread evenly over each bar's range.
export function buildProfile(bars, cfg = SURVEYOR_CONFIG) {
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
  const volN = normMax(volS);
  const tpoN = normMax(tpoS);
  const S = normMax(volN.map((v, i) => cfg.weightVolume * v + (1 - cfg.weightVolume) * tpoN[i]));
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
    let best = -1, mid = i;
    for (let k = a; k <= z; k++) {
      if (S[k] < cfg.midCoreFrac * S[i]) continue; // midline stays in the node core, never on a shoulder
      const sc = cfg.midBlendVolume * (S[k] / S[i]) + (1 - cfg.midBlendVolume) * (bMax ? profile.bodiesS[k] / bMax : 0);
      if (sc > best) { best = sc; mid = k; }
    }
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
export function applySpacing(zones, profile, cfg = SURVEYOR_CONFIG) {
  // TIME nodes first (strongest first), then REJECTION clusters (most wicks first).
  const rank = (z) => (z.type === "TIME" ? 10 + z.strength : z.evidence.wickCount);
  const kept = [];
  for (const z of [...zones].sort((a, b) => rank(b) - rank(a))) {
    const near = kept.find((k) => {
      const d = Math.abs(k.mid - z.mid);
      return d < cfg.mergeBelowPts || (d < cfg.heavyActionBelowPts && !(heavyAction(k, cfg) && heavyAction(z, cfg)));
    });
    if (near) {
      near.merged = near.merged || [];
      const d = Math.abs(near.mid - z.mid);
      near.merged.push({ type: z.type, low: z.low, high: z.high, mid: z.mid, reason: d < cfg.mergeBelowPts ? "UNDER_40" : "40_60_NO_HEAVY_ACTION" });
      if (z.type === "REJECTION" && near.type === "TIME") near.evidence.alsoRejection = z.evidence;
    } else kept.push({ ...z });
  }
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
    gaps.push({ upperMid: up.mid, lowerMid: dn.mid, spacing: +dist.toFixed(2), gapFrom: dn.high, gapTo: up.low, gapVolumeRel: rel === null ? null : +rel.toFixed(3), label, borderline, ...(heavy !== undefined ? { heavyAction: heavy } : {}) });
    if (label === "AIR_POCKET") { up.airPocketBelow = true; dn.airPocketAbove = true; }
  }
  for (const z of kept) { z.airPocketAbove = !!z.airPocketAbove; z.airPocketBelow = !!z.airPocketBelow; }
  return { zones: kept, gaps };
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

export function surveyAsOf({ bars, asOfSec, fromSec = -Infinity, registry = null, cfg = SURVEYOR_CONFIG, basis = null, leftBars = null }) {
  const B0 = closedBarsAsOf(bars, asOfSec, cfg.tfSec, fromSec);
  const unknown = B0.filter((b) => b.basis === "UNKNOWN").length;
  const latest = B0[B0.length - 1];
  // Fail loudly: never survey stale data when the newest bars are on an unknown or other contract.
  if (basis && latest && latest.basis && latest.basis !== basis && (latest.basis === "UNKNOWN" || latest.offsetToCurrent === null || latest.offsetToCurrent === undefined)) {
    throw new Error(`surveyor: latest closed bar (${new Date(latest.time * 1000).toISOString()}) is on ${latest.basis}, survey basis is ${basis}; refusing to survey stale data (update the contract map)`);
  }
  const B = basis ? onBasis(B0, basis) : B0; // never mix contracts unadjusted
  if (B.length < 10) return { asOf: asOfSec, basis, fromSec, barsUsed: B.length, price: latest?.close ?? null, scope: { low: null, high: null, notes: [] }, proposals: [], gaps: [], missedOwnerZones: [], warnings: [], notes: ["not enough closed bars"] };
  const profile = buildProfile(B, cfg);
  const raw = [...findTimeNodes(profile, cfg), ...findRejectionZones(B, cfg)];
  const { zones, gaps } = applySpacing(raw, profile, cfg);
  const price = B[B.length - 1].close;
  const scope = scopeFor(price, zones, cfg);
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
  return { asOf: asOfSec, basis, fromSec, unknownBars: unknown, warnings, barsUsed: B.length, firstBar: B[0].time, lastBar: B[B.length - 1].time, price, scope, proposals, gaps: inScopeGaps, missedOwnerZones: missed, notes };
}

// Walk forward bar by bar (no lookahead) and keep proposal identity: same type and midline
// within trackMidPts of a live proposal = same proposalId, keeps firstProposedAt.
export function walkForward({ bars, fromSec, toSec, stepSec, registry = null, cfg = SURVEYOR_CONFIG, warmupBars = 24, basis = null, leftBars = null }) {
  const live = [];
  let seq = 0;
  let last = null;
  const times = [];
  for (let t = fromSec + warmupBars * cfg.tfSec; t <= toSec; t += stepSec || cfg.tfSec) times.push(t);
  if (!times.length || times[times.length - 1] !== toSec) times.push(toSec);
  for (const t of times) {
    // Look-left recurrence is only computed at the final step (it does not change identity).
    const r = surveyAsOf({ bars, asOfSec: t, fromSec, registry, cfg, basis, leftBars: t === times[times.length - 1] ? leftBars : null });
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
    low: p.low, high: p.high, mid: p.mid,
    evidence: p.evidence,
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
