// Engine 29 ES Active Move card (issue #824) — SHADOW ONLY. Synthetic data only.
// The Parent is the real live rule (deriveAdaptiveDirectionalMove +
// resolveDirectionalMoveParent), driven build by build on synthetic 30m bars.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { deriveAdaptiveDirectionalMove } from "../logic/engine29/tacticalCharacter/tacticalCharacterUtils.js";
import { resolveDirectionalMoveParent } from "../logic/engine29/tacticalCharacter/resolveDirectionalMoveParent.js";
import {
  resolveEngine29EsActiveMove,
  activeMoveMemoryFromCard,
  ENGINE29_V2_ACTIVE_MOVE_SCHEMA,
  ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA,
} from "../logic/engine29/v2/buildEsActiveMove.js";
import { readEngine29ActiveMoveMemory, writeEngine29ActiveMoveMemory } from "../logic/engine29/v2/activeMoveStore.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { persistEngine29ActiveMoveMemory } from "../jobs/updateEngine29CrossMarketStress.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIN = 60 * 1000;
const B = 30 * MIN;
const T0 = Date.parse("2026-12-09T14:00:00Z"); // a Wednesday, Globex open
const always = () => true;
const iso = (t) => new Date(t).toISOString();

// Synthetic 30m bar; `wick` = points beyond open/close.
const bar = (time, open, close, wick = 1) => ({ time, open, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick, close });

// 48 quiet bars (±1 pt) then the given closes, one bar each.
function series(closes, { start = 7000, from = T0 } = {}) {
  const out = [];
  let p = start;
  for (let i = 0; i < 48; i += 1) {
    const c = start + (i % 2 ? 1 : -1);
    out.push(bar(from + i * B, p, c, 0.5));
    p = c;
  }
  closes.forEach((c, i) => {
    out.push(bar(from + (48 + i) * B, p, c));
    p = c;
  });
  return out;
}

// One build: real Parent, then the card. Bars after `now` are not visible;
// the bar still forming at `now` IS passed in (the card must ignore it).
function build(all, now, state, extra = {}) {
  const visible = all.filter((b) => b.time <= now).map((b) => ({ ...b, completed: b.time + B <= now }));
  const candidate = deriveAdaptiveDirectionalMove({ bars: visible, freshness: { stale: false } });
  const parent = resolveDirectionalMoveParent({ candidate, priorParent: state.parent, now });
  const card = resolveEngine29EsActiveMove({ parent, candidate, bars30m: visible, priorMemory: state.memory, now, sessionOpen: always, ...extra });
  return { parent, candidate, card, memory: activeMoveMemoryFromCard(card) };
}

// Builds every 10 min (3 min after each bar boundary and mid-bar).
function run(all, { from, to, state = { parent: null, memory: null }, extra } = {}) {
  const out = [];
  for (let now = from; now <= to; now += 10 * MIN) {
    const r = build(all, now, state, extra);
    state = { parent: r.parent, memory: r.memory };
    out.push({ now, ...r });
  }
  return { steps: out, state };
}
const at = (steps, now) => steps.find((s) => s.now === now);
const barEnd = (i) => T0 + (i + 1) * B; // bar i finishes here

// ---------- UP / DOWN / NONE ----------

test("UP: state from the Parent; start = anchor close of the establishing window; best = best HIGH", () => {
  const all = series([7010, 7020, 7030, 7040, 7046, 7044]);
  const { steps } = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(53) + 3 * MIN });
  const est = steps.find((s) => s.parent.reason === "PARENT_ESTABLISHED_FROM_QUALIFIED_30M_MOVE");
  assert.ok(est, "the Parent established a move");
  const c = est.card;
  assert.equal(c.schema, ENGINE29_V2_ACTIVE_MOVE_SCHEMA);
  assert.equal(c.shadowOnly, true);
  assert.equal(c.state, "UP");
  assert.equal(c.move.startPrice, est.candidate.anchorClose);
  assert.equal(c.move.startBarTime, iso(est.candidate.anchorTime));
  assert.equal(c.move.startSource, "ESTABLISHING_30M_WINDOW");
  assert.equal(c.move.establishedBarTime, iso(est.parent.establishedBarTime));
  assert.equal(c.move.establishedAt, est.parent.establishedAt);
  // best high = highest high of finished bars after the start bar
  const after = all.filter((b) => b.time > est.candidate.anchorTime && b.time + B <= est.now);
  assert.equal(c.move.bestPrice, Math.max(...after.map((b) => b.high)));
  const last = steps.at(-1).card;
  assert.equal(last.state, "UP");
  assert.equal(last.move.bestPrice, 7047); // 7046 close + 1 wick
  assert.equal(last.move.latestClose, 7044);
  assert.deepEqual(last.move.points, {
    startToBest: 7047 - last.move.startPrice,
    startToLatest: 7044 - last.move.startPrice,
    giveBackFromBest: 3,
  });
  assert.equal(last.move.startPrice, c.move.startPrice, "start kept for the whole move");
});

