// Engine 22 owner 12/15 13:11-13:16 AZ: Minute (i) 6898.00 (Primary 4 low) -> 7438.25, (ii) DOWN NOT DONE, hard limit 6898.00.
// Live anchors file for the card; synthetic 10m bars only (made-up prices) for the touch layer. Research only.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1, MINUTE_II_1215_STAGE} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {applyOwnerPriceTouchesV1} from "../logic/engine22/wave/applyOwnerPriceTouchesV1.js";

const A = loadOwnerAnchors();
const T = Date.parse("2026-12-15T20:16:00Z");
const build = t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});

test("Minute card from the decision time: (i) 6898.00 -> 7438.25, (ii) not done, six boxes, hard limit 6898.00, (iii) NEXT display only", () => {
  assert.equal(A.errors.length, 0, A.errors.join(","));
  assert.notEqual(build(T - 60000).minute.stage, MINUTE_II_1215_STAGE); // before: unchanged (Replay = LIVE)
  const m = build(T + 60000).minute;
  assert.equal(m.stage, MINUTE_II_1215_STAGE);
  assert.deepEqual([m.w1.low.price, m.w1.high.price, m.w1.length, m.hardLimit.price, m.lowSoFar.price, m.waveEnd.status], [6898, 7438.25, 540.25, 6898, 6920.75, "NOT_DONE"]);
  assert.deepEqual(m.levels.map(l => [l.ratio, l.price, l.status]),
    [[0.236, 7310.75, "TOUCHED"], [0.382, 7231.75, "TOUCHED"], [0.5, 7168.25, "TOUCHED"], [0.618, 7104.5, "TOUCHED"], [0.786, 7013.5, "TOUCHED"], [1, 6898, "WATCH"]]);
  const nx = m.next.rows[0];
  assert.deepEqual([nx.status, nx.displayOnly, nx.levels.length, nx.levels[0].price], ["NOT_STARTED", true, 6, 7254.5]);
  assert.match(m.headline, /^MINUTE — \(i\) 6898\.00 -> 7438\.25 \(540\.25 pts\); \(ii\) DOWN NOT DONE — low so far 6920\.75 \(0\.958 of \(i\)\); hard limit 6898\.00$/);
  assert.equal(m.killRule?.ownerRemoved, true); // stop line stays off (12/14)
  assert.equal(m.countDead ?? null, null);
  assert.ok(!/\b(buy|sell)\b/i.test(JSON.stringify(m)));
});

test("touch layer: a lower low updates the (ii) low so far; a 10m close below 6898.00 = count dead; old 12/11 kills never reach this card", () => {
  const m = build(T + 60000).minute;
  const now = T + 3 * 3600000;
  const bar = (min, l, c) => ({time: (T + min * 60000) / 1000, open: c + 2, high: c + 3, low: l, close: c});
  const mi = build(T + 60000).minor;
  const runAll = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {minute: structuredClone(m), minor: structuredClone(mi)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: bars.at(-1).close}).ownerNov29LowerDegree;
  const run = bars => runAll(bars).minute;
  const a = run([bar(10, 6915, 6930), bar(20, 6905, 6920)]);
  assert.deepEqual([a.lowSoFar.price, a.status, a.countDead ?? null], [6905, "W2_DOWN_NOT_DONE", null]);
  const b = run([bar(10, 6915, 6930), bar(20, 6890, 6895)]);
  assert.equal(b.status, "COUNT_DEAD");
  assert.equal(b.countDead.reason, "MINUTE_I_START_CLOSE_BELOW");
  assert.equal(b.waveEnd.status, "KILLED");
  assert.equal(runAll([bar(10, 6915, 6930), bar(20, 6890, 6895)]).minor.status, "COUNT_DEAD");
});

test("Minor card from the decision time: Minor 1 (or A) UP CANDIDATE from 6898.00, gate reads OWNER_REMOVED (no new trade block)", () => {
  const r = build(T + 60000), mi = r.minor;
  assert.equal(mi.stage, "MINOR_1_UP_IN_PROGRESS_1215");
  assert.deepEqual([mi.activeWave, mi.direction, mi.hardLimit.price, mi.killRule.ownerRemoved, mi.levels.length], ["W1", "UP", 6898, true, 0]);
  assert.match(mi.headline, /^MINOR 1 \(or A\) UP — CANDIDATE from 6898\.00/);
  assert.ok(!JSON.stringify({h: mi.headline, w: mi.waves, l: mi.levels}).includes("7314.25"));
  assert.notEqual(build(T - 60000).minor?.stage, "MINOR_1_UP_IN_PROGRESS_1215");
});

test("owner 12/15 15:07 (Primary 4 still running): Minute and Minor = NO COUNT (not live, not dead)", async () => {
  const {cardIsLiveV1} = await import("../logic/engine22/gate/countGateV1.js");
  const {cardHealthV1} = await import("../logic/engine22/health/cardHealthV1.js");
  const r = build(Date.parse("2026-12-15T22:08:00Z"));
  for (const k of ["minute", "minor"]) {
    assert.equal(r[k].stage, "NO_COUNT_INSIDE_PRIMARY_4_1215");
    assert.equal(cardIsLiveV1(r[k]), false);
    assert.notEqual(cardHealthV1(r[k]).state, "DEAD");
  }
  assert.equal(build(Date.parse("2026-12-15T22:06:00Z")).minute.stage, "MINUTE_II_DOWN_NOT_DONE_1215");
});
