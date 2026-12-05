// Engine 11 history v2 — boot step (spawned by server.js as a low-priority child process with a capped heap).
// 1. If verified pages are already on the persistent disk, reuse them (normal case, takes seconds).
// 2. ENGINE11_HISTORY_RESTORE_FROM=<dir>: install a backed-up page folder after it verifies against the pins
//    (no Massive, no rebuild).
// 3. ENGINE11_HISTORY_REBUILD=offline: rebuild from receipts already on disk only (no network, no key).
// 4. ENGINE11_HISTORY_REBUILD=yes: during the CME weekend close only, download missing Massive receipts
//    (resumable), rebuild, verify against the pins and install atomically. =force skips the weekend guard.
// Guards: one rebuild at a time (exclusive lock), free disk and free memory checked first, RSS watchdog.
// Never depends on a GitHub artifact. Never changes LIVE data. Fails closed with a clear log line.
import { cp, link, mkdir, readFile, rename, rm, unlink, writeFile, stat, statfs } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { freemem, setPriority } from 'node:os';
import path from 'node:path';
import { acquireContracts } from './acquire.js';
import { buildHistory, FOLDER } from './build.js';
import { contractRange, selectedContractAt } from './contracts.js';
import { ENGINE11_V2_PINS } from './pins.js';
import { verifyPages } from './verify.js';

export const DEFAULT_ROOT = '/var/data/replay/engine11';
export const MIN_FREE_DISK_BYTES = 2 * 1024 ** 3;   // receipts (~0.25 GB) + staging (~0.5 GB) + installed (~0.5 GB) + margin
export const MIN_FREE_MEMORY_BYTES = 600 * 1024 ** 2; // measured build peak ~340 MB RSS
export const MAX_RSS_BYTES = 800 * 1024 ** 2;         // watchdog: abort the rebuild rather than pressure LIVE
const LOCK_STALE_MS = 3 * 3600000;

/** True from Friday 16:00 to Sunday 17:00 America/Chicago (CME weekend close). */
export function cmeWeekendClosed(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const h = Number(p.hour);
  return (p.weekday === 'Fri' && h >= 16) || p.weekday === 'Sat' || (p.weekday === 'Sun' && h < 17);
}

/**
 * Exclusive lock with ownership.
 * The full lock body (with a random token) is written to a private temp file first and then hard-linked
 * into place: link() is atomic and fails if the lock exists, so no process ever sees a partial lock.
 * Staleness is judged by the lock file's own age (mtime), never by an unreadable body. A stale lock is
 * moved aside with an atomic rename to a unique name before retrying, so two recoverers cannot both
 * delete each other's fresh lock. Release removes the lock only when its token is still ours.
 * Returns { token } on success, or null.
 */
export async function acquireLock(lock, now = new Date(), staleMs = LOCK_STALE_MS) {
  const token = randomBytes(16).toString('hex');
  const tmp = `${lock}.${process.pid}.${token}.tmp`;
  await writeFile(tmp, JSON.stringify({ pid: process.pid, token, startedAt: now.toISOString() }), { flag: 'wx', mode: 0o600 });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await link(tmp, lock); return { token }; }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
      let mtimeMs;
      try { mtimeMs = (await stat(lock)).mtimeMs; } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      if (now.getTime() - mtimeMs < staleMs) return null;            // fresh lock (readable or not): someone holds it
      const aside = `${lock}.stale.${token}.${attempt}`;
      try { await rename(lock, aside); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      // Another process may have replaced the stale lock between stat() and rename(): if what was moved is
      // fresh, put it back (link fails if yet another owner exists) and give up; never delete a fresh lock.
      let movedMtime = 0;
      try { movedMtime = (await stat(aside)).mtimeMs; } catch {}
      if (now.getTime() - movedMtime < staleMs) { await link(aside, lock).catch(() => {}); await unlink(aside).catch(() => {}); return null; }
      await unlink(aside).catch(() => {});
    }
    return null;
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

export async function releaseLock(lock, held) {
  if (!held?.token) return false;
  try {
    const body = JSON.parse(await readFile(lock, 'utf8'));
    if (body.token !== held.token) return false;
    await unlink(lock);
    return true;
  } catch { return false; }
}

/** Memory available to this container: cgroup v2/v1 limit minus usage when present, else os.freemem(). */
export async function containerFreeMemory() {
  const read = async f => { try { return (await readFile(f, 'utf8')).trim(); } catch { return null; } };
  const max2 = await read('/sys/fs/cgroup/memory.max'), cur2 = await read('/sys/fs/cgroup/memory.current');
  if (max2 && max2 !== 'max' && cur2) return Math.min(Number(max2) - Number(cur2), freemem());
  const max1 = await read('/sys/fs/cgroup/memory/memory.limit_in_bytes'), cur1 = await read('/sys/fs/cgroup/memory/memory.usage_in_bytes');
  if (max1 && cur1 && Number(max1) < 2 ** 60) return Math.min(Number(max1) - Number(cur1), freemem());
  return freemem();
}

export function startRssWatchdog(limit = MAX_RSS_BYTES, onExceeded = () => { console.error('ENGINE11_V2_HISTORY_FAILED RSS_LIMIT'); process.exit(3); }) {
  const t = setInterval(() => { if (process.memoryUsage().rss > limit) onExceeded(); }, 2000);
  t.unref();
  return () => clearInterval(t);
}

async function install(staged, pagesRoot) {
  const target = path.join(pagesRoot, FOLDER), previous = path.join(pagesRoot, '.previous-' + FOLDER);
  await mkdir(pagesRoot, { recursive: true, mode: 0o700 });
  await rm(previous, { recursive: true, force: true });
  if (await stat(target).then(() => true, () => false)) await rename(target, previous);
  await rename(staged, target);
  await rm(previous, { recursive: true, force: true });
}

