import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ENGINE4_SHADOW_CONFIG as CFG, engine4ShadowEnabled } from "../logic/engine4/shadow/config.js";
import { voteOf, normMap, normMarket, normVolumeTurn, normEngine29, normV8 } from "../logic/engine4/shadow/inputs.js";
import { evaluateShadow, zonePosition, sideTests } from "../logic/engine4/shadow/rule.js";
import { runEngine4ShadowCycle, buildInputs, visitFromV8 } from "../logic/engine4/shadow/runEngine4Shadow.js";
import { readDay } from "../logic/engine4/shadow/store.js";

// Synthetic data only.
const T = Date.parse("2026-12-15T19:20:00Z"); // 12:20 AZ
const iso = (ms) => new Date(ms).toISOString();
const t1h = (b, v, extra = {}) => ({ available: true, freshnessState: "FRESH", coverageValid: true, advancingBreadthPct: b, advancingVolumeSharePct: v, sourceTimestamp: iso(T - 20 * 60_000), ...extra });
const marketRaw = (b, v, h, m, extra = {}) => ({ tactical1h: t1h(b, v), distributionScore: 29, health: { score: h, asOf: iso(T - 10 * 60_000) }, meter: { score: m, asOf: iso(T - 3 * 60_000) }, ...extra });
const ZONE = { low: 7082, high: 7130, midline: 7106 };
const VISIT = { id: "E26V-1", active: true, zone: ZONE, zoneId: "Z1" };
const sellersMarket = () => normMarket({ ...marketRaw(26, 40, 40, 42), nowMs: T });
const okMap = (dir = "DOWN") => normMap({ read: true, wave: "WC", direction: dir, complete: false, expectedNext: { direction: dir === "DOWN" ? "UP" : "DOWN" } });
const vtBody = (over = {}) => ({ ok: true, status: "OK", state: { status: { read: "TURNING_TO_SELLERS", v2Status: "OK", freshness: "FRESH", sourceTimestamp: iso(T - 4 * 60_000),
  sequenceStatus: { status: "OK" }, sequence: { state: "BURST_AFTER_WEAKENING", wrongOrder: false },
  tenMinBurst: { active: true, candleUtc: iso(T - 10 * 60_000), unusualVolumeX: 2.6, flipDirection: "TO_SELLERS" },
  oneHourWeakening: { active: true, direction: "BUYERS_FADING" }, ...over } } });
const e29 = (events = [], latest = {}) => ({ latest: { asOfUtc: iso(T - 2 * 60_000), freshness: "OK", inZoneRisk: "NONE", squeeze: { state: "NONE", direction: null }, ...latest }, zoneVisitEvents: events });
const trap = (over = {}) => ({ visitId: "E26V-1", type: "TRAP", side: "BUYERS_TRAPPED", stage: "CONFIRMED", levelType: "ZONE_MIDLINE", levelPrice: 7106, price: 7101, firstPublishedUtc: iso(T - 5 * 60_000), ...over });
const noE29 = { status: "UNKNOWN", reason: "ENGINE29_SUMMARY_NOT_BUILT" };
const v8none = normV8({ ok: true, state: "WATCHING", side: null });

test("switch is OFF by default", () => {
  assert.equal(engine4ShadowEnabled({}), false);
  assert.equal(engine4ShadowEnabled({ ENGINE4_SHADOW_ENABLED: "yes" }), true);
});

test("votes: 55/45 lines; between is no vote", () => {
  assert.equal(voteOf(55), "BUYERS"); assert.equal(voteOf(45), "SELLERS"); assert.equal(voteOf(50), null); assert.equal(voteOf(null), null);
});

test("market control: 2 of 3; health and meter count once and only when they agree", () => {
  assert.equal(sellersMarket().control, "SELLERS");
  const split = normMarket({ ...marketRaw(26, 60, 40, 60), nowMs: T }); // breadth S, volume B, health S / meter B -> no vote
  assert.equal(split.votes.healthAndMeter, null); assert.equal(split.control, "MIXED");
  const two = normMarket({ ...marketRaw(26, 50, 40, 42), nowMs: T }); // breadth S + health&meter S
  assert.equal(two.control, "SELLERS"); assert.equal(two.voteCount.sellers, 2);
  assert.equal(sellersMarket().numbers.distributionPct.value, 71); // logged, not a vote
});

