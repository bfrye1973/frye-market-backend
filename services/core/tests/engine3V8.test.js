// Engine 3 — Brian's rules, one test per line of his page (docs/engines/ENGINE3.md, Dec 30 2026). Synthetic candles only.
import test from "node:test";
import assert from "node:assert/strict";
import { decideV8, cage, setupStart } from "../logic/engine3/v8/decide.js";
import { completed, tenFromFive, zoneOf, emaOf, entryArea, submicroSide, nextZone } from "../logic/engine3/v8/rules.js";
import { backAndForth, trendLine, lastWaveAtTarget } from "../logic/engine3/v8/stayOut.js";
import { V8_CONFIG } from "../logic/engine3/v8/config.js";

const MIN = 60000, TEN = 10 * MIN, T0 = Date.UTC(2026, 11, 1, 0, 0);
const Z = { low: 7390, high: 7428, midline: 7409, id: "z" };
const YELLOW = { ok: true, color: "YELLOW", reading: 55 }, RED = { ok: true, color: "RED", reading: 40 }, GREEN = { ok: true, color: "GREEN", reading: 70 };
const ALL = { ok: true, set: "DAY", need: 5, total: 8, bull: 8, bear: 8, noData: 0 }; // both sides open: the index rule has its own test
const e22 = (direction = "DOWN", x = {}) => ({ countKilled: false, submicro: { wave: "C", direction, complete: false, levels: [], ...x } });
const candles = (closes) => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { startMs: T0 + i * TEN, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c, volume: 100 }; });
// ~25 hours swinging above the zone, so there is 1-hour history and no fast move
const BEFORE = Array.from({ length: 150 }, (_, i) => 7446 + 4 * Math.sin(i / 9));
const DOWN = [7436, 7428, 7420, 7412, 7404]; // 7404 is the first close below the midline
const at = (closes, x = {}) => { const bars = candles(closes); return decideV8({ zone: Z, bars10m: bars, now: bars.at(-1).startMs + TEN + MIN, engine22: e22(), line: YELLOW, indexes: ALL, ...x }); };
/** Steps every 5 minutes like the server, keeping the GO list. `input(t)` may change what the engine is told. */
function live(closes, from, input = () => ({}), extraMin = 0) {
  const bars = candles(closes); let ledger = []; const all = [];
  for (let t = bars[from].startMs + TEN; t <= bars.at(-1).startMs + TEN + extraMin * MIN; t += 5 * MIN) {
    const r = decideV8({ zone: Z, bars10m: bars, now: t + MIN, engine22: e22(), line: YELLOW, indexes: ALL, ledger, ...input(t) });
    ledger = [...ledger, ...r.ledgerUpdates]; all.push({ t, r });
  }
  return { all, ledger, bars, closeOf: (i) => bars[i].startMs + TEN, r: all.at(-1).r };
}
const N = BEFORE.length;

test("the GO: yellow line + rules 1 to 4 at a 10-minute close = SHORT at that close; stop 40 points from it", () => {
  const r = at([...BEFORE, ...DOWN]);
  assert.equal(r.call, "SHORT", r.reasons.join(" | "));
  assert.equal(r.entryOk, true);
  assert.equal(r.go.startMs, Date.parse(r.lastCompleted10mCloseUtc));
  assert.equal(r.go.startPrice, 7404);
  assert.equal(r.go.stopShown, 7444);
  assert.deepEqual(r.entryArea, { low: 7390, high: 7408.75 }, "live entry: in the zone, below the midline");
  assert.equal(at([...BEFORE, ...DOWN.slice(0, -1)]).call, "WAIT", "7412 is still above the midline");
});
test("the GO, mirror: LONG above the midline and the 10 EMA with Submicro up", () => {
  const r = at([...BEFORE.map((x) => 2 * 7409 - x), ...DOWN.map((x) => 2 * 7409 - x)], { engine22: e22("UP") });
  assert.equal(r.call, "LONG", r.reasons.join(" | "));
  assert.equal(r.go.stopShown, 7374);
  assert.deepEqual(r.entryArea, { low: 7409.25, high: 7428 });
});

