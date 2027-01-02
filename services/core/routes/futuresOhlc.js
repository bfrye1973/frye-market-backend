// services/core/routes/futuresOhlc.js
// Backend-1 — Futures OHLC endpoint
//
// GET /api/v1/futures/ohlc?symbol=ES&timeframe=1m&limit=1500
//
// Purpose:
// - Resolve user-facing ES -> active Polygon futures contract like ESM6 / ESU6
// - Fetch historical futures candles from Polygon futures aggs endpoint
// - Return same chart bar shape as /api/v1/ohlc:
//   { time, open, high, low, close, volume }
//
// Important:
// - This route does NOT touch the existing stock /api/v1/ohlc route.
// - This route uses Polygon/Massive futures endpoint:
//   /futures/v1/aggs/{ticker}
// - Polygon futures aggs return window_start in nanoseconds.
// - We fetch ASC over a controlled lookback window, then return the latest N bars ourselves.
//
// Rollover safety:
// - Supports env override:
//   ES_CONTRACT_OVERRIDE=ESU6
//   FUTURES_ES_CONTRACT_OVERRIDE=ESU6
//   FUTURES_NQ_CONTRACT_OVERRIDE=NQU6

import express from "express";
import path from "path";
import { readHistoryBars, buildBackAdjusted, CONTINUOUS_FRAMES } from "../logic/engine11/continuousBackAdjusted.js";
import { FOLDER as CONTINUOUS_FOLDER } from "../logic/engine11/historyV2/build.js";
import {
  cleanProductCode,
  parseExplicitFuturesContract,
  resolveContractPreference,
  pickNearestContract,
  polygonTickerOfExplicit,
  contractExpiryMs,
} from "../providers/futuresContractSelection.js";

// Expired explicit contracts are read directly for up to two years after expiry (history readers).
const EXPIRED_EXPLICIT_MAX_AGE_MS = 2 * 365 * 24 * 60 * 60 * 1000;

const router = express.Router();
export default router;

const POLY_KEY =
  process.env.POLYGON_API ||
  process.env.POLYGON_API_KEY ||
  process.env.POLY_API_KEY ||
  "";

const POLYGON_REST_BASE =
  process.env.POLYGON_REST_BASE ||
  process.env.POLYGON_BASE_URL ||
  "https://api.polygon.io";

const FUTURES_SNAPSHOT_PATH = "/futures/v1/snapshot";

const TF_MAP = {
  "1m": "1min",
  "5m": "5min",
  "10m": "10min",
  "15m": "15min",
  "30m": "30min",
  "1h": "1hour",
  "4h": "4hour",
  "1d": "1day",
  "1w": "1week",
};

const DAYS_BY_TF = {
  "1m": 3,
  "5m": 7,
  "10m": 14,
  "15m": 21,
  "30m": 45,
  "1h": 90,
  "4h": 240,
  "1d": 365 * 3,
  "1w": 365 * 5,
};

const RESOLVE_CACHE_MS = Number(
  process.env.FUTURES_RESOLVE_CACHE_MS || 2 * 60 * 1000
);

const resolveCache = new Map();

function nowIso() {
  return new Date().toISOString();
}

