// Engine 29 v2 — clock-skew tolerance for sources written by another process
// (issue #848, manager live finding Dec 13 23:27Z: zone gate refused as
// ENGINE26_LOCATION_FROM_THE_FUTURE because the snapshot job stamped its file a
// few seconds after the build's `now`). SHADOW ONLY. Synthetic data only.
import assert from "node:assert/strict";
import test from "node:test";

import { checkSourceClock, SOURCE_CLOCK_SKEW_TOLERANCE_MS } from "../logic/engine29/v2/clockSkew.js";
import { readZoneGate } from "../logic/engine29/v2/readZoneGate.js";
import { strategyNodeAt, buildEngine29FoundationsV2 } from "../logic/engine29/v2/buildFoundations.js";
import { participationAt } from "../logic/engine29/v2/buildSqueeze.js";

const NOW = Date.parse("2026-12-13T23:27:00Z");
const S = 1000;
const iso = (ms) => new Date(ms).toISOString();
const loc = (priceAsOf) => ({
  engine: "engine26.location.v3", alarm: false, state: "WAIT", priceAsOf, contract: "ESH7",
  zones: [{ id: "Z1", lo: 6900, hi: 6920, midline: 6910 }],
});

test("tolerance is 60 s", () => {
  assert.equal(SOURCE_CLOCK_SKEW_TOLERANCE_MS, 60 * S);
  assert.deepEqual(checkSourceClock(NOW + 5 * S, NOW), { future: false, clockSkewMs: 5 * S, ageMs: 0 });
  assert.deepEqual(checkSourceClock(NOW - 5 * S, NOW), { future: false, clockSkewMs: 0, ageMs: 5 * S });
  assert.equal(checkSourceClock(NOW + 60 * S, NOW).future, false, "exactly 60 s: accepted");
  assert.equal(checkSourceClock(NOW + 60 * S + 1, NOW).future, true);
});

test("zone gate: Engine 26 location stamped a few seconds after now is read, with clockSkewMs", () => {
  const g = readZoneGate({ engine26Location: loc(iso(NOW + 7 * S)), now: NOW, barsContract: "ESH7" });
  assert.equal(g.available, true, "was ENGINE26_LOCATION_FROM_THE_FUTURE");
  assert.equal(g.clockSkewMs, 7 * S);
  assert.equal(g.ageMs, 0);
  assert.equal(g.inZone, false);
  const normal = readZoneGate({ engine26Location: loc(iso(NOW - 90 * S)), now: NOW, barsContract: "ESH7" });
  assert.equal(normal.clockSkewMs, 0);
  assert.equal(normal.ageMs, 90 * S);
});

test("zone gate: more than 60 s after now is still refused as from the future", () => {
  const g = readZoneGate({ engine26Location: loc(iso(NOW + 61 * S)), now: NOW, barsContract: "ESH7" });
  assert.equal(g.available, false);
  assert.equal(g.reason, "ENGINE26_LOCATION_FROM_THE_FUTURE");
  assert.equal(g.clockSkewMs, 61 * S);
  assert.equal(g.inZone, null);
});

test("strategy snapshot: same tolerance (same writer); beyond 60 s refused", () => {
  const snap = (t) => ({ now: iso(t), strategies: { "intraday_scalp@10m": { engine26Location: loc(iso(t)) } } });
  const ok = strategyNodeAt(snap(NOW + 4 * S), NOW);
  assert.equal(ok.reason, null);
  assert.equal(ok.clockSkewMs, 4 * S);
  assert.equal(ok.ageMs, 0);
  const fut = strategyNodeAt(snap(NOW + 2 * 60 * S), NOW);
  assert.equal(fut.reason, "SNAPSHOT_FROM_THE_FUTURE");
  assert.equal(fut.node, null);
});

test("foundations summary: zone gate available and clockSkewMs shown when the snapshot is a few seconds ahead", async () => {
  const t = NOW + 3 * S;
  const out = await buildEngine29FoundationsV2({
    now: NOW,
    fetchBars: async () => ({ resolvedSymbol: "ESH7", bars: [{ time: (NOW - 10 * 60 * S) / 1000, open: 6910, high: 6912, low: 6908, close: 6911 }] }),
    readSnapshot: () => ({ now: iso(t), strategies: { "intraday_scalp@10m": { engine26Location: loc(iso(t)) } } }),
  });
  assert.equal(out.strategySnapshot.status, "OK");
  assert.equal(out.strategySnapshot.clockSkewMs, 3 * S);
  assert.equal(out.zoneGate.available, true);
  assert.equal(out.zoneGate.clockSkewMs, 3 * S);
});

test("Engine 25 participation (another job's file): a few seconds ahead accepted, > 60 s refused", () => {
  const e25 = (ts) => ({
    contractValid: true,
    participation: { upDown: { intradayUp: 400, intradayDown: 600 }, breadth: { score: 40, label: "X" } },
    freshness: { state: "FRESH", intraday: { sourceTimestamp: ts } },
    diagnostics: { lastKnownIntraday: { sourceTimestamp: ts } },
  });
  const args = { barCloseMs: NOW - 60 * S, now: NOW, direction: "UP", live: true };
  const ok = participationAt(e25(iso(NOW + 10 * S)), args);
  assert.equal(ok.available, true);
  assert.equal(ok.clockSkewMs, 10 * S);
  assert.equal(ok.joiningPct, 40);
  const fut = participationAt(e25(iso(NOW + 61 * S)), args);
  assert.equal(fut.reason, "ENGINE25_SOURCE_FROM_THE_FUTURE");
  assert.equal(fut.clockSkewMs, 61 * S);
});
