// Engine 29 #913 — shared range detector, Active Move phase, Live 10m RANGE,
// Engine 4 feed. SHADOW ONLY. Synthetic bars only (shapes copy the Dec 16 2026
// overnight box and the Dec 15 fade; no real market data).
import assert from "node:assert/strict";
import test from "node:test";

import {
  detectEngine29Range,
  insideRange,
  RANGE_STATES,
  RANGE_REASONS,
  RANGE_MAX_WIDTH_MULT,
  RANGE_MIN_BARS,
  ENGINE29_V2_RANGE_SCHEMA,
} from "../logic/engine29/v2/rangeDetector.js";
import {
  resolveEngine29EsActiveMove,
  activeMoveMemoryFromCard,
  ACTIVE_MOVE_PHASES as P,
  ACTIVE_MOVE_STALL_BARS,
  ACTIVE_MOVE_FADE_GIVEBACK_FRAC,
} from "../logic/engine29/v2/buildEsActiveMove.js";
import { buildEngine29LiveTenMinuteCard, LIVE_TEN_MINUTE_CARD_STATES as C } from "../logic/engine29/v2/buildLiveTenMinuteCard.js";
import { ENGINE29_V2_LIVE_SCHEMA } from "../logic/engine29/v2/buildLiveTenMinuteV2.js";
import { buildEngine29ForEngine4Latest } from "../logic/engine29/forEngine4/buildEngine29ForEngine4.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";

const MIN = 60 * 1000;
const B30 = 30 * MIN;
const B5 = 5 * MIN;
const T0 = Date.parse("2026-12-15T18:00:00Z"); // synthetic clock, open times
const always = () => true;
const bar = (time, low, high, open = (low + high) / 2, close = (low + high) / 2) => ({ time, open, high, low, close });

// 30 "trend" bars of 10-pt range climbing 4 pts a bar (typical range 10),
// then a box 7000-7016 touched on both sides several times.
function trendThenBox({ boxBars = 10 } = {}) {
  const out = [];
  let p = 6880;
  for (let i = 0; i < 30; i += 1) { out.push(bar(T0 + i * B30, p, p + 10, p + 1, p + 9)); p += 4; }
  const box = [[7000, 7008], [7006, 7016], [7001, 7009], [7008, 7016], [7000, 7007], [7005, 7015], [7002, 7010], [7008, 7016], [7000, 7006], [7004, 7014], [7001, 7009], [7007, 7016]];
  for (let i = 0; i < boxBars; i += 1) {
    const [l, h] = box[i % box.length];
    out.push(bar(T0 + (30 + i) * B30, l, h, l + 1, h - 1));
  }
  return out;
}
const nowAfter = (bars, extra = 3 * MIN) => bars.at(-1).time + B30 + extra;

// ---------- range detector ----------

test("range: a box touched on both sides for >= RANGE_MIN_BARS finished 30m bars reads RANGING", () => {
  const bars = trendThenBox();
  const r = detectEngine29Range({ bars30m: bars, contract: "ESH7", now: nowAfter(bars) });
  assert.equal(r.schema, ENGINE29_V2_RANGE_SCHEMA);
  assert.equal(r.state, RANGE_STATES.RANGING);
  assert.equal(r.reason, RANGE_REASONS.BOX_HELD);
  assert.equal(r.low, 7000);
  assert.equal(r.high, 7016);
  assert.ok(r.bars >= RANGE_MIN_BARS);
  assert.ok(Date.parse(r.since) <= T0 + 30 * B30, "box starts at or before the first box bar");
  assert.ok(r.window.width <= RANGE_MAX_WIDTH_MULT * r.typical30mRange);
  assert.ok(insideRange(r, 7008));
  assert.ok(!insideRange(r, 7020));
});

test("range: fewer than RANGE_MIN_BARS box bars = TRENDING (BOX_TOO_SHORT)", () => {
  const bars = trendThenBox({ boxBars: RANGE_MIN_BARS - 3 });
  const r = detectEngine29Range({ bars30m: bars, contract: "ESH7", now: nowAfter(bars) });
  assert.equal(r.state, RANGE_STATES.TRENDING);
  assert.equal(r.high, null);
  assert.equal(r.low, null);
});

