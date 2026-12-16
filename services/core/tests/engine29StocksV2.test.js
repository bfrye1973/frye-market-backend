// Engine 29 v2 — "are stocks joining?" from Engine 25's v2 index cards
// (issue #919, owner Dec 16 2026). SHADOW ONLY, evidence only.
// Synthetic fixtures only (real v2 file shape; made-up numbers).
import assert from "node:assert/strict";
import test from "node:test";

import {
  read10m, read1h, stocksJoinFor, stocksText, stocksTurning, stocksEvidence, attachStocksEvidence,
  loadStockParticipationV2, resetStockParticipationMemory, sectorTurnBetween, summarizeStocksSnapshot,
  STOCKS_SIDE_PCT, STOCKS_OTHER_SIDE_PCT, STOCKS_10M_MAX_AGE_MS, STOCKS_1H_MAX_AGE_MS, STOCKS_TURNING_CANDLES,
  LATEST_CACHE_MS, MAX_HISTORY_READS_PER_BUILD,
} from "../logic/engine29/v2/stockParticipation.js";
import { compactV2Reading } from "../logic/engine25/volumeTurn/readV2Inputs.js";
import { readV2RepoPath } from "../logic/engine25/cardsV2Switch.js";
import { buildEngine29ForEngine4Latest, zoneVisitEventsFromLogs } from "../logic/engine29/forEngine4/buildEngine29ForEngine4.js";
import { chartReaderFacts } from "../logic/engine29/chartReader/facts.js";
import { factLines } from "../logic/engine29/chartReader/prompt.js";
import { loadEngine29FoundationInputs } from "../logic/engine29/v2/buildFoundations.js";
import { buildEngine29CrossMarketStress } from "../logic/engine29/aggregate/buildCrossMarketStress.js";
import { buildEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA } from "../logic/engine29/v2/buildLiveTenMinuteCard.js";
import { ENGINE29_V2_ACTIVE_MOVE_SCHEMA } from "../logic/engine29/v2/buildEsActiveMove.js";
import { ENGINE29_V2_SQUEEZE_SCHEMA } from "../logic/engine29/v2/buildSqueeze.js";
import { ENGINE29_V2_LEVELS_TRAPS_SCHEMA } from "../logic/engine29/v2/buildLevelsTraps.js";
import { v2File, fakeRepo, historyPath, TEN } from "./fixtures/engine29StocksV2Fixture.js";

const MIN = 60 * 1000;
const AZ = (day, hm) => Date.parse(`2026-12-${day}T${hm}:00-07:00`);
const isoS = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
const R = (opts) => compactV2Reading(v2File(opts));

// ---------- read10m ----------

test("read10m: 60 / 40 on % of stocks up and % up-volume of the `all` view; split = MIXED; sector states and counts", () => {
  assert.deepEqual([STOCKS_SIDE_PCT, STOCKS_OTHER_SIDE_PCT], [60, 40]);
  const start = AZ("16", "08:00");
  const now = start + TEN + 2 * MIN;
  const at = (up, vol, pattern) => read10m({ readings: [R({ startMs: start, up, vol, pattern })], now });
  const r = at(30, 35, "WWWWWWWSSMX");
  assert.equal(r.status, "AVAILABLE");
  assert.equal(r.side, "SELLERS");
  assert.deepEqual([r.breadthPct, r.upVolumePct], [30, 35]);
  assert.deepEqual([r.weakSectors, r.strongSectors, r.mixedSectors, r.knownSectors, r.totalSectors], [7, 2, 1, 10, 11]);
  assert.equal(r.candleStartUtc, isoS(start));
  assert.equal(r.candleEndUtc, isoS(start + TEN));
  assert.equal(r.ageMinutes, 2);
  assert.equal(at(65, 61).side, "BUYERS");
  assert.equal(at(65, 55).side, "MIXED");
  assert.equal(at(70, 30).side, "MIXED");
  assert.equal(at(40, 40).side, "SELLERS");
});

