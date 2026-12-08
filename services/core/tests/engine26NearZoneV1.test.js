// services/core/tests/engine26NearZoneV1.test.js
//
// Issue #503: Engine 26 near-zone V1 (flag ENGINE26_NEAR_ZONE_V1, default OFF).
// Synthetic fixtures only (tests/fixtures/engine26NearZoneV1Scenarios.js).

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildEngine26A } from "../logic/engine26/buildEngine26LocationCandidate.js";
import {
  ENGINE26_NEAR_ZONE_PCT_OF_WIDTH,
  completedBars10mAsOf,
  isEngine26NearZoneV1Enabled,
  resolveApproachSide,
  resolveEngine26NearZone,
  resolveSwingDirection,
  nearZoneGeometry,
} from "../logic/engine26/engine26NearZoneV1.js";
import { ENGINE3_SHADOW_CONFIG } from "../logic/engine3/v6/engine3ShadowConfig.js";
import {
  ZONE_BUFFER_MIN_POINTS,
  ZONE_BUFFER_PCT_OF_WIDTH,
  zoneBufferPoints,
} from "../logic/engine3/v7/zoneBuffer.js";
import {
  SNAPSHOT_TIME,
  barsFromCloses,
  scenarios,
  DESCENDING_ONTO_LOWER,
  RISING_ONTO_UPPER,
  RISING_THROUGH_LOWER,
} from "./fixtures/engine26NearZoneV1Scenarios.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OWNER_ZONES_FILE = path.join(HERE, "..", "data", "es-smz-manual-zones.txt");
const MEMORY = "/tmp/engine26-near-zone-v1-test-nonexistent/memory.json";

const LOWER = { lo: 7000, hi: 7053.25, zoneId: "LOWER" };
const UPPER = { lo: 7095, hi: 7120, zoneId: "UPPER" };

// §8 buffer, derived from the shared constant (never typed): max(pct x width, min pts).
const TICK = 0.25;
const round2 = (v) => Math.round(v * 100) / 100;
const bandOf = (z) => zoneBufferPoints(z.hi - z.lo);
const ticksIn = (z) => Math.floor(bandOf(z) / TICK + 1e-9) * TICK;
// LONG (approach ABOVE): last tick price inside the band, and one tick beyond.
const longBandEdge = (z) => z.hi + ticksIn(z);
const longBeyond = (z) => longBandEdge(z) + TICK;
// SHORT (approach BELOW): last tick price inside the band, and one tick beyond.
const shortBandEdge = (z) => z.lo - ticksIn(z);
const shortBeyond = (z) => shortBandEdge(z) - TICK;
// Came up through LOWER: the fixture closes plus one earlier close clearly
// below LOWER's approach band, so the approach reads BELOW for any buffer size.
const RISING_THROUGH_LOWER_CLEAR = [
  Math.floor((LOWER.lo - bandOf(LOWER) - 10) / TICK) * TICK,
  ...RISING_THROUGH_LOWER,
];

const sha = (value) =>
  crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Golden hashes of buildEngine26A output on origin/main (74be8a23), before
// this change, for every synthetic scenario. Regenerate only from main's
// builder: import scenarios() and hash JSON.stringify(buildEngine26A(input)).
const FLAG_OFF_GOLDEN = {
  "inside-lower": "6f546fda60f9941755bc5f1e8324f59c6dfd644e425dc521a9ff0c700dcd0d6f",
  "band-above-lower-no-previous": "d0d6d0b0629bf699c09de816996b4cce4312ba6bbb3042c4125d320ee59c4985",
  "band-above-lower-previous-short-upper": "6fd99f7a99b3077b650d430a1f0d46902c6e3e892c48aa0f288c96072e094179",
  "band-below-upper": "1cd78d70b28637c7ccd1855444593bdc9341f479f33ca5f699b784800ca39393",
  "between-zones": "f4cf8ddd5450e01e51f81676f85265f4685d5d9129d1bea05448d497a037196f",
  "just-outside-band": "2a966372ce9205ae5edd5298c018366f20cdc0ed605549942e949679e8d2f0f5",
  "far-side-above-lower": "e309857e761dd1132bf07bb08687de9d87abbf03d8f1ea5e53849fea22c26c1f",
  "open-trade-on-previous-short": "6fd99f7a99b3077b650d430a1f0d46902c6e3e892c48aa0f288c96072e094179",
};

