// services/core/logic/engine25/esDailyBarsSource.js
//
// One shared ES DAILY bar source for the Engine 25 6-month history jobs
// (forward returns, daily technical replay, setup replay). History only: nothing live reads it.
//
// Why: /api/v1/futures/ohlc serves ONE contract. After the ESZ6 -> ESH7 roll (2026-12-13 23:00Z)
// `symbol=ES&timeframe=1d` returns ESH7 only (121 bars), short of the 126 the 6-month jobs need.
//
// Methods, in order:
//   (a) CONTINUOUS_BACK_ADJUSTED — only when ENGINE25_ES_CONTINUOUS=1. Asks the same route with
//       &continuous=back_adjusted (Engine 11 Option B). Used only when the response SAYS it is
//       back-adjusted (body/meta field or X-Continuous header); otherwise falls through to (b).
//   (b) INTERIM_TWO_CONTRACT_JOIN — Engine 11's approved interim way (owner-relayed 2026-12-14):
//       symbol=<from>&timeframe=1d&days=400 -> keep sessions that opened BEFORE the switch, add the
//       roll gap to O/H/L/C (back-adjusted, additive); plus symbol=<to>&timeframe=1d -> keep sessions
//       from the switch on. Back-adjusted is right for % return studies; roll-crossing windows are kept.
//
// Roll config lives HERE only (env overrides; defaults = Engine 11's owner-approved ESZ6 -> ESH7 roll):
//   ES_ROLL_FROM_CONTRACT (ESZ6), ES_ROLL_TO_CONTRACT (ESH7), ES_ROLL_SWITCH_UTC (2026-12-13T23:00:00Z),
//   ES_ROLL_GAP_POINTS (63.75). NOT ES_ROLL_ADJUSTMENT_POINTS: that is the owner-zone adapter's
//   ESU26 -> ESZ26 spread (see logic/engine22/roll/contractRollV1.js header).
// The interim join refuses to run once the calendar says <to> is no longer the front contract
// (ES_ROLL_CONFIG_OUTDATED): then use Option B or update the roll config — never stitch blind.
//
// Daily bars are labelled 00:00 UTC of the day their session OPENS (Polygon); the session/contract
// split uses the real session open (same rule as ES Master history). Output bars keep the route's
// original `time` label so the jobs' date handling does not change. Finished-bar / no-lookahead
// handling stays in each job, unchanged.

import { contract, switchOutMs } from "../engine11/historyV2/contracts.js";
import { dailySessionOpenSec } from "../futuresMeter/esMasterHistory.js";

export const ES_DAILY_SOURCE_SCHEMA = "engine25.esDailySource.v1";
export const METHOD_CONTINUOUS = "CONTINUOUS_BACK_ADJUSTED";
export const METHOD_INTERIM_JOIN = "INTERIM_TWO_CONTRACT_JOIN";

const DEFAULT_ROLL = Object.freeze({
  fromContract: "ESZ6",
  toContract: "ESH7",
  switchUtc: "2026-12-13T23:00:00Z",
  gapPoints: 63.75,
});

const FROM_DAYS = 400;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Roll config from env (one place). Throws on invalid values (fail closed). */
export function readEsRollConfig(env = process.env) {
  const fromContract = String(env.ES_ROLL_FROM_CONTRACT || DEFAULT_ROLL.fromContract).trim().toUpperCase();
  const toContract = String(env.ES_ROLL_TO_CONTRACT || DEFAULT_ROLL.toContract).trim().toUpperCase();
  const switchUtc = String(env.ES_ROLL_SWITCH_UTC || DEFAULT_ROLL.switchUtc).trim();
  const gapRaw = env.ES_ROLL_GAP_POINTS;
  const gapPoints = gapRaw === undefined || gapRaw === "" ? DEFAULT_ROLL.gapPoints : Number(gapRaw);
  const switchMs = Date.parse(switchUtc);

  if (!/^ES[HMUZ]\d$/.test(fromContract) || !/^ES[HMUZ]\d$/.test(toContract)) {
    throw new Error(`ES_ROLL_CONFIG_INVALID contract ${fromContract} -> ${toContract}`);
  }
  if (!Number.isFinite(switchMs)) throw new Error(`ES_ROLL_CONFIG_INVALID switchUtc ${switchUtc}`);
  if (!Number.isFinite(gapPoints) || Math.abs(gapPoints) > 250) {
    throw new Error(`ES_ROLL_CONFIG_INVALID gapPoints ${String(gapRaw)}`);
  }
  return {
    fromContract,
    toContract,
    switchUtc: new Date(switchMs).toISOString(),
    switchMs,
    gapPoints,
    gapSource: gapRaw === undefined || gapRaw === "" ? "DEFAULT_ENGINE11_OWNER_APPROVED" : "ENV_ES_ROLL_GAP_POINTS",
  };
}

