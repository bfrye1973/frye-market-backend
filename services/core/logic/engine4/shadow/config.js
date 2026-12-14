// Engine 4 shadow: "who is taking over" read (owner Dec 14 2026). SHADOW ONLY.
// Rulebook: docs/engines/ENGINE4.md, section "Shadow GO (who is taking over)".
// Logs what Engine 4 WOULD say; nothing reads it for permission, no trading change.

export const ENGINE4_SHADOW_SCHEMA = "engine4.shadowControl.v1";

export const ENGINE4_SHADOW_CONFIG = Object.freeze({
  // Market control votes. A vote is BUYERS at >= buyersAt, SELLERS at <= sellersAt, else no vote.
  buyersAt: 55,
  sellersAt: 45,
  votesNeeded: 2, // of 3: breadth 1h, stock volume 1h, health + ES meter (one vote, only when both agree)
  // Freshness (ms). Older = UNKNOWN, never a vote.
  healthMaxAgeMs: 75 * 60_000, // cockpit health = Engine 25 composite, rebuilt by the hourly Core refresh
  meterMaxAgeMs: 20 * 60_000,
  volumeTurnMaxAgeMs: 20 * 60_000,
  engine29MaxAgeMs: 15 * 60_000,
  // A trigger counts for this long after it happened (Engine 25 burst candle / Engine 29 first publish).
  triggerWindowMs: 30 * 60_000,
  // Engine 22 map: GO is refused when the map points the other way. UNKNOWN map does not block (logged).
  mapBlocksAgainst: true,
  // Engine 29 trap levels that count as a trigger.
  engine29TrapLevels: Object.freeze(["ZONE_MIDLINE", "ZONE_EDGE"]),
  // The shadow keeps its own visit per zone: Engine 26's visitId can switch between two ids for one zone (seen Dec 11).
  // A visit ends when price is out of the zone longer than this, or the zone changes.
  visitGapMs: 10 * 60_000,
  // One log line per 5m bucket per visit, plus a line on every GO / flip / visit end.
  logBucketMs: 5 * 60_000,
});

export const ENGINE4_SHADOW_GUARANTEES = Object.freeze({
  shadowOnly: true,
  evidenceOnly: true,
  noVote: true,
  noTradingAuthority: true,
});

/** Switch, default OFF: ENGINE4_SHADOW_ENABLED=yes|true|on|1. */
export function engine4ShadowEnabled(env = process.env) {
  return ["yes", "true", "on", "1"].includes(String(env?.ENGINE4_SHADOW_ENABLED ?? "").trim().toLowerCase());
}
