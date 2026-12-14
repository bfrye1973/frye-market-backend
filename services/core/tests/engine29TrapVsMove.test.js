// Engine 29 Levels & Traps: traps "with the move" / "against the move"
// (issue #856) — SHADOW ONLY. Synthetic data only (shape of the real cards).
//
// Live case (owner Dec 14 10:36 AZ, synthetic copy of its shape): during a
// DOWN Active Move, SELLERS_TRAPPED at support kept firing while price fell.
// A trap that points against the Active Move is WEAK and sets no warning.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  resolveEngine29LevelsTraps,
  levelsTrapsMemoryFromCard,
  ENGINE29_V2_LEVELS_TRAPS_SCHEMA,
  MOVE_RELATIONS,
} from "../logic/engine29/v2/buildLevelsTraps.js";
import {
  resolveEngine29EsActiveMove,
  activeMoveMemoryFromCard,
  activeMoveStateAt,
  ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA,
} from "../logic/engine29/v2/buildEsActiveMove.js";
import { readEngine29ActiveMoveMemory, writeEngine29ActiveMoveMemory } from "../logic/engine29/v2/activeMoveStore.js";
import { readEngine29LevelsTrapsMemory, writeEngine29LevelsTrapsMemory } from "../logic/engine29/v2/levelsTrapsStore.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";

const MIN = 60 * 1000;
const B30 = 30 * MIN;
const AZ = (hm) => Date.parse(`2026-12-10T${hm}:00-07:00`);
const T0 = AZ("05:00"); // 5m bar 0 opens here (a 30m boundary)
const at = (i) => T0 + i * 5 * MIN;
const closeOf = (i) => at(i) + 5 * MIN;
const iso = (t) => new Date(t).toISOString();
const always = () => true;

// ---------- synthetic 5m bars (same shape as the Levels & Traps tests) ----------
// Bar 0 sets a wide session range; quiet bars all have the same high/low.
// Levels: Submicro 7010 (resistance) and 6990 (support); owner zone 6985-7030.
const Q = { open: 7000, high: 7002, low: 6998, close: 7000 };
function series(special = {}, count = 16) {
  const out = [{ time: at(0), open: 7000, high: 7020, low: 6980, close: 7000 }];
  for (let i = 1; i < count; i += 1) out.push({ time: at(i), ...Q, ...(special[i] || {}) });
  return out;
}
const bars5m = (bars, contract = "ESH7") => ({ available: true, reason: null, contract, bars, freshness: { status: "OK" } });
const SUB = { available: true, levels: [{ price: 7010 }, { price: 6990 }], levelCount: 2, publishedAt: "2026-12-10T00:00:00Z" };
const ZONE = { available: true, inZone: true, zones: [{ id: "Z1", low: 6985, high: 7030, midline: 7025 }] };
// #868: break >= 2 pts at a key level (Submicro); bar 5 (05:25 AZ) is the 2nd 5m
// bar of its 10m bar, so the trap is CONFIRMED on the same bar (one event).
const SELLERS_TRAP_5 = { 5: { low: 6988, close: 6995 } }; // breaks 6990 by 2, closes back above
const BUYERS_TRAP_5 = { 5: { high: 7012, close: 7005 } }; // breaks 7010 by 2, closes back below

// ---------- synthetic 30m bars + Active Move cards ----------
const bars30 = (from, to, price = 7000) => {
  const out = [];
  for (let t = from; t <= to; t += B30) out.push({ time: t, open: price, high: price + 1, low: price - 1, close: price });
  return out;
};
const BARS30 = bars30(T0 - 6 * B30, T0 + 6 * B30);