test("market: stale or missing inputs are UNKNOWN, never a vote", () => {
  const stale1h = normMarket({ ...marketRaw(26, 40, 40, 42), tactical1h: t1h(26, 40, { freshnessState: "STALE" }), nowMs: T });
  assert.equal(stale1h.votes.breadth1h, null); assert.equal(stale1h.numbers.breadth1h.reason, "TACTICAL1H_STALE");
  const notAvail = normMarket({ ...marketRaw(26, 40, 40, 42), tactical1h: t1h(26, 40, { available: false, reason: "INCOMPLETE_CANONICAL_EVIDENCE" }), nowMs: T });
  assert.equal(notAvail.numbers.breadth1h.reason, "TACTICAL1H_INCOMPLETE_CANONICAL_EVIDENCE"); // Engine 25 said not available: respected
  const oldMeter = normMarket({ ...marketRaw(26, 40, 40, 42), meter: { score: 42, asOf: iso(T - 40 * 60_000) }, nowMs: T });
  assert.equal(oldMeter.votes.healthAndMeter, null); assert.equal(oldMeter.control, "SELLERS"); // still 2 from breadth + volume
  const none = normMarket({ tactical1h: null, health: null, meter: null, nowMs: T });
  assert.equal(none.status, "UNKNOWN"); assert.equal(none.control, "UNKNOWN");
  const future = normMarket({ ...marketRaw(26, 40, 40, 42), health: { score: 40, asOf: iso(T + 60_000) }, nowMs: T });
  assert.equal(future.numbers.health.value, null); // published after now: not seen
});

test("map: wave in progress, expected next once complete, not read = UNKNOWN", () => {
  assert.equal(okMap("DOWN").side, "SELLERS");
  assert.equal(normMap({ read: true, direction: "DOWN", complete: true, expectedNext: { direction: "UP" } }).side, "BUYERS");
  assert.equal(normMap({ read: false, reasonIfNot: "ENGINE22_CONTRACT_MISMATCH" }).reason, "ENGINE22_CONTRACT_MISMATCH");
});

test("Engine 25 Volume Turn: recent burst after weakening is a trigger; closed / stale / unavailable are UNKNOWN", () => {
  assert.equal(normVolumeTurn(vtBody(), T).triggerSide, "SELLERS");
  assert.equal(normVolumeTurn(vtBody({ tenMinBurst: { candleUtc: iso(T - 45 * 60_000), flipDirection: "TO_SELLERS" } }), T).triggerSide, null);
  assert.equal(normVolumeTurn(vtBody({ sequence: { state: "BURST_AFTER_WEAKENING", wrongOrder: true } }), T).triggerSide, null);
  assert.equal(normVolumeTurn(vtBody({ sequence: { state: "WEAKENING" } }), T).triggerSide, null);
  assert.equal(normVolumeTurn(vtBody({ read: "SESSION_CLOSED", v2Status: "SESSION_CLOSED" }), T).status, "UNKNOWN");
  assert.equal(normVolumeTurn({ ok: true, status: "STALE", state: {} }, T).reason, "VOLUME_TURN_STALE");
  assert.equal(normVolumeTurn(vtBody({ sequenceStatus: { status: "UNAVAILABLE", reason: "ES_BARS_STALE" } }), T).reason, "SEQUENCE_ES_BARS_STALE");
  assert.equal(normVolumeTurn(null, T).status, "UNKNOWN");
});

