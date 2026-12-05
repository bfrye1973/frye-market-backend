// Engine 11 history v2 — boot step (spawned by server.js as a low-priority child process).
// 1. If verified pages are already on the persistent disk, reuse them (normal case, takes seconds).
// 2. Otherwise, only when ENGINE11_HISTORY_REBUILD=yes and the CME market is closed for the weekend
//    (or ENGINE11_HISTORY_REBUILD=force), download any missing Massive receipts (resumable), rebuild,
//    verify against the pinned dataset and install atomically.
// Never depends on a GitHub artifact. Never changes LIVE data. Fails closed with a clear log line.
import { mkdir, readFile, rename, rm, writeFile, stat } from 'node:fs/promises';
import { setPriority } from 'node:os';
import path from 'node:path';
import { acquireContracts } from './acquire.js';
import { buildHistory, FOLDER } from './build.js';
import { contractRange, selectedContractAt } from './contracts.js';
import { ENGINE11_V2_PINS } from './pins.js';
import { verifyPages } from './verify.js';

export const DEFAULT_ROOT = '/var/data/replay/engine11';

/** True from Friday 16:00 to Sunday 17:00 America/Chicago (CME weekend close). */
export function cmeWeekendClosed(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const h = Number(p.hour);
  return (p.weekday === 'Fri' && h >= 16) || p.weekday === 'Sat' || (p.weekday === 'Sun' && h < 17);
}

export async function prepareEngine11HistoryV2({ root = DEFAULT_ROOT, rebuild = 'no', apiKey, pins = ENGINE11_V2_PINS, now = new Date(), log = () => {},
  acquire = acquireContracts, build = buildHistory } = {}) {
  if (!path.isAbsolute(root)) throw Error('ENGINE11_V2_ROOT_NOT_ABSOLUTE');
  const pagesRoot = path.join(root, 'pages'), target = path.join(pagesRoot, FOLDER);
  try { const v = await verifyPages(target, pins); return { status: 'READY', reused: true, ...v }; }
  catch (e) { log('installed pages not usable: ' + e.message); }

  if (rebuild !== 'yes' && rebuild !== 'force') return { status: 'NOT_READY', reason: 'REBUILD_NOT_ENABLED' };
  if (rebuild === 'yes' && !cmeWeekendClosed(now)) return { status: 'NOT_READY', reason: 'REBUILD_WAITS_FOR_WEEKEND_CLOSE' };

  await mkdir(root, { recursive: true, mode: 0o700 });
  const lock = path.join(root, '.rebuild.lock');
  try {
    const held = JSON.parse(await readFile(lock, 'utf8'));
    if (now.getTime() - Date.parse(held.startedAt) < 3 * 3600000) return { status: 'NOT_READY', reason: 'REBUILD_ALREADY_RUNNING' };
  } catch {}
  await writeFile(lock, JSON.stringify({ pid: process.pid, startedAt: now.toISOString() }), { mode: 0o600 });
  const staging = path.join(root, '.staging');
  try {
    const asOfMs = Date.parse(pins.asOf);
    const contracts = contractRange('ESH2020', selectedContractAt(asOfMs - 1));
    const stats = await acquire({ contracts, receiptsRoot: path.join(root, 'receipts'), apiKey, asOfMs, log });
    log('acquire: ' + JSON.stringify({ requests: stats.requests, reused: stats.reused, saved: stats.saved, retries: stats.retries, failures: stats.failures.length }));
    if (stats.failures.length) return { status: 'FAILED', reason: 'ACQUIRE_FAILURES', failures: stats.failures.slice(0, 20) };
    await rm(staging, { recursive: true, force: true });
    const manifest = await build({ receiptsRoot: path.join(root, 'receipts'), outDir: staging, asOf: pins.asOf, log });
    let verified;
    try { verified = await verifyPages(path.join(staging, FOLDER), pins); }
    catch (e) {
      const rejected = path.join(root, 'rejected-' + now.toISOString().replace(/[:.]/g, '-'));
      await rename(staging, rejected).catch(() => {});
      return { status: 'FAILED', reason: 'PIN_MISMATCH', error: e.message, built: { datasetVersion: manifest.datasetVersion, totalRows: manifest.totalRows,
        frames: manifest.identity.frames }, keptFor: path.basename(rejected) };
    }
    await mkdir(pagesRoot, { recursive: true, mode: 0o700 });
    const previous = path.join(pagesRoot, '.previous-' + FOLDER);
    await rm(previous, { recursive: true, force: true });
    if (await stat(target).then(() => true, () => false)) await rename(target, previous);
    await rename(path.join(staging, FOLDER), target);
    await rm(previous, { recursive: true, force: true });
    await rm(staging, { recursive: true, force: true });
    return { status: 'READY', reused: false, ...verified };
  } finally {
    await rm(lock, { force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try { setPriority(19); } catch {}
  const env = process.env;
  prepareEngine11HistoryV2({
    root: env.ENGINE11_HISTORY_ROOT || DEFAULT_ROOT,
    rebuild: String(env.ENGINE11_HISTORY_REBUILD || 'no').toLowerCase(),
    apiKey: env.POLYGON_API_KEY || env.MASSIVE_API_KEY,
    log: s => console.log('ENGINE11_V2_PROGRESS', s),
  }).then(r => {
    console.log(r.status === 'READY' ? 'ENGINE11_V2_HISTORY_READY' : 'ENGINE11_V2_HISTORY_' + r.status, JSON.stringify(r));
    if (r.status === 'FAILED') process.exitCode = 1;
  }).catch(e => { console.error('ENGINE11_V2_HISTORY_FAILED', e.message); process.exitCode = 1; });
}
