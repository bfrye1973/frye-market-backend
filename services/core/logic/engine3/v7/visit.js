// Engine 3 v7 — Part 2: VISIT (spec §2.2, rules 2 and 3). Pure, never throws
// (the orchestrator catches). One visit = one stay of price at ONE zone while
// the Engine 26 location alarm is on (zone or its near-zone buffer on the APPROACH side only, owner §8;
// 10m wicks count).
//
// - Rule 2: price out of zone and approach buffer (live as-of price, R2), confirmed by the last
//   `exitConfirmBars1m` completed 1m closes also outside, ends the visit. Every call resets with it (the
//   decision state is keyed by visitId); nothing is held. Price beyond the FAR edge is outside (no buffer
//   there), but a far-edge wick that closes back inside does not end the visit.
// - Rule 3: a return is a NEW visit; no direction on the first completed bar back.
// - Visit start = start of the first completed 1m bar that touched the zone or
//   band (else the forming minute). Bars that start before it are pre-visit
//   price action and never visit evidence (B1/B2 Sentinel lesson).
// - Approach side = side of the last completed 1m close outside the zone before
//   the visit started; fixed for the visit (UNKNOWN if none). Price-action reads (arrival, rule 16) use it.
// - Buffer side (`bufferSide`) = location.approachSide when the visit starts (B1 rule: completed 10m closes
//   beyond zone + buffer). Fixed for the visit; a new visit recomputes it. Only it decides where the
//   near-zone buffer is (location, exit, evidence, decision). UNKNOWN = no buffer (fail closed).
//   If a SESSION_GAP ends the old visit in this same cycle, the side location carried from that visit is
//   dropped: it is read again from completed 10m closes as of the new visit's start (no lookahead).
// - Each completed 1m bar is processed once (cursor), so re-evaluating the same
//   unchanged candle changes nothing.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { normalizeApproachSide, approachSideFromCloses } from "./zoneBuffer.js";
// Same §8 functions when Engine 26 midline zones are off; Engine 26's reading area when on (readBand.js).
import { inReadingArea as inZoneOrApproachBand, rangeInReadingArea as rangeTouchesApproachBand, ENGINE26_HELD_STATE } from "./readBand.js";

const SCHEMA = "engine3.v7.visit.v1";
const MIN = 60000;

function sideOutside(close, g) {
  return close > g.high ? "ABOVE" : close < g.low ? "BELOW" : null;
}

function endVisit(s, atMs, reason) {
  if (!s.active) return;
  s.lastExit = { visitId: s.active.visitId, number: s.active.number, startedAtMs: s.active.startedAtMs, endedAtMs: atMs, reason };
  s.active = null;
}

