// Engine 3 v7 LIVE switch (ENGINE3_V7_LIVE_ENABLED, default OFF) for Strategy 1 PAPER.
// SYNTHETIC fixtures only (tests/engine3V7.fixtures.js) in the real snapshot shape
// (strategies["intraday_scalp@10m"].confluence.context.reaction.engine3V7,
//  .confluence.context.volume.engine4V2Shadow, .permission.paper). No Replay data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import * as F from "./engine3V7.fixtures.js";
import { runEngine3V7Cycle, resetEngine3V7LogLimiter } from "../logic/engine3/v7/runEngine3V7.js";
import { buildEngine4V2Shadow } from "../logic/engine4/v2/buildEngine4V2Shadow.js";
import {
  ENGINE3_V7_LIVE_CONFIG as LIVE_CONFIG_DEFAULT, ENGINE3_V7_LIVE_FLAG, engine3V7LiveEnabled, evaluateEngine4V7LiveConfirm, evaluateEngine3V7LiveGate,
  applyEngine3V7LivePermission, buildEngine3V7LiveGateForCycle, selectEngine6PaperPermission,
  ENGINE3_V7_LIVE_PROVENANCE, ENGINE4_MODES, logEngine3V7LiveWarnings, resetEngine3V7LiveLogLimiter, ENGINE3_V7_LIVE_LOG_PREFIX,
} from "../logic/engine6/engine3V7LiveGate.js";
import { buildTraderView } from "../logic/traderView/buildTraderView.js";

// These tests cover the legacy v2 stand-in Engine 4 check (still selectable with
// engine4Source: "v2_stand_in"). The live default is now Engine 4 v8: tests/engine4V8.test.js.
const ENGINE3_V7_LIVE_CONFIG = Object.freeze({ ...LIVE_CONFIG_DEFAULT, engine4Source: "v2_stand_in" });
const { az, M } = F;
const SID = "intraday_scalp@10m";
const ON = { [ENGINE3_V7_LIVE_FLAG]: "yes" };
const OFF = {};
const CAND = { candidateId: "C1", zoneId: "Z1", laneId: "minute", strategyId: SID, symbol: "ES",
  setupClass: "NEGOTIATED_ZONE_ROTATION", identitySetupKey: "NEGOTIATED_ZONE_ROTATION", candidateIdentityVersion: "engine26.strategy1.v2" };

// v7 run over a fixture (1m cadence, whole-day bars), health attached as runEngine3V7Cycle does.
function v7Run(fixture, zone, from, to, opts = {}) {
  const { t0, b1 } = fixture();
  const day = new Date(t0 - 7 * 3600000).toISOString().slice(0, 10);
  const i = (hh) => { let ms = az(day, hh); if (ms < t0) ms += 86400000; return Math.round((ms - t0) / M); };
  const r = F.walk({ b1, t0, from: i(from), to: i(to), zone, ...opts });
  return { t0, b1, outs: r.outs.map((o) => ({ ...o, health: { ok: true, warnings: o.warnings ?? [] } })) };
}
const case001 = () => v7Run(F.case001, F.DEC2, "05:50", "08:20",
  { v2: { nearestBelow: F.DEC2_NEXT_BELOW }, extra: (k, now) => ({ engine22Submicro: F.case001Engine22NoBHigh(now) /* R3: as live on Dec 2 (B not known), keeps the 07:01 gate timing */ }) });

// Real snapshot shape for one cycle: v7 record + in-process Engine 4 v2 read.
function confluenceAt(rec, b5) {
  const { k, hhmm, now, ...v7 } = rec;
  return {
    context: {
      reaction: { engine3V7: v7, paperScalpReaction: { direction: "NEUTRAL", candidateId: "C1", zoneId: "Z1" } },
      volume: { engine4V2Shadow: buildEngine4V2Shadow({ bars5m: b5, evaluationTimeMs: now, direction: "NEUTRAL", candidateId: "C1", zoneId: "Z1" }) },
    },
  };
}
const gateAt = (rec, b5, config = ENGINE3_V7_LIVE_CONFIG, cand = CAND) => buildEngine3V7LiveGateForCycle({ confluence: confluenceAt(rec, b5), bars5m: b5, evaluationTimeMs: rec.now, engine26LocationCandidate: cand, config });
const SPEC = { ...ENGINE3_V7_LIVE_CONFIG, engine4Mode: "REACTION_BAR_PLUS_NEXT_5M" };
const approvedTimes = (outs, b5, config) => outs.filter((o) => gateAt(o, b5, config).approved).map((o) => o.hhmm);

