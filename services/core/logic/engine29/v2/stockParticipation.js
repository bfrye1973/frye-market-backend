// Engine 29 v2 — "are stocks joining?" from Engine 25's v2 index cards
// (issue #919, owner Dec 16 2026 08:51 AZ: "the v2 10m / 1h index cards are
// fixed, rely on them now"). SHADOW ONLY, EVIDENCE ONLY: the cards are proof,
// never a trigger. Card states never change from this read, except the 1H
// participation check (which reads `read1h`).
//
// Source (read-only, reused, no Engine 25 edit):
//   - Engine 25's v2 reader `cardsV2Switch.readV2RepoPath` (same token, repo,
//     branch as the live v2 switch and the Volume Turn add-on);
//   - Engine 25's own reduction `volumeTurn/readV2Inputs.compactV2Reading`
//     (FIRST published revision of each candle, never backdated).
//   Files: data/engine25_cards_v2.json (latest) and
//          data/history/YYYY-MM-DD/HHMM.json (AZ date/time of the candle start).
//   If v2 cannot be read or is stale the read is UNAVAILABLE with a reason.
//   Never v1 numbers.
//
// Numbers used (the `all` view, about 5,470 stocks):
//   breadthPct  = v2 `stocksUpPct`  (% of stocks up on the candle; the same
//                 "% advancing" the 1H check read before, #887)
//   upVolumePct = v2 `volumeBuyPct` (up-volume / (up + down volume))
//   Side: both >= STOCKS_SIDE_PCT = BUYERS, both <= STOCKS_OTHER_SIDE_PCT =
//   SELLERS, anything else (split) = MIXED. Per sector the same rule gives
//   STRONG / WEAK / MIXED (UNKNOWN when the sector is not OK).
//
// Finished candles only, no lookahead: a v2 candle is used only once its end
// time is at or before the build time and it was published by then (+ the
// 60 s clock-skew tolerance, #848). Stock hours only (07:30-14:00 AZ
// weekdays); outside them EQUITY_SESSION_CLOSED.
//
// Data calls (GitHub contents API through readV2RepoPath; no market data
// call): the latest file at most once per LATEST_CACHE_MS (60 s) per process;
// a history file only for a candle not already in memory (the candle that
// carries the last finished hour first, then the 3 candles before the latest),
// each at most once (misses remembered MISS_CACHE_MS).
//
// #931: every Engine 29 build runs in a NEW child process, so in-process
// memory alone was empty at every build: each build re-read the same history
// files, and when the latest candle was the :00 or :10 candle the 3-read cap
// was used up by the turn candles before the hour candle (:20, ends :30 AZ)
// was reached -> V2_1H_NO_READING for about 20 minutes of every hour. The
// readings and misses are now also kept in a small state file between builds
// (`stateFile`, on the Render disk; never on GitHub), and the hour candle is
// read before the turn candles.

import { readV2RepoPath } from "../../engine25/cardsV2Switch.js";
import { compactV2Reading, azDateHhmm, V2_LATEST_PATH, V2_HISTORY_DIR } from "../../engine25/volumeTurn/readV2Inputs.js";
import { isEquitySessionOpenAz } from "./equitySession.js";
import { checkSourceClock } from "./clockSkew.js";
import { isLaneBuildError } from "../laneIsolation.js";
import { resolveV2StateFile, readV2StateFile, writeV2StateFile } from "./v2StateFile.js";

export const ENGINE29_V2_STOCKS_SCHEMA = "engine29.vnext.stocks.v1";

