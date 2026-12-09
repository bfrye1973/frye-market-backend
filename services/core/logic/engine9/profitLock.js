// Engine 9 management rule after P1 (contracts 2/3).
// Owner decision (Dec 9, 2026; replaces the Nov 28 "lock 50% right away"):
//   after contract 1 exits at P1, the stop on the remaining contracts stays at
//   BREAKEVEN until price has gone HALFWAY from P1 to P2; from then on it locks 30%
//   of the best open profit reached since entry, never worse than breakeven.
// Replay of the 4 paper trades that reached P1 (Nov 30-Dec 7): +$1,060 vs the old rule.
// A bar's extreme only moves the stop from the NEXT bar on (no same-bar lookahead).
export const PROFIT_LOCK_FRACTION = 0.3;
export const PROFIT_LOCK_START_FRACTION_P1_TO_P2 = 0.5;
const ES_TICK = 0.25;

export function favorablePoints({ direction, entryPrice, bar }) {
  return direction === "SHORT"
    ? entryPrice - bar.low
    : bar.high - entryPrice;
}

// Points from entry where trailing starts: P1 distance + half of P1->P2 (null if unknown).
export function profitLockStartPoints({ entryPrice, target1Price, target2Price }) {
  const e = Number(entryPrice), t1 = Number(target1Price), t2 = Number(target2Price);
  if (target1Price == null || target2Price == null || !Number.isFinite(e) || !Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.abs(t1 - e) + Math.abs(t2 - t1) * PROFIT_LOCK_START_FRACTION_P1_TO_P2;
}

export function profitLockStop({ direction, entryPrice, bestFavorablePoints, target1Price = null, target2Price = null }) {
  const best = Number(bestFavorablePoints) || 0;
  const start = profitLockStartPoints({ entryPrice, target1Price, target2Price });
  // Before halfway P1->P2: breakeven. (Targets unknown: trail from the start.)
  if (start !== null && best < start) return Number(Number(entryPrice).toFixed(2));
  const lock = Math.max(0, best * PROFIT_LOCK_FRACTION);
  // Round toward entry so the lock is never larger than 30%.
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


// Owner rule (Dec 5, 2026; level changed Dec 9): before P1, once price has gone at least HALFWAY
// from the entry to P1 (Target 1), the stop on ALL open contracts moves to the entry zone midline. Same timing
// as the profit lock: a closed 1m bar's extreme moves the stop from the NEXT bar on.
// Never loosens a stop. Case: Dec 4 02:02 LONG 7344.75, P1 ~7411, high 7395.75, then
// stopped at 7306.75 on Dec 5 (-38 x 3) instead of breakeven.
// Off switch (no deploy needed): ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1.
export const HALFWAY_BREAKEVEN_FRACTION = 0.5;

export function halfwayBreakevenEnabled(env = process.env) {
  return String(env.ENGINE9_HALFWAY_BREAKEVEN_DISABLED || "") !== "1";
}

export function halfwayBreakevenReached({ direction, entryPrice, target1Price, bestFavorablePoints }) {
  const entry = Number(entryPrice);
  const t1 = Number(target1Price);
  if (!Number.isFinite(entry) || !Number.isFinite(t1)) return false;
  // P1 must be on the profit side (bad plan data never arms breakeven).
  if (direction === "LONG" && !(t1 > entry)) return false;
  if (direction === "SHORT" && !(t1 < entry)) return false;
  const distance = Math.abs(t1 - entry);
  if (!(distance > 0)) return false;
  return (Number(bestFavorablePoints) || 0) >= distance * HALFWAY_BREAKEVEN_FRACTION;
}

// The stop before P1 (owner rule Dec 9, 2026, replaces breakeven): once halfway to P1 was
// reached, the stop on all contracts moves to the ENTRY ZONE MIDLINE (the planned entry).
// If the fill was on the far side of the midline (midline would be tighter than the
// entry), breakeven is used instead. Never looser than the official stop.
// Case: Dec 9 LONG filled 7227 (market) vs midline 7206; halfway moved the stop to 7227,
// owner wants 7206.
export function preTarget1Stop({ direction, entryPrice, officialStopPrice, target1Price, bestFavorablePoints, entryZoneMidline = null, alreadyArmed = false, env = process.env }) {
  const official = Number(officialStopPrice);
  if (!halfwayBreakevenEnabled(env)) return official;
  if (!alreadyArmed && !halfwayBreakevenReached({ direction, entryPrice, target1Price, bestFavorablePoints })) return official;
  const entry = Number(entryPrice);
  const mid = entryZoneMidline === null || entryZoneMidline === undefined || entryZoneMidline === "" ? NaN : Number(entryZoneMidline);
  // Looser of midline and breakeven (a midline beyond the entry would be tighter than breakeven).
  let level = entry;
  if (Number.isFinite(mid)) level = direction === "SHORT" ? Math.max(mid, entry) : Math.min(mid, entry);
  const tighter = direction === "SHORT" ? level < official : level > official;
  return tighter ? level : official;
}
