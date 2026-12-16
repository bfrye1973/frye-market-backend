// Engine 29 CHART READER AI — switch and settings (issue #914, owner Dec 16 2026 07:28 AZ). SHADOW ONLY, default OFF.
//   ENGINE29_CHART_READER_ENABLED        the switch (default OFF; the owner turns it on). Also needs ENGINE3_PICTURE_ENABLED
//                                        (it reads Engine 3's pictures) and the existing ANTHROPIC_API_KEY Render secret.
//   ENGINE29_CHART_READER_MODEL          default = Engine 3 Chart Reader's model (ENGINE3_CHART_READER_MODEL, else claude-sonnet-5-5).
//   ENGINE29_CHART_READER_EFFORT         default = Engine 3 Chart Reader's effort (ENGINE3_CHART_READER_EFFORT, else high).
//   ENGINE29_CHART_READER_MAX_USD_PER_DAY  default 5 (issue #914). A cap hit sends ONE phone alert that AZ day.
//   ENGINE29_CHART_READER_MAX_PER_DAY    default 100 (the default schedule is ~72 reads on a full weekday).
//   ENGINE29_CHART_READER_OFF_HOURS_MIN  default 30: outside the regular session only the :00 / :30 closes are read.
//   ENGINE29_CHART_READER_DELAY_SEC      default 60: a read starts no earlier than 60 s after its 10m close (pictures exist).
//   ENGINE29_CHART_READER_TIMEOUT_MS     default 240000 (same as Engine 3's call).
//   ENGINE29_CHART_READER_DIR            default /var/data/replay/engine29/chart-reader (os tmp when no disk).
// Never creates permission, never feeds a vote, never trades.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ON = new Set(["yes", "true", "on", "1"]);
const PERSISTENT = "/var/data/replay";

export const engine29ChartReaderEnabled = (env = process.env) => ON.has(String(env?.ENGINE29_CHART_READER_ENABLED ?? "").trim().toLowerCase());

const posNum = (v, d) => { const n = Number(v); return String(v ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? n : d; };
const EFFORTS = ["low", "medium", "high"];

export function engine29ChartReaderSettings(env = process.env) {
  const effort = String(env?.ENGINE29_CHART_READER_EFFORT || env?.ENGINE3_CHART_READER_EFFORT || "").toLowerCase();
  return {
    enabled: engine29ChartReaderEnabled(env),
    keyPresent: !!env?.ANTHROPIC_API_KEY, // presence only; the value is never read here
    model: String(env?.ENGINE29_CHART_READER_MODEL || env?.ENGINE3_CHART_READER_MODEL || "claude-sonnet-5-5"),
    effort: EFFORTS.includes(effort) ? effort : "high",
    maxUsdPerDay: posNum(env?.ENGINE29_CHART_READER_MAX_USD_PER_DAY, 5),
    maxPerDay: posNum(env?.ENGINE29_CHART_READER_MAX_PER_DAY, 100),
    offHoursEveryMin: posNum(env?.ENGINE29_CHART_READER_OFF_HOURS_MIN, 30),
    delayMs: posNum(env?.ENGINE29_CHART_READER_DELAY_SEC, 60) * 1000,
    timeoutMs: posNum(env?.ENGINE29_CHART_READER_TIMEOUT_MS, 240000),
  };
}

export function engine29ChartReaderDir(env = process.env) {
  const explicit = String(env?.ENGINE29_CHART_READER_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine29", "chart-reader");
}
