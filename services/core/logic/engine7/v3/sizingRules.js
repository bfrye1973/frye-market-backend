// services/core/logic/engine7/v3/sizingRules.js
//
// Engine 7 v3 — the sizing rules. Pure: no env reads, no I/O, no market data.
// Rule sheet: docs/engines/ENGINE7.md (owner-approved Dec 19 2026). Discussion: #987.
//
// One question: how many MES contracts, and how many dollars at risk?
// Engine 7 never chooses or changes the stop, never gives permission, never places orders.
//
// Rules:
//   RISK40        (owner rule): risk points = |entry - stop|.
//                 <= 40.00 pts -> 3 contracts (C1 P1, C2 P2, C3 P3)
//                 >  40.00 pts -> 1 contract, P1 only
//                 $200 per contract (40 pts x $5) is the limit for taking 3.
//   BUDGET_FLOOR  (legacy, inherited from ES; kept only so today's behaviour is unchanged
//                 until the owner switches): floor(budget / est. risk per contract), max 3.
// Missing stop or stop on the wrong side -> no size (contracts 0, ok false).

export const STRATEGY1_PLAN_CONTRACTS = 3;
export const RISK40_MAX_POINTS = 40;
export const RISK40_REDUCED_CONTRACTS = 1;

export const SIZING_RULE = Object.freeze({
  RISK40: "RISK40",
  BUDGET_FLOOR: "BUDGET_FLOOR",
});

export const SIZING_BASIS = Object.freeze({
  PLANNED: "PLANNED",
  ACTUAL: "ACTUAL",
});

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
 * Validate the instrument / risk config. No fallbacks: a missing or invalid dollar value is
 * an error, never ES $50 (audit D5). Reason names match the legacy validator.
 */
export function readRiskConfig(riskConfig) {
  if (!riskConfig || typeof riskConfig !== "object") {
    return {
      valid: false,
      status: "RISK_CONFIG_MISSING",
      reasonCodes: ["ENGINE7_RISK_CONFIG_MISSING"],
      config: null,
    };
  }

  const riskBudgetDollars = strictNumber(riskConfig.riskBudgetDollars);
  const dollarsPerPoint = strictNumber(riskConfig.dollarsPerPoint);
  const minimumContracts = strictNumber(riskConfig.minimumContracts);
  const maximumContracts = strictNumber(riskConfig.maximumContracts);
  const estimatedSlippagePointsPerSide = strictNumber(
    riskConfig.estimatedSlippagePointsPerSide
  );
  const commissionDollarsPerContractRoundTrip = strictNumber(
    riskConfig.commissionDollarsPerContractRoundTrip
  );
  const roundingRule = String(riskConfig.roundingRule || "FLOOR")
    .trim()
    .toUpperCase();

  const invalid = [];
  if (riskBudgetDollars == null || riskBudgetDollars <= 0) {
    invalid.push("INVALID_RISK_BUDGET_DOLLARS");
  }
  if (dollarsPerPoint == null || dollarsPerPoint <= 0) {
    invalid.push("INVALID_DOLLARS_PER_POINT");
  }
  if (
    minimumContracts == null ||
    minimumContracts < 1 ||
    !Number.isInteger(minimumContracts)
  ) {
    invalid.push("INVALID_MINIMUM_CONTRACTS");
  }
  if (
    maximumContracts == null ||
    maximumContracts < 1 ||
    !Number.isInteger(maximumContracts)
  ) {
    invalid.push("INVALID_MAXIMUM_CONTRACTS");
  }
  if (
    minimumContracts != null &&
    maximumContracts != null &&
    minimumContracts > maximumContracts
  ) {
    invalid.push("MINIMUM_CONTRACTS_EXCEEDS_MAXIMUM");
  }
  if (
    estimatedSlippagePointsPerSide == null ||
    estimatedSlippagePointsPerSide < 0
  ) {
    invalid.push("INVALID_ESTIMATED_SLIPPAGE_POINTS");
  }
  if (
    commissionDollarsPerContractRoundTrip == null ||
    commissionDollarsPerContractRoundTrip < 0
  ) {
    invalid.push("INVALID_COMMISSION_DOLLARS");
  }
  if (roundingRule !== "FLOOR") invalid.push("UNSUPPORTED_ROUNDING_RULE");

  const config = {
    riskBudgetDollars,
    dollarsPerPoint,
    minimumContracts,
    maximumContracts,
    estimatedSlippagePointsPerSide,
    commissionDollarsPerContractRoundTrip,
    roundingRule,
  };

  if (invalid.length > 0) {
    return {
      valid: false,
      status: "RISK_CONFIG_INVALID",
      reasonCodes: ["ENGINE7_RISK_CONFIG_INVALID", ...invalid],
      config,
    };
  }

  return {
    valid: true,
    status: "RISK_CONFIG_VALID",
    reasonCodes: ["ENGINE7_RISK_CONFIG_VALID"],
    config: {
      instrument: String(riskConfig.instrument || "ES").trim().toUpperCase(),
      ...config,
      paperOnly: riskConfig.paperOnly !== false,
    },
  };
}

// RISK40 is defined only for MES: $5 per point, 3 contracts or 1 (owner rule, ENGINE7.md §2).
export const RISK40_INSTRUMENT = "MES";
export const RISK40_DOLLARS_PER_POINT = 5;

