// Engine 22 two-lane strategy cards (owner 12/22/2026 ~10:00 AZ "update these strategy cards every 10 minutes with 2 different lanes";
// 09:54 AZ "Let's just do submicro and micro right now"). Rule sheet docs/engine22/TWO_LANE_CARDS_RULE_SHEET.md (WAVE_RULES P17).
// Synthetic 10m bars only (no market data in git). Owner cards: synthetic objects + the live owner-anchors file for the no-change tests.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {buildTwoLaneCardsV1, buildDegreeLanesV1, closedBarsV1, labelSwingsV1, withLanesOnCardsV1, botLaneAlertEventsV1, twoLaneReaderViewV1,
  TWO_LANE_DEGREES, BOT_LANE_LABEL, BOT_LANE_ALERT_KIND, TWO_LANE_SCHEMA} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests} from "../logic/engine22/transition/transitionAlertsV1.js";
import {evaluateCountGateV1} from "../logic/engine22/gate/countGateV1.js";
import {extractWaveReadState, buildWaveReadInputsResponse} from "../logic/engine22/readInputs/buildWaveReadInputsV1.js";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60000, BAR = 10 * MIN;
// Tue 2026-12-22 07:30 AZ = 14:30Z (Globex open).
const T0 = Date.parse("2026-12-22T14:30:00Z");
const K = 63.75; // chart (ESH7) = level (ESZ6) + 63.75
const BT = {subtract: K, to: "ESZ6", from: "ESH7"};

// Owner card: Submicro A DOWN from 7370.75 (ESZ6) at 07:30 AZ after W5 7283.00 -> 7370.75; six boxes on the W5 retrace.
function card(degree = "submicro", extra = {}) {
  return {degree, status: "OK", activeWave: "A", direction: "DOWN", stage: "SYNTH_A_DOWN", ownerCountStatus: "CURRENT",
    publishFromUtc: "2026-12-22T14:00:00Z", headline: "SYNTH A DOWN",
    waves: [{wave: 1, mark: "1", from: {price: 7172.25, dateAz: "2026-12-21", timeAz: "06:40"}, to: {price: 7229, dateAz: "2026-12-21", timeAz: "07:50"}, status: "COMPLETE"},
      {wave: 4, mark: "4", from: {price: 7296.25}, to: {price: 7283, dateAz: "2026-12-21", timeAz: "09:20"}, status: "COMPLETE"},
      {wave: 5, mark: "5", from: {price: 7283}, to: {price: 7370.75, dateAz: "2026-12-22", timeAz: "07:30"}, status: "COMPLETE"},
      {wave: "A", mark: "A", from: {price: 7370.75, dateAz: "2026-12-22", timeAz: "07:30"}, to: null, status: "DEVELOPING"},
      {wave: "B", mark: "B", from: null, to: null, status: "NEXT"}, {wave: "C", mark: "C", from: null, to: null, status: "AFTER_B"}],
    killRule: {rule: "10m close below 6858.50", price: 6858.5}, mustHold: {price: 7370.75, rule: "10m close above 7370.75", status: "WATCHING"},
    levels: [0.236, 0.382, 0.5, 0.618, 0.786, 1].map(r => ({key: "r" + r, ratio: r, price: Math.round((7370.75 - 87.75 * r) * 4) / 4, status: "WATCH",
      ...(r === 1 ? {isHardLimit: true, displayOnly: true, displayLabel: "1.000 — hard limit / must hold"} : {})})),
    ...extra};
}
// Bars in the owner levels' contract: [high, low, close] per 10m bar from T0 (the owner bar).
const mk = (rows, t0 = T0) => rows.map(([h, l, c], i) => ({time: (t0 + i * BAR) / 1000, open: c, high: h, low: l, close: c}));
const asBars = b => (Array.isArray(b[0]) ? mk(b) : b);
const after = (rows, extraMin = 1) => asBars(rows).at(-1).time * 1000 + BAR + extraMin * MIN;
const lanes = (rows, opts = {}) => buildDegreeLanesV1({card: opts.card ?? card(opts.degree), degree: opts.degree ?? "submicro",
  bars: closedBarsV1(asBars(rows), opts.now ?? after(rows)), nowMs: opts.now ?? after(rows), k: K, contracts: {levels: "ESZ6", bars: "ESH7"}, aiWaveRead: opts.ai ?? null});

