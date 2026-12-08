// Owner-locked near-zone buffer (rules doc §8, 2 pts Dec 2 22:05 AZ; 20% Dec 8 2026 08:47 AZ, was 15%):
//   buffer = max(20% of zone width, 2.0 pts), approach side only.
//   Far side stays at the real zone line; stops/targets keep the real lines.
// One helper (logic/engine3/v7/zoneBuffer.js) feeds every consumer:
//   Engine 3 v7 location + fib siren, Engine 3 B1 episode tracker,
//   Engine 26 near-zone V1, Engine 6 v7 live gate (via v7 location).
// Synthetic fixtures only (round-number zones, no market data).

import test from "node:test";
import assert from "node:assert/strict";

import {
  ZONE_BUFFER_PCT_OF_WIDTH,
  ZONE_BUFFER_MIN_POINTS,
  zoneBufferPoints,
  approachBand,
  inZoneOrApproachBand,
  approachSideFromCloses,
} from "../logic/engine3/v7/zoneBuffer.js";
import { trackVisit } from "../logic/engine3/v7/visit.js";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { zoneGeometry as v7Geometry, readLocation } from "../logic/engine3/v7/location.js";
import { ENGINE3_SHADOW_CONFIG } from "../logic/engine3/v6/engine3ShadowConfig.js";
import { zoneGeometry as v6Geometry, bandFor } from "../logic/engine3/v6/trackEngine3ZoneEpisode.js";
import {
  ENGINE26_NEAR_ZONE_MIN_POINTS,
  ENGINE26_NEAR_ZONE_PCT_OF_WIDTH,
  nearZoneGeometry,
  resolveEngine26NearZone,
} from "../logic/engine26/engine26NearZoneV1.js";
import { evaluateEngine3V7LiveGate } from "../logic/engine6/engine3V7LiveGate.js";
import { SNAPSHOT_TIME, barsFromCloses } from "./fixtures/engine26NearZoneV1Scenarios.js";

const near = (a, b) => Math.abs(a - b) < 1e-6;
const zoneOf = (low, width) => ({ low, high: low + width, zoneId: `Z${width}` });

// width -> expected buffer (owner examples)
const CASES = [
  [6, 2.0],
  [10, 2.0],
  [13.33, 2.666],
  [39, 7.8],
  [73, 14.6],
];

test("one rule: max(20% of width, 2.0 pts), same constants everywhere", () => {
  assert.equal(ZONE_BUFFER_PCT_OF_WIDTH, 0.2);
  assert.equal(ZONE_BUFFER_MIN_POINTS, 2.0);
  assert.equal(ENGINE3_V7_CONFIG.location.bandPctOfWidth, ZONE_BUFFER_PCT_OF_WIDTH);
  assert.equal(ENGINE3_V7_CONFIG.location.bandMinPoints, ZONE_BUFFER_MIN_POINTS);
  assert.equal(ENGINE3_V7_PROVENANCE["location.bandMinPoints"], "OWNER_LOCKED");
  assert.equal(ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth, ZONE_BUFFER_PCT_OF_WIDTH);
  assert.equal(ENGINE3_SHADOW_CONFIG.zone.approachToleranceMinPoints, ZONE_BUFFER_MIN_POINTS);
  assert.equal(ENGINE26_NEAR_ZONE_PCT_OF_WIDTH, ZONE_BUFFER_PCT_OF_WIDTH);
  assert.equal(ENGINE26_NEAR_ZONE_MIN_POINTS, ZONE_BUFFER_MIN_POINTS);
  for (const bad of [0, -3, null, undefined, "", NaN, "x"]) assert.equal(zoneBufferPoints(bad), null);
});

