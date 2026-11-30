// services/core/tests/strategy1ZoneRulesV1.test.js
//
// Strategy 1 zone rules v1 (issue #444, owner rules §7, Nov 30 2026).
// Synthetic fixtures only (no market data). Zone 5000-5040, midline 5020.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_STRATEGY1_ZONE_RULES_CONFIG,
  isStrategy1ZoneRulesEnabled,
  resolveStrategy1ZoneRulesConfig,
} from "../logic/strategy1/zoneRules/zoneRulesConfig.js";
import { evaluateStrategy1ZoneEntry } from "../logic/strategy1/zoneRules/evaluateZoneEntry.js";
import {
  computeStrategy1RoomToTarget,
  evaluateStrategy1ZoneRuleHolds,
  evaluateStrategy1ZoneRulesForEngine6,
} from "../logic/strategy1/zoneRules/evaluateZoneRuleHolds.js";
import {
  applyZoneRulesToEngine3Handoff,
  applyZoneRulesToEngine4Participation,
  attachZoneEntryToEngine26Candidate,
  resetEngine3HandoffOutsideZone,
} from "../logic/strategy1/zoneRules/applyZoneRules.js";
import {
  loadStrategy1ZoneRulesState,
  saveStrategy1ZoneRulesState,
} from "../logic/strategy1/zoneRules/zoneRulesStateStore.js";
import { evaluateEngine6Strategy1Phase4Contract } from "../logic/engine6/strategy1PermissionContract.js";

const MIN = 60 * 1000;
const T0 = Date.UTC(2030, 0, 7, 10, 0, 0); // 10-minute aligned, synthetic
const ZONE = { lo: 5000, hi: 5040, mid: 5020 };

const IDENTITY = {
  laneId: "minute",
  strategyId: "intraday_scalp@10m",
  symbol: "ES",
  candidateId: "E26C-SYN",
  zoneId: "E26Z-SYN",
  setupClass: "NEGOTIATED_ZONE_ROTATION",
  setupGrade: "A+++",
  identitySetupKey: "NEGOTIATED_ZONE_ROTATION",
  candidateIdentityVersion: "engine26.strategy1.v2",
};

function candidate(price, extra = {}) {
  return {
    ...IDENTITY,
    active: true,
    direction: "NEUTRAL",
    directionState: "NEUTRAL_NO_DIRECTIONAL_EDGE",
    currentPrice: price,
    entryZoneLow: ZONE.lo,
    entryZoneHigh: ZONE.hi,
    entryZoneMidline: ZONE.mid,
    entryZone: { low: ZONE.lo, high: ZONE.hi, midline: ZONE.mid, mid: ZONE.mid },
    targetZone: null,
    ...extra,
  };
}

// 10m bar starting `minutesFromT0` after T0 (time in seconds, like the feed).
function bar(minutesFromT0, o, h, l, c) {
  return { time: (T0 + minutesFromT0 * MIN) / 1000, open: o, high: h, low: l, close: c, volume: 1000 };
}

function entry({ atMin, price, bars = [], prior = null, config = null }) {
  return evaluateStrategy1ZoneEntry({
    config,
    nowMs: T0 + atMin * MIN,
    currentPrice: price,
    engine26LocationCandidate: candidate(price),
    bars10m: bars,
    priorState: prior,
  });
}

function e3(direction = "LONG", qualified = true) {
  return {
    ...IDENTITY,
    direction,
    engine3Strategy1QualifiedForEngine6: qualified,
    evaluationAuthorized: true,
    authorized: true,
    allowed: qualified,
    reactionConfirmed: qualified,
    participationEvaluationEligible: qualified,
    authorizedReactionState: qualified ? "REACTION_CONFIRMED" : "REACTION_WAITING",
    blockers: [],
    reasonCodes: [],
  };
}

function e4(direction = "LONG", relativeVolume = 1.2, extra = {}) {
  return {
    ...IDENTITY,
    direction,
    intendedDirection: direction,
    participationConfirmed: direction !== "NEUTRAL",
    confirmed: direction !== "NEUTRAL",
    allowed: direction !== "NEUTRAL",
    hardBlocked: false,
    relativeVolume,
    participationState: "PARTICIPATION_CONFIRMED",
    status: "PARTICIPATION_CONFIRMED",
    blockers: [],
    reasonCodes: [],
    ...extra,
  };
}

