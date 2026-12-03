// Owner-locked near-zone buffer (rules doc §8, Dec 2 22:05 AZ):
//   buffer = max(15% of zone width, 2.0 pts), approach side only.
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
} from "../logic/engine3/v7/zoneBuffer.js";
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
  [13.33, 2.0],
  [39, 5.85],
  [73, 10.95],
];

test("one rule: max(15% of width, 2.0 pts), same constants everywhere", () => {
  assert.equal(ZONE_BUFFER_PCT_OF_WIDTH, 0.15);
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

test("v7 location: thin zone gets 2.0 pts on the side price is on, never more", () => {
  const z = zoneOf(7000, 6); // 7000-7006
  const loc = (price) => readLocation({ engine26LocationCandidate: { entryZone: z, active: true }, price });
  assert.equal(loc(7007.75).alarm, "NEAR_ZONE"); // 1.75 above (old 15% band was 0.9)
  assert.equal(loc(7007.75).priceInZoneOrBand, true);
  assert.equal(loc(7008).priceInZoneOrBand, true); // exactly 2.0
  assert.equal(loc(7008.25).alarm, "NONE");
  assert.equal(loc(7008.25).priceInZoneOrBand, false);
  assert.equal(loc(6998.25).alarm, "NEAR_ZONE"); // coming up from below: 1.75 under
  assert.equal(loc(6997.75).priceInZoneOrBand, false);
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
  { name: "Nov 24 07:52: 12.25 pts out vs ~10.9 (73-pt zone)", width: 73, out: 12.25 },
];

for (const c of INCIDENTS) {
  test(`stays blocked: ${c.name}`, () => {
    const z = zoneOf(7000, c.width);
    assert.ok(c.out > zoneBufferPoints(c.width));
    for (const price of [z.high + c.out, z.low - c.out]) {
      const location = readLocation({ engine26LocationCandidate: { entryZone: z, active: true, zoneId: z.zoneId }, price });
      assert.equal(location.priceInZoneOrBand, false, `v7 ${price}`);
      assert.equal(location.alarm, "NONE");
      const gate = evaluateEngine3V7LiveGate({
        v7: { ok: true, health: { ok: true }, direction: "LONG", entryOk: "yes", heldCycles: 3, location, evaluatedAt: new Date(1e12).toISOString() },
        engine26LocationCandidate: { zoneId: z.zoneId },
        evaluationTimeMs: 1e12,
      });
      assert.equal(gate.approved, false);
      assert.ok(gate.blockers.includes("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND"), `gate ${price}`);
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

test("Nov 24 07:52 boundary: inside 10.95 on a 73-pt zone is near, 12.25 is not", () => {
  const z = zoneOf(7000, 73);
  const loc = (price) => readLocation({ engine26LocationCandidate: { entryZone: z, active: true }, price }).priceInZoneOrBand;
  assert.equal(loc(z.high + 10.75), true);
  assert.equal(loc(z.high + 12.25), false);
});
