import express from "express";
import { computeEngine21Alignment } from "../logic/engine21Alignment.js";
import { getEngine21AlignmentV1 } from "../logic/engine21AlignmentV1.js";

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

export default router;
