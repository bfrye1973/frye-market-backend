// Engine 3 v8 AI caller — Engine 22's second lane (owner Dec 22 12:10). Synthetic cards only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readSecondLane, secondLaneLines } from "../logic/engine3/v8/ai/secondLane.js";
import { runEngine3V8Cycle } from "../logic/engine3/v8/runEngine3V8.js";
import { buildUserText } from "../logic/engine3/v8/ai/prompt.js";
import { nextUserText } from "../logic/engine3/v8/ai/next/prompt.js";

const NOW = Date.UTC(2026, 11, 22, 15, 0), PUB = "2026-12-22T14:00:00Z", P = (x) => ({ price: x - 50, displayPrice: x });
const lane = (degree, bot = {}, over = {}) => ({ schema: "engine22.twoLaneCards.v1", degree, displayContract: "ESH7", displayPlus: 50, agreesWithOwner: "no",
  freshness: { lastBarCloseUtc: new Date(NOW - 5 * 60000).toISOString(), stale: false },
  bot: { available: true, status: "NEAR_END", leading: { wave: "B", direction: "UP", start: P(960), extreme: P(990) },
    expectedNext: { wave: "C", direction: "DOWN", zone: { low: 870, high: 880, lowDisplay: 920, highDisplay: 930 } }, wrongIf: { ...P(960), rule: "10m close below 910.00 = B UP count wrong" }, ...bot }, ...over });
const card = (degree, lanes) => ({ degree, activeWave: "A", direction: "DOWN", publishFromUtc: PUB, readerInvalidation: { price: 1000, type: "CLOSE_ABOVE", label: "x" }, levels: [{ key: "a", ratio: 1, price: 900, status: "WATCH" }], ...(lanes ? { lanes } : {}) });
const strat = (sub, mic) => ({ currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: card("submicro", sub), micro: card("micro", mic) } } });
const read = (sub, mic, now = NOW) => readSecondLane({ engine22WaveStrategy: strat(sub, mic), now });
const rec = (secondLane, over = {}) => ({ asOf: "t", zone: { low: 960, high: 1000, midline: 980 }, allowedCalls: ["WAIT"], cage: { locks: [], aiExceptionCalls: [] },
  facts: { price: 985, engine22: { countKilled: false, submicro: { wave: "A", direction: "DOWN", levels: [] }, micro: { read: false }, secondLane, ...over } } });
const say = (sub, mic, over) => secondLaneLines(rec(read(sub, mic), over)).join("\n");

