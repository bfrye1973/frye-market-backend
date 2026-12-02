// Engine 3 v7 (SHADOW) tests. SYNTHETIC fixtures only (tests/engine3V7.fixtures.js):
// made-up bars shaped from sanitized owner descriptions. No Replay snapshots, no
// licensed market bars. These are rule checks, not backtest results.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as F from "./engine3V7.fixtures.js";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_PROVENANCE, ENGINE3_V7_VERSION } from "../logic/engine3/v7/engine3V7Config.js";
import {
  buildEngine3V7, runEngine3V7Cycle, engine3V7ShadowEnabled, loadEngine3V7State, saveEngine3V7State,
  resetEngine3V7LogLimiter, ENGINE3_V7_LOG_PREFIX, completedBars, aggregate10m,
} from "../logic/engine3/v7/runEngine3V7.js";
import { readLocation, zoneGeometry } from "../logic/engine3/v7/location.js";
import { updateZoneState } from "../logic/engine3/v7/zoneState.js";
import { decide, normalizeEngine22Submicro, baseGrade } from "../logic/engine3/v7/decision.js";
import { checkEntry, entryTiming } from "../logic/engine3/v7/entryChecks.js";
import { attachEngine4AuthorizedReactionParticipation } from "../logic/engine4/buildAuthorizedReactionParticipation.js";
import { evaluateEngine6Strategy1Phase4Contract, resolveEngine3Strategy1Qualification } from "../logic/engine6/strategy1PermissionContract.js";
import { runReplayArchive } from "../jobs/archiveEsReplaySnapshot.js";

const { az, M, at } = F;
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";
const idx = (t0, day, hhmm) => { let ms = az(day, hhmm); if (ms < t0) ms += 86400000; return Math.round((ms - t0) / M); };
const azTime = (iso) => new Date(Date.parse(iso) - 7 * 3600000).toISOString().slice(11, 16);
const calls = (outs) => { let n = 0, prev = null; for (const o of outs) { const d = isCall(o) ? o.direction : null; if (d && d !== prev) n++; prev = d; } return n; };
const walkDay = (fixture, zone, from, to, opts = {}) => {
  const { t0, b1 } = fixture();
  const day = new Date(t0 - 7 * 3600000).toISOString().slice(0, 10);
  return { t0, b1, ...F.walk({ b1, t0, from: idx(t0, day, from), to: idx(t0, day, to), zone, ...opts }) };
};
const case001 = (opts = {}) => walkDay(F.case001, F.DEC2, "05:50", "08:20",
  { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now) }), ...opts });

// ------------------------------------------------------------ settings

test("settings: every threshold is labelled owner-locked, pre-registered or owner-open", () => {
  const leaves = [];
  const walk = (o, p) => { for (const [k, v] of Object.entries(o)) { const q = p ? `${p}.${k}` : k; if (v && typeof v === "object" && !Array.isArray(v)) walk(v, q); else leaves.push(q); } };
  walk(ENGINE3_V7_CONFIG, "");
  const allowed = new Set(["OWNER_LOCKED", "PRE_REGISTERED", "OWNER_OPEN"]);
  for (const l of leaves) assert.ok(allowed.has(ENGINE3_V7_PROVENANCE[l]), `unlabelled: ${l}`);
  for (const k of Object.keys(ENGINE3_V7_PROVENANCE)) assert.ok(leaves.includes(k), `label without a value: ${k}`);
  // Spec §9 starting values.
  assert.equal(ENGINE3_V7_CONFIG.decision.conflictAction, "LOWER_GRADE");
  assert.equal(ENGINE3_V7_CONFIG.entry.halfZoneWaitMs, 10 * M);
  assert.equal(ENGINE3_V7_CONFIG.decision.shortMidlineMirror, true);
  assert.equal(ENGINE3_V7_CONFIG.decision.sweepRearmBelowMidline, false);
  assert.equal(ENGINE3_V7_CONFIG.location.bandPctOfWidth, 0.15);
  assert.equal(ENGINE3_V7_CONFIG.decision.holdCycles, 2);
});

