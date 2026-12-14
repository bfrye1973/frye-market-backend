// Shared ES bar archive (1m / 5m / 10m) — research data store for Engines 3, 4, Zone Lab, Reader.
//
// Why: /api/v1/futures/ohlc keeps only 3 days of 1m, 7 of 5m and 14 of 10m, so replays and
// time-of-day volume baselines older than that are impossible. This archive keeps every
// COMPLETED bar, one file per timeframe per Arizona session date.
//
// Layout (server disk only, never GitHub: licensed market data):
//   ${REPLAY_DATA_DIR}/replay/bars/ES/<tf>/<YYYY-MM-DD>.json   (Render: /var/data/replay is the persistent disk)
//   { schema, symbol, timeframe, sessionDate, updatedAt, revisions, bars: [{time,open,high,low,close,volume,contract}] }
// sessionDate = CME session in Arizona time: bars from 15:00 AZ belong to the next date.
//
// Authority: NONE. Research data only; nothing here feeds a trading decision.

import fs from "node:fs";
import path from "node:path";

export const ES_BAR_ARCHIVE_SCHEMA = "esBarArchive.v1";
export const ES_BAR_ARCHIVE_TIMEFRAMES = Object.freeze({ "1m": 60, "5m": 300, "10m": 600 });
// A bar is archived only after it closed this long ago (late trades / provider settle).
export const ES_BAR_ARCHIVE_SETTLE_SEC = 120;
const AZ_OFFSET_SEC = -7 * 3600; // Arizona: UTC-7, no DST

export function archiveRoot(env = process.env) {
  const base = String(env.REPLAY_DATA_DIR || "").trim().replace(/\/+$/, "");
  return base ? path.join(base, "replay", "bars", "ES") : null;
}

/** CME session date (YYYY-MM-DD) in Arizona time for a bar start time in seconds. */
export function sessionDateAz(timeSec) {
  const az = new Date((timeSec + AZ_OFFSET_SEC) * 1000); // read with getUTC* = Arizona wall clock
  if (az.getUTCHours() >= 15) az.setUTCDate(az.getUTCDate() + 1);
  return az.toISOString().slice(0, 10);
}

function normBar(b, contract) {
  const n = (x) => (typeof x === "number" ? x : Number(x));
  let t = n(b?.time);
  if (!Number.isFinite(t)) return null;
  if (t > 1e12) t = Math.floor(t / 1000);
  const bar = { time: t, open: n(b.open), high: n(b.high), low: n(b.low), close: n(b.close), volume: n(b.volume ?? 0) };
  if (![bar.open, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite) || bar.high < bar.low) return null;
  bar.contract = contract || null;
  return bar;
}

/** Completed bars only: closed at least SETTLE_SEC before nowSec. */
export function completedBars(bars, tfSec, nowSec, contract = null) {
  return (Array.isArray(bars) ? bars : [])
    .map((b) => normBar(b, contract))
    .filter((b) => b && b.time + tfSec + ES_BAR_ARCHIVE_SETTLE_SEC <= nowSec);
}

/** Merge new bars into one day file's bars. Returns { bars, added, revised, contractKept }.
 *  Contract roll (owner Dec 14 2026): a day keeps the contract it was first saved with. A bar from a
 *  different contract never replaces a stored bar and is never added to that day (after ESZ6 -> ESH7 the
 *  provider returns back-month ESH7 history for old days: other prices, much lower volume). */
export function mergeDay(existing = [], incoming = []) {
  const byTime = new Map(existing.map((b) => [b.time, b]));
  const dayContract = existing.find((b) => b.contract)?.contract ?? null;
  let added = 0, revised = 0, contractKept = 0;
  for (const b of incoming) {
    if (dayContract && b.contract && b.contract !== dayContract) { contractKept++; continue; }
    const old = byTime.get(b.time);
    if (!old) { byTime.set(b.time, b); added++; continue; }
    const same = ["open", "high", "low", "close", "volume"].every((k) => old[k] === b[k]) && old.contract === b.contract;
    if (!same) { byTime.set(b.time, b); revised++; } // provider revised the bar: keep latest, count it
  }
  return { bars: [...byTime.values()].sort((a, b) => a.time - b.time), added, revised, contractKept };
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj), "utf8");
  fs.renameSync(tmp, file);
}

export function dayFile(root, tf, sessionDate) {
  return path.join(root, tf, `${sessionDate}.json`);
}

/** Write completed bars for one timeframe into per-session files. Pure except for disk I/O under root. */
export function archiveTimeframe({ root, tf, bars, contract = null, nowSec }) {
  const tfSec = ES_BAR_ARCHIVE_TIMEFRAMES[tf];
  if (!root || !tfSec) return { tf, ok: false, error: "BAD_ROOT_OR_TF" };
  const done = completedBars(bars, tfSec, nowSec, contract);
  const byDay = new Map();
  for (const b of done) {
    const d = sessionDateAz(b.time);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(b);
  }
  const days = [];
  for (const [d, incoming] of [...byDay.entries()].sort()) {
    const file = dayFile(root, tf, d);
    const prev = readJson(file);
    const { bars: merged, added, revised, contractKept } = mergeDay(prev?.bars || [], incoming);
    if (added || revised || !prev) {
      writeJsonAtomic(file, {
        schema: ES_BAR_ARCHIVE_SCHEMA, symbol: "ES", timeframe: tf, sessionDate: d,
        updatedAt: new Date(nowSec * 1000).toISOString(),
        revisions: (prev?.revisions || 0) + revised, bars: merged,
      });
    }
    days.push({ sessionDate: d, bars: merged.length, added, revised, contractKept });
  }
  return { tf, ok: true, completedBars: done.length, days };
}

/** Read archived bars for one timeframe between two session dates (inclusive). */
export function readArchive({ root, tf, from, to }) {
  if (!root || !ES_BAR_ARCHIVE_TIMEFRAMES[tf]) return [];
  const dir = path.join(root, tf);
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    const d = f.slice(0, 10);
    if ((from && d < from) || (to && d > to)) continue;
    const day = readJson(path.join(dir, f));
    if (day?.schema === ES_BAR_ARCHIVE_SCHEMA && Array.isArray(day.bars)) out.push(...day.bars);
  }
  return out.sort((a, b) => a.time - b.time);
}

export function listArchive({ root }) {
  const out = {};
  for (const tf of Object.keys(ES_BAR_ARCHIVE_TIMEFRAMES)) {
    try {
      out[tf] = fs.readdirSync(path.join(root, tf)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, 10)).sort();
    } catch { out[tf] = []; }
  }
  return out;
}
