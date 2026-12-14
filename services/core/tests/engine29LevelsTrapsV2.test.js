// Engine 29 Levels & Traps card (issue #828) — SHADOW ONLY. Synthetic data only.
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  resolveEngine29LevelsTraps,
  levelsTrapsMemoryFromCard,
  levelsAt,
  h1SwingLevelsAt,
  priorSessionAt,
  H1_SWING_LOOKBACK_BARS,
  ENGINE29_V2_LEVELS_TRAPS_SCHEMA,
  ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA,
  TOUCH_DISTANCE_PTS,
  TRAP_CLOSE_BACK_WINDOW_BARS,
  WARNING_EXPIRY_BARS,
} from "../logic/engine29/v2/buildLevelsTraps.js";
import { readEngine29LevelsTrapsMemory, writeEngine29LevelsTrapsMemory } from "../logic/engine29/v2/levelsTrapsStore.js";
import { readEngine29ActiveMoveMemory, writeEngine29ActiveMoveMemory } from "../logic/engine29/v2/activeMoveStore.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { persistEngine29LevelsTrapsMemory } from "../jobs/updateEngine29CrossMarketStress.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CASE1 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/engine29Foundations/case1Dec10Synthetic.json"), "utf8"));
const MIN = 60 * 1000;
const AZ = (hm) => Date.parse(`2026-12-10T${hm}:00-07:00`);
const azOf = (iso) => new Date(Date.parse(iso) - 7 * 3600 * 1000).toISOString().slice(11, 16);
const T0 = AZ("05:00");
const at = (i) => T0 + i * 5 * MIN; // open time of synthetic bar i
const closeOf = (i) => at(i) + 5 * MIN;
const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

// Synthetic 5m bars. Bar 0 sets a wide session range (6980-7020) so session
// high/low are never reached; quiet bars all have the SAME high/low (no 5m swings).
const Q = { open: 7000, high: 7002, low: 6998, close: 7000 };
function series(special = {}, count = 12) {
  const out = [{ time: at(0), open: 7000, high: 7020, low: 6980, close: 7000 }];
  for (let i = 1; i < count; i += 1) out.push({ time: at(i), ...Q, ...(special[i] || {}) });
  return out;
}
const bars5m = (bars, { contract = "ESH7", status = "OK" } = {}) => ({ available: true, reason: null, contract, bars, freshness: { status } });
const submicro = (prices, publishedAt = "2026-12-10T00:00:00Z") => ({ available: true, levels: prices.map((price) => ({ price })), levelCount: prices.length, publishedAt });
const zone = (over = {}) => ({ available: true, inZone: true, zones: [{ id: "Z1", low: 6990, high: 7030, midline: 7025 }], ...over });

function build(bars, now, { sub = submicro([7010, 6990]), gate = null, memory = null, contract = "ESH7", status = "OK", h1 = null } = {}) {
  const card = resolveEngine29LevelsTraps({ bars5m: bars5m(bars, { contract, status }), submicro: sub, zoneGate: gate, bars1h: h1, priorMemory: memory, now });
  return { card, memory: levelsTrapsMemoryFromCard(card, memory) };
}
// One build a minute after each bar closes, memory carried through.
function steps(bars, opts = {}, upTo = bars.length) {
  let memory = opts.memory ?? null;
  const all = [];
  let card = null;
  for (let i = 0; i < upTo; i += 1) {
    ({ card, memory } = build(bars, closeOf(i) + MIN, { ...opts, memory }));
    all.push(...card.newEvents);
  }
  return { events: all, card, memory };
}
const at7010 = (events) => events.filter((e) => e.level === 7010);
const at6990 = (events) => events.filter((e) => e.level === 6990);

// ---------- trap vs rejection ----------

test("resistance: poke above by any amount + 5m close back below -> BUYERS_TRAPPED", () => {
  const bars = series({ 4: { high: 7010.25, close: 7005 } }); // 0.25 pt = one tick past
  const { events } = steps(bars);
  const e = at7010(events);
  assert.equal(e.length, 1);
  assert.equal(e[0].type, "BUYERS_TRAPPED");
  assert.equal(e[0].side, "RESISTANCE");
  assert.equal(e[0].pastLevelPts, 0.25);
  assert.equal(e[0].barTime, new Date(at(4)).toISOString());
  assert.equal(e[0].barsToCloseBack, 0);
  assert.equal(e[0].closeBackInsidePts, 5);
  assert.deepEqual(e[0].levelSources, ["ENGINE22_SUBMICRO"]);
  assert.equal(e[0].contract, "ESH7");
  assert.equal(e[0].touchDistancePts, TOUCH_DISTANCE_PTS);
});

