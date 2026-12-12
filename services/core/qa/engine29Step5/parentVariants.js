// Engine 29 Step 5 (SHADOW): alternative "end of the 30m Parent move" rules.
// Each variant runs the canonical parent (resolveDirectionalMoveParent) and may
// END a persisting move earlier with one extra rule. Completed 30m bars only.
// Never changes the live Parent; research / shadow logging only (feeds D3).

export const PARENT_VARIANTS = [
  { id: "V0_CURRENT", label: "Live rule: give back >= the activation threshold %" },
  { id: "V1_HALF_THRESHOLD", label: "Give back >= half the activation threshold %", halfThreshold: true },
  { id: "V2_HALF_MOVE", label: "Give back >= 50% of the move (start to extreme)", moveFraction: 0.5 },
  { id: "V3_THREE_BAR_BREAK", label: "30m close beyond the 3 prior bars' low (up) / high (down)", barBreak: 3 },
];

function startCloseOf(parent) {
  const c = Number(parent?.latestCloseAtEstablish);
  return Number.isFinite(c) ? c : null;
}

export function stepParentVariant(variant, { candidate, prior, bars, resolveParent }) {
  const next = resolveParent({ candidate, priorParent: prior, now: (candidate?.latestTime ?? 0) * 1000 });
  // remember where each move started (the activation window's anchor close)
  if (next.active && (!prior?.active || prior.direction !== next.direction)) {
    const ret = Number(candidate?.returnPct);
    next.latestCloseAtEstablish = Number.isFinite(ret) ? next.latestClose / (1 + ret / 100) : next.latestClose;
  } else if (next.active && prior) {
    next.latestCloseAtEstablish = prior.latestCloseAtEstablish;
  }
  if (!next.active || next.reason !== "PARENT_PERSISTED_THROUGH_COMPLETED_30M_PAUSE") return next;

  const up = next.direction === "UP";
  const close = Number(next.latestClose);
  const extreme = Number(next.extremeClose);
  let end = false;
  if (variant.halfThreshold) {
    const thr = Number(next.invalidationThresholdPct);
    end = Number.isFinite(thr) && thr > 0 && Number(next.invalidationRetracementPct) >= thr / 2;
  } else if (variant.moveFraction) {
    const start = startCloseOf(next);
    const move = Number.isFinite(start) ? Math.abs(extreme - start) : NaN;
    end = Number.isFinite(move) && move > 0 && Math.abs(extreme - close) >= variant.moveFraction * move;
  } else if (variant.barBreak) {
    const prev = bars.slice(-(variant.barBreak + 1), -1);
    if (prev.length === variant.barBreak) {
      end = up ? close < Math.min(...prev.map((b) => b.low)) : close > Math.max(...prev.map((b) => b.high));
    }
  }
  if (!end) return next;
  return { ...next, active: false, direction: "FLAT", priorDirection: next.direction, endReason: `${variant.id}_END` };
}