test("page §0: red or green = Strategy 2's turn, not known = no new trade", () => {
  for (const line of [RED, GREEN, { ok: false, reason: "ES_MASTER_READING_NOT_IN_YET" }, null]) {
    const r = at([...BEFORE, ...DOWN], { line });
    assert.equal(r.call, "WAIT", JSON.stringify(line)); assert.deepEqual(r.allowedCalls, ["WAIT"]); assert.equal(r.ledgerUpdates.length, 0);
  }
});

// ---- rules 1 to 4, one at a time ----
const open = (x) => cage({ z: zoneOf(Z), bar: { close: 7400 }, ema: 7410, engine22: e22(), trend: { ok: true, blocks: null }, line: YELLOW, indexes: ALL, ...x }).allowed;
test("rule 1: only inside the zone, up to its edges", () => {
  assert.equal(open({ bar: { close: 7390 } }).SHORT, true, "the bottom line itself: no room rule any more");
  assert.equal(open({ bar: { close: 7389.75 } }).SHORT, false);
  assert.equal(open({ bar: { close: 7428.25 }, ema: 7420, engine22: e22("UP") }).LONG, false);
});
test("rule 2: shorts only below the midline, longs only above it, never on it", () => {
  assert.deepEqual(open({ bar: { close: 7415 }, ema: 7420 }), { LONG: false, SHORT: false }, "never a SHORT above the midline");
  assert.deepEqual(open({ bar: { close: 7400 }, ema: 7395, engine22: e22("UP") }), { LONG: false, SHORT: false }, "never a LONG below the midline");
  assert.deepEqual(open({ bar: { close: 7409 }, ema: 7420 }), { LONG: false, SHORT: false });
  assert.equal(open({ bar: { close: 7408.75 }, ema: 7420 }).SHORT, true);
  assert.equal(open({ bar: { close: 7409.25 }, ema: 7400, engine22: e22("UP") }).LONG, true);
});
test("rule 3: shorts only below the 10-minute 10 EMA, longs only above it; no EMA = no trade", () => {
  assert.equal(open({ ema: 7395 }).SHORT, false);
  assert.equal(open({ ema: 7400 }).SHORT, false, "on it is not below it");
  assert.equal(open({ ema: null }).SHORT, false);
  assert.equal(open({ bar: { close: 7420 }, ema: 7425, engine22: e22("UP") }).LONG, false);
});
test("rule 4: only the way Submicro is going; dead, unread, finished or no direction = neither", () => {
  assert.equal(open({ engine22: e22("UP") }).SHORT, false);
  for (const x of [null, { countKilled: null }, { ...e22(), countKilled: true }, e22("DOWN", { complete: true }), e22(null)]) assert.deepEqual(open({ engine22: x }), { LONG: false, SHORT: false }, JSON.stringify(x));
  assert.equal(submicroSide(e22("UP")), "LONG");
});
test("nothing else is needed: no 5-minute candle, no full body, no close past the last candle's low", () => {
  const bars = candles([...BEFORE, ...DOWN]), last = bars.at(-1);
  Object.assign(bars.at(-2), { low: 7399 }); Object.assign(last, { open: 7404.5, high: 7416, low: 7400, close: 7404 });
  const r = decideV8({ zone: Z, bars10m: bars, bars5m: [], now: last.startMs + TEN + MIN, engine22: e22(), line: YELLOW, indexes: ALL });
  assert.equal(r.call, "SHORT", r.reasons.join(" | "));
});