test("range: a slow grind inside the width limit is one-sided, not a range", () => {
  const bars = [];
  let p = 7000;
  for (let i = 0; i < 40; i += 1) { bars.push(bar(T0 + i * B30, p, p + 10, p + 1, p + 9)); p += i < 30 ? 0.5 : 2; }
  const r = detectEngine29Range({ bars30m: bars, contract: "ESH7", now: nowAfter(bars) });
  assert.notEqual(r.state, RANGE_STATES.RANGING);
});

test("range: not enough finished 30m bars = UNAVAILABLE", () => {
  const bars = trendThenBox().slice(0, 5);
  const r = detectEngine29Range({ bars30m: bars, now: nowAfter(bars) });
  assert.equal(r.state, RANGE_STATES.UNAVAILABLE);
  assert.equal(r.reason, RANGE_REASONS.NOT_ENOUGH_30M_BARS);
});

test("range: a finished 5m close outside the box after the last 30m bar ends it; a poke that closes inside does not", () => {
  const bars = trendThenBox();
  const from = bars.at(-1).time + B30;
  const poke = { available: true, contract: "ESH7", bars: [bar(from, 7010, 7019, 7012, 7015)] }; // high past 7016, close inside
  const out = { available: true, contract: "ESH7", bars: [bar(from, 7010, 7019, 7012, 7015), bar(from + B5, 7014, 7020, 7015, 7018)] };
  const now = from + 2 * B5 + MIN;
  assert.equal(detectEngine29Range({ bars30m: bars, bars5m: poke, contract: "ESH7", now }).state, RANGE_STATES.RANGING);
  const r = detectEngine29Range({ bars30m: bars, bars5m: out, contract: "ESH7", now });
  assert.equal(r.state, RANGE_STATES.TRENDING);
  assert.equal(r.reason, RANGE_REASONS.CLOSED_OUTSIDE_BOX_5M);
  assert.equal(r.fiveMinute.closedOutside.side, "ABOVE");
  // 5m bars of another contract are never used
  const other = detectEngine29Range({ bars30m: bars, bars5m: { ...out, contract: "ESZ6" }, contract: "ESH7", now });
  assert.equal(other.state, RANGE_STATES.RANGING);
  assert.equal(other.fiveMinute.reason, "ES_5M_CONTRACT_DIFFERS_FROM_30M");
});

test("range: no lookahead — a forming 30m / 5m bar is never used", () => {
  const bars = trendThenBox();
  const from = bars.at(-1).time + B30;
  const forming30 = bar(from, 6900, 7100);
  const forming5 = { available: true, contract: "ESH7", bars: [bar(from, 7010, 7040, 7012, 7035)] };
  const now = from + 4 * MIN; // both still forming
  const a = detectEngine29Range({ bars30m: bars, contract: "ESH7", now });
  const b = detectEngine29Range({ bars30m: [...bars, forming30], bars5m: forming5, contract: "ESH7", now });
  assert.equal(b.state, RANGE_STATES.RANGING);
  assert.deepEqual({ ...b, fiveMinute: null }, { ...a, fiveMinute: null });
});

// ---------- Active Move phase ----------

// Hand-made live Parent (the 30m rule itself is tested elsewhere): an UP move
// established at bar `est`, start = close of the bar 4 bars before (BARS_BACK).
function upParent(bars, est) {
  const anchor = bars[est - 4];
  return {
    parent: { active: true, direction: "UP", establishedBarTime: bars[est].time, establishedAt: new Date(bars[est].time + B30).toISOString(), latestTime: bars.at(-1).time, latestClose: bars.at(-1).close, reason: "PARENT_CONTINUED_BY_QUALIFIED_30M_MOVE" },
    candidate: { active: true, direction: "UP", latestTime: bars[est].time, anchorTime: anchor.time, anchorClose: anchor.close },
  };
}

