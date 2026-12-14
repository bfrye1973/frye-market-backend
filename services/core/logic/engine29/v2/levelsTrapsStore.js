// Engine 29 v2 — Levels & Traps memory store, SHADOW ONLY (issue #828).
// Event log, pending breaks, active warnings, last processed 5m bar, contract.
// Same shared helper as the Active Move store (atomic, durable disk).

import { resolveV2StateFile, readV2StateFile, writeV2StateFile } from "./v2StateFile.js";

export const ENGINE29_LEVELS_TRAPS_FILE = resolveV2StateFile(
  "engine29-vnext-levels-traps.json",
  process.env.ENGINE29_LEVELS_TRAPS_FILE || null,
);

export function readEngine29LevelsTrapsMemory(filePath = ENGINE29_LEVELS_TRAPS_FILE) {
  return readV2StateFile(filePath);
}

export function writeEngine29LevelsTrapsMemory(memory, filePath = ENGINE29_LEVELS_TRAPS_FILE) {
  return writeV2StateFile(memory, filePath);
}

export default { ENGINE29_LEVELS_TRAPS_FILE, readEngine29LevelsTrapsMemory, writeEngine29LevelsTrapsMemory };