// A v5-path Engine 6 paper permission in the shape buildEngine6PaperPermission returns.
function v5Paper(over = {}) {
  return {
    active: true, mode: "PAPER_ONLY", laneId: "minute", decision: "PAPER_STAND_DOWN", allowed: false, permissionState: "PHASE4_STAND_DOWN",
    paperAllowed: false, planningAllowed: false, ticketAllowed: false,
    strategy1Phase4Contract: { applies: true, allowed: false, invalidation: { candidateInvalidated: false, locationInvalidated: false } },
    intradayPaperLane: false, engine15Bypassed: true, engine15FastLaneExcluded: true, authority: "Engine 6 Fast Lane",
    standardPaperAllow: false, fastIntradayPaperAllow: false,
    realExecutionAllowed: false, executable: false, brokerExecutionAllowed: false, schwabExecutionAllowed: false,
    paperOnlySafety: { active: true, planningOnly: true, realExecutionAllowed: false, executable: false, engine8ExecutionAuthorityRequired: true },
    requiresEngine8Paper: true, requiresEngine10Journal: true, symbol: "ES", strategyId: SID, setupFamily: "IMBALANCE_TO_IMBALANCE_SCALP",
    direction: "NONE", targetPoints: 10, exitModel: "THREE_BLOCKS", grade: "D", candidateId: "C1", zoneId: "Z1",
    blockers: ["ENGINE3_STRATEGY1_NOT_QUALIFIED"], warnings: [], reasonCodes: ["ENGINE6_FINAL_PAPER_PERMISSION"],
    ...over,
  };
}
const permissionFor = (gate, env = ON, base = v5Paper()) =>
  selectEngine6PaperPermission({ env, built: base, confluence: { context: { reaction: { engine3V7LiveGate: gate } } }, engine26LocationCandidate: CAND });

const scaleVolume = (b1, fromHH, toHH, k) => b1.map((b) => {
  const hh = new Date(b.time * 1000 - 7 * 3600000).toISOString().slice(11, 16);
  return hh >= fromHH && hh < toHH ? { ...b, volume: b.volume * k } : b;
});

// ------------------------------------------------------------ flag

test("flag: ENGINE3_V7_LIVE_ENABLED is OFF by default and for anything but yes/true/on/1", () => {
  for (const v of [undefined, "", "no", "NO", "false", "off", "0", "v7", "yes please", "enabled"]) assert.equal(engine3V7LiveEnabled({ ENGINE3_V7_LIVE_ENABLED: v }), false, String(v));
  for (const v of ["yes", "YES", " true ", "on", "1"]) assert.equal(engine3V7LiveEnabled({ ENGINE3_V7_LIVE_ENABLED: v }), true, v);
  assert.equal(engine3V7LiveEnabled(null), false);
  assert.equal(engine3V7LiveEnabled({ get ENGINE3_V7_LIVE_ENABLED() { throw new Error("boom"); } }), false);
});

test("flag OFF: Engine 6 permission is the same object, byte for byte, whatever v7 or the gate say (real snapshot shape)", () => {
  const { outs, b1 } = case001();
  const b5 = F.to5m(b1);
  const rec = outs.find((o) => o.hhmm === "07:11");
  for (const base of [v5Paper(), v5Paper({ decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, paperAllowed: true, direction: "LONG", blockers: [] })]) {
    const before = JSON.stringify(base);
    const confluence = confluenceAt(rec, b5);
    confluence.context.reaction.engine3V7LiveGate = gateAt(rec, b5); // even a stray approving gate is ignored
    for (const env of [OFF, { ENGINE3_V7_LIVE_ENABLED: "no" }, { ENGINE3_V7_LIVE_ENABLED: "" }]) {
      const out = selectEngine6PaperPermission({ env, built: base, confluence, engine26LocationCandidate: CAND });
      assert.equal(out, base, "same reference");
      assert.equal(JSON.stringify(out), before, "unchanged");
    }
  }
});

