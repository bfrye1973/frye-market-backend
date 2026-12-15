// Engine 29 -> Engine 4 shadow feed (issue #873; Engine 4 Lead spec relayed by
// the owner Dec 14 2026). SHADOW ONLY, evidence only. Synthetic data only
// (real output shape: the cards are built by Engine 29's own card builders).
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { resolveEngine29LevelsTraps, levelsTrapsMemoryFromCard } from "../logic/engine29/v2/buildLevelsTraps.js";
import { resolveEngine29Squeeze, squeezeMemoryFromCard, ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA } from "../logic/engine29/v2/buildSqueeze.js";
import { resolveEngine29EsActiveMove } from "../logic/engine29/v2/buildEsActiveMove.js";
import { buildEngine29LiveTenMinuteCard } from "../logic/engine29/v2/buildLiveTenMinuteCard.js";
import { resolveEngine29OneHour } from "../logic/engine29/v2/buildOneHour.js";
import { ENGINE29_V2_LIVE_SCHEMA } from "../logic/engine29/v2/buildLiveTenMinuteV2.js";
import {
  buildEngine29ForEngine4, buildEngine29ForEngine4Latest, levelTypeOf, FEED_STALE_AFTER_MS, UNKNOWN, ZONE_VISIT_EVENTS_MAX,
} from "../logic/engine29/forEngine4/buildEngine29ForEngine4.js";
import { readEngine29ForEngine4, resetEngine29ForEngine4Cache } from "../logic/engine29/forEngine4/readEngine29ForEngine4.js";
import {
  appendEngine29ForEngine4DayFile, replayDayFileLines, readDayFileLines, dayFilePath, engine29ForEngine4Enabled, engine29ForEngine4Dir,
  engine29ForEngine4HistoryBody, engine29ForEngine4CurrentBody, sessionDateOf, feedsForCycle,
} from "../logic/engine29/forEngine4/engine29ForEngine4DayFile.js";

const MIN = 60 * 1000;
const AZ = (hm, day = "10") => Date.parse(`2026-12-${day}T${hm}:00-07:00`);
const iso = (ms) => new Date(ms).toISOString();
const azOf = (s) => new Date(Date.parse(s) - 7 * 3600 * 1000).toISOString().slice(11, 16);

// ---------- synthetic fixtures (same helpers as engine29TrapTwoStage) ----------

const Q = { open: 7000, high: 7002, low: 6998, close: 7000 };
function series(special = {}, count = 16, t0 = AZ("08:00")) {
  const out = [{ time: t0, open: 7000, high: 7020, low: 6980, close: 7000 }];
  for (let i = 1; i < count; i += 1) out.push({ time: t0 + i * 5 * MIN, ...Q, ...(special[i] || {}) });
  return out;
}
const bars5m = (bars, contract = "ESH7") => ({ available: true, reason: null, contract, bars, freshness: { status: "OK" } });
const SUB = { available: true, levels: [{ price: 7010 }, { price: 6990 }], levelCount: 2, publishedAt: "2026-12-09T00:00:00Z" };
const ZONE_GATE = { available: true, inZone: true, zones: [{ id: "E26Z-test1", low: 6985, high: 7030, midline: 7025 }] };
const VISIT_A = "E26V-aaaaaaaaaaaaaaaaaaaa";
const VISIT_B = "E26V-bbbbbbbbbbbbbbbbbbbb";
const location = (visits) => ({
  engine: "engine26.location.v3",
  zones: visits.map((v) => ({ id: "E26Z-test1", lo: 6985, hi: 7030, midline: 7025, visitId: v.visitId, visitStartedAt: iso(v.start) })),
});
const ZONES_FILE = [{ id: "E26Z-test1", lo: 6985, hi: 7030, mid: 7007.5 }];

