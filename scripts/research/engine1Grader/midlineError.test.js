// Engine 1 Grader midline error tests. SYNTHETIC FIXTURES ONLY.
// Run: node --test scripts/research/engine1Grader/midlineError.test.js
import test from "node:test";
import assert from "node:assert/strict";
import {
  midlineError, fightPrice10m, fightPriceVolW, fightPriceZone, baselineOf, zoneRecord, canApplyMidlineChange,
  midlineChangeNotice, approachBuffer, SUGGESTION_STATUS,
} from "./midlineError.js";

// Zone 1000-1040 (width 40): midline 1020, band +-6, approach buffer max(6, 2) = 6.
const Z = { stableId: "E1Z-9001", low: 1000, high: 1040, mid: 1020 };
// 35-wide zone for the whole-zone tests: midline 1017.5.
const Z35 = { stableId: "E1Z-9035", low: 1000, high: 1035, mid: 1017.5 };
const BASE = { avgVolume: 100, atr14: 2 }; // prior-20-session baseline: touch = max(0.25, 0.2) = 0.25
const b10 = (close, extra = {}) => ({ time: 0, open: close + 1, high: close + 3, low: close - 3, close, volume: 100, closed: true, ...extra });
const b5 = (lo, hi, close, volume, extra = {}) => ({ time: 0, open: close, high: hi, low: lo, close, volume, closed: true, ...extra });

// A visit whose fight lands at `at`: held 10m closes at `at` and a heavy 5m pivot low at `at`.
const fightAt = (at, extra = {}) => ({
  approachSide: "ABOVE",
  baseline5m: BASE,
  bars10m: [b10(at), b10(at), b10(at), b10(at)],
  bars5m: [b5(at + 2, at + 5, at + 3, 120), b5(at, at + 3, at + 1, 300), b5(at + 1.5, at + 4, at + 3, 120)],
  ...extra,
});

test("Completed bars only: closed must be true", () => {
  const v = { approachSide: "ABOVE", bars10m: [b10(1021, { closed: undefined }), b10(1022, { closed: false })] };
  assert.equal(fightPrice10m(Z, v), null);
  assert.equal(fightPrice10m(Z, { approachSide: "ABOVE", bars10m: [b10(1021), b10(1021)] }).price, 1021);
});

test("Whole-zone: fight at +10 on a 35-wide zone over 4 visits -> UNCERTAIN + nudge suggested", () => {
  const r = midlineError(Z35, [fightAt(1027.5), fightAt(1027.5), fightAt(1027.5), fightAt(1027.5)]);
  assert.equal(r.perVisit[0].fightPriceZone, 1027.5);
  assert.equal(r.perVisit[0].errorZone, 10);
  assert.equal(r.perVisit[0].primary, "ZONE");
  assert.equal(r.perVisit[0].fightPrice10m, null); // outside the Engine 3 band (+-5.25): band measure sees nothing
  assert.equal(r.avgAbsError, 10);
  assert.equal(r.confidence, "UNCERTAIN");
  assert.ok(r.nudgeSuggestion);
  assert.equal(r.nudgeSuggestion.amberMid, 1027.5);
  assert.equal(r.nudgeSuggestion.status, "PENDING_OWNER_APPROVAL");
});

test("Whole-zone: fight at +2 over 4 visits -> CONFIRMED", () => {
  const r = midlineError(Z35, [fightAt(1019.5), fightAt(1019.5), fightAt(1019.5), fightAt(1019.5)]);
  assert.equal(r.perVisit[0].errorZone, 2);
  assert.equal(r.perVisit[0].error10m, 2);
  assert.equal(r.confidence, "CONFIRMED");
  assert.equal(r.nudgeSuggestion, null);
});

test("fightPriceZone: held 10m closes and heavy 5m turns anywhere inside the zone, weighted by relative volume", () => {
  const v = { approachSide: "ABOVE", baseline5m: BASE, baseline10m: { avgVolume: 200, medianVolume: 100 },
    bars10m: [b10(1030, { volume: 400 }), b10(1030.25), b10(1012), b10(1004, { volume: undefined }), b10(1050) /* outside */, b10(1049)],
    bars5m: [b5(1012, 1016, 1014, 100), b5(1008, 1012, 1010, 400), b5(1011, 1015, 1013, 90), b5(1009, 1013, 1012, 50), b5(1006, 1010, 1008, 50), b5(1009, 1012, 1011, 50)],
  };
  const f = fightPriceZone(Z, v);
  // 10m: 1030 held (next 1030.25), 1030.25 not held (next 1012), 1012 not held (next 1004), 1004 held? next 1050 >= 1003.5 yes.
  // 5m turns: pivot low 1008 (vol 400, relVol 4) counts; pivot low 1006 (vol 50, relVol 0.5) does not; highs at 1016 edge bar not a pivot.
  assert.equal(f.from10m, 2);
  assert.equal(f.from5m, 1);
  // Weights: 1030 -> 400/200 = 2; 1004 (no volume) -> median 100/200 = 0.5; 5m turn 1008 -> relVol 400/100 = 4.
  const expected = (1030 * 2 + 1004 * 0.5 + 1008 * 4) / 6.5;
  assert.equal(f.weights, "relative volume (10m and 5m baselines)");
  assert.ok(Math.abs(f.price - expected) < 1e-9, `${f.price} vs ${expected}`);
});

