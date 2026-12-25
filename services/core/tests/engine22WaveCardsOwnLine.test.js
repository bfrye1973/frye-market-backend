// Engine 22 card builder: Brian's own line on a running wave (Brian, 12/24: "Make that line 7510 if 7510 breaks our whole Model is broken").
// The real case of 12/21 to 12/24: the turning points and the closes named below are the real ones (ESH7), the candles between them are straight lines, so no
// market data is kept here. Going down and turned over for up, through the real way in (submitCount). Every look is a new process: the memory is read
// from disk each time. Temp folder, no network, no live files. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";
import {forgetProcessMemory, mergeMemory, openMemory, replayMemory} from "../logic/engine22/cards/cardMemory.js";
import {readCounts, undoLastCount} from "../logic/engine22/cards/countStore.js";
import {boxesFor, ratiosFor} from "../logic/engine22/cards/fibs.js";
import {heldLine, smallLineMoved} from "../logic/engine22/cards/ownLine.js";
import {runWaveCardsShadow} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {startCounts} from "../logic/engine22/cards/startCounts.js";
import {submitCount} from "../logic/engine22/cards/submitCount.js";
import {emptyWave} from "../logic/engine22/cards/waveProgress.js";

const CANDLE = 600000, ms = at => Date.parse(`${at.replace(" ", "T")}:00-07:00`), az = t => new Date(t - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const BOTH = [x => x, x => 15000 - x], both = fn => BOTH.forEach(turn => fn(turn)), FLIP = {UP: "DOWN", DOWN: "UP", ABOVE: "BELOW", BELOW: "ABOVE"};
const turned = (v, turn, key = "") => (Array.isArray(v) ? v.map(x => turned(x, turn, key)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, turned(x, turn, k)]))
  : key === "price" && v !== null ? turn(v) : ["direction", "side"].includes(key) && turn(1) < turn(0) ? FLIP[v] : v);
const ROLLS = [{from: "ESZ6", to: "ESH7", points: 63.75, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], utcOf = at => new Date(ms(at) + CANDLE + 95000).toISOString();
const [TOP, A, W, X, Ya, Yb, HIGH] = [[7434.5, "2026-12-21 07:30"], [7344.25, "2026-12-22 10:30"], [7398.75, "2026-12-22 16:10"], [7353.75, "2026-12-22 19:30"], [7413.75, "2026-12-23 07:40"], [7379.25, "2026-12-23 08:20"], [7499.75, "2026-12-24 10:20"]];
// The closes that matter are the real ones: the first past 7434.50, the last good one, and the one past 7490.25.
const REAL = {"2026-12-23 13:30": 7430, "2026-12-23 13:40": 7435.5, "2026-12-24 08:10": 7490, "2026-12-24 08:20": 7491.75, "2026-12-24 08:50": 7493.25, "2026-12-24 09:20": 7497.25, "2026-12-24 09:30": 7489.75, "2026-12-24 10:20": 7497, "2026-12-24 11:10": 7490.25};
const LAST = ms("2026-12-24 11:10");
/** One candle every 10 minutes, straight from stop to stop. A turn is only a wick. Then `more` ([close, wick?] each) after 11:10. */
function candles(more, turn, inA = []) {
  const turns = [TOP, ...inA, A, W, X, Ya, Yb, HIGH], stops = [...turns.map(([p, at], i) => ({t: ms(at), wick: p, p: p + (i % 2 ? 3 : -3)})), ...Object.entries(REAL).map(([at, p]) => ({t: ms(at), p}))].sort((a, b) => a.t - b.t || (a.wick ? 1 : -1)), out = [];
  for (let t = stops[0].t; t <= LAST; t += CANDLE) {
    const b = stops.find(s => s.t >= t), a = stops.filter(s => s.t <= t).at(-1), c = a.t === b.t ? b.p : Math.round((a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t)) * 4) / 4;
    const wick = stops.find(s => s.t === t && s.wick)?.wick ?? c;
    out.push([t, REAL[az(t)] ?? c, wick]);
  }
  more.forEach(([c, wick = c], i) => out.push([LAST + (i + 1) * CANDLE, c, wick]));
  return out.map(([t, c, w]) => { const [close, wick] = [turn(c), turn(w)]; return {time: t / 1000, open: close, high: Math.max(close, wick), low: Math.min(close, wick), close}; });
}
const P = ([price, at]) => ({price, contract: "ESH7", at}), line = (price, side = "ABOVE", contract = "ESH7") => ({price, contract, side});
const owner = {madeBy: "owner", words: "test", publishFromUtc: "2026-12-22T18:00:00Z"}, IN_2 = {degree: "minute", wave: "2"}, IN_B = {degree: "micro", wave: "B"};
const MICRO = {pattern: "A-B-C", direction: "DOWN", parent: IN_2, points: [TOP, A].map(P)}, MINUTE = {pattern: "1-5", direction: "UP", parent: null, points: [P([6922.25, "2026-11-30 07:30"]), P(TOP)]};
const SUB = {pattern: "W-X-Y", direction: "UP", parent: IN_B, points: [A, W, X].map(P)}, SUB_DONE = {...SUB, points: [A, W, X, HIGH].map(P)}, B_OVER = {...MICRO, points: [TOP, A, HIGH].map(P)};
const says = r => (r.accepted || r.ok ? "accepted" : r.reasons.join("; "));