function scenario(name) {
  const found = scenarios(buildEngine26A, MEMORY).find((s) => s.name === name);
  assert.ok(found, name);
  return found.input;
}

function run(name, nearZoneV1Enabled, overrides = {}) {
  return buildEngine26A({ ...scenario(name), ...overrides, nearZoneV1Enabled });
}

test("flag parsing: default OFF, explicit on values only", () => {
  assert.equal(isEngine26NearZoneV1Enabled({}), false);
  assert.equal(isEngine26NearZoneV1Enabled({ ENGINE26_NEAR_ZONE_V1: "" }), false);
  assert.equal(isEngine26NearZoneV1Enabled({ ENGINE26_NEAR_ZONE_V1: "NO" }), false);
  assert.equal(isEngine26NearZoneV1Enabled({ ENGINE26_NEAR_ZONE_V1: "off" }), false);
  for (const v of ["YES", "true", "1", "on"]) {
    assert.equal(isEngine26NearZoneV1Enabled({ ENGINE26_NEAR_ZONE_V1: v }), true);
  }
});

test("band pct is the single owner-locked §8 buffer constant", () => {
  assert.equal(ENGINE26_NEAR_ZONE_PCT_OF_WIDTH, ZONE_BUFFER_PCT_OF_WIDTH);
  assert.equal(
    ENGINE26_NEAR_ZONE_PCT_OF_WIDTH,
    ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth
  );
  const g = nearZoneGeometry(LOWER);
  assert.equal(g.bandPoints, round2(Math.max(ZONE_BUFFER_PCT_OF_WIDTH * 53.25, ZONE_BUFFER_MIN_POINTS)));
  // Thin zone: the 2-pt minimum wins.
  const thinWidth = ZONE_BUFFER_MIN_POINTS / ZONE_BUFFER_PCT_OF_WIDTH / 2;
  assert.equal(nearZoneGeometry({ lo: 7000, hi: 7000 + thinWidth }).bandPoints, ZONE_BUFFER_MIN_POINTS);
});

test("flag OFF: output byte-identical to main for every synthetic scenario", () => {
  delete process.env.ENGINE26_NEAR_ZONE_V1;
  for (const s of scenarios(buildEngine26A, MEMORY)) {
    const omitted = buildEngine26A(s.input);
    const explicitOff = buildEngine26A({ ...s.input, nearZoneV1Enabled: false });
    assert.equal(sha(omitted), FLAG_OFF_GOLDEN[s.name], `golden ${s.name}`);
    assert.equal(JSON.stringify(explicitOff), JSON.stringify(omitted), s.name);
    const c = omitted.engine26LocationCandidate;
    assert.equal("nearZone" in c, false);
    assert.equal("nearZoneV1" in c, false);
    assert.equal("nearZone" in omitted.engine26ReactionHandoff, false);
  }
});

test("LONG band edge: zoneHigh + band inclusive, one tick beyond is out", () => {
  const bars = barsFromCloses(DESCENDING_ONTO_LOWER);
  const at = (price) =>
    resolveEngine26NearZone({ zones: [LOWER, UPPER], currentPrice: price, bars10m: bars, snapshotTime: SNAPSHOT_TIME });
  // Last tick inside the §8 band is in; one tick beyond is out.
  const edge = longBandEdge(LOWER);
  assert.equal(at(edge).contact?.zoneId, "LOWER");
  assert.equal(at(edge).contact?.direction, "LONG");
  assert.equal(at(edge).contact?.distanceToEdgePoints, round2(edge - LOWER.hi));
  assert.equal(at(longBeyond(LOWER)).contact, null);
  assert.equal(at(7053.5).contact?.distanceToEdgePoints, 0.25);
});

test("SHORT band edge: zoneLow - band inclusive, beyond is out", () => {
  const bars = barsFromCloses(RISING_ONTO_UPPER);
  const at = (price) =>
    resolveEngine26NearZone({ zones: [LOWER, UPPER], currentPrice: price, bars10m: bars, snapshotTime: SNAPSHOT_TIME });
  // Last tick inside the §8 band is in; one tick beyond is out.
  const edge = shortBandEdge(UPPER);
  assert.equal(at(edge).contact?.zoneId, "UPPER");
  assert.equal(at(edge).contact?.direction, "SHORT");
  assert.equal(at(edge).contact?.bandPoints, round2(bandOf(UPPER)));
  assert.equal(at(shortBeyond(UPPER)).contact, null);
});

