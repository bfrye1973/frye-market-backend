// services/core/logic/engine7/v3/strategy1ActualEntry.js
//
// Engine 7 — the one call Engine 8 makes at the fill (rule sheet docs/engines/ENGINE7.md §3, #987).
// Engine 7 owns the rule (RISK40) and the instrument config (MES $5/pt); the caller only supplies
// the trade: direction, the real entry (market fill or limit price) and the official stop.
// Pure: no env reads, no I/O.

import { ES_PAPER_RISK_CONFIG } from "../../../config/paperRiskConfig.js";
import { sizeStrategy1Trade, SIZING_RULE, SIZING_BASIS } from "./sizingRules.js";

export function sizeStrategy1ActualEntry({ direction, entryPrice, stopPrice } = {}) {
  return sizeStrategy1Trade({
    direction,
    entryPrice,
    stopPrice,
    riskConfig: ES_PAPER_RISK_CONFIG,
    rule: SIZING_RULE.RISK40,
    basis: SIZING_BASIS.ACTUAL,
  });
}
