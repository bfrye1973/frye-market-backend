// Engine 3 v8 — after a trade closes, wait for the midline (ENGINE3.md §00 item 8, owner Dec 22 2026 09:36). Synthetic candles only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterClose, afterCloseAllows, lastTradeFrom, AFTER_CLOSE_LOCK } from "../logic/engine3/v8/afterClose.js";
import { decideV8, cage } from "../logic/engine3/v8/decide.js";
import { readLedger, appendLedger, ledgerForDecision, readLastPaperTrade } from "../logic/engine3/v8/v8Store.js";
import { runEngine3V8Cycle } from "../logic/engine3/v8/runEngine3V8.js";

const MIN = 60000, FIVE = 5 * MIN, TEN = 10 * MIN, T0 = Date.UTC(2026, 11, 1, 0, 0);
const Z = { id: "z", low: 7390, high: 7428, midline: 7409 };
const trade = (x = {}) => ({ read: true, trade: { tradeId: "t1", side: "SHORT", open: false, closedAtMs: T0, exitPrice: 7420, ...x } });
/** 5m candles from closes, first one opening at the close of the trade; 10m candles from pairs. */
const mk = (closes, o0 = 7420, t0 = T0) => {
  const five = closes.map((c, i) => { const o = i ? closes[i - 1] : o0; return { startMs: t0 + i * FIVE, closeTimeMs: t0 + (i + 1) * FIVE, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c }; });
  const ten = [];
  for (let i = 0; i + 1 < five.length; i += 2) ten.push({ startMs: five[i].startMs, closeTimeMs: five[i + 1].closeTimeMs, open: five[i].open, high: Math.max(five[i].high, five[i + 1].high), low: Math.min(five[i].low, five[i + 1].low), close: five[i + 1].close });
  return { five, ten };
};
const run = (closes, x = {}) => { const { five, ten } = mk(closes); return afterClose({ lastTrade: trade(), z: Z, five, ten, storyStartMs: T0 - TEN, now: T0 + closes.length * FIVE, ...x }); };
const both = (r) => ["LONG", "SHORT"].map((s) => afterCloseAllows(r, s));

