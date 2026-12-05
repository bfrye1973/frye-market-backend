// Engine 1 Surveyor — owner rule 11 (Dec 5 12:14 AZ, docs/engines/ENGINE1.md rule 11):
// midline from the LEFT, width from the RIGHT, midline dead center. Pure, research only, SHADOW.
//
// 1. Midline (look left): the centre of the candle-body crossings (open -> close range, wicks
//    ignored) counted over every OLDER visit to the area, from above and below. Older = bars before
//    the recent window (medium + all history); the recent window is used only when the area has no
//    older visit. Each visit is normalised (its own busiest price = 1) so one long sideways patch
//    cannot outweigh repeated visits. The volume peak is confirmation only.
// 2. Width (look right): from closed-candle turns of the recent window (last recentSessions CME
//    sessions) around that midline; the zone is built EVENLY around the midline and clamped to
//    [minWidth, maxWidth] (MAJOR up to majorMaxWidth). Midline is always exactly (low + high) / 2.
// 3. Spacing: tighten both edges evenly -> shift the whole zone (edges and midline) <= maxShiftPts
//    -> merge (keep the stronger) last. A 100-level is included only by widening evenly within the
//    width limits and the edge gap; otherwise it is a WATCH line.
// 4. UNCERTAIN (warning only, the zone does not move) when the volume peak or the recent fight price
//    is more than uncertainErr pts from the midline.
// No lookahead: callers pass only bars closed by the survey time. Numbers come from engine1Rules.js.
import { ENGINE1_RULES as R } from "./engine1Rules.js";

const tick = (x) => Math.round(x * 4) / 4;
const r2 = (x) => Math.round(x * 100) / 100;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN; };
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); if (!s.length) return NaN; const i = (s.length - 1) * q; const lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
const logGeo = (z, step, detail) => { (z.geometry = z.geometry || []).push({ step, ...detail }); };

export const RULE11 = Object.freeze({
  areaHalfPts: R.maxWidth / 2,
  bars: "older",          // "older" (rule 11) | "all" (research comparison only)
  norm: "visit",          // per-visit normalisation | "raw"
  est: "centroid",        // "centroid" | "argmax" (plateau centre)  // the "area" around a candidate = the widest default zone (+-20)
  visitGapSec: 3 * 86400,       // bars in the area more than 3 days apart = separate visits
  turnPivotBars: 2,             // recent closed-candle turn = pivot over +-2 bars
  turnQuantile: 0.75,           // half-width = 75th percentile of |turn - midline| (turns within the MAJOR half-width)
});

// Visits to [lo, hi]: runs of bars touching the area, split by gaps > visitGapSec.
export function visitsTo(bars, lo, hi, gapSec = RULE11.visitGapSec) {
  const out = [];
  let cur = [], last = null;
  for (const b of bars) {
    if (b.high < lo || b.low > hi) continue;
    if (last !== null && b.time - last > gapSec) { out.push(cur); cur = []; }
    cur.push(b); last = b.time;
  }
  if (cur.length) out.push(cur);
  return out;
}

// Per-visit-normalised body-crossing counts on a 1-pt grid [lo, hi]. Wicks ignored.
export function bodyCrossProfile(bars, lo, hi, norm = RULE11.norm) {
  const L = Math.floor(lo), H = Math.ceil(hi), n = H - L + 1;
  const total = new Array(n).fill(0);
  const visits = visitsTo(bars, lo, hi);
  for (const v of visits) {
    const c = new Array(n).fill(0);
    for (const b of v) {
      const o = Math.min(b.open, b.close), cl = Math.max(b.open, b.close);
      for (let p = Math.max(L, Math.ceil(o)); p <= Math.min(H, Math.floor(cl)); p++) c[p - L] += 1;
    }
    const m = norm === "raw" ? 1 : Math.max(...c);
    if (m > 0) for (let i = 0; i < n; i++) total[i] += c[i] / m;
  }
  return { L, H, total, visits: visits.length };
}

// Midline from the left: centre (weighted mean) of the body crossings inside seed +- areaHalfPts.
export function midlineFromLeft(seedMid, olderBars, recentBars, rules = R, P = RULE11) {
  let source = P.bars === "all" ? "all visits (research)" : "older visits", bars = P.bars === "all" ? [...olderBars, ...recentBars] : olderBars;
  let prof = bodyCrossProfile(bars, seedMid - P.areaHalfPts, seedMid + P.areaHalfPts);
  if (!prof.visits || prof.total.every((x) => x === 0)) {
    source = "recent visits (no older visit to the area)"; bars = recentBars;
    prof = bodyCrossProfile(bars, seedMid - P.areaHalfPts, seedMid + P.areaHalfPts);
  }
  const W = prof.total.reduce((s, x) => s + x, 0);
  if (!(W > 0)) return { mid: tick(seedMid), source: "no body crossings: candidate midline kept", visits: 0 };
  let c;
  if (P.est === "argmax") {
    const mx = Math.max(...prof.total); const idx = prof.total.map((x, i) => (x >= mx - 1e-9 ? i : -1)).filter((i) => i >= 0);
    c = prof.L + idx.reduce((a, b) => a + b, 0) / idx.length;
  } else c = prof.total.reduce((s, x, i) => s + (prof.L + i) * x, 0) / W;
  return { mid: tick(c), source, visits: prof.visits, seedMid };
}

