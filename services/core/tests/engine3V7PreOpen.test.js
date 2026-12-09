// Engine 3 v7 pre-open brief (owner "go" Dec 6 2026 16:49 AZ): the brief built at 15:45 AZ from v7's last pre-halt view,
// the carry at the reopen (switch ENGINE3_V7_PREOPEN_BRIEF_ENABLED, default OFF = shadow only), and its guards.
// SYNTHETIC fixtures only (tests/engine3V7PreOpen.fixtures.js). The Dec 6 case has a mirror.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as P from "./engine3V7PreOpen.fixtures.js";
import { candidate, handoff, alarmV2, series } from "./engine3V7.fixtures.js";
import { ENGINE3_V7_CONFIG as C, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { buildEngine3V7, runEngine3V7Cycle, loadEngine3V7State, saveEngine3V7State, resetEngine3V7LogLimiter } from "../logic/engine3/v7/runEngine3V7.js";
import { lastHaltStartMs, reopenAfterMs, inHalt, advance, decideCarry, engine3V7PreOpenBriefEnabled, preOpenEnabled } from "../logic/engine3/v7/preOpenBrief.js";

const { az, M, SUN, FRI } = P;
const at = (outs, day, hhmm) => outs.find((o) => o.day === day && o.hhmm === hhmm);
const sun = (outs, hhmm) => at(outs, SUN, hhmm);
const isLong = (o) => o?.direction === "LONG";
// The live decision fields (everything the Engine 6 v7 gate / Trader View read), without the pre-open fields. The stable GO
// shadow (#696) is left out too: with the pre-open switch ON a GO also ends at the halt (SESSION_HALT; own tests below).
function decisionView(o) {
  const { now, day, hhmm, preOpenBrief, preOpenBriefShadow, reasonCodes, context, goShadow, ...rest } = o;
  return { ...rest, reasonCodes: (reasonCodes ?? []).filter((c) => !/^PRE_OPEN_/.test(c)),
    ...(context ? { context: { ...context, lookedAt: context.lookedAt.filter((l) => !/pre-open brief/.test(l)) } } : {}) };
}
// The Dec 6 weekend, cached per variant (each run walks ~280 evaluations).
const cache = new Map();
const run = (o = {}) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, P.runWeekend(o)); return cache.get(k); };

// ------------------------------------------------------------------ config, switch, clock
test("pre-open config: every key labelled; switch default OFF; env switch yes/true/on/1 only", () => {
  for (const k of Object.keys(C.preOpen)) assert.ok(ENGINE3_V7_PROVENANCE[`preOpen.${k}`], `preOpen.${k} has a provenance label`);
  assert.equal(C.preOpen.enabled, false);
  assert.equal(C.preOpen.buildMinutesAfterHaltStart, 45);
  assert.equal(ENGINE3_V7_PROVENANCE["preOpen.buildMinutesAfterHaltStart"], "OWNER_LOCKED");
  assert.equal(engine3V7PreOpenBriefEnabled({}), false);
  for (const v of ["yes", "true", "ON", "1"]) assert.equal(engine3V7PreOpenBriefEnabled({ ENGINE3_V7_PREOPEN_BRIEF_ENABLED: v }), true, v);
  for (const v of ["no", "off", "0", "", "maybe"]) assert.equal(engine3V7PreOpenBriefEnabled({ ENGINE3_V7_PREOPEN_BRIEF_ENABLED: v }), false, v);
  assert.equal(preOpenEnabled({}), false);
  assert.equal(preOpenEnabled({ preOpenBriefEnabled: true }), true);
});

test("ES clock: halt 15:00 AZ (16:00 CT) in winter, 14:00 AZ in summer; Friday's halt runs to the Sunday 16:00 AZ reopen; build 15:45 AZ", () => {
  const fri = az(FRI, "15:00");
  assert.equal(lastHaltStartMs(az(SUN, "16:30")), fri);
  assert.equal(lastHaltStartMs(az("2026-12-07", "10:00")), fri, "Monday morning: still Friday's halt");
  assert.equal(lastHaltStartMs(az("2026-12-08", "10:00")), az("2026-12-07", "15:00"), "Tuesday: Monday's halt");
  assert.equal(lastHaltStartMs(az(FRI, "14:59")), az("2026-12-03", "15:00"));
  assert.equal(reopenAfterMs(fri), az(SUN, "16:00"));
  assert.equal(reopenAfterMs(az("2026-12-07", "15:00")), az("2026-12-07", "16:00"));
  assert.equal(inHalt(az(FRI, "15:00")), true); assert.equal(inHalt(az("2026-12-05", "12:00")), true); assert.equal(inHalt(az(SUN, "16:00")), false);
  assert.equal(inHalt(az(FRI, "14:59")), false);
  assert.equal(fri + C.preOpen.buildMinutesAfterHaltStart * M, az(FRI, "15:45"));
  // Summer (CDT): halt 16:00 CT = 14:00 AZ, reopen 15:00 AZ.
  assert.equal(lastHaltStartMs(az("2026-07-08", "10:00")), az("2026-07-07", "14:00"));
  assert.equal(reopenAfterMs(az("2026-07-07", "14:00")), az("2026-07-07", "15:00"));
});

