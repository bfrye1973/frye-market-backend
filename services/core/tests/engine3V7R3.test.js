// Engine 3 v7 R3 (SHADOW): owner rules of Dec 2 night (Project doc claude/ENGINE3_R3_QUEUE.md).
// 1. Momentum into an untested midline: allowed; the FIRST completed-bar rejection there = NEUTRAL; the
//    other side's repeated rejections flip it (R2 memory); a 10m close beyond the midline that holds keeps it.
// 2. A++ GO: Engine 22 Submicro corrective-wave end at / near the midline (published by then) + price rejected
//    there = A++ on the FIRST confirmed rejection; without it, repeated defense = A. Engine 22 never calls alone.
// SYNTHETIC fixtures only (the sanitized Dec 2 day shape from R2).
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R2.fixtures.js";
import * as R from "./engine3V7R1.fixtures.js";
import { decide, normalizeEngine22Submicro, isCorrectiveWaveEnd } from "../logic/engine3/v7/decision.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";

const { az, M } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const PROD = [{ step: 3, shift: 0, secs: 30 }, { step: 3, shift: 1, secs: 50 }, { step: 4, shift: 0, secs: 15 }, { step: 4, shift: 2, secs: 40 }, { step: 3, shift: 2, secs: 5 }];
const B_LIVE = (k, now) => ({ engine22Submicro: F.case001Engine22(now) });           // owner B 06:30 known at 06:40
const B_UNKNOWN = (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) }); // as live on Dec 2

function day(opts = {}) {
  const { shiftMin = 0, mirror = false, e22 = B_UNKNOWN, ...rest } = opts;
  const { t0, b1 } = X.dec2Day();
  const i = (hh) => Math.round((az("2026-12-02", hh) - t0) / M);
  const mid = X.DEC2.midline;
  const flip = (d) => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : d);
  const extra = !mirror ? e22 : (k, now) => { const e = e22(k, now).engine22Submicro;
    return { engine22Submicro: { ...e, waveDirection: flip(e.waveDirection), expectedNextDirection: flip(e.expectedNextDirection), waveEnd: e.waveEnd ? { ...e.waveEnd, price: 2 * mid - e.waveEnd.price } : null } }; };
  const v2 = mirror ? { nearestAbove: { zoneId: "Z9", low: 2 * mid - X.DEC2_NEXT_BELOW.high, high: 2 * mid - X.DEC2_NEXT_BELOW.low } } : { nearestBelow: X.DEC2_NEXT_BELOW };
  return F.walk({ b1: mirror ? F.mirrorBars(b1, mid) : b1, t0, from: i("05:00") + shiftMin, to: i("08:20"), zone: X.DEC2, v2, extra, ...rest }).outs;
}
const runs = (opts = {}) => [["1m full bars", day(opts)], ...PROD.map((p) => [`prod step ${p.step} shift ${p.shift}`, day({ window: 120, step: p.step, shiftMin: p.shift, secs: p.secs, ...opts })])];

test("R3 rule 1, Dec 2: the ~06:20 momentum LONG into the untested midline is allowed; the 06:30 bar's rejection at the midline = NEUTRAL at once; the sellers' rejections then give the SHORT by 07:01-07:10; no LONG again", () => {
  for (const [label, outs] of runs()) {
    const l = outs.find((o) => o.direction === "LONG");
    assert.ok(l && l.hhmm >= "06:20" && l.hhmm <= "06:39", `${label}: momentum LONG ${l?.hhmm}`);
    const cut = outs.find((o) => o.reasonCodes.includes("FIRST_MIDLINE_REJECTION_R3"));
    assert.ok(cut && cut.hhmm >= "06:40" && cut.hhmm <= "06:43", `${label}: NEUTRAL at the first rejection ${cut?.hhmm}`);
    assert.equal(cut.direction, "NEUTRAL"); assert.match(cut.reason, /untested midline \(R3 rule 1\)/);
    assert.ok(outs.filter((o) => o.now > cut.now).every((o) => o.direction !== "LONG"), `${label}: no LONG after the rejection`);
    const s = outs.find((o) => o.direction === "SHORT");
    assert.ok(s && s.hhmm >= "07:00" && s.hhmm <= "07:10", `${label}: SHORT ${s?.hhmm}`);
  }
});

