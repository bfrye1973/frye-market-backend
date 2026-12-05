// Engine 1 Grader midline error tests. SYNTHETIC FIXTURES ONLY.
// Run: node --test scripts/research/engine1Grader/midlineError.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  midlineError, fightPrice10m, fightPriceVolW, zoneRecord, canApplyMidlineChange, midlineChangeNotice, approachBuffer, SUGGESTION_STATUS,
} from "./midlineError.js";

// Zone 1000-1040 (width 40): midline 1020, band +-6 (0.15 x 40), approach buffer max(6, 2) = 6.
const Z = { stableId: "E1Z-9001", low: 1000, high: 1040, mid: 1020 };
const b10 = (close, extra = {}) => ({ time: 0, open: close + 1, high: close + 3, low: close - 3, close, ...extra });
// 5m bars: 14 quiet bars far from the midline set ATR and the volume baseline, then the test bars.
const quiet = Array.from({ length: 14 }, (_, k) => ({ time: k, open: 1060, high: 1062, low: 1058, close: 1060, volume: 100 }));
const b5 = (lo, hi, close, volume) => ({ time: 99, open: close, high: hi, low: lo, close, volume });
// A visit whose defended 10m closes and heavy 5m bars sit around `at`.
const visitAt = (at, extra = {}) => ({
  approachSide: "ABOVE",
  bars10m: [b10(at), b10(at + 0.5), b10(at - 0.5)],
  bars5m: [...quiet, b5(at - 1, at + 1, at, 400)],
  ...extra,
});

test("fightPrice10m: median of defended closed 10m closes inside the +-15% band (closes, not wicks)", () => {
  const v = { approachSide: "ABOVE", bars10m: [
    b10(1022), b10(1023), b10(1019.6), // defended: above the midline, or within 0.5 of it
    b10(1017),                          // below the midline by 3 on an approach from above: not held
    b10(1030),                          // outside the band (> 1026)
    b10(1021, { closed: false }),       // bar not closed
    { time: 0, open: 1022, high: 1022, low: 1001, close: 1022.5 }, // long wick: only the close counts
  ] };
  const f = fightPrice10m(Z, v);
  assert.equal(f.defendedCloses, 4);
  assert.equal(f.price, 1022.25);
  assert.equal(f.bandPts, 6);
  // From below, defended closes are at or below the midline.
  assert.equal(fightPrice10m(Z, { approachSide: "BELOW", bars10m: [b10(1017), b10(1018), b10(1022)] }).price, 1017.5);
  assert.equal(fightPrice10m(Z, { bars10m: [b10(1035)] }), null);
});

test("fightPriceVolW: completed 5m bars with relVol >= 1 that turn at or cross the midline, volume-weighted", () => {
  const v = { atr14_5m: 4, bars5m: [...quiet,
    b5(1018, 1023, 1021, 300),            // crosses 1020, relVol > 1 -> used
    b5(1020.2, 1026, 1024, 300),          // low within the touch (max(0.25, 0.1 x ATR 4) = 0.4) -> used
    b5(1021, 1028, 1025, 300),            // does not reach the midline -> not used
    b5(1015, 1025, 1020, 50),             // crosses but relVol < 1 -> not used
    { ...b5(1010, 1030, 1020, 900), closed: false }, // not completed -> not used
  ] };
  const f = fightPriceVolW(Z, v);
  assert.equal(f.barsUsed, 2);
  assert.equal(f.touchPts, 0.4);
  const tp1 = (1018 + 1023 + 1021) / 3, tp2 = (1020.2 + 1026 + 1024) / 3;
  assert.ok(Math.abs(f.price - (tp1 + tp2) / 2) < 1e-9);
});

test("Primary error = mean of both measures when both exist, else whichever exists", () => {
  const v = { approachSide: "ABOVE", bars10m: [b10(1022)], bars5m: [...quiet, b5(1015, 1021, 1018, 400)] }; // typical price 1018, crosses 1020
  const r = midlineError(Z, [v]);
  assert.equal(r.perVisit[0].error10m, 2);
  assert.equal(r.perVisit[0].errorVolW, -2);
  assert.equal(r.perVisit[0].error, 0);
  const only10 = midlineError(Z, [{ approachSide: "ABOVE", bars10m: [b10(1022)] }]);
  assert.equal(only10.perVisit[0].error, 2);
  assert.equal(only10.perVisit[0].fightPriceVolW, null);
});

test("NEW: fewer than 3 scored visits", () => {
  const r = midlineError(Z, [visitAt(1021), visitAt(1022)]);
  assert.equal(r.confidence, "NEW");
  assert.equal(r.nudgeSuggestion, null);
});

test("CONFIRMED: average <= 3 over >= 3 visits and both measures within 3", () => {
  const r = midlineError(Z, [visitAt(1021), visitAt(1019), visitAt(1022), visitAt(1020)]);
  assert.equal(r.confidence, "CONFIRMED");
  assert.ok(r.avgAbsError10m <= 3 && r.avgAbsErrorVolW <= 3);
  assert.equal(r.onTarget, true);
});

