// services/core/logic/strategy1/zoneRules/zoneRulesConfig.js
//
// Strategy 1 zone rules v1 (owner-locked Nov 30, 2026, issue #444).
// Source: claude/STRATEGY1_OWNER_TRADING_RULES.md §7 (and §2A / §2C).
//
// ONE place for every threshold, so Backtester (#435) can tune them.
//
// Switch: STRATEGY1_ZONE_RULES_V1=1 turns the rules on. Anything else (unset,
// "0", "NO") keeps the current fast-lane behavior unchanged. The owner must
// approve before the switch is turned on in any environment.

export const STRATEGY1_ZONE_RULES_VERSION = "strategy1.zoneRules.v1";
export const STRATEGY1_ZONE_RULES_ENV = "STRATEGY1_ZONE_RULES_V1";

export const DEFAULT_STRATEGY1_ZONE_RULES_CONFIG = Object.freeze({
  // --- Owner-accepted starting values (§7) ---------------------------------
  // Rule 4: minimum time in the zone before a SHORT (or a bottom-half LONG).
  zoneDwellMinutes: 20,
  // Rule 4: completed 10-minute bars inside the zone (20 min = 2 bars).
  minCompleted10mBarsInZone: 2,
  // Rule 6: Engine 4 relative-volume floor.
  minRelativeVolume: 1.0,
  // Rules 5, 6, 7: consecutive cycles a reaction / participation must hold.
  holdCycles: 2,
  // Rule 7: Engine 6 approves only inside the zone or within this many points.
  zoneProximityPts: 3,

  // --- Gatekeeper interpretation (flagged for owner / Backtester) ----------
  // Rule 1: price has "left the zone" once it is more than this many points
  // beyond an edge. Equal to the rule 7 proximity so an approval allowed at
  // "within 3 pts" is not reset by the same 3 pts. Re-entry (rule 2) needs
  // price back inside the zone itself (hysteresis).
  zoneExitTolerancePts: 3,
  // Rule 3: "near the midline". The owner's own A++ example on Nov 30 was the
  // 7320 pullback, 4.9 pts above the 7315.125 midline.
  midlineNearPts: 5,
  // §2C: minimum reward / risk to the next zone, when it can be computed from
  // existing geometry (entry = price, stop = 0.25% beyond the entry zone edge,
  // target = near edge of Engine 26A's target zone).
  minRewardRisk: 1.5,
  // §2C trend filter. "OBSERVE" publishes the trend context only;
  // "ENFORCE" blocks counter-trend approvals. Default OBSERVE because the
  // available trend sources disagree (see PR #444 report); owner decides.
  trendFilterMode: "OBSERVE",
  // Rule 6, how Engine 4 "confirms":
  //  "EXISTING_PLUS_FLOOR" (default, stricter): Engine 4's existing
  //    participation confirmation AND relative volume >= floor, held N cycles,
  //    same non-neutral direction as Engine 3.
  //  "INDEPENDENT_5M": Engine 4 confirms on its own read: relative volume >=
  //    floor held N cycles with its completed-5m price-progress direction equal
  //    to Engine 3's direction (no completed adverse participation). Owner
  //    decides which reading of "Engine 4 independent" is meant.
  engine4ConfirmationMode: "EXISTING_PLUS_FLOOR",

  // --- Technical (not trading rules) ---------------------------------------
  // A cycle is one scheduler snapshot (~3 min). Gaps longer than this restart
  // the hold counts; builds closer than minCycleSpacingSeconds do not count
  // as a new cycle (repeat builds of the same cycle).
  maxCycleGapMinutes: 10,
  minCycleSpacingSeconds: 60,
});

function toNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function isStrategy1ZoneRulesEnabled(env = process.env) {
  const raw = String(env?.[STRATEGY1_ZONE_RULES_ENV] ?? "")
    .trim()
    .toUpperCase();
  return ["1", "YES", "TRUE", "ON"].includes(raw);
}

// Merge overrides (for Backtester / tests) on top of the defaults. Unknown
// keys are ignored; numeric keys must be finite and >= 0.
export function resolveStrategy1ZoneRulesConfig(overrides = null) {
  const base = { ...DEFAULT_STRATEGY1_ZONE_RULES_CONFIG };
  if (!overrides || typeof overrides !== "object") return base;

  for (const key of Object.keys(base)) {
    if (!(key in overrides)) continue;
    if (key === "trendFilterMode") {
      const mode = String(overrides[key] || "").toUpperCase();
      if (["OBSERVE", "ENFORCE"].includes(mode)) base[key] = mode;
      continue;
    }
    if (key === "engine4ConfirmationMode") {
      const mode = String(overrides[key] || "").toUpperCase();
      if (["EXISTING_PLUS_FLOOR", "INDEPENDENT_5M"].includes(mode)) base[key] = mode;
      continue;
    }
    const n = toNum(overrides[key]);
    if (n !== null && n >= 0) base[key] = n;
  }

  return base;
}

export default DEFAULT_STRATEGY1_ZONE_RULES_CONFIG;