for (const [width, want] of CASES) {
  test(`${width}-pt zone -> ${want} pt buffer in every consumer`, () => {
    assert.ok(near(zoneBufferPoints(width), want), `helper ${zoneBufferPoints(width)}`);
    const z = zoneOf(7000, width);
    const g7 = v7Geometry(z);
    assert.ok(near(g7.band, want), `v7 band ${g7.band}`);
    // Midline half-band is unchanged: plain 15% of width, no minimum.
    assert.ok(near(g7.midlineHalfBand, 0.15 * width), `v7 midline ${g7.midlineHalfBand}`);
    // Real zone lines unchanged (stops / targets use these).
    assert.equal(g7.low, 7000);
    assert.ok(near(g7.high, 7000 + width));
    const g6 = v6Geometry(z);
    assert.ok(near(g6.tolerance, want), `v6 tolerance ${g6.tolerance}`);
    assert.ok(near(g6.midlineHalfBand, 0.15 * width));
    const g26 = nearZoneGeometry(z);
    assert.ok(near(g26.bandRaw, want), `e26 band ${g26.bandRaw}`);
    assert.ok(near(g26.bandPoints, Math.round(want * 100) / 100));
    assert.equal(g26.lo, 7000);
  });
}

test("v7 location: thin zone gets 2.0 pts on the APPROACH side only, never more", () => {
  const z = zoneOf(7000, 6); // 7000-7006
  const loc = (price, approachSide) => readLocation({ engine26LocationCandidate: { entryZone: z, active: true }, price, approachSide });
  // Came down (approach ABOVE): buffer above the top only.
  assert.equal(loc(7007.75, "ABOVE").alarm, "NEAR_ZONE"); // 1.75 above (old 15% band was 0.9)
  assert.equal(loc(7007.75, "ABOVE").priceInZoneOrBand, true);
  assert.equal(loc(7008, "ABOVE").priceInZoneOrBand, true); // exactly 2.0
  assert.equal(loc(7008.25, "ABOVE").alarm, "NONE");
  assert.equal(loc(7008.25, "ABOVE").priceInZoneOrBand, false);
  // Came up (approach BELOW): buffer below the bottom only.
  assert.equal(loc(6998.25, "BELOW").alarm, "NEAR_ZONE"); // 1.75 under
  assert.equal(loc(6997.75, "BELOW").priceInZoneOrBand, false);
});

test("§8 far edge: 1.5 pts beyond the far edge of a 6-pt zone is OUTSIDE; 1.5 on the approach side is in the band", () => {
  const z = zoneOf(7000, 6); // 7000-7006, buffer 2.0
  const g = v7Geometry(z);
  const loc = (price, approachSide) => readLocation({ engine26LocationCandidate: { entryZone: z, active: true }, price, approachSide });
  // Approach ABOVE: far edge is the zone low.
  assert.equal(loc(6998.5, "ABOVE").priceInZoneOrBand, false);
  assert.equal(loc(6998.5, "ABOVE").alarm, "NONE");
  assert.equal(loc(7007.5, "ABOVE").priceInZoneOrBand, true);
  assert.equal(loc(7007.5, "ABOVE").alarm, "NEAR_ZONE");
  // Approach BELOW: far edge is the zone high.
  assert.equal(loc(7007.5, "BELOW").priceInZoneOrBand, false);
  assert.equal(loc(7007.5, "BELOW").alarm, "NONE");
  assert.equal(loc(6998.5, "BELOW").priceInZoneOrBand, true);
  // A 10m wick into the far side's (non-existent) buffer is not NEAR; into the approach buffer it is.
  assert.equal(readLocation({ engine26LocationCandidate: { entryZone: z }, price: 6998.5, approachSide: "ABOVE", last10m: { high: 6999.5, low: 6998 } }).alarm, "NONE");
  assert.equal(readLocation({ engine26LocationCandidate: { entryZone: z }, price: 7009, approachSide: "ABOVE", last10m: { high: 7010, low: 7007.5 } }).alarm, "NEAR_ZONE");
  // The helper itself.
  assert.deepEqual(approachBand(g, "ABOVE"), { low: 7000, high: 7008, approachSide: "ABOVE" });
  assert.deepEqual(approachBand(g, "BELOW"), { low: 6998, high: 7006, approachSide: "BELOW" });
  assert.equal(inZoneOrApproachBand(6998.5, g, "ABOVE"), false);
  assert.equal(inZoneOrApproachBand(7007.5, g, "ABOVE"), true);
});