// ------------------------------------------------------------------ the brief
test("brief: built at 15:45 AZ from v7's last pre-halt cycle (zone, midline owner, defended tests, last call, candles, Submicro card, sources)", () => {
  const { outs } = run({});
  const built = outs.find((o) => o.preOpenBrief?.reasonCodes?.includes("PRE_OPEN_BRIEF_BUILT_OK"));
  assert.equal(built.day, FRI); assert.equal(built.hhmm, "15:46", "first cycle at/after 15:45 AZ");
  const b = built.preOpenBrief;
  assert.equal(b.schema, "engine3V7.preOpenBrief.v1");
  assert.equal(b.status, "OK"); assert.equal(b.usable, true);
  assert.equal(b.haltStartAt, new Date(az(FRI, "15:00")).toISOString());
  assert.equal(b.asOf, new Date(az(FRI, "14:59") + 30000).toISOString(), "the last evaluation before the halt");
  assert.deepEqual([b.zone.low, b.zone.high, b.zone.midline, b.zone.zoneId, b.zone.bufferSide], [7268, 7308, 7288, "Z1", "ABOVE"]);
  const m = b.visitAtClose.midline;
  assert.equal(m.owner, "BUYERS"); assert.equal(m.bias, "BUYERS");
  assert.deepEqual(m.defended10m, { BUYERS: 4, SELLERS: 0 }, "the four held 10m midline tests 13:40-14:40");
  assert.equal(m.heldBreak.LONG.standing, true); assert.equal(m.heldBreak.SHORT.standing, false);
  assert.equal(b.visitAtClose.lastCall.direction, "LONG"); assert.equal(b.visitAtClose.lastCall.path, "C");
  assert.equal(b.visitAtClose.lastCall.heldCycles, 85);
  assert.equal(b.candles.closes10mVsMidline.above, C.preOpen.closes10mBars); assert.equal(b.candles.whoHeldTheClose, "BUYERS");
  assert.equal(b.candles.swing10m.low.price, 7287.5);
  assert.equal(b.engine22.read, true); assert.equal(b.engine22.wave, "C"); assert.equal(b.engine22.waveEnd.status, "CANDIDATE");
  assert.deepEqual([b.engine22.kill.price, b.engine22.kill.when], [P.KILL, "CLOSE_BELOW"]);
  assert.equal(b.engine22.expectedSide, "LONG");
  assert.equal(b.engine18.read, false, "Engine 18 not read = said so, never guessed");
  assert.ok(b.sources.zone && b.sources.engine22 && b.sources.engine22ReadAt);
  // Logged with the switch OFF too.
  assert.equal(b.enabled, false);
});

test("brief: Engine 18 votes and their time come from the feed v7 read at the close", () => {
  const feed = (now) => ({ engine18Feed: { asOfMs: now - 20000, zoneRead: null, negZones: [{ id: "NEG", lo: 7268, hi: 7308, mid: 7288, sizeClass: "BIG",
    edges: { mid: { vote: "DEFENDED", voteWarnings: [] }, high: { vote: "UNDEFENDED", voteWarnings: [] }, low: { vote: "DEFENDED", voteWarnings: [] } } }] } });
  const { outs } = P.runWeekend({ extra: feed, timesOpts: { sundayTo: "16:01" } });
  const b = outs.find((o) => o.preOpenBrief?.status === "OK").preOpenBrief;
  assert.equal(b.engine18.read, true); assert.equal(b.engine18.via, "ENGINE18_ZONE_CARD");
  assert.deepEqual(b.engine18.votes, { TOP: "UNDEFENDED", MIDLINE: "DEFENDED", BOTTOM: "DEFENDED" });
  assert.equal(b.engine18.asOf, new Date(az(FRI, "14:59") + 10000).toISOString());
  assert.equal(b.sources.engine18, b.engine18.asOf);
});

