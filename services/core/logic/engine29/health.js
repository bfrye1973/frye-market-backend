// Engine 29 — precise per-lane health (Step 1c, #792). ADDITIVE.
//
// Why: the v1 global `dataDegraded` is true on 100% of builds (Dec 11 scan),
// because FRED Treasury yields have no hourly/30m series. That says nothing
// about ES, yet Engine 27 / parity / the Redline brief read it as "Engine 29
// is degraded". This block tells each lane's real status:
//   OK               source present and within Engine 29's current budget
//   STALE            source present but older than its budget
//   MISSING          source expected now but absent
//   UNAVAILABLE      the lane failed to build this cycle (Step 1c isolation)
//   NOT_APPLICABLE   the source structurally cannot supply this lane
//                    (e.g. FRED daily yields for the 1H / 30m rates lane)
//   SESSION_CLOSED   equity-hours evidence outside US equity RTH
// `criticalDataDegraded` covers only the ES lanes the 30m Parent MOVE, 30m
// and 1H states depend on. v1 `dataDegraded` is NOT changed here; consumers
// migrate to this block in their own owner-approved PRs.
//
// Session-aware freshness is SHADOW ONLY: for each ES lane it reports the
// open-Globex minutes since the latest bar and whether a proposed budget
// (two bars + 5 min) would call it stale. Existing stale flags are unchanged.

import { isEsGlobexSessionOpen } from "./isEsGlobexSessionOpen.js";

export const ENGINE29_HEALTH_SCHEMA = "engine29.health.v1";
const MIN = 60 * 1000;

export const ENGINE29_SESSION_AWARE_BUDGET_MINUTES = Object.freeze({
  liveTenMinute: 25,
  thirtyMinute: 65,
  oneHour: 125,
});

const ET_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

// US equity regular session 09:30–16:00 ET, Mon–Fri. Holidays not modelled.
export function isUsEquityRthOpen(nowMs) {
  const parts = Object.fromEntries(ET_PARTS.formatToParts(new Date(nowMs)).map((p) => [p.type, p.value]));
  if (["Sat", "Sun"].includes(parts.weekday)) return false;
  const m = Number(parts.hour) * 60 + Number(parts.minute);
  return m >= 9 * 60 + 30 && m < 16 * 60;
}

export function openGlobexMinutesBetween(fromMs, toMs, { maxMinutes = 6 * 24 * 60 } = {}) {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  const start = Math.max(fromMs, toMs - maxMinutes * MIN);
  let open = 0;
  for (let t = start; t < toMs; t += MIN) if (isEsGlobexSessionOpen(t).open) open += 1;
  return open;
}

function lane(status, reason, extra = {}) {
  return { status, reason, ...extra };
}

function fromFreshness(freshness, { available = true, laneName, now }) {
  if (!available) return lane("MISSING", "SOURCE_ABSENT");
  if (!freshness || typeof freshness !== "object") return lane("MISSING", "NO_FRESHNESS_RECORD");
  const ageMs = Number.isFinite(freshness.ageMs) ? freshness.ageMs : null;
  const budget = ENGINE29_SESSION_AWARE_BUDGET_MINUTES[laneName];
  const sessionAware = ageMs !== null && budget ? (() => {
    const openMinutes = openGlobexMinutesBetween(now - ageMs, now);
    return { shadowOnly: true, openGlobexMinutesSinceBar: openMinutes, budgetMinutes: budget, wouldBeStale: openMinutes > budget };
  })() : null;
  const base = { ageMs, maxAgeMs: freshness.maxAgeMs ?? null, sessionAware };
  return freshness.stale === true
    ? lane("STALE", freshness.reason || "AGE_EXCEEDED", base)
    : lane("OK", "CURRENT", base);
}

function laneErrorFor(output, name) {
  return (output?.laneErrors || []).find((e) => e.lane === name) || null;
}

