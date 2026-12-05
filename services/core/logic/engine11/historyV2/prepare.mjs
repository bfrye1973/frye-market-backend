// Engine 11 history v2 — boot step (spawned by server.js as a low-priority child process with a capped heap).
// 1. If verified pages are already on the persistent disk, reuse them (normal case, takes seconds).
// 2. ENGINE11_HISTORY_RESTORE_FROM=<dir>: install a backed-up page folder after it verifies against the pins
//    (no Massive, no rebuild).
// 3. ENGINE11_HISTORY_REBUILD=offline: rebuild from receipts already on disk only (no network, no key).
// 4. ENGINE11_HISTORY_REBUILD=yes: during the CME weekend close only, download missing Massive receipts
//    (resumable), rebuild, verify against the pins and install atomically. =force skips the weekend guard.
// Guards: one rebuild at a time (exclusive lock), free disk and free memory checked first, RSS watchdog.
// Never depends on a GitHub artifact. Never changes LIVE data. Fails closed with a clear log line.
import { cp, mkdir, readFile, rename, rm, writeFile, stat, statfs } from 'node:fs/promises';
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

/** Exclusive lock (atomic create). A lock older than 3 h is treated as stale and replaced once. */
export async function acquireLock(lock, now = new Date()) {
  const body = JSON.stringify({ pid: process.pid, startedAt: now.toISOString() });
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await writeFile(lock, body, { flag: 'wx', mode: 0o600 }); return true; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let held = null;
      try { held = JSON.parse(await readFile(lock, 'utf8')); } catch {}
      const age = held ? now.getTime() - Date.parse(held.startedAt) : Infinity;
      if (!(age >= LOCK_STALE_MS)) return false;
      await rm(lock, { force: true });
    }
  }
  return false;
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

export async function prepareEngine11HistoryV2({ root = DEFAULT_ROOT, rebuild = 'no', restoreFrom = null, apiKey, pins = ENGINE11_V2_PINS, now = new Date(),
  log = () => {}, acquire = acquireContracts, build = buildHistory, freeDisk = async d => { const s = await statfs(d); return s.bavail * s.bsize; },
  freeMemory = freemem } = {}) {
  if (!path.isAbsolute(root)) throw Error('ENGINE11_V2_ROOT_NOT_ABSOLUTE');
  const pagesRoot = path.join(root, 'pages'), target = path.join(pagesRoot, FOLDER);
  try { const v = await verifyPages(target, pins); return { status: 'READY', reused: true, ...v }; }
  catch (e) { log('installed pages not usable: ' + e.message); }

  const mode = restoreFrom ? 'restore' : rebuild;
  if (!['restore', 'offline', 'yes', 'force'].includes(mode)) return { status: 'NOT_READY', reason: 'REBUILD_NOT_ENABLED' };
  if (mode === 'yes' && !cmeWeekendClosed(now)) return { status: 'NOT_READY', reason: 'REBUILD_WAITS_FOR_WEEKEND_CLOSE' };

  await mkdir(root, { recursive: true, mode: 0o700 });
  const disk = await freeDisk(root);
  if (disk < MIN_FREE_DISK_BYTES) return { status: 'NOT_READY', reason: 'INSUFFICIENT_DISK', freeBytes: disk };
  if (mode !== 'restore' && freeMemory() < MIN_FREE_MEMORY_BYTES) return { status: 'NOT_READY', reason: 'INSUFFICIENT_MEMORY', freeBytes: freeMemory() };
  const lock = path.join(root, '.rebuild.lock');
  if (!(await acquireLock(lock, now))) return { status: 'NOT_READY', reason: 'REBUILD_ALREADY_RUNNING' };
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
      log: s => log(s + ` (rss ${Math.round(process.memoryUsage().rss / 1048576)} MB, free ${Math.round(freeMemory() / 1048576)} MB)`) });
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
    await rm(lock, { force: true });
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
    apiKey: env.POLYGON_API_KEY || env.MASSIVE_API_KEY,
    log: s => console.log('ENGINE11_V2_PROGRESS', s),
  }).then(r => {
    console.log(r.status === 'READY' ? 'ENGINE11_V2_HISTORY_READY' : 'ENGINE11_V2_HISTORY_' + r.status, JSON.stringify(r));
    if (r.status === 'FAILED') process.exitCode = 1;
  }).catch(e => { console.error('ENGINE11_V2_HISTORY_FAILED', e.message); process.exitCode = 1; })
    .finally(stopWatchdog);
}
