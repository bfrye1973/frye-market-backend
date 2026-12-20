// Engine 8 — replay PAPER fill for the Strategy 1 full-chain backtest (Engine 20, #986).
// Owner Dec 20 2026 14:39 AZ: "get it going". Pure: inputs in, decision out — no server, clock, env,
// file or network. Time is passed in (`asOf`). Same rules as live, from the same functions:
//   - price: selectMarketFill (engine8MarketPrice.js) = close of the last CLOSED bar at asOf, refused
//     if stale (> 2 min after its close on 1m bars) or from the wrong contract;
//   - size: Engine 7 sizeStrategy1ActualEntry at that price + withEngine7ActualSize (engine8Paper.js):
//     <= 40.00 pts -> 3, > 40.00 -> 1 with Engine 9's P1-only plan; plan mismatch -> no fill;
//   - market orders only (no RETEST_LIMIT — live keeps it OFF);
//   - one trade at a time: an open trade or an already-filled key -> no fill.
// 5-minute bars (Oct 20 – Nov 29, no 1m archive): the last closed 5m close, allowed up to one 5m bar
// old, flagged FILL_ON_5M_APPROX.

import { selectMarketFill } from "./engine8MarketPrice.js";
import { withEngine7ActualSize } from "./engine8Paper.js";
import { sizeStrategy1ActualEntry } from "../engine7/v3/strategy1ActualEntry.js";
import { RISK40_MAX_POINTS } from "../engine7/v3/sizingRules.js";

