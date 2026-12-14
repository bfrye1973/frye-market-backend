// Engine 29 Squeeze card (issue #842) — SHADOW ONLY. Synthetic data only.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  resolveEngine29Squeeze,
  squeezeMemoryFromCard,
  normalRangeAt,
  participationAt,
  ENGINE29_V2_SQUEEZE_SCHEMA,
  ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA,
  WATCH_MAX_BARS,
  FADE_BARS,
  TOD_MIN_SAMPLES,
  ENGINE18_OTHER_SIDE_ABSORBING,
} from "../logic/engine29/v2/buildSqueeze.js";
import { resolveEngine29LevelsTraps, levelsTrapsMemoryFromCard, ENGINE29_V2_LEVELS_TRAPS_SCHEMA, WARNING_EXPIRY_BARS } from "../logic/engine29/v2/buildLevelsTraps.js";
import { readEngine29SqueezeMemory, writeEngine29SqueezeMemory } from "../logic/engine29/v2/squeezeStore.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { persistEngine29SqueezeMemory } from "../jobs/updateEngine29CrossMarketStress.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CASE1 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/engine29Foundations/case1Dec10Synthetic.json"), "utf8"));
const MIN = 60 * 1000;
const AZ = (hm) => Date.parse(`2026-12-10T${hm}:00-07:00`);
const azOf = (iso) => new Date(Date.parse(iso) - 7 * 3600 * 1000).toISOString().slice(11, 16);
const T0 = AZ("06:00"); // 08:00 ET
const at = (i) => T0 + i * 5 * MIN;
const closeOf = (i) => at(i) + 5 * MIN;
const isoAt = (i) => new Date(at(i)).toISOString();
const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

// Synthetic prior session (Dec 8 19:00 ET -> Dec 9 17:00 ET; starts late on
// purpose so it is never a "prior session" level). Range by ET time of day.
function priorSession(rangeFor = () => 4) {
  const out = [];
  for (let t = Date.parse("2026-12-08T19:00:00-05:00"); t < Date.parse("2026-12-09T17:00:00-05:00"); t += 5 * MIN) {
    const d = new Date(t - 5 * 3600 * 1000);
    const r = rangeFor(d.getUTCHours() * 60 + d.getUTCMinutes());
    out.push({ time: t, open: 7000, high: 7000 + r / 2, low: 7000 - r / 2, close: 7000 });
  }
  return out;
}
// Case #1 profile (synthetic): overnight 4, 09:00-09:30 ET 5, 09:30-10:30 ET 12, rest of RTH 7.
const caseProfile = (m) => (m >= 570 && m < 630 ? 12 : m >= 540 && m < 570 ? 5 : m >= 630 && m < 960 ? 7 : 4);
const PRIOR = priorSession(); // normal range 4 at every time of day

// Current session from 08:00 ET: quiet bars hold the last close (close
// unchanged -> no run), +-2 pts around it.
const Q = { open: 7000, high: 7002, low: 6998, close: 7000 };
function series(special = {}, count = 16) {
  const out = [];
  let c = 7000;
  for (let i = 0; i < count; i += 1) {
    out.push({ time: at(i), ...(special[i] || { open: c, high: c + 2, low: c - 2, close: c }) });
    c = out.at(-1).close;
  }
  return [...PRIOR, ...out];
}
// Mirror a price around 7000 (UP <-> DOWN).
const mir = (p) => 14000 - p;
const mirror = (sp) => Object.fromEntries(Object.entries(sp).map(([k, b]) => [k, {
  ...(b.open !== undefined ? { open: mir(b.open) } : {}), high: mir(b.low ?? Q.low), low: mir(b.high ?? Q.high), close: mir(b.close ?? Q.close),
}]));

// UP: WATCH at 5, ACTIVE at 6, new best at 7.
const UP = {
  5: { open: 7000, high: 7009, low: 6999.5, close: 7009 },
  6: { open: 7009, high: 7018.5, low: 7008.5, close: 7018 },
  7: { open: 7018, high: 7026, low: 7017, close: 7025 },
};
const withUp = (more = {}) => ({ ...UP, ...more });
const STALL8 = { 8: { open: 7025, high: 7024, low: 7015, close: 7016 } };
const FAIL9 = { 9: { open: 7016, high: 7017, low: 7006, close: 7008 } }; // below last higher low 7008.5

const bars5m = (bars, { contract = "ESH7", status = "OK" } = {}) => ({ available: true, reason: null, contract, bars, freshness: { status } });
const submicro = (prices, publishedAt = "2026-12-10T00:00:00Z") => ({ available: true, levels: prices.map((price) => ({ price })), levelCount: prices.length, publishedAt });
const zone = () => ({ available: true, inZone: true, zones: [{ id: "Z1", low: 6990, high: 7040, midline: 7015 }] });

