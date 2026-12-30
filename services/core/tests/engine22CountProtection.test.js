// Engine 22: Brian's rule of 12/30 12:07: his count comes off only when his own line breaks or he says so; the bot never takes it off for him.
// Candles are made up: straight lines between the turns of 12/21 to 12/30. Temp folders, a stand-in for the model, no network, no live files.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {globexOpenAtV1} from "../logic/engine22/gate/countGateV1.js";
import {forgetProcessMemory} from "../logic/engine22/cards/cardMemory.js";
import {COUNT_FILE} from "../logic/engine22/cards/runWaveCardsShadow.js";
import {prepareRead, readOnce, trialCards} from "../logic/engine22/waveReaderV2/readOnce.js";
import {ordersText} from "../logic/engine22/waveReaderV2/rulebook.js";
import {ORDERS_LIMIT} from "../logic/engine22/waveReaderV2/settings.js";

const M10 = 600000, ms = at => Date.parse(`${at.replace(" ", "T")}:00-07:00`), at = when => ms(when) + 61000;
const TURNS = [[7218.5, "2026-12-17 19:40"], [7434.5, "2026-12-21 07:30"], [7344.25, "2026-12-22 10:30"], [7398.75, "2026-12-22 16:10"], [7353.75, "2026-12-22 19:30"], [7475, "2026-12-23 09:00"], [7455, "2026-12-23 12:00"], [7499.75, "2026-12-24 10:20"],
  [7463.25, "2026-12-27 18:20"], [7477.75, "2026-12-27 19:30"], [7441, "2026-12-28 07:40"], [7485.75, "2026-12-28 16:20"], [7467, "2026-12-28 18:00"], [7488, "2026-12-29 00:20"], [7467.25, "2026-12-29 05:00"], [7481.25, "2026-12-29 06:50"], [7438, "2026-12-29 11:40"]];
