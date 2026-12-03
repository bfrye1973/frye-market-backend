// Engine 3 v7 R1 (final revision) tests. SYNTHETIC fixtures only (tests/engine3V7R1.fixtures.js,
// tests/engine3V7.fixtures.js). Rule checks, not backtest results. Missed opportunities are tested as hard
// as bad signals: every "caught" case runs every minute AND at production cadence (120-bar windows, 3-4 min).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import * as F from "./engine3V7.fixtures.js";
import * as R from "./engine3V7R1.fixtures.js";
import { ENGINE3_V7_CONFIG } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7 } from "../logic/engine3/v7/runEngine3V7.js";
import { zoneGeometry } from "../logic/engine3/v7/location.js";
import { updateZoneState } from "../logic/engine3/v7/zoneState.js";
import { buildEvidence } from "../logic/engine3/v7/evidence.js";
import { decide, normalizeEngine22Submicro } from "../logic/engine3/v7/decision.js";
import { checkEntry } from "../logic/engine3/v7/entryChecks.js";
import { readStructure } from "../logic/engine3/v7/structure.js";
import { normalizeEngine22Fib, buildFibSiren } from "../logic/engine3/v7/fibSiren.js";
import { evaluateEngine3V7LiveGate } from "../logic/engine6/engine3V7LiveGate.js";

const { az, M } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const PROD = [{ step: 3, shift: 0, secs: 30 }, { step: 3, shift: 1, secs: 50 }, { step: 4, shift: 0, secs: 15 }, { step: 4, shift: 2, secs: 40 }, { step: 3, shift: 2, secs: 5 }];
function walkDay(fixture, zone, from, to, opts = {}) {
  const { shiftMin = 0, mirror = null, ...rest } = opts;
  const { t0, b1 } = fixture();
  const day = new Date(t0 - 7 * 3600000).toISOString().slice(0, 10);
  const i = (hh) => { let ms = az(day, hh); if (ms < t0) ms += 86400000; return Math.round((ms - t0) / M); };
  return { t0, b1, ...F.walk({ b1: mirror === null ? b1 : F.mirrorBars(b1, mirror), t0, from: i(from) + shiftMin, to: i(to), zone, ...rest }) };
}
const runs = (fn) => [["1m", fn({})], ...PROD.map((p) => [`prod step ${p.step} shift ${p.shift}`, fn({ window: 120, step: p.step, shiftMin: p.shift, secs: p.secs })])];
const brief = (outs) => outs.filter(isCall).slice(0, 3).map(F.brief).join(" | ");

// ------------------------------------------------------------ 1. Path B
test("Path B: a powerful initial move through the zone is caught with NO pullback (higher lows + closes held above the midline inside the zone)", () => {
  for (const [label, r] of runs((o) => walkDay(R.powerfulMoveUp, R.ZB, "06:55", "07:39", o))) {
    const first = r.outs.find(isCall);
    assert.ok(first, `${label}: missed (no call)`);
    assert.equal(first.direction, "LONG", label);
    assert.equal(first.path, "B", `${label}: ${F.brief(first)}`);
    assert.ok(first.hhmm <= "07:27" && first.location.price <= R.ZB.high - 0.15 * (R.ZB.high - R.ZB.low), `${label}: late ${first.hhmm}`); // beyond the midline band (Sentinel #519 1), before the far-edge entry limit
    assert.ok(first.location.price > R.ZB.midline && first.location.price <= R.ZB.high, label);
    assert.ok(r.outs.some((o) => o.direction === "LONG" && o.entryOk === "yes"), `${label}: never entry OK`);
    assert.ok(r.outs.every((o) => o.direction !== "SHORT"), label);
    assert.equal(first.evidence.blocks.LONG.fastArrival, true, "it arrived fast");
    assert.equal(first.evidence.blocks.LONG.controlDeveloped, true, "the arrival block lifted once control developed");
  }
  // Mirror: SHORT through the zone from above.
  for (const [label, r] of runs((o) => walkDay(R.powerfulMoveUp, R.ZB, "06:55", "07:39", { ...o, mirror: R.ZB.midline }))) {
    const first = r.outs.find(isCall);
    assert.ok(first && first.direction === "SHORT" && first.path === "B" && first.hhmm <= "07:27", `${label}: ${first ? F.brief(first) : "missed"}`);
  }
});

test("Path B evidence: 1 strong 5m + 2 distinct NEW 1m bars, or an exceptional 2+ 1m run; never one 1m bar; a forming bar is observation only", () => {
  const g = zoneGeometry(R.ZB);
  const T0 = Date.parse("2026-11-04T14:00:00Z");
  const bar = (i, o, c, w = 0.25) => ({ startMs: T0 + i * M, closeTimeMs: T0 + (i + 1) * M, open: o, high: Math.max(o, c) + w, low: Math.min(o, c) - w, close: c, volume: 100 });
  const pre = Array.from({ length: 30 }, (_, i) => bar(i, 7021 + (i % 2), 7021 + ((i + 1) % 2), 0.25)); // quiet, atr1 ~1.5
  const visit = { active: true, visitId: "V", startedAtMs: T0 + 30 * M, approachSide: "BELOW" };
  const ev = (b1, now) => buildEvidence({ g, visit, zone: { defense: {}, tests: [] }, bars1m: b1, bars5m: [], bars10m: [], price: b1.at(-1).close, now });
  const inVisit = [bar(30, 7021.5, 7022), bar(31, 7022, 7022.5)];
  const strong1 = bar(32, 7022.5, 7026.5, 0.25), strong2 = bar(33, 7026.5, 7030.5, 0.25);
  const one = ev([...pre, ...inVisit, strong1], T0 + 33 * M + 10000);
  assert.ok(!one.candidates.LONG.some((c) => c.path === "B"), "one 1m bar is never momentum");
  const two = ev([...pre, ...inVisit, strong1, strong2], T0 + 34 * M + 10000);
  const b = two.candidates.LONG.find((c) => c.path === "B");
  assert.ok(b, "2 exceptional completed 1m bars qualify before the next 5m close");
  assert.equal(b.mode, "EXCEPTIONAL_1M");
  // The same two bars with the 2nd still forming at `now`: never evidence.
  const forming = ev([...pre, ...inVisit, strong1, strong2], T0 + 33 * M + 30000);
  assert.ok(!forming.candidates.LONG.some((c) => c.path === "B"), "a forming bar is not evidence");
  // Exceptional values are stronger than normal ones (labelled in config).
  const e = ENGINE3_V7_CONFIG.evidence;
  assert.ok(e.exceptionalMinBodyToRange > e.momentumMinBodyToRange && e.exceptionalMinCloseLocation > e.momentumMinCloseLocation && e.exceptionalMinEfficiency > e.momentumMinEfficiency);
  // The pipeline publishes a forming 1m bar as observation only.
  const { t0, b1 } = R.powerfulMoveUp();
  const now = t0 + 130 * M + 20000;
  const out = buildEngine3V7({ engine26LocationCandidate: F.candidate(R.ZB), engine26ReactionHandoff: F.handoff(), bars1m: b1, bars5m: F.to5m(b1), evaluationTimeMs: now }).output;
  assert.equal(out.observation1m.observationOnly, true);
});

test("fast arrival -> rejection: no chase, never SHORT; rule 19 reversal (LONG) instead", () => {
  for (const [label, r] of runs((o) => walkDay(R.fastArrivalRejected, R.ZB, "06:55", "07:21", o))) {
    assert.ok(r.outs.every((o) => o.direction !== "SHORT"), `${label}: ${brief(r.outs)}`);
    const l = r.outs.find(isCall);
    assert.ok(l && l.direction === "LONG", `${label}: the rejection is caught (${l ? F.brief(l) : "missed"})`);
  }
});

