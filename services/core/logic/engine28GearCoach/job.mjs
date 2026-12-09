// Engine 28 Gear Coach — job (low-priority child process; RECORD ONLY — no trading effect).
//   node services/core/logic/engine28GearCoach/job.mjs [--trigger SCHEDULE|JOURNAL_CHANGE]
// Reads (GET only, this server, one request at a time): /api/v1/trade-journal (Strategy 1 PAPER),
// /api/v1/futures/market-meter, /api/v1/engine25/full-dashboard, /live/hourly, /api/v1/futures/ohlc;
// Rebuilds read the trade's own contract only (explicit symbol, Sentinel #721).
// plus, on the server disk, the shared ES bar archive (10m, same contract only), the Engine 25 distribution history and the
// Replay snapshots (engine25Context). Writes only the Gear Coach log (gearCoachStore.js).
// Never places, cancels or retries an order; never writes the journal; not part of the trading cycle.
import fs from "node:fs";
import path from "node:path";
import { setPriority } from "node:os";
import { archiveRoot, readArchive, sessionDateAz } from "../barArchive/esBarArchive.js";
import { DEFAULT_FROM, STRATEGY1_ID } from "./gearCoachCore.js";
import { runGearCoach } from "./gearCoachRun.js";
import { TFS, loadContractBars, archiveContractAt } from "./gearCoachBars.js";
import { gearCoachEnabled, gearCoachFile, readGearCoachLog, writeGearCoachLog } from "./gearCoachStore.js";

// Bars for the "minutes since" look-back (live): the 260-bar window plus the look-back span.
const LIVE_LIMIT = { "10m": 600, "30m": 450, "1h": 400, "4h": 400, "1d": 330 };