test("read10m: finished and published candles only (no lookahead); stale after 25 min; stock hours only; view not OK = UNAVAILABLE", () => {
  const start = AZ("16", "08:00");
  const readings = [R({ startMs: start - TEN, up: 30, vol: 30 }), R({ startMs: start, up: 70, vol: 70 })];
  // the 08:00 candle ends 08:10: at 08:09 the 07:50 candle is the read
  assert.equal(read10m({ readings, now: start + TEN - MIN }).candleStartUtc, isoS(start - TEN));
  // published 90 s after its end; at end + 30 s it is not known yet
  assert.equal(read10m({ readings, now: start + TEN + 0 }).candleStartUtc, isoS(start - TEN), "published after now + 60 s");
  assert.equal(read10m({ readings, now: start + TEN + 31 * 1000 }).candleStartUtc, isoS(start), "published within the 60 s skew");
  // stale
  const old = read10m({ readings, now: start + TEN + STOCKS_10M_MAX_AGE_MS + MIN });
  assert.deepEqual([old.status, old.reason, old.side], ["UNAVAILABLE", "V2_10M_STALE", null]);
  assert.equal(read10m({ readings, now: start + TEN + STOCKS_10M_MAX_AGE_MS }).status, "AVAILABLE");
  // stock hours only
  assert.equal(read10m({ readings, now: AZ("16", "14:01") }).reason, "EQUITY_SESSION_CLOSED");
  assert.equal(read10m({ readings, now: AZ("13", "09:00") }).reason, "EQUITY_SESSION_CLOSED", "Sunday");
  // THIN view
  const thin = read10m({ readings: [R({ startMs: start, up: 30, vol: 30, status: "THIN" })], now: start + TEN + 2 * MIN });
  assert.deepEqual([thin.status, thin.reason], ["UNAVAILABLE", "V2_10M_STATUS_THIN"]);
  assert.equal(read10m({ readings: [], now: start + TEN }).reason, "V2_10M_NO_READING");
});

test("read10m: sectorTurn = sectors that changed state vs the immediately preceding candle (contiguous only)", () => {
  const s = AZ("16", "09:00");
  const readings = [
    R({ startMs: s - 2 * TEN, pattern: "WWWWWWWWWWW" }),
    R({ startMs: s - TEN, pattern: "MMWWWWWWWWW" }),
    R({ startMs: s, pattern: "SMMWWWWWWWS" }),
  ];
  const r = read10m({ readings, now: s + TEN + 2 * MIN });
  assert.deepEqual(r.sectorTurn && [r.sectorTurn.improved, r.sectorTurn.worsened, r.sectorTurn.net, r.sectorTurn.compared], [3, 0, 3, 11]);
  assert.equal(r.sectorTurnHistory.length, STOCKS_TURNING_CANDLES);
  assert.deepEqual([r.sectorTurnHistory[1].improved, r.sectorTurnHistory[1].worsened], [2, 0]);
  // a gap: no preceding candle -> null, never an older one
  const gap = read10m({ readings: [readings[0], readings[2]], now: s + TEN + 2 * MIN });
  assert.equal(gap.sectorTurn, null);
  // unknown sectors are not compared
  assert.deepEqual(sectorTurnBetween(R({ startMs: s, pattern: "XWWWWWWWWWW" }).tenMinute.sectors, R({ startMs: s, pattern: "SSWWWWWWWWW" }).tenMinute.sectors),
    { improved: 1, worsened: 0, net: 1, compared: 10 });
});

test("read1h: newest finished hour; 90 min stale; partial hour labelled", () => {
  const end = AZ("16", "09:30");
  const readings = [R({ startMs: end - TEN, hour: { startMs: end - 60 * MIN, endMs: end, up: 65, vol: 62, pattern: "SSSSSSMMMWW" } })];
  const r = read1h({ readings, now: end + 3 * MIN });
  assert.deepEqual([r.status, r.side, r.timeframe, r.strongSectors, r.weakSectors], ["AVAILABLE", "BUYERS", "1h", 6, 2]);
  assert.equal(r.candleStartUtc, isoS(end - 60 * MIN));
  assert.equal(r.partialHour, false);
  assert.equal(read1h({ readings, now: end + STOCKS_1H_MAX_AGE_MS + MIN }).reason, "V2_1H_STALE");
  assert.equal(read1h({ readings, now: end - MIN }).reason, "V2_1H_NO_READING", "hour not finished");
});

// ---------- joining ----------