test("UNKNOWN approach -> no buffer on either side (fail closed), real zone still counts", () => {
  const z = zoneOf(7000, 6);
  const g = v7Geometry(z);
  for (const side of ["UNKNOWN", null, undefined, "SIDEWAYS"]) {
    assert.deepEqual(approachBand(g, side), { low: 7000, high: 7006, approachSide: "UNKNOWN" });
    assert.equal(inZoneOrApproachBand(7007.5, g, side), false);
    assert.equal(inZoneOrApproachBand(6998.5, g, side), false);
    assert.equal(inZoneOrApproachBand(7003, g, side), true);
  }
  // No 10m closes beyond the buffer -> UNKNOWN; price 1.5 out on either side is outside.
  const insideOnly = [7003, 7005, 7007].map((close, i) => ({ startMs: i * 600000, closeTimeMs: (i + 1) * 600000, close }));
  const l = readLocation({ engine26LocationCandidate: { entryZone: z }, price: 7007.5, bars10m: insideOnly, now: 3 * 600000 });
  assert.equal(l.approachSide, "UNKNOWN");
  assert.equal(l.priceInZoneOrBand, false);
  assert.equal(l.alarm, "NONE");
});

test("approach side from completed 10m closes (B1 rule): skip closes in the zone or either buffer; no lookahead", () => {
  const g = v7Geometry(zoneOf(7000, 6)); // band 2.0 -> 6998..7008 skipped
  const bars = (closes) => closes.map((close, i) => ({ startMs: i * 600000, closeTimeMs: (i + 1) * 600000, close }));
  assert.equal(approachSideFromCloses(bars([7030, 7020, 7007.5, 7003]), g), "ABOVE");
  assert.equal(approachSideFromCloses(bars([6970, 6990, 6998.5, 7001]), g), "BELOW");
  assert.equal(approachSideFromCloses(bars([7030, 6990, 7004]), g), "BELOW"); // latest beyond-buffer close wins
  assert.equal(approachSideFromCloses(bars([7003, 7007.9, 6998.1]), g), "UNKNOWN");
  assert.equal(approachSideFromCloses([], g), "UNKNOWN");
  // A bar that closes after `now` is never read.
  assert.equal(approachSideFromCloses(bars([7030, 6990]), g, 600000), "ABOVE");
  // Location reads it when no visit is active.
  const z = zoneOf(7000, 6);
  const l = readLocation({ engine26LocationCandidate: { entryZone: z }, price: 7007.5, bars10m: bars([7030, 7020, 7010]), now: 3 * 600000 });
  assert.equal(l.approachSide, "ABOVE");
  assert.equal(l.approachSideSource, "COMPLETED_10M_CLOSES");
  assert.equal(l.priceInZoneOrBand, true);
});

// 1m bars at fixed closes, starting at T.
const M = 60000;
const T = Date.parse("2026-11-03T15:00:00Z");
const ones = (closes, from = 0) => closes.map((c, i) => ({ startMs: T + (from + i) * M, closeTimeMs: T + (from + i + 1) * M, open: c, high: c + 0.25, low: c - 0.25, close: c }));
const tens = (closes, endMs) => closes.map((close, i) => ({ startMs: endMs - (closes.length - i) * 600000, closeTimeMs: endMs - (closes.length - 1 - i) * 600000, open: close, high: close + 0.5, low: close - 0.5, close }));

