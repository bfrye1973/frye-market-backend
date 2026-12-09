// GO limit backup (owner Dec 8 2026 17:18 AZ; design #645 comment 7529598657). Synthetic fixtures only.
// Engine 6: INSIDE -> market path, BEYOND_FAVORABLE -> RETEST_LIMIT_ALLOW (checks), BEYOND_AGAINST -> no entry,
// GO end -> cancel. Engine 8: WORKING limit, fills only on a completed 1m bar through the limit at the limit,
// idempotent per GO, counts as the open trade, cancels on Engine 6 cancel / kill switch / another trade.
// Flag ENGINE6_GO_LIMIT_BACKUP_ENABLED OFF: identical to main.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { goLimitEnabled, GO_LIMIT_FLAG, goLimitDir } from "../logic/engine28GoLimit/goLimitConfig.js";
import { evaluateGoLimit, applyGoLimitToPermission, wrapEngine8OrderForRetest, openTradeDirectionOf, goKeyOf, limitPlacement } from "../logic/engine28GoLimit/engine6GoLimit.js";
import { pullbackVolume } from "../logic/engine28GoLimit/pullbackVolume.js";
import { stepWorkingOrder, applyFillResult, findLimitFill, alertFor, emptyStore, activeOrder } from "../logic/engine28GoLimit/workingOrder.js";
import { runGoLimitCycle, goLimitMarketBlock } from "../logic/engine28GoLimit/goLimitCycle.js";
import { executeRetestLimitFill } from "../logic/engine28GoLimit/retestLimitFillRoute.js";
import { readWorkingOrderStore, writeWorkingOrderStore, withWorkingOrderStoreLock } from "../logic/engine28GoLimit/workingOrderStore.js";
const putStore = (s, f) => writeWorkingOrderStore(s, f, { expectedVersion: readWorkingOrderStore(f).version });
const tmpFile = (tag) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), `e28-gl-${tag}-`)), "working-orders.json");

// Engine 8 PAPER stores resolve their folder when first loaded: point them at a temp folder before any trading
// module is imported (never the real /var/data paths).
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "e28-gl-"));
process.env.ENGINE8_PAPER_DATA_DIR = TMP;
process.env.TRADE_JOURNAL_DIR = path.join(TMP, "journal");
process.on("exit", () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* temp */ } });

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORE = path.resolve(HERE, "..");
const ON = { [GO_LIMIT_FLAG]: "1" };
const OFF = {};
const MIN = 60000;
const T0 = Date.parse("2026-12-08T16:00:00Z"); // GO start (09:00 AZ)
const iso = (ms) => new Date(ms).toISOString();

function goRec(over = {}) {
  return { active: true, side: "LONG", grade: "A", startedAtMs: T0, startPrice: 7228, maxMinutes: 60, endReason: null, endDetail: null,
    zone: { low: 7186, high: 7226, midline: 7206, band: 8 }, entryArea: { low: 7186, high: 7234, bufferSide: "ABOVE" },
    limitPrice: 7234, priceVsEntryArea: "BEYOND_FAVORABLE", visitId: "V1", ...over };
}
const v7Of = (go, now) => ({ ok: true, health: { ok: true }, evaluatedAt: iso(now), go });
const NOW = T0 + 20 * MIN;
const E4 = (side) => ({ side, state: side ? `${side}_CONFIRMED` : "NONE" });
const rvFading = (b) => ({ rv: b.startSec * 1000 < T0 + 10 * MIN ? 1.5 : 0.5, sessions: 10 });
const rvRising = () => ({ rv: 1.2, sessions: 10 });
const bars5m = [0, 5, 10, 15].map((m, i) => ({ time: (T0 + m * MIN) / 1000, high: [7240, 7252, 7246, 7241][i], low: [7228, 7238, 7236, 7235][i], volume: 1000 }));
const evalArgs = (over = {}) => ({ v7: v7Of(goRec(over.go), NOW), engine4V8: E4(null), bars5m, relVolOf: rvFading, openTradeDirection: null, store: emptyStore(), evaluationTimeMs: NOW, ...over.args });

// Live-gate stand-down permission when price is beyond the buffer (the blockers the retest replaces).
const standDown = (extra = []) => ({ decision: "PAPER_STAND_DOWN", allowed: false, paperAllowed: false, direction: "NONE", engine3Source: "v7",
  blockers: ["ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND", "ENGINE4_V8_NOT_CONFIRMED", "ENGINE4_V7_LIVE_NOT_CONFIRMED", ...extra], reasonCodes: ["ENGINE3_V7_LIVE_STAND_DOWN"] });
const adapterReady = () => ({ status: "READY_TO_CREATE_PAPER_ORDER", executable: true, direction: "LONG", candidateId: "C1", planId: "P1", zoneId: "Z1",
  officialStopPrice: 7167.75, officialEntryPrice: 7240, officialTargets: [{ targetId: "T1", price: 7290 }, { targetId: "T2", price: 7310 }] });

// ---------------- flag ----------------
test("flag: OFF by default; only an explicit 1/true/yes/on turns it on", () => {
  assert.equal(goLimitEnabled({}), false);
  for (const v of ["", "0", "no", "off", "enabled", "Y"]) assert.equal(goLimitEnabled({ [GO_LIMIT_FLAG]: v }), false, v);
  for (const v of ["1", "true", "YES", " on "]) assert.equal(goLimitEnabled({ [GO_LIMIT_FLAG]: v }), true, v);
  assert.match(goLimitDir({ ENGINE8_PAPER_DATA_DIR: "/x/paper" }), /\/x\/paper\/go-limit$/);
});

// ---------------- flag OFF = main ----------------
test("flag OFF: permission, adapter result, bridge step and fill route are untouched (same objects, nothing read)", async () => {
  const goLimit = evaluateGoLimit(evalArgs());
  assert.equal(goLimit.action, "RETEST_LIMIT_ALLOW");
  for (const perm of [standDown(), { ...standDown(), allowed: true, decision: "FAST_INTRADAY_PAPER_ALLOW" }, null]) {
    assert.equal(applyGoLimitToPermission({ env: OFF, permission: perm, goLimit }), perm);
  }
  const permOn = applyGoLimitToPermission({ env: ON, permission: standDown(), goLimit });
  const order = adapterReady();
  assert.equal(wrapEngine8OrderForRetest({ env: OFF, engine8PaperOrder: order, permission: permOn }), order);
  let read = 0;
  const r = await runGoLimitCycle({ env: OFF, snapshot: {}, readStore: () => { read += 1; return { status: "MISSING", store: emptyStore() }; } });
  assert.equal(r, null);
  assert.equal(read, 0, "OFF reads no store");
  let called = 0;
  const route = await executeRetestLimitFill({ env: OFF, goKey: "GO-1-LONG", runGateway: async () => { called += 1; } });
  assert.equal(route.status, 409);
  assert.equal(route.body.reason, "ENGINE6_GO_LIMIT_BACKUP_DISABLED");
  assert.equal(called, 0);
});

