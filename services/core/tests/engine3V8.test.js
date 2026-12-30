// Engine 3 v8.6 — the cage + the 10 EMA confirmation GO (docs/engines/ENGINE3.md §00 4c, owner Dec 21 2026 14:11-14:27).
// Synthetic candles only. `live()` steps like the server: at every 5m close, keeping the GO ledger between calls.
import test from "node:test";
import assert from "node:assert/strict";
import { decideV8 as decideRaw, cage as cageRaw, confirmation, ema10m, entryArea, engine22Status, readActiveMove, nextZone, trendLine, norm10m, norm5m, strongBreak, strategy1Stop, wave5AtTarget } from "../logic/engine3/v8/decide.js";
import { V8_CONFIG } from "../logic/engine3/v8/config.js";

const MIN = 60000, FIVE = 5 * MIN, TEN = 10 * MIN, T0 = Date.UTC(2026, 11, 1, 0, 0);
const E22_OK = { countKilled: false };
const decideV8 = (p, cfg) => decideRaw({ engine22: E22_OK, ...p }, cfg);
const cage = (p, cfg) => cageRaw({ engine22: E22_OK, ...p }, cfg);

/** 10m candles from closes: open = previous close, 0.5-pt wicks; per-bar overrides { i: {...} }. */
function candles(closes, over = {}) {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { startMs: T0 + i * TEN, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c, volume: 100, ...(over[i] ?? {}) };
  });
}
/** 5m candles: each 10m candle split in two; the first half closes on the way (or at first5[i]). */
function fives(bars, first5 = {}) {
  return bars.flatMap((b, i) => {
    const m = first5[i] ?? (b.open + b.close) / 2;
    const mk = (s, o, c) => ({ startMs: s, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c, volume: 50 });
    return [mk(b.startMs, b.open, m), mk(b.startMs + FIVE, m, b.close)];
  });
}
const path = (points, n) => {
  const out = [points[0]];
  for (let k = 1; k < points.length; k++) for (let j = 1; j <= n; j++) out.push(Math.round((points[k - 1] + (points[k] - points[k - 1]) * j / n) * 4) / 4);
  return out;
};
/** One decision a minute after every 5m close from candle `from` on. Input may be a function of the time. */
function live(closes, input, from, { over = {}, first5 = {}, until = null } = {}) {
  const bars = candles(closes, over), b5 = fives(bars, first5);
  let ledger = [], r = null;
  const all = [];
  const end = until ?? bars.at(-1).startMs + TEN;
  for (let t = bars[from].startMs + TEN; t <= end; t += FIVE) {
    const now = t + MIN;
    r = decideV8({ ...(typeof input === "function" ? input(t) : input), bars10m: bars, bars5m: b5, now, ledger });
    ledger = [...ledger, ...r.ledgerUpdates];
    all.push({ t, r });
  }
  const at = (i, plus5 = true) => all.find((x) => x.t === bars[i].startMs + TEN + (plus5 ? FIVE : 0))?.r;
  return { r, ledger, all: all.map((x) => x.r), at, bars, b5 };
}

const Z = { low: 7390, high: 7428, midline: 7409, id: "z" };
const BELOW = { low: 7335.25, high: 7373.25, id: "b" };
const ZONES = [Z, BELOW];
const IN = { zone: Z, zones: ZONES, activeMove: null };

// ---------- the confirmation itself ----------

test("confirmation SHORT: below the 10m EMA, full-body close past the previous low, next 5m closes lower", () => {
  const prev = { closeTimeMs: T0, open: 7400, high: 7402, low: 7397, close: 7398 };
  const b = { startMs: T0, open: 7398, high: 7398.5, low: 7391.5, close: 7392 };
  assert.equal(confirmation(b, prev, 7400, { close: 7390 }).confirmed, true);
  assert.equal(confirmation(b, prev, 7400, { close: 7390 }).side, "SHORT");
  assert.equal(confirmation(b, prev, 7400, { close: 7393 }).confirmed, false, "the 5m went the other way");
  assert.equal(confirmation(b, prev, 7400, { close: 7392 }).confirmed, false, "the 5m did not go further");
  assert.equal(confirmation({ ...b, close: 7397.5 }, prev, 7400, { close: 7390 }).confirmed, false, "not past the previous low");
  assert.equal(confirmation({ ...b, open: 7402, close: 7397.5, low: 7397.25, high: 7402 }, prev, 7400, { close: 7390 }).confirmed, false, "past the previous close is not enough");
  assert.equal(confirmation({ ...b, startMs: T0 + TEN }, prev, 7400, { close: 7390 }).confirmed, false, "a missing candle is never bridged");
  assert.equal(confirmation({ ...b, high: 7406 }, prev, 7400, { close: 7390 }).confirmed, false, "long wick: not a full body");
  const w = confirmation(b, prev, 7400, null);
  assert.deepEqual([w.confirmed, w.waiting5m], [false, true]);
  assert.equal(confirmation(b, prev, 7391, { close: 7390 }).side, "LONG", "above the EMA it can never be a SHORT");
  assert.equal(confirmation(b, prev, 7391, { close: 7390 }).confirmed, false);
});

test("confirmation LONG is the mirror", () => {
  const prev = { closeTimeMs: T0, open: 7392, high: 7394, low: 7390, close: 7393 };
  const b = { startMs: T0, open: 7393, high: 7399.5, low: 7392.5, close: 7399 };
  assert.equal(confirmation(b, prev, 7391, { close: 7401 }).confirmed, true);
  assert.equal(confirmation(b, prev, 7391, { close: 7398 }).confirmed, false);
});

// ---------- the owner's trade ----------