test("no lookahead: bars at or after the halt start never reach the brief; a card published after the halt is not in it", () => {
  const base = run({});
  // Fake bars printed 15:00-15:39 Friday (must be ignored): huge range, far below the zone.
  const junk = series(az(FRI, "15:00"), 7250, Array.from({ length: 40 }, (_, i) => ({ c: 7200 - i, w: 30 })));
  const withJunk = P.runWeekend({ extraBars: junk, timesOpts: { sundayTo: "16:01" } });
  const brief = (r) => r.outs.find((o) => o.preOpenBrief?.reasonCodes?.includes("PRE_OPEN_BRIEF_BUILT_OK")).preOpenBrief;
  const strip = ({ builtAt, ...x }) => x;
  assert.deepEqual(strip(brief(withJunk)), strip(brief(base)));
  const b = brief(base);
  assert.ok(Date.parse(b.candles.lastBarCloseAt) <= b.haltStartMs); assert.ok(Date.parse(b.asOf) <= b.haltStartMs);
  // Engine 22 publishes its card at 15:10 AZ (after the halt start): the brief keeps "not read".
  const late = P.runWeekend({ cardOpts: { publish: "2026-12-04T22:10:00Z" }, timesOpts: { sundayTo: "16:01" } });
  assert.equal(brief(late).engine22.read, false);
  assert.equal(brief(late).engine22.reasonIfNot, "SUBMICRO_CARD_FROM_THE_FUTURE");
});

// ------------------------------------------------------------------ the Dec 6 case
test("Dec 6 case, switch ON: the visit continues at the reopen and v7 has LONG (entry OK) on the first completed bars (16:02 AZ)", () => {
  const { outs } = run({ enabled: true });
  assert.equal(sun(outs, "16:00").direction, "WAIT"); assert.equal(sun(outs, "16:01").direction, "WAIT", "rule 3: the first completed bar");
  const o = sun(outs, "16:02");
  assert.equal(o.direction, "LONG"); assert.equal(o.entryOk, "yes"); assert.equal(o.grade, "A++");
  assert.equal(o.heldCycles, 86, "held cycles restart from the carried 85 (+ this bar)");
  assert.match(o.reason, /\[pre-open brief: LONG carried from the close\]/);
  assert.equal(o.preOpenBrief.carry.status, "CARRIED"); assert.equal(o.preOpenBrief.carry.liveEffect, true);
  assert.equal(o.preOpenBriefShadow, undefined, "no shadow record when ON");
  assert.ok(o.reasonCodes.includes("PRE_OPEN_CARRIED"));
  assert.equal(o.call.evidenceBarCloseAt, new Date(az(SUN, "16:02")).toISOString(), "the call is anchored on the re-check bar");
  assert.match(o.preOpenBrief.lookedAt, /^pre-open brief \(used\): .*buyers owned the midline .*Submicro at the close C DOWN developing, kill below 7278\.75 \(context only\); CARRIED LONG; Engine 22 now: kill below 7278\.75$/);
  assert.equal(o.preOpenBrief.carry.context.engine22Now.mode, "CURRENT_CARD");
  // The carried call then lives on the normal v7 rules (held cycles go on).
  assert.equal(sun(outs, "16:03").heldCycles, 87);
  assert.ok(outs.filter((x) => x.day === SUN && x.hhmm >= "16:02" && x.hhmm <= "16:15").every(isLong));
});

test("Dec 6 case, switch OFF: today's behaviour unchanged (fresh visit, LONG only at 16:06); the shadow says LONG would have been carried at 16:02", () => {
  const off = run({});
  const o = sun(off.outs, "16:02");
  assert.equal(o.direction, "NEUTRAL"); assert.match(o.reason, /fast impulse down into the zone is not a reason to call SHORT/);
  assert.equal(o.preOpenBriefShadow.schema, "engine3V7.preOpenBriefShadow");
  assert.equal(o.preOpenBriefShadow.status, "WOULD_CARRY"); assert.equal(o.preOpenBriefShadow.liveEffect, false);
  assert.deepEqual([o.preOpenBriefShadow.wouldBe.direction, o.preOpenBriefShadow.wouldBe.grade, o.preOpenBriefShadow.wouldBe.entryOk, o.preOpenBriefShadow.wouldBe.heldCycles], ["LONG", "A++", true, 86]);
  assert.match(o.preOpenBrief.lookedAt, /^pre-open brief \(shadow\): .*would carry LONG \(shadow\)/);
  const first = P.firstCall(P.onSunday(off.outs), "LONG");
  assert.equal(first.hhmm, "16:06", "without the brief the LONG comes 4 minutes later, 7 points higher");
  // Byte-for-byte: OFF decisions equal v7 with no pre-open state at all.
  const none = P.runWeekend({ stripPreOpen: true });
  assert.deepEqual(off.outs.map(decisionView), none.outs.map(decisionView));
});