test("resistance: up to the level, not past it, turns back -> REJECTED (nobody trapped)", () => {
  const bars = series({ 4: { high: 7009.5, close: 7004 } });
  const e = at7010(steps(bars).events);
  assert.equal(e.length, 1);
  assert.equal(e[0].type, "REJECTED");
  assert.equal(e[0].side, "RESISTANCE");
  assert.equal(e[0].distanceToLevelPts, 0.5);
  assert.equal(e[0].warning, null);
  // exactly at the level is still "not past it"
  assert.equal(at7010(steps(series({ 4: { high: 7010, close: 7004 } })).events)[0].type, "REJECTED");
  // farther than the touch distance: nothing
  assert.equal(at7010(steps(series({ 4: { high: 7008.75, close: 7004 } })).events).length, 0);
  // touched but closed inside the touch band (did not turn back): nothing
  assert.equal(at7010(steps(series({ 4: { high: 7009.5, close: 7009.25 } })).events).length, 0);
});

test("support: mirror — poke below + close back above -> SELLERS_TRAPPED; hold -> REJECTED", () => {
  const trap = at6990(steps(series({ 4: { low: 6989.75, close: 6995 } })).events);
  assert.equal(trap.length, 1);
  assert.equal(trap[0].type, "SELLERS_TRAPPED");
  assert.equal(trap[0].side, "SUPPORT");
  assert.equal(trap[0].pastLevelPts, 0.25);
  const rej = at6990(steps(series({ 4: { low: 6990.5, close: 6996 } })).events);
  assert.deepEqual(rej.map((e) => [e.type, e.side, e.distanceToLevelPts]), [["REJECTED", "SUPPORT", 0.5]]);
});

test("trap with the close back inside on a LATER bar; extreme tracks the whole poke", () => {
  const bars = series({ 4: { high: 7012, close: 7011 }, 5: { high: 7014, low: 7010.5, close: 7013 }, 6: { high: 7013.5, close: 7008 } });
  const e = at7010(steps(bars).events);
  assert.equal(e.length, 1);
  assert.equal(e[0].type, "BUYERS_TRAPPED");
  assert.equal(e[0].barTime, new Date(at(6)).toISOString(), "event is the bar that closed back inside");
  assert.equal(e[0].pokeBarTime, new Date(at(4)).toISOString());
  assert.equal(e[0].barsToCloseBack, 2);
  assert.equal(e[0].pokeExtreme, 7014);
  assert.equal(e[0].pastLevelPts, 4);
});

test("a break that does not close back inside within the window is held: no trap", () => {
  const sp = {};
  for (let i = 4; i <= 4 + TRAP_CLOSE_BACK_WINDOW_BARS; i += 1) sp[i] = { high: 7013, low: 7010.5, close: 7012 };
  sp[5 + TRAP_CLOSE_BACK_WINDOW_BARS] = { high: 7012, low: 7006, close: 7007 }; // back below, too late
  const { events } = steps(series(sp, 14));
  assert.equal(at7010(events).filter((e) => e.type !== "REJECTED").length, 0);
});

// ---------- counted once ----------

test("no repeats: the same poke is one event however many builds see it", () => {
  const bars = series({ 4: { high: 7012, close: 7005 } });
  let memory = null;
  const seen = [];
  for (const now of [closeOf(4) + MIN, closeOf(4) + 2 * MIN, closeOf(4) + 4 * MIN, closeOf(5) + MIN]) {
    const r = build(bars.filter((b) => b.time + 5 * MIN <= now), now, { memory });
    memory = r.memory;
    seen.push(...at7010(r.card.newEvents));
  }
  assert.equal(seen.length, 1);
  assert.equal(at7010(memory.events).length, 1);
});

test("no repeats: one rejection per run of touching bars; a new approach is a new event", () => {
  const bars = series({
    4: { high: 7009.5, close: 7004 }, 5: { high: 7009.75, close: 7004 }, // same run
    6: Q, 7: { high: 7009.5, close: 7004 }, // left the band, came back
  });
  const e = at7010(steps(bars).events);
  assert.deepEqual(e.map((x) => azOf(x.barTime)), ["05:20", "05:35"]);
});

