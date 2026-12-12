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
// build runs normally. A lock is reclaimed ONLY when its holder process is
// confirmed dead. A live holder is never broken on age: an old live lock is
// reported as LOCKED_OVERDUE and still skipped. A malformed / mid-write lock
// is treated conservatively (skip). Each acquisition writes a unique token;
// release removes the lock only if the token still matches, so an old build
// can never remove a newer build's lock. (The lock lives on the ephemeral
// disk, so a restart clears it; PID reuse inside one container is the
// remaining, accepted edge.)

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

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
    const token = randomUUID();
    try {
      const fd = fs.openSync(lockFile, "wx");
      fs.writeSync(fd, JSON.stringify({ pid, token, acquiredAt: new Date(now).toISOString(), acquiredAtMs: now }));
      fs.closeSync(fd);
      return { acquired: true, lockFile, token, brokeDead: attempt > 0 };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const holder = readLock(lockFile);
      // Malformed or still being written: never delete on a single read.
      if (!holder || !Number.isInteger(holder.pid)) {
        return { acquired: false, lockFile, reason: "LOCKED_UNREADABLE", holder: null };
      }
      if (isAlive(holder.pid)) {
        const age = Number.isFinite(holder.acquiredAtMs) ? now - holder.acquiredAtMs : null;
        return { acquired: false, lockFile, reason: age !== null && age > staleMs ? "LOCKED_OVERDUE" : "LOCKED", holder };
      }
      if (attempt > 0) return { acquired: false, lockFile, reason: "LOCKED", holder };
      // Holder confirmed dead: reclaim once, only if the lock is still that same holder's.
      const again = readLock(lockFile);
      if (again?.token !== holder.token) return { acquired: false, lockFile, reason: "LOCKED", holder: again };
      fs.rmSync(lockFile, { force: true });
    }
  }
  return { acquired: false, lockFile, reason: "LOCKED" };
}

export function releaseEngine29BuildLock(lockFile, { token = null } = {}) {
  const holder = readLock(lockFile);
  if (!holder) return { released: false, reason: "NO_LOCK" };
  if (!token || holder.token !== token) return { released: false, reason: "NOT_OWNER" };
  fs.rmSync(lockFile, { force: true });
  return { released: true };
}

export async function withEngine29BuildLock(lockFile, fn, options = {}) {
  const lock = acquireEngine29BuildLock(lockFile, options);
  if (!lock.acquired) {
    return { ok: true, skipped: true, reason: "SKIPPED_LOCKED", lockState: lock.reason, holder: lock.holder ?? null };
  }
  try {
    return await fn();
  } finally {
    releaseEngine29BuildLock(lockFile, { token: lock.token });
  }
}

export default {
  ENGINE29_BUILD_LOCK_STALE_MS,
  acquireEngine29BuildLock,
  releaseEngine29BuildLock,
  withEngine29BuildLock,
};