// ~25 h swinging above the zone (1h history, no 1h run of 10), then each test comes down into the zone from above.
const FROM_ABOVE = [];
for (let k = 0; k < 13; k++) FROM_ABOVE.push(...path(k % 2 ? [7452, 7444] : [7444, 7452], 11));
const NA = FROM_ABOVE.length;

test("owner 14:11: out of the bottom, back into the zone, turns down WITHOUT touching the midline -> GO SHORT, only at the 5m close, written LIVE once", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7402, 7392, 7384, 7382, 7390, 7403, 7401, 7400];
  const k = NA + 9; // 7403 -> 7401 must be past the previous low: give the bounce candle a high low
  const over = { [NA + 8]: { open: 7402, high: 7404, low: 7401.75 }, [k]: { open: 7403.25, high: 7403.5, low: 7400.75 } };
  assert.ok(candles(closes, over).slice(NA + 4, k + 1).every((b) => b.high < Z.midline), "fixture: the midline is not touched on the way back in");
  const { at, ledger } = live(closes, IN, NA, { over, first5: { [k + 1]: 7400.25 } });
  assert.equal(at(k, false).call, "WAIT");
  assert.ok(at(k, false).reasons.some((x) => x.startsWith("WAITING_FOR_5M: SHORT")), at(k, false).reasons.join(" | "));
  const r = at(k);
  assert.equal(r.call, "SHORT", r.reasons.join(" | "));
  assert.equal(r.entryOk, true);
  assert.equal(r.go.how, "CONFIRMATION_10M_EMA");
  assert.equal(r.go.confirmedAtMs - r.go.startMs, FIVE);
  assert.equal(r.go.stopShown, 7439);
  assert.equal(r.go.startMs, Date.parse(r.lastCompleted10mCloseUtc), "Engine 6 sees completed 10m evidence at the GO");
  assert.equal(ledger.filter((e) => e.status === "LIVE" && e.key === r.go.key).length, 1);
});

test("the 5m candle goes the other way -> no GO, ever, for that 10m candle", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7402, 7392, 7384, 7382, 7390, 7403, 7401, 7400];
  const k = NA + 9;
  const over = { [NA + 8]: { open: 7402, high: 7404, low: 7401.75 }, [k]: { open: 7403.25, high: 7403.5, low: 7400.75 } };
  const { ledger, bars } = live(closes, IN, NA, { over, first5: { [k + 1]: 7403 } });
  assert.ok(!ledger.some((e) => e.startMs === bars[k].startMs + TEN));
});

test("no 5m candles -> no GO can form (never a guess)", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7402];
  const bars = candles(closes);
  const r = decideV8({ ...IN, bars10m: bars, now: bars.at(-1).startMs + TEN + 6 * MIN });
  assert.equal(r.call, "WAIT");
  assert.ok(r.reasons.some((x) => x.startsWith("WAITING_FOR_5M")));
});

test("a GO not seen live when it formed stays dead (restart with no ledger)", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7402, 7401.5, 7401.5];
  const bars = candles(closes), b5 = fives(bars, { [NA + 3]: 7410 });
  const r = decideV8({ ...IN, bars10m: bars, bars5m: b5, now: bars.at(-1).startMs + TEN + MIN, ledger: [] });
  assert.equal(r.call, "WAIT");
  assert.ok(r.facts.events.some((e) => e.type === "GO_DEAD" && e.reason === "NOT_SEEN_LIVE_WHEN_IT_FORMED"));
});

// ---------- how a GO ends / when it may be entered ----------

const GO_AT = NA + 1; // 7424 close: the first confirmation inside the zone
const TAIL = NA + 3; // index of the first candle a test adds
const HI = { ...Z, midline: 7426, id: "z" }; // lifecycle fixtures: the turn (7424) is already below the midline
const IN_HI = { ...IN, zone: HI };
const goShort = (tail, input = IN, opt = {}) => live([...FROM_ABOVE, 7436, 7424, 7414, ...tail], input, NA, opt);

test("GO SHORT coming down through the zone; a close back over the 10m EMA does not end it but stops new entries", () => {
  const x = goShort([7400, 7398, 7396, 7424, 7424], IN_HI);
  assert.equal(x.at(GO_AT).call, "SHORT", x.at(GO_AT).reasons.join(" | "));
  const back = x.at(TAIL + 3, false); // 7424 close, back over the EMA
  assert.equal(back.call, "SHORT");
  assert.equal(back.entryOk, false);
  assert.ok(/RIGHT_SIDE_OF_10M_EMA/.test(back.reasons.join(" ")), back.reasons.join(" | "));
});

test("GO ends after 60 min with no fill; a fill of this GO inside the hour keeps it", () => {
  const flat = [7412, 7412, 7412, 7412, 7412, 7412, 7412];
  assert.equal(goShort(flat, IN_HI).r.go.lastEnded?.reason, "NO_FILL_60_MIN");
  const start = goShort(flat, IN_HI).at(GO_AT).go.startMs;
  assert.equal(goShort(flat, { ...IN_HI, fill: { goStartMs: start, filled: true, filledAtMs: start + 6 * MIN } }).r.call, "SHORT");
  assert.equal(goShort(flat, { ...IN_HI, fill: { goStartMs: start, filled: true, filledAtMs: start + 65 * MIN } }).r.call, "WAIT");
});

