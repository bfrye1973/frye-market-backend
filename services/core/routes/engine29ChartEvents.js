// services/core/routes/engine29ChartEvents.js
// Engine 29 v2 — chart events for the chart indicator PREVIEW (issue #861).
// READ ONLY, SHADOW ONLY: reads the three v2 card memory files (Active Move,
// Levels & Traps, Squeeze) and returns a compact, bounded list. Never writes,
// never triggers a build, no data calls. Evidence only.

import express from "express";
import { readEngine29ActiveMoveMemory } from "../logic/engine29/v2/activeMoveStore.js";
import { readEngine29LevelsTrapsMemory } from "../logic/engine29/v2/levelsTrapsStore.js";
import { readEngine29SqueezeMemory } from "../logic/engine29/v2/squeezeStore.js";
import { buildEngine29ChartEvents, parseChartTime } from "../logic/engine29/v2/buildChartEvents.js";
import { readEngine29ActiveMoveV3Memory } from "../logic/engine29/v3/activeMoveV3Store.js";
import { buildActiveMoveV3ChartStrip } from "../logic/engine29/v3/activeMoveV3ChartStrip.js";

const ROUTE_ENGINE = "engine29.chartEvents.route.v1";

export const defaultChartEventsReaders = Object.freeze({
  activeMove: () => readEngine29ActiveMoveMemory(),
  levelsTraps: () => readEngine29LevelsTrapsMemory(),
  squeeze: () => readEngine29SqueezeMemory(),
  activeMoveV3: () => readEngine29ActiveMoveV3Memory(),
});

export function handleEngine29ChartEvents(query = {}, { readers = defaultChartEventsReaders, now = Date.now() } = {}) {
  const from = parseChartTime(query.from);
  const to = parseChartTime(query.to);
  if (Number.isNaN(from) || Number.isNaN(to)) {
    return { status: 400, body: { ok: false, engine: ROUTE_ENGINE, error: "bad_time", detail: "from / to must be an ISO time, ms or seconds" } };
  }
  if (from !== null && to !== null && from > to) {
    return { status: 400, body: { ok: false, engine: ROUTE_ENGINE, error: "bad_window", detail: "from is after to" } };
  }
  const contract = typeof query.contract === "string" && query.contract.trim() ? query.contract.trim() : null;
  const safe = (fn) => { try { return fn(); } catch { return null; } };
  const data = buildEngine29ChartEvents({
    activeMoveMemory: safe(readers.activeMove),
    levelsTrapsMemory: safe(readers.levelsTraps),
    squeezeMemory: safe(readers.squeeze),
    from,
    to,
    contract,
    now,
  });
  // Active Move v3 strip (shadow, owner Dec 22 2026): its own field; the v2 fields are unchanged.
  data.activeMoveV3 = buildActiveMoveV3ChartStrip(readers.activeMoveV3 ? safe(readers.activeMoveV3) : null, { from, to, now });
  return { status: 200, body: { ok: true, engine: ROUTE_ENGINE, servedAt: new Date(now).toISOString(), data } };
}

const router = express.Router();

router.get("/engine29/chart-events", (req, res) => {
  try {
    const { status, body } = handleEngine29ChartEvents(req.query || {});
    return res.status(status).json(body);
  } catch (error) {
    return res.status(500).json({ ok: false, engine: ROUTE_ENGINE, error: "engine29_chart_events_failed", detail: String(error?.message || error) });
  }
});

export default router;
