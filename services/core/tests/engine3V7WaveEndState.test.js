// Engine 3 v7: Engine 22 wave-end STATE (owner "go" Dec 7 2026 14:30 AZ; switch ENGINE3_V7_WAVE_END_STATE_ENABLED, default
// OFF). Engine 22 publishes waveEnd.status CANDIDATE | DEVELOPING | CONFIRMED | KILLED on the Submicro card (#642, #662).
// SYNTHETIC fixtures only: the sanitized Dec 2 day shape (R2 / R3 fixtures) with a Submicro card in place of the normalized
// feed, and a card shaped like the Dec 7 Minute (ii) C card (level prices only, no bars).
import test from "node:test";
import assert from "node:assert/strict";

import * as F from "./engine3V7.fixtures.js";
import * as X from "./engine3V7R2.fixtures.js";
import { ENGINE3_V7_CONFIG as C, ENGINE3_V7_PROVENANCE } from "../logic/engine3/v7/engine3V7Config.js";
import { readSubmicroCard, readEngine22SubmicroCard } from "../logic/engine3/v7/sourceEngine22.js";
import { waveEndSupport, applyToEngine22, applyToCard, engine3V7WaveEndStateEnabled, waveEndStateEnabled, waveEndText } from "../logic/engine3/v7/waveEndState.js";
import { runEngine3V7Cycle, resetEngine3V7LogLimiter, r6GradeAdjust } from "../logic/engine3/v7/runEngine3V7.js";

const { az, M } = F;
const D2 = "2026-12-02";
const iso = (hhmm) => new Date(az(D2, hhmm)).toISOString();
const isCall = (o) => o.direction === "LONG" || o.direction === "SHORT";

// Submicro card (shape of currentWavelength.ownerNov29LowerDegree.submicro): wave B UP (corrective) ending at 7,438, the
// turn expected next = DOWN (SHORT). Wave end at "B 1.0" 7,437.50, published at the 06:30 bar close (06:40 AZ).
function card({ status = "CANDIDATE", publish = "06:40", levelStatus = "TOUCHED", levelTouch = "06:40", weOff = false, changed = null, price = 7438, kill = 7452 } = {}) {
  const m = {
    degree: "submicro", activeWave: "B", direction: "UP", stage: "B_UP_DEVELOPING", completionConfirmed: false,
    publishedAtUtc: iso("03:00"), publishFromUtc: iso("03:00"),
    levels: [{ key: "b1000", ratio: 1, price: 7437.5, status: levelStatus, touchedAtUtc: levelStatus === "TOUCHED" ? iso(levelTouch) : null },
      { key: "b1272", ratio: 1.272, price: 7446, status: "WATCH", touchedAtUtc: null }],
    killRule: { price: kill, type: "CLOSE_ABOVE" },
    ...(weOff ? {} : { waveEnd: { status, price: status === "DEVELOPING" ? null : price, level: "B 1.0", levelDetail: { list: "C_LADDER", key: "b1000", ratio: 1, price: 7437.5, distance: 0.5 },
      wave: "B", scope: "TEST_B", kill, confirm: 7400, touchedAt: iso("06:40"), observedAtUtc: iso("06:40"),
      statusChangedAtUtc: iso(changed ?? publish), publishFromUtc: iso(publish), publishedAtUtc: iso(publish), label: `B end ${status}` } }),
    noExecution: true,
  };
  return { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: m } } };
}

function day({ on = false, cardOpts = {}, extraArgs = {}, mirrorless = true, config, cardAt = null } = {}) {
  const { t0, b1 } = X.dec2Day();
  const i = (hh) => Math.round((az(D2, hh) - t0) / M);
  const extra = (k, now) => ({ engine22WaveStrategy: cardAt ? cardAt(now) : card(cardOpts), waveEndStateEnabled: on, ...extraArgs });
  return F.walk({ b1, t0, from: i("05:00"), to: i("08:20"), zone: X.DEC2, v2: { nearestBelow: X.DEC2_NEXT_BELOW }, extra, config }).outs;
}
const cache = new Map();
const run = (o = {}) => { const k = JSON.stringify(o, (_, v) => (typeof v === "function" ? String(v) : v)); if (!cache.has(k)) cache.set(k, day(o)); return cache.get(k); };
const live = (o) => { const { waveEndStateShadow, k, now, hhmm, ...rest } = o; return rest; };
const NO_SHADOW = { ...C, waveEndState: { ...C.waveEndState, shadow: false } };

