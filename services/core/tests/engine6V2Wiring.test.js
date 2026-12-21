// Engine 6 v2.3 (market only) — synthetic fixtures only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import {
  decideEngine6V2, engine6V2Permission, engine6V2Enabled, engine6V2GoLimitSlot, priceVsEntryArea, isEngine6V2FinalDenial,
  activeMoveReceipt, engine6ActiveMoveVetoEnabled, engine6E4MemoryEnabled, engine4MemoryFor, E4_MEMORY_CONFIG,
} from "../logic/engine6/v2/engine6V2.js";
import { selectEngine6PaperPermission } from "../logic/engine6/engine3V7LiveGate.js";
import { stepWorkingOrder } from "../logic/engine28GoLimit/workingOrder.js";
import { isLockedEngine6PaperPackageValid } from "../logic/engine26/strategy1/buildEngine26BPipeline.js";

const MIN = 60000;
const NOW = Math.floor(Date.now() / MIN) * MIN; // real clock: the final permission checks record freshness
const GO_START = NOW - 10 * MIN;
const ZONE = { low: 7335.25, high: 7373.25, midline: 7354.25, id: "Z1" };
const ID = { contract: "ESH7", candidateId: "C1", zoneId: "Z1", visitId: "V1" };
const ON = { ENGINE6_V2_LIVE_ENABLED: "1" };

function v8(side = "LONG", extra = {}) {
  const area = side === "LONG" ? { low: 7335.25, high: 7363.75 } : { low: 7344.75, high: 7373.25 };
  return {
    schema: "engine3.v8.record.v1", ok: true, healthy: true, asOfMs: NOW, call: side, entryOk: true, identity: { ...ID },
    go: { active: true, key: `Z1|${side}|${GO_START}`, side, startMs: GO_START }, entryArea: area, zone: ZONE,
    cage: { locks: [{ name: "ENGINE22_COUNT_OK", pass: true }] },
    facts: { last10m: [{ start: new Date(NOW - 20 * MIN).toISOString() }, { start: new Date(NOW - 10 * MIN).toISOString() }] }, ...extra,
  };
}
function e4(side = "BUYERS", extra = {}) {
  const a = GO_START - 20 * MIN, b = GO_START - 10 * MIN;
  return {
    schema: "engine4.v8.record.v1", ok: true, health: { ok: true }, evaluatedAt: new Date(NOW).toISOString(), side, state: `${side}_CONFIRMED`,
    candidateId: "C1", zoneId: "Z1", visitId: "V1", visitActive: true, visitStartedAt: new Date(GO_START - 60 * MIN).toISOString(),
    bar1: { startMs: a, closeTimeMs: a + 5 * MIN, side }, bar2: { startMs: b, closeTimeMs: b + 5 * MIN, side }, confirmedAtBarCloseMs: b + 5 * MIN,
    ...extra,
  };
}
function feed(value = "NONE", phase = "NEGOTIATING", extra = {}) {
  return { latest: { contract: "ESH7", freshness: { status: "OK" }, activeMove: { value, phase, candleCloseUtc: new Date(NOW - 5 * MIN).toISOString(), ...extra } } };
}
const CAND = { candidateId: "C1", zoneId: "Z1", active: true };
const OLD_TRADE = { entry: { entryTime: new Date(GO_START - 120 * MIN).toISOString() }, status: "CLOSED" };
function decide(over = {}) {
  return decideEngine6V2({ engine3V8: v8(), engine4V8: e4(), engine29Feed: feed(), candidate: CAND, livePrice: 7350,
    strategyTrades: [OLD_TRADE], openTradeDirection: null, killSwitch: false, nowMs: NOW, activeMoveVeto: true, ...over });
}
const BUILT = { laneId: "minute", symbol: "ES", strategyId: "intraday_scalp@10m", engine15FastLaneExcluded: true,
  strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } }, blockers: [], countGate: { status: "OK" } };
