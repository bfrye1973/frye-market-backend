// Engine 1 Grader — midline error (owner-locked rules 2-4, docs/engines/ENGINE1.md, Dec 4 2026).
// Measures: whole-zone (Engine 1, owner Dec 5 00:18 AZ) = PRIMARY; 10m band (Engine 3 Lead) and
// 5m volume-weighted (Engine 4 Lead) = matched evidence. Pure, research only. Confirmation only: no
// trading authority. Never edits the owner zones file; an amber midline is a SUGGESTION the owner must
// approve, and an approved change applies only between visits.
//
// Input
//   zone:   { stableId, low, high, mid }  (owner zone; mid defaults to (low + high) / 2)
//   visits: [{
//     id?, approachSide?: "ABOVE" | "BELOW",   // side price came from (inferred from the first 10m open if absent)
//     bars10m?: [{ time, open, high, low, close, volume?, closed: true }],
//     bars5m?:  [{ time, open, high, low, close, volume, relVol?, closed: true }],
//     baseline5m?: { avgVolume, atr14 } | prior5m?: [5m bars of the PRIOR 20 sessions],
//     engine18Poc?, wallPrice?,               // secondary evidence only
//   }]
//   opts: { tradeState?: { open: boolean }, rules? }   // current trade state (not a visit flag)
// Only bars with closed === true are used (completed bars only).
import { ENGINE1_RULES as R } from "../engine1Surveyor/engine1Rules.js";

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (a) => a.reduce((t, x) => t + x, 0) / a.length;
const tick = (x) => Math.round(x * 4) / 4;
const r2 = (x) => Math.round(x * 100) / 100;
export const completed = (bars) => (bars || []).filter((b) => b && b.closed === true && [b.open, b.high, b.low, b.close].every(Number.isFinite));
const midOf = (zone) => (Number.isFinite(zone.mid) ? zone.mid : (zone.low + zone.high) / 2);
const approachOf = (visit, bars, mid) => visit.approachSide || (bars.length ? (bars[0].open >= mid ? "ABOVE" : "BELOW") : null);

export function atr(bars, period) {
  if (bars.length < period + 1) return null;
  const tr = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1].close;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - p), Math.abs(b.low - p)));
  }
  return mean(tr.slice(-period));
}

// relVol / ATR baseline = the PRIOR 20 sessions of the same timeframe (supplied by the caller as
// baseline5m, or computed from prior5m). Never from the visit's own bars. Without a baseline, a bar
// counts as heavy only if it carries its own relVol (fails closed otherwise).
export function baselineOf(visit, rules = R, tf = "5m") {
  const given = visit[`baseline${tf}`];
  if (given && Number.isFinite(given.avgVolume)) return { avgVolume: given.avgVolume, medianVolume: Number.isFinite(given.medianVolume) ? given.medianVolume : given.avgVolume, atr14: Number.isFinite(given.atr14) ? given.atr14 : null, source: `baseline${tf}` };
  const prior = completed(visit[`prior${tf}`]).filter((b) => Number.isFinite(b.volume));
  if (prior.length) return { avgVolume: mean(prior.map((b) => b.volume)), medianVolume: median(prior.map((b) => b.volume)), atr14: atr(prior, rules.atrPeriod), source: `prior ${rules.baselineSessions} sessions of ${tf} (${prior.length} bars)` };
  return { avgVolume: null, medianVolume: null, atr14: null, source: "none" };
}
const relVolOf = (b, base) => (Number.isFinite(b.relVol) ? b.relVol : base.avgVolume > 0 && Number.isFinite(b.volume) ? b.volume / base.avgVolume : null);

// A "turn" is a 5m pivot: its low is the lowest (or its high the highest) of itself and the bars
// on each side (turnPivotBars). Separate from a "touch" (price comes within the touch tolerance).
function turnsOf(bars, k) {
  const out = [];
  for (let i = k; i + k < bars.length; i++) {
    const w = bars.slice(i - k, i + k + 1);
    if (w.every((x) => x.low >= bars[i].low)) out.push({ bar: bars[i], price: bars[i].low, kind: "LOW" });
    if (w.every((x) => x.high <= bars[i].high)) out.push({ bar: bars[i], price: bars[i].high, kind: "HIGH" });
  }
  return out;
}

// Engine 3 method (evidence): median of defended closed 10m closes inside the midline band
// (mid +- midlineBandPctOfWidth x width) that hold (within holdTolPts of the midline or on the
// defender's side of it).
// A close "held" when the NEXT closed 10m close is no further than holdTolPts beyond it in the
// approach direction (price stopped there). The last bar of a visit has no next close: not held.
const heldAt = (bars, i, side, rules) => i + 1 < bars.length && (side === "ABOVE" ? bars[i + 1].close >= bars[i].close - rules.holdTolPts : bars[i + 1].close <= bars[i].close + rules.holdTolPts);

