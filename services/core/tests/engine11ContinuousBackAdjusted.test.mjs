// Engine 11 (owner Dec 16 2026): weekly bars, clear 400 for unknown timeframes, and the
// opt-in research series continuous=back_adjusted. Synthetic fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { ES_ROLL_LEDGER, cumulativeRollAdjustment } from '../logic/engine11/esRollLedger.js';
import { readHistoryBars, buildBackAdjusted } from '../logic/engine11/continuousBackAdjusted.js';
import { FOLDER } from '../logic/engine11/historyV2/build.js';

const ns = (iso) => String(BigInt(Date.parse(iso)) * 1000000n);
const sec = (iso) => Date.parse(iso) / 1000;
const row = (iso, c, close) => ({ timestampNs: ns(iso), timestampUtc: iso, prices: { open: close, high: close, low: close, close }, volume: 1, sourceContract: c });

test('ledger: every roll ESH2020 -> ESH2027 has a gap; sums are exact', () => {
  assert.equal(ES_ROLL_LEDGER.length, 28);
  assert.equal(cumulativeRollAdjustment('ESZ2026', 'ESH2027'), 63.75);
  assert.equal(cumulativeRollAdjustment('ESU2026', 'ESH2027'), 67.75 + 63.75);
  assert.equal(cumulativeRollAdjustment('ESH2027', 'ESH2027'), 0);
  assert.throws(() => cumulativeRollAdjustment('ESH2027', 'ESM2027'), /ROLL_GAP_MISSING/);
});

test('join after the roll: history ESZ6 + live ESH7 from the switch; all on ESH7 prices', () => {
  const historyBars = [
    { time: sec('2026-11-19T00:00:00Z'), open: 6900, high: 7216.75, low: 6898, close: 6966.25, volume: 1, sourceContract: 'ESZ2026' },
    { time: sec('2026-12-11T00:00:00Z'), open: 7080, high: 7090, low: 7070, close: 7082.75, volume: 1, sourceContract: 'ESZ2026' },
  ];
  const liveBars = [
    { time: sec('2026-12-10T00:00:00Z'), open: 1, high: 1, low: 1, close: 1, volume: 1 },   // pre-switch ESH7 bar: dropped
    { time: sec('2026-12-14T00:00:00Z'), open: 7160, high: 7194.25, low: 7049, close: 7100, volume: 1 },
  ];
  const out = buildBackAdjusted({ historyBars, liveBars, liveCode: 'ESH7', limit: 10, nowMs: Date.parse('2026-12-16T13:00:00Z') });
  assert.equal(out.basisContract, 'ESH2027');
  assert.deepEqual(out.bars.map((b) => b.close), [6966.25 + 63.75, 7082.75 + 63.75, 7100]);
  assert.equal(out.bars[0].low, 6898 + 63.75);
  assert.deepEqual(out.bars.map((b) => b.sourceContract), ['ESZ2026', 'ESZ2026', 'ESH2027']);
  assert.ok(out.bars.every((b) => b.priceBasis === 'BACK_ADJUSTED_RESEARCH'));
});

test('before the switch the live contract must be the history contract; other contracts fail closed', () => {
  const historyBars = [{ time: sec('2026-12-11T00:00:00Z'), open: 1, high: 1, low: 1, close: 7082.75, volume: 1, sourceContract: 'ESZ2026' }];
  const live = [{ time: sec('2026-12-12T00:00:00Z'), open: 2, high: 2, low: 2, close: 2, volume: 1 }];
  assert.throws(() => buildBackAdjusted({ historyBars, liveBars: live, liveCode: 'ESH7', limit: 5, nowMs: Date.parse('2026-12-13T22:00:00Z') }), /CONTRACT_CHAIN_GAP/);
  assert.throws(() => buildBackAdjusted({ historyBars, liveBars: live, liveCode: 'ESM7', limit: 5, nowMs: Date.parse('2027-04-01T00:00:00Z') }), /CONTRACT_CHAIN_GAP/);
  const same = buildBackAdjusted({ historyBars, liveBars: live, liveCode: 'ESZ6', limit: 5, nowMs: Date.parse('2026-12-12T12:00:00Z') });
  assert.deepEqual(same.bars.map((b) => b.close), [7082.75, 2]);
});