// ------------------------------------------------------------ 2. Engine 22 grade only
test("Engine 22 present vs absent changes only the grade, never the direction (incl. a CORRECTION feed that used to change chop)", () => {
  const feeds = [
    null,
    (now) => ({ asOfMs: now, phase: "CORRECTION", wave: "B", waveDirection: "UP", expectedNextDirection: null, waveEnd: null }),
    (now) => ({ asOfMs: now, phase: "CORRECTION", wave: "C", waveDirection: "DOWN", expectedNextDirection: "DOWN", waveEnd: null }),
    (now) => ({ asOfMs: now, phase: "TREND", wave: "3", waveDirection: "UP", expectedNextDirection: "UP", waveEnd: null }),
    (now) => ({ asOfMs: now, phase: "TREND", wave: "3", waveDirection: "DOWN", expectedNextDirection: "DOWN", waveEnd: null }),
  ];
  const cases = [
    [F.case001, F.DEC2, "05:50", "08:20"], [F.nov30, F.NOV30, "03:55", "07:28"], [F.nov25Winner, F.NOV25W, "10:30", "11:40"],
    [F.dec1TopHold, F.DEC1, "07:58", "08:34"], [R.midlineConsolidation, R.ZB, "06:58", "08:07"], [R.powerfulMoveUp, R.ZB, "06:55", "07:39"],
    [R.nov30ThreePullbacks, R.NOV30Z, "04:30", "09:00"],
  ];
  for (const [fx, zone, a, b] of cases) {
    const base = walkDay(fx, zone, a, b).outs.map((o) => o.direction);
    for (const f of feeds.slice(1)) {
      const outs = walkDay(fx, zone, a, b, { extra: (k, now) => ({ engine22Submicro: f(now) }) }).outs;
      assert.deepEqual(outs.map((o) => o.direction), base, `${fx.name}: direction changed with Engine 22`);
      assert.ok(outs.every((o) => !o.entry?.blockers?.some((x) => /ENGINE22|TREND/.test(x.code))), `${fx.name}: Engine 22 blocked`);
    }
  }
  // Chop never reads Engine 22: the config has no correction chop value any more.
  assert.equal(ENGINE3_V7_CONFIG.evidence.correctionChopMinDirectionChanges, undefined);
});

test("rule 17 trend = Engine 22 Submicro, grade only: agree +1, disagree -1, unknown 0, never blocks; not stacked on a wave-end raise", () => {
  const G = zoneGeometry({ low: 7000, high: 7040 });
  const T = Date.parse("2026-11-03T15:00:00Z");
  const cand = { direction: "LONG", path: "C", subtype: "REPEATED_DEFENSE", tf: "10m", level: "TOP", anchor: 6990, facts: [{ id: "x" }], latestEvidenceCloseMs: T, earliestEvidenceCloseMs: T };
  const go = (e22) => {
    const args = (prior, t) => ({ prior, visit: { active: true, visitId: "V", startedAtMs: T - 60 * M, approachSide: "BELOW", newBarCloseMs: t }, location: { zone: G, price: 7024, position: "TOP_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL" },
      zone: { defense: {} }, evidence: { candidates: { LONG: [cand], SHORT: [] }, rule19: {}, blocks: {}, chop: { chop: false } }, engine22: e22, bars5m: [], price: 7024, now: t + 30000 });
    const a = decide(args(null, T));
    return decide(args(a.state, T + M));
  };
  assert.equal(go(null).grade, "A");
  assert.equal(go({ available: true, phase: "TREND", trendDirection: "UP" }).grade, "A++");
  assert.equal(go({ available: true, phase: "TREND", trendDirection: "DOWN" }).grade, "B");
  assert.equal(go({ available: true, phase: "CORRECTION", trendDirection: null }).grade, "A");
  // Wave end at the zone + the same expected direction: +1 once, not twice.
  const w = go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", trendDirection: "UP", waveEnd: { price: 7002, wave: "C" } });
  assert.equal(w.grade, "A++"); assert.equal(w.gradeNotes.filter((n) => /Engine 22/.test(n)).length, 1);
  // In-process card: C down after a known B = trend DOWN.
  const n = normalizeEngine22Submicro({ engine22Submicro: { asOfMs: T, phase: "CORRECTION", expectedNextDirection: "DOWN" }, now: T });
  assert.equal(n.trendDirection, "DOWN");
});

// ------------------------------------------------------------ 3. ladder / coverage map
test("v5 ladder (structure.js): HH/HL/LH/LL, close progression, range expansion/contraction, overlap/compression, wick rejection, weakening opposition, de-duplicated control", () => {
  const t = Date.parse("2026-11-03T15:00:00Z");
  const b = (i, o, h, l, c) => ({ startMs: t + i * 300000, closeTimeMs: t + (i + 1) * 300000, open: o, high: h, low: l, close: c });
  const up = [b(0, 10, 11, 9, 10.8), b(1, 10.8, 12.5, 10.5, 12.3), b(2, 12.3, 14.5, 12.1, 14.3), b(3, 14.3, 17, 14.2, 16.8), b(4, 16.8, 20, 16.7, 19.8)];
  const s = readStructure(up);
  assert.equal(s.upProgress, true); assert.equal(s.hh, 4); assert.equal(s.hl, 4); assert.equal(s.hc, 4);
  assert.equal(s.expansion, true); assert.equal(s.lowOverlap, true);
  assert.equal(s.control.side, "BUYERS"); assert.equal(s.control.strong, true);
  const tight = [b(0, 10, 14, 8, 11), b(1, 11, 13, 9, 10), b(2, 10, 11.5, 9.5, 10.5), b(3, 10.5, 11, 10, 10.2), b(4, 10.2, 10.8, 10.1, 10.4)];
  const c = readStructure(tight);
  assert.equal(c.compression, true); assert.equal(c.upProgress, false); assert.equal(c.downProgress, false);
  assert.notEqual(c.control.side, "BUYERS"); assert.notEqual(c.control.side, "SELLERS");
  // Each family scores once (cap 100) however many bars repeat it.
  assert.ok(s.control.buyers <= 100 && new Set(s.control.buyerFamilies).size === s.control.buyerFamilies.length);
  const v = ENGINE3_V7_CONFIG.structure;
  assert.deepEqual([v.momentumWindow5mBars, v.contactWindow5mBars, v.directionalCloseShare, v.structuralShare, v.rangeExpansionRatio, v.rangeContractionRatio, v.heavyOverlap, v.lowOverlap, v.controlMinScore, v.controlMinAdvantage, v.controlStrongScore],
    [5, 8, 0.67, 0.5, 1.15, 0.85, 0.6, 0.3, 55, 15, 75], "v5 pre-registered starting values");
});

