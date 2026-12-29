// Engine 22 card builder: the card builder rule sheet, rules 1 to 18, on made-up counts (and Brian's own examples where he gave numbers).
// Each test names its rule and includes the case that breaks it. No network, no live files changed. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {countKey} from "../logic/engine22/cards/analyseCount.js";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";
import {boxPrice, ratiosFor} from "../logic/engine22/cards/fibs.js";
import {replayMemory} from "../logic/engine22/cards/cardMemory.js";
import {validateFile, countInForce} from "../logic/engine22/cards/countFile.js";
import {contractAt, convertPrice} from "../logic/engine22/cards/priceFrame.js";
import {parseZones, zoneMatch} from "../logic/engine22/cards/zones.js";
import {legacyPacks} from "../logic/engine22/cards/legacyShapes.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readMicroCard} from "../logic/engine3/v8/ai/microCard.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";

const T0 = Date.parse("2027-01-12T15:00:00Z"); // a Tuesday, 08:00 Arizona, market open
const CANDLE = 600000, az = ms => new Date(ms - 7 * 3600000).toISOString().slice(0, 16).replace("T", " "), at = n => az(T0 + n * CANDLE);
const P = (price, n, contract = "BBB1") => ({price, contract, at: n === null ? null : at(n)});
const ROLLS = [{from: "AAA1", to: "BBB1", points: 50, feedSwitchUtc: "2027-01-01T23:00:00Z", approvedBy: "owner"}];
const file = (counts, extra = {}) => ({schema: "engine22.waveCounts.v1", rolls: ROLLS, priceRange: {min: 100, max: 90000}, counts, ideas: [], ...extra});
const C = (degree, o = {}) => ({id: `${degree}-1`, degree, madeBy: "owner", words: "test words", publishFromUtc: new Date(T0 + 30 * CANDLE).toISOString(), pattern: "1-5", direction: "UP", parent: null, ...o});
// candles: [low, high, close] from slot n; flat candles fill the slots in between so no candle is missing
const bars = (from, to, base, special = {}) => { const out = []; for (let n = from; n <= to; n++) { const s = special[n] ?? [base - 1, base + 1, base]; out.push({time: (T0 + n * CANDLE) / 1000, open: s[2], low: s[0], high: s[1], close: s[2]}); } return out; };
const build = (doc, b, n = 60, o = {}) => buildWaveCards({document: doc, bars10m: b, barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 60000, zonesText: "NEG 100.00-101.00", ...o});
const prices = c => c.levels.map(l => l.price);
// W1 1000 -> 1100, W2 1050, W3 1250, W4 1200
const UP = [P(1000, 0), P(1100, 5), P(1050, 10), P(1250, 15), P(1200, 20)];
const upTo = n => UP.slice(0, n);
const mirror = pts => pts.map(p => ({...p, price: 3000 - p.price}));

test("rule 1: one builder writes all six cards, in order, and a size with no count is blank, not a problem", () => {
  const p = build(file([C("minute", {points: upTo(2)})]), bars(5, 60, 1080));
  assert.deepEqual(Object.keys(p.cards).sort(), ["intermediate", "micro", "minor", "minute", "primary", "submicro"]);
  assert.deepEqual(p.degreeOrder, ["primary", "intermediate", "minor", "minute", "micro", "submicro"]);
  assert.equal(p.cards.primary.status, "NO_COUNT");
  assert.equal(p.cards.primary.alertNeeded, undefined);
  assert.equal(p.cards.minute.status, "RUNNING");
});

test("rule 2: wave 2 past the wave 1 start: a close breaks it, a wick is a warning, missing candles are never called good", () => {
  const pts = [P(1000, 0), P(1100, 5), P(995, 10)];
  const bad = build(file([C("minute", {points: pts})]), bars(0, 60, 1050, {9: [996, 1001, 998], 10: [995, 1010, 1005]}));
  assert.equal(bad.cards.minute.problem.text, "Problem: wave 2 went past the start of wave 1");
  const wick = build(file([C("minute", {points: pts})]), bars(0, 60, 1050, {10: [995, 1010, 1005]}));
  assert.equal(wick.cards.minute.status, "RUNNING");
  assert.match(wick.cards.minute.text, /Wave 2 wicked past the start of wave 1 1000\.00; no 10-minute close past it/);
  const blind = build(file([C("minute", {points: pts})]), bars(8, 60, 1050, {10: [995, 1010, 1005]}));
  assert.match(blind.cards.minute.problem.text, /candles to check the close are missing/);
});
test("rule 2: wave 4 inside wave 1: a close is a problem, a wick is a warning, up and down", () => {
  const pts = [...upTo(4), P(1095, 20)], s = c => ({20: [1095, 1130, c], 15: [1200, 1250, 1240]});
  for (const flip of [false, true]) {
    const b = c => bars(10, 60, 1150, s(c)).map(x => (flip ? {...x, low: 3000 - x.high, high: 3000 - x.low, close: 3000 - x.close} : x));
    const doc = file([C("minute", {points: flip ? mirror(pts) : pts, direction: flip ? "DOWN" : "UP"})]);
    assert.equal(build(doc, b(1098)).cards.minute.problem.text, "Problem: wave 4 closed inside wave 1");
    assert.equal(build(doc, b(1105)).cards.minute.status, "RUNNING");
    assert.equal(build(doc, b(1100)).cards.minute.status, "RUNNING", "a close exactly on the line does not break it");
  }
});
test("rule 2: wave 3 the shortest is caught as a line for wave 5; a wave 3 as long as wave 1 sets no line", () => {
  const pts = [P(1000, 0), P(1100, 5), P(1050, 10), P(1130, 15), P(1105, 20)]; // W3 80 < W1 100: W5 may not pass 1185
  const c = build(file([C("minute", {points: pts})]), bars(15, 60, 1120)).cards.minute;
  assert.equal(c.limit.price, 1185);
  assert.equal(c.limit.side, "ABOVE");
  assert.equal(build(file([C("minute", {points: pts})]), bars(15, 60, 1120, {40: [1170, 1190, 1186]})).cards.minute.status, "BROKEN");
  assert.equal(build(file([C("minute", {points: pts})]), bars(15, 60, 1120, {40: [1170, 1190, 1180]})).cards.minute.status, "RUNNING");
  assert.equal(build(file([C("minute", {points: UP})]), bars(15, 60, 1210)).cards.minute.limit, null);
  const done = build(file([C("minute", {points: [...pts, P(1190, 25)]})]), bars(15, 60, 1170, {25: [1180, 1190, 1188]}));
  assert.equal(done.cards.minute.problem.text, "Problem: wave 3 is the shortest");
});
test("rule 2: a zigzag B stops at the A start, a flat B at 1.618 x A", () => {
  const abc = correction => file([C("micro", {pattern: "A-B-C", direction: "DOWN", correction, points: [P(1200, 0), P(1100, 5)]})]);
  assert.equal(build(abc("ZIGZAG"), bars(5, 60, 1150)).cards.micro.limit.price, 1200);
  assert.equal(build(abc("FLAT"), bars(5, 60, 1150)).cards.micro.limit.price, 1261.75);
  const past = bars(5, 60, 1150, {40: [1190, 1210, 1205]});
  assert.equal(build(abc("ZIGZAG"), past).cards.micro.status, "BROKEN");
  assert.equal(build(abc("FLAT"), past).cards.micro.status, "RUNNING");
});
test("rule 2: a diagonal needs every check and Brian's yes", () => {
  const pts = [P(1000, 0), P(1100, 5), P(1030, 10), P(1120, 15), P(1080, 20)], b = bars(10, 60, 1090, {20: [1080, 1100, 1085]});
  const yes = {ownerYes: true, words: "yes diagonal", zigzagLegs: true}, card = diagonal => build(file([C("minute", {points: pts, diagonal})]), b).cards.minute;
  assert.equal(card(yes).status, "RUNNING");
  assert.equal(card(null).problem.text, "Problem: wave 4 closed inside wave 1");
  assert.match(card({...yes, ownerYes: false}).problem.detail, /Brian has not said yes/);
  assert.match(card({...yes, zigzagLegs: false}).problem.detail, /zigzags/);
  const wide = build(file([C("minute", {points: [...pts.slice(0, 3), P(1140, 15), P(1080, 20)], diagonal: yes})]), b).cards.minute;
  assert.match(wide.problem.detail, /wave 3 is not shorter than wave 1/);
});

