// services/core/routes/dailyTradeReview.js
// Engine 28 Daily Trade Review, phase 1 (issue #493).
//
// GET /api/v1/daily-trade-review?date=YYYY-MM-DD   (date = ES session date, AZ)
//   no date -> last finished session.
//
// DISPLAY ONLY, PAPER only. Reads the trade journal, the not-executed journal
// and the saved ES Replay snapshots (same readers as /api/v1/replay/es/*).
// Never writes trading state, never touches Engine 8, never places orders.
// Parsed Replay cycles are cached in memory per snapshot file (snapshots do not
// change); one Replay walk runs at a time across all requests. The journal part
// is rebuilt on every request. A session in progress covers only cycles up to "now".

import express from "express";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import { listEsReplayTimes, esReplaySnapshotPath } from "./replay.js";
import { parseEsSnapshot } from "../logic/replay/esReplayFiles.js";
import { listTrades, effectiveDollarsPerPoint } from "../logic/journal/tradeJournalStore.js";
import { listNotExecutedTrades } from "../logic/journal/notExecutedTradeJournal.js";
import { buildDailyTradeReview, collectReplayCycles, STRATEGY_ID } from "../logic/dailyTradeReview/buildDailyTradeReview.js";
import { isTradeDateString, lastFinishedSessionDate } from "../logic/dailyTradeReview/esSessionWindow.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");

export const CACHE_MAX_DAYS = 60;

export function defaultReviewDeps(dataDir = DATA_DIR) {
  return {
    listReplayTimes: async (d) => listEsReplayTimes(dataDir, d),
    readReplaySnapshot: async (d, t) => {
      try {
        const file = esReplaySnapshotPath(dataDir, d, t);
        const bytes = await fsp.readFile(file);
        // Compressed and de-duplicated snapshots are restored to the full JSON bytes.
        return file.endsWith(".gz")
          ? Buffer.from(JSON.stringify(parseEsSnapshot(file, bytes)), "utf8")
          : bytes;
      } catch (err) {
        if (err?.code === "ENOENT") return null;
        throw err;
      }
    },
    loadTrades: async () => (await listTrades({ strategyId: STRATEGY_ID, accountMode: "PAPER" }))?.trades || [],
    loadNotExecuted: async () => listNotExecutedTrades()?.trades || [],
    dollarsPerPointFor: (t) => effectiveDollarsPerPoint(t),
  };
}

export function makeDailyTradeReviewRouter({ deps = defaultReviewDeps(), now = () => new Date() } = {}) {
  const router = express.Router();
  // Parsed Replay cycles per session date ("date/hhmm" -> cycle). Saved snapshots
  // never change, so each file is read once; the journal part is rebuilt on every
  // request, so later journal repairs show up at once.
  const cycleCaches = new Map();
  const inflight = new Map(); // date -> promise (one walk per date at a time)
  let queue = Promise.resolve(); // one Replay walk at a time across all dates
  const stats = { walks: 0 };

  function cycleCacheFor(date) {
    let c = cycleCaches.get(date);
    if (c) {
      cycleCaches.delete(date); // refresh LRU position
      cycleCaches.set(date, c);
      return c;
    }
    c = new Map();
    cycleCaches.set(date, c);
    while (cycleCaches.size > CACHE_MAX_DAYS) cycleCaches.delete(cycleCaches.keys().next().value);
    return c;
  }

  function walk(date, at) {
    let p = inflight.get(date);
    if (p) return p;
    const run = () => {
      stats.walks += 1;
      return collectReplayCycles({
        date,
        now: at,
        listReplayTimes: deps.listReplayTimes,
        readReplaySnapshot: deps.readReplaySnapshot,
        cycleCache: cycleCacheFor(date),
      });
    };
    p = queue.then(run, run).finally(() => inflight.delete(date));
    queue = p.catch(() => {});
    inflight.set(date, p);
    return p;
  }

  router.get("/daily-trade-review", async (req, res) => {
    const at = now();
    const raw = req.query.date;
    const defaultDate = lastFinishedSessionDate(at);
    const date = raw ? String(raw) : defaultDate;
    if (!isTradeDateString(date)) {
      return res.status(400).json({ ok: false, reason: "BAD_DATE", expected: "YYYY-MM-DD" });
    }
    if (Date.parse(`${date}T00:00:00Z`) > at.getTime() + 86_400_000) {
      return res.status(400).json({ ok: false, reason: "FUTURE_DATE", date });
    }
    try {
      const replay = await walk(date, at);
      const review = await buildDailyTradeReview({ date, now: at, replay, ...deps });
      return res.json({
        ...review,
        replayCache: { filesRead: replay.filesRead, fromCache: replay.fromCache },
        defaultDate,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: "DAILY_TRADE_REVIEW_FAILED", detail: String(err?.message || err) });
    }
  });

  router._stats = stats;
  router._cycleCaches = cycleCaches;
  return router;
}

export default makeDailyTradeReviewRouter();
