// Gear Coach — fetch compact Replay check records. RESEARCH ONLY. GET requests only.
// Walks /api/v1/replay/es/times and /snapshot?strategyId=intraday_scalp@10m (smaller body), at most
// 2 requests at a time, and appends one compact record per check to <cache>/checks/YYYY-MM-DD.jsonl.
// Records already cached (for example copied from the PR #697 buffer-stop cache) are kept unless they
// carry no Engine 3 read (missing / farFromZones), which are fetched again.
// The cache lives OUTSIDE the repo (default /tmp/gc-intraday). Never commit it.
//
// Usage: node scripts/research/engine28GearCoach/fetchChecks.mjs [--from 2026-11-30] [--to YYYY-MM-DD] [--cache DIR]
import fs from "node:fs";
import path from "node:path";
import { extractCheck, needsRefetch } from "./replayChecks.core.js";

const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CACHE = path.join(arg("--cache", "/tmp/gc-intraday"), "checks");
const FROM = arg("--from", "2026-11-30");
const TO = arg("--to", new Date().toISOString().slice(0, 10));
const CONC = Math.min(2, Number(arg("--concurrency", "2")) || 1);
fs.mkdirSync(CACHE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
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
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) yield new Date(t).toISOString().slice(0, 10);
}
function readJsonl(file) {
  const m = new Map();
  if (!fs.existsSync(file)) return m;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); const old = m.get(r.hhmm); if (!old || needsRefetch(old)) m.set(r.hhmm, r); } catch { /* torn line */ }
  }
  return m;
}

async function main() {
  let fetched = 0;
  for (const date of days(FROM, TO)) {
    const file = path.join(CACHE, `${date}.jsonl`);
    const done = readJsonl(file);
    const body = await getJson(`${BASE}/api/v1/replay/es/times?date=${date}`).catch(() => null);
    const times = body?.times || [];
    const todo = times.filter((hhmm) => needsRefetch(done.get(hhmm)));
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const hhmm = todo[i++];
        const snap = await getJson(`${BASE}/api/v1/replay/es/snapshot?date=${date}&time=${hhmm}&strategyId=intraday_scalp@10m`).catch((e) => { console.error(`${date} ${hhmm}: ${e.message}`); return null; });
        const rec = snap ? extractCheck(snap) : { missing: true };
        fs.appendFileSync(file, `${JSON.stringify({ date, hhmm, ...rec })}\n`);
        fetched += 1;
      }
    };
    await Promise.all(Array.from({ length: CONC }, worker));
    console.error(`${date}: ${times.length} checks, ${todo.length} fetched`);
  }
  console.error(`done, ${fetched} snapshots fetched`);
}

main().catch((e) => { console.error(e); process.exit(1); });
