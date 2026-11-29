// Engine 9 management rule: 50% profit lock on contracts 2/3.
// Owner decision (Nov 28, 2026): after contract 1 (BLOCK_1) exits, the stop
// on the remaining contracts locks 50% of the best open profit reached since
// entry, never worse than breakeven. Backstop until the Engine 25/29
// reversal-exit engine is proven. A bar's extreme only moves the stop from the
// NEXT bar on (no same-bar lookahead).
export const PROFIT_LOCK_FRACTION = 0.5;
const ES_TICK = 0.25;

export function favorablePoints({ direction, entryPrice, bar }) {
  return direction === "SHORT"
    ? entryPrice - bar.low
    : bar.high - entryPrice;
}

export function profitLockStop({ direction, entryPrice, bestFavorablePoints }) {
  const lock = Math.max(0, (bestFavorablePoints || 0) * PROFIT_LOCK_FRACTION);
  // Round toward entry so the lock is never larger than 50%.
  if (direction === "SHORT") {
    return Number((Math.ceil((entryPrice - lock) / ES_TICK - 1e-9) * ES_TICK).toFixed(2));
  }
  return Number((Math.floor((entryPrice + lock) / ES_TICK + 1e-9) * ES_TICK).toFixed(2));
}

export function stopLabels(effectiveStop, entryPrice) {
  if (effectiveStop === entryPrice) {
    return { lifecycleEventId: "AUTO_BREAKEVEN_STOP_EXIT", stopReason: "BREAKEVEN_STOP" };
  }
  return { lifecycleEventId: "AUTO_INITIAL_STOP_EXIT", stopReason: "PROTECTIVE_STOP" };
}

export function lockedStopLabels(effectiveStop, entryPrice, lockArmed) {
  if (lockArmed && effectiveStop !== entryPrice) {
    return { lifecycleEventId: "AUTO_PROFIT_LOCK_STOP_EXIT", stopReason: "PROFIT_LOCK_STOP" };
  }
  if (lockArmed) {
    return { lifecycleEventId: "AUTO_BREAKEVEN_STOP_EXIT", stopReason: "BREAKEVEN_STOP" };
  }
  return stopLabels(effectiveStop, entryPrice);
}

