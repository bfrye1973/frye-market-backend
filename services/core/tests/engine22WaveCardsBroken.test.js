// Engine 22 card builder: BROKEN STAYS BROKEN (Brian, 12/23 12:12). The cases of the independent review of 12/23, going down and turned over for up,
// through the real way in (submitCount) and the real cards. Every look is a new process: the memory is read from disk each time. `gone` = the
// price feed no longer holds the old candles. Made-up candles, temp folder, no network, no live files. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {analyse} from "../logic/engine22/cards/analyseCount.js";
import {breakOnFile, rememberBreak} from "../logic/engine22/cards/breakRecord.js";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";
import {forgetProcessMemory, mergeMemory, openMemory, replayMemory} from "../logic/engine22/cards/cardMemory.js";
import {countProblem} from "../logic/engine22/cards/countFile.js";
import {readCounts, saveCounts, undoLastCount} from "../logic/engine22/cards/countStore.js";
import {runWaveCardsShadow} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {startCounts} from "../logic/engine22/cards/startCounts.js";
import {submitCount} from "../logic/engine22/cards/submitCount.js";
import {emptyWave, waveInContract} from "../logic/engine22/cards/waveProgress.js";

const T0 = Date.parse("2027-01-12T15:00:00Z"), CANDLE = 600000, BOTH = [x => x, x => 15000 - x], START = 7434.5, A = 7344.25;
const at = n => new Date(T0 + n * CANDLE - 7 * 3600000).toISOString().slice(0, 16).replace("T", " "), utc = n => new Date(T0 + n * CANDLE + 60000).toISOString(), P = (price, n) => ({price, contract: "BBB1", at: at(n)});
const CALM = Array(30).fill(7400), FIRST = {c: 7430, w: START}, DOWN = [FIRST, 7410, 7380, 7350, {c: 7346, w: A}], M2 = [P(START, 0), P(A, 4)];
const FLIP = {UP: "DOWN", DOWN: "UP", ABOVE: "BELOW", BELOW: "ABOVE"};
/** Turns every price and direction in a count, an idea or a submission over. */
const turned = (v, turn, key = "") => (Array.isArray(v) ? v.map(x => turned(x, turn, key)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, turned(x, turn, k)]))
  : key === "price" ? turn(v) : ["direction", "side"].includes(key) && turn(1) < turn(0) ? FLIP[v] : v);