// Thresholds (issue #919: start with 60 / 40 to match the 1H check).
export const STOCKS_SIDE_PCT = 60;
export const STOCKS_OTHER_SIDE_PCT = 40;
// Freshness (issue #919): 10m older than 25 min, 1h older than 90 min = UNAVAILABLE.
export const STOCKS_10M_MAX_AGE_MS = 25 * 60 * 1000;
export const STOCKS_1H_MAX_AGE_MS = 90 * 60 * 1000;
// v2 view status that may be read (scorer THIN rule, #805/#814: not OK cannot confirm).
export const STOCKS_ACCEPTED_VIEW_STATUS = Object.freeze(["OK"]);
// STOCKS_TURNING: sectors improve (mirror: worsen) on each of the last N
// finished 10m candle-to-candle comparisons.
export const STOCKS_TURNING_CANDLES = 3; // owner Dec 16: 2 was noisy on the Dec 14 replay (about 5 flags each way)
// Loader limits.
export const LATEST_CACHE_MS = 60 * 1000;
export const MISS_CACHE_MS = 15 * 60 * 1000;
export const READ_TIMEOUT_MS = 3000;
export const MEMORY_KEEP_MS = 4 * 60 * 60 * 1000;
export const MAX_HISTORY_READS_PER_BUILD = 3;
// #931: kept between builds (each build is a new process).
export const STOCKS_CACHE_FILE_NAME = "engine29-v2-stocks-cache.json";
export const STOCKS_CACHE_SCHEMA = "engine29.vnext.stocks.cache.v1";
export const ENGINE29_STOCKS_CACHE_FILE = resolveV2StateFile(STOCKS_CACHE_FILE_NAME, process.env.ENGINE29_STOCKS_CACHE_FILE || null);

export const STOCKS_SIDES = Object.freeze({ BUYERS: "BUYERS", SELLERS: "SELLERS", MIXED: "MIXED" });
export const STOCKS_STATUS = Object.freeze({ AVAILABLE: "AVAILABLE", UNAVAILABLE: "UNAVAILABLE" });
export const STOCKS_JOIN = Object.freeze({ JOINING: "JOINING", NOT_JOINING: "NOT_JOINING", UNAVAILABLE: "UNAVAILABLE" });
export const SECTOR_STATES = Object.freeze({ STRONG: "STRONG", MIXED: "MIXED", WEAK: "WEAK", UNKNOWN: "UNKNOWN" });
export const STOCKS_FLAGS = Object.freeze({ STOCKS_TURNING: "STOCKS_TURNING" });

const TEN_MIN_MS = 10 * 60 * 1000;
const toMs = (t) => (typeof t === "number" ? t : Date.parse(String(t ?? "")));
const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z") : null);
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const isDir = (d) => d === "UP" || d === "DOWN";

export function pctSide(x) {
  if (x === null) return null;
  return x >= STOCKS_SIDE_PCT ? STOCKS_SIDES.BUYERS : x <= STOCKS_OTHER_SIDE_PCT ? STOCKS_SIDES.SELLERS : STOCKS_SIDES.MIXED;
}

const SECTOR_OF_SIDE = { BUYERS: SECTOR_STATES.STRONG, SELLERS: SECTOR_STATES.WEAK, MIXED: SECTOR_STATES.MIXED };
const SECTOR_RANK = { WEAK: -1, MIXED: 0, STRONG: 1 };

export function sectorState(s) {
  if (!s || s.status !== "OK") return SECTOR_STATES.UNKNOWN;
  const a = pctSide(num(s.stocksUpPct)), b = pctSide(num(s.volumeBuyPct));
  if (!a || !b) return SECTOR_STATES.UNKNOWN;
  return a === b ? SECTOR_OF_SIDE[a] : SECTOR_STATES.MIXED;
}

function sectorStates(sectors) {
  if (!Array.isArray(sectors)) return null;
  return sectors.map((s) => ({ sector: s.sector, state: sectorState(s) }));
}

/** Sectors that moved up / down a state (WEAK < MIXED < STRONG) vs the prior candle. */
export function sectorTurnBetween(prev, cur) {
  const a = sectorStates(prev), b = sectorStates(cur);
  if (!a || !b) return null;
  const before = new Map(a.map((s) => [s.sector, s.state]));
  let improved = 0, worsened = 0, compared = 0;
  for (const s of b) {
    const p = before.get(s.sector);
    if (p === undefined || p === SECTOR_STATES.UNKNOWN || s.state === SECTOR_STATES.UNKNOWN) continue;
    compared += 1;
    if (SECTOR_RANK[s.state] > SECTOR_RANK[p]) improved += 1;
    else if (SECTOR_RANK[s.state] < SECTOR_RANK[p]) worsened += 1;
  }
  return { improved, worsened, net: improved - worsened, compared };
}