test("stocksJoin: JOINING = same side as the direction; NOT_JOINING = other side or split; UNAVAILABLE otherwise; card text", () => {
  const s = AZ("16", "08:00");
  const now = s + TEN + 2 * MIN;
  const sellers = read10m({ readings: [R({ startMs: s, up: 30, vol: 30, pattern: "WWWWWWWSSMM" })], now });
  const split = read10m({ readings: [R({ startMs: s, up: 45, vol: 70, pattern: "WWWMMMMMSSS" })], now });
  assert.equal(stocksJoinFor(sellers, "DOWN").value, "JOINING");
  assert.deepEqual(stocksJoinFor(sellers, "UP"), { value: "NOT_JOINING", reason: "STOCKS_OTHER_SIDE" });
  assert.deepEqual(stocksJoinFor(split, "UP"), { value: "NOT_JOINING", reason: "STOCKS_SPLIT" });
  assert.deepEqual(stocksJoinFor(sellers, null), { value: "UNAVAILABLE", reason: "NO_DIRECTION" });
  assert.equal(stocksJoinFor(read10m({ readings: [], now }), "UP").value, "UNAVAILABLE");
  assert.equal(stocksText(sellers, "UP", stocksJoinFor(sellers, "UP")), "stocks not joining (7 of 11 sectors weak)");
  assert.equal(stocksText(sellers, "DOWN", stocksJoinFor(sellers, "DOWN")), "stocks joining (7 of 11 sectors weak)");
  assert.equal(stocksText(split, "UP", stocksJoinFor(split, "UP")), "stocks not joining (split; 3 of 11 sectors strong)");
  const closed = read10m({ readings: [], now: AZ("16", "15:00") });
  assert.equal(stocksText(closed, "UP", stocksJoinFor(closed, "UP")), "stocks n/a (stock market closed)");
});

test("STOCKS_TURNING: during a DOWN move sectors improve on each of the last 3 finished 10m candles (mirror UP); flag only", () => {
  const s = AZ("16", "10:00");
  const now = s + TEN + 2 * MIN;
  const improving = [R({ startMs: s - 3 * TEN, pattern: "WWWWWWWWWWW" }), R({ startMs: s - 2 * TEN, pattern: "MWWWWWWWWWW" }), R({ startMs: s - TEN, pattern: "MMWWWWWWWWW" }), R({ startMs: s, pattern: "MMMMWWWWWWW" })];
  const r = read10m({ readings: improving, now });
  assert.equal(stocksTurning(r, "DOWN"), true);
  assert.equal(stocksTurning(r, "UP"), false);
  // only one improving step -> no flag
  const once = [R({ startMs: s - 3 * TEN, pattern: "WWWWWWWWWWW" }), R({ startMs: s - 2 * TEN, pattern: "MWWWWWWWWWW" }), R({ startMs: s - TEN, pattern: "MWWWWWWWWWW" }), R({ startMs: s, pattern: "MMMWWWWWWWW" })];
  assert.equal(stocksTurning(read10m({ readings: once, now }), "DOWN"), false);
  // missing middle candle -> no flag
  assert.equal(stocksTurning(read10m({ readings: [improving[0], improving[1], improving[3]], now }), "DOWN"), false);
  // mirror: UP move, sectors worsening twice
  const worsening = [R({ startMs: s - 3 * TEN, pattern: "SSSSSSSSSSS" }), R({ startMs: s - 2 * TEN, pattern: "MSSSSSSSSSS" }), R({ startMs: s - TEN, pattern: "WSSSSSSSSSS" }), R({ startMs: s, pattern: "WMSSSSSSSSS" })];
  assert.equal(stocksTurning(read10m({ readings: worsening, now }), "UP"), true);
});

// ---------- attach to cards ----------

function cardsAt(now) {
  const bar = now - 6 * MIN - 5 * MIN; // a 5m bar finished 6 min ago
  return {
    liveTenMinute: { schema: ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA, state: "IMPULSE", direction: "UP", relationToActiveMove: "AGAINST_ACTIVE_MOVE", lastFinished10mBarTime: isoS(now - 12 * MIN) },
    activeMove: { schema: ENGINE29_V2_ACTIVE_MOVE_SCHEMA, state: "DOWN", phase: "RUNNING", phaseFlags: ["RUNNING"] },
    squeeze: {
      schema: ENGINE29_V2_SQUEEZE_SCHEMA, available: true, state: "ACTIVE", direction: "UP",
      newEvents: [{ id: "sq1:ACTIVE", to: "ACTIVE", from: "WATCH", direction: "UP", barTime: isoS(bar), barCloseTime: isoS(bar + 5 * MIN) }],
    },
    levelsTraps: {
      schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA, available: true,
      newEvents: [
        { id: "t1:POSSIBLE", type: "BUYERS_TRAPPED", state: "POSSIBLE", barTime: isoS(bar), barCloseTime: isoS(bar + 5 * MIN) },
        { id: "r1", type: "REJECTED", barTime: isoS(bar), barCloseTime: isoS(bar + 5 * MIN) },
      ],
    },
  };
}

