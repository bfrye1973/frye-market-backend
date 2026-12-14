// Engine 29 card rebuild foundations (issue #822) — SHADOW ONLY. Synthetic data only.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { finishedBars, isBarFinished, ENGINE29_TIMEFRAME_MS } from "../logic/engine29/v2/finishedBars.js";
import { completedTenMinuteBars } from "../logic/engine29/v2/buildLiveTenMinuteV2.js";
import { loadEs5mBars } from "../logic/engine29/v2/loadEs5mBars.js";
import { readSubmicroLevels } from "../logic/engine29/v2/readSubmicroLevels.js";
import { buildRecentLevels, globexSessionStartMs } from "../logic/engine29/v2/recentLevels.js";
import { readZoneGate } from "../logic/engine29/v2/readZoneGate.js";
import { buildEngine29FoundationsV2, loadEngine29FoundationInputs, summarizeEngine29Foundations, ENGINE29_V2_FOUNDATIONS_SCHEMA } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CASE1 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/engine29Foundations/case1Dec10Synthetic.json"), "utf8"));
const MIN = 60 * 1000;
const AZ = (hm) => Date.parse(`2026-12-10T${hm}:00-07:00`);
const azOf = (iso) => new Date(Date.parse(iso) - 7 * 3600 * 1000).toISOString().slice(11, 16);
const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
// Provider shape: bar time in SECONDS (Polygon futures aggs), resolvedSymbol = the contract.
const providerBars = (bars, resolvedSymbol = "ESZ6") => async () => ({ resolvedSymbol, bars: bars.map((b) => ({ ...b, time: b.time / 1000 })) });

// ---------- 1. finished-bar helper ----------

test("finished bars: a bar is finished exactly at open + timeframe, not 1 ms before", () => {
  for (const [tf, ms] of Object.entries(ENGINE29_TIMEFRAME_MS)) {
    const bar = { time: 1_000_000_000_000, close: 1 };
    assert.equal(isBarFinished(bar, tf, bar.time + ms), true, `${tf} at the edge`);
    assert.equal(isBarFinished(bar, tf, bar.time + ms - 1), false, `${tf} 1 ms early`);
    assert.deepEqual(finishedBars([bar], tf, bar.time + ms - 1), []);
  }
  assert.throws(() => finishedBars([], "7m", 0), /unknown timeframe/);
});

test("finished bars: sorted, each bar time counted once, numbers coerced, bad rows dropped", () => {
  const t = AZ("07:00");
  const out = finishedBars([
    { time: t + 5 * MIN, open: "2", high: "3", low: "1", close: "2.5" },
    { time: t, open: 1, high: 2, low: 0.5, close: 1.5 },
    { time: t, open: 9, high: 9, low: 9, close: 9 }, // duplicate time: first row wins
    { time: "x", close: 1 },
    { time: t + 10 * MIN, close: null },
  ], "5m", t + 30 * MIN);
  assert.deepEqual(out.map((b) => b.time), [t, t + 5 * MIN]);
  assert.equal(out[0].close, 1.5);
  assert.deepEqual([out[1].open, out[1].high, out[1].low, out[1].close], [2, 3, 1, 2.5]);
});

test("finished bars: the v2 10m lane uses the same helper", () => {
  const bars = [0, 10, 20].map((m) => ({ time: AZ("07:00") + m * MIN, close: 100 + m }));
  const now = AZ("07:25");
  assert.deepEqual(completedTenMinuteBars(bars, now), finishedBars(bars, "10m", now));
  assert.equal(completedTenMinuteBars(bars, now).length, 2);
});

// ---------- 2. live ES 5m bars ----------

test("5m bars: one call, finished bars only, contract recorded, ms times", async () => {
  let calls = 0;
  const fetchBars = async (args) => { calls += 1; assert.deepEqual([args.symbol, args.timeframe], ["ES", "5m"]); return providerBars(CASE1.bars)(); };
  const out = await loadEs5mBars({ now: AZ("07:42"), fetchBars, anchorContract: "ESZ6" });
  assert.equal(calls, 1);
  assert.equal(out.dataCalls, 1);
  assert.equal(out.available, true);
  assert.equal(out.contract, "ESZ6");
  assert.equal(out.anchorContractMatch, true);
  assert.equal(azOf(new Date(out.bars.at(-1).time).toISOString()), "07:35", "the forming 07:40 bar is not seen");
  assert.equal(out.freshness.status, "OK");
});