// 1h bars with higher highs + higher lows (big swings, #887: 2.0 x typical range) -> BUYERS.
function h1Bars(now) {
  const highs = [10, 12, 15, 12, 10, 14, 17, 20, 17, 14, 18, 22, 25, 22, 19];
  const last = Math.floor(now / 3600e3) * 3600e3 - 3600e3; // last finished 1h bar
  return highs.map((h, i) => ({ time: last - (highs.length - 1 - i) * 3600e3, open: 7000 + 2 * h - 3, high: 7000 + 2 * h, low: 7000 + 2 * h - 10, close: 7000 + 2 * h - 2 }));
}
function bars30m(now) {
  const out = [];
  for (let t = AZ("04:00"); t + 30 * MIN <= now; t += 30 * MIN) out.push({ time: t, open: 7000, high: 7005, low: 6995, close: 7001 });
  return out;
}

// One Engine 29 build at `now` on the finished bars: every card built by its
// own builder, memories carried. Returns the saved state Engine 4 would read.
function buildAt(now, bars, prior = {}, { gate = ZONE_GATE, dir = "UP" } = {}) {
  const finished = bars.filter((b) => b.time + 5 * MIN <= now);
  const activeMove = resolveEngine29EsActiveMove({
    parent: { active: true, direction: dir, establishedBarTime: AZ("07:00"), establishedAt: iso(AZ("07:31")), latestTime: AZ("07:30"), latestClose: 7001 },
    bars30m: bars30m(now), contract: "ESH7", bars5m: bars5m(finished), priorMemory: prior.activeMove ?? null, now,
  });
  const levelsTraps = resolveEngine29LevelsTraps({ bars5m: bars5m(finished), submicro: SUB, zoneGate: gate, activeMove, priorMemory: prior.levelsTraps ?? null, now });
  const squeeze = resolveEngine29Squeeze({ bars5m: bars5m(finished), submicro: SUB, zoneGate: gate, levelsTraps, priorMemory: prior.squeeze ?? null, now });
  const last10 = Math.floor(now / (10 * MIN)) * 10 * MIN - 10 * MIN;
  const liveTenMinute = buildEngine29LiveTenMinuteCard({
    read: { schema: ENGINE29_V2_LIVE_SCHEMA, state: "UP_HOLDING", direction: "UP", latestCompletedBarTime: iso(last10), reason: "SYNTHETIC", completedBars: 20 },
    activeMove, now,
  });
  const oneHour = resolveEngine29OneHour({ bars1h: { bars: h1Bars(now), contract: "ESH7", freshness: { status: "OK" } }, now });
  const output = { version: "synthetic", timestamp: iso(now), overallState: "X", marketCharacter: { vnext: { shadowOnly: true, cards: { activeMove, levelsTraps, squeeze, oneHour, liveTenMinute } } } };
  return {
    output,
    levelsTrapsMemory: levelsTrapsMemoryFromCard(levelsTraps, prior.levelsTraps ?? null),
    squeezeMemory: squeezeMemoryFromCard(squeeze, prior.squeeze ?? null),
    activeMove: null,
  };
}

// Builds one minute after each 5m bar closes; returns the saved state after each.
function run(bars, upTo = bars.length, opts = {}) {
  const states = [];
  let prior = {};
  for (let i = 0; i < upTo; i += 1) {
    const now = bars[i].time + 6 * MIN;
    const s = buildAt(now, bars, prior, opts);
    states.push({ nowMs: now, ...s });
    prior = { levelsTraps: s.levelsTrapsMemory, squeeze: s.squeezeMemory };
  }
  return states;
}

const feedAt = (s, { visitId = VISIT_A, start = AZ("08:00"), visits = null, nowMs = s.nowMs } = {}) => buildEngine29ForEngine4({
  output: s.output, levelsTrapsMemory: s.levelsTrapsMemory, squeezeMemory: s.squeezeMemory,
  engine26Location: location(visits ?? [{ visitId, start }]), zonesFromFile: ZONES_FILE,
  nowMs, zone: { id: "E26Z-test1", low: 6985, high: 7030, midline: 7025 }, visitId,
});
const traps = (f) => f.zoneVisitEvents.filter((e) => e.type === "TRAP");
const NO_TRADE_WORDS = /\b(BUY|SELL|LONG|SHORT|GO|ENTRY|ENTER|EXIT)\b/;
// LONG_RISK / SHORT_RISK (and BUYERS_TRAPPED / SELLERS_TRAPPED) are the owner's evidence words.
const scrubbed = (x) => JSON.stringify(x).replace(/LONG_RISK|SHORT_RISK|BUYERS_TRAPPED|SELLERS_TRAPPED/g, "");