test("v7 has no runtime dependency on v5 / v6 or any network module", () => {
  const dir = new URL("../logic/engine3/v7/", import.meta.url);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    for (const m of src.matchAll(/from\s+"([^"]+)"/g)) assert.ok(/^\.\/|^node:(fs|path)$/.test(m[1]), `${f} imports ${m[1]}`);
    assert.ok(!/fetch\(|https?:\/\//.test(src.replace(/\/\/.*$/gm, "")), `${f} must not call the network`);
  }
});

// ------------------------------------------------------------ spec §7: Dec 2 (Case 001)

test("Dec 2 06:30-07:00: siren before 07:00, then SHORT A++ at the 07:00 bar (entry 07:00 open, stop 7,440.25)", () => {
  const { outs, b1 } = case001();
  // Siren before 07:00 (2 rejected 10m midline wicks + Engine 22 wave B end at the zone).
  const pre = outs.filter((o) => o.hhmm >= "06:50" && o.hhmm <= "06:59");
  assert.ok(pre.every((o) => o.watch.state === "SHORT_FORMING" && o.watch.strength === "SIREN"), pre.map(F.brief).join("\n"));
  assert.ok(pre.every((o) => !isCall(o)), "a siren is not a call");
  assert.equal(pre[0].watch.levelPrice, 7432.75);
  assert.ok(outs.filter((o) => o.hhmm < "07:00").every((o) => !isCall(o)));
  // 07:00: the 3rd rejection completes -> candidate (cycle 1); 07:01 = held 2 cycles.
  assert.equal(at(outs, "07:00").pending?.dir, "SHORT");
  const o = at(outs, "07:01");
  assert.equal(o.direction, "SHORT", F.brief(o));
  assert.equal(o.grade, "A++");
  assert.equal(o.path, "C");
  assert.equal(o.entryOk, "yes");
  assert.equal(o.heldCycles, 2);
  assert.match(o.reason, /^Decision: SHORT A\+\+ path C/);
  const t = o.entry.timing;
  assert.equal(azTime(t.entryBarStart), "07:00");
  const open0700 = b1.find((b) => azTime(new Date(b.time * 1000).toISOString()) === "07:00").open;
  assert.equal(t.entryPrice, open0700);
  assert.equal(t.stop, 7440.25);
  assert.equal(azTime(t.extremeBarStart), "06:30");
  assert.equal(t.extreme, 7438);
});

test("Dec 2 07:40-08:00: no LONG on the fast run back, WATCH at 07:52, second SHORT on the 08:00 bar", () => {
  const { outs } = case001();
  const run = outs.filter((o) => o.hhmm >= "07:40" && o.hhmm <= "07:59");
  assert.ok(run.every((o) => o.direction !== "LONG"), run.map(F.brief).join("\n"));
  const w = at(outs, "07:52");
  assert.equal(w.watch.state, "SHORT_FORMING");
  assert.ok(["WATCH", "SIREN"].includes(w.watch.strength));
  assert.match(w.watch.text, /SHORT forming at 7432\.75/);
  assert.ok(w.watch.tests >= 4, "memory of the morning's rejections (rule 23)");
  const s2 = at(outs, "08:01");
  assert.equal(s2.direction, "SHORT", F.brief(s2));
  assert.equal(s2.grade, "A++");
  assert.equal(s2.entryOk, "yes");
  assert.equal(azTime(s2.entry.timing.entryBarStart), "08:00");
  assert.equal(s2.entry.timing.entryPrice, 7424.5);
  assert.equal(s2.entry.timing.stop, 7440.25);
  assert.equal(s2.visit.number, 2, "second visit to the zone");
});

test("Dec 2 morning: far fewer than 6 flips (2 SHORT calls, no LONG, no reversal)", () => {
  const { outs } = case001();
  assert.ok(outs.every((o) => o.direction !== "LONG"));
  assert.equal(calls(outs), 2);
});

test("Dec 2 without Engine 22: price alone still calls SHORT A++ at 07:01; the siren is a WATCH; the reason says so", () => {
  const { outs } = case001({ extra: null });
  const o = at(outs, "07:01");
  assert.equal(o.direction, "SHORT");
  assert.equal(o.grade, "A++");
  assert.match(o.reason, /Engine 22 unavailable/);
  assert.equal(at(outs, "06:55").watch.strength, "WATCH");
});

test("Dec 2 with the Engine 26 adapter (no #506 alarm): same calls; room to target unknown, not blocking", () => {
  const { outs } = case001({ v2: null });
  const o = at(outs, "07:01");
  assert.equal(o.location.source, "ADAPTER_CANDIDATE");
  assert.equal(o.direction, "SHORT");
  assert.equal(o.entryOk, "yes");
  assert.equal(o.entry.room.source, "UNKNOWN_NOT_BLOCKING");
  assert.equal(at(outs, "08:01").direction, "SHORT");
});

test("symmetry: Case 001 mirrored around the midline gives LONG A++ at the same bars", () => {
  const { t0, b1 } = F.case001();
  const mid = F.DEC2.midline;
  const mb = F.mirrorBars(b1, mid);
  const zone = { low: 2 * mid - F.DEC2.high, high: 2 * mid - F.DEC2.low, midline: mid };
  const nb = F.DEC2_NEXT_BELOW;
  const e22 = (now) => { const e = F.case001Engine22(now); const flip = (d) => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : d);
    return { ...e, waveDirection: flip(e.waveDirection), expectedNextDirection: flip(e.expectedNextDirection), waveEnd: e.waveEnd ? { ...e.waveEnd, price: 2 * mid - e.waveEnd.price } : null }; };
  const { outs } = F.walk({ b1: mb, t0, from: idx(t0, "2026-12-02", "05:50"), to: idx(t0, "2026-12-02", "08:20"), zone,
    v2: { nearestAbove: { zoneId: "Z0", low: 2 * mid - nb.high, high: 2 * mid - nb.low } }, extra: (k, now) => ({ engine22Submicro: e22(now) }) });
  for (const hm of ["07:01", "08:01"]) { const o = at(outs, hm); assert.equal(o.direction, "LONG", F.brief(o)); assert.equal(o.grade, "A++"); assert.equal(o.entryOk, "yes"); }
  // LONG stop = one tick below the round level under the low (7,427.5 -> 7,424.75).
  assert.equal(at(outs, "07:01").entry.timing.stop, 7424.75);
  assert.equal(at(outs, "06:55").watch.state, "LONG_FORMING");
  assert.ok(outs.every((o) => o.direction !== "SHORT"));
});

// ------------------------------------------------------------ spec §7: other rows

test("Dec 1 07:30: no LONG after the 7,400 sweep back into the zone (WAIT), the push is read as a rejection", () => {
  const { outs } = walkDay(F.dec1Rejection, F.DEC1, "06:50", "08:30");
  const after = outs.filter((o) => o.hhmm >= "07:20");
  assert.ok(after.every((o) => o.direction !== "LONG"), after.filter((o) => o.direction === "LONG").map(F.brief).join("\n"));
  assert.ok(["WAIT", "NEUTRAL"].includes(at(outs, "07:33").direction));
  assert.equal(at(outs, "07:40").zone.rejection?.direction, "UP");
});

test("Dec 1 08:16: pullback into the zone top that held = LONG (path C) or WAIT, never SHORT", () => {
  const { outs } = walkDay(F.dec1TopHold, F.DEC1, "07:58", "08:34");
  assert.ok(outs.every((o) => o.direction !== "SHORT"));
  const o = at(outs, "08:20");
  assert.equal(o.direction, "LONG", F.brief(o));
  assert.equal(o.path, "C");
});