/** "ESH7" -> "ESH2027", choosing the decade nearest the switch time. */
export function fullContractOf(ticker, nearMs) {
  const m = /^ES([HMUZ])(\d)$/.exec(ticker);
  if (!m) return null;
  const year = new Date(nearMs).getUTCFullYear();
  let y = year - (year % 10) + Number(m[2]);
  if (y < year - 5) y += 10;
  if (y > year + 4) y -= 10;
  return contract(`ES${m[1]}${y}`).full;
}

export function normalizeDailyBars(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map((b) => ({
      time: num(b?.time),
      open: num(b?.open),
      high: num(b?.high),
      low: num(b?.low),
      close: num(b?.close),
      volume: num(b?.volume),
    }))
    .filter((b) => [b.time, b.open, b.high, b.low, b.close].every(Number.isFinite))
    .sort((a, b) => a.time - b.time);
}

const sessionOpen = (b) => dailySessionOpenSec(b.time);

/**
 * Pure join (testable): back-adjust <from> bars of sessions opened before the switch by +gap,
 * then <to> bars of sessions opened from the switch on. No duplicates by label time.
 */
export function joinTwoContracts({ fromBars, toBars, roll }) {
  const switchSec = Math.floor(roll.switchMs / 1000);
  const g = roll.gapPoints;
  const older = normalizeDailyBars(fromBars)
    .filter((b) => sessionOpen(b) < switchSec)
    .map((b) => ({ ...b, open: b.open + g, high: b.high + g, low: b.low + g, close: b.close + g }));
  const newer = normalizeDailyBars(toBars).filter((b) => sessionOpen(b) >= switchSec);
  const seen = new Set();
  const bars = [];
  for (const b of [...older, ...newer].sort((a, c) => a.time - c.time)) {
    if (seen.has(b.time)) continue;
    seen.add(b.time);
    bars.push(b);
  }

  // Diagnostic only (never used): price difference on the last session both contracts traded before the switch.
  let measuredGapOnLastCommonBar = null;
  const toByTime = new Map(normalizeDailyBars(toBars).map((b) => [b.time, b]));
  const fromSorted = normalizeDailyBars(fromBars);
  for (let i = fromSorted.length - 1; i >= 0; i -= 1) {
    const o = fromSorted[i];
    if (sessionOpen(o) >= switchSec) continue;
    const n = toByTime.get(o.time);
    if (n) {
      measuredGapOnLastCommonBar = {
        labelUtc: new Date(o.time * 1000).toISOString(),
        diff: Math.round((n.close - o.close) * 100) / 100,
      };
      break;
    }
  }

  return {
    bars,
    fromContractBars: older.length,
    toContractBars: newer.length,
    measuredGapOnLastCommonBar,
  };
}

function continuousMetaSaysBackAdjusted(body, headers) {
  const header = typeof headers?.get === "function" ? headers.get("x-continuous") : null;
  const vals = [
    header,
    body?.continuous,
    body?.adjustment,
    body?.meta?.continuous,
    body?.meta?.adjustment,
    body?.metadata?.continuous,
    body?.metadata?.adjustment,
  ].map((v) => String(v || "").toLowerCase());
  return vals.includes("back_adjusted");
}

