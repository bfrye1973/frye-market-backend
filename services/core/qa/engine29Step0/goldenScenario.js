// Engine 29 Step 0 (#792) — v1 golden baseline harness.
//
// Drives the current (v1) Engine 29 lane functions through one deterministic
// synthetic ES session, 10 minutes at a time, carrying state forward the way
// production does, and returns a compact projection per step. The projection
// is frozen in tests/fixtures/engine29Golden/v1/ and compared by
// tests/engine29V1Golden.test.js, so any later change to v1 behaviour is caught.
//
// Synthetic data only (CLAUDE.md: no raw licensed market data in the repo).
// Pure: no network, no file reads, no clock. Lanes covered:
//   1. 30m Parent MOVE      deriveAdaptiveDirectionalMove -> resolveDirectionalMoveParent
//   2. 10m live condition   buildEngine29SqueezeTransitionMonitor (legacy, as production calls it)
//   3. Liquidity / auction  buildEngine29MacroLiquidityMap -> detectEngine29TrapAuctionEvent
//   4. Squeeze v2 campaign  buildEngine29SqueezeV2Campaign over a scripted observation sequence
//
// Regenerate (only with owner-approved v1 behaviour changes):
//   node services/core/qa/engine29Step0/goldenScenario.js --write

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { deriveAdaptiveDirectionalMove } from "../../logic/engine29/tacticalCharacter/tacticalCharacterUtils.js";
import { resolveDirectionalMoveParent } from "../../logic/engine29/tacticalCharacter/resolveDirectionalMoveParent.js";
import { buildEngine29SqueezeTransitionMonitor } from "../../logic/engine29/tacticalCharacter/buildSqueezeTransitionMonitor.js";
import { buildEngine29MacroLiquidityMap } from "../../logic/engine29/trapDetection/buildMacroLiquidityMap.js";
import { detectEngine29TrapAuctionEvent } from "../../logic/engine29/trapDetection/detectTrapAuctionEvent.js";
import { buildEngine29SqueezeV2Campaign } from "../../logic/engine29/tacticalCharacter/buildSqueezeV2Campaign.js";
import { buildEngine29DownstreamContext } from "../../logic/engine29/downstreamContext.js";

const __filename = fileURLToPath(import.meta.url);
export const GOLDEN_DIR = path.resolve(path.dirname(__filename), "../../tests/fixtures/engine29Golden/v1");
export const GOLDEN_FILE = path.join(GOLDEN_DIR, "session-a.json");
export const CONTRACT_FILE = path.join(GOLDEN_DIR, "downstream-context-v1-shape.json");

const MIN = 60 * 1000;
const T0 = Date.parse("2026-12-07T14:00:00Z"); // synthetic Monday, 07:00 AZ

// ---------- deterministic synthetic market ----------

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ES 10m closes: drift segments chosen to exercise Parent start, pause,
// partial retracement, reversal, a zone approach from below with rejection,
// acceptance above a zone and later loss, and a quiet chop.
const SEGMENTS = [
  { bars: 12, drift: 0.0, noise: 0.6 },   // quiet open
  { bars: 9, drift: 2.4, noise: 0.8 },    // rally
  { bars: 6, drift: 0.0, noise: 0.7 },    // pause
  { bars: 9, drift: -3.2, noise: 1.0 },   // sharp drop
  { bars: 6, drift: 2.0, noise: 0.8 },    // ~70% bounce
  { bars: 6, drift: -2.6, noise: 0.9 },   // second leg down
  { bars: 9, drift: 1.6, noise: 0.7 },    // grind up into zone from below
  { bars: 3, drift: -1.8, noise: 0.5 },   // rejection under zone
  { bars: 9, drift: 2.2, noise: 0.7 },    // accepted through zone
  { bars: 6, drift: -2.4, noise: 0.8 },   // loses acceptance (trap candidate)
  { bars: 12, drift: 0.1, noise: 0.5 },   // chop
];

