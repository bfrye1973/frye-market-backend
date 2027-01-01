// Engine 22: the bot's Submicro and Micro on the live cards (cards/liveCards.js), through the real strategy, on made-up candles in a temp folder.
// Off = byte for byte today's output. On = both cards come from the bot's saved counts, every other card stays, and Engine 3 and 29 can read them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22botlive-"));
Object.assign(process.env, {ENGINE22_WAVE_RUNTIME_STATE_DISABLE_WRITE: "1", ENGINE22_MICRO_RUNTIME_STATE_PATH: path.join(dir, "micro.json"), ENGINE22_WAVE_RUNTIME_STATE_PATH: path.join(dir, "wave.json"),
  ENGINE22_MICRO_REPLAY_ROOT: dir, ENGINE22_MICRO_V2_STATE_DIR: path.join(dir, "v2"), ENGINE22_TRANSITION_ALERTS_ENABLED: ""});
const SERVER = "/opt/render/project/src/services/core/", here = p => (typeof p === "string" && p.startsWith(SERVER) ? new URL(`../${p.slice(SERVER.length)}`, import.meta.url).pathname : p);
for (const f of ["readFileSync", "existsSync"]) { const real = fs[f]; fs[f] = (p, ...a) => real(here(p), ...a); }
const {buildEngine22WaveStrategy} = await import("../logic/engine22/wave/buildEngine22WaveStrategy.js");
const {openAt} = await import("../logic/engine22/cards/marketOpen.js");
const {openTrial} = await import("../logic/engine22/waveReaderV2/trialStore.js");
const {trialPaths} = await import("../logic/engine22/waveReaderV2/settings.js");
const {submissionFor} = await import("../logic/engine22/waveReaderV2/countHelper.js");
const {submitCount} = await import("../logic/engine22/cards/submitCount.js");
const {onlyBotCardsDown} = await import("../logic/engine22/cards/liveCards.js");
const {forgetProcessMemory} = await import("../logic/engine22/cards/cardMemory.js");
const {readSubmicroCard} = await import("../logic/engine3/v7/sourceEngine22.js");
const {readSubmicroLevels} = await import("../logic/engine29/v2/readSubmicroLevels.js");
test.after(() => fs.rmSync(dir, {recursive: true, force: true}));

const CANDLE = 600000, az = s => Date.parse(`${s.replace(" ", "T")}:00-07:00`);
const all = JSON.parse(fs.readFileSync(new URL("../data/engine22/wave-counts.json", import.meta.url), "utf8"));
const seed = {...all, counts: all.counts.filter(c => c.publishFromUtc <= "2026-12-27T22:55:00Z")}; // later counts in the file must not change this test
// A straight walk through the turning points; each point is the wick of its own candle.
const TURNS = [["2026-12-15 18:40", 6922.25], ["2026-12-17 14:00", 7276.75], ["2026-12-17 19:40", 7218.5], ["2026-12-21 07:30", 7434.5], ["2026-12-22 10:30", 7344.25], ["2026-12-22 16:10", 7398.75],
  ["2026-12-22 19:30", 7353.75], ["2026-12-24 10:20", 7499.75], ["2026-12-28 07:40", 7441], ["2026-12-28 11:40", 7480]].map(([t, p]) => [az(t), p]);
