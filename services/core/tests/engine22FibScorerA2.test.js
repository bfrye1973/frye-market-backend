// Engine 22 A2 (issue #455): Fib level scorer, random baseline, confluence rule, append-only ledger.
// Synthetic bars only (no market data). Research only; NOT CALIBRATED.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {DEFAULT_SCORER_CONFIG, NOT_CALIBRATED, normalizeBars, scoreLevelV1, randomControlsV1, summarizeOutcomesV1,
  scoreConfluenceV1, summarizeConfluenceV1, parseNegotiatedZones, wilson, tick} from "../logic/engine22/scorer/scoreFibLevelsV1.js";
import {collectPublishedFibLevelsV1, activeMapsV1, parentLengthFor} from "../logic/engine22/scorer/publishedFibLevelsV1.js";
import {appendFinalRecords, readLedger} from "../logic/engine22/scorer/fibScoreLedgerV1.js";
import {runScorecard, printCard} from "../scripts/engine22FibScorecard.js";

const T0 = Date.parse("2026-12-03T15:00:00Z");
const M10 = 600_000;
// Synthetic 10m bars from [h, l, c] triples, starting at T0 - 2 bars.
const mk = rows => rows.map(([h, l, c], i) => ({time: new Date(T0 + (i - 2) * M10).toISOString(), h, l, c}));
const lvl = (over = {}) => ({id: "L1", degree: "submicro", parentLength: 50, publishFromMs: T0, validToMs: null, ratio: 0.5, price: 100, groupKey: "g", basis: null, ...over});
const cfg = DEFAULT_SCORER_CONFIG;

test("touch from above, reversal needs >= X within N SUBSEQUENT closed bars (touch bar never counts)", () => {
  // ref close 110 (above 100). Touch bar: low 99 and high 120 (ambiguous order, must not count as reversal).
  const bars = normalizeBars(mk([[112, 108, 110], [111, 107, 110], [120, 99, 104], [103, 101, 102], [104, 101, 103], [106, 102, 105.5]]));
  const s = scoreLevelV1({level: lvl(), bars, asOfMs: T0 + 10 * M10});
  assert.equal(s.side, "ABOVE");
  assert.equal(s.touched, true);
  assert.equal(s.touchBarStartUtc, new Date(T0).toISOString());
  assert.equal(s.minutesToTouch, 10);
  assert.equal(s.X, 5); // 10% of 50
  assert.equal(s.N, 3);
  assert.equal(s.reversal, true);
  assert.equal(s.reversalBar, 3); // 106 - 100 = 6 >= 5 on the 3rd bar after the touch bar
  assert.equal(s.horizons.m10.mfe, 3);
  assert.equal(s.horizons.m10.mae, 0); // low 101 never back through 100
  assert.equal(s.horizons.m30.mfe, 6);
  assert.equal(s.horizons.m60, null); // only 3 bars after the touch
  assert.equal(s.final, false);
  assert.equal(s.status, "TOUCHED_PENDING");
});

test("no reversal within N bars = false; Micro uses N = 6", () => {
  const flat = [[112, 108, 110], [111, 107, 110], [101, 99, 100], ...Array(6).fill([102, 99, 100])];
  const bars = normalizeBars(mk(flat));
  const sub = scoreLevelV1({level: lvl(), bars, asOfMs: T0 + 20 * M10});
  assert.equal(sub.reversal, false);
  assert.equal(sub.final, true);
  const mic = scoreLevelV1({level: lvl({degree: "micro"}), bars, asOfMs: T0 + 20 * M10});
  assert.equal(mic.N, 6);
  assert.equal(mic.reversal, false);
});

test("no lookahead: forming bar ignored; outcome at T is identical with or without later bars", () => {
  const rows = [[112, 108, 110], [111, 107, 110], [105, 99, 101], [103, 100, 102], [110, 101, 109], [111, 105, 110], [130, 60, 70], [80, 50, 55]];
  const all = normalizeBars(mk(rows));
  const asOf = T0 + 2 * M10 + 1; // bar starting T0+2*M10 is still forming
  const a = scoreLevelV1({level: lvl(), bars: all, asOfMs: asOf});
  const b = scoreLevelV1({level: lvl(), bars: all.filter(x => x.endMs <= asOf), asOfMs: asOf});
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.reversal, null); // only one subsequent closed bar so far
  assert.equal(a.horizons.m30, null);
});

