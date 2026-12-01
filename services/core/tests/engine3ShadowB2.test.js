// Engine 3 SHADOW (Builder B2) tests: paths A/B/C, one ledger, one reducer,
// entry gates, owner directive Dec 1 (rules 1-6) and owner update 07:47.
// SYNTHETIC fixtures only (reconstructed shapes, made-up bars); no Replay
// snapshot and no licensed market data. Not backtest results.
import test from "node:test";
import assert from "node:assert/strict";

import { buildEngine3Shadow } from "../logic/engine3/v6/buildEngine3Shadow.js";
import { ENGINE3_SHADOW_CONFIG } from "../logic/engine3/v6/engine3ShadowConfig.js";
import { normalizeEngine18LocationContext } from "../logic/engine3/v6/engine3ShadowEngine18Location.js";
import { zoneGeometry } from "../logic/engine3/v6/trackEngine3ZoneEpisode.js";
import { findRepeatedDefense, normalizeCompletedBars } from "../logic/engine3/v6/buildEngine3ShadowEvidence.js";
import { lowerGrade, resolveEngine3ShadowEntry } from "../logic/engine3/v6/resolveEngine3ShadowEntry.js";
import { runEngine3ShadowCycle } from "../logic/engine3/v6/runEngine3ShadowCycle.js";
import {
  M, az, walk, candidate, handoff, to5m, series, quiet, idx,
  NOV30, nov30, DEC1, dec1Rejection, dec1Defense, dec1Top, NOV24, nov24, Z, sweepRearm, momentum,
  edgeHoldArrival, mirrorCase,
} from "./engine3ShadowB2.fixtures.js";

const atAz = (outs, day, hhmm) => outs.find((o) => o.now === az(day, hhmm) + 30000);
const deep = (o) => JSON.parse(JSON.stringify(o));

// ---------------------------------------------------------------- config
test("B2 config: one frozen config, paths enabled, owner-open values flagged and pre-registered", () => {
  const c = ENGINE3_SHADOW_CONFIG;
  assert.equal(c.version, "engine3.shadow.b2.v1");
  assert.equal(c.paths.recognitionEnabled, true);
  assert.equal(c.zone.approachTolerancePctOfWidth, 0.15); // owner-locked
  assert.equal(c.entry.shortMinTimeInZoneMs, 10 * 60 * 1000); // OWNER-OPEN default
  assert.equal(c.repeatedDefense.levelTolerancePts, 3);
  assert.equal(c.repeatedDefense.minTests, 3);
  assert.equal(c.repeatedDefense.windowMs, 24 * 3600 * 1000);
  assert.equal(c.repeatedDefense.recoveryBars5m, 2);
  for (const k of Object.keys(c)) if (c[k] && typeof c[k] === "object") assert.ok(Object.isFrozen(c[k]), k);
});

// ---------------------------------------------------------------- Nov 30 (04:00, 05:01, 05:04-05:22, 07:13-07:28)
const N30 = "2026-11-30";
let nov30Cache = null;
function nov30Run(withVolume = true) {
  if (withVolume && nov30Cache) return nov30Cache;
  const { t0, b1 } = nov30();
  // Engine 4 v2 shape: relVol of the latest completed 5m bar (start time in s).
  const e4 = (k, now) => ({ engine4Volume: { relVol: 1.3, completedBarTimeSec: Math.floor((now - 300000) / 300000) * 300, source: "TEST" } });
  const r = walk({ b1, t0, from: 1, to: idx(t0, N30, "07:34"), zone: NOV30, extra: withVolume ? e4 : null });
  if (withVolume) nov30Cache = r.outs;
  return r.outs;
}

test("Nov 30 04:00 (owner rule 1): 17.5 pts above the zone after a LONG visit = OUT_OF_ZONE, nothing to act on", () => {
  const outs = nov30Run();
  const before = outs.filter((o) => o.now < az(N30, "03:40") && o.entryEligible);
  assert.ok(before.some((o) => o.zoneLab.e3 === "LONG"), "the earlier visit produced a LONG");
  const o = atAz(outs, N30, "04:00");
  assert.equal(o.shadowState, "OUT_OF_ZONE");
  assert.equal(o.directionView.direction, "NEUTRAL");
  assert.equal(o.directionView.lastVisitDirection, "LONG"); // diagnostic only
  assert.equal(o.entryEligible, false);
  assert.equal(o.zoneLab.e3, "NEUTRAL");
  for (const x of outs.filter((y) => !y.episode.active)) {
    assert.equal(x.directionView.direction, "NEUTRAL", `${x.k}`);
    assert.equal(x.entryEligible, false);
  }
});

test("Nov 30 05:01 (fixture 4): SHORT 3 min after touching the top, top half = not eligible", () => {
  const o = atAz(nov30Run(), N30, "05:01");
  assert.equal(o.position.now.position, "TOP_HALF");
  assert.equal(o.entryEligible, false);
  assert.notEqual(o.zoneLab.e3, "SHORT");
  // Sentinel #7b: unconditional: the call IS a SHORT and every SHORT rule says no.
  assert.equal(o.directionView.direction, "SHORT");
  assert.ok(o.entryEligibleReasons.includes("NO_SHORT_ABOVE_MIDLINE_TOP_HALF"));
  assert.ok(o.entryEligibleReasons.includes("SHORT_NEEDS_MIN_TIME_IN_ZONE_OWNER_OPEN"));
  assert.ok(o.entryEligibleReasons.includes("SHORT_NEEDS_10M_CLOSE_BELOW_MIDLINE_HOLDING"));
});