export function trackVisit({ prior = null, location = null, bars1m = [], bars10m = null, now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const g = location?.zone ?? null;
  const reasonCodes = [];
  let s = prior?.schema === SCHEMA ? structuredClone(prior) : null;
  if (!s || s.zoneKey !== (g?.key ?? null)) {
    if (s?.active) reasonCodes.push("VISIT_ENDED_ZONE_CHANGED");
    s = { schema: SCHEMA, zoneKey: g?.key ?? null, lastProcessedCloseMs: null, lastOutsideSide: null, lastBarCloseMs: null, visitCount: 0, active: null, lastExit: s?.lastExit ?? null };
  }
  if (!g || !Number.isFinite(now)) {
    return { state: s, view: viewOf(s, bars1m, now, 0, null, reasonCodes, config) };
  }
  // State written before the buffer side existed: adopt the side location read this cycle, then keep it.
  if (s.active && typeof s.active.bufferSide !== "string") s.active.bufferSide = normalizeApproachSide(location?.approachSide);
  let startSide = normalizeApproachSide(location?.approachSide);

  const all = bars1m.filter((b) => b.closeTimeMs <= now);
  const cold = s.lastProcessedCloseMs === null;
  let fresh = cold ? all.slice(-config.input.initialLookbackBars1m) : all.filter((b) => b.closeTimeMs > s.lastProcessedCloseMs);
  if (cold && fresh.length && all.length > fresh.length) {
    // Seed the approach side from the completed bars before the lookback window.
    for (const b of all.slice(0, all.length - fresh.length)) { const o = sideOutside(b.close, g); if (o) s.lastOutsideSide = o; }
  }
  if (fresh.length > config.input.maxNewBarsPerCycle) { fresh = fresh.slice(-config.input.maxNewBarsPerCycle); reasonCodes.push("NEW_BARS_TRUNCATED_TO_BOUND"); }

  // R2 (owner Dec 2): a visit lives on the LIVE price. A stale completed-10m wick alarm can no longer keep a
  // visit alive for hours: the visit ends as soon as the as-of price is outside the zone + band and starts only
  // while it is inside (unknown price = no change).
  const alarmFor = (side) => (location.alarm === "AT_ZONE" || location.alarm === "NEAR_ZONE") &&
    (side === startSide ? location.priceInZoneOrBand === true : inZoneOrApproachBand(location.price, g, side));
  let alarmOn = alarmFor(startSide);
  // A session gap ended the old visit: its side is not the new visit's. Re-read it from completed 10m closes
  // as of `asOfMs` (the new visit's start; no lookahead). No 10m bars = UNKNOWN (no buffer).
  const rereadSide = (asOfMs) => {
    const side = Array.isArray(bars10m) ? approachSideFromCloses(bars10m, g, asOfMs, config.location.approachLookback10mBars) : "UNKNOWN";
    alarmOn = alarmFor(side);
    startSide = side;
  };
  let startBar = null, approachAtStart = null;
  for (const b of fresh) {
    if (s.active && b.startMs - s.active.lastBarCloseMs > config.visit.sessionGapMs) { endVisit(s, s.active.lastBarCloseMs, "SESSION_GAP"); reasonCodes.push("VISIT_ENDED_SESSION_GAP"); rereadSide(b.startMs); }
    if (!s.active && alarmOn && !startBar && rangeTouchesApproachBand(b, g, startSide)) { startBar = b; approachAtStart = s.lastOutsideSide; }
    if (s.active) s.active.lastBarCloseMs = b.closeTimeMs;
    if (startBar && b.startMs >= startBar.startMs) {
      // bars of the new visit are processed below once it opens
    } else {
      const o = sideOutside(b.close, g); if (o) s.lastOutsideSide = o;
    }
    s.lastBarCloseMs = b.closeTimeMs;
    s.lastProcessedCloseMs = b.closeTimeMs;
  }
  if (s.active && s.lastBarCloseMs !== null && now - s.lastBarCloseMs > config.visit.sessionGapMs) { endVisit(s, s.lastBarCloseMs, "SESSION_GAP"); reasonCodes.push("VISIT_ENDED_SESSION_GAP"); rereadSide(Math.floor(now / MIN) * MIN); }

  // Engine 26 midline zones ON (location.readBand, opt-in): Engine 26 owns the visit. It ends only when Engine 26
  // drops the zone (a completed 10m bar fully outside the reading area; zone change / hand-off = new zone key) or
  // publishes a new visit id for it. No 1m-close confirmation; HELD_LAST_10M_BAR_IN_READ_BAND keeps it alive.
  const rb = location?.readBand?.mode === "MIDLINE" ? location.readBand : null;
  const e26Id = rb?.engine26VisitId ?? null;
  if (rb && s.active && e26Id && s.active.engine26VisitId !== e26Id) {
    endVisit(s, now, s.active.engine26VisitId ? "ENGINE26_NEW_VISIT" : "ENGINE26_VISIT_ID_ADOPTED");
    reasonCodes.push(s.lastExit.reason === "ENGINE26_NEW_VISIT" ? "VISIT_ENDED_ENGINE26_NEW_VISIT" : "VISIT_ENDED_ENGINE26_VISIT_ID_ADOPTED");
  }

  // UNKNOWN (no as-of price) changes nothing: no start, no end.
  // Ends on the live price, confirmed by the last N completed 1m closes also outside (a one- or two-minute poke
  // past the band edge is not leaving; Nov 30 08:38-08:48 real bars).
  // Outside = beyond the zone + buffer on the visit's buffer side, or beyond the real line on the far side.
  const bufferSide = s.active?.bufferSide ?? startSide;
  const outsideBand = (c) => !inZoneOrApproachBand(c, g, bufferSide);
  const tail = all.slice(-config.visit.exitConfirmBars1m);
  const leftConfirmed = !rb && location.priceInZoneOrBand === false && tail.every((b) => outsideBand(b.close));
  // Alarm off: ends at once unless the live price is known outside, which needs the 1m close confirmation
  // (a far-edge wick that closes back inside is not leaving). Midline zones ON: Engine 26's alarm decides.
  const alarmOffEnds = location.alarm === "NONE" && (rb ? true : location.priceInZoneOrBand !== false);
  if (s.active && (alarmOffEnds || leftConfirmed)) {
    endVisit(s, now, rb ? "ENGINE26_VISIT_ENDED" : "LEFT_ZONE_AND_BAND");
    reasonCodes.push(rb ? "VISIT_ENDED_ENGINE26_READ_BAND" : "VISIT_ENDED_LEFT_ZONE_AND_BAND");
  }
  if (!s.active && alarmOn) {
    // Midline zones ON, no 1m bar seen touching it this cycle (e.g. Engine 26 started a new visit at the same zone):
    // Engine 26's own start (never after now).
    const e26StartMs = rb ? Date.parse(rb.engine26VisitStartedAt ?? "") : NaN;
    const startedAtMs = startBar ? startBar.startMs : Number.isFinite(e26StartMs) && e26StartMs <= now ? e26StartMs : Math.floor(now / MIN) * MIN;
    const rel = location.relation === "ABOVE_ZONE" ? "ABOVE" : location.relation === "BELOW_ZONE" ? "BELOW" : null;
    const approachSide = (startBar ? approachAtStart : s.lastOutsideSide) ?? rel ?? "UNKNOWN";
    s.visitCount += 1;
    s.active = {
      // Midline zones ON: Engine 26's visit id (one id for Engines 3 / 4 / 6 / 8).
      visitId: e26Id ?? `${s.zoneKey}|${new Date(startedAtMs).toISOString()}`,
      number: s.visitCount,
      startedAtMs,
      approachSide,
      bufferSide: startSide,
      lastBarCloseMs: s.lastBarCloseMs ?? startedAtMs,
      ...(rb ? { engine26VisitId: e26Id, handoffFrom: rb.handoffFrom ?? null } : {}),
    };
    reasonCodes.push("VISIT_STARTED");
  }
  // Outside a visit the approach-side memory keeps following completed closes.
  if (!s.active) for (const b of fresh) { const o = sideOutside(b.close, g); if (o) s.lastOutsideSide = o; }
  const view = viewOf(s, all, now, fresh.length, fresh.at(-1)?.closeTimeMs ?? null, reasonCodes, config);
  view.outsideUnconfirmed = !rb && Boolean(s.active) && location.priceInZoneOrBand === false; // poke past the band: entry blocked, call kept
  if (rb) {
    // Midline zones ON: Engine 26 keeps the visit; outside the reading area (HELD) = call kept, no new entry.
    view.readBandMode = true;
    view.readBandHeld = Boolean(s.active) && rb.engine26State === ENGINE26_HELD_STATE;
    view.outsideReadBand = Boolean(s.active) && location.priceInZoneOrBand === false;
    view.engine26VisitId = s.active?.engine26VisitId ?? null;
    view.handoffFrom = s.active?.handoffFrom ?? null;
  }
  return { state: s, view };
}

function viewOf(s, bars, now, newBars, newBarCloseMs, reasonCodes, config) {
  const a = s.active;
  const barsInVisit = a ? bars.filter((b) => b.startMs >= a.startedAtMs && b.closeTimeMs <= now).length : 0;
  return {
    active: Boolean(a),
    visitId: a?.visitId ?? null,
    number: a?.number ?? null,
    isReentry: Boolean(a && a.number > 1),
    startedAtMs: a?.startedAtMs ?? null,
    approachSide: a?.approachSide ?? null,
    bufferSide: a?.bufferSide ?? null,
    barsInVisit,
    timeInVisitMs: a && Number.isFinite(now) ? Math.max(0, now - a.startedAtMs) : 0,
    firstBarBack: Boolean(a) && barsInVisit < config.visit.minCompleted1mBarsBeforeDirection,
    newBars,
    newBarCloseMs,
    lastExit: s.lastExit,
    reasonCodes,
  };
}

export default trackVisit;
