// Engine 22 Wave Reader V2: fair value gaps on his page. Candles are made up. Temp folders only, no network, no paid call, no live files.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {globexOpenAtV1} from "../logic/engine22/gate/countGateV1.js";
import {COUNT_FILE} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {forgetProcessMemory} from "../logic/engine22/cards/cardMemory.js";
import {badGapFile, blocks, findGaps, gapFile, gapLines, gapRecord, gapsNow, H4, M30, meets, rememberGaps, withOpens} from "../logic/engine22/waveReaderV2/gaps.js";
import {prepareRead, readOnce} from "../logic/engine22/waveReaderV2/readOnce.js";
import {ordersText} from "../logic/engine22/waveReaderV2/rulebook.js";
import {ORDERS_LIMIT} from "../logic/engine22/waveReaderV2/settings.js";

const M10 = 600000, ms = at => Date.parse(`${at.replace(" ", "T")}:00-07:00`), dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "gap-"));
const ROLLS = [{from: "ESZ6", to: "ESH7", points: 63.75, feedSwitchUtc: "2026-12-15T00:00:00Z", approvedBy: "owner"}, {from: "ESH7", to: "ESM7", points: 60, feedSwitchUtc: "2027-03-15T00:00:00Z", approvedBy: "owner"}];
/** 10-minute candles from [start, minutes, low, high, close, open?] rows; only while the market is open. */
const make = rows => rows.flatMap(([at, minutes, low, high, close = (low + high) / 2, open = (low + high) / 2]) => { const out = []; for (let t = ms(at); t < ms(at) + minutes * 60000; t += M10) if (globexOpenAtV1(t)) out.push({time: t, open: out.length ? (low + high) / 2 : open, high, low, close: (low + high) / 2}); if (out.length) out.at(-1).close = close; return out; });
const all = (bars, size, now = bars.at(-1).time + M10 + 61000) => { const c = withOpens(bars, now); return {...findGaps(c, size, now), candles: c, now}; };
// Tuesday 12/22, 4-hour blocks at 01:00, 05:00 and 09:00 AZ: up gap 110 to 120
const UP = [["2026-12-22 01:00", 240, 100, 110], ["2026-12-22 05:00", 240, 105, 125], ["2026-12-22 09:00", 240, 120, 130]];
const after = (...rows) => all(make([...UP, ...rows]), H4).gaps.find(g => g.side === "UP" && g.bottom === 110);