test("Dec 6 case mirrored (sellers own the midline into the close): switch ON carries the SHORT at 16:02", () => {
  const { outs } = run({ enabled: true, mirror: true });
  const b = outs.find((o) => o.preOpenBrief?.status === "OK").preOpenBrief;
  assert.equal(b.visitAtClose.midline.owner, "SELLERS"); assert.equal(b.engine22.kill.when, "CLOSE_ABOVE");
  const o = sun(outs, "16:02");
  assert.equal(o.direction, "SHORT"); assert.equal(o.entryOk, "yes"); assert.equal(o.preOpenBrief.carry.status, "CARRIED");
  const off = run({ mirror: true });
  assert.equal(sun(off.outs, "16:02").direction, "NEUTRAL");
});

test("read order: the 'What Engine 3 looked at' list gets a pre-open brief line (used / shadow)", () => {
  const r5 = () => ({ r5Enabled: true });
  const on = P.runWeekend({ enabled: true, extra: r5, timesOpts: { sundayTo: "16:03" } });
  const lines = sun(on.outs, "16:02").context.lookedAt;
  assert.equal(lines.length, 6); assert.match(lines[5], /^6\. pre-open brief \(used\)/);
  // OFF (#647 rebased on #696): the live list is unchanged (five lines); the shadow line is on preOpenBrief.lookedAt.
  const off = P.runWeekend({ extra: r5, timesOpts: { sundayTo: "16:03" } });
  assert.equal(sun(off.outs, "16:02").context.lookedAt.length, 5);
  assert.match(sun(off.outs, "16:02").preOpenBrief.lookedAt, /^pre-open brief \(shadow\)/);
  // Friday (no brief for the day): unchanged five lines.
  assert.equal(at(off.outs, FRI, "14:00").context.lookedAt.length, 5);
});

// ------------------------------------------------------------------ the carry is dropped / not used
const sameDecisions = (a, b) => assert.deepEqual(P.onSunday(a.outs).map(decisionView), P.onSunday(b.outs).map(decisionView));

test("gap open outside zone + buffer: a fresh visit (today's behaviour) with the brief attached as context only", () => {
  const on = run({ enabled: true, shape: "gap" });
  const o = sun(on.outs, "16:02");
  assert.equal(o.preOpenBrief.carry.status, "FRESH_VISIT_GAP_OUTSIDE_ZONE_AND_BUFFER"); assert.equal(o.preOpenBrief.carry.contextOnly, true);
  assert.deepEqual(o.preOpenBrief.carry.context, { owner: "BUYERS", wave: "C DOWN developing", whoHeldTheClose: "BUYERS", lastCall: "LONG A" });
  sameDecisions(on, run({ shape: "gap" }));
});

test("a different zone at the reopen: fresh visit, brief as context only", () => {
  const other = { low: 7310, high: 7340 };
  const extra = (now) => (now >= az(SUN, "16:00") ? { engine26LocationCandidate: candidate(other, { zoneId: "Z2", entryZone: { zoneId: "Z2", ...other } }) } : {});
  const { outs } = P.runWeekend({ enabled: true, shape: "gap", extra, timesOpts: { sundayTo: "16:05" } });
  assert.equal(sun(outs, "16:02").preOpenBrief.carry.status, "FRESH_VISIT_DIFFERENT_ZONE");
});

test("kill level broken on the open (1m close below 7,278.75): the carry is dropped, ON = OFF", () => {
  const on = run({ enabled: true, shape: "kill" });
  const o = sun(on.outs, "16:02");
  assert.equal(o.preOpenBrief.carry.status, "CARRY_DROPPED"); assert.equal(o.preOpenBrief.carry.reasons[0], "KILL_LEVEL_BROKEN");
  assert.notEqual(o.direction, "LONG");
  sameDecisions(on, run({ shape: "kill" }));
});

test("kill level broken after the carry: the carried LONG ends on the next cycle (guard), never held through the kill", () => {
  const { outs } = run({ enabled: true, shape: "killAfter" });
  assert.equal(sun(outs, "16:02").direction, "LONG");
  assert.equal(sun(outs, "16:03").direction, "LONG", "the forming bar below the kill is not a completed close");
  const o = sun(outs, "16:04");
  assert.equal(o.direction, "NEUTRAL");
  assert.equal(o.preOpenBrief.carry.endedBy, "KILL_LEVEL_BROKEN_AFTER_CARRY");
  assert.ok(o.reasonCodes.includes("PRE_OPEN_KILL_LEVEL_BROKEN_AFTER_CARRY"));
  assert.match(o.reason, /\[pre-open brief: carried LONG ended: kill level broken after carry\]/);
  assert.notEqual(sun(outs, "16:05").direction, "LONG", "and it is not re-carried");
});