// Runs one cycle: zone entry + holds, returns { ze, holds, state }.
function cycle({ atMin, price, bars = [], prior = null, reaction = e3(), participation = e4(), config = null }) {
  const ze = entry({ atMin, price, bars, prior, config });
  const holds = evaluateStrategy1ZoneRuleHolds({
    config,
    nowMs: T0 + atMin * MIN,
    zoneEntry: ze,
    engine3Reaction: resetEngine3HandoffOutsideZone(reaction, ze),
    engine4Participation: participation,
    priorState: prior,
  });
  return { ze, holds, state: holds.nextState };
}

// ---------------------------------------------------------------------------
// Config / switch

test("switch defaults to OFF; only explicit values turn it on", () => {
  assert.equal(isStrategy1ZoneRulesEnabled({}), false);
  assert.equal(isStrategy1ZoneRulesEnabled({ STRATEGY1_ZONE_RULES_V1: "0" }), false);
  assert.equal(isStrategy1ZoneRulesEnabled({ STRATEGY1_ZONE_RULES_V1: "NO" }), false);
  assert.equal(isStrategy1ZoneRulesEnabled({ STRATEGY1_ZONE_RULES_V1: "1" }), true);
  assert.equal(isStrategy1ZoneRulesEnabled({ STRATEGY1_ZONE_RULES_V1: "yes" }), true);
});

test("owner thresholds live in one config and can be overridden for backtests", () => {
  assert.equal(DEFAULT_STRATEGY1_ZONE_RULES_CONFIG.zoneDwellMinutes, 20);
  assert.equal(DEFAULT_STRATEGY1_ZONE_RULES_CONFIG.minRelativeVolume, 1.0);
  assert.equal(DEFAULT_STRATEGY1_ZONE_RULES_CONFIG.holdCycles, 2);
  assert.equal(DEFAULT_STRATEGY1_ZONE_RULES_CONFIG.zoneProximityPts, 3);
  const tuned = resolveStrategy1ZoneRulesConfig({ minRelativeVolume: 1.3, holdCycles: 3, bogus: 9, trendFilterMode: "enforce" });
  assert.equal(tuned.minRelativeVolume, 1.3);
  assert.equal(tuned.holdCycles, 3);
  assert.equal(tuned.trendFilterMode, "ENFORCE");
  assert.equal("bogus" in tuned, false);
  assert.equal(resolveStrategy1ZoneRulesConfig({ minRelativeVolume: -1 }).minRelativeVolume, 1.0);
});

// ---------------------------------------------------------------------------
// Rule 1: price leaves the zone -> Engine 3/4 reset and stay off

test("rule 1: leaving the zone resets Engine 3/4 holds and withdraws a held Engine 3 signal", () => {
  let c = cycle({ atMin: 0, price: 5030 });
  c = cycle({ atMin: 3, price: 5025, prior: c.state, bars: [] });
  c = cycle({ atMin: 6, price: 5024, prior: c.state });
  assert.equal(c.ze.phase, "IN_ZONE");

  // 17.5 pts above the zone (the Nov 30 04:00 shape)
  const out = cycle({ atMin: 9, price: 5057.5, prior: c.state });
  assert.equal(out.ze.phase, "OUTSIDE_ZONE");
  assert.equal(out.ze.resetNow, true);
  assert.equal(out.holds.engine3.consecutiveCycles, 0);
  assert.equal(out.holds.engine4.consecutiveCycles, 0);
  assert.ok(out.holds.engine3.blockers.includes("ZONE_RULES_ENGINE3_OFF_OUTSIDE_ZONE"));

  const reset = resetEngine3HandoffOutsideZone(e3("LONG"), out.ze);
  assert.equal(reset.engine3Strategy1QualifiedForEngine6, false);
  assert.equal(reset.reactionConfirmed, false);
  assert.equal(reset.participationEvaluationEligible, false);
  assert.equal(reset.strategy1ZoneRules.reset, true);
  assert.equal(reset.strategy1ZoneRules.raw.engine3Strategy1QualifiedForEngine6, true);

  // Still off while it stays out, and near-but-not-back-inside does not wake it.
  const stillOut = cycle({ atMin: 12, price: 5050, prior: out.state });
  assert.equal(stillOut.ze.phase, "OUTSIDE_ZONE");
  const near = cycle({ atMin: 15, price: 5042, prior: stillOut.state });
  assert.equal(near.ze.relation, "NEAR_ZONE");
  assert.equal(near.ze.phase, "OUTSIDE_ZONE");
  assert.equal(near.ze.engineLookingActive, false);
});

