// services/core/logic/alerts/paperTradeAlertLauncher.js
//
// Engine 28 Watchdog (#439) — fire-and-forget launcher for the PAPER trade
// alert job, called by the 3-minute scheduler AFTER the cycle has finished
// and its lock is released.
//
// - Never awaited by the scheduler, never throws, never changes its result.
// - At most one alert run in flight; a hung run is killed after a bounded
//   timeout, so runs cannot pile up.
// - Off unless PAPER_TRADE_ALERTS_ENABLED=1.
//
// No trading, order or Journal authority.

import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIR = path.resolve(__dirname, "..", "..");
export const PAPER_TRADE_ALERT_JOB = path.resolve(CORE_DIR, "jobs/alertPaperTradeEvents.js");

export const DEFAULT_TIMEOUT_MS = 90 * 1000;
const MIN_TIMEOUT_MS = 5 * 1000;
const MAX_TIMEOUT_MS = 120 * 1000;

let inFlight = null;

export function resolveAlertTimeoutMs(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(n)));
}

function safeLog(log, line) {
  try { log?.(line); } catch { /* diagnostic only */ }
}

export function launchPaperTradeAlerts({ env = process.env, spawnFn = spawn, log = console.log } = {}) {
  try {
    if (String(env?.PAPER_TRADE_ALERTS_ENABLED || "") !== "1") return { launched: false, reason: "DISABLED" };
    if (inFlight) {
      safeLog(log, "[paper-trade-alerts] previous run still in flight; skipped this cycle");
      return { launched: false, reason: "PREVIOUS_RUN_IN_FLIGHT" };
    }
    const timeoutMs = resolveAlertTimeoutMs(env?.PAPER_TRADE_ALERTS_TIMEOUT_MS);
    const child = spawnFn("node", [PAPER_TRADE_ALERT_JOB], { cwd: CORE_DIR, env, stdio: ["ignore", "pipe", "pipe"] });
    inFlight = child;
    let out = "";
    let settled = false;
    const timer = setTimeout(() => {
      safeLog(log, `[paper-trade-alerts] timed out after ${timeoutMs}ms; killed`);
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
    }, timeoutMs);
    try { timer.unref?.(); } catch { /* optional */ }
    const done = (label) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      inFlight = null;
      safeLog(log, `[paper-trade-alerts] ${label} ${out.slice(-2000).trim()}`);
    };
    try { child.stdout?.on("data", (d) => { out = (out + d.toString()).slice(-4000); }); } catch { /* ignore */ }
    try { child.stderr?.on("data", (d) => { out = (out + d.toString()).slice(-4000); }); } catch { /* ignore */ }
    child.on("error", (err) => done(`error ${String(err?.message || err)}`));
    child.on("close", (code) => done(`exit=${code}`));
    return { launched: true, timeoutMs };
  } catch (error) {
    inFlight = null;
    safeLog(log, `[paper-trade-alerts] launch failed ${String(error?.message || error)}`);
    return { launched: false, reason: "LAUNCH_FAILED" };
  }
}

// Test helper only.
export function _resetPaperTradeAlertLauncherForTests() {
  inFlight = null;
}
