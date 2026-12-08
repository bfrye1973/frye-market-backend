// Engine 3 v7 midline ACCEPTANCE (owner Dec 7 2026 19:22 AZ). SYNTHETIC fixtures only (engine3V7Acceptance.fixtures.js).
// Switch ENGINE3_V7_ACCEPTANCE_ENABLED / args.acceptanceEnabled, default OFF.
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7Acceptance.fixtures.js";
import { ENGINE3_V7_CONFIG as C, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7, runEngine3V7Cycle, engine3V7AcceptanceEnabled } from "../logic/engine3/v7/runEngine3V7.js";
import { readAcceptance } from "../logic/engine3/v7/midlineAcceptance.js";

const MID = X.ZACC.midline;
const between = (outs, a, b) => outs.filter((o) => o.hhmm >= a && o.hhmm <= b);
const tag = (outs) => outs.slice(0, 4).map(F.brief).join(" | ");
const LONG = (m) => (m ? "SHORT" : "LONG");
const SHORT = (m) => (m ? "LONG" : "SHORT");

function run(fx, { on, mirror = false, from = "07:55", to = null, extra = {}, ...rest } = {}) {
  const b1 = mirror ? F.mirrorBars(fx.b1, MID) : fx.b1;
  const n = b1.length;
  const i = (hh) => Math.round((F.az("2026-12-07", hh) - fx.t0) / F.M);
  return F.walk({ b1, t0: fx.t0, from: i(from), to: to ? i(to) : n - 1, zone: X.ZACC, extra: { ...(on === undefined ? {} : { acceptanceEnabled: on }), ...extra }, ...rest }).outs;
}
const strip = (o) => { const x = structuredClone(o); if (x.evidence?.midline) delete x.evidence.midline.acceptanceShadow; return x; };

test("Dec 7 shape: 6 completed 10m closes above the midline, never tested: ON = LONG (path C MIDLINE_ACCEPTANCE, grade A, entry OK); OFF = the live miss (SHORT at the top); mirror too", () => {
  for (const mirror of [false, true]) {
    const off = run(X.dec7(), { on: false, mirror });
    const on = run(X.dec7(), { on: true, mirror });
    // OFF: no LONG at all, SHORT path A / path C repeated defense at the top (rule 15 blocks entry) = the miss.
    assert.ok(!off.some((o) => o.direction === LONG(mirror)), tag(off.filter((o) => o.direction === LONG(mirror))));
    assert.ok(off.some((o) => o.direction === SHORT(mirror) && o.subtype === "REPEATED_DEFENSE"));
    // The 6th 10m close above the band is the 08:50 bar (closes 09:00): no acceptance LONG before it.
    assert.ok(!between(on, "07:55", "08:59").some((o) => o.direction === LONG(mirror)), `${mirror}`);
    const first = on.find((o) => o.direction === LONG(mirror));
    assert.equal(first.subtype, "MIDLINE_ACCEPTANCE");
    assert.equal(first.path, "C");
    assert.equal(first.grade, "A");
    assert.equal(first.entryOk, "yes");
    assert.ok(first.hhmm >= "09:00" && first.hhmm <= "09:03", F.brief(first));
    const sh = first.evidence.midline.acceptanceShadow;
    assert.equal(sh.wouldOwn, mirror ? "SELLERS" : "BUYERS");
    assert.equal(sh.owner.source, "ACCEPTANCE");
    assert.ok(sh.closesInRow >= C.acceptance.acceptanceBars10m);
    // From the 6th close on: never the other direction.
    assert.ok(!between(on, "09:00", "11:00").some((o) => o.direction === SHORT(mirror)), tag(between(on, "09:00", "11:00").filter((o) => o.direction === SHORT(mirror))));
    // The held SHORT made before acceptance is dropped to NEUTRAL with the owner's reason (Rule B).
    const sup = on.find((o) => o.reasonCodes.includes("MIDLINE_OWNER_AGAINST_CALL_ACCEPTANCE"));
    assert.ok(sup && sup.direction === "NEUTRAL", tag(between(on, "08:58", "09:02")));
    assert.match(sup.reason, new RegExp(`${SHORT(mirror)} suppressed: ${mirror ? "sellers" : "buyers"} own the midline \\(acceptance\\)`));
  }
});

