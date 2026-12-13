// Engine 29 Step 2 (#792) — v2 live 10m lane (shadow) + single squeeze verdict.
// Synthetic data only.

import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEngine29LiveTenMinuteV2, completedTenMinuteBars, deriveWorkingDirection, buildEngine29SqueezeVerdictV2,
  ENGINE29_V2_LIVE_STATES as S,
} from "../logic/engine29/v2/buildLiveTenMinuteV2.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildSyntheticSession, runGoldenSession } from "../qa/engine29Step0/goldenScenario.js";

const MIN = 60 * 1000;
const T0 = Date.parse("2026-12-08T15:00:00Z");

// closes -> completed 10m bars; `now` is just after the last bar completes.
function series(closes, { forming = null } = {}) {
  const bars = closes.map((c, i) => ({ time: T0 + i * 10 * MIN, open: c, high: c + 0.5, low: c - 0.5, close: c }));
  if (forming !== null) bars.push({ time: T0 + closes.length * 10 * MIN, open: forming, high: forming, low: forming, close: forming });
  return { bars, now: T0 + closes.length * 10 * MIN + 3 * MIN };
}

test("v2: the forming 10m bar is ignored (completed bars only)", () => {
  const { bars, now } = series([7000, 7000.5, 7000.25, 7000.5, 7000.25, 7000.5], { forming: 7030 });
  assert.equal(completedTenMinuteBars(bars, now).length, 6);
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now });
  assert.equal(v.completedBarsOnly, true);
  assert.notEqual(v.state, S.UP_IMPULSE, "a +30 pt forming bar must not create an impulse");
  assert.equal(v.latestCompletedBarTime, new Date(T0 + 5 * 10 * MIN).toISOString());
});

test("v2: quiet tape → NO_MATERIAL_MOVE (no named squeeze/fade label)", () => {
  // Wide-ish non-overlapping noise below materiality so consolidation does not fire.
  const { bars, now } = series([7000, 7001, 7000, 7001, 7000, 7001, 7000.5]);
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now });
  assert.ok([S.NO_MATERIAL_MOVE, S.CONSOLIDATING].includes(v.state), v.state);
  assert.equal(v.direction, null);
  assert.equal(v.metrics.material10m, false);
});

test("v2: one opposite material 10m bar is a PULLBACK, not a flip", () => {
  const { bars, now } = series([7000, 7004, 7008, 7012, 7016, 7020, 7017]); // up run, then -3 pts (>0.03%)
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now });
  assert.equal(v.direction, "UP");
  assert.equal(v.state, S.PULLBACK_IN_UP);
});

test("v2: a material 20-minute move the other way flips the direction", () => {
  const { bars, now } = series([7000, 7004, 7008, 7012, 7016, 7020, 7017, 7012]); // -8 pts over 20m (>0.05%)
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now });
  assert.equal(v.direction, "DOWN");
  assert.equal(v.state, S.DOWN_IMPULSE);
  assert.equal(v.metrics.directionFlipsLast2h, 1);
});

test("v2: tight overlapping range → CONSOLIDATING (reuses v1 detector)", () => {
  const closes = [7000, 7006, 7012, 7018, 7024, 7030, 7030.5, 7030.25, 7030.5, 7030.25, 7030.5, 7030.25];
  const { bars, now } = series(closes);
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now, parent: { active: true, direction: "UP" } });
  assert.equal(v.state, S.CONSOLIDATING);
  assert.equal(v.consolidation.active, true);
});

test("v2: fewer than 4 completed bars → UNAVAILABLE, never a guessed state", () => {
  const { bars, now } = series([7000, 7010, 7020]);
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now });
  assert.equal(v.state, S.UNAVAILABLE);
  assert.equal(v.direction, null);
});

