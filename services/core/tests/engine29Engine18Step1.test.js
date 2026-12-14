// Engine 29 Engine 18 step 1 (issue #833) — Engine 18 lines as trap levels +
// Engine 18 proof on events. SHADOW ONLY. Synthetic data only (real record
// shape of engine18.levelRecord.v1, no real market data).
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  readEngine18LevelRecord,
  loadEngine18ForEngine29,
  fetchEngine18LevelRecords,
  compactEngine18Record,
  minuteGap,
  lastTradeSeconds,
  RECORD_WINDOW_S,
  ENGINE29_V2_ENGINE18_STATE_SCHEMA,
} from "../logic/engine29/v2/readEngine18LevelRecord.js";
import { engine18LinesAt, engine18LineKey, engine18ProofFor } from "../logic/engine29/v2/engine18Levels.js";
import { resolveEngine29LevelsTraps, levelsAt, ENGINE29_V2_LEVELS_TRAPS_SCHEMA } from "../logic/engine29/v2/buildLevelsTraps.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";

const MIN = 60 * 1000;
const AZ = (hm, day = "2026-12-11") => Date.parse(`${day}T${hm}:00-07:00`);
const S = (ms) => Math.floor(ms / 1000);
const deepFreeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };

// ---------- synthetic Engine 18 records (shape of engine18.levelRecord.v1) ----------

function rec(tMs, { contract = "ESZ6", lines = [], currentRead = { tone: "NEUTRAL", type: null }, connected = true, lastTradeAgoS = 2, recordedAfterS = 12 } = {}) {
  const t = S(tMs);
  return {
    schema: "engine18.levelRecord.v1", t, time: null, recordedAt: t + recordedAfterS, price: 7050, contract, liveSchema: "engine18.live.v2",
    breakRule: null, lines, watched: [], currentRead, profile: null,
    health: { status: "LIVE", phase: "STREAMING", connected, reconnects: 0, lastTradeAt: new Date((t - lastTradeAgoS) * 1000).toISOString() },
  };
}
const line = (over = {}) => ({
  id: "L1", side: "SELL", homeSide: "SELL", price: 7068, state: "UNTESTED", vote: "DEFENDED", warnings: [], strength: 2,
  strengthExOwnerZone: 2, sources: ["PROVEN"], independentSourceTypes: ["PROVEN"], underTest: false,
  firstSeenT: S(AZ("05:00")), lastProofT: null, sweepsCounted: 0, pokes: 0, distancePts: 20, insideOwnerZones: [],
  break5At: null, defenseFailingAt: null, ...over,
});
// Read object as the lane hands it to the card (in-process).
const readOf = (records) => {
  const recs = records.map(compactEngine18Record).filter(Boolean).sort((a, b) => a.t - b.t);
  return { available: true, reason: null, records: recs, contract: recs.at(-1)?.contract ?? null, fetch: null };
};

// ---------- Case #2 (synthetic, Dec 11 open) ----------
// 05:30 AZ bar sets a wide range (session / pre-market high 7095, low 7000).
// Quiet bars 7040-7046. 06:30 bar pokes through the Engine 18 SELL 7,068 line
// to 7,077 and closes 7,072 (beyond). 06:35 bar closes back inside at 7,054.
// Engine 18: line UNTESTED -> UNDER_TEST -> SWEPT_AND_HELD at the 06:40 minute;
// currentRead NO_DEFENSE during the poke, CEILING_DEFENDED on the close back.
// One record missing (06:33) and one with no trade for 90 s (06:37) = gaps.
const BAR = 5 * MIN;
const Q = { open: 7043, high: 7046, low: 7040, close: 7043 };
function case2Bars() {
  const bars = [{ time: AZ("05:30"), open: 7040, high: 7095, low: 7000, close: 7043 }];
  for (let t = AZ("05:35"); t < AZ("06:30"); t += BAR) bars.push({ time: t, ...Q });
  bars.push({ time: AZ("06:30"), open: 7050, high: 7077, low: 7049, close: 7072 });
  bars.push({ time: AZ("06:35"), open: 7071, high: 7074, low: 7052, close: 7054 });
  for (let t = AZ("06:40"); t <= AZ("06:50"); t += BAR) bars.push({ time: t, open: 7053, high: 7056, low: 7050, close: 7053 });
  return bars;
}
function case2Records({ contract = "ESZ6", firstSeenT = S(AZ("05:00")) } = {}) {
  const out = [];
  for (let t = AZ("05:31"); t <= AZ("06:55"); t += MIN) {
    if (t === AZ("06:33")) continue; // missing minute
    const poke = t > AZ("06:30") && t <= AZ("06:35");
    const back = t > AZ("06:35") && t <= AZ("06:40");
    const after = t >= AZ("06:40");
    const sell = line({
      firstSeenT,
      state: after ? "SWEPT_AND_HELD" : poke || back ? "UNDER_TEST" : "UNTESTED",
      sweepsCounted: after ? 1 : 0, pokes: poke || back || after ? 1 : 0,
    });
    const buy = line({ id: "L2", side: "BUY", homeSide: "BUY", price: 7020, firstSeenT: S(AZ("04:00")) });
    out.push(rec(t, {
      contract, lines: [sell, buy],
      currentRead: poke ? { tone: "NEUTRAL", type: "NO_DEFENSE" } : back ? { tone: "NEUTRAL", type: "CEILING_DEFENDED" } : { tone: "NEUTRAL", type: null },
      lastTradeAgoS: t === AZ("06:37") ? 90 : 2,
    }));
  }
  return out;
}
const bars5m = (bars, contract = "ESZ6") => ({ available: true, reason: null, contract, bars, freshness: { status: "OK" } });