function baseUrl(env) {
  const port = Number(env.ENGINE28_GEAR_COACH_PORT || env.PORT) || 10000;
  return String(env.CORE_BASE_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
}

async function getJson(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 30000);
  try {
    const res = await fetch(url, { headers: { accept: "application/json", "Cache-Control": "no-store" }, signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${new URL(url).pathname}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function getJsonOrNull(url) {
  try { return await getJson(url); } catch { return null; }
}

function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function azDateHHMM(ms) {
  const az = new Date(ms - 7 * 3600e3); // Arizona: UTC-7, no DST
  return { date: az.toISOString().slice(0, 10), hhmm: az.toISOString().slice(11, 16).replace(":", "") };
}

/** engine25Context from the latest Replay snapshot at or before the event, at most 15 minutes earlier. */
export function makeReplayEngine25Finder(env) {
  const base = String(env.REPLAY_DATA_DIR || "").trim().replace(/\/+$/, "");
  if (!base) return () => null;
  const root = path.join(base, "replay", "es");
  const listCache = new Map();
  return (eventMs) => {
    const { date, hhmm } = azDateHHMM(eventMs);
    if (!listCache.has(date)) {
      let files = [];
      try { files = fs.readdirSync(path.join(root, date)).filter((f) => /^\d{4}\.json$/.test(f)).sort(); } catch {}
      listCache.set(date, files);
    }
    const pick = listCache.get(date).filter((f) => f.slice(0, 4) <= hhmm).pop();
    if (!pick) return null;
    const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(2, 4));
    if (mins(hhmm) - mins(pick) > 15) return null;
    const snap = readJsonFile(path.join(root, date, pick));
    return snap?.engine25Context ? { at: `${date} ${pick.slice(0, 2)}:${pick.slice(2, 4)} AZ`, engine25Context: snap.engine25Context } : null;
  };
}

async function main() {
  try { setPriority(10); } catch {}
  const env = process.env;
  if (!gearCoachEnabled(env)) { console.log("[engine28-gear-coach] disabled (ENGINE28_GEAR_COACH_ENABLED is off); nothing written"); return; }
  const args = process.argv.slice(2);
  const trigger = args.includes("--trigger") ? args[args.indexOf("--trigger") + 1] : "SCHEDULE";
  const from = env.ENGINE28_GEAR_COACH_FROM || DEFAULT_FROM;
  const base = baseUrl(env);
  const journal = await getJson(`${base}/api/v1/trade-journal?strategyId=${encodeURIComponent(STRATEGY1_ID)}&accountMode=PAPER`);
  const trades = Array.isArray(journal) ? journal : journal?.trades || [];
  const file = gearCoachFile(env);
  const prev = readGearCoachLog(file);
  if (prev.status === "CORRUPT") { try { fs.copyFileSync(file, `${file}.corrupt`); } catch {} console.error("[engine28-gear-coach] existing log unreadable; rebuilding (old file kept as .corrupt)"); }

  // Trade contracts also live in a small side file, so a rebuild after a corrupt log keeps each trade's contract.
  const sideFile = path.join(path.dirname(file), "trade-contracts.json");
  const side = readJsonFile(sideFile);
  const prevLog = prev.log ? { ...prev.log, tradeContracts: { ...(side?.tradeContracts || {}), ...(prev.log.tradeContracts || {}) } }
    : side?.tradeContracts ? { records: {}, tradeContracts: side.tradeContracts } : null;

  const ohlc = async (symbol, tf, limit) => getJson(`${base}/api/v1/futures/ohlc?symbol=${encodeURIComponent(symbol)}&timeframe=${tf}&limit=${limit}&debug=1`);
  const root = archiveRoot(env);
  let archived10m = null;
  const archive10m = () => {
    if (archived10m === null) archived10m = root ? readArchive({ root, tf: "10m", from: sessionDateAz(Math.floor(Date.parse(from) / 1000) - 5 * 86400) }) : [];
    return archived10m;
  };

  const captureLive = async () => {
    const meter = await getJson(`${base}/api/v1/futures/market-meter?symbol=ES`);
    const nowMs = Date.now();
    const fullDashboard = await getJsonOrNull(`${base}/api/v1/engine25/full-dashboard`);
    const hourly = await getJsonOrNull(`${base}/live/hourly`);
    const bars = {};
    let contract = null;
    for (const tf of TFS) {
      try { const r = await ohlc("ES", tf, LIVE_LIMIT[tf]); bars[tf] = r?.bars || null; contract = contract || r?.resolvedSymbol || null; } catch { bars[tf] = null; }
    }
    return { meter, fullDashboard, hourly, bars, contract, nowMs };
  };

  const currentContract = async () => (await getJson(`${base}/api/v1/futures/ohlc?symbol=ES&timeframe=1m&fastSignalProbe=1&debug=1`))?.resolvedSymbol || null;

  const loadRebuildInputs = async (contract) => {
    const { bars, barsContract, fullHistory, reads } = await loadContractBars({ contract, ohlc, archived10m: archive10m() });
    console.log(`[engine28-gear-coach] rebuild bars ${contract}: ${reads.join(",")}`);
    const distFile = env.ENGINE25_DISTRIBUTION_HISTORY_FILE || "/var/data/replay/engine25-distribution-v2-history.json";
    return { bars, barsContract, fullHistory, distributionHistory: readJsonFile(distFile), replayEngine25At: makeReplayEngine25Finder(env) };
  };

  const log = await runGearCoach({ trades, prevLog, nowMs: Date.now(), from, captureLive, loadRebuildInputs, currentContract,
    archiveContractAt: (ms) => archiveContractAt(archive10m(), ms), trigger, log: (m) => console.error(m) });
  writeGearCoachLog(file, log);
  writeGearCoachLog(sideFile, { records: {}, tradeContracts: log.tradeContracts });
  const c = log.counts;
  console.log(`[engine28-gear-coach] ${trigger} ok trades=${c.strategy1Trades} events=${c.events} kept=${c.kept} live=${c.live} rebuilt=${c.rebuilt} approx=${c.approx} failed=${c.failed}`);
}

main().catch((e) => {
  console.error("[engine28-gear-coach] run failed:", String(e?.message || e).slice(0, 300));
  process.exitCode = 1;
});