function build(bars, now, { memory = null, contract = "ESH7", status = "OK", ...rest } = {}) {
  const card = resolveEngine29Squeeze({ bars5m: bars5m(bars, { contract, status }), priorMemory: memory, now, ...rest });
  return { card, memory: squeezeMemoryFromCard(card, memory) };
}
// One build a minute after each bar closes (bars of the current session), memory carried through.
function steps(bars, opts = {}, upTo = 16) {
  let memory = opts.memory ?? null;
  const events = [];
  const cards = [];
  let card = null;
  for (let i = 0; i < upTo; i += 1) {
    ({ card, memory } = build(bars, closeOf(i) + MIN, { ...opts, memory }));
    events.push(...card.newEvents);
    cards.push(card);
  }
  return { events, card, cards, memory };
}
const path_ = (events) => events.map((e) => `${e.direction}:${e.from}->${e.to}@${(Date.parse(e.barTime) - T0) / (5 * MIN)}`);

// ---------- baseline ----------

test("normal range = median 5m range at the same time of day in earlier sessions; too little history -> no squeeze", () => {
  const bars = series(withUp());
  const tods = bars.map((b) => { const d = new Date(b.time - 5 * 3600 * 1000); return d.getUTCHours() * 60 + d.getUTCMinutes(); });
  const n = normalRangeAt(bars, tods, bars.length - 16 + 5);
  assert.equal(n.available, true);
  assert.equal(n.pts, 4);
  assert.equal(n.samples, 13, "+-30 min = 13 bars of one prior session");
  const noHistory = series(withUp()).slice(PRIOR.length);
  const { events, card } = steps(noHistory);
  assert.deepEqual(events, []);
  assert.equal(card.sources.baseline.reason, "TOD_BASELINE_TOO_FEW_BARS");
  assert.ok(card.sources.baseline.samples < TOD_MIN_SAMPLES);
});

// ---------- states, both directions ----------

test("UP: NONE -> WATCH -> ACTIVE -> AT_RISK (stall) -> FAILED (close below the last higher low)", () => {
  const { events: all } = steps(series(withUp({ ...STALL8, ...FAIL9 })), {}, 10);
  const events = all.filter((e) => e.direction === "UP");
  assert.deepEqual(path_(events), ["UP:NONE->WATCH@5", "UP:WATCH->ACTIVE@6", "UP:ACTIVE->AT_RISK@8", "UP:AT_RISK->FAILED@9"]);
  // the failing bar is itself a fast drop (25 -> 08 in two closes): a DOWN squeeze may start on it
  assert.deepEqual(path_(all.filter((e) => e.direction === "DOWN")), ["DOWN:NONE->ACTIVE@9"]);
  const [watch, active, risk, failed] = events;
  assert.equal(watch.raw.moveMult, 2.25);
  assert.equal(watch.raw.normalRangePts, 4);
  assert.equal(active.raw.consecutiveCloses, 2);
  assert.equal(active.raw.moveMult, 4.5);
  assert.deepEqual(risk.reasons.map((r) => r.reason), ["STALL"]);
  assert.equal(failed.reasons[0].reason, "CLOSED_PAST_LAST_HIGHER_LOW");
  assert.equal(failed.raw.lastHigherLow, 7008.5, "low of bar 6, confirmed when bar 7 did not trade below it");
  assert.equal(failed.raw.closeVsLastHigherLowPts, -0.5);
  // a close 6.5 pts above the last higher low (7,008.5) holds: still AT_RISK
  const held = steps(series(withUp({ ...STALL8, 9: { open: 7016, high: 7016.5, low: 7012, close: 7015 } })), {}, 10).card;
  assert.equal(held.state, "AT_RISK");
  const failCard = steps(series(withUp({ ...STALL8, ...FAIL9 })), {}, 10).card;
  assert.equal(failCard.last.state, "FAILED");
  assert.equal(failCard.last.endReason, "CLOSED_PAST_LAST_HIGHER_LOW");
  assert.equal(failCard.state, "ACTIVE", "the new DOWN squeeze is the card's state; the failed one is `last`");
  assert.equal(failCard.direction, "DOWN");
});

test("DOWN (mirror): WATCH -> ACTIVE -> AT_RISK (stall) -> FAILED (close above the last lower high)", () => {
  const events = steps(series(mirror(withUp({ ...STALL8, ...FAIL9 })))).events.filter((e) => e.direction === "DOWN");
  assert.deepEqual(path_(events), ["DOWN:NONE->WATCH@5", "DOWN:WATCH->ACTIVE@6", "DOWN:ACTIVE->AT_RISK@8", "DOWN:AT_RISK->FAILED@9"]);
  assert.equal(events[3].reasons[0].reason, "CLOSED_PAST_LAST_LOWER_HIGH");
  assert.equal(events[3].raw.lastHigherLow, mir(7008.5));
});

test("ENDED vs FAILED: no new best for FADE_BARS bars and no failure -> ENDED (NO_NEW_EXTREME)", () => {
  const flat = {};
  for (let i = 8; i < 8 + FADE_BARS; i += 1) flat[i] = { open: 7025, high: 7025.5, low: 7021, close: 7025 };
  const { events, card } = steps(series(withUp(flat)));
  assert.deepEqual(path_(events), ["UP:NONE->WATCH@5", "UP:WATCH->ACTIVE@6", `UP:ACTIVE->ENDED@${7 + FADE_BARS}`]);
  assert.equal(events.at(-1).reasons[0].reason, "NO_NEW_EXTREME");
  assert.ok(!events.some((e) => e.to === "FAILED"));
  assert.equal(card.last.state, "ENDED");
});

