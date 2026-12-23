// Engine 22 card builder: the memory of broken counts (rule 7) on a real file, and what happens when the disk, the file or the data goes
// wrong. Also the switch: off by default, side by side only. Uses a temp folder. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {defaultMemoryPath, forgetProcessMemory, mergeMemory, openMemory, replayMemory} from "../logic/engine22/cards/cardMemory.js";
import {startCounts} from "../logic/engine22/cards/startCounts.js";
import {cardShadowOn, runWaveCardsShadow} from "../logic/engine22/cards/runWaveCardsShadow.js";

const T0 = Date.parse("2027-01-12T15:00:00Z"), CANDLE = 600000;
const at = n => new Date(T0 + n * CANDLE - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const P = (price, n) => ({price, contract: "ESH7", at: at(n)});
const count = {id: "sub-1", degree: "submicro", madeBy: "owner", words: "test", publishFromUtc: new Date(T0 + 21 * CANDLE).toISOString(), pattern: "1-5", direction: "UP", parent: null, points: [P(1000, 0), P(1100, 5), P(1050, 10), P(1250, 15), P(1200, 20)]};
const doc = {schema: "engine22.waveCounts.v1", rolls: [{from: "ESZ6", to: "ESH7", points: 50, feedSwitchUtc: "2027-01-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, counts: [count], ideas: [], stopNewTradesLine: {removedByOwner: true}};
const bars = (from, to, special = {}) => { const out = []; for (let n = from; n <= to; n++) { const c = special[n] ?? 1210; out.push({time: (T0 + n * CANDLE) / 1000, open: 1210, low: Math.min(c, 1209), high: 1211, close: c}); } return out; };
const setup = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22cards-")); t.after(() => fs.rmSync(dir, {recursive: true, force: true})); forgetProcessMemory();
  const countFile = path.join(dir, "counts.json"), zoneFile = path.join(dir, "zones.txt"), memoryPath = path.join(dir, "deep", "memory.json");
  fs.writeFileSync(countFile, JSON.stringify(doc)); fs.writeFileSync(zoneFile, "NEG 1190.00-1210.00");
  const run = (b, n, o = {}) => runWaveCardsShadow({env: {ENGINE22_CARD_BUILDER_SHADOW: "on"}, bars10m: b, barContract: "ESH7", evaluationTimeMs: T0 + n * CANDLE + 60000, nowMs: T0 + n * CANDLE + 60000, countFile, zoneFile, memoryPath, storePath: null, ...o});
  return {dir, countFile, memoryPath, run}; };
const BREAK = bars(20, 40, {30: 1198});

test("a broken count stays broken after a restart, days later, with the break candle long gone", t => {
  const {run} = setup(t);
  const first = run(BREAK, 41);
  assert.deepEqual([first.cards.submicro.status, first.memory.status], ["BROKEN", "SAVED"]);
  forgetProcessMemory(); // restart
  assert.equal(run(bars(300, 324), 325).cards.submicro.status, "BROKEN");
});
test("control: without the memory the same short window would show the count alive again", t => {
  const {run, memoryPath} = setup(t);
  run(BREAK, 41);
  forgetProcessMemory();
  fs.rmSync(memoryPath); fs.rmSync(`${memoryPath}.bak`);
  assert.equal(run(bars(300, 324), 325).cards.submicro.status, "RUNNING");
});
test("main file corrupt or gone: the backup is used, and the corrupt one is kept aside", t => {
  const {run, memoryPath} = setup(t);
  run(BREAK, 41);
  for (const hurt of [() => fs.writeFileSync(memoryPath, "{half"), () => fs.rmSync(memoryPath), () => fs.writeFileSync(memoryPath, '{"schema":"other"}')]) {
    hurt(); forgetProcessMemory();
    const p = run(bars(300, 324), 325);
    assert.equal(p.cards.submicro.status, "BROKEN");
    assert.match(p.memory.note ?? "", /backup copy used/);
    forgetProcessMemory();
    assert.equal(run(bars(300, 324), 325).memory.note, null, "healed");
  }
  assert.ok(fs.existsSync(`${memoryPath}.corrupt`));
});
test("both copies corrupt: every card is a problem with an alert, nothing is overwritten, nothing crashes", t => {
  const {run, memoryPath} = setup(t);
  run(BREAK, 41);
  forgetProcessMemory();
  fs.writeFileSync(memoryPath, "junk"); fs.writeFileSync(`${memoryPath}.bak`, "junk");
  const p = run(bars(300, 324), 325);
  assert.equal(p.alertsNeeded.length, 6);
  assert.match(p.cards.submicro.text, /saved list of broken counts cannot be read/);
  assert.equal(fs.readFileSync(memoryPath, "utf8"), "junk");
});
test("full disk: the break is kept in this process, says NOT_SAVED, and is written once there is room", t => {
  const {run, memoryPath} = setup(t);
  const full = {...fs, writeSync: () => { throw Object.assign(new Error("no space"), {code: "ENOSPC"}); }};
  const p = run(BREAK, 41, {io: full});
  assert.deepEqual([p.cards.submicro.status, p.memory.status], ["BROKEN", "NOT_SAVED"]);
  assert.match(p.memory.note, /ENOSPC/);
  assert.equal(run(bars(300, 324), 325, {io: full}).cards.submicro.status, "BROKEN");
  assert.equal(fs.existsSync(memoryPath), false);
  assert.deepEqual(fs.readdirSync(path.dirname(memoryPath)), [], "no half-written file left behind");
  assert.equal(run(bars(300, 324), 326).memory.status, "SAVED");
  forgetProcessMemory();
  assert.equal(run(bars(300, 324), 327).cards.submicro.status, "BROKEN");
});
test("two processes writing: neither loses the other's break", () => {
  const b = (d, t) => ({schema: "engine22.waveCardMemory.v1", breaks: {[d]: {closeAtUtc: t}}, waves: {}, ideas: {}});
  assert.deepEqual(Object.keys(mergeMemory(b("x", "2027-01-01T00:00:00Z"), b("y", "2027-01-02T00:00:00Z")).breaks), ["x", "y"]);
  assert.equal(mergeMemory(b("x", "2027-01-02T00:00:00Z"), b("x", "2027-01-01T00:00:00Z")).breaks.x.closeAtUtc, "2027-01-01T00:00:00Z");
});
test("no disk: works from this process and says a restart forgets", t => {
  const {run} = setup(t);
  const p = run(BREAK, 41, {memoryPath: null});
  assert.deepEqual([p.cards.submicro.status, p.memory.status], ["BROKEN", "PROCESS_ONLY"]);
  forgetProcessMemory();
  const good = run(bars(20, 40), 41, {memoryPath: null}).cards.submicro;
  assert.deepEqual([good.status, good.settled], ["RUNNING", false], "without a kept memory no card may be read as settled");
  assert.equal(defaultMemoryPath({}, () => false), null);
  assert.equal(defaultMemoryPath({}, () => true), "/var/data/replay/engine22-wave-card-memory.json");
  assert.equal(defaultMemoryPath({ENGINE22_CARD_STATE_PATH: "/x/y.json"}, () => true), "/x/y.json");
  assert.equal(openMemory().status, "PROCESS_ONLY");
  assert.equal(replayMemory().save().saved, false);
});
test("looking back at an old moment never reads or writes the live memory", t => {
  const {run, memoryPath} = setup(t);
  const p = run(BREAK, 41, {nowMs: T0 + 400 * CANDLE});
  assert.equal(p.memory.status, "REPLAY");
  assert.equal(fs.existsSync(memoryPath), false);
});
test("a missing count file is a problem on every card, and missing candles never crash or break anything", t => {
  const {run, dir} = setup(t);
  assert.equal(run(BREAK, 41, {countFile: path.join(dir, "nope.json")}).alertsNeeded.length, 6);
  const p = run([], 41);
  assert.equal(p.cards.submicro.status, "RUNNING");
  assert.match(p.cards.submicro.text, /no new 10-minute candle/);
  assert.equal(p.cards.submicro.checkedSince.wholeWave, false);
});

test("rule 10: Submicro and Micro carry lane 2 in today's field names; the other cards do not", t => {
  const {run} = setup(t);
  const pack = run(bars(20, 40), 41).todayShapes.ownerNov29LowerDegree;
  assert.equal(pack.submicro.lanes.degree ?? "submicro", "submicro");
  assert.ok(pack.submicro.lanes && pack.micro.lanes);
  assert.equal(pack.minute.lanes, undefined);
});
test("the switch is off unless it says on, and off means nothing is built or written", t => {
  const {run, memoryPath} = setup(t);
  for (const v of [undefined, "", "off", "true", "1", "live"]) { assert.equal(cardShadowOn({ENGINE22_CARD_BUILDER_SHADOW: v}), false); assert.equal(run(BREAK, 41, {env: {ENGINE22_CARD_BUILDER_SHADOW: v}}), null); }
  assert.equal(fs.existsSync(memoryPath), false);
  assert.equal(cardShadowOn({ENGINE22_CARD_BUILDER_SHADOW: " ON "}), true);
});

test("a contract change with the memory kept: the furthest price is converted once, on up and down waves", t => {
  const SW = Date.parse("2027-01-13T15:00:00Z"), from = SW - 30 * CANDLE, rolls = [{from: "ESZ6", to: "ESH7", points: 63.75, feedSwitchUtc: new Date(SW).toISOString(), approvedBy: "owner"}];
  const time = n => new Date(from + n * CANDLE - 7 * 3600000).toISOString().slice(0, 16).replace("T", " "), pt = (price, n) => ({price, contract: "ESZ6", at: time(n)});
  const bar = (ms, low, high, close) => ({time: ms / 1000, open: close, low, high, close});
  for (const [direction, prices, base] of [["UP", [7000, 7100, 7050], 7080], ["DOWN", [7300, 7200, 7250], 7220]]) {
    const {dir, run} = setup(t), countFile = path.join(dir, "roll.json"), memoryPath = path.join(dir, "roll-memory.json"), up = direction === "UP";
    fs.writeFileSync(countFile, JSON.stringify({...doc, rolls, counts: [{...count, id: "m", degree: "minute", direction, publishFromUtc: new Date(from + 11 * CANDLE).toISOString(), points: [pt(prices[0], 0), pt(prices[1], 5), pt(prices[2], 10)]}]}));
    const far = up ? base + 11 : base - 11, look = (b, now, barContract) => run(b, 0, {countFile, memoryPath, barContract, evaluationTimeMs: now, nowMs: now}).cards.minute;
    const before = Array.from({length: 30}, (_, i) => bar(from + i * CANDLE, i === 20 && !up ? far : base - 1, i === 20 && up ? far : base + 1, base));
    assert.equal(look(before, SW - 1000, "ESZ6").furthest.price, far);
    for (let k = 1; k <= 5; k++) { // a restart before every build, and none of the old candles left
      forgetProcessMemory();
      const after = Array.from({length: k + 1}, (_, i) => bar(SW + i * CANDLE, base + 62.75, base + 64.75, base + 63.75));
      assert.equal(look(after, SW + (k + 1) * CANDLE + 60000, "ESH7").furthest.price, far + 63.75, `${direction}, build ${k} after the change`);
    }
  }
});

test("candles missing in the middle: the card says where, and it is not settled, also after a restart; a late candle closes the hole", t => {
  const {run} = setup(t), all = bars(20, 40), some = all.filter((_, i) => i < 5 || i > 12);
  const c = run(some, 41).cards.submicro;
  assert.deepEqual([c.status, c.settled, c.checkedSince.wholeWave, c.checkedSince.holes.map(h => h.candles)], ["RUNNING", false, false, [8]]);
  assert.match(c.text, /NOT CHECKED: 8 candles are missing between .* A close past the wrong-if line could be hiding there/);
  assert.match(c.notSettledBecause.join(), /8 candles are missing/);
  forgetProcessMemory();
  const later = run(bars(36, 60), 61).cards.submicro; // the hole is long out of the window
  assert.deepEqual([later.settled, later.checkedSince.holes.map(h => h.candles)], [false, [8]]);
  const filled = run(bars(20, 61), 62).cards.submicro;
  assert.deepEqual([filled.settled, filled.checkedSince.wholeWave, filled.checkedSince.holes], [true, true, []]);
  const legacy = run(some, 41, {memoryPath: null}).todayShapes.ownerNov29LowerDegree.submicro;
  assert.deepEqual([legacy.ownerCountStatus, legacy.stage, legacy.levels.every(l => l.displayOnly)], ["INVALIDATED_CONFIRMED", "W5_UP_NOT_CHECKED", true]);
});
test("a feed outage longer than the candle window, and candles that stopped or are in the wrong contract: not settled", t => {
  const {run} = setup(t);
  assert.equal(run(bars(20, 40), 41).cards.submicro.settled, true);
  const p = run(bars(60, 80), 81).cards.submicro;
  assert.deepEqual([p.settled, p.checkedSince.holes.length], [false, 1]);
  const {run: run2} = setup(t);
  run2(bars(20, 30), 31);
  assert.equal(run2(bars(20, 30), 36).cards.submicro.settled, false, "no new candle for 50 minutes");
  assert.equal(run2(bars(20, 40), 41, {barContract: "ESZ6"}).cards.submicro.settled, false);
});

test("lost files: every card is a problem with an alert until Brian starts the counts again; the repo file is never used by itself", t => {
  const {dir, countFile, memoryPath, run} = setup(t), storePath = path.join(dir, "store.json"), o = {storePath};
  const start = (n, words, b) => startCounts({storePath, memoryPath, seedPath: countFile, words, bars10m: b, barContract: "ESH7", nowMs: T0 + n * CANDLE + 60000});
  const allProblems = p => { assert.equal(p.alertsNeeded.length, 6); assert.deepEqual(new Set(Object.values(p.cards).map(c => c.settled)), new Set([false])); return p.cards.submicro.text; };
  assert.match(allProblems(run(bars(20, 30), 31, o)), /no counts were started on this server yet/);
  assert.equal(fs.existsSync(memoryPath), false, "looking does not create a memory");
  assert.match(start(31, " ", bars(20, 30)).reasons.join(), /Brian's words/);
  const s = start(31, "start the cards", bars(20, 30));
  assert.deepEqual([s.ok, s.revision, s.from], [true, 1, "the repo file"]);
  assert.match(start(32, "again", bars(20, 31)).reasons.join(), /already started/);
  assert.equal(run(bars(20, 30), 31, o).cards.submicro.settled, true);
  assert.equal(run(BREAK, 41, o).cards.submicro.status, "BROKEN");
  const lose = (...files) => { for (const f of files) for (const x of [f, `${f}.bak`]) fs.rmSync(x, {force: true}); forgetProcessMemory(); };
  lose(memoryPath); // the counts are there, the memory is gone
  for (let i = 0; i < 2; i++) assert.match(allProblems(run(bars(300, 324), 325, o)), /list of broken counts is gone/);
  assert.deepEqual([start(325, "I looked, start again", bars(300, 324)).revision, run(bars(300, 324), 325, o).cards.submicro.status], [2, "RUNNING"]);
  lose(storePath); // the memory is there, the counts are gone
  assert.match(allProblems(run(bars(300, 325), 326, o)), /saved counts are gone \(last seen: revision 2\)/);
  assert.equal(start(326, "start again", bars(300, 325)).revision, 3);
  lose(storePath, memoryPath); // the whole disk
  assert.match(allProblems(run(bars(300, 326), 327, o)), /no counts were started/);
});
test("a memory that cannot be saved asks for an alert", t => {
  const {run} = setup(t), full = {...fs, writeSync: () => { throw Object.assign(new Error("no space"), {code: "ENOSPC"}); }};
  assert.deepEqual(run(BREAK, 41, {io: full}).alertsNeeded.map(a => a.kind), ["MEMORY_NOT_SAVED"]);
});