test("Engine 22 count cancelled at the reopen (current card INVALIDATED / recount): no kill from it, the carry runs on price rules only and says so", () => {
  const extra = (now) => (now >= az(SUN, "16:00") ? { engine22WaveStrategy: P.card({ cancelled: true }) } : {});
  const { outs } = P.runWeekend({ enabled: true, extra, timesOpts: { sundayTo: "16:04" } });
  const o = sun(outs, "16:02");
  assert.equal(o.preOpenBrief.carry.status, "CARRIED");
  const n = o.preOpenBrief.carry.context.engine22Now;
  assert.equal(n.mode, "PRICE_RULES_ONLY"); assert.equal(n.kill, null);
  assert.match(n.note, /^Engine 22 count cancelled before the reopen \(engine22 count invalid confirmed\): carry on price rules only$/);
  assert.equal(o.direction, "LONG"); assert.equal(o.entryOk, "yes");
  assert.match(o.reason, /\[pre-open brief: LONG carried from the close; Engine 22 count cancelled before the reopen .*carry on price rules only\]/);
  assert.match(o.preOpenBrief.lookedAt, /carry on price rules only$/);
  // Price rules still bite: the same cancelled card with the 'break' shape (held 10m break against) drops the carry.
  const br = P.runWeekend({ enabled: true, shape: "break", extra, timesOpts: { sundayFrom: "16:21", sundayTo: "16:22" } });
  assert.equal(sun(br.outs, "16:21").preOpenBrief.carry.status, "CARRY_DROPPED");
  // Card not read at all at the reopen (Engine 22 missing): price rules only, said so.
  const gone = (now) => (now >= az(SUN, "16:00") ? { engine22WaveStrategy: null } : {});
  const g = P.runWeekend({ enabled: true, extra: gone, timesOpts: { sundayTo: "16:03" } });
  const c = sun(g.outs, "16:02").preOpenBrief.carry;
  assert.equal(c.status, "CARRIED"); assert.equal(c.context.engine22Now.mode, "PRICE_RULES_ONLY");
  assert.match(c.context.engine22Now.note, /^Engine 22 card not read \(engine22 wave strategy not in process\)/);
});

// Zone Lab, real Fri Dec 4 -> Sun Dec 6 bars on #647 @9a8929ed (real-shaped, synthetic numbers): the brief saved Friday's W2
// card, kill = 10m close below 7,318, already broken Friday morning (expectation cancelled at the close). The old carry used
// that stale kill and dropped the carry at 16:02. The current card at the reopen (owner recount, kill 7,278.75) is valid.
test("Dec 4 -> 6 real-shaped failure: the brief's stale, already-broken kill (7,318, above price) is ignored; the current card's kill is used; carry passes", () => {
  const stale = { killPrice: 7318, publish: "2026-12-04T18:00:00Z" }; // Friday's W2 card: kill 7,318, broken by the 11:50+ closes
  const current = (now) => (now >= az(SUN, "16:00") ? { engine22WaveStrategy: P.card({ publish: "2026-12-06T22:19:00Z" }) } : {});
  const { outs } = P.runWeekend({ enabled: true, cardOpts: stale, extra: current, timesOpts: { sundayTo: "16:06" } });
  const b = outs.find((o) => o.preOpenBrief?.status === "OK").preOpenBrief;
  assert.equal(b.engine22.kill.price, 7318); assert.equal(b.engine22.expectation.state, "CANCELLED", "the brief's card was already cancelled at the close");
  assert.equal(b.engine22.cancelledAtClose, true); assert.equal(b.engine22.contextOnly, true);
  const o = sun(outs, "16:02");
  assert.equal(o.preOpenBrief.carry.status, "CARRIED", JSON.stringify(o.preOpenBrief.carry.reasons ?? []));
  assert.deepEqual(o.preOpenBrief.carry.context.engine22Now.kill, { price: P.KILL, when: "CLOSE_BELOW" });
  assert.deepEqual([o.direction, o.grade, o.entryOk], ["LONG", "A++", "yes"]);
  assert.match(o.preOpenBrief.lookedAt, /kill below 7318 \(cancelled at the close\) \(context only\); CARRIED LONG; Engine 22 now: kill below 7278\.75$/);
  // The guard after the carry reads the current card too: the stale 7,318 never ends the carried LONG.
  assert.ok(outs.filter((x) => x.day === SUN && x.hhmm >= "16:02" && x.hhmm <= "16:06").every(isLong));
  // Same weekend with a current card whose kill is broken after the reopen (killAfter shape): the carry ends (guard).
  const ka = P.runWeekend({ enabled: true, shape: "killAfter", cardOpts: stale, extra: current, timesOpts: { sundayTo: "16:05" } });
  assert.equal(sun(ka.outs, "16:04").preOpenBrief.carry.endedBy, "KILL_LEVEL_BROKEN_AFTER_CARRY");
});

