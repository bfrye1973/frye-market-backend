// Engine 3 SHADOW (Builder B1) tests. SYNTHETIC fixtures only: made-up prices
// on a made-up zone; no Replay snapshots, no market bars. Not backtest results.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildEngine3Shadow as buildShadowRaw } from "../logic/engine3/v6/buildEngine3Shadow.js";
import {
  trackEngine3ZoneEpisode, positionInZone, zoneGeometry, normalizeCompleted1mBars,
} from "../logic/engine3/v6/trackEngine3ZoneEpisode.js";
import { ENGINE3_SHADOW_CONFIG } from "../logic/engine3/v6/engine3ShadowConfig.js";
import { loadEngine3ShadowState, saveEngine3ShadowState } from "../logic/engine3/v6/engine3ShadowStore.js";
import {
  runEngine3ShadowCycle, engine3ShadowEnabled, resetEngine3ShadowLogLimiter, ENGINE3_SHADOW_LOG_PREFIX,
} from "../logic/engine3/v6/runEngine3ShadowCycle.js";
import { buildEngine3V5Shadow } from "../logic/engine3/v5/buildEngine3V5Shadow.js";
import { attachEngine4AuthorizedReactionParticipation } from "../logic/engine4/buildAuthorizedReactionParticipation.js";
import { evaluateEngine6Strategy1Phase4Contract, resolveEngine3Strategy1Qualification } from "../logic/engine6/strategy1PermissionContract.js";
import { runReplayArchive } from "../jobs/archiveEsReplaySnapshot.js";
import * as zoneLab from "../../../scripts/research/engine3ZoneLab/zoneLab.core.js";

// B2 note: these B1 tests check episode / expiry / identity MECHANICS. They run
// the B2 shadow with the owner LOCATION gates off (midline half gate, owner
// rule 4 short timing, §2C far-edge band), so a call can become eligible in
// the B1 synthetic scenario. Those gates are tested in engine3ShadowB2.test.js.
const MECH = {
  ...ENGINE3_SHADOW_CONFIG,
  entry: { ...ENGINE3_SHADOW_CONFIG.entry, halfGateEnabled: false, shortRuleEnabled: false, farEdgeNoEntryPctOfWidth: 0 },
};
const buildEngine3Shadow = (a) => (a && typeof a === "object" ? buildShadowRaw({ config: MECH, ...a }) : buildShadowRaw(a));
const M = 60000;
const T0 = Date.parse("2026-11-02T15:00:00Z");
const LO = 7000, HI = 7040, MID = 7020; // width 40 -> tolerance 6, midline band +-6
const SID = "intraday_scalp@10m";

const candidate = (over = {}) => ({
  candidateId: "C1", zoneId: "Z1", active: true, symbol: "ES", strategyId: SID,
  entryZone: { zoneId: over.zoneId ?? "Z1", low: LO, high: HI, midline: MID }, ...over,
});
const handoff = (over = {}) => ({
  candidateId: "C1", zoneId: "Z1", authorizeEngine3Evaluation: true, candidateActive: true, ...over,
});

// 1m bars from a list of closes (open = previous close, 0.5 pt wicks).
function bars1mFrom(closes, startMs = T0) {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { time: (startMs + i * M) / 1000, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c };
  });
}
function bars5mFrom(b1) {
  const out = [];
  for (let i = 0; i + 5 <= b1.length; i += 5) {
    const g = b1.slice(i, i + 5);
    out.push({ time: g[0].time, open: g[0].open, high: Math.max(...g.map((b) => b.high)), low: Math.min(...g.map((b) => b.low)), close: g[4].close });
  }
  return out;
}
// Mirror a bar around the midline (LONG <-> SHORT symmetry).
const mirror = (b) => ({ time: b.time, open: 2 * MID - b.open, high: 2 * MID - b.low, low: 2 * MID - b.high, close: 2 * MID - b.close });

// Scenario: history above the zone, dive into the zone to the midline, hold,
// then grind up inside the zone (synthetic). The first touch (bar 95) is on a
// 5m boundary, so no 5m bar straddles the visit start. diveStart=7060 moves
// the first touch to bar 96 (mid-5m) for the pre-visit evidence tests.
function scenarioCloses(diveStart = 7059) {
  const p = [];
  for (let i = 0; i < 90; i++) p.push(7060 + Math.sin(i / 3) * 3);
  for (let i = 0; i < 15; i++) p.push(diveStart - i * 2.6);
  for (let i = 0; i < 10; i++) p.push(7022 + (i % 2));
  for (let i = 0; i < 20; i++) p.push(7023 + i * 0.8);
  return p;
}

// Run the shadow once per minute from minute `from` to `to`, carrying state.
function walk({ b1, b5 = bars5mFrom(b1), from, to, cand = candidate(), ho = handoff(), price = null, state = null }) {
  const outs = [];
  for (let k = from; k <= to; k++) {
    const now = T0 + k * M + 30000; // mid-minute: bar k is forming, bars < k completed
    const r = buildEngine3Shadow({
      engine26LocationCandidate: cand, engine26ReactionHandoff: ho, bars1m: b1, bars5m: b5,
      evaluationTimeMs: now, priorState: state, currentPrice: typeof price === "function" ? price(k) : price,
    });
    state = r.nextState ?? state;
    outs.push({ k, now, ...r.output });
  }
  return { outs, state };
}

function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

// ---------------------------------------------------------------- config