test("Nov 30 05:04-05:22 (fixture 2, owner rule 5): midline pullback that held = path C LONG A++ before price leaves", () => {
  const outs = nov30Run();
  const win = outs.filter((o) => o.now > az(N30, "05:04") && o.now < az(N30, "05:23"));
  const first = win.find((o) => o.entryEligible);
  assert.ok(first, "an eligible call inside the window");
  assert.equal(first.zoneLab.e3, "LONG");
  assert.equal(first.pathTag, "C");
  assert.equal(first.pathSubtype, "MIDLINE");
  assert.equal(first.grade, "A++");
  assert.equal(first.zoneLab.grade, "A++");
  assert.equal(first.aPlusPlusVolume.confirmed, true);
  assert.ok(first.asOf <= NOV30.high, "inside the zone, before price leaves");
  // No SHORT eligible anywhere in the 04:55-05:30 story.
  for (const o of outs.filter((x) => x.now > az(N30, "04:55") && x.now < az(N30, "05:30"))) assert.notEqual(o.zoneLab.e3, "SHORT", `${o.k}`);
});

// Sentinel #7c: Engine 4 relVol varies by completed 5m bar, so the timing is tested.
function nov30Vol(highBarStartHhmm, { forming = false } = {}) {
  const { t0, b1 } = nov30();
  const hi = az(N30, highBarStartHhmm) / 1000;
  const e4 = (k, now) => {
    // Engine 4 v2 publishes the latest COMPLETED 5m bar (start time, s); `forming` feeds the forming bar instead.
    const start = Math.floor((now - (forming ? 0 : 300000)) / 300000) * 300;
    return { engine4Volume: { relVol: start === hi ? 1.3 : 0.6, completedBarTimeSec: start, source: "TEST" } };
  };
  return walk({ b1, t0, from: idx(t0, N30, "04:50"), to: idx(t0, N30, "05:23"), zone: NOV30, extra: e4 }).outs
    .filter((o) => o.now > az(N30, "05:04") && o.now < az(N30, "05:23") && o.entryEligible && o.pathSubtype === "MIDLINE");
}
test("owner rule 5 timing: A++ needs Engine 4 volume on a COMPLETED bar at/after the pivot; before the pivot or forming = A", () => {
  // Pivot (pullback low) is the 05:08 bar, inside the 05:05-05:10 5m bar.
  const onPivot = nov30Vol("05:05");
  assert.ok(onPivot.length > 0);
  for (const o of onPivot) assert.equal(o.grade, "A++", "high volume on the completed pivot bar, remembered");
  const after = nov30Vol("05:10");
  assert.equal(after[0].grade, "A", "first eligible minute: the 05:10-05:15 bar is not complete yet");
  assert.ok(after.some((o) => o.grade === "A++"), "A++ once that bar completes");
  for (const o of nov30Vol("05:00")) assert.equal(o.grade, "A", "volume before the pivot does not count");
  for (const o of nov30Vol("05:10", { forming: true })) {
    if (o.now < az(N30, "05:15")) assert.equal(o.grade, "A", "a forming bar never counts");
  }
  const none = nov30Run(false).find((o) => o.now > az(N30, "05:04") && o.now < az(N30, "05:23") && o.entryEligible);
  assert.equal(none.grade, "A");
  assert.equal(none.aPlusPlusVolume.confirmed, false);
});

test("Nov 30 07:13-07:28 (fixture 3): chop at the zone top = no call, direction stays NEUTRAL, no flip-flops", () => {
  const chop = nov30Run().filter((o) => o.now > az(N30, "07:13") && o.now < az(N30, "07:29"));
  assert.ok(chop.length >= 15);
  for (const o of chop) {
    assert.equal(o.entryEligible, false, `${o.k}`);
    assert.equal(o.zoneLab.e3, "NEUTRAL");
    assert.equal(o.directionView.direction, "NEUTRAL", `${o.k}`);
    assert.notEqual(o.conviction, "STRONG");
  }
});

// ---------------------------------------------------------------- Dec 1
const D1 = "2026-12-01";
test("Dec 1 ~07:20 (fixture 1): came down from above into the top, buyers in control = never SHORT-eligible in the top half", () => {
  const { t0, b1 } = dec1Top();
  const { outs } = walk({ b1, t0, from: 1, to: b1.length - 1, zone: DEC1 });
  const inZone = outs.filter((o) => o.episode.active);
  assert.ok(inZone.length > 10);
  for (const o of inZone) {
    assert.notEqual(o.zoneLab.e3, "SHORT", `${o.k}`);
    if (o.directionView.direction === "SHORT") assert.equal(o.entryEligible, false);
  }
  const late = inZone.filter((o) => o.directionView.observedControl1m === "BUYERS");
  assert.ok(late.length > 0, "buyers in control observed");
  for (const o of late) assert.notEqual(o.directionView.direction, "SHORT", `direction follows control at ${o.k}`);
});

