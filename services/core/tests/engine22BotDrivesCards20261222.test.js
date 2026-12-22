// Engine 22 E8: the bot drives the Submicro card (owner 12/22/2026 12:21 AZ "yes he should kill line and stops"; 12:22 AZ "I want the
// bot to run the Submicro card on its own, on closed 10-minute candles, and recount by itself when a count breaks ... Micro and above stay
// mine for now. My word still wins any time."). Rule sheet docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md. Synthetic 10m bars only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {botDrivesDegreesV1, buildBotDrivenCardV1, applyBotDrivesCardsV1, withBotDrivenLaneV1, gradeBotCallV1, dailyGradeV1, countLinesV1,
  resetBotDrivesMemoryForTests, BOT_DRIVES_SCHEMA} from "../logic/engine22/lanes/botDrivesCardsV1.js";
import {closedBarsV1, buildDegreeLanesV1, botLaneAlertEventsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60000, BAR = 10 * MIN;
const T0 = Date.parse("2026-12-22T14:30:00Z"); // Tue 07:30 AZ, Globex open
const K = 63.75;
const OPEN = () => ({open: true, openedAtMs: T0 - 24 * 3600000});
const tick = v => Math.round(v / 0.25) * 0.25;

// Owner Submicro card (levels' contract ESZ6 = ESH7 - 63.75): A DOWN from 7370.75 (ESH7 7434.50) after W5 7283.00 -> 7370.75.
function ownerCard(extra = {}) {
  return {degree: "submicro", status: "SUBMICRO_A_DOWN_DEVELOPING", activeWave: "A", direction: "DOWN", stage: "SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222",
    ownerCountStatus: "CURRENT", publishFromUtc: "2026-12-22T14:40:00Z", publishedAtUtc: "2026-12-22T14:40:00Z", headline: "SUBMICRO A DOWN",
    parentDegree: "micro", parentWave: "A", ownerDecision: {id: "synthetic-owner-a-down", fromUtc: "2026-12-22T14:40:00Z"},
    waves: [{wave: 1, mark: "1", from: {price: 7172.25, dateAz: "2026-12-18", timeAz: "06:40"}, to: {price: 7229, dateAz: "2026-12-18", timeAz: "07:50"}, status: "COMPLETE"},
      {wave: 4, mark: "4", from: {price: 7296.25}, to: {price: 7283, dateAz: "2026-12-18", timeAz: "09:20"}, status: "COMPLETE"},
      {wave: 5, mark: "5", from: {price: 7283}, to: {price: 7370.75, dateAz: "2026-12-22", timeAz: "07:30"}, status: "COMPLETE"},
      {wave: "A", mark: "A", from: {price: 7370.75, dateAz: "2026-12-22", timeAz: "07:30"}, to: null, status: "DEVELOPING"},
      {wave: "B", mark: "B", from: null, to: null, status: "NEXT"}],
    killRule: {price: 6858.5, type: "CLOSE_BELOW", timeframe: "10m", rule: "10m close below 6858.50", ownerRemoved: true},
    mustHold: {price: 7370.75, type: "CLOSE_ABOVE", timeframe: "10m", rule: "10m close above 7370.75", status: "WATCHING", fromUtc: "2026-12-22T14:40:00Z"},
    readerInvalidation: {price: 7370.75, type: "CLOSE_ABOVE", timeframe: "10m", rule: "10m close above 7370.75"},
    levels: [0.236, 0.382, 0.5, 0.618, 0.786, 1].map(r => ({key: "r" + r, ratio: r, price: tick(7370.75 - 87.75 * r), status: "WATCH",
      ...(r === 1 ? {displayLabel: "1.000"} : {})})),
    ...extra};
}
// Legs -> bars: [from, to, nBars]; each bar a straight step (high/low = the step ends, close = the step end).
function barsOf(legs, t0 = T0) {
  const out = [];
  let t = t0;
  for (const [a, b, n] of legs) for (let j = 0; j < n; j++) {
    const p0 = tick(a + (b - a) * j / n), p1 = tick(a + (b - a) * (j + 1) / n);
    out.push({time: t / 1000, open: p0, high: Math.max(p0, p1), low: Math.min(p0, p1), close: p1}); t += BAR;
  }
  return out;
}
const lastClose = bars => bars.at(-1).time * 1000 + BAR;
const drive = (bars, opts = {}) => {
  const now = opts.now ?? lastClose(bars) + MIN;
  return buildBotDrivenCardV1({ownerCard: opts.card ?? ownerCard(), degree: "submicro", bars: closedBarsV1(bars, now), nowMs: now, k: K, stored: opts.stored ?? null});
};
const gateAt = (card, bars, now, stored = null) => evaluateCountGateV1({cards: {submicro: card}, bars10m: bars, evaluationTimeMs: now, stored, session: OPEN});

// Today's sequence (ESH7): A down 7434.50 -> 7344.25, B up to 7386.75, then C down below 7344.25 (ESZ6: 7370.75 -> 7280.50 -> 7323.00 -> 7265.00).
const TODAY = [[7370.75, 7280.5, 10], [7280.5, 7323, 6], [7323, 7265, 8]];

test("switch: off / empty = nothing; submicro = Submicro only; Micro / Minute are ignored (owner 12:22: Micro and above stay mine)", () => {
  for (const v of [undefined, "", "off", "OFF", "0", "none"]) assert.deepEqual(botDrivesDegreesV1({ENGINE22_BOT_DRIVES_CARDS: v}).degrees, []);
  assert.deepEqual(botDrivesDegreesV1({ENGINE22_BOT_DRIVES_CARDS: "submicro"}).degrees, ["submicro"]);
  const s = botDrivesDegreesV1({ENGINE22_BOT_DRIVES_CARDS: "submicro,micro,minute"});
  assert.deepEqual(s.degrees, ["submicro"]);
  assert.deepEqual(s.ignored, ["micro", "minute"]);
  assert.equal(botDrivesDegreesV1({ENGINE22_BOT_DRIVES_CARDS: "micro"}).on, false);
});

test("today's sequence: A -> B -> C on closed bars, C below the A end is C (not A extending), and the gate is never KILLED", () => {
  const all = barsOf(TODAY);
  const seen = [];
  let stored = null;
  for (let n = 3; n <= all.length; n++) {
    const bars = all.slice(0, n), now = lastClose(bars) + MIN;
    const r = drive(bars, {now});
    const g = gateAt(r.card, bars, now, stored);
    stored = {kills: {}, last: null};
    assert.equal(g.gate.status, "OK", `bar ${n}: gate ${g.gate.status} ${g.gate.reasons}`);
    assert.equal(g.gate.degreesChecked[0].state, "OK");
    if (seen.at(-1) !== r.card.activeWave) seen.push(r.card.activeWave);
  }
  assert.deepEqual(seen, ["A", "B", "C"]);
  const r = drive(all);
  assert.equal(r.card.activeWave, "C");
  assert.equal(r.card.direction, "DOWN");
  assert.equal(r.card.lowSoFar.price, 7265);
  assert.deepEqual(r.card.botDriven.legs.map(l => [l.wave, l.start, l.end]), [["A", 7370.75, 7280.5], ["B", 7280.5, 7323], ["C", 7323, 7265]]);
  // Kill = a close back above the count's own start (7370.75 = ESH7 7434.50), never "below the A end".
  assert.equal(r.card.killRule.price, 7370.75);
  assert.equal(r.card.killRule.type, "CLOSE_ABOVE");
  assert.equal(r.card.killRule.displayPrice, 7434.5);
  assert.equal(r.card.readerInvalidation.price, 7370.75);
  assert.equal(r.card.killRule.ownerRemoved, undefined, "the bot's line is a real stop (owner 12:21 'kill line and stops')");
  // C boxes: B end - A (90.25) x 0.618 ... 1.618, never past 1.618 (P3).
  assert.deepEqual(r.card.levels.map(l => l.ratio), [0.618, 0.786, 1, 1.272, 1.382, 1.618]);
  assert.equal(r.card.levels[2].price, tick(7323 - 90.25));
  assert.equal(r.card.levels[0].price, tick(7323 - 0.618 * 90.25));
  assert.equal(r.card.levels[0].status, "TOUCHED");
  assert.equal(r.card.levels[2].status, "WATCH");
  assert.ok(r.card.levels.every(l => typeof l.displayPrice === "number"));
  assert.equal(r.card.botDriven.alsoKillIf[0].price, tick(7323 - 1.618 * 90.25), "C cap line = B - 1.618 x A");
  assert.equal(r.card.schema, undefined);
  assert.equal(r.card.botDriven.schema, BOT_DRIVES_SCHEMA);
});

test("normal progress never kills: a B that dips below the A end merges back (A extends), no BREAK", () => {
  const bars = barsOf([[7370.75, 7280.5, 10], [7280.5, 7323, 6], [7323, 7300, 2], [7300, 7275, 1]]);
  const r = drive(bars);
  assert.equal(r.breaks.length, 0);
  assert.ok(["A", "C"].includes(r.card.activeWave));
  assert.equal(gateAt(r.card, bars, lastClose(bars) + MIN).gate.status, "OK");
});

test("a true P1 break kills: W2 closes below the W1 start -> gate KILLED for that bar; next closed bar the bot recounts and the gate is OK", () => {
  // After C 7265: W1 up to 7300, W2 down closes below the W1 start 7265 (P1.1), then one more bar.
  const pre = barsOf([...TODAY, [7265, 7300, 5], [7300, 7280, 3]]);
  const r0 = drive(pre);
  assert.equal(r0.card.activeWave, "W2");
  assert.equal(r0.card.killRule.price, 7265);
  assert.equal(r0.card.killRule.type, "CLOSE_BELOW");
  const brk = barsOf([[7280, 7262, 1]], lastClose(pre));
  const b1 = [...pre, ...brk], now1 = lastClose(b1) + MIN;
  const r1 = drive(b1, {now: now1});
  assert.equal(r1.card.botDriven.status, "COUNT_BROKEN_RECOUNT_NEXT_BAR");
  assert.ok(r1.card.countVoid, "Engine 3 v7 reads countVoid -> expectation CANCELLED");
  assert.equal(r1.card.killRule.price, 7265, "the fired line stays on the card for the break window");
  const g1 = gateAt(r1.card, b1, now1 + MIN);
  assert.equal(g1.gate.status, "KILLED");
  assert.equal(g1.gate.degreesChecked[0].killClose, 7262);
  // Next closed bar: recount = A DOWN from the last swing high (7300, P14), its own kill line armed from this bar's close.
  const b2 = [...b1, ...barsOf([[7262, 7258, 1]], lastClose(b1))], now2 = lastClose(b2) + MIN;
  const r2 = drive(b2, {now: now2});
  assert.equal(r2.card.botDriven.recountNo, 1);
  assert.equal(r2.card.activeWave, "A");
  assert.equal(r2.card.direction, "DOWN");
  assert.equal(r2.card.botDriven.origin.price, 7300);
  assert.equal(r2.card.botDriven.origin.source, "BOT_RECOUNT");
  assert.equal(r2.card.killRule.price, 7300);
  assert.equal(r2.card.killRule.type, "CLOSE_ABOVE");
  assert.equal(r2.card.killRule.armedFromUtc, new Date(lastClose(b2)).toISOString());
  assert.equal(r2.card.countVoid, undefined);
  assert.equal(r2.card.botDriven.recountCandidates[0].wave, "A");
  assert.equal(r2.card.botDriven.recountCandidates[0].leading, true);
  // The gate (with the stored kill of the broken count) is OK again: the recount is a new count (new line + watch time).
  const g2 = gateAt(r2.card, b2, now2, g1.store);
  assert.equal(g2.gate.status, "OK", g2.gate.reasons.join(","));
  assert.ok(r2.calls.some(c => c.kind === "BREAK") && r2.calls.some(c => c.kind === "RECOUNT"));
});

test("the count's own start broken (a 10m close above the owner A start) kills; the recount is A UP from the low (P14)", () => {
  const pre = barsOf([[7370.75, 7280.5, 10], [7280.5, 7360, 6]]);
  const brk = [...pre, ...barsOf([[7360, 7375, 1]], lastClose(pre))];
  const r = drive(brk);
  assert.equal(r.card.botDriven.status, "COUNT_BROKEN_RECOUNT_NEXT_BAR");
  assert.equal(gateAt(r.card, brk, lastClose(brk) + 2 * MIN).gate.status, "KILLED");
  const nxt = [...brk, ...barsOf([[7375, 7378, 1]], lastClose(brk))];
  const r2 = drive(nxt);
  assert.equal(r2.card.activeWave, "A");
  assert.equal(r2.card.direction, "UP");
  assert.equal(r2.card.botDriven.origin.price, 7280.5);
  assert.equal(r2.card.killRule.type, "CLOSE_BELOW");
  assert.equal(r2.card.killRule.price, 7280.5);
  // Its boxes = the retrace of the move into the recount (7370.75 -> 7280.50), six boxes, 1.000 display only.
  assert.equal(r2.card.levels.length, 6);
  assert.equal(r2.card.levels.at(-1).price, 7370.75);
  assert.equal(r2.card.levels.at(-1).displayOnly, true);
  assert.ok(r2.card.botDriven.recountCandidates.some(c => /still extending/.test(c.text)));
});

test("a wick past the kill line is not a kill (P12): close back inside", () => {
  const pre = barsOf([[7370.75, 7280.5, 10], [7280.5, 7360, 6]]);
  const wick = [...pre, {time: lastClose(pre) / 1000, open: 7360, high: 7378, low: 7355, close: 7362}];
  const r = drive(wick);
  assert.equal(r.breaks.length, 0);
  assert.equal(gateAt(r.card, wick, lastClose(wick) + MIN).gate.status, "OK");
});

test("owner override: a newer owner decision is the bot's new start; the stored recount of the old owner card is ignored", () => {
  const pre = barsOf([[7370.75, 7280.5, 10], [7280.5, 7360, 6]]);
  const brk = [...pre, ...barsOf([[7360, 7375, 1], [7375, 7378, 1]], lastClose(pre))];
  const r = drive(brk);
  assert.equal(r.card.botDriven.recountNo, 1);
  // Owner now says: W1 UP from 7280.50 (published after the bars above).
  const pub = new Date(lastClose(brk)).toISOString();
  const az = new Date(T0 + 9 * BAR - 7 * 3600000).toISOString();
  const owner2 = ownerCard({activeWave: "W1", direction: "UP", stage: "SUBMICRO_W1_UP_OWNER", publishFromUtc: pub, publishedAtUtc: pub, ownerDecision: {id: "synthetic-owner-w1", fromUtc: pub},
    waves: [{wave: 1, mark: "1", from: {price: 7280.5, dateAz: az.slice(0, 10), timeAz: az.slice(11, 16)}, to: null, status: "DEVELOPING"}]});
  const r2 = drive(brk, {card: owner2, stored: r.store});
  assert.equal(r2.card.botDriven.recountNo, 0);
  assert.equal(r2.card.botDriven.origin.source, "OWNER");
  assert.equal(r2.card.botDriven.ownerStart.ownerDecisionId, "synthetic-owner-w1");
  assert.equal(r2.card.activeWave, "W1");
  assert.notEqual(r2.store.ownerKey, r.store.ownerKey);
  // The owner's own lines are watched from his publish time: no bar before it can break the new count.
  assert.ok(Date.parse(r2.card.killRule.armedFromUtc) >= Date.parse(pub));
});

test("stored recount: once the break bar has left the loaded window the bot keeps its recount (no stored gate kill re-fires)", () => {
  const pre = barsOf([[7370.75, 7280.5, 10], [7280.5, 7360, 6]]);
  const all = [...pre, ...barsOf([[7360, 7375, 1], [7375, 7390, 3]], lastClose(pre))];
  const r = drive(all);
  const later = all.slice(-2); // the window no longer holds the owner start or the break bar
  const r2 = drive(later, {stored: r.store});
  assert.equal(r2.card.botDriven.recountNo, 1);
  assert.equal(r2.card.botDriven.origin.price, 7280.5);
  assert.equal(r2.card.killRule.price, r.card.killRule.price);
});

test("no lookahead: the forming bar is not read", () => {
  const bars = barsOf(TODAY);
  const forming = {time: lastClose(bars) / 1000, open: 7265, high: 7400, low: 7265, close: 7399};
  const now = lastClose(bars) + 5 * MIN;
  const a = buildBotDrivenCardV1({ownerCard: ownerCard(), bars: closedBarsV1([...bars, forming], now), nowMs: now, k: K});
  const b = buildBotDrivenCardV1({ownerCard: ownerCard(), bars: closedBarsV1(bars, now), nowMs: now, k: K});
  assert.deepEqual(a.card, b.card);
});

test("fresh = closed bars; no closed bar for > 20 min in the Globex session = UNKNOWN", () => {
  const bars = barsOf(TODAY);
  const r = drive(bars, {now: lastClose(bars) + 25 * MIN});
  assert.equal(r.card.botDriven.status, "UNKNOWN");
  assert.equal(r.card.botDriven.freshness.stale, true);
});

test("kill lines by wave (rule sheet §4): W2/W3 = W1 start, W4/W5 = W1 end", () => {
  const mk = (wave, legs) => ({n: 1, armedAtMs: 0, ownerWaves: [], origin: legs[0], legs: legs.map((l, i) => ({wave: l[0], dir: l[1], start: {price: l[2], t: i}, ext: {price: l[3], t: i + 1}, labelledAtMs: i * 10}))});
  const base = [["W1", "UP", 100, 130], ["W2", "DOWN", 130, 115], ["W3", "UP", 115, 170], ["W4", "DOWN", 170, 150], ["W5", "UP", 150, 175]];
  for (const [n, price, type] of [[2, 100, "CLOSE_BELOW"], [3, 100, "CLOSE_BELOW"], [4, 130, "CLOSE_BELOW"], [5, 130, "CLOSE_BELOW"]]) {
    const c = mk(null, base.slice(0, n));
    c.origin = {price: 100, t: 0, wave: "W1", dir: "UP"};
    const l = countLinesV1(c).primary;
    assert.deepEqual([l.price, l.type], [price, type], `W${n}`);
  }
});

test("readers (E7): the bot card keeps the field shapes, W1-W5 / A-C names, six levels max, ratios <= 1.618, displayPrice on every price", () => {
  const r = drive(barsOf(TODAY));
  const c = r.card;
  assert.ok(["W1", "W2", "W3", "W4", "W5", "A", "B", "C"].includes(c.activeWave));
  assert.ok(["UP", "DOWN"].includes(c.direction));
  assert.ok(c.levels.length <= 6);
  assert.ok(c.levels.every(l => !(l.ratio > 1.618)));
  assert.equal(typeof c.publishedAtUtc, "string");
  assert.ok(Date.parse(c.publishFromUtc) <= lastClose(barsOf(TODAY)) + MIN);
  const walk = (o, p = "card") => { if (Array.isArray(o)) return o.forEach((x, i) => walk(x, `${p}[${i}]`)); if (!o || typeof o !== "object") return;
    if (typeof o.price === "number") assert.equal(typeof o.displayPrice, "number", `${p} has no displayPrice`); for (const [k2, v] of Object.entries(o)) walk(v, `${p}.${k2}`); };
  walk(c);
  // Dropped owner-count fields the bot does not own (listed in the PR).
  for (const f of ["mustHold", "parentMustHold", "invalidation", "aWrongIf", "structuralReference"]) assert.equal(c[f], undefined, f);
});

test("two-lane reader block on a bot-driven degree: bot side = the driven count, no disagreement flag, no disagreement alert", async () => {
  const bars = barsOf(TODAY), now = lastClose(bars) + MIN;
  const lane = buildDegreeLanesV1({card: ownerCard(), degree: "submicro", bars: closedBarsV1(bars, now), nowMs: now, k: K, contracts: {levels: "ESZ6", bars: "ESH7"}});
  const r = drive(bars, {now});
  const out = withBotDrivenLaneV1(lane, r.card, K);
  assert.equal(out.drivenByBot, true);
  assert.equal(out.disagreement, null);
  assert.equal(out.reader.bot.wrongIf.price, r.card.killRule.price);
  assert.equal(out.reader.bot.expectedNext, `${r.card.expectedNext.wave} ${r.card.expectedNext.direction}`);
  assert.equal(botLaneAlertEventsV1({available: true, degreeOrder: ["submicro"], degrees: {submicro: out}}).length, 0);
  // Engine 3 v8 AI second-lane reader (#1056, ai/secondLane.js) reads the driven lane: same wave, start / extreme on the chart contract.
  const {readSecondLane} = await import("../logic/engine3/v8/ai/secondLane.js");
  const sl = readSecondLane({engine22WaveStrategy: {currentWavelength: {ownerNov29LowerDegree: {submicro: {...r.card, lanes: out}}}}, now});
  assert.equal(sl.submicro.read, true, sl.submicro.reason);
  assert.equal(sl.submicro.wave, "C");
  assert.equal(sl.submicro.start, 7323 + K);
  assert.equal(sl.submicro.extreme, 7265 + K);
  assert.deepEqual(sl.submicro.wrongIf, {price: 7370.75 + K, side: "above"});
});

test("switch off = byte-identical: the same object back, no file written, no events", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22bot-off-"));
  const cw = {ownerNov29LowerDegree: {schema: "x", submicro: ownerCard()}, other: 1};
  const before = JSON.stringify(cw);
  for (const env of [{}, {ENGINE22_BOT_DRIVES_CARDS: "off"}, {ENGINE22_BOT_DRIVES_CARDS: "micro"}]) {
    const r = applyBotDrivesCardsV1({currentWavelength: cw, bars10m: barsOf(TODAY), evaluationTimeMs: T0 + 3 * 3600000, nowMs: T0 + 3 * 3600000,
      env, transitionStorePath: path.join(dir, "t.json")});
    assert.equal(r.currentWavelength, cw);
    assert.equal(r.summary, null);
    assert.deepEqual(r.alertEvents, []);
  }
  assert.equal(JSON.stringify(cw), before);
  assert.deepEqual(fs.readdirSync(dir), []);
  // Wiring: with the switch off the strategy passes the same cards to the gate and the two lanes and publishes no botDrivenCards key.
  const src = fs.readFileSync(path.join(HERE, "../logic/engine22/wave/buildEngine22WaveStrategy.js"), "utf8");
  assert.match(src, /const ownerCardsForLanes = currentWavelength\?\.ownerNov29LowerDegree \?\? null;/);
  assert.match(src, /\.\.\.\(botDrivenCards \? \{botDrivenCards\} : \{\}\)/);
  assert.match(src, /laneEvents:botDriveAlertEvents\.length \? \[\.\.\.botLaneAlertEventsV1\(twoLaneCards\), \.\.\.botDriveAlertEvents\] : botLaneAlertEventsV1\(twoLaneCards\)/);
});

