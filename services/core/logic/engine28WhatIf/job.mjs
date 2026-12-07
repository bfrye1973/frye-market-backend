// Engine 28 What-If Log — job (runs as a low-priority child process; SHADOW — not traded).
//   node services/core/logic/engine28WhatIf/job.mjs [--trigger SCHEDULE|JOURNAL_CHANGE]
// Reads (GET only, this server): /api/v1/trade-journal (Strategy 1 PAPER) and /api/v1/futures/ohlc 1m;
// plus the shared ES bar archive on the disk when present, and the owner zones file (read-only).
// Writes only the What-If log (whatIfStore.js). No order, journal or trading authority.
import fs from "node:fs";
import path from "node:path";
import { setPriority } from "node:os";
import { fileURLToPath } from "node:url";
import { archiveRoot, readArchive, sessionDateAz } from "../barArchive/esBarArchive.js";
import { STRATEGY1_ID } from "./whatIfCore.js";
import { DEFAULT_FROM, mergeBars, runWhatIf } from "./whatIfRun.js";
import { readWhatIfLog, whatIfFile, writeWhatIfLog } from "./whatIfStore.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OWNER_ZONES_FILE = path.resolve(here, "../../data/es-smz-manual-zones.txt");
const BAR_LIMIT = 4000;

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
  const live = await getJson(`${base}/api/v1/futures/ohlc?symbol=ES&timeframe=1m&limit=${BAR_LIMIT}`);
  const liveBars = Array.isArray(live) ? live : live?.bars || [];
  const root = archiveRoot(env);
  const archived = root ? readArchive({ root, tf: "1m", from: sessionDateAz(Math.floor(Date.parse(from) / 1000)) }) : [];
  const nowMs = Date.now();
  const bars = mergeBars([archived, liveBars], Math.floor(nowMs / 1000));
  let ownerZonesText = "";
  try { ownerZonesText = fs.readFileSync(OWNER_ZONES_FILE, "utf8"); } catch {}
  const file = whatIfFile(env);
  const prev = readWhatIfLog(file);
  if (prev.status === "CORRUPT") console.error("[engine28-what-if] existing log unreadable; rebuilding (old file kept as .corrupt)");
  if (prev.status === "CORRUPT") { try { fs.copyFileSync(file, `${file}.corrupt`); } catch {} }
  const halfwayBreakeven = String(env.ENGINE9_HALFWAY_BREAKEVEN_DISABLED || "") !== "1";
  const log = runWhatIf({ trades, bars, ownerZonesText, prevLog: prev.log, nowMs, from, halfwayBreakeven, trigger });
  writeWhatIfLog(file, log);
  console.log(`[engine28-what-if] ${trigger} ok trades=${log.counts.strategy1Trades} computed=${log.counts.computed} keptFinal=${log.counts.keptFinal} bars=${bars.length} archived=${archived.length}`);
}

main().catch((e) => {
  console.error("[engine28-what-if] run failed:", String(e?.message || e).slice(0, 300));
  process.exitCode = 1;
});