test("Dec 1 07:00-08:30 directive case: WAIT while outside, then REJECTION / no LONG after the 7,400 sweep (Engine 26 watching SHORT)", () => {
  const { t0, b1 } = dec1Rejection();
  const cand = candidate(DEC1, { expectedReactionDirection: "SHORT" });
  const { outs } = walk({ b1, t0, from: idx(t0, D1, "06:50"), to: idx(t0, D1, "08:30"), zone: DEC1, cand });
  const band = DEC1.high + 0.15 * (DEC1.high - DEC1.low);
  for (const o of outs) {
    assert.notEqual(o.conviction, "STRONG");
    if (o.asOf !== null && o.asOf > band) {
      assert.equal(o.shadowState, "OUT_OF_ZONE", `${o.k} ${o.asOf}`);
      assert.equal(o.entryEligible, false);
      assert.equal(o.zoneLab.e3, "NEUTRAL");
    }
  }
  const at0733 = atAz(outs, D1, "07:33");
  assert.equal(at0733.asOf, 7381); // 2.5 above the zone: v5 said LONG STRONG here
  assert.equal(at0733.entryEligible, false);
  assert.notEqual(at0733.zoneLab.e3, "LONG");
  const after = outs.filter((o) => o.now > az(D1, "07:40"));
  for (const o of after) {
    assert.notEqual(o.zoneLab.e3, "LONG", `${o.k}`);
    assert.equal(o.edgeStory?.story, "FAILED_BREAKOUT_UP", `${o.k}`);
    assert.ok(["REJECTION", "WAIT", "MIXED"].includes(o.shadowState), `${o.k} ${o.shadowState}`);
  }
  assert.equal(atAz(outs, D1, "08:10").edgeStory.htfRejection.h1, true, "1h red rejection candle seen once completed");
});

let defenseCache = null;
function defenseRun() {
  if (defenseCache) return defenseCache;
  const { t0, b1 } = dec1Defense();
  const b5 = to5m(b1);
  const cand = candidate(DEC1, { expectedReactionDirection: "SHORT" });
  // Sentinel #7a: every minute from the start, like live.
  defenseCache = walk({ b1, b5, t0, from: 1, to: idx(t0, D1, "08:20"), zone: DEC1, cand }).outs;
  return defenseCache;
}
test("owner update 07:47 (C)+(A): multi-test defense at the zone top with an Engine 26 SHORT conflict = LONG grade B, eligible within tolerance", () => {
  const outs = defenseRun().filter((o) => o.now > az(D1, "07:00"));
  const elig = outs.filter((o) => o.entryEligible);
  assert.ok(elig.length > 0);
  const rd = elig.find((o) => o.currentPathSubtypes.includes("REPEATED_DEFENSE"));
  assert.ok(rd, "repeated defense evidence current on an eligible LONG");
  const c = rd.evidence.candidates.LONG.find((x) => x.subtype === "REPEATED_DEFENSE");
  assert.ok(c.metrics.tests >= 3);
  assert.ok(Math.abs(c.metrics.level - 7373.5) <= 3);
  for (const o of elig) {
    assert.equal(o.zoneLab.e3, "LONG");
    assert.equal(o.grade, "B");
    assert.ok(o.gradeConflicts.includes("ENGINE26_WATCH_SIDE_OPPOSITE"));
    assert.ok(o.asOf > DEC1.high && o.asOf <= DEC1.high + 0.15 * (DEC1.high - DEC1.low), "within the 15% tolerance");
    // Sentinel #1: the exemption's evidence is from THIS evaluation.
    assert.ok(["RETEST", "EDGE_HOLD", "REPEATED_DEFENSE"].includes(o.pathSubtype));
    assert.ok(o.currentPathSubtypes.includes(o.pathSubtype), `${o.k} stale ${o.pathSubtype}`);
  }
  // Inside the zone the clean grade is A; the Engine 26 conflict lowers it to B.
  const inside = defenseRun().find((o) => o.directionView.direction === "LONG" && o.position.now.position === "TOP_HALF");
  assert.equal(inside.gradeBeforeConflicts, "A");
  assert.equal(inside.grade, "B");
});

test("Sentinel #1 regression: a stale REPEATED_DEFENSE tag never unlocks the edge exception for a later path B call (07:43-07:44)", () => {
  const outs = defenseRun();
  for (const hhmm of ["07:43", "07:44"]) {
    const o = atAz(outs, D1, hhmm);
    assert.ok(o.asOf > DEC1.high, "price is in the band, above the zone");
    assert.equal(o.entryEligible, false, hhmm);
    assert.ok(!o.currentPathSubtypes.includes("REPEATED_DEFENSE"));
    assert.ok(o.entryEligibleReasons.includes("PRICE_OUTSIDE_ZONE_TOLERANCE_IS_TOUCH_ONLY"));
  }
  for (const o of outs) if (o.entryEligible && o.asOf > DEC1.high) assert.ok(o.currentPathSubtypes.includes(o.pathSubtype), `${o.k}`);
});

test("Sentinel #3b + #4 regression: price rallying up through the level is not a test; REPEATED_DEFENSE obeys §2C (unknown approach)", () => {
  const { t0, b1 } = dec1Defense({ fromInside: true });
  const outs = walk({ b1, b5: to5m(b1), t0, from: 1, to: idx(t0, D1, "08:00"), zone: DEC1 }).outs;
  const first = outs.find((o) => o.directionView.direction !== "NEUTRAL");
  assert.ok(first.now > az(D1, "03:00"), "needs the 3rd real dip (Dec 1 03:00), not the 12:25 arrival rally");
  assert.equal(first.pathSubtype, "REPEATED_DEFENSE");
  assert.equal(first.episode.approachSide, "UNKNOWN");
  const farBand = DEC1.high - 0.15 * (DEC1.high - DEC1.low);
  for (const o of outs) {
    if (o.directionView.direction === "LONG" && o.episode.approachSide !== "ABOVE" && o.asOf >= farBand) {
      assert.equal(o.entryEligible, false, `${o.k}`);
      assert.ok(o.entryEligibleReasons.includes("NO_LONG_INTO_TOP_OF_ZONE_FROM_BELOW"));
    }
  }
});

