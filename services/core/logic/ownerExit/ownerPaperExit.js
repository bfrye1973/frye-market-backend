// Owner adjustment exit for an open Strategy 1 PAPER trade (owner request Dec 1, 2026).
//
// Lets the owner close part or all of an open PAPER trade at a price that
// ACTUALLY TRADED, clearly labeled as an owner adjustment (never a system fill).
// It reuses Engine 8's existing admin-protected lifecycle route
// (POST /api/trading/paper/execute-lifecycle). Engine 8 files are not changed.
//
// Honesty rules enforced here:
//   - PAPER only, Strategy 1 only, trade must be OPEN.
//   - Quantity <= remaining; a block can only exit once.
//   - The price must lie inside the high/low of the 1-minute bar at the
//     observed time (it really traded there), and the observed time must be
//     after entry and not in the future.
//   - The event is labeled OWNER_ADJUSTMENT in exitReason and lifecycleEventId.

export const STRATEGY_ID = "intraday_scalp@10m";
const TICK = 0.25;

const up = (v) => String(v ?? "").trim().toUpperCase();
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const isoMs = (v) => { const t = Date.parse(v ?? ""); return Number.isFinite(t) ? t : null; };

export function exitedBlocks(trade) {
  return new Set((trade?.events || [])
    .filter((e) => e?.blockId && (num(e.fillQuantity) > 0 || num(e.qtyClosed) > 0))
    .map((e) => String(e.blockId)));
}

export function planBlocks(trade) {
  return (trade?.openingPlan?.threeBlockManagement?.blocks || []).map((b, i) => ({
    blockId: b.blockId || `BLOCK_${i + 1}`,
    targetId: b.targetId || b.exitAtTargetId || `T${i + 1}`,
    contracts: Math.max(0, Math.floor(num(b.contracts) || 0)),
    afterExitAction: up(b.afterExitAction) || null,
  }));
}

/** Minute bar containing observedAtMs; bars: [{timeMs, high, low}] (timeMs = bar open). */
/** 50% profit-lock stop the lifecycle job will use once BLOCK_1 is out (preview only). */
export function previewLockStop({ direction, entryPrice, bars, entryMs, uptoMs }) {
  let best = 0;
  for (const b of bars || []) {
    if (entryMs != null && b.timeMs < entryMs) continue;
    if (uptoMs != null && b.timeMs > uptoMs) continue;
    best = Math.max(best, direction === "SHORT" ? entryPrice - b.low : b.high - entryPrice);
  }
  const lock = Math.max(0, best * 0.5);
  return direction === "SHORT"
    ? Math.ceil((entryPrice - lock) / TICK - 1e-9) * TICK
    : Math.floor((entryPrice + lock) / TICK + 1e-9) * TICK;
}

export function barAt(bars, observedAtMs) {
  return (bars || []).find((b) => observedAtMs >= b.timeMs && observedAtMs < b.timeMs + 60_000) || null;
}

/**
 * Pure validation + request builder. Returns { ok, errors[], request, summary }.
 * opts: { trade, blockId, quantity, price, observedAt, bars, nowMs, note }
 */
export function buildOwnerExit({ trade, blockId, quantity, price, observedAt, bars, nowMs = Date.now(), note = "" }) {
  const errors = [];
  if (!trade) return { ok: false, errors: ["TRADE_NOT_FOUND"] };
  if (up(trade.accountMode) !== "PAPER") errors.push("NOT_PAPER");
  if (String(trade.strategyId || "") !== STRATEGY_ID) errors.push("NOT_STRATEGY_1");
  if (up(trade.status) !== "OPEN") errors.push("TRADE_NOT_OPEN");

  const direction = up(trade.direction);
  const entryPrice = num(trade?.entry?.price);
  const entryMs = isoMs(trade?.entry?.time);
  const remaining = num(trade?.qty?.remainingQty);
  const qty = Math.floor(num(quantity) || 0);
  const px = num(price);
  const obsMs = isoMs(observedAt);

  if (!qty || qty <= 0) errors.push("INVALID_QUANTITY");
  if (remaining == null || qty > remaining) errors.push("QUANTITY_EXCEEDS_REMAINING");
  if (px == null || px <= 0 || Math.abs(px / TICK - Math.round(px / TICK)) > 1e-9) errors.push("PRICE_NOT_ON_TICK");

  const block = planBlocks(trade).find((b) => b.blockId === blockId) || null;
  if (blockId && !block) errors.push("UNKNOWN_BLOCK");
  if (block && exitedBlocks(trade).has(block.blockId)) errors.push("BLOCK_ALREADY_EXITED");
  if (block && qty !== block.contracts) errors.push("QUANTITY_MUST_MATCH_BLOCK");

  if (!blockId) errors.push("BLOCK_REQUIRED");
  if (observedAt && !/(Z|[+-]\d{2}:?\d{2})$/i.test(String(observedAt).trim())) errors.push("OBSERVED_AT_NEEDS_TIMEZONE");
  if (obsMs == null) errors.push("OBSERVED_AT_REQUIRED");
  else {
    if (entryMs != null && obsMs <= entryMs) errors.push("OBSERVED_BEFORE_ENTRY");
    if (obsMs > nowMs) errors.push("OBSERVED_IN_FUTURE");
    const bar = barAt(bars, obsMs);
    if (!bar) errors.push("NO_MINUTE_BAR_AT_OBSERVED_TIME");
    else if (px != null && (px > bar.high || px < bar.low)) errors.push("PRICE_DID_NOT_TRADE_AT_OBSERVED_TIME");
  }

  const remainingAfter = remaining != null ? remaining - qty : null;
  if (errors.length) return { ok: false, errors };

  const stamp = new Date(obsMs).toISOString().replace(/[-:]/g, "").slice(0, 13) + "Z";
  const id = trade.identity || {};
  const request = {
    action: remainingAfter === 0 ? "EXIT" : "REDUCE",
    lifecycleEventId: `OWNER_ADJUSTMENT_${block ? block.blockId : "MANUAL"}_EXIT_${stamp}`,
    tradeId: trade.tradeId,
    planId: id.planId ?? trade?.openingPlan?.planId ?? null,
    candidateId: id.candidateId ?? null,
    zoneId: id.zoneId ?? null,
    strategyId: trade.strategyId,
    symbol: trade.symbol,
    direction,
    setupType: trade.setupType ?? id.setupType ?? null,
    fillQuantity: qty,
    fillPrice: px,
    remainingQuantity: remainingAfter,
    targetId: block ? block.targetId : null,
    blockId: block ? block.blockId : null,
    managementAction: remainingAfter === 0 ? "CLOSE_REMAINDER" : (block?.afterExitAction || null),
    exitReason: "OWNER_ADJUSTMENT",
    stopReason: null,
  };
  const sign = direction === "SHORT" ? -1 : 1;
  const points = entryPrice != null ? Math.round((px - entryPrice) * sign * 100) / 100 : null;
  return {
    ok: true,
    errors: [],
    request,
    summary: {
      label: "OWNER ADJUSTMENT (not a system fill)",
      note: String(note || ""),
      observedAt: new Date(obsMs).toISOString(),
      quantity: qty,
      price: px,
      pointsPerContract: points,
      remainingAfter,
      lockStopPreview: block?.blockId === "BLOCK_1" && entryPrice != null
        ? previewLockStop({ direction, entryPrice, bars, entryMs, uptoMs: nowMs })
        : null,
    },
  };
}