test("rule 1: within the 3-pt tolerance is not an exit (hysteresis)", () => {
  let c = cycle({ atMin: 0, price: 5030 });
  c = cycle({ atMin: 3, price: 5042.5, prior: c.state });
  assert.equal(c.ze.phase, "IN_ZONE");
  assert.equal(c.ze.relation, "NEAR_ZONE");
  assert.equal(c.ze.withinProximity, true);
});

test("rule 1: a completed 10m close beyond the tolerance between cycles restarts the entry", () => {
  let c = cycle({ atMin: 1, price: 5030, bars: [] });
  const enteredAt = c.ze.enteredAtMs;
  const bars = [bar(10, 5030, 5050, 5029, 5048)]; // closed 8 pts above at minute 20
  c = cycle({ atMin: 21, price: 5035, prior: c.state, bars });
  assert.equal(c.ze.phase, "ZONE_ENTRY_WAKE_UP");
  assert.equal(c.ze.resetNow, true);
  assert.ok(c.ze.enteredAtMs > enteredAt);
  assert.equal(c.ze.enteredAtSource, "BAR_CLOSE_REENTRY");
});

// ---------------------------------------------------------------------------
// Rule 2: re-entry publishes the wake-up state

test("rule 2: re-entering the zone publishes ZONE_ENTRY_WAKE_UP, then IN_ZONE", () => {
  const out = cycle({ atMin: 0, price: 5050 });
  assert.equal(out.ze.phase, "OUTSIDE_ZONE");
  const wake = cycle({ atMin: 3, price: 5038, prior: out.state });
  assert.equal(wake.ze.phase, "ZONE_ENTRY_WAKE_UP");
  assert.equal(wake.ze.zoneEntryWakeUp, true);
  assert.equal(wake.ze.engineLookingActive, true);
  assert.equal(wake.ze.enteredAtMs, T0 + 3 * MIN);
  const next = cycle({ atMin: 6, price: 5036, prior: wake.state });
  assert.equal(next.ze.phase, "IN_ZONE");

  const attached = attachZoneEntryToEngine26Candidate(candidate(5038), wake.ze);
  assert.equal(attached.strategy1ZoneEntry.phase, "ZONE_ENTRY_WAKE_UP");
  assert.equal(attached.candidateId, IDENTITY.candidateId);
});

test("rule 2: with no saved state, entry time is derived from completed bars only", () => {
  const bars = [bar(0, 5060, 5061, 5049, 5050), bar(10, 5050, 5051, 5030, 5032)];
  const ze = entry({ atMin: 21, price: 5031, bars });
  assert.equal(ze.phase, "ZONE_ENTRY_WAKE_UP");
  assert.equal(ze.enteredAtSource, "BARS_LAST_CLOSE_OUTSIDE");
  assert.equal(ze.enteredAtMs, T0 + 10 * MIN);
  // A bar that has not closed at decision time is ignored (no lookahead).
  const forming = entry({ atMin: 25, price: 5031, bars: [...bars, bar(20, 5031, 5070, 5030, 5069)] });
  assert.equal(forming.enteredAtMs, T0 + 10 * MIN);
});

// ---------------------------------------------------------------------------
// Rule 3: LONG A++ midline retest

test("rule 3: LONG A++ needs a pullback near the midline that holds at or above it", () => {
  const out = cycle({ atMin: 0, price: 5050 });
  let c = cycle({ atMin: 3, price: 5036, prior: out.state });
  assert.equal(c.ze.sideRules.longAllowed, false);
  assert.ok(c.ze.sideRules.longBlockers.includes("ZONE_RULES_LONG_NO_MIDLINE_PULLBACK_YET"));

  // Pullback to 5024.75 (4.75 above the 5020 midline), then back up.
  c = cycle({ atMin: 6, price: 5024.75, prior: c.state });
  c = cycle({ atMin: 9, price: 5029, prior: c.state });
  assert.equal(c.ze.lowSinceEntry, 5024.75);
  assert.equal(c.ze.sideRules.longMidlineRetest, true);
  assert.equal(c.ze.sideRules.longAllowed, true);
});