test("Sentinel #3a/#3b/#3c regression (unit): recovery bars must be complete; dips only from above; a close below the level resets", () => {
  const g = zoneGeometry(DEC1);
  const cfg = ENGINE3_SHADOW_CONFIG.repeatedDefense;
  const t0 = az(D1, "00:00");
  const bar = (i, o, h, l, c) => ({ startMs: t0 + i * 300000, closeTimeMs: t0 + (i + 1) * 300000, open: o, high: h, low: l, close: c });
  const up = (i) => bar(i, 7377, 7378, 7376, 7377.5);
  const dip = (i) => bar(i, 7376, 7377, 7372, 7375.5);
  const rec = (i) => bar(i, 7375.5, 7378, 7375, 7377.5);
  const seq = [up(0), dip(1), rec(2), rec(3), up(4), dip(5), rec(6), rec(7), up(8), dip(9), rec(10), rec(11)];
  const now = seq.at(-1).closeTimeMs;
  assert.equal(findRepeatedDefense(seq, g, now, cfg).tests.length, 3);
  // (a) the newest dip with 0 or 1 recovery bars does not count yet.
  assert.equal(findRepeatedDefense(seq.slice(0, 10), g, seq[9].closeTimeMs, cfg), null);
  assert.equal(findRepeatedDefense(seq.slice(0, 11), g, seq[10].closeTimeMs, cfg), null);
  // (b) a rally from below through the level is not a test.
  // bar 1 trades through the level band (low 7371 within 3 pts) on the way UP from below: old code counted it.
  const fromBelow = [bar(0, 7368, 7371, 7367.5, 7370.5), bar(1, 7370.5, 7377, 7371, 7376), rec(2), rec(3), ...seq.slice(4)];
  assert.equal(findRepeatedDefense(fromBelow, g, now, cfg), null);
  // (c) a completed 5m close below the level (failed defense) resets the count.
  const failed = [...seq.slice(0, 8), bar(8, 7376, 7377, 7369, 7371), ...seq.slice(8)];
  const f = findRepeatedDefense(failed.map((b, i) => ({ ...b, startMs: t0 + i * 300000, closeTimeMs: t0 + (i + 1) * 300000 })), g, t0 + failed.length * 300000, cfg);
  assert.equal(f, null);
});

test("Sentinel #2 regression: the arrival 5m bar (opened before the visit) is never a held retest; a later in-visit retest is", () => {
  const { t0, b1 } = edgeHoldArrival();
  const outs = walk({ b1, t0, from: 78, to: b1.length - 1, zone: DEC1 }).outs;
  const visitStart = az(D1, "07:22");
  for (const o of outs.filter((x) => x.now < az(D1, "07:35"))) {
    assert.ok(!(o.evidence?.candidates?.LONG ?? []).some((c) => c.subtype === "EDGE_HOLD"), `${o.k}`);
    assert.equal(o.entryEligible, false, `${o.k}`);
  }
  const hold = outs.find((o) => o.entryEligible);
  assert.ok(hold && hold.now >= az(D1, "07:35"));
  assert.equal(hold.pathSubtype, "EDGE_HOLD");
  assert.equal(Date.parse(hold.episode.startedAt), visitStart);
  // 30m buckets must lie entirely inside the visit: none here (visit started 07:22).
  for (const o of outs) for (const c of o.evidence?.candidates?.LONG ?? []) if (c.subtype === "EDGE_HOLD") assert.notEqual(c.metrics.timeframe, "30m");
});

test("repeated defense never counts Engine 18 DEFENDED tags or Engine 4 volume (Engine 3's own 5m price evidence only)", () => {
  const { t0, b1 } = dec1Defense();
  const now = az(D1, "07:50");
  const g = zoneGeometry(DEC1);
  const five = normalizeCompletedBars(to5m(b1), 300000, now, 300);
  const a = findRepeatedDefense(five, g, now, ENGINE3_SHADOW_CONFIG.repeatedDefense);
  assert.ok(a && a.tests.length >= 3);
  // Same bars, with Engine 18 / Engine 4 inputs supplied to the full shadow: identical evidence.
  const base = { engine26LocationCandidate: candidate(DEC1), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: to5m(b1), evaluationTimeMs: now + 30000 };
  const x = buildEngine3Shadow(base).output;
  const y = buildEngine3Shadow({
    ...base,
    engine4Volume: { relVol: 9, completedBarTimeSec: (now - 300000) / 1000 },
    engine18Record: { t: Math.floor(now / 1000), lines: [{ id: "L", price: 7373, side: "BUY", vote: "DEFENDED", warnings: [] }] },
  }).output;
  assert.deepEqual(x.evidence.ledger, y.evidence.ledger);
  assert.ok(!y.evidence.ledger.some((f) => /ENGINE18|ENGINE4|VOLUME/.test(f.family)));
});

// ---------------------------------------------------------------- Nov 24
test("Nov 24 (fixture 5): flush, back near midline, rally (LONG inside); break-retest LONG eligible at the retest, never 12 pts above", () => {
  const { t0, b1 } = nov24();
  const { outs } = walk({ b1, t0, from: 30, to: b1.length - 1, zone: NOV24 });
  const insideLong = outs.find((o) => o.entryEligible && o.zoneLab.e3 === "LONG" && o.asOf <= NOV24.high);
  assert.ok(insideLong, "LONG eligible inside the zone during the rally");
  assert.ok(insideLong.asOf >= NOV24.midline, "not below the midline");
  const twelve = outs.find((o) => o.asOf === 7222.75);
  assert.ok(twelve);
  assert.equal(twelve.entryEligible, false);
  const retest = outs.find((o) => o.entryEligible && o.pathSubtype === "RETEST");
  assert.ok(retest, "retest LONG");
  assert.equal(retest.zoneLab.e3, "LONG");
  assert.equal(retest.grade, "B");
  assert.ok(retest.asOf - NOV24.high <= 0.15 * (NOV24.high - NOV24.low));
  for (const o of outs) if (o.asOf !== null && o.asOf - NOV24.high > 0.15 * (NOV24.high - NOV24.low)) assert.equal(o.entryEligible, false);
});

