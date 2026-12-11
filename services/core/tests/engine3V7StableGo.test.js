// Engine 3 v7 STABLE GO (rulebook P14; owner Dec 8 2026 11:31-11:37 AZ). SYNTHETIC fixtures only
// (engine3V7StableGo.fixtures.js on top of engine3V7Acceptance.fixtures.js). Switch ENGINE3_V7_STABLE_GO_ENABLED /
// args.stableGoEnabled, default OFF.
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import * as S from "./engine3V7StableGo.fixtures.js";
import { closeBelowThenBack, heldBreakBelow } from "./engine3V7Acceptance.fixtures.js";
import { ENGINE3_V7_CONFIG as C, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7, runEngine3V7Cycle } from "../logic/engine3/v7/runEngine3V7.js";
import { stepGo, heldBreakAgainst, entryAreaOf, priceVsEntryArea, limitPriceOf, engine3V7StableGoEnabled, stableGoOn, GO_STATE_SCHEMA } from "../logic/engine3/v7/stableGo.js";
import { evaluateEngine3V7LiveGate } from "../logic/engine6/engine3V7LiveGate.js";

const MID = S.ZACC.midline;
const LONG = (m) => (m ? "SHORT" : "LONG");
const between = (outs, a, b) => outs.filter((o) => o.hhmm >= a && o.hhmm <= b);
const tag = (outs) => outs.slice(0, 4).map((o) => `${F.brief(o)} go=${JSON.stringify(o.go ?? o.goShadow)}`).join(" | ");

// The Dec 8 shape (SYNTHETIC) was built around the 20% buffer of Dec 8 (8 pts on this 40-pt zone; "pokes 1-4 pts into the
// buffer", pullback limit at the 7,234 buffer top). The owner set the shared buffer back to 15% on Dec 10; these tests check
// the stable-GO mechanics, not the buffer size, so the shape stays pinned at 20% (same practice as #691 pinning a 15% shape).
// The live buffer value is tested in engine3V7ZoneBuffer.test.js.
const CFG_BUFFER20 = { ...C, location: { ...C.location, bandPctOfWidth: 0.2 } };
function run(fx, { go, mirror = false, from = "07:55", to = null, extra = {}, max = null, config = CFG_BUFFER20 } = {}) {
  const b1 = mirror ? F.mirrorBars(fx.b1, MID) : fx.b1;
  const i = (hh) => Math.round((F.az("2026-12-07", hh) - fx.t0) / F.M);
  const ex = typeof extra === "function" ? extra : () => extra;
  return F.walk({ b1, t0: fx.t0, from: i(from), to: to ? i(to) : b1.length - 1, zone: S.ZACC, config,
    extra: (k, now) => ({ acceptanceEnabled: true, ...(go === undefined ? {} : { stableGoEnabled: go }), ...(max === undefined ? {} : { goMaxMinutes: max }), ...ex(k, now) }) }).outs;
}
const goOf = (o) => o.go ?? o.goShadow;

test("Dec 8 shape: acceptance LONG inside the zone, pokes 1-4 pts into the buffer, runs above it: ON = ONE continuous GO (entry OK every minute); OFF flickers and is unchanged; mirror too", () => {
  for (const mirror of [false, true]) {
    const on = run(S.dec8(), { go: true, mirror });
    const first = on.find((o) => o.go?.active);
    assert.ok(first && first.hhmm >= "09:00" && first.hhmm <= "09:03", tag(on.filter((o) => o.go?.active)));
    assert.equal(first.go.side, LONG(mirror));
    assert.equal(first.go.startedThisCycle, true);
    const span = between(on, first.hhmm, "11:50");
    // One GO: same start time every minute, active, direction = GO side, entry OK yes, through the buffer pokes and the run above it.
    assert.ok(span.every((o) => o.go.active && o.go.startedAtMs === first.go.startedAtMs && o.direction === LONG(mirror) && o.entryOk === "yes"),
      tag(span.filter((o) => !(o.go.active && o.go.startedAtMs === first.go.startedAtMs && o.entryOk === "yes"))));
    // Above the buffer the visit is over, the GO is not: priceVsEntryArea BEYOND_FAVORABLE with the pullback limit.
    const above = between(on, "10:55", "11:25");
    assert.ok(above.length > 0 && above.every((o) => !o.visit.active && o.go.priceVsEntryArea === "BEYOND_FAVORABLE"), tag(above));
    assert.ok(above.every((o) => o.go.limitPrice === (mirror ? 7178 : 7234)));
    assert.ok(above.every((o) => o.decidedBy === "Stable GO" && /^Stable GO \(P14\)/.test(o.reason)));
    // The minutes where the fresh checks would have blocked are published as information only.
    assert.ok(span.some((o) => (o.entryEligibility.freshBlockersIgnoredByGo ?? []).length > 0));
    assert.ok(span.every((o) => o.entryEligibility.ok === true && o.entryEligibility.blockers.length === 0));
    assert.ok(span.every((o) => o.revision.endsWith("+ACC+GO")));

    // OFF: today's flicker (entry OK -> no -> OK), no `go`, a goShadow record only.
    const off = run(S.dec8(), { go: false, mirror });
    const offSpan = between(off, first.hhmm, "11:50");
    assert.ok(offSpan.some((o) => o.entryOk === "no") && offSpan.some((o) => o.entryOk === "yes"));
    assert.ok(off.every((o) => o.go === undefined && o.goShadow && o.goShadow.liveEffect === false));
    assert.ok(off.every((o) => !o.revision.includes("+GO")));
  }
});