function server(t, turn, {more = [], micro = {}, from = "2026-12-22 11:10", inA = []} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22ownline-")), storePath = path.join(dir, "counts.json"), memoryPath = path.join(dir, "memory.json"), seedPath = path.join(dir, "seed.json"), all = candles(more, turn, inA);
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(seedPath, JSON.stringify({schema: "engine22.waveCounts.v1", rolls: ROLLS, priceRange: {min: 100, max: 90000}, ideas: [],
    counts: turned([{id: "minute", degree: "minute", ...owner, ...MINUTE}, {id: "micro", degree: "micro", ...owner, ...MICRO, ...micro}], turn)}));
  const when = at => (typeof at === "number" ? LAST + at * CANDLE : ms(at));
  /** at = the candle that just finished; since = the feed only holds candles from here on. */
  const look = (at, since = "2026-12-21 07:30") => { forgetProcessMemory(); return {bars10m: all.filter(b => b.time * 1000 <= when(at) && b.time * 1000 >= when(since)), barContract: "ESH7", nowMs: when(at) + CANDLE + 90000, storePath, memoryPath, zoneFile: path.join(dir, "none")}; };
  assert.equal(startCounts({...look(from), seedPath, words: "start"}).reasons, undefined);
  const pack = (at, since) => { const l = look(at, since); return runWaveCardsShadow({env: {ENGINE22_CARD_BUILDER_SHADOW: "on"}, evaluationTimeMs: l.nowMs, ...l}); };
  const submit = (at, counts, rest) => { const now = pack(at); return submitCount({...look(at), submission: {replaces: Object.fromEntries(Object.keys(counts).map(d => [d, now.cards[d].countId])), status: "CURRENT", counts: turned(counts, turn), ...rest}}); };
  const own = (at, counts, rest = {}) => submit(at, counts, {author: "owner", words: "Make that line 7510", ...rest}), byBot = (at, counts, boxes = {}, rest = {}) => submit(at, counts, {author: "bot", reason: "x", boxes, ...rest});
  const undo = (at, by) => { const l = look(at), memory = openMemory({file: memoryPath}); const r = undoLastCount({...l, memory, by, words: by === "owner" ? "undo" : null, reason: "undo"}); memory.save(); return r; };
  return {pack, own, byBot, undo, look, file: () => JSON.parse(fs.readFileSync(memoryPath, "utf8")), doc: () => readCounts({storePath}).document};
}
const state = (p, ...cards) => cards.map(d => [p.cards[d].status, p.cards[d].wave, p.cards[d].settled]), RUN = [["RUNNING", "2", true], ["RUNNING", "B", true]], DEAD = [["BROKEN", null, false], ["BROKEN", null, false]], two = p => state(p, "minute", "micro");
const reader = (p, d) => p.todayShapes.ownerNov29LowerDegree[d], at = (turn, x) => turn(x).toFixed(2);
const six = (wave, base, size, turn) => boxesFor({base: turn(base), size: turn(size) - turn(0), ratios: ratiosFor("micro", wave)}).map(b => b.price);
const B_NOW = {pattern: "1-5", direction: "UP", parent: null, abcLookedFor: true, points: [P(A)]}, LINE = {...MICRO, ownLine: line(7510)}, GIVEN = "2026-12-24 07:00";