test("attach: adds stocks / stocksJoin / text; never changes a card state, phase, direction or event type", () => {
  const s = AZ("16", "09:00");
  const now = s + TEN + 2 * MIN; // 09:12
  const readings = [R({ startMs: s - 3 * TEN, pattern: "WWWWWWWWWWW" }), R({ startMs: s - 2 * TEN, pattern: "WWWWWWWWWWS" }), R({ startMs: s - TEN, up: 30, vol: 30, pattern: "MWWWWWWWWWS" }), R({ startMs: s, up: 30, vol: 30, pattern: "MMMWWWWWWWS" })];
  const cards = cardsAt(now);
  const before = JSON.parse(JSON.stringify(cards));
  attachStocksEvidence({ cards, snapshot: { loaded: true, readings }, now });
  const L = cards.liveTenMinute, A = cards.activeMove, Q = cards.squeeze, T = cards.levelsTraps;
  // unchanged states
  assert.deepEqual([L.state, L.direction, L.relationToActiveMove], [before.liveTenMinute.state, "UP", "AGAINST_ACTIVE_MOVE"]);
  assert.deepEqual([A.state, A.phase, A.phaseFlags], ["DOWN", "RUNNING", ["RUNNING"]]);
  assert.deepEqual([Q.state, Q.direction], ["ACTIVE", "UP"]);
  assert.deepEqual(T.newEvents.map((e) => [e.type, e.state ?? null]), [["BUYERS_TRAPPED", "POSSIBLE"], ["REJECTED", null]]);
  // evidence
  assert.deepEqual([L.stocksJoin, L.stocksJoinReason], ["NOT_JOINING", "STOCKS_OTHER_SIDE"]);
  assert.equal(L.stocksText, "stocks not joining (7 of 11 sectors weak)");
  assert.equal(L.stocks.candleStartUtc, isoS(s));
  assert.equal(A.stocksJoin, "JOINING");
  assert.deepEqual(A.stocksFlags, ["STOCKS_TURNING"], "sectors improved 3 times in a row during a DOWN move");
  assert.equal(Q.stocksJoin, "NOT_JOINING");
  // a squeeze that is not ACTIVE / AT_RISK carries no stocks read
  const idle = cardsAt(now);
  idle.squeeze.state = "WATCH";
  attachStocksEvidence({ cards: idle, snapshot: { loaded: true, readings }, now });
  assert.deepEqual([idle.squeeze.stocksJoin, idle.squeeze.stocksJoinReason], [null, "SQUEEZE_NOT_ACTIVE_OR_AT_RISK"]);
});

test("attach: a new trap gets the v2 10m candle finished by the trap candle's close, once (never recomputed); rejections none", () => {
  const s = AZ("16", "09:00");
  const now = s + TEN + 2 * MIN; // 09:12; trap 5m bar 09:01-09:06
  // 08:50 candle: sellers; 09:00 candle (ends 09:10, after the trap candle): buyers
  const readings = [R({ startMs: s - TEN, up: 30, vol: 30, pattern: "WWWWWWWWMMM" }), R({ startMs: s, up: 70, vol: 70, pattern: "SSSSSSSSMMM" })];
  const cards = cardsAt(now);
  attachStocksEvidence({ cards, snapshot: { loaded: true, readings }, now });
  const [trap, rej] = cards.levelsTraps.newEvents;
  assert.equal(trap.stocks.candleStartUtc, isoS(s - TEN), "the candle finished by the trap close, not the later one");
  assert.deepEqual([trap.stocksJoin, trap.stocksJoinReason, trap.stocksVs], ["NOT_JOINING", "STOCKS_OTHER_SIDE", "BREAK_DIRECTION"]);
  assert.equal(rej.stocksJoin, undefined);
  assert.equal(cards.squeeze.newEvents[0].stocksJoin, "NOT_JOINING");
  // a later build never restamps
  attachStocksEvidence({ cards, snapshot: { loaded: true, readings: [] }, now: now + 10 * MIN });
  assert.equal(trap.stocksJoin, "NOT_JOINING");
});