test("one config holds every shadow threshold; tolerance is the owner-locked 15%", () => {
  assert.equal(ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth, 0.15);
  assert.equal(ENGINE3_SHADOW_CONFIG.zone.midlineBandPctOfWidth, 0.15);
  assert.ok(Object.isFrozen(ENGINE3_SHADOW_CONFIG) && Object.isFrozen(ENGINE3_SHADOW_CONFIG.zone));
  // B2: paths A/B/C are on (was a B1 placeholder).
  assert.equal(ENGINE3_SHADOW_CONFIG.paths.recognitionEnabled, true);
});

// ---------------------------------------------------------------- episodes

const ep = (prior, bars, evalMs, over = {}) => trackEngine3ZoneEpisode({
  priorState: prior, candidateId: "C1", zoneId: "Z1", authorized: true,
  zone: { low: LO, high: HI, midline: MID }, bars1m: bars, evaluationTimeMs: evalMs, ...over,
});
const bar = (k, o, h, l, c) => ({ time: (T0 + k * M) / 1000, open: o, high: h, low: l, close: c });

test("approach-side tolerance: a touch within 15% of width above the top starts a visit", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7045.5, 7046)]; // low 5.5 above top (< 6)
  const r = ep(null, bars, T0 + 2 * M);
  assert.equal(r.view.active, true);
  assert.equal(r.view.approachSide, "ABOVE");
  assert.deepEqual(r.view.band, { low: LO, high: HI + 6, approachSide: "ABOVE" });
  assert.equal(r.view.episodeId, `C1|Z1|${new Date(T0 + M).toISOString()}`);
});

test("approach-side tolerance: 7 pts above the top (beyond 15%) is not a touch", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7047, 7048)];
  assert.equal(ep(null, bars, T0 + 2 * M).view.active, false);
});

test("tolerance is approach side only: the far edge stays the real line", () => {
  // From above: enter, then close 1 pt below the bottom -> visit ends at the far edge.
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7030, 7031), bar(2, 7031, 7032, 6998, 6999)];
  const r = ep(null, bars, T0 + 3 * M);
  assert.equal(r.view.active, false);
  assert.equal(r.view.lastExit.exitReason, "CLOSED_BEYOND_FAR_EDGE");
  assert.equal(r.view.lastExit.exitSide, "BELOW");
});

test("sweep: a wick beyond the far edge that closes back inside keeps the visit", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7030, 7031), bar(2, 7031, 7032, 6996, 7004)];
  const r = ep(null, bars, T0 + 3 * M);
  assert.equal(r.view.active, true);
  assert.equal(r.view.sweepBeyondFarEdge, true);
});

test("mirror: approach from below gets the tolerance under the bottom", () => {
  const bars = [bar(0, 6980, 6985, 6979, 6984), bar(1, 6984, 6994.5, 6983, 6994)];
  const r = ep(null, bars, T0 + 2 * M);
  assert.equal(r.view.active, true);
  assert.equal(r.view.approachSide, "BELOW");
  assert.deepEqual(r.view.band, { low: LO - 6, high: HI, approachSide: "BELOW" });
});

test("departure ends the visit; re-entry is a new visit with a new identity", () => {
  const bars = [
    bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7030, 7031),
    bar(2, 7031, 7050, 7030, 7049), // closes 9 above the top: beyond the 6-pt band
    bar(3, 7049, 7050, 7038, 7039), // back in
  ];
  const first = ep(null, bars.slice(0, 3), T0 + 3 * M);
  assert.equal(first.view.active, false);
  assert.equal(first.view.lastExit.exitReason, "CLOSED_OUTSIDE_BAND");
  const second = ep(first.state, bars, T0 + 4 * M);
  assert.equal(second.view.active, true);
  assert.equal(second.view.visitNumber, 2);
  assert.notEqual(second.view.episodeId, first.view.lastExit.episodeId);
});

test("same unchanged candle is never counted twice", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7030, 7031)];
  const a = ep(null, bars, T0 + 2 * M);
  const b = ep(a.state, bars, T0 + 2 * M + 40000); // later evaluation, no new completed bar
  assert.equal(b.view.newCompleted1mBarsProcessed, 0);
  assert.equal(b.view.barsInEpisode, a.view.barsInEpisode);
  assert.deepEqual(b.state, a.state);
});

test("no lookahead: forming and future bars never change the episode", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7050, 7051)];
  const future = [...bars, bar(2, 7051, 7052, 7020, 7021), bar(3, 7021, 7022, 7010, 7011)];
  const evalMs = T0 + 2 * M + 30000; // bar 2 forming, bar 3 in the future
  const a = ep(null, bars, evalMs), b = ep(null, future, evalMs);
  assert.equal(b.view.active, false);
  assert.deepEqual(b.state, a.state);
  assert.equal(normalizeCompleted1mBars(future, evalMs).length, 2);
});

test("identity reset: a new candidate or zone ends the visit and starts clean", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7030, 7031)];
  const a = ep(null, bars, T0 + 2 * M);
  const b = ep(a.state, bars, T0 + 2 * M + 1000, { zoneId: "Z2" });
  assert.ok(b.view.reasonCodes.includes("EPISODE_ENDED_IDENTITY_CHANGED"));
  assert.equal(b.view.lastExit.exitReason, "IDENTITY_CHANGED");
  assert.equal(b.state.zoneId, "Z2");
});

test("losing Engine 26 authorization ends the visit", () => {
  const bars = [bar(0, 7060, 7061, 7055, 7056), bar(1, 7056, 7057, 7030, 7031)];
  const a = ep(null, bars, T0 + 2 * M);
  const b = ep(a.state, bars, T0 + 2 * M + 1000, { authorized: false });
  assert.equal(b.view.active, false);
  assert.equal(b.view.lastExit.exitReason, "ENGINE26_AUTHORIZATION_LOST");
});

