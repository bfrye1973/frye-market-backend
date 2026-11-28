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

test("LONG stop is 0.25% below entry-zone low (rounded outward)", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "LONG",
    entryZone,
    approvedNegotiatedZones: zones,
    tickSize: 0.25,
  });

  // 7687.25 * 0.0025 = 19.218 -> 7668.03 -> floor to tick 7668
  assert.equal(result.locationInvalidationBoundary, 7668);
  assert.equal(result.stopRule, "ENTRY_ZONE_LOW_MINUS_PCT_BUFFER");
  assert.equal(result.targetZone.zoneId, "UPPER_NEAR");
  assert.equal(result.target1Price, 7720);
  assert.equal(result.target2Price, 7730);
  assert.equal(result.ready, true);
});

test("SHORT stop is 0.25% above entry-zone high (rounded outward)", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "SHORT",
    entryZone,
    approvedNegotiatedZones: zones,
    tickSize: 0.25,
  });

  // 7705.5 * 0.0025 = 19.264 -> 7724.76 -> ceil to tick 7725
  assert.equal(result.locationInvalidationBoundary, 7725);
  assert.equal(result.stopRule, "ENTRY_ZONE_HIGH_PLUS_PCT_BUFFER");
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
  assert.equal(result.locationInvalidationBoundary, 7668);
});

test("Nov 25 08:01 regression: zone low 7002.75 gives stop 6985, below the 7001.5 wick", () => {
  const result = buildEngine26BTargetStopGeometry({
    direction: "LONG",
    entryZone: { id: "E", zoneId: "E", low: 7002.75, high: 7040, midline: 7021.5 },
    approvedNegotiatedZones: [
      { id: "U", zoneId: "U", low: 7145, high: 7205, midline: 7175 },
    ],
  });
  // 7002.75 * 0.0025 = 17.507 -> 6985.24 -> floor to tick 6985
  assert.equal(result.locationInvalidationBoundary, 6985);
  assert.ok(result.locationInvalidationBoundary < 7001.5);
  assert.equal(result.target1Price, 7145);
  assert.equal(result.target2Price, 7175);
});

test("stop is never closer than one tick, and stopBufferPct=0 keeps one-tick behavior", () => {
  const r = buildEngine26BTargetStopGeometry({
    direction: "LONG",
    entryZone,
    approvedNegotiatedZones: zones,
    stopBufferPct: 0,
  });
  assert.equal(r.locationInvalidationBoundary, 7687);
});

test("invalid stopBufferPct falls back to the 0.25% default", () => {
  const r = buildEngine26BTargetStopGeometry({
    direction: "SHORT",
    entryZone,
    approvedNegotiatedZones: zones,
    stopBufferPct: "abc",
  });
  assert.equal(r.locationInvalidationBoundary, 7725);
  assert.equal(r.stopBufferPct, 0.0025);
});