// Recent closed-candle turns (pivot highs/lows over +-k bars).
export function recentTurns(bars, k = RULE11.turnPivotBars) {
  const out = [];
  for (let i = k; i + k < bars.length; i++) {
    const w = bars.slice(i - k, i + k + 1);
    if (w.every((x) => x.low >= bars[i].low)) out.push({ time: bars[i].time, price: bars[i].low, kind: "LOW" });
    if (w.every((x) => x.high <= bars[i].high)) out.push({ time: bars[i].time, price: bars[i].high, kind: "HIGH" });
  }
  return out;
}

export const widthCap = (tier, rules = R) => (tier === "MAJOR" ? rules.majorMaxWidth : rules.maxWidth);

// Width from the right, built evenly around the midline.
export function widthFromRight(mid, recentBars, tier, rules = R, P = RULE11) {
  const cap = widthCap(tier, rules);
  const turns = recentTurns(recentBars, P.turnPivotBars).filter((t) => Math.abs(t.price - mid) <= cap / 2);
  let half, reason;
  if (!turns.length) { half = rules.maxWidth / 2; reason = `no recent turns within ${cap / 2} of the midline: default width ${rules.maxWidth}`; }
  else { half = quantile(turns.map((t) => Math.abs(t.price - mid)), P.turnQuantile); reason = `${turns.length} recent turns; 75th percentile distance ${r2(half)}`; }
  const w = Math.min(cap, Math.max(rules.minWidth, 2 * half));
  if (w !== 2 * half) reason += `; clamped to ${w} (limits ${rules.minWidth}-${cap})`;
  return { low: tick(mid - w / 2), high: tick(mid + w / 2), width: w, turns: turns.length, reason };
}

const recenter = (z) => { z.mid = (z.low + z.high) / 2; return z; }; // exactly dead center

