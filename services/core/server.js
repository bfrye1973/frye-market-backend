import engine22WaveHistoryRouter,{nodeHistoryPreflight} from "./routes/engine22WaveHistory.js";
import engine22WaveReadInputsRouter, { waveReadInputsHandler } from "./routes/engine22WaveReadInputs.js";
import { sendEngine22TestAlertOnce } from "./logic/engine22/transition/transitionAlertsV1.js";
import engine27MicroAlignmentHistoryRouter from "./routes/engine27MicroAlignmentHistory.js";
import engine27V6RecorderStatusRouter from "./routes/engine27V6RecorderStatus.js";
// services/core/server.js
// Backend-1 (Core API) — Express entry (ESM)

import express from "express";
import fs from "fs";
import {makeEngine2cResearchRoute} from "./routes/engine2cResearchHistory.js";
import { makeEngine1ZonesRouter, startEngine1ZonesJob } from "./routes/engine1Zones.js";
import { makeEngine3PictureRouter, startEngine3PictureJob, defaultPictureDeps } from "./routes/engine3Picture.js"; // Engine 3 pictures (describes only; switch OFF)
import { makeChartReader, makeEngine3ChartReaderRouter } from "./routes/engine3ChartReader.js"; // Engine 3 Chart Reader AI (shadow; switch OFF)
import { makeMarketReader, makeEngine3MarketReaderRouter, defaultMarketReaderDeps } from "./routes/engine3MarketReader.js"; // Engine 3 Market Reader AI (cockpit numbers; shadow; switch OFF)
import { makeEngine29ChartReader, makeEngine29ChartReaderRouter } from "./routes/engine29ChartReader.js"; // Engine 29 Chart Reader AI (#914; shadow; switch OFF)
import { makeEngine3V8Router } from "./routes/engine3V8.js"; // Engine 3 v8 routes (read only; ENGINE3_V8_ENABLED)
import { makeEngine20BacktestRouter } from "./routes/engine20Backtest.js"; // Engine 20 backtest runs (read only)
import { makeEngine3V8AiCaller, makeEngine3V8AiRouter } from "./routes/engine3V8Ai.js"; // Engine 3 v8 AI caller (shadow; ENGINE3_V8_AI_ENABLED)
import { makeEngine3NextRouter, startEngine3NextWatcher } from "./routes/engine3Next.js"; // NEW Engine 3 routes + Engine 22 alert wake watcher (switch OFF)
import { makeEngine22KnowledgeRouter } from "./routes/engine22Knowledge.js"; // Engine 22 Knowledge Base (text in git, owner pictures on disk)
import { makeEngine22WaveReaderRouter, setWaveReaderForInputs } from "./routes/engine22WaveReader.js"; // Engine 22 Wave Reader AI (shadow; switch OFF)
import { makeWaveReader, makeWaveOverlayProvider } from "./logic/engine22/waveReader/waveReaderV1.js";
import { waveOverlayEnabled, waveReaderEnabled } from "./logic/engine22/waveReader/switches.js";
import { makeWaveReaderV2 } from "./logic/engine22/waveReaderV2/liveReader.js"; // Engine 22 Wave Reader V2 (trial; switch OFF)
import { makeEngine22WaveReaderV2Router } from "./routes/engine22WaveReaderV2.js";
import { setAiReadSourceV1 } from "./logic/engine22/lanes/aiReadSourceV1.js"; // two-lane cards: AI read shown beside the bot lane
import { makeEngine28WhatIfRouter, startEngine28WhatIfJob } from "./routes/engine28WhatIf.js"; // Engine 28 What-If Log (SHADOW, read-only)
import { makeEngine28GearCoachRouter, startEngine28GearCoachJob } from "./routes/engine28GearCoach.js"; // Engine 28 Gear Coach (record only)
import path from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
import { startEngine25FinlightStream } from "./logic/engine25FinlightStream.js";
import { restoreEngineRuntimeFiles } from "./logic/durableEngineRuntimeState.js";

import { ohlcRouter } from "./routes/ohlc.js";
import liveRouter from "./routes/live.js";
import sectorcards10mRouter from "./routes/sectorcards-10m.js";

import smzLevels from "./routes/smzLevels.js";
import smzShelves from "./routes/smzShelves.js";
import esSmzShelves from "./routes/esSmzShelves.js";
import smzHierarchy from "./routes/smzHierarchy.js";

