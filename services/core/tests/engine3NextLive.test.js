// NEW Engine 3 ("next") — live wiring tests: the snapshot cycle, the v7-shaped record Engine 6 reads, the day log,
// the routes and the Engine 22 wake watcher. Synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runEngine3NextCycle, priceCheck, entryTiming, toV7Contract, nextZonesFromInventory, engine3NextLiveEnabled } from "../logic/engine3/next/runEngine3Next.js";
import { logCycle, readDay, stateKey, eventsOf } from "../logic/engine3/next/nextLog.js";
import { summarizeDay, startEngine3NextWatcher } from "../routes/engine3Next.js";
import { evaluateEngine3V7LiveGate, engine4ConfirmFromV8 } from "../logic/engine6/engine3V7LiveGate.js";

const MIN = 60000, T0 = Date.UTC(2026, 11, 7, 15, 0);
const bars5 = (rows, t0 = T0) => rows.map((c, i) => ({ time: (t0 + i * 5 * MIN) / 1000, open: i ? rows[i - 1] : c, high: Math.max(c, i ? rows[i - 1] : c) + 1, low: Math.min(c, i ? rows[i - 1] : c) - 1, close: c, volume: 100 }));
// Approach from below, bottom half, then a 10m close above the midline (7020) and a 5m close that holds; then 2 green 5m.
const ROWS = [6980, 6981, 7008, 7010, 7012, 7014, 7024, 7026, 7027, 7029, 7031];
const B5 = bars5(ROWS);
const END = T0 + ROWS.length * 5 * MIN;
const CAND = { active: true, candidateId: "c1", zoneId: "z1", entryZone: { low: 7000, high: 7040, zoneId: "z1" },
  setupClass: "NEGOTIATED_ZONE_ROTATION", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2.1" };
const HAND = { candidateActive: true, authorizeEngine3Evaluation: true, terminalLifecycle: false, candidateId: "c1", zoneId: "z1" };
const ones = (price, at) => [{ time: (at - MIN) / 1000, open: price, high: price + 0.5, low: price - 0.5, close: price, volume: 1 }];
// Engine 26 location v3: the visit (id, start, approach side) — the one source for the visit (audit #5 / #7).
const E26LOC = (over = {}) => ({ zones: [{ id: "z1", lo: 7000, hi: 7040, visitId: "v1", visitStartedAt: new Date(T0 + 10 * MIN).toISOString(), approachSide: "BELOW", ...over }] });
const run = (extra = {}) => runEngine3NextCycle({ engine26LocationCandidate: CAND, engine26ReactionHandoff: HAND, bars5m: B5, bars1m: ones(7031, END),
  currentPrice: 7031, evaluationTimeMs: END, engine26Location: E26LOC(), ...extra });

test("live switch is OFF by default", () => {
  assert.equal(engine3NextLiveEnabled({}), false);
  assert.equal(engine3NextLiveEnabled({ ENGINE3_NEXT_LIVE_ENABLED: "yes" }), true);
});

test("cycle: GO LONG when longs are winning the midline; entry OK after the 2nd green 5m candle", () => {
  const { record, asV7 } = run();
  assert.equal(record.state, "GO_LONG");
  assert.equal(record.go.signal, "SIDE_WINNING");
  assert.equal(record.winning, "LONG");
  assert.equal(record.entry.ok, true);
  assert.equal(asV7.direction, "LONG");
  assert.equal(asV7.entryOk, "yes");
  assert.equal(asV7.engine3Source, "next");
  assert.ok(asV7.heldCycles >= 2);
});

test("Engine 6 live gate approves the new engine's record only with Engine 4 v8 confirming in the same visit", () => {
  // Engine 4 v8's real record shape: two distinct completed 5m bars (Engine 6 #763 checks them for the new engine).
  const v8 = { ok: true, health: { ok: true }, evaluatedAt: new Date(END).toISOString(), side: "BUYERS", state: "CONFIRMED", visitId: "v1", zoneId: "z1",
    bar1: { startMs: END - 10 * MIN, closeTimeMs: END - 5 * MIN, side: "BUYERS" }, bar2: { startMs: END - 5 * MIN, closeTimeMs: END, side: "BUYERS" },
    confirmedAtBarCloseMs: END, visitStartedAt: new Date(T0 + 10 * MIN).toISOString() };
  const { asV7 } = run();
  assert.equal(asV7.visit.visitId, "v1"); // Engine 26's visit id; Engine 4 must take the same id from Engine 26 (Engine 4 change)
  const e4 = engine4ConfirmFromV8({ v8, v7: asV7, evaluationTimeMs: END });
  const gate = evaluateEngine3V7LiveGate({ v7: asV7, engine4Confirm: e4, engine26LocationCandidate: CAND, evaluationTimeMs: END });
  assert.deepEqual(gate.blockers, []);
  assert.equal(gate.approved, true);
  const e4bad = engine4ConfirmFromV8({ v8: { ...v8, side: "SELLERS" }, v7: asV7, evaluationTimeMs: END });
  assert.equal(evaluateEngine3V7LiveGate({ v7: asV7, engine4Confirm: e4bad, engine26LocationCandidate: CAND, evaluationTimeMs: END }).approved, false);
});

test("visit comes from Engine 26, not Engine 4: Engine 4 on its own visit id (today's format) -> Engine 6 blocks", () => {
  const v8 = { ok: true, health: { ok: true }, evaluatedAt: new Date(END).toISOString(), side: "BUYERS", state: "CONFIRMED", visitId: "7000|7040|2026-12-07T15:10:00.000Z", zoneId: "z1",
    confirmedAtBarCloseMs: END - 5 * MIN };
  const { record, asV7 } = run();
  assert.equal(record.visitId, "v1");
  const gate = evaluateEngine3V7LiveGate({ v7: asV7, engine4Confirm: engine4ConfirmFromV8({ v8, v7: asV7, evaluationTimeMs: END }), engine26LocationCandidate: CAND, evaluationTimeMs: END });
  assert.equal(gate.approved, false);
});

test("audit #6: a GO that started before this Engine 26 visit never makes entryOk yes", () => {
  // A new Engine 26 visit 5 min ago: the replay covers this visit only, so the earlier GO is not carried in.
  const { record, asV7 } = run({ engine26Location: E26LOC({ visitStartedAt: new Date(END - 5 * MIN).toISOString(), visitId: "v2" }) });
  assert.equal(record.visitId, "v2");
  assert.equal(record.go, null);
  assert.equal(asV7.entryOk, "no");
  // Belt and braces: the contract itself refuses a GO older than the visit.
  const old = toV7Contract({ record: { ok: true, health: { ok: true }, go: { side: "LONG", signal: "SIDE_WINNING", startMs: END - 20 * MIN }, visitStartMs: END - 5 * MIN, price: 7031 },
    location: { priceInZoneOrBand: true }, now: END, entry: { ok: true } });
  assert.equal(old.entryOk, "no");
  assert.equal(old.call.inThisVisit, false);
  assert.match(old.reason, /started before this Engine 26 visit/);
  const none = run({ engine26Location: null });
  assert.equal(none.asV7.entryOk, "no", "no Engine 26 visit = no entry");
});

test("no Engine 26 zone -> WAIT, never approves", () => {
  const { record, asV7 } = runEngine3NextCycle({ bars5m: B5, currentPrice: 7031, evaluationTimeMs: END });
  assert.equal(record.state, "WAIT");
  assert.equal(asV7.entryOk, "no");
});

test("price feed check: a snapshot price far from the 1m bars is replaced and flagged", () => {
  const forming = [{ time: (END - 30000) / 1000, open: 7031, high: 7032, low: 7030, close: 7031 }];
  const r = priceCheck(7090, forming, END);
  assert.equal(r.ok, false);
  assert.equal(r.price, 7031);
  const { asV7 } = run({ currentPrice: 7090, bars1m: forming });
  assert.ok(asV7.warnings.includes("PRICE_FEED_MISMATCH"));
});

test("entry timing modes, next zones", () => {
  const go = { side: "LONG", startMs: T0 };
  assert.equal(entryTiming(go, [], [], "AT_GO").ok, true);
  assert.equal(entryTiming(go, [{ startMs: T0, closeTimeMs: T0 + 5 * MIN, open: 1, close: 2 }], [], "5m").ok, false);
  const nz = nextZonesFromInventory({ negotiatedZones: [{ lo: 6900, hi: 6940 }, { lo: 7060, hi: 7090 }, { lo: 7100, hi: 7120 }] }, { low: 7000, high: 7040 });
  assert.deepEqual(nz, { above: { low: 7060, high: 7090 }, below: { low: 6900, high: 6940 } });
});

test("v7-shaped record on an error never approves", () => {
  const r = toV7Contract({ record: { ok: false, health: { ok: false } }, location: null, now: END, entry: null });
  assert.equal(r.ok, false);
  assert.equal(r.entryOk, "no");
});

test("day log: one line per change, GO start / entry OK / end, nothing when unchanged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3next-"));
  const env = { ENGINE3_NEXT_LOG_DIR: dir };
  const { record } = run();
  const ev1 = logCycle(record, { env, nowMs: END });
  assert.deepEqual(ev1.map((e) => e.type), ["GO_START", "ENTRY_OK"]);
  assert.deepEqual(logCycle(record, { env, nowMs: END + MIN }), []);
  const ended = { ...record, go: null, state: "WAIT", lastGo: { ...record.go, endMs: END + 2 * MIN, endReason: "TWO_5M_CLOSES_PAST_MIDLINE_AGAINST" } };
  const ev2 = logCycle(ended, { env, nowMs: END + 2 * MIN });
  assert.equal(ev2[0].type, "GO_END");
  assert.equal(ev2[0].endReason, "TWO_5M_CLOSES_PAST_MIDLINE_AGAINST");
  const day = summarizeDay(readDay(dir, new Date(END - 7 * 3600e3).toISOString().slice(0, 10)));
  assert.equal(day.gos, 1);
  assert.equal(day.ends.TWO_5M_CLOSES_PAST_MIDLINE_AGAINST, 1);
});

