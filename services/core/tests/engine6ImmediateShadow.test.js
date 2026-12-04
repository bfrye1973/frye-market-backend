import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateEngine6ImmediateShadow,
  createEngine6ImmediateShadowCoordinator,
  observeEngine6ImmediateShadowFromStrategy,
} from "../logic/engine6/engine6ImmediateShadow.js";

const NOW = Date.parse("2026-12-03T20:00:30Z");
const iso = ms => new Date(ms).toISOString();
const candidate = (over = {}) => ({
  candidateId: "cand-A", zoneId: "zone-A", symbol: "ES",
  strategyId: "intraday_scalp@10m",
  setupClass: "NEGOTIATED_ZONE_ROTATION", identitySetupKey: "NEGOTIATED_ZONE_ROTATION",
  candidateIdentityVersion: "engine26.strategy1.v2",
  snapshotTime: iso(NOW - 1000), ...over,
});
const e3 = (over = {}) => ({
  ok: true, evaluatedAt: iso(NOW - 1000), direction: "LONG",
  location: { candidateId: "cand-A", zoneId: "zone-A" },
  ...over,
});
const e4 = (over = {}) => ({
  ok: true, evaluatedAt: iso(NOW - 1000), candidateId: "cand-A",
  zoneId: "zone-A", side: "BUYERS", ...over,
});
const base = (over = {}) => ({
  evaluatedAt: iso(NOW - 1000), candidateId: "cand-A", zoneId: "zone-A",
  symbol: "ES", strategyId: "intraday_scalp@10m",
  engine15FastLaneExcluded: true, targetPoints: 20,
  ...over,
});
const sample = (over = {}) => ({
  candidate: candidate(), engine3: e3(), engine4: e4(),
  basePermission: base(), evaluationTimeMs: NOW, ...over,
});

test("missing Engine4 cannot create an immediate approval", () => {
  const r = evaluateEngine6ImmediateShadow(sample({ engine4: null }));
  assert.equal(r.allowed, false);
  assert.equal(r.shadowOnly, true);
  assert.ok(r.blockers.includes("E6_EVENT_INPUT_MISSING"));
});

test("different candidate and zone fail closed", () => {
  const r = evaluateEngine6ImmediateShadow(sample({
    engine4: e4({ candidateId: "cand-B", zoneId: "zone-B" }),
  }));
  assert.equal(r.allowed, false);
  assert.ok(r.blockers.includes("E6_EVENT_ENGINE4_IDENTITY_MISMATCH"));
});

test("stale or future timestamps are never paired", () => {
  const stale = evaluateEngine6ImmediateShadow(sample({
    engine3: e3({ evaluatedAt: iso(NOW - 600000) }),
  }));
  assert.equal(stale.allowed, false);
  assert.ok(stale.blockers.some(x => x.includes("STALE_OR_FUTURE")));
  const future = evaluateEngine6ImmediateShadow(sample({
    engine4: e4({ evaluatedAt: iso(NOW + 30000) }),
  }));
  assert.equal(future.allowed, false);
});

test("terminal candidate does not qualify in shadow", () => {
  const r = evaluateEngine6ImmediateShadow(sample({
    candidate: candidate({ candidateInvalidated: true }),
  }));
  assert.equal(r.allowed, false);
  assert.ok(r.blockers.includes("E6_EVENT_TERMINAL_OR_INVALIDATED"));
});

test("E3/E4 alone cannot bypass missing base permission", () => {
  const r = evaluateEngine6ImmediateShadow(sample({ basePermission: null }));
  assert.equal(r.allowed, false);
});

test("same candidate events produce synchronous observation on fourth input", () => {
  const observations = [];
  const observed = createEngine6ImmediateShadowCoordinator({
    now: () => NOW,
    evaluate: o => ({
      shadowOnly: true, allowed: false, decision: "WAIT",
      candidateId: o.candidate.candidateId, zoneId: o.candidate.zoneId,
    }),
    onObservation: o => observations.push(o),
  });
  assert.equal(observed.publish({ type: "engine3", payload: e3() }).evaluated, false);
  assert.equal(observed.publish({ type: "engine4", payload: e4() }).evaluated, false);
  assert.equal(observed.publish({ type: "engine26", payload: candidate() }).evaluated, false);
  const fourth = observed.publish({ type: "basePermission", payload: base() });
  assert.equal(fourth.evaluated, true);
  assert.equal(observations.length, 1);
  assert.equal(observations[0].trigger, "basePermission");
  assert.equal(observations[0].shadowOnly, true);
});

