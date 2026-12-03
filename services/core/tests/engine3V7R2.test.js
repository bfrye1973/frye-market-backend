// Engine 3 v7 R2 (SHADOW) tests: midline memory decides direction, hold band, no zone-broken states,
// per-approach arrival, live visit end, no capitulation block. SYNTHETIC fixtures only
// (tests/engine3V7R2.fixtures.js: the Dec 2 day shape, sanitized and rounded; no licensed bars).
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R2.fixtures.js";
import { ENGINE3_V7_CONFIG } from "../logic/engine3/v7/engine3V7Config.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";
import { updateZoneState } from "../logic/engine3/v7/zoneState.js";

const { az, M } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const PROD = [{ step: 3, shift: 0, secs: 30 }, { step: 3, shift: 1, secs: 50 }, { step: 4, shift: 0, secs: 15 }, { step: 4, shift: 2, secs: 40 }, { step: 3, shift: 2, secs: 5 }];

function day(opts = {}) {
  const { shiftMin = 0, mirror = false, ...rest } = opts;
  const { t0, b1 } = X.dec2Day();
  const i = (hh) => Math.round((az("2026-12-02", hh) - t0) / M);
  const bars = mirror ? F.mirrorBars(b1, X.DEC2.midline) : b1;
  const v2 = mirror ? { nearestAbove: { zoneId: "Z9", low: 2 * X.DEC2.midline - X.DEC2_NEXT_BELOW.high, high: 2 * X.DEC2.midline - X.DEC2_NEXT_BELOW.low } } : { nearestBelow: X.DEC2_NEXT_BELOW };
  return F.walk({ b1: bars, t0, from: i("05:00") + shiftMin, to: i("11:50"), zone: X.DEC2, v2, ...rest }).outs;
}
const runs = (opts = {}) => [["1m full bars", day(opts)], ...PROD.map((p) => [`prod step ${p.step} shift ${p.shift}`, day({ window: 120, step: p.step, shiftMin: p.shift, secs: p.secs, ...opts })])];
const firstOk = (outs, dir, a, b) => outs.find((o) => o.hhmm >= a && o.hhmm <= b && o.direction === dir && o.entryOk === "yes");

// ------------------------------------------------------------ Dec 2 (owner order R2)
test("Dec 2 R2: SHORT by 07:00-07:10 (midline memory: 3 sellers' 10m defences); SHORT on the 07:50 rejection with the 08:00 entry bar; SHORT at the midday midline cap; never LONG", () => {
  for (const [label, outs] of runs()) {
    const s1 = firstOk(outs, "SHORT", "07:00", "07:10");
    assert.ok(s1, `${label}: missed Short 1`);
    assert.equal(s1.grade, "A", `${label}: R3 rule 2, no Engine 22 wave end = A`);
    assert.equal(s1.evidence.midline.bias.side, "SELLERS", label);
    assert.ok(s1.evidence.midline.bias.tests >= ENGINE3_V7_CONFIG.zoneState.midlineBiasMinTests, label);
    const s2 = firstOk(outs, "SHORT", "07:50", "08:10");
    assert.ok(s2, `${label}: missed Short 2`);
    assert.equal(s2.entry.ownerRuleEntry.entryBarStart, new Date(az("2026-12-02", "08:00")).toISOString(), `${label}: the 08:00 bar is the entry bar`);
    const cap = firstOk(outs, "SHORT", "10:45", "11:00");
    assert.ok(cap, `${label}: missed the midday cap SHORT`);
    assert.equal(cap.grade, "A", label);
    // Owner windows only (Sentinel #534 finding 2): 06:50-11:50. The 06:31-06:47 path A LONG on the climb to the
    // B high comes before any midline bias exists (first sellers' defence closes 06:40) and is on main too.
    const own = outs.filter((o) => o.hhmm >= "06:50");
    assert.ok(own.every((o) => o.direction !== "LONG"), `${label}: ${own.filter((o) => o.direction === "LONG").slice(0, 2).map(F.brief).join(" | ")}`);
    assert.ok(outs.filter((o) => o.hhmm >= "10:30" && o.hhmm <= "10:50").every((o) => o.direction !== "LONG"), `${label}: no LONG at 10:30-10:50`);
  }
});