// ------------------------------------------------------------------ switch, config
test("wave-end state: switch default OFF, env yes/true/on/1 only; config keys labelled", () => {
  assert.equal(C.waveEndState.enabled, false);
  for (const k of Object.keys(C.waveEndState)) assert.ok(ENGINE3_V7_PROVENANCE[`waveEndState.${k}`], k);
  assert.equal(engine3V7WaveEndStateEnabled({}), false);
  for (const v of ["yes", "true", "ON", "1"]) assert.equal(engine3V7WaveEndStateEnabled({ ENGINE3_V7_WAVE_END_STATE_ENABLED: v }), true, v);
  for (const v of ["no", "0", "", "maybe"]) assert.equal(engine3V7WaveEndStateEnabled({ ENGINE3_V7_WAVE_END_STATE_ENABLED: v }), false, v);
  assert.equal(waveEndStateEnabled({}), false); assert.equal(waveEndStateEnabled({ waveEndStateEnabled: true }), true);
});

// ------------------------------------------------------------------ the shared reader
test("shared reader: waveEndState only when asked; every existing field (and Engine 4's call) unchanged", () => {
  const now = az(D2, "07:00");
  const ews = card();
  for (const r6 of [false, true]) {
    const plain = readEngine22SubmicroCard({ engine22WaveStrategy: ews, now, bars10m: [], r6 });
    assert.equal("waveEndState" in plain, false, `r6=${r6}: not added unless asked`);
    const withWe = readEngine22SubmicroCard({ engine22WaveStrategy: ews, now, bars10m: [], r6, waveEndState: true });
    const { waveEndState, ...rest } = withWe;
    assert.deepEqual(rest, plain, `r6=${r6}: the existing output is identical`);
  }
  // Engine 4 v8 calls readSubmicroCard({ engine22WaveStrategy, now, bars10m }) (no r6, no waveEndState): no waveEnd fields at all.
  const e4 = readSubmicroCard({ engine22WaveStrategy: ews, now, bars10m: [] });
  assert.equal(e4.waveEnd, undefined); assert.equal(e4.waveEndState, undefined);
  // Existing R6 waveEnd.status keeps its old reading (CANDIDATE / CONFIRMED / UNKNOWN), DEVELOPING / KILLED only in waveEndState.
  const dev = readSubmicroCard({ engine22WaveStrategy: card({ status: "DEVELOPING" }), now, r6: true, waveEndState: true });
  assert.equal(dev.waveEnd.status, "UNKNOWN"); assert.equal(dev.waveEndState.status, "DEVELOPING");
});

test("shared reader: wave-end fields (status, price, wave, level, kill, confirm, statusChangedAt, known-at); no lookahead", () => {
  const ws = readSubmicroCard({ engine22WaveStrategy: card(), now: az(D2, "06:41"), r6: true, waveEndState: true }).waveEndState;
  assert.deepEqual([ws.status, ws.visible, ws.price, ws.wave, ws.level, ws.levelPrice, ws.levelList, ws.levelTouched, ws.levelTouchedBy],
    ["CANDIDATE", true, 7438, "B", "B 1.0", 7437.5, "C_LADDER", true, "CARD_TOUCH"]);
  assert.deepEqual(ws.kill, { price: 7452, when: "CLOSE_ABOVE", timeframe: "10m" }); assert.deepEqual(ws.confirm, { price: 7400 });
  assert.equal(ws.publishedAt, iso("06:40")); assert.equal(ws.statusChangedAt, iso("06:40")); assert.equal(ws.knownAt, iso("06:40"));
  // Published after now: not seen.
  const early = readSubmicroCard({ engine22WaveStrategy: card(), now: az(D2, "06:39"), r6: true, waveEndState: true }).waveEndState;
  assert.deepEqual([early.status, early.visible], ["NOT_YET_PUBLISHED", false]); assert.equal(early.price, undefined);
  // No publish time: never used.
  const ews = card(); delete ews.currentWavelength.ownerNov29LowerDegree.submicro.waveEnd.publishedAtUtc; delete ews.currentWavelength.ownerNov29LowerDegree.submicro.waveEnd.publishFromUtc;
  assert.equal(readSubmicroCard({ engine22WaveStrategy: ews, now: az(D2, "07:00"), r6: true, waveEndState: true }).waveEndState.status, "NO_PUBLISH_TIME");
  // A level touch published after now does not count (falls back to the price rule: 7,438 >= 7,437.50 for an UP wave).
  const lt = readSubmicroCard({ engine22WaveStrategy: card({ levelTouch: "06:50" }), now: az(D2, "06:45"), r6: true, waveEndState: true }).waveEndState;
  assert.deepEqual([lt.levelTouched, lt.levelTouchedBy], [true, "WAVE_END_PRICE"]);
});