test("Engine 29: only CONFIRMED midline/edge traps of this visit, published by now; blockers", () => {
  assert.deepEqual(normEngine29(e29([trap()]), { visitId: "E26V-1", nowMs: T }).triggerSides, ["SELLERS"]);
  const ignored = [trap({ stage: "POSSIBLE" }), trap({ levelType: "PRIOR_DAY" }), trap({ visitId: "E26V-0" }), trap({ firstPublishedUtc: iso(T + 60_000) }), trap({ firstPublishedUtc: iso(T - 40 * 60_000) })];
  assert.deepEqual(normEngine29(e29(ignored), { visitId: "E26V-1", nowMs: T }).triggerSides, []);
  const both = normEngine29(e29([trap(), trap({ side: "SELLERS_TRAPPED" })]), { visitId: "E26V-1", nowMs: T });
  assert.deepEqual(both.triggerSides, []); assert.equal(both.conflictingTraps, true);
  assert.deepEqual(normEngine29(e29([], { inZoneRisk: "SHORT_RISK" }), { visitId: "E26V-1", nowMs: T }).blocks, ["SELLERS"]);
  assert.deepEqual(normEngine29(e29([], { squeeze: { state: "ACTIVE", direction: "UP" } }), { visitId: "E26V-1", nowMs: T }).blocks, ["SELLERS"]);
  assert.deepEqual(normEngine29(e29([], { squeeze: { state: "FAILED", direction: "UP" } }), { visitId: "E26V-1", nowMs: T }).blocks, ["BUYERS"]);
  assert.equal(normEngine29(e29([], { asOfUtc: iso(T - 30 * 60_000) }), { visitId: "E26V-1", nowMs: T }).reason, "ENGINE29_STALE");
  assert.equal(normEngine29(e29([], { freshness: "STALE" }), { visitId: "E26V-1", nowMs: T }).reason, "ENGINE29_STALE");
});

test("position in zone", () => {
  assert.deepEqual(zonePosition(ZONE, 7096.5), { price: 7096.5, midline: 7106, pointsFromMid: -9.5, pctFromBottom: 30.21, where: "MIDDLE_HALF" });
  assert.equal(zonePosition(ZONE, 7074).where, "BELOW_ZONE");
  assert.equal(zonePosition(null, 7074).where, "UNKNOWN");
});

const inputs = (over = {}) => ({ market: sellersMarket(), map: okMap("DOWN"), volumeTurn: normVolumeTurn(vtBody(), T), engine29: noE29, v8: v8none, ...over });

test("GO: market + map + trigger, no blocker; records where in the zone", () => {
  const { record, nextState, events } = evaluateShadow({ nowMs: T, visit: VISIT, price: 7096.5, inputs: inputs() });
  assert.equal(record.read, "GO_SELLERS");
  assert.equal(record.go.pointsFromMid, -9.5);
  assert.deepEqual(record.go.triggers, ["E25_VOLUME_TURN"]);
  assert.equal(events[0].type, "GO"); assert.equal(nextState.go.side, "SELLERS");
  assert.equal(record.noTradingAuthority, true);
});

test("no GO: map against, no trigger, blocker, or market not decided", () => {
  assert.equal(evaluateShadow({ nowMs: T, visit: VISIT, price: 7100, inputs: inputs({ map: okMap("UP") }) }).record.read, "WAITING");
  const noTrig = inputs({ volumeTurn: normVolumeTurn(vtBody({ sequence: { state: "NONE" } }), T) });
  const r = evaluateShadow({ nowMs: T, visit: VISIT, price: 7100, inputs: noTrig }).record;
  assert.equal(r.read, "WAITING"); assert.deepEqual(r.tests.SELLERS.why, ["NO_TRIGGER"]);
  const blocked = inputs({ engine29: normEngine29(e29([], { inZoneRisk: "SHORT_RISK" }), { visitId: "E26V-1", nowMs: T }) });
  assert.ok(evaluateShadow({ nowMs: T, visit: VISIT, price: 7100, inputs: blocked }).record.tests.SELLERS.why.includes("E29_BLOCK"));
  const unk = inputs({ market: normMarket({ tactical1h: null, health: null, meter: null, nowMs: T }) });
  assert.equal(evaluateShadow({ nowMs: T, visit: VISIT, price: 7100, inputs: unk }).record.read, "UNKNOWN");
});

