// Engine 3 v8 routes (read only). GET /api/v1/engine3/v8/latest — the latest record from the strategy snapshot;
// GET /api/v1/engine3/v8/day?date=YYYY-MM-DD — that day's change log; GET /api/v1/engine3/v8/ledger — the GO ledger.
// Read only: nothing here changes trading. The record itself is what Engine 6 trades PAPER from.
import express from "express";
import fs from "node:fs";
import { DEFAULT_SNAPSHOT_FILE } from "./traderView.js";
import { engine3V8Enabled } from "../logic/engine3/v8/decide.js";
import { v8Dir, readDay, readLedger, azDate } from "../logic/engine3/v8/v8Store.js";

const STRATEGY = "intraday_scalp@10m";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function readV8FromSnapshot(file = DEFAULT_SNAPSHOT_FILE) {
  try {
    const snap = JSON.parse(fs.readFileSync(file, "utf8"));
    const node = snap?.strategies?.[STRATEGY] ?? null;
    return { ok: true, record: node?.confluence?.context?.reaction?.engine3V8 ?? null };
  } catch (e) { return { ok: false, error: String(e?.message || e).slice(0, 200) }; }
}

export function makeEngine3V8Router({ env = process.env, snapshotFile = DEFAULT_SNAPSHOT_FILE } = {}) {
  const router = express.Router();
  const sw = () => ({ enabled: engine3V8Enabled(env), mode: "PAPER_VIA_ENGINE6" });
  router.get("/engine3/v8/latest", (req, res) => {
    if (!engine3V8Enabled(env)) return res.json({ ok: true, ...sw(), note: "Engine 3 v8 is off (ENGINE3_V8_ENABLED)." });
    return res.json({ ...readV8FromSnapshot(snapshotFile), ...sw() });
  });
  router.get("/engine3/v8/day", (req, res) => {
    const date = String(req.query.date || azDate(Date.now()));
    if (!DATE_RE.test(date)) return res.status(400).json({ ok: false, error: "date must be YYYY-MM-DD" });
    const lines = readDay(v8Dir(env), date);
    return res.json({ ok: true, date, ...sw(), changes: lines.length, lines });
  });
  router.get("/engine3/v8/ledger", (req, res) => res.json({ ok: true, ...sw(), entries: readLedger(v8Dir(env)) }));
  return router;
}

export default makeEngine3V8Router;
