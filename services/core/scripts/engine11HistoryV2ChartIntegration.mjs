// Engine 11 history v2 — chart integration check (run privately; licensed pages are never in the repo).
// Serves an installed v2 page folder through the REAL backend route (auth included) on localhost, then
// loads every frame through the REAL frontend adapter (Frye-Dashboard engine11HistoricalAdapter.js),
// which enforces the frontend pins and expected row counts.
// Usage: node engine11HistoryV2ChartIntegration.mjs <engine11Root> <path/to/engine11HistoricalAdapter.js>
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeEngine2cResearchRoute } from '../routes/engine2cResearchHistory.js';

const [, , engine11Root, adapterPath] = process.argv;
const key = randomBytes(24).toString('hex');
const route = makeEngine2cResearchRoute({ settings: { ENGINE2C_HISTORY_ENABLED: 'true', ENGINE2C_HISTORY_LICENSED: 'true', ENGINE2C_HISTORY_OWNER_KEY: key, ENGINE11_HISTORY_ROOT: engine11Root } });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const shimReq = { method: req.method, query: Object.fromEntries(u.searchParams), headers: req.headers, ip: '127.0.0.1', get: h => req.headers[h.toLowerCase()] };
  let status = 200;
  const shimRes = { setHeader: (k, v) => res.setHeader(k, v), removeHeader: k => res.removeHeader(k), status: s => { status = s; return shimRes; },
    send: b => { res.statusCode = status; res.end(b); } };
  await route(shimReq, shimRes);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const realFetch = globalThis.fetch;
let requests = 0;
globalThis.fetch = (url, opts) => { requests++; return realFetch(String(url).replace('https://frye-market-backend-1.onrender.com', base), { ...opts, cache: undefined, credentials: undefined }); };

const dir = await mkdtemp(path.join(tmpdir(), 'adapter-'));
await copyFile(adapterPath, path.join(dir, 'adapter.mjs'));
const A = await import(path.join(dir, 'adapter.mjs'));
const report = { frames: {}, totalRows: 0, totalPages: 0 };
for (const frame of ['5m', '10m', '1h', '4h', '1d', '1w', '1mo']) {
  const r = await A.fetchEngine11ContinuousUnadjusted2020PlusAll({ frame, accessKey: key, includeProvenance: false });
  report.frames[frame] = { rows: r.rows, pages: r.pages, first: new Date(r.firstTime * 1000).toISOString(), last: new Date(r.lastTime * 1000).toISOString() };
  report.totalRows += r.rows; report.totalPages += r.pages;
}
const expect = async (fn, re) => { try { await fn(); return 'NOT_REJECTED'; } catch (e) { return re.test(e.message) ? 'rejected:' + e.message : 'WRONG:' + e.message; } };
report.wrongKey = await expect(() => A.fetchEngine11ContinuousUnadjusted2020PlusPage({ frame: '1d', accessKey: 'wrong' }), /ACCESS_REJECTED/);
report.noKey = await expect(() => A.fetchEngine11ContinuousUnadjusted2020PlusPage({ frame: '1d' }), /ACCESS_REQUIRED/);
report.legacyDatasetNotServedFromV2 = await expect(() => A.fetchEngine11ContinuousUnadjustedPage({ frame: '1d', accessKey: key }), /HTTP_(404|503)|PAGE_CONTRACT/);
report.httpRequests = requests;
// Assertions: any failure exits non-zero.
const { ENGINE11_V2_PINS: P } = await import('../logic/engine11/historyV2/pins.js');
const failures = [];
for (const [f, n] of Object.entries(P.frameRows)) if (report.frames[f]?.rows !== n) failures.push(`rows ${f} ${report.frames[f]?.rows} != ${n}`);
if (report.totalRows !== P.totalRows) failures.push(`totalRows ${report.totalRows} != ${P.totalRows}`);
if (report.totalPages !== P.pageCount) failures.push(`totalPages ${report.totalPages} != ${P.pageCount}`);
for (const k of ['wrongKey', 'noKey', 'legacyDatasetNotServedFromV2']) if (!String(report[k]).startsWith('rejected:')) failures.push(`${k}: ${report[k]}`);
report.result = failures.length ? 'FAIL' : 'PASS';
report.failures = failures;
console.log(JSON.stringify(report, null, 1));
server.close();
process.exitCode = failures.length ? 1 : 0;