const permit = (record, over = {}) => engine6V2Permission({ env: ON, built: BUILT, record, engine26LocationCandidate: CAND, engine3V8: v8(), nowMs: NOW, ...over });

test("switch is OFF unless explicitly on", () => {
  assert.equal(engine6V2Enabled({}), false);
  assert.equal(engine6V2Enabled({ ENGINE6_V2_LIVE_ENABLED: "yes" }), true);
  assert.equal(engine6V2Enabled({ ENGINE6_V2_LIVE_ENABLED: "maybe" }), false);
});

test("order rule (market only): inside -> MARKET; past the area -> no order for now; moved against -> no order", () => {
  const r = decide();
  assert.equal(r.action, "MARKET_ALLOW");
  assert.equal(r.final, true);
  assert.equal(r.checkId, `Z1|LONG|${GO_START}@${NOW}`);
  const past = decide({ livePrice: 7370 });
  assert.equal(past.action, "STAND_DOWN");
  assert.ok(past.reasons.includes("PRICE_PAST_ENTRY_AREA_LIMIT_NOT_ENABLED"));
  assert.ok(decide({ livePrice: 7330 }).reasons.includes("PRICE_MOVED_AGAINST_NO_ORDER"));
  assert.ok(decide({ livePrice: null }).reasons.includes("LIVE_PRICE_OR_ENTRY_AREA_UNKNOWN"));
  assert.equal(priceVsEntryArea("SHORT", 7380, { low: 7344.75, high: 7373.25 }), "BEYOND_AGAINST");
  assert.equal(decide({ engine3V8: v8("SHORT"), engine4V8: e4("SELLERS"), livePrice: 7360 }).action, "MARKET_ALLOW");
});

test("owner Dec 20: the Active Move veto is OFF by default — a running move against the trade does not block", () => {
  assert.equal(engine6ActiveMoveVetoEnabled({}), false);
  assert.equal(engine6ActiveMoveVetoEnabled({ ENGINE6_ACTIVE_MOVE_VETO_ENABLED: "1" }), true);
  const off = decide({ engine29Feed: feed("DOWN", "RUNNING"), activeMoveVeto: undefined });
  assert.equal(off.action, "MARKET_ALLOW");
  assert.equal(off.activeMoveVeto, false);
  assert.equal(off.activeMove.reason, "ACTIVE_MOVE_VETO_OFF");
  assert.equal(decide({ engine29Feed: feed("DOWN", "RUNNING"), activeMoveVeto: false }).action, "MARKET_ALLOW");
});

test("veto switched ON: fresh RUNNING against blocks; everything else abstains", () => {
  assert.ok(decide({ engine29Feed: feed("DOWN", "RUNNING") }).reasons.includes("OPPOSES_RUNNING_ACTIVE_MOVE"));
  assert.equal(decide({ engine29Feed: feed("DOWN", "RUNNING") }).action, "STAND_DOWN");
  const allow = {
    aligned: feed("UP", "RUNNING"), fading: feed("DOWN", "FADING"), missing: null, noPhase: feed("DOWN", null),
    old: feed("DOWN", "RUNNING", { candleCloseUtc: new Date(NOW - 50 * MIN).toISOString() }),
    future: feed("DOWN", "RUNNING", { candleCloseUtc: new Date(NOW + 5 * MIN).toISOString() }),
  };
  const stale = feed("DOWN", "RUNNING"); stale.latest.freshness.status = "STALE"; allow.stale = stale;
  const other = feed("DOWN", "RUNNING"); other.latest.contract = "ESM7"; allow.otherContract = other;
  for (const [name, f] of Object.entries(allow)) assert.equal(decide({ engine29Feed: f }).action, "MARKET_ALLOW", name);
  assert.equal(activeMoveReceipt(allow.future, { nowMs: NOW }).receipt, null);
});