test("DOWN: mirror — best = best LOW, points positive in the move's direction", () => {
  const all = series([6990, 6980, 6970, 6960, 6955, 6958]);
  const { steps } = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(53) + 3 * MIN });
  const last = steps.at(-1).card;
  assert.equal(last.state, "DOWN");
  assert.equal(last.move.direction, "DOWN");
  assert.equal(last.move.bestPrice, 6954);
  assert.equal(last.move.latestClose, 6958);
  assert.equal(last.move.points.startToBest, last.move.startPrice - 6954);
  assert.equal(last.move.points.startToLatest, last.move.startPrice - 6958);
  assert.equal(last.move.points.giveBackFromBest, 4);
  assert.ok(last.move.points.startToBest > 0);
});

test("NONE: no move -> no numbers", () => {
  const all = series([7001, 6999, 7000]);
  const { steps } = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(50) + 3 * MIN });
  for (const s of steps) {
    assert.equal(s.card.state, "NONE");
    assert.equal(s.card.move, null);
    assert.equal(s.card.lastEnded, null);
    assert.equal(s.card.stale, false);
  }
});

// ---------- start / end ----------

test("move end by give-back: NONE, and the ended move is kept with start, best, points, time and reason", () => {
  const all = series([7010, 7020, 7030, 7040, 7046, 7030, 7015, 7000, 6995]);
  const { steps } = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(56) + 3 * MIN });
  const end = steps.find((s) => s.parent.reason === "PARENT_INVALIDATED_BY_COMPLETED_30M_RETRACEMENT");
  assert.ok(end, "the Parent ended the move");
  const c = end.card;
  assert.equal(c.state, "NONE");
  assert.equal(c.move, null);
  assert.equal(c.lastEnded.direction, "UP");
  assert.equal(c.lastEnded.endReason, "GIVE_BACK");
  assert.equal(c.lastEnded.bestPrice, 7047);
  assert.equal(c.lastEnded.endedBarTime, iso(end.parent.latestTime));
  assert.equal(c.lastEnded.endClose, end.parent.latestClose);
  assert.equal(c.lastEnded.points.startToBest, 7047 - c.lastEnded.startPrice);
  // the ended record stays until a new move ends
  const later = steps.at(-1).card;
  if (later.state === "NONE") assert.deepEqual(later.lastEnded, c.lastEnded);
});

test("move end by opposite move: new start for the new direction; old move recorded as OPPOSITE_MOVE", () => {
  const up = { active: true, direction: "UP", establishedBarTime: T0, establishedAt: iso(T0 + 3 * MIN), reason: "PARENT_CONTINUED_BY_QUALIFIED_30M_MOVE" };
  const bars = [bar(T0 - 4 * B, 7000, 7000), bar(T0 - 3 * B, 7000, 7010), bar(T0 - 2 * B, 7010, 7020), bar(T0 - B, 7020, 7030), bar(T0, 7030, 7040),
    bar(T0 + B, 7040, 7030), bar(T0 + 2 * B, 7030, 7020), bar(T0 + 3 * B, 7020, 7010), bar(T0 + 4 * B, 7010, 7000)];
  const m1 = activeMoveMemoryFromCard(resolveEngine29EsActiveMove({ parent: up, bars30m: bars.slice(0, 5), now: T0 + B + 3 * MIN, sessionOpen: always }));
  assert.equal(m1.move.startPrice, 7000);
  assert.equal(m1.move.startSource, "RECOVERED_FROM_FINISHED_30M_BARS");
  const down = { active: true, direction: "DOWN", establishedBarTime: T0 + 4 * B, establishedAt: iso(T0 + 5 * B + 3 * MIN), latestTime: T0 + 4 * B, latestClose: 7000, reason: "PARENT_REVERSED_BY_QUALIFIED_OPPOSITE_30M_MOVE" };
  const cand = { active: true, direction: "DOWN", latestTime: T0 + 4 * B, anchorTime: T0, anchorClose: 7040 };
  const c = resolveEngine29EsActiveMove({ parent: down, candidate: cand, bars30m: bars, priorMemory: m1, now: T0 + 5 * B + 3 * MIN, sessionOpen: always });
  assert.equal(c.state, "DOWN");
  assert.equal(c.move.startPrice, 7040);
  assert.equal(c.move.startSource, "ESTABLISHING_30M_WINDOW");
  assert.equal(c.move.bestPrice, 6999);
  assert.equal(c.lastEnded.direction, "UP");
  assert.equal(c.lastEnded.endReason, "OPPOSITE_MOVE");
  assert.equal(c.lastEnded.bestPrice, 7041);
  assert.equal(c.lastEnded.endedBarTime, iso(T0 + 4 * B));
});