test("UNKNOWN map does not block; Engine 29 trap and v8 are triggers too", () => {
  const noVt = normVolumeTurn(vtBody({ sequence: { state: "NONE" } }), T);
  const viaTrap = inputs({ map: normMap(null), volumeTurn: noVt, engine29: normEngine29(e29([trap()]), { visitId: "E26V-1", nowMs: T }) });
  const r = evaluateShadow({ nowMs: T, visit: VISIT, price: 7100, inputs: viaTrap }).record;
  assert.equal(r.read, "GO_SELLERS"); assert.deepEqual(r.go.triggers, ["E29_TRAP"]);
  // v8 publishes "<SIDE>_CONFIRMED" (seen live Dec 14); a developing state is not a trigger
  assert.equal(normV8({ ok: true, state: "SELLERS_DEVELOPING", side: "SELLERS" }).side, null);
  assert.equal(normV8({ ok: true, state: "BUYERS_CONFIRMED", side: "SELLERS" }).side, null); // mismatch: not trusted
  const viaV8 = inputs({ volumeTurn: noVt, v8: normV8({ ok: true, state: "SELLERS_CONFIRMED", side: "SELLERS", confirmedAtBarCloseMs: T }) });
  assert.deepEqual(evaluateShadow({ nowMs: T, visit: VISIT, price: 7100, inputs: viaV8 }).record.go.triggers, ["V8_CONFIRMED"]);
});

test("GO holds for the visit, flips only when the other side passes, ends after 10 min out of the zone", () => {
  const first = evaluateShadow({ nowMs: T, visit: VISIT, price: 7096.5, inputs: inputs() });
  const later = evaluateShadow({ nowMs: T + 5 * 60_000, visit: VISIT, price: 7090, inputs: inputs({ volumeTurn: normVolumeTurn(null, T) }) }, first.nextState);
  assert.equal(later.record.read, "GO_SELLERS"); assert.equal(later.events.length, 0); assert.equal(later.record.go.price, 7096.5);
  const buyersMkt = normMarket({ ...marketRaw(60, 62, 60, 58), nowMs: T });
  const flip = evaluateShadow({ nowMs: T + 10 * 60_000, visit: VISIT, price: 7112, inputs: inputs({ market: buyersMkt, map: okMap("UP"),
    volumeTurn: normVolumeTurn(vtBody({ tenMinBurst: { candleUtc: iso(T), flipDirection: "TO_BUYERS" } }), T + 10 * 60_000) }) }, later.nextState);
  assert.equal(flip.events[0].type, "FLIP"); assert.equal(flip.record.go.side, "BUYERS"); assert.equal(flip.record.go.flipFrom, "SELLERS");
  const out = { id: null, active: false };
  const briefly = evaluateShadow({ nowMs: T + 15 * 60_000, visit: out, price: 7140, inputs: inputs() }, flip.nextState);
  assert.equal(briefly.events.length, 0); assert.equal(briefly.record.read, "OFF"); assert.equal(briefly.nextState.go.side, "BUYERS"); // kept
  const end = evaluateShadow({ nowMs: T + 21 * 60_000, visit: out, price: 7140, inputs: inputs() }, briefly.nextState);
  assert.equal(end.events[0].type, "VISIT_END"); assert.equal(end.events[0].goAtEnd, "BUYERS"); assert.equal(end.nextState, null);
  const newVisit = evaluateShadow({ nowMs: T + 25 * 60_000, visit: VISIT, price: 7100, inputs: inputs({ volumeTurn: normVolumeTurn(null, T) }) }, end.nextState);
  assert.equal(newVisit.record.go, null); assert.notEqual(newVisit.record.visitKey, first.record.visitKey); // a new visit starts clean
});