test("flag OFF: the snapshot builds no live gate and publishes nothing new; both Engine 6 paths go through the switch", () => {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const gateCall = src.indexOf("buildEngine3V7LiveGateForCycle({");
  const flagIf = src.lastIndexOf("if (engine3V7LiveEnabled(process.env)) {", gateCall);
  assert.ok(gateCall > flagIf && gateCall - flagIf < 600);
  assert.equal(src.match(/engine3V7LiveGate =/g).length, 4, "declared, built, error fallback, published: all inside the flag block");
  const blockEnd = src.indexOf("patchedConfluence.context.reaction.engine3V7LiveGate = engine3V7LiveGate;");
  assert.ok(blockEnd > gateCall && blockEnd - flagIf < 1500 && src.lastIndexOf("if (engine3V7LiveEnabled(process.env)) {", blockEnd) === flagIf);
  assert.ok(src.indexOf("[E3 V7 SHADOW ERROR]") < flagIf, "after v7 has run this cycle");
  // The single Engine 6 builder call is wrapped; buildFinalPermissionFromEngine15 is used by both permission passes.
  assert.equal(src.match(/buildEngine6PaperPermission\(\{/g).length, 2, "definition + the one call");
  // #668: the Engine 6 count gate (default OFF, same object when OFF) wraps the selection as the final Engine 6 word.
  assert.ok(/const engine6PaperPermission =\s*(selectEngine6CountGatePermission\(\{\s*env: process\.env,\s*permission: )?selectEngine6PaperPermission\(\{\s*env: process\.env,\s*built: engine6PaperPermissionBuilt,/.test(src));
  assert.equal(src.match(/buildFinalPermissionFromEngine15\(\{/g).length, 3, "definition + first pass + final recalculation");
});

// ------------------------------------------------------------ flag ON: Engine 4

test("ON, Engine 4: one candle with relVol >= 1.0 never confirms; 2 consecutive completed 5m bars in v7's direction do", () => {
  const { outs, b1 } = case001();
  const rec = outs.find((o) => o.hhmm === "07:10"); // v7 SHORT held, entry OK; last 2 bars 07:00 + 07:05 (both down)
  assert.equal(rec.direction, "SHORT");
  // Single candle: 07:05 bar heavy, 07:00 bar light.
  const g1 = gateAt(rec, F.to5m(scaleVolume(scaleVolume(b1, "07:00", "07:05", 0.5), "07:05", "07:10", 2)));
  assert.equal(g1.engine4.confirmed, false);
  assert.ok(g1.engine4.blockers.includes("ENGINE4_RELVOL_BELOW_1_0"));
  assert.equal(g1.engine4.bars[0].relVol >= 1, true, "the newest candle alone is heavy");
  assert.equal(g1.approved, false);
  // Only one completed bar of history in v7's direction (bar before is up) = no confirm.
  const up = gateAt(outs.find((o) => o.hhmm === "07:06"), F.to5m(b1));
  assert.equal(up.engine4.confirmed, false);
  assert.ok(up.engine4.blockers.includes("ENGINE4_BAR_NOT_WITH_V7_DIRECTION"));
  // Two bars, both >= 1.0 and both down = confirm.
  const ok = gateAt(rec, F.to5m(b1));
  assert.equal(ok.engine4.confirmed, true);
  assert.equal(ok.engine4.bars.length, 2);
  assert.ok(ok.engine4.bars.every((b) => b.relVol >= 1 && b.barDirection === "DOWN"));
  assert.equal(ok.engine4.fastLaneUsed, false);
});

test("ON, Engine 4: no in-process v2 relVol = no confirm; forming / future bars never count", () => {
  const { outs, b1 } = case001();
  const rec = outs.find((o) => o.hhmm === "07:11");
  const b5 = F.to5m(b1);
  const base = { bars5m: b5, evaluationTimeMs: rec.now, direction: "SHORT", zone: F.DEC2, candidateId: "C1", zoneId: "Z1" };
  assert.ok(evaluateEngine4V7LiveConfirm({ ...base, engine4V2InProcess: null }).blockers.includes("ENGINE4_V2_RELVOL_UNAVAILABLE"));
  assert.ok(evaluateEngine4V7LiveConfirm({ ...base, engine4V2InProcess: { available: false } }).blockers.includes("ENGINE4_V2_RELVOL_UNAVAILABLE"));
  const inProc = buildEngine4V2Shadow({ bars5m: b5, evaluationTimeMs: rec.now });
  const withFuture = evaluateEngine4V7LiveConfirm({ ...base, engine4V2InProcess: inProc });
  const pastOnly = evaluateEngine4V7LiveConfirm({ ...base, bars5m: b5.filter((b) => b.time * 1000 < rec.now), engine4V2InProcess: inProc });
  assert.deepEqual(withFuture, pastOnly, "bars after now change nothing");
  assert.equal(evaluateEngine4V7LiveConfirm({ ...base, direction: "WAIT", engine4V2InProcess: inProc }).confirmed, false);
  // Stale bars (newest completed bar closed > 10 min ago).
  const late = rec.now + 30 * M;
  const staleIn = buildEngine4V2Shadow({ bars5m: b5.filter((b) => b.time * 1000 < rec.now), evaluationTimeMs: late });
  const stale = evaluateEngine4V7LiveConfirm({ ...base, bars5m: b5.filter((b) => b.time * 1000 < rec.now), evaluationTimeMs: late, engine4V2InProcess: staleIn });
  assert.ok(stale.blockers.includes("ENGINE4_V2_BARS_STALE"));
});

// ------------------------------------------------------------ flag ON: owner cases

test("ON, Case 001 (Dec 2): shorts are approved only while Engine 4 has relVol >= 1.0 on 2 completed bars in the SHORT direction", () => {
  const { outs, b1 } = case001();
  const b5 = F.to5m(b1);
  const rows = outs.map((o) => ({ o, g: gateAt(o, b5) }));
  const approved = rows.filter((r) => r.g.approved);
  assert.ok(approved.length > 0, "short 1 gets approved once Engine 4 confirms");
  for (const { o, g } of approved) {
    assert.equal(o.direction, "SHORT", o.hhmm); assert.equal(o.entryOk, "yes", o.hhmm); assert.ok(o.heldCycles >= 2, o.hhmm);
    assert.equal(o.location.priceInZoneOrBand, true, o.hhmm);
    assert.equal(g.engine4.bars.length, 2, o.hhmm);
    assert.ok(g.engine4.bars.every((b) => b.relVol >= 1 && b.barDirection === "DOWN"), o.hhmm);
    const p = permissionFor(g);
    assert.equal(p.decision, "FAST_INTRADAY_PAPER_ALLOW", o.hhmm); assert.equal(p.direction, "SHORT"); assert.equal(p.allowed, true);
    assert.equal(p.engine3Source, "v7"); assert.deepEqual(p.blockers, []);
  }
  assert.ok(approved[0].o.hhmm >= "07:10", `not before Engine 4 has 2 down bars (first ${approved[0].o.hhmm})`);
  // v7 SHORT + entry OK at 07:01-07:09 but the 2 newest bars are not both down: blocked by Engine 4 only.
  const early = rows.filter((r) => r.o.hhmm >= "07:01" && r.o.hhmm < "07:10");
  assert.ok(early.length && early.every((r) => !r.g.approved && r.g.blockers.join() === "ENGINE4_V7_LIVE_NOT_CONFIRMED"));
  // Second short (08:01): the 08:00 bar's first 5m half is up in this fixture, so Engine 4 never has 2 down bars.
  assert.ok(rows.filter((r) => r.o.hhmm >= "08:00").every((r) => !r.g.approved));
  // Same shape, light volume on the 07:00-07:10 bars: no approval at all.
  const light = F.to5m(scaleVolume(b1, "07:00", "07:10", 0.6));
  assert.ok(outs.every((o) => !gateAt(o, light).approved), "relVol < 1.0 never approves");
});

test("ON, Nov 30 04:00 (17.5 pts out of the zone): blocked even with Engine 4 confirmed", () => {
  const { outs } = v7Run(F.nov30, F.NOV30, "03:55", "04:30");
  const forcedE4 = (dir) => ({ confirmed: true, direction: dir, bars: [], blockers: [] });
  for (const o of outs.filter((x) => x.hhmm >= "03:58")) {
    const g = evaluateEngine3V7LiveGate({ v7: o, engine4Confirm: forcedE4("LONG"), engine26LocationCandidate: CAND, evaluationTimeMs: o.now });
    assert.equal(g.approved, false, o.hhmm);
    assert.ok(g.blockers.includes("ENGINE3_V7_NO_DIRECTION"), o.hhmm);
    assert.equal(permissionFor(g, ON, v5Paper({ decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, direction: "LONG", blockers: [] })).allowed, false,
      "the old v5 LONG approval is gone while ON");
  }
  const o = outs.find((x) => x.hhmm === "04:00");
  assert.equal(o.location.priceInZoneOrBand, false);
});

test("ON, Nov 25 11:31 (+401 winner, shape assumed): still approved when Engine 4 confirms; blocked when volume is light", () => {
  const { outs, b1 } = v7Run(F.nov25Winner, F.NOV25W, "10:30", "11:40");
  const o = outs.find((x) => x.hhmm === "11:31");
  assert.equal(o.direction, "LONG"); assert.equal(o.entryOk, "yes");
  const g = gateAt(o, F.to5m(b1));
  assert.equal(g.approved, true, g.blockers.join());
  assert.ok(g.engine4.bars.every((b) => b.relVol >= 1 && b.barDirection === "UP"));
  const p = permissionFor(g);
  assert.equal(p.decision, "FAST_INTRADAY_PAPER_ALLOW"); assert.equal(p.direction, "LONG"); assert.equal(p.paperLongAllowed, true);
  const light = gateAt(o, F.to5m(scaleVolume(b1, "11:20", "11:30", 0.7)));
  assert.equal(light.approved, false);
  assert.ok(light.blockers.includes("ENGINE4_V7_LIVE_NOT_CONFIRMED"));
});

// ------------------------------------------------------------ flag ON: fail closed

test("ON, fail closed: NO_AS_OF_PRICE, v7 error, unhealthy, stale, missing v7 or missing gate = no approval, health warning, no v5 fallback", () => {
  const { outs, b1 } = case001();
  const b5 = F.to5m(b1);
  const good = outs.find((o) => o.hhmm === "07:11");
  assert.equal(gateAt(good, b5).approved, true, "control: this cycle approves");
  const v5Approves = v5Paper({ decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, paperAllowed: true, direction: "SHORT", blockers: [] });
  const variants = {
    NO_AS_OF_PRICE: { ...good, warnings: ["NO_AS_OF_PRICE"], location: { ...good.location, price: null } },
    ERROR: { ...good, ok: false, error: "boom" },
    UNHEALTHY: { ...good, health: { ok: false, lastError: "state save: STATE_SAVE_FAILED" } },
    STALE: { ...good, evaluatedAt: new Date(good.now - 10 * M).toISOString() },
    FAST_FLIP_1_CYCLE: { ...good, heldCycles: 1 },
    WAIT: { ...good, direction: "WAIT", entryOk: "no" },
    NEUTRAL: { ...good, direction: "NEUTRAL" },
    OUTSIDE_BAND: { ...good, location: { ...good.location, priceInZoneOrBand: false } },
    ENTRY_NOT_OK: { ...good, entryOk: "no" },
    OTHER_ZONE: { ...good, location: { ...good.location, zoneId: "Z9" } },
  };
  for (const [name, v7] of Object.entries(variants)) {
    const g = gateAt({ ...v7, now: good.now, hhmm: good.hhmm, k: good.k }, b5);
    assert.equal(g.approved, false, name);
    const p = permissionFor(g, ON, v5Approves);
    assert.equal(p.allowed, false, name); assert.equal(p.decision, "PAPER_STAND_DOWN", name); assert.equal(p.direction, "NONE", name);
    assert.equal(p.engine3V7Live.engine3V5Diagnostic.allowed, true, `${name}: v5 approval kept only as a diagnostic`);
  }
  for (const name of ["NO_AS_OF_PRICE", "ERROR", "UNHEALTHY", "STALE"]) {
    const g = gateAt({ ...variants[name], now: good.now, hhmm: good.hhmm, k: good.k }, b5);
    assert.ok(g.healthWarnings.length > 0, `${name}: health warning`);
  }
  // v7 missing from the snapshot.
  const noV7 = buildEngine3V7LiveGateForCycle({ confluence: { context: { reaction: {}, volume: {} } }, bars5m: b5, evaluationTimeMs: good.now, engine26LocationCandidate: CAND });
  assert.equal(noV7.approved, false); assert.ok(noV7.healthWarnings.includes("ENGINE3_V7_MISSING_WHILE_LIVE"));
  // Gate missing (e.g. the gate block failed): stand down, warning.
  const noGate = permissionFor(null, ON, v5Approves);
  assert.equal(noGate.allowed, false); assert.ok(noGate.warnings.includes("ENGINE3_V7_LIVE_GATE_MISSING"));
  // A real v7 error from the cycle runner (state load throws, build crashes on garbage).
  resetEngine3V7LogLimiter();
  const crashed = runEngine3V7Cycle({ args: { evaluationTimeMs: good.now, get bars1m() { throw new Error("bad feed"); } },
    load: () => { throw new Error("disk"); }, save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: () => {}, nowMs: good.now }).output;
  const g2 = evaluateEngine3V7LiveGate({ v7: crashed, engine4Confirm: { confirmed: true, direction: "SHORT" }, engine26LocationCandidate: CAND, evaluationTimeMs: good.now });
  assert.equal(g2.approved, false);
  assert.ok(g2.blockers.includes("ENGINE3_V7_UNHEALTHY"));
  // Never throws on garbage.
  for (const junk of [undefined, null, 42, "x", { location: 5 }, { get direction() { throw new Error("x"); } }]) {
    assert.equal(evaluateEngine3V7LiveGate({ v7: junk, engine4Confirm: junk, evaluationTimeMs: good.now }).approved, false);
    assert.equal(applyEngine3V7LivePermission({ basePaper: junk, gate: junk }).allowed, false);
    assert.equal(evaluateEngine4V7LiveConfirm({ engine4V2InProcess: junk, bars5m: junk, direction: "SHORT", evaluationTimeMs: good.now }).confirmed, false);
    assert.equal(buildEngine3V7LiveGateForCycle({ confluence: junk, bars5m: junk, evaluationTimeMs: good.now }).approved, false);
  }
});

test("ON: Engine 6 non-reaction checks still apply (fast lane, Engine 26 candidate, invalidation, target room)", () => {
  const { outs, b1 } = case001();
  const g = gateAt(outs.find((o) => o.hhmm === "07:11"), F.to5m(b1));
  assert.equal(permissionFor(g).allowed, true);
  const cases = {
    ENGINE6_NOT_STRATEGY1_FAST_LANE: v5Paper({ engine15FastLaneExcluded: false }),
    CANDIDATE_INVALIDATED: v5Paper({ strategy1Phase4Contract: { invalidation: { candidateInvalidated: true } } }),
    LOCATION_INVALIDATED: v5Paper({ strategy1Phase4Contract: { invalidation: { locationInvalidated: true } } }),
    PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL: v5Paper({ targetPoints: 4 }),
  };
  for (const [code, base] of Object.entries(cases)) {
    const p = permissionFor(g, ON, base);
    assert.equal(p.allowed, false, code); assert.ok(p.blockers.includes(code), code);
  }
  const noCand = applyEngine3V7LivePermission({ basePaper: v5Paper(), gate: g, engine26LocationCandidate: null });
  assert.equal(noCand.allowed, false); assert.ok(noCand.blockers.includes("ENGINE26A_CANDIDATE_MISSING"));
});

// ------------------------------------------------------------ open trade

test("ON: an open trade is untouched: the switch only changes new-entry permission fields, never stop / targets / exits", () => {
  const { outs, b1 } = case001();
  const b5 = F.to5m(b1);
  const base = v5Paper({ decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, direction: "LONG", blockers: [] });
  const PERMISSION_KEYS = new Set(["decision", "allowed", "paperAllowed", "planningAllowed", "ticketAllowed", "permissionState", "intradayPaperLane",
    "fastIntradayPaperAllow", "standardPaperAllow", "direction", "watchBiasDirection", "structuralWatchDirection", "shortResearchWatchDirection",
    "shortResearchWatch", "structuralWatchOnly", "fastWatch", "shortResearchOnly", "paperShortAllowed", "paperLongAllowed", "grade", "candidateId",
    "zoneId", "realExecutionAllowed", "executable", "brokerExecutionAllowed", "schwabExecutionAllowed", "engine3Source", "engine3V7Live",
    "blockers", "warnings", "reasonCodes"]);
  for (const o of [outs.find((x) => x.hhmm === "07:11"), outs.find((x) => x.hhmm === "07:30")]) {
    const p = permissionFor(gateAt(o, b5), ON, base);
    for (const k of new Set([...Object.keys(base), ...Object.keys(p)])) {
      if (!PERMISSION_KEYS.has(k)) assert.deepEqual(p[k], base[k], `${o.hhmm}: ${k} must not change`);
    }
    assert.equal(p.targetPoints, base.targetPoints); assert.equal(p.exitModel, base.exitModel);
    assert.equal(p.realExecutionAllowed, false); assert.equal(p.executable, false);
  }
  // The switch never imports or writes Engine 8 / 9 state.
  const src = fs.readFileSync(new URL("../logic/engine6/engine3V7LiveGate.js", import.meta.url), "utf8");
  assert.ok(!/from\s+"[^"]*(engine8|engine9|trading\/)/.test(src));
  assert.ok(!/writeFileSync|fetch\(|openPaperTrades|stopPrice|officialStop/.test(src));
  // Trader View with an open trade: the position (stop, targets) is identical with the flag ON or OFF.
  const openTrade = { tradeId: "T1", strategyId: SID, accountMode: "PAPER", status: "OPEN", direction: "SHORT",
    entry: { time: "2026-12-02T14:11:00.000Z", price: 7424, qty: 3 }, qty: { originalQty: 3, remainingQty: 3 },
    openingPlan: { officialStopPrice: 7464, officialTargets: [{ targetId: "T1", price: 7378.5 }, { targetId: "T2", price: 7351.75 }, { targetId: "T3", price: 7325.25 }] },
    events: [{ eventType: "ENTRY_FILLED", fillQuantity: 3 }] };
  const rec = outs.find((x) => x.hhmm === "07:30");
  const snap = (paper) => ({ now: new Date(rec.now).toISOString(), strategies: { [SID]: { permission: { permission: "STAND_DOWN", sizeMultiplier: 0, paper },
    confluence: confluenceAt(rec, b5), engine26LocationCandidate: { ...CAND, currentPrice: 7410 } } } });
  const vOff = buildTraderView({ snapshot: snap(base), nowMs: rec.now, openTrade });
  const vOn = buildTraderView({ snapshot: snap(permissionFor(gateAt(rec, b5), ON, base)), nowMs: rec.now, openTrade });
  // Since #552 the Trader View marks the position at v7's feed-checked price while v7 is live (Dec 3 feed incident), and
  // at the Engine 26 price while it is off; this fixture gives the two different prices on purpose. The trade itself
  // (entry, size, stop, targets, exits) must be identical: only the mark-to-market fields may follow the price.
  const MARK = ["currentPrice", "pointsOpen", "dollarsOpen"];
  const trade = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !MARK.includes(k)));
  assert.deepEqual(trade(vOn.position), trade(vOff.position));
  assert.deepEqual(vOn.position.stop, vOff.position.stop); assert.deepEqual(vOn.position.targets, vOff.position.targets);
  assert.equal(vOff.position.currentPrice, 7410);
  assert.equal(vOn.position.currentPrice, confluenceAt(rec, b5).context.reaction.engine3V7.location.price);
  assert.equal(vOn.verdict.state, "IN_TRADE");
  assert.deepEqual(vOn.checklist, vOff.checklist);
});

test("config: owner-locked values are the §7 rules; every value is labelled; Engine 4 default reading is owner-open", () => {
  assert.equal(ENGINE3_V7_LIVE_CONFIG.minHeldCycles, 2);
  assert.equal(ENGINE3_V7_LIVE_CONFIG.engine4MinRelVol, 1.0);
  assert.equal(ENGINE3_V7_LIVE_CONFIG.engine4BarsRequired, 2);
  assert.equal(ENGINE3_V7_LIVE_CONFIG.engine4Mode, "LAST_TWO_COMPLETED_5M");
  assert.equal(ENGINE3_V7_LIVE_PROVENANCE.engine4Mode, "OWNER_OPEN");
  assert.deepEqual(Object.keys(ENGINE3_V7_LIVE_PROVENANCE).sort(), Object.keys(ENGINE3_V7_LIVE_CONFIG).sort());
  assert.deepEqual([...ENGINE4_MODES], ["LAST_TWO_COMPLETED_5M", "REACTION_BAR_PLUS_NEXT_5M"]);
  assert.ok(Object.isFrozen(ENGINE3_V7_LIVE_CONFIG));
  // An unknown mode never confirms.
  const { outs, b1 } = case001();
  const g = gateAt(outs.find((o) => o.hhmm === "07:11"), F.to5m(b1), { ...ENGINE3_V7_LIVE_CONFIG, engine4Mode: "TYPO" });
  assert.equal(g.approved, false); assert.ok(g.engine4.blockers.includes("ENGINE4_MODE_UNKNOWN"));
});

test("Sentinel nit: a call made under an earlier Engine 26 candidate never approves under a new candidate at the same zone", () => {
  const { outs, b1 } = case001();
  const b5 = F.to5m(b1);
  const rec = outs.find((o) => o.hhmm === "07:11");
  assert.equal(rec.call.candidateId, "C1");
  assert.equal(gateAt(rec, b5).approved, true, "control");
  // Engine 26 rolled to a new candidate C2 at the same zone; v7's location already reads C2 but the call was made under C1.
  const moved = { ...rec, location: { ...rec.location, candidateId: "C2" } };
  const g = gateAt(moved, b5, ENGINE3_V7_LIVE_CONFIG, { ...CAND, candidateId: "C2" });
  assert.equal(g.approved, false);
  assert.deepEqual(g.blockers, ["ENGINE3_V7_CALL_MADE_UNDER_OTHER_CANDIDATE"]);
  // v7 still on the old candidate while Engine 26 moved on.
  assert.ok(gateAt(rec, b5, ENGINE3_V7_LIVE_CONFIG, { ...CAND, candidateId: "C2" }).blockers.includes("ENGINE3_V7_CANDIDATE_NOT_ENGINE26_CANDIDATE"));
  // A call with no recorded candidate (e.g. a held call from v7 state saved before this field existed) fails closed.
  assert.ok(gateAt({ ...rec, call: { ...rec.call, candidateId: null } }, b5).blockers.includes("ENGINE3_V7_CALL_MADE_UNDER_OTHER_CANDIDATE"));
  assert.ok(gateAt({ ...rec, call: null }, b5).blockers.includes("ENGINE3_V7_CALL_MADE_UNDER_OTHER_CANDIDATE"));
});

test("Sentinel nit: [E3 V7 LIVE WARNING] logs at most once a minute", () => {
  resetEngine3V7LiveLogLimiter();
  const lines = [];
  const logger = (l) => lines.push(l);
  const t = az("2026-12-02", "07:00");
  for (let s = 0; s < 180; s += 10) logEngine3V7LiveWarnings(["ENGINE3_V7_NO_AS_OF_PRICE"], { logger, nowMs: t + s * 1000 });
  assert.equal(lines.length, 3, "0 s, 60 s, 120 s");
  assert.ok(lines.every((l) => l.startsWith(ENGINE3_V7_LIVE_LOG_PREFIX)));
  assert.equal(logEngine3V7LiveWarnings([], { logger, nowMs: t + 999999 }), false, "nothing to log");
  assert.equal(logEngine3V7LiveWarnings(["X"], { logger: () => { throw new Error("x"); }, nowMs: t + 9999999 }), false, "never throws");
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  assert.ok(!src.includes('console.error("[E3 V7 LIVE WARNING]"'), "the snapshot logs only through the limiter");
  assert.ok(src.includes("logEngine3V7LiveWarnings(engine3V7LiveGate?.healthWarnings)"));
});

test("Engine 4 readings compared (owner-open): default 'last 2 completed 5m bars' vs spec 'reaction bar + next completed 5m bar'", () => {
  const c = case001();
  const b5 = F.to5m(c.b1);
  const calls = c.outs.filter((o) => o.call).map((o) => o.call.publishedAt).filter((x, i, a) => a.indexOf(x) === i);
  assert.equal(calls.length, 2, "Case 001: 2 SHORT calls (07:01, 08:01)");
  const s1 = c.outs.find((o) => o.hhmm === "07:01"), s2 = c.outs.find((o) => o.hhmm === "08:01");
  // The reaction (evidence) bar is frozen at the call: the 10m rejection bar before each call.
  assert.equal(s1.call.evidenceTf, "10m"); assert.equal(s1.call.evidenceBarCloseAt, new Date(az("2026-12-02", "07:00")).toISOString());
  assert.equal(s2.call.evidenceBarCloseAt, new Date(az("2026-12-02", "08:00")).toISOString());
  assert.equal(c.outs.find((o) => o.hhmm === "07:11").call.evidenceBarCloseAt, s1.call.evidenceBarCloseAt, "does not move with later evidence");
  // Default: short 1 approved 07:10-07:14 (07:00 + 07:05 bars both down, relVol 1.0), short 2 never (08:00 first half up).
  assert.deepEqual(approvedTimes(c.outs, b5, ENGINE3_V7_LIVE_CONFIG), ["07:10", "07:11", "07:12", "07:13", "07:14"]);
  // Spec reading: the reaction bar's second 5m half is UP for both rejections (green 06:50 bar; 07:50 bar's
  // second half up), so neither short is approved in this fixture.
  assert.deepEqual(approvedTimes(c.outs, b5, SPEC), []);
  const g1 = gateAt(c.outs.find((o) => o.hhmm === "07:11"), b5, SPEC);
  assert.equal(g1.engine4.reactionBar.barStart, new Date(az("2026-12-02", "06:55")).toISOString());
  assert.deepEqual(g1.engine4.bars.map((b) => b.barDirection), ["DOWN", "UP"], "next bar 07:00 down, reaction bar 06:55 up");
  // Spec reading waits for the next bar to complete.
  assert.ok(gateAt(s1, b5, SPEC).engine4.blockers.includes("ENGINE4_NEXT_BAR_NOT_COMPLETED"));
  // Nov 25 (+401, shape assumed): both readings approve the LONG; spec from 11:20 (11:10 reaction + 11:15 next),
  // default from 11:17 (the call); both cover 11:31.
  const n = v7Run(F.nov25Winner, F.NOV25W, "10:30", "11:40");
  const nb5 = F.to5m(n.b1);
  const d = approvedTimes(n.outs, nb5, ENGINE3_V7_LIVE_CONFIG), sp = approvedTimes(n.outs, nb5, SPEC);
  assert.equal(d[0], "11:17"); assert.equal(sp[0], "11:20");
  assert.ok(d.includes("11:31") && sp.includes("11:31"));
  // Both readings use 2 distinct completed bars, relVol >= 1.0, in v7's direction; no lookahead.
  const o = n.outs.find((x) => x.hhmm === "11:31");
  for (const cfg of [ENGINE3_V7_LIVE_CONFIG, SPEC]) {
    const g = gateAt(o, nb5, cfg);
    assert.equal(g.engine4.bars.length, 2);
    assert.notEqual(g.engine4.bars[0].barStart, g.engine4.bars[1].barStart);
    assert.deepEqual(g, gateAt(o, nb5.filter((b) => b.time * 1000 < o.now), cfg), "future bars change nothing");
  }
  // Light volume on the reaction pair blocks the spec reading too.
  assert.equal(gateAt(o, F.to5m(scaleVolume(n.b1, "11:10", "11:20", 0.7)), SPEC).approved, false);
});
