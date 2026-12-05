// Engine 11 history v2 — offline tests with synthetic fixtures only (no licensed data, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { contract, switchOutMs, switchInMs, selectedContractAt, transitionsBetween, nextContract, previousContract } from '../../logic/engine11/historyV2/contracts.js';
import { planRequests, requestUrl, receiptPath, acquireContracts } from '../../logic/engine11/historyV2/acquire.js';
import { buildUnit, buildHistory, FOLDER, FRAMES, PRE_FROM, SEAM } from '../../logic/engine11/historyV2/build.js';
import { verifyPages } from '../../logic/engine11/historyV2/verify.js';
import { prepareEngine11HistoryV2, cmeWeekendClosed, acquireLock, releaseLock } from '../../logic/engine11/historyV2/prepare.mjs';
import { utimes } from 'node:fs/promises';

const sha = b => createHash('sha256').update(b).digest('hex');
const ASOF = '2026-12-05T00:00:00.000Z', ASOF_MS = Date.parse(ASOF);
const RES = { '5m': '5min', '10m': '10min', '1h': '1hour', '4h': '4hour', '1d': '1session', '1w': '1week', '1mo': '1month' };
const ns = iso => String(BigInt(Date.parse(iso)) * 1000000n);

/** Massive-like body: window_start serialized as a bare 19-digit number. */
function body(rows) {
  const text = JSON.stringify({ status: 'OK', results: rows.map(r => ({ ...r, window_start: '@@' + r.window_start + '@@' })) });
  return Buffer.from(text.replace(/"@@(\d+)@@"/g, '$1'));
}
function bar(full, iso, o = 100, extra = {}) {
  return { ticker: contract(full).ticker, window_start: ns(iso), session_end_date: iso.slice(0, 10), open: o, high: o + 2, low: o - 1, close: o + 1, volume: 10, ...extra };
}
/** Write fixture receipts at the planned request URLs; each row lands in the request window that contains it. */
async function writeFixture(root, full, resolution, rows) {
  for (const item of planRequests(full, { asOfMs: ASOF_MS }).filter(x => x.resolution === resolution)) {
    const url = requestUrl(item);
    const inside = rows.filter(r => { const ms = Number(BigInt(r.window_start) / 1000000n); return ms >= item.fromMs && ms < item.toMs; });
    const b = body(inside), file = receiptPath(root, full, resolution, url);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ schema: 'engine11.v2.massive-receipt.v1', contract: full, resolution, request: url, page: 1, httpStatus: 200, nextUrl: null, rowCount: inside.length, bodySha256: sha(b), bodyBase64: b.toString('base64') }));
  }
}
async function emptyFixtures(root, contracts) {
  for (const c of contracts) for (const f of FRAMES) await writeFixture(root, c, RES[f], []);
}

test('roll calendar: Dec 13 2026 and Mar 14 2027 switch instants, explicit years', () => {
  assert.equal(new Date(switchOutMs('ESZ2026')).toISOString(), '2026-12-13T23:00:00.000Z');
  assert.equal(new Date(switchOutMs('ESH2027')).toISOString(), '2027-03-14T22:00:00.000Z');
  assert.equal(new Date(switchOutMs('ESU2026')).toISOString(), '2026-09-13T22:00:00.000Z');
  assert.equal(selectedContractAt(Date.parse('2026-12-13T22:59:59Z')), 'ESZ2026');
  assert.equal(selectedContractAt(Date.parse('2026-12-13T23:00:00Z')), 'ESH2027');
  assert.equal(selectedContractAt(Date.parse('2020-03-02T00:00:00Z')), 'ESH2020');
  assert.equal(contract('ESH2027').ticker, 'ESH7');
  assert.equal(nextContract('ESZ2026'), 'ESH2027');
  assert.equal(previousContract('ESH2027'), 'ESZ2026');
  assert.equal(switchInMs('ESH2027'), switchOutMs('ESZ2026'));
  assert.equal(transitionsBetween(Date.parse(PRE_FROM), Date.parse(SEAM)).length, 19);
  assert.equal(transitionsBetween(Date.parse(SEAM), ASOF_MS).length, 8);
  assert.throws(() => contract('ESH7'));
});