function clampInt(n, lo, hi, fallback) {
  const x = Number(n);
  if (!Number.isFinite(x)) return fallback;
  return Math.max(lo, Math.min(hi, Math.floor(x)));
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseDateMs(v) {
  if (!v) return null;
  const ms = Date.parse(String(v));
  return Number.isFinite(ms) ? ms : null;
}

function formatDateUTC(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function isSpreadTicker(ticker) {
  return String(ticker || "").includes("-");
}

function isPlainFuturesTicker(ticker, productCode) {
  const t = String(ticker || "").trim().toUpperCase();
  const pc = String(productCode || "").trim().toUpperCase();

  if (!t || !pc) return false;
  if (isSpreadTicker(t)) return false;

  const re = new RegExp(`^${pc}[FGHJKMNQUVXZ]\\d{1,2}$`);
  return re.test(t);
}

function normalizeCandidate(row, productCode) {
  if (!row || typeof row !== "object") return null;

  const details = row.details || {};
  const session = row.session || {};

  const ticker = String(details.ticker || "").trim().toUpperCase();
  const rowProductCode = String(details.product_code || productCode || "")
    .trim()
    .toUpperCase();

  if (rowProductCode !== String(productCode).toUpperCase()) return null;
  if (!isPlainFuturesTicker(ticker, productCode)) return null;

  const settlementDate = details.settlement_date || null;
  const settlementMs = parseDateMs(settlementDate);
  const volume = toNum(session.volume) ?? 0;
  const close = toNum(session.close);

  const isExpired =
    settlementMs && Number.isFinite(settlementMs)
      ? settlementMs < Date.now()
      : false;

  return {
    ticker,
    productCode: rowProductCode,
    settlementDate,
    settlementMs,
    isExpired,
    volume,
    close,
  };
}

async function readJsonResponse(response, label) {
  const text = await response.text();

  if (!text || !text.trim()) {
    throw new Error(`${label} returned empty response`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `${label} returned non-JSON response. status=${response.status} preview=${text.slice(
        0,
        300
      )}`
    );
  }
}

export async function resolveFuturesContract(productCode) {
  // Shared rule with providers/futuresOhlcProvider.js (explicit > env override > nearest).
  // An expired / unrecognised override throws (fail closed -> 502 with the reason).
  const pref = resolveContractPreference(productCode);
  const explicitContract = pref.kind === "EXPLICIT" ? pref.explicit : null;
  const cleanCode = pref.productCode;
  const requestedContract = explicitContract?.requestedContract || null;

  const cacheKey = requestedContract
    ? `EXPLICIT:${requestedContract}`
    : `ROOT:${cleanCode}`;

  if (pref.kind === "OVERRIDE") {
    const contractOverride = pref.resolvedSymbol;
    const value = {
      productCode: cleanCode,
      requestedContract: null,
      resolvedSymbol: contractOverride,
      selected: {
        ticker: contractOverride,
        productCode: cleanCode,
        source: "env_override",
      },
      selectionRule: "env_contract_override",
      overrideEnv: pref.envName,
      overrideExpiresAtUtc: pref.expiresAtUtc,
      candidateCount: 0,
      checkedAt: nowIso(),
    };

    resolveCache.set(cacheKey, {
      cachedAtMs: Date.now(),
      value,
    });

    return value;
  }

  if (!POLY_KEY) {
    throw new Error("Missing Polygon API key");
  }

  const cached = resolveCache.get(cacheKey);

  if (
    cached &&
    Date.now() - cached.cachedAtMs < RESOLVE_CACHE_MS
  ) {
    return cached.value;
  }

  const base = String(POLYGON_REST_BASE || "").replace(/\/+$/, "");
  const url = new URL(`${base}${FUTURES_SNAPSHOT_PATH}`);

  // Polygon snapshot expects the ROOT product code (MES), not MESZ26.
  url.searchParams.set("product_code", cleanCode);
  url.searchParams.set("apiKey", POLY_KEY);

  const r = await fetch(url.toString(), {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });

  if (!r.ok) {
    const txt = await r.text().catch(() => "");
    throw new Error(`Polygon futures snapshot ${r.status} ${txt}`);
  }

  const json = await readJsonResponse(r, "Polygon futures snapshot");
  const results = Array.isArray(json?.results) ? json.results : [];

  const candidates = results
    .map((row) => normalizeCandidate(row, cleanCode))
    .filter(Boolean);

  let selected = null;
  let selectionRule = null;

  if (requestedContract) {
    /*
     * Schwab/Engine 10 uses a two-digit year code (MESZ26).
     * Polygon/Massive futures tickers use the final year digit (MESZ6).
     *
     * Examples:
     *   MESU26 -> MESU6
     *   MESZ26 -> MESZ6
     *   MESH27 -> MESH7
     */
    const polygonRequestedContract = polygonTickerOfExplicit(explicitContract);

    selected =
      candidates.find(
        (candidate) =>
          String(candidate?.ticker || "")
            .trim()
            .toUpperCase() === polygonRequestedContract
      ) || null;

    selectionRule = "explicit_contract_exact_ticker_year_normalized";

    // An expired quarterly equity-index contract is no longer in the snapshot. Its bars are still served
    // by the aggs endpoint, so an explicit request for it reads that ticker directly (history readers,
    // e.g. the ES Master history across rolls). Root requests (ES) never come here: default unchanged.
    if (!selected?.ticker) {
      const expiryMs = contractExpiryMs(polygonRequestedContract);
      if (expiryMs !== null && expiryMs <= Date.now() && Date.now() - expiryMs < EXPIRED_EXPLICIT_MAX_AGE_MS) {
        selected = { ticker: polygonRequestedContract, productCode: cleanCode, source: "explicit_expired_contract", expiredAtUtc: new Date(expiryMs).toISOString() };
        selectionRule = "explicit_expired_contract_direct";
      }
    }

    if (!selected?.ticker) {
      throw new Error(
        `Could not resolve explicit futures contract ${requestedContract} as Polygon ticker ${polygonRequestedContract} from product ${cleanCode}`
      );
    }
  } else {
    selected = pickNearestContract(candidates).selected;

    selectionRule =
      "plain_non_spread_contract_nearest_settlement_then_volume";

    if (!selected?.ticker) {
      throw new Error(
        `Could not resolve futures contract for ${cleanCode}`
      );
    }
  }

  const value = {
    productCode: cleanCode,
    requestedContract,
    resolvedSymbol: selected.ticker,
    selected,
    selectionRule,
    candidateCount: candidates.length,
    checkedAt: nowIso(),
  };

  resolveCache.set(cacheKey, {
    cachedAtMs: Date.now(),
    value,
  });

  return value;
}

function toUnixSecFromNs(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;

  if (n > 1e17) return Math.floor(n / 1e9);
  if (n > 1e14) return Math.floor(n / 1e6);
  if (n > 1e12) return Math.floor(n / 1000);

  return Math.floor(n);
}

function normFuturesAgg(b) {
  const time = toUnixSecFromNs(b?.window_start);
  const open = Number(b?.open);
  const high = Number(b?.high);
  const low = Number(b?.low);
  const close = Number(b?.close);
  const volume = Number(b?.volume ?? 0);

  if (![time, open, high, low, close].every(Number.isFinite)) return null;

  return {
    time,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
  };
}

async function fetchFuturesAggs({
  resolvedSymbol,
  resolution,
  startDate,
  endDate,
  limit,
  fastSignalProbe = false,
  probeNowMs = Date.now(),
}) {
  if (!POLY_KEY) {
    throw new Error("Missing Polygon API key");
  }

  const base = String(POLYGON_REST_BASE || "").replace(/\/+$/, "");
  const url = new URL(
    `${base}/futures/v1/aggs/${encodeURIComponent(resolvedSymbol)}`
  );

  url.searchParams.set("resolution", resolution);
  if (fastSignalProbe) {
    // Massive futures aggregates accepts nanosecond Unix timestamps.
    // A bounded 15-minute lookback avoids re-fetching 3 days every 10s.
    const windowStart = Math.max(0, Math.floor(probeNowMs - 15 * 60000));
    url.searchParams.set("window_start.gte", (BigInt(windowStart) * 1000000n).toString());
    url.searchParams.set("window_start.lte", (BigInt(Math.floor(probeNowMs)) * 1000000n).toString());
  } else {
    url.searchParams.set("window_start.gte", startDate);
    url.searchParams.set("window_start.lte", endDate);
  }
  url.searchParams.set("sort", "asc");
  url.searchParams.set("limit", fastSignalProbe ? "100" : "50000");
  url.searchParams.set("apiKey", POLY_KEY);

  const r = await fetch(url.toString(), {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });

  if (!r.ok) {
    const txt = await r.text().catch(() => "");
    throw new Error(`Polygon futures aggs ${r.status} ${txt}`);
  }

  const data = await readJsonResponse(r, "Polygon futures aggs");
  const arr = Array.isArray(data?.results) ? data.results : [];

  const bars = arr
    .map(normFuturesAgg)
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);

  const dedup = [];
  let last = -1;

  for (const b of bars) {
    if (b.time !== last) {
      dedup.push(b);
      last = b.time;
    }
  }

  return dedup.length > limit ? dedup.slice(-limit) : dedup;
}

router.get("/", async (req, res) => {
  try {
    const requestedSymbol = cleanProductCode(req.query.symbol || "ES");
    const explicitContract = parseExplicitFuturesContract(requestedSymbol);
    const productCode =
      explicitContract?.productCode ||
      requestedSymbol;

    const tfRaw = String(req.query.timeframe || "1m").toLowerCase();
    // Unknown timeframes used to fall back to 1m silently (Engine 22 found 1w -> 1m bars).
    if (!TF_MAP[tfRaw]) {
      return res.status(400).json({ ok: false, error: "UNSUPPORTED_TIMEFRAME", timeframe: tfRaw, supported: Object.keys(TF_MAP) });
    }
    const tf = tfRaw;
    const continuous = String(req.query.continuous || "");
    if (continuous && continuous !== "back_adjusted") {
      return res.status(400).json({ ok: false, error: "UNSUPPORTED_CONTINUOUS", continuous, supported: ["back_adjusted"] });
    }
    if (continuous && (requestedSymbol !== "ES" || explicitContract || !CONTINUOUS_FRAMES.includes(tf))) {
      return res.status(400).json({ ok: false, error: "CONTINUOUS_NOT_AVAILABLE", note: "symbol=ES with timeframe " + CONTINUOUS_FRAMES.join("/") });
    }
    const resolution = TF_MAP[tf];

    const limit = clampInt(req.query.limit, 1, 50000, 1500);
    // An isolated, bounded read-only market-event probe. Normal OHLC unchanged.
    const fastSignalProbe =
      String(req.query.fastSignalProbe || "") === "1" &&
      requestedSymbol === "ES" && tf === "1m";

    const resolver = await resolveFuturesContract(requestedSymbol);
    const resolvedSymbol = resolver.resolvedSymbol;

    // Optional longer look-back for research/display readers (ES Master history). Default unchanged.
    const daysParam = Number(req.query.days);
    const targetDays = Number.isFinite(daysParam) && daysParam > 0
      ? Math.min(800, Math.floor(daysParam))
      : DAYS_BY_TF[tf] ?? 10;
    const endMs = Date.now();
    const startMs = endMs - targetDays * 24 * 60 * 60 * 1000;

    const startDate = formatDateUTC(startMs);
    const endDate = formatDateUTC(endMs + 24 * 60 * 60 * 1000);

    const bars = await fetchFuturesAggs({
      resolvedSymbol,
      resolution,
      startDate,
      endDate,
      limit,
      fastSignalProbe,
      probeNowMs: endMs,
    });

    if (String(req.query.debug || "") === "1") {
      return res.json({
        ok: true,
        requestedSymbol,
        productCode,
        resolvedSymbol,
        timeframe: tf,
        resolution,
        limit,
        startDate,
        endDate,
        resolver,
        fastSignalProbe,
        count: bars.length,
        firstBar: bars[0] || null,
        lastBar: bars[bars.length - 1] || null,
        bars,
      });
    }

    res.setHeader("Cache-Control", "no-store");

    if (continuous === "back_adjusted") {
      // Engine 11 research series (owner Dec 16 2026): never for zones, labels or the chart.
      try {
        const pagesDir = path.join(process.env.ENGINE11_HISTORY_ROOT || "/var/data/replay/engine11", "pages", CONTINUOUS_FOLDER);
        const historyBars = readHistoryBars({ pagesDir, frame: tf, need: limit });
        const out = buildBackAdjusted({ historyBars, liveBars: bars, liveCode: resolvedSymbol, limit, frame: tf });
        res.setHeader("X-Price-Basis", "BACK_ADJUSTED_RESEARCH");
        res.setHeader("X-Basis-Contract", out.basisContract);
        return res.json(out.bars);
      } catch (e) {
        return res.status(503).json({ ok: false, error: e?.code || "CONTINUOUS_UNAVAILABLE", detail: String(e?.message || e) });
      }
    }

    return res.json(bars);
  } catch (e) {
    console.error("[/api/v1/futures/ohlc] error:", e?.stack || e);

    return res.status(502).json({
      ok: false,
      error: "upstream_error",
      detail: String(e?.message || e),
    });
  }
});
