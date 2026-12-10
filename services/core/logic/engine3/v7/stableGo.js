// Engine 3 v7 — STABLE GO (rulebook P14; owner Dec 8 2026 11:31–11:37 AZ). Pure, never throws on valid input
// (the orchestrator catches). Completed 10m bars only (closeTimeMs <= now); no lookahead.
//
// Owner: "Once Engine 3 gives a GO (call + entry OK), it stays on. It is not re-decided every minute."
//   START  a LONG / SHORT call with entry OK from this cycle's full entry checks (P9 location, P11 chase guard, rules
//          12 / 15 / 16 / 17 / 22 / 7 ...). Those checks are made ONCE, when the GO starts; it must start legitimately.
//          With the switch ON, acceptance follows P9 like every other path (zone or approach-side buffer).
//   ENDS ONLY ON
//     (a) HELD_10M_BREAK_AGAINST  LONG: a completed 10m close below the midline hold band AND the next completed 10m
//         close also below it (the confirming close after the GO start). SHORT mirror. Same band as P3 / acceptance.
//     (b) ENGINE22_COUNT_INVALIDATED  Engine 22's count is killed while the GO is on (a completed 10m close beyond the
//         card's invalidation / kill level, or Engine 22 marks the count invalid — the same read Engine 3 uses today).
//         A kill against the GO (CLOSE_BELOW vs a LONG, CLOSE_ABOVE vs a SHORT) or with no known side ends it.
//     (c) OPPOSITE_CALL  Engine 3 calls the other direction (under acceptance Rule B only after a held break).
//     (d) TIME_LIMIT_NO_FILL  go.maxMinutes after the start with no filled trade in the GO's direction (null = none).
//     (e) SESSION_HALT  only when the caller passes `sessionBoundaryMs` (the pre-open brief switch ON, #647): a GO started
//         before the latest daily halt / weekend halt start ends at the first cycle at or after it. A GO never crosses a
//         halt; at the reopen a new GO can start only legitimately (a carried call that passed every pre-open re-check
//         and this cycle's entry checks, or a fresh call), and its go.maxMinutes clock runs from that new start.
//         Not passed (null, the default) = no session end, exactly as #696.
//     (f) NEXT_ZONE_REACHED  only with ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED (owner Dec 8 19:35 AZ): price reaches a
//         DIFFERENT Engine 26 zone (inside it or its approach-side buffer). The GO belonged to its own zone; whatever
//         Engine 3 says at the next zone (a SHORT off it, or a new LONG) starts fresh with that zone's own checks.
//         Switch OFF: the GO is unchanged and `nextZoneShadow` records when it would have ended.
//     (g) SETUP_FAILED  only with ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED (owner Dec 8 20:10 AZ: 10m to start and to end):
//         a GO started by a fib-band reclaim ends when a completed 10m bar after the start closes back through the
//         reclaimed line. 5m closes never end it. OFF: `setupFailedShadow` only.
//   NOT an end: price leaving the zone / buffer in the GO's favour (or the visit ending), grade changes, a single 10m
//   close or a wick against it, 1–2 pt pokes, room, the per-minute entry checks.
//   ORDER SIDE (fields only; Engine 3 never places or changes orders): entryArea = drawn zone + approach-side buffer;
//   limitPrice = top of the entry area for a LONG / bottom for a SHORT; priceVsEntryArea INSIDE / BEYOND_FAVORABLE /
//   BEYOND_AGAINST.
//
// Switch: ENGINE3_V7_STABLE_GO_ENABLED (default OFF; config go.enabled). OFF = live output unchanged plus `goShadow`.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { inZoneOrApproachBand } from "./zoneBuffer.js";

const ON = new Set(["yes", "true", "on", "1"]);
const MIN = 60000;
export const GO_STATE_SCHEMA = "engine3.v7.go.v1";
export const GO_END_REASONS = Object.freeze(["HELD_10M_BREAK_AGAINST", "ENGINE22_COUNT_INVALIDATED", "OPPOSITE_CALL", "TIME_LIMIT_NO_FILL", "SESSION_HALT", "NEXT_ZONE_REACHED", "SETUP_FAILED"]);
// Checked once, when the GO starts (owner Dec 8). Listed on the record so nobody has to guess.
export const GO_START_ONLY_CHECKS = Object.freeze([
  "P9 location (rule 2: zone or approach-side buffer)", "rule 12 held 2 cycles", "rule 10 midline chop", "rule 15 half-zone",
  "rule 16 no LONG into the top from below / SHORT into the bottom from above", "rule 16b held midline (2 completed 10m closes)", "rule 17 room", "rule 22 too late (chase guard)",
  "rule 7 weakening", "setup stale", "Engine 18 defense failing",
]);