test('POST rules: selection at the switch, crossing bars, ambiguity, malformed, incomplete', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  const sw = '2026-09-13T22:00:00.000Z', tr = transitionsBetween(Date.parse(SEAM), ASOF_MS);
  await writeFixture(root, 'ESU2026', '5min', [
    bar('ESU2026', '2026-09-11T14:00:00.000Z'),
    bar('ESU2026', '2026-09-13T22:00:00.000Z'), // after switch: ESZ2026 is selected
    bar('ESU2026', '2026-09-11T14:05:00.000Z', 100, { high: 90 }), // malformed
  ]);
  await writeFixture(root, 'ESZ2026', '5min', [
    bar('ESZ2026', '2026-09-13T22:00:00.000Z'),
    bar('ESZ2026', '2026-09-14T14:00:00.000Z'), bar('ESZ2026', '2026-09-14T14:00:00.000Z', 100, { volume: 11 }), // ambiguous pair
  ]);
  await writeFixture(root, 'ESU2026', '1week', [bar('ESU2026', '2026-09-13T00:00:00.000Z')]); // spans the switch
  await writeFixture(root, 'ESZ2026', '1session', [bar('ESZ2026', '2026-12-04T00:00:00.000Z')]);
  await writeFixture(root, 'ESZ2026', '1week', [bar('ESZ2026', '2026-11-22T00:00:00.000Z'), bar('ESZ2026', '2026-11-29T00:00:00.000Z')]); // 2nd ends Dec 6 > asOf
  const ex = {};
  const base = { receiptsRoot: root, segment: 'POST', fromMs: Date.parse(SEAM), toMs: ASOF_MS, transitions: tr, asOfMs: ASOF_MS, exclusions: ex };
  const u5 = await buildUnit({ ...base, full: 'ESU2026', frame: '5m' });
  assert.deepEqual(u5.map(r => r.timestampUtc), ['2026-09-11T14:00:00.000Z']);
  const z5 = await buildUnit({ ...base, full: 'ESZ2026', frame: '5m' });
  assert.deepEqual(z5.map(r => r.timestampUtc), [sw]);
  assert.equal(z5[0].sourceContract, 'ESZ2026');
  assert.equal((await buildUnit({ ...base, full: 'ESU2026', frame: '1w' })).length, 0);
  const d = await buildUnit({ ...base, full: 'ESZ2026', frame: '1d' });
  assert.deepEqual(d.map(r => r.timestampUtc), ['2026-12-04T00:00:00.000Z']);
  const w = await buildUnit({ ...base, full: 'ESZ2026', frame: '1w' });
  assert.deepEqual(w.map(r => r.timestampUtc), ['2026-11-22T00:00:00.000Z']); // the week of Nov 29 is still open at asOf
  assert.equal(ex.AMBIGUOUS_SAME_START, 2);
  assert.equal(ex.MALFORMED_OHLCV, 1);
  assert.equal(ex.OVERLAP_CONTRACT_NOT_SELECTED, 1);
  assert.equal(ex.PERIOD_SPANS_ROLL, 1);
  assert.equal(ex.INCOMPLETE_AT_ASOF, 1);
  // 19-digit nanoseconds are kept exactly.
  assert.equal(z5[0].timestampNs, ns(sw));
  await rm(root, { recursive: true, force: true });
});

