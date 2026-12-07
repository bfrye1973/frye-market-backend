// Engine 28 What-If Log — job (runs as a low-priority child process; SHADOW — not traded).
//   node services/core/logic/engine28WhatIf/job.mjs [--trigger SCHEDULE|JOURNAL_CHANGE]
// Reads (GET only, this server): /api/v1/trade-journal (Strategy 1 PAPER) and /api/v1/futures/ohlc 1m
// (newest bars only each run; 1m bars cached between runs on the server disk, whatIfBars.js);
// plus the shared ES bar archive on the disk when present, and the owner zones file (read-only).
// Writes only the What-If log (whatIfStore.js). No order, journal or trading authority.
import fs from "node:fs";
import path from "node:path";
import { setPriority } from "node:os";
import { fileURLToPath } from "node:url";
import { archiveRoot, readArchive, sessionDateAz } from "../barArchive/esBarArchive.js";
import { STRATEGY1_ID } from "./whatIfCore.js";
import { DEFAULT_FROM, mergeBars, runWhatIf } from "./whatIfRun.js";
import { readWhatIfLog, whatIfDir, whatIfFile, writeWhatIfLog } from "./whatIfStore.js";
import { cachedBars, normalizeBarCache, refreshBarCache } from "./whatIfBars.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OWNER_ZONES_FILE = path.resolve(here, "../../data/es-smz-manual-zones.txt");

function baseUrl(env) {
  const port = Number(env.ENGINE28_WHAT_IF_PORT || env.PORT) || 10000;
  return String(env.CORE_BASE_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

async function getJson(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 20000);
  try {
    const res = await fetch(url, { headers: { accept: "application/json", "Cache-Control": "no-store" }, signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function main() {
  try { setPriority(10); } catch {}
  const env = process.env;
  const args = process.argv.slice(2);
  const trigger = args.includes("--trigger") ? args[args.indexOf("--trigger") + 1] : "SCHEDULE";
  const from = env.ENGINE28_WHAT_IF_FROM || DEFAULT_FROM;
  const base = baseUrl(env);
  const journal = await getJson(`${base}/api/v1/trade-journal?strategyId=${encodeURIComponent(STRATEGY1_ID)}&accountMode=PAPER`);
  const trades = Array.isArray(journal) ? journal : journal?.trades || [];
  const file = whatIfFile(env);
  const prev = readWhatIfLog(file);
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  // Bars are needed only for trades still being simulated (final records are kept as they are).
  const open = Object.values(prev.log?.trades || {}).filter((r) => !r.final);
  const finalIds = new Set(Object.values(prev.log?.trades || {}).filter((r) => r.final).map((r) => r.tradeId));
  const pending = trades.filter((t) => !finalIds.has(t.tradeId)).map((t) => Date.parse(t?.entry?.time)).filter((ms) => ms >= Date.parse(from));
  const earliest = Math.min(nowMs - 3 * 86400e3, ...pending, ...open.map((r) => Date.parse(r.entryTime)).filter(Number.isFinite));
  const keepFromSec = Math.floor(earliest / 1000) - 3600;
  const cacheFile = path.join(whatIfDir(env), "bars-1m-cache.json");
  let cache;
  try { cache = normalizeBarCache(JSON.parse(fs.readFileSync(cacheFile, "utf8"))); } catch { cache = normalizeBarCache(null); }
  let refresh = { reads: ["none"] };
  if (pending.length || open.length) try {
    refresh = await refreshBarCache({ cache, getJson, base, nowMs, keepFromSec, extraContracts: open.map((r) => r.bars?.contract).filter(Boolean) });
  } catch (e) {
    console.error("[engine28-what-if] bar refresh failed; using cached bars:", String(e?.message || e).slice(0, 200));
  }
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile + ".tmp", JSON.stringify(cache), { mode: 0o600 });
  fs.renameSync(cacheFile + ".tmp", cacheFile);
  const root = archiveRoot(env);
  const archived = root ? readArchive({ root, tf: "1m", from: sessionDateAz(keepFromSec) }) : [];
  const bars = mergeBars([archived, cachedBars(cache)], nowSec);
  let ownerZonesText = "";
  try { ownerZonesText = fs.readFileSync(OWNER_ZONES_FILE, "utf8"); } catch {}
  if (prev.status === "CORRUPT") console.error("[engine28-what-if] existing log unreadable; rebuilding (old file kept as .corrupt)");
  if (prev.status === "CORRUPT") { try { fs.copyFileSync(file, `${file}.corrupt`); } catch {} }
  const halfwayBreakeven = String(env.ENGINE9_HALFWAY_BREAKEVEN_DISABLED || "") !== "1";
  const log = runWhatIf({ trades, bars, ownerZonesText, prevLog: prev.log, nowMs, from, halfwayBreakeven, trigger });
  writeWhatIfLog(file, log);
  console.log(`[engine28-what-if] ${trigger} ok trades=${log.counts.strategy1Trades} computed=${log.counts.computed} keptFinal=${log.counts.keptFinal} bars=${bars.length} archived=${archived.length} reads=${refresh.reads.join(",")}`);
}

main().catch((e) => {
  console.error("[engine28-what-if] run failed:", String(e?.message || e).slice(0, 300));
  process.exitCode = 1;
});