test("Rule B: with buyers owning the midline, the sellers' rejections of the zone top give no SHORT (NEUTRAL with the reason); they lower the LONG's grade, never flip it; mirror too", () => {
  for (const mirror of [false, true]) {
    const on = run(X.dec7(), { on: true, mirror });
    const after = between(on, "09:00", "11:00").filter((o) => o.visit.active);
    // The top rejections are still read (suppressed, published), never a call.
    assert.ok(after.some((o) => o.evidence.midline.acceptance.suppressed.some((c) => c.subtype === "REPEATED_DEFENSE" && c.level === (mirror ? "BOTTOM" : "TOP"))));
    assert.ok(after.every((o) => o.evidence.candidates[SHORT(mirror)].length === 0));
    // Grade cut with the note, the call stays LONG.
    const cut = after.find((o) => o.direction === LONG(mirror) && o.grading.notes.some((n) => /lowers the grade; (buyers|sellers) own the midline, no (SHORT|LONG)/.test(n)));
    assert.ok(cut, tag(after));
    assert.equal(cut.grade, "B");
  }
  // NEUTRAL with the reason when only the opposite side had a path (no LONG candidate: price below the band, held call cleared).
  const on = run(X.dec7(), { on: true });
  const neutral = on.filter((o) => o.reasonCodes.includes("MIDLINE_OWNER_AGAINST_CALL_ACCEPTANCE") || o.reasonCodes.includes("OPPOSITE_SUPPRESSED_MIDLINE_OWNER_ACCEPTANCE"));
  assert.ok(neutral.length >= 1);
  assert.ok(neutral.every((o) => o.direction === "NEUTRAL"));
});

test("a single 10m close below the band resets the run, keeps the owner and the LONG (grade lowered); a held 10m break below (2 bars) hands the midline to the sellers; mirror too", () => {
  for (const mirror of [false, true]) {
    const one = run(X.dec7({ tail: X.closeBelowThenBack }), { on: true, mirror });
    const at = F.at(one, "10:21");
    assert.equal(at.evidence.midline.acceptanceShadow.side, mirror ? "BUYERS" : "SELLERS");
    assert.equal(at.evidence.midline.acceptanceShadow.closesInRow, 1);
    assert.equal(at.evidence.midline.acceptanceShadow.wouldOwn, mirror ? "SELLERS" : "BUYERS");
    assert.equal(at.evidence.midline.acceptanceShadow.flipPending, true);
    assert.ok(between(one, "10:20", "10:39").every((o) => o.direction === LONG(mirror)), tag(between(one, "10:20", "10:39").filter((o) => o.direction !== LONG(mirror))));
    assert.ok(at.grading.notes.some((n) => /one 10m close beyond the midline band against the owner/.test(n)));
    assert.ok(at.reasonCodes.includes("MIDLINE_OWNED_BY_ACCEPTANCE_10M_CANCEL_ONLY"));
    // Back above: the run restarts at 1 on the buyers' side, the flip is no longer pending.
    assert.equal(F.at(one, "10:31").evidence.midline.acceptanceShadow.flipPending, false);

    const held = run(X.dec7({ tail: X.heldBreakBelow }), { on: true, mirror });
    const h = F.at(held, "10:30");
    assert.equal(h.evidence.midline.acceptanceShadow.wouldOwn, mirror ? "BUYERS" : "SELLERS");
    assert.equal(h.evidence.midline.acceptanceShadow.owner.source, "HELD_10M_BREAK");
    assert.equal(h.direction, "NEUTRAL");
    assert.match(h.reason, new RegExp(`${LONG(mirror)} suppressed: ${mirror ? "buyers" : "sellers"} own the midline`));
    assert.ok(!between(held, "10:30", "10:59").some((o) => o.direction === LONG(mirror)));
    assert.ok(between(held, "10:30", "10:59").some((o) => o.direction === SHORT(mirror)));
  }
});

