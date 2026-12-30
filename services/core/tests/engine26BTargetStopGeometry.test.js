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

test("the planned stop is 40 points from the planned entry, the zone's midline (Brian Dec 30 2026)", () => {
  // midline 7696.5
  for (const [direction, stop, zoneId, p1, p2] of [["LONG", 7656.5, "UPPER_NEAR", 7720, 7730], ["SHORT", 7736.5, "LOWER_NEAR", 7660, 7650]]) {
    const r = buildEngine26BTargetStopGeometry({ direction, entryZone, approvedNegotiatedZones: zones, tickSize: 0.25 });
    assert.equal(r.locationInvalidationBoundary, stop);
    assert.equal(r.stopRule, "ENTRY_40_POINTS");
    assert.equal(r.stopPointsFromEntry, 40);
    assert.equal(r.stopPointsPastEdge, undefined, "the 11-points-past-the-zone rule is gone");
    assert.equal(r.targetZone.zoneId, zoneId);
    assert.deepEqual([r.target1Price, r.target2Price, r.ready], [p1, p2, true]);
  }
});

test("missing directional target stays diagnostic without inventing a zone", () => {
  const r = buildEngine26BTargetStopGeometry({ direction: "LONG", entryZone, approvedNegotiatedZones: [entryZone] });
  assert.deepEqual([r.ready, r.status, r.targetZone, r.locationInvalidationBoundary], [false, "TARGET_ZONE_UNAVAILABLE", null, 7656.5]);
});

test("the zone's width no longer moves the stop, and it is never more than 40 points away", () => {
  for (const half of [4, 19, 30]) {
    const z = { id: "Z", zoneId: "Z", low: 7020.1 - half, high: 7020.1 + half, midline: 7020.1 };
    const far = [z, { id: "U", zoneId: "U", low: 7100, high: 7120, midline: 7110 }, { id: "D", zoneId: "D", low: 6900, high: 6920, midline: 6910 }];
    assert.equal(buildEngine26BTargetStopGeometry({ direction: "LONG", entryZone: z, approvedNegotiatedZones: far }).locationInvalidationBoundary, 6980);
    assert.equal(buildEngine26BTargetStopGeometry({ direction: "SHORT", entryZone: z, approvedNegotiatedZones: far }).locationInvalidationBoundary, 7060);
  }
});