test("GO ends when price reaches the next zone, and when an opposite GO forms", () => {
  assert.ok(goShort([7400, 7386, 7372], IN_HI).r.facts.events.some((e) => e.type === "GO_ENDED" && e.reason === "REACHED_NEXT_ZONE"));
  // the SHORT (7404, below the midline) is filled (so the 60-min clock does not end it); later buyers confirm a LONG above the midline
  const startMs = T0 + (TAIL + 1) * TEN, k = TAIL + 11;
  const x = goShort([7404, ...Array(10).fill(7396), 7412, 7414], { ...IN, fill: { goStartMs: startMs, filled: true, filledAtMs: startMs + 6 * MIN } }, { first5: { [k + 1]: 7413 } });
  assert.equal(x.at(k, false).call, "SHORT");
  const ends = x.r.facts.events.filter((e) => e.type === "GO_ENDED").map((e) => e.reason);
  assert.ok(ends.includes("OPPOSITE_GO_FORMED"), JSON.stringify(x.r.facts.events.slice(-8)));
  assert.equal(x.at(k).call, "LONG");
});

test("a GO against the current owner is not ended by the ownership that was already there; only by a NEW take + hold", () => {
  // sellers take and hold on the way down, price sits at 7393, then buyers turn it: LONG at 7412 while sellers still own the zone
  const n = TAIL + 14, tail = [7402, 7393, ...Array(12).fill(7393), 7412, 7413, 7414];
  const opt = { over: { [n]: { open: 7393, high: 7412.5, low: 7392.75 } }, first5: { [n + 1]: 7412.5 } };
  const x = goShort(tail, IN, opt);
  assert.equal(x.at(n).call, "LONG", x.at(n).reasons.join(" | "));
  assert.equal(x.at(n).facts.zoneRead.owner, "SHORT");
  assert.equal(x.at(n + 1, false).call, "LONG", "still LONG on the next candle");
  const y = goShort([...tail, 7407, 7406], IN, opt);
  assert.ok(y.r.facts.events.some((e) => e.type === "GO_ENDED" && e.side === "LONG" && e.reason === "OTHER_SIDE_TOOK_AND_HELD_MIDLINE"), JSON.stringify(y.r.facts.events.slice(-6)));
});

test("Engine 22 kill ends the GO on either side, blocks new ones, and the dead GO never comes back; the owner is unchanged", () => {
  const killT = T0 + (GO_AT + 3) * TEN;
  const x = goShort([7412, 7411, 7410], (t) => ({ ...IN_HI, engine22: { countKilled: t === killT } }));
  const killed = x.all.find((r) => r.cage.engine22.state === "KILLED");
  assert.equal(killed.go.lastEnded?.reason, "ENGINE22_COUNT_KILLED");
  assert.deepEqual(killed.allowedCalls, ["WAIT"]);
  const deadKey = `z|SHORT|${killed.go.lastEnded.startMs}`;
  for (const r of x.all.slice(x.all.indexOf(killed))) assert.notEqual(r.go.key, deadKey, "the killed GO never comes back");
});

test("no GO and no entry while NEGOTIATING", () => {
  const x = goShort([7404, 7412, 7404, 7412, 7404, 7401]);
  for (const r of x.all) if (r.facts.zoneRead?.negotiating) { assert.equal(r.entryOk, false); assert.ok(!r.ledgerUpdates.some((e) => e.status === "LIVE")); }
  assert.ok(x.all.some((r) => r.facts.zoneRead?.negotiating));
});

// ---------- the zone story (ownership) is kept, but starts no GO ----------

test("ownership: sellers keep the zone with no clock, through a 60-min expiry and an absence of up to 2 h; > 2 h = new story", () => {
  const stay = goShort([7404, 7403, ...Array(20).fill(7402)]);
  assert.equal(stay.r.facts.zoneRead.owner, "SHORT");
  const shortAway = goShort([7404, 7400, 7392, 7384, ...Array(8).fill(7382), 7395, 7397]);
  assert.equal(shortAway.r.facts.zoneRead.owner, "SHORT", "away 90 min");
  const longAway = goShort([7404, 7400, 7392, 7384, ...Array(15).fill(7382), 7395, 7397]);
  assert.equal(longAway.r.facts.zoneRead.owner, null, "away > 2 h");
});

// ---------- the cage ----------

const z38 = { ...Z, width: 38 }, Z38B = z38;
const FLAT = { ok: true, ema: 7400, len: 10, last1hClose: 7400, side: "ON", runCloses: 1, blocks: null };
const cg = (p) => cage({ z: z38, atZone: true, healthy: true, activeMove: null, trend: FLAT, ...p });

test("midline side + 10m EMA side + location (owner Dec 30: shorts only under the midline, longs only above it)", () => {
  assert.deepEqual(cg({ price: 7400, ema: 7405 }).allowed, { LONG: false, SHORT: true }, "a SHORT below the midline");
  assert.deepEqual(cg({ price: 7418, ema: 7410 }).allowed, { LONG: true, SHORT: false }, "a LONG above the midline");
  assert.deepEqual(cg({ price: 7400, ema: 7395 }).allowed, { LONG: false, SHORT: false }, "never a LONG below the midline");
  assert.deepEqual(cg({ price: 7418, ema: 7425 }).allowed, { LONG: false, SHORT: false }, "never a SHORT above the midline");
  for (const ema of [7400, 7418]) assert.deepEqual(cg({ price: 7409, ema }).allowed, { LONG: false, SHORT: false }, "on the midline: neither");
  assert.equal(cg({ price: 7408.75, ema: 7410 }).allowed.SHORT, true, "one tick below");
  assert.equal(cg({ price: 7409.25, ema: 7408 }).allowed.LONG, true, "one tick above");
  assert.equal(cg({ price: 7399, ema: 7405 }).allowed.SHORT, false, "9 pts of room");
  assert.equal(cg({ price: 7419, ema: 7410 }).allowed.LONG, false, "9 pts of room");
  assert.deepEqual(cg({ price: 7388, ema: 7395 }).allowed, { LONG: false, SHORT: false }, "outside the zone");
  assert.deepEqual(cg({ price: 7400, ema: null }).allowed, { LONG: false, SHORT: false }, "no EMA: never a guess");
  // the live entry price is held to the same side
  assert.deepEqual(entryArea("SHORT", z38), { low: 7400, high: 7408.75 });
  assert.deepEqual(entryArea("LONG", z38), { low: 7409.25, high: 7418 });
});

