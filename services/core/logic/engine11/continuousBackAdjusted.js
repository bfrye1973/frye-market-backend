// Engine 11 — opt-in research series: ES back-adjusted to the live contract.
// GET /api/v1/futures/ohlc?symbol=ES&timeframe=1d&limit=180&continuous=back_adjusted
// History = the installed, pin-verified Engine 11 pages (real traded prices, one contract
// per calendar period). After the last history bar the live contract's bars follow
// (only bars at/after the roll switch when the live contract is the next one).
// Every bar is shifted by the measured roll gaps (esRollLedger.js) onto the live
// contract's prices. Research only (owner Dec 15/16 2026): never for zones, labels or
// the chart. Fails closed on any gap in the chain.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ENGINE11_V2_PINS } from './historyV2/pins.js';
import { FOLDER } from './historyV2/build.js';
import { nextContract, switchOutMs } from './historyV2/contracts.js';
import { cumulativeRollAdjustment } from './esRollLedger.js';

export const CONTINUOUS_FRAMES = Object.freeze(['5m', '10m', '1h', '4h', '1d', '1w']);
const fail = (code, msg) => Object.assign(new Error(`${code}${msg ? ' ' + msg : ''}`), { code });
const shortCode = (full) => `ES${full[2]}${full.slice(-1)}`;

let cache = { dir: null, catalog: null, pages: new Map() };

function catalogFor(dir, pins) {
  if (cache.dir === dir && cache.catalog) return cache.catalog;
  const file = path.join(dir, `${FOLDER}-catalog.json`);
  const bytes = fs.readFileSync(file);
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  if (sha !== pins.catalogSha256) throw fail('HISTORY_PIN_MISMATCH', 'catalog');
  cache = { dir, catalog: JSON.parse(bytes), pages: new Map() };
  return cache.catalog;
}

function rowToBar(r) {
  return {
    time: Number(BigInt(r.timestampNs) / 1000000000n),
    open: r.prices.open, high: r.prices.high, low: r.prices.low, close: r.prices.close,
    volume: Number(r.volume ?? 0), sourceContract: r.sourceContract,
  };
}

// Newest `need` history bars of a frame, ascending.
export function readHistoryBars({ pagesDir, frame, need, pins = ENGINE11_V2_PINS }) {
  const catalog = catalogFor(pagesDir, pins);
  const f = catalog?.frames?.[frame];
  if (!f || !Array.isArray(f.pages)) throw fail('HISTORY_FRAME_MISSING', frame);
  const out = [];
  for (const p of f.pages) {             // pages are newest first
    let rows = cache.pages.get(p.name);
    if (!rows) {
      const bytes = fs.readFileSync(path.join(pagesDir, p.name));
      if (p.sha256 && crypto.createHash('sha256').update(bytes).digest('hex') !== p.sha256) throw fail('HISTORY_PAGE_HASH', p.name);
      rows = JSON.parse(bytes).rows.map(rowToBar);
      if (cache.pages.size > 64) cache.pages.clear();
      cache.pages.set(p.name, rows);
    }
    out.push(...rows);
    if (out.length >= need) break;
  }
  return out.sort((a, b) => a.time - b.time);
}

// Pure join + adjustment. liveBars ascending, all on liveCode (e.g. 'ESH7').
// Bar length per frame. A daily or weekly bar is stamped at the start of its
// calendar day/week (e.g. the Mon Dec 14 session bar is stamped Dec 13 00:00Z),
// which is BEFORE the Sunday 23:00Z switch even though the bar is the new
// contract's session. A live bar therefore counts when it ENDS after the
// switch and starts after the last history bar.
export const FRAME_SECONDS = Object.freeze({ '5m': 300, '10m': 600, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 });

export function buildBackAdjusted({ historyBars, liveBars, liveCode, limit, frame = null, nowMs = Date.now() }) {
  if (!historyBars.length) throw fail('HISTORY_EMPTY');
  const terminal = historyBars[historyBars.length - 1].sourceContract;
  const lastHist = historyBars[historyBars.length - 1].time;
  const barSec = FRAME_SECONDS[frame] || 0;
  let liveFull, keep;
  if (shortCode(terminal) === liveCode) {
    liveFull = terminal;
    keep = (b) => b.time > lastHist;
  } else if (shortCode(nextContract(terminal)) === liveCode && nowMs >= switchOutMs(terminal)) {
    liveFull = nextContract(terminal);
    const switchSec = Math.floor(switchOutMs(terminal) / 1000);
    keep = (b) => b.time > lastHist && b.time + barSec > switchSec;
  } else {
    throw fail('CONTRACT_CHAIN_GAP', `history ${terminal} live ${liveCode}`);
  }
  const joined = [
    ...historyBars,
    ...liveBars.filter(keep).map((b) => ({ ...b, sourceContract: liveFull })),
  ];
  const adjBy = new Map();
  const out = joined.slice(-limit).map((b) => {
    if (!adjBy.has(b.sourceContract)) adjBy.set(b.sourceContract, cumulativeRollAdjustment(b.sourceContract, liveFull));
    const a = adjBy.get(b.sourceContract);
    return { ...b, open: b.open + a, high: b.high + a, low: b.low + a, close: b.close + a,
      adjustment: a, basisContract: liveFull, priceBasis: 'BACK_ADJUSTED_RESEARCH' };
  });
  return { bars: out, basisContract: liveFull, historyTerminal: terminal };
}
