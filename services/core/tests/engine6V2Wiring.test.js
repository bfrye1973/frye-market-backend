// Engine 6 v2 wiring — synthetic fixtures only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import {
  decideEngine6V2, engine6V2Permission, engine6V2Enabled, toWorkingOrderDecision, v8FillFromStore,
  priceVsEntryArea, limitAtEdge, isEngine6V2FinalDenial, goStartMsOfKey,
} from "../logic/engine6/v2/engine6V2.js";
import { selectEngine6PaperPermission } from "../logic/engine6/engine3V7LiveGate.js";
import { stepWorkingOrder } from "../logic/engine28GoLimit/workingOrder.js";
import { wrapEngine8OrderForRetest } from "../logic/engine28GoLimit/engine6GoLimit.js";

const MIN = 60000;
const NOW = Date.UTC(2026, 11, 18, 20, 0, 0);
const GO_START = NOW - 10 * MIN;
const ZONE = { low: 7335.25, high: 7373.25, midline: 7354.25, id: "Z1" };
const ID = { contract: "ESH7", candidateId: "C1", zoneId: "Z1", visitId: "V1" };
const ON = { ENGINE6_V2_LIVE_ENABLED: "1", ENGINE6_GO_LIMIT_BACKUP_ENABLED: "1" };

function v8(side = "LONG", extra = {}) {
  const area = side === "LONG" ? { low: 7335.25, high: 7363.75 } : { low: 7344.75, high: 7373.25 };
  return {
    schema: "engine3.v8.record.v1", ok: true, healthy: true, asOfMs: NOW, call: side, entryOk: true, identity: { ...ID },
    go: { active: true, key: `Z1|${side}|${GO_START}`, side, startMs: GO_START }, entryArea: area, zone: ZONE, ...extra,
  };
}
function e4(side = "BUYERS", extra = {}) {
  const a = GO_START - 20 * MIN, b = GO_START - 10 * MIN;
  return {
    ok: true, health: { ok: true }, evaluatedAt: new Date(NOW).toISOString(), side, state: `${side}_CONFIRMED`,
    candidateId: "C1", zoneId: "Z1", visitId: "V1", visitActive: true, visitStartedAt: new Date(GO_START - 60 * MIN).toISOString(),
    bar1: { startMs: a, closeTimeMs: a + 5 * MIN, side }, bar2: { startMs: b, closeTimeMs: b + 5 * MIN, side }, confirmedAtBarCloseMs: b + 5 * MIN,
    ...extra,
  };
}
function feed(value = "NONE", phase = "NEGOTIATING", extra = {}) {
  return { latest: { contract: "ESH7", freshness: { status: "OK" }, activeMove: { value, phase, candleCloseUtc: new Date(NOW - 5 * MIN).toISOString(), ...extra } } };
}
const CAND = { candidateId: "C1", zoneId: "Z1", active: true };
function decide(over = {}) {
  return decideEngine6V2({ engine3V8: v8(), engine4V8: e4(), engine29Feed: feed(), candidate: CAND, livePrice: 7350, store: null,
    openTradeDirection: null, killSwitch: false, nowMs: NOW, ...over });
}
const BUILT = { laneId: "minute", symbol: "ES", strategyId: "intraday_scalp@10m", engine15FastLaneExcluded: true,
  strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } }, blockers: [], countGate: { status: "OK" } };

test("switch is OFF unless explicitly on", () => {
  assert.equal(engine6V2Enabled({}), false);
  assert.equal(engine6V2Enabled({ ENGINE6_V2_LIVE_ENABLED: "yes" }), true);
  assert.equal(engine6V2Enabled({ ENGINE6_V2_LIVE_ENABLED: "maybe" }), false);
});

test("order rule: inside the entry area -> MARKET", () => {
  const r = decide();
  assert.equal(r.action, "MARKET_ALLOW");
  assert.equal(r.priceVsEntryArea, "INSIDE");
  assert.equal(r.expiresAtMs, GO_START + 60 * MIN);
});

