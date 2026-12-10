// services/core/logic/replay/esReplayFiles.js
// One place that knows how ES Replay snapshot files are stored.
//
// Storage (Engine 11 / Engine 14, Dec 10 2026):
//   <root>/<YYYY-MM-DD>/<HHMM>.json      older, plain JSON
//   <root>/<YYYY-MM-DD>/<HHMM>.json.gz   new and compressed days
//
// New snapshots also replace exact repeats with small references:
//   { "$replayRef": "root.engine25Context" }   same object as the top-level engine25Context
//   { "$replayRef": "engine10Journal" }         same object as this strategy's engine10Journal
// readEsReplaySnapshot() puts the full objects back, so every reader sees the
// same shape as before. Plain old files have no references and are unchanged.

import fs from "fs";
import path from "path";
import zlib from "zlib";

export const ES_SNAPSHOT_FILE_RE = /^(\d{4})\.json(\.gz)?$/;
export const REPLAY_REF_KEY = "$replayRef";

export function isEsSnapshotFileName(name) {
  return ES_SNAPSHOT_FILE_RE.test(String(name || ""));
}

export function esSnapshotTimeFromName(name) {
  const m = ES_SNAPSHOT_FILE_RE.exec(String(name || ""));
  return m ? m[1] : null;
}

// Sorted, unique HHMM values for one day (plain and compressed files).
export function listEsSnapshotTimes(dayDir) {
  let names;
  try {
    names = fs.readdirSync(dayDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const times = new Set();
  for (const entry of names) {
    if (!entry.isFile()) continue;
    const time = esSnapshotTimeFromName(entry.name);
    if (time) times.add(time);
  }
  return [...times].sort();
}

// Path of the stored file for one minute: plain first, then compressed.
// Returns the plain path when neither exists (callers treat it as missing).
export function resolveEsSnapshotFile(dayDir, timeHHMM) {
  const plain = path.join(dayDir, `${timeHHMM}.json`);
  if (fs.existsSync(plain)) return plain;
  const gz = `${plain}.gz`;
  if (fs.existsSync(gz)) return gz;
  return plain;
}

export function esSnapshotExists(dayDir, timeHHMM) {
  const plain = path.join(dayDir, `${timeHHMM}.json`);
  return fs.existsSync(plain) || fs.existsSync(`${plain}.gz`);
}

// Raw JSON bytes, decompressed when the file is .gz.
export function decodeEsSnapshotBytes(file, bytes) {
  return String(file).endsWith(".gz") ? zlib.gunzipSync(bytes) : bytes;
}

export function readEsSnapshotBytes(file) {
  return decodeEsSnapshotBytes(file, fs.readFileSync(file));
}

export async function readEsSnapshotBytesAsync(file) {
  return decodeEsSnapshotBytes(file, await fs.promises.readFile(file));
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRef(value, target) {
  return isPlainObject(value) && value[REPLAY_REF_KEY] === target && Object.keys(value).length === 1;
}

// Put shared objects back. Returns the same object (mutated) for speed.
export function hydrateEsReplaySnapshot(snapshot) {
  if (!isPlainObject(snapshot) || !isPlainObject(snapshot.strategies)) return snapshot;
  for (const strategy of Object.values(snapshot.strategies)) {
    if (!isPlainObject(strategy)) continue;
    if (isRef(strategy.engine25Context, "root.engine25Context")) {
      strategy.engine25Context = snapshot.engine25Context ?? null;
    }
    if (isRef(strategy.engine10Lifecycle, "engine10Journal")) {
      strategy.engine10Lifecycle = strategy.engine10Journal ?? null;
    }
  }
  return snapshot;
}

export function parseEsSnapshot(file, bytes) {
  return hydrateEsReplaySnapshot(JSON.parse(decodeEsSnapshotBytes(file, bytes).toString("utf8")));
}

// Full snapshot object, or null when missing or unreadable.
export function readEsReplaySnapshot(file) {
  try {
    return hydrateEsReplaySnapshot(JSON.parse(readEsSnapshotBytes(file).toString("utf8")));
  } catch {
    return null;
  }
}

export function readEsReplaySnapshotAt(dayDir, timeHHMM) {
  return readEsReplaySnapshot(resolveEsSnapshotFile(dayDir, timeHHMM));
}

// Replace exact repeats with references (inverse of hydrate). Does not mutate input.
export function dedupeEsReplaySnapshot(snapshot) {
  if (!isPlainObject(snapshot) || !isPlainObject(snapshot.strategies)) return snapshot;
  const rootE25 = snapshot.engine25Context;
  const rootE25Json = rootE25 === undefined ? null : JSON.stringify(rootE25);
  const strategies = {};
  for (const [id, strategy] of Object.entries(snapshot.strategies)) {
    if (!isPlainObject(strategy)) {
      strategies[id] = strategy;
      continue;
    }
    const next = { ...strategy };
    if (rootE25Json !== null && next.engine25Context !== undefined && next.engine25Context !== null &&
        JSON.stringify(next.engine25Context) === rootE25Json) {
      next.engine25Context = { [REPLAY_REF_KEY]: "root.engine25Context" };
    }
    if (next.engine10Lifecycle !== undefined && next.engine10Lifecycle !== null &&
        next.engine10Journal !== undefined &&
        JSON.stringify(next.engine10Lifecycle) === JSON.stringify(next.engine10Journal)) {
      next.engine10Lifecycle = { [REPLAY_REF_KEY]: "engine10Journal" };
    }
    strategies[id] = next;
  }
  return { ...snapshot, strategies };
}
