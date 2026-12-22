// services/core/logic/engine21AlignmentHistory.js
// Saves every closed 10m and 30m Engine 21 v1 reading so it can be tested later. Record only.
// Storage: persistent Render disk, one JSONL file per Arizona day:
//   /var/data/replay/engine21/alignment/YYYY-MM-DD.jsonl
//
// recordedAs LIVE    = saved within 5 minutes of the candle close.
// recordedAs REBUILT = filled in later (server was down, or before recording started) from price
//                      history, using only bars up to that candle.
import fs from "node:fs";
import path from "node:path";
import { FRAMES, latestFinishedCandle, loadFeeds, readFrame } from "./engine21AlignmentV1.js";

const DISK = "/var/data/replay";
const START_SEC = Date.UTC(2026, 11, 22, 7) / 1000; // Dec 22 2026 00:00 AZ: the owner's "from today on"
const CATCH_UP_SEC = 24 * 3600;
const TICK_MS = 60_000;
const SETTLE_SEC = 40; // let the last bar arrive
const GIVE_UP_SEC = 180; // after this, save a missing symbol as NO_DATA
const LIVE_SEC = 300;
const AZ_OFFSET_SEC = 7 * 3600; // Arizona has no daylight saving time

export const historyDir = () =>
  process.env.ENGINE21_HISTORY_DIR || (fs.existsSync(DISK) ? path.join(DISK, "engine21", "alignment") : null);

const azDay = (sec) => new Date((sec - AZ_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
const keyOf = (tf, closeSec) => `${tf}|${closeSec}`;

function readRows(dir, day) {
  let text;
  try {
    text = fs.readFileSync(path.join(dir, `${day}.jsonl`), "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  return text.split("\n").flatMap((line) => {
    try {
      return line ? [JSON.parse(line)] : [];
    } catch {
      return []; // a line cut off by a restart; that candle is saved again
    }
  });
}

export function readHistoryDay({ date, tf, dir = historyDir(), nowMs = Date.now() } = {}) {
  const day = date === undefined ? azDay(nowMs / 1000) : String(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: "BAD_DATE" };
  if (tf !== undefined && !Object.hasOwn(FRAMES, String(tf))) return { ok: false, error: "BAD_TF" };
  const rows = dir ? readRows(dir, day).filter((r) => tf === undefined || r.tf === tf) : [];
  rows.sort((a, b) => a.candleClose.localeCompare(b.candleClose) || a.tf.localeCompare(b.tf));
  return { ok: true, schema: "engine21.alignment.history.v1", recording: Boolean(dir), date: day, count: rows.length, rows };
}

export function makeRecorder({ dir, getBars, now = Date.now }) {
  const done = new Set();
  const loadedDays = new Set();

  function loadDay(day) {
    if (loadedDays.has(day)) return;
    for (const r of readRows(dir, day)) done.add(keyOf(r.tf, Date.parse(r.candleClose) / 1000));
    loadedDays.add(day);
  }

  function missing(nowSec) {
    const out = [];
    for (const [tf, frameSec] of Object.entries(FRAMES)) {
      const last = latestFinishedCandle(nowSec * 1000, frameSec);
      const from = Math.max(START_SEC, nowSec - CATCH_UP_SEC);
      for (let candle = Math.ceil(from / frameSec) * frameSec; candle <= last; candle += frameSec) {
        const close = candle + frameSec;
        if (nowSec - close < SETTLE_SEC) continue;
        loadDay(azDay(close));
        if (!done.has(keyOf(tf, close))) out.push({ tf, frameSec, candle, close });
      }
    }
    return out;
  }

  return async function tick() {
    const nowSec = now() / 1000;
    const todo = missing(nowSec);
    if (!todo.length) return 0;
    const feeds = await loadFeeds(getBars);
    // A failed feed is retried next minute instead of being saved as a gap.
    const feedDown = feeds.some((f) => f.reason);
    let saved = 0;
    for (const { tf, frameSec, candle, close } of todo) {
      const age = nowSec - close;
      const frame = readFrame(feeds, candle, frameSec);
      if (feedDown && age < CATCH_UP_SEC / 2) continue;
      if (frame.noDataCount > 0 && age < GIVE_UP_SEC) continue;
      if (frame.noDataCount < frame.total) {
        const row = {
          schema: "engine21.alignment.history.v1",
          tf,
          ...frame,
          candleStart: new Date(candle * 1000).toISOString(),
          savedAt: new Date(now()).toISOString(),
          recordedAs: age <= LIVE_SEC ? "LIVE" : "REBUILT",
        };
        fs.mkdirSync(dir, { recursive: true });
        // The leading newline closes any line a restart cut off.
        fs.appendFileSync(path.join(dir, `${azDay(close)}.jsonl`), `\n${JSON.stringify(row)}\n`);
        saved += 1;
      }
      done.add(keyOf(tf, close)); // saved, or every market was closed
    }
    return saved;
  };
}

export function startEngine21AlignmentHistory({ dir = historyDir() } = {}) {
  if (!dir) return { enabled: false };
  const tick = makeRecorder({ dir });
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tick();
    } catch (err) {
      console.error("[engine21-history] tick failed:", err?.message || err);
    } finally {
      running = false;
    }
  }, TICK_MS);
  timer.unref();
  return { enabled: true, stop: () => clearInterval(timer) };
}
