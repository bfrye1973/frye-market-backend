// Engine 29 — one-build-at-a-time lock across processes (Step 1b, #792).
//
// Three paths can start an Engine 29 build, each as its own process: the Render
// cron (POST /engine29/update), the dashboard refresh button and the
// Engine 29 -> 25 startup bootstrap. Their in-process flags don't see each
// other, so two builds could read-modify-write the trap / squeeze campaign
// files at once. The build now takes an exclusive lock file first.
//
// Policy: skip, don't queue. A build that finds the lock held exits cleanly
// without writing anything (logged as SKIPPED_LOCKED); the next scheduled
// build runs normally. A lock is stale, and is broken, when its process no
// longer exists or it is older than `staleMs` (a build that crashed or hung).

import fs from "node:fs";
import path from "node:path";

export const ENGINE29_BUILD_LOCK_STALE_MS = 10 * 60 * 1000;

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM"; // exists but not ours
  }
}

function readLock(lockFile) {
  try {
    return JSON.parse(fs.readFileSync(lockFile, "utf8"));
  } catch {
    return null;
  }
}

export function acquireEngine29BuildLock(lockFile, {
  now = Date.now(),
  pid = process.pid,
  staleMs = ENGINE29_BUILD_LOCK_STALE_MS,
  isAlive = processAlive,
} = {}) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = fs.openSync(lockFile, "wx");
      fs.writeSync(fd, JSON.stringify({ pid, acquiredAt: new Date(now).toISOString(), acquiredAtMs: now }));
      fs.closeSync(fd);
      return { acquired: true, lockFile, brokeStale: attempt > 0 };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const holder = readLock(lockFile);
      const age = Number.isFinite(holder?.acquiredAtMs) ? now - holder.acquiredAtMs : Infinity;
      const stale = !holder || !isAlive(holder.pid) || age > staleMs;
      if (!stale || attempt > 0) {
        return { acquired: false, lockFile, reason: "LOCKED", holder };
      }
      fs.rmSync(lockFile, { force: true }); // break a stale lock once, then retry
    }
  }
  return { acquired: false, lockFile, reason: "LOCKED" };
}

export function releaseEngine29BuildLock(lockFile, { pid = process.pid } = {}) {
  const holder = readLock(lockFile);
  if (holder && holder.pid !== pid) return { released: false, reason: "NOT_OWNER" };
  fs.rmSync(lockFile, { force: true });
  return { released: true };
}

export async function withEngine29BuildLock(lockFile, fn, options = {}) {
  const lock = acquireEngine29BuildLock(lockFile, options);
  if (!lock.acquired) return { ok: true, skipped: true, reason: "SKIPPED_LOCKED", holder: lock.holder ?? null };
  try {
    return await fn();
  } finally {
    releaseEngine29BuildLock(lockFile, options);
  }
}

export default {
  ENGINE29_BUILD_LOCK_STALE_MS,
  acquireEngine29BuildLock,
  releaseEngine29BuildLock,
  withEngine29BuildLock,
};