test("up and down gaps: wicks of candle 1 and 3, only once candle 3 has closed", () => {
  const g = after(); assert.deepEqual([g.side, g.bottom, g.top, g.state], ["UP", 110, 120, "OPEN"]);
  const down = all(make([["2026-12-22 01:00", 240, 120, 130], ["2026-12-22 05:00", 240, 105, 125], ["2026-12-22 09:00", 240, 100, 110]]), H4).gaps;
  assert.deepEqual(down.map(x => [x.side, x.bottom, x.top]), [["DOWN", 110, 120]]);
  assert.equal(all(make(UP).slice(0, -1), H4).gaps.length, 0, "candle 3 is not finished");
  assert.equal(all(make([UP[0], UP[1], ["2026-12-22 09:00", 240, 110, 130]]), H4).gaps.length, 0, "wicks that touch leave no gap");
  assert.equal(all(make([UP[0], UP[1], ["2026-12-22 09:00", 240, 110.75, 130]]), H4).refused[0].why, "TOO_SMALL");
});
test("open, touched, filled, flipped, ended", () => {
  const D = "2026-12-22 13:00";
  assert.equal(after([D, 60, 120, 130]).state, "OPEN", "a wick that stops on the near edge has not touched it");
  const t = after([D, 60, 115, 130]); assert.deepEqual([t.state, t.reached, t.enteredMs], ["TOUCHED", 115, ms(D)]);
  assert.equal(after([D, 60, 110, 130]).state, "FILLED", "a wick exactly on the far edge fills it");
  assert.equal(after([D, 60, 100, 130, 105]).state, "FILLED", "a 10-minute close past it is no flip on the 4-hour chart");
  assert.equal(after([D, 240, 100, 130, 110]).state, "FILLED", "a close exactly on the edge is not past it");
  const f = after([D, 240, 100, 130, 105]); assert.equal(f.state, "FLIPPED"); assert.equal(f.flippedMs, ms("2026-12-22 17:00"));
  assert.equal(after([D, 240, 100, 130, 105], ["2026-12-22 17:00", 240, 100, 130, 125]).state, "ENDED");
});
test("a missing 10-minute candle: no gap is called with that block, and it says why", () => {
  const bars = make(UP), miss = i => all(bars.filter((_, k) => k !== i), H4);
  assert.deepEqual([miss(3).gaps.length, miss(3).refused[0].why], [0, "CANDLES_MISSING"]); assert.equal(miss(30).gaps.length, 0); assert.equal(miss(60).gaps.length, 0);
  const c = withOpens(bars.slice(0, -1), bars.at(-1).time + 10 * M10); assert.equal(blocks(c, H4, bars.at(-1).time + 10 * M10).at(-1).closed, false, "a block without its last candle has no close");
});
test("the closed market makes no gap: a jump of the daily break is taken out, a real gap next to it stays", () => {
  // 13:00 block = 13:00 to 15:00, the break, 16:00 to 17:00. Price opens 20 points higher after the break and does nothing else.
  const jump = make([["2026-12-22 09:00", 240, 100, 110], ["2026-12-22 13:00", 120, 100, 110], ["2026-12-22 16:00", 60, 120, 130], ["2026-12-22 17:00", 240, 120, 130]]);
  assert.deepEqual([all(jump, H4).gaps.length, all(jump, H4).refused[0].why], [0, "ONLY_THE_MARKET_BREAK"]);
  // the same move made while it was trading, and no jump at the break
  const real = make([["2026-12-22 09:00", 240, 100, 110], ["2026-12-22 13:00", 60, 100, 110], ["2026-12-22 14:00", 60, 105, 130, 125], ["2026-12-22 16:00", 60, 120, 130], ["2026-12-22 17:00", 240, 120, 130]]);
  assert.deepEqual(all(real, H4).gaps.map(g => [g.bottom, g.top]), [[110, 120]]);
  // no open price after the break: it cannot be told, so it is not called
  const blind = real.map(b => (b.time === ms("2026-12-22 16:00") ? {...b, open: undefined} : b)); assert.equal(all(blind, H4).refused[0].why, "OPEN_PRICE_MISSING");
  // 30-minute candles on both sides of the break, and 4-hour blocks on both sides of a weekend, are not in a row
  assert.equal(all(jump, M30).gaps.length, 0);
  const weekend = make([["2026-12-18 09:00", 240, 100, 110], ["2026-12-18 13:00", 120, 105, 125], ["2026-12-20 16:00", 60, 130, 140], ["2026-12-20 17:00", 240, 130, 140]]); assert.equal(all(weekend, H4).gaps.length, 0);
});
test("older gaps come out of his file, go on from where they were, and move with the contract", () => {
  const d = dir(), one = all(make([...UP, ["2026-12-22 13:00", 60, 115, 130]]), H4), save = (o, contract) => rememberGaps({dir: d, contract, rolls: ROLLS, found: o, candles: o.candles, nowMs: o.now});
  assert.equal(save(one, "ESH7").gaps[0].state, "TOUCHED");
  const later = all(make([["2027-03-16 01:00", 240, 200, 210]]), H4), kept = save(later, "ESM7").gaps;
  assert.deepEqual(kept.map(g => [g.bottom, g.top, g.reached, g.state]), [[170, 180, 175, "TOUCHED"]], "60 points up with the contract change");
  const hit = all(make([["2027-03-16 01:00", 240, 200, 210], ["2027-03-16 05:00", 240, 160, 210, 165]]), H4); assert.equal(save(hit, "ESM7").gaps[0].state, "FLIPPED");
    const early = all(make([["2026-12-22 01:00", 240, 100, 110]]), H4); assert.equal(save(early, "ESH7").gaps.length, 0, "a gap from later is never shown on an earlier day");
});
test("a broken or full gap file costs nothing: put aside once, a new one started, today's gaps still show, and it says so", () => {
  const o = all(make(UP), H4), args = d => ({dir: d, contract: "ESH7", rolls: ROLLS, found: o, candles: o.candles, nowMs: o.now});
  for (const text of ["{half", "", "null", "[]", '{"contract":"ESU9","gaps":[]}']) {
    const d = dir(); fs.writeFileSync(gapFile(d), text); const r = rememberGaps(args(d)); assert.equal(r.gaps.length, 1); assert.match(r.note, /put aside/);
    assert.equal(fs.readFileSync(badGapFile(d), "utf8"), text); assert.equal(rememberGaps(args(d)).note, null, "the next look is fine again");
  }
  const locked = dir(); fs.mkdirSync(gapFile(locked)); assert.match(rememberGaps(args(locked)).note, /cannot be read/);
  const full = {...fs, writeFileSync() { throw Object.assign(new Error("x"), {code: "ENOSPC"}); }, openSync() { throw Object.assign(new Error("x"), {code: "ENOSPC"}); }};
  assert.match(rememberGaps({...args(dir()), io: full}).note, /not being saved \(ENOSPC\)/);
  assert.equal(gapsNow({...args(dir()), bars10m: make(UP), openAt() { throw new Error("no clock"); }}).status, "UNAVAILABLE");
  assert.match(gapLines({status: "UNAVAILABLE", note: "no clock"})[0], /not available now \(no clock\)/); assert.match(gapLines(null)[0], /not available now/);
  assert.match(gapLines({status: "OK", price: 1, m30: [], h4: [{}]})[0], /not available now/); assert.equal(gapRecord({status: "OK", h4: [{t2: "x"}], m30: []}).status, "UNAVAILABLE");
});
test("an old saved gap: a bad one is left out, a clock that steps back does not lose it, and weak stays weak", () => {
  const o = all(make(UP), H4), d = dir(), old = {side: "UP", bottom: 90, top: 95, t1: ms("2026-10-20 01:00"), t2: ms("2026-10-20 05:00"), t3: ms("2026-10-20 09:00"), fast: false, enteredMs: null, reached: null, filledMs: null, flippedMs: null, endedMs: null, seenMs: o.now + 1000, state: "OPEN"};
  const go = gaps => { fs.writeFileSync(gapFile(d), JSON.stringify({contract: "ESH7", gaps})); return rememberGaps({dir: d, contract: "ESH7", rolls: ROLLS, found: o, candles: o.candles, nowMs: o.now}).gaps; };
  assert.deepEqual(go([old, {...old, t2: 1, flippedMs: "x"}, {...old, t2: 2, bottom: 90.1}, null]).map(g => g.bottom), [90, 110]);
  assert.equal(o.gaps[0].fast, null); assert.equal(go([{...o.gaps[0], fast: false}]).at(-1).fast, false);
});
test("lines up with: boxes and zone middles, at most 5 points away; a broken card gives none", () => {
  const card = {status: "RUNNING", wave: "C", levels: [{ratio: 1, price: 115}, {ratio: 1.272, price: 105}, {ratio: 1.618, price: 104.75}, {ratio: 1.382, price: 118, notAllowed: true}], wrongIf: {price: 124}}, g = {bottom: 110, top: 120};
  assert.deepEqual(meets(g, {pack: {cards: {submicro: card}}, zones: [{middle: 121}, {middle: 140}]}).map(m => [m.price, m.where]), [[115, "in it"], [105, "5.00 below it"], [121, "1.00 above it"]]);
  assert.equal(meets(g, {pack: {cards: {submicro: {...card, status: "BROKEN"}}}}).length, 0);
});
test("the words on his page: the side turns round after a flip, and it never says buy or sell", () => {
  const say = (...rows) => { const b = make([...UP, ...rows]); return gapLines(gapsNow({dir: dir(), bars10m: b, contract: "ESH7", rolls: ROLLS, nowMs: b.at(-1).time + M10 + 61000, pack: null, zones: []})).join("\n"); };
  assert.match(say(), /4-hour UP gap 110\.00 to 120\.00, middle 115\.00, made 12-22 05:00\. OPEN.* 5\.00 points under price: possible support/);
  assert.match(say(["2026-12-22 13:00", 240, 100, 130, 105]), /FLIPPED, a 4-hour candle closed past it.* 5\.00 points over price: possible resistance/);
  assert.match(say(["2026-12-22 13:00", 60, 115, 130, 116]), /TOUCHED, price first went in 12-22 13:00 and got to 115\.00; 110\.00 to 115\.00 is still open\. at price: price is in it now/);
  assert.match(say(["2026-12-22 13:00", 60, 120, 130, 120]), /OPEN, price has not been back in it\. at price: price is right on its edge/);
  assert.match(say(["2026-12-22 13:00", 60, 110, 130]), /no open or flipped 4-hour gap/, "a filled gap is off the page");
  assert.doesNotMatch(say() + ordersText().split("F. FAIR VALUE GAPS")[1].split("SIZES AND BOXES")[0], /\b(buy|sell|long|short)\b/i);
});