test('PRE vs POST ambiguity rules match the original builders', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  // Same prices, different extra provider field: PRE (original pre-2024 builder) keeps it, POST (series.js) rejects it.
  await writeFixture(root, 'ESZ2022', '5min', [bar('ESZ2022', '2022-10-03T14:00:00.000Z', 100, { transactions: 5 }), bar('ESZ2022', '2022-10-03T14:00:00.000Z', 100, { transactions: 6 })]);
  await writeFixture(root, 'ESZ2025', '5min', [bar('ESZ2025', '2025-10-06T14:00:00.000Z', 100, { transactions: 5 }), bar('ESZ2025', '2025-10-06T14:00:00.000Z', 100, { transactions: 6 })]);
  const pre = await buildUnit({ receiptsRoot: root, full: 'ESZ2022', frame: '5m', segment: 'PRE', fromMs: Date.parse(PRE_FROM), toMs: Date.parse(SEAM), transitions: transitionsBetween(Date.parse(PRE_FROM), Date.parse(SEAM)), asOfMs: ASOF_MS, exclusions: {} });
  const post = await buildUnit({ receiptsRoot: root, full: 'ESZ2025', frame: '5m', segment: 'POST', fromMs: Date.parse(SEAM), toMs: ASOF_MS, transitions: transitionsBetween(Date.parse(SEAM), ASOF_MS), asOfMs: ASOF_MS, exclusions: {} });
  assert.equal(pre.length, 1);
  assert.equal(post.length, 0);
  await rm(root, { recursive: true, force: true });
});

test('a missing planned receipt fails closed', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  await assert.rejects(buildUnit({ receiptsRoot: root, full: 'ESZ2026', frame: '5m', segment: 'POST', fromMs: Date.parse(SEAM), toMs: ASOF_MS, transitions: [], asOfMs: ASOF_MS, exclusions: {} }), /RECEIPT_MISSING/);
  await rm(root, { recursive: true, force: true });
});

async function smallHistory(root) {
  await emptyFixtures(root, ['ESU2026', 'ESZ2026']);
  const rows5 = []; for (let i = 0; i < 1500; i++) rows5.push(bar('ESZ2026', new Date(Date.parse('2026-10-01T00:00:00Z') + i * 300000).toISOString(), 100 + (i % 7)));
  await writeFixture(root, 'ESZ2026', '5min', rows5);
  await writeFixture(root, 'ESU2026', '5min', [bar('ESU2026', '2026-09-10T14:00:00.000Z')]);
  for (const f of ['10m', '1h', '4h', '1d', '1w']) await writeFixture(root, 'ESZ2026', RES[f], [bar('ESZ2026', '2026-10-05T00:00:00.000Z')]);
  await writeFixture(root, 'ESZ2026', '1month', [bar('ESZ2026', '2026-10-01T00:00:00.000Z')]);
  const tr = transitionsBetween(Date.parse(SEAM), ASOF_MS);
  return ['ESZ2026', 'ESU2026'].map(full => ({ segment: 'POST', full, fromMs: Date.parse(SEAM), toMs: ASOF_MS, transitions: tr }));
}
const pinsOf = m => ({ datasetVersion: m.datasetVersion, priceBasisVersion: m.priceBasisVersion, asOf: m.identity.asOf, totalRows: m.totalRows, pageCount: m.pageCount,
  frameRows: Object.fromEntries(FRAMES.map(f => [f, m.identity.frames[f].rows])), frameRowVectorSha256: Object.fromEntries(FRAMES.map(f => [f, m.identity.frames[f].rowVectorSha256])) });