test("position labels match Zone Lab A1 exactly", () => {
  const g = zoneGeometry({ low: LO, high: HI, midline: MID });
  for (let p = 6990; p <= 7050; p += 0.25) {
    assert.equal(positionInZone(p, g).position, zoneLab.positionInZone(p, LO, HI, MID).pos, `price ${p}`);
  }
});

// ---------------------------------------------------------------- full shadow

test("shadow establishes a direction only inside the visit, from completed bars", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const { outs } = walk({ b1, from: 88, to: 125 });
  const first = outs.find((o) => o.directionView.direction !== "NEUTRAL");
  assert.ok(first, "a direction is established in the synthetic visit");
  assert.equal(first.directionView.establishedNow, true);
  assert.equal(first.episode.active, true);
  assert.equal(first.entryEligible, true);
  assert.equal(first.zoneLab.e3, first.directionView.direction);
  for (const o of outs.filter((x) => !x.episode?.active)) assert.equal(o.directionView.direction, "NEUTRAL");
  for (const o of outs) {
    assert.equal(o.noPermissionCreated, true);
    assert.equal(o.authoritativeDownstream, false);
    // B2: the path tag is published with a direction (was a B1 placeholder).
    assert.equal(o.pathTagStatus, "B2_PATHS_A_B_C");
    if (o.directionView.direction === "NEUTRAL") assert.equal(o.pathTag, null);
    else assert.ok(["A", "B", "C"].includes(o.pathTag));
  }
});

test("entryEligible expires the moment price leaves the band; direction stays diagnostic", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const established = walk({ b1, from: 88, to: 110 });
  const held = established.outs.at(-1);
  assert.equal(held.entryEligible, true);
  const dirHeld = held.directionView.direction;
  // Same minute later, as-of price 10 pts above the top (beyond the 6-pt band), no new completed bar.
  const r = buildEngine3Shadow({
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: bars5mFrom(b1),
    evaluationTimeMs: held.now + 10000, priorState: established.state, currentPrice: HI + 10,
  }).output;
  assert.equal(r.entryEligible, false);
  // Lead decision (PR #466): leaving the band ends the visit at once.
  assert.equal(r.episode.active, false);
  assert.equal(r.episode.lastExit.exitReason, "PRICE_OUTSIDE_BAND_AS_OF");
  assert.equal(r.episode.lastExit.exitSide, "ABOVE");
  assert.ok(r.entryEligibleReasons.includes("PRICE_LEFT_ZONE_EPISODE_ENDED"));
  // B2 / owner directive Dec 1 rule 1: outside the zone the published
  // direction is NEUTRAL (WAIT / OUT_OF_ZONE); the last visit's call stays
  // only as the diagnostic lastVisitDirection.
  assert.equal(r.directionView.direction, "NEUTRAL");
  assert.equal(r.directionView.lastVisitDirection, dirHeld);
  assert.equal(r.directionView.status, "WAIT_OUT_OF_ZONE_LAST_VISIT_DIAGNOSTIC");
  assert.equal(r.shadowState, "OUT_OF_ZONE");
  assert.equal(r.directionView.diagnosticOnly, true);
  assert.equal(r.zoneLab.e3, "NEUTRAL");
});

test("regression (Sentinel #1): SHORT -> brief move outside -> return is a NEW visit at NEUTRAL, never same-visit re-eligibility", () => {
  const b1 = bars1mFrom(scenarioCloses());
  // As-of price: the forming bar's close, except one evaluation at 7060 (outside the 6-pt band).
  const { outs } = walk({ b1, from: 88, to: 125, price: (k) => (k === 106 ? 7060 : null) });
  const at = (k) => outs.find((o) => o.k === k);
  assert.equal(at(105).entryEligible, true);
  assert.equal(at(105).zoneLab.e3, "SHORT");
  const firstEpisode = at(105).episode.episodeId;
  assert.equal(at(106).entryEligible, false);
  assert.equal(at(106).episode.active, false);
  assert.equal(at(106).episode.lastExit.exitReason, "PRICE_OUTSIDE_BAND_AS_OF");
  // Price back inside, no completed close outside: still NOT eligible (old visit is over).
  assert.equal(at(107).entryEligible, false);
  assert.equal(at(107).zoneLab.e3, "NEUTRAL");
  assert.equal(at(107).episode.active, false);
  // The first completed bar after the exit opens visit 2, which starts NEUTRAL.
  const back = at(108);
  assert.equal(back.episode.active, true);
  assert.equal(back.episode.visitNumber, 2);
  assert.notEqual(back.episode.episodeId, firstEpisode);
  assert.ok(Date.parse(back.episode.startedAt) >= at(106).now, "new visit starts at/after the exit instant");
  assert.equal(back.directionView.direction, "NEUTRAL");
  assert.equal(back.entryEligible, false);
  assert.ok(back.reasonCodes.includes("NEW_VISIT_REDUCER_RESET"));
  for (const o of outs.filter((x) => x.k >= 106)) {
    assert.notEqual(o.episode?.active && o.episode.episodeId === firstEpisode, true, `k=${o.k} old visit reused`);
    if (o.entryEligible) assert.ok(Date.parse(o.directionView.establishedAt) > Date.parse(back.episode.startedAt), `k=${o.k} eligible only on fresh evidence`);
  }
});