test("rule 3: a completed 10m close below the midline fails the A++ hold", () => {
  const out = cycle({ atMin: 0, price: 5050 });
  let c = cycle({ atMin: 3, price: 5036, prior: out.state });
  const bars = [bar(10, 5030, 5031, 5016, 5018)];
  c = cycle({ atMin: 21, price: 5022, prior: c.state, bars });
  assert.equal(c.ze.closeBelowMidlineSinceEntry, true);
  assert.equal(c.ze.sideRules.longMidlineRetest, false);
});

// ---------------------------------------------------------------------------
// Rule 4: SHORT needs 20 min in zone + 10m close below midline; no top-half shorts

test("rule 4: no SHORT 3 minutes after touching the zone top (Nov 30 05:01 shape)", () => {
  const out = cycle({ atMin: 0, price: 5045 });
  const c = cycle({ atMin: 3, price: 5037, prior: out.state, reaction: e3("SHORT"), participation: e4("SHORT", 0.68) });
  assert.equal(c.ze.sideRules.shortAllowed, false);
  assert.ok(c.ze.sideRules.shortBlockers.includes("ZONE_RULES_NO_SHORT_IN_TOP_HALF"));
  assert.ok(c.ze.sideRules.shortBlockers.includes("ZONE_RULES_SHORT_NEEDS_20_MIN_IN_ZONE"));
  assert.equal(c.holds.engine3.passedThisCycle, false);
});

test("rule 4: SHORT allowed after 2 completed 10m bars / 20 min and a 10m close below the midline", () => {
  const out = cycle({ atMin: 0, price: 5045 });
  let c = cycle({ atMin: 1, price: 5035, prior: out.state });
  const bars = [bar(0, 5045, 5046, 5030, 5032), bar(10, 5032, 5034, 5016, 5017)];
  c = cycle({ atMin: 21, price: 5018, prior: c.state, bars });
  assert.equal(c.ze.completed10mBarsInZone, 2);
  assert.equal(c.ze.dwellSatisfied, true);
  assert.equal(c.ze.latest10mCloseVsMidline, "BELOW");
  assert.equal(c.ze.sideRules.shortAllowed, true);
  // ... but not if price is back in the top half
  const top = cycle({ atMin: 24, price: 5026, prior: c.state, bars });
  assert.equal(top.ze.sideRules.shortAllowed, false);
});

test("rule 4 mirror: no LONG in the bottom half until 20 min in zone and a 10m close above the midline", () => {
  const out = cycle({ atMin: 0, price: 4990 });
  let c = cycle({ atMin: 1, price: 5004, prior: out.state });
  c = cycle({ atMin: 4, price: 5012, prior: c.state });
  assert.equal(c.ze.sideRules.longAllowed, false);
  assert.ok(c.ze.sideRules.longBlockers.includes("ZONE_RULES_NO_LONG_IN_BOTTOM_HALF"));
  const bars = [bar(0, 4990, 5008, 4989, 5006), bar(10, 5006, 5026, 5005, 5024)];
  c = cycle({ atMin: 21, price: 5023, prior: c.state, bars });
  assert.equal(c.ze.sideRules.longDwellMidlineClose, true);
  assert.equal(c.ze.sideRules.longAllowed, true);
});

// ---------------------------------------------------------------------------
// Rule 5: Engine 3 must hold 2 consecutive cycles

function aPlusPlusSetup() {
  const out = cycle({ atMin: 0, price: 5050 });
  let c = cycle({ atMin: 3, price: 5036, prior: out.state, reaction: e3("LONG", false) });
  c = cycle({ atMin: 6, price: 5023, prior: c.state, reaction: e3("LONG", false) });
  return c;
}

test("rule 5: Engine 3 reaction counts only after 2 consecutive cycles", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 0.6) });
  assert.equal(c.holds.engine3.consecutiveCycles, 1);
  assert.equal(c.holds.engine3.held, false);
  const withheld = applyZoneRulesToEngine3Handoff(e3("LONG"), c.holds);
  assert.equal(withheld.engine3Strategy1QualifiedForEngine6, false);
  assert.ok(withheld.blockers.includes("ZONE_RULES_ENGINE3_REACTION_NOT_HELD_2_CYCLES"));

  c = cycle({ atMin: 12, price: 5027, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 0.6) });
  assert.equal(c.holds.engine3.consecutiveCycles, 2);
  assert.equal(c.holds.engine3.held, true);
  const kept = applyZoneRulesToEngine3Handoff(e3("LONG"), c.holds);
  assert.equal(kept.engine3Strategy1QualifiedForEngine6, true);
});