// Spacing with the midline always dead center. zones: any order; rank(z) = strength for merges.
// Strongest placed first; each new zone must fit between placed neighbours: (1) tighten both facing
// zones evenly (never below minWidth), (2) shift the whole zones apart (each <= maxShiftPts from
// its own original midline, never into a neighbour's room), (3) merge into the stronger neighbour.
export function spaceCentered(zones, rank, rules = R) {
  const placed = [];
  const shrinkRoom = (z) => Math.max(0, (z.high - z.low) - rules.minWidth); // total width that can go
  const shiftRoom = (z, dir) => Math.max(0, rules.maxShiftPts - dir * ((z.mid) - z.originMid)); // dir +1 = up
  const fit = (up0, dn0, upper, lower) => {
    const U = { ...up0, geometry: [...(up0.geometry || [])] }, D = { ...dn0, geometry: [...(dn0.geometry || [])] };
    let gap = U.low - D.high;
    if (gap >= rules.minEdgeGap) return { ok: true, U, D };
    const g0 = gap;
    // (1) tighten evenly: a zone losing t total width moves each edge t/2.
    let need = rules.minEdgeGap - gap;
    // Each facing edge gains half of its zone's tightening.
    let sU = Math.min(shrinkRoom(U), need), sD = Math.min(shrinkRoom(D), need);
    let gain = sU / 2 + sD / 2;
    if (gain > need) { const f = need / gain; sU *= f; sD *= f; gain = need; }
    if (sU > 0) { logGeo(U, "TIGHTEN_EVEN", { from: [U.low, U.high], by: r2(sU), reason: `edge gap ${r2(g0)} < ${rules.minEdgeGap}` }); U.low = tick(U.low + sU / 2); U.high = tick(U.high - sU / 2); }
    if (sD > 0) { logGeo(D, "TIGHTEN_EVEN", { from: [D.low, D.high], by: r2(sD), reason: `edge gap ${r2(g0)} < ${rules.minEdgeGap}` }); D.low = tick(D.low + sD / 2); D.high = tick(D.high - sD / 2); }
    recenter(U); recenter(D);
    gap = U.low - D.high;
    // (2) shift the whole zones apart.
    if (gap < rules.minEdgeGap - 1e-9) {
      need = rules.minEdgeGap - gap;
      const cU = Math.min(shiftRoom(U, +1), upper ? upper.low - U.high - rules.minEdgeGap : Infinity);
      const cD = Math.min(shiftRoom(D, -1), lower ? D.low - lower.high - rules.minEdgeGap : Infinity);
      if (Math.max(0, cU) + Math.max(0, cD) >= need - 1e-9) {
        let a = Math.min(Math.max(0, cU), need / 2), b = Math.min(Math.max(0, cD), need / 2);
        if (a + b < need) { const rest = need - a - b; if (cU - a >= rest) a += rest; else b += rest; }
        a = Math.ceil(a * 4) / 4; b = Math.ceil(b * 4) / 4;
        if (a) { logGeo(U, "SHIFT_ZONE", { by: a, from: [U.low, U.high], reason: `edge gap ${r2(g0)} < ${rules.minEdgeGap}; whole zone moved, midline stays centred` }); U.low += a; U.high += a; recenter(U); }
        if (b) { logGeo(D, "SHIFT_ZONE", { by: -b, from: [D.low, D.high], reason: `edge gap ${r2(g0)} < ${rules.minEdgeGap}; whole zone moved, midline stays centred` }); D.low -= b; D.high -= b; recenter(D); }
        gap = U.low - D.high;
      }
    }
    return { ok: gap >= rules.minEdgeGap - 1e-9, U, D, gap: r2(gap) };
  };
  for (const z0 of [...zones].sort((a, b) => rank(b) - rank(a) || b.mid - a.mid)) {
    const z = { ...z0, originMid: z0.originMid ?? z0.mid, geometry: [...(z0.geometry || [])] };
    let k = placed.findIndex((p) => p.mid < z.mid);
    if (k < 0) k = placed.length;
    const above = placed[k - 1] || null, below = placed[k] || null;
    let A = above, Z = z, Bz = below, fail = null;
    if (A) { const r = fit(A, Z, placed[k - 2] || null, Bz); if (r.ok) { A = r.U; Z = r.D; } else fail = { with: above, gap: r.gap }; }
    if (!fail && Bz) { const r = fit(Z, Bz, A, placed[k + 1] || null); if (r.ok) { Z = r.U; Bz = r.D; } else fail = { with: below, gap: r.gap }; }
    if (fail) {
      const keep = fail.with;
      (keep.merged = keep.merged || []).push({ type: z0.type, low: z0.low, high: z0.high, mid: z0.mid, reason: "EDGE_GAP_AFTER_TIGHTEN_AND_SHIFT" });
      if (z0.type === "REJECTION" && keep.type !== "REJECTION") keep.evidence = { ...keep.evidence, alsoRejection: z0.evidence };
      logGeo(keep, "MERGE", { absorbed: { type: z0.type, low: z0.low, high: z0.high, mid: z0.mid }, reason: `edge gap ${fail.gap} < ${rules.minEdgeGap} even after tightening and shifting; kept the stronger zone` });
      continue;
    }
    if (above) Object.assign(above, { low: A.low, high: A.high, mid: A.mid, geometry: A.geometry });
    if (below) Object.assign(below, { low: Bz.low, high: Bz.high, mid: Bz.mid, geometry: Bz.geometry });
    placed.splice(k, 0, Z);
  }
  return placed;
}

// Round numbers: a 100 within roundExtendPts outside an edge is included only by widening EVENLY
// (both edges move by the same amount) within the width limit and the edge gap; else WATCH.
export function roundCentered(zones, rules = R, step = 100) {
  const list = [...zones].sort((a, b) => b.mid - a.mid);
  if (!list.length) return list;
  const lo = Math.min(...list.map((z) => z.low)) - rules.roundExtendPts, hi = Math.max(...list.map((z) => z.high)) + rules.roundExtendPts;
  for (let L = Math.ceil(lo / step) * step; L <= hi; L += step) {
    if (list.some((z) => z.low <= L && L <= z.high)) continue;
    const c = list.map((z, i) => ({ z, i, d: L < z.low ? z.low - L : L - z.high })).filter((x) => x.d <= rules.roundExtendPts).sort((a, b) => a.d - b.d)[0];
    if (!c) continue;
    const { z, i, d } = c;
    const nl = z.low - d, nh = z.high + d, up = list[i - 1], dn = list[i + 1];
    const cap = widthCap(z.tier, rules);
    let why = null;
    if (nh - nl > cap + 1e-9) why = `widening evenly to include ${L} makes the zone ${r2(nh - nl)} wide (> ${cap})`;
    else if (up && up.low - nh < rules.minEdgeGap) why = `widening evenly to include ${L} leaves ${r2(up.low - nh)} pts to the zone above (< ${rules.minEdgeGap})`;
    else if (dn && nl - dn.high < rules.minEdgeGap) why = `widening evenly to include ${L} leaves ${r2(nl - dn.high)} pts to the zone below (< ${rules.minEdgeGap})`;
    if (why) { logGeo(z, "ROUND_EXTEND_REJECTED", { level: L, reason: why }); continue; }
    logGeo(z, "ROUND_WIDEN_EVEN", { level: L, from: [z.low, z.high], to: [nl, nh] });
    z.low = nl; z.high = nh; recenter(z);
  }
  return list;
}

