// Engine 28 What-If Log — storage (SHADOW — not traded).
// One JSON file on the persistent Render disk, next to the other Engine 28 stores
// (/var/data/replay, e.g. the Watchdog alert ledger). Never the deploy folder: when the disk is
// missing (local runs) the OS temp dir is used. Atomic temp-file rename, mode 0600.
// No trading, order or journal authority.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PERSISTENT_DIR = "/var/data/replay";
export const WHAT_IF_FILE_NAME = "what-if-log.json";

export function whatIfEnabled(env = process.env) {
  return ["1", "true", "yes", "on"].includes(String(env.ENGINE28_WHAT_IF_LOG_ENABLED || "").trim().toLowerCase());
}

export function whatIfDir(env = process.env) {
  const explicit = String(env.ENGINE28_WHAT_IF_DIR || "").trim();
  if (explicit) return explicit;
  const base = fs.existsSync(PERSISTENT_DIR) ? PERSISTENT_DIR : os.tmpdir();
  return path.join(base, "engine28", "what-if");
}

export function whatIfFile(env = process.env) {
  return path.join(whatIfDir(env), WHAT_IF_FILE_NAME);
}

/** { status: "OK" | "MISSING" | "CORRUPT", log } */
export function readWhatIfLog(file) {
  try {
    if (!fs.existsSync(file)) return { status: "MISSING", log: null };
    const log = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!log || typeof log !== "object" || typeof log.trades !== "object") return { status: "CORRUPT", log: null };
    return { status: "OK", log };
  } catch {
    return { status: "CORRUPT", log: null };
  }
}

export function writeWhatIfLog(file, log) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(log, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
}
