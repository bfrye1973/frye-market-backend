// Engine 22 A1 scanner shadow (issue #449). SCANNER PROPOSAL / UNCONFIRMED.
// Reads closed OHLC bars only, finds wick pivots, lists every valid Elliott count for the
// latest swing sequence with targets and invalidation, and the rejected counts with the
// rule they broke. Research/display only: never creates permission, never executes,
// never picks a winner, never changes owner labels. Never throws.
import { findWickPivots, DEFAULT_PIVOT_RULE, timeAz } from "./pivots.js";
import { enumerateCounts } from "./enumerateCounts.js";

export const ENGINE22_SCANNER_SHADOW_SCHEMA = "engine22.scannerShadow.v1";
export const SCANNER_LABEL = "SCANNER PROPOSAL / UNCONFIRMED";
export const MAX_OUTPUT_PIVOTS = 20; // output carries only the most recent pivots

// Default confirmation rule per degree (5m bars). Configurable via `pivotRule`.
export const DEGREE_PIVOT_RULES = Object.freeze({
  micro: Object.freeze({ type: "BARS", left: 3, right: 3, minSwingPts: 20 }),
  submicro: Object.freeze({ type: "BARS", left: 3, right: 3, minSwingPts: 10 }),
});

const SAFETY = Object.freeze({ noExecution: true, noPermissionCreated: true, label: SCANNER_LABEL });

function unavailable(reason, degree) {
  return { schema: ENGINE22_SCANNER_SHADOW_SCHEMA, status: "UNAVAILABLE", reason, degree: degree ?? null, ...SAFETY };
}

// barSeconds: bar length in seconds (default 300). Never inferred from bar gaps.
export function buildEngine22ScannerShadowV1({ bars, evaluationTimeMs, degree = "submicro", pivotRule = null, barSeconds = 300 } = {}) {
  try {
    if (!Array.isArray(bars) || bars.length === 0) return unavailable("NO_BARS", degree);
    const now = Number(evaluationTimeMs);
    if (!Number.isFinite(now) || now <= 0) return unavailable("NO_EVALUATION_TIME", degree);
    const rule = { ...DEFAULT_PIVOT_RULE, ...(DEGREE_PIVOT_RULES[degree] || {}), ...(pivotRule || {}) };
    const read = findWickPivots({ bars, evaluationTimeMs: now, rule, barSeconds });
    const base = {
      schema: ENGINE22_SCANNER_SHADOW_SCHEMA, degree, evaluationTimeMs: now,
      evaluationTimeAz: timeAz(Math.floor(now / 1000)), convention: "WICK_EXTREMES_ALL_DEGREES",
      pivotRule: read.rule, barSeconds: read.barSeconds, closedBarCount: read.closedBarCount,
      pivotCountTotal: read.pivots.length,
      pivots: read.pivots.slice(-MAX_OUTPUT_PIVOTS).map(({ index: _i, ...p }) => p), afterLastPivot: read.afterLastPivot,
      noWinnerSelected: true, ownerApprovesLabels: true, ...SAFETY,
    };
    if (read.pivots.length < 3) return { ...base, status: "INSUFFICIENT_PIVOTS", validCounts: [], rejectedCounts: [] };
    const { validCounts, rejectedCounts } = enumerateCounts({ pivots: read.pivots, afterLastPivot: read.afterLastPivot });
    return { ...base, status: "OK", validCounts, rejectedCounts };
  } catch (err) {
    return unavailable(`SCANNER_ERROR: ${err?.message || String(err)}`, degree);
  }
}

export default buildEngine22ScannerShadowV1;
