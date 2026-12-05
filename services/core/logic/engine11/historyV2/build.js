// Engine 11 history v2 — streaming builder for the 2020+ Continuous ES UNADJUSTED research history.
// Reproduces the original Engine 11 builders' row rules with low memory (one contract and one
// frame at a time), so it can run on the 2 GB LIVE server without disturbing it.
//   PRE segment  [2020-03-01, 2024-10-12): rules of buildEngine11Pre2024Unadjusted.mjs (acquisition branch)
//   POST segment [2024-10-12, asOf):      rules of continuousChartResearchV1/series.js @45a351f
// One v2 addition: a bar whose nominal period ends after `asOf` is incomplete and is left out,
// so a rebuild from the same source is byte-identical whenever it runs.
// Source OHLCV is never changed. Research only: no trading authority.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, rm, open } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { contract, contractRange, selectedContractAt, switchInMs, switchOutMs, transitionsBetween } from './contracts.js';
import { RESOLUTIONS, planRequests, requestUrl, receiptPath } from './acquire.js';

export const FOLDER = 'continuousRaw2020plusV2';
export const FRAMES = Object.freeze(['5m', '10m', '1h', '4h', '1d', '1w', '1mo']);
export const PRE_FROM = '2020-03-01T00:00:00.000Z';
export const SEAM = '2024-10-12T00:00:00.000Z';
const FRAME_MS = { '5m': 300000, '10m': 600000, '1h': 3600000, '4h': 14400000, '1d': 86400000, '1w': 604800000 };
const RESOLUTION_OF = Object.fromEntries(Object.entries(RESOLUTIONS).map(([k, v]) => [v, k]));
const FIELDS = ['open', 'high', 'low', 'close'];
const sha = x => createHash('sha256').update(typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)).digest('hex');
const cursorFor = (frame, index) => index === 0 ? null : Buffer.from(`${frame}:${index}`).toString('base64url');

export function intervalEnd(startMs, frame) {
  if (frame === '1mo') { const d = new Date(startMs); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
  return startMs + FRAME_MS[frame];
}

export function priceBasis() {
  const basis = { schema: 'engine11.v2.price-basis.v1', view: 'CONTINUOUS_UNADJUSTED', adjustment: 'NONE',
    rollRule: 'SUNDAY_17_00_AMERICA_CHICAGO_BEFORE_MONDAY_LABEL_THIRD_FRIDAY_MINUS_4_DAYS',
    seam: SEAM, preRules: 'ENGINE11_PRE2024_UNADJUSTED_V1', postRules: 'ENGINE11_SERIES_V1_45A351F',
    completeness: 'NOMINAL_PERIOD_ENDS_AT_OR_BEFORE_ASOF', executionPriceAuthority: false };
  return { basis, priceBasisVersion: 'price-basis:' + sha(basis) };
}

/** Parse a Massive body keeping 19-digit window_start values exact (same as the original builders). */
export function parseBody(bytes) {
  const text = bytes.toString('utf8').replace(/("window_start"\s*:\s*)(\d{16,20})(?=\s*[,}])/g, '$1"$2"');
  return JSON.parse(text);
}

/**
 * Receipt files for one contract and resolution, in plan order, following each request's cursor chain.
 * Only receipts of the current plan are read; a missing receipt fails closed.
 */
export async function plannedReceiptFiles(receiptsRoot, full, resolution, asOfMs) {
  const files = [];
  for (const item of planRequests(full, { asOfMs }).filter(x => x.resolution === resolution)) {
    let url = requestUrl(item), guard = 0;
    while (url) {
      if (++guard > 40) throw Error('PAGINATION_LIMIT_' + full + '_' + resolution);
      const file = receiptPath(receiptsRoot, full, resolution, url);
      let receipt;
      try { receipt = JSON.parse(await readFile(file, 'utf8')); } catch { throw Error('RECEIPT_MISSING_' + full + '_' + resolution); }
      if (receipt.request !== url) throw Error('RECEIPT_REQUEST_MISMATCH_' + full + '_' + resolution);
      files.push({ file, receipt });
      url = receipt.nextUrl ?? null;
    }
  }
  return files;
}

const canonicalRaw = p => JSON.stringify(Object.fromEntries(Object.keys(p).sort().map(k => [k, p[k]])));

