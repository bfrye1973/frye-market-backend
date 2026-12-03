// Engine 3 v7 R4 (owner midline rules, Dec 3; rules doc §4 / §10, OWNER-LOCKED). SYNTHETIC fixtures only
// (tests/engine3V7R4.fixtures.js: hand-made shapes of three misses; no Replay snapshot, no licensed bars).
//   A  Dec 3 04:50 SHORT: held 10m midline break; one 5m close above the midline must not cancel it (rules 1-3).
//   B  Dec 2 C-low LONG: anchor break inside the fib SIREN band (rule 4) and the fib-band reclaim GO (rule 5).
//   C  Dec 3 07:00 LONG: midline owner beats the top defense (rule 6); sweep -> midline hold -> 2nd candle (rule 7),
//      also when the visit started late.
// Every case runs every minute AND at production cadence (120-bar windows, 3-4 min), plus the mirror.
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R4.fixtures.js";
import { ENGINE3_V7_CONFIG as C, ENGINE3_V7_PROVENANCE, ENGINE3_V7_REVISION } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";

const { az, M } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const MID = X.ZR4.midline;
const CAD = [{}, { window: 120, step: 3, secs: 30 }, { window: 120, step: 3, secs: 50 }, { window: 120, step: 4, secs: 15 }];
const r4Off = (...keys) => ({ ...C, r4: { ...C.r4, ...Object.fromEntries(keys.map((k) => [k, false])) } });
const between = (outs, a, b) => outs.filter((o) => o.hhmm >= a && o.hhmm <= b);
const tag = (outs) => outs.slice(0, 4).map(F.brief).join(" | ");

function run(fixture, { from, to, mirror = false, fib = false, ...rest } = {}) {
  const { t0, b1 } = fixture;
  const day = new Date(t0 - 7 * 3600000).toISOString().slice(0, 10);
  const i = (hh) => Math.round((az(day, hh) - t0) / M);
  const bars = mirror ? F.mirrorBars(b1, MID) : b1;
  const extra = fib ? (k, now) => X.fibB(now, mirror) : null;
  return F.walk({ b1: bars, t0, from: i(from), to: i(to), zone: X.ZR4, extra, ...rest }).outs;
}
const S = (mirror) => (mirror ? "LONG" : "SHORT");
const L = (mirror) => (mirror ? "SHORT" : "LONG");

// ---------------------------------------------------------------- A (rules 1, 2, 3)
test("R4 A (Dec 3 04:50): the SHORT is kept through ONE 5m close 1.6 above the midline (10m closed below); the midline-chop count restarts after the held 10m break; mirror too", () => {
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseA(), { from: "03:30", to: "05:12", mirror, ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      const keep = between(outs, "04:52", "05:05");
      assert.ok(keep.length && keep.every((o) => o.direction === S(mirror)), `${lbl}: ${tag(keep.filter((o) => o.direction !== S(mirror)))}`);
      // The 04:50 5m bar closed beyond the midline band against the call: the rule 2 guard is what kept it.
      assert.ok(between(outs, "04:55", "05:00").some((o) => o.reasonCodes.includes("HELD_10M_BREAK_STANDS_10M_CANCEL_ONLY_R4")), lbl);
      const hb = keep.at(-1).evidence.midline.heldBreak[S(mirror)];
      assert.equal(hb.standing, true, lbl);
      assert.equal(hb.confirmCloseMs, az("2026-12-03", "04:50"), `${lbl}: the 04:40 bar holds the 04:30 break`);
      // Rule 3: 3 crosses (04:30, 04:50, 04:55) on main; after the reset only the 04:50 -> 04:55 cross counts.
      for (const o of between(outs, "05:00", "05:12").filter((x) => x.visit.active)) {
        assert.ok(o.evidence.midline.crosses5m < C.evidence.midlineChopCrosses5m, `${lbl} ${o.hhmm}: crosses ${o.evidence.midline.crosses5m}`);
        assert.equal(o.evidence.midline.chop5m, false);
        assert.equal(o.evidence.midline.chopResetAfterMs, az("2026-12-03", "04:50"));
        assert.ok(!o.entry.blockers.some((b) => b.code === "MIDLINE_CHOP_NO_ENTRY"), `${lbl} ${o.hhmm}`);
      }
      assert.ok(between(outs, "05:00", "05:06").some((o) => o.direction === S(mirror) && o.entryOk === "yes"), `${lbl}: entry OK on the drop`);
    }
  }
});

