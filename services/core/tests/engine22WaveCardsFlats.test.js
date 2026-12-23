// Engine 22 card builder: the one exception to the wrong-if line (Brian, 12/23 11:07, 11:17 and 11:31), and three or five waves inside A. A running wave 2, 4 or B whose inside A is
// finished may be a flat: its inside B may close past the start, up to 1.618 x A. Brian's own numbers of 12/21 to 12/23, on made-up candles,
// down and turned over for up. No network, no live files. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";
import {replayMemory} from "../logic/engine22/cards/cardMemory.js";
import {legacyPacks} from "../logic/engine22/cards/legacyShapes.js";

const T0 = Date.parse("2027-01-12T15:00:00Z"), CANDLE = 600000, BOTH = [x => x, x => 15000 - x];
const at = n => new Date(T0 + n * CANDLE - 7 * 3600000).toISOString().slice(0, 16).replace("T", " "), utc = n => new Date(T0 + n * CANDLE + 60000).toISOString();
const START = 7434.5, A = 7344.25;
/** closes = the close of candle 0, 1, 2 ...; {c, w}: a close and how far the wick went. */
const bars = (closes, turn) => closes.map((x, n) => { const c = x.c ?? x, w = x.w ?? c, [p, q] = [turn(c), turn(w)]; return {time: (T0 + n * CANDLE) / 1000, open: p, high: Math.max(p, q), low: Math.min(p, q), close: p}; });
const P = (price, n) => ({price, contract: "BBB1", at: at(n)});
/** The market of the test: start 7434.50 in candle 0, A in candle 4, B from there. */
const DOWN = [7430, 7410, 7380, 7350, {c: 7346, w: A}];
const micro = (points, o = {}) => ({id: `micro-${points.length}`, degree: "micro", madeBy: "owner", words: "test", publishFromUtc: utc(4), pattern: "A-B-C", direction: "DOWN", points, parent: {degree: "minute", wave: "2"}, ...o});
const M2 = [P(START, 0), P(A, 4)];
/** Builds the cards after the last candle. small = the Micro counts on file. */
function show(closes, small, {turn = BOTH[0], memory = replayMemory(), minute = {}, ideas = []} = {}) {
  const up = turn(1) > turn(0), go = d => (up ? d : d === "UP" ? "DOWN" : "UP"), old = d => new Date(T0 - d * 86400000 - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
  const big = {id: "minute", degree: "minute", madeBy: "owner", words: "test", publishFromUtc: utc(0), pattern: "1-5", direction: "UP", parent: null, points: [{price: 7000, contract: "BBB1", at: old(5)}, P(START, 0)], ...minute};
  const flip = p => ({...p, price: turn(p.price)}), move = m => ({...m, from: flip(m.from), to: flip(m.to), ...(m.inside ? {inside: m.inside.map(flip)} : {})});
  const flipped = c => ({...c, direction: go(c.direction), points: c.points.map(flip), ...(c.lastMove ? {lastMove: move(c.lastMove)} : {})});
  const document = {schema: "engine22.waveCounts.v1", rolls: [{from: "AAA1", to: "BBB1", points: 50, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, counts: [big, ...small].map(flipped),
    ideas: ideas.map(set => ({...set, list: set.list.map(i => ({...i, count: flipped(i.count), ...Object.fromEntries(["prove", "kill"].map(k => [k, {...i[k], price: turn(i[k].price), side: up ? i[k].side : {ABOVE: "BELOW", BELOW: "ABOVE"}[i[k].side]}]))}))}))};
  const pack = buildWaveCards({document, bars10m: bars(closes, turn), barContract: "BBB1", evaluationTimeMs: T0 + closes.length * CANDLE + 60000, zonesText: "NEG 100.00-101.00", memory});
  return Object.assign(pack.cards.minute, {pack, micro: pack.cards.micro});
}
const both = fn => BOTH.forEach(turn => fn(turn));
const isBroken = (c, close, turn, line = START) => { assert.equal(c.status, "BROKEN", c.text); assert.deepEqual([c.broken.close, c.broken.price], [turn(close), turn(line)]); };

test("a close at 7440 with B running: still good only as a flat, the line is 7490.25, and a close past that breaks it", () => both(turn => {
  const before = show([...DOWN, 7400], [micro(M2)], {turn});
  assert.deepEqual([before.status, before.settled, before.wrongIf.price, before.warnings], ["RUNNING", true, turn(7490.25), []]);
  assert.match(before.text, /it is still good only as a flat, 34\.50 points away/);
  const c = show([...DOWN, 7400, 7440], [micro(M2)], {turn});
  assert.deepEqual([c.status, c.wrongIf.price, c.wrongIf.pointsAway, c.settled], ["RUNNING", turn(7490.25), 50.25, false]);
  assert.match(c.warnings.join(), /Wave 2 closed past the start .*still good only as a flat, up to/);
  assert.match(c.notSettledBecause.join(), /wave 2 closed past its start, so it is good only as a flat/);
  assert.equal(c.micro.limit.price, c.wrongIf.price, "the small card breaks on the same line");
  assert.equal(show([...DOWN, 7400, 7440, 7490.25], [micro(M2)], {turn}).status, "RUNNING", "exactly on the line is not past it");
  const past = show([...DOWN, 7400, 7440, 7490.5], [micro(M2)], {turn});
  isBroken(past, 7490.5, turn, 7490.25);
  assert.equal(past.micro.status, "BROKEN");
}));
test("today's readers get no usable count once price closed past the start, and always the strict line", () => both(turn => {
  for (const [closes, usable] of [[[...DOWN, 7400], true], [[...DOWN, 7440], false], [[...DOWN, 7440, 7420], false]]) {
    const {pack} = show(closes, [micro(M2)], {turn}), m = legacyPacks(pack).ownerNov29LowerDegree.minute;
    assert.deepEqual([m.settled, m.ownerCountStatus, m.invalidation.price, m.mustHold.price], [usable, usable ? "CURRENT" : "INVALIDATED_CONFIRMED", turn(START), turn(START)]);
    assert.equal(m.levels.some(l => l.displayOnly !== true), usable);
  }
}));
test("no exception: a zigzag, an inside A still running, no inside count, another start, another shape, or another wave named", () => both(turn => {
  const no = {zigzag: [micro(M2, {correction: "ZIGZAG"})], running: [micro(M2.slice(0, 1), {lastMove: {from: P(7000, 0), to: P(START, 0), label: "wave 1"}})], none: [], start: [micro([P(7430, 0), P(A, 4)])],
    shape: [micro(M2, {pattern: "W-X-Y"})], wave: [micro(M2, {parent: {degree: "minute", wave: "4"}})]};
  for (const [name, small] of Object.entries(no)) {
    const c = show([...DOWN, 7400, 7434.5], small, {turn});
    assert.deepEqual([c.status, c.wrongIf.price, c.flatOnly], ["RUNNING", turn(START), null], name);
    isBroken(show([...DOWN, 7400, 7434.75], small, {turn}), 7434.75, turn);
  }
}));
test("every flat gets it, also one whose kind is not said; waves 4 and B too, and their other lines stay", () => both(turn => {
  for (const correction of [undefined, "FLAT", "REGULAR_FLAT", "EXPANDING_FLAT", "RUNNING_FLAT"]) assert.equal(show([...DOWN, 7440], [micro(M2, {correction})], {turn}).status, "RUNNING", String(correction));
  const four = {points: [[6900, -9], [7100, -8], [7000, -7]].map(([p, n]) => P(p, n)).concat(P(START, 0))}, in4 = [micro(M2, {parent: {degree: "minute", wave: "4"}})];
  const c = show([...DOWN, 7440], in4, {turn, minute: four});
  assert.deepEqual([c.wave, c.status, c.wrongIf.price, c.limit.price], ["4", "RUNNING", turn(7490.25), turn(7100)]);
  isBroken(show([...DOWN, 7440, 7099], in4, {turn, minute: four}), 7099, turn, 7100);
  const b = show([...DOWN, 7440], [micro(M2, {parent: {degree: "minute", wave: "B"}})], {turn, minute: {pattern: "A-B-C", correction: "FLAT"}});
  assert.deepEqual([b.wave, b.status, b.wrongIf.price], ["B", "RUNNING", turn(7490.25)]);
}));
test("wave 2 still never closes past the start of wave 1", () => both(turn => isBroken(show([...DOWN, 7440, 6999], [micro(M2)], {turn}), 6999, turn, 7000)));
test("a wick past the start is only told, and it is remembered", () => both(turn => {
  const memory = replayMemory(), c = show([...DOWN, 7400, {c: 7430, w: 7441}, 7420], [micro(M2)], {turn, memory});
  assert.deepEqual([c.status, c.settled, c.warnings.length], ["RUNNING", true, 1]);
  assert.match(c.warnings[0], /wicked past the start .* and closed back/);
}));
test("Brian's chart: 7434.50, A 7344.25, B to 7442.00, C to 7310.75: alive all the way, and it ends as an expanding flat", () => both(turn => {
  const memory = replayMemory(), closes = [...DOWN], seen = [], B = P(7442, 8), C = P(7310.75, 12);
  const small = () => [micro(M2), ...(closes.length > 9 ? [micro([...M2, B], {publishFromUtc: utc(9)})] : []), ...(closes.length > 13 ? [micro([...M2, B, C], {publishFromUtc: utc(13), correction: "EXPANDING_FLAT"})] : [])];
  let c;
  for (const x of [7380, 7410, 7433, 7442, 7438, 7400, 7350, {c: 7312, w: 7310.75}, 7330]) {
    closes.push(x);
    c = show(closes, small(), {turn, memory});
    assert.equal(c.status, "RUNNING", c.text);
    const past = closes.length > 8, over = closes.length > 13;
    assert.equal(c.warnings.some(w => /good only as a flat/.test(w)), past, "the warning stays from the first close past the start");
    assert.equal(c.settled, !past || over, "not settled from the first close past the start until the small count shows the flat is over");
    seen.push(c.wrongIf.price);
  }
  assert.deepEqual(seen, [...Array(8).fill(turn(7490.25)), turn(START)], "the C is over, so the start is the line again");
  assert.deepEqual([c.micro.status, c.micro.correction, c.micro.warnings], ["DONE", "EXPANDING_FLAT", []]);
  assert.match(c.warnings.join(), /It was good only as a flat, and the Micro wave B is over/);
  const back = show([...closes, 7436], small(), {turn, memory});
  isBroken(back, 7436, turn);
}));
test("price back inside the start: the warning stays, and it is still not settled, because it is still good only as a flat", () => both(turn => {
  const c = show([...DOWN, 7440, 7420], [micro(M2)], {turn});
  assert.deepEqual([c.status, c.settled, c.wrongIf.price], ["RUNNING", false, turn(7490.25)]);
  assert.match(c.text, /still good only as a flat, up to .*; price is back inside the start now/);
}));
test("a B that is over gives no free room: ended short of the start, or fallen back past the end of A", () => both(turn => {
  isBroken(show([...DOWN, 7398.75, 7380, 7440], [micro([...M2, P(7398.75, 5)], {publishFromUtc: utc(5)})], {turn}), 7440, turn);
  isBroken(show([...DOWN, 7440, 7340, 7400, 7436], [micro(M2)], {turn}), 7436, turn);
  assert.equal(show([...DOWN, 7440, 7340, 7400], [micro(M2)], {turn}).status, "RUNNING", "the close past the start before that stays allowed");
}));
test("a close past the start before the inside A ended is a real break", () => both(turn => isBroken(show([7430, 7436, 7380, 7350, {c: 7346, w: A}, 7400], [micro(M2)], {turn}), 7436, turn)));
test("a break on file is judged by its own close when the inside turns out to be a flat, and the card says so", () => both(turn => {
  for (const [close, alive] of [[7440, true], [7491, false]]) {
    const memory = replayMemory(), closes = [...DOWN, 7400, close];
    assert.equal(show(closes, [], {turn, memory}).status, "BROKEN");
    const c = show([...closes, 7420], [micro(M2)], {turn, memory});
    assert.equal(c.status, alive ? "RUNNING" : "BROKEN");
    if (alive) assert.match(c.warnings.join(), /This count was shown as broken: 10-minute close .* so the count is back, only as a flat/);
    assert.equal(show([...closes, 7420], [], {turn, memory}).status, "BROKEN", "without the inside count the break stands");
  }
}));
test("waves A and C keep their line: the breaks of 7398.75 and 7406.50 still fire", () => both(turn => {
  const sub = (from, o) => ({id: "sub", degree: "submicro", madeBy: "owner", words: "test", publishFromUtc: utc(8), pattern: "A-B-C", direction: "DOWN", parent: {degree: "micro", wave: "C"}, points: [P(from, 5), P(7380, 7)], ...o});
  for (const top of [7398.75, 7406.5]) {
    const c = show([...DOWN, top, 7390, 7380, 7395, top + 1.5], [micro([...M2, P(top, 5)], {publishFromUtc: utc(5)}), sub(top)], {turn});
    isBroken(c.micro, top + 1.5, turn, top);
    assert.equal(c.status, "RUNNING");
    const a = show([...DOWN, top, 7390, 7380, 7395, top + 1.5], [micro([...M2, P(top, 5)], {publishFromUtc: utc(5)}), sub(top, {points: [P(top, 5)], lastMove: {from: P(A, 4), to: P(top, 5), label: "wave B"}})], {turn});
    assert.equal(a.pack.cards.submicro.status, "BROKEN", a.pack.cards.submicro.text);
  }
}));

/** A Submicro count that starts where A ended and says what the drop inside A was. */
const insideA = finished => { const turns = {"1-5": [7400, 7415, 7360, 7375], "A-B-C": [7380, 7410]}[finished];
  return {id: "sub", degree: "submicro", madeBy: "owner", words: "test", publishFromUtc: utc(4), pattern: "A-B-C", direction: "UP", parent: {degree: "micro", wave: "B"}, points: [P(A, 4)],
    lastMove: {from: P(START, 0), to: P(A, 4), label: "wave A", finished, inside: turns.map((x, i) => P(x, i))}}; };
const MORE = [...DOWN, 7400, 7440], NOBODY = /[Nn]obody can tell/;
test("three or five waves inside A: five is a zigzag, so the start holds; three is a flat; nobody can tell is alive with a warning and not settled", () => both(turn => {
  const five = show(MORE, [micro(M2), insideA("1-5")], {turn});
  isBroken(five, 7440, turn);
  assert.equal(five.micro.status, "BROKEN");
  assert.deepEqual([five.micro.broken.price, five.micro.broken.what], [turn(START), "the start of wave A (zigzag)"], "a Micro B may not pass the start of a five-wave A either");
  const before = show([...DOWN, 7400], [micro(M2), insideA("1-5")], {turn});
  assert.match(before.micro.lookFor.join(), /five smaller waves, so this is a zigzag/);
  assert.deepEqual([before.wrongIf.price, before.flatOnly, before.micro.limit.price], [turn(START), null, turn(START)]);
  const three = show(MORE, [micro(M2), insideA("A-B-C")], {turn});
  assert.deepEqual([three.status, three.settled, three.micro.status, three.micro.settled], ["RUNNING", false, "RUNNING", true]);
  assert.doesNotMatch(three.text + three.micro.text, NOBODY);
  const open = show(MORE, [micro(M2)], {turn});
  for (const c of [open, open.micro]) {
    assert.deepEqual([c.status, c.settled], ["RUNNING", false]);
    assert.match(c.warnings.join(), /still good only as a flat, up to .*Nobody can tell yet whether wave A has three or five smaller waves/);
    assert.ok(c.text.includes("Nobody can tell yet"));
  }
  assert.match(open.micro.notSettledBecause.join(), NOBODY);
  assert.deepEqual([show([...DOWN, 7400], [micro(M2)], {turn}).micro.settled, show([...DOWN, {c: 7430, w: 7440}], [micro(M2)], {turn}).micro.settled], [true, true], "nothing to say before a close past it");
}));
test("what the smaller count shows comes before a bot's word for the shape; a zigzag stays one; Brian's own word stays", () => both(turn => {
  const who = {bot: {madeBy: "bot", reason: "test"}, owner: {}};
  for (const [by, correction, inside, alive] of [["bot", "FLAT", "1-5", false], ["bot", "FLAT", "A-B-C", true], ["bot", "ZIGZAG", "A-B-C", false], ["owner", "FLAT", "1-5", true], ["owner", "ZIGZAG", "A-B-C", false]])
    assert.equal(show(MORE, [micro(M2, {...who[by], correction}), insideA(inside)], {turn}).status, alive ? "RUNNING" : "BROKEN", `${by} ${correction} ${inside}`);
}));
test("B is over and A is still not known: the warning stays and neither card is settled", () => both(turn => {
  const c = show([...DOWN, 7400, 7442, 7420, 7400], [micro([...M2, P(7442, 6)], {publishFromUtc: utc(6)})], {turn});
  for (const x of [c, c.micro]) { assert.deepEqual([x.status, x.settled], ["RUNNING", false]); assert.match(x.warnings.join(), NOBODY); }
  assert.equal(show([...DOWN, 7400, 7442, 7420, 7400], [micro([...M2, P(7442, 6)], {publishFromUtc: utc(6), correction: "FLAT"})], {turn}).micro.settled, true);
}));
test("a running triangle inside wave 4 or B: leg b may pass the start, up to 1.618 of leg a; not in wave 2", () => both(turn => {
  const four = {points: [[6900, -9], [7100, -8], [7000, -7]].map(([p, n]) => P(p, n)).concat(P(START, 0))}, legs = (wave, points = M2) => [micro(points, {pattern: "a-b-c-d-e", parent: {degree: "minute", wave}})];
  const c = show(MORE, legs("4"), {turn, minute: four});
  assert.deepEqual([c.status, c.settled, c.wrongIf.price, c.micro.status], ["RUNNING", false, turn(7490.25), "RUNNING"]);
  assert.match(c.warnings.join(), /still good only as a running triangle/);
  const later = show([...MORE, 7400, 7360, 7400, 7437], [{...legs("4", [...M2, P(7440, 6), P(7360, 8)])[0], publishFromUtc: utc(8)}], {turn, minute: four});
  assert.deepEqual([later.status, later.micro.status], ["RUNNING", "RUNNING"], "leg d may pass the start too, short of the end of b");
  isBroken(show([...MORE, 7491], legs("4"), {turn, minute: four}), 7491, turn, 7490.25);
  isBroken(show(MORE, legs("2"), {turn}), 7440, turn);
}));
const line = (price, side) => ({price, contract: "BBB1", side}), set = (degree, forCount, n, count, o = {}) => ({id: `set-${degree}`, degree, forCount, madeBy: "bot", reason: "test", publishFromUtc: utc(n),
  list: [{name: "still up", prove: line(7410, "ABOVE"), kill: line(A, "BELOW"), count}], ...o});
const plain = ({id: _i, degree: _d, madeBy: _m, words: _w, publishFromUtc: _p, ...count}) => count;
test("a Micro idea that price proved is the inside count too", () => both(turn => {
  const old = micro([...M2, P(7398.75, 5)], {publishFromUtc: utc(5)}), closes = [...DOWN, {c: 7398, w: 7398.75}, 7390, 7400], ideas = [set("micro", old.id, 8, plain(micro(M2, {correction: "FLAT"})))];
  for (const memory of [replayMemory(), null]) for (const more of [[7405], [7405, 7412], [7405, 7412, 7440]]) {
    const c = show([...closes, ...more], [old], {turn, ideas, ...(memory ? {memory} : {})});
    assert.deepEqual([c.status, c.micro.status], ["RUNNING", more.length > 1 ? "RUNNING" : "NOT_PROVEN"], c.text + c.micro.text);
    if (more.length === 3) assert.deepEqual([c.settled, c.wrongIf.price], [false, turn(7490.25)]);
  }
}));
test("Micro and Submicro ideas written together: the Submicro half tells whether the Micro half may be a flat", () => both(turn => {
  const one = degree => ({id: `old-${degree}`, degree, madeBy: "owner", words: "test", publishFromUtc: utc(0), pattern: "1-5", direction: "UP", parent: null, points: [P(7425, 0)]});
  const wave2 = {pattern: "1-5", direction: "UP", parent: null, points: [{price: 7300, contract: "BBB1", at: at(-20)}, P(START, 0)]};
  for (const correction of ["FLAT", "ZIGZAG"]) {
    const ideas = [set("micro", "old-micro", 5, wave2, {joint: "j"}), set("submicro", "old-submicro", 5, plain(micro(M2, {parent: {degree: "micro", wave: "2"}, correction})), {joint: "j"})];
    const c = show([...DOWN, 7390, 7400, 7415, 7440], [one("micro"), one("submicro")], {turn, ideas}).micro;
    assert.equal(c.status, correction === "FLAT" ? "RUNNING" : "BROKEN", c.text);
    if (correction === "FLAT") assert.deepEqual([c.wave, c.provenByPrice.rank, c.settled, c.wrongIf.price], ["2", 1, false, turn(7490.25)]);
  }
}));
