// Engine 28 Gear Coach — storage (RECORD ONLY — no trading effect).
// One JSON file on the persistent Render disk next to the What-If log (/var/data/replay/engine28/...).
// When the disk is missing (local runs) the OS temp dir is used. Atomic temp-file rename, mode 0600.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PERSISTENT_DIR = "/var/data/replay";
export const GEAR_COACH_FILE_NAME = "gear-coach-log.json";

export function gearCoachEnabled(env = process.env) {
  return ["1", "true", "yes", "on"].includes(String(env.ENGINE28_GEAR_COACH_ENABLED || "").trim().toLowerCase());
}

export function gearCoachDir(env = process.env) {
  const explicit = String(env.ENGINE28_GEAR_COACH_DIR || "").trim();
  if (explicit) return explicit;
  const base = fs.existsSync(PERSISTENT_DIR) ? PERSISTENT_DIR : os.tmpdir();
  return path.join(base, "engine28", "gear-coach");
}

export function gearCoachFile(env = process.env) {
  return path.join(gearCoachDir(env), GEAR_COACH_FILE_NAME);
}

/** { status: "OK" | "MISSING" | "CORRUPT", log } */
export function readGearCoachLog(file) {
  try {
    if (!fs.existsSync(file)) return { status: "MISSING", log: null };
    const log = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!log || typeof log !== "object" || typeof log.records !== "object") return { status: "CORRUPT", log: null };
    return { status: "OK", log };
  } catch {
    return { status: "CORRUPT", log: null };
  }
}

export function writeGearCoachLog(file, log) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(log, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
}
