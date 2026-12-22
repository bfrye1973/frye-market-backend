// Engine 22 rule E7 (owner 12/16 10:21 AZ): the Engine 22 cards are an interface. Every card built from an owner decision on or after
// 2026-12-16 (and "now") must stay readable by the engines that read it: Engine 3 v7 (readSubmicroCard, R6 on and off) and Engine 29
// (readSubmicroLevels), on the same roll-translated cards the server serves, and every lower-degree card must use a wave name the
// readers know (W1-W5 / A-C) with direction UP / DOWN. A card shape a reader cannot read fails this test, so the PR cannot merge.
// Live anchors file; no market data. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {readSubmicroCard} from "../logic/engine3/v7/sourceEngine22.js";
import {readSubmicroLevels} from "../logic/engine29/v2/readSubmicroLevels.js";

const A = loadOwnerAnchors();
const FROM = "2026-12-16T00:00:00Z";
const times = [...new Set([...(A.document.policyDecisions ?? []).map(d => d.effectiveFromUtc).filter(x => typeof x === "string" && x >= FROM),
  new Date(Date.now()).toISOString()])].sort().map(iso => Date.parse(iso) + 60000);
const WAVES = new Set(["W1", "W2", "W3", "W4", "W5", "A", "B", "C"]);
const cardsAt = t => {
  const pack = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
  return applyContractRollDisplayV1({currentWavelength: {ownerNov29LowerDegree: pack}, ownerAnchors: A, evaluationTimeMs: t,
    guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
};

test("E7: every card from 12/16 on is readable by Engine 3 v7 (R6 on/off) and Engine 29", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.ok(times.length >= 1);
  for (const t of times) {
    const cw = cardsAt(t), at = new Date(t).toISOString();
    for (const r6 of [false, true]) {
      const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: t, r6});
      assert.equal(r.read, true, `Engine 3 v7 (r6=${r6}) at ${at}: ${r.reasonIfNot}`);
    }
    const e29 = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: t, barsContract: "ESH7"});
    assert.equal(e29?.available, true, `Engine 29 at ${at}: ${JSON.stringify(e29).slice(0, 200)}`);
  }
});

test("E7: every lower-degree card from 12/16 on uses a wave name the readers know and UP / DOWN", () => {
  for (const t of times) {
    const pack = cardsAt(t).ownerNov29LowerDegree, at = new Date(t).toISOString();
    for (const d of ["minor", "minute", "subminute", "micro", "submicro"]) {
      const c = pack?.[d];
      if (!c || typeof c !== "object" || !c.activeWave) continue; // no live count on this degree
      assert.ok(WAVES.has(String(c.activeWave).toUpperCase()), `${d} at ${at}: activeWave ${c.activeWave}`);
      assert.ok(["UP", "DOWN"].includes(c.direction), `${d} at ${at}: direction ${c.direction}`);
    }
  }
});

test("E7: every live card from the 12/16 owner decisions carries its publish time (readers need the card age)", () => {
  const t = Date.parse("2026-12-16T18:00:00Z"), pack = cardsAt(t).ownerNov29LowerDegree;
  for (const d of ["minor", "minute", "micro", "submicro"]) {
    assert.equal(typeof pack[d].publishedAtUtc, "string", d);
    assert.ok(Date.parse(pack[d].publishedAtUtc) <= t, d);
  }
  const r = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cardsAt(t)}, now: t, barsContract: "ESH7"});
  assert.equal(r.publishedAt, "2026-12-16T15:25:00.000Z");
});

// E7 rules 6-7 (owner 12/16 12:41 AZ: "the recorder only updates cards"): the card checklist, for every card set by an owner decision on
// or after 12/16 - at most six levels (and six on its NEXT row), Micro / Submicro / Subminute ratios never above 1.618, a publish time.
test("E7: card checklist — six levels max, Micro/Submicro/Subminute capped at 1.618, publish time", () => {
  for (const t of times) {
    const pack = cardsAt(t).ownerNov29LowerDegree, at = new Date(t).toISOString();
    for (const d of ["minor", "minute", "subminute", "micro", "submicro"]) {
      const c = pack?.[d];
      if (!c || typeof c !== "object" || !(String(c.ownerDecision?.fromUtc ?? "") >= FROM)) continue;
      const lv = Array.isArray(c.levels) ? c.levels : [], next = Array.isArray(c.next?.rows?.[0]?.levels) ? c.next.rows[0].levels : [];
      assert.ok(lv.length <= 6, `${d} at ${at}: ${lv.length} levels (six max)`);
      assert.ok(next.length <= 6, `${d} at ${at}: ${next.length} NEXT levels (six max)`);
      if (["micro", "submicro", "subminute"].includes(d))
        for (const l of [...lv, ...next]) assert.ok(!(Number(l?.ratio) > 1.618), `${d} at ${at}: ratio ${l?.ratio} above 1.618`);
      assert.equal(typeof (c.publishedAtUtc ?? c.publishFromUtc), "string", `${d} at ${at}: no publish time`);
    }
  }
});

