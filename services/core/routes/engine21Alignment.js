import express from "express";
import { computeEngine21Alignment } from "../logic/engine21Alignment.js";
import { getEngine21AlignmentV1 } from "../logic/engine21AlignmentV1.js";
import { readHistoryDay } from "../logic/engine21AlignmentHistory.js";

const router = express.Router();

router.get("/engine21-alignment", async (req, res) => {
  try {
    const tf = req.query.tf || "30m";
    const result = await computeEngine21Alignment({ tf });
    res.json(result);
  } catch (err) {
    console.error("[engine21-alignment] error:", err);
    res.status(500).json({
      ok: false,
      error: "ENGINE_21_FAILED",
      detail: String(err?.message || err),
    });
  }
});

// v1: 8 symbols, 10m + 30m finished candles, live price, display only. v0 above is unchanged.
router.get("/engine21-alignment/v1", async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await getEngine21AlignmentV1());
  } catch (err) {
    console.error("[engine21-alignment/v1] error:", err);
    res.status(500).json({ ok: false, error: "ENGINE_21_V1_FAILED" });
  }
});

// Saved readings for one Arizona day: ?date=YYYY-MM-DD&tf=10m|30m (both optional). Read only.
router.get("/engine21-alignment/v1/history", (req, res) => {
  try {
    const out = readHistoryDay({ date: req.query.date, tf: req.query.tf });
    res.setHeader("Cache-Control", "no-store");
    res.status(out.ok ? 200 : 400).json(out);
  } catch (err) {
    console.error("[engine21-alignment/v1/history] error:", err);
    res.status(500).json({ ok: false, error: "ENGINE_21_HISTORY_FAILED" });
  }
});

export default router;