test("R3 rule 2, Dec 2 with the owner's B (06:30, ~7,438) known live: A++ GO on the first confirmed rejection that holds (before the 3 defences), mirror too", () => {
  for (const mirror of [false, true]) {
    const D = mirror ? "LONG" : "SHORT";
    for (const [label, outs] of runs({ e22: B_LIVE, mirror })) {
      const go = outs.find((o) => o.direction === D);
      assert.ok(go && go.hhmm >= "06:41" && go.hhmm <= "06:59", `${label} ${D}: GO ${go?.hhmm}`);
      assert.equal(go.grade, "A++", label); assert.equal(go.subtype, "WAVE_END_REJECTION", label); assert.equal(go.entryOk, "yes", `${label}: ${go.reason}`);
      assert.ok(go.hhmm < "07:00", "no wait for 3 defences");
      assert.ok(go.callAnchor === (mirror ? 2 * X.DEC2.midline - 7438 : 7438), `${label}: anchor = the real pivot ${go.callAnchor}`);
      assert.ok(outs.filter((o) => o.hhmm < "06:40").every((o) => o.direction !== D), `${label}: never before the card published B (no lookahead)`);
    }
  }
});

test("R3 rule 2, Dec 2 without the wave end (as live): the A path, repeated defense = grade A at 07:00-07:10; Engine 22 never calls alone", () => {
  for (const [label, outs] of runs()) {
    const s = outs.find((o) => o.direction === "SHORT");
    assert.ok(s.hhmm >= "07:00" && s.hhmm <= "07:10", label);
    assert.equal(s.grade, "A", label); assert.notEqual(s.subtype, "WAVE_END_REJECTION");
  }
  // Wave end published but price never rejected at the midline (all bars stay under the band, untouched): no call.
  const { t0 } = X.dec2Day();
  const s = [...F.quiet(7398, 200, 0.5), ...F.ramp(7400, 7424, 30).map((c) => ({ c, w: 0.3 })), ...F.quiet(7424, 40, 0.3)];
  const outs = F.walk({ b1: F.series(t0, 7398, s), t0, from: 190, to: s.length - 1, zone: X.DEC2, v2: { nearestBelow: X.DEC2_NEXT_BELOW },
    extra: (k, now) => ({ engine22Submicro: { asOfMs: now, phase: "CORRECTION", wave: "C", waveDirection: "DOWN", expectedNextDirection: "DOWN", waveEnd: { price: 7438, wave: "B", atMs: now - 60000 } } }) }).outs;
  assert.ok(outs.every((o) => !(isCall(o) && o.subtype === "WAVE_END_REJECTION")), "no price rejection = no GO");
});

test("R3 rule 1: a 10m close beyond the midline band that the next 10m bar holds keeps the original call", () => {
  const T = Date.parse("2026-11-03T15:00:00Z");
  const g = zoneGeometry({ low: 7000, high: 7040 });
  const visit = { active: true, visitId: "V", startedAtMs: T - 60 * M, approachSide: "BELOW", barsInVisit: 30, firstBarBack: false, newBars: 1, newBarCloseMs: T };
  const loc = (p) => ({ zone: g, price: p, position: p > 7020 ? "TOP_HALF" : "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL", alarm: "AT_ZONE" });
  const cand = { direction: "LONG", path: "A", subtype: "NORMAL_DEVELOPMENT", tf: "5m", level: null, anchor: 7008, facts: [], latestEvidenceCloseMs: T, earliestEvidenceCloseMs: T };
  const ev = { candidates: { LONG: [cand], SHORT: [] }, rule19: { LONG: null, SHORT: null }, blocks: {}, chop: { chop: false } };
  const b10 = (s, c) => ({ startMs: s, closeTimeMs: s + 10 * M, open: c - 1, high: c + 1, low: c - 2, close: c });
  const step = (prior, t, price, zone, tens) => decide({ prior, visit: { ...visit, newBarCloseMs: t }, location: loc(price), zone: { defense: {}, ...zone }, evidence: ev, bars5m: [], bars10m: tens, price, now: t + 30000 });
  let r = step(null, T, 7014, { tests: [] }, []);
  r = step(r.state, T + M, 7015, { tests: [] }, []);
  assert.equal(r.direction, "LONG"); assert.equal(r.state.untestedMidline, true);
  // Two 10m closes beyond the band (held), THEN a sellers' rejection test: the call is kept.
  const tens = [b10(T + 2 * M, 7023), b10(T + 12 * M, 7024)];
  const rej = { tests: [{ tf: "10m", level: "MIDLINE", winner: "SELLERS", fromSide: "BELOW", defended: true, barStartMs: T + 22 * M, barCloseMs: T + 32 * M, extreme: 7021 }] };
  const kept = step(r.state, T + 33 * M, 7022, rej, tens);
  assert.equal(kept.direction, "LONG", kept.reason);
  // Without the held 10m close: the same rejection = NEUTRAL.
  const cut = step(r.state, T + 33 * M, 7019, rej, [b10(T + 22 * M, 7019)]);
  assert.equal(cut.direction, "NEUTRAL"); assert.ok(cut.reasonCodes.includes("FIRST_MIDLINE_REJECTION_R3"));
});