/** Env switch (default OFF): ENGINE3_V7_STABLE_GO_ENABLED = yes/true/on/1. */
export function engine3V7StableGoEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_STABLE_GO_ENABLED ?? "").trim().toLowerCase());
}

/** Env switch (default OFF): ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED = yes/true/on/1 (P14 f). */
export function engine3V7GoNextZoneEndEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED ?? "").trim().toLowerCase());
}

/** Env switch (default OFF): ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED = yes/true/on/1 (P14 g). */
export function engine3V7GoEndOnFailedSetupEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED ?? "").trim().toLowerCase());
}
/** Per-evaluation switch for P14 (g): args.goEndOnFailedSetupEnabled wins; else config.go.endOnFailedSetup. */
export function goEndOnFailedSetupOn(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.goEndOnFailedSetupEnabled === true || (args?.goEndOnFailedSetupEnabled === undefined && config?.go?.endOnFailedSetup === true);
}

/** Per-evaluation switch for P14 (f): args.goNextZoneEndEnabled wins; else config.go.endAtNextZone. */
export function goNextZoneEndOn(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.goNextZoneEndEnabled === true || (args?.goNextZoneEndEnabled === undefined && config?.go?.endAtNextZone === true);
}

/**
 * P14 (f): is price at a different zone than the GO's own? `g` = this cycle's Engine 26 zone, `side` = its approach side.
 * Different = low or high moved by more than go.sameZoneTolPts. At it = inside the zone or its approach-side buffer.
 */
export function atNextZone({ goZone, g, side, price, config = ENGINE3_V7_CONFIG }) {
  if (!goZone || !g || !fin(g.low) || !fin(g.high) || !fin(price)) return false;
  const tol = config.go?.sameZoneTolPts ?? 0.25;
  const same = Math.abs(g.low - goZone.low) <= tol && Math.abs(g.high - goZone.high) <= tol;
  return !same && inZoneOrApproachBand(price, g, side ?? "UNKNOWN");
}

/** Per-evaluation switch: args.stableGoEnabled wins; else config.go.enabled. */
export function stableGoOn(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.stableGoEnabled === true || (args?.stableGoEnabled === undefined && config?.go?.enabled === true);
}

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r2 = (x) => (fin(x) ? Math.round(x * 100) / 100 : null);
const iso = (ms) => (fin(ms) ? new Date(ms).toISOString() : null);

/** Entry area = the drawn zone plus the near-zone buffer on the approach side (P9). */
export function entryAreaOf(g, bufferSide) {
  if (!g || !fin(g.low) || !fin(g.high)) return null;
  const band = fin(g.band) ? g.band : 0;
  return { low: r2(bufferSide === "BELOW" ? g.low - band : g.low), high: r2(bufferSide === "ABOVE" ? g.high + band : g.high), bufferSide: bufferSide ?? null };
}

/** Where price is vs the entry area, from the GO side's point of view. */
export function priceVsEntryArea(side, area, price) {
  if (!area || !fin(price) || (side !== "LONG" && side !== "SHORT")) return "UNKNOWN";
  if (price >= area.low && price <= area.high) return "INSIDE";
  const above = price > area.high;
  return (side === "LONG") === above ? "BEYOND_FAVORABLE" : "BEYOND_AGAINST";
}

/** Limit price for a pullback entry: top of the entry area for a LONG, bottom for a SHORT. */
export function limitPriceOf(side, area) {
  if (!area) return null;
  return side === "LONG" ? area.high : side === "SHORT" ? area.low : null;
}

/**
 * Held 10m break against a GO (P3 shape): two consecutive completed 10m closes beyond the midline hold band on the
 * other side, the second one closing after `sinceMs`. Returns { breakCloseMs, confirmCloseMs, breakClose, holdClose } | null.
 */
export function heldBreakAgainst({ side, midline, bars10m = [], sinceMs, now, config = ENGINE3_V7_CONFIG }) {
  if (!fin(midline) || !fin(now) || (side !== "LONG" && side !== "SHORT")) return null;
  const hb = config.zoneState.midlineHoldBandPts;
  const against = (b) => (side === "LONG" ? b.close < midline - hb : b.close > midline + hb);
  const done = bars10m.filter((b) => b.closeTimeMs <= now).sort((a, b) => a.startMs - b.startMs);
  for (let i = 1; i < done.length; i++) {
    const b = done[i - 1], n = done[i];
    if (n.closeTimeMs <= sinceMs) continue;
    if (against(b) && against(n)) return { breakCloseMs: b.closeTimeMs, confirmCloseMs: n.closeTimeMs, breakClose: b.close, holdClose: n.close };
  }
  return null;
}