export function buildEngine29Health(output, { now = Date.now() } = {}) {
  const q = output?.dataQuality || {};
  const nowMs = Number(now);
  const esOpen = isEsGlobexSessionOpen(nowMs).open;
  const rthOpen = isUsEquityRthOpen(nowMs);
  const parent = output?.marketCharacter?.move?.parent || null;
  const lanes = {};

  // ES lanes (critical: Parent, 30m, 1H).
  lanes.thirtyMinute = fromFreshness(q.esThirtyMinuteFreshness, { laneName: "thirtyMinute", now: nowMs });
  lanes.oneHour = fromFreshness(q.esOneHourFreshness, { laneName: "oneHour", now: nowMs });
  lanes.parentMove = !parent
    ? lane("MISSING", "NO_PARENT_RECORD")
    : parent.stale === true ? lane("STALE", "PARENT_SOURCE_STALE") : { ...lanes.thirtyMinute, reason: lanes.thirtyMinute.status === "OK" ? "CURRENT" : lanes.thirtyMinute.reason };
  lanes.liveTenMinute = laneErrorFor(output, "liveMonitor")
    ? lane("UNAVAILABLE", "LANE_BUILD_ERROR")
    : fromFreshness(q.esLiveMonitorFreshness, { available: q.esLiveMonitorAvailable !== false, laneName: "liveTenMinute", now: nowMs });

  // Squeeze v2 needs ES 10m (Globex) AND Engine 25 internals (equity RTH).
  const sq = output?.squeezeV2Observation;
  lanes.squeezeV2 = laneErrorFor(output, "squeezeV2Observation") ? lane("UNAVAILABLE", "LANE_BUILD_ERROR")
    : sq?.available === true ? lane("OK", "CURRENT", { sourceAgeMs: sq.sourceAgeMs ?? null })
    : !rthOpen ? lane("SESSION_CLOSED", "EQUITY_RTH_CLOSED_INTERNALS_UNAVAILABLE")
    : lane("MISSING", (sq?.reasonCodes || [])[0] || "SQUEEZE_V2_OBSERVATION_UNAVAILABLE");

  // Liquidity / trap: ES bars + Engine 26 zones; primary participation is RTH only.
  const trap = output?.trapDetection;
  lanes.trap = laneErrorFor(output, "trapDetection") ? lane("UNAVAILABLE", "LANE_BUILD_ERROR")
    : !trap ? lane("MISSING", "NO_TRAP_RECORD")
    : lane(trap?.dataQuality?.tenMinuteAvailable === false ? "MISSING" : "OK",
      trap?.dataQuality?.tenMinuteAvailable === false ? "TEN_MINUTE_SOURCE_UNAVAILABLE" : "CURRENT", {
        primaryParticipation: trap?.dataQuality?.engine25PrimaryParticipationAvailable === true ? "OK"
          : rthOpen ? "MISSING" : "SESSION_CLOSED",
      });

  // Engine 25 structural participation (read-only).
  lanes.engine25Participation = laneErrorFor(output, "structuralParticipation") ? lane("UNAVAILABLE", "LANE_BUILD_ERROR")
    : output?.structuralParticipation?.available === true ? lane("OK", "CURRENT")
    : lane("MISSING", "ENGINE25_PARTICIPATION_UNAVAILABLE");

  // Rates: FRED is daily only, so the 1H / 30m rates lanes are not applicable.
  const rates = output?.groups?.ratesDuration || {};
  const fredOnlyMissing = (g) => (g?.missingRequiredMembers || []).length > 0 &&
    (g.missingRequiredMembers || []).every((m) => m === "US10Y" || m === "US30Y");
  lanes.ratesWeekly = rates?.structural?.dataDegraded === true ? lane("STALE", "WEEKLY_RATES_DEGRADED") : lane("OK", "CURRENT");
  lanes.ratesIntraday = (fredOnlyMissing(rates?.tactical) || fredOnlyMissing(rates?.fastTactical))
    ? lane("NOT_APPLICABLE", "FRED_DAILY_ONLY_NO_INTRADAY_YIELDS")
    : rates?.tactical?.dataDegraded === true ? lane("STALE", "INTRADAY_RATES_DEGRADED") : lane("OK", "CURRENT");

  // Cross-market ETFs feed the 1H/30m groups and the live monitor; RTH only.
  lanes.crossMarketEtfs = rthOpen ? lane("OK", "RTH_OPEN") : lane("SESSION_CLOSED", "EQUITY_RTH_CLOSED_LAST_RTH_VALUES_ONLY");

  const critical = ["parentMove", "thirtyMinute", "oneHour"];
  const criticalDataDegraded = critical.some((k) => lanes[k]?.status !== "OK");

  const legacyReasons = [
    ...(q.degradedGroups || []).map((g) => `GROUP:${g}`),
    ...(output?.laneErrors || []).map((e) => `LANE_ERROR:${e.lane}`),
  ];

  return {
    schema: ENGINE29_HEALTH_SCHEMA,
    evaluatedAt: new Date(nowMs).toISOString(),
    sessions: { esGlobexOpen: esOpen, usEquityRthOpen: rthOpen, holidaysModelled: false },
    criticalLanes: critical,
    criticalDataDegraded,
    lanes,
    legacy: {
      dataDegraded: output?.dataDegraded === true,
      explainedBy: legacyReasons,
      note: "v1 dataDegraded is unchanged for existing consumers; it is true whenever any group (e.g. ratesDuration, FRED daily-only) is degraded.",
    },
  };
}

export default buildEngine29Health;
