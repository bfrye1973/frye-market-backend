// Engine 28 Backtester — retest limit replay (#645). RESEARCH ONLY.
//
// Walks the Replay snapshots (GET only) and keeps a compact record per check: price,
// Engine 3 v5 handoff call, Engine 3 v7 shadow call (when published), zone and wave-end kill.
// Records are cached OUTSIDE the repo (default /tmp/engine28-retest-limit/calls). Never commit them.
//
// Usage: node scripts/research/engine28RetestLimit/fetchCalls.mjs [--cache DIR] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
//        [--pause MS]   (pause between requests; default 250)
// One request at a time with a pause, so the live backend is not slowed.
import fs from "node:fs";
import path from "node:path";
import { extractCheck } from "./retestLimit.core.js";

const BASE = process.env.BACKEND_BASE || "https://frye-market-backend-1.onrender.com";
const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const CACHE = path.join(arg("--cache", "/tmp/engine28-retest-limit"), "calls");
const FROM = arg("--from", "2026-11-17");
const TO = arg("--to", new Date().toISOString().slice(0, 10));
const PAUSE_MS = Number(arg("--pause", "250"));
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
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    yield new Date(t).toISOString().slice(0, 10);
  }
}

async function main() {
  for (const date of days(FROM, TO)) {
    const file = path.join(CACHE, `${date}.jsonl`);
    const done = new Set();
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        if (line.trim()) done.add(JSON.parse(line).hhmm);
      }
    }
    const body = await getJson(`${BASE}/api/v1/replay/es/times?date=${date}`);
    const times = body?.times || [];
    if (!times.length) continue;
    let n = 0;
    for (const hhmm of times) {
      if (done.has(hhmm)) continue;
      const snap = await getJson(`${BASE}/api/v1/replay/es/snapshot?date=${date}&time=${hhmm}`).catch((e) => {
        console.error(`${date} ${hhmm}: ${e.message}`);
        return null;
      });
      const rec = snap ? extractCheck(snap) : null;
      fs.appendFileSync(file, `${JSON.stringify({ date, hhmm, ...(rec || { missing: true }) })}\n`);
      n += 1;
      await sleep(PAUSE_MS);
    }
    console.error(`${date}: ${times.length} times, ${n} fetched`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