export const REPLAY_FILL_VERSION = "engine8.replayPaperFill.v1";
const MIN = 60 * 1000;

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const up = (v) => String(v ?? "").trim().toUpperCase();
function toMs(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

function noFill(reasons, extra = {}) {
  return { filled: false, price: null, time: null, contracts: 0, plan: null, ticket: null, entry: null,
    reasons, approximations: extra.approximations ?? [], version: REPLAY_FILL_VERSION, ...extra };
}

/**
 * @param {object} p
 * @param {object} p.ticket   Engine 8 ticket for the GO: direction, stop.price (or stopPrice = Engine 3
 *                            go.stopShown, else the 26B plan stop), threeBlockManagement (Engine 9 plan),
 *                            officialTargets, idempotencyKey; plus openTrade (the open trade, if any) and
 *                            filledKeys (keys already filled) supplied by the harness.
 * @param {Array}  p.bars1m   Closed/forming bars, bar time = OPEN time. 1m bars, or 5m when barMinutes=5.
 * @param {string|number} p.asOf  The moment Engine 8 executes (ISO or ms).
 * @param {string} p.contract The ES contract of the bars (e.g. "ESZ6", "ESH7").
 * @param {number} [p.barMinutes=1]
 * @param {object} [p.switches] Recorded per run, e.g. { STRATEGY1_RISK40_SIZING_ENABLED: "1" }.
 */
export function replayPaperFill({ ticket, bars1m, asOf, contract = null, barMinutes = 1, switches = {} } = {}) {
  const asOfMs = toMs(asOf);
  const approximations = barMinutes === 5 ? ["FILL_ON_5M_APPROX"] : [];
  const base = { approximations, switches: { ...switches }, asOf: asOfMs === null ? null : new Date(asOfMs).toISOString() };
  if (asOfMs === null) return noFill(["NO_FILL_BAD_ASOF"], base);
  if (barMinutes !== 1 && barMinutes !== 5) return noFill(["NO_FILL_BAD_BAR_LENGTH"], base);
  if (!ticket || typeof ticket !== "object") return noFill(["NO_FILL_NO_TICKET"], base);

  const direction = up(ticket.direction);
  if (direction !== "LONG" && direction !== "SHORT") return noFill(["NO_FILL_BAD_DIRECTION"], base);
  if (ticket.entryType === "RETEST_LIMIT" || up(ticket.orderType) === "RETEST_LIMIT") {
    return noFill(["NO_FILL_LIMIT_NOT_IN_BACKTEST"], base);
  }

  // One trade at a time; never the same GO twice (live: duplicate + one-open-trade rules).
  if (ticket.openTrade) return noFill(["NO_FILL_TRADE_ALREADY_OPEN"], base);
  const key = ticket.idempotencyKey ?? ticket.goKey ?? null;
  const filledKeys = ticket.filledKeys instanceof Set ? ticket.filledKeys : new Set(ticket.filledKeys ?? []);
  if (key && filledKeys.has(key)) return noFill(["NO_FILL_DUPLICATE"], base);

  const stopPrice = num(ticket?.stop?.price ?? ticket?.stopPrice);
  if (stopPrice === null) return noFill(["NO_FILL_NO_STOP"], base);

  // Price: the live rule. On 5m bars a bar may be up to one bar old (approximation, flagged).
  const barMs = barMinutes * MIN;
  const fill = selectMarketFill({
    bars: bars1m, resolvedSymbol: contract, nowMs: asOfMs, barMs,
    maxAgeMs: barMinutes === 5 ? barMs : 2 * MIN,
    expectedContract: contract ? up(contract) : null,
  });
  if (!fill.ok) {
    const r = fill.reason === "MARKET_PRICE_STALE" ? "NO_FILL_STALE_BAR"
      : fill.reason === "MARKET_PRICE_WRONG_CONTRACT" ? "NO_FILL_WRONG_CONTRACT" : "NO_FILL_NO_PRICE";
    return noFill([r], { ...base, priceCheck: { reason: fill.reason, detail: fill.detail ?? null } });
  }

  // Size: Engine 7 at the fill price, then the same plan step as live.
  const actual = sizeStrategy1ActualEntry({ direction, entryPrice: fill.price, stopPrice });
  if (actual.ok !== true) {
    return noFill(["NO_FILL_NO_VALID_STOP_AT_ENTRY"], { ...base, price: fill.price, engine7Reasons: actual.reasons ?? [] });
  }
  const live = { ...ticket, stop: { ...(ticket.stop ?? {}), price: stopPrice } };
  delete live.openTrade; delete live.filledKeys;
  const risk40AtEntry = {
    riskPoints: actual.riskPoints, maxPoints: RISK40_MAX_POINTS, entryPrice: fill.price, stopPrice,
    contractsBefore: num(ticket.qty), contracts: actual.contracts, singleContract: actual.singleContractP1Only,
    decidedBy: "ENGINE7_ACTUAL",
  };
  const sized = withEngine7ActualSize(live, actual, risk40AtEntry);
  if (!sized.ok) {
    return noFill(["NO_FILL_PLAN_MISMATCH", sized.reason], { ...base, price: fill.price, details: sized.details ?? null });
  }

  const time = fill.barCloseTime;
  const entry = {
    price: fill.price,
    time,
    qty: actual.contracts,
    fillStatus: "FILLED",
    marketEntry: {
      orderType: "MARKET",
      fillPrice: fill.price,
      stopPrice,
      stopDistancePointsFromFill: actual.riskPoints,
      riskDollarsAtFill: actual.totalRiskGross,
      priceSource: barMinutes === 5 ? "ES_5M_LAST_CLOSED_BAR_CLOSE" : fill.source,
      contract: fill.contract,
      barOpenTime: fill.barOpenTime,
      barCloseTime: fill.barCloseTime,
      priceObservedAt: fill.observedAt,
      priceAgeSeconds: fill.ageSeconds,
    },
  };
  return {
    filled: true,
    price: fill.price,
    time,
    contracts: actual.contracts,
    plan: sized.ticket.threeBlockManagement,
    ticket: { ...sized.ticket, qty: actual.contracts },
    entry,
    engine7ActualSizing: actual,
    risk40AtEntry,
    reasons: [actual.singleContractP1Only ? "FILLED_1_CONTRACT_RISK_OVER_40" : "FILLED_3_CONTRACTS"],
    approximations,
    switches: { ...switches },
    asOf: new Date(asOfMs).toISOString(),
    version: REPLAY_FILL_VERSION,
  };
}
