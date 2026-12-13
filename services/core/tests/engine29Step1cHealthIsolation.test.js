// Engine 29 Step 1c (#792) — per-lane isolation and precise health. Synthetic data only.

import assert from "node:assert/strict";
import test from "node:test";

import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { buildEngine29Health, openGlobexMinutesBetween, isUsEquityRthOpen } from "../logic/engine29/health.js";
import { runOptionalLane, isLaneBuildError } from "../logic/engine29/laneIsolation.js";
import { resolveEngine29TrapCampaignForBuild } from "../jobs/updateEngine29CrossMarketStress.js";
import { buildEngine29SqueezeV2Campaign } from "../logic/engine29/tacticalCharacter/buildSqueezeV2Campaign.js";
import { readEngine29ForEngine4 } from "../logic/engine4/v2/readEngine29ForEngine4.js";
import { buildEngine27UnifiedMarketContextV1 } from "../logic/engine27/v2/buildUnifiedMarketContextV1.js";
import { validateEngine29Canonical, MAX_ENGINE29_AGE_MS } from "../logic/engine25/engine29/validateEngine29Canonical.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NOW = Date.parse("2026-12-08T15:00:00Z"); // Tue 10:00 ET: Globex + RTH open
const MIN = 60 * 1000;

function baseArgs(deps = {}) {
  return {
    now: NOW,
    marketDataBundle: { symbols: {}, summary: {} },
    structureBundle: { symbols: {} },
    groupBundle: { groups: {}, summary: {} },
    moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false } },
    engine25Participation: { available: false },
    // synthetic, no network: no Engine 18 read (#833)
    deps: { readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }), ...deps },
  };
}
const boom = (msg) => async () => { throw new Error(msg); };

// ---------- isolation ----------

test("1c isolation: a throwing trap lane no longer aborts the build", async () => {
  const out = await buildEngine29CrossMarketStress(baseArgs({ buildTrapDetection: boom("provider down") }));
  assert.ok(out.version && out.timestamp && "overallState" in out, "canonical fields still built");
  assert.deepEqual(out.laneErrors, [{ lane: "trapDetection", error: "provider down" }]);
  assert.equal(isLaneBuildError(out.trapDetection), true);
  assert.equal(out.dataQuality.trapDetectionAvailable, false);
  assert.equal(out.dataDegraded, true, "fail closed on the legacy flag");
  assert.equal(out.engine29Health.lanes.trap.status, "UNAVAILABLE");
  assert.equal(out.display.trap.state, "NO_ACTIVE_TRAP");
  const ctx = buildEngine29DownstreamContext(out);
  assert.equal(ctx.lanes.trap.dataDegraded, true, "Engine 4 / Replay see the trap lane as degraded");
});

test("1c isolation: a throwing live monitor marks liveTenMinute degraded downstream", async () => {
  const out = await buildEngine29CrossMarketStress(baseArgs({ buildLiveMonitor: () => { throw new Error("bad bars"); } }));
  assert.equal(out.liveMonitor.available, false);
  assert.equal(out.engine29Health.lanes.liveTenMinute.status, "UNAVAILABLE");
  assert.equal(buildEngine29DownstreamContext(out).lanes.liveTenMinute.dataDegraded, true);
});

test("1c isolation: every optional lane throwing at once still yields a canonical output", async () => {
  const out = await buildEngine29CrossMarketStress(baseArgs({
    buildTrapDetection: boom("t"), buildSqueezeV2Observation: boom("s"), buildLiveMonitor: boom("l"),
    buildEsPriceAction: boom("e"), resolveBiggerPicture: boom("b"), buildStructuralParticipation: boom("p"),
  }));
  assert.deepEqual(out.laneErrors.map((e) => e.lane).sort(),
    ["biggerPictureCharacter", "esPriceAction", "liveMonitor", "squeezeV2Observation", "structuralParticipation", "trapDetection"]);
  assert.ok(out.version && out.timestamp && "overallState" in out);
  const ctx = buildEngine29DownstreamContext(out);
  assert.equal(ctx.schema, "engine29.downstreamContext.v1");
});