// ---------------------------------------------------------------- sweep re-arm
function sweepRun(price) {
  const { t0, b1 } = sweepRearm();
  const wickK = 68;
  return walk({ b1, t0, from: 45, to: b1.length - 1, zone: Z, price: price ?? ((k) => (k === wickK ? 6997 : null)) }).outs;
}
test("fixture 6: far-edge sweep that closes back inside, then fresh control = RE-ARM in the same visit (B1 limit fixed)", () => {
  const outs = sweepRun();
  const wick = outs.find((o) => o.k === 68);
  assert.equal(wick.entryEligible, false);
  assert.ok(wick.entryEligibleReasons.includes("PRICE_BEYOND_FAR_EDGE_NOW"));
  const id = wick.episode.episodeId;
  const rearmed = outs.find((o) => o.k > 68 && o.directionView.direction === "LONG");
  assert.ok(rearmed);
  assert.equal(rearmed.pathSubtype, "SWEEP_REARM");
  assert.equal(rearmed.episode.episodeId, id, "same visit");
  assert.ok(Date.parse(rearmed.directionView.establishedAt) > Date.parse(rearmed.episode.lastFarEdgeBreachAt));
  const elig = outs.find((o) => o.entryEligible);
  assert.ok(elig, "eligible once price is back at/above the midline");
  assert.equal(elig.zoneLab.e3, "LONG");
  assert.ok(elig.asOf >= Z.midline);
  for (const o of outs.filter((x) => x.k >= 68 && x.k < rearmed.k)) assert.equal(o.entryEligible, false);
});

// ---------------------------------------------------------------- momentum
test("fixture 7: fast momentum through the zone = path B direction from >= 2 completed 1m bars, faster than two 5m bars", () => {
  const { t0, b1 } = momentum();
  const { outs } = walk({ b1, t0, from: 40, to: b1.length - 1, zone: Z });
  const first = outs.find((o) => o.directionView.direction !== "NEUTRAL");
  assert.equal(first.directionView.direction, "LONG");
  assert.equal(first.pathTag, "B");
  assert.ok(first.episode.completedBarsInVisitEvidence >= 3, "pivot + two directional bars, never one bar");
  assert.ok(first.episode.timeInEpisodeMs < 10 * M, "before two completed in-visit 5m bars");
  const elig = outs.filter((o) => o.entryEligible);
  assert.ok(elig.length > 0);
  for (const o of elig) assert.ok(o.asOf >= Z.midline && o.asOf < Z.high - 0.15 * 40, "only between midline and the top 15% (from below)");
  const top = outs.find((o) => o.asOf >= Z.high - 0.15 * 40 && o.directionView.direction === "LONG");
  assert.ok(top.entryEligibleReasons.includes("NO_LONG_INTO_TOP_OF_ZONE_FROM_BELOW"));
});

test("fixture 7 control: one exceptional bar then stall = no path B direction (never one-bar)", () => {
  const { t0, b1 } = momentum(true);
  const { outs } = walk({ b1, t0, from: 40, to: b1.length - 1, zone: Z });
  for (const o of outs) assert.notEqual(o.pathTag, "B", `${o.k}`);
});

// ---------------------------------------------------------------- owner rules 2 and 4
test("owner rule 3: re-entry starts a fresh episode clock; no direction on the first completed bar back", () => {
  const { t0, b1 } = momentum();
  const { outs } = walk({ b1, t0, from: 40, to: b1.length - 1, zone: Z });
  const firstActive = outs.find((o) => o.episode.active);
  assert.equal(firstActive.directionView.direction, "NEUTRAL");
  assert.ok(firstActive.episode.completedBarsInVisitEvidence <= 1);
  assert.ok(firstActive.episode.timeInEpisodeMs < 2 * M);
  const nov = nov30Run();
  const reentry = nov.find((o) => o.now > az(N30, "04:56") && o.episode.active);
  assert.equal(reentry.episode.visitNumber, 2);
  assert.equal(reentry.directionView.direction, "NEUTRAL");
});

test("owner rule 4: SHORT only after min time in zone AND below the midline holding; a top-edge poke is never enough", () => {
  // Mirror of the momentum case = fast SHORT from above through the zone.
  const { t0, b1 } = momentum();
  const m = b1.map((b) => ({ time: b.time, open: 2 * Z.midline - b.open, high: 2 * Z.midline - b.low, low: 2 * Z.midline - b.high, close: 2 * Z.midline - b.close }));
  const { outs } = walk({ b1: m, t0, from: 40, to: m.length - 1, zone: Z });
  assert.ok(outs.some((o) => o.directionView.direction === "SHORT"));
  for (const o of outs) assert.notEqual(o.zoneLab.e3, "SHORT", "fast move: no time in zone yet");
  assert.ok(outs.some((o) => o.entryEligibleReasons.includes("SHORT_NEEDS_MIN_TIME_IN_ZONE_OWNER_OPEN")));
});