const TO_NOW = [[7459, "2026-12-29 13:30"], [7446.5, "2026-12-29 16:40"], [7465, "2026-12-29 19:20"], [7455, "2026-12-29 21:00"], [7472, "2026-12-30 05:50"], [7420, "2026-12-30 08:40"], [7371.5, "2026-12-30 12:10"]];
const PAST_LINE = [[7459, "2026-12-29 13:30"], [7446.5, "2026-12-29 16:40"], [7486, "2026-12-29 20:00"], [7476, "2026-12-29 22:00"]]; // past 7481.25, not past 7488
const PAST_B = [[7459, "2026-12-29 13:30"], [7446.5, "2026-12-29 16:40"], [7500, "2026-12-29 21:00"], [7492, "2026-12-29 23:00"]];
function candles(points) {
  const out = [];
  points.slice(1).forEach(([to, toAt], i) => {
    const [from, fromAt] = points[i], a = ms(fromAt), b = ms(toAt), lo = Math.min(from, to), hi = Math.max(from, to);
    for (let t = a + (i ? M10 : 0); t <= b; t += M10) if (globexOpenAtV1(t)) {
      const mid = Math.round((from + (to - from) * (t - a) / (b - a)) * 4) / 4, c = {time: t / 1000, high: Math.min(hi - 0.25, mid + 1), low: Math.max(lo + 0.25, mid - 1)};
      if (t === a || t === b) { const p = t === a ? from : to, top = p === hi; c.high = top ? p : p + 2; c.low = top ? p - 2 : p; }
      c.close = c.open = (c.high + c.low) / 2; out.push(c);
    }
  });
  return out;
}
const DAY29 = "2026-12-29T17:37:00Z", FILE = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8"));
const LIVE = {...FILE, counts: FILE.counts.filter(c => Date.parse(c.publishFromUtc) <= Date.parse(DAY29)), ideas: []}; // Brian's Submicro C down of 12/29, the bot's Micro wave 4
const newDir = () => { forgetProcessMemory?.(); return fs.mkdtempSync(path.join(os.tmpdir(), "e22p-")); };
const barsTo = (turns, now) => candles([...TURNS, ...turns]).filter(b => b.time * 1000 + M10 <= now);
const look = (now, turns, o = {}) => ({dir: newDir(), live: LIVE, bars10m: barsTo(turns, now), barContract: "ESH7", nowMs: now, zonesText: "", triggers: ["TEN_MIN_CLOSE"], ...o});
const base = {take: null, ideas: [], bigger: [], whyWrong: null, startOver: [], minuteIdeas: [], disagree: "", doubt: "", changeMyMind: "", note: ""};
const KEEP = {...base, micro: {answer: "KEEP", why: "nothing"}, submicro: {answer: "KEEP", why: "nothing"}};
const says = (...list) => { let i = 0; return async () => ({text: JSON.stringify(list[Math.min(i++, list.length - 1)]), usd: 0}); };
const P = (price, when) => ({price, at: when}), HIS = [7499.75, 7441, 7488];
const endOfC = (o = {}) => ({...KEEP, submicro: {answer: "END_POSSIBLE", why: "c may be done", end: P(7438, "2026-12-29 11:40"), prove: {price: 7481.25, side: "ABOVE"}, ...o}});
const hisCount = pack => { const c = pack.cards.submicro; return c.countId === "submicro-20261229" && c.status === "RUNNING" && c.wave === "C" && c.direction === "DOWN" && c.levels.length === 6; };
/** The bot's own side idea of 12/29: Micro 4 is done at 7438, wave 1 up to 7459, wave 2 done at 7446.50. */
const UP = {micro: {pattern: "1-5", direction: "UP", points: [P(7218.5, "2026-12-17 19:40"), P(7434.5, "2026-12-21 07:30"), P(7344.25, "2026-12-22 10:30"), P(7499.75, "2026-12-24 10:20"), P(7438, "2026-12-29 11:40")]},
  submicro: {pattern: "1-5", direction: "UP", abcLookedFor: true, points: [P(7438, "2026-12-29 11:40"), P(7459, "2026-12-29 13:30"), P(7446.5, "2026-12-29 16:40")], lastMove: {from: P(7499.75, "2026-12-24 10:20"), to: P(7438, "2026-12-29 11:40"), inside: [P(7441, "2026-12-28 07:40"), P(7488, "2026-12-29 00:20")], finished: "A-B-C"}}};
const inH7 = c => JSON.parse(JSON.stringify(c), (k, v) => (v && typeof v === "object" && "price" in v && "at" in v ? {...v, contract: "ESH7"} : v));
const PROVEN = now => ({name: "Micro 4 done, wave 3 up", prove: {price: 7459, side: "ABOVE", contract: "ESH7"}, kill: {price: 7438, side: "BELOW", contract: "ESH7"}, writtenMs: ms("2026-12-29 17:00"), change: {micro: inH7(UP.micro), submicro: {...inH7(UP.submicro), parent: {degree: "micro", wave: "5"}}}, asOf: now});