test("README v5 -> v7 coverage map: every item names a function that exists in v7", () => {
  const dir = new URL("../logic/engine3/v7/", import.meta.url);
  const readme = fs.readFileSync(new URL("README.md", dir), "utf8");
  const code = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => [f, fs.readFileSync(new URL(f, dir), "utf8")]);
  const section = readme.slice(readme.indexOf("## v5 -> v7 coverage map"));
  for (const item of ["HH/HL", "LH/LL", "close progression", "range expansion", "buyer/seller control", "weakening opposition", "compression", "wick rejection", "sweep", "follow-through", "structural invalidation", "conviction", "EMA10 travel"]) {
    assert.ok(section.toLowerCase().includes(item.toLowerCase()), `coverage map misses ${item}`);
  }
  for (const m of section.matchAll(/`([a-zA-Z0-9]+\.js) : ([a-zA-Z0-9]+)/g)) {
    const src = code.find(([f]) => f === m[1]);
    assert.ok(src, `${m[1]} not in v7`);
    assert.ok(new RegExp(`(function|const)\\s+${m[2]}\\b`).test(src[1]), `${m[1]} has no ${m[2]}`);
  }
  assert.match(readme, /in-sample only/i, "the siren evidence caveat is written down");
});

// ------------------------------------------------------------ 4. rule 7 weakening vs invalidation
const G = zoneGeometry({ low: 7000, high: 7040 });
const T = Date.parse("2026-11-03T15:00:00Z");
const cnd = (dir, subtype, t, extra = {}) => ({ direction: dir, path: "C", subtype, tf: "10m", level: "MIDLINE", anchor: dir === "LONG" ? 7018 : 7022,
  facts: [{ id: `${subtype}|${dir}|${t}` }], latestEvidenceCloseMs: t, earliestEvidenceCloseMs: t, ...extra });
const evd = (LONG = [], SHORT = [], extra = {}) => ({ candidates: { LONG, SHORT }, rule19: {}, blocks: {}, chop: { chop: false }, observedControl: { side: "NONE", tf: "5m" }, ...extra });
const stepD = (prior, t, evidence, price = 7024, bars5m = [], over = {}) => decide({ prior, visit: { active: true, visitId: "V1", startedAtMs: T - 60 * M, approachSide: "BELOW", newBarCloseMs: t },
  location: { zone: G, price, position: price > 7020 ? "TOP_HALF" : "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL" }, zone: { defense: {} }, evidence, engine22: null, engine18: null, bars5m, price, now: t + 30000, ...over });
const b5 = (s, o, h, l, c) => ({ startMs: s, closeTimeMs: s + 5 * M, open: o, high: h, low: l, close: c });
const longHeld = () => { let r = stepD(null, T, evd([cnd("LONG", "MIDLINE_HOLD", T)])); return stepD(r.state, T + M, evd([cnd("LONG", "MIDLINE_HOLD", T)])); };

test("rule 7: one lower low does not cancel a LONG; weakening downgrades (1 sign) or holds entry (2+ signs), never cancels", () => {
  let r = longHeld();
  assert.equal(r.direction, "LONG"); assert.equal(r.grade, "A++");
  // A red 5m bar making a lower low but closing above the midline and the anchor: an ordinary pullback.
  r = stepD(r.state, T + 6 * M, evd(), 7023, [b5(T + M, 7026, 7026.5, 7021, 7022)]);
  assert.equal(r.direction, "LONG", "one lower low is not invalidation");
  assert.deepEqual(r.weakening, ["PULLBACK"]); assert.equal(r.grade, "A"); assert.equal(r.directionalConviction.state, "WEAKENING");
  // Compression + slowing progress: 2 signs -> entry held, call stands.
  const bars = [b5(T + M, 7026, 7026.5, 7021, 7022), b5(T + 6 * M, 7022, 7023, 7021.5, 7022.5), b5(T + 11 * M, 7022.5, 7023, 7022, 7022.25)];
  r = stepD(r.state, T + 16 * M, evd(), 7022.5, bars);
  assert.equal(r.direction, "LONG");
  assert.ok(r.weakening.length >= 2, String(r.weakening));
  const e = checkEntry({ decision: r, visit: { active: true, startedAtMs: T - 60 * M, approachSide: "BELOW" }, location: { zone: G, priceInZoneOrBand: true }, zone: {}, bars1m: [], bars5m: bars, bars10m: [], price: 7022.5, now: T + 16 * M + 30000 });
  assert.ok(e.blockers.some((x) => x.code === "WEAKENING_HOLD_ENTRY" && x.rule === 7));
  // Opposite path A evidence without opposing 5m control: mixed evidence (weakening), not a cancel.
  r = stepD(longHeld().state, T + 6 * M, evd([], [cnd("SHORT", "NORMAL_DEVELOPMENT", T + 6 * M, { path: "A" })]), 7023);
  assert.equal(r.direction, "LONG"); assert.ok(r.weakening.includes("MIXED_EVIDENCE"));
});

test("rule 7 invalidation cancels at once: genuine opposing control, reaction anchor; R2: no zone-break / failed-breakout cancel, a sweep is evidence only", () => {
  let r = stepD(longHeld().state, T + 6 * M, evd([], [cnd("SHORT", "NORMAL_DEVELOPMENT", T + 6 * M, { path: "A" })], { observedControl: { side: "SELLERS", tf: "5m" } }), 7023);
  assert.equal(r.direction, "NEUTRAL"); assert.ok(r.reasonCodes.includes("GENUINE_OPPOSING_CONTROL_RULE7"));
  r = stepD(longHeld().state, T + 6 * M, evd([], [cnd("SHORT", "MIDLINE_HOLD", T + 6 * M)]), 7023);
  assert.ok(r.reasonCodes.includes("GENUINE_OPPOSING_CONTROL_RULE7"), "a path C reaction is renewed control");
  r = stepD(longHeld().state, T + 6 * M, evd(), 7021, [b5(T + M, 7022, 7022.5, 7016, 7017.5)]);
  assert.ok(r.reasonCodes.includes("REACTION_ANCHOR_BROKEN_RULE20"));
  // R2: a zone summary carrying an old break + reclaim, or a sweep, changes nothing on its own.
  const fb = { defense: {}, brk: { direction: "UP", edge: 7040, atMs: T + 3 * M, reclaimedAtMs: T + 6 * M } };
  r = stepD(longHeld().state, T + 6 * M, evd(), 7036, [], { zone: fb });
  assert.equal(r.direction, "LONG"); assert.ok(!r.reasonCodes.includes("FAILED_BREAKOUT_RECLAIMED_RULE7"));
  r = stepD(longHeld().state, T + 6 * M, evd(), 7036, [], { zone: { defense: {}, lastSweep: { direction: "UP", edge: 7040, atMs: T + 6 * M, defenders: "SELLERS" } } });
  assert.equal(r.direction, "LONG", "a wick above the top (sweep) is evidence, not a cancel");
});

test("published separately: observedControl, directionalConviction, entryEligibility, openTradeDirection (v7 never changes it)", () => {
  const { outs } = walkDay(R.powerfulMoveUp, R.ZB, "07:10", "07:25", { extra: { openTradeDirection: "SHORT" } });
  const o = outs.find((x) => x.direction === "LONG");
  assert.ok(o.observedControl && o.observedControl.side);
  assert.equal(o.directionalConviction.direction, "LONG");
  assert.equal(o.entryEligibility.ok, o.entryOk === "yes");
  assert.deepEqual(o.openTradeDirection, { direction: "SHORT", source: "IN_PROCESS", v7ChangesIt: false });
  assert.equal(walkDay(R.powerfulMoveUp, R.ZB, "07:10", "07:12").outs[0].openTradeDirection.source, "NOT_PROVIDED");
});

// ------------------------------------------------------------ 5. near-midline A++ / P3
test("Nov 30 P3: all three midline pullbacks are caught as LONG A++ (near, near, exact touch), at every cadence", () => {
  const windows = [["05:00", "05:30", "NEAR"], ["06:30", "07:05", "NEAR"], ["08:30", "08:59", "EXACT"]];
  for (const [label, r] of runs((o) => walkDay(R.nov30ThreePullbacks, R.NOV30Z, "04:30", "08:59", o))) {
    for (const [a, b, touch] of windows) {
      const l = r.outs.find((o) => o.hhmm >= a && o.hhmm <= b && o.direction === "LONG" && o.entryOk === "yes");
      assert.ok(l, `${label}: missed the ${a} pullback`);
      assert.equal(l.grade, "A++", `${label} ${a}`); assert.equal(l.subtype, "MIDLINE_HOLD", `${label} ${a}`);
      assert.equal(l.zoneLab.midlineTouch, touch, `${label} ${a}`);
      assert.ok(l.midline.distancePctOfWidth <= ENGINE3_V7_CONFIG.evidence.nearMidlineMaxPctOfWidth);
    }
    assert.ok(r.outs.every((o) => !(o.direction === "SHORT" && o.entryOk === "yes")), label);
  }
});

test("near-midline needs renewed control: a pivot near the midline with no response bar is not A++ on memory alone", () => {
  const { outs } = walkDay(R.nov30ThreePullbacks, R.NOV30Z, "04:30", "05:14");
  assert.ok(outs.every((o) => o.direction !== "LONG"), "no LONG before the 05:10 response bar completes");
});

// ------------------------------------------------------------ 6. rule 3 defense quality
test("rule 3 defense quality: rises over tests 1-3; from test 4 falls on shrinking bounces + lower highs (Case 002 shape), holds when bounces stay strong", () => {
  const zone = zoneGeometry({ low: 7420.25, high: 7445.25 });
  const run = (weakening) => {
    const bars = R.defenseBars({ weakening });
    const conf = [];
    let st = null;
    for (let i = 1; i <= bars.length; i++) {
      const r = updateZoneState({ prior: st, zone, bars5m: [], bars10m: bars.slice(0, i), now: bars[i - 1].closeTimeMs });
      st = r.state;
      const d = r.view.defense["10m|BOTTOM"];
      if (d?.count && (!conf.length || conf.at(-1).count !== d.count)) conf.push({ count: d.count, c: d.quality.confidence, state: d.quality.state, signs: d.quality.signs });
    }
    return conf;
  };
  const weak = run(true), strong = run(false);
  assert.deepEqual(weak.slice(0, 3).map((x) => x.c), [0.4, 0.7, 1], "rises 1 -> 3");
  assert.equal(weak[3].count, 4);
  assert.equal(weak[3].state, "WEAKENING");
  assert.ok(weak[3].signs.includes("SHRINKING_BOUNCE") && weak[3].signs.includes("LOWER_HIGHS_PRESSING"), String(weak[3].signs));
  assert.ok(weak[3].c < 1);
  assert.equal(strong[3].state, "HOLDING"); assert.equal(strong[3].c, 1, "no automatic decay by count");
  // A close through resets; a reclaim needs fresh defense.
  const bars = [...R.defenseBars({ weakening: false })];
  const last = bars.at(-1);
  bars.push({ startMs: last.closeTimeMs, closeTimeMs: last.closeTimeMs + 600000, open: last.close, high: last.close + 0.5, low: 7415, close: 7416, volume: 1000 });
  const r = updateZoneState({ zone, bars5m: [], bars10m: bars, now: bars.at(-1).closeTimeMs });
  assert.equal(r.view.defense["10m|BOTTOM"].count, 0); assert.equal(r.view.defense["10m|BOTTOM"].quality.confidence, 0);
});

// ------------------------------------------------------------ 7. sweep / failed break / consolidation / double counting
test("a successful sweep -> fresh qualification (R2): the sweep is evidence only; the SHORT ends on genuine opposing control at the midline (rule 7), a fresh LONG qualifies by 07:50; never SHORT after", () => {
  for (const [label, r] of runs((o) => walkDay(R.sweepThenLong, R.ZB, "06:30", "07:59", o))) {
    const l = r.outs.find((o) => o.hhmm >= "07:15" && o.direction === "LONG");
    assert.ok(l && l.hhmm <= "07:50", `${label}: no fresh LONG after the sweep`);
    assert.ok(r.outs.filter((o) => o.hhmm >= l.hhmm).every((o) => o.direction !== "SHORT"), label);
    assert.ok(r.outs.some((o) => o.zone?.lastSweep?.direction === "DOWN"), `${label}: the sweep is recorded`);
    // R2: no zone-broken / rejection state; the sweep never cancels by itself.
    const end = r.outs.find((o) => /SHORT cancelled/.test(o.reason ?? ""));
    assert.ok(end && end.hhmm < l.hhmm, `${label}: the SHORT is cancelled before the LONG`);
    assert.match(end.reason, /rule 7|rule 20/, label);
    assert.ok(r.outs.filter((o) => o.hhmm < end.hhmm && o.zone?.lastSweep).every((o) => o.direction === "SHORT"), `${label}: the sweep alone does not cancel`);
    assert.ok(r.outs.every((o) => o.zone?.status === undefined), `${label}: no zone status in R2`);
    assert.ok(r.outs.some((o) => o.direction === "LONG" && o.entryOk === "yes"), `${label}: never entry OK`);
  }
});

test("midline consolidation (two-sided) = NEUTRAL; the midline siren is switched off (filter a, research flag)", () => {
  for (const [label, r] of runs((o) => walkDay(R.midlineConsolidation, R.ZB, "06:58", "08:07", o))) {
    assert.ok(r.outs.every((o) => !isCall(o)), `${label}: ${brief(r.outs)}`);
    const late = r.outs.filter((o) => o.hhmm >= "07:30");
    assert.ok(late.every((o) => o.watch.state === "NONE" || o.watch.level !== "MIDLINE"), label);
    assert.ok(late.some((o) => (o.watch.suppressed ?? []).some((x) => /TWO_SIDED_MIDLINE/.test(x))), `${label}: suppression is published`);
  }
  // With the flag off the siren is allowed again (owner-open research flag).
  const cfg = { ...ENGINE3_V7_CONFIG, decision: { ...ENGINE3_V7_CONFIG.decision, sirenSuppressTwoSidedMidline: false } };
  const off = walkDay(R.midlineConsolidation, R.ZB, "06:58", "08:07", { config: cfg }).outs;
  assert.ok(off.some((o) => o.watch.level === "MIDLINE"));
  assert.equal(ENGINE3_V7_CONFIG.decision.sirenSuppressAfterOppositeSweepHeld, undefined, "filter (b) was withdrawn");
});

test("the same evidence across cycles never double-counts: heldCycles = persistence, confirmations = distinct facts", () => {
  let r = stepD(null, T, evd([cnd("LONG", "MIDLINE_HOLD", T)]));
  for (let k = 1; k <= 5; k++) r = stepD(r.state, T + k * M, evd([cnd("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "LONG"); assert.equal(r.heldCycles, 6);
  assert.equal(r.confirmations, 1, "one fact, however many cycles");
  r = stepD(r.state, T + 7 * M, evd([cnd("LONG", "MIDLINE_HOLD", T), cnd("LONG", "REPEATED_DEFENSE", T + 7 * M)]));
  assert.equal(r.confirmations, 2, "a new distinct fact counts once");
  // Pipeline: the ledger never holds the same fact id twice.
  const { outs } = walkDay(F.case001, F.DEC2, "06:50", "08:10");
  for (const o of outs) { const ids = (o.evidence?.ledger ?? []).map((x) => x.id); assert.equal(new Set(ids).size, ids.length, o.hhmm); }
});

// ------------------------------------------------------------ 8. Engine 3 / Engine 4 ordering
test("Engine 3 / 4 ordering: approval needs both held, either first; Engine 3 cancelling before Engine 4 confirms never approves", () => {
  const { outs } = walkDay(F.case001, F.DEC2, "06:50", "07:20", { v2: { nearestBelow: F.DEC2_NEXT_BELOW } });
  // Valid Strategy 1 identity (the #518 gate checks it; the old fixture lacked it and failed on main too).
  const CAND = { candidateId: "C1", zoneId: "Z1", setupClass: "NEGOTIATED_ZONE_ROTATION", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2" };
  const e4 = (dir, ok) => ({ confirmed: ok, direction: dir, blockers: ok ? [] : ["ENGINE4_NOT_YET"] });
  const gate = (o, conf) => evaluateEngine3V7LiveGate({ v7: { ...o, health: { ok: true } }, engine4Confirm: conf, engine26LocationCandidate: CAND, evaluationTimeMs: o.now });
  const e3first = outs.map((o) => gate(o, e4("SHORT", o.hhmm >= "07:06")).approved);
  const e4first = outs.map((o) => gate(o, e4("SHORT", true)).approved);
  const t1 = outs.findIndex((o, i) => e3first[i]), t2 = outs.findIndex((o, i) => e4first[i]);
  assert.equal(outs[t2].hhmm, outs.find((o) => o.direction === "SHORT" && o.entryOk === "yes").hhmm, "Engine 4 first: approval when Engine 3 holds");
  assert.equal(outs[t1].hhmm, "07:06", "Engine 3 first: approval when Engine 4 confirms");
  // Engine 3 gone (cancelled / NEUTRAL) when Engine 4 confirms: no approval.
  assert.ok(outs.filter((o) => !(o.direction === "SHORT")).every((o) => !gate(o, e4("SHORT", true)).approved));
  assert.ok(outs.every((o) => !gate(o, e4("LONG", true)).approved), "Engine 4 in the other direction never approves");
});

// ------------------------------------------------------------ 9. EMA10 out of entry checks
test("EMA10: a big gap from the 10m EMA10 during a hard move is not 'too late'; too late is geometry only; EMA10 travel is context", () => {
  const tens = Array.from({ length: 14 }, (_, i) => ({ startMs: T - (15 - i) * 600000, closeTimeMs: T - (14 - i) * 600000, open: 6960, high: 6962, low: 6958, close: 6960 }));
  const visit = { active: true, startedAtMs: T - 60 * M, approachSide: "BELOW" };
  const d = { direction: "LONG", heldCycles: 2, subtype: "MOMENTUM", establishedPrice: 7024, establishedAtMs: T - 5 * M, lastSupportCloseMs: T, fastFlip: false, weakening: [] };
  const far = checkEntry({ decision: d, visit, location: { zone: G, priceInZoneOrBand: true, nearestAbove: { low: 7120, high: 7160 } }, zone: {}, bars1m: [], bars5m: [], bars10m: tens, price: 7030, now: T + 30000 });
  assert.ok(far.ema10.ema10 < 6970, "price is ~60 pts above the 10m EMA10");
  assert.ok(!far.blockers.some((b) => b.code === "TOO_LATE"), JSON.stringify(far.blockers));
  assert.equal(far.tooLate.basis, "RR_NOW_VS_TARGET"); assert.equal(far.tooLate.late, false);
  assert.equal(far.ema10.contextOnly, true);
  assert.equal(ENGINE3_V7_CONFIG.entry.tooLateEma10PctOfWidth, undefined, "the EMA10-distance rule is gone");
  const src = fs.readFileSync(new URL("../logic/engine3/v7/entryChecks.js", import.meta.url), "utf8");
  assert.ok(!/emaGap/.test(src));
});

// ------------------------------------------------------------ 10. fib + zone siren (tonight's card)
const CARD_T = Date.parse("2026-12-03T02:00:00Z"); // 19:00 AZ Dec 2
const bar10 = (i, c) => ({ startMs: CARD_T - (20 - i) * 600000, closeTimeMs: CARD_T - (19 - i) * 600000, open: c + 1, high: c + 2, low: c - 1, close: c });
const fibAt = (price, closes = [7395]) => buildFibSiren({ fib: normalizeEngine22Fib({ engine22WaveStrategy: R.cardWaveStrategy(), now: CARD_T }),
  zones: [zoneGeometry(R.CARD_ZONE)], price, bars10m: closes.map((c, i) => bar10(i, c)), now: CARD_T });

test("fib siren, tonight's card: no siren at 7,390.50; siren #1 7,377.5-7,380.5 (1.272 + zone top + A low); #2 7,342.75-7,361 after the top fails; off after a 10m close below 7,340.50", () => {
  const f = normalizeEngine22Fib({ engine22WaveStrategy: R.cardWaveStrategy(), now: CARD_T });
  assert.equal(f.available, true); assert.equal(f.legDirection, "DOWN");
  const s0 = fibAt(7390.5);
  assert.equal(s0.state, "ARMED", "7,390.50 (1.000) is outside the band: no siren"); assert.equal(s0.text, null);
  assert.deepEqual(s0.band, { low: 7377.5, high: 7380.5 });
  const w = fibAt(7384);
  assert.equal(w.state, "WATCH"); assert.equal(w.turnDirection, "LONG");
  assert.match(w.text, /^LONG forming at 7377\.5-7380\.5: /);
  for (const lv of ["C 1.272 7377.5", "zone top 7378.5", "A low 7380.5"]) assert.ok(w.text.includes(lv), `${lv} in ${w.text}`);
  assert.ok(w.confluences >= 3 && w.strong);
  const s1 = fibAt(7379);
  assert.equal(s1.state, "SIREN"); assert.equal(s1.stage, 1); assert.match(s1.text, /price in the band/);
  // The top fails: a completed 10m close below the band.
  const s2 = fibAt(7356, [7395, 7383, 7370]);
  assert.equal(s2.stage, 2); assert.equal(s2.state, "SIREN");
  assert.deepEqual(s2.band, { low: 7342.75, high: 7361 });
  for (const lv of ["C 1.618 7361", "C 2.000 7342.75", "midline 7351.88", "W4 0.382 7350"]) assert.ok(s2.text.includes(lv), `${lv} in ${s2.text}`);
  assert.equal(fibAt(7366, [7395, 7383, 7370]).state, "WATCH", "approaching band 2");
  const killed = fibAt(7345, [7395, 7370, 7339]);
  assert.equal(killed.state, "OFF"); assert.equal(killed.reason, "COUNT_KILLED_10M_CLOSE"); assert.equal(killed.kill.price, 7340.5);
  // A wick below the kill level (close above it) does not kill.
  assert.notEqual(buildFibSiren({ fib: f, zones: [zoneGeometry(R.CARD_ZONE)], price: 7345, bars10m: [{ ...bar10(1, 7344), low: 7338 }], now: CARD_T }).state, "OFF");
});

test("fib siren: mirror for shorts; Engine 22 unavailable = OFF + health flag; never a call", () => {
  const mid = 7400; // mirror everything around 7,400
  const m = (x) => 2 * mid - x;
  const fib = { available: true, legDirection: "UP", wave: "C", targets: [[1, 7390.5], [1.272, 7377.5], [1.618, 7361], [2, 7342.75]].map(([r, p]) => ({ ratio: r, price: m(p), label: `C ${r.toFixed(3)}` })),
    refs: [{ price: m(7380), label: "W4 0.236" }, { price: m(7350), label: "W4 0.382" }, { price: m(7380.5), label: "A low" }, { price: m(7359.25), label: "owner early warning" }],
    kills: [{ price: m(7340.5), when: "CLOSE_ABOVE" }], fromMs: null, countInvalid: false };
  const z = zoneGeometry({ low: m(R.CARD_ZONE.high), high: m(R.CARD_ZONE.low) });
  const s = buildFibSiren({ fib, zones: [z], price: m(7379), bars10m: [], now: CARD_T });
  assert.equal(s.state, "SIREN"); assert.equal(s.turnDirection, "SHORT");
  assert.deepEqual(s.band, { low: m(7380.5), high: m(7377.5) });
  assert.equal(buildFibSiren({ fib, zones: [z], price: m(7390.5), bars10m: [], now: CARD_T }).state, "ARMED");
  const off = buildFibSiren({ fib: normalizeEngine22Fib({ engine22WaveStrategy: null, now: CARD_T }), zones: [z], price: 7379, now: CARD_T });
  assert.equal(off.state, "OFF"); assert.equal(off.health, "ENGINE22_FIB_UNAVAILABLE");
  const invalid = R.cardWaveStrategy(); invalid.currentWavelength.ownerNov29LowerDegree.submicro.ownerCountStatus = "INVALIDATED";
  assert.equal(buildFibSiren({ fib: normalizeEngine22Fib({ engine22WaveStrategy: invalid, now: CARD_T }), zones: [zoneGeometry(R.CARD_ZONE)], price: 7379, now: CARD_T }).reason, "ENGINE22_COUNT_INVALID");
  // In the pipeline: the fib siren is published and never changes a direction, grade or entry.
  // Sentinel #536 finding 1: tonight's card (B with no publish time) fed to a morning replay no longer shows its B
  // to the grade or to the A++ GO, so the plain card is used again (no workaround).
  const base = walkDay(F.case001, F.DEC2, "06:50", "08:10", { v2: { nearestBelow: F.DEC2_NEXT_BELOW } }).outs;
  const withFib = walkDay(F.case001, F.DEC2, "06:50", "08:10", { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: { engine22WaveStrategy: R.cardWaveStrategy() } }).outs;
  assert.deepEqual(withFib.map((o) => [o.direction, o.entryOk]), base.map((o) => [o.direction, o.entryOk]));
  assert.ok(withFib.every((o) => o.fibSiren && o.fibSiren.notACall === true));
  assert.ok(withFib.some((o) => o.fibSiren.state !== "OFF"), "the card is read in-process from the wave strategy");
});

test("rule 13 at the C end: inside the fib-siren band (count alive) the grading trend is the NEXT wave: LONG at 7,377.5-7,380.5 with buyers winning is graded UP, a SHORT down; elsewhere in C the C leg's direction stays", () => {
  // Sentinel #536 finding 1: the C-leg trend grades only when the B has a real publish time (10:25 AZ).
  const card = R.cardWaveStrategy({ bPublishFromUtc: R.CARD_B_PUBLISHED_UTC });
  const zone = zoneGeometry(R.CARD_ZONE);
  const e22 = normalizeEngine22Submicro({ engine22WaveStrategy: card, now: CARD_T });
  // Sentinel #519 finding 7: the owner-marked B (06:30) does not age out at 6 h: at 19:00 AZ the card still
  // gives wave C, trend DOWN; only the "wave end at the zone" raise ages out.
  assert.equal(e22.trendDirection, "DOWN"); assert.equal(e22.wave, "C"); assert.equal(e22.waveEnd, null);
  const e22C = { ...e22, available: true, trendDirection: "DOWN" }; // C leg down (B known)
  const grade = (dir, price, closes = [7395]) => {
    const siren = buildFibSiren({ fib: normalizeEngine22Fib({ engine22WaveStrategy: card, now: CARD_T }), zones: [zone], price, bars10m: closes.map((c, i) => bar10(i, c)), now: CARD_T });
    const eg = { ...e22C, fibTurn: siren.state === "SIREN" ? { turnDirection: siren.turnDirection } : null };
    const c = { direction: dir, path: "C", subtype: "REPEATED_DEFENSE", tf: "10m", level: dir === "LONG" ? "TOP" : "BOTTOM", anchor: 7376, facts: [{ id: "f" }], latestEvidenceCloseMs: CARD_T - M, earliestEvidenceCloseMs: CARD_T - M };
    const args = (prior, t) => ({ prior, visit: { active: true, visitId: "V", startedAtMs: CARD_T - 30 * M, approachSide: "ABOVE", newBarCloseMs: t },
      location: { zone, price, position: "TOP_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL" }, zone: { defense: {} },
      evidence: { candidates: { LONG: dir === "LONG" ? [c] : [], SHORT: dir === "SHORT" ? [c] : [] }, rule19: {}, blocks: {}, chop: { chop: false } }, engine22: eg, bars5m: [], price, now: t + 30000 });
    const a = decide(args(null, CARD_T - M));
    return { siren: siren.state, r: decide(args(a.state, CARD_T)) };
  };
  const inBand = grade("LONG", 7379);
  assert.equal(inBand.siren, "SIREN"); assert.equal(inBand.r.direction, "LONG");
  assert.equal(inBand.r.grade, "A++", "base A (defense at the top edge) raised: next wave W5 UP");
  assert.ok(inBand.r.gradeNotes.some((n) => /next wave/.test(n) && /raised/.test(n)));
  assert.equal(grade("SHORT", 7379).r.grade, "B", "a SHORT in the band is graded down");
  const above = grade("LONG", 7386);
  assert.notEqual(above.siren, "SIREN"); assert.equal(above.r.grade, "B", "elsewhere in C the C leg (DOWN) is the trend");
  assert.equal(grade("LONG", 7345, [7395, 7370, 7339]).r.grade, "B", "count killed: no next-wave raise");
});

test("rule 13 mirror: at the end of an UP corrective leg (in the band) a SHORT is graded UP and a LONG down", () => {
  const T0 = CARD_T, G2 = zoneGeometry({ low: 7421.5, high: 7474.75 });
  const go = (dir) => {
    const e = { available: true, phase: "CORRECTION", trendDirection: "UP", fibTurn: { turnDirection: "SHORT" } };
    const c = { direction: dir, path: "C", subtype: "REPEATED_DEFENSE", tf: "10m", level: "TOP", anchor: 7476, facts: [{ id: "f" }], latestEvidenceCloseMs: T0 - M, earliestEvidenceCloseMs: T0 - M };
    const args = (prior, t) => ({ prior, visit: { active: true, visitId: "V", startedAtMs: T0 - 30 * M, approachSide: "BELOW", newBarCloseMs: t },
      location: { zone: G2, price: 7422.5, position: "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL" }, zone: { defense: {} },
      evidence: { candidates: { LONG: dir === "LONG" ? [c] : [], SHORT: dir === "SHORT" ? [c] : [] }, rule19: {}, blocks: {}, chop: { chop: false } }, engine22: e, bars5m: [], price: 7422.5, now: t + 30000 });
    return decide(args(decide(args(null, T0 - M)).state, T0));
  };
  assert.equal(go("SHORT").grade, "A++"); assert.equal(go("LONG").grade, "B");
});


// ------------------------------------------------------------ Sentinel #519 regressions (probes /tmp/probe/*.mjs, re-made here)
const ZS = { low: 7000, high: 7040, midline: 7020 };
// chop2.mjs: slow arrival, then 8 swings of +-amp around the midline (legs of `leg` bars + 2 overshoot bars).
function swingChop(amp = 6, leg = 5) {
  const t0 = az("2026-11-04", "05:00");
  const s = [...F.quiet(6985, 120, 0.75), ...F.ramp(6986, 7014, 25).map((c) => ({ c, w: 0.3 }))];
  const lo = 7020 - amp, hi = 7020 + amp;
  for (let k = 0; k < 8; k++) {
    s.push(...F.ramp(lo, hi, leg).map((c) => ({ c, w: 0.25 })), { c: hi + 1.5, w: 0.2 }, { c: hi + 2.5, w: 0.2 });
    s.push(...F.ramp(hi + 2.5, lo, leg).map((c) => ({ c, w: 0.25 })), { c: lo - 1.5, w: 0.2 }, { c: lo - 2.5, w: 0.2 });
  }
  return { t0, b1: F.series(t0, 6985, s), n: s.length };
}
// pm.mjs: the powerful move with one small counter bar every `noise`-th bar of the climb.
function noisyPowerfulMove(noise) {
  const t0 = az("2026-11-04", "05:00");
  const s = [...F.quiet(6985, 120, 0.75), ...F.ramp(6987, 7016, 8).map((c) => ({ c, w: 0.4 }))];
  F.ramp(7017, 7033, 22).forEach((c, i) => s.push(noise && i % noise === noise - 1 ? { c: c - 1.2, w: 0.4 } : { c, w: noise ? 0.5 : 0.25 }));
  s.push(...F.quiet(7033, 10, 0.4));
  return { t0, b1: F.series(t0, 6985, s), n: s.length };
}
const CAD = [{}, { window: 120, step: 3, secs: 30 }, { window: 120, step: 3, secs: 50 }, { window: 120, step: 4, secs: 15 }];

test("Sentinel #519-1 (R2): swing chop around the midline (+-6/+-8, 5- and 4-bar legs): at most one call, on the first legs only, cancelled by rule 20; nothing new and no entry once the range shows (rule 10 midline chop); the flag is published", () => {
  // R2 (owner Dec 2): "contested" is only a 10m test won by the other side. The R1 5m-cross contested read that
  // blocked the very first leg is gone; the first leg up off the arrival can be called (1m / 4m cadences), and it
  // must be cancelled by rule 20 when the leg fails. Once the 5m closes cross the midline (beyond the 0.5 pt hold
  // band) 3+ times in 12 bars (rule 10 midline chop) nothing new qualifies.
  for (const [amp, leg] of [[6, 5], [6, 4], [8, 5]]) {
    const { t0, b1, n } = swingChop(amp, leg);
    for (const cfg of CAD) {
      const { outs } = F.walk({ b1, t0, from: 125, to: n - 1, zone: ZS, ...cfg });
      const eps = outs.filter((o, i) => isCall(o) && (i === 0 || outs[i - 1].direction !== o.direction));
      const tag = `+-${amp}/${leg} ${JSON.stringify(cfg)}: ${eps.slice(0, 3).map(F.brief).join(" | ")}`;
      assert.ok(eps.length <= 1, tag);
      for (const e of eps) {
        assert.ok(e.hhmm <= "07:40" && e.direction === "LONG", `first leg only: ${tag}`);
        const end = outs.find((o) => o.now > e.now && !isCall(o));
        // 4-min cadence on 4-bar legs samples the same leg phase every cycle (aliasing): the cancel can take
        // until the next 5m close beyond the band, still before the range repeats a third time.
        assert.ok(end && end.hhmm <= "07:55", `the failed first leg is cancelled: ${tag}`);
      }
      // After the first swing has shown the range nothing new qualifies, and a call held from before gives no
      // entry (rule 10 midline chop blocks entries).
      assert.ok(outs.filter((o, i) => o.hhmm >= "07:45" && isCall(o) && (i === 0 || outs[i - 1].direction !== o.direction)).length === 0, `${tag}: new call after 07:45`);
      const later = outs.filter((o) => o.hhmm >= "07:45" && isCall(o) && o.entryOk === "yes");
      assert.equal(later.length, 0, `${tag} later: ${later.slice(0, 2).map(F.brief).join(" | ")}`);
      assert.ok(outs.some((o) => o.evidence?.midline?.chop5m === true), "the midline chop flag is published");
      assert.ok(outs.every((o) => o.evidence?.midline?.contested !== true), "no 10m flip in the fixture: never contested");
    }
  }
});

test("Sentinel #519-2: the powerful move with a small counter bar every 5th / 4th / 3rd bar is still caught at 1, 3 and 4 min cadence", () => {
  for (const noise of [5, 4, 3]) {
    const { t0, b1, n } = noisyPowerfulMove(noise);
    for (const cfg of CAD) {
      const { outs } = F.walk({ b1, t0, from: 115, to: n - 1, zone: ZS, ...cfg });
      const f = outs.find((o) => o.direction === "LONG" && o.entryOk === "yes");
      assert.ok(f && f.hhmm <= "07:30", `noise ${noise} ${JSON.stringify(cfg)}: missed`);
      assert.ok(outs.every((o) => o.direction !== "SHORT"));
    }
  }
});

test("Sentinel #519-3: the fib siren is bounded both sides: below the band or the kill level = THROUGH (no siren, no grade raise) before the 10m close", () => {
  const t = fibAt(7370);
  assert.equal(t.state, "THROUGH"); assert.equal(t.text, null);
  assert.equal(fibAt(7330).state, "THROUGH", "below the kill level, no 10m close yet");
  assert.equal(fibAt(7330, [7395, 7383, 7370]).reason, "BELOW_KILL_LEVEL_WAITING_FOR_10M_CLOSE");
  assert.equal(fibAt(7376).state, "SIREN", "inside the band tolerance");
  // A future card (replay) is never read.
  const later = R.cardWaveStrategy();
  assert.equal(normalizeEngine22Fib({ engine22WaveStrategy: later, now: Date.parse("2026-12-02T13:00:00Z") }).reason, "ENGINE22_FIB_CARD_FROM_THE_FUTURE");
});

test("Sentinel #519-4: Case 001 short 2 keeps its whole entry window 08:01-08:10 (pullback + chop are one family)", () => {
  const { outs } = walkDay(F.case001, F.DEC2, "05:50", "08:20", { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) /* R3: as live (B not known) */ }) });
  const w = outs.filter((o) => o.hhmm >= "08:01" && o.hhmm <= "08:10");
  assert.equal(w.length, 10);
  for (const o of w) assert.equal(o.entryOk, "yes", `${o.hhmm}: ${o.entry.blockers.map((b) => b.code)}`);
  const w1 = outs.filter((o) => o.hhmm >= "07:01" && o.hhmm <= "07:14");
  for (const o of w1) { assert.equal(o.entryOk, "yes", o.hhmm); assert.equal(o.grade, "A", `${o.hhmm}: short 1 stays A (R3 rule 2: no wave end known = A)`); }
});

test("Sentinel #519-5: a sub-1-pt deeper poke is not DEEPER_PENETRATION (tolerance in config)", () => {
  const zone = zoneGeometry({ low: 7420.25, high: 7445.25 });
  const bars = R.defenseBars({ weakening: false });
  const last = bars.at(-1);
  bars[bars.length - 1] = { ...last, low: 7420.25 - 0.25 - 0.75 }; // 0.75 deeper than the earlier probes
  const r = updateZoneState({ zone, bars5m: [], bars10m: bars, now: bars.at(-1).closeTimeMs });
  assert.ok(!r.view.defense["10m|BOTTOM"].quality.signs.includes("DEEPER_PENETRATION"));
  assert.equal(ENGINE3_V7_CONFIG.zoneState.defensePenetrationTolPts, 1);
  bars[bars.length - 1] = { ...last, low: 7420.25 - 0.25 - 1.5 };
  const d = updateZoneState({ zone, bars5m: [], bars10m: bars, now: bars.at(-1).closeTimeMs }).view.defense["10m|BOTTOM"];
  assert.ok(d.quality.signs.includes("DEEPER_PENETRATION"));
});

test("Sentinel #519-6: a 3rd seller defense of the TOP edge while a LONG holds above the midline with buyers in control = weakening, not a cancel", () => {
  const e = (S, oc = "BUYERS") => ({ ...evd([cnd("LONG", "MIDLINE_HOLD", T)], S), observedControl: { side: oc, tf: "5m" } });
  const top = cnd("SHORT", "REPEATED_DEFENSE", T + 20 * M, { level: "TOP", anchor: 7041 });
  let r = stepD(longHeld().state, T + 20 * M, e([top]), 7037);
  assert.equal(r.direction, "LONG", r.reasonCodes.join());
  assert.ok(r.weakening.includes("MIXED_EVIDENCE"));
  r = stepD(longHeld().state, T + 20 * M, e([top], "SELLERS"), 7037);
  assert.equal(r.direction, "NEUTRAL", "only when the observed control has flipped too");
});

test("Sentinel #519-7: owner-marked B keeps trend + label past 6 h until the count is killed (then no trend)", () => {
  for (const hh of ["12:45", "19:00"]) {
    const e = normalizeEngine22Submicro({ engine22WaveStrategy: R.cardWaveStrategy(), now: Date.parse(`2026-12-02T${hh}:00-07:00`) });
    assert.equal(e.wave, "C", hh); assert.equal(e.trendDirection, "DOWN", hh); assert.equal(e.waveEnd, null, `${hh}: the wave-end raise still ages out`);
  }
  assert.equal(ENGINE3_V7_CONFIG.decision.ownerWavePointsNoAge, true);
});

// ------------------------------------------------------------ Sentinel #519 re-review (probes bx.mjs, fn*.mjs, c1d.mjs)
test("Sentinel #519 re-review 1: once the wave is C (owner B live), a SHORT in the C leg is not graded down as 'into a B-wave extreme'; no double downgrade in the band", () => {
  const G2 = zoneGeometry({ low: 7400, high: 7420 });
  for (const hh of ["12:00", "19:00"]) {
    const T2 = Date.parse(`2026-12-02T${hh}:00-07:00`);
    // Sentinel #536 finding 1: "owner B live" = a B with a real publish time (10:25 AZ), not first seen by v7.
    const e22 = normalizeEngine22Submicro({ engine22WaveStrategy: R.cardWaveStrategy({ bPublishFromUtc: R.CARD_B_PUBLISHED_UTC }), now: T2 });
    const run = (dir, fibTurn = null) => {
      const c = { direction: dir, path: "C", subtype: "REPEATED_DEFENSE", tf: "10m", level: "MIDLINE", anchor: 7411, facts: [{ id: "f" }], latestEvidenceCloseMs: T2 - M, earliestEvidenceCloseMs: T2 - M };
      const a = (p, t) => ({ prior: p, visit: { active: true, visitId: "V", startedAtMs: T2 - 30 * M, approachSide: "ABOVE", newBarCloseMs: t }, location: { zone: G2, price: 7409, position: "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL" }, zone: { defense: {} },
        evidence: { candidates: { LONG: dir === "LONG" ? [c] : [], SHORT: dir === "SHORT" ? [c] : [] }, rule19: {}, blocks: {}, chop: { chop: false } }, engine22: { ...e22, fibTurn }, bars5m: [], price: 7409, now: t + 30000 });
      return decide(a(decide(a(null, T2 - M)).state, T2));
    };
    const s = run("SHORT");
    assert.equal(s.grade, "A++", hh); assert.ok(!s.gradeNotes.some((n) => /B-wave extreme/.test(n)), `${hh}: ${s.gradeNotes}`);
    const inBand = run("SHORT", { turnDirection: "LONG" });
    assert.equal(inBand.gradeNotes.filter((n) => /lowered/.test(n)).length, 1, `${hh}: one downgrade only: ${inBand.gradeNotes}`);
  }
});

function balanceThenBreakout(boxMin, approachBars = 20) {
  const t0 = az("2026-11-04", "05:00");
  const s = [...F.quiet(6985, 120, 0.75), ...F.ramp(6986, 7023, approachBars).map((c) => ({ c, w: 0.3 }))];
  for (let i = 0; i < boxMin; i++) s.push({ c: 7023 + (i % 2 ? 0.75 : -0.75), w: 0.4 });
  // Breakout with follow-through that stays inside the zone (below the far-edge entry limit 7,034).
  s.push(...F.ramp(7024.5, 7029.5, 6).map((c) => ({ c, w: 0.3 })), ...F.ramp(7029.75, 7032, 12).map((c) => ({ c, w: 0.25 })));
  return { t0, b1: F.series(t0, 6985, s), n: s.length, breakAt: 120 + approachBars + boxMin };
}
test("Sentinel #519 re-review 2: fast arrival, 15-30 min balance above the midline, then a breakout re-qualifies LONG (Path B) at 1/3/4 min cadence", () => {
  for (const box of [15, 30]) {
    const { t0, b1, n, breakAt } = balanceThenBreakout(box);
    for (const cfg of CAD) {
      const { outs } = F.walk({ b1, t0, from: 135, to: n - 1, zone: ZS, ...cfg });
      const after = outs.filter((o) => (o.now - t0) / M >= breakAt);
      const b = after.find((o) => o.direction === "LONG" && o.path === "B");
      assert.ok(b, `box ${box} ${JSON.stringify(cfg)}: the breakout has no direction`);
      assert.ok(b.evidence.blocks.LONG.balanceBreakout, "resolved by the balance-breakout read");
      assert.ok(after.every((o) => o.direction !== "SHORT"));
    }
    // Every minute, the breakout is entry OK before it reaches the far-edge limit.
    const { outs } = F.walk({ b1, t0, from: 135, to: n - 1, zone: ZS });
    assert.ok(outs.some((o) => (o.now - t0) / M >= breakAt && o.direction === "LONG" && o.path === "B" && o.entryOk === "yes"), `box ${box}: never entry OK`);
  }
});

test("Sentinel #519 re-review 3: Case 001's winning seller defense is not read as weakening on ANY timeframe (shallower attacker probes offset the bounce signs)", () => {
  const { outs } = walkDay(F.case001, F.DEC2, "06:30", "07:20", { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now) }) });
  for (const o of outs) for (const tf of ["5m", "10m"]) {
    const d = o.zone?.defense?.[`${tf}|MIDLINE`];
    if (d?.side === "SELLERS" && d.count > 0) assert.notEqual(d.quality.state, "WEAKENING", `${o.hhmm} ${tf}: ${JSON.stringify(d.quality.signs)}`);
  }
  const d5 = outs.find((o) => o.hhmm === "07:05").zone.defense["5m|MIDLINE"];
  assert.ok(d5.quality.strengthSigns.includes("SHALLOWER_PROBES")); assert.equal(d5.quality.confidence, 1);
  // The Case 002 shape (equal-depth probes, shrinking bounces, lower highs) still weakens.
  const zone = zoneGeometry({ low: 7420.25, high: 7445.25 });
  const bars = R.defenseBars({ weakening: true });
  assert.equal(updateZoneState({ zone, bars5m: [], bars10m: bars, now: bars.at(-1).closeTimeMs }).view.defense["10m|BOTTOM"].quality.state, "WEAKENING");
});

// ------------------------------------------------------------ Sentinel #519 re-review 2 (probe fb.mjs)
function failedBreakouts(kind, fast) {
  const t0 = az("2026-11-04", "05:00");
  const arrival = fast ? 12 : 40;
  const s = [...F.quiet(6985, 120, 0.75), ...F.ramp(6986, 7019, arrival).map((c) => ({ c, w: 0.3 }))];
  const box = (n) => { for (let i = 0; i < n; i++) s.push({ c: 7020 + (i % 2 ? 1.5 : -1.5), w: 0.5 }); };
  if (kind === "alternating") for (let k = 0; k < 4; k++) {
    box(15); s.push(...F.ramp(7022, 7029, 4).map((c) => ({ c, w: 0.3 })), { c: 7029.5, w: 0.3 }, { c: 7029.8, w: 0.3 }, { c: 7030, w: 0.3 }, ...F.ramp(7028, 7020, 4).map((c) => ({ c, w: 0.3 })));
    box(15); s.push(...F.ramp(7018, 7011, 4).map((c) => ({ c, w: 0.3 })), { c: 7010.5, w: 0.3 }, { c: 7010.2, w: 0.3 }, { c: 7010, w: 0.3 }, ...F.ramp(7012, 7020, 4).map((c) => ({ c, w: 0.3 })));
  } else for (let k = 0; k < 5; k++) {
    box(15); s.push(...F.ramp(7022, 7029, 3).map((c) => ({ c, w: 0.3 })), { c: 7029.5, w: 0.3 }, { c: 7030, w: 0.3 }, { c: 7030.3, w: 0.3 }, { c: 7030.5, w: 0.3 }, { c: 7030.4, w: 0.3 }, ...F.ramp(7028, 7019, 3).map((c) => ({ c, w: 0.3 })));
  }
  return { t0, b1: F.series(t0, 6985, s), n: s.length, boxFrom: 120 + arrival };
}
test("Sentinel #519 re-review 2: failed breakouts from a box around the midline (alternating / up only, slow / fast arrival) give 0 calls and 0 entry-OK after the arrival, at every cadence", () => {
  for (const kind of ["alternating", "upOnly"]) for (const fast of [false, true]) {
    const { t0, b1, n, boxFrom } = failedBreakouts(kind, fast);
    for (const cfg of CAD) {
      const { outs } = F.walk({ b1, t0, from: 125, to: n - 1, zone: ZS, ...cfg });
      // New call episodes that start after the arrival (an arrival call still held into the box is not one).
      const newCalls = outs.filter((o, i) => (o.now - t0) / M >= boxFrom && isCall(o) && i > 0 && outs[i - 1].direction !== o.direction);
      // Entry OK once the first box has formed (15 min), never again while breakouts fail.
      const after = outs.filter((o) => (o.now - t0) / M >= boxFrom + 15);
      assert.equal(newCalls.length, 0, `${kind}/${fast ? "fast" : "slow"} ${JSON.stringify(cfg)}: ${newCalls.slice(0, 2).map(F.brief).join(" | ")}`);
      assert.equal(after.filter((o) => o.entryOk === "yes").length, 0, `${kind}/${fast ? "fast" : "slow"} ${JSON.stringify(cfg)}: entry OK`);
    }
  }
});

test("Sentinel #519 re-review 2: a call made on a balance breakout is cancelled by a completed close back into the box (rule 7)", () => {
  const box = { boxHigh: 7024, boxLow: 7021 };
  const c = cnd("LONG", "MOMENTUM", T, { path: "B", level: null, anchor: 7019, breakoutBox: box });
  let r = stepD(null, T, evd([c]), 7027);
  r = stepD(r.state, T + M, evd([c]), 7027);
  assert.equal(r.direction, "LONG");
  const b1m = (i, close) => ({ startMs: T + i * M, closeTimeMs: T + (i + 1) * M, open: close + 0.5, high: close + 1, low: close - 0.5, close });
  r = decide({ prior: r.state, visit: { active: true, visitId: "V1", startedAtMs: T - 60 * M, approachSide: "BELOW", newBarCloseMs: T + 3 * M },
    location: { zone: G, price: 7023, position: "TOP_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL" }, zone: { defense: {} }, evidence: evd([c]),
    bars5m: [], bars1m: [b1m(2, 7023.5)], price: 7023, now: T + 3 * M + 30000 });
  assert.equal(r.direction, "NEUTRAL"); assert.ok(r.reasonCodes.includes("FAILED_BREAKOUT_BACK_IN_BOX_RULE7"));
});

test("Sentinel #519 re-review 2: the other-side 30 min block covers Path A as well as Path B; a real breakout from a one-sided box still qualifies", () => {
  assert.equal(ENGINE3_V7_CONFIG.evidence.momentumOppositeLockoutMs, 30 * M);
  assert.equal(ENGINE3_V7_CONFIG.evidence.pathBOppositeLockoutMs, undefined);
  // The breakout fixture: box above the midline, follow-through, holding.
  const { t0, b1, n } = balanceThenBreakout(15);
  const { outs } = F.walk({ b1, t0, from: 135, to: n - 1, zone: ZS, window: 120, step: 4, secs: 15 });
  assert.ok(outs.some((o) => o.direction === "LONG" && o.path === "B" && o.evidence.blocks.LONG.balanceBreakout));
});

test("Sentinel #519 re-review 3 (rule 3): attacker probes creeping deeper (each step under the tolerance) read as weakening, never as shallower", () => {
  const zone = zoneGeometry({ low: 7420.25, high: 7445.25 });
  const t = Date.parse("2026-12-02T18:00:00Z"), M10 = 600000, L = 7420.25;
  const b = (i, o, h, l, c) => ({ startMs: t + i * M10, closeTimeMs: t + (i + 1) * M10, open: o, high: h, low: l, close: c, volume: 1000 });
  const bars = [b(0, 7428, 7429, 7426, 7427)];
  let i = 1;
  for (const pen of [5, 1.0, 1.9, 2.8, 3.7]) {
    bars.push(b(i++, 7425, 7425.5, L - pen, L + 1));
    bars.push(b(i++, L + 1, L + 10, L + 0.75, L + 9.5));
    bars.push(b(i++, L + 9.5, L + 9.75, L + 3, L + 3.5));
  }
  const d = updateZoneState({ zone, bars5m: [], bars10m: bars, now: bars.at(-1).closeTimeMs }).view.defense["10m|BOTTOM"];
  assert.equal(d.count, 5);
  assert.ok(!d.quality.strengthSigns.includes("SHALLOWER_PROBES"), JSON.stringify(d.quality));
  assert.ok(d.quality.signs.includes("CREEPING_DEEPER"), JSON.stringify(d.quality.signs));
  assert.equal(d.quality.state, "WEAKENING");
});
