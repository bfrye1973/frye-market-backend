// Engine 6 + Engine 8 GO limit backup (owner Dec 8 2026 17:18 AZ, via the Engine 3 Lead; design #645 comment 7529598657).
//
// Flag: ENGINE6_GO_LIMIT_BACKUP_ENABLED (default OFF). OFF = nothing in this folder runs from the cycle; Engine 6, the
// Engine 8 adapter, the auto-entry bridge and the executor behave exactly as on main.
//
// Engine 3 v7 stable GO (#696) publishes go {active, side, entryArea, limitPrice, priceVsEntryArea, endReason, ...}.
//   INSIDE            -> the existing MARKET path, unchanged.
//   BEYOND_FAVORABLE  -> Engine 6 may publish RETEST_LIMIT_ALLOW at go.limitPrice; Engine 8 keeps a WORKING limit order.
//   BEYOND_AGAINST    -> no entry.
//   go.active false   -> Engine 6 publishes a cancel with go.endReason.
// PAPER only. Ironbeam (#629) mirrors only a real PAPER fill, never a working order.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ZONE_BUFFER_PCT_OF_WIDTH, ZONE_BUFFER_MIN_POINTS } from "../engine3/v7/zoneBuffer.js";

export const GO_LIMIT_FLAG = "ENGINE6_GO_LIMIT_BACKUP_ENABLED";
export const GO_LIMIT_VERSION = "engine6.goLimitBackup.v1";
export const ENTRY_TYPE_RETEST_LIMIT = "RETEST_LIMIT";

/** ON only for an explicit 1/true/yes/on. Anything else (missing, typo) = OFF. */
export function goLimitEnabled(env = process.env) {
  try {
    return ["1", "TRUE", "YES", "ON"].includes(String(env?.[GO_LIMIT_FLAG] ?? "").trim().toUpperCase());
  } catch {
    return false;
  }
}

// Every value in one place. OWNER_LOCKED = the owner said it; PRE_REGISTERED = chosen before any replay, may be tuned.
export const GO_LIMIT_CONFIG = Object.freeze({
  bufferPctOfWidth: ZONE_BUFFER_PCT_OF_WIDTH, // OWNER_LOCKED §8 (15%, owner Dec 10; was 20% Dec 8), shared with Engine 3 / 26
  bufferMinPoints: ZONE_BUFFER_MIN_POINTS,    // OWNER_LOCKED Dec 2 (min 2 pts)
  pullbackFadeFrac: 0.7,       // Backtester #648 "70% lenient": FADING = pullback avg relVol <= 70% of the leg avg ...
  pullbackMinSessions: 3,      // ... and no pullback bar above the leg avg; fewer than 3 prior sessions = UNKNOWN
  blockOnlyRisingVolume: true, // OWNER (Dec 6 / #648): block only on RISING; UNKNOWN is allowed
  goRecordMaxAgeMs: 3 * 60 * 1000, // PRE_REGISTERED: the v7 record must be from this cycle (same as the v7 live gate)
  fillBarMs: 60 * 1000,        // fills are read on COMPLETED 1m bars only
  probeWindowMs: 15 * 60 * 1000, // bars route fast probe covers 15 min; a longer gap reads a wider window
  historyKeep: 200,            // orders kept in the store (one-per-visit memory + review)
  fillConfirmMaxMs: 5 * 60 * 1000, // PRE_REGISTERED: a detected fill the executor has not confirmed in 5 min stops retrying
});

// Live-gate blockers that the retest path replaces (price has left the zone + buffer in the trade's favour; the
// retest only needs Engine 4 "not opposite"). Every other blocker (health, stale, Engine 26 candidate / zone,
// lane, invalidation, target path, Engine 4 opposite) still stops a retest limit.
export const RETEST_OVERRIDABLE_BLOCKERS = Object.freeze([
  "ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND",
  "ENGINE4_V8_NOT_CONFIRMED",
  "ENGINE4_V7_LIVE_NOT_CONFIRMED",
  "ENGINE4_V8_VISIT_NOT_V7_VISIT",
]);

const PERSISTENT_DIR = "/var/data/replay";

/** Working-order store folder: ENGINE6_GO_LIMIT_DIR, else next to the Engine 8 PAPER files on the Render disk. */
export function goLimitDir(env = process.env) {
  const explicit = String(env?.ENGINE6_GO_LIMIT_DIR || "").trim();
  if (explicit) return explicit;
  const paper = String(env?.ENGINE8_PAPER_DATA_DIR || "").trim();
  if (paper) return path.join(path.resolve(paper), "go-limit");
  const base = fs.existsSync(PERSISTENT_DIR) ? path.join(PERSISTENT_DIR, "engine8-paper") : path.join(os.tmpdir(), "engine8-paper");
  return path.join(base, "go-limit");
}

export function goLimitFile(env = process.env) {
  return path.join(goLimitDir(env), "working-orders.json");
}