test("flag OFF: every hook in the snapshot builder, bridge, gateway and executor is behind the flag", () => {
  const snap = fs.readFileSync(path.join(CORE, "jobs/buildStrategySnapshot.js"), "utf8");
  assert.match(snap, /\.\.\.\(goLimitEnabled\(process\.env\) \? \{ openTradeDirection: openTradeDirectionOf\(engine26OpenPaperTrades\) \} : \{\}\)/);
  const block = snap.slice(snap.indexOf("GO limit backup, Engine 6 side"));
  assert.match(block.slice(0, 600), /if \(goLimitEnabled\(process\.env\)\) \{/);
  assert.equal((snap.match(/engine6GoLimit =/g) || []).length, 1, "published only inside the flag block");
  assert.match(snap, /wrapEngine8OrderForRetest\(\{\s*env: process\.env/);
  const gate = fs.readFileSync(path.join(CORE, "logic/engine6/engine3V7LiveGate.js"), "utf8");
  assert.match(gate, /if \(!engine3V7LiveEnabled\(env\)\) return built;[\s\S]{0,700}return applyGoLimitToPermission\(\{ env, permission: live,/);
  const bridge = fs.readFileSync(path.join(CORE, "jobs/autoExecuteCanonicalPaperTrade.js"), "utf8");
  assert.match(bridge, /if \(goLimitEnabled\(process\.env\)\) \{\s*try \{\s*const \{ goLimitMarketBlock \} = await import/);
  assert.doesNotMatch(bridge, /runGoLimitCycle|fetch\(.*go-limit/, "the bridge never waits on the limit cycle");
  const runner = fs.readFileSync(path.join(CORE, "routes/runAllEngines.js"), "utf8");
  const s4 = runner.indexOf('name: "engine8_auto_paper_execution"'), s4b = runner.indexOf('name: "engine8_go_limit_backup"');
  assert.ok(s4 > 0 && s4b > s4, "step 4B runs after the market path");
  assert.match(runner.slice(s4b - 900, s4b), /ENGINE6_GO_LIMIT_BACKUP_ENABLED/);
  assert.match(bridge, /goLimitReport \? \{ \.\.\.payload, goLimit: goLimitReport \} : payload/);
  assert.match(bridge, /if \(goLimitReport\?\.blockMarket === true\)/);
  const gw = fs.readFileSync(path.join(CORE, "logic/trading/runEngine8PaperExecution.js"), "utf8");
  assert.match(gw, /"CANONICAL_RETEST_LIMIT_FILL_ROUTE" &&\s*engine8PaperOrder\?\.entryType ===\s*"RETEST_LIMIT" &&\s*goLimitEnabled\(process\.env\)/);
  const ex = fs.readFileSync(path.join(CORE, "logic/trading/engine8PaperExecutor.js"), "utf8");
  assert.match(ex, /engine8PaperOrder\?\.entryType !== "RETEST_LIMIT" \|\|\s*!engine8PaperOrder\?\.limitFill \|\|\s*!goLimitEnabled\(process\.env\)/);
});

test("flag OFF: v7 output with and without the open-trade report differs only when the flag passes it", async () => {
  const { openTradeDirectionOf: dirOf } = await import("../logic/engine28GoLimit/engine6GoLimit.js");
  assert.equal(dirOf([{ status: "OPEN", direction: "SHORT" }]), "SHORT");
  assert.equal(dirOf([{ status: "CLOSED", direction: "SHORT" }]), null);
  assert.equal(dirOf([]), null);
  assert.equal(dirOf(null), null);
});

test("Engine 6 select: flag OFF -> the live-gate permission exactly; ON + v7 live + ALLOW -> RETEST_LIMIT allow", async () => {
  const { selectEngine6PaperPermission } = await import("../logic/engine6/engine3V7LiveGate.js");
  const built = { laneId: "minute", symbol: "ES", strategyId: "intraday_scalp@10m", engine15FastLaneExcluded: true, targetPoints: 50, decision: "PAPER_STAND_DOWN" };
  const gate = { approved: false, direction: "LONG", blockers: ["ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND", "ENGINE4_V8_NOT_CONFIRMED"], healthWarnings: [] };
  const confluence = { context: { reaction: { engine3V7LiveGate: gate, engine6GoLimit: evaluateGoLimit(evalArgs()) } } };
  const cand = { candidateId: "C1", zoneId: "Z1" };
  const off = selectEngine6PaperPermission({ env: { ENGINE3_V7_LIVE_ENABLED: "yes" }, built, confluence, engine26LocationCandidate: cand });
  const offNoGo = selectEngine6PaperPermission({ env: { ENGINE3_V7_LIVE_ENABLED: "yes" }, built, confluence: { context: { reaction: { engine3V7LiveGate: gate } } }, engine26LocationCandidate: cand });
  assert.deepEqual(off, offNoGo, "flag OFF: the GO limit record changes nothing");
  assert.equal(off.allowed, false);
  const on = selectEngine6PaperPermission({ env: { ENGINE3_V7_LIVE_ENABLED: "yes", ...ON }, built, confluence, engine26LocationCandidate: cand });
  assert.deepEqual([on.allowed, on.entryType, on.limitPrice, on.permissionState], [true, "RETEST_LIMIT", 7234, "RETEST_LIMIT_ALLOW"]);
  assert.equal(selectEngine6PaperPermission({ env: ON, built, confluence, engine26LocationCandidate: cand }), built, "v7 live OFF: v5 path untouched");
});

test("Engine 6 cycle read: v7 + Engine 4 from the snapshot; time-of-day table only when needed; unreadable store blocks a new limit", async () => {
  const { evaluateGoLimitForCycle } = await import("../logic/engine28GoLimit/engine6GoLimit.js");
  let tod = 0;
  const conf = (go) => ({ context: { reaction: { engine3V7: v7Of(go, NOW) }, volume: { engine4V8: E4("BUYERS") } } });
  const a = evaluateGoLimitForCycle({ confluence: conf(goRec({ priceVsEntryArea: "INSIDE" })), todTableFn: () => { tod += 1; return null; }, storeRead: { status: "MISSING", store: emptyStore() }, evaluationTimeMs: NOW });
  assert.deepEqual([a.action, tod], ["MARKET_PATH", 0]);
  const b = evaluateGoLimitForCycle({ confluence: conf(goRec()), todTableFn: () => { tod += 1; return null; }, storeRead: { status: "MISSING", store: emptyStore() }, evaluationTimeMs: NOW });
  assert.deepEqual([b.action, tod], ["RETEST_LIMIT_ALLOW", 1]);
  const c = evaluateGoLimitForCycle({ confluence: conf(goRec()), storeRead: { status: "CORRUPT", store: null }, evaluationTimeMs: NOW });
  assert.deepEqual([c.action, c.blockers.includes("GO_LIMIT_STORE_UNREADABLE")], ["RETEST_LIMIT_BLOCKED", true]);
});

// ---------------- Engine 6 ----------------
test("Engine 6: INSIDE -> existing MARKET path (permission untouched); BEYOND_AGAINST -> no entry", () => {
  const inside = evaluateGoLimit(evalArgs({ go: { priceVsEntryArea: "INSIDE" } }));
  assert.equal(inside.action, "MARKET_PATH");
  const perm = { ...standDown(), allowed: true, decision: "FAST_INTRADAY_PAPER_ALLOW" };
  assert.equal(applyGoLimitToPermission({ env: ON, permission: perm, goLimit: inside }), perm);
  const sd = standDown();
  assert.equal(applyGoLimitToPermission({ env: ON, permission: sd, goLimit: inside }), sd, "INSIDE never turns a stand-down into an allow");
  const against = evaluateGoLimit(evalArgs({ go: { priceVsEntryArea: "BEYOND_AGAINST" } }));
  assert.equal(against.action, "NO_ENTRY_BEYOND_AGAINST");
  assert.equal(applyGoLimitToPermission({ env: ON, permission: sd, goLimit: against }), sd);
});

test("Engine 6: BEYOND_FAVORABLE with every check -> RETEST_LIMIT_ALLOW at go.limitPrice; permission = PAPER allow, entryType RETEST_LIMIT", () => {
  const g = evaluateGoLimit(evalArgs());
  assert.equal(g.action, "RETEST_LIMIT_ALLOW", JSON.stringify(g.blockers));
  assert.equal(g.limitPrice, 7234);
  assert.equal(g.goKey, `GO-${T0}-LONG`);
  assert.equal(g.expiresAtMs, T0 + 60 * MIN);
  assert.equal(g.volume.state, "FADING");
  const p = applyGoLimitToPermission({ env: ON, permission: standDown(), goLimit: g });
  assert.equal(p.allowed, true);
  assert.equal(p.entryType, "RETEST_LIMIT");
  assert.equal(p.limitPrice, 7234);
  assert.equal(p.direction, "LONG");
  assert.deepEqual(p.blockers, []);
  assert.equal(p.realExecutionAllowed, false);
  assert.ok(p.reasonCodes.includes("RETEST_LIMIT_ALLOW"));
  const w = wrapEngine8OrderForRetest({ env: ON, engine8PaperOrder: adapterReady(), permission: p });
  assert.equal(w.status, "RETEST_LIMIT_WORKING_REQUESTED", "never READY for a market fill");
  assert.equal(w.executable, false);
  assert.deepEqual([w.retestLimit.adapterStatus, w.retestLimit.adapterExecutable, w.retestLimit.limitPrice], ["READY_TO_CREATE_PAPER_ORDER", true, 7234]);
});

test("Engine 6: SHORT mirror (limit = bottom of the entry area, below the midline)", () => {
  const go = goRec({ side: "SHORT", entryArea: { low: 7178, high: 7226, bufferSide: "BELOW" }, limitPrice: 7178 });
  const g = evaluateGoLimit({ ...evalArgs(), v7: v7Of(go, NOW), relVolOf: () => ({ rv: null, sessions: 0 }) });
  assert.equal(g.action, "RETEST_LIMIT_ALLOW", JSON.stringify(g.blockers));
  assert.equal(g.volume.state, "UNKNOWN", "UNKNOWN volume is allowed (owner)");
});

test("Engine 6: the order price is the nearest tick inside the entry area (LONG down, SHORT up)", () => {
  const long = evaluateGoLimit(evalArgs({ go: { limitPrice: 7233.8, entryArea: { low: 7186, high: 7233.8, bufferSide: "ABOVE" } } }));
  assert.deepEqual([long.goLimitPrice, long.limitPrice, long.action], [7233.8, 7233.75, "RETEST_LIMIT_ALLOW"]);
  const go = goRec({ side: "SHORT", entryArea: { low: 7317.45, high: 7364.25, bufferSide: "BELOW" }, limitPrice: 7317.45, zone: { low: 7325.25, high: 7364.25, midline: 7344.75, band: 7.8 } });
  const short = evaluateGoLimit({ ...evalArgs(), v7: v7Of(go, NOW), relVolOf: () => ({ rv: null, sessions: 0 }) });
  assert.deepEqual([short.limitPrice, short.action], [7317.5, "RETEST_LIMIT_ALLOW"]);
});

test("Engine 6: limit must be inside the zone or its 20% approach buffer and on the trade side of the midline", () => {
  const zone = { low: 7186, high: 7226, midline: 7206 };
  assert.equal(limitPlacement({ side: "LONG", limitPrice: 7234, zone, bufferSide: "ABOVE" }).ok, true, "top of the 8-pt buffer");
  assert.equal(limitPlacement({ side: "LONG", limitPrice: 7234.25, zone, bufferSide: "ABOVE" }).reason, "LIMIT_OUTSIDE_ZONE_AND_BUFFER");
  assert.equal(limitPlacement({ side: "LONG", limitPrice: 7230, zone, bufferSide: "BELOW" }).reason, "LIMIT_OUTSIDE_ZONE_AND_BUFFER", "far side has no buffer");
  assert.equal(limitPlacement({ side: "LONG", limitPrice: 7200, zone, bufferSide: "ABOVE" }).reason, "LIMIT_WRONG_SIDE_OF_MIDLINE");
  assert.equal(limitPlacement({ side: "SHORT", limitPrice: 7210, zone, bufferSide: "BELOW" }).reason, "LIMIT_WRONG_SIDE_OF_MIDLINE");
  const g = evaluateGoLimit(evalArgs({ go: { limitPrice: 7240 } }));
  assert.equal(g.action, "RETEST_LIMIT_BLOCKED");
  assert.ok(g.blockers.includes("LIMIT_OUTSIDE_ZONE_AND_BUFFER"));
});

test("Engine 6: Engine 4 opposite blocks; Engine 4 missing / NONE / same side does not", () => {
  assert.ok(evaluateGoLimit(evalArgs({ args: { engine4V8: E4("SELLERS") } })).blockers.includes("ENGINE4_OPPOSITE"));
  for (const e4 of [null, E4(null), E4("BUYERS")]) assert.equal(evaluateGoLimit(evalArgs({ args: { engine4V8: e4 } })).action, "RETEST_LIMIT_ALLOW");
});

test("Engine 6: pullback volume RISING blocks; FADING and UNKNOWN do not (owner: block only on rising)", () => {
  const rising = evaluateGoLimit(evalArgs({ args: { relVolOf: rvRising } }));
  assert.equal(rising.volume.state, "RISING");
  assert.ok(rising.blockers.includes("PULLBACK_VOLUME_RISING"));
  assert.equal(evaluateGoLimit(evalArgs({ args: { relVolOf: () => ({ rv: 1, sessions: 1 }) } })).action, "RETEST_LIMIT_ALLOW", "short baseline = UNKNOWN");
  assert.equal(evaluateGoLimit(evalArgs({ args: { bars5m: [] } })).action, "RETEST_LIMIT_ALLOW", "no bars = UNKNOWN");
});

test("pullback volume: completed 5m bars only, leg to the extreme, pullback after it (no lookahead)", () => {
  const base = { bars5m, side: "LONG", legStartMs: T0, relVolOf: rvFading };
  assert.equal(pullbackVolume({ ...base, nowMs: T0 + 10 * MIN }).state, "UNKNOWN", "extreme is the last completed bar: no pullback yet");
  const f = pullbackVolume({ ...base, nowMs: T0 + 20 * MIN });
  assert.deepEqual([f.state, f.legBars, f.pullbackBars], ["FADING", 2, 2]);
  assert.equal(pullbackVolume({ ...base, nowMs: T0 + 19 * MIN }).pullbackBars, 1, "the forming 15-min bar is not read");
  const spike = (b) => ({ rv: b.startSec * 1000 === T0 + 15 * MIN ? 3 : b.startSec * 1000 < T0 + 10 * MIN ? 1.5 : 0.5, sessions: 10 });
  assert.equal(pullbackVolume({ ...base, nowMs: T0 + 20 * MIN, relVolOf: spike }).state, "RISING", "one pullback bar above the leg average");
});

test("Engine 6: no entry while a trade is open; one retest per visit", () => {
  assert.ok(evaluateGoLimit(evalArgs({ args: { openTradeDirection: "LONG" } })).blockers.includes("OPEN_TRADE"));
  const used = { orders: { old: { goKey: `GO-${T0 - 99 * MIN}-LONG`, visitId: "V1", status: "CANCELLED" } } };
  assert.ok(evaluateGoLimit(evalArgs({ args: { store: used } })).blockers.includes("ONE_PER_VISIT_USED"));
  const otherVisit = { orders: { old: { goKey: "x", visitId: "V0", status: "CANCELLED" } } };
  assert.equal(evaluateGoLimit(evalArgs({ args: { store: otherVisit } })).action, "RETEST_LIMIT_ALLOW");
});

test("Engine 6: a working order -> HOLD while the GO stands; CANCEL with go.endReason when it ends; GO replaced; Engine 4 opposite; volume rising", () => {
  const key = `GO-${T0}-LONG`;
  const store = { orders: { [key]: { goKey: key, visitId: "V1", status: "WORKING", expiresAtMs: T0 + 60 * MIN } } };
  assert.equal(evaluateGoLimit(evalArgs({ args: { store } })).action, "RETEST_LIMIT_HOLD");
  const ended = evaluateGoLimit(evalArgs({ go: { active: false, endReason: "HELD_10M_BREAK_AGAINST", endDetail: "10m closes below" }, args: { store } }));
  assert.deepEqual([ended.action, ended.cancelReason], ["RETEST_LIMIT_CANCEL", "HELD_10M_BREAK_AGAINST"]);
  const timeEnd = evaluateGoLimit(evalArgs({ go: { active: false, endReason: "TIME_LIMIT_NO_FILL" }, args: { store } }));
  assert.equal(timeEnd.cancelReason, "TIME_LIMIT_NO_FILL");
  const replaced = evaluateGoLimit(evalArgs({ go: { startedAtMs: T0 + 30 * MIN }, args: { store } }));
  assert.deepEqual([replaced.action, replaced.cancelReason, replaced.goKey], ["RETEST_LIMIT_CANCEL", "GO_REPLACED", key]);
  assert.equal(evaluateGoLimit(evalArgs({ args: { store, engine4V8: E4("SELLERS") } })).cancelReason, "ENGINE4_OPPOSITE");
  assert.equal(evaluateGoLimit(evalArgs({ args: { store, relVolOf: rvRising } })).cancelReason, "PULLBACK_VOLUME_RISING");
  const stale = evaluateGoLimit({ ...evalArgs({ args: { store } }), v7: { ...v7Of(goRec(), NOW - 10 * MIN) } });
  assert.equal(stale.action, "RETEST_LIMIT_HOLD", "no fresh v7 read: hold (Engine 8 expiry still applies), never a silent cancel");
});

test("Engine 6: stale / unhealthy v7 never allows; only replaceable live-gate blockers are overridden", () => {
  assert.equal(evaluateGoLimit({ ...evalArgs(), v7: v7Of(goRec(), NOW - 5 * MIN) }).action, "NONE");
  assert.equal(evaluateGoLimit({ ...evalArgs(), v7: { ...v7Of(goRec(), NOW), health: { ok: false } } }).action, "NONE");
  const g = evaluateGoLimit(evalArgs());
  for (const hard of ["ENGINE3_V7_ZONE_NOT_ENGINE26_ZONE", "ENGINE26A_CANDIDATE_MISSING", "PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL", "ENGINE3_V7_STALE", "ENGINE4_V8_OPPOSITE_CONFIRMED"]) {
    const p = applyGoLimitToPermission({ env: ON, permission: standDown([hard]), goLimit: g });
    assert.equal(p.allowed, false, hard);
    assert.deepEqual(p.retestLimit.permissionBlockers, [hard]);
  }
  const v5 = applyGoLimitToPermission({ env: ON, permission: { ...standDown(), engine3Source: undefined }, goLimit: g });
  assert.equal(v5.allowed, false);
  assert.ok(v5.retestLimit.permissionBlockers.includes("ENGINE3_V7_LIVE_NOT_ENABLED"));
  assert.equal(goKeyOf({ startedAtMs: 5, side: "short" }), "GO-5-SHORT");
  assert.equal(goKeyOf({ side: "LONG" }), null);
});

// ---------------- Engine 8 working order ----------------
const allow = () => evaluateGoLimit(evalArgs());
const wrapped = () => wrapEngine8OrderForRetest({ env: ON, engine8PaperOrder: adapterReady(), permission: applyGoLimitToPermission({ env: ON, permission: standDown(), goLimit: allow() }) });
const m1 = (msOpen, low, high) => ({ time: msOpen / 1000, open: (low + high) / 2, high, low, close: (low + high) / 2 });
const PLACE_AT = NOW + 20 * 1000; // 20 s into the minute
function placed() {
  const r = stepWorkingOrder({ store: emptyStore(), decision: allow(), engine8PaperOrder: wrapped(), nowMs: PLACE_AT });
  assert.deepEqual(r.events.map((e) => e.type), ["PLACED"]);
  return r.store;
}

test("Engine 8: places one WORKING order from RETEST_LIMIT_ALLOW + the frozen READY adapter result; idempotent per GO key", () => {
  const store = placed();
  const o = activeOrder(store);
  assert.deepEqual([o.status, o.limitPrice, o.side, o.stop, o.p1, o.expiresAtMs], ["WORKING", 7234, "LONG", 7167.75, 7290, T0 + 60 * MIN]);
  assert.equal(o.frozenOrder.status, "READY_TO_CREATE_PAPER_ORDER");
  assert.equal(o.frozenOrder.entryType, "RETEST_LIMIT");
  assert.equal(o.frozenOrder.retestLimit, undefined);
  const again = stepWorkingOrder({ store, decision: allow(), engine8PaperOrder: wrapped(), nowMs: PLACE_AT + MIN });
  assert.deepEqual(again.events, []);
  assert.equal(Object.keys(again.store.orders).length, 1);
  assert.equal(again.blockMarket, true, "a working order counts as the open trade");
  // After it ends, the same GO key is never placed again.
  const cancelled = stepWorkingOrder({ store, decision: { ...allow(), action: "RETEST_LIMIT_CANCEL", cancelReason: "OPPOSITE_CALL" }, nowMs: PLACE_AT + MIN });
  const re = stepWorkingOrder({ store: cancelled.store, decision: allow(), engine8PaperOrder: wrapped(), nowMs: PLACE_AT + 2 * MIN });
  assert.deepEqual(re.events, []);
});

test("Engine 8: not placed when the adapter is not READY, the kill switch is on, or a trade is open", () => {
  const notReady = { ...wrapped(), retestLimit: { ...wrapped().retestLimit, adapterStatus: "BLOCKED_DUPLICATE", adapterExecutable: false } };
  for (const args of [{ engine8PaperOrder: notReady }, { killSwitch: true }, { openTradeDirection: "SHORT" }, { decision: { ...allow(), action: "RETEST_LIMIT_BLOCKED" } }]) {
    const r = stepWorkingOrder({ store: emptyStore(), decision: allow(), engine8PaperOrder: wrapped(), nowMs: PLACE_AT, ...args });
    assert.deepEqual(r.events, [], JSON.stringify(Object.keys(args)));
    assert.equal(r.blockMarket, false);
  }
});

test("Engine 8: fills only on a COMPLETED 1m bar that opened after the placement minute and traded through; price = limit, time = bar close", () => {
  const store = placed();
  const order = activeOrder(store);
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  // The placement minute itself traded through (before the order existed for part of it): never used.
  assert.equal(findLimitFill({ order, bars1m: [m1(placeMin, 7230, 7240)], nowMs: placeMin + 2 * MIN }), null);
  // Forming bar never fills.
  assert.equal(findLimitFill({ order, bars1m: [m1(placeMin + MIN, 7230, 7240)], nowMs: placeMin + MIN + 30000 }), null);
  // One tick above the limit: no fill. At the limit: fill.
  assert.equal(findLimitFill({ order, bars1m: [m1(placeMin + MIN, 7234.25, 7240)], nowMs: placeMin + 3 * MIN }), null);
  const f = findLimitFill({ order, bars1m: [m1(placeMin + MIN, 7236, 7240), m1(placeMin + 2 * MIN, 7234, 7238), m1(placeMin + 3 * MIN, 7220, 7236)], nowMs: placeMin + 5 * MIN });
  assert.deepEqual([f.price, f.barOpenMs, f.barCloseMs], [7234, placeMin + 2 * MIN, placeMin + 3 * MIN]);
  const short = { ...order, side: "SHORT", limitPrice: 7178 };
  assert.equal(findLimitFill({ order: short, bars1m: [m1(placeMin + MIN, 7170, 7177.75)], nowMs: placeMin + 3 * MIN }), null);
  assert.equal(findLimitFill({ order: short, bars1m: [m1(placeMin + MIN, 7170, 7178)], nowMs: placeMin + 3 * MIN }).price, 7178);
  const step = stepWorkingOrder({ store, decision: { ...allow(), action: "RETEST_LIMIT_HOLD" }, bars1m: [m1(placeMin + 2 * MIN, 7230, 7238)], nowMs: placeMin + 4 * MIN });
  assert.deepEqual(step.events.map((e) => e.type), ["FILL_DETECTED"]);
  assert.equal(step.fillRequest, order.goKey);
  assert.equal(step.blockMarket, true, "still blocks the market path while the fill is booked");
});

test("Engine 8: cancels on the Engine 6 cancel (reason kept); a fill that completed before the cancel wins", () => {
  const store = placed();
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const cancelAt = placeMin + 5 * MIN;
  const cancel = { ...allow(), action: "RETEST_LIMIT_CANCEL", cancelReason: "HELD_10M_BREAK_AGAINST", cancelDetail: "x", evaluatedAtMs: cancelAt };
  const c = stepWorkingOrder({ store, decision: cancel, bars1m: [m1(placeMin + MIN, 7236, 7240)], nowMs: cancelAt });
  const o = c.store.orders[`GO-${T0}-LONG`];
  assert.deepEqual([o.status, o.cancelReason], ["CANCELLED", "HELD_10M_BREAK_AGAINST"]);
  assert.equal(c.blockMarket, false);
  const early = stepWorkingOrder({ store, decision: cancel, bars1m: [m1(placeMin + 2 * MIN, 7232, 7240)], nowMs: cancelAt });
  assert.equal(early.store.orders[`GO-${T0}-LONG`].status, "FILL_PENDING", "bar closed 3 min before the cancel: filled");
  const late = stepWorkingOrder({ store, decision: { ...cancel, evaluatedAtMs: placeMin + 2 * MIN }, bars1m: [m1(placeMin + 3 * MIN, 7232, 7240)], nowMs: cancelAt });
  assert.equal(late.store.orders[`GO-${T0}-LONG`].status, "CANCELLED", "bar after the cancel time does not fill");
});

test("Engine 8: kill switch always cancels (even over a fill bar); another trade cancels; expiry backstop", () => {
  const store = placed();
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const ks = stepWorkingOrder({ store, decision: null, bars1m: [m1(placeMin + MIN, 7220, 7240)], nowMs: placeMin + 3 * MIN, killSwitch: true });
  assert.equal(ks.store.orders[`GO-${T0}-LONG`].cancelReason, "KILL_SWITCH");
  const other = stepWorkingOrder({ store, decision: null, nowMs: placeMin + 3 * MIN, openTradeDirection: "SHORT" });
  assert.equal(other.store.orders[`GO-${T0}-LONG`].cancelReason, "ANOTHER_TRADE_OPEN");
  const exp = stepWorkingOrder({ store, decision: null, nowMs: T0 + 61 * MIN });
  assert.equal(exp.store.orders[`GO-${T0}-LONG`].cancelReason, "EXPIRED_GO_TIME_LIMIT");
  const hold = stepWorkingOrder({ store, decision: null, bars1m: [m1(placeMin + MIN, 7236, 7240)], nowMs: placeMin + 3 * MIN });
  assert.equal(activeOrder(hold.store).status, "WORKING", "no Engine 6 record: keeps working until its own expiry");
});

test("Engine 8: no expiry + no fresh Engine 3 / Engine 6 read -> cancel STALE_GO (never held forever)", () => {
  const store = placed();
  const key = `GO-${T0}-LONG`;
  const noExp = { ...store, orders: { [key]: { ...store.orders[key], expiresAtMs: null } } };
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  assert.equal(stepWorkingOrder({ store: noExp, decision: null, nowMs: placeMin + 3 * MIN }).store.orders[key].cancelReason, "STALE_GO");
  assert.equal(stepWorkingOrder({ store: noExp, decision: { ...allow(), action: "RETEST_LIMIT_HOLD", evaluatedAtMs: placeMin - 10 * MIN }, nowMs: placeMin + 3 * MIN }).store.orders[key].cancelReason, "STALE_GO");
  assert.equal(activeOrder(stepWorkingOrder({ store: noExp, decision: { ...allow(), action: "RETEST_LIMIT_HOLD", evaluatedAtMs: placeMin + 3 * MIN }, nowMs: placeMin + 3 * MIN }).store).status, "WORKING");
  // Engine 6 side: stale v7 + working order without expiry -> cancel STALE_GO.
  const ev = evaluateGoLimit({ ...evalArgs({ args: { store: { orders: { [key]: { goKey: key, status: "WORKING", expiresAtMs: null } } } } }), v7: v7Of(goRec(), NOW - 10 * MIN) });
  assert.deepEqual([ev.action, ev.cancelReason, ev.goKey], ["RETEST_LIMIT_CANCEL", "STALE_GO", key]);
});

test("Engine 8: fill booking result -> FILLED / FILL_REJECTED / retry on transport error / UNKNOWN after 5 min", () => {
  const store = placed();
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const pend = stepWorkingOrder({ store, decision: null, bars1m: [m1(placeMin + MIN, 7230, 7240)], nowMs: placeMin + 3 * MIN }).store;
  const key = `GO-${T0}-LONG`;
  const ok = applyFillResult({ store: pend, goKey: key, result: { ok: true, fillCreated: true, tradeId: "T-1" }, nowMs: placeMin + 3 * MIN });
  assert.deepEqual([ok.store.orders[key].status, ok.store.orders[key].tradeId, ok.events[0].type], ["FILLED", "T-1", "FILLED"]);
  const rej = applyFillResult({ store: pend, goKey: key, result: { ok: false, blocker: "DUPLICATE_GUARD_BLOCKED" }, nowMs: placeMin + 3 * MIN });
  assert.deepEqual([rej.store.orders[key].status, rej.store.orders[key].cancelReason], ["FILL_REJECTED", "DUPLICATE_GUARD_BLOCKED"]);
  const retry = applyFillResult({ store: pend, goKey: key, result: { ok: false, transportError: true }, nowMs: placeMin + 3 * MIN });
  assert.equal(retry.changed, false);
  const late = stepWorkingOrder({ store: pend, decision: null, nowMs: placeMin + 9 * MIN });
  assert.equal(late.store.orders[key].status, "FILL_UNKNOWN");
});

test("Engine 8: a DUPLICATE answer is never a rejection: FILLED when the journal shows the fill, else FILL_UNKNOWN", () => {
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const pend = stepWorkingOrder({ store: placed(), decision: null, bars1m: [m1(placeMin + MIN, 7230, 7240)], nowMs: placeMin + 3 * MIN }).store;
  const key = `GO-${T0}-LONG`;
  const dup = { ok: false, status: "DUPLICATE_ORDER_BLOCKED", blocker: "FINAL_DUPLICATE_CHECK_FAILED", duplicateState: { idempotencyKeyAlreadyUsed: true } };
  const jt = { tradeId: "TRD-9", strategyId: "intraday_scalp@10m", accountMode: "PAPER", direction: "LONG", entry: { price: 7234, time: iso(placeMin + 2 * MIN), marketEntry: { entryType: "RETEST_LIMIT", goKey: key } } };
  const ok = applyFillResult({ store: pend, goKey: key, result: dup, nowMs: placeMin + 4 * MIN, journalCheck: { ok: true, trades: [jt] } });
  assert.deepEqual([ok.store.orders[key].status, ok.store.orders[key].tradeId, ok.store.orders[key].confirmedBy], ["FILLED", "TRD-9", "JOURNAL_AFTER_DUPLICATE"]);
  const other = { ...jt, tradeId: "OTHER", direction: "SHORT" };
  assert.equal(applyFillResult({ store: pend, goKey: key, result: dup, nowMs: placeMin + 4 * MIN, journalCheck: { ok: true, trades: [other] } }).store.orders[key].status, "FILL_UNKNOWN");
  assert.equal(applyFillResult({ store: pend, goKey: key, result: dup, nowMs: placeMin + 4 * MIN, journalCheck: { ok: false } }).store.orders[key].status, "FILL_UNKNOWN");
  assert.equal(applyFillResult({ store: pend, goKey: key, result: { ok: true, duplicate: true }, nowMs: placeMin + 4 * MIN, journalCheck: { ok: true, trades: [jt] } }).store.orders[key].status, "FILLED");
});

test("restart: a fill booked by a run that stopped before writing FILLED is confirmed from the journal on the next run", async () => {
  const file = tmpFile("restart");
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const key = `GO-${T0}-LONG`;
  const snap = { strategies: { "intraday_scalp@10m": { confluence: { context: { reaction: { engine6GoLimit: { ...allow(), action: "RETEST_LIMIT_HOLD" } } } }, engine8PaperOrder: adapterReady() } } };
  putStore(placed(), file);
  const booked = [];
  // Run 1: books the fill, then "crashes" before the FILLED write (the write after booking throws).
  let writes = 0;
  const crashWrite = (s, f, o) => { writes += 1; if (writes === 2) throw new Error("process killed"); return writeWorkingOrderStore(s, f, o); };
  const r1 = await runGoLimitCycle({ env: ON, file, snapshot: snap, nowMs: placeMin + 3 * MIN, writeStore: crashWrite,
    fetchBars1m: async () => ({ ok: true, bars: [m1(placeMin + MIN, 7230, 7240)] }), requestFill: async ({ goKey }) => { booked.push(goKey); return { ok: true, fillCreated: true, tradeId: "TRD-9" }; } });
  assert.match(r1.error, /process killed/);
  assert.equal(readWorkingOrderStore(file).store.orders[key].status, "FILL_PENDING");
  assert.equal(r1.blockMarket, true, "still blocks the market path");
  // Run 2 (restart): Engine 8 answers duplicate; the journal shows the trade -> FILLED, never FILL_REJECTED.
  const jt = { tradeId: "TRD-9", strategyId: "intraday_scalp@10m", accountMode: "PAPER", direction: "LONG", entry: { price: 7234, time: iso(placeMin + 2 * MIN), marketEntry: { entryType: "RETEST_LIMIT", goKey: key } } };
  const r2 = await runGoLimitCycle({ env: ON, file, snapshot: snap, nowMs: placeMin + 4 * MIN, requestFill: async () => ({ ok: false, status: "DUPLICATE_ORDER_BLOCKED", duplicateBlocked: true }),
    readJournal: async () => ({ ok: true, trades: [jt] }) });
  assert.deepEqual(r2.events, ["FILLED"]);
  const o = readWorkingOrderStore(file).store.orders[key];
  assert.deepEqual([o.status, o.tradeId, booked.length], ["FILLED", "TRD-9", 1]);
});

test("store lock + version: an overlapping run does nothing; a stale write can never overwrite FILLED", async () => {
  const file = tmpFile("lock");
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const key = `GO-${T0}-LONG`;
  putStore(placed(), file);
  const snap = { strategies: { "intraday_scalp@10m": { confluence: { context: { reaction: { engine6GoLimit: { ...allow(), action: "RETEST_LIMIT_HOLD" } } } }, engine8PaperOrder: adapterReady() } } };
  let release;
  const gate = new Promise((r) => { release = r; });
  const a = runGoLimitCycle({ env: ON, file, snapshot: snap, nowMs: placeMin + 3 * MIN, fetchBars1m: async () => ({ ok: true, bars: [m1(placeMin + MIN, 7230, 7240)] }),
    requestFill: async () => { await gate; return { ok: true, fillCreated: true, tradeId: "TRD-A" }; } });
  await new Promise((r) => setTimeout(r, 20));
  let bFill = 0;
  const b = await runGoLimitCycle({ env: ON, file, snapshot: snap, nowMs: placeMin + 3 * MIN + 30000, fetchBars1m: async () => ({ ok: true, bars: [m1(placeMin + MIN, 7230, 7240)] }), requestFill: async () => { bFill += 1; return { ok: false, transportError: true }; } });
  assert.deepEqual([b.busy, b.blockMarket, bFill], [true, true, 0], "second run sees the lock and changes nothing");
  release();
  const ra = await a;
  assert.deepEqual(ra.events, ["FILL_DETECTED", "FILLED"]);
  const after = readWorkingOrderStore(file);
  assert.equal(after.store.orders[key].status, "FILLED");
  // A writer that read the store before the FILLED write (older version) is refused.
  const stale = { ...after.store, orders: { [key]: { ...after.store.orders[key], status: "FILL_PENDING" } } };
  const w = writeWorkingOrderStore(stale, file, { expectedVersion: after.version - 1 });
  assert.deepEqual([w.ok, w.conflict], [false, true]);
  assert.equal(readWorkingOrderStore(file).store.orders[key].status, "FILLED");
  // A crashed run's old lock is broken; a fresh one is respected.
  fs.writeFileSync(`${file}.lock`, "{}");
  assert.equal((await withWorkingOrderStoreLock(file, async () => 1)).locked, false);
  const old = new Date(Date.now() - 10 * MIN);
  fs.utimesSync(`${file}.lock`, old, old);
  assert.deepEqual(await withWorkingOrderStoreLock(file, async () => 1), { locked: true, value: 1 });
  assert.equal(fs.existsSync(`${file}.lock`), false);
});

test("bridge quick check: file read only; WORKING blocks the market path; unreadable / OFF never blocks", () => {
  const file = tmpFile("quick");
  assert.equal(goLimitMarketBlock({ env: OFF, file }), null);
  assert.equal(goLimitMarketBlock({ env: ON, file }).blockMarket, false);
  putStore(placed(), file);
  assert.deepEqual([goLimitMarketBlock({ env: ON, file }).blockMarket, goLimitMarketBlock({ env: ON, file }).active.status], [true, "WORKING"]);
  fs.writeFileSync(file, "{bad");
  assert.equal(goLimitMarketBlock({ env: ON, file }).blockMarket, false);
});

test("same cycle: a WORKING order this snapshot already cancels does not block the approved MARKET entry (step 4)", async () => {
  const file = tmpFile("samecycle");
  const key = `GO-${T0}-LONG`;
  putStore(placed(), file);
  const snap = (decision) => ({ strategies: { "intraday_scalp@10m": { confluence: { context: { reaction: { engine6GoLimit: decision } } } } } });
  const cancel = { ...allow(), action: "RETEST_LIMIT_CANCEL", goKey: key, cancelReason: "TIME_LIMIT_NO_FILL" };
  const q = goLimitMarketBlock({ env: ON, file, snapshot: snap(cancel) });
  assert.deepEqual([q.blockMarket, q.ignoredCancelledThisCycle], [false, { goKey: key, reason: "TIME_LIMIT_NO_FILL" }]);
  assert.equal(goLimitMarketBlock({ env: ON, file, snapshot: snap({ ...cancel, goKey: "GO-other-LONG", cancelReason: "GO_REPLACED" }) }).blockMarket, false);
  assert.equal(goLimitMarketBlock({ env: ON, file, snapshot: snap({ ...allow(), action: "RETEST_LIMIT_HOLD" }) }).blockMarket, true, "a standing order still blocks");
  assert.equal(goLimitMarketBlock({ env: ON, file, snapshot: snap({ ...cancel, goKey: "GO-other-LONG" }) }).blockMarket, true, "a cancel for another GO does not free this one");
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const pend = stepWorkingOrder({ store: readWorkingOrderStore(file).store, decision: null, bars1m: [m1(placeMin + MIN, 7230, 7240)], nowMs: placeMin + 3 * MIN }).store;
  putStore(pend, file);
  assert.equal(goLimitMarketBlock({ env: ON, file, snapshot: snap(cancel) }).blockMarket, true, "a fill being booked always blocks");

  // End to end: the real bridge job calls the market route in the same cycle.
  const snapFile = path.join(CORE, "data", "strategy-snapshot-es.json");
  if (fs.existsSync(snapFile)) return; // never touch a real snapshot
  const file2 = tmpFile("samecycle2");
  putStore(placed(), file2);
  const calls = [];
  const server = http.createServer((req, res) => { calls.push(req.url); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ok: true, status: "PAPER_ORDER_FILLED", orderCreated: true, fillCreated: true })); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  fs.writeFileSync(snapFile, JSON.stringify({ strategies: { "intraday_scalp@10m": { confluence: { context: { reaction: { engine6GoLimit: cancel } } },
    engine8PaperOrder: { status: "READY_TO_CREATE_PAPER_ORDER", executable: true, direction: "LONG" } } } }));
  try {
    const { spawn } = await import("node:child_process");
    const env = { PATH: process.env.PATH, ...ON, ENGINE6_GO_LIMIT_DIR: path.dirname(file2), ENGINE8_AUTO_PAPER_EXECUTION_ENABLED: "1", ENGINE8_PAPER_ONLY: "1",
      ENGINE8_CANONICAL_EXECUTOR_ENABLED: "1", ENGINE8_ADMIN_SECRET: "x", CORE_BASE_URL: `http://127.0.0.1:${server.address().port}` };
    const outText = await new Promise((resolve) => { const c = spawn("node", ["jobs/autoExecuteCanonicalPaperTrade.js"], { cwd: CORE, env }); let o = ""; c.stdout.on("data", (d) => (o += d)); c.on("close", () => resolve(o)); });
    const outJson = JSON.parse(outText);
    assert.equal(outJson.status, "AUTO_PAPER_EXECUTION_COMPLETED", outText);
    assert.deepEqual(calls.filter((u) => u.includes("execute-canonical")).length, 1);
    assert.equal(outJson.goLimit.ignoredCancelledThisCycle.goKey, key);
  } finally {
    server.close();
    fs.rmSync(snapFile, { force: true });
  }
});

test("Watchdog texts: working @X (stop, P1, expires), filled, cancelled: reason", () => {
  const o = activeOrder(placed());
  const w = alertFor("PLACED", o);
  assert.match(w.message, /limit working @7234 \(stop 7167\.75, P1 7290, expires 10:00 AZ\)/);
  assert.match(w.message, /Ironbeam does not copy a working order/);
  assert.match(alertFor("FILLED", { ...o, fill: { price: 7234, barOpenMs: T0 + 25 * MIN } }).message, /limit filled @7234 on the 09:25 AZ 1m bar/);
  assert.match(alertFor("CANCELLED", { ...o, cancelReason: "TIME_LIMIT_NO_FILL" }).message, /cancelled: TIME_LIMIT_NO_FILL/);
});

// ---------------- the bridge step end to end (injected deps) ----------------
test("bridge cycle: place -> working (market blocked) -> fill booked at the limit -> FILLED; alerts once each; no Ironbeam call path", async () => {
  let file = tmpFile("bridge");
  const mem = { get store() { return readWorkingOrderStore(file).store; } };
  const alerts = [];
  const fills = [];
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  const snap = (decision, order) => ({ strategies: { "intraday_scalp@10m": { confluence: { context: { reaction: { engine6GoLimit: decision } } }, engine8PaperOrder: order } } });
  const env = { ...ON, PAPER_TRADE_ALERTS_ENABLED: "1" };
  const deps = { env, get file() { return file; }, sendAlert: async (a) => { alerts.push(a.title); }, requestFill: async ({ goKey }) => { fills.push(goKey); return { ok: true, fillCreated: true, tradeId: "T-9" }; } };
  const r1 = await runGoLimitCycle({ ...deps, snapshot: snap(allow(), wrapped()), nowMs: PLACE_AT, fetchBars1m: async () => { throw new Error("no bars needed before placement"); } });
  assert.deepEqual([r1.events, r1.blockMarket], [["PLACED"], true]);
  const r2 = await runGoLimitCycle({ ...deps, snapshot: snap({ ...allow(), action: "RETEST_LIMIT_HOLD" }, adapterReady()), nowMs: placeMin + 2 * MIN, fetchBars1m: async () => ({ ok: true, bars: [m1(placeMin + MIN, 7236, 7240)] }) });
  assert.deepEqual([r2.events, r2.blockMarket], [[], true]);
  const r3 = await runGoLimitCycle({ ...deps, snapshot: snap({ ...allow(), action: "RETEST_LIMIT_HOLD" }, adapterReady()), nowMs: placeMin + 3 * MIN, fetchBars1m: async () => ({ ok: true, bars: [m1(placeMin + 2 * MIN, 7233, 7240)] }) });
  assert.deepEqual(r3.events, ["FILL_DETECTED", "FILLED"]);
  assert.equal(r3.blockMarket, false);
  assert.deepEqual(fills, [`GO-${T0}-LONG`]);
  const o = mem.store.orders[`GO-${T0}-LONG`];
  assert.deepEqual([o.status, o.fill.price, o.fill.barCloseMs, o.tradeId], ["FILLED", 7234, placeMin + 3 * MIN, "T-9"]);
  assert.deepEqual(alerts, ["S1 LONG LIMIT WORKING @7234", "S1 LONG LIMIT FILLED @7234"]);
  const r4 = await runGoLimitCycle({ ...deps, snapshot: snap(allow(), wrapped()), nowMs: placeMin + 4 * MIN, fetchBars1m: async () => ({ ok: true, bars: [] }) });
  assert.deepEqual(r4.events, [], "the same GO is never placed twice");
  assert.equal(alerts.length, 2);
  // Alerts off: same trading result, no alert.
  const quiet = [];
  file = tmpFile("bridge2");
  await runGoLimitCycle({ ...deps, file, env: ON, sendAlert: async (a) => quiet.push(a), snapshot: snap(allow(), wrapped()), nowMs: PLACE_AT });
  assert.equal(quiet.length, 0);
  // An unreadable store places nothing and never blocks the market path.
  const bad = await runGoLimitCycle({ ...deps, file, readStore: () => ({ status: "CORRUPT", store: null }), snapshot: snap(allow(), wrapped()), nowMs: PLACE_AT });
  assert.deepEqual([bad.blockMarket, bad.error], [false, "GO_LIMIT_STORE_UNREADABLE"]);
  for (const f of ["goLimitCycle.js", "workingOrder.js", "engine6GoLimit.js", "workingOrderStore.js"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(CORE, "logic/engine28GoLimit", f), "utf8"), /from "[^"]*ironbeam[^"]*"|mirrorPaperEntry|import\([^)]*ironbeam/i, f);
  }
});

test("store: atomic write, missing = empty, corrupt is reported and never overwritten by a read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e28-gl-store-"));
  const file = path.join(dir, "working-orders.json");
  assert.equal(readWorkingOrderStore(file).status, "MISSING");
  writeWorkingOrderStore(placed(), file);
  assert.equal(readWorkingOrderStore(file).status, "OK");
  fs.writeFileSync(file, "{oops");
  assert.equal(readWorkingOrderStore(file).status, "CORRUPT");
  assert.equal(fs.readFileSync(file, "utf8"), "{oops");
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------- fill route + gateway + executor (real Engine 8 code, temp data dir) ----------------
test("fill route: only a FILL_PENDING order at its limit; the gateway gets the frozen order + limit fill", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e28-gl-route-"));
  const env = { ...ON, ENGINE6_GO_LIMIT_DIR: dir };
  const store = placed();
  const key = `GO-${T0}-LONG`;
  const placeMin = Math.floor(PLACE_AT / MIN) * MIN;
  putStore(store, path.join(dir, "working-orders.json"));
  let seen = null;
  const gw = async (a) => { seen = a; return { ok: true }; };
  assert.equal((await executeRetestLimitFill({ env, goKey: key, runGateway: gw })).body.reason, "WORKING_ORDER_STATUS_WORKING");
  const pend = stepWorkingOrder({ store, decision: null, bars1m: [m1(placeMin + MIN, 7230, 7240)], nowMs: placeMin + 3 * MIN }).store;
  putStore(pend, path.join(dir, "working-orders.json"));
  assert.equal((await executeRetestLimitFill({ env, goKey: "nope", runGateway: gw })).status, 404);
  const ok = await executeRetestLimitFill({ env, goKey: key, runGateway: gw });
  assert.equal(ok.status, 200);
  assert.equal(seen.source, "CANONICAL_RETEST_LIMIT_FILL_ROUTE");
  assert.deepEqual([seen.engine8PaperOrder.entryType, seen.engine8PaperOrder.limitFill.price, seen.engine8PaperOrder.status], ["RETEST_LIMIT", 7234, "READY_TO_CREATE_PAPER_ORDER"]);
  const tampered = JSON.parse(JSON.stringify(pend));
  tampered.orders[key].fill.price = 7240;
  putStore(tampered, path.join(dir, "working-orders.json"));
  assert.equal((await executeRetestLimitFill({ env, goKey: key, runGateway: gw })).body.reason, "FILL_NOT_AT_LIMIT");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("gateway: the retest fill source is refused for a non-retest order or with the flag OFF", async () => {
  const saved = { f: process.env[GO_LIMIT_FLAG], c: process.env.ENGINE8_CANONICAL_EXECUTOR_ENABLED, p: process.env.ENGINE8_PAPER_ONLY, k: process.env.ENGINE8_KILL_SWITCH };
  process.env.ENGINE8_CANONICAL_EXECUTOR_ENABLED = "1"; process.env.ENGINE8_PAPER_ONLY = "1"; delete process.env.ENGINE8_KILL_SWITCH;
  try {
    const { runEngine8PaperExecution } = await import("../logic/trading/runEngine8PaperExecution.js");
    const order = { status: "NOT_READY", executable: false };
    process.env[GO_LIMIT_FLAG] = "1";
    assert.equal((await runEngine8PaperExecution({ engine8PaperOrder: order, source: "CANONICAL_RETEST_LIMIT_FILL_ROUTE" })).status, "REJECTED_INVALID_EXECUTION_SOURCE");
    const r = await runEngine8PaperExecution({ engine8PaperOrder: { ...order, entryType: "RETEST_LIMIT" }, source: "CANONICAL_RETEST_LIMIT_FILL_ROUTE" });
    assert.equal(r.status, "REJECTED_ADAPTER_NOT_READY", "source accepted, then the normal checks run");
    delete process.env[GO_LIMIT_FLAG];
    assert.equal((await runEngine8PaperExecution({ engine8PaperOrder: { ...order, entryType: "RETEST_LIMIT" }, source: "CANONICAL_RETEST_LIMIT_FILL_ROUTE" })).status, "REJECTED_INVALID_EXECUTION_SOURCE");
  } finally {
    for (const [k, v] of [[GO_LIMIT_FLAG, saved.f], ["ENGINE8_CANONICAL_EXECUTOR_ENABLED", saved.c], ["ENGINE8_PAPER_ONLY", saved.p], ["ENGINE8_KILL_SWITCH", saved.k]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test("executor: a RETEST_LIMIT ticket fills at the limit at the bar close (no market price read, LIMIT, entryType RETEST_LIMIT); a market ticket is unchanged; Ironbeam mirrors only the real fill", async () => {
  const ohlcCalls = [];
  const ib = [];
  const server = http.createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url.startsWith("/api/v1/futures/ohlc")) {
        ohlcCalls.push(req.url);
        const closedOpen = Math.floor(Date.now() / 60000) * 60000 - 60000;
        return res.end(JSON.stringify({ ok: true, resolvedSymbol: "ESZ6", bars: [{ time: closedOpen / 1000, open: 7244, high: 7245, low: 7243, close: 7244.75 }] }));
      }
      ib.push(req.url);
      if (req.url === "/v2/auth") return res.end(JSON.stringify({ token: "T" }));
      if (req.url.endsWith("/place")) return res.end(JSON.stringify({ orderId: "O" + ib.length, status: "OK" }));
      res.end("{}");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const dir = TMP; // the PAPER store folder set at the top of this file
  const port = server.address().port;
  const env = { NODE_ENV: "test", ENGINE8_PAPER_ONLY: "1", ENGINE8_ALLOWLIST: "ES",
    CORE_BASE_URL: `http://127.0.0.1:${port}`, ES_CONTRACT_OVERRIDE: "ESZ6", [GO_LIMIT_FLAG]: "1",
    IRONBEAM_DEMO_ORDERS_ENABLED: "1", IRONBEAM_DEMO_USERNAME: "DEMO1", IRONBEAM_DEMO_PASSWORD: "pw", IRONBEAM_DEMO_API_KEY: "k",
    IRONBEAM_DEMO_BASE_URL_OVERRIDE: `http://127.0.0.1:${port}/v2` };
  const saved = {};
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  saved.ENGINE8_TEST_MARKET_FILL_PRICE = process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  delete process.env.ENGINE8_TEST_MARKET_FILL_PRICE;
  try {
    const paper = await import("../logic/trading/engine8Paper.js?golimit=" + Date.now());
    const base = (k, extra = {}) => ({ idempotencyKey: k, symbol: "ES", strategyId: "intraday_scalp@10m", assetType: "FUTURES", intent: "ENTRY",
      direction: "LONG", side: "BUY", paper: true, qty: 3, contracts: 3, orderType: "LIMIT", entry: { price: 7240 }, stop: { price: 7167.75 },
      targets: [{ targetId: "T1", price: 7290 }, { targetId: "T2", price: 7310 }, { targetId: "T3", price: 7310 }],
      engine7: { dollarsPerPoint: 5 }, sourceSignal: { engine: "engine8", executionId: "E8X-" + k }, ...extra });
    const barOpen = Math.floor(Date.now() / 60000) * 60000 - 4 * 60000; // fill bar closed ~3 min ago: too old to mirror
    const limitFill = { price: 7234, barOpenTime: iso(barOpen), barCloseTime: iso(barOpen + 60000) };
    const r = await paper.executeTradeTicket(base("GL-1", { entryType: "RETEST_LIMIT", goKey: "GO-1-LONG", limitFill }));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.avgPrice, 7234, "fill price = the limit");
    assert.equal(ohlcCalls.length, 0, "no market price read for a limit fill");
    const orders = JSON.parse(fs.readFileSync(path.join(dir, "paper-orders.json"), "utf8"));
    const o = orders.find((x) => x.idempotencyKey === "GL-1");
    assert.deepEqual([o.orderType, o.marketEntry.orderType, o.marketEntry.entryType, o.marketEntry.limitPrice, o.filledAt], ["LIMIT", "LIMIT", "RETEST_LIMIT", 7234, iso(barOpen + 60000)]);
    await new Promise((x) => setTimeout(x, 300));
    assert.equal(ib.filter((u) => u.endsWith("/place")).length, 0, "never chase: a limit fill more than 2 min after its fill bar is not mirrored");
    assert.equal(r.ironbeamMirror?.reason, "RETEST_LIMIT_FILL_OLDER_THAN_2_MIN_NEVER_CHASE");
    // A limit fill booked within 2 min of its fill bar is mirrored (the real PAPER fill only).
    const freshOpen = Date.now() - 90 * 1000;
    const r3 = await paper.executeTradeTicket(base("GL-3", { entryType: "RETEST_LIMIT", goKey: "GO-3-LONG", limitFill: { price: 7234, barOpenTime: iso(freshOpen), barCloseTime: iso(freshOpen + 60000) } }));
    assert.equal(r3.ok, true, JSON.stringify(r3));
    assert.equal(r3.ironbeamMirror, undefined);
    for (let i = 0; i < 40 && ib.filter((u) => u.endsWith("/place")).length < 3; i++) await new Promise((x) => setTimeout(x, 50));
    assert.equal(ib.filter((u) => u.endsWith("/place")).length, 3, "the fresh limit fill is mirrored");
    // Invalid limit fill: refused, never filled at market.
    const bad = await paper.executeTradeTicket(base("GL-2", { entryType: "RETEST_LIMIT", limitFill: { price: null } }));
    assert.deepEqual([bad.ok, bad.reason, ohlcCalls.length], [false, "RETEST_LIMIT_FILL_INVALID", 0]);
    // Market ticket: unchanged path (market price read, MARKET, no retest fields).
    const m = await paper.executeTradeTicket(base("MK-1"));
    assert.equal(m.ok, true, JSON.stringify(m));
    assert.equal(m.avgPrice, 7244.75);
    const mo = JSON.parse(fs.readFileSync(path.join(dir, "paper-orders.json"), "utf8")).find((x) => x.idempotencyKey === "MK-1");
    assert.equal(mo.orderType, "MARKET");
    assert.deepEqual(Object.keys(mo.marketEntry), ["orderType", "requestedOrderType", "fillPrice", "plannedEntryPrice", "entryDeviationPoints", "stopPrice",
      "stopDistancePointsFromFill", "riskDollarsAtFill", "pointValue", "priceSource", "contract", "barOpenTime", "barCloseTime", "priceObservedAt", "priceAgeSeconds"]);
    assert.equal(ohlcCalls.length, 1);
  } finally {
    server.close();
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
