// Engine 3 v7 — Part 6: ENTRY CHECKS (spec §2.6; rules 15, 16, 17, 22, 25).
// Pure, never throws (the orchestrator catches). Entry checks can only STOP an
// entry (entryOk = no); they never create or change a direction.
//
// - Rule 15: no SHORT in the top half / LONG in the bottom half until a completed
//   in-visit 10m close across the midline after the wait (owner-open, 10 min).
//   A rule 19 fast flip skips it (its rejection bar closed across the midline).
// - Rule 16 (§2C): no LONG into the top of a zone from below, no SHORT into the
//   bottom from above; unknown approach near an edge = not eligible.
// - Rule 17: room to target >= 1.5R (target = the next owner zone, when Engine 26
//   gives it; unknown = reported, not blocking); a capitulation spike in the call
//   direction ends entries for the visit; trend is owner-open: reported only.
// - Rule 22: too late once price has run 1R away from where the call was made,
//   or well away from the 10m EMA10 in the call direction.
// - Rule 25 (owner entry timing): enter on the 2nd candle in the trade direction
//   counted from the bar that made the extreme (a red high bar counts as the 1st
//   for a short); reported as a field and used to score R. Stop = one tick beyond
//   the round level past the extreme (Case 001: 7,438 -> 7,440.25).
// Also: price outside the zone and band, held < 2 cycles, stale setup, Engine 18
// DEFENSE_FAILING (if Engine 18 is ever wired).

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

const round = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);

export function ema(values, period) {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return round(e);
}

export function entryTiming({ dir, bars10m = [], bars1m = [], visit = null, now = null, config = ENGINE3_V7_CONFIG }) {
  if (!visit?.active || (dir !== "LONG" && dir !== "SHORT")) return { status: "NONE" };
  const tick = config.tick, e = config.entry;
  const bars = bars10m.filter((b) => b.closeTimeMs > visit.startedAtMs && b.closeTimeMs <= now);
  if (!bars.length) return { status: "NO_COMPLETED_10M_BAR_IN_VISIT", timeframe: e.entryTimingTimeframe };
  const S = dir === "SHORT";
  let x = 0;
  bars.forEach((b, i) => { if (S ? b.high >= bars[x].high : b.low <= bars[x].low) x = i; });
  const ext = bars[x];
  const isTrade = (b) => (S ? b.close < b.open : b.close > b.open);
  let count = isTrade(ext) ? 1 : 0, first = count ? ext : null, second = null;
  for (const b of bars.slice(x + 1)) {
    if (!isTrade(b)) continue;
    count += 1;
    if (count === 1) first = b;
    if (count === 2) { second = b; break; }
  }
  const extreme = S ? ext.high : ext.low;
  const r = e.stopRoundToPts;
  const stop = S ? Math.ceil((extreme + tick) / r) * r + e.stopTicksBeyond * tick : Math.floor((extreme - tick) / r) * r - e.stopTicksBeyond * tick;
  let entryBarStartMs = null, entryPrice = null, status;
  if (second) { status = "SECOND_CANDLE_CONFIRMED"; entryBarStartMs = second.startMs; entryPrice = second.open; }
  else if (count === 1) {
    status = "SECOND_CANDLE_FORMING";
    entryBarStartMs = bars.at(-1).closeTimeMs;
    const firstMinute = bars1m.find((b) => b.startMs >= entryBarStartMs && b.closeTimeMs <= now);
    entryPrice = firstMinute ? firstMinute.open : bars.at(-1).close;
  } else status = "WAITING_FOR_FIRST_CANDLE";
  return {
    status, timeframe: e.entryTimingTimeframe,
    extremeBarStart: new Date(ext.startMs).toISOString(), extreme,
    firstCandleStart: first ? new Date(first.startMs).toISOString() : null,
    entryBarStart: entryBarStartMs !== null ? new Date(entryBarStartMs).toISOString() : null,
    entryPrice: round(entryPrice), stop: round(stop),
    riskPts: entryPrice !== null ? round(Math.abs(stop - entryPrice)) : null,
    scoringOnly: true,
  };
}