test("publish window: bars that start before publish or after the level stops being published do not touch", () => {
  const bars = normalizeBars(mk([[112, 108, 110], [111, 95, 110], [115, 108, 112], [115, 108, 112], [111, 90, 100]]));
  // bar -1 (before publish) dips to 95: ignored. Level withdrawn at T0 + 2 bars; the dip at bar +2 is after it.
  const s = scoreLevelV1({level: lvl({validToMs: T0 + 2 * M10}), bars, asOfMs: T0 + 6 * M10});
  assert.equal(s.touched, false);
  assert.equal(s.status, "NO_TOUCH_FINAL");
  const open = scoreLevelV1({level: lvl({validToMs: null}), bars: bars.slice(0, 4), asOfMs: T0 + 6 * M10});
  assert.equal(open.status, "NO_TOUCH_OPEN");
  assert.equal(open.final, false);
});

test("contract roll window: levels published inside it are excluded; open windows stop at the roll", () => {
  const inRoll = Date.parse("2026-12-12T15:00:00Z");
  const s = scoreLevelV1({level: lvl({publishFromMs: inRoll}), bars: [], asOfMs: inRoll + M10});
  assert.equal(s.status, "EXCLUDED_ROLL_WINDOW");
  const pre = Date.parse("2026-12-10T23:30:00Z");
  const bars = normalizeBars([{time: pre - M10, h: 112, l: 108, c: 110}, {time: Date.parse("2026-12-11T00:10:00Z"), h: 101, l: 90, c: 95}]);
  const t = scoreLevelV1({level: lvl({publishFromMs: pre}), bars, asOfMs: Date.parse("2026-12-11T01:00:00Z")});
  assert.equal(t.touched, false); // the dip is inside the roll window
  assert.equal(t.status, "NO_TOUCH_FINAL");
});

test("random baseline is reproducible with a fixed seed and stays inside the map's ratio span", () => {
  const levels = [lvl({id: "a", ratio: 0.382, price: 110}), lvl({id: "b", ratio: 0.618, price: 90})];
  const bars = normalizeBars(mk([[120, 115, 118], [119, 114, 118], [118, 80, 85], [90, 82, 88], [95, 85, 94], [96, 88, 95], [97, 90, 96], [98, 92, 97], [99, 92, 98]]));
  const asOf = T0 + 9 * M10;
  const c1 = randomControlsV1({level: levels[0], allLevels: levels, bars, asOfMs: asOf});
  const c2 = randomControlsV1({level: levels[0], allLevels: levels, bars, asOfMs: asOf});
  assert.deepEqual(c1, c2);
  assert.equal(c1.k, 200);
  assert.equal(c1.rMin, 0.382);
  assert.equal(c1.rMax, 0.618);
  assert.match(c1.touched, /^[01-]{200}$/);
  const c3 = randomControlsV1({level: levels[0], allLevels: levels, bars, asOfMs: asOf, config: {...cfg, seed: 7}});
  assert.notDeepEqual(c1.net30, c3.net30);
  assert.equal(randomControlsV1({level: levels[0], allLevels: [levels[0]], bars, asOfMs: asOf}), null); // one ratio: no span
});