test("symmetry: mirrored bars give mirrored directions; with owner rule 4 timing set to 0 eligibility mirrors too", () => {
  const cfg = { ...ENGINE3_SHADOW_CONFIG, entry: { ...ENGINE3_SHADOW_CONFIG.entry, shortRuleEnabled: false } };
  for (const make of [() => momentum(), () => sweepRearm()]) {
    const { t0, b1 } = make();
    const m = b1.map((b) => ({ time: b.time, open: 2 * Z.midline - b.open, high: 2 * Z.midline - b.low, low: 2 * Z.midline - b.high, close: 2 * Z.midline - b.close }));
    const a = walk({ b1, t0, from: 40, to: b1.length - 1, zone: Z, config: cfg }).outs;
    const b = walk({ b1: m, t0, from: 40, to: m.length - 1, zone: Z, config: cfg }).outs;
    const flip = { LONG: "SHORT", SHORT: "LONG", NEUTRAL: "NEUTRAL" };
    for (let i = 0; i < a.length; i++) {
      assert.equal(b[i].directionView.direction, flip[a[i].directionView.direction], `k=${a[i].k}`);
      assert.equal(b[i].pathTag, a[i].pathTag, `k=${a[i].k}`);
      assert.equal(b[i].entryEligible, a[i].entryEligible, `k=${a[i].k}`);
    }
    assert.ok(a.some((o) => o.entryEligible));
  }
});

// ---------------------------------------------------------------- safety
test("Sentinel #7d symmetry: mirrored MIDLINE, EDGE_HOLD and REPEATED_DEFENSE cases give mirrored calls, paths and grades", () => {
  const cfg = { ...ENGINE3_SHADOW_CONFIG, entry: { ...ENGINE3_SHADOW_CONFIG.entry, shortRuleEnabled: false } };
  const flip = { LONG: "SHORT", SHORT: "LONG", NEUTRAL: "NEUTRAL" };
  const cases = [
    { name: "MIDLINE", make: nov30, zone: NOV30, from: (t0) => idx(t0, N30, "04:50"), to: (t0) => idx(t0, N30, "05:30"), want: "MIDLINE" },
    { name: "EDGE_HOLD", make: edgeHoldArrival, zone: DEC1, from: () => 78, to: (t0, b1) => b1.length - 1, want: "EDGE_HOLD" },
    { name: "REPEATED_DEFENSE", make: () => dec1Defense(), zone: DEC1, from: () => 1, to: (t0) => idx(t0, D1, "08:00"), want: "REPEATED_DEFENSE", step: 60, minute: (t0) => idx(t0, D1, "07:00") },
  ];
  for (const c of cases) {
    const { t0, b1 } = c.make();
    const m = mirrorCase(b1, c.zone);
    const run = (bars, zone) => {
      if (!c.step) return walk({ b1: bars, t0, from: c.from(t0), to: c.to(t0, b1), zone, config: cfg }).outs;
      const warm = walk({ b1: bars, t0, from: c.from(t0), to: c.minute(t0), zone, config: cfg, step: c.step });
      return walk({ b1: bars, t0, from: c.minute(t0) + 1, to: c.to(t0, b1), zone, config: cfg, state: warm.state }).outs;
    };
    const a = run(b1, c.zone), b = run(m.b1, m.zone);
    for (let i = 0; i < a.length; i++) {
      assert.equal(b[i].directionView.direction, flip[a[i].directionView.direction], `${c.name} k=${a[i].k}`);
      assert.equal(b[i].pathSubtype, a[i].pathSubtype, `${c.name} k=${a[i].k}`);
      assert.equal(b[i].entryEligible, a[i].entryEligible, `${c.name} k=${a[i].k}`);
      assert.equal(b[i].grade, a[i].grade, `${c.name} k=${a[i].k}`);
    }
    assert.ok(a.some((o) => o.currentPathSubtypes.includes(c.want)), `${c.name} case is not vacuous`);
  }
});

test("Sentinel #5 regression (unit): SHORT needs a COMPLETED 10m close below the midline inside the visit (owner §7.4 locked)", () => {
  const g = zoneGeometry(Z);
  const t0 = az("2026-11-02", "08:00");
  const mk = (closes) => closes.map((c, i) => ({ startMs: t0 + i * M, closeTimeMs: t0 + (i + 1) * M, open: c, high: c + 0.25, low: c - 0.25, close: c }));
  const ep = (n, price) => ({ active: true, startedAtMs: t0, timeInEpisodeMs: n * M + 30000, asOfPrice: price, priceInsideBandNow: true, farEdgeBreachNow: false, approachSide: "BELOW", positionNow: { position: "BOTTOM_HALF" }, lastFarEdgeBreachAtMs: null });
  const reducer = { direction: "SHORT", path: "A", subtype: "MATURE_5M_CONTROL", establishedAtMs: t0 + 60000, lastSupportCloseMs: t0 + 11 * M, currentSubtypes: ["MATURE_5M_CONTROL"] };
  const run = (closes, price) => resolveEngine3ShadowEntry({ authorized: true, ep: ep(closes.length, price), g, reducer, visit1m: mk(closes), evaluationTimeMs: t0 + closes.length * M + 30000 });
  // 12 min in the zone, last 2 completed 1m closes below the midline, but the 10m bar closed ABOVE it: blocked.
  const a = run([...Array(9).fill(7025), 7024, 7018, 7017], 7017);
  assert.ok(a.blockers.includes("SHORT_NEEDS_10M_CLOSE_BELOW_MIDLINE_HOLDING"));
  // The completed 08:00-08:10 bar closes below the midline: allowed.
  const b = run([...Array(8).fill(7025), 7019, 7018, 7017, 7016], 7016);
  assert.ok(!b.blockers.includes("SHORT_NEEDS_10M_CLOSE_BELOW_MIDLINE_HOLDING"), b.blockers.join(","));
  assert.equal(b.entryEligible, true);
  // Price back above the midline: blocked again.
  assert.ok(run([...Array(8).fill(7025), 7019, 7018, 7017, 7016], 7021).blockers.includes("SHORT_NEEDS_10M_CLOSE_BELOW_MIDLINE_HOLDING"));
  assert.equal(ENGINE3_SHADOW_CONFIG.htf.shortMidlineCloseTimeframeMs, 10 * M);
  assert.equal(ENGINE3_SHADOW_CONFIG.pathC.aPlusPlusMinRelVol, 1.0);
});

