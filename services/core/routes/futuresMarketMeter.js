// ES Futures Market Meter — V2
//
// GET /api/v1/futures/market-meter?symbol=ES
//
// V2 goal:
// - Keep ES separate from SPY Market Meter.
// - Use SPY-style logic for 10m / 30m / 1h.
// - 30m uses strict structure tiers like SPY 30m.
// - 1h gets hard caps when price is below 10/20 EMA.
// - 4h / EOD remain basic for now and will be tuned next.
//
// The formula lives in services/core/logic/futuresMeter/esMarketMeterCore.js (shared with the Engine 28
// Gear Coach rebuild, Dec 9 2026). This route only fetches bars and serves the result; output unchanged.

import express from "express";
import {
  TF_CONFIG,
  nowIso,
  computeTimeframeMeter,
  buildMarketMeterResponse,
} from "../logic/futuresMeter/esMarketMeterCore.js";

const router = express.Router();
export default router;

function getSelfBaseUrl() {
  const port = process.env.PORT || 10000;
  return `http://127.0.0.1:${port}`;
}

async function fetchBarsFromExistingRoute(symbol, tf, limit) {
  const base = getSelfBaseUrl();
  const url = new URL(`${base}/api/v1/futures/ohlc`);
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("timeframe", tf);
  url.searchParams.set("limit", String(limit));

  const r = await fetch(url.toString(), { cache: "no-store", headers: { Accept: "application/json" } });

  if (!r.ok) {
    const txt = await r.text().catch(() => "");
    throw new Error(`futures ohlc ${tf} failed ${r.status} ${txt.slice(0, 300)}`);
  }

  const json = await r.json();
  return Array.isArray(json) ? json : json?.bars || [];
}

router.get("/", async (req, res) => {
  try {
    const symbol = String(req.query.symbol || "ES").trim().toUpperCase();
    const lights = {};
    const errors = {};

    await Promise.all(
      Object.entries(TF_CONFIG).map(async ([tf, cfg]) => {
        try {
          const bars = await fetchBarsFromExistingRoute(symbol, tf, cfg.limit);
          lights[tf] = computeTimeframeMeter(tf, bars);
        } catch (err) {
          errors[tf] = String(err?.message || err);
          lights[tf] = {
            ok: false,
            tf,
            label: cfg.label,
            score: null,
            state: "neutral",
            tone: "info",
            reason: "FETCH_FAILED",
            error: String(err?.message || err),
            updated_at_utc: nowIso(),
          };
        }
      })
    );

    res.setHeader("Cache-Control", "no-store");

    return res.json(buildMarketMeterResponse({ symbol, lights, errors }));
  } catch (err) {
    console.error("[/api/v1/futures/market-meter] error:", err?.stack || err);
    return res.status(500).json({
      ok: false,
      error: "futures_market_meter_failed",
      detail: String(err?.message || err),
      updated_at_utc: nowIso(),
    });
  }
});