test("summary: rates, Wilson interval, Fib-vs-random p-value, NOT CALIBRATED below the minimum sample", () => {
  const ctl = (t, r) => ({k: 4, final: true, touched: t, reversed: r});
  const recs = [
    {final: true, touched: true, reversal: true, minutesToTouch: 10, horizons: {m10: {mfe: 4, mae: 1}, m30: {mfe: 8, mae: 2}, m60: {mfe: 9, mae: 3}}, control: ctl("1100", "10--")},
    {final: true, touched: true, reversal: false, minutesToTouch: 30, horizons: {m10: {mfe: 1, mae: 3}, m30: {mfe: 2, mae: 4}, m60: {mfe: 2, mae: 6}}, control: ctl("1010", "0-0-")},
    {final: true, touched: false, control: ctl("0001", "---1")},
    {final: false, touched: true, reversal: null}, // pending: ignored
  ];
  const s = summarizeOutcomesV1(recs);
  assert.equal(s.levels, 3);
  assert.equal(s.touched, 2);
  assert.equal(s.reversalRate, 0.5);
  assert.equal(s.mfe30Mean, 5);
  assert.equal(s.medianMinutesToTouch, 20);
  assert.equal(s.calibration, NOT_CALIBRATED);
  assert.deepEqual(s.reversalWilson95, wilson(1, 2));
  assert.equal(s.fibVsRandom.K, 4);
  assert.equal(s.fibVsRandom.fibTouchRate, 0.667);
  // random touch rates per replication: 2/3, 1/3, 1/3, 1/3 -> 1 replication >= 0.667 -> p = 2/5
  assert.equal(s.fibVsRandom.pTouch, 0.4);
});

test("confluence: owner-style case (Fib 7430.75, midline 7432.75): wave ends 2.50 under the Fib = HIT", () => {
  const zoneVersions = [{fromMs: T0 - 10 * M10, zones: parseNegotiatedZones("6968.25-7068.00 | NEG 7420.25-7445.25\n | NEG 7325.25-7378.50")}];
  assert.equal(zoneVersions[0].zones.length, 2);
  const L = {id: "F", degree: "submicro", mapPath: "levels", ratio: 0.618, price: 7430.75, parentLength: 335.25, publishFromMs: T0, publishFromUtc: new Date(T0).toISOString(), validToMs: null};
  const rows = [[7405, 7400, 7404], [7410, 7403, 7409], [7420, 7408, 7419], [7428.25, 7418, 7426], [7427, 7410, 7412], [7413, 7395, 7396], [7398, 7390, 7392]];
  const bars = normalizeBars(mk(rows));
  const [c] = scoreConfluenceV1({levels: [L], zoneVersions, bars, asOfMs: T0 + 10 * M10});
  assert.equal(c.gap, 2);
  assert.equal(c.side, "BELOW");
  assert.equal(c.triggered, true); // 7428.25 is within 3.00 of 7430.75
  assert.equal(c.waveExtreme, 7428.25);
  assert.equal(c.status, "RESOLVED");
  assert.equal(c.hitX, true);
  assert.equal(c.hitStrict, true);
  assert.equal(c.overshoot, -4.5); // measured from the cluster edge (midline 7432.75): 2.50 under the Fib, 4.50 under the midline
  const sum = summarizeConfluenceV1([c]);
  assert.equal(sum.resolved, 1);
  assert.equal(sum.calibration, NOT_CALIBRATED);
});

test("confluence: overshoot beyond X is a MISS; no reversal yet is PENDING; zone not in force = no case", () => {
  const zoneVersions = [{fromMs: T0 - 10 * M10, zones: [{key: "z", low: 90, high: 110, midline: 100}]}];
  const L = {id: "F", degree: "submicro", ratio: 0.5, price: 101, parentLength: 50, publishFromMs: T0, publishFromUtc: "", validToMs: null};
  const up = normalizeBars(mk([[90, 85, 88], [92, 87, 90], [99, 91, 98], [104, 97, 103], [109, 102, 108]]));
  const [miss] = scoreConfluenceV1({levels: [L], zoneVersions, bars: up, asOfMs: T0 + 5 * M10});
  assert.equal(miss.hitX, false);
  assert.equal(miss.how, "OVERSHOOT_BEYOND_X"); // 109 is 8 above the cluster top 101, X = 5
  const [pend] = scoreConfluenceV1({levels: [L], zoneVersions, bars: up.slice(0, 4), asOfMs: T0 + 5 * M10});
  assert.equal(pend.status, "PENDING");
  const none = scoreConfluenceV1({levels: [L], zoneVersions: [{fromMs: T0 + M10, zones: zoneVersions[0].zones}], bars: up, asOfMs: T0 + 5 * M10});
  assert.equal(none.length, 0);
});

