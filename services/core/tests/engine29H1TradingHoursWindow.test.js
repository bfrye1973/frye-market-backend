// Engine 29 Levels & Traps — 1h swing window in TRADING hours, not clock
// hours (issue #848). SHADOW ONLY. Synthetic data only.
//
// Live finding (Dec 13 4:21 PM AZ, Sunday open): sources.h1Swings was
// H1_NO_FINISHED_BARS because "the last 24 hours" was measured on the wall
// clock, and the last 24 clock hours before a Sunday 18:00 ET open hold no
// bars. The window is now the last 24 finished 1h bars of the contract.
import assert from "node:assert/strict";
import test from "node:test";

import {
  resolveEngine29LevelsTraps,
  levelsTrapsMemoryFromCard,
  h1SwingWindowAt,
  h1SwingLevelsAt,
  h1BarsFor,
  H1_SWING_LOOKBACK_BARS,
} from "../logic/engine29/v2/buildLevelsTraps.js";
import { resolveEngine29Squeeze } from "../logic/engine29/v2/buildSqueeze.js";
import { globexSessionStartMs } from "../logic/engine29/v2/recentLevels.js";

const MIN = 60 * 1000;
const H = 60 * MIN;
// December: ET = UTC-5.
const ET = (date, hm) => Date.parse(`2026-12-${date}T${hm}:00-05:00`);

// Globex 1h bar open times (ET) from `startMs` for `count` bars, skipping the
// daily 17:00-18:00 ET break and the weekend (Fri 17:00 -> Sun 18:00 ET).
function globexHours(startMs, count) {
  const out = [];
  for (let t = startMs; out.length < count; t += H) {
    const d = new Date(t - 5 * H); // ET wall time read through UTC getters
    const dow = d.getUTCDay(), hr = d.getUTCHours();
    if (hr === 17) continue; // daily break
    if (dow === 6) continue; // Saturday
    if (dow === 5 && hr >= 17) continue; // Friday after the close
    if (dow === 0 && hr < 18) continue; // Sunday before the open
    out.push(t);
  }
  return out;
}
// Flat 1h bars (equal highs / lows -> no swings) with optional specials by index.
const h1Bars = (times, special = {}) => times.map((time, i) => ({ time, open: 7000, high: 7010, low: 6990, close: 7000, ...(special[i] || {}) }));

// ---------- weekend gap ----------

// Mon Dec 7 18:00 ET (Sunday session Dec 6) ... Fri Dec 11 16:00 ET: a full week of bars.
const WEEK = globexHours(ET("06", "18:00"), 115);
const FRI_LAST = WEEK.findIndex((t) => t === ET("11", "16:00"));

test("fixture sanity: the week ends with the Fri 16:00 ET bar, no weekend bars", () => {
  assert.ok(FRI_LAST > 30);
  const week = WEEK.slice(0, FRI_LAST + 1);
  assert.equal(week.at(-1), ET("11", "16:00"));
  assert.ok(!week.some((t) => t > ET("11", "16:00")));
});

test("weekend gap: at the Sunday open the window is Friday's last 24 trading hours, not empty", () => {
  const times = WEEK.slice(0, FRI_LAST + 1);
  const k = times.length - 4; // Fri 13:00 ET bar: a swing high, confirmed by Fri 14:00 / 15:00 (16:00 bar too)
  const bars = h1Bars(times, { [k]: { high: 7050 }, [k - 6]: { low: 6950 } });
  const now = ET("13", "18:21"); // Sunday 18:21 ET = the live finding (4:21 PM AZ)
  const w = h1SwingWindowAt(bars, now);
  assert.equal(w.barsInWindow, 24);
  assert.equal(w.h1WindowShort, false);
  assert.equal(w.windowTo, new Date(ET("11", "17:00")).toISOString(), "window ends at Friday's close");
  assert.deepEqual(w.swings.map((s) => [s.price, s.kind]), [[6950, "LOW"], [7050, "HIGH"]]);
  // the clock-hours window would have dropped both (they are > 48 clock hours old)
  assert.ok(now - times[k] > 48 * H);
});