test("live cases: the wrong-side calls of Dec 21-30 can no longer form", () => {
  const z = { low: 7470, high: 7510, midline: 7490, width: 40, id: "c" };
  for (const price of [7473, 7483.25, 7483, 7484.75, 7474.25]) assert.equal(cg({ z, price, ema: price - 3 }).allowed.LONG, false, `LONG ${price}`);
  const y = { low: 7335.25, high: 7373.25, midline: 7354.25, width: 38, id: "d" };
  assert.equal(cg({ z: y, price: 7366.5, ema: 7385 }).allowed.SHORT, false, "Dec 30 12:20");
  assert.equal(cg({ z: Z38B, price: 7402.5, ema: 7425 }).allowed.SHORT, true, "Dec 30 10:40 stays");
});

/** 10m candles whose 1h closes are the given values. */
const hours = (h) => norm10m(candles(h.flatMap((c, i) => path([i ? h[i - 1] : c, c], 6).slice(1))), Date.UTC(2027, 0, 1));
const saw = Array.from({ length: 20 }, (_, i) => (i % 2 ? 7010 : 6990));

test("1h EMA10 rule: on after 10 straight closes, off on the first close across, then a new run of 10 is needed", () => {
  const ups = (from, n) => Array.from({ length: n }, (_, i) => from + 10 * i), downs = (from, n) => Array.from({ length: n }, (_, i) => from - 10 * i);
  const at = (closes) => { const t = trendLine(hours(closes)); return [t.runCloses, t.blocks]; };
  assert.equal(trendLine(hours(saw)).blocks, null, "back and forth: off");
  // the last close of `saw` (7010) is already above the EMA: it is the first of the run
  assert.deepEqual(at([...saw, ...ups(7030, 5)]), [6, null], "6 closes (the old number): not yet");
  assert.deepEqual(at([...saw, ...ups(7030, 8)]), [9, null], "9 closes: not yet");
  assert.deepEqual(at([...saw, ...ups(7030, 9)]), [10, "SHORT"], "the 10th turns it on");
  const up = [...saw, ...ups(7030, 9)];
  assert.deepEqual(at([...up, 7000]), [1, null], "first close below: off");
  assert.deepEqual(at([...up, 7000, ...ups(7120, 9)]), [9, null], "back above: stays off until 10 again");
  assert.deepEqual(at([...up, 7000, ...ups(7120, 10)]), [10, "SHORT"], "a new run of 10");
  assert.deepEqual(at([...saw, 6970, ...downs(6960, 8)]), [9, null], "mirror: 9");
  assert.deepEqual(at([...saw, 6970, ...downs(6960, 9)]), [10, "LONG"], "mirror: 10");
  assert.equal(trendLine(hours([7000, 7001])).ok, false, "not enough history");
});

test("1h EMA10 rule in the cage; the 30m EMA10 lock is gone", () => {
  const c = cg({ price: 7405, ema: 7410, trend: { ...FLAT, side: "ABOVE", runCloses: 8, blocks: "SHORT" } });
  assert.equal(c.allowed.SHORT, false);
  assert.ok(!c.locks.some((l) => /30M/.test(l.name)));
});

test("1h EMA10 rule: only a fast move counts — 10 closes that hug the EMA10 do not turn it on (owner 18:48)", () => {
  const drift = Array.from({ length: 14 }, (_, i) => 7016 + 2 * i), t = trendLine(hours([...saw, ...drift]));
  assert.ok(t.runCloses >= 10 && t.avgGapPts < 20, JSON.stringify(t));
  assert.equal(t.blocks, null, "consolidation");
  const fast = [...drift, 7100, 7120, 7140, 7160, 7180, 7200, 7220, 7240, 7260, 7280];
  assert.equal(trendLine(hours([...saw, ...fast])).blocks, "SHORT", "the same run speeds up: on");
  assert.equal(trendLine(hours([...saw, ...fast, 7282, 7284, 7284, 7284])).blocks, "SHORT", "stays on while it slows down");
  const slowing = trendLine(hours([...saw, ...fast, ...Array.from({ length: 20 }, (_, i) => 7282 + i)]));
  assert.ok(slowing.avgGapPts < 20 && slowing.side === "ABOVE", JSON.stringify(slowing));
  assert.equal(slowing.blocks, "SHORT", "on until a close across, also when the gap has shrunk under 20");
  // the average is over the last 10 closes: not the whole run, not only the last close
  const slowThenFast = trendLine(hours([...saw, ...Array.from({ length: 30 }, (_, i) => 7016 + 2 * i), ...Array.from({ length: 10 }, (_, i) => 7095 + 9 * i)]));
  assert.ok(slowThenFast.avgGapPts >= 20, JSON.stringify(slowThenFast));
  assert.equal(slowThenFast.blocks, "SHORT", "a long slow drift before the fast move does not hide it");
  const oneSpike = trendLine(hours([...saw, ...drift, 7090]));
  assert.ok(oneSpike.last1hClose - oneSpike.ema > 20 && oneSpike.avgGapPts < 20, JSON.stringify(oneSpike));
  assert.equal(oneSpike.blocks, null, "one candle pulling away is not a fast move");
  const over = [...saw, ...fast, 7180];
  assert.equal(trendLine(hours(over)).blocks, null, "one close below: finished");
  // the consolidation after it: many closes back above, hugging the line. It does not kick back in.
  const back = trendLine(hours([...over, ...Array.from({ length: 30 }, (_, i) => 7212 + i)]));
  assert.ok(back.runCloses >= 10 && back.side === "ABOVE", JSON.stringify(back));
  assert.equal(back.blocks, null);
});