// One build a minute after each bar closes (as the 3-min build would), memory carried through.
function run(bars, engine18, { contract = "ESZ6", upTo = bars.length } = {}) {
  let memory = null;
  let card = null;
  const events = [];
  for (let i = 0; i < upTo; i += 1) {
    card = resolveEngine29LevelsTraps({ bars5m: bars5m(bars, contract), engine18, priorMemory: memory, now: bars[i].time + BAR + MIN });
    events.push(...card.newEvents);
    memory = { ...card, schema: "engine29.vnext.levelsTraps.memory.v1", lastProcessedBarTime: card.freshness.lastProcessedBarTime,
      pending: card.pendingBreaks.map((p) => ({ ...p, pokeBarTime: Date.parse(p.pokeBarTime) })),
      touchRuns: Object.fromEntries(Object.entries(card.touchRuns).map(([k, v]) => [k, { ...v, lastTouchBarTime: Date.parse(v.lastTouchBarTime) }])),
      warnings: card.warnings.active, events: [...(memory?.events || []), ...card.newEvents] };
  }
  return { events, card };
}

test("Case #2 (synthetic Dec 11 open): poke through the Engine 18 SELL 7,068 line, 5m close back inside -> BUYERS_TRAPPED with SWEPT_AND_HELD proof", () => {
  const { events, card } = run(case2Bars(), readOf(case2Records()));
  const at = events.filter((e) => e.level === 7068);
  assert.equal(at.length, 1);
  const e = at[0];
  assert.equal(e.type, "BUYERS_TRAPPED");
  assert.ok(e.levelSources.includes("engine18_line"), "level comes from the Engine 18 line");
  assert.equal(e.pokeExtreme, 7077);
  assert.equal(e.close, 7054);
  assert.equal(e.barsToCloseBack, 1);
  assert.equal(e.barTime, new Date(AZ("06:35")).toISOString());
  const p = e.engine18Proof;
  assert.equal(p.available, true);
  assert.equal(p.linesAtLevel.length, 1);
  assert.equal(p.linesAtLevel[0].state, "SWEPT_AND_HELD");
  assert.equal(p.linesAtLevel[0].sweepsCounted, 1);
  assert.equal(p.linesAtLevel[0].pokes, 1);
  assert.equal(p.linesAtLevel[0].side, "SELL");
  assert.equal(p.linesReadAt, new Date(AZ("06:40")).toISOString());
  assert.equal(p.linesReadFrom, "BAR_CLOSE_MINUTE");
  assert.equal(p.linesAtLevel[0].lineKey, engine18LineKey("ESZ6", { homeSide: "SELL", price: 7068, firstSeenT: S(AZ("05:00")) }));
  // currentRead for every minute of the poke bar and the close-back bar, gaps labelled
  assert.deepEqual(p.pokeMinutes.map((m) => m.currentRead?.type ?? null), ["NO_DEFENSE", "NO_DEFENSE", null, "NO_DEFENSE", "NO_DEFENSE"]);
  assert.deepEqual(p.pokeMinutes[2], { t: new Date(AZ("06:33")).toISOString(), currentRead: null, contract: null, gap: true, gapReason: "RECORD_MISSING" });
  assert.deepEqual(p.closeBackMinutes.map((m) => m.currentRead.type), Array(5).fill("CEILING_DEFENDED"));
  assert.equal(p.closeBackMinutes[1].gapReason, "NO_TRADE_FOR_OVER_60S", "06:37: last trade 90 s old");
  assert.equal(p.closeBackMinutes[1].currentRead.type, "CEILING_DEFENDED", "a gap minute is labelled, its read is still shown");
  assert.equal(p.gapMinutes, 2);
  assert.equal(p.flowBeyondLevel, "NOT_AVAILABLE");
  assert.equal(p.walls, "NOT_AVAILABLE");
  // evidence only
  const text = JSON.stringify(card);
  for (const w of ['"BUY_NOW', '"SELL_NOW', '"GO"', '"LONG"', '"SHORT"', '"ENTER']) assert.ok(!text.includes(w), `no ${w}`);
  assert.equal(card.sources.engine18.available, true);
  assert.equal(card.sources.engine18.contractMatch, true);
  assert.equal(card.sources.engine18.flowBeyondLevel, "NOT_AVAILABLE");
  assert.equal(card.sources.engine18.walls, "NOT_AVAILABLE");
  assert.equal(card.sources.engine18.dataGap, "NOT_AVAILABLE");
  assert.ok(!text.includes('"records"'), "no Engine 18 records published");
});

