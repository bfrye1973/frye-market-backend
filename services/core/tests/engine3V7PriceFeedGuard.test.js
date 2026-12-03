// Engine 3 v7 (SHADOW) + Engine 6 v7 live gate: price feed guard (Dec 3 2026 feed incident,
// Engine 3 half; the feed fix itself is Engine 11 #545). Synthetic bars only.
// The published snapshot price came from another contract (~+70 pts, Dec->Mar spread) while the
// bars were right. Rule (Sentinel #543):
//   forming 1m bar present -> price must lie in the high/low of the forming bar and the completed
//     1m bars of the last 2 min, +/- input.priceRangeTolerancePoints (1.0);
//   else last completed 1m close (<= 2 min) -> within input.priceMismatchMaxPoints (10.0);
//   else no check (priceNotes PRICE_FEED_UNCHECKED, price kept; the Engine 6 v7 gate blocks).
// Failed check: v7 uses the 1m close, warns PRICE_FEED_MISMATCH; never starts or keeps a visit;
// the Engine 6 v7 live gate blocks (ENGINE3_V7_PRICE_FEED_MISMATCH).
import test from "node:test";
import assert from "node:assert/strict";
import * as F from "./engine3V7.fixtures.js";
import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { evaluateEngine3V7LiveGate } from "../logic/engine6/engine3V7LiveGate.js";

const M = 60000;
const T = Date.parse("2026-12-03T15:00:00Z");
const ZONE = { low: 7000, high: 7040 };
const bar = (startMs, c, h = c + 0.25, l = c - 0.25, o = c) => ({ time: startMs / 1000, open: o, high: h, low: l, close: c, volume: 100 });
const closes = (t0, list) => list.map((c, i) => bar(t0 + i * M, c));

function run({ bars1m, currentPrice, now, priorState = null, alarmPrice = null, config }) {
  const c = F.candidate(ZONE);
  const cand = alarmPrice === null ? c : { ...c, locationAlarm: F.alarmV2(ZONE, alarmPrice, null) };
  const args = { engine26LocationCandidate: cand, engine26ReactionHandoff: F.handoff(), bars1m, bars5m: F.to5m(bars1m), currentPrice, evaluationTimeMs: now, priorState };
  if (config) args.config = config;
  return buildEngine3V7(args);
}

test("config: tolerance 1.0 and close limit 10.0, both PRE_REGISTERED; 2-min freshness kept", () => {
  assert.equal(ENGINE3_V7_CONFIG.input.priceRangeTolerancePoints, 1.0);
  assert.equal(ENGINE3_V7_CONFIG.input.priceMismatchMaxPoints, 10.0);
  assert.equal(ENGINE3_V7_CONFIG.input.priceMaxAgeMs, 2 * M);
  assert.equal(ENGINE3_V7_PROVENANCE["input.priceRangeTolerancePoints"], "PRE_REGISTERED");
  assert.equal(ENGINE3_V7_PROVENANCE["input.priceMismatchMaxPoints"], "PRE_REGISTERED");
});

test("a real 6-pt move inside the forming 1m bar is accepted (no false positive)", () => {
  const b1 = closes(T, Array(20).fill(7020));
  // Forming bar 20: fast drop 7020 -> 7014 (low 7013.75). Snapshot price 7014 = 6 pts from the last completed close.
  b1.push(bar(T + 20 * M, 7014.5, 7020.25, 7013.75, 7020));
  const now = T + 20 * M + 40000;
  const r = run({ bars1m: b1, currentPrice: 7014, now });
  assert.equal(r.output.location.priceSource, "CURRENT_PRICE");
  assert.equal(r.output.location.price, 7014);
  assert.equal(r.output.location.priceFeedCheck, "IN_FORMING_1M_RANGE");
  assert.deepEqual(r.output.warnings, []);
  // 1 pt beyond the forming low is still inside the tolerance; 1.25 pts is not.
  assert.equal(run({ bars1m: b1, currentPrice: 7012.75, now }).output.location.priceSource, "CURRENT_PRICE");
  assert.equal(run({ bars1m: b1, currentPrice: 7012.5, now }).output.location.priceFeedMismatch.rule, "OUTSIDE_FORMING_1M_RANGE");
});

test("a +70 pt price is rejected with a forming bar: forming 1m close used, PRICE_FEED_MISMATCH", () => {
  const b1 = closes(T, Array(20).fill(7020));
  b1.push(bar(T + 20 * M, 7020.5, 7021, 7019.75, 7020));
  const now = T + 20 * M + 20000;
  const r = run({ bars1m: b1, currentPrice: 7090, now });
  const loc = r.output.location;
  assert.equal(loc.price, 7020.5);
  assert.equal(loc.priceSource, "FORMING_1M_CLOSE_AS_OF");
  assert.equal(loc.priceFeedCheck, "MISMATCH");
  assert.deepEqual(r.output.warnings, ["PRICE_FEED_MISMATCH"]);
  assert.equal(loc.priceFeedMismatch.rejectedPrice, 7090);
  assert.equal(loc.priceFeedMismatch.diffPts, 69);
  assert.equal(loc.priceInZoneOrBand, true, "the real price is in the zone");
  assert.equal(r.output.zoneLab.scoreable, false);
});

