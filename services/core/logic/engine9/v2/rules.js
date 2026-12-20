// Engine 9 v2 — owner rule constants (docs/engines/ENGINE9.md). One place, nothing else.
// Changing a value here changes trading: owner approval + rule sheet first.

export const ES_TICK = 0.25;

// R1 / R13: contracts per plan and what each block does. Engine 7 decides the count (3 / 2 / 1);
// Engine 9 never sizes.
export const SUPPORTED_CONTRACT_COUNTS = Object.freeze([1, 2, 3]);

// R4: before P1, breakeven once the best open profit reaches this share of entry -> P1.
// Off switch (no deploy): ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1 (Dec 5).
export const HALFWAY_BREAKEVEN_FRACTION = 0.5;

// R5: after C1 exits at P1, the stop locks this share of the best open profit since entry.
// 30% test reverted Dec 9.
export const PROFIT_LOCK_FRACTION = 0.5;

// R10: after P1, a MOVE STOP alert each time the lock tightens by at least this many points.
export const MOVE_STOP_ALERT_MIN_POINTS = 2;

// Pending owner decisions (ENGINE9.md D1, D2, D4). Recommended defaults; env can override until
// Brian decides, then the decided value is written here and the override removed.
export const POLICY_DEFAULTS = Object.freeze({
  // D1: one 1m bar touches the stop and a target, order unknown.
  //   STOP_FIRST (recommended): exit at the stop, labelled AMBIGUOUS_STOP_FIRST_ASSUMED.
  //   HOLD: stop managing that trade on that bar and alert (v1 behaviour, without freezing others).
  ambiguousBar: "STOP_FIRST",
  // D2: 1m bars missing inside an open trade.
  //   CONTINUE (recommended): record the gap as unknown, alert, keep enforcing the stored stop on later bars.
  //   HOLD: record, alert, process no later bars until reviewed.
  coverageGap: "CONTINUE",
});

export function readPolicy(env = process.env) {
  const ambiguous = String(env.ENGINE9_V2_AMBIGUOUS_BAR_POLICY || POLICY_DEFAULTS.ambiguousBar).toUpperCase();
  const gap = String(env.ENGINE9_V2_COVERAGE_GAP_POLICY || POLICY_DEFAULTS.coverageGap).toUpperCase();
  return {
    ambiguousBar: ambiguous === "HOLD" ? "HOLD" : "STOP_FIRST",
    coverageGap: gap === "HOLD" ? "HOLD" : "CONTINUE",
    halfwayBreakevenEnabled: String(env.ENGINE9_HALFWAY_BREAKEVEN_DISABLED || "") !== "1",
  };
}

// Rounding toward entry, so the lock is never more than 50% (same math as v1 profitLock.js).
export function roundTowardEntry(direction, price) {
  return direction === "SHORT"
    ? Number((Math.ceil(price / ES_TICK - 1e-9) * ES_TICK).toFixed(2))
    : Number((Math.floor(price / ES_TICK + 1e-9) * ES_TICK).toFixed(2));
}

export const sign = (direction) => (direction === "SHORT" ? -1 : 1);

// The tighter (more protective) of two stops. null = no stop.
export function tighterStop(direction, a, b) {
  if (a == null) return b ?? null;
  if (b == null) return a;
  return direction === "SHORT" ? Math.min(a, b) : Math.max(a, b);
}