test("readAcceptance: hold band counts for the holding side, a close beyond the band on the other side breaks the run, 6 in a row = owner, held break flips it", () => {
  const g = { midline: 100, low: 80, high: 120 };
  const bars = (closes) => closes.map((c, i) => ({ startMs: i * 600000, closeTimeMs: (i + 1) * 600000, open: c, high: c + 1, low: c - 1, close: c }));
  const now = 1e12;
  let r = readAcceptance({ e10: bars([105, 106, 100.4, 99.6, 107, 108]), g, now });
  assert.equal(r.side, "BUYERS"); assert.equal(r.closesInRow, 6); assert.equal(r.owner.source, "ACCEPTANCE"); // 100.4 / 99.6 in the band
  r = readAcceptance({ e10: bars([105, 106, 107, 99.4, 107, 108]), g, now });
  assert.equal(r.closesInRow, 2); assert.equal(r.owner, null); assert.equal(r.lastResetMs, 5 * 600000);
  r = readAcceptance({ e10: bars([100, 100.2, 105, 106, 107, 108, 109]), g, now });
  assert.equal(r.closesInRow, 5, "in-band closes with no run and no owner start nothing"); assert.equal(r.owner, null);
  r = readAcceptance({ e10: bars([105, 105, 105, 105, 105, 105, 95, 100.3]), g, now });
  assert.equal(r.owner.side, "BUYERS"); assert.equal(r.flipPendingMs, null, "a close back in the band clears the pending break");
  r = readAcceptance({ e10: bars([105, 105, 105, 105, 105, 105, 95, 94]), g, now });
  assert.equal(r.owner.side, "SELLERS"); assert.equal(r.owner.source, "HELD_10M_BREAK");
  r = readAcceptance({ e10: bars([105, 105, 105, 105, 105, 105, 95]), g, now: 6.5 * 600000 });
  assert.equal(r.bars, 6, "a bar not completed by now is never read (no lookahead)");
});

test("defended-test owner (10m bias) works as before: Case 001 sellers' bias, ON = OFF on every minute (direction, grade, entry)", () => {
  const fx = F.case001();
  const go = (on) => F.walk({ b1: fx.b1, t0: fx.t0, from: 0, to: fx.b1.length - 1, zone: F.DEC2,
    extra: (k, now) => ({ engine22Submicro: F.case001Engine22(now), acceptanceEnabled: on }) }).outs;
  const off = go(false), on = go(true);
  assert.ok(on.some((o) => o.evidence?.midline?.bias), "the fixture has a 10m bias");
  on.forEach((o, i) => {
    assert.equal(o.direction, off[i].direction, `${o.hhmm}`);
    assert.equal(o.grade, off[i].grade, `${o.hhmm}`);
    assert.equal(o.entryOk, off[i].entryOk, `${o.hhmm}`);
  });
  // With a bias, it stays the owner even when acceptance would name the other side.
  for (const o of on.filter((x) => x.evidence?.midline?.bias && x.evidence.midline.acceptance?.owner)) assert.equal(o.evidence.midline.acceptance.owner.side, o.evidence.midline.bias.side);
});

test("switch OFF: decisions identical to a run with no switch given; only the shadow field is added; nothing written ON-only", () => {
  for (const fx of [X.dec7(), X.dec7({ tail: X.heldBreakBelow })]) {
    const none = run(fx, {});
    const off = run(fx, { on: false });
    assert.deepEqual(off.map(strip), none.map(strip));
    assert.deepEqual(off.map((o) => o.evidence?.midline?.acceptanceShadow ?? null), none.map((o) => o.evidence?.midline?.acceptanceShadow ?? null));
    for (const o of off) {
      assert.ok(!/\+ACC/.test(o.revision));
      assert.equal(o.evidence?.midline?.acceptance, undefined);
      assert.ok(!o.reasonCodes.some((c) => /ACCEPTANCE/.test(c)));
      if (o.evidence?.midline?.acceptanceShadow) { assert.equal(o.evidence.midline.acceptanceShadow.enabled, false); assert.equal(o.evidence.midline.acceptanceShadow.liveEffect, false); }
    }
    // The shadow says what ON would do.
    assert.ok(off.some((o) => o.evidence?.midline?.acceptanceShadow?.wouldCall === "LONG"));
  }
  const on = run(X.dec7(), { on: true });
  assert.ok(on.filter((o) => o.ok).every((o) => /\+ACC$/.test(o.revision)));
});

