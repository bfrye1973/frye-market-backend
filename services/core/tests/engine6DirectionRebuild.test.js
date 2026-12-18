import assert from "node:assert/strict";
import test from "node:test";
import {
  INPUT_SCHEMA, RECEIPT_SCHEMA, SOURCES, evaluateDirectionPermission,
} from "../logic/engine6/directionRebuild/evaluateDirectionPermission.js";

// Synthetic times, synthetic identities only. No saved market records.
const NOW = 1000000;
const identity = Object.freeze({
  symbol: "ES", strategyId: "intraday_scalp@10m", contract: "ES_TEST",
  candidateId: "test-candidate", zoneId: "test-zone", visitId: "test-visit",
});
const marketIdentity = { symbol: identity.symbol, contract: identity.contract };

function receipt(source, id) {
  return {
    source, identity: { ...id }, healthy: true, stale: false,
    completedEvidence: true, publishedAtMs: NOW - 10,
    lastCompletedAtMs: NOW - 20, validUntilMs: NOW + 10,
  };
}
function fixture(side = "LONG") {
  const priceSide = side === "LONG" ? "UP" : "DOWN";
  return {
    schema: INPUT_SCHEMA, asOfMs: NOW, identity: { ...identity },
    engine3: { ...receipt(SOURCES.engine3, identity), direction: side, go: true, entryOk: true },
    engine4: { ...receipt(SOURCES.engine4, identity), direction: side, confirmed: true },
    safety: { ...receipt(SOURCES.safety, identity), validated: true, clear: true },
    activeMove: { ...receipt(SOURCES.activeMove, marketIdentity), state: priceSide, phase: "RUNNING" },
    liveTenMinute: { ...receipt(SOURCES.liveTenMinute, marketIdentity), direction: priceSide, state: "HOLDING" },
  };
}
function check(input, expected, reason) {
  const result = evaluateDirectionPermission(input);
  assert.equal(result.schema, RECEIPT_SCHEMA);
  assert.equal(result.decision, expected ? "WOULD_ALLOW" : "WOULD_STAND_DOWN");
  assert.equal(result.shadowOnly, true);
  assert.equal(result.noPermissionCreated, true);
  assert.equal(result.noExecution, true);
  assert.equal(result.noEntryVeto, true);
  for (const key of ["allowed", "paperAllowed", "permission", "executable", "order"]) {
    assert.equal(Object.hasOwn(result, key), false, `unexpected official field ${key}`);
  }
  if (reason) assert.ok(result.reasonCodes.includes(reason), JSON.stringify(result));
  return result;
}

for (const direction of ["LONG", "SHORT"]) {
  const opposite = direction === "LONG" ? "DOWN" : "UP";
  test(`${direction}: aligned running move supports eligible E3/E4 without extra delay`, () => {
    const input = fixture(direction);
    input.liveTenMinute.state = "PULLBACK";
    input.liveTenMinute.direction = opposite;
    const r = check(input, true, "ALIGNED_WITH_RUNNING_ACTIVE_MOVE");
    assert.equal(r.evidenceSource, SOURCES.activeMove);
    assert.equal(r.candidateDirection, direction);
  });
  test(`${direction}: opposite fresh running move denies even when 10m supports`, () => {
    const input = fixture(direction);
    input.activeMove.state = opposite;
    const r = check(input, false, "OPPOSES_RUNNING_ACTIVE_MOVE");
    assert.equal(r.independentDirection, opposite);
  });
  test(`${direction}: fading reversal qualifies on E3 structural break and fresh 10m`, () => {
    const input = fixture(direction);
    Object.assign(input.activeMove, { state: opposite, phase: "FADING" });
    input.engine3.structureBreak = { confirmed: true, direction, completedAtMs: NOW - 20 };
    const r = check(input, true, "ALIGNED_WITH_FRESH_LIVE_10M");
    assert.equal(r.evidenceSource, SOURCES.liveTenMinute);
  });
  test(`${direction}: fading does not auto-approve reversal without structural proof`, () => {
    const input = fixture(direction);
    Object.assign(input.activeMove, { state: opposite, phase: "FADING" });
    check(input, false, "WAIT_FOR_ENGINE3_CONFIRMED_STRUCTURE_BREAK");
  });
  test(`${direction}: stale opposite move does not veto fresh aligned live direction`, () => {
    const input = fixture(direction);
    Object.assign(input.activeMove, { state: opposite, stale: true });
    const r = check(input, true, "ALIGNED_WITH_FRESH_LIVE_10M");
    assert.equal(r.marketEvidence.activeMove, null);
    assert.equal(r.marketEvidence.activeMoveUnavailable, "UNHEALTHY_OR_STALE");
  });
  test(`${direction}: stale active move cannot confirm a trade with unavailable 10m`, () => {
    const input = fixture(direction);
    input.activeMove.stale = true;
    input.liveTenMinute = null;
    check(input, false, "WAIT_FOR_FRESH_DIRECTION_EVIDENCE");
  });
  test(`${direction}: no running move, fresh 10m supports the trade`, () => {
    const input = fixture(direction);
    Object.assign(input.activeMove, { state: "NONE", phase: "NEGOTIATING" });
    input.liveTenMinute.state = "IMPULSE";
    check(input, true, "ALIGNED_WITH_FRESH_LIVE_10M");
  });
  test(`${direction}: non-running parent never positively confirms by itself`, () => {
    const input = fixture(direction);
    input.activeMove.phase = "STALLED_IN_RANGE";
    input.liveTenMinute.state = "RANGE"; // retains same direction in card
    check(input, false, "WAIT_FOR_FRESH_DIRECTION_EVIDENCE");
  });
  test(`${direction}: safety denial cannot be resurrected by aligned evidence or a prior GO`, () => {
    const input = fixture(direction);
    input.safety.clear = false;
    input.priorPermission = { allowed: true, locked: true };
    check(input, false, "EXISTING_SAFETY_NOT_CLEAR");
  });
}

