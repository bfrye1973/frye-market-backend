// Engine 22 chart nodes + Node Reader (owner 12/22/2026 08:18-08:24 AZ: "we need to create a node elliot wave reader to make sure nodes
// line up on chart" / "we need to only draw the current strategy cards, not past strategy cards"). Rule sheet:
// docs/engine22/CHART_NODES_RULE_SHEET.md. Live owner-anchors file (cards); synthetic 10m bars only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, SUBMICRO_A_DOWN_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyContractRollDisplayV1} from "../logic/engine22/roll/contractRollV1.js";
import {buildCurrentCardChartV1, CURRENT_CARD_CHART_SCHEMA} from "../logic/engine22/chart/buildCurrentCardChartV1.js";

const A = loadOwnerAnchors();
const dec = A.document.policyDecisions.find(d => d.id === SUBMICRO_A_DOWN_1222_DECISION_ID);
const T = Date.parse(dec.effectiveFromUtc);
const cards = t => applyContractRollDisplayV1({currentWavelength: {symbol: "ES", degrees: {},
  ownerNov29LowerDegree: buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A})},
  ownerAnchors: A, evaluationTimeMs: t, guard: {status: "OK", barContract: "ESH7", anchorContract: "ESZ6", barContractBasis: "TEST"}});
const az = s => Date.parse(s.replace(" ", "T") + ":00-07:00");
// Synthetic ESH7 10m bars: each owner point gets a bar whose wick is exactly the owner price; filler bars stay inside.
const POINTS = [["2026-12-18 06:40", "L", 7236], ["2026-12-18 07:50", "H", 7292.75], ["2026-12-18 08:00", "L", 7268],
  ["2026-12-18 09:10", "H", 7360], ["2026-12-18 09:20", "L", 7346.75], ["2026-12-21 07:30", "H", 7434.5], ["2026-12-22 06:10", "L", 7366.25]];
function bars(edit = {}) {
  const out = [];
  for (const pass of [0, 1]) for (const [when, side, p] of POINTS) {
    const t = az(when);
    for (let i = -6; i <= 6; i++) {
      if ((i === 0) !== (pass === 0)) continue;
      const s = t + i * 600000;
      if (out.some(b => b.time === s / 1000)) continue;
      const b = i === 0 ? (side === "H" ? {high: p, low: p - 6} : {high: p + 6, low: p}) : (side === "H" ? {high: p - 3, low: p - 8} : {high: p + 8, low: p + 3});
      out.push({time: s / 1000, open: (b.high + b.low) / 2, close: (b.high + b.low) / 2, ...b});
    }
  }
  for (const [when, patch] of Object.entries(edit)) {
    const s = az(when) / 1000, b = out.find(x => x.time === s);
    if (patch === null) out.splice(out.indexOf(b), 1); else Object.assign(b, patch);
  }
  return out;
}
const NOW = T + 3 * 3600000;
const chart = (opts = {}) => buildCurrentCardChartV1({currentWavelength: cards(opts.cardsAt ?? T + 60000), bars10m: opts.bars ?? bars(),
  evaluationTimeMs: opts.now ?? NOW, symbol: "ES"});

test("Submicro nodes = the current card's wave points at the owner's ESH7 prices and AZ times (top/bottom, A low so far)", () => {
  const c = chart(), s = c.degrees.submicro;
  assert.equal(c.schema, CURRENT_CARD_CHART_SCHEMA);
  assert.deepEqual([c.noExecution, c.noPermissionCreated, c.displayOnly, c.ownerRule], [true, true, true, "FLAG_ONLY"]);
  assert.deepEqual([s.state, s.card.stage], ["CURRENT_CARD", "SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222"]);
  assert.deepEqual(s.nodes.map(n => [n.label, n.price, n.ownerArizonaTime, n.kind]), [
    ["1 start", 7236, "2026-12-18 06:40 AZ", "BOTTOM"], ["1 end", 7292.75, "2026-12-18 07:50 AZ", "TOP"],
    ["2 end", 7268, "2026-12-18 08:00 AZ", "BOTTOM"], ["3 end", 7360, "2026-12-18 09:10 AZ", "TOP"],
    ["4 end", 7346.75, "2026-12-18 09:20 AZ", "BOTTOM"], ["5 end", 7434.5, "2026-12-21 07:30 AZ", "TOP"],
    ["A low so far", 7366.25, "2026-12-22 06:10 AZ", "BOTTOM"]]);
  assert.ok(s.nodes.every(n => n.priceContract === "ESH7" && n.sourcePrice === n.price - 63.75));
});