test("what could happen, in the chart's prices; Brian's card stays the main count", () => {
  const t = say(lane("submicro"));
  assert.match(t, /Submicro B UP from 960\.00, high so far 990\.00, near its end\. DIFFERENT from Brian's card \(A DOWN\): Brian's card is the main count\./);
  assert.match(t, /while price stays under 990\.00, B may be done and C DOWN could start \(toward 920\.00–930\.00\)\. A new high means B is still going/);
  assert.match(t, /A 10m close below 960\.00 means B UP is over, or was counted wrong/);
  assert.doesNotMatch(t, /910|870|undefined|NaN|\bGO\b/);
});
test("a down wave is the mirror; may have ended; running shows no 'could happen'", () => {
  const d = { leading: { wave: "A", direction: "DOWN", start: P(1000), extreme: P(950) }, expectedNext: { wave: "B", direction: "UP", zone: null } };
  const t = say(lane("submicro", { ...d, status: "CANDIDATE_END", wrongIf: { ...P(940), rule: "10m close below 890.00 = A not done" } }, { agreesWithOwner: "yes" }));
  assert.match(t, /low so far 950\.00, may have ended\. Agrees with Brian's card/);
  assert.match(t, /stays above 950\.00, A may be done and B UP could start\. A new low/);
  assert.match(t, /A 10m close below 940\.00 proves A is NOT done/);
  const r = say(lane("submicro", { ...d, status: "RUNNING" }));
  assert.match(r, /still running/); assert.match(r, /After A: B UP/); assert.doesNotMatch(r, /Could happen: while/);
});
test("Micro: the same leg adds nothing; another count is one short line; never replaces Brian's Micro card", () => {
  assert.match(say(lane("submicro"), lane("micro")), /Micro second lane: counts the same leg, so it adds nothing\. Brian's Micro card stays the bigger picture/);
  assert.match(say(lane("submicro"), lane("micro", { status: "RUNNING", leading: { wave: "A", direction: "DOWN", start: P(1000), extreme: P(950) } }, { agreesWithOwner: "yes" })), /Micro second lane: A DOWN, still running\.$/);
});
test("old, missing, broken or untranslated = no read, and only Brian's cards are used", () => {
  const no = (sub, now) => read(sub, undefined, now).submicro;
  assert.equal(no(undefined).reason, "NO_SECOND_LANE");
  assert.equal(no(lane("submicro"), NOW + 16 * 60000).reason, "SECOND_LANE_NOT_FRESH", "over 20 minutes");
  assert.equal(no(lane("submicro"), NOW + 15 * 60000).read, true);
  assert.equal(no(lane("submicro"), NOW - 6 * 60000).reason, "SECOND_LANE_NOT_FRESH", "from the future");
  assert.equal(no(lane("submicro", {}, { freshness: { lastBarCloseUtc: new Date(NOW).toISOString(), stale: true } })).read, false);
  for (const status of ["WRONG_IF_FIRED", "COUNT_INVALID", "NO_BARS"]) assert.equal(no(lane("submicro", { status })).reason, `SECOND_LANE_${status}`);
  assert.equal(no(lane("submicro", { available: false, status: undefined })).read, false);
  assert.equal(no(lane("submicro", { leading: { wave: "B", direction: "UP", start: { price: 910 }, extreme: P(990) } })).reason, "SECOND_LANE_PRICE_NOT_TRANSLATED");
  assert.equal(no(lane("micro")).read, false, "another degree's lane");
  assert.match(say(undefined), /no read\. Use Brian's cards alone/);
  assert.match(say(lane("submicro"), undefined, { countKilled: true }), /not used, there is no live main count/);
  assert.match(secondLaneLines({}).join(), /not used/);
});
test("both teachings: after Brian's cards, before the zone; the lesson reaches the bot whole", () => {
  const r = rec(read(lane("submicro"), lane("micro")));
  for (const t of [buildUserText({ record: r }), nextUserText({ record: r })]) {
    const at = (x) => t.indexOf(x);
    assert.ok(at("SUBMICRO (the smaller legs") < at("SECOND LANE (") && at("SECOND LANE (") < at("THE ZONE"), t.slice(0, 900));
    assert.doesNotMatch(t, /undefined|NaN/);
  }
  const L = fs.readFileSync(new URL("../../../docs/engine3/v8ai/LESSONS.md", import.meta.url), "utf8");
  assert.match(L, /can never start a trade or stop one/); assert.ok(L.length < 6000);
});
test("the second lane can never change Engine 3's call: same record but for that fact", () => {
  const T0 = NOW - 60 * 3600e3, bars5m = Array.from({ length: 720 }, (_, i) => { const c = i < 500 ? 900 + 5 * Math.sin(i / 9) : 980 + 12 * Math.sin(i / 23) + 5 * Math.sin(i / 5); return { time: (T0 + i * 300000) / 1000, open: c - 0.5, high: c + 2, low: c - 2, close: c, volume: 1 }; });
  const base = { engine26LocationCandidate: { active: true, candidateId: "c1", zoneId: "z", entryZone: { low: 960, high: 1000, zoneId: "z" } }, engine26ReactionHandoff: { candidateActive: true, authorizeEngine3Evaluation: true, terminalLifecycle: false, candidateId: "c1", zoneId: "z" },
    engine26Location: { zones: [{ id: "z", lo: 960, hi: 1000, visitId: "v", visitStartedAt: new Date(NOW - 3600e3).toISOString(), approachSide: "BELOW" }] }, zoneInventory: { negotiatedZones: [{ lo: 960, hi: 1000, zoneId: "z" }] } };
  const run = (s, m) => { const { record } = runEngine3V8Cycle({ ...base, bars5m, evaluationTimeMs: NOW, engine22WaveStrategy: strat(s, m) }); const { secondLane, ...e22 } = record.facts.engine22; return { secondLane, healthy: record.healthy, rest: JSON.stringify({ ...record, facts: { ...record.facts, engine22: e22 } }) }; };
  const none = run();
  assert.equal(none.healthy, true); assert.equal(none.secondLane.submicro.read, false);
  for (const l of [lane("submicro"), lane("submicro", { status: "CANDIDATE_END" }), lane("submicro", { status: "WRONG_IF_FIRED" }), { schema: "engine22.twoLaneCards.v1", degree: "submicro", bot: 7 }]) assert.equal(run(l, lane("micro")).rest, none.rest);
  assert.equal(run(lane("submicro")).secondLane.submicro.wave, "B");
  assert.doesNotMatch(fs.readFileSync(new URL("../logic/engine3/v8/decide.js", import.meta.url), "utf8"), /secondLane|lanes\b/);
});