test('reads newest pages first, checks the catalog pin and page hashes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e11-cba-'));
  const pageA = JSON.stringify({ rows: [row('2026-12-11T00:00:00Z', 'ESZ2026', 7082.75), row('2026-12-10T00:00:00Z', 'ESZ2026', 7050)] });
  const pageB = JSON.stringify({ rows: [row('2026-12-09T00:00:00Z', 'ESZ2026', 7000)] });
  fs.writeFileSync(path.join(dir, 'a.json'), pageA); fs.writeFileSync(path.join(dir, 'b.json'), pageB);
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const catalog = JSON.stringify({ frames: { '1d': { pages: [{ name: 'a.json', sha256: sha(pageA) }, { name: 'b.json', sha256: sha(pageB) }] } } });
  fs.writeFileSync(path.join(dir, `${FOLDER}-catalog.json`), catalog);
  const bars = readHistoryBars({ pagesDir: dir, frame: '1d', need: 3, pins: { catalogSha256: sha(catalog) } });
  assert.deepEqual(bars.map((b) => b.close), [7000, 7050, 7082.75]);
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'e11-cba2-'));
  fs.writeFileSync(path.join(dir2, `${FOLDER}-catalog.json`), catalog);
  assert.throws(() => readHistoryBars({ pagesDir: dir2, frame: '1d', need: 1, pins: { catalogSha256: 'x'.repeat(64) } }), /HISTORY_PIN_MISMATCH/);
});

test('route: unknown timeframe -> 400 UNSUPPORTED_TIMEFRAME; 1w is supported; bad continuous -> 400', async () => {
  const { default: router } = await import('../routes/futuresOhlc.js');
  const handler = router.stack.find((l) => l.route?.path === '/').route.stack[0].handle;
  const call = async (query) => { const out = {}; await handler({ query }, { setHeader() {}, status(c) { out.status = c; return this; }, json(b) { out.body = b; if (!out.status) out.status = 200; } }); return out; };
  const r1 = await call({ symbol: 'ES', timeframe: '2w' });
  assert.equal(r1.status, 400); assert.equal(r1.body.error, 'UNSUPPORTED_TIMEFRAME'); assert.ok(r1.body.supported.includes('1w'));
  const r2 = await call({ symbol: 'ES', timeframe: '1d', continuous: 'ratio' });
  assert.equal(r2.status, 400); assert.equal(r2.body.error, 'UNSUPPORTED_CONTINUOUS');
  const r3 = await call({ symbol: 'ES', timeframe: '1m', continuous: 'back_adjusted' });
  assert.equal(r3.status, 400); assert.equal(r3.body.error, 'CONTINUOUS_NOT_AVAILABLE');
});

test('roll session bars: 1d/1w bars stamped before the Sunday switch are kept; intraday pre-switch bars dropped', () => {
  const now = Date.parse('2026-12-20T19:00:00Z');
  const bar = (iso, close) => ({ time: sec(iso), open: close, high: close, low: close, close, volume: 1 });
  // 1d: last history bar = Dec 11 session (stamped Dec 10 00:00Z). The Mon Dec 14 session is stamped Dec 13 00:00Z.
  const hist1d = [{ ...bar('2026-12-10T00:00:00Z', 7082.75), sourceContract: 'ESZ2026' }];
  const live1d = [bar('2026-12-10T00:00:00Z', 7146.5), bar('2026-12-13T00:00:00Z', 6990), bar('2026-12-14T00:00:00Z', 6963.75)];
  const d = buildBackAdjusted({ historyBars: hist1d, liveBars: live1d, liveCode: 'ESH7', limit: 10, frame: '1d', nowMs: now });
  assert.deepEqual(d.bars.map((b) => [b.time, b.sourceContract]), [
    [sec('2026-12-10T00:00:00Z'), 'ESZ2026'], [sec('2026-12-13T00:00:00Z'), 'ESH2027'], [sec('2026-12-14T00:00:00Z'), 'ESH2027'],
  ]);
  // 1w: week of Dec 13 (stamped Sun Dec 13 00:00Z) is kept.
  const hist1w = [{ ...bar('2026-12-06T00:00:00Z', 7082.75), sourceContract: 'ESZ2026' }];
  const w = buildBackAdjusted({ historyBars: hist1w, liveBars: [bar('2026-12-06T00:00:00Z', 1), bar('2026-12-13T00:00:00Z', 7200)], liveCode: 'ESH7', limit: 10, frame: '1w', nowMs: now });
  assert.deepEqual(w.bars.map((b) => b.close), [7082.75 + 63.75, 7200]);
  // 5m: an ESH7 bar that ends at the switch (22:55Z) is still the old contract's time: dropped.
  const hist5 = [{ ...bar('2026-12-11T21:55:00Z', 7082.75), sourceContract: 'ESZ2026' }];
  const m = buildBackAdjusted({ historyBars: hist5, liveBars: [bar('2026-12-13T22:55:00Z', 1), bar('2026-12-13T23:00:00Z', 7140)], liveCode: 'ESH7', limit: 10, frame: '5m', nowMs: now });
  assert.deepEqual(m.bars.map((b) => b.close), [7082.75 + 63.75, 7140]);
});
