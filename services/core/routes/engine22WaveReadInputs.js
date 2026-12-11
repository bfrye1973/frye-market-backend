// Engine 22 A10 (issue #469): GET /api/engine22/wave-read-inputs?symbol=ES[&cursor=<token>|&since=<ISO>]
// Read-only inputs for the 30-min AI Wave Analyst, from the latest cached snapshot. Research only.
// The Engine 22 Wave Reader AI (shadow) reads the same handler in process; with ENGINE22_WAVE_READER_ENABLED on, its latest
// summary rides along as `aiWaveRead` (off: the body is unchanged).
import express from "express";
import { createWaveReadInputsHandler } from "../logic/engine22/readInputs/waveReadInputsHandlerV1.js";
import { withAiWaveRead } from "./engine22WaveReader.js";

const router = express.Router();
const handler = createWaveReadInputsHandler();
// Shared with the Wave Reader / wave overlay (one snapshot cache per process).
export const waveReadInputsHandler = handler;
router.get("/", async (req, res) => {
  const { status, body } = await handler.handle(req.query || {});
  res.set("Cache-Control", "no-store");
  res.status(status).json(withAiWaveRead(body));
});
export default router;
