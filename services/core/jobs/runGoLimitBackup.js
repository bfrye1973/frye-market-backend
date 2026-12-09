// services/core/jobs/runGoLimitBackup.js
//
// GO limit backup, Engine 8 working-order cycle (owner Dec 8 2026; flag ENGINE6_GO_LIMIT_BACKUP_ENABLED, default
// OFF). Step 4B of run-all-engines, AFTER the market path (step 4), so the market path is never delayed.
// Reads the frozen ES snapshot; places / fills / cancels the one WORKING limit; a fill is booked only through the
// protected Engine 8 route. Never calls a broker. Always exits 0: its result never fails the pipeline.
// ENGINE6_GO_LIMIT_MARKET_ORDER_CREATED=1 (set by the runner when step 4 booked a market entry): place nothing.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { goLimitEnabled } from "../logic/engine28GoLimit/goLimitConfig.js";

const CORE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SNAPSHOT_FILE = path.resolve(CORE_DIR, "data", "strategy-snapshot-es.json");
const out = (payload) => { console.log(JSON.stringify({ ...payload, evaluatedAt: new Date().toISOString() })); process.exit(0); };

if (!goLimitEnabled(process.env)) out({ ok: true, skipped: true, reason: "ENGINE6_GO_LIMIT_BACKUP_DISABLED" });
if (process.env.ENGINE8_AUTO_PAPER_EXECUTION_ENABLED !== "1") out({ ok: true, skipped: true, reason: "ENGINE8_AUTO_PAPER_EXECUTION_DISABLED" });
if (process.env.REPLAY_MODE === "1" || process.env.ENGINE12_REPLAY_MODE === "1") out({ ok: true, skipped: true, reason: "REPLAY_EXECUTION_FORBIDDEN" });

let snapshot = null;
try {
  snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, "utf8"));
} catch (error) {
  snapshot = null; // the cycle still enforces kill switch / expiry on a working order
}
try {
  const { runGoLimitCycle } = await import("../logic/engine28GoLimit/goLimitCycle.js");
  const report = await runGoLimitCycle({ snapshot, marketOrderCreated: process.env.ENGINE6_GO_LIMIT_MARKET_ORDER_CREATED === "1" });
  out({ ok: true, skipped: false, goLimit: report });
} catch (error) {
  out({ ok: false, error: `GO_LIMIT_JOB_ERROR: ${String(error?.message || error).slice(0, 200)}` });
}