// E8 (owner 12/22 12:21-12:22 AZ; docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md): with ENGINE22_BOT_DRIVES_CARDS=submicro the Submicro card
// is the bot's count. The same checklist holds for it: readable by Engine 3 v7 (R6 on/off) and Engine 29 on the roll-translated card, wave
// names W1-W5 / A-C, UP / DOWN, six levels max, ratios <= 1.618, a publish time; and a broken bot count cancels Engine 3's expectation.
import {buildBotDrivenCardV1} from "../logic/engine22/lanes/botDrivesCardsV1.js";
import {closedBarsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
const BOT_EVAL = Date.parse("2026-12-22T19:40:00Z");
// Synthetic closed 10m bars (levels' contract) from the live owner Submicro start (12/21 07:30 AZ) to the evaluation time.
function botBars(legs) {
  const t0 = Date.parse("2026-12-21T14:30:00Z"), out = [];
  let t = t0;
  const tk = v => Math.round(v / 0.25) * 0.25;
  for (const [a, b, n] of legs) for (let j = 0; j < n && t + 600000 <= BOT_EVAL; j++) {
    const p0 = tk(a + (b - a) * j / n), p1 = tk(a + (b - a) * (j + 1) / n);
    out.push({time: t / 1000, open: p0, high: Math.max(p0, p1), low: Math.min(p0, p1), close: p1}); t += 600000;
  }
  return out;
}
const botCw = (legs, now = BOT_EVAL) => {
  const cw = cardsAt(now);
  const r = buildBotDrivenCardV1({ownerCard: cw.ownerNov29LowerDegree.submicro, degree: "submicro", bars: closedBarsV1(botBars(legs), now), nowMs: now, k: 63.75});
  assert.equal(r.summary.drivenByBot, true, r.summary.reason);
  return {cw: {...cw, ownerNov29LowerDegree: {...cw.ownerNov29LowerDegree, submicro: r.card}}, card: r.card};
};
const LONG_DAY = [[7370.75, 7280.5, 10], [7280.5, 7323, 6], [7323, 7265, 8], [7265, 7300, 30], [7300, 7280, 40], [7280, 7310, 90]];

test("E8: a bot-driven Submicro card is readable by Engine 3 v7 (R6 on/off) and Engine 29, and passes the card checklist", () => {
  for (const legs of [LONG_DAY, LONG_DAY.slice(0, 3), [[7370.75, 7330, 200]]]) {
    const {cw, card} = botCw(legs);
    for (const r6 of [false, true]) {
      const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: BOT_EVAL, r6});
      assert.equal(r.read, true, `Engine 3 v7 (r6=${r6}): ${r.reasonIfNot}`);
      assert.equal(r.wave, card.activeWave);
    }
    const e29 = readSubmicroLevels({engine22WaveStrategy: {currentWavelength: cw}, now: BOT_EVAL, barsContract: "ESH7"});
    assert.equal(e29?.available, true, JSON.stringify(e29).slice(0, 200));
    assert.ok(WAVES.has(card.activeWave) && ["UP", "DOWN"].includes(card.direction));
    assert.ok(card.levels.length <= 6 && card.next.rows[0].levels.length <= 6);
    for (const l of card.levels) assert.ok(!(Number(l.ratio) > 1.618), `ratio ${l.ratio}`);
    assert.ok(Date.parse(card.publishedAtUtc) <= BOT_EVAL);
  }
});

test("E8: in the bot's break window Engine 3 v7 reads the card and its expectation is CANCELLED (count void)", () => {
  // 175 bars: A down, B up to 7360, slow drift to 7362, then the last closed bar closes above the A start 7370.75 (after the owner publish).
  const {cw, card} = botCw([[7370.75, 7280.5, 10], [7280.5, 7360, 6], [7360, 7362, 158], [7362, 7375, 1]]);
  assert.equal(card.botDriven.status, "COUNT_BROKEN_RECOUNT_NEXT_BAR");
  for (const r6 of [false, true]) {
    const r = readSubmicroCard({engine22WaveStrategy: {currentWavelength: cw}, now: BOT_EVAL, r6});
    assert.equal(r.read, true, r.reasonIfNot);
    assert.equal(r.expectation.state, "CANCELLED");
    assert.equal(r.expectation.reason, "ENGINE22_SUBMICRO_COUNT_VOID");
  }
});