test("order rule: past the area in the trade's direction -> LIMIT at the edge (LONG and SHORT)", () => {
  const L = decide({ livePrice: 7370 });
  assert.equal(L.action, "LIMIT_ALLOW");
  assert.equal(L.limitPrice, 7363.75);
  const S = decide({ engine3V8: v8("SHORT"), engine4V8: e4("SELLERS"), livePrice: 7340 });
  assert.equal(S.action, "LIMIT_ALLOW");
  assert.equal(S.limitPrice, 7344.75);
  assert.equal(limitAtEdge("LONG", { low: 1, high: 10.1 }), 10); // rounds inside the area
  assert.equal(limitAtEdge("SHORT", { low: 1.1, high: 10 }), 1.25);
});

test("order rule: price moved against -> no order", () => {
  const r = decide({ livePrice: 7330 });
  assert.equal(r.action, "STAND_DOWN");
  assert.ok(r.reasons.includes("PRICE_MOVED_AGAINST_NO_ORDER"));
  assert.equal(priceVsEntryArea("SHORT", 7380, { low: 7344.75, high: 7373.25 }), "BEYOND_AGAINST");
});

test("the one market rule: fresh RUNNING against the trade blocks; with it, fading, stale or missing do not", () => {
  assert.equal(decide({ engine29Feed: feed("DOWN", "RUNNING") }).action, "STAND_DOWN");
  assert.ok(decide({ engine29Feed: feed("DOWN", "RUNNING") }).reasons.includes("OPPOSES_RUNNING_ACTIVE_MOVE"));
  assert.equal(decide({ engine29Feed: feed("UP", "RUNNING") }).action, "MARKET_ALLOW");
  assert.equal(decide({ engine29Feed: feed("DOWN", "FADING") }).action, "MARKET_ALLOW");
  const stale = feed("DOWN", "RUNNING"); stale.latest.freshness.status = "STALE";
  assert.equal(decide({ engine29Feed: stale }).action, "MARKET_ALLOW");
  assert.equal(decide({ engine29Feed: null }).action, "MARKET_ALLOW");
  const old = feed("DOWN", "RUNNING", { candleCloseUtc: new Date(NOW - 50 * MIN).toISOString() });
  assert.equal(decide({ engine29Feed: old }).action, "MARKET_ALLOW"); // older than Engine 3's 45 min: abstains
  const noPhase = feed("DOWN", null);
  assert.equal(decide({ engine29Feed: noPhase }).action, "MARKET_ALLOW"); // unknown phase abstains in Engine 6
});