test("R4 A, miss reproduced with rules 1-3 off: one 5m close cancels the SHORT (rule 20) at 04:55 and midline chop then blocks the drop", () => {
  const outs = run(X.caseA(), { from: "03:30", to: "05:12", config: r4Off("midline10mBreakHeldEnabled", "heldBreakTenMinuteCancelOnly", "heldBreakResetsMidlineChop") });
  const cut = outs.find((o) => o.hhmm === "04:55");
  assert.equal(cut.direction, "NEUTRAL"); assert.ok(cut.reasonCodes.includes("CLOSE_BACK_ACROSS_MIDLINE_RULE20"), cut.reason);
  assert.ok(between(outs, "05:00", "05:12").every((o) => o.evidence.midline.chop5m === true && !isCall(o)), tag(between(outs, "05:00", "05:12")));
});

test("R4 rule 1 (§10.1) alone: with paths A/B switched off, the held 10m break itself gives the SHORT after the 04:40 bar holds (not before), zone bottom = first target; mirror too", () => {
  const noAB = { ...C, evidence: { ...C.evidence, pathAMin5mBars: 999, momentumMinBodyToRange: 2, exceptional1mEnabled: false } };
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseA(), { from: "03:30", to: "05:12", mirror, config: noAB, ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      assert.ok(outs.filter((o) => o.hhmm < "04:50").every((o) => o.direction !== S(mirror)), `${lbl}: before the hold bar closed`);
      const s = outs.find((o) => o.direction === S(mirror));
      assert.ok(s && s.hhmm >= "04:51" && s.hhmm <= (cfg.step ? "04:55" : "04:52"), `${lbl}: ${s && F.brief(s)}`);
      assert.equal(s.subtype, "MIDLINE_10M_BREAK_HELD", lbl); assert.equal(s.path, "C");
      assert.equal(s.firstTarget, mirror ? X.ZR4.high : X.ZR4.low, lbl);
      assert.equal(s.call.evidenceTf, "10m");
      assert.ok(between(outs, s.hhmm, "05:05").every((o) => o.direction === S(mirror)), `${lbl}: kept through the 5m close`);
    }
  }
});

test("R4 rule 2: once a held 10m break stands, a completed 10m close back across the midline band cancels the call (MIDLINE_10M_CLOSE_BACK_ACROSS_R4)", () => {
  const noAB = { ...C, evidence: { ...C.evidence, pathAMin5mBars: 999, momentumMinBodyToRange: 2, exceptional1mEnabled: false } };
  for (const mirror of [false, true]) {
    const outs = run(X.caseA({ backAcross: true }), { from: "03:30", to: "05:08", mirror, config: noAB });
    const s = outs.find((o) => o.direction === S(mirror));
    assert.ok(s && s.hhmm <= "04:54", F.brief(s ?? outs.at(-1)));
    // 04:55: the 5m close beyond the band does not cancel (rule 2) ...
    assert.ok(between(outs, "04:55", "04:59").every((o) => o.direction === S(mirror)), tag(between(outs, "04:55", "04:59")));
    // ... the 04:50 10m bar closing back above the band (05:00) does.
    const cut = outs.find((o) => o.hhmm === "05:00");
    assert.equal(cut.direction, "NEUTRAL", F.brief(cut));
    assert.ok(cut.reasonCodes.includes("MIDLINE_10M_CLOSE_BACK_ACROSS_R4"), cut.reason);
    assert.match(cut.reason, /10m close back across the midline band/);
  }
});

// ---------------------------------------------------------------- B (rules 4, 5)
test("R4 B rule 4 (Dec 2 C low): the LONG survives the anchor break while price is in the fib SIREN band and goes on to the reclaim (entry OK); mirror too", () => {
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseB1(), { from: "16:00", to: "17:20", mirror, fib: true, ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      assert.ok(between(outs, "16:45", "16:59").some((o) => o.direction === L(mirror)), `${lbl}: the edge-hold call exists before the poke`);
      const poke = between(outs, "17:00", "17:12");
      assert.ok(poke.every((o) => o.direction === L(mirror)), `${lbl}: ${tag(poke.filter((o) => o.direction !== L(mirror)))}`);
      assert.ok(outs.some((o) => o.reasonCodes.includes("ANCHOR_BREAK_INSIDE_FIB_SIREN_BAND_KEPT_R4")), lbl);
      assert.ok(outs.some((o) => o.fibSiren.state === "SIREN"), lbl);
      assert.ok(between(outs, "17:10", "17:16").some((o) => o.direction === L(mirror) && o.entryOk === "yes"), `${lbl}: entry OK after the reclaim`);
    }
  }
});

