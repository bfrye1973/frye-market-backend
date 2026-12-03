// Sentinel #515 (comment 7360707037) HOLD: three protections dropped by the v7 live switch, now carried by
// the gate. Each test starts from a cycle where v7 + Engine 4 approve (Case 001 short 1, synthetic
// fixture, real snapshot shape) and sets ONE protection; the gate must not approve. Flag OFF stays
// byte-identical. SYNTHETIC fixtures only.
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import { buildEngine4V2Shadow } from "../logic/engine4/v2/buildEngine4V2Shadow.js";
import {
  ENGINE3_V7_LIVE_CONFIG as LIVE_CONFIG_DEFAULT, ENGINE3_V7_LIVE_FLAG, ENGINE3_V7_LIVE_PROVENANCE, buildEngine3V7LiveGateForCycle, selectEngine6PaperPermission,
} from "../logic/engine6/engine3V7LiveGate.js";

// These tests cover the legacy v2 stand-in Engine 4 check (still selectable with
// engine4Source: "v2_stand_in"). The live default is now Engine 4 v8: tests/engine4V8.test.js.
const ENGINE3_V7_LIVE_CONFIG = Object.freeze({ ...LIVE_CONFIG_DEFAULT, engine4Source: "v2_stand_in" });
const { az, M } = F;
const SID = "intraday_scalp@10m";
const ON = { [ENGINE3_V7_LIVE_FLAG]: "yes" };
const CAND = { candidateId: "C1", zoneId: "Z1", laneId: "minute", strategyId: SID, symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2" };

function case001() {
  const { t0, b1 } = F.case001();
  const i = (hh) => Math.round((az("2026-12-02", hh) - t0) / M);
  const r = F.walk({ b1, t0, from: i("05:50"), to: i("08:20"), zone: F.DEC2, v2: { nearestBelow: F.DEC2_NEXT_BELOW },
    extra: (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) /* R3: as live (B not known) */ }) });
  return { b1, outs: r.outs.map((o) => ({ ...o, health: { ok: true, warnings: o.warnings ?? [] } })) };
}
const confluenceAt = (rec, b5) => {
  const { k, hhmm, now, ...v7 } = rec;
  return { context: { reaction: { engine3V7: v7 }, volume: { engine4V2Shadow: buildEngine4V2Shadow({ bars5m: b5, evaluationTimeMs: now, direction: "NEUTRAL", candidateId: "C1", zoneId: "Z1" }) } } };
};
const gateAt = (rec, b5, cand = CAND) => buildEngine3V7LiveGateForCycle({ confluence: confluenceAt(rec, b5), bars5m: b5, evaluationTimeMs: rec.now, engine26LocationCandidate: cand, config: ENGINE3_V7_LIVE_CONFIG });
const base = () => ({ active: true, mode: "PAPER_ONLY", laneId: "minute", decision: "PAPER_STAND_DOWN", allowed: false, symbol: "ES", strategyId: SID,
  engine15FastLaneExcluded: true, targetPoints: 10, direction: "NONE", candidateId: "C1", zoneId: "Z1", blockers: ["ENGINE3_STRATEGY1_NOT_QUALIFIED"],
  strategy1Phase4Contract: { invalidation: { candidateInvalidated: false, locationInvalidated: false } }, realExecutionAllowed: false, executable: false });
const permit = (gate, cand = CAND, env = ON, b = base()) => selectEngine6PaperPermission({ env, built: b, confluence: { context: { reaction: { engine3V7LiveGate: gate } } }, engine26LocationCandidate: cand });

const { outs, b1 } = case001();
const b5 = F.to5m(b1);
const good = outs.find((o) => gateAt(o, b5).approved);

test("baseline: a Case 001 cycle where v7 + Engine 4 approve, with the adverse scan run and clean", () => {
  assert.ok(good, "an approving cycle exists");
  const g = gateAt(good, b5);
  assert.deepEqual(g.blockers, []);
  assert.equal(g.engine4.adverse.interim, true);
  assert.ok(g.engine4.adverse.scannedBars >= 2);
  assert.deepEqual(g.engine4.adverse.adverseBars, []);
  assert.equal(permit(g).allowed, true);
  assert.equal(ENGINE3_V7_LIVE_PROVENANCE.engine4AdverseVetoInterim, "INTERIM");
});