test("rule 5: a lost cycle, a repeat build or a long gap does not count as holding", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG") });
  // repeat build 20 s later: same cycle, no increment
  const repeat = evaluateStrategy1ZoneRuleHolds({
    nowMs: T0 + 9 * MIN + 20000,
    zoneEntry: entry({ atMin: 9.33, price: 5026, prior: c.state }),
    engine3Reaction: e3("LONG"),
    engine4Participation: e4("LONG"),
    priorState: c.state,
  });
  assert.equal(repeat.engine3.consecutiveCycles, 1);
  // lost cycle resets
  const lost = cycle({ atMin: 12, price: 5026, prior: c.state, reaction: e3("LONG", false) });
  assert.equal(lost.holds.engine3.consecutiveCycles, 0);
  // gap > 10 minutes restarts
  const gap = cycle({ atMin: 30, price: 5026, prior: c.state, reaction: e3("LONG") });
  assert.equal(gap.holds.engine3.consecutiveCycles, 1);
});

// ---------------------------------------------------------------------------
// Rule 6: Engine 4 relative volume >= 1.0 for 2 cycles, same direction, NEUTRAL never matches

test("rule 6: Engine 4 below 1.0 relative volume never confirms (0.63 / 0.68 shapes)", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 0.63) });
  c = cycle({ atMin: 12, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 0.68) });
  assert.equal(c.holds.engine3.held, true);
  assert.equal(c.holds.engine4.held, false);
  assert.ok(c.holds.engine4.blockers.includes("ZONE_RULES_ENGINE4_RELATIVE_VOLUME_BELOW_MIN"));
  const gated = applyZoneRulesToEngine4Participation(e4("LONG", 0.68), c.holds);
  assert.equal(gated.participationConfirmed, false);
  assert.equal(gated.strategy1ZoneRules.raw.participationConfirmed, true);
});

test("rule 6: relative volume >= 1.0 held 2 cycles in Engine 3's direction confirms", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 1.0) });
  assert.equal(c.holds.engine4.consecutiveCycles, 1);
  c = cycle({ atMin: 12, price: 5027, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 1.1) });
  assert.equal(c.holds.engine4.held, true);
  assert.equal(applyZoneRulesToEngine4Participation(e4("LONG", 1.1), c.holds).participationConfirmed, true);
});

test("rule 6: a NEUTRAL or opposite Engine 4 direction does not match Engine 3", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("NEUTRAL", 1.5) });
  assert.ok(c.holds.engine4.blockers.includes("ZONE_RULES_ENGINE4_DIRECTION_NEUTRAL_OR_MISSING"));
  c = cycle({ atMin: 12, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("SHORT", 1.5) });
  assert.ok(c.holds.engine4.blockers.includes("ZONE_RULES_ENGINE4_DIRECTION_MISMATCH"));
});

test("rule 6 (INDEPENDENT_5M mode): Engine 4's own 5m direction + floor held 2 cycles promotes confirmation", () => {
  const config = { engine4ConfirmationMode: "INDEPENDENT_5M" };
  const waiting = (rv) =>
    e4("NEUTRAL", rv, { participationConfirmed: false, participation5mPriceProgressDirection: "LONG", blockers: ["PARTICIPATION_NOT_CONFIRMED"] });
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: waiting(1.05), config });
  c = cycle({ atMin: 12, price: 5027, prior: c.state, reaction: e3("LONG"), participation: waiting(1.2), config });
  assert.equal(c.holds.engine4.held, true);
  const promoted = applyZoneRulesToEngine4Participation(waiting(1.2), c.holds);
  assert.equal(promoted.participationConfirmed, true);
  assert.equal(promoted.direction, "LONG");
  assert.deepEqual(promoted.blockers, []);
});

// ---------------------------------------------------------------------------
// Rule 7 + §2C: Engine 6

function heldInZone() {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 1.2) });
  c = cycle({ atMin: 12, price: 5027, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 1.2) });
  return c;
}