test("Engine 22 alert is logged once and wakes the Chart Reader + writes a wake for the Zone Learner", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3next-"));
  const env = { ENGINE3_NEXT_LOG_DIR: dir, ENGINE3_NEXT_ENABLED: "yes" };
  let woke = 0;
  const watcher = startEngine3NextWatcher({ env, pictureJob: () => ({ wakeNow: async () => { woke += 1; } }), now: () => END - MIN, everyMs: 1e9 });
  watcher.stop();
  const rec = { ...run().record, alerts: { engine22: { active: true, price: 7021, ratio: ".618", text: "watch" }, negotiation: { active: false } } };
  const ev = logCycle(rec, { env, nowMs: END });
  assert.ok(ev.some((e) => e.type === "ENGINE22_ALERT"));
  const fresh = await watcher.tickOnce();
  assert.equal(fresh.length, 1);
  assert.equal(woke, 1);
  assert.equal((await watcher.tickOnce()).length, 0); // only once
  const wakes = fs.readFileSync(path.join(dir, `wakes-${new Date(END - 7 * 3600e3).toISOString().slice(0, 10)}.jsonl`), "utf8").trim().split("\n");
  assert.equal(JSON.parse(wakes[0]).fib, 7021);
});

test("state key and events are pure", () => {
  const k = stateKey({ zone: { low: 1, high: 2 }, go: null, alerts: null });
  assert.deepEqual(eventsOf(k, k, {}), []);
});