test("switch on (live): card replaced before the gate, append-only call log, store, one alert per recent call, daily grade + note", () => {
  resetBotDrivesMemoryForTests();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22bot-on-"));
  const env = {ENGINE22_BOT_DRIVES_CARDS: "submicro"};
  const raw = barsOf(TODAY).map(b => ({...b, high: b.high + K, low: b.low + K, close: b.close + K, open: b.open + K}));
  const shifted = raw.map(b => ({...b, high: b.high - K, low: b.low - K, close: b.close - K}));
  const cw = {ownerNov29LowerDegree: {schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: ownerCard(), micro: {degree: "micro"}}};
  const now = lastClose(shifted) + MIN;
  const run = n => applyBotDrivesCardsV1({currentWavelength: cw, bars10m: shifted, evaluationTimeMs: n, nowMs: n, env, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"},
    transitionStorePath: path.join(dir, "engine22-transitions.json")});
  const first = run(T0 + 3 * BAR + MIN); // the switch goes on here: history before it is not logged as calls
  assert.deepEqual(first.alertEvents, []);
  const r = run(now);
  assert.equal(r.currentWavelength.ownerNov29LowerDegree.submicro.botDriven.degree, "submicro");
  assert.equal(r.currentWavelength.ownerNov29LowerDegree.micro, cw.ownerNov29LowerDegree.micro, "Micro unchanged (owner's)");
  assert.equal(r.ownerCards, cw.ownerNov29LowerDegree);
  const bdir = path.join(dir, "engine22-bot-cards");
  const day = new Date(now - 7 * 3600000).toISOString().slice(0, 10);
  const log = path.join(bdir, `calls-${day}.jsonl`);
  const lines1 = fs.readFileSync(log, "utf8").trim().split("\n");
  assert.ok(lines1.some(l => JSON.parse(l).kind === "NEW_WAVE"));
  assert.ok(lines1.every(l => Date.parse(JSON.parse(l).atUtc) >= T0 + 2 * BAR), "nothing from before the switch went on");
  assert.ok(fs.existsSync(path.join(bdir, "state-submicro.json")));
  run(now);
  assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n"), lines1, "a call is written once (append-only, no duplicates)");
  assert.ok(r.alertEvents.every(e => e.kind === "BOT_LANE_DISAGREES" && /Research only/.test(e.alert.message)));
  assert.ok(r.alertEvents.every(e => !/7[0-9]{3}\.\d\d/.test(e.alert.message) || /73\d\d|74\d\d/.test(e.alert.message)), "chart prices (ESH7)");
  // Daily grade at 14:15 AZ (21:15Z): grades file + one note event.
  resetBotDrivesMemoryForTests();
  const late = Date.parse("2026-12-22T21:20:00Z");
  const r3 = applyBotDrivesCardsV1({currentWavelength: cw, bars10m: shifted, evaluationTimeMs: late, nowMs: late, env, barTranslation: {subtract: K, to: "ESZ6", from: "ESH7"},
    transitionStorePath: path.join(dir, "engine22-transitions.json")});
  const note = r3.alertEvents.find(e => e.botCardKind === "DAILY_NOTE");
  assert.ok(note, "daily note");
  assert.match(note.alert.message, /^Submicro bot 12\/22: \d+ calls — \d+ right, \d+ early, \d+ late, \d+ wrong, \d+ open\. Learned: /);
  assert.ok(fs.existsSync(path.join(bdir, `grades-submicro-${day}.json`)));
});