// A Parent that established `direction` on the 30m bar opening at `estBar`
// (start price = the establishing window's anchor close).
const parentOf = (direction, estBar, latestTime = estBar) => ({
  active: true, direction, establishedBarTime: estBar, establishedAt: iso(estBar + B30 + 3 * MIN), latestTime, reason: "PARENT_ESTABLISHED_BY_QUALIFIED_30M_MOVE",
});
const candidateOf = (direction, estBar, startPrice) => ({ active: true, direction, latestTime: estBar, anchorTime: estBar - 4 * B30, anchorClose: startPrice });
const NO_PARENT = { active: false, direction: "FLAT", reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" };

function moveCard({ parent = NO_PARENT, candidate = null, memory = null, now, contract = "ESH7" }) {
  return resolveEngine29EsActiveMove({ parent, candidate, bars30m: BARS30, contract, priorMemory: memory, now, sessionOpen: always });
}

// A DOWN move from 7040, established on the 30m bar before T0 (active from T0).
const downCard = (now) => moveCard({ parent: parentOf("DOWN", T0 - B30), candidate: candidateOf("DOWN", T0 - B30, 7040), now });
const upCard = (now) => moveCard({ parent: parentOf("UP", T0 - B30), candidate: candidateOf("UP", T0 - B30, 6960), now });
const noneCard = (now) => moveCard({ now });

function build(bars, now, { activeMove = null, memory = null, gate = ZONE } = {}) {
  const card = resolveEngine29LevelsTraps({ bars5m: bars5m(bars), submicro: SUB, zoneGate: gate, activeMove, priorMemory: memory, now });
  return { card, memory: levelsTrapsMemoryFromCard(card, memory) };
}
// One build a minute after each bar closes; `moveFor(now)` gives that build's Active Move card.
function steps(bars, moveFor, upTo = bars.length) {
  let memory = null;
  let card = null;
  const events = [];
  for (let i = 0; i < upTo; i += 1) {
    const now = closeOf(i) + MIN;
    ({ card, memory } = build(bars.filter((b) => b.time + 5 * MIN <= now), now, { activeMove: moveFor ? moveFor(now) : null, memory }));
    events.push(...card.newEvents);
  }
  return { events, card, memory };
}
const trapsOf = (events) => events.filter((e) => e.type !== "REJECTED");

// ---------- both directions ----------

test("DOWN move: SELLERS_TRAPPED is AGAINST_MOVE, WEAK, and sets no SHORT_RISK (logged as suppressed)", () => {
  const { events, card } = steps(series(SELLERS_TRAP_5), downCard, 6);
  const [e] = trapsOf(events);
  assert.equal(e.type, "SELLERS_TRAPPED");
  assert.equal(e.inZone, true);
  assert.equal(e.relationToMove, MOVE_RELATIONS.AGAINST_MOVE);
  assert.equal(e.strength, "WEAK");
  assert.equal(e.warning, null);
  assert.equal(e.warningSuppressed, "AGAINST_MOVE");
  assert.equal(e.suppressedWarning, "SHORT_RISK");
  assert.equal(e.moveStateAt, iso(closeOf(5)));
  assert.equal(e.moveStateReason, null);
  // the move's points so far at the event bar (start 7040, close 6995, best low 6980 on bar 0)
  assert.equal(e.move.direction, "DOWN");
  assert.equal(e.move.startPrice, 7040);
  assert.equal(e.move.pointsSoFar, 45);
  assert.equal(e.move.bestSoFar, 6980);
  assert.equal(e.move.startToBestPts, 60);
  assert.equal(card.warnings.SHORT_RISK, false);
  assert.deepEqual(card.warnings.active, []);
});

test("DOWN move: BUYERS_TRAPPED is WITH_MOVE, NORMAL, and warns LONG_RISK in zone as today", () => {
  const { events, card } = steps(series(BUYERS_TRAP_5), downCard, 6);
  const [e] = trapsOf(events);
  assert.equal(e.type, "BUYERS_TRAPPED");
  assert.equal(e.relationToMove, MOVE_RELATIONS.WITH_MOVE);
  assert.equal(e.strength, "NORMAL");
  assert.equal(e.warning, "LONG_RISK");
  assert.equal(e.warningSuppressed, null);
  assert.equal(card.warnings.LONG_RISK, true);
});

test("UP move (mirror): BUYERS_TRAPPED is AGAINST_MOVE / WEAK / no LONG_RISK; SELLERS_TRAPPED is WITH_MOVE and warns", () => {
  const against = steps(series(BUYERS_TRAP_5), upCard, 6);
  const [a] = trapsOf(against.events);
  assert.deepEqual([a.type, a.relationToMove, a.strength, a.warning, a.warningSuppressed, a.suppressedWarning],
    ["BUYERS_TRAPPED", "AGAINST_MOVE", "WEAK", null, "AGAINST_MOVE", "LONG_RISK"]);
  assert.equal(a.move.pointsSoFar, 45); // 7005 - 6960
  assert.equal(against.card.warnings.LONG_RISK, false);
  const withMove = steps(series(SELLERS_TRAP_5), upCard, 6);
  const [w] = trapsOf(withMove.events);
  assert.deepEqual([w.type, w.relationToMove, w.strength, w.warning], ["SELLERS_TRAPPED", "WITH_MOVE", "NORMAL", "SHORT_RISK"]);
  assert.equal(withMove.card.warnings.SHORT_RISK, true);
});

test("no active move: NO_ACTIVE_MOVE, NORMAL, warns as today; no move numbers", () => {
  const { events, card } = steps(series(SELLERS_TRAP_5), noneCard, 6);
  const [e] = trapsOf(events);
  assert.deepEqual([e.relationToMove, e.strength, e.warning, e.move], ["NO_ACTIVE_MOVE", "NORMAL", "SHORT_RISK", null]);
  assert.equal(card.warnings.SHORT_RISK, true);
});

test("out of zone: an AGAINST_MOVE trap has no warning to suppress (warningSuppressed null)", () => {
  const { events } = steps(series(SELLERS_TRAP_5), downCard, 6);
  const out = build(series(SELLERS_TRAP_5).slice(0, 6), closeOf(5) + MIN, { activeMove: downCard(closeOf(5) + MIN), gate: { available: true, inZone: false, zones: [] } });
  const [e] = trapsOf(out.card.newEvents);
  assert.equal(e.relationToMove, "AGAINST_MOVE");
  assert.equal(e.strength, "WEAK");
  assert.equal(e.warningSuppressed, null);
  assert.ok(trapsOf(events).length === 1);
});

test("rejections get relationToMove too, with no strength change", () => {
  const rejAtSupport = { 4: { low: 6990.5, close: 6996 } }; // up to 6990, held, turned back up
  const { events } = steps(series(rejAtSupport), downCard, 6);
  const r = events.find((e) => e.type === "REJECTED" && e.level === 6990);
  assert.equal(r.side, "SUPPORT");
  assert.equal(r.relationToMove, "AGAINST_MOVE"); // points up during a DOWN move
  assert.equal(r.strength, undefined);
  assert.equal(r.warning, null);
  assert.equal(r.warningSuppressed, undefined);
  const res = steps(series({ 4: { high: 7009.5, close: 7004 } }), downCard, 6).events.find((e) => e.type === "REJECTED");
  assert.equal(res.relationToMove, "WITH_MOVE");
});

// ---------- point in time ----------

test("point in time: a catch-up build uses the move state AT each event bar, not the latest state", () => {
  // DOWN move established on the 30m bar 05:30-06:00 AZ -> active from 06:00 (bar 12).
  const est = T0 + B30;
  const bars = series({ 5: { low: 6988, close: 6995 }, 13: { low: 6988, close: 6995 } }, 16);
  const now = closeOf(15) + MIN;
  const card = moveCard({ parent: parentOf("DOWN", est, T0 + 2 * B30), candidate: candidateOf("DOWN", est, 7040), now });
  // memory from before the move: the state was known (NONE) from 05:00
  const priorMemory = activeMoveMemoryFromCard(moveCard({ now: T0 + 3 * MIN }));
  const withHistory = moveCard({ parent: parentOf("DOWN", est, T0 + 2 * B30), candidate: candidateOf("DOWN", est, 7040), memory: priorMemory, now });
  // one build processes all 16 bars (e.g. after a pause)
  const { card: lt } = build(bars, now, { activeMove: withHistory });
  const traps = trapsOf(lt.newEvents);
  assert.deepEqual(traps.map((e) => [e.barTime, e.relationToMove, e.strength]), [
    [iso(at(5)), "NO_ACTIVE_MOVE", "NORMAL"], // 05:25 AZ: before the move was established
    [iso(at(13)), "AGAINST_MOVE", "WEAK"], // 06:05 AZ: inside the DOWN move
  ]);
  // without memory the card does not know the state before the move: MOVE_UNKNOWN, treated as today
  const { card: lt2 } = build(bars, now, { activeMove: card });
  const t2 = trapsOf(lt2.newEvents);
  assert.equal(t2[0].relationToMove, "MOVE_UNKNOWN");
  assert.equal(t2[0].moveStateReason, "BEFORE_MOVE_HISTORY");
  assert.equal(t2[0].strength, "NORMAL");
  assert.equal(t2[1].relationToMove, "AGAINST_MOVE");
});

test("point in time: an event inside a move that has since ended is read against that move", () => {
  const est = T0 - B30;
  let mem = activeMoveMemoryFromCard(downCard(T0 + 3 * MIN));
  // the Parent ends the move on the 30m bar 05:30-06:00 (ended at 06:00 close)
  const ended = moveCard({ parent: { active: false, direction: "FLAT", latestTime: T0 + B30, latestClose: 7000, reason: "PARENT_INVALIDATED_BY_COMPLETED_30M_RETRACEMENT" }, memory: mem, now: T0 + 2 * B30 + 3 * MIN });
  assert.equal(ended.state, "NONE");
  assert.deepEqual(ended.moveHistory.ended.map((s) => [s.direction, s.activeFrom, s.activeUntil, s.endReason]), [["DOWN", iso(est + B30), iso(T0 + 2 * B30), "GIVE_BACK"]]);
  assert.equal(activeMoveStateAt(ended, closeOf(4), "ESH7").state, "DOWN");
  assert.equal(activeMoveStateAt(ended, T0 + 2 * B30, "ESH7").state, "NONE", "ends at the close of the ending 30m bar");
  assert.equal(activeMoveStateAt(ended, closeOf(4), "ESZ6").known, false, "another contract's move is never applied");
  const { card } = build(series({ 5: { low: 6988, close: 6995 }, 13: { low: 6988, close: 6995 } }, 16), closeOf(15) + MIN, { activeMove: ended });
  assert.deepEqual(trapsOf(card.newEvents).map((e) => e.relationToMove), ["AGAINST_MOVE", "NO_ACTIVE_MOVE"]);
  mem = activeMoveMemoryFromCard(ended);
  assert.equal(mem.history.length, 1);
});

test("no Active Move card (lane error / not passed): MOVE_UNKNOWN, NORMAL, warns as today", () => {
  for (const activeMove of [null, { available: false, unavailableReason: "LANE_BUILD_ERROR" }]) {
    const { card } = build(series(SELLERS_TRAP_5).slice(0, 6), closeOf(5) + MIN, { activeMove });
    const [e] = trapsOf(card.newEvents);
    assert.deepEqual([e.relationToMove, e.moveStateReason, e.strength, e.warning], ["MOVE_UNKNOWN", "ACTIVE_MOVE_CARD_UNAVAILABLE", "NORMAL", "SHORT_RISK"]);
    assert.equal(card.sources.activeMove.available, false);
  }
});

test("stale Active Move card: events after its last 30m bar are labelled moveStateStale", () => {
  const c = downCard(closeOf(5) + MIN);
  const stale = { ...c, stale: true, freshness: { ...c.freshness, lastFinished30mBarTime: iso(T0 - B30) } };
  const { card } = build(series(SELLERS_TRAP_5).slice(0, 6), closeOf(5) + MIN, { activeMove: stale });
  assert.equal(trapsOf(card.newEvents)[0].moveStateStale, true);
  const fresh = build(series(SELLERS_TRAP_5).slice(0, 6), closeOf(5) + MIN, { activeMove: c }).card;
  assert.equal(trapsOf(fresh.newEvents)[0].moveStateStale, false);
});

// ---------- history / restart ----------

test("restart: Active Move history survives its state file; Levels & Traps memory lost -> replay gives the same relations", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-856-"));
  const amFile = path.join(dir, "am.json");
  const ltFile = path.join(dir, "lt.json");
  const bars = series({ 5: { low: 6988, close: 6995 }, 13: { low: 6988, close: 6995 } }, 16);
  const est = T0 + B30;
  // builds through the session, both memories saved each time
  let amMem = null;
  let ltMem = null;
  const live = [];
  for (let i = 0; i < 16; i += 1) {
    const now = closeOf(i) + MIN;
    const established = now >= est + B30;
    const am = moveCard({ parent: established ? parentOf("DOWN", est, Math.floor((now - B30) / B30) * B30) : NO_PARENT,
      candidate: established ? candidateOf("DOWN", est, 7040) : null, memory: amMem, now });
    writeEngine29ActiveMoveMemory(activeMoveMemoryFromCard(am), amFile);
    amMem = readEngine29ActiveMoveMemory(amFile);
    const r = build(bars.filter((b) => b.time + 5 * MIN <= now), now, { activeMove: am, memory: ltMem });
    writeEngine29LevelsTrapsMemory(r.memory, ltFile);
    ltMem = readEngine29LevelsTrapsMemory(ltFile);
    live.push(...r.card.newEvents);
  }
  const liveRel = trapsOf(live).map((e) => [e.barTime, e.relationToMove]);
  assert.deepEqual(liveRel, [[iso(at(5)), "NO_ACTIVE_MOVE"], [iso(at(13)), "AGAINST_MOVE"]]);
  assert.equal(amMem.schema, ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA);
  assert.ok(amMem.historyKnownFrom && Date.parse(amMem.historyKnownFrom) <= closeOf(4));
  // events in the saved log keep their relation (computed once, never rewritten)
  assert.deepEqual(trapsOf(ltMem.events).map((e) => [e.barTime, e.relationToMove]), liveRel);
  // restart with the Levels & Traps file lost: the whole session is replayed in one build
  const now = closeOf(15) + 2 * MIN;
  const am = moveCard({ parent: parentOf("DOWN", est, T0 + 2 * B30), candidate: candidateOf("DOWN", est, 7040), memory: readEngine29ActiveMoveMemory(amFile), now });
  const replay = build(bars, now, { activeMove: am, memory: null });
  assert.deepEqual(trapsOf(replay.card.newEvents).map((e) => [e.barTime, e.relationToMove]), liveRel);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("memory from before #856 (no history): the last ended move is seeded, so its events are still read against it", () => {
  const preMemory = {
    schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, move: null, rollBlock: null,
    lastEnded: { direction: "DOWN", establishedBarTime: iso(T0 - B30), contract: "ESH7", startPrice: 7040, bestPrice: 6980, endClose: 7000, endedBarTime: iso(T0 + B30), endReason: "GIVE_BACK" },
  };
  const card = moveCard({ memory: preMemory, now: closeOf(15) + MIN });
  assert.equal(card.moveHistory.knownFrom, iso(T0));
  assert.equal(activeMoveStateAt(card, closeOf(4), "ESH7").state, "DOWN");
  assert.equal(activeMoveStateAt(card, closeOf(13), "ESH7").state, "NONE");
  assert.equal(activeMoveStateAt(card, T0 - MIN, "ESH7").known, false);
  // a contract-roll end (no ended bar) is not seeded
  const roll = moveCard({ memory: { ...preMemory, lastEnded: { ...preMemory.lastEnded, endedBarTime: null, endReason: "CONTRACT_ROLL" } }, now: closeOf(15) + MIN });
  assert.deepEqual(roll.moveHistory.ended, []);
});

test("history is bounded and the lookup never reads a segment that starts after the bar (no lookahead)", () => {
  const card = downCard(closeOf(15) + MIN);
  assert.equal(activeMoveStateAt(card, T0 - 1, "ESH7").known, false, "before the move and before history");
  assert.equal(activeMoveStateAt(card, T0, "ESH7").state, "DOWN", "active from the established bar's close");
  const many = { schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, move: null, rollBlock: null, lastEnded: null, historyKnownFrom: iso(T0 - 100 * B30),
    history: Array.from({ length: 60 }, (_, k) => ({ direction: "UP", contract: "ESH7", establishedBarTime: iso(T0 - (100 - k) * B30), activeFrom: iso(T0 - (99 - k) * B30), activeUntil: iso(T0 - (98 - k) * B30), endReason: "GIVE_BACK" })) };
  assert.equal(moveCard({ memory: many, now: closeOf(1) }).moveHistory.ended.length, 50);
});

// ---------- build wiring / isolation ----------

const NOW = Date.parse("2026-12-10T16:03:00Z");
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

test("build wiring: Levels & Traps gets this build's Active Move card; a throwing Active Move lane never breaks it", async () => {
  let seen = null;
  const out = await buildEngine29CrossMarketStress(buildArgs({ buildLevelsTrapsV2: (a) => { seen = a; return { schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA }; } }));
  assert.deepEqual(seen.activeMove, out.marketCharacter.vnext.cards.activeMove);
  assert.ok(seen.activeMove.moveHistory, "the card carries its point-in-time history");
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildActiveMoveV2: () => { throw new Error("boom"); } }));
  assert.equal(broken.marketCharacter.vnext.cards.levelsTraps.schema, ENGINE29_V2_LEVELS_TRAPS_SCHEMA);
  assert.deepEqual(broken.laneErrors, []);
});