test("step-by-step builds and one catch-up build give the same events (deterministic)", () => {
  const bars = series({ 4: { high: 7012, close: 7011 }, 5: { high: 7012, low: 7006, close: 7007 }, 8: { low: 6989, close: 6994 } });
  const a = steps(bars).events.map((e) => e.id);
  const b = build(bars, closeOf(11) + MIN).card.newEvents.map((e) => e.id);
  assert.deepEqual(b, a);
  assert.ok(a.length >= 2);
});

// ---------- point in time ----------

test("no lookahead: a forming bar is never read; a Submicro card published later is not applied to earlier bars", () => {
  const bars = series({ 4: { high: 7012, close: 7005 } });
  assert.equal(at7010(build(bars, closeOf(4) - 1).card.newEvents).length, 0, "bar 4 still forming");
  const late = submicro([7010], new Date(at(6)).toISOString());
  assert.equal(at7010(build(bars, closeOf(8), { sub: late }).card.newEvents).length, 0);
  const levels = levelsAt({ bars, barTime: at(7), submicro: late });
  assert.ok(levels.some((l) => l.price === 7010), "applies from its publish time on");
});

test("levels at the same price are one level with every source listed", () => {
  const bars = series();
  const lv = levelsAt({ bars, barTime: at(5), submicro: submicro([7020]) });
  const top = lv.find((l) => l.price === 7020);
  assert.deepEqual(top.sources.sort(), ["ENGINE22_SUBMICRO", "PREMARKET_HIGH", "SESSION_HIGH"]);
});

// ---------- in zone vs always on ----------

test("in zone: zone edges + midline become levels; a trap inside the zone sets LONG_RISK", () => {
  const bars = series({ 4: { high: 7025.5, close: 7015 } }); // pokes the zone midline 7025 (and 7020 session high)
  const { events, card } = steps(bars, { gate: zone() }, 5);
  const mid = events.find((e) => e.level === 7025);
  assert.equal(mid.type, "BUYERS_TRAPPED");
  assert.deepEqual(mid.levelSources, ["ZONE_MIDLINE"]);
  assert.equal(mid.inZone, true);
  assert.deepEqual(mid.zoneIds, ["Z1"]);
  assert.equal(mid.warning, "LONG_RISK");
  assert.equal(card.warnings.LONG_RISK, true);
  assert.equal(card.warnings.SHORT_RISK, false);
  assert.ok(card.warnings.active.every((w) => w.warning === "LONG_RISK"));
});

test("in zone: a sellers trap at a recent level inside the zone sets SHORT_RISK", () => {
  const { events, card } = steps(series({ 4: { low: 6989.5, close: 6995 } }), { gate: zone() }, 5);
  const e = events.find((x) => x.level === 6990);
  assert.equal(e.type, "SELLERS_TRAPPED");
  assert.deepEqual(e.levelSources.sort(), ["ENGINE22_SUBMICRO", "ZONE_EDGE_LOW"]);
  assert.equal(e.warning, "SHORT_RISK");
  assert.equal(card.warnings.SHORT_RISK, true);
});

test("always on: outside a zone the same trap is logged with no warning and no zone levels", () => {
  const { events, card } = steps(series({ 4: { high: 7012, close: 7005 } }), { gate: zone({ inZone: false, zones: [] }) }, 5);
  const e = at7010(events)[0];
  assert.equal(e.type, "BUYERS_TRAPPED");
  assert.equal(e.inZone, false);
  assert.equal(e.warning, null);
  assert.equal(card.warnings.LONG_RISK, false);
  assert.ok(!card.currentLevels.some((l) => l.sources.some((s) => s.startsWith("ZONE_"))));
  // a level outside the zone that price is in: logged, not a warning
  const out = steps(series({ 4: { high: 7012, close: 7005 } }), { gate: zone({ zones: [{ id: "Z9", low: 6900, high: 6950, midline: 6925 }] }) }, 5);
  assert.equal(at7010(out.events)[0].inZone, false);
  assert.equal(out.card.warnings.LONG_RISK, false);
});

test("in zone: old catch-up bars never get a warning (zone gate is read now, not then)", () => {
  const bars = series({ 4: { high: 7012, close: 7005 } });
  const { card } = build(bars, closeOf(11) + MIN, { gate: zone() });
  const e = at7010(card.newEvents)[0];
  assert.equal(e.live, false);
  assert.equal(e.inZone, null);
  assert.equal(e.warning, null);
  assert.equal(card.warnings.LONG_RISK, false);
});

test("zone gate unavailable: traps still logged (always on), inZone unknown, no warning", () => {
  const { events } = steps(series({ 4: { high: 7012, close: 7005 } }), { gate: { available: false, reason: "ENGINE26_LOCATION_STALE", inZone: null } }, 5);
  const e = at7010(events)[0];
  assert.equal(e.inZone, null);
  assert.equal(e.warning, null);
});

