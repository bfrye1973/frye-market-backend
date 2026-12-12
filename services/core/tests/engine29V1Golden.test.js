// Engine 29 Step 0 (#792) — v1 golden baseline.
// Freezes current v1 behaviour of the Parent MOVE, legacy 10m live monitor,
// liquidity/auction and Squeeze v2 campaign lanes on one synthetic session.
// A failure here means v1 behaviour changed. That is only allowed with owner
// approval; regenerate with:
//   node services/core/qa/engine29Step0/goldenScenario.js --write

import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

import { CONTRACT_FILE, GOLDEN_FILE, downstreamContractShape, runGoldenSession } from "../qa/engine29Step0/goldenScenario.js";

const golden = JSON.parse(fs.readFileSync(GOLDEN_FILE, "utf8"));

test("engine29 v1 golden: harness is deterministic", () => {
  assert.deepEqual(runGoldenSession(), runGoldenSession());
});

test("engine29 v1 golden: session A matches frozen v1 output step by step", () => {
  const current = runGoldenSession({ seed: golden.seed });
  assert.equal(current.steps.length, golden.steps.length, "step count changed");
  for (let i = 0; i < golden.steps.length; i += 1) {
    assert.deepEqual(current.steps[i], golden.steps[i], `v1 behaviour changed at step ${i} (${golden.steps[i].now})`);
  }
});

test("engine29 v1 golden: scenario still exercises every lane state family", () => {
  const seen = (f) => new Set(golden.steps.map(f));
  const parent = seen((s) => s.parent.reason);
  for (const reason of [
    "PARENT_ESTABLISHED_FROM_QUALIFIED_30M_MOVE",
    "PARENT_CONTINUED_BY_QUALIFIED_30M_MOVE",
    "PARENT_PERSISTED_THROUGH_COMPLETED_30M_PAUSE",
    "PARENT_INVALIDATED_BY_COMPLETED_30M_RETRACEMENT",
  ]) assert.ok(parent.has(reason), `missing Parent reason ${reason}`);
  assert.ok(seen((s) => s.parentState).has("UPSIDE_MOVE_ACTIVE"));
  assert.ok(seen((s) => s.parentState).has("DOWNSIDE_MOVE_ACTIVE"));
  assert.ok(seen((s) => s.live.state).size >= 6, "live monitor coverage shrank");
  const auctions = seen((s) => s.auction.approachOrigin);
  assert.ok(auctions.has("BELOW") && auctions.has("ABOVE"), "need approaches from both sides");
  const squeeze = seen((s) => s.squeeze.state);
  for (const st of ["SQUEEZE_WATCH", "SQUEEZE_FORMING", "SQUEEZE_ACTIVE", "SQUEEZE_WEAKENING"]) {
    assert.ok(squeeze.has(st), `missing squeeze state ${st}`);
  }
});

test("engine29 v1 golden: fixture holds synthetic data only", () => {
  assert.match(golden.note, /Synthetic data only/);
  for (const s of golden.steps) assert.equal(typeof s.esClose, "number");
});

test("engine29 v1 golden: downstreamContext.v1 consumer contract shape is frozen", () => {
  const frozen = JSON.parse(fs.readFileSync(CONTRACT_FILE, "utf8"));
  assert.deepEqual(downstreamContractShape(), frozen);
  assert.equal(frozen.schema, "engine29.downstreamContext.v1");
  assert.equal(frozen.engine4Eligibility.liquidity, false);
  assert.equal(frozen.engine4Eligibility.trap, false);
});