// ---------- finished bars only ----------

test("best high updates only when a bar finishes: a forming bar's spike is never used", () => {
  const all = series([7010, 7020, 7030, 7040, 7042]);
  const spikeTime = all.at(-1).time;
  all[all.length - 1] = { ...all.at(-1), high: 9999 }; // forming bar with a spike
  const state = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(51) + 3 * MIN }).state;
  const mid = build(all, spikeTime + 15 * MIN, state); // bar still forming
  assert.equal(mid.card.state, "UP");
  assert.ok(mid.card.move.bestPrice < 9999, "forming bar ignored");
  assert.equal(mid.card.freshness.lastFinished30mBarTime, iso(spikeTime - B));
  const done = build(all, spikeTime + B, { parent: mid.parent, memory: mid.memory }); // exactly finished
  assert.equal(done.card.move.bestPrice, 9999);
  assert.equal(done.card.move.bestBarTime, iso(spikeTime));
});

test("best never goes backwards when old bars leave the window (memory wins)", () => {
  const mem = { schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, move: { direction: "UP", establishedBarTime: iso(T0), startPrice: 7000, startBarTime: iso(T0 - 4 * B), startSource: "ESTABLISHING_30M_WINDOW", bestPrice: 7100, bestBarTime: iso(T0 + B) }, lastEnded: null };
  const parent = { active: true, direction: "UP", establishedBarTime: T0, reason: "PARENT_PERSISTED_THROUGH_COMPLETED_30M_PAUSE" };
  const c = resolveEngine29EsActiveMove({ parent, bars30m: [bar(T0 + 5 * B, 7080, 7090)], priorMemory: mem, now: T0 + 6 * B, sessionOpen: always });
  assert.equal(c.move.bestPrice, 7100);
  assert.equal(c.move.bestBarTime, iso(T0 + B));
  assert.equal(c.move.points.giveBackFromBest, 10);
});

// ---------- restart ----------

test("restart keeps the start price: memory goes through the state file and back", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-am-"));
  const file = path.join(dir, "engine29-vnext-active-move.json");
  const all = series([7010, 7020, 7030, 7040, 7046, 7050]);
  const first = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(52) + 3 * MIN });
  const before = first.steps.at(-1).card;
  assert.equal(before.move.startSource, "ESTABLISHING_30M_WINDOW");
  writeEngine29ActiveMoveMemory(first.state.memory, file);
  assert.deepEqual(readEngine29ActiveMoveMemory(file), first.state.memory);
  assert.deepEqual(fs.readdirSync(dir), ["engine29-vnext-active-move.json"], "atomic write leaves no temp file");
  // "restart": same Parent memory (v1 keeps its own), card memory read from disk
  const after = build(all, barEnd(53) + 3 * MIN, { parent: first.state.parent, memory: readEngine29ActiveMoveMemory(file) });
  assert.equal(after.card.state, "UP");
  assert.equal(after.card.move.startPrice, before.move.startPrice);
  assert.equal(after.card.move.startSource, "ESTABLISHING_30M_WINDOW");
  assert.equal(after.card.move.startBarTime, before.move.startBarTime);
});

test("no memory (first deploy mid-move): start recovered from finished bars and labelled; same value", () => {
  const all = series([7010, 7020, 7030, 7040, 7046, 7050]);
  const first = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(52) + 3 * MIN });
  const lost = build(all, barEnd(53) + 3 * MIN, { parent: first.state.parent, memory: null });
  assert.equal(lost.card.move.startSource, "RECOVERED_FROM_FINISHED_30M_BARS");
  assert.equal(lost.card.move.startPrice, first.steps.at(-1).card.move.startPrice);
  // anchor no longer in the bars and no memory -> UNKNOWN, no made-up numbers
  const parent = { active: true, direction: "UP", establishedBarTime: T0, reason: "PARENT_CONTINUED_BY_QUALIFIED_30M_MOVE" };
  const c = resolveEngine29EsActiveMove({ parent, bars30m: [bar(T0, 7000, 7010), bar(T0 + B, 7010, 7020)], now: T0 + 2 * B, sessionOpen: always });
  assert.equal(c.move.startSource, "UNKNOWN");
  assert.equal(c.move.startPrice, null);
  assert.equal(c.move.points.startToBest, null);
  assert.equal(c.move.points.startToLatest, null);
  assert.equal(c.move.bestPrice, 7021);
  // unreadable / missing file reads as no memory
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-am-"));
  fs.writeFileSync(path.join(dir, "bad.json"), "{not json");
  assert.equal(readEngine29ActiveMoveMemory(path.join(dir, "bad.json")), null);
  assert.equal(readEngine29ActiveMoveMemory(path.join(dir, "missing.json")), null);
});