test("Dec 1-2 overnight band touch (~7,382, then +32): LONG once Engine 26 alarms, never SHORT", () => {
  const { outs } = walkDay(F.overnightBand, F.DEC1, "23:30", "01:39");
  assert.ok(outs.every((o) => o.direction !== "SHORT"));
  const longs = outs.filter((o) => o.direction === "LONG" && o.entryOk === "yes");
  assert.ok(longs.length > 0);
  assert.ok(longs[0].hhmm >= "23:36" || longs[0].hhmm < "01:00");
});

test("Nov 30 04:00 (17.5 pts out): no call; 05:01 (3 min after the top touch): no SHORT", () => {
  const { outs } = walkDay(F.nov30, F.NOV30, "03:50", "05:10");
  assert.equal(at(outs, "04:00").direction, "WAIT");
  assert.equal(at(outs, "04:00").entryOk, "no");
  assert.ok(outs.filter((o) => o.hhmm >= "04:56" && o.hhmm <= "05:10").every((o) => o.direction !== "SHORT"));
});

test("Nov 30 05:04-05:22: midline pullback to ~7,320 that held = LONG A++", () => {
  const { outs } = walkDay(F.nov30, F.NOV30, "04:50", "05:22");
  const o = at(outs, "05:22");
  assert.equal(o.direction, "LONG", F.brief(o));
  assert.equal(o.grade, "A++");
  assert.equal(o.subtype, "MIDLINE_HOLD");
  assert.equal(o.entryOk, "yes");
});

test("Nov 30 07:13-07:28: flip-flops at the zone top stay NEUTRAL", () => {
  const { outs } = walkDay(F.nov30, F.NOV30, "07:00", "07:28");
  assert.ok(outs.filter((o) => o.hhmm >= "07:13").every((o) => !isCall(o)), outs.map(F.brief).join("\n"));
});

test("Nov 25 11:31 (+401 winner, shape assumed): stays a trade (LONG, entry OK)", () => {
  const { outs } = walkDay(F.nov25Winner, F.NOV25W, "10:30", "11:35");
  const o = at(outs, "11:31");
  assert.equal(o.direction, "LONG", F.brief(o));
  assert.equal(o.entryOk, "yes");
});

test("Nov 24 07:52 and Nov 25 08:01: chases out of the band = no call", () => {
  const a = walkDay(F.nov24, F.NOV24, "07:10", "07:55").outs;
  assert.equal(at(a, "07:52").direction, "WAIT");
  assert.equal(at(a, "07:52").entryOk, "no");
  const b = walkDay(F.nov25Chase, F.NOV25Z, "07:30", "08:05").outs;
  assert.equal(at(b, "08:01").direction, "WAIT");
  assert.equal(at(b, "08:01").entryOk, "no");
});

// ------------------------------------------------------------ rules

test("rule 3: no direction on the first completed bar back (re-entry starts a new visit)", () => {
  const { outs } = case001();
  const o = at(outs, "07:45");
  assert.equal(o.direction, "WAIT");
  assert.equal(o.decidedBy, "Visit");
  assert.equal(at(outs, "07:30").direction, "WAIT", "left the zone and band: signals reset (rule 2)");
});

test("rule 9: one big 1m bar is never momentum", () => {
  const { outs } = walkDay(F.oneBarSpike, F.ZM, "06:38", "06:48");
  assert.ok(outs.every((o) => !o.evidence?.candidates?.LONG?.some((c) => c.path === "B")));
  assert.ok(outs.every((o) => o.direction !== "LONG"));
});

test("no lookahead: future bars in the input never change a record", () => {
  const { t0, b1 } = F.case001();
  const from = idx(t0, "2026-12-02", "06:40"), to = idx(t0, "2026-12-02", "08:05");
  const full = F.walk({ b1, t0, from, to, zone: F.DEC2, extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now) }) }).outs;
  let state = null;
  for (let k = from; k <= to; k++) {
    const now = t0 + k * M + 30000;
    const cut = b1.filter((b) => b.time * 1000 < now); // completed bars + the forming bar only
    const r = buildEngine3V7({ engine26LocationCandidate: F.candidate(F.DEC2), engine26ReactionHandoff: F.handoff(), bars1m: cut, bars5m: F.to5m(cut),
      evaluationTimeMs: now, priorState: state, engine22Submicro: F.case001Engine22(now) });
    state = r.nextState;
    const f = full[k - from];
    for (const key of ["direction", "grade", "entryOk", "path", "heldCycles", "reason", "zoneState"]) assert.deepEqual(r.output[key], f[key], `${f.hhmm} ${key}`);
    assert.deepEqual(r.output.watch, f.watch, f.hhmm);
  }
});

test("same unchanged candle twice never counts as two cycles; a rewound evaluation changes nothing", () => {
  const { t0, b1 } = F.case001();
  const k7 = idx(t0, "2026-12-02", "07:00");
  const { state } = F.walk({ b1, t0, from: idx(t0, "2026-12-02", "06:00"), to: k7 - 1, zone: F.DEC2 });
  const args = (now, st) => ({ engine26LocationCandidate: F.candidate(F.DEC2), engine26ReactionHandoff: F.handoff(), bars1m: b1, bars5m: F.to5m(b1), evaluationTimeMs: now, priorState: st });
  const a = buildEngine3V7(args(t0 + k7 * M + 20000, state));
  const b = buildEngine3V7(args(t0 + k7 * M + 40000, a.nextState));
  const c = buildEngine3V7(args(t0 + k7 * M + 55000, b.nextState));
  for (const r of [a, b, c]) { assert.equal(r.output.direction, "NEUTRAL"); assert.equal(r.output.pending?.cycles, 1); }
  assert.ok(b.output.reasonCodes.includes("NO_NEW_COMPLETED_BAR_NO_CHANGE"));
  const d = buildEngine3V7(args(t0 + (k7 + 1) * M + 20000, c.nextState));
  assert.equal(d.output.direction, "SHORT");
  const rew = buildEngine3V7(args(t0 + k7 * M + 10000, d.nextState));
  assert.equal(rew.output.direction, "SHORT");
  assert.ok(rew.output.reasonCodes.includes("DUPLICATE_OR_REWOUND_EVALUATION_IGNORED"));
  assert.deepEqual(rew.nextState, d.nextState);
});