/** Build the selected rows of one contract, one frame, one segment. Returns rows ascending. */
export async function buildUnit({ receiptsRoot, full, frame, segment, fromMs, toMs, transitions, asOfMs, exclusions }) {
  const c = contract(full), resolution = RESOLUTION_OF[frame];
  const ex = r => { exclusions[r] = (exclusions[r] ?? 0) + 1; };
  const groups = new Map();
  for (const { receipt } of await plannedReceiptFiles(receiptsRoot, full, resolution, asOfMs)) {
    const bytes = Buffer.from(receipt.bodyBase64, 'base64');
    if (sha(bytes) !== receipt.bodySha256 || receipt.httpStatus !== 200 || receipt.contract !== full || receipt.resolution !== resolution) throw Error('RECEIPT_INTEGRITY_' + full + '_' + resolution);
    const payload = parseBody(bytes);
    if (!Array.isArray(payload.results)) throw Error('RECEIPT_BODY_' + full + '_' + resolution);
    const req = new URL(receipt.request), gte = req.searchParams.get('window_start.gte'), lt = req.searchParams.get('window_start.lt');
    for (const p of payload.results) {
      if (typeof p.window_start !== 'string' || !/^\d{16,20}$/.test(p.window_start)) { ex('BAD_TIMESTAMP'); continue; }
      if (segment === 'POST') {
        if (p.ticker !== c.ticker) { ex('CONTRACT_ALIAS_CONFLICT'); continue; }
        if (typeof p.session_end_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.session_end_date)) { ex('MALFORMED_IDENTITY'); continue; }
        if (gte && lt && (BigInt(p.window_start) < BigInt(gte) || BigInt(p.window_start) >= BigInt(lt))) { ex('SOURCE_START_OUTSIDE_REQUEST_BOUNDS'); continue; }
        if (!FIELDS.every(k => Number.isFinite(p[k])) || p.high < Math.max(p.open, p.close, p.low) || p.low > Math.min(p.open, p.close, p.high) || !Number.isFinite(p.volume) || p.volume < 0) { ex('MALFORMED_OHLCV'); continue; }
      }
      const ms = Number(BigInt(p.window_start) / 1000000n), end = intervalEnd(ms, frame);
      if (ms < fromMs || ms >= toMs) { ex('OUTSIDE_SEGMENT_WINDOW'); continue; }
      if (selectedContractAt(ms) !== full) { ex('OVERLAP_CONTRACT_NOT_SELECTED'); continue; }
      if (transitions.some(t => ms < t.effectiveMs && end > t.effectiveMs)) { ex('PERIOD_SPANS_ROLL'); continue; }
      if (segment === 'PRE') {
        if (p.ticker !== c.ticker || !['open', 'high', 'low', 'close', 'volume'].every(k => Number.isFinite(p[k])) || p.low > Math.min(p.open, p.close) || p.high < Math.max(p.open, p.close)) { ex('MALFORMED_OHLCV'); continue; }
      }
      const list = groups.get(p.window_start) ?? [];
      list.push(p);
      groups.set(p.window_start, list);
    }
  }
  const rows = [];
  for (const [ns, list] of groups) {
    const ambiguous = segment === 'POST'
      ? new Set(list.map(canonicalRaw)).size > 1 || new Set(list.map(p => p.session_end_date)).size > 1
      : new Set(list.map(p => JSON.stringify({ contract: full, session: p.session_end_date ?? null, prices: { open: p.open, high: p.high, low: p.low, close: p.close }, volume: p.volume, settlement: Number.isFinite(p.settlement_price) ? p.settlement_price : null }))).size > 1;
    if (ambiguous) { list.forEach(() => ex('AMBIGUOUS_SAME_START')); continue; }
    const p = list[0], ms = Number(BigInt(ns) / 1000000n), end = intervalEnd(ms, frame);
    if (end > asOfMs) { ex('INCOMPLETE_AT_ASOF'); continue; }
    rows.push({ frame, timestampUtc: new Date(ms).toISOString(), timestampNs: ns, nominalPeriodEndUtc: new Date(end).toISOString(),
      sourceContract: full, providerTicker: c.ticker, sourceSessionLabel: p.session_end_date ?? null,
      prices: { open: p.open, high: p.high, low: p.low, close: p.close }, volume: p.volume,
      settlementPrice: Number.isFinite(p.settlement_price) ? p.settlement_price : null, adjustment: 0,
      priceBasis: 'UNADJUSTED_RESEARCH', segment });
  }
  rows.sort((a, b) => a.timestampNs.padStart(20, '0') < b.timestampNs.padStart(20, '0') ? -1 : 1);
  return rows;
}

/** Units newest first: POST contracts (asOf back to ESZ2024), then PRE contracts (ESZ2024 back to ESH2020). */
export function units(asOfMs) {
  const pre = { segment: 'PRE', fromMs: Date.parse(PRE_FROM), toMs: Date.parse(SEAM) };
  const post = { segment: 'POST', fromMs: Date.parse(SEAM), toMs: asOfMs };
  const out = [];
  for (const seg of [post, pre]) {
    const transitions = transitionsBetween(seg.fromMs, seg.toMs);
    const first = selectedContractAt(seg.fromMs), last = selectedContractAt(seg.toMs - 1);
    for (const full of contractRange(first, last).reverse()) {
      out.push({ ...seg, full, transitions, windowFromMs: Math.max(seg.fromMs, switchInMs(full)), windowToMs: Math.min(seg.toMs, switchOutMs(full)) });
    }
  }
  return out;
}

/**
 * Build the full paged history into `outDir/FOLDER`. Two streaming passes per frame:
 * (1) rows newest-first into a scratch file + row-vector hash, (2) pages of 1000 rows.
 */