test("approach side is fixed for the visit; a new visit recomputes it", () => {
  const z = zoneOf(7000, 6);
  const cand = { entryZone: z, active: true };
  // Visit 1: came down (10m closes above the buffer).
  const b1 = ones([7007.5, 7005, 7004]);
  const now1 = T + 3 * M + 30000;
  const loc1 = readLocation({ engine26LocationCandidate: cand, price: 7004, bars10m: tens([7030, 7020], T), now: now1 });
  assert.equal(loc1.approachSide, "ABOVE");
  const v1 = trackVisit({ location: loc1, bars1m: b1, now: now1 });
  assert.equal(v1.view.active, true);
  assert.equal(v1.view.bufferSide, "ABOVE");
  // Later in the same visit the latest 10m close is BELOW the buffer, but the visit keeps ABOVE:
  // 1.5 above the top is still in the band, 1.5 under the bottom is not.
  const b2 = [...b1, ...ones([7003, 7002], 3)];
  const now2 = T + 5 * M + 30000;
  const tenBelow = tens([7030, 7020, 6990], now2 - 30000);
  const loc2 = readLocation({ engine26LocationCandidate: cand, price: 7007.5, bars10m: tenBelow, now: now2, priorVisit: v1.state });
  assert.equal(loc2.approachSide, "ABOVE");
  assert.equal(loc2.approachSideSource, "VISIT");
  assert.equal(loc2.priceInZoneOrBand, true);
  const loc2b = readLocation({ engine26LocationCandidate: cand, price: 6998.5, bars10m: tenBelow, now: now2, priorVisit: v1.state });
  assert.equal(loc2b.priceInZoneOrBand, false);
  const v2 = trackVisit({ prior: v1.state, location: loc2, bars1m: b2, now: now2 });
  assert.equal(v2.view.visitId, v1.view.visitId);
  assert.equal(v2.view.bufferSide, "ABOVE");
  // Visit ends (live outside + 2 completed 1m closes outside); the next visit recomputes from 10m closes.
  const b3 = [...b2, ...ones([7010, 7011], 5)];
  const now3 = T + 7 * M + 30000;
  const loc3 = readLocation({ engine26LocationCandidate: cand, price: 7011, bars10m: tenBelow, now: now3, priorVisit: v2.state });
  const v3 = trackVisit({ prior: v2.state, location: loc3, bars1m: b3, now: now3 });
  assert.equal(v3.view.active, false);
  const loc4 = readLocation({ engine26LocationCandidate: cand, price: 6998.5, bars10m: tenBelow, now: now3 + M, priorVisit: v3.state });
  assert.equal(loc4.approachSideSource, "COMPLETED_10M_CLOSES");
  assert.equal(loc4.approachSide, "BELOW");
  assert.equal(loc4.priceInZoneOrBand, true);
});

