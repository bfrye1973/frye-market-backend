// Engine 22 card builder: the shapes of ENGINE22_WAVE_RULES_ONE_PAGE (Brian, 12/23 10:22). Every shape good, nearly right and wrong, going
// down and going up, for a bot count (refused) and for Brian's (warned, never blocked). Made-up prices. No network, no live files.
import test from "node:test";
import assert from "node:assert/strict";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";
import {smallerWavesMissing} from "../logic/engine22/cards/botGate.js";
import {diagonalState, wavesOf} from "../logic/engine22/cards/waveRules.js";
import {endFindings, fitsInside, oftenEndsAt, wavesInside} from "../logic/engine22/cards/shapeRules.js";
import {legacyPacks} from "../logic/engine22/cards/legacyShapes.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";

const T0 = Date.parse("2027-01-12T15:00:00Z"), CANDLE = 600000, STEP = 4;
const at = n => new Date(T0 + n * CANDLE - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const WAYS = [["DOWN", x => x], ["UP", x => 3000 - x]]; // every case is written going down and turned over for the way up
/** Points every 4 candles. A price written as {wick} is touched by a wick only; any other point is also the close of its candle. */
const priceOf = p => p.wick ?? p;
const pointsOf = (list, turn, from = 0) => list.map((p, i) => ({price: turn(priceOf(p)), contract: "BBB1", at: at((from + i) * STEP)}));
function candles(list, turn, tail = null) {
  const all = tail === null ? list : [...list, tail], out = [];
  for (let n = 0; n <= (all.length - 1) * STEP + 2; n++) {
    const i = Math.min(Math.floor(n / STEP), all.length - 1), a = priceOf(all[i]), b = priceOf(all[Math.min(i + 1, all.length - 1)]), part = n % STEP / STEP, exact = n % STEP === 0 && n <= (all.length - 1) * STEP;
    const wicky = all[i].wick !== undefined, back = wicky ? (priceOf(all[i - 1] ?? all[i + 1]) > a ? 12 : -12) : 0, wick = exact && wicky;
    const after = wicky && i === all.length - 1 && !exact ? back : 0, mid = Math.round((a + (b - a) * part) * 4) / 4 + after;
    const close = turn(mid + (wick ? back : 0)), other = turn(mid);
    out.push({time: (T0 + n * CANDLE) / 1000, open: close, high: Math.max(close, other), low: Math.min(close, other), close});
  }
  return out;
}
const BY = {bot: {madeBy: "bot", reason: "test", replaces: null}, owner: {madeBy: "owner", words: "test"}};
const MINUTE = {"4": [500, 900, 700, 1100], "2": [700, 1100]}; // Minute goes up and its wave 4, or 2, starts at 1100
function show(count, list, {by = "bot", way = 0, tail = null, inside = null, big = "minute"} = {}) {
  const [direction, turn] = WAYS[way], up = direction === "UP" ? "DOWN" : "UP", evaluationTimeMs = T0 + ((list.length + (tail === null ? 0 : 1) - 1) * STEP + 3) * CANDLE + 60000; // just after the last candle
  const publishFromUtc = new Date(T0 + (list.length - 1) * STEP * CANDLE + 60000).toISOString(), old = n => new Date(T0 - (20 - n) * 86400000 - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
  const counts = [{id: "m", degree: "micro", publishFromUtc, direction, points: pointsOf(list, turn), parent: inside ? {degree: big, wave: inside} : null, ...BY[by], ...count}];
  if (inside) counts.push({id: "min", degree: big, publishFromUtc: new Date(T0 + 1000).toISOString(), ...BY.owner, pattern: "1-5", direction: up,
    points: MINUTE[inside].map((p, i, l) => ({price: turn(p), contract: "BBB1", at: i === l.length - 1 ? at(0) : old(i)}))});
  const document = {schema: "engine22.waveCounts.v1", rolls: [{from: "AAA1", to: "BBB1", points: 50, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, counts, ideas: []};
  const pack = buildWaveCards({document, bars10m: candles(list, turn, tail), barContract: "BBB1", evaluationTimeMs, zonesText: "NEG 100.00-101.00"});
  return Object.assign(pack.cards.micro, {pack});
}
const both = fn => { for (const way of [0, 1]) fn(way); };
/** A shape rule: right for both; wrong is a problem on a bot count and a warning on Brian's. */
function shape(count, {good = [], wrong = []}, o = {}) {
  both(way => {
    for (const list of good) for (const by of ["bot", "owner"]) {
      const c = show(count, list, {by, way, ...o});
      assert.ok(["RUNNING", "DONE"].includes(c.status), `${by} ${way} ${JSON.stringify(list)} ${c.problem?.text}`);
      const said = c.warnings.filter(w => !/wicked past/.test(w)), notKnown = by === "bot" && /FLAT/.test(count.correction ?? "");
      assert.deepEqual([said.length, said.every(w => /nobody can/i.test(w)), c.settled || !notKnown], notKnown ? [1, true, false] : [0, true, true], `a bot's word FLAT is no proof: ${by} ${JSON.stringify(list)} ${said}`);
    }
    for (const [list, why] of wrong) {
      const bot = show(count, list, {way, ...o}), his = show(count, list, {by: "owner", way, ...o});
      assert.equal(bot.status, "PROBLEM", `bot ${way} ${JSON.stringify(list)}`);
      assert.match(bot.text, why);
      assert.ok(["RUNNING", "DONE"].includes(his.status), `Brian's count stays: ${JSON.stringify(list)} ${his.problem?.text}`);
      assert.match(his.warnings.join(" "), new RegExp(why.source, "i"));
    }
  });
}
const abc = correction => ({pattern: "A-B-C", correction});

test("zigzag: C must pass the end of A; B past the start of A stays a break for everyone", () => {
  shape(abc("ZIGZAG"), {good: [[1100, 1000, 1050], [1100, 1000, 1099.75], [1100, 1000, 1050, 999.75]],
    wrong: [[[1100, 1000, 1050, 1000], /wave C did not pass the end of wave A/], [[1100, 1000, 1050, 1010], /wave C did not pass the end of wave A .* in a zigzag it does/]]});
  both(way => { for (const by of ["bot", "owner"]) assert.match(show(abc("ZIGZAG"), [1100, 1000, 1101], {by, way}).text, /Problem: wave B went too far/); });
});
test("regular flat: B back at least 90% of A and not past its start on a close; C passes the end of A", () => {
  shape(abc("REGULAR_FLAT"), {good: [[1100, 1000, 1090], [1100, 1000, 1100], [1100, 1000, {wick: 1104}], [1100, 1000, 1095, 990]],
    wrong: [[[1100, 1000, 1089.75], /wave B came back 89\.8% of wave A, and a regular flat needs at least 90%/], [[1100, 1000, 1104], /wave B went past the start of wave A/], [[1100, 1000, 1095, 1001], /wave C did not pass the end of wave A/]]});
});
test("expanding flat: B passes the start of A, up to 1.618 of A; C passes the end of A", () => {
  shape(abc("EXPANDING_FLAT"), {good: [[1100, 1000, 1120], [1100, 1000, 1161.75], [1100, 1000, 1120, 995]],
    wrong: [[[1100, 1000, 1099], /wave B did not pass the start of wave A/], [[1100, 1000, 1120, 1002], /wave C did not pass the end of wave A .* in an expanding flat it does/]]});
  both(way => { for (const by of ["bot", "owner"]) assert.match(show(abc("EXPANDING_FLAT"), [1100, 1000, 1162], {by, way}).text, /Problem: wave B went too far/, "past 1.618 x A is a break for everyone"); });
});
test("running flat: B passes the start of A; C stops short of the end of A", () => {
  shape(abc("RUNNING_FLAT"), {good: [[1100, 1000, 1120], [1100, 1000, 1120, 1002]],
    wrong: [[[1100, 1000, 1098], /did not pass the start of wave A/], [[1100, 1000, 1120, 999], /wave C passed the end of wave A .* stops short/]]});
});
test("a flat whose kind is not said: at least 90%, C past A when B stayed inside, and a short C after a long B is only told", () => {
  shape(abc("FLAT"), {good: [[1100, 1000, 1092], [1100, 1000, 1120], [1100, 1000, 1092, 990]], wrong: [[[1100, 1000, 1080], /came back 80\.0%/], [[1100, 1000, 1092, 1001], /wave C did not pass/]]});
  both(way => { for (const by of ["bot", "owner"]) { const c = show(abc("FLAT"), [1100, 1000, 1120, 1002], {by, way}); assert.equal(c.status, "DONE"); assert.match(c.warnings.join(), /That is a running flat: rare/); } });
});
test("double three: X stays short of the start of W; Y passes the end of W", () => {
  const wxy = {pattern: "W-X-Y"};
  shape(wxy, {good: [[1100, 1000, 1080], [1100, 1000, 1100], [1100, 1000, {wick: 1103}], [1100, 1000, 1080, 990]], wrong: [[[1100, 1000, 1103], /wave X went past the start of wave W/],
    [[1100, 1000, 1080, 1004], /wave Y did not pass the end of wave W .*, and in a W-X-Y it does/], [[1100, 1000, 1080, 1000], /wave Y did not pass the end/]]});
  shape({pattern: "W-X-Y-X-Z"}, {wrong: [[[1100, 1000, 1080, 1004], /wave Y did not pass the end of wave W/]]});
  both(way => { for (const [tail, missing] of [[1010, true], [990, false]]) { // while Y runs it is only not there yet
    const c = show(wxy, [1100, 1000, 1080], {way, tail});
    assert.deepEqual([c.status, c.settled, c.lookFor.some(l => /Wave Y must pass the end of wave W .* not there yet/.test(l))], ["RUNNING", true, missing]);
  } });
});
test("triple three: the second X stays short of the start of Y, and has a name of its own", () => {
  shape({pattern: "W-X-Y-X-Z"}, {good: [[1100, 1000, 1080, 980, 1070], [1100, 1000, 1080, 980, 1070, 950]], wrong: [[[1100, 1000, 1080, 980, 1085], /the second wave X went past the start of wave Y/]]});
  both(way => assert.match(show({pattern: "W-X-Y-X-Z"}, [1100, 1000, 1080, 980], {way, tail: 1000}).text, /MICRO SECOND WAVE X \(W-X-Y-X-Z\)/));
});
test("triangle: every leg smaller, or every leg bigger; B may pass the start of A first (a running triangle)", () => {
  const t = {pattern: "a-b-c-d-e"};
  shape(t, {good: [[1100, 1000, 1080, 1015, 1060, 1025], [1100, 1000, 1080, 1015, 1080]],
    wrong: [[[1100, 1000, 1080, 996], /leg c is bigger than the leg before it/], [[1100, 1000, 1080, 1015, 1084], /leg d is bigger/], [[1100, 1000, 1080, 1015, 1060, 1011], /leg e is bigger/]]}, {inside: "4"});
  // b past the start of a: inside a wave 4 that is also past the start of wave 4, which breaks the bigger count (Brian's wrong-if rule).
  shape(t, {good: [[1100, 1000, 1115, 1010, 1095, 1020], [1100, 1000, 1120, 980, 1150, 950]],
    wrong: [[[1100, 1000, 1120, 980, 1100], /leg d is not bigger than leg c/], [[1100, 1000, 1120, 980, 1150, 985], /leg e is not bigger than leg d/]]});
});
test("legs whose highs and lows all go one way are not a triangle: said in plain words, W-X-Y named; every real triangle still passes", () => {
  const t = {pattern: "a-b-c-d-e"}, climb = /The highs \(.*\) and the lows \(.*\) are all (climbing|falling), .* so this is not a triangle\. Check a double three \(W-X-Y\) first/;
  shape(t, {wrong: [[[1100, 1000, 1080, 980], climb], [[1100, 1000, 1080, 980, 1060], climb], [[1100, 1000, 1080, 980, 1060, 960], climb]]});
  shape(t, {good: [
    [1100, 1000, 1080, 1015, 1060, 1025],                              // shrinking
    [1100, 1000, 1080, 1015, 1080, 1030], [1100, 1000, 1080, 1015, 1079.5, 1030], // barrier: b and d end at about the same level
    [1100, 1000, 1115, 1010, 1095, 1020],                              // running
    [1100, 1000, 1120, 980, 1150, 950],                                // widening
    [1100, 1000, 1080, {wick: 997}, 1070, 1010], [1100, 1000, 1080, {wick: 997}]]}); // leg c only wicked past the end of a
  both(way => assert.doesNotMatch(show(t, [1100, 1000, 1080, 996, 1090], {way}).text, /not a triangle/, "highs one way, lows the other: wrong for another reason"));
});
test("a triangle is only allowed in wave 4, B, X or Y; a Micro triangle does not go off Minute", () => {
  both(way => {
    assert.equal(show({pattern: "a-b-c-d-e"}, [1100, 1000, 1080], {way, inside: "4"}).status, "RUNNING");
    const free = show({pattern: "a-b-c-d-e"}, [1100, 1000, 1080], {way, inside: "2"}), sub = o => show({pattern: "a-b-c-d-e", degree: "submicro"}, [1100, 1000, 1080], {way, inside: "2", big: "micro", ...o}).pack.cards.submicro;
    assert.deepEqual([free.status, free.settled, free.warnings], ["RUNNING", true, []]);
    assert.match(sub({}).text, /a triangle is only allowed in wave 4, B, X or Y, not in Micro wave 2/);
    const his = sub({by: "owner"});
    assert.equal(his.status, "RUNNING");
    assert.match(his.warnings.join(), /A triangle is only allowed in wave 4/);
  });
  for (const [count, wave, ok] of [[abc("FLAT"), "B", true], [{pattern: "W-X-Y"}, "X", true], [{pattern: "W-X-Y-X-Z"}, "X2", true], [{pattern: "W-X-Y"}, "W", false], [abc("FLAT"), "A", false], [{pattern: "1-5"}, "2", false]]) assert.equal(fitsInside(count, wave, "a-b-c-d-e"), ok, wave);
});

test("a wave that is still running is never judged by a rule about its end", () => {
  both(way => { for (const by of ["bot", "owner"]) for (const [count, list, tail] of [
    [abc("ZIGZAG"), [1100, 1000, 1050], 1010], [abc("RUNNING_FLAT"), [1100, 1000, 1120], 990], [abc("REGULAR_FLAT"), [1100, 1000], 1020], [abc("EXPANDING_FLAT"), [1100, 1000], 1050], [{pattern: "W-X-Y"}, [1100, 1000, 1080], 1010]]) {
    const c = show(count, list, {by, way, tail});
    assert.deepEqual([c.status, c.warnings.filter(w => !(by === "bot" && /FLAT/.test(count.correction ?? "") && /nobody can/i.test(w)))], ["RUNNING", []], `${count.correction ?? count.pattern}`);
  } });
});
test("a book line on a running wave: a wick only warns, a close breaks a bot count, and Brian's count stays with a warning", () => {
  both(way => { for (const [count, list, tail] of [[{pattern: "W-X-Y"}, [1100, 1000], 1106], [abc("REGULAR_FLAT"), [1100, 1000], 1106], [{pattern: "W-X-Y-X-Z"}, [1100, 1000, 1080, 980], 1086], [{pattern: "a-b-c-d-e"}, [1100, 1000, 1080], 990]]) {
    assert.equal(show(count, list, {way, tail}).status, "BROKEN");
    assert.equal(show(count, list, {way, tail: {wick: tail}}).status, "RUNNING");
    const his = show(count, list, {way, tail, by: "owner"});
    assert.equal(his.status, "RUNNING");
    assert.match(his.warnings.join(), /closed past .* The book does not allow that; Brian's count stays/);
    assert.match(his.text, /The book warns if: a 10-minute candle closes/);
    assert.equal(his.settled, true);
  } });
});

test("how many small waves: by shape, and nothing is said where the shape is not", () => {
  const of = (c, names) => names.map(w => wavesInside(c, w)), five = ["1", "2", "3", "4", "5"], a = ["A", "B", "C"];
  assert.deepEqual(of({pattern: "1-5"}, five), [5, 3, 5, 3, 5]);
  assert.deepEqual(of(abc("ZIGZAG"), a), [5, 3, 5]);
  for (const f of ["FLAT", "REGULAR_FLAT", "EXPANDING_FLAT", "RUNNING_FLAT"]) assert.deepEqual(of(abc(f), a), [3, 3, 5]);
  assert.deepEqual(of(abc(null), a), [null, 3, null]);
  assert.deepEqual(of({pattern: "W-X-Y-X-Z"}, ["W", "X", "Y", "X2", "Z"]), [3, 3, 3, 3, 3]);
  assert.deepEqual(of({pattern: "a-b-c-d-e"}, ["a", "b", "c", "d", "e"]), [3, 3, 3, 3, 3]);
  const wedge = wave => ({pattern: "1-5", diagonal: {}, parent: {wave}});
  assert.deepEqual(of(wedge("5"), five), [3, 3, 3, 3, 3]);
  assert.deepEqual(of(wedge("C"), five), [3, 3, 3, 3, 3]);
  assert.deepEqual(of(wedge("A"), five), [null, 3, null, 3, null], "a wedge at the start: the count is only a guide");
});
test("a bot wave end is held against what the Submicro counts show, also when an old wave gets another shape", () => {
  const p = pointsOf([1100, 1000, 1080], x => x), [s, a, b] = p, known = new Set([a]), missing = (count, small, show) => smallerWavesMissing({count: {madeBy: "bot", direction: "DOWN", points: p, ...count}, name: "Micro", known: x => known.has(x), small, show}).join();
  const inB = pattern => ({lastMove: {from: a, to: b, finished: pattern, inside: Array(pattern === "1-5" ? 4 : 2).fill(a)}});
  assert.equal(missing(abc("ZIGZAG"), inB("A-B-C")), "");
  assert.match(missing(abc("ZIGZAG"), inB("1-5")), /wave B must have three smaller waves .* shows 1-5/);
  assert.match(missing(abc("ZIGZAG"), null), /wave B is called finished/);
  assert.match(missing({pattern: "W-X-Y"}, inB("A-B-C"), from => (from === s ? "1-5" : null)), /wave W must have three smaller waves .* shows 1-5/, "A was five waves, so it is no W");
  assert.equal(missing(abc("ZIGZAG"), inB("A-B-C"), from => (from === s ? "1-5" : null)), "");
});
test("the card says which small waves were not checked, and warns where the smaller count shows another number", () => {
  const turn = x => x, list = [1100, 1000, 1050], micro = show(abc("ZIGZAG"), list, {by: "owner"});
  assert.match(micro.text, /Small waves not checked: wave A, wave B\./);
  const p = pointsOf(list, turn), five = [1100, 1070, 1085, 1040, 1055, 1000], sub = {id: "s", degree: "submicro", ...BY.owner, publishFromUtc: new Date(T0 + 2.5 * STEP * CANDLE).toISOString(), direction: "UP", pattern: "A-B-C", points: [p[1]], parent: null};
  const turns = l => l.slice(1, -1).map((price, i) => ({price, contract: "BBB1", at: at(i)}));
  for (const [finished, inside, text] of [["1-5", turns(five), null], ["A-B-C", turns([1100, 1040, 1070, 1000]), /Wave A should have five smaller waves \(1-5\) in a zigzag, and the Submicro count shows A-B-C/]]) {
    const document = {schema: "engine22.waveCounts.v1", rolls: [{from: "AAA1", to: "BBB1", points: 50, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, ideas: [],
      counts: [{id: "m", degree: "micro", ...BY.owner, ...abc("ZIGZAG"), direction: "DOWN", points: p, publishFromUtc: sub.publishFromUtc}, {...sub, lastMove: {from: p[0], to: p[1], label: "wave A", finished, inside}}]};
    const c = buildWaveCards({document, bars10m: candles(list, turn), barContract: "BBB1", evaluationTimeMs: T0 + 11 * CANDLE + 60000}).cards.micro;
    assert.match(c.text, /Small waves not checked: wave B\./);
    if (text) assert.match(c.warnings.join(), text); else assert.deepEqual(c.warnings, []);
  }
});

test("where waves often end is a mark on his own boxes and changes nothing else", () => {
  const marked = (count, wave, ratios) => ratios.filter(r => oftenEndsAt(count, wave, r)), back = [0.236, 0.382, 0.5, 0.618, 0.786, 1], push = [0.618, 0.786, 1, 1.272, 1.382, 1.618], big = [0.618, 1, 1.272, 1.618, 2, 2.618], five = {pattern: "1-5"};
  assert.deepEqual([marked(five, "2", back), marked(five, "3", big), marked(five, "4", back), marked(five, "5", big), marked(five, "1", big)], [[0.5, 0.618], [1.618, 2], [0.236, 0.382], [], []]);
  assert.deepEqual([marked(abc("ZIGZAG"), "B", back), marked(abc("FLAT"), "B", back), marked(abc(null), "B", back), marked(abc("FLAT"), "C", push), marked({pattern: "W-X-Y"}, "Y", push)], [[0.5, 0.618], [], [], [1], []]);
  assert.deepEqual(marked({...five, diagonal: {}}, "4", back), [], "a wedge is no ordinary five");
  const c = show(abc("ZIGZAG"), [1100, 1000], {tail: 1020});
  assert.deepEqual(c.levels.map(l => l.price), [1023.5, 1038.25, 1050, 1061.75, 1078.5, 1100]);
  assert.deepEqual(c.levels.filter(l => l.oftenEnds).map(l => l.price), [1050, 1061.75]);
  assert.match(c.text, /0\.618 {2}1061\.75.* often ends here \(a guide\)/);
});
test("the boxes of the new waves: X and the triangle legs are pullbacks of the wave before, Y and Z are measured on W like a C on A", () => {
  assert.deepEqual(show({pattern: "W-X-Y"}, [1100, 1000], {tail: 1020}).levels.map(l => l.price), [1023.5, 1038.25, 1050, 1061.75, 1078.5, 1100]);
  assert.deepEqual(show({pattern: "W-X-Y"}, [1100, 1000, 1080]).levels.map(l => l.price), show(abc("ZIGZAG"), [1100, 1000, 1080]).levels.map(l => l.price));
  assert.equal(show({pattern: "W-X-Y-X-Z"}, [1100, 1000, 1080, 980, 1070]).ruler.name, "Micro wave W");
  assert.deepEqual([show({pattern: "a-b-c-d-e"}, [1100, 1000, 1080]).ruler.name, show({pattern: "a-b-c-d-e"}, [1100, 1000, 1080]).levels.at(-1).price], ["Micro leg b", 1000]);
});
test("a wedge at the start may have fives inside; at the end the zigzag check stays; wave 4 may never pass the end of wave 2", () => {
  const w = [1100, 1000, 1060, 980, 1020], count = (wave, o) => ({pattern: "1-5", parent: null, diagonal: {ownerYes: true, words: "yes wedge", ...o}});
  both(way => {
    assert.equal(show(count("5", {zigzagLegs: true}), w, {by: "owner", way}).status, "RUNNING");
    assert.match(show(count("5", {zigzagLegs: true}), [1100, 1000, 1060, 980, 1061], {by: "owner", way}).text, /past the end of wave 2|not shorter/);
    const turn = WAYS[way][1], shape = wavesOf({pattern: "1-5", direction: WAYS[way][0], points: w.map(x => ({price: turn(x), ms: 0}))}), wedge = (wave, zigzagLegs) => diagonalState({...count(), madeBy: "owner", parent: {wave}, diagonal: {ownerYes: true, words: "yes", zigzagLegs}}, shape).failed;
    assert.deepEqual([wedge("A", false), wedge("1", false), wedge("5", true), wedge("5", false), wedge("C", false)], [[], [], [], ["its legs were not checked as zigzags"], ["its legs were not checked as zigzags"]]);
    assert.match(show(count("5", {ownerYes: false, zigzagLegs: true}), w, {by: "owner", way}).text, /Brian has not said yes/);
  });
});

test("today's readers get no wave, no direction and no box from a shape they do not know, and never a letter they could mistake", () => {
  both(way => {
    for (const [pattern, list] of [["W-X-Y", [1100, 1000, 1080]], ["W-X-Y-X-Z", [1100, 1000, 1080, 980]], ["a-b-c-d-e", [1100, 1000, 1080]], ["W-X-Y", [1100, 1000, 1080, 990]]]) {
      const micro = show({pattern}, list, {way}), packs = legacyPacks(micro.pack), m = packs.ownerNov29LowerDegree.micro;
      assert.equal(micro.settled, true);
      assert.deepEqual([m.activeWave, m.direction, m.levels, m.settled, m.stage, m.waves, m.expectedNext], [null, null, [], false, "SHAPE_NOT_READ", undefined, undefined], pattern);
      assert.deepEqual([packs.ownerWaveRoadmap.micro.activeWave, packs.ownerWaveRoadmap.micro.direction], [null, null]);
      assert.equal(m.newShape.wave, micro.wave);
      const strat = {currentWavelength: {...packs, ownerNov29LowerDegree: {...packs.ownerNov29LowerDegree, submicro: {...m, degree: "submicro"}}}}, now = T0 + 40 * CANDLE;
      const s = readSubmicroCard({engine22WaveStrategy: strat, now, r6: true});
      assert.deepEqual([s.read === true && Boolean(s.expectedSide), s.levels?.length ?? 0], [false, 0], pattern);
      assert.equal(readSubmicroLevels({engine22WaveStrategy: strat, now, barsContract: "BBB1"}).levelCount, 0);
    }
  });
});
test("Micro B of 12/22 to 12/23: its pullback 7398.75 to 7353.75 is 82.6%, so it is a zigzag or a W-X-Y and no flat", () => {
  const go = (count, prices) => endFindings({direction: "UP", ...count}, wavesOf({pattern: "A-B-C", direction: "UP", ...count, points: prices.map(price => ({price, ms: 0}))})).map(f => f.text);
  const inner = [7344.25, 7398.75, 7353.75], done = [...inner, 7406.5];
  for (const type of ["FLAT", "REGULAR_FLAT", "EXPANDING_FLAT", "RUNNING_FLAT"]) assert.match(go(abc(type), inner).join(), /wave B came back 82\.6% of wave A/, type);
  assert.deepEqual([go(abc("ZIGZAG"), done), go({pattern: "W-X-Y"}, done)], [[], []]);
  assert.match(go(abc("ZIGZAG"), [...inner, 7398.75]).join(), /did not pass/);
});
test("the format: a type belongs to an A-B-C only, and every pattern name is checked", () => {
  assert.match(show({pattern: "1-5", correction: "FLAT"}, [1100, 1000]).text, /FLAT is a type of A-B-C, and this count is 1-5/);
  assert.match(show({pattern: "W-X-Y", correction: "ZIGZAG"}, [1100, 1000]).text, /ZIGZAG is a type of A-B-C/);
  assert.match(show(abc("SQUARE"), [1100, 1000]).text, /the correction type is unknown/);
  for (const pattern of ["toString", "w-x-y", "a-b-c"]) assert.match(show({pattern}, [1100, 1000]).text, /the pattern is not 1-5, A-B-C, W-X-Y/);
  assert.match(show({pattern: "W-X-Y"}, [1100]).text, /wave W has no finished move to measure/);
});
