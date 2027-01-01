// Strategy 1 — one stop number (owner Dec 19 2026, 14:36 AZ): the trade uses the stop Engine 3 v8 shows
// (go.stopShown: 40 points from the GO price, Brian Dec 30 2026; Engine 8 sets the final one from the real fill). If Engine 3 shows a stop for an active GO on the trade's side
// and it differs from Engine 26B's, Engine 26B's geometry takes Engine 3's stop, and the trade is still
// taken. If Engine 3 shows none, the plan's own stop is kept. Only with STRATEGY1_RISK40_SIZING_ENABLED=1.
// Pure: returns a new geometry object, never changes the input.

const TICK = 0.25;
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const up = (v) => String(v ?? "").trim().toUpperCase();

export function engine3V8StopFor(engine3V8, direction) {
  const go = engine3V8?.go ?? null;
  if (go?.active !== true) return null;
  if (up(go.side) !== up(direction)) return null;
  const s = num(go.stopShown);
  return s !== null && s > 0 ? s : null;
}

export function withEngine3StopForTrade(geometry, engine3V8, env = process.env) {
  if (env?.STRATEGY1_RISK40_SIZING_ENABLED !== "1") return geometry;
  if (!geometry || typeof geometry !== "object") return geometry;
  const direction = up(geometry.direction);
  const entry = num(geometry.proposedEntryPrice);
  const planStop = num(geometry.proposedStopPrice);
  const e3Stop = engine3V8StopFor(engine3V8, direction);
  const record = { engine26bStop: planStop, engine3V8Stop: e3Stop };
  if (e3Stop === null) {
    return { ...geometry, strategy1StopSource: { source: "ENGINE26B_PLAN_STOP_ENGINE3_SHOWS_NONE", ...record } };
  }
  // Engine 3's stop must be on the protective side of the planned entry; otherwise keep the plan's stop.
  const sideOk = entry !== null && (direction === "LONG" ? e3Stop < entry : direction === "SHORT" ? e3Stop > entry : false);
  if (!sideOk) {
    return { ...geometry, strategy1StopSource: { source: "ENGINE26B_PLAN_STOP_ENGINE3_STOP_WRONG_SIDE", ...record } };
  }
  if (planStop !== null && Math.abs(planStop - e3Stop) < TICK / 2) {
    return { ...geometry, strategy1StopSource: { source: "ENGINE3_V8_EQUALS_ENGINE26B", ...record } };
  }
  const distance = Math.round(Math.abs(entry - e3Stop) * 100) / 100;
  return {
    ...geometry,
    proposedStopPrice: e3Stop,
    proposedStopDistancePoints: distance,
    ...(geometry.locationStopReference !== undefined ? { locationStopReference: e3Stop } : {}),
    strategy1StopSource: { source: "ENGINE3_V8_REPLACED_ENGINE26B", ...record },
  };
}
