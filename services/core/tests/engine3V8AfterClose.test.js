// Engine 3 v8 — after a trade closes, price comes within 10 points of the midline first (ENGINE3.md §2, Brian Dec 22 2026 09:36, Dec 30 17:59). Synthetic candles only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterClose, lastTradeFrom } from "../logic/engine3/v8/afterClose.js";
import { decideV8 } from "../logic/engine3/v8/decide.js";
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
const run = (closes, x = {}) => { const { five } = mk(closes); return afterClose({ lastTrade: trade(), z: Z, five, now: T0 + closes.length * FIVE, ...x }); };

test("closed and price more than 10 points from the midline: no call; exactly 10 points away opens it for either side", () => {
  const r = run([7424, 7421, 7419.25, 7423], { lastTrade: trade({ exitPrice: 7425 }) });
  assert.deepEqual([r.state, r.open], ["WAITING", false]);
  const h = run([7422, 7419]);
  assert.deepEqual([h.state, h.open, h.hitAtMs], ["DONE", true, T0 + 2 * FIVE]);
  const below = mk([7398, 7398.75, 7399], 7395); // the same from below: 7399 is 10 points under 7409
  assert.equal(afterClose({ lastTrade: trade({ exitPrice: 7395 }), z: Z, five: below.five.slice(0, 2), now: T0 + 2 * FIVE }).state, "WAITING");
  assert.equal(afterClose({ lastTrade: trade({ exitPrice: 7395 }), z: Z, five: below.five, now: T0 + 3 * FIVE }).state, "DONE");
});
test("Brian's Dec 30 chart: price turned at 7359, short of the 7354.25 midline: that counts", () => {
  const z = { id: "b", low: 7335.25, high: 7373.25, midline: 7354.25 }, { five } = mk([7372, 7359, 7370], 7380);
  assert.equal(afterClose({ lastTrade: trade({ exitPrice: 7380 }), z, five, now: T0 + 3 * FIVE }).hitAtMs, T0 + 2 * FIVE);
});
test("live: a trade that closed after the cycle started is closed: no call", () => {
  const j = [{ tradeId: "x", direction: "SHORT", status: "CLOSED", entry: { time: T0 - 60 * MIN }, summary: { closeTime: T0 + 20000 }, events: [] }];
  assert.equal(afterClose({ lastTrade: lastTradeFrom(j), z: Z, now: T0 }).state, "WAITING");
  const d = decideV8({ zone: Z, now: T0, lastTrade: lastTradeFrom(j), ledger: [{ key: "z|SHORT|1", side: "SHORT", startMs: T0 - TEN, status: "LIVE" }] });
  assert.deepEqual(d.ledgerUpdates.map((u) => [u.status, u.reason]), [["WAITING", "TRADE_CLOSED"], ["ENDED", "TRADE_CLOSED"]], "both are saved");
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
test("coming near before the close does not count; a jump over the midline does; closed near the midline does", () => {
  const { five } = mk([7405, 7425, 7426, 7425, 7426], 7430, T0 - 2 * FIVE);
  assert.equal(afterClose({ lastTrade: trade(), z: Z, five, now: T0 + 3 * FIVE }).state, "WAITING");
  const g = mk([7425, 7392, 7391, 7390], 7426); g.five[1] = { ...g.five[1], open: 7393, high: 7393 };
  assert.notEqual(afterClose({ lastTrade: trade(), z: Z, ...g, now: T0 + 4 * FIVE }).hitAtMs, null);
  const inside = (exitPrice, x = {}) => (({ five }) => afterClose({ lastTrade: trade({ closedAtMs: T0 + 2 * MIN, exitPrice, ...x }), z: Z, five, now: T0 + 2 * FIVE }))(mk([7394, 7393], 7430)); // the 5m candle ran 7430 -> 7394
  assert.equal(inside(7409).hitAtMs, T0 + FIVE, "closed at the midline"); assert.equal(inside(7401).hitAtMs, T0 + FIVE, "closed 8 points from it");
  assert.equal(inside(7422).hitAtMs, T0 + FIVE, "7422 to 7394 went through it after the close");
  assert.equal(inside(7397).state, "WAITING", "the candle crossed before the close, not after");
  assert.equal(run([7422, 7421], { lastTrade: trade({ closedAtMs: T0 + 2 * MIN, exitPrice: 7409 }) }).state, "WAITING", "booked late: price was not there");
});
test("open trade, no trade ever, or no list given: normal rules; unreadable trades: no call", () => {
  const open = (lastTrade) => run([7422, 7421], { lastTrade }).open;
  assert.equal(open(trade({ open: true, closedAtMs: null })), true);
  assert.equal(open({ read: true, trade: null }), true);
  assert.equal(open(null), true);
  assert.equal(open({ read: false, trade: null }), false);
  assert.equal(open(trade({ closedAtMs: null })), false);
});
test("remembered: an empty journal after a restart cannot clear a waiting trade; a done one stays done without its candles", () => {
  const m = (e) => new Map([[e.key, e]]), w = run([7422, 7421]).updates[0], d = run([7410, 7405]).updates[0];
  assert.deepEqual([w.status, d.status], ["WAITING", "DONE"]);
  assert.equal(run([7422, 7421], { lastTrade: { read: true, trade: null }, book: m(w) }).state, "WAITING");
  assert.equal(run([7422, 7421], { lastTrade: { read: true, trade: null, missing: true }, book: m(w) }).state, "NOT_READ");
  const late = { lastTrade: trade(), z: Z, five: [], book: m(d), now: T0 + 90 * 3600e3 };
  assert.deepEqual([afterClose(late).open, afterClose(late).updates], [true, []], "written once");
  assert.equal(afterClose({ ...late, lastTrade: { read: false, trade: null } }).state, "NOT_READ", "not read beats an older result");
  assert.equal(afterClose({ ...late, lastTrade: trade({ tradeId: "t2", closedAtMs: T0 + 80 * 3600e3 }) }).state, "WAITING", "the next closed trade starts it again");
});
test("another zone before the hit: price has to come near that zone's own midline", () => {
  const { five } = mk([7410, 7405, 7404]);
  assert.equal(afterClose({ lastTrade: trade(), z: { id: "b", midline: 7354.25 }, five, now: T0 + 15 * MIN }).state, "WAITING");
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
const BEFORE = Array.from({ length: 150 }, (_, i) => 7446 + 4 * Math.sin(i / 9)), N = BEFORE.length;
function live(tail, lastTrade) {
  const closes = [...BEFORE, ...tail];
  const ten = closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { startMs: T0 + i * TEN, open: o, high: Math.max(o, c) + 0.25, low: Math.min(o, c) - 0.25, close: c }; });
  const five = ten.flatMap((b) => { const m = (b.open + b.close) / 2, f = (s, o, c, h, l) => ({ startMs: s, open: o, high: h, low: l, close: c }); return [f(b.startMs, b.open, m, Math.max(b.open, m), Math.min(b.open, m)), f(b.startMs + FIVE, m, b.close, Math.max(m, b.close), Math.min(m, b.close))]; });
  let ledger = []; const gos = [], all = [];
  for (let t = ten[N].startMs; t <= ten.at(-1).startMs + TEN; t += FIVE) {
    const r = decideV8({ zone: Z, bars10m: ten, bars5m: five, now: t + MIN, line: { ok: true, color: "YELLOW", reading: 55 }, indexes: { ok: true, set: "NIGHT", need: 3, total: 5, bull: 5, bear: 5 }, engine22: { countKilled: false, submicro: { wave: "C", direction: "DOWN", levels: [] } },
      lastTrade: typeof lastTrade === "function" ? lastTrade(t + MIN) : lastTrade, ledger });
    for (const u of r.ledgerUpdates) if (u.status === "LIVE") gos.push(u.startMs);
    ledger = ledgerForDecision([...ledger, ...r.ledgerUpdates]); all.push(r);
  }
  return { gos, all, ledger };
}
const closeOf = (k) => T0 + (N + k + 1) * TEN; // the close of the k-th candle of the tail
const DOWN = [7430, 7422, 7414, 7406, 7403, 7402, 7401, 7403]; // 7406 = the first close below the midline
test("decision: a trade closed below the midline: no new SHORT until price is back within 10 points of it, then the next fitting close", () => {
  assert.deepEqual(live(DOWN, { read: true, trade: null }).gos, [closeOf(3)]);
  assert.deepEqual(live(DOWN, null).gos, [closeOf(3)], "no list given = the rule is not applied");
  const closed = trade({ closedAtMs: closeOf(4), exitPrice: 7396 }), only = (now) => (now >= closeOf(4) ? closed : { read: true, trade: null });
  const x = live([...DOWN.slice(0, 4), 7396, 7395, 7394, 7393, 7395], only);
  assert.deepEqual(x.gos, [closeOf(3)], "never came back: nothing");
  assert.match(x.all.at(-1).reasons.join(" "), /price has to come within 10 points of the midline 7409 first/);
  const y = live([...DOWN.slice(0, 4), 7396, 7395, 7401, 7396, 7394], only);
  assert.deepEqual(y.gos, [closeOf(3), closeOf(6)], "7401 is 8 points from it and closes below the midline: the next SHORT");
});
test("decision: a GO from before the close ends with the trade and does not come back", () => {
  const at = closeOf(3) + 12 * MIN, tail = [7430, 7422, 7414, 7406, 7396, 7395, 7394, 7395];
  const r = live(tail, (now) => (now >= at ? trade({ closedAtMs: at, exitPrice: 7396 }) : trade({ open: true, closedAtMs: null })));
  const e = r.ledger.find((x) => !x.kind && x.startMs === closeOf(3));
  assert.deepEqual([e.status, e.reason], ["ENDED", "TRADE_CLOSED"]);
  assert.equal(r.all.some((x) => x.asOfMs >= at && x.go.active), false);
});
test("decision: a trade that closed within 10 points of the midline has nothing to wait for: the next fitting 10-minute close can call", () => {
  const at = closeOf(3) + 12 * MIN, r = live(DOWN, (now) => (now >= at ? trade({ closedAtMs: at, exitPrice: 7403 }) : trade({ open: true, closedAtMs: null })));
  assert.deepEqual(r.gos, [closeOf(3), closeOf(5)]);
});
test("wiring: the live cycle passes the trade through; the snapshot always gives the paper trades", () => {
  const { record } = runEngine3V8Cycle({ evaluationTimeMs: T0, lastTrade: trade({ closedAtMs: T0 - MIN }) });
  assert.equal(record.facts.afterTrade.state, "WAITING");
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  assert.match(src, /lastTrade: readLastPaperTradeForEngine3V8\(strategy1PaperJournalFile\(\)/);
  assert.match(src, /readEsMasterRows\(\{ nowMs \}\), readIndexAlignment\(\{ nowMs \}\)/);
});