export function buildSyntheticSession({ seed = 29, start = 7000 } = {}) {
  const rnd = lcg(seed);
  const es = [];
  let close = start;
  let t = T0 - 60 * 10 * MIN; // 60 warm-up bars before the session
  const warmup = { bars: 60, drift: 0, noise: 0.6 };
  for (const seg of [warmup, ...SEGMENTS]) {
    for (let i = 0; i < seg.bars; i += 1) {
      const open = close;
      close = Math.round((open + seg.drift + (rnd() - 0.5) * 2 * seg.noise) * 4) / 4;
      const high = Math.max(open, close) + Math.round(rnd() * 3) / 4;
      const low = Math.min(open, close) - Math.round(rnd() * 3) / 4;
      es.push({ time: t, open, high, low, close, volume: 1000 + Math.round(rnd() * 500) });
      t += 10 * MIN;
    }
  }
  return es;
}

// Cross-market symbols as deterministic transforms of ES (beta + phase lag).
const CROSS = {
  SPY: { beta: 1.0, lag: 0 }, QQQ: { beta: 1.2, lag: 0 },
  RUT: { beta: 0.6, lag: 1 }, IWM: { beta: 0.6, lag: 1 }, MDY: { beta: 0.7, lag: 1 }, RSP: { beta: 0.8, lag: 1 },
  SOX: { beta: 1.5, lag: 0 }, SMH: { beta: 1.5, lag: 0 }, XLK: { beta: 1.2, lag: 0 },
  HYG: { beta: 0.2, lag: 2 }, JNK: { beta: 0.2, lag: 2 },
  XLF: { beta: 0.8, lag: 1 }, KRE: { beta: 0.9, lag: 2 },
  VIX: { beta: -4.0, lag: 0 },
};

function crossBars(esBars, { beta, lag }) {
  const base = 100;
  return esBars.map((bar, i) => {
    const ref = esBars[Math.max(0, i - lag)];
    const r = (ref.close - esBars[0].close) / esBars[0].close;
    const close = Math.round(base * (1 + beta * r) * 10000) / 10000;
    return { time: bar.time, open: close, high: close, low: close, close, volume: 1000 };
  });
}

function aggregate(bars, minutes, now) {
  const ms = minutes * MIN;
  const out = new Map();
  for (const bar of bars) {
    if (bar.time > now) continue;
    const key = Math.floor(bar.time / ms) * ms;
    const cur = out.get(key);
    if (!cur) out.set(key, { time: key, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume });
    else { cur.high = Math.max(cur.high, bar.high); cur.low = Math.min(cur.low, bar.low); cur.close = bar.close; cur.volume += bar.volume; }
  }
  return [...out.values()].map((b) => ({ ...b, completed: b.time + ms <= now }));
}

// Synthetic institutional zones (owner-style lo/hi/mid; not real owner zones).
export const SYNTHETIC_ZONES = Object.freeze([
  { id: "SYN-Z-LOW", lo: 6975, hi: 6985, mid: 6980, source: "SYNTHETIC_GOLDEN" },
  { id: "SYN-Z-MID", lo: 7008, hi: 7016, mid: 7012, source: "SYNTHETIC_GOLDEN" },
  { id: "SYN-Z-HIGH", lo: 7030, hi: 7040, mid: 7035, source: "SYNTHETIC_GOLDEN" },
]);

// Scripted Squeeze v2 observations (campaign lane only; scoring math is
// covered by its own tests and is owner-locked).
function squeezeObservation(i, nowMs) {
  const phase = [
    [0, 10, null], [10, 14, { dir: "UP", p: 30, w: true, a: false }],
    [14, 20, { dir: "UP", p: 55, w: true, a: true }], [20, 24, { dir: "UP", p: 20, w: false, a: false }],
    [24, 200, null],
  ].find(([a, b]) => i >= a && i < b)?.[2];
  const sourceTimestamp = new Date(nowMs - 3 * MIN).toISOString();
  if (!phase) {
    return { version: "engine29.squeezeV2Observation.v1", available: true, dataDegraded: false,
      timestamp: new Date(nowMs).toISOString(), sourceTimestamp, observationId: sourceTimestamp,
      direction: "UP", esAbnormalityQuality: 0, internalDivergence: 20, participationConfirmation: 80,
      directionalBreadthPct: 50, squeezePressure: 0, watchQualified: false, activeQualified: false, reasonCodes: [] };
  }
  return { version: "engine29.squeezeV2Observation.v1", available: true, dataDegraded: false,
    timestamp: new Date(nowMs).toISOString(), sourceTimestamp, observationId: sourceTimestamp,
    direction: phase.dir, esAbnormalityQuality: phase.a ? 60 : 40, internalDivergence: phase.a ? 60 : 50,
    participationConfirmation: phase.a ? 40 : 50, directionalBreadthPct: 35, squeezePressure: phase.p,
    watchQualified: phase.w, activeQualified: phase.a, reasonCodes: [] };
}