test("Dec 7-shaped card (Minute (ii) C DOWN, wave end CANDIDATE 7,209.50 at (ii) 0.5 on the Minute retrace list): LONG siren, Submicro words", () => {
  const pub = "2026-12-07T20:03:00Z";
  const sub = { degree: "submicro", activeWave: "C", direction: "DOWN", stage: "PARENT_W2_C_TARGETS", completionConfirmed: false, publishedAtUtc: "2026-12-07T15:32:00Z",
    levels: [{ key: "c1618", ratio: 1.618, price: 7235, status: "TOUCHED", touchedAtUtc: "2026-12-07T16:00:00Z" }, { key: "c2000", ratio: 2, price: 7188, status: "WATCH" }],
    hardLimit: { price: 6982.5 }, killRule: { price: 6982.5, type: "CLOSE_BELOW" },
    waveEnd: { status: "CANDIDATE", price: 7209.5, level: "(ii) 0.5", levelDetail: { list: "MINUTE_W2_RETRACE", key: "r500", ratio: 0.5, price: 7210.5, distance: 1 },
      wave: "C", scope: "MINUTE_W2_C", kill: 6982.5, confirm: 7319.75, touchedAt: "2026-12-07T20:00:00Z", observedAtUtc: "2026-12-07T20:00:00Z",
      statusChangedAtUtc: pub, publishFromUtc: pub, publishedAtUtc: pub } };
  const minute = { levels: [{ key: "r500", ratio: 0.5, price: 7210.5, status: "TOUCHED", touchedAtUtc: "2026-12-07T18:00:00Z" }] };
  const ews = { currentWavelength: { ownerNov29LowerDegree: { schema: "engine22.ownerNov29LowerDegreeResearch.v1", submicro: sub, minute } } };
  const now = Date.parse("2026-12-07T20:05:00Z");
  const c = readSubmicroCard({ engine22WaveStrategy: ews, now, r6: true, waveEndState: true });
  assert.equal(c.waveEndState.levelList, "MINUTE_W2_RETRACE"); assert.equal(c.waveEndState.levelTouchedBy, "CARD_TOUCH");
  const s = waveEndSupport({ card: c, bars10m: [], now });
  assert.deepEqual([s.usable, s.side, s.status, s.reason], [true, "LONG", "CANDIDATE", "WAVE_END_CANDIDATE_LEVEL_TOUCHED"]);
  assert.equal(waveEndText(c, s), "wave end CANDIDATE at 7,209.50 ((ii) 0.5): LONG siren (price must still confirm)");
  // Before 20:03Z (Engine 22 published the candidate at 13:03 AZ): nothing.
  assert.equal(waveEndSupport({ card: readSubmicroCard({ engine22WaveStrategy: ews, now: Date.parse("2026-12-07T20:02:00Z"), r6: true, waveEndState: true }), now: Date.parse("2026-12-07T20:02:00Z") }).usable, false);
  // A 10m close below the kill (before Engine 22 re-publishes KILLED) drops it.
  const b = [{ startMs: now - 10 * M, closeTimeMs: now, close: 6980 }];
  const k = waveEndSupport({ card: readSubmicroCard({ engine22WaveStrategy: ews, now, r6: true, waveEndState: true, bars10m: [] }), bars10m: b, now });
  assert.deepEqual([k.usable, k.reason, k.dropAll], [false, "WAVE_END_KILL_BROKEN_10M_CLOSE", true]);
});

