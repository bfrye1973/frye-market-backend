// Engine 22 card builder: rule 24 (Brian, 12/23 13:08: "Minute wave breaking should not stop automated trading"), and what the second review of
// 12/23 found next to it: a time moved inside its candle, broken points put on the other card, and a Minute that stayed "not settled" after Brian
// looked again. Going down and turned over for up, through the real way in (submitCount). Every look is a new process: the memory is read from disk
// each time. Made-up candles, temp folder, no network, no live files. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {analyse, countKey, pointsKey} from "../logic/engine22/cards/analyseCount.js";
import {breakOnFile, brokeBefore, rememberBreak} from "../logic/engine22/cards/breakRecord.js";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";
import {forgetProcessMemory, mergeMemory, replayMemory} from "../logic/engine22/cards/cardMemory.js";
import {readCounts} from "../logic/engine22/cards/countStore.js";
import {boxesFor, ratiosFor} from "../logic/engine22/cards/fibs.js";
import {runWaveCardsShadow} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {startCounts} from "../logic/engine22/cards/startCounts.js";
import {submitCount} from "../logic/engine22/cards/submitCount.js";
import {emptyWave} from "../logic/engine22/cards/waveProgress.js";

const T0 = Date.parse("2027-01-12T15:00:00Z"), CANDLE = 600000, BOTH = [x => x, x => 15000 - x], START = 7434.5, A = 7344.25;
const at = n => new Date(T0 + n * CANDLE - 7 * 3600000).toISOString().slice(0, 16).replace("T", " "), utc = n => new Date(T0 + n * CANDLE + 60000).toISOString(), P = (price, n) => ({price, contract: "BBB1", at: at(n)});
const later = p => ({...p, at: `${p.at.slice(0, -1)}5`}); // five minutes later, inside the same candle
const FLIP = {UP: "DOWN", DOWN: "UP", ABOVE: "BELOW", BELOW: "ABOVE"}, both = fn => BOTH.forEach(turn => fn(turn));
const turned = (v, turn, key = "") => (Array.isArray(v) ? v.map(x => turned(x, turn, key)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, turned(x, turn, k)]))
  : key === "price" ? turn(v) : ["direction", "side"].includes(key) && turn(1) < turn(0) ? FLIP[v] : v);
