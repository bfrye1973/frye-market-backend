// Engine 29 #931 (owner Dec 16 2026 11:32-11:34 AZ), SHADOW ONLY. Synthetic data only
// (shapes copied from the Dec 16 case; never real bars or real v2 numbers).
//   1. ES Active Move NEGOTIATING (state NONE while ES trades) + box
//   2. 1H equal swings (EQUAL_SWING_PTS)
//   3. (Live 10m impulse check: engine29LiveTenMinuteCard.test.js)
//   4. v2 1h stock read kept between builds (each build is a new process)

import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  resolveEngine29EsActiveMove, ACTIVE_MOVE_PHASES as P, NEGOTIATION_SOURCES as SRC,
  ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, activeMoveMemoryFromCard,
} from "../logic/engine29/v2/buildEsActiveMove.js";
import { detectEngine29Range } from "../logic/engine29/v2/rangeDetector.js";
import { roundNumberForBox, nearestRoundNumber } from "../logic/engine29/v2/roundNumber.js";
import { roundNumberFact } from "../logic/engine29/chartReader/prompt.js";
import { buildEngine29ForEngine4Latest } from "../logic/engine29/forEngine4/buildEngine29ForEngine4.js";
import {
  resolveEngine29OneHour, oneHourBigStructure, equalSwingTolerance, EQUAL_SWING_PTS, EQUAL_SWING_RANGE_FRAC,
} from "../logic/engine29/v2/buildOneHour.js";
import {
  loadStockParticipationV2, resetStockParticipationMemory, read1h, MAX_HISTORY_READS_PER_BUILD,
} from "../logic/engine29/v2/stockParticipation.js";
import { v2File, fakeRepo, historyPath, TEN } from "./fixtures/engine29StocksV2Fixture.js";

const MIN = 60 * 1000;
const B30 = 30 * MIN;
const B5 = 5 * MIN;
const H = 60 * MIN;
const C = "ESH7";
const always = () => true;
const closed = () => false;
const bar = (time, low, high, open = (low + high) / 2, close = (low + high) / 2) => ({ time, open, high, low, close });
const iso = (t) => new Date(t).toISOString();

// ---------- 1. ES Active Move NEGOTIATING ----------

const T0 = Date.parse("2026-12-15T18:00:00Z");
// 30 trend bars, then a box 6,982-7,014 around 7,000 touched on both sides (Dec 16 shape).
function trendThenBox(boxBars = 10) {
  const out = [];
  let p = 6780;
  for (let i = 0; i < 30; i += 1) { out.push(bar(T0 + i * B30, p, p + 20, p + 1, p + 19)); p += 6; }
  const box = [[6982, 6992], [6996, 7014], [6984, 6994], [6998, 7013], [6982, 6990], [6995, 7014], [6985, 6996], [7000, 7014], [6982, 6991], [6997, 7012]];
  for (let i = 0; i < boxBars; i += 1) {
    const [l, h] = box[i % box.length];
    out.push(bar(T0 + (30 + i) * B30, l, h, l + 1, h - 1));
  }
  return out;
}
const fiveMin = (bars) => ({ available: true, contract: C, bars, freshness: { status: "OK" } });
const nowAfter = (bars) => bars.at(-1).time + B30 + 3 * MIN;

test("NEGOTIATING: no active move while ES trades + a RANGING box = NEGOTIATING with the box, since and the 7,000 round number", () => {
  const bars = trendThenBox();
  const now = nowAfter(bars);
  const range = detectEngine29Range({ bars30m: bars, contract: C, now });
  assert.equal(range.state, "RANGING");
  const card = resolveEngine29EsActiveMove({ parent: null, bars30m: bars, contract: C, now, sessionOpen: always, range });
  assert.equal(card.state, "NONE");
  assert.equal(card.phase, P.NEGOTIATING);
  assert.deepEqual(card.phaseFlags, [P.NEGOTIATING]);
  assert.equal(card.headline, null);
  const n = card.negotiation;
  assert.deepEqual([n.source, n.high, n.low, n.since], [SRC.RANGE_DETECTOR, range.high, range.low, range.since]);
  assert.equal(n.roundNumber, 7000);
  assert.equal(n.roundNumberDetail.inBox, true);
  // the move memory is unchanged by the box
  assert.equal(activeMoveMemoryFromCard(card).move, null);
});