test("switch OFF: every record identical to a run with no switch given except the added goShadow; state identical except goShadow", () => {
  const fx = S.dec8();
  const a = run(fx, { go: undefined, max: undefined }), b = run(fx, { go: false, max: undefined });
  const strip = (o) => { const { goShadow, ...x } = o; return x; };
  assert.deepEqual(a.map(strip), b.map(strip));
  assert.ok(a.every((o) => o.goShadow && o.goShadow.shadow === true));
  // The shadow shows what ON would do (same start as ON with the same time limit).
  const on = run(fx, { go: true, max: 60 }), sh = run(fx, { go: false, max: 60 });
  assert.equal(on.find((o) => o.go?.active).go.startedAtMs, sh.find((o) => o.goShadow?.active).goShadow.startedAtMs);
});

test("held 10m break below the midline ends a LONG GO; a single 10m close below does not; a wick below does not; mirror too", () => {
  for (const mirror of [false, true]) {
    const held = run(S.dec7Tail(heldBreakBelow), { go: true, mirror });
    const end = held.find((o) => o.go && !o.go.active && o.go.endReason);
    assert.ok(end, tag(between(held, "10:15", "10:40")));
    assert.equal(end.go.endReason, "HELD_10M_BREAK_AGAINST");
    assert.ok(end.hhmm >= "10:30" && end.hhmm <= "10:31", F.brief(end));
    assert.ok(between(held, "09:03", "10:29").every((o) => o.go.active), tag(between(held, "09:03", "10:29").filter((o) => !o.go.active)));
    for (const tail of [closeBelowThenBack, S.wickBelow]) {
      const o = run(S.dec7Tail(tail), { go: true, mirror });
      const after = between(o, "09:03", o.at(-1).hhmm);
      assert.ok(after.every((x) => x.go.active && x.entryOk === "yes"), tag(after.filter((x) => !x.go.active)));
    }
  }
});

test("Engine 22 count killed (10m close below the card's hard limit, no held break) ends the GO; a kill already there at the start does not; mirror too", () => {
  for (const mirror of [false, true]) {
    const card = S.card({ mirror });
    const o = run(S.dec7Tail(closeBelowThenBack), { go: true, mirror, extra: { r5Enabled: true, engine22WaveStrategy: card } });
    const start = o.find((x) => x.go?.active);
    assert.ok(start, tag(o.slice(-3)));
    const end = o.find((x) => x.go && !x.go.active && x.go.endReason);
    assert.ok(end, tag(between(o, "10:15", "10:35")));
    assert.equal(end.go.endReason, "ENGINE22_COUNT_INVALIDATED");
    assert.ok(end.hhmm >= "10:20" && end.hhmm <= "10:21", F.brief(end));
  }
});

test("time limit: go.maxMinutes after the start with no fill ends it (TIME_LIMIT_NO_FILL); a filled trade in the GO's direction keeps it; null = no limit", () => {
  const fx = S.dec8();
  const o = run(fx, { go: true, max: 30 });
  const first = o.find((x) => x.go?.active);
  const end = o.find((x) => x.go && !x.go.active && x.go.endReason === "TIME_LIMIT_NO_FILL");
  assert.ok(end);
  assert.equal(Math.round((end.now - first.now) / 60000), 30);
  assert.equal(end.go.minutesActive, 30);
  const filled = run(fx, { go: true, max: 30, extra: { openTradeDirection: "LONG" } });
  assert.ok(between(filled, first.hhmm, "11:50").every((x) => x.go.active && x.go.startedAtMs === first.go.startedAtMs));
  assert.ok(between(filled, first.hhmm, "11:50").every((x) => x.go.filled === true));
  assert.equal(C.go.maxMinutes, 60);
});

