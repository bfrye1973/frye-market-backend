import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
import { resolveSystemOperatingSession } from "../logic/engine25/buildParticipationArtifact.js";

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CORE_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(CORE_DIR, "data");

const STEPS = [
  {
    name: "engine25_full_market_health",
    job: "updateEngine25Full.js",
  },
  {
    name: "engine25_historical_full_replay",
    job: "updateEngine25HistoricalReplayFull.js",
  },
  {
    name: "engine25_composite_overlay_6mo",
    job: "buildEngine25CompositeOverlay6mo.js",
  },
  {
    name: "engine25_es_zone_aware_read",
    job: "buildEngine25EsZoneAwareRead.js",
  },
  {
    name: "engine25_sector_card_proxy_breadth",
    job: "snapshotEngine25SectorCardBreadth.js",
  },
  {
    name: "engine25_zone_classification",
    job: "buildEngine25ZoneClassification.js",
  },
  {
    name: "engine25_context",
    job: "buildEngine25Context.js",
  },
];

// The Core cron must write on backend-1, never in its own container.
const CORE_STEPS = [
  { name: "engine25_historical_full_replay", job: "updateEngine25HistoricalReplayFull.js" },
  { name: "engine25_composite_overlay_6mo", job: "buildEngine25CompositeOverlay6mo.js" },
  { name: "engine25_es_zone_aware_read", job: "buildEngine25EsZoneAwareRead.js" },
];
const CORE_REQUIRED_FILES = [
  "engine25-historical-replay-macro-distribution-breadth-6mo.json",
  "engine25-composite-overlay-6mo.json",
  "engine25-es-zone-aware-read.json",
];

const REQUIRED_FILES = [
  "engine25-market-health.json",
  "engine25-participation.json",
  "engine25-historical-replay-macro-distribution-breadth-6mo.json",
  "engine25-composite-overlay-6mo.json",
  "engine25-es-zone-aware-read.json",
  "engine25-sector-card-breadth-snapshots.json",
  "engine25-zone-classification.json",
  "engine25-context.json",
];

const LIVE_STEPS = [
  {
    name: "engine25_news_events",
    job: "updateEngine25NewsEvents.js",
    required: false,
  },
  {
    name: "engine25_intraday_macro",
    job: "updateEngine25IntradayMacro.js",
    required: true,
  },
  {
    name: "engine25_participation",
    job: "updateEngine25Participation.js",
    required: true,
  },
  {
    name: "engine25_sector_card_proxy_breadth",
    job: "snapshotEngine25SectorCardBreadth.js",
    required: true,
  },
  {
    name: "engine25_es_zone_aware_read",
    job: "buildEngine25EsZoneAwareRead.js",
    required: true,
  },
  {
    name: "engine25_zone_classification",
    job: "buildEngine25ZoneClassification.js",
    required: true,
  },
  {
    name: "engine25_context",
    job: "buildEngine25Context.js",
    required: true,
  },
  {
    // Volume Turn add-on: SHADOW ONLY, own files only, always exits 0. LAST, after every
    // required step, with its own timeout (killed after 50 s; the job caps itself at 45 s).
    name: "engine25_volume_turn_shadow",
    job: "updateEngine25VolumeTurn.js",
    required: false,
    timeoutMs: 50000,
  },
];

// When ES is closed, re-publish equity participation context only.
// Never run ES/macro/Engine29/permission steps in this mode.
const CLOSED_EQUITY_STEPS = [
  { name: "engine25_participation", job: "updateEngine25Participation.js", required: true },
];
const CLOSED_EQUITY_REQUIRED_FILES = ["engine25-participation.json"];

const LIVE_REQUIRED_FILES = [
  "engine25-news-events.json",
  "engine25-intraday-macro.json",
  "engine25-participation.json",
  "engine25-sector-card-breadth-snapshots.json",
  "engine25-es-zone-aware-read.json",
  "engine25-zone-classification.json",
  "engine25-context.json",
];