test("Not CONFIRMED when one measure is above 3 even if the mean is small", () => {
  // 10m defense at +4, volume-weighted at -4 -> mean 0, but each measure is 4 away.
  const v = () => ({ approachSide: "ABOVE", bars10m: [b10(1024)], bars5m: [...quiet, b5(1013, 1021, 1014, 400)] }); // typical 1016
  const r = midlineError(Z, [v(), v(), v()]);
  assert.equal(r.avgAbsError, 0);
  assert.equal(r.confidence, "UNCERTAIN");
  assert.match(r.confidenceReason, /a measure is above 3/);
});

test("UNCERTAIN: average error > 5 without a one-side pattern (no nudge)", () => {
  const Zw = { stableId: "E1Z-9002", low: 1000, high: 1080, mid: 1040 }; // band +-12
  const up = () => ({ approachSide: "ABOVE", bars10m: [b10(1048)] });
  const dn = () => ({ approachSide: "BELOW", bars10m: [b10(1032)] });
  const r = midlineError(Zw, [up(), dn(), up(), dn()]);
  assert.equal(r.avgAbsError, 8);
  assert.equal(r.sideBias, 0);
  assert.equal(r.confidence, "UNCERTAIN");
  assert.equal(r.nudgeSuggestion, null);
});

test("Nudge: defense on the same side by >= 5 on >= 3 visits -> SUGGESTED amber midline, pending the owner", () => {
  const r = midlineError(Z, [visitAt(1025.5), visitAt(1025.5), visitAt(1020), visitAt(1025.5)]);
  assert.equal(r.confidence, "UNCERTAIN");
  const n = r.nudgeSuggestion;
  assert.ok(n, JSON.stringify(r.perVisit.map((v) => v.error)));
  assert.equal(n.amberMid, 1025.5);
  assert.equal(n.status, "PENDING_OWNER_APPROVAL");
  assert.equal(n.enginesMayUse, false);
  assert.equal(n.applyWhen, "OUTSIDE_ZONE");
  assert.deepEqual(n.basedOnVisits, [0, 1, 3]);
  // Two one-side visits, or mixed sides: no nudge.
  assert.equal(midlineError(Z, [visitAt(1025.5), visitAt(1025.5), visitAt(1020)]).nudgeSuggestion, null);
});

test("Nudge never during an open trade", () => {
  const r = midlineError(Z, [visitAt(1025.5), visitAt(1025.5), visitAt(1025.5, { tradeOpen: true })]);
  assert.equal(r.nudgeSuggestion, null);
  assert.match(r.nudgeBlocked, /TRADE_OPEN/);
});

test("Engine 18 POC and wall price are secondary evidence only (they do not move the fight price)", () => {
  const r = midlineError(Z, [visitAt(1021, { engine18Poc: 1035, wallPrice: 1001 })]);
  assert.equal(r.perVisit[0].fightPrice10m, 1021);
  assert.deepEqual(r.perVisit[0].evidence, { engine18Poc: 1035, wallPrice: 1001 });
});

test("Zone record for Engine 26 / Engine 18: zoneId, midlineConfidence, midlineErrorPts, suggestedMidline", () => {
  const conf = midlineError(Z, [visitAt(1021), visitAt(1019), visitAt(1020)]);
  assert.deepEqual(zoneRecord(Z, conf), { zoneId: "E1Z-9001", midlineConfidence: "CONFIRMED", midlineErrorPts: conf.avgAbsError, suggestedMidline: { price: null, status: "NONE" } });
  const nud = midlineError(Z, [visitAt(1025.5), visitAt(1025.5), visitAt(1025.5)]);
  assert.deepEqual(zoneRecord(Z, nud).suggestedMidline, { price: 1025.5, status: "SUGGESTED" });
  assert.deepEqual(zoneRecord(Z, nud, { status: "OWNER_APPROVED" }).suggestedMidline, { price: 1025.5, status: "OWNER_APPROVED" });
  assert.equal(zoneRecord(Z, nud, { status: "OWNER_REJECTED" }).suggestedMidline.status, "OWNER_REJECTED");
  assert.deepEqual([...SUGGESTION_STATUS], ["NONE", "SUGGESTED", "OWNER_APPROVED", "OWNER_REJECTED"]);
});

test("Approved changes apply only between visits: price outside the zone + max(15% width, 2) buffer", () => {
  assert.equal(approachBuffer(Z), 6);
  assert.equal(approachBuffer({ low: 1000, high: 1010 }), 2);
  assert.equal(canApplyMidlineChange(Z, 1020).ok, false);
  assert.match(canApplyMidlineChange(Z, 1044).reason, /^VISIT/); // inside the buffer above the zone
  assert.equal(canApplyMidlineChange(Z, 1046.5).ok, true);
  assert.equal(canApplyMidlineChange(Z, 993.5).ok, true);
  assert.equal(canApplyMidlineChange(Z, 1060, { tradeOpen: true }).ok, false);
  const n = midlineChangeNotice(Z, 1025.5, { at: "2026-12-05T00:00:00Z" });
  assert.equal(n.applyWhen, "OUTSIDE_ZONE");
  assert.equal(n.approachBufferPts, 6);
  assert.deepEqual(n.notify, ["engine3", "engine4"]);
  assert.throws(() => midlineChangeNotice(Z, 1025.5, { approvedBy: "tuner" }), /owner/);
});

test("No buy/sell wording in outputs", () => {
  const r = JSON.stringify(midlineError(Z, [visitAt(1025.5), visitAt(1025.5), visitAt(1025.5)]));
  assert.doesNotMatch(r, /\b(buy|sell|long|short)\b/i);
});