// ---------- point-in-time selection ----------

/**
 * Readings known at `now`: finished (end <= now) and published by
 * `publishedBy` (+ skew; default now). An event stamped by a build uses its
 * candle close as `now` and the build time as `publishedBy`.
 */
export function knownReadings(readings, now, publishedBy = now) {
  const out = [];
  for (const r of Array.isArray(readings) ? readings : []) {
    if (!r || r.phase !== "REGULAR") continue;
    const end = toMs(r.candleEndUtc);
    if (!Number.isFinite(end) || end > now) continue;
    const pub = toMs(r.availableAtUtc);
    if (Number.isFinite(pub) && checkSourceClock(pub, publishedBy).future) continue;
    out.push(r);
  }
  return out.sort((x, y) => toMs(x.candleStartUtc) - toMs(y.candleStartUtc));
}

const unavailable = (reason, extra = {}) => ({
  schema: ENGINE29_V2_STOCKS_SCHEMA,
  status: STOCKS_STATUS.UNAVAILABLE,
  reason,
  side: null,
  breadthPct: null,
  upVolumePct: null,
  strongSectors: null,
  weakSectors: null,
  knownSectors: null,
  sectorTurn: null,
  candleStartUtc: null,
  candleEndUtc: null,
  ageMinutes: null,
  ...extra,
});

function fromTotals({ timeframe, totals, sectors, startUtc, endUtc, now, maxAgeMs, availableAtUtc }) {
  const base = { timeframe, candleStartUtc: startUtc, candleEndUtc: endUtc, availableAtUtc: availableAtUtc ?? null };
  const ageMs = now - toMs(endUtc);
  const ageMinutes = Math.round(ageMs / 60000);
  if (ageMs > maxAgeMs) return unavailable(`V2_${timeframe.toUpperCase()}_STALE`, { ...base, ageMinutes });
  if (!totals) return unavailable(`V2_${timeframe.toUpperCase()}_NO_ALL_VIEW`, { ...base, ageMinutes });
  if (!STOCKS_ACCEPTED_VIEW_STATUS.includes(totals.status)) return unavailable(`V2_${timeframe.toUpperCase()}_STATUS_${totals.status ?? "UNKNOWN"}`, { ...base, ageMinutes });
  const breadthPct = num(totals.stocksUpPct), upVolumePct = num(totals.volumeBuyPct);
  if (breadthPct === null || upVolumePct === null) return unavailable(`V2_${timeframe.toUpperCase()}_VALUE_MISSING`, { ...base, ageMinutes });
  const breadthSide = pctSide(breadthPct), volumeSide = pctSide(upVolumePct);
  const states = sectorStates(sectors);
  const count = (st) => (states ? states.filter((s) => s.state === st).length : null);
  return {
    schema: ENGINE29_V2_STOCKS_SCHEMA,
    status: STOCKS_STATUS.AVAILABLE,
    reason: null,
    side: breadthSide === volumeSide ? breadthSide : STOCKS_SIDES.MIXED,
    breadthPct,
    upVolumePct,
    breadthSide,
    volumeSide,
    strongSectors: count(SECTOR_STATES.STRONG),
    weakSectors: count(SECTOR_STATES.WEAK),
    mixedSectors: count(SECTOR_STATES.MIXED),
    knownSectors: states ? states.filter((s) => s.state !== SECTOR_STATES.UNKNOWN).length : null,
    totalSectors: states ? states.length : null,
    sectors: states,
    sectorTurn: null,
    ...base,
    ageMinutes,
    thresholds: { side: STOCKS_SIDE_PCT, otherSide: STOCKS_OTHER_SIDE_PCT },
  };
}

