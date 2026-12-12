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
// A lane is OK only on positive evidence; absent or malformed evidence is
// MISSING, never healthy. This block describes the build at `evaluatedAt`
// only: a consumer must judge the output's age itself (see Step 1c tests).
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
  const ageMs = Number.isFinite(freshness.ageMs) && freshness.ageMs >= 0 ? freshness.ageMs : null;
  // F02: healthy only on positive evidence — an explicit stale:false AND a valid age.
  if (freshness.stale === true) {
    return lane("STALE", freshness.reason || "AGE_EXCEEDED", { ageMs, maxAgeMs: freshness.maxAgeMs ?? null, sessionAware: null });
  }
  if (freshness.stale !== false || ageMs === null) {
    return lane("MISSING", "FRESHNESS_UNVERIFIED", { ageMs, maxAgeMs: freshness.maxAgeMs ?? null, sessionAware: null });
  }
  const budget = ENGINE29_SESSION_AWARE_BUDGET_MINUTES[laneName];
  const sessionAware = budget ? (() => {
    const openMinutes = openGlobexMinutesBetween(now - ageMs, now);
    return { shadowOnly: true, openGlobexMinutesSinceBar: openMinutes, budgetMinutes: budget, wouldBeStale: openMinutes > budget };
  })() : null;
  return lane("OK", "CURRENT", { ageMs, maxAgeMs: freshness.maxAgeMs ?? null, sessionAware });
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

  // F03: rates, each timeframe on its own. FRED (US10Y/US30Y) has no intraday
  // series, so a timeframe whose ONLY problem members are FRED yields is
  // NOT_APPLICABLE; any other missing member (e.g. TLT) is a real MISSING.
  const rates = output?.groups?.ratesDuration;
  const FRED = new Set(["US10Y", "US30Y"]);
  const ratesTimeframe = (g, { intraday }) => {
    if (!g || typeof g !== "object") return lane("MISSING", "RATES_GROUP_ABSENT");
    const problems = [...new Set([
      ...(g.missingRequiredMembers || []),
      ...(g.members || []).filter((m) => m?.available === false).map((m) => m.canonicalSymbol),
    ])].filter(Boolean);
    const nonFred = problems.filter((m) => !FRED.has(m));
    if (nonFred.length) return lane("MISSING", "RATES_MEMBER_MISSING", { members: nonFred });
    if (problems.length && intraday) return lane("NOT_APPLICABLE", "FRED_DAILY_ONLY_NO_INTRADAY_YIELDS", { members: problems });
    if (problems.length) return lane("MISSING", "FRED_DAILY_SERIES_MISSING", { members: problems });
    if (g.dataDegraded === true) return lane("STALE", "RATES_GROUP_DEGRADED");
    return lane("OK", "CURRENT");
  };
  lanes.ratesWeekly = ratesTimeframe(rates?.structural, { intraday: false });
  lanes.ratesOneHour = ratesTimeframe(rates?.tactical, { intraday: true });
  lanes.ratesThirtyMinute = ratesTimeframe(rates?.fastTactical, { intraday: true });

  // F01: cross-market ETFs from actual availability / freshness, not the clock alone.
  const ms = q.marketSummary;
  lanes.crossMarketEtfs = !ms || typeof ms !== "object" ? lane("MISSING", "NO_MARKET_SUMMARY")
    : !rthOpen ? lane("SESSION_CLOSED", "EQUITY_RTH_CLOSED_LAST_RTH_VALUES_ONLY")
    : (ms.missingRequiredSymbols || []).length ? lane("MISSING", "REQUIRED_SYMBOLS_MISSING", { symbols: ms.missingRequiredSymbols })
    : (ms.staleRequiredSymbols || []).length ? lane("STALE", "REQUIRED_SYMBOLS_STALE", { symbols: ms.staleRequiredSymbols })
    : lane("OK", "CURRENT");

  // F04: every isolated lane has its own status.
  const pa = output?.esPriceAction;
  lanes.esPriceAction = laneErrorFor(output, "esPriceAction") ? lane("UNAVAILABLE", "LANE_BUILD_ERROR")
    : pa?.daily?.available === true || pa?.weekly?.available === true ? lane("OK", "CURRENT")
    : lane("MISSING", "ES_PRICE_ACTION_UNAVAILABLE");
  const bp = output?.biggerPictureCharacter;
  lanes.biggerPictureCharacter = laneErrorFor(output, "biggerPictureCharacter") ? lane("UNAVAILABLE", "LANE_BUILD_ERROR")
    : bp && typeof bp === "object" && bp.available !== false ? lane("OK", "CURRENT")
    : lane("MISSING", "BIGGER_PICTURE_UNAVAILABLE");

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
    // F06: health is only as of this time; an old file must be rejected by age, not trusted.
    validAsOf: new Date(nowMs).toISOString(),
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