test("R5 'looked at' line: midline: buyers own (accepted above 6×10m) with the switch ON; OFF keeps 'no owner yet'", () => {
  const on = run(X.dec7(), { on: true, extra: { r5Enabled: true } });
  const off = run(X.dec7(), { on: false, extra: { r5Enabled: true } });
  const pa = (o) => o.context.lookedAt.find((l) => l.startsWith("4."));
  assert.equal(pa(F.at(on, "09:30")), "4. midline: buyers own (accepted above 6×10m); last sweep 7226");
  assert.match(pa(F.at(off, "09:30")), /^4\. midline: no owner yet/);
  assert.equal(F.at(on, "09:30").context.sources[3].data.acceptance.owner.side, "BUYERS");
  const m = run(X.dec7(), { on: true, mirror: true, extra: { r5Enabled: true } });
  assert.match(pa(F.at(m, "09:30")), /^4\. midline: sellers own \(accepted below 6×10m\)/);
});

test("A++ only with the Engine 22 wave-end support: a plain rule 17 trend agreeing stops the acceptance call at A", () => {
  const trend = (k, now) => ({ acceptanceEnabled: true, engine22Submicro: { asOfMs: now, phase: "IMPULSE", wave: "3", waveDirection: "UP", trendDirection: "UP", expectedNextDirection: "UP", waveEnd: null } });
  const fx = X.dec7();
  const outs = F.walk({ b1: fx.b1, t0: fx.t0, from: 115, to: 125, zone: X.ZACC, extra: trend }).outs;
  const first = outs.find((o) => o.direction === "LONG");
  assert.ok(first, tag(outs));
  assert.equal(first.subtype, "MIDLINE_ACCEPTANCE");
  assert.notEqual(first.grade, "A++", F.brief(first));
  assert.ok(first.grading.notes.some((n) => /trend \(rule 17\) agrees, grade raised/.test(n)), JSON.stringify(first.grading.notes));
  assert.ok(first.grading.notes.some((n) => /A\+\+ needs the Engine 22 wave-end support/.test(n)), JSON.stringify(first.grading.notes));
});

test("no lookahead: future bars change nothing; env switch reader and config labels", () => {
  const fx = X.dec7({ tail: X.heldBreakBelow });
  const cut = F.az("2026-12-07", "09:30");
  const short = { ...fx, b1: fx.b1.filter((b) => b.time * 1000 < cut + 60000) };
  const a = run(fx, { on: true, to: "09:30" }), b = run(short, { on: true, to: "09:30" });
  assert.deepEqual(a.map((o) => [o.direction, o.grade, o.entryOk, o.reason]), b.map((o) => [o.direction, o.grade, o.entryOk, o.reason]));
  assert.equal(engine3V7AcceptanceEnabled({}), false);
  assert.equal(engine3V7AcceptanceEnabled({ ENGINE3_V7_ACCEPTANCE_ENABLED: "yes" }), true);
  assert.equal(engine3V7AcceptanceEnabled({ ENGINE3_V7_ACCEPTANCE_ENABLED: "no" }), false);
  assert.equal(C.acceptance.enabled, false);
  assert.equal(C.acceptance.acceptanceBars10m, 6);
  assert.equal(ENGINE3_V7_PROVENANCE["acceptance.enabled"], "OWNER_LOCKED");
  assert.equal(ENGINE3_V7_PROVENANCE["acceptance.acceptanceBars10m"], "PRE_REGISTERED");
});