test("session gap ends a visit and a new one starts in the same cycle: the new visit re-reads its side (10m closes as of its start)", () => {
  const z = zoneOf(7000, 6);
  const cand = { entryZone: z, active: true };
  // Visit 1: came down (10m closes above the buffer before T).
  const ten1 = tens([7030, 7020], T);
  const b1 = ones([7007.5, 7004, 7003]);
  const now1 = T + 3 * M + 30000;
  const v1 = trackVisit({ location: readLocation({ engine26LocationCandidate: cand, price: 7003, bars10m: ten1, now: now1 }), bars1m: b1, bars10m: ten1, now: now1 });
  assert.equal(v1.view.bufferSide, "ABOVE");
  // Gap of ~57 min (> 30 min session gap). Meanwhile price went under the zone and came back UP.
  // A 10m bar that closes AFTER the new visit's start (above the buffer) must not be read (no lookahead).
  const ten2 = [...ten1,
    { startMs: T + 40 * M, closeTimeMs: T + 50 * M, open: 6992, high: 6993, low: 6989, close: 6990 },
    { startMs: T + 50 * M, closeTimeMs: T + 60 * M, open: 6990, high: 7004, low: 6990, close: 7003 }, // inside: skipped
    { startMs: T + 52 * M, closeTimeMs: T + 62 * M, open: 7003, high: 7031, low: 7003, close: 7030 }, // after the start
  ];
  const b2 = [...b1, ...ones([7003, 7003, 7003], 60)];
  const now2 = T + 63 * M + 30000;
  const loc2 = readLocation({ engine26LocationCandidate: cand, price: 7003, bars10m: ten2, now: now2, priorVisit: v1.state });
  assert.equal(loc2.approachSideSource, "VISIT"); // still carried from the old visit at this point
  assert.equal(loc2.approachSide, "ABOVE");
  const v2 = trackVisit({ prior: v1.state, location: loc2, bars1m: b2, bars10m: ten2, now: now2 });
  assert.ok(v2.view.reasonCodes.includes("VISIT_ENDED_SESSION_GAP"));
  assert.ok(v2.view.reasonCodes.includes("VISIT_STARTED"));
  assert.notEqual(v2.view.visitId, v1.view.visitId);
  assert.equal(v2.view.startedAtMs, T + 60 * M);
  assert.equal(v2.view.bufferSide, "BELOW", "new visit must not inherit the old visit's side");
  // Location read with the new visit carries BELOW: 1.5 under the zone is in the band, 1.5 above is not.
  const loc3 = readLocation({ engine26LocationCandidate: cand, price: 6998.5, bars10m: ten2, now: now2, priorVisit: v2.state });
  assert.equal(loc3.approachSide, "BELOW");
  assert.equal(loc3.priceInZoneOrBand, true);
  assert.equal(readLocation({ engine26LocationCandidate: cand, price: 7007.5, bars10m: ten2, now: now2, priorVisit: v2.state }).priceInZoneOrBand, false);
  // No 10m bars passed: the new visit's side is UNKNOWN (no buffer), never the old one.
  const v2u = trackVisit({ prior: v1.state, location: loc2, bars1m: b2, now: now2 });
  assert.equal(v2u.view.bufferSide, "UNKNOWN");
});

test("far-edge wick that closes back inside does not end the visit; 2 completed 1m closes beyond the far edge do", () => {
  const z = zoneOf(7000, 6); // came down: approach ABOVE, far edge 7000
  const cand = { entryZone: z, active: true };
  const ten = tens([7030, 7020], T);
  const b1 = ones([7007.5, 7004, 7002]);
  const now1 = T + 3 * M + 30000;
  const v1 = trackVisit({ location: readLocation({ engine26LocationCandidate: cand, price: 7002, bars10m: ten, now: now1 }), bars1m: b1, now: now1 });
  assert.equal(v1.view.active, true);
  // Live price pokes 1.5 under the far edge; the completed 1m bar wicked there but closed back inside.
  const b2 = [...b1, { startMs: T + 3 * M, closeTimeMs: T + 4 * M, open: 7002, high: 7002.5, low: 6998.5, close: 7001 }];
  const now2 = T + 4 * M + 30000;
  const loc2 = readLocation({ engine26LocationCandidate: cand, price: 6998.5, last10m: { high: 7008, low: 6998.5 }, bars10m: ten, now: now2, priorVisit: v1.state });
  assert.equal(loc2.priceInZoneOrBand, false); // beyond the far edge = outside, no band there
  const v2 = trackVisit({ prior: v1.state, location: loc2, bars1m: b2, now: now2 });
  assert.equal(v2.view.active, true);
  assert.equal(v2.view.outsideUnconfirmed, true);
  assert.ok(!v2.view.reasonCodes.includes("VISIT_ENDED_LEFT_ZONE_AND_BAND"));
  // Two completed 1m closes 1.5 under the far edge (inside the OLD both-sides band) + live price there: ended.
  const b3 = [...b2, ...ones([6998.5, 6998.5], 4)];
  const now3 = T + 6 * M + 30000;
  const loc3 = readLocation({ engine26LocationCandidate: cand, price: 6998.5, last10m: { high: 7008, low: 6998 }, bars10m: ten, now: now3, priorVisit: v2.state });
  const v3 = trackVisit({ prior: v2.state, location: loc3, bars1m: b3, now: now3 });
  assert.equal(v3.view.active, false);
  assert.ok(v3.view.reasonCodes.includes("VISIT_ENDED_LEFT_ZONE_AND_BAND"));
  // Even with the alarm off, a known-outside price needs the close confirmation.
  const off = { ...loc2, alarm: "NONE" };
  assert.equal(trackVisit({ prior: v1.state, location: off, bars1m: b2, now: now2 }).view.active, true);
});