import { engine5ContextRouter } from "./routes/engine5Context.js";
import { reactionScoreRouter } from "./routes/reactionScore.js";
import { volumeBehaviorRouter } from "./routes/volumeBehavior.js";
import { spyVolumeBehaviorRouter } from "./routes/spyVolumeBehavior.js";
import { confluenceScoreRouter } from "./routes/confluenceScore.js";
import dashboardSnapshotRouter from "./routes/dashboardSnapshot.js";
import traderViewRouter from "./routes/traderView.js"; // Trader View v1 (display-only)
import replayRouter from "./routes/replay.js";
import dailyTradeReviewRouter from "./routes/dailyTradeReview.js"; // Engine 28 Daily Trade Review (display-only)
import { scalpStatusRouter } from "./routes/scalpStatus.js";
import { alertsRouter } from "./routes/alerts.js";
import marketNarratorRouter from "./routes/marketNarrator.js";
import marketNarratorAIRouter from "./routes/marketNarratorAI.js";
import drawingsRouter from "./routes/drawings.js";
import optionsScalpRouter from "./routes/optionsScalp.js";
import tradingRouter from "./routes/trading.js";
import ironbeamOwnerOrdersRouter from "./routes/ironbeamOwnerOrders.js";
import schwabAuthRouter from "./routes/schwabAuth.js";
import { momentumContextRouter } from "./routes/momentumContext.js";
import scalpLabRouter from "./routes/scalpLab.js";

import runAllEnginesRouter from "./routes/runAllEngines.js";
import {startEngine6FastBarTrigger} from "./logic/engine6/engine6FastBarTrigger.js";
import engine12StorageMaintenanceRouter from "./routes/engine12StorageMaintenance.js";
import esBarArchiveRouter from "./routes/esBarArchive.js"; // shared ES bar archive (read-only research)
import { maybeRunEsBarArchive } from "./jobs/archiveEsBars.js";
import { fibLevelsRouter } from "./routes/fibLevels.js";
import { activeWaveStateRouter } from "./routes/activeWaveState.js";
import { tradePermissionRouter } from "./routes/tradePermission.js";
import { morningFibRouter } from "./routes/morningFib.js";
import chartOverlayRouter from "./routes/chartOverlay.js";
import tradeJournalRouter from "./routes/tradeJournal.js";
import { engine15AlertsRouter } from "./routes/engine15Alerts.js";
import runShelvesJobRouter from "./routes/runShelvesJob.js";
import engine21AlignmentRoute from "./routes/engine21Alignment.js";
import engine25MarketHealthRouter from "./routes/engine25MarketHealth.js";
import engine25EsOverlayRouter from "./routes/engine25EsOverlay.js";
import engine25CompositeOverlayRouter from "./routes/engine25CompositeOverlay.js";
import engine25FullDashboardRouter from "./routes/engine25FullDashboard.js";
import engine25RefreshRouter from "./routes/engine25Refresh.js";
import engine25ContextRouter from "./routes/engine25Context.js";
import engine25IntradayMacroRouter from "./routes/engine25IntradayMacro.js";
import engine25CapUniverseRouter from "./routes/engine25CapUniverse.js";
import engine29CrossMarketStressRouter from "./routes/engine29CrossMarketStress.js";
import engine29ReceiptVerifyRouter from "./routes/engine29ReceiptVerify.js";
import { runEngine29OneShotReceiptAudit } from "./logic/engine29/runOneShotReceiptAudit.js";
import engine28APipelineDoctorRouter from "./routes/engine28APipelineDoctor.js";
import { makeTradeInvestigatorRouter } from "./routes/tradeInvestigator.js";
import engine6ENoTradeFunnelRouter from "./routes/engine6ENoTradeFunnel.js";
import executionStateRouter from "./routes/executionState.js";
import engine26ManualHardSignalRouter from "./routes/engine26ManualHardSignal.js";
import futuresOhlcRouter from "./routes/futuresOhlc.js";
import strategiesAbcDetectorRouter from "./routes/strategiesAbcDetector.js";
import engine22TvSignalsRouter from "./routes/engine22TvSignals.js";
import futuresMarketMeterRouter from "./routes/futuresMarketMeter.js";
import esMasterHistoryRouter from "./routes/esMasterHistory.js";
import engine25DistributionHistoryRouter from "./routes/engine25DistributionHistory.js"; // recorded Distribution v2 card (owner Dec 29 2026)
import { makeEngine18LevelRecordRouter } from "./routes/engine18LevelRecord.js";
import { makeLearningEnginesRouter } from "./routes/learningEngines.js"; // Engine Learning page (read-only)
import { startLevelRecorder } from "./logic/engine18/engine18LevelRecord.js";
import { startHistoryImport } from "./logic/engine18/engine18HistoryImport.js";
import esReactionScore from "./routes/esReactionScore.js";
import { esVolumeBehaviorRouter } from "./routes/esVolumeBehavior.js";
import spyReactionQuality from "./routes/spyReactionQuality.js";
import esSmzLevels from "./routes/esSmzLevels.js";