test("support rules: CANDIDATE needs its level touched; CONFIRMED does not (more confidence); DEVELOPING / KILLED give none; KILLED drops any wave end", () => {
  const now = az(D2, "07:00");
  const sup = (o) => waveEndSupport({ card: readSubmicroCard({ engine22WaveStrategy: card(o), now, r6: true, waveEndState: true }), bars10m: [], now });
  assert.deepEqual([sup({}).usable, sup({}).side, sup({}).confidence], [true, "SHORT", "NORMAL"]);
  const nt = sup({ levelStatus: "WATCH", price: 7436 });
  assert.deepEqual([nt.usable, nt.reason], [false, "WAVE_END_LEVEL_NOT_TOUCHED"]);
  const cf = sup({ status: "CONFIRMED", levelStatus: "WATCH", price: 7436 });
  assert.deepEqual([cf.usable, cf.confidence], [true, "HIGH"]);
  assert.deepEqual([sup({ status: "DEVELOPING" }).usable, sup({ status: "DEVELOPING" }).reason], [false, "WAVE_END_DEVELOPING"]);
  const kd = sup({ status: "KILLED" });
  assert.deepEqual([kd.usable, kd.dropAll], [false, true]);
  // KILLED drops an older wave end already in the normalized Engine 22 context (no A++ / raise from it).
  const e22 = { available: true, phase: "CORRECTION", waveEnd: { price: 7438, wave: "B", atMs: now - 60000, publishTimeKnown: true }, expectedNextDirection: "DOWN", flags: [] };
  const after = applyToEngine22(e22, kd);
  assert.equal(after.waveEnd, null); assert.equal(after.expectedNextDirection, null);
  assert.equal(applyToEngine22(e22, sup({ status: "DEVELOPING" })), e22, "DEVELOPING changes nothing");
});

// ------------------------------------------------------------------ whole v7 on the Dec 2 shape
test("ON, CANDIDATE (level touched, published 06:40): the R3 A++ path is available and price confirms it: SHORT A++ GO 06:41-06:59, never before 06:40", () => {
  const outs = run({ on: true });
  const go = outs.find((o) => o.direction === "SHORT");
  assert.ok(go && go.hhmm >= "06:41" && go.hhmm <= "06:59", F.brief(go ?? {}));
  assert.deepEqual([go.grade, go.subtype, go.entryOk], ["A++", "WAVE_END_REJECTION", "yes"], go.reason);
  assert.ok(outs.filter((o) => o.hhmm < "06:40").every((o) => o.direction !== "SHORT"), "no lookahead");
  assert.equal(go.waveEndState.support.usable, true); assert.equal(go.waveEndState.support.side, "SHORT");
  assert.equal(go.waveEndStateShadow, undefined, "no shadow when ON");
  // OFF: the R3 A path (repeated defense, grade A at 07:00-07:10), as before.
  const off = run({});
  const s = off.find((o) => o.direction === "SHORT");
  assert.ok(s.hhmm >= "07:00" && s.hhmm <= "07:10"); assert.equal(s.grade, "A"); assert.notEqual(s.subtype, "WAVE_END_REJECTION");
});

test("ON, CONFIRMED: the same A++ path (no level check needed)", () => {
  const go = run({ on: true, cardOpts: { status: "CONFIRMED", levelStatus: "WATCH", price: 7438 } }).find((o) => o.direction === "SHORT");
  assert.deepEqual([go.grade, go.subtype, go.entryOk], ["A++", "WAVE_END_REJECTION", "yes"]);
  assert.equal(go.waveEndState.support.confidence, "HIGH");
});