test("WATCH ends without becoming ACTIVE: run broke, or not confirmed within WATCH_MAX_BARS", () => {
  const broke = steps(series({ 5: UP[5], 6: { open: 7009, high: 7010, low: 7004, close: 7005 } })).events;
  assert.deepEqual(path_(broke), ["UP:NONE->WATCH@5", "UP:WATCH->ENDED@6"]);
  assert.equal(broke[1].reasons[0].reason, "WATCH_RUN_BROKE");
  // slow closes after a WATCH: never 4x at 1x speed
  const slow = { 5: UP[5] };
  for (let i = 6; i < 6 + WATCH_MAX_BARS; i += 1) slow[i] = { open: 7009, high: 7010 + (i - 6), low: 7008, close: 7009.25 + (i - 6) * 0.25 };
  const ev = steps(series(slow)).events;
  assert.deepEqual(path_(ev), ["UP:NONE->WATCH@5", `UP:WATCH->ENDED@${5 + WATCH_MAX_BARS}`]);
  assert.equal(ev[1].reasons[0].reason, "WATCH_NOT_CONFIRMED");
});

test("a slow grind (many small closes) never reaches WATCH: speed floor", () => {
  const grind = {};
  for (let i = 1; i < 14; i += 1) grind[i] = { open: 7000 + i - 1, high: 7000 + i + 0.5, low: 7000 + i - 1.5, close: 7000 + i };
  const { events } = steps(series(grind));
  assert.deepEqual(events, [], "13 pts over 13 bars = 0.25x normal per bar");
});

test("AT_RISK -> ACTIVE again when a 5m close gets past the risk extreme (RECOVERED)", () => {
  const sp = withUp({ 8: { open: 7025, high: 7024, low: 7018, close: 7020 }, 9: { open: 7020, high: 7030, low: 7019, close: 7028 } });
  const { events, card } = steps(series(sp), {}, 11);
  assert.deepEqual(path_(events), ["UP:NONE->WATCH@5", "UP:WATCH->ACTIVE@6", "UP:ACTIVE->AT_RISK@8", "UP:AT_RISK->ACTIVE@9"]);
  assert.equal(events[3].reasons[0].recoverBeyond, 7026);
  assert.equal(card.state, "ACTIVE");
  assert.equal(card.current.atRisk, null);
});

// ---------- each AT_RISK reason ----------

test("AT_RISK reason LEVEL_REACHED: a level ahead of the squeeze reached (within 1 pt), not closed past", () => {
  const sp = withUp({ 8: { open: 7025, high: 7029.5, low: 7022, close: 7027 } });
  const { events } = steps(series(sp), { submicro: submicro([7030]) }, 10);
  const risk = events.find((e) => e.to === "AT_RISK");
  assert.equal((Date.parse(risk.barTime) - T0) / (5 * MIN), 8);
  assert.deepEqual(risk.reasons.map((r) => r.reason), ["LEVEL_REACHED"]);
  assert.equal(risk.reasons[0].level, 7030);
  assert.deepEqual(risk.reasons[0].levelSources, ["ENGINE22_SUBMICRO"]);
  assert.equal(risk.reasons[0].pastLevelPts, -0.5);
  // closed past the level -> not "ran into" it
  const through = steps(series(withUp({ 8: { open: 7025, high: 7032, low: 7022, close: 7031 } })), { submicro: submicro([7030]) }, 10).events;
  assert.ok(!through.some((e) => e.to === "AT_RISK"));
});

const trapsCard = (events) => ({ schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA, available: true, newEvents: events, recentEvents: [] });
const PROGRESS8 = { 8: { open: 7025, high: 7029, low: 7022, close: 7028 } };

test("AT_RISK reason TRAP_AGAINST: BUYERS_TRAPPED during an UP squeeze (SELLERS_TRAPPED / other contract ignored)", () => {
  const traps = trapsCard([
    { id: "t1", type: "BUYERS_TRAPPED", barTime: isoAt(8), contract: "ESH7", level: 7027, levelSources: ["SWING_HIGH_5M"] },
    { id: "t2", type: "SELLERS_TRAPPED", barTime: isoAt(7), contract: "ESH7", level: 7016, levelSources: ["X"] },
    { id: "t3", type: "BUYERS_TRAPPED", barTime: isoAt(7), contract: "ESZ6", level: 7024, levelSources: ["X"] },
  ]);
  const { events } = steps(series(withUp(PROGRESS8)), { levelsTraps: traps }, 10);
  const risk = events.find((e) => e.to === "AT_RISK");
  assert.equal((Date.parse(risk.barTime) - T0) / (5 * MIN), 8);
  assert.deepEqual(risk.reasons.map((r) => [r.reason, r.trapEventId]), [["TRAP_AGAINST", "t1"]]);
  // DOWN mirror: SELLERS_TRAPPED counts
  const down = trapsCard([{ id: "d1", type: "SELLERS_TRAPPED", barTime: isoAt(8), contract: "ESH7", level: mir(7027), levelSources: ["X"] }]);
  const ev = steps(series(mirror(withUp(PROGRESS8))), { levelsTraps: down }, 10).events;
  assert.deepEqual(ev.find((e) => e.to === "AT_RISK").reasons.map((r) => r.reason), ["TRAP_AGAINST"]);
});