// ---------- latest ----------

test("latest: every block from its own card, with its own candle time; no trade words", () => {
  const [s] = run(series(), 4).slice(-1);
  const f = feedAt(s);
  const L = f.latest;
  assert.equal(f.schema, "engine29.forEngine4.v1");
  assert.equal(L.freshness.status, "OK");
  assert.equal(L.contract, "ESH7");
  assert.equal(L.activeMove.value, "UP");
  assert.equal(L.activeMove.candleTf, "30m");
  assert.ok(Date.parse(L.activeMove.candleCloseUtc) <= s.nowMs);
  assert.equal(typeof L.activeMove.startPrice, "number");
  assert.ok("bestPrice" in L.activeMove && "pointsStartToBest" in L.activeMove && "startTimeUtc" in L.activeMove);
  assert.equal(L.live10m.value, "HOLDING");
  assert.equal(L.live10m.relationToMove, "WITH");
  assert.equal(L.live10m.candleTf, "10m");
  assert.equal(L.squeeze.value, "NONE");
  assert.equal(L.squeeze.candleTf, "5m");
  assert.equal(L.inZoneRisk.value, "NONE");
  assert.equal(L.oneHourControl.value, "BUYERS");
  assert.equal(L.oneHourControl.candleTf, "1h");
  for (const k of ["activeMove", "live10m", "squeeze", "inZoneRisk", "oneHourControl"]) {
    assert.ok(L[k].candleStartUtc, `${k} has its candle time`);
    assert.ok(Date.parse(L[k].candleCloseUtc) <= s.nowMs, `${k} candle finished`);
  }
  assert.equal(NO_TRADE_WORDS.test(scrubbed(f)), false);
});

test("live 10m: CONSOLIDATING and NO_MOVE read STALL (card state kept)", () => {
  const [s] = run(series(), 4).slice(-1);
  for (const [cardState, readState] of [["CONSOLIDATING", "CONSOLIDATING"], ["NO_MOVE", "NO_MATERIAL_MOVE"]]) {
    const c = buildEngine29LiveTenMinuteCard({
      read: { schema: ENGINE29_V2_LIVE_SCHEMA, state: readState, direction: null, latestCompletedBarTime: iso(Math.floor(s.nowMs / 600000) * 600000 - 600000), completedBars: 20 },
      activeMove: s.output.marketCharacter.vnext.cards.activeMove, now: s.nowMs,
    });
    const out = structuredClone(s.output);
    out.marketCharacter.vnext.cards.liveTenMinute = c;
    const L = buildEngine29ForEngine4Latest({ output: out, nowMs: s.nowMs });
    assert.equal(L.live10m.value, "STALL");
    assert.equal(L.live10m.cardState, cardState);
    assert.equal(L.live10m.relationToMove, "NO_DIRECTION");
  }
});

// ---------- stale / missing data reads UNKNOWN, never "no trap" ----------