// --- App setup ---
const app = express();

// --- Paths ---
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

try {
  const restored = restoreEngineRuntimeFiles();
  console.log(
    `[startup] Engine runtime restore ok=${restored.ok} restored=${restored.restored.join(",") || "none"} preserved=${restored.preserved.join(",") || "none"}`
  );
} catch (error) {
  console.error(
    "[startup] Engine runtime restore failed:",
    error?.stack || error?.message || String(error)
  );
}

// WHO AM I TEST ROUTE
app.get("/__whoami", (_req, res) => {
  res.json({
    backend: "BACKEND-CORE-R12.8",
    ts: new Date().toISOString(),
  });
});

app.set("trust proxy", true);
app.disable("x-powered-by");
app.set("etag", false);
app.use(express.json({ limit: "1mb" }));

// Private Engine22 node preflight before generic CORS middleware.
app.options("/api/engine22/wave-history/nodes",nodeHistoryPreflight);
app.options("/api/engine22/wave-history/nodes/current",nodeHistoryPreflight);

// --- CORS ---
app.use((req, res, next) => {
  const origin = req.headers.origin;

  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,POST,PUT,DELETE");

  const reqHdrs = req.headers["access-control-request-headers"];
  res.setHeader(
    "Access-Control-Allow-Headers",
    reqHdrs ||
      [
        "Content-Type",
        "Authorization",
        "X-Requested-With",
        "X-Idempotency-Key",
        "X-ENGINE-CRON-TOKEN",
        "X-Engine8-Admin-Secret",
      ].join(", ")
  );

  res.setHeader("Access-Control-Allow-Credentials", "true");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

// --- Static (optional) ---
app.use(express.static(path.join(__dirname, "public")));

app.use("/api/v1/engine27/v6/recorder/status",engine27V6RecorderStatusRouter);

// --- Health endpoints ---
app.get("/healthz", (_req, res) => {
  res.json({
    ok: true,
    service: "core",
    ts: new Date().toISOString(),
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "core",
    ts: new Date().toISOString(),
  });
});

// --- Root splash ---
app.get("/", (_req, res) => {
  res.type("text/plain").send("Frye Core API — see /api/v1/ohlc and /live");
});

// Engine2C: isolated research-only page serving; disabled until private archive and owner key exist.
app.get("/engine2c-private-history/page",makeEngine2cResearchRoute());

// --- API routes ---
app.use("/api/engine22/wave-history",engine22WaveHistoryRouter);
app.use("/api/engine22/wave-read-inputs",engine22WaveReadInputsRouter); // A10 #469: read-only, research only
app.use("/api/v1/ohlc", ohlcRouter);
app.use("/api/v1/futures/ohlc", futuresOhlcRouter);
// Engine 22: TradingView ABC Model webhook (owner 12/16; evidence only, token in Render env TV_WEBHOOK_TOKEN).
app.use("/api/v1/engine22/tv-signals", engine22TvSignalsRouter);
app.use("/api/v1/strategies/abc-detector", strategiesAbcDetectorRouter); // our ABC detector for the chart (evidence only)
app.use("/api/sectorcards-10m", sectorcards10mRouter);
app.use("/live", liveRouter);
app.use("/api/v1/smz-levels", smzLevels);
app.use("/api/v1/smz-shelves", smzShelves);
app.use("/api/v1/es-smz-shelves", esSmzShelves);
app.use("/api/v1/es-smz-levels", esSmzLevels);

app.use("/api/v1/es-reaction-score", esReactionScore);
app.use("/api/v1/smz-hierarchy", smzHierarchy);

app.use("/api/trading/ironbeam/owner", ironbeamOwnerOrdersRouter);
app.use("/api/trading", tradingRouter);
app.use("/api/auth/schwab", schwabAuthRouter);

app.use("/api/v1", engine5ContextRouter);
app.use("/api/v1", fibLevelsRouter);
app.use("/api/v1", activeWaveStateRouter);
app.use("/api/v1", reactionScoreRouter);
app.use("/api/v1", volumeBehaviorRouter);
app.use("/api/v1", spyVolumeBehaviorRouter);
app.use("/api/v1", esVolumeBehaviorRouter);
app.use("/api/v1", confluenceScoreRouter);
app.use("/api/v1", momentumContextRouter);
app.use("/api/v1", dashboardSnapshotRouter);
app.use("/api/v1", traderViewRouter); // GET /api/v1/trader-view?symbol=ES — display-only
app.use("/api/v1", replayRouter);
app.use("/api/v1", dailyTradeReviewRouter); // GET /api/v1/daily-trade-review?date=YYYY-MM-DD — display-only
app.use("/api/v1", scalpStatusRouter);
app.use("/api/v1/alerts", alertsRouter);
app.use("/api/v1", marketNarratorRouter);
app.use("/api/v1", marketNarratorAIRouter);
app.use("/api/v1", drawingsRouter);
app.use("/api/v1/options", optionsScalpRouter);
app.use("/api/v1", scalpLabRouter);
app.use("/api/v1", morningFibRouter);
app.use("/api/v1", chartOverlayRouter);
app.use("/api/v1", tradeJournalRouter);
app.use("/api/v1", runShelvesJobRouter);
app.use("/api/v1", runAllEnginesRouter);
// Engine 18 per-minute level record (read-only; collector flag-gated, default OFF)
let engine18LevelRecorder = null;
app.use("/api/v1", makeEngine18LevelRecordRouter({ getStatus: () => engine18LevelRecorder?.status?.() ?? null }));
app.use("/api/v1", engine12StorageMaintenanceRouter);
app.use("/api/v1", esBarArchiveRouter);
app.use("/api/v1", tradePermissionRouter);
app.use("/api/v1", engine15AlertsRouter);
app.use("/api/v1", engine21AlignmentRoute);
app.use("/api/v1", engine25MarketHealthRouter);
app.use("/api/v1", engine25EsOverlayRouter);
app.use("/api/v1", engine25CompositeOverlayRouter);
app.use("/api/v1", engine25DistributionHistoryRouter);
app.use("/api/v1", engine25FullDashboardRouter);
app.use("/api/v1", engine25RefreshRouter);
app.use("/api/v1", engine25ContextRouter);
app.use("/api/v1", engine25IntradayMacroRouter);
app.use("/api/v1", engine25CapUniverseRouter);
app.use("/api/v1", engine29CrossMarketStressRouter);
app.use("/api/v1", engine29ReceiptVerifyRouter);
app.use("/api/v1", engine27MicroAlignmentHistoryRouter);
app.use("/api/v1", engine28APipelineDoctorRouter);
// Engine Learning page: GET /api/v1/learning/engines[/:id] — read-only.
app.use("/api/v1", makeLearningEnginesRouter());
// Engine 12 Trade Investigator: GET-only, read-only, off unless TRADE_INVESTIGATOR_ENABLED=true.
app.use("/api/v1", makeTradeInvestigatorRouter());
app.use("/api/v1", engine6ENoTradeFunnelRouter);
// Engine 1 Zone Finder chart indicator (SHADOW, derived levels only): off unless ENGINE1_ZONES_ENABLED=true.
app.use("/api/v1", makeEngine1ZonesRouter());
app.use("/api/v1", makeEngine28WhatIfRouter()); // GET /api/v1/engine28/what-if — SHADOW, not traded
let engine3PictureJob = null;
const engine3ChartReader = makeChartReader(); // shadow AI read of the pictures; off unless ENGINE3_CHART_READER_ENABLED=yes + ANTHROPIC_API_KEY
const engine3V8AiCaller = makeEngine3V8AiCaller(); // Engine 3 v8 AI caller: full call at zones, shadow; off unless ENGINE3_V8_AI_ENABLED=yes (+ ENGINE3_V8_ENABLED, pictures, API key)
app.use("/api/v1", makeEngine3PictureRouter({ job: () => engine3PictureJob })); // GET /api/v1/engine3/picture/* — describes only, off unless ENGINE3_PICTURE_ENABLED=yes
app.use("/api/v1", makeEngine3ChartReaderRouter({ reader: engine3ChartReader })); // GET /api/v1/engine3/chart-reader/* — shadow, never trades
// Engine 3 Market Reader (owner Dec 11): reads the cockpit numbers at every 10m picture moment, all ES hours. Shadow, never trades.
// Off unless ENGINE3_MARKET_READER_ENABLED=yes + ANTHROPIC_API_KEY (needs ENGINE3_PICTURE_ENABLED for the 10m moment).
const engine3MarketReader = makeMarketReader({ deps: defaultMarketReaderDeps({ port: Number(process.env.PORT) || 8080 }) });
app.use("/api/v1", makeEngine3MarketReaderRouter({ reader: engine3MarketReader })); // GET /api/v1/engine3/market-reader/*
// Engine 29 Chart Reader AI (#914): reads Engine 3's pictures + Engine 29's own cards; off unless ENGINE29_CHART_READER_ENABLED=yes.
const engine29ChartReader = makeEngine29ChartReader(); // 0 new data calls: Engine 3's pictures + Engine 29's saved output only
app.use("/api/v1", makeEngine29ChartReaderRouter({ reader: engine29ChartReader })); // GET /api/v1/engine29/chart-reader/* — shadow, never trades
app.use("/api/v1", makeEngine3V8Router()); // GET /api/v1/engine3/v8/{latest,day,ledger} — Engine 3 v8 (shadow)
app.use("/api/v1", makeEngine3V8AiRouter({ caller: () => engine3V8AiCaller })); // GET /api/v1/engine3/v8/ai/{latest,day}
app.use("/api/v1", makeEngine20BacktestRouter()); // GET /api/v1/engine20/backtest/runs[/:runId] (saved runs, read only)
app.use("/api/v1", makeEngine3NextRouter()); // GET /api/v1/engine3/next/* — new Engine 3: latest, day log, wakes (off unless ENGINE3_NEXT_ENABLED=yes)
// Engine 22 Wave Reader AI (shadow): reads Engine 3's pictures at every 10m close + on Engine 22 events; off unless
// ENGINE22_WAVE_READER_ENABLED=yes + ANTHROPIC_API_KEY (needs ENGINE3_PICTURE_ENABLED for the pictures). Never trades.
const getWaveReadInputs = () => waveReadInputsHandler.handle({ symbol: "ES" }).then((r) => r.body);
const engine22WaveReader = makeWaveReader({ getInputs: getWaveReadInputs, getLatestPicture: () => engine3PictureJob?.latest?.() ?? null,
  getEngine3Bars1m: () => engine3PictureJob?.deps?.fetchBars?.("1m", 5000) ?? [] });
setWaveReaderForInputs(engine22WaveReader);
setAiReadSourceV1(() => (waveReaderEnabled() ? engine22WaveReader.latestSummary?.() ?? null : null)); // owner 12/22: beside the bot lane, never instead
app.use("/api/v1", makeEngine22KnowledgeRouter()); // GET /api/v1/engine22/knowledge[/images] (open); POST images needs ENGINE22_KNOWLEDGE_OWNER_KEY
// Wave Reader V2: the new AI bot on his own trial files, beside the old one. Off unless ENGINE22_WAVE_READER_V2=on. Never trades. He reaches the live Submicro and Micro cards only with ENGINE22_BOT_CARDS_LIVE=on (cards/liveCards.js).
const engine22WaveReaderV2 = makeWaveReaderV2({ getInputs: getWaveReadInputs, getLatestPicture: () => engine3PictureJob?.latest?.() ?? null,
  getBars1m: () => engine3PictureJob?.deps?.fetchBars?.("1m", 5000) ?? [], getBars10m: () => engine3PictureJob?.deps?.fetchBars?.("10m", 2000) ?? [] });
app.use("/api/v1", makeEngine22WaveReaderV2Router({ reader: engine22WaveReaderV2 })); // GET /api/v1/engine22/wave-reader-v2/* — read only
app.use("/api/v1", makeEngine22WaveReaderRouter({ reader: engine22WaveReader })); // GET /api/v1/engine22/wave-reader/* — shadow, never trades
app.use("/api/v1", makeEngine28GearCoachRouter()); // GET /api/v1/engine28/gear-coach — record only, no trading effect
app.use("/api/v1/execution-state", executionStateRouter);
app.use("/api/v1", engine26ManualHardSignalRouter);
app.use("/api/v1/futures/market-meter", futuresMarketMeterRouter);
app.use("/api/v1/futures/es-master-history", esMasterHistoryRouter);
app.use("/api/v1/spy-reaction-quality", spyReactionQuality);

// --- 404 / errors ---
app.use((req, res) => {
  res.status(404).json({
    ok: false,
    error: "Not Found",
    path: req.path,
  });
});

app.use((err, _req, res, _next) => {
  console.error("[server] unhandled:", err?.stack || err);
  res.status(500).json({
    ok: false,
    error: "internal_error",
    detail: String(err?.message || err),
  });
});

// --- Startup snapshot helper ---
let STARTUP_SNAPSHOT_RUNNING = false;

function runStartupSnapshotBuild() {
  if (STARTUP_SNAPSHOT_RUNNING) {
    console.log("[startup-snapshot] skipped: already running");
    return;
  }

  STARTUP_SNAPSHOT_RUNNING = true;
  const startedAt = new Date().toISOString();
  console.log(`[startup-snapshot] START @ ${startedAt}`);

  const child = spawn("node", ["./jobs/buildAllStrategySnapshots.js"], {
    cwd: __dirname,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (d) => {
    stdout += d.toString();
  });

  child.stderr.on("data", (d) => {
    stderr += d.toString();
  });

  child.on("close", (code) => {
    if (code === 0) {
      console.log(`[startup-snapshot] SUCCESS ES ONLY @ ${new Date().toISOString()}`);
      if (stdout.trim()) {
        console.log(stdout.trim());
      }
    } else {
      console.error(
        `[startup-snapshot] FAIL @ ${new Date().toISOString()} | code=${code}`
      );
      if (stdout.trim()) {
        console.log(stdout.trim());
      }
      if (stderr.trim()) {
        console.error(stderr.trim());
      }
    }

    STARTUP_SNAPSHOT_RUNNING = false;
  });

  child.on("error", (err) => {
    console.error(
      `[startup-snapshot] SPAWN ERROR @ ${new Date().toISOString()} |`,
      err?.stack || err?.message || String(err)
    );
    STARTUP_SNAPSHOT_RUNNING = false;
  });
}

// --- Engine 25/29 canonical runtime bootstrap ---
let ENGINE_RUNTIME_BOOTSTRAP_RUNNING = false;

function runEngineRuntimeBootstrapIfMissing() {
  const required = [
    path.join(__dirname, "data", "engine29-cross-market-stress.json"),
    path.join(__dirname, "data", "engine25-context.json"),
  ];

  const missing = required.filter((filePath) => !fs.existsSync(filePath));
  if (!missing.length) {
    console.log("[engine-runtime-bootstrap] skipped: canonical runtime state present");
    return;
  }

  if (ENGINE_RUNTIME_BOOTSTRAP_RUNNING) {
    console.log("[engine-runtime-bootstrap] skipped: already running");
    return;
  }

  ENGINE_RUNTIME_BOOTSTRAP_RUNNING = true;
  console.log(
    `[engine-runtime-bootstrap] START missing=${missing.map((p) => path.basename(p)).join(",")}`
  );

  const child = spawn("node", ["./jobs/updateEngine29Then25.js"], {
    cwd: __dirname,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (d) => {
    stdout += d.toString();
  });

  child.stderr.on("data", (d) => {
    stderr += d.toString();
  });

  child.on("close", (code) => {
    ENGINE_RUNTIME_BOOTSTRAP_RUNNING = false;

    if (code === 0) {
      console.log(
        `[engine-runtime-bootstrap] SUCCESS @ ${new Date().toISOString()}`
      );
      if (stdout.trim()) console.log(stdout.trim().slice(-6000));
    } else {
      console.error(
        `[engine-runtime-bootstrap] FAIL code=${code} @ ${new Date().toISOString()}`
      );
      if (stdout.trim()) console.log(stdout.trim().slice(-6000));
      if (stderr.trim()) console.error(stderr.trim().slice(-6000));
    }
  });

  child.on("error", (error) => {
    ENGINE_RUNTIME_BOOTSTRAP_RUNNING = false;
    console.error(
      "[engine-runtime-bootstrap] SPAWN ERROR:",
      error?.stack || error?.message || String(error)
    );
  });
}

// --- Engine 25 startup news recovery ---
// WebSocket delivery begins only after the connection is admitted.
// Restore recent Reuters history first so a restart does not erase the
// active event stack used by Engine 25 Event Pressure.
let ENGINE25_NEWS_STARTUP_RECOVERY_RUNNING = false;

function startEngine25FinlightStreamSafe() {
  try {
    startEngine25FinlightStream();
  } catch (error) {
    console.error(
      "[engine25-finlight-stream] startup error:",
      error?.stack || error?.message || String(error)
    );
  }
}

function runEngine25NewsStartupRecovery() {
  if (ENGINE25_NEWS_STARTUP_RECOVERY_RUNNING) {
    console.log("[engine25-news-startup] skipped: recovery already running");
    return;
  }

  ENGINE25_NEWS_STARTUP_RECOVERY_RUNNING = true;

  console.log(
    `[engine25-news-startup] REST RECOVERY START @ ${new Date().toISOString()}`
  );

  const child = spawn("node", ["./jobs/updateEngine25NewsEvents.js"], {
    cwd: __dirname,
    env: process.env,

    // updateEngine25NewsEvents.js prints the full canonical JSON when run
    // directly. Suppress stdout here so Render startup logs stay readable.
    stdio: ["ignore", "ignore", "pipe"],
  });

  let stderr = "";

  child.stderr.on("data", (d) => {
    stderr += d.toString();
  });

  child.on("close", (code) => {
    ENGINE25_NEWS_STARTUP_RECOVERY_RUNNING = false;

    if (code === 0) {
      console.log(
        `[engine25-news-startup] REST RECOVERY SUCCESS @ ${new Date().toISOString()}`
      );
    } else {
      console.error(
        `[engine25-news-startup] REST RECOVERY FAIL @ ${new Date().toISOString()} | code=${code}`
      );

      if (stderr.trim()) {
        console.error(stderr.trim());
      }
    }

    // The WebSocket becomes PRIMARY for all newly arriving articles.
    // Start it even if REST recovery failed so live delivery is never lost.
    console.log("[engine25-news-startup] starting Finlight WebSocket");
    startEngine25FinlightStreamSafe();
  });

  child.on("error", (err) => {
    ENGINE25_NEWS_STARTUP_RECOVERY_RUNNING = false;

    console.error(
      `[engine25-news-startup] REST RECOVERY SPAWN ERROR @ ${new Date().toISOString()} |`,
      err?.stack || err?.message || String(err)
    );

    // If recovery cannot launch, fail open to the live WebSocket.
    console.log(
      "[engine25-news-startup] starting Finlight WebSocket after recovery spawn error"
    );
    startEngine25FinlightStreamSafe();
  });
}

// --- Start ---
const PORT = Number(process.env.PORT) || 8080;
const HOST = "0.0.0.0";

app.listen(PORT, HOST, () => {
  console.log(`[OK] core listening on :${PORT}`);
  // Engine 22 (owner 12/06): one TEST phone alert per AZ day when ENGINE22_ALERT_TEST_ONCE=YES and PUSHOVER_ENABLED=1.
  sendEngine22TestAlertOnce().catch(() => {});
  // Engine6 P0: new source-valid completed-1m bar can wake the existing
  // protected canonical run-all-engines pipeline ahead of the 3-minute cron.
  // Disabled unless explicitly opted in; never creates an alternate order path.
  try {
    const fastBar = startEngine6FastBarTrigger({port:PORT});
    console.log("[engine6-fast-bar] startup",JSON.stringify({
      enabled:fastBar.enabled===true,reason:fastBar.reason??null,
      intervalSeconds:fastBar.intervalSeconds??null,
    }));
  } catch (error) {
    console.error("[engine6-fast-bar] unable to start",String(error?.message??error).slice(0,180));
  }

  try { engine18LevelRecorder = startLevelRecorder(); } catch (e) { console.error("[engine18-level-record] start failed:", e?.message || e); }
  try { startHistoryImport(); } catch (e) { console.error("[engine18-history-import] start failed:", e?.message || e); }
  // Shared ES bar archive: once a day in the 14:05-14:55 AZ maintenance break; off unless ES_BAR_ARCHIVE_ENABLED=yes.
  setInterval(() => { maybeRunEsBarArchive(); }, 5 * 60 * 1000).unref();
  console.log("- /api/health  (Render healthcheck)");
  console.log("- /healthz");
  if(process.env.ENGINE2C_GITHUB_TOKEN || process.env.LIVE_GITHUB_TOKEN || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || process.env.ENGINE2C_HISTORY_BUNDLE_URL){
    // Prepare the legacy rollback archive first, then the verified 2020+ archive.
    // Both remain private and version-pinned; LIVE startup is never blocked.
    const legacy=spawn("node",["./logic/engine2c/prepareHistoryPages.mjs"],{cwd:__dirname,env:process.env,stdio:["ignore","ignore","pipe"]});
    legacy.stderr.on("data",b=>console.error("[engine2c-history-legacy]",String(b).slice(0,500)));
    legacy.on("error",error=>console.error("[engine2c-history-legacy] startup unavailable",error.message));
    legacy.on("close",code=>console.log("[engine2c-history-legacy] preparation exit",code));
  }
  try { const e1z = startEngine1ZonesJob({ port: PORT }); console.log("[engine1-zones] startup", JSON.stringify({ enabled: e1z.enabled })); }
  catch (error) { console.error("[engine1-zones] startup unavailable", String(error?.message ?? error).slice(0, 180)); }
  // Engine 3 pictures (describes only): off unless ENGINE3_PICTURE_ENABLED=yes (owner flips it). Never touches orders.
  try {
    const pictureDeps = defaultPictureDeps({ port: PORT });
    // Engine 22 wave layer on the shared pictures: only when ENGINE22_WAVE_OVERLAY_ENABLED is on (off = Engine 3 pictures unchanged).
    if (waveOverlayEnabled()) pictureDeps.waveOverlay = makeWaveOverlayProvider(getWaveReadInputs); // 5 s timeout: never delays the pictures
    engine3PictureJob = startEngine3PictureJob({ deps: pictureDeps, onBuilt: (m) => { engine3ChartReader.onPicture(m); engine3V8AiCaller.onPicture(m); engine22WaveReader.onPicture(m); engine22WaveReaderV2.onPicture(m); engine3MarketReader.onPicture(m); engine29ChartReader.onPicture(m); } });
    engine22WaveReaderV2.start(); // his own clock; no-op when the switch is off
    engine22WaveReader.start(); // event poll (#708 status change, gate KILLED / UNKNOWN, stand-down extreme); no-op when the switch is off
    console.log("[engine3-picture] startup", JSON.stringify({ enabled: engine3PictureJob.enabled, engine22WaveOverlay: waveOverlayEnabled(), engine22WaveReader: engine22WaveReader.status().enabled }));
  }
  catch (error) { console.error("[engine3-picture] startup unavailable", String(error?.message ?? error).slice(0, 180)); }
  try { const w = startEngine3NextWatcher({ pictureJob: () => engine3PictureJob }); console.log("[engine3-next-watcher] startup", JSON.stringify({ enabled: w.enabled })); }
  catch (e) { console.log("[engine3-next-watcher] startup error", String(e?.message || e).slice(0, 160)); }
  // Engine 28 What-If Log (SHADOW): off unless ENGINE28_WHAT_IF_LOG_ENABLED=true (owner flips it). Child process; never touches orders.
  try { const wi = startEngine28WhatIfJob({ port: PORT }); console.log("[engine28-what-if] startup", JSON.stringify({ enabled: wi.enabled })); }
  catch (error) { console.error("[engine28-what-if] startup unavailable", String(error?.message ?? error).slice(0, 180)); }
  // Engine 28 Gear Coach (record only): off unless ENGINE28_GEAR_COACH_ENABLED=true (owner flips it). Child process; never touches orders.
  try { const gc = startEngine28GearCoachJob({ port: PORT }); console.log("[engine28-gear-coach] startup", JSON.stringify({ enabled: gc.enabled })); }
  catch (error) { console.error("[engine28-gear-coach] startup unavailable", String(error?.message ?? error).slice(0, 180)); }
  // Engine 11 history v2: verified 2020+ pages on the persistent disk (no GitHub artifact).
  // Low-priority child process; reuses installed pages, rebuilds only when ENGINE11_HISTORY_REBUILD allows.
  try {
    const e11=spawn("node",["--max-old-space-size=512","./logic/engine11/historyV2/prepare.mjs"],{cwd:__dirname,env:process.env,stdio:["ignore","pipe","pipe"]});
    e11.stdout.on("data",b=>console.log("[engine11-v2]",String(b).slice(0,1500)));
    e11.stderr.on("data",b=>console.error("[engine11-v2]",String(b).slice(0,1500)));
    e11.on("close",c=>console.log("[engine11-v2] preparation exit",c));
    e11.on("error",error=>console.error("[engine11-v2] startup unavailable",error.message));
  } catch (error) { console.error("[engine11-v2] startup unavailable",String(error?.message??error).slice(0,180)); }
  console.log("- /api/v1/ohlc");
  console.log("- /api/sectorcards-10m");
  console.log("- /api/v1/smz-levels");
  console.log("- /api/v1/smz-shelves");
  console.log("- /api/v1/smz-hierarchy");
  console.log("- /api/v1/fib-levels");
  console.log("- /api/v1/waves/active  ✅ Engine 2B active wave state");
  console.log("- /api/v1/confluence-score");
  console.log("- /api/v1/dashboard-snapshot");
  console.log("- /api/v1/run-all-engines   ✅ cron trigger");
  console.log("- /api/v1/trade-permission  ✅ Engine 6");
  console.log("- /api/v1/engine21-alignment  ✅ Engine 21");
  console.log("- /api/v1/engine29/cross-market-stress  ✅ Engine 29");
  console.log("- /live  (GitHub JSON proxies)");

  // Build snapshot after server is already listening.
  setTimeout(() => {
    runStartupSnapshotBuild();
  }, 1500);

  // If a fresh deploy has no runtime copies and no durable copies exist yet,
  // rebuild Engine 29 -> Engine 25 once even when the market is closed.
  setTimeout(() => {
    runEngineRuntimeBootstrapIfMissing();
  }, 3500);

  // One-shot opt-in disk proof: self-call the existing HEADER-AUTHENTICATED
  // read-only verifier without disclosing ENGINE_CRON_TOKEN to external CI.
  // Disabled in normal service operation.
  if (process.env.ENGINE29_ONE_SHOT_RECEIPT_AUDIT === "1") {
    setTimeout(() => {
      runEngine29OneShotReceiptAudit().catch(() => {
        console.error("[engine29-disk-audit]", JSON.stringify({
          status:"BLOCKED", reason:"INTERNAL_AUDIT_FAILURE"
        }));
      });
    }, 7000);
  }

  // Engine 25 news startup contract:
  // REST recovery/backfill first -> persistent WebSocket second.
  // This prevents empty active-event / Event Pressure state after restart.
  setTimeout(() => {
    runEngine25NewsStartupRecovery();
  }, 2500);
});

export default app;
