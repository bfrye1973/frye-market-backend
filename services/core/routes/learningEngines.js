// services/core/routes/learningEngines.js
// Engine Learning page (owner request, Dec 6 2026). READ-ONLY.
//   GET /api/v1/learning/engines       -> list: id, name, role, status, lastRunAt, latest summary, open proposals
//   GET /api/v1/learning/engines/:id   -> detail: latest + recent entries (markdown), proposals, facts, source
// Engines come from services/core/logic/learning/learningRegistry.js (one entry per engine).
import express from "express";
import { createLearningService } from "../logic/learning/learningEngines.js";

export function makeLearningEnginesRouter({ service = createLearningService() } = {}) {
  const router = express.Router();
  router.get("/learning/engines", async (req, res) => {
    res.set("cache-control", "no-store");
    try {
      res.json(await service.list());
    } catch (e) {
      res.status(500).json({ error: String(e?.message || e).slice(0, 160) });
    }
  });
  router.get("/learning/engines/:id", async (req, res) => {
    res.set("cache-control", "no-store");
    try {
      const out = await service.detail(String(req.params.id || ""));
      if (!out) return res.status(404).json({ error: "unknown engine id" });
      res.json(out);
    } catch (e) {
      res.status(500).json({ error: String(e?.message || e).slice(0, 160) });
    }
  });
  return router;
}

export default makeLearningEnginesRouter;