// ---------- stale ----------

test("stale: Parent failed closed -> NONE + stale label; prior move ends as NO_FRESH_30M_DATA", () => {
  const mem = { schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, move: { direction: "DOWN", establishedBarTime: iso(T0), startPrice: 7000, startBarTime: iso(T0 - 4 * B), startSource: "ESTABLISHING_30M_WINDOW", bestPrice: 6950, bestBarTime: iso(T0) }, lastEnded: null };
  const parent = resolveDirectionalMoveParent({ candidate: { stale: true, available: false }, priorParent: { active: true, direction: "DOWN" }, now: T0 + 10 * B });
  const c = resolveEngine29EsActiveMove({ parent, bars30m: [bar(T0, 7000, 6960)], sourceFreshness: { stale: true }, priorMemory: mem, now: T0 + 10 * B, sessionOpen: always });
  assert.equal(c.state, "NONE");
  assert.equal(c.move, null);
  assert.equal(c.stale, true);
  assert.equal(c.staleReason, "PARENT_30M_AUTHORITY_STALE");
  assert.equal(c.lastEnded.endReason, "NO_FRESH_30M_DATA");
});

test("stale: missing finished 30m bars during Globex hours are labelled; one late bar and closed hours are not", () => {
  const parent = { active: true, direction: "UP", establishedBarTime: T0, reason: "PARENT_PERSISTED_THROUGH_COMPLETED_30M_PAUSE" };
  const bars = [bar(T0 - 4 * B, 7000, 7000), bar(T0, 7000, 7020)];
  const card = (now, sessionOpen = always) => resolveEngine29EsActiveMove({ parent, bars30m: bars, now, sessionOpen });
  const oneLate = card(T0 + 2 * B + 3 * MIN); // the T0+B bar should have finished: 1 missing
  assert.equal(oneLate.freshness.missingSessionBars, 1);
  assert.equal(oneLate.stale, false);
  const twoLate = card(T0 + 3 * B + 3 * MIN);
  assert.equal(twoLate.freshness.missingSessionBars, 2);
  assert.equal(twoLate.stale, true);
  assert.equal(twoLate.staleReason, "FINISHED_30M_BARS_MISSING");
  assert.equal(twoLate.state, "UP", "state is still shown, labelled stale");
  assert.equal(twoLate.freshness.ageMs, 2 * B + 3 * MIN);
  const closed = card(T0 + 10 * B, () => false); // market closed: nothing is missing
  assert.equal(closed.stale, false);
  assert.equal(closed.freshness.missingSessionBars, 0);
  const none = resolveEngine29EsActiveMove({ parent: null, bars30m: [], now: T0, sessionOpen: always });
  assert.equal(none.stale, true);
  assert.equal(none.staleReason, "NO_FINISHED_30M_BARS");
});

// ---------- evidence only ----------

test("evidence only: no buy / sell / long / short / GO words in the card", () => {
  const all = series([7010, 7020, 7030, 7040, 7046, 7030, 7015, 7000, 6995]);
  const { steps } = run(all, { from: barEnd(47) + 3 * MIN, to: barEnd(56) + 3 * MIN });
  for (const s of steps) {
    const text = JSON.stringify(s.card);
    assert.doesNotMatch(text, /\b(BUY|SELL|LONG|SHORT|GO)\b/i);
  }
});

// ---------- lane isolation ----------

const NOW = Date.parse("2026-12-10T15:03:00Z");
const buildArgs = (deps = {}, extra = {}) => ({
  now: NOW,
  marketDataBundle: { symbols: {}, summary: {} },
  structureBundle: { symbols: {} },
  groupBundle: { groups: {}, summary: {} },
  moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false, reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" } },
  engine25Participation: { available: false },
  deps: {
    buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
    buildSqueezeV2Observation: async () => ({ available: false }),
    readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }), // #833: no network
    // synthetic, no network: the 5m provider returns no bars
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: [] }), readSnapshot: () => null }),
    ...deps,
  },
  ...extra,
});

test("lane isolation: a throwing Active Move lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildActiveMoveV2: () => { throw new Error("boom"); } }));
  assert.equal(healthy.marketCharacter.vnext.cards.activeMove.schema, ENGINE29_V2_ACTIVE_MOVE_SCHEMA);
  assert.equal(healthy.marketCharacter.vnext.cards.activeMove.state, "NONE");
  const card = broken.marketCharacter.vnext.cards.activeMove;
  assert.equal(card.available, false);
  assert.equal(card.unavailableReason, "LANE_BUILD_ERROR");
  assert.equal(card.lane, "vnextActiveMove");
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.ok(!JSON.stringify(buildEngine29DownstreamContext(healthy)).includes("activeMove"));
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, cards: null } } }),
    (k, v) => (k === "generatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext.cards is identical");
});