test("NEGOTIATING: no range -> finished 5m bars since the last move ended; no ended move -> last 60 min", () => {
  const b30 = trendThenBox(3); // too short to be a range
  const now = nowAfter(b30);
  const endedBar = b30.at(-3).time; // the 30m bar that ended the last move
  const b5 = [];
  for (let t = endedBar - 6 * B5; t + B5 <= now; t += B5) {
    const k = (t - endedBar) / B5;
    b5.push(bar(t, 6995 + (k % 4), 7008 + (k % 3), 7000, 7001 + (k % 2)));
  }
  // a forming 5m bar far outside is never used (finished bars only)
  b5.push(bar(now - 2 * MIN, 6900, 7100));
  const range = detectEngine29Range({ bars30m: b30, contract: C, now, bars5m: fiveMin(b5) });
  assert.notEqual(range.state, "RANGING");
  const mem = {
    schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, move: null,
    lastEnded: { direction: "DOWN", contract: C, startPrice: 7050, bestPrice: 6990, endClose: 7000, endedBarTime: iso(endedBar), endReason: "GIVE_BACK" },
    history: [], historyKnownFrom: iso(T0),
  };
  const card = resolveEngine29EsActiveMove({ parent: null, bars30m: b30, contract: C, bars5m: fiveMin(b5), priorMemory: mem, now, sessionOpen: always, range });
  const since = b5.filter((b) => b.time >= endedBar + B30 && b.time + B5 <= now);
  assert.equal(card.negotiation.source, SRC.SINCE_LAST_MOVE_ENDED);
  assert.equal(card.negotiation.since, iso(endedBar + B30));
  assert.equal(card.negotiation.high, Math.max(...since.map((b) => b.high)));
  assert.equal(card.negotiation.low, Math.min(...since.map((b) => b.low)));
  assert.equal(card.negotiation.bars, since.length);
  assert.equal(card.negotiation.roundNumber, 7000);

  const noEnd = resolveEngine29EsActiveMove({ parent: null, bars30m: b30, contract: C, bars5m: fiveMin(b5), now, sessionOpen: always, range });
  const last = b5.filter((b) => b.time + B5 <= now);
  const hour = last.filter((b) => b.time >= last.at(-1).time + B5 - 60 * MIN);
  assert.equal(noEnd.negotiation.source, SRC.LAST_60_MIN);
  assert.equal(hour.length, 12);
  assert.equal(noEnd.negotiation.bars, 12);
  assert.equal(noEnd.negotiation.since, iso(hour[0].time));
});

test("NEGOTIATING: never while a move is active, never when the market is closed (gray) or with no finished bar", () => {
  const bars = trendThenBox();
  const now = nowAfter(bars);
  const range = detectEngine29Range({ bars30m: bars, contract: C, now });
  const off = resolveEngine29EsActiveMove({ parent: null, bars30m: bars, contract: C, now, sessionOpen: closed, range });
  assert.deepEqual([off.state, off.phase, off.negotiation, off.phaseFlags], ["NONE", null, null, []]);
  const empty = resolveEngine29EsActiveMove({ parent: null, bars30m: [], contract: C, now: T0, sessionOpen: always });
  assert.deepEqual([empty.phase, empty.negotiation], [null, null]);
  const parent = { active: true, direction: "UP", establishedBarTime: bars[20].time, latestTime: bars.at(-1).time, latestClose: bars.at(-1).close, reason: "PARENT_CONTINUED_BY_QUALIFIED_30M_MOVE" };
  const up = resolveEngine29EsActiveMove({ parent, bars30m: bars, contract: C, now, sessionOpen: always, range });
  assert.equal(up.state, "UP");
  assert.notEqual(up.phase, P.NEGOTIATING);
  assert.equal(up.negotiation, null);
});

test("round number: a 100 level inside the box, else within 15 pts of the last close (same rule as the Chart Reader fact)", () => {
  assert.deepEqual(roundNumberForBox({ high: 7015, low: 6981, close: 7004 }), { level: 7000, inBox: true, distFromClose: 4 });
  assert.deepEqual(roundNumberForBox({ high: 7095, low: 7020, close: 7088 }), { level: 7100, inBox: false, distFromClose: -12 });
  assert.equal(roundNumberForBox({ high: 7060, low: 7020, close: 7040 }), null);
  // two levels inside: the one nearest the close
  assert.equal(roundNumberForBox({ high: 7120, low: 6980, close: 7090 }).level, 7100);
  assert.deepEqual(nearestRoundNumber(7012.25), { level: 7000, dist: 12.25 });
  assert.equal(roundNumberFact(7012.25).level, 7000);
  assert.equal(roundNumberFact(7020), null);
});