// ---------- drive v1 lanes ----------

function parentState(parent) {
  if (parent?.active === true && parent.direction === "UP") return "UPSIDE_MOVE_ACTIVE";
  if (parent?.active === true && parent.direction === "DOWN") return "DOWNSIDE_MOVE_ACTIVE";
  return "NO_ACTIVE_MOVE";
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj?.[k] ?? null;
  return out;
}

const round = (x) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : x ?? null);

function roundDeep(value) {
  if (Array.isArray(value)) return value.map(roundDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, roundDeep(v)]));
  }
  return round(value);
}

export function runGoldenSession({ seed = 29 } = {}) {
  const es10All = buildSyntheticSession({ seed });
  const crossAll = Object.fromEntries(Object.entries(CROSS).map(([s, cfg]) => [s, crossBars(es10All, cfg)]));
  const firstStep = es10All.findIndex((b) => b.time >= T0);
  const steps = [];
  let priorParent = null;
  let priorApproach = null;
  let priorSqueeze = null;

  for (let i = firstStep, k = 0; i < es10All.length; i += 1, k += 1) {
    // Build at bar-open + 7 min: the latest 10m bar is still forming, as in production.
    const now = es10All[i].time + 7 * MIN;
    const es10 = es10All.slice(0, i + 1);

    // 1. Parent MOVE (completed 30m only), exactly as buildTacticalCharacter wires it.
    const view30 = { bars: aggregate(es10, 30, now), freshness: { stale: false } };
    const move = deriveAdaptiveDirectionalMove(view30, {});
    const candidate = { ...move, active: move.active === true, authority: "30M_MULTI_BAR_DIRECTIONAL_MOVE" };
    const parent = resolveDirectionalMoveParent({ candidate, priorParent, now });
    priorParent = parent;

    // 2. Legacy 10m live monitor, fed the same way buildCrossMarketStress feeds it.
    const symbols = Object.fromEntries(Object.entries(crossAll).map(([s, bars]) => [s, { liveMonitor: { bars: bars.slice(0, i + 1) } }]));
    const live = buildEngine29SqueezeTransitionMonitor({ symbols }, {
      parentMoveCharacter: { parent, moveCharacter: parentState(parent), direction: parent?.direction ?? "FLAT" },
      fastTacticalState: null,
      esLiveMonitor: { bars: es10 },
    });

    // 3. Liquidity map + auction event (completed-bar trap evidence).
    const bars30 = aggregate(es10, 30, now);
    const bars1h = aggregate(es10, 60, now);
    const esAnchor = {
      liveMonitor: { bars: es10, latest: es10.at(-1) },
      structure: { fastTactical: { bars: bars30 }, tactical: { bars: bars1h } },
      macroContext: { fourHour: { bars: aggregate(es10, 240, now) }, twoHour: { bars: aggregate(es10, 120, now) } },
    };
    const map = buildEngine29MacroLiquidityMap({
      currentPrice: es10.at(-1).close,
      fourHourBars: esAnchor.macroContext.fourHour.bars,
      twoHourBars: esAnchor.macroContext.twoHour.bars,
      oneHourBars: bars1h,
      thirtyMinuteBars: bars30,
      institutionalInventory: { zones: SYNTHETIC_ZONES.map((z) => ({ ...z })) },
    });
    const auction = detectEngine29TrapAuctionEvent({ macroLiquidityMap: map, esAnchor, now, priorApproach });
    if (auction?.engine26ZoneId && auction?.approachOrigin && auction?.firstTouchTime) {
      priorApproach = {
        engine26ZoneId: auction.engine26ZoneId, approachDirection: auction.approachDirection,
        approachOrigin: auction.approachOrigin, entryBoundary: auction.entryBoundary,
        liquidityLocation: auction.liquidityLocation, firstTouchTime: auction.firstTouchTime,
        zoneLo: auction.liquidityLevel?.lo ?? null, zoneHi: auction.liquidityLevel?.hi ?? null,
      };
    } else {
      priorApproach = null;
    }

    // 4. Squeeze v2 campaign lifecycle.
    const observation = squeezeObservation(k, now);
    const squeeze = buildEngine29SqueezeV2Campaign({ priorCampaign: priorSqueeze?.campaign ?? null, observation, parentMove: parent, now });
    priorSqueeze = squeeze;

    steps.push(roundDeep({
      step: k,
      now: new Date(now).toISOString(),
      esClose: es10.at(-1).close,
      parent: pick(parent, ["active", "direction", "reason", "extremeClose", "invalidationRetracementPct", "invalidationThresholdPct", "persistedWithoutFreshQualification"]),
      parentState: parentState(parent),
      live: pick(live, ["state", "direction", "contextVsParent", "participation"]),
      liveReasonCodes: live?.reasonCodes ?? [],
      liquidity: {
        levelCount: Array.isArray(map?.levels) ? map.levels.length : null,
        nearestLevelId: map?.nearestLevels?.[0]?.id ?? null,
      },
      auction: pick(auction, ["state", "side", "auctionResult", "engine26ZoneId", "approachDirection", "approachOrigin", "entryBoundary", "liquidityLocation", "reclaimObserved", "failedAcceptance", "trappedParticipants", "failedDirection"]),
      squeeze: pick(squeeze?.public ?? squeeze?.campaign ?? squeeze, ["state", "direction", "campaignId", "squeezePressure"]),
    }));
  }

  return {
    schema: "engine29.v1Golden.sessionA.v1",
    note: "Synthetic data only. Frozen v1 behaviour for #792 Step 0. Regenerate only with owner-approved v1 changes.",
    seed,
    steps,
  };
}

