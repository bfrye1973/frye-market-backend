// services/core/logic/engine25/distributionV2Log.js
//
// Recorder for the Distribution v2 card (owner Dec 29 2026: "start recording the real data now plus a dashboard
// indicator that draws it under your chart"). The live card keeps only its last 8 readings, so nothing older could
// be tested. This appends one small row per 10-minute slot to a JSONL file on the persistent disk.
// Display / research only: nothing reads it to trade.
import fs from "fs";
import path from "path";

export const DISTRIBUTION_LOG_SCHEMA = "engine25.distributionV2.log.v1";
export const SLOT_MS = 10 * 60 * 1000;
const TFS = ["10m", "30m", "1h", "4h"];

export function distributionLogFile(env = process.env) {
  if (env.ENGINE25_DISTRIBUTION_LOG_FILE) return env.ENGINE25_DISTRIBUTION_LOG_FILE;
  // Same place as the ES bar archive: ${REPLAY_DATA_DIR}/replay/... (on Render /var/data/replay is the persistent
  // disk). HOTFIX Dec 29 2026: writing straight into ${REPLAY_DATA_DIR} (/var/data) saved nothing on the server.
  const base = String(env.REPLAY_DATA_DIR || "/var/data").trim().replace(/\/+$/, "");
  return path.join(base, "replay", "engine25", "engine25-distribution-v2-log.jsonl");
}

const num = (v) => (Number.isFinite(Number(v)) && v !== null ? Math.round(Number(v) * 100) / 100 : null);

/** One compact row from the published distributionPressure (v2). Returns null if it is not a v2 object. */
export function toLogRow(dp, now = Date.now()) {
  if (!dp || dp.schema !== "engine25.distributionPressure.v2") return null;
  const tf = {};
  for (const k of TFS) {
    const o = dp.observations?.[k];
    tf[k] = o ? { pressure: num(o.pressure), available: o.available === true, freshness: o.freshnessState ?? null, sourceAt: o.sourceTimestamp ?? null } : null;
  }
  return {
    t: now,
    slot: Math.floor(now / SLOT_MS) * SLOT_MS,
    card: num(dp.rawPressure), // the number on the DISTRIBUTION card (4h structural pressure, %)
    label: dp.pressureLabel ?? null,
    state: dp.integratedState ?? null,
    tf,
  };
}

function lastSlot(file) {
  try {
    const st = fs.statSync(file);
    const fd = fs.openSync(file, "r");
    try {
      const len = Math.min(st.size, 4096);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      const lines = buf.toString("utf8").trim().split("\n");
      return JSON.parse(lines[lines.length - 1]).slot ?? null;
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

function noteStatus(file, result, now) {
  // Last attempt, so the history route can say why nothing is recorded (HOTFIX Dec 29 2026: #1102 wrote nothing live).
  try { fs.writeFileSync(`${file}.status.json`, JSON.stringify({ at: new Date(now).toISOString(), pid: process.pid, file, written: result.written, reason: result.reason ?? null })); } catch { /* ignore */ }
  if (!result.written && result.reason !== "SLOT_ALREADY_RECORDED") console.error(`[distributionV2Log] not written: ${result.reason} (${file})`);
  return result;
}

/** Append at most one row per 10-minute slot. Never throws (the card must keep publishing). */
export function recordDistributionV2(dp, { now = Date.now(), file = distributionLogFile() } = {}) {
  let result;
  try {
    const row = toLogRow(dp, now);
    if (!row) result = { written: false, reason: `NOT_V2 (schema ${dp?.schema ?? "none"})` };
    else if (lastSlot(file) === row.slot) result = { written: false, reason: "SLOT_ALREADY_RECORDED" };
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, JSON.stringify(row) + "\n");
      result = { written: true, row };
    }
  } catch (err) {
    result = { written: false, reason: String(err?.message || err) };
  }
  return noteStatus(file, result, now);
}

export function recorderStatus(file = distributionLogFile()) {
  let size = null; let status = null;
  try { size = fs.statSync(file).size; } catch { /* no file yet */ }
  try { status = JSON.parse(fs.readFileSync(`${file}.status.json`, "utf8")); } catch { /* none yet */ }
  return { file, exists: size !== null, size, lastAttempt: status };
}

/** Rows (oldest first) with t >= fromMs; one per slot (the last one wins). */
export function readDistributionLog({ fromMs = 0, file = distributionLogFile() } = {}) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return []; }
  const bySlot = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.t >= fromMs) bySlot.set(r.slot, r); } catch { /* skip a torn line */ }
  }
  return [...bySlot.values()].sort((a, b) => a.t - b.t);
}