test("Engine 6 v7 live gate reads the approach-side band: far side blocked, approach side passes the band check", () => {
  const z = zoneOf(7000, 6);
  const gate = (price) => {
    const location = readLocation({ engine26LocationCandidate: { entryZone: z, active: true, zoneId: z.zoneId }, price, approachSide: "ABOVE" });
    return evaluateEngine3V7LiveGate({
      v7: { ok: true, health: { ok: true }, direction: "LONG", entryOk: "yes", heldCycles: 3, location, evaluatedAt: new Date(1e12).toISOString() },
      engine26LocationCandidate: { zoneId: z.zoneId },
      evaluationTimeMs: 1e12,
    });
  };
  assert.ok(gate(6998.5).blockers.includes("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND"));
  assert.equal(gate(6998.5).priceInZoneOrBand, false);
  assert.ok(!gate(7007.5).blockers.includes("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND"));
  assert.equal(gate(7007.5).priceInZoneOrBand, true);
});

test("B1 episode band: approach side only, far side stays at the real line", () => {
  const g = v6Geometry(zoneOf(7000, 6));
  assert.deepEqual(bandFor(g, "ABOVE"), { low: 7000, high: 7008, approachSide: "ABOVE" });
  assert.deepEqual(bandFor(g, "BELOW"), { low: 6998, high: 7006, approachSide: "BELOW" });
  assert.deepEqual(bandFor(g, "UNKNOWN"), { low: 7000, high: 7006, approachSide: "UNKNOWN" });
});

test("Engine 26 near-zone V1: 2-pt buffer on the approach side only, far side not widened", () => {
  // Zone 7040-7046 (6 pts). Price came DOWN from 7080 (approach side ABOVE).
  const zones = [{ lo: 7040, hi: 7046, zoneId: "THIN" }];
  const down = barsFromCloses([7080, 7074, 7068, 7062, 7056, 7050, 7048]);
  const run = (price, bars10m = down) =>
    resolveEngine26NearZone({ zones, currentPrice: price, bars10m, snapshotTime: SNAPSHOT_TIME });
  const hit = run(7047.75);
  assert.equal(hit.contact?.direction, "LONG");
  assert.equal(hit.contact.bandPoints, 2);
  assert.equal(hit.contact.zoneHigh, 7046); // real line kept
  assert.equal(hit.contact.zoneLow, 7040);
  assert.equal(hit.minBandPoints, 2);
  assert.equal(run(7048.25).contact, null); // 2.25 out: outside the buffer
  // Far side: same downward approach, price 1.5 under the zone low -> no band there.
  const far = run(7038.5, barsFromCloses([7080, 7074, 7068, 7062, 7056, 7050, 7043]));
  assert.equal(far.contact, null);
  assert.ok(far.reasonCodes.includes("ENGINE26_NEAR_ZONE_V1_FAR_SIDE_NO_BAND"));
});

// Owner incident cases (synthetic zones of the same width, same distance out): must stay blocked.
const INCIDENTS = [
  { name: "Nov 30 04:00: 17.5 pts out on a 39-pt zone", width: 39, out: 17.5 },
  { name: "Nov 25 08:01: 23.5 pts out on a 39-pt zone", width: 39, out: 23.5 },
  { name: "Nov 25 08:01: 23.5 pts out on a 73-pt zone", width: 73, out: 23.5 },
  // Nov 24 07:52 (12.25 pts out on a 73-pt zone) was blocked at 15% (10.95); at 20% (14.6) it is inside the buffer:
  // see the boundary test below (owner Dec 8 decision, reported to the Lead).
];