test("#856: TRAP_AGAINST ignores a trap that points against the ES Active Move (logged); WITH_MOVE / no relation still count", () => {
  const t = (id, relationToMove) => ({ id, type: "BUYERS_TRAPPED", barTime: isoAt(8), contract: "ESH7", level: 7027, levelSources: ["SWING_HIGH_5M"], ...(relationToMove ? { relationToMove } : {}) });
  // BUYERS_TRAPPED during an UP Active Move points against it: WEAK, not a risk reason.
  const against = steps(series(withUp(PROGRESS8)), { levelsTraps: trapsCard([t("a1", "AGAINST_MOVE")]) }, 10);
  assert.ok(!against.events.some((e) => e.to === "AT_RISK"), "a weak trap does not put the squeeze AT_RISK");
  const ignored = against.cards.flatMap((c) => c.ignoredTrapsAgainstMove);
  assert.deepEqual(ignored.map((x) => [x.trapEventId, x.relationToMove, x.barTime]), [["a1", "AGAINST_MOVE", isoAt(8)]]);
  // WITH_MOVE (e.g. during a DOWN move), NO_ACTIVE_MOVE, MOVE_UNKNOWN and pre-#856 events (no field) count as before.
  for (const rel of ["WITH_MOVE", "NO_ACTIVE_MOVE", "MOVE_UNKNOWN", null]) {
    const r = steps(series(withUp(PROGRESS8)), { levelsTraps: trapsCard([t("w1", rel)]) }, 10);
    const risk = r.events.find((e) => e.to === "AT_RISK");
    assert.deepEqual(risk.reasons.map((x) => [x.reason, x.trapEventId, x.relationToMove]), [["TRAP_AGAINST", "w1", rel]], String(rel));
    assert.deepEqual(r.cards.flatMap((c) => c.ignoredTrapsAgainstMove), []);
  }
});

// Engine 18 records for the 5 minutes of bar i (compact shape of readEngine18LevelRecord).
function e18(i, { type = "CEILING_DEFENDED", contract = "ESH7", gap = false, minutes = [1, 2, 3, 4, 5] } = {}) {
  const openS = at(i) / 1000;
  const records = minutes.map((m) => {
    const t = openS + m * 60;
    return { t, recordedAt: t + 12, contract, health: { connected: true, lastTradeAt: gap ? t - 120 : t - 1 }, currentRead: { tone: "NEUTRAL", type }, lines: [] };
  });
  return { available: true, reason: null, records, contract, windowFrom: null, lastRecordT: null, lastRecordedAt: null, fetch: null };
}

test("Engine 18 is proof, not a trigger: CEILING_DEFENDED in the bar never changes a state; otherSideAbsorbing is logged", () => {
  const plain = steps(series(withUp(PROGRESS8)), {}, 10).events;
  const withE18 = steps(series(withUp(PROGRESS8)), { engine18: e18(8) }, 10);
  assert.deepEqual(path_(withE18.events), path_(plain), "same states with or without the read");
  assert.ok(!withE18.events.some((e) => e.to === "AT_RISK"));
  // proof on the card for the latest bar against the live squeeze
  const card = steps(series(withUp(PROGRESS8)), { engine18: e18(8) }, 9).card;
  assert.equal(card.state, "ACTIVE");
  assert.equal(card.engine18Proof.otherSideAbsorbing, true);
  assert.equal(card.engine18Proof.absorbing.length, 5);
  assert.deepEqual([card.engine18Proof.flow, card.engine18Proof.walls], ["NOT_AVAILABLE", "NOT_AVAILABLE"]);
  // proof on the event: a stall bar with CEILING_DEFENDED is AT_RISK for the stall only
  const risk = steps(series(withUp(STALL8)), { engine18: e18(8, { type: "CEILING_DEFENDED" }) }, 10).events.find((e) => e.to === "AT_RISK");
  assert.deepEqual(risk.reasons.map((r) => r.reason), ["STALL"]);
  assert.equal(risk.engine18Proof.otherSideAbsorbing, true);
  // DOWN reads FLOOR_DEFENDED only; CEILING_DEFENDED is not "other side" for DOWN
  const dn = (type) => steps(series(mirror(withUp(STALL8))), { engine18: e18(8, { type }) }, 10).events.find((e) => e.to === "AT_RISK").engine18Proof.otherSideAbsorbing;
  assert.equal(dn("FLOOR_DEFENDED"), true);
  assert.equal(dn("CEILING_DEFENDED"), false);
  // exact names only (#844: Engine 18 has no *_CLUSTER or ABSORPTION_SELLERS types)
  assert.deepEqual(ENGINE18_OTHER_SIDE_ABSORBING, { UP: ["CEILING_DEFENDED"], DOWN: ["FLOOR_DEFENDED"] });
  assert.equal(dn("FLOOR_DEFENDED_CLUSTER"), false);
  for (const type of ["CEILING_DEFENDED_CLUSTER", "ABSORPTION", "ABSORPTION_SELLERS", "NO_DEFENSE", "ceiling_defended", "SOMETHING_NEW"]) {
    const ev = steps(series(withUp(STALL8)), { engine18: e18(8, { type }) }, 10).events.find((e) => e.to === "AT_RISK");
    assert.equal(ev.engine18Proof.otherSideAbsorbing, false, type);
  }
});

