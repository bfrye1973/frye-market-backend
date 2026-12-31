// Engine 3 v8 — the snapshot cycle adapter, the GO ledger store and the routes. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runEngine3V8Cycle, engine22ForV8, zoneFromEngine26 } from "../logic/engine3/v8/runEngine3V8.js";
import { readLedger, appendLedger, ledgerForDecision, logChange, readDay } from "../logic/engine3/v8/v8Store.js";
import { engine3V8Enabled } from "../logic/engine3/v8/decide.js";

const MIN = 60000, T0 = Date.UTC(2026, 11, 1, 0, 0);
const path5 = (points, n) => { const o = [points[0]]; for (let k = 1; k < points.length; k++) for (let j = 1; j <= n; j++) o.push(Math.round((points[k - 1] + (points[k] - points[k - 1]) * j / n) * 4) / 4); return o; };
/** 5m bars from closes (seconds timestamps, the snapshot's shape). */
const bars5 = (closes) => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { time: (T0 + i * 5 * MIN) / 1000, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c, volume: 100 }; });
// Up move (~13 h of 5m) into zone 7186–7226 from below; buyers take 7206 and hold.
const CLOSES = [...path5([6880, 6920, 6905, 6950, 6935, 6980, 6965, 7010, 7000, 7040, 7030, 7060, 7050, 7070, 7120, 7110, 7160, 7150, 7196], 12), 7199, 7199, 7200, 7200, 7203, 7203, 7208, 7209, 7210, 7211];
const B5 = bars5(CLOSES);
const END = T0 + CLOSES.length * 5 * MIN + MIN;
const CAND = { active: true, candidateId: "c1", zoneId: "z-7186", entryZone: { low: 7186, high: 7226, zoneId: "z-7186" } };
const HAND = { candidateActive: true, authorizeEngine3Evaluation: true, terminalLifecycle: false, candidateId: "c1", zoneId: "z-7186" };
const E26LOC = { zones: [{ id: "z-7186", lo: 7186, hi: 7226, visitId: "E26V-1", visitStartedAt: new Date(END - 60 * MIN).toISOString(), approachSide: "BELOW" }] };

test("switch is OFF by default", () => {
  assert.equal(engine3V8Enabled({}), false);
  assert.equal(engine3V8Enabled({ ENGINE3_V8_ENABLED: "yes" }), true);
});

test("cycle: no Engine 22 read -> the cage blocks (owner Dec 7); record carries identity and the Engine 26 visit", () => {
  const { record } = runEngine3V8Cycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC, bars5m: B5,
    currentPrice: 7211, evaluationTimeMs: END, contract: "ESH7", contractSource: "PRICE_FEED_ES_CONTRACT_OVERRIDE" });
  assert.equal(record.schema, "engine3.v8.record.v1");
  assert.equal(record.call, "WAIT");
  assert.deepEqual(record.allowedCalls, ["WAIT"]);
  assert.equal(record.cage.engine22.state, "NOT_READ");
  assert.equal(record.identity.zoneId, "z-7186");
  assert.equal(record.identity.visitId, "E26V-1");
  assert.equal(record.identity.contract, "ESH7");
  assert.equal(record.identity.contractSource, "PRICE_FEED_ES_CONTRACT_OVERRIDE");
});

test("cycle: no zone from Engine 26 -> WAIT, never picks its own zone", () => {
  const { record } = runEngine3V8Cycle({ bars5m: B5, evaluationTimeMs: END });
  assert.equal(record.call, "WAIT");
  assert.ok(record.health.includes("NO_ZONE"));
});

test("adapters: Engine 22 card -> killed / OK / not read; the zone and its ids are Engine 26's", () => {
  assert.equal(engine22ForV8(null).countKilled, null);
  assert.equal(engine22ForV8({ read: true, wave: "W3", direction: "UP", expectation: { state: "ACTIVE" } }).countKilled, false);
  const k = engine22ForV8({ read: true, wave: "W2", direction: "DOWN", expectation: { state: "CANCELLED", reason: "INVALIDATION_BROKEN_10M_CLOSE" } });
  assert.deepEqual([k.countKilled, k.reason], [true, "INVALIDATION_BROKEN_10M_CLOSE"]);
  const at = zoneFromEngine26({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC });
  assert.deepEqual([at.zone.low, at.zone.high, at.zoneId, at.candidateId, at.visitId], [7186, 7226, "z-7186", "c1", "E26V-1"]);
  assert.equal(zoneFromEngine26({}).zone, null);
});

