// Engine 22: Brian's Submicro count after the bot's own Micro broke (the two holes the independent checker found on 12/30). His count stays on the card with
// its boxes; new trades stay stopped, also when price proves a new Micro idea; and no Micro save of the bot may turn his card into a problem.
// Made-up candles, temp folder, a stand-in for the model.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {globexOpenAtV1} from "../logic/engine22/gate/countGateV1.js";
import {forgetProcessMemory} from "../logic/engine22/cards/cardMemory.js";
import {COUNT_FILE} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {readOnce, trialCards} from "../logic/engine22/waveReaderV2/readOnce.js";
import {START_OVER_TYPES, WHY_WRONG} from "../logic/engine22/waveReaderV2/settings.js";
const M10 = 600000, ms = a => Date.parse(`${a.replace(" ", "T")}:00-07:00`);
const TURNS = [[7150, "2026-12-17 02:00"], [7276.75, "2026-12-17 14:00"], [7218.5, "2026-12-17 19:40"], [7434.5, "2026-12-21 07:30"], [7344.25, "2026-12-22 10:30"], [7398.75, "2026-12-22 16:10"], [7353.75, "2026-12-22 19:30"], [7464.5, "2026-12-23 16:20"], [7440, "2026-12-23 18:00"],
  [7499.75, "2026-12-24 10:20"], [7441, "2026-12-28 07:40"], [7488, "2026-12-29 00:20"], [7371.5, "2026-12-30 12:10"], [7380, "2026-12-30 15:40"], [7330, "2026-12-30 19:00"], [7352, "2026-12-30 21:00"], [7336, "2026-12-30 23:00"], [7365, "2026-12-31 01:00"], [7354, "2026-12-31 02:30"], [7380, "2026-12-31 05:00"], [7366, "2026-12-31 06:30"], [7374, "2026-12-31 07:30"], [7345, "2026-12-31 10:00"], [7349, "2026-12-31 11:00"]];
const BARS = TURNS.slice(1).flatMap(([to, toAt], i) => {
  const [from, fromAt] = TURNS[i], a = ms(fromAt), b = ms(toAt), lo = Math.min(from, to), hi = Math.max(from, to), out = [];
  for (let t = a + (i ? M10 : 0); t <= b; t += M10) if (globexOpenAtV1(t)) {
    const mid = Math.round((from + (to - from) * (t - a) / (b - a)) * 4) / 4, c = {time: t / 1000, high: Math.min(hi - 0.25, mid + 1), low: Math.max(lo + 0.25, mid - 1)};
    if (t === a || t === b) { const p = t === a ? from : to, top = p === hi; c.high = top ? p : p + 2; c.low = top ? p - 2 : p; }
    c.close = c.open = Math.round((c.high + c.low) * 2) / 4; out.push(c);
  }
  return out;
});
const FILE = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8")), LIVE = {...FILE, ideas: [], counts: FILE.counts.map(c => (/-20261230b$/.test(c.id) ? {...c, publishFromUtc: "2026-12-30T21:35:00Z"} : c)).filter(c => Date.parse(c.publishFromUtc) <= Date.parse("2026-12-30T21:35:00Z"))};
const P = (price, at) => ({price, at}), line = (price, side) => ({price, side});
const base = {take: null, ideas: [], bigger: [], whyWrong: null, startOver: [], minuteIdeas: [], disagree: "", doubt: "", changeMyMind: "", note: ""}, HIS = {answer: "KEEP", why: "it is Brian's"};

test("the bot's Micro breaks, price proves his new Micro idea, he tries to go on: Brian's C down stays, whole, and is never usable for a trade", async () => {
  forgetProcessMemory?.(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22mb-"));
  const look = (when, records = []) => { const nowMs = ms(when) + 61000; return {dir, live: LIVE, bars10m: BARS.filter(b => b.time * 1000 + M10 <= nowMs), barContract: "ESH7", nowMs, zonesText: "", triggers: ["TEN_MIN_CLOSE"], records}; };
  const cards = when => trialCards(look(when)).pack.cards, read = (when, a, records) => readOnce({...look(when, records), ask: async () => ({text: JSON.stringify(a), usd: 0})});
  const his = (c, settled) => { const s = c.submicro; assert.deepEqual([s.countId, s.status, s.wave, s.direction, s.levels.length, s.settled], ["submicro-20261230b", "RUNNING", "C", "DOWN", 6, settled]); };
  his(cards("2026-12-30 14:40"), true);
  const broke = cards("2026-12-30 21:00"); assert.equal(broke.micro.status, "BROKEN"); his(broke, false);
  const up = {pattern: "A-B-C", direction: "UP", points: [P(7330, "2026-12-30 19:00")], lastMove: {from: P(7499.75, "2026-12-24 10:20"), to: P(7330, "2026-12-30 19:00"), inside: [P(7441, "2026-12-28 07:40"), P(7488, "2026-12-29 00:20")], finished: "A-B-C"}};
  const one = await read("2026-12-30 23:00", {...base, micro: {answer: "NEW_IDEAS", why: "it broke"}, submicro: HIS, whyWrong: {degree: "micro", reason: Object.keys(WHY_WRONG)[0], words: "x"}, startOver: START_OVER_TYPES.map(type => ({type, fits: false, why: "x"})),
    ideas: [{name: "Micro A up", take: {micro: up}, prove: line(7352, "ABOVE"), kill: line(7330, "BELOW"), why: "x"}]});
  assert.equal(one.status, "ACCEPTED", JSON.stringify(one.refusals));
  const proven = cards("2026-12-31 01:00"); assert.ok(proven.micro.provenByPrice); assert.equal(proven.micro.settled, true); his(proven, false);
  assert.match(proven.submicro.notSettledBecause.join(" "), /needs Brian's look/);
  const two = await read("2026-12-31 07:30", {...base, submicro: HIS, micro: {answer: "END_POSSIBLE", why: "x", end: P(7380, "2026-12-31 05:00"), prove: line(7366, "BELOW")}}, [one]); assert.equal(two.status, "KEPT", JSON.stringify(two.refusals));
  const next = {...up, correction: "ZIGZAG", points: [...up.points, P(7380, "2026-12-31 05:00")], shown: [{from: P(7330, "2026-12-30 19:00"), to: P(7380, "2026-12-31 05:00"), inside: [P(7352, "2026-12-30 21:00"), P(7336, "2026-12-30 23:00"), P(7365, "2026-12-31 01:00"), P(7354, "2026-12-31 02:30")], finished: "1-5"}]};
  const three = await read("2026-12-31 10:00", {...base, submicro: HIS, micro: {answer: "WAVE_DONE", why: "x"}, take: {micro: next}}, [one, two]);
  assert.equal(three.status, "REFUSED"); assert.match(three.refusals.flat().join(" "), /would break the Submicro card/); his(cards("2026-12-31 11:00"), false);
});