test("wave 5 almost done: nothing in its direction; against it after ONE 1h close across the 1h EMA10, and the block does not come back (owner 14:17, 18:42)", () => {
  const T = Date.UTC(2026, 11, 21, 9, 50), H = 3600e3;
  const w5 = (dir = "UP", touchedAt = new Date(T).toISOString()) => ({ countKilled: false, submicro: { wave: "W5", direction: dir, complete: false,
    levels: [{ ratio: 0.618, price: 7381.75, touched: true, touchedAt: new Date(T - 60 * H).toISOString() }, { ratio: 1, price: 7403.5, touched: true, touchedAt },
      { ratio: 1.272, price: 7419, touched: true, touchedAt: touchedAt && new Date(T + 8 * H).toISOString() }, { ratio: 1.618, price: 7438.5, touched: false }] } });
  const at = (ema, trend, e22) => cg({ price: ema > 7405 ? 7405 : 7412, ema: ema > 7405 ? ema : 7408, engine22: e22, trend: { ...FLAT, ...trend } }).allowed;
  assert.equal(at(7400, { side: "ABOVE", lastBelowMs: T + 5 * H }, w5()).LONG, false, "extending wave 5 does not reopen longs, turned or not");
  assert.equal(at(7410, { side: "ABOVE", lastBelowMs: null }, w5()).SHORT, false, "no close below yet: stay out completely");
  assert.equal(at(7410, { side: "ABOVE", lastBelowMs: T - H }, w5()).SHORT, false, "a close below before the target does not count");
  assert.equal(at(7410, { side: "ABOVE", lastBelowMs: T + H }, w5()).SHORT, true, "closed below once, back above now: stays open");
  assert.equal(at(7410, { side: "ABOVE", lastBelowMs: T + H, blocks: "SHORT" }, w5()).SHORT, false, "a fast move up still blocks it");
  assert.equal(at(7400, { side: "BELOW", lastAboveMs: null }, w5("DOWN")).LONG, false, "mirror");
  assert.equal(at(7400, { side: "BELOW", lastAboveMs: T + H }, w5("DOWN")).LONG, true, "mirror");
  assert.equal(at(7410, { side: "ABOVE", lastBelowMs: T + H }, w5("UP", null)).SHORT, false, "no touch time: the latest close decides");
  assert.equal(at(7410, { side: "BELOW", lastBelowMs: T + H }, w5("UP", null)).SHORT, true);
  assert.equal(wave5AtTarget(w5()).atTargetMs, T, "the first 1.0-or-higher touch");
  assert.equal(wave5AtTarget({ submicro: { wave: "W5", direction: "UP", levels: [{ ratio: 0.618, touched: true }] } }).atTarget, false);
  assert.equal(wave5AtTarget({ submicro: { wave: "W3", direction: "UP" } }).atTarget, false);
  const t = trendLine(hours([...saw, 6970]));
  assert.ok(t.lastBelowMs > t.lastAboveMs && t.lastBelowMs === Date.parse(t.last1hCloseTime));
});

test("Case 001 (Dec 16): price below the zone in an up move -> nothing allowed", () => {
  const c = cage({ z: { low: 7082, high: 7130, midline: 7106, width: 48, id: "d" }, price: 7075.5, ema: 7078, atZone: true, healthy: true, trend: { ...FLAT, side: "ABOVE", blocks: "SHORT" } });
  assert.deepEqual(c.allowed, { LONG: false, SHORT: false });
});

test("Case 003: holding just above the zone with a running move -> only the AI exception, never the code", () => {
  const ex = (am) => cg({ price: 7431, ema: 7425, activeMove: am, trend: { ...FLAT, side: "ABOVE" } });
  assert.deepEqual(ex({ value: "UP", phase: "RUNNING" }).aiExceptionCalls, ["LONG_HOLDING_ABOVE_ZONE"]);
  assert.equal(ex({ value: "UP", phase: "RUNNING" }).allowed.LONG, false);
  assert.deepEqual(ex({ value: "UP", phase: "FADING" }).aiExceptionCalls, []);
  assert.deepEqual(ex({ value: "UNKNOWN" }).aiExceptionCalls, []);
});

test("fresh data, at the zone, Engine 22: each missing one stops everything", () => {
  const bars = candles([...FROM_ABOVE, 7436, 7424, 7414]), b5 = fives([...bars, { startMs: bars.at(-1).startMs + TEN, open: 7414, close: 7410 }]);
  const now = bars.at(-1).startMs + TEN + 6 * MIN, p = { ...IN_HI, bars10m: bars, bars5m: b5, now };
  assert.equal(decideV8(p).call, "SHORT", "the fixture gives a GO when everything is fine");
  assert.ok(decideV8({ ...p, now: now + 30 * MIN }).health.includes("STALE_10M_CANDLES"));
  assert.deepEqual(decideV8({ ...p, zone: null }).allowedCalls, ["WAIT"]);
  assert.ok(decideV8({ ...p, bars10m: bars.slice(-2) }).health.includes("VISIT_START_NOT_IN_WINDOW"));
  assert.equal(decideV8({ ...p, atZone: false }).call, "WAIT");
  assert.equal(decideV8({ ...p, engine22: null }).call, "WAIT");
  assert.equal(decideV8({ ...p, engine22: { countKilled: true } }).call, "WAIT");
  assert.equal(decideV8({ ...p, bars10m: bars.slice(-60) }).cage.locks.find((l) => l.name === "TREND_LINE_READY").pass, false);
  assert.equal(engine22Status({ countKilled: false }).ok, true);
});