test("waiting or ineligible E3 is never upgraded", () => {
  for (const patch of [{ go: false }, { entryOk: false }, { direction: "WAIT" }, { go: "true" }]) {
    const input = fixture();
    Object.assign(input.engine3, patch);
    check(input, false, "ENGINE3_NO_ELIGIBLE_GO");
  }
});
test("unconfirmed volume blocks, even with matching direction", () => {
  const input = fixture();
  input.engine4.confirmed = false;
  check(input, false, "ENGINE4_NO_CONFIRMED_SIDE");
});
test("opposite E4 is not converted into a trade", () => {
  const input = fixture();
  input.engine4.direction = "SHORT";
  check(input, false, "ENGINE3_ENGINE4_DIRECTION_MISMATCH");
});
test("every E3/E4/safety receipt must exist", () => {
  for (const name of ["engine3", "engine4", "safety"]) {
    const input = fixture();
    delete input[name];
    check(input, false, `${name.toUpperCase()}_MISSING`);
  }
});
test("full candidate/zone/visit/contract/strategy match for each qualifying input", () => {
  for (const name of ["engine3", "engine4", "safety"]) {
    for (const field of Object.keys(identity)) {
      const input = fixture();
      input[name].identity[field] = "OTHER";
      check(input, false, `${name.toUpperCase()}_IDENTITY`);
    }
  }
});
test("future publication, expired and invalid clocks never qualify", () => {
  for (const name of ["engine3", "engine4", "safety"]) {
    for (const [patch, suffix] of [
      [{ publishedAtMs: NOW + 1 }, "CLOCK"],
      [{ validUntilMs: NOW - 1 }, "EXPIRED"],
      [{ publishedAtMs: "999990" }, "CLOCK"],
      [{ validUntilMs: Infinity }, "CLOCK"],
      [{ validUntilMs: NOW - 100 }, "CLOCK"],
    ]) {
      const input = fixture();
      Object.assign(input[name], patch);
      check(input, false, `${name.toUpperCase()}_${suffix}`);
    }
  }
});
test("future or uncompleted E3/E4 evidence cannot qualify", () => {
  for (const name of ["engine3", "engine4"]) {
    for (const patch of [{ lastCompletedAtMs: NOW + 1 }, { completedEvidence: false }, { lastCompletedAtMs: null }]) {
      const input = fixture();
      Object.assign(input[name], patch);
      check(input, false, `${name.toUpperCase()}_UNCOMPLETED_OR_FUTURE_EVIDENCE`);
    }
  }
});
test("unhealthy, stale or unspecified health cannot qualify", () => {
  for (const name of ["engine3", "engine4", "safety"]) {
    for (const patch of [{ healthy: false }, { stale: true }, { stale: undefined }]) {
      const input = fixture();
      Object.assign(input[name], patch);
      check(input, false, `${name.toUpperCase()}_UNHEALTHY_OR_STALE`);
    }
  }
});
test("all current safety checks must explicitly pass", () => {
  const input = fixture();
  input.safety.validated = false;
  check(input, false, "EXISTING_SAFETY_NOT_CLEAR");
});
test("wrong E3 source cannot masquerade as the rebuild", () => {
  const input = fixture();
  input.engine3.source = "ENGINE3_NEXT_OLD";
  check(input, false, "ENGINE3_SOURCE");
});
test("wrong contract, future market evidence or v3 never supplies a veto or confirmation", () => {
  const patches = [
    { identity: { ...marketIdentity, contract: "ES_OTHER" } },
    { source: "ENGINE29_ACTIVE_MOVE_V3" },
    { publishedAtMs: NOW + 1 },
    { lastCompletedAtMs: NOW + 1 },
    { phase: "UNKNOWN" },
    { validUntilMs: NOW - 1 },
    { completedEvidence: false },
  ];
  for (const patch of patches) {
    const input = fixture();
    input.activeMove.state = "DOWN";
    Object.assign(input.activeMove, patch);
    const r = check(input, true, "ALIGNED_WITH_FRESH_LIVE_10M");
    assert.equal(r.marketEvidence.activeMove, null);
    input.liveTenMinute = null;
    check(input, false, "WAIT_FOR_FRESH_DIRECTION_EVIDENCE");
  }
});
test("a stale or future 10m receipt cannot supply fallback direction", () => {
  for (const patch of [
    { stale: true }, { publishedAtMs: NOW + 1 },
    { lastCompletedAtMs: NOW + 1 }, { validUntilMs: NOW - 1 },
    { identity: { ...marketIdentity, contract: "ES_OTHER" } },
    { source: SOURCES.engine3 }, { completedEvidence: false },
  ]) {
    const input = fixture();
    input.activeMove = null;
    Object.assign(input.liveTenMinute, patch);
    check(input, false, "WAIT_FOR_FRESH_DIRECTION_EVIDENCE");
  }
});
test("independent live 10m opposing the candidate with no running move stands down", () => {
  const input = fixture();
  input.activeMove = null;
  input.liveTenMinute.direction = "DOWN";
  check(input, false, "LIVE_10M_DIRECTION_DISAGREES");
});
test("range, consolidation, pullback, no move and unavailable aren't positive fallback confirmation", () => {
  for (const state of ["RANGE", "CONSOLIDATING", "PULLBACK", "NO_MOVE", "UNAVAILABLE"]) {
    const input = fixture();
    input.activeMove = null;
    input.liveTenMinute.state = state;
    check(input, false, "WAIT_FOR_FRESH_DIRECTION_EVIDENCE");
  }
});
test("a fresh aligned running move requires no extra 10m vote", () => {
  const input = fixture();
  input.liveTenMinute = null;
  check(input, true, "ALIGNED_WITH_RUNNING_ACTIVE_MOVE");
});
test("fresh running move denial cannot be superseded by an earlier GO or structure break", () => {
  const input = fixture();
  input.activeMove.state = "DOWN";
  input.engine3.structureBreak = { confirmed: true, direction: "LONG", completedAtMs: NOW - 20 };
  input.priorPermission = { allowed: true, locked: true };
  check(input, false, "OPPOSES_RUNNING_ACTIVE_MOVE");
});
test("invalid structural-break evidence doesn't qualify a fading reversal", () => {
  for (const structureBreak of [
    { confirmed: true, direction: "SHORT", completedAtMs: NOW - 20 },
    { confirmed: true, direction: "LONG", completedAtMs: NOW + 1 },
    { confirmed: false, direction: "LONG", completedAtMs: NOW - 20 },
    { confirmed: true, direction: "LONG", completedAtMs: null },
  ]) {
    const input = fixture();
    Object.assign(input.activeMove, { state: "DOWN", phase: "FADING" });
    input.engine3.structureBreak = structureBreak;
    check(input, false, "WAIT_FOR_ENGINE3_CONFIRMED_STRUCTURE_BREAK");
  }
});
test("ES Master score and previous permission cannot create or block an observation", () => {
  for (const score of [0, 50, 55, 61, 100]) {
    const input = fixture();
    input.esMaster = score;
    check(input, true, "ALIGNED_WITH_RUNNING_ACTIVE_MOVE");
    input.activeMove.state = "DOWN";
    check(input, false, "OPPOSES_RUNNING_ACTIVE_MOVE");
  }
});
test("unknown strategy or wrong identity fails closed", () => {
  for (const patch of [{ strategyId: "minor_swing@1h" }, { symbol: "NQ" }, { visitId: "" }, { contract: null }]) {
    const input = fixture();
    Object.assign(input.identity, patch);
    check(input, false, "STRATEGY_OR_IDENTITY_INVALID");
  }
});
test("malformed envelope or as-of fails closed", () => {
  for (const value of [null, [], {}, { ...fixture(), schema: "wrong" }, { ...fixture(), asOfMs: "1000000" }]) {
    check(value, false, "INPUT_SCHEMA_OR_CLOCK_INVALID");
  }
});
test("deterministic, no mutations, no official permission or order fields", () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const first = check(input, true);
  assert.deepEqual(first, check(input, true));
  assert.equal(JSON.stringify(input), before);
  assert.equal(Object.isFrozen(first), true);
});