test("attach: v2 not loaded = UNAVAILABLE with the reason; never v1 numbers; never throws on junk", () => {
  const now = AZ("16", "09:12");
  const cards = cardsAt(now);
  attachStocksEvidence({ cards, snapshot: { loaded: false, reason: "V2_TOKEN_MISSING", readings: [] }, now });
  assert.deepEqual([cards.liveTenMinute.stocksJoin, cards.liveTenMinute.stocks.reason], ["UNAVAILABLE", "V2_TOKEN_MISSING"]);
  assert.equal(cards.liveTenMinute.stocksText, "stocks n/a (V2_TOKEN_MISSING)");
  assert.equal(cards.levelsTraps.newEvents[0].stocksJoin, "UNAVAILABLE");
  assert.deepEqual(cards.activeMove.stocksFlags, []);
  assert.doesNotThrow(() => attachStocksEvidence({ cards: { liveTenMinute: 5, activeMove: null, squeeze: { schema: "x", newEvents: "no" } }, snapshot: null, now }));
  assert.equal(stocksEvidence({ snapshot: null, direction: "UP", now }).stocksJoin, "UNAVAILABLE");
});

// ---------- loader ----------

test("loader: latest at most once per 60 s; the 3 earlier candles and the last hour's candle from history, bounded; misses remembered", async () => {
  resetStockParticipationMemory();
  const s = AZ("16", "09:40"); // latest candle 09:40-09:50 AZ
  const files = {
    "data/engine25_cards_v2.json": v2File({ startMs: s }),
    [historyPath(s - TEN)]: v2File({ startMs: s - TEN }),
    [historyPath(s - 2 * TEN)]: v2File({ startMs: s - 2 * TEN }),
    [historyPath(s - 3 * TEN)]: v2File({ startMs: s - 3 * TEN }),
    // the hour 08:30-09:30 AZ is carried by the 09:20 candle
    [historyPath(AZ("16", "09:20"))]: v2File({ startMs: AZ("16", "09:20"), hour: { startMs: AZ("16", "08:30"), endMs: AZ("16", "09:30"), up: 30, vol: 30 } }),
  };
  const { readFn, calls } = fakeRepo(files);
  let wall = 1_000_000;
  const clock = () => wall;
  const now = s + TEN + 2 * MIN;
  const a = await loadStockParticipationV2({ now, readFn, clock });
  assert.equal(a.loaded, true);
  assert.equal(a.calls.latest, 1);
  assert.ok(a.calls.history <= MAX_HISTORY_READS_PER_BUILD);
  // 09:20 is both the candle 2 back and the hour's candle: read once
  assert.equal(historyPath(s - 2 * TEN), historyPath(AZ("16", "09:20")));
  assert.deepEqual(calls.sort(), ["data/engine25_cards_v2.json", historyPath(s - 3 * TEN), historyPath(s - 2 * TEN), historyPath(s - TEN)].sort());
  const sum = summarizeStocksSnapshot(a, now);
  assert.equal(sum.tenMinute.status, "AVAILABLE");
  assert.equal(sum.tenMinute.sectorTurn.compared, 11);
  assert.deepEqual([sum.oneHour.status, sum.oneHour.side], ["AVAILABLE", "SELLERS"]);
  // same minute: no new read at all
  calls.length = 0;
  wall += LATEST_CACHE_MS - 1;
  const b = await loadStockParticipationV2({ now: now + 30 * 1000, readFn, clock });
  assert.deepEqual([b.calls.latest, b.calls.history, calls.length], [0, 0, 0]);
  // after 60 s: the latest file only
  wall += 2;
  await loadStockParticipationV2({ now: now + 61 * 1000, readFn, clock });
  assert.deepEqual(calls, ["data/engine25_cards_v2.json"]);
  resetStockParticipationMemory();
});

test("loader: a missing history file is read once (miss remembered); outside stock hours no read at all", async () => {
  resetStockParticipationMemory();
  const s = AZ("16", "09:40");
  const { readFn, calls } = fakeRepo({ "data/engine25_cards_v2.json": v2File({ startMs: s }) });
  let wall = 0;
  const clock = () => wall;
  // a few builds: every missing file is tried at most once, at most MAX_HISTORY_READS_PER_BUILD per build
  for (let k = 0; k < 4; k += 1) {
    const before = calls.length;
    const r = await loadStockParticipationV2({ now: s + TEN + MIN + k * 1000, readFn, clock });
    assert.ok(r.calls.history <= MAX_HISTORY_READS_PER_BUILD);
    assert.ok(calls.length - before <= 1 + MAX_HISTORY_READS_PER_BUILD);
    wall += LATEST_CACHE_MS;
  }
  const history = calls.filter((p) => p.startsWith("data/history/"));
  assert.equal(new Set(history).size, history.length, "missing files are not read again");
  calls.length = 0;
  await loadStockParticipationV2({ now: s + TEN + 5 * MIN, readFn, clock });
  assert.deepEqual(calls, ["data/engine25_cards_v2.json"]);
  calls.length = 0;
  const off = await loadStockParticipationV2({ now: AZ("16", "15:00"), readFn, clock });
  assert.deepEqual([off.loaded, off.reason, calls.length], [false, "EQUITY_SESSION_CLOSED", 0]);
  resetStockParticipationMemory();
});