// ---- decision unit tests (rules 12, 19, 20, 13, 14) ----
const G = zoneGeometry({ low: 7000, high: 7040 });
const T = Date.parse("2026-11-03T15:00:00Z");
const visitV = (over = {}) => ({ active: true, visitId: "V1", startedAtMs: T - 60 * M, approachSide: "BELOW", barsInVisit: 30, firstBarBack: false, newBars: 1, newBarCloseMs: T, ...over });
const loc = (price, over = {}) => ({ zone: G, price, position: price > 7020 ? "TOP_HALF" : "BOTTOM_HALF", priceInZoneOrBand: true, engine26WatchSide: "NEUTRAL", alarm: "AT_ZONE", ...over });
const cand = (dir, subtype, t, extra = {}) => ({ direction: dir, path: "C", subtype, tf: "10m", level: "MIDLINE", anchor: dir === "LONG" ? 7018 : 7022,
  facts: [], latestEvidenceCloseMs: t, earliestEvidenceCloseMs: t, ...extra });
const ev = (LONG = [], SHORT = [], extra = {}) => ({ candidates: { LONG, SHORT }, rule19: { LONG: null, SHORT: null }, blocks: {}, chop: { chop: false }, ...extra });
const step = (prior, t, evidence, price = 7024, bars5m = [], over = {}) =>
  decide({ prior, visit: visitV({ newBarCloseMs: t }), location: loc(price), zone: { defense: {} }, evidence, engine22: null, engine18: null, bars5m, price, now: t + 30000, ...over });

test("rule 12: a direction is published only after 2 cycles; a reversal passes through NEUTRAL", () => {
  let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "NEUTRAL"); assert.equal(r.pending.cycles, 1);
  r = step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "LONG"); assert.equal(r.heldCycles, 2);
  // Opposite evidence: NEUTRAL first (never LONG -> SHORT in one evaluation), then 2 cycles.
  r = step(r.state, T + 2 * M, ev([], [cand("SHORT", "MIDLINE_HOLD", T + 2 * M)]));
  assert.equal(r.direction, "NEUTRAL");
  r = step(r.state, T + 3 * M, ev([], [cand("SHORT", "MIDLINE_HOLD", T + 2 * M)]), 7016);
  assert.equal(r.direction, "NEUTRAL");
  r = step(r.state, T + 4 * M, ev([], [cand("SHORT", "MIDLINE_HOLD", T + 2 * M)]), 7016);
  assert.equal(r.direction, "SHORT");
});

test("rule 20: a completed 5m close back across the midline against the call cancels it at once", () => {
  let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  r = step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  assert.equal(r.direction, "LONG");
  const bar = (s, c) => ({ startMs: s, closeTimeMs: s + 5 * M, open: 7022, high: 7023, low: c - 0.5, close: c });
  r = step(r.state, T + 6 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7019, [bar(T + M, 7019)]);
  assert.equal(r.direction, "NEUTRAL");
  assert.ok(r.reasonCodes.includes("CLOSE_BACK_ACROSS_MIDLINE_RULE20"));
  // The cancelled LONG needs NEW evidence to come back.
  r = step(r.state, T + 7 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024);
  r = step(r.state, T + 8 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024);
  assert.equal(r.direction, "NEUTRAL");
});

test("rule 20: a zone break against the call cancels it", () => {
  let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  r = step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]));
  r = step(r.state, T + 2 * M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024, [], { zone: { defense: {}, brk: { direction: "DOWN", edge: 7000, atMs: T + 2 * M, reclaimedAtMs: null } } });
  assert.equal(r.direction, "NEUTRAL");
  assert.ok(r.reasonCodes.includes("ZONE_BROKEN_AGAINST_RULE20"));
});

test("rule 19: fast approach + violent midline rejection cancels the LONG on that bar; SHORT on the next bar that holds", () => {
  let r = step(null, T, ev([cand("LONG", "EDGE_HOLD", T, { level: "BOTTOM" })]));
  r = step(r.state, T + M, ev([cand("LONG", "EDGE_HOLD", T, { level: "BOTTOM" })]));
  assert.equal(r.direction, "LONG");
  const rej = { direction: "SHORT", cancels: "LONG", tf: "5m", rejectionCloseMs: T + 5 * M, extreme: 7026, holdConfirmedCloseMs: null };
  r = step(r.state, T + 5 * M, ev([], [], { rule19: { LONG: null, SHORT: rej } }), 7018);
  assert.equal(r.direction, "NEUTRAL");
  assert.ok(r.reasonCodes.includes("FAST_APPROACH_MIDLINE_REJECTION_RULE19"));
  const hold = { ...rej, holdConfirmedCloseMs: T + 10 * M };
  r = step(r.state, T + 10 * M, ev([], [cand("SHORT", "FAST_REVERSAL", T + 10 * M, { fastFlip: true })], { rule19: { LONG: null, SHORT: hold } }), 7017);
  assert.equal(r.direction, "SHORT", "the one allowed fast flip: no extra hold cycle");
  assert.equal(r.heldCycles, 2);
});