test('pages: DESC, 1000-row pages, cursor chain, deterministic, verified, tamper detected', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  const unitList = await smallHistory(root);
  const a = await buildHistory({ receiptsRoot: root, outDir: path.join(root, 'a'), asOf: ASOF, unitList });
  const b = await buildHistory({ receiptsRoot: root, outDir: path.join(root, 'b'), asOf: ASOF, unitList });
  assert.equal(a.datasetVersion, b.datasetVersion);
  assert.equal(a.identity.frames['5m'].rows, 1501);
  const dirA = path.join(root, 'a', FOLDER), dirB = path.join(root, 'b', FOLDER);
  for (const n of (await readdir(dirA)).filter(n => n.endsWith('.json'))) assert.deepEqual(await readFile(path.join(dirA, n)), await readFile(path.join(dirB, n)), n);
  const cat = JSON.parse(await readFile(path.join(dirA, FOLDER + '-catalog.json'), 'utf8'));
  assert.deepEqual(cat.frames['5m'].pages.map(p => p.rows), [1000, 501]);
  const p0 = JSON.parse(await readFile(path.join(dirA, cat.frames['5m'].pages[0].name), 'utf8'));
  assert.equal(p0.requestCursor, null);
  assert.equal(p0.nextCursor, cat.frames['5m'].pages[1].requestCursor);
  assert.ok(Date.parse(p0.rows[0].timestampUtc) > Date.parse(p0.rows[1].timestampUtc));
  const last = JSON.parse(await readFile(path.join(dirA, cat.frames['5m'].pages[1].name), 'utf8'));
  assert.equal(last.nextCursor, null);
  assert.equal(last.rows.at(-1).sourceContract, 'ESU2026');
  const pins = pinsOf(a);
  assert.equal((await verifyPages(dirA, pins)).totalRows, a.totalRows);
  await assert.rejects(verifyPages(dirA, { ...pins, datasetVersion: 'research-dataset:' + '0'.repeat(64) }), /CATALOG_IDENTITY/);
  // Manager blocker 1: change one OHLC price AND re-hash that page in the catalog. Must still fail against the pins.
  const tamperDir = path.join(root, 't', FOLDER); await mkdir(tamperDir, { recursive: true });
  for (const n of await readdir(dirA)) await writeFile(path.join(tamperDir, n), await readFile(path.join(dirA, n)));
  const tCat = JSON.parse(await readFile(path.join(tamperDir, FOLDER + '-catalog.json'), 'utf8'));
  const entry = tCat.frames['5m'].pages[1], tPage = JSON.parse(await readFile(path.join(tamperDir, entry.name), 'utf8'));
  tPage.rows[3].prices.high += 0.25;
  const tBody = JSON.stringify(tPage); entry.sha256 = sha(tBody);
  await writeFile(path.join(tamperDir, entry.name), tBody);
  const tCatBytes = JSON.stringify(tCat, null, 1);
  await writeFile(path.join(tamperDir, FOLDER + '-catalog.json'), tCatBytes);
  await assert.rejects(verifyPages(tamperDir, pins), /CANDLE_ID|ROW_VECTOR/);
  // ...even when the attacker also recomputes the candle id: the pinned row-vector digest catches it.
  const { researchCandleId, priceBasisVersion: _b, structuralEligible: _s, executionPriceAuthority: _e, ...orig } = tPage.rows[3];
  tPage.rows[3].researchCandleId = 'engine11-v2:' + sha(JSON.stringify(['5m', orig.timestampNs, orig.sourceContract, orig.prices.open, orig.prices.high, orig.prices.low, orig.prices.close, orig.volume, orig.sourceSessionLabel, orig.settlementPrice]));
  const tBody2 = JSON.stringify(tPage); entry.sha256 = sha(tBody2);
  await writeFile(path.join(tamperDir, entry.name), tBody2);
  await writeFile(path.join(tamperDir, FOLDER + '-catalog.json'), JSON.stringify(tCat, null, 1));
  await assert.rejects(verifyPages(tamperDir, pins), /ROW_VECTOR/);
  // With the catalog digest pinned too, any catalog edit is rejected first.
  const catPinned = { ...pins, catalogSha256: sha(await readFile(path.join(dirA, FOLDER + '-catalog.json'))) };
  assert.equal((await verifyPages(dirA, catPinned)).totalRows, a.totalRows);
  await assert.rejects(verifyPages(tamperDir, catPinned), /CATALOG_HASH/);
  const victim = path.join(dirA, cat.frames['1d'].pages[0].name);
  await writeFile(victim, (await readFile(victim, 'utf8')).replace('"volume":10', '"volume":11'));
  await assert.rejects(verifyPages(dirA, pins), /PAGE_HASH/);
  await rm(root, { recursive: true, force: true });
});

