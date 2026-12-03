// Engine 22 wave-read inputs: live Engine 26 active zone + owner confluence rule (2026-12-01):
// a Fib level within 3 points of the zone midline is flagged HIGH_CONFLUENCE. Research only. Synthetic data.
import test from "node:test";
import assert from "node:assert/strict";
import {extractWaveReadState, buildWaveReadInputsResponse, HIGH_CONFLUENCE_POINTS} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";

const NOW = Date.parse("2026-12-01T22:00:00Z");
const lv = (prices, prefix, extra = {}) => prices.map((price, i) => ({key: `${prefix}${i}`, ratio: 0.5, price, status: "WATCH", ...extra}));
// cwKey: strategy holding the wave strategy; the Engine 26 candidate always sits under intraday_scalp@10m
// (when cwKey differs, the zone must come from the same STRATEGY_ID fallback as the contract section).
function snap({active = true, cwKey = "intraday_scalp@10m", location = {lo: 7380, hi: 7400, mid: 7390, type: "NEGOTIATED", timeframe: "10m", relation: "INSIDE", distancePoints: 0,
  displayFuturesContractCode: "ESZ26", sourceFuturesContractCode: "ESZ26", priceSource: "ES_CONTINUOUS"}, candidate = true} = {}) {
  const cwStrategy = {engine22WaveStrategy: {currentWavelength: {currentPrice: 7392, ownerNov29LowerDegree: {
    micro: {activeWave: "W3", direction: "UP", stage: "W3_UP_DEVELOPING", levels: lv([7141.5, 7391.25, 7398, 7654.5], "e"),
      retracementLevels: lv([7216.25, 7155.5], "r")},
    submicro: {activeWave: "W3", direction: "UP", stage: "W3_UP_DEVELOPING", levels: lv([7351.5, 7387, 7393, 7430.75], "e")},
  }}}};
  const e26 = candidate ? {engine26LocationCandidate: {active, status: active ? "ACTIVE" : "WAITING_FOR_LOCATION", zoneId: "z-7380-7400", location}} : {};
  const strategies = cwKey === "intraday_scalp@10m" ? {"intraday_scalp@10m": {...cwStrategy, ...e26}} : {[cwKey]: cwStrategy, "intraday_scalp@10m": e26};
  return {ok: true, symbol: "ES", now: new Date(NOW).toISOString(), emaPosture: {tenMinute: {bars: []}}, strategies};
}
const read = s => buildWaveReadInputsResponse(extractWaveReadState({snapshot: s, ownerAnchors: null}), {nowMs: NOW + 60000, since: "2026-12-01T21:00:00Z"});

test("publishes the live Engine 26 zone (low / high / midline / contract) and flags Fib levels within 3 pts of the midline", () => {
  const r = read(snap());
  const z = r.engine26Zone;
  assert.equal(HIGH_CONFLUENCE_POINTS, 3);
  assert.deepEqual([z.status, z.active, z.candidateStatus, z.zoneId, z.low, z.high, z.midline, z.midlineSource],
    ["OK", true, "ACTIVE", "z-7380-7400", 7380, 7400, 7390, "ENGINE26_MID"]);
  assert.deepEqual(z.contract, {display: "ESZ26", source: "ESZ26", basis: "ENGINE26_LOCATION_CONTRACT", priceSource: "ES_CONTINUOUS"});
  // 7391.25 (1.25), 7387 (3.00 = edge, counts), 7393 (3.00), not 7398 (8.00) or 7393.25.
  assert.ok(z.confluence.every(c => c.zoneActive === true && c.candidateStatus === "ACTIVE"));
  assert.deepEqual(z.confluence.map(c => [c.degree, c.key, c.price, c.distanceToMidline, c.flag]), [
    ["micro", "e1", 7391.25, 1.25, "HIGH_CONFLUENCE"], ["submicro", "e1", 7387, 3, "HIGH_CONFLUENCE"], ["submicro", "e2", 7393, 3, "HIGH_CONFLUENCE"]]);
  assert.equal(r.fibLevels.micro.levels.find(l => l.price === 7391.25).confluence, "HIGH_CONFLUENCE");
  assert.equal(r.fibLevels.micro.levels.find(l => l.price === 7398).confluence, undefined);
  assert.deepEqual([z.researchOnly, z.noExecution, z.noPermissionCreated, r.noPermissionCreated], [true, true, true, true]);
});

test("retracement map levels count too; midline missing or outside the zone -> computed from low/high", () => {
  const r = read(snap({location: {lo: 7210, hi: 7225}}));
  assert.deepEqual([r.engine26Zone.midline, r.engine26Zone.midlineSource], [7217.5, "COMPUTED_LOW_HIGH_AVERAGE"]);
  // Both maps are scanned (retracementLevels published by A12 #492).
  assert.ok(Array.isArray(r.fibLevels.micro.retracementLevels));
  assert.deepEqual(r.engine26Zone.confluence.map(c => [c.map, c.price]), [["retracementLevels", 7216.25]]);
  assert.equal(read(snap({location: {lo: 7380, hi: 7400, mid: 7500}})).engine26Zone.midline, 7390);
  assert.equal(read(snap({location: {lo: 7400, hi: 7380, mid: 7390}})).engine26Zone.low, 7380); // bounds normalized
});

test("fails soft: no candidate, no location, missing bounds -> UNAVAILABLE with a reason; never throws", () => {
  assert.deepEqual(read(snap({candidate: false})).engine26Zone, {status: "UNAVAILABLE", reason: "ENGINE26_CANDIDATE_NOT_IN_SNAPSHOT"});
  assert.equal(read(snap({location: null})).engine26Zone.reason, "ENGINE26_NO_LOCATION_ZONE");
  assert.equal(read(snap({location: {lo: null, hi: 7400}})).engine26Zone.reason, "ENGINE26_ZONE_BOUNDS_MISSING");
  const r = read(snap({candidate: false}));
  assert.equal(r.status, "OK");
  assert.ok(r.fibLevels.micro.levels.every(l => l.confluence === undefined));
});

test("re-review: no HIGH_CONFLUENCE flags against an inactive zone (zone still published); STRATEGY_ID fallback", () => {
  const off = read(snap({active: false}));
  assert.deepEqual([off.engine26Zone.status, off.engine26Zone.active, off.engine26Zone.candidateStatus, off.engine26Zone.midline],
    ["OK", false, "WAITING_FOR_LOCATION", 7390]);
  assert.deepEqual(off.engine26Zone.confluence, []);
  assert.ok(off.fibLevels.micro.levels.every(l => l.confluence === undefined));
  // The wave strategy under another id: the zone still comes from intraday_scalp@10m, like the contract section.
  const fb = read(snap({cwKey: "other@5m"}));
  assert.deepEqual([fb.strategyId, fb.engine26Zone.status, fb.engine26Zone.zoneId, fb.contract.zoneContractCrossRef.code], ["other@5m", "OK", "z-7380-7400", "ESZ26"]);
});