test("fightPrice10m (Engine 3 evidence): defended closes in the +-15% band that the next close holds; wicks ignored", () => {
  const v = { approachSide: "ABOVE", bars10m: [b10(1022), b10(1023), b10(1019.6), b10(1017), b10(1030), b10(1021, { closed: false }),
    { time: 0, open: 1022, high: 1022, low: 1001, close: 1022.5, closed: true }, b10(1024)] };
  // 1022 held (next 1023); 1023 not held (next 1019.6 < 1022.5); 1019.6 not held (next 1017);
  // 1017 below the midline on an approach from above; 1030 outside the band; the open bar is dropped;
  // 1022.5 held (next 1024, the long wick does not count); 1024 last bar (no next close).
  const f = fightPrice10m(Z, v);
  assert.equal(f.defendedCloses, 2);
  assert.equal(f.price, 1022.25);
  assert.equal(fightPrice10m(Z, { approachSide: "BELOW", bars10m: [b10(1017), b10(1017.25), b10(1018), b10(1018.25)] }).price, 1017.5);
});

test("fightPriceVolW (Engine 4 evidence): relVol >= 1 bars that CROSS or TURN at the midline; prior-session baseline", () => {
  const v = { baseline5m: { avgVolume: 100, atr14: 4 }, bars5m: [
    b5(1022, 1026, 1024, 300),       // 0: neither
    b5(1020.3, 1025, 1024, 300),     // 1: pivot low 1020.3, within the touch 0.4 -> TURN at -> used
    b5(1021, 1028, 1025, 300),       // 2: neither
    b5(1018, 1023, 1021, 300),       // 3: crosses 1020 -> used
    b5(1015, 1025, 1020, 50),        // 4: crosses but relVol 0.5 -> not used
    b5(1010, 1030, 1020, 900, { closed: false }), // not completed
  ] };
  const f = fightPriceVolW(Z, v);
  assert.equal(f.barsUsed, 2);
  assert.equal(f.crossed, 1);
  assert.equal(f.turnedAt, 1);
  assert.equal(f.touchPts, 0.4);
  assert.match(f.baseline, /baseline5m/);
  // No baseline and no per-bar relVol: fails closed (nothing is heavy).
  assert.equal(fightPriceVolW(Z, { bars5m: v.bars5m }), null);
  // Baseline from the prior 20 sessions' bars.
  const prior = Array.from({ length: 20 }, () => b5(1060, 1062, 1061, 100));
  assert.equal(baselineOf({ prior5m: prior }).avgVolume, 100);
});

test("Primary error is whole-zone only: no fight in the zone = NO_FIGHT (band measures never stand in)", () => {
  const noZone = { approachSide: "ABOVE", baseline5m: BASE, bars10m: [b10(1022)], bars5m: [b5(1015, 1021, 1018, 400)] };
  const r = midlineError(Z, [noZone]); // one 10m bar: no next close; one 5m bar: no pivot
  assert.equal(r.perVisit[0].errorZone, null);
  assert.equal(r.perVisit[0].errorVolW, -2); // Engine 4 evidence still reported
  assert.equal(r.perVisit[0].error, null);
  assert.equal(r.perVisit[0].primary, "NO_FIGHT");
  assert.equal(r.scoredVisits, 0);
});

test("Straight pass-through (closes 7014 -> 7008 -> 7002 -> 6996 on a 35-wide zone, 3 visits) = NO_FIGHT, stays NEW", () => {
  const Zp = { stableId: "E1Z-9100", low: 6990, high: 7025, mid: 7007.5 };
  const pass = () => ({ approachSide: "ABOVE", baseline5m: BASE, bars10m: [b10(7014), b10(7008), b10(7002), b10(6996)] });
  const r = midlineError(Zp, [pass(), pass(), pass()]);
  for (const v of r.perVisit) { assert.equal(v.primary, "NO_FIGHT"); assert.equal(v.fightPrice10m, null); assert.equal(v.fightPriceZone, null); }
  assert.equal(r.scoredVisits, 0);
  assert.equal(r.confidence, "NEW");
  assert.equal(r.nudgeSuggestion, null);
});