test("Active Move: Dec 16 shape — UP move, then no new best for ACTIVE_MOVE_STALL_BARS bars inside a detected box = STALLED_IN_RANGE; state stays UP", () => {
  const bars = trendThenBox({ boxBars: 10 });
  const { parent, candidate } = upParent(bars, 20);
  const now = nowAfter(bars);
  const card = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now, sessionOpen: always });
  assert.equal(card.state, "UP");
  assert.equal(card.phase, P.STALLED_IN_RANGE);
  assert.ok(card.phaseDetail.barsSinceBest >= ACTIVE_MOVE_STALL_BARS);
  assert.deepEqual([card.phaseDetail.range.low, card.phaseDetail.range.high], [7000, 7016]);
  assert.equal(card.headline.pointsNow, card.move.points.startToLatest);
  assert.equal(card.headline.best, card.move.points.startToBest);
  assert.equal(card.headline.phase, P.STALLED_IN_RANGE);
  // Same card without a range: RUNNING, and `state` / points / move are identical.
  const noRange = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now, sessionOpen: always, range: null });
  assert.equal(noRange.phase, P.RUNNING);
  assert.equal(noRange.state, card.state);
  assert.deepEqual(noRange.move, card.move);
});

test("Active Move: a 1-pt poke to a new best inside the box (Dec 16 02:30 shape) stays STALLED_IN_RANGE until a 30m close beyond the box", () => {
  const bars = trendThenBox({ boxBars: 10 });
  bars.push(bar(bars.at(-1).time + B30, 7004, 7017.5, 7006, 7010)); // new best by a wick, close inside
  const { parent, candidate } = upParent(bars, 20);
  const card = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now: nowAfter(bars), sessionOpen: always });
  assert.equal(card.state, "UP");
  assert.equal(card.phase, P.STALLED_IN_RANGE);
  assert.equal(card.phaseDetail.closedOutsideBox, false);
  // A finished 30m close well above the box (a real breakout) is no longer stalled.
  const brk = [...bars, bar(bars.at(-1).time + B30, 7012, 7040, 7014, 7038)];
  const { parent: p2, candidate: c2 } = upParent(brk, 20);
  const card2 = resolveEngine29EsActiveMove({ parent: p2, candidate: c2, bars30m: brk, contract: "ESH7", now: nowAfter(brk), sessionOpen: always });
  assert.notEqual(card2.phase, P.STALLED_IN_RANGE);
});

test("Active Move: RUNNING while new bests keep coming", () => {
  const bars = trendThenBox({ boxBars: 0 });
  const { parent, candidate } = upParent(bars, 20);
  const card = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now: nowAfter(bars), sessionOpen: always });
  assert.equal(card.phase, P.RUNNING);
  assert.deepEqual(card.phaseFlags, [P.RUNNING]);
});

test("Active Move: FADING when the 5m give-back passes half of start -> best (Dec 15 shape)", () => {
  const bars = trendThenBox({ boxBars: 0 });
  const { parent, candidate } = upParent(bars, 20);
  const start = candidate.anchorClose;
  const from = bars.at(-1).time + B30;
  // finished 5m bars give the best (a high of 7020) and the latest close
  const best = 7020;
  const half = start + (best - start) * (1 - ACTIVE_MOVE_FADE_GIVEBACK_FRAC);
  const five = (close) => ({ available: true, contract: "ESH7", bars: [bar(from, best - 4, best, best - 3, best - 1), bar(from + B5, close - 2, close + 2, close + 1, close)], freshness: { status: "OK" } });
  const now = from + 2 * B5 + MIN;
  const at = (close) => resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", bars5m: five(close), now, sessionOpen: always });
  assert.notEqual(at(half + 1).phase, P.FADING);
  const fading = at(half - 1);
  assert.equal(fading.phase, P.FADING);
  assert.equal(fading.state, "UP", "the 30m rule alone ends the move");
  assert.ok(fading.phaseDetail.giveBackFrac > ACTIVE_MOVE_FADE_GIVEBACK_FRAC);
});