test("rule 13: Engine 22 raises the grade on a wave end at the zone, lowers a call into a B-wave extreme, never calls alone", () => {
  const go = (e22, dir = "LONG", sub = "REPEATED_DEFENSE", level = "TOP") => {
    let r = step(null, T, ev(dir === "LONG" ? [cand("LONG", sub, T, { level })] : []), 7024, [], { engine22: e22 });
    r = step(r.state, T + M, ev(dir === "LONG" ? [cand("LONG", sub, T, { level })] : []), 7024, [], { engine22: e22 });
    return r;
  };
  assert.equal(go(null).grade, "A");
  assert.equal(go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", waveEnd: { price: 7002, wave: "B" } }).grade, "A++");
  assert.equal(go({ available: true, phase: "CORRECTION", waveDirection: "UP", waveEnd: null }).grade, "B");
  const none = go({ available: true, phase: "CORRECTION", expectedNextDirection: "UP", waveEnd: { price: 7002, wave: "B" } }, "NONE");
  assert.equal(none.direction, "NEUTRAL", "Engine 22 never calls alone");
});

test("rule 14: a conflict with the Engine 26 watch side lowers the grade one step (owner-open: or WAIT)", () => {
  const run = (config) => {
    let r = step(null, T, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024, [], { location: loc(7024, { engine26WatchSide: "SHORT" }), config });
    return step(r.state, T + M, ev([cand("LONG", "MIDLINE_HOLD", T)]), 7024, [], { location: loc(7024, { engine26WatchSide: "SHORT" }), config });
  };
  const r = run(ENGINE3_V7_CONFIG);
  assert.equal(r.direction, "LONG"); assert.equal(r.grade, "A");
  assert.deepEqual(r.conflicts, ["ENGINE26_WATCH_SIDE_OPPOSITE"]);
  const w = run({ ...ENGINE3_V7_CONFIG, decision: { ...ENGINE3_V7_CONFIG.decision, conflictAction: "WAIT" } });
  assert.equal(w.direction, "WAIT");
});

test("grades: midline / break-retest path C = A++, edge only = B, inside the zone = A (no STRONG label)", () => {
  assert.equal(baseGrade({ path: "C", subtype: "MIDLINE_HOLD" }), "A++");
  assert.equal(baseGrade({ path: "C", subtype: "BREAK_RETEST" }), "A++");
  assert.equal(baseGrade({ path: "C", subtype: "EDGE_HOLD" }), "B");
  assert.equal(baseGrade({ path: "A", position: "TOP_HALF" }), "A");
  assert.equal(baseGrade({ path: "B", position: "ABOVE_ZONE" }), "B");
  const { outs } = case001();
  assert.ok(outs.every((o) => !JSON.stringify(o).includes("STRONG")));
});

// ---- zone state (rules 4, 5, 6, 23) ----
const b5 = (startMs, o, h, l, c) => ({ startMs, closeTimeMs: startMs + 5 * M, open: o, high: h, low: l, close: c, volume: null });
test("rules 4-6: full-body 5m close beyond = broken; back inside + held retest = intact; a wick back inside = swept / rejection", () => {
  const t = Date.parse("2026-11-03T15:00:00Z");
  const zone = zoneGeometry({ low: 7000, high: 7040 });
  const bars = [b5(t, 7010, 7012, 7008, 7005), b5(t + 5 * M, 7005, 7006, 6995, 6998), b5(t + 10 * M, 6998, 6999, 6990, 6992)];
  let r = updateZoneState({ zone, bars5m: bars, bars10m: [], now: t + 15 * M });
  assert.equal(r.view.status, "BROKEN"); assert.equal(r.view.brk.direction, "DOWN");
  bars.push(b5(t + 15 * M, 6992, 7006, 6991, 7005)); // closes back inside
  r = updateZoneState({ prior: r.state, zone, bars5m: bars, bars10m: [], now: t + 20 * M });
  assert.equal(r.view.status, "BROKEN", "rule 5: closing back inside is not enough");
  assert.ok(r.view.brk.reclaimedAtMs);
  assert.equal(r.view.rejection.direction, "DOWN", "rule 6: the push down was rejected");
  bars.push(b5(t + 20 * M, 7005, 7007, 7001, 7004)); // pullback to the broken edge from inside that holds
  r = updateZoneState({ prior: r.state, zone, bars5m: bars, bars10m: [], now: t + 25 * M });
  assert.equal(r.view.status, "INTACT");
  bars.push(b5(t + 25 * M, 7030, 7044, 7029, 7036)); // wick above the top, closes back inside
  r = updateZoneState({ prior: r.state, zone, bars5m: bars, bars10m: [], now: t + 30 * M });
  assert.equal(r.view.status, "SWEPT");
  assert.equal(r.view.lastSweep.direction, "UP");
});

test("rule 23 / rule 8: zone memory counts defended midline tests; a close through by the attackers resets it; memory resets by session", () => {
  const t = Date.parse("2026-11-03T15:00:00Z");
  const zone = zoneGeometry({ low: 7000, high: 7040 });
  const b10 = (s, o, h, l, c) => ({ startMs: s, closeTimeMs: s + 10 * M, open: o, high: h, low: l, close: c, volume: 100 });
  const tens = [b10(t, 7012, 7015, 7011, 7014), b10(t + 10 * M, 7014, 7022, 7013, 7016), b10(t + 20 * M, 7016, 7021, 7014, 7015), b10(t + 30 * M, 7015, 7020.5, 7014, 7017)];
  let r = updateZoneState({ zone, bars5m: [], bars10m: tens, now: t + 40 * M });
  assert.equal(r.view.defense["10m|MIDLINE"].side, "SELLERS");
  assert.equal(r.view.defense["10m|MIDLINE"].count, 3);
  assert.equal(r.view.tests.filter((x) => x.tf === "10m" && x.level === "MIDLINE").length, 3);
  tens.push(b10(t + 40 * M, 7017, 7024, 7016, 7023)); // closes above: failed defense
  r = updateZoneState({ prior: r.state, zone, bars5m: [], bars10m: tens, now: t + 50 * M });
  assert.equal(r.view.defense["10m|MIDLINE"].count, 0);
  const again = updateZoneState({ prior: r.state, zone, bars5m: [], bars10m: tens, now: t + 50 * M });
  assert.equal(again.view.tests.length, r.view.tests.length, "the same bar is never recorded twice");
  const nextSession = updateZoneState({ prior: r.state, zone, bars5m: [], bars10m: [], now: t + 26 * 3600000 });
  assert.equal(nextSession.view.tests.length, 0);
});

// ---- entry checks (rules 15, 16, 17, 22, 25) ----
const dec = (direction, over = {}) => ({ direction, heldCycles: 2, subtype: "REPEATED_DEFENSE", establishedPrice: null, lastSupportCloseMs: T, fastFlip: false, ...over });
const ent = (d, price, over = {}) => checkEntry({ decision: d, visit: visitV({ approachSide: over.approach ?? "BELOW" }), location: loc(price, { nearestBelow: over.nb ?? null, nearestAbove: over.na ?? null }),
  zone: { medianRange5m: 2 }, bars1m: [], bars5m: over.b5 ?? [], bars10m: over.b10 ?? [], price, now: T + 30000 });
test("rule 15: no SHORT in the top half without a completed 10m close below the midline (rule 19 skips it)", () => {
  assert.ok(ent(dec("SHORT"), 7030).blockers.some((b) => b.rule === 15));
  assert.ok(!ent(dec("SHORT", { fastFlip: true }), 7030).blockers.some((b) => b.rule === 15));
  assert.ok(!ent(dec("SHORT"), 7015).blockers.some((b) => b.rule === 15));
  const ten = { startMs: T - 20 * M, closeTimeMs: T - 10 * M, open: 7024, high: 7025, low: 7017, close: 7018 };
  assert.ok(!ent(dec("SHORT"), 7030, { b10: [ten] }).blockers.some((b) => b.rule === 15));
  assert.ok(ent(dec("LONG"), 7010, { approach: "ABOVE" }).blockers.some((b) => b.rule === 15));
});
test("rule 16 (§2C): no LONG into the top from below, no SHORT into the bottom from above; unknown approach near an edge = no", () => {
  assert.ok(ent(dec("LONG"), 7037, { approach: "BELOW" }).blockers.some((b) => b.code === "NO_LONG_INTO_TOP_FROM_BELOW"));
  assert.ok(ent(dec("LONG"), 7037, { approach: "UNKNOWN" }).blockers.some((b) => b.rule === 16));
  assert.ok(!ent(dec("LONG"), 7037, { approach: "ABOVE" }).blockers.some((b) => b.rule === 16));
  assert.ok(ent(dec("SHORT"), 7003, { approach: "ABOVE" }).blockers.some((b) => b.code === "NO_SHORT_INTO_BOTTOM_FROM_ABOVE"));
});
test("rule 17: room to target >= 1.5R when the next zone is known; capitulation spike ends entries; trend reported only", () => {
  const tens = [{ startMs: T - 40 * M, closeTimeMs: T - 30 * M, open: 7010, high: 7026, low: 7009, close: 7015 }];
  const near = ent(dec("SHORT"), 7015, { b10: tens, nb: { low: 6980, high: 6995 } });
  assert.ok(near.blockers.some((b) => b.code === "ROOM_TO_TARGET_BELOW_1_5R"), JSON.stringify(near.room));
  const far = ent(dec("SHORT"), 7015, { b10: tens, nb: { low: 6900, high: 6950 } });
  assert.ok(!far.blockers.some((b) => b.rule === 17));
  assert.equal(far.trend.enforced, false);
  const spike = { startMs: T - 10 * M, closeTimeMs: T - 5 * M, open: 7010, high: 7011, low: 6990, close: 6991 };
  assert.ok(ent(dec("SHORT"), 7015, { b5: [spike] }).blockers.some((b) => b.code === "CAPITULATION_SPIKE_ENDS_ENTRIES"));
});
test("rule 22: too late once price ran 1R from where the call was made", () => {
  const tens = [{ startMs: T - 40 * M, closeTimeMs: T - 30 * M, open: 7010, high: 7026, low: 7009, close: 7015 }];
  const r = ent(dec("SHORT", { establishedPrice: 7020 }), 7008, { b10: tens }); // R from the call price to the stop 7,030.25 = 10.25
  assert.ok(r.blockers.some((b) => b.code === "TOO_LATE"), JSON.stringify(r.tooLate));
});
test("rule 25: entry on the 2nd candle in the trade direction from the extreme bar (a red high bar counts as the 1st)", () => {
  const b = (hm, o, h, l, c) => ({ startMs: T + hm * M, closeTimeMs: T + (hm + 10) * M, open: o, high: h, low: l, close: c });
  const v = visitV({ startedAtMs: T - M });
  const red = entryTiming({ dir: "SHORT", bars10m: [b(0, 7028, 7038, 7023, 7024)], visit: v, now: T + 11 * M });
  assert.equal(red.status, "SECOND_CANDLE_FORMING"); assert.equal(red.extreme, 7038); assert.equal(red.stop, 7040.25);
  const green = entryTiming({ dir: "SHORT", bars10m: [b(0, 7028, 7038, 7027, 7032), b(10, 7032, 7036, 7027, 7029), b(20, 7029, 7034, 7028, 7032), b(30, 7032, 7034, 7023, 7024)], visit: v, now: T + 41 * M });
  assert.equal(green.status, "SECOND_CANDLE_CONFIRMED");
  assert.equal(green.entryBarStart, new Date(T + 30 * M).toISOString());
  assert.equal(green.entryPrice, 7032);
});

// ---- Engine 22 interface ----
test("Engine 22 Submicro interface: no lookahead, stale = unavailable, in-process card read, garbage ignored", () => {
  const now = T;
  assert.equal(normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now + 1, phase: "CORRECTION" }, now }).available, false);
  assert.equal(normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now - 60 * M, phase: "CORRECTION" }, now }).reason, "ENGINE22_STALE");
  const fut = normalizeEngine22Submicro({ engine22Submicro: { asOfMs: now, phase: "CORRECTION", waveEnd: { price: 7438, atMs: now + M } }, now });
  assert.equal(fut.waveEnd, null, "a wave end confirmed after now is not known yet");
  const ws = { currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4_DOWN_DEVELOPING", direction: "DOWN",
    scenarios: { w4AbcBuilding: { bHigh: { price: 7438.25, confirmedAtUtc: new Date(now - 10 * M).toISOString(), locked: true } } } } } } };
  const live = normalizeEngine22Submicro({ engine22WaveStrategy: ws, now });
  assert.equal(live.available, true); assert.equal(live.phase, "CORRECTION"); assert.equal(live.waveEnd.price, 7438.25); assert.equal(live.expectedNextDirection, "DOWN");
  assert.equal(normalizeEngine22Submicro({ engine22WaveStrategy: { currentWavelength: 5 }, now }).available, false);
  const a16 = { currentWavelength: { ownerNov29LowerDegree: { submicro: { stage: "W4_DOWN_DEVELOPING", direction: "DOWN", w4BHigh: { price: 7438.25 } } } } };
  assert.equal(normalizeEngine22Submicro({ engine22WaveStrategy: a16, now }).waveEnd.price, 7438.25, "A16 owner B high card role");
  assert.equal(normalizeEngine22Submicro({ engine22WaveStrategy: ws, now: now - 20 * M }).waveEnd, null);
});