test("Engine 26 visit id switching inside one zone does not reset the shadow visit; a new zone does", () => {
  const first = evaluateShadow({ nowMs: T, visit: VISIT, price: 7096.5, inputs: inputs() });
  const switched = evaluateShadow({ nowMs: T + 5 * 60_000, visit: { ...VISIT, id: "E26V-OTHER" }, price: 7095, inputs: inputs({ volumeTurn: normVolumeTurn(null, T) }) }, first.nextState);
  assert.equal(switched.events.length, 0); assert.equal(switched.record.read, "GO_SELLERS"); assert.equal(switched.record.visitKey, first.record.visitKey);
  assert.equal(switched.record.engine26VisitId, "E26V-OTHER");
  const otherZone = evaluateShadow({ nowMs: T + 6 * 60_000, visit: { ...VISIT, zoneId: "Z2", id: "E26V-9" }, price: 7000, inputs: inputs({ volumeTurn: normVolumeTurn(null, T) }) }, switched.nextState);
  assert.equal(otherZone.events[0].type, "VISIT_END"); assert.equal(otherZone.record.go, null);
  // back in the same zone after a long gap with no cycle in between: old visit ends, new one starts
  const back = evaluateShadow({ nowMs: T + 30 * 60_000, visit: VISIT, price: 7100, inputs: inputs({ volumeTurn: normVolumeTurn(null, T) }) }, first.nextState);
  assert.equal(back.events[0].type, "VISIT_END"); assert.equal(back.record.go, null); assert.notEqual(back.record.visitKey, first.record.visitKey);
});

test("Engine 29 events match by zone or by Engine 26 visit id", () => {
  const byZone = normEngine29(e29([trap({ visitId: "E26V-OTHER", zoneId: "Z1" })]), { visitId: "E26V-1", zoneId: "Z1", nowMs: T });
  assert.deepEqual(byZone.triggerSides, ["SELLERS"]);
  const neither = normEngine29(e29([trap({ visitId: "E26V-OTHER", zoneId: "Z2" })]), { visitId: "E26V-1", zoneId: "Z1", nowMs: T });
  assert.deepEqual(neither.triggerSides, []);
});

test("visit from v8 output", () => {
  assert.deepEqual(visitFromV8({ visitId: "E26V-1", visitActive: true, zone: { low: 7082, high: 7130, midline: 7106 }, zoneId: "Z1" }), VISIT);
  assert.equal(visitFromV8({ visitId: "E26V-1", visitActive: true, zone: null }).active, false);
});

test("cycle: logs one line per 5m bucket in a visit plus every GO; nothing outside a visit; never throws", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e4shadow-"));
  const v8 = { ok: true, state: "WATCHING", side: null, visitId: "E26V-1", visitActive: true, zone: ZONE, zoneId: "Z1", price: 7096.5 };
  const deps = { dir, readMarketSources: () => marketRaw(26, 40, 40, 42), readVolumeTurn: () => vtBody(), readEngine29: async () => ({ unavailable: "ENGINE29_SUMMARY_NOT_BUILT" }) };
  const r1 = await runEngine4ShadowCycle({ nowMs: T, v8, deps });
  assert.equal(r1.read, "GO_SELLERS"); assert.equal(r1.inputs.map.status, "UNKNOWN"); // no Engine 22 in this test: UNKNOWN, does not block
  await runEngine4ShadowCycle({ nowMs: T + 60_000, v8, deps });        // same 5m bucket: not logged
  await runEngine4ShadowCycle({ nowMs: T + 5 * 60_000, v8, deps });    // next bucket: logged
  await runEngine4ShadowCycle({ nowMs: T + 6 * 60_000, v8: { ...v8, visitActive: false, visitId: null }, deps });  // just left: not logged
  await runEngine4ShadowCycle({ nowMs: T + 17 * 60_000, v8: { ...v8, visitActive: false, visitId: null }, deps }); // 11 min out: VISIT_END logged
  await runEngine4ShadowCycle({ nowMs: T + 18 * 60_000, v8: { ...v8, visitActive: false, visitId: null }, deps }); // outside: not logged
  const day = readDay(dir, "2026-12-15");
  assert.equal(day.lines.length, 3);
  assert.equal(day.lines[0].events[0].type, "GO");
  assert.equal(day.lines[2].events[0].type, "VISIT_END");
  const bad = await runEngine4ShadowCycle({ nowMs: T + 30 * 60_000, v8, deps: { ...deps, readMarketSources: () => { throw new Error("boom"); }, readEngine29: async () => { throw new Error("boom"); } } });
  assert.equal(bad.inputs.market.control, "UNKNOWN"); assert.equal(bad.inputs.engine29.reason, "ENGINE29_SUMMARY_READ_FAILED");
  const broken = await runEngine4ShadowCycle({ nowMs: T, v8, deps: { ...deps, readState: () => { throw new Error("disk"); } } });
  assert.equal(broken, null); // anything else: logged to console, never thrown
  const inp = buildInputs({ nowMs: T, v8, card: null, market: marketRaw(26, 40, 40, 42), volumeTurnBody: null, engine29: { unavailable: "X" }, visitId: "E26V-1" });
  assert.equal(inp.engine29.reason, "X");
});