test("Node Reader: every node on its candle -> 'Submicro 7/7 on candle ✓'", () => {
  const s = chart().degrees.submicro;
  assert.ok(s.nodes.every(n => n.reader.status === "ON_CANDLE" && n.reader.gapPts === 0), JSON.stringify(s.nodes.map(n => n.reader)));
  assert.equal(s.nodeReader.line, "Submicro 7/7 on candle ✓");
  assert.deepEqual([s.nodeReader.onCandle, s.nodeReader.offCandle, s.nodeReader.noBar], [7, 0, 0]);
});

test("Node Reader OFF_CANDLE: gap in points + reason (time / contract / inside candle); the dot stays at the owner's price", () => {
  // W5 top: the real high 7434.50 is on the 07:40 bar, the 07:30 bar only reaches 7432.00 -> TIME
  let s = chart({bars: bars({"2026-12-21 07:30": {high: 7432}, "2026-12-21 07:40": {high: 7434.5}})}).degrees.submicro;
  let n = s.nodes.find(x => x.label === "5 end");
  assert.deepEqual([n.price, n.reader.status, n.reader.gapPts, n.reader.reason, n.reader.timeOffsetMin], [7434.5, "OFF_CANDLE", 2.5, "TIME", 10]);
  assert.match(s.nodeReader.line, /^Submicro 6\/7 on candle — 5 end 7434\.50 off by \+2\.50 \(time: that wick is on the 07:40 AZ bar \(\+10 min\)\)$/);
  // W3 top: bar in the other contract (ESZ6 = ESH7 - 63.75) -> CONTRACT
  s = chart({bars: bars({"2026-12-18 09:10": {high: 7296.25, low: 7290}})}).degrees.submicro;
  n = s.nodes.find(x => x.label === "3 end");
  assert.deepEqual([n.reader.status, n.reader.gapPts, n.reader.reason], ["OFF_CANDLE", 63.75, "CONTRACT"]);
  // W4 bottom: price inside the bar, not at its low -> INSIDE_CANDLE
  s = chart({bars: bars({"2026-12-18 09:20": {low: 7345.25}})}).degrees.submicro;
  n = s.nodes.find(x => x.label === "4 end");
  assert.deepEqual([n.price, n.reader.status, n.reader.gapPts, n.reader.reason], [7346.75, "OFF_CANDLE", 1.5, "INSIDE_CANDLE"]);
});

test("Node Reader NO_BAR: bar missing, older than the window, or still open -> not checked, never on/off", () => {
  let s = chart({bars: bars({"2026-12-18 06:40": null})}).degrees.submicro;
  assert.deepEqual([s.nodes[0].reader.status, s.nodes[0].reader.reason], ["NO_BAR", "BAR_MISSING"]);
  assert.equal(s.nodeReader.line, "Submicro 6/6 on candle ✓ · 1 not checked (no closed 10m bar)");
  s = chart({bars: bars().filter(b => b.time * 1000 >= az("2026-12-21 06:00"))}).degrees.submicro;
  assert.deepEqual(s.nodes.slice(0, 5).map(n => n.reader.reason), Array(5).fill("OLDER_THAN_LOADED_WINDOW"));
  // the 06:10 bar is still open at 06:15 AZ (no lookahead)
  const cw = cards(T + 60000);
  cw.ownerNov29LowerDegree.submicro.publishFromUtc = "2026-12-22T13:00:00Z"; // synthetic: card already current at 06:15 AZ
  s = buildCurrentCardChartV1({currentWavelength: cw, bars10m: bars(), evaluationTimeMs: az("2026-12-22 06:15")}).degrees.submicro;
  assert.equal(s.nodes.find(x => x.running).reader.status, "NO_BAR");
});

test("fib lines = exactly the current card's levels (ESH7 prices, count, labels, status) for Submicro and Micro", () => {
  const c = chart(), cw = cards(T + 60000).ownerNov29LowerDegree;
  for (const d of ["submicro", "micro"]) {
    assert.deepEqual(c.degrees[d].levels.map(l => [l.price, l.status]), cw[d].levels.map(l => [l.displayPrice, l.status === "TOUCHED" ? "TOUCHED" : "WATCH"]), d);
  }
  assert.deepEqual(c.degrees.submicro.levels.map(l => [l.label, l.price]), [["0.618", 7380.25], ["0.786", 7365.5], ["1.000", 7346.75], ["1.272", 7323], ["1.618", 7292.5]]);
  assert.deepEqual(c.degrees.micro.levels.map(l => l.price), [7313.5, 7238.75, 7178.5, 7118, 7031.75, 6922.25]);
  assert.equal(c.degrees.micro.levels[5].label, "1.000 — hard limit / must hold");
  assert.equal(c.degrees.micro.levels[5].isHardLimit, true);
});