test("an opposite call ends the GO (OPPOSITE_CALL); after the GO ends a new GO can start only on a later cycle with fresh checks", () => {
  const o = run(S.dec8(), { go: true });
  const end = o.find((x) => x.go && !x.go.active && x.go.endReason === "OPPOSITE_CALL");
  assert.ok(end, tag(o.slice(-3)));
  assert.equal(end.direction, "SHORT");
  assert.equal(end.entryOk, "no");
});

test("a GO cannot START above the buffer (P9); it starts in the buffer; acceptance follows P9 (no in-zone special case) with the switch ON", () => {
  const fx = S.dec8();
  // Switch turned ON at 10:55 while price is above the buffer: no GO until price is back in the entry area (11:30s).
  const on = run(fx, { go: undefined, extra: (k, now) => ({ stableGoEnabled: now >= F.az("2026-12-07", "10:55") }) });
  const after = between(on, "10:55", "11:59");
  const started = after.find((o) => o.go?.active);
  assert.ok(between(on, "10:55", "11:30").every((o) => !o.go?.active), tag(between(on, "10:55", "11:30").filter((o) => o.go?.active)));
  if (started) assert.ok(started.location.price <= 7234 && started.location.priceInZoneOrBand === true, F.brief(started));
  // Acceptance owner whose closes are all IN the buffer: ON = acceptance LONG + GO started in the buffer; OFF = the #680 special case.
  const { bufferOwner } = S;
  const onB = run(bufferOwner(), { go: true });
  const g = onB.find((o) => o.go?.active);
  assert.ok(g, tag(onB.filter((o) => o.direction === "LONG")));
  assert.ok(g.location.price > S.ZACC.high && g.location.price <= 7234, F.brief(g));
  assert.equal(g.go.priceVsEntryArea, "INSIDE");
  assert.ok(onB.every((o) => !(o.entryEligibility?.freshBlockersIgnoredByGo ?? []).includes("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE")));
  assert.ok(onB.every((o) => o.evidence?.midline?.acceptance?.callBlockedOutsideZone !== true));
  const offB = run(bufferOwner(), { go: false });
  assert.ok(offB.some((o) => o.evidence?.midline?.acceptance?.callBlockedOutsideZone === true));
});

test("entry area, limit price and priceVsEntryArea for LONG and SHORT", () => {
  const g = { low: 7186, high: 7226, midline: 7206, band: 8 };
  const above = entryAreaOf(g, "ABOVE"), below = entryAreaOf(g, "BELOW");
  assert.deepEqual([above.low, above.high], [7186, 7234]);
  assert.deepEqual([below.low, below.high], [7178, 7226]);
  assert.equal(limitPriceOf("LONG", above), 7234);
  assert.equal(limitPriceOf("SHORT", below), 7178);
  assert.equal(priceVsEntryArea("LONG", above, 7229), "INSIDE");
  assert.equal(priceVsEntryArea("LONG", above, 7247.5), "BEYOND_FAVORABLE");
  assert.equal(priceVsEntryArea("LONG", above, 7180), "BEYOND_AGAINST");
  assert.equal(priceVsEntryArea("SHORT", below, 7183), "INSIDE");
  assert.equal(priceVsEntryArea("SHORT", below, 7170), "BEYOND_FAVORABLE");
  assert.equal(priceVsEntryArea("SHORT", below, 7230), "BEYOND_AGAINST");
  assert.equal(priceVsEntryArea("LONG", above, null), "UNKNOWN");
});

// --- stepGo unit tests (pure) -----------------------------------------------------------------------------------------
const G = { low: 100, high: 120, midline: 110, band: 4 };
const bar = (i, c) => ({ startMs: i * 600000, closeTimeMs: (i + 1) * 600000, open: c, high: c + 1, low: c - 1, close: c });
const call = (direction, grade = "A") => ({ direction, grade, heldCycles: 2, call: { candidateId: "C1" } });
const start = (extra = {}) => stepGo({ prior: null, now: 10 * 600000, price: 115, call: call("LONG"), startOk: true, g: G, bufferSide: "ABOVE", ...extra });