test("Sentinel #546 repro: forming high 7091 (one bad print), all else 7020, price 7090 -> MISMATCH, 1m close used", () => {
  const b1 = closes(T, Array(20).fill(7020));
  b1.push(bar(T + 20 * M, 7020, 7091, 7019.75, 7020));
  const now = T + 20 * M + 20000;
  const r = run({ bars1m: b1, currentPrice: 7090, now });
  assert.deepEqual(r.output.warnings, ["PRICE_FEED_MISMATCH"]);
  assert.equal(r.output.location.price, 7020);
  assert.equal(r.output.location.priceFeedMismatch.rule, "FAR_FROM_FORMING_1M_CLOSE");
  assert.equal(r.output.location.priceFeedMismatch.diffPts, 70);
});

test("an invalid forming bar is ignored (high < low, close outside high/low, non-finite): the completed-close rule applies", () => {
  const base = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 20000;
  const bads = [
    bar(T + 20 * M, 7090, 7080, 7095),          // high < low
    bar(T + 20 * M, 7090, 7021, 7019),          // close above high
    { ...bar(T + 20 * M, 7090), high: "x" },    // non-finite high
  ];
  for (const fb of bads) {
    const r = run({ bars1m: [...base, fb], currentPrice: 7090, now });
    assert.equal(r.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE", JSON.stringify(fb));
    assert.equal(r.output.location.price, 7020);
    assert.equal(r.output.location.priceFeedMismatch.rule, "FAR_FROM_LAST_COMPLETED_1M_CLOSE");
  }
});

test("no forming bar: +70 vs the fresh completed 1m close is rejected; a 6-pt gap (<= 10) is accepted", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 15000; // bar 19 completed 15 s ago, bar 20 not in the data
  const bad = run({ bars1m: b1, currentPrice: 7090, now });
  assert.equal(bad.output.location.price, 7020);
  assert.equal(bad.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE");
  assert.equal(bad.output.location.priceFeedMismatch.rule, "FAR_FROM_LAST_COMPLETED_1M_CLOSE");
  assert.equal(bad.output.location.priceFeedMismatch.diffPts, 70);
  assert.deepEqual(bad.output.warnings, ["PRICE_FEED_MISMATCH"]);
  for (const p of [7026, 7014, 7030, 7010]) {
    const ok = run({ bars1m: b1, currentPrice: p, now });
    assert.equal(ok.output.location.priceSource, "CURRENT_PRICE", String(p));
    assert.deepEqual(ok.output.warnings, []);
  }
  assert.equal(run({ bars1m: b1, currentPrice: 7030.25, now }).output.location.priceSource, "LAST_COMPLETED_1M_CLOSE");
});

test("stale 1m bars (> 2 min): no substitution, PRICE_FEED_UNCHECKED note (not a v7 warning; gate blocks, see below)", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 3 * M;
  const r = run({ bars1m: b1, currentPrice: 7090, now });
  assert.equal(r.output.location.priceSource, "CURRENT_PRICE");
  assert.equal(r.output.location.price, 7090);
  assert.equal(r.output.location.priceFeedCheck, "UNCHECKED_NO_FRESH_1M_BAR");
  assert.deepEqual(r.output.priceNotes, ["PRICE_FEED_UNCHECKED"]);
  assert.deepEqual(r.output.warnings, []);
});

test("null price (Engine 11 fail-closed): fresh 1m close as today, else NO_AS_OF_PRICE", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const fresh = run({ bars1m: b1, currentPrice: null, now: T + 20 * M + 15000 });
  assert.equal(fresh.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE");
  assert.equal(fresh.output.location.price, 7020);
  assert.deepEqual(fresh.output.warnings, []);
  const stale = run({ bars1m: b1, currentPrice: null, now: T + 20 * M + 3 * M });
  assert.equal(stale.output.location.priceSource, "UNAVAILABLE");
  assert.deepEqual(stale.output.warnings, ["NO_AS_OF_PRICE"]);
});

test("thresholds are tunable from config (Zone Lab / Backtester)", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 15000;
  const config = { ...ENGINE3_V7_CONFIG, input: { ...ENGINE3_V7_CONFIG.input, priceMismatchMaxPoints: 3.0 } };
  assert.deepEqual(run({ bars1m: b1, currentPrice: 7024, now, config }).output.warnings, ["PRICE_FEED_MISMATCH"]);
});