test("Engine 18 gap / no data / other contract: otherSideAbsorbing NO_DATA, labelled on the event, never a trigger", () => {
  const plain = path_(steps(series(withUp(STALL8)), {}, 10).events);
  for (const engine18 of [e18(8, { gap: true }), e18(8, { contract: "ESZ6" }), { available: false, reason: "ENGINE18_FETCH_FAILED", records: [] }, null]) {
    const { events } = steps(series(withUp(STALL8)), { engine18 }, 10);
    assert.deepEqual(path_(events), plain);
    assert.equal(events.find((e) => e.to === "AT_RISK").engine18Proof.otherSideAbsorbing, "NO_DATA");
  }
  const gapEv = steps(series(withUp(PROGRESS8)), { engine18: e18(6, { gap: true }) }, 10).events.find((e) => e.to === "ACTIVE");
  assert.equal(gapEv.engine18Proof.gapMinutes, 5);
  assert.ok(gapEv.engine18Proof.minutes.every((m) => m.gap === true && m.gapReason === "NO_TRADE_FOR_OVER_60S"));
  const missing = steps(series(withUp(PROGRESS8)), { engine18: e18(6, { minutes: [1, 2] }) }, 10).events.find((e) => e.to === "ACTIVE");
  assert.deepEqual(missing.engine18Proof.minutes.map((m) => m.gapReason), [null, null, "RECORD_MISSING", "RECORD_MISSING", "RECORD_MISSING"]);
  assert.equal(missing.engine18Proof.minutes[3].currentRead, null, "missing minute = no data, never a made-up read");
  assert.equal(missing.engine18Proof.otherSideAbsorbing, true, "the 2 usable minutes still count as proof");
  const none = steps(series(withUp(PROGRESS8)), { engine18: null }, 10).events[0];
  assert.deepEqual([none.engine18Proof.available, none.engine18Proof.reason, none.engine18Proof.flow, none.engine18Proof.otherSideAbsorbing],
    [false, "ENGINE18_NOT_LOADED", "NOT_AVAILABLE", "NO_DATA"]);
});

test("AT_RISK reason STALL: lower high after the run and a close with no progress", () => {
  const { events } = steps(series(withUp(STALL8)), {}, 10);
  const risk = events.find((e) => e.to === "AT_RISK");
  assert.deepEqual(risk.reasons.map((r) => [r.reason, r.best, r.barExtreme]), [["STALL", 7026, 7024]]);
});

// ---------- in-zone warnings ----------

test("in zone: AT_RISK sets LONG_RISK, FAILED refreshes it, it expires WARNING_EXPIRY_BARS bars later; out of zone no flag", () => {
  const bars = series(withUp({ ...STALL8, ...FAIL9 }), 20);
  const flags = {};
  let memory = null;
  for (let i = 0; i < 20; i += 1) {
    const r = build(bars, closeOf(i) + MIN, { zoneGate: zone(), memory });
    memory = r.memory;
    flags[i] = r.card.warnings.LONG_RISK;
    if (i === 8) assert.equal(r.card.newEvents.find((e) => e.to === "AT_RISK").warning, "LONG_RISK");
    if (i === 9) assert.equal(r.card.warnings.active[0].setBy, "FAILED");
  }
  assert.equal(flags[7], false);
  assert.equal(flags[8], true);
  assert.equal(flags[9 + WARNING_EXPIRY_BARS - 1], true);
  assert.equal(flags[9 + WARNING_EXPIRY_BARS], false);
  assert.equal(memory.recentlyCleared.at(-1).clearReason, "EXPIRED_AFTER_N_BARS");
  // no gate / out of zone -> no flag, event inZone false / null
  const out = steps(series(withUp({ ...STALL8, ...FAIL9 })), { zoneGate: { ...zone(), inZone: false } }).events;
  assert.ok(out.every((e) => e.warning === null && e.inZone === false));
  // DOWN squeeze in zone -> SHORT_RISK
  const d = steps(series(mirror(withUp(STALL8))), { zoneGate: zone() }, 10).card;
  assert.equal(d.warnings.SHORT_RISK, true);
  assert.equal(d.warnings.LONG_RISK, false);
});

test("in zone: a warning clears on a close past the squeeze's best; catch-up (old) bars never set one", () => {
  const sp = withUp({ 8: { open: 7025, high: 7024, low: 7018, close: 7020 }, 9: { open: 7020, high: 7030, low: 7019, close: 7028 } });
  const { memory, card } = steps(series(sp), { zoneGate: zone() }, 10);
  assert.equal(card.warnings.LONG_RISK, false);
  assert.equal(memory.recentlyCleared.at(-1).clearReason, "CLOSED_BEYOND_SQUEEZE_BEST");
  const catchUp = build(series(withUp(STALL8)), closeOf(15) + MIN, { zoneGate: zone() }).card;
  const risk = catchUp.newEvents.find((e) => e.to === "AT_RISK");
  assert.equal(risk.live, false);
  assert.equal(risk.inZone, null);
  assert.equal(catchUp.warnings.LONG_RISK, false);
});

// ---------- Engine 25 participation: logged, never gates ----------