test("Sentinel #6 + #1 regression (unit): no LONG below the midline via the MIDLINE tag; exemptions need current evidence", () => {
  const g = zoneGeometry(Z);
  const t0 = az("2026-11-02", "08:00");
  const ep = (price, approachSide = "ABOVE") => ({ active: true, startedAtMs: t0, timeInEpisodeMs: 20 * M, asOfPrice: price, priceInsideBandNow: true, farEdgeBreachNow: false, approachSide, positionNow: { position: "MIDLINE_BAND" }, lastFarEdgeBreachAtMs: null });
  const r = (price, extra, approachSide) => resolveEngine3ShadowEntry({ authorized: true, ep: ep(price, approachSide), g,
    reducer: { direction: "LONG", path: "C", establishedAtMs: t0 + M, lastSupportCloseMs: t0 + 19 * M, ...extra }, evaluationTimeMs: t0 + 20 * M });
  assert.ok(r(7018, { subtype: "MIDLINE", currentSubtypes: ["MIDLINE"] }).blockers.includes("NO_LONG_BELOW_MIDLINE_BOTTOM_HALF"));
  assert.equal(r(7021, { subtype: "MIDLINE", currentSubtypes: ["MIDLINE"] }).entryEligible, true);
  // Edge exception only while the evidence is current.
  assert.equal(r(7043, { subtype: "EDGE_HOLD", currentSubtypes: ["EDGE_HOLD"] }).entryEligible, true);
  assert.ok(r(7043, { subtype: "EDGE_HOLD", currentSubtypes: [] }).blockers.includes("PRICE_OUTSIDE_ZONE_TOLERANCE_IS_TOUCH_ONLY"));
  assert.ok(r(7043, { subtype: "REPEATED_DEFENSE", currentSubtypes: ["MOMENTUM_1M"] }).blockers.includes("PRICE_OUTSIDE_ZONE_TOLERANCE_IS_TOUCH_ONLY"));
  // §2C applies to REPEATED_DEFENSE: unknown approach near the top is blocked.
  assert.ok(r(7036, { subtype: "REPEATED_DEFENSE", currentSubtypes: ["REPEATED_DEFENSE"] }, "UNKNOWN").blockers.includes("NO_LONG_INTO_TOP_OF_ZONE_FROM_BELOW"));
});

test("Sentinel #8 regression: the Engine 26 watch side is read from directionBias when the expected-direction fields are null (live shape)", () => {
  const { t0, b1 } = nov30();
  const cand = candidate(NOV30, { expectedReversalDirection: null, expectedReactionDirection: null, directionBias: "SHORT" });
  const outs = walk({ b1, t0, from: idx(t0, N30, "04:50"), to: idx(t0, N30, "05:20"), zone: NOV30, cand }).outs;
  const o = outs.find((x) => x.entryEligible && x.pathSubtype === "MIDLINE");
  assert.equal(o.engine26WatchSide, "SHORT");
  assert.equal(o.engine26WatchSideSource, "directionBias");
  assert.ok(o.gradeConflicts.includes("ENGINE26_WATCH_SIDE_OPPOSITE"));
  assert.equal(o.grade, "B", "A (no volume) lowered one step");
  const neutralFirst = walk({ b1, t0, from: idx(t0, N30, "05:15"), to: idx(t0, N30, "05:15"), zone: NOV30,
    cand: candidate(NOV30, { expectedReactionDirection: "NEUTRAL", tradeDirectionBias: "LONG" }) }).outs[0];
  assert.equal(neutralFirst.engine26WatchSide, "LONG");
  assert.equal(neutralFirst.engine26WatchSideSource, "tradeDirectionBias");
});

test("Sentinel #9 regression: no stored direction is published while Engine 26 has not authorized", () => {
  const { t0, b1 } = nov30();
  const { outs, state } = walk({ b1, t0, from: idx(t0, N30, "04:50"), to: idx(t0, N30, "05:15"), zone: NOV30 });
  assert.equal(outs.at(-1).directionView.direction, "LONG");
  const r = buildEngine3Shadow({
    engine26LocationCandidate: candidate(NOV30), engine26ReactionHandoff: handoff({ authorizeEngine3Evaluation: false }),
    bars1m: b1, bars5m: to5m(b1), evaluationTimeMs: outs.at(-1).now + 60000, priorState: state,
  }).output;
  assert.equal(r.engine26Authorized, false);
  assert.equal(r.directionView.direction, "NEUTRAL");
  assert.equal(r.entryEligible, false);
  assert.equal(r.zoneLab.e3, "NEUTRAL");
});

test("no lookahead: appending future bars never changes any output", () => {
  const { t0, b1 } = momentum();
  const future = series(t0 + b1.length * M, b1.at(-1).close, [6950, 6900, 7100, 7200, 6800]);
  const strip = (o) => { const x = deep(o); delete x.position; return x; };
  const a = walk({ b1, t0, from: 40, to: b1.length - 1, zone: Z }).outs;
  const b = walk({ b1: [...b1, ...future], t0, from: 40, to: b1.length - 1, zone: Z, b5: to5m(b1.concat(future)) }).outs;
  // Forming bar k is identical in both; future bars must not matter.
  for (let i = 0; i < a.length; i++) assert.deepEqual(strip(b[i]), strip(a[i]), `k=${a[i].k}`);
});