test("Engine 4 must confirm the same side, candidate, zone and visit, healthy, active, CONFIRMED, two completed bars", () => {
  const bad = {
    opposite: e4("SELLERS"), none: e4("BUYERS", { side: null, state: "NONE" }), otherVisit: e4("BUYERS", { visitId: "V0" }),
    otherCandidate: e4("BUYERS", { candidateId: "C0" }), otherZone: e4("BUYERS", { zoneId: "Z0" }), noBar2: e4("BUYERS", { bar2: null }),
    stale: e4("BUYERS", { evaluatedAt: new Date(NOW - 10 * MIN).toISOString() }), developing: e4("BUYERS", { state: "BUYERS_DEVELOPING" }),
    noHealth: e4("BUYERS", { health: undefined }), notActive: e4("BUYERS", { visitActive: undefined }), noSchema: e4("BUYERS", { schema: undefined }),
    missing: null,
  };
  for (const [name, x] of Object.entries(bad)) assert.equal(decide({ engine4V8: x }).action, "STAND_DOWN", name);
});

test("Engine 3 v8 must be a consistent, healthy, fresh, active GO", () => {
  const bad = {
    missing: null, entryNotOk: v8("LONG", { entryOk: false }), unhealthy: v8("LONG", { healthy: false }),
    stale: v8("LONG", { asOfMs: NOW - 10 * MIN }), noGo: v8("LONG", { go: { active: false } }),
    noContract: v8("LONG", { identity: { ...ID, contract: null } }), callVsGo: v8("LONG", { call: "SHORT" }),
    wrongSchema: v8("LONG", { schema: "engine3.v7" }), badKey: v8("LONG", { go: { active: true, key: "Z9|LONG|1", side: "LONG", startMs: GO_START } }),
    countMissing: v8("LONG", { cage: { locks: [] } }), countFails: v8("LONG", { cage: { locks: [{ name: "ENGINE22_COUNT_OK", pass: false }] } }),
    no10m: v8("LONG", { facts: { last10m: [] } }),
  };
  for (const [name, x] of Object.entries(bad)) assert.equal(decide({ engine3V8: x }).action, "STAND_DOWN", name);
});

test("safety and one entry per GO", () => {
  assert.equal(decide({ killSwitch: true }).action, "STAND_DOWN");
  assert.equal(decide({ candidate: { ...CAND, candidateId: "C9" } }).action, "STAND_DOWN");
  assert.equal(decide({ candidate: { ...CAND, terminal: true } }).action, "STAND_DOWN");
  assert.equal(decide({ candidate: null }).action, "STAND_DOWN");
  assert.equal(decide({ openTradeDirection: "LONG" }).action, "STAND_DOWN");
  const traded = { entry: { entryTime: new Date(GO_START + 2 * MIN).toISOString() }, status: "CLOSED" };
  assert.ok(decide({ strategyTrades: [OLD_TRADE, traded] }).reasons.includes("GO_ALREADY_TRADED"));
  assert.ok(decide({ strategyTrades: [{ status: "CLOSED" }] }).reasons.includes("GO_ALREADY_TRADED")); // unknown entry time = assume traded
  assert.ok(decide({ strategyTrades: null }).reasons.includes("TRADE_HISTORY_UNAVAILABLE"));
  assert.equal(decide({ strategyTrades: [] }).action, "MARKET_ALLOW");
});