// ---------- warning lifetime ----------

test("warning ends when a 5m bar closes beyond the trapped extreme", () => {
  const bars = series({ 4: { high: 7012, close: 7005 }, 6: { high: 7013, close: 7012.5 } });
  const { card: c5 } = steps(bars, { gate: zone() }, 6);
  assert.equal(c5.warnings.LONG_RISK, true);
  const { card } = steps(bars, { gate: zone() }, 7);
  assert.equal(card.warnings.LONG_RISK, false);
  const cleared = card.warnings.clearedThisBuild.find((w) => w.level === 7010);
  assert.equal(cleared.clearReason, "CLOSED_BEYOND_TRAPPED_EXTREME");
  assert.equal(cleared.trappedExtreme, 7012);
});

test(`warning expires after ${WARNING_EXPIRY_BARS} finished 5m bars`, () => {
  const bars = series({ 4: { high: 7012, close: 7005 } }, 14);
  const before = steps(bars, { gate: zone() }, 4 + WARNING_EXPIRY_BARS);
  assert.equal(before.card.warnings.LONG_RISK, true);
  const after = steps(bars, { gate: zone() }, 5 + WARNING_EXPIRY_BARS);
  assert.equal(after.card.warnings.LONG_RISK, false);
  assert.equal(after.card.warnings.clearedThisBuild[0].clearReason, "EXPIRED_AFTER_N_BARS");
  assert.equal(after.memory.recentlyCleared.at(-1).clearReason, "EXPIRED_AFTER_N_BARS");
});

// ---------- contract change ----------

test("contract change: open breaks, touch runs and warnings cleared; log kept and tagged; prices never mixed", () => {
  const bars = series({ 4: { high: 7012, close: 7005 }, 5: { high: 7013, close: 7012.5 } });
  // ESZ6 memory with a LONG_RISK warning and an open break
  const z = steps(bars, { gate: zone(), contract: "ESZ6" }, 5);
  assert.equal(z.card.warnings.LONG_RISK, true);
  const mem = { ...z.memory, pending: [{ key: "7030.00", price: 7030, sources: ["SWING_HIGH_5M"], direction: "ABOVE", pokeBarTime: at(4), extreme: 7031, barsAfterPoke: 0 }] };
  const { card, memory } = build(bars, closeOf(5) + MIN, { gate: zone(), contract: "ESH7", memory: mem });
  assert.deepEqual(card.contractChange.from, "ESZ6");
  assert.equal(card.contractChange.to, "ESH7");
  assert.equal(card.warnings.LONG_RISK, false);
  assert.ok(card.warnings.clearedThisBuild.some((w) => w.clearReason === "CONTRACT_CHANGE"));
  assert.ok(!card.pendingBreaks.some((p) => p.price === 7030));
  assert.ok(card.recentEvents.every((e) => e.contract === "ESH7"), "published events are the current contract only");
  assert.ok(memory.events.some((e) => e.contract === "ESZ6"), "old-contract events kept in the log");
  assert.ok(card.newEvents.every((e) => e.contract === "ESH7"));
  assert.equal(memory.contract, "ESH7");
});

// ---------- restart ----------

test("restart: memory goes through the state file and back; atomic; same events as no restart", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-lt-"));
  const file = path.join(dir, "engine29-vnext-levels-traps.json");
  const bars = series({ 4: { high: 7012, close: 7011 }, 5: { high: 7012.5, low: 7006, close: 7007 } });
  const first = steps(bars, { gate: zone() }, 5); // break open at bar 4, not yet back inside
  assert.equal(first.card.pendingBreaks.filter((p) => p.price === 7010).length, 1);
  writeEngine29LevelsTrapsMemory(first.memory, file);
  assert.deepEqual(readEngine29LevelsTrapsMemory(file), JSON.parse(JSON.stringify(first.memory)));
  assert.deepEqual(fs.readdirSync(dir), ["engine29-vnext-levels-traps.json"], "atomic write leaves no temp file");
  const after = build(bars, closeOf(5) + MIN, { gate: zone(), memory: readEngine29LevelsTrapsMemory(file) });
  const straight = steps(bars, { gate: zone() }, 6);
  assert.deepEqual(after.card.newEvents.map((e) => e.id), straight.card.newEvents.map((e) => e.id));
  assert.equal(at7010(after.card.newEvents)[0].type, "BUYERS_TRAPPED");
  assert.equal(after.memory.schema, ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA);
  // unreadable file = no memory
  fs.writeFileSync(file, "{not json");
  assert.equal(readEngine29LevelsTrapsMemory(file), null);
});