test("closed and the midline not hit (a point away is not a hit): no call, either side", () => {
  const r = run([7418, 7412, 7410.25, 7414]);
  assert.equal(r.state, "WAITING"); assert.deepEqual(both(r), [false, false]);
});
test("hit but no side has won: no call, either side", () => {
  const r = run([7414, 7409]);
  assert.equal(r.state, "WATCHING"); assert.deepEqual(both(r), [false, false]);
});
test("sellers win (10m close below + next 5m below): only SHORT; buyers defend: only LONG", () => {
  assert.equal(run([7410, 7405]).state, "WATCHING", "the next 5m has not closed");
  const s = run([7410, 7405, 7404]); assert.equal(s.winner, "SHORT"); assert.deepEqual(both(s), [false, true]);
  const b = run([7408, 7413, 7414]); assert.equal(b.winner, "LONG"); assert.deepEqual(both(b), [true, false]);
  assert.equal(run([7410, 7405, 7411]).state, "WATCHING", "the 5m went back over: nobody won");
});
test("a win needs the hit first: closes past the midline before it do not count", () => {
  const { five, ten } = mk([7414, 7415, 7416, 7417]);
  assert.equal(afterClose({ lastTrade: trade(), z: Z, five, ten, now: T0 + 4 * FIVE }).state, "WAITING");
  assert.equal(run([7414, 7415, 7416, 7409, 7409]).state, "WATCHING");
});
test("live: a trade that closed after the cycle started is closed: no call", () => {
  const j = [{ tradeId: "x", direction: "SHORT", status: "CLOSED", entry: { time: T0 - 60 * MIN }, summary: { closeTime: T0 + 20000 }, events: [] }];
  assert.equal(afterClose({ lastTrade: lastTradeFrom(j), z: Z, now: T0 }).state, "WAITING");
  const d = decideV8({ zone: Z, now: T0, lastTrade: lastTradeFrom(j), ledger: [{ key: "z|SHORT|1", side: "SHORT", startMs: T0 - TEN, status: "LIVE" }] });
  assert.deepEqual(d.ledgerUpdates.map((u) => [u.status, u.atMs]), [["WAITING", T0], ["ENDED", T0]], "both are saved");
});
test("journal file: broken = not read; not there = missing; only this strategy's PAPER trades", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e3j-")), "j.json"), q = { symbol: "ES", strategyId: "s" };
  assert.deepEqual(readLastPaperTrade(f, q), { read: true, trade: null, missing: true });
  fs.writeFileSync(f, "[{"); assert.equal(readLastPaperTrade(f, q).read, false);
  fs.writeFileSync(f, "{}"); assert.equal(readLastPaperTrade(f, q).read, false);
  const t = (id, x) => ({ tradeId: id, symbol: "ES", strategyId: "s", accountMode: "PAPER", status: "OPEN", entry: { time: T0 }, ...x });
  fs.writeFileSync(f, JSON.stringify([t("a"), t("b", { accountMode: "REAL", entry: { time: T0 + 1 } }), t("c", { strategyId: "o", entry: { time: T0 + 2 } })]));
  assert.equal(readLastPaperTrade(f, q).trade.tradeId, "a");
  fs.writeFileSync(f, JSON.stringify([t("a", { status: "CLOSED", summary: { closeTime: Date.now() + 3600e3 } }), t("n", { symbol: "NQ", entry: { time: T0 + 5 } })]));
  const c = readLastPaperTrade(f, q).trade;
  assert.deepEqual([c.tradeId, c.open], ["a", false], "closed is closed, whatever the cycle's clock says; another symbol is ignored");
});
test("the other side can win it later", () => assert.equal(run([7408, 7413, 7414, 7404, 7403]).winner, "SHORT"));
test("a touch before the close does not count; a jump over the midline does; closed at the midline does", () => {
  const { five, ten } = mk([7405, 7415, 7416, 7415, 7416], 7420, T0 - 2 * FIVE);
  assert.equal(afterClose({ lastTrade: trade(), z: Z, five, ten, now: T0 + 3 * FIVE }).state, "WAITING");
  const g = mk([7415, 7402, 7401, 7400]); g.five[1] = { ...g.five[1], open: 7403, high: 7403 };
  assert.notEqual(afterClose({ lastTrade: trade(), z: Z, ...g, now: T0 + 4 * FIVE }).hitAtMs, null);
  const inside = (exitPrice, x = {}) => run([7404, 7403], { lastTrade: trade({ closedAtMs: T0 + 2 * MIN, exitPrice, ...x }) }); // the 5m candle ran 7420 -> 7404
  assert.equal(inside(7409).hitAtMs, T0 + 2 * MIN, "closed at the midline");
  assert.equal(inside(7412).hitAtMs, T0 + 2 * MIN, "7412 to 7404 went through it after the close");
  assert.equal(inside(7406).state, "WAITING", "the candle crossed before the close, not after");
  assert.equal(run([7418, 7417], { lastTrade: trade({ closedAtMs: T0 + 2 * MIN, exitPrice: 7409 }) }).state, "WAITING", "booked late: price was not there");
});
test("open trade, no trade ever, or no list given: normal rules; unreadable trades: no call", () => {
  assert.deepEqual(both(run([7418, 7417], { lastTrade: trade({ open: true, closedAtMs: null }) })), [true, true]);
  assert.deepEqual(both(run([7418, 7417], { lastTrade: { read: true, trade: null } })), [true, true]);
  assert.deepEqual(both(run([7418, 7417], { lastTrade: null })), [true, true]);
  assert.deepEqual(both(run([7418, 7417], { lastTrade: { read: false, trade: null } })), [false, false]);
  assert.deepEqual(both(run([7418, 7417], { lastTrade: trade({ closedAtMs: null }) })), [false, false]);
});
test("remembered: an empty journal after a restart cannot clear a waiting trade; a done one stays done without its candles", () => {
  const w = run([7418, 7417]).updates[0];
  assert.equal(w.status, "WAITING");
  const m = (e) => new Map([[e.key, e]]);
  assert.equal(run([7418, 7417], { lastTrade: { read: true, trade: null }, book: m(w) }).state, "WAITING");
  const d = run([7410, 7405, 7404]).updates[0];
  assert.equal(d.status, "DONE");
  const late = { lastTrade: trade(), z: Z, five: [], ten: [], book: m(d), now: T0 + 90 * 3600e3 };
  assert.equal(afterClose({ ...late, storyStartMs: T0 - TEN }).winner, "SHORT");
  assert.equal(afterClose({ ...late, storyStartMs: T0 + 80 * 3600e3 }).state, "NORMAL", "a new zone story");
  assert.equal(afterClose({ ...late, storyStartMs: T0 - TEN, z: { ...Z, id: "new id" } }).winner, "SHORT", "same drawn zone, new id");
  assert.equal(afterClose({ ...late, z: { ...Z, id: "other", low: 7335.25, high: 7373.25, midline: 7354.25 } }).state, "NORMAL", "done, then another zone");
  assert.deepEqual(afterClose({ ...late, storyStartMs: T0 - TEN }).updates, [], "written once");
  assert.equal(afterClose({ ...late, storyStartMs: T0 - TEN, lastTrade: { read: false, trade: null } }).state, "NOT_READ", "not read beats an older result");
  assert.equal(afterClose({ ...late, storyStartMs: T0 - TEN, lastTrade: { read: true, trade: null, missing: true } }).state, "NOT_READ");
  const flip = run([7410, 7405, 7404, 7413, 7414], { book: m(d) }); assert.deepEqual([flip.winner, flip.updates[0]?.winner], ["LONG", "LONG"], "a new winner is saved");
  assert.equal(afterClose({ ...late, lastTrade: trade({ tradeId: "t2", closedAtMs: T0 + 80 * 3600e3 }), storyStartMs: T0 }).state, "WAITING", "the next closed trade starts it again");
});
test("another zone before any reaction: that zone's own midline has to be hit", () => {
  const { five, ten } = mk([7410, 7405, 7404]);
  assert.equal(afterClose({ lastTrade: trade(), z: { id: "b", midline: 7354.25 }, five, ten, now: T0 + 15 * MIN }).state, "WAITING");
});
test("store: the last closed trade's state outlives the 7-day window; older ones and old GOs do not", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3ac-")), now = T0 + 30 * 86400e3;
  appendLedger(dir, [{ kind: "AFTER_CLOSE", key: "AFTER_CLOSE|a", startMs: T0, status: "DONE" }, { kind: "AFTER_CLOSE", key: "AFTER_CLOSE|b", startMs: T0 + 1, status: "DONE" }, { key: "go", startMs: T0, status: "LIVE" }], T0 + 2);
  assert.deepEqual(readLedger(dir, now).map((e) => e.key), ["AFTER_CLOSE|b"]);
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "e3ac-"));
  appendLedger(d2, [{ key: "go", startMs: now, status: "LIVE" }], now);
  assert.equal(readLedger(d2, now).length, 1, "no closed trade saved: nothing changes");
});
test("journal reader: last filled trade, open / partly closed / closed, exit price, point in time", () => {
  const J = (id, at, x) => ({ tradeId: id, direction: "SHORT", entry: { time: new Date(at).toISOString() }, ...x });
  const closed = { status: "CLOSED", summary: { closeTime: new Date(T0 + 60 * MIN).toISOString() }, events: [{ qtyClosed: 0, price: 1 }, { qtyClosed: 1, price: 7373.25, ts: 1 }, { qtyClosed: 2, price: 7387.25, ts: 2 }] };
  const now = T0 + 90 * MIN;
  const r = lastTradeFrom([J("new", T0, closed), J("old", T0 - 86400e3, closed)], now).trade;
  assert.deepEqual([r.tradeId, r.open, r.closedAtMs, r.exitPrice], ["new", false, T0 + 60 * MIN, 7387.25]);
  assert.equal(lastTradeFrom([J("p", T0, { status: "PARTIAL", events: [{ qtyClosed: 1, price: 7373 }] })], now).trade.open, true, "part closed is not closed");
  assert.equal(lastTradeFrom([J("new", T0, closed)], T0 + 30 * MIN).trade.open, true, "not closed yet at that moment");
  assert.deepEqual(lastTradeFrom(null, now), { read: false, trade: null });
  assert.deepEqual(lastTradeFrom([], now), { read: true, trade: null });
});