test("R4 B rule 4, controls: guard off = cancelled on the anchor at the poke (the live miss); a 5m close below the band floor still cancels", () => {
  const off = run(X.caseB1(), { from: "16:00", to: "17:12", fib: true, config: r4Off("fibSirenAnchorGuard", "fibBandReclaimEnabled") });
  const cut = off.find((o) => o.reasonCodes.includes("REACTION_ANCHOR_BROKEN_RULE20"));
  assert.ok(cut && cut.hhmm >= "17:05" && cut.hhmm <= "17:06", tag(off.filter((o) => o.hhmm >= "17:04")));
  for (const mirror of [false, true]) {
    const deep = run(X.caseB1({ pokeClose: 7373.5 }), { from: "16:00", to: "17:08", mirror, fib: true });
    const c = deep.find((o) => o.reasonCodes.includes("FIB_BAND_FLOOR_BROKEN_RULE20_R4"));
    assert.ok(c && c.hhmm >= "17:05" && c.hhmm <= "17:06", tag(deep.filter((o) => o.hhmm >= "17:04")));
    assert.equal(c.direction, "NEUTRAL"); assert.match(c.reason, /fib siren band (floor|ceiling) \(R4 rule 4\)/);
  }
});

test("R4 B rule 5: fib-band reclaim GO: after the siren was SIREN this visit, the 5m bar that dips into the band and closes back above the zone top is the LONG (entry OK); mirror too", () => {
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseB2(), { from: "16:00", to: "17:20", mirror, fib: true, ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      assert.ok(outs.filter((o) => o.hhmm < "17:05").every((o) => !(isCall(o) && o.subtype === "FIB_BAND_RECLAIM")), lbl);
      const go = outs.find((o) => o.direction === L(mirror) && o.subtype === "FIB_BAND_RECLAIM");
      assert.ok(go && go.hhmm >= "17:06" && go.hhmm <= (cfg.step === 4 ? "17:16" : cfg.step ? "17:13" : "17:08"), `${lbl}: ${go && F.brief(go)}`);
      assert.equal(go.entryOk, "yes", `${lbl}: ${go.reason}`);
      assert.equal(go.call.evidenceBarCloseAt, new Date(az("2026-12-02", "17:05")).toISOString(), lbl);
      // The siren is OFF by 17:05 (the band's 10m close went through it): "is or was SIREN in this visit" latches.
      assert.ok(outs.some((o) => o.hhmm < "17:05" && o.fibSiren.state === "SIREN"), lbl);
    }
  }
  // No fib feed = no siren = no reclaim path; switched off = no reclaim candidate.
  for (const [outs, why] of [[run(X.caseB2(), { from: "16:00", to: "17:20" }), "no Engine 22 fib"], [run(X.caseB2(), { from: "16:00", to: "17:20", fib: true, config: r4Off("fibBandReclaimEnabled") }), "switch off"]]) {
    assert.ok(outs.every((o) => !(o.evidence?.candidates?.LONG ?? []).some((c) => c.subtype === "FIB_BAND_RECLAIM")), why);
  }
});

// ---------------------------------------------------------------- C (rules 6, 7)
test("R4 C (Dec 3 07:00): LONG at the held midline pullback despite the SHORT_FORMING top siren (top = buyers' target), visit started late (05:45 / 06:25), every cadence; mirror too", () => {
  for (const mirror of [false, true]) {
    for (const from of ["05:45", "06:25"]) {
      for (const cfg of CAD) {
        const outs = run(X.caseC(), { from, to: "07:10", mirror, ...cfg });
        const lbl = `${mirror ? "mirror " : ""}from ${from} ${JSON.stringify(cfg)}`;
        const go = outs.find((o) => o.hhmm >= "06:30" && o.direction === L(mirror) && o.entryOk === "yes");
        assert.ok(go && go.hhmm <= "06:50", `${lbl}: ${tag(between(outs, "06:36", "06:50"))}`);
        // The sellers' (mirror: buyers') top defense shows as a siren but is never evidence while the midline is held.
        assert.ok(between(outs, "06:15", "06:50").some((o) => o.watch.state === `${S(mirror)}_FORMING` && o.watch.level === (mirror ? "BOTTOM" : "TOP")), lbl);
        for (const o of between(outs, "06:30", "07:10").filter((x) => x.visit.active)) {
          assert.ok(!o.reasonCodes.includes("CONFLICTING_EVIDENCE_NEUTRAL"), `${lbl} ${o.hhmm}: ${o.reason}`);
          if (o.evidence.midline.owner[L(mirror)]) {
            assert.ok(!o.evidence.candidates[S(mirror)].some((c) => c.level === (mirror ? "BOTTOM" : "TOP")), `${lbl} ${o.hhmm}: edge defense is not evidence`);
            if (o.watch.state === `${S(mirror)}_FORMING` && o.watch.level === (mirror ? "BOTTOM" : "TOP")) assert.equal(o.watch.targetOfMidlineOwner, mirror ? "SELLERS" : "BUYERS", `${lbl} ${o.hhmm}`);
          }
          assert.ok(!(o.direction === S(mirror) && o.subtype === "REPEATED_DEFENSE"), `${lbl} ${o.hhmm}: no call on the edge defense`);
        }
      }
    }
  }
});