function sweepCase(mirrored) {
  // Approach from above, SHORT eligible; bar 108 wicks 3 pts under the bottom
  // (6997) and closes back inside (7022). A cycle lands mid-wick (as-of 6998).
  let b1 = bars1mFrom(scenarioCloses());
  b1 = b1.map((b, i) => (i === 108 ? { ...b, low: 6997 } : b));
  let price = (k) => (k === 108 ? 6998 : null);
  if (mirrored) { b1 = b1.map(mirror); price = (k) => (k === 108 ? 2 * MID - 6998 : null); }
  return walk({ b1, from: 88, to: 125, price }).outs;
}
for (const mirrored of [false, true]) {
  const side = mirrored ? "LONG (mirror, approach from below)" : "SHORT (approach from above)";
  test(`regression (Sentinel N1): far-edge wick is a sweep, the visit holds — ${side}`, () => {
    const outs = sweepCase(mirrored);
    const at = (k) => outs.find((o) => o.k === k);
    const approach = mirrored ? "BELOW" : "ABOVE";
    const band = mirrored ? { low: LO - 6, high: HI, approachSide: "BELOW" } : { low: LO, high: HI + 6, approachSide: "ABOVE" };
    assert.equal(at(107).entryEligible, true);
    assert.equal(at(107).zoneLab.e3, mirrored ? "LONG" : "SHORT");
    const id = at(107).episode.episodeId;
    // Mid-wick: not eligible at once, but same visit, same approach side and band.
    const wick = at(108);
    assert.equal(wick.entryEligible, false);
    assert.equal(wick.zoneLab.e3, "NEUTRAL");
    assert.ok(wick.entryEligibleReasons.includes("PRICE_BEYOND_FAR_EDGE_NOW"));
    assert.equal(wick.episode.active, true);
    assert.equal(wick.episode.episodeId, id);
    assert.equal(wick.episode.farEdgeBreachNow, true);
    assert.equal(wick.episode.approachSide, approach);
    assert.deepEqual(wick.episode.band, band);
    assert.ok(wick.reasonCodes.includes("FAR_EDGE_BREACH_AS_OF_VISIT_KEPT"));
    // Bar 108 completed back inside: sweep recorded, still the same visit.
    const after = at(109);
    assert.equal(after.episode.active, true);
    assert.equal(after.episode.episodeId, id);
    assert.equal(after.episode.visitNumber, 1);
    assert.equal(after.episode.sweepBeyondFarEdge, true);
    assert.equal(after.episode.approachSide, approach);
    assert.deepEqual(after.episode.band, band);
    // The old call does not come back by itself after the breach.
    for (const o of outs.filter((x) => x.k >= 108)) {
      assert.equal(o.episode.episodeId, id, `k=${o.k} visit must hold`);
      assert.equal(o.episode.approachSide, approach);
      if (o.entryEligible) assert.ok(Date.parse(o.directionView.establishedAt) > Date.parse(o.episode.lastFarEdgeBreachAt), `k=${o.k}`);
      else if (o.directionView.direction !== "NEUTRAL" && o.k > 108) assert.ok(o.entryEligibleReasons.includes("DIRECTION_NOT_REESTABLISHED_AFTER_FAR_EDGE_BREACH"));
    }
  });
}

test("N1 contrast: approach-side exit still ends the visit at once; a completed close beyond the far edge ends it", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const approachExit = walk({ b1, from: 88, to: 109, price: (k) => (k === 108 ? HI + 7 : null) }).outs;
  const x = approachExit.find((o) => o.k === 108);
  assert.equal(x.episode.active, false);
  assert.equal(x.episode.lastExit.exitReason, "PRICE_OUTSIDE_BAND_AS_OF");
  // Completed close beyond the far edge (bar 108 closes at 6996): visit over.
  const closes = scenarioCloses();
  closes[108] = 6996;
  const far = walk({ b1: bars1mFrom(closes), from: 88, to: 110 }).outs.find((o) => o.k === 109);
  assert.equal(far.episode.active, false);
  assert.equal(far.episode.lastExit.exitReason, "CLOSED_BEYOND_FAR_EDGE");
});

test("direction resets to NEUTRAL on zone/candidate change or when there is no candidate (Sentinel #2)", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const established = walk({ b1, from: 88, to: 110 });
  const held = established.outs.at(-1);
  assert.equal(held.directionView.direction, "SHORT");
  const run = (over) => buildEngine3Shadow({
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: bars5mFrom(b1),
    evaluationTimeMs: held.now + 10000, priorState: established.state, ...over,
  }).output;
  // Same identity, price left: SHORT kept as a diagnostic only (B2: in
  // lastVisitDirection; the published direction is NEUTRAL, owner rule 1).
  const left = run({ currentPrice: HI + 10 });
  assert.equal(left.directionView.direction, "NEUTRAL");
  assert.equal(left.directionView.lastVisitDirection, "SHORT");
  // Different candidate + zone 200 pts away.
  const far = { candidateId: "C2", zoneId: "Z9" };
  const other = run({
    engine26LocationCandidate: candidate({ ...far, entryZone: { zoneId: "Z9", low: LO + 200, high: HI + 200, midline: MID + 200 } }),
    engine26ReactionHandoff: handoff(far),
  });
  assert.equal(other.directionView.direction, "NEUTRAL");
  assert.equal(other.zoneLab.direction, "NEUTRAL");
  assert.equal(other.zoneLab.e3, "NEUTRAL");
  assert.ok(other.reasonCodes.includes("DIRECTION_RESET_IDENTITY_CHANGED"));
  // No candidate at all.
  const none = run({ engine26LocationCandidate: null, engine26ReactionHandoff: null });
  assert.equal(none.directionView.direction, "NEUTRAL");
  assert.equal(none.zoneLab.direction, "NEUTRAL");
  // Same zone id but edited edges is a new identity too.
  const edited = run({ engine26LocationCandidate: candidate({ entryZone: { zoneId: "Z1", low: LO + 1, high: HI, midline: MID } }), currentPrice: HI + 10 });
  assert.equal(edited.directionView.direction, "NEUTRAL");
  assert.equal(edited.directionView.lastVisitDirection, "NEUTRAL");
  assert.equal(other.directionView.lastVisitDirection, "NEUTRAL");
});