/**
 * The v2 10m read at `now`: the newest finished, published 10m candle.
 * sectorTurn = sectors that changed state vs the immediately preceding candle
 * (null when that candle is missing or has no sector numbers).
 */
export function read10m({ readings = [], now = Date.now(), publishedBy = now } = {}) {
  try {
    const t = Number(now);
    if (!isEquitySessionOpenAz(t)) return unavailable("EQUITY_SESSION_CLOSED", { timeframe: "10m" });
    const known = knownReadings(readings, t, Math.max(t, Number(publishedBy)));
    const cur = known.at(-1);
    if (!cur) return unavailable("V2_10M_NO_READING", { timeframe: "10m" });
    const out = fromTotals({
      timeframe: "10m", totals: cur.tenMinute?.all, sectors: cur.tenMinute?.sectors,
      startUtc: cur.candleStartUtc, endUtc: cur.candleEndUtc, now: t, maxAgeMs: STOCKS_10M_MAX_AGE_MS, availableAtUtc: cur.availableAtUtc,
    });
    if (out.status !== STOCKS_STATUS.AVAILABLE) return out;
    const byStart = new Map(known.map((r) => [toMs(r.candleStartUtc), r]));
    const turns = [];
    let at = toMs(cur.candleStartUtc);
    for (let k = 0; k < STOCKS_TURNING_CANDLES; k += 1) {
      const a = byStart.get(at), b = byStart.get(at - TEN_MIN_MS);
      const turn = a && b ? sectorTurnBetween(b.tenMinute?.sectors, a.tenMinute?.sectors) : null;
      turns.push(turn ? { ...turn, candleStartUtc: iso(at), comparedToUtc: iso(at - TEN_MIN_MS) } : null);
      at -= TEN_MIN_MS;
    }
    return { ...out, sectorTurn: turns[0], sectorTurnHistory: turns };
  } catch (error) {
    return unavailable("STOCKS_READ_ERROR", { timeframe: "10m", error: String(error?.message || error).slice(0, 200) });
  }
}

/** The v2 1h read at `now`: the newest finished hour carried by a known reading. */
export function read1h({ readings = [], now = Date.now() } = {}) {
  try {
    const t = Number(now);
    if (!isEquitySessionOpenAz(t)) return unavailable("EQUITY_SESSION_CLOSED", { timeframe: "1h" });
    const known = knownReadings(readings, t).filter((r) => r.oneHour && Number.isFinite(toMs(r.oneHour.hourEndUtc)) && toMs(r.oneHour.hourEndUtc) <= t);
    const cur = known.sort((a, b) => toMs(a.oneHour.hourEndUtc) - toMs(b.oneHour.hourEndUtc)).at(-1);
    if (!cur) return unavailable("V2_1H_NO_READING", { timeframe: "1h" });
    const h = cur.oneHour;
    const out = fromTotals({
      timeframe: "1h", totals: h.all, sectors: h.sectors,
      startUtc: iso(toMs(h.hourStartUtc)), endUtc: iso(toMs(h.hourEndUtc)), now: t, maxAgeMs: STOCKS_1H_MAX_AGE_MS, availableAtUtc: cur.availableAtUtc,
    });
    return out.status === STOCKS_STATUS.AVAILABLE ? { ...out, partialHour: h.partial === true } : out;
  } catch (error) {
    return unavailable("STOCKS_READ_ERROR", { timeframe: "1h", error: String(error?.message || error).slice(0, 200) });
  }
}

// ---------- joining (evidence only) ----------

const SIDE_OF_DIR = { UP: STOCKS_SIDES.BUYERS, DOWN: STOCKS_SIDES.SELLERS };

/**
 * Do stocks join a price direction? JOINING = same side; NOT_JOINING = the
 * other side or split; UNAVAILABLE = no usable read or no direction.
 */