test("Engine 4 must confirm the same side, candidate, zone and visit, with two completed bars", () => {
  assert.equal(decide({ engine4V8: e4("SELLERS") }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: e4("BUYERS", { side: null, state: "NONE" }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: e4("BUYERS", { visitId: "V0" }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: e4("BUYERS", { candidateId: "C0" }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: e4("BUYERS", { zoneId: "Z0" }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: e4("BUYERS", { bar2: null }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: e4("BUYERS", { evaluatedAt: new Date(NOW - 10 * MIN).toISOString() }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: null }).action, "STAND_DOWN");
});

test("Engine 3 v8 must have a healthy, fresh, active GO with entryOk and full identity", () => {
  assert.equal(decide({ engine3V8: null }).action, "STAND_DOWN");
  assert.equal(decide({ engine3V8: v8("LONG", { entryOk: false }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine3V8: v8("LONG", { healthy: false }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine3V8: v8("LONG", { asOfMs: NOW - 10 * MIN }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine3V8: v8("LONG", { go: { active: false } }) }).action, "STAND_DOWN");
  assert.equal(decide({ engine3V8: v8("LONG", { identity: { ...ID, contract: null } }) }).action, "STAND_DOWN");
});

test("inherited safety: kill switch, Engine 26 candidate mismatch or invalid, open trade, GO already ordered", () => {
  assert.equal(decide({ killSwitch: true }).action, "STAND_DOWN");
  assert.equal(decide({ candidate: { ...CAND, candidateId: "C9" } }).action, "STAND_DOWN");
  assert.equal(decide({ candidate: { ...CAND, terminal: true } }).action, "STAND_DOWN");
  assert.equal(decide({ candidate: null }).action, "STAND_DOWN");
  assert.equal(decide({ openTradeDirection: "LONG" }).action, "STAND_DOWN");
  const store = { orders: { [`Z1|LONG|${GO_START}`]: { goKey: `Z1|LONG|${GO_START}`, status: "CANCELLED" } } };
  assert.ok(decide({ store }).reasons.includes("GO_ALREADY_ORDERED"));
});

test("working limit: cancelled when the GO ends, is replaced, the move runs against it, or the cage blocks the side", () => {
  const key = `Z1|LONG|${GO_START}`;
  const store = { orders: { [key]: { goKey: key, side: "LONG", status: "WORKING", limitPrice: 7363.75 } } };
  const d = (o) => decide({ store, livePrice: 7370, ...o });
  assert.equal(d({}).action, "HOLD_WORKING");
  assert.equal(d({ engine29Feed: feed("DOWN", "RUNNING") }).action, "CANCEL_WORKING");
  assert.equal(d({ engine29Feed: feed("DOWN", "RUNNING") }).cancelReason, "OPPOSES_RUNNING_ACTIVE_MOVE");
  assert.equal(d({ engine3V8: v8("LONG", { go: { active: false, lastEnded: { reason: "NO_FILL_60_MIN" } } }) }).cancelReason, "NO_FILL_60_MIN");
  assert.equal(d({ engine3V8: v8("LONG", { go: { active: true, key: "Z1|LONG|1", side: "LONG", startMs: 1 } }) }).cancelReason, "GO_REPLACED");
  assert.equal(d({ engine3V8: v8("LONG", { entryOk: false }) }).cancelReason, "ENGINE3_CAGE_BLOCKS_SIDE");
  assert.equal(d({ engine4V8: e4("SELLERS") }).cancelReason, "ENGINE4_OPPOSITE");
  assert.equal(d({ killSwitch: true }).cancelReason, "KILL_SWITCH");
  const pending = { orders: { [key]: { ...store.orders[key], status: "FILL_PENDING" } } };
  assert.equal(decide({ store: pending, engine29Feed: feed("DOWN", "RUNNING") }).action, "HOLD_WORKING"); // a fill being booked is never undone
});

test("permission: v2 is the only source while ON; any non-allow is a final denial", () => {
  const conf = (record) => ({ context: { reaction: { engine6V2: record, engine6GoLimit: { action: "RETEST_LIMIT_ALLOW" } } } });
  const allow = decide();
  const p = selectEngine6PaperPermission({ env: ON, built: BUILT, confluence: conf(allow), engine26LocationCandidate: CAND });
  assert.equal(p.allowed, true);
  assert.equal(p.direction, "LONG");
  assert.equal(p.entryType, "MARKET");
  assert.equal(p.realExecutionAllowed, false);
  const deny = decide({ engine29Feed: feed("DOWN", "RUNNING") });
  const q = selectEngine6PaperPermission({ env: ON, built: { ...BUILT, allowed: true, decision: "FAST_INTRADAY_PAPER_ALLOW" }, confluence: conf(deny), engine26LocationCandidate: CAND });
  assert.equal(q.allowed, false);
  assert.equal(q.paperShortAllowed || q.paperLongAllowed, false);
  assert.ok(q.blockers.includes("OPPOSES_RUNNING_ACTIVE_MOVE"));
  assert.equal(isEngine6V2FinalDenial(q), true);
  // record missing -> no approval, never the old gate
  const m = selectEngine6PaperPermission({ env: ON, built: { ...BUILT, allowed: true }, confluence: { context: { reaction: {} } }, engine26LocationCandidate: CAND });
  assert.equal(m.allowed, false);
  assert.ok(m.blockers.includes("ENGINE6_V2_RECORD_MISSING"));
});

test("permission: inherited hard blockers and missing working-order machinery deny an Engine 6 v2 allow", () => {
  const r = decide();
  for (const b of ["ENGINE8_KILL_SWITCH_ACTIVE", "CANDIDATE_INVALIDATED", "ENGINE26_CANDIDATE_STALE", "EVENT_BLACKOUT", "ENGINE7_RISK_LIMIT_HIT"]) {
    const p = engine6V2Permission({ env: ON, built: { ...BUILT, blockers: [b] }, record: r, engine26LocationCandidate: CAND });
    assert.equal(p.allowed, false, b);
  }
  // a v5/v7-era soft blocker (old direction/volume judgment) is not carried over
  assert.equal(engine6V2Permission({ env: ON, built: { ...BUILT, blockers: ["ENGINE3_V5_NOT_CONFIRMED"] }, record: r, engine26LocationCandidate: CAND }).allowed, true);
  assert.equal(engine6V2Permission({ env: { ENGINE6_V2_LIVE_ENABLED: "1" }, built: BUILT, record: r, engine26LocationCandidate: CAND }).allowed, false);
  assert.equal(engine6V2Permission({ env: { ...ON, ENGINE8_KILL_SWITCH: "1" }, built: BUILT, record: r, engine26LocationCandidate: CAND }).allowed, false);
  assert.equal(engine6V2Permission({ env: ON, built: { ...BUILT, countGate: { status: "UNCERTAIN" } }, record: r, engine26LocationCandidate: CAND }).allowed, false);
  assert.equal(engine6V2Permission({ env: ON, built: { ...BUILT, strategy1Phase4Contract: {} }, record: r, engine26LocationCandidate: CAND }).allowed, false);
});

test("OFF: selectEngine6PaperPermission ignores Engine 6 v2 entirely", () => {
  const built = { ...BUILT, allowed: false, decision: "PAPER_STAND_DOWN" };
  const out = selectEngine6PaperPermission({ env: {}, built, confluence: { context: { reaction: { engine6V2: decide() } } } });
  assert.equal(out, built);
});

test("limit allow flows through the existing working-order step; a v2 cancel cancels it", () => {
  const r = decide({ livePrice: 7370 });
  const perm = engine6V2Permission({ env: ON, built: BUILT, record: r, engine26LocationCandidate: CAND });
  assert.equal(perm.entryType, "RETEST_LIMIT");
  const order = wrapEngine8OrderForRetest({ env: ON, engine8PaperOrder: { status: "READY_TO_CREATE_PAPER_ORDER", executable: true }, permission: perm });
  assert.equal(order.executable, false); // never a market order
  const decision = toWorkingOrderDecision(r);
  assert.equal(decision.action, "RETEST_LIMIT_ALLOW");
  const placed = stepWorkingOrder({ store: null, decision, engine8PaperOrder: order, bars1m: [], nowMs: NOW });
  const key = r.goKey;
  assert.equal(placed.store.orders[key].status, "WORKING");
  assert.equal(placed.store.orders[key].limitPrice, 7363.75);
  const cancelRec = decide({ store: placed.store, livePrice: 7370, engine29Feed: feed("DOWN", "RUNNING") });
  const cancelled = stepWorkingOrder({ store: placed.store, decision: toWorkingOrderDecision(cancelRec), bars1m: [], nowMs: NOW + MIN });
  assert.equal(cancelled.store.orders[key].status, "CANCELLED");
  assert.equal(cancelled.store.orders[key].cancelReason, "OPPOSES_RUNNING_ACTIVE_MOVE");
});

test("a STAND_DOWN record never places a working order, even with a READY adapter", () => {
  const r = decide({ engine29Feed: feed("DOWN", "RUNNING"), livePrice: 7370 });
  const step = stepWorkingOrder({ store: null, decision: toWorkingOrderDecision(r),
    engine8PaperOrder: { retestLimit: { goKey: r.goKey, side: "LONG", limitPrice: 7363.75, adapterStatus: "READY_TO_CREATE_PAPER_ORDER", adapterExecutable: true } }, bars1m: [], nowMs: NOW });
  assert.deepEqual(Object.keys(step.store.orders), []);
});

test("fill hand-off to Engine 3 v8", () => {
  const key = `Z1|LONG|${GO_START}`;
  assert.equal(goStartMsOfKey(key), GO_START);
  const f = v8FillFromStore({ orders: { [key]: { goKey: key, status: "FILLED", fill: { barCloseMs: NOW - MIN } } } });
  assert.deepEqual({ goStartMs: f.goStartMs, filled: f.filled, filledAtMs: f.filledAtMs }, { goStartMs: GO_START, filled: true, filledAtMs: NOW - MIN });
  assert.equal(v8FillFromStore({ orders: { [key]: { goKey: key, status: "CANCELLED" } } }), null);
  assert.equal(v8FillFromStore(null), null);
});

test("never throws on garbage", () => {
  assert.equal(decideEngine6V2({ engine3V8: "x", engine4V8: 5, engine29Feed: [], nowMs: NOW }).action, "STAND_DOWN");
  assert.equal(decideEngine6V2().action, "STAND_DOWN");
  assert.equal(engine6V2Permission({ env: ON, built: null, record: null }).allowed, false);
});