test("5m bars: contract different from the anchor bars is refused", async () => {
  const out = await loadEs5mBars({ now: AZ("07:42"), fetchBars: providerBars(CASE1.bars, "ESH7"), anchorContract: "ESZ6" });
  assert.equal(out.available, false);
  assert.equal(out.reason, "ES_5M_CONTRACT_DIFFERS_FROM_ANCHOR");
  assert.deepEqual(out.bars, []);
});

test("5m bars: provider error and timeout never throw", async () => {
  const err = await loadEs5mBars({ now: AZ("07:42"), fetchBars: async () => { throw new Error("provider down"); } });
  assert.equal(err.available, false);
  assert.equal(err.reason, "ES_5M_FETCH_FAILED");
  const slow = await loadEs5mBars({ now: AZ("07:42"), fetchBars: () => new Promise(() => {}), timeoutMs: 20 });
  assert.equal(slow.reason, "ES_5M_FETCH_FAILED");
  assert.match(slow.error, /TIMEOUT/);
});

test("5m bars: old data is labelled STALE, weekend is SESSION_CLOSED", async () => {
  const stale = await loadEs5mBars({ now: AZ("09:00"), fetchBars: providerBars(CASE1.bars) });
  assert.equal(stale.freshness.status, "STALE");
  const sat = await loadEs5mBars({ now: Date.parse("2026-12-12T18:00:00Z"), fetchBars: providerBars(CASE1.bars) });
  assert.equal(sat.freshness.status, "SESSION_CLOSED");
});

// ---------- 3. Submicro levels ----------

function e22({ contract = "ESZ6", publishedAtUtc = "2026-12-10T12:00:00Z", touchedAtUtc = null, redirect = false } = {}) {
  const card = {
    degree: redirect ? "subminute" : undefined,
    activeWave: "C", direction: "UP", publishedAtUtc,
    levels: [
      { key: "c1", ratio: 1, price: 7273.25, status: touchedAtUtc ? "TOUCHED" : "OPEN", touchedAtUtc },
      { key: "c1618", ratio: 1.618, price: 7301.5, status: "OPEN" },
    ],
    ...(contract ? { contractRoll: { anchorContract: contract } } : {}),
  };
  const pack = { schema: "engine22.ownerNov29LowerDegreeResearch.v1" };
  if (redirect) { pack.submicro = { readerRedirect: "subminute" }; pack.subminute = card; }
  else pack.submicro = card;
  return { currentWavelength: { ownerNov29LowerDegree: pack } };
}

test("Submicro levels: read-only, same contract -> levels, no expectedSide", () => {
  const strat = deepFreeze(e22());
  const out = readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:42"), barsContract: "ESZ6" });
  assert.equal(out.available, true);
  assert.equal(out.levelCount, 2);
  assert.deepEqual(out.levels.map((l) => l.price), [7273.25, 7301.5]);
  assert.ok(!JSON.stringify(out).includes("expectedSide"));
  assert.ok(!/LONG|SHORT/.test(JSON.stringify(out)));
});

test("Submicro levels: refused when the card contract differs from the bars (ESZ6 -> ESH7 roll)", () => {
  const out = readSubmicroLevels({ engine22WaveStrategy: e22({ contract: "ESZ6" }), now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(out.available, false);
  assert.equal(out.reason, "LEVELS_CONTRACT_DIFFERS_FROM_BARS");
  assert.deepEqual(out.levels, []);
});

test("Submicro levels: refused when the card does not state its contract or the bars have none", () => {
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: e22({ contract: null }), now: AZ("07:42"), barsContract: "ESZ6" }).reason, "LEVELS_CONTRACT_UNKNOWN");
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: e22(), now: AZ("07:42"), barsContract: null }).reason, "BARS_CONTRACT_UNKNOWN");
});