test("small parts: candle normalising, stop, next zone, strong break, Active Move, config", () => {
  assert.equal(norm10m([{ startMs: T0, open: 1, high: 0, low: 2, close: 1 }, { startMs: T0 + FIVE, open: 1, high: 2, low: 0, close: 1 }], T0 + 60 * MIN).length, 0);
  assert.equal(norm5m([{ startMs: T0 + FIVE, open: 1, high: 2, low: 0, close: 1 }], T0 + 60 * MIN).length, 1);
  assert.equal(norm5m([{ startMs: T0 + FIVE, open: 1, high: 2, low: 0, close: 1 }], T0 + FIVE + MIN).length, 0, "not closed yet");
  assert.equal(strategy1Stop("SHORT", Z), 7439);
  assert.equal(strategy1Stop("LONG", Z), 7379);
  assert.equal(nextZone("SHORT", Z, ZONES).high, 7373.25);
  assert.equal(strongBreak("LONG", { open: 7202, high: 7215, low: 7201, close: 7214 }, { low: 7186, high: 7226, midline: 7206, width: 40 }), true);
  assert.equal(readActiveMove({ value: "UP", phase: "RUNNING" }).state, "RUNNING_UP");
  assert.equal(readActiveMove({ value: "UP", phase: "RUNNING", feedStatus: "STALE" }).state, "UNKNOWN");
  assert.deepEqual([V8_CONFIG.confirmEmaLen, V8_CONFIG.trendEmaLen, V8_CONFIG.trendRunCloses, V8_CONFIG.trendMinAvgGapPts], [10, 10, 10, 20]);
});

// ---------- review findings on f83d851 ----------

test("a missing 10m candle cannot create a GO", () => {
  const closes = [...FROM_ABOVE, 7436, 7425, 7412, 7418, 7416], i = NA + 3;
  const over = { [i]: { open: 7423, high: 7423.5, low: 7417.5 } };
  const bars = candles(closes, over), b5 = fives(bars, { [i + 1]: 7417 });
  const now = bars[i].startMs + TEN + 6 * MIN;
  const gap = decideV8({ ...IN, bars10m: bars.filter((_, k) => k !== i - 1), bars5m: b5, now });
  assert.equal(gap.call, "WAIT", gap.reasons.join(" | "));
  assert.ok(!gap.ledgerUpdates.some((e) => e.status === "LIVE"));
});

test("negotiation: a confirmation during it gives no GO; a strong break ends it and it does not come straight back", () => {
  // sellers own it, one close above the midline, then a weak turn back below: two switches and the candles do confirm
  const n = TAIL + 13, tail = [7404, 7403, ...Array(10).fill(7407), 7410.5, 7405.5];
  const over = { [n - 1]: { open: 7407, high: 7411, low: 7406.75 }, [n]: { open: 7410.5, high: 7410.75, low: 7405.25 } };
  const x = goShort([...tail, 7405], IN, { over, first5: { [n + 1]: 7405 } });
  const r = x.at(n);
  assert.equal(r.facts.zoneRead.lastChecks.checks.every((c) => c.pass), true, "fixture: the candles do confirm " + JSON.stringify(r.facts.zoneRead.lastChecks));
  assert.equal(r.facts.zoneRead.negotiating, true, "fixture: negotiating");
  assert.equal(r.call, "WAIT");
  assert.ok(!r.ledgerUpdates.length);
  const y = goShort([7413, 7406, 7412, 7401, 7400.5]);
  assert.equal(y.at(TAIL + 3).facts.zoneRead.owner, "SHORT", "strong break owns the zone");
  assert.equal(y.at(TAIL + 4, false).facts.zoneRead.negotiating, false, "the negotiation is over");
});

test("the ledger is a fact: LIVE survives a revised candle, ENDED and BLOCKED never form again", () => {
  const bars = candles([...FROM_ABOVE, 7436, 7424, 7414]), last = bars.at(-1), T = last.startMs + TEN;
  const b5 = (c) => fives([...bars, { startMs: T, open: 7414, close: c }]);
  const p = { ...IN_HI, bars10m: bars, now: T + 6 * MIN };
  const key = `z|SHORT|${T}`, led = (status) => [{ key, side: "SHORT", startMs: T, status, reason: "X", atMs: T + 5.5 * MIN }];
  assert.equal(decideV8({ ...p, bars5m: b5(7410) }).call, "SHORT");
  assert.equal(decideV8({ ...p, bars5m: b5(7420), ledger: led("LIVE") }).call, "SHORT", "the 5m was revised after the GO formed");
  for (const s of ["ENDED", "BLOCKED"]) {
    const r = decideV8({ ...p, bars5m: b5(7410), ledger: led(s) });
    assert.equal(r.call, "WAIT", s);
    assert.ok(!r.ledgerUpdates.some((e) => e.status === "LIVE"), s);
  }
});