export function stocksJoinFor(read, direction) {
  if (!read || read.status !== STOCKS_STATUS.AVAILABLE) return { value: STOCKS_JOIN.UNAVAILABLE, reason: read?.reason ?? "NO_STOCKS_READ" };
  if (!isDir(direction)) return { value: STOCKS_JOIN.UNAVAILABLE, reason: "NO_DIRECTION" };
  return read.side === SIDE_OF_DIR[direction]
    ? { value: STOCKS_JOIN.JOINING, reason: null }
    : { value: STOCKS_JOIN.NOT_JOINING, reason: read.side === STOCKS_SIDES.MIXED ? "STOCKS_SPLIT" : "STOCKS_OTHER_SIDE" };
}

const REASON_TEXT = {
  EQUITY_SESSION_CLOSED: "stock market closed",
  V2_10M_STALE: "stock data stale",
  V2_1H_STALE: "stock data stale",
  NO_DIRECTION: "no price direction",
};

/** e.g. "stocks not joining (7 of 11 sectors weak)". */
export function stocksText(read, direction, join) {
  if (join.value === STOCKS_JOIN.UNAVAILABLE) {
    return `stocks n/a (${REASON_TEXT[join.reason] ?? join.reason ?? "no v2 stock read"})`;
  }
  const of = read.knownSectors ?? read.totalSectors;
  const strong = `${read.strongSectors} of ${of} sectors strong`, weak = `${read.weakSectors} of ${of} sectors weak`;
  const up = direction === "UP";
  if (join.value === STOCKS_JOIN.JOINING) return `stocks joining (${up ? strong : weak})`;
  if (join.reason === "STOCKS_SPLIT") return `stocks not joining (split; ${up ? strong : weak})`;
  return `stocks not joining (${up ? weak : strong})`;
}

/** Compact copy kept on events (no per-sector list). */
export function compactStocks(read) {
  if (!read) return null;
  return {
    status: read.status, reason: read.reason ?? null, side: read.side ?? null,
    breadthPct: read.breadthPct ?? null, upVolumePct: read.upVolumePct ?? null,
    strongSectors: read.strongSectors ?? null, weakSectors: read.weakSectors ?? null, knownSectors: read.knownSectors ?? null,
    sectorTurn: read.sectorTurn ? { improved: read.sectorTurn.improved, worsened: read.sectorTurn.worsened, net: read.sectorTurn.net } : null,
    candleStartUtc: read.candleStartUtc ?? null, candleEndUtc: read.candleEndUtc ?? null, ageMinutes: read.ageMinutes ?? null,
  };
}

/**
 * STOCKS_TURNING (flag only): during a DOWN move sectors improved on each of
 * the last STOCKS_TURNING_CANDLES finished 10m comparisons; mirror for UP.
 */
export function stocksTurning(read, direction) {
  if (!read || read.status !== STOCKS_STATUS.AVAILABLE || !isDir(direction)) return false;
  const h = Array.isArray(read.sectorTurnHistory) ? read.sectorTurnHistory.slice(0, STOCKS_TURNING_CANDLES) : [];
  if (h.length < STOCKS_TURNING_CANDLES || h.some((x) => !x)) return false;
  return direction === "DOWN" ? h.every((x) => x.improved > x.worsened) : h.every((x) => x.worsened > x.improved);
}

/** Card fields for one direction at `now` (Live 10m, Active Move, Squeeze). */
export function stocksEvidence({ snapshot, direction, now }) {
  const read = read10m({ readings: snapshot?.readings ?? [], now });
  const usable = snapshot && snapshot.loaded !== false ? read : unavailable(snapshot?.reason ?? "V2_NOT_LOADED", { timeframe: "10m" });
  const join = stocksJoinFor(usable, direction);
  return { stocks: usable, stocksJoin: join.value, stocksJoinReason: join.reason, stocksText: stocksText(usable, direction, join) };
}

// ---------- attach to this build's cards (post-build, evidence only) ----------