test("lane isolation: the lane gets the live Parent, the candidate, the prior memory and now", async () => {
  let seen = null;
  const prior = { schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, move: null, lastEnded: null };
  await buildEngine29CrossMarketStress(buildArgs({ buildActiveMoveV2: (a) => { seen = a; return { schema: ENGINE29_V2_ACTIVE_MOVE_SCHEMA }; } }, { priorActiveMove: prior }));
  assert.equal(seen.now, NOW);
  assert.equal(seen.parent.reason, "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE");
  assert.equal(seen.priorMemory, prior);
  assert.deepEqual(seen.bars30m, []);
});

test("lane wiring: the card gets the foundations' finished 5m bars (same build, no extra data call)", async () => {
  let seen = null;
  let calls = 0;
  const five = [{ time: NOW - 20 * MIN, open: 7000, high: 7002, low: 6999, close: 7001 }];
  await buildEngine29CrossMarketStress(buildArgs({
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => { calls += 1; return { resolvedSymbol: "ESZ6", bars: five.map((b) => ({ ...b, time: b.time / 1000 })) }; }, readSnapshot: () => null }),
    buildActiveMoveV2: (a) => { seen = a; return { schema: ENGINE29_V2_ACTIVE_MOVE_SCHEMA }; },
  }));
  assert.equal(calls, 1, "the 5m bars are loaded once, by the foundations lane");
  assert.equal(seen.bars5m.available, true);
  assert.equal(seen.bars5m.contract, "ESZ6");
  assert.deepEqual(seen.bars5m.bars.map((b) => b.time), [five[0].time]);
  // foundations lane down -> card still builds, on the 30m fallback
  const out = await buildEngine29CrossMarketStress(buildArgs({ loadFoundationInputsV2: async () => { throw new Error("5m feed down"); } }));
  assert.equal(out.marketCharacter.vnext.foundations.unavailableReason, "LANE_BUILD_ERROR");
  assert.equal(out.marketCharacter.vnext.cards.activeMove.priceSource, "FINISHED_ES_30M_BARS_FALLBACK");
  assert.equal(out.marketCharacter.vnext.cards.activeMove.priceSourceFallbackReason, "ES_5M_NOT_LOADED");
});

