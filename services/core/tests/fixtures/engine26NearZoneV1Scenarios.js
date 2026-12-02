// services/core/tests/fixtures/engine26NearZoneV1Scenarios.js
//
// Synthetic scenarios for issue #503 (Engine 26 near-zone V1).
// Prices and zones are made up; no licensed market data.
//
// Zones (tests/fixtures/es-smz-manual-zones-near-zone-v1.txt):
//   lower NEG 7000.00-7053.25  width 53.25  band 7.9875 (edge 7061.2375)
//   upper NEG 7095.00-7120.00  width 25.00  band 3.75   (edge 7091.25)
//   far   NEG 6900.00-6925.00

import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const NEAR_ZONE_FIXTURE_ZONES_PATH = path.join(
  HERE,
  "es-smz-manual-zones-near-zone-v1.txt"
);

export const SNAPSHOT_TIME = "2026-07-15T18:31:00.000Z";
const SNAPSHOT_MS = Date.parse(SNAPSHOT_TIME);
const TEN_MIN_S = 600;

// Completed 10m bars ending before SNAPSHOT_TIME, from a list of closes.
// The last element is a forming bar (closes after SNAPSHOT_TIME) unless
// withForming is false.
export function barsFromCloses(closes, { withForming = true, formingClose = null } = {}) {
  const lastCompletedStartS = Math.floor(SNAPSHOT_MS / 1000 / TEN_MIN_S) * TEN_MIN_S - TEN_MIN_S;
  const firstStartS = lastCompletedStartS - (closes.length - 1) * TEN_MIN_S;
  const bars = closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: firstStartS + i * TEN_MIN_S,
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      close,
      volume: 1000,
    };
  });
  if (withForming) {
    const prev = closes[closes.length - 1];
    const fc = formingClose ?? prev;
    bars.push({
      time: lastCompletedStartS + TEN_MIN_S,
      open: prev,
      high: Math.max(prev, fc) + 0.5,
      low: Math.min(prev, fc) - 0.5,
      close: fc,
      volume: 100,
    });
  }
  return bars;
}

export const DESCENDING_ONTO_LOWER = [
  7110, 7104, 7098, 7092, 7086, 7080, 7076, 7072, 7068, 7064, 7060, 7058.5,
];
export const RISING_ONTO_UPPER = [
  7040, 7046, 7052, 7058, 7064, 7070, 7076, 7080, 7084, 7087, 7089, 7090,
];
export const RISING_THROUGH_LOWER = [
  6990, 6995, 7000, 7010, 7020, 7030, 7040, 7048, 7052, 7055, 7057, 7058,
];

function baseInput(memoryFilePath) {
  return {
    symbol: "ES",
    strategyId: "intraday_scalp@10m",
    timeframe: "10m",
    manualZonesFilePath: NEAR_ZONE_FIXTURE_ZONES_PATH,
    memoryFilePath,
    persistMemory: false,
    snapshotTime: SNAPSHOT_TIME,
    tickSize: 0.25,
  };
}

// Previous Strategy 1 SHORT child at the upper zone (the Dec 1-2 shape).
export function previousShortChildAtUpper(buildEngine26A, memoryFilePath) {
  const seed = buildEngine26A({
    ...baseInput(memoryFilePath),
    currentPrice: 7110,
    bars10m: barsFromCloses([7100, 7105, 7110, 7112, 7110]),
  }).engine26LocationCandidate;

  return {
    ...seed,
    active: true,
    status: "LOCATION_DETECTED",
    directionBias: "SHORT",
    direction: "SHORT",
    tradeDirectionBias: "SHORT",
    preferredDirection: "SHORT",
    directionState: "SHORT_DIRECTIONAL_CHILD_ACTIVE",
    laneId: "minute",
    setupClass: "NEGOTIATED_ZONE_ROTATION",
    identitySetupKey: "NEGOTIATED_ZONE_ROTATION",
    candidateIdentityVersion: "engine26.strategy1.v2",
    contactState: null,
    chainArmed: false,
  };
}

export function scenarios(buildEngine26A, memoryFilePath) {
  const prevShort = previousShortChildAtUpper(buildEngine26A, memoryFilePath);
  const base = baseInput(memoryFilePath);
  return [
    { name: "inside-lower", input: { ...base, currentPrice: 7040, bars10m: barsFromCloses([...DESCENDING_ONTO_LOWER, 7050, 7045, 7040]) } },
    { name: "band-above-lower-no-previous", input: { ...base, currentPrice: 7058.5, bars10m: barsFromCloses(DESCENDING_ONTO_LOWER) } },
    { name: "band-above-lower-previous-short-upper", input: { ...base, currentPrice: 7058.5, bars10m: barsFromCloses(DESCENDING_ONTO_LOWER), previousLocationCandidate: prevShort } },
    { name: "band-below-upper", input: { ...base, currentPrice: 7091.5, bars10m: barsFromCloses(RISING_ONTO_UPPER) } },
    { name: "between-zones", input: { ...base, currentPrice: 7075, bars10m: barsFromCloses(DESCENDING_ONTO_LOWER.slice(0, 7)) } },
    { name: "just-outside-band", input: { ...base, currentPrice: 7061.5, bars10m: barsFromCloses(DESCENDING_ONTO_LOWER) } },
    { name: "far-side-above-lower", input: { ...base, currentPrice: 7058, bars10m: barsFromCloses(RISING_THROUGH_LOWER) } },
    {
      name: "open-trade-on-previous-short",
      input: {
        ...base,
        currentPrice: 7058.5,
        bars10m: barsFromCloses(DESCENDING_ONTO_LOWER),
        previousLocationCandidate: prevShort,
        openPaperTrades: [
          {
            symbol: "ES",
            strategyId: "intraday_scalp@10m",
            status: "OPEN",
            accountMode: "PAPER",
            candidateId: prevShort.candidateId,
            zoneId: prevShort.zoneId,
          },
        ],
      },
    },
  ];
}