test("permission: v2 only while ON, no GO-limit backup needed, denial final", () => {
  const conf = (record, e3 = v8()) => ({ context: { reaction: { engine6V2: record, engine3V8: e3, engine6GoLimit: { action: "RETEST_LIMIT_ALLOW" } } } });
  const p = selectEngine6PaperPermission({ env: ON, built: BUILT, confluence: conf(decide()), engine26LocationCandidate: CAND });
  assert.equal(p.allowed, true);
  assert.equal(p.direction, "LONG");
  assert.equal(p.entryType, "MARKET");
  assert.equal(p.retestLimit, null);
  assert.equal(p.realExecutionAllowed, false);
  assert.equal(p.engine6V2.final, true);
  assert.equal(p.engine6V2.orderType, "MARKET");
  const q = selectEngine6PaperPermission({ env: ON, built: { ...BUILT, allowed: true, decision: "FAST_INTRADAY_PAPER_ALLOW", locked: true },
    confluence: conf(decide({ engine29Feed: feed("DOWN", "RUNNING") })), engine26LocationCandidate: CAND });
  assert.equal(q.allowed, false);
  assert.equal(q.locked, false);
  assert.ok(q.blockers.includes("OPPOSES_RUNNING_ACTIVE_MOVE"));
  assert.equal(isEngine6V2FinalDenial(q), true);
  const m = selectEngine6PaperPermission({ env: ON, built: { ...BUILT, allowed: true }, confluence: { context: { reaction: {} } }, engine26LocationCandidate: CAND });
  assert.equal(m.allowed, false);
  assert.ok(m.blockers.includes("ENGINE6_V2_RECORD_MISSING"));
});

test("permission: the allow carries Engine 6's own package marker that Engine 26B accepts", () => {
  const ok = permit(decide());
  assert.equal(ok.locked, true);
  assert.equal(ok.lockSource, "ENGINE6_V2_FINAL");
  assert.equal(isLockedEngine6PaperPackageValid({ paper: ok }), true);
  assert.equal(isLockedEngine6PaperPackageValid({ paper: permit(decide({ livePrice: 7370 })) }), false);
});

test("permission: inherited hard blockers, kill switch, count, invalidation truth deny", () => {
  const r = decide();
  for (const b of ["ENGINE8_KILL_SWITCH_ACTIVE", "CANDIDATE_INVALIDATED", "ENGINE26_CANDIDATE_STALE", "EVENT_BLACKOUT", "ENGINE7_RISK_LIMIT_HIT", "ENGINE8_PAPER_OPERATOR_DISABLED"]) {
    assert.equal(permit(r, { built: { ...BUILT, blockers: [b] } }).allowed, false, b);
  }
  assert.equal(permit(r, { built: { ...BUILT, blockers: ["ENGINE3_V5_NOT_CONFIRMED"] } }).allowed, true); // old direction judgment not carried
  assert.equal(permit(r, { env: { ...ON, ENGINE8_KILL_SWITCH: "1" } }).allowed, false);
  assert.equal(permit(r, { built: { ...BUILT, countGate: { status: "UNCERTAIN" } } }).allowed, false);
  assert.equal(permit(r, { built: { ...BUILT, strategy1Phase4Contract: {} } }).allowed, false);
});

test("permission (E): same cycle, same identity, same GO, live candidate, final record only", () => {
  const r = decide();
  const deny = {
    otherCycle: { engine3V8: v8("LONG", { asOfMs: NOW + 1000 }) },
    noV8: { engine3V8: null },
    visitChanged: { engine3V8: v8("LONG", { identity: { ...ID, visitId: "V2" } }) },
    contractChanged: { engine3V8: v8("LONG", { identity: { ...ID, contract: "ESM7" } }) },
    goChanged: { engine3V8: v8("LONG", { go: { active: true, key: `Z1|LONG|${GO_START + MIN}`, side: "LONG", startMs: GO_START + MIN } }) },
    goEnded: { engine3V8: v8("LONG", { go: { active: false } }) },
    candidateChanged: { engine26LocationCandidate: { ...CAND, candidateId: "C2" } },
    zoneChanged: { engine26LocationCandidate: { ...CAND, zoneId: "Z2" } },
    candidateTerminal: { engine26LocationCandidate: { ...CAND, terminal: true } },
    candidateInactive: { engine26LocationCandidate: { ...CAND, active: false } },
    stale: { nowMs: NOW + 10 * MIN },
    future: { nowMs: NOW - 10 * MIN },
  };
  for (const [name, o] of Object.entries(deny)) assert.equal(permit(r, o).allowed, false, name);
  assert.equal(permit({ ...r, final: false }).allowed, false);
  assert.equal(permit({ ...r, schema: "x" }).allowed, false);
  const ok = permit(r, { built: { ...BUILT, candidateId: "OLD" } });
  assert.equal(ok.allowed, true);
  assert.equal(ok.candidateId, "C1");
});