const e25 = ({ up = 340, down = 660, ts = "2026-12-10T13:00:00Z", state = "FRESH" } = {}) => ({
  contractValid: true,
  participation: { upDown: { intradayUp: up, intradayDown: down }, breadth: { score: 41.5, label: "BREADTH_PARTICIPATION_MIXED_WEAKENING" } },
  freshness: { state, usableForTrapConfirmation: state === "FRESH", intraday: { sourceTimestamp: ts } },
  diagnostics: { lastKnownIntraday: { sourceTimestamp: ts } },
});

test("Engine 25 % of stocks joining is logged on every state change with its timestamp, and never changes a state", () => {
  const bars = series(withUp({ ...STALL8, ...FAIL9 }));
  const low = steps(bars, { participation: e25({ up: 100, down: 900 }) }).events;
  const high = steps(bars, { participation: e25({ up: 900, down: 100 }) }).events;
  assert.deepEqual(path_(low), path_(high), "no cutoff: the % never gates");
  for (const e of low.filter((x) => x.direction === "UP")) {
    assert.equal(e.participation.available, true);
    assert.equal(e.participation.gated, false);
    assert.equal(e.participation.sourceTimestamp, "2026-12-10T13:00:00.000Z");
    assert.equal(e.participation.joiningPct, 10);
    assert.ok(Number.isFinite(e.participation.ageAtBarCloseMs));
  }
  assert.equal(low[0].participation.breadthLabel, "BREADTH_PARTICIPATION_MIXED_WEAKENING");
  // stale / future / missing are labelled
  assert.equal(steps(bars, { participation: e25({ state: "STALE" }) }).events[0].participation.stale, true);
  assert.equal(participationAt(e25({ ts: "2026-12-10T20:00:00Z" }), { barCloseMs: closeOf(5), now: closeOf(5) + MIN, direction: "UP", live: true }).reason, "ENGINE25_SOURCE_FROM_THE_FUTURE");
  assert.equal(participationAt(null, { barCloseMs: 0, now: 1, direction: "UP", live: true }).reason, "ENGINE25_NOT_LOADED");
  assert.equal(participationAt(e25(), { barCloseMs: 0, now: 1, direction: "UP", live: false }).reason, "NOT_A_LIVE_BAR");
  const dn = participationAt(e25({ up: 300, down: 700 }), { barCloseMs: closeOf(5), now: closeOf(5) + MIN, direction: "DOWN", live: true });
  assert.equal(dn.joiningPct, 70);
});

// ---------- restart, repeat, contract / session change, stale ----------

test("restart-safe: memory through the state file gives the same events as one continuous run; a repeat build adds nothing", () => {
  const bars = series(withUp({ ...STALL8, ...FAIL9 }));
  const continuous = steps(bars).events;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-sq-"));
  const file = path.join(dir, "squeeze.json");
  const restarted = [];
  for (let i = 0; i < 16; i += 1) {
    const { card, memory } = build(bars, closeOf(i) + MIN, { memory: readEngine29SqueezeMemory(file) });
    restarted.push(...card.newEvents);
    writeEngine29SqueezeMemory(memory, file);
    // same build again (cron + HTTP): nothing new, each bar counted once
    const again = build(bars, closeOf(i) + MIN, { memory: readEngine29SqueezeMemory(file) });
    assert.deepEqual(again.card.newEvents, []);
  }
  assert.deepEqual(path_(restarted), path_(continuous));
  assert.equal(readEngine29SqueezeMemory(file).schema, ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA);
  assert.equal(readEngine29SqueezeMemory(path.join(dir, "missing.json")), null);
  // a missed build (gap of 3 bars) catches up the same bars once
  const gap = steps(bars, {}, 6).memory;
  const caught = build(bars, closeOf(9) + MIN, { memory: gap }).card.newEvents;
  assert.deepEqual(path_(caught), ["UP:WATCH->ACTIVE@6", "UP:ACTIVE->AT_RISK@8", "UP:AT_RISK->FAILED@9", "DOWN:NONE->ACTIVE@9"]);
});

test("contract change ends the active squeeze (CONTRACT_CHANGE) and clears its warnings; prices are never mixed", () => {
  const { memory } = steps(series(withUp(STALL8)), { zoneGate: zone() }, 9);
  assert.equal(memory.current.state, "AT_RISK");
  assert.equal(memory.warnings.length, 1);
  const { card } = build(series({}), closeOf(9) + MIN, { memory, contract: "ESM7" });
  const end = card.newEvents[0];
  assert.deepEqual([end.to, end.reasons[0].reason, end.contract], ["ENDED", "CONTRACT_CHANGE", "ESH7"]);
  assert.equal(card.current, null);
  assert.deepEqual(card.warnings.active, []);
  assert.equal(card.warnings.clearedThisBuild[0].clearReason, "CONTRACT_CHANGE");
  assert.deepEqual(card.contractChange.from, "ESH7");
  assert.ok(card.recentEvents.every((e) => e.contract === "ESM7"), "published events are the new contract's only");
});

test("session change ends a squeeze carried over from an earlier Globex session", () => {
  const { memory } = steps(series(withUp()), {}, 8);
  assert.equal(memory.current.state, "ACTIVE");
  const carried = { ...memory, current: { ...memory.current, sessionStart: "2026-12-08T23:00:00.000Z" } };
  const { card } = build(series(withUp()), closeOf(8) + MIN, { memory: carried });
  assert.deepEqual(card.newEvents.map((e) => [e.to, e.reasons[0].reason]), [["ENDED", "SESSION_CHANGE"]]);
});

