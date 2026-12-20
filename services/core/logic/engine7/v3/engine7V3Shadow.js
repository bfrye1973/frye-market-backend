// services/core/logic/engine7/v3/engine7V3Shadow.js
//
// Engine 7 v3 SHADOW: runs the new Engine 7 next to the live v2 on the same inputs and
// records any difference. v2 still publishes engine7SizingPreview / engine7PositionSizing
// and decides every trade. Read-only: no orders, no permission, never throws.
// Off switch (no deploy needed): ENGINE7_V3_SHADOW_DISABLED=1.

import { buildEngine7SizingPreviewV3 } from "./buildEngine7Sizing.js";

const V3_ONLY = new Set(["implementation", "sizingRule", "sizingBasis", "plannedRisk40"]);
const V2_LEFTOVERS = new Set(["risk40"]); // #983 leftover, deliberately not carried by v3

export function engine7V3ShadowEnabled(env = process.env) {
  return String(env?.ENGINE7_V3_SHADOW_DISABLED || "") !== "1";
}

// Deliberate v3 changes (docs/engines/ENGINE7.md, #987): not reported as unexpected.
function isDeliberate(key, v2, v3) {
  // No ES $50 fallback: with no valid config/geometry, v2 shows 50, v3 shows null.
  if (key === "dollarsPerPoint" && v2?.[key] === 50 && v3?.[key] == null) return true;
  // Geometry outside Strategy 1 scope is not sized by v3 (no second sizing path).
  if (v3?.status === "PROPOSED_GEOMETRY_NOT_STRATEGY1") return true;
  return false;
}

function differingKeys(v2, v3) {
  const keys = new Set([...Object.keys(v2 || {}), ...Object.keys(v3 || {})]);
  const out = [];
  for (const k of keys) {
    if (V3_ONLY.has(k) || V2_LEFTOVERS.has(k)) continue;
    if (JSON.stringify(v2?.[k]) !== JSON.stringify(v3?.[k])) out.push(k);
  }
  return out.sort();
}

/**
 * @param {object} inputs  the exact inputs v2 received (minus engine3V8)
 * @param {object} v2Preview  the live v2 engine7SizingPreview
 */
export function buildEngine7V3Shadow({ inputs, v2Preview, env = process.env } = {}) {
  if (!engine7V3ShadowEnabled(env)) return null;
  try {
    const v3 = buildEngine7SizingPreviewV3(inputs || {});
    const all = differingKeys(v2Preview, v3);
    const differences = all.filter((k) => !isDeliberate(k, v2Preview, v3));
    const deliberateDifferences = all.filter((k) => isDeliberate(k, v2Preview, v3));
    const record = {
      implementation: "engine7.v3",
      mode: "SHADOW",
      decidesTrades: false,
      matchesLive: differences.length === 0,
      differences,
      deliberateDifferences,
      live: {
        status: v2Preview?.status ?? null,
        finalContracts: v2Preview?.finalContracts ?? null,
        estimatedTotalRiskDollars: v2Preview?.estimatedTotalRiskDollars ?? null,
      },
      v3: {
        status: v3.status,
        finalContracts: v3.finalContracts ?? null,
        estimatedTotalRiskDollars: v3.estimatedTotalRiskDollars ?? null,
        sizingRule: v3.sizingRule ?? null,
        plannedRisk40: v3.plannedRisk40 ?? null,
      },
      candidateId: v3.candidateId ?? null,
      snapshotTime: v3.snapshotTime ?? null,
    };
    if (!record.matchesLive) {
      console.log(
        JSON.stringify({
          event: "ENGINE7_V3_SHADOW_DIFF",
          candidateId: record.candidateId,
          differences,
          live: record.live,
          v3: record.v3,
        })
      );
    }
    return record;
  } catch (err) {
    return {
      implementation: "engine7.v3",
      mode: "SHADOW",
      decidesTrades: false,
      error: String(err?.message || err),
    };
  }
}
