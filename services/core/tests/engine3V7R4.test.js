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

// ---------------------------------------------------------------- Sentinel #549 fixes
import { decide } from "../logic/engine3/v7/decision.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";
import { heldBreakLong } from "../logic/engine3/v7/midlineR4.js";

test("Sentinel #549 F1: an old sweep / held break gives no fresh call: case C flat above the midline (never touching the top), engine started late at 08:40 = no R4 call, no entry OK; mirror too", () => {
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseC({ tail: 14 }), { from: "08:40", to: "09:10", mirror, ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      assert.ok(outs.some((o) => o.visit.active), lbl);
      assert.ok(outs.every((o) => o.entryOk === "no"), `${lbl}: ${tag(outs.filter((o) => o.entryOk === "yes"))}`);
      assert.ok(outs.every((o) => !["MIDLINE_10M_BREAK_HELD", "SWEEP_MIDLINE_HOLD"].includes(o.subtype)), lbl);
      assert.ok(outs.every((o) => !(o.evidence?.candidates?.[L(mirror)] ?? []).some((c) => ["MIDLINE_10M_BREAK_HELD", "SWEEP_MIDLINE_HOLD"].includes(c.subtype))), `${lbl}: no stale R4 candidate`);
    }
  }
  // Same fixture, live from 05:45: rule 7 still fires on time (the age limit is 3 completed 10m bars).
  const live = run(X.caseC({ tail: 14 }), { from: "05:45", to: "07:30" });
  assert.ok(live.some((o) => o.hhmm <= "06:50" && o.direction === "LONG" && o.entryOk === "yes"));
  assert.ok(between(live, "07:21", "07:30").every((o) => !(o.evidence.candidates.LONG ?? []).some((c) => c.subtype === "SWEEP_MIDLINE_HOLD")), "rule 7 candidate expires after 30 min");
});

const T = Date.parse("2026-11-03T15:00:00Z");
const gz = zoneGeometry({ low: 7000, high: 7040 });
const vis = { active: true, visitId: "V", startedAtMs: T - 60 * M, approachSide: "BELOW", bufferSide: "BELOW", barsInVisit: 30, firstBarBack: false, newBars: 1, newBarCloseMs: T };
const locz = (p) => ({ zone: gz, price: p, position: p > 7020 ? "TOP_HALF" : "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL", alarm: "AT_ZONE" });
const stepD = (prior, t, price, ev, bars5m = []) => decide({ prior, visit: { ...vis, newBarCloseMs: t }, location: locz(price), zone: { defense: {}, tests: [] }, evidence: ev, bars5m, bars10m: [], price, now: t + 30000 });
const evOf = (cands, extra = {}) => ({ candidates: { LONG: cands, SHORT: [] }, rule19: { LONG: null, SHORT: null }, blocks: {}, chop: { chop: false }, ...extra });

test("Sentinel #549 F2: after a held-break call is cancelled (rule 19 here), the SAME break never calls again, even with newer evidence; a NEW held break can", () => {
  const brk = (confirm, latest) => ({ direction: "LONG", path: "C", subtype: "MIDLINE_10M_BREAK_HELD", tf: "10m", level: "MIDLINE", anchor: 7020, facts: [{ id: `B|${confirm}` }],
    heldBreak: { breakCloseMs: confirm - 10 * M, confirmCloseMs: confirm }, latestEvidenceCloseMs: latest, earliestEvidenceCloseMs: confirm - 10 * M });
  const hb = (confirm) => ({ midline: { heldBreak: { LONG: { standing: true, confirmCloseMs: confirm }, SHORT: null } } });
  let r = stepD(null, T, 7024, evOf([brk(T, T)], hb(T)));
  r = stepD(r.state, T + M, 7025, evOf([brk(T, T)], hb(T)));
  assert.equal(r.direction, "LONG");
  r = stepD(r.state, T + 2 * M, 7024, evOf([brk(T, T)], { ...hb(T), rule19: { LONG: null, SHORT: { rejectionCloseMs: T + 2 * M } } }));
  assert.equal(r.direction, "NEUTRAL"); assert.ok(r.reasonCodes.includes("FAST_APPROACH_MIDLINE_REJECTION_RULE19"));
  for (let k = 3; k <= 8; k++) {
    r = stepD(r.state, T + k * M, 7025, evOf([brk(T, T + k * M)], hb(T))); // same break, evidence time pushed forward
    assert.equal(r.direction, "NEUTRAL", `k=${k}: ${r.why}`);
  }
  const Y = T + 20 * M;
  r = stepD(r.state, Y, 7026, evOf([brk(Y, Y)], hb(Y)));
  r = stepD(r.state, Y + M, 7026, evOf([brk(Y, Y)], hb(Y)));
  assert.equal(r.direction, "LONG", "a new held break calls");
});