test("weekend gap: Levels & Traps card at the Sunday open has 1h swings and traps at a Friday 1h swing high", () => {
  const times = WEEK.slice(0, FRI_LAST + 1);
  const k = times.length - 4;
  const h1 = { bars: h1Bars(times, { [k]: { high: 7050 } }), contract: "ESH7" };
  // Friday's last 5m bars, then the Sunday open: bar S1 pokes 7050 and closes back below.
  const fri = Array.from({ length: 6 }, (_, i) => ({ time: ET("11", "16:30") + i * 5 * MIN, open: 7040, high: 7045, low: 7035, close: 7040 }));
  const sun = [
    { time: ET("13", "18:00"), open: 7040, high: 7046, low: 7000, close: 7040 }, // first bar stays under 7050
    { time: ET("13", "18:05"), open: 7040, high: 7050, low: 7035, close: 7044 }, // #868 follow-up: overnight high so far = 7050 too
    { time: ET("13", "18:10"), open: 7044, high: 7052.25, low: 7040, close: 7045 }, // breaks 7050 by 2.25 (#868 min break), closes back below
    { time: ET("13", "18:15"), open: 7045, high: 7047, low: 7041, close: 7043 },
  ];
  const bars = [...fri, ...sun];
  let memory = null;
  let card = null;
  const fired = [];
  for (const b of sun) {
    const now = b.time + 6 * MIN;
    card = resolveEngine29LevelsTraps({ bars5m: { available: true, contract: "ESH7", bars, freshness: { status: "OK" } }, bars1h: h1, priorMemory: memory, now });
    memory = levelsTrapsMemoryFromCard(card, memory);
    fired.push(...card.newEvents);
  }
  assert.equal(card.sources.h1Swings.available, true, "was H1_NO_FINISHED_BARS with the clock window");
  assert.equal(card.sources.h1Swings.lookbackBasis, "TRADING_HOURS_FINISHED_1H_BARS");
  assert.equal(card.sources.h1Swings.barsInWindow, 24);
  assert.equal(card.sources.h1Swings.h1WindowShort, false);
  assert.ok(card.sources.h1Swings.swings.some((s) => s.price === 7050 && s.kind === "HIGH"));
  const trap = fired.find((e) => e.level === 7050 && e.type !== "REJECTED");
  assert.equal(trap.type, "BUYERS_TRAPPED");
  assert.ok(trap.levelSources.includes("h1_swing"));
  assert.equal(trap.barTime, new Date(ET("13", "18:10")).toISOString());
  assert.equal(trap.state, "POSSIBLE"); // #868: the 18:15 bar finishes its 10m bar
  assert.equal(fired.find((e) => e.level === 7050 && e.state === "CONFIRMED").barTime, new Date(ET("13", "18:15")).toISOString());
});

test("weekend gap: the squeeze card's h1 source uses the same trading-hours window", () => {
  const times = WEEK.slice(0, FRI_LAST + 1);
  const h1 = { bars: h1Bars(times), contract: "ESH7" };
  const bars = [{ time: ET("13", "18:00"), open: 7000, high: 7002, low: 6998, close: 7000 }];
  const card = resolveEngine29Squeeze({ bars5m: { available: true, contract: "ESH7", bars, freshness: { status: "OK" } }, bars1h: h1, now: ET("13", "18:06") });
  assert.equal(card.sources.h1Swings.available, true);
  assert.equal(card.sources.h1Swings.barsInWindow, 24);
  assert.equal(card.sources.h1Swings.h1WindowShort, false);
  assert.equal(card.sources.h1Swings.swings, undefined, "swing prices live on the Levels & Traps card");
});

// ---------- daily break ----------

test("daily break: the window counts 24 bars across the 17:00-18:00 ET break (25 clock hours)", () => {
  // Tue Dec 8 14:00 ET ... Wed Dec 9 20:00 ET, break 17:00-18:00 skipped.
  const times = globexHours(ET("08", "14:00"), 30);
  const evalAt = ET("09", "20:00"); // after the Wed 19:00 bar finished
  const finished = times.filter((t) => t + H <= evalAt);
  const oldest = finished.length - 24; // oldest bar in the window
  assert.equal(finished[oldest], ET("08", "19:00"), "24 trading hours back = Tue 19:00 ET (25 clock hours)");
  const bars = h1Bars(times, { [oldest]: { high: 7040 }, [oldest - 1]: { low: 6950 } });
  const w = h1SwingWindowAt(bars, evalAt);
  assert.equal(w.barsInWindow, 24);
  assert.deepEqual(w.swings.map((s) => s.price), [7040], "in window although 25 clock hours old; the bar before it is out");
  // neither bar spans the break
  assert.ok(!times.some((t) => new Date(t - 5 * H).getUTCHours() === 17));
});