test("stale 5m data is labelled; no 5m bars -> memory held, not rewritten", () => {
  const stale = build(series(withUp()), closeOf(7) + MIN, { status: "STALE" }).card;
  assert.equal(stale.stale, true);
  assert.equal(stale.staleReason, "ES_5M_STALE");
  const { memory } = steps(series(withUp()), {}, 8);
  const down = resolveEngine29Squeeze({ bars5m: { available: false, reason: "ES_5M_FETCH_FAILED", bars: [] }, priorMemory: memory, now: closeOf(9) });
  assert.deepEqual([down.available, down.stale, down.memoryHeld, down.state], [false, true, true, "ACTIVE"]);
  assert.equal(down.warnings.heldFromMemory, true);
  let writes = 0;
  assert.deepEqual(persistEngine29SqueezeMemory(down, memory, () => { writes += 1; }), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
  assert.deepEqual(persistEngine29SqueezeMemory({ available: false, unavailableReason: "LANE_BUILD_ERROR" }, memory, () => { writes += 1; }), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
  assert.equal(writes, 0);
  const ok = build(series(withUp()), closeOf(7) + MIN).card;
  assert.deepEqual(persistEngine29SqueezeMemory(ok, null, () => { writes += 1; }), { written: true });
  assert.deepEqual(persistEngine29SqueezeMemory(ok, null, () => { throw new Error("disk full"); }), { written: false, reason: "WRITE_FAILED" });
});

test("finished bars only: a bar still forming is never read", () => {
  const bars = series(withUp());
  const forming = build(bars, at(6) + 4 * MIN).card; // bar 6 not finished
  assert.deepEqual(path_(forming.newEvents), ["UP:NONE->WATCH@5"]);
  assert.equal(forming.freshness.lastProcessedBarTime, isoAt(5));
});

// ---------- evidence only, read-only ----------

test("evidence only: no buy / sell / long / short / GO / entry words (LONG_RISK / SHORT_RISK are the only risk words)", () => {
  const all = [
    steps(series(withUp({ ...STALL8, ...FAIL9 })), { zoneGate: zone(), participation: e25(), engine18: e18(8) }).card,
    steps(series(mirror(withUp({ ...STALL8, ...FAIL9 }))), { zoneGate: zone() }).card,
  ];
  const text = JSON.stringify(all).replace(/LONG_RISK|SHORT_RISK/g, "");
  assert.doesNotMatch(text, /\b(BUY|SELL|LONG|SHORT|GO|ENTRY|ENTER)\b/i);
  assert.doesNotMatch(text, /"(bars|records)":\[/, "no raw bars or Engine 18 records published");
});

test("frozen inputs are never mutated (read-only on foundations, Engine 18, Engine 25, Levels & Traps)", () => {
  const bars = deepFreeze(series(withUp({ ...STALL8, ...FAIL9 })));
  const mem = deepFreeze(steps(series(withUp()), {}, 7).memory);
  assert.doesNotThrow(() => resolveEngine29Squeeze({
    bars5m: deepFreeze(bars5m(bars)), submicro: deepFreeze(submicro([7030])), zoneGate: deepFreeze(zone()),
    engine18: deepFreeze(e18(8)), participation: deepFreeze(e25()), levelsTraps: deepFreeze(trapsCard([])), priorMemory: mem, now: closeOf(12),
  }));
});

// ---------- Case #1 (synthetic, shape of Dec 10) ----------

function case1Run({ zoneGate = null } = {}) {
  const bars = [...priorSession(caseProfile), ...CASE1.bars];
  const h1 = { bars: CASE1.bars1h, contract: "ESZ6" };
  let lt = null, sq = null;
  const fired = [];
  const cards = {};
  for (const b of CASE1.bars) {
    const now = b.time + 5 * MIN + MIN; // build ~1 min after each bar closes
    const b5 = bars5m(bars, { contract: "ESZ6" });
    const traps = resolveEngine29LevelsTraps({ bars5m: b5, submicro: null, zoneGate, bars1h: h1, priorMemory: lt, now });
    lt = levelsTrapsMemoryFromCard(traps, lt);
    const card = resolveEngine29Squeeze({ bars5m: b5, zoneGate, bars1h: h1, levelsTraps: traps, priorMemory: sq, now });
    sq = squeezeMemoryFromCard(card, sq);
    cards[azOf(new Date(b.time).toISOString())] = card;
    for (const e of card.newEvents) fired.push({ ...e, seenAt: now });
  }
  return { fired, cards };
}

test("Case #1: UP squeeze ACTIVE at the 07:25 bar (seen 07:30), AT_RISK at the 07:40 bar (1h high 7,273.25 reached), FAILED at the 07:50 bar", () => {
  const { fired } = case1Run();
  const up = fired.filter((e) => e.direction === "UP");
  assert.deepEqual(up.map((e) => `${e.to}@${azOf(e.barTime)}`), ["ACTIVE@07:25", "AT_RISK@07:40", "FAILED@07:50"]);
  const [active, risk, failed] = up;
  assert.equal(azOf(active.barCloseTime), "07:30");
  assert.ok(active.seenAt <= AZ("07:31"));
  assert.equal(active.raw.startExtreme, 7180);
  assert.equal(active.raw.normalRangePts, 5);
  // AT_RISK by the 07:40 bar close: ran into 7,273.25. (#868: the 0.5 pt poke
  // over it is below MIN_BREAK_PTS, so no buyers' trap adds TRAP_AGAINST now.)
  assert.equal(azOf(risk.barCloseTime), "07:45");
  assert.deepEqual(risk.reasons.map((r) => [r.reason, r.level]), [["LEVEL_REACHED", 7273.25]]);
  assert.deepEqual(risk.reasons[0].levelSources, ["h1_swing"]);
  assert.equal(risk.raw.best, 7273.75);
  assert.equal(risk.raw.squeezePts, 93.75);
  // FAILED: first close below the last higher low (07:40 bar low 7,258)
  assert.equal(failed.raw.lastHigherLow, 7258);
  assert.equal(failed.raw.close, 7257);
  assert.equal(azOf(failed.barCloseTime), "07:55");
  assert.equal(failed.raw.pointsFromBest, 16.75, "old Engine 29: 'failed' at 08:04, 66 pts off the top");
  assert.ok(failed.seenAt < AZ("08:04"));
  // the DOWN flush before 07:15 does not qualify; the 08:00 breakdown starts a DOWN squeeze
  assert.ok(!fired.some((e) => e.direction === "DOWN" && Date.parse(e.barTime) < AZ("07:20")));
  const down = fired.filter((e) => e.direction === "DOWN");
  assert.equal(`${down[0].to}@${azOf(down[0].barTime)}`, "ACTIVE@08:00");
});

test("Case #1 in an owner zone around the top: LONG_RISK from the 07:40 bar", () => {
  const gate = { available: true, inZone: true, zones: [{ id: "Z-top", low: 7255, high: 7285, midline: 7270 }] };
  const { cards, fired } = case1Run({ zoneGate: gate });
  assert.equal(cards["07:35"].warnings.LONG_RISK, false);
  assert.equal(cards["07:40"].warnings.LONG_RISK, true);
  assert.equal(fired.find((e) => e.to === "FAILED").warning, "LONG_RISK");
});

// ---------- lane isolation (build wiring) ----------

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
    readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }),
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: [] }), readSnapshot: () => null }),
    ...deps,
  },
  ...extra,
});