test("Engine 4 feed: NONE stays NONE (value set unchanged); phase NEGOTIATING + negotiation are additive", () => {
  const bars = trendThenBox();
  const now = nowAfter(bars);
  const range = detectEngine29Range({ bars30m: bars, contract: C, now });
  const am = resolveEngine29EsActiveMove({ parent: null, bars30m: bars, contract: C, now, sessionOpen: always, range });
  const feed = buildEngine29ForEngine4Latest({ output: { timestamp: iso(now), marketCharacter: { vnext: { cards: { activeMove: am } } } }, nowMs: now, sessionOpen: always });
  assert.equal(feed.activeMove.value, "NONE");
  assert.equal(feed.activeMove.phase, "NEGOTIATING");
  assert.deepEqual(feed.activeMove.negotiation, { high: range.high, low: range.low, since: range.since, source: "RANGE_DETECTOR", roundNumber: 7000 });
  // a NONE card from before #931 (no phase) -> phase null, negotiation null
  const old = { ...am, phase: null };
  delete old.negotiation;
  const f2 = buildEngine29ForEngine4Latest({ output: { timestamp: iso(now), marketCharacter: { vnext: { cards: { activeMove: old } } } }, nowMs: now, sessionOpen: always });
  assert.deepEqual([f2.activeMove.value, f2.activeMove.phase, f2.activeMove.negotiation], ["NONE", null, null]);
});

test("evidence only: no buy / sell / long / short / GO words in the negotiation output", () => {
  const bars = trendThenBox();
  const now = nowAfter(bars);
  const am = resolveEngine29EsActiveMove({ parent: null, bars30m: bars, contract: C, now, sessionOpen: always });
  const text = JSON.stringify({ phase: am.phase, negotiation: am.negotiation });
  for (const w of [/\bBUY\b/i, /\bSELL\b/i, /\bLONG\b/i, /\bSHORT\b/i, /\bGO\b/, /vote/i]) assert.ok(!w.test(text), String(w));
});

// ---------- 2. 1H equal swings ----------

// Big zigzag (bars 4 pts tall; big swing = 2 x 4 = 8 pts). Swing highs 7,017.75 then
// 7,018.75 (the Dec 16 case: 1 pt apart), higher low 6,988.75 -> 6,993.75.
const BASE = 6985.75;
const ZZ = [0, 10, 30, 15, 5, 20, 31, 20, 10, 20];
const ZZ_BARS = ZZ.map((c, i) => ({ time: T0 + i * H, open: BASE + c - 0.5, high: BASE + c + 2, low: BASE + c - 2, close: BASE + c + 0.5 }));

test("1H: 7,017.75 -> 7,018.75 is EQUAL highs (not a higher high), so not BUYERS IN CONTROL", () => {
  assert.equal(EQUAL_SWING_PTS, 2.0);
  assert.equal(EQUAL_SWING_RANGE_FRAC, 0.1);
  const s = oneHourBigStructure(ZZ_BARS);
  assert.deepEqual([s.priorSwingHigh.price, s.lastSwingHigh.price], [7017.75, 7018.75]);
  assert.deepEqual([s.priorSwingLow.price, s.lastSwingLow.price], [6988.75, 6993.75]);
  assert.deepEqual([s.highs, s.lows], ["EQUAL_HIGH", "HIGHER_LOW"]);
  assert.deepEqual([s.structure, s.structureReason], ["MIXED", "EQUAL_SWING"]);
  assert.equal(s.bigSwings.equalSwingPts, 2);
  const card = resolveEngine29OneHour({ bars1h: { bars: ZZ_BARS, contract: C }, now: ZZ_BARS.at(-1).time + H + MIN });
  assert.equal(card.control, "MIXED");
  assert.match(card.summary, /^Mixed: equal highs 7,017\.75 → 7,018\.75, higher lows 6,988\.75 → 6,993\.75; equal swing/);
});