// engine29.downstreamContext.v1 is the frozen consumer contract (Engine 4, Replay).
// Freeze its key shape: top-level keys, lane names, and each lane's own keys.
export function downstreamContractShape() {
  const ctx = buildEngine29DownstreamContext({
    timestamp: "2026-12-07T15:07:00.000Z", dataDegraded: false, reasonCodes: [],
    tacticalState: "NORMAL", fastTacticalState: "STABILIZING",
    dataQuality: { degradedGroups: [], esOneHourFreshness: { stale: false },
      esThirtyMinuteFreshness: { stale: false }, esLiveMonitorFreshness: { stale: false } },
    marketCharacter: {
      move: { parent: { active: true, direction: "UP", stale: false },
        liveCondition: { state: "MONITORING", direction: "FLAT" }, moveCharacter: "UPSIDE_MOVE_ACTIVE",
        character: { broadConfirmation: { state: "NARROW" } } },
      squeezeCampaign: { state: "NO_ACTIVE_SQUEEZE" }, liquidity: { state: "NO_LIQUIDITY_EVENT" },
      trap: { state: "NO_ACTIVE_TRAP" },
    },
    squeezeV2Observation: { available: true, dataDegraded: false, sourceTimestamp: "2026-12-07T15:04:00.000Z",
      observationId: "2026-12-07T15:04:00.000Z", reasonCodes: [] },
    trapDetection: { state: "NO_ACTIVE_TRAP", reasonCodes: [] }, trapCampaign: { active: false, campaign: null },
    structuralParticipation: { available: true },
    groups: { ratesDuration: { structural: null, tactical: null, fastTactical: null } },
  });
  return {
    schema: ctx.schema,
    authority: ctx.authority,
    topLevelKeys: Object.keys(ctx).sort(),
    lanes: Object.fromEntries(Object.entries(ctx.lanes).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, v && typeof v === "object" ? Object.keys(v).sort() : typeof v])),
    engine4Eligibility: {
      liquidity: ctx.lanes.liquidity.eligibleForEngine4,
      trap: ctx.lanes.trap.eligibleForEngine4,
    },
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const result = runGoldenSession();
  if (process.argv.includes("--write")) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(GOLDEN_FILE, JSON.stringify(result, null, 1) + "\n");
    fs.writeFileSync(CONTRACT_FILE, JSON.stringify(downstreamContractShape(), null, 2) + "\n");
    console.log(`wrote ${GOLDEN_FILE} (${result.steps.length} steps)`);
  } else {
    console.log(JSON.stringify(result.steps.slice(0, 3), null, 1));
    console.log(`... ${result.steps.length} steps`);
  }
}