test("runEngine3V7Cycle reads ENGINE3_V7_ACCEPTANCE_ENABLED (args win); buildEngine3V7 never reads env", () => {
  const fx = X.dec7();
  const now = F.az("2026-12-07", "09:30") + 30000;
  const args = { engine26LocationCandidate: F.candidate(X.ZACC), engine26ReactionHandoff: F.handoff(), bars1m: fx.b1, bars5m: F.to5m(fx.b1), evaluationTimeMs: now };
  const prev = process.env.ENGINE3_V7_ACCEPTANCE_ENABLED;
  try {
    process.env.ENGINE3_V7_ACCEPTANCE_ENABLED = "yes";
    const mem = { s: null };
    const cyc = runEngine3V7Cycle({ args, load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }), save: ({ state }) => { mem.s = state; return { saved: true, reasonCode: "STATE_SAVED" }; } });
    assert.equal(cyc.output.evidence.midline.acceptanceShadow.enabled, true);
    const direct = buildEngine3V7(args).output;
    assert.equal(direct.evidence.midline.acceptanceShadow.enabled, false);
    const forced = runEngine3V7Cycle({ args: { ...args, acceptanceEnabled: false }, load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }) });
    assert.equal(forced.output.evidence.midline.acceptanceShadow.enabled, false);
  } finally {
    if (prev === undefined) delete process.env.ENGINE3_V7_ACCEPTANCE_ENABLED; else process.env.ENGINE3_V7_ACCEPTANCE_ENABLED = prev;
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Fix 2 (owner Dec 7 19:56 AZ; Sentinel #680 finding 3): a NEW acceptance call, and an entry on an acceptance call, only
// while price is INSIDE the drawn zone (low <= price <= high). Outside it (approach buffer or beyond) acceptance keeps
// ownership / memory / Rule B, but makes no call and no entry OK.
const inZone = (o, z = X.ZACC) => o.location?.price >= z.low && o.location?.price <= z.high;
const codesOf = (o) => (o.entryEligibility?.blockers ?? []).map((b) => b?.code ?? b);
// Edge-hold off (config only): isolates the acceptance path in the buffer, where an EDGE_HOLD LONG would otherwise be called.
const NO_EDGE = { ...C, evidence: { ...C.evidence, edgeMinCloseLocation: 2 } };
const GATE_OFF = { ...C, acceptance: { ...C.acceptance, callNeedsPriceInsideZone: false } };

test("Fix 2: buyers own the midline by acceptance while price is in the buffer above the zone: no acceptance call (NEUTRAL with the reason); back inside the zone the call is allowed; mirror too", () => {
  for (const mirror of [false, true]) {
    const on = run(X.bufferOwner(), { on: true, mirror, config: NO_EDGE });
    const owned = on.filter((o) => o.evidence?.midline?.acceptance?.owner);
    const out = owned.filter((o) => !inZone(o));
    assert.ok(out.length >= 20, `${mirror} ${out.length}`);
    for (const o of out) {
      assert.notEqual(o.subtype, "MIDLINE_ACCEPTANCE", F.brief(o));
      assert.ok(!o.evidence.candidates[LONG(mirror)].some((c) => c.subtype === "MIDLINE_ACCEPTANCE"), F.brief(o));
      assert.equal(o.evidence.midline.acceptanceShadow.callBlockedOutsideZone, true);
      assert.equal(o.evidence.midline.acceptanceShadow.wouldCall, null);
      assert.equal(o.evidence.midline.acceptanceShadow.wouldOwn, mirror ? "SELLERS" : "BUYERS");
    }
    const neutral = out.filter((o) => o.reasonCodes.includes("ACCEPTANCE_CALL_NEEDS_PRICE_INSIDE_ZONE"));
    assert.ok(neutral.length >= 10, tag(out));
    assert.ok(neutral.every((o) => o.direction === "NEUTRAL" && o.entryOk !== "yes"));
    assert.match(neutral[0].reason, new RegExp(`${LONG(mirror)} not called: acceptance call needs price inside the zone 7186-7226 \\(${mirror ? "sellers" : "buyers"} own the midline\\)`));
    // Back inside: the acceptance call comes (rule 12 hold), entry OK, price inside.
    const call = on.find((o) => o.direction === LONG(mirror) && o.subtype === "MIDLINE_ACCEPTANCE");
    assert.ok(call && inZone(call) && call.hhmm >= "09:30", tag(on.filter((o) => o.direction !== "NEUTRAL")));
    assert.ok(on.some((o) => o.subtype === "MIDLINE_ACCEPTANCE" && o.entryOk === "yes" && inZone(o)));
    // Without the config isolation: an acceptance call / acceptance entry never appears outside the zone either.
    const real = run(X.bufferOwner(), { on: true, mirror });
    assert.ok(real.filter((o) => !inZone(o)).every((o) => o.subtype !== "MIDLINE_ACCEPTANCE"), tag(real.filter((o) => !inZone(o) && o.subtype === "MIDLINE_ACCEPTANCE")));
  }
});

test("Fix 2: a held acceptance call that moves into the buffer keeps its direction but gets no entry OK ('acceptance call needs price inside the zone'); back inside, entry OK again; mirror too", () => {
  for (const mirror of [false, true]) {
    const on = run(X.dec7({ tail: X.intoBufferAbove }), { on: true, mirror });
    const outAcc = on.filter((o) => o.subtype === "MIDLINE_ACCEPTANCE" && !inZone(o));
    assert.ok(outAcc.length >= 1, tag(on.filter((o) => !inZone(o))));
    for (const o of outAcc) {
      assert.equal(o.direction, LONG(mirror));
      assert.equal(o.entryOk, "no", F.brief(o));
      assert.ok(codesOf(o).includes("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE"), F.brief(o));
    }
    assert.match(outAcc[0].reason, /acceptance call needs price inside the zone 7186-7226/);
    // Every entry OK on an acceptance call is inside the drawn zone; there is one after the return.
    assert.ok(on.filter((o) => o.subtype === "MIDLINE_ACCEPTANCE" && o.entryOk === "yes").every((o) => inZone(o)));
    assert.ok(on.some((o) => o.hhmm >= "10:45" && o.subtype === "MIDLINE_ACCEPTANCE" && o.entryOk === "yes"), tag(between(on, "10:45", "11:10")));
  }
});

test("Fix 2 Rule B outside the zone: the owner still suppresses the other side (same suppression with the zone gate on or off); never the other direction while outside", () => {
  for (const fx of [() => X.bufferOwner(), () => X.dec7({ tail: X.intoBufferAbove })]) {
    for (const mirror of [false, true]) {
      const on = run(fx(), { on: true, mirror });
      const ungated = run(fx(), { on: true, mirror, config: GATE_OFF });
      const out = on.map((o, i) => [o, ungated[i]]).filter(([o]) => o.evidence?.midline?.acceptance?.owner && !inZone(o));
      assert.ok(out.length >= 10);
      for (const [o, u] of out) {
        assert.equal(o.evidence.midline.acceptance.suppressedDirection, SHORT(mirror));
        assert.equal(o.evidence.candidates[SHORT(mirror)].length, 0);
        assert.notEqual(o.direction, SHORT(mirror), F.brief(o));
        assert.equal(o.evidence.midline.acceptance.suppressedDirection, u.evidence.midline.acceptance.suppressedDirection);
        assert.deepEqual(o.evidence.midline.acceptance.suppressed, u.evidence.midline.acceptance.suppressed);
      }
    }
  }
  // The gate is what makes the difference outside the zone: ungated, the acceptance call does show up there.
  const ungated = run(X.bufferOwner(), { on: true, config: { ...NO_EDGE, acceptance: GATE_OFF.acceptance } });
  assert.ok(ungated.some((o) => o.subtype === "MIDLINE_ACCEPTANCE" && !inZone(o)), "without the gate the buffer would get the acceptance call");
});

test("Fix 2, Dec 6 23:26-like shape (sellers accepted below the midline of 7,268-7,308, SHORT near the zone bottom): INSIDE the drawn zone the acceptance SHORT is still allowed (Fix 2 does not remove it); below the zone bottom no acceptance entry", () => {
  const z = X.ZDEC6;
  const on = run(X.dec6Bottom({ tail: X.intoBufferAbove }), { on: true, zone: z });
  const first = on.find((o) => o.direction === "SHORT" && o.subtype === "MIDLINE_ACCEPTANCE");
  assert.ok(first, tag(on));
  assert.equal(first.entryOk, "yes");
  assert.ok(inZone(first, z) && first.location.price - z.low < 12, F.brief(first)); // ~9-10 pts above the bottom, inside
  const okNearBottom = on.filter((o) => o.subtype === "MIDLINE_ACCEPTANCE" && o.entryOk === "yes" && o.location.price - z.low <= 2);
  assert.ok(okNearBottom.length >= 1 && okNearBottom.every((o) => inZone(o, z)), "an entry right at the bottom edge is still inside the zone");
  const below = on.filter((o) => o.subtype === "MIDLINE_ACCEPTANCE" && o.location.price < z.low);
  assert.ok(below.length >= 1);
  assert.ok(below.every((o) => o.entryOk === "no" && codesOf(o).includes("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE")), tag(below));
});

test("reset: a 10m close outside the zone + buffer ends the episode: the acceptance run restarts, no owner until 6 new closes", () => {
  const on = run(X.dec7({ tail: X.exitAndBack }), { on: true });
  assert.equal(F.at(on, "10:10").evidence.midline.acceptance.owner.side, "BUYERS");
  const back = between(on, "10:36", "11:00").filter((o) => o.evidence?.midline?.acceptanceShadow);
  assert.ok(back.length >= 10);
  for (const o of back) {
    assert.equal(o.evidence.midline.acceptanceShadow.owner, null, F.brief(o));
    assert.ok(o.evidence.midline.acceptanceShadow.closesInRow < C.acceptance.acceptanceBars10m);
    assert.notEqual(o.subtype, "MIDLINE_ACCEPTANCE");
  }
  assert.equal(F.at(on, "10:50").evidence.midline.acceptanceShadow.closesInRow, 2);
});

test("reset: the session gap (CME break 15:00-16:00 AZ) ends the visit; the new session's acceptance run starts from its own bars", () => {
  const on = run(X.sessionGap(), { on: true, from: "13:55", to: "17:20" });
  assert.equal(F.at(on, "15:00").evidence.midline.acceptance.owner.side, "BUYERS");
  const after = between(on, "16:00", "16:59").filter((o) => o.evidence?.midline?.acceptanceShadow);
  assert.ok(after.length >= 30);
  for (const o of after) {
    assert.equal(o.evidence.midline.acceptanceShadow.owner, null, F.brief(o));
    assert.ok(o.evidence.midline.acceptanceShadow.closesInRow <= 5, F.brief(o));
    assert.ok(!(o.direction === "LONG" && o.subtype === "MIDLINE_ACCEPTANCE"));
  }
  assert.equal(F.at(on, "16:20").evidence.midline.acceptanceShadow.closesInRow, 2);
  // 6 closes of the new session (16:00-16:50 bars) = owner again from the 17:00 close.
  assert.equal(F.at(on, "17:01").evidence.midline.acceptanceShadow.wouldOwn, "BUYERS");
});

test("Rule B vs a defended-test owner: a held acceptance LONG is cancelled when the sellers defend the midline 3 times on 10m (bias); NEUTRAL 'sellers own the midline (defended tests)'; mirror too", () => {
  for (const mirror of [false, true]) {
    const on = run(X.dec7({ tail: X.sellersDefendMidline }), { on: true, mirror });
    const cut = on.find((o) => o.reasonCodes.includes("MIDLINE_OWNER_AGAINST_CALL_ACCEPTANCE") && o.hhmm >= "10:20");
    assert.ok(cut, tag(between(on, "10:15", "11:00")));
    assert.equal(cut.direction, "NEUTRAL");
    assert.equal(cut.evidence.midline.bias.side, mirror ? "BUYERS" : "SELLERS");
    assert.match(cut.reason, new RegExp(`${LONG(mirror)} suppressed: ${mirror ? "buyers" : "sellers"} own the midline \\(defended tests\\)`));
    const before = on.filter((o) => o.k < cut.k && o.hhmm >= "10:20");
    assert.ok(before.every((o) => o.direction === LONG(mirror)), tag(before.filter((o) => o.direction !== LONG(mirror))));
    assert.ok(!on.filter((o) => o.k > cut.k).some((o) => o.direction === LONG(mirror)));
  }
});

test("Fix 2 config label: acceptance.callNeedsPriceInsideZone = true, OWNER_LOCKED", () => {
  assert.equal(C.acceptance.callNeedsPriceInsideZone, true);
  assert.equal(ENGINE3_V7_PROVENANCE["acceptance.callNeedsPriceInsideZone"], "OWNER_LOCKED");
});