test("held 10m break against the carried side (v7 first runs at 16:21): the carry is dropped, no LONG", () => {
  const on = P.runWeekend({ enabled: true, shape: "break", timesOpts: { sundayFrom: "16:21", sundayTo: "16:30" } });
  const o = sun(on.outs, "16:21");
  assert.equal(o.preOpenBrief.carry.status, "CARRY_DROPPED");
  assert.ok(o.preOpenBrief.carry.reasons.includes("HELD_10M_BREAK_AGAINST_CARRIED_SIDE"), o.preOpenBrief.carry.reasons.join());
  assert.ok(P.onSunday(on.outs).every((x) => x.direction !== "LONG"));
  sameDecisions(on, P.runWeekend({ shape: "break", timesOpts: { sundayFrom: "16:21", sundayTo: "16:30" } }));
});

test("entry checks re-run at the reopen (rule 17 room): blocked = the carry is dropped", () => {
  // The next owner zone 7,310-7,320 sits right above: room to its midline < 1.5R.
  const nearestAbove = { zoneId: "Z2", low: 7310, high: 7320 };
  const extra = (now) => {
    const b1 = [...P.friday(), ...P.sunday()];
    const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M)?.close ?? null;
    return now >= az(SUN, "16:00") ? { engine26LocationCandidate: { ...candidate(P.ZP), locationAlarm: alarmV2(P.ZP, price, null, null, nearestAbove) } } : {};
  };
  const { outs } = P.runWeekend({ enabled: true, extra, timesOpts: { sundayTo: "16:04" } });
  const c = sun(outs, "16:02").preOpenBrief.carry;
  assert.equal(c.status, "CARRY_DROPPED");
  assert.deepEqual(c.reasons.slice(0, 2), ["ENTRY_CHECKS_FAILED", "ROOM_TO_TARGET_BELOW_1_5R"]);
  assert.notEqual(sun(outs, "16:02").direction, "LONG");
});

test("price-feed guard: a feed mismatch defers the carry decision (never overridden)", () => {
  const extra = (now) => (now >= az(SUN, "16:02") && now < az(SUN, "16:03") ? { currentPrice: 7400 } : {});
  const { outs } = P.runWeekend({ enabled: true, extra, timesOpts: { sundayTo: "16:05" } });
  assert.equal(sun(outs, "16:02").preOpenBrief.carry.status, "WAITING_PRICE_FEED_GUARD");
  assert.notEqual(sun(outs, "16:02").direction, "LONG");
  assert.equal(sun(outs, "16:03").preOpenBrief.carry.status, "CARRIED", "decided on the next clean cycle");
});

test("stale brief (v7's last pre-halt cycle was 12:29, early close / data gap): built, logged, ignored", () => {
  const on = P.runWeekend({ enabled: true, timesOpts: { fridayTo: "12:29" } });
  const o = sun(on.outs, "16:02");
  assert.equal(o.preOpenBrief.status, "CAPTURE_STALE"); assert.equal(o.preOpenBrief.usable, false);
  assert.match(o.preOpenBrief.why, /151 min before it \(max 30\)/);
  assert.equal(o.preOpenBrief.carry.status, "BRIEF_NOT_USABLE");
  sameDecisions(on, P.runWeekend({ timesOpts: { fridayTo: "12:29" } }));
});

test("a brief from an older halt than the latest one is never used (holiday / missing data)", () => {
  const thuHalt = az("2026-12-03", "15:00");
  const prior = { schema: "engine3.v7.preOpen.v1", capture: null, carry: null,
    brief: { schema: "engine3V7.preOpenBrief.v1", status: "OK", usable: true, haltStartMs: thuHalt, haltStartAt: new Date(thuHalt).toISOString() } };
  const now = az(FRI, "15:20"); // Friday's halt, before Friday's brief is built
  const a = advance({ prior, now });
  assert.equal(a.brief, null); assert.equal(a.staleBrief.haltStartMs, thuHalt);
  assert.equal(decideCarry({ brief: a.brief, reopenMs: a.reopenMs, now: az(SUN, "16:05") }).status, "NO_BRIEF");
  // After 15:45 a new brief replaces it.
  const b = advance({ prior, now: az(FRI, "15:46") });
  assert.equal(b.brief.haltStartMs, az(FRI, "15:00"));
  assert.equal(b.brief.status, "NO_CAPTURE_BEFORE_HALT");
});

