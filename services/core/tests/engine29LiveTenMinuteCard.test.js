// Engine 29 Live 10m Read card (#844), SHADOW ONLY. Synthetic data only.

import assert from "node:assert/strict";
import test from "node:test";

import {
  buildEngine29LiveTenMinuteCard, ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA, LIVE_TEN_MINUTE_CARD_STATES as C,
} from "../logic/engine29/v2/buildLiveTenMinuteCard.js";
import { buildEngine29LiveTenMinuteV2, ENGINE29_V2_LIVE_SCHEMA, ENGINE29_V2_LIVE_STATES as S } from "../logic/engine29/v2/buildLiveTenMinuteV2.js";
import * as moved from "../logic/engine29/v2/tenMinuteStructure.js";
import * as legacy from "../logic/engine29/tacticalCharacter/buildSqueezeTransitionMonitor.js";
import { unavailableLane } from "../logic/engine29/laneIsolation.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";

const MIN = 60 * 1000;
const T0 = Date.parse("2026-12-08T15:00:00Z"); // Tuesday, Globex open
const open = () => true;

function series(closes, { forming = null } = {}) {
  const bars = closes.map((c, i) => ({ time: T0 + i * 10 * MIN, open: c, high: c + 0.5, low: c - 0.5, close: c }));
  if (forming !== null) bars.push({ time: T0 + closes.length * 10 * MIN, open: forming, high: forming, low: forming, close: forming });
  return { bars, now: T0 + closes.length * 10 * MIN + 3 * MIN };
}
// #931: 14 bars, so the impulse check has 2 h of finished 10m candles before the newest.
const RISING = [7000, 7004, 7008, 7012, 7016, 7020, 7024, 7028, 7032, 7036, 7040, 7044, 7048, 7052];
const card = (closes, { activeMove = { state: "UP", stale: false }, forming = null, nowShift = 0, sessionOpen = open } = {}) => {
  const { bars, now } = series(closes, { forming });
  const read = buildEngine29LiveTenMinuteV2({ esBars: bars, now: now + nowShift });
  return buildEngine29LiveTenMinuteCard({ read, activeMove, now: now + nowShift, sessionOpen, bars10m: bars });
};

test("card: impulse / holding / pullback from the v2 read on finished 10m bars", () => {
  const up = card(RISING);
  assert.equal(up.schema, ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA);
  assert.equal(up.shadowOnly, true);
  assert.deepEqual([up.readState, up.state, up.direction], [S.UP_IMPULSE, C.IMPULSE, "UP"]);
  assert.equal(up.lastFinished10mBarTime, new Date(T0 + 13 * 10 * MIN).toISOString());
  assert.equal(up.stale, false);

  const hold = card([...RISING, 7052.5]);
  assert.deepEqual([hold.readState, hold.state, hold.direction], [S.UP_HOLDING, C.HOLDING, "UP"]);

  const pb = card([...RISING, 7049]);
  assert.deepEqual([pb.readState, pb.state, pb.direction], [S.PULLBACK_IN_UP, C.PULLBACK, "UP"]);

  const down = card(RISING.map((c) => 14000 - c), { activeMove: { state: "DOWN" } });
  assert.deepEqual([down.state, down.direction, down.relationToActiveMove], [C.IMPULSE, "DOWN", "WITH_ACTIVE_MOVE"]);
  const bounce = card([...RISING, 7049].map((c) => 14000 - c));
  assert.deepEqual([bounce.readState, bounce.state, bounce.direction], [S.BOUNCE_IN_DOWN, C.PULLBACK, "DOWN"]);
});

test("card: no move and consolidating", () => {
  const flat = card([7000, 7000.5, 7000.25, 7000.5]);
  assert.equal(flat.state, C.NO_MOVE);
  assert.equal(flat.direction, null);
  assert.equal(flat.relationToActiveMove, "NO_LIVE_DIRECTION");
  const tight = card([7000, 7000.5, 7000.25, 7000.5, 7000.25, 7000.5, 7000.25, 7000.5]);
  assert.equal(tight.state, C.CONSOLIDATING);
  assert.equal(tight.consolidation.active, true);
});

test("card: every v2 read state maps to one card state", () => {
  const want = {
    // #931: a read impulse with no 10m bars to prove it (size + break) reads HOLDING
    UNAVAILABLE: C.UNAVAILABLE, NO_MATERIAL_MOVE: C.NO_MOVE, UP_IMPULSE: C.HOLDING, DOWN_IMPULSE: C.HOLDING,
    UP_HOLDING: C.HOLDING, DOWN_HOLDING: C.HOLDING, PULLBACK_IN_UP: C.PULLBACK, BOUNCE_IN_DOWN: C.PULLBACK, CONSOLIDATING: C.CONSOLIDATING,
  };
  assert.deepEqual(Object.keys(want).sort(), Object.keys(S).sort());
  for (const [state, expected] of Object.entries(want)) {
    const c = buildEngine29LiveTenMinuteCard({ read: { schema: ENGINE29_V2_LIVE_SCHEMA, state, direction: "UP" }, now: T0, sessionOpen: open });
    assert.equal(c.state, expected, state);
  }
  const odd = buildEngine29LiveTenMinuteCard({ read: { schema: ENGINE29_V2_LIVE_SCHEMA, state: "SOMETHING_NEW" }, now: T0 });
  assert.deepEqual([odd.state, odd.unavailableReason, odd.direction], [C.UNAVAILABLE, "UNKNOWN_READ_STATE", null]);
});