test("far side is never widened; approach unknown applies no band", () => {
  // Came up from below through the lower zone: above it is the far side.
  const far = resolveEngine26NearZone({
    zones: [LOWER, UPPER], currentPrice: 7058,
    bars10m: barsFromCloses(RISING_THROUGH_LOWER_CLEAR), snapshotTime: SNAPSHOT_TIME,
  });
  assert.ok(7058 - LOWER.hi <= bandOf(LOWER)); // inside the band distance, but far side
  assert.equal(far.contact, null);
  assert.ok(far.reasonCodes.includes("ENGINE26_NEAR_ZONE_V1_FAR_SIDE_NO_BAND"));

  // Below the upper zone after falling from above it: far side for SHORT.
  const farShort = resolveEngine26NearZone({
    zones: [UPPER], currentPrice: 7092,
    bars10m: barsFromCloses([7140, 7130, 7118, 7105, 7096, 7093]), snapshotTime: SNAPSHOT_TIME,
  });
  assert.equal(farShort.contact, null);

  const unknown = resolveEngine26NearZone({
    zones: [LOWER], currentPrice: 7058, bars10m: [], snapshotTime: SNAPSHOT_TIME,
  });
  assert.equal(unknown.contact, null);
  assert.ok(unknown.reasonCodes.includes("ENGINE26_NEAR_ZONE_V1_APPROACH_UNKNOWN_NO_BAND"));
});

test("price inside a zone is left to the existing inside-contact rule", () => {
  const r = resolveEngine26NearZone({
    zones: [LOWER, UPPER], currentPrice: 7040,
    bars10m: barsFromCloses(DESCENDING_ONTO_LOWER), snapshotTime: SNAPSHOT_TIME,
  });
  assert.equal(r.contact, null);
  assert.equal(r.insideZoneId, "LOWER");
});

test("no forming candle: the forming bar and bars closing after the snapshot are ignored", () => {
  // Completed closes came up through the zone (far side). A forming bar
  // closing far above would make the approach look ABOVE if it were read.
  const formingClose = longBeyond(LOWER) + 10; // beyond LOWER's band
  const bars = barsFromCloses(RISING_THROUGH_LOWER_CLEAR, { formingClose });
  const completed = completedBars10mAsOf(bars, SNAPSHOT_TIME);
  assert.equal(completed.length, RISING_THROUGH_LOWER_CLEAR.length);
  assert.equal(completed.at(-1).close, 7058);
  assert.equal(resolveApproachSide(nearZoneGeometry(LOWER), completed), "BELOW");
  const r = resolveEngine26NearZone({ zones: [LOWER], currentPrice: 7058, bars10m: bars, snapshotTime: SNAPSHOT_TIME });
  assert.equal(r.contact, null);

  // A bar flagged completed:true but closing after the snapshot is not used.
  const lateBar = { ...bars.at(-1), completed: true };
  const withLate = [...bars.slice(0, -1), lateBar];
  assert.equal(completedBars10mAsOf(withLate, SNAPSHOT_TIME).length, RISING_THROUGH_LOWER_CLEAR.length);

  // Same input with an extra future bar: identical result.
  const future = [...bars, { time: bars.at(-1).time + 600, open: formingClose, high: formingClose + 10, low: formingClose - 1, close: formingClose + 10, completed: true }];
  assert.deepEqual(
    resolveEngine26NearZone({ zones: [LOWER], currentPrice: 7058, bars10m: future, snapshotTime: SNAPSHOT_TIME }).contact,
    null
  );
});

test("swing direction uses completed bars and confirms over two reads", () => {
  const down = completedBars10mAsOf(barsFromCloses(DESCENDING_ONTO_LOWER), SNAPSHOT_TIME);
  assert.equal(resolveSwingDirection(down), "DOWN");
  const r = resolveEngine26NearZone({ zones: [LOWER, UPPER], currentPrice: 7075, bars10m: barsFromCloses(DESCENDING_ONTO_LOWER.slice(0, 7)), snapshotTime: SNAPSHOT_TIME });
  assert.equal(r.swingConfirmed, true);
  assert.equal(r.approachZone.zoneId, "LOWER");
  // One down bar after a rise: not confirmed, no approach zone.
  const flip = resolveEngine26NearZone({ zones: [LOWER, UPPER], currentPrice: 7075, bars10m: barsFromCloses([7060, 7064, 7068, 7072, 7076, 7080, 7066]), snapshotTime: SNAPSHOT_TIME });
  assert.equal(flip.swingConfirmed, false);
  assert.equal(flip.approachZone, null);
});

