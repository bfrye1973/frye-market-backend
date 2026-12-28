// Engine 22 card builder: the way in for new counts (submitCount), the saved counts, and the checks a bot count must pass, because nobody
// approves it by hand. The example is Brian's own morning of 12/23: Micro C down / Submicro A down from 7398.75 broke on the 06:20 close
// 7400.25. The candles are made up: straight lines between his points. Temp folder only, no network, no live files. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {submitCount} from "../logic/engine22/cards/submitCount.js";
import {readCounts, saveCounts, undoLastCount} from "../logic/engine22/cards/countStore.js";
import {startCounts} from "../logic/engine22/cards/startCounts.js";
import {forgetProcessMemory, openMemory} from "../logic/engine22/cards/cardMemory.js";
import {COUNT_FILE, runWaveCardsShadow} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {globexOpenAtV1} from "../logic/engine22/gate/countGateV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";
import {cardHealthV1} from "../logic/engine22/health/cardHealthV1.js";

const M10 = 600000, ms = at => Date.parse(`${at.replace(" ", "T")}:00-07:00`), P = (price, at) => ({price, contract: "ESH7", at});
const A0 = P(7434.5, "2026-12-21 07:30"), A1 = P(7344.25, "2026-12-22 10:30"), B1 = P(7398.75, "2026-12-22 16:10"), B2 = P(7353.75, "2026-12-22 19:30"), B3 = P(7406.5, "2026-12-23 06:30");
const LATER = P(7390, "2026-12-23 09:00");
/** Straight-line candles between the points; every point is the exact high or low of its candle. special: {at: {high, low, close}} */
function candles(points = [A0, A1, B1, B2, P(7397.75, "2026-12-23 06:10"), B3, LATER], special = {"2026-12-23 06:20": {high: 7402.5, low: 7393.25, close: 7400.25}, "2026-12-23 06:30": {high: 7406.5, low: 7390.25, close: 7392}, "2026-12-23 06:40": {high: 7392, low: 7380.75, close: 7385}}) {
  const out = [];
  points.slice(1).forEach((b, i) => {
    const a = points[i], from = ms(a.at), to = ms(b.at), up = b.price > a.price, slots = [];
    for (let t = from + (i ? M10 : 0); t <= to; t += M10) if (globexOpenAtV1(t)) slots.push(t);
    for (const t of slots) {
      const mid = Math.round((a.price + (b.price - a.price) * (t - from) / (to - from)) * 4) / 4, lo = Math.min(a.price, b.price), hi = Math.max(a.price, b.price);
      const c = {time: t / 1000, high: Math.min(hi - 0.25, mid + 1), low: Math.max(lo + 0.25, mid - 1)};
      if (t === from || t === to) { const p = t === from ? a.price : b.price, top = p === hi; c.high = top ? p : p + 2; c.low = top ? p - 2 : p; }
      c.close = c.open = (c.high + c.low) / 2;
      out.push(c);
    }
    void up;
  });
  for (const c of out) { const at = new Date(c.time * 1000 - 7 * 3600000).toISOString().slice(0, 16).replace("T", " "); if (special[at]) Object.assign(c, special[at], {open: special[at].close}); }
  return out;
}
const READ_NOTHING = readMicroCard({engine22WaveStrategy: {currentWavelength: {ownerNov29LowerDegree: {micro: {activeWave: null, levels: []}}}}, now: 0});
const NOW = ms("2026-12-23 06:52"), upTo = (bars, now) => bars.filter(b => b.time * 1000 + M10 <= now);
const MICRO = {pattern: "W-X-Y", direction: "DOWN", points: [A0, A1, B3], parent: {degree: "minute", wave: "2"}};
const SUB = {pattern: "A-B-C", direction: "DOWN", points: [B3], parent: {degree: "micro", wave: "Y"}, lastMove: {from: A1, to: B3, inside: [B1, B2], label: "the Submicro a-b-c up", finished: "A-B-C"}};
// The same two counts the way Brian counted them: Micro is an A-B-C with no type said, and Submicro is inside its C.
// ZIG and FIVE: the same moment read as a zigzag, with five smaller waves starting inside its C.
const ABC = {...MICRO, pattern: "A-B-C"}, SUB_C = {...SUB, parent: {degree: "micro", wave: "C"}};
const ZIG = {...ABC, correction: "ZIGZAG"}, FIVE = {...SUB_C, pattern: "1-5", abcLookedFor: true};
const BOXES = {micro: [7350.75, 7335.5, 7316.25, 7291.75, 7281.75, 7260.5], submicro: [7391.75, 7382.75, 7375.5, 7368, 7357.5, 7344.25]};
const line = (price, side) => ({price, contract: "ESH7", side});
const DOWN = {name: "Micro X ended at 7406.50, Micro Y down started", prove: line(7353.75, "BELOW"), kill: line(7406.5, "ABOVE"), counts: {micro: MICRO, submicro: SUB}, boxes: BOXES};
const DOWN_ZIG = {...DOWN, name: "Micro B ended at 7406.50, Micro C down started", counts: {micro: ZIG, submicro: FIVE}, boxes: {micro: BOXES.micro, submicro: []}};
// Micro B still up as a 7398.75, b 7353.75, c running
const STILL = {name: "Micro B is still going up", prove: line(7406.5, "ABOVE"), kill: line(7353.75, "BELOW"),
  counts: {micro: {pattern: "A-B-C", direction: "DOWN", points: [A0, A1], correction: "ZIGZAG", parent: {degree: "minute", wave: "2"}}, submicro: {pattern: "A-B-C", direction: "UP", correction: "ZIGZAG", points: [A1, B1, B2], parent: {degree: "micro", wave: "B"}}},
  boxes: {micro: [7365.5, 7378.75, 7389.5, 7400, 7415.25, 7434.5], submicro: [7387.5, 7396.5, 7408.25, 7423, 7429, 7442]}};
