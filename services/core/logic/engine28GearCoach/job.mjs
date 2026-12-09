// Engine 28 Gear Coach — job (low-priority child process; RECORD ONLY — no trading effect).
//   node services/core/logic/engine28GearCoach/job.mjs [--trigger SCHEDULE|JOURNAL_CHANGE]
// Reads (GET only, this server, one request at a time): /api/v1/trade-journal (Strategy 1 PAPER),
// /api/v1/futures/market-meter, /api/v1/engine25/full-dashboard, /live/hourly, /api/v1/futures/ohlc;
// plus, on the server disk, the shared ES bar archive (10m), the Engine 25 distribution history and the
// Replay snapshots (engine25Context). Writes only the Gear Coach log (gearCoachStore.js).
// Never places, cancels or retries an order; never writes the journal; not part of the trading cycle.
import fs from "node:fs";
import path from "node:path";
import { setPriority } from "node:os";
import { archiveRoot, readArchive, sessionDateAz } from "../barArchive/esBarArchive.js";
import { DEFAULT_FROM, STRATEGY1_ID } from "./gearCoachCore.js";
import { runGearCoach } from "./gearCoachRun.js";
import { gearCoachEnabled, gearCoachFile, readGearCoachLog, writeGearCoachLog } from "./gearCoachStore.js";

// Bars for the "minutes since" look-back (live): the 260-bar window plus the look-back span.
const LIVE_LIMIT = { "10m": 600, "30m": 450, "1h": 400, "4h": 400, "1d": 330 };
const TFS = ["10m", "30m", "1h", "4h", "1d"];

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

  const ohlc = async (tf, limit) => getJson(`${base}/api/v1/futures/ohlc?symbol=ES&timeframe=${tf}&limit=${limit}&debug=1`);

  const captureLive = async () => {
    const meter = await getJson(`${base}/api/v1/futures/market-meter?symbol=ES`);
    const nowMs = Date.now();
    const fullDashboard = await getJsonOrNull(`${base}/api/v1/engine25/full-dashboard`);
    const hourly = await getJsonOrNull(`${base}/live/hourly`);
    const bars = {};
    for (const tf of TFS) { try { bars[tf] = (await ohlc(tf, LIVE_LIMIT[tf]))?.bars || null; } catch { bars[tf] = null; } }
    return { meter, fullDashboard, hourly, bars, nowMs };
  };

  const loadRebuildInputs = async () => {
    const bars = {};
    const fullHistory = {};
    let contract = null;
    for (const tf of TFS) {
      const r = await ohlc(tf, 50000);
      bars[tf] = Array.isArray(r?.bars) ? r.bars : [];
      contract = contract || r?.resolvedSymbol || null;
      // The route reads a fixed day window; when its first bar starts well after that window opens, no earlier
      // bars exist (contract start), so the live route had the same bars at the event time.
      const startSec = Date.parse(r?.startDate) / 1000;
      const first = Number(bars[tf][0]?.time);
      fullHistory[tf] = Number.isFinite(startSec) && Number.isFinite(first) && (first > 1e12 ? first / 1000 : first) > startSec + 4 * 86400;
    }
    // 10m from the route covers 14 days; the disk archive (completed bars) extends it back.
    const root = archiveRoot(env);
    if (root) {
      const fromSec = Math.floor(Date.parse(from) / 1000) - 5 * 86400;
      const archived = readArchive({ root, tf: "10m", from: sessionDateAz(fromSec) });
      const byTime = new Map(archived.map((b) => [b.time, b]));
      for (const b of bars["10m"]) byTime.set(Number(b.time) > 1e12 ? Math.floor(b.time / 1000) : Number(b.time), b);
      if (archived.length) fullHistory["10m"] = false;
      bars["10m"] = [...byTime.entries()].map(([time, b]) => ({ ...b, time })).sort((a, b) => a.time - b.time);
    }
    const distFile = env.ENGINE25_DISTRIBUTION_HISTORY_FILE || "/var/data/replay/engine25-distribution-v2-history.json";
    return { bars, contract, fullHistory, distributionHistory: readJsonFile(distFile), replayEngine25At: makeReplayEngine25Finder(env) };
  };

  const log = await runGearCoach({ trades, prevLog: prev.log, nowMs: Date.now(), from, captureLive, loadRebuildInputs, trigger, log: (m) => console.error(m) });
  writeGearCoachLog(file, log);
  const c = log.counts;
  console.log(`[engine28-gear-coach] ${trigger} ok trades=${c.strategy1Trades} events=${c.events} kept=${c.kept} live=${c.live} rebuilt=${c.rebuilt} approx=${c.approx} failed=${c.failed}`);
}

main().catch((e) => {
  console.error("[engine28-gear-coach] run failed:", String(e?.message || e).slice(0, 300));
  process.exitCode = 1;
});