export function fightPrice10m(zone, visit, rules = R) {
  const mid = midOf(zone);
  const band = rules.midlineBandPctOfWidth * (zone.high - zone.low);
  const bars = completed(visit.bars10m);
  if (!bars.length) return null;
  const side = approachOf(visit, bars, mid);
  const defended = bars.filter((b, i) => {
    if (Math.abs(b.close - mid) > band) return false;
    if (!heldAt(bars, i, side, rules)) return false; // Sentinel #606: the next close must hold too
    if (Math.abs(b.close - mid) <= rules.holdTolPts) return true;
    return side === "ABOVE" ? b.close > mid : b.close < mid;
  });
  return defended.length ? { price: median(defended.map((b) => b.close)), defendedCloses: defended.length, approachSide: side, bandPts: r2(band) } : null;
}

// Engine 4 method (evidence): volume-weighted typical price of completed 5m bars with relVol >=
// minRelVol that CROSS the midline (low <= mid <= high) or TURN at it (a pivot whose extreme is
// within the touch tolerance max(touchMinPts, touchAtrMult x ATR14) of the midline).
export function fightPriceVolW(zone, visit, rules = R) {
  const mid = midOf(zone);
  const bars = completed(visit.bars5m).filter((b) => Number.isFinite(b.volume));
  if (!bars.length) return null;
  const base = baselineOf(visit, rules);
  const touch = Math.max(rules.touchMinPts, rules.touchAtrMult * (base.atr14 ?? 0));
  const heavy = (b) => (relVolOf(b, base) ?? 0) >= rules.minRelVol;
  const turnAt = new Set(turnsOf(bars, rules.turnPivotBars).filter((t) => Math.abs(t.price - mid) <= touch).map((t) => t.bar));
  const used = bars.filter((b) => heavy(b) && ((b.low <= mid && b.high >= mid) || turnAt.has(b)));
  const vol = used.reduce((t, b) => t + b.volume, 0);
  if (!used.length || vol <= 0) return null;
  const price = used.reduce((t, b) => t + ((b.high + b.low + b.close) / 3) * b.volume, 0) / vol;
  return { price, barsUsed: used.length, crossed: used.filter((b) => b.low <= mid && b.high >= mid).length, turnedAt: used.filter((b) => turnAt.has(b)).length, touchPts: r2(touch), baseline: base.source };
}

// Engine 1 whole-zone measure (PRIMARY): where the fight landed ANYWHERE inside the zone.
// Points = defended closed 10m closes inside low-high (a close is defended when the next closed 10m
// close holds it: no further than holdTolPts beyond it in the approach direction) and heavy
// (relVol >= minRelVol) completed 5m turns inside low-high. Volume-weighted (a 10m bar without
// volume weighs 1).
export function fightPriceZone(zone, visit, rules = R) {
  const mid = midOf(zone);
  const pts = [];
  const b10 = completed(visit.bars10m);
  const side = approachOf(visit, b10, mid);
  // Weights are RELATIVE volume (bar volume / its own timeframe's prior-20-session average), so 10m
  // and 5m points are comparable. A 10m bar without volume uses the median baseline volume. Without
  // a 10m baseline, a 10m point weighs 1 (an average bar) and this is flagged.
  const base10 = baselineOf(visit, rules, "10m");
  const w10 = (b) => {
    if (!(base10.avgVolume > 0)) return 1;
    const vol = Number.isFinite(b.volume) && b.volume > 0 ? b.volume : base10.medianVolume;
    return vol / base10.avgVolume;
  };
  for (let i = 0; i < b10.length; i++) {
    const c = b10[i].close;
    if (c < zone.low || c > zone.high) continue;
    if (heldAt(b10, i, side, rules)) pts.push({ price: c, w: w10(b10[i]), src: "10m" });
  }
  const b5 = completed(visit.bars5m).filter((b) => Number.isFinite(b.volume));
  const base = baselineOf(visit, rules, "5m");
  for (const t of turnsOf(b5, rules.turnPivotBars)) {
    if (t.price < zone.low || t.price > zone.high) continue;
    const rv = relVolOf(t.bar, base);
    if ((rv ?? 0) < rules.minRelVol) continue;
    pts.push({ price: t.price, w: rv, src: "5m" });
  }
  const W = pts.reduce((s, p) => s + p.w, 0);
  if (!pts.length || W <= 0) return null;
  return { price: pts.reduce((s, p) => s + p.price * p.w, 0) / W, points: pts.length, from10m: pts.filter((p) => p.src === "10m").length, from5m: pts.filter((p) => p.src === "5m").length, weights: base10.avgVolume > 0 ? "relative volume (10m and 5m baselines)" : "10m baseline missing: 10m points weigh 1" };
}