test("stepGo: starts only on startOk with a call; record fields; grade may change while active", () => {
  assert.equal(stepGo({ now: 1, price: 115, call: call("LONG"), startOk: false, g: G }).state, null);
  assert.equal(stepGo({ now: 1, price: 115, call: call("NEUTRAL"), startOk: true, g: G }).state, null);
  const s = start();
  assert.equal(s.state.schema, GO_STATE_SCHEMA);
  assert.deepEqual([s.record.active, s.record.side, s.record.grade, s.record.startPrice, s.record.limitPrice, s.record.priceVsEntryArea], [true, "LONG", "A", 115, 124, "INSIDE"]);
  const n = stepGo({ prior: s.state, now: 10 * 600000 + 60000, price: 126, call: call("LONG", "B"), startOk: false, g: G });
  assert.deepEqual([n.record.active, n.record.grade, n.record.priceVsEntryArea, n.record.minutesActive], [true, "B", "BEYOND_FAVORABLE", 1]);
  // A NEUTRAL / WAIT cycle (visit over, chop, weakening) changes nothing.
  const w = stepGo({ prior: n.state, now: 10 * 600000 + 120000, price: 130, call: { direction: "WAIT", grade: "none" }, startOk: false, g: null });
  assert.equal(w.record.active, true);
  assert.equal(w.record.grade, "B");
});

test("stepGo end conditions: opposite call; held break (2 closes, confirm after start); kill transitions and sides; time limit vs fill", () => {
  const s0 = start().state, t = (m) => 10 * 600000 + m * 60000;
  assert.equal(stepGo({ prior: s0, now: t(1), price: 115, call: call("SHORT") }).record.endReason, "OPPOSITE_CALL");
  const bars = [bar(9, 115), bar(10, 108), bar(11, 107)];
  assert.equal(stepGo({ prior: s0, now: 12 * 600000, price: 107, call: call("LONG"), bars10m: bars }).record.endReason, "HELD_10M_BREAK_AGAINST");
  assert.equal(stepGo({ prior: s0, now: 11 * 600000, price: 108, call: call("LONG"), bars10m: bars.slice(0, 2) }).record.active, true, "one close below is not a break");
  assert.equal(stepGo({ prior: s0, now: 12 * 600000, price: 110, call: call("LONG"), bars10m: [bar(9, 115), bar(10, 109.6), bar(11, 109.7)] }).record.active, true, "closes in the hold band are holds");
  assert.equal(heldBreakAgainst({ side: "SHORT", midline: 110, bars10m: [bar(10, 112), bar(11, 113)], sinceMs: 0, now: 12 * 600000 }).holdClose, 113);
  // Kill: against the LONG ends it; a CLOSE_ABOVE kill (against a SHORT) does not; a kill already there at the start does not.
  assert.equal(stepGo({ prior: s0, now: t(1), price: 115, call: call("LONG"), killed: { killed: true, when: "CLOSE_BELOW", reason: "COUNT_KILLED_10M_CLOSE" } }).record.endReason, "ENGINE22_COUNT_INVALIDATED");
  assert.equal(stepGo({ prior: s0, now: t(1), price: 115, call: call("LONG"), killed: { killed: true, when: null, reason: "ENGINE22_COUNT_INVALID" } }).record.endReason, "ENGINE22_COUNT_INVALIDATED");
  assert.equal(stepGo({ prior: s0, now: t(1), price: 115, call: call("LONG"), killed: { killed: true, when: "CLOSE_ABOVE" } }).record.active, true);
  const sk = start({ killed: { killed: true, when: "CLOSE_BELOW" } }).state;
  assert.equal(stepGo({ prior: sk, now: t(1), price: 115, call: call("LONG"), killed: { killed: true, when: "CLOSE_BELOW" } }).record.active, true);
  // Time limit (config 60): 59 min on, 60 min off; null = none; a fill in the GO's direction keeps it.
  assert.equal(stepGo({ prior: s0, now: t(59), price: 115, call: call("LONG") }).record.active, true);
  const tl = stepGo({ prior: s0, now: t(60), price: 115, call: call("LONG") });
  assert.deepEqual([tl.record.active, tl.record.endReason, tl.record.minutesActive], [false, "TIME_LIMIT_NO_FILL", 60]);
  assert.equal(stepGo({ prior: s0, now: t(600), price: 115, call: call("LONG"), maxMinutes: null }).record.active, true);
  assert.equal(stepGo({ prior: s0, now: t(600), price: 115, call: call("LONG"), openTradeDirection: "LONG" }).record.active, true);
  // No restart on the cycle that ended it, even with a fresh OK.
  assert.equal(stepGo({ prior: s0, now: t(60), price: 115, call: call("LONG"), startOk: true, g: G }).record.active, false);
  assert.equal(stepGo({ prior: tl.state, now: t(61), price: 115, call: call("LONG"), startOk: true, g: G }).record.active, true);
});

