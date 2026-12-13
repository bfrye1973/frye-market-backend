// Engine 26A visit continuity v2 (issue #771; switch ENGINE26_VISIT_CONTINUITY_V2, default OFF).
// A visit never restarts while price stays in the zone or its buffer, including
// after a server restart. Synthetic zones and bars only.
//
// Zone A 7010-7053.25 (tests/fixtures/es-smz-manual-zones-location-v3.txt).

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveEngine26ALocation, isEngine26VisitContinuityV2Enabled } from "../logic/engine26/engine26ALocation.js";
import { readEngine26ManualImbalanceZones } from "../logic/engine26/readManualImbalanceZones.js";
import {
  readEngine26VisitStore,
  writeEngine26VisitStore,
  pickPreviousLocation,
  engine26VisitStorePath,
} from "../logic/engine26/engine26VisitStore.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ZONES = readEngine26ManualImbalanceZones({
  filePath: path.join(HERE, "fixtures", "es-smz-manual-zones-location-v3.txt"),
}).negotiatedZones;
const TEN = 600_000;
const T0 = Date.parse("2026-12-03T14:00:00.000Z");

const bars = (closes) =>
  closes.map((c, i) => ({ time: (T0 + i * TEN) / 1000, open: c, high: c + 0.5, low: c - 0.5, close: c, completed: true }));
const at = (n, min = 1) => new Date(T0 + n * TEN + min * 60_000).toISOString();

function run({ closes, price, n, min = 1, prev = null, v2 = true, b }) {
  const bb = b ?? bars(closes);
  return resolveEngine26ALocation({
    negotiatedZones: ZONES,
    currentPrice: price,
    bars10m: bb,
    snapshotTime: at(n ?? bb.length, min),
    previousLocation: prev,
    visitContinuityV2: v2,
  });
}
const zA = (loc) => loc.zones.find((z) => z.lo === 7010);
const AWAY = 7100; // far above zone A and its buffer
const IN = 7040;

test("switch is OFF by default and reads common yes values", () => {
  assert.equal(isEngine26VisitContinuityV2Enabled({}), false);
  assert.equal(isEngine26VisitContinuityV2Enabled({ ENGINE26_VISIT_CONTINUITY_V2: "no" }), false);
  for (const v of ["1", "yes", "TRUE", "on"]) assert.equal(isEngine26VisitContinuityV2Enabled({ ENGINE26_VISIT_CONTINUITY_V2: v }), true);
});

test("issue #771: a cycle that lost the zone does not mint a new visit (old code does)", () => {
  const closes = [AWAY, IN, IN, IN];
  const c1 = run({ closes, price: IN, v2: true });
  const start = zA(c1).visitStartedAt;
  assert.equal(start, new Date(T0 + TEN).toISOString()); // first touching completed bar
  // A fresh previous cycle that does NOT list zone A (crash / odd builder cycle).
  const odd = { ...c1, zones: c1.zones.filter((z) => z.lo !== 7010) };
  const oldNext = run({ closes, price: IN, min: 5, prev: odd, v2: false });
  const newNext = run({ closes, price: IN, min: 5, prev: odd, v2: true });
  assert.notEqual(zA(oldNext).visitId, zA(c1).visitId, "old code restarts (the bug)");
  assert.ok(oldNext.reasonCodes.includes("ENGINE26A_REENTRY_SAME_BAR_NEW_VISIT"));
  assert.equal(zA(newNext).visitId, zA(c1).visitId, "v2 keeps the same visit");
  assert.equal(zA(newNext).visitStartedAt, start);
});

test("server restart (no previous at all): visit identity comes back the same from the bars", () => {
  const closes = [AWAY, IN, IN, IN];
  const before = run({ closes, price: IN });
  const afterRestart = run({ closes: [...closes, IN], price: IN, prev: null });
  assert.equal(zA(afterRestart).visitId, zA(before).visitId);
});

