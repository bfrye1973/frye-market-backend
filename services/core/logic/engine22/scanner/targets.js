// Engine 22 scanner: Fibonacci targets. Every price is rounded to the ES tick (0.25).
export const tick = x => Math.round(x * 4) / 4;

// Project from `from` by length * ratio in direction dir (+1 up, -1 down).
export function projections({ from, length, ratios, dir, basis, invalidation = null }) {
  return ratios.map(ratio => {
    const price = tick(from + dir * length * ratio);
    const t = { ratio, label: ratio.toFixed(3), price, basis };
    if (invalidation && Number.isFinite(invalidation.price)) {
      const past = invalidation.side === "BELOW" ? price < invalidation.price : price > invalidation.price;
      if (past) t.beyondInvalidation = true;
    }
    return t;
  });
}

export const RATIOS = Object.freeze({
  W3_FROM_W2: [1, 1.618, 2.618],
  W4_RETRACE_W3: [0.236, 0.382, 0.5],
  W5_FROM_W4: [0.618, 1, 1.618],
  ZIGZAG_C: [0.618, 1, 1.618],
  REGULAR_FLAT_C: [1, 1.272, 1.618],
  EXPANDED_FLAT_C: [1, 1.272, 1.618, 2],
  RETRACE_COMPLETE: [0.382, 0.5, 0.618],
});