test("1c isolation: healthy lanes produce no laneErrors", async () => {
  const out = await buildEngine29CrossMarketStress(baseArgs({ buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }) }));
  assert.deepEqual(out.laneErrors, []);
});

test("1c isolation: required inputs still fail closed (not wrapped)", async () => {
  const args = baseArgs();
  args.groupBundle = { get groups() { throw new Error("required group bundle broken"); }, summary: {} };
  await assert.rejects(buildEngine29CrossMarketStress(args), /required group bundle broken/);
});

test("1c isolation: runOptionalLane records the error and never fabricates a healthy value", async () => {
  const errors = [];
  const v = await runOptionalLane("x", () => { throw new Error("e".repeat(500)); }, errors);
  assert.equal(v.available, false);
  assert.equal(v.dataDegraded, true);
  assert.equal(v.error.length, 200);
  assert.equal(errors.length, 1);
  assert.equal(await runOptionalLane("y", async () => 42, errors), 42);
});

// ---------- trap campaign hold ----------

test("1c job: a failed trap lane holds the prior campaign exactly and skips the write", () => {
  const prior = { campaignId: "TRAP-A", active: true, state: "TRAP_FORMING", highestState: "TRAP_FORMING", observationGapCount: 0 };
  const held = resolveEngine29TrapCampaignForBuild({ priorTrapCampaign: prior, trapDetection: { available: false, unavailableReason: "LANE_BUILD_ERROR" }, now: NOW });
  assert.equal(held.writeCampaign, false);
  assert.deepEqual(held.trapCampaign.campaign, prior, "unchanged, gap count not advanced");
  assert.equal(held.trapCampaign.heldReason, "TRAP_LANE_UNAVAILABLE_PRIOR_HELD");
  const normal = resolveEngine29TrapCampaignForBuild({ priorTrapCampaign: null, trapDetection: { state: "NO_ACTIVE_TRAP" }, now: NOW });
  assert.equal(normal.writeCampaign, true);
});

// ---------- health ----------

function healthyOutput(over = {}) {
  return {
    dataDegraded: true,
    laneErrors: [],
    dataQuality: {
      degradedGroups: ["ratesDuration"],
      esThirtyMinuteFreshness: { stale: false, ageMs: 27 * MIN, maxAgeMs: 18 * 60 * MIN },
      esOneHourFreshness: { stale: false, ageMs: 57 * MIN, maxAgeMs: 36 * 60 * MIN },
      esLiveMonitorFreshness: { stale: false, ageMs: 7 * MIN, maxAgeMs: 18 * 60 * MIN },
      esLiveMonitorAvailable: true,
      marketSummary: { missingRequiredSymbols: [], staleRequiredSymbols: [] },
    },
    esPriceAction: { daily: { available: true }, weekly: { available: true } },
    biggerPictureCharacter: { state: "MIXED" },
    marketCharacter: { move: { parent: { active: true, direction: "DOWN", stale: false } } },
    squeezeV2Observation: { available: true, sourceAgeMs: 120000 },
    trapDetection: { dataQuality: { tenMinuteAvailable: true, engine25PrimaryParticipationAvailable: false } },
    structuralParticipation: { available: true },
    groups: { ratesDuration: {
      structural: { dataDegraded: false, missingRequiredMembers: [], members: [{ canonicalSymbol: "US10Y", available: true }, { canonicalSymbol: "TLT", available: true }] },
      tactical: { dataDegraded: true, missingRequiredMembers: ["US10Y", "US30Y"], members: [{ canonicalSymbol: "US10Y", available: false }, { canonicalSymbol: "US30Y", available: false }, { canonicalSymbol: "TLT", available: true }] },
      fastTactical: { dataDegraded: true, missingRequiredMembers: ["US10Y", "US30Y"], members: [{ canonicalSymbol: "US10Y", available: false }, { canonicalSymbol: "US30Y", available: false }, { canonicalSymbol: "TLT", available: true }] },
    } },
    ...over,
  };
}

