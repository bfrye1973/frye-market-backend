// Engine 28 Backtester — opposite-side evidence veto (#446). RESEARCH ONLY. GET requests only.
//
// Walks the Replay snapshots and keeps one compact record per check (extract.js) in
// CACHE/checks/YYYY-MM-DD.jsonl (default /tmp/e28wv). Never commit the cache.
// At most 2 requests in flight (owner load rule), with a pause between requests.
//
// Usage: node scripts/research/engine28WaveVeto/fetchChecks.mjs --from 2026-12-02 --to 2026-12-06 [--cache DIR] [--pause MS]
import fs from "node:fs";
import path from "node:path";
import { extractWaveVetoCheck } from "./extract.js";

const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const CACHE = path.join(arg("--cache", "/tmp/e28wv"), "checks");
const FROM = arg("--from", "2026-12-02");
const TO = arg("--to", new Date().toISOString().slice(0, 10));
const PAUSE_MS = Number(arg("--pause", "200"));
const CONCURRENCY = 2;
fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000), headers: { "accept-encoding": "gzip" } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(2000 * (i + 1));
    }
  }
  return null;
}

function* days(from, to) {
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    yield new Date(t).toISOString().slice(0, 10);
  }
}

async function main() {
  for (const date of days(FROM, TO)) {
    const file = path.join(CACHE, `${date}.jsonl`);
    const done = new Set();
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) if (line.trim()) done.add(JSON.parse(line).hhmm);
    }
    const body = await getJson(`${BASE}/api/v1/replay/es/times?date=${date}`);
    const todo = (body?.times || []).filter((t) => !done.has(t));
    let n = 0;
    const worker = async () => {
      while (todo.length) {
        const hhmm = todo.shift();
        const snap = await getJson(`${BASE}/api/v1/replay/es/snapshot?date=${date}&time=${hhmm}&strategyId=intraday_scalp@10m`).catch((e) => {
          console.error(`${date} ${hhmm}: ${e.message}`);
          return null;
        });
        const rec = snap ? extractWaveVetoCheck(snap) : null;
        fs.appendFileSync(file, `${JSON.stringify({ date, hhmm, ...(rec || { missing: true }) })}\n`);
        n += 1;
        await sleep(PAUSE_MS);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    console.error(`${date}: ${(body?.times || []).length} times, ${n} fetched`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