test("between candles: the 60-min clock and a kill both end the GO; after a short kill the next confirmation can form", () => {
  const bars = candles([...FROM_ABOVE, 7436, 7424, ...Array(6).fill(7424)]), s = bars[NA + 1].startMs + TEN;
  const ledger = [{ key: `z|SHORT|${s}`, side: "SHORT", startMs: s, status: "LIVE", atMs: s + 6 * MIN }];
  const upTo = (t) => bars.filter((b) => b.startMs + TEN <= t);
  const r = decideV8({ ...IN_HI, bars10m: upTo(s + 50 * MIN), bars5m: [], now: s + 60 * MIN, ledger });
  assert.equal(r.go.lastEnded?.reason, "NO_FILL_60_MIN");
  assert.ok(r.ledgerUpdates.some((e) => e.status === "ENDED"));
  const b2 = candles([...FROM_ABOVE, 7436, 7424, 7414]), T = b2.at(-1).startMs + TEN;
  const killed = [{ key: `z|SHORT|${T - TEN}`, side: "SHORT", startMs: T - TEN, status: "LIVE", atMs: T - 4 * MIN }, { key: `z|SHORT|${T - TEN}`, side: "SHORT", startMs: T - TEN, status: "ENDED", reason: "ENGINE22_COUNT_KILLED", atMs: T + MIN }].slice(1);
  const n = decideV8({ ...IN_HI, bars10m: b2, bars5m: fives([...b2, { startMs: T, open: 7414, close: 7410 }]), now: T + 6 * MIN, ledger: killed });
  assert.equal(n.call, "SHORT", n.reasons.join(" | "));
  assert.equal(n.go.startMs, T);
});

test("outside the zone: above the top, below the bottom, or a 5m close that already left it -> no GO", () => {
  assert.deepEqual(cg({ price: 7431, ema: 7440 }).allowed, { LONG: false, SHORT: false }, "above the top");
  const bars = candles([...FROM_ABOVE, 7436, 7424, 7414, 7402]), T = bars.at(-1).startMs + TEN;
  const r = decideV8({ ...IN, bars10m: bars, bars5m: fives([...bars, { startMs: T, open: 7402, close: 7376 }]).map((b) => (b.startMs === T ? { ...b, close: 7388, low: 7388 } : b)), now: T + 6 * MIN });
  assert.equal(r.call, "WAIT");
  assert.ok(r.ledgerUpdates.some((e) => /5M_CLOSE_OUTSIDE_ZONE/.test(e.reason)), JSON.stringify(r.ledgerUpdates));
});

test("absence: 110 minutes away still keeps the owner", () => {
  const x = goShort([7404, 7400, 7392, 7384, ...Array(10).fill(7382), 7395, 7397]);
  assert.equal(x.r.facts.zoneRead.owner, "SHORT");
});

test("every end is saved: a GO that ended never comes back when the zone list or a candle reads differently later", () => {
  // SHORT GO, then price reaches the next zone below, then comes back into the zone
  const x = goShort([7404, 7396, 7388, 7383, 7392, 7393], IN_HI);
  const s = x.all.find((r) => r.call === "SHORT").go;
  const nz = { id: "below", low: 7360, high: 7388 };
  const bars = candles([...FROM_ABOVE, 7436, 7424, 7414, 7404, 7396, 7388, 7383, 7392, 7393]);
  const led = [{ key: s.key, side: "SHORT", startMs: s.startMs, status: "LIVE", atMs: s.confirmedAtMs }];
  const now = s.startMs + 45 * MIN, p = { ...IN_HI, bars10m: bars.filter((b) => b.startMs + TEN <= now), bars5m: [], now };
  const a = decideV8({ ...p, zones: [IN.zone, nz], ledger: led });
  assert.equal(a.call, "WAIT");
  assert.equal(a.go.lastEnded.reason, "REACHED_NEXT_ZONE");
  const end = a.ledgerUpdates.filter((e) => e.key === s.key);
  assert.deepEqual(end.map((e) => [e.status, e.reason]), [["ENDED", "REACHED_NEXT_ZONE"]]);
  assert.equal(decideV8({ ...p, zones: [], ledger: led }).call, "SHORT", "fixture: without the saved end it would come back");
  const again = decideV8({ ...p, zones: [], ledger: end });
  assert.equal(again.call, "WAIT", "the zone list failed for one cycle");
  assert.ok(!again.ledgerUpdates.some((e) => e.key === s.key), "saved once");
});

test("the other side's hold ends the GO for good, even if that candle is revised", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7404, 7404, 7414, 7415], bars = candles(closes);
  const T = bars[NA + 2].startMs + TEN, key = `z|SHORT|${T}`;
  const led = [{ key, side: "SHORT", startMs: T, status: "LIVE", atMs: T + 6 * MIN }];
  const p = { ...IN, bars5m: [], now: bars.at(-1).startMs + TEN + MIN };
  const a = decideV8({ ...p, bars10m: bars, ledger: led });
  assert.equal(a.go.lastEnded?.reason, "OTHER_SIDE_TOOK_AND_HELD_MIDLINE", a.reasons.join(" | "));
  const end = a.ledgerUpdates.filter((e) => e.key === key);
  assert.equal(end[0]?.status, "ENDED");
  const revised = bars.map((b, i) => (i === bars.length - 1 ? { ...b, close: 7404, low: 7403 } : b));
  assert.equal(decideV8({ ...p, bars10m: revised, ledger: led }).call, "SHORT", "fixture: without the saved end it would come back");
  assert.equal(decideV8({ ...p, bars10m: revised, ledger: end }).call, "WAIT");
});

test("an opposite GO that forms saves the end of the open one", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414], bars = candles(closes), T = bars.at(-1).startMs + TEN;
  const key = `z|LONG|${T - TEN}`, led = [{ key, side: "LONG", startMs: T - TEN, status: "LIVE", atMs: T - 4 * MIN }];
  const r = decideV8({ ...IN_HI, bars10m: bars, bars5m: fives([...bars, { startMs: T, open: 7414, close: 7410 }]), now: T + 6 * MIN, ledger: led });
  assert.equal(r.call, "SHORT", r.reasons.join(" | "));
  assert.deepEqual(r.ledgerUpdates.map((e) => [e.side, e.status]), [["LONG", "ENDED"], ["SHORT", "LIVE"]]);
});