test("Dec 2 R2 mirror: the same day upside down gives LONG at the same moments and no SHORT in the owner windows (both directions)", () => {
  for (const [label, outs] of runs({ mirror: true })) {
    assert.ok(firstOk(outs, "LONG", "07:00", "07:10"), `${label}: missed mirror 1`);
    assert.ok(firstOk(outs, "LONG", "07:50", "08:10"), `${label}: missed mirror 2`);
    assert.ok(firstOk(outs, "LONG", "10:45", "11:00"), `${label}: missed the mirror cap`);
    assert.ok(outs.filter((o) => o.hhmm >= "06:50").every((o) => o.direction !== "SHORT"), label);
    assert.ok(outs.filter((o) => o.hhmm >= "07:01" && o.visit.active).every((o) => o.evidence.midline.bias?.side === "BUYERS"), label);
  }
});

test("Dec 2 R2 rule 23: the 06:35 close AT the midline and the 06:40 5m close above it never make the midline two-sided; the 10m close AT the midline is a sellers' hold", () => {
  const outs = day();
  const o = outs.find((x) => x.hhmm === "06:41");
  const d = o.zone.defense["10m|MIDLINE"];
  assert.equal(d.side, "SELLERS"); assert.equal(d.count, 1, "the 06:30 10m bar closing AT the midline is a hold");
  assert.ok(outs.every((x) => x.evidence?.midline?.contested !== true), "contested only after a 10m test won by the other side");
  assert.ok(outs.filter((x) => x.hhmm <= "07:10" && x.evidence?.midline).every((x) => x.evidence.midline.chop5m === false), "no midline chop");
  // Once the sellers own the midline, LONG is forbidden (never even a candidate).
  for (const x of outs.filter((y) => y.hhmm >= "07:01" && y.visit.active)) {
    assert.equal(x.evidence.midline.forbidden, "LONG", x.hhmm);
    assert.equal(x.evidence.blocks.LONG.forbiddenByMidlineBias, true, x.hhmm);
    assert.equal((x.evidence.candidates?.LONG ?? []).length, 0, x.hhmm);
  }
});

test("Dec 2 R2 rule 4 / 19: per-approach arrival names the side that fired; the 07:40 fast run up blocks only LONG and the midline rejection after it is the SHORT (never blocked)", () => {
  const outs = day();
  const back = outs.filter((o) => o.hhmm >= "07:42" && o.hhmm <= "07:59" && o.visit.active);
  assert.ok(back.some((o) => o.evidence.arrival.direction === "UP" && o.evidence.arrival.approachSide === "BELOW"));
  assert.ok(back.every((o) => !o.reasonCodes.includes("FAST_ARRIVAL_DOWN_NO_SHORT")), "never names the wrong side");
  assert.ok(back.every((o) => o.evidence.blocks.SHORT.fastArrival === false), "a fast run UP never blocks the SHORT");
  const s2 = outs.find((o) => o.hhmm >= "07:50" && o.direction === "SHORT");
  assert.ok(s2 && s2.hhmm <= "08:02", s2 && F.brief(s2));
  assert.ok(!s2.entry.blockers.some((b) => /CAPITULATION/.test(b.code)), "R2: no capitulation block after the 07:10-07:30 flush");
});

test("Dec 2 R2 rule 2: the visit ends on live price once price leaves the zone + band (2 completed 1m closes outside); a new approach is classified fresh", () => {
  const outs = day();
  const ids = [...new Set(outs.filter((o) => o.visit.active).map((o) => o.visit.visitId))];
  assert.ok(ids.length >= 3, `visits ${ids.length}`);
  for (const o of outs.filter((x) => x.location.priceInZoneOrBand === false)) assert.ok(!isCall(o), F.brief(o));
  const keys = new Set(outs.filter((o) => o.visit.active).map((o) => o.evidence.arrival.approachKey));
  assert.ok(keys.size >= ids.length, "each visit has its own approach");
});