test("Sentinel #549 F3: the siren guard applies only to calls made in / above the band (LONG turn), and a killed Engine 22 count brings the normal anchor cancel back", () => {
  const latch = { turn: "LONG", low: 7017.5, high: 7020.5, firstAtMs: T - 10 * M, lastAtMs: T };
  const cand = { direction: "LONG", path: "C", subtype: "EDGE_HOLD", tf: "5m", level: "TOP", anchor: 7012, facts: [{ id: "E" }], latestEvidenceCloseMs: T, earliestEvidenceCloseMs: T };
  const b5 = (closeMs, c) => ({ startMs: closeMs - 5 * M, closeTimeMs: closeMs, open: c + 1, high: c + 2, low: c - 1, close: c });
  const call = (price) => { let r = stepD(null, T, price, evOf([cand], { fibSirenLatch: latch })); return stepD(r.state, T + M, price, evOf([cand], { fibSirenLatch: latch })); };
  // Made BELOW the band floor (7,014.5): the band rule does not apply; its first 5m close (7,013.5, above the anchor) keeps it.
  let r = call(7010);
  assert.equal(r.direction, "LONG"); assert.equal(r.state.sirenAtCall, null);
  r = stepD(r.state, T + 5 * M, 7013.5, evOf([cand], { fibSirenLatch: latch }), [b5(T + 5 * M, 7013.5)]);
  assert.equal(r.direction, "LONG", r.why); assert.ok(!r.reasonCodes.includes("FIB_BAND_FLOOR_BROKEN_RULE20_R4"));
  // Made IN the band: the same close below the floor cancels by the band rule.
  r = call(7019);
  assert.ok(r.state.sirenAtCall);
  const f = stepD(r.state, T + 5 * M, 7013.5, evOf([cand], { fibSirenLatch: latch }), [b5(T + 5 * M, 7013.5)]);
  assert.equal(f.direction, "NEUTRAL"); assert.ok(f.reasonCodes.includes("FIB_BAND_FLOOR_BROKEN_RULE20_R4"));
  // Made in the band, close under the anchor but above the floor: kept ... unless Engine 22 killed the count.
  const under = [b5(T + 5 * M, 7016)];
  const anchorHi = { ...cand, anchor: 7018 };
  r = stepD(null, T, 7019, evOf([anchorHi], { fibSirenLatch: latch })); r = stepD(r.state, T + M, 7019, evOf([anchorHi], { fibSirenLatch: latch }));
  assert.equal(stepD(r.state, T + 5 * M, 7016, evOf([anchorHi], { fibSirenLatch: latch }), under).direction, "LONG");
  const k = stepD(r.state, T + 5 * M, 7016, evOf([anchorHi], { fibSirenLatch: null, fibSirenCleared: "ENGINE22_COUNT_KILLED" }), under);
  assert.equal(k.direction, "NEUTRAL"); assert.ok(k.reasonCodes.includes("REACTION_ANCHOR_BROKEN_RULE20"), k.why);
});

test("Sentinel #549 F3: case B1 with the Engine 22 count marked invalid before the poke: memory cleared, the anchor cancel returns", () => {
  const { t0, b1 } = X.caseB1();
  const i = (hh) => Math.round((az("2026-12-02", hh) - t0) / M);
  const kill = az("2026-12-02", "16:58");
  const outs = F.walk({ b1, t0, from: i("16:00"), to: i("17:10"), zone: X.ZR4, extra: (k, now) => { const e = X.fibB(now); if (now >= kill) e.engine22Fib.countInvalid = true; return e; } }).outs;
  const cut = outs.find((o) => o.reasonCodes.includes("REACTION_ANCHOR_BROKEN_RULE20"));
  assert.ok(cut && cut.hhmm >= "17:05" && cut.hhmm <= "17:06", tag(outs.filter((o) => o.hhmm >= "17:04")));
  assert.ok(!outs.some((o) => o.reasonCodes.includes("ANCHOR_BREAK_INSIDE_FIB_SIREN_BAND_KEPT_R4")));
});