function engine6({ c, price = 5027, enabled = true, e4Override = null, targetZone = null }) {
  const ze = { ...c.ze, trendContext: { engine29ParentMoveDirection: "UP", esMasterDirectionBias: "LONG" } };
  const reaction = applyZoneRulesToEngine3Handoff(e3("LONG"), c.holds);
  const participation = e4Override || applyZoneRulesToEngine4Participation(e4("LONG", 1.2), c.holds);
  return evaluateEngine6Strategy1Phase4Contract({
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    engine26LocationCandidate: candidate(price, { direction: "LONG", directionState: "ACTIVE_LONG", strategy1ZoneEntry: ze, targetZone }),
    engine3Reaction: reaction,
    engine4Participation: participation,
    direction: "LONG",
    zoneRulesEnabled: enabled,
  });
}

test("rule 7: Engine 6 approves only after both engines held 2 cycles inside the zone", () => {
  const c = heldInZone();
  const result = engine6({ c });
  assert.deepEqual(result.blockers, []);
  assert.equal(result.allowed, true);
  assert.equal(result.strategy1ZoneRules.passed, true);
});

test("rule 7: one-cycle confirmations are not approved", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 1.2) });
  const result = engine6({ c });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.includes("ZONE_RULES_ENGINE3_NOT_HELD_2_CYCLES"));
  assert.ok(result.blockers.includes("ZONE_RULES_ENGINE4_NOT_HELD_2_CYCLES"));
});

test("rule 7 / §2C: price more than 3 pts outside the zone is not approved (no chasing; Nov 30 04:00 shape)", () => {
  const c = heldInZone();
  const out = cycle({ atMin: 15, price: 5057.5, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 0.63) });
  const result = engine6({ c: out, price: 5057.5 });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.includes("ZONE_RULES_PRICE_NOT_IN_ZONE_OR_WITHIN_PROXIMITY"));
});

test("rule 6 at Engine 6: a NEUTRAL Engine 4 direction is a blocker when the switch is on", () => {
  const c = heldInZone();
  const neutral = { ...applyZoneRulesToEngine4Participation(e4("LONG", 1.2), c.holds), direction: "NEUTRAL", intendedDirection: "NEUTRAL" };
  const result = engine6({ c, e4Override: neutral });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.includes("ZONE_RULES_ENGINE4_DIRECTION_NEUTRAL_OR_MISSING"));
});

test("switch OFF: Engine 6 behaves exactly as before (fast lane unchanged)", () => {
  let c = aPlusPlusSetup();
  c = cycle({ atMin: 9, price: 5026, prior: c.state, reaction: e3("LONG"), participation: e4("LONG", 0.63) });
  const result = evaluateEngine6Strategy1Phase4Contract({
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    engine26LocationCandidate: candidate(5057.5, { direction: "LONG", directionState: "ACTIVE_LONG" }),
    engine3Reaction: e3("LONG"),
    engine4Participation: e4("NEUTRAL", 0.63, { participationConfirmed: true, confirmed: true, allowed: true }),
    direction: "LONG",
    zoneRulesEnabled: false,
  });
  assert.equal(result.strategy1ZoneRules, null);
  assert.equal(result.blockers.some((b) => b.startsWith("ZONE_RULES_")), false);
});

test("switch ON with missing zone-rules state fails closed", () => {
  const result = evaluateEngine6Strategy1Phase4Contract({
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    engine26LocationCandidate: candidate(5026, { direction: "LONG", directionState: "ACTIVE_LONG" }),
    engine3Reaction: e3("LONG"),
    engine4Participation: e4("LONG", 1.5),
    direction: "LONG",
    zoneRulesEnabled: true,
  });
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.includes("ZONE_RULES_ZONE_ENTRY_STATE_MISSING"));
  assert.ok(result.blockers.includes("ZONE_RULES_ENGINE3_HOLD_STATE_MISSING"));
});