const candles = [];
for (let t = TURNS[0][0]; t <= TURNS.at(-1)[0]; t += CANDLE) {
  if (!openAt(t)) continue;
  const i = Math.max(1, TURNS.findIndex(([x]) => x >= t)), [t0, p0] = TURNS[i - 1], [t1, p1] = TURNS[i], up = p1 > p0, at = Math.round((p0 + (p1 - p0) * (t - t0) / (t1 - t0)) * 4) / 4;
  const mid = Math.round((at + (at === p1 ? (up ? -1 : 1) : up ? 0.5 : -0.5)) * 4) / 4, lo = Math.min(p0, p1), hi = Math.max(p0, p1), close = Math.min(hi - 0.25, Math.max(lo + 0.25, mid));
  candles.push({time: t / 1000, open: close, high: Math.max(at, close), low: Math.min(at, close), close, volume: 1});
}
const nowOf = bars => bars.at(-1).time * 1000 + CANDLE + 65000;
let n = 0;
const fresh = () => { const bot = path.join(dir, `bot${n++}`); fs.mkdirSync(bot); return {bot, paths: trialPaths(bot)}; };
const run = ({bot}, {on = true, bars = candles, nowMs = nowOf(bars), at = nowMs, env = {}} = {}) => buildEngine22WaveStrategy({symbol: "ES", marketType: "FUTURES", strategyId: "intraday_scalp@10m", tf: "10m", currentPrice: bars.at(-1).close, barsByTf: {"10m": bars},
  engine2State: {}, evaluationTimeMs: at, nowMs, snapshotNow: new Date(at).toISOString(), engine22AiWaveRead: null, ownerPriceTouchStorePath: null,
  env: {ES_CONTRACT_OVERRIDE: "ESH7", ENGINE22_WAVE_READER_V2_DIR: bot, ...(on ? {ENGINE22_BOT_CARDS_LIVE: "on"} : {}), ...env}});
const start = b => { const r = openTrial({paths: b.paths, live: seed, nowMs: nowOf(candles) - CANDLE}); assert.equal(r.error, undefined); return b; };
const cards = s => s.currentWavelength.ownerNov29LowerDegree;
const e3 = (s, now) => readSubmicroCard({engine22WaveStrategy: {currentWavelength: s.currentWavelength}, now, r6: true});
const P = (price, at) => ({price, contract: "ESH7", at});
function saveWave5(b) {
  const submicro = {pattern: "1-5", direction: "UP", parent: {degree: "micro", wave: "3"}, points: [P(7344.25, "2026-12-22 10:30"), P(7398.75, "2026-12-22 16:10"), P(7353.75, "2026-12-22 19:30"), P(7499.75, "2026-12-24 10:20"), P(7441, "2026-12-28 07:40")]};
  const pack = {cards: {submicro: {countId: "submicro-20261227"}, micro: {countId: "micro-20261227"}}};
  const r = submitCount({submission: JSON.parse(JSON.stringify(submissionFor({submicro}, {submicro: [7461.75, 7474.75, 7495.5, 7510.25, 7516.25, 7529.25]}, pack, "wave 4 ended"))), bars10m: candles, barContract: "ESH7",
    nowMs: nowOf(candles) - 30000, storePath: b.paths.storePath, memoryPath: b.paths.memoryPath});
  assert.equal(r.accepted, true, JSON.stringify(r.reasons));
}