// ------------------------------------------------------------ Sentinel #536 fixes
// Finding 1: a replay fed a LATER Engine 22 card (tonight's card: B 06:30, owner entered it 10:25, no publish time)
// must not see the B before it was published. A++ GO needs a real publish / known-at time <= the evaluation time.
const CARD = (pub) => { const c = R.cardWaveStrategy(pub ? { bPublishFromUtc: pub } : {}); return () => ({ engine22WaveStrategy: c }); };
const noGo = (outs) => outs.every((o) => o.grade !== "A++" && o.subtype !== "WAVE_END_REJECTION" &&
  !o.evidence.candidates.SHORT.some((c) => c.subtype === "WAVE_END_REJECTION"));

test("Sentinel #536-1: replay with a later card and NO publish time on the B: no A++ GO, no grade raise, flagged unknown publish time; SHORT stays A at 07:00-07:10", () => {
  for (const [label, outs] of runs({ e22: CARD(null) })) {
    assert.ok(noGo(outs), `${label}: no A++ from a B with no publish time`);
    const s = outs.find((o) => o.direction === "SHORT");
    assert.ok(s && s.hhmm >= "07:00" && s.hhmm <= "07:10", `${label}: SHORT ${s?.hhmm}`);
    assert.equal(s.grade, "A", label);
    assert.ok(s.engine22.flags.includes("WAVE_END_UNKNOWN_PUBLISH_TIME"), `${label}: flagged`);
    assert.ok(s.grading.notes.some((n) => /unknown publish time/.test(n)), `${label}: ${s.grading.notes}`);
  }
});

test("Sentinel #536-1: replay with the card's B published AFTER the bars (10:25 AZ): nothing known yet, no A++", () => {
  for (const [label, outs] of runs({ e22: CARD(R.CARD_B_PUBLISHED_UTC) })) {
    assert.ok(noGo(outs), label);
    assert.ok(outs.every((o) => o.engine22.waveEnd === null), `${label}: B not known before its publish time`);
    assert.equal(outs.find((o) => o.direction === "SHORT")?.grade, "A", label);
  }
});

test("Sentinel #536-1: the card's B published BEFORE the rejection (06:40 AZ): A++ GO allowed on the first confirmed rejection", () => {
  for (const [label, outs] of runs({ e22: CARD("2026-12-02T13:40:00Z") })) {
    const go = outs.find((o) => o.direction === "SHORT");
    assert.ok(go && go.hhmm >= "06:41" && go.hhmm <= "06:59", `${label}: GO ${go?.hhmm}`);
    assert.equal(go.grade, "A++", label); assert.equal(go.subtype, "WAVE_END_REJECTION", label);
    assert.equal(go.engine22.waveEnd.publishTimeKnown, true); assert.deepEqual(go.engine22.flags, []);
  }
});

test("Sentinel #536-1: normalizer: no publish time = kept for display, publishTimeKnown false + flag; a publish time after now = unknown; before now = known", () => {
  const now = Date.parse("2026-12-02T14:00:00Z"); // 07:00 AZ
  const none = normalizeEngine22Submicro({ engine22WaveStrategy: R.cardWaveStrategy(), now });
  assert.equal(none.waveEnd.publishTimeKnown, false); assert.equal(none.waveEnd.knownAtSource, "UNKNOWN_PUBLISH_TIME");
  assert.ok(none.flags.includes("WAVE_END_UNKNOWN_PUBLISH_TIME")); assert.equal(none.gradeFromWaveEnd, false);
  const after = normalizeEngine22Submicro({ engine22WaveStrategy: R.cardWaveStrategy({ bPublishFromUtc: R.CARD_B_PUBLISHED_UTC }), now });
  assert.equal(after.waveEnd, null); assert.equal(after.trendDirection, null);
  const before = normalizeEngine22Submicro({ engine22WaveStrategy: R.cardWaveStrategy({ bPublishFromUtc: "2026-12-02T13:40:00Z" }), now });
  assert.equal(before.waveEnd.publishTimeKnown, true); assert.equal(before.gradeFromWaveEnd, true); assert.deepEqual(before.flags, []);
  const n = normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now, phase: "CORRECTION", expectedNextDirection: "DOWN", waveEnd: { price: 7438, wave: "B", atMs: now - M, publishTimeKnown: false } }, now });
  assert.equal(n.waveEnd.publishTimeKnown, false); assert.ok(n.flags.includes("WAVE_END_UNKNOWN_PUBLISH_TIME"));
});