test("duplicate and out-of-order publications cannot retrigger", () => {
  const events = [];
  const c = createEngine6ImmediateShadowCoordinator({
    now: () => NOW,
    evaluate: () => ({ allowed: false, shadowOnly: true }),
    onObservation: o => events.push(o),
  });
  for (const [type, payload] of [
    ["engine26", candidate()], ["basePermission", base()],
    ["engine3", e3()], ["engine4", e4()],
  ]) c.publish({ type, payload });
  assert.equal(events.length, 1);
  const repeated = c.publish({ type: "engine4", payload: e4() });
  assert.equal(repeated.accepted, false);
  assert.equal(repeated.reason, "DUPLICATE_OR_OUT_OF_ORDER");
  assert.equal(events.length, 1);
});

test("cross-candidate GO inputs are not joined", () => {
  const calls = [];
  const c = createEngine6ImmediateShadowCoordinator({
    now: () => NOW,
    evaluate: o => { calls.push(o); return { shadowOnly: true, allowed: false }; },
  });
  c.publish({ type: "engine26", payload: candidate() });
  c.publish({ type: "basePermission", payload: base() });
  c.publish({ type: "engine3", payload: e3() });
  c.publish({ type: "engine4", payload: e4({ candidateId: "cand-B" }) });
  assert.equal(calls.length, 0);
});

test("actual Engine6 v7+v8 evaluator WOULD_ALLOW only on full valid matching inputs (never authoritative)", () => {
  const clean = evaluateEngine6ImmediateShadow(sample({
    candidate: candidate({
      laneId: "minute", currentPrice: 7342.5,
      entryZoneMidline: 7344.75, authorizeEngine3Evaluation: true,
    }),
    engine3: e3({
      health: { ok: true }, entryOk: "yes", heldCycles: 2, grade: "A++",
      warnings: [], location: {
        candidateId: "cand-A", zoneId: "zone-A", priceInZoneOrBand: true,
        price: 7342.5, engine26Authorized: true,
      },
      visit: { visitId: "visit-1" }, call: { candidateId: "cand-A" },
    }),
    engine4: e4({
      health: { ok: true }, visitId: "visit-1",
      side: "BUYERS", state: "CONFIRMED", warnings: [],
    }),
    basePermission: base({
      laneId: "minute",
      strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } },
    }),
  }));
  assert.equal(clean.allowed, true, JSON.stringify(clean.blockers));
  assert.equal(clean.decision, "WOULD_ALLOW");
  assert.equal(clean.direction, "LONG");
  assert.equal(clean.shadowOnly, true);
});

test("real Strategy1 snapshot bridge reads E3 and E4 without mutating trading authority", () => {
  const originalPermission = {
    paper: base({
      laneId: "minute",
      strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } },
    }),
  };
  const originalOrder = { status: "WAITING_FOR_ENGINE6_PERMISSION", executable: false };
  const strategy = {
    engine26LocationCandidate: candidate({ laneId: "minute", currentPrice: 7342.5 }),
    confluence: { context: {
      reaction: { engine3V7: e3({
        health: { ok: true }, entryOk: "yes", heldCycles: 2, grade: "A++", warnings: [],
        location: { candidateId: "cand-A", zoneId: "zone-A",
          priceInZoneOrBand: true, price: 7342.5, engine26Authorized: true },
        visit: { visitId: "visit-1" }, call: { candidateId: "cand-A" },
      }) },
      volume: { engine4V8: e4({
        health: { ok: true }, visitId: "visit-1", state: "CONFIRMED", side: "BUYERS",
      }) },
    } },
    permission: originalPermission, engine8PaperOrder: originalOrder,
  };
  const before = structuredClone(strategy);
  const receipt = observeEngine6ImmediateShadowFromStrategy({strategy, nowMs: NOW});
  assert.equal(receipt.shadowOnly, true);
  assert.equal(receipt.decision, "WOULD_ALLOW", JSON.stringify(receipt.blockers));
  assert.equal(receipt.eventPublishersConnected, "BATCH_IN_PROCESS_ONLY");
  assert.deepEqual(strategy, before);
});

test("batch observer fails closed on missing upstream E4, without touching permission", () => {
  const strategy = {
    engine26LocationCandidate: candidate(),
    confluence: { context: { reaction: {engine3V7: e3()}, volume: {} } },
    permission: {paper: base()},
  };
  const before = structuredClone(strategy);
  const result = observeEngine6ImmediateShadowFromStrategy({strategy, nowMs: NOW});
  assert.equal(result.allowed, false);
  assert.equal(result.decision, "WAIT");
  assert.ok(result.missingInputs.includes("engine4"));
  assert.deepEqual(strategy, before);
});
