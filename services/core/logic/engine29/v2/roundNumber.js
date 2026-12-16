// Engine 29 v2 — round 100-point levels (owner Dec 16 2026: "when price gets
// near the 100's like 7000, 7100, 7200 price hangs around a little and those
// are hard zones to break"). One rule for the Chart Reader's ROUND NUMBER fact
// (#928) and the ES Active Move NEGOTIATING box (#931). Pure, no data call.

export const ROUND_NUMBER_STEP = 100;
export const ROUND_NUMBER_NEAR_PTS = 15;

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const q4 = (x) => Math.round(x * 4) / 4;

/** Nearest 100-point level to `price` when it is within ROUND_NUMBER_NEAR_PTS, else null. */
export function nearestRoundNumber(price) {
  const p = Number(price);
  if (!Number.isFinite(p)) return null;
  const level = Math.round(p / ROUND_NUMBER_STEP) * ROUND_NUMBER_STEP;
  const dist = q4(p - level);
  if (Math.abs(dist) > ROUND_NUMBER_NEAR_PTS) return null;
  return { level, dist };
}

/**
 * The 100-point level that matters for a box: one inside [low, high] (the one
 * nearest `close` when there are several), else one within
 * ROUND_NUMBER_NEAR_PTS of `close`. Null when there is none.
 */
export function roundNumberForBox({ high, low, close }) {
  const inside = [];
  if (fin(high) && fin(low) && high >= low) {
    for (let l = Math.ceil(low / ROUND_NUMBER_STEP) * ROUND_NUMBER_STEP; l <= high; l += ROUND_NUMBER_STEP) inside.push(l);
  }
  if (inside.length) {
    const level = fin(close) ? inside.reduce((a, b) => (Math.abs(b - close) < Math.abs(a - close) ? b : a)) : inside[0];
    return { level, inBox: true, distFromClose: fin(close) ? q4(close - level) : null };
  }
  const near = nearestRoundNumber(close);
  return near ? { level: near.level, inBox: false, distFromClose: near.dist } : null;
}