test("rule 6 only writes down whether the indexes agree: too few or not known blocks nothing, and the GO keeps the answer", () => {
  const ix = (bull, bear) => ({ ...ALL, bull, bear });
  for (const [x, agreed] of [[ix(0, 5), true], [ix(3, 4), false], [ix(8, 0), false], [null, null], [{ ok: false }, null]]) {
    const { r } = live([...BEFORE, ...DOWN], N, () => ({ indexes: x }));
    assert.deepEqual([r.call, r.entryOk, r.facts.indexRule.blocks, r.facts.indexRule.SHORT.agreed], ["SHORT", true, false, agreed]);
    assert.equal(r.cage.locks.some((l) => l.name === "INDEXES_AGREE"), false);
  }
  const all = live([...BEFORE, ...DOWN], N, () => ({ indexes: ix(3, 4) })).all;
  assert.equal(all.flatMap((a) => a.r.ledgerUpdates).find((u) => u.status === "LIVE").indexes.agreed, false);
});
test("rule 6 with blocking turned on: enough indexes on the trade's side; not known = neither side", () => {
  const ix = (bull, bear) => ({ ...ALL, bull, bear }), bars = candles([...BEFORE, ...DOWN]), now = bars.at(-1).startMs + TEN + MIN;
  const short = (indexes) => decideV8({ zone: Z, bars10m: bars, bars5m: [], now, engine22: e22(), line: YELLOW, indexes }, { ...V8_CONFIG, indexRuleBlocks: true }).cage.allowed.SHORT;
  assert.deepEqual([ix(0, 5), ix(3, 4), ix(8, 0), null, { ok: false }, { ok: true, set: "NIGHT", need: 3, total: 5, bull: 1, bear: 3, noData: 0 }].map(short), [true, false, false, false, false, true]);
});