test("blocker 1: Engine 26 no longer authorizes Engine 3 (not authorizing / terminal) = no approval", () => {
  const rec = { ...good, location: { ...good.location, engine26Authorized: false } };
  const g = gateAt(rec, b5);
  assert.equal(g.approved, false);
  assert.ok(g.blockers.includes("ENGINE26_NOT_AUTHORIZING_ENGINE3"));
  const p = permit(g);
  assert.equal(p.allowed, false); assert.ok(p.blockers.includes("ENGINE26_NOT_AUTHORIZING_ENGINE3"));
  // Missing flag fails closed too.
  const { engine26Authorized, ...noFlag } = good.location;
  assert.ok(gateAt({ ...good, location: noFlag }, b5).blockers.includes("ENGINE26_NOT_AUTHORIZING_ENGINE3"));
});

test("blocker 2: identity: an old engine26.strategy1.v1 candidate, a wrong identitySetupKey or setupClass = no approval", () => {
  for (const [over, code] of [
    [{ candidateIdentityVersion: "engine26.strategy1.v1" }, "CANDIDATE_IDENTITY_VERSION_INCOMPATIBLE"],
    [{ candidateIdentityVersion: undefined }, "CANDIDATE_IDENTITY_VERSION_INCOMPATIBLE"],
    [{ identitySetupKey: "BREAKOUT_CONTINUATION" }, "IDENTITY_SETUP_KEY_MISMATCH"],
    [{ setupClass: "BREAKOUT_CONTINUATION" }, "SETUP_CLASS_MISMATCH"],
  ]) {
    const cand = { ...CAND, ...over };
    const g = gateAt(good, b5, cand);
    assert.equal(g.approved, false, code); assert.ok(g.blockers.includes(code), `${code}: ${g.blockers}`);
    assert.equal(permit(g, cand).allowed, false, code);
  }
  assert.ok(gateAt(good, b5, { ...CAND, candidateIdentityVersion: "engine26.strategy1.v2.1" }).approved, "a v2.x identity is compatible");
});

test("blocker 3 (INTERIM): Engine 4 v2 ADVERSE against v7's direction on a completed 5m bar since the call evidence = no approval", () => {
  // Make the 5m bar right after short 1's call evidence a heavy UP bar (against SHORT), then let the
  // next two bars be the supportive down pair Engine 4 needs.
  const evMs = Date.parse(good.call.evidenceBarCloseAt);
  const bars = b5.map((b) => ({ ...b }));
  const k = bars.findIndex((b) => b.time * 1000 === evMs);
  assert.ok(k >= 0, "the bar after the call evidence exists");
  bars[k] = { ...bars[k], open: bars[k].low + 0.25, close: bars[k].high - 0.25, volume: bars[k].volume * 6 };
  const later = outs.filter((o) => o.now > evMs + 5 * M && o.direction === "SHORT" && o.entryOk === "yes");
  const vetoed = later.map((o) => gateAt(o, bars)).filter((g) => g.engine4?.adverse?.adverseBars?.length);
  assert.ok(vetoed.length > 0, "the adverse bar is seen");
  for (const g of vetoed) {
    assert.equal(g.approved, false);
    assert.ok(g.blockers.includes("ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM"), String(g.blockers));
    assert.equal(permit(g).allowed, false);
  }
  // Read against v7's direction only: the same up bar is not adverse to a LONG.
  assert.ok(vetoed.every((g) => g.engine4.direction === "SHORT"));
  // No call evidence time = the scan cannot run = fail closed.
  const noEv = gateAt({ ...good, call: { ...good.call, evidenceBarCloseAt: null } }, b5);
  assert.ok(noEv.blockers.includes("ENGINE4_ADVERSE_SCAN_NO_CALL_EVIDENCE"));
  assert.equal(noEv.approved, false);
  // Bounded scan.
  assert.ok(ENGINE3_V7_LIVE_CONFIG.engine4AdverseMaxBars > 0);
});

test("flag OFF: Engine 6 permission is the same object whatever the new blockers say", () => {
  for (const g of [gateAt(good, b5), gateAt({ ...good, location: { ...good.location, engine26Authorized: false } }, b5), gateAt(good, b5, { ...CAND, candidateIdentityVersion: "engine26.strategy1.v1" })]) {
    const b = base();
    const snapshot = JSON.stringify(b);
    assert.equal(permit(g, CAND, {}, b), b);
    assert.equal(JSON.stringify(b), snapshot);
  }
});