test("Submicro levels: point in time (card published after now is not seen; later touch not counted)", () => {
  const future = readSubmicroLevels({ engine22WaveStrategy: e22({ publishedAtUtc: "2026-12-10T15:00:00Z" }), now: AZ("07:42"), barsContract: "ESZ6" });
  assert.equal(future.available, false);
  assert.equal(future.reason, "SUBMICRO_CARD_FROM_THE_FUTURE");
  const strat = e22({ touchedAtUtc: "2026-12-10T14:45:00Z" }); // 07:45 AZ
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:42"), barsContract: "ESZ6" }).levels[0].touched, false);
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:50"), barsContract: "ESZ6" }).levels[0].touched, true);
});

test("Submicro levels: follows the shared reader's Subminute redirect and its contract", () => {
  const out = readSubmicroLevels({ engine22WaveStrategy: e22({ redirect: true }), now: AZ("07:42"), barsContract: "ESZ6" });
  assert.equal(out.available, true);
  assert.equal(out.readFrom, "subminute");
  assert.equal(out.levelsContract, "ESZ6");
});

// Engine 22's owner-approved roll as published on the card (shape of applyContractRollDisplayV1, synthetic numbers).
function e22Rolled({ roll = {}, dropDisplay = false, levelOverrides = null } = {}) {
  const c = roll.coefficient === undefined ? 63.75 : roll.coefficient;
  const strat = e22({ contract: "ESZ6" });
  const card = strat.currentWavelength.ownerNov29LowerDegree.submicro;
  card.levels = (levelOverrides ?? card.levels).map((l) => (dropDisplay || typeof c !== "number" ? l : { ...l, displayPrice: Math.round((l.price + c) * 4) / 4, displayContract: "ESH7" }));
  card.contractRoll = {
    schema: "engine22.contractRoll.v1", rollId: "es-roll-esz6-esh7-202612", status: "TRANSLATED",
    fromContract: "ESZ6", toContract: "ESH7", displaySwitchStatus: "OWNER_APPROVED",
    barContract: "ESH7", anchorContract: "ESZ6", coefficient: c, coefficientStatus: "OWNER_APPROVED",
    label: "translated from ESZ6 by +63.75", displayScalars: {}, ...roll,
  };
  return strat;
}

test("Submicro levels (#865): owner-approved roll ESZ6 -> ESH7 used at price + coefficient, original price kept", () => {
  const strat = deepFreeze(e22Rolled());
  const out = readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(out.available, true);
  assert.equal(out.reason, null);
  assert.deepEqual(out.levels.map((l) => l.price), [7337, 7365.25]);
  assert.deepEqual(out.levels.map((l) => l.originalPrice), [7273.25, 7301.5]);
  assert.equal(out.levelsContract, "ESZ6");
  assert.equal(out.barsContract, "ESH7");
  assert.equal(out.priceContract, "ESH7");
  assert.equal(out.translatedFrom, "ESZ6");
  assert.equal(out.coefficient, 63.75);
  assert.equal(out.rollLabel, "translated from ESZ6 by +63.75");
  assert.equal(strat.currentWavelength.ownerNov29LowerDegree.submicro.levels[0].price, 7273.25, "Engine 22 input untouched");
  assert.ok(!JSON.stringify(out).includes("expectedSide"));
  assert.ok(!/LONG|SHORT/.test(JSON.stringify(out)));
});

