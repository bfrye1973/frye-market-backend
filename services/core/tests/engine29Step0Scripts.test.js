// Engine 29 Step 0 (#792) — tests for the read-only Step 0 scripts.
// Synthetic contexts only.

import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { extractCohorts, readReceiptDir } from "../qa/engine29Step0/extractReplayCohorts.js";
import { classify, scanText } from "../qa/engine29Step0/inventoryDependencies.js";

const MIN = 60 * 1000;
// Tue 2026-12-08 15:00Z = 10:00 ET, ES Globex open.
const T0 = Date.parse("2026-12-08T15:00:00Z");

function ctx(i, { parent = "NO_ACTIVE_MOVE", dir = null, live = "MONITORING", liveDir = "FLAT",
  notMaterial = false, squeeze = "NO_ACTIVE_SQUEEZE", trap = "NO_ACTIVE_TRAP", degraded = true, minutes = 3 } = {}) {
  return {
    schema: "engine29.downstreamContext.v1",
    timestamp: new Date(T0 + i * minutes * MIN).toISOString(),
    dataDegraded: degraded,
    degradedGroups: degraded ? ["ratesDuration"] : [],
    engine26ZoneId: trap === "NO_ACTIVE_TRAP" ? null : "Z1",
    lanes: {
      parentMove: { state: parent, direction: dir, parent: { reason: "R" }, dataDegraded: false },
      liveTenMinute: { state: live, direction: liveDir, dataDegraded: false,
        reasonCodes: notMaterial ? ["ES_10M_MOVE_NOT_MATERIAL"] : [] },
      squeeze: { campaign: { state: squeeze, direction: null }, dataDegraded: false },
      liquidity: { state: "NO_LIQUIDITY_EVENT", dataDegraded: false },
      trap: { state: trap, side: "NONE", dataDegraded: false },
      ratesDuration: { dataDegraded: degraded },
    },
  };
}

test("step0 cohorts: transitions, flips, health and coverage from recorded contexts only", () => {
  const contexts = [
    ctx(0),
    ctx(1, { parent: "UPSIDE_MOVE_ACTIVE", dir: "UP", liveDir: "UP" }),
    ctx(2, { parent: "UPSIDE_MOVE_ACTIVE", dir: "UP", liveDir: "DOWN", notMaterial: true }),
    ctx(3, { parent: "UPSIDE_MOVE_ACTIVE", dir: "UP", liveDir: "UP", squeeze: "SQUEEZE_WATCH" }),
    ctx(10, { parent: "DOWNSIDE_MOVE_ACTIVE", dir: "DOWN", liveDir: "DOWN", trap: "REJECTION" }), // 21-minute gap
    { schema: "something.else", timestamp: new Date(T0).toISOString() },
    null,
  ];
  const r = extractCohorts(contexts);
  assert.equal(r.contextsRead, 7);
  assert.equal(r.contextsRejected, 2);
  assert.equal(r.days.length, 1);
  const d = r.days[0];
  assert.deepEqual(d.parentTransitions.map((t) => t.state), ["NO_ACTIVE_MOVE", "UPSIDE_MOVE_ACTIVE", "DOWNSIDE_MOVE_ACTIVE"]);
  assert.equal(d.live.directionFlips, 3);
  assert.equal(d.live.notMaterialShare, 0.2);
  assert.equal(d.squeezeTransitions.length, 3);
  assert.equal(d.trapTransitions.at(-1).zoneId, "Z1");
  assert.equal(d.health.globalDataDegradedShare, 1);
  assert.equal(d.health.degradedGroups.ratesDuration, 5);
  assert.equal(d.coverage.status, "PARTIAL");
  assert.equal(d.coverage.globexGapsOver10m[0].minutes, 21);
});

test("step0 cohorts: unordered input is sorted; empty input yields no days", () => {
  const r = extractCohorts([ctx(2, { parent: "UPSIDE_MOVE_ACTIVE", dir: "UP" }), ctx(0), ctx(1)]);
  assert.equal(r.days[0].coverage.first, ctx(0).timestamp);
  assert.equal(r.days[0].coverage.status, "CONTINUOUS");
  assert.deepEqual(extractCohorts([]).days, []);
});

test("step0 cohorts: receipt directory reader is read-only and date-bounded", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e29receipts-"));
  for (const day of ["2026-12-07", "2026-12-08"]) {
    fs.mkdirSync(path.join(root, day));
    fs.writeFileSync(path.join(root, day, "a.json"), JSON.stringify(ctx(0)));
  }
  fs.writeFileSync(path.join(root, "2026-12-08", "bad.json"), "{not json");
  const before = fs.readdirSync(path.join(root, "2026-12-08")).sort();
  const got = readReceiptDir(root, { from: "2026-12-08", to: "2026-12-08" });
  assert.equal(got.length, 2);
  assert.equal(got.filter(Boolean).length, 1);
  assert.deepEqual(fs.readdirSync(path.join(root, "2026-12-08")).sort(), before);
  assert.deepEqual(readReceiptDir(path.join(root, "missing")), []);
});

test("step0 inventory: field, file and import detection", () => {
  const src = `import { x } from "../logic/engine29/downstreamContext.js";
    const a = engine29?.marketCharacter?.move?.parent;
    const b = e29.lanes.thirtyMinute.state;
    fs.readFileSync("engine29-cross-market-stress.json");`;
  const s = scanText(src);
  assert.deepEqual(s.imports, ["../logic/engine29/downstreamContext.js"]);
  assert.ok(s.fields.includes("engine29.marketCharacter.move.parent"));
  assert.ok(s.fields.includes("e29.lanes.thirtyMinute.state"));
  assert.deepEqual(s.files, ["engine29-cross-market-stress.json"]);
  assert.equal(classify("services/core/tests/x.test.js"), "TEST");
  assert.equal(classify("services/core/logic/engine29/a.js"), "ENGINE29_INTERNAL");
  assert.equal(classify("src/pages/engine29/A.jsx"), "FRONTEND");
  assert.equal(classify("services/core/jobs/buildStrategySnapshot.js"), "CONSUMER");
});

test("step0 cohorts: sampled reads are labelled SAMPLED and do not claim gaps", () => {
  const r = extractCohorts([ctx(0), ctx(10)], { sampleStride: 30 });
  assert.equal(r.days[0].coverage.status, "SAMPLED_EVERY_30_SNAPSHOTS");
  assert.equal(r.days[0].coverage.globexGapsOver10m, null);
  assert.equal(r.transitionTimesExact, false);
});