test("grading: RIGHT / WRONG / EARLY, and a miss on 3 separate days becomes a proposed lesson", () => {
  const b = (i, h, l, c) => ({t: T0 + i * BAR, h, l, c});
  const at = new Date(T0).toISOString();
  const nw = {kind: "NEW_WAVE", atUtc: at, direction: "DOWN", price: 100, killLineAfter: {price: 110, type: "CLOSE_ABOVE"}, startBarStartUtc: at};
  assert.equal(gradeBotCallV1(nw, [b(0, 101, 97, 98), b(1, 99, 93, 94)], {endMs: T0 + 9 * BAR}).grade, "RIGHT");
  assert.equal(gradeBotCallV1(nw, [b(0, 104, 99, 103), b(1, 112, 103, 111)], {endMs: T0 + 9 * BAR}).grade, "WRONG");
  const we = {kind: "WAVE_END_CANDIDATE", atUtc: at, direction: "DOWN", price: 100, start: 140, lengthPts: 40, extremeBarStartUtc: at};
  assert.equal(gradeBotCallV1(we, [b(0, 104, 101, 103), b(1, 117, 105, 116)], {endMs: T0 + 9 * BAR}).grade, "RIGHT");
  assert.equal(gradeBotCallV1(we, [b(0, 101, 95, 96), b(1, 115, 96, 114)], {endMs: T0 + 9 * BAR}).grade, "EARLY");
  assert.equal(gradeBotCallV1(we, [b(0, 101, 95, 96), b(1, 97, 90, 91)], {endMs: T0 + 9 * BAR}).grade, "WRONG");
  const miss = day => ({day, items: [{kind: "WAVE_END_CANDIDATE", grade: "EARLY"}]});
  const g = dailyGradeV1({day: "2026-12-22", records: [{...we, degree: "submicro", id: "x"}], bars: [b(0, 101, 95, 96), b(1, 115, 96, 114)], endMs: T0 + 9 * BAR,
    history: [miss("2026-12-18"), miss("2026-12-19")]});
  assert.equal(g.counts.early, 1);
  assert.equal(g.lessons.length, 1);
  assert.equal(g.lessons[0].kind, "WAVE_END_CANDIDATE:EARLY");
  assert.match(g.note, /lesson proposed/);
});