test("ledger store: append, latest entry per key wins, 7-day window, day log only on change", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v8-"));
  const now = Date.UTC(2026, 11, 18, 18, 0);
  assert.deepEqual(readLedger(dir, now), []);
  appendLedger(dir, [{ key: "z|LONG|1", side: "LONG", startMs: now - MIN, status: "LIVE" }], now);
  appendLedger(dir, [{ key: "z|LONG|1", side: "LONG", startMs: now - MIN, status: "ENDED", reason: "ENGINE22_COUNT_KILLED" }], now);
  appendLedger(dir, [{ key: "old", side: "SHORT", startMs: now - 9 * 86400e3, status: "LIVE" }], now);
  const d = ledgerForDecision(readLedger(dir, now));
  assert.equal(d.length, 1);
  assert.equal(d[0].status, "ENDED");
  const rec = { call: "WAIT", zone: { id: "z" }, healthy: true, allowedCalls: ["WAIT"], facts: {}, cage: { locks: [] } };
  assert.equal(logChange(dir, rec, now), true);
  assert.equal(logChange(dir, rec, now + MIN), false, "same state: no new line");
  assert.equal(logChange(dir, { ...rec, call: "LONG" }, now + 2 * MIN), true);
  assert.equal(readDay(dir, "2026-12-18").length, 2);
});

test("the contract comes from the price feed or stays empty", () => {
  const { record } = runEngine3V8Cycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC, bars5m: B5, evaluationTimeMs: END });
  assert.deepEqual([record.identity.contract, record.identity.contractSource], [null, "PRICE_FEED_DID_NOT_NAME_IT"]);
});

test("cycle: 5m candles, the ES Master rows and Engine 22's card reach the decision -> GO at the 10m close, only on a yellow line", () => {
  const swing = Array.from({ length: 300 }, (_, i) => Math.round((7248 + 4 * Math.sin(i / 19)) * 4) / 4), closes = [...swing, 7240, 7234, 7224, 7215, 7210, 7203], b = bars5(closes), endMs = T0 + closes.length * 5 * MIN;
  const rows = (master) => Array.from({ length: 200 }, (_, i) => ({ time: (T0 + i * 10 * MIN) / 1000, master }));
  const strat = { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: { degree: "submicro", activeWave: "C", direction: "DOWN", publishFromUtc: new Date(T0).toISOString(),
    readerInvalidation: { price: 7400, type: "CLOSE_ABOVE", label: "x" }, levels: [{ key: "a", ratio: 1, price: 7000, status: "WATCH" }] } } } };
  const run = (x = {}, now = endMs + MIN) => runEngine3V8Cycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC, bars5m: b, evaluationTimeMs: now, engine22WaveStrategy: strat, esMasterRows: rows(55), indexes: { ok: true, set: "NIGHT", need: 3, total: 5, bull: 0, bear: 4, noData: 0 }, ...x }).record;
  const r = run();
  assert.equal(r.call, "SHORT", r.reasons.join(" | ")); assert.equal(r.go.startMs, endMs); assert.equal(r.go.stopShown, 7243);
  assert.equal(run({}, endMs - MIN).call, "WAIT", "the 10-minute candle has not closed");
  assert.match(run({ esMasterRows: rows(40) }).reasons.join(" "), /Strategy 2's turn/);
  assert.match(run({ esMasterRows: [] }).reasons.join(" "), /not known yet/);
  assert.equal(run({ engine22WaveStrategy: null }).call, "WAIT");
  const none = run({ indexes: null });
  assert.deepEqual([none.call, none.entryOk, none.facts.indexRule.SHORT.agreed], ["SHORT", true, null], "indexes not known: written down, blocks nothing");
});