test("card: relation to the Active Move card", () => {
  assert.equal(card(RISING).relationToActiveMove, "WITH_ACTIVE_MOVE");
  assert.equal(card(RISING, { activeMove: { state: "DOWN" } }).relationToActiveMove, "AGAINST_ACTIVE_MOVE");
  assert.equal(card(RISING, { activeMove: { state: "NONE" } }).relationToActiveMove, "NO_ACTIVE_MOVE");
  assert.equal(card(RISING, { activeMove: null }).relationToActiveMove, "ACTIVE_MOVE_UNAVAILABLE");
  const broken = card(RISING, { activeMove: unavailableLane("vnextActiveMove", new Error("x")) });
  assert.equal(broken.relationToActiveMove, "ACTIVE_MOVE_UNAVAILABLE");
  assert.deepEqual(broken.activeMove, { state: null, stale: null });
  assert.deepEqual(card(RISING, { activeMove: { state: "UP", stale: true } }).activeMove, { state: "UP", stale: true });
});

test("card: finished bars only; a forming bar never changes it", () => {
  const a = card(RISING);
  const b = card(RISING, { forming: 6900 });
  assert.deepEqual({ ...b, evaluatedAt: null }, { ...a, evaluatedAt: null });
});

test("card: stale data is labelled, never shown as new", () => {
  const fresh = card(RISING);
  assert.equal(fresh.freshness.missingSessionBars, 0);
  assert.equal(fresh.freshness.ageMs, 3 * MIN);
  const oneMissing = card(RISING, { nowShift: 10 * MIN });
  assert.equal(oneMissing.stale, false);
  const late = card(RISING, { nowShift: 30 * MIN });
  assert.equal(late.stale, true);
  assert.equal(late.staleReason, "FINISHED_10M_BARS_MISSING");
  assert.equal(late.lastFinished10mBarTime, fresh.lastFinished10mBarTime, "still the same last finished bar");
  const closed = card(RISING, { nowShift: 30 * MIN, sessionOpen: () => false });
  assert.equal(closed.stale, false, "bars that could not finish outside Globex are not missing");
});

test("card: read lane error or missing read -> UNAVAILABLE, labelled", () => {
  const e = buildEngine29LiveTenMinuteCard({ read: unavailableLane("vnextLiveTenMinute", new Error("x")), now: T0 });
  assert.deepEqual([e.state, e.unavailableReason, e.stale, e.staleReason], [C.UNAVAILABLE, "LIVE_10M_READ_UNAVAILABLE", true, "NO_FINISHED_10M_BARS"]);
  assert.equal(buildEngine29LiveTenMinuteCard({ now: T0 }).unavailableReason, "NO_LIVE_10M_READ");
  const few = card([7000, 7001]);
  assert.deepEqual([few.state, few.unavailableReason], [C.UNAVAILABLE, "INSUFFICIENT_COMPLETED_10M_BARS"]);
});

test("card: flow hook is NOT_AVAILABLE; no tiles, credit, financials, why text or trade words", () => {
  const c = card(RISING);
  assert.equal(c.flow.status, "NOT_AVAILABLE");
  const keys = JSON.stringify(Object.keys(c)).toLowerCase();
  for (const k of ["tiles", "credit", "financial", "why", "display", "headline"]) assert.ok(!keys.includes(k), k);
  const text = JSON.stringify(c);
  for (const w of [/\bBUY\b/i, /\bSELL\b/i, /\bLONG\b/i, /\bSHORT\b/i, /\bGO\b/, /vote/i]) assert.ok(!w.test(text), String(w));
});

test("moved detectors: legacy file re-exports the same functions", () => {
  assert.equal(legacy.detectConsolidation, moved.detectConsolidation);
  assert.equal(legacy.detectRecentImpulseContext, moved.detectRecentImpulseContext);
  for (const k of Object.keys(moved.TEN_MINUTE_CONSOLIDATION_STATES)) {
    assert.equal(moved.TEN_MINUTE_CONSOLIDATION_STATES[k], legacy.ENGINE29_SQUEEZE_MONITOR_STATES[k]);
  }
});

// ---------- lane isolation ----------

const NOW = Date.parse("2026-12-10T15:03:00Z");
const buildArgs = (deps = {}) => ({
  now: NOW,
  marketDataBundle: { symbols: {}, summary: {} },
  structureBundle: { symbols: {} },
  groupBundle: { groups: {}, summary: {} },
  moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false, reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" } },
  engine25Participation: { available: false },
  deps: {
    buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
    buildSqueezeV2Observation: async () => ({ available: false }),
    readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }),
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: [] }), readSnapshot: () => null }),
    ...deps,
  },
});