test('prepare: reuses verified pages; waits for weekend; never rebuilds unless enabled', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  const unitList = await smallHistory(path.join(root, 'receipts'));
  const m = await buildHistory({ receiptsRoot: path.join(root, 'receipts'), outDir: path.join(root, 'pages'), asOf: ASOF, unitList });
  const pins = pinsOf(m);
  assert.equal((await prepareEngine11HistoryV2({ root, pins })).status, 'READY');
  const empty = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  assert.equal((await prepareEngine11HistoryV2({ root: empty, pins, rebuild: 'no' })).reason, 'REBUILD_NOT_ENABLED');
  assert.equal((await prepareEngine11HistoryV2({ root: empty, pins, rebuild: 'yes', now: new Date('2026-12-08T18:00:00Z') })).reason, 'INSTALL_WAITS_FOR_WEEKEND_CLOSE');
  assert.equal((await prepareEngine11HistoryV2({ root: empty, pins, rebuild: 'offline', now: new Date('2026-12-08T18:00:00Z') })).reason, 'INSTALL_WAITS_FOR_WEEKEND_CLOSE');
  assert.equal((await prepareEngine11HistoryV2({ root: empty, pins, restoreFrom: path.join(root, 'pages', FOLDER), now: new Date('2026-12-08T18:00:00Z') })).reason, 'INSTALL_WAITS_FOR_WEEKEND_CLOSE');
  // Weekend rebuild with injected acquire/build: installs only after pins verify.
  const r = await prepareEngine11HistoryV2({ root: empty, pins, rebuild: 'yes', now: new Date('2026-12-05T18:00:00Z'), apiKey: 'x'.repeat(32),
    acquire: async () => ({ requests: 0, reused: 0, saved: 0, retries: 0, failures: [] }),
    build: async ({ outDir }) => buildHistory({ receiptsRoot: path.join(root, 'receipts'), outDir, asOf: ASOF, unitList }) });
  assert.equal(r.status, 'READY');
  assert.equal(r.reused, false);
  // A build that does not match the pins is never installed.
  const other = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  const bad = await prepareEngine11HistoryV2({ root: other, pins: { ...pins, totalRows: pins.totalRows + 1 }, rebuild: 'force', apiKey: 'x'.repeat(32),
    acquire: async () => ({ requests: 0, reused: 0, saved: 0, retries: 0, failures: [] }),
    build: async ({ outDir }) => buildHistory({ receiptsRoot: path.join(root, 'receipts'), outDir, asOf: ASOF, unitList }) });
  assert.equal(bad.status, 'FAILED');
  assert.equal(bad.reason, 'PIN_MISMATCH');
  await assert.rejects(readFile(path.join(other, 'pages', FOLDER, FOLDER + '-catalog.json')));
  // Guards: low disk, low memory, concurrent rebuild (exclusive lock), restore from a backup without any network.
  const g = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  const noNet = { acquire: async () => { throw Error('NETWORK_USED'); } };
  assert.equal((await prepareEngine11HistoryV2({ root: g, pins, rebuild: 'force', freeDisk: async () => 10, ...noNet })).reason, 'INSUFFICIENT_DISK');
  assert.equal((await prepareEngine11HistoryV2({ root: g, pins, rebuild: 'force', freeMemory: () => 10, ...noNet })).reason, 'INSUFFICIENT_MEMORY');
  assert.equal((await prepareEngine11HistoryV2({ root: g, pins, restoreFrom: path.join(root, 'pages', FOLDER), allowWeekday: true, freeMemory: () => 10, ...noNet })).reason, 'INSUFFICIENT_MEMORY');
  const lockFile = path.join(g, '.rebuild.lock');
  const mine = await acquireLock(lockFile);
  assert.ok(mine?.token);
  assert.equal(await acquireLock(lockFile), null);
  assert.equal((await prepareEngine11HistoryV2({ root: g, pins, rebuild: 'force', ...noNet })).reason, 'LOCK_PRESENT');
  assert.equal(await releaseLock(lockFile, { token: 'someone-else' }), false); // never removes a lock it does not own
  assert.equal(await releaseLock(lockFile, mine), true);
  // 25 concurrent acquirers: exactly one wins.
  const race = await Promise.all(Array.from({ length: 25 }, () => acquireLock(lockFile)));
  assert.equal(race.filter(Boolean).length, 1);
  await releaseLock(lockFile, race.find(Boolean));
  // No automatic stale takeover: an old, empty or malformed lock stays intact and blocks (fail closed).
  for (const body of ['', 'not json', JSON.stringify({ pid: 1, token: 'old', startedAt: '2020-01-01T00:00:00Z' })]) {
    await writeFile(lockFile, body);
    const old = new Date(Date.now() - 48 * 3600000); await utimes(lockFile, old, old);
    assert.equal(await acquireLock(lockFile), null);
    assert.equal(await acquireLock(lockFile, new Date(Date.now() + 365 * 86400000)), null);
    assert.equal(await readFile(lockFile, 'utf8'), body);
    assert.equal(await releaseLock(lockFile, { token: 'someone-else' }), false);
    await rm(lockFile);
  }
  // A losing prepare never touches the shared staging folder.
  const holder = await acquireLock(lockFile);
  await mkdir(path.join(g, '.staging'), { recursive: true });
  await writeFile(path.join(g, '.staging', 'owner-work.txt'), 'in progress');
  const loser = await prepareEngine11HistoryV2({ root: g, pins, rebuild: 'force', ...noNet });
  assert.equal(loser.reason, 'LOCK_PRESENT');
  assert.equal(await readFile(path.join(g, '.staging', 'owner-work.txt'), 'utf8'), 'in progress');
  assert.equal(await releaseLock(lockFile, holder), true);
  await rm(path.join(g, '.staging'), { recursive: true, force: true });
  // A live owner's fresh lock is never removed or replaced by other acquirers (25 concurrent tries).
  const live = await acquireLock(lockFile);
  const contenders = await Promise.all(Array.from({ length: 25 }, () => acquireLock(lockFile)));
  assert.equal(contenders.filter(Boolean).length, 0);
  assert.equal(JSON.parse(await readFile(lockFile, 'utf8')).token, live.token);
  assert.equal(await releaseLock(lockFile, live), true);
  assert.deepEqual((await readdir(g)).filter(n => n.includes('.stale.') || n.endsWith('.tmp')), []); // no leftovers
  const restored = await prepareEngine11HistoryV2({ root: g, pins, restoreFrom: path.join(root, 'pages', FOLDER), allowWeekday: true, ...noNet });
  assert.equal(restored.status, 'READY'); assert.equal(restored.restored, true);
  assert.equal((await prepareEngine11HistoryV2({ root: g, pins, ...noNet })).reused, true);
  // A corrupted backup is never installed.
  const badRoot = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  await assert.rejects(prepareEngine11HistoryV2({ root: badRoot, pins: { ...pins, frameRowVectorSha256: { ...pins.frameRowVectorSha256, '5m': '0'.repeat(64) } }, restoreFrom: path.join(root, 'pages', FOLDER), allowWeekday: true, ...noNet }), /FRAME_PIN|ROW_VECTOR/);
  // Offline rebuild uses receipts on disk only.
  const off = await prepareEngine11HistoryV2({ root: empty === g ? g : await mkdtemp(path.join(tmpdir(), 'e11v2-')), pins, rebuild: 'offline', allowWeekday: true, ...noNet,
    build: async ({ outDir }) => buildHistory({ receiptsRoot: path.join(root, 'receipts'), outDir, asOf: ASOF, unitList }) });
  assert.equal(off.status, 'READY'); assert.equal(off.offline, true);
  for (const d of [root, empty, other, g, badRoot]) await rm(d, { recursive: true, force: true });
});