// ------------------------------------------------------------ midline memory units
const b10 = (s, o, h, l, c) => ({ startMs: s, closeTimeMs: s + 10 * M, open: o, high: h, low: l, close: c, volume: 100 });
const T = Date.parse("2026-11-03T15:00:00Z");
const Z = zoneGeometry({ low: 7000, high: 7040 }); // midline 7020
// A lead-in bar under the midline, then one 10m bar per [high, close], fed one cycle at a time.
function feed(closes) {
  const tens = [b10(T, 7012, 7015, 7011, 7014)];
  let r = updateZoneState({ zone: Z, bars5m: [], bars10m: tens, now: T + 10 * M });
  closes.forEach(([h, c], k) => {
    const s = T + (k + 1) * 10 * M, o = tens.at(-1).close;
    tens.push(b10(s, o, Math.max(h, o, c), Math.min(o, c) - 1, c));
    r = updateZoneState({ prior: r.state, zone: Z, bars5m: [], bars10m: tens, now: s + 10 * M });
  });
  return r.view;
}

test("R2 rule 23 midline bias: 3 sellers' 10m defences = sellers' bias; a close within 0.5 pt above (or AT) the midline is a HOLD, not a loss", () => {
  let v = feed([[7021, 7015], [7020.5, 7016], [7021, 7017]]);
  assert.equal(v.bias.side, "SELLERS"); assert.equal(v.defense["10m|MIDLINE"].count, 3);
  v = feed([[7021, 7015], [7020.5, 7016], [7021, 7017], [7022, 7020.5]]); // closes 0.5 above: inside the hold band
  assert.equal(v.bias.side, "SELLERS"); assert.equal(v.bias.pendingFlipMs, null);
  assert.ok(v.defense["10m|MIDLINE"].count >= 3, "within the band = a hold for the defending side");
  v = feed([[7021, 7015], [7020.5, 7016], [7021, 7017], [7021, 7020]]); // AT the midline
  assert.equal(v.bias.side, "SELLERS");
  assert.equal(feed([[7021, 7015], [7020.5, 7016]]).bias, null, "2 defences are not a bias");
});

test("R2 rule 23 flip: the opposite side needs a 10m close beyond the band AND the next 10m bar holding there; one close beyond that fails keeps the bias", () => {
  const base = [[7021, 7015], [7020.5, 7016], [7021, 7017]];
  let v = feed([...base, [7024, 7023]]);
  assert.equal(v.bias.side, "SELLERS", "one close beyond: pending only"); assert.ok(v.bias.pendingFlipMs);
  v = feed([...base, [7024, 7023], [7023, 7018]]);
  assert.equal(v.bias.side, "SELLERS", "the next bar fell back: the close beyond did not hold"); assert.equal(v.bias.pendingFlipMs, null);
  assert.equal(v.lastBiasFlip ?? null, null);
  v = feed([...base, [7024, 7023], [7026, 7025]]);
  assert.equal(v.bias, null); assert.equal(v.lastBiasFlip.from, "SELLERS");
});

test("R2 config: the owner-locked midline / arrival settings are labelled and read by code; zone-broken / capitulation keys are gone", () => {
  const zc = ENGINE3_V7_CONFIG.zoneState, ev = ENGINE3_V7_CONFIG.evidence;
  assert.equal(zc.midlineHoldBandPts, 0.5); assert.equal(zc.midlineBiasTimeframe, "10m"); assert.equal(zc.midlineBiasMinTests, 3);
  assert.equal(ev.arrivalMaxAgeMs, 30 * 60000);
  for (const k of ["retestTolPctOfWidth", "rejectionMaxExcursionMs", "rejectionMinExcursionPctOfWidth"]) assert.equal(zc[k], undefined, k);
  assert.equal(ENGINE3_V7_CONFIG.entry.capitulationRangeMult, undefined);
});