/** Is a kill against this side? CLOSE_BELOW kills a LONG, CLOSE_ABOVE a SHORT; unknown direction = against both. */
const killAgainst = (side, when) => !when || (side === "LONG" ? when === "CLOSE_BELOW" : when === "CLOSE_ABOVE");

/**
 * One step of the GO. Inputs are this cycle's facts; `prior` = the GO state from the last cycle (or null).
 *   call       { direction, grade, heldCycles, call (published call record) }
 *   startOk    this cycle's call + entry OK (full entry checks) — only used to START a GO
 *   killed     { killed: bool, when: "CLOSE_BELOW" | "CLOSE_ABOVE" | null, reason }
 * Returns { state, record }.
 */
export function stepGo({ prior = null, now, price = null, call = {}, startOk = false, startBlockers = [], g = null, bufferSide = null, visitId = null,
  candidateId = null, bars10m = [], killed = { killed: false, when: null, reason: null }, openTradeDirection = null, maxMinutes, sessionBoundaryMs = null, nextZoneEnd = false, setupLine = null, failedSetupEnd = false,
  config = ENGINE3_V7_CONFIG }) {
  const maxMin = maxMinutes !== undefined ? maxMinutes : config.go.maxMinutes;
  const st = prior?.schema === GO_STATE_SCHEMA ? prior : null;
  const dir = call?.direction;
  let cur = st?.active ? { ...st } : null;
  let ended = null;
  if (cur) {
    const S = cur.side, opp = S === "LONG" ? "SHORT" : "LONG";
    const filled = openTradeDirection === S;
    const hb = heldBreakAgainst({ side: S, midline: cur.zone.midline, bars10m, sinceMs: cur.startedAtMs, now, config });
    const nz = atNextZone({ goZone: cur.zone, g, side: bufferSide, price, config });
    // P14 (g): a completed 10m close after the start back through the line the GO's reclaim was made at.
    const sfBar = fin(cur.setupLine) ? bars10m.filter((b) => b.closeTimeMs > cur.startedAtMs && b.closeTimeMs <= now)
      .find((b) => (S === "LONG" ? b.close < cur.setupLine : b.close > cur.setupLine)) : null;
    const sfDetail = sfBar ? `10m close ${r2(sfBar.close)} back ${S === "LONG" ? "below" : "above"} the reclaimed line ${r2(cur.setupLine)} (${iso(sfBar.closeTimeMs)?.slice(11, 16)}Z)` : null;
    const nzDetail = nz ? `price ${r2(price)} reached the next zone ${r2(g.low)}-${r2(g.high)} (GO zone ${r2(cur.zone.low)}-${r2(cur.zone.high)})` : null;
    if (fin(sessionBoundaryMs) && cur.startedAtMs < sessionBoundaryMs && sessionBoundaryMs <= now)
      ended = { reason: "SESSION_HALT", detail: `daily / weekend halt at ${iso(sessionBoundaryMs)?.slice(0, 16)}Z: a GO never crosses a halt`, at: sessionBoundaryMs };
    else if (dir === opp) ended = { reason: "OPPOSITE_CALL", detail: `Engine 3 called ${opp}` };
    else if (sfBar && failedSetupEnd) ended = { reason: "SETUP_FAILED", detail: sfDetail, at: sfBar.closeTimeMs };
    else if (nz && nextZoneEnd) ended = { reason: "NEXT_ZONE_REACHED", detail: nzDetail };
    else if (hb) ended = { reason: "HELD_10M_BREAK_AGAINST", detail: `10m closes ${r2(hb.breakClose)} / ${r2(hb.holdClose)} ${S === "LONG" ? "below" : "above"} the midline ${r2(cur.zone.midline)} (held ${iso(hb.confirmCloseMs)?.slice(11, 16)}Z)`, at: hb.confirmCloseMs };
    else if (killed?.killed && !cur.killedSeen && killAgainst(S, killed.when)) ended = { reason: "ENGINE22_COUNT_INVALIDATED", detail: String(killed.reason ?? "Engine 22 count killed").toLowerCase().replace(/_/g, " ") };
    else if (fin(maxMin) && !filled && now - cur.startedAtMs >= maxMin * MIN) ended = { reason: "TIME_LIMIT_NO_FILL", detail: `${maxMin} min with no fill` };
    if (ended) {
      cur = { ...cur, active: false, endedAtMs: now, endReason: ended.reason, endDetail: ended.detail, endPrice: fin(price) ? price : null, minutesActive: Math.round((now - cur.startedAtMs) / MIN) };
    } else {
      cur.killedSeen = Boolean(killed?.killed);
      // Switch OFF: remember the first cycle the GO would have ended at the next zone (shadow only, no effect).
      if (sfBar && !failedSetupEnd && !cur.setupFailedShadow) cur.setupFailedShadow = { wouldEndAtMs: now, wouldEndAt: iso(now), detail: sfDetail, price: fin(price) ? price : null };
      if (nz && !nextZoneEnd && !cur.nextZoneShadow) cur.nextZoneShadow = { wouldEndAtMs: now, wouldEndAt: iso(now), detail: nzDetail, price: fin(price) ? price : null };
      cur.cycles = (cur.cycles ?? 0) + 1;
      cur.filled = filled;
      if (dir === S && call.grade && call.grade !== "none") cur.grade = call.grade; // grade may change while active
      if (dir === S && call.call) cur.call = call.call;
    }
  }
  // Start: only when no GO is active and none ended this cycle (a new GO starts on a later cycle, legitimately).
  if (!cur?.active && !ended && startOk && (dir === "LONG" || dir === "SHORT") && g) {
    const area = entryAreaOf(g, bufferSide);
    cur = { schema: GO_STATE_SCHEMA, active: true, side: dir, grade: call.grade ?? null, startedAtMs: now, startPrice: fin(price) ? price : null,
      zone: { low: g.low, high: g.high, midline: g.midline, band: g.band ?? null }, entryArea: area, bufferSide: bufferSide ?? null,
      visitId: visitId ?? null, candidateId: candidateId ?? null, call: call.call ?? null, startHeldCycles: call.heldCycles ?? 0, cycles: 0,
      killedSeen: Boolean(killed?.killed), filled: openTradeDirection === dir, setupLine: fin(setupLine) ? setupLine : null, endedAtMs: null, endReason: null, endDetail: null, endPrice: null, minutesActive: 0 };
  }
  const state = cur ?? (st ? { ...st } : null);
  return { state, record: goRecord(state, { now, price, maxMin, startBlockers, started: Boolean(cur?.active && cur.startedAtMs === now) }) };
}