test("Micro: the current A DOWN card's start node only; before the 12/22 decision Micro is blank and draws nothing", () => {
  const m = chart().degrees.micro;
  assert.deepEqual(m.nodes.map(n => [n.label, n.price, n.kind, n.ownerArizonaTime]), [["A start", 7434.5, "TOP", "2026-12-21 07:30 AZ"]]);
  assert.equal(m.nodeReader.line, "Micro 1/1 on candle ✓");
  const b = chart({cardsAt: T - 60000, now: T - 60000}).degrees.micro;
  assert.deepEqual([b.available, b.state, b.reason, b.nodes.length, b.levels.length], [false, "NO_CURRENT_CARD", "BLANK_CARD", 0, 0]);
});

test("a past card is not drawn after its replacement's publish time", () => {
  const before = chart({cardsAt: T - 60000, now: T - 60000}).degrees.submicro;
  const after = chart().degrees.submicro;
  assert.equal(before.card.stage, "SUBMICRO_W5_UP_END_CANDIDATE_1218");
  assert.equal(after.card.stage, "SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222");
  assert.ok(after.nodes.every(n => n.cardStage === after.card.stage));
  const oldLevels = new Set(before.levels.map(l => l.price)), newLevels = new Set(after.levels.map(l => l.price));
  assert.ok([...oldLevels].some(p => !newLevels.has(p)), "fixture: the old card had other levels");
  assert.ok(after.levels.every(l => cards(T + 60000).ownerNov29LowerDegree.submicro.levels.some(x => x.displayPrice === l.price)));
  // a card whose publish time is still in the future is not current
  const cw = cards(T + 60000);
  const early = buildCurrentCardChartV1({currentWavelength: cw, bars10m: [], evaluationTimeMs: T - 1000});
  assert.deepEqual([early.degrees.submicro.state, early.degrees.submicro.reason], ["NO_CURRENT_CARD", "NOT_PUBLISHED_YET"]);
});

test("superseded November research models and historicalAnchors are never drawn", () => {
  const cw = cards(T + 60000);
  cw.degrees = {
    submicro: {ownerSubmicroW3Nov9InternalResearch: {version: "engine22.ownerSubmicroW3Nov9InternalResearch.v1", degree: "submicro",
      selectionStatus: "RESEARCH_ONLY", anchors: {w1Low: 7390.25, w1LowLocalTime: "2026-11-09 01:00 AZ", aHigh: 7600, aHighLocalTime: "2026-11-09 13:00 AZ"},
      cDownExtensionLevels: [{ratio: 1, label: "1.000", price: 7473.25, status: "WATCH", provisional: true}]}},
    micro: {ownerMicroAbcDownNov16Research: {version: "engine22.ownerMicroAbcDownNov16Research.v1", degree: "micro", selectionStatus: "RESEARCH_ONLY",
      anchors: {aHigh: 7614.75, aHighLocalTime: "2026-11-15 16:40 AZ"}}}};
  const c = buildCurrentCardChartV1({currentWavelength: cw, bars10m: bars(), evaluationTimeMs: NOW});
  const prices = ["submicro", "micro"].flatMap(d => [...c.degrees[d].nodes, ...c.degrees[d].levels].map(x => x.price));
  for (const p of [7390.25, 7600, 7473.25, 7614.75]) assert.ok(!prices.includes(p), String(p));
  assert.ok(!/Nov9|Nov16|historicalAnchors/.test(JSON.stringify(c)));
  // no current cards at all -> nothing
  const none = buildCurrentCardChartV1({currentWavelength: {symbol: "ES", degrees: cw.degrees}, evaluationTimeMs: NOW});
  assert.deepEqual([none.available, none.reason], [false, "NO_CARDS"]);
});

test("other card degrees are built too (not yet switched on the chart): Minute (i) start + high so far; Subminute blank", () => {
  const c = chart();
  assert.deepEqual(c.degrees.minute.nodes.map(n => [n.label, n.price, n.kind]), [["(i) start", 6922.25, "BOTTOM"], ["(i) high so far", 7383.75, "TOP"]]);
  assert.ok(c.degrees.minute.levels.every(l => !/ \d{4}\.\d{2}$/.test(l.label) || !l.label.endsWith(l.price.toFixed(2))));
  assert.deepEqual([c.degrees.subminute.state, c.degrees.subminute.nodes.length], ["NO_CURRENT_CARD", 0]);
});