test("lane isolation: a throwing Squeeze lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildSqueezeV2: () => { throw new Error("boom"); } }));
  assert.equal(healthy.marketCharacter.vnext.cards.squeeze.schema, ENGINE29_V2_SQUEEZE_SCHEMA);
  const card = broken.marketCharacter.vnext.cards.squeeze;
  assert.deepEqual([card.unavailableReason, card.lane], ["LANE_BUILD_ERROR", "vnextSqueeze"]);
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.ok(!JSON.stringify(buildEngine29DownstreamContext(healthy)).includes("squeeze.v1"));
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, cards: null } } }),
    (k, v) => (k === "generatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext.cards is identical");
  assert.equal(broken.marketCharacter.vnext.cards.levelsTraps.schema, healthy.marketCharacter.vnext.cards.levelsTraps.schema);
});

test("lane wiring: the card gets the foundations' inputs, this build's Engine 18 read and Levels & Traps card, Engine 25 read, memory and now (no extra data call)", async () => {
  let seen = null;
  let calls = 0;
  const prior = { schema: ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA, events: [] };
  const e18read = { available: false, reason: "TEST_NO_ENGINE18", records: [] };
  const part = { contractValid: false, reasonCodes: ["TEST"] };
  const five = [{ time: NOW - 20 * MIN, open: 7000, high: 7002, low: 6999, close: 7001 }];
  const out = await buildEngine29CrossMarketStress(buildArgs({
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => { calls += 1; return { resolvedSymbol: "ESZ6", bars: five.map((b) => ({ ...b, time: b.time / 1000 })) }; }, readSnapshot: () => null }),
    readEngine18V2: async () => e18read,
    buildSqueezeV2: (a) => { seen = a; return { schema: ENGINE29_V2_SQUEEZE_SCHEMA }; },
  }, { priorSqueeze: prior, engine25Participation: part }));
  assert.equal(calls, 1, "5m bars loaded once, by the foundations lane");
  assert.equal(seen.now, NOW);
  assert.equal(seen.priorMemory, prior);
  assert.equal(seen.bars5m.contract, "ESZ6");
  assert.equal(seen.engine18, e18read);
  assert.equal(seen.participation, part);
  assert.equal(seen.levelsTraps, out.marketCharacter.vnext.cards.levelsTraps);
  assert.deepEqual(seen.bars1h, { bars: [], contract: null });
  // foundations down -> card unavailable, build fine
  const down = await buildEngine29CrossMarketStress(buildArgs({ loadFoundationInputsV2: async () => { throw new Error("5m feed down"); } }));
  assert.equal(down.marketCharacter.vnext.cards.squeeze.available, false);
  assert.equal(down.marketCharacter.vnext.cards.squeeze.reason, "ES_5M_NOT_LOADED");
  assert.deepEqual(down.laneErrors, []);
});