test("Submicro levels (#865): roll not owner-approved is refused", () => {
  for (const roll of [{ coefficientStatus: "PENDING_OWNER" }, { displaySwitchStatus: "PENDING_OWNER" }]) {
    const out = readSubmicroLevels({ engine22WaveStrategy: e22Rolled({ roll }), now: AZ("07:42"), barsContract: "ESH7" });
    assert.equal(out.available, false);
    assert.deepEqual(out.levels, []);
  }
  // Engine 22 did not translate (status not TRANSLATED): the shared reader refuses, nothing reaches Engine 29.
  const pending = readSubmicroLevels({ engine22WaveStrategy: e22Rolled({ roll: { status: "NOT_TRANSLATED_COEFFICIENT_PENDING_OWNER" } }), now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(pending.available, false);
  // Displayed status TRANSLATED but the display switch is not approved: Engine 22's own translationApproved refuses.
  const sw = readSubmicroLevels({ engine22WaveStrategy: e22Rolled({ roll: { displaySwitchStatus: "PENDING_OWNER" } }), now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(sw.reason, "LEVELS_ROLL_NOT_OWNER_APPROVED");
});

test("Submicro levels (#865): roll from/to that do not match the levels and bars contracts is refused", () => {
  // Bars not on the roll's toContract.
  const bars = readSubmicroLevels({ engine22WaveStrategy: e22Rolled(), now: AZ("07:42"), barsContract: "ESM7" });
  assert.equal(bars.available, false);
  assert.equal(bars.reason, "LEVELS_ROLL_CONTRACTS_DO_NOT_MATCH");
  // Bars still on the levels' contract while Engine 22 says translated: translated prices are not used.
  const old = readSubmicroLevels({ engine22WaveStrategy: e22Rolled(), now: AZ("07:42"), barsContract: "ESZ6" });
  assert.equal(old.available, false);
  assert.equal(old.reason, "LEVELS_ROLL_CONTRACTS_DO_NOT_MATCH");
  // Roll toContract other than the bars (Engine 22 itself sees ESM7 bars).
  const to = readSubmicroLevels({ engine22WaveStrategy: e22Rolled({ roll: { toContract: "ESM7", barContract: "ESM7" } }), now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(to.available, false);
  assert.equal(to.reason, "LEVELS_ROLL_CONTRACTS_DO_NOT_MATCH");
});

test("Submicro levels (#865): missing coefficient or missing translated prices are refused", () => {
  for (const coefficient of [null, "x", 63.7]) {
    const out = readSubmicroLevels({ engine22WaveStrategy: e22Rolled({ roll: { coefficient } }), now: AZ("07:42"), barsContract: "ESH7" });
    assert.equal(out.available, false, `coefficient ${coefficient}`);
    assert.deepEqual(out.levels, []);
  }
  const noDisplay = readSubmicroLevels({ engine22WaveStrategy: e22Rolled({ dropDisplay: true }), now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(noDisplay.available, false);
});

test("Submicro levels (#865): a translated price that is not price + coefficient is refused", () => {
  const strat = e22Rolled();
  strat.currentWavelength.ownerNov29LowerDegree.submicro.levels[1].displayPrice = 7400;
  const out = readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:42"), barsContract: "ESH7" });
  assert.equal(out.available, false);
  assert.equal(out.reason, "LEVELS_ROLL_TRANSLATION_INCOMPLETE");
});

test("Submicro levels (#865): roll keeps point in time (card from the future not seen; later touch not counted)", () => {
  const future = e22Rolled();
  future.currentWavelength.ownerNov29LowerDegree.submicro.publishedAtUtc = "2026-12-10T15:00:00Z";
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: future, now: AZ("07:42"), barsContract: "ESH7" }).reason, "SUBMICRO_CARD_FROM_THE_FUTURE");
  const strat = e22Rolled();
  const lv = strat.currentWavelength.ownerNov29LowerDegree.submicro.levels[0];
  Object.assign(lv, { status: "TOUCHED", touchedAtUtc: "2026-12-10T14:45:00Z" }); // 07:45 AZ
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:42"), barsContract: "ESH7" }).levels[0].touched, false);
  assert.equal(readSubmicroLevels({ engine22WaveStrategy: strat, now: AZ("07:50"), barsContract: "ESH7" }).levels[0].touched, true);
});

test("Submicro levels (#865): same contract output unchanged (no roll fields)", () => {
  const out = readSubmicroLevels({ engine22WaveStrategy: e22(), now: AZ("07:42"), barsContract: "ESZ6" });
  assert.equal(out.available, true);
  for (const k of ["translatedFrom", "coefficient", "rollLabel", "priceContract"]) assert.ok(!(k in out), k);
  assert.ok(out.levels.every((l) => !("originalPrice" in l)));
});

// ---------- 4. recent levels (Case #1 synthetic fixture) ----------

test("recent levels: pre-market low is point in time (7186 before the sweep, 7180 after)", () => {
  const before = buildRecentLevels({ bars5m: CASE1.bars, now: AZ("07:15") });
  assert.equal(before.preMarket.low, 7186);
  assert.equal(azOf(before.preMarket.lowAt), "06:10");
  assert.equal(before.preMarket.final, false);
  const after = buildRecentLevels({ bars5m: CASE1.bars, now: AZ("07:20") });
  assert.equal(after.preMarket.low, 7180);
  assert.equal(azOf(after.preMarket.lowAt), "07:15");
  // Future bars passed in change nothing (no lookahead).
  const sliced = CASE1.bars.filter((b) => b.time + 5 * MIN <= AZ("07:15"));
  assert.deepEqual(buildRecentLevels({ bars5m: sliced, now: AZ("07:15") }), before);
});

test("recent levels: pre-market is final from 09:30 ET; session high/low keep going", () => {
  const out = buildRecentLevels({ bars5m: CASE1.bars, now: AZ("08:30") });
  assert.equal(out.preMarket.final, true);
  assert.equal(out.preMarket.low, 7180);
  assert.equal(out.session.high, 7273.75);
  assert.equal(out.session.low, 7143.5);
  assert.equal(out.sessionStart, "2026-12-09T23:00:00.000Z"); // 18:00 ET Dec 9
});

test("recent levels: a 5m swing high is confirmed only after the next bars finish", () => {
  const at = (hm) => buildRecentLevels({ bars5m: CASE1.bars, now: AZ(hm) });
  assert.ok(!at("07:50").swingHighs.some((s) => s.price === 7273.75), "07:40 high not yet confirmed at 07:50");
  const later = at("07:55");
  assert.deepEqual(later.swingHighs.at(-1), { price: 7273.75, at: later.swingHighs.at(-1).at });
  assert.equal(azOf(later.swingHighs.at(-1).at), "07:40");
  assert.ok(at("07:30").swingLows.some((s) => s.price === 7180), "the sweep low is a confirmed swing low by 07:30");
});

test("recent levels: Globex session starts at the most recent 18:00 ET", () => {
  assert.equal(globexSessionStartMs(Date.parse("2026-12-10T22:59:00Z")), Date.parse("2026-12-09T23:00:00Z"));
  assert.equal(globexSessionStartMs(Date.parse("2026-12-10T23:00:00Z")), Date.parse("2026-12-10T23:00:00Z"));
  assert.equal(globexSessionStartMs(Date.parse("2026-12-14T15:00:00Z")), Date.parse("2026-12-13T23:00:00Z"), "Monday -> Sunday open");
});

// ---------- 5. zone gate ----------

const loc = (over = {}) => ({
  engine: "engine26.location.v3", alarm: true, state: "IN_TRADE_ZONE", priceAsOf: "2026-12-10T14:40:00Z", contract: "ESZ6",
  zones: [{ id: "Z1", lo: 7250, hi: 7290, mid: 7270, midline: 7270, state: "IN_TRADE_ZONE" }], ...over,
});

test("zone gate: reads Engine 26 alarm, edges and midline (read-only)", () => {
  const g = readZoneGate({ engine26Location: deepFreeze(loc()), now: AZ("07:42"), barsContract: "ESZ6" });
  assert.equal(g.available, true);
  assert.equal(g.inZone, true);
  assert.deepEqual(g.zones, [{ id: "Z1", state: "IN_TRADE_ZONE", low: 7250, high: 7290, midline: 7270 }]);
  assert.equal(readZoneGate({ engine26Location: loc({ alarm: false, zones: [] }), now: AZ("07:42"), barsContract: "ESZ6" }).inZone, false);
});

test("zone gate: future, stale, other contract or missing -> no answer", () => {
  const r = (l, now = AZ("07:42"), c = "ESZ6") => readZoneGate({ engine26Location: l, now, barsContract: c });
  assert.equal(r(loc({ priceAsOf: "2026-12-10T14:50:00Z" })).reason, "ENGINE26_LOCATION_FROM_THE_FUTURE");
  const stale = r(loc(), AZ("08:00"));
  assert.equal(stale.reason, "ENGINE26_LOCATION_STALE");
  assert.equal(stale.inZone, null);
  assert.equal(r(loc(), AZ("07:42"), "ESH7").reason, "ZONE_CONTRACT_DIFFERS_FROM_BARS");
  assert.equal(r(null).reason, "ENGINE26_LOCATION_V3_NOT_IN_SNAPSHOT");
});

// ---------- 6. foundations summary ----------

const snapshot = (now = "2026-12-10T14:41:00Z") => ({ now, strategies: { "intraday_scalp@10m": { engine22WaveStrategy: e22(), engine26Location: loc() } } });

test("foundations: summary only (counts, freshness, zone gate), no bars, no level prices, evidence words only", async () => {
  const out = await buildEngine29FoundationsV2({ now: AZ("07:42"), anchorContract: "ESZ6", fetchBars: providerBars(CASE1.bars), readSnapshot: () => snapshot() });
  assert.equal(out.schema, ENGINE29_V2_FOUNDATIONS_SCHEMA);
  assert.equal(out.shadowOnly, true);
  assert.equal(out.dataCalls, 1);
  assert.equal(out.es5m.finishedBarCount, 32);
  assert.equal(out.submicroLevels.levelCount, 2);
  assert.equal(out.recentLevels.available, true);
  assert.equal(out.zoneGate.inZone, true);
  assert.equal(out.strategySnapshot.status, "OK");
  const json = JSON.stringify(out);
  assert.ok(!json.includes("7301.5") && !json.includes('"bars"'), "no level prices or bar arrays published");
  assert.ok(!/\b(BUY|SELL|LONG|SHORT|GO)\b/i.test(json), "no trading words");
});

test("foundations (#865): ESH7 bars + owner-approved roll -> Submicro levels available, roll labelled, no prices", async () => {
  const snap = { now: "2026-12-10T14:41:00Z", strategies: { "intraday_scalp@10m": { engine22WaveStrategy: e22Rolled(), engine26Location: loc() } } };
  const out = await buildEngine29FoundationsV2({ now: AZ("07:42"), fetchBars: providerBars(CASE1.bars, "ESH7"), readSnapshot: () => snap });
  assert.equal(out.es5m.contract, "ESH7");
  assert.equal(out.submicroLevels.available, true);
  assert.equal(out.submicroLevels.levelCount, 2);
  assert.equal(out.submicroLevels.levelsContract, "ESZ6");
  assert.equal(out.submicroLevels.priceContract, "ESH7");
  assert.equal(out.submicroLevels.translatedFrom, "ESZ6");
  assert.equal(out.submicroLevels.coefficient, 63.75);
  assert.equal(out.submicroLevels.rollLabel, "translated from ESZ6 by +63.75");
  const json = JSON.stringify(out);
  assert.ok(!json.includes("7365.25") && !json.includes("7301.5"), "no level prices published");
  assert.ok(!/\b(BUY|SELL|LONG|SHORT|GO)\b/i.test(json), "no trading words");
});

test("foundations: snapshot from the future, unreadable or missing is labelled, never used", async () => {
  const args = { now: AZ("07:42"), fetchBars: providerBars(CASE1.bars) };
  const fut = await buildEngine29FoundationsV2({ ...args, readSnapshot: () => snapshot("2026-12-10T15:00:00Z") });
  assert.equal(fut.strategySnapshot.reason, "SNAPSHOT_FROM_THE_FUTURE");
  assert.equal(fut.submicroLevels.available, false);
  assert.equal(fut.zoneGate.available, false);
  const bad = await buildEngine29FoundationsV2({ ...args, readSnapshot: () => { throw new Error("bad json"); } });
  assert.equal(bad.strategySnapshot.reason, "SNAPSHOT_READ_ERROR");
  const none = await buildEngine29FoundationsV2({ ...args, readSnapshot: () => null });
  assert.equal(none.strategySnapshot.reason, "SNAPSHOT_NOT_FOUND");
  assert.equal(none.es5m.available, true, "5m bars do not depend on the snapshot");
});

// ---------- 7. lane isolation in the Engine 29 build ----------

const NOW = Date.parse("2026-12-08T15:00:00Z");
const buildArgs = (deps) => ({
  now: NOW,
  marketDataBundle: { symbols: {}, summary: {} },
  structureBundle: { symbols: {} },
  groupBundle: { groups: {}, summary: {} },
  moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false } },
  engine25Participation: { available: false },
  deps: {
    buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
    buildSqueezeV2Observation: async () => ({ available: false }),
    readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }), // #833: no network
    ...deps,
  },
});

// Synthetic inputs (no network): Case #1 5m bars, no strategy snapshot.
const stubInputs = (args = {}) => loadEngine29FoundationInputs({ now: NOW, fetchBars: providerBars(CASE1.bars), readSnapshot: () => null, ...args });

test("lane isolation: a throwing foundations lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs({ loadFoundationInputsV2: (a) => stubInputs(a) }));
  assert.equal(healthy.marketCharacter.vnext.foundations.schema, ENGINE29_V2_FOUNDATIONS_SCHEMA);
  const broken = await buildEngine29CrossMarketStress(buildArgs({ loadFoundationInputsV2: async () => { throw new Error("5m feed down"); } }));
  assert.equal(broken.marketCharacter.vnext.foundations.available, false);
  assert.equal(broken.marketCharacter.vnext.foundations.unavailableReason, "LANE_BUILD_ERROR");
  assert.equal(broken.marketCharacter.vnext.foundations.lane, "vnextFoundations");
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  // Wall-clock build stamps (generatedAt) differ between any two builds; everything else must match.
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, foundations: null, cards: null } } }),
    (k, v) => (k === "generatedAt" ? null : v));
  // vnext.cards (shadow) read the foundations' 5m bars, so they may differ too (#825).
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext.foundations / vnext.cards is identical");
});