test("hysteresis: overlapping bands keep the previous zone; else swing direction", () => {
  // Two zones with a 6-point gap: both bands cover the middle.
  const A = { lo: 7000, hi: 7040, zoneId: "A" }; // band 6
  const B = { lo: 7046, hi: 7086, zoneId: "B" }; // band 6
  // Price 7043: 3 above A (LONG band) and 3 below B (SHORT band).
  // Approach side needs a close above A's band and below B's band: use
  // closes that came from above B's band... then A approach=ABOVE, B=ABOVE (far).
  // So build a case where both are valid: A approached from above (last
  // clear close > 7046 is inside B, skipped for A? no: A only skips 6994..7046).
  const bars = barsFromCloses([7020, 7030, 7038, 7050, 7044, 7043]);
  // For A: last close outside [6994, 7046] is 7050 -> ABOVE (LONG valid).
  // For B: last close outside [7040, 7092] is 7038 -> BELOW (SHORT valid).
  const base = { zones: [A, B], currentPrice: 7043, bars10m: bars, snapshotTime: SNAPSHOT_TIME };
  assert.equal(resolveEngine26NearZone({ ...base, previousZoneId: "B" }).contact.zoneId, "B");
  assert.equal(resolveEngine26NearZone({ ...base, previousZoneId: "A" }).contact.zoneId, "A");
  const fresh = resolveEngine26NearZone(base);
  assert.ok(["A", "B"].includes(fresh.contact.zoneId));
  // Repeated cycles with the previous selection fed back never flip.
  let prev = fresh.contact.zoneId;
  for (let i = 0; i < 5; i += 1) {
    const r = resolveEngine26NearZone({ ...base, previousZoneId: prev });
    assert.equal(r.contact.zoneId, prev);
    prev = r.contact.zoneId;
  }
});

test("Dec 1-2 shape: previous SHORT child at the upper zone, price in the lower zone's band", () => {
  const off = run("band-above-lower-previous-short-upper", false);
  assert.equal(off.engine26LocationCandidate.entryZoneLow, 7095); // today's behaviour
  assert.equal(off.engine26ReactionHandoff.direction, "SHORT");

  const on = run("band-above-lower-previous-short-upper", true);
  const c = on.engine26LocationCandidate;
  const h = on.engine26ReactionHandoff;
  assert.equal(c.entryZoneLow, 7000);
  assert.equal(c.entryZoneHigh, 7053.25);
  assert.equal(c.status, "INSIDE_LOCATION");
  assert.equal(c.active, true);
  assert.equal(c.directionBias, "LONG");
  assert.equal(c.directionSource, "ENGINE26_NEAR_ZONE_V1_APPROACH");
  assert.equal(c.nearZone, true);
  assert.equal(c.bandPoints, round2(bandOf(LOWER)));
  assert.equal(c.distanceToEdgePoints, 5.25);
  assert.equal(c.nearZoneV1.zoneChanged, true);
  assert.equal(c.nearZoneV1.previousZoneId, off.engine26LocationCandidate.zoneId);
  assert.equal(c.nearZoneV1.selectionRule, "NEAR_ZONE_BAND_CONTACT");
  assert.equal(h.direction, "LONG");
  assert.equal(h.status, "ACTIVE_DIRECTIONAL_EVALUATION");
  assert.equal(h.authorizeEngine3Evaluation, true);
  assert.equal(h.nearZone, true);
  assert.equal(h.bandPoints, round2(bandOf(LOWER)));
  assert.equal(h.distanceToEdgePoints, 5.25);
  // Stops/targets keep the real zone lines (no band in the boundaries).
  assert.equal(c.locationInvalidationBoundary, 6999.75);
  assert.equal(c.entryZone.low ?? c.entryZone.lo, 7000);
  assert.equal(c.entryZone.high ?? c.entryZone.hi, 7053.25);
});