import { buildEngine3NextView } from "../logic/traderView/buildTraderView.js";
test("Trader View line: shadow vs live, GO and entry text", () => {
  const { record, asV7 } = run();
  const node = { confluence: { context: { reaction: { engine3Next: record } } } };
  const v = buildEngine3NextView(node);
  assert.equal(v.role, "SHADOW");
  assert.match(v.text, /New Engine 3 \(shadow\): GO LONG — holding the midline since \d\d:\d\d AZ · entry OK/);
  // LIVE only when Engine 6's permission actually came from the new engine (audit F19).
  const swappedOnly = { confluence: { context: { reaction: { engine3Next: record, engine3V7Legacy: null } } } };
  assert.equal(buildEngine3NextView(swappedOnly).role, "SHADOW");
  const liveNode = { ...swappedOnly, permission: { paper: { engine3Source: "next" } } };
  assert.equal(buildEngine3NextView(liveNode).role, "LIVE");
  assert.equal(buildEngine3NextView({}), null);
});

test("negotiation (chop) alert is logged once and wakes the Chart Reader; the Trader View shows NEUTRAL + the alert", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3next-"));
  const env = { ENGINE3_NEXT_LOG_DIR: dir, ENGINE3_NEXT_ENABLED: "yes" };
  const woke = [];
  const watcher = startEngine3NextWatcher({ env, pictureJob: () => ({ wakeNow: async (why) => { woke.push(why); } }), now: () => END - MIN, everyMs: 1e9 });
  watcher.stop();
  const neg = { active: true, text: "Negotiation at the midline: a big move is likely soon.", wakes: ["CHART_READER"] };
  const rec = { ...run().record, go: null, state: "WAIT", negotiating: true, alerts: { negotiation: neg } };
  assert.ok(logCycle(rec, { env, nowMs: END }).some((e) => e.type === "NEGOTIATION_ALERT"));
  assert.equal((await watcher.tickOnce()).length, 1);
  assert.deepEqual(woke, ["NEGOTIATION_ALERT"]);
  assert.deepEqual(logCycle(rec, { env, nowMs: END + MIN }), []);
  const v = buildEngine3NextView({ confluence: { context: { reaction: { engine3Next: rec } } } });
  assert.match(v.text, /NEUTRAL · Negotiation at the midline: a big move is likely soon\./);
});