test("lane isolation: a throwing Live 10m card lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildLiveTenMinuteCardV2: () => { throw new Error("boom"); } }));
  const ok = healthy.marketCharacter.vnext.cards.liveTenMinute;
  assert.equal(ok.schema, ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA);
  assert.equal(ok.state, C.UNAVAILABLE);
  assert.equal(ok.relationToActiveMove, "NO_ACTIVE_MOVE");
  const card = broken.marketCharacter.vnext.cards.liveTenMinute;
  assert.equal(card.unavailableReason, "LANE_BUILD_ERROR");
  assert.equal(card.lane, "vnextLiveTenMinuteCard");
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, cards: { ...o.marketCharacter.vnext.cards, liveTenMinute: null } } } }),
    (k, v) => (k === "generatedAt" || k === "evaluatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside the card is identical");
});

// ---------- #931: IMPULSE needs a real move ----------

test("#931 impulse: a small 10m move inside the last hour is HOLDING, not IMPULSE", async () => {
  const { liveTenMinuteImpulseCheck, IMPULSE_TYPICAL_MULT, IMPULSE_TYPICAL_BARS, IMPULSE_BREAK_BARS } = await import("../logic/engine29/v2/buildLiveTenMinuteCard.js");
  assert.deepEqual([IMPULSE_TYPICAL_MULT, IMPULSE_TYPICAL_BARS, IMPULSE_BREAK_BARS], [1.0, 12, 6]);
  // Dec 16 11:00-11:10 AZ shape (synthetic): a box 6,988-7,011 with ~10-pt 10m candles, then a
  // 6-pt dip that stays inside the box. The v2 read says DOWN_IMPULSE; the card must not.
  const closes = [7000, 7008, 6996, 7006, 6992, 7004, 6994, 7008, 6996, 7002, 6994, 7000, 6998, 6992];
  const bars = closes.map((c, i) => ({ time: T0 + i * 10 * MIN, open: c, high: c + 5, low: c - 5, close: c }));
  const now = T0 + closes.length * 10 * MIN + 3 * MIN;
  const read = { schema: ENGINE29_V2_LIVE_SCHEMA, state: S.DOWN_IMPULSE, direction: "DOWN", latestCompletedBarTime: new Date(bars.at(-1).time).toISOString() };
  const c = buildEngine29LiveTenMinuteCard({ read, activeMove: { state: "NONE" }, now, sessionOpen: open, bars10m: bars });
  assert.deepEqual([c.readState, c.state, c.direction], [S.DOWN_IMPULSE, C.HOLDING, "DOWN"]);
  assert.equal(c.impulseCheck.passed, false);
  assert.equal(c.impulseCheck.reason, "MOVE_SMALLER_THAN_TYPICAL_10M");
  assert.deepEqual([c.impulseCheck.movePts, c.impulseCheck.typical10mRangePts], [6, 10]);
  // big enough but no break of the last hour's low -> still HOLDING
  const big = [...closes.slice(0, -1), 6986];
  const bb = big.map((x, i) => ({ time: T0 + i * 10 * MIN, open: x, high: x + 5, low: x - 5, close: x }));
  bb[bb.length - 2] = { ...bb[bb.length - 2], low: 6980 }; // the last hour already went lower
  const noBreak = liveTenMinuteImpulseCheck({ direction: "DOWN", bars10m: bb, latestBarTime: new Date(bb.at(-1).time).toISOString(), now });
  assert.deepEqual([noBreak.passed, noBreak.reason, noBreak.breakLevel], [false, "NO_BREAK_OF_LAST_HOUR", 6980]);
  // big enough and closes under the last hour's low -> IMPULSE
  const real = [...closes.slice(0, -1), 6975];
  const rb = real.map((x, i) => ({ time: T0 + i * 10 * MIN, open: x, high: x + 5, low: x - 5, close: x }));
  const ok = buildEngine29LiveTenMinuteCard({ read, activeMove: { state: "DOWN" }, now, sessionOpen: open, bars10m: rb });
  assert.deepEqual([ok.state, ok.impulseCheck.passed, ok.impulseCheck.reason], [C.IMPULSE, true, "REAL_MOVE"]);
  // never a forming bar: a forming bar after the read's newest bar is ignored
  const withForming = [...rb, { time: now - 3 * MIN, open: 6900, high: 6900, low: 6800, close: 6800 }];
  const f = buildEngine29LiveTenMinuteCard({ read, activeMove: { state: "DOWN" }, now, sessionOpen: open, bars10m: withForming });
  assert.equal(f.impulseCheck.barTime, new Date(rb.at(-1).time).toISOString());
  // fewer than 2 h of finished 10m candles before the newest = not proven = HOLDING
  const short = buildEngine29LiveTenMinuteCard({ read, now, sessionOpen: open, bars10m: rb.slice(-6) });
  assert.deepEqual([short.state, short.impulseCheck.reason], [C.HOLDING, "NOT_ENOUGH_10M_BARS"]);
});