test("lane isolation: the lane gets the anchor contract and publishes under vnext.foundations only", async () => {
  let seen = null;
  let inputs = null;
  const out = await buildEngine29CrossMarketStress(buildArgs({ loadFoundationInputsV2: async (a) => { seen = a; inputs = await stubInputs(a); return inputs; } }));
  assert.equal(seen.now, NOW);
  assert.equal(seen.anchorContract, null, "no ES anchor built in this test path");
  assert.deepEqual(out.marketCharacter.vnext.foundations, summarizeEngine29Foundations(inputs), "published = the summary of the same inputs");
  assert.ok(!JSON.stringify(out.marketCharacter.vnext.foundations).includes('"bars"'), "no bars published");
  assert.ok(!("foundations" in buildEngine29DownstreamContext(out)));
});

// ---------- 8. Case #1 synthetic fixture shape ----------

test("Case #1 fixture: synthetic, continuous finished 5m bars 05:00-08:25 AZ", () => {
  assert.match(CASE1.note, /Synthetic data only/);
  assert.equal(CASE1.timeframe, "5m");
  const t = CASE1.bars.map((b) => b.time);
  assert.equal(t[0], AZ("05:00"));
  assert.equal(t.at(-1), AZ("08:25"));
  assert.ok(t.every((x, i) => i === 0 || x - t[i - 1] === 5 * MIN));
  for (const b of CASE1.bars) assert.ok(b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close));
});