test("rules 3 and 4: the settled ratios, and Submicro / Micro never go past 1.618", () => {
  assert.deepEqual(ratiosFor("submicro", "3"), [0.382, 0.5, 0.618, 1, 1.272, 1.618]);
  assert.deepEqual(ratiosFor("micro", "5"), [0.382, 0.618, 1, 1.272, 1.382, 1.618]);
  assert.deepEqual(ratiosFor("micro", "C"), [0.618, 0.786, 1, 1.272, 1.382, 1.618]);
  for (const d of ["minute", "minor", "intermediate", "primary"]) for (const w of ["3", "5", "C"]) assert.deepEqual(ratiosFor(d, w), [0.618, 1, 1.272, 1.618, 2, 2.618]);
  for (const w of ["2", "4", "A", "B"]) assert.deepEqual(ratiosFor("submicro", w), [0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  for (const d of ["submicro", "micro"]) for (const w of ["2", "3", "4", "5", "A", "B", "C"]) { assert.equal(ratiosFor(d, w).length, 6); assert.ok(Math.max(...ratiosFor(d, w)) <= 1.618); }
  assert.deepEqual(ratiosFor("micro", "1"), []);
});
test("rule 4: Brian's worked example from the locked page, and rounding to 0.25", () => {
  const micro = C("micro", {pattern: "A-B-C", direction: "DOWN", points: [P(7434.5, 0), P(7344.25, 5)]});
  const sub = C("submicro", {pattern: "A-B-C", points: [P(7344.25, 5), P(7386.75, 10), P(7368, 15)], parent: {degree: "micro", wave: "B"}});
  const p = build(file([micro, sub]), bars(5, 60, 7375));
  assert.deepEqual(prices(p.cards.micro), [7365.5, 7378.75, 7389.5, 7400, 7415.25, 7434.5]);
  assert.deepEqual(prices(p.cards.submicro), [7394.25, 7401.5, 7410.5, 7422, 7426.75, 7436.75]);
  assert.equal(boxPrice(100, 1, 0.125), 100.25, "halfway between two ticks rounds up");
});
test("rule 4: waves 3 and 5 use wave 1's size; wave 4 boxes past wave 1 stay visible, marked not allowed", () => {
  const w3 = build(file([C("minute", {points: upTo(3)})]), bars(5, 60, 1060)).cards.minute, w5 = build(file([C("minute", {points: UP})]), bars(5, 60, 1210)).cards.minute;
  assert.equal(w3.levels[1].price, 1150);
  assert.equal(w5.levels[1].price, 1300);
  const w4 = build(file([C("minute", {points: upTo(4)})]), bars(5, 60, 1240)).cards.minute;
  assert.equal(w4.levels.length, 6);
  assert.deepEqual(w4.levels.filter(l => l.notAllowed).map(l => l.ratio), [0.786, 1]);
  assert.ok(w4.levels.filter(l => l.notAllowed).every(l => l.zone === null && l.linesUpWith.length === 0));
  assert.match(w4.text, /NOT ALLOWED, past the end of wave 1/);
});
test("rule 4: a running wave 1 shows no boxes and nothing about the last drop", () => {
  const c = build(file([C("minor", {points: upTo(1)})]), bars(0, 60, 1040)).cards.minor;
  assert.deepEqual(c.levels, []);
  assert.equal(c.wrongIf.price, 1000);
  assert.match(c.text, /No boxes while wave 1 is running/);
  assert.doesNotMatch(c.text, /won back|retrace/i);
});
test("rule 4: wave A is measured on the last finished move and must start where it ended", () => {
  const A = lastMove => build(file([C("submicro", {pattern: "A-B-C", direction: "DOWN", points: [P(1200, 20)], lastMove})]), bars(20, 60, 1190)).cards.submicro;
  assert.deepEqual(prices(A({from: P(1100, 5), to: P(1200, 20), label: "wave 5"})), [1176.5, 1161.75, 1150, 1138.25, 1121.5, 1100]);
  assert.match(A(null).problem.text, /wave A has no finished move/);
  assert.match(A({from: P(1100, 5), to: P(1199, 20), label: "x"}).problem.text, /does not start where/);
  assert.match(A({from: P(1300, 5), to: P(1200, 20), label: "x"}).problem.text, /same way/);
});
test("rule 5: boxes measured on the bigger wave's move are a problem", () => {
  const minute = C("minute", {points: [P(1000, 0), P(1200, 20)]}), micro = from => C("micro", {pattern: "A-B-C", direction: "DOWN", points: [P(1200, 20)], lastMove: {from, to: P(1200, 20), label: "x"}, parent: {degree: "minute", wave: "2"}});
  const same = build(file([minute, micro(P(1000, 0))]), bars(20, 60, 1190)).cards.micro;
  assert.deepEqual([same.status, same.settled], ["RUNNING", true], "Micro does not go off Minute: it is only told");
  assert.match(same.text, /Warning: The boxes are measured on Minute's move, not on Micro's own\. This count stands on its own\./);
  const big = {...minute, id: "big", degree: "micro"}, sub = {...micro(P(1000, 0)), id: "sub", degree: "submicro", parent: {degree: "micro", wave: "2"}};
  assert.match(build(file([big, sub]), bars(20, 60, 1190)).cards.submicro.problem.text, /measured on Micro's move, not on Submicro's own/);
  assert.equal(build(file([minute, micro(P(1100, 10))]), bars(20, 60, 1190)).cards.micro.status, "RUNNING");
});

test("rule 6: a finished candle's wick turns a box green; the start candle and a candle still running do not; green stays", () => {
  const doc = file([C("minute", {points: upTo(2)})]), first = c => c.levels[0]; // first box 1076.50
  assert.equal(first(build(doc, bars(5, 60, 1090, {5: [1070, 1100, 1095]})).cards.minute).touched, false, "start candle");
  const hit = bars(5, 60, 1090, {60: [1076.5, 1091, 1090]});
  assert.equal(first(build(doc, hit, 60).cards.minute).touched, false, "candle still running");
  assert.equal(first(build(doc, hit, 61).cards.minute).touched, true, "wick, closed and settled");
  assert.equal(first(build(doc, bars(5, 60, 1090, {40: [1076.75, 1091, 1090]}), 61).cards.minute).touched, false, "a quarter point short");
  const memory = replayMemory();
  build(doc, bars(5, 40, 1090, {30: [1076, 1091, 1090]}), 41, {memory});
  const later = build(doc, bars(200, 224, 1090), 225, {memory}).cards.minute;
  assert.equal(first(later).touched, true, "still green days later with only a short window of candles");
  assert.equal(later.checkedSince.wholeWave, false, "and it says candles in between were not seen");
});

test("rules 7 and 18: the wrong-if line is the exact start of the wave; a close breaks, a wick warns, on all six cards", () => {
  for (const d of ["primary", "intermediate", "minor", "minute", "micro", "submicro"]) {
    const doc = file([C(d, {points: UP})]), run = s => build(doc, bars(20, 60, 1210, {40: s})).cards[d];
    assert.equal(run([1205, 1211, 1210]).wrongIf.price, 1200);
    assert.equal(run([1195, 1211, 1200]).status, "RUNNING", "close on the line");
    assert.match(run([1195, 1211, 1200]).text, /wicked past the wrong-if line 1200\.00 \(1195\.00\) and closed back\. The count is still good/);
    const b = run([1195, 1211, 1199.75]);
    assert.ok(["BROKEN"].includes(b.status), d);
    assert.deepEqual([b.broken.close, b.broken.price, b.levels.length], [1199.75, 1200, 0]);
  }
});
test("rule 7: price coming back, a new id, a new publish time or a new contract label never revives a broken count", () => {
  const memory = replayMemory(), c = C("submicro", {points: UP});
  assert.equal(build(file([c]), bars(20, 60, 1210, {40: [1195, 1211, 1198]}), 61, {memory}).cards.submicro.status, "BROKEN");
  const again = {...c, id: "submicro-2", publishFromUtc: new Date(T0 + 100 * CANDLE).toISOString(), words: "again"};
  assert.equal(build(file([c, again]), bars(300, 324, 1240), 325, {memory}).cards.submicro.status, "BROKEN", "same count, new id, break candle long gone");
  const relabelled = {...again, points: UP.map(p => ({...p, price: p.price - 50, contract: "AAA1"}))};
  assert.equal(countKey(relabelled, ROLLS), countKey(c, ROLLS));
  assert.equal(build(file([c, relabelled]), bars(300, 324, 1240), 325, {memory}).cards.submicro.status, "BROKEN");
  const nudged = {...again, points: [...upTo(4), P(1200.25, 20)]};
  assert.equal(build(file([c, nudged]), bars(300, 324, 1240), 325, {memory}).cards.submicro.status, "BROKEN", "moving the start a tick does not hide the old close");
  const recount = {...again, points: [...upTo(4), P(1195, 40)]};
  assert.equal(build(file([c, recount]), bars(300, 324, 1240), 325, {memory}).cards.submicro.status, "RUNNING", "a real recount starts clean");
});
test("rule 7: a break is not shown before its candle closed (looking back at an earlier moment)", () => {
  const memory = replayMemory(), doc = file([C("submicro", {points: UP})]), b = bars(20, 60, 1210, {40: [1195, 1211, 1198]});
  build(doc, b, 61, {memory});
  assert.equal(build(doc, b, 39, {memory}).cards.submicro.status, "RUNNING");
});

test("rule 8: who made the count is stored; the bot may only recount Submicro and Micro; Brian's word wins", () => {
  const mine = C("micro", {points: upTo(3)}), bot = o => C("micro", {id: "bot-1", madeBy: "bot", words: undefined, reason: "wave 5 started", points: UP, replaces: "micro-1", publishFromUtc: new Date(T0 + 40 * CANDLE).toISOString(), ...o});
  const p = build(file([mine, bot()]), bars(20, 60, 1210));
  assert.deepEqual([p.cards.micro.madeBy, p.cards.micro.countId], ["bot", "bot-1"]);
  const brian = C("micro", {id: "micro-2", points: upTo(3), publishFromUtc: new Date(T0 + 35 * CANDLE).toISOString()});
  const won = build(file([mine, brian, bot()]), bars(10, 60, 1060)).cards.micro;
  assert.deepEqual([won.countId, won.refusedCounts[0].id], ["micro-2", "bot-1"]);
  const big = build(file([C("minute", {points: upTo(3)}), C("minute", {id: "bot-m", madeBy: "bot", replaces: "minute-1", points: UP, publishFromUtc: new Date(T0 + 40 * CANDLE).toISOString()})]), bars(10, 60, 1060)).cards.minute;
  assert.deepEqual([big.countId, big.refusedCounts[0].reason], ["minute-1", "only Brian counts Minute"]);
  assert.match(build(file([mine, bot({reason: ""})]), bars(20, 60, 1210)).cards.micro.problem.text, /does not say why/);
  assert.match(build(file([C("micro", {points: UP, words: ""})]), bars(20, 60, 1210)).cards.micro.problem.text, /Brian's words/);
  assert.match(build(file([C("micro", {points: UP, madeBy: "x"})]), bars(20, 60, 1210)).cards.micro.problem.text, /who made it/);
});

const idea = (name, pts, prove, kill, o = {}) => ({name, prove: {contract: "BBB1", ...prove}, kill: {contract: "BBB1", ...kill}, count: {pattern: "A-B-C", direction: "DOWN", points: pts, ...o}});
const brokenDoc = (list, degree = "submicro") => file([C(degree, {points: UP})], {ideas: [{id: "set-1", forCount: `${degree}-1`, madeBy: "bot", reason: "test", publishFromUtc: new Date(T0 + 45 * CANDLE).toISOString(), list}]});
const I1 = idea("wave C down is running", [P(1250, 15), P(1200, 20), P(1230, 30)], {price: 1180, side: "BELOW"}, {price: 1225, side: "ABOVE"});
const I2 = idea("still in wave B", [P(1250, 15), P(1195, 40)], {price: 1235, side: "ABOVE"}, {price: 1190, side: "BELOW"});
const BREAK = {40: [1195, 1211, 1198]};
test("rule 8, broken count: the best idea shows as NOT PROVEN with its prove and kill lines; the next one takes over; price proves one", () => {
  const run = (special, n = 60) => build(brokenDoc([I1, I2]), bars(15, 90, 1210, {...BREAK, ...special}), n).cards.submicro;
  const c = run({});
  assert.deepEqual([c.status, c.idea.rank, c.idea.proveLine.price, c.idea.killLine.price, c.wave, c.levels.length], ["NOT_PROVEN", 1, 1180, 1225, "C", 6]);
  assert.match(c.text, /SUBMICRO C DOWN: NOT PROVEN/);
  assert.match(c.text, /Proven if: a 10-minute candle closes below 1180\.00/);
  assert.match(c.text, /Dead if: a 10-minute candle closes above 1225\.00/);
  const second = run({50: [1210, 1230, 1226]});
  assert.deepEqual([second.idea.rank, second.ideas.list[0].state], [2, "DEAD"]);
  const proven = run({50: [1175, 1210, 1179]});
  assert.deepEqual([proven.status, proven.settled, proven.ideas.list[0].state, proven.countId, proven.wave], ["RUNNING", true, "PROVEN", "set-1#1", "C"], "it is the count now, by itself");
  assert.match(proven.text, /Price proved this count: idea 1, 10-minute close 1179\.00 below 1180\.00/);
  const dead = run({50: [1210, 1230, 1226], 52: [1185, 1210, 1189]});
  assert.deepEqual([dead.status, dead.ideas.allDead, dead.levels.length], ["BROKEN", true, 0]);
  assert.equal(run({44: [1170, 1210, 1179]}).idea.state, "OPEN", "a close before the ideas were written does not count");
});
test("rule 8, broken count: no ideas = no boxes; bad ideas are dropped and named; never more than three; not on Minute", () => {
  const none = build(file([C("submicro", {points: UP})]), bars(15, 60, 1210, BREAK)).cards.submicro;
  assert.match(none.text, /COUNT BROKEN[\s\S]*No boxes\. Waiting for the bot's ideas or a new count\./);
  const badWave = idea("bad", [P(1250, 15), P(1260, 20)], {price: 1180, side: "BELOW"}, {price: 1225, side: "ABOVE"});
  const c = build(brokenDoc([badWave, I2]), bars(15, 60, 1210, BREAK)).cards.submicro;
  assert.equal(c.idea.rank, 2);
  assert.match(c.ideas.problems[0], /idea 1: Problem: wave A price is wrong/);
  assert.match(build(brokenDoc([I1, I1, I2, I2]), bars(15, 60, 1210, BREAK)).cards.submicro.ideas.problems[0], /1 to 3 ideas/);
  assert.match(build(brokenDoc([{...I1, prove: {price: 1230, side: "BELOW", contract: "BBB1"}}]), bars(15, 60, 1210, BREAK)).cards.submicro.ideas.problems[0], /lines cross/);
  const minute = build(brokenDoc([I1], "minute"), bars(15, 60, 1210, BREAK)).cards.minute;
  assert.deepEqual([minute.status, minute.ideas], ["BROKEN", undefined]);
  assert.match(minute.text, /Waiting for Brian's recount/);
});

test("rule 9: break one point on purpose: the card names it, shows no boxes, asks for an alert, and never shows the older count", () => {
  const good = C("minute", {points: upTo(4)}), bad = C("minute", {id: "minute-2", points: [...upTo(4), P(1300, 20)], publishFromUtc: new Date(T0 + 40 * CANDLE).toISOString()});
  const p = build(file([good, bad]), bars(15, 60, 1210)), c = p.cards.minute;
  assert.equal(c.problem.text, "Problem: wave 4 price is wrong");
  assert.deepEqual([c.levels.length, c.wave, c.alertNeeded, c.countId], [0, null, true, "minute-2"]);
  assert.match(c.text, /MINUTE\nProblem: wave 4 price is wrong[\s\S]*No boxes until this is fixed\./);
  assert.equal(p.alertsNeeded.length, 1);
  assert.match(p.alertsNeeded[0].text, /^Minute: Problem: wave 4 price is wrong/);
  assert.equal(build(file([good, bad]), bars(15, 70, 1210), 70).alertsNeeded[0].key, p.alertsNeeded[0].key, "same problem, same key: one message, not one per run");
  assert.equal(p.cards.micro.status, "NO_COUNT", "the other cards are not touched");
});
test("rule 9: every bad point, count or file is named, never thrown", () => {
  const one = o => build(file([C("minute", {points: UP, ...o})]), bars(15, 60, 1210)).cards.minute.problem?.text;
  const pts = p => [...upTo(4), p];
  assert.match(one({points: pts({price: 1200.1, contract: "BBB1", at: at(20)})}), /wave 4 price is not on a quarter point/);
  assert.match(one({points: pts({price: "1200", contract: "BBB1", at: at(20)})}), /wave 4 price is wrong/);
  assert.match(one({points: pts({price: 5, contract: "BBB1", at: at(20)})}), /wave 4 price is wrong/);
  assert.match(one({points: pts({price: 1200, contract: "ZZZ9", at: at(20)})}), /known contract/);
  assert.match(one({points: pts({price: 1200, contract: "BBB1", at: "2027-02-30 08:00"})}), /wave 4 time is wrong/);
  assert.match(one({points: pts({price: 1200, contract: "BBB1", at: null})}), /wave 4 time is missing/);
  assert.match(one({points: pts(P(1200, 31))}), /dated after the count was published/);
  assert.match(one({points: [UP[0], UP[1], P(1050, 3)]}), /wave 2 ends before it starts/);
  assert.match(one({pattern: "A-B-C-D-E"}), /not 1-5, A-B-C, W-X-Y, W-X-Y-X-Z or a-b-c-d-e/);
  assert.match(one({direction: "SIDEWAYS"}), /not up or down/);
  assert.match(one({points: [...UP, P(1300, 22), P(1200, 24)]}), /wrong number of points/);
  for (const doc of [null, {}, "x", file([]), file([C("minuet", {points: UP})]), file([C("minute", {points: UP}), C("micro", {id: "minute-1", points: UP})]), {...file([C("minute", {points: UP})]), rolls: []}]) {
    const p = build(doc, bars(15, 60, 1210));
    assert.equal(p.alertsNeeded.length, 6, JSON.stringify(doc)?.slice(0, 60));
    assert.ok(Object.values(p.cards).every(c => c.status === "PROBLEM" && c.levels.length === 0));
  }
  const twins = [C("minute", {points: UP}), C("minute", {id: "b", points: upTo(3)})];
  assert.match(build(file(twins), bars(15, 60, 1210)).cards.minute.problem.text, /two counts start at the same time/);
  assert.match(build(file([C("minute", {points: UP, publishFromUtc: "soon"})]), bars(15, 60, 1210)).cards.minute.problem.text, /no publish time/);
  assert.equal(buildWaveCards({}).alertsNeeded.length, 6);
});
test("rule 9: a count is not shown before its publish time", () => {
  assert.equal(build(file([C("minute", {points: UP})]), bars(15, 29, 1210), 29).cards.minute.status, "NO_COUNT");
});

test("rule 10: one plain layout, never buy / sell / long / short, no permission", () => {
  const p = build(file(["primary", "intermediate", "minor", "minute", "micro", "submicro"].map(d => C(d, {points: UP}))), bars(15, 60, 1210));
  const shape = t => t.split("\n").map(l => l.replace(/[A-Z]{2,}|[\d.:-]+/g, "").trim().split(/[ ,(]/)[0]);
  const texts = Object.values(p.cards).map(c => c.text);
  for (const t of texts) assert.deepEqual(shape(t.replace(/  Lines up with.*/g, "")).slice(1), shape(texts[0].replace(/  Lines up with.*/g, "")).slice(1));
  const all = JSON.stringify(p) + JSON.stringify(build(brokenDoc([I1, I2]), bars(15, 60, 1210, BREAK)));
  assert.doesNotMatch(all, /\b(buy|sell|long|short|go long|go short|entry|take profit)\b/i);
  assert.ok(Object.values(p.cards).every(c => c.noExecution === true && c.noPermissionCreated === true));
});
test("rule 11: look for A-B-C in waves 2 and 4, after five waves, and before calling wave 1", () => {
  const t = (points, o = {}) => build(file([C("minute", {points, ...o})]), bars(0, 60, 1210)).cards.minute.text;
  assert.match(t(upTo(4)), /Wave 4 is running: look for A-B-C/);
  assert.match(build(file([C("minute", {points: upTo(2)})]), bars(0, 60, 1080)).cards.minute.text, /Wave 2 is running: look for A-B-C/);
  assert.match(t([...UP, P(1300, 25)]), /Five waves are done: look for A-B-C/);
  assert.match(t(upTo(1)), /Look for A-B-C first\. Is this really wave 1\?/);
  assert.doesNotMatch(t(upTo(1), {abcLookedFor: true}), /Look for A-B-C first/);
  assert.doesNotMatch(t(UP), /look for A-B-C/i);
});
test("rule 12: inside 2, 4, A, B, C the next size down is A-B-C; inside 1, 3, 5 it is 1-5; Micro is free next to Minute", () => {
  const minute = C("minute", {points: upTo(2)}), micro = o => C("micro", {points: [P(1100, 5)], direction: "DOWN", parent: {degree: "minute", wave: "2"}, lastMove: {from: P(1010, 1), to: P(1100, 5), label: "x"}, ...o});
  const down = (big, small) => o => build(file([{...minute, degree: big}, {...micro(o), degree: small, parent: {degree: big, wave: "2"}}]), bars(5, 60, 1080)).cards[small];
  assert.match(down("micro", "submicro")({pattern: "1-5"}).problem.text, /Submicro is counted 1-5 inside Micro wave 2, which has three smaller waves \(A-B-C or W-X-Y\)/);
  assert.match(down("minor", "minute")({pattern: "1-5"}).problem.text, /Minute is counted 1-5 inside Minor wave 2/);
  assert.equal(down("micro", "submicro")({pattern: "A-B-C"}).status, "RUNNING");
  for (const pattern of ["1-5", "A-B-C"]) { const c = down("minute", "micro")({pattern}); assert.deepEqual([c.status, c.settled, c.warnings], ["RUNNING", true, []], pattern); }
});

test("rule 13: within 5 points of a zone's top, middle or bottom; Brian's 12/15 example; unreadable zones say so", () => {
  const z = parseZones("  | NEG 7082.00-7130.00\n# note\n6968.25-7068.00 | NEG 6988.00-7034.00\n");
  assert.equal(z.length, 3);
  assert.equal(zoneMatch(7126.25, z).text, "AT ZONE TOP 7130.00");
  assert.equal(zoneMatch(7101, z).text, "AT ZONE MIDDLE 7106.00");
  assert.equal(zoneMatch(7077, z).text, "AT ZONE BOTTOM 7082.00");
  assert.equal(zoneMatch(7135.25, z), null);
  for (const bad of [null, "", "NEG 7082-abc", undefined]) assert.equal(parseZones(bad), null);
  const doc = file([C("minute", {points: upTo(2)})]), c = build(doc, bars(5, 60, 1090), 60, {zonesText: "NEG 1060.00-1080.00"}).cards.minute;
  assert.match(c.text, /1076\.50 {2}AT ZONE TOP 1080\.00/);
  const plain = build(doc, bars(5, 60, 1090), 60, {zonesText: null}).cards.minute;
  assert.deepEqual(prices(plain), prices(c), "a zone never moves a box");
  assert.match(plain.text, /Zones not available/);
});
test("rule 13: the live zone file is readable and is only ever read", () => {
  const f = new URL("../data/es-smz-manual-zones.txt", import.meta.url);
  assert.ok(parseZones(fs.readFileSync(f, "utf8"))?.length > 0);
  for (const name of fs.readdirSync(new URL("../logic/engine22/cards/", import.meta.url))) {
    const src = fs.readFileSync(new URL(`../logic/engine22/cards/${name}`, import.meta.url), "utf8");
    if (name !== "cardMemory.js") assert.doesNotMatch(src.replace(/io\.unlinkSync\(lock\)/g, ""), /writeFile|appendFile|renameSync|unlinkSync|writeSync/, name); // countStore.js only removes its own lock file
  }
});
test("rule 14: when the small count is finished the card asks about the bigger wave, and changes nothing", () => {
  const micro = C("micro", {pattern: "A-B-C", direction: "DOWN", points: [P(1200, 0), P(1100, 5)]});
  const sub = pts => C("submicro", {pattern: "A-B-C", points: pts, parent: {degree: "micro", wave: "B"}}), abc = [P(1100, 5), P(1140, 10), P(1120, 15), P(1160, 25)];
  const p = build(file([micro, sub(abc)]), bars(5, 60, 1150));
  assert.equal(p.cards.submicro.status, "DONE");
  for (const d of ["submicro", "micro"]) assert.match(p.cards[d].text, /Submicro a-b-c is done\. Is Micro wave B done too\?/);
  assert.equal(p.cards.micro.wave, "B");
  assert.deepEqual(p.alertsNeeded, [], "no phone message");
  assert.doesNotMatch(build(file([micro, sub(abc.slice(0, 3))]), bars(5, 60, 1150)).cards.micro.text, /done too/);
});
test("rule 15: next box and distance, wrong-if and distance; moves on after a touch and never goes back", () => {
  const doc = file([C("minute", {points: upTo(2)})]), run = (s, price) => build(doc, bars(5, 60, 1090, s), 61, {currentPrice: price}).cards.minute;
  assert.match(run({}, 1090).text, /Next box: 1076\.50, 13\.50 points away\nWrong if: a 10-minute candle closes above 1100\.00, 10\.00 points away/);
  assert.equal(run({30: [1062, 1091, 1090]}, 1090).nextBox.price, 1061.75, "a wick a quarter point short leaves the box open");
  assert.equal(run({30: [1061.75, 1091, 1090]}, 1099).nextBox.price, 1050, "price back near the top: still the next box, never the first one again");
});
test("rule 15: all boxes touched says so", () => {
  const c = build(file([C("minute", {points: upTo(3)})]), bars(10, 60, 1060, {40: [1055, 1320, 1080]}), 61).cards.minute;
  assert.deepEqual([c.nextBox, c.allBoxesTouched], [null, true]);
  assert.match(c.text, /All boxes are touched/);
  assert.doesNotMatch(c.text, /past the last box/i);
});
test("rule 16: two sizes within 3 points are marked on both cards; just past 3 is not", () => {
  const micro = C("micro", {points: upTo(2)}), sub = d => C("submicro", {points: [P(1000 + d, 0), P(1100 + d, 5)]});
  const near = build(file([micro, sub(3)]), bars(5, 60, 1085)).cards;
  assert.equal(near.micro.levels[0].linesUpWith[0].text, "Lines up with Submicro 1079.50");
  assert.equal(near.submicro.levels[0].linesUpWith[0].text, "Lines up with Micro 1076.50");
  assert.equal(build(file([micro, sub(3.25)]), bars(5, 60, 1085)).cards.micro.levels[0].linesUpWith.length, 0);
});
test("rule 17: a small wave may not start before the bigger wave it belongs to; a different price is fine", () => {
  const go = (big, small) => p => build(file([C(big, {points: [P(1000, 10)]}), C(small, {points: [p], parent: {degree: big, wave: "1"}})]), bars(0, 60, 1040)), sub = go("micro", "submicro"), free = go("minute", "micro")(P(1000, 9)).cards.micro;
  const bad = sub(P(1000, 9));
  assert.match(bad.cards.submicro.problem.text, /Submicro starts before Micro wave 1/);
  assert.equal(bad.alertsNeeded.length, 1);
  assert.match(go("minor", "minute")(P(1000, 9)).cards.minute.problem.text, /Minute starts before Minor wave 1/);
  assert.equal(sub(P(1000, 10)).cards.submicro.status, "RUNNING");
  assert.equal(sub(P(1020, 12)).cards.submicro.status, "RUNNING");
  assert.deepEqual([free.status, free.settled, free.warnings], ["RUNNING", true, []], "Micro does not go off Minute");
});

test("price frame: each point keeps its contract, the offset is data, and converted prices skip candles from before the switch", () => {
  assert.equal(convertPrice(1000, "AAA1", "BBB1", ROLLS), 1050);
  assert.equal(convertPrice(1050, "BBB1", "AAA1", ROLLS), 1000);
  assert.throws(() => convertPrice(1000, "AAA1", "CCC1", ROLLS));
  assert.equal(contractAt(ROLLS, Date.parse("2027-01-01T22:59:00Z")), "AAA1");
  assert.equal(contractAt(ROLLS, Date.parse("2027-01-01T23:00:00Z")), "BBB1");
  const mixed = build(file([C("minute", {points: [P(950, 0, "AAA1"), P(1100, 5)]})]), bars(5, 60, 1090)).cards.minute;
  assert.equal(mixed.ruler.points, 100);
  const next = [...ROLLS, {from: "BBB1", to: "CCC1", points: 20, feedSwitchUtc: new Date(T0 + 80 * CANDLE).toISOString(), approvedBy: "owner"}], memory = replayMemory();
  const doc = {...file([C("submicro", {points: UP})]), rolls: next};
  build(doc, bars(20, 70, 1210, {30: [1205, 1240, 1210], 60: [1190, 1211, 1199]}), 71, {memory});
  const after = build(doc, bars(80, 100, 1250), 100, {memory, barContract: "CCC1"}).cards.submicro;
  assert.deepEqual([after.status, after.broken.price, after.broken.close], ["BROKEN", 1220, 1219], "the break survives the next contract change, in the new prices");
});
test("wrong-contract candles pause touches and breaks and say so; bad candles are dropped", () => {
  const doc = file([C("minute", {points: UP})]);
  const p = build(doc, bars(20, 60, 1100), 60, {barContract: "AAA1"});
  assert.equal(p.cards.minute.status, "RUNNING");
  assert.match(p.cards.minute.text, /touches and breaks are paused/);
  const junk = [{time: (T0 + 40 * CANDLE) / 1000, high: 1210, low: 1205, close: 1}, {time: "x"}, null, {time: (T0 + 41 * CANDLE) / 1000, high: 0, low: 0, close: 0}];
  const q = build(doc, [...bars(20, 39, 1210), ...junk, ...bars(42, 60, 1210)]);
  assert.equal(q.cards.minute.status, "RUNNING");
  assert.equal(q.candles.dropped, 4);
  assert.match(build(doc, bars(20, 40, 1210), 60).cards.minute.text, /no new 10-minute candle for 20 minutes/);
});

test("today's readers can read the new cards, and refuse a problem or broken one", () => {
  const micro = C("micro", {pattern: "A-B-C", direction: "DOWN", points: [P(7434.5, 0), P(7344.25, 5)], publishFromUtc: new Date(T0 + 30 * CANDLE).toISOString()});
  const sub = o => C("submicro", {pattern: "A-B-C", points: [P(7344.25, 5), P(7386.75, 10), P(7368, 15)], parent: {degree: "micro", wave: "B"}, ...o});
  const rolls = [{...ROLLS[0], from: "ESZ6", to: "ESH7"}], es = c => ({...c, points: c.points.map(p => ({...p, contract: "ESH7"}))}), now = T0 + 60 * CANDLE + 60000;
  const strat = (counts, b) => ({currentWavelength: legacyPacks(buildWaveCards({document: {...file(counts.map(es)), rolls}, bars10m: b, barContract: "ESH7", evaluationTimeMs: now}), {stopLine: {removedByOwner: true}})});
  const good = strat([micro, sub()], bars(5, 60, 7375, {30: [7370, 7395, 7375]}));
  const e3 = readSubmicroCard({engine22WaveStrategy: good, now, r6: true});
  assert.deepEqual([e3.read, e3.wave, e3.direction, e3.invalidation.price, e3.invalidation.when, e3.expectation.state, e3.nextLevel.price, e3.levels[0].touched], [true, "C", "UP", 7368, "CLOSE_BELOW", "ACTIVE", 7401.5, true]);
  assert.equal(readMicroCard({engine22WaveStrategy: good, now}).read, true);
  const e29 = readSubmicroLevels({engine22WaveStrategy: good, now, barsContract: "ESH7"});
  assert.deepEqual([e29.available, e29.levelCount, e29.levelsContract], [true, 6, "ESH7"]);
  const problem = strat([micro, sub({points: [P(7344.25, 5), P(7300, 10)]})], bars(5, 60, 7375));
  assert.equal(readSubmicroCard({engine22WaveStrategy: problem, now}).read, false);
  assert.equal(readSubmicroLevels({engine22WaveStrategy: problem, now, barsContract: "ESH7"}).available, false);
  const broken = strat([micro, sub()], bars(5, 60, 7375, {30: [7360, 7376, 7366.75]}));
  assert.equal(readSubmicroCard({engine22WaveStrategy: broken, now}).expectation.state, "CANCELLED");
});

test("the live count file passes every check, every count in it, and agrees with the live contract offset", () => {
  const read = f => JSON.parse(fs.readFileSync(new URL(`../data/engine22/${f}`, import.meta.url), "utf8")), doc = read("wave-counts.json"), roll = read("owner-anchors.json").contractRoll;
  assert.deepEqual(validateFile(doc), []);
  for (const c of doc.counts) {
    const r = countInForce(doc, c.degree, Date.parse(c.publishFromUtc));
    assert.deepEqual([r.count.id, r.problem], [c.id, null]);
  }
  const same = doc.rolls.find(r => r.from === roll.fromContract && r.to === roll.toContract);
  assert.deepEqual([same.points, same.feedSwitchUtc], [roll.coefficient, roll.barFeedSwitchUtc]);
});
test("the Minute, Micro and Submicro counts to start from are the ones on the live cards, and Brian's words are not on the bot's pick", () => {
  const read = f => JSON.parse(fs.readFileSync(new URL(`../data/engine22/${f}`, import.meta.url), "utf8")), doc = read("wave-counts.json");
  const live = read("owner-anchors.json").policyDecisions.find(d => d.id === "minute3-micro3-submicro5-20261227");
  for (const d of ["minute", "micro", "submicro"]) {
    const {count, problem, refused} = countInForce(doc, d, Date.parse("2026-12-28T00:00:00Z")), r = live.rulers[d];
    assert.deepEqual([problem, refused, count.publishFromUtc], [null, [], live.effectiveFromUtc], d);
    assert.deepEqual(count.points.map(p => [p.price, p.contract, p.at]), [[r.fromEsh7, "ESH7", r.fromAz], [r.toEsh7, "ESH7", r.toAz], [r.projectFromEsh7, "ESH7", r.projectFromAz]], d);
    assert.equal(count.madeBy, d === "submicro" ? "bot" : "owner", d);
  }
});
test("no typed prices, contracts or dates in the card code: a recount is data", () => {
  const dir = new URL("../logic/engine22/cards/", import.meta.url);
  for (const name of fs.readdirSync(dir)) {
    const code = fs.readFileSync(new URL(name, dir), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(code, /63\.75|ES[HMUZ]\d|\b[1-9]\d{3}\.\d{2}\b|20\d\d-\d\d-\d\d|Date\.parse\("\d/, name);
  }
});
test("a possible end that price went past is no longer shown as waiting to be confirmed", () => {
  const c = C("submicro", {points: upTo(3), possibleEnd: P(1080, 25)});
  assert.match(build(file([c]), bars(11, 59, 1060, {25: [1059, 1080, 1070]})).cards.submicro.text, /Possible end: 1080\.00.*Not confirmed/);
  assert.match(build(file([c]), bars(11, 59, 1060, {25: [1059, 1080, 1070], 40: [1059, 1085, 1070]})).cards.submicro.text, /Price went past it, so the wave is still running/);
});
test("a break is a remembered close, judged against the new count's own lines: a diagonal Brian said yes to and a flat are read fairly", () => {
  const m = replayMemory(), at2 = n => new Date(T0 + n * CANDLE).toISOString(), four = [P(1000, 0), P(1100, 5), P(1040, 10), P(1130, 15)];
  const w4 = bars(15, 40, 1105, {15: [1100, 1130, 1120], 30: [1090, 1106, 1095]}), gone = bars(300, 310, 1105);
  const see = (counts, b, n) => build(file(counts), b, n, {memory: m}).cards.submicro, plain = C("submicro", {points: four, publishFromUtc: at2(20)});
  assert.equal(see([plain], w4, 41).status, "BROKEN");
  const yes = o => ({...plain, id: "yes", publishFromUtc: at2(42), diagonal: {ownerYes: true, zigzagLegs: true, words: "yes, it is a diagonal"}, ...o});
  assert.equal(see([plain, yes()], w4, 43).status, "RUNNING", "1095 is inside wave 1 but not past the end of wave 2");
  assert.equal(see([plain, {...plain, id: "again", publishFromUtc: at2(42)}], w4, 43).status, "BROKEN", "the same reading stays broken");
  assert.equal(see([plain, yes({points: [P(1000, 0), P(1100, 5), P(1040, 10), P(1130, 15)], diagonal: null, id: "no"})], gone, 311).status, "BROKEN", "also when the candles are gone");
});
test("a zigzag B that closed past the A start may be recounted as a flat, but not when a later close is past the flat's limit too", () => {
  const at2 = n => new Date(T0 + n * CANDLE).toISOString(), z = (id, correction, n) => C("micro", {id, pattern: "A-B-C", direction: "DOWN", points: [P(1000, 0), P(900, 5)], correction, publishFromUtc: at2(n)});
  const run = far => { const m = replayMemory(), b = bars(5, 40, 950, {5: [900, 910, 905], 30: [990, 1006, 1003], 33: [990, far + 3, far]});
    assert.equal(build(file([z("z", "ZIGZAG", 25)]), b, 41, {memory: m}).cards.micro.status, "BROKEN");
    return build(file([z("z", "ZIGZAG", 25), z("f", "FLAT", 300)]), bars(300, 310, 950), 311, {memory: m}).cards.micro; }; // the candles of the break are gone
  assert.deepEqual([run(1004).status, run(1004).limit.price], ["RUNNING", 1061.75]);
  assert.deepEqual([run(1070).status, run(1070).broken.close], ["BROKEN", 1070]);
});

// Fixes after the independent review (12/23).
test("rule 16: a not proven or broken card marks no line-up, and no card lines up with it", () => {
  const near = [P(1250, 15), P(1200, 20), P(1230, 30)], minute = C("minute", {pattern: "A-B-C", direction: "DOWN", points: near});
  const doc = brokenDoc([I1]), p = build({...doc, counts: [...doc.counts, minute]}, bars(15, 60, 1210, BREAK));
  assert.equal(p.cards.submicro.status, "NOT_PROVEN");
  assert.ok(p.cards.submicro.levels.some(x => p.cards.minute.levels.some(y => Math.abs(x.price - y.price) <= 3)), "the boxes are close enough to mark");
  for (const d of ["minute", "submicro"]) assert.ok(p.cards[d].levels.every(l => l.linesUpWith.length === 0), d);
});
test("rule 17: a small count whose bigger wave is gone after a recount is not settled, and says why", () => {
  const micro = pts => C("micro", {pattern: "A-B-C", direction: "DOWN", points: pts}), sub = C("submicro", {pattern: "A-B-C", points: [P(1100, 5), P(1140, 10), P(1120, 15)], parent: {degree: "micro", wave: "B"}});
  const go = m => build(file([m, sub]), bars(5, 60, 1150)).cards.submicro;
  assert.equal(go(micro([P(1200, 0), P(1100, 5)])).settled, true);
  const gone = go({...micro([P(1160, 4)]), lastMove: {from: P(1000, 1), to: P(1160, 4), label: "x"}});
  assert.deepEqual([gone.status, gone.settled], ["RUNNING", false]);
  assert.match(gone.notSettledBecause.join(), /the Micro card no longer has a wave B/);
});