// LIVE is never blocked by history (2026-12-14, #863: after the ESZ6 -> ESH7 roll the 6-month replay
// could not get 126 ES daily bars, and because it was a required bootstrap step no LIVE step ran).
// When bootstrap files are missing in LIVE mode (data dir is wiped on every deploy/restart):
//   1. market health runs first, NON-REQUIRED, with its own timeout;
//   2. every LIVE step runs exactly as in a normal LIVE refresh (same required flags);
//   3. history phase, LAST, NON-REQUIRED, each step with its own timeout (process group killed, lock
//      released): replay when any replay file is missing; composite when it is missing and the replay
//      files exist (even if the replay itself failed late). Each step has its own retry cooldown
//      (ENGINE25_LIVE_HISTORY_RETRY_MS, default 30 min) that applies only to the step that failed;
//   4. if the history phase changed any history / zone-aware file, zone-aware read, zone classification
//      and context are rebuilt in the same request so the published set agrees.
// The response carries `liveHistoryBootstrap` and `degraded` (reasons: ENGINE25_HISTORY_MISSING,
// MARKET_HEALTH_MISSING, LIVE_SET_MAY_DISAGREE). Core and Full refreshes still require history.
const LIVE_REPLAY_FILES = [
  "engine25-historical-replay-macro-distribution-breadth-6mo.json",
  "engine25-es-replay-daily-technical-6mo.json",
  "engine25-historical-distribution-pressure-6mo.json",
  "engine25-historical-breadth-participation-6mo.json",
];
const LIVE_COMPOSITE_FILE = "engine25-composite-overlay-6mo.json";
const LIVE_HISTORY_FILES = [...LIVE_REPLAY_FILES, LIVE_COMPOSITE_FILE];
const MARKET_HEALTH_FILE_NAME = "engine25-market-health.json";
// Files whose change after the live steps means the live set must be rebuilt.
const LIVE_CONSISTENCY_WATCH_FILES = [...LIVE_HISTORY_FILES, "engine25-es-zone-aware-read.json"];

const LIVE_BOOTSTRAP_REQUIRED_FILES = [...new Set([
  "engine25-data-test.json",
  "engine25-market-feeds-test.json",
  "engine25-es-technical-context.json",
  ...REQUIRED_FILES,
  ...LIVE_HISTORY_FILES,
])];