test("NEW: fewer than 3 scored visits", () => {
  assert.equal(midlineError(Z35, [fightAt(1019.5), fightAt(1019.5)]).confidence, "NEW");
});

test("No nudge with only 2 one-side visits, or with mixed sides", () => {
  assert.equal(midlineError(Z35, [fightAt(1027.5), fightAt(1027.5), fightAt(1017.5), fightAt(1018)]).nudgeSuggestion, null);
  assert.equal(midlineError(Z35, [fightAt(1027.5), fightAt(1027.5), fightAt(1027.5), fightAt(1007.5, { approachSide: "BELOW" }), fightAt(1007.5), fightAt(1007.5)]).nudgeSuggestion, null);
});

test("Nudge never while a trade is open (current tradeState input, not a visit flag)", () => {
  const visits = [fightAt(1027.5), fightAt(1027.5), fightAt(1027.5)];
  const r = midlineError(Z35, visits, { tradeState: { open: true } });
  assert.equal(r.nudgeSuggestion, null);
  assert.match(r.nudgeBlocked, /TRADE_OPEN/);
  // A stale per-visit flag does not block or unblock anything.
  assert.ok(midlineError(Z35, visits.map((v) => ({ ...v, tradeOpen: true })), { tradeState: { open: false } }).nudgeSuggestion);
});

test("Engine 18 POC and wall price are secondary evidence only", () => {
  const r = midlineError(Z35, [fightAt(1019.5, { engine18Poc: 1030, wallPrice: 1001 })]);
  assert.equal(r.perVisit[0].fightPriceZone, 1019.5);
  assert.deepEqual(r.perVisit[0].evidence, { engine18Poc: 1030, wallPrice: 1001 });
});

test("Zone record for Engine 26 / Engine 18", () => {
  const conf = midlineError(Z35, [fightAt(1019.5), fightAt(1019.5), fightAt(1019.5)]);
  assert.deepEqual(zoneRecord(Z35, conf), { zoneId: "E1Z-9035", midlineConfidence: "CONFIRMED", midlineErrorPts: 2, suggestedMidline: { price: null, status: "NONE" } });
  const nud = midlineError(Z35, [fightAt(1027.5), fightAt(1027.5), fightAt(1027.5)]);
  assert.deepEqual(zoneRecord(Z35, nud).suggestedMidline, { price: 1027.5, status: "SUGGESTED" });
  assert.equal(zoneRecord(Z35, nud, { status: "OWNER_APPROVED" }).suggestedMidline.status, "OWNER_APPROVED");
  assert.equal(zoneRecord(Z35, nud, { status: "OWNER_REJECTED" }).suggestedMidline.status, "OWNER_REJECTED");
  assert.deepEqual([...SUGGESTION_STATUS], ["NONE", "SUGGESTED", "OWNER_APPROVED", "OWNER_REJECTED"]);
});

test("Approved changes apply only between visits (outside zone + max(15% width, 2)), never with a trade open", () => {
  assert.equal(approachBuffer(Z), 6);
  assert.equal(approachBuffer({ low: 1000, high: 1010 }), 2);
  assert.equal(canApplyMidlineChange(Z, 1020).ok, false);
  assert.match(canApplyMidlineChange(Z, 1044).reason, /^VISIT/);
  assert.equal(canApplyMidlineChange(Z, 1046.5).ok, true);
  assert.equal(canApplyMidlineChange(Z, 993.5).ok, true);
  assert.equal(canApplyMidlineChange(Z, 1060, { tradeOpen: true }).ok, false);
  const n = midlineChangeNotice(Z, 1025.5, { at: "2026-12-05T00:00:00Z" });
  assert.equal(n.applyWhen, "OUTSIDE_ZONE");
  assert.deepEqual(n.notify, ["engine3", "engine4"]);
  assert.throws(() => midlineChangeNotice(Z, 1025.5, { approvedBy: "tuner" }), /owner/);
});

test("No buy/sell wording in outputs", () => {
  const r = JSON.stringify(midlineError(Z35, [fightAt(1027.5), fightAt(1027.5), fightAt(1027.5)]));
  assert.doesNotMatch(r, /\b(buy|sell|long|short)\b/i);
});