test("published levels: point in time from the card builder; history and not-chosen scenarios excluded", () => {
  const fake = t => (t < T0 ? {submicro: null} : t < T0 + 3 * 60_000
    ? {submicro: {w1: {length: 100}, levels: [{key: "r1", ratio: 0.382, price: 61.75, levelType: "W2_DOWN_RETRACEMENT_SUPPORT"}], w3History: {levels: [{ratio: 1, price: 1}]}}}
    : {submicro: {w1: {length: 100}, w3: {length: 40}, levels: [{key: "r9", ratio: 0.236, price: 90.5, levelType: "W4_DOWN_RETRACEMENT_DEVELOPING"}],
      scenarios: {ownerChosenScenario: "W4_ABC_BUILDING", w4AbcBuilding: {scenario: "W4_ABC_BUILDING", waveA: {length: 20}, bUpLevels: [{key: "b", ratio: 0.5, price: 95, levelType: "W4_B_UP_RETRACEMENT_OF_A"}]},
        w4CompleteW5Up: {scenario: "W4_COMPLETE_W5_UP", w5Levels: [{key: "w", ratio: 0.5, price: 120, levelType: "W5_UP_PROJECTION_W3_LENGTH"}]}}}});
  const L = collectPublishedFibLevelsV1({fromMs: T0 - 60_000, toMs: T0 + 5 * 60_000, build: fake});
  assert.deepEqual(L.map(x => [x.price, x.publishFromUtc, x.validToUtc, x.parentLength]), [
    [61.75, new Date(T0).toISOString(), new Date(T0 + 180_000).toISOString(), 100],
    [90.5, new Date(T0 + 180_000).toISOString(), null, 40],
    [95, new Date(T0 + 180_000).toISOString(), null, 20],
  ]);
  assert.equal(parentLengthFor("W4_C_DOWN_FROM_OWNER_B_HIGH", {scenarios: {w4AbcBuilding: {waveA: {length: 47.75}}}}), 47.75);
  assert.deepEqual(activeMapsV1({w4BHigh: {price: 1}, scenarios: {w4AbcBuilding: {bUpLevels: [{}], cTargets: {levels: [{}]}}}}).map(m => m.path), ["scenarios.w4AbcBuilding.cTargets.levels"]);
});

test("published levels from the real card builder: Submicro C-down from 17:25Z with the owner prices", () => {
  const L = collectPublishedFibLevelsV1({fromMs: Date.parse("2026-12-02T11:50:00Z"), toMs: Date.parse("2026-12-02T17:30:00Z")});
  const c = L.filter(x => x.levelType === "W4_C_DOWN_FROM_OWNER_B_HIGH");
  assert.deepEqual(c.map(x => x.price).sort((a, b) => b - a), [7390.5, 7377.5, 7361, 7342.75]);
  assert.ok(c.every(x => x.publishFromUtc === "2026-12-02T17:25:00.000Z" && x.parentLength === 47.75));
  const bUp = L.filter(x => x.levelType === "W4_B_UP_RETRACEMENT_OF_A");
  assert.ok(bUp.length === 5 && bUp.every(x => x.validToUtc === "2026-12-02T17:25:00.000Z" && x.publishFromUtc === "2026-12-02T11:55:00.000Z"));
  // B-up carries the card's decider rule that breaks scenario 1 (10m close above the W3 high 7428.25).
  assert.deepEqual(bUp[0].breakRules, [{id: "CLOSE_ABOVE_W3_HIGH", type: "CLOSE_ABOVE", price: 7428.25}]);
  assert.ok(c[0].breakRules.some(r => r.id === "CLOSE_ABOVE_FLAT_B_MAX" && r.price === 7457.75));
  assert.ok(L.every(x => tick(x.price) === x.price));
});

test("ledger is append-only: final records once, earlier bytes untouched, pending never written", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a2-"));
  const p = path.join(dir, "l.jsonl");
  const r1 = appendFinalRecords(p, [{kind: "K", recordId: "a", configHash: "h", final: true}, {kind: "K", recordId: "b", configHash: "h", final: false}], {nowIso: "2026-12-03T00:00:00Z"});
  assert.equal(r1.appended, 1);
  const before = fs.readFileSync(p, "utf8");
  const r2 = appendFinalRecords(p, [{kind: "K", recordId: "a", configHash: "h", final: true}, {kind: "K", recordId: "c", configHash: "h", final: true}], {nowIso: "2026-12-04T00:00:00Z"});
  assert.equal(r2.appended, 1);
  assert.equal(r2.skipped, 1);
  const after = fs.readFileSync(p, "utf8");
  assert.ok(after.startsWith(before));
  assert.deepEqual(readLedger(p).map(r => r.recordId), ["a", "c"]);
});