// A down 7370.75 -> 7291.75 (79.00), small bounces inside.
const A_DOWN = [[7370.75, 7362, 7363], [7364, 7350, 7352], [7356, 7340, 7343], [7348, 7330, 7334], [7336, 7318, 7320], [7326, 7305, 7307], [7310, 7292, 7295], [7300, 7291.75, 7298]];

test("BOT lane: owner A DOWN running -> A RUNNING, expected next B UP (0.382-0.618 of A), wrong-if = 10m close above the A start", () => {
  const L = lanes(A_DOWN);
  assert.equal(L.schema, TWO_LANE_SCHEMA);
  assert.equal(L.label, BOT_LANE_LABEL);
  assert.equal(L.bot.status, "RUNNING");
  assert.equal(L.bot.leading.wave, "A");
  assert.equal(L.bot.leading.direction, "DOWN");
  assert.equal(L.bot.leading.extreme.price, 7291.75);
  assert.equal(L.bot.leading.extreme.displayPrice, 7355.5);
  assert.equal(L.bot.expectedNext.text, "B UP");
  // Coordinator example (12/22 09:45 AZ, ESH7): (B) ~7395, range 7385.75-7404.25.
  assert.deepEqual([L.bot.expectedNext.zone.lowDisplay, L.bot.expectedNext.zone.midDisplay, L.bot.expectedNext.zone.highDisplay], [7385.75, 7395, 7404.25]);
  assert.equal(L.bot.wrongIf.price, 7370.75);
  assert.equal(L.bot.wrongIf.displayRule, "10m close above 7434.50 = A DOWN count wrong");
  assert.equal(L.bot.boxesRuler, "OWNER_CARD_BOXES");
  assert.equal(L.bot.boxes.length, 6);
  assert.equal(L.agreesWithOwner, "yes");
  assert.equal(L.disagreement, null);
  assert.equal(L.owner.wave, "A");
  assert.equal(L.owner.status, "RUNNING");
  assert.equal(L.owner.expectedNext.text, "B UP");
  assert.equal(L.owner.wrongIf.rule, "10m close above 7370.75");
  assert.equal(L.owner.wrongIf.displayRule, "10m close above 7434.50");
  for (const f of ["noExecution", "noPermissionCreated", "noOwnerLabelChange", "noCountGateEffect", "evidenceOnly"]) assert.equal(L[f], true, f);
});

test("BOT lane: pullback >= 0.236 x A on closed bars -> A CANDIDATE_END; wrong-if = 10m close below the next box beyond the low", () => {
  // bounce to 7311.00 = 19.25 = 0.244 x 79 (>= 0.236, < 0.382)
  const L = lanes([...A_DOWN, [7311, 7300, 7309]]);
  assert.equal(L.bot.status, "CANDIDATE_END");
  assert.match(L.bot.endBasis, /P5 first move/);
  // next owner box below 7291.75 is the 1.000 = 7283.00 (ESH7 7346.75), as in the coordinator example
  assert.equal(L.bot.wrongIf.price, 7283);
  assert.equal(L.bot.wrongIf.displayRule, "10m close below 7346.75 = A not done");
  assert.equal(L.agreesWithOwner, "yes");
});

