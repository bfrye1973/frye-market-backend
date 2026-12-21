// services/core/logic/strategy1/strategy1Stop.js
//
// THE Strategy 1 protective stop — one rule, one place (owner Dec 21 2026 11:29-11:33).
// Stop = 11 points past the FAR drawn edge of the entry zone (below the zone low for LONG,
// above the zone high for SHORT), rounded outward to the tick. Six months of pokes outside
// the owner's zones: 11 pts survives ~90%. Replaces the 0.25%-past-the-edge rule (Nov 28 #428,
// ~18 pts at ES 7,200), which pushed almost every trade to 1 contract under the 40-point rule.
//
// Used by Engine 26B (planned geometry) and Engine 3 v8 (stop shown with every GO), so the
// two can never disagree. A backtest that wants to compare another distance passes
// pointsPastEdge itself; the live path always uses the default.

export const STRATEGY1_STOP_POINTS_PAST_EDGE = 11;
export const STRATEGY1_TICK = 0.25;
export const STRATEGY1_STOP_RULE = "FAR_EDGE_PLUS_11_POINTS";

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * side: "LONG" | "SHORT"; zone: {low, high} (or lo/hi).
 * Returns the stop price, or null when the side or zone is unusable.
 */
export function strategy1StopPrice(side, zone, { pointsPastEdge = STRATEGY1_STOP_POINTS_PAST_EDGE, tick = STRATEGY1_TICK } = {}) {
  const s = String(side || "").trim().toUpperCase();
  const lo = num(zone?.low ?? zone?.lo), hi = num(zone?.high ?? zone?.hi);
  const pts = num(pointsPastEdge), t = num(tick);
  if (!(s === "LONG" || s === "SHORT") || lo === null || hi === null || pts === null || pts <= 0 || t === null || t <= 0) return null;
  const edge = s === "LONG" ? Math.min(lo, hi) : Math.max(lo, hi);
  const dist = Math.max(pts, t); // never closer than one tick
  const ticks = (s === "LONG" ? edge - dist : edge + dist) / t;
  // Round outward so the distance is never smaller than the rule.
  const rounded = s === "LONG" ? Math.floor(ticks + 1e-9) * t : Math.ceil(ticks - 1e-9) * t;
  return Number(rounded.toFixed(2));
}