test("job memory: a failed card holds the prior memory; a write error never throws", () => {
  let writes = 0;
  const w = () => { writes += 1; };
  assert.deepEqual(persistEngine29ActiveMoveMemory({ available: false, unavailableReason: "LANE_BUILD_ERROR" }, w), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
  assert.deepEqual(persistEngine29ActiveMoveMemory(null, w), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
  assert.equal(writes, 0);
  const card = resolveEngine29EsActiveMove({ parent: null, bars30m: [], now: T0, sessionOpen: always });
  assert.deepEqual(persistEngine29ActiveMoveMemory(card, w), { written: true });
  assert.equal(writes, 1);
  assert.deepEqual(persistEngine29ActiveMoveMemory(card, () => { throw new Error("disk full"); }), { written: false, reason: "WRITE_FAILED" });
});

// ---------- Case #1 (Dec 10) synthetic fixture ----------

test("Case #1 fixture run: finished 30m bars only; move start / best / end on the real Parent", () => {
  const CASE1 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/engine29Foundations/case1Dec10Synthetic.json"), "utf8"));
  assert.match(CASE1.note, /Synthetic data only/);
  // 5m fixture -> 30m bars (05:00 ... 08:00 AZ), plus 48 synthetic quiet bars before 05:00 for the Parent's baseline.
  const groups = new Map();
  for (const b of CASE1.bars) {
    const k = Math.floor(b.time / B) * B;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  const b30 = [...groups].map(([time, xs]) => ({ time, open: xs[0].open, high: Math.max(...xs.map((x) => x.high)), low: Math.min(...xs.map((x) => x.low)), close: xs.at(-1).close }));
  const first = b30[0].time;
  const hist = [];
  let p = 7200;
  for (let i = 48; i >= 1; i -= 1) {
    const c = p + (i % 2 ? 1 : -1);
    hist.push(bar(first - i * B, p, c, 0.5));
    p = c;
  }
  const all = [...hist, ...b30];
  const AZ = (hm) => Date.parse(`2026-12-10T${hm}:00-07:00`);
  let state = { parent: null, memory: null };
  const steps = [];
  for (let now = AZ("05:33"); now <= AZ("08:33"); now += 5 * MIN) {
    const r = build(all, now, state);
    state = { parent: r.parent, memory: r.memory };
    steps.push({ now, ...r });
    // finished bars only: nothing the card shows is from a bar still forming at `now`
    const lf = Date.parse(r.card.freshness.lastFinished30mBarTime);
    assert.ok(lf + B <= now);
    if (r.card.move?.bestBarTime) assert.ok(Date.parse(r.card.move.bestBarTime) + B <= now);
  }
  const est = steps.find((s) => s.card.state === "DOWN");
  assert.ok(est, "a DOWN move is established on the pre-market drift");
  assert.equal(est.card.move.startSource, "ESTABLISHING_30M_WINDOW");
  // the 06:00 bar's low (pre-market low 7,186) counts only once that bar finished at 06:30
  assert.notEqual(at(steps, AZ("06:28")).card.move.bestPrice, 7186);
  assert.equal(at(steps, AZ("06:33")).card.move.bestPrice, 7186);
  // the 07:00 bar (sweep low 7,180, close back above) finishes 07:30: the Parent ends the move on give-back,
  // and the ended move's best low includes that sweep low
  const end = at(steps, AZ("07:33")).card;
  assert.equal(end.state, "NONE");
  assert.equal(end.lastEnded.endReason, "GIVE_BACK");
  assert.equal(end.lastEnded.bestPrice, 7180);
  assert.equal(end.lastEnded.startPrice, est.card.move.startPrice);
  // the 30m Parent is not a fast lane: 07:30-07:40 squeeze and 08:00 breakdown leave it at NONE (kept rule, Step 5)
  assert.equal(at(steps, AZ("08:33")).card.state, "NONE");
});

test("Case #1 fixture run on finished 5m bars: same states, best low arrives 5 min after its 5m bar instead of 30", () => {
  const CASE1 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/engine29Foundations/case1Dec10Synthetic.json"), "utf8"));
  const groups = new Map();
  for (const b of CASE1.bars) {
    const k = Math.floor(b.time / B) * B;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(b);
  }
  const b30 = [...groups].map(([time, xs]) => ({ time, open: xs[0].open, high: Math.max(...xs.map((x) => x.high)), low: Math.min(...xs.map((x) => x.low)), close: xs.at(-1).close }));
  const hist = [];
  let p = 7200;
  for (let i = 48; i >= 1; i -= 1) {
    const c = p + (i % 2 ? 1 : -1);
    hist.push(bar(b30[0].time - i * B, p, c, 0.5));
    p = c;
  }
  const all = [...hist, ...b30];
  const AZ = (hm) => Date.parse(`2026-12-10T${hm}:00-07:00`);
  let state = { parent: null, memory: null };
  const steps = [];
  for (let now = AZ("05:33"); now <= AZ("08:33"); now += 5 * MIN) {
    const r = build(all, now, state, { contract: "ESZ6", bars5m: { available: true, reason: null, contract: "ESZ6", bars: CASE1.bars.filter((b) => b.time <= now), freshness: { status: "OK" } } });
    state = { parent: r.parent, memory: r.memory };
    steps.push({ now, ...r });
    assert.equal(r.card.priceSource, "FINISHED_ES_5M_BARS");
    if (r.card.move?.bestBarTime) assert.ok(Date.parse(r.card.move.bestBarTime) + FIVE <= now, "finished 5m bars only");
  }
  // pre-market low 7,186 is in the 06:10 5m bar: shown from 06:18 (first build after 06:15), not 06:33
  assert.notEqual(at(steps, AZ("06:13")).card.move.bestPrice, 7186);
  assert.equal(at(steps, AZ("06:18")).card.move.bestPrice, 7186);
  const end = at(steps, AZ("07:33")).card;
  assert.equal(end.lastEnded.endReason, "GIVE_BACK");
  assert.equal(end.lastEnded.bestPrice, 7180, "sweep low from the 07:15 5m bar");
  assert.equal(at(steps, AZ("08:33")).card.state, "NONE", "state still only from the 30m Parent");
});

// ---------- best price on finished 5m bars (manager, #825) ----------

const FIVE = 5 * MIN;
const five = (time, open, close, wick = 0.25) => bar(time, open, close, wick);
const fiveInput = (bars, extra = {}) => ({ available: true, reason: null, contract: "ESZ6", bars, freshness: { status: "OK" }, ...extra });
const upMemory = (extra = {}) => ({ schema: ENGINE29_V2_ACTIVE_MOVE_MEMORY_SCHEMA, rollBlock: null, lastEnded: null,
  move: { direction: "UP", establishedBarTime: iso(T0), establishedAt: iso(T0 + B + 3 * MIN), contract: "ESZ6", startPrice: 7000, startBarTime: iso(T0 - 4 * B), startSource: "ESTABLISHING_30M_WINDOW", bestPrice: 7040, bestBarTime: iso(T0), ...extra } });
const upParent = { active: true, direction: "UP", establishedBarTime: T0, latestTime: T0, latestClose: 7038, reason: "PARENT_PERSISTED_THROUGH_COMPLETED_30M_PAUSE" };
const thirty = [bar(T0 - 4 * B, 7000, 7000), bar(T0, 7030, 7038, 2)]; // last finished 30m bar T0 (high 7040)

test("5m: best high and latest close update every finished 5m bar, before the 30m bar finishes", () => {
  // the 30m bar T0+B is forming; its first three 5m bars are finished, the fourth is forming
  const fives = [five(T0 + B, 7038, 7044), five(T0 + B + FIVE, 7044, 7050), five(T0 + B + 2 * FIVE, 7050, 7046), five(T0 + B + 3 * FIVE, 7046, 7090)];
  const now = T0 + B + 3 * FIVE + 2 * MIN;
  const c = resolveEngine29EsActiveMove({ parent: upParent, bars30m: [...thirty, bar(T0 + B, 7038, 7090)], contract: "ESZ6", bars5m: fiveInput(fives), priorMemory: upMemory(), now, sessionOpen: always });
  assert.equal(c.state, "UP");
  assert.equal(c.priceSource, "FINISHED_ES_5M_BARS");
  assert.equal(c.priceSourceFallbackReason, null);
  assert.equal(c.move.bestPrice, 7050.25, "best high of the finished 5m bars; the forming 5m bar (7090) is ignored");
  assert.equal(c.move.bestBarTime, iso(T0 + B + FIVE));
  assert.equal(c.move.latestClose, 7046);
  assert.equal(c.move.latestBarTime, iso(T0 + B + 2 * FIVE));
  assert.deepEqual(c.move.points, { startToBest: 50.25, startToLatest: 46, giveBackFromBest: 4.25 });
  assert.equal(c.freshness.lastFinished30mBarTime, iso(T0), "the 30m clock (Parent) is unchanged");
  assert.equal(c.freshness.lastFinishedPriceBarTime, iso(T0 + B + 2 * FIVE));
});

test("5m: bars inside the start bar (before the start price existed) never count", () => {
  const mem = upMemory({ bestPrice: null, bestBarTime: null });
  const fives = [five(T0 - 4 * B + FIVE, 7000, 7100), five(T0 - 3 * B, 7000, 7010)];
  const c = resolveEngine29EsActiveMove({ parent: upParent, bars30m: thirty, contract: "ESZ6", bars5m: fiveInput(fives), priorMemory: mem, now: T0 + B + MIN, sessionOpen: always });
  assert.equal(c.move.bestPrice, 7010.25);
});

test("5m fallback: missing, refused, other contract or stale 5m -> finished 30m bars, labelled", () => {
  const fives = [five(T0 + B, 7038, 7060)];
  const now = T0 + B + 2 * FIVE;
  const run5 = (bars5m) => resolveEngine29EsActiveMove({ parent: upParent, bars30m: thirty, contract: "ESZ6", bars5m, priorMemory: upMemory(), now, sessionOpen: always });
  const cases = [
    [null, "ES_5M_NOT_LOADED"],
    [fiveInput([], { available: false, reason: "ES_5M_CONTRACT_DIFFERS_FROM_ANCHOR" }), "ES_5M_CONTRACT_DIFFERS_FROM_ANCHOR"],
    [fiveInput(fives, { available: false, reason: "ES_5M_FETCH_FAILED" }), "ES_5M_FETCH_FAILED"],
    [fiveInput(fives, { contract: "ESH7" }), "ES_5M_CONTRACT_DIFFERS_FROM_30M"],
    [fiveInput(fives, { freshness: { status: "STALE" } }), "ES_5M_STALE"],
    [fiveInput([]), "ES_5M_NO_FINISHED_BARS"],
  ];
  for (const [input, why] of cases) {
    const c = run5(input);
    assert.equal(c.priceSource, "FINISHED_ES_30M_BARS_FALLBACK", why);
    assert.equal(c.priceSourceFallbackReason, why);
    assert.equal(c.move.bestPrice, 7040, `${why}: 5m prices not used`);
    assert.equal(c.move.latestClose, 7038);
    assert.equal(c.state, "UP", "state still from the Parent");
  }
});

// ---------- contract roll (manager, #825) ----------

test("contract roll: the move ends as CONTRACT_ROLL, prices never mixed, no card move until a NEW Parent move", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-roll-"));
  const file = path.join(dir, "m.json");
  // new contract ESH7 trades ~60 pts higher: its highs must never become the ESZ6 move's best
  const h7 = [bar(T0 + 2 * B, 7100, 7105), bar(T0 + 3 * B, 7105, 7110)];
  const fivesH7 = [five(T0 + 4 * B, 7110, 7120)];
  const rolled = resolveEngine29EsActiveMove({ parent: { ...upParent, latestTime: T0 + 3 * B, latestClose: 7110 }, bars30m: h7, contract: "ESH7",
    bars5m: fiveInput(fivesH7, { contract: "ESH7" }), priorMemory: upMemory(), now: T0 + 4 * B + FIVE, sessionOpen: always });
  assert.equal(rolled.state, "NONE");
  assert.equal(rolled.move, null);
  assert.equal(rolled.contract, "ESH7");
  assert.equal(rolled.lastEnded.endReason, "CONTRACT_ROLL");
  assert.equal(rolled.lastEnded.contract, "ESZ6");
  assert.equal(rolled.lastEnded.toContract, "ESH7");
  assert.equal(rolled.lastEnded.startPrice, 7000);
  assert.equal(rolled.lastEnded.bestPrice, 7040, "old best kept; no ESH7 price used");
  assert.equal(rolled.lastEnded.endClose, null);
  assert.equal(rolled.lastEnded.points.startToBest, 40);
  assert.deepEqual(rolled.waitingAfterContractRoll, { direction: "UP", establishedBarTime: iso(T0), fromContract: "ESZ6", toContract: "ESH7" });
  writeEngine29ActiveMoveMemory(activeMoveMemoryFromCard(rolled), file);

  // the same Parent move continues on the next builds (and after a restart): still NONE
  const again = resolveEngine29EsActiveMove({ parent: { ...upParent, reason: "PARENT_CONTINUED_BY_QUALIFIED_30M_MOVE" }, bars30m: h7, contract: "ESH7",
    bars5m: fiveInput(fivesH7, { contract: "ESH7" }), priorMemory: readEngine29ActiveMoveMemory(file), now: T0 + 4 * B + 2 * FIVE, sessionOpen: always });
  assert.equal(again.state, "NONE");
  assert.equal(again.lastEnded.endReason, "CONTRACT_ROLL");
  assert.ok(again.waitingAfterContractRoll);

  // the Parent ends that move: the wait clears
  const ended = resolveEngine29EsActiveMove({ parent: { active: false, direction: "FLAT", reason: "PARENT_INVALIDATED_BY_COMPLETED_30M_RETRACEMENT" }, bars30m: h7, contract: "ESH7",
    priorMemory: activeMoveMemoryFromCard(again), now: T0 + 5 * B, sessionOpen: always });
  assert.equal(ended.waitingAfterContractRoll, null);
  assert.equal(ended.lastEnded.endReason, "CONTRACT_ROLL", "nothing new ended");

  // a NEW Parent move in ESH7 starts a new card move with its own start and contract
  const newParent = { active: true, direction: "DOWN", establishedBarTime: T0 + 8 * B, establishedAt: iso(T0 + 9 * B + 3 * MIN), latestTime: T0 + 8 * B, latestClose: 7080, reason: "PARENT_ESTABLISHED_FROM_QUALIFIED_30M_MOVE" };
  const cand = { active: true, direction: "DOWN", latestTime: T0 + 8 * B, anchorTime: T0 + 4 * B, anchorClose: 7120 };
  const fresh = resolveEngine29EsActiveMove({ parent: newParent, candidate: cand, bars30m: [...h7, bar(T0 + 8 * B, 7090, 7080)], contract: "ESH7",
    bars5m: fiveInput([five(T0 + 9 * B, 7080, 7076)], { contract: "ESH7" }), priorMemory: activeMoveMemoryFromCard(ended), now: T0 + 9 * B + FIVE, sessionOpen: always });
  assert.equal(fresh.state, "DOWN");
  assert.equal(fresh.move.contract, "ESH7");
  assert.equal(fresh.move.startPrice, 7120);
  assert.equal(fresh.move.bestPrice, 7075.75);
  assert.equal(fresh.waitingAfterContractRoll, null);
  assert.equal(activeMoveMemoryFromCard(fresh).move.contract, "ESH7", "contract stored with the start price");
});

test("contract roll: a Parent move established after the roll (in the new contract) is shown at once", () => {
  const parent = { active: true, direction: "UP", establishedBarTime: T0 + 6 * B, establishedAt: iso(T0 + 7 * B), latestTime: T0 + 6 * B, latestClose: 7130, reason: "PARENT_REVERSED_BY_QUALIFIED_OPPOSITE_30M_MOVE" };
  const mem = { ...upMemory(), move: { ...upMemory().move, direction: "DOWN" } };
  const cand = { active: true, direction: "UP", latestTime: T0 + 6 * B, anchorTime: T0 + 2 * B, anchorClose: 7100 };
  const c = resolveEngine29EsActiveMove({ parent, candidate: cand, bars30m: [bar(T0 + 6 * B, 7120, 7130)], contract: "ESH7", priorMemory: mem, now: T0 + 7 * B + MIN, sessionOpen: always });
  assert.equal(c.state, "UP");
  assert.equal(c.move.contract, "ESH7");
  assert.equal(c.move.startPrice, 7100);
  assert.equal(c.lastEnded.endReason, "CONTRACT_ROLL");
  assert.equal(c.waitingAfterContractRoll, null);
});