import { rideEntryPlan } from "../logic/engine3/next/runEngine3Next.js";
test("C: entry needs two candles IN A ROW in the trade direction", () => {
  const go = { side: "LONG", startMs: T0 };
  const c = (i, o, cl) => ({ startMs: T0 + i * 5 * MIN, closeTimeMs: T0 + (i + 1) * 5 * MIN, open: o, close: cl });
  assert.equal(entryTiming(go, [c(0, 1, 2), c(1, 2, 1), c(2, 1, 2)], [], "5m").ok, false, "green, red, green = not in a row");
  const ok = entryTiming(go, [c(0, 1, 2), c(1, 2, 1), c(2, 1, 2), c(3, 2, 3)], [], "5m");
  assert.equal(ok.ok, true);
  assert.equal(ok.atMs, T0 + 20 * MIN);
});

test("B: ride entry plan = limit at the midline, market after one 5m candle only inside the zone, no chase", () => {
  const p = rideEntryPlan({ side: "LONG", signal: "EMA10_RIDE", startMs: T0 }, { low: 7000, high: 7040, midline: 7020 });
  // N03: the 5 minutes count from when Engine 6 / 8 actually place the limit, not from the GO.
  assert.deepEqual([p.type, p.limitPrice, p.goAtMs, p.fallbackAfterLimitPlacedMin, p.marketOnlyIfInZone, p.noChaseOutsideZone],
    ["LIMIT_AT_MIDLINE_THEN_MARKET_IN_ZONE", 7020, T0, 5, { low: 7000, high: 7040 }, true]);
  assert.equal(p.fallbackAtMs, undefined);
  assert.equal(rideEntryPlan({ side: "LONG", signal: "SIDE_WINNING", startMs: T0 }, { low: 7000, high: 7040, midline: 7020 }), null);
});

test("F03: the entry location check uses Engine 26's approach side (buffer on that side only)", () => {
  // Price 7043 is in the ABOVE buffer (6 pts) but not in a BELOW buffer.
  const above = run({ currentPrice: 7043, bars1m: ones(7043, END), engine26Location: E26LOC({ approachSide: "ABOVE" }) });
  const below = run({ currentPrice: 7043, bars1m: ones(7043, END), engine26Location: E26LOC({ approachSide: "BELOW" }) });
  assert.equal(above.record.priceInZoneOrBand, true);
  assert.equal(below.record.priceInZoneOrBand, false);
});

test("F18: a wake that fails is retried on the next tick (the seen mark advances only after handling)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3next-"));
  const env = { ENGINE3_NEXT_LOG_DIR: dir, ENGINE3_NEXT_ENABLED: "yes" };
  let fail = true;
  const w = startEngine3NextWatcher({ env, now: () => END - MIN, everyMs: 1e9,
    pictureJob: () => ({ wakeNow: async () => { if (fail) throw new Error("x"); } }) });
  w.stop();
  const rec = { ...run().record, go: null, state: "WAIT", alerts: { negotiation: { active: true, text: "n" } } };
  logCycle(rec, { env, nowMs: END });
  fs.chmodSync(dir, 0o500); // make the wake file write fail
  const first = await w.tickOnce();
  fs.chmodSync(dir, 0o700);
  fail = false;
  const second = await w.tickOnce();
  assert.equal(first.length + second.length >= 1, true);
  assert.equal((await w.tickOnce()).length, 0);
});