const TRAP_BREAK = { BUYERS_TRAPPED: "UP", SELLERS_TRAPPED: "DOWN" };
const SQUEEZE_EVIDENCE_STATES = new Set(["ACTIVE", "AT_RISK"]);
const usableCard = (c) => Boolean(c) && typeof c === "object" && !isLaneBuildError(c);

/**
 * Adds `stocks` / `stocksJoin` (+ reason, text) to the Live 10m, Active Move
 * and Squeeze cards, `stocksFlags` (STOCKS_TURNING) to Active Move, and
 * `stocksJoin` to each NEW trap event of Levels & Traps (and to new Squeeze
 * ACTIVE / AT_RISK events) at the event's candle, once (never recomputed).
 * Never changes a state, phase or event type. Never throws.
 */
export function attachStocksEvidence({ cards = {}, snapshot = null, now = Date.now() } = {}) {
  const t = Number(now);
  const out = { attached: [] };
  const live = cards.liveTenMinute;
  if (usableCard(live) && live.schema) {
    Object.assign(live, stocksEvidence({ snapshot, direction: live.direction, now: t }));
    out.attached.push("liveTenMinute");
  }
  const am = cards.activeMove;
  if (usableCard(am) && am.schema) {
    const ev = stocksEvidence({ snapshot, direction: am.state, now: t });
    Object.assign(am, ev, { stocksFlags: stocksTurning(ev.stocks, am.state) ? [STOCKS_FLAGS.STOCKS_TURNING] : [] });
    out.attached.push("activeMove");
  }
  const sq = cards.squeeze;
  if (usableCard(sq) && sq.schema && sq.available !== false) {
    if (SQUEEZE_EVIDENCE_STATES.has(sq.state)) {
      Object.assign(sq, stocksEvidence({ snapshot, direction: sq.direction, now: t }));
    } else {
      Object.assign(sq, { stocks: null, stocksJoin: null, stocksJoinReason: "SQUEEZE_NOT_ACTIVE_OR_AT_RISK", stocksText: null });
    }
    for (const e of Array.isArray(sq.newEvents) ? sq.newEvents : []) {
      if (e && e.stocksJoin === undefined && SQUEEZE_EVIDENCE_STATES.has(e.to)) stampEvent(e, snapshot, e.direction, t);
    }
    out.attached.push("squeeze");
  }
  const lt = cards.levelsTraps;
  if (usableCard(lt) && lt.schema && lt.available !== false) {
    for (const e of Array.isArray(lt.newEvents) ? lt.newEvents : []) {
      if (e && e.stocksJoin === undefined && TRAP_BREAK[e.type]) stampEvent(e, snapshot, TRAP_BREAK[e.type], t);
    }
    out.attached.push("levelsTraps");
  }
  return out;
}

// An event's stocks read: the newest v2 10m candle that ENDED by the event's
// candle close and was published by this build, checked for staleness against
// that close (no lookahead: never a candle that ends after the event candle). Kept on the event: for a trap, "did stocks follow the break?".
function stampEvent(e, snapshot, direction, now) {
  const close = toMs(e.barCloseTime);
  if (!Number.isFinite(close) || close > now) {
    e.stocksJoin = STOCKS_JOIN.UNAVAILABLE; e.stocksJoinReason = "EVENT_TIME_UNKNOWN"; e.stocks = null;
    return;
  }
  const read = snapshot && snapshot.loaded !== false
    ? read10m({ readings: snapshot?.readings ?? [], now: close, publishedBy: now })
    : unavailable(snapshot?.reason ?? "V2_NOT_LOADED", { timeframe: "10m" });
  const join = stocksJoinFor(read, direction);
  e.stocksJoin = join.value;
  e.stocksJoinReason = join.reason;
  e.stocksVs = TRAP_BREAK[e.type] ? "BREAK_DIRECTION" : "SQUEEZE_DIRECTION";
  e.stocks = compactStocks(read);
}

// ---------- loader (read-only; the existing v2 read path) ----------