// ---------- inside the decision ----------
const wave = (() => { const o = []; for (let i = 0; i < 170; i++) o.push(7440 + (i % 6 < 3 ? i % 3 : -(i % 3))); return o; })();
function live(tail, lastTrade) {
  const closes = [...wave, ...tail];
  const ten = closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { startMs: T0 + i * TEN, open: o, high: Math.max(o, c) + 0.25, low: Math.min(o, c) - 0.25, close: c }; });
  const five = ten.flatMap((b) => { const m = (b.open + b.close) / 2, f = (s, o, c, h, l) => ({ startMs: s, open: o, high: h, low: l, close: c }); return [f(b.startMs, b.open, m, Math.max(b.open, m), Math.min(b.open, m)), f(b.startMs + FIVE, m, b.close, Math.max(m, b.close), Math.min(m, b.close))]; });
  let ledger = []; const gos = [], all = [];
  for (let t = ten[wave.length].startMs; t <= ten.at(-1).startMs + TEN; t += FIVE) {
    const r = decideV8({ zone: Z, zones: [Z], bars10m: ten, bars5m: five, now: t + MIN, engine22: { countKilled: false }, lastTrade: typeof lastTrade === "function" ? lastTrade(t + MIN) : lastTrade, ledger, atZone: true });
    for (const u of r.ledgerUpdates) if (u.status === "LIVE") gos.push({ startMs: u.startMs, side: u.side, price: ten.find((b) => b.startMs + TEN === u.startMs).close });
    ledger = ledgerForDecision([...ledger, ...r.ledgerUpdates]); all.push(r);
  }
  return { gos, all, ledger };
}
const DROP = [7430, 7426, 7424, 7425, 7418, 7412, 7413, 7411, 7404, 7401, 7400.5];
test("decision: same candles, no closed trade = GO above the midline as today; after a closed trade the first GO is below it", () => {
  const at = T0 + (wave.length + 1) * TEN;
  const free = live(DROP, { read: true, trade: null });
  assert.ok(free.gos[0]?.side === "SHORT" && free.gos[0].price > Z.midline, JSON.stringify(free.gos));
  assert.deepEqual(live(DROP, null).gos, free.gos, "no trades given = exactly today's behavior");
  const after = live(DROP, trade({ closedAtMs: at, exitPrice: 7430 }));
  assert.ok(after.gos.length > 0 && after.gos.every((g) => g.side === "SHORT" && g.price < Z.midline), JSON.stringify(after.gos));
  assert.ok(after.all.some((r) => r.reasons[0]?.startsWith("AFTER_CLOSED_TRADE")));
  assert.ok(after.ledger.some((e) => e.reason?.includes(AFTER_CLOSE_LOCK)), "the early GO is dead, with the reason");
});
test("decision: a GO from before the close ends with the trade and does not come back", () => {
  const go = live(DROP, null).gos[0], at = go.startMs + 12 * MIN; // the trade is closed 12 minutes after its GO
  const r = live(DROP, (now) => (now >= at ? trade({ closedAtMs: at, exitPrice: 7420 }) : trade({ open: true, closedAtMs: null })));
  const e = r.ledger.find((x) => !x.kind && x.startMs === go.startMs);
  assert.deepEqual([e.status, e.reason], ["ENDED", "TRADE_CLOSED"]);
  assert.equal(r.all.some((x) => x.asOfMs >= at && x.go.active && x.go.startMs === go.startMs), false);
});
test("cage: the lock binds the AI's outside-the-zone exception too", () => {
  const x = { z: { ...Z, width: 38 }, price: 7430, atZone: true, healthy: true, activeMove: { value: "UP", phase: "RUNNING" }, trend: { ok: true, side: "ABOVE", blocks: null }, ema: 7420, engine22: { countKilled: false } };
  assert.deepEqual(cage(x).aiExceptionCalls, ["LONG_HOLDING_ABOVE_ZONE"]);
  assert.deepEqual(cage({ ...x, afterTrade: { state: "WAITING" } }).aiExceptionCalls, []);
  const y = { ...x, price: 7388, ema: 7395, activeMove: { value: "DOWN", phase: "RUNNING" }, trend: { ok: true, side: "BELOW", blocks: null } };
  assert.deepEqual(cage(y).aiExceptionCalls, ["SHORT_HOLDING_BELOW_ZONE"]);
  assert.deepEqual(cage({ ...y, afterTrade: { state: "WAITING" } }).aiExceptionCalls, []);
});
test("wiring: the live cycle passes the trade through; the snapshot always gives the paper trades", () => {
  const { record } = runEngine3V8Cycle({ evaluationTimeMs: T0, lastTrade: trade({ closedAtMs: T0 - MIN }) });
  assert.equal(record.facts.afterTrade.state, "WAITING");
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const call = src.slice(src.indexOf("const lastTrade = readLastPaperTradeForEngine3V8"), src.indexOf("appendEngine3V8Ledger(dir"));
  assert.match(call, /strategy1PaperJournalFile\(\)/); assert.match(call, /\n\s+lastTrade,\n/);
});