test("daily break: right after the 18:00 ET reopen the window is unchanged from the 17:00 close", () => {
  const times = globexHours(ET("08", "10:00"), 40);
  const bars = h1Bars(times, { 20: { high: 7040 } });
  const atClose = h1SwingWindowAt(bars, ET("09", "17:00"));
  const inBreak = h1SwingWindowAt(bars, ET("09", "17:30"));
  const afterOpen = h1SwingWindowAt(bars, ET("09", "18:30"));
  assert.deepEqual(inBreak, atClose);
  assert.deepEqual(afterOpen, atClose, "no new 1h bar has finished since the close");
});

// ---------- roll ----------

test("roll: new contract with fewer than 24 finished 1h bars -> uses what exists, h1WindowShort says so", () => {
  const times = globexHours(ET("13", "18:00"), 8); // ESH7 bars only since the Sunday open
  const bars = h1Bars(times, { 3: { high: 7120 } });
  const now = times.at(-1) + H + MIN;
  const w = h1SwingWindowAt(bars, now);
  assert.equal(w.barsInWindow, 8);
  assert.equal(w.h1WindowShort, true);
  assert.deepEqual(w.swings.map((s) => s.price), [7120]);
  const fiveM = [{ time: now - 6 * MIN, open: 7100, high: 7102, low: 7098, close: 7100 }];
  const card = resolveEngine29LevelsTraps({ bars5m: { available: true, contract: "ESH7", bars: fiveM, freshness: { status: "OK" } }, bars1h: { bars, contract: "ESH7" }, now });
  assert.equal(card.sources.h1Swings.available, true);
  assert.equal(card.sources.h1Swings.h1WindowShort, true);
  assert.equal(card.sources.h1Swings.barsInWindow, 8);
});

test("roll: 1h bars of the old contract are never used for the new contract", () => {
  const bars = h1Bars(WEEK.slice(0, FRI_LAST + 1));
  const r = h1BarsFor({ bars, contract: "ESZ6" }, "ESH7", globexSessionStartMs(ET("13", "18:21")), ET("13", "18:21"));
  assert.deepEqual(r.bars, []);
  assert.equal(r.reason, "H1_CONTRACT_DIFFERS_FROM_5M");
});

// ---------- point in time, trimming ----------

test("point in time: a 1h bar not finished at the bar time is never in the window", () => {
  const times = globexHours(ET("09", "02:00"), 30);
  const bars = h1Bars(times, { 27: { high: 7090 } });
  const at = times[29] + 30 * MIN; // bar 29 still forming
  const w = h1SwingWindowAt(bars, at);
  assert.equal(w.windowTo, new Date(times[28] + H).toISOString());
  assert.deepEqual(w.swings, [], "bar 27 needs bar 29 finished to be confirmed");
  assert.deepEqual(h1SwingLevelsAt(bars, times[29] + H).map((s) => s.price), [7090]);
});

test("h1BarsFor keeps 24 + swing-strength bars before the session (counted) and gives the same windows as all bars", () => {
  const times = globexHours(ET("01", "18:00"), 200);
  const special = {};
  for (let i = 5; i < 200; i += 7) special[i] = { high: 7020 + (i % 13), low: 6980 - (i % 11) };
  const bars = h1Bars(times, special);
  const now = ET("13", "18:21");
  const sessionStart = globexSessionStartMs(now);
  const r = h1BarsFor({ bars, contract: "ESH7" }, "ESH7", sessionStart, now);
  const before = r.bars.filter((b) => b.time + H <= sessionStart).length;
  assert.equal(before, H1_SWING_LOOKBACK_BARS + 2);
  for (const t of [sessionStart, sessionStart + 30 * MIN, now]) {
    assert.deepEqual(h1SwingWindowAt(r.bars, t), h1SwingWindowAt(bars, t));
  }
});