test("pre-visit evidence (Sentinel #4): a 5m bar that starts before the visit is excluded from in-visit evidence", () => {
  const closes = scenarioCloses(7060); // first touch at bar 96, inside the 16:35-16:40 5m bar
  const b1 = bars1mFrom(closes);
  const { outs } = walk({ b1, from: 88, to: 110 });
  const first = outs.find((o) => o.episode?.active);
  assert.equal(first.episode.startedAt, new Date(T0 + 96 * M).toISOString());
  assert.equal(first.directionView.preVisitBarsExcluded.bars5m, 1);
  assert.ok(first.reasonCodes.includes("PRE_VISIT_STRADDLING_BARS_EXCLUDED"));
  // No leak: changing pre-visit price action inside that straddling 5m bar
  // (bar 95, before the touch; still no touch) changes nothing in the shadow.
  const altered = b1.map((b, i) => (i === 95 ? { ...b, high: b.high + 8 } : b));
  const alt = walk({ b1: altered, from: 88, to: 110 }).outs;
  // B2: the frozen pre-visit 1m ATR (a SCALE for path B / chop, never
  // evidence) legitimately uses pre-visit bars, so the chop diagnostic's
  // point thresholds are left out of the comparison.
  const strip = (o) => ({ e: o.episode, d: { ...o.directionView, chop: null }, el: o.entryEligible, z: o.zoneLab, p: o.pathTag, l: o.evidence?.ledger ?? null });
  assert.deepEqual(alt.map(strip), outs.map(strip));
  // Sanity: the altered 5m bar really differs, so the test is not vacuous.
  assert.notDeepEqual(bars5mFrom(altered)[19], bars5mFrom(b1)[19]);
});

test("after a completed close outside the band: visit ends, held direction is diagnostic only, re-entry starts NEUTRAL", () => {
  const closes = scenarioCloses().slice(0, 112);
  closes.push(7049, 7055, 7056, 7056); // leave above the band (close > 7046)
  closes.push(7044, 7038, 7036, 7035); // come back into the zone
  const b1 = bars1mFrom(closes);
  const { outs } = walk({ b1, from: 88, to: closes.length - 1 });
  const before = outs.find((o) => o.k === 111);
  assert.equal(before.entryEligible, true);
  const leaving = outs.find((o) => o.k === 112); // bar 112 forming at 7049: outside the band now -> visit over
  assert.equal(leaving.episode.active, false);
  assert.equal(leaving.entryEligible, false);
  assert.equal(leaving.episode.lastExit.exitReason, "PRICE_OUTSIDE_BAND_AS_OF");
  assert.ok(leaving.entryEligibleReasons.includes("PRICE_LEFT_ZONE_EPISODE_ENDED"));
  const outside = outs.find((o) => o.k === 113); // bar 112 completed outside: still no visit
  assert.equal(outside.episode.active, false);
  assert.equal(outside.entryEligible, false);
  assert.ok(outside.entryEligibleReasons.includes("PRICE_LEFT_ZONE_EPISODE_ENDED"));
  assert.equal(outside.directionView.direction, "NEUTRAL"); // B2 owner rule 1
  assert.equal(outside.directionView.lastVisitDirection, before.directionView.direction);
  assert.equal(outside.directionView.status, "WAIT_OUT_OF_ZONE_LAST_VISIT_DIAGNOSTIC");
  const back = outs.find((o) => o.episode?.active && o.episode.visitNumber === 2);
  assert.ok(back, "re-entry opens visit 2");
  assert.equal(back.directionView.direction, "NEUTRAL");
  assert.equal(back.entryEligible, false);
  assert.ok(back.reasonCodes.includes("NEW_VISIT_REDUCER_RESET"));
});

test("LONG/SHORT symmetry: the mirrored scenario gives the mirrored direction", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const m1 = b1.map(mirror);
  const a = walk({ b1, from: 88, to: 115 }).outs;
  const b = walk({ b1: m1, from: 88, to: 115 }).outs;
  const flip = { LONG: "SHORT", SHORT: "LONG", NEUTRAL: "NEUTRAL" };
  for (let i = 0; i < a.length; i++) {
    assert.equal(b[i].directionView.direction, flip[a[i].directionView.direction], `minute ${a[i].k}`);
    assert.equal(b[i].entryEligible, a[i].entryEligible, `minute ${a[i].k}`);
  }
  assert.ok(a.some((o) => o.directionView.direction !== "NEUTRAL"));
});

test("re-evaluating the same unchanged candles never re-establishes or changes the call", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const { outs, state } = walk({ b1, from: 88, to: 106 });
  const last = outs.at(-1);
  const again = buildEngine3Shadow({
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: bars5mFrom(b1),
    evaluationTimeMs: last.now + 15000, priorState: state,
  }).output;
  assert.equal(again.episode.newCompleted1mBarsProcessed, 0);
  assert.equal(again.directionView.direction, last.directionView.direction);
  assert.equal(again.directionView.establishedNow, false);
  assert.equal(again.episode.barsInEpisode, last.episode.barsInEpisode);
});

test("a duplicate or older evaluation is ignored and cannot rewind state", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const { outs, state } = walk({ b1, from: 88, to: 106 });
  const r = buildEngine3Shadow({
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: bars5mFrom(b1),
    evaluationTimeMs: outs.at(-3).now, priorState: state,
  });
  assert.deepEqual(r.nextState, state);
  assert.ok(r.output.reasonCodes.includes("DUPLICATE_OR_REWOUND_EVALUATION_IGNORED"));
});