test("12/29 19:01: price proves a side idea of the bot; Brian's C down stays on the card", async () => {
  const now = at("2026-12-29 19:30"), first = look(at("2026-12-29 17:00"), TO_NOW), one = await readOnce({...first, ask: says(KEEP)}), records = [{...one, others: [PROVEN(now)]}];
  const s = await prepareRead(look(now, TO_NOW, {dir: first.dir, records}));
  assert.equal(s.allowed.others[0].state, "PROVEN", "the idea itself is proven, as on the real day");
  assert.ok(!s.allowed.submicro.answers.includes("IDEA_PROVED"), "Submicro"); assert.ok(!s.allowed.micro.answers.includes("IDEA_PROVED"), "Micro: the idea takes his Submicro along");
  assert.match(s.page, /Brian's count stays/i);
  const r = await readOnce({...look(now, TO_NOW, {dir: first.dir, records}), ask: says({...base, micro: {answer: "IDEA_PROVED", why: "proven"}, submicro: {answer: "IDEA_PROVED", why: "proven"}, take: UP}, KEEP)});
  assert.equal(r.submitted ?? null, null); assert.ok(hisCount(trialCards(look(now, TO_NOW, {dir: first.dir})).pack));
});
test("12/30 08:40: the bot's own Micro breaks; Brian's Submicro stays with its six boxes, and Micro still says broken", () => {
  const p = trialCards(look(at("2026-12-30 12:20"), TO_NOW)).pack;
  assert.equal(p.cards.micro.status, "BROKEN"); assert.ok(hisCount(p), p.cards.submicro.status);
  assert.deepEqual(p.cards.submicro.waves.map(w => w.to.price).concat(p.cards.submicro.start.price).sort(), [7441, 7488, 7488].sort());
  assert.match(p.cards.submicro.text, /Micro, the bigger wave, has a broken count/);
  assert.equal(p.cards.submicro.settled, false, "no trade may rest on it while Micro is broken"); assert.ok(p.cards.submicro.notSettledBecause.some(x => /Micro/.test(x)));
});
test("his count does come off: a 10-minute close above 7488", () => {
  assert.ok(hisCount(trialCards(look(at("2026-12-29 20:20"), PAST_LINE)).pack), "7486 is not past 7488");
  const p = trialCards(look(at("2026-12-29 21:10"), PAST_B)).pack; assert.equal(p.cards.submicro.status, "BROKEN"); assert.equal(p.cards.submicro.broken.price, 7488);
});
test("his count, an end mark of the bot, and price past that line: still his count; the bot cannot call the wave done", async () => {
  const dir = newDir(), t0 = at("2026-12-29 17:00"), one = await readOnce({...look(t0, PAST_LINE, {dir}), ask: says(endOfC())});
  assert.equal(one.status, "KEPT", JSON.stringify(one.refusals)); assert.equal(one.ends.submicro.prove.price, 7481.25);
  const now = at("2026-12-29 20:20"), s = await prepareRead(look(now, PAST_LINE, {dir, records: [one]}));
  assert.ok(s.allowed.submicro.mark.provenBy, "price closed past the bot's own line"); assert.deepEqual(s.allowed.submicro.answers, ["KEEP", "END_POSSIBLE"]);
  const r = await readOnce({...look(now, PAST_LINE, {dir, records: [one]}), ask: says({...KEEP, submicro: {answer: "WAVE_DONE", why: "done"}, take: "C1"}, KEEP)});
  assert.match(r.refusals.flat().join(" "), /WAVE_DONE is not possible now \(this count is Brian's/); assert.ok(hisCount(trialCards(look(now, PAST_LINE, {dir})).pack));
});
test("after his own line breaks the bot works as before: ideas, not a new count", async () => {
  const s = await prepareRead(look(at("2026-12-29 21:10"), PAST_B)); assert.deepEqual(s.allowed.submicro.answers, ["NEW_IDEAS", "DONT_KNOW"]);
});
test("a count of the bot's own still moves on when price proves his idea", async () => {
  const live = {...LIVE, counts: LIVE.counts.map(c => (c.id === "submicro-20261229" ? {...c, madeBy: "bot", reason: "test", replaces: "submicro-20261227"} : c))}, now = at("2026-12-29 19:30"), dir = newDir(), one = await readOnce({...look(at("2026-12-29 17:00"), TO_NOW, {dir, live}), ask: says(KEEP)});
  const s = await prepareRead(look(now, TO_NOW, {dir, live, records: [{...one, others: [PROVEN(now)]}]})); assert.ok(s.allowed.submicro.answers.includes("IDEA_PROVED"));
});
test("the live bot is told the rule, and his orders still fit", () => {
  const t = ordersText(); assert.match(t, /BRIAN'S OWN COUNT[^\n]*comes off only when/); assert.match(t, /You never take it off for him/); assert.ok(t.length < ORDERS_LIMIT);
});
test("the live bot is taught that Submicro and Micro must line up (Brian, 12/30 16:55)", () => {
  const t = ordersText(); assert.match(t, /If sub-micro C is going down, then micro C has to be going down at the same time/); assert.match(t, /Not lined up\? Say it first in "disagree"/); assert.ok(t.length < ORDERS_LIMIT, String(t.length));
});
