// services/core/logic/engine25/volumeTurn/buildVolumeTurn.js
// Volume Turn add-on (SHADOW). Pure functions only.
// Plan: docs/engines/VOLUME_TURN_ADDON.md (owner-approved Dec 11 2026).
//
// Turns Engine 25's published 10m / 1h numbers (read-only) into an early
// "turning" read: TURNING_TO_BUYERS / TURNING_TO_SELLERS / NONE / SESSION_CLOSED (+ UNKNOWN for a not-OK futures candle).
// Evidence only: no vote, no buy/sell words. Engine 4 owns the vote.
// Finished candles only, no lookahead: every input is filtered to
// "known at or before the reading's sourceTimestamp".

import { metricOk } from "./ownerSequence.js";
import { stockPhaseAt } from "./sessions.js";
import { globexSessionOf } from "./futuresParticipation.js";

export const STOCK_DIVERGENCE_SYMBOLS = Object.freeze(["QQQ", "RSP", "MDY", "VIX"]);
export const FUTURES_DIVERGENCE_SYMBOLS = Object.freeze(["NQ", "RTY", "YM"]);

// v2 (2026-12-14): inputs are the Engine 25 cards v2 readings (10m + 1h), not v1.
export const VOLUME_TURN_SCHEMA = "engine25.volumeTurn.shadow.v2";

export const VOLUME_TURN_CONFIG = Object.freeze({
  sideNeutralBand: 0, // pct points around 50 that count as no side
  flipReadings: 2, // 10m on the other side N readings in a row
  speedReadings: 3, // readings used for speed of turn
  divergenceLookbackBars: 6, // prior finished 10m bars (1 hour) for new high/low
  freshMs10m: 15 * 60 * 1000,
  freshMs1h: 90 * 60 * 1000,
  barMs: 10 * 60 * 1000,
  sessionOpenMinAz: 7 * 60 + 30, // 7:30 AM Arizona (stocks open)
  sessionCloseMinAz: 14 * 60, // 2:00 PM Arizona
});

const AZ_OFFSET_MS = -7 * 60 * 60 * 1000; // Arizona: UTC-7, no DST