test("same unchanged candle: a second evaluation inside the same minute never confirms again", () => {
  const { t0, b1 } = momentum();
  const { outs, state } = walk({ b1, t0, from: 40, to: 45, zone: Z });
  const last = outs.at(-1);
  const again = buildEngine3Shadow({
    engine26LocationCandidate: candidate(Z), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: to5m(b1),
    evaluationTimeMs: last.now + 10000, priorState: state,
  });
  assert.equal(again.output.directionView.establishedNow, false);
  assert.ok(again.output.directionView.reducerReasonCodes.includes("NO_NEW_COMPLETED_BAR_NO_CHANGE"));
  assert.deepEqual(again.nextState.reducer.state.b2, { ...state.reducer.state.b2 });
  const dup = buildEngine3Shadow({ engine26LocationCandidate: candidate(Z), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: to5m(b1), evaluationTimeMs: last.now, priorState: state });
  assert.equal(dup.output.zoneLab.scoreable, false, "duplicate evaluation is not a new observation");
});

test("never throws: garbage inputs return a NEUTRAL, ineligible, unscoreable output", () => {
  const poisoned = [{ get time() { throw new Error("boom"); } }];
  for (const args of [null, {}, { bars1m: poisoned, evaluationTimeMs: Date.now() }, { evaluationTimeMs: "x" },
    { engine26LocationCandidate: { entryZone: { low: "a" } }, evaluationTimeMs: 1 }, { engine18Record: { t: "bad" }, evaluationTimeMs: 5, engine4Volume: { relVol: NaN } }]) {
    let r;
    assert.doesNotThrow(() => { r = buildEngine3Shadow(args); });
    assert.equal(r.output.entryEligible, false);
    assert.equal(r.output.zoneLab.e3, "NEUTRAL");
  }
  assert.doesNotThrow(() => normalizeEngine18LocationContext({ engine18Record: { t: 1, lines: "x" }, g: { low: 1 }, evaluationTimeMs: 2 }));
});

test("Engine 18 location: no in-process feed = unavailable (no network); future records rejected; defense-failing blocks, defended only lowers grade", () => {
  const g = zoneGeometry(DEC1);
  assert.equal(normalizeEngine18LocationContext({ engine18Record: null, g, evaluationTimeMs: 1e12 }).reason, "NOT_AVAILABLE_IN_PROCESS_TODO");
  const now = az(D1, "07:45");
  assert.equal(normalizeEngine18LocationContext({ engine18Record: { t: now / 1000 + 60 }, g, evaluationTimeMs: now }).reason, "FUTURE_RECORD_REJECTED_NO_LOOKAHEAD");
  const rec = { t: now / 1000 - 30, profile: { poc: 7352 }, lines: [
    { id: "S", price: 7400, side: "SELL", vote: "DEFENDED", warnings: [] },
    { id: "B", price: 7370, side: "BUY", vote: "DEFENDED", warnings: ["DEFENSE_FAILING"], defenseFailingAt: now / 1000 - 60 },
  ] };
  const e = normalizeEngine18LocationContext({ engine18Record: rec, g, evaluationTimeMs: now });
  assert.equal(e.countsAsEngine3Evidence, false);
  assert.equal(e.pocPosition, "MIDLINE_BAND");
  assert.deepEqual(e.defendedAgainst, { LONG: true, SHORT: false });
  assert.deepEqual(e.defenseFailing, { LONG: true, SHORT: false });
  assert.equal(lowerGrade("A++"), "A");
  assert.equal(lowerGrade("A"), "B");
  assert.equal(lowerGrade("B"), "B");
});

test("health (F7): an unhealthy cycle keeps the call but marks the Zone Lab row unscoreable", () => {
  const { t0, b1 } = momentum();
  const r = runEngine3ShadowCycle({
    args: { engine26LocationCandidate: candidate(Z), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: to5m(b1), evaluationTimeMs: t0 + 48 * M + 30000 },
    load: () => ({ found: false, reasonCode: "NO_STATE" }),
    save: () => ({ saved: false, reasonCode: "STATE_SAVE_FAILED" }),
    logger: () => {},
  });
  assert.equal(r.output.health.ok, false);
  assert.equal(r.output.zoneLab.scoreable, false);
  assert.equal(r.output.zoneLab.unscoreableReason, "SHADOW_HEALTH_NOT_OK");
  const ok = runEngine3ShadowCycle({
    args: { engine26LocationCandidate: candidate(Z), engine26ReactionHandoff: handoff(), bars1m: b1, bars5m: to5m(b1), evaluationTimeMs: t0 + 48 * M + 30000 },
    load: () => ({ found: false, reasonCode: "STATE_VERSION_CHANGED" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: () => {},
  });
  assert.equal(ok.output.health.ok, true, "a B1 state after the B2 deploy is a clean cold start");
  assert.equal(ok.output.zoneLab.scoreable, true);
});

test("guarantees: every B2 output is shadow, read-only, never STRONG", () => {
  for (const o of nov30Run()) {
    assert.equal(o.mode, "SHADOW_READ_ONLY");
    assert.equal(o.noPermissionCreated, true);
    assert.equal(o.noExecution, true);
    assert.equal(o.authoritativeDownstream, false);
    assert.equal(o.noEngine4Authority, true);
    assert.equal(o.noEngine6Authority, true);
    assert.notEqual(o.conviction, "STRONG");
    assert.ok(["OUT_OF_ZONE", "WAIT", "MIXED", "REJECTION", "LONG", "SHORT"].includes(o.shadowState));
    if (o.zoneLab.e3 !== "NEUTRAL") assert.equal(o.entryEligible, true);
  }
});