// ---- stay out ----
test("stay out: wave C with its 1.0 box touched blocks its own side until the next wave starts; not before 1.0; the GO that already runs stays", () => {
  const c = (direction, ratios, x = {}) => ({ countKilled: false, submicro: { wave: "C", direction, complete: false, levels: [0.618, 1, 1.618].map((ratio) => ({ ratio, touched: ratios.includes(ratio) })), ...x } });
  assert.equal(open({ engine22: c("DOWN", [0.618]) }).SHORT, true, "0.618 is not the end");
  for (const e of [c("DOWN", [0.618, 1]), c("DOWN", [1.618]), c("DOWN", [], { complete: true })]) assert.deepEqual(open({ engine22: e }), { LONG: false, SHORT: false });
  assert.deepEqual([lastWaveAtTarget(c("UP", [1])).atTarget, lastWaveAtTarget(c("UP", [1])).side], [true, "LONG"], "C up: no new longs");
  for (const wave of ["A", "B", "W1", "W2", "W3", "W4"]) assert.equal(lastWaveAtTarget(c("DOWN", [1], { wave })).atTarget, false, wave);
  assert.equal(open({ engine22: c("DOWN", [1], { wave: "W1" }) }).SHORT, true, "the next wave started: open again");
  const cut = T0 + (N + 5) * TEN + 5 * MIN, x = live([...BEFORE, ...DOWN, 7403, 7402], N, (t) => (t >= cut ? { engine22: c("DOWN", [1]) } : {})), r = x.all.find((q) => q.t === cut).r;
  assert.deepEqual([r.call, r.entryOk], ["SHORT", false]);
});
test("stay out: wave 5 at its target or complete blocks its own side; a wave 3 never does", () => {
  const w5 = (x) => ({ countKilled: false, submicro: { wave: "W5", direction: "DOWN", complete: false, levels: [{ ratio: 0.618, touched: true }, { ratio: 1, touched: false }], ...x } });
  assert.equal(open({ engine22: w5() }).SHORT, true, "not at its target yet");
  assert.equal(open({ engine22: w5({ levels: [{ ratio: 1, touched: true, touchedAt: "2026-12-21T09:50:00Z" }] }) }).SHORT, false);
  assert.equal(open({ engine22: w5({ complete: true }) }).SHORT, false);
  assert.equal(lastWaveAtTarget({ submicro: { wave: "W3", direction: "UP", levels: [{ ratio: 1, touched: true }] } }).atTarget, false);
  assert.equal(lastWaveAtTarget(w5({ levels: [{ ratio: 1, touched: true, touchedAt: "2026-12-21T09:50:00Z" }] })).atTargetMs, Date.UTC(2026, 11, 21, 9, 50));
});
test("stay out: back and forth across the midline; two closes on one side or a strong candle end it", () => {
  const z = zoneOf(Z), is = (c) => backAndForth(completed(candles(c), Date.UTC(2027, 0, 1), 10), z);
  assert.equal(is([7405, 7412, 7406]), true);
  assert.equal(is([7405, 7412, 7406, 7405]), false, "held one more close");
  assert.equal(is([7405, 7412, 7401]), false, "a strong candle out of it");
  assert.equal(is([7412, 7411, 7406]), false, "one cross is not back and forth");
  assert.equal(at([...BEFORE, 7415, 7405, 7412, 7406]).call, "WAIT");
});
test("stay out: a fast 1-hour move blocks the side against it, until one 1-hour close across; slow drifting never does", () => {
  const hours = (h) => completed(candles(h.flatMap((c, i) => Array.from({ length: 6 }, (_, k) => (i ? h[i - 1] : c) + ((c - (i ? h[i - 1] : c)) * (k + 1)) / 6))), Date.UTC(2027, 0, 1), 10);
  const saw = Array.from({ length: 20 }, (_, i) => (i % 2 ? 7010 : 6990)), up = (n, by) => Array.from({ length: n }, (_, i) => 7020 + by * i);
  assert.equal(trendLine(hours([...saw, ...up(8, 10)])).blocks, null, "9 closes");
  assert.equal(trendLine(hours([...saw, ...up(9, 10)])).blocks, "SHORT", "10 closes, gapping away");
  assert.equal(trendLine(hours([...saw, ...up(14, 2)])).blocks, null, "10 closes hugging the line");
  assert.equal(trendLine(hours([...saw, ...up(9, 10), 7000])).blocks, null, "one close across");
  assert.equal(trendLine(hours([7000, 7001])).ok, false);
  assert.equal(open({ trend: { ok: true, blocks: "SHORT" } }).SHORT, false);
  assert.equal(open({ trend: { ok: false } }).SHORT, false, "not enough history = no trade");
});
test("stay out: old or missing data", () => {
  const bars = candles([...BEFORE, ...DOWN]), p = { zone: Z, bars10m: bars, engine22: e22(), line: YELLOW, indexes: ALL, now: bars.at(-1).startMs + TEN + MIN };
  assert.equal(decideV8(p).call, "SHORT");
  assert.deepEqual(decideV8({ ...p, now: p.now + 20 * MIN }).health, ["STALE_10M_CANDLES"]);
  assert.deepEqual(decideV8({ ...p, zone: null }).health, ["NO_ZONE"]);
  assert.deepEqual(decideV8({ ...p, bars10m: [] }).health, ["NO_10M_CANDLES"]);
  assert.equal(decideV8({}).call, "WAIT", "nothing given");
});