test('CME weekend window (America/Chicago)', () => {
  assert.equal(cmeWeekendClosed(new Date('2026-12-04T21:59:00Z')), false); // Fri 15:59 CT
  assert.equal(cmeWeekendClosed(new Date('2026-12-04T22:00:00Z')), true);  // Fri 16:00 CT
  assert.equal(cmeWeekendClosed(new Date('2026-12-06T22:59:00Z')), true);  // Sun 16:59 CT
  assert.equal(cmeWeekendClosed(new Date('2026-12-06T23:00:00Z')), false); // Sun 17:00 CT
  assert.equal(cmeWeekendClosed(new Date('2026-12-08T18:00:00Z')), false);
});

test('acquire: saves hashed receipts, resumes without re-downloading, key never written', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-'));
  const key = 'k'.repeat(32); let calls = 0, sawAuth = true;
  const fetchImpl = async (url, opts) => { calls++; if (opts.headers.Authorization !== 'Bearer ' + key || url.includes(key)) sawAuth = false;
    return { status: 200, arrayBuffer: async () => body([]) }; };
  const s1 = await acquireContracts({ contracts: ['ESZ2026'], receiptsRoot: root, apiKey: key, asOfMs: ASOF_MS, fetchImpl, sleep: async () => {}, paceMs: 0 });
  assert.equal(s1.failures.length, 0);
  assert.equal(s1.saved, planRequests('ESZ2026', { asOfMs: ASOF_MS }).length);
  assert.ok(sawAuth);
  const s2 = await acquireContracts({ contracts: ['ESZ2026'], receiptsRoot: root, apiKey: key, asOfMs: ASOF_MS, fetchImpl, sleep: async () => {}, paceMs: 0 });
  assert.equal(s2.requests, 0);
  assert.equal(s2.reused, s1.saved);
  const files = await readdir(path.join(root, 'ESZ2026', '5min'));
  for (const f of files) assert.ok(!(await readFile(path.join(root, 'ESZ2026', '5min', f), 'utf8')).includes(key));
  const unsafe = async () => ({ status: 200, arrayBuffer: async () => Buffer.from(JSON.stringify({ results: [], next_url: 'https://evil.example.com/x' })) });
  await assert.rejects(acquireContracts({ contracts: ['ESZ2026'], receiptsRoot: await mkdtemp(path.join(tmpdir(), 'e11v2-')), apiKey: key, asOfMs: ASOF_MS, fetchImpl: unsafe, sleep: async () => {}, paceMs: 0 }), /UNSAFE_CURSOR/);
  assert.equal(calls > 0, true);
  await rm(root, { recursive: true, force: true });
});