test("R4 C rule 6 isolated (rule 1 off, visit from 05:48): the top defense is not a SHORT; with rules 6/7 off it is (the live miss shape)", () => {
  const base = { from: "05:48", to: "07:05" };
  const on = run(X.caseC(), { ...base, config: r4Off("midline10mBreakHeldEnabled") });
  assert.ok(on.every((o) => !(o.direction === "SHORT" && o.subtype === "REPEATED_DEFENSE")), tag(on.filter((o) => o.direction === "SHORT")));
  assert.ok(on.some((o) => o.evidence?.blocks?.SHORT?.farEdgeDefenseIsTarget === true), "the removal is published");
  assert.ok(on.some((o) => o.hhmm >= "06:40" && o.hhmm <= "06:50" && o.direction === "LONG" && o.entryOk === "yes"), tag(between(on, "06:40", "06:50")));
  const off = run(X.caseC(), { ...base, config: r4Off("midline10mBreakHeldEnabled", "midlineOwnerBeatsEdge", "sweepMidlineHoldEnabled") });
  assert.ok(off.some((o) => o.direction === "SHORT" && o.subtype === "REPEATED_DEFENSE"), "without rule 6 the top defense makes a SHORT");
});

test("R4 C rule 7 (§4): the sweep (05:00) before a late visit start (06:25) still gives SWEEP_MIDLINE_HOLD on the held pullback + the 2nd candle; never before the pullback; switch off = never", () => {
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseC(), { from: "06:25", to: "07:00", mirror, config: r4Off("midline10mBreakHeldEnabled"), ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      assert.ok(Date.parse(outs.find((o) => o.visit.active).visit.startedAt) > az("2026-12-03", "05:10"), `${lbl}: the visit started after the sweep`);
      const has = (o) => (o.evidence?.candidates?.[L(mirror)] ?? []).some((c) => c.subtype === "SWEEP_MIDLINE_HOLD");
      assert.ok(outs.filter((o) => o.hhmm < "06:40").every((o) => !has(o)), `${lbl}: not before the pullback + 1st trade candle closed`);
      const first = outs.find(has);
      assert.ok(first && first.hhmm >= "06:40" && first.hhmm <= "06:43", `${lbl}: ${first?.hhmm}`);
      const c = first.evidence.candidates[L(mirror)].find((x) => x.subtype === "SWEEP_MIDLINE_HOLD");
      assert.equal(c.path, "C"); assert.equal(c.level, "MIDLINE");
      assert.ok(outs.some((o) => o.hhmm <= "06:50" && o.direction === L(mirror) && o.entryOk === "yes"), lbl);
    }
  }
  const off = run(X.caseC(), { from: "06:25", to: "07:00", config: r4Off("midline10mBreakHeldEnabled", "sweepMidlineHoldEnabled") });
  assert.ok(off.every((o) => !(o.evidence?.candidates?.LONG ?? []).some((c) => c.subtype === "SWEEP_MIDLINE_HOLD")));
});

// ---------------------------------------------------------------- safety
test("R4: no lookahead (future bars change nothing), the record carries revision R4, and every R4 setting is labelled", () => {
  const { t0, b1 } = X.caseA();
  const now = az("2026-12-03", "04:56") + 30000;
  const args = (bars) => ({ engine26LocationCandidate: F.candidate(X.ZR4), engine26ReactionHandoff: F.handoff(), bars1m: bars, bars5m: F.to5m(bars), evaluationTimeMs: now });
  const full = buildEngine3V7(args(b1)).output, cut = buildEngine3V7(args(b1.filter((b) => b.time * 1000 < now))).output;
  assert.deepEqual({ ...full, evaluatedAt: 0 }, { ...cut, evaluatedAt: 0 });
  assert.equal(full.revision, ENGINE3_V7_REVISION); assert.equal(ENGINE3_V7_REVISION, "R4");
  for (const k of ["midline10mBreakHeldEnabled", "heldBreakTenMinuteCancelOnly", "heldBreakResetsMidlineChop", "fibSirenAnchorGuard", "fibBandReclaimEnabled", "midlineOwnerBeatsEdge", "sweepMidlineHoldEnabled", "sweepMidlineHoldCandles"]) {
    assert.equal(ENGINE3_V7_PROVENANCE[`r4.${k}`], "OWNER_LOCKED", k);
  }
  assert.ok(Object.isFrozen(C.r4));
  void t0;
});