export function midlineError(zone, visits = [], opts = {}) {
  const rules = opts.rules || R;
  const tradeState = opts.tradeState || { open: false };
  const mid = midOf(zone);
  const perVisit = visits.map((v, i) => {
    const fz = rules.wholeZoneMeasure ? fightPriceZone(zone, v, rules) : null;
    const f10 = fightPrice10m(zone, v, rules);
    const fvw = fightPriceVolW(zone, v, rules);
    const ez = fz ? fz.price - mid : null;
    const e10 = f10 ? f10.price - mid : null;
    const evw = fvw ? fvw.price - mid : null;
    // Primary: the whole-zone error only. No fight in the zone (price passed straight through) =
    // NO_FIGHT, unscored; the band measures never stand in for it (Sentinel #606).
    const error = rules.wholeZoneMeasure ? ez : [e10, evw].filter((x) => x !== null).length ? mean([e10, evw].filter((x) => x !== null)) : null;
    const side = error === null ? null : Math.abs(error) < rules.nudgeMinPts ? "AT_MID" : error > 0 ? "ABOVE" : "BELOW";
    return {
      id: v.id ?? i,
      fightPriceZone: fz ? r2(fz.price) : null,
      fightPrice10m: f10 ? r2(f10.price) : null,
      fightPriceVolW: fvw ? r2(fvw.price) : null,
      errorZone: ez === null ? null : r2(ez),
      error10m: e10 === null ? null : r2(e10),
      errorVolW: evw === null ? null : r2(evw),
      error: error === null ? null : r2(error),
      absError: error === null ? null : r2(Math.abs(error)),
      primary: error === null ? "NO_FIGHT" : rules.wholeZoneMeasure ? "ZONE" : "BAND_MEASURES",
      side,
      detail: { wholeZone: fz, tenMinute: f10, volumeWeighted: fvw },
      evidence: { engine18Poc: Number.isFinite(v.engine18Poc) ? v.engine18Poc : null, wallPrice: Number.isFinite(v.wallPrice) ? v.wallPrice : null }, // secondary only
    };
  });
  const scored = perVisit.filter((v) => v.error !== null);
  const n = scored.length;
  const avgAbs = (key) => { const xs = scored.filter((v) => v[key] !== null).map((v) => Math.abs(v[key])); return xs.length ? r2(mean(xs)) : null; };
  const avgAbsError = n ? r2(mean(scored.map((v) => v.absError))) : null;
  const avgAbsErrorZone = avgAbs("errorZone");
  const avgAbsError10m = avgAbs("error10m");
  const avgAbsErrorVolW = avgAbs("errorVolW");
  const sideBias = n ? r2(mean(scored.map((v) => v.error))) : null;
  const above = scored.filter((v) => v.side === "ABOVE");
  const below = scored.filter((v) => v.side === "BELOW");
  const sameSide = above.length >= below.length ? above : below;
  const otherSide = above.length >= below.length ? below : above;
  const oneSideMiss = sameSide.length >= rules.nudgeMinVisits && sameSide.length > otherSide.length;
  const measuresWithin = [avgAbsErrorZone, avgAbsError10m, avgAbsErrorVolW].filter((x) => x !== null).every((x) => x <= rules.confirmedMaxErr);

  let confidence, confidenceReason;
  const detailTxt = `zone ${avgAbsErrorZone}, 10m ${avgAbsError10m}, volume-weighted ${avgAbsErrorVolW}`;
  if (n < rules.nudgeMinVisits) { confidence = "NEW"; confidenceReason = `${n} scored visit(s) < ${rules.nudgeMinVisits}`; }
  else if (avgAbsError > rules.uncertainErr || oneSideMiss) {
    confidence = "UNCERTAIN";
    confidenceReason = oneSideMiss ? `fight ${sameSide[0].side.toLowerCase()} the midline by >= ${rules.nudgeMinPts} on ${sameSide.length} visits` : `average error ${avgAbsError} > ${rules.uncertainErr}`;
  } else if (avgAbsError <= rules.confirmedMaxErr && measuresWithin) {
    confidence = "CONFIRMED";
    confidenceReason = `average error ${avgAbsError} <= ${rules.confirmedMaxErr} over ${n} visits (${detailTxt})`;
  } else {
    // Not CONFIRMED and not clearly UNCERTAIN: the rules give no tag; reported as UNCERTAIN with the reason.
    confidence = "UNCERTAIN";
    confidenceReason = !measuresWithin ? `a measure is above ${rules.confirmedMaxErr} (${detailTxt})` : `average error ${avgAbsError} is between ${rules.confirmedMaxErr} and ${rules.uncertainErr}`;
  }

  // Nudge (rule 3): amber suggestion only; never while a trade is open (current tradeState).
  let nudgeSuggestion = null, nudgeBlocked = null;
  if (oneSideMiss) {
    if (tradeState.open) nudgeBlocked = "TRADE_OPEN: the zone is locked while a trade is open";
    else {
      const shift = median(sameSide.map((v) => v.error));
      nudgeSuggestion = {
        type: "AMBER_MIDLINE",
        stableId: zone.stableId ?? null, // never changes
        ownerMid: mid,
        amberMid: tick(mid + shift),
        shiftPts: r2(shift),
        basedOnVisits: sameSide.map((v) => v.id),
        status: "PENDING_OWNER_APPROVAL",
        enginesMayUse: false,
        closedCandlesOnly: true,
        applyWhen: "OUTSIDE_ZONE",
      };
    }
  }
  return {
    stableId: zone.stableId ?? null,
    ownerMid: mid,
    visits: visits.length,
    scoredVisits: n,
    perVisit,
    avgAbsError,
    avgAbsErrorZone,
    avgAbsError10m,
    avgAbsErrorVolW,
    sideBias,
    targetErr: rules.midlineTargetErr,
    onTarget: avgAbsError === null ? null : avgAbsError <= rules.midlineTargetErr,
    confidence,
    confidenceReason,
    nudgeSuggestion,
    nudgeBlocked,
  };
}