test('serving: the v2 view is read from the persistent-disk root, with or without the old root', async () => {
  const { createResearchHistoricalHandler } = await import('../../logic/engine2c/researchHistoricalServingV2.js');
  const { ENGINE11_V2_PINS: P } = await import('../../logic/engine11/historyV2/pins.js');
  const viewRoot = await mkdtemp(path.join(tmpdir(), 'e11v2-serve-')), dir = path.join(viewRoot, FOLDER);
  await mkdir(dir, { recursive: true });
  const row = { researchCandleId: 'engine11-v2:x', frame: '1d', timestampUtc: '2026-12-03T00:00:00.000Z', timestampNs: ns('2026-12-03T00:00:00.000Z'), prices: { open: 1, high: 2, low: 0.5, close: 1.5 }, volume: 1, adjustment: 0, priceBasisVersion: P.priceBasisVersion, structuralEligible: false, executionPriceAuthority: false };
  const page = JSON.stringify({ datasetVersion: P.datasetVersion, priceBasisVersion: P.priceBasisVersion, frame: '1d', direction: 'DESC', requestCursor: null, nextCursor: null, researchOnly: true, structuralEligible: false, executionPriceAuthority: false, rows: [row] });
  await writeFile(path.join(dir, 'p.json'), page);
  await writeFile(path.join(dir, FOLDER + '-catalog.json'), JSON.stringify({ datasetVersion: P.datasetVersion, priceBasisVersion: P.priceBasisVersion, researchOnly: true, structuralEligible: false, executionPriceAuthority: false,
    frames: { '1d': { pages: [{ name: 'p.json', requestCursor: null, nextCursor: null, rows: 1, sha256: sha(page) }] } } }));
  const handler = createResearchHistoricalHandler({ enabled: true, licensedAudience: true, viewRoots: { engine11: viewRoot },
    verifySession: async () => ({ authenticated: true, subject: 's' }), authorizeViewer: async () => true });
  const q = { view: 'UNADJUSTED', frame: '1d', direction: 'DESC', limit: '1000', datasetVersion: P.datasetVersion, priceBasisVersion: P.priceBasisVersion };
  const ok = await handler({ query: q });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(ok.body).rows[0].researchCandleId, 'engine11-v2:x');
  const wrong = await handler({ query: { ...q, datasetVersion: 'research-dataset:' + '1'.repeat(64) } });
  assert.equal(wrong.status, 400);
  await rm(viewRoot, { recursive: true, force: true });
});