// ---- location ----
test("location: Engine 26 alarm V2 when present, else the candidate + 15% band + completed 10m wick", () => {
  const z = { low: 7000, high: 7040 };
  const v2 = readLocation({ engine26LocationCandidate: F.candidate(z, { locationAlarm: F.alarmV2(z, 7043, null) }), price: 7043 });
  assert.equal(v2.source, "ENGINE26_ALARM_V2"); assert.equal(v2.alarm, "NEAR_ZONE");
  assert.equal(readLocation({ engine26LocationCandidate: F.candidate(z), price: 7047 }).alarm, "NONE");
  const wick = readLocation({ engine26LocationCandidate: F.candidate(z), price: 7047, last10m: { high: 7050, low: 7044 } });
  assert.equal(wick.alarm, "NEAR_ZONE"); assert.equal(wick.alarmSource, "COMPLETED_10M_WICK");
  assert.equal(readLocation({}).alarm, "NONE");
});

test("bars: forming / future bars are never used; 10m = two completed 5m bars", () => {
  const now = T + 7 * M;
  const raw = [0, 5, 10].map((m) => ({ time: (T + m * M) / 1000, open: 1, high: 2, low: 0.5, close: 1.5 }));
  const done = completedBars(raw, 5 * M, now, 100);
  assert.equal(done.length, 1);
  assert.equal(aggregate10m(done).length, 0);
  assert.equal(aggregate10m(completedBars(raw, 5 * M, T + 10 * M, 100)).length, 1);
});

