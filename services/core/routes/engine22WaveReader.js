// Engine 22 WAVE READER AI — routes (under /api/v1). SHADOW: describes only; never trades, never creates permission.
// Switch ENGINE22_WAVE_READER_ENABLED (default OFF). Pattern: routes/engine3ChartReader.js.
//   GET /engine22/wave-reader/latest              the latest read (full) + summary + budget
//   GET /engine22/wave-reader/saved?date=         reads logged that AZ day (append-only JSONL on the server disk): id, triggers, status, kinds
//   GET /engine22/wave-reader/saved/:date/:id     one logged read (id = its ISO time)
// The latest summary also rides on GET /api/engine22/wave-read-inputs as `aiWaveRead` (only when the switch is on).

import express from "express";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { waveReaderEnabled } from "../logic/engine22/waveReader/switches.js";
import { waveReaderDir, azDate } from "../logic/engine22/waveReader/waveReaderV1.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function readLoggedReads(dir, date) {
  const f = path.join(dir, `${date}.jsonl`);
  if (!fs.existsSync(f)) return [];
  const out = [];
  for (const line of (await fsp.readFile(f, "utf8")).split("\n")) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch {} }
  return out;
}

// The reader instance that GET /api/engine22/wave-read-inputs reads `aiWaveRead` from (set by server.js).
let inputsReader = null;
export function setWaveReaderForInputs(reader) { inputsReader = reader; }
/** Adds `aiWaveRead` to a wave-read-inputs body when the switch is on. Off: returns the very same body (byte-identical). */
export function withAiWaveRead(body, env = process.env, reader = inputsReader) {
  if (!waveReaderEnabled(env) || !body || typeof body !== "object") return body;
  return { ...body, aiWaveRead: reader?.latestSummary?.() ?? { status: "NO_READ_YET", shadow: true, noEffectOnTrading: true } };
}

export function makeEngine22WaveReaderRouter({ env = process.env, reader: readerOrGetter = null } = {}) {
  const router = express.Router();
  const getReader = () => (typeof readerOrGetter === "function" ? readerOrGetter() : readerOrGetter);
  const off = (res) => res.json({ ok: true, enabled: false, note: "Engine 22 Wave Reader is off (ENGINE22_WAVE_READER_ENABLED)." });
  const dir = () => getReader()?.dir ?? waveReaderDir(env);
  router.get("/engine22/wave-reader/latest", (req, res) => {
    if (!waveReaderEnabled(env)) return off(res);
    const r = getReader();
    return res.json({ ok: true, enabled: true, shadow: true, noEffectOnTrading: true, status: r?.status?.() ?? null, summary: r?.latestSummary?.() ?? null, read: r?.latest?.() ?? null });
  });
  router.get("/engine22/wave-reader/saved", async (req, res) => {
    if (!waveReaderEnabled(env)) return off(res);
    const date = String(req.query.date || azDate(Date.now()));
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const reads = await readLoggedReads(dir(), date);
    return res.json({ ok: true, date, reads: reads.map((r) => ({ id: r.id, triggers: r.triggers, status: r.status, kinds: r.kinds, gate: r.gate })) });
  });
  router.get("/engine22/wave-reader/saved/:date/:id", async (req, res) => {
    if (!waveReaderEnabled(env)) return off(res);
    const { date, id } = req.params;
    if (!DATE_RE.test(date) || !/^[0-9T:.\-Z]{10,30}$/.test(id)) return res.status(400).json({ ok: false, error: "BAD_NAME" });
    const r = (await readLoggedReads(dir(), date)).find((x) => x.id === id);
    if (!r) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    return res.json(r);
  });
  return router;
}