test("v2: relation to the 30m Parent is reported, Parent is never changed", () => {
  const { bars, now } = series([7000, 7004, 7008, 7012, 7016, 7020]);
  const parent = Object.freeze({ active: true, direction: "DOWN" });
  const v = buildEngine29LiveTenMinuteV2({ esBars: bars, now, parent });
  assert.equal(v.relationToParent, "AGAINST_PARENT");
  assert.deepEqual(parent, { active: true, direction: "DOWN" });
  assert.equal(buildEngine29LiveTenMinuteV2({ esBars: bars, now }).relationToParent, "NO_PARENT");
});

test("v2: stateless and deterministic (replay-safe)", () => {
  const { bars, now } = series([7000, 7004, 7008, 7012, 7016, 7020, 7017, 7012]);
  const a = buildEngine29LiveTenMinuteV2({ esBars: bars, now });
  buildEngine29LiveTenMinuteV2({ esBars: series([7000, 6990, 6980, 6970, 6960]).bars, now });
  const b = buildEngine29LiveTenMinuteV2({ esBars: [...bars].reverse(), now });
  assert.deepEqual(a, b);
});

test("v2 vs v1 on the golden synthetic session: fewer direction flips, quiet when nothing is material", () => {
  const golden = runGoldenSession();
  const es = buildSyntheticSession({ seed: golden.seed });
  const flips = (dirs) => { let n = 0; let last = null; for (const d of dirs) { if (d === "UP" || d === "DOWN") { if (last && d !== last) n += 1; last = d; } } return n; };
  const v1Dirs = golden.steps.map((s) => s.live.direction);
  const v2 = golden.steps.map((s) => buildEngine29LiveTenMinuteV2({ esBars: es, now: Date.parse(s.now) }));
  assert.ok(flips(v2.map((x) => x.direction)) <= flips(v1Dirs), `v2 ${flips(v2.map((x) => x.direction))} vs v1 ${flips(v1Dirs)}`);
  for (const x of v2) {
    if (!x.metrics) continue;
    if (!x.metrics.material10m && !x.metrics.material20m) {
      assert.ok([S.NO_MATERIAL_MOVE, S.UP_HOLDING, S.DOWN_HOLDING, S.CONSOLIDATING].includes(x.state), x.state);
    }
  }
});

test("single squeeze verdict = Squeeze v2; legacy character only as a diagnostic", () => {
  const v = buildEngine29SqueezeVerdictV2({
    squeezeCampaign: { state: "NO_ACTIVE_SQUEEZE", direction: null, counterToParent: false, dataDegraded: false },
    legacyCharacter: { type: "POSSIBLE_SQUEEZE", squeeze: { direction: "UP" } },
  });
  assert.equal(v.source, "SQUEEZE_V2");
  assert.equal(v.state, "NO_ACTIVE_SQUEEZE");
  assert.equal(v.legacyDiagnostic.type, "POSSIBLE_SQUEEZE");
  assert.equal(buildEngine29SqueezeVerdictV2().state, "NO_ACTIVE_SQUEEZE");
});

test("integration: output carries marketCharacter.vnext.liveTenMinute in shadow; v1 live lane untouched", async () => {
  const { bars, now } = series([7000, 7004, 7008, 7012, 7016, 7020]);
  const out = await buildEngine29CrossMarketStress({
    now,
    marketDataBundle: { symbols: {}, summary: {} },
    structureBundle: { symbols: {} },
    groupBundle: { groups: {}, summary: {} },
    moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT" }, esLiveMonitor: { bars } },
    engine25Participation: { available: false },
    deps: { buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP" }), readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }) },
  });
  assert.equal(out.marketCharacter.vnext.shadowOnly, true);
  assert.equal(out.marketCharacter.vnext.liveTenMinute.schema, "engine29.vnext.liveTenMinute.v1");
  assert.equal(out.marketCharacter.vnext.liveTenMinute.state, S.UP_IMPULSE);
  assert.ok(out.liveMonitor && "state" in out.liveMonitor, "v1 live monitor still built");
  assert.equal(out.downstreamContext, undefined, "downstreamContext.v1 is built by the job, unchanged");
});
