// Engine 3 v8 — the snapshot cycle adapter, the GO ledger store and the routes. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runEngine3V8Cycle, engine22ForV8, activeMoveForV8, zonesFromInventory } from "../logic/engine3/v8/runEngine3V8.js";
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
const CARD_OK = { latest: { contract: "ESH7", freshness: { status: "FRESH" }, activeMove: { value: "UP", phase: "RUNNING" } } };
const INV = { negotiatedZones: [{ lo: 7186, hi: 7226, zoneId: "z-7186" }, { lo: 7268, hi: 7308 }, { lo: 7082, hi: 7130 }] };

test("switch is OFF by default", () => {
  assert.equal(engine3V8Enabled({}), false);
  assert.equal(engine3V8Enabled({ ENGINE3_V8_ENABLED: "yes" }), true);
});

test("cycle: no Engine 22 read -> the cage blocks (owner Dec 7); record carries identity and the Engine 26 visit", () => {
  const { record } = runEngine3V8Cycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC, bars5m: B5,
    currentPrice: 7211, evaluationTimeMs: END, engine29Feed: CARD_OK, zoneInventory: INV, contract: "ESH7", contractSource: "PRICE_FEED_ES_CONTRACT_OVERRIDE" });
  assert.equal(record.schema, "engine3.v8.record.v1");
  assert.equal(record.call, "WAIT");
  assert.deepEqual(record.allowedCalls, ["WAIT"]);
  assert.equal(record.cage.engine22.state, "NOT_READ");
  assert.equal(record.identity.zoneId, "z-7186");
  assert.equal(record.identity.visitId, "E26V-1");
  assert.equal(record.identity.contract, "ESH7");
  assert.equal(record.identity.contractSource, "PRICE_FEED_ES_CONTRACT_OVERRIDE");
  assert.equal(record.engine26.approachSide, "BELOW");
});

test("cycle: no zone from Engine 26 -> WAIT, never picks its own zone", () => {
  const { record } = runEngine3V8Cycle({ bars5m: B5, evaluationTimeMs: END, engine29Feed: CARD_OK });
  assert.equal(record.call, "WAIT");
  assert.ok(record.health.includes("NO_ZONE"));
});

test("adapters: Engine 22 card -> killed / OK / not read; Engine 29 feed -> Active Move with freshness; inventory -> zones", () => {
  assert.deepEqual(engine22ForV8(null).countKilled, null);
  assert.equal(engine22ForV8({ read: true, wave: "W3", direction: "UP", expectation: { state: "ACTIVE" } }).countKilled, false);
  const k = engine22ForV8({ read: true, wave: "W2", direction: "DOWN", expectation: { state: "CANCELLED", reason: "INVALIDATION_BROKEN_10M_CLOSE" } });
  assert.equal(k.countKilled, true);
  assert.equal(k.reason, "INVALIDATION_BROKEN_10M_CLOSE");
  assert.equal(activeMoveForV8(null).value, "UNKNOWN");
  assert.equal(activeMoveForV8({ latest: { freshness: { status: "STALE" }, activeMove: { value: "UP", phase: "RUNNING" } } }).feedStatus, "STALE");
  assert.equal(zonesFromInventory(INV).length, 3);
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
  const rec = { call: "WAIT", zone: { id: "z" }, healthy: true, allowedCalls: ["WAIT"], facts: { zoneRead: {} }, cage: { aiExceptionCalls: [] } };
  assert.equal(logChange(dir, rec, now), true);
  assert.equal(logChange(dir, rec, now + MIN), false, "same state: no new line");
  assert.equal(logChange(dir, { ...rec, call: "LONG" }, now + 2 * MIN), true);
  assert.equal(readDay(dir, "2026-12-18").length, 2);
});

test("contract comes from the PRICE FEED, never Engine 29; an Engine 29 reading for another contract = Active Move unknown", () => {
  const { record } = runEngine3V8Cycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC, bars5m: B5,
    currentPrice: 7211, evaluationTimeMs: END, engine29Feed: CARD_OK, zoneInventory: INV });
  assert.equal(record.identity.contract, null, "price feed did not name it -> null, not Engine 29's ESH7");
  assert.equal(record.identity.contractSource, "PRICE_FEED_DID_NOT_NAME_IT");
  const am = activeMoveForV8({ latest: { contract: "ESZ6", activeMove: { value: "UP", phase: "RUNNING" } } }, "ESH7");
  assert.equal(am.value, "UNKNOWN");
  assert.equal(am.reason, "ENGINE29_CONTRACT_ESZ6_NOT_PRICE_FEED_ESH7");
  assert.equal(activeMoveForV8({ latest: { contract: "ESH7", activeMove: { value: "UP", phase: "RUNNING" } } }, "ESH7").value, "UP");
});

test("cycle: the 5m candle after the 10m close reaches the decision -> GO at the 5m close, not before (owner Dec 21 14:27)", () => {
  // ~40 h swinging above the zone, then down through it: 10m closes 7215, 7205; next 5m 7203
  const swing = []; for (let k = 0; k < 20; k++) swing.push(...path5(k % 2 ? [7252, 7244] : [7244, 7252], 23));
  const closes = [...swing, ...(swing.length % 2 ? [7244] : []), 7240, 7234, 7224, 7215, 7210, 7205, 7203];
  const b = bars5(closes), endMs = T0 + closes.length * 5 * MIN;
  const run = (n, now) => runEngine3V8Cycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, engine26Location: E26LOC, bars5m: b.slice(0, n), currentPrice: 7204,
    evaluationTimeMs: now, engine29Feed: CARD_OK, zoneInventory: INV, engine22WaveStrategy: null });
  const before = run(b.length - 1, endMs - 4 * MIN).record, after = run(b.length, endMs + MIN).record;
  assert.equal(before.facts.zoneRead.lastChecks.waiting5m, true, before.reasons.join(" | "));
  assert.equal(after.facts.zoneRead.lastChecks.side, "SHORT");
  assert.ok(after.facts.zoneRead.lastChecks.checks.every((c) => c.pass));
  assert.ok(after.ledgerUpdates.some((e) => e.side === "SHORT" && /ENGINE22_COUNT_OK/.test(e.reason)), "no Engine 22 read here: the confirmation is seen and the cage blocks it");
});