test("shared state-file helper: the Active Move store still reads and writes the same way", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29-am2-"));
  const file = path.join(dir, "am.json");
  writeEngine29ActiveMoveMemory({ schema: "x", move: null }, file);
  assert.deepEqual(readEngine29ActiveMoveMemory(file), { schema: "x", move: null });
  assert.equal(readEngine29ActiveMoveMemory(path.join(dir, "missing.json")), null);
});

// ---------- stale / unavailable ----------

test("stale 5m bars: finished bars still read once, card labelled stale, never shown as new", () => {
  const bars = series({ 4: { high: 7012, close: 7005 } });
  const { card } = build(bars, closeOf(11) + MIN, { status: "STALE" });
  assert.equal(card.available, true);
  assert.equal(card.stale, true);
  assert.equal(card.staleReason, "ES_5M_STALE");
  assert.ok(card.newEvents.every((e) => e.live === false));
  assert.equal(card.freshness.lastFinishedBarTime, new Date(at(11)).toISOString());
});

test("no 5m bars: card unavailable, memory held (not rewritten), held warnings labelled", () => {
  const prior = steps(series({ 4: { high: 7012, close: 7005 } }), { gate: zone() }, 5).memory;
  const card = resolveEngine29LevelsTraps({ bars5m: { available: false, reason: "ES_5M_FETCH_FAILED", bars: [], freshness: { status: "MISSING" } }, priorMemory: prior, now: closeOf(5) });
  assert.equal(card.available, false);
  assert.equal(card.stale, true);
  assert.equal(card.memoryHeld, true);
  assert.equal(card.warnings.heldFromMemory, true);
  assert.equal(card.warnings.LONG_RISK, true);
  let writes = 0;
  assert.deepEqual(persistEngine29LevelsTrapsMemory(card, prior, () => { writes += 1; }), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
  assert.deepEqual(persistEngine29LevelsTrapsMemory({ available: false, unavailableReason: "LANE_BUILD_ERROR" }, prior, () => { writes += 1; }), { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" });
  assert.equal(writes, 0);
  const ok = build(series(), closeOf(3)).card;
  assert.deepEqual(persistEngine29LevelsTrapsMemory(ok, null, () => { writes += 1; }), { written: true });
  assert.deepEqual(persistEngine29LevelsTrapsMemory(ok, null, () => { throw new Error("disk full"); }), { written: false, reason: "WRITE_FAILED" });
  assert.equal(writes, 1);
});

// ---------- evidence only ----------

test("evidence only: no buy / sell / long / short / GO / entry words (LONG_RISK / SHORT_RISK flags are the only risk words)", () => {
  const bars = series({ 4: { high: 7025.5, close: 7015 }, 7: { low: 6989.5, close: 6995 } });
  const { card } = steps(bars, { gate: zone() });
  const text = JSON.stringify(card).replace(/LONG_RISK|SHORT_RISK/g, "");
  assert.doesNotMatch(text, /\b(BUY|SELL|LONG|SHORT|GO|ENTRY|ENTER)\b/i);
  assert.ok(!/expectedSide/.test(JSON.stringify(card)));
});

// ---------- Case #1 (synthetic, shape of Dec 10) ----------

test("Case #1: SELLERS_TRAPPED at the 07:20 bar close (pre-market low 7,186), BUYERS_TRAPPED at the 07:40 bar close (0.5 pt over 7,273.25)", () => {
  // 7,273.25 comes from the fixture's synthetic 1h swing high (owner Dec 13: 1h swings of the last 24 h); no Submicro level.
  const h1 = { bars: CASE1.bars1h, contract: "ESZ6" };
  let memory = null;
  const fired = [];
  for (const b of CASE1.bars) {
    const now = b.time + 5 * MIN + MIN; // build ~1 min after each bar closes
    const r = build(CASE1.bars, now, { sub: null, h1, contract: "ESZ6", memory });
    memory = r.memory;
    for (const e of r.card.newEvents) fired.push({ ...e, seenAt: now });
  }
  const sellers = fired.find((e) => e.type === "SELLERS_TRAPPED" && e.level === 7186);
  assert.equal(azOf(sellers.barTime), "07:20");
  assert.equal(azOf(sellers.barCloseTime), "07:25");
  assert.equal(azOf(sellers.pokeBarTime), "07:15");
  assert.equal(sellers.pokeExtreme, 7180);
  assert.equal(sellers.pastLevelPts, 6);
  assert.ok(sellers.levelSources.includes("PREMARKET_LOW"));
  assert.ok(sellers.seenAt <= AZ("07:26"));
  const buyers = fired.find((e) => e.type === "BUYERS_TRAPPED" && e.level === 7273.25);
  assert.equal(azOf(buyers.barTime), "07:40");
  assert.equal(azOf(buyers.barCloseTime), "07:45");
  assert.equal(buyers.pastLevelPts, 0.5);
  assert.equal(buyers.barsToCloseBack, 0);
  assert.deepEqual(buyers.levelSources, ["h1_swing"]);
  assert.ok(buyers.seenAt <= AZ("07:46"));
  // the session high 7,262 broken at 07:40 is trapped too once 07:50 closes back below it
  const sessionHigh = fired.find((e) => e.type === "BUYERS_TRAPPED" && e.level === 7262);
  assert.equal(azOf(sessionHigh.barTime), "07:50");
  // nothing is called "trapped" before the close back inside
  assert.ok(!fired.some((e) => e.level === 7186 && e.seenAt < AZ("07:25")));
});

test("Case #1 with only 5m levels (no 1h swing, no Submicro level): the buyers' trap at 07:40 does not fire", () => {
  const { card } = build(CASE1.bars, AZ("08:31"), { sub: null, contract: "ESZ6" });
  assert.ok(!card.newEvents.some((e) => azOf(e.barTime) === "07:40" && e.type === "BUYERS_TRAPPED"));
  assert.ok(card.newEvents.some((e) => azOf(e.barTime) === "07:20" && e.type === "SELLERS_TRAPPED" && e.level === 7186));
});

test("Case #1: the same 7,273.25 as a Submicro level also fires (sources merge when both exist)", () => {
  const { card } = build(CASE1.bars, AZ("08:31"), { sub: submicro([7273.25], "2026-12-10T12:00:00Z"), h1: { bars: CASE1.bars1h, contract: "ESZ6" }, contract: "ESZ6" });
  const e = card.newEvents.find((x) => x.type === "BUYERS_TRAPPED" && x.level === 7273.25);
  assert.equal(azOf(e.barTime), "07:40");
  assert.deepEqual(e.levelSources.sort(), ["ENGINE22_SUBMICRO", "h1_swing"]);
});

test("Case #1 in zone: an owner zone around the top turns the 07:40 buyers' trap into LONG_RISK, expiring 30 min later", () => {
  const sub = submicro([7273.25], "2026-12-10T12:00:00Z");
  const gate = { available: true, inZone: true, zones: [{ id: "Z-top", low: 7265, high: 7285, midline: 7275 }] };
  let memory = null;
  const flags = {};
  for (const b of CASE1.bars) {
    const now = b.time + 5 * MIN + MIN;
    const r = build(CASE1.bars, now, { sub, gate, contract: "ESZ6", memory });
    memory = r.memory;
    flags[azOf(new Date(b.time).toISOString())] = r.card.warnings.active.some((w) => w.level === 7273.25 && w.warning === "LONG_RISK");
  }
  assert.equal(flags["07:35"], false);
  assert.equal(flags["07:40"], true);
  assert.equal(flags["08:05"], true);
  assert.equal(flags["08:10"], false, `expired after ${WARNING_EXPIRY_BARS} bars`);
  assert.equal(memory.recentlyCleared.find((w) => w.level === 7273.25).clearReason, "EXPIRED_AFTER_N_BARS");
});

// ---------- 1h swings and prior session (owner Dec 13) ----------

const H = 60 * MIN;
const h1Series = (highs, lows, start = AZ("05:00") - highs.length * H) =>
  highs.map((h, i) => ({ time: start + i * H, open: (h + lows[i]) / 2, high: h, low: lows[i], close: (h + lows[i]) / 2 }));

test("1h swings: finished 1h bars only, confirmed by two bars each side, last 24 trading hours (bars) only", () => {
  const bars = h1Series([7000, 7010, 7030, 7015, 7005, 7001], [6950, 6945, 6940, 6955, 6946, 6950]);
  const confirmAt = bars[4].time + H; // bar 4 finished -> swing at bar 2 confirmed
  assert.deepEqual(h1SwingLevelsAt(bars, confirmAt - 1).map((s) => s.price), [], "not before the 2nd bar after it finishes");
  assert.deepEqual(h1SwingLevelsAt(bars, confirmAt).map((s) => [s.price, s.kind]), [[7030, "HIGH"], [6940, "LOW"]]);
  // #848: the window is the last 24 finished 1h bars, not 24 clock hours.
  const later = [...bars, ...h1Series(Array(H1_SWING_LOOKBACK_BARS - 2).fill(7000), Array(H1_SWING_LOOKBACK_BARS - 2).fill(6960), bars.at(-1).time + H)];
  const endOf = (k) => later[k].time + H;
  assert.equal(h1SwingLevelsAt(later, endOf(H1_SWING_LOOKBACK_BARS + 1)).length, 2, "bar 2 is the oldest of the last 24 bars: kept");
  assert.deepEqual(h1SwingLevelsAt(later, endOf(H1_SWING_LOOKBACK_BARS + 2)), [], "25 bars back: dropped");
});

test("1h swings: tagged h1_swing; another contract or unknown contract is skipped with a reason", () => {
  const h1 = { bars: h1Series([7000, 7005, 7010.5, 7006, 7004], [6950, 6951, 6952, 6953, 6954]), contract: "ESH7" };
  const bars = series({ 4: { high: 7011, close: 7005 } });
  const { card } = build(bars, closeOf(11) + MIN, { sub: null, h1 });
  const e = card.newEvents.find((x) => x.level === 7010.5);
  assert.equal(e.type, "BUYERS_TRAPPED");
  assert.deepEqual(e.levelSources, ["h1_swing"]);
  assert.equal(card.sources.h1Swings.available, true);
  const other = build(bars, closeOf(11) + MIN, { sub: null, h1: { ...h1, contract: "ESZ6" } }).card;
  assert.equal(other.sources.h1Swings.reason, "H1_CONTRACT_DIFFERS_FROM_5M");
  assert.ok(!other.newEvents.some((x) => x.level === 7010.5));
  assert.equal(build(bars, closeOf(11) + MIN, { sub: null, h1: { bars: h1.bars } }).card.sources.h1Swings.reason, "H1_CONTRACT_UNKNOWN");
  assert.equal(build(bars, closeOf(11) + MIN, { sub: null }).card.sources.h1Swings.reason, "H1_BARS_NOT_LOADED");
});

// Prior Globex session (Dec 9 16:00 AZ -> Dec 10 15:00 AZ) as 5m bars, then the current session.
function twoSessions({ priorFrom = Date.parse("2026-12-09T16:00:00-07:00"), priorHigh = 7040, priorLow = 6960 } = {}) {
  const out = [];
  for (let t = priorFrom; t < Date.parse("2026-12-10T15:00:00-07:00"); t += 5 * MIN) out.push({ time: t, ...Q });
  out[10] = { ...out[10], high: priorHigh };
  out[20] = { ...out[20], low: priorLow };
  const cur = Date.parse("2026-12-10T16:00:00-07:00");
  for (let i = 0; i < 12; i += 1) out.push({ time: cur + i * 5 * MIN, ...Q, ...(i === 0 ? { high: 7020, low: 6980 } : {}) });
  return { bars: out, cur };
}

test("prior session: yesterday's full Globex high / low, tagged prior_session, same 5m bars (same contract)", () => {
  const { bars, cur } = twoSessions();
  const p = priorSessionAt(bars, cur + 30 * MIN);
  assert.equal(p.available, true);
  assert.deepEqual([p.high, p.low], [7040, 6960]);
  assert.equal(p.sessionStart, new Date(Date.parse("2026-12-09T16:00:00-07:00")).toISOString());
  const lv = levelsAt({ bars, barTime: cur + 30 * MIN });
  assert.deepEqual(lv.filter((l) => l.sources.includes("prior_session")).map((l) => l.price), [6960, 7040]);
  // a poke over yesterday's high + close back below -> BUYERS_TRAPPED at 7,040
  const poke = bars.map((b) => (b.time === cur + 5 * 5 * MIN ? { ...b, high: 7040.5, close: 7010 } : b));
  const { card } = build(poke, cur + 12 * 5 * MIN, { sub: null });
  const e = card.newEvents.find((x) => x.level === 7040);
  assert.equal(e.type, "BUYERS_TRAPPED");
  assert.deepEqual(e.levelSources, ["prior_session"]);
  assert.equal(card.sources.priorSession.available, true);
});

test("prior session: skipped with a reason when not covered by the bars", () => {
  assert.equal(priorSessionAt(series(), at(5)).reason, "PRIOR_SESSION_NOT_IN_BARS");
  const { bars, cur } = twoSessions({ priorFrom: Date.parse("2026-12-10T02:00:00-07:00") }); // starts 10 h late
  assert.equal(priorSessionAt(bars, cur + 30 * MIN).reason, "PRIOR_SESSION_INCOMPLETE");
  assert.ok(!levelsAt({ bars, barTime: cur + 30 * MIN }).some((l) => l.sources.includes("prior_session")));
});

test("prior session: on Sunday night the prior session is Friday's (weekend has no bars)", () => {
  const fri = [];
  for (let t = Date.parse("2026-12-10T16:00:00-07:00"); t < Date.parse("2026-12-11T15:00:00-07:00"); t += 5 * MIN) fri.push({ time: t, ...Q });
  fri[3] = { ...fri[3], high: 7050 };
  const sun = Date.parse("2026-12-13T16:00:00-07:00");
  const bars = [...fri, { time: sun, ...Q }, { time: sun + 5 * MIN, ...Q }];
  const p = priorSessionAt(bars, sun + 10 * MIN);
  assert.equal(p.available, true);
  assert.equal(p.high, 7050);
  assert.equal(p.sessionStart, new Date(Date.parse("2026-12-10T16:00:00-07:00")).toISOString());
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
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: [] }), readSnapshot: () => null }),
    ...deps,
  },
  ...extra,
});