test("BOT lane: pullback >= 0.382 x A -> B UP labelled (six boxes = retrace of A, 1.000 display only); disagreement flagged + one alert event", () => {
  const L = lanes([...A_DOWN, [7311, 7300, 7309], [7324, 7310, 7322]]); // 7324 - 7291.75 = 32.25 = 0.408 x A
  assert.equal(L.bot.leading.wave, "B");
  assert.equal(L.bot.leading.direction, "UP");
  assert.equal(L.bot.legs.length, 2);
  assert.equal(L.bot.legs[0].status, "CANDIDATE_END");
  assert.equal(L.bot.boxes.length, 6);
  assert.deepEqual(L.bot.boxes.map(b => b.ratio), [0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.equal(L.bot.boxes[5].displayOnly, true);
  assert.equal(L.bot.boxes[5].price, 7370.75);
  assert.equal(L.bot.expectedNext.text, "C DOWN");
  assert.equal(L.agreesWithOwner, "no");
  assert.match(L.disagreement.text, /^BOT DISAGREES: A DOWN 7434\.50 → 7355\.50 \(CANDIDATE end\); B UP from 7355\.50/);
  assert.equal(L.disagreement.policy, "FLAG_ONLY");
  const ev = botLaneAlertEventsV1({available: true, degreeOrder: ["submicro"], degrees: {submicro: L}});
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, BOT_LANE_ALERT_KIND);
  assert.match(ev[0].alert.message, /BOT — UNVERIFIED, evidence only\. Owner label unchanged/);
  // same disagreement on the next bar = same id (one alert per NEW disagreement)
  const L2 = lanes([...A_DOWN, [7311, 7300, 7309], [7324, 7310, 7322], [7326, 7318, 7325]]);
  assert.equal(botLaneAlertEventsV1({available: true, degreeOrder: ["submicro"], degrees: {submicro: L2}})[0].id, ev[0].id);
});

test("BOT lane: C boxes on one ruler, never past 1.618 (intraday cap, P3)", () => {
  const L = lanes([...A_DOWN, [7311, 7300, 7309], [7324, 7310, 7322], [7330, 7320, 7328], [7320, 7308, 7309]]); // B to 7330, C down from it
  assert.equal(L.bot.leading.wave, "C");
  assert.deepEqual(L.bot.boxes.map(b => b.ratio), [0.618, 0.786, 1, 1.272, 1.382, 1.618]);
  assert.equal(L.bot.boxes[2].price, 7330 - 79); // B - A x 1.0
  assert.ok(L.bot.boxes.every(b => b.ratio <= 1.618));
});

test("BOT lane: no lookahead — the forming bar is not read", () => {
  const bars = [...A_DOWN, [7360, 7250, 7255]];
  const now = after(bars, -5); // the last bar is still open (5 min before its close)
  const L = lanes(bars, {now});
  assert.equal(L.bot.leading.extreme.price, 7291.75);
  assert.equal(L.freshness.lastBarCheckedUtc, new Date(A_DOWN.length * BAR - BAR + T0).toISOString());
});

test("BOT lane: a 10m close back past the owner point = WRONG_IF_FIRED (prior wave extending), disagreement", () => {
  const L = lanes([[7370.75, 7362, 7363], [7375, 7365, 7372]]);
  assert.equal(L.bot.status, "WRONG_IF_FIRED");
  assert.equal(L.bot.leading.wave, "W5");
  assert.equal(L.bot.leading.direction, "UP");
  assert.equal(L.agreesWithOwner, "no");
  // a wick past (close not past) is not a fire
  assert.notEqual(lanes([[7370.75, 7362, 7363], [7375, 7360, 7366]]).bot.status, "WRONG_IF_FIRED");
});

test("BOT lane: a small bounce passed by its own start is merged back (A extends)", () => {
  // 7330 - 7291.75 = 38.25 >= 0.382 x 79 -> B labelled; the next bar goes below the B start 7291.75 while B is still the running
  // leg (no C yet) -> that bounce was inside A: B merged back, A extends to 7280
  const L = lanes([...A_DOWN, [7330, 7300, 7325], [7326, 7280, 7282]]);
  assert.equal(L.bot.leading.wave, "A");
  assert.equal(L.bot.leading.extreme.price, 7280);
  assert.equal(L.bot.legs.length, 1);
});

test("Freshness: no closed bar checked for 20 min in the Globex session -> readers see UNKNOWN; closed market -> not stale", () => {
  const stale = lanes(A_DOWN, {now: after(A_DOWN, 25)});
  assert.equal(stale.freshness.stale, true);
  assert.equal(stale.reader.readerStatus, "UNKNOWN");
  assert.equal(stale.reader.owner.status, "UNKNOWN");
  assert.equal(stale.reader.bot.status, "UNKNOWN");
  assert.deepEqual(botLaneAlertEventsV1({available: true, degreeOrder: ["submicro"], degrees: {submicro: {...stale, disagreement: {text: "x", key: "k"}}}}), []);
  const fresh = lanes(A_DOWN);
  assert.equal(fresh.reader.readerStatus, "OK");
  // read-time view: the same block read 30 min later goes UNKNOWN
  const later = twoLaneReaderViewV1(fresh.reader, after(A_DOWN, 30));
  assert.equal(later.readerStatus, "UNKNOWN");
  assert.equal(later.bot.status, "UNKNOWN");
  // Saturday (Globex closed): old bars are not stale
  const sat = Date.parse("2026-12-26T18:00:00Z");
  assert.equal(lanes(A_DOWN, {now: sat}).freshness.stale, false);
});

test("Reader block: fixed field set (owner / bot: expectedNext, status, wrongIf, ageMin; agreesWithOwner)", () => {
  const r = lanes(A_DOWN).reader;
  for (const lane of ["owner", "bot"]) for (const f of ["expectedNext", "status", "wrongIf", "ageMin"]) assert.ok(f in r[lane], `${lane}.${f}`);
  assert.ok(["yes", "no", "none"].includes(r.agreesWithOwner));
  assert.equal(r.noVeto, true);
  assert.equal(r.evidenceOnly, true);
  // no owner count -> agreesWithOwner none
  assert.equal(lanes(A_DOWN, {card: card("submicro", {ownerCountStatus: "INVALIDATED_CONFIRMED"})}).agreesWithOwner, "none");
});

test("AI read is shown beside the code count when fresh, never instead of it", () => {
  const now = after(A_DOWN);
  const ai = {asOf: new Date(now - 5 * MIN).toISOString(), counts: [{degree: "submicro", wave: "B", direction: "UP", status: "CANDIDATE"}]};
  const L = lanes(A_DOWN, {ai});
  assert.equal(L.bot.leading.wave, "A");
  assert.equal(L.bot.aiRead.wave, "B");
  assert.equal(L.bot.aiRead.overwritesCodeCount, false);
  assert.equal(lanes(A_DOWN, {ai: {...ai, asOf: new Date(now - 60 * MIN).toISOString()}}).bot.aiRead, undefined);
});

test("Micro and Submicro only (per-degree list); Minor / Minute cards get no lanes", () => {
  assert.deepEqual([...TWO_LANE_DEGREES], ["micro", "submicro"]);
  const cards = {micro: card("micro"), submicro: card("submicro"), minute: {degree: "minute", activeWave: "W1", direction: "UP"}, minor: {degree: "minor"}};
  const out = buildTwoLaneCardsV1({cards, bars10m: mk(A_DOWN), evaluationTimeMs: after(A_DOWN), barTranslation: BT});
  assert.deepEqual(Object.keys(out.degrees), ["micro", "submicro"]);
  const cw = withLanesOnCardsV1({ownerNov29LowerDegree: cards}, out);
  assert.ok(cw.ownerNov29LowerDegree.micro.lanes && cw.ownerNov29LowerDegree.submicro.lanes);
  assert.equal(cw.ownerNov29LowerDegree.minute.lanes, undefined);
  assert.equal(cw.ownerNov29LowerDegree.minor.lanes, undefined);
  // contract guard not OK -> no bars read
  const mm = buildTwoLaneCardsV1({cards, bars10m: mk(A_DOWN), evaluationTimeMs: after(A_DOWN), barTranslation: BT, contractsMatch: false});
  assert.equal(mm.degrees.submicro.bot.status, "NO_BARS");
});

test("Owner lane = today's card exactly: lanes add one key, no card field changed or removed; the input is not mutated", () => {
  const A = loadOwnerAnchors();
  const t = Date.now();
  const nov = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
  const before = JSON.stringify(nov);
  const out = buildTwoLaneCardsV1({cards: nov, bars10m: mk(A_DOWN, t - 20 * BAR), evaluationTimeMs: t, barTranslation: BT});
  const cw = withLanesOnCardsV1({ownerNov29LowerDegree: nov}, out);
  assert.equal(JSON.stringify(nov), before, "input cards not mutated");
  for (const d of Object.keys(nov)) {
    const was = nov[d], now = cw.ownerNov29LowerDegree[d];
    if (!was || typeof was !== "object" || Array.isArray(was)) { assert.deepEqual(now, was); continue; }
    const {lanes: _l, ...rest} = now;
    assert.deepEqual(rest, was, `${d}: every existing field unchanged`);
  }
});

test("The bot lane never touches the count gate, never writes owner-anchors.json, does no I/O", () => {
  const anchorsPath = path.join(HERE, "../data/engine22/owner-anchors.json");
  const bytes = fs.readFileSync(anchorsPath, "utf8"), mtime = fs.statSync(anchorsPath).mtimeMs;
  const cards = {micro: card("micro"), submicro: card("submicro")};
  const bars = mk([...A_DOWN, [7311, 7300, 7309], [7324, 7310, 7322]]);
  const now = after(A_DOWN, 30);
  const out = buildTwoLaneCardsV1({cards, bars10m: bars, evaluationTimeMs: now, barTranslation: BT});
  const laned = withLanesOnCardsV1({ownerNov29LowerDegree: cards}, out).ownerNov29LowerDegree;
  const g1 = evaluateCountGateV1({cards, bars10m: bars, evaluationTimeMs: now}).gate;
  const g2 = evaluateCountGateV1({cards: laned, bars10m: bars, evaluationTimeMs: now}).gate;
  assert.deepEqual(g2, g1, "count gate identical with and without lanes");
  assert.equal(fs.readFileSync(anchorsPath, "utf8"), bytes);
  assert.equal(fs.statSync(anchorsPath).mtimeMs, mtime);
  const src = fs.readFileSync(path.join(HERE, "../logic/engine22/lanes/buildTwoLaneCardsV1.js"), "utf8").split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");
  assert.doesNotMatch(src, /from "node:fs"|from "fs"|writeFile|owner-anchors\.json/);
  assert.doesNotMatch(src, /countGate\s*=|permission\s*[:=]\s*true/i);
});

test("Alert path: one line per new disagreement, normal priority, behind ENGINE22_TRANSITION_ALERTS_ENABLED (nothing new turned on)", async () => {
  resetTransitionAlertsForTests();
  const L = lanes([...A_DOWN, [7311, 7300, 7309], [7324, 7310, 7322]]);
  const ev = botLaneAlertEventsV1({available: true, degreeOrder: ["submicro"], degrees: {submicro: L}});
  const sent = [];
  const send = async m => { sent.push(m); return {ok: true}; };
  const nowMs = Date.now();
  const off = await dispatchTransitionAlertsV1({laneEvents: ev, env: {}, send, evaluationTimeMs: nowMs, nowMs, log: () => {}});
  assert.equal(off.enabled, false);
  assert.equal(sent.length, 0);
  const env = {ENGINE22_TRANSITION_ALERTS_ENABLED: "YES", ENGINE22_ALERT_PRIORITY: "2"};
  const r1 = await dispatchTransitionAlertsV1({laneEvents: ev, env, send, evaluationTimeMs: nowMs, nowMs, log: () => {}});
  assert.deepEqual(r1.sent, [ev[0].id]);
  assert.equal(sent[0].priority, 0);
  assert.match(sent[0].title, /Submicro bot lane disagrees/);
  const r2 = await dispatchTransitionAlertsV1({laneEvents: ev, env, send, evaluationTimeMs: nowMs, nowMs, log: () => {}});
  assert.equal(r2.sent.length, 0);
  assert.equal(sent.length, 1);
  resetTransitionAlertsForTests();
});

test("wave-read-inputs: twoLaneCards reader blocks ride along (ages recomputed at read time); absent lanes = no key", () => {
  const now = after(A_DOWN);
  const L = lanes(A_DOWN);
  const snap = lanesOn => ({ok: true, symbol: "ES", now: new Date(now).toISOString(), strategies: {"intraday_scalp@10m": {engine22WaveStrategy: {currentWavelength: {currentPrice: 7300,
    ownerNov29LowerDegree: {micro: {...card("micro"), ...(lanesOn ? {lanes: L} : {})}, submicro: {...card("submicro"), ...(lanesOn ? {lanes: L} : {})}}}}}}});
  const st = extractWaveReadState({snapshot: snap(true), ownerAnchors: {source: "OWNER_ANCHORS_FILE", errors: [], document: {}, anchors: []}});
  const body = buildWaveReadInputsResponse(st, {nowMs: now + 25 * MIN});
  assert.equal(body.status, "OK");
  assert.deepEqual(Object.keys(body.twoLaneCards.degrees), ["micro", "submicro"]);
  assert.equal(body.twoLaneCards.degrees.submicro.reader.readerStatus, "UNKNOWN"); // 25 min after the close in Globex
  assert.equal(body.fibLevels.submicro.lanes, undefined, "fibLevels shape unchanged");
  const st2 = extractWaveReadState({snapshot: snap(false), ownerAnchors: {source: "OWNER_ANCHORS_FILE", errors: [], document: {}, anchors: []}});
  assert.equal("twoLaneCards" in buildWaveReadInputsResponse(st2, {nowMs: now}), false);
});

test("E7 hotfix: every {price} under lanes carries displayPrice (Engine 3 v7 / Engine 29 roll translation)", async () => {
  const { withDisplayPricesV1, withLanesOnCardsV1 } = await import("../logic/engine22/lanes/buildTwoLaneCardsV1.js");
  const lane = { displayPlus: 63.75, owner: { to: { price: 7256.25 }, from: { price: 7200, displayPrice: 7263.75 } }, bot: { legs: [{ start: { price: 7300 } }] } };
  const cw = { ownerNov29LowerDegree: { submicro: { wave: "W5" } } };
  const out = withLanesOnCardsV1(cw, { available: true, degreeOrder: ["submicro"], degrees: { submicro: lane } });
  const missing = [];
  const walk = (o, p) => { if (Array.isArray(o)) return o.forEach((x, i) => walk(x, `${p}[${i}]`)); if (!o || typeof o !== "object") return;
    if (typeof o.price === "number" && typeof o.displayPrice !== "number") missing.push(p); for (const [k, v] of Object.entries(o)) walk(v, `${p}.${k}`); };
  walk(out.ownerNov29LowerDegree.submicro.lanes, "lanes");
  assert.deepEqual(missing, []);
  assert.equal(out.ownerNov29LowerDegree.submicro.lanes.owner.to.displayPrice, 7320);
  assert.equal(out.ownerNov29LowerDegree.submicro.lanes.owner.from.displayPrice, 7263.75);
  assert.equal(withDisplayPricesV1({ price: 1 }, null).displayPrice, 1);
});