test("loader: through the real readV2RepoPath with no token = V2_TOKEN_MISSING, no network, no v1 fallback", async () => {
  resetStockParticipationMemory();
  let fetched = 0;
  const readFn = (p, o) => readV2RepoPath(p, { ...o, env: {}, fetchImpl: async () => { fetched += 1; return { ok: false }; } });
  const snap = await loadStockParticipationV2({ now: AZ("16", "09:12"), readFn });
  assert.deepEqual([snap.loaded, snap.reason, fetched], [false, "V2_TOKEN_MISSING", 0]);
  const sum = summarizeStocksSnapshot(snap, AZ("16", "09:12"));
  assert.deepEqual([sum.tenMinute.status, sum.tenMinute.reason, sum.oneHour.reason], ["UNAVAILABLE", "V2_TOKEN_MISSING", "V2_TOKEN_MISSING"]);
  resetStockParticipationMemory();
});

// ---------- Engine 4 feed (additive only) ----------

test("Engine 4 feed: stocksJoin added per block and on trap events; value sets unchanged; a v2 candle after now = UNAVAILABLE", () => {
  const now = AZ("16", "09:12");
  const stocks = { status: "AVAILABLE", candleEndUtc: isoS(AZ("16", "09:10")) };
  const output = {
    version: "synthetic", timestamp: new Date(now).toISOString(),
    marketCharacter: { vnext: { cards: {
      activeMove: { schema: ENGINE29_V2_ACTIVE_MOVE_SCHEMA, state: "DOWN", phase: "RUNNING", contract: "ESH7", freshness: { lastFinished30mBarTime: isoS(AZ("16", "08:30")) }, move: {}, stocks, stocksJoin: "JOINING", stocksFlags: ["STOCKS_TURNING"] },
      liveTenMinute: { schema: ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA, state: "IMPULSE", direction: "UP", relationToActiveMove: "AGAINST_ACTIVE_MOVE", lastFinished10mBarTime: isoS(AZ("16", "09:00")), activeMove: {}, stocks: { ...stocks, candleEndUtc: isoS(now + MIN) }, stocksJoin: "NOT_JOINING" },
    } } },
  };
  const L = buildEngine29ForEngine4Latest({ output, nowMs: now, sessionOpen: () => true });
  assert.deepEqual([L.activeMove.value, L.activeMove.stocksJoin, L.activeMove.stocksFlags], ["DOWN", "JOINING", ["STOCKS_TURNING"]]);
  assert.deepEqual([L.live10m.value, L.live10m.stocksJoin], ["IMPULSE", "UNAVAILABLE"], "v2 candle after now");
  // older cards without stocks: null, block value unchanged
  delete output.marketCharacter.vnext.cards.activeMove.stocksJoin;
  assert.equal(buildEngine29ForEngine4Latest({ output, nowMs: now, sessionOpen: () => true }).activeMove.stocksJoin, null);
  const ev = zoneVisitEventsFromLogs({
    levelsTrapsEvents: [{ id: "t:CONFIRMED", type: "SELLERS_TRAPPED", state: "CONFIRMED", side: "SUPPORT", barTime: isoS(AZ("16", "09:00")), barCloseTime: isoS(AZ("16", "09:05")), detectedAt: isoS(AZ("16", "09:06")), contract: "ESH7", stocksJoin: "NOT_JOINING" }],
    nowMs: now, visitId: "E26V-1", zone: { zoneId: "z", visitStartedAt: isoS(AZ("16", "08:00")), midline: null }, contract: "ESH7",
  });
  assert.deepEqual([ev.events[0].type, ev.events[0].trapped, ev.events[0].stocksJoin], ["TRAP", "SELLERS", "NOT_JOINING"]);
});

