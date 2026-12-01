// Engine 3 SHADOW (Builder B2): Engine 18 levels + volume-profile POC as
// LOCATION CONTEXT ONLY. Pure; no network, no disk.
//
// Engine 18 is its own vote to Engine 6: "DEFENDED" is never Engine 3
// evidence and never adds conviction here. The only use is an early warning:
// a fresh DEFENSE_FAILING (completed 1m full-body close through the level)
// on a level at this zone may block NEW entry eligibility in the direction
// that level was defending. It never calls a zone break (that is the
// completed 5m full-body close).
//
// Wiring status (B2): NOT available in-process. The snapshot builder runs as a
// child process; Engine 18 data lives in the separate Engine 18 worker
// (/engine18/live over the network) and, when ENGINE18_LEVEL_RECORD_ENABLED=YES,
// in the main backend's per-minute level record on disk. B2 adds no network
// call and no disk read to the cycle, so the cycle passes nothing and this
// returns available=false.
// TODO(Engine 3 Lead / owner): if approved, pass the latest
// engine18.levelRecord.v1 record known at the evaluation instant
// (record.t <= evaluation time) as `engine18Record`. Nothing else changes.

import { ENGINE3_SHADOW_CONFIG } from "./engine3ShadowConfig.js";
import { positionInZone } from "./trackEngine3ZoneEpisode.js";

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const arr = (x) => (Array.isArray(x) ? x : []);

function unavailable(reason) {
  return {
    available: false,
    reason,
    countsAsEngine3Evidence: false,
    poc: null,
    pocPosition: null,
    levelsAtZone: [],
    defenseFailing: { LONG: false, SHORT: false },
    defendedAgainst: { LONG: false, SHORT: false },
  };
}

// side BUY = buyers defending (support) -> protects LONG; SELL -> protects SHORT.
const protects = (side) => (String(side).toUpperCase() === "BUY" ? "LONG" : String(side).toUpperCase() === "SELL" ? "SHORT" : null);

export function normalizeEngine18LocationContext({
  engine18Record = null,
  g = null,
  evaluationTimeMs = null,
  config = ENGINE3_SHADOW_CONFIG,
} = {}) {
  try {
    if (!engine18Record) return unavailable("NOT_AVAILABLE_IN_PROCESS_TODO");
    const now = num(evaluationTimeMs);
    const tMs = num(engine18Record.t) !== null ? engine18Record.t * 1000 : null;
    if (now === null || tMs === null || !g) return unavailable("RECORD_OR_ZONE_INVALID");
    if (tMs > now) return unavailable("FUTURE_RECORD_REJECTED_NO_LOOKAHEAD");
    if (now - tMs > config.engine18.maxRecordAgeMs) return unavailable("RECORD_STALE");
    const lo = g.low - g.tolerance, hi = g.high + g.tolerance;
    const levels = [...arr(engine18Record.lines), ...arr(engine18Record.watched)]
      .filter((l) => num(l?.price) !== null && l.price >= lo && l.price <= hi)
      .map((l) => {
        const failingAtMs = num(l.defenseFailingAt) !== null ? l.defenseFailingAt * 1000 : null;
        const failingFresh = arr(l.warnings).includes("DEFENSE_FAILING") && failingAtMs !== null &&
          failingAtMs <= now && now - failingAtMs <= config.engine18.defenseFailingWindowMs;
        return { id: l.id ?? null, price: l.price, side: l.side ?? null, vote: l.vote ?? null, protects: protects(l.side), defenseFailingFresh: failingFresh };
      });
    const defenseFailing = { LONG: false, SHORT: false };
    for (const l of levels) if (l.defenseFailingFresh && l.protects) defenseFailing[l.protects] = true;
    // Owner directive Dec 1 rule 6: a swept-and-held (DEFENDED) SELL level at or
    // above the midline (e.g. the 7,400 sweep) conflicts with a LONG; a DEFENDED
    // BUY level at or below the midline conflicts with a SHORT. Conflict = MIXED.
    const r = config.engine18.conflictRangePctOfWidth * g.width;
    const defendedAgainst = { LONG: false, SHORT: false };
    for (const l of [...arr(engine18Record.lines), ...arr(engine18Record.watched)]) {
      if (num(l?.price) === null || String(l.vote).toUpperCase() !== "DEFENDED") continue;
      const p = protects(l.side);
      if (p === "SHORT" && l.price >= g.midline && l.price <= g.high + r) defendedAgainst.LONG = true;
      if (p === "LONG" && l.price <= g.midline && l.price >= g.low - r) defendedAgainst.SHORT = true;
    }
    const poc = num(engine18Record.profile?.poc);
    return {
      available: true,
      reason: "LOCATION_CONTEXT_ONLY",
      countsAsEngine3Evidence: false,
      asOf: new Date(tMs).toISOString(),
      poc,
      pocPosition: poc !== null ? positionInZone(poc, g).position : null,
      levelsAtZone: levels.slice(0, 20),
      defenseFailing,
      defendedAgainst,
    };
  } catch {
    return unavailable("ENGINE18_CONTEXT_ERROR_IGNORED");
  }
}

export default normalizeEngine18LocationContext;