const bars = (closes, turn) => closes.map((x, n) => { const c = turn(x.c ?? x), w = turn(x.w ?? x.c ?? x); return {time: (T0 + n * CANDLE) / 1000, open: c, high: Math.max(c, w), low: Math.min(c, w), close: c}; });
const minute = (o = {}) => ({id: "minute", degree: "minute", madeBy: "owner", words: "test", publishFromUtc: utc(0), pattern: "1-5", direction: "UP", parent: null, points: [P(7000, -30), P(START, 0)], ...o});
const micro = (o = {}) => ({id: "micro", degree: "micro", madeBy: "owner", words: "test", publishFromUtc: utc(4), pattern: "A-B-C", direction: "DOWN", parent: {degree: "minute", wave: "2"}, points: M2, ...o});
const document = (counts, turn) => ({schema: "engine22.waveCounts.v1", rolls: [{from: "AAA1", to: "BBB1", points: 50, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, ideas: [], counts: turned(counts, turn)});
const both = fn => BOTH.forEach(turn => fn(turn));
const sent = ({id: _i, degree: _d, madeBy: _m, words: _w, publishFromUtc: _p, reason: _r, ...count}) => count;

/** A server that runs: the counts were started after `from` candles. */
function server(t, turn, counts, closes, from) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22broken-")), storePath = path.join(dir, "counts.json"), memoryPath = path.join(dir, "memory.json"), seedPath = path.join(dir, "seed.json"), all = bars(closes, turn);
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(seedPath, JSON.stringify(document(counts, turn)));
  const look = (n, gone = 0) => { forgetProcessMemory(); return {bars10m: all.slice(gone, n), barContract: "BBB1", nowMs: T0 + n * CANDLE + 90000, storePath, memoryPath, zoneFile: path.join(dir, "none")}; };
  assert.equal(startCounts({...look(from), seedPath, words: "start"}).reasons, undefined);
  const pack = (n, gone) => { const l = look(n, gone); return runWaveCardsShadow({env: {ENGINE22_CARD_BUILDER_SHADOW: "on"}, evaluationTimeMs: l.nowMs, ...l}); };
  /** Every candle in turn, as it happens live. Returns the last look. */
  const live = (a, b) => { let p; for (let n = a; n <= b; n++) p = pack(n); return p; };
  const send = (n, counts_, o = {}, gone = 0) => { const now = pack(n, gone); return submitCount({...look(n, gone), submission: {author: "owner", words: "test", status: "CURRENT", counts: turned(counts_, turn), replaces: Object.fromEntries(Object.keys(counts_).map(d => [d, now.cards[d].countId])), ...o}}); };
  return {pack, live, send, look, storePath, memoryPath, doc: () => readCounts({storePath}).document};
}
const broken = (pack, d, close, turn) => { const c = pack.cards[d]; assert.deepEqual([c.status, c.broken?.close, c.settled], ["BROKEN", turn(close), false], c.text);
  if (["minute", "micro", "submicro"].includes(d)) assert.equal(pack.todayShapes.ownerNov29LowerDegree[d].ownerCountStatus, "INVALIDATED_CONFIRMED", "no usable count for today's readers"); };

test("a Minute break stays when Micro is counted again: B still running, another A, taken off, the flat finished; with the candles and without", t => both(turn => {
  // The flat inside was over (B 7442, C 7350), and then price closed at 7436: a real break.
  const closes = [...DOWN, 7380, 7410, 7433, 7442, 7420, 7380, 7360, {c: 7352, w: 7350}, 7380, 7420, 7436, 7425, ...CALM];
  const flat = micro({points: [...M2, P(7442, 8), P(7350, 12)], correction: "RUNNING_FLAT", publishFromUtc: utc(13)});
  for (const [name, again] of Object.entries({"B still running": micro({correction: "FLAT"}), "no type": micro(), "taken off": {blank: true}, "an a-b-c is W": micro({pattern: "W-X-Y", points: [P(START, 0), P(7350, 12)]})})) {
    const s = server(t, turn, [minute(), flat], closes, 14);
    assert.equal(s.live(15, 15).cards.minute.status, "RUNNING");
    broken(s.live(16, 16), "minute", 7436, turn);
    const r = s.send(17, {micro: sent(again)});
    assert.equal(r.reasons, undefined, name);
    for (const [n, gone] of [[18, 0], [47, 0], [47, 20]]) broken(s.pack(n, gone), "minute", 7436, turn);
  }
  // A redrawn lower moves the 1.618 line from 7480.50 to 7490.25: the close 7484 broke it when it closed.
  const second = server(t, turn, [minute(), micro({points: [P(START, 0), P(7360, 3)], publishFromUtc: utc(3)})], [FIRST, 7410, 7380, {c: 7362, w: 7360}, 7375, {c: 7365, w: A}, 7400, 7440, 7484, 7470, ...CALM], 5);
  broken(second.live(6, 9), "minute", 7484, turn);
  assert.equal(second.send(10, {micro: sent(micro({points: [P(START, 0), P(A, 5)]}))}).reasons, undefined);
  for (const gone of [0, 20]) broken(second.pack(40, gone), "minute", 7484, turn);
}));
test("a break before Micro was counted stays, also when Micro then shows a flat, finishes it, and price closes past the start again; candles gone", t => both(turn => {
  const closes = [...DOWN, 7442, 7380, {c: 7352, w: 7350}, 7390, 7436, ...CALM], flat = {points: [...M2, P(7442, 5), P(7350, 7)], correction: "RUNNING_FLAT"};
  const s = server(t, turn, [minute()], closes, 3);
  broken(s.live(4, 6), "minute", 7442, turn);
  for (const [n, count] of [[7, {}], [9, flat]]) { assert.equal(s.send(n, {micro: sent(micro(count))}).reasons, undefined); broken(s.pack(n + 1), "minute", 7442, turn); }
  for (const gone of [0, 25]) broken(s.pack(40, gone), "minute", 7442, turn);
}));
test("a break of Minute is not undone by a bot count, and the bot cannot say it is", t => both(turn => {
  const s = server(t, turn, [minute(), micro({correction: "ZIGZAG"})], [...DOWN, 7400, 7440, 7420, 7410], 5);
  for (const d of ["minute", "micro"]) broken(s.live(6, 8), d, 7440, turn);
  const bot = {author: "bot", words: undefined, reason: "it was a flat"};
  assert.match(s.send(9, {micro: {...sent(micro({correction: "FLAT"})), bringBack: true}}, bot).reasons.join(), /broken/);
  forgetProcessMemory();
  const l = s.look(9), memory = openMemory({file: s.memoryPath}), basedOn = s.doc().revision, save = change => saveCounts({...l, memory, basedOn, change}).reasons.join();
  for (const counts of [[{degree: "micro", ...sent(micro()), bringBack: true}]]) assert.match(save({by: "bot", reason: "x", counts}), /only Brian can bring a broken count back/);
  assert.match(save({by: "bot", reason: "x", ideas: [{name: "x", counts: {micro: {...sent(micro()), bringBack: true}}}]}), /only Brian can bring a broken count back/);
  assert.match(save({by: "owner", words: "x", ideas: [{name: "x", counts: {micro: {...sent(micro()), bringBack: true}}}]}), /as a count, not as an idea/);
}));
test("the same points under another name are no new count: refused as an idea, and still broken when they are in the file", t => both(turn => {
  const s = server(t, turn, [minute(), micro({correction: "ZIGZAG"})], [...DOWN, 7360, 7380, 7400, 7420, {c: 7440, w: 7441}, 7430, 7422, {c: 7421, w: 7420}, 7430, 7438, 7436, 7437, 7445], 5);
  broken(s.live(6, 16), "micro", 7440, turn);
  const line = (price, side) => ({price, contract: "BBB1", side}), boxes = {micro: [0.236, 0.382, 0.5, 0.618, 0.786, 1].map(r => turn(Math.floor((A + 90.25 * r) * 4 + 0.5) / 4))};
  for (const name of [{correction: "FLAT"}, {correction: "EXPANDING_FLAT"}, {pattern: "W-X-Y"}]) {
    const idea = {name: "B is still going up", prove: line(7441, "ABOVE"), kill: line(7420, "BELOW"), counts: {micro: sent(micro(name))}};
    const r = submitCount({...s.look(16), submission: {author: "bot", reason: "it broke", status: "NOT_PROVEN", replaces: {micro: "micro"}, ideas: [{...turned(idea, turn), boxes}]}});
    assert.match(r.reasons.join(), /already broken.*same points under another name are the same count/, JSON.stringify(name));
    const memory = replayMemory(), zig = micro({correction: "ZIGZAG"}), renamed = micro({id: "again", madeBy: "bot", reason: "x", replaces: "micro", publishFromUtc: utc(17), ...name}), all = bars([...DOWN, 7400, 7440, ...CALM], turn);
    const build = (counts, n) => ({...buildWaveCards({document: document(counts, turn), bars10m: all.slice(0, n), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null, memory})});
    assert.equal(build([minute(), zig], 8).cards.micro.status, "BROKEN");
    assert.equal(build([minute(), zig, renamed], 20).cards.micro.status, "BROKEN");
  }
}));
test("only Brian brings a count back: in so many words, on file, for good; closes after it count again", t => both(turn => {
  const closes = [...DOWN, 7442, 7430, 7420, 7410, 7436, 7400, ...CALM], s = server(t, turn, [minute()], closes, 5);
  assert.match(s.send(5, {minute: {...sent(minute()), bringBack: true}}).reasons.join(), /nothing to bring back/);
  broken(s.live(6, 7), "minute", 7442, turn);
  assert.match(s.send(8, {minute: sent(minute())}).reasons.join(), /already broken.*To bring it back, say so/, "sending it again is not enough");
  const r = s.send(8, {minute: {...sent(minute()), bringBack: true}});
  assert.equal(r.reasons, undefined);
  assert.deepEqual([r.pack.cards.minute.status, r.pack.cards.minute.wrongIf.price], ["RUNNING", turn(START)]);
  const saved = s.doc();
  assert.deepEqual([saved.counts.at(-1).broughtBackUtc, saved.counts.at(-1).bringBack, saved.history.at(-1).changes[0].broughtBack, saved.history.at(-1).words], [saved.counts.at(-1).publishFromUtc, undefined, true, "test"]);
  assert.equal(s.pack(9).cards.minute.status, "RUNNING", "after a restart too");
  broken(s.live(10, 10), "minute", 7436, turn);
  for (const gone of [0, 20]) broken(s.pack(40, gone), "minute", 7436, turn);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(s.memoryPath)).breaks).length, 2, "the first break is never deleted");
}));
test("a Micro count Brian brought back stays back when the bot takes it further, and when that is undone", t => both(turn => {
  const closes = [FIRST, 7410, 7380, 7350, {c: 7346, w: A}, 7400, {c: 7441, w: 7442}, 7420, 7380, 7360, 7350, 7352], s = server(t, turn, [minute(), micro({correction: "ZIGZAG"})], closes, 5);
  broken(s.live(6, 7), "micro", 7441, turn);
  assert.equal(s.send(8, {minute: {...sent(minute()), bringBack: true}, micro: {...sent(micro({correction: "ZIGZAG"})), bringBack: true}}).reasons, undefined);
  assert.equal(s.pack(9).cards.micro.status, "RUNNING");
  const on = (n, count) => s.send(n, {micro: count}), mine = sent(micro({correction: "ZIGZAG"}));
  assert.equal(on(9, {...mine, points: M2, possibleEnd: P(7442, 6)}).reasons, undefined);
  assert.ok(s.doc().counts.at(-1).broughtBackUtc, "carried");
  forgetProcessMemory();
  const undo = undoLastCount({...s.look(10), memory: openMemory({file: s.memoryPath}), by: "owner", words: "back"});
  assert.equal(undo.reasons, undefined);
  assert.ok(s.doc().counts.at(-1).broughtBackUtc);
  assert.equal(s.pack(10).cards.micro.status, "RUNNING");
  assert.equal(on(11, {...mine, parent: {degree: "minute", wave: "2"}, correction: "FLAT"}).reasons, undefined);
  assert.equal(s.doc().counts.at(-1).broughtBackUtc, undefined, "another reading starts afresh, and its own line judges the old close");
}));
test("giving Micro another name does not break a Minute that was good when price closed: alive, not settled, told why; new closes count", t => both(turn => {
  const run = [...DOWN, 7380, 7410, 7441, 7442, 7420, 7380, 7340, {c: 7322, w: 7320}, 7350, 7370, ...CALM], flat = micro({points: [...M2, P(7442, 8), P(7320, 12)], correction: "EXPANDING_FLAT"});
  for (const again of [micro({pattern: "W-X-Y", points: [P(START, 0), P(7320, 12)]}), {blank: true}, micro({points: [P(START, 0), P(7320, 12)]})]) {
    const s = server(t, turn, [minute(), micro()], [...run, 7436, 7400], 5);
    s.live(6, 13);
    assert.equal(s.send(14, {micro: sent(flat)}).reasons, undefined);
    assert.equal(s.pack(14).cards.minute.settled, true, "the flat is over and Brian says what it was");
    assert.equal(s.send(15, {micro: sent(again)}).reasons, undefined);
    for (const gone of [0, 20]) {
      const {minute: c} = s.pack(run.length, gone).cards;
      assert.deepEqual([c.status, c.settled, c.wrongIf.price], ["RUNNING", false, turn(again.pattern === "A-B-C" ? 7505.25 : START)], c.text);
      assert.match(c.notSettledBecause.join(), /allowed as a flat, and the smaller waves are counted another way now/);
      assert.match(c.text, /so this count needs a new look/);
    }
    const p = s.pack(run.length + 1);
    if (again.pattern === "A-B-C") assert.equal(p.cards.minute.status, "RUNNING"); else broken(p, "minute", 7436, turn);
  }
}));
test("the same, but the inside A turns out to have five waves: then it never was a flat, and Minute breaks on the close of that time", t => both(turn => {
  const turns = [7400, 7415, 7360, 7375], five = {pattern: "A-B-C", direction: "UP", parent: {degree: "micro", wave: "B"}, points: [P(A, 4)], lastMove: {from: P(START, 0), to: P(A, 4), label: "wave A", finished: "1-5", inside: turns.map((x, i) => P(x, i))}};
  const memory = replayMemory(), all = bars([...DOWN, 7400, 7440, ...CALM], turn), sub = {id: "sub", degree: "submicro", madeBy: "owner", words: "t", ...five, publishFromUtc: utc(20)};
  const build = (counts, n, gone = 0) => buildWaveCards({document: document(counts, turn), bars10m: all.slice(gone, n), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null, memory}).cards;
  assert.equal(build([minute(), micro()], 8).minute.status, "RUNNING");
  const off = {id: "off", degree: "micro", madeBy: "owner", words: "t", blank: true, publishFromUtc: utc(15)};
  assert.equal(build([minute(), micro(), off], 18).minute.status, "RUNNING");
  for (const counts of [[minute(), micro(), sub], [minute(), micro(), off, {...sub, parent: null}]]) for (const gone of [0, 15]) {
    const kept = structuredClone(memory.data), c = build(counts, 30, gone);
    assert.deepEqual([c.minute.status, c.minute.broken?.close], ["BROKEN", turn(7440)], c.minute.text);
    memory.data = kept;
  }
  // The same close, forgiven by Brian: it does not come up again.
  const back = [minute(), micro(), sub, minute({id: "back", publishFromUtc: utc(25), broughtBackUtc: utc(25)})];
  assert.equal(build(back, 30).minute.status, "RUNNING");
}));
test("a Micro that is a problem gives Minute no room, and a Submicro inside a problem Micro is not settled; Micro inside a problem Minute is", () => both(turn => {
  const run = [...DOWN, 7400, 7442, 7420, {c: 7322, w: 7320}, 7350], build = (counts, n = run.length) => buildWaveCards({document: document(counts, turn), bars10m: bars(run.slice(0, n), turn), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null}).cards;
  const c = build([minute(), micro({madeBy: "bot", reason: "x", correction: "REGULAR_FLAT", points: [...M2, P(7442, 6), P(7320, 8)], publishFromUtc: utc(8)})]);
  assert.deepEqual([c.micro.status, c.minute.status, c.minute.broken.close], ["PROBLEM", "BROKEN", turn(7442)]);
  const bad = build([minute({points: [P(7500, -30), P(START, 0)]}), micro()], 6);
  assert.deepEqual([bad.minute.status, bad.micro.settled], ["PROBLEM", true]);
  assert.match(bad.micro.text, /Warning: Minute, the bigger wave, has a problem on its card\. This count stands on its own\./);
  const inBad = build([micro({points: [P(START, 0), P(START + 10, 4)], parent: null}), micro({id: "sub", degree: "submicro", parent: {degree: "micro", wave: "B"}})], 6);
  assert.deepEqual([inBad.micro.status, inBad.submicro.settled], ["PROBLEM", false]);
  assert.match(inBad.submicro.notSettledBecause.join(), /the Micro card, the bigger wave, has a problem/);
}));
test("Submicro right inside Minute, with Micro left blank: Minute has the same room", () => both(turn => {
  const sub = micro({id: "sub", degree: "submicro"}), off = {id: "off", degree: "micro", madeBy: "owner", words: "t", blank: true, publishFromUtc: utc(0)};
  const build = closes => { const all = bars(closes, turn); return buildWaveCards({document: document([minute(), off, sub], turn), bars10m: all, barContract: "BBB1", evaluationTimeMs: T0 + all.length * CANDLE + 90000, zonesText: null}).cards; };
  const c = build([...DOWN, 7440]);
  assert.deepEqual([c.minute.status, c.minute.settled, c.minute.wrongIf.price, c.submicro.status], ["RUNNING", false, turn(7490.25), "RUNNING"]);
  assert.equal(build([...DOWN, 7490.5]).minute.status, "BROKEN");
  assert.equal(build([...DOWN, 7440, 7340, 7400, 7436]).minute.broken.close, turn(7436), "its B fell back past the end of A, so it was over");
}));
test("a bot's word FLAT is no proof: not known, not settled, no live wave for readers; the smaller waves or Brian settle it", () => both(turn => {
  const lead = {id: "micro", degree: "micro", madeBy: "owner", words: "t", publishFromUtc: utc(0), pattern: "1-5", direction: "UP", parent: null, points: [P(7000, -30), P(START, 0)]}, bot = {madeBy: "bot", reason: "x"};
  const inside = {id: "in", degree: "submicro", madeBy: "owner", words: "t", publishFromUtc: utc(4), pattern: "A-B-C", direction: "UP", parent: {degree: "micro", wave: "B"}, points: [P(A, 4)], lastMove: {from: P(START, 0), to: P(A, 4), label: "wave A", finished: "A-B-C", inside: [P(7380, 1), P(7410, 2)]}};
  const build = (counts, closes) => { const all = bars(closes, turn); return buildWaveCards({document: document(counts, turn), bars10m: all, barContract: "BBB1", evaluationTimeMs: T0 + all.length * CANDLE + 90000, zonesText: null}).cards; };
  for (const closes of [[...DOWN, 7400], [...DOWN, 7440], [...DOWN, 7440, 7400]]) for (const correction of ["FLAT", "EXPANDING_FLAT"]) {
    const sub = o => micro({id: "s", degree: "submicro", parent: {degree: "micro", wave: "2"}, correction, ...o}), c = build([lead, sub(bot)], closes).submicro;
    assert.deepEqual([c.status, c.settled], ["RUNNING", false], c.text);
    assert.match(c.text, /nobody can/i);
    assert.equal(build([lead, sub({})], closes).submicro.settled, true, "Brian's own word stays");
    assert.equal(build([minute(), micro({...bot, correction})], closes).micro.settled, false);
    assert.equal(build([minute(), micro({...bot, correction}), inside], closes).micro.settled, true, "three waves are seen inside A");
  }
  // Brian left the type open and the bot named it: still the bot's word.
  assert.equal(build([minute(), micro({...bot, correction: "FLAT", brianPart: {points: 1, correction: null}})], [...DOWN, 7400]).micro.settled, false);
  const five = build([minute(), micro({...bot, correction: "FLAT"}), {...inside, lastMove: {...inside.lastMove, finished: "1-5", inside: [7400, 7415, 7360, 7375].map((x, i) => P(x, i))}}], [...DOWN, 7400]).micro;
  assert.deepEqual([five.correction, five.shape, /Shape: flat/.test(five.text)], ["ZIGZAG", "zigzag", false], "one card never says both");
}));
test("a finished flat of the bot's whose A nobody can see keeps Minute not settled, also when the candles of B are gone", () => both(turn => {
  const all = bars([...DOWN, 7400, {c: 7440, w: 7442}, 7400, {c: 7322, w: 7320}, ...CALM], turn), memory = replayMemory();
  const flat = micro({madeBy: "bot", reason: "x", correction: "FLAT", points: [...M2, P(7442, 6), P(7320, 8)], publishFromUtc: utc(8)});
  const build = (gone, mem) => buildWaveCards({document: document([minute(), flat], turn), bars10m: all.slice(gone), barContract: "BBB1", evaluationTimeMs: T0 + all.length * CANDLE + 90000, zonesText: null, memory: mem}).cards;
  const c = build(0, memory);
  assert.deepEqual([c.minute.status, c.minute.settled, c.micro.status, c.micro.settled], ["RUNNING", false, "DONE", false]);
  for (const x of [c.minute, c.micro]) assert.match(x.notSettledBecause.join(), /good only as a flat|nobody can/);
  assert.equal(build(20, memory).minute.settled, false);
  const his = buildWaveCards({document: document([minute(), micro({points: [...M2, P(7442, 6)], publishFromUtc: utc(6)})], turn), bars10m: all.slice(20), barContract: "BBB1", evaluationTimeMs: T0 + all.length * CANDLE + 90000, zonesText: null}).cards.micro;
  assert.match(his.notSettledBecause.join(), /nobody can tell whether A has three or five/, "B's own end says it passed the start");
}));
test("a wick past the start is remembered when its candle is gone", () => both(turn => {
  const all = bars([...DOWN, 7400, {c: 7430, w: 7441}, ...CALM], turn), memory = replayMemory(), build = (n, gone) => buildWaveCards({document: document([minute(), micro()], turn), bars10m: all.slice(gone, n), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null, memory}).cards.minute;
  for (const [n, gone] of [[8, 0], [30, 15]]) assert.match(build(n, gone).warnings.join(), /wicked past the start/);
}));
test("a Submicro count in the file that goes against Micro: a problem for a bot, a warning for Brian; Micro against Minute is neither", () => both(turn => {
  const all = bars([...DOWN, 7400], turn), up = o => micro({direction: "UP", correction: "ZIGZAG", points: [P(A, 4)], lastMove: {from: P(START, 0), to: P(A, 4), label: "x"}, ...o});
  const cards = (...c) => buildWaveCards({document: document(c, turn), bars10m: all, barContract: "BBB1", evaluationTimeMs: T0 + all.length * CANDLE + 90000, zonesText: null}).cards;
  const build = o => cards(minute({id: "m", degree: "micro", points: [P(7300, -30), P(START, 0)]}), up({id: "s", degree: "submicro", parent: {degree: "micro", wave: "2"}, ...o})).submicro;
  const says = turn(1) > turn(0) ? /Submicro starts up but Micro wave 2 goes down/ : /Submicro starts down but Micro wave 2 goes up/;
  const bot = build({madeBy: "bot", reason: "x"}), his = build({}), free = cards(minute(), up({madeBy: "bot", reason: "x"})).micro;
  assert.deepEqual([free.status, free.settled, free.warnings], ["RUNNING", true, []]);
  assert.equal(bot.status, "PROBLEM"); assert.match(bot.text, says);
  assert.equal(his.status, "RUNNING"); assert.match(his.warnings.join(), says);
  // Going the wrong way it is not the inside of that wave, so it gives no room either.
  const away = micro({direction: "UP", points: [P(START, 0), P(7450, 2)], publishFromUtc: utc(2)}), rose = bars([FIRST, 7430, {c: 7434, w: 7450}, 7436], turn);
  assert.equal(buildWaveCards({document: document([minute(), away], turn), bars10m: rose, barContract: "BBB1", evaluationTimeMs: T0 + rose.length * CANDLE + 90000, zonesText: null}).cards.minute.status, "BROKEN");
}));
test("the break record itself: which counts a break belongs to", () => {
  const doc = document([minute()], BOTH[0]), look = c => ({count: c, analysis: analyse(c, doc, "BBB1"), evalMs: Date.parse(utc(30))}), memory = replayMemory();
  const zig = micro({correction: "ZIGZAG"}), fact = n => ({line: "B_LIMIT", what: "x", price: START, side: "ABOVE", contract: "BBB1", close: 7440 + n, closeAtUtc: utc(n), startMs: T0 + (n - 1) * CANDLE});
  rememberBreak({...look(zig), memory}, fact(7)); rememberBreak({...look(zig), memory}, fact(9));
  const found = c => breakOnFile({...look(c), memory})?.close ?? null, later = {publishFromUtc: utc(10)}, bot = {madeBy: "bot", reason: "x"};
  assert.equal(found(zig), 7447, "the first one stays");
  for (const [c, close, why] of [[{...zig, ...later}, 7447, "Brian sends the same again"], [micro(), 7447, "his other reading is from before the break"], [micro(later), null, "his other reading, after it"], [micro({...later, ...bot, correction: "FLAT"}), 7447, "a bot's other name"],
    [micro({...later, ...bot, pattern: "W-X-Y"}), 7447, "a bot's other shape"], [micro({...later, ...bot, correction: "FLAT", brianPart: {points: 2, correction: "FLAT"}, brianSaidUtc: utc(8)}), null, "the bot carries what Brian said after it"],
    [{...zig, ...later, broughtBackUtc: utc(10)}, null, "brought back"], [micro({points: [P(START, 0), P(A - 1, 4)]}), null, "other points"]]) assert.equal(found(c), close, why);
  assert.equal(breakOnFile({...look(zig), memory, evalMs: Date.parse(utc(6))}), null, "not before it happened");
  const gone = replayMemory(); rememberBreak({...look(zig), memory: gone}, {...fact(7), line: "BIGGER_WAVE"});
  assert.equal(breakOnFile({...look(micro(later)), memory: gone})?.close, 7447, "it went with its bigger wave: another reading of its own shape does not matter");
});
test("only a count of Brian's may carry his marks; and what was allowed moves with a contract change and is kept when two records are joined", () => {
  const doc = document([minute()], BOTH[0]), bot = {madeBy: "bot", reason: "x"};
  for (const [o, bad] of [[{broughtBackUtc: utc(3)}, false], [{...bot, broughtBackUtc: utc(3)}, true], [{...bot, brianSaidUtc: utc(3)}, true], [{...bot, brianPart: {points: 1, correction: null}, broughtBackUtc: utc(3)}, false], [{broughtBackUtc: utc(5)}, true], [{broughtBackUtc: "yes"}, true]])
    assert.equal(/mark that Brian brought/.test(countProblem(micro(o), doc)?.text), bad, JSON.stringify(o));
  const rec = (first, lastMs, contract = "AAA1") => ({...emptyWave(true, contract), room: {first: {close: 7440, closeAtUtc: utc(first), startMs: first}, lastMs, as: "a flat", inside: {}}}), one = w => ({schema: "x", breaks: {}, ideas: {}, waves: {w}});
  assert.deepEqual([waveInContract(rec(1, 2), "BBB1", doc.rolls).room.first.close, waveInContract(rec(1, 2), "BBB1", doc.rolls).room.lastMs], [7490, 2]);
  for (const [a, b] of [[rec(3, 4), rec(1, 9)], [rec(1, 9), rec(3, 4)]]) { const {room} = mergeMemory(one(a), one(b)).waves.w; assert.deepEqual([room.first.startMs, room.lastMs], [1, 9]); }
  assert.ok(mergeMemory(one(rec(1, 2)), one({...emptyWave(true, "BBB1"), seen: [[5, 6]]})).waves.w.room, "also without the contract list");
});
test("a Submicro idea is held against the Micro idea price proved, not against the Micro count that broke", () => both(turn => {
  const closes = [...DOWN, {c: 7398, w: 7398.75}, 7390, {c: 7400, w: 7402}, 7395, 7384, 7380], all = bars(closes, turn), line = (price, side) => ({price, contract: "BBB1", side});
  const old = {madeBy: "owner", words: "t", publishFromUtc: utc(5)}, C = micro({...old, points: [...M2, P(7398.75, 5)]}), sub = {id: "sub", degree: "submicro", ...old, pattern: "A-B-C", direction: "DOWN", parent: {degree: "micro", wave: "C"}, points: [P(7398.75, 5)], lastMove: {from: P(A, 4), to: P(7398.75, 5), label: "x"}};
  const idea = (degree, forCount, count, o) => ({id: `i-${degree}`, degree, forCount, madeBy: "bot", reason: "x", publishFromUtc: utc(8), list: [{name: "x", prove: line(7385, "BELOW"), kill: line(7403, "ABOVE"), count, ...o}]});
  const doc = {...document([minute(), C, sub], turn), ideas: turned([idea("micro", "micro", {pattern: "A-B-C", correction: "ZIGZAG", direction: "UP", parent: null, points: [P(A, 4), P(7402, 7)]}),
    idea("submicro", "sub", {pattern: "A-B-C", direction: "DOWN", parent: {degree: "micro", wave: "B"}, points: [P(7402, 7)], lastMove: {from: P(7390, 6), to: P(7402, 7), label: "the last leg up"}}, {prove: line(7383, "BELOW")})], turn)};
  const c = buildWaveCards({document: doc, bars10m: all, barContract: "BBB1", evaluationTimeMs: T0 + all.length * CANDLE + 90000, zonesText: null}).cards;
  assert.deepEqual([c.micro.status, c.micro.provenByPrice?.rank, c.submicro.ideas.problems, c.submicro.status, c.submicro.provenByPrice?.rank], ["RUNNING", 1, [], "RUNNING", 1], c.micro.text + c.submicro.text);
}));
test("a save based on an older look is refused by the store itself", t => {
  const s = server(t, BOTH[0], [minute(), micro()], [...DOWN, 7400, 7410], 6), l = s.look(7);
  assert.match(saveCounts({...l, memory: openMemory({file: s.memoryPath}), basedOn: s.doc().revision - 1, change: {by: "owner", words: "x", counts: [{degree: "micro", ...sent(micro({correction: "ZIGZAG"}))}]}}).reasons.join(), /changed since you looked/);
});
test("many processes writing the memory at once lose no break", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22race-")), file = path.join(dir, "memory.json"), where = new URL("../logic/engine22/cards/cardMemory.js", import.meta.url).href;
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const code = `const m=await import(${JSON.stringify(where)});let bad=0;for(let i=0;i<30;i++){const x=m.openMemory({file:${JSON.stringify(file)}});x.data.breaks[process.argv[1]+i]={closeAtUtc:"2027-01-01T00:00:00.000Z",startMs:1};if(!x.save().saved)bad++;m.forgetProcessMemory();}process.exit(bad?1:0);`;
  const ends = await Promise.all(["a", "b", "c", "d"].map(k => new Promise(done => spawn(process.execPath, ["--input-type=module", "-e", code, k], {stdio: "inherit"}).on("close", done))));
  assert.deepEqual([ends, Object.keys(JSON.parse(fs.readFileSync(file)).breaks).length, fs.existsSync(`${file}.lock`)], [[0, 0, 0, 0], 120, false]);
});
test("a memory file another writer holds too long: the break goes to the spare file, and is written later", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22held-")), file = path.join(dir, "memory.json");
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(`${file}.lock`, "");
  const m = openMemory({file}); m.data.breaks.x = {closeAtUtc: "2027-01-01T00:00:00.000Z", startMs: 1};
  assert.deepEqual([m.save(), m.status], [{saved: false, spareSaved: true}, "NOT_SAVED"]);
  fs.unlinkSync(`${file}.lock`); forgetProcessMemory();
  const again = openMemory({file}); assert.equal(again.save().saved, true);
  assert.ok(JSON.parse(fs.readFileSync(file)).breaks.x);
});
test("the check that runs on every pull request takes every card test file by pattern", () => {
  const flow = fs.readFileSync(new URL("../../../.github/workflows/engine22-wave-cards.yml", import.meta.url), "utf8");
  assert.match(flow, /node --test services\/core\/tests\/engine22WaveCards\*\.test\.js /);
});