test("§2C room to target: blocks below 1.5R when computable, warns when not", () => {
  const rr = computeStrategy1RoomToTarget({
    direction: "LONG",
    price: 5027,
    zone: { lo: 5000, hi: 5040, mid: 5020 },
    targetZone: { low: 5080, high: 5100 },
  });
  // stop = 5000 - 0.25% (12.5) = 4987.5; risk 39.5; reward 53 -> 1.34R
  assert.equal(rr.stop, 4987.5);
  assert.equal(rr.computable, true);
  assert.ok(rr.rewardRisk < 1.5);

  const c = heldInZone();
  const blocked = engine6({ c, targetZone: { low: 5080, high: 5100 } });
  assert.ok(blocked.blockers.includes("ZONE_RULES_ROOM_TO_TARGET_BELOW_MIN_R"));
  const ok = engine6({ c, targetZone: { low: 5100, high: 5120 } });
  assert.equal(ok.blockers.includes("ZONE_RULES_ROOM_TO_TARGET_BELOW_MIN_R"), false);
  const unknown = engine6({ c, targetZone: null });
  assert.ok(unknown.warnings.includes("ZONE_RULES_ROOM_TO_TARGET_NOT_COMPUTABLE"));
  assert.equal(unknown.allowed, true);
});

test("§2C trend: OBSERVE mode only warns; ENFORCE blocks counter-trend", () => {
  const c = heldInZone();
  const args = {
    direction: "LONG",
    zoneEntry: c.ze,
    engine3Rules: applyZoneRulesToEngine3Handoff(e3("LONG"), c.holds).strategy1ZoneRules,
    engine4Rules: applyZoneRulesToEngine4Participation(e4("LONG", 1.2), c.holds).strategy1ZoneRules,
    trendContext: { engine29ParentMoveDirection: "DOWN", esMasterDirectionBias: "LONG" },
  };
  const observe = evaluateStrategy1ZoneRulesForEngine6(args);
  assert.equal(observe.passed, true);
  assert.ok(observe.warnings.includes("ZONE_RULES_COUNTER_TREND_OBSERVED_ONLY"));
  const enforce = evaluateStrategy1ZoneRulesForEngine6({ ...args, config: { trendFilterMode: "ENFORCE" } });
  assert.equal(enforce.passed, false);
  assert.ok(enforce.blockers.includes("ZONE_RULES_COUNTER_TREND"));
});

// ---------------------------------------------------------------------------
// State store + snapshot wiring

test("state store round-trips and never throws", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "s1zr-"));
  const filePath = path.join(dir, "state.json");
  assert.equal(loadStrategy1ZoneRulesState({ filePath }).found, false);
  const c = heldInZone();
  assert.equal(saveStrategy1ZoneRulesState({ state: c.state, filePath }).saved, true);
  const loaded = loadStrategy1ZoneRulesState({ filePath });
  assert.equal(loaded.found, true);
  assert.equal(loaded.state.engine3.count, 2);
  fs.writeFileSync(filePath, "{not json");
  assert.equal(loadStrategy1ZoneRulesState({ filePath }).ok, false);
});

test("snapshot builder gates every zone-rules step on the switch and keeps Engine 8 untouched", () => {
  const source = fs.readFileSync(
    fileURLToPath(new URL("../jobs/buildStrategySnapshot.js", import.meta.url)),
    "utf8"
  );
  assert.ok(source.includes("const strategy1ZoneRulesEnabled =\n  isStrategy1ZoneRulesEnabled();"));
  assert.ok(source.includes("if (strategy1ZoneRulesEnabled) {\n  try {\n    strategy1ZoneRulesPriorState"));
  assert.ok(source.includes("  strategy1ZoneRulesEnabled\n    ? resetEngine3HandoffOutsideZone("));
  assert.ok(source.includes("    : engine3Strategy1Handoff;"));
  assert.ok(source.includes("  if (strategy1ZoneRulesEnabled) {\n    try {\n      const strategy1ZoneRuleHolds"));
  // Engine 3 v5 keeps the persisted canonical when the switch is off.
  assert.ok(source.includes(": previousEngine3V5Canonical;"));
  // Zone-entry is evaluated after Engine 26A and before Engine 3 v5;
  // holds after Engine 4, before Engine 6 final permission.
  const a = source.indexOf("const engine26A = buildEngine26A({");
  const z = source.indexOf("strategy1ZoneEntry = evaluateStrategy1ZoneEntry({");
  const v5 = source.indexOf("const engine3V5 =\n  buildEngine3V5Shadow({");
  const h = source.indexOf("const strategy1ZoneRuleHolds = evaluateStrategy1ZoneRuleHolds({");
  const p = source.indexOf("let finalPermissionRaw =");
  assert.ok(a > 0 && a < z && z < v5 && v5 < h && h < p);
});