test("scorecard end to end on synthetic bars and a synthetic card: accumulates in the ledger, prints NOT CALIBRATED", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a2s-"));
  const ledgerPath = path.join(dir, "l.jsonl");
  const build = t => (t >= T0 ? {submicro: {w1: {length: 50}, levels: [
    {key: "a", ratio: 0.382, price: 100.75, levelType: "W2_DOWN_RETRACEMENT_SUPPORT"},
    {key: "b", ratio: 0.618, price: 89, levelType: "W2_DOWN_RETRACEMENT_SUPPORT"}]}} : {});
  const rows = [[112, 108, 110], [111, 107, 110], [104, 100, 101], [103, 100.5, 102], [107, 101, 106.5], [108, 103, 107], [109, 104, 108], [110, 105, 109], [111, 106, 110]];
  const bars = normalizeBars(mk(rows));
  const asOf = T0 + 7 * M10;
  const a = runScorecard({bars, asOfMs: asOf, fromMs: T0 - M10, build, ledgerPath, config: {...cfg, randomK: 20}, nowIso: "x"});
  assert.equal(a.card.label, NOT_CALIBRATED);
  assert.equal(a.card.overall.touched, 1);
  assert.equal(a.card.overall.reversed, 1); // 106.5 bar high 107 - 100.75 = 6.25 >= 5
  assert.deepEqual(a.ledger.records.filter(r => r.kind === "FIB_LEVEL_OUTCOME").map(r => r.price), [100.75]); // 89 is still open (untouched), so not written
  const b = runScorecard({bars, asOfMs: asOf, fromMs: T0 - M10, build, ledgerPath, config: {...cfg, randomK: 20}, nowIso: "y"});
  assert.equal(b.ledger.appended, 0);
  assert.match(printCard(b.card), /NOT CALIBRATED; research only/);
});

test("research only: no production module imports the scorer (Engine 6 inputs cannot change)", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const hits = [];
  const walk = d => { for (const e of fs.readdirSync(d, {withFileTypes: true})) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!["node_modules", "tests", "scorer", "scripts", ".git"].includes(e.name)) walk(p); }
    else if (p.endsWith(".js") && fs.readFileSync(p, "utf8").includes("engine22/scorer/")) hits.push(p);
  } };
  walk(root);
  assert.deepEqual(hits, []);
});

test("decider break: a scenario map stops counting at the close that breaks it; comparison mode ignores the break", () => {
  // B-up style level 120 approached from below; bar 0 closes 131 above the W3-high rule 130 -> map broken at its close.
  const L = lvl({price: 120, breakRules: [{id: "CLOSE_ABOVE_W3_HIGH", type: "CLOSE_ABOVE", price: 130}]});
  const rows = [[112, 108, 110], [111, 107, 110], [131, 110, 131], [133, 125, 126], [127, 118, 119], [119, 110, 111], [115, 108, 112], [113, 108, 110]];
  const bars = normalizeBars(mk(rows));
  // Touch is on bar 0 (high 131 >= 120), the same bar that breaks: the touch stands (bar started before the break was known).
  const s = scoreLevelV1({level: L, bars, asOfMs: T0 + 8 * M10});
  assert.equal(s.touched, true);
  assert.equal(s.mapBroken.atUtc, new Date(T0 + M10).toISOString());
  // A level of the same map first reached after the break is not scored.
  const late = scoreLevelV1({level: {...L, price: 109}, bars, asOfMs: T0 + 8 * M10});
  assert.equal(late.touched, false);
  assert.equal(late.status, "NO_TOUCH_FINAL");
  const off = scoreLevelV1({level: {...L, price: 109}, bars, asOfMs: T0 + 8 * M10, config: {...cfg, respectDecider: false}});
  assert.equal(off.touched, true);
});