test("no lookahead in the full shadow: appending future bars changes nothing", () => {
  const closes = scenarioCloses();
  const b1 = bars1mFrom(closes);
  const cut = 108;
  const past = b1.slice(0, cut + 1); // bar `cut` is forming at the evaluation instant
  const a = walk({ b1: past, b5: bars5mFrom(past), from: 88, to: cut }).outs.at(-1);
  const b = walk({ b1, from: 88, to: cut }).outs.at(-1);
  assert.deepEqual(b.directionView, a.directionView);
  assert.equal(b.entryEligible, a.entryEligible);
  assert.deepEqual(b.episode, a.episode);
});

test("Engine 26 not authorized: no visit, no direction, never eligible", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const { outs } = walk({ b1, from: 88, to: 115, ho: handoff({ authorizeEngine3Evaluation: false }) });
  for (const o of outs) {
    assert.equal(o.entryEligible, false);
    assert.equal(o.directionView.direction, "NEUTRAL");
    assert.equal(o.engine26Authorized, false);
  }
});

test("inputs are never mutated (deep-frozen inputs, shadow still runs)", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const args = deepFreeze({
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(),
    bars1m: b1, bars5m: bars5mFrom(b1), evaluationTimeMs: T0 + 106 * M + 30000,
  });
  const before = JSON.stringify(args);
  const r = buildEngine3Shadow(args);
  assert.equal(r.output.ok, true, r.output.error ?? "");
  assert.equal(JSON.stringify(args), before);
});

test("fail-safe: any internal error is caught, logged in the output, and never thrown", () => {
  const poisoned = [{ get time() { throw new Error("boom"); } }];
  const r = buildEngine3Shadow({
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(),
    bars1m: poisoned, bars5m: [], evaluationTimeMs: T0,
  });
  assert.equal(r.output.ok, false);
  assert.equal(r.output.status, "SHADOW_ERROR_CAUGHT");
  assert.match(r.output.error, /boom/);
  assert.equal(r.output.entryEligible, false);
  assert.equal(r.nextState, null);
  assert.doesNotThrow(() => buildEngine3Shadow(null));
  assert.doesNotThrow(() => buildEngine3Shadow({ evaluationTimeMs: "x" }));
});

test("published shadow is compact (no bar arrays) and JSON-safe", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const { outs, state } = walk({ b1, from: 88, to: 125 });
  const text = JSON.stringify(outs.at(-1));
  assert.ok(text.length < 8000, `size ${text.length}`);
  assert.ok(!/completed1mEligible|completed5mEligible/.test(text));
  assert.ok(JSON.stringify(state).length < 30000);
});

// ---------------------------------------------------------------- Zone Lab

test("Zone Lab can score shadow calls with its existing freshCalls", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const { outs } = walk({ b1, from: 88, to: 125 });
  const rows = outs.map((o) => ({ snap: o.evaluatedAt, e3: o.zoneLab.e3, s3elig: o.zoneLab.entryEligible }));
  const calls = zoneLab.freshCalls(zoneLab.normalizeRows(rows));
  assert.equal(calls.length, 1);
  assert.ok(["LONG", "SHORT"].includes(calls[0].e3));
});

// ---------------------------------------------------------------- non-impact

test("v5 output is byte-for-byte unchanged when the shadow runs on the same inputs", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const inputs = {
    engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(),
    bars1m: b1, bars5m: bars5mFrom(b1), bars10m: [], evaluationTimeMs: T0 + 110 * M + 30000,
    previousCanonical: { direction: "NEUTRAL", candidateId: null }, shadowMode: false,
  };
  const v5Before = JSON.stringify(buildEngine3V5Shadow(inputs));
  buildEngine3Shadow({ ...inputs });
  const v5After = JSON.stringify(buildEngine3V5Shadow(inputs));
  assert.equal(v5After, v5Before);
});

const SHOUTY_SHADOW = {
  schema: "engine3.shadow.v1", direction: "SHORT", entryEligible: true,
  engine3Strategy1QualifiedForEngine6: true, reactionConfirmed: true, allowed: true,
  directionView: { direction: "SHORT" }, zoneLab: { e3: "SHORT" },
};

test("Engine 4 participation ignores engine3Shadow", () => {
  const base = () => ({
    context: {
      reaction: {
        paperScalpReaction: { direction: "LONG", candidateId: "C1", zoneId: "Z1", reactionConfirmed: false,
          evaluationAuthorized: true, engine3Strategy1QualifiedForEngine6: false },
      },
      volume: {},
    },
  });
  const plain = base();
  const withShadow = base();
  withShadow.context.reaction.engine3Shadow = structuredClone(SHOUTY_SHADOW);
  attachEngine4AuthorizedReactionParticipation({ patchedConfluence: plain, engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff() });
  attachEngine4AuthorizedReactionParticipation({ patchedConfluence: withShadow, engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff() });
  assert.deepEqual(withShadow.context.volume, plain.context.volume);
});

test("Engine 6 permission contract ignores engine3Shadow", () => {
  const args = (confluence) => ({
    symbol: "ES", strategyId: SID, engine26LocationCandidate: candidate(),
    engine3Reaction: { candidateId: "C1", zoneId: "Z1", direction: "NEUTRAL", engine3Strategy1QualifiedForEngine6: false },
    engine4Participation: { direction: "NEUTRAL" }, confluence,
  });
  const plain = { context: { reaction: {} } };
  const shadow = { context: { reaction: { engine3Shadow: structuredClone(SHOUTY_SHADOW) } } };
  assert.deepEqual(evaluateEngine6Strategy1Phase4Contract(args(shadow)), evaluateEngine6Strategy1Phase4Contract(args(plain)));
  assert.deepEqual(
    resolveEngine3Strategy1Qualification({ reaction: { engine3Shadow: SHOUTY_SHADOW } }),
    resolveEngine3Strategy1Qualification({ reaction: {} }),
  );
});

