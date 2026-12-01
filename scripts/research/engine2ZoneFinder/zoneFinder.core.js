// Engine 2 Zone Finder v1 — baseline SHADOW proposals + scorecard (pure).
//
// Research only. Proposals are never written to the owner zones file and never
// shown on the LIVE chart. No buy/sell wording; descriptive numbers only.
//
// No lookahead: a proposal "as of T" uses only bars whose whole interval ended
// by T. A zone (owner or proposed) is only scored for reaction on bars that
// start at or after the time it became available.

import { computeVolumeProfile } from "./volumeProfileCore.vendored.js";
import { iou } from "./ownerZoneHistory.core.js";

export { iou };

export const DEFAULT_PROFILES = [
  // name, lookback in hours of bars (bars are filtered by time, not count)
  { name: "1D", hours: 24 },
  { name: "5D", hours: 24 * 7 },
  { name: "20D", hours: 24 * 28 },
];

export function closedBarsAsOf(bars, asOfMs, tfSec) {
  const out = [];
  for (const b of bars) if ((b.time + tfSec) * 1000 <= asOfMs) out.push(b);
  return out;
}

// HVN cluster: rows around an HVN peak with raw volume >= clusterFrac of the
// peak row, contiguous, capped at maxWidth points.
function hvnClusters(profile, { clusterFrac = 0.5, maxWidth = 40 } = {}) {
  const out = [];
  const rows = profile.rows;
  for (const price of profile.hvn) {
    const pi = rows.findIndex((r) => price >= r.lo && price < r.hi + 1e-9);
    if (pi < 0) continue;
    const floor = rows[pi].volume * clusterFrac;
    let a = pi;
    let b = pi;
    while (a > 0 && rows[a - 1].volume >= floor && rows[b].hi - rows[a - 1].lo <= maxWidth) a--;
    while (b < rows.length - 1 && rows[b + 1].volume >= floor && rows[b + 1].hi - rows[a].lo <= maxWidth) b++;
    out.push({ lo: rows[a].lo, hi: rows[b].hi, source: "HVN" });
  }
  return out;
}

// Shelf: a LOWER shelf edge followed by the next UPPER edge above it.
function shelves(profile, { maxWidth = 60 } = {}) {
  const out = [];
  const e = profile.shelfEdges;
  for (let i = 0; i < e.length; i++) {
    if (e[i].side !== "LOWER") continue;
    const up = e.slice(i + 1).find((x) => x.side === "UPPER");
    if (up && up.price - e[i].price <= maxWidth && up.price > e[i].price)
      out.push({ lo: e[i].price, hi: up.price, source: "SHELF" });
  }
  return out;
}

const tick = (x) => Math.round(x * 4) / 4;

export function mergeProposals(list, mergeIou = 0.5) {
  const out = [];
  for (const c of list.sort((a, b) => a.lo - b.lo)) {
    const m = out.find((o) => o.kind === c.kind && iou(o, c) >= mergeIou);
    if (m) {
      m.lo = Math.min(m.lo, c.lo);
      m.hi = Math.max(m.hi, c.hi);
      for (const s of c.sources) if (!m.sources.includes(s)) m.sources.push(s);
      m.support += 1;
    } else out.push({ ...c, sources: [...c.sources], support: 1 });
  }
  for (const o of out) {
    o.lo = tick(o.lo);
    o.hi = tick(o.hi);
    o.mid = (o.lo + o.hi) / 2;
    o.width = o.hi - o.lo;
  }
  return out;
}

// Owner rule (Dec 1): NEG midlines at least 40 pts apart. Keep the strongest proposal (most agreeing sources),
// drop any NEG whose midline is closer than minGap to one already kept. PARENT zones are not affected.
export const MIN_MIDLINE_GAP_PTS = 40;
export function enforceMidlineGap(list, minGap = MIN_MIDLINE_GAP_PTS) {
  list = list.map((z) => (Number.isFinite(z.mid) ? z : { ...z, mid: (z.lo + z.hi) / 2 }));
  const neg = list.filter((z) => z.kind === "NEG").sort((a, b) => (b.support || 0) - (a.support || 0) || (b.sources?.length || 0) - (a.sources?.length || 0) || a.mid - b.mid);
  const kept = [];
  for (const z of neg) if (kept.every((k) => Math.abs(k.mid - z.mid) >= minGap)) kept.push(z);
  return [...kept.sort((a, b) => a.lo - b.lo), ...list.filter((z) => z.kind !== "NEG")];
}
// Owner-file NEG pairs closer than minGap (reported, never edited).
export function ownerSpacingPairs(zones, minGap = MIN_MIDLINE_GAP_PTS) {
  const neg = zones.filter((z) => (z.kind || "NEG") === "NEG").map((z) => ({ ...z, mid: z.mid ?? (z.lo + z.hi) / 2 }))
    .sort((a, b) => a.mid - b.mid);
  const uniq = neg.filter((z, i) => !neg.slice(0, i).some((o) => o.lo === z.lo && o.hi === z.hi));
  const out = [];
  for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) {
    const gap = Math.round((uniq[j].mid - uniq[i].mid) * 100) / 100;
    if (gap >= minGap) break;
    out.push({ a: `${uniq[i].lo}-${uniq[i].hi}`, aMid: uniq[i].mid, b: `${uniq[j].lo}-${uniq[j].hi}`, bMid: uniq[j].mid, gapPts: gap });
  }
  return out;
}

