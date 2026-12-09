// Engine 8 GO limit working-order store: one JSON file on the persistent disk (goLimitFile()).
// Atomic temp-file rename, mode 0600. A missing file = empty store. An unreadable file is never overwritten:
// the cycle places nothing new while it is unreadable, and (owner rule: Engine 8 never stops an approved trade on
// its own bad file) the market path is NOT blocked by it.
// Overlapping runs (Sentinel #704): every cycle holds an exclusive lock file for its whole run, and every write is
// a compare-and-swap on `version`, so a run that started from an older state can never overwrite a newer one
// (e.g. FILLED back to FILL_PENDING).
import fs from "node:fs";
import path from "node:path";
import { goLimitFile } from "./goLimitConfig.js";
import { emptyStore, WORKING_ORDER_SCHEMA } from "./workingOrder.js";

export const STORE_LOCK_STALE_MS = 2 * 60 * 1000; // a lock older than this is from a crashed run

const versionOf = (s) => (Number.isInteger(s?.version) && s.version >= 0 ? s.version : 0);

/** { status: "OK" | "MISSING" | "CORRUPT", store, version } */
export function readWorkingOrderStore(file = goLimitFile()) {
  try {
    if (!fs.existsSync(file)) return { status: "MISSING", store: emptyStore(), version: 0 };
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!v || typeof v !== "object" || v.schema !== WORKING_ORDER_SCHEMA || !v.orders || typeof v.orders !== "object") return { status: "CORRUPT", store: null, version: null };
    return { status: "OK", store: v, version: versionOf(v) };
  } catch {
    return { status: "CORRUPT", store: null, version: null };
  }
}

/**
 * Compare-and-swap write: only when the file still has `expectedVersion` (0 = missing file).
 * Returns { ok: true, version } or { ok: false, conflict: true, currentVersion } / { ok: false, reason }.
 */
export function writeWorkingOrderStore(store, file = goLimitFile(), { expectedVersion } = {}) {
  const cur = readWorkingOrderStore(file);
  if (cur.status === "CORRUPT") return { ok: false, reason: "STORE_UNREADABLE" };
  const expected = Number.isInteger(expectedVersion) ? expectedVersion : versionOf(store);
  if (cur.version !== expected) return { ok: false, conflict: true, currentVersion: cur.version };
  const next = { ...store, version: expected + 1 };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return { ok: true, version: next.version };
}

/**
 * Run fn() while holding `${file}.lock` (exclusive create). Busy -> { locked: false } without running fn.
 * A lock older than STORE_LOCK_STALE_MS is broken once (crashed run). Never throws for a busy lock.
 */
export async function withWorkingOrderStoreLock(file, fn, { staleMs = STORE_LOCK_STALE_MS, nowMs = Date.now() } = {}) {
  const lock = `${file}.lock`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const take = () => { const fd = fs.openSync(lock, "wx", 0o600); fs.writeSync(fd, JSON.stringify({ pid: process.pid, atMs: nowMs })); fs.closeSync(fd); };
  try {
    take();
  } catch (e) {
    if (e?.code !== "EEXIST") throw e;
    let age = null;
    try { age = nowMs - fs.statSync(lock).mtimeMs; } catch { age = null; }
    if (age === null || age < staleMs) return { locked: false };
    try { fs.unlinkSync(lock); take(); } catch { return { locked: false }; }
  }
  try {
    return { locked: true, value: await fn() };
  } finally {
    try { fs.unlinkSync(lock); } catch { /* already gone */ }
  }
}