test("stale input reads UNKNOWN (never NONE / no trap), and never falls back to older data", () => {
  const bars = series({ 2: { high: 7013, close: 7006 } });
  const states = run(bars, 4);
  const s = states.at(-1);
  // Engine 4 asks 11 min after the last build: everything UNKNOWN, no events listed.
  const late = feedAt(s, { nowMs: s.nowMs + FEED_STALE_AFTER_MS + MIN });
  assert.equal(late.latest.freshness.status, "STALE");
  assert.equal(late.latest.freshness.reason, "ENGINE29_OUTPUT_STALE");
  for (const k of ["activeMove", "live10m", "squeeze", "inZoneRisk", "oneHourControl"]) assert.equal(late.latest[k].value, UNKNOWN);
  assert.equal(late.zoneVisit.status, UNKNOWN);
  assert.deepEqual(late.zoneVisitEvents, []);
  // Missing output -> UNAVAILABLE; missing memory -> visit UNKNOWN (not an empty "no trap" list).
  assert.equal(feedAt({ ...s, output: null }).latest.freshness.status, "UNAVAILABLE");
  const noMem = feedAt({ ...s, levelsTrapsMemory: null });
  assert.equal(noMem.zoneVisit.status, UNKNOWN);
  assert.equal(noMem.zoneVisit.sources.levelsTraps, "MEMORY_MISSING");
  // A card stale by its own rule -> that block UNKNOWN with the card's reason.
  const out = structuredClone(s.output);
  out.marketCharacter.vnext.cards.levelsTraps.stale = true;
  out.marketCharacter.vnext.cards.levelsTraps.staleReason = "ES_5M_STALE";
  const L = buildEngine29ForEngine4Latest({ output: out, nowMs: s.nowMs });
  assert.deepEqual([L.inZoneRisk.value, L.inZoneRisk.reason], [UNKNOWN, "ES_5M_STALE"]);
  assert.equal(L.activeMove.value, "UP");
  // A card that failed to build -> UNKNOWN.
  out.marketCharacter.vnext.cards.squeeze = { available: false, unavailableReason: "LANE_BUILD_ERROR", lane: "vnextSqueeze", error: "x" };
  assert.equal(buildEngine29ForEngine4Latest({ output: out, nowMs: s.nowMs }).squeeze.value, UNKNOWN);
  // Closed session -> STALE with a session reason.
  const sat = buildEngine29ForEngine4Latest({ output: s.output, nowMs: AZ("12:00", "12") });
  assert.deepEqual([sat.freshness.status, sat.freshness.reason], ["STALE", "ES_SESSION_CLOSED"]);
});

test("no lookahead: output from the future refused; a candle closing after nowMs is UNKNOWN; later events not listed", () => {
  const bars = series({ 2: { high: 7013, close: 7006 } });
  const states = run(bars, 5);
  const s = states.at(-1);
  const early = feedAt(s, { nowMs: s.nowMs - 2 * MIN }); // output built 2 min after nowMs
  assert.deepEqual([early.latest.freshness.status, early.latest.freshness.reason], ["UNAVAILABLE", "ENGINE29_OUTPUT_FROM_THE_FUTURE"]);
  // within the 60 s clock-skew tolerance: blocks whose candle closes after nowMs are UNKNOWN
  // built 30 s after the 08:20 bar closed; Engine 4 asks 1 ms before that close
  const built = buildAt(bars[4].time + 5 * MIN + 30 * 1000, bars, { levelsTraps: states[3].levelsTrapsMemory, squeeze: states[3].squeezeMemory });
  const skew = feedAt({ nowMs: bars[4].time + 5 * MIN + 30 * 1000, ...built }, { nowMs: bars[4].time + 5 * MIN - 1 });
  assert.equal(skew.latest.freshness.status, "OK");
  assert.equal(skew.latest.squeeze.value, UNKNOWN);
  assert.equal(skew.latest.squeeze.reason, "CANDLE_AFTER_NOW");
  for (const e of skew.zoneVisitEvents) assert.ok(Date.parse(e.candleCloseUtc) <= bars[4].time + 5 * MIN - 1);
});

// ---------- zone visit events: two-stage traps ----------

test("POSSIBLE -> CONFIRMED: two lines (stage change = new event), 5m then 10m candle, level type, break, points from midline", () => {
  const bars = series({ 2: { high: 7013, close: 7006 } }); // 08:10 bar pokes the Submicro 7010 by 3, closes back
  // Active Move DOWN: buyers trapped is WITH the move (an AGAINST_MOVE trap sets no flag, #856)
  const states = run(bars, 5, { dir: "DOWN" });
  const possible = traps(feedAt(states[2]));
  assert.equal(possible.length, 1);
  assert.deepEqual([possible[0].stage, possible[0].candleTf, azOf(possible[0].candleStartUtc)], ["POSSIBLE", "5m", "08:10"]);
  const f = feedAt(states.at(-1));
  const t = traps(f);
  assert.deepEqual(t.map((e) => e.stage), ["POSSIBLE", "CONFIRMED"]);
  const [p, c] = t;
  assert.equal(p.trapId, c.trapId);
  assert.notEqual(p.eventId, c.eventId);
  assert.deepEqual([c.candleTf, azOf(c.candleStartUtc), azOf(c.candleCloseUtc)], ["10m", "08:10", "08:20"]);
  for (const e of t) {
    assert.equal(e.visitId, VISIT_A);
    assert.equal(e.zoneId, "E26Z-test1");
    assert.equal(e.type, "TRAP");
    assert.equal(e.side, "RESISTANCE");
    assert.equal(e.trapped, "BUYERS");
    assert.equal(e.levelType, "E22_SUBMICRO");
    assert.equal(e.levelPrice, 7010);
    assert.equal(e.breakPts, 3);
    assert.equal(e.levelPtsFromMidline, -15); // 7010 - midline 7025
    assert.ok(e.firstPublishedUtc && Date.parse(e.firstPublishedUtc) <= states.at(-1).nowMs);
  }
  // the CONFIRMED in-zone trap sets LONG_RISK; the POSSIBLE stage did not
  assert.equal(feedAt(states[2]).latest.inZoneRisk.value, "NONE");
  assert.equal(f.latest.inZoneRisk.value, "LONG_RISK");
  assert.ok(f.latest.inZoneRisk.active[0].eventId.endsWith(":CONFIRMED"));
});