/**
 * Strict config check for RISK40. It does not need the legacy budget, and it rejects any other
 * instrument, dollar value or contract range instead of sizing with it (ChatGPT review #987, finding 2).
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

/** Dollar risk per contract for a stop distance (gross, and with estimated costs). */
export function riskPerContract(stopDistancePoints, config) {
  const raw = round2(stopDistancePoints * config.dollarsPerPoint);
  const slippage = round2(
    config.estimatedSlippagePointsPerSide * 2 * config.dollarsPerPoint
  );
  const estimated = round2(
    raw + slippage + config.commissionDollarsPerContractRoundTrip
  );
  return { raw, slippage, estimated };
}

/** Legacy BUDGET_FLOOR count: floor(budget / est. risk per contract), capped. */
export function budgetFloorContracts(estimatedRiskPerContract, config) {
  const supported =
    estimatedRiskPerContract > 0
      ? Math.floor(config.riskBudgetDollars / estimatedRiskPerContract)
      : 0;
  const riskSupportedContracts = Math.max(
    0,
    Math.min(supported, config.maximumContracts)
  );
  return {
    riskSupportedContracts,
    contracts: Math.min(STRATEGY1_PLAN_CONTRACTS, riskSupportedContracts),
  };
}

/** RISK40 count: <= 40.00 pts -> 3; > 40.00 -> 1. Only ever 3 or 1. */
export function risk40Contracts(stopDistancePoints) {
  return stopDistancePoints <= RISK40_MAX_POINTS ? STRATEGY1_PLAN_CONTRACTS : RISK40_REDUCED_CONTRACTS;
}

/**
 * The one Engine 7 sizing function. Used for the PLANNED preview (Engine 26B planned entry)
 * and, once Engine 8 calls it, for the ACTUAL size at the fill (real executable entry).
 *
 * @param {object} p
 * @param {"LONG"|"SHORT"} p.direction
 * @param {number} p.entryPrice   planned entry (PLANNED) or market fill / limit price (ACTUAL)
 * @param {number} p.stopPrice    the official protective stop (Engine 7 never changes it)
 * @param {object} p.riskConfig   instrument / risk config (strict)
 * @param {"RISK40"|"BUDGET_FLOOR"} p.rule
 * @param {"PLANNED"|"ACTUAL"} p.basis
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
  const cfg = rule === SIZING_RULE.RISK40 ? readRisk40Config(riskConfig) : readRiskConfig(riskConfig);

  const reasons = [];
  if (!cfg.valid) reasons.push(...cfg.reasonCodes);
  if (side !== "LONG" && side !== "SHORT") reasons.push("ENGINE7_DIRECTION_REQUIRED_FOR_SIZING");
  if (!(entry > 0)) reasons.push("ENGINE7_ENTRY_REQUIRED_FOR_SIZING");
  if (!(stop > 0)) reasons.push("ENGINE7_STOP_REQUIRED_FOR_SIZING");
  else if (entry > 0 && !stopOnProtectiveSide(side, entry, stop)) {
    reasons.push("ENGINE7_STOP_DIRECTION_INVALID_FOR_SIZING");
  }
  if (rule !== SIZING_RULE.RISK40 && rule !== SIZING_RULE.BUDGET_FLOOR) {
    reasons.push("ENGINE7_UNKNOWN_SIZING_RULE");
  }

  const base = {
    ok: false,
    basis,
    rule,
    direction: side || null,
    entryPrice: entry,
    stopPrice: stop,
    riskPoints: null,
    contracts: 0,
    rawRiskPerContract: null,
    slippageRiskPerContract: null,
    commissionPerContract: cfg.valid ? cfg.config.commissionDollarsPerContractRoundTrip : null,
    estimatedRiskPerContract: null,
    riskSupportedContracts: null,
    totalRiskGross: 0,
    totalRiskEstimated: 0,
    singleContractP1Only: false,
    reasons,
  };

  if (reasons.length > 0) return base;

  const riskPoints = round2(Math.abs(entry - stop));
  const perContract = riskPerContract(riskPoints, cfg.config);

  let contracts;
  let riskSupportedContracts = null;
  if (rule === SIZING_RULE.RISK40) {
    contracts = risk40Contracts(riskPoints);
  } else {
    const floor = budgetFloorContracts(perContract.estimated, cfg.config);
    contracts = floor.contracts;
    riskSupportedContracts = floor.riskSupportedContracts;
  }

  const ok = Number.isInteger(contracts) && contracts >= cfg.config.minimumContracts;

  return {
    ...base,
    ok,
    riskPoints,
    contracts,
    rawRiskPerContract: perContract.raw,
    slippageRiskPerContract: perContract.slippage,
    estimatedRiskPerContract: perContract.estimated,
    riskSupportedContracts,
    totalRiskGross: round2(contracts * perContract.raw),
    totalRiskEstimated: round2(contracts * perContract.estimated),
    singleContractP1Only: rule === SIZING_RULE.RISK40 && contracts === RISK40_REDUCED_CONTRACTS,
    reasons: ok
      ? [rule === SIZING_RULE.RISK40 ? (contracts === RISK40_REDUCED_CONTRACTS ? "ENGINE7_RISK40_OVER_40_ONE_CONTRACT" : "ENGINE7_RISK40_WITHIN_40_THREE_CONTRACTS") : "ENGINE7_BUDGET_FLOOR_SIZED"]
      : ["ENGINE7_RISK_SUPPORTS_ZERO_CONTRACTS"],
  };
}
