// Engine 29 v2 — ES Active Move memory store, SHADOW ONLY (issue #824).
//
// One small JSON file (shared helper v2StateFile.js: durable disk when
// mounted, atomic temp + rename). A missing or unreadable file reads as "no
// memory" (the card then recovers the start price from the bars and labels
// it). Never reads the published Engine 29 output.

import { resolveV2StateFile, readV2StateFile, writeV2StateFile } from "./v2StateFile.js";

export const ENGINE29_ACTIVE_MOVE_FILE = resolveV2StateFile(
  "engine29-vnext-active-move.json",
  process.env.ENGINE29_ACTIVE_MOVE_FILE || null,
);

export function readEngine29ActiveMoveMemory(filePath = ENGINE29_ACTIVE_MOVE_FILE) {
  return readV2StateFile(filePath);
}

export function writeEngine29ActiveMoveMemory(memory, filePath = ENGINE29_ACTIVE_MOVE_FILE) {
  return writeV2StateFile(memory, filePath);
}

export default { ENGINE29_ACTIVE_MOVE_FILE, readEngine29ActiveMoveMemory, writeEngine29ActiveMoveMemory };