test("1H: a difference bigger than the tolerance is still higher / lower; tolerance = max(2.0, 0.1 x typical 1h range)", () => {
  assert.equal(equalSwingTolerance(4), 2);
  assert.equal(equalSwingTolerance(35), 3.5);
  assert.equal(equalSwingTolerance(null), 2);
  const hh = ZZ_BARS.map((b, i) => (i === 6 ? { ...b, high: b.high + 2.5 } : b)); // 7,021.25: 3.5 over 7,017.75
  const s = oneHourBigStructure(hh);
  assert.equal(s.highs, "HIGHER_HIGH");
  // a 2.0-pt difference is within the tolerance (equal)
  const two = ZZ_BARS.map((b, i) => (i === 6 ? { ...b, high: b.high + 1 } : b));
  assert.equal(oneHourBigStructure(two).highs, "EQUAL_HIGH");
});

// ---------- 4. v2 1h stock read between builds ----------

const AZ = (day, hm) => Date.parse(`2026-12-${day}T${hm}:00-07:00`);
const hourFile = (startHm, hourStart, hourEnd) => v2File({ startMs: AZ("16", startHm), hour: { startMs: AZ("16", hourStart), endMs: AZ("16", hourEnd), up: 30, vol: 30 } });

function v2Repo(latestStart) {
  // Engine 25 v2: hours end at :30 AZ and are carried by the :20 candle only.
  const files = { "data/engine25_cards_v2.json": v2File({ startMs: latestStart }) };
  for (let s = AZ("16", "09:30"); s < latestStart; s += TEN) files[historyPath(s)] = v2File({ startMs: s });
  files[historyPath(AZ("16", "10:20"))] = hourFile("10:20", "09:30", "10:30");
  return fakeRepo(files);
}

test("v2 1h (Dec 16 root cause): latest = the :00 candle in a fresh process used to miss the :20 hour candle; now the hour candle is read first", async () => {
  resetStockParticipationMemory();
  const latest = AZ("16", "11:00"); // 11:00-11:10 AZ candle; the last hour 09:30-10:30 sits in the 10:20 candle
  const { readFn, calls } = v2Repo(latest);
  const now = latest + TEN + 3 * MIN;
  const snap = await loadStockParticipationV2({ now, readFn, clock: () => now });
  assert.ok(snap.calls.history <= MAX_HISTORY_READS_PER_BUILD);
  assert.ok(calls.includes(historyPath(AZ("16", "10:20"))), "the hour candle is read");
  const r = read1h({ readings: snap.readings, now });
  assert.deepEqual([r.status, r.candleEndUtc], ["AVAILABLE", "2026-12-16T17:30:00Z"]);
  resetStockParticipationMemory();
});

test("v2 1h: readings kept in a state file between builds (each build is a new process): no re-reads, 1h still there", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29stocks-"));
  const stateFile = path.join(dir, "cache.json");
  try {
    resetStockParticipationMemory();
    const latest = AZ("16", "10:40");
    const repo = v2Repo(latest);
    const now = latest + TEN + 3 * MIN;
    const a = await loadStockParticipationV2({ now, readFn: repo.readFn, clock: () => now, stateFile });
    assert.ok(fs.existsSync(stateFile));
    assert.equal(read1h({ readings: a.readings, now }).status, "AVAILABLE");
    // next build = a new process: memory empty, the file brings it back
    resetStockParticipationMemory();
    const later = AZ("16", "10:50");
    const repo2 = v2Repo(later);
    const now2 = later + TEN + 3 * MIN;
    const b = await loadStockParticipationV2({ now: now2, readFn: repo2.readFn, clock: () => now2, stateFile });
    assert.deepEqual(repo2.calls, ["data/engine25_cards_v2.json"], "only the latest file is read");
    assert.equal(b.calls.history, 0);
    assert.deepEqual([read1h({ readings: b.readings, now: now2 }).status], ["AVAILABLE"]);
    // a bad state file = no memory, never a crash
    resetStockParticipationMemory();
    fs.writeFileSync(stateFile, "{not json");
    const c = await loadStockParticipationV2({ now: now2, readFn: repo2.readFn, clock: () => now2, stateFile });
    assert.equal(c.loaded, true);
    // nothing read (no token etc.) = no file written
    resetStockParticipationMemory();
    const emptyFile = path.join(dir, "empty.json");
    await loadStockParticipationV2({ now: now2, readFn: async () => ({ error: "V2_TOKEN_MISSING" }), clock: () => now2, stateFile: emptyFile });
    assert.equal(fs.existsSync(emptyFile), false);
  } finally {
    resetStockParticipationMemory();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