async function getJson(fetchImpl, url) {
  const res = await fetchImpl(url);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`ES_DAILY_INVALID_JSON ${url}: ${text.slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(`ES_DAILY_HTTP_${res.status} ${url}: ${text.slice(0, 300)}`);
  return { json, headers: res.headers };
}

/**
 * Fetch ES daily bars for an Engine 25 6-month job.
 *   limit   — keep at most this many most-recent bars (the job's old &limit=).
 *   minBars — fail clearly below this (history only; the live refresh never waits on it).
 * Returns { bars, source } — `source` goes into each output file.
 */
export async function fetchEngine25EsDailyBars({
  backendBase = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com",
  limit = 180,
  minBars = 126,
  env = process.env,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now(),
} = {}) {
  const notes = [];
  const requests = [];
  let bars = null;
  let method = null;
  let roll = null;
  let join = null;

  if (String(env.ENGINE25_ES_CONTINUOUS || "") === "1") {
    const p = `/api/v1/futures/ohlc?symbol=ES&timeframe=1d&limit=${limit}&continuous=back_adjusted`;
    requests.push(p);
    try {
      const { json, headers } = await getJson(fetchImpl, `${backendBase}${p}`);
      const raw = Array.isArray(json) ? json : json?.bars;
      if (continuousMetaSaysBackAdjusted(json, headers) && Array.isArray(raw)) {
        bars = normalizeDailyBars(raw);
        method = METHOD_CONTINUOUS;
      } else {
        notes.push("CONTINUOUS_NOT_CONFIRMED_BY_ROUTE_FALLING_BACK_TO_INTERIM_JOIN");
      }
    } catch (err) {
      notes.push(`CONTINUOUS_REQUEST_FAILED_FALLING_BACK_TO_INTERIM_JOIN:${err?.message || err}`);
    }
  }

  if (!bars) {
    roll = readEsRollConfig(env);
    const toFull = fullContractOf(roll.toContract, roll.switchMs);
    if (toFull && nowMs >= switchOutMs(toFull)) {
      throw new Error(
        `ES_ROLL_CONFIG_OUTDATED ${roll.toContract} is no longer the front contract (calendar). ` +
        "Use ENGINE25_ES_CONTINUOUS=1 (Engine 11 Option B) or update ES_ROLL_* config."
      );
    }
    const pFrom = `/api/v1/futures/ohlc?symbol=${roll.fromContract}&timeframe=1d&days=${FROM_DAYS}`;
    const pTo = `/api/v1/futures/ohlc?symbol=${roll.toContract}&timeframe=1d`;
    requests.push(pFrom, pTo);
    const [a, b] = await Promise.all([
      getJson(fetchImpl, `${backendBase}${pFrom}`),
      getJson(fetchImpl, `${backendBase}${pTo}`),
    ]);
    if (!Array.isArray(a.json) || !Array.isArray(b.json)) {
      throw new Error("ES_DAILY_NOT_ARRAY contract daily bars route did not return an array");
    }
    join = joinTwoContracts({ fromBars: a.json, toBars: b.json, roll });
    bars = join.bars;
    method = METHOD_INTERIM_JOIN;
  }

  const fetchedBars = bars.length;
  if (bars.length > limit) bars = bars.slice(-limit);

  const source = {
    schema: ES_DAILY_SOURCE_SCHEMA,
    method,
    adjustment: "BACK_ADJUSTED_ADDITIVE",
    requests,
    fetchedBars,
    keptBars: bars.length,
    limit,
    minBars,
    notes,
    ...(roll ? {
      roll: {
        fromContract: roll.fromContract,
        toContract: roll.toContract,
        switchUtc: roll.switchUtc,
        gapPoints: roll.gapPoints,
        gapSource: roll.gapSource,
      },
      fromContractBars: join.fromContractBars,
      toContractBars: join.toContractBars,
      measuredGapOnLastCommonBar: join.measuredGapOnLastCommonBar,
      rollCrossingWindowsKept: true,
    } : {}),
  };

  if (bars.length < minBars) {
    const err = new Error(`ES_DAILY_HISTORY_SHORT method=${method} needed=${minBars} got=${bars.length}`);
    err.source = source;
    throw err;
  }

  return { bars, source };
}