test("OFF: selectEngine6PaperPermission ignores Engine 6 v2 entirely", () => {
  const built = { ...BUILT, allowed: false, decision: "PAPER_STAND_DOWN" };
  assert.equal(selectEngine6PaperPermission({ env: {}, built, confluence: { context: { reaction: { engine6V2: decide() } } } }), built);
});

test("while ON the old GO-limit slot never places an order, even with a READY adapter", () => {
  const slot = engine6V2GoLimitSlot(decide({ livePrice: 7370 }));
  assert.equal(slot.action, "NONE");
  const step = stepWorkingOrder({ store: null, decision: slot,
    engine8PaperOrder: { retestLimit: { goKey: `Z1|LONG|${GO_START}`, side: "LONG", limitPrice: 7363.75, adapterStatus: "READY_TO_CREATE_PAPER_ORDER", adapterExecutable: true } },
    bars1m: [], nowMs: NOW });
  assert.deepEqual(Object.keys(step.store.orders), []);
});

test("never throws on garbage", () => {
  assert.equal(decideEngine6V2({ engine3V8: "x", engine4V8: 5, engine29Feed: [], nowMs: NOW }).action, "STAND_DOWN");
  assert.equal(decideEngine6V2().action, "STAND_DOWN");
  assert.equal(engine6V2Permission({ env: ON, built: null, record: null }).allowed, false);
});

// ---------- Engine 4 memory (switch ENGINE6_E4_MEMORY_ENABLED, OFF by default) ----------
// A memory entry as Engine 4 would publish it: its own completed 5m pair on that side, in the visit.
function mem(side, confirmedCloseMs, extra = {}) {
  const b = confirmedCloseMs - 5 * MIN, a = b - 5 * MIN;
  return { side, candidateId: "C1", zoneId: "Z1", visitId: "V1", confirmedAtBarCloseMs: confirmedCloseMs,
    bar1: { startMs: a, closeTimeMs: a + 5 * MIN, side }, bar2: { startMs: b, closeTimeMs: b + 5 * MIN, side }, ...extra };
}
// Engine 4 now quiet (NONE) but it confirmed BUYERS 30 min ago in this visit.
const quietE4 = (book, extra = {}) => e4("BUYERS", { side: null, state: "NONE", bar1: null, bar2: null, confirmedAtBarCloseMs: null, lastConfirmedBySide: book, ...extra });

test("memory switch is OFF by default; OFF = a quiet Engine 4 means no trade (today's rule)", () => {
  assert.equal(engine6E4MemoryEnabled({}), false);
  assert.equal(engine6E4MemoryEnabled({ ENGINE6_E4_MEMORY_ENABLED: "1" }), true);
  const book = { BUYERS: mem("BUYERS", NOW - 30 * MIN) };
  assert.equal(decide({ engine4V8: quietE4(book) }).action, "STAND_DOWN");
  assert.equal(decide({ engine4V8: quietE4(book), e4Memory: false }).action, "STAND_DOWN");
});

test("memory ON: a same-side, same-visit confirmation within 60 min qualifies (the Dec 17 03:20 case)", () => {
  const r = decide({ engine4V8: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN) }), e4Memory: true });
  assert.equal(r.action, "MARKET_ALLOW");
  assert.equal(r.engine4Source, "MEMORY");
  assert.equal(r.engine4MemoryAtMs, NOW - 30 * MIN);
  // a current confirmation still wins and is labelled CURRENT
  assert.equal(decide({ e4Memory: true }).engine4Source, "CURRENT");
  // the final permission accepts it the same way
  const p = engine6V2Permission({ env: ON, built: BUILT, record: r, engine26LocationCandidate: CAND, engine3V8: v8(), nowMs: NOW });
  assert.equal(p.allowed, true);
});