test("no production code reads engine3Shadow (only the one publish line writes it)", () => {
  const root = path.resolve(new URL("..", import.meta.url).pathname);
  const allowedDir = path.join(root, "logic", "engine3", "v6");
  const hits = [];
  const walkDir = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "tests", "data", ".git"].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkDir(p);
      else if (/\.(c|m)?js$/.test(e.name) && !p.startsWith(allowedDir)) {
        const lines = fs.readFileSync(p, "utf8").split("\n");
        lines.forEach((line, i) => { if (/engine3Shadow\b/.test(line)) hits.push(`${path.relative(root, p)}:${i + 1}:${line.trim()}`); });
      }
    }
  };
  walkDir(root);
  const nonWiring = hits.filter((h) => !h.startsWith("jobs/buildStrategySnapshot.js:"));
  assert.deepEqual(nonWiring, []);
  const reads = hits.filter((h) => /engine3Shadow\b/.test(h) && !/engine3Shadow(Run|Prior)\b|reaction\.engine3Shadow = engine3ShadowRun\.output|\/\//.test(h.split(":").slice(2).join(":")));
  assert.deepEqual(reads, [], "the only engine3Shadow reference is the publish assignment");
  // Existing generic shadow readers (Trader View, Trade Investigator) match /^engine3V6/ only.
  assert.equal(/^engine3V6/i.test("engine3Shadow"), false);
});

test("snapshot wiring: after Engine 4, inside try/catch, kill switch, no permission words", () => {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const start = src.indexOf("Engine 3 SHADOW (Builder B1");
  const end = src.indexOf("[E3 SHADOW ERROR]");
  assert.ok(start > 0 && end > start);
  assert.ok(src.indexOf("attachEngine4AuthorizedReactionParticipation({\n    patchedConfluence,") < start);
  assert.ok(src.indexOf("[E4 V2 SHADOW ERROR]") < start);
  const block = src.slice(start, end);
  assert.ok(block.includes("try {") && block.includes("catch (err)"));
  assert.ok(block.includes("engine3ShadowEnabled(process.env)"));
  assert.ok(block.includes("runEngine3ShadowCycle("));
  assert.ok(!/permission\b|engine6|allowed\s*=|paperScalpReaction\s*=/.test(block.replace(/for permission/g, "")));
});

// ---------------------------------------------------------------- Replay + store

test("Replay archives engine3Shadow unchanged next to the compacted v5", () => {
  const b1 = bars1mFrom(scenarioCloses());
  const shadow = walk({ b1, from: 88, to: 110 }).outs.at(-1);
  delete shadow.k; delete shadow.now;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e3shadow-replay-"));
  try {
    const src = {
      ok: true, schema: "strategy.snapshot.test.v1", generatedAtUtc: "2026-08-28T17:30:00.000Z",
      snapshotTime: "2026-08-28T17:30:00.000Z", symbol: "ES",
      strategies: { [SID]: { strategyId: SID,
        confluence: { context: { reaction: { engine3V5: { canonical: { canonical: { direction: "NEUTRAL" } } }, engine3Shadow: shadow } } },
        engine26LocationCandidate: { candidateId: "C1", zoneId: "Z1" } } },
    };
    const sourceFile = path.join(root, "strategy-snapshot-es.json");
    fs.writeFileSync(sourceFile, JSON.stringify(src));
    const result = runReplayArchive({
      now: new Date("2026-08-28T17:30:00.000Z"), sourceFile,
      replayRoot: path.join(root, "replay", "es"),
      markerIndexFile: path.join(root, "replay", "es", "markers", "engine26-replay-markers.jsonl"),
    });
    assert.equal(result.replayWritten, true);
    const replay = JSON.parse(fs.readFileSync(result.file, "utf8"));
    assert.deepEqual(replay.strategies[SID].confluence.context.reaction.engine3Shadow, shadow);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("shadow store round-trips its own state and rejects anything else", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e3s-")), "state.json");
  const b1 = bars1mFrom(scenarioCloses());
  const { state } = walk({ b1, from: 88, to: 100 });
  assert.equal(saveEngine3ShadowState({ state, filePath: file }).saved, true);
  const back = loadEngine3ShadowState({ filePath: file });
  assert.equal(back.found, true);
  assert.deepEqual(back.state, JSON.parse(JSON.stringify(state)));
  assert.equal(saveEngine3ShadowState({ state: { bogus: true }, filePath: file }).saved, false);
  assert.equal(loadEngine3ShadowState({ filePath: file + ".missing" }).found, false);
});

// ---------------------------------------------------------------- health, logging, kill switch, cold start

const cycleArgs = () => {
  const b1 = bars1mFrom(scenarioCloses());
  return { engine26LocationCandidate: candidate(), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: bars5mFrom(b1), evaluationTimeMs: T0 + 100 * M + 30000 };
};

test("health (Sentinel #3): a healthy cycle publishes ok health and logs nothing", () => {
  resetEngine3ShadowLogLimiter();
  const lines = [];
  let saved = null;
  const r = runEngine3ShadowCycle({
    args: cycleArgs(), load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }),
    save: ({ state }) => { saved = state; return { saved: true, reasonCode: "STATE_SAVED" }; },
    logger: (l) => lines.push(l), nowMs: 1000,
  });
  assert.deepEqual(lines, []);
  assert.equal(r.output.health.ok, true);
  assert.equal(r.output.health.lastError, null);
  assert.equal(r.output.health.stateLoaded, false);
  assert.equal(r.output.health.stateSaved, true);
  assert.ok(saved);
  assert.equal(r.output.ok, true);
});

