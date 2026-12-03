// Engine 3 v7 (SHADOW): price feed guard (Dec 3 2026 data bug). Synthetic bars only.
// The published snapshot price came from another contract (~+70 pts, Dec->Mar spread) while the
// bars were on the right contract. v7 must not use a price that disagrees with the last completed
// 1m close by more than input.priceMismatchMaxPoints (3.0, PRE_REGISTERED): it uses that close
// instead and warns PRICE_FEED_MISMATCH. A mismatched price never starts or keeps a visit.
import test from "node:test";
import assert from "node:assert/strict";
import * as F from "./engine3V7.fixtures.js";
import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";

const M = 60000;
const T = Date.parse("2026-12-03T15:00:00Z");
const ZONE = { low: 7000, high: 7040 };
const bar = (startMs, c) => ({ time: startMs / 1000, open: c, high: c + 0.25, low: c - 0.25, close: c, volume: 100 });
const closes = (t0, list) => list.map((c, i) => bar(t0 + i * M, c));

function run({ bars1m, currentPrice, now, priorState = null, alarmPrice = null, config }) {
  const c = F.candidate(ZONE);
  const cand = alarmPrice === null ? c : { ...c, locationAlarm: F.alarmV2(ZONE, alarmPrice, null) };
  const args = { engine26LocationCandidate: cand, engine26ReactionHandoff: F.handoff(), bars1m, bars5m: F.to5m(bars1m), currentPrice, evaluationTimeMs: now, priorState };
  if (config) args.config = config;
  return buildEngine3V7(args);
}

test("config: priceMismatchMaxPoints = 3.0, PRE_REGISTERED", () => {
  assert.equal(ENGINE3_V7_CONFIG.input.priceMismatchMaxPoints, 3.0);
  assert.equal(ENGINE3_V7_PROVENANCE["input.priceMismatchMaxPoints"], "PRE_REGISTERED");
});

test("a +70 pt price is ignored: v7 uses the last completed 1m close and warns PRICE_FEED_MISMATCH", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 15000; // bar 19 completed 15 s ago
  const r = run({ bars1m: b1, currentPrice: 7090, now });
  const loc = r.output.location;
  assert.equal(loc.price, 7020);
  assert.equal(loc.priceSource, "LAST_COMPLETED_1M_CLOSE");
  assert.deepEqual(r.output.warnings, ["PRICE_FEED_MISMATCH"]);
  assert.equal(loc.priceFeedMismatch.rejectedPrice, 7090);
  assert.equal(loc.priceFeedMismatch.lastCompleted1mClose, 7020);
  assert.equal(loc.priceFeedMismatch.diffPts, 70);
  assert.equal(loc.priceFeedMismatch.maxPts, 3);
  assert.equal(loc.priceInZoneOrBand, true, "the real price is in the zone");
  assert.equal(r.output.zoneLab.scoreable, false);
  assert.equal(r.output.zoneLab.unscoreableReason, "PRICE_FEED_MISMATCH");
});

test("prices that agree within 3 pts: in-process price used, no warning (3.0 exactly is still agreement)", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 15000;
  for (const p of [7020, 7022.5, 7017.5, 7023, 7017]) {
    const r = run({ bars1m: b1, currentPrice: p, now });
    assert.equal(r.output.location.priceSource, "CURRENT_PRICE", String(p));
    assert.equal(r.output.location.price, p);
    assert.equal(r.output.location.priceFeedMismatch, null);
    assert.deepEqual(r.output.warnings, []);
  }
  const r = run({ bars1m: b1, currentPrice: 7023.25, now });
  assert.equal(r.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE", "3.25 pts is a mismatch");
});

test("no fresh completed 1m close (> 2 min old): nothing to compare, in-process price kept (unchanged behaviour)", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 3 * M; // last close 3 min old
  const r = run({ bars1m: b1, currentPrice: 7090, now });
  assert.equal(r.output.location.priceSource, "CURRENT_PRICE");
  assert.deepEqual(r.output.warnings, []);
});

test("the threshold is tunable from config (Zone Lab / Backtester)", () => {
  const b1 = closes(T, Array(20).fill(7020));
  const now = T + 20 * M + 15000;
  const config = { ...ENGINE3_V7_CONFIG, input: { ...ENGINE3_V7_CONFIG.input, priceMismatchMaxPoints: 1.0 } };
  const r = run({ bars1m: b1, currentPrice: 7022, now, config });
  assert.equal(r.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE");
  assert.deepEqual(r.output.warnings, ["PRICE_FEED_MISMATCH"]);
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
  // Control: the same bad price without the guard window (no fresh 1m close) would be taken as is.
  const ctl = run({ bars1m: b1, currentPrice: 7030, now: now + 3 * M, alarmPrice: 7030 });
  assert.equal(ctl.output.location.priceSource, "CURRENT_PRICE");
});

test("a mismatched price never KEEPS a visit: price leaves the zone, bad price stays inside", () => {
  // Visit opens with agreeing prices inside the zone.
  const inside = Array(20).fill(7020);
  let b1 = closes(T, inside);
  let now = T + 20 * M + 15000;
  let r = run({ bars1m: b1, currentPrice: 7020, now, alarmPrice: 7020 });
  assert.equal(r.output.visit.active, true, "visit started inside the zone");
  // Price leaves far above the zone + buffer for 3 completed 1m bars; the published price is stuck inside.
  b1 = closes(T, [...inside, 7080, 7082, 7084]);
  now = T + 23 * M + 15000;
  const left = run({ bars1m: b1, currentPrice: 7020, now, priorState: r.nextState, alarmPrice: 7020 });
  assert.equal(left.output.location.price, 7084);
  assert.deepEqual(left.output.warnings, ["PRICE_FEED_MISMATCH"]);
  assert.equal(left.output.visit.active, false, "visit ended on the real price");
  assert.ok(left.output.reasonCodes.includes("VISIT_ENDED_LEFT_ZONE_AND_BAND"));
});