// ---- Sentinel #518 review fixes (synthetic 5m bars; AZ = UTC-7) ----
import { evaluateEngine4V7LiveConfirm, evaluateEngine3V7LiveGate } from "../logic/engine6/engine3V7LiveGate.js";
const AZ10 = Date.parse("2026-11-05T17:00:00Z"); // 10:00 AZ
function fiveMinBars({ drop = [] } = {}) {
  const out = [];
  for (let i = -30; i < 0; i++) out.push({ time: AZ10 / 1000 + i * 300, open: 7000, high: 7001, low: 6999, close: 7000 + (i % 2 ? 0.25 : -0.25), volume: 100 });
  out.push({ time: AZ10 / 1000, open: 7000, high: 7000.5, low: 6990, close: 6990.5, volume: 300 });       // 10:00-10:05 heavy push DOWN into the zone
  out.push({ time: AZ10 / 1000 + 300, open: 6990.5, high: 6996.5, low: 6990, close: 6996, volume: 150 });  // 10:05 up
  out.push({ time: AZ10 / 1000 + 600, open: 6996, high: 7002.5, low: 6995.5, close: 7002, volume: 150 });  // 10:10 up
  return out.filter((b) => !drop.includes(b.time));
}
const confirmAt = (bars, evidenceAz, now = AZ10 + 15 * M + 30000) => evaluateEngine4V7LiveConfirm({
  engine4V2InProcess: buildEngine4V2Shadow({ bars5m: bars, evaluationTimeMs: now, direction: "NEUTRAL", candidateId: "C1", zoneId: "Z1" }),
  bars5m: bars, evaluationTimeMs: now, direction: "LONG", candidateId: "C1", zoneId: "Z1",
  v7Call: { evidenceBarCloseAt: new Date(evidenceAz).toISOString(), evidenceTf: "1m" } });

test("Sentinel #518 finding 1: evidence at 10:07 (not on a 5m boundary): the scan starts at the 10:05-10:10 bar containing it; the adverse 10:00-10:05 bar before it never vetoes", () => {
  const c = confirmAt(fiveMinBars(), AZ10 + 7 * M);
  assert.equal(c.adverse.firstBarStart, new Date(AZ10 + 5 * M).toISOString(), "the scan starts at the 10:05-10:10 bar, which contains 10:07");
  assert.equal(c.adverse.scannedBars, 2, "10:05 and 10:10 bars scanned");
  assert.deepEqual(c.adverse.adverseBars, []);
  assert.ok(!c.blockers.includes("ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM"), String(c.blockers));
  assert.equal(c.confirmed, true, String(c.blockers));
  // The bar containing the evidence close completes after the call, so adverse participation in it counts:
  // evidence at 10:03 puts the adverse 10:00-10:05 bar in the window and it vetoes.
  const inBar = confirmAt(fiveMinBars(), AZ10 + 3 * M);
  assert.equal(inBar.adverse.firstBarStart, new Date(AZ10).toISOString());
  assert.ok(inBar.blockers.includes("ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM"));
  // Evidence at 10:00 (on a boundary): the scan starts at the 09:55 bar ending at it, so 10:00-10:05 vetoes too.
  const v = confirmAt(fiveMinBars(), AZ10);
  assert.ok(v.blockers.includes("ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM"));
  assert.equal(v.confirmed, false);
});

test("Sentinel #518 finding 2: a missing 5m bar in the scan window = not verified: blocked + health warning", () => {
  const bars = fiveMinBars();
  // Evidence 09:50; drop the 09:55 bar (inside the window), keep the newest two so Engine 4 itself still confirms.
  const gap = fiveMinBars({ drop: [AZ10 / 1000 - 300] });
  const c = confirmAt(gap, AZ10 - 10 * M);
  assert.equal(c.adverse.missingBars, 1, JSON.stringify(c.adverse));
  assert.ok(c.blockers.includes("ENGINE4_ADVERSE_SCAN_INCOMPLETE"));
  assert.ok(c.healthWarnings.includes("ENGINE4_ADVERSE_SCAN_INCOMPLETE"));
  assert.equal(c.confirmed, false);
  const g = evaluateEngine3V7LiveGate({ v7: { ...good, health: { ok: true } }, engine4Confirm: { ...c, direction: good.direction }, engine26LocationCandidate: CAND, evaluationTimeMs: good.now });
  assert.ok(g.blockers.includes("ENGINE4_ADVERSE_SCAN_INCOMPLETE")); assert.ok(g.healthWarnings.includes("ENGINE4_ADVERSE_SCAN_INCOMPLETE"));
  assert.equal(g.approved, false);
  // Same window with no gap: verified.
  assert.equal(confirmAt(bars, AZ10 - 10 * M).adverse.missingBars, 0);
});