test("proof never changes how traps are decided: same events with and without Engine 18 proof (level given another way)", () => {
  const bars = case2Bars();
  const sub = { available: true, levels: [{ price: 7068 }], levelCount: 1, publishedAt: "2026-12-11T00:00:00Z" };
  const strip = (es) => es.map(({ engine18Proof, levelSources, detectedAt, ...rest }) => rest);
  let m1 = null, m2 = null;
  const a = [], b = [];
  for (let i = 0; i < bars.length; i += 1) {
    const now = bars[i].time + BAR + MIN;
    const c1 = resolveEngine29LevelsTraps({ bars5m: bars5m(bars), submicro: sub, priorMemory: m1, now });
    const c2 = resolveEngine29LevelsTraps({ bars5m: bars5m(bars), submicro: sub, engine18: readOf(case2Records()), priorMemory: m2, now });
    a.push(...c1.newEvents); b.push(...c2.newEvents);
    const mem = (c, m) => ({ schema: "engine29.vnext.levelsTraps.memory.v1", contract: c.contract, lastProcessedBarTime: c.freshness.lastProcessedBarTime,
      pending: c.pendingBreaks.map((p) => ({ ...p, pokeBarTime: Date.parse(p.pokeBarTime) })),
      touchRuns: Object.fromEntries(Object.entries(c.touchRuns).map(([k, v]) => [k, { ...v, lastTouchBarTime: Date.parse(v.lastTouchBarTime) }])),
      warnings: c.warnings.active, events: [...(m?.events || []), ...c.newEvents] });
    m1 = mem(c1, m1); m2 = mem(c2, m2);
  }
  assert.ok(a.length > 0);
  assert.deepEqual(strip(b), strip(a));
  assert.ok(b.every((e) => e.engine18Proof), "proof on every event");
  assert.ok(a.every((e) => !("engine18Proof" in e)), "no Engine 18 read -> no proof field (old output unchanged)");
});

// ---------- gap rule ----------

test("gap rule: missing record, not connected, last trade > 60 s before t, unreadable last trade; never read as zero volume", () => {
  const t = S(AZ("06:40"));
  const ok = compactEngine18Record(rec(AZ("06:40")));
  assert.deepEqual(minuteGap(ok, t), { gap: false, gapReason: null });
  assert.deepEqual(minuteGap(null, t), { gap: true, gapReason: "RECORD_MISSING" });
  assert.equal(minuteGap(compactEngine18Record(rec(AZ("06:40"), { connected: false })), t).gapReason, "NOT_CONNECTED");
  assert.equal(minuteGap(compactEngine18Record(rec(AZ("06:40"), { lastTradeAgoS: 61 })), t).gapReason, "NO_TRADE_FOR_OVER_60S");
  assert.equal(minuteGap(compactEngine18Record(rec(AZ("06:40"), { lastTradeAgoS: 60 })), t).gap, false, "exactly 60 s is not a gap");
  const bad = compactEngine18Record({ ...rec(AZ("06:40")), health: { connected: true, lastTradeAt: "x" } });
  assert.equal(minuteGap(bad, t).gapReason, "LAST_TRADE_AT_UNKNOWN");
  // lastTradeAt as unix s, unix ms or ISO
  assert.equal(lastTradeSeconds(t - 5), t - 5);
  assert.equal(lastTradeSeconds((t - 5) * 1000), t - 5);
  assert.equal(lastTradeSeconds(new Date((t - 5) * 1000).toISOString()), t - 5);
  assert.equal(lastTradeSeconds(null), null);
  // proof minutes carry no volume field at all (a gap is a label, not zero)
  const p = engine18ProofFor({ barTime: new Date(AZ("06:35")).toISOString(), pokeBarTime: null, level: 7068 }, { available: true, records: [] }, "ESZ6");
  assert.ok(p.closeBackMinutes.every((m) => m.gap === true && !("volume" in m)));
});