// Volume peak inside the zone (confirmation only): argmax of a 1-pt volume spread (bars' volume
// spread evenly over their range).
export function volumePeakIn(bars, low, high) {
  const L = Math.floor(low), H = Math.ceil(high), v = new Array(H - L + 1).fill(0);
  for (const b of bars) {
    if (b.high < low || b.low > high) continue;
    const w = Math.floor(b.high) - Math.floor(b.low) + 1;
    for (let p = Math.max(L, Math.floor(b.low)); p <= Math.min(H, Math.floor(b.high)); p++) v[p - L] += (b.volume || 0) / w;
  }
  let best = -1, at = null;
  for (let i = 0; i < v.length; i++) if (v[i] > best) { best = v[i]; at = L + i; }
  return best > 0 ? at : null;
}

// UNCERTAIN flag (warning only; the zone never moves): volume peak or fight price > uncertainErr
// from the midline.
export function uncertaintyFlag(z, volumePeak, fightPrice, rules = R) {
  const reasons = [];
  if (Number.isFinite(volumePeak) && Math.abs(volumePeak - z.mid) > rules.uncertainErr) reasons.push(`volume peak ${volumePeak} is ${r2(volumePeak - z.mid)} pts from the midline`);
  if (Number.isFinite(fightPrice) && Math.abs(fightPrice - z.mid) > rules.uncertainErr) reasons.push(`recent fight price ${r2(fightPrice)} is ${r2(fightPrice - z.mid)} pts from the midline`);
  return reasons.length ? { tag: "UNCERTAIN", reasons } : { tag: null, reasons: [] };
}

// Apply rule 11 to candidate levels (each with a mid and optional tier / rank inputs).
// older / recent: closed bars (same timeframe) before / inside the recent window.
// fightPriceOf(z): optional callback giving the recent fight price for a zone (e.g. whole-zone
// measure on closed 10m bars); volumeBars: bars for the volume-peak check.
export function applyRule11(cands, { older, recent, volumeBars = null, fightPriceOf = null, rank = (z) => z.strength || 0 }, rules = R) {
  // 1) Midline from the left; union candidates whose new midlines are within 10 pts (keep stronger).
  const refined = [];
  for (const c of [...cands].sort((a, b) => rank(b) - rank(a))) {
    const m = midlineFromLeft(c.mid, older, recent, rules);
    const near = refined.find((z) => Math.abs(z.mid - m.mid) <= 10);
    if (near) { (near.sources = near.sources || []).push({ type: c.type, mid: c.mid }); continue; }
    refined.push({ ...c, candidateMid: c.mid, mid: m.mid, evidence: { ...(c.evidence || {}), midlineFromLeft: m }, geometry: [...(c.geometry || [])] });
  }
  // 2) Width from the right, built evenly; midline = (low + high) / 2 exactly.
  for (const z of refined) {
    const w = widthFromRight(z.mid, recent, z.tier, rules);
    z.low = w.low; z.high = w.high; recenter(z);
    z.evidence.widthFromRight = w;
    if (w.width > rules.maxWidth) logGeo(z, "WIDE_MAJOR", { width: w.width, reason: w.reason });
  }
  // 3) Spacing (tighten evenly -> shift whole zone -> merge), then round numbers (widen evenly).
  const spaced = spaceCentered(refined, rank, rules);
  const out = roundCentered(spaced, rules);
  // 4) UNCERTAIN flag (no move).
  for (const z of out) {
    const vp = volumeBars ? volumePeakIn(volumeBars, z.low, z.high) : null;
    const fp = fightPriceOf ? fightPriceOf(z) : null;
    const u = uncertaintyFlag(z, vp, fp, rules);
    z.evidence.volumePeak = vp;
    z.evidence.recentFightPrice = Number.isFinite(fp) ? r2(fp) : null;
    z.midlineConfidence = u.tag || z.midlineConfidence || null;
    z.uncertainReasons = u.reasons;
    z.width = r2(z.high - z.low);
    if (z.mid !== (z.low + z.high) / 2) throw new Error("rule 11: midline must be dead center");
  }
  return out.sort((a, b) => b.mid - a.mid);
}