test("continuing visit keeps its start even when the bars would say an earlier one", () => {
  const closes = [AWAY, IN, IN, IN];
  const c1 = run({ closes, price: IN });
  const later = new Date(T0 + 2 * TEN + 3 * 60_000).toISOString(); // odd, later start from old code
  const prev = { ...c1, zones: c1.zones.map((z) => (z.lo === 7010 ? { ...z, visitStartedAt: later } : z)) };
  const next = run({ closes, price: IN, min: 5, prev });
  assert.equal(zA(next).visitStartedAt, later);
});

test("missing price or missing bars: previous location is held, visit not ended", () => {
  const closes = [AWAY, IN, IN, IN];
  const c1 = run({ closes, price: IN });
  const noPrice = run({ closes, price: null, min: 3, prev: c1 });
  assert.equal(noPrice.heldFromPrevious, true);
  assert.ok(noPrice.reasonCodes.includes("ENGINE26A_INPUT_MISSING_HELD_PREVIOUS"));
  assert.equal(zA(noPrice).visitId, zA(c1).visitId);
  const noBars = run({ b: [], n: 4, price: IN, min: 3, prev: c1 });
  assert.equal(noBars.heldFromPrevious, true);
  // Switch off: no hold.
  const off = run({ closes, price: null, min: 3, prev: c1, v2: false });
  assert.notEqual(off.heldFromPrevious, true);
});

test("hold expires: previous older than 15 minutes is not held", () => {
  const closes = [AWAY, IN, IN, IN];
  const c1 = run({ closes, price: IN });
  const stale = run({ b: [], n: 6, price: null, prev: c1 });
  assert.notEqual(stale.heldFromPrevious, true);
});

test("a real exit (completed 10m bar away from zone and buffer) still ends the visit", () => {
  const c1 = run({ closes: [AWAY, IN, IN], price: IN });
  const back = run({ closes: [AWAY, IN, IN, AWAY, IN], price: IN, prev: c1 });
  assert.notEqual(zA(back).visitId, zA(c1).visitId);
  assert.equal(zA(back).visitStartedAt, new Date(T0 + 4 * TEN).toISOString());
  assert.ok(back.reasonCodes.includes("ENGINE26A_VISIT_ENDED_BY_COMPLETED_BAR_NEW_VISIT"));
});

test("visit store: atomic round trip, newer copy wins, bad file ignored", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e26vs-"));
  const env = { REPLAY_DATA_DIR: dir };
  const c1 = run({ closes: [AWAY, IN, IN, IN], price: IN });
  assert.equal(writeEngine26VisitStore(c1, { env }), true);
  const p = engine26VisitStorePath("ES", env);
  assert.ok(p.startsWith(dir));
  const back = readEngine26VisitStore({ env });
  assert.equal(zA(back).visitId, zA(c1).visitId);
  assert.equal(pickPreviousLocation(null, back), back);
  const older = { ...c1, priceAsOf: "2026-12-03T13:00:00.000Z" };
  assert.equal(pickPreviousLocation(older, back), back);
  assert.equal(pickPreviousLocation(c1, null), c1);
  fs.writeFileSync(p, "{not json");
  assert.equal(readEngine26VisitStore({ env }), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("after restart the disk copy restores the exact visit the server had", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e26vs-"));
  const env = { REPLAY_DATA_DIR: dir };
  const closes = [AWAY, IN, IN, IN];
  const c1 = run({ closes, price: IN });
  const later = new Date(T0 + 2 * TEN + 3 * 60_000).toISOString();
  const live = { ...c1, zones: c1.zones.map((z) => (z.lo === 7010 ? { ...z, visitStartedAt: later } : z)) };
  writeEngine26VisitStore(live, { env });
  const next = run({ closes, price: IN, min: 6, prev: pickPreviousLocation(null, readEngine26VisitStore({ env })) });
  assert.equal(zA(next).visitStartedAt, later);
  fs.rmSync(dir, { recursive: true, force: true });
});
