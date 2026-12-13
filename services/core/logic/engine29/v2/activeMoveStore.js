// Engine 29 v2 — ES Active Move memory store, SHADOW ONLY (issue #824).
//
// One small JSON file beside the other durable Engine 29 state on /var/data
// (falls back to services/core/data when the durable disk is not mounted, e.g.
// local runs). Atomic write: temp file + rename. A missing or unreadable file
// reads as "no memory" (the card then recovers the start price from the bars
// and labels it). Never reads the published Engine 29 output.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PERSISTENT_DIR = "/var/data/replay";

export const ENGINE29_ACTIVE_MOVE_FILE =
  process.env.ENGINE29_ACTIVE_MOVE_FILE ||
  (fs.existsSync(PERSISTENT_DIR)
    ? path.join(PERSISTENT_DIR, "engine29-vnext-active-move.json")
    : path.resolve(__dirname, "../../../data/engine29-vnext-active-move.json"));

export function readEngine29ActiveMoveMemory(filePath = ENGINE29_ACTIVE_MOVE_FILE) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

export function writeEngine29ActiveMoveMemory(memory, filePath = ENGINE29_ACTIVE_MOVE_FILE) {
  if (!memory) return null;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, `${JSON.stringify(memory)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
  return filePath;
}

export default { ENGINE29_ACTIVE_MOVE_FILE, readEngine29ActiveMoveMemory, writeEngine29ActiveMoveMemory };