// ---- how long a GO lasts ----
test("a GO lasts 60 minutes, once per setup; a new setup can start a new one", () => {
  const x = live([...BEFORE, ...DOWN, ...Array(9).fill(7403)], N);
  const gos = x.ledger.filter((e) => e.status === "LIVE"), ends = x.ledger.filter((e) => e.status === "ENDED");
  assert.equal(gos.length, 1); assert.equal(ends[0].reason, "LASTED_60_MIN");
  assert.equal(x.r.call, "WAIT"); assert.match(x.r.reasons[0], /already had its 60 minutes/);
  assert.equal(x.r.go.lastEnded.reason, "LASTED_60_MIN");
  const y = live([...BEFORE, ...DOWN, ...Array(7).fill(7403), 7414, 7413, 7404, 7403], N);
  assert.equal(y.ledger.filter((e) => e.status === "LIVE").length, 2, "back over the midline, then a new setup");
});
test("a GO ends when a 10-minute close breaks rule 1, 2 or 3, and says so", () => {
  const x = live([...BEFORE, ...DOWN, 7403, 7411], N);
  assert.equal(x.ledger.at(-1).reason, "10M_CLOSE_BROKE_THE_SETUP");
  assert.equal(x.r.call, "WAIT");
});
test("a GO ends when Submicro turns, the count dies, the line leaves yellow; the same candle never brings it back", () => {
  const closes = [...BEFORE, ...DOWN, 7403, 7402, 7401], cut = T0 + (N + 5) * TEN + 5 * MIN; // five minutes into the next candle
  for (const [bad, reason] of [[{ engine22: e22("UP") }, "SUBMICRO_TURNED"], [{ engine22: { ...e22(), countKilled: true } }, "ENGINE22_COUNT_KILLED"], [{ line: RED }, "LINE_TURNED_RED"]]) {
    const x = live(closes, N, (t) => (t === cut ? bad : {}));
    assert.equal(x.ledger.find((e) => e.status === "ENDED")?.reason, reason);
    const gos = x.ledger.filter((e) => e.status === "LIVE");
    assert.ok(gos.length === 2 && gos[1].startMs > cut, `${reason}: only a later 10-minute close starts a new one`);
  }
});
test("a missing read ends nothing: the GO stays, but no new entry until it is back", () => {
  const cut = T0 + (N + 5) * TEN + 5 * MIN, x = live([...BEFORE, ...DOWN, 7403, 7402], N, (t) => (t === cut ? { engine22: { countKilled: null, reason: "NOT_READ" } } : {}));
  const r = x.all.find((a) => a.t === cut).r;
  assert.equal(r.call, "SHORT"); assert.equal(r.entryOk, false);
  assert.equal(x.r.entryOk, true); assert.equal(x.ledger.filter((e) => e.status === "LIVE").length, 1);
});
test("a restart keeps the GO's start and its 60 minutes; the setup's start is the first candle that fits", () => {
  const closes = [...BEFORE, ...DOWN, 7403, 7402], x = live(closes, N), saved = JSON.parse(JSON.stringify(x.ledger));
  const r = decideV8({ zone: Z, bars10m: x.bars, now: x.bars.at(-1).startMs + TEN + 2 * MIN, engine22: e22(), line: YELLOW, indexes: ALL, ledger: saved });
  assert.equal(r.go.startMs, T0 + (N + 5) * TEN); assert.equal(r.ledgerUpdates.length, 0);
  const ten = completed(x.bars, Date.UTC(2027, 0, 1), 10);
  assert.equal(setupStart("SHORT", ten, emaOf(ten, 10), zoneOf(Z)), T0 + (N + 5) * TEN);
  assert.equal(setupStart("LONG", ten, emaOf(ten, 10), zoneOf(Z)), null);
});

test("small parts: half a 10-minute candle is never used, malformed candles are dropped, thin and odd zones, next zone, config", () => {
  const five = completed([0, 5, 10].map((m) => ({ startMs: T0 + m * MIN, open: 1, high: 2, low: 0, close: 1 })), T0 + 60 * MIN, 5);
  assert.equal(tenFromFive(five).length, 1);
  assert.equal(completed([{ startMs: T0, open: 1, high: 0, low: 2, close: 1 }, { startMs: T0, open: 1, high: 2, low: 0, close: 1 }], T0 + 5 * MIN, 10).length, 0, "not finished yet");
  assert.deepEqual(entryArea("SHORT", zoneOf({ low: 7888.5, high: 7896.75 })), { low: 7888.5, high: 7892.5 }, "midline 7892.625");
  assert.deepEqual(entryArea("LONG", zoneOf({ low: 7888.5, high: 7896.75 })), { low: 7892.75, high: 7896.75 });
  assert.equal(nextZone("SHORT", zoneOf(Z), [Z, { low: 7335.25, high: 7373.25 }]).high, 7373.25);
  assert.deepEqual([V8_CONFIG.emaLen10m, V8_CONFIG.goMaxNoFillMin, V8_CONFIG.trendRunCloses], [10, 60, 10]);
});
