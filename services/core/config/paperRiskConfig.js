// services/core/config/paperRiskConfig.js
//
// Paper-only risk configuration for Strategy 1.
//
// The owner trades the Micro E-mini S&P 500 (MES):
// $5 per point, $1.25 per 0.25 tick, 1/10 the size of ES.
// MES moves tick for tick with ES, so ES price data, zones and
// geometry are unchanged; only the dollar value per point differs.
//
// The export name ES_PAPER_RISK_CONFIG is kept so existing imports
// keep working. Strategy identity (symbol "ES") is unchanged.
//
// Sizing rule (owner, docs/engines/ENGINE7.md): max loss $200 per contract = 40 pts x $5.
// <= 40.00 pts from the real entry -> 3 contracts; > 40.00 -> 1 contract, P1 only.
// The old $1,000 budget from the ES days is removed (owner Dec 20 2026).
//
// This file contains configuration only.
// It does not calculate sizing and does not create permission or execution.

export const ES_PAPER_RISK_CONFIG = Object.freeze({
  instrument: "MES",

  // MES contract value: $5 per index point.
  dollarsPerPoint: 5,

  // Never round up to force a trade.
  minimumContracts: 1,

  // Strategy 1: 3 contracts (C1 -> P1 target-zone edge, C2 -> P2 and
  // C3 -> P3 at the target-zone midline), or 1 contract (P1 only).
  maximumContracts: 3,

  // Estimated entry and exit slippage.
  estimatedSlippagePointsPerSide: 0.25,

  // Estimated round-trip commission and fees for one MES contract.
  commissionDollarsPerContractRoundTrip: 1.5,

  paperOnly: true,
});

export default ES_PAPER_RISK_CONFIG;