test("negotiation ends the same way for the side that already owns the zone: a strong break, or a hold", () => {
  const x = goShort([7404, 7403, 7412.5, 7405, 7412, 7401, 7400]);
  assert.equal(x.at(TAIL + 4).facts.zoneRead.negotiating, true, "fixture");
  assert.equal(x.at(TAIL + 4).facts.zoneRead.owner, "SHORT", "fixture: sellers already own it");
  const r = x.at(TAIL + 5);
  assert.equal(r.facts.zoneRead.negotiating, false);
  assert.equal(r.facts.zoneRead.ownerSinceMs ?? null, x.at(TAIL + 2).facts.zoneRead.ownerSinceMs ?? null, "they own it since the first time");
});

test("the other side taking the midline back and holding it ends the GO, also when that side already owned the zone", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7404, 7401, 7402, 7403, 7411, 7406.5, 7406], bars = candles(closes);
  const T = bars[NA + 5].startMs + TEN, led = [{ key: `z|LONG|${T}`, side: "LONG", startMs: T, status: "LIVE", atMs: T + 6 * MIN }];
  const at = (i) => decideV8({ ...IN, bars10m: bars.slice(0, i + 1), bars5m: [], now: bars[i].startMs + TEN + MIN, ledger: led });
  const before = at(NA + 8), r = at(NA + 9);
  assert.equal(before.call, "LONG", "one close back below does not end it: " + before.reasons.join(" | "));
  assert.equal(before.facts.zoneRead.owner, "SHORT", "fixture: sellers owned it all along");
  assert.equal(r.call, "WAIT");
  assert.equal(r.go.lastEnded.reason, "OTHER_SIDE_TOOK_AND_HELD_MIDLINE");
});

test("negotiation: the owner's weak take back + one hold ends it", () => {
  const x = goShort([7404, 7403, 7411, 7406, 7411, 7406, 7405.5, 7405.5]);
  const mid = x.at(TAIL + 5), r = x.at(TAIL + 6);
  for (let k = 1; k <= 6; k++) assert.equal(x.at(TAIL + k).facts.zoneRead.owner, "SHORT", "fixture: sellers own it the whole time");
  assert.equal(mid.facts.zoneRead.negotiating, true, "fixture");
  assert.equal(r.facts.zoneRead.negotiating, false);
});

test("an Engine 22 kill while price is away from the GO's zone kills it for good (no zone / another zone / stale data)", () => {
  const closes = [...FROM_ABOVE, 7436, 7424, 7414, 7420, 7421], bars = candles(closes), T = bars[NA + 1].startMs + TEN;
  const key = `z|SHORT|${T}`, led = [{ key, side: "SHORT", startMs: T, status: "LIVE", atMs: T + 6 * MIN }];
  const other = { id: "other", low: 7300, high: 7340 };
  const back = (ledger) => decideV8({ ...IN, bars10m: bars, bars5m: [], now: bars.at(-1).startMs + TEN + MIN, ledger });
  assert.equal(back(led).call, "SHORT", "fixture: alive without the kill");
  for (const [name, zone, list] of [["no zone", null, bars], ["another zone", other, bars], ["no candles", Z, []]]) {
    const at = T + 15 * MIN;
    const k = decideV8({ ...IN, zone, bars10m: list, bars5m: [], now: at, ledger: led, engine22: { countKilled: true } });
    assert.deepEqual(k.ledgerUpdates, [{ key, side: "SHORT", startMs: T, status: "ENDED", reason: "ENGINE22_COUNT_KILLED", atMs: at }], name);
    const again = decideV8({ ...IN, zone, bars10m: list, bars5m: [], now: at + MIN, ledger: k.ledgerUpdates, engine22: { countKilled: true } });
    assert.deepEqual(again.ledgerUpdates, [], name + ": saved once");
    assert.equal(back(k.ledgerUpdates).call, "WAIT", name + ": it does not come back");
  }
});

test("an opposite GO that forms in another zone ends the open one for good; a same-side GO there does not", () => {
  const bars = candles([...FROM_ABOVE, 7436, 7424, 7414]), T = bars.at(-1).startMs + TEN;
  const p = { ...IN_HI, bars10m: bars, bars5m: fives([...bars, { startMs: T, open: 7414, close: 7410 }]), now: T + 6 * MIN };
  const open = (side) => [{ key: `other|${side}|${T - 3 * TEN}`, side, startMs: T - 3 * TEN, status: "LIVE", atMs: T - 24 * MIN }];
  const seen = (x) => x.ledgerUpdates.filter((e) => e.status !== "BLOCKED"); // the earlier 7424 turn was not seen live here
  const r = decideV8({ ...p, ledger: open("LONG") });
  assert.equal(r.call, "SHORT", r.reasons.join(" | "));
  assert.deepEqual(seen(r).map((e) => [e.key.split("|")[0], e.side, e.status, e.reason]),
    [["other", "LONG", "ENDED", "OPPOSITE_GO_FORMED"], ["z", "SHORT", "LIVE", "FORMED_WITH_CAGE_OK"]]);
  assert.deepEqual(seen(decideV8({ ...p, ledger: open("SHORT") })).map((e) => [e.side, e.status]), [["SHORT", "LIVE"]]);
});

test("backtest lines carry the wave 5 touch time to the same rule as live", async () => {
  const { engine22FromHindsight } = await import("../logic/engine3/v8/replay.js");
  const line = { read: true, wave: "W5", direction: "UP", countKilled: false, levels: [{ ratio: 1, price: 7403.5, touched: true, touchedAtUtc: "2026-12-21T09:50:00.000Z" }] };
  assert.equal(wave5AtTarget(engine22FromHindsight(line)).atTargetMs, Date.UTC(2026, 11, 21, 9, 50));
});