// ------------------------------------------------------------ Sentinel #534 regressions
test("Sentinel #534-1: a 10m bar from ABOVE closing just above the midline (in the band) is a buyers' hold, never a sellers' defence; no wrong-way SHORT A++ on it", () => {
  const base = [[7021, 7015], [7020.5, 7016], [7021, 7017], [7024, 7023.5]]; // sellers' bias, then a close beyond (flip pending)
  const before = feed(base);
  // The next bar comes down from above to 7019.9 and closes 7020.4.
  const tens = [b10(T, 7012, 7015, 7011, 7014)];
  let r = updateZoneState({ zone: Z, bars5m: [], bars10m: tens, now: T + 10 * M });
  [...base, [7023.5, 7020.4]].forEach(([h, c], k) => {
    const st = T + (k + 1) * 10 * M, o = tens.at(-1).close;
    tens.push(k === base.length ? b10(st, o, h, 7019.9, c) : b10(st, o, Math.max(h, o, c), Math.min(o, c) - 1, c));
    r = updateZoneState({ prior: r.state, zone: Z, bars5m: [], bars10m: tens, now: st + 10 * M });
  });
  const last = r.view.tests.at(-1);
  assert.equal(last.fromSide, "ABOVE"); assert.equal(last.winner, "BUYERS");
  assert.ok(r.view.tests.filter((t) => t.tf === "10m" && t.winner === "SELLERS" && t.fromSide === "ABOVE").length === 0, "no sellers' credit from above");
  assert.equal(before.defense["10m|MIDLINE"].count, 0, "the close beyond the band reset the sellers");
  assert.equal(r.view.defense["10m|MIDLINE"].side, "BUYERS", "the buyers' hold is the buyers' defence");
  // Pipeline: the same shape on 1m bars never publishes a SHORT on the buyers' hold.
  const t0 = az("2026-11-03", "05:00");
  const s = [...F.quiet(7012, 120, 0.5)];
  for (const [o, h, c] of [[7012, 7021, 7015], [7015, 7020.5, 7016], [7016, 7021, 7017], [7017, 7024, 7023.5], [7023.5, 7023.5, 7020.4]]) {
    s.push(...F.ramp(o, h, 5).map((x) => ({ c: x, w: 0.2 })), ...F.ramp(h, c, 5).map((x) => ({ c: x, w: 0.2 })));
  }
  s.push(...F.quiet(7020.4, 10, 0.1));
  const outs = F.walk({ b1: F.series(t0, 7012, s), t0, from: 115, to: s.length - 1, zone: { low: 7000, high: 7040, midline: 7020 } }).outs;
  const tail = outs.filter((o) => o.now >= t0 + 160 * M);
  assert.ok(tail.every((o) => !(o.direction === "SHORT" && o.subtype === "MIDLINE_BIAS_DEFENSE")), tail.filter((o) => o.direction === "SHORT").slice(0, 2).map(F.brief).join(" | "));
});

test("Sentinel #534-3: the 0.5 pt hold band is the midline's only; a 10m close 0.25 beyond a zone edge resets the edge defenders", () => {
  const tens = [b10(T, 7030, 7035, 7029, 7034), b10(T + 10 * M, 7034, 7040.5, 7033, 7036), b10(T + 20 * M, 7036, 7040.25, 7035, 7037)];
  let r = updateZoneState({ zone: Z, bars5m: [], bars10m: tens, now: T + 30 * M });
  assert.equal(r.view.defense["10m|TOP"].side, "SELLERS"); assert.equal(r.view.defense["10m|TOP"].count, 2);
  tens.push(b10(T + 30 * M, 7037, 7041, 7036.5, 7040.25)); // closes 0.25 above the top
  r = updateZoneState({ prior: r.state, zone: Z, bars5m: [], bars10m: tens, now: T + 40 * M });
  assert.equal(r.view.defense["10m|TOP"].count, 0, "no hold band at the edges");
});

test("Sentinel #534-5: a cold-start rebuild of the 10m memory recomputes the bias from the rebuilt tests (an old bias / flip is not carried)", () => {
  const tens = [b10(T, 7012, 7015, 7011, 7014), b10(T + 10 * M, 7014, 7021, 7013, 7015), b10(T + 20 * M, 7015, 7020.5, 7014, 7016), b10(T + 30 * M, 7016, 7021, 7015, 7017)];
  // Saved state that only saw the last bar, carrying a stale BUYERS bias and an old flip.
  let r = updateZoneState({ zone: Z, bars5m: [], bars10m: tens.slice(-1), now: T + 40 * M });
  const st = structuredClone(r.state);
  const z = Object.values(st.zones)[0];
  z.bias = { side: "BUYERS", sinceMs: T, pendingFlipMs: null, flippedAtMs: null }; z.lastBiasFlip = { from: "SELLERS", atMs: T + 5 * M };
  r = updateZoneState({ prior: st, zone: Z, bars5m: [], bars10m: tens, now: T + 40 * M });
  assert.ok(r.view.reseeded10mAtMs ?? Object.values(r.state.zones)[0].reseeded10mAtMs, "rebuilt");
  assert.equal(r.view.bias.side, "SELLERS", "recomputed from the rebuilt tests");
  assert.equal(r.view.lastBiasFlip ?? null, null);
});