export const SUGGESTION_STATUS = Object.freeze(["NONE", "SUGGESTED", "OWNER_APPROVED", "OWNER_REJECTED"]);

// Per-zone record for Engine 26's zone object and Engine 18's zone record (keyed by stableId).
// Engines 3/4 record and show it only; no gating without the owner's approval.
//   { zoneId, midlineConfidence, midlineErrorPts, suggestedMidline: { price, status } }
export function zoneRecord(zone, result, ownerDecision = null) {
  let suggestedMidline = { price: null, status: "NONE" };
  if (ownerDecision && (ownerDecision.status === "OWNER_APPROVED" || ownerDecision.status === "OWNER_REJECTED")) {
    suggestedMidline = { price: ownerDecision.price ?? result.nudgeSuggestion?.amberMid ?? null, status: ownerDecision.status };
  } else if (result.nudgeSuggestion) suggestedMidline = { price: result.nudgeSuggestion.amberMid, status: "SUGGESTED" };
  return { zoneId: zone.stableId ?? null, midlineConfidence: result.confidence, midlineErrorPts: result.avgAbsError, suggestedMidline };
}

export const approachBuffer = (zone, rules = R) => Math.max(rules.approachBufferPctOfWidth * (zone.high - zone.low), rules.approachBufferMinPts);

// An approved midline change applies only between visits: price outside the zone + approach buffer,
// and never while a trade is open.
export function canApplyMidlineChange(zone, price, { tradeOpen = false } = {}, rules = R) {
  if (tradeOpen) return { ok: false, reason: "TRADE_OPEN" };
  if (!rules.applyOnlyOutsideZone) return { ok: true, reason: "rule off" };
  const buf = approachBuffer(zone, rules);
  const outside = price < zone.low - buf || price > zone.high + buf;
  return outside ? { ok: true, reason: `price ${price} outside ${zone.low}-${zone.high} +- ${r2(buf)}` } : { ok: false, reason: `VISIT: price ${price} inside ${r2(zone.low - buf)}-${r2(zone.high + buf)} (zone + approach buffer)` };
}

// Notice record for Engines 3 and 4 when the OWNER approves a midline change (rule 3).
export function midlineChangeNotice(zone, newMid, { approvedBy = "owner", at = new Date().toISOString(), reason = "" } = {}, rules = R) {
  if (approvedBy !== "owner") throw new Error("midline changes need the owner's approval");
  return {
    type: "ENGINE1_MIDLINE_CHANGE",
    stableId: zone.stableId ?? null,
    fromMid: midOf(zone),
    toMid: newMid,
    approvedBy,
    at,
    reason,
    notify: ["engine3", "engine4"],
    applyWhen: "OUTSIDE_ZONE",
    approachBufferPts: r2(approachBuffer(zone, rules)),
    appliesFrom: "first closed candle with price outside the zone + approach buffer; never during a visit or an open trade",
  };
}