// ---------- re-audit #2 / #3 fixes ----------

test("re-audit #2: no snapshot price = feed NOT healthy, even with a forming 1m bar (fail closed)", () => {
  const now = T0 + 30 * 1000;
  const forming = [{ time: T0 / 1000, open: 7010, high: 7012, low: 7008, close: 7011 }];
  const px = priceCheck(null, forming, now);
  assert.equal(px.ok, false);
  assert.equal(px.noCurrentPrice, true);
  assert.equal(px.price, 7011, "the 1m close is shown for context only");
});

test("N10: a bad price feed on an open GO makes entryOk no and the record unhealthy", () => {
  const { record, asV7 } = run({ currentPrice: 7100 }); // 1m bars say 7031
  assert.equal(record.health.ok, false);
  assert.ok(record.health.warnings.includes("PRICE_FEED_MISMATCH"));
  assert.equal(asV7.entryOk, "no");
  assert.equal(record.entryOk, "no");
  assert.match(asV7.reason, /data not healthy/);
});

test("N07: 5m history that does not reach back to the visit start = no entry, record unhealthy (no guessing)", () => {
  const { record, asV7 } = run({ engine26Location: E26LOC({ visitStartedAt: new Date(T0 - 60 * MIN).toISOString() }) });
  assert.ok(record.health.warnings.includes("HISTORY_SHORT"));
  assert.equal(record.health.ok, false);
  assert.equal(asV7.entryOk, "no");
});

test("N08: with no 5m feed, the entry check uses the same 5m rebuilt from 1m as the decision", () => {
  const b1 = B5.flatMap((b) => Array.from({ length: 5 }, (_, k) => ({ time: b.time + k * 60, open: k ? b.close : b.open, high: b.high, low: b.low, close: b.close, volume: 20 })));
  const { record, asV7 } = run({ bars5m: [], bars1m: b1 });
  assert.equal(record.state, "GO_LONG");
  assert.equal(record.entry.ok, true);
  assert.equal(asV7.entryOk, "yes");
});

test("N09: a failed Chart Reader wake is retried (not marked handled); one wake line once it works", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3next-"));
  const env = { ENGINE3_NEXT_LOG_DIR: dir, ENGINE3_NEXT_ENABLED: "yes" };
  let tries = 0;
  const w = startEngine3NextWatcher({ env, now: () => END - MIN, everyMs: 1e9,
    pictureJob: () => ({ wakeNow: async () => { tries += 1; if (tries < 2) throw new Error("down"); } }) });
  w.stop();
  const rec = { ...run().record, go: null, state: "WAIT", alerts: { negotiation: { active: true, text: "n" } } };
  logCycle(rec, { env, nowMs: END });
  assert.equal((await w.tickOnce()).length, 0, "first try failed: not handled");
  assert.equal((await w.tickOnce()).length, 1, "second try works");
  assert.equal((await w.tickOnce()).length, 0, "only once");
  const f = fs.readdirSync(dir).find((x) => x.startsWith("wakes-"));
  const lines = fs.readFileSync(path.join(dir, f), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).chartReaderWoken, true);
});

test("owner 21:14: a ride GO enters at market like the other GOs (limit plan on hold, not published)", () => {
  const rec = { ok: true, health: { ok: true, warnings: [] }, visitStartMs: T0, go: { side: "LONG", signal: "EMA10_RIDE", startMs: T0 + 5 * MIN } };
  const v = toV7Contract({ record: rec, location: { priceInZoneOrBand: true }, now: T0 + 6 * MIN, entry: { ok: true } });
  assert.equal(v.entryOk, "yes");
  assert.equal(v.entryPlan, null);
  const out = toV7Contract({ record: rec, location: { priceInZoneOrBand: false }, now: T0 + 6 * MIN, entry: { ok: true } });
  assert.equal(out.entryOk, "no", "still only with price in the zone or its buffer");
});
