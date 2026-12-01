// services/core/routes/dailyTradeReview.js
// Engine 28 Daily Trade Review, phase 1 (issue #493).
//
// GET /api/v1/daily-trade-review?date=YYYY-MM-DD   (date = ES session date, AZ)
//   no date -> last finished session.
//
// DISPLAY ONLY, PAPER only. Reads the trade journal, the not-executed journal
// and the saved ES Replay snapshots (same readers as /api/v1/replay/es/*).
// Never writes trading state, never touches Engine 8, never places orders.
// Finished sessions with no open trade are cached in memory; a session still in progress is
// rebuilt on each request (and covers only cycles up to "now").

import express from "express";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import { listEsReplayTimes, esReplaySnapshotPath } from "./replay.js";
import { listTrades, effectiveDollarsPerPoint } from "../logic/journal/tradeJournalStore.js";
import { listNotExecutedTrades } from "../logic/journal/notExecutedTradeJournal.js";
import { buildDailyTradeReview, STRATEGY_ID } from "../logic/dailyTradeReview/buildDailyTradeReview.js";
import { isTradeDateString, lastFinishedSessionDate } from "../logic/dailyTradeReview/esSessionWindow.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");

export const CACHE_MAX_DAYS = 60;

export function defaultReviewDeps(dataDir = DATA_DIR) {
  return {
    listReplayTimes: async (d) => listEsReplayTimes(dataDir, d),
    readReplaySnapshot: async (d, t) => {
      try {
        return await fsp.readFile(esReplaySnapshotPath(dataDir, d, t));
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
  const cache = new Map(); // date -> finished review
  const inflight = new Map(); // date -> promise (one build per date at a time)

  function remember(date, review) {
    cache.set(date, review);
    while (cache.size > CACHE_MAX_DAYS) cache.delete(cache.keys().next().value);
  }

  router.get("/daily-trade-review", async (req, res) => {
    const at = now();
    const raw = req.query.date;
    const date = raw ? String(raw) : lastFinishedSessionDate(at);
    if (!isTradeDateString(date)) {
      return res.status(400).json({ ok: false, reason: "BAD_DATE", expected: "YYYY-MM-DD" });
    }
    if (Date.parse(`${date}T00:00:00Z`) > at.getTime() + 86_400_000) {
      return res.status(400).json({ ok: false, reason: "FUTURE_DATE", date });
    }
    const defaultDate = lastFinishedSessionDate(at);
    if (cache.has(date)) {
      return res.json({ ...cache.get(date), cached: true, defaultDate });
    }
    try {
      let p = inflight.get(date);
      if (!p) {
        p = buildDailyTradeReview({ date, now: at, ...deps }).finally(() => inflight.delete(date));
        inflight.set(date, p);
      }
      const review = await p;
      // Cache only closed books: a finished session with a trade still open can still change.
      if (review?.session?.finished && review?.summary?.openTrades === 0) remember(date, review);
      return res.json({ ...review, cached: false, defaultDate });
    } catch (err) {
      return res.status(500).json({ ok: false, error: "DAILY_TRADE_REVIEW_FAILED", detail: String(err?.message || err) });
    }
  });

  router._cache = cache;
  return router;
}

export default makeDailyTradeReviewRouter();