test("lane isolation: a throwing Levels & Traps lane never breaks the build or changes v1 output", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ buildLevelsTrapsV2: () => { throw new Error("boom"); } }));
  assert.equal(healthy.marketCharacter.vnext.cards.levelsTraps.schema, ENGINE29_V2_LEVELS_TRAPS_SCHEMA);
  const card = broken.marketCharacter.vnext.cards.levelsTraps;
  assert.equal(card.unavailableReason, "LANE_BUILD_ERROR");
  assert.equal(card.lane, "vnextLevelsTraps");
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.ok(!JSON.stringify(buildEngine29DownstreamContext(healthy)).includes("levelsTraps"));
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, cards: null } } }),
    (k, v) => (k === "generatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext.cards is identical");
  assert.equal(broken.marketCharacter.vnext.cards.activeMove.schema, healthy.marketCharacter.vnext.cards.activeMove.schema);
});

test("lane wiring: the card gets the foundations' 5m bars, Submicro levels and zone gate, prior memory and now (no extra data call)", async () => {
  let seen = null;
  let calls = 0;
  const prior = { schema: ENGINE29_V2_LEVELS_TRAPS_MEMORY_SCHEMA, events: [] };
  const five = [{ time: NOW - 20 * MIN, open: 7000, high: 7002, low: 6999, close: 7001 }];
  await buildEngine29CrossMarketStress(buildArgs({
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => { calls += 1; return { resolvedSymbol: "ESZ6", bars: five.map((b) => ({ ...b, time: b.time / 1000 })) }; }, readSnapshot: () => null }),
    buildLevelsTrapsV2: (a) => { seen = a; return { schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA }; },
  }, { priorLevelsTraps: prior }));
  assert.equal(calls, 1, "5m bars loaded once, by the foundations lane");
  assert.equal(seen.now, NOW);
  assert.equal(seen.priorMemory, prior);
  assert.equal(seen.bars5m.contract, "ESZ6");
  assert.equal(seen.submicro.available, false);
  assert.equal(seen.zoneGate.available, false);
  assert.deepEqual(seen.bars1h, { bars: [], contract: null }, "the anchor's 1h bars (none in this stub), no extra call");
  // foundations down -> card says unavailable, build fine
  const out = await buildEngine29CrossMarketStress(buildArgs({ loadFoundationInputsV2: async () => { throw new Error("5m feed down"); } }));
  assert.equal(out.marketCharacter.vnext.cards.levelsTraps.available, false);
  assert.equal(out.marketCharacter.vnext.cards.levelsTraps.reason, "ES_5M_NOT_LOADED");
  assert.deepEqual(out.laneErrors, []);
});

test("frozen inputs are never mutated (read-only on Engine 22 / Engine 26 / foundations)", () => {
  const bars = deepFreeze(series({ 4: { high: 7012, close: 7005 } }));
  const sub = deepFreeze(submicro([7010]));
  const gate = deepFreeze(zone());
  const mem = deepFreeze(steps(series(), {}, 3).memory);
  assert.doesNotThrow(() => resolveEngine29LevelsTraps({ bars5m: deepFreeze(bars5m(bars)), submicro: sub, zoneGate: gate, priorMemory: mem, now: closeOf(6) }));
});