for (const c of INCIDENTS) {
  test(`stays blocked: ${c.name}`, () => {
    const z = zoneOf(7000, c.width);
    assert.ok(c.out > zoneBufferPoints(c.width));
    for (const price of [z.high + c.out, z.low - c.out]) {
      // Worst case: price on its own approach side (the side the buffer is on). Far side / UNKNOWN: no buffer at all.
      for (const approachSide of [price > z.high ? "ABOVE" : "BELOW", price > z.high ? "BELOW" : "ABOVE", "UNKNOWN"]) {
        const location = readLocation({ engine26LocationCandidate: { entryZone: z, active: true, zoneId: z.zoneId }, price, approachSide });
        assert.equal(location.priceInZoneOrBand, false, `v7 ${price}`);
        assert.equal(location.alarm, "NONE");
        const gate = evaluateEngine3V7LiveGate({
          v7: { ok: true, health: { ok: true }, direction: "LONG", entryOk: "yes", heldCycles: 3, location, evaluatedAt: new Date(1e12).toISOString() },
          engine26LocationCandidate: { zoneId: z.zoneId },
          evaluationTimeMs: 1e12,
        });
        assert.equal(gate.approved, false);
        assert.ok(gate.blockers.includes("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND"), `gate ${price}`);
      }
      const g6 = v6Geometry(z);
      const b = bandFor(g6, price > z.high ? "ABOVE" : "BELOW");
      assert.ok(price > b.high || price < b.low, `B1 ${price}`);
    }
    const zones = [{ lo: z.low, hi: z.high, zoneId: "Z" }];
    const fromAbove = barsFromCloses([z.high + 80, z.high + 60, z.high + 40, z.high + c.out + 2]);
    assert.equal(resolveEngine26NearZone({ zones, currentPrice: z.high + c.out, bars10m: fromAbove, snapshotTime: SNAPSHOT_TIME }).contact, null);
    const fromBelow = barsFromCloses([z.low - 80, z.low - 60, z.low - 40, z.low - c.out - 2]);
    assert.equal(resolveEngine26NearZone({ zones, currentPrice: z.low - c.out, bars10m: fromBelow, snapshotTime: SNAPSHOT_TIME }).contact, null);
  });
}

test("73-pt zone boundary at 20%: 14.6 on the approach side; Nov 24 07:52 (12.25 out) is now inside, 14.75 is not", () => {
  const z = zoneOf(7000, 73);
  const loc = (price, approachSide = "ABOVE") => readLocation({ engine26LocationCandidate: { entryZone: z, active: true }, price, approachSide }).priceInZoneOrBand;
  assert.equal(loc(z.high + 12.25), true);  // was outside at 15% (10.95)
  assert.equal(loc(z.high + 14.5), true);
  assert.equal(loc(z.high + 14.75), false);
  assert.equal(loc(z.high + 12.25, "BELOW"), false); // far side: no buffer
});

test("40-pt zone at 20%: 8 pts on the approach side; 7 in, 9 out; far side never widened", () => {
  const z = zoneOf(7000, 40); // 7000-7040
  assert.ok(near(zoneBufferPoints(40), 8));
  const loc = (price, approachSide) => readLocation({ engine26LocationCandidate: { entryZone: z, active: true }, price, approachSide });
  assert.equal(loc(7047, "ABOVE").priceInZoneOrBand, true);  // 15% (6) would have said no
  assert.equal(loc(7048, "ABOVE").priceInZoneOrBand, true);
  assert.equal(loc(7049, "ABOVE").priceInZoneOrBand, false);
  assert.equal(loc(6993, "BELOW").priceInZoneOrBand, true);
  assert.equal(loc(6991, "BELOW").priceInZoneOrBand, false);
  assert.equal(loc(6993, "ABOVE").priceInZoneOrBand, false); // far side
  assert.equal(loc(7047, "BELOW").priceInZoneOrBand, false); // far side
  assert.equal(loc(7047, "UNKNOWN").priceInZoneOrBand, false);
});