function envMs(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const LIVE_HISTORY_RETRY_MS = envMs("ENGINE25_LIVE_HISTORY_RETRY_MS", 30 * 60 * 1000);
const LIVE_MARKET_HEALTH_TIMEOUT_MS = envMs("ENGINE25_LIVE_MARKET_HEALTH_TIMEOUT_MS", 5 * 60 * 1000);
const LIVE_REPLAY_TIMEOUT_MS = envMs("ENGINE25_LIVE_HISTORY_REPLAY_TIMEOUT_MS", 15 * 60 * 1000);
const LIVE_COMPOSITE_TIMEOUT_MS = envMs("ENGINE25_LIVE_COMPOSITE_TIMEOUT_MS", 3 * 60 * 1000);

// Bootstrap-only steps: bounded (timeout kills the whole process group), never required.
const LIVE_BOOTSTRAP_MARKET_HEALTH_STEP = {
  name: "engine25_full_market_health",
  job: "updateEngine25Full.js",
  required: false,
  timeoutMs: LIVE_MARKET_HEALTH_TIMEOUT_MS,
  killGroup: true,
};
const LIVE_REPLAY_STEP = {
  name: "engine25_historical_full_replay",
  job: "updateEngine25HistoricalReplayFull.js",
  required: false,
  timeoutMs: LIVE_REPLAY_TIMEOUT_MS,
  killGroup: true,
};
const LIVE_COMPOSITE_STEP = {
  name: "engine25_composite_overlay_6mo",
  job: "buildEngine25CompositeOverlay6mo.js",
  required: false,
  timeoutMs: LIVE_COMPOSITE_TIMEOUT_MS,
  killGroup: true,
};
const LIVE_CONSISTENCY_STEPS = [
  { name: "engine25_es_zone_aware_read_after_history", job: "buildEngine25EsZoneAwareRead.js", required: false },
  { name: "engine25_zone_classification_after_history", job: "buildEngine25ZoneClassification.js", required: false },
  { name: "engine25_context_after_history", job: "buildEngine25Context.js", required: false },
];

// Per-step failure time (per process, like IS_RUNNING; a restart clears it).
const LIVE_HISTORY_LAST_FAILURE_MS = { replay: null, composite: null };

let IS_RUNNING = false;
let RUNNING_MODE = null;
let CORE_WAITING = false;

const FULL_REFRESH_WAIT_MS = 120000;
const FULL_REFRESH_WAIT_POLL_MS = 1000;
const CORE_REFRESH_WAIT_MS = envMs("ENGINE25_CORE_REFRESH_WAIT_MS", 240000);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso() {
  return new Date().toISOString();
}

function tail(str, max = 12000) {
  return String(str || "").slice(-max);
}

function checkToken(req) {
  const expected = process.env.ENGINE_CRON_TOKEN;
  if (!expected) return { ok: true };

  const got = req.header("X-ENGINE-CRON-TOKEN") || req.query.token || "";

  if (got !== expected) {
    return { ok: false, status: 401, msg: "Unauthorized" };
  }

  return { ok: true };
}

function runStep(step) {
  return new Promise((resolve) => {
    const jobPath = path.join(CORE_DIR, "jobs", step.job);
    const startedMs = Date.now();

    if (!fs.existsSync(jobPath)) {
      return resolve({
        name: step.name,
        code: 404,
        stdout: "",
        stderr: `Missing job file: ${jobPath}`,
        startedAt: new Date(startedMs).toISOString(),
        endedAt: nowIso(),
        elapsedMs: Date.now() - startedMs,
      });
    }

    console.log(`[engine25-refresh] START ${step.name} @ ${nowIso()}`);

    const child = spawn(process.execPath, [jobPath], {
      cwd: CORE_DIR,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      // Bootstrap steps spawn their own sub-jobs: own process group, so a timeout kills them all.
      ...(step.killGroup ? { detached: true } : {}),
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    // Optional per-step timeout (only steps that set timeoutMs; others unchanged).
    let killTimer = null;
    if (Number.isFinite(step.timeoutMs) && step.timeoutMs > 0) {
      killTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        let groupKilled = false;
        if (step.killGroup && Number.isInteger(child.pid)) {
          try { process.kill(-child.pid, "SIGKILL"); groupKilled = true; } catch { /* fall back */ }
        }
        if (!groupKilled) {
          try { child.kill("SIGKILL"); } catch { /* ignore */ }
        }
        console.log(`[engine25-refresh] TIMEOUT ${step.name} after ${step.timeoutMs}ms`);
        resolve({
          name: step.name,
          code: 124,
          stdout,
          stderr: `${stderr}\nSTEP_TIMEOUT ${step.timeoutMs}ms`,
          startedAt: new Date(startedMs).toISOString(),
          endedAt: nowIso(),
          elapsedMs: Date.now() - startedMs,
        });
      }, step.timeoutMs);
    }

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });

    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });

    child.on("error", (err) => {
      if (killTimer) clearTimeout(killTimer);
      if (settled) return;
      settled = true;

      resolve({
        name: step.name,
        code: 999,
        stdout,
        stderr: `${stderr}\n${err?.stack || err?.message || String(err)}`,
        startedAt: new Date(startedMs).toISOString(),
        endedAt: nowIso(),
        elapsedMs: Date.now() - startedMs,
      });
    });

    child.on("close", (code) => {
      if (killTimer) clearTimeout(killTimer);
      if (settled) return;
      settled = true;

      const result = {
        name: step.name,
        code: Number.isInteger(code) ? code : 1,
        stdout,
        stderr,
        startedAt: new Date(startedMs).toISOString(),
        endedAt: nowIso(),
        elapsedMs: Date.now() - startedMs,
      };

      console.log(
        `[engine25-refresh] END ${step.name} @ ${result.endedAt} code=${result.code} elapsedMs=${result.elapsedMs}`
      );

      resolve(result);
    });
  });
}