test("SHORT approach below a zone wakes with SHORT handoff", () => {
  const on = run("band-below-upper", true);
  assert.equal(on.engine26LocationCandidate.status, "INSIDE_LOCATION");
  assert.equal(on.engine26LocationCandidate.directionBias, "SHORT");
  assert.equal(on.engine26LocationCandidate.locationInvalidationBoundary, 7120.25);
  assert.equal(on.engine26ReactionHandoff.direction, "SHORT");
  assert.equal(on.engine26ReactionHandoff.nearZone, true);
});

test("outside the band, far side, and open trade: no near-zone wake-up", () => {
  // One tick beyond LOWER's §8 band (approach ABOVE).
  const beyond = { currentPrice: longBeyond(LOWER) };
  const outside = run("just-outside-band", true, beyond).engine26LocationCandidate;
  assert.equal(outside.nearZone, false);
  assert.notEqual(outside.status, "INSIDE_LOCATION");
  assert.equal(outside.distanceToEdgePoints, round2(longBeyond(LOWER) - LOWER.hi));

  const farBars = { bars10m: barsFromCloses(RISING_THROUGH_LOWER_CLEAR) };
  const far = run("far-side-above-lower", true, farBars).engine26LocationCandidate;
  assert.equal(far.nearZone, false);
  assert.equal(far.status, run("far-side-above-lower", false, farBars).engine26LocationCandidate.status);

  const open = run("open-trade-on-previous-short", true).engine26LocationCandidate;
  assert.equal(open.entryZoneLow, 7095); // open trade's child is kept
  assert.equal(open.directionBias, "SHORT");
  assert.equal(open.nearZone, false);
  assert.equal(open.nearZoneV1.blockedByOpenTrade, true);
});

test("between zones with a confirmed down swing: nearest zone below is the candidate", () => {
  const off = run("between-zones", false).engine26LocationCandidate;
  const on = run("between-zones", true).engine26LocationCandidate;
  assert.equal(off.entryZoneLow, 7095);
  assert.equal(on.entryZoneLow, 7000);
  assert.equal(on.nearZone, false);
  assert.equal(on.directionBias, "NEUTRAL");
  assert.equal(on.nearZoneV1.selectionRule, "NEAREST_ZONE_IN_CONFIRMED_SWING_DIRECTION");
});

test("flag ON never edits the owner zones file", () => {
  const before = fs.readFileSync(OWNER_ZONES_FILE);
  const beforeStat = fs.statSync(OWNER_ZONES_FILE).mtimeMs;
  const input = scenario("band-above-lower-no-previous");
  delete input.manualZonesFilePath; // read the real owner file (read-only)
  buildEngine26A({ ...input, nearZoneV1Enabled: true, persistMemory: false });
  const after = fs.readFileSync(OWNER_ZONES_FILE);
  assert.equal(Buffer.compare(before, after), 0);
  assert.equal(fs.statSync(OWNER_ZONES_FILE).mtimeMs, beforeStat);
  const src = fs.readFileSync(path.join(HERE, "..", "logic", "engine26", "engine26NearZoneV1.js"), "utf8");
  assert.equal(/writeFile|appendFile|createWriteStream|unlink|rename/.test(src), false);
});

test("next cycles: the near-zone LONG child is kept inside the zone and after leaving the band", () => {
  const first = run("band-above-lower-previous-short-upper", true).engine26LocationCandidate;
  assert.equal(first.directionBias, "LONG");

  const insideNext = buildEngine26A({
    ...scenario("band-above-lower-no-previous"),
    currentPrice: 7050,
    previousLocationCandidate: first,
    nearZoneV1Enabled: true,
  }).engine26LocationCandidate;
  assert.equal(insideNext.zoneId, first.zoneId);
  assert.equal(insideNext.directionBias, "LONG");
  assert.equal(insideNext.status, "INSIDE_LOCATION");
  assert.equal(insideNext.nearZone, false);

  const leftBand = buildEngine26A({
    ...scenario("band-above-lower-no-previous"),
    currentPrice: 7066,
    previousLocationCandidate: first,
    nearZoneV1Enabled: true,
  }).engine26LocationCandidate;
  assert.equal(leftBand.nearZone, false);
  assert.notEqual(leftBand.status, "INSIDE_LOCATION");
  assert.equal(leftBand.zoneId, first.zoneId); // existing child lifecycle
});