test("Active Move: INSIDE_RANGE until a finished close beyond the range it started in; breakout kept in memory", () => {
  // box first, the move starts inside it, then pushes to 7016 (box high) without a close above
  const bars = [];
  const box = [[7000, 7008], [7006, 7016], [7001, 7009], [7008, 7016], [7000, 7007], [7005, 7015], [7002, 7010], [7008, 7016]];
  for (let i = 0; i < 24; i += 1) { const [l, h] = box[i % box.length]; bars.push(bar(T0 + i * B30, l, h, l + 1, h - 1)); }
  for (let i = 24; i < 30; i += 1) bars.push(bar(T0 + i * B30, 7004 + (i - 24), 7015.5, 7005, 7008 + (i - 24))); // closes 7008..7013
  const { parent, candidate } = upParent(bars, 29);
  const card = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now: nowAfter(bars), sessionOpen: always });
  assert.equal(card.state, "UP");
  assert.equal(card.phaseDetail.startRange.basis, "DETECTED_RANGE");
  assert.equal(card.phase, P.INSIDE_RANGE);
  // next 30m bar closes above the start box -> breakout, sticky
  const more = [...bars, bar(T0 + 30 * B30, 7012, 7024, 7013, 7022)];
  const mem = activeMoveMemoryFromCard(card);
  const p2 = { ...parent, latestTime: more.at(-1).time, latestClose: 7022 };
  const c2 = resolveEngine29EsActiveMove({ parent: p2, candidate, bars30m: more, contract: "ESH7", priorMemory: mem, now: nowAfter(more), sessionOpen: always });
  assert.notEqual(c2.phase, P.INSIDE_RANGE);
  assert.equal(c2.phaseDetail.startRangeBreakout.close, 7022);
  assert.deepEqual(activeMoveMemoryFromCard(c2).move.startRangeBreakout, c2.phaseDetail.startRangeBreakout);
});

test("Active Move: NONE has no phase and no headline", () => {
  const card = resolveEngine29EsActiveMove({ parent: null, bars30m: [], now: T0, sessionOpen: always });
  assert.equal(card.state, "NONE");
  assert.equal(card.phase, null);
  assert.equal(card.headline, null);
});

// ---------- Live 10m RANGE ----------

const read = (now, state = "UP_IMPULSE") => ({ schema: ENGINE29_V2_LIVE_SCHEMA, state, direction: "UP", reason: "MATERIAL_10M_WITH_DIRECTION", latestCompletedBarTime: new Date(now - 10 * MIN - MIN).toISOString(), completedBars: 40, metrics: { es10mPct: 0.04, es20mPct: 0.06, material10m: true, material20m: true, directionFlipsLast2h: 3 } });

test("Live 10m: RANGING box + 10m inside = RANGE with the box in the text; a 10m close outside ends RANGE", () => {
  const bars = trendThenBox();
  const from = bars.at(-1).time + B30;
  const now = from + 20 * MIN + MIN;
  const range = detectEngine29Range({ bars30m: bars, contract: "ESH7", now });
  const inside = [bar(from, 7004, 7012, 7005, 7010), bar(from + 10 * MIN, 7006, 7014, 7010, 7012)];
  const card = buildEngine29LiveTenMinuteCard({ read: read(now), now, sessionOpen: always, range, bars10m: inside });
  assert.equal(card.state, C.RANGE);
  // #931: two 10m bars cannot prove an impulse (needs 2 h before the newest) -> HOLDING underneath
  assert.equal(card.underlyingState, C.HOLDING);
  assert.equal(card.readState, "UP_IMPULSE");
  assert.equal(card.range.text, "RANGE — chopping 7,000–7,016");
  const outside = [bar(from, 7004, 7012, 7005, 7010), bar(from + 10 * MIN, 7010, 7022, 7011, 7019)];
  const broke = buildEngine29LiveTenMinuteCard({ read: read(now), now, sessionOpen: always, range, bars10m: outside });
  assert.equal(broke.state, C.HOLDING); // #931: impulse not proven on 2 bars
  assert.equal(broke.rangeCheck.reason, "CLOSED_OUTSIDE_BOX_10M");
  assert.equal(broke.range, null);
  // a forming 10m bar outside the box is not used
  const forming = buildEngine29LiveTenMinuteCard({ read: read(now), now, sessionOpen: always, range, bars10m: [...inside, bar(from + 20 * MIN, 7010, 7030, 7011, 7029)] });
  assert.equal(forming.state, C.RANGE);
  // no range / not ranging / unavailable read: unchanged
  assert.equal(buildEngine29LiveTenMinuteCard({ read: read(now), now, sessionOpen: always }).state, C.HOLDING); // #931: no bars = not proven
  assert.equal(buildEngine29LiveTenMinuteCard({ read: { ...read(now), state: "UNAVAILABLE" }, now, sessionOpen: always, range, bars10m: inside }).state, C.UNAVAILABLE);
});