test("server down at the reopen: the brief is built from the stored capture on the first cycle (no cycle during the halt)", () => {
  const { outs } = P.runWeekend({ enabled: true, timesOpts: { haltCycles: [], sundayTo: "16:04" } });
  const first = sun(outs, "16:00");
  assert.ok(first.reasonCodes.includes("PRE_OPEN_BRIEF_BUILT_OK"));
  assert.equal(first.preOpenBrief.asOf, new Date(az(FRI, "14:59") + 30000).toISOString());
  assert.equal(sun(outs, "16:02").direction, "LONG");
});

// ------------------------------------------------------------------ persistence + safety
test("persistence: the brief lives in the v7 state file and survives a restart (and a state version change)", () => {
  const { state } = P.runWeekend({ timesOpts: { sundayFrom: "16:00", sundayTo: "15:59" } }); // stop after the halt cycles
  assert.equal(state.preOpen.brief.status, "OK");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e3pre-")), "s.json");
  assert.equal(saveEngine3V7State({ state, filePath: file }).saved, true);
  const back = loadEngine3V7State({ filePath: file });
  assert.equal(back.found, true); assert.deepEqual(back.state.preOpen, state.preOpen);
  fs.writeFileSync(file, JSON.stringify({ state: { ...state, version: "engine3.v7.shadow.OLD" } }));
  const vc = loadEngine3V7State({ filePath: file });
  assert.equal(vc.reasonCode, "STATE_VERSION_CHANGED"); assert.deepEqual(vc.carry.preOpen, state.preOpen);
});