// ---- in a whole read ----
const live = now => { const d = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8")); return {...d, counts: d.counts.filter(c => Date.parse(c.publishFromUtc) <= now), ideas: []}; };
const PATH = [[7434.5, "2026-12-21 07:30"], [7383, "2026-12-21 10:10"], [7431.25, "2026-12-21 16:10"], [7366.25, "2026-12-22 06:10"], [7390.25, "2026-12-22 07:10"], [7344.25, "2026-12-22 10:30"], [7386.75, "2026-12-22 11:40"], [7368, "2026-12-22 13:10"], [7398.75, "2026-12-22 16:10"], [7353.75, "2026-12-22 19:30"], [7375, "2026-12-22 20:40"]];
const BARS = PATH.slice(1).flatMap(([to, toAt], i) => { const [from, fromAt] = PATH[i], a = ms(fromAt), b = ms(toAt), lo = Math.min(from, to), hi = Math.max(from, to), out = []; for (let t = a + (i ? M10 : 0); t <= b; t += M10) if (globexOpenAtV1(t)) { const mid = Math.round((from + (to - from) * (t - a) / (b - a)) * 4) / 4, c = {time: t, high: Math.min(hi - 0.25, mid + 1), low: Math.max(lo + 0.25, mid - 1)}; if (t === a || t === b) { const p = t === a ? from : to, top = p === hi; c.high = top ? p : p + 2; c.low = top ? p - 2 : p; } c.open = c.close = (c.high + c.low) / 2; out.push(c); } return out; });
const NOW = ms("2026-12-22 20:40") + 61000, look = o => { forgetProcessMemory?.(); return {dir: dir(), live: live(NOW), bars10m: BARS.filter(b => b.time + M10 <= NOW), barContract: "ESH7", nowMs: NOW, zonesText: "", triggers: ["TEN_MIN_CLOSE"], ...o}; };
const KEEP = {take: null, ideas: [], bigger: [], whyWrong: null, startOver: [], minuteIdeas: [], disagree: "", doubt: "", changeMyMind: "", note: "", micro: {answer: "KEEP", why: "price did nothing"}, submicro: {answer: "KEEP", why: "price did nothing"}};
const ask = a => async () => ({text: JSON.stringify(a), usd: 0.1, model: "stand-in", usage: {}});

test("a whole read: the gaps are on his page and in his record, and the count is the same with and without them", async () => {
  const s = await prepareRead(look()); assert.match(s.page, /== FAIR VALUE GAPS, 4-HOUR FIRST \(a place to look, never proof\) ==\n- /);
  const r = await readOnce({...look(), ask: ask(KEEP)}); assert.equal(r.status, "KEPT", JSON.stringify(r.refusals)); assert.equal(r.gaps.status, "OK");
  const d = dir(); fs.mkdirSync(gapFile(d)); const bad = await readOnce({...look({dir: d}), ask: ask(KEEP)}); // his gap file is a folder: nothing about it works
  assert.equal(bad.status, "KEPT"); assert.match(bad.gaps.note, /cannot be read/); assert.deepEqual(bad.cards, r.cards); assert.deepEqual(bad.listed, r.listed); assert.deepEqual(bad.boxes, r.boxes);
});
test("the edge of a gap cannot be a proof line: only a real high or low can", async () => {
  const s = await prepareRead(look()), swings = new Set(s.standing.map(x => x.price)); let p = 7380.25; while (swings.has(p)) p += 0.25;
  const page = {...KEEP, submicro: {answer: "END_POSSIBLE", why: "a gap is there", end: {price: 7353.75, at: "2026-12-22 19:30"}, prove: {price: p, side: "ABOVE"}}};
  const r = await readOnce({...look(), ask: ask(page)}); assert.equal(r.status, "REFUSED"); assert.equal(r.submitted ?? null, null);
});
test("he is taught it: 4-hour first, a clue only, and the orders stay inside their limit", () => {
  const t = ordersText(); assert.ok(t.length < ORDERS_LIMIT);
  for (const re of [/4-hour gaps count most/, /never proves a count, never breaks one, and never ends a wave by itself/, /never a "prove" or "kill" line/]) assert.match(t, re);
  assert.match(ordersText({examples: false}), /F\. FAIR VALUE GAPS/);
});