test('route: open by default (owner decision Dec 5); REQUIRE_KEY=true restores the key', async () => {
  const { makeEngine2cResearchRoute } = await import('../../routes/engine2cResearchHistory.js');
  const { ENGINE11_V2_PINS: P } = await import('../../logic/engine11/historyV2/pins.js');
  const root = await mkdtemp(path.join(tmpdir(), 'e11v2-route-')), dir = path.join(root, 'pages', FOLDER);
  await mkdir(dir, { recursive: true });
  const row = { researchCandleId: 'engine11-v2:x', frame: '1d', timestampUtc: '2026-12-03T00:00:00.000Z', timestampNs: ns('2026-12-03T00:00:00.000Z'), prices: { open: 1, high: 2, low: 0.5, close: 1.5 }, volume: 1, adjustment: 0, priceBasisVersion: P.priceBasisVersion, structuralEligible: false, executionPriceAuthority: false };
  const page = JSON.stringify({ datasetVersion: P.datasetVersion, priceBasisVersion: P.priceBasisVersion, frame: '1d', direction: 'DESC', requestCursor: null, nextCursor: null, researchOnly: true, structuralEligible: false, executionPriceAuthority: false, rows: [row] });
  await writeFile(path.join(dir, 'p.json'), page);
  await writeFile(path.join(dir, FOLDER + '-catalog.json'), JSON.stringify({ datasetVersion: P.datasetVersion, priceBasisVersion: P.priceBasisVersion, researchOnly: true, structuralEligible: false, executionPriceAuthority: false,
    frames: { '1d': { pages: [{ name: 'p.json', requestCursor: null, nextCursor: null, rows: 1, sha256: sha(page) }] } } }));
  const query = { view: 'UNADJUSTED', frame: '1d', direction: 'DESC', limit: '1000', datasetVersion: P.datasetVersion, priceBasisVersion: P.priceBasisVersion };
  const call = async (settings, headers = {}) => {
    const route = makeEngine2cResearchRoute({ settings: { ENGINE2C_HISTORY_ENABLED: 'true', ENGINE2C_HISTORY_LICENSED: 'true', ENGINE11_HISTORY_ROOT: root, ...settings } });
    const out = { headers: {} };
    const res = { setHeader: (k, v) => { out.headers[k] = v; }, removeHeader: (k) => { delete out.headers[k]; }, status(c) { out.status = c; return this; }, send(b) { out.body = b; } };
    await route({ method: 'GET', query, headers, ip: '1', get: (h) => headers[h.toLowerCase()] }, res);
    return out;
  };
  const open = await call({}, { origin: 'https://frye-dashboard-git-preview.vercel.app' });
  assert.equal(open.status, 200);
  assert.equal(JSON.parse(open.body).rows[0].researchCandleId, 'engine11-v2:x');
  assert.equal(open.headers['Access-Control-Allow-Origin'], '*');
  const key = 'k'.repeat(40);
  assert.equal((await call({ ENGINE2C_HISTORY_REQUIRE_KEY: 'true', ENGINE2C_HISTORY_OWNER_KEY: key })).status, 401);
  assert.equal((await call({ ENGINE2C_HISTORY_REQUIRE_KEY: 'true', ENGINE2C_HISTORY_OWNER_KEY: key }, { 'x-engine2c-access': key })).status, 200);
  assert.notEqual((await call({ ENGINE2C_HISTORY_ENABLED: 'false' })).status, 200);
  await rm(root, { recursive: true, force: true });
});