export async function buildHistory({ receiptsRoot, outDir, asOf, log = () => {}, unitList = null }) {
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(asOfMs) || asOfMs <= Date.parse(SEAM)) throw Error('INVALID_ASOF');
  const { basis, priceBasisVersion } = priceBasis();
  const dir = path.join(outDir, FOLDER), scratch = path.join(outDir, '.scratch');
  await rm(dir, { recursive: true, force: true }); await rm(scratch, { recursive: true, force: true });
  await mkdir(dir, { recursive: true, mode: 0o700 }); await mkdir(scratch, { recursive: true, mode: 0o700 });
  const frameSummary = {}, exclusions = {};
  for (const frame of FRAMES) {
    const scratchFile = path.join(scratch, frame + '.ndjson'), fh = await open(scratchFile, 'w', 0o600);
    const vector = createHash('sha256'); let count = 0, first = null, last = null, prev = null;
    const segments = {};
    for (const u of unitList ?? units(asOfMs)) {
      const rows = await buildUnit({ receiptsRoot, full: u.full, frame, segment: u.segment, fromMs: u.fromMs, toMs: u.toMs, transitions: u.transitions, asOfMs, exclusions: exclusions[frame] ??= {} });
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i], key = r.timestampNs.padStart(20, '0');
        if (prev !== null && key >= prev) throw Error('ROW_ORDER_OR_DUPLICATE_' + frame + '_' + r.timestampUtc);
        prev = key;
        const line = JSON.stringify(r);
        vector.update(line + '\n');
        await fh.write(line + '\n');
        count++; last ??= r.timestampUtc; first = r.timestampUtc;
        segments[u.segment] = (segments[u.segment] ?? 0) + 1;
      }
    }
    await fh.close();
    if (!count) throw Error('EMPTY_FRAME_' + frame);
    frameSummary[frame] = { rows: count, firstUtc: first, lastUtc: last, rowVectorSha256: vector.digest('hex'), segments };
    log(`frame ${frame}: ${count} rows`);
  }
  const identity = { schema: 'engine11.v2.dataset-identity.v1', priceBasisVersion, asOf: new Date(asOfMs).toISOString(), from: PRE_FROM,
    frames: Object.fromEntries(FRAMES.map(f => [f, { rows: frameSummary[f].rows, rowVectorSha256: frameSummary[f].rowVectorSha256 }])) };
  const datasetVersion = 'research-dataset:' + sha(identity);
  const catalog = { schema: 'engine2c.private-history-catalog.v2', view: 'UNADJUSTED', folder: FOLDER, datasetVersion, priceBasisVersion,
    asOf: identity.asOf, researchOnly: true, structuralEligible: false, executionPriceAuthority: false, frames: {} };
  let totalRows = 0, pageCount = 0;
  for (const frame of FRAMES) {
    const pages = []; let buffer = [], index = 0;
    const flush = async (nextCursor) => {
      const page = { schema: 'engine2c.private-history-page.v2', datasetVersion, priceBasisVersion, frame, direction: 'DESC',
        requestCursor: cursorFor(frame, index), nextCursor, researchOnly: true, structuralEligible: false, executionPriceAuthority: false, rows: buffer };
      const body = JSON.stringify(page), name = `${FOLDER}-${frame}-${String(index).padStart(4, '0')}.json`;
      await writeFile(path.join(dir, name), body, { mode: 0o600 });
      pages.push({ name, requestCursor: page.requestCursor, nextCursor, rows: buffer.length, sha256: sha(body) });
      buffer = []; index++;
    };
    const rl = createInterface({ input: createReadStream(path.join(scratch, frame + '.ndjson')), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line) continue;
      if (buffer.length === 1000) await flush(cursorFor(frame, index + 1));
      const r = JSON.parse(line);
      const id = 'engine11-v2:' + sha([frame, r.timestampNs, r.sourceContract, r.prices.open, r.prices.high, r.prices.low, r.prices.close, r.volume, r.sourceSessionLabel, r.settlementPrice]);
      buffer.push({ researchCandleId: id, ...r, priceBasisVersion, structuralEligible: false, executionPriceAuthority: false });
    }
    if (buffer.length) await flush(null);
    const s = frameSummary[frame];
    catalog.frames[frame] = { rows: s.rows, firstUtc: s.firstUtc, lastUtc: s.lastUtc, rowVectorSha256: s.rowVectorSha256, segments: s.segments, pages };
    totalRows += s.rows; pageCount += pages.length;
  }
  const catalogBytes = JSON.stringify(catalog, null, 1);
  await writeFile(path.join(dir, FOLDER + '-catalog.json'), catalogBytes, { mode: 0o600 });
  const manifest = { schema: 'engine11.v2.build-manifest.v1', datasetVersion, priceBasisVersion, basis, identity, totalRows, pageCount,
    catalogSha256: sha(catalogBytes), exclusions, researchOnly: true, structuralEligible: false, executionPriceAuthority: false };
  await writeFile(path.join(dir, 'engine11-v2-manifest.json'), JSON.stringify(manifest, null, 1), { mode: 0o600 });
  await rm(scratch, { recursive: true, force: true });
  return manifest;
}