test("a mismatched price never STARTS a visit: real closes far above the zone, bad price inside it", () => {
  const b1 = closes(T, Array(20).fill(7110));
  const now = T + 20 * M + 15000;
  // Engine 26's alarm built from the bad price says AT_ZONE; v7's own price is the real one.
  const r = run({ bars1m: b1, currentPrice: 7030, now, alarmPrice: 7030 });
  assert.equal(r.output.location.price, 7110);
  assert.equal(r.output.location.priceInZoneOrBand, false);
  assert.equal(r.output.visit.active, false);
  assert.ok(!r.output.reasonCodes.includes("VISIT_STARTED"));
});

test("a mismatched price never KEEPS a visit: price leaves the zone, bad price stays inside", () => {
  const inside = Array(20).fill(7020);
  let b1 = closes(T, inside);
  const r = run({ bars1m: b1, currentPrice: 7020, now: T + 20 * M + 15000, alarmPrice: 7020 });
  assert.equal(r.output.visit.active, true, "visit started inside the zone");
  b1 = closes(T, [...inside, 7080, 7082, 7084]);
  const left = run({ bars1m: b1, currentPrice: 7020, now: T + 23 * M + 15000, priorState: r.nextState, alarmPrice: 7020 });
  assert.equal(left.output.location.price, 7084);
  assert.deepEqual(left.output.warnings, ["PRICE_FEED_MISMATCH"]);
  assert.equal(left.output.visit.active, false, "visit ended on the real price");
  assert.ok(left.output.reasonCodes.includes("VISIT_ENDED_LEFT_ZONE_AND_BAND"));
});

// ---- Engine 6 v7 live gate ----
const SID = "intraday_scalp@10m";
const CAND = { candidateId: "C1", zoneId: "Z1", laneId: "minute", strategyId: SID, symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2" };
function approvedRecord() {
  const { t0, b1 } = F.case001();
  const day = new Date(t0 - 7 * 3600000).toISOString().slice(0, 10);
  const i = (hh) => { let ms = F.az(day, hh); if (ms < t0) ms += 86400000; return Math.round((ms - t0) / M); };
  const { outs } = F.walk({ b1, t0, from: i("05:50"), to: i("08:20"), zone: F.DEC2, v2: { nearestBelow: F.DEC2_NEXT_BELOW },
    extra: (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) }) });
  for (const o of outs) {
    const { k, hhmm, now, ...v7 } = o;
    const rec = { ...v7, health: { ok: true, warnings: v7.warnings ?? [] } };
    const e4 = { confirmed: true, direction: v7.direction, bars: [], blockers: [] };
    const g = evaluateEngine3V7LiveGate({ v7: rec, engine4Confirm: e4, engine26LocationCandidate: CAND, evaluationTimeMs: now });
    if (g.approved) return { rec, e4, now };
  }
  return null;
}

test("Engine 6 v7 live gate blocks with ENGINE3_V7_PRICE_FEED_MISMATCH when the v7 record carries the flag", () => {
  const a = approvedRecord();
  assert.ok(a, "fixture has an approved cycle");
  const eval_ = (rec) => evaluateEngine3V7LiveGate({ v7: rec, engine4Confirm: a.e4, engine26LocationCandidate: CAND, evaluationTimeMs: a.now });
  assert.equal(eval_(a.rec).approved, true);
  const flagged = { ...a.rec, warnings: ["PRICE_FEED_MISMATCH"] };
  const g = eval_(flagged);
  assert.equal(g.approved, false);
  assert.deepEqual(g.blockers, ["ENGINE3_V7_PRICE_FEED_MISMATCH"]);
  assert.ok(g.healthWarnings.includes("ENGINE3_V7_PRICE_FEED_MISMATCH"));
  // The detail field alone also blocks.
  const detail = { ...a.rec, location: { ...a.rec.location, priceFeedMismatch: { rule: "OUTSIDE_FORMING_1M_RANGE" } } };
  assert.deepEqual(eval_(detail).blockers, ["ENGINE3_V7_PRICE_FEED_MISMATCH"]);
  // An UNCHECKED note blocks too (Sentinel #546).
  const unchecked = eval_({ ...a.rec, priceNotes: ["PRICE_FEED_UNCHECKED"] });
  assert.equal(unchecked.approved, false);
  assert.deepEqual(unchecked.blockers, ["ENGINE3_V7_PRICE_FEED_UNCHECKED"]);
});

test("Sentinel #546 repro: no 1m bars, price 7090 -> v7 keeps it UNCHECKED and the gate blocks", () => {
  const a = approvedRecord();
  const r = run({ bars1m: [], currentPrice: 7090, now: a.now });
  assert.deepEqual(r.output.priceNotes, ["PRICE_FEED_UNCHECKED"]);
  assert.deepEqual(r.output.warnings, [], "health / scoring unchanged");
  const rec = { ...a.rec, priceNotes: r.output.priceNotes };
  const g = evaluateEngine3V7LiveGate({ v7: rec, engine4Confirm: a.e4, engine26LocationCandidate: CAND, evaluationTimeMs: a.now });
  assert.equal(g.approved, false);
  assert.ok(g.blockers.includes("ENGINE3_V7_PRICE_FEED_UNCHECKED"));
});