// ---------- Engine 4 feed ----------

test("Engine 4 feed: RANGE -> STALL with cardState RANGE; Active Move value unchanged + additive phase", () => {
  const bars = trendThenBox({ boxBars: 10 });
  const { parent, candidate } = upParent(bars, 20);
  const now = nowAfter(bars);
  const range = detectEngine29Range({ bars30m: bars, contract: "ESH7", now });
  const am = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now, sessionOpen: always, range });
  const ten = buildEngine29LiveTenMinuteCard({ read: read(now), activeMove: am, now, sessionOpen: always, range, bars10m: [] });
  const feed = buildEngine29ForEngine4Latest({ output: { timestamp: new Date(now).toISOString(), marketCharacter: { vnext: { cards: { activeMove: am, liveTenMinute: ten } } } }, nowMs: now, sessionOpen: always });
  assert.equal(feed.live10m.value, "STALL");
  assert.equal(feed.live10m.cardState, "RANGE");
  assert.equal(feed.activeMove.value, "UP");
  assert.equal(feed.activeMove.phase, P.STALLED_IN_RANGE);
  // a card from before #913 (no phase) -> phase null, value unchanged
  const old = { ...am };
  delete old.phase;
  const f2 = buildEngine29ForEngine4Latest({ output: { timestamp: new Date(now).toISOString(), marketCharacter: { vnext: { cards: { activeMove: old } } } }, nowMs: now, sessionOpen: always });
  assert.equal(f2.activeMove.value, "UP");
  assert.equal(f2.activeMove.phase, null);
});

test("evidence only: no buy / sell / long / short / GO words in the new outputs", () => {
  const bars = trendThenBox({ boxBars: 10 });
  const { parent, candidate } = upParent(bars, 20);
  const now = nowAfter(bars);
  const range = detectEngine29Range({ bars30m: bars, contract: "ESH7", now });
  const am = resolveEngine29EsActiveMove({ parent, candidate, bars30m: bars, contract: "ESH7", now, sessionOpen: always, range });
  const ten = buildEngine29LiveTenMinuteCard({ read: read(now), now, sessionOpen: always, range });
  const text = JSON.stringify({ range, phase: am.phase, phaseDetail: am.phaseDetail, headline: am.headline, ten: ten.range });
  for (const w of [/\bBUY\b/i, /\bSELL\b/i, /\bLONG\b/i, /\bSHORT\b/i, /\bGO\b/, /vote/i]) assert.ok(!w.test(text), String(w));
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

test("lane isolation: a throwing range lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ detectRangeV2: () => { throw new Error("boom"); } }));
  assert.equal(healthy.marketCharacter.vnext.range.state, RANGE_STATES.UNAVAILABLE);
  assert.equal(broken.marketCharacter.vnext.range.lane, "vnextRange");
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.equal(broken.marketCharacter.vnext.cards.activeMove.state, healthy.marketCharacter.vnext.cards.activeMove.state);
  assert.equal(broken.marketCharacter.vnext.cards.liveTenMinute.state, healthy.marketCharacter.vnext.cards.liveTenMinute.state);
});