/** Published GO record (spec: go {active, side, grade, startedAtMs, startPrice, endedAtMs, endReason, minutesActive} + order-side fields). */
export function goRecord(s, { now, price, maxMin, startBlockers = [], started = false } = {}) {
  if (!s) return { active: false, side: null, grade: null, startedAtMs: null, startedAt: null, startPrice: null, endedAtMs: null, endedAt: null, endReason: null,
    minutesActive: 0, maxMinutes: maxMin ?? null, entryArea: null, limitPrice: null, priceVsEntryArea: null, startBlockersNow: startBlockers };
  const active = s.active === true;
  return {
    active, side: s.side, grade: s.grade, startedAtMs: s.startedAtMs, startedAt: iso(s.startedAtMs), startPrice: s.startPrice, startedThisCycle: started,
    endedAtMs: active ? null : s.endedAtMs, endedAt: active ? null : iso(s.endedAtMs), endReason: active ? null : s.endReason, endDetail: active ? null : s.endDetail,
    endPrice: active ? null : s.endPrice ?? null,
    minutesActive: active ? Math.round((now - s.startedAtMs) / MIN) : s.minutesActive, maxMinutes: maxMin ?? null,
    zone: s.zone, entryArea: s.entryArea, limitPrice: active ? limitPriceOf(s.side, s.entryArea) : null,
    priceVsEntryArea: active ? priceVsEntryArea(s.side, s.entryArea, price) : null,
    heldCycles: (s.startHeldCycles ?? 0) + (s.cycles ?? 0), filled: s.filled === true, fillSource: "args.openTradeDirection",
    visitId: s.visitId, candidateId: s.candidateId, startChecksOnce: GO_START_ONLY_CHECKS,
    nextZoneShadow: s.nextZoneShadow ?? null, setupLine: s.setupLine ?? null, setupFailedShadow: s.setupFailedShadow ?? null,
  };
}

export default stepGo;