test("1c health: FRED-only rates make intraday rates NOT_APPLICABLE; ES healthy → criticalDataDegraded false", () => {
  const h = buildEngine29Health(healthyOutput(), { now: NOW });
  assert.equal(h.schema, "engine29.health.v1");
  assert.equal(h.lanes.ratesOneHour.status, "NOT_APPLICABLE");
  assert.equal(h.lanes.ratesThirtyMinute.status, "NOT_APPLICABLE");
  assert.equal(h.lanes.crossMarketEtfs.status, "OK");
  assert.equal(h.lanes.esPriceAction.status, "OK");
  assert.equal(h.lanes.biggerPictureCharacter.status, "OK");
  assert.equal(h.lanes.ratesWeekly.status, "OK");
  assert.equal(h.criticalDataDegraded, false);
  assert.equal(h.legacy.dataDegraded, true);
  assert.deepEqual(h.legacy.explainedBy, ["GROUP:ratesDuration"]);
  assert.equal(h.lanes.trap.primaryParticipation, "MISSING");
});

test("1c health: stale ES 30m makes the critical lanes degraded", () => {
  const out = healthyOutput();
  out.dataQuality.esThirtyMinuteFreshness = { stale: true, ageMs: 19 * 60 * MIN, reason: "AGE_EXCEEDED" };
  const h = buildEngine29Health(out, { now: NOW });
  assert.equal(h.lanes.thirtyMinute.status, "STALE");
  assert.equal(h.lanes.parentMove.status, "STALE");
  assert.equal(h.criticalDataDegraded, true);
});

test("1c health: outside equity RTH, internals and ETFs are SESSION_CLOSED, not missing", () => {
  const night = Date.parse("2026-12-08T04:00:00Z"); // Mon 23:00 ET: Globex open, RTH closed
  assert.equal(isUsEquityRthOpen(night), false);
  const out = healthyOutput({ squeezeV2Observation: { available: false, reasonCodes: ["X"] } });
  const h = buildEngine29Health(out, { now: night });
  assert.equal(h.sessions.esGlobexOpen, true);
  assert.equal(h.lanes.squeezeV2.status, "SESSION_CLOSED");
  assert.equal(h.lanes.crossMarketEtfs.status, "SESSION_CLOSED");
  assert.equal(h.lanes.trap.primaryParticipation, "SESSION_CLOSED");
});

test("1c health (shadow): session-aware freshness counts only open Globex minutes", () => {
  // Latest 30m bar opened Fri 21:30Z (16:30 ET); now Sun 23:10Z (Globex reopened 23:00Z).
  const now = Date.parse("2026-12-13T23:10:00Z");
  const barOpen = Date.parse("2026-12-11T21:30:00Z");
  assert.equal(openGlobexMinutesBetween(barOpen, now), 40);
  const out = healthyOutput();
  out.dataQuality.esThirtyMinuteFreshness = { stale: false, ageMs: now - barOpen, maxAgeMs: 84 * 60 * MIN };
  const h = buildEngine29Health(out, { now });
  assert.deepEqual(h.lanes.thirtyMinute.sessionAware, { shadowOnly: true, openGlobexMinutesSinceBar: 40, budgetMinutes: 65, wouldBeStale: false });
  // A 10m bar 30 open minutes old would be stale under the shadow budget; the live flag is unchanged.
  out.dataQuality.esLiveMonitorFreshness = { stale: false, ageMs: 30 * MIN, maxAgeMs: 18 * 60 * MIN };
  const h2 = buildEngine29Health(out, { now: NOW });
  assert.equal(h2.lanes.liveTenMinute.status, "OK");
  assert.equal(h2.lanes.liveTenMinute.sessionAware.wouldBeStale, true);
});