// ---------- Chart Reader facts ----------

test("Chart Reader facts: the v2 10m summary, only when its candle finished by the picture's close", () => {
  const asOf = AZ("16", "09:10");
  const live = { schema: ENGINE29_V2_LIVE_TEN_MINUTE_CARD_SCHEMA, state: "IMPULSE", direction: "UP", stocksJoin: "NOT_JOINING", stocksText: "stocks not joining (7 of 11 sectors weak)",
    stocks: { status: "AVAILABLE", side: "SELLERS", breadthPct: 31, upVolumePct: 33, strongSectors: 1, weakSectors: 7, knownSectors: 11, sectorTurn: { improved: 0, worsened: 2 }, candleStartUtc: isoS(asOf - TEN), candleEndUtc: isoS(asOf) } };
  const output = { version: "x", timestamp: new Date(asOf).toISOString(), marketCharacter: { vnext: { cards: { liveTenMinute: live } } } };
  const f = chartReaderFacts({ output, asOfMs: asOf, nowMs: asOf + MIN });
  assert.deepEqual([f.stocks.status, f.stocks.side, f.stocks.weakSectors, f.stocks.joinLive10m], ["AVAILABLE", "SELLERS", 7, "NOT_JOINING"]);
  assert.ok(factLines(f).some((l) => /^Stocks \(Engine 25 v2, 10m candle 09:00 AZ\): SELLERS — 31% of stocks up, 33% up-volume, 1 of 11 sectors strong, 7 weak; vs the prior 10m: 0 sectors better, 2 worse/.test(l)));
  const early = chartReaderFacts({ output, asOfMs: asOf - MIN, nowMs: asOf + MIN });
  assert.deepEqual([early.stocks.status, early.stocks.reason], ["UNAVAILABLE", "CANDLE_AFTER_PICTURE"]);
});

// ---------- build wiring + isolation ----------

const NOW = AZ("10", "08:03");
function buildArgs(deps = {}) {
  return {
    now: NOW,
    marketDataBundle: { symbols: {}, summary: {} },
    structureBundle: { symbols: {} },
    groupBundle: { groups: {}, summary: {} },
    moveCharacter: { moveCharacter: "NO_ACTIVE_MOVE", direction: "FLAT", parent: { active: false, direction: "FLAT", stale: false, reason: "NO_ACTIVE_PARENT_AND_NO_QUALIFIED_30M_CANDIDATE" } },
    engine25Participation: { contractValid: false },
    deps: {
      buildTrapDetection: async () => ({ state: "NO_ACTIVE_TRAP", dataQuality: { tenMinuteAvailable: true } }),
      buildSqueezeV2Observation: async () => ({ available: false }),
      readEngine18V2: async () => ({ available: false, reason: "TEST_NO_ENGINE18", records: [] }),
      loadFoundationInputsV2: (a) => loadEngine29FoundationInputs({ ...a, fetchBars: async () => ({ resolvedSymbol: "ESH7", bars: [] }), readSnapshot: () => null }),
      ...deps,
    },
  };
}
const stubSnapshot = () => ({ loaded: true, reason: null, readings: [R({ startMs: AZ("10", "07:50"), up: 30, vol: 30, pattern: "WWWWWWWMMMM" })], calls: { latest: 1, history: 0 }, errors: [] });

test("build: one v2 load per build; vnext.stocks published; cards get stocks fields", async () => {
  let loads = 0;
  const out = await buildEngine29CrossMarketStress(buildArgs({ loadStocksV2: async () => { loads += 1; return stubSnapshot(); } }));
  assert.equal(loads, 1);
  const vn = out.marketCharacter.vnext;
  assert.deepEqual([vn.stocks.loaded, vn.stocks.tenMinute.side, vn.stocks.tenMinute.weakSectors], [true, "SELLERS", 7]);
  assert.equal(vn.cards.activeMove.stocksJoin, "UNAVAILABLE", "no active move -> no direction");
  assert.equal(vn.cards.activeMove.stocksJoinReason, "NO_DIRECTION");
  assert.ok(typeof vn.cards.liveTenMinute.stocksText === "string");
});