const FORCE = {micro: "micro-20261222c", submicro: "submicro-20261222c"};
const ideas = (list, o = {}) => ({author: "bot", who: "wave reader", reason: "10m close 7400.25 above 7398.75", status: "NOT_PROVEN", replaces: FORCE, ideas: list, ...o});
const owner = o => ({author: "owner", who: "test", words: "iam liking idea 2", saidAz: "2026-12-23 06:53", status: "CURRENT", replaces: FORCE, counts: {micro: ABC, submicro: SUB_C}, ...o});
// These tests play the morning of 12/23, so they begin from the counts that were on file that night. Counts entered later would lie in the future.
const SEED_1223 = () => { const d = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8")); return {...d, counts: d.counts.filter(c => c.publishFromUtc < "2026-12-23T12:00:00Z")}; };
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22submit-")), storePath = path.join(dir, "counts.json"), memoryPath = path.join(dir, "memory.json"), seedPath = path.join(dir, "seed-1223.json");
  fs.writeFileSync(seedPath, JSON.stringify(SEED_1223()));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true})); forgetProcessMemory();
  const all = candles();
  // The counts are started once, just after last night's count went in. Every test begins on a server that is already running.
  const START = ms("2026-12-23 05:00"), begun = startCounts({storePath, memoryPath, seedPath, words: "start", bars10m: upTo(all, START), barContract: "ESH7", nowMs: START});
  assert.equal(begun.reasons, undefined);
  const send = (submission, now = NOW, bars = all, o = {}) => submitCount({submission, bars10m: upTo(bars, now), barContract: "ESH7", nowMs: now, storePath, memoryPath, ...o});
  const show = (now = NOW, bars = all, o = {}) => runWaveCardsShadow({env: {ENGINE22_CARD_BUILDER_SHADOW: "on"}, bars10m: upTo(bars, now), barContract: "ESH7", evaluationTimeMs: now, nowMs: now, storePath, memoryPath, ...o});
  return {dir, storePath, memoryPath, all, send, show, count: () => readCounts({storePath})};
}
const prices = c => c.levels.map(l => l.price);

test("the morning of 12/23: the old count breaks on both cards; Brian's pick goes in with no code change and both cards switch together", t => {
  const {send, show} = setup(t);
  const before = show(ms("2026-12-23 06:29"));
  assert.deepEqual([before.cards.micro.wrongIf.price, before.cards.micro.status], [7398.75, "RUNNING"]);
  const broke = show(ms("2026-12-23 06:32"));
  for (const d of ["micro", "submicro"]) assert.deepEqual([broke.cards[d].status, broke.cards[d].broken.close, broke.cards[d].broken.price, broke.cards[d].settled], ["BROKEN", 7400.25, 7398.75, false]);
  const r = send(owner());
  assert.deepEqual(r.reasons, undefined);
  assert.equal(r.accepted, true);
  assert.deepEqual([prices(r.pack.cards.micro), prices(r.pack.cards.submicro)], [BOXES.micro, BOXES.submicro]);
  const live = show(); // what the server's next build reads, from the saved file
  for (const [d, w] of [["micro", "C"], ["submicro", "A"]]) {
    assert.deepEqual([live.cards[d].wave, live.cards[d].direction, live.cards[d].status, live.cards[d].wrongIf.price, live.cards[d].settled], [w, "DOWN", "RUNNING", 7406.5, true]);
    assert.deepEqual(prices(live.cards[d]), BOXES[d]);
  }
  assert.deepEqual(live.cards.submicro.levels.slice(0, 3).map(l => l.touched), [true, true, false], "06:40 low 7380.75 reached 7391.75 and 7382.75");
  assert.deepEqual(live.counts, {source: "STORE", revision: 2, error: null});
  assert.ok(r.tookMs < 60000);
});