test("ON, no price proof (price never rejects at the midline): the wave end alone never calls", () => {
  const { t0 } = X.dec2Day();
  const s = [...F.quiet(7398, 200, 0.5), ...F.ramp(7400, 7424, 30).map((c) => ({ c, w: 0.3 })), ...F.quiet(7424, 40, 0.3)];
  const outs = F.walk({ b1: F.series(t0, 7398, s), t0, from: 190, to: s.length - 1, zone: X.DEC2, v2: { nearestBelow: X.DEC2_NEXT_BELOW },
    extra: (k, now) => ({ engine22WaveStrategy: card({ publish: "03:10", levelTouch: "03:10" }), waveEndStateEnabled: true }) }).outs;
  assert.ok(outs.some((o) => o.waveEndState?.support?.usable), "the support was there");
  assert.ok(outs.every((o) => !(isCall(o) && o.subtype === "WAVE_END_REJECTION")), "no price rejection = no GO");
});

test("ON, KILLED / DEVELOPING / published in the future / level not touched: no wave-end support, decisions = OFF", () => {
  const offDecisions = run({}).map((o) => [o.hhmm, o.direction, o.grade, o.entryOk, o.subtype]);
  for (const [label, cardOpts] of [["KILLED", { status: "KILLED" }], ["DEVELOPING", { status: "DEVELOPING" }], ["future publish", { publish: "09:00", changed: "09:00", levelTouch: "09:00" }],
    ["level not touched", { levelStatus: "WATCH", price: 7436 }]]) {
    const outs = run({ on: true, cardOpts });
    assert.ok(outs.every((o) => !o.waveEndState?.support?.usable), label);
    assert.deepEqual(outs.map((o) => [o.hhmm, o.direction, o.grade, o.entryOk, o.subtype]), offDecisions, label);
  }
  // CANDIDATE at 06:40, then Engine 22 publishes KILLED at 06:42 (kill line broken): the support goes at once.
  const cardAt = (now) => (now < az(D2, "06:42") ? card() : card({ status: "KILLED", publish: "06:42", changed: "06:42" }));
  const outs = day({ on: true, cardAt });
  const after = outs.filter((o) => o.hhmm >= "06:42");
  assert.ok(after.every((o) => o.waveEndState.support.usable === false && o.waveEndState.support.dropAll === true));
  assert.ok(after.every((o) => !o.evidence.candidates.SHORT.some((c) => c.subtype === "WAVE_END_REJECTION")), "no new A++ GO candidate after KILLED");
});

test("OFF: live output byte-identical (vs the same card with no wave end, and vs no shadow); the shadow logs what would change", () => {
  const off = run({});
  const noWe = run({ cardOpts: { weOff: true } });
  assert.deepEqual(off.map(live), noWe.map(live), "OFF = as if Engine 22 published no wave end");
  const noShadow = day({ config: NO_SHADOW });
  assert.deepEqual(off.map(live), noShadow.map(live), "the shadow never leaks into the live record");
  // The shadow: what v7 would have said with the switch ON (own state chain).
  const on = run({ on: true });
  const goOn = on.find((o) => o.direction === "SHORT");
  const sh = off.find((o) => o.hhmm === goOn.hhmm).waveEndStateShadow;
  assert.equal(sh.schema, "engine3V7.waveEndStateShadow"); assert.equal(sh.liveEffect, false); assert.equal(sh.enabled, false);
  assert.deepEqual([sh.wouldBe.direction, sh.wouldBe.grade, sh.wouldBe.entryOk, sh.wouldBe.subtype], ["SHORT", "A++", "yes", "WAVE_END_REJECTION"]);
  assert.equal(sh.differs, true); assert.notEqual(sh.live.direction, "SHORT");
  // The shadow chain matches the ON run cycle by cycle.
  assert.deepEqual(off.filter((o) => o.waveEndStateShadow).map((o) => [o.hhmm, o.waveEndStateShadow.wouldBe.direction, o.waveEndStateShadow.wouldBe.grade]),
    on.filter((o) => off.find((x) => x.hhmm === o.hhmm)?.waveEndStateShadow).map((o) => [o.hhmm, o.direction, o.grade]));
  // Before 06:40 (wave end not yet published): no shadow at all.
  assert.ok(off.filter((o) => o.hhmm < "06:40").every((o) => o.waveEndStateShadow === undefined));
});

