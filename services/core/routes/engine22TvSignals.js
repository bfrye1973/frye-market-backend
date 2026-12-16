// Engine 22 — TradingView ABC Model webhook (owner 12/16). POST /api/v1/engine22/tv-signals/:token (TradingView "Webhook URL"),
// GET /api/v1/engine22/tv-signals?since=<ISO>&limit=<n> for the Wave Reader / dashboard. Evidence only: no orders, no permission.
import express from "express";
import {tokenOk, normalizeSignal, appendSignal, readSignals, makeRateLimiter, TV_SIGNALS_SCHEMA} from "../logic/engine22/tvSignals/tvSignalsStoreV1.js";

const router = express.Router();
const allow = makeRateLimiter();

router.post("/:token", express.text({type: "*/*", limit: "16kb"}), (req, res) => {
  if (typeof process.env.TV_WEBHOOK_TOKEN !== "string" || process.env.TV_WEBHOOK_TOKEN.length < 16) return res.status(503).json({ok: false, reason: "WEBHOOK_OFF"});
  if (!tokenOk(req.params.token)) return res.status(404).json({ok: false});
  if (!allow()) return res.status(429).json({ok: false, reason: "RATE_LIMIT"});
  try {
    const sig = normalizeSignal(req.body);
    if (!sig.message) return res.status(400).json({ok: false, reason: "EMPTY"});
    appendSignal(sig);
    return res.json({ok: true, receivedAtUtc: sig.receivedAtUtc});
  } catch (err) {
    console.warn(`[engine22 tv-signals] store error: ${err?.message || err}`);
    return res.status(500).json({ok: false, reason: "STORE_ERROR"});
  }
});

router.get("/", (req, res) => {
  const events = readSignals({since: typeof req.query.since === "string" ? req.query.since : null, limit: req.query.limit});
  res.json({schema: TV_SIGNALS_SCHEMA, webhookOn: typeof process.env.TV_WEBHOOK_TOKEN === "string" && process.env.TV_WEBHOOK_TOKEN.length >= 16,
    count: events.length, events, evidenceOnly: true, noExecution: true, noPermissionCreated: true});
});

export default router;