test("1c: the built output carries engine29Health and keeps v1 dataDegraded", async () => {
  const out = await buildEngine29CrossMarketStress(baseArgs({ buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP" }) }));
  assert.equal(out.engine29Health.schema, "engine29.health.v1");
  assert.equal(typeof out.dataDegraded, "boolean");
});

// ---------- ChatGPT audit F01–F06 regressions ----------

test("F01: during RTH, a missing or stale required ETF is not OK", () => {
  const miss = healthyOutput();
  miss.dataQuality.marketSummary = { missingRequiredSymbols: ["QQQ"], staleRequiredSymbols: [] };
  assert.deepEqual(buildEngine29Health(miss, { now: NOW }).lanes.crossMarketEtfs, { status: "MISSING", reason: "REQUIRED_SYMBOLS_MISSING", symbols: ["QQQ"] });
  const stale = healthyOutput();
  stale.dataQuality.marketSummary = { missingRequiredSymbols: [], staleRequiredSymbols: ["HYG"] };
  assert.equal(buildEngine29Health(stale, { now: NOW }).lanes.crossMarketEtfs.status, "STALE");
  const none = healthyOutput();
  delete none.dataQuality.marketSummary;
  assert.equal(buildEngine29Health(none, { now: NOW }).lanes.crossMarketEtfs.status, "MISSING");
});

test("F02: empty or malformed freshness never yields a healthy critical ES lane", () => {
  for (const bad of [{}, { stale: false }, { stale: false, ageMs: -5 }, { stale: "no", ageMs: 1000 }, { ageMs: 1000 }]) {
    const out = healthyOutput();
    out.dataQuality.esThirtyMinuteFreshness = bad;
    const h = buildEngine29Health(out, { now: NOW });
    assert.equal(h.lanes.thirtyMinute.status, "MISSING", JSON.stringify(bad));
    assert.equal(h.criticalDataDegraded, true, JSON.stringify(bad));
  }
});

test("F03: each rates timeframe on its own; FRED-only is NOT_APPLICABLE, other gaps are real", () => {
  const a = healthyOutput();
  a.groups.ratesDuration.tactical.missingRequiredMembers = ["US10Y", "TLT"];
  const h = buildEngine29Health(a, { now: NOW });
  assert.equal(h.lanes.ratesOneHour.status, "MISSING");
  assert.deepEqual(h.lanes.ratesOneHour.members, ["TLT"]);
  assert.equal(h.lanes.ratesThirtyMinute.status, "NOT_APPLICABLE", "the 30m timeframe is judged independently");
  const b = healthyOutput();
  delete b.groups.ratesDuration;
  const hb = buildEngine29Health(b, { now: NOW });
  for (const k of ["ratesWeekly", "ratesOneHour", "ratesThirtyMinute"]) assert.equal(hb.lanes[k].status, "MISSING", k);
  const c = healthyOutput();
  c.groups.ratesDuration.structural.missingRequiredMembers = ["US10Y"];
  assert.equal(buildEngine29Health(c, { now: NOW }).lanes.ratesWeekly.status, "MISSING", "weekly FRED gaps are not 'not applicable'");
});

test("F04: isolated ES price action / bigger picture failures appear in the health map", async () => {
  const out = await buildEngine29CrossMarketStress(baseArgs({ buildEsPriceAction: boom("pa"), resolveBiggerPicture: boom("bp"),
    buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP" }) }));
  assert.equal(out.engine29Health.lanes.esPriceAction.status, "UNAVAILABLE");
  assert.equal(out.engine29Health.lanes.biggerPictureCharacter.status, "UNAVAILABLE");
  assert.equal(out.engine29Health.lanes.engine25Participation.status, "MISSING");
});

test("F05: a failed squeeze observation lane cannot advance, end or reset an active campaign", () => {
  const t0 = NOW;
  const obs = (i) => ({ version: "engine29.squeezeV2Observation.v1", available: true, dataDegraded: false,
    timestamp: new Date(t0 + i * 180000).toISOString(), sourceTimestamp: new Date(t0 + i * 180000).toISOString(),
    observationId: new Date(t0 + i * 180000).toISOString(), direction: "UP", esAbnormalityQuality: 60, internalDivergence: 60,
    participationConfirmation: 40, directionalBreadthPct: 35, squeezePressure: 55, watchQualified: true, activeQualified: true, reasonCodes: [] });
  let c = null;
  for (let i = 0; i < 4; i += 1) c = buildEngine29SqueezeV2Campaign({ priorCampaign: c?.campaign || null, observation: obs(i), parentMove: { active: true, direction: "DOWN" }, now: t0 + i * 180000 });
  const before = c.campaign;
  assert.equal(before.state, "SQUEEZE_HOLDING");
  const failed = { available: false, dataDegraded: true, unavailableReason: "LANE_BUILD_ERROR", lane: "squeezeV2Observation", error: "x" };
  let d = c;
  for (let i = 4; i < 10; i += 1) d = buildEngine29SqueezeV2Campaign({ priorCampaign: d.campaign, observation: failed, parentMove: { active: true, direction: "DOWN" }, now: t0 + i * 180000 });
  const changed = Object.keys({ ...before, ...d.campaign }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(d.campaign[k])).sort();
  assert.deepEqual(changed, ["dataDegraded", "lastUpdatedAt", "reasonCodes"], "only bookkeeping changes");
  assert.equal(d.campaign.state, before.state);
  assert.equal(d.campaign.campaignId, before.campaignId);
  assert.equal(d.active, true);
  assert.equal(d.public.dataDegraded, true, "consumers see the lane as degraded");
});

test("F06: consumers reject an old output by age — an old 'healthy' record is not trusted", () => {
  const out = healthyOutput({ timestamp: "2026-12-08T15:00:00.000Z" });
  const h = buildEngine29Health(out, { now: NOW });
  assert.equal(h.criticalDataDegraded, false);
  assert.equal(h.validAsOf, "2026-12-08T15:00:00.000Z");
  const later = NOW + 3 * 60 * 60 * 1000; // a required-input failure kept this file for 3 h

  // Engine 4 v2 reader: context age limit.
  const ctx = buildEngine29DownstreamContext(out);
  const e4 = readEngine29ForEngine4({ context: ctx, evaluationTimeMs: later, direction: "LONG" });
  assert.equal(e4.available, false);

  // Engine 27 v2: 90-minute freshness on the Engine 29 timestamp.
  const e29 = { ...out, dataDegraded: false, engine29Health: h }; // isolate age as the only reason
  const e27old = buildEngine27UnifiedMarketContextV1({ snapshot: {}, engine29: e29, now: new Date(later) });
  assert.equal(e27old.tactical.fresh, false);
  assert.equal(e27old.strategyReads.micro.engine29Status, "STALE");
  const e27now = buildEngine27UnifiedMarketContextV1({ snapshot: {}, engine29: e29, now: new Date(NOW + 5 * 60000) });
  assert.equal(e27now.tactical.fresh, true, "control: the same output is fresh when recent");

  // Engine 25 orchestration: canonical file older than 5 minutes is rejected.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29age-"));
  const file = path.join(dir, "engine29-cross-market-stress.json");
  fs.writeFileSync(file, JSON.stringify({ version: "engine29.crossMarketStress.v1.phase5", timestamp: out.timestamp, overallState: "NORMAL", ...out }));
  const v = validateEngine29Canonical({ filePath: file, now: NOW + MAX_ENGINE29_AGE_MS + 60000, maxAgeMs: MAX_ENGINE29_AGE_MS });
  assert.equal(v.ok, false);
});
