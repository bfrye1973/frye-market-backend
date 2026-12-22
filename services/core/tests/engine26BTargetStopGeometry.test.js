import test from "node:test";
import assert from "node:assert/strict";

import {
  buildEngine26BTargetStopGeometry,
  selectEngine26BTargetZone,
} from "../logic/engine26/strategy1/buildEngine26BTargetStopGeometry.js";

const entryZone = {
  id: "ENTRY",
  zoneId: "ENTRY",
  low: 7687.25,
  high: 7705.5,
  midline: 7696.5,
};

const zones = [
  entryZone,
  { id: "LOWER_FAR", zoneId: "LOWER_FAR", low: 7600, high: 7620, midline: 7610 },
  { id: "LOWER_NEAR", zoneId: "LOWER_NEAR", low: 7640, high: 7660, midline: 7650 },
  { id: "UPPER_NEAR", zoneId: "UPPER_NEAR", low: 7720, high: 7740, midline: 7730 },
  { id: "UPPER_FAR", zoneId: "UPPER_FAR", low: 7770, high: 7790, midline: 7780 },
];

test("LONG selects nearest approved negotiated zone completely above entry", () => {
  const target = selectEngine26BTargetZone({
    direction: "LONG",
    entryZone,
    approvedNegotiatedZones: zones,
  });

  assert.equal(target.zoneId, "UPPER_NEAR");
});

test("SHORT selects nearest approved negotiated zone completely below entry", () => {
  const target = selectEngine26BTargetZone({
    direction: "SHORT",
    entryZone,
    approvedNegotiatedZones: zones,
  });

  assert.equal(target.zoneId, "LOWER_NEAR");
});

test("LONG stop is 11 points below entry-zone low (owner Dec 21, shared Strategy 1 rule)", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "LONG",
    entryZone,
    approvedNegotiatedZones: zones,
    tickSize: 0.25,
  });

  // 7687.25 - 11 = 7676.25
  assert.equal(result.locationInvalidationBoundary, 7676.25);
  assert.equal(result.stopRule, "FAR_EDGE_PLUS_11_POINTS");
  assert.equal(result.stopPointsPastEdge, 11);
  assert.equal(result.targetZone.zoneId, "UPPER_NEAR");
  assert.equal(result.target1Price, 7720);
  assert.equal(result.target2Price, 7730);
  assert.equal(result.ready, true);
});

test("SHORT stop is 11 points above entry-zone high (owner Dec 21, shared Strategy 1 rule)", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "SHORT",
    entryZone,
    approvedNegotiatedZones: zones,
    tickSize: 0.25,
  });

  // 7705.5 + 11 = 7716.5
  assert.equal(result.locationInvalidationBoundary, 7716.5);
  assert.equal(result.stopRule, "FAR_EDGE_PLUS_11_POINTS");
  assert.equal(result.targetZone.zoneId, "LOWER_NEAR");
  assert.equal(result.target1Price, 7660);
  assert.equal(result.target2Price, 7650);
  assert.equal(result.ready, true);
});

test("missing directional target stays diagnostic without inventing a zone", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "LONG",
    entryZone,
    approvedNegotiatedZones: [entryZone],
  });

  assert.equal(result.ready, false);
  assert.equal(result.status, "TARGET_ZONE_UNAVAILABLE");
  assert.equal(result.targetZone, null);
  assert.equal(result.locationInvalidationBoundary, 7676.25);
});

test("Nov 25 08:01 regression: zone low 7002.75 gives stop 6991.75, below the 7001.5 wick", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "LONG",
    entryZone: { id: "E", zoneId: "E", low: 7002.75, high: 7040, midline: 7021.5 },
    approvedNegotiatedZones: [
      { id: "U", zoneId: "U", low: 7145, high: 7205, midline: 7175 },
    ],
  });
  // 7002.75 - 11 = 6991.75
  assert.equal(result.locationInvalidationBoundary, 6991.75);
  assert.ok(result.locationInvalidationBoundary < 7001.5);
  assert.equal(result.target1Price, 7145);
  assert.equal(result.target2Price, 7175);
});

test("Engine 26B and Engine 3 v8 give the same stop for the same zone (one shared rule)", async () => {
  const { strategy1Stop } = await import("../logic/engine3/v8/decide.js");
  for (const side of ["LONG", "SHORT"]) {
    const r = buildEngine26BTargetStopGeometry({ direction: side, entryZone, approvedNegotiatedZones: zones });
    assert.equal(r.locationInvalidationBoundary, strategy1Stop(side, entryZone));
  }
});

test("off-tick zone edges round outward, never closer than 11 points", () => {
  const z = { id: "Z", zoneId: "Z", low: 7000.1, high: 7040.1, midline: 7020.1 };
  const up = { id: "U", zoneId: "U", low: 7100, high: 7120, midline: 7110 };
  const dn = { id: "D", zoneId: "D", low: 6900, high: 6920, midline: 6910 };
  const L = buildEngine26BTargetStopGeometry({ direction: "LONG", entryZone: z, approvedNegotiatedZones: [z, up, dn] });
  const S = buildEngine26BTargetStopGeometry({ direction: "SHORT", entryZone: z, approvedNegotiatedZones: [z, up, dn] });
  assert.equal(L.locationInvalidationBoundary, 6989); // 6989.1 -> floor 6989.00
  assert.equal(S.locationInvalidationBoundary, 7051.25); // 7051.1 -> ceil 7051.25
  assert.ok(z.low - L.locationInvalidationBoundary >= 11 && S.locationInvalidationBoundary - z.high >= 11);
});