test("off: not one byte changes, also when the bot has counts", () => {
  const b = start(fresh()), off = run(b, {on: false});
  assert.equal("botCards" in off, false);
  assert.equal(JSON.stringify(run(b, {on: false, env: {ENGINE22_BOT_CARDS_LIVE: "off"}})), JSON.stringify(off));
  const waiting = run(fresh()), {botCards, ...rest} = waiting;
  assert.match(botCards.reason, /has not started/);
  assert.equal(JSON.stringify(rest), JSON.stringify(off), "on, but he has not started: today's cards");
});
test("on: the same count gives the same boxes, wrong-if line and gate as the old card, and the other cards are untouched", () => {
  const b = start(fresh()), off = run(b, {on: false}), on = run(b), now = nowOf(candles);
  assert.equal(on.botCards.status, "LIVE", on.botCards.reason);
  for (const d of ["minute", "minor"]) assert.equal(JSON.stringify(cards(on)[d]), JSON.stringify(cards(off)[d]));
  for (const d of ["micro", "submicro"]) {
    const x = cards(on)[d], y = cards(off)[d], boxes = c => c.levels.map(l => [l.ratio, l.price, l.displayPrice]);
    assert.deepEqual([x.activeWave, x.direction, boxes(x)], [y.activeWave, y.direction, boxes(y)]);
    assert.deepEqual([x.structuralReference, x.readerInvalidation.price, x.readerInvalidation.displayPrice], [y.structuralReference, y.readerInvalidation.price, y.readerInvalidation.displayPrice]);
    assert.equal(x.contractRoll.status, "TRANSLATED");
    assert.equal(x.noExecution, true);
  }
  assert.equal(on.countGate.status, off.countGate.status);
  const r = e3(on, now), q = e3(off, now);
  assert.deepEqual([r.read, r.wave, r.direction, r.invalidation.price, r.expectation.state], [true, q.wave, q.direction, q.invalidation.price, q.expectation.state]);
});
test("on: a count the bot saves is on the live card at the next build, with no restart, readable by Engine 3 and Engine 29", () => {
  const b = start(fresh()), now = nowOf(candles);
  assert.equal(cards(run(b)).submicro.activeWave, "W3");
  saveWave5(b);
  const s = run(b), c = cards(s).submicro, r = e3(s, now);
  assert.deepEqual([c.activeWave, c.direction, c.callBy], ["W5", "UP", "WAVE_READER_V2"]);
  assert.deepEqual(c.levels.map(l => l.displayPrice), [7461.75, 7474.75, 7495.5, 7510.25, 7516.25, 7529.25]);
  assert.match(c.headline, /BOT COUNT, not proven/);
  assert.deepEqual([r.read, r.wave, r.invalidation.price, r.invalidation.when], [true, "W5", 7441, "CLOSE_BELOW"]);
  assert.equal(readSubmicroLevels({engine22WaveStrategy: {currentWavelength: s.currentWavelength}, now, barsContract: "ESH7"}).available, true);
  assert.equal(s.countGate.status, "OK");
});
test("on: Brian's pullback in the count file reaches both live cards at his next look, with the bot's Micro count it needs; Micro stays marked as a bot count", () => {
  const longer = [...candles], B = az("2026-12-29 00:20");
  for (let x = candles.at(-1).time * 1000 + CANDLE; x <= B + 2 * CANDLE; x += CANDLE) if (openAt(x)) longer.push({time: x / 1000, open: 7480, high: x === B ? 7488 : 7481, low: 7479, close: 7480, volume: 1});
  const b = start(fresh()), now = nowOf(longer), at = new Date(now - 120000).toISOString();
  const mine = ["micro-20261229", "submicro-20261229"].map(id => ({...all.counts.find(c => c.id === id), publishFromUtc: at})), lone = {...mine[0], id: "micro-lone", publishFromUtc: new Date(now - 180000).toISOString()};
  assert.deepEqual(mine.map(c => c.madeBy), ["bot", "owner"]);
  assert.equal(openTrial({paths: b.paths, live: {...seed, counts: [...seed.counts, lone]}, nowMs: now}).tookOver.length, 0, "a bot count alone is not taken over");
  const r = openTrial({paths: b.paths, live: {...seed, counts: [...seed.counts, ...mine]}, nowMs: now});
  assert.deepEqual(r.tookOver?.map(c => c.id), ["micro-20261229", "submicro-20261229"], r.error);
  const s = run(b, {bars: longer}), c = cards(s);
  assert.deepEqual([c.micro.activeWave, c.micro.callBy, c.submicro.activeWave, c.submicro.direction, c.submicro.callBy], ["W4", "WAVE_READER_V2", "C", "DOWN", "BRIAN"]);
  assert.deepEqual(c.submicro.levels.map(l => l.displayPrice), [7451.75, 7441.75, 7429.25, 7413.25, 7406.75, 7393]);
  assert.deepEqual([s.botCards.notUsable, s.countGate.status, e3(s, now).wave, e3(s, now).invalidation.price], [[], "OK", "C", 7488]);
  assert.equal(openTrial({paths: b.paths, live: {...seed, counts: [...seed.counts, ...mine]}, nowMs: now}).tookOver.length, 0, "taken over once");
});
test("on: a 10-minute close past the line breaks the card and stops new trades; it stays broken when price comes back; a wick does nothing", () => {
  const b = start(fresh()), at = i => (candles.at(-1).time + 600 * i), bar = (i, low, close) => ({time: at(i), open: close, high: close + 1, low, close, volume: 1});
  saveWave5(b);
  const wick = [...candles, bar(1, 7440, 7450)];
  assert.equal(run(b, {bars: wick}).countGate.status, "OK");
  const broke = [...candles, bar(1, 7430, 7435)], s = run(b, {bars: broke});
  assert.equal(s.botCards.degrees.submicro.status, "BROKEN");
  assert.deepEqual([s.countGate.status, cards(s).submicro.ownerCountStatus, cards(s).submicro.levels.length], ["KILLED", "INVALIDATED_CONFIRMED", 0]);
  assert.equal(e3(s, nowOf(broke)).expectation.state, "CANCELLED");
  const back = [...broke, bar(2, 7459, 7460), bar(3, 7469, 7470)];
  assert.equal(run(b, {bars: back}).countGate.status, "KILLED");
});
/** Straight into his file, as he would save it: for shapes and ideas that need more history than these candles. */
function put(b, counts, ideas = [], nowMs = nowOf(candles) - 30000) {
  const d = JSON.parse(fs.readFileSync(b.paths.storePath, "utf8")), at = new Date(nowMs).toISOString();
  d.revision++;
  d.counts.push(...counts.map(c => ({id: `${c.degree}-r${d.revision}`, madeBy: "bot", savedBy: "wave reader", reason: "t", publishFromUtc: at, replaces: d.counts.filter(z => z.degree === c.degree).at(-1)?.id, ...c})));
  d.ideas = [...(d.ideas ?? []), ...ideas];
  d.history.push({revision: d.revision, atUtc: at, by: "bot", action: "SAVE", changes: [], ideas: ideas.map(x => x.id)});
  for (const f of [b.paths.storePath, `${b.paths.storePath}.bak`]) fs.writeFileSync(f, JSON.stringify(d));
}
const more = (...closes) => [...candles, ...closes.map((c, i) => ({time: candles.at(-1).time + 600 * (i + 1), open: c, high: c + 1, low: c - 1, close: c, volume: 1}))];
const LAST = {from: P(7344.25, "2026-12-22 10:30"), to: P(7499.75, "2026-12-24 10:20"), label: "m", finished: "1-5"};
test("on: whatever the shape, a card that is not settled stops new trades: a broken W-X-Y on Micro, and no count at all", () => {
  const b = start(fresh());
  put(b, [{degree: "micro", pattern: "W-X-Y", direction: "DOWN", lastMove: LAST, points: [P(7499.75, "2026-12-24 10:20"), P(7441, "2026-12-28 07:40")], parent: null},
    {degree: "submicro", pattern: "A-B-C", direction: "DOWN", lastMove: LAST, points: [P(7499.75, "2026-12-24 10:20")], parent: null}]);
  const s = run(b, {bars: more(7435, 7430, 7428, 7427, 7426, 7425)});
  assert.equal(s.botCards.status, "LIVE", s.botCards.reason);
  assert.ok(s.botCards.notUsable.includes("micro"), JSON.stringify(s.botCards));
  assert.notEqual(s.countGate.status, "OK");
  const c = start(fresh());
  put(c, [{degree: "submicro", blank: true}]);
  const e = run(c);
  assert.deepEqual([e.botCards.notUsable, e.countGate.status], [["submicro"], "UNKNOWN"], JSON.stringify(e.botCards));
});
test("on: ideas after a break keep new trades stopped until price proves one", () => {
  const b = start(fresh()), broke = more(7430, 7430);
  saveWave5(b);
  const forCount = JSON.parse(fs.readFileSync(b.paths.storePath, "utf8")).counts.filter(c => c.degree === "submicro").at(-1).id, L = (price, side) => ({price, side, contract: "ESH7"});
  put(b, [], [{id: "submicro-ideas-r9", degree: "submicro", joint: "ideas-r9", forCount, madeBy: "bot", reason: "t", publishFromUtc: new Date(nowOf(broke)).toISOString(), list: [{name: "wave 4 still down", prove: L(7415, "BELOW"), kill: L(7482, "ABOVE"),
    count: {pattern: "1-5", direction: "UP", parent: {degree: "micro", wave: "3"}, points: [P(7344.25, "2026-12-22 10:30"), P(7398.75, "2026-12-22 16:10"), P(7353.75, "2026-12-22 19:30"), P(7499.75, "2026-12-24 10:20")]}}]}], nowOf(broke));
  const open = run(b, {bars: more(7430, 7430, 7431, 7432)});
  assert.deepEqual([open.botCards.degrees.submicro.status, open.countGate.status], ["NOT_PROVEN", "KILLED"]);
  const proven = run(b, {bars: more(7430, 7430, 7431, 7412, 7412)});
  assert.deepEqual([proven.botCards.notUsable, cards(proven).submicro.activeWave, proven.countGate.status], [[], "W4", "OK"], JSON.stringify(proven.botCards));
});
test("on: a break he slept through is not forgotten: candles missing in between stop new trades", () => {
  const b = start(fresh()), long = more(7430, 7430, ...Array(12).fill(7470));
  saveWave5(b);
  const s = run(b, {bars: long.slice(-8)});
  assert.deepEqual([s.botCards.notUsable.includes("submicro"), s.countGate.status === "OK"], [true, false]);
});
test("the alarm that repeats is not for the bot's cards, and stays for Brian's", () => {
  const live = {status: "LIVE"}, gate = (...reasons) => ({status: "KILLED", reasons});
  assert.equal(onlyBotCardsDown({botCards: live, countGate: gate("KILLED:submicro", "BOT_COUNT_NOT_USABLE:submicro"), countHealth: {dead: ["submicro"]}}), true);
  assert.equal(onlyBotCardsDown({botCards: live, countGate: gate("KILLED:submicro", "KILLED:minute"), countHealth: {dead: ["submicro"]}}), false);
  assert.equal(onlyBotCardsDown({botCards: live, countGate: gate("KILLED:submicro"), countHealth: {dead: ["minute", "submicro"]}}), false);
  assert.equal(onlyBotCardsDown({botCards: live, countGate: gate("ENGINE22_10M_BARS_STALE"), countHealth: {dead: []}}), false);
  assert.equal(onlyBotCardsDown({botCards: null, countGate: gate("KILLED:submicro"), countHealth: {dead: ["submicro"]}}), false);
});
test("on: saved counts that cannot be read, or are gone, are a problem on both cards, never the old count, and stop new trades", () => {
  const files = b => [b.paths.storePath, `${b.paths.storePath}.bak`, b.paths.memoryPath, `${b.paths.memoryPath}.bak`];
  for (const spoil of [b => files(b).slice(0, 2).forEach(f => fs.writeFileSync(f, "{")), b => { fs.writeFileSync(path.join(b.bot, "candles-10m.json"), "{}"); files(b).forEach(f => fs.rmSync(f, {force: true})); }]) {
    const b = start(fresh());
    forgetProcessMemory();
    spoil(b);
    const s = run(b);
    assert.equal(cards(s).submicro.status, "PROBLEM", JSON.stringify(s.botCards));
    assert.equal(e3(s, nowOf(candles)).read, false);
    assert.equal(s.countGate.status, "UNKNOWN");
  }
  const b = start(fresh());
  fs.writeFileSync(path.join(b.bot, "candles-10m.json"), '{"contract":"ESH7","candles":{}}');
  assert.equal(run(b).botCards.degrees.submicro.settled, true, "a spoiled candle file: the snapshot's own candles are used");
});
test("on: looking back, or candles of another contract, keeps the old cards", () => {
  const b = start(fresh()), now = nowOf(candles);
  assert.match(run(b, {nowMs: now + 3 * 3600000, at: now}).botCards.reason, /looking back/);
  assert.match(run(b, {env: {ES_CONTRACT_OVERRIDE: "ESM7"}}).botCards.reason, /one contract/);
});
test("on: a count put on by hand that he never got wins on both cards, also over a later save of his", () => {
  const b = start(fresh()), doc = JSON.parse(fs.readFileSync(b.paths.storePath, "utf8"));
  for (const c of doc.counts) if (c.degree === "submicro" && c.publishFromUtc === "2026-12-27T22:55:00Z") c.publishFromUtc = "2026-12-27T22:00:00Z";
  for (const f of [b.paths.storePath, `${b.paths.storePath}.bak`]) fs.writeFileSync(f, JSON.stringify(doc));
  assert.match(run(b).botCards.reason, /by hand/);
  saveWave5(b);
  const s = run(b);
  assert.match(s.botCards.reason, /by hand/);
  assert.equal(cards(s).micro.callBy, cards(run(b, {on: false})).micro.callBy);
});