import { outcome, scoreDay } from "../logic/engine4/shadow/score.js";

test("scoring: +4 before -4 is RIGHT, adverse first in the same bar counts first, +10/+30/+60 in the signal's direction", () => {
  const t0 = T / 1000;
  const bar = (i, o, h, l, c) => ({ time: t0 + i * 60, open: o, high: h, low: l, close: c });
  const down = Array.from({ length: 61 }, (_, i) => bar(i, 7100 - i * 0.2, 7100.5 - i * 0.2, 7099 - i * 0.2, 7099.8 - i * 0.2));
  const o = outcome(down, T, 7100, "SELLERS");
  assert.equal(o.result, "RIGHT"); assert.ok(o.after10 > 0 && o.after30 > o.after10);
  assert.equal(outcome(down, T, 7100, "BUYERS").result, "WRONG");
  const whip = [bar(0, 7100, 7105, 7095, 7100)];
  assert.equal(outcome(whip, T, 7100, "SELLERS").result, "WRONG"); // conservative
  assert.equal(outcome([], T, 7100, "SELLERS").result, "NO_DATA");
});

test("scoreDay: shadow GO vs v8 in the same visit, minutes apart, why-not for a visit without GO", () => {
  const t0 = T / 1000;
  const bars = Array.from({ length: 120 }, (_, i) => ({ time: t0 + i * 60, open: 7100 - i * 0.2, high: 7100.5 - i * 0.2, low: 7099 - i * 0.2, close: 7099.8 - i * 0.2 }));
  const go = { type: "GO", visitKey: "Z1@a", side: "SELLERS", atMs: T, at: iso(T), price: 7100, pointsFromMid: -6, where: "MIDDLE_HALF", triggers: ["E25_VOLUME_TURN"] };
  const lines = [
    { visitKey: "Z1@a", zone: ZONE, read: "GO_SELLERS", events: [go], inputs: { market: { control: "SELLERS" }, v8: { side: null } } },
    { visitKey: "Z1@a", zone: ZONE, read: "GO_SELLERS", events: [], inputs: { market: { control: "SELLERS" }, v8: { side: "SELLERS", confirmedAt: iso(T + 20 * 60_000) } } },
    { visitKey: "Z2@b", zone: ZONE, read: "WAITING", events: [], tests: { SELLERS: { why: ["NO_TRIGGER"] } }, inputs: { market: { control: "SELLERS" }, v8: { side: null } } },
  ];
  const out = scoreDay({ date: "2026-12-15", lines, bars1m: bars });
  assert.equal(out.summary.shadowGos, 1); assert.equal(out.summary.v8Confirms, 1);
  assert.equal(out.visits[0].gos[0].vsV8Min, -20); assert.equal(out.visits[0].gos[0].result, "RIGHT");
  assert.equal(out.visits[1].whyNot, "NO_TRIGGER");
});
