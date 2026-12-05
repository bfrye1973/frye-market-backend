// Engine 11 history v2 — Massive per-contract acquisition with hashed original-body receipts.
// Resumable: a receipt already saved for the same request URL is reused, never re-downloaded.
// The API key is sent only as a Bearer header; it is never written to disk or logs.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { contract, switchInMs, switchOutMs } from './contracts.js';

export const API_ORIGIN = 'https://api.massive.com';
export const RESOLUTIONS = Object.freeze({ '5min': '5m', '10min': '10m', '1hour': '1h', '4hour': '4h', '1session': '1d', '1week': '1w', '1month': '1mo' });
const DAY = 86400000;
const sha = b => createHash('sha256').update(b).digest('hex');

/**
 * Request windows for one physical contract, matching the Dec 4 2026 Phase A/B capture:
 * intraday from 7 days before its switch-in to 7 days after its switch-out; daily from 21 days
 * before; weekly/monthly ±35 days. Capped at `asOfMs`. Step sizes keep each response small.
 */
export function planRequests(full, { asOfMs }) {
  contract(full);
  const sp = switchInMs(full), sx = switchOutMs(full);
  const plan = [
    ['5min', sp - 7 * DAY, sx + 7 * DAY, 7], ['10min', sp - 7 * DAY, sx + 7 * DAY, 14],
    ['1hour', sp - 7 * DAY, sx + 7 * DAY, 28], ['4hour', sp - 7 * DAY, sx + 7 * DAY, 28],
    ['1session', sp - 21 * DAY, sx + 7 * DAY, 400], ['1week', sp - 35 * DAY, sx + 35 * DAY, 400],
    ['1month', sp - 35 * DAY, sx + 35 * DAY, 400],
  ];
  const out = [];
  for (const [resolution, from0, to0, stepDays] of plan) {
    const from = Math.floor(from0 / DAY) * DAY, to = Math.min(Math.ceil(to0 / DAY) * DAY, asOfMs);
    for (let s = from; s < to; s += stepDays * DAY) {
      const e = Math.min(s + stepDays * DAY, to);
      out.push({ contract: full, resolution, fromMs: s, toMs: e });
    }
  }
  return out;
}

export function requestUrl({ contract: full, resolution, fromMs, toMs }) {
  const u = new URL('/futures/v1/aggs/' + contract(full).ticker, API_ORIGIN);
  u.searchParams.set('resolution', resolution);
  u.searchParams.set('window_start.gte', String(BigInt(fromMs) * 1000000n));
  u.searchParams.set('window_start.lt', String(BigInt(toMs) * 1000000n));
  u.searchParams.set('limit', '50000');
  u.searchParams.set('sort', 'window_start.asc');
  return u.toString();
}

export function receiptPath(root, full, resolution, url) {
  return path.join(root, full, resolution, sha(url).slice(0, 32) + '.json');
}

function safeCursor(next) {
  const u = new URL(next);
  if (u.origin !== API_ORIGIN || u.searchParams.has('apiKey') || u.searchParams.has('apikey')) throw Error('UNSAFE_CURSOR_URL');
  return u.toString();
}

/**
 * Download every page of every planned request for the given contracts.
 * `fetchImpl` and `sleep` are injectable for tests. Returns counts only.
 */
export async function acquireContracts({ contracts, receiptsRoot, apiKey, asOfMs, fetchImpl = fetch,
  sleep = ms => new Promise(r => setTimeout(r, ms)), paceMs = 250, log = () => {} }) {
  if (typeof apiKey !== 'string' || apiKey.length < 16) throw Error('MASSIVE_KEY_REQUIRED');
  const stats = { requests: 0, reused: 0, saved: 0, retries: 0, failures: [] };
  for (const full of contracts) {
    for (const item of planRequests(full, { asOfMs })) {
      let url = requestUrl(item), page = 0;
      while (url) {
        if (++page > 40) throw Error('PAGINATION_LIMIT_' + full + '_' + item.resolution);
        const file = receiptPath(receiptsRoot, full, item.resolution, url);
        let saved = null;
        try { saved = JSON.parse(await readFile(file, 'utf8')); } catch {}
        if (saved && saved.httpStatus === 200 && sha(Buffer.from(saved.bodyBase64, 'base64')) === saved.bodySha256 && saved.request === url) {
          stats.reused++;
          url = saved.nextUrl ? safeCursor(saved.nextUrl) : null;
          continue;
        }
        let res = null, body = null;
        for (let attempt = 0; attempt < 5; attempt++) {
          stats.requests++;
          try {
            res = await fetchImpl(url, { headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(60000) });
            body = Buffer.from(await res.arrayBuffer());
          } catch (e) { res = null; }
          if (res && ![429, 500, 502, 503, 504].includes(res.status)) break;
          stats.retries++;
          await sleep(2000 * 2 ** attempt);
        }
        if (!res) { stats.failures.push({ contract: full, resolution: item.resolution, status: 'NETWORK' }); break; }
        if (res.status !== 200) { stats.failures.push({ contract: full, resolution: item.resolution, status: res.status }); break; }
        let parsed;
        try { parsed = JSON.parse(body.toString('utf8')); } catch { stats.failures.push({ contract: full, resolution: item.resolution, status: 'UNPARSEABLE' }); break; }
        const nextUrl = parsed.next_url ? safeCursor(parsed.next_url) : null;
        const receipt = { schema: 'engine11.v2.massive-receipt.v1', provider: 'MASSIVE_FUTURES', contract: full, resolution: item.resolution,
          request: url, page, observedAt: new Date().toISOString(), httpStatus: 200, nextUrl,
          rowCount: Array.isArray(parsed.results) ? parsed.results.length : 0, bodySha256: sha(body), bodyBase64: body.toString('base64') };
        await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        await writeFile(file + '.tmp', JSON.stringify(receipt), { mode: 0o600 });
        await rename(file + '.tmp', file);
        stats.saved++;
        url = nextUrl;
        await sleep(paceMs);
      }
    }
    log(`contract ${full} done: requests ${stats.requests}, reused ${stats.reused}, failures ${stats.failures.length}`);
  }
  return stats;
}