test("Case #1 fixture: sweep of the pre-market low, 5m close back above at 07:20", () => {
  const bar = (hm) => CASE1.bars.find((b) => b.time === AZ(hm));
  const preLow = Math.min(...CASE1.bars.filter((b) => b.time < AZ("07:15")).map((b) => b.low));
  assert.equal(preLow, CASE1.landmarks.preMarketLow.price);
  assert.equal(bar("07:15").low, 7180);
  assert.ok(bar("07:15").low < preLow);
  assert.ok(bar("07:20").close > preLow);
});

test("Case #1 fixture: squeeze into the level, 0.5 pt poke, 5m close back below, lower highs, breakdown", () => {
  const bar = (hm) => CASE1.bars.find((b) => b.time === AZ(hm));
  const level = CASE1.landmarks.pokedLevel.price;
  assert.equal(bar("07:40").high - 7180, 93.75, "squeeze about +94 from the sweep low");
  assert.equal(bar("07:40").high - level, 0.5);
  assert.ok(bar("07:40").close < level, "closed back below the level");
  assert.ok(bar("07:45").high < bar("07:40").high && bar("07:50").high < bar("07:45").high && bar("07:55").high < bar("07:50").high);
  assert.equal(bar("08:00").close - bar("08:00").open, -36);
  assert.equal(bar("08:25").close, 7144);
});
