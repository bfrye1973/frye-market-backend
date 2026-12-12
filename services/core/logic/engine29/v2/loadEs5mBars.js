// Engine 29 v2 — live ES 5m bars for the Squeeze and Levels & Traps cards (issue #822).
//
// One in-process call per build to the shared futures provider (same Polygon
// source and contract resolver as the 10m/30m/1h anchor bars; the resolver is
// cached, so this adds exactly one aggs call: ~20/hour, ~460 per Globex day).
// Bounded by a timeout. Finished 5m bars only (shared helper). Contract-aware:
// the bars carry the resolved contract (ESZ6, ESH7 ...) so levels from another
// contract can be refused. Never throws: a failure is an explicit
// `available:false` with a reason. Bars stay in-process (never published).

import { fetchFuturesBars } from "../../../providers/futuresOhlcProvider.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { normalizeFuturesBars } from "../tacticalCharacter/buildEsFuturesAnchor.js";
import { isEsGlobexSessionOpen } from "../isEsGlobexSessionOpen.js";
import { finishedBars, timeframeMs } from "./finishedBars.js";

export const ES_5M_FETCH_TIMEOUT_MS = 8000;
// About two Globex sessions of 5m bars (one session = 276 bars).
export const ES_5M_LIMIT = 600;
// Labelling only: the last finished 5m bar closed more than two bars ago while Globex is open.
export const ES_5M_STALE_AFTER_MS = 10 * 60 * 1000;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`ES_5M_FETCH_TIMEOUT_${ms}MS`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function es5mFreshness(bars, now) {
  const session = isEsGlobexSessionOpen(now);
  const last = bars.at(-1) || null;
  if (!last) return { status: session.open ? "MISSING" : "SESSION_CLOSED", lastFinishedBarTime: null, ageMs: null };
  const ageMs = Number(now) - (last.time + timeframeMs("5m"));
  const status = !session.open ? "SESSION_CLOSED" : ageMs > ES_5M_STALE_AFTER_MS ? "STALE" : "OK";
  return { status, lastFinishedBarTime: new Date(last.time).toISOString(), ageMs };
}

export async function loadEs5mBars({
  now = Date.now(),
  symbol = "ES",
  anchorContract = null,
  fetchBars = fetchFuturesBars,
  timeoutMs = ES_5M_FETCH_TIMEOUT_MS,
  limit = ES_5M_LIMIT,
} = {}) {
  const base = { timeframe: "5m", dataCalls: 1 };
  let res;
  try {
    res = await withTimeout(Promise.resolve().then(() => fetchBars({ symbol, timeframe: "5m", limit })), timeoutMs);
  } catch (error) {
    return { ...base, available: false, reason: "ES_5M_FETCH_FAILED", error: String(error?.message || error).slice(0, 200),
      contract: null, bars: [], freshness: es5mFreshness([], now) };
  }
  const contract = normalizeEsContract(res?.resolvedSymbol);
  const anchor = normalizeEsContract(anchorContract);
  const bars = finishedBars(normalizeFuturesBars(res?.bars), "5m", now);
  const out = {
    ...base,
    resolvedSymbol: res?.resolvedSymbol ?? null,
    contract,
    // The 10m/30m/1h anchor bars must be in the same contract (null = anchor not built this run).
    anchorContract: anchor,
    anchorContractMatch: anchor ? anchor === contract : null,
    bars,
    freshness: es5mFreshness(bars, now),
  };
  if (!contract) return { ...out, available: false, reason: "ES_5M_CONTRACT_UNKNOWN", bars: [] };
  if (anchor && anchor !== contract) return { ...out, available: false, reason: "ES_5M_CONTRACT_DIFFERS_FROM_ANCHOR", bars: [] };
  if (!bars.length) return { ...out, available: false, reason: "ES_5M_NO_FINISHED_BARS" };
  return { ...out, available: true, reason: null };
}

export default loadEs5mBars;