export async function prepareEngine11HistoryV2({ root = DEFAULT_ROOT, rebuild = 'no', restoreFrom = null, allowWeekday = false, apiKey, pins = ENGINE11_V2_PINS,
  now = new Date(), log = () => {}, acquire = acquireContracts, build = buildHistory,
  freeDisk = async d => { const s = await statfs(d); return s.bavail * s.bsize; }, freeMemory = containerFreeMemory } = {}) {
  if (!path.isAbsolute(root)) throw Error('ENGINE11_V2_ROOT_NOT_ABSOLUTE');
  const pagesRoot = path.join(root, 'pages'), target = path.join(pagesRoot, FOLDER);
  try { const v = await verifyPages(target, pins); return { status: 'READY', reused: true, ...v }; }
  catch (e) { log('installed pages not usable: ' + e.message); }

  const mode = restoreFrom ? 'restore' : rebuild;
  if (!['restore', 'offline', 'yes', 'force'].includes(mode)) return { status: 'NOT_READY', reason: 'REBUILD_NOT_ENABLED' };
  // Every install path (restore, offline rebuild, download rebuild) is owner-gated by its env var and runs only
  // during the CME weekend close, unless the owner also sets ENGINE11_HISTORY_ALLOW_WEEKDAY=yes (or uses =force).
  if (mode !== 'force' && !allowWeekday && !cmeWeekendClosed(now)) return { status: 'NOT_READY', reason: 'INSTALL_WAITS_FOR_WEEKEND_CLOSE' };

  await mkdir(root, { recursive: true, mode: 0o700 });
  const disk = await freeDisk(root);
  if (disk < MIN_FREE_DISK_BYTES) return { status: 'NOT_READY', reason: 'INSUFFICIENT_DISK', freeBytes: disk };
  const mem = await freeMemory();
  if (mode !== 'restore' && mem < MIN_FREE_MEMORY_BYTES) return { status: 'NOT_READY', reason: 'INSUFFICIENT_MEMORY', freeBytes: mem };
  const lock = path.join(root, '.rebuild.lock');
  const held = await acquireLock(lock, now);
  if (!held) return { status: 'NOT_READY', reason: 'REBUILD_ALREADY_RUNNING' };
  const staging = path.join(root, '.staging');
  try {
    await rm(staging, { recursive: true, force: true });
    if (mode === 'restore') {
      // Verify the backup in place, copy, verify the copy, then install. No network.
      await verifyPages(restoreFrom, pins);
      await mkdir(staging, { recursive: true, mode: 0o700 });
      await cp(restoreFrom, path.join(staging, FOLDER), { recursive: true });
      const v = await verifyPages(path.join(staging, FOLDER), pins);
      await install(path.join(staging, FOLDER), pagesRoot);
      return { status: 'READY', reused: false, restored: true, ...v };
    }
    const asOfMs = Date.parse(pins.asOf);
    if (mode !== 'offline') {
      const contracts = contractRange('ESH2020', selectedContractAt(asOfMs - 1));
      const stats = await acquire({ contracts, receiptsRoot: path.join(root, 'receipts'), apiKey, asOfMs, log });
      log('acquire: ' + JSON.stringify({ requests: stats.requests, reused: stats.reused, saved: stats.saved, retries: stats.retries, failures: stats.failures.length }));
      if (stats.failures.length) return { status: 'FAILED', reason: 'ACQUIRE_FAILURES', failures: stats.failures.slice(0, 20) };
    }
    const manifest = await build({ receiptsRoot: path.join(root, 'receipts'), outDir: staging, asOf: pins.asOf,
      log: s => log(s + ` (rss ${Math.round(process.memoryUsage().rss / 1048576)} MB)`) });
    let verified;
    try { verified = await verifyPages(path.join(staging, FOLDER), pins); }
    catch (e) {
      const rejected = path.join(root, 'rejected-' + now.toISOString().replace(/[:.]/g, '-'));
      await rename(staging, rejected).catch(() => {});
      return { status: 'FAILED', reason: 'PIN_MISMATCH', error: e.message, built: { datasetVersion: manifest.datasetVersion, totalRows: manifest.totalRows,
        frames: manifest.identity.frames }, keptFor: path.basename(rejected) };
    }
    await install(path.join(staging, FOLDER), pagesRoot);
    return { status: 'READY', reused: false, offline: mode === 'offline', ...verified };
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    await releaseLock(lock, held);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try { setPriority(19); } catch {}
  const env = process.env;
  const stopWatchdog = startRssWatchdog();
  prepareEngine11HistoryV2({
    root: env.ENGINE11_HISTORY_ROOT || DEFAULT_ROOT,
    rebuild: String(env.ENGINE11_HISTORY_REBUILD || 'no').toLowerCase(),
    restoreFrom: env.ENGINE11_HISTORY_RESTORE_FROM || null,
    allowWeekday: String(env.ENGINE11_HISTORY_ALLOW_WEEKDAY || '').toLowerCase() === 'yes',
    apiKey: env.POLYGON_API_KEY || env.MASSIVE_API_KEY,
    log: s => console.log('ENGINE11_V2_PROGRESS', s),
  }).then(r => {
    console.log(r.status === 'READY' ? 'ENGINE11_V2_HISTORY_READY' : 'ENGINE11_V2_HISTORY_' + r.status, JSON.stringify(r));
    if (r.status === 'FAILED') process.exitCode = 1;
  }).catch(e => { console.error('ENGINE11_V2_HISTORY_FAILED', e.message); process.exitCode = 1; })
    .finally(stopWatchdog);
}