// Baseline proposer. bars: closed bars of one contract {time(sec),open,high,low,close,volume}.
export function proposeZones(bars, asOfMs, { tfSec = 3600, profiles = DEFAULT_PROFILES, rows = 120, minBars = 12, minMidlineGapPts = MIN_MIDLINE_GAP_PTS } = {}) {
  const closed = closedBarsAsOf(bars, asOfMs, tfSec);
  const cands = [];
  for (const p of profiles) {
    const startSec = asOfMs / 1000 - p.hours * 3600;
    const used = closed.filter((b) => b.time >= startSec);
    if (used.length < minBars) continue;
    const prof = computeVolumeProfile(used, { preselected: true, rows });
    if (!prof) continue;
    for (const c of hvnClusters(prof)) cands.push({ kind: "NEG", lo: c.lo, hi: c.hi, sources: [`${p.name}:HVN`] });
    for (const c of shelves(prof)) cands.push({ kind: "NEG", lo: c.lo, hi: c.hi, sources: [`${p.name}:SHELF`] });
    cands.push({ kind: "PARENT", lo: prof.val, hi: prof.vah, sources: [`${p.name}:VALUE_AREA`] });
  }
  return enforceMidlineGap(mergeProposals(cands), minMidlineGapPts).map((z) => ({ ...z, asOf: new Date(asOfMs).toISOString() }));
}

export function bestMatch(zone, candidates) {
  let best = null;
  for (const c of candidates) {
    const o = iou(zone, c);
    const md = Math.abs(zone.mid - c.mid);
    if (!best || o > best.iou || (o === best.iou && md < best.midDist)) best = { iou: o, midDist: md, cand: c };
  }
  return best;
}

export function nearestMid(zone, candidates) {
  let d = Infinity;
  for (const c of candidates) d = Math.min(d, Math.abs(zone.mid - c.mid));
  return d;
}

// Snapshot score: owner zones active at T vs proposals as of T (same kind).
// Precision only counts proposals inside the owner's price span at T (+/- pad),
// because the owner has not drawn anything far from it.
export function scoreSnapshot(owner, proposals, { matchIou = 0.25, pad = 50 } = {}) {
  const res = { owner: owner.length, proposals: 0, recallHits: 0, precisionHits: 0, byKind: {} };
  if (!owner.length) return res;
  const lo = Math.min(...owner.map((z) => z.lo)) - pad;
  const hi = Math.max(...owner.map((z) => z.hi)) + pad;
  const inSpan = proposals.filter((p) => p.hi >= lo && p.lo <= hi);
  res.proposals = inSpan.length;
  for (const kind of ["NEG", "PARENT"]) {
    const o = owner.filter((z) => z.kind === kind);
    const p = inSpan.filter((z) => z.kind === kind);
    const rHits = o.filter((z) => p.some((c) => iou(z, c) >= matchIou)).length;
    const pHits = p.filter((c) => o.some((z) => iou(z, c) >= matchIou)).length;
    res.byKind[kind] = { owner: o.length, proposals: p.length, recallHits: rHits, precisionHits: pHits };
    res.recallHits += rHits;
    res.precisionHits += pHits;
  }
  return res;
}

// Reaction at the first touch of a zone after availableMs.
// Touch = bar overlaps the zone and the previous bar was fully outside it.
// From above: reference = top edge, "away" = up. From below: bottom edge, away = down.
// move(h) = points away from the zone at the close h minutes after the touch bar closes.
// MFE/MAE over the 60 min after the touch (MAE also counts the touch bar's penetration).
export function firstTouchReaction(zone, bars, availableMs, { tfSec, horizonsMin = [10, 30, 60] } = {}) {
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (b.time * 1000 < availableMs) continue;
    const prev = bars[i - 1];
    if (prev.time * 1000 < availableMs) continue; // need a fully-available prior bar
    const overlaps = b.low <= zone.hi && b.high >= zone.lo;
    if (!overlaps) continue;
    let side = null;
    if (prev.low > zone.hi) side = "FROM_ABOVE";
    else if (prev.high < zone.lo) side = "FROM_BELOW";
    if (!side) continue;
    const s = side === "FROM_ABOVE" ? 1 : -1;
    const ref = side === "FROM_ABOVE" ? zone.hi : zone.lo;
    const per = tfSec / 60;
    const moves = {};
    for (const h of horizonsMin) {
      if (h % per !== 0) {
        moves[h] = null;
        continue;
      }
      const j = i + h / per;
      moves[h] = j < bars.length ? s * (bars[j].close - ref) : null;
    }
    const last = Math.min(bars.length - 1, i + 60 / per);
    if (last <= i) return { touchedAt: b.time, side, moves, mfe: null, mae: null, closedThrough: null };
    let mfe = -Infinity;
    let mae = s * ((s > 0 ? b.low : b.high) - ref);
    let closedThrough = false;
    for (let k = i; k <= last; k++) {
      const fav = s > 0 ? bars[k].high - ref : ref - bars[k].low;
      const adv = s > 0 ? bars[k].low - ref : ref - bars[k].high;
      if (k > i) mfe = Math.max(mfe, fav);
      mae = Math.min(mae, adv);
      if (s > 0 ? bars[k].close < zone.lo : bars[k].close > zone.hi) closedThrough = true;
    }
    return { touchedAt: b.time, side, moves, mfe, mae, closedThrough };
  }
  return null;
}

export function summarizeReactions(list) {
  const ok = list.filter(Boolean);
  const med = (xs) => {
    const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  const keys = new Set(ok.flatMap((r) => Object.keys(r.moves)));
  const moves = {};
  for (const k of keys) moves[`+${k}m`] = med(ok.map((r) => r.moves[k]));
  return {
    touches: ok.length,
    medianMove: moves,
    medianMfe: med(ok.map((r) => r.mfe)),
    medianMae: med(ok.map((r) => r.mae)),
    closedThroughShare: ok.length ? ok.filter((r) => r.closedThrough).length / ok.length : null,
  };
}