test("lane isolation: a throwing v2 stocks load never breaks the build or changes anything outside vnext", async () => {
  const healthy = await buildEngine29CrossMarketStress(buildArgs({ loadStocksV2: async () => stubSnapshot() }));
  const broken = await buildEngine29CrossMarketStress(buildArgs({ loadStocksV2: async () => { throw new Error("boom"); } }));
  assert.deepEqual(broken.laneErrors, []);
  assert.equal(broken.dataDegraded, healthy.dataDegraded);
  assert.deepEqual(buildEngine29DownstreamContext(broken), buildEngine29DownstreamContext(healthy));
  const vn = broken.marketCharacter.vnext;
  assert.equal(vn.cards.activeMove.state, healthy.marketCharacter.vnext.cards.activeMove.state);
  assert.equal(vn.cards.liveTenMinute.state, healthy.marketCharacter.vnext.cards.liveTenMinute.state);
  assert.deepEqual([vn.stocks.loaded, vn.stocks.reason], [false, "V2_LANE_ERROR"]);
  assert.equal(vn.cards.liveTenMinute.stocksJoin, "UNAVAILABLE");
  const strip = (o) => JSON.parse(JSON.stringify({ ...o, marketCharacter: { ...o.marketCharacter, vnext: null } }), (k, v) => (k === "generatedAt" ? null : v));
  assert.deepEqual(strip(broken), strip(healthy), "everything outside vnext is identical");
  // a throwing attach also leaves the cards' states alone
  const noAttach = await buildEngine29CrossMarketStress(buildArgs({ loadStocksV2: async () => ({ loaded: true, readings: { not: "an array" } }) }));
  assert.equal(noAttach.marketCharacter.vnext.cards.activeMove.state, healthy.marketCharacter.vnext.cards.activeMove.state);
});

// ---------- Dec 10 2026 case (synthetic copy of its shape) ----------
// 7:30-7:40 AZ squeeze UP +94 while few stocks joined (old system ~34%
// advancing); 7:45 buyers trapped at the 1H high. Synthetic numbers only.
test("Dec 10 case shape: squeeze UP and the 1H-high buyers trap read 'stocks not joining'; states unchanged", () => {
  const s = AZ("10", "07:30");
  const readings = [
    R({ startMs: s, up: 34, vol: 45, pattern: "WWWWWMMMMSS" }),
    R({ startMs: s + TEN, up: 36, vol: 48, pattern: "WWWWWMMMMMS" }),
  ];
  const now = AZ("10", "07:52");
  const cards = {
    squeeze: { schema: ENGINE29_V2_SQUEEZE_SCHEMA, available: true, state: "AT_RISK", direction: "UP",
      newEvents: [{ id: "sq:AT_RISK", to: "AT_RISK", from: "ACTIVE", direction: "UP", barTime: isoS(AZ("10", "07:40")), barCloseTime: isoS(AZ("10", "07:45")) }] },
    levelsTraps: { schema: ENGINE29_V2_LEVELS_TRAPS_SCHEMA, available: true,
      newEvents: [{ id: "bt:CONFIRMED", type: "BUYERS_TRAPPED", state: "CONFIRMED", barTime: isoS(AZ("10", "07:45")), barCloseTime: isoS(AZ("10", "07:50")) }] },
  };
  attachStocksEvidence({ cards, snapshot: { loaded: true, readings }, now });
  assert.deepEqual([cards.squeeze.state, cards.squeeze.stocksJoin, cards.squeeze.stocksJoinReason], ["AT_RISK", "NOT_JOINING", "STOCKS_SPLIT"]);
  assert.equal(cards.squeeze.stocksText, "stocks not joining (split; 1 of 11 sectors strong)");
  assert.equal(cards.squeeze.newEvents[0].stocks.candleStartUtc, isoS(s), "07:40 candle ends 07:50, after the 07:45 close -> the 07:30 candle");
  const trap = cards.levelsTraps.newEvents[0];
  assert.deepEqual([trap.type, trap.stocksJoin, trap.stocks.candleStartUtc], ["BUYERS_TRAPPED", "NOT_JOINING", isoS(s + TEN)]);
});

test("evidence only: no action words in the stocks read or its text", () => {
  const s = AZ("16", "08:00");
  const ev = stocksEvidence({ snapshot: { loaded: true, readings: [R({ startMs: s, up: 30, vol: 30 })] }, direction: "UP", now: s + TEN + MIN + 31 * 1000 });
  const text = JSON.stringify(ev).replace(/BUYERS|SELLERS/g, "");
  for (const w of [/\bbuy\b/i, /\bsell\b/i, /\blong\b/i, /\bshort\b/i, /\bGO\b/, /\bvote\b/i]) assert.ok(!w.test(text), String(w));
});