test("Broken Count Rule: the bot sends ideas; both cards show the best one as NOT PROVEN with its lines, and it is not settled", t => {
  const {send, show} = setup(t), r = send(ideas([STILL, DOWN]));
  assert.equal(r.reasons, undefined);
  const p = show();
  for (const d of ["micro", "submicro"]) {
    const c = p.cards[d];
    assert.deepEqual([c.status, c.settled, c.idea.rank, c.idea.proveLine.price, c.idea.killLine.price, c.ideas.list.length], ["NOT_PROVEN", false, 1, 7406.5, 7353.75, 2]);
    assert.match(c.text, /NOT PROVEN/);
  }
  assert.deepEqual(p.notSettled, ["micro", "submicro"]);
  assert.deepEqual([p.cards.micro.wave, p.cards.submicro.wave], ["B", "C"]);
});
test("a NOT PROVEN card gives today's readers no usable count and no box", t => {
  for (const idea of [DOWN, DOWN_ZIG]) {
    const {send, show} = setup(t);
    assert.equal(send(ideas([idea])).reasons, undefined);
    const strat = {currentWavelength: show().todayShapes}, m = strat.currentWavelength.ownerNov29LowerDegree;
    const s = readSubmicroCard({engine22WaveStrategy: strat, now: NOW, r6: true});
    assert.deepEqual([s.expectation.state, s.expectedSide, s.levels.length], ["CANCELLED", null, 0]);
    const read = readMicroCard({engine22WaveStrategy: strat, now: NOW});
    if (idea === DOWN) assert.deepEqual([read.active, m.micro.newShape.wave, m.micro.newShape.settled], [READ_NOTHING.active, "Y", false]); else assert.equal(read.broken, true);
    const road = strat.currentWavelength.ownerWaveRoadmap; // read by Trader View and Engine 6's advice without a status check
    for (const d of ["micro", "submicro"]) assert.deepEqual([road[d].activeWave, road[d].direction, road[d].stage, road[d].levels.length], [null, null, "COUNT_NOT_PROVEN", 0]);
    assert.equal(readSubmicroLevels({engine22WaveStrategy: strat, now: NOW, barsContract: "ESH7"}).levelCount, 0);
    for (const d of ["micro", "submicro"]) { assert.equal(cardHealthV1(m[d]).state, "DEAD"); assert.equal(m[d].settled, false); assert.equal((m[d].newShape?.boxes ?? m[d].levels).length, idea === DOWN_ZIG && d === "submicro" ? 0 : 6, "the boxes are still there to look at"); }
  }
});
/** After 07:00 price drops to 7340.00 at 08:00, past 7353.75. */
const dropTo7340 = all => [...upTo(all, ms("2026-12-23 07:00")), ...candles([P(7383, "2026-12-23 06:50"), P(7340, "2026-12-23 08:00"), P(7345, "2026-12-23 09:00")], {}).filter(b => b.time * 1000 > ms("2026-12-23 06:50"))];
test("price proves the second idea: it is the settled count on both cards by itself, for every reader, and the bot goes on from it", t => {
  const {all, send, show, count} = setup(t), drop = dropTo7340(all);
  assert.equal(send(ideas([STILL, DOWN])).accepted, true);
  assert.equal(show(ms("2026-12-23 07:02"), drop).cards.micro.status, "NOT_PROVEN");
  const now = ms("2026-12-23 08:02"), p = show(now, drop), rev = count().revision;
  for (const [d, w] of [["micro", "Y"], ["submicro", "A"]]) {
    const c = p.cards[d];
    assert.deepEqual([c.status, c.settled, c.wave, c.direction, c.wrongIf.price, c.provenByPrice.rank, c.ideas.list[0].state, c.madeBy, c.broken], ["RUNNING", true, w, "DOWN", 7406.5, 2, "DEAD", "bot", undefined], d);
    assert.deepEqual(prices(c), BOXES[d]);
    assert.match(c.text, /Price proved this count: idea 2, 10-minute close .* below 7353\.75/);
    const m = p.todayShapes.ownerNov29LowerDegree[d];
    // Today's readers know no wave Y, so for them there is no Micro wave and no direction; Submicro reads as always.
    assert.deepEqual([m.settled, m.ownerCountStatus, m.levels.length, p.todayShapes.ownerWaveRoadmap[d].activeWave !== null], d === "micro" ? [false, null, 0, false] : [true, "CURRENT", 6, true]);
  }
  assert.deepEqual([p.notSettled, p.alertsNeeded, rev], [[], [], 2], "nothing had to be saved or sent");
  assert.match(send({author: "bot", reason: "x", status: "CURRENT", replaces: {}, pickIdea: 2}, now, drop).reasons.join(), /only Brian picks an idea/);
  const at = ms("2026-12-23 08:22"), low = P(7340, "2026-12-23 08:00"), id = p.cards.submicro.countId;
  const bot = (c, boxes, replaces = {submicro: id}) => send({author: "bot", reason: "x", status: "CURRENT", replaces, counts: {submicro: c}, boxes: {submicro: boxes}}, at, drop);
  assert.match(bot(SUB, BOXES.submicro, {submicro: FORCE.submicro}).reasons.join(), /the count in force is submicro-ideas-r2#2/);
  assert.match(bot(SUB, BOXES.submicro).reasons.join(), /changes nothing/);
  assert.match(bot({...SUB, direction: "UP", points: [low], lastMove: {from: B3, to: low, label: "x"}}, []).reasons.join(), /does not go on from idea 2, the one price proved/);
  assert.equal(bot({...SUB, correction: "ZIGZAG", points: [B3, low]}, [7355.75, 7365.5, 7373.25, 7381, 7392.25, 7406.5]).reasons, undefined);
  const next = show(at, drop).cards;
  assert.deepEqual([next.submicro.wave, next.submicro.settled, next.micro.wave, next.micro.settled, next.micro.provenByPrice.rank], ["B", true, "Y", true, 2]);
  assert.equal(count().document.history.at(-1).changes[0].provenIdea, id);
});
test("price proves a zigzag idea: Micro C and the five waves inside it are the settled count, and today's readers read both", t => {
  const {all, send, show} = setup(t), drop = dropTo7340(all), now = ms("2026-12-23 08:02");
  assert.equal(send(ideas([DOWN_ZIG])).reasons, undefined);
  const p = show(now, drop), m = p.todayShapes.ownerNov29LowerDegree, strat = {currentWavelength: p.todayShapes};
  assert.deepEqual([p.cards.micro.wave, p.cards.submicro.wave, m.micro.activeWave, m.micro.settled, m.micro.levels.length, m.submicro.activeWave, m.submicro.settled], ["C", "1", "C", true, 6, "W1", true]);
  const read = readMicroCard({engine22WaveStrategy: strat, now});
  assert.deepEqual([read.read, read.wave, read.direction, read.broken], [true, "C", "DOWN", false]);
});
test("undo after a proven idea goes back to that idea, not to the count that broke before it", t => {
  const {all, send, show, storePath, memoryPath} = setup(t), drop = dropTo7340(all), at = ms("2026-12-23 08:22");
  send(ideas([DOWN]));
  const id = show(at, drop).cards.submicro.countId;
  assert.equal(send({author: "bot", reason: "x", status: "CURRENT", replaces: {submicro: id}, counts: {submicro: {...SUB, correction: "ZIGZAG", points: [B3, P(7340, "2026-12-23 08:00")]}}, boxes: {submicro: [7355.75, 7365.5, 7373.25, 7381, 7392.25, 7406.5]}}, at, drop).reasons, undefined);
  const back = undoLastCount({storePath, by: "bot", reason: "too early", bars10m: upTo(drop, at + 60000), barContract: "ESH7", memory: openMemory({file: memoryPath}), nowMs: at + 60000});
  assert.equal(back.reasons, undefined);
  assert.deepEqual([show(at + 60000, drop).cards.submicro.wave, show(at + 60000, drop).cards.submicro.settled], ["A", true]);
});
test("a proven idea that then closes past its kill line is dead, and all ideas dead asks for one alert for both cards", t => {
  const {all, send, show} = setup(t);
  send(ideas([DOWN]));
  const swing = [...upTo(all, ms("2026-12-23 07:00")), ...candles([P(7383, "2026-12-23 06:50"), P(7340, "2026-12-23 08:00"), P(7420, "2026-12-23 11:00")], {}).filter(b => b.time * 1000 > ms("2026-12-23 06:50"))];
  assert.equal(show(ms("2026-12-23 08:02"), swing).cards.micro.provenByPrice.rank, 1);
  const p = show(ms("2026-12-23 11:12"), swing);
  assert.deepEqual([p.cards.micro.status, p.cards.micro.ideas.list[0].state, p.cards.micro.ideas.allDead], ["BROKEN", "DEAD", true]);
  assert.ok(p.cards.micro.ideas.list[0].provenAtUtc);
  assert.deepEqual(p.alertsNeeded.map(a => a.kind), ["ALL_IDEAS_DEAD"], "one, not two");
  assert.match(send(ideas([DOWN]), ms("2026-12-23 11:12"), swing).reasons.join(), /already (broken|an idea and died)/);
});
test("an idea that died does not come back under another name for the same points; Brian may still say it", t => {
  const {all, send, show} = setup(t), alone = ({counts, boxes, ...i}, o = {}) => ({...i, counts: {micro: {...counts.micro, ...o}}, boxes: {micro: boxes.micro}}), only = {replaces: {micro: FORCE.micro}};
  assert.equal(send(ideas([alone(STILL)], only)).reasons, undefined);
  const fell = [...upTo(all, ms("2026-12-23 07:00")), ...candles([P(7383, "2026-12-23 06:50"), P(7348, "2026-12-23 08:00"), P(7390, "2026-12-23 09:00")], {}).filter(b => b.time * 1000 > ms("2026-12-23 06:50"))], now = ms("2026-12-23 09:12");
  assert.deepEqual(show(now, fell).cards.micro.ideas.list.map(i => i.state), ["DEAD"]);
  const again = alone({...STILL, kill: line(7344.25, "BELOW")}, {correction: "FLAT"});
  assert.match(send(ideas([again], only), now, fell).reasons.join(), /this same count was already an idea and died/);
  assert.equal(send({...ideas([again], only), author: "owner", words: "I still like it", reason: undefined}, now, fell).reasons, undefined);
});
test("after a break the bot cannot slip a plain count past the rule; Brian can pick any idea", t => {
  const {send, show} = setup(t);
  const plain = {author: "bot", reason: "x", status: "CURRENT", replaces: FORCE, counts: {micro: MICRO, submicro: SUB}, boxes: BOXES};
  assert.match(send(plain).reasons.join(), /the count in force is broken\. Send ideas/);
  assert.match(send({...plain, status: "PROVEN"}).reasons.join(), /status must be one of/, "the bot cannot call an idea proven");
  // and the same through the saving module itself, for a caller that skips submitCount
  const {storePath, memoryPath, all} = setup(t), memory = openMemory({file: memoryPath});
  const direct = saveCounts({storePath, basedOn: 1, change: {by: "bot", reason: "x", counts: [{...MICRO, degree: "micro"}, {...SUB, degree: "submicro"}], boxes: BOXES}, bars10m: upTo(all, NOW), barContract: "ESH7", memory, nowMs: NOW});
  assert.match(direct.reasons.join(), /may write up to 3 ideas/);
  const two = setup(t);
  two.send(ideas([STILL, DOWN]));
  const r = two.send({author: "owner", words: "idea 2", status: "CURRENT", replaces: FORCE, pickIdea: 2});
  assert.equal(r.reasons, undefined);
  assert.deepEqual([two.show().cards.micro.status, two.show().cards.micro.madeBy], ["RUNNING", "owner"]);
  void show;
});

test("bot counts that are nearly right are refused, and nothing changes", t => {
  const {send, storePath} = setup(t), wick = /that candle's|not where it (started|ended)/;
  const with_ = (m, s = {}, o = {}) => ideas([{...DOWN, ...o, counts: {micro: {...MICRO, ...m}, submicro: {...SUB, ...s}}}]);
  const pt = (p, o) => ({...p, ...o});
  const cases = [
    ["a tick high", with_({points: [A0, A1, pt(B3, {price: 7406.75})]}, {points: [pt(B3, {price: 7406.75})], lastMove: {...SUB.lastMove, to: pt(B3, {price: 7406.75})}}), wick],
    ["one candle early", with_({points: [A0, A1, pt(B3, {at: "2026-12-23 06:20"})]}), wick],
    ["the older top again", with_({points: [A0, A1, B1]}, {points: [B1], lastMove: {from: A1, to: B1, label: "x"}}), /already broken|not where it ended/],
    ["a wrong turn inside the last move", with_({}, {lastMove: {...SUB.lastMove, inside: [B1, P(7360, "2026-12-22 19:30")]}}), wick],
    ["turns missing inside the last move", with_({}, {lastMove: {...SUB.lastMove, inside: [B1]}}), /right number of turns/],
    ["Submicro belongs to the wrong wave", with_({}, {parent: {degree: "micro", wave: "X"}}), /belongs to Micro wave Y|starts down but Micro wave X goes up/],
    ["Submicro goes the wrong way", with_({}, {direction: "UP"}), /starts up but Micro wave Y goes down|same way/],
    ["five waves inside a Y", with_({}, {pattern: "1-5", lastMove: undefined, abcLookedFor: true}), /counted 1-5 inside Micro wave Y, which has three smaller waves/],
    ["three waves inside the C of a zigzag", ideas([{...DOWN_ZIG, counts: {micro: ZIG, submicro: SUB_C}, boxes: BOXES}]), /counted A-B-C inside Micro wave C, which has five smaller waves \(1-5\) in a zigzag/],
    ["wrong boxes", with_({}, {}, {boxes: {...BOXES, micro: [7350.75, 7335.5, 7316.25, 7291.75, 7281.75, 7260.75]}}), /are not the ones this count gives/],
    ["no boxes sent", with_({}, {}, {boxes: undefined}), /must send the six boxes/],
    ["a diagonal", with_({diagonal: {ownerYes: true, words: "yes", zigzagLegs: true}}), /diagonal/],
    ["no time", with_({points: [A0, A1, pt(B3, {at: "2026-12-23"})]}), /time is missing/],
    ["the December contract by mistake", with_({points: [A0, A1, pt(B3, {contract: "ESZ6"})]}), /7406\.50 ESZ6, which is 7470\.25 ESH7/],
    ["prove line already passed", ideas([{...DOWN, prove: line(7390, "BELOW")}]), /already closed/],
    ["lines the wrong way round", ideas([{...DOWN, prove: line(7353.75, "BELOW"), kill: line(7344.25, "BELOW")}]), /cross/],
    ["no kill line", ideas([{...DOWN, kill: undefined}]), /no usable kill line/],
    ["one good idea and one bad", ideas([DOWN, {...STILL, boxes: undefined}]), /idea 2: /],
    ["four ideas", ideas([DOWN, DOWN, STILL, STILL]), /1 to 3 ideas/],
    ["ideas for different cards", ideas([DOWN, {...STILL, counts: {micro: STILL.counts.micro}}]), /same cards/],
    ["no reason", ideas([DOWN], {reason: " "}), /did not say why/],
    ["an old look at the cards", ideas([DOWN], {replaces: {...FORCE, micro: "micro-20261222b"}}), /count in force is micro-20261222c/],
    ["a Minute count", {author: "bot", reason: "x", status: "CURRENT", replaces: {minute: "minute-20261222"}, counts: {minute: MICRO}}, /only Brian counts Minute/],
    ["bad author", ideas([DOWN], {author: "Bot"}), /who made it/], ["bad status", ideas([DOWN], {status: "proven"}), /status must be/], ["nothing", null, /no submission/], ["junk", {author: "bot", status: "NOT_PROVEN", ideas: [null]}, /names no card/],
  ];
  for (const [name, s, why] of cases) {
    const r = send(s);
    assert.equal(r.accepted, false, name);
    assert.match(r.reasons.join(" | "), why, name);
    assert.equal(readCounts({storePath}).revision, 1, name);
  }
});
test("a candle missing since the first new point: a bot count is refused, Brian's goes in and says what was not checked", t => {
  const {all, send} = setup(t), hole = all.filter(b => b.time * 1000 !== ms("2026-12-23 06:40"));
  assert.match(send(ideas([DOWN]), NOW, hole).reasons.join(), /1 candle is missing/);
  assert.equal(send(owner(), NOW, hole).accepted, true);
  const {send: send2} = setup(t), late = all.filter(b => b.time * 1000 > ms("2026-12-23 06:30")), r = send2(owner(), NOW, late);
  assert.equal(r.accepted, true);
  assert.match(r.notChecked.join(), /7406\.50/);
});
test("candles in the wrong contract: nobody can save", t => {
  const {send} = setup(t);
  assert.match(send(owner(), NOW, undefined, {barContract: "ESZ6"}).reasons.join(), /cannot be checked/);
});

test("Brian wins: the bot may carry his count on, not change it; it may never blank a card", t => {
  const {send, show} = setup(t);
  send(owner());
  const c = show().cards, force = {micro: c.micro.countId, submicro: c.submicro.countId};
  const bot = (counts, boxes) => ({author: "bot", reason: "x", status: "CURRENT", replaces: Object.fromEntries(Object.keys(counts).map(d => [d, force[d]])), counts, boxes});
  const now = ms("2026-12-23 06:55");
  assert.match(send(bot({submicro: {pattern: "A-B-C", direction: "UP", points: [A1, B1, B2], parent: {degree: "micro", wave: "B"}}}, {submicro: STILL.boxes.submicro}), now).reasons.join(), /Only Brian can change it/);
  assert.match(send(bot({submicro: {blank: true}}), now).reasons.join(), /cannot take a count off/);
  // wave A ended at the 06:40 low: the same points and one more. B boxes: 25.75 points back up from 7380.75
  const on = {...SUB_C, correction: "ZIGZAG", points: [B3, P(7380.75, "2026-12-23 06:40")]}, r = send(bot({submicro: on}, {submicro: [7386.75, 7390.5, 7393.75, 7396.75, 7401, 7406.5]}), now);
  assert.equal(r.reasons, undefined);
  assert.deepEqual([show(now).cards.submicro.wave, show(now).cards.submicro.madeBy, show(now).cards.micro.madeBy], ["B", "bot", "owner"]);
});

test("undo: one step back for both cards at once; it never revives a broken count; the bot cannot undo Brian", t => {
  const {all, send, show, storePath, memoryPath, count} = setup(t);
  send(owner());
  const undo = o => undoLastCount({storePath, by: "owner", words: "undo that", bars10m: upTo(all, NOW + 60000), barContract: "ESH7", memory: openMemory({file: memoryPath}), nowMs: NOW + 60000, ...o});
  assert.match(undo().reasons.join(), /already broken/, "the count before it broke at 06:20");
  assert.match(undo({by: "bot", reason: "x"}).reasons.join(), /cannot undo Brian/);
  assert.equal(count().revision, 2);
  const c = show(NOW).cards, r = send(owner({words: "wave A ended", replaces: {submicro: c.submicro.countId}, counts: {submicro: {...SUB_C, points: [B3, P(7380.75, "2026-12-23 06:40")]}}}), NOW + 60000);
  assert.equal(r.reasons, undefined);
  const back = undo({nowMs: NOW + 120000});
  assert.equal(back.reasons, undefined);
  assert.equal(show(NOW + 120000).cards.submicro.wave, "A");
  const h = count().document.history;
  assert.deepEqual(h.map(x => x.action), ["START", "SAVE", "SAVE", "UNDO"]);
  assert.deepEqual([h[1].words, h[1].changes[0].oldCount, h[1].by], ["iam liking idea 2", "micro-20261222c", "owner"], "who, why, old and new are kept");
});

test("saved counts: a deploy, a restart, a lost file or a full disk never brings older counts back", t => {
  const {send, show, storePath, memoryPath, dir} = setup(t);
  send(owner());
  forgetProcessMemory(); // restart, with a newer seed in the repo
  const seed = path.join(dir, "seed.json"), doc = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8"));
  fs.writeFileSync(seed, JSON.stringify({...doc, about: "a newer deploy"}));
  assert.equal(show(NOW, undefined, {countFile: seed}).cards.micro.wrongIf.price, 7406.5);
  fs.writeFileSync(storePath, "{half");
  assert.deepEqual([show().counts.source, show().cards.micro.wrongIf.price], ["STORE_BACKUP", 7406.5]);
  fs.rmSync(storePath); fs.rmSync(`${storePath}.bak`);
  const gone = show();
  assert.equal(gone.alertsNeeded.length, 6);
  assert.match(gone.counts.error, /saved counts are gone/);
  const two = setup(t), full = {...fs, writeSync: () => { throw Object.assign(new Error("no space"), {code: "ENOSPC"}); }};
  assert.match(two.send(owner(), NOW, undefined, {io: full}).reasons.join(), /ENOSPC/);
  assert.deepEqual(fs.readdirSync(two.dir).filter(f => /tmp|lock/.test(f)), [], "no half file and no lock left behind");
  assert.match(two.send(owner(), NOW, undefined, {storePath: null}).reasons.join(), /no disk/);
  void memoryPath;
});
test("two saves at once: one goes in, the other is told to look again; a stuck lock clears itself", t => {
  const {send, storePath} = setup(t);
  fs.writeFileSync(`${storePath}.lock`, "");
  assert.match(send(owner()).reasons.join(), /another save is running/);
  fs.utimesSync(`${storePath}.lock`, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  assert.equal(send(owner()).accepted, true);
  assert.match(send(owner(), NOW + 60000).reasons.join(), /the count in force is micro-r2/);
});
test("Micro breaking takes the Submicro count inside it along, and a Micro recount alone does not revive it", t => {
  const {send, show, all} = setup(t);
  // Submicro moved on inside Micro C, so its own line is not Micro's
  send(owner()); const c = show().cards;
  const now = ms("2026-12-23 06:55"), bars = [...upTo(all, ms("2026-12-23 07:00")), ...candles([P(7383, "2026-12-23 06:50"), P(7412, "2026-12-23 08:00"), P(7390, "2026-12-23 09:00")], {}).slice(1)];
  // Submicro moved on to B up, whose own line is below; then a close above 7406.50 breaks Micro only
  assert.equal(send(owner({replaces: {submicro: c.submicro.countId}, counts: {submicro: {...SUB_C, points: [B3, P(7380.75, "2026-12-23 06:40")]}}}), now, bars).reasons, undefined);
  const p = show(ms("2026-12-23 09:12"), bars);
  assert.deepEqual([p.cards.micro.status, p.cards.micro.broken.price, p.cards.submicro.status, p.cards.submicro.settled], ["BROKEN", 7406.5, "BROKEN", false]);
  assert.match(p.cards.submicro.text, /went with Micro, the bigger wave, which broke/);
  const again = {pattern: "A-B-C", direction: "DOWN", points: [A0, A1, P(7412, "2026-12-23 08:00")], parent: {degree: "minute", wave: "2"}};
  assert.equal(send(owner({replaces: {micro: p.cards.micro.countId}, counts: {micro: again}}), ms("2026-12-23 09:15"), bars).reasons, undefined);
  const q = show(ms("2026-12-23 09:15"), bars);
  assert.deepEqual([q.cards.micro.status, q.cards.submicro.settled], ["RUNNING", false]);
});
test("a finished wave 5 that makes wave 3 the shortest is refused on size alone", async () => {
  const {shortestProblem, wavesOf} = await import("../logic/engine22/cards/waveRules.js");
  const pts = [1000, 1060, 1030, 1070, 1062, 1112].map((price, i) => ({price, ms: i}));
  assert.match(shortestProblem(wavesOf({pattern: "1-5", direction: "UP", points: pts})).text, /wave 3 is the shortest/);
  assert.equal(shortestProblem(wavesOf({pattern: "1-5", direction: "UP", points: pts.slice(0, 5)})), null);
});

// Gaps found on a second look at the bot's checks (12/23).
test("a bot Micro wave end needs the finished Submicro waves inside it (rule 12)", t => {
  const {send, storePath} = setup(t);
  const no = [
    ["Micro alone", ideas([{...DOWN, counts: {micro: MICRO}, boxes: {micro: BOXES.micro}}]), /does not show the three smaller waves .* inside it/],
    ["no turns given", ideas([{...DOWN, counts: {micro: MICRO, submicro: {...SUB, lastMove: {...SUB.lastMove, inside: undefined, finished: undefined}}}}]), /turns inside the last move are missing/],
    ["a different move", ideas([{...DOWN, counts: {micro: MICRO, submicro: {...SUB, lastMove: {from: B2, to: B3, label: "x", finished: "A-B-C", inside: [P(7390, "2026-12-23 01:00"), P(7380, "2026-12-23 02:00")]}}}}]), /does not show the three smaller waves .* inside it/],
  ];
  for (const [name, s, why] of no) { const r = send(s); assert.equal(r.accepted, false, name); assert.match(r.reasons.join(" | "), why, name); }
  assert.equal(readCounts({storePath}).revision, 1);
  assert.equal(send(owner({replaces: {micro: FORCE.micro}, counts: {micro: ABC}})).accepted, true, "Brian may");
});
test("the bot cannot swap its ideas while one is still open; Brian can", t => {
  const {send} = setup(t), now = NOW + 60000, moved = {...DOWN, prove: line(7384, "BELOW")};
  assert.equal(send(ideas([STILL, DOWN])).accepted, true);
  assert.match(send(ideas([moved]), now).reasons.join(), /idea 1 is still open/);
  const r = send(ideas([DOWN]), now + 60000); assert.equal(r.accepted, false);
  assert.equal(send({author: "owner", words: "try this", status: "NOT_PROVEN", replaces: FORCE, ideas: [moved]}, now).reasons, undefined);
});
test("three counts in a row: 7398.75 breaks, 7406.50 breaks on the 07:40 close 7408.50, then Micro B is still up with a box past the bigger wave's limit", t => {
  const {send, show} = setup(t);
  const bars = [...candles([A0, A1, B1, B2, P(7397.75, "2026-12-23 06:10"), B3, P(7366.5, "2026-12-23 07:30"), P(7413.75, "2026-12-23 07:40")],
    {"2026-12-23 06:20": {high: 7402.5, low: 7393.25, close: 7400.25}, "2026-12-23 06:30": {high: 7406.5, low: 7390.25, close: 7392}, "2026-12-23 07:40": {high: 7413.75, low: 7385, close: 7408.5}})];
  assert.equal(send(owner(), NOW, bars).reasons, undefined);
  const at = ms("2026-12-23 07:52"), broke = show(at, bars).cards;
  for (const d of ["micro", "submicro"]) assert.deepEqual([broke[d].status, broke[d].broken.close, broke[d].broken.price], ["BROKEN", 7408.5, 7406.5]);
  const up = STILL.counts;
  const r = send(owner({words: "Yes, you are correct. Price ran to 7413.", saidAz: "2026-12-23 07:59", replaces: {micro: broke.micro.countId, submicro: broke.submicro.countId}, counts: up}), at, bars);
  assert.equal(r.reasons, undefined);
  const c = show(at, bars).cards;
  assert.deepEqual([c.micro.wave, c.micro.direction, c.micro.wrongIf.price, c.submicro.wave, c.submicro.direction, c.submicro.wrongIf.price], ["B", "UP", 7344.25, "C", "UP", 7353.75]);
  assert.deepEqual([prices(c.micro), prices(c.submicro)], [STILL.boxes.micro, STILL.boxes.submicro]);
  assert.deepEqual(c.submicro.levels.map(l => l.notAllowed), [false, false, false, false, false, true]);
  assert.match(c.submicro.text, /7442\.00 {2}NOT ALLOWED, past the start of wave A \(zigzag\), the limit of Micro wave B/);
  assert.deepEqual([c.micro.settled, c.submicro.settled], [true, true]);
});

// Fixes after the independent review (12/23).
test("a price another card already knows is still new here: a new Micro wave end gets every check", t => {
  const {send, storePath} = setup(t);
  // Brian's Submicro count names 7406.50 as the end of its last move, without the turns inside it.
  assert.equal(send(owner({replaces: {submicro: FORCE.submicro}, counts: {submicro: {...SUB_C, lastMove: {from: A1, to: B3, label: "the move up"}}}})).accepted, true);
  const r = send(ideas([{...DOWN, counts: {micro: MICRO}, boxes: {micro: BOXES.micro}}], {replaces: {micro: FORCE.micro}}), NOW + 60000);
  assert.match(r.reasons?.join() ?? "accepted", /does not show the three smaller waves .* inside it/);
  assert.equal(readCounts({storePath}).revision, 2);
});
test("known means the same job too: an old possible end is new when it is called the real end", async () => {
  const {knownPoints} = await import("../logic/engine22/cards/countPoints.js");
  const known = knownPoints([{...ABC, degree: "micro", points: [A0, A1], possibleEnd: B3}, {...SUB_C, degree: "submicro"}], "micro");
  assert.deepEqual([known(A1, "end of leg 1 bottom"), known(B3, "possible end of leg 2 top"), known(B3, "end of leg 2 top"), known(B3, "start of leg 1 top"), known(B2, "last move turn 2 of 2 bottom")], [true, true, false, false, false]);
});
const LOW = P(7380.75, "2026-12-23 06:40"), B_BOXES = [7386.75, 7390.5, 7393.75, 7396.75, 7401, 7406.5];
/** Brian's count goes in, then the bot sends counts for the cards named. */
function afterBrian(t, first = owner()) {
  const s = setup(t); assert.equal(s.send(first).reasons, undefined);
  const now = ms("2026-12-23 06:55"), bot = (counts, boxes, at = now) => { const c = s.show(at).cards;
    return s.send({author: "bot", reason: "x", status: "CURRENT", replaces: Object.fromEntries(Object.keys(counts).map(d => [d, c[d].countId])), counts, boxes}, at); };
  return {...s, now, bot, inForce: (d, at = now + 600000) => s.show(at).cards[d]};
}
test("the bot cannot take Brian's count over by sending it again, and his points stay his after the bot took it further", t => {
  const {bot, now, count} = afterBrian(t);
  assert.match(bot({submicro: SUB_C}, {submicro: BOXES.submicro}).reasons?.join() ?? "accepted", /same count again, it changes nothing/);
  assert.match(bot({micro: ABC, submicro: SUB_C}, BOXES).reasons?.join() ?? "accepted", /changes nothing/);
  assert.equal(bot({submicro: {...SUB_C, correction: "ZIGZAG", points: [B3, LOW]}}, {submicro: B_BOXES}).reasons, undefined);
  assert.deepEqual(count().document.counts.at(-1).brianPart, {points: 1, correction: null});
  // The start is Brian's point, also now that the count in force carries the bot's name.
  const other = {pattern: "A-B-C", direction: "UP", points: [A1, B1, B2], parent: {degree: "micro", wave: "B"}};
  assert.match(bot({submicro: other}, {submicro: STILL.boxes.submicro}, now + 60000).reasons.join(), /Only Brian can change it/);
  // The wave end the bot added is its own: it may take that back, and Brian's mark is still there.
  assert.equal(bot({submicro: SUB_C}, {submicro: BOXES.submicro}, now + 120000).reasons, undefined);
  assert.deepEqual(count().document.counts.at(-1).brianPart, {points: 1, correction: null});
});
test("the bot cannot loosen how Brian's count is read: type, bigger wave, last move, possible end", t => {
  const no = /Only Brian can change it/, on = {...SUB_C, correction: "ZIGZAG", points: [B3, LOW]};
  {
    const {bot} = afterBrian(t, owner({counts: {micro: {...ABC, correction: "ZIGZAG"}, submicro: SUB_C}}));
    assert.match(bot({micro: {...ABC, correction: "FLAT"}}, {micro: BOXES.micro}).reasons?.join() ?? "accepted", /a flat needs at least 90%/);
    assert.match(bot({micro: ABC}, {micro: BOXES.micro}).reasons?.join() ?? "accepted", no, "leaving the type out is a flat");
    assert.match(bot({micro: {...ABC, points: [...ABC.points, LOW], correction: "FLAT"}}, {micro: []}).reasons?.join() ?? "accepted", /a flat needs at least 90%/);
  }
  const {bot} = afterBrian(t);
  assert.match(bot({submicro: {...SUB_C, possibleEnd: LOW}}, {submicro: BOXES.submicro}).reasons?.join() ?? "accepted", no);
  assert.match(bot({submicro: {...on, lastMove: undefined}}, {submicro: B_BOXES}).reasons?.join() ?? "accepted", no);
  assert.match(bot({submicro: {...on, parent: null}}, {submicro: B_BOXES}).reasons?.join() ?? "accepted", no);
  assert.equal(bot({submicro: on}, {submicro: B_BOXES}).reasons, undefined);
});
test("the bot may take Brian's count further when he left the turns of the last move out", t => {
  const bare = {...SUB_C, lastMove: {from: A1, to: B3, label: "the move up"}}, {bot} = afterBrian(t, owner({counts: {micro: ABC, submicro: bare}}));
  assert.equal(bot({submicro: {...bare, correction: "ZIGZAG", points: [B3, LOW]}}, {submicro: B_BOXES}).reasons, undefined);
});
test("the starting counts use the Primary wave 1 top Brian confirmed (the owner file says which), and no known time is missing", () => {
  const anchors = JSON.parse(fs.readFileSync(new URL("../data/engine22/owner-anchors.json", import.meta.url), "utf8")), all = v => (v && typeof v === "object" ? [v, ...Object.values(v).flatMap(all)] : []);
  const top = all(anchors).find(a => a.sourceId === "OWNER_20261129_PRIMARY_REF_4807").price, {counts} = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8"));
  assert.deepEqual(counts.filter(c => c.degree === "primary").map(c => c.points[1].price), [top, top]);
  assert.equal(counts.find(c => c.id === "submicro-20261217").lastMove.from.at, "2026-12-17 06:50");
});
test("a submission may only hold what belongs there, and not more than it needs", t => {
  const {send, storePath} = setup(t), micro = o => ideas([{...DOWN, counts: {...DOWN.counts, micro: {...MICRO, ...o}}}]);
  const cases = [
    ["a mark that says Brian counted it", micro({brianPart: {points: 3}}), /does not belong there: brianPart/],
    ["a permission slipped in", micro({permission: "GO"}), /does not belong there: permission/],
    ["a field on a point", micro({points: [A0, A1, {...B3, wick: true}]}), /does not belong there: wick/],
    ["a field on a line", ideas([{...DOWN, prove: {...DOWN.prove, touch: true}}]), /does not belong there: touch/],
    ["a field on the submission", ideas([DOWN], {live: true}), /does not belong there: live/],
    ["a very long name", ideas([{...DOWN, name: "x".repeat(400)}]), /longer than 300 characters/],
    ["a name that is not a text", ideas([{...DOWN, name: {a: 1}}]), /is not a text/],
    ["a huge submission", ideas([DOWN], {reason: "x".repeat(50000)}), /too big/],
    ["words of Brian's from the bot", ideas([DOWN], {words: "yes do it"}), /cannot send words of Brian's/],
    ["a last move without a name", ideas([{...DOWN, counts: {micro: MICRO, submicro: {...SUB, lastMove: {...SUB.lastMove, label: undefined}}}}]), /the move wave A is measured on has no name/],
  ];
  for (const [name, s, why] of cases) { const r = send(s); assert.match(r.reasons?.join(" | ") ?? "accepted", why, name); assert.equal(readCounts({storePath}).revision, 1, name); }
});
test("a contract change goes in through the same door, from Brian only; the same boxes in the new contract", t => {
  const {send, show, all, count} = setup(t), roll = {from: "ESH7", to: "ESM7", points: 60.25, feedSwitchUtc: "2026-12-23T14:30:00Z"}; // 07:30 AZ
  assert.equal(send(owner()).reasons, undefined);
  const change = o => ({author: "owner", words: "roll to June", status: "CURRENT", roll, ...o}), at = NOW + 60000;
  assert.match(send(change({author: "bot", words: undefined, reason: "x"}), at).reasons.join(), /only Brian approves a contract change/);
  assert.match(send(change({counts: {micro: ABC}}), at).reasons.join(), /on its own/);
  assert.match(send(change({roll: {...roll, from: "ESU7"}}), at).reasons.join(), /does not follow the one before it/);
  assert.match(send(change({roll: {...roll, points: 60.1}}), at).reasons.join(), /quarter points/);
  assert.match(send(change({roll: {...roll, feedSwitchUtc: "soon"}}), at).reasons.join(), /no switch time/);
  const r = send(change(), at);
  assert.equal(r.reasons, undefined);
  assert.deepEqual([r.cards.micro.length > 0, prices(r.pack.cards.micro)], [true, BOXES.micro], "nothing moves before the switch");
  assert.deepEqual([count().document.rolls.at(-1).approvedBy, count().document.rolls.at(-1).approvedOn, count().document.history.at(-1).words], ["owner", "2026-12-23", "roll to June"]);
  const later = ms("2026-12-23 08:02"), june = all.map(b => (b.time * 1000 < ms("2026-12-23 07:30") ? b : {...b, open: b.open + 60.25, high: b.high + 60.25, low: b.low + 60.25, close: b.close + 60.25}));
  const c = show(later, june, {barContract: "ESM7"}).cards;
  for (const d of ["micro", "submicro"]) assert.deepEqual([prices(c[d]), c[d].wrongIf.price, c[d].status], [BOXES[d].map(p => p + 60.25), 7466.75, "RUNNING"]);
});
test("rule 22: the lines of a bot idea sit on the high or low of a finished swing that still stands; Brian's are only remarked on", t => {
  const {send, storePath} = setup(t), not = /line .* is not the (high|low) of a finished swing that price has not closed past/;
  const cases = [
    ["a price near the last one, no swing there", {prove: line(7384, "BELOW")}, NOW, /proven-if line 7384\.00 is not the low/],
    ["a tick off the real low", {prove: line(7353.5, "BELOW")}, NOW, /proven-if line 7353\.50 is not the low/],
    ["a dead-if line that is no swing", {kill: line(7407, "ABOVE")}, NOW, /dead-if line 7407\.00 is not the high/],
    ["a swing price already closed past", {kill: line(7398.75, "ABOVE")}, NOW, not],
    ["7406.50 before the candle after it finished", {}, ms("2026-12-23 06:42"), /dead-if line 7406\.50 is not the high/],
    ["a contract that is not on file", {kill: {...DOWN.kill, contract: "ESH9"}}, NOW, /its kill line names the contract ESH9, which is not on file; the cards are ESH7/],
    ["no contract", {prove: {...DOWN.prove, contract: undefined}}, NOW, /its prove line names the contract \(none\)/],
  ];
  for (const [name, o, at, why] of cases) { const r = send(ideas([{...DOWN, ...o}]), at); assert.match(r.reasons?.join(" | ") ?? "accepted", why, name); assert.equal(readCounts({storePath}).revision, 1, name); }
  const his = send({author: "owner", words: "try this", status: "NOT_PROVEN", replaces: FORCE, ideas: [{...DOWN, prove: line(7384, "BELOW")}]});
  assert.equal(his.reasons, undefined);
  assert.match(his.lookAgain.join(), /idea 1: its proven-if line 7384\.00 is not the low/);
  const two = setup(t);
  assert.equal(two.send(ideas([STILL, DOWN])).reasons, undefined, "7406.50 and 7353.75 are both real swings");
});
test("the bot must say zigzag or flat where it decides how far wave B may go; Brian's count without it keeps the flat limit and says so", t => {
  const {send, show} = setup(t), untyped = {...STILL.counts.micro, correction: undefined}, must = /Micro: it must say ZIGZAG or FLAT/;
  assert.match(send(ideas([{...STILL, counts: {...STILL.counts, micro: untyped}}])).reasons?.join() ?? "accepted", must);
  assert.match(send(ideas([{...DOWN, counts: {micro: ABC, submicro: SUB_C}}])).reasons?.join() ?? "accepted", must, "the type also says how many small waves are inside A and C");
  assert.equal(send(ideas([DOWN])).reasons, undefined, "a W-X-Y says it by its name");
  const r = send(owner({counts: {...STILL.counts, micro: untyped}}), NOW + 60000);
  assert.equal(r.reasons, undefined);
  const c = show(NOW + 60000).cards.micro;
  assert.equal(c.limit.price, 7490.25, "1.618 x 90.25 up from 7344.25");
  assert.match(c.text, /Zigzag or flat is not said: wave B may go as far as a flat, 1\.618 x wave A\./);
});
test("an idea may name a possible end; and Micro alone can be proven, with the Submicro count inside the old one gone", t => {
  const {all, send, show} = setup(t), drop = dropTo7340(all);
  const r = send(owner({status: "NOT_PROVEN", counts: undefined, replaces: {micro: FORCE.micro}, ideas: [{...DOWN, counts: {micro: {...MICRO, possibleEnd: LOW}}, boxes: undefined}]}));
  assert.equal(r.reasons, undefined);
  assert.equal(show(NOW + 60000).cards.micro.possibleEnd.price, 7380.75);
  const c = show(ms("2026-12-23 08:02"), drop).cards;
  assert.deepEqual([c.micro.status, c.micro.settled, c.micro.madeBy, c.micro.possibleEnd.passed], ["RUNNING", true, "owner", true]);
  assert.deepEqual([c.submicro.status, c.submicro.settled], ["BROKEN", false]);
});
