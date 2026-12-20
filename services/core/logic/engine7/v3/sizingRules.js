// services/core/logic/engine7/v3/sizingRules.js
//
// Engine 7 — the sizing rule. Pure: no env reads, no I/O, no market data.
// Rule sheet: docs/engines/ENGINE7.md (owner-approved). Discussion: #987.
//
// One question: how many MES contracts, and how many dollars at risk?
// Engine 7 never chooses or changes the stop, never gives permission, never places orders.
//
// The owner's rule (RISK40), the only rule:
//   max loss $200 per contract = 40 pts x $5 on MES, before costs.
//   risk points = |entry - stop|
//   <= 40.00 pts -> 3 contracts (C1 P1, C2 P2, C3 P3)
//   >  40.00 pts -> 1 contract, P1 only (that one contract can lose more than $200)
//   no valid stop (missing, or on the wrong side) -> no size
// Costs (est. slippage, commission) are reported, never counted for the 40.00 line.

export const STRATEGY1_PLAN_CONTRACTS = 3;
export const RISK40_MAX_POINTS = 40;
export const RISK40_REDUCED_CONTRACTS = 1;
export const RISK40_INSTRUMENT = "MES";
export const RISK40_DOLLARS_PER_POINT = 5;

export const SIZING_RULE = Object.freeze({ RISK40: "RISK40" });
export const SIZING_BASIS = Object.freeze({ PLANNED: "PLANNED", ACTUAL: "ACTUAL" });

export function round2(value) {
  return Number(value.toFixed(2));
}

// Strict number: a real finite number, or a numeric string. Never a boolean, null or "".
export function strictNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Config check for the rule: MES, $5 per point, min 1, max 3. Anything else is rejected,
 * never sized with (no ES $50 fallback, no budget).
 */
export function readRisk40Config(riskConfig) {
  if (!riskConfig || typeof riskConfig !== "object") {
    return { valid: false, status: "RISK_CONFIG_MISSING", reasonCodes: ["ENGINE7_RISK_CONFIG_MISSING"], config: null };
  }
  const instrument = typeof riskConfig.instrument === "string" ? riskConfig.instrument.trim().toUpperCase() : null;
  const dollarsPerPoint = strictNumber(riskConfig.dollarsPerPoint);
  const minimumContracts = strictNumber(riskConfig.minimumContracts);
  const maximumContracts = strictNumber(riskConfig.maximumContracts);
  const estimatedSlippagePointsPerSide = strictNumber(riskConfig.estimatedSlippagePointsPerSide);
  const commissionDollarsPerContractRoundTrip = strictNumber(riskConfig.commissionDollarsPerContractRoundTrip);

  const invalid = [];
  if (instrument !== RISK40_INSTRUMENT) invalid.push("ENGINE7_RISK40_REQUIRES_MES");
  if (dollarsPerPoint !== RISK40_DOLLARS_PER_POINT) invalid.push("ENGINE7_RISK40_REQUIRES_5_DOLLARS_PER_POINT");
  if (minimumContracts !== 1) invalid.push("ENGINE7_RISK40_REQUIRES_MINIMUM_1_CONTRACT");
  if (maximumContracts !== STRATEGY1_PLAN_CONTRACTS) invalid.push("ENGINE7_RISK40_REQUIRES_MAXIMUM_3_CONTRACTS");
  if (estimatedSlippagePointsPerSide == null || estimatedSlippagePointsPerSide < 0) invalid.push("INVALID_ESTIMATED_SLIPPAGE_POINTS");
  if (commissionDollarsPerContractRoundTrip == null || commissionDollarsPerContractRoundTrip < 0) invalid.push("INVALID_COMMISSION_DOLLARS");

  const config = { instrument, dollarsPerPoint, minimumContracts, maximumContracts, estimatedSlippagePointsPerSide, commissionDollarsPerContractRoundTrip };
  if (invalid.length > 0) {
    return { valid: false, status: "RISK_CONFIG_INVALID", reasonCodes: ["ENGINE7_RISK_CONFIG_INVALID", ...invalid], config };
  }
  return { valid: true, status: "RISK_CONFIG_VALID", reasonCodes: ["ENGINE7_RISK40_CONFIG_VALID"], config };
}