test("POSSIBLE -> CANCELLED: the 10m bar closes beyond the level; no risk flag", () => {
  const bars = series({ 2: { high: 7013, close: 7006 }, 3: { high: 7016, low: 7006, close: 7014 } });
  const f = feedAt(run(bars, 5).at(-1));
  const t = traps(f);
  assert.deepEqual(t.map((e) => [e.stage, e.candleTf]), [["POSSIBLE", "5m"], ["CANCELLED", "10m"]]);
  assert.equal(f.latest.inZoneRisk.value, "NONE");
});

test("30-min cooldown: the same level and side is not listed again inside 30 min", () => {
  const sp = { 3: { high: 7013, close: 7006 }, 5: { high: 7013.5, close: 7006 }, 9: { high: 7012.5, close: 7006 } };
  const f = feedAt(run(series(sp), 12).at(-1));
  const t = traps(f);
  assert.deepEqual(t.map((e) => [e.stage, azOf(e.candleStartUtc)]), [["CONFIRMED", "08:10"], ["CONFIRMED", "08:40"]]);
  assert.ok(Date.parse(t[1].candleStartUtc) - Date.parse(t[0].candleStartUtc) >= 30 * MIN);
});

test("two zone visits in one day: each visit lists only its own events; day file keyed by visit", (t) => {
  const bars = series({ 2: { high: 7013, close: 7006 }, 11: { low: 6987, close: 6995 } }, 14);
  const states = run(bars, 14);
  const last = states.at(-1);
  // visit A 08:00-08:30 (ended), visit B from 08:50
  const a = feedAt({ ...last }, { visitId: VISIT_A, start: AZ("08:00") });
  const b = feedAt({ ...last }, { visitId: VISIT_B, start: AZ("08:50") });
  assert.ok(traps(a).some((e) => e.trapped === "BUYERS"));
  assert.ok(traps(b).every((e) => Date.parse(e.candleStartUtc) >= AZ("08:50")));
  assert.ok(traps(b).some((e) => e.trapped === "SELLERS"));
  assert.ok(traps(b).every((e) => e.visitId === VISIT_B));
  assert.equal(traps(b).some((e) => e.trapped === "BUYERS"), false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29e4-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ENGINE29_FOR_ENGINE4_ENABLED: "1" };
  for (const s of states) {
    const visits = s.nowMs < AZ("08:30") ? [{ visitId: VISIT_A, start: AZ("08:00") }] : s.nowMs >= AZ("08:55") ? [{ visitId: VISIT_B, start: AZ("08:50") }] : [];
    appendEngine29ForEngine4DayFile({ nowMs: s.nowMs, env, dir, inputs: { ...s, engine26Location: location(visits), zonesFromFile: ZONES_FILE } });
  }
  const lines = readDayFileLines(dayFilePath("2026-12-10", dir)).lines;
  const ev = lines.filter((l) => l.kind === "EVENT");
  assert.ok(ev.some((l) => l.visitId === VISIT_A) && ev.some((l) => l.visitId === VISIT_B));
  for (const l of ev) {
    const start = l.visitId === VISIT_A ? AZ("08:00") : AZ("08:50");
    assert.ok(Date.parse(l.event.candleStartUtc) >= start);
  }
  // counted once
  const keys = ev.map((l) => `${l.visitId}|${l.event.eventId}`);
  assert.equal(new Set(keys).size, keys.length);
});