test("runEngine3V7Cycle reads ENGINE3_V7_PREOPEN_BRIEF_ENABLED (default OFF) and a broken pre-open state never breaks the cycle", () => {
  resetEngine3V7LogLimiter();
  const { state } = P.runWeekend({ timesOpts: { sundayFrom: "16:00", sundayTo: "16:01" } });
  const b1 = [...P.friday(), ...P.sunday()];
  const now = az(SUN, "16:02") + 30000;
  const args = { engine26LocationCandidate: candidate(P.ZP), engine26ReactionHandoff: handoff(), bars1m: b1.filter((b) => b.time * 1000 < now),
    bars5m: [], evaluationTimeMs: now, engine22WaveStrategy: P.card() };
  const io = (st) => ({ load: () => ({ found: true, state: st, reasonCode: "STATE_LOADED" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: () => {}, nowMs: now });
  const prev = process.env.ENGINE3_V7_PREOPEN_BRIEF_ENABLED;
  try {
    delete process.env.ENGINE3_V7_PREOPEN_BRIEF_ENABLED;
    assert.equal(runEngine3V7Cycle({ args, ...io(state) }).output.preOpenBrief.enabled, false);
    process.env.ENGINE3_V7_PREOPEN_BRIEF_ENABLED = "yes";
    assert.equal(runEngine3V7Cycle({ args, ...io(state) }).output.preOpenBrief.enabled, true);
    // Garbage pre-open state: the cycle still runs (health ok), the brief is simply rebuilt / absent.
    const bad = { ...state, preOpen: { schema: "engine3.v7.preOpen.v1", capture: { atMs: "x", zone: 5 }, brief: { haltStartMs: "y" }, carry: 7 } };
    const r = runEngine3V7Cycle({ args, ...io(bad) });
    assert.equal(r.output.ok, true); assert.equal(r.health.ok, true);
  } finally {
    if (prev === undefined) delete process.env.ENGINE3_V7_PREOPEN_BRIEF_ENABLED; else process.env.ENGINE3_V7_PREOPEN_BRIEF_ENABLED = prev;
  }
  // A throwing Engine 22 object: v7 still answers.
  const r2 = buildEngine3V7({ ...args, priorState: state, preOpenBriefEnabled: true, engine22WaveStrategy: { get currentWavelength() { throw new Error("boom"); } } });
  assert.equal(r2.output.ok, true);
});

// ------------------------------------------------------------------ stable GO (P14, #696) x pre-open brief / wave-end state
const goOf = (o) => o.go ?? o.goShadow;
const goRun = (o) => P.runWeekend({ ...o, extra: (now) => ({ stableGoEnabled: true, ...(o.go ?? {}), ...(o.more ? o.more(now) : {}) }) });

test("stable GO x pre-open ON: a GO never crosses the halt (SESSION_HALT); the carried call starts a NEW GO at 16:02 only after its re-checks, with a fresh time limit", () => {
  const { outs } = goRun({ enabled: true, go: { goMaxMinutes: null } }); // no time limit: only the halt can end Friday's GO
  assert.equal(goOf(at(outs, FRI, "14:59")).active, true);
  const halt = at(outs, FRI, "15:05");
  assert.equal(goOf(halt).active, false); assert.equal(goOf(halt).endReason, "SESSION_HALT");
  assert.notEqual(halt.decidedBy, "Stable GO");
  for (const t of ["16:00", "16:01"]) assert.equal(goOf(sun(outs, t)).active, false, `${t}: no GO before the carry re-checks`);
  const o = sun(outs, "16:02");
  assert.equal(o.preOpenBrief.carry.status, "CARRIED");
  assert.equal(goOf(o).active, true); assert.equal(goOf(o).side, "LONG"); assert.equal(goOf(o).startedThisCycle, true);
  assert.equal(goOf(o).startedAtMs, az(SUN, "16:02") + 30000, "new GO start = the reopen cycle that passed the re-checks");
  // The 60-min limit (PRE_REGISTERED) runs from the new start.
  const t60 = goRun({ enabled: true, timesOpts: { sundayTo: "16:40" } });
  assert.equal(goOf(sun(t60.outs, "16:02")).maxMinutes, 60); assert.equal(goOf(sun(t60.outs, "16:40")).minutesActive, 38);
});

test("stable GO x pre-open ON: carry dropped (kill broken on the open) = no GO from the close; none starts inside the halt", () => {
  const { outs } = goRun({ enabled: true, shape: "kill", go: { goMaxMinutes: null } });
  assert.equal(sun(outs, "16:02").preOpenBrief.carry.status, "CARRY_DROPPED");
  const g = goOf(sun(outs, "16:02"));
  assert.ok(!g.active || g.startedAtMs >= az(SUN, "16:00"), "no GO survives from Friday");
  assert.ok(outs.filter((x) => x.day === FRI && x.hhmm >= "15:00").every((x) => !goOf(x).active), "no GO inside the halt");
});

test("stable GO x pre-open OFF: #696 unchanged (Friday GO ends on its 60-min limit inside the halt; LONG GO at 16:06 as today)", () => {
  const off = goRun({});
  const g = goOf(at(off.outs, FRI, "15:46"));
  assert.equal(g.active, false); assert.equal(g.endReason, "TIME_LIMIT_NO_FILL");
  assert.equal(goOf(sun(off.outs, "16:02")).active, false);
  const first = P.onSunday(off.outs).find((x) => goOf(x).active);
  assert.equal(first.hhmm, "16:06");
  // Pre-open OFF output = v7 with no pre-open state at all, GO fields included.
  const none = P.runWeekend({ stripPreOpen: true, extra: () => ({ stableGoEnabled: true }) });
  const strip = (o) => { const { preOpenBrief, preOpenBriefShadow, ...r } = o; return r; };
  assert.deepEqual(off.outs.map(strip), none.outs.map(strip));
});

// Engine 22 marks the wave end KILLED at 14:00 AZ Friday (kill 7,278.75, CLOSE_BELOW = against a LONG).
const killedCard = () => { const c = P.card(); c.currentWavelength.ownerNov29LowerDegree.submicro.waveEnd = { status: "KILLED", price: 7278.75, kill: { price: 7278.75 },
  publishedAtUtc: "2026-12-04T20:20:00Z", statusChangedAtUtc: "2026-12-04T21:00:00Z" }; return c; };
const killedFrom1400 = (now) => (now >= az(FRI, "14:00") ? { engine22WaveStrategy: killedCard() } : {});

test("stable GO x wave-end state ON: Engine 22 wave end KILLED ends the GO as P14 (b) (same read as P7); OFF = #696 unchanged", () => {
  const on = goRun({ go: { goMaxMinutes: null, waveEndStateEnabled: true }, more: killedFrom1400, timesOpts: { sundayTo: "16:00" } });
  assert.equal(goOf(at(on.outs, FRI, "13:59")).active, true);
  const k = goOf(at(on.outs, FRI, "14:00"));
  assert.equal(k.active, false); assert.equal(k.endReason, "ENGINE22_COUNT_INVALIDATED"); assert.match(k.endDetail, /wave end killed/);
  assert.equal(at(on.outs, FRI, "14:00").waveEndState.support.reason, "WAVE_END_KILLED");
  const off = goRun({ go: { goMaxMinutes: null, waveEndStateEnabled: false }, more: killedFrom1400, timesOpts: { sundayTo: "16:00" } });
  assert.equal(goOf(at(off.outs, FRI, "14:00")).active, true, "switch OFF: the KILLED state is shadow only");
  assert.equal(at(off.outs, FRI, "14:00").waveEndStateShadow.support.reason, "WAVE_END_KILLED");
});
