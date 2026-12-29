// Engine 22 card builder: Brian's chart of 12/21 to 12/23, 11:37 AZ. First labelled A-B-C-D-E, then agreed as a W-X-Y inside Micro B. The turning
// points and the closes named below are the real ones (ESH7); the candles between them are straight lines, so no market data is kept here.
import test from "node:test";
import assert from "node:assert/strict";
import {buildWaveCards} from "../logic/engine22/cards/buildWaveCards.js";

const CANDLE = 600000, ms = at => Date.parse(`${at.replace(" ", "T")}:00-07:00`), az = t => new Date(t - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const [TOP, A, W1, W2, W, X, SPIKE, LOW, Ya, Yb] = [[7434.5, "2026-12-21 07:30"], [7344.25, "2026-12-22 10:30"], [7386.75, "2026-12-22 11:40"], [7368, "2026-12-22 13:10"], [7398.75, "2026-12-22 16:10"],
  [7353.75, "2026-12-22 19:30"], [7406.5, "2026-12-23 06:30"], [7366.5, "2026-12-23 07:30"], [7413.75, "2026-12-23 07:40"], [7379.25, "2026-12-23 08:20"]];
const TURNS = [TOP, A, W1, W2, W, X, SPIKE, LOW, Ya, Yb], CLOSES = {"2026-12-21 07:30": 7404, "2026-12-23 06:20": 7400.25, "2026-12-23 07:40": 7408.5};
/** One candle every 10 minutes: straight from turn to turn, the turn itself only a wick, then through `more` ([close, wick?] each) after 11:20. */
function candles(more) {
  const stops = [...TURNS, [7422.75, "2026-12-23 11:20"]].map(([p, at]) => ({p, t: ms(at)})), out = [];
  const add = (t, close, wick = close) => out.push({time: t / 1000, open: close, high: Math.max(close, wick), low: Math.min(close, wick), close});
  for (let t = stops[0].t, i = 0; t <= stops.at(-1).t; t += CANDLE) {
    while (i < stops.length - 2 && t > stops[i + 1].t) i++;
    const [a, b] = [stops[i], stops[i + 1]], on = Math.round((a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t)) * 4) / 4, turn = stops.slice(0, -1).findIndex(s => s.t === t);
    const top = turn >= 0 && turn % 2 === 0, inside = turn < 0 ? on : on + (top ? -3 : 3);
    add(t, CLOSES[az(t)] ?? inside, on);
  }
  more.forEach(([close, wick], i) => add(stops.at(-1).t + (i + 1) * CANDLE, close, wick));
  return out;
}
const P = ([price, at]) => ({price, contract: "ESH7", at}), old = ([price, at]) => ({price: price - 63.75, contract: "ESZ6", at});
function show(submicro, more = [[7424.75]], {point = P, by = {madeBy: "bot", reason: "test"}, micro = {}} = {}) {
  const publishFromUtc = "2026-12-23T18:31:00Z", owner = {madeBy: "owner", words: "test", publishFromUtc};
  const document = {schema: "engine22.waveCounts.v1", rolls: [{from: "ESZ6", to: "ESH7", points: 63.75, feedSwitchUtc: "2026-12-01T23:00:00Z", approvedBy: "owner"}], priceRange: {min: 100, max: 90000}, ideas: [], counts: [
    {id: "minute", degree: "minute", ...owner, pattern: "1-5", direction: "UP", parent: null, points: [[6922.25, "2026-11-30 07:30"], TOP].map(point)},
    {id: "micro", degree: "micro", ...owner, pattern: "A-B-C", direction: "DOWN", parent: {degree: "minute", wave: "2"}, points: [TOP, A].map(point), ...micro},
    {id: "sub", degree: "submicro", publishFromUtc, direction: "UP", parent: {degree: "micro", wave: "B"}, ...by, ...submicro, points: submicro.points.map(point)}]};
  const bars10m = candles(more);
  return buildWaveCards({document, bars10m, barContract: "ESH7", evaluationTimeMs: bars10m.at(-1).time * 1000 + CANDLE + 60000, zonesText: "NEG 100.00-101.00"}).cards;
}
const WXY = {pattern: "W-X-Y", points: [A, W, X]}, INSIDE_Y = {pattern: "A-B-C", correction: "ZIGZAG", points: [X, Ya, Yb]};

test("today's count is good: W 7344.25 to 7398.75, X 7353.75, Y running inside Micro B, also with the prices as they are stored", () => {
  for (const point of [P, old]) {
    const {micro, submicro: s} = show(WXY, undefined, {point});
    assert.deepEqual([s.status, s.wave, s.settled, s.wrongIf.price, s.ruler.points], ["RUNNING", "Y", true, 7353.75, 54.5], s.text);
    assert.deepEqual([s.warnings, s.lookFor.some(l => /not there yet/.test(l))], [[], false], "Y is past the end of W already");
    assert.deepEqual([micro.status, micro.wave, micro.settled, micro.wrongIf.price, micro.limit.price], ["RUNNING", "B", true, 7344.25, 7490.25]);
  }
});
test("inside Y: a 7413.75, b 7379.25, c running; c the same size as a is 7439.25", () => {
  const {submicro: s} = show(INSIDE_Y);
  assert.deepEqual([s.status, s.wave, s.settled, s.ruler.points, s.wrongIf.price], ["RUNNING", "C", true, 60, 7379.25], s.text);
  assert.equal(s.levels.find(l => l.ratio === 1).price, 7439.25);
});
test("the same five legs called a triangle: refused for a bot, told to Brian, and W-X-Y is named", () => {
  const five = {pattern: "a-b-c-d-e", points: [A, W, X, Ya, Yb]}, why = /The highs \(7398\.75, 7413\.75\) and the lows \(7344\.25, 7353\.75, 7379\.25\) are all climbing, .* Check a double three \(W-X-Y\) first/;
  const bot = show(five).submicro, his = show(five, undefined, {by: {madeBy: "owner", words: "test"}}).submicro;
  assert.equal(bot.status, "PROBLEM");
  assert.match(bot.text, why);
  assert.equal(his.status, "RUNNING");
  assert.match(his.warnings.join(), why);
});
test("Micro B past 7434.50: a warning on Minute and Micro, no broken card, and not settled; past 7490.25 it breaks", () => {
  for (const sub of [WXY, INSIDE_Y]) {
    const c = show(sub, [[7431], [7440]]);
    assert.deepEqual([c.minute.status, c.micro.status, c.submicro.status], ["RUNNING", "RUNNING", "RUNNING"]);
    assert.match(c.minute.warnings.join(), /Wave 2 closed past the start 7434\.50.* still good only as a flat, up to 7490\.25/);
    assert.match(c.micro.warnings.join(), /Wave B closed past the start of wave A 7434\.50.* still good only as a flat, up to 7490\.25.*Nobody can tell/);
    assert.deepEqual([c.minute.settled, c.micro.settled], [false, false]);
    assert.deepEqual([show(sub, [[7431], [7434.5, 7437]]).minute.settled, show(sub, [[7440], [7490.25]]).minute.status], [true, "RUNNING"], "a wick, or a close on the line");
    const gone = show(sub, [[7440], [7490.5]]);
    assert.deepEqual([gone.minute.status, gone.micro.status], ["BROKEN", "BROKEN"]);
  }
  assert.equal(show(WXY, [[7440]], {micro: {correction: "ZIGZAG"}}).minute.status, "BROKEN", "an A of five waves: the start is the line");
});