test("read order: the Submicro line of 'What Engine 3 looked at' names the wave end (ON only)", () => {
  const on = run({ on: true, extraArgs: { r5Enabled: true } });
  const o = on.find((x) => x.hhmm === "06:45");
  assert.match(o.context.lookedAt[0], /^1\. Submicro B UP developing.*; wave end CANDIDATE at 7,438 \(B 1\.0\): SHORT siren \(price must still confirm\)$/);
  assert.match(o.reason, /\[Submicro B UP developing, wave end CANDIDATE at 7,438 \(B 1\.0\)/);
  const off = run({ extraArgs: { r5Enabled: true } }).find((x) => x.hhmm === "06:45");
  assert.doesNotMatch(off.context.lookedAt[0], /wave end/); assert.doesNotMatch(off.reason, /wave end/);
});

test("R5 + R6: a usable CANDIDATE counts like a CONFIRMED wave end for the confluence raise (internal card view); the published card record is unchanged", () => {
  const now = az(D2, "06:45");
  const c = readSubmicroCard({ engine22WaveStrategy: card(), now, r6: true, waveEndState: true });
  assert.equal(c.waveEnd.aPlusPlusEligible, false, "R6 reader: CANDIDATE = siren only");
  const s = waveEndSupport({ card: c, now });
  const v = applyToCard(c, s);
  assert.deepEqual([v.waveEnd.aPlusPlusEligible, v.waveEnd.eligibleBy, v.waveEnd.publishedAt], [true, "WAVE_END_STATE_CANDIDATE", iso("06:40")]);
  // Still lowered by r6GradeAdjust when published after the call's confirming bar (no lookahead vs the evidence bar).
  assert.equal(r6GradeAdjust({ grade: "A++", fibTurn: true, waveEnd: v.waveEnd, callEvidenceCloseMs: az(D2, "06:30") }).grade, "A");
  assert.equal(r6GradeAdjust({ grade: "A++", fibTurn: true, waveEnd: v.waveEnd, callEvidenceCloseMs: az(D2, "06:50") }).grade, "A++");
  const k = applyToCard(c, waveEndSupport({ card: readSubmicroCard({ engine22WaveStrategy: card({ status: "KILLED" }), now, r6: true, waveEndState: true }), now }));
  assert.equal(k.waveEnd.aPlusPlusEligible, false);
  const on = run({ on: true, extraArgs: { r5Enabled: true, r6Enabled: true } }).find((o) => o.hhmm === "06:45");
  assert.equal(on.engine22.submicroCard.waveEnd.aPlusPlusEligible, false, "the published card itself is unchanged");
  assert.equal(on.waveEndState.support.usable, true);
});

test("runEngine3V7Cycle reads ENGINE3_V7_WAVE_END_STATE_ENABLED (default OFF); a throwing card never breaks the cycle", () => {
  resetEngine3V7LogLimiter();
  const { t0, b1 } = X.dec2Day();
  const now = az(D2, "06:45") + 30000;
  const args = { engine26LocationCandidate: F.candidate(X.DEC2), engine26ReactionHandoff: F.handoff(), bars1m: b1.filter((b) => b.time * 1000 < now), bars5m: [], evaluationTimeMs: now,
    engine22WaveStrategy: card() };
  const io = { load: () => ({ found: false, state: null, reasonCode: "NO_STATE" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: () => {}, nowMs: now };
  const prev = process.env.ENGINE3_V7_WAVE_END_STATE_ENABLED;
  try {
    delete process.env.ENGINE3_V7_WAVE_END_STATE_ENABLED;
    const a = runEngine3V7Cycle({ args, ...io }).output;
    assert.equal(a.waveEndState, undefined); assert.equal(a.waveEndStateShadow.enabled, false);
    process.env.ENGINE3_V7_WAVE_END_STATE_ENABLED = "yes";
    const b = runEngine3V7Cycle({ args, ...io }).output;
    assert.equal(b.waveEndState.enabled, true); assert.equal(b.waveEndStateShadow, undefined);
    const bad = runEngine3V7Cycle({ args: { ...args, engine22WaveStrategy: { get currentWavelength() { throw new Error("boom"); } } }, ...io });
    assert.equal(bad.output.ok, true); assert.equal(bad.health.ok, true);
  } finally {
    if (prev === undefined) delete process.env.ENGINE3_V7_WAVE_END_STATE_ENABLED; else process.env.ENGINE3_V7_WAVE_END_STATE_ENABLED = prev;
  }
});
