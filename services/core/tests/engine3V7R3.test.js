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
import { decide } from "../logic/engine3/v7/decision.js";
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