// ------------------------------------------------------------ safety / health / wiring

test("never throws: garbage inputs, a throwing getter, and missing data all return a record", () => {
  const bad = [undefined, null, 5, "x", { evaluationTimeMs: "nope" }, { evaluationTimeMs: T, bars1m: "x", bars5m: [null, 1, { time: "a" }] },
    { evaluationTimeMs: T, engine26LocationCandidate: { entryZone: { low: "a", high: null } }, engine22WaveStrategy: "?" }];
  for (const a of bad) { const r = buildEngine3V7(a); assert.ok(r.output && typeof r.output.direction === "string"); }
  const trap = { evaluationTimeMs: T, get bars1m() { throw new Error("boom"); } };
  const r = buildEngine3V7(trap);
  assert.equal(r.output.ok, false); assert.equal(r.output.direction, "WAIT"); assert.match(r.output.error, /boom/);
});

test("health: load/save failures are visible, logged at most once a minute, and make the row unscoreable", () => {
  resetEngine3V7LogLimiter();
  const lines = [];
  const args = { evaluationTimeMs: T, engine26LocationCandidate: F.candidate({ low: 7000, high: 7040 }) };
  const r1 = runEngine3V7Cycle({ args, load: () => { throw new Error("disk"); }, save: () => ({ saved: false, reasonCode: "STATE_SAVE_FAILED" }), logger: (l) => lines.push(l), nowMs: T });
  assert.equal(r1.health.ok, false);
  assert.equal(r1.output.zoneLab.scoreable, false);
  runEngine3V7Cycle({ args: { ...args, evaluationTimeMs: T + 1000 }, load: () => ({ found: false, reasonCode: "NO_STATE" }), save: () => { throw new Error("full"); }, logger: (l) => lines.push(l), nowMs: T + 1000 });
  assert.equal(lines.length, 1); assert.ok(lines[0].startsWith(ENGINE3_V7_LOG_PREFIX));
  const ok = runEngine3V7Cycle({ args, load: () => ({ found: false, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: (l) => lines.push(l), nowMs: T + 120000 });
  assert.equal(ok.health.ok, true); assert.equal(ok.output.zoneLab.scoreable, true);
});

test("state store: round trip, version change = clean cold start, invalid state refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e3v7-"));
  try {
    const file = path.join(dir, "s.json");
    assert.equal(loadEngine3V7State({ filePath: file }).reasonCode, "NO_STATE");
    const { nextState } = buildEngine3V7({ evaluationTimeMs: T, engine26LocationCandidate: F.candidate({ low: 7000, high: 7040 }) });
    assert.equal(saveEngine3V7State({ state: nextState, filePath: file }).saved, true);
    assert.equal(loadEngine3V7State({ filePath: file }).found, true);
    fs.writeFileSync(file, JSON.stringify({ state: { ...nextState, version: "old" } }));
    assert.equal(loadEngine3V7State({ filePath: file }).reasonCode, "STATE_VERSION_CHANGED");
    assert.equal(saveEngine3V7State({ state: { x: 1 }, filePath: file }).saved, false);
    assert.equal(nextState.version, ENGINE3_V7_VERSION);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("kill switch: ENGINE3_V7_SHADOW_ENABLED = no/false/off/0 turns v7 off; default on", () => {
  for (const v of ["NO", "no", " false ", "OFF", "0"]) assert.equal(engine3V7ShadowEnabled({ ENGINE3_V7_SHADOW_ENABLED: v }), false, v);
  for (const v of [undefined, "", "yes", "1", "on"]) assert.equal(engine3V7ShadowEnabled({ ENGINE3_V7_SHADOW_ENABLED: v }), true, String(v));
});

test("snapshot wiring: one guarded block after Engine 4 and B1, try/catch, kill switch, no permission words", () => {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const start = src.indexOf("Engine 3 v7 SHADOW (Builder");
  const end = src.indexOf("[E3 V7 SHADOW ERROR]");
  assert.ok(start > 0 && end > start);
  assert.ok(src.indexOf("[E4 V2 SHADOW ERROR]") < start && src.indexOf("[E3 SHADOW ERROR]") < start);
  const block = src.slice(start, end);
  assert.ok(block.includes("try {") && block.includes("catch (err)") && block.includes("engine3V7ShadowEnabled(process.env)"));
  assert.ok(block.includes("engine18Record: null"));
  assert.ok(!/permission\b|engine6|allowed\s*=|paperScalpReaction\s*=/.test(block.replace(/for permission/g, "")));
});

test("consumers ignore v7: no production code outside v7 reads engine3V7 (only the publish line writes it)", () => {
  const root = path.resolve(new URL("..", import.meta.url).pathname);
  const allowed = path.join(root, "logic", "engine3", "v7");
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", "tests", "data", ".git"].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(c|m)?js$/.test(e.name) && !p.startsWith(allowed)) {
        fs.readFileSync(p, "utf8").split("\n").forEach((line, i) => { if (/engine3V7\b/.test(line)) hits.push(`${path.relative(root, p)}:${i + 1}:${line.trim()}`); });
      }
    }
  };
  walk(root);
  assert.deepEqual(hits.filter((h) => !h.startsWith("jobs/buildStrategySnapshot.js:")), []);
  const reads = hits.filter((h) => !/reaction\.engine3V7 = engine3V7Run\.output|\/\//.test(h.split(":").slice(2).join(":")));
  assert.deepEqual(reads, []);
  assert.equal(/^engine3V6/i.test("engine3V7"), false, "generic v6 shadow readers do not pick it up");
});