// ---- Minute from Brian's own count (12/30) ----
const MINUTE4 = {...all.counts.find(c => c.id === "minute-20261230"), publishFromUtc: new Date(nowOf(candles) - 60000).toISOString()};
const withMinute = (b, c = MINUTE4) => { const r = openTrial({paths: b.paths, live: {...seed, counts: [...seed.counts, c]}, nowMs: nowOf(candles) - 30000}); assert.equal(r.error, undefined); return b; };
test("Minute: the saved count is Brian's, 1 up 2 down 3 up done at 7499.75, 4 down, with its boxes and both lines", () => {
  const m = cards(run(withMinute(start(fresh())))).minute;
  assert.deepEqual([m.activeWave, m.direction, m.madeBy, m.settled, m.callBy], ["W4", "DOWN", "owner", true, "BRIAN"]);
  assert.deepEqual(m.waves.filter(w => w.to).map(w => [w.wave, w.to.displayPrice]), [["1", 7276.75], ["2", 7218.5], ["3", 7499.75]]);
  assert.deepEqual(m.levels.map(l => l.displayPrice), [7433.5, 7392.25, 7359.25, 7326, 7278.75, 7218.5]);
  assert.match(m.invalidation.rule, /above 7436\.00/); assert.match(m.hardLimit.rule, /below 7213\.00/); // the old cards are in ESZ6 until the roll layer
  assert.match(m.headline, /MINUTE WAVE 4 DOWN/);
});
test("Minute: nothing else changes, and the trade gate says the same as before", () => {
  const before = run(start(fresh())), after = run(withMinute(start(fresh())));
  for (const d of ["micro", "submicro"]) assert.deepEqual([cards(after)[d]?.headline, cards(after)[d]?.direction], [cards(before)[d]?.headline, cards(before)[d]?.direction], d);
  assert.deepEqual([after.countGate.status, after.countGate.reasons], [before.countGate.status, before.countGate.reasons]);
  assert.deepEqual(e3(after, nowOf(candles)).direction, e3(before, nowOf(candles)).direction);
});
test("Minute: with no newer count of Brian's, or a bot's Minute count, the old card stays byte for byte", () => {
  const off = JSON.stringify(cards(run(start(fresh()), {on: false})).minute);
  assert.equal(JSON.stringify(cards(run(start(fresh()))).minute), off);
  assert.equal(JSON.stringify(cards(run(withMinute(start(fresh()), {...MINUTE4, id: "x", madeBy: "bot"}))).minute), off);
  assert.equal(JSON.stringify(cards(run(withMinute(start(fresh())), {on: false})).minute), off);
});
test("Minute: a close above 7499.75 is told on the card, which keeps its waves; it adds no stop of its own", () => {
  const b = withMinute(start(fresh())), bars = [...candles, ...[7502, 7503].map((c, i) => ({time: candles.at(-1).time + 600 * (i + 1), open: c, high: c + 1, low: c - 1, close: c, volume: 1}))], s = run(b, {bars});
  assert.equal(cards(s).minute.activeWave, "W4"); assert.match(cards(s).minute.headline, /MINUTE WAVE 4 DOWN.*LINE CROSSED/);
  assert.ok(!(s.countGate.reasons ?? []).some(r => /minute/.test(r)), JSON.stringify(s.countGate.reasons));
});