// Sentinel review of #505 (finding 1): an open Strategy 1 PAPER trade on the
// selected zone keeps its direction; the near-zone rule must not override it.
test("open PAPER trade on the selected zone: flag ON does not override the direction", () => {
  const sentinelInput = {
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    timeframe: "10m",
    manualZonesFilePath: path.join(HERE, "fixtures", "es-smz-manual-zones-strategy1.txt"),
    currentPrice: 7502,
    snapshotTime: "2026-07-28T18:20:00.000Z",
    engine22WaveStrategy: {
      currentLifecycleState: { key: "MINUTE_ROTATION_WATCH", direction: "DOWN" },
      waveOpportunity: { setupType: "MINUTE_ROTATION_WATCH", direction: "DOWN" },
      degreeStates: {
        minute: { stage: "C_COMPLETION_WATCH", direction: "DOWN" },
        subminute: { stage: "TACTICAL_ROTATION_WATCH", direction: "NEUTRAL" },
      },
    },
    ema10Posture: { posture: "BULLISH", ema10: 7498, currentPrice: 7502 },
    bars10m: [
      { time: "2026-07-28T17:30:00.000Z", open: 7502, high: 7520, low: 7501, close: 7510, completed: true },
      { time: "2026-07-28T17:40:00.000Z", open: 7510, high: 7512, low: 7498, close: 7502, completed: true },
      { time: "2026-07-28T17:50:00.000Z", open: 7502, high: 7505, low: 7494, close: 7498, completed: true },
    ],
    memoryFilePath: MEMORY,
    persistMemory: false,
  };

  const off = buildEngine26A({ ...sentinelInput, nearZoneV1Enabled: false }).engine26LocationCandidate;
  assert.equal(off.entryZoneLow, 7504);
  assert.equal(off.entryZoneHigh, 7518.25);
  assert.equal(off.directionBias, "NEUTRAL");

  // Without an open trade the near-zone rule applies (SHORT approach).
  const onNoTrade = buildEngine26A({ ...sentinelInput, nearZoneV1Enabled: true }).engine26LocationCandidate;
  assert.equal(onNoTrade.directionBias, "SHORT");

  const openTrade = {
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    status: "OPEN",
    accountMode: "PAPER",
    zoneId: off.zoneId,
  };
  const on = buildEngine26A({ ...sentinelInput, openPaperTrades: [openTrade], nearZoneV1Enabled: true });
  const c = on.engine26LocationCandidate;
  assert.equal(c.entryZoneLow, 7504);
  assert.notEqual(c.directionBias, "SHORT");
  assert.equal(c.directionBias, off.directionBias);
  assert.equal(c.nearZoneV1.directionApplied, false);
  assert.equal(c.nearZoneV1.blockedByOpenTrade, true);
  assert.equal(c.nearZone, false);
  assert.notEqual(c.status, "INSIDE_LOCATION");
  assert.notEqual(on.engine26ReactionHandoff.direction, "SHORT");
});

// Sentinel finding 4: tie-break also matches the previous candidate's own
// (old-basis) zoneId kept across a rollover.
test("hysteresis tie-break accepts a list of previous zone ids (rollover basis)", () => {
  const A = { lo: 7000, hi: 7040, zoneId: "A-NEW-BASIS" };
  const B = { lo: 7046, hi: 7086, zoneId: "B-NEW-BASIS" };
  const bars = barsFromCloses([7020, 7030, 7038, 7050, 7044, 7043]);
  const base = { zones: [A, B], currentPrice: 7043, bars10m: bars, snapshotTime: SNAPSHOT_TIME };
  assert.equal(resolveEngine26NearZone({ ...base, previousZoneId: ["B-OLD-BASIS", "B-NEW-BASIS"] }).contact.zoneId, "B-NEW-BASIS");
  assert.equal(resolveEngine26NearZone({ ...base, previousZoneId: ["A-OLD-BASIS", "A-NEW-BASIS"] }).contact.zoneId, "A-NEW-BASIS");
  // An old-basis id alone does not match: falls back to swing / nearest rule.
  const fallback = resolveEngine26NearZone({ ...base, previousZoneId: ["B-OLD-BASIS"] });
  assert.ok(["ENGINE26_NEAR_ZONE_V1_SWING_DIRECTION", "ENGINE26_NEAR_ZONE_V1_NEAREST_IN_BAND"].some((r) => fallback.reasonCodes.includes(r)));
});