const bars = (closes, turn) => closes.map((x, n) => { const c = turn(x.c ?? x), w = turn(x.w ?? x.c ?? x); return {time: (T0 + n * CANDLE) / 1000, open: c, high: Math.max(c, w), low: Math.min(c, w), close: c}; });
const his = {madeBy: "owner", words: "test"}, bot = {madeBy: "bot", reason: "x"}, M2 = [P(START, 0), P(A, 4)], IN_2 = {degree: "minute", wave: "2"};
const minor = (o = {}) => ({id: "minor", degree: "minor", ...his, publishFromUtc: utc(0), pattern: "1-5", direction: "UP", parent: null, points: [P(6900, -40)], ...o});
const minute = (o = {}) => ({id: "minute", degree: "minute", ...his, publishFromUtc: utc(0), pattern: "1-5", direction: "UP", parent: {degree: "minor", wave: "1"}, points: [P(7300, -30), P(START, 0)], ...o});
const micro = (o = {}) => ({id: "micro", degree: "micro", ...his, publishFromUtc: utc(4), pattern: "A-B-C", direction: "DOWN", parent: IN_2, points: M2, ...o});
const document = (counts, turn) => ({schema: "engine22.waveCounts.v1", rolls: [{from: "AAA1", to: "BBB1", points: 50, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, ideas: [], counts: turned(counts, turn)});
const sent = ({id: _i, degree: _d, madeBy: _m, words: _w, publishFromUtc: _p, reason: _r, ...count}) => count, line = (price, side) => ({price, contract: "BBB1", side});
/** The six boxes of a small wave from `base`, `size` points up (or down when negative) in the count as written. */
const six = (wave, base, size, turn) => boxesFor({base: turn(base), size: turn(size) - turn(0), ratios: ratiosFor("micro", wave)}).map(b => b.price);

function server(t, turn, counts, closes, from) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22rule24-")), storePath = path.join(dir, "counts.json"), memoryPath = path.join(dir, "memory.json"), seedPath = path.join(dir, "seed.json"), all = bars(closes, turn);
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(seedPath, JSON.stringify(document(counts, turn)));
  const look = (n, gone = 0) => { forgetProcessMemory(); return {bars10m: all.slice(gone, n), barContract: "BBB1", nowMs: T0 + n * CANDLE + 90000, storePath, memoryPath, zoneFile: path.join(dir, "none")}; };
  assert.equal(startCounts({...look(from), seedPath, words: "start"}).reasons, undefined);
  const pack = (n, gone) => { const l = look(n, gone); return runWaveCardsShadow({env: {ENGINE22_CARD_BUILDER_SHADOW: "on"}, evaluationTimeMs: l.nowMs, ...l}); };
  const live = (a, b) => { let p; for (let n = a; n <= b; n++) p = pack(n); return p; };
  const submit = (n, cards, submission) => { const now = pack(n); return submitCount({...look(n), submission: {replaces: Object.fromEntries(cards.map(d => [d, now.cards[d].countId])), ...submission}}); };
  const own = (n, counts_) => submit(n, Object.keys(counts_), {author: "owner", words: "test", status: "CURRENT", counts: turned(counts_, turn)});
  const byBot = (n, counts_, boxes = {}) => submit(n, Object.keys(counts_), {author: "bot", reason: "x", status: "CURRENT", counts: turned(counts_, turn), boxes});
  const idea = (n, idea_, boxes = {}) => submit(n, Object.keys(idea_.counts), {author: "bot", reason: "x", status: "NOT_PROVEN", ideas: [{name: "x", ...turned(idea_, turn), boxes}]});
  return {pack, live, own, byBot, idea, all, doc: () => readCounts({storePath}).document};
}
const says = r => r.reasons?.join("; ") ?? "accepted", reader = (p, d) => p.todayShapes.ownerNov29LowerDegree[d];
const good = (p, d, wave) => { const c = p.cards[d]; assert.deepEqual([c.status, c.wave, c.settled, reader(p, d).ownerCountStatus], ["RUNNING", wave, true, "CURRENT"], c.text); return c; };

// Minute 2 from 7434.50 breaks on the close 7440 (top 7450). Then a-b-c down to 7360, a-b-c up to 7430, and a close at 7440 that breaks Micro C.
const PATH = [{c: 7430, w: START}, {c: 7440, w: 7450}, {c: 7402, w: 7400}, {c: 7418, w: 7420}, {c: 7362, w: 7360}, {c: 7395, w: 7400}, {c: 7382, w: 7380}, {c: 7428, w: 7430}, 7410, 7405, {c: 7440, w: 7441}, 7425, 7445, 7446, 7444];
const DOWN_A = {...sent(micro({correction: "ZIGZAG"})), points: [P(7450, 1), P(7360, 4)]}, B_UP = {pattern: "A-B-C", direction: "UP", correction: "ZIGZAG", parent: {degree: "micro", wave: "B"}, points: [P(7360, 4), P(7400, 5), P(7380, 6), P(7430, 7)]};
const C_DOWN = {...DOWN_A, points: [...DOWN_A.points, P(7430, 7)]};

test("Minute broken: the bot takes Brian's Micro further, then writes a Micro the other way; both settled on their own, live for readers", t => both(turn => {
  const s = server(t, turn, [minor(), minute()], PATH, 1);
  const broke = s.live(2, 2).cards.minute;
  assert.deepEqual([broke.status, broke.broken.close], ["BROKEN", turn(7440)]);
  assert.equal(says(s.own(6, {micro: DOWN_A})), "accepted");
  assert.equal(says(s.own(8, {submicro: B_UP})), "accepted");
  const his_ = good(s.pack(8), "micro", "B");
  assert.match(his_.text, /Warning: Minute, the bigger wave, has a broken count\. This count stands on its own\./);
  assert.match(s.pack(8).cards.submicro.text, /Warning: Minute, the bigger wave, has a broken count\. This count stands on its own\./, "also two sizes down");
  const boxes = {micro: six("C", 7430, -90, turn)};
  for (const parent of [{degree: "minor", wave: "1"}, null]) assert.match(says(s.byBot(9, {micro: {...C_DOWN, parent}}, boxes)), /belongs to Minute wave 2, the bigger wave on file, also while that count is broken|goes (up|down)/);
  assert.equal(says(s.byBot(9, {micro: C_DOWN}, boxes)), "accepted");
  const c = good(s.pack(9), "micro", "C");
  assert.ok(c.levels.some(l => turn(l.price) < 7300) && c.levels.every(l => !l.notAllowed), "the limit of the broken Minute, 7300, bounds nothing any more");
  // Micro breaks: that does stop its card. The new Micro goes the other way than the broken Minute 2.
  const gone = s.live(10, 12);
  assert.deepEqual([gone.cards.micro.status, gone.cards.micro.settled, reader(gone, "micro").ownerCountStatus], ["BROKEN", false, "INVALIDATED_CONFIRMED"]);
  const up = {pattern: "A-B-C", direction: "UP", parent: IN_2, points: [P(7360, 4)], lastMove: {from: P(7450, 1), to: P(7360, 4), label: "the a-b-c down", finished: "A-B-C", inside: [P(7400, 2), P(7420, 3)]}};
  const five = {...up, pattern: "1-5", abcLookedFor: true}, idea = {prove: line(7441, "ABOVE"), kill: line(7360, "BELOW")}, back = {micro: six("A", 7360, 90, turn)};
  assert.equal(says(server(t, turn, [minor(), minute(), micro({points: C_DOWN.points, correction: "ZIGZAG", publishFromUtc: utc(8)})], PATH, 9).idea(12, {...idea, counts: {micro: five}}, {micro: []})), "accepted", "five waves too");
  assert.equal(says(s.idea(12, {...idea, counts: {micro: up}}, back)), "accepted");
  const waiting = s.pack(12).cards.micro;
  assert.deepEqual([waiting.status, waiting.settled, waiting.ideas.problems], ["NOT_PROVEN", false, []]);
  const p = s.live(13, 14);
  assert.equal(good(p, "micro", "A").provenByPrice.rank, 1);
  assert.equal(p.cards.minute.status, "BROKEN");
  // Looked at afresh, with no memory of the break: the same cards.
  const l = {bars10m: s.all.slice(0, 14), barContract: "BBB1", evaluationTimeMs: T0 + 14 * CANDLE + 90000, zonesText: null}, fresh = buildWaveCards({document: s.doc(), ...l, memory: replayMemory()}).cards;
  assert.deepEqual([fresh.minute.status, fresh.micro.status, fresh.micro.settled], ["BROKEN", "RUNNING", true], fresh.micro.text);
  // In the morning Brian counts Minute again, and Micro does not fit it: he is not stopped, and Micro goes on by itself, with a note.
  const next = {...sent(minute()), points: [P(7300, -30), P(7450, 1)]};
  assert.equal(says(s.own(15, {minute: next})), "accepted");
  const after = s.pack(15).cards;
  assert.deepEqual([after.minute.status, after.minute.settled, after.micro.status, after.micro.settled], ["RUNNING", true, "RUNNING", true]);
  assert.match(after.micro.text, /Warning: Minute was counted again after this count, and now Micro starts (up|down) but Minute wave 2 goes (down|up)\. This count stands on its own\./);
}));
test("a good Minute still holds the small counts, a broken Micro still stops Submicro, and other rules hold while Minute is broken", t => both(turn => {
  const calm = [...PATH]; calm[1] = {c: 7430, w: 7434};
  const ok = server(t, turn, [minor(), minute()], calm, 1), wrong = {pattern: "A-B-C", direction: "UP", parent: IN_2, points: [P(7360, 4)], lastMove: {from: P(START, 0), to: P(7360, 4), label: "x", finished: "A-B-C", inside: [P(7400, 2), P(7420, 3)]}};
  ok.live(2, 5);
  assert.match(says(ok.byBot(6, {micro: wrong}, {micro: six("A", 7360, 74.5, turn)})), /Micro starts (up|down) but Minute wave 2 goes (down|up)/);
  assert.equal(says(ok.own(6, {micro: wrong})), "accepted", "Brian may");
  assert.match(says(ok.byBot(9, {micro: {...wrong, possibleEnd: P(7430, 7)}}, {micro: six("A", 7360, 74.5, turn)})), /it starts (up|down) but Minute wave 2 goes (down|up)/);
  const s = server(t, turn, [minor(), minute()], PATH, 1); s.live(2, 5);
  assert.match(says(s.byBot(6, {micro: {...DOWN_A, points: [P(7450, 1), P(7361, 4)]}}, {micro: []})), /that candle's (high|low) is/, "prices are still checked");
  assert.match(says(s.byBot(6, {minute: sent(minute())})), /the count in force is broken/, "Minute itself stays Brian's");
  assert.equal(says(s.own(6, {micro: DOWN_A, submicro: {...B_UP, points: [P(7360, 4)], lastMove: {from: P(7420, 3), to: P(7360, 4), label: "x"}}})), "accepted");
  const p = s.live(7, 11);
  assert.equal(p.cards.micro.status, "RUNNING");
  const dead = server(t, turn, [minor(), minute(), micro({points: C_DOWN.points, correction: "ZIGZAG", publishFromUtc: utc(8)}), {...minor(), id: "sub", degree: "submicro", publishFromUtc: utc(8), pattern: "A-B-C", direction: "DOWN", parent: {degree: "micro", wave: "C"}, points: [P(7430, 7)], lastMove: {from: P(7380, 6), to: P(7430, 7), label: "x"}}], PATH, 9).live(10, 12).cards;
  assert.deepEqual([dead.micro.status, dead.submicro.status], ["BROKEN", "BROKEN"]);
  // A new Submicro cannot hang on to a broken Micro: it must name the wave that still counts.
  const alone = server(t, turn, [minor(), minute({points: [P(7300, -30), P(7450, 1)], publishFromUtc: utc(1)}), micro({points: C_DOWN.points, correction: "ZIGZAG", publishFromUtc: utc(8)})], PATH, 9), under = {pattern: "1-5", abcLookedFor: true, direction: "DOWN", parent: {degree: "micro", wave: "C"}, points: [P(7441, 10)], lastMove: {from: P(7380, 6), to: P(7441, 10), label: "x", finished: "A-B-C", inside: [P(7430, 7), P(7405, 9)]}};
  assert.equal(alone.live(10, 11).cards.micro.status, "BROKEN");
  assert.match(says(alone.byBot(12, {submicro: under}, {submicro: []})), /belongs to Minute wave 2, the bigger wave running now/);
  const last = n => ({bars10m: s.all.slice(0, n), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null}), sub = o => ({id: "sub", degree: "submicro", ...his, publishFromUtc: utc(12), ...under, ...o});
  const late = o => buildWaveCards({document: document([minor(), minute(), micro({points: C_DOWN.points, correction: "ZIGZAG", publishFromUtc: utc(8)}), sub(o)], turn), ...last(12), memory: replayMemory()}).cards.submicro;
  assert.match(late({}).text, /Warning: Micro, the bigger wave, has a broken count\.(?! This)/);
  assert.equal(late({direction: "UP", ...bot, points: [P(7405, 9)], lastMove: {from: P(7430, 7), to: P(7405, 9), label: "x"}}).status, "PROBLEM", "it must still fit Micro, also when Micro is broken");
  // The boxes of a small wave are its own, also when the bigger count is broken.
  assert.match(says(s.own(12, {micro: {...sent(micro()), points: [P(START, 0)], lastMove: {from: P(7300, -30), to: P(START, 0), label: "x"}}})), /the boxes are measured on Minute's move/);
}));
test("Brian counts Minor again and the broken Minute no longer fits it: Minute is a problem card, and the small cards go on", t => both(turn => {
  const s = server(t, turn, [minor(), minute()], PATH, 1);
  s.live(2, 5);
  assert.equal(says(s.own(6, {micro: DOWN_A})), "accepted"); assert.equal(says(s.own(8, {submicro: B_UP})), "accepted");
  assert.equal(says(s.own(9, {minor: {...sent(minor()), points: [P(7360, 4)]}})), "accepted");
  const p = s.pack(9);
  assert.equal(p.cards.minute.status, "PROBLEM");
  good(p, "micro", "B");
  assert.deepEqual([p.cards.submicro.status, p.cards.submicro.settled], ["DONE", true]);
}));
test("Brian's own Micro that no longer fits his new Minute does not stop him, and it goes on with a note", t => both(turn => {
  const s = server(t, turn, [minor(), minute()], PATH, 1);
  s.live(2, 5);
  assert.equal(says(s.own(6, {micro: DOWN_A})), "accepted");
  assert.equal(says(s.own(9, {minute: {...sent(minute()), points: [P(7300, -30), P(7430, 7)]}})), "accepted");
  assert.match(good(s.pack(9), "micro", "B").text, /Warning: Minute was counted again after this count, and now Micro starts before Minute wave 2, the wave it belongs to\. This count stands on its own\./);
}));
test("rule 24 is about Micro and Submicro: Minute is still held against a broken Minor", () => both(turn => {
  const build = o => buildWaveCards({document: document([minor({points: [P(7300, -30), P(START, 0)]}), minute({parent: {degree: "minor", wave: "2"}, direction: "DOWN", points: [P(START, 0)], ...o})], turn), bars10m: bars(PATH.slice(0, 5), turn), barContract: "BBB1", evaluationTimeMs: T0 + 5 * CANDLE + 90000, zonesText: null}).cards;
  const fits = build({publishFromUtc: utc(4), pattern: "A-B-C", points: [P(7450, 1)], lastMove: {from: P(7380, -9), to: P(7450, 1), label: "x"}}), not = build({publishFromUtc: utc(4), points: [P(7450, 1)]});
  assert.deepEqual([fits.minor.status, fits.minute.status, not.minute.status], ["BROKEN", "RUNNING", "PROBLEM"]);
  assert.match(fits.minute.text, /Warning: Minor, the bigger wave, has a broken count\.(?! This)/);
  assert.match(not.minute.text, /Minute is counted 1-5 inside Minor wave 2/);
}));
test("a Minute card with bad data: the bot may go on with Micro, and it is settled on its own", t => both(turn => {
  const s = server(t, turn, [minor(), minute({points: [P(7500, -30), P(START, 0)]})], PATH, 1);
  assert.equal(says(s.own(6, {micro: DOWN_A})), "accepted"); assert.equal(says(s.own(8, {submicro: B_UP})), "accepted");
  assert.match(says(s.byBot(9, {micro: {...C_DOWN, parent: {degree: "minor", wave: "1"}}}, {micro: six("C", 7430, -90, turn)})), /belongs to Minute, the bigger wave on file, also while that card has a problem|goes (up|down)/);
  assert.equal(says(s.byBot(9, {micro: C_DOWN}, {micro: six("C", 7430, -90, turn)})), "accepted");
  const p = s.pack(9);
  assert.equal(p.cards.minute.status, "PROBLEM");
  assert.match(good(p, "micro", "C").text, /Warning: Minute, the bigger wave, has a problem on its card\. This count stands on its own\./);
}));

test("a time moved inside its candle is no new count: refused when saved, and the record of breaks sees one candle", t => both(turn => {
  const closes = [{c: 7010, w: 7000}, 7030, 7060, {c: 7098, w: 7100}, 7080, {c: 7052, w: 7050}, 7080, 7120, 7150, {c: 7178, w: 7180}, 7150, 7120, {c: 7095, w: 7094}, {c: 7097, w: 7096}, 7098, {c: 7099, w: 7100}, {c: 7110, w: 7112}, {c: 7105, w: 7104}, 7106, 7120];
  const pts = [P(7000, 0), P(7100, 3), P(7050, 5), P(7180, 9)], five = {id: "five", degree: "submicro", ...his, publishFromUtc: utc(9), pattern: "1-5", direction: "UP", parent: null, points: pts};
  const s = server(t, turn, [five], closes, 10), idea = points => s.idea(18, {prove: line(7112, "ABOVE"), kill: line(7094, "BELOW"), counts: {submicro: {pattern: "W-X-Y-X-Z", direction: "UP", parent: null, points}}}, {submicro: six("X2", 7180, -130, turn)});
  assert.equal(s.live(11, 18).cards.submicro.broken.close, turn(7095));
  assert.match(says(idea(pts)), /already broken/);
  for (const i of [0, 1, 2, 3]) assert.match(says(idea(pts.map((p, n) => (n === i ? later(p) : p)))), /already broken/);
  assert.match(says(s.own(18, {submicro: {pattern: "1-5", direction: "UP", parent: null, points: [later(P(7094, 12))]}})), /no 10-minute candle starts at that time\. Give the start of its candle, 2027-01-12 10:00/);
}));
test("one normal form for a time, and a break belongs to the points on whichever card a bot puts them afterwards", () => {
  const doc = document([minute()], BOTH[0]), {rolls} = doc, look = c => ({count: c, analysis: analyse(c, doc, "BBB1"), evalMs: Date.parse(utc(30))}), sub = o => micro({id: "s", degree: "submicro", parent: null, ...o});
  const moved = micro({points: M2.map(later)});
  assert.equal(countKey(moved, rolls), countKey(micro(), rolls));
  assert.notEqual(countKey(micro({points: [P(START, 1), M2[1]]}), rolls), countKey(micro(), rolls), "another candle is another count");
  assert.notEqual(countKey(micro({points: [{...M2[0], at: "2027-01-12"}, M2[1]]}), rolls), countKey(micro(), rolls), "a day is not a candle");
  assert.equal(pointsKey(sub(), rolls), pointsKey(micro(), rolls));
  const zig = micro({correction: "ZIGZAG"}), fact = {line: "B_LIMIT", what: "x", price: START, side: "ABOVE", contract: "BBB1", close: 7447, closeAtUtc: utc(7), startMs: T0 + 6 * CANDLE};
  const memory = replayMemory(); rememberBreak({...look(zig), memory}, fact);
  const found = (c, m = memory) => breakOnFile({...look(c), memory: m})?.close ?? null, after = {publishFromUtc: utc(10)};
  for (const [c, close, why] of [[micro({...after, ...bot, points: M2.map(later)}), 7447, "five minutes later"], [sub({...after, ...bot, correction: "FLAT"}), 7447, "on the Submicro card"], [sub(after), null, "Brian may"], [sub(bot), null, "a count that was there before that break"],
    [sub({...after, ...bot, brianPart: {points: 2, correction: null}}), null, "his count, only carried"], [micro({...after, ...bot, correction: "FLAT", brianPart: {points: 1, correction: null}, brianSaidUtc: utc(8)}), 7447, "a type the bot added is not how Brian reads it"]]) assert.equal(found(c), close, why);
  assert.deepEqual([brokeBefore({...look(micro(after)), memory})?.close, brokeBefore({...look(sub(after)), memory})], [7447, null], "the card tells of its own breaks only");
  const went = replayMemory(); rememberBreak({...look(sub({correction: "ZIGZAG"})), memory: went}, {...fact, line: "BIGGER_WAVE"});
  assert.deepEqual([found(micro({...after, ...bot}), went), found(sub({...after, ...bot}), went)], [null, 7447], "a Submicro that only went with Micro may start the new Micro");
});
test("Micro's broken points sent by the bot as a Submicro count are refused", t => both(turn => {
  const s = server(t, turn, [micro({correction: "ZIGZAG", parent: null})], [{c: 7430, w: START}, 7410, 7380, 7350, {c: 7346, w: A}, 7360, 7380, 7400, 7440, 7430, 7420], 5);
  assert.equal(s.live(6, 10).cards.micro.status, "BROKEN");
  assert.match(says(s.own(11, {submicro: {...sent(micro({parent: null})), bringBack: true}})), /Submicro: no count with these points is broken/);
  for (const correction of ["FLAT", "ZIGZAG"]) assert.match(says(s.byBot(11, {submicro: {pattern: "A-B-C", direction: "DOWN", correction, parent: null, points: M2}}, {submicro: six("B", A, 90.25, turn)})), /already broken.*also on another card/);
}));

const RUN = [{c: 7430, w: START}, 7410, 7380, 7350, {c: 7346, w: A}, 7380, 7410, 7441, 7442, 7420, 7380, 7340, {c: 7322, w: 7320}, 7350, 7370, 7372, 7371, 7373, 7374, 7436, 7400];
test("Brian sends Minute again after the smaller waves were counted another way: that is his new look, it settles, and it is remembered", t => both(turn => {
  const flat = {...sent(micro()), points: [...M2, P(7442, 8), P(7320, 12)], correction: "EXPANDING_FLAT"}, wxy = {pattern: "W-X-Y", direction: "DOWN", parent: IN_2, points: [P(START, 0), P(7320, 12)]};
  const start = () => { const s = server(t, turn, [minor(), minute(), micro()], RUN, 5); s.live(6, 13); assert.equal(says(s.own(14, {micro: flat})), "accepted"); return s; };
  const s = start();
  assert.equal(says(s.own(15, {micro: wxy})), "accepted");
  assert.match(s.live(15, 16).cards.minute.notSettledBecause.join(), /counted another way now/);
  assert.match(says(s.own(17, {minute: {...sent(minute()), bringBack: true}})), /nothing to bring back\. To say it is still good, send it again without bringBack/);
  assert.equal(says(s.own(17, {minute: sent(minute())})), "accepted");
  for (const gone of [0, 14]) { const p = s.pack(19, gone); good(p, "minute", "2"); assert.doesNotMatch(p.cards.minute.text, /new look|closed past the start/); }
  const together = start();
  assert.equal(says(together.own(15, {micro: wxy, minute: sent(minute())})), "accepted");
  good(together.pack(16), "minute", "2");
  assert.equal(s.live(20, 20).cards.minute.broken.close, turn(7436), "a later close past the start counts");
}));
test("his look holds for the closes up to then: a later one, allowed by a new flat that is then renamed, needs another look", () => both(turn => {
  const memory = replayMemory(), all = bars([...RUN.slice(0, 5), 7400, 7440, 7420, 7410, 7405, 7400, 7441, 7430, 7425, 7424, 7423], turn), off = (id, n) => ({id, degree: "micro", ...his, blank: true, publishFromUtc: utc(n)}), counts = [minor(), minute(), micro()];
  const build = (n, ...more) => { counts.push(...more); return buildWaveCards({document: document(counts, turn), bars10m: all.slice(0, n), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null, memory}).cards.minute; };
  assert.match(build(7).notSettledBecause.join(), /good only as a flat/);
  assert.match(build(8, off("off1", 8)).notSettledBecause.join(), /another way now/);
  const {room} = Object.values(memory.data.waves).find(w => w.room), {lastMs} = room;
  room.lastMs += CANDLE; // another process allowed one more close: this doubt is about that one too
  assert.equal(build(9, minute({id: "again", publishFromUtc: utc(9)})).settled, false);
  Object.values(memory.data.waves).find(w => w.room).room = {...room, lastMs};
  assert.equal(build(9).settled, true);
  assert.equal(build(10, micro({id: "m2", publishFromUtc: utc(10)})).status, "RUNNING");
  assert.match(build(12).notSettledBecause.join(), /good only as a flat/);
  assert.match(build(13, off("off2", 13)).notSettledBecause.join(), /another way now/, "7441 came after his look");
  assert.equal(build(14, minute({id: "again2", publishFromUtc: utc(14)})).settled, true);
}));
test("two records of what was allowed: Brian's look and the newest doubt are kept", () => {
  const rec = (first, lastMs, o) => ({...emptyWave(true, "BBB1"), room: {first: {close: 7440, closeAtUtc: utc(first), startMs: first}, lastMs, as: "a flat", inside: {}, ...o}}), one = w => ({schema: "x", breaks: {}, ideas: {}, waves: {w}});
  const x = one(rec(1, 5, {doubt: {forMs: 5, sinceMs: 9}, acceptedMs: 2})), y = one(rec(1, 5, {doubt: {forMs: 5, sinceMs: 7}, acceptedMs: 3})), z = one(rec(2, 8, {doubt: {forMs: 8, sinceMs: 20}}));
  for (const [a, b] of [[x, y], [y, x]]) assert.deepEqual([mergeMemory(a, b).waves.w.room.doubt, mergeMemory(a, b).waves.w.room.acceptedMs], [{forMs: 5, sinceMs: 7}, 3]);
  assert.deepEqual([mergeMemory(x, z).waves.w.room.doubt.forMs, mergeMemory(x, z).waves.w.room.acceptedMs], [8, 2]);
});

test("Micro is called a zigzag with the same A afterwards: then it never was a flat, and Minute breaks on the close of that time", () => both(turn => {
  const memory = replayMemory(), all = bars([...RUN.slice(0, 5), 7400, 7440, 7420, 7410, 7400], turn), build = (counts, n) => buildWaveCards({document: document(counts, turn), bars10m: all.slice(0, n), barContract: "BBB1", evaluationTimeMs: T0 + n * CANDLE + 90000, zonesText: null, memory}).cards.minute;
  assert.equal(build([minor(), minute(), micro()], 8).status, "RUNNING");
  assert.equal(build([minor(), minute(), micro(), micro({id: "zig", correction: "ZIGZAG", publishFromUtc: utc(8)})], 9).broken?.close, turn(7440));
}));
test("a Micro entry that is a problem is not looked past: the Submicro below it gives Minute no room", () => both(turn => {
  const sub = micro({id: "sub", degree: "submicro"}), off = o => ({id: "off", degree: "micro", ...his, blank: true, publishFromUtc: utc(0), ...o}), all = bars([...RUN.slice(0, 5), 7440], turn);
  const build = blank => buildWaveCards({document: document([minor(), minute(), blank, sub], turn), bars10m: all, barContract: "BBB1", evaluationTimeMs: T0 + 6 * CANDLE + 90000, zonesText: null}).cards;
  assert.equal(build(off()).minute.status, "RUNNING");
  const bad = build(off({words: ""}));
  assert.deepEqual([bad.micro.status, bad.minute.status], ["PROBLEM", "BROKEN"]);
}));
test("the card says that a count broke before Brian counted it again; a zigzag is not called a flat in a warning", t => both(turn => {
  const s = server(t, turn, [minor(), minute()], [...RUN.slice(0, 5), 7442, 7430, 7420, 7410], 5);
  assert.doesNotMatch(s.pack(5).cards.minute.text, /broke before/);
  s.live(6, 7);
  assert.equal(says(s.own(8, {minute: {...sent(minute()), bringBack: true}})), "accepted");
  assert.match(s.pack(9).cards.minute.text, turn(1) > turn(0) ? /This count broke before: 10-minute close 7442\.00 above 7434\.50 at 01-12 09:00 AZ\. Brian counted it again\./ : /This count broke before: 10-minute close 7558\.00 below 7565\.50/);
  const five = {id: "in", degree: "submicro", ...his, publishFromUtc: utc(4), pattern: "A-B-C", direction: "UP", parent: {degree: "micro", wave: "B"}, points: [P(A, 4)], lastMove: {from: P(START, 0), to: P(A, 4), label: "wave A", finished: "1-5", inside: [7400, 7415, 7360, 7375].map((x, i) => P(x, i))}};
  const c = buildWaveCards({document: document([minor(), minute(), micro({...bot, correction: "FLAT"}), five], turn), bars10m: bars([...RUN.slice(0, 5), 7400], turn), barContract: "BBB1", evaluationTimeMs: T0 + 6 * CANDLE + 90000, zonesText: null}).cards.micro;
  assert.equal(c.shape, "zigzag"); assert.doesNotMatch(c.text, /in a flat/); assert.doesNotMatch(c.text, /should have/); assert.match(c.text, /Wave A has five smaller waves, so this is a zigzag/);
}));

// Minute wave 1 from 7000 to 7434.50. Its count is good (no close past the top), broken (a close at 7440), or a problem (it says 7500).
const LONG = top => [7020, 7010, {c: 7004, w: 7000}, 7060, 7120, 7180, 7260, 7340, 7400, 7420, {c: 7430, w: START}, {c: 7402, w: 7400}, 7420, {c: top, w: top}, 7420, 7415, 7416, 7417];
test("small cards only hold small moves: nothing from before the wave Minute is in, whether Minute is good, broken or a problem", t => both(turn => {
  for (const [state, top, from] of [["RUNNING", 7433, 7000], ["BROKEN", 7440, 7000], ["PROBLEM", 7440, 7500]]) {
    const s = server(t, turn, [minor(), minute({points: [P(from, 2), P(START, 10)], publishFromUtc: utc(10)})], LONG(top), 11), up = {pattern: "1-5", direction: "UP", parent: IN_2, abcLookedFor: true}, tooBig = /it starts at 2027-01-12 08:\d0, before Minute wave 2, so it is not a small move/, noFit = state === "RUNNING" ? /starts (up|down) but Minute wave 2 goes (down|up)/ : tooBig;
    assert.equal(s.live(12, 14).cards.minute.status, state);
    for (const d of ["micro", "submicro"]) assert.match(says(s.byBot(15, {[d]: {...up, points: [P(7000, 2)]}}, {[d]: []})), noFit, `${state} ${d}`);
    if (state !== "RUNNING") {
      assert.match(says(s.byBot(15, {submicro: {...up, points: [P(7000, 2), P(top, 13)]}}, {submicro: six("2", top, 7000 - top, turn)})), tooBig);
      assert.match(says(s.byBot(15, {submicro: {...up, points: [P(7060, 3), P(top, 13)]}}, {submicro: six("2", top, 7060 - top, turn)})), tooBig, "one candle later is no way round it");
      const back = {pattern: "A-B-C", direction: "DOWN", parent: IN_2, points: [P(top, 13)], lastMove: {from: P(7000, 2), to: P(top, 13), label: "x"}};
      assert.match(says(s.byBot(15, {micro: back}, {micro: six("A", top, 7000 - top, turn)})), /the last move is as big as a whole Minute wave/);
      assert.equal(says(s.byBot(15, {micro: {...up, points: [P(7400, 11)]}}, {micro: []})), "accepted", "from the new bottom");
      good(s.pack(15), "micro", "1");
    }
    if (state === "RUNNING") continue;
    // Nothing on Micro yet: a small count down from the new top.
    const fresh = server(t, turn, [minor(), minute({points: [P(from, 2), P(START, 10)], publishFromUtc: utc(10)})], LONG(top), 11); fresh.live(12, 14);
    assert.equal(says(fresh.byBot(15, {submicro: {...up, direction: "DOWN", points: [P(top, 13)]}}, {submicro: []})), "accepted", state);
    good(fresh.pack(15), "submicro", "1");
  }
}));
test("a count already on the card may go on, also when Brian moved Minute's turn past its start and that Minute broke", t => both(turn => {
  const closes = [{c: 7430, w: START}, 7415, {c: 7402, w: 7400}, {c: 7428, w: 7430}, {c: 7421, w: 7420}, {c: 7432, w: 7433}, 7425, 7424], points = [P(START, 0), P(7400, 2)], s = server(t, turn, [minor(), minute(), micro({correction: "ZIGZAG", points, publishFromUtc: utc(2)})], closes, 3);
  assert.equal(says(s.own(4, {minute: {...sent(minute()), points: [P(7300, -30), P(7430, 3)]}})), "accepted");
  assert.equal(s.live(5, 6).cards.minute.status, "BROKEN");
  assert.equal(says(s.own(6, {submicro: {pattern: "A-B-C", direction: "UP", parent: {degree: "micro", wave: "B"}, points: [P(7400, 2), P(7430, 3), P(7420, 4), P(7433, 5)]}})), "accepted");
  const next = {pattern: "A-B-C", direction: "DOWN", correction: "ZIGZAG", parent: IN_2, points: [...points, P(7433, 5)]}, boxes = {micro: six("C", 7433, -34.5, turn)};
  assert.match(says(s.byBot(7, {micro: {...next, pattern: "W-X-Y", correction: null}}, boxes)), /before Minute wave 2, so it is not a small move/, "another count from there is a new one");
  assert.equal(says(s.byBot(7, {micro: next}, boxes)), "accepted");
  good(s.pack(7), "micro", "C");
}));
test("Minute is done: a small count may start inside its last wave, not before it", t => both(turn => {
  const done = minute({points: [P(7000, -30), P(7100, -25), P(7050, -20), P(7300, -15), P(7200, 2), P(7400, 8)], publishFromUtc: utc(8)}), s = server(t, turn, [minor(), done], [{c: 7230, w: 7190}, 7210, {c: 7205, w: 7200}, 7230, 7260, 7300, 7340, 7370, {c: 7390, w: 7400}, 7380, 7385], 9);
  assert.equal(s.pack(10).cards.minute.status, "DONE");
  const up = n => says(s.byBot(10, {micro: {pattern: "1-5", direction: "UP", parent: {degree: "minor", wave: "1"}, abcLookedFor: true, points: [n]}}, {micro: []}));
  assert.match(up(P(7190, 0)), /before Minute wave 5, so it is not a small move/);
  assert.equal(up(P(7200, 2)), "accepted");
}));
test("Minute has no wave of that name any more: Micro goes on, a Submicro whose Micro moved on needs a new look", () => both(turn => {
  const PARENT_B = {degree: "minute", wave: "B"}, counts = [minute(), micro({parent: PARENT_B}), micro({id: "sub", degree: "submicro", pattern: "1-5", points: [P(START, 0)], parent: {degree: "micro", wave: "C"}})], build = c => buildWaveCards({document: document(c, turn), bars10m: bars([...RUN.slice(0, 5), 7400], turn), barContract: "BBB1", evaluationTimeMs: T0 + 6 * CANDLE + 90000, zonesText: null}).cards;
  const c = build(counts);
  assert.deepEqual([c.micro.status, c.micro.settled, c.submicro.settled], ["RUNNING", true, false]);
  assert.match(c.micro.text, /Warning: The Minute card no longer has a wave B\. This count stands on its own\./);
  assert.match(c.submicro.notSettledBecause.join(), /the Micro card no longer has a wave C, so this count needs a new look/);
  // Brian counts Micro again: the bot's older Submicro does not fit it, and that still needs a new look.
  const old = build([minute(), micro({id: "old", degree: "submicro", ...bot, replaces: null, correction: "ZIGZAG", parent: {degree: "micro", wave: "B"}, publishFromUtc: utc(4)}), micro({publishFromUtc: utc(5)})]);
  assert.deepEqual([old.submicro.status, old.submicro.settled], ["RUNNING", false]);
  assert.match(old.submicro.notSettledBecause.join(), /Micro was counted again after this count, and now .*needs a new look/);
}));

const EQUAL = [{c: 7010, w: 7000}, 7030, 7060, {c: 7098, w: 7100}, 7080, {c: 7052, w: 7050}, 7080, 7120, 7150, {c: 7178, w: 7180}, {c: 7170, w: 7180}, 7120, {c: 7095, w: 7094}, {c: 7097, w: 7096}, 7098, {c: 7099, w: 7100}, {c: 7110, w: 7112}, {c: 7105, w: 7104}, 7106, 7113, 7120];
test("two candles print the same high: naming the other one does not bring a broken count back, under any shape, on any card, after a restart", t => both(turn => {
  const pts = [P(7000, 0), P(7100, 3), P(7050, 5), P(7180, 9)], other = [...pts.slice(0, 3), P(7180, 10)], up = {direction: "UP", parent: null}, s = server(t, turn, [{id: "five", degree: "submicro", ...his, publishFromUtc: utc(10), pattern: "1-5", ...up, points: pts}], EQUAL, 11);
  assert.equal(s.live(12, 18).cards.submicro.broken.close, turn(7095));
  for (const points of [pts, other]) for (const [shape, boxes] of [[{pattern: "A-B-C", correction: "ZIGZAG"}, []], [{pattern: "W-X-Y-X-Z"}, six("X2", 7180, -130, turn)], [{pattern: "1-5"}, six("4", 7180, -130, turn)]])
    assert.match(says(s.idea(18, {prove: line(7112, "ABOVE"), kill: line(7094, "BELOW"), counts: {submicro: {...shape, ...up, points}}}, {submicro: boxes})), /already broken.*The same points under another name are the same count/);
  assert.match(says(s.byBot(18, {micro: {pattern: "A-B-C", correction: "ZIGZAG", ...up, points: other}}, {micro: []})), /already broken/);
  assert.equal(says(s.own(18, {submicro: {pattern: "1-5", ...up, points: other, bringBack: true}})), "accepted", "Brian may, whichever of the two he names");
}));
test("an idea that died is not a new idea when the other candle with the same high is named", t => both(turn => {
  const s = server(t, turn, [{id: "five", degree: "submicro", ...his, publishFromUtc: utc(11), pattern: "1-5", direction: "UP", parent: null, points: [P(7050, 5), P(7180, 9), P(7120, 11)]}], [...EQUAL.slice(0, 11), {c: 7122, w: 7120}, {c: 7045, w: 7044}, 7070, 7075, {c: 7089, w: 7090}, 7085, {c: 7066, w: 7065}, 7076, 7062, 7070, 7072], 12);
  assert.equal(s.live(13, 13).cards.submicro.status, "BROKEN");
  const idea = n => s.idea(n[0], {prove: line(7180, "ABOVE"), kill: line(7065, "BELOW"), counts: {submicro: {pattern: "A-B-C", correction: "ZIGZAG", direction: "DOWN", parent: null, points: [P(7180, n[1]), P(7044, 12)]}}}, {submicro: six("B", 7044, 136, turn)});
  assert.equal(says(idea([19, 9])), "accepted");
  assert.equal(s.live(20, 20).cards.submicro.ideas.allDead, true);
  assert.match(says(idea([21, 10])), /this same count was already an idea and died/);
}));
test("the same prices later are a new count; a break saved before prices were kept is known by its candles", () => both(turn => {
  const doc = document([minute()], turn), pts = [P(7000, 0), P(7100, 3)], c = (points, o = {}) => turned({id: "s", degree: "submicro", ...bot, publishFromUtc: utc(30), pattern: "1-5", direction: "UP", parent: null, points, ...o}, turn), look = x => ({count: x, analysis: analyse(x, doc, "BBB1"), evalMs: Date.parse(utc(40))});
  const memory = replayMemory(); rememberBreak({...look(c(pts)), memory}, {line: "WRONG_IF", what: "x", price: turn(7000), side: "BELOW", contract: "BBB1", close: turn(6999), closeAtUtc: new Date(T0 + 8 * CANDLE).toISOString(), startMs: T0 + 7 * CANDLE});
  const broke = (points, o) => breakOnFile({...look(c(points, o)), memory}) !== null;
  assert.equal(broke([P(7000, 1), P(7100, 4)]), true);
  assert.equal(broke([P(7000, 0), P(7100, 7)]), true, "in the candle that broke it");
  assert.equal(broke([P(7000, 0), P(7100, 8)]), false, "the next candle is a new swing");
  assert.equal(broke([P(7000, 10), P(7100, 13)]), false);
  assert.equal(broke([P(7000, 1), P(7100.25, 4)]), false);
  assert.equal(brokeBefore({...look(c([P(7000, 1), P(7100, 4)])), memory})?.close, turn(6999));
  delete Object.values(memory.data.breaks)[0].prices;
  assert.deepEqual([broke(pts), broke([P(7000, 1), P(7100, 4)])], [true, false]);
}));
