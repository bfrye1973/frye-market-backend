// Engine 22 A10 (issue #469): GET /api/engine22/wave-read-inputs?symbol=ES[&cursor=<token>|&since=<ISO>]
// Read-only inputs for the 30-min AI Wave Analyst, from the latest cached snapshot. Research only.
import express from "express";
import { createWaveReadInputsHandler } from "../logic/engine22/readInputs/waveReadInputsHandlerV1.js";

const router = express.Router();
const handler = createWaveReadInputsHandler();
router.get("/", async (req, res) => {
  const { status, body } = await handler.handle(req.query || {});
  res.set("Cache-Control", "no-store");
  res.status(status).json(body);
});
export default router;