function validateFiles(filesToValidate = REQUIRED_FILES) {
  return filesToValidate.map((file) => {
    const filePath = path.join(DATA_DIR, file);

    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required Engine 25 file: ${filePath}`);
    }

    const stat = fs.statSync(filePath);

    if (!stat.size || stat.size <= 0) {
      throw new Error(`Engine 25 file is empty: ${filePath}`);
    }

    return {
      file,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
    };
  });
}

function dataFileExists(file) {
  return fs.existsSync(path.join(DATA_DIR, file));
}

function filesFingerprint(fileNames) {
  return fileNames
    .map((file) => {
      const p = path.join(DATA_DIR, file);
      if (!fs.existsSync(p)) return `${file}:-`;
      try {
        return `${file}:${fs.statSync(p).mtime.getTime()}`;
      } catch {
        return `${file}:?`;
      }
    })
    .join("|");
}

function recordStep(steps, result, step) {
  steps.push({
    name: result.name,
    code: result.code,
    required: step.required !== false,
    startedAt: result.startedAt,
    endedAt: result.endedAt,
    elapsedMs: result.elapsedMs,
  });
}

function coolingDown(key, nowMs) {
  const last = LIVE_HISTORY_LAST_FAILURE_MS[key];
  return last !== null && nowMs - last < LIVE_HISTORY_RETRY_MS;
}

// One bounded, non-required history step with its own cooldown key.
async function runLiveHistoryStep(key, step, nowMs, steps, warnings) {
  if (coolingDown(key, nowMs)) return { status: "SKIPPED_RETRY_COOLDOWN" };
  const result = await runStep(step);
  recordStep(steps, result, step);
  if (result.code === 0) {
    LIVE_HISTORY_LAST_FAILURE_MS[key] = null;
    return { status: "OK" };
  }
  LIVE_HISTORY_LAST_FAILURE_MS[key] = Date.now();
  warnings.push(`NON_FATAL_STEP_FAILED:${step.name}`);
  return {
    status: result.code === 124 ? "TIMEOUT" : "FAILED",
    code: result.code,
    stderrTail: tail(result.stderr, 600),
  };
}

// LIVE bootstrap history phase (after every LIVE step). Never fails the refresh.
async function runLiveHistoryPhase({ nowMs, steps, warnings }) {
  const before = filesFingerprint(LIVE_CONSISTENCY_WATCH_FILES);
  const missingAtStart = LIVE_HISTORY_FILES.filter((file) => !dataFileExists(file));

  const replay = LIVE_REPLAY_FILES.some((file) => !dataFileExists(file))
    ? await runLiveHistoryStep("replay", LIVE_REPLAY_STEP, nowMs, steps, warnings)
    : { status: "NOT_NEEDED" };

  let composite = { status: "NOT_NEEDED" };
  if (!dataFileExists(LIVE_COMPOSITE_FILE)) {
    // The composite only needs the replay files: run it even if the replay failed late.
    composite = LIVE_REPLAY_FILES.every(dataFileExists)
      ? await runLiveHistoryStep("composite", LIVE_COMPOSITE_STEP, nowMs, steps, warnings)
      : { status: "SKIPPED_REPLAY_FILES_MISSING" };
  }

  let consistencyRefresh = { status: "NOT_NEEDED" };
  if (filesFingerprint(LIVE_CONSISTENCY_WATCH_FILES) !== before) {
    // History changed files the live set reads: rebuild the live set so the files agree.
    const failed = [];
    for (const step of LIVE_CONSISTENCY_STEPS) {
      const result = await runStep(step);
      recordStep(steps, result, step);
      if (result.code !== 0) {
        failed.push(step.name);
        warnings.push(`NON_FATAL_STEP_FAILED:${step.name}`);
      }
    }
    consistencyRefresh = failed.length ? { status: "FAILED", failedSteps: failed } : { status: "OK" };
  }

  const stepStatuses = [replay.status, composite.status];
  const status =
    stepStatuses.some((x) => x === "FAILED" || x === "TIMEOUT") ? "FAILED" :
    stepStatuses.some((x) => x.startsWith("SKIPPED")) ? "SKIPPED" :
    stepStatuses.every((x) => x === "NOT_NEEDED") ? "NOT_NEEDED" : "OK";

  return {
    status,
    missingAtStart,
    replay,
    composite,
    consistencyRefresh,
    retryCooldownMs: LIVE_HISTORY_RETRY_MS,
  };
}

function liveDegradedSummary(phase, warnings) {
  const reasons = [];
  const missingHistoryFiles = LIVE_HISTORY_FILES.filter((file) => !dataFileExists(file));
  const marketHealthMissing = !dataFileExists(MARKET_HEALTH_FILE_NAME);
  if (missingHistoryFiles.length) reasons.push("ENGINE25_HISTORY_MISSING");
  if (marketHealthMissing) reasons.push("MARKET_HEALTH_MISSING");
  if (phase.consistencyRefresh.status === "FAILED") reasons.push("LIVE_SET_MAY_DISAGREE");
  if (!reasons.length) return null;
  for (const reason of reasons) warnings.push(`ENGINE25_LIVE_DEGRADED:${reason}`);
  return {
    reason: reasons[0],
    reasons,
    historyStatus: phase.status,
    missingHistoryFiles,
    marketHealthMissing,
    consistencyRefresh: phase.consistencyRefresh,
    note: "Live outputs were refreshed; the reasons list what is missing or may disagree.",
  };
}

function compositeSnapshot() {
  const filename = path.join(DATA_DIR, "engine25-composite-overlay-6mo.json");
  if (!fs.existsSync(filename)) return null;
  const bytes = fs.readFileSync(filename);
  const data = JSON.parse(bytes.toString("utf8"));
  const rows = Array.isArray(data.rows) ? data.rows : [];
  const last = rows.at(-1);
  return {
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    modifiedAt: fs.statSync(filename).mtime.toISOString(),
    rows: rows.length,
    date: last?.date ?? null,
    score: last?.engine25CompositeScore ?? null,
    state: last?.overlayState ?? null,
  };
}

async function handle(req, res) {
  const auth = checkToken(req);
  if (!auth.ok) {
    return res.status(auth.status).json({
      ok: false,
      error: auth.msg,
    });
  }

  const mode = String(req.query.mode || "full").trim().toLowerCase();
  // Core mode is POST-only and fails closed when the shared cron secret is absent.
  if (mode === "core" && req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "CORE_REFRESH_REQUIRES_POST" });
  }
  if (mode === "core" && (!process.env.ENGINE_CRON_TOKEN ||
      req.header("X-ENGINE-CRON-TOKEN") !== process.env.ENGINE_CRON_TOKEN)) {
    return res.status(401).json({ ok: false, error: "CORE_REFRESH_UNAUTHORIZED" });
  }
  if (!["full", "live", "core"].includes(mode)) {
    return res.status(400).json({ ok: false, error: "UNKNOWN_ENGINE25_REFRESH_MODE" });
  }
  const requestStartedAt = nowIso();
  const requestStartedMs = Date.now();
  const systemOperatingSession =
    mode === "live" ? resolveSystemOperatingSession(requestStartedMs) : null;

  // Closed ES is not a reason to freeze completed equity-session reads.
  // Keep all ES LIVE steps gated; only refresh the standalone, read-only
  // participation artifact using the canonical published timeframe feeds.
  const closedEquitySync = mode === "live" && systemOperatingSession?.operating !== true;

  // Core cron (hourly at :30, curl --max-time 600) collides with the 5-minute LIVE refresh. Wait for a
  // running LIVE / FULL refresh (bounded, ENGINE25_CORE_REFRESH_WAIT_MS, default 240 s), then run.
  // A second Core while a Core runs or waits, or a wait that times out, still gets 409.
  if (IS_RUNNING && mode === "core") {
    if (RUNNING_MODE === "core" || CORE_WAITING) {
      return res.status(409).json({ ok: false, mode, error: "ENGINE25_REFRESH_ALREADY_RUNNING", runningMode: RUNNING_MODE });
    }
    CORE_WAITING = true;
    try {
      while (IS_RUNNING && Date.now() - requestStartedMs < CORE_REFRESH_WAIT_MS) {
        await sleep(FULL_REFRESH_WAIT_POLL_MS);
      }
    } finally {
      CORE_WAITING = false;
    }
    if (IS_RUNNING) {
      return res.status(409).json({
        ok: false,
        mode,
        error: "ENGINE25_REFRESH_ALREADY_RUNNING",
        reason: "ENGINE25_CORE_REFRESH_WAIT_TIMEOUT",
        runningMode: RUNNING_MODE,
        waitedMs: Date.now() - requestStartedMs,
      });
    }
  }

  if (IS_RUNNING && mode === "full") {
    while (
      IS_RUNNING &&
      Date.now() - requestStartedMs < FULL_REFRESH_WAIT_MS
    ) {
      await sleep(FULL_REFRESH_WAIT_POLL_MS);
    }

    if (IS_RUNNING) {
      return res.status(503).json({
        ok: false,
        skipped: false,
        reason: "ENGINE25_FULL_REFRESH_WAIT_TIMEOUT",
        mode,
        startedAt: requestStartedAt,
        waitedMs: Date.now() - requestStartedMs,
      });
    }
  } else if (IS_RUNNING) {
    return res.json({
      ok: true,
      skipped: true,
      reason: "ENGINE25_REFRESH_ALREADY_RUNNING",
      mode,
      startedAt: requestStartedAt,
    });
  }

  IS_RUNNING = true;
  RUNNING_MODE = mode;
  const waitedForLockMs = Date.now() - requestStartedMs;

  const startedAt = nowIso();
  const startedMs = Date.now();

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const compositeBefore = mode === "core" ? compositeSnapshot() : null;
    const missingLiveBootstrapFiles =
      mode === "live" && !closedEquitySync
        ? LIVE_BOOTSTRAP_REQUIRED_FILES.filter(
            (file) => !fs.existsSync(path.join(DATA_DIR, file))
          )
        : [];

    const liveBootstrap =
      mode === "live" && !closedEquitySync && missingLiveBootstrapFiles.length > 0;
    const marketHealthBootstrap =
      liveBootstrap && missingLiveBootstrapFiles.some((file) => !LIVE_HISTORY_FILES.includes(file));

    const selectedSteps =
      closedEquitySync
        ? CLOSED_EQUITY_STEPS
        : liveBootstrap
        ? [...(marketHealthBootstrap ? [LIVE_BOOTSTRAP_MARKET_HEALTH_STEP] : []), ...LIVE_STEPS]
        : mode === "live"
        ? LIVE_STEPS
        : mode === "core"
        ? CORE_STEPS
        : STEPS;

    const requiredFiles =
      closedEquitySync ? CLOSED_EQUITY_REQUIRED_FILES :
      mode === "live" ? LIVE_REQUIRED_FILES :
      mode === "core" ? CORE_REQUIRED_FILES : REQUIRED_FILES;
    const steps = [];
    const warnings = [];

    if (missingLiveBootstrapFiles.length) {
      warnings.push(
        `ENGINE25_LIVE_BOOTSTRAP_MISSING_FILES:${missingLiveBootstrapFiles.join(",")}`
      );
    }

    for (const step of selectedSteps) {
      const result = await runStep(step);
      const required = step.required !== false;

      steps.push({
        name: result.name,
        code: result.code,
        required,
        startedAt: result.startedAt,
        endedAt: result.endedAt,
        elapsedMs: result.elapsedMs,
      });

      if (result.code !== 0 && !required) {
        warnings.push(`NON_FATAL_STEP_FAILED:${step.name}`);
        continue;
      }

      if (result.code !== 0) {
        return res.status(500).json({
          ok: false,
          error: `Engine 25 refresh failed at ${step.name}`,
          failedStep: step.name,
          mode,
          startedAt,
          endedAt: nowIso(),
          elapsedMs: Date.now() - startedMs,
          steps,
          warnings,
          stdout: tail(result.stdout),
          stderr: tail(result.stderr),
        });
      }
    }

    let liveHistoryBootstrap = null;
    let degraded = null;
    if (liveBootstrap) {
      liveHistoryBootstrap = await runLiveHistoryPhase({ nowMs: startedMs, steps, warnings });
      degraded = liveDegradedSummary(liveHistoryBootstrap, warnings);
    }

    const files = validateFiles(requiredFiles);
    const compositeAfter = mode === "core" ? compositeSnapshot() : null;
    const compositeFile = files.find(
      (item) => item.file === "engine25-composite-overlay-6mo.json"
    );
    const compositeWasRegenerated =
      Boolean(compositeFile) &&
      new Date(compositeFile.modifiedAt).getTime() >= startedMs &&
      compositeAfter?.modifiedAt === compositeFile.modifiedAt;

    if (mode === "core" && (!compositeAfter?.rows ||
        compositeAfter.score === null ||
        !Number.isFinite(Number(compositeAfter.score)) ||
        !compositeWasRegenerated)) {
      return res.status(500).json({
        ok: false, mode, error: "CORE_REFRESH_PRODUCTION_OUTPUT_NOT_VERIFIED",
        compositeBefore, compositeAfter, steps, files,
      });
    }
    const endedAt = nowIso();

    return res.json({
      ok: true,
      engine: "engine25.refreshRoute.v1",
      mode,
      closedEquitySync,
      esLiveStepsSkipped: closedEquitySync,
      startedAt,
      endedAt,
      elapsedMs: Date.now() - startedMs,
      steps,
      warnings,
      files,
      ...(liveBootstrap ? { liveHistoryBootstrap, degraded } : {}),
      systemOperatingSession,
      ...(mode === "core" ? {
        waitedForLockMs,
        compositeBefore,
        compositeAfter,
        changed: compositeBefore?.sha256 !== compositeAfter?.sha256,
        productionOutputVerified: true,
      } : {}),
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || String(err),
      startedAt,
      endedAt: nowIso(),
      elapsedMs: Date.now() - startedMs,
    });
  } finally {
    IS_RUNNING = false;
    RUNNING_MODE = null;
  }
}

router.get("/engine25/refresh", handle);
router.post("/engine25/refresh", handle);

export default router;