// Finding 2: only the end of a CORRECTIVE wave (B, C, 2, 4) gives A++; an impulse-wave end (3, 5) does not.
test("Sentinel #536-2: an impulse-wave end (3 / 5) at the midline gives no A++ GO and no raise; corrective labels as Engine 22 publishes them do", () => {
  for (const w of ["B", "b", "(b)", "C", "2", "4", "W2", "W4", "w4"]) assert.equal(isCorrectiveWaveEnd(w), true, w);
  for (const w of ["3", "5", "W3", "W5", "1", "A", "", null]) assert.equal(isCorrectiveWaveEnd(w), false, String(w));
  for (const wave of ["3", "5", "W5"]) {
    const e22 = (k, now) => { const e = F.case001Engine22(now); return { engine22Submicro: e.waveEnd ? { ...e, waveEnd: { ...e.waveEnd, wave } } : e }; };
    for (const [label, outs] of runs({ e22 })) {
      // The wave end itself gives nothing: no WAVE_END_REJECTION candidate / call, no "wave end at the zone" raise.
      // (Engine 22's own published trend still grades by rule 17; that is not the wave end.)
      assert.ok(outs.every((o) => o.subtype !== "WAVE_END_REJECTION" && !o.evidence.candidates.SHORT.some((c) => c.subtype === "WAVE_END_REJECTION")), `${label} wave ${wave}: no A++ GO`);
      assert.ok(outs.every((o) => !o.grading.notes.some((n) => /end at the zone raises/.test(n))), `${label} wave ${wave}: no wave-end raise`);
      const s = outs.find((o) => o.direction === "SHORT");
      assert.ok(s && s.hhmm >= "07:00", `${label} wave ${wave}: no early GO ${s?.hhmm}`);
    }
  }
  // No published next direction: never guessed from the side of the midline (no GO).
  const noDir = (k, now) => { const e = F.case001Engine22(now); return { engine22Submicro: { ...e, expectedNextDirection: null, trendDirection: null, waveDirection: null } }; };
  for (const [label, outs] of runs({ e22: noDir })) assert.ok(outs.every((o) => o.subtype !== "WAVE_END_REJECTION"), label);
});

// Finding 3: a held 10m close and a rejection that first appear in the SAME cycle are ordered by bar time.
test("Sentinel #536-3: rule 1 same-cycle order: the earlier bar wins (rejection before the hold = NEUTRAL; hold before the rejection = kept)", () => {
  const T = Date.parse("2026-11-03T15:00:00Z");
  const g = zoneGeometry({ low: 7000, high: 7040 });
  const visit = { active: true, visitId: "V", startedAtMs: T - 60 * M, approachSide: "BELOW", barsInVisit: 30, firstBarBack: false, newBars: 1, newBarCloseMs: T };
  const loc = (p) => ({ zone: g, price: p, position: p > 7020 ? "TOP_HALF" : "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL", alarm: "AT_ZONE" });
  const cand = { direction: "LONG", path: "A", subtype: "NORMAL_DEVELOPMENT", tf: "5m", level: null, anchor: 7008, facts: [], latestEvidenceCloseMs: T, earliestEvidenceCloseMs: T };
  const ev = { candidates: { LONG: [cand], SHORT: [] }, rule19: { LONG: null, SHORT: null }, blocks: {}, chop: { chop: false } };
  const b10 = (s, c) => ({ startMs: s, closeTimeMs: s + 10 * M, open: c - 1, high: c + 1, low: c - 2, close: c });
  const step = (prior, t, price, zone, tens) => decide({ prior, visit: { ...visit, newBarCloseMs: t }, location: loc(price), zone: { defense: {}, ...zone }, evidence: ev, bars5m: [], bars10m: tens, price, now: t + 30000 });
  let r = step(null, T, 7014, { tests: [] }, []);
  r = step(r.state, T + M, 7015, { tests: [] }, []);
  assert.equal(r.direction, "LONG"); assert.equal(r.state.untestedMidline, true);
  const rejAt = (closeMs) => ({ tests: [{ tf: "5m", level: "MIDLINE", winner: "SELLERS", fromSide: "BELOW", defended: true, barStartMs: closeMs - 5 * M, barCloseMs: closeMs, extreme: 7021 }] });
  // The hold is confirmed by the 2nd 10m close beyond the band (T+22); both first seen in this one cycle (T+33).
  const tens = [b10(T + 2 * M, 7023), b10(T + 12 * M, 7024)];
  const early = step(r.state, T + 33 * M, 7022, rejAt(T + 17 * M), tens); // rejection bar closed before the hold was confirmed
  assert.equal(early.direction, "NEUTRAL", early.reason); assert.ok(early.reasonCodes.includes("FIRST_MIDLINE_REJECTION_R3"));
  const late = step(r.state, T + 33 * M, 7022, rejAt(T + 27 * M), tens); // rejection after the hold
  assert.equal(late.direction, "LONG", late.reason); assert.equal(late.state.untestedMidline, false);
  // Old check-order behaviour would have kept the call in the first case; it is now ordered by bar time.
});