test("reference close exactly at the level: side comes from the last close that is not at the level", () => {
  const bars = normalizeBars(mk([[106, 101, 104], [104, 99, 100], [101, 96, 97], [99, 96, 98], [99, 96, 97], [99, 96, 97]]));
  const s = scoreLevelV1({level: lvl(), bars, asOfMs: T0 + 6 * M10});
  assert.equal(s.side, "ABOVE"); // 104 before the 100 close
  const none = scoreLevelV1({level: lvl(), bars: normalizeBars(mk([[101, 99, 100], [101, 99, 100], [101, 96, 97]])), asOfMs: T0 + 3 * M10});
  assert.equal(none.status, "NO_REFERENCE_BAR");
});

test("ledger ids do not depend on --from: levels shown at the first sample are left-censored", () => {
  const build = t => (t >= T0 ? {submicro: {w1: {length: 50}, levels: [{key: "a", ratio: 0.5, price: 100, levelType: "W2_DOWN_RETRACEMENT_SUPPORT"}]}} : {});
  const a = collectPublishedFibLevelsV1({fromMs: T0 - 5 * 60_000, toMs: T0 + 5 * 60_000, build});
  const b = collectPublishedFibLevelsV1({fromMs: T0 - 2 * 60_000 - 1234, toMs: T0 + 5 * 60_000, build});
  assert.deepEqual(a.map(x => x.id), b.map(x => x.id));
  assert.equal(collectPublishedFibLevelsV1({fromMs: T0 + 60_000, toMs: T0 + 5 * 60_000, build}).length, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a2f-"));
  const ledgerPath = path.join(dir, "l.jsonl");
  const bars = normalizeBars(mk([[112, 108, 110], [111, 107, 110], [104, 99, 101], [106, 100.5, 105.5], [107, 101, 106.5], [108, 103, 107], [109, 104, 108], [110, 105, 109], [111, 106, 110]]));
  const run = fromMs => runScorecard({bars, asOfMs: T0 + 7 * M10, fromMs, build, ledgerPath, config: {...cfg, randomK: 10}, nowIso: "x"});
  assert.ok(run(T0 - 3 * M10).ledger.appended > 0);
  assert.equal(run(T0 - 7 * 60_000).ledger.appended, 0);
});

test("controls are separate records: an open control is not written and is re-evaluated on a later run", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22-a2c-"));
  const ledgerPath = path.join(dir, "l.jsonl");
  // Map published at T0, withdrawn at T0 + 4 bars. Fib 100.75 touched and final early; random levels down to 89 may still be open.
  const build = t => (t >= T0 && t < T0 + 4 * M10 ? {submicro: {w1: {length: 50}, levels: [
    {key: "a", ratio: 0.382, price: 100.75, levelType: "W2_DOWN_RETRACEMENT_SUPPORT"},
    {key: "b", ratio: 0.618, price: 89, levelType: "W2_DOWN_RETRACEMENT_SUPPORT"}]}} : {});
  const bars = normalizeBars(mk([[112, 108, 110], [111, 107, 110], [104, 100, 101], [106, 101, 105.5], [107, 101, 106.5], [108, 103, 107], [109, 104, 108], [110, 105, 109], [111, 106, 110], [111, 106, 110]]));
  const cfgK = {...cfg, randomK: 30};
  const early = runScorecard({bars, asOfMs: T0 + 3 * M10, fromMs: T0 - M10, build: t => (t <= T0 + 3 * M10 ? build(t) : {}), ledgerPath, config: cfgK, nowIso: "a"});
  assert.equal(early.ledger.records.filter(r => r.kind === "FIB_LEVEL_CONTROL").length, 0);
  const later = runScorecard({bars, asOfMs: T0 + 8 * M10, fromMs: T0 - M10, build, ledgerPath, config: cfgK, nowIso: "b"});
  const ctl = later.ledger.records.filter(r => r.kind === "FIB_LEVEL_CONTROL");
  assert.ok(ctl.length >= 1 && ctl.every(r => r.control.final));
  assert.ok(later.card.overall.fibVsRandom);
});