test("memory ON: never the wrong side, another visit, too old, future, bad bars, or a sick Engine 4", () => {
  const cases = {
    wrongSide: quietE4({ SELLERS: mem("SELLERS", NOW - 30 * MIN) }),
    nothing: quietE4({}),
    notPublished: quietE4(undefined),
    otherVisit: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN, { visitId: "V0" }) }),
    otherCandidate: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN, { candidateId: "C0" }) }),
    tooOld: quietE4({ BUYERS: mem("BUYERS", NOW - 61 * MIN) }),
    future: quietE4({ BUYERS: mem("BUYERS", NOW + 5 * MIN) }),
    barsWrongSide: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN, { bar2: { startMs: NOW - 40 * MIN, closeTimeMs: NOW - 35 * MIN, side: "SELLERS" } }) }),
    beforeVisit: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN) }, { visitStartedAt: new Date(NOW - 20 * MIN).toISOString() }),
    e4Unhealthy: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN) }, { health: { ok: false } }),
    e4Stale: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN) }, { evaluatedAt: new Date(NOW - 10 * MIN).toISOString() }),
    visitEnded: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN) }, { visitActive: false }),
    e4OnOtherVisit: quietE4({ BUYERS: mem("BUYERS", NOW - 30 * MIN) }, { visitId: "V2" }),
  };
  for (const [name, x] of Object.entries(cases)) assert.equal(decide({ engine4V8: x, e4Memory: true }).action, "STAND_DOWN", name);
  // exactly 60 min old still counts
  assert.equal(decide({ engine4V8: quietE4({ BUYERS: mem("BUYERS", NOW - 60 * MIN) }), e4Memory: true }).action, "MARKET_ALLOW");
});

test("memory ON: a newer opposite confirmation cancels it (owner to confirm; Engine 20 replays both)", () => {
  const book = { BUYERS: mem("BUYERS", NOW - 40 * MIN), SELLERS: mem("SELLERS", NOW - 20 * MIN) };
  const r = decide({ engine4V8: quietE4(book), e4Memory: true });
  assert.equal(r.action, "STAND_DOWN");
  assert.ok(r.reasons.join(",").includes("ENGINE4_MEMORY_CANCELLED_BY_NEWER_OPPOSITE"));
  // an OLDER opposite read does not cancel
  const older = { BUYERS: mem("BUYERS", NOW - 20 * MIN), SELLERS: mem("SELLERS", NOW - 40 * MIN) };
  assert.equal(decide({ engine4V8: quietE4(older), e4Memory: true }).action, "MARKET_ALLOW");
  // the "no cancel" variant (what the backtest ran) keeps the memory
  const m = engine4MemoryFor(quietE4(book), "BUYERS", ID, { nowMs: NOW, cfg: { ...E4_MEMORY_CONFIG, oppositeCancels: false } });
  assert.equal(m.ok, true);
  // a 30-minute window variant
  assert.equal(engine4MemoryFor(quietE4({ BUYERS: mem("BUYERS", NOW - 40 * MIN) }), "BUYERS", ID, { nowMs: NOW, cfg: { ...E4_MEMORY_CONFIG, windowMin: 30 } }).ok, false);
});

test("owner Dec 21: a candidate with an invalidatedAt stamp is never traded (decision and final check)", () => {
  const stamped = { ...CAND, invalidatedAt: new Date(NOW - 2 * MIN).toISOString() };
  const r = decide({ candidate: stamped });
  assert.equal(r.action, "STAND_DOWN");
  assert.ok(r.reasons.includes("ENGINE26_CANDIDATE_TERMINAL_OR_INVALID"));
  const ok = decide();
  assert.equal(engine6V2Permission({ env: ON, built: BUILT, record: ok, engine26LocationCandidate: stamped, engine3V8: v8(), nowMs: NOW }).allowed, false);
  assert.equal(decide({ candidate: { ...CAND, invalidatedAt: null } }).action, "MARKET_ALLOW");
});