test("squeeze changes in the visit are SQUEEZE_CHANGE events (side = direction, no level)", () => {
  const s = run(series(), 6).at(-1);
  const mem = structuredClone(s.squeezeMemory);
  mem.events.push({ id: "SQ1:WATCH", squeezeId: "SQ1", direction: "UP", from: "NONE", to: "WATCH", reasons: [{ reason: "FAST_MOVE" }],
    barTime: iso(AZ("08:15")), barCloseTime: iso(AZ("08:20")), contract: "ESH7", live: true, detectedAt: iso(AZ("08:21")), inZone: true, raw: { close: 7012, high: 7013, low: 7000 } });
  const f = feedAt({ ...s, squeezeMemory: mem });
  const e = f.zoneVisitEvents.find((x) => x.type === "SQUEEZE_CHANGE");
  assert.deepEqual([e.side, e.squeezeFrom, e.squeezeTo, e.stage, e.levelType, e.price, e.pricePtsFromMidline], ["UP", "NONE", "WATCH", null, null, 7012, -13]);
  assert.equal(ENGINE29_V2_SQUEEZE_MEMORY_SCHEMA, mem.schema);
});

test("visit guards: no visit id -> NO_VISIT; not an Engine 26 id or unknown start -> UNKNOWN", () => {
  const s = run(series(), 4).at(-1);
  const base = { output: s.output, levelsTrapsMemory: s.levelsTrapsMemory, squeezeMemory: s.squeezeMemory, nowMs: s.nowMs };
  assert.equal(buildEngine29ForEngine4(base).zoneVisit.status, "NO_VISIT");
  assert.equal(buildEngine29ForEngine4({ ...base, visitId: "V-1" }).zoneVisit.reason, "VISIT_ID_NOT_ENGINE26");
  assert.equal(buildEngine29ForEngine4({ ...base, visitId: VISIT_A }).zoneVisit.reason, "VISIT_START_UNKNOWN");
  // the caller's start works without the Engine 26 location; zone midline from the zones file
  const f = buildEngine29ForEngine4({ ...base, visitId: VISIT_A, zone: { id: "E26Z-test1", visitStartedAt: iso(AZ("08:00")) }, zonesFromFile: ZONES_FILE });
  assert.deepEqual([f.zoneVisit.status, f.zoneVisit.zoneMidline, f.zoneVisit.zoneLow, f.zoneVisit.inZonesFile], ["OK", 7007.5, 6985, true]);
  assert.ok(ZONE_VISIT_EVENTS_MAX >= 100);
});

test("level types map from the card's sources; display-only levels are OTHER", () => {
  assert.equal(levelTypeOf(["ZONE_EDGE_LOW", "ENGINE22_SUBMICRO"]), "ZONE_EDGE");
  assert.equal(levelTypeOf(["ZONE_MIDLINE"]), "ZONE_MIDLINE");
  assert.equal(levelTypeOf(["engine18_line"]), "E18");
  assert.equal(levelTypeOf(["h1_swing"]), "H1_HIGH_LOW");
  assert.equal(levelTypeOf(["prior_session"]), "PRIOR_DAY");
  assert.equal(levelTypeOf(["OVERNIGHT_LOW"]), "OVERNIGHT");
  assert.equal(levelTypeOf(["CASH_PREMARKET_HIGH"]), "PREMARKET");
  assert.equal(levelTypeOf(["SWING_HIGH_5M", "SESSION_HIGH"]), "OTHER");
});

// ---------- day file, replay, reader, routes ----------