// ---- Minor 1 while Brian's Minute waves make it (12/31) ----
const MINUTE_1231 = {...all.counts.find(c => c.id === "minute-20261231"), publishFromUtc: MINUTE4.publishFromUtc};
test("Minute 12/31: it starts at 6948.75; its boxes and its two lines are the same as before", () => {
  const m = cards(run(withMinute(start(fresh()), MINUTE_1231))).minute, was = cards(run(withMinute(start(fresh())))).minute;
  assert.equal(m.waves[0].from.displayPrice, 6948.75); assert.equal(m.activeWave, "W4");
  assert.deepEqual(m.levels.map(l => l.displayPrice), was.levels.map(l => l.displayPrice));
  assert.deepEqual([m.invalidation.price, m.hardLimit.price], [was.invalidation.price, was.hardLimit.price]);
});
const lowOf = k => k.minute.lowSoFar.displayPrice, q4 = x => Math.round(x * 4) / 4;
test("Minor 1 up: starts where Minute 1 starts, fibs of Minute 5 from the wave 4 low, the wave 3 limit last, old boxes gone, its lines untouched", () => {
  const old = cards(run(start(fresh()))).minor, k = cards(run(withMinute(start(fresh()), MINUTE_1231))), m = k.minor, low = lowOf(k);
  assert.doesNotMatch(JSON.stringify(m), /7502[^.]|7438\.25|RETRACEMENT/i);
  assert.deepEqual([m.activeWave, m.direction, m.start.displayPrice, m.start.dateAz, m.start.timeAz], ["W1", "UP", 6948.75, "2026-12-16", "09:10"]);
  assert.deepEqual(m.levels.map(l => l.displayPrice), [...[0.382, 0.5, 0.618, 0.786].map(r => q4(low + 328 * r)), low + 281.25]);
  assert.equal(m.levels.at(-1).label, "LIMIT"); assert.deepEqual(m.next.rows[0].levels.map(l => l.price), m.levels.map(l => l.price));
  assert.match(m.next.label, /IF MINUTE 4 ENDED AT/); assert.match(m.innerDegree.label, /Minute wave 4 down is running now/); assert.match(m.note, /done when Minute 5 is done/);
  for (const x of ["killRule", "invalidation", "mustHold", "structuralReference"]) assert.deepEqual(m[x], old[x], x);
});
const add = (...rows) => [...candles, ...rows.map(([h, l, c], i) => ({time: candles.at(-1).time + 600 * (i + 1), open: c, high: h, low: l, close: c, volume: 1}))];
test("Minor 1 fibs: a new low moves them; a box is green only when price reached it after that low, not on the way down", () => {
  const b = withMinute(start(fresh()), MINUTE_1231), one = cards(run(b, {bars: add([7360, 7300, 7350], [7430, 7345, 7425.5])})).minor;
  assert.deepEqual(one.levels.map(l => [l.displayPrice, l.status]), [[7425.25, "TOUCHED"], [7464, "WATCH"], [7502.75, "WATCH"], [7557.75, "WATCH"], [7581.25, "WATCH"]]);
});
test("Minor 1 fibs: wave 4 marked done gives fixed boxes from its end; a count saved in the other contract stays right", () => {
  const five = cards(run(withMinute(start(fresh()), {...MINUTE_1231, points: [...MINUTE_1231.points, {price: 7344.25, contract: "ESH7", at: "2026-12-24 10:30"}]}))).minor;
  assert.match(five.next.label, /FROM THE MINUTE 4 END/); assert.equal(five.levels.at(-1).displayPrice, 7344.25 + 281.25); assert.equal(five.levels.length, 5);
  const z = MINUTE_1231.points.map(p => ({...p, price: p.price - 63.75, contract: "ESZ6"}));
  assert.equal(cards(run(withMinute(start(fresh()), {...MINUTE_1231, points: z}))).minor.start.displayPrice, 6948.75);
});
test("Minute with a bad contract or price: only Minute is a problem; Micro, Submicro and the gate do not change, no old Minor boxes", () => {
  const ok = run(withMinute(start(fresh()), MINUTE_1231)), P = MINUTE_1231.points;
  for (const bad of [{...P[1], contract: "ESM7"}, {...P[1], price: 7276.8}]) {
    const s = run(withMinute(start(fresh()), {...MINUTE_1231, points: [P[0], bad, ...P.slice(2)]})), k = cards(s);
    assert.equal(s.botCards.status, "LIVE"); assert.deepEqual([s.countGate.status, s.countGate.reasons], [ok.countGate.status, ok.countGate.reasons]);
    for (const d of ["micro", "submicro"]) assert.deepEqual([k[d].headline, k[d].levels.map(l => l.price)], [cards(ok)[d].headline, cards(ok)[d].levels.map(l => l.price)], d);
    assert.equal(k.minute.cardStatus, "PROBLEM"); assert.deepEqual([k.minor.levels, k.minor.next.rows], [[], []]); assert.doesNotMatch(JSON.stringify(k.minor), /7502[^.]|7438\.25|RETRACEMENT/i);
  }
});
test("chart: every card with a count gives its nodes and its fib lines, Minute and Minor too, with the running low", () => {
  const s = run(withMinute(start(fresh()), MINUTE_1231)), d = s.currentCardChart.degrees;
  for (const x of ["minor", "minute", "micro", "submicro"]) { assert.ok(d[x].nodes.length > 0, `${x} nodes`); assert.ok(d[x].levels.length > 0, `${x} fibs`); }
  assert.deepEqual(d.minute.nodes.map(n => n.price).slice(0, 4), [6948.75, 7276.75, 7218.5, 7499.75]); assert.equal(d.minute.nodes.at(-1).running, true);
  assert.equal(d.minor.nodes[0].price, 6948.75);
});
test("a crossed line never wipes Minute or Minor: same waves and boxes, the line is told, a new low still moves the boxes, trades unchanged (Brian, 12/31 11:08)", () => {
  const ok = run(withMinute(start(fresh()), MINUTE_1231)), was = cards(ok), row = (i, x, l = x - 1) => ({time: candles.at(-1).time + 600 * (i + 1), open: x, high: x + 1, low: l, close: x, volume: 1});
  for (const c of [7520, 7200]) {
    const bars = [...candles, row(0, c), row(1, c)], s = run(withMinute(start(fresh()), MINUTE_1231), {bars}), k = cards(s);
    assert.equal(k.minute.activeWave, "W4"); assert.equal(k.minute.settled, false); assert.match(k.minute.headline, /LINE CROSSED: 10m close/); assert.equal(k.minute.killRule?.ownerRemoved, was.minute.killRule?.ownerRemoved);
    assert.deepEqual(k.minute.levels.map(l => l.displayPrice), was.minute.levels.map(l => l.displayPrice)); assert.deepEqual(k.minute.waves.slice(0, 3).map(w => w.to.displayPrice), [7276.75, 7218.5, 7499.75]);
    assert.equal(k.minor.start.displayPrice, 6948.75); assert.equal(k.minor.levels.length, 5); assert.match(k.minor.innerDegree.label, /its line was crossed/);
    assert.equal(k.minor.levels[2].displayPrice, q4(lowOf(k) + 328 * 0.618)); if (c === 7200) assert.equal(lowOf(k), 7199);
    assert.doesNotMatch(JSON.stringify(k.minor), /7502[^.]|7438\.25|RETRACEMENT/i);
    assert.deepEqual([s.countGate.status, s.countGate.reasons], [run(start(fresh()), {bars}).countGate.status, run(start(fresh()), {bars}).countGate.reasons]);
    for (const d of ["minute", "minor"]) assert.ok(s.currentCardChart.degrees[d].nodes.length > 0 && s.currentCardChart.degrees[d].levels.length > 0, d);
  }
});
test("Minor 1: with only a start there are no boxes; under another Minor wave the old card stays", () => {
  const one = cards(run(withMinute(start(fresh()), {...MINUTE_1231, points: MINUTE_1231.points.slice(0, 1)}))).minor;
  assert.deepEqual([one.levels, one.start.displayPrice], [[], 6948.75]);
  const old = cards(run(start(fresh()))).minor;
  assert.deepEqual(cards(run(withMinute(start(fresh()), {...MINUTE_1231, parent: {degree: "minor", wave: "3"}}))).minor, old);
});
