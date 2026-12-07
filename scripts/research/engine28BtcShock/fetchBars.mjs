// Engine 28 Backtester — fetch BTC / ES / VIX bars into a cache OUTSIDE the repo. GET requests only.
// Usage: node scripts/research/engine28BtcShock/fetchBars.mjs [cacheDir=/tmp/e28btc] [base=https://frye-market-backend-1.onrender.com]
// (behind a proxy: NODE_USE_ENV_PROXY=1)
//
// Sources (no credentials needed or sent):
//   BTC: /api/v1/futures/ohlc?symbol=BTC  (CME Bitcoin futures, front month, via the backend's Polygon/Massive provider)
//   ES:  /api/v1/futures/ohlc?symbol=ES
//   VIX: /api/v1/ohlc?symbol=I:VIX
// The 10m route keeps ~14 days, the 1h futures route ~90 days, the 1h index route ~180 days.
// Never commit the cache: it is licensed market data.

import fs from "node:fs";
import path from "node:path";

const cache = process.argv[2] || "/tmp/e28btc";
const base = process.argv[3] || "https://frye-market-backend-1.onrender.com";
if (path.resolve(cache).startsWith(path.resolve(process.cwd()))) {
  console.error("refusing: cache dir must be outside the repo");
  process.exit(1);
}
fs.mkdirSync(cache, { recursive: true });

const jobs = [
  ["BTC_10m.json", "/api/v1/futures/ohlc?symbol=BTC&timeframe=10m&limit=50000"],
  ["BTC_1h.json", "/api/v1/futures/ohlc?symbol=BTC&timeframe=1h&limit=50000"],
  ["ES_10m.json", "/api/v1/futures/ohlc?symbol=ES&timeframe=10m&limit=50000"],
  ["ES_1h.json", "/api/v1/futures/ohlc?symbol=ES&timeframe=1h&limit=50000"],
  ["VIX_1h.json", "/api/v1/ohlc?symbol=I:VIX&timeframe=1h&limit=5000"],
];

for (const [file, p] of jobs) {
  const r = await fetch(base + p, { headers: { accept: "application/json" } });
  const j = await r.json();
  if (!Array.isArray(j)) { console.error(file, "not an array:", JSON.stringify(j).slice(0, 200)); continue; }
  fs.writeFileSync(path.join(cache, file), JSON.stringify(j));
  console.log(file, j.length, "bars");
  await new Promise((res) => setTimeout(res, 15000)); // stay far under the provider's per-minute limit
}