const SHOUTY_V7 = { schema: "engine3.v7.record.v1", direction: "SHORT", grade: "A++", entryOk: "yes", heldCycles: 9,
  engine3Strategy1QualifiedForEngine6: true, reactionConfirmed: true, allowed: true, zoneLab: { e3: "SHORT" } };
test("Engine 4 and Engine 6 ignore engine3V7", () => {
  const base = () => ({ context: { reaction: { paperScalpReaction: { direction: "LONG", candidateId: "C1", zoneId: "Z1", reactionConfirmed: false,
    evaluationAuthorized: true, engine3Strategy1QualifiedForEngine6: false } }, volume: {} } });
  const plain = base(), withV7 = base();
  withV7.context.reaction.engine3V7 = structuredClone(SHOUTY_V7);
  const z = { low: 7000, high: 7040 };
  attachEngine4AuthorizedReactionParticipation({ patchedConfluence: plain, engine26LocationCandidate: F.candidate(z), engine26ReactionHandoff: F.handoff() });
  attachEngine4AuthorizedReactionParticipation({ patchedConfluence: withV7, engine26LocationCandidate: F.candidate(z), engine26ReactionHandoff: F.handoff() });
  assert.deepEqual(withV7.context.volume, plain.context.volume);
  const args = (confluence) => ({ symbol: "ES", strategyId: "intraday_scalp@10m", engine26LocationCandidate: F.candidate(z),
    engine3Reaction: { candidateId: "C1", zoneId: "Z1", direction: "NEUTRAL", engine3Strategy1QualifiedForEngine6: false },
    engine4Participation: { direction: "NEUTRAL" }, confluence });
  assert.deepEqual(evaluateEngine6Strategy1Phase4Contract(args({ context: { reaction: { engine3V7: structuredClone(SHOUTY_V7) } } })),
    evaluateEngine6Strategy1Phase4Contract(args({ context: { reaction: {} } })));
  assert.deepEqual(resolveEngine3Strategy1Qualification({ reaction: { engine3V7: SHOUTY_V7 } }), resolveEngine3Strategy1Qualification({ reaction: {} }));
});

test("Replay archives engine3V7 unchanged (Zone Lab can score it)", () => {
  const rec = at(case001().outs, "07:01");
  delete rec.k; delete rec.now; delete rec.hhmm;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "e3v7-replay-"));
  try {
    const SID = "intraday_scalp@10m";
    const src = { ok: true, schema: "strategy.snapshot.test.v1", generatedAtUtc: "2026-12-02T14:01:00.000Z", snapshotTime: "2026-12-02T14:01:00.000Z", symbol: "ES",
      strategies: { [SID]: { strategyId: SID, confluence: { context: { reaction: { engine3V5: { canonical: { canonical: { direction: "NEUTRAL" } } }, engine3V7: rec } } },
        engine26LocationCandidate: { candidateId: "C1", zoneId: "Z1" } } } };
    const sourceFile = path.join(root, "strategy-snapshot-es.json");
    fs.writeFileSync(sourceFile, JSON.stringify(src));
    const result = runReplayArchive({ now: new Date("2026-12-02T14:01:00.000Z"), sourceFile, replayRoot: path.join(root, "replay", "es"),
      markerIndexFile: path.join(root, "replay", "es", "markers", "engine26-replay-markers.jsonl") });
    assert.equal(result.replayWritten, true);
    const replay = JSON.parse(fs.readFileSync(result.file, "utf8"));
    assert.deepEqual(replay.strategies[SID].confluence.context.reaction.engine3V7, rec);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