// ---------- lines as levels ----------

test("lines as levels: never before firstSeenT; unknown firstSeenT not used; source engine18_line", () => {
  const firstSeen = S(AZ("06:20"));
  const read = readOf(case2Records({ firstSeenT: firstSeen }));
  const before = engine18LinesAt(read, AZ("06:15"), "ESZ6");
  assert.ok(!before.lines.some((l) => l.price === 7068), "06:15 bar: line not seen yet");
  assert.equal(before.skipped.notYetSeen, 1);
  const after = engine18LinesAt(read, AZ("06:25"), "ESZ6");
  assert.ok(after.lines.some((l) => l.price === 7068));
  const lv = levelsAt({ bars: case2Bars(), barTime: AZ("06:25"), engine18: read, contract: "ESZ6" }).find((l) => l.price === 7068);
  assert.deepEqual(lv.sources, ["engine18_line"]);
  assert.equal(lv.engine18Lines[0].state, "UNTESTED");
  assert.equal(lv.engine18Lines[0].firstSeenT, new Date(firstSeen * 1000).toISOString());
  const unknown = readOf([rec(AZ("06:20"), { lines: [line({ firstSeenT: null })] })]);
  const u = engine18LinesAt(unknown, AZ("06:25"), "ESZ6");
  assert.equal(u.lines.length, 0);
  assert.equal(u.skipped.unknownFirstSeen, 1);
  // a line first seen after the 06:30 poke bar opened is not a level for it -> no trap at 7,068
  const late = readOf(case2Records({ firstSeenT: S(AZ("06:31")) }));
  const { events } = run(case2Bars(), late);
  assert.equal(events.filter((e) => e.level === 7068 && e.type === "BUYERS_TRAPPED").length, 0);
});

test("lines as levels: a record older than 10 min before the bar is not used", () => {
  const read = readOf([rec(AZ("06:00"), { lines: [line()] })]);
  assert.equal(engine18LinesAt(read, AZ("06:05"), "ESZ6").lines.length, 1);
  const r = engine18LinesAt(read, AZ("06:15"), "ESZ6");
  assert.equal(r.lines.length, 0);
  assert.equal(r.reason, "ENGINE18_NO_RECORD_BEFORE_BAR");
});

test("contract refusal: ESH7 Engine 18 lines are never put on ESZ6 5m bars (skipped with a reason)", () => {
  const read = readOf(case2Records({ contract: "ESH7" }));
  const r = engine18LinesAt(read, AZ("06:25"), "ESZ6");
  assert.equal(r.lines.length, 0);
  assert.equal(r.reason, "ENGINE18_CONTRACT_DIFFERS_FROM_5M");
  assert.equal(r.recordContract, "ESH7");
  const { events, card } = run(case2Bars(), read);
  assert.equal(events.filter((e) => e.level === 7068).length, 0, "no trap at a refused line");
  assert.equal(card.sources.engine18.contractMatch, false);
  assert.equal(card.sources.engine18.linesReason, "ENGINE18_CONTRACT_DIFFERS_FROM_5M");
  // and the other way round (ESZ6 lines vs ESH7 bars)
  assert.equal(engine18LinesAt(readOf(case2Records()), AZ("06:25"), "ESH7").reason, "ENGINE18_CONTRACT_DIFFERS_FROM_5M");
});

test("line key = (contract, homeSide, price, firstSeenT): Engine 18 id renumbering does not change it", () => {
  const a = engine18LinesAt(readOf([rec(AZ("06:20"), { lines: [line({ id: "L1" })] })]), AZ("06:25"), "ESZ6").lines[0];
  const b = engine18LinesAt(readOf([rec(AZ("06:20"), { lines: [line({ id: "L99" })] })]), AZ("06:25"), "ESZ6").lines[0];
  assert.equal(a.lineKey, b.lineKey);
  assert.equal(a.lineKey, `ESZ6|SELL|7068.00|${S(AZ("05:00"))}`);
});