test("Sentinel #549 F4: rule 1 'held' = the hold bar's 10m close is ALSO beyond the band; a close back inside the band is the defenders holding (no break)", () => {
  const g = zoneGeometry(X.ZR4), b = (s, c) => ({ startMs: s, closeTimeMs: s + 10 * M, open: c, high: c + 1, low: c - 1, close: c });
  const T0 = az("2026-12-03", "04:00");
  const tens = (hold) => [b(T0, MID - 5), b(T0 + 10 * M, MID + 3), b(T0 + 20 * M, hold)];
  assert.ok(heldBreakLong({ e10: tens(MID + 0.75), all10: tens(MID + 0.75), g, now: T0 + 31 * M }), "beyond the band = held");
  assert.equal(heldBreakLong({ e10: tens(MID + 0.25), all10: tens(MID + 0.25), g, now: T0 + 31 * M }), null, "inside the band = not held");
  assert.equal(heldBreakLong({ e10: tens(MID), all10: tens(MID), g, now: T0 + 31 * M }), null, "at the midline = not held");
  const outs = run(X.caseA({ holdClose: 7351.5 }), { from: "03:30", to: "05:05" });
  assert.ok(between(outs, "04:50", "05:05").every((o) => !o.evidence?.midline?.heldBreak?.SHORT && !(o.evidence?.candidates?.SHORT ?? []).some((c) => c.subtype === "MIDLINE_10M_BREAK_HELD")));
});

test("Sentinel #549 F5: a fib-band reclaim LONG ends at the first completed 5m close back inside the zone (before the band floor); mirror too", () => {
  for (const mirror of [false, true]) {
    for (const cfg of CAD) {
      const outs = run(X.caseB2({ failClose: 7377 }), { from: "16:00", to: "17:20", mirror, fib: true, ...cfg });
      const lbl = `${mirror ? "mirror " : ""}${JSON.stringify(cfg)}`;
      const go = outs.find((o) => o.direction === L(mirror) && o.subtype === "FIB_BAND_RECLAIM");
      // At the 4-min cadence the opposite call's cancel + the 2-cycle hold take until 17:16: the failed reclaim is
      // never published there (checked below); every other cadence publishes it and then cancels it.
      if (cfg.step === 4 && !go) { assert.ok(outs.filter((o) => o.hhmm >= "17:15").every((o) => !(isCall(o) && o.subtype === "FIB_BAND_RECLAIM")), lbl); continue; }
      assert.ok(go && go.hhmm <= "17:13", `${lbl}: ${tag(between(outs, "17:05", "17:14"))}`);
      const cut = outs.find((o) => o.reasonCodes.includes("FIB_BAND_RECLAIM_FAILED_R4"));
      assert.ok(cut && cut.hhmm >= "17:15" && cut.hhmm <= "17:18", `${lbl}: ${tag(outs.filter((o) => o.hhmm >= "17:14"))}`);
      assert.equal(cut.direction, "NEUTRAL");
      assert.ok(outs.filter((o) => o.now > cut.now).every((o) => !(o.direction === L(mirror) && o.subtype === "FIB_BAND_RECLAIM")), `${lbl}: no re-call from the failed reclaim`);
    }
  }
});

test("Sentinel #549 minor: the rule 3 chop reset applies only while its break stands", () => {
  const noAB = { ...C, evidence: { ...C.evidence, pathAMin5mBars: 999, momentumMinBodyToRange: 2, exceptional1mEnabled: false } };
  const outs = run(X.caseA({ backAcross: true }), { from: "03:30", to: "05:06", config: noAB });
  assert.equal(outs.find((o) => o.hhmm === "04:58").evidence.midline.chopResetAfterMs, az("2026-12-03", "04:50"));
  assert.ok(between(outs, "05:00", "05:06").filter((o) => o.visit.active).every((o) => o.evidence.midline.chopResetAfterMs === null));
});