test("a replay of the saved states writes exactly the live day file lines", (t) => {
  const bars = series({ 2: { high: 7013, close: 7006 }, 3: { high: 7016, low: 7006, close: 7014 }, 8: { low: 6987, close: 6995 } }, 14);
  const states = run(bars, 14).map((s) => ({ ...s, engine26Location: location([{ visitId: VISIT_A, start: AZ("08:00") }]), zonesFromFile: ZONES_FILE }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29e4-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ENGINE29_FOR_ENGINE4_ENABLED: "1" };
  for (const s of states) appendEngine29ForEngine4DayFile({ nowMs: s.nowMs, env, dir, inputs: s });
  // the same cycle again (or a later one with nothing new) writes nothing: one line per change
  const lastState = states.at(-1);
  assert.deepEqual(appendEngine29ForEngine4DayFile({ nowMs: lastState.nowMs, env, dir, inputs: lastState }).reason, "NO_CHANGE");
  assert.equal(appendEngine29ForEngine4DayFile({ nowMs: lastState.nowMs + MIN, env, dir, inputs: lastState }).written, false);
  const live = readDayFileLines(dayFilePath("2026-12-10", dir)).lines;
  const replay = replayDayFileLines(states, { date: "2026-12-10" });
  assert.deepEqual(replay, live);
  assert.ok(live.filter((l) => l.kind === "EVENT").length >= 3);
  assert.ok(live.filter((l) => l.kind === "LATEST").length >= 1);
  assert.equal(sessionDateOf(AZ("15:30")), "2026-12-11"); // CME session date (AZ), like the bar archive
  assert.equal(scrubbed(live).match(NO_TRADE_WORDS), null);
});

test("switch default OFF: nothing written; the reader still works", (t) => {
  assert.equal(engine29ForEngine4Enabled({}), false);
  assert.equal(engine29ForEngine4Enabled({ ENGINE29_FOR_ENGINE4_ENABLED: "0" }), false);
  assert.equal(engine29ForEngine4Enabled({ ENGINE29_FOR_ENGINE4_ENABLED: "1" }), true);
  assert.equal(engine29ForEngine4Dir({ REPLAY_DATA_DIR: "/var/data" }), "/var/data/replay/engine29-for-engine4");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29e4-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = run(series(), 4).at(-1);
  assert.deepEqual(appendEngine29ForEngine4DayFile({ nowMs: s.nowMs, env: {}, dir, inputs: s }), { written: false, reason: "SWITCH_OFF" });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("reader: reads the saved files, never throws, re-parses only on change, never writes", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29e4-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  resetEngine29ForEngine4Cache();
  const s = run(series({ 2: { high: 7013, close: 7006 } }), 5).at(-1);
  const files = { output: path.join(dir, "o.json"), levelsTraps: path.join(dir, "l.json"), squeeze: path.join(dir, "s.json") };
  fs.writeFileSync(files.output, JSON.stringify(s.output));
  fs.writeFileSync(files.levelsTraps, JSON.stringify(s.levelsTrapsMemory));
  fs.writeFileSync(files.squeeze, JSON.stringify(s.squeezeMemory));
  const opts = { files, engine26Location: location([{ visitId: VISIT_A, start: AZ("08:00") }]), readOwnerZones: () => ZONES_FILE };
  const before = fs.readdirSync(dir).sort();
  const t0 = process.hrtime.bigint();
  const r = readEngine29ForEngine4({ nowMs: s.nowMs, zone: { id: "E26Z-test1", low: 6985, high: 7030, midline: 7025 }, visitId: VISIT_A }, opts);
  const r2 = readEngine29ForEngine4({ nowMs: s.nowMs, zone: { id: "E26Z-test1", low: 6985, high: 7030, midline: 7025 }, visitId: VISIT_A }, opts);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 500, `took ${ms} ms`);
  assert.deepEqual(r, r2);
  assert.deepEqual(r, feedAt(s));
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
  // garbage files / throwing readers: UNAVAILABLE / UNKNOWN, no throw
  fs.writeFileSync(files.output, "{not json");
  resetEngine29ForEngine4Cache();
  assert.equal(readEngine29ForEngine4({ nowMs: s.nowMs, visitId: VISIT_A }, opts).latest.freshness.status, "UNAVAILABLE");
  const boom = readEngine29ForEngine4({ nowMs: s.nowMs }, { readJson: () => { throw new Error("x"); } });
  assert.equal(boom.latest.freshness.status, "UNAVAILABLE");
  assert.equal(readEngine29ForEngine4().latest.freshness.status, "UNAVAILABLE");
});

test("routes: history validates the date and returns the day's lines; current body carries the feed", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29e4-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ENGINE29_FOR_ENGINE4_ENABLED: "1", ENGINE29_FOR_ENGINE4_DIR: dir };
  const states = run(series({ 2: { high: 7013, close: 7006 } }), 5);
  for (const s of states) appendEngine29ForEngine4DayFile({ nowMs: s.nowMs, env, dir, inputs: { ...s, engine26Location: location([{ visitId: VISIT_A, start: AZ("08:00") }]), zonesFromFile: ZONES_FILE } });
  assert.equal(engine29ForEngine4HistoryBody({ date: "12/10/2026" }, { env }).code, 400);
  const h = engine29ForEngine4HistoryBody({ date: "2026-12-10" }, { env });
  assert.equal(h.code, 200);
  assert.equal(h.body.ok, true);
  assert.ok(h.body.eventLines >= 2);
  const none = engine29ForEngine4HistoryBody({ date: "2026-12-01" }, { env });
  assert.deepEqual([none.body.ok, none.body.reason, none.body.lines.length], [true, "NOT_FOUND", 0]);
  const s = states.at(-1);
  const cur = engine29ForEngine4CurrentBody({ visitId: VISIT_A, visitStartedAt: iso(AZ("08:00")), zoneId: "E26Z-test1", low: "6985", high: "7030", midline: "7025" },
    { nowMs: s.nowMs, env, read: (args) => feedAt(s, { visitId: args.visitId }) });
  assert.equal(cur.switchOn, true);
  assert.equal(cur.feed.latest.freshness.status, "OK");
  assert.ok(cur.today.eventLines >= 2);
});