// ---------- reader: incremental, bounded, no lookahead ----------

function fakeFetch(all, calls = []) {
  return async (url) => {
    const u = new URL(url);
    const from = Number(u.searchParams.get("from")), to = Number(u.searchParams.get("to"));
    calls.push({ path: u.pathname, from, to });
    const records = all.filter((r) => r.t >= from && r.t <= to);
    return { ok: true, status: 200, json: async () => ({ schema: "engine18.levelRecord.v1", count: records.length, records, files: [], truncated: false }) };
  };
}

test("reader: first build reads at most the window; next build is incremental from last t + 1", async () => {
  const all = case2Records();
  const calls = [];
  const now1 = AZ("06:41") + 30 * 1000;
  const { read: r1, state } = await readEngine18LevelRecord({ now: now1, fetchImpl: fakeFetch(all, calls), baseUrl: "https://backend.test" });
  assert.equal(calls[0].path, "/api/v1/engine18/level-record");
  assert.equal(calls[0].from, S(now1) - RECORD_WINDOW_S);
  assert.equal(calls[0].to, S(now1));
  assert.equal(r1.fetch.dataCalls, 1);
  assert.equal(r1.records.at(-1).t, S(AZ("06:41")));
  assert.equal(state.schema, ENGINE29_V2_ENGINE18_STATE_SCHEMA);
  assert.ok(!("watched" in state.records[0]) && !("profile" in state.records[0]), "compact records only");
  const now2 = AZ("06:44") + 30 * 1000;
  const { read: r2 } = await readEngine18LevelRecord({ now: now2, priorState: state, fetchImpl: fakeFetch(all, calls), baseUrl: "https://backend.test" });
  assert.equal(calls[1].from, S(AZ("06:41")) + 1);
  assert.equal(r2.fetch.added, 3);
  assert.equal(new Set(r2.records.map((r) => r.t)).size, r2.records.length, "each minute once");
  // records older than the window are dropped
  const { read: r3 } = await readEngine18LevelRecord({ now: AZ("08:30"), priorState: state, fetchImpl: fakeFetch([], calls) });
  assert.ok(r3.records.every((r) => r.t >= S(AZ("08:30")) - RECORD_WINDOW_S));
});

test("reader: no lookahead — a record with recordedAt after now is never used, and is read again later", async () => {
  const all = case2Records();
  // now = 06:41:05: the 06:41 record is recorded at 06:41:12 (later than now)
  const now = AZ("06:41") + 5 * 1000;
  const { read, state } = await readEngine18LevelRecord({ now, fetchImpl: fakeFetch(all) });
  assert.equal(read.records.at(-1).t, S(AZ("06:40")));
  assert.ok(read.records.every((r) => r.recordedAt <= S(now)));
  assert.equal(read.fetch.heldForLater, 1);
  const { read: later } = await readEngine18LevelRecord({ now: AZ("06:41") + 20 * 1000, priorState: state, fetchImpl: fakeFetch(all) });
  assert.equal(later.records.at(-1).t, S(AZ("06:41")), "picked up once recorded");
  // stored records are re-checked against now too (replay)
  const { read: replay } = await readEngine18LevelRecord({ now: AZ("06:20"), priorState: state, fetchImpl: fakeFetch([]) });
  assert.ok(replay.records.every((r) => r.recordedAt <= S(AZ("06:20"))));
});