function finite(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function tsMs(value) {
  const ms = Date.parse(String(value || ""));
  return Number.isFinite(ms) ? ms : null;
}

export function arizonaParts(ms) {
  const d = new Date(ms + AZ_OFFSET_MS);
  return {
    date: d.toISOString().slice(0, 10),
    weekday: d.getUTCDay(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

export function isStockSessionOpen(ms, cfg = VOLUME_TURN_CONFIG) {
  if (!Number.isFinite(ms)) return false;
  const { weekday, minutes } = arizonaParts(ms);
  if (weekday === 0 || weekday === 6) return false;
  return minutes >= cfg.sessionOpenMinAz && minutes <= cfg.sessionCloseMinAz;
}

export function sideOf(pct, band = VOLUME_TURN_CONFIG.sideNeutralBand) {
  const n = finite(pct);
  if (n === null) return null;
  if (n > 50 + band) return "BUYERS";
  if (n < 50 - band) return "SELLERS";
  return "EVEN";
}

// A reading is eligible (can count toward a flip) only when the v2 run status is OK and
// the view status and both metrics' own statuses are OK (THIN rule, #805/#814).
function eligibleTotals(totals, runStatus) {
  return (
    runStatus === "OK" &&
    metricOk(totals, "volumeBuyPct") &&
    metricOk(totals, "stocksUpPct") &&
    finite(totals?.volumeBuyPct) !== null &&
    finite(totals?.stocksUpPct) !== null
  );
}

function sp500Of(t) {
  return t ? { status: t.status, volumeBuyPct: finite(t.volumeBuyPct), stocksUpPct: finite(t.stocksUpPct) } : null;
}

// v2 compact reading (readV2Inputs.compactV2Reading) -> the add-on's 10m row.
// sourceTimestamp = the candle END (the moment the candle is finished).
export function tenRowFromV2(c) {
  const t = c?.tenMinute?.all;
  if (!c?.candleEndUtc || !t) return null;
  return {
    timeframe: "10m",
    session: c.phase ?? "REGULAR",
    sourceTimestamp: c.candleEndUtc,
    candleStartUtc: c.candleStartUtc,
    availableAtUtc: c.availableAtUtc ?? null,
    runStatus: c.runStatus ?? null,
    status: t.status ?? null,
    eligible: eligibleTotals(t, c.runStatus),
    volumeBuyPct: finite(t.volumeBuyPct),
    stocksUpPct: finite(t.stocksUpPct),
    rvolDirectionalPct: finite(t.rvolDirectionalPct),
    unusualVolume: finite(t.unusualVolume),
    coveragePct: finite(t.coveragePct),
    sp500: sp500Of(c.tenMinute.sp500),
    // null = the first published revision did not carry sector numbers (never backfilled).
    sectors: Array.isArray(c.tenMinute.sectors) ? c.tenMinute.sectors : null,
    revision: c.revision ?? null,
    latestRevision: c.latestRevision ?? null,
    firstRevisionUsed: Boolean(c.firstRevisionUsed),
  };
}

// v2 compact reading -> the add-on's 1h row (only when the file carries a finished hour).
export function hourRowFromV2(c) {
  const h = c?.oneHour;
  const t = h?.all;
  if (!h?.hourEndUtc || !t) return null;
  return {
    timeframe: "1h",
    session: c.phase ?? "REGULAR",
    sourceTimestamp: h.hourEndUtc,
    hourStartUtc: h.hourStartUtc ?? null,
    candleStartUtc: c.candleStartUtc,
    availableAtUtc: c.availableAtUtc ?? null,
    runStatus: c.runStatus ?? null,
    status: t.status ?? null,
    eligible: eligibleTotals(t, c.runStatus),
    partial: Boolean(h.partial),
    durationMinutes: finite(h.durationMinutes),
    volumeBuyPct: finite(t.volumeBuyPct),
    stocksUpPct: finite(t.stocksUpPct),
    sp500: sp500Of(h.sp500),
    sectors: Array.isArray(h.sectors) ? h.sectors : null,
    revision: c.revision ?? null,
  };
}

// Insert readings keyed by sourceTimestamp; each counted once; sorted; capped.
export function mergeSeries(existing = [], incoming = [], max = 200) {
  const byTs = new Map();
  for (const row of [...existing, ...incoming]) {
    if (!row?.sourceTimestamp || tsMs(row.sourceTimestamp) === null) continue;
    if (!byTs.has(row.sourceTimestamp)) byTs.set(row.sourceTimestamp, row);
  }
  return [...byTs.values()]
    .sort((a, b) => tsMs(a.sourceTimestamp) - tsMs(b.sourceTimestamp))
    .slice(-max);
}

function knownAt(series, atMs) {
  return series.filter((r) => tsMs(r.sourceTimestamp) <= atMs);
}

// Bars: [{ timeMs (bar start), open, high, low, close }]. Finished = start + 10m <= atMs.
export function finishedBarsAt(bars = [], atMs, barMs = VOLUME_TURN_CONFIG.barMs) {
  return (Array.isArray(bars) ? bars : [])
    .filter((b) => Number.isFinite(b?.timeMs) && b.timeMs + barMs <= atMs)
    .sort((a, b) => a.timeMs - b.timeMs);
}

function newExtreme(bars, lookback, kind) {
  if (bars.length < lookback + 1) return null;
  const last = bars[bars.length - 1];
  const prior = bars.slice(-(lookback + 1), -1);
  if (kind === "LOW") {
    const priorLow = Math.min(...prior.map((b) => b.low));
    return { isNew: last.low < priorLow, last: last.low, prior: priorLow, barTimeMs: last.timeMs };
  }
  const priorHigh = Math.max(...prior.map((b) => b.high));
  return { isNew: last.high > priorHigh, last: last.high, prior: priorHigh, barTimeMs: last.timeMs };
}

// ES new 10m low (high) on its last finished bar; count of QQQ/RSP/MDY that do
// NOT make a new low (high) and VIX that does NOT make a new high (low).
export function buildDivergence({ barsBySymbol = {}, atMs, cfg = VOLUME_TURN_CONFIG, symbols = STOCK_DIVERGENCE_SYMBOLS } = {}) {
  const lookback = cfg.divergenceLookbackBars;
  const of = symbols.length;
  const es = finishedBarsAt(barsBySymbol.ES, atMs, cfg.barMs);
  const esLow = newExtreme(es, lookback, "LOW");
  const esHigh = newExtreme(es, lookback, "HIGH");
  if (!esLow || !esHigh) {
    return { available: false, reason: "ES_BARS_INSUFFICIENT", esEvent: null, count: null, of };
  }
  const esEvent = esLow.isNew ? "NEW_LOW" : esHigh.isNew ? "NEW_HIGH" : "NONE";
  const esBarTimeMs = esLow.barTimeMs;
  const base = {
    available: true,
    esEvent,
    esBarTime: new Date(esBarTimeMs).toISOString(),
    lookbackBars: lookback,
    of,
  };
  if (esEvent === "NONE") return { ...base, count: 0, checks: {} };

  const checks = {};
  let count = 0;
  let missing = 0;
  for (const sym of symbols) {
    const bars = finishedBarsAt(barsBySymbol[sym], atMs, cfg.barMs);
    // Same bar as ES only (no stale bar compared to a new ES bar).
    if (!bars.length || bars[bars.length - 1].timeMs !== esBarTimeMs) {
      checks[sym] = { available: false };
      missing += 1;
      continue;
    }
    const wantLow = (esEvent === "NEW_LOW") !== (sym === "VIX");
    const ext = newExtreme(bars, lookback, wantLow ? "LOW" : "HIGH");
    if (!ext) {
      checks[sym] = { available: false };
      missing += 1;
      continue;
    }
    const notConfirming = !ext.isNew;
    if (notConfirming) count += 1;
    checks[sym] = {
      available: true,
      watched: wantLow ? "NEW_LOW" : "NEW_HIGH",
      made: ext.isNew,
      notConfirming,
    };
  }
  return { ...base, count, missing, checks };
}

// Readings in a row on one side. A not-eligible reading (THIN etc.) or a missing
// candle breaks the run (same as the scorer's confirmation run).
function sideRun(series, key, side, barMs = VOLUME_TURN_CONFIG.barMs) {
  let n = 0;
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const r = series[i];
    if (r.eligible === false) break;
    if (i < series.length - 1 && tsMs(series[i + 1].sourceTimestamp) - tsMs(r.sourceTimestamp) > barMs) break;
    if (sideOf(r[key]) === side) n += 1;
    else break;
  }
  return n;
}

// Build one point-in-time read for a finished 10m reading.
export function buildVolumeTurnReading({
  tenMinuteSeries = [],
  hourlySeries = [],
  sourceTimestamp,
  barsBySymbol = {},
  zones = null,
  tagZone = null,
  now = Date.now(),
  cfg = VOLUME_TURN_CONFIG,
  session = "REGULAR", // REGULAR (unchanged) | PRE | POST | OVERNIGHT: series must hold this phase only
  // STOCK_CARDS_V2 (default) | INDEX_FUTURES. For INDEX_FUTURES the series rows carry the
  // futures metrics under the same keys (volumeBuyPct = upVolumeSharePct, stocksUpPct =
  // instrumentsUpPct), the reading is valid in every Globex hour, the run restarts at each
  // Globex session (segment = trade date) and divergence uses NQ / RTY / YM.
  source = "STOCK_CARDS_V2",
} = {}) {
  const futures = source === "INDEX_FUTURES";
  const atMs = tsMs(sourceTimestamp);
  const base = {
    schema: VOLUME_TURN_SCHEMA,
    session,
    ...(session !== "REGULAR" ? { lowerConfidence: true } : {}),
    sourceTimestamp: sourceTimestamp || null,
    computedAt: new Date(now).toISOString(),
    shadowOnly: true,
    evidenceOnly: true,
    noVote: true,
    source,
    inputs: futures ? "index-futures-es-nq-rty-ym" : "engine25-cards-v2",
  };
  if (atMs === null) return { ...base, read: "NONE", strength: "NONE", reasonCodes: ["NO_SOURCE_TIMESTAMP"] };

  const ageMs = Math.max(0, now - atMs);
  const freshness = {
    tenMinute: ageMs <= cfg.freshMs10m ? "FRESH" : "STALE",
    tenMinuteAgeMs: ageMs,
  };

  // The reading's candle (it ends at atMs) must sit inside its own phase.
  const inPhase = futures
    ? globexSessionOf(atMs - cfg.barMs).open
    : session === "REGULAR"
      ? isStockSessionOpen(atMs, cfg)
      : stockPhaseAt(atMs - cfg.barMs).phase === session;
  if (!inPhase) {
    // read SESSION_CLOSED kept for the frontends; phaseState says which session is closed.
    return { ...base, read: "SESSION_CLOSED", phaseState: "PHASE_CLOSED", strength: "NONE", freshness, reasonCodes: [futures ? "OUTSIDE_GLOBEX_SESSION" : "OUTSIDE_STOCK_SESSION"] };
  }

  // Same day and same phase only: the read restarts at every phase boundary (#805).
  const samePhase = futures
    ? (r) => globexSessionOf(tsMs(r.sourceTimestamp) - cfg.barMs).tradeDate === globexSessionOf(atMs - cfg.barMs).tradeDate
    : (r) => (r.session ?? "REGULAR") === session;
  const ten = knownAt(tenMinuteSeries, atMs)
    .filter((r) => futures || arizonaParts(tsMs(r.sourceTimestamp)).date === arizonaParts(atMs).date)
    .filter(samePhase);
  const hourKnown = knownAt(hourlySeries, atMs).filter(samePhase);
  const hour = hourKnown.length ? hourKnown[hourKnown.length - 1] : null;
  const hourAgeMs = hour ? atMs - tsMs(hour.sourceTimestamp) : null;
  freshness.hourly = !hour
    ? "UNAVAILABLE"
    : hour.eligible === false
      ? "NOT_OK"
      : hourAgeMs <= cfg.freshMs1h
        ? "FRESH"
        : "STALE";
  freshness.hourlySourceTimestamp = hour?.sourceTimestamp || null;

  const latest = ten.length ? ten[ten.length - 1] : null;
  if (!latest || latest.sourceTimestamp !== sourceTimestamp) {
    return { ...base, read: "NONE", strength: "NONE", freshness, reasonCodes: ["READING_NOT_IN_SERIES"] };
  }
  if (latest.eligible === false && futures) {
    // A THIN / UNAVAILABLE / not-OK futures candle is UNKNOWN, never "no turn".
    const why = latest.status && latest.status !== "OK" ? latest.status : "NOT_OK";
    return {
      ...base, read: "UNKNOWN", strength: "NONE", freshness,
      numbers: { tenMinute: { status: latest.status, volumeBuyPct: latest.volumeBuyPct, stocksUpPct: latest.stocksUpPct } },
      reasonCodes: [`FUTURES_READING_${why}`],
    };
  }
  if (latest.eligible === false) {
    return {
      ...base, read: "NONE", strength: "NONE", freshness,
      numbers: { tenMinute: { status: latest.status, runStatus: latest.runStatus, volumeBuyPct: latest.volumeBuyPct, stocksUpPct: latest.stocksUpPct } },
      reasonCodes: ["V2_READING_NOT_OK"],
    };
  }

  const speedRows = ten.slice(-cfg.speedReadings);
  const speedOf = (key) =>
    speedRows.length >= 2
      ? round((speedRows[speedRows.length - 1][key] - speedRows[0][key]) / (speedRows.length - 1))
      : null;
  const speed = {
    volumeBuyPctPerReading: speedOf("volumeBuyPct"),
    stocksUpPctPerReading: speedOf("stocksUpPct"),
    readings: speedRows.length,
    volumeBuyPath: speedRows.map((r) => r.volumeBuyPct),
  };

  const volumeSide10m = sideOf(latest.volumeBuyPct);
  const stocksSide10m = sideOf(latest.stocksUpPct);
  const volumeSide1h = hour ? sideOf(hour.volumeBuyPct) : null;
  const stocksSide1h = hour ? sideOf(hour.stocksUpPct) : null;
  const volumeRun = volumeSide10m ? sideRun(ten, "volumeBuyPct", volumeSide10m) : 0;
  const stocksRun = stocksSide10m ? sideRun(ten, "stocksUpPct", stocksSide10m) : 0;

  const flipped = (side10, side1h, run) =>
    (side10 === "BUYERS" || side10 === "SELLERS") &&
    (side1h === "BUYERS" || side1h === "SELLERS") &&
    side10 !== side1h &&
    run >= cfg.flipReadings;

  const volumeFlip = flipped(volumeSide10m, volumeSide1h, volumeRun) ? volumeSide10m : null;
  const stocksFlip = flipped(stocksSide10m, stocksSide1h, stocksRun) ? stocksSide10m : null;

  // Agreement: volume and stocks turning together = STRONG; only one = WEAK; opposite = SPLIT.
  let agreement = "NONE";
  if (volumeFlip && stocksFlip) agreement = volumeFlip === stocksFlip ? "STRONG" : "SPLIT";
  else if (volumeFlip || stocksFlip) agreement = "WEAK";

  const direction = agreement === "SPLIT" ? null : volumeFlip || stocksFlip || null;
  const divergence = buildDivergence({
    barsBySymbol, atMs, cfg, symbols: futures ? FUTURES_DIVERGENCE_SYMBOLS : STOCK_DIVERGENCE_SYMBOLS,
  });

  const reasonCodes = [];
  let read = "NONE";
  if (freshness.hourly !== "FRESH") reasonCodes.push(`HOURLY_${freshness.hourly}`);
  if (direction && freshness.hourly === "FRESH") {
    read = direction === "BUYERS" ? "TURNING_TO_BUYERS" : "TURNING_TO_SELLERS";
    reasonCodes.push(volumeFlip ? "VOLUME_10M_FLIPPED_VS_1H" : "STOCKS_10M_FLIPPED_VS_1H");
  }
  if (agreement === "SPLIT") reasonCodes.push("VOLUME_AND_STOCKS_SPLIT");

  // Divergence supports the read only in its own direction (new low not confirmed -> buyers).
  const divergenceSupports =
    divergence.available &&
    ((read === "TURNING_TO_BUYERS" && divergence.esEvent === "NEW_LOW") ||
      (read === "TURNING_TO_SELLERS" && divergence.esEvent === "NEW_HIGH"));
  const speedSupports =
    speed.volumeBuyPctPerReading !== null &&
    ((read === "TURNING_TO_BUYERS" && speed.volumeBuyPctPerReading >= 5) ||
      (read === "TURNING_TO_SELLERS" && speed.volumeBuyPctPerReading <= -5));

  let points = 0;
  if (read !== "NONE") {
    points = 1;
    if (agreement === "STRONG") points += 1;
    if (divergenceSupports && divergence.count >= 2) points += 1;
    if (speedSupports) points += 1;
  }
  const strength = points >= 3 ? "HIGH" : points === 2 ? "MEDIUM" : points === 1 ? "LOW" : "NONE";

  const esBars = finishedBarsAt(barsBySymbol.ES, atMs, cfg.barMs);
  const esClose = esBars.length ? esBars[esBars.length - 1].close : null;
  let zone = null;
  if (typeof tagZone === "function") {
    try {
      zone = tagZone({ price: esClose, zones });
    } catch (error) {
      zone = { available: false, reason: `ZONE_TAG_ERROR:${error?.message || error}` };
    }
  }

  if (freshness.tenMinute === "STALE") reasonCodes.push("TEN_MINUTE_STALE");

  return {
    ...base,
    read,
    strength,
    freshness,
    numbers: {
      tenMinute: {
        candleStartUtc: latest.candleStartUtc ?? null,
        status: latest.status ?? null,
        volumeBuyPct: latest.volumeBuyPct,
        stocksUpPct: latest.stocksUpPct,
        rvolDirectionalPct: latest.rvolDirectionalPct ?? null,
        unusualVolume: latest.unusualVolume ?? null,
        sp500: latest.sp500 ?? null,
        volumeSide: volumeSide10m,
        stocksSide: stocksSide10m,
        volumeSideRun: volumeRun,
        stocksSideRun: stocksRun,
      },
      hourly: hour
        ? {
            sourceTimestamp: hour.sourceTimestamp,
            hourStartUtc: hour.hourStartUtc ?? null,
            status: hour.status ?? null,
            partial: Boolean(hour.partial),
            volumeBuyPct: hour.volumeBuyPct,
            stocksUpPct: hour.stocksUpPct,
            volumeSide: volumeSide1h,
            stocksSide: stocksSide1h,
            sp500: hour.sp500 ?? null,
          }
        : null,
      sectors10m: latest.sectors ?? null,
      sectors1h: hour ? hour.sectors ?? null : null,
      revision: latest.revision ?? null,
      latestRevision: latest.latestRevision ?? null,
      firstRevisionUsed: Boolean(latest.firstRevisionUsed),
      speed,
      agreement,
      divergence,
      esClose,
    },
    zone,
    reasonCodes,
  };
}