/** True when the stop is on the protective side of the entry. */
export function stopOnProtectiveSide(direction, entryPrice, stopPrice) {
  if (entryPrice == null || stopPrice == null) return false;
  if (direction === "LONG") return stopPrice < entryPrice;
  if (direction === "SHORT") return stopPrice > entryPrice;
  return false;
}

/** Dollar risk per contract for a stop distance: gross, slippage, and estimated (with costs). */
export function riskPerContract(stopDistancePoints, config) {
  const raw = round2(stopDistancePoints * config.dollarsPerPoint);
  const slippage = round2(config.estimatedSlippagePointsPerSide * 2 * config.dollarsPerPoint);
  const estimated = round2(raw + slippage + config.commissionDollarsPerContractRoundTrip);
  return { raw, slippage, estimated };
}

/** <= 40.00 pts -> 3; > 40.00 -> 1. Only ever 3 or 1. */
export function risk40Contracts(stopDistancePoints) {
  return stopDistancePoints <= RISK40_MAX_POINTS ? STRATEGY1_PLAN_CONTRACTS : RISK40_REDUCED_CONTRACTS;
}

/**
 * The one Engine 7 sizing function. PLANNED (Engine 26B planned entry, the dashboard preview)
 * and ACTUAL (the real entry at the fill, called by Engine 8) use the same rule.
 */
export function sizeStrategy1Trade({
  direction,
  entryPrice,
  stopPrice,
  riskConfig,
  rule = SIZING_RULE.RISK40,
  basis = SIZING_BASIS.ACTUAL,
} = {}) {
  const side = String(direction || "").trim().toUpperCase();
  const entry = strictNumber(entryPrice);
  const stop = strictNumber(stopPrice);
  const cfg = readRisk40Config(riskConfig);

  const reasons = [];
  if (rule !== SIZING_RULE.RISK40) reasons.push("ENGINE7_UNKNOWN_SIZING_RULE");
  if (!cfg.valid) reasons.push(...cfg.reasonCodes);
  if (side !== "LONG" && side !== "SHORT") reasons.push("ENGINE7_DIRECTION_REQUIRED_FOR_SIZING");
  if (!(entry > 0)) reasons.push("ENGINE7_ENTRY_REQUIRED_FOR_SIZING");
  if (!(stop > 0)) reasons.push("ENGINE7_STOP_REQUIRED_FOR_SIZING");
  else if (entry > 0 && !stopOnProtectiveSide(side, entry, stop)) reasons.push("ENGINE7_STOP_DIRECTION_INVALID_FOR_SIZING");

  const base = {
    ok: false,
    basis,
    rule: SIZING_RULE.RISK40,
    direction: side || null,
    entryPrice: entry,
    stopPrice: stop,
    riskPoints: null,
    contracts: 0,
    rawRiskPerContract: null,
    slippageRiskPerContract: null,
    commissionPerContract: cfg.valid ? cfg.config.commissionDollarsPerContractRoundTrip : null,
    estimatedRiskPerContract: null,
    totalRiskGross: 0,
    totalRiskEstimated: 0,
    singleContractP1Only: false,
    reasons,
  };
  if (reasons.length > 0) return base;

  const riskPoints = round2(Math.abs(entry - stop));
  const perContract = riskPerContract(riskPoints, cfg.config);
  const contracts = risk40Contracts(riskPoints);
  const single = contracts === RISK40_REDUCED_CONTRACTS;

  return {
    ...base,
    ok: true,
    riskPoints,
    contracts,
    rawRiskPerContract: perContract.raw,
    slippageRiskPerContract: perContract.slippage,
    estimatedRiskPerContract: perContract.estimated,
    totalRiskGross: round2(contracts * perContract.raw),
    totalRiskEstimated: round2(contracts * perContract.estimated),
    singleContractP1Only: single,
    reasons: [single ? "ENGINE7_RISK40_OVER_40_ONE_CONTRACT" : "ENGINE7_RISK40_WITHIN_40_THREE_CONTRACTS"],
  };
}
