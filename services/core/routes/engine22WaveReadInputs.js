// Engine 22 A10 (issue #469): GET /api/engine22/wave-read-inputs?symbol=ES[&cursor=<token>|&since=<ISO>]
// Read-only inputs for the 30-min AI Wave Analyst, from the latest cached snapshot. Research only.
// Live fibs (owner 12/03 19:09 AZ): GET /api/v1/engine22/live-fibs?symbol=ES (also /api/engine22/live-fibs), built at
// request time from the same cached state (one handler, one snapshot cache). 503 when no usable snapshot.
import express from "express";
import { createWaveReadInputsHandler } from "../logic/engine22/readInputs/waveReadInputsHandlerV1.js";

const handler = createWaveReadInputsHandler();
const router = express.Router();
router.get("/", async (req, res) => {
  const { status, body } = await handler.handle(req.query || {});
  res.set("Cache-Control", "no-store");
  res.status(status).json(body);
});

export function makeLiveFibsRouter(h = handler) {
  const r = express.Router();
  r.get("/", async (req, res) => {
    const { status, body } = await h.liveFibs(req.query || {});
    res.set("Cache-Control", "no-store");
    res.status(status).json(body);
  });
  return r;
}
export const engine22LiveFibsRouter = makeLiveFibsRouter();
export default router;