export function checkEntry({
  decision = null, visit = null, location = null, zone = null, engine18 = null,
  bars1m = [], bars5m = [], bars10m = [], price = null, now = null, config = ENGINE3_V7_CONFIG,
} = {}) {
  const e = config.entry, g = location?.zone ?? null;
  const D = decision?.direction;
  const blockers = [];
  const block = (code, rule, text) => blockers.push({ code, rule, text });
  const timing = entryTiming({ dir: D, bars10m, bars1m, visit, now, config });
  const closes10 = bars10m.filter((b) => b.closeTimeMs <= now).map((b) => b.close);
  const ema10 = ema(closes10, e.ema10Period);
  const trend = { definition: e.trendDefinition, enforced: false,
    ema10, ema10Slope: ema10 !== null && closes10.length > e.ema10Period + 3 ? Math.sign(ema10 - ema(closes10.slice(0, -3), e.ema10Period)) : null };
  if (D !== "LONG" && D !== "SHORT" || !g || !visit?.active) {
    return { entryOk: false, blockers: [{ code: "NO_DIRECTION", rule: null, text: "no LONG/SHORT call" }], timing, room: null, tooLate: null, trend };
  }
  const S = D === "SHORT", mid = g.midline, p = Number.isFinite(price) ? price : null;

  if (p === null) block("NO_PRICE", null, "no as-of price");
  if (p !== null && !location.priceInZoneOrBand) block("PRICE_OUTSIDE_ZONE_AND_BAND", 2, "price outside the zone and its 15% band");
  if ((decision.heldCycles ?? 0) < config.decision.holdCycles) block("HELD_LESS_THAN_2_CYCLES", 12, "call not held 2 cycles yet");

  // Rule 15 half-zone.
  if (p !== null && !decision.fastFlip && (S ? p > mid : p < mid)) {
    const tens = bars10m.filter((b) => b.startMs >= visit.startedAtMs && b.closeTimeMs <= now && b.closeTimeMs >= visit.startedAtMs + e.halfZoneWaitMs);
    const last = tens.at(-1);
    const crossed = last && (S ? last.close < mid : last.close > mid);
    if (!crossed) block(S ? "NO_SHORT_TOP_HALF_WITHOUT_10M_CLOSE_BELOW_MIDLINE" : "NO_LONG_BOTTOM_HALF_WITHOUT_10M_CLOSE_ABOVE_MIDLINE", 15,
      `${S ? "top" : "bottom"} half: needs a completed 10m close ${S ? "below" : "above"} the midline after ${e.halfZoneWaitMs / 60000} min in the zone`);
  }
  // Rule 16 §2C.
  const far = e.farEdgeNoEntryPctOfWidth * g.width;
  if (p !== null && decision.subtype !== "BREAK_RETEST") {
    if (!S && visit.approachSide !== "ABOVE" && p >= g.high - far) block("NO_LONG_INTO_TOP_FROM_BELOW", 16, "no LONG into the top of the zone from below (or unknown approach)");
    if (S && visit.approachSide !== "BELOW" && p <= g.low + far) block("NO_SHORT_INTO_BOTTOM_FROM_ABOVE", 16, "no SHORT into the bottom of the zone from above (or unknown approach)");
  }
  // Rule 17 room to target and capitulation.
  const risk = p !== null && timing.stop !== undefined && timing.stop !== null ? Math.abs(p - timing.stop) : null;
  const target = S ? (location.nearestBelow && location.nearestBelow.high < (p ?? -Infinity) ? location.nearestBelow.high : null)
    : (location.nearestAbove && location.nearestAbove.low > (p ?? Infinity) ? location.nearestAbove.low : null);
  const room = { target, riskPts: round(risk), roomR: target !== null && risk ? round(Math.abs(target - p) / risk) : null, source: target !== null ? "ENGINE26_NEXT_ZONE" : "UNKNOWN_NOT_BLOCKING" };
  if (room.roomR !== null && room.roomR < e.minRoomR) block("ROOM_TO_TARGET_BELOW_1_5R", 17, `room to target ${room.roomR}R < ${e.minRoomR}R`);
  const med = zone?.medianRange5m;
  // Capitulation = a huge completed 5m bar in the call direction that closes
  // beyond the zone and its band (the move spiked away), inside this visit.
  const spike = med && bars5m.some((b) => b.startMs >= visit.startedAtMs && b.closeTimeMs <= now && (S ? b.close < b.open && b.close < g.low - g.band : b.close > b.open && b.close > g.high + g.band) &&
    b.high - b.low >= e.capitulationRangeMult * med);
  if (spike) block("CAPITULATION_SPIKE_ENDS_ENTRIES", 17, `capitulation spike in the ${D} direction ends entries this visit`);
  // Rule 22 too late.
  const ref = decision.establishedPrice;
  const refRisk = Number.isFinite(ref) && Number.isFinite(timing.stop) ? Math.abs(ref - timing.stop) : null;
  const runR = Number.isFinite(ref) && p !== null && refRisk ? round((S ? ref - p : p - ref) / refRisk) : null;
  const emaGap = ema10 !== null && p !== null ? round(S ? ema10 - p : p - ema10) : null;
  const tooLate = { runR, emaGapPts: emaGap, late: false };
  if ((runR !== null && runR >= e.tooLateR) || (emaGap !== null && emaGap >= e.tooLateEma10PctOfWidth * g.width)) {
    tooLate.late = true; block("TOO_LATE", 22, "price has run away from the reaction / the 10m EMA10");
  }
  if (Number.isFinite(decision.lastSupportCloseMs) && now - decision.lastSupportCloseMs > config.decision.staleAfterMs) block("SETUP_STALE", null, "no new supporting evidence for 30 min");
  if (engine18?.available && engine18.defenseFailing?.[D]) block("ENGINE18_DEFENSE_FAILING", null, "Engine 18 defense failing at this zone");
  return { entryOk: blockers.length === 0, blockers, timing, room, tooLate, trend };
}

export default checkEntry;
