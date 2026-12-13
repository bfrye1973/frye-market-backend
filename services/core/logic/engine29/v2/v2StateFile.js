// Engine 29 v2 — one small JSON state file per v2 card, SHADOW ONLY.
//
// Shared by the v2 card memories (ES Active Move #824, Levels & Traps #828).
// The file sits beside the other durable Engine 29 state on /var/data (falls
// back to services/core/data when the durable disk is not mounted, e.g. local
// runs). Atomic write: temp file + rename. A missing or unreadable file reads
// as "no memory". Never reads the published Engine 29 output.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PERSISTENT_DIR = "/var/data/replay";

export function resolveV2StateFile(fileName, envOverride = null) {
  if (envOverride) return envOverride;
  return fs.existsSync(PERSISTENT_DIR)
    ? path.join(PERSISTENT_DIR, fileName)
    : path.resolve(__dirname, "../../../data", fileName);
}

export function readV2StateFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

export function writeV2StateFile(value, filePath) {
  if (!value) return null;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
  return filePath;
}

export default { resolveV2StateFile, readV2StateFile, writeV2StateFile };