const memory = { readings: new Map(), latestFetchedAt: null, latestError: null, misses: new Map(), hydratedFrom: null };

export function resetStockParticipationMemory() {
  memory.readings.clear();
  memory.misses.clear();
  memory.latestFetchedAt = null;
  memory.latestError = null;
  memory.hydratedFrom = null;
}

// #931: memory from / to the state file between builds (readings + misses
// only; the latest file is read once per build). A bad file = no memory.
function hydrate(stateFile, now) {
  if (!stateFile || memory.hydratedFrom === stateFile) return;
  memory.hydratedFrom = stateFile;
  const f = readV2StateFile(stateFile);
  if (!f || f.schema !== STOCKS_CACHE_SCHEMA) return;
  for (const c of Array.isArray(f.readings) ? f.readings : []) {
    if (c && typeof c.candleStartUtc === "string" && now - toMs(c.candleStartUtc) <= MEMORY_KEEP_MS) remember(c);
  }
  for (const [k, v] of Object.entries(f.misses && typeof f.misses === "object" ? f.misses : {})) {
    if (Number.isFinite(v) && !memory.misses.has(k)) memory.misses.set(k, v);
  }
}

function persist(stateFile, now) {
  if (!stateFile || (!memory.readings.size && !memory.misses.size)) return;
  try {
    writeV2StateFile({
      schema: STOCKS_CACHE_SCHEMA,
      savedAt: new Date(now).toISOString(),
      readings: [...memory.readings.values()],
      misses: Object.fromEntries(memory.misses),
    }, stateFile);
  } catch {
    // a failed write only costs re-reads next build
  }
}

function remember(c) {
  if (!c || c.phase !== "REGULAR") return;
  // First stored copy wins: values are the first published revision anyway.
  if (!memory.readings.has(c.candleStartUtc)) memory.readings.set(c.candleStartUtc, c);
  else if (!memory.readings.get(c.candleStartUtc).oneHour && c.oneHour) memory.readings.set(c.candleStartUtc, c);
}

const historyPath = (startMs) => {
  const { date, hhmm } = azDateHhmm(startMs);
  return `${V2_HISTORY_DIR}/${date}/${hhmm}.json`;
};

/**
 * Loads the readings this build needs (in-process memory + the v2 files).
 * Returns { loaded, reason, readings, calls, errors }. Never throws.
 */
