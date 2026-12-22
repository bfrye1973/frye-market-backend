// Engine 9 v2 — durable per-trade management state (design v2 item D, #986).
//
// One JSON file per trade under <ENGINE8_PAPER_DATA_DIR>/engine9/v2/<store>/.
//   - Atomic write (temp file + rename) and a .bak of the last good copy.
//   - Fails LOUDLY: a corrupt file or unknown version is reported, never replaced by "{}".
//   - One writer per trade: an exclusive lock file (with an expiry for crashed runners).
//   - Compare-and-swap on `revision`: a write is refused if the file changed since it was read.
// `store` is "active" (the authoritative state) or "shadow" (SHADOW_COMPARE only; never read by trading).
import fs from "node:fs";
import path from "node:path";
import { STATE_VERSION } from "./advanceManagement.js";

const LOCK_TTL_MS = 2 * 60_000;
const SAFE_ID = /^[A-Za-z0-9._:-]{1,120}$/;

export function storeDir({ store = "active", env = process.env } = {}) {
  if (store !== "active" && store !== "shadow") throw new Error("ENGINE9_STATE_STORE_UNKNOWN");
  const root = path.resolve(env.ENGINE8_PAPER_DATA_DIR || "/var/data/replay/engine8-paper");
  return path.join(root, "engine9", "v2", store);
}

function fileFor(tradeId, opts) {
  if (!SAFE_ID.test(String(tradeId || ""))) throw new Error("ENGINE9_STATE_BAD_TRADE_ID");
  return path.join(storeDir(opts), `${String(tradeId).replace(/:/g, "_")}.json`);
}

function parse(file) {
  const raw = fs.readFileSync(file, "utf8");
  const v = JSON.parse(raw);
  if (!v || typeof v !== "object" || v.stateVersion !== STATE_VERSION || !Number.isInteger(v.revision)) {
    const e = new Error("ENGINE9_STATE_CORRUPT_OR_UNKNOWN_VERSION");
    e.code = "STATE_CORRUPT";
    throw e;
  }
  return v;
}

/**
 * @returns {{ status: "MISSING"|"OK"|"CORRUPT_USING_BACKUP"|"CORRUPT", state: object|null, revision: number|null }}
 */
export function readState(tradeId, opts = {}) {
  const file = fileFor(tradeId, opts);
  if (!fs.existsSync(file)) return { status: "MISSING", state: null, revision: null };
  try {
    const state = parse(file);
    return { status: "OK", state, revision: state.revision };
  } catch {
    // Keep the stop: the last good copy is used read-only; nothing is written until a human looks.
    try {
      const state = parse(`${file}.bak`);
      return { status: "CORRUPT_USING_BACKUP", state, revision: null };
    } catch {
      return { status: "CORRUPT", state: null, revision: null };
    }
  }
}

/**
 * Write the next state. `expectedRevision` = the revision read this cycle (null for a new trade).
 * @returns {{ ok: boolean, reason?: string, revision?: number }}
 */
export function writeState(tradeId, state, expectedRevision, opts = {}) {
  const file = fileFor(tradeId, opts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let current = null;
  if (fs.existsSync(file)) {
    try { current = parse(file).revision; } catch { return { ok: false, reason: "STATE_CORRUPT_NOT_OVERWRITTEN" }; }
  }
  if ((current ?? null) !== (expectedRevision ?? null)) return { ok: false, reason: "STATE_REVISION_CONFLICT" };
  const next = { ...state, revision: (current ?? 0) + 1, savedAt: new Date().toISOString() };
  if (current !== null) fs.copyFileSync(file, `${file}.bak`);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, file);
  return { ok: true, revision: next.revision };
}

/** Exclusive per-trade lock. Returns a release function, or null if another runner holds it. */
export function lockTrade(tradeId, opts = {}, nowMs = Date.now()) {
  const file = `${fileFor(tradeId, opts)}.lock`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const take = () => {
    const fd = fs.openSync(file, "wx");
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: nowMs }));
    fs.closeSync(fd);
    return () => { try { fs.unlinkSync(file); } catch { /* already gone */ } };
  };
  try {
    return take();
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    try {
      const held = JSON.parse(fs.readFileSync(file, "utf8"));
      if (nowMs - Number(held?.at) > LOCK_TTL_MS) { fs.unlinkSync(file); return take(); }
    } catch { /* unreadable lock: treat as held */ }
    return null;
  }
}

export function listStates(opts = {}) {
  const dir = storeDir(opts);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5));
}