test("health: a save failure is logged with the [E3 SHADOW ERROR] prefix, rate-limited to once a minute, and published", () => {
  resetEngine3ShadowLogLimiter();
  const lines = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3s-bad-"));
  const blocker = path.join(dir, "not-a-dir");
  fs.writeFileSync(blocker, "x");
  const bad = path.join(blocker, "state.json"); // parent is a file: mkdir/write fail
  const go = (nowMs, evalOffset) => runEngine3ShadowCycle({
    args: { ...cycleArgs(), evaluationTimeMs: T0 + 100 * M + evalOffset },
    load: () => loadEngine3ShadowState({ filePath: bad }),
    save: ({ state }) => saveEngine3ShadowState({ state, filePath: bad }),
    logger: (l) => lines.push(l), nowMs,
  });
  const a = go(0, 1000);
  assert.equal(a.output.health.ok, false);
  assert.equal(a.output.health.stateSaved, false);
  assert.equal(a.output.health.stateSaveReason, "STATE_SAVE_FAILED");
  assert.match(a.output.health.lastError, /STATE_SAVE_FAILED/);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].startsWith(ENGINE3_SHADOW_LOG_PREFIX));
  go(30000, 2000); // within a minute: not logged again
  assert.equal(lines.length, 1);
  go(61000, 3000); // a minute later: logged again
  assert.equal(lines.length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("health: shadow error, load throw and logger throw never throw; error is logged and published", () => {
  resetEngine3ShadowLogLimiter();
  const lines = [];
  let saveCalls = 0;
  const poisoned = [{ get time() { throw new Error("boom"); } }];
  const r = runEngine3ShadowCycle({
    args: { ...cycleArgs(), bars1m: poisoned },
    load: () => { throw new Error("disk gone"); },
    save: () => { saveCalls += 1; return { saved: true, reasonCode: "STATE_SAVED" }; },
    logger: (l) => lines.push(l), nowMs: 5,
  });
  assert.equal(r.output.ok, false);
  assert.equal(r.output.entryEligible, false);
  assert.equal(r.output.health.ok, false);
  assert.match(r.output.health.lastError, /disk gone/);
  assert.match(r.output.health.lastError, /boom/);
  assert.equal(saveCalls, 0, "a failed build never overwrites stored state");
  assert.equal(lines.length, 1);
  resetEngine3ShadowLogLimiter();
  assert.doesNotThrow(() => runEngine3ShadowCycle({
    args: { ...cycleArgs(), bars1m: poisoned }, load: () => ({ found: false, reasonCode: "NO_STATE" }),
    logger: () => { throw new Error("stderr closed"); },
  }));
  assert.doesNotThrow(() => runEngine3ShadowCycle({ args: null, load: () => null, save: () => null, logger: () => {} }));
});

test("health: a corrupt state file is reported (stateLoaded=false, reason STATE_READ_FAILED)", () => {
  resetEngine3ShadowLogLimiter();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e3s-corrupt-")), "state.json");
  fs.writeFileSync(file, "{not json");
  const lines = [];
  const r = runEngine3ShadowCycle({
    args: cycleArgs(), load: () => loadEngine3ShadowState({ filePath: file }),
    save: ({ state }) => saveEngine3ShadowState({ state, filePath: file }), logger: (l) => lines.push(l), nowMs: 9,
  });
  assert.equal(r.output.health.stateLoaded, false);
  assert.equal(r.output.health.stateLoadReason, "STATE_READ_FAILED");
  assert.equal(r.output.health.stateSaved, true);
  assert.equal(r.output.health.ok, false);
  assert.equal(lines.length, 1);
});

test("kill switch accepts no/false/off/0 in any case; anything else keeps the shadow on", () => {
  for (const v of ["NO", "no", "No", " false ", "FALSE", "off", "Off", "0"]) assert.equal(engine3ShadowEnabled({ ENGINE3_SHADOW_ENABLED: v }), false, v);
  for (const v of [undefined, "", "YES", "yes", "1", "true", "on"]) assert.equal(engine3ShadowEnabled({ ENGINE3_SHADOW_ENABLED: v }), true, String(v));
  assert.equal(engine3ShadowEnabled({}), true);
});

test("store: a failed write leaves no temp file behind", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3s-tmp-"));
  const target = path.join(dir, "state.json");
  fs.mkdirSync(target); // a directory where the file should be: rename fails
  const b1 = bars1mFrom(scenarioCloses());
  const { state } = walk({ b1, from: 88, to: 100 });
  assert.equal(saveEngine3ShadowState({ state, filePath: target }).saved, false);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("cold start: the first visit also gets the approach-side tolerance (Sentinel #7)", () => {
  // 40 completed bars above the zone, then a touch 5 pts above the top
  // (inside the 6-pt tolerance only). Lookback is 30 bars, so the bar before
  // the window seeds the approach side.
  const bars = [];
  for (let k = 0; k < 40; k++) bars.push(bar(k, 7060, 7061, 7055, 7056));
  bars.push(bar(40, 7056, 7056, 7045, 7046));
  const r = ep(null, bars, T0 + 41 * M);
  assert.equal(r.view.active, true);
  assert.equal(r.view.approachSide, "ABOVE");
  assert.deepEqual(r.view.band, { low: LO, high: HI + 6, approachSide: "ABOVE" });
  // First bar of the window itself touching: its open gives the side.
  const solo = ep(null, [bar(0, 7056, 7056, 7045, 7046)], T0 + M);
  assert.equal(solo.view.approachSide, "ABOVE");
});