export async function loadStockParticipationV2({
  now = Date.now(),
  readFn = readV2RepoPath,
  env,
  clock = () => Date.now(),
  stateFile = null, // #931: memory kept between builds (each build is a new process); null = in-process only
} = {}) {
  const calls = { latest: 0, history: 0 };
  const errors = [];
  try {
    const t = Number(now);
    if (!isEquitySessionOpenAz(t)) {
      return { loaded: false, reason: "EQUITY_SESSION_CLOSED", readings: [], calls, errors };
    }
    const wall = clock();
    hydrate(stateFile, t);
    if (memory.latestFetchedAt === null || wall - memory.latestFetchedAt >= LATEST_CACHE_MS) {
      memory.latestFetchedAt = wall;
      calls.latest += 1;
      const res = await readFn(V2_LATEST_PATH, { env, kind: "file", timeoutMs: READ_TIMEOUT_MS });
      if (res?.error) memory.latestError = res.error;
      else {
        const c = compactV2Reading(res?.json);
        memory.latestError = c ? null : "V2_INVALID_FILE";
        remember(c);
      }
    }
    // Readings at or before now, newest first.
    const known = knownReadings([...memory.readings.values()], t);
    const newest = known.at(-1) ?? null;
    if (!newest) {
      persist(stateFile, t);
      return { loaded: false, reason: memory.latestError ?? "V2_10M_NO_READING", readings: [], calls, errors };
    }
    // Fill in the earlier candles this read needs (last hour + turn history), bounded.
    // #931: the hour candle first (it feeds the 1H card's check), then the turn candles.
    const newestStart = toMs(newest.candleStartUtc);
    const hourWant = [];
    const haveHour = known.some((r) => r.oneHour && toMs(r.oneHour.hourEndUtc) <= t && t - toMs(r.oneHour.hourEndUtc) <= STOCKS_1H_MAX_AGE_MS);
    if (!haveHour) {
      // A finished hour is carried by the candle whose end is the hour end
      // (:30 AZ; :00 AZ for the short last hour of the session), newest first.
      for (let s = newestStart; s >= newestStart - STOCKS_1H_MAX_AGE_MS; s -= TEN_MIN_MS) {
        const endMin = new Date(s + TEN_MIN_MS).getUTCMinutes();
        if (endMin === 30 || endMin === 0) hourWant.push(s);
      }
    }
    const turnWant = [];
    for (let k = 1; k <= STOCKS_TURNING_CANDLES; k += 1) turnWant.push(newestStart - k * TEN_MIN_MS);
    const want = [...hourWant, ...turnWant.filter((s) => !hourWant.includes(s))];
    let hourFound = false;
    const day = azDateHhmm(newestStart).date;
    let reads = 0;
    for (const s of want) {
      const isHourCandle = hourWant.includes(s);
      // A found hour ends the search for older hour candles (turn candles still read).
      if (isHourCandle && hourFound && !turnWant.includes(s)) continue;
      const key = iso(s);
      if (isHourCandle && memory.readings.get(key)?.oneHour) { hourFound = true; continue; }
      if (memory.readings.has(key) || azDateHhmm(s).date !== day) continue;
      const miss = memory.misses.get(key);
      if (miss !== undefined && wall - miss < MISS_CACHE_MS) continue;
      if (reads >= MAX_HISTORY_READS_PER_BUILD) break;
      reads += 1;
      calls.history += 1;
      const f = await readFn(historyPath(s), { env, kind: "file", timeoutMs: READ_TIMEOUT_MS });
      const c = f?.error ? null : compactV2Reading(f?.json);
      if (c && c.candleStartUtc === key) remember(c);
      else {
        memory.misses.set(key, wall);
        if (f?.error) errors.push(`V2_HISTORY_FILE:${key}:${f.error}`);
      }
      if (isHourCandle && c?.oneHour) hourFound = true;
    }
    // Forget old readings.
    for (const [k] of memory.readings) if (t - toMs(k) > MEMORY_KEEP_MS) memory.readings.delete(k);
    for (const [k, v] of memory.misses) if (wall - v > MISS_CACHE_MS) memory.misses.delete(k);
    persist(stateFile, t);
    return {
      loaded: true,
      reason: memory.latestError,
      readings: knownReadings([...memory.readings.values()], t),
      calls,
      errors,
    };
  } catch (error) {
    return { loaded: false, reason: "V2_LOAD_ERROR", readings: [], calls, errors: [String(error?.message || error).slice(0, 200)] };
  }
}

/** Small summary for the published output (no per-sector numbers of old candles). */
export function summarizeStocksSnapshot(snapshot, now) {
  return {
    schema: ENGINE29_V2_STOCKS_SCHEMA,
    shadowOnly: true,
    evidenceOnly: true,
    source: "engine25.cardsV2 (readV2RepoPath, read-only)",
    loaded: snapshot?.loaded === true,
    reason: snapshot?.reason ?? null,
    // Per-build GitHub read counts are logged by the build, not published
    // (they depend on the in-process cache, so two builds would differ).
    errors: snapshot?.errors ?? [],
    tenMinute: snapshot?.loaded ? read10m({ readings: snapshot.readings, now }) : unavailable(snapshot?.reason ?? "V2_NOT_LOADED", { timeframe: "10m" }),
    oneHour: snapshot?.loaded ? read1h({ readings: snapshot.readings, now }) : unavailable(snapshot?.reason ?? "V2_NOT_LOADED", { timeframe: "1h" }),
  };
}

export default loadStockParticipationV2;