test("cycle feeds: one per open Engine 26 visit, else one latest-only feed", () => {
  const s = run(series(), 4).at(-1);
  assert.equal(feedsForCycle({ ...s, engine26Location: null }).length, 1);
  assert.equal(feedsForCycle({ ...s, engine26Location: location([{ visitId: VISIT_A, start: AZ("08:00") }, { visitId: VISIT_B, start: AZ("08:05") }]) }).length, 2);
});

test("backfill (server script, pure part): events from the saved logs at each saved Engine 26 snapshot; latest UNKNOWN; point in time", async () => {
  const { backfillLines, parseArgs } = await import("../scripts/engine29ForEngine4Backfill.js");
  assert.deepEqual(parseArgs(["--date", "2026-12-14", "--write"]).write, true);
  const bars = series({ 2: { high: 7013, close: 7006 }, 8: { low: 6987, close: 6995 } }, 14);
  const last = run(bars, 14).at(-1);
  const snapshots = [];
  for (let t = AZ("08:03"); t <= AZ("09:12"); t += 3 * MIN) snapshots.push({ nowMs: t, engine26Location: location([{ visitId: VISIT_A, start: AZ("08:00") }]) });
  const { lines, stats } = backfillLines({ date: "2026-12-10", snapshots, levelsTrapsEvents: last.levelsTrapsMemory.events,
    squeezeEvents: last.squeezeMemory.events, zonesFromFile: ZONES_FILE, contract: "ESH7" });
  assert.equal(lines[0].kind, "LATEST");
  assert.equal(lines[0].latest.activeMove.value, UNKNOWN);
  assert.equal(lines[0].latest.inZoneRisk.reason, "NOT_REBUILDABLE_NO_SAVED_V2_CARDS");
  const ev = lines.filter((l) => l.kind === "EVENT");
  assert.ok(ev.length >= 3);
  assert.ok(ev.every((l) => l.backfill === true && l.visitId === VISIT_A));
  // never listed before its candle finished and it was published
  for (const l of ev) {
    assert.ok(Date.parse(l.event.candleCloseUtc) <= Date.parse(l.writtenAtUtc));
    assert.ok(Date.parse(l.event.firstPublishedUtc) <= Date.parse(l.writtenAtUtc) + 60 * 1000);
  }
  assert.deepEqual(ev.filter((l) => l.event.type === "TRAP").map((l) => l.event.stage).slice(0, 2), ["POSSIBLE", "CONFIRMED"]);
  assert.equal(stats.visits, 1);
  assert.equal(scrubbed(lines).match(NO_TRADE_WORDS), null);
});