test("the bot never writes the owner anchors file and never touches Micro / Minute", () => {
  const anchors = path.join(HERE, "../data/engine22/owner-anchors.json");
  const before = fs.readFileSync(anchors, "utf8");
  drive(barsOf(TODAY));
  assert.equal(fs.readFileSync(anchors, "utf8"), before);
  const src = fs.readFileSync(path.join(HERE, "../logic/engine22/lanes/botDrivesCardsV1.js"), "utf8");
  assert.doesNotMatch(src, /owner-anchors\.json"|writeOwnerAnchors/);
  assert.match(src, /BOT_DRIVES_ALLOWED = Object\.freeze\(\["submicro"\]\)/);
});

test("readers (E7): chart current-card nodes, Engine 3 v8 and Engine 6 advisory fields read the bot-driven card", async () => {
  const {currentCardStateV1, cardWavePointsV1} = await import("../logic/engine22/chart/buildCurrentCardChartV1.js");
  const {engine22ForV8} = await import("../logic/engine3/v8/runEngine3V8.js");
  const {readSubmicroCard} = await import("../logic/engine3/v7/sourceEngine22.js");
  const bars = barsOf(TODAY), now = lastClose(bars) + MIN;
  const r = drive(bars, {now});
  assert.equal(currentCardStateV1(r.card, "submicro", now).current, true);
  const pts = cardWavePointsV1(r.card);
  assert.ok(pts.some(p => p.label === "B end" && p.price === 7323 + K) && pts.some(p => /low so far/.test(p.label)), JSON.stringify(pts.map(p => p.label)));
  const cw = {ownerNov29LowerDegree: {schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: r.card}};
  const v8 = engine22ForV8(readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now, bars10m: []}));
  assert.equal(v8.countKilled, false);
  assert.equal(v8.submicro.wave, "C");
  assert.equal(v8.submicro.direction, "DOWN");
  // Engine 6 advisory reads activeWave / direction / stage / publishedAtUtc / transitionState of the card (buildEngine6AdvisoryContext.js:81-90).
  assert.equal(r.card.activeWave, "C");
  assert.equal(r.card.stage, "SUBMICRO_BOT_C_DOWN");
  assert.equal(r.card.transitionState, undefined);
});