test("Engine 6 gate with the switch ON: an active GO in the buffer passes v7's entry / held checks; above the buffer the gate's OWN location check still blocks (Engine 6 change needed)", () => {
  const on = run(S.dec8(), { go: true });
  const cand = { candidateId: "C1", zoneId: "Z1" };
  const gate = (o) => evaluateEngine3V7LiveGate({ v7: { ...o, health: { ok: true } }, engine4Confirm: { confirmed: true, direction: "LONG", blockers: [] }, engine26LocationCandidate: cand, evaluationTimeMs: o.now });
  const inBuf = F.at(on, "10:30");
  assert.equal(inBuf.go.active, true);
  const gi = gate(inBuf).blockers;
  assert.ok(!gi.includes("ENGINE3_V7_ENTRY_NOT_OK") && !gi.includes("ENGINE3_V7_HELD_LESS_THAN_2_CYCLES") && !gi.includes("ENGINE3_V7_NO_DIRECTION") && !gi.includes("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND"), gi.join(","));
  const up = F.at(on, "11:05");
  assert.equal(up.go.active, true);
  const gu = gate(up).blockers;
  assert.ok(!gu.includes("ENGINE3_V7_ENTRY_NOT_OK") && !gu.includes("ENGINE3_V7_NO_DIRECTION"), gu.join(","));
  assert.ok(gu.includes("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND"), "the gate's own location check (Engine 6 code) still blocks above the buffer");
});

test("switch reader, args win, config labels; runEngine3V7Cycle reads ENGINE3_V7_STABLE_GO_ENABLED; buildEngine3V7 never reads env", () => {
  assert.equal(engine3V7StableGoEnabled({}), false);
  for (const v of ["yes", "true", "on", "1", " YES "]) assert.equal(engine3V7StableGoEnabled({ ENGINE3_V7_STABLE_GO_ENABLED: v }), true);
  assert.equal(engine3V7StableGoEnabled({ ENGINE3_V7_STABLE_GO_ENABLED: "no" }), false);
  assert.equal(stableGoOn({}, C), false);
  assert.equal(stableGoOn({ stableGoEnabled: true }, C), true);
  assert.equal(stableGoOn({ stableGoEnabled: false }, { ...C, go: { ...C.go, enabled: true } }), false);
  assert.equal(C.go.enabled, false);
  assert.equal(ENGINE3_V7_PROVENANCE["go.enabled"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_PROVENANCE["go.maxMinutes"], "PRE_REGISTERED");
  const fx = S.dec8();
  const args = { engine26LocationCandidate: F.candidate(S.ZACC), engine26ReactionHandoff: F.handoff(), bars1m: fx.b1, bars5m: F.to5m(fx.b1), evaluationTimeMs: F.az("2026-12-07", "09:30") + 30000 };
  const prev = process.env.ENGINE3_V7_STABLE_GO_ENABLED;
  const io = { load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }) };
  try {
    process.env.ENGINE3_V7_STABLE_GO_ENABLED = "yes";
    assert.ok(runEngine3V7Cycle({ args, ...io }).output.go);
    assert.equal(buildEngine3V7(args).output.go, undefined);
    assert.ok(runEngine3V7Cycle({ args: { ...args, stableGoEnabled: false }, ...io }).output.goShadow);
  } finally {
    if (prev === undefined) delete process.env.ENGINE3_V7_STABLE_GO_ENABLED; else process.env.ENGINE3_V7_STABLE_GO_ENABLED = prev;
  }
});

test("no lookahead: bars after now change nothing in the GO", () => {
  const fx = S.dec8();
  const cut = F.az("2026-12-07", "10:40") / 1000;
  const a = run({ ...fx, b1: fx.b1.filter((b) => b.time < cut + 60) }, { go: true, to: "10:40" });
  const b = run(fx, { go: true, to: "10:40" });
  assert.deepEqual(a.map((o) => o.go), b.map((o) => o.go));
});