test("reader: a failed or slow fetch never throws; stored records are kept and the failure is labelled", async () => {
  const all = case2Records();
  const { state } = await readEngine18LevelRecord({ now: AZ("06:41") + 30 * 1000, fetchImpl: fakeFetch(all) });
  const boom = async () => { throw new Error("ECONNRESET"); };
  const { read } = await readEngine18LevelRecord({ now: AZ("06:44") + 30 * 1000, priorState: state, fetchImpl: boom });
  assert.equal(read.available, true, "stored records still usable");
  assert.equal(read.fetch.ok, false);
  assert.match(read.fetch.error, /ECONNRESET/);
  const { read: empty } = await readEngine18LevelRecord({ now: AZ("06:44"), fetchImpl: boom });
  assert.equal(empty.available, false);
  assert.equal(empty.reason, "ENGINE18_FETCH_FAILED");
  const http = await fetchEngine18LevelRecords({ from: 1, to: 2, fetchImpl: async () => ({ ok: false, status: 503 }) });
  assert.deepEqual([http.ok, http.error], [false, "HTTP 503"]);
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const slow = await fetchEngine18LevelRecords({ from: 1, to: 2, fetchImpl: hang, timeoutMs: 20 });
  assert.deepEqual([slow.ok, slow.error], [false, "ENGINE18_FETCH_TIMEOUT_20MS"]);
  // a failed read gives proof available:false with the reason, and the card still builds
  const card = resolveEngine29LevelsTraps({ bars5m: bars5m(case2Bars()), engine18: empty, now: AZ("06:46") });
  assert.equal(card.available, true);
  assert.equal(card.sources.engine18.available, false);
  assert.equal(card.sources.engine18.reason, "ENGINE18_FETCH_FAILED");
  for (const e of card.newEvents) assert.deepEqual([e.engine18Proof.available, e.engine18Proof.reason], [false, "ENGINE18_FETCH_FAILED"]);
});

test("lane state file: read, write, and a write error never fails the read", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e29e18-"));
  const file = path.join(dir, "state.json");
  const io = { readState: () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null), writeState: (s) => fs.writeFileSync(file, JSON.stringify(s)) };
  const all = case2Records();
  await loadEngine18ForEngine29({ now: AZ("06:41") + 30 * 1000, fetchImpl: fakeFetch(all), ...io });
  const calls = [];
  const r = await loadEngine18ForEngine29({ now: AZ("06:44") + 30 * 1000, fetchImpl: fakeFetch(all, calls), ...io });
  assert.equal(calls[0].from, S(AZ("06:41")) + 1, "second build continues from the state file");
  assert.equal(r.records.at(-1).t, S(AZ("06:44")));
  const w = await loadEngine18ForEngine29({ now: AZ("06:45") + 30 * 1000, fetchImpl: fakeFetch(all), readState: io.readState, writeState: () => { throw new Error("disk full"); } });
  assert.equal(w.available, true);
  assert.match(w.stateWriteError, /disk full/);
});

test("read-only: frozen Engine 18 records and read are never mutated", () => {
  const read = deepFreeze(readOf(case2Records()));
  assert.doesNotThrow(() => run(case2Bars(), read));
});

// ---------- lane isolation in the Engine 29 build ----------

const NOW = Date.parse("2026-12-11T13:41:30Z");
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
    loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESZ6", bars: case2Bars().map((b) => ({ ...b, time: b.time / 1000 })) }), readSnapshot: () => null }),
    readEngine18V2: async () => readOf(case2Records()),
    ...deps,
  },
});

test("lane isolation: a throwing Engine 18 lane never breaks the build or changes v1 output; the card says why", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs());
  const broken = await buildEngine29CrossMarketStress(buildArgs({ readEngine18V2: async () => { throw new Error("engine18 down"); } }));
  const card = broken.marketCharacter.vnext.cards.levelsTraps;
  assert.equal(card.schema, ENGINE29_V2_LEVELS_TRAPS_SCHEMA);
  assert.equal(card.available, true);
  assert.equal(card.sources.engine18.available, false);
  assert.equal(card.sources.engine18.reason, "LANE_BUILD_ERROR");
  assert.deepEqual(broken.laneErrors, [], "shadow error kept out of v1 laneErrors");
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  assert.ok(!JSON.stringify(buildEngine29DownstreamContext(healthy)).includes("engine18"));
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: { ...o.marketCharacter.vnext, cards: null } } }),
    (k, v) => (k === "generatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext.cards is identical");
  // healthy build: the Case #2 trap with proof reaches the shadow card
  const trap = healthy.marketCharacter.vnext.cards.levelsTraps.recentEvents.find((e) => e.level === 7068);
  assert.equal(trap.type, "BUYERS_TRAPPED");
  assert.equal(trap.engine18Proof.linesAtLevel[0].state, "SWEPT_AND_HELD");
});

test("lane wiring: the Engine 18 lane gets now; the card gets its read", async () => {
  let seenRead = null, seenCard = null;
  const read = readOf(case2Records());
  await buildEngine29CrossMarketStress(buildArgs({
    readEngine18V2: async (a) => { seenRead = a; return read; },
    buildLevelsTrapsV2: (a) => { seenCard = a; return { schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA }; },
  }));
  assert.deepEqual(seenRead, { now: NOW });
  assert.equal(seenCard.engine18, read);
});
