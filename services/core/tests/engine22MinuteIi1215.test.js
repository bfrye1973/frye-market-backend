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
  const run = bars => applyOwnerPriceTouchesV1({currentWavelength: {degrees: {}, ownerNov29LowerDegree: {minute: structuredClone(m)}},
    bars10m: bars, evaluationTimeMs: now, currentPrice: bars.at(-1).close}).ownerNov29LowerDegree.minute;
  const a = run([bar(10, 6915, 6930), bar(20, 6905, 6920)]);
  assert.deepEqual([a.lowSoFar.price, a.status, a.countDead ?? null], [6905, "W2_DOWN_NOT_DONE", null]);
  const b = run([bar(10, 6915, 6930), bar(20, 6890, 6895)]);
  assert.equal(b.status, "COUNT_DEAD");
  assert.equal(b.countDead.reason, "MINUTE_I_START_CLOSE_BELOW");
  assert.equal(b.waveEnd.status, "KILLED");
});