test("the real case: with 7510 given in time Minute 2 and Micro B stay good through 12/24, one number on both cards, also for today's readers", t => both(turn => {
  const s = server(t, turn, {more: [[7500], [7510], [7505, 7512], [7506]]});
  assert.equal(says(s.own(GIVEN, {micro: LINE})), "accepted");
  const p = s.pack("2026-12-24 08:20"), {minute, micro} = p.cards;
  assert.deepEqual(two(p), RUN, `${minute.text}\n${micro.text}`);
  assert.match(micro.text, new RegExp(`^Brian's own line ${at(turn, 7510)} \\(normal ${at(turn, 7490.25)}\\)$`, "m"));
  assert.match(minute.text, new RegExp(`^Brian's own line ${at(turn, 7510)} \\(normal ${at(turn, 7490.25)}\\), given on Micro wave B$`, "m"));
  assert.match(minute.text, new RegExp(`Wave 2 closed past the start ${at(turn, 7434.5)}.*Brian's own line ${at(turn, 7510)} is the line now, not the start`));
  assert.deepEqual([minute.wrongIf.price, micro.limit.price, micro.wrongIf.price], [turn(7510), turn(7510), turn(7344.25)]);
  assert.deepEqual([reader(p, "minute").ownerCountStatus, reader(p, "minute").invalidation.price, reader(p, "micro").ownerCountStatus, reader(p, "micro").hardLimit.price], ["CURRENT", turn(7510), "CURRENT", turn(7510)]);
  assert.deepEqual(two(s.pack("2026-12-24 11:10")), RUN);
  assert.deepEqual(two(s.pack(2)), RUN, "a close on 7510.00 is not past it");
  const wick = s.pack(3);
  assert.deepEqual(two(wick), RUN);
  for (const d of ["minute", "micro"]) assert.match(wick.cards[d].text, new RegExp(`Warning: A candle wicked past Brian's own line ${at(turn, 7510)} \\(${at(turn, 7512)}\\) and closed back\\. The count is still good\\.`));
  assert.deepEqual(two(s.pack(4, 1)), RUN, "after a restart, with the old candles gone");
}));
test("a close at 7510.25 breaks both, and they stay broken after a restart", t => both(turn => {
  const s = server(t, turn, {more: [[7510.25], [7480], [7470], [7471]]});
  assert.equal(says(s.own(GIVEN, {micro: {...MICRO, ownLine: line(7498)}})), "accepted");
  assert.match(s.pack("2026-12-24 10:20").cards.micro.text, /Warning: A candle wicked past Brian's own line/);
  assert.equal(says(s.own("2026-12-24 10:30", {micro: LINE})), "accepted", "he moves it, and that is the one that counts");
  assert.deepEqual(two(s.pack(0)), RUN);
  assert.doesNotMatch(s.pack(0).cards.micro.text + s.pack(0).cards.minute.text, /wicked past/, "a wick past the other line is not a wick past this one");
  const p = s.pack(1);
  assert.deepEqual(two(p), DEAD);
  for (const d of ["minute", "micro"]) assert.deepEqual([p.cards[d].broken.close, p.cards[d].broken.price], [turn(7510.25), turn(7510)]);
  assert.deepEqual(two(s.pack(4, 3)), DEAD);
  assert.match(says(s.own(4, {micro: LINE})), /already broken, a 10-minute candle closed .* To bring it back, say so \(bringBack\)/, "the same line again brings nothing back");
  assert.equal(says(s.own(4, {micro: {...LINE, bringBack: true}})), "accepted");
  assert.deepEqual(state(s.pack(4), "minute", "micro").map(x => x[0]), ["BROKEN", "RUNNING"], "Minute went at this same line: Brian brings it back himself");
}));
test("without his line, both break on 7491.75 as always", t => both(turn => {
  const s = server(t, turn);
  s.pack("2026-12-24 08:10");
  const p = s.pack("2026-12-24 08:20");
  assert.deepEqual(two(p), DEAD);
  assert.deepEqual([p.cards.minute.broken.price, p.cards.micro.broken.price], [turn(7490.25), turn(7490.25)]);
  assert.doesNotMatch(p.cards.micro.text + p.cards.minute.text, /own line/);
}));
test("given after the normal line broke: his line brings Micro B back and Minute 2 with it, on record, and from then on 7510 decides", t => both(turn => {
  const s = server(t, turn, {more: [[7495], [7496], [7510.25], [7480], [7481], [7482]]});
  assert.deepEqual(two(s.pack("2026-12-24 09:00")), DEAD);
  assert.match(says(s.own("2026-12-24 09:10", {micro: MICRO})), /already broken/, "the same count without a line is still broken");
  assert.match(says(s.own("2026-12-24 09:20", {micro: {...MICRO, ownLine: line(7491)}})), /already broken/, "a line price already closed past helps nothing");
  assert.deepEqual(two(s.pack("2026-12-24 09:20")), DEAD);
  assert.equal(says(s.own("2026-12-24 09:20", {micro: {...MICRO, points: [TOP, X].map(P), ownLine: line(7510)}})), "accepted");
  assert.deepEqual(state(s.pack("2026-12-24 09:20"), "minute", "micro").map(x => x[0]), ["BROKEN", "RUNNING"], "a line on another small count is no answer to this break");
  const r = s.own("2026-12-24 09:30", {micro: LINE});
  assert.equal(says(r), "accepted");
  assert.deepEqual(two(r.pack), RUN);
  s.pack("2026-12-24 10:30");
  assert.deepEqual(two(s.pack("2026-12-24 11:10", "2026-12-24 10:00")), RUN, "after a restart, the close that broke it no longer on hand");
  assert.match(s.pack(1).cards.micro.text, /This count broke before: 10-minute close .* Brian counted it again\./);
  assert.match(s.pack(1).cards.minute.text, /This count broke before: 10-minute close .* Brian gave the smaller wave another line, or counted it again\./);
  const h = s.doc().history.at(-1);
  assert.deepEqual([h.by, h.words, h.changes[0].ownLine], ["owner", "Make that line 7510", turned(line(7510), turn)]);
  assert.equal(Object.values(s.file().breaks).filter(b => b.price === turn(7490.25)).length, 2, "the old breaks stay on file");
  const gone = s.pack(3);
  assert.deepEqual(two(gone), DEAD);
  assert.deepEqual([gone.cards.minute.broken.price, gone.cards.minute.broken.close], [turn(7510), turn(7510.25)]);
  assert.deepEqual(two(s.pack(5, 5)), DEAD, "with only a later candle on hand");
  assert.equal(says(s.own(5, {micro: {...MICRO, ownLine: line(7530)}})), "accepted", "and he may give another one");
  assert.deepEqual(two(s.pack(6, 6)), RUN);
}));
test("the bot can not give, move or drop the line, not in a count, an idea or an undo; it stays when Brian sends the count again without it", t => both(turn => {
  const s = server(t, turn), no = /only Brian can give a wave a line of his own, or take it off/;
  assert.equal(says(s.own(GIVEN, {micro: LINE, submicro: SUB})), "accepted");
  for (const ownLine of [line(7530), line(7490.25), null]) assert.match(says(s.byBot("2026-12-24 07:10", {micro: {...MICRO, ownLine}})), no);
  const idea = {name: "x", prove: line(7500), kill: line(7400, "BELOW"), counts: {micro: {...MICRO, ownLine: line(7530)}}};
  assert.match(says(s.byBot("2026-12-24 07:10", {micro: MICRO}, {}, {status: "NOT_PROVEN", counts: undefined, ideas: [turned(idea, turn)]})), no);
  assert.match(says(s.own("2026-12-24 07:10", {micro: MICRO}, {status: "NOT_PROVEN", counts: undefined, ideas: [turned(idea, turn)]})), /a line of Brian's own goes with a count, not with an idea/);
  assert.match(says(s.byBot("2026-12-24 07:10", {micro: {...MICRO, ownLines: [{wave: "B", ...line(7530)}]}})), /a field that does not belong there: ownLines/);
  assert.equal(says(s.own("2026-12-24 07:20", {micro: MICRO})), "accepted");
  assert.deepEqual(two(s.pack("2026-12-24 08:20")), RUN);
}));
test("Brian takes it off: the normal line is back, and he can not when a close already went past that", t => both(turn => {
  const s = server(t, turn);
  assert.equal(says(s.own(GIVEN, {micro: LINE})), "accepted");
  assert.equal(says(s.own("2026-12-24 07:10", {micro: {...MICRO, ownLine: null}})), "accepted");
  assert.equal(s.doc().history.at(-1).changes[0].ownLine, "taken off");
  assert.equal(s.pack("2026-12-24 07:10").cards.micro.limit.price, turn(7490.25));
  assert.equal(says(s.undo("2026-12-24 07:20", "owner")), "accepted", "an undo brings it back");
  assert.equal(s.pack("2026-12-24 08:20").cards.micro.limit.price, turn(7510));
  assert.match(says(s.own("2026-12-24 08:30", {micro: {...MICRO, ownLine: null}})), /already broken/);
  assert.deepEqual(two(s.pack("2026-12-24 09:00")), RUN);
}));
test("the wave ends: the bot takes the count further, the line is gone from Micro, the finished wave is still judged by it; taking the end back brings it back", t => both(turn => {
  const s = server(t, turn, {more: [[7485], [7480], [7478], [7470], [7465]]}), boxes = {micro: six("C", 7499.75, -90.25, turn)};
  assert.equal(says(s.own(GIVEN, {micro: LINE, submicro: SUB})), "accepted");
  assert.equal(says(s.own("2026-12-24 11:10", {submicro: SUB_DONE})), "accepted");
  assert.match(says(s.byBot(1, {micro: {...B_OVER, correction: "FLAT"}}, boxes)), /wave B went too far \(10-minute close/, "his line does not go along on a count that is not his");
  assert.equal(says(s.byBot(1, {micro: B_OVER}, boxes)), "accepted");
  const p = s.pack(1), {micro, minute} = p.cards;
  assert.deepEqual([micro.status, micro.wave, micro.ownLines, micro.limit], ["RUNNING", "C", [], null], micro.text);
  assert.doesNotMatch(micro.text, /own line/);
  assert.deepEqual([minute.status, minute.wave, minute.wrongIf.price], ["RUNNING", "2", turn(7510)], "Minute goes on with the number of that same a-b-c");
  assert.equal(says(s.undo(2, "bot")), "accepted");
  assert.deepEqual([s.pack(2).cards.micro.wave, s.pack(2).cards.micro.limit.price], ["B", turn(7510)], "a step back by the bot keeps Brian's line");
  assert.equal(says(s.byBot(3, {micro: B_OVER}, boxes)), "accepted");
  assert.equal(s.pack(4, 3).cards.micro.wave, "C");
  // Another count of the same card starts without it.
  assert.equal(says(s.own(4, {micro: {...MICRO, points: [P(HIGH)], lastMove: {from: P(A), to: P(HIGH), label: "x"}}})), "accepted");
  assert.deepEqual(s.doc().counts.at(-1).ownLines, undefined);
}));
test("a wave with his line on its start: the start no longer breaks it, the bot may end it, and a bigger wave can have one too", t => both(turn => {
  // Minute 2 itself: 7510 in place of its start, while Micro B keeps its own normal line.
  const s = server(t, turn);
  assert.equal(says(s.own("2026-12-23 12:00", {minute: {...MINUTE, ownLine: line(7510)}})), "accepted");
  const p = s.pack("2026-12-24 08:20");
  assert.deepEqual([p.cards.minute.status, p.cards.minute.settled, p.cards.minute.wrongIf.price, p.cards.micro.status], ["RUNNING", true, turn(7510), "BROKEN"]);
  assert.match(p.cards.minute.text, new RegExp(`^Brian's own line ${at(turn, 7510)} \\(normal ${at(turn, 7434.5)}\\)$`, "m"));
  // Submicro Y with a line below its start 7353.75, a close under the start, and then the bot ends Y.
  const more = [[7440], [7400], [7352], [7360], [7450], [7501, 7502], [7490], [7491]], y = server(t, turn, {more}), low = {...SUB, ownLine: line(7350, "BELOW")};
  assert.equal(says(y.own(GIVEN, {micro: LINE, submicro: low})), "accepted");
  const sub = y.pack(6).cards.submicro;
  assert.deepEqual([sub.status, sub.wave, sub.wrongIf.price], ["RUNNING", "Y", turn(7350)], sub.text);
  assert.equal(says(y.byBot(7, {submicro: {...SUB, points: [A, W, X, [7502, az(LAST + 6 * CANDLE)]].map(P)}}, {submicro: []})), "accepted");
}));
test("a line on Minute 2 itself judges every close, also those that were good only as a flat before; a line inside the start of Minute 2 is Micro's alone", t => both(turn => {
  const s = server(t, turn), at_ = "2026-12-24 08:00";
  assert.ok(s.pack(at_).cards.minute.flatOnly.closedPast);
  assert.match(says(s.own(at_, {minute: {...MINUTE, ownLine: line(7450)}})), /already broken/);
  assert.equal(says(s.own(at_, {minute: {...MINUTE, ownLine: line(7510)}})), "accepted");
  assert.deepEqual([s.pack("2026-12-24 08:20").cards.minute.settled, s.pack("2026-12-24 08:20").cards.minute.flatOnly], [true, null]);
  const near = server(t, turn);
  assert.equal(says(near.own("2026-12-23 12:00", {micro: {...MICRO, ownLine: line(7430)}})), "accepted");
  assert.equal(near.pack("2026-12-23 13:30").cards.micro.limit.price, turn(7430));
  assert.equal(near.pack("2026-12-23 13:30").cards.minute.wrongIf.price, turn(7434.5));
}));
test("Brian's line on Minute 2 and an old doubt about its flat: he gave the line, so there is nothing left to look at", t => both(turn => {
  const bars = candles([], turn), counts = [{id: "minute", degree: "minute", ...owner, ...MINUTE}, {id: "micro", degree: "micro", ...owner, ...MICRO}], memory = replayMemory(), from = utcOf("2026-12-24 07:00");
  const show = (at_, list) => buildWaveCards({document: {schema: "engine22.waveCounts.v1", rolls: ROLLS, priceRange: {min: 100, max: 90000}, ideas: [], counts: turned(list, turn)}, bars10m: bars.filter(b => b.time * 1000 <= ms(at_)), barContract: "ESH7", evaluationTimeMs: ms(at_) + CANDLE + 90000, memory}).cards.minute;
  assert.ok(show("2026-12-24 07:00", counts).flatOnly.closedPast);
  const his = show("2026-12-24 08:00", [...counts, {id: "minute2", degree: "minute", ...owner, ...MINUTE, publishFromUtc: from, ownLines: [{wave: "2", ...line(7510)}]}]);
  assert.deepEqual([his.status, his.settled, his.flatOnly], ["RUNNING", true, null], his.text);
}));
test("only a line Brian gave after the break takes back the break of the bigger wave", () => {
  const b = {inside: {degree: "micro", pattern: "A-B-C", direction: "DOWN", points: MICRO.points}, side: "ABOVE", price: 7490.25, contract: "ESH7", closeAtUtc: "2026-12-24T15:30:00.000Z"}, entry = o => ({id: "m", degree: "micro", madeBy: "owner", words: "test", reason: "x", ...MICRO, publishFromUtc: "2026-12-24T16:00:00.000Z", ownLines: [{wave: "B", ...line(7510)}], ...o});
  const moved = (o, more = {}) => smallLineMoved({...b, ...more}, {doc: {rolls: ROLLS, priceRange: {min: 100, max: 90000}, counts: [entry(o)]}, rolls: ROLLS, evalMs: Date.parse("2026-12-24T17:00:00Z")});
  assert.equal(moved({}), true);
  for (const o of [{madeBy: "bot"}, {publishFromUtc: "2026-12-24T15:00:00.000Z"}, {publishFromUtc: "2026-12-24T18:00:00.000Z"}, {ownLines: undefined}, {ownLines: [{wave: "B", ...line(7490.25)}]}, {ownLines: [{wave: "B", ...line(7510, "BELOW")}]}, {direction: "UP"}, {degree: "submicro"}]) assert.equal(moved(o), false, JSON.stringify(o));
  assert.equal(moved({}, {inside: undefined}), false);
});
test("an A of five waves: his line still counts, for both cards, and nothing about three or five is asked any more", t => both(turn => {
  for (const correction of ["ZIGZAG", null]) {
    const s = server(t, turn);
    assert.equal(says(s.own("2026-12-23 12:00", {micro: {...LINE, correction}})), "accepted");
    const p = s.pack("2026-12-24 08:20");
    assert.deepEqual(two(p), RUN, p.cards.minute.text);
    assert.doesNotMatch(p.cards.minute.text + p.cards.micro.text, /Nobody can tell/);
    assert.deepEqual(p.cards.micro.ownLines[0].normal, turn(correction ? 7434.5 : 7490.25));
  }
  // Seen later, from the Submicro counts: A had five. The close past the start was allowed by Brian, so it stays allowed.
  const inA = [[7400, "2026-12-21 13:00"], [7425, "2026-12-21 19:00"], [7370, "2026-12-22 04:00"], [7385, "2026-12-22 07:00"]], s = server(t, turn, {inA}), five = {pattern: "1-5", direction: "DOWN", parent: {degree: "micro", wave: "A"}, points: [TOP, ...inA, A].map(P)};
  assert.equal(says(s.own("2026-12-23 12:00", {micro: LINE})), "accepted");
  assert.deepEqual(two(s.pack("2026-12-24 07:00")), RUN);
  assert.equal(says(s.own("2026-12-24 07:10", {submicro: five})), "accepted");
  assert.deepEqual(two(s.pack("2026-12-24 08:20")), RUN, s.pack("2026-12-24 08:20").cards.minute.text);
  assert.equal(says(s.own("2026-12-24 08:30", {micro: B_NOW})), "accepted");
  assert.equal(s.pack("2026-12-24 08:30").cards.minute.status, "RUNNING", "also when Micro is counted another way after that");
}));
test("a line that cannot be used is refused by name; one written in the old contract is the same price", t => both(turn => {
  const s = server(t, turn), send = (ownLine, more = {}) => says(s.own(GIVEN, {micro: {...MICRO, ownLine, ...more}}));
  assert.match(send(line(7510.1)), /Brian's own line, price is not on a quarter point/);
  assert.match(send(line(7510, "ABOVE", "ESX1")), /Brian's own line, does not say a known contract/);
  assert.match(send(line(7510, "UP")), /Brian's own line does not say ABOVE or BELOW/);
  assert.match(send(line(null)), /Brian's own line, price is missing/);
  assert.match(says(s.own(GIVEN, {submicro: {...SUB_DONE, points: [A, W, X, Ya].map(P), ownLine: line(7510)}})), /Submicro: no wave is running in this count/);
  const old = turn === BOTH[0] ? 7510 - 63.75 : 7510 + 63.75; // turned over, the change of contract is still 63.75 up
  assert.equal(says(s.own(GIVEN, {micro: {...MICRO, ownLine: line(old, "ABOVE", "ESZ6")}})), "accepted");
  assert.equal(s.pack("2026-12-24 08:20").cards.minute.wrongIf.price, turn(7510));
}));
test("a bad line in the count file is a problem on the card, never a line", () => {
  const micro = ownLines => ({id: "micro", degree: "micro", ...owner, ...MICRO, ownLines}), text = c => buildWaveCards({document: {schema: "engine22.waveCounts.v1", rolls: ROLLS, priceRange: {min: 100, max: 90000}, ideas: [], counts: [c]}, bars10m: candles([], x => x), barContract: "ESH7", evaluationTimeMs: LAST + CANDLE + 90000}).cards.micro;
  const his = {wave: "B", ...line(7510)};
  assert.equal(text(micro([his])).limit.price, 7510);
  assert.match(text({...micro([his]), madeBy: "bot", reason: "x", replaces: null, correction: "FLAT"}).text, /Problem: only Brian can give a wave a line of his own/);
  for (const list of [[{...his, wave: "C"}], [{...his, wave: "Q"}], [his, his], [null]]) assert.match(text(micro(list)).text, /Problem: Brian's own line is not on a wave of this count/);
});
test("two processes at once: that a close was allowed by Brian's line is not lost when the memories are joined", () => {
  const close = startMs => ({close: 7440, closeAtUtc: new Date(startMs + CANDLE).toISOString(), startMs}), wave = room => ({...replayMemory().data, waves: {w: {...emptyWave(true, "ESH7"), room}}}), inside = {degree: "micro"};
  const plain = {first: close(1e12), lastMs: 1e12, as: "a flat", inside}, his = {first: close(1e12 + CANDLE), lastMs: 1e12 + CANDLE, as: "a flat", inside, own: true};
  for (const [a, b] of [[plain, his], [his, plain]]) assert.equal(mergeMemory(wave(a), wave(b)).waves.w.room.own, true);
});
// Last review of 12/25: his number sat on the Micro count only, so another count on Micro made Minute 2 fall back to 7434.50 and break, with 7510 never hit.
const up1 = {idea: (points = [P(A)]) => ({pattern: "1-5", direction: "UP", parent: null, abcLookedFor: true, points})}, off = c => ({...c, ownLine: null}), min = p => [p.cards.minute.status, p.cards.minute.wave, p.cards.minute.wrongIf?.price ?? null, p.cards.minute.settled];
const HOLDS = turn => ["RUNNING", "2", turn(7510), true];
/** His line on Micro B, a finished Submicro, the bot ends Micro B at 7499.75, and Micro C breaks on the close 7502. */
function endedTooEarly(t, turn, rest) {
  const s = server(t, turn, {more: [[7485], [7502, 7503], [7495], [7494], ...rest]});
  assert.equal(says(s.own(GIVEN, {micro: LINE, submicro: SUB})), "accepted");
  assert.equal(says(s.own("2026-12-24 11:10", {submicro: SUB_DONE})), "accepted");
  assert.equal(says(s.byBot(1, {micro: B_OVER}, {micro: six("C", 7499.75, -90.25, turn)})), "accepted");
  assert.deepEqual([s.pack(2).cards.micro.status, min(s.pack(2))], ["BROKEN", HOLDS(turn)]);
  const idea = turned({name: "B goes on", prove: line(7503), kill: line(7344.25, "BELOW"), counts: {micro: up1.idea()}}, turn);
  assert.equal(says(s.byBot(4, {micro: up1.idea()}, undefined, {status: "NOT_PROVEN", counts: undefined, boxes: undefined, ideas: [{...idea, boxes: {micro: []}}]})), "accepted");
  return s;
}
test("Minute 2 holds 7510 when the bot ends Micro B too early and its idea becomes the count; only a close past 7510 breaks it", t => both(turn => {
  const s = endedTooEarly(t, turn, [[7504], [7507], [7510], [7510.25], [7480], [7481]]);
  for (const [n, since] of [[4, 0], [5, 0], [6, 6], [7, 7]]) { // the last two: started again with one candle on hand
    const p = s.pack(n, since);
    assert.deepEqual(min(p), HOLDS(turn), p.cards.minute.text);
    assert.match(p.cards.minute.text, new RegExp(`^Brian's own line ${at(turn, 7510)} .*, given on Micro wave B$`, "m"));
    assert.deepEqual([reader(p, "minute").ownerCountStatus, reader(p, "minute").invalidation.price], ["CURRENT", turn(7510)]);
  }
  assert.ok(s.pack(7).cards.micro.provenByPrice, "the bot's idea is the Micro count now");
  const gone = s.pack(8).cards.minute;
  assert.deepEqual([gone.status, gone.broken.close, gone.broken.price, gone.broken.what], ["BROKEN", turn(7510.25), turn(7510), "Brian's own line"]);
  assert.equal(s.pack(9, 9).cards.minute.status, "BROKEN");
  assert.equal(says(s.own(9, {minute: {...MINUTE, ownLine: line(7530)}})), "accepted", "a new number, now on Minute 2 itself");
  assert.deepEqual([min(s.pack(10, 10))[0], min(s.pack(10, 10))[2]], ["RUNNING", turn(7530)]);
}));
test("Brian puts another count on Micro himself: Minute 2 keeps 7510 until he changes it, takes it off, or ends wave 2", t => both(turn => {
  const begin = () => { const s = server(t, turn, {more: [[7440], [7436], [7430], [7425], [7420]]}); assert.equal(says(s.own(GIVEN, {micro: LINE})), "accepted"); return s; };
  const s = begin();
  assert.equal(says(s.own("2026-12-24 07:30", {micro: up1.idea()})), "accepted");
  for (const x of ["2026-12-24 07:30", "2026-12-24 08:20", "2026-12-24 11:10"]) assert.deepEqual(min(s.pack(x)), HOLDS(turn), s.pack(x).cards.minute.text);
  assert.equal(says(s.own("2026-12-24 11:10", {micro: off(up1.idea())})), "accepted");
  assert.deepEqual(min(s.pack("2026-12-24 11:10")), HOLDS(turn), "nothing was on that count, so nothing was taken off");
  assert.match(says(s.own(1, {minute: off(MINUTE)})), /already broken/, "a close already went past the normal line");
  assert.deepEqual(min(s.pack(1)), HOLDS(turn));
  // Another number, on another small count of this same wave 2.
  assert.equal(says(s.own(2, {micro: {...MICRO, points: [TOP, X].map(P), ownLine: line(7520)}})), "accepted");
  assert.equal(min(s.pack(2))[2], turn(7520));
  assert.equal(says(s.own(3, {micro: up1.idea()})), "accepted");
  assert.equal(min(s.pack(3))[2], turn(7520), "the newest number is the one it holds");
  // Wave 2 is over: wave 3 has its own start as the line, and the number is gone. Taking that end back brings it back.
  assert.equal(says(s.own(4, {minute: {...MINUTE, points: [...MINUTE.points, P(A)]}})), "accepted");
  assert.deepEqual(min(s.pack(4)).slice(0, 3), ["RUNNING", "3", turn(7344.25)]);
  assert.doesNotMatch(s.pack(4).cards.minute.text, /own line/);
  assert.equal(says(s.own(5, {minute: MINUTE})), "accepted");
  assert.equal(min(s.pack(5))[2], turn(7520));
}));
test("the number goes when Brian takes it off, undoes it or moves it short of the start of Minute 2, and a resent count does not bring it back", t => both(turn => {
  const before = "2026-12-23 12:00", then = "2026-12-23 12:10", last = "2026-12-23 12:20", start = {micro: LINE};
  const begin = () => { const s = server(t, turn); assert.equal(says(s.own(before, start)), "accepted"); assert.equal(min(s.pack(before))[2], turn(7510)); return s; };
  const normal = turn(7490.25), a = begin();
  assert.equal(says(a.own(then, {micro: off(MICRO)})), "accepted");
  assert.equal(min(a.pack(then))[2], normal, "off the small wave it was given on");
  const b = begin();
  assert.equal(says(b.own(then, {minute: off(MINUTE)})), "accepted");
  assert.deepEqual([min(b.pack(then))[2], b.pack(then).cards.micro.limit.price], [normal, turn(7510)], "off Minute 2 alone");
  assert.equal(says(b.own(last, {micro: MICRO})), "accepted");
  assert.equal(min(b.pack(last))[2], normal, "he said nothing new about a line");
  const c = begin();
  assert.equal(says(c.own(then, {micro: {...MICRO, ownLine: line(7430)}})), "accepted");
  assert.equal(min(c.pack(then))[2], turn(7434.5));
  const d = begin();
  assert.equal(says(d.undo(then, "owner")), "accepted");
  assert.equal(min(d.pack(then))[2], normal);
  const e = begin();
  assert.equal(says(e.own(then, {micro: {...MICRO, ownLine: line(7520)}})), "accepted");
  assert.equal(says(e.undo(last, "owner")), "accepted");
  assert.equal(min(e.pack(last))[2], turn(7510), "one step back is his number before that");
}));
test("the bot may not write another count over a live wave with Brian's line, how far it went or not; it may end it the normal way", t => both(turn => {
  const T = n => az(LAST + n * CANDLE), more = [[7530], [7548, 7550], [7540], [7535], [7536], [7537]], s = server(t, turn, {more}), mine = {...MICRO, ownLine: line(7600)}, no = /Brian gave wave B a line of his own and it still holds/;
  assert.equal(says(s.own(GIVEN, {micro: mine, submicro: SUB})), "accepted");
  assert.match(says(s.byBot("2026-12-24 11:10", {micro: {...up1.idea([P(HIGH)]), direction: "DOWN"}}, {micro: []})), no);
  const down = {...up1.idea([P([7550, T(2)])]), direction: "DOWN"};
  for (const n of [3, 4]) {
    assert.ok(s.pack(n).cards.micro.runningPoints > 200);
    assert.match(says(s.byBot(n, {micro: down}, {micro: []})), no, "205.75 points is no way around it");
  }
  assert.deepEqual([min(s.pack(4))[2], s.pack(4).cards.micro.limit.price], [turn(7600), turn(7600)]);
  const over = {...MICRO, points: [TOP, A, [7550, T(2)]].map(P)}, box = {micro: six("C", 7550, -90.25, turn)};
  assert.match(says(s.byBot(5, {micro: over}, box)), /wave B is called finished, but the Submicro count does not show/, "not before the smaller waves show it");
  assert.equal(says(s.byBot(5, {submicro: {...SUB, points: [A, W, X, [7550, T(2)]].map(P)}}, {submicro: []})), "accepted");
  assert.equal(says(s.byBot(6, {micro: over}, box)), "accepted");
  assert.deepEqual([s.pack(6).cards.micro.wave, min(s.pack(6))[2]], ["C", turn(7600)]);
}));
test("a line on a Submicro wave holds for the Micro wave it is in, after that Submicro wave ended too", t => both(turn => {
  // Submicro b with a line at 7340, below the start 7344.25 of Micro B; a close at 7342, and then b is over.
  const T = n => az(LAST + n * CANDLE), more = [[7400], [7342, 7341], [7380], [7430], [7448, 7450], [7440], [7430], [7425], [7339.75], [7345]], s = server(t, turn, {more});
  const sub = {pattern: "A-B-C", direction: "UP", parent: IN_B, points: [P(A), P(HIGH)], ownLine: line(7340, "BELOW")};
  assert.equal(says(s.own("2026-12-24 11:10", {micro: {...MICRO, ownLine: line(7510)}, submicro: sub})), "accepted");
  let p = s.pack(2);
  assert.deepEqual([p.cards.micro.status, p.cards.micro.wave, p.cards.micro.wrongIf.price], ["RUNNING", "B", turn(7340)], p.cards.micro.text);
  assert.match(p.cards.micro.text, new RegExp(`^Brian's own line ${at(turn, 7340)} \\(normal ${at(turn, 7248.25)}\\), given on Submicro wave B$`, "m"));
  assert.equal(says(s.own(3, {submicro: {...sub, ownLine: undefined, points: [P(A), P(HIGH), P([7341, T(2)])]}})), "accepted");
  p = s.pack(8, 8);
  assert.deepEqual([p.cards.micro.status, p.cards.micro.wrongIf.price], ["RUNNING", turn(7340)]);
  assert.deepEqual([s.pack(9).cards.micro.status, s.pack(9).cards.micro.broken.price], ["BROKEN", turn(7340)]);
}));
test("which line a bigger wave holds, read from the saved counts alone", () => both(turn => {
  const entry = (n, o) => ({id: `m${n}`, degree: "micro", madeBy: "owner", words: "test", reason: "x", ...MICRO, publishFromUtc: `2026-12-23T1${n}:00:00.000Z`, ...o}), his = (price, side = "ABOVE") => [{wave: "B", ...line(price, side)}];
  const wave2 = {degree: "minute", count: turned(MINUTE, turn), analysis: {shape: {running: turned({wave: "2", direction: "DOWN", from: {price: 7434.5}}, turn)}}};
  const held = (entries, history = []) => heldLine(wave2, {doc: {rolls: ROLLS, priceRange: {min: 100, max: 90000}, counts: turned(entries, turn), history}, rolls: ROLLS, evalMs: Date.parse("2026-12-24T00:00:00Z"), contract: "ESH7"})?.price ?? null, yes = turn(7510);
  assert.equal(held([entry(1, {ownLines: his(7510)})]), yes);
  const none = {"a count of the bot": {madeBy: "bot", brianPart: {points: 2, correction: null}}, "another wave of Minute": {parent: {degree: "minute", wave: "4"}}, "another bigger card": {parent: {degree: "minor", wave: "2"}}, "no bigger wave named": {parent: null},
    "another start": {points: [[7430, "2026-12-21 07:30"], A].map(P)}, "another candle": {points: [[7434.5, "2026-12-21 07:40"], A].map(P)}, "the other side": {ownLines: his(7510, "BELOW")}, "short of the start": {ownLines: his(7434.5)}};
  for (const [what, o] of Object.entries(none)) assert.equal(held([entry(1, {ownLines: his(7510), ...o})]), null, what);
  const takenOff = n => [{revision: 2, atUtc: entry(n).publishFromUtc, action: "SAVE", changes: [{newCount: `m${n}`, ownLine: "taken off"}]}];
  assert.equal(held([entry(1, {ownLines: his(7510)}), entry(2, {})], takenOff(2)), null);
  assert.equal(held([entry(1, {ownLines: his(7510)}), entry(2, {points: B_OVER.points.map(p => ({...p, at: p.at.replace("12-24", "12-22")}))})], takenOff(2)), yes, "taken off wave C, where it never was");
  assert.equal(held([entry(1, {ownLines: his(7510)}), entry(2, {points: [TOP, X].map(P)})], takenOff(2)), yes, "taken off another small count");
  assert.equal(held([entry(1, {ownLines: his(7510)}), entry(2, {points: [P(TOP)], lastMove: {from: P([6922.25, "2026-11-30 07:30"]), to: P(TOP), label: "x"}})], takenOff(2)), yes, "taken off wave A, before B was there");
}));
