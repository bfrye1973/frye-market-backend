// Engine 29 v3 — ES Active Move v3 memory store, SHADOW ONLY (issue #937).
//
// Its own small JSON file (shared generic helper v2StateFile.js: durable disk
// when mounted, atomic temp + rename). Missing / unreadable = no memory; the
// card then replays the session's finished bars (labelled `recovery`).
// Never reads the published Engine 29 output or the old Active Move file.

import { resolveV2StateFile, readV2StateFile, writeV2StateFile } from "../v2/v2StateFile.js";

export const ENGINE29_ACTIVE_MOVE_V3_FILE = resolveV2StateFile(
  "engine29-vnext-active-move-v3.json",
  process.env.ENGINE29_ACTIVE_MOVE_V3_FILE || null,
);

export function readEngine29ActiveMoveV3Memory(filePath = ENGINE29_ACTIVE_MOVE_V3_FILE) {
  return readV2StateFile(filePath);
}

export function writeEngine29ActiveMoveV3Memory(memory, filePath = ENGINE29_ACTIVE_MOVE_V3_FILE) {
  return writeV2StateFile(memory, filePath);
}

export default { ENGINE29_ACTIVE_MOVE_V3_FILE, readEngine29ActiveMoveV3Memory, writeEngine29ActiveMoveV3Memory };
