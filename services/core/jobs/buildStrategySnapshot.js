import { withEngine3StopForTrade } from "../logic/strategy1/engine3StopForTrade.js";
import {verifyEngine22HistoryMount} from "../logic/engine22/history/verifyHistoryMountV1.js";
import {existsSync,statSync} from "node:fs";
import {join as joinWaveHistoryPath} from "node:path";
import {exportWaveHistoryWorkbook} from "../logic/engine22/history/exportWaveHistoryWorkbookV1.js";
import {buildWaveHistoryObservation,appendWaveHistoryObservation} from "../logic/engine22/history/waveHistoryJournalV1.js";
import {collectExistingOwnerNodesV1} from "../logic/engine22/history/collectExistingOwnerNodesV1.js";
import {collectPublishedWorkingNodeEventsV1} from "../logic/engine22/history/collectPublishedWorkingNodeEventsV1.js";
// services/core/jobs/buildStrategySnapshot.js
// Stable snapshot builder (SPY only)
//
// Phase 4 / Conscious Brain wiring:
// - computes shared market regime from LIVE Market Meter endpoints
// - passes market regime into Engine 16 directly
// - passes market regime into Engine 6 permission body
// - keeps old engine15 + engine15Decision flow intact
//
// IMPORTANT:
// - MASTER is display only and NOT used for regime
// - direction comes from 30m + 1h
// - strictness comes from 4h + EOD
//
// PERFORMANCE / CORRECTNESS FIX:
// - Engine 16 is only computed for intraday_scalp@10m
// - minor_swing@1h and intermediate_long@4h get placeholder objects
// - avoids fake 1h/4h fallback-to-30m Engine 16 usage
//
// NEW:
// - skipped Engine 16 objects can now carry Engine 2 phase context
// - this lets Intermediate Swing move WAIT -> PREP when Engine 2 reaches IN_C

import fs from "fs";
import { normalizeEsEngine1Context } from "../logic/engine11/normalizeEsEngine1Context.js";
import { computeConfluenceScore } from "../logic/confluenceScorer.js";
import computeEngine15Readiness from "../logic/engine15StrategyReadiness.js";
import { computeEngine15DecisionReferee } from "../logic/engine15DecisionReferee.js";
import { buildEngine15EsDecision } from "../logic/engine15EsReadiness.js";
import { computeMorningFib } from "../logic/engine16MorningFib.js";
import { computeEngine16EsRegimeLayers } from "../logic/engine16EsRegimeLayers.js";
import { computeMarketRegime } from "../logic/marketRegime.js";
import { updateSignalLock } from "../logic/signalLockStore.js";
import { getExecutionState } from "../logic/execution/executionStateService.js";
import { computeEngine22ScalpOpportunity } from "../logic/engine22ScalpOpportunity.js";
import { buildEngine22WaveStrategy } from "../logic/engine22/wave/buildEngine22WaveStrategy.js";
import { countGateUnavailableV1 } from "../logic/engine22/gate/countGateV1.js";
import { unavailableCountGateAndStandDownV1 } from "../logic/engine22/gate/countGateUnavailableAlertV1.js";
import { interpretWaveEnvironment } from "../logic/engine23/interpretation/interpretWaveEnvironment.js";
import { buildTenMinuteLayer } from "../logic/marketLayers/buildTenMinuteLayer.js";
import { buildEngine22LifecycleReaction } from "../logic/engine3/engine22LifecycleReaction.js";
import { attachFastImbalanceReactionToConfluence } from "../logic/engine3/fastImbalanceReaction.js";
import { attachCurrentLevelActionToConfluence } from "../logic/priceAction/currentLevelAction.js";
import { deriveCandleCompletionTruth } from "../logic/engine3/candleCompletionTruth.js";
import { fetchEngine3DiagnosticBarStack, fetchEngine3DiagnosticBars } from "../logic/engine3/fetchEngine3DiagnosticBars.js";
import { listTrades } from "../logic/journal/tradeJournalStore.js";
import { buildReactionObservation1m } from "../logic/engine3/buildReactionObservation1m.js";
import { buildReactionValidation5m } from "../logic/engine3/buildReactionValidation5m.js";
import { buildReactionConfirmation10m } from "../logic/engine3/buildReactionConfirmation10m.js";
import { buildStrategy1Readiness } from "../logic/engine3/buildStrategy1Readiness.js";
import { buildEngine3V5Shadow } from "../logic/engine3/v5/buildEngine3V5Shadow.js";
import { buildEngine3Strategy1Handoff } from "../logic/engine3/v5/buildEngine3Strategy1Handoff.js";
import { enrichCurrentLifecycleWithLivePriceAction } from "../logic/engine22/wave/lifecycle/enrich/enrichCurrentLifecycleWithLivePriceAction.js";
import { buildAiTradeCopilotRead } from "../logic/aiTradeCopilot/buildAiTradeCopilotRead.js";
import { buildEngine27Strategies } from "../logic/engine27/buildEngine27Strategies.js";
import { readEngine27CrossMarketLevelsV1 } from "./readEngine27CrossMarketLevelsV1.js";
import { maybeRefreshEngine27CrossMarketLevelsV1 } from "./maybeRefreshEngine27CrossMarketLevelsV1.js";
import { buildEngine27CrossMarketAssessmentV1 } from "../logic/engine27/crossMarket/buildCrossMarketAssessmentV1.js";
import { buildEngine27UnifiedMarketContextV1 } from "../logic/engine27/v2/buildUnifiedMarketContextV1.js";
import { buildEngine27MicroIntelligenceV1 } from "../logic/engine27/v2/buildMicroIntelligenceV1.js";
import { buildEngine27LiveCrossMarketReactionsV1 } from "./buildEngine27LiveCrossMarketReactionsV1.js";
import { readEngine27EsInstitutionalContextV1 } from "../logic/engine27/crossMarket/readEsInstitutionalContextV1.js";
import {
  getManualLevelRowsFor,
  attachManualLevelsToEngine2Block,
} from "../logic/engine22/wave/manualMarks/readManualWaveMarks.js";
import { getActiveWaveStateMeta } from "../logic/engine22/wave/manualMarks/readManualWaveMarks.js";
import { buildEngine22V3OwnerBootstrap } from "../logic/engine22/v3/buildOwnerBootstrap.js";
import {
  buildEngine26ImbalanceWatch,
  buildEngine26PaperTradePlan,
  buildEngine26StructuralContext,
} from "../logic/engine26/paperTradePlanner.js";
import {
  buildEngine26A,
  buildEngine26AWaitingContract,
} from "../logic/engine26/buildEngine26LocationCandidate.js";
import { buildEngine26AV3 } from "../logic/engine26/engine26ALegacyAdapter.js";
import { isEngine26LocationV3Enabled } from "../logic/engine26/engine26ALocation.js";
import {
  buildSubminuteEngine26,
} from "../logic/engine26/subminute/buildSubminuteEngine26.js";
import {
  buildEngine26BPipeline,
} from "../logic/engine26/strategy1/buildEngine26BPipeline.js";
import {
  buildEngine26MicroTimingShadow,
} from "../logic/engine26/strategy1/buildEngine26MicroTimingShadow.js";
import {
  buildMicroTimingAutomationShadow,
} from "../logic/engine28a/buildMicroTimingAutomationShadow.js";
import {
  buildMicroNegotiatedMidlineConfluence,
} from "../logic/engine22/microV2/buildMicroNegotiatedMidlineConfluence.js";
import {
  buildMicroPositionContext,
} from "../logic/engine22/microV2/buildMicroPositionContext.js";
import {
  readEngine8RealFillObserverState,
} from "../logic/trading/schwab/engine8RealFillStore.js";
import {
  getStrategyAccountRegistry,
} from "../logic/accounts/strategyAccountRegistry.js";
import {
  buildStrategyAccountMonitoring,
} from "../logic/accounts/buildStrategyAccountMonitoring.js";
import {
  attachEngine4AuthorizedReactionParticipation,
} from "../logic/engine4/buildAuthorizedReactionParticipation.js";
import { buildEngine4V2Shadow } from "../logic/engine4/v2/buildEngine4V2Shadow.js";
import { loadEngine4V2ShadowState, saveEngine4V2ShadowState } from "../logic/engine4/v2/engine4V2ShadowStore.js";
import { runEngine3ShadowCycle, engine3ShadowEnabled } from "../logic/engine3/v6/runEngine3ShadowCycle.js";
import { runEngine3V7Cycle, engine3V7ShadowEnabled, engine3V7ReadOrderEnabled } from "../logic/engine3/v7/runEngine3V7.js";
import { zoneFeedEnabled, zoneFeedDir, readLatestZoneFeed, toZoneRead, finishZoneRead, readVisitMap, writeVisitMap } from "../logic/engine18/engine18ZoneRead.js";
import { runEngine4V8Cycle, engine4V8Enabled } from "../logic/engine4/v8/runEngine4V8.js";
import { runEngine4ShadowCycle } from "../logic/engine4/shadow/runEngine4Shadow.js";
import { engine4ShadowEnabled } from "../logic/engine4/shadow/config.js";
// NEW Engine 3 (rulebook §0c, owner Dec 10). ENGINE3_NEXT_ENABLED = run + publish (shadow); ENGINE3_NEXT_LIVE_ENABLED = Engine 6 reads it.
import { runEngine3NextCycle, engine3NextEnabled, engine3NextLiveEnabled } from "../logic/engine3/next/runEngine3Next.js";
import { logCycle as logEngine3NextCycle } from "../logic/engine3/next/nextLog.js";
import { readEngine26ManualImbalanceZones as readZonesForEngine3Next } from "../logic/engine26/readManualImbalanceZones.js";
// Engine 3 v8 (docs/engines/ENGINE3.md §00, owner Dec 18 2026: "the cage and the AI"). ENGINE3_V8_ENABLED = run + publish (shadow).
import { runEngine3V8Cycle } from "../logic/engine3/v8/runEngine3V8.js";
import { engine3V8Enabled } from "../logic/engine3/v8/decide.js";
import { v8Dir as engine3V8Dir, readLedger as readEngine3V8Ledger, ledgerForDecision as engine3V8LedgerForDecision,
  appendLedger as appendEngine3V8Ledger, logChange as logEngine3V8Change } from "../logic/engine3/v8/v8Store.js";
import { readEngine29ForEngine4 as readEngine29FeedForEngine3V8 } from "../logic/engine29/forEngine4/readEngine29ForEngine4.js";
import { resolveContractPreference as resolveEsContractForEngine3V8 } from "../providers/futuresContractSelection.js";
import {
  engine3V7LiveEnabled,
  buildEngine3V7LiveGateForCycle,
  selectEngine6PaperPermission,
  engine3NextZoneToZoneActive,
  logEngine3V7LiveWarnings,
} from "../logic/engine6/engine3V7LiveGate.js";
// GO limit backup (owner Dec 8; ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF -> none of these change anything).
import { goLimitEnabled, goLimitFile } from "../logic/engine28GoLimit/goLimitConfig.js";
import { evaluateGoLimitForCycle, wrapEngine8OrderForRetest, openTradeDirectionOf } from "../logic/engine28GoLimit/engine6GoLimit.js";
import { readWorkingOrderStore } from "../logic/engine28GoLimit/workingOrderStore.js";
import { goLimitTodTable } from "../logic/engine28GoLimit/goLimitTod.js";
// Engine 6 v2 (owner Dec 18 2026; ENGINE6_V2_LIVE_ENABLED, default OFF -> none of these change anything).
import { engine6V2Enabled, decideEngine6V2, toWorkingOrderDecision, v8FillFromStore } from "../logic/engine6/v2/engine6V2.js";
import { selectEngine29ReplayContext } from "../logic/engine29/replayContextSelection.js";
import {
  preserveEngine6CandidateIdentity,
} from "../logic/engine6/preserveCandidateIdentity.js";
import {buildEngine6AdvisoryContext} from "../logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js";
import {observeEngine6ImmediateShadowFromStrategy} from "../logic/engine6/engine6ImmediateShadow.js";
import {
  evaluateEngine6Strategy1Phase4Contract,
  filterEngine15ArtifactsForFastLane,
  isEngine6FastLaneId,
  resolveEngine3Strategy1Qualification,
} from "../logic/engine6/strategy1PermissionContract.js";

import {
  buildEngine7ProposedSizingPreview,
  buildEngine7PositionSizingCompatibility,
} from "../logic/engine7/v2/buildProposedSizingPreview.js";

import {
  ES_PAPER_RISK_CONFIG,
} from "../config/paperRiskConfig.js";
import { buildEngine7V3Shadow } from "../logic/engine7/v3/engine7V3Shadow.js";
import {
  buildEngine9OfficialManagementPlan,
} from "../logic/engine9/v1/buildOfficialManagementPlan.js";
import {
  buildEngine8CanonicalPaperAdapter,
} from "../logic/trading/engine8CanonicalPaperAdapter.js";
import {
  getEngine8DuplicateState,
} from "../logic/trading/engine8DuplicateState.js";
import { buildStrategyTimeline } from "../logic/engine27/timeline/buildStrategyTimeline.js";
import {
  loadEngine3V5CanonicalState,
  saveEngine3V5CanonicalState,
} from "../logic/engine3/v5/state/engine3CanonicalStateStore.js";


/* -----------------------------
   Absolute paths / constants
------------------------------*/
const DATA_DIR = "/opt/render/project/src/services/core/data";
const SNAPSHOT_SYMBOL = String(process.env.SYMBOL || "ES").toUpperCase();

const SNAPSHOT_FILE =
  SNAPSHOT_SYMBOL === "SPY"
    ? `${DATA_DIR}/strategy-snapshot.json`
    : `${DATA_DIR}/strategy-snapshot-${SNAPSHOT_SYMBOL.toLowerCase()}.json`;

const CORE_BASE = process.env.CORE_BASE || "http://127.0.0.1:10000";

const symbol = SNAPSHOT_SYMBOL;

const STRATEGIES = [
  { strategyId: "intraday_scalp@10m", tf: "10m", degree: "minute", wave: "W1" },
  { strategyId: "minor_swing@1h", tf: "1h", degree: "minor", wave: "W1" },
  { strategyId: "intermediate_long@4h", tf: "4h", degree: "intermediate", wave: "W1" },
];

const ENGINE2_MAP = {
  intraday_scalp: { degree: "minor", tf: "1h" },
  minor_swing: { degree: "intermediate", tf: "1h" },
  intermediate_long: { degree: "primary", tf: "1d" },
};

function nowIso() {
  return new Date().toISOString();
}

function getPhoenixReplayParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type) =>
    parts.find((part) => part.type === type)?.value || "";

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const hour = get("hour");
  const minute = get("minute");

  return {
    dateYmd: `${year}-${month}-${day}`,
    timeHHMM: `${hour}${minute}`,
  };
}

function firstArrayItems(value, limit = 5) {
  return Array.isArray(value) ? value.filter(Boolean).slice(0, limit) : [];
}

function buildEngine26ReplayMarker({
  symbol,
  strategyId,
  engine26ImbalanceWatch,
  engine26StructuralContext,
  engine26PaperTradeTicket,
  engine26PaperTradeExecution,
  permission,
  confluence,
  engine15Decision,
}) {
  const structural = engine26StructuralContext || null;
  const paper = permission?.paper || null;

  if (structural?.active !== true) return null;

  const paperDecision = String(paper?.decision || "").toUpperCase();
  const status = String(structural?.status || "").toUpperCase();

  const importantPaperDecisions = new Set([
    "STRUCTURAL_FAST_WATCH",
    "PAPER_SHORT_RESEARCH_WATCH",
    "PAPER_WATCH_FAST",
    "PAPER_ALLOW",
    "FAST_INTRADAY_PAPER_ALLOW",
  ]);

  const shouldCreate =
    structural?.shortResearchOnly === true ||
    status.includes("WATCH") ||
    importantPaperDecisions.has(paperDecision) ||
    engine26PaperTradeTicket != null;

  if (!shouldCreate) return null;

  const markerType =
    engine26PaperTradeTicket != null || paperDecision === "PAPER_ALLOW"
      ? "ENGINE26_PAPER_TRADE_PREVIEW"
      : structural?.watchOnly === true
      ? "ENGINE26_STRUCTURAL_WATCH"
      : engine26ImbalanceWatch?.active === true
      ? "ENGINE26_IMBALANCE_WATCH"
      : "ENGINE26_STRUCTURAL_WATCH";

  const replayParts = getPhoenixReplayParts();
  const replayPath = `/var/data/replay/es/${replayParts.dateYmd}/${replayParts.timeHHMM}.json`;

  const activeImbalance = engine26ImbalanceWatch?.activeImbalance || null;

  const paperReaction =
    confluence?.context?.reaction?.paperScalpReaction ||
    confluence?.context?.reaction?.engine3FastImbalanceReaction ||
    null;

  const fastParticipation =
    confluence?.context?.volume?.engine4FastImbalanceParticipation || null;

  const rawPaperReadiness =
    engine15Decision?.paperScalpReadiness || null;

  const currentPrice =
    Number(engine26ImbalanceWatch?.currentPrice) ||
    Number(confluence?.price) ||
    null;

  const direction =
    structural?.preferredDirection ||
    paper?.direction ||
    null;

  const setupType =
    structural?.template ||
    engine26ImbalanceWatch?.structuralTemplate ||
    null;

  const engine15Blockers = firstArrayItems(
    rawPaperReadiness?.blockers ||
      engine15Decision?.blockers,
    5
  );
  const engine6Blockers = firstArrayItems(paper?.blockers, 8);

  const dedupeKey = [
    symbol,
    replayParts.dateYmd,
    replayParts.timeHHMM,
    markerType,
    structural?.status || "UNKNOWN_STATUS",
    paperDecision || "UNKNOWN_ENGINE6_DECISION",
  ].join("|");

  return {
    active: true,
    engine: "engine26.replayMarker.v1",
    mode: "REPLAY_POINTER_ONLY",

    markerType,

    symbol,
    strategyId,

    dateYmd: replayParts.dateYmd,
    timeHHMM: replayParts.timeHHMM,
    replayApiTime: replayParts.timeHHMM,
    replayPath,

    createdAt: nowIso(),

    currentPrice,

    direction,
    status: structural?.status || null,
    template: structural?.template || null,
    setupType,
    preferredAction: structural?.preferredAction || null,

    activeImbalanceRole: structural?.activeImbalanceRole || null,
    structuralBias: structural?.structuralBias || null,

    shortResearchOnly: structural?.shortResearchOnly === true,
    doNotChaseLong: structural?.doNotChaseLong === true,
    watchOnly: structural?.watchOnly === true,
    noExecution: true,
    noPermissionCreated: true,

    levels: structural?.levels || null,
    targetPathPreview: structural?.targetPathPreview || null,
    invalidation: structural?.invalidation || null,
    confirmationNeeds: Array.isArray(structural?.confirmationNeeds)
      ? structural.confirmationNeeds
      : [],

    dailyCandleContext: structural?.dailyCandleContext || null,
    locationContext: structural?.locationContext || null,
    controlLevelContext: structural?.controlLevelContext || null,

    zone: {
      zoneLo: activeImbalance?.lo ?? null,
      zoneHi: activeImbalance?.hi ?? null,
      zoneMid: activeImbalance?.mid ?? null,
      insideZone: activeImbalance?.inside === true,
      nearZone: activeImbalance?.near === true,
    },

    engine3: {
      state: paperReaction?.state || null,
      quality: paperReaction?.quality || null,
      direction: paperReaction?.direction || null,
      allowed: paperReaction?.allowed === true,
    },

    engine4: {
      state:
        fastParticipation?.participationState ||
        fastParticipation?.state ||
        null,
      quality:
        fastParticipation?.participationQuality ||
        fastParticipation?.quality ||
        null,
      intendedDirection:
        fastParticipation?.intendedDirection ||
        fastParticipation?.direction ||
        null,
      allowed: fastParticipation?.allowed === true,
      hardBlocked: fastParticipation?.hardBlocked === true,
    },

    engine15: {
      readiness:
        rawPaperReadiness?.readiness ||
        rawPaperReadiness?.readinessLabel ||
        engine15Decision?.readinessLabel ||
        null,

     direction:
       rawPaperReadiness?.direction ||
       engine15Decision?.direction ||
       null,

     allowed:
       rawPaperReadiness?.allowed === true,

     blockersSummary:
       engine15Blockers,
   },

    engine6: {
      decision: paper?.decision || null,
      allowed: paper?.allowed === true,
      direction: paper?.direction || null,
      structuralWatchOnly: paper?.structuralWatchOnly === true,
      shortResearchWatch: paper?.shortResearchWatch === true,
      paperShortAllowed: paper?.paperShortAllowed === true,
      blockersSummary: engine6Blockers,
    },

    ticket: {
      created: engine26PaperTradeTicket != null,
    },

    execution: {
      created: engine26PaperTradeExecution != null,
    },

    reasonCodes: [
      "ENGINE26_REPLAY_MARKER_CREATED",
      "REPLAY_POINTER_ONLY",
      markerType,
      structural?.active === true
        ? "ENGINE26_STRUCTURAL_CONTEXT_ACTIVE"
        : null,
      paperDecision ? `ENGINE6_${paperDecision}` : null,
      ...(Array.isArray(structural?.reasonCodes)
        ? structural.reasonCodes
        : []),
    ].filter(Boolean),

    dedupeKey,
  };
}

function isGoodTimelineRead(timelineRead) {
  if (!timelineRead || typeof timelineRead !== "object") return false;

  const headline = String(timelineRead.headline || "").trim();

  if (!headline) return false;
  if (headline === "Wave/Fib State unavailable") return false;
  if (headline.includes("unavailable")) return false;

  if (!Array.isArray(timelineRead.mainSections)) return false;
  if (timelineRead.mainSections.length < 1) return false;

  return true;
}

function loadPreviousSnapshotSafe() {
  try {
    if (!fs.existsSync(SNAPSHOT_FILE)) return null;
    return JSON.parse(fs.readFileSync(SNAPSHOT_FILE, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Attach the matching durable Engine 10 journal record to the
 * canonical Minute Strategy 1 snapshot node.
 *
 * This function is assembly-only:
 * - it reads existing Engine 10 Journal records
 * - it selects the record matching the current candidate and/or plan
 * - it attaches an immutable JSON copy to the Strategy 1 node
 *
 * It does not:
 * - create or update a Journal record
 * - calculate P&L or realized R
 * - change lifecycle state
 * - infer sizing provenance
 * - modify Engine 12
 */
async function attachEngine10JournalToCanonicalStrategy({
  result,
  strategyId = "intraday_scalp@10m",
  symbol = "ES",
} = {}) {
  const strategyNode =
    result?.strategies?.[strategyId] ||
    null;

  if (!strategyNode) {
    return null;
  }

  let trades = [];

  try {
    const response = await listTrades({
      symbol,
      strategyId,
      accountMode: "PAPER",
    });

    trades = Array.isArray(response?.trades)
      ? response.trades
      : [];
  } catch (error) {
    strategyNode.engine10Journal = null;

    strategyNode.engine10JournalAttachment = {
      attached: false,
      reason: "ENGINE10_JOURNAL_READ_FAILED",
      detail: String(error?.message || error),
      attachedAt: nowIso(),
    };

    return null;
  }

  /*
   * Use the current canonical Strategy 1 candidate and plan
   * as the Journal-selection keys.
   */
  const candidateId =
    strategyNode?.engine7PositionSizing?.candidateId ||
    strategyNode?.engine9OfficialManagementPlan?.candidateId ||
    null;

  const planId =
    strategyNode?.engine9OfficialManagementPlan?.planId ||
    strategyNode?.engine7PositionSizing?.planId ||
    null;

  /*
   * Match the durable Engine 10 record without inferring or
   * repairing candidate or plan identity.
   */
  const exactMatches = trades.filter((trade) => {
    const tradeCandidateId =
      trade?.identity?.candidateId ||
      trade?.setup?.candidateId ||
      null;

    const tradePlanId =
      trade?.identity?.planId ||
      trade?.setup?.planId ||
      null;

    const candidateMatches =
      !candidateId ||
      String(tradeCandidateId || "") ===
        String(candidateId);

    const planMatches =
      !planId ||
      String(tradePlanId || "") ===
        String(planId);

    return candidateMatches && planMatches;
  });

  const hasCanonicalSelector =
    Boolean(candidateId || planId);

  /*
   * Prefer a completed trade when both an OPEN and CLOSED
   * record are available for the same canonical identity.
   */
  const selected =
    exactMatches.find(
      (trade) => trade?.status === "CLOSED"
    ) ||
    exactMatches[0] ||
    (
      hasCanonicalSelector
        ? null
        : (
            trades.find(
              (trade) => trade?.status === "CLOSED"
            ) ||
            trades[0] ||
            null
          )
    );

  /*
   * Store a JSON copy so snapshot assembly does not mutate
   * the Engine 10 in-memory object.
   */
  strategyNode.engine10Journal =
    selected
      ? JSON.parse(JSON.stringify(selected))
      : null;

  /*
   * Preserve the existing timeline-compatible Engine 10 name.
   */
  strategyNode.engine10Lifecycle =
    strategyNode.engine10Journal;

  strategyNode.engine10JournalAttachment = {
    attached: selected != null,
    source: "tradeJournalStore.listTrades",

    tradeId:
      selected?.tradeId ||
      null,

    status:
      selected?.status ||
      null,

    candidateId:
      selected?.identity?.candidateId ||
      selected?.setup?.candidateId ||
      null,

    planId:
      selected?.identity?.planId ||
      selected?.setup?.planId ||
      null,

    attachedAt:
      nowIso(),
  };

  return strategyNode.engine10Journal;
}

function loadJsonFileSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function getPhoenixDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Phoenix",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    ymd: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday,
  };
}

function ymdToUtcDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(String(ymd))) return null;
  return new Date(`${ymd}T00:00:00Z`);
}

function addDaysYmd(ymd, days) {
  const date = ymdToUtcDate(ymd);
  if (!date) return null;

  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getLastCompletedMarketEodDate(now = new Date()) {
  const { ymd, weekday } = getPhoenixDateParts(now);

  // Weekend handling:
  // Saturday -> Friday
  // Sunday   -> Friday
  if (weekday === "Sat") return addDaysYmd(ymd, -1);
  if (weekday === "Sun") return addDaysYmd(ymd, -2);

  // During normal weekdays, before the cash session completes,
  // the latest completed EOD is the prior trading day.
  const phoenixHour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Phoenix",
      hour: "2-digit",
      hour12: false,
    }).format(now)
  );

  // Conservative cutoff: before 14:00 Phoenix, use prior trading day.
  // This avoids marking Engine 25 stale before EOD data has a chance to exist.
  if (Number.isFinite(phoenixHour) && phoenixHour < 14) {
    if (weekday === "Mon") return addDaysYmd(ymd, -3);
    return addDaysYmd(ymd, -1);
  }

  return ymd;
}

function computeEngine25FreshnessStatus(modelDate, updatedAt) {
  if (!modelDate && !updatedAt) return "STALE";

  const requiredEodDate = getLastCompletedMarketEodDate();

  if (modelDate && requiredEodDate && modelDate >= requiredEodDate) {
    return "FRESH";
  }

  if (modelDate && requiredEodDate) {
    return "WAITING_FOR_LATEST_EOD_ROW";
  }

  const updatedMs = updatedAt ? Date.parse(updatedAt) : NaN;
  if (Number.isFinite(updatedMs)) {
    const ageHours = (Date.now() - updatedMs) / (1000 * 60 * 60);
    if (ageHours <= 30) return "FRESH";
    return "STALE";
  }

  if (modelDate) return "ONE_ROW_BEHIND_OK";
  return "STALE";
}
function loadEngine25Context() {
  const canonicalFile = `${DATA_DIR}/engine25-context.json`;
  const canonical = loadJsonFileSafe(canonicalFile);

  if (canonical && typeof canonical === "object" && canonical.ok === true) {
    const freshnessStatus =
      canonical.freshnessStatus ||
      canonical?.freshness?.status ||
      null;

    const modelDate =
      canonical.modelDate ||
      canonical?.freshness?.modelDate ||
      null;

    const updatedAt =
      canonical.updatedAt ||
      canonical?.freshness?.updatedAt ||
      null;

    return {
      ...canonical,

      source: canonical.source || "engine25-context.json",
      canonicalSource: "engine25-context.json",
      canonicalContext: true,

      freshnessStatus,
      modelDate,
      updatedAt,

      score: canonical.score ?? null,
      regime: canonical.regime ?? "UNKNOWN",
      label: canonical.label ?? null,
      bias: canonical.bias ?? canonical.regime ?? "UNKNOWN",
      riskLevel: canonical.riskLevel ?? canonical.label ?? null,

      permission: canonical.permission ?? null,
      sizeMultiplier: canonical.sizeMultiplier ?? null,

      components: canonical.components ?? null,
      macroAwareScore:
        canonical?.components?.macroAwareScore ??
        canonical.macroAwareScore ??
        null,
      breadthParticipation:
        canonical?.components?.breadthParticipation ??
        canonical.breadthParticipation ??
        null,
      distributionPressure:
        canonical?.components?.distributionPressure ??
        canonical.distributionPressure ??
        null,
      marketTrend:
        canonical?.components?.marketTrend ??
        canonical.marketTrend ??
        null,
      creditFragility:
        canonical?.components?.creditFragility ??
        canonical.creditFragility ??
        null,
      aiLeadership:
        canonical?.components?.aiLeadership ??
        canonical.aiLeadership ??
        null,

      esPermission: canonical.esPermission || {
        permission: canonical.permission ?? null,
        sizeMultiplier: canonical.sizeMultiplier ?? null,
        zoneState: canonical.zoneState ?? null,
        nearestZone: canonical.nearestZone ?? null,
      },

      tradePermission: canonical.tradePermission || {
        permission: canonical.permission ?? null,
        sizeMultiplier: canonical.sizeMultiplier ?? null,
      },

      warnings: Array.isArray(canonical.warnings)
        ? canonical.warnings
        : [],

      reasonCodes: Array.isArray(canonical.reasonCodes)
        ? canonical.reasonCodes
        : [],

      summary: canonical.summary || null,

      hardBlock: canonical.hardBlock === true,
      noBlindLongs: canonical.noBlindLongs === true,
      noBlindShorts: canonical.noBlindShorts !== false,
      requireReclaim: canonical.requireReclaim === true,
      requiredSetupQuality: canonical.requiredSetupQuality || null,
    };
  }
  const overlayFile = `${DATA_DIR}/engine25-composite-overlay-6mo.json`;
  const zoneAwareFile = `${DATA_DIR}/engine25-es-zone-aware-read.json`;
  const marketHealthFile = `${DATA_DIR}/engine25-market-health.json`;
  const zoneClassificationFile = `${DATA_DIR}/engine25-zone-classification.json`;
  const sectorBreadthFile = `${DATA_DIR}/engine25-sector-card-breadth-snapshots.json`;

  const overlay = loadJsonFileSafe(overlayFile);
  const zoneAware = loadJsonFileSafe(zoneAwareFile);
  const marketHealth = loadJsonFileSafe(marketHealthFile);
  const zoneClassification = loadJsonFileSafe(zoneClassificationFile);
  const sectorBreadth = loadJsonFileSafe(sectorBreadthFile);

  const rows = Array.isArray(overlay?.rows) ? overlay.rows : [];
  const latest = rows.length ? rows[rows.length - 1] : null;

  const permissions = latest?.permissions || {};
  const components = latest?.components || marketHealth?.components || {};

  const updatedAt =
    overlay?.generatedAtUtc ||
    overlay?.finishedAt ||
    zoneAware?.generatedAtUtc ||
    marketHealth?.updatedAt ||
    marketHealth?.generatedAtUtc ||
    null;

  const modelDate =
    latest?.latestEodDate ||
    latest?.cashProxyDate ||
    latest?.date ||
    zoneAware?.context?.latestContextDate ||
    marketHealth?.modelDate ||
    marketHealth?.latestEodDate ||
    null;

  const esSessionDate =
    latest?.esSessionDate ||
    latest?.date ||
    zoneAware?.context?.esSessionDate ||
    null;

  const cashProxyDate =
    latest?.cashProxyDate ||
    latest?.latestEodDate ||
    modelDate;

  const requiredEodDate = getLastCompletedMarketEodDate();

  const finalPermission =
    permissions.finalPermission ??
    permissions.macroDistributionBreadthAware ??
    permissions.macroDistributionAware ??
    permissions.macroAware ??
    zoneAware?.context?.finalPermission ??
    marketHealth?.finalPermission ??
    marketHealth?.permission ??
    null;

  const finalSize =
    permissions.finalSize ??
    zoneAware?.context?.finalSize ??
    marketHealth?.finalSize ??
    marketHealth?.sizeMultiplier ??
    null;

  const score =
    latest?.engine25CompositeScore ??
    marketHealth?.score ??
    marketHealth?.engine25Score ??
    null;

  const regime =
    latest?.overlayState ??
    marketHealth?.regime ??
    marketHealth?.bias ??
    "UNKNOWN";

  const label =
    latest?.overlayLabel ??
    marketHealth?.label ??
    marketHealth?.riskLevel ??
    null;

  const hasZoneAware = zoneAware && typeof zoneAware === "object";
  const hasMarketHealth = marketHealth && typeof marketHealth === "object";
  const hasComposite = latest && typeof latest === "object";

  if (!hasComposite && !hasZoneAware && !hasMarketHealth) {
    return {
      ok: false,
      source: "engine25-context-files",
      score: null,
      regime: "UNKNOWN",
      label: null,
      bias: "UNKNOWN",
      riskLevel: "UNKNOWN",
      permission: null,
      sizeMultiplier: null,
      components: null,
      macroAwareScore: null,
      breadthParticipation: null,
      distributionPressure: null,
      marketTrend: null,
      creditFragility: null,
      aiLeadership: null,
      esPermission: null,
      tradePermission: null,
      zoneAwareRead: null,
      marketHealth: null,
      zoneClassification: null,
      sectorBreadth: null,
      dailyCompositeAvailable: false,
      compositeFallbackActive: false,
      warnings: ["ENGINE25_CONTEXT_MISSING"],
      summary: "Engine 25 context files are not available.",
      modelDate: null,
      updatedAt: null,
      freshnessStatus: "MISSING",
    };
  }

  const warnings = [
    ...(Array.isArray(latest?.warnings) ? latest.warnings : []),
    ...(!hasComposite ? ["ENGINE25_COMPOSITE_OVERLAY_MISSING_FALLBACK_ACTIVE"] : []),
    ...(!hasZoneAware ? ["ENGINE25_ZONE_AWARE_READ_MISSING"] : []),
  ];

  return {
    ok: true,
    source: hasComposite
      ? "engine25-composite-overlay-6mo.json"
      : "engine25-live-file-fallback",
    supplementalSource: hasZoneAware ? "engine25-es-zone-aware-read.json" : null,

    dailyCompositeAvailable: hasComposite,
    compositeFallbackActive: !hasComposite && (hasZoneAware || hasMarketHealth),

    score,
    regime,
    label,
    bias: regime,
    riskLevel: label ?? marketHealth?.riskLevel ?? null,

    permission: finalPermission,
    sizeMultiplier: finalSize,

    components,
    macroAwareScore:
      components?.macroAwareScore ??
      marketHealth?.macroAwareScore ??
      null,
    breadthParticipation:
      components?.breadthParticipation ??
      zoneAware?.context?.breadthParticipation ??
      marketHealth?.breadthParticipation ??
      null,
    distributionPressure:
      components?.distributionPressure ??
      zoneAware?.context?.distributionPressure ??
      marketHealth?.distributionPressure ??
      null,
    marketTrend:
      components?.marketTrend ??
      marketHealth?.marketTrend ??
      null,
    creditFragility:
      components?.creditFragility ??
      marketHealth?.creditFragility ??
      null,
    aiLeadership:
      components?.aiLeadership ??
      marketHealth?.aiLeadership ??
      null,

    esPermission: {
      permission: zoneAware?.context?.finalPermission ?? finalPermission,
      sizeMultiplier: zoneAware?.context?.finalSize ?? finalSize,
      zoneState: zoneAware?.zoneState ?? null,
      nearestZone: zoneAware?.nearestZone ?? null,
      zoneClassification: zoneClassification || null,
    },

    tradePermission: {
      permission: finalPermission,
      sizeMultiplier: finalSize,
    },

    zoneAwareRead: hasZoneAware
      ? {
          ok: zoneAware.ok === true,
          generatedAtUtc: zoneAware.generatedAtUtc || null,
          current: zoneAware.current || null,
          context: zoneAware.context || null,
          nearestZone: zoneAware.nearestZone || null,
          zoneState: zoneAware.zoneState || null,
          plainEnglish: zoneAware.plainEnglish || null,
        }
      : null,

    marketHealth: hasMarketHealth ? marketHealth : null,
    zoneClassification: zoneClassification || null,
    sectorBreadth: sectorBreadth || null,

    warnings,
    summary:
      zoneAware?.plainEnglish ||
      latest?.overlayInterpretation ||
      marketHealth?.summary ||
      null,

    modelDate,
    latestEodDate: modelDate,
    esSessionDate,
    cashProxyDate,
    requiredEodDate,
    updatedAt,
    freshnessStatus:
      hasZoneAware && !modelDate
        ? "FRESH"
        : computeEngine25FreshnessStatus(modelDate, updatedAt),
  };
}
function preserveLastGoodEngine22Timeline(result, previousSnapshot) {
  if (!result?.strategies || !previousSnapshot?.strategies) return result;

  for (const strategyId of Object.keys(result.strategies)) {
    const nextStrategy = result.strategies[strategyId];
    const prevStrategy = previousSnapshot.strategies?.[strategyId];

    const nextWave = nextStrategy?.engine22WaveStrategy;
    const prevWave = prevStrategy?.engine22WaveStrategy;

    const nextTimeline = nextWave?.timelineRead;
    const prevTimeline = prevWave?.timelineRead;

    const nextGood = isGoodTimelineRead(nextTimeline);
    const prevGood = isGoodTimelineRead(prevTimeline);

    if (!nextGood && prevGood) {
      result.strategies[strategyId] = {
        ...nextStrategy,
        engine22WaveStrategy: {
          ...(prevWave || {}),
          ...(nextWave || {}),
          timelineRead: prevTimeline,
          staleTimelineFallback: true,
          staleTimelineFallbackReason:
            "PRESERVED_LAST_GOOD_ENGINE22_TIMELINE_DURING_REBUILD",
          staleTimelineFallbackAt: nowIso(),
        },
      };
    }
  }

  return result;
}

function toNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

function validPrice(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function buildEngine4WaveContextFromDegreeStates(engine22WaveStrategy) {
  const degreeStates =
    engine22WaveStrategy?.degreeStates || null;

  const minute =
    degreeStates?.minute || null;

  if (
    !degreeStates ||
    typeof degreeStates !== "object" ||
    !minute ||
    typeof minute !== "object"
  ) {
    return {
      available: false,
      source: "engine22WaveStrategy.degreeStates",
      status: "UNKNOWN",

      minor: null,
      minute: null,
      subminute: null,

      reasonCodes: [
        "ENGINE22_CANONICAL_DEGREE_STATES_UNAVAILABLE",
        "ENGINE4_WAVE_CONTEXT_UNAVAILABLE",
        "NO_WAVE_STRUCTURE_INVENTED",
      ],
    };
  }

  const minor =
    degreeStates?.minor || null;

  const subminute =
    degreeStates?.subminute || null;

  const minuteInternal =
    minute?.internalStructure || null;

  return {
    available: true,
    source: "engine22WaveStrategy.degreeStates",
    status: "AVAILABLE",

    minor: minor
      ? {
          available: true,
          sourcePath:
            "engine22WaveStrategy.degreeStates.minor",

          headline:
            minor?.headline || null,

          activeWave:
            minor?.activeWave || null,

          stage:
            minor?.stage || null,

          currentRead:
            minor?.currentRead || null,

          direction:
            minor?.direction || null,

          targetModel:
            minor?.targetModel || null,

          internalStructure:
            minor?.internalStructure || null,

          correctionType:
            minor?.correctionModel?.type || null,

          correctionStage:
            minor?.correctionModel?.stage || null,

          preferredType:
            minor?.correctionModels?.preferredType || null,

          localSupportWatch:
            minor?.targetModel?.localSupportWatch || null,
        }
      : null,

    minute: {
      available: true,
      sourcePath:
        "engine22WaveStrategy.degreeStates.minute",

      headline:
        minute?.headline || null,

      action:
        minute?.action || null,

      activeWave:
        minute?.activeWave || null,

      stage:
        minute?.stage || null,

      currentRead:
        minute?.currentRead || null,

      direction:
        minute?.direction || null,

      targetModel:
        minute?.targetModel || null,

      internalStructure:
        minuteInternal,

      parentWave:
        minuteInternal?.parentWave ||
        minute?.activeWave ||
        null,

      currentInternalWave:
        minuteInternal?.currentInternalWave ||
        null,

      nextExpectedInternalWave:
        minuteInternal?.nextExpectedInternalWave ||
        null,

      classification:
        minuteInternal?.classification ||
        null,

      parentWaveStillValid:
        minuteInternal?.parentWaveStillValid ??
        null,

      parentWaveComplete:
        minuteInternal?.parentWaveComplete ??
        null,

      parentTransitionPossible:
        minuteInternal?.parentTransitionPossible ??
        null,

      transitionRisk:
        minuteInternal?.transitionRisk ||
        null,

      supportLevel:
        minuteInternal?.supportLevel ??
        null,

      invalidationLevel:
        minuteInternal?.invalidationLevel ??
        null,

      nextTarget:
        minute?.targetModel?.nextTarget ??
        null,

      correctionType:
        minute?.correctionModel?.type || null,

      correctionStage:
        minute?.correctionModel?.stage || null,

      nestedPurpose:
        minute?.nestedCorrectionContext
          ?.childPurpose || null,

      nestedCurrentRead:
        minute?.nestedCorrectionContext
          ?.currentRead || null,

      nestedNextExpected:
        minute?.nestedCorrectionContext
          ?.nextExpected || null,
    },

    subminute: subminute
      ? {
          available: true,
          sourcePath:
            "engine22WaveStrategy.degreeStates.subminute",

          headline:
            subminute?.headline || null,

          action:
            subminute?.action || null,

          activeWave:
            subminute?.activeWave || null,

          stage:
            subminute?.stage || null,

          currentRead:
            subminute?.currentRead || null,

          direction:
            subminute?.direction || null,

          targetModel:
            subminute?.targetModel || null,

          internalStructure:
            subminute?.internalStructure || null,

          correctionType:
            subminute?.correctionModel?.type || null,

          correctionStage:
            subminute?.correctionModel?.stage || null,

          nestedPurpose:
            subminute?.nestedCorrectionContext
              ?.childPurpose || null,

          nestedCurrentRead:
            subminute?.nestedCorrectionContext
              ?.currentRead || null,

          nestedNextExpected:
            subminute?.nestedCorrectionContext
              ?.nextExpected || null,
        }
      : null,

    reasonCodes: [
      "ENGINE22_DEGREE_STATES_CONSUMED_BY_ENGINE4",
      "ENGINE4_CANONICAL_MINUTE_INTERNAL_STRUCTURE_TRANSPORTED",
      "ENGINE4_CANONICAL_MINUTE_TARGET_MODEL_TRANSPORTED",
      "NO_WAVE_STRUCTURE_RECONSTRUCTED",
    ],
  };
}
function isFuturesSymbol(sym) {
  const s = String(sym || "").toUpperCase();
  return ["ES", "MES", "NQ", "MNQ", "YM", "MYM", "RTY", "M2K"].includes(s);
}

function ohlcPathForSymbol(sym) {
  return isFuturesSymbol(sym) ? "/api/v1/futures/ohlc" : "/api/v1/ohlc";
}
/* -----------------------------
   Safe HTTP helpers
------------------------------*/
async function fetchJson(url, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });

    const text = await res.text();

    try {
      const json = JSON.parse(text);
      return { ok: res.ok, status: res.status, json, text };
    } catch {
      return { ok: false, status: res.status, json: null, text };
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      json: null,
      text: String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function postJson(url, body, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const text = await res.text();

    try {
      const json = JSON.parse(text);
      return { ok: res.ok, status: res.status, json, text };
    } catch {
      return { ok: false, status: res.status, json: null, text };
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      json: null,
      text: String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/* -----------------------------
   Live Market Meter (authoritative)
------------------------------*/
async function fetchLiveMarketMeter() {
  const [intraday, m30, hourly, h4, eod] = await Promise.all([
    fetchJson(`${CORE_BASE}/live/intraday`, 15000),
    fetchJson(`${CORE_BASE}/live/30m`, 15000),
    fetchJson(`${CORE_BASE}/live/hourly`, 15000),
    fetchJson(`${CORE_BASE}/live/4h`, 15000),
    fetchJson(`${CORE_BASE}/live/eod`, 15000),
  ]);

  const intradayJ = intraday?.json || {};
  const m30J = m30?.json || {};
  const hourlyJ = hourly?.json || {};
  const h4J = h4?.json || {};
  const eodJ = eod?.json || {};

  return {
    score10m:
      toNum(intradayJ?.metrics?.overall_intraday_score) ??
      toNum(intradayJ?.intraday?.overall10m?.score) ??
      toNum(intradayJ?.engineLights?.["10m"]?.score),
    state10m:
      intradayJ?.metrics?.overall_intraday_state ??
      intradayJ?.intraday?.overall10m?.state ??
      intradayJ?.engineLights?.["10m"]?.state ??
      null,

    score30m:
      toNum(m30J?.metrics?.overall_30m_score) ??
      toNum(m30J?.thirtyMin?.overall30m?.score),
    state30m:
      m30J?.metrics?.overall_30m_state ??
      m30J?.thirtyMin?.overall30m?.state ??
      null,

    score1h:
      toNum(hourlyJ?.metrics?.overall_hourly_score) ??
      toNum(hourlyJ?.hourly?.overall1h?.score),
    state1h:
      hourlyJ?.metrics?.overall_hourly_state ??
      hourlyJ?.hourly?.overall1h?.state ??
      null,

    score4h:
      toNum(h4J?.metrics?.trend_strength_4h_pct) ??
      toNum(h4J?.fourHour?.overall4h?.score),
    state4h:
      h4J?.fourHour?.overall4h?.state ?? null,

    scoreEOD:
      toNum(eodJ?.metrics?.overall_eod_score) ??
      toNum(eodJ?.daily?.overallEOD?.score),
    stateEOD:
      eodJ?.metrics?.overall_eod_state ??
      eodJ?.daily?.overallEOD?.state ??
      null,

    raw: {
      intraday: intradayJ,
      m30: m30J,
      hourly: hourlyJ,
      h4: h4J,
      eod: eodJ,
    },

    _src: "LIVE_10M_30M_1H_4H_EOD",
  };
}

function firstNumber(...xs) {
  for (const x of xs) {
    const n = Number(x);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function pctDistance(price, ema) {
  const p = Number(price);
  const e = Number(ema);

  if (!Number.isFinite(p) || !Number.isFinite(e) || e === 0) return null;

  return Number((((p - e) / e) * 100).toFixed(2));
}

function pointDistance(price, ema) {
  const p = Number(price);
  const e = Number(ema);

  if (!Number.isFinite(p) || !Number.isFinite(e)) return null;

  return Number((p - e).toFixed(2));
}

function buildMarketMeterLayers(marketMind) {
  const eodRaw = marketMind?.raw?.eod || {};

  const close = firstNumber(
    eodRaw?.daily?.close,
    eodRaw?.daily?.lastClose,
    eodRaw?.daily?.last_close,
    eodRaw?.metrics?.close,
    eodRaw?.metrics?.lastClose,
    eodRaw?.metrics?.last_close,
    eodRaw?.meta?.current_price,
    eodRaw?.currentPrice,
    eodRaw?.close
  );

  const ema10 = firstNumber(
    eodRaw?.daily?.ema10,
    eodRaw?.daily?.ema_10,
    eodRaw?.daily?.ema10Daily,
    eodRaw?.metrics?.ema10,
    eodRaw?.metrics?.ema_10,
    eodRaw?.metrics?.ema10_daily,
    eodRaw?.ema10,
    eodRaw?.ema10_daily
  );

  const distanceToEma10 = pointDistance(close, ema10);
  const distanceToEma10Pct = pctDistance(close, ema10);

  const aboveEma10 =
    close !== null &&
    ema10 !== null
      ? close > ema10
      : null;

  return {
    layers: {
      eod: {
        close,
        ema10,
        distanceToEma10,
        distanceToEma10Pct,
        aboveEma10,
        trendState:
          marketMind?.stateEOD ??
          eodRaw?.metrics?.overall_eod_state ??
          eodRaw?.daily?.overallEOD?.state ??
          null,
        score:
          marketMind?.scoreEOD ??
          eodRaw?.metrics?.overall_eod_score ??
          eodRaw?.daily?.overallEOD?.score ??
          null,
        updatedAt:
          eodRaw?.updated_at_utc ??
          eodRaw?.updatedAt ??
          eodRaw?.meta?.updated_at_utc ??
          eodRaw?.meta?.updatedAt ??
          null,
      },
    },
    source: "LIVE_MARKET_METER",
  };
}

/* -----------------------------
   Momentum
------------------------------*/
function fallbackMomentum(sym) {
  return {
    ok: false,
    symbol: sym,
    smi10m: { k: null, d: null, direction: "UNKNOWN", cross: "NONE" },
    smi1h: { k: null, d: null, direction: "UNKNOWN", cross: "NONE" },
    alignment: "MIXED",
    compression: { active: false, bars: 0, width: 0 },
    momentumState: "UNKNOWN",
  };
}

async function fetchMomentumContext(sym) {
  const r = await fetchJson(`${CORE_BASE}/api/v1/momentum-context?symbol=${sym}`, 15000);
  return r?.json || fallbackMomentum(sym);
}

function fallbackEngine21Alignment(tf) {
  return {
    ok: false,
    tf,
    alignmentState: "NO_ALIGNMENT",
    alignmentScore: 0,
    bullishAligned: false,
    bearishAligned: false,
    bullishScore: 0,
    bearishScore: 0,
    components: {},
    updatedAt: null,
    error: "ENGINE21_UNAVAILABLE",
  };
}

async function fetchEngine21Alignment(tf) {
  const r = await fetchJson(
    `${CORE_BASE}/api/v1/engine21-alignment?tf=${encodeURIComponent(tf)}`,
    15000
  );

  if (r?.ok && r?.json && typeof r.json === "object") {
    return r.json;
  }

  return fallbackEngine21Alignment(tf);
}

async function fetchSpyReactionQuality(sym = "SPY", tf = "10m") {
  const r = await fetchJson(
    `${CORE_BASE}/api/v1/spy-reaction-quality?symbol=${encodeURIComponent(sym)}&tf=${encodeURIComponent(tf)}`,
    15000
  );

  return r?.json || {
    ok: false,
    error: "SPY_REACTION_QUALITY_UNAVAILABLE",
  };
}

async function fetchSpyVolumeBehavior(sym = "SPY", tf = "10m") {
  const r = await fetchJson(
    `${CORE_BASE}/api/v1/spy-volume-behavior?symbol=${encodeURIComponent(sym)}&tf=${encodeURIComponent(tf)}`,
    15000
  );

  return r?.json || {
    ok: false,
    error: "SPY_VOLUME_BEHAVIOR_UNAVAILABLE",
  };
}

/* -----------------------------
   Engine 16
------------------------------*/
function fallbackEngine16(sym, tf = "30m", marketRegime = null) {
  return {
    ok: false,
    symbol: sym,
    date: null,
    timeframe: tf,
    context: "NONE",
    marketRegime: marketRegime || null,
    anchors: {
      premarketLow: null,
      premarketHigh: null,
      sessionHigh: null,
      sessionLow: null,
      anchorA: null,
      anchorB: null,
    },
    fib: {
      r382: null,
      r500: null,
      r618: null,
      r786: null,
    },
    pullbackZone: { lo: null, hi: null },
    secondaryZone: { lo: null, hi: null },
    state: "NO_IMPULSE",
    insidePrimaryZone: false,
    insideSecondaryZone: false,
    invalidated: false,
    wickRejectionLong: false,
    wickRejectionShort: false,
    hasPulledBack: false,
    breakoutReady: false,
    breakdownReady: false,
    strategyType: "NONE",
    readinessLabel: "NO_SETUP",
    exhaustionDetected: false,
    exhaustionShort: false,
    exhaustionLong: false,
    exhaustionActive: false,
    exhaustionBarTime: null,
    exhaustionBarPrice: null,
    meta: {
      marketTz: "America/New_York",
      impulseWindowMinutes: 90,
      atrPeriod: 14,
      atrMultiple: 1.2,
    },
    error: "ENGINE16_UNAVAILABLE",
  };
}

function buildSkippedWaveContext(engine2Context = null) {
  const primaryPhase = engine2Context?.primary?.phase ?? "UNKNOWN";
  const intermediatePhase = engine2Context?.intermediate?.phase ?? "UNKNOWN";
  const minorPhase = engine2Context?.minor?.phase ?? "UNKNOWN";
  const intermediateWaveMode = engine2Context?.intermediate?.waveMode ?? null;
  const correctionDirection = engine2Context?.intermediate?.correctionDirection ?? null;

  let macroBias = "NONE";
  let waveState = "UNKNOWN";
  let wavePrep = false;
  let intermediateReadyForWave3 = false;

  if (
    primaryPhase === "COMPLETE_W5" &&
    ["IN_A", "IN_B", "IN_C"].includes(intermediatePhase)
  ) {
    if (correctionDirection === "UP") macroBias = "SHORT_PREFERENCE";
    if (correctionDirection === "DOWN") macroBias = "LONG_PREFERENCE";
  }

  if (intermediatePhase === "IN_A") waveState = "EARLY_CORRECTION";
  if (intermediatePhase === "IN_B") waveState = "MID_CORRECTION";
  if (intermediatePhase === "IN_C") {
    waveState = "FINAL_CORRECTION";
    wavePrep = true;
    intermediateReadyForWave3 = true;
  }

  if (["IN_W3", "IN_W5"].includes(intermediatePhase)) {
    waveState = "TRENDING_IMPULSE";
  }

  return {
    primaryPhase,
    intermediatePhase,
    minorPhase,
    intermediateWaveMode,
    correctionDirection,
    macroBias,
    waveState,
    wavePrep,
    intermediateReadyForWave3,
  };
}

function skippedEngine16(sym, tf = null, marketRegime = null, engine2Context = null) {
  const waveContext = buildSkippedWaveContext(engine2Context);

  return {
    ok: false,
    skipped: true,
    reason: "ENGINE16_NOT_ENABLED_FOR_THIS_STRATEGY",
    symbol: sym,
    timeframe: tf,
    marketRegime: marketRegime || null,

    // NEW: carry structure truth even when Engine16 is intentionally skipped
    engine2Context: engine2Context || null,
    waveContext,
    waveState: waveContext.waveState,
    wavePrep: waveContext.wavePrep,
    macroBias: waveContext.macroBias,
    primaryPhase: waveContext.primaryPhase,
    intermediatePhase: waveContext.intermediatePhase,
    minorPhase: waveContext.minorPhase,
    intermediateWaveMode: waveContext.intermediateWaveMode,
    correctionDirection: waveContext.correctionDirection,
  };
}

function isEngine16EnabledForStrategy(strategyId) {
  return (
  strategyId === "intraday_scalp@10m" ||
  strategyId === "minor_swing@1h"
 );
}
async function buildEngine16Direct(sym, tf = "30m", marketRegime = null, engine2Context = null) {
  try {
    return await computeMorningFib({
      symbol: sym,
      tf,
      includeZones: true,
      includeVolume: true,
      marketRegime,
      engine2Context,
    });
  } catch (err) {
    return {
      ...fallbackEngine16(sym, tf, marketRegime),
      error: String(err?.message || err),
    };
  }
}

/* -----------------------------
   Permission helpers
------------------------------*/
function normalizeEngine5ForEngine6(confluenceJson) {
  if (!confluenceJson || typeof confluenceJson !== "object") {
    return { invalid: false, total: null, reasonCodes: [] };
  }

  const invalid = Boolean(confluenceJson.invalid);
  const reasonCodes = Array.isArray(confluenceJson.reasonCodes)
    ? confluenceJson.reasonCodes
    : [];

  const rawTotal =
    Number(confluenceJson?.scores?.total) ||
    Number(confluenceJson?.total);

  const total = Number.isFinite(rawTotal) ? rawTotal : null;

  const label = confluenceJson?.scores?.label || confluenceJson?.label || null;
  const flags = confluenceJson?.flags || null;
  const compression = confluenceJson?.compression || null;
  const bias = confluenceJson?.bias ?? null;

  return { invalid, total, reasonCodes, label, flags, compression, bias };
}

function isInside(price, z) {
  const p = Number(price);
  const lo = Number(z?.lo);
  const hi = Number(z?.hi);
  if (!Number.isFinite(p) || !Number.isFinite(lo) || !Number.isFinite(hi)) return false;

  const a = Math.min(lo, hi);
  const b = Math.max(lo, hi);
  return p >= a && p <= b;
}

function computeZoneTelemetryFromCtx(ctx) {
  const price = Number(ctx?.meta?.current_price ?? ctx?.meta?.currentPrice);
  const active = ctx?.active || {};

  let zoneType = "UNKNOWN";
  let activeZone = null;

  if (active?.negotiated) {
    zoneType = "NEGOTIATED";
    activeZone = active.negotiated;
  } else if (active?.institutional) {
    zoneType = "INSTITUTIONAL";
    activeZone = active.institutional;
  } else if (active?.shelf) {
    zoneType = "SHELF";
    activeZone = active.shelf;
  }

  const withinZone = activeZone ? isInside(price, activeZone) : false;
  return { zoneType, withinZone };
}

function buildEngine5Analytics(confluenceJson) {
  const score =
    Number(confluenceJson?.scores?.total) ||
    Number(confluenceJson?.total) ||
    null;

  return {
    ...(confluenceJson || {}),
    analyticsOnly: true,
    engineRole: "INGREDIENTS_ONLY",
    blockingAuthority: false,
    score,
    label: confluenceJson?.scores?.label || confluenceJson?.label || null,
  };
}

function buildEngine25ModifierPreview(engine25Context) {
  if (!engine25Context || typeof engine25Context !== "object") {
    return {
      applied: false,
      mode: "PREVIEW_ONLY",
      engine25Fresh: false,
      score: null,
      regime: null,
      macroPermission: null,
      wouldCapSizeTo: null,
      requiredSetupQuality: null,
      wouldAllowConfirmedLongs: false,
      wouldBlockBlindLongs: true,
      wouldBlockLateChase: true,
      wouldRequireReclaim: true,
      wouldDowngradePermission: false,
      reasonCodes: [
        "ENGINE25_CONTEXT_MISSING",
        "PREVIEW_ONLY_NO_PERMISSION_CHANGE",
      ],
    };
  }

const freshnessStatus = String(engine25Context?.freshnessStatus || "").toUpperCase();
const engine25Fresh =
  freshnessStatus === "FRESH" ||
  freshnessStatus === "ONE_ROW_BEHIND_OK";

if (
  engine25Context.ok !== true ||
  freshnessStatus === "MISSING" ||
  freshnessStatus === "STALE"
) {
  return {
    applied: false,
    mode: "PREVIEW_ONLY",
    engine25Fresh: false,
    score: null,
    regime: engine25Context?.regime || null,
    macroPermission: engine25Context?.permission || null,
    wouldCapSizeTo: null,
    requiredSetupQuality: null,
    wouldAllowConfirmedLongs: false,
    wouldBlockBlindLongs: true,
    wouldBlockLateChase: true,
    wouldRequireReclaim: true,
    wouldDowngradePermission: false,
    reasonCodes: [
      freshnessStatus === "MISSING"
        ? "ENGINE25_CONTEXT_MISSING"
        : "ENGINE25_STALE_NO_UPGRADE",
      "PREVIEW_ONLY_NO_PERMISSION_CHANGE",
    ],
  };
}

const numOrNull = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const score = numOrNull(engine25Context?.score);
  const regime = String(
    engine25Context?.regime ||
      engine25Context?.bias ||
      "UNKNOWN"
  ).toUpperCase();

  const macroPermission = String(
    engine25Context?.permission ||
      engine25Context?.esPermission?.permission ||
      engine25Context?.tradePermission?.permission ||
      "UNKNOWN"
  ).toUpperCase();

  const summary = String(engine25Context?.summary || "").toUpperCase();

  const wouldCapSizeTo =
    numOrNull(engine25Context?.sizeMultiplier) ??
    numOrNull(engine25Context?.esPermission?.sizeMultiplier) ??
    numOrNull(engine25Context?.tradePermission?.sizeMultiplier) ??
    (regime.includes("RISK_ON")
      ? 1.0
      : regime.includes("CONSTRUCTIVE")
      ? 0.75
      : regime.includes("DEFENSIVE") || regime.includes("RISK_OFF")
      ? 0.5
      : null);

  const zoneAtRisk =
    summary.includes("ZONE IS AT RISK") ||
    summary.includes("BELOW INSTITUTIONAL SUPPORT") ||
    summary.includes("RECLAIM");

  const canonicalRequiredSetupQuality = String(
    engine25Context?.requiredSetupQuality || ""
  ).toUpperCase();

  const requiresAPlus =
    canonicalRequiredSetupQuality === "A_PLUS_ONLY" ||
    summary.includes("A+ ONLY") ||
    summary.includes("A PLUS ONLY") ||
    summary.includes("A_PLUS_ONLY") ||
    macroPermission.includes("A_PLUS");

  const derivedRequiredSetupQuality =
    requiresAPlus
      ? "A_PLUS_ONLY"
      : canonicalRequiredSetupQuality === "A_ONLY"
      ? "A_ONLY"
      : canonicalRequiredSetupQuality === "A_OR_BETTER"
      ? "A_OR_BETTER"
      : canonicalRequiredSetupQuality === "B_OR_BETTER"
      ? "B_OR_BETTER"
      : zoneAtRisk
      ? "A_ONLY"
      : regime.includes("RISK_ON")
      ? "B_OR_BETTER"
      : regime.includes("CONSTRUCTIVE")
      ? "A_OR_BETTER"
      : regime.includes("DEFENSIVE") || regime.includes("RISK_OFF")
      ? "A_PLUS_ONLY"
      : "A_OR_BETTER";

  const requiredSetupQuality =
    canonicalRequiredSetupQuality || derivedRequiredSetupQuality;

  const wouldAllowConfirmedLongs =
    macroPermission.includes("CONFIRMED_LONGS_ALLOWED") ||
    macroPermission.includes("SELECTIVE_LONGS");

  const wouldDowngradePermission =
    regime.includes("DEFENSIVE") ||
    regime.includes("RISK_OFF");

  const reasonCodes = [];

  if (engine25Fresh) {
    reasonCodes.push("ENGINE25_FRESH");
  } else {
    reasonCodes.push("ENGINE25_STALE_NO_UPGRADE");
  }

  if (regime && regime !== "UNKNOWN") {
    reasonCodes.push(regime);
  }

  if (macroPermission && macroPermission !== "UNKNOWN") {
    reasonCodes.push(`ENGINE25_${macroPermission}`);
  }

  if (wouldCapSizeTo != null) {
    reasonCodes.push(
      `ENGINE25_SIZE_CAP_PREVIEW_${String(wouldCapSizeTo).replace(".", "_")}`
    );
  }

  if (zoneAtRisk) {
    reasonCodes.push("ENGINE25_ZONE_AT_RISK_REQUIRES_RECLAIM");
  }

  if (requiredSetupQuality === "A_PLUS_ONLY") {
    reasonCodes.push("ENGINE25_A_PLUS_ONLY_UNTIL_RECLAIM");
  } else if (requiredSetupQuality === "A_ONLY") {
    reasonCodes.push("ENGINE25_A_ONLY_UNTIL_RECLAIM");
  }

  reasonCodes.push("PREVIEW_ONLY_NO_PERMISSION_CHANGE");

  return {
    applied: false,
    mode: "PREVIEW_ONLY",
    engine25Fresh,
    score,
    regime,
    macroPermission,
    wouldCapSizeTo,
    requiredSetupQuality,
    wouldAllowConfirmedLongs,
    wouldBlockBlindLongs: true,
    wouldBlockLateChase: true,
    wouldRequireReclaim: true,
    wouldDowngradePermission,
    reasonCodes,
  };
}

function buildEngine6PaperPermission({
  symbol,
  strategyId,
  confluence,
  engine15Decision,
  engine22WaveStrategy,
  engine25Context,
  engine26ImbalanceWatch = null,
  engine26LocationCandidate = null,

  // New explicit authorized inputs.
  engine3AuthorizedReaction = null,
  engine4AuthorizedParticipation = null,
}) {
  const legacyPaperReaction =
    confluence?.context?.reaction?.paperScalpReaction || null;

  const paperReaction =
    engine3AuthorizedReaction &&
    typeof engine3AuthorizedReaction === "object"
      ? engine3AuthorizedReaction
      : legacyPaperReaction;

  const fastImbalanceParticipation =
    confluence?.context?.volume?.engine4FastImbalanceParticipation || null;

  const currentScalpParticipation =
    confluence?.context?.volume?.engine4CurrentScalpParticipation || null;

  const lifecyclePaperParticipation =
    confluence?.context?.volume?.engine22LifecycleParticipation
      ?.paperScalpParticipation || null;

  const explicitAuthorizedParticipation =
    engine4AuthorizedParticipation &&
    typeof engine4AuthorizedParticipation === "object"
      ? engine4AuthorizedParticipation
      : null;

  const paperParticipation =
    explicitAuthorizedParticipation ||
    (
      fastImbalanceParticipation?.active === true
        ? fastImbalanceParticipation
        : currentScalpParticipation?.active === true
        ? currentScalpParticipation
        : lifecyclePaperParticipation
    );

  const paperParticipationSource =
    explicitAuthorizedParticipation
      ? "engine4AuthorizedReactionParticipation"
      : fastImbalanceParticipation?.active === true
      ? "engine4FastImbalanceParticipation"
      : currentScalpParticipation?.active === true
      ? "engine4CurrentScalpParticipation"
      : lifecyclePaperParticipation
      ? "engine22LifecycleParticipation.paperScalpParticipation"
      : "NONE";

  const rawPaperReadiness =
    engine15Decision?.paperScalpReadiness || null;

  const currentLifecycleState =
    engine22WaveStrategy?.currentLifecycleState || null;

  const isFastIntradayPaperLane =
    String(symbol || "").toUpperCase() === "ES" &&
    strategyId === "intraday_scalp@10m";

  const permissionLaneId =
    engine26LocationCandidate?.laneId ||
    paperReaction?.laneId ||
    paperParticipation?.laneId ||
    engine22WaveStrategy?.laneId ||
    (
      isFastIntradayPaperLane
        ? "minute"
        : null
    );

  const engine15FastLaneExcluded =
    isEngine6FastLaneId(permissionLaneId);

  const paperReadiness =
    engine15FastLaneExcluded
      ? null
      : rawPaperReadiness;

  const paperShortResearchEnabled =
    isFastIntradayPaperLane;
  const engine26PreferredDirection = String(
    engine26ImbalanceWatch?.preferredDirection || ""
  ).toUpperCase();

  const engine26Status = String(
    engine26ImbalanceWatch?.status || ""
  ).toUpperCase();

  const engine26Template = String(
    engine26ImbalanceWatch?.structuralTemplate ||
      engine26ImbalanceWatch?.structuralPlaybook?.template ||
      ""
  ).toUpperCase();

  const engine26ShortWatchOnly =
    engine26PreferredDirection === "SHORT_WATCH_ONLY" ||
    engine26ImbalanceWatch?.shortResearchOnly === true ||
    engine26Status.includes("C_DOWN_WATCH") ||
    engine26Template.includes("ABC_DOWN");

  const engine26DoNotChaseLong =
    engine26ImbalanceWatch?.doNotChaseLong === true;

  const engine26ShortResearchOnly =
    engine26ImbalanceWatch?.shortResearchOnly === true;

  const usingAuthorizedReaction =
    explicitAuthorizedParticipation != null ||
    (
      paperReaction?.authorized === true &&
      paperReaction?.candidateId != null &&
      paperReaction?.zoneId != null
    );

  const authorizedReactionState = String(
    paperReaction?.authorizedReactionState || ""
  ).toUpperCase();

  const legacyEngine3Qualification =
    usingAuthorizedReaction
      ? (
          paperReaction?.authorized === true &&
          paperReaction?.authorizeEngine3Evaluation === true &&
          authorizedReactionState === "REACTION_CONFIRMED" &&
          paperReaction?.allowed === true
        )
      : paperReaction?.allowed === true;

  const engine3Qualification =
    resolveEngine3Strategy1Qualification({
      reaction: paperReaction,
      legacyQualified: legacyEngine3Qualification,
    });

  const reactionConfirmed =
    paperReaction?.reactionConfirmed === true;

  const reactionAllowed =
    engine3Qualification.qualified === true;

  const reactionActive =
    paperReaction?.active === true;

  const authorizedParticipationStatus = String(
    paperParticipation?.status || ""
  ).toUpperCase();

  const participationWaitingForEngine3 =
    authorizedParticipationStatus ===
    "WAITING_FOR_ENGINE3_REACTION";

  const participationConfirmed =
    explicitAuthorizedParticipation
      ? (
          explicitAuthorizedParticipation.active === true &&
          explicitAuthorizedParticipation.confirmed === true &&
          explicitAuthorizedParticipation.allowed === true &&
          explicitAuthorizedParticipation.hardBlocked !== true &&
          authorizedParticipationStatus ===
            "PARTICIPATION_CONFIRMED"
        )
      : paperParticipation?.allowed === true;

  const participationAllowed =
    participationConfirmed === true;

  const participationActive =
    paperParticipation?.active === true;

  const participationHardBlocked =
    paperParticipation?.hardBlocked === true;

  const readinessAllowed =
    engine15FastLaneExcluded
      ? true
      : paperReadiness?.allowed === true;

  const readinessActive =
    engine15FastLaneExcluded
      ? true
      : (
          paperReadiness?.active === true ||
          String(
            engine15Decision?.readinessLabel || ""
          ).toUpperCase() === "WATCH"
        );

  const participationState = String(
    paperParticipation?.state ||
      paperParticipation?.participationState ||
      paperParticipation?.status ||
      ""
  ).toUpperCase();

  const participationRisk = String(
    paperParticipation?.risk || ""
  ).toUpperCase();

  const participationDirection = String(
    paperParticipation?.intendedDirection ||
      paperParticipation?.direction ||
      ""
  ).toUpperCase();

  const fastParticipationWaiting =
    participationActive === true &&
    participationAllowed !== true &&
    participationHardBlocked !== true &&
    (
      participationWaitingForEngine3 ||
      participationState.includes(
        "PRICE_ACTION_OK_VOLUME_NOT_READY"
      ) ||
      participationState.includes(
        "WAIT_FOR_PARTICIPATION"
      ) ||
      participationState.includes(
        "WEAK_LOW_VOLUME_PARTICIPATION"
      ) ||
      participationState.includes(
        "WEAK_FADING_PARTICIPATION"
      ) ||
      participationState.includes(
        "LOW_VOLUME_HOLD"
      ) ||
      participationState.includes(
        "NO_FAST_IMBALANCE_PARTICIPATION"
      ) ||
      participationState.includes(
        "NO_CURRENT_SCALP_PARTICIPATION"
      ) ||
      participationState.includes(
        "PARTICIPATION_DEVELOPING"
      ) ||
      participationRisk.includes(
        "WAIT_FOR_PARTICIPATION"
      )
    );

  const fastPaperWatchCandidate =
    reactionActive === true &&
    participationActive === true &&
    participationHardBlocked !== true &&
    readinessActive === true &&
    (
      paperParticipationSource ===
        "engine4AuthorizedReactionParticipation" ||
      paperParticipationSource ===
        "engine4FastImbalanceParticipation" ||
      paperParticipationSource ===
        "engine4CurrentScalpParticipation"
    );

  const engine25AdvisoryRiskWarning =
    engine25Context?.ok === true &&
    (
      String(
        engine25Context?.regime || ""
      )
        .toUpperCase()
        .includes("RISK_OFF") ||
      String(
        engine25Context?.permission || ""
      )
        .toUpperCase()
        .includes("NO_TRADE") ||
      String(
        engine25Context?.permission || ""
      )
        .toUpperCase()
        .includes("STAND_DOWN")
    );

const lifecyclePaperCandidate =
  paperReadiness?.paperTradeCandidate === true ||
  paperReadiness?.active === true ||
  reactionActive === true ||
  participationActive === true ||
  engine26LocationCandidate?.active === true ||
  engine26ImbalanceWatch?.active === true;

const normalizePermissionDirection = (value) => {
  const normalized =
    String(value || "")
      .trim()
      .toUpperCase();

  if (normalized === "LONG") {
    return "LONG";
  }

  if (normalized === "SHORT") {
    return "SHORT";
  }

  return "NONE";
};

const firstExactDirection = (...values) => {
  for (const value of values) {
    const normalized =
      normalizePermissionDirection(value);

    if (normalized !== "NONE") {
      return normalized;
    }
  }

  return "NONE";
};

const engine3Direction =
  firstExactDirection(
    paperReaction?.direction,
    paperReaction?.tradeDirectionBias
  );

const engine4Direction =
  firstExactDirection(
    paperParticipation?.intendedDirection,
    paperParticipation?.direction,
    participationDirection
  );

const engine26Direction =
  firstExactDirection(
    engine26LocationCandidate?.direction,
    engine26ImbalanceWatch?.preferredDirection,
    engine26ImbalanceWatch
      ?.structuralPlaybook
      ?.direction
  );

const engine15Direction =
  firstExactDirection(
    paperReadiness?.direction,
    engine15Decision?.direction
  );

const fastLaneDirection =
  firstExactDirection(
    engine3Direction,
    engine4Direction,
    engine26Direction
  );

const direction =
  engine15FastLaneExcluded
    ? fastLaneDirection
    : firstExactDirection(
        fastLaneDirection,
        engine15Direction
      );

const engine22StructuralDirection =
  normalizePermissionDirection(
    engine22WaveStrategy
      ?.degreeStates
      ?.minute
      ?.internalStructure
      ?.parentWaveDirection
  );
     
  const setupType =
    paperReaction?.setupType ||
    engine26ImbalanceWatch?.structuralTemplate ||
    engine26ImbalanceWatch?.structuralPlaybook?.template ||
    engine26ImbalanceWatch?.status ||
    paperReadiness?.setupType ||
    (
      engine15FastLaneExcluded
        ? null
        : engine15Decision?.strategyType
    ) ||
    engine22WaveStrategy?.waveOpportunity?.setupType ||
    currentLifecycleState?.key ||
    "UNKNOWN_PAPER_SCALP_SETUP";

  const grade =
    paperReadiness?.grade ||
    paperParticipation?.grade ||
    paperReaction?.quality ||
    "D";

  const nextZoneToZoneActive = engine3NextZoneToZoneActive({ env: process.env, confluence });
  const targetPoints =
    Number(paperReadiness?.targetPoints) ||
    Number(
      engine22WaveStrategy?.waveOpportunity?.targetPoints
    ) ||
    10;

  const strategy1Phase4Contract =
    evaluateEngine6Strategy1Phase4Contract({
      symbol,
      strategyId,
      engine26LocationCandidate,
      engine3Reaction: paperReaction,
      engine4Participation: explicitAuthorizedParticipation,
      engine26ImbalanceWatch,
      confluence,
      direction,
    });

  const strategy1NeutralObservation =
    strategy1Phase4Contract?.neutralObservation === true;

  const blockers = [];
  const warnings = [];

  const reasonCodes = [
    "PAPER_ONLY_RESEARCH_LANE",
    "REAL_EXECUTION_REMAINS_BLOCKED",
    "ENGINE6_FINAL_PAPER_PERMISSION",
    usingAuthorizedReaction
      ? "ENGINE6_AUTHORIZED_ENGINE3_INPUT"
      : "ENGINE6_LEGACY_ENGINE3_INPUT",

    explicitAuthorizedParticipation
      ? "ENGINE6_AUTHORIZED_ENGINE4_INPUT"
      : "ENGINE6_LEGACY_ENGINE4_INPUT",

    engine3Qualification.explicitlyPublished
      ? (
          engine3Qualification.qualified
            ? "ENGINE3_STRATEGY1_QUALIFIED_EXPLICIT"
            : "ENGINE3_STRATEGY1_NOT_QUALIFIED"
        )
      : "ENGINE3_STRATEGY1_QUALIFICATION_LEGACY_FALLBACK",

    engine3Qualification.reactionConfirmedDiagnosticOnly
      ? "ENGINE3_REACTION_CONFIRMED_DIAGNOSTIC_ONLY"
      : null,
  ];

  if (strategy1Phase4Contract?.applies === true) {
    reasonCodes.push(
      ...strategy1Phase4Contract.reasonCodes
    );
  }

  if (!lifecyclePaperCandidate) {
    blockers.push(
      "ENGINE22_PAPER_TRADE_CANDIDATE_NOT_ACTIVE"
    );
  }

  if (
    !engine15FastLaneExcluded &&
    !readinessAllowed
  ) {
    blockers.push(
      "ENGINE15_PAPER_READINESS_NOT_ALLOWED"
    );
  }
  if (!reactionAllowed) {
    blockers.push(
      engine3Qualification.explicitlyPublished
        ? "ENGINE3_STRATEGY1_NOT_QUALIFIED"
        : "ENGINE3_PAPER_REACTION_NOT_ALLOWED"
    );
  }
  if (
    usingAuthorizedReaction &&
    authorizedReactionState ===
      "REACTION_FAILED"
  ) {
    blockers.push(
      "ENGINE3_AUTHORIZED_REACTION_FAILED"
    );
  }

  if (
    usingAuthorizedReaction &&
    authorizedReactionState ===
      "REACTION_INVALIDATED"
  ) {
    blockers.push(
      "ENGINE3_AUTHORIZED_REACTION_INVALIDATED"
    );
  }

  if (
    !participationAllowed &&
    !fastParticipationWaiting
  ) {
    blockers.push(
      "ENGINE4_PAPER_PARTICIPATION_NOT_ALLOWED"
    );
  }

  if (participationWaitingForEngine3) {
    blockers.push(
      "ENGINE4_WAITING_FOR_ENGINE3_REACTION"
    );
  }

  if (fastParticipationWaiting) {
    warnings.push(
      "ENGINE4_FAST_PARTICIPATION_WAITING"
    );
  }

  if (participationHardBlocked) {
    blockers.push(
      "ENGINE4_PAPER_PARTICIPATION_HARD_BLOCKED"
    );
  }

  if (engine25AdvisoryRiskWarning) {
    warnings.push("ENGINE25_ADVISORY_RISK_WARNING");
    reasonCodes.push("ENGINE25_RISK_CONTEXT_ADVISORY_ONLY");
  }

  if (
    !direction ||
    direction === "NONE" ||
    direction === "NEUTRAL"
  ) {
    blockers.push(
      engine15FastLaneExcluded
        ? "FAST_LANE_DIRECTION_NOT_CONFIRMED_BY_ENGINE3_ENGINE4_ENGINE26"
        : "PAPER_DIRECTION_MISSING"
    );
  }

  if (
    direction === "SHORT" &&
    !paperShortResearchEnabled
  ) {
    blockers.push(
      "PAPER_SHORT_RESEARCH_DISABLED_V1"
    );
  }

  if (
    !nextZoneToZoneActive &&
    (!Number.isFinite(targetPoints) || targetPoints < 8)
  ) {
    blockers.push(
      "PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL"
    );
  }

  if (
    !engine15FastLaneExcluded &&
    Array.isArray(
      paperReadiness?.blockers
    )
  ) {
    blockers.push(
      ...paperReadiness.blockers
    );
  }

  if (
    Array.isArray(
      paperParticipation?.blockers
    )
  ) {
    blockers.push(
      ...paperParticipation.blockers
    );
  }

  if (
    Array.isArray(
      paperReadiness?.blockers
    )
  ) {
    blockers.push(
      ...paperReadiness.blockers
    );
  }

  if (
    Array.isArray(
      paperReaction?.reasonCodes
    )
  ) {
    reasonCodes.push(
      ...paperReaction.reasonCodes
    );
  }

  if (
    Array.isArray(
      paperParticipation?.reasonCodes
    )
  ) {
    reasonCodes.push(
      ...paperParticipation.reasonCodes
    );
  }

  if (
    !engine15FastLaneExcluded &&
    Array.isArray(
      paperReadiness?.reasonCodes
    )
  ) {
    reasonCodes.push(
      ...paperReadiness.reasonCodes
    );
  }

  if (
    paperParticipationSource &&
    paperParticipationSource !== "NONE"
  ) {
    reasonCodes.push(
      `ENGINE6_PAPER_PARTICIPATION_SOURCE_${paperParticipationSource.toUpperCase()}`
    );
  }

  if (fastPaperWatchCandidate) {
    reasonCodes.push(
      "ENGINE6_FAST_PAPER_WATCH_CANDIDATE"
    );
  }

  if (fastParticipationWaiting) {
    reasonCodes.push(
      "ENGINE4_FAST_PARTICIPATION_WAITING"
    );
  }

  if (paperParticipation?.risk) {
    reasonCodes.push(
      String(
        paperParticipation.risk
      ).toUpperCase()
    );
  }

  if (
    paperParticipation
      ?.participationQuality
  ) {
    reasonCodes.push(
      `ENGINE4_${String(
        paperParticipation
          .participationQuality
      ).toUpperCase()}_PARTICIPATION`
    );
  }

  if (
    Number(
      paperParticipation?.relativeVolume
    ) > 0 &&
    Number(
      paperParticipation?.relativeVolume
    ) < 0.75
  ) {
    reasonCodes.push(
      "RELATIVE_VOLUME_TOO_LOW"
    );
  }

  if (
    String(
      paperParticipation?.volumeTrend || ""
    ).toUpperCase() === "FADING"
  ) {
    reasonCodes.push(
      "WAIT_FOR_RECLAIM_VOLUME"
    );
  }

  reasonCodes.push(
    "REQUIRES_ENGINE8_PAPER"
  );

  reasonCodes.push(
    "REQUIRES_ENGINE10_JOURNAL"
  );

  if (
    strategy1Phase4Contract?.applies === true &&
    strategy1Phase4Contract.allowed !== true
  ) {
    blockers.push(
      ...strategy1Phase4Contract.blockers
    );

    warnings.push(
      ...strategy1Phase4Contract.warnings
    );
  }

  const uniqueBlockers = [
    ...new Set(
      blockers.filter(Boolean)
    ),
  ];

  const uniqueWarnings = [
    ...new Set(
      warnings.filter(Boolean)
    ),
  ];

  const engine26IntradayCandidate =
    engine26LocationCandidate?.active === true ||
    engine26LocationCandidate?.candidateId != null ||
    engine26LocationCandidate?.zoneId != null ||
    engine26ImbalanceWatch?.active === true ||
    engine26ImbalanceWatch
      ?.structuralContext
      ?.active === true ||
    engine26Status.includes("WATCH") ||
    engine26Template.includes("ABC_DOWN") ||
    engine26Template.includes("BOUNCE") ||
    engine26PreferredDirection.includes("WATCH") ||
    engine26PreferredDirection === "LONG" ||
    engine26PreferredDirection === "SHORT" ||
    engine26PreferredDirection ===
      "SHORT_WATCH_ONLY";

  const fastIntradayPaperAllow =
    isFastIntradayPaperLane === true &&
    strategy1Phase4Contract?.allowed === true &&
    engine26IntradayCandidate === true &&
    lifecyclePaperCandidate === true &&

    // Authorized Engine 3 must be explicitly qualified or legacy-qualified.
    reactionActive === true &&
    reactionAllowed === true &&

    // Authorized Engine 4 must be confirmed.
    participationActive === true &&
    participationAllowed === true &&
    participationWaitingForEngine3 !== true &&
    participationHardBlocked !== true &&

    
    ["LONG", "SHORT"].includes(direction) &&
    (nextZoneToZoneActive || (Number.isFinite(targetPoints) && targetPoints >= 8));

  const standardPaperAllow =
    uniqueBlockers.length === 0 &&
    lifecyclePaperCandidate &&
    readinessAllowed &&
    reactionAllowed &&
    participationAllowed &&
    participationHardBlocked !== true &&
    
    direction === "LONG";

  const allowed =
    fastIntradayPaperAllow === true ||
    standardPaperAllow === true;

  if (fastIntradayPaperAllow) {
    reasonCodes.push(
      "FAST_INTRADAY_PAPER_ALLOW"
    );

    reasonCodes.push(
      "ENGINE6_INTRADAY_PAPER_LANE"
    );

    reasonCodes.push(
      "FAST_LANE_ENGINE6_PHASE4_PERMISSION_AUTHORITY"
    );

    reasonCodes.push(
      "ENGINE26_INTRADAY_CANDIDATE_CONFIRMED"
    );

    reasonCodes.push(
      engine3Qualification.explicitlyPublished
        ? "ENGINE3_STRATEGY1_QUALIFIED_EXPLICIT"
        : "ENGINE3_STRATEGY1_QUALIFICATION_LEGACY_FALLBACK"
    );

    if (
      engine3Qualification.reactionConfirmedDiagnosticOnly
    ) {
      reasonCodes.push(
        "ENGINE3_REACTION_CONFIRMED_DIAGNOSTIC_ONLY"
      );
    }

    reasonCodes.push(
      "ENGINE4_AUTHORIZED_PARTICIPATION_CONFIRMED"
    );

    reasonCodes.push(
      "ENGINE25_CONTEXT_ADVISORY_ONLY"
    );

    reasonCodes.push(
      "PAPER_ONLY_NO_REAL_EXECUTION"
    );
  }

  const fastIntradayBypassedBlockers =
    fastIntradayPaperAllow
      ? uniqueBlockers.filter(
          (blocker) =>
            [
              "PAPER_SHORT_RESEARCH_DISABLED_V1",
            ].includes(blocker)
        )
      : [];

  const finalBlockers =
    fastIntradayPaperAllow
      ? uniqueBlockers.filter(
          (blocker) =>
            !fastIntradayBypassedBlockers.includes(
              blocker
            )
        )
      : uniqueBlockers;

  const finalWarnings = [
    ...uniqueWarnings,

    ...fastIntradayBypassedBlockers.map(
      (blocker) =>
        `BYPASSED_${blocker}`
    ),
  ];

  if (
    fastIntradayBypassedBlockers.length
  ) {
    reasonCodes.push(
      "FAST_INTRADAY_STANDARD_BLOCKERS_BYPASSED"
    );
  }

  const watchFast =
    allowed !== true &&
    fastPaperWatchCandidate === true &&
    lifecyclePaperCandidate === true &&
    reactionActive === true &&
    direction === "LONG" &&
    participationHardBlocked !== true &&
    
    !uniqueBlockers.includes(
      "PAPER_DIRECTION_MISSING"
    ) &&
    !uniqueBlockers.includes(
      "PAPER_SHORT_RESEARCH_DISABLED_V1"
    );

  const shortReactionState =
    String(
      paperReaction?.state ||
        paperReaction?.fastReactionState ||
        ""
    ).toUpperCase();

  const shortReactionDirection =
    String(
      paperReaction?.direction || ""
    ).toUpperCase();

  const engine3ShortRejection =
    shortReactionDirection === "SHORT" &&
    (
      shortReactionState.includes(
        "BREAKOUT_FAILING"
      ) ||
      shortReactionState.includes(
        "REJECTING"
      ) ||
      shortReactionState.includes(
        "LOST"
      ) ||
      shortReactionState.includes(
        "FAILED_RECLAIM"
      )
    );

  const shortResearchWatch =
    strategy1NeutralObservation !== true &&
    allowed !== true &&
    engine26ShortWatchOnly === true &&
    engine26DoNotChaseLong === true &&
    engine26ShortResearchOnly === true &&
    engine3ShortRejection === true &&
    participationHardBlocked !== true &&
    !uniqueBlockers.includes(
      "ENGINE4_PAPER_PARTICIPATION_HARD_BLOCKED"
    );

  const structuralFastWatch =
    strategy1NeutralObservation !== true &&
    allowed !== true &&
    shortResearchWatch !== true &&
    engine26ShortWatchOnly === true &&
    engine26DoNotChaseLong === true &&
    engine26ShortResearchOnly === true;

  if (shortResearchWatch) {
    reasonCodes.push(
      "ENGINE6_SHORT_RESEARCH_WATCH"
    );

    reasonCodes.push(
      "ENGINE26_SHORT_WATCH_ONLY"
    );

    reasonCodes.push(
      "ENGINE26_DO_NOT_CHASE_LONG"
    );

    reasonCodes.push(
      "ENGINE26_SHORT_RESEARCH_ONLY"
    );

    reasonCodes.push(
      "ENGINE3_SHORT_REJECTION_OR_FAILED_ACCEPTANCE"
    );

    reasonCodes.push(
      "SHORT_RESEARCH_ONLY_NO_PAPER_ALLOW"
    );    
  }

  if (structuralFastWatch) {
    reasonCodes.push(
      "ENGINE6_STRUCTURAL_FAST_WATCH"
    );

    reasonCodes.push(
      "ENGINE26_SHORT_WATCH_ONLY"
    );

    reasonCodes.push(
      "ENGINE26_DO_NOT_CHASE_LONG"
    );

    reasonCodes.push(
      "ENGINE26_SHORT_RESEARCH_ONLY"
    );

    reasonCodes.push(
      "ENGINE26_C_DOWN_WATCH"
    );

    reasonCodes.push(
      "WATCH_ONLY_NO_PAPER_ALLOW"
    );

    reasonCodes.push(
      "NO_TICKET"
    );

    reasonCodes.push(
      "NO_EXECUTION"
    );
  }

  const decision =
    fastIntradayPaperAllow
      ? "FAST_INTRADAY_PAPER_ALLOW"
      : allowed
      ? "PAPER_ALLOW"
      : strategy1NeutralObservation
      ? "STRATEGY1_OBSERVATION_WAIT"
      : shortResearchWatch
      ? "PAPER_SHORT_RESEARCH_WATCH"
      : structuralFastWatch
      ? "STRUCTURAL_FAST_WATCH"
      : watchFast
      ? "PAPER_WATCH_FAST"
      : "PAPER_STAND_DOWN";

  const fastLaneEngine15Artifacts =
    filterEngine15ArtifactsForFastLane({
      laneId: permissionLaneId,
      blockers: finalBlockers,
      warnings: finalWarnings,
      reasonCodes,
    });

  return {
    active: true,
    mode: "PAPER_ONLY",
    laneId:
      permissionLaneId || null,

    decision,
    allowed,

    permissionState:
      fastIntradayPaperAllow === true
        ? "FAST_INTRADAY_PAPER_ALLOW"
        : strategy1Phase4Contract?.permissionState ||
          decision,

    paperAllowed:
      allowed === true,

    planningAllowed:
      allowed === true,
    
    ticketAllowed:
      false,

    strategy1Phase4Contract,

    midlineTrigger:
      strategy1Phase4Contract?.midlineTrigger ||
      null,

    intradayPaperLane:
      fastIntradayPaperAllow === true,

    engine15Bypassed:
      engine15FastLaneExcluded === true,

    engine15FastLaneExcluded:
      engine15FastLaneExcluded === true,

    authority:
      engine15FastLaneExcluded === true
        ? "Engine 6 Fast Lane"
        : "Engine 15",

    authoritySource:
      engine15FastLaneExcluded === true
        ? "ENGINE6_FAST_LANE_PERMISSION_AUTHORITY"
        : "ENGINE15_HIGHER_DEGREE_READINESS_AUTHORITY",

    engine15SuppressedArtifacts: {
      blockers:
        fastLaneEngine15Artifacts.removedBlockers,
      warnings:
        fastLaneEngine15Artifacts.removedWarnings,
      reasonCodes:
        fastLaneEngine15Artifacts.removedReasonCodes,
    },
    standardPaperAllow:
      standardPaperAllow === true,

    fastIntradayPaperAllow:
      fastIntradayPaperAllow === true,

    realExecutionAllowed: false,
    executable: false,
    brokerExecutionAllowed: false,
    schwabExecutionAllowed: false,

    paperOnlySafety: {
      active: true,
      planningOnly: true,
      realExecutionAllowed: false,
      executable: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
      engine8ExecutionAuthorityRequired: true,
    },

    requiresEngine8Paper: true,
    requiresEngine10Journal: true,

    symbol,
    strategyId,

    setupFamily:
      "IMBALANCE_TO_IMBALANCE_SCALP",

    setupType:
      strategy1Phase4Contract?.identity?.setupClass ||
      engine26LocationCandidate?.setupType ||
      engine26LocationCandidate?.setupClass ||
      setupType,

    setupClass:
      strategy1Phase4Contract?.identity?.setupClass ||
      engine26LocationCandidate?.setupClass ||
      null,

    identitySetupKey:
      strategy1Phase4Contract?.identity?.identitySetupKey ||
      engine26LocationCandidate?.identitySetupKey ||
      null,

    candidateIdentityVersion:
      strategy1Phase4Contract?.identity?.candidateIdentityVersion ||
      engine26LocationCandidate?.candidateIdentityVersion ||
      null,

    direction:
      strategy1NeutralObservation === true
        ? "NEUTRAL"
        : direction,
    watchBiasDirection:
      shortResearchWatch === true ||
      structuralFastWatch === true
        ? "SHORT"
        : null,

    structuralWatchDirection:
      structuralFastWatch === true
        ? "SHORT"
        : null,

    shortResearchWatchDirection:
      shortResearchWatch === true
        ? "SHORT"
        : null,
    directionDiagnostics: {
      rawEngine3Direction:
        paperReaction?.direction ||
        paperReaction?.tradeDirectionBias ||
        null,

      rawEngine4Direction:
        paperParticipation?.intendedDirection ||
        paperParticipation?.direction ||
        null,

      rawEngine26Direction:
        engine26LocationCandidate?.direction ||
        engine26ImbalanceWatch?.preferredDirection ||
        engine26ImbalanceWatch
          ?.structuralPlaybook
          ?.direction ||
        null,

       normalizedEngine3Direction:
         engine3Direction,

       normalizedEngine4Direction:
         engine4Direction,

       normalizedEngine26Direction:
         engine26Direction,

       engine22StructuralDirection,

       engine22DirectionDiagnosticOnly:
         true,

       engine22DirectionUsedForPermission:
         false,
     },
    

     directionState:
       engine26LocationCandidate?.directionState ||
       strategy1Phase4Contract?.identity?.directionState ||
       null,

      strategy1NeutralObservation:
        strategy1NeutralObservation === true,

    targetPoints:
      Number.isFinite(targetPoints)
        ? targetPoints
        : 10,

    exitModel: "THREE_BLOCKS",

    grade,

    source:
      "ENGINE6_PAPER_PERMISSION",

    paperParticipationSource,
    fastPaperWatchCandidate,
    fastParticipationWaiting,

    authorizedEngine3Input:
      usingAuthorizedReaction,

    authorizedEngine3State:
      authorizedReactionState || null,

    authorizedEngine4Input:
      explicitAuthorizedParticipation != null,

    authorizedEngine4Status:
      authorizedParticipationStatus || null,

    engine3PaperReactionActive:
      reactionActive,

    engine3Strategy1QualificationExplicitlyPublished:
      engine3Qualification.explicitlyPublished,

    engine3Strategy1QualifiedForEngine6:
      engine3Qualification.qualified,

    engine3Strategy1QualificationSource:
      engine3Qualification.source,

    engine3ReactionConfirmedDiagnostic:
      reactionConfirmed,

    engine3PaperReactionAllowed:
      reactionAllowed,

    engine4PaperParticipationActive:
      participationActive,

    engine4PaperParticipationAllowed:
      participationAllowed,

    engine4PaperParticipationHardBlocked:
      participationHardBlocked,

    engine15PaperReadinessActive:
      engine15FastLaneExcluded
        ? false
        : readinessActive,

    engine15PaperReadinessAllowed:
      engine15FastLaneExcluded
        ? false
        : readinessAllowed,

    paperShortResearchEnabled:
      paperShortResearchEnabled ||
      shortResearchWatch === true ||
      structuralFastWatch === true ||
      (
        fastIntradayPaperAllow === true &&
        direction === "SHORT"
      ),

    paperShortAllowed:
      fastIntradayPaperAllow === true &&
      direction === "SHORT",

    paperLongAllowed:
      fastIntradayPaperAllow === true &&
      direction === "LONG",

    structuralWatchOnly:
      structuralFastWatch === true,

    fastWatch:
      structuralFastWatch === true ||
      watchFast === true,

    shortResearchOnly:
      shortResearchWatch === true ||
      structuralFastWatch === true,

    shortResearchWatch:
      shortResearchWatch === true,

    engine26ShortWatchOnly,
    engine26DoNotChaseLong,
    engine26ShortResearchOnly,

    candidateId:
      paperReaction?.candidateId ??
      paperParticipation?.candidateId ??
      null,

    zoneId:
      paperReaction?.zoneId ??
      paperParticipation?.zoneId ??
      null,

    duplicateCheckRequired: true,

    blockers:
      fastLaneEngine15Artifacts.blockers,

    warnings: [
      ...new Set(
        fastLaneEngine15Artifacts.warnings.filter(Boolean)
      ),
    ],

    reasonCodes: [
      ...new Set(
        fastLaneEngine15Artifacts.reasonCodes.filter(Boolean)
      ),
    ],
  };
}
function buildFinalPermissionFromEngine15({
  symbol,
  strategyId,
  tf,
  preliminaryPermission,
  engine15Decision,
  marketRegime,
  zoneContext,
  engine5Analytics,
  engine25Context,
  engine22WaveStrategy,
  confluence,
  engine26ImbalanceWatch = null,
  engine26LocationCandidate = null,
  engine3AuthorizedReaction = null,
  engine4AuthorizedParticipation = null,
}) {
  const preliminary =
    preliminaryPermission && typeof preliminaryPermission === "object"
      ? preliminaryPermission
      : {
          permission: "UNKNOWN",
          sizeMultiplier: null,
          reasonCodes: [],
        };

const readiness = String(engine15Decision?.readinessLabel || "").toUpperCase();
const action = String(engine15Decision?.action || "").toUpperCase();
const strategyType = String(engine15Decision?.strategyType || "NONE").toUpperCase();
const engine15Direction =
  String(
    engine15Decision?.direction ||
    "NONE"
  ).toUpperCase();

const currentLifecycleState =
  engine22WaveStrategy?.currentLifecycleState ||
  engine15Decision?.engine22CurrentLifecycleState ||
  engine15Decision?.currentLifecycleState ||
  null;

const isPossibleW5UpCompletePullbackWatch =
  currentLifecycleState?.key === "POSSIBLE_W5_UP_COMPLETE_PULLBACK_WATCH" ||
  strategyType === "POSSIBLE_W5_UP_COMPLETE_PULLBACK_WATCH";

const setupEligible =
  isPossibleW5UpCompletePullbackWatch
    ? false
    : (
        engine15Decision?.freshEntryNow === true ||
        ["READY", "CONFIRMED", "TRIGGERED"].includes(readiness) ||
        ["ENTER_OK", "REDUCE_OK"].includes(action)
      );

const engine25ModifierPreview = buildEngine25ModifierPreview(engine25Context);
const engine6PaperPermissionBuilt =
  buildEngine6PaperPermission({
    symbol,
    strategyId,
    confluence,
    engine15Decision,
    engine22WaveStrategy,
    engine25Context,
    engine26ImbalanceWatch,
    engine26LocationCandidate,
    engine3AuthorizedReaction,
    engine4AuthorizedParticipation,
  });
// Engine 3 v7 LIVE switch (ENGINE3_V7_LIVE_ENABLED, default OFF). OFF = the
// permission above, unchanged. ON = the v7 live gate decides (fail closed when
// the gate is missing); v5 and the old Engine 4 fast lane cannot approve.
const engine6PaperPermission =
  selectEngine6PaperPermission({
    env: process.env,
    built: engine6PaperPermissionBuilt,
    confluence,
    engine26LocationCandidate,
  });

const engine6FastLaneActive =
  engine6PaperPermission
    ?.engine15FastLaneExcluded === true;
  

  const baseReasonCodes = Array.isArray(preliminary.reasonCodes)
    ? preliminary.reasonCodes
    : [];

  const engine15ReasonCodes = Array.isArray(engine15Decision?.reasonCodes)
    ? engine15Decision.reasonCodes
    : [];

  const blockers = Array.isArray(engine15Decision?.blockers)
    ? engine15Decision.blockers
    : [];

  const needs = Array.isArray(engine15Decision?.needs)
    ? engine15Decision.needs
    : [];

  const final = {
    ...preliminary,
    engine: "engine6.finalFromEngine15.v1",
    symbol,
    tf,

    engine15Authority:
      engine6PaperPermission?.engine15FastLaneExcluded === true
        ? false
        : true,

    engine6Authority:
      engine6PaperPermission?.engine15FastLaneExcluded === true
        ? true
        : false,

    engine5Authority: false,

    authority:
      engine6PaperPermission?.engine15FastLaneExcluded === true
        ? "Engine 6 Fast Lane"
        : "Engine 15",

     authoritySource:
       engine6PaperPermission?.engine15FastLaneExcluded === true
         ? "ENGINE6_FAST_LANE_PERMISSION_AUTHORITY"
         : "ENGINE15_HIGHER_DEGREE_READINESS_AUTHORITY",

    strategyType,
    direction:
      engine6PaperPermission
        ?.engine15FastLaneExcluded === true
        ? (
            engine6PaperPermission?.direction ||
            "NONE"
           )
         : engine15Direction,
    readinessLabel: readiness || "UNKNOWN",
    action: action || "UNKNOWN",
    executionBias: engine15Decision?.executionBias || null,

    executable: false,
    watchOnly: false,
    setupEligible,
    engine25ModifierPreview,
    paper: engine6PaperPermission,
    engine22CurrentLifecycleState: currentLifecycleState,

    engine15Decision: {
      strategyType,
      direction: engine15Direction,
      action,
      readinessLabel: readiness,
      executionBias: engine15Decision?.executionBias || null,
      qualityGatePassed: engine15Decision?.qualityGatePassed === true,
      momentumGatePassed: engine15Decision?.momentumGatePassed === true,
      permissionGatePassed: engine15Decision?.permissionGatePassed === true,
      freshEntryNow: engine15Decision?.freshEntryNow === true,
      qualityScore: engine15Decision?.qualityScore ?? null,
      qualityGrade: engine15Decision?.qualityGrade ?? null,
      qualityBand: engine15Decision?.qualityBand ?? null,
      summary: engine15Decision?.summary || null,
      blockers,
      needs,
      reasonCodes: engine15ReasonCodes,
    },

    marketRegime: marketRegime || null,
    zoneContext: zoneContext
      ? {
          zoneType: zoneContext.zoneType || null,
          withinZone: zoneContext.withinZone === true,
          nearAllowedZone: zoneContext.nearAllowedZone === true,
          locationState: zoneContext.locationState || null,
        }
      : null,

    engine25Context: engine25Context
      ? {
          ok: engine25Context.ok === true,
          engine: engine25Context.engine ?? null,
          source: engine25Context.source || null,
          canonicalSource: engine25Context.canonicalSource ?? null,
          canonicalContext: engine25Context.canonicalContext === true,

          score: engine25Context.score ?? null,
          regime: engine25Context.regime ?? null,
          label: engine25Context.label ?? null,
          permission: engine25Context.permission ?? null,
          sizeMultiplier: engine25Context.sizeMultiplier ?? null,

          modelDate: engine25Context.modelDate ?? null,
          updatedAt: engine25Context.updatedAt ?? null,
          freshnessStatus: engine25Context.freshnessStatus ?? null,

          hardBlock: engine25Context.hardBlock === true,
          noBlindLongs: engine25Context.noBlindLongs === true,
          noBlindShorts: engine25Context.noBlindShorts !== false,
          requireReclaim: engine25Context.requireReclaim === true,
          requiredSetupQuality: engine25Context.requiredSetupQuality ?? null,

          flags: engine25Context.flags ?? null,
          quality: engine25Context.quality ?? null,
          esPermission: engine25Context.esPermission ?? null,

          warnings: Array.isArray(engine25Context.warnings)
            ? engine25Context.warnings
            : [],
          reasonCodes: Array.isArray(engine25Context.reasonCodes)
            ? engine25Context.reasonCodes
            : [],

          summary: engine25Context.summary || null,
        }
      : null,

    engine5Analytics: engine5Analytics
      ? {
          score: engine5Analytics.score ?? null,
          label: engine5Analytics.label ?? null,
          analyticsOnly: true,
          blockingAuthority: false,
        }
      : null,
  };

/*
 * Strategy 1 Fast Lane:
 * Engine 6 is final authority.
 * Engine 15 remains contextual only.
 *
 * Top-level permission vocabulary remains:
 * ALLOW / REDUCE / STAND_DOWN / UNKNOWN.
 */
if (engine6FastLaneActive) {
  const preliminaryPermissionValue =
    String(
      preliminary?.permission ||
      "UNKNOWN"
    ).toUpperCase();

  const topLevelPermission =
    engine6PaperPermission?.allowed === true
      ? (
          preliminaryPermissionValue ===
          "ALLOW"
            ? "ALLOW"
            : preliminaryPermissionValue ===
              "REDUCE"
            ? "REDUCE"
            : preliminaryPermissionValue ===
              "STAND_DOWN"
            ? "STAND_DOWN"
            : "REDUCE"
        )
      : "STAND_DOWN";

  return {
    ...final,

    permission:
      topLevelPermission,

    sizeMultiplier:
      engine6PaperPermission?.allowed === true
        ? Number(
            preliminary?.sizeMultiplier ??
            0.5
          )
        : 0,

    executable: false,

    realExecutionAllowed: false,
    brokerExecutionAllowed: false,
    schwabExecutionAllowed: false,

    watchOnly:
      engine6PaperPermission?.allowed !== true,

    setupEligible:
      engine6PaperPermission?.allowed === true,

    direction:
      engine6PaperPermission?.direction ||
      "NONE",

    authority:
      "Engine 6 Fast Lane",

    authoritySource:
      "ENGINE6_FAST_LANE_PERMISSION_AUTHORITY",

    engine15Authority: false,
    engine6Authority: true,

    paper:
      engine6PaperPermission,

    reasonCodes: [
      "ENGINE6_FAST_LANE_PERMISSION_AUTHORITY",
      "ENGINE15_CONTEXT_ONLY_FOR_STRATEGY1",
      "NO_REAL_EXECUTION",
      "NO_BROKER_EXECUTION",

      ...(Array.isArray(
        engine6PaperPermission?.reasonCodes
      )
        ? engine6PaperPermission.reasonCodes
        : []),

      ...baseReasonCodes,
    ],
  };
}

  if (isPossibleW5UpCompletePullbackWatch) {
    return {
      ...final,
      permission:
        preliminary.permission === "STAND_DOWN"
          ? "STAND_DOWN"
          : "REDUCE",
      sizeMultiplier:
        preliminary.permission === "STAND_DOWN"
          ? 0
          : Number(preliminary.sizeMultiplier ?? 0.5),
      executable: false,
      watchOnly: true,
      setupEligible: false,
      direction: "NONE",
      reasonCodes: [
        "ENGINE6_POSSIBLE_W5_UP_COMPLETE_WATCH_ONLY",
        currentLifecycleState ? "ENGINE22_CURRENT_LIFECYCLE_STATE_CONSUMED" : null,
        "ENGINE22_POSSIBLE_W5_UP_COMPLETE",
        "ENGINE15_WATCH_ONLY",
        "POSSIBLE_W5_UP_COMPLETE_WAITING_FOR_PULLBACK_REACTION",
        "WAIT_FOR_POST_W5_PULLBACK_REACTION",
        "ENGINE3_REACTION_REQUIRED",
        "ENGINE4_PARTICIPATION_REQUIRED",
        "NO_CHASE",
        "NO_EXECUTION",
        "DIRECTION_NONE",
        ...baseReasonCodes,
      ].filter(Boolean),
      engine22CurrentLifecycleState: currentLifecycleState,
    };
  }

  if (readiness === "BLOCKED" || readiness === "NO_SETUP" || action === "BLOCKED") {
    return {
      ...final,
      permission: "STAND_DOWN",
      sizeMultiplier: 0,
      executable: false,
      watchOnly: false,
      reasonCodes: [
        "ENGINE15_NOT_TRADABLE",
        readiness ? `ENGINE15_${readiness}` : null,
        ...baseReasonCodes,
      ].filter(Boolean),
    };
  }

  if (readiness === "WATCH" || action === "WATCH") {
    return {
      ...final,
      permission: preliminary.permission === "STAND_DOWN" ? "STAND_DOWN" : "REDUCE",
      sizeMultiplier:
        preliminary.permission === "STAND_DOWN"
          ? 0
          : Number(preliminary.sizeMultiplier ?? 0.5),
      executable: false,
      watchOnly: true,
      reasonCodes: [
        "ENGINE15_WATCH_ONLY",
        strategyType ? `${strategyType}_WATCH` : null,
        "WAITING_FOR_CONFIRMATION",
        ...baseReasonCodes,
      ].filter(Boolean),
    };
  }

  const readyLike =
    readiness === "READY" ||
    readiness === "CONFIRMED" ||
    readiness === "TRIGGERED" ||
    action === "ENTER_OK" ||
    action === "REDUCE_OK";

  if (readyLike) {
    return {
      ...final,
      permission: preliminary.permission === "STAND_DOWN" ? "STAND_DOWN" : preliminary.permission || "REDUCE",
      sizeMultiplier:
        preliminary.permission === "STAND_DOWN"
          ? 0
          : Number(preliminary.sizeMultiplier ?? 0.5),
      executable: preliminary.permission !== "STAND_DOWN",
      watchOnly: false,
      reasonCodes: [
        "ENGINE15_READY_CONFIRMED",
        ...baseReasonCodes,
      ].filter(Boolean),
    };
  }

  return {
    ...final,
    permission: "REDUCE",
    sizeMultiplier: Number(preliminary.sizeMultiplier ?? 0.5),
    executable: false,
    watchOnly: true,
    reasonCodes: [
      "ENGINE15_UNCLEAR_DEFAULT_WATCH_ONLY",
      readiness ? `ENGINE15_${readiness}` : null,
      ...baseReasonCodes,
    ].filter(Boolean),
  };
}

function buildEngine5TimingContext({
  confluence,
  engine15Decision,
  engine22WaveStrategy,
  engine23Interpretation,
}) {
  const score = Number(confluence?.scores?.total ?? 0);
  const reactionScore = Number(confluence?.scores?.engine3 ?? 0);
  const volumeScore = Number(confluence?.scores?.engine4 ?? 0);

  const readiness = String(engine15Decision?.readinessLabel || "").toUpperCase();
  const action = String(engine15Decision?.action || "").toUpperCase();

  const chaseAllowed = engine23Interpretation?.chaseAllowed;
  const preferredEntry = String(engine23Interpretation?.preferredEntry || "").toUpperCase();
  const environment = String(engine23Interpretation?.environment || "").toUpperCase();
  const state = String(engine23Interpretation?.state || "").toUpperCase();

  const waveState = String(engine22WaveStrategy?.state || "").toUpperCase();
  const tradeDecisionAction = String(
    engine22WaveStrategy?.tradeDecision?.action ||
    engine22WaveStrategy?.tradeDecision?.decision ||
    ""
  ).toUpperCase();

  const reasonCodes = [];

  const strongIngredients =
    score >= 70 ||
    (reactionScore >= 10 && volumeScore >= 10);

  const extensionContext =
    environment.includes("EXTENSION") ||
    state.includes("EXTENSION") ||
    waveState.includes("EXTENSION");

  const noChaseContext =
    chaseAllowed === false ||
    preferredEntry.includes("NO_CHASE") ||
    preferredEntry.includes("WAIT") ||
    tradeDecisionAction.includes("WAIT");

  let entryTiming = "UNKNOWN";
  let moveAlreadyHappened = false;
  let chaseRisk = "UNKNOWN";
  let suggestedAction = "WAIT_FOR_MORE_DATA";

  if (extensionContext && noChaseContext) {
    entryTiming = "POST_EXTENSION";
    moveAlreadyHappened = true;
    chaseRisk = "HIGH";
    suggestedAction = "WAIT_FOR_PULLBACK_OR_RECLAIM";
    reasonCodes.push("EXTENSION_ALREADY_TAGGED");
    reasonCodes.push("NO_CHASE_CONTEXT");
  } else if (strongIngredients && readiness === "READY" && action === "WATCH") {
    entryTiming = "LATE_CHASE";
    moveAlreadyHappened = true;
    chaseRisk = "MODERATE_HIGH";
    suggestedAction = "WAIT_FOR_CONTROLLED_PULLBACK";
    reasonCodes.push("STRONG_INGREDIENTS_BUT_ACTION_WATCH");
  } else if (strongIngredients && (readiness === "READY" || action === "ENTER_OK")) {
    entryTiming = "TRIGGERING";
    moveAlreadyHappened = false;
    chaseRisk = "MODERATE";
    suggestedAction = "WATCH_FOR_VALID_TRIGGER";
    reasonCodes.push("STRONG_INGREDIENTS_READY_CONTEXT");
  } else if (score >= 50) {
    entryTiming = "CONFIRMED_MOVE";
    moveAlreadyHappened = true;
    chaseRisk = "MODERATE";
    suggestedAction = "WAIT_FOR_CONFIRMATION_OR_PULLBACK";
    reasonCodes.push("MODERATE_CONFLUENCE_CONFIRMED_MOVE");
  } else {
    entryTiming = "PRE_TRIGGER";
    moveAlreadyHappened = false;
    chaseRisk = "LOW_TO_MODERATE";
    suggestedAction = "WAIT_FOR_SETUP_TO_BUILD";
    reasonCodes.push("LOW_CONFLUENCE_PRE_TRIGGER");
  }

  return {
    ok: true,
    engine: "engine5.timingContext.v1",
    entryTiming,
    moveAlreadyHappened,
    chaseRisk,
    suggestedAction,
    score,
    reactionScore,
    volumeScore,
    readiness,
    action,
    extensionContext,
    noChaseContext,
    reasonCodes,
  };
}

function buildZoneContext(engine1ContextJson, confluenceLocation = null) {
  if (!engine1ContextJson || typeof engine1ContextJson !== "object") return null;

  const { zoneType, withinZone } = computeZoneTelemetryFromCtx(engine1ContextJson);

  return {
    meta: engine1ContextJson.meta || null,
    active: engine1ContextJson.active || null,
    nearest: engine1ContextJson.nearest || null,
    zoneType,
    withinZone,
    locationState: confluenceLocation?.state || null,
    nearAllowedZone: confluenceLocation?.nearAllowedZone === true,
    flags: engine1ContextJson.flags || null,
    render: {
      negotiated: Array.isArray(engine1ContextJson?.render?.negotiated)
        ? engine1ContextJson.render.negotiated
        : [],
      institutional: Array.isArray(engine1ContextJson?.render?.institutional)
        ? engine1ContextJson.render.institutional
        : [],
      shelves: Array.isArray(engine1ContextJson?.render?.shelves)
        ? engine1ContextJson.render.shelves
        : [],
    },
  };
}

/* -----------------------------
   Confluence route-equivalent helpers
------------------------------*/
function containsPrice(z, price) {
  if (!z || !Number.isFinite(price)) return false;
  const lo = Number(z.lo);
  const hi = Number(z.hi);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return false;
  return lo <= price && price <= hi;
}

function pickActiveExecutionZone(engine1Context, price) {
  const activeNegotiated = engine1Context?.active?.negotiated ?? null;
  const activeShelf = engine1Context?.active?.shelf ?? null;
  const activeInstitutional = engine1Context?.active?.institutional ?? null;

  const candidate = activeNegotiated || activeShelf || activeInstitutional || null;

  if (candidate && containsPrice(candidate, price)) return candidate;
  return null;
}

function modeFromStrategyId(strategyId) {
  const s = String(strategyId || "").toLowerCase();
  if (s.includes("intraday_scalp")) return "scalp";
  if (s.includes("minor_swing")) return "swing";
  if (s.includes("intermediate_long")) return "long";
  return "swing";
}

function volumeStateFromEngine4(engine4, zoneRef) {
  if (!zoneRef) return "NO_ACTIVE_ZONE";
  if (!engine4 || !engine4.flags) return "NO_SIGNAL";

  const f = engine4.flags;

  if (f.liquidityTrap) return "TRAP_SUSPECTED";
  if (engine4.volumeConfirmed && f.initiativeMoveConfirmed) return "INITIATIVE";
  if (f.absorptionDetected) return "ABSORPTION";
  if (f.distributionDetected) return "DISTRIBUTION";
  if (f.volumeDivergence) return "DIVERGENCE";
  if (f.pullbackContraction) return "PULLBACK_CONTRACTION";
  if (f.reversalExpansion) return "REVERSAL_EXPANSION";
  return "NEGOTIATING";
}

function keepAliveNoZone(out) {
  const rcs = Array.isArray(out?.reasonCodes) ? out.reasonCodes : [];
  const noZoneOnly =
    out?.invalid === true &&
    rcs.length === 1 &&
    rcs[0] === "NO_ZONE_NO_TRADE";

  if (noZoneOnly) {
    out.invalid = false;
    out.tradeReady = false;
    out.flags = out.flags || {};
    out.flags.tradeReady = false;
    out.flags.withinZone = false;
    out.reasonCodes = ["NOT_IN_ZONE_WAITING_FOR_SETUP"];

    out.scores = out.scores || {};
    out.scores.engine1 = 0;
    out.scores.engine2 = 0;
    out.scores.engine3 = 0;
    out.scores.engine4 = 0;
    out.scores.compression = 0;
    out.scores.total = 0;
    out.scores.label = "IGNORE";
  }

  return out;
}

/* -----------------------------
   Near allowed-zone display patch
------------------------------*/
const NEAR_ALLOWED_ZONE_WINDOW_PTS = 1.5;

function distToZone(price, z) {
  const p = toNum(price);
  const lo = toNum(z?.lo);
  const hi = toNum(z?.hi);
  if (p == null || lo == null || hi == null) return null;

  const a = Math.min(lo, hi);
  const b = Math.max(lo, hi);

  if (p >= a && p <= b) return 0;
  return p < a ? a - p : p - b;
}

function nearestAllowedZone({ price, negotiated = [], institutional = [] }) {
  let best = null;

  const scan = (arr, zoneType) => {
    const list = Array.isArray(arr) ? arr : [];
    for (const z of list) {
      const d = distToZone(price, z);
      if (d == null) continue;
      if (!best || d < best.distancePts) {
        best = {
          zoneType,
          id: z?.id ?? null,
          lo: z?.lo ?? null,
          hi: z?.hi ?? null,
          mid: z?.mid ?? null,
          strength: z?.strength ?? null,
          distancePts: d,
        };
      }
    }
  };

  scan(negotiated, "NEGOTIATED");
  scan(institutional, "INSTITUTIONAL");

  return best;
}

function applyNearAllowedZoneDisplay({ confluence, ctx }) {
  if (!confluence || typeof confluence !== "object") return confluence;

  const price =
    toNum(confluence?.price) ??
    toNum(ctx?.meta?.current_price) ??
    toNum(ctx?.meta?.currentPrice);

  if (price == null) return confluence;

  const loc = confluence.location || {};
  const state = String(loc.state || "");

  if (state !== "NOT_IN_ZONE") return confluence;

  const negotiated = ctx?.render?.negotiated || [];
  const institutional = ctx?.render?.institutional || [];

  const nearest = nearestAllowedZone({ price, negotiated, institutional });

  if (!nearest || !Number.isFinite(nearest.distancePts)) return confluence;

  const near =
    nearest.distancePts > 0 &&
    nearest.distancePts <= NEAR_ALLOWED_ZONE_WINDOW_PTS;

  if (!near) {
    return {
      ...confluence,
      location: {
        ...loc,
        nearAllowedZone: false,
        nearestAllowed: {
          zoneType: nearest.zoneType,
          zoneId: nearest.id,
          lo: nearest.lo,
          hi: nearest.hi,
          distancePts: Number(nearest.distancePts.toFixed(2)),
        },
      },
    };
  }

  return {
    ...confluence,
    location: {
      ...loc,
      state: "NEAR_ALLOWED_ZONE",
      zoneType: nearest.zoneType,
      zoneId: nearest.id,
      nearAllowedZone: true,
      nearestAllowed: {
        zoneType: nearest.zoneType,
        zoneId: nearest.zoneId,
        lo: nearest.lo,
        hi: nearest.hi,
        distancePts: Number(nearest.distancePts.toFixed(2)),
      },
    },
  };
}

/* -----------------------------
   Engine 2 helpers
------------------------------*/
function bucketForStrategyId(strategyId) {
  const id = String(strategyId || "");
  if (id.startsWith("intraday_scalp")) return "intraday_scalp";
  if (id.startsWith("minor_swing")) return "minor_swing";
  if (id.startsWith("intermediate_long")) return "intermediate_long";
  return null;
}

async function fetchFibLevels({ symbol, tf, degree, wave }) {
  const u = new URL(`${CORE_BASE}/api/v1/fib-levels`);
  u.searchParams.set("symbol", symbol);
  u.searchParams.set("tf", tf);
  u.searchParams.set("degree", degree);
  u.searchParams.set("wave", wave);
  const r = await fetchJson(u.toString(), 15000);
  return r?.json || { ok: false };
}

async function fetchLastBarTimeSec({ symbol, tf }) {
  const path = ohlcPathForSymbol(symbol);
  const u = new URL(`${CORE_BASE}${path}`);
  u.searchParams.set("symbol", symbol);
  u.searchParams.set("timeframe", tf);
  u.searchParams.set("limit", "1");

  const r = await fetchJson(u.toString(), 15000);
  const j = r?.json;

  const bar =
    Array.isArray(j) ? j[0] :
    Array.isArray(j?.bars) ? j.bars[0] :
    Array.isArray(j?.data) ? j.data[0] :
    null;

  const t = Number(bar?.time ?? bar?.t ?? bar?.tSec);
  return Number.isFinite(t) ? t : null;
}

async function fetchCurrentPriceForSymbol({ symbol, tf = "10m" }) {
  const path = ohlcPathForSymbol(symbol);
  const u = new URL(`${CORE_BASE}${path}`);
  u.searchParams.set("symbol", symbol);
  u.searchParams.set("timeframe", tf);
  u.searchParams.set("limit", "1");

  const r = await fetchJson(u.toString(), 15000);
  const j = r?.json;

  const bar =
    Array.isArray(j) ? j[0] :
    Array.isArray(j?.bars) ? j.bars[0] :
    Array.isArray(j?.data) ? j.data[0] :
    null;

  const close = Number(bar?.close ?? bar?.c);
  return Number.isFinite(close) ? close : null;
} 
function calcEma(values = [], period = 10) {
  const nums = values
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x));

  if (nums.length < period) return null;

  const k = 2 / (period + 1);

  // Seed EMA with SMA of first period.
  let ema =
    nums.slice(0, period).reduce((sum, x) => sum + x, 0) / period;

  for (let i = period; i < nums.length; i++) {
    ema = nums[i] * k + ema * (1 - k);
  }

  return Number(ema.toFixed(2));
}

function normalizeOhlcBars(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.bars)) return payload.bars;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function barClose(bar) {
  const close = Number(bar?.close ?? bar?.c);
  return Number.isFinite(close) ? close : null;
}

function barTime(bar) {
  const t = Number(bar?.time ?? bar?.t ?? bar?.tSec);
  return Number.isFinite(t) ? t : null;
}

async function buildEma10Posture({
  symbol,
  tf,
  label,
  limit = 120,
  evaluationTimeMs = null,
}) {
  const path = ohlcPathForSymbol(symbol);
  const u = new URL(`${CORE_BASE}${path}`);

  u.searchParams.set("symbol", symbol);
  u.searchParams.set("timeframe", tf);
  u.searchParams.set("limit", String(limit));

  const r = await fetchJson(u.toString(), 15000);
  const bars = normalizeOhlcBars(r?.json);

const completionTruth =
  tf === "10m"
    ? deriveCandleCompletionTruth({
        bars,
        timeframe: tf,
        evaluationTimeMs,
      })
    : null;

const officialBars = completionTruth?.completedBars || bars;

const closes = officialBars
  .map(barClose)
  .filter((x) => Number.isFinite(x));

const lastBar = officialBars.length
  ? officialBars[officialBars.length - 1]
  : null;
  const close = lastBar ? barClose(lastBar) : null;
  const ema10 = calcEma(closes, 10);
  const ema20 = calcEma(closes, 20);

  const distancePts =
    Number.isFinite(close) && Number.isFinite(ema10)
      ? Number((close - ema10).toFixed(2))
      : null;

  const distancePct =
    Number.isFinite(close) && Number.isFinite(ema10) && ema10 !== 0
      ? Number((((close - ema10) / ema10) * 100).toFixed(2))
      : null;

const distanceToEma20 =
  Number.isFinite(close) && Number.isFinite(ema20)
    ? Number((close - ema20).toFixed(2))
    : null;

const distanceToEma20Pct =
  Number.isFinite(close) && Number.isFinite(ema20) && ema20 !== 0
    ? Number((((close - ema20) / ema20) * 100).toFixed(2))
    : null;

const aboveEma20 =
  Number.isFinite(close) && Number.isFinite(ema20)
    ? close > ema20
    : null;
  let state = "UNKNOWN";
  let aboveEma10 = null;

  if (Number.isFinite(close) && Number.isFinite(ema10)) {
    aboveEma10 = close > ema10;
    state = close > ema10 ? "ABOVE_EMA10" : close < ema10 ? "BELOW_EMA10" : "AT_EMA10";
  }

return {
  ok: r?.ok === true && Number.isFinite(close) && Number.isFinite(ema10),
  symbol,
  tf,
  label,
  close: Number.isFinite(close) ? close : null,
  ema10,
  ema20,
  aboveEma10,
  aboveEma20,
  distancePts,
  distancePct,
  distanceToEma20,
  distanceToEma20Pct,
  state,
  lastBarTime: lastBar ? barTime(lastBar) : null,
  barCount: bars.length,
  bars,
  ...(completionTruth
  ? {
      completedBars: completionTruth.completedBars,
      formingBar: completionTruth.formingBar,
      completionUnknownBars: completionTruth.completionUnknownBars,
      completionState: completionTruth.latestBarCompletionState,
      evaluationTimeMs: completionTruth.evaluationTimeMs,
    }
  : {}),
  source: path,
  error:
    r?.ok === true
      ? null
      : r?.text || "EMA10_POSTURE_FETCH_FAILED",
};
}

async function buildEmaPostureBlock(symbol, evaluationTimeMs = null) {
  const [tenMinute, oneHour, fourHour, daily] = await Promise.all([
    buildEma10Posture({
      symbol,
      tf: "10m",
      label: "10m EMA10 Trigger Layer",
      limit: 120,
      evaluationTimeMs,
    }).catch((err) => ({
      ok: false,
      symbol,
      tf: "10m",
      label: "10m EMA10 Trigger Layer",
      state: "UNKNOWN",
      error: String(err?.message || err),
    })),

    buildEma10Posture({
      symbol,
      tf: "1h",
      label: "1H EMA10 Trend Layer",
      limit: 120,
    }).catch((err) => ({
      ok: false,
      symbol,
      tf: "1h",
      label: "1H EMA10 Trend Layer",
      state: "UNKNOWN",
      error: String(err?.message || err),
    })),

    buildEma10Posture({
      symbol,
      tf: "4h",
      label: "4H EMA10 Trend Layer",
      limit: 120,
    }).catch((err) => ({
      ok: false,
      symbol,
      tf: "4h",
      label: "4H EMA10 Trend Layer",
      state: "UNKNOWN",
      error: String(err?.message || err),
    })),

    buildEma10Posture({
      symbol,
      tf: "1d",
      label: "Daily EMA10 Permission Layer",
      limit: 120,
    }).catch((err) => ({
      ok: false,
      symbol,
      tf: "1d",
      label: "Daily EMA10 Permission Layer",
      state: "UNKNOWN",
      error: String(err?.message || err),
    })),
  ]);

  return {
    symbol,
    source: isFuturesSymbol(symbol)
      ? "FUTURES_OHLC_EMA10_POSTURE"
      : "STOCK_OHLC_EMA10_POSTURE",
    tenMinute,
    oneHour,
    fourHour,
    daily,
  };
}

function calcFibScore(payloadW1, payloadW4) {
  const p =
    payloadW1 && payloadW1.ok
      ? payloadW1
      : payloadW4 && payloadW4.ok
        ? payloadW4
        : null;

  if (!p) return { fibScore: 0, invalidated: false, anchorTag: null };

  const invalidated = !!p?.signals?.invalidated;
  const anchorTag = p?.signals?.tag ?? null;

  if (invalidated) return { fibScore: 0, invalidated: true, anchorTag };

  let score = 0;
  if (p?.signals?.inRetraceZone) score += 10;
  if (p?.signals?.near50) score += 10;

  return { fibScore: score, invalidated: false, anchorTag };
}

function isRealMark(m) {
  if (!m || typeof m !== "object") return false;

  const p = Number(m.p);
  const tSec = m.tSec;

  if (!Number.isFinite(p) || p <= 0) return false;
  if (typeof tSec !== "number" || !Number.isFinite(tSec) || tSec <= 0) return false;

  return true;
}

function computeWavePhaseFromMarks(waveMarks, lastBarTimeSec, currentPrice) {
  const order = ["W1", "W2", "W3", "W4", "W5", "A", "B", "C"];
  const marksPresent = [];

  for (const k of order) {
    if (isRealMark(waveMarks?.[k])) marksPresent.push(k);
  }

  if (
    !marksPresent.length ||
    typeof lastBarTimeSec !== "number" ||
    !Number.isFinite(lastBarTimeSec)
  ) {
    return {
      phase: "UNKNOWN",
      confirmedPhase: "UNKNOWN",
      phaseReason: "NO_VALID_MARKS_OR_TIME",
      lastMark: null,
      nextMark: null,
      marksPresent,
    };
  }

  let lastKey = null;
  for (const k of order) {
    const m = waveMarks?.[k];
    if (!isRealMark(m)) continue;
    if (m.tSec <= lastBarTimeSec) lastKey = k;
  }

  if (!lastKey) {
    const nk = marksPresent[0] || null;
    return {
      phase: "PRE_W1",
      confirmedPhase: "PRE_W1",
      phaseReason: "NO_MARK_REACHED_BY_TIME",
      lastMark: null,
      nextMark: nk ? { key: nk, ...waveMarks[nk] } : null,
      marksPresent,
    };
  }

  const lastIdx = order.indexOf(lastKey);
  let nextKey = null;
  for (let i = lastIdx + 1; i < order.length; i++) {
    const k = order[i];
    if (marksPresent.includes(k)) {
      nextKey = k;
      break;
    }
  }

  let phase;

  if (lastKey === "W5") {
    phase = "COMPLETE_W5";

  } else if (lastKey === "W4") {
    const w4Price = Number(waveMarks?.W4?.p);
    const hasCurrentPrice =
      typeof currentPrice === "number" && Number.isFinite(currentPrice);

    if (hasCurrentPrice && Number.isFinite(w4Price) && currentPrice > w4Price) {
      phase = "IN_W5";
    } else {
      phase = "IN_W5";
    }

  } else if (lastKey === "W3") {
    phase = "IN_W4";

  } else if (lastKey === "W2") {
    phase = "IN_W3";

  } else if (lastKey === "W1") {
    phase = "IN_W2";

  } else if (lastKey === "C") {
    phase = "COMPLETE_C";

  } else if (lastKey === "B") {
    const bPrice = Number(waveMarks?.B?.p);
    const hasCurrentPrice =
      typeof currentPrice === "number" && Number.isFinite(currentPrice);

    if (hasCurrentPrice && Number.isFinite(bPrice) && currentPrice > bPrice) {
      phase = "IN_C";
    } else {
      phase = "IN_C";
    }

  } else if (lastKey === "A") {
    phase = "IN_B";

  } else {
    phase = `IN_${lastKey}`;
  }

  let confirmedPhase;

  if (lastKey === "W5") {
    confirmedPhase = "COMPLETE_W5";
  } else if (lastKey === "C") {
    confirmedPhase = "IN_C";
  } else {
    confirmedPhase = `IN_${lastKey}`;
  }

  let phaseReason = "TIME_CONFIRMED_MARK";

  if (lastKey === "W1") {
    phaseReason = "W1_CONFIRMED_WAITING_FOR_W2";

  } else if (lastKey === "W2") {
    phaseReason = "W2_CONFIRMED_WAITING_FOR_W3";

  } else if (lastKey === "W3") {
    phaseReason = "W3_CONFIRMED_WAITING_FOR_W4";

  } else if (lastKey === "W4") {
    const w4Price = Number(waveMarks?.W4?.p);
    const hasCurrentPrice =
      typeof currentPrice === "number" && Number.isFinite(currentPrice);

    if (hasCurrentPrice && Number.isFinite(w4Price) && currentPrice > w4Price) {
      phaseReason = "PRICE_ABOVE_W4";
    } else {
      phaseReason = "W4_CONFIRMED_WAITING_FOR_W5";
    }

  } else if (lastKey === "A") {
    phaseReason = "A_CONFIRMED_WAITING_FOR_B";

  } else if (lastKey === "B") {
    const bPrice = Number(waveMarks?.B?.p);
    const hasCurrentPrice =
      typeof currentPrice === "number" && Number.isFinite(currentPrice);

    if (hasCurrentPrice && Number.isFinite(bPrice) && currentPrice > bPrice) {
      phaseReason = "PRICE_ABOVE_B";
    } else {
      phaseReason = "B_CONFIRMED_WAITING_FOR_C";
    }

  } else if (lastKey === "C") {
    phaseReason = "C_CONFIRMED_COMPLETE";
  }

  return {
    phase,
    confirmedPhase,
    phaseReason,
    lastMark: { key: lastKey, ...waveMarks[lastKey] },
    nextMark: nextKey ? { key: nextKey, ...waveMarks[nextKey] } : null,
    marksPresent,
  };
}

function detectCInternalStructure(waveMarks, phase, currentPrice) {
  if (phase !== "IN_C") return null;

  const markA = waveMarks?.A;
  const markB = waveMarks?.B;

  if (!isRealMark(markA) || !isRealMark(markB)) return null;

  const aPrice = Number(markA.p);
  const bPrice = Number(markB.p);
  const p = Number(currentPrice);

  if (!Number.isFinite(aPrice) || !Number.isFinite(bPrice)) return null;
  if (!Number.isFinite(p)) return "FORMING";

  if (p > aPrice) return "FORMING";

  return "FORMING";
}

// 👇 ADD HERE (LINE ~831)
function detectCExtensionZone(fib, currentPrice) {
  if (!fib || typeof fib !== "object") return "NONE";

  const r50 = Number(fib?.r500);
  const r618 = Number(fib?.r618);
  const p = Number(currentPrice);

  if (!Number.isFinite(p)) return "NONE";

  if (Number.isFinite(r618) && p > r618) return "ABOVE_618";
  if (Number.isFinite(r50) && p > r50) return "ABOVE_50";

  return "NONE";
}

async function buildEngine2Block({ symbol, degree, tf, currentPrice = null }) {
  const [w1, w4, lastBarTimeSec] = await Promise.all([
    fetchFibLevels({ symbol, tf, degree, wave: "W1" }).catch(() => ({ ok: false })),
    fetchFibLevels({ symbol, tf, degree, wave: "W4" }).catch(() => ({ ok: false })),
    fetchLastBarTimeSec({ symbol, tf }).catch(() => null),
  ]);

  const ok = !!(w1?.ok || w4?.ok);

  const { fibScore, invalidated, anchorTag } = calcFibScore(w1, w4);

  const waveMarks =
    (w1?.ok ? w1?.anchors?.waveMarks : null) ||
    (w4?.ok ? w4?.anchors?.waveMarks : null) ||
    null;

  const { phase, confirmedPhase, phaseReason, lastMark, nextMark, marksPresent } = computeWavePhaseFromMarks(
   waveMarks,
   lastBarTimeSec,
   currentPrice
 );
  const fibSource = w1?.ok ? w1?.fib : w4?.ok ? w4?.fib : null;

  const cExtensionZone =
    phase === "IN_C"
      ? detectCExtensionZone(fibSource, currentPrice)
      : "NONE";
  
   const cInternalStructure = detectCInternalStructure(
    waveMarks,
    phase,
    currentPrice
  );
 
  const cShortWatch =
    cInternalStructure === "FORMING" &&
    cExtensionZone === "ABOVE_618"; 

  const wave3Retrace = computeWave3RetraceMap({
    waveMarks,
    currentPrice,
    phase,
  });
  
  const waveMode =
   ["IN_A", "IN_B", "IN_C"].includes(phase) ? "CORRECTIVE" : "IMPULSE";
   
  const isCorrective = waveMode === "CORRECTIVE";
  const isImpulse = waveMode === "IMPULSE";
  const isFinalCorrectionLeg = phase === "IN_C";

  let correctionDirection = null;
  if (waveMode === "CORRECTIVE") {
    correctionDirection = "UP";
  }

  // Engine 2D:
  // Save the W1 anchor payload so W2 -> W3 forward extensions
  // can use W1 low/high projected from W2.
  const w1Payload =
    w1?.ok
      ? {
          ok: true,
          anchors: {
            low: toNum(w1?.anchors?.low),
            high: toNum(w1?.anchors?.high),
            a: toNum(w1?.anchors?.a),
            b: toNum(w1?.anchors?.b),
          },
        }
      : null;

  return {
    degree,
    tf,
    ok,
    waveRequested: w4?.ok ? "W4" : w1?.ok ? "W1" : null,
    fibScore,
    invalidated,
    phase,
    confirmedPhase,
    phaseReason,

    // Engine 2D diagnostic:
    // Shows the latest candle time used by computeWavePhaseFromMarks().
    lastBarTimeSec,

    cExtensionZone,
    lastMark,
    nextMark,
    marksPresent,
    anchorTag: anchorTag ?? null,
    waveMode,
    isCorrective,
    isImpulse,
    isFinalCorrectionLeg,
    correctionDirection,
    cInternalStructure,
    cShortWatch,

    // Existing pullback/retracement map.
    wave3Retrace,

    // Engine 2D:
    // Expose full Elliott marks so forward extension maps can be built
    // after manual LEVEL rows are attached.
    waveMarks,

    // Engine 2D:
    // Expose W1 anchor payload for W2 -> W3 forward extensions.
    w1Payload,
  };
}
    
function getWaveMarkPrice(waveMarks, key) {
  const p = Number(waveMarks?.[key]?.p);
  return Number.isFinite(p) && p > 0 ? p : null;
}

function computeWave3RetraceMap({ waveMarks, currentPrice, phase }) {
  const wave3Start = getWaveMarkPrice(waveMarks, "W2");
  const wave3End = getWaveMarkPrice(waveMarks, "W3");
  const price = Number(currentPrice);

  if (!wave3Start || !wave3End || !Number.isFinite(price)) {
    return {
      active: false,
      source: "MINUTE_W2_TO_W3",
      reason: "MISSING_W2_W3_OR_PRICE",
      wave3Start,
      wave3End,
      currentPrice: Number.isFinite(price) ? Number(price.toFixed(2)) : null,
      levels: null,
      zone: null,
      timeline: {
        label: "Wave 3 retracement map unavailable",
        message: "Missing W2, W3, or current price.",
      },
    };
  }

  const range = wave3End - wave3Start;

  if (!Number.isFinite(range) || range <= 0) {
    return {
      active: false,
      source: "MINUTE_W2_TO_W3",
      reason: "INVALID_WAVE3_RANGE",
      wave3Start,
      wave3End,
      currentPrice: Number(price.toFixed(2)),
      levels: null,
      zone: null,
      timeline: {
        label: "Wave 3 retracement map invalid",
        message: "Wave 3 start/end range is invalid.",
      },
    };
  }

  const levels = {
    r236: wave3End - range * 0.236,
    r382: wave3End - range * 0.382,
    r500: wave3End - range * 0.5,
    r618: wave3End - range * 0.618,
    r786: wave3End - range * 0.786,
  };

  const roundLevels = Object.fromEntries(
    Object.entries(levels).map(([k, v]) => [k, Number(v.toFixed(2))])
  );

  const zone50To618 = {
    lo: Math.min(levels.r500, levels.r618),
    hi: Math.max(levels.r500, levels.r618),
  };

  const inZone50To618 =
    price >= zone50To618.lo &&
    price <= zone50To618.hi;

  const aboveZone =
    price > zone50To618.hi;

  const belowZone =
    price < zone50To618.lo;

  let zoneState = "NOT_IN_ZONE";
  let message = "Price is not yet inside the 0.5–0.618 Wave 3 retracement zone. Wait for price action.";

  if (inZone50To618) {
    zoneState = "IN_50_618_ZONE";
    message = "Price is inside the 0.5–0.618 Wave 3 retracement zone. Watch for Wave A low / B bounce. No trade yet.";
  } else if (aboveZone) {
    zoneState = "ABOVE_50_618_ZONE";
    message = "Price is above the 0.5–0.618 Wave 3 retracement zone. Wave A may still be shallow or still forming.";
  } else if (belowZone) {
    zoneState = "BELOW_50_618_ZONE";
    message = "Price has moved below the 0.5–0.618 Wave 3 retracement zone. Watch deeper W4 support such as 0.786.";
  }

  const active =
    phase === "IN_W4" ||
    phase === "IN_W2";

  return {
    active,
    source: "MINUTE_W2_TO_W3",
    reason: active ? "CORRECTION_PHASE_ACTIVE" : "NOT_IN_W2_W4",
    wave3Start: Number(wave3Start.toFixed(2)),
    wave3End: Number(wave3End.toFixed(2)),
    currentPrice: Number(price.toFixed(2)),
    range: Number(range.toFixed(2)),
    levels: roundLevels,
    zone: {
      name: "WAVE_A_WATCH_ZONE_50_618",
      state: zoneState,
      lo: Number(zone50To618.lo.toFixed(2)),
      hi: Number(zone50To618.hi.toFixed(2)),
      inZone: inZone50To618,
      aboveZone,
      belowZone,
    },
    timeline: {
      label:
        phase === "IN_W4"
          ? "Minute W4 active — watching Wave A pullback zone"
          : phase === "IN_W2"
          ? "Minute W2 active — watching correction pullback zone"
          : "Wave 3 retracement map",
      message,
      nextFocus:
        phase === "IN_W4"
          ? "Wait for A low, B bounce, then W5 trigger structure."
          : phase === "IN_W2"
          ? "Wait for A low, B bounce, then W3 trigger structure."
          : "No correction action needed.",
    },
  };
}

/* -----------------------------
   Engine 2D forward wave extensions
------------------------------*/
function round2(n) {
  const x = Number(n);
  return Number.isFinite(x) ? Number(x.toFixed(2)) : null;
}

function tickSizeForSymbol(sym) {
  const s = String(sym || "").toUpperCase();

  if (["ES", "MES", "NQ", "MNQ", "YM", "MYM", "RTY", "M2K"].includes(s)) {
    return 0.25;
  }

  return null;
}

function roundToTick(price, tick = 0.25) {
  const n = Number(price);
  if (!Number.isFinite(n)) return null;

  return Number((Math.round(n / tick) * tick).toFixed(2));
}

function roundPriceForSymbol(price, sym) {
  const tick = tickSizeForSymbol(sym);

  if (tick) {
    return roundToTick(price, tick);
  }

  return round2(price);
}

function toPriceOrNull(x) {
  if (x === null || x === undefined || x === "") return null;

  const n = Number(x);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function getExtensionZoneBuffer(degree) {
  const d = String(degree || "").toLowerCase();

  if (d === "minute") return 0.5;
  if (d === "minor") return 1.0;
  if (d === "intermediate") return 2.0;
  if (d === "primary") return 3.0;

  return 1.0;
}

function inferExtensionDirection({ start, end, direction = null }) {
  const explicit = String(direction || "").toUpperCase();

  if (explicit === "BEARISH") return "BEARISH";
  if (explicit === "BULLISH") return "BULLISH";

  const s = Number(start);
  const e = Number(end);

  if (Number.isFinite(s) && Number.isFinite(e) && e < s) {
    return "BEARISH";
  }

  return "BULLISH";
}

function inactiveWaveExtension({
  degree,
  tf,
  wave,
  phase,
  confirmedPhase,
  source,
  reason,
}) {
  return {
    active: false,
    source: source || "UNKNOWN",
    degree: degree || null,
    tf: tf || null,
    wave: wave || null,
    phase: phase || "UNKNOWN",
    confirmedPhase: confirmedPhase || "UNKNOWN",
    anchors: {
      start: null,
      end: null,
      projectionBase: null,
      startKey: null,
      endKey: null,
      projectionBaseKey: null,
    },
    levels: {
      e100: null,
      e1168: null,
      e1272: null,
      e1618: null,
      e200: null,
      e2618: null,
    },
    targetZone: {
      name: `${wave || "WAVE"}_EXTENSION_1618_ZONE`,
      level: 1.618,
      price: null,
      lo: null,
      hi: null,
    },
    targetZones: {
      e1618: {
        name: `${wave || "WAVE"}_EXTENSION_1618_ZONE`,
        level: 1.618,
        price: null,
        lo: null,
        hi: null,
      },
      e200: {
        name: `${wave || "WAVE"}_EXTENSION_200_ZONE`,
        level: 2.0,
        price: null,
        lo: null,
        hi: null,
      },
      e2618: {
        name: `${wave || "WAVE"}_EXTENSION_2618_ZONE`,
        level: 2.618,
        price: null,
        lo: null,
        hi: null,
      },
    },
    reason: reason || "INACTIVE",
  };
}

function buildExtensionMap({
  symbol, 
  degree,
  tf,
  wave,
  source,
  phase,
  confirmedPhase,
  start,
  end,
  projectionBase,
  startKey,
  endKey,
  projectionBaseKey,
  direction = null,
  reason = "ACTIVE_EXTENSION",
}) {
  const s = Number(start);
  const e = Number(end);
  const base = Number(projectionBase);

  if (!Number.isFinite(s) || !Number.isFinite(e) || !Number.isFinite(base)) {
    return inactiveWaveExtension({
      degree,
      tf,
      wave,
      phase,
      confirmedPhase,
      source,
      reason: "MISSING_EXTENSION_ANCHORS",
    });
  }

  const range = Math.abs(e - s);

  if (!Number.isFinite(range) || range <= 0) {
    return inactiveWaveExtension({
      degree,
      tf,
      wave,
      phase,
      confirmedPhase,
      source,
      reason: "INVALID_EXTENSION_RANGE",
    });
  }

  const dir = inferExtensionDirection({ start: s, end: e, direction });
  const sign = dir === "BEARISH" ? -1 : 1;

  const calc = (fib) => roundPriceForSymbol(base + sign * range * fib, symbol);
   
  const levels = {
    e100: calc(1.0),
    e1168: calc(1.168),
    e1272: calc(1.272),
    e1618: calc(1.618),
    e200: calc(2.0),
    e2618: calc(2.618),
  };

  const zoneBuffer = getExtensionZoneBuffer(degree);
  const e1618 = levels.e1618;
  const e200 = levels.e200;
  const e2618 = levels.e2618;

  const makeTargetZone = ({ key, level, price }) => {
    const p = Number(price);

    if (!Number.isFinite(p)) {
      return {
        name: `${wave}_EXTENSION_${key}_ZONE`,
        level,
        price: null,
        lo: null,
        hi: null,
      };
    }

    return {
      name: `${wave}_EXTENSION_${key}_ZONE`,
      level,
      price: roundPriceForSymbol(p, symbol),
      lo: roundPriceForSymbol(p - zoneBuffer, symbol),
      hi: roundPriceForSymbol(p + zoneBuffer, symbol),
    };
  };

  const targetZones = {
    e1618: makeTargetZone({
      key: "1618",
      level: 1.618,
      price: e1618,
    }),
    e200: makeTargetZone({
      key: "200",
      level: 2.0,
      price: e200,
    }),
    e2618: makeTargetZone({
      key: "2618",
      level: 2.618,
      price: e2618,
    }),
  };

  return {
    active: true,
    source,
    degree,
    tf,
    wave,
    phase,
    confirmedPhase,
    direction: dir,
    anchors: {
      start: round2(s),
      end: round2(e),
      projectionBase: round2(base),
      startKey: startKey || null,
      endKey: endKey || null,
      projectionBaseKey: projectionBaseKey || null,
    },
    levels,
    // Default targetZone remains 1.618 for backward compatibility.
    targetZone: targetZones.e1618,

    // Engine 2D:
    // Full forward runner target zones for Engine 22.
    targetZones,

    reason,
  };
}

function computeW2ToW3Extension({ symbol, degree, tf, phase, confirmedPhase, waveMarks, w1Payload }) {
  const w1Low =
    toPriceOrNull(w1Payload?.anchors?.low) ??
    toPriceOrNull(w1Payload?.anchors?.a);

  const w1High =
    toPriceOrNull(w1Payload?.anchors?.high) ??
    toPriceOrNull(w1Payload?.anchors?.b);

  const w2 = getWaveMarkPrice(waveMarks, "W2");

  if (w1Low == null || w1High == null || w2 == null) {
    return inactiveWaveExtension({
      degree,
      tf,
      wave: "W3",
      phase,
      confirmedPhase,
      source: "W2_TO_W3",
      reason: "MISSING_W1_OR_W2",
    });
  }

  return buildExtensionMap({
    symbol,
    degree,
    tf,
    wave: "W3",
    source: "W2_TO_W3",
    phase,
    confirmedPhase,
    start: w1Low,
    end: w1High,
    projectionBase: w2,
    startKey: "W1_LOW",
    endKey: "W1_HIGH",
    projectionBaseKey: "W2",
    reason:
      phase === "IN_W3"
        ? "ACTIVE_W3_EXTENSION"
        : "W3_EXTENSION_AVAILABLE",
  });
}

function computeW4ToW5Extension({ symbol, degree, tf, phase, confirmedPhase, waveMarks, block }) {
  const w2 = getWaveMarkPrice(waveMarks, "W2");
  const w3 = getWaveMarkPrice(waveMarks, "W3");

  const cLow = toPriceOrNull(block?.cLow);
  const w4Low = toPriceOrNull(block?.w4Low);
  const markedW4 = getWaveMarkPrice(waveMarks, "W4");

  const projectionBase =
   markedW4 ??
   cLow ??
   w4Low;

 const projectionBaseKey =
   markedW4 != null
     ? "MARK_W4"
     : cLow != null
     ? "C_LOW_LEVEL"
     : w4Low != null
     ? "W4_LOW_FIELD"
     : null;

  if (w2 == null || w3 == null) {
    return inactiveWaveExtension({
      degree,
      tf,
      wave: "W5",
      phase,
      confirmedPhase,
      source: "W4_TO_W5",
      reason: "MISSING_W2_OR_W3",
    });
  }

  if (projectionBase == null) {
    return inactiveWaveExtension({
      degree,
      tf,
      wave: "W5",
      phase,
      confirmedPhase,
      source: "W4_TO_W5",
      reason: "MISSING_W4_LOW",
    });
  }

  let reason = "W5_EXTENSION_AVAILABLE";

  if (phase === "IN_W5") {
    reason = "ACTIVE_W5_EXTENSION";
  } else if (phase === "IN_W4" && cLow != null) {
    reason = "PROJECTING_W5_FROM_C_LOW";
  } else if (phase === "IN_W4" && w4Low != null) {
    reason = "PROJECTING_W5_FROM_W4_LOW";
  } else if (phase === "IN_W4" && markedW4 != null) {
    reason = "PROJECTING_W5_FROM_MARKED_W4";
  }

  return buildExtensionMap({
    symbol, 
    degree,
    tf,
    wave: "W5",
    source: "W4_TO_W5",
    phase,
    confirmedPhase,
    start: w2,
    end: w3,
    projectionBase,
    startKey: "W2",
    endKey: "W3",
    projectionBaseKey,
    reason,
  });
}

function computeWaveExtensionsForBlock(block) {
  const symbol = block?.symbol ?? null;
  const degree = block?.degree ?? null;
  const tf = block?.tf ?? null;
  const phase = block?.phase ?? "UNKNOWN";
  const confirmedPhase = block?.confirmedPhase ?? "UNKNOWN";
  const waveMarks = block?.waveMarks ?? null;
  const w1Payload = block?.w1Payload ?? null;

  const w3 = computeW2ToW3Extension({
    symbol,
    degree,
    tf,
    phase,
    confirmedPhase,
    waveMarks,
    w1Payload,
  });

  const w5 = computeW4ToW5Extension({
    symbol,
    degree,
    tf,
    phase,
    confirmedPhase,
    waveMarks,
    block,
  });

  let active = inactiveWaveExtension({
    degree,
    tf,
    wave: null,
    phase,
    confirmedPhase,
    source: "NO_ACTIVE_EXTENSION",
    reason: "NO_ACTIVE_EXTENSION_FOR_PHASE",
  });

  if (phase === "IN_W3" && w3?.active) {
    active = w3;
  } else if (phase === "IN_W5" && w5?.active) {
    active = w5;
  } else if (phase === "IN_W4" && toPriceOrNull(block?.cLow) != null && w5?.active) {
    active = {
      ...w5,
      active: true,
      reason: "PROJECTING_W5_FROM_C_LOW",
    };
  }

  return {
    w3,
    w5,
    active,
  };
}

function enrichEngine2BlockWithExtensions(block) {
  if (!block || typeof block !== "object") {
    const fallback = inactiveWaveExtension({
      degree: null,
      tf: null,
      wave: null,
      phase: "UNKNOWN",
      confirmedPhase: "UNKNOWN",
      source: "ENGINE2_BLOCK_MISSING",
      reason: "ENGINE2_BLOCK_MISSING",
    });

    return {
      ok: false,
      phase: "UNKNOWN",
      confirmedPhase: "UNKNOWN",
      waveExtensions: {
        w3: fallback,
        w5: fallback,
        active: fallback,
      },
      waveExtension: fallback,
    };
  }

  const waveExtensions = computeWaveExtensionsForBlock(block);

  return {
    ...block,
    waveExtensions,
    waveExtension: waveExtensions.active,
  };
}

function pickActiveExtension(primaryChoice, fallbackChoice) {
  if (primaryChoice?.active) return primaryChoice;

  if (fallbackChoice) return fallbackChoice;

  if (primaryChoice) return primaryChoice;

  return inactiveWaveExtension({
    degree: null,
    tf: null,
    wave: null,
    phase: "UNKNOWN",
    confirmedPhase: "UNKNOWN",
    source: "NO_EXTENSION_AVAILABLE",
    reason: "NO_EXTENSION_AVAILABLE",
  });
}

/* -----------------------------
   Reaction / Volume
------------------------------*/
function normalizeEsReaction(esJson) {
  const reaction = esJson?.reaction || {};

  const rawScore = Number(
    reaction?.qualityScore ??
    esJson?.qualityScore ??
    esJson?.reactionScore ??
    0
  );

  const state =
    reaction?.state ||
    reaction?.position ||
    esJson?.state ||
    "UNKNOWN";

  const quality =
    reaction?.quality ||
    esJson?.quality ||
    null;

  const bias =
    reaction?.bias ||
    esJson?.bias ||
    null;

  const stateText = String(state || "").toUpperCase();
  const biasText = String(bias || "").toUpperCase();

  let direction = "NEUTRAL";

  if (
    biasText.includes("BULL") ||
    stateText.includes("BREAKING_ABOVE") ||
    stateText.includes("DEFENDING_LOWER") ||
    stateText.includes("HELD_ACCUMULATION")
  ) {
    direction = "LONG";
  } else if (
    biasText.includes("BEAR") ||
    stateText.includes("BREAKING_BELOW") ||
    stateText.includes("REJECTING_UPPER")
  ) {
    direction = "SHORT";
  }

  const evidence = Array.isArray(esJson?.evidence) ? esJson.evidence : [];
  const reasonCodes = [
    "ES_REACTION_SCORE",
    esJson?.zoneType ? `ZONE_TYPE_${String(esJson.zoneType).toUpperCase()}` : null,
    stateText || null,
    quality ? `QUALITY_${String(quality).toUpperCase()}` : null,
    ...evidence,
  ].filter(Boolean);

  return {
    ok: esJson?.ok !== false,
    stage: reaction?.stage || "IDLE",
    armed: false,

    // ES score-first contract
    reactionScore: Number.isFinite(rawScore) ? rawScore : 0,
    confirmed: Number.isFinite(rawScore) ? rawScore >= 75 : false,

    state,
    structureState: state,
    direction,
    quality,

    reasonCodes,
    waveReaction: null,

    // Preserve full ES route for debug / future Engine 5 components
    esReaction: esJson,
  };
}

async function fetchReaction({ symbol, tf, strategyId, zoneId, zoneLo, zoneHi }) {
  if (isFuturesSymbol(symbol)) {
    const u = new URL(`${CORE_BASE}/api/v1/es-reaction-score`);
    u.searchParams.set("symbol", symbol);
    u.searchParams.set("tf", tf);

    const r = await fetchJson(u.toString(), 30000);

    if (r.ok && r.json) return normalizeEsReaction(r.json);

    return {
      ok: true,
      invalid: false,
      reactionScore: 0,
      structureState: "HOLD",
      reasonCodes: ["ES_ENGINE3_UNAVAILABLE"],
      zone: { id: zoneId, lo: zoneLo, hi: zoneHi },
      armed: false,
      stage: "IDLE",
      mode: modeFromStrategyId(strategyId),
      diagnostics: { error: r?.text || "ES_ENGINE3_FETCH_FAILED" },
    };
  }
   
  const u = new URL(`${CORE_BASE}/api/v1/reaction-score`);
  u.searchParams.set("symbol", symbol);
  u.searchParams.set("tf", tf);
  u.searchParams.set("strategyId", strategyId);

  if (zoneId) u.searchParams.set("zoneId", zoneId);
  if (zoneLo != null) u.searchParams.set("lo", String(zoneLo));
  if (zoneHi != null) u.searchParams.set("hi", String(zoneHi));

  const r = await fetchJson(u.toString(), 30000);

  if (r.ok && r.json) return r.json;

  return {
    ok: true,
    invalid: false,
    reactionScore: 0,
    structureState: "HOLD",
    reasonCodes: ["ENGINE3_UNAVAILABLE"],
    zone: { id: zoneId, lo: zoneLo, hi: zoneHi },
    armed: false,
    stage: "IDLE",
    mode: modeFromStrategyId(strategyId),
    diagnostics: { error: r?.text || "ENGINE3_FETCH_FAILED" },
  };
}

function normalizeEsVolume(esJson) {
  const v = esJson?.engine4EsVolume || esJson?.raw || esJson || {};

  return {
    ok: esJson?.ok !== false,
    volumeScore: Number(v?.volumeScore ?? 0),
    volumeConfirmed: v?.volumeConfirmed === true,
    flags: {
      volumeExpansion: v?.volumeExpansion === true,
      absorptionRisk: v?.absorptionRisk === true,
      climacticVolume: v?.climacticVolume === true,
      highVolumeCandles: Number(v?.highVolumeCandles ?? 0),
      relativeVolume: Number(v?.relativeVolume ?? 0),
      volumeTrend: v?.volumeTrend || null,
      participationState: v?.participationState || null,
      participationQuality: v?.participationQuality || null,
    },
    state:
      v?.participationState ||
      v?.participationQuality ||
      "NO_SIGNAL",
    reasonCodes: Array.isArray(v?.reasonCodes) ? v.reasonCodes : [],
    esVolume: esJson,
  };
}

async function fetchVolume({ symbol, tf, zoneLo, zoneHi, mode }) {
  if (isFuturesSymbol(symbol)) {
    const u = new URL(`${CORE_BASE}/api/v1/es-volume-behavior`);
    u.searchParams.set("symbol", symbol);
    u.searchParams.set("tf", tf);

    const r = await fetchJson(u.toString(), 30000);

    if (r.ok && r.json) return normalizeEsVolume(r.json);

    return {
      ok: true,
      volumeScore: 0,
      volumeConfirmed: false,
      reasonCodes: ["ES_ENGINE4_UNAVAILABLE"],
      flags: {},
      diagnostics: { error: r?.text || "ES_ENGINE4_FETCH_FAILED" },
    };
  }

  if (zoneLo == null || zoneHi == null) {
    return {
      ok: true,
      volumeScore: 0,
      volumeConfirmed: false,
      reasonCodes: ["NO_ACTIVE_ZONE"],
      flags: {},
      diagnostics: { note: "NO_ACTIVE_ZONE" },
    };
  }

  const stockUrl = new URL(`${CORE_BASE}/api/v1/volume-behavior`);
  stockUrl.searchParams.set("symbol", symbol);
  stockUrl.searchParams.set("tf", tf);
  stockUrl.searchParams.set("zoneLo", String(zoneLo));
  stockUrl.searchParams.set("zoneHi", String(zoneHi));
  if (mode) stockUrl.searchParams.set("mode", mode);

  const r = await fetchJson(stockUrl.toString(), 30000);

  if (r.ok && r.json) return r.json?.raw || r.json;

  return {
    ok: true,
    volumeScore: 0,
    volumeConfirmed: false,
    reasonCodes: ["ENGINE4_UNAVAILABLE"],
    flags: {},
    diagnostics: { error: r?.text || "ENGINE4_FETCH_FAILED" },
  };
}

function buildEngine22CurrentLifecycleStateContract(
  engine22WaveStrategy,
  activeDegree = null
) {
  const degreeStates =
    engine22WaveStrategy?.degreeStates || null;

  const requestedDegree =
    String(activeDegree || "")
      .trim()
      .toLowerCase();

  const publishedDegree =
    String(
      engine22WaveStrategy?.activeTradingDegree ||
      ""
    )
      .trim()
      .toLowerCase();

  const resolvedDegree =
    requestedDegree ||
    publishedDegree ||
    (
      degreeStates?.minute
        ? "minute"
        : degreeStates?.subminute
        ? "subminute"
        : degreeStates?.minor
        ? "minor"
        : degreeStates?.intermediate
        ? "intermediate"
        : degreeStates?.primary
        ? "primary"
        : null
    );

  const degreeState =
    resolvedDegree
      ? degreeStates?.[resolvedDegree] || null
      : null;

  const internal =
    degreeState?.internalStructure || null;

  const sourcePath =
    resolvedDegree
      ? `engine22WaveStrategy.degreeStates.${resolvedDegree}`
      : "engine22WaveStrategy.degreeStates";

  /*
   * Missing canonical structure must remain unknown.
   *
   * Do not infer wave state from:
   * - waveOpportunity
   * - tradeDecision
   * - timelineRead
   * - tradeContextSummary
   * - postAbcReset
   * - historical lifecycle text
   */
  if (
    !degreeStates ||
    typeof degreeStates !== "object" ||
    !degreeState ||
    typeof degreeState !== "object"
  ) {
    return {
      key: "UNKNOWN_ENGINE22_LIFECYCLE_STATE",

      headline:
        "Engine 22 canonical degree state unavailable",

      sourcePath,

      activeDegree:
        resolvedDegree || null,

      priority: 99,

      action:
        "WAIT_FOR_CANONICAL_DEGREE_STATE",

      direction: "NONE",

      active: false,
      readOnly: true,

      compatibilityOnly: true,
      authoritative: false,

      noExecution: true,
      noPermissionCreated: true,

      tradeableOpportunityBlocked: true,
      executionBlocked: true,

      activeWave: null,
      stage: null,
      currentRead: null,

      parentDegree: null,
      parentWave: null,

      currentInternalWave: null,
      nextExpectedInternalWave: null,

      classification: null,

      parentWaveStillValid: null,
      parentWaveComplete: null,
      parentTransitionPossible: null,

      transitionRisk: null,
      supportLevel: null,
      invalidationLevel: null,
      targetModel: null,

      reasonCodes: [
        "ENGINE22_CANONICAL_DEGREE_STATE_UNAVAILABLE",
        "UNKNOWN_ENGINE22_LIFECYCLE_STATE",
        "NO_HISTORICAL_STRUCTURE_INVENTED",
        "READ_ONLY",
        "NO_EXECUTION",
        "NO_PERMISSION_CREATED",
      ],
    };
  }

  const degreeToken =
    String(resolvedDegree || "unknown")
      .toUpperCase();

  const waveToken =
    String(
      degreeState?.activeWave || "UNKNOWN"
    ).toUpperCase();

  const currentInternalToken =
    String(
      internal?.currentInternalWave ||
      "NONE"
    ).toUpperCase();

  const nextInternalToken =
    String(
      internal?.nextExpectedInternalWave ||
      "NONE"
    ).toUpperCase();

  const parentWaveComplete =
    internal?.parentWaveComplete === true;

  const parentTransitionPossible =
    internal?.parentTransitionPossible === true;

  const key =
    parentWaveComplete ||
    parentTransitionPossible
      ? `${degreeToken}_${waveToken}_COMPLETE_PARENT_TRANSITION_POSSIBLE`
      : `${degreeToken}_${waveToken}_INTERNAL_${currentInternalToken}_${nextInternalToken}_NEXT`;

  return {
    key,

    headline:
      degreeState?.headline ||
      degreeState?.currentRead ||
      `${degreeToken} ${waveToken} canonical structure`,

    sourcePath,

    activeDegree:
      resolvedDegree,

    priority: 10,

    action:
      degreeState?.action ||
      "WAIT_FOR_DOWNSTREAM_CONFIRMATION",

    /*
     * Structural direction is compatibility context only.
     * Engine 6 must not use it as permission direction.
     */
    direction:
      internal?.parentWaveDirection ||
      degreeState?.direction ||
      "NONE",

    compatibilityOnly: true,
    authoritative: false,

    active: false,
    readOnly: true,

    noExecution: true,
    noPermissionCreated: true,

    tradeableOpportunityBlocked: true,
    executionBlocked: true,

    activeWave:
      degreeState?.activeWave || null,

    stage:
      degreeState?.stage || null,

    currentRead:
      degreeState?.currentRead || null,

    targetModel:
      degreeState?.targetModel || null,

    internalStructure:
      internal,

    parentDegree:
      internal?.parentDegree || null,

    parentWave:
      internal?.parentWave ||
      degreeState?.activeWave ||
      null,

    currentInternalWave:
      internal?.currentInternalWave || null,

    nextExpectedInternalWave:
      internal?.nextExpectedInternalWave || null,

    classification:
      internal?.classification || null,

    parentWaveStillValid:
      internal?.parentWaveStillValid ??
      null,

    parentWaveComplete:
      internal?.parentWaveComplete ??
      null,

    parentTransitionPossible:
      internal?.parentTransitionPossible ??
      null,

    transitionRisk:
      internal?.transitionRisk || null,

    supportLevel:
      internal?.supportLevel ??
      null,

    invalidationLevel:
      internal?.invalidationLevel ??
      null,

    reasonCodes: [
      "ENGINE22_CURRENT_LIFECYCLE_COMPATIBILITY_SUMMARY_BUILT",
      "ENGINE22_DEGREE_STATES_IS_CANONICAL_AUTHORITY",
      "READ_ONLY",
      "NO_EXECUTION",
      "NO_PERMISSION_CREATED",
    ],
  };
}
function applyEngine22CurrentLifecycleStateContract(
  engine22WaveStrategy
) {
  if (
    !engine22WaveStrategy ||
    typeof engine22WaveStrategy !== "object"
  ) {
    return engine22WaveStrategy;
  }

  const activeDegree =
    String(
      engine22WaveStrategy?.activeTradingDegree ||
      ""
    )
      .trim()
      .toLowerCase() ||
    null;

  const compatibilitySummary =
    buildEngine22CurrentLifecycleStateContract(
      engine22WaveStrategy,
      activeDegree
    );

  const resolvedDegree =
    compatibilitySummary?.activeDegree ||
    activeDegree ||
    null;

  const canonicalDegreeState =
    resolvedDegree
      ? engine22WaveStrategy
          ?.degreeStates
          ?.[resolvedDegree] ||
        null
      : null;

  const canonicalInternal =
    canonicalDegreeState
      ?.internalStructure ||
    null;

  const existing =
    engine22WaveStrategy
      ?.currentLifecycleState ||
    null;

  /*
   * Preserve additive non-structural fields from the existing
   * compatibility object, but force wave identity back to
   * canonical degreeStates.
   */
  const currentLifecycleState = {
    ...(existing || {}),
    ...compatibilitySummary,

    activeDegree:
      resolvedDegree,

    activeWave:
      canonicalDegreeState?.activeWave ||
      compatibilitySummary?.activeWave ||
      null,

    stage:
      canonicalDegreeState?.stage ||
      compatibilitySummary?.stage ||
      null,

    currentRead:
      canonicalDegreeState?.currentRead ||
      compatibilitySummary?.currentRead ||
      null,

    parentDegree:
      canonicalInternal?.parentDegree ||
      compatibilitySummary?.parentDegree ||
      null,

    parentWave:
      canonicalInternal?.parentWave ||
      canonicalDegreeState?.activeWave ||
      compatibilitySummary?.parentWave ||
      null,

    currentInternalWave:
      canonicalInternal?.currentInternalWave ||
      null,

    nextExpectedInternalWave:
      canonicalInternal?.nextExpectedInternalWave ||
      null,

    classification:
      canonicalInternal?.classification ||
      null,

    parentWaveStillValid:
      canonicalInternal?.parentWaveStillValid ??
      null,

    parentWaveComplete:
      canonicalInternal?.parentWaveComplete ??
      null,

    parentTransitionPossible:
      canonicalInternal?.parentTransitionPossible ??
      null,

    transitionRisk:
      canonicalInternal?.transitionRisk ||
      null,

    supportLevel:
      canonicalInternal?.supportLevel ??
      null,

    invalidationLevel:
      canonicalInternal?.invalidationLevel ??
      null,

    targetModel:
      canonicalDegreeState?.targetModel ||
      null,

    sourcePath:
      resolvedDegree
        ? `engine22WaveStrategy.degreeStates.${resolvedDegree}`
        : "engine22WaveStrategy.degreeStates",

    compatibilityOnly: true,
    authoritative: false,

    noExecution: true,
    noPermissionCreated: true,
  };

  return {
    ...engine22WaveStrategy,

    currentLifecycleState,

    reasonCodes: [
      ...(Array.isArray(
        engine22WaveStrategy?.reasonCodes
      )
        ? engine22WaveStrategy.reasonCodes
        : []),

      "ENGINE22_CURRENT_LIFECYCLE_STATE_CONTRACT_APPLIED",
      "ENGINE22_CANONICAL_DEGREE_STATE_REASSERTED",
      "NO_WAVE_IDENTITY_OVERRIDE_ALLOWED",
    ],
  };
}

function barPartsForPullbackReaction(bar) {
  const open = toNum(bar?.open ?? bar?.o);
  const high = toNum(bar?.high ?? bar?.h);
  const low = toNum(bar?.low ?? bar?.l);
  const close = toNum(bar?.close ?? bar?.c);
  const volume = toNum(bar?.volume ?? bar?.v);
  const time = bar?.time ?? bar?.t ?? bar?.tSec ?? null;

  return { open, high, low, close, volume, time };
}

function normalizePullbackZone(name, zone) {
  if (!zone) return null;

  if (Array.isArray(zone)) {
    const a = toNum(zone[0]);
    const b = toNum(zone[1]);
    if (a == null || b == null) return null;

    return {
      name,
      lo: Math.min(a, b),
      hi: Math.max(a, b),
    };
  }

  const lo = toNum(zone?.lo ?? zone?.low ?? zone?.from);
  const hi = toNum(zone?.hi ?? zone?.high ?? zone?.to);

  if (lo == null || hi == null) return null;

  return {
    name,
    lo: Math.min(lo, hi),
    hi: Math.max(lo, hi),
  };
}

function buildEngine22PullbackReaction({
  patchedConfluence = null,
  engine22WaveStrategy,
  bars = [],
} = {}) {
  const current = engine22WaveStrategy?.currentLifecycleState || null;

  if (current?.key !== "POSSIBLE_W5_UP_COMPLETE_PULLBACK_WATCH") {
    return null;
  }

  const reactionContext = patchedConfluence?.context?.reaction || null;

  const fastReaction =
    reactionContext?.engine3FastImbalanceReaction || null;

  const paperReaction =
    reactionContext?.paperScalpReaction || null;

  const currentLevelAction =
    reactionContext?.currentLevelAction ||
    paperReaction?.currentLevelAction ||
    null;

  const sourceReaction =
    fastReaction?.active === true
      ? fastReaction
      : paperReaction?.active === true
      ? paperReaction
      : currentLevelAction?.active === true
      ? currentLevelAction
      : null;

  const last = barPartsForPullbackReaction(
    sourceReaction?.lastCandle ||
      sourceReaction?.currentLevelAction?.lastCandle ||
      currentLevelAction?.lastCandle ||
      bars[bars.length - 1] ||
      {}
  );

  const prev = barPartsForPullbackReaction(
    sourceReaction?.priorCandle ||
      sourceReaction?.currentLevelAction?.priorCandle ||
      currentLevelAction?.priorCandle ||
      bars[bars.length - 2] ||
      {}
  );

  const currentPrice =
    validPrice(sourceReaction?.currentPrice) ??
    validPrice(sourceReaction?.fastImbalanceReaction?.currentPrice) ??
    validPrice(sourceReaction?.fastImbalanceReaction?.lastCandle?.close) ??
    validPrice(sourceReaction?.currentLevelAction?.currentPrice) ??
    validPrice(sourceReaction?.currentLevelAction?.lastCandle?.close) ??
    validPrice(currentLevelAction?.currentPrice) ??
    validPrice(currentLevelAction?.lastCandle?.close) ??
    validPrice(last.close) ??
    validPrice(patchedConfluence?.price) ??
    validPrice(patchedConfluence?.currentPrice) ??
    null;

  const pullbackLevelsFromW5 = current?.pullbackLevelsFromW5 || null;
  const entryZones = current?.entryZones || null;
  const priceProgress = current?.priceProgress || null;

  const reasonCodes = [
    "ENGINE3_ENGINE22_PULLBACK_REACTION_CONTEXT",
    "POSSIBLE_W5_UP_COMPLETE_PULLBACK_WATCH",
    "NO_PERMISSION_CREATED",
    "NO_EXECUTION",
  ];

  const levelEntries = Object.entries(pullbackLevelsFromW5 || {})
    .map(([name, value]) => ({
      name,
      value: toNum(value),
    }))
    .filter((x) => x.value != null);

  const zoneEntries = Object.entries(entryZones || {})
    .map(([name, zone]) => normalizePullbackZone(name, zone))
    .filter(Boolean);

  const barTouchedLevel = (level) =>
    last.low != null &&
    last.high != null &&
    last.low <= level.value &&
    last.high >= level.value;

  const priceNearLevel = (level) =>
    currentPrice != null &&
    Math.abs(currentPrice - level.value) <= 0.5;

  const touchedLevel =
    levelEntries
      .filter((level) => barTouchedLevel(level) || priceNearLevel(level))
      .sort((a, b) => {
        const da = Math.abs(Number(currentPrice ?? a.value) - a.value);
        const db = Math.abs(Number(currentPrice ?? b.value) - b.value);
        return da - db;
      })[0] || null;

  const barTouchedZone = (zone) =>
    last.low != null &&
    last.high != null &&
    last.low <= zone.hi &&
    last.high >= zone.lo;

  const priceInsideZone = (zone) =>
    currentPrice != null &&
    currentPrice >= zone.lo &&
    currentPrice <= zone.hi;

  const touchedZone =
    zoneEntries
      .filter((zone) => barTouchedZone(zone) || priceInsideZone(zone))
      .sort((a, b) => {
        const amid = (a.lo + a.hi) / 2;
        const bmid = (b.lo + b.hi) / 2;
        const da = Math.abs(Number(currentPrice ?? amid) - amid);
        const db = Math.abs(Number(currentPrice ?? bmid) - bmid);
        return da - db;
      })[0] || null;

  if (!touchedLevel && !touchedZone) {
    return {
      active: true,
      engine: "engine3.engine22PullbackReaction.v1",
      source: "engine22WaveStrategy.currentLifecycleState",
      sourceReactionUsed: sourceReaction ? true : false,
      lifecycleKey: current.key,

      reactionState: "PENDING",
      reaction: "NO_REACTION_YET",
      confirmed: false,
      direction: "NEUTRAL",

      currentPrice,
      pullbackLevelsFromW5,
      entryZones,
      priceProgress,

      touchedLevel: null,
      touchedZone: null,

      defended: false,
      reclaimed: false,
      failedReclaim: false,
      closeBelowLevel: false,
      priorCandleHighReclaimed: false,

      reasonCodes: [
        ...reasonCodes,
        "WAITING_FOR_PULLBACK_ZONE_REACTION",
      ],
    };
  }

  const referenceLo =
    touchedZone?.lo ??
    touchedLevel?.value ??
    null;

  const referenceHi =
    touchedZone?.hi ??
    touchedLevel?.value ??
    null;

  const closeBelowLevel =
    last.close != null &&
    referenceLo != null &&
    last.close < referenceLo;

  const defended =
    last.close != null &&
    referenceLo != null &&
    referenceHi != null &&
    last.low != null &&
    last.low <= referenceHi &&
    last.close >= referenceLo;

  const reclaimed =
    last.low != null &&
    last.close != null &&
    referenceLo != null &&
    last.low < referenceLo &&
    last.close >= referenceLo;

  const priorCandleHighReclaimed =
    prev.high != null &&
    last.close != null &&
    last.close > prev.high;

  const failedReclaim =
    touchedZone || touchedLevel
      ? (
          prev.high != null &&
          last.high != null &&
          last.close != null &&
          last.high <= prev.high &&
          last.close < prev.high &&
          !priorCandleHighReclaimed
        )
      : false;

  let reactionState = "LEVEL_TOUCHED";
  let reaction = "LEVEL_TOUCHED";
  let confirmed = false;
  let direction = "NEUTRAL";

  if (closeBelowLevel) {
    reactionState = "CLOSE_BELOW_LEVEL";
    reaction = "CLOSE_BELOW_LEVEL";
    reasonCodes.push("CLOSE_BELOW_PULLBACK_LEVEL");
  } else if (failedReclaim) {
    reactionState = "FAILED_RECLAIM";
    reaction = "FAILED_RECLAIM";
    reasonCodes.push("FAILED_TO_RECLAIM_PRIOR_CANDLE_HIGH");
  } else if (reclaimed) {
    reactionState = "WICK_BELOW_AND_RECLAIM";
    reaction = "WICK_BELOW_AND_RECLAIM";
    direction = "LONG";
    reasonCodes.push("WICK_BELOW_LEVEL_AND_RECLAIMED");
  } else if (defended && priorCandleHighReclaimed) {
    reactionState = "GOOD_REACTION";
    reaction = "GOOD_REACTION";
    confirmed = true;
    direction = "LONG";
    reasonCodes.push("LEVEL_DEFENDED");
    reasonCodes.push("PRIOR_CANDLE_HIGH_RECLAIMED");
  } else if (defended) {
    reactionState = "LEVEL_DEFENDED";
    reaction = "LEVEL_DEFENDED";
    direction = "LONG";
    reasonCodes.push("LEVEL_DEFENDED");
  } else {
    reasonCodes.push("LEVEL_TOUCHED_WAITING_FOR_REACTION");
  }

  return {
    active: true,
    engine: "engine3.engine22PullbackReaction.v1",
    source: "engine22WaveStrategy.currentLifecycleState",
    sourceReactionUsed: sourceReaction ? true : false,
    lifecycleKey: current.key,

    reactionState,
    reaction,
    confirmed,
    direction,

    currentPrice,
    pullbackLevelsFromW5,
    entryZones,
    priceProgress,

    touchedLevel: touchedLevel
      ? {
          name: touchedLevel.name,
          value: touchedLevel.value,
        }
      : null,

    touchedZone: touchedZone
      ? {
          name: touchedZone.name,
          lo: touchedZone.lo,
          hi: touchedZone.hi,
        }
      : null,

    defended,
    reclaimed,
    failedReclaim,
    closeBelowLevel,
    priorCandleHighReclaimed,

    lastCandle: last,
    priorCandle: prev,

    reasonCodes,
  };
}
function attachEngine22PullbackReactionToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars = [],
}) {
  const pullbackReaction = buildEngine22PullbackReaction({
    patchedConfluence,
    engine22WaveStrategy,
    bars,
  });

  if (!pullbackReaction) return patchedConfluence;

  patchedConfluence.context = patchedConfluence.context || {};
  patchedConfluence.context.reaction = {
    ...(patchedConfluence.context.reaction || {}),
    engine22PullbackReaction: pullbackReaction,
  };

  return patchedConfluence;
}

function attachEngine22LifecycleReactionToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars = [],
}) {
  const lifecycleReaction = buildEngine22LifecycleReaction({
    currentLifecycleState: engine22WaveStrategy?.currentLifecycleState || null,
    bars,
    currentPrice:
      engine22WaveStrategy?.currentLifecycleState?.confirmationContext?.reference?.currentPrice ??
      engine22WaveStrategy?.currentLifecycleState?.currentPrice ??
      null,
    reactionContext: patchedConfluence?.context?.reaction || null,
  });

  patchedConfluence.context = patchedConfluence.context || {};
  patchedConfluence.context.reaction = {
    ...(patchedConfluence.context.reaction || {}),
    engine22LifecycleReaction: lifecycleReaction,
  };

  return patchedConfluence;
}

function buildPaperScalpParticipation({
  confirmationDirection,
  participationFocus,
  participationState,
  participationQuality,
  strictParticipationConfirmed,
  volumeScore,
  volumeConfirmed,
  relativeVolume,
  volumeTrend,
  highVolumeCandles,
  volumeExpansion,
  absorptionRisk,
  climacticVolume,
  volumeRisk,
  focusSatisfied,
  reclaimLike,
  cleanParticipation,
  greenCandle,
  redCandle,
  higherClose,
  lowerClose,
} = {}) {
  const intendedDirection = String(confirmationDirection || "NEUTRAL").toUpperCase();
  const focus = String(participationFocus || "UNKNOWN").toUpperCase();
  const state = String(participationState || "WEAK").toUpperCase();
  const quality = String(participationQuality || "WEAK").toUpperCase();
  const trend = String(volumeTrend || "UNKNOWN").toUpperCase();

  const score = Number(volumeScore);
  const relVol = Number(relativeVolume);
  const hvCandles = Number(highVolumeCandles);

  const safeScore = Number.isFinite(score) ? score : 0;
  const safeRelVol = Number.isFinite(relVol) ? relVol : 0;
  const safeHighVolumeCandles = Number.isFinite(hvCandles) ? hvCandles : 0;

  const strongRedVolumeAgainstLong =
    intendedDirection === "LONG" &&
    redCandle === true &&
    lowerClose === true &&
    (
      volumeExpansion === true ||
      safeHighVolumeCandles >= 2 ||
      safeScore >= 10 ||
      safeRelVol >= 1.35
    );

  const strongGreenRejectionAgainstShort =
    intendedDirection === "SHORT" &&
    greenCandle === true &&
    higherClose === true &&
    (
      volumeExpansion === true ||
      safeHighVolumeCandles >= 2 ||
      safeScore >= 10 ||
      safeRelVol >= 1.35
    );

  const failedReclaimWithVolume =
    focus === "VOLUME_ON_RECLAIM" &&
    reclaimLike !== true &&
    (redCandle === true || lowerClose === true) &&
    (
      volumeExpansion === true ||
      safeHighVolumeCandles >= 2 ||
      safeScore >= 10 ||
      safeRelVol >= 1.35
    );

  const highVolumeNoProgressAgainstTrade =
    focusSatisfied !== true &&
    (
      volumeExpansion === true ||
      safeHighVolumeCandles >= 2 ||
      safeScore >= 10 ||
      safeRelVol >= 1.35
    ) &&
    (
      trend === "FADING" ||
      failedReclaimWithVolume
    );

  const absorptionRiskAgainstTrade =
    absorptionRisk === true &&
    focusSatisfied !== true;

  const climacticAgainstTrade =
    climacticVolume === true &&
    focusSatisfied !== true;

  const hardBlocked =
    volumeRisk === true ||
    strongRedVolumeAgainstLong ||
    strongGreenRejectionAgainstShort ||
    failedReclaimWithVolume ||
    highVolumeNoProgressAgainstTrade ||
    absorptionRiskAgainstTrade ||
    climacticAgainstTrade;

  const weakFading =
    state === "WEAK" &&
    (
      trend === "FADING" ||
      safeRelVol < 0.75
    );

  const weakImproving =
    state === "WEAK" &&
    reclaimLike === true &&
    trend !== "FADING" &&
    safeRelVol >= 0.8 &&
    hardBlocked !== true;

  const mixedAcceptable =
    state === "MIXED" &&
    hardBlocked !== true;

  const expandingAcceptable =
    state === "EXPANDING" &&
    hardBlocked !== true;

  const confirmedAcceptable =
    strictParticipationConfirmed === true ||
    state === "CONFIRMED" ||
    volumeConfirmed === true;

  let allowed = false;
  let grade = "D";
  let risk = "WAIT_FOR_PARTICIPATION";
  let downgradeOnly = false;

  const reasonCodes = [
    "PAPER_ONLY_RESEARCH_LANE",
    "ENGINE4_PAPER_SCALP_PARTICIPATION_READ",
    "NO_REAL_EXECUTION_PERMISSION_CREATED",
  ];

  if (hardBlocked) {
    allowed = false;
    grade = "F";
    risk = "DANGEROUS_PARTICIPATION";
    downgradeOnly = false;

    reasonCodes.push("PAPER_TRADE_BLOCKED_BY_ENGINE4");

    if (volumeRisk) reasonCodes.push("VOLUME_RISK_PRESENT");
    if (strongRedVolumeAgainstLong) reasonCodes.push("STRONG_RED_VOLUME_AGAINST_LONG");
    if (strongGreenRejectionAgainstShort) reasonCodes.push("STRONG_GREEN_REJECTION_AGAINST_SHORT");
    if (failedReclaimWithVolume) reasonCodes.push("FAILED_RECLAIM_WITH_VOLUME");
    if (highVolumeNoProgressAgainstTrade) reasonCodes.push("HIGH_VOLUME_NO_PROGRESS_AGAINST_TRADE");
    if (absorptionRiskAgainstTrade) reasonCodes.push("ABSORPTION_RISK_AGAINST_TRADE");
    if (climacticAgainstTrade) reasonCodes.push("CLIMACTIC_AGAINST_TRADE");
  } else if (confirmedAcceptable) {
    allowed = true;
    grade = "A";
    risk = "CLEAN_FOR_PAPER";
    downgradeOnly = false;

    reasonCodes.push("STRICT_PARTICIPATION_CONFIRMED");
    reasonCodes.push("PAPER_ALLOWED_ENGINE4_A_GRADE");
  } else if (expandingAcceptable) {
    allowed = true;
    grade = "B";
    risk = "ACCEPTABLE_FOR_PAPER";
    downgradeOnly = true;

    reasonCodes.push("EXPANDING_PARTICIPATION_ACCEPTABLE_FOR_PAPER");
    reasonCodes.push("ENGINE4_STRICT_CONFIRMATION_NOT_REQUIRED_FOR_PAPER");
  } else if (mixedAcceptable) {
    allowed = true;
    grade = "C";
    risk = "MIXED_PARTICIPATION_REQUIRES_STRONG_ENGINE3";
    downgradeOnly = true;

    reasonCodes.push("MIXED_PARTICIPATION_ACCEPTABLE_FOR_PAPER");
    reasonCodes.push("ENGINE3_REACTION_REQUIRED_FOR_PAPER");
  } else if (weakImproving) {
    allowed = true;
    grade = "C";
    risk = "THIN_PARTICIPATION_PAPER_ONLY";
    downgradeOnly = true;

    reasonCodes.push("WEAK_BUT_IMPROVING_PARTICIPATION");
    reasonCodes.push("RECLAIM_LIKE_PRICE_ACTION_DETECTED");
  } else if (weakFading) {
    allowed = false;
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    downgradeOnly = false;

    reasonCodes.push("WEAK_FADING_PARTICIPATION");
    reasonCodes.push("RELATIVE_VOLUME_TOO_LOW");
    reasonCodes.push("WAIT_FOR_RECLAIM_VOLUME");
  } else {
    allowed = false;
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    downgradeOnly = false;

    reasonCodes.push("PARTICIPATION_NOT_READY_FOR_PAPER");
  }

  return {
    active: true,
    engine: "engine4.paperScalpParticipation.v1",
    mode: "PAPER_ONLY",

    allowed,
    hardBlocked,
    downgradeOnly,

    grade,
    risk,

    intendedDirection,
    direction: allowed ? intendedDirection : "NEUTRAL",

    participationState: state,
    participationQuality: quality,

    volumeScore: safeScore,
    relativeVolume: safeRelVol,
    volumeTrend: trend,
    highVolumeCandles: safeHighVolumeCandles,
    volumeExpansion: volumeExpansion === true,
    volumeConfirmed: volumeConfirmed === true,

    strictParticipationConfirmed: strictParticipationConfirmed === true,

    focusSatisfied: focusSatisfied === true,
    reclaimLike: reclaimLike === true,
    cleanParticipation: cleanParticipation === true,

    noRealExecutionPermissionCreated: true,
    noPermissionCreated: true,
    noExecution: true,

    reasonCodes,
  };
}

function buildEngine22LifecycleParticipation({
  engine22WaveStrategy,
  volumeContext,
  bars = [],
} = {}) {
  const currentLifecycleState =
    engine22WaveStrategy?.currentLifecycleState || null;

  const confirmation =
    currentLifecycleState?.confirmationContext || null;

  if (confirmation?.participationRequired !== true) {
    return null;
  }

  const last = barPartsForPullbackReaction(bars[bars.length - 1] || {});
  const prev = barPartsForPullbackReaction(bars[bars.length - 2] || {});
  const flags = volumeContext?.flags || {};
  const volumeReasonCodes = Array.isArray(volumeContext?.reasonCodes)
    ? volumeContext.reasonCodes
    : [];

  const volumeScore = Number(volumeContext?.volumeScore ?? 0);
  const volumeConfirmed = volumeContext?.volumeConfirmed === true;

  const highVolumeCandles = Number(flags?.highVolumeCandles ?? 0);
  const relativeVolume = Number(flags?.relativeVolume ?? 0);
  const volumeTrend = flags?.volumeTrend || null;

  const volumeExpansion =
    flags?.volumeExpansion === true ||
    volumeReasonCodes.includes("BURST_VOLUME_ABOVE_1_35_AVG") ||
    volumeScore >= 10 ||
    relativeVolume >= 1.35;

  const absorptionRisk = flags?.absorptionRisk === true;
  const climacticVolume = flags?.climacticVolume === true;

  const greenCandle =
    last.open != null &&
    last.close != null &&
    last.close > last.open;

  const redCandle =
    last.open != null &&
    last.close != null &&
    last.close < last.open;

  const higherClose =
    prev.close != null &&
    last.close != null &&
    last.close > prev.close;

  const lowerClose =
    prev.close != null &&
    last.close != null &&
    last.close < prev.close;

  const priorHighReclaimed =
    prev.high != null &&
    last.close != null &&
    last.close > prev.high;

  const reclaimLike =
    greenCandle &&
    (
      higherClose ||
      priorHighReclaimed
    );

  const volumeRisk =
    absorptionRisk ||
    climacticVolume ||
    (
      redCandle &&
      lowerClose &&
      (
        volumeExpansion ||
        highVolumeCandles >= 2 ||
        volumeScore >= 10 ||
        relativeVolume >= 1.35
      )
    );

  const cleanParticipation =
    !volumeRisk &&
    volumeTrend !== "FADING" &&
    (
      volumeConfirmed ||
      volumeExpansion ||
      highVolumeCandles >= 2 ||
      volumeScore >= 10 ||
      relativeVolume >= 1.35
    );

  const participationFocus = String(
    confirmation?.participationFocus || "UNKNOWN"
  ).toUpperCase();

  let focusSatisfied = false;
  const focusReasonCodes = [];

  if (participationFocus === "VOLUME_ON_RECLAIM") {
    focusSatisfied = reclaimLike && cleanParticipation;
    focusReasonCodes.push("FOCUS_VOLUME_ON_RECLAIM");

    if (reclaimLike) {
      focusReasonCodes.push("RECLAIM_LIKE_PRICE_ACTION");
    } else {
      focusReasonCodes.push("RECLAIM_PRICE_ACTION_NOT_CONFIRMED");
    }
  } else if (participationFocus === "VOLUME_ON_PULLBACK_DEFENSE") {
    focusSatisfied =
      cleanParticipation &&
      greenCandle &&
      (
        higherClose ||
        priorHighReclaimed ||
        last.close >= last.open
      );

    focusReasonCodes.push("FOCUS_VOLUME_ON_PULLBACK_DEFENSE");

    if (focusSatisfied) {
      focusReasonCodes.push("PULLBACK_DEFENSE_WITH_PARTICIPATION");
    } else {
      focusReasonCodes.push("PULLBACK_DEFENSE_PARTICIPATION_NOT_CONFIRMED");
    }
  } else if (participationFocus === "CLEAN_EXPANSION") {
    focusSatisfied = cleanParticipation;
    focusReasonCodes.push("FOCUS_CLEAN_EXPANSION");
  } else if (participationFocus === "NO_FADING_VOLUME") {
    focusSatisfied =
      volumeTrend !== "FADING" &&
      relativeVolume >= 1.0 &&
      !volumeRisk;

    focusReasonCodes.push("FOCUS_NO_FADING_VOLUME");
  } else if (participationFocus === "NO_ABSORPTION_RISK") {
    focusSatisfied = !absorptionRisk && !climacticVolume;
    focusReasonCodes.push("FOCUS_NO_ABSORPTION_RISK");
  } else {
    focusSatisfied = cleanParticipation;
    focusReasonCodes.push("FOCUS_GENERIC_PARTICIPATION");
  }

  let participationState = "WEAK";
  let participationQuality = "WEAK";
  let confirmed = false;
  let direction = "NEUTRAL";

  if (volumeRisk) {
    participationState = "RISK";
    participationQuality = "RISK";
    confirmed = false;
    direction = "NEUTRAL";
  } else if (focusSatisfied && volumeConfirmed) {
    participationState = "CONFIRMED";
    participationQuality = "CLEAN";
    confirmed = true;
    direction = confirmation?.direction || "NEUTRAL";
  } else if (focusSatisfied) {
    participationState = "EXPANDING";
    participationQuality = "CLEAN";
    confirmed = true;
    direction = confirmation?.direction || "NEUTRAL";
  } else if (
    reclaimLike &&
    (
      relativeVolume >= 1.0 ||
      volumeScore >= 5 ||
      highVolumeCandles >= 1
    )
  ) {
    participationState = "MIXED";
    participationQuality = "MIXED";
    confirmed = false;
    direction = "NEUTRAL";
  } else if (volumeTrend === "FADING") {
    participationState = "WEAK";
    participationQuality = "WEAK";
    confirmed = false;
    direction = "NEUTRAL";
  }

  const paperScalpParticipation = buildPaperScalpParticipation({
    confirmationDirection: confirmation?.direction,
    participationFocus,
    participationState,
    participationQuality,
    strictParticipationConfirmed: confirmed,
    volumeScore,
    volumeConfirmed,
    relativeVolume,
    volumeTrend,
    highVolumeCandles,
    volumeExpansion,
    absorptionRisk,
    climacticVolume,
    volumeRisk,
    focusSatisfied,
    reclaimLike,
    cleanParticipation,
    greenCandle,
    redCandle,
    higherClose,
    lowerClose,
  });

  const reasonCodes = [
    "ENGINE4_READ_ENGINE22_CONFIRMATION_CONTEXT",
    "PARTICIPATION_REQUIRED",
    currentLifecycleState?.key || null,
    confirmation?.mode || null,
    participationFocus ? `PARTICIPATION_FOCUS_${participationFocus}` : null,

    volumeExpansion ? "VOLUME_EXPANSION" : "VOLUME_EXPANSION_NOT_CONFIRMED",
    volumeConfirmed ? "VOLUME_CONFIRMED" : "VOLUME_NOT_CONFIRMED",
    volumeTrend ? `VOLUME_TREND_${String(volumeTrend).toUpperCase()}` : null,

    absorptionRisk ? "ABSORPTION_RISK" : null,
    climacticVolume ? "CLIMACTIC_VOLUME" : null,
    volumeRisk ? "VOLUME_RISK_PRESENT" : null,

    focusSatisfied
      ? "PARTICIPATION_FOCUS_CONFIRMED"
      : "PARTICIPATION_FOCUS_NOT_CONFIRMED",

    confirmed
      ? "ENGINE4_PARTICIPATION_CONFIRMATION"
      : "ENGINE4_PARTICIPATION_NOT_CONFIRMED",

    confirmation?.noExecution === true ? "NO_EXECUTION" : null,
    confirmation?.noPermissionCreated === true ? "NO_PERMISSION_CREATED" : null,
    confirmation?.noChase === true ? "NO_CHASE" : null,

    ...focusReasonCodes,
  ].filter(Boolean);

  return {
    active: confirmation?.participationRequired === true,
    engine: "engine4.engine22LifecycleParticipation.v1",
    source: "engine22WaveStrategy.currentLifecycleState.confirmationContext",

    lifecycleKey: currentLifecycleState?.key || null,
    mode: confirmation?.mode || null,
    direction,

    participationFocus: confirmation?.participationFocus || null,
    participationState,
    participationQuality,
    volumeState: participationState,
    volumeRisk,
    confirmed,
    paperScalpParticipation,

    currentPrice:
      toNum(confirmation?.reference?.currentPrice) ??
      toNum(currentLifecycleState?.currentPrice) ??
      last.close ??
      null,

    reference: confirmation?.reference || {},

    volumeScore,
    volumeConfirmed,
    relativeVolume: Number.isFinite(relativeVolume) ? relativeVolume : 0,
    volumeTrend,
    highVolumeCandles,
    volumeExpansion,
    absorptionRisk,
    climacticVolume,

    focusSatisfied,
    cleanParticipation,
    reclaimLike,

    noPermissionCreated: true,
    noExecution: true,

    lastCandle: last,
    priorCandle: prev,

    reasonCodes,
  };
}

function attachEngine22LifecycleParticipationToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars = [],
}) {
  const volumeContext = patchedConfluence?.context?.volume || null;

  const lifecycleParticipation = buildEngine22LifecycleParticipation({
    engine22WaveStrategy,
    volumeContext,
    bars,
  });

  if (!lifecycleParticipation) return patchedConfluence;

  patchedConfluence.context = patchedConfluence.context || {};
  patchedConfluence.context.volume = {
    ...(patchedConfluence.context.volume || {}),
    engine22LifecycleParticipation: lifecycleParticipation,
  };

  return patchedConfluence;
}

function buildEngine4FastImbalanceParticipation({
  patchedConfluence,
  engine22WaveStrategy = null,
  bars = [],
} = {}) {
  const reactionContext = patchedConfluence?.context?.reaction || null;
  const volumeContext = patchedConfluence?.context?.volume || null;
  const waveContext = buildEngine4WaveContextFromDegreeStates(engine22WaveStrategy);

  const fastReaction =
    reactionContext?.engine3FastImbalanceReaction || null;

  if (!fastReaction || fastReaction.active !== true) {
    return null;
  }

  const fastLastCandle = fastReaction?.lastCandle || null;
  const fastPriorCandle = fastReaction?.priorCandle || null;

  const last = barPartsForPullbackReaction(
    fastLastCandle || bars[bars.length - 1] || {}
  );

  const prev = barPartsForPullbackReaction(
    fastPriorCandle || bars[bars.length - 2] || {}
  );

  const usedFastReactionCandles =
    fastLastCandle != null || fastPriorCandle != null;

  const usedTenMinuteFallback = usedFastReactionCandles !== true;

  const flags = volumeContext?.flags || {};
  const volumeReasonCodes = Array.isArray(volumeContext?.reasonCodes)
    ? volumeContext.reasonCodes
    : [];

  const volumeScore = Number(volumeContext?.volumeScore ?? 0);
  const volumeConfirmed = volumeContext?.volumeConfirmed === true;

  const relativeVolume = Number(flags?.relativeVolume ?? 0);
  const highVolumeCandles = Number(flags?.highVolumeCandles ?? 0);
  const volumeTrend = flags?.volumeTrend || null;

  const volumeExpansion =
    flags?.volumeExpansion === true ||
    volumeReasonCodes.includes("BURST_VOLUME_ABOVE_1_35_AVG") ||
    volumeScore >= 10 ||
    relativeVolume >= 1.35;

  const absorptionRisk = flags?.absorptionRisk === true;
  const climacticRisk = flags?.climacticVolume === true;

  const intendedDirection = String(
    fastReaction.direction || fastReaction.fastReactionDirection || "NEUTRAL"
  ).toUpperCase();

  const fastReactionState = String(
    fastReaction.state || fastReaction.fastReactionState || "UNKNOWN"
  ).toUpperCase();

  const fastReactionQuality = String(
    fastReaction.quality || fastReaction.fastReactionQuality || "UNKNOWN"
  ).toUpperCase();

  const currentPrice =
    validPrice(fastReaction?.currentPrice) ??
    validPrice(fastReaction?.lastCandle?.close) ??
    validPrice(fastReaction?.current) ??
    validPrice(fastReaction?.price) ??
    validPrice(fastReaction?.imbalance?.currentPrice) ??
    validPrice(patchedConfluence?.price) ??
    validPrice(patchedConfluence?.currentPrice) ??
    null;

  const rawImbalance =
    fastReaction.imbalance ||
    fastReaction.zone ||
    fastReaction.activeImbalance ||
    null;

  const imbalanceLo = toNum(rawImbalance?.lo);
  const imbalanceHi = toNum(rawImbalance?.hi);
  const imbalanceMid =
    toNum(rawImbalance?.mid) ??
    (
      imbalanceLo != null && imbalanceHi != null
        ? Number(((imbalanceLo + imbalanceHi) / 2).toFixed(2))
        : null
    );

  const insideImbalance =
    fastReaction.insideImbalance === true ||
    fastReaction.inside === true ||
    (
      currentPrice != null &&
      imbalanceLo != null &&
      imbalanceHi != null &&
      currentPrice >= Math.min(imbalanceLo, imbalanceHi) &&
      currentPrice <= Math.max(imbalanceLo, imbalanceHi)
    );

  const nearImbalance =
    insideImbalance ||
    fastReaction.nearImbalance === true ||
    fastReaction.near === true;

  const distancePts =
    insideImbalance
      ? 0
      : currentPrice != null && imbalanceLo != null && imbalanceHi != null
      ? currentPrice < Math.min(imbalanceLo, imbalanceHi)
        ? Number((Math.min(imbalanceLo, imbalanceHi) - currentPrice).toFixed(2))
        : Number((currentPrice - Math.max(imbalanceLo, imbalanceHi)).toFixed(2))
      : null;

  const greenCandle =
    last.open != null &&
    last.close != null &&
    last.close > last.open;

  const redCandle =
    last.open != null &&
    last.close != null &&
    last.close < last.open;

  const higherClose =
    prev.close != null &&
    last.close != null &&
    last.close > prev.close;

  const lowerClose =
    prev.close != null &&
    last.close != null &&
    last.close < prev.close;

  const priorHighReclaimed =
    prev.high != null &&
    last.close != null &&
    last.close > prev.high;

  const reclaimLike =
    greenCandle &&
    (
      higherClose ||
      priorHighReclaimed ||
      fastReactionState.includes("RECLAIM") ||
      fastReactionState.includes("BREAKING_ABOVE")
    );

  const supportsFastReactionDirection =
    intendedDirection === "LONG"
      ? (
          greenCandle &&
          (higherClose || priorHighReclaimed || fastReactionState === "HELD_LEVEL")
        )
      : intendedDirection === "SHORT"
      ? (
          redCandle &&
          lowerClose
        )
      : false;

  const participationImproving =
    volumeTrend === "EXPANDING" ||
    relativeVolume >= 1.25 ||
    volumeExpansion === true ||
    highVolumeCandles >= 1;

  const reclaimVolumeConfirmed =
    intendedDirection === "LONG" &&
    reclaimLike &&
    participationImproving &&
    volumeTrend !== "FADING" &&
    absorptionRisk !== true &&
    climacticRisk !== true;

  const holdVolumeConfirmed =
    intendedDirection === "LONG" &&
    fastReactionState === "HELD_LEVEL" &&
    insideImbalance &&
    fastReactionQuality === "STRONG" &&
    participationImproving &&
    volumeTrend !== "FADING" &&
    absorptionRisk !== true &&
    climacticRisk !== true;

  const rejectionVolumeConfirmed =
    intendedDirection === "SHORT" &&
    redCandle &&
    lowerClose &&
    participationImproving &&
    volumeTrend !== "FADING";

  const strongRedVolumeAgainstLong =
    intendedDirection === "LONG" &&
    redCandle &&
    lowerClose &&
    (
      volumeExpansion ||
      highVolumeCandles >= 2 ||
      volumeScore >= 10 ||
      relativeVolume >= 1.35
    );

  const strongGreenRejectionAgainstShort =
    intendedDirection === "SHORT" &&
    greenCandle &&
    higherClose &&
    (
      volumeExpansion ||
      highVolumeCandles >= 2 ||
      volumeScore >= 10 ||
      relativeVolume >= 1.35
    );

  const highVolumeNoProgress =
    (
      volumeExpansion ||
      highVolumeCandles >= 2 ||
      volumeScore >= 10 ||
      relativeVolume >= 1.35
    ) &&
    supportsFastReactionDirection !== true &&
    reclaimVolumeConfirmed !== true &&
    holdVolumeConfirmed !== true;

  const absorptionRiskAgainstTrade =
    absorptionRisk === true &&
    supportsFastReactionDirection !== true;

  const climacticAgainstTrade =
    climacticRisk === true &&
    supportsFastReactionDirection !== true;

  const hardBlocked =
    strongRedVolumeAgainstLong ||
    strongGreenRejectionAgainstShort ||
    highVolumeNoProgress ||
    absorptionRiskAgainstTrade ||
    climacticAgainstTrade;

  let allowed = false;
  let downgradeOnly = true;
  let participationState = "NO_FAST_IMBALANCE_PARTICIPATION";
  let participationQuality = "WEAK";
  let grade = "D";
  let risk = "WAIT_FOR_PARTICIPATION";
  let direction = "NEUTRAL";

  const blockers = [];
  const reasonCodes = [
    "PAPER_ONLY_RESEARCH_LANE",
    "ENGINE4_FAST_IMBALANCE_PARTICIPATION",
    "FAST_IMBALANCE_WATCH",
    "ENGINE3_FAST_REACTION_CONSUMED",
    "NO_REAL_PERMISSION_CREATED",
    "NO_EXECUTION",
    "ENGINE6_FINAL_PAPER_APPROVAL_REQUIRED",
  ];

  if (hardBlocked) {
    allowed = false;
    downgradeOnly = false;
    participationState = "VOLUME_RISK_PRESENT";
    participationQuality = "RISK";
    grade = "F";
    risk = "DANGEROUS_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("FAST_IMBALANCE_PARTICIPATION_HARD_BLOCKED");
    reasonCodes.push("PAPER_TRADE_BLOCKED_BY_ENGINE4");

    if (strongRedVolumeAgainstLong) reasonCodes.push("STRONG_RED_VOLUME_AGAINST_LONG");
    if (strongGreenRejectionAgainstShort) reasonCodes.push("STRONG_GREEN_REJECTION_AGAINST_SHORT");
    if (highVolumeNoProgress) reasonCodes.push("HIGH_VOLUME_NO_PROGRESS_AGAINST_TRADE");
    if (absorptionRiskAgainstTrade) reasonCodes.push("ABSORPTION_RISK_AGAINST_TRADE");
    if (climacticAgainstTrade) reasonCodes.push("CLIMACTIC_AGAINST_TRADE");
  } else if (rejectionVolumeConfirmed) {
    allowed = true;
    downgradeOnly = true;
    participationState = "SHORT_REJECTION_VOLUME_CONFIRMED";
    participationQuality = "MIXED";
    grade = "B";
    risk = climacticRisk === true
      ? "CLIMACTIC_BUT_DIRECTIONAL_PAPER_ONLY"
      : "ACCEPTABLE_FOR_FAST_PAPER";
    direction = intendedDirection;

    reasonCodes.push("SHORT_REJECTION_VOLUME_CONFIRMED");
    reasonCodes.push("FAST_REJECTION_VOLUME_CONFIRMED");
    reasonCodes.push("ENGINE3_SHORT_REJECTION_CONFIRMED_BY_FAST_VOLUME");
    reasonCodes.push("PAPER_ONLY_ENGINE6_STILL_DECIDES");
  } else if (reclaimVolumeConfirmed) {
    allowed = true;
    downgradeOnly = false;
    participationState = "RECLAIM_VOLUME_CONFIRMED";
    participationQuality = "CLEAN";
    grade = "A";
    risk = "ACCEPTABLE_FOR_FAST_PAPER";
    direction = intendedDirection;

    reasonCodes.push("RECLAIM_VOLUME_CONFIRMED");
    reasonCodes.push("FAST_IMBALANCE_PAPER_ALLOWED");
  } else if (holdVolumeConfirmed) {
    allowed = true;
    downgradeOnly = true;
    participationState = "PULLBACK_HOLD_VOLUME_OK";
    participationQuality = "CLEAN";
    grade = "B";
    risk = "ACCEPTABLE_FOR_FAST_PAPER";
    direction = intendedDirection;

    reasonCodes.push("PULLBACK_HOLD_VOLUME_OK");
    reasonCodes.push("FAST_IMBALANCE_PAPER_ALLOWED");
  } else if (
    participationImproving &&
    supportsFastReactionDirection &&
    fastReactionQuality === "STRONG"
  ) {
    allowed = true;
    downgradeOnly = true;
    participationState = "PARTICIPATION_IMPROVING";
    participationQuality = "MIXED";
    grade = "B";
    risk = "ACCEPTABLE_FOR_FAST_PAPER";
    direction = intendedDirection;

    reasonCodes.push("PARTICIPATION_IMPROVING");
    reasonCodes.push("FAST_IMBALANCE_PAPER_ALLOWED");
  } else if (
    fastReactionState === "HELD_LEVEL" &&
    fastReactionQuality === "GOOD"
  ) {
    allowed = false;
    downgradeOnly = true;
    participationState = "LOW_VOLUME_HOLD";
    participationQuality = "MIXED";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("FAST_IMBALANCE_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("ENGINE3_HELD_LEVEL_CONDITIONAL");
    reasonCodes.push("WAIT_FOR_RECLAIM_VOLUME");
  } else if (volumeTrend === "FADING") {
    allowed = false;
    downgradeOnly = false;
    participationState = "WEAK_FADING_PARTICIPATION";
    participationQuality = "WEAK";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("FAST_IMBALANCE_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("WEAK_FADING_PARTICIPATION");
    reasonCodes.push("PARTICIPATION_NOT_READY_FOR_PAPER");
  } else if (relativeVolume < 0.9) {
    allowed = false;
    downgradeOnly = true;
    participationState = "WEAK_LOW_VOLUME_PARTICIPATION";
    participationQuality = "WEAK";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("FAST_IMBALANCE_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("LOW_RELATIVE_VOLUME_FAST_MODE_BACKGROUND");
    reasonCodes.push("PARTICIPATION_NOT_READY_FOR_PAPER");
  } else {
    allowed = false;
    downgradeOnly = true;
    participationState = "NO_FAST_IMBALANCE_PARTICIPATION";
    participationQuality = "WEAK";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("FAST_IMBALANCE_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("PARTICIPATION_NOT_READY_FOR_PAPER");
  }

  return {
    active: true,
    engine: "engine4.fastImbalanceParticipation.v1",
    mode: "FAST_IMBALANCE_WATCH",
    fastMode: true,
    paperOnly: true,
    researchOnly: true,

    source: "confluence.context.reaction.engine3FastImbalanceReaction",
    waveContext,
    allowed,
    hardBlocked,
    downgradeOnly,

    intendedDirection,
    direction,

    participationState,
    participationQuality,
    grade,
    risk,

    currentPrice,

    imbalance: {
      lo: imbalanceLo,
      hi: imbalanceHi,
      mid: imbalanceMid,
      distancePts,
      near: nearImbalance,
      inside: insideImbalance,
    },

    volumeScore,
    relativeVolume: Number.isFinite(relativeVolume) ? relativeVolume : 0,
    volumeTrend,
    highVolumeCandles,
    volumeExpansion,
    volumeConfirmed,

    currentBarVolume: last.volume ?? null,
    priorBarVolume: prev.volume ?? null,
    currentVsPriorVolumeRatio:
      last.volume != null && prev.volume != null && Number(prev.volume) > 0
        ? Number((Number(last.volume) / Number(prev.volume)).toFixed(2))
        : null,
    volumeIncreasing:
      last.volume != null && prev.volume != null
        ? Number(last.volume) > Number(prev.volume)
        : false,
    recentBarsUsed: Array.isArray(bars) ? bars.length : null,
    usedFastReactionCandles,
    usedTenMinuteFallback,

    fastReactionState,
    fastReactionQuality,
    fastReactionDirection: intendedDirection,

    supportsFastReactionDirection,
    participationImproving,
    reclaimVolumeConfirmed,
    rejectionVolumeConfirmed,
    highVolumeNoProgress,
    absorptionRisk,
    climacticRisk,

    requiresEngine6PaperApproval: true,
    noRealPermissionCreated: true,
    noPermissionCreated: true,
    noExecution: true,

    blockers,
    reasonCodes,
  };
}

function attachEngine4FastImbalanceParticipationToConfluence({
  patchedConfluence,
  engine22WaveStrategy = null,
  bars = [],
}) {
 const fastImbalanceParticipation = buildEngine4FastImbalanceParticipation({
   patchedConfluence,
   engine22WaveStrategy,
   bars,
 });

  if (!fastImbalanceParticipation) return patchedConfluence;

  patchedConfluence.context = patchedConfluence.context || {};
  patchedConfluence.context.volume = {
    ...(patchedConfluence.context.volume || {}),
    engine4FastImbalanceParticipation: fastImbalanceParticipation,
  };

  return patchedConfluence;
}

function buildEngine4CurrentScalpParticipation({
  patchedConfluence,
  engine22WaveStrategy = null,
  engine26StructuralContext = null,
  bars = [],
} = {}) {
  const reactionContext = patchedConfluence?.context?.reaction || null;
  const volumeContext = patchedConfluence?.context?.volume || null;
  const waveContext = buildEngine4WaveContextFromDegreeStates(engine22WaveStrategy);
  const locationContext = engine26StructuralContext?.locationContext || null;

  const insideShortWatchZoneAcceptanceTest =
    locationContext?.active === true &&
    locationContext?.locationRead === "INSIDE_SHORT_WATCH_ZONE_ACCEPTANCE_TEST" &&
    locationContext?.handoff?.engine4ShouldTreatInsideShortZoneAs ===
      "WAIT_FOR_DIRECTIONAL_PARTICIPATION";

  const shortTriggerLevel = validPrice(locationContext?.shortTriggerLevel);
  const locationInvalidationLevel = validPrice(locationContext?.invalidationLevel);

  const fastReaction =
    reactionContext?.engine3FastImbalanceReaction || null;

  const paperReaction =
    reactionContext?.paperScalpReaction || null;

  const currentLevelAction =
    reactionContext?.currentLevelAction ||
    paperReaction?.currentLevelAction ||
    null;

  const sourceReaction =
    fastReaction?.active === true
      ? fastReaction
      : paperReaction?.active === true
      ? paperReaction
      : currentLevelAction?.active === true
      ? currentLevelAction
      : null;

  const sourceName =
    fastReaction?.active === true
      ? "confluence.context.reaction.engine3FastImbalanceReaction"
      : paperReaction?.active === true
      ? "confluence.context.reaction.paperScalpReaction"
      : currentLevelAction?.active === true
      ? "confluence.context.reaction.currentLevelAction"
      : "marketMeter.layers.emaPosture.tenMinute.bars";

  const lastRaw =
    sourceReaction?.lastCandle ||
    sourceReaction?.currentLevelAction?.lastCandle ||
    currentLevelAction?.lastCandle ||
    bars[bars.length - 1] ||
    {};

  const prevRaw =
    sourceReaction?.priorCandle ||
    sourceReaction?.currentLevelAction?.priorCandle ||
    currentLevelAction?.priorCandle ||
    bars[bars.length - 2] ||
    {};

  const last = barPartsForPullbackReaction(lastRaw);
  const prev = barPartsForPullbackReaction(prevRaw);

  const flags = volumeContext?.flags || {};
  const volumeReasonCodes = Array.isArray(volumeContext?.reasonCodes)
    ? volumeContext.reasonCodes
    : [];

  const volumeScore = Number(volumeContext?.volumeScore ?? 0);
  const volumeConfirmed = volumeContext?.volumeConfirmed === true;

  const relativeVolume = Number(flags?.relativeVolume ?? 0);
  const highVolumeCandles = Number(flags?.highVolumeCandles ?? 0);
  const volumeTrend = flags?.volumeTrend || null;

  const currentBarVolume = last.volume ?? null;
  const priorBarVolume = prev.volume ?? null;

  const currentVsPriorVolumeRatio =
    currentBarVolume != null &&
    priorBarVolume != null &&
    Number(priorBarVolume) > 0
      ? Number((Number(currentBarVolume) / Number(priorBarVolume)).toFixed(2))
      : null;

  const volumeIncreasing =
    currentBarVolume != null &&
    priorBarVolume != null
      ? Number(currentBarVolume) > Number(priorBarVolume)
      : false;

  const volumeExpansion =
    flags?.volumeExpansion === true ||
    volumeReasonCodes.includes("BURST_VOLUME_ABOVE_1_35_AVG") ||
    volumeScore >= 10 ||
    relativeVolume >= 1.35 ||
    currentVsPriorVolumeRatio >= 1.25;

  const absorptionRisk = flags?.absorptionRisk === true;
  const climacticRisk = flags?.climacticVolume === true;

  const intendedDirection = String(
    sourceReaction?.direction ||
      paperReaction?.direction ||
      currentLevelAction?.direction ||
      "NEUTRAL"
  ).toUpperCase();

  const reactionState = String(
    sourceReaction?.state ||
      currentLevelAction?.state ||
      "NO_SCALP_REACTION"
  ).toUpperCase();

  const reactionQuality = String(
    sourceReaction?.quality ||
      currentLevelAction?.quality ||
      "WEAK"
  ).toUpperCase();

  const currentPrice =
    validPrice(sourceReaction?.currentPrice) ??
    validPrice(sourceReaction?.fastImbalanceReaction?.currentPrice) ??
    validPrice(sourceReaction?.fastImbalanceReaction?.lastCandle?.close) ??
    validPrice(sourceReaction?.currentLevelAction?.currentPrice) ??
    validPrice(sourceReaction?.currentLevelAction?.lastCandle?.close) ??
    validPrice(currentLevelAction?.currentPrice) ??
    validPrice(currentLevelAction?.lastCandle?.close) ??
    validPrice(last.close) ??
    validPrice(patchedConfluence?.price) ??
    validPrice(patchedConfluence?.currentPrice) ??
    null;

  const greenCandle =
    last.open != null &&
    last.close != null &&
    last.close > last.open;

  const redCandle =
    last.open != null &&
    last.close != null &&
    last.close < last.open;

  const higherClose =
    prev.close != null &&
    last.close != null &&
    last.close > prev.close;

  const lowerClose =
    prev.close != null &&
    last.close != null &&
    last.close < prev.close;

const longSupportingState =
  reactionState.includes("ACCEPTING") ||
  reactionState.includes("RECLAIM") ||
  reactionState.includes("HELD") ||
  reactionState.includes("DIP_BOUGHT") ||
  reactionState.includes("SELLERS_TRAPPED");

const shortSupportingState =
  reactionState.includes("REJECTING") ||
  reactionState.includes("FAILING") ||
  reactionState.includes("FAILED_RECLAIM") ||
  reactionState.includes("LOST") ||
  reactionState.includes("BREAKOUT_FAILING");

const supportsDirection =
  intendedDirection === "LONG"
    ? longSupportingState || (greenCandle && higherClose)
    : intendedDirection === "SHORT"
    ? shortSupportingState || (redCandle && lowerClose)
    : false;

const againstDirection =
  intendedDirection === "LONG"
    ? redCandle && lowerClose && !longSupportingState
    : intendedDirection === "SHORT"
    ? greenCandle && higherClose && !shortSupportingState
    : false;

  const participationImproving =
    volumeIncreasing === true ||
    volumeExpansion === true ||
    currentVsPriorVolumeRatio >= 1.15 ||
    relativeVolume >= 1.0 ||
    highVolumeCandles >= 1;

  const highVolumeNoProgress =
    volumeExpansion === true &&
    supportsDirection !== true;

  const shortRejectionState =
    reactionState.includes("BREAKOUT_FAILING") ||
    reactionState.includes("REJECTING") ||
    reactionState.includes("FAILED_RECLAIM") ||
    reactionState.includes("LOST");

  const shortDirectionalClimax =
    intendedDirection === "SHORT" &&
    shortRejectionState === true &&
    supportsDirection === true &&
    againstDirection !== true &&
    volumeExpansion === true &&
    (
      volumeConfirmed === true ||
      relativeVolume >= 1.35 ||
      currentVsPriorVolumeRatio >= 1.5
    ) &&
    absorptionRisk !== true;
  const reclaimedAboveShortInvalidation =
    locationContext?.active === true &&
    locationContext?.locationRead === "SHORT_WATCH_RECLAIM_INVALIDATION_RISK" &&
    locationContext?.recentBehavior?.reclaimedAboveZone === true &&
    intendedDirection === "LONG" &&
    locationInvalidationLevel != null &&
    currentPrice != null &&
    currentPrice > locationInvalidationLevel &&
    supportsDirection === true &&
    againstDirection !== true &&
    absorptionRisk !== true;

  const longBounceInsideShortWatchZone =
    insideShortWatchZoneAcceptanceTest === true &&
    intendedDirection === "LONG" &&
    reclaimedAboveShortInvalidation !== true;  

  const climacticHardBlock =
    climacticRisk === true &&
    shortDirectionalClimax !== true &&
    longBounceInsideShortWatchZone !== true &&
    reclaimedAboveShortInvalidation !== true;

  const hardBlocked =
    absorptionRisk === true ||
    climacticHardBlock === true ||
    highVolumeNoProgress === true ||
    (
      againstDirection === true &&
      (
        volumeExpansion === true ||
        currentVsPriorVolumeRatio >= 1.25 ||
        relativeVolume >= 1.25 ||
        highVolumeCandles >= 1
      )
    );
  let allowed = false;
  let downgradeOnly = true;
  let participationState = "WAIT_FOR_PARTICIPATION";
  let participationQuality = "WEAK";
  let grade = "D";
  let risk = "WAIT_FOR_PARTICIPATION";
  let direction = "NEUTRAL";

  const blockers = [];
  const reasonCodes = [
    "PAPER_ONLY_RESEARCH_LANE",
    "ENGINE4_CURRENT_SCALP_PARTICIPATION",
    "CURRENT_SCALP_VOLUME_READ",
    "NO_REAL_PERMISSION_CREATED",
    "NO_EXECUTION",
    "ENGINE6_FINAL_PAPER_APPROVAL_REQUIRED",
  ];

  if (hardBlocked) {
    allowed = false;
    downgradeOnly = false;
    participationState = "CURRENT_SCALP_VOLUME_RISK";
    participationQuality = "RISK";
    grade = "F";
    risk = "DANGEROUS_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("ENGINE4_CURRENT_SCALP_VOLUME_HARD_BLOCKED");
    reasonCodes.push("CURRENT_SCALP_VOLUME_RISK_PRESENT");

    if (absorptionRisk) reasonCodes.push("ABSORPTION_RISK");
    if (climacticRisk) reasonCodes.push("CLIMACTIC_RISK");
    if (highVolumeNoProgress) reasonCodes.push("HIGH_VOLUME_NO_PROGRESS");
    if (againstDirection) reasonCodes.push("VOLUME_AGAINST_TRADE_DIRECTION");
  } else if (longBounceInsideShortWatchZone) {
    allowed = false;
    downgradeOnly = true;
    participationState = "INSIDE_SHORT_WATCH_ZONE_ACCEPTANCE_TEST";
    participationQuality = "MIXED";
    grade = "D";
    risk = "WAIT_FOR_DIRECTIONAL_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("ENGINE26_SHORT_WATCH_ZONE_ACCEPTANCE_TEST");
    reasonCodes.push("ENGINE26_LOCATION_CONTEXT_CONSUMED");
    reasonCodes.push("INSIDE_SHORT_WATCH_ZONE_ACCEPTANCE_TEST");
    reasonCodes.push("BOUNCE_INSIDE_SHORT_WATCH_ZONE_NOT_LONG_PERMISSION");
    reasonCodes.push("WAIT_FOR_FAILED_ACCEPTANCE_OR_LEVEL_LOSS");
    if (shortTriggerLevel != null) {
      reasonCodes.push("SHORT_TRIGGER_LEVEL_DEFINED");
    }
    if (locationInvalidationLevel != null) {
      reasonCodes.push("SHORT_INVALIDATION_LEVEL_DEFINED");
    }
  } else if (reclaimedAboveShortInvalidation) {
    allowed = false;
    downgradeOnly = true;
    participationState = "BUYER_RECLAIM_ABOVE_SHORT_INVALIDATION";
    participationQuality = "MIXED";
    grade = "C";
    risk = "SHORT_WATCH_INVALIDATION_WAIT_FOR_HOLD";
    direction = "NEUTRAL";

    blockers.push("ENGINE26_SHORT_WATCH_RECLAIM_INVALIDATION_RISK");
    reasonCodes.push("ENGINE26_LOCATION_CONTEXT_CONSUMED");
    reasonCodes.push("BUYER_RECLAIM_ABOVE_SHORT_INVALIDATION");
    reasonCodes.push("SHORT_WATCH_WEAKENING_WAIT_FOR_HOLD");
    reasonCodes.push("CLIMACTIC_VOLUME_NOT_HARD_BLOCKED_DIRECTIONAL_RECLAIM");

  } else if (shortDirectionalClimax) {
    allowed = true;
    downgradeOnly = true;
    participationState = "SHORT_REJECTION_VOLUME_CONFIRMED";
    participationQuality = "MIXED";
    grade = "B";
    risk = climacticRisk === true
      ? "CLIMACTIC_BUT_DIRECTIONAL_PAPER_ONLY"
      : "ACCEPTABLE_FOR_PAPER_REVIEW";
    direction = intendedDirection;

    reasonCodes.push("SHORT_REJECTION_VOLUME_CONFIRMED");
    reasonCodes.push("CLIMACTIC_VOLUME_DIRECTIONALLY_CONFIRMED");
    reasonCodes.push("ENGINE3_SHORT_REJECTION_CONFIRMED_BY_VOLUME");
    reasonCodes.push("PAPER_ONLY_ENGINE6_STILL_DECIDES");
  
  } else if (
    supportsDirection &&
    participationImproving &&
    ["GOOD", "STRONG"].includes(reactionQuality)
  ) {
    allowed = true;
    downgradeOnly = true;
    participationState = "CURRENT_SCALP_PARTICIPATION_OK";
    participationQuality = "MIXED";
    grade = reactionQuality === "STRONG" ? "B" : "C";
    risk = "ACCEPTABLE_FOR_PAPER_REVIEW";
    direction = intendedDirection;

    reasonCodes.push("CURRENT_SCALP_PARTICIPATION_SUPPORTS_DIRECTION");
    reasonCodes.push("PARTICIPATION_IMPROVING");
    
  } else if (supportsDirection) {
    allowed = false;
    downgradeOnly = true;
    participationState = "PRICE_ACTION_OK_VOLUME_NOT_READY";
    participationQuality = "WEAK";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("ENGINE4_CURRENT_SCALP_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("PRICE_ACTION_SUPPORTS_DIRECTION");
    reasonCodes.push("VOLUME_NOT_READY");
  } else if (currentVsPriorVolumeRatio != null && currentVsPriorVolumeRatio < 0.9) {
    allowed = false;
    downgradeOnly = true;
    participationState = "WEAK_LOW_VOLUME_PARTICIPATION";
    participationQuality = "WEAK";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("ENGINE4_CURRENT_SCALP_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("CURRENT_VOLUME_BELOW_PRIOR_VOLUME");
  } else {
    allowed = false;
    downgradeOnly = true;
    participationState = "NO_CURRENT_SCALP_PARTICIPATION";
    participationQuality = "WEAK";
    grade = "D";
    risk = "WAIT_FOR_PARTICIPATION";
    direction = "NEUTRAL";

    blockers.push("ENGINE4_CURRENT_SCALP_PARTICIPATION_NOT_CONFIRMED");
    reasonCodes.push("PARTICIPATION_NOT_READY_FOR_PAPER");
  }

  return {
    active: true,
    engine: "engine4.currentScalpParticipation.v1",
    mode: "CURRENT_SCALP_VOLUME",
    paperOnly: true,
    researchOnly: true,

    source: sourceName,
    waveContext,
    allowed,
    hardBlocked,
    downgradeOnly,

    intendedDirection,
    direction,

    participationState,
    participationQuality,
    grade,
    risk,

    currentPrice,

    currentBarVolume,
    priorBarVolume,
    currentVsPriorVolumeRatio,
    volumeIncreasing,

    volumeScore,
    relativeVolume: Number.isFinite(relativeVolume) ? relativeVolume : 0,
    volumeTrend,
    highVolumeCandles,
    volumeExpansion,
    volumeConfirmed,

    fastImbalanceActive: fastReaction?.active === true,
    paperScalpActive: paperReaction?.active === true,
    currentLevelActionActive: currentLevelAction?.active === true,

    reactionState,
    reactionQuality,
    reactionDirection: intendedDirection,

    supportsDirection,
    againstDirection,
    participationImproving,
    highVolumeNoProgress,
    shortRejectionState,
    shortDirectionalClimax,
    climacticHardBlock,

    locationContext,
    insideShortWatchZoneAcceptanceTest,
    shortTriggerLevel,
    locationInvalidationLevel,
    reclaimedAboveShortInvalidation,
    longBounceInsideShortWatchZone,

    absorptionRisk,
    climacticRisk,

    lastCandle: last,
    priorCandle: prev,

    requiresEngine6PaperApproval: true,
    noRealPermissionCreated: true,
    noPermissionCreated: true,
    noExecution: true,

    blockers,
    reasonCodes,
  };
}

function attachEngine4CurrentScalpParticipationToConfluence({
  patchedConfluence,
  engine22WaveStrategy = null,
  engine26StructuralContext = null,
  bars = [],
}) {
  const currentScalpParticipation = buildEngine4CurrentScalpParticipation({
    patchedConfluence,
    engine22WaveStrategy,
    engine26StructuralContext,
    bars,
  });

  if (!currentScalpParticipation) return patchedConfluence;

  patchedConfluence.context = patchedConfluence.context || {};
  patchedConfluence.context.volume = {
    ...(patchedConfluence.context.volume || {}),
    engine4CurrentScalpParticipation: currentScalpParticipation,
  };

  return patchedConfluence;
}

/* -----------------------------
   Build one strategy
------------------------------*/
async function processStrategy(
  s,
  momentum,
  marketMind,
  marketMeter,
  marketRegime,
  engine16,
  engine2State,
  spyReactionQuality = null,
  spyVolumeBehavior = null,
  engine25Context = null,
  previousSnapshot = null,
  evaluationTimeMs = null,
  engine3DiagnosticBars = null,
  engine22MicroW3EvidenceBars = [],
  engine22V3FiveMinuteBars = []
) {

let contextResp = null;
let engine1Context = null;

if (isFuturesSymbol(symbol)) {
  contextResp = await fetchJson(
    `${CORE_BASE}/api/v1/es-smz-shelves?symbol=${encodeURIComponent(symbol)}`,
    30000
  );

  engine1Context = normalizeEsEngine1Context(
    contextResp?.json || {
      ok: false,
      symbol,
      levels: [],
      meta: {},
      error: contextResp?.text || "no_es_context",
    }
  );
} else {
  contextResp = await fetchJson(
    `${CORE_BASE}/api/v1/engine5-context?symbol=${symbol}&tf=${s.tf}`,
    30000
  );

  engine1Context =
    contextResp?.json ||
    { ok: false, status: contextResp?.status || 0, error: contextResp?.text || "no_context" };
}

  const price = Number(engine1Context?.meta?.current_price ?? NaN);
  const strategyMode = modeFromStrategyId(s.strategyId);

  let execZoneRef = Number.isFinite(price)
    ? pickActiveExecutionZone(engine1Context, price)
    : null;

  let execZoneRefSource = "ACTIVE";

  if (!execZoneRef && strategyMode === "scalp") {
    const ns = engine1Context?.nearest?.shelf ?? null;
    if (ns && ns.lo != null && ns.hi != null) {
      execZoneRef = ns;
      execZoneRefSource = "NEAREST_SHELF_SCALP_REF";
    }
  }

  const zoneId = execZoneRef?.id ?? null;
  const zoneLo = execZoneRef?.lo ?? null;
  const zoneHi = execZoneRef?.hi ?? null;

  const fib = await fetchFibLevels({
    symbol,
    tf: s.tf,
    degree: s.degree,
    wave: s.wave,
  }).catch(() => ({
    ok: false,
    reason: "ENGINE2_UNAVAILABLE",
    message: "builder_fib_fetch_failed",
    meta: { symbol, tf: s.tf, degree: s.degree, wave: s.wave, generated_at_utc: null },
    anchors: null,
    signals: { invalidated: false, inRetraceZone: false, near50: false, tag: null },
  }));

  const reaction = await fetchReaction({
    symbol,
    tf: s.tf,
    strategyId: s.strategyId,
    zoneId,
    zoneLo,
    zoneHi,
  });

  const volume = await fetchVolume({
    symbol,
    tf: s.tf,
    zoneLo,
    zoneHi,
    mode: strategyMode,
  });

  let confluence = computeConfluenceScore({
    symbol,
    tf: s.tf,
    degree: s.degree,
    wave: s.wave,
    price: Number.isFinite(price) ? price : null,
    engine1Context,
    fib,
    reaction,
    volume,
    strategyId: s.strategyId,
    mode: strategyMode,
    zoneRefOverride: execZoneRef
      ? {
          id: execZoneRef.id ?? null,
          lo: execZoneRef.lo ?? null,
          hi: execZoneRef.hi ?? null,
          mid: execZoneRef.mid ?? null,
          strength: execZoneRef.strength ?? null,
          type: execZoneRef.type ?? null,
          zoneType:
            execZoneRefSource === "ACTIVE"
              ? (
                  engine1Context?.active?.negotiated ? "NEGOTIATED" :
                  engine1Context?.active?.shelf ? "SHELF" :
                  engine1Context?.active?.institutional ? "INSTITUTIONAL" :
                  null
                )
              : "SHELF",
        }
      : null,
    zoneRefSource: execZoneRefSource,
  });

  keepAliveNoZone(confluence);

  confluence.strategyId = confluence.strategyId ?? s.strategyId;
  confluence.mode = confluence.mode ?? strategyMode;
  confluence.zoneRefSource = confluence.zoneRefSource ?? execZoneRefSource;
  confluence.volumeState = confluence.volumeState ?? volumeStateFromEngine4(volume, execZoneRef);

  confluence.engine2 = confluence.engine2 || {};
  confluence.engine2.anchorTag = fib?.signals?.tag ?? null;
  confluence.engine2.invalidated = fib?.signals?.invalidated ?? false;
  confluence.engine2.inRetraceZone = fib?.signals?.inRetraceZone ?? false;
  confluence.engine2.near50 = fib?.signals?.near50 ?? false;
  confluence.engine2.request = { tf: s.tf, degree: s.degree, wave: s.wave };

  confluence.context = confluence.context || {};
  confluence.context.activeZone =
    confluence.context.activeZone ||
    (execZoneRef
      ? {
          id: execZoneRef.id ?? null,
          zoneType:
            execZoneRefSource === "ACTIVE"
              ? (
                  engine1Context?.active?.negotiated ? "NEGOTIATED" :
                  engine1Context?.active?.shelf ? "SHELF" :
                  engine1Context?.active?.institutional ? "INSTITUTIONAL" :
                  null
                )
              : "SHELF",
          lo: execZoneRef.lo ?? null,
          hi: execZoneRef.hi ?? null,
          mid: execZoneRef.mid ?? null,
          strength: execZoneRef.strength ?? null,
          source: execZoneRefSource,
        }
      : null);

  confluence.context.fib = {
    meta: fib?.meta ?? null,
    anchors: fib?.anchors?.waveMarks ?? fib?.anchors ?? null,
    signals: fib?.signals ?? null,
  };

  confluence.context.reaction = {
  stage: reaction?.stage ?? "IDLE",
  armed: reaction?.armed ?? false,
  reactionScore: Number(reaction?.reactionScore ?? 0),
  confirmed: reaction?.confirmed === true,
  structureState: reaction?.structureState ?? "HOLD",
  reasonCodes: Array.isArray(reaction?.reasonCodes) ? reaction.reasonCodes : [],
  waveReaction: reaction?.waveReaction || null,
};

  confluence.context.volume = {
    volumeScore: Number(volume?.volumeScore ?? 0),
    volumeConfirmed: volume?.volumeConfirmed === true,
    flags: volume?.flags ?? {},
    state: confluence.volumeState,
    reasonCodes: Array.isArray(volume?.reasonCodes) ? volume.reasonCodes : [],
  };

  confluence.context.engine1 = {
    meta: engine1Context?.meta ?? null,
    active: engine1Context?.active ?? null,
    nearest: engine1Context?.nearest ?? null,
    render: engine1Context?.render ?? null,
  };

const patchedConfluence =
  contextResp?.ok !== false && engine1Context
    ? applyNearAllowedZoneDisplay({ confluence, ctx: engine1Context })
    : confluence;

const engine5Analytics = buildEngine5Analytics(patchedConfluence);

const analytics = {
  engine5: engine5Analytics,
};

const zoneContext = buildZoneContext(
    engine1Context,
    patchedConfluence?.location || null
  );

  const permissionBody = {
    symbol,
    tf: s.tf,
    strategyType:
      patchedConfluence?.strategyType ||
      engine16?.strategyType ||
      "UNKNOWN",
    engine5: normalizeEngine5ForEngine6(patchedConfluence),
    marketMeter: null,
    marketRegime,
    zoneContext,
    intent: { action: "NEW_ENTRY" },
    };

  const permissionResp = await postJson(
    `${CORE_BASE}/api/v1/trade-permission`,
    permissionBody,
    30000
  );

  const permissionPreliminary =
  permissionResp?.json || {
    ok: false,
    status: permissionResp?.status || 0,
    error: permissionResp?.text || "no_permission",
  };

  const permissionV2Body = {
    symbol,
    strategyId: s.strategyId,
    market: marketMind,
    setup: {
      setupScore: Number(patchedConfluence?.scores?.total) || Number(patchedConfluence?.total) || 0,
      label: patchedConfluence?.scores?.label || patchedConfluence?.label || "D",
      invalid: Boolean(patchedConfluence?.invalid),
    },
  };

  const permissionV2Resp = await postJson(
    `${CORE_BASE}/api/v1/trade-permission-v2`,
    permissionV2Body,
    30000
  );

  const bucket = bucketForStrategyId(s.strategyId);
  const map = bucket ? ENGINE2_MAP[bucket] : null;

  let engine2 = null;
  if (map) {
    try {
      engine2 = await buildEngine2Block({
        symbol,
        degree: map.degree,
        tf: map.tf,
      });
    } catch {
      engine2 = {
        degree: map.degree,
        tf: map.tf,
        ok: false,
        waveRequested: null,
        fibScore: 0,
        invalidated: false,
        phase: "UNKNOWN",
        lastMark: null,
        nextMark: null,
        marksPresent: [],
        anchorTag: null,
        error: "ENGINE2_ATTACH_FAILED",
      };
    }
  }

  let engine22Scalp = null;
  let engine22WaveStrategy = null;
  let engine23Interpretation = null;

  let engine26GeneralLocation = null;
  let engine26LocationCandidate = null;
  let engine26LocationV3 = null;
  let engine26ReactionHandoff = null;
  let engine26GeometryHandoff = null;
  let engine26PrePermissionWatch = null;
  let engine26StructuralContext = null;
  const isEsIntradayScalp =
    String(symbol || "").toUpperCase() === "ES" &&
    s.strategyId === "intraday_scalp@10m";

const previousEngine3CanonicalDirection =
  isEsIntradayScalp
    ? previousSnapshot
        ?.strategies
        ?.[s.strategyId]
        ?.confluence
        ?.context
        ?.reaction
        ?.paperScalpReaction
        ?.direction ||
      "NEUTRAL"
    : null;

const engine3PersistentState =
  isEsIntradayScalp
    ? loadEngine3V5CanonicalState({
        symbol,
        strategyId: s.strategyId,
        laneId: "minute",
      })
    : null;

const previousEngine3V5Canonical =
  isEsIntradayScalp
    ? engine3PersistentState?.canonical || {
        direction: "NEUTRAL",
        candidateId: null,
      }
    : null;

const previousEngine3ReactionConfirmed =
  isEsIntradayScalp
    ? previousSnapshot
        ?.strategies
        ?.[s.strategyId]
        ?.confluence
        ?.context
        ?.reaction
        ?.paperScalpReaction
        ?.reactionConfirmed === true
    : false;
const previousEngine3EstablishedTripDirection =
  isEsIntradayScalp
    ? previousSnapshot
        ?.strategies
        ?.[s.strategyId]
        ?.confluence
        ?.context
        ?.reaction
        ?.paperScalpReaction
        ?.establishedTripDirection ||
      "NEUTRAL"
    : null;

const previousEngine3EstablishedTripCandidateId =
  isEsIntradayScalp
    ? previousSnapshot
        ?.strategies
        ?.[s.strategyId]
        ?.confluence
        ?.context
        ?.reaction
        ?.paperScalpReaction
        ?.establishedTripCandidateId ||
      null
    : null;

const strategy1TenMinuteCompletedBars =
  isEsIntradayScalp
    ? marketMeter
        ?.layers
        ?.emaPosture
        ?.tenMinute
        ?.completedBars || []
    : [];

const strategy1TenMinutePriorCompletedClose =
  isEsIntradayScalp &&
  strategy1TenMinuteCompletedBars.length >= 2
    ? barClose(
        strategy1TenMinuteCompletedBars[
          strategy1TenMinuteCompletedBars.length - 2
        ]
      )
    : null;

const strategy1TenMinuteCompletedClose =
  isEsIntradayScalp
    ? marketMeter
        ?.layers
        ?.emaPosture
        ?.tenMinute
        ?.close ??
      null
    : null;

const strategy1TenMinuteEma10 =
  isEsIntradayScalp
    ? marketMeter
        ?.layers
        ?.emaPosture
        ?.tenMinute
        ?.ema10 ??
      null
    : null;
  if (s.strategyId === "intraday_scalp@10m" && s.tf === "10m") {
    // Engine 22 Lifecycle source-of-truth handoff:
    // Build the FULL Engine 2 state here and pass that same object into
    // both the legacy scalp compatibility read and the new wave strategy.
    //
    // Do not rely on the per-strategy Engine 2 block named `engine2`.
    // Engine 22 lifecycle needs the full degree stack:
    // primary / intermediate / minor / minute / micro.
    // V3 is additive, read-only and derived from the existing checked-in
    // manual ES source; never from old Micro V2 storage or snapshots.
    const engine22V3Source = symbol === "ES"
      ? getActiveWaveStateMeta({symbol:"ES"}) : null;
    const engine22V3Bootstrap = engine22V3Source
      ? buildEngine22V3OwnerBootstrap({
          activeWaveState:{
            symbol:"ES",
            updatedAt:engine22V3Source.updatedAt,
            activeStructures:engine22V3Source.activeStructures,
          },
        }) : null;
    let engine22Engine2State = null;

    try {
      engine22Engine2State = await buildEngine2State(symbol);
    } catch (err) {
      console.error("[E22 ENGINE2 STATE BUILD ERROR]", err);
      engine22Engine2State = null;
    }

    try {
      engine22Scalp = computeEngine22ScalpOpportunity({
        symbol,
        strategyId: s.strategyId,
        tf: s.tf,
        engine16,
        reaction: patchedConfluence?.context?.reaction || null,
        waveReaction: reaction?.waveReaction || null,
        engine2State: engine22Engine2State,
        // Optional canonical V3 context from the existing upstream structural owner.
        // No fallback to projections, previous snapshots, or invented marks.
        // V3 remains a read-only sidecar until Manager acceptance.
        marketMind,
        marketMeter,

        reactionContext:
          patchedConfluence?.context?.reaction ||
          spyReactionQuality?.engine3Reaction ||
          spyReactionQuality ||
          null,

        volumeContext:
          patchedConfluence?.context?.volume ||
          spyVolumeBehavior?.engine4Volume ||
          spyVolumeBehavior ||
          null,

        engine1Context,
      });
    } catch (err) {
      console.error("[E22 PRE-ENGINE15 SCALP ERROR]", err);

      engine22Scalp = {
        ok: false,
        engine: "engine22.scalpOpportunity.v5.2",
        active: false,
        mode: "OBSERVATION_ONLY",
        symbol,
        strategyId: s.strategyId,
        tf: s.tf,
        state: "ENGINE22_PRE_ENGINE15_ERROR",
        status: "NO_SCALP",
        readiness: "WAIT",
        setupType: "ENGINE22_PRE_ENGINE15_ERROR",
        type: "ENGINE22_PRE_ENGINE15_ERROR",
        direction: "NONE",
        needs: "FIX_ENGINE22_PRE_ENGINE15_ERROR",
        allowLongEntry: false,
        allowShort: false,
        allowShortEntry: false,
        triggerConfirmed: false,
        reasonCodes: ["ENGINE22_PRE_ENGINE15_SCALP_FAILED"],
        debug: {
          error: String(err?.message || err),
          stack: String(err?.stack || ""),
        },
      };
    }

    try {
      engine22WaveStrategy = buildEngine22WaveStrategy({
        symbol,
        strategyId: s.strategyId,
        tf: s.tf,
        engine2State: engine22Engine2State,
        // V3 display-only canonical source. No change to legacy trading contracts.
        engine22V3Canonical: engine22V3Bootstrap?.available === true
          ? engine22V3Bootstrap.canonical : null,

        // IMPORTANT:
        // Pre-Engine15 build. Engine 22 waveOpportunity must be independent
        // from Engine 15. TradeDecision/timeline can be enriched later.
        engine15: null,

        engine16,
        marketMeter,
        regimeLayers: engine22Scalp?.regimeLayers || null,

        // Engine 22F read-only supportive context.
        // Used only for WATCH -> ARMING lifecycle.
        // Must not create READY, GO, ALLOW, or execution.
        engine25Context,
        marketRegime,
        marketMeterContext: marketMind || null,
        engine5: engine5Analytics || patchedConfluence || null,

        reactionContext:
          patchedConfluence?.context?.reaction ||
          spyReactionQuality?.engine3Reaction ||
          spyReactionQuality ||
          null,

        volumeContext:
          patchedConfluence?.context?.volume ||
          spyVolumeBehavior?.engine4Volume ||
          spyVolumeBehavior ||
          null,

        breakoutContext: engine22Scalp?.breakoutContext || null,

        evaluationTimeMs,
        microW3EvidenceBars: engine22MicroW3EvidenceBars,
        engine22V3BarsByTf: {
          "5m": engine22V3FiveMinuteBars,
          "10m": marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
          "1h": marketMeter?.layers?.emaPosture?.oneHour?.bars || [],
          "4h": marketMeter?.layers?.emaPosture?.fourHour?.bars || [],
          "1d": marketMeter?.layers?.emaPosture?.daily?.bars || [],
        },
        previousOwnerWavelength: previousSnapshot?.strategies?.[s.strategyId]
          ?.engine22WaveStrategy?.currentWavelength || null,
        ownerPriceTouchStorePath: process.env.ENGINE22_OWNER_PRICE_TOUCH_PATH ||
          "/var/data/replay/engine22-owner-price-touches.json",
        previousMicroSequence: previousSnapshot?.strategies?.[s.strategyId]?.engine22WaveStrategy?.currentWavelength?.degrees?.micro?.microSequence || null,
        barsByTf: {
          "5m": engine3DiagnosticBars?.fiveMinute?.ok === true ? (engine3DiagnosticBars.fiveMinute.bars || []) : [],
          "10m": marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
          "1h": marketMeter?.layers?.emaPosture?.oneHour?.bars || [],
          "4h": marketMeter?.layers?.emaPosture?.fourHour?.bars || [],
          "1d": marketMeter?.layers?.emaPosture?.daily?.bars || [],
        },
      });

      engine22WaveStrategy =
        applyEngine22CurrentLifecycleStateContract(engine22WaveStrategy);
attachEngine22PullbackReactionToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
});

attachEngine22LifecycleReactionToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
});

attachCurrentLevelActionToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  engine25Context,
  engine1Context,

  strategy1CandleDirection: isEsIntradayScalp,
  
  bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
  bars30m: [],
  evaluationTimeMs,
});

attachEngine4FastImbalanceParticipationToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
});

attachEngine4CurrentScalpParticipationToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
});

engine22WaveStrategy = {
  ...engine22WaveStrategy,
  currentLifecycleState: enrichCurrentLifecycleWithLivePriceAction({
    currentLifecycleState: engine22WaveStrategy?.currentLifecycleState || null,
    currentLevelAction:
      patchedConfluence?.context?.reaction?.currentLevelAction || null,
  }),
};

attachEngine22LifecycleParticipationToConfluence({
  patchedConfluence,
  engine22WaveStrategy,
  bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
});
attachEngine4AuthorizedReactionParticipation({
  patchedConfluence,
});      
    } catch (err) {
      console.error("[E22 PRE-ENGINE15 WAVE ERROR]", err);

      engine22WaveStrategy = {
        ok: false,
        engine: "engine22.waveStrategy.v1",
        mode: "READ_ONLY",
        symbol,
        strategyId: s.strategyId,
        tf: s.tf,
        state: "ENGINE22_PRE_ENGINE15_WAVE_ERROR",
        reasonCodes: ["ENGINE22_PRE_ENGINE15_WAVE_FAILED"],
        // Rule C1: Engine 22 failed -> count gate UNKNOWN (also stops a previous snapshot's gate being carried over).
        // ES: tracked as an UNKNOWN episode with the debounced phone alert (same store / alert path as the builder).
        // P16: stand-down block + reminders also when the build failed (gate UNKNOWN; Sentinel #744 follow-up).
        ...(String(symbol || "").toUpperCase() === "ES"
          ? (({ gate, standDown }) => ({ countGate: gate, ...(standDown ? { standDown } : {}) }))(unavailableCountGateAndStandDownV1({
            reason: "ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs, bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [] }))
          : { countGate: countGateUnavailableV1("ENGINE22_WAVE_BUILD_FAILED", evaluationTimeMs) }),
        waveOpportunity: {
          ok: false,
          engine: "engine22.waveOpportunity.v1",
          symbol,
          strategyId: s.strategyId,
          active: false,
          setupFamily: "ELLIOTT_WAVE",
          setupType: "NONE",
          rawSetup: "ENGINE22_PRE_ENGINE15_WAVE_ERROR",
          degree: "unknown",
          direction: "NONE",
          readiness: "NO_SETUP",
          timing: "UNKNOWN",
          chaseRisk: "UNKNOWN",
          needs: ["FIX_ENGINE22_PRE_ENGINE15_WAVE_ERROR"],
          reasonCodes: ["ENGINE22_PRE_ENGINE15_WAVE_FAILED"],
          summary: "Engine 22 pre-Engine15 waveOpportunity failed.",
        },
        debug: {
          error: String(err?.message || err),
          stack: String(err?.stack || ""),
        },
      };
    }
  } 

  /*
   * Direct futures price fallback for Engine 26A.
   */
  const engine26DirectCurrentPrice =
    isEsIntradayScalp
      ? await fetchCurrentPriceForSymbol({
          symbol,
          tf: "10m",
        }).catch(() => null)
      : null;

let engine26OpenPaperTrades = [];
let engine10OpenEsFamilyTrades = [];

if (isEsIntradayScalp) {
  try {
    const openPaperResp = await listTrades({
      symbol,
      strategyId: s.strategyId,
      status: "OPEN",
      accountMode: "PAPER",
    });

    engine26OpenPaperTrades = Array.isArray(openPaperResp?.trades)
      ? openPaperResp.trades
      : [];
  } catch (err) {
    console.error("[E26 OPEN PAPER TRADE CHECK ERROR]", err);
    engine26OpenPaperTrades = [];
  }

  try {
    const openAllResp = await listTrades({
      status: "OPEN",
    });

    engine10OpenEsFamilyTrades = Array.isArray(openAllResp?.trades)
      ? openAllResp.trades
      : [];
  } catch (err) {
    console.error("[ENGINE10 OPEN POSITION AWARENESS READ ERROR]", err);
    engine10OpenEsFamilyTrades = [];
  }
}

  /*
   * Engine 26A — reaction-independent location discovery.
   *
   * This runs after Engine 22 structure exists and before the later
   * Engine 26 planner/permission stages.
   *
   * Engine 26A must not consume:
   * - Engine 3 reaction
   * - Engine 4 participation
   * - Engine 6 permission
   * - Engine 15 readiness
   */
  if (isEsIntradayScalp) {
    try {
      // ENGINE26_LOCATION_V3 (default OFF): clean location alarm (owner plan Dec 3).
      // Same input; with the flag off the legacy builder runs unchanged.
      const engine26ABuilder = isEngine26LocationV3Enabled()
        ? buildEngine26AV3
        : buildEngine26A;

      const engine26A = engine26ABuilder({
        symbol,

        strategyId: s.strategyId,

        timeframe: s.tf,

        currentPrice:
          validPrice(price) ??
          validPrice(patchedConfluence?.price) ??
          validPrice(patchedConfluence?.currentPrice) ??
          validPrice(
            engine1Context?.meta?.current_price
          ) ??
          validPrice(
            engine1Context?.meta?.currentPrice
          ) ??
          validPrice(
            marketMeter?.layers?.emaPosture
              ?.tenMinute?.close
          ) ??
          validPrice(
            marketMeter?.layers?.tenMinute?.close
          ) ??
          validPrice(
            engine26DirectCurrentPrice
          ) ??
          null,

        snapshotTime: nowIso(),

         engine22WaveStrategy,

        engine25Context,

        engine1Context,

        previousLocationCandidate:
          previousSnapshot
            ?.strategies
            ?.[s.strategyId]
            ?.engine26LocationCandidate ||
          null,

        openPaperTrades:
          engine26OpenPaperTrades,

        bars10m:
          marketMeter
            ?.layers
            ?.emaPosture
            ?.tenMinute
            ?.bars || [],

        tickSize: 0.25,
      });

      engine26LocationV3 = engine26A?.engine26Location || null;

     engine26GeneralLocation =
       engine26A?.engine26GeneralLocation ||
       null;

     engine26LocationCandidate =
       engine26A?.engine26LocationCandidate ||
       null;

      engine26ReactionHandoff =
        engine26A?.engine26ReactionHandoff ||
        null;

      engine26GeometryHandoff =
        engine26A?.engine26GeometryHandoff ||
        null;
    } catch (err) {
      console.error(
        "[ENGINE26A LOCATION DISCOVERY ERROR]",
        err
      );

      const waiting =
        buildEngine26AWaitingContract({
          symbol,

          strategyId:
            s.strategyId,

          timeframe:
            s.tf,

          currentPrice:
            validPrice(price) ??
            validPrice(
              patchedConfluence?.price
            ) ??
            validPrice(
              patchedConfluence?.currentPrice
            ) ??
            validPrice(
              engine1Context?.meta
                ?.current_price
            ) ??
            validPrice(
              engine1Context?.meta
                ?.currentPrice
            ) ??
            validPrice(
              marketMeter?.layers
                ?.emaPosture
                ?.tenMinute
                ?.close
            ) ??
            validPrice(
              marketMeter?.layers
                ?.tenMinute
                ?.close
            ) ??
            validPrice(
              engine26DirectCurrentPrice
            ) ??
            null,

          snapshotTime:
            nowIso(),

          reasonCode:
            "ENGINE26A_LOCATION_DISCOVERY_FAILED",

          warnings: [
            String(err?.message || err),
          ],
        });

      engine26GeneralLocation =
        waiting.engine26GeneralLocation ||
        null;

      engine26LocationCandidate =
        waiting.engine26LocationCandidate;

      engine26ReactionHandoff =
        waiting.engine26ReactionHandoff;   
              
      engine26GeometryHandoff =
        waiting.engine26GeometryHandoff;
    }
  }
     
/*
 * Build the explicit authorized Engine 3 and Engine 4 contracts
 * after Engine 26A exists and before Engine 6 calculates permission.
 *
 * Existing Engine 3/4 algorithms and thresholds remain unchanged.
 */
if (isEsIntradayScalp) {
  const addCandleContract = (diagnostic, bars, timeframe) => {
    const truth = deriveCandleCompletionTruth({
      bars,
      timeframe,
      evaluationTimeMs,
    });

    const classifyCandle = (bar) => {
      if (!bar || typeof bar !== "object") {
        return null;
      }

      const startSeconds = Number(
        bar.time ?? bar.t ?? bar.tSec
      );

      const startMs = Number.isFinite(startSeconds)
        ? startSeconds * 1000
        : null;

      const closeMs =
        startMs != null &&
        truth.timeframeDurationMs != null
          ? startMs + truth.timeframeDurationMs
          : null;

      const completionState =
        closeMs == null ||
        truth.evaluationTimeMs == null
          ? "COMPLETION_UNKNOWN"
          : closeMs <= truth.evaluationTimeMs
          ? "COMPLETED"
          : "FORMING";

      return {
        ...bar,
        candleClosed:
          completionState === "COMPLETED"
            ? true
            : completionState === "FORMING"
            ? false
            : null,
        completionState,
      };
    };

    const currentCandle = classifyCandle(
      truth.allBars.at(-1)
    );

    const priorCandle = classifyCandle(
      truth.allBars.at(-2)
    );

    return {
      ...diagnostic,
      currentCandle,
      priorCandle,
      currentCandleStatus:
        currentCandle?.completionState || "NO_BARS",
      priorCandleStatus:
        priorCandle?.completionState || "NO_BARS",
      supportingBarTime:
        currentCandle?.time ??
        currentCandle?.t ??
        currentCandle?.tSec ??
        null,
      evaluationTimeMs: truth.evaluationTimeMs,
    };
  };
  const engine3ReactionObservation1m = addCandleContract(
    buildReactionObservation1m({
      bars: engine3DiagnosticBars?.oneMinute?.bars || [],
      evaluationTimeMs,
      engine26LocationCandidate,
      engine26ReactionHandoff,
    }),
    engine3DiagnosticBars?.oneMinute?.bars || [],
    "1m"
  );
  const engine3ReactionValidation5m = addCandleContract(
    buildReactionValidation5m({
      bars: engine3DiagnosticBars?.fiveMinute?.bars || [],
      evaluationTimeMs,
      observation1m: engine3ReactionObservation1m,
      engine26LocationCandidate,
      engine26ReactionHandoff,
    }),
    engine3DiagnosticBars?.fiveMinute?.bars || [],
    "5m"
  );

  const engine3ReactionConfirmation10m =
    buildReactionConfirmation10m({
      bars:
        marketMeter
          ?.layers
          ?.emaPosture
          ?.tenMinute
          ?.bars || [],

      evaluationTimeMs,

      engine26LocationCandidate,
      engine26ReactionHandoff,
    });

  patchedConfluence.context = patchedConfluence.context || {};
  patchedConfluence.context.reaction = {
    ...(patchedConfluence.context.reaction || {}),
    engine3ReactionObservation1m,
    engine3ReactionValidation5m,
    engine3ReactionConfirmation10m,
  };

const engine3V5 =
  buildEngine3V5Shadow({
    engine26LocationCandidate,
    engine26ReactionHandoff,

    bars1m:
      engine3DiagnosticBars
        ?.oneMinute
        ?.bars || [],

    bars5m:
      engine3DiagnosticBars
        ?.fiveMinute
        ?.bars || [],

    bars10m:
      marketMeter
        ?.layers
        ?.emaPosture
        ?.tenMinute
        ?.bars || [],

    evaluationTimeMs,

    tenMinuteEma10:
      strategy1TenMinuteEma10,

    previousCanonical:
      previousEngine3V5Canonical,

    shadowMode:
      false,
  });

patchedConfluence.context.reaction.engine3V5 =
  engine3V5;

if (isEsIntradayScalp) {
  saveEngine3V5CanonicalState({
    canonical: {
      ...(engine3V5?.canonical?.canonical || {}),

      candidateId:
        engine3V5?.canonical?.candidateId ??
        engine26LocationCandidate?.candidateId ??
        null,

      zoneId:
        engine3V5?.canonical?.zoneId ??
        engine26LocationCandidate?.zoneId ??
        null,

     symbol:
       engine3V5?.canonical?.symbol ??
       symbol,

     strategyId:
       engine3V5?.canonical?.strategyId ??
       s.strategyId,

     laneId:
       engine3V5?.canonical?.laneId ??
       "minute",
   },
   symbol,
   strategyId: s.strategyId,
   laneId: "minute",
 });
}
const engine3Strategy1Handoff =
  buildEngine3Strategy1Handoff({
    engine3V5,

    engine26LocationCandidate,
    engine26ReactionHandoff,

    observation1m:
      engine3ReactionObservation1m,

    validation5m:
      engine3ReactionValidation5m,

    confirmation10m:
      engine3ReactionConfirmation10m,
  });

patchedConfluence.context.reaction.engine3Strategy1Handoff =
  engine3Strategy1Handoff;

patchedConfluence.context.reaction.paperScalpReaction =
  engine3Strategy1Handoff;
  const engine3Strategy1Readiness = buildStrategy1Readiness({
    engine26LocationCandidate,
    engine26ReactionHandoff,
    observation1m: engine3ReactionObservation1m,
    validation5m: engine3ReactionValidation5m,
    paperScalpReaction:
      engine3Strategy1Handoff,
  });
  patchedConfluence.context.reaction.engine3Strategy1Readiness =
    engine3Strategy1Readiness;

  attachEngine4AuthorizedReactionParticipation({
    patchedConfluence,
    engine26LocationCandidate,
    engine26ReactionHandoff,
  });

  // Engine 4 v2 SHADOW (issue #365): completed-5m participation, volume
  // baseline, warnings and persistent confirmation. Diagnostic only; canonical
  // Engine 4 v1 above is unchanged and nothing downstream reads this as a gate.
  try {
    const engine4V2Prior = loadEngine4V2ShadowState();
    const engine4V2Shadow = buildEngine4V2Shadow({
      bars5m: engine3DiagnosticBars?.fiveMinute?.bars || [],
      evaluationTimeMs,
      direction: engine3V5?.canonical?.canonical?.direction ?? "NEUTRAL",
      zone: engine3V5?.normalizedZoneInput?.zone ?? null,
      zoneEligible: engine3V5?.normalizedZoneInput?.eligible === true,
      candidateId: engine26LocationCandidate?.candidateId ?? null,
      zoneId: engine26LocationCandidate?.zoneId ?? null,
      priorState: engine4V2Prior.found ? engine4V2Prior.state : null,
      engine29: engine25Context?.intradayMacro?.engine29Parity?.engine29 ?? null,
      // Canonical Engine 29 downstream contract, selected with the same
      // no-lookahead rule Engine 12 Replay uses.
      engine29Downstream: selectEngine29ReplayContext(
        loadJsonFileSafe(`${DATA_DIR}/engine29-cross-market-stress.json`),
        new Date(Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now()).toISOString()
      ),
    });
    patchedConfluence.context.volume = patchedConfluence.context.volume || {};
    patchedConfluence.context.volume.engine4V2Shadow = engine4V2Shadow;
    if (engine4V2Shadow.persistedState) {
      saveEngine4V2ShadowState({ state: engine4V2Shadow.persistedState });
    }
  } catch (err) {
    console.error("[E4 V2 SHADOW ERROR]", err);
  }

  // Engine 3 SHADOW (Builder B1, issue #465): zone episode + entry-eligibility
  // expiry next to live v5. READ-ONLY diagnostic: nothing reads engine3Shadow
  // for permission; v5, Engine 4 and Engine 6 inputs are unchanged. Runs after
  // Engine 4 so it cannot feed it. Any error is caught and never breaks the cycle;
  // load/build/save failures are logged to stderr (E3 shadow prefix, max 1/min) and
  // published in engine3Shadow.health. Kill switch: ENGINE3_SHADOW_ENABLED=no/false/off/0.
  if (engine3ShadowEnabled(process.env)) {
    try {
      const engine3ShadowRun = runEngine3ShadowCycle({
        args: {
          engine26LocationCandidate,
          engine26ReactionHandoff,
          bars1m: engine3DiagnosticBars?.oneMinute?.bars || [],
          bars5m: engine3DiagnosticBars?.fiveMinute?.bars || [],
          evaluationTimeMs,
          v5Direction: engine3V5?.canonical?.canonical?.direction ?? "NEUTRAL",
        },
      });
      patchedConfluence.context.reaction.engine3Shadow = engine3ShadowRun.output;
    } catch (err) {
      console.error("[E3 SHADOW ERROR]", err);
    }
  }

  // Engine 3 v7 SHADOW (Builder, issue #511, spec docs/engines/ENGINE3_REBUILD_SPEC.md):
  // the rebuilt Engine 3 runs next to live v5 and B1. READ-ONLY diagnostic:
  // nothing reads engine3V7 for permission; v5, Engine 4 and Engine 6 inputs are
  // unchanged (it runs after Engine 4). No network calls; Engine 22 is read from
  // the in-process wave strategy built earlier in this cycle; Engine 18 is not
  // in-process (TODO in v7/location.js). Never breaks the cycle; failures go to
  // engine3V7.health and stderr (E3 V7 prefix, max 1/min).
  // Engine 18 zone read (Dec 3, owner GO): published for Engine 3 at confluence.context.liquidity.engine18ZoneRead
  // (engine18.zoneRead.v1). Read from the collector's file with a ~2 min staleness check (fails closed: health.ok=false).
  // Data only: Engine 3/4/6 decision code is unchanged. Flag ENGINE18_ZONE_FEED_ENABLED=YES (default OFF).
  let engine18ZoneReadDraft = null;
  let engine18ZoneFeedFile = null; // R5: the same file read, handed to Engine 3 v7's read order (step 3)
  if (zoneFeedEnabled(process.env)) {
    try {
      const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
      engine18ZoneFeedFile = readLatestZoneFeed(zoneFeedDir(process.env));
      engine18ZoneReadDraft = toZoneRead(engine18ZoneFeedFile, { nowMs, price: Number.isFinite(Number(price)) ? Number(price) : null });
      patchedConfluence.context = patchedConfluence.context || {};
      patchedConfluence.context.liquidity = { ...(patchedConfluence.context.liquidity || {}), engine18ZoneRead: engine18ZoneReadDraft };
    } catch (err) {
      console.error("[E18 ZONE READ ERROR]", err?.message || err);
    }
  }

  // Kill switch: ENGINE3_V7_SHADOW_ENABLED=no/false/off/0.
  if (engine3V7ShadowEnabled(process.env)) {
    try {
      const engine3V7Run = runEngine3V7Cycle({
        args: {
          engine26LocationCandidate,
          engine26ReactionHandoff,
          bars1m: engine3DiagnosticBars?.oneMinute?.bars || [],
          bars5m: engine3DiagnosticBars?.fiveMinute?.bars || [],
          // Session 10m bars already in-process (~20 h): seed zone memory from the
          // session open on a cold start. Completed bars only (v7 filters).
          bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
          // In-process as-of price used by this snapshot (first finite of these;
          // the 10m forming-bar close only while that bar is forming now).
          // v7 then falls back to the last completed 1m close (<= 2 min old), then
          // to the last completed 10m close only if it is as fresh; else it warns.
          currentPrice: (() => {
            const fb = marketMeter?.layers?.emaPosture?.tenMinute?.formingBar;
            const fbMs = Number(fb?.time) * 1000;
            const formingNow = Number.isFinite(fbMs) && Number.isFinite(evaluationTimeMs) && fbMs <= evaluationTimeMs && evaluationTimeMs < fbMs + 600000;
            return [price, engine26LocationCandidate?.currentPrice, engine26ReactionHandoff?.currentPrice, formingNow ? fb?.close : null]
              .map((x) => (x === null || x === undefined || x === "" ? NaN : Number(x))).find((x) => Number.isFinite(x) && x > 0) ?? null;
          })(),
          fallbackPrice: {
            price: marketMeter?.layers?.emaPosture?.tenMinute?.close ?? null,
            atMs: Number.isFinite(Number(marketMeter?.layers?.emaPosture?.tenMinute?.lastBarTime)) ? (Number(marketMeter.layers.emaPosture.tenMinute.lastBarTime) + 600) * 1000 : null,
            source: "LAST_COMPLETED_10M_CLOSE",
          },
          evaluationTimeMs,
          engine22WaveStrategy,
          engine18Record: null,
          // GO limit backup (flag ON only): report the open Strategy 1 PAPER trade back so the GO time limit
          // stops once the GO is filled (#696 go.filled). OFF: not passed, v7 unchanged.
          ...(goLimitEnabled(process.env) ? { openTradeDirection: openTradeDirectionOf(engine26OpenPaperTrades) } : {}),
          // R5 read order (owner §11), default OFF: ENGINE3_V7_READ_ORDER_ENABLED=yes. v7 then reads the Submicro card
          // first (engine22WaveStrategy above = the object the dashboard card is drawn from) and Engine 18 liquidity
          // from the zone-feed file read this cycle (fails closed when the feed is off, missing or stale).
          r5Enabled: engine3V7ReadOrderEnabled(process.env),
          engine18Feed: engine18ZoneFeedFile ? { asOfMs: engine18ZoneFeedFile.asOfMs, zoneRead: engine18ZoneReadDraft, negZones: engine18ZoneFeedFile.negZones ?? [] } : null,
        },
      });
      patchedConfluence.context.reaction.engine3V7 = engine3V7Run.output;
    } catch (err) {
      console.error("[E3 V7 SHADOW ERROR]", err);
    }
  }

  // Engine 4 v8 (owner Dec 2): independent volume participation, BUYERS / SELLERS / NONE.
  // Same Engine 26 zone + visit rule as Engine 3 v7, own state file; NEVER reads Engine 3's
  // direction. Published at confluence.context.volume.engine4V8. The v7 LIVE switch below
  // reads it as its Engine 4 check (only when ENGINE3_V7_LIVE_ENABLED is on). Never breaks
  // the cycle. Kill switch: ENGINE4_V8_ENABLED=no/false/off/0.
  if (engine4V8Enabled(process.env)) {
    try {
      const engine4V8Run = runEngine4V8Cycle({
        args: {
          engine26LocationCandidate,
          engine26ReactionHandoff,
          bars1m: engine3DiagnosticBars?.oneMinute?.bars || [],
          bars5m: engine3DiagnosticBars?.fiveMinute?.bars || [],
          bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
          engine22WaveStrategy, // Submicro context only (owner rules), never the side
          engine26Location: engine26LocationV3, // Engine 26 visit id + start (ENGINE4_V8_ENGINE26_VISIT_ENABLED; location only)
          r5Enabled: engine3V7ReadOrderEnabled(process.env), // R5: publish the same Submicro card (context only)
          currentPrice: [price, engine26LocationCandidate?.currentPrice, engine26ReactionHandoff?.currentPrice]
            .map((x) => (x === null || x === undefined || x === "" ? NaN : Number(x))).find((x) => Number.isFinite(x) && x > 0) ?? null,
          evaluationTimeMs,
        },
      });
      patchedConfluence.context.volume = patchedConfluence.context.volume || {};
      patchedConfluence.context.volume.engine4V8 = engine4V8Run.output;
    } catch (err) {
      console.error("[E4 V8 ERROR]", err);
    }
  }

  // Engine 4 shadow, "who is taking over" (owner Dec 14, docs/engines/ENGINE4.md). SHADOW ONLY: reads v8's zone + visit,
  // Engine 22 (shared reader), Engine 25 files, Engine 25 Volume Turn and Engine 29's summary; writes its own day log.
  // Published at confluence.context.volume.engine4Shadow for display; nothing reads it for permission. Default OFF:
  // ENGINE4_SHADOW_ENABLED=yes. Never breaks the cycle.
  if (engine4ShadowEnabled(process.env) && patchedConfluence.context?.volume?.engine4V8) {
    const shadow = await runEngine4ShadowCycle({
      env: process.env,
      nowMs: Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now(),
      v8: patchedConfluence.context.volume.engine4V8,
      engine22WaveStrategy,
      bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
    });
    if (shadow) patchedConfluence.context.volume.engine4Shadow = shadow;
  }

  // Engine 18 zone read, part 2: attach the Engine 26 visitId (Engine 4 v8 tracks visits with the same Engine 26 zone + v7 visit rule; Engine 3 v7 output is not read) and the Engine 22 A++ upgrade; share the visitId
  // with the Engine 4 zone-feed endpoint. Never breaks the cycle.
  if (engine18ZoneReadDraft?.zone) {
    try {
      const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
      const done = finishZoneRead(engine18ZoneReadDraft, { engine4V8: patchedConfluence.context?.volume?.engine4V8 || null, engine22WaveStrategy, nowMs, visit: patchedConfluence.context?.visit || null });
      patchedConfluence.context.liquidity = { ...(patchedConfluence.context.liquidity || {}), engine18ZoneRead: done };
      if (done.visitId) {
        const dir = zoneFeedDir(process.env);
        const map = readVisitMap(dir);
        map[done.zone.id] = { visitId: done.visitId, e18VisitId: done.engine18Visit?.id ?? null, atMs: nowMs, source: done.visitIdSource };
        writeVisitMap(dir, map);
      }
    } catch (err) {
      console.error("[E18 ZONE READ FINISH ERROR]", err?.message || err);
    }
  }


  // NEW Engine 3 (rulebook docs/engines/ENGINE3.md §0c, owner Dec 10 2026). Never reads Engine 4; runs before the Engine 6
  // live gate. Visit from Engine 26 location v3. Stateless: rebuilt from the candles every cycle; decides at 5m closes.
  //   ENGINE3_NEXT_ENABLED=yes       publish confluence.context.reaction.engine3Next + the day log (shadow; nothing reads it for permission)
  //   ENGINE3_NEXT_LIVE_ENABLED=yes  Engine 6's live gate, the GO limit and the Trader View read the new engine (in the v7 record
  //                                  shape); v7's own record moves to engine3V7Legacy for comparison. Rollback: switch it off.
  // Never breaks the cycle; an error publishes a record that never approves.
  if (engine3NextEnabled(process.env)) {
    try {
      const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
      let zoneInventory = null;
      try { zoneInventory = readZonesForEngine3Next(); } catch { zoneInventory = null; }
      const nextRun = runEngine3NextCycle({
        engine26LocationCandidate,
        engine26ReactionHandoff,
        bars1m: engine3DiagnosticBars?.oneMinute?.bars || [],
        // Deep 5m history when available (10m rebuilt from it, so both cover the same ~50 h); else the shared bars.
        bars5m: engine3DiagnosticBars?.fiveMinuteNext?.ok ? engine3DiagnosticBars.fiveMinuteNext.bars : engine3DiagnosticBars?.fiveMinute?.bars || [],
        bars10m: engine3DiagnosticBars?.fiveMinuteNext?.ok ? [] : marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
        currentPrice: [price, engine26LocationCandidate?.currentPrice, engine26ReactionHandoff?.currentPrice]
          .map((x) => (x === null || x === undefined || x === "" ? NaN : Number(x))).find((x) => Number.isFinite(x) && x > 0) ?? null,
        evaluationTimeMs: nowMs,
        engine22WaveStrategy,
        engine18ZoneRead: patchedConfluence.context?.liquidity?.engine18ZoneRead ?? null,
        engine26Location: engine26LocationV3,
        zoneInventory,
      });
      patchedConfluence.context.reaction.engine3Next = nextRun.record;
      logEngine3NextCycle(nextRun.record, { nowMs });
      if (engine3NextLiveEnabled(process.env)) {
        patchedConfluence.context.reaction.engine3V7Legacy = patchedConfluence.context.reaction.engine3V7 ?? null;
        patchedConfluence.context.reaction.engine3V7 = nextRun.asV7;
      }
    } catch (err) {
      console.error("[E3 NEXT ERROR]", err?.message || err);
      if (engine3NextLiveEnabled(process.env)) {
        patchedConfluence.context.reaction.engine3V7Legacy = patchedConfluence.context.reaction.engine3V7 ?? null;
        patchedConfluence.context.reaction.engine3V7 = { ok: false, engine3Source: "next", error: "ENGINE3_NEXT_ERROR", health: { ok: false }, direction: "WAIT", entryOk: "no" };
      }
    }
  }

  // Engine 3 v8 (docs/engines/ENGINE3.md §00, owner-locked Dec 18 2026). SHADOW: publishes confluence.context.reaction.engine3V8
  // and keeps its GO ledger + day log on the server disk. Nothing reads it for permission until Brian switches it.
  //   ENGINE3_V8_ENABLED=yes   run + publish (default OFF). Never breaks the cycle; an error publishes a WAIT record.
  if (engine3V8Enabled(process.env)) {
    const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
    try {
      const dir = engine3V8Dir(process.env);
      let zoneInventory = null;
      try { zoneInventory = readZonesForEngine3Next(); } catch { zoneInventory = null; }
      let engine29Feed = null;
      try { engine29Feed = readEngine29FeedForEngine3V8({ nowMs }); } catch { engine29Feed = null; }
      // The ES contract the price feed serves (same rule as /api/v1/futures/ohlc: ES_CONTRACT_OVERRIDE, else nearest -> not named).
      let esContract = null, esContractSource = null;
      try {
        const pref = resolveEsContractForEngine3V8("ES", { env: process.env, nowMs });
        if (pref?.kind === "OVERRIDE") { esContract = pref.resolvedSymbol; esContractSource = `PRICE_FEED_${pref.envName}`; }
      } catch (e) { esContractSource = `PRICE_FEED_${e?.code || "CONTRACT_ERROR"}`; }
      const { record } = runEngine3V8Cycle({
        engine26LocationCandidate,
        engine26ReactionHandoff,
        engine26Location: engine26LocationV3,
        bars5m: engine3DiagnosticBars?.fiveMinuteNext?.ok ? engine3DiagnosticBars.fiveMinuteNext.bars : [],
        bars10m: engine3DiagnosticBars?.fiveMinuteNext?.ok ? [] : marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
        currentPrice: [price, engine26LocationCandidate?.currentPrice, engine26ReactionHandoff?.currentPrice]
          .map((x) => (x === null || x === undefined || x === "" ? NaN : Number(x))).find((x) => Number.isFinite(x) && x > 0) ?? null,
        evaluationTimeMs: nowMs,
        engine22WaveStrategy,
        engine29Feed,
        zoneInventory,
        ledger: engine3V8LedgerForDecision(readEngine3V8Ledger(dir, nowMs)),
        // Engine 8 fill hand-off (#446 Q3): with Engine 6 v2 ON, the working-order store's newest fill; else none
        // (an unfilled GO ends after 60 min — fails safe).
        fill: engine6V2Enabled(process.env)
          ? (() => { try { const r = readWorkingOrderStore(goLimitFile(process.env)); return r.status === "CORRUPT" ? null : v8FillFromStore(r.store); } catch { return null; } })()
          : null,
        contract: esContract,
        contractSource: esContractSource,
      });
      patchedConfluence.context.reaction.engine3V8 = record;
      appendEngine3V8Ledger(dir, record.ledgerUpdates, nowMs);
      logEngine3V8Change(dir, record, nowMs);
    } catch (err) {
      console.error("[E3 V8 ERROR]", err?.message || err);
      patchedConfluence.context.reaction.engine3V8 = { ok: false, schema: "engine3.v8.record.v1", shadow: true, asOfMs: nowMs,
        error: "ENGINE3_V8_ERROR", healthy: false, call: "WAIT", entryOk: false, allowedCalls: ["WAIT"], go: { active: false } };
    }
  }

  // Engine 6 v2 (docs/engines/ENGINE6.md; ENGINE6_V2_LIVE_ENABLED, default OFF: nothing runs, nothing published).
  // Reads this cycle's Engine 3 v8 record, Engine 4 v8, the Engine 29 feed Engine 3 read, the Engine 26 candidate,
  // live price and the Engine 8 working-order store (read only). Publishes confluence.context.reaction.engine6V2,
  // the ONLY Strategy 1 permission source while ON. An error publishes a STAND_DOWN record (approves nothing).
  if (engine6V2Enabled(process.env)) {
    const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
    try {
      let engine29Feed = null;
      try { engine29Feed = readEngine29FeedForEngine3V8({ nowMs }); } catch { engine29Feed = null; }
      let storeRead = null;
      try { storeRead = readWorkingOrderStore(goLimitFile(process.env)); } catch { storeRead = { status: "CORRUPT" }; }
      const livePrice = [price, engine26LocationCandidate?.currentPrice, engine26ReactionHandoff?.currentPrice]
        .map((x) => (x === null || x === undefined || x === "" ? NaN : Number(x))).find((x) => Number.isFinite(x) && x > 0) ?? null;
      const record = storeRead?.status === "CORRUPT"
        ? { schema: "engine6.v2.record.v1", action: "STAND_DOWN", reasons: ["WORKING_ORDER_STORE_UNREADABLE"], evaluatedAtMs: nowMs }
        : decideEngine6V2({
          engine3V8: patchedConfluence.context?.reaction?.engine3V8 ?? null,
          engine4V8: patchedConfluence.context?.volume?.engine4V8 ?? null,
          engine29Feed,
          candidate: engine26LocationCandidate,
          livePrice,
          store: storeRead?.store ?? null,
          openTradeDirection: openTradeDirectionOf(engine26OpenPaperTrades),
          killSwitch: String(process.env.ENGINE8_KILL_SWITCH || "") === "1",
          nowMs,
        });
      patchedConfluence.context.reaction.engine6V2 = record;
    } catch (err) {
      console.error("[E6 V2 ERROR]", err?.message || err);
      patchedConfluence.context.reaction.engine6V2 = { schema: "engine6.v2.record.v1", action: "STAND_DOWN", reasons: ["ENGINE6_V2_ERROR"], evaluatedAtMs: nowMs };
    }
  }

  // Engine 3 v7 LIVE switch (owner Dec 2): ENGINE3_V7_LIVE_ENABLED, default OFF.
  // OFF: this block does nothing and publishes nothing. ON: builds the v7 live
  // gate (v7 record + Engine 4 relVol >= 1.0 on 2 completed 5m bars) that Engine 6
  // reads in buildFinalPermissionFromEngine15. Fail closed: an error publishes a
  // gate that does not approve. Never touches an open trade.
  if (engine3V7LiveEnabled(process.env)) {
    let engine3V7LiveGate = null;
    try {
      // Reads the v7 record (confluence.context.reaction.engine3V7) and the
      // in-process Engine 4 v2 read (confluence.context.volume.engine4V2Shadow).
      engine3V7LiveGate = buildEngine3V7LiveGateForCycle({
        confluence: patchedConfluence,
        bars5m: engine3DiagnosticBars?.fiveMinute?.bars || [],
        evaluationTimeMs,
        engine26LocationCandidate,
      });
    } catch (err) {
      console.error("[E3 V7 LIVE GATE ERROR]", err);
      engine3V7LiveGate = { approved: false, engine3Source: "v7", blockers: ["ENGINE3_V7_LIVE_GATE_ERROR"], healthWarnings: ["ENGINE3_V7_LIVE_GATE_ERROR"] };
    }
    logEngine3V7LiveWarnings(engine3V7LiveGate?.healthWarnings); // at most once a minute
    patchedConfluence.context.reaction.engine3V7LiveGate = engine3V7LiveGate;
  }

  // GO limit backup, Engine 6 side (owner Dec 8; ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF: nothing runs,
  // nothing is published). Reads the v7 stable GO, Engine 4 v8, completed 5m bars and the Engine 8 working-order
  // store (read only); publishes confluence.context.reaction.engine6GoLimit, which Engine 6 permission and the
  // Engine 8 working-order step read. Never breaks the cycle.
  if (goLimitEnabled(process.env)) {
    try {
      const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
      patchedConfluence.context.reaction.engine6GoLimit = !engine6V2Enabled(process.env) ? evaluateGoLimitForCycle({
        confluence: patchedConfluence,
        bars5m: engine3DiagnosticBars?.fiveMinute?.bars || [],
        todTableFn: () => goLimitTodTable(nowMs, process.env),
        openTradeDirection: openTradeDirectionOf(engine26OpenPaperTrades),
        storeRead: readWorkingOrderStore(goLimitFile(process.env)),
        evaluationTimeMs: nowMs,
      })
        // Engine 6 v2 ON: its record drives the working order (the old v7 retest evaluation and its
        // blocker overrides are not used). OFF: the old GO limit backup above, unchanged.
        : toWorkingOrderDecision(patchedConfluence.context.reaction.engine6V2, { openTradeDirection: openTradeDirectionOf(engine26OpenPaperTrades) });
    } catch (err) {
      console.error("[E6 GO LIMIT ERROR]", err?.message || err);
    }
  }
}

  // Engine 23 preliminary behavior context.
  // IMPORTANT:
  // This must run BEFORE Engine 15ES so Engine 15ES can consume
  // behavior damage / no-chase / extension rejection context.
  // Engine 23 is read-only here. It must not create executable shorts.
  if (isEsIntradayScalp) {
    try {
      engine23Interpretation = interpretWaveEnvironment({
        symbol,
        price: Number.isFinite(price) ? price : null,
        engine22WaveStrategy,
        fib,
        engine2State,
        barsByTf: {
          "10m": marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
          "1h": marketMeter?.layers?.emaPosture?.oneHour?.bars || [],
          "4h": marketMeter?.layers?.emaPosture?.fourHour?.bars || [],
          "1d": marketMeter?.layers?.emaPosture?.daily?.bars || [],
        },
      });
    } catch (err) {
      console.error("[E23 PRE-ENGINE15 ERROR]", err);

      engine23Interpretation = {
        ok: false,
        engine: "engine23.waveBehaviorInterpreter.v1",
        mode: "READ_ONLY",
        symbol,
        environment: "UNKNOWN",
        state: "W5_UNKNOWN",
        health: "UNKNOWN",
        directionBias: "NEUTRAL",
        activeDegree: null,
        higherDegreeContext: null,
        chaseAllowed: false,
        preferredEntry: "WAIT_FOR_ENGINE23_PRE_ENGINE15_FIX",
        activeTargets: null,
        higherTargets: null,
        needs: ["FIX_ENGINE23_PRE_ENGINE15_ERROR"],
        reasonCodes: ["ENGINE23_PRE_ENGINE15_COMPUTE_FAILED"],
        summary: "Engine 23 failed while reading pre-Engine15 wave behavior.",
        debug: {
          error: String(err?.message || err),
          stack: String(err?.stack || ""),
        },
      };
    }
  } 

  // Engine 5 preliminary timing context.
  // This must exist before Engine 15ES runs.
  // Later, after Engine 22 / Engine 23 are built, the builder can enrich/replace
  // patchedConfluence.timingContext for final display.
  const preliminaryEngine5TimingContext = buildEngine5TimingContext({
    confluence: patchedConfluence,
    engine15Decision: null,
    engine22WaveStrategy: null,
    engine23Interpretation: null,
    engine16,
    permissionPreliminary,
    marketRegime,
    engine2State,
  });

  patchedConfluence.timingContext = preliminaryEngine5TimingContext;

  if (analytics?.engine5) {
    analytics.engine5.timingContext = preliminaryEngine5TimingContext;
  }

if (isEsIntradayScalp) {
  try {
    engine26PrePermissionWatch = buildEngine26ImbalanceWatch({
      symbol,
      strategyId: s.strategyId,
      tf: s.tf,
      permission: null,
      engine22WaveStrategy,
      confluence: patchedConfluence,
      engine15Decision: null,
    });

    engine26StructuralContext =
      buildEngine26StructuralContext(engine26PrePermissionWatch);
  } catch (err) {
    console.error("[E26 PRE-ENGINE15 STRUCTURAL CONTEXT ERROR]", err);
    engine26PrePermissionWatch = null;
    engine26StructuralContext = null;
  }
}

  const engine15BaseInputs = {
    symbol,
    strategyId: s.strategyId,
    engine16,
    engine5: patchedConfluence || null,
    momentum,
    permission: permissionPreliminary,
    engine3: patchedConfluence?.context?.reaction || null,
    engine4: patchedConfluence?.context?.volume || null,
    waveReaction: reaction?.waveReaction || null,
    zoneContext,
  };
  const engine15Decision =
    String(symbol || "").toUpperCase() === "ES" &&
    s.strategyId === "intraday_scalp@10m"
      ? buildEngine15EsDecision({
          symbol,
          strategyId: s.strategyId,
           snapshotContext: {
             emaPosture: marketMeter?.layers?.emaPosture || null,
             engine2State,
             marketMind,
             marketMeter,
             marketRegime,

             // Pre-Engine15 wave opportunity from Engine 22.
             engine22WaveStrategy,
             waveOpportunity: engine22WaveStrategy?.waveOpportunity || null,

             // Pre-Engine15 Engine 23 behavior / no-chase context.
             // This is downgrade/context only. It must not create shorts.
             engine23Interpretation,
           },
          snapshotContext: {
            emaPosture: marketMeter?.layers?.emaPosture || null,
            engine2State,
            marketMind,
            marketMeter,
            marketRegime,

            // Pre-Engine15 wave opportunity from Engine 22.
            engine22WaveStrategy,
            waveOpportunity: engine22WaveStrategy?.waveOpportunity || null,

            // Pre-Engine15 Engine 23 behavior / no-chase context.
            // This is downgrade/context only. It must not create shorts.
            engine23Interpretation,

            // Pre-Engine15 Engine 26 structural context.
            // Canonical source for short structural watch / no-chase-long context.
            engine26StructuralContext,
          }, 
          engine16,
          engine5: patchedConfluence || null,
          momentum,
          permission: engine15BaseInputs.permission,
          engine3: patchedConfluence?.context?.reaction || null,
          engine4: patchedConfluence?.context?.volume || null,
          zoneContext,
        })
      : computeEngine15DecisionReferee(engine15BaseInputs);
if (isEsIntradayScalp) {
  try {
    engine26PrePermissionWatch = buildEngine26ImbalanceWatch({
      symbol,
      strategyId: s.strategyId,
      tf: s.tf,
      permission: null,
      engine22WaveStrategy,
      confluence: patchedConfluence,
      engine15Decision,
    });

    engine26StructuralContext =
      buildEngine26StructuralContext(engine26PrePermissionWatch) ||
      engine26StructuralContext;
  } catch (err) {
    console.error("[E26 PRE-PERMISSION WATCH ERROR]", err);
  }
}

let engine6ApprovedPaperPermissionLock = null;

const rememberEngine6ApprovedPaperPermission = (permission) => {
  // Engine 6 v2: its decision is made once per cycle and is final; no approval is remembered or re-applied.
  if (engine6V2Enabled(process.env)) return;
  const paper = permission?.paper || null;

  if (
    paper?.decision === "FAST_INTRADAY_PAPER_ALLOW" &&
    paper?.allowed === true &&
    paper?.paperAllowed === true &&
    ["LONG", "SHORT"].includes(String(paper?.direction || "").toUpperCase()) &&
    paper?.candidateId &&
    paper?.zoneId
  ) {
    engine6ApprovedPaperPermissionLock =
      JSON.parse(JSON.stringify({
        ...paper,
        locked: true,
        lockedAt: nowIso(),
        lockSource: "ENGINE6_FAST_INTRADAY_PAPER_ALLOW",
        lockReason: "ENGINE6_GO_CANNOT_BE_DOWNGRADED_DOWNSTREAM",
      }));
  }
};

const applyEngine6ApprovedPaperPermissionLock = (permission) => {
  if (engine6V2Enabled(process.env) || !engine6ApprovedPaperPermissionLock) {
    return permission;
  }

  return {
    ...(permission || {}),
    permission:
      permission?.permission === "STAND_DOWN"
        ? "REDUCE"
        : permission?.permission || "REDUCE",

    direction:
      engine6ApprovedPaperPermissionLock.direction,

    watchOnly: false,
    setupEligible: true,

    paper: {
      ...(permission?.paper || {}),
      ...engine6ApprovedPaperPermissionLock,

      decision: "FAST_INTRADAY_PAPER_ALLOW",
      allowed: true,
      paperAllowed: true,

      paperShortAllowed:
        engine6ApprovedPaperPermissionLock.direction === "SHORT",

      paperLongAllowed:
        engine6ApprovedPaperPermissionLock.direction === "LONG",

      fastIntradayPaperAllow: true,

      blockers: [],
      warnings: [
        ...new Set([
          ...(Array.isArray(permission?.paper?.warnings)
            ? permission.paper.warnings
            : []),
          "ENGINE6_APPROVED_PERMISSION_LOCK_ACTIVE",
        ]),
      ],

      reasonCodes: [
        ...new Set([
          ...(Array.isArray(engine6ApprovedPaperPermissionLock.reasonCodes)
            ? engine6ApprovedPaperPermissionLock.reasonCodes
            : []),
          "ENGINE6_APPROVED_PERMISSION_LOCK_ACTIVE",
          "DOWNSTREAM_PERMISSION_DOWNGRADE_BLOCKED",
        ]),
      ],

      realExecutionAllowed: false,
      executable: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
    },

    realExecutionAllowed: false,
    executable: false,
    brokerExecutionAllowed: false,
    schwabExecutionAllowed: false,
  };
};

 
let finalPermissionRaw =
  isEsIntradayScalp
    ? buildFinalPermissionFromEngine15({
        symbol,
        strategyId: s.strategyId,
        tf: s.tf,
        preliminaryPermission: permissionPreliminary,
        engine15Decision,
        marketRegime,
        zoneContext,
        engine5Analytics,
        engine25Context,
        engine22WaveStrategy,
        confluence: patchedConfluence,
        engine26ImbalanceWatch: engine26PrePermissionWatch,
        engine26LocationCandidate,

        engine3AuthorizedReaction:
          patchedConfluence?.context?.reaction
            ?.paperScalpReaction || null,

        engine4AuthorizedParticipation:
          patchedConfluence?.context?.volume
            ?.engine4AuthorizedReactionParticipation || null,
      })
    : permissionPreliminary;

let finalPermission =
  isEsIntradayScalp
    ? preserveEngine6CandidateIdentity({
        permission: finalPermissionRaw,

        engine26LocationCandidate,

        engine3AuthorizedReaction:
          patchedConfluence?.context?.reaction
            ?.paperScalpReaction || null,

        engine4AuthorizedParticipation:
          patchedConfluence?.context?.volume
            ?.engine4AuthorizedReactionParticipation || null,
      })
    : finalPermissionRaw;
if (isEsIntradayScalp) {
  rememberEngine6ApprovedPaperPermission(finalPermission);
}

let engine26ImbalanceWatch = null;
let engine26PaperTradePlan = null;
let engine26PaperTradeTicket = null;
let engine26PaperTradeExecution = null;
let engine26GeometryPreviews = null;
let engine26TradePlanPreview = null;
let engine26ReplayMarker = null;
let engine26ProposedGeometry = null; 
let engine7SizingPreview = null;
let engine7PositionSizing = null; 

if (isEsIntradayScalp) {
  try {
    const openPaperTrades = engine26OpenPaperTrades;
const engine26 = buildEngine26PaperTradePlan({
  symbol,
  strategyId: s.strategyId,
  tf: s.tf,
  permission: finalPermission,
  engine22WaveStrategy,
  engine25Context,
  confluence: patchedConfluence,
  engine15Decision,

  engine26GeneralLocation,
  engine26LocationCandidate,
  engine26GeometryHandoff,

  openPaperTrades,
  dailyBars:
    marketMeter?.layers?.emaPosture?.daily?.bars || [],
});

    engine26ImbalanceWatch = engine26.engine26ImbalanceWatch || null;
    engine26StructuralContext = engine26.engine26StructuralContext || null;
    engine26ReactionHandoff =
      engine26?.engine26ReactionHandoff ||
      engine26StructuralContext?.engine26ReactionHandoff ||
      engine26StructuralContext?.reactionHandoff ||
      engine26ReactionHandoff ||
      null;
    engine26PaperTradePlan = engine26.engine26PaperTradePlan || null;
    engine26PaperTradeTicket = engine26.engine26PaperTradeTicket || null;
    engine26TradePlanPreview = engine26.engine26TradePlanPreview || null;
    engine26GeometryPreviews =
      engine26.engine26GeometryPreviews || null;
    engine26ProposedGeometry =
      engine26.engine26ProposedGeometry || null;
    engine7SizingPreview =
      buildEngine7ProposedSizingPreview({
        engine3V8: patchedConfluence?.context?.reaction?.engine3V8 ?? null,
        engine26ProposedGeometry,

    engine6PaperPermission:
      finalPermission?.paper || null,

    engine27MinuteReadiness: null,

    riskConfig:
      ES_PAPER_RISK_CONFIG,

    snapshotTime:
      engine26ProposedGeometry?.snapshotTime ||
      nowIso(),
  });
    // V1 planner-only. Do not call Engine 8 from snapshot builder.
    engine26PaperTradeExecution = null;
    engine26ReplayMarker = buildEngine26ReplayMarker({
      symbol,
      strategyId: s.strategyId,
      engine26ImbalanceWatch,
      engine26StructuralContext,
      engine26PaperTradeTicket,
      engine26PaperTradeExecution,
      permission: finalPermission,
      confluence: patchedConfluence,
      engine15Decision,
    });
  } catch (err) {
    console.error("[E26 PAPER TRADE PLANNER ERROR]", err);

    engine26PaperTradePlan = {
      active: false,
      engine: "engine26.paperTradePlanner.v1",
      mode: "PAPER_ONLY",
      researchOnly: true,
      symbol,
      strategyId: s.strategyId,
      tf: s.tf,
      allowed: false,
      status: "NO_PAPER_TRADE",
      blockers: ["ENGINE26_PLANNER_FAILED"],
      reasonCodes: [
        "ENGINE26_PLANNER_FAILED",
        "NO_REAL_EXECUTION",
        "NO_ENGINE8_CALL_IN_SNAPSHOT_BUILD",
      ],
      debug: {
        error: String(err?.message || err),
        stack: String(err?.stack || ""),
      },
      noRealExecution: true,
      realExecutionAllowed: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
      createdAt: new Date().toISOString(),
    };
    
    engine26StructuralContext = null;
    engine26PaperTradeTicket = null;
    engine26PaperTradeExecution = null;
  }
}

 const lockedSignal = updateSignalLock({
  symbol,
  strategyId: s.strategyId,
  signalEvent: engine15Decision?.signalEvent,
});
   
  const engine15 = computeEngine15Readiness({
    symbol,
    strategyId: s.strategyId,
    engine16,
    engine3: patchedConfluence?.context?.reaction || null,
    engine4: patchedConfluence?.context?.volume || null,
    engine5: patchedConfluence || null,
    engine15Decision: engine15Decision || null,
  });

  let executionBias = "NORMAL";

  if (engine15?.readiness === "EXHAUSTION_READY") {
    if (engine15?.direction === "SHORT") {
      executionBias = "SHORT_PRIORITY";
    } else if (engine15?.direction === "LONG") {
      executionBias = "LONG_PRIORITY";
    }
  }
      console.log("[E22 DEBUG]", {
        strategyId: s.strategyId,
        tf: s.tf,
        condition: s.strategyId === "intraday_scalp@10m" && s.tf === "10m",
      });

      if (s.strategyId === "intraday_scalp@10m" && s.tf === "10m") {
        try {
          engine22Scalp = computeEngine22ScalpOpportunity({
            symbol,
            strategyId: s.strategyId,
            tf: s.tf,
            engine16,
            reaction: patchedConfluence?.context?.reaction || null,
            waveReaction: reaction?.waveReaction || null,
            engine2State,
            marketMind,
            marketMeter,

           // Engine 3 reaction-quality route for Engine 22 timeline.
           reactionContext: spyReactionQuality?.engine3Reaction || spyReactionQuality || null,

           // Engine 4 volume-participation route for Engine 22 timeline.
          volumeContext: spyVolumeBehavior?.engine4Volume || spyVolumeBehavior || null,

          // Engine 1 negotiated-zone truth for Engine 22 zone absorption.
          engine1Context,
        });
       } catch (err) {
         console.error("[E22 ERROR]", err);

         engine22Scalp = {
           ok: false,
           engine: "engine22.scalpOpportunity.v5.2",
           active: false,
           mode: "OBSERVATION_ONLY",
           symbol,
           strategyId: s.strategyId,
           tf: s.tf,
           state: "ENGINE22_ERROR",
           status: "NO_SCALP",
           readiness: "WAIT",
           setupType: "ENGINE22_ERROR",
           type: "ENGINE22_ERROR",
           direction: "NONE",
           needs: "FIX_ENGINE22_ERROR",
           allowLongEntry: false,
           allowShort: false,
           allowShortEntry: false,
           triggerConfirmed: false,
           trendVsWave: null,
           zoneAbsorption: null,
           runnerMode: null,
           reasonCodes: ["ENGINE22_COMPUTE_FAILED"],
           debug: {
             error: String(err?.message || err),
             stack: String(err?.stack || ""),
           },
         };
        }
      }

if (
  s.strategyId === "intraday_scalp@10m" &&
  s.tf === "10m"
) {
  try {
    if (
      engine22WaveStrategy &&
      typeof engine22WaveStrategy === "object"
    ) {
      engine22WaveStrategy =
        applyEngine22CurrentLifecycleStateContract(
          engine22WaveStrategy
        );
    }

    attachEngine22PullbackReactionToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });

    attachEngine22LifecycleReactionToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });

    // Keep the rest of your existing attachment calls unchanged.
      engine22WaveStrategy =
        applyEngine22CurrentLifecycleStateContract(engine22WaveStrategy);
     attachEngine22PullbackReactionToConfluence({
       patchedConfluence,
       engine22WaveStrategy,
       bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
     }); 
     attachEngine22LifecycleReactionToConfluence({
       patchedConfluence,
       engine22WaveStrategy,
       bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
     });
     attachCurrentLevelActionToConfluence({
       patchedConfluence,
       engine22WaveStrategy,
       engine25Context,
       engine1Context,

       strategy1CandleDirection: isEsIntradayScalp,
       
       bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
       bars30m: [],
       evaluationTimeMs,
     });

     attachFastImbalanceReactionToConfluence({
       patchedConfluence,
       engine22WaveStrategy,
       engine26ReactionHandoff,
       engine26StructuralContext,
       previousCanonicalDirection:
         previousEngine3CanonicalDirection,

       previousReactionConfirmed:
         previousEngine3ReactionConfirmed,

       tenMinuteCompletedClose:
         strategy1TenMinuteCompletedClose,

       tenMinuteEma10:
         strategy1TenMinuteEma10,
       bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
       evaluationTimeMs,
     });

     attachEngine4FastImbalanceParticipationToConfluence({
       patchedConfluence,
       engine22WaveStrategy,
       bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
     });
    
     attachEngine4CurrentScalpParticipationToConfluence({
       patchedConfluence,
       engine22WaveStrategy,
       engine26StructuralContext,
       bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
     });
     engine22WaveStrategy = {
       ...engine22WaveStrategy,
       currentLifecycleState: enrichCurrentLifecycleWithLivePriceAction({
         currentLifecycleState: engine22WaveStrategy?.currentLifecycleState || null,
         currentLevelAction:
           patchedConfluence?.context?.reaction?.currentLevelAction || null,
      }),
    };

    attachEngine22LifecycleParticipationToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars: marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
    }); 
    attachEngine4AuthorizedReactionParticipation({
      patchedConfluence,
      engine26LocationCandidate,
      engine26ReactionHandoff,
    });       
    
    } catch (err) {
      console.error("[E22G TRADE DECISION ERROR]", err);

if (
  engine22WaveStrategy &&
  typeof engine22WaveStrategy === "object"
) {
  engine22WaveStrategy = {
    ...engine22WaveStrategy,

    snapshotCompatibilityError: {
      active: true,

      source:
        "buildStrategySnapshot.tradeDecisionEnrichment",

      compatibilityOnly: true,
      authoritative: false,

      status: "SAFE_FAILURE",
      direction: "NONE",

      noExecution: true,
      noPermissionCreated: true,

      reasonCodes: [
        "SNAPSHOT_COMPATIBILITY_ENRICHMENT_FAILED",
        "ENGINE22_WAVE_TRUTH_UNCHANGED",
        "NO_EXECUTION",
        "NO_PERMISSION_CREATED",
      ],

      debug: {
        error:
          String(err?.message || err),

        stack:
          String(err?.stack || ""),
      },
    },
  };
}
  }
}
      if (
  s.strategyId === "intraday_scalp@10m" &&
  s.tf === "10m"
) {
  try {
    if (
      engine22WaveStrategy &&
      typeof engine22WaveStrategy === "object"
    ) {
      engine22WaveStrategy =
        applyEngine22CurrentLifecycleStateContract(
          engine22WaveStrategy
        );
    }

    attachEngine22PullbackReactionToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });

    attachEngine22LifecycleReactionToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });

    attachCurrentLevelActionToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      engine25Context,
      engine1Context,

      strategy1CandleDirection: isEsIntradayScalp,
      
      bars10m:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
      bars30m: [],
      evaluationTimeMs,
    });

    attachFastImbalanceReactionToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      engine26ReactionHandoff,
      engine26StructuralContext,
      previousCanonicalDirection:
        previousEngine3CanonicalDirection,

      previousReactionConfirmed:
        previousEngine3ReactionConfirmed,

      tenMinuteCompletedClose:
        strategy1TenMinuteCompletedClose,

      tenMinuteEma10:
        strategy1TenMinuteEma10,
      bars10m:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
      evaluationTimeMs,
    });

    attachEngine4FastImbalanceParticipationToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });
    
    attachEngine4CurrentScalpParticipationToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      engine26StructuralContext,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });

    engine22WaveStrategy = {
      ...engine22WaveStrategy,

      currentLifecycleState:
        enrichCurrentLifecycleWithLivePriceAction({
          currentLifecycleState:
            engine22WaveStrategy
              ?.currentLifecycleState ||
            null,

          currentLevelAction:
            patchedConfluence
              ?.context
              ?.reaction
              ?.currentLevelAction ||
            null,
        }),
    };

    attachEngine22LifecycleParticipationToConfluence({
      patchedConfluence,
      engine22WaveStrategy,
      bars:
        marketMeter?.layers?.emaPosture
          ?.tenMinute?.bars || [],
    });

    attachEngine4AuthorizedReactionParticipation({
      patchedConfluence,
      engine26LocationCandidate,
      engine26ReactionHandoff,
    });
  } catch (err) {
    console.error(
      "[E22G COMPATIBILITY ENRICHMENT ERROR]",
      err
    );

    if (
      engine22WaveStrategy &&
      typeof engine22WaveStrategy === "object"
    ) {
      engine22WaveStrategy = {
        ...engine22WaveStrategy,

        snapshotCompatibilityError: {
          active: true,

          source:
            "buildStrategySnapshot.compatibilityEnrichment",

          compatibilityOnly: true,
          authoritative: false,

          status: "SAFE_FAILURE",
          direction: "NONE",

          noExecution: true,
          noPermissionCreated: true,

          reasonCodes: [
            "SNAPSHOT_COMPATIBILITY_ENRICHMENT_FAILED",
            "ENGINE22_WAVE_TRUTH_UNCHANGED",
            "NO_EXECUTION",
            "NO_PERMISSION_CREATED",
          ],

          debug: {
            error:
              String(err?.message || err),

            stack:
              String(err?.stack || ""),
          },
        },
      };
    }
  }
}

/*
 * Engine 6 final canonical participation recalculation.
 *
 * The compatibility enrichment above may rebuild:
 *
 * patchedConfluence.context.volume.engine4AuthorizedReactionParticipation
 *
 * Engine 6 must publish permission based on the final canonical
 * Engine 4 object that is also published in the snapshot.
 *
 * This block does not loosen permission.
 * It does not create execution.
 * It does not create tickets.
 * It only recalculates Engine 6 from the final Engine 3/4 contracts.
 */
if (isEsIntradayScalp) {
  const finalCanonicalEngine3 =
    patchedConfluence?.context?.reaction?.paperScalpReaction || null;

  const finalCanonicalEngine4 =
    patchedConfluence?.context?.volume
      ?.engine4AuthorizedReactionParticipation || null;

  const recalculatedPermissionRaw =
    buildFinalPermissionFromEngine15({
      symbol,
      strategyId: s.strategyId,
      tf: s.tf,
      preliminaryPermission: permissionPreliminary,
      engine15Decision,
      marketRegime,
      zoneContext,
      engine5Analytics,
      engine25Context,
      engine22WaveStrategy,
      confluence: patchedConfluence,
      engine26ImbalanceWatch: engine26PrePermissionWatch,
      engine26LocationCandidate,

      engine3AuthorizedReaction:
        finalCanonicalEngine3,

      engine4AuthorizedParticipation:
        finalCanonicalEngine4,
    });

  const recalculatedPermission =
    preserveEngine6CandidateIdentity({
      permission: recalculatedPermissionRaw,

      engine26LocationCandidate,

      engine3AuthorizedReaction:
        finalCanonicalEngine3,

      engine4AuthorizedParticipation:
        finalCanonicalEngine4,
    });

  rememberEngine6ApprovedPaperPermission(recalculatedPermission);

  finalPermissionRaw =
    applyEngine6ApprovedPaperPermissionLock(recalculatedPermissionRaw);

  finalPermission =
    applyEngine6ApprovedPaperPermissionLock(recalculatedPermission);

  if (finalPermission?.paper?.allowed !== true) {
    engine26PaperTradeTicket = null;
    engine26PaperTradeExecution = null;

    if (
      engine26PaperTradePlan &&
      typeof engine26PaperTradePlan === "object"
    ) {
      engine26PaperTradePlan = {
        ...engine26PaperTradePlan,
        allowed: false,
        ticketAllowed: false,
        noExecution: true,
        realExecutionAllowed: false,
        brokerExecutionAllowed: false,
        schwabExecutionAllowed: false,
        staleSuppressedByEngine6Recalculation: true,
        reasonCodes: [
          ...(Array.isArray(engine26PaperTradePlan.reasonCodes)
            ? engine26PaperTradePlan.reasonCodes
            : []),
          "ENGINE6_RECALCULATED_AFTER_FINAL_ENGINE4",
          "ENGINE6_FINAL_PERMISSION_NOT_ALLOWED",
          "NO_TICKET",
          "NO_EXECUTION",
        ],
      };
    }
  }
 /*
   * Engine 26B dedicated Strategy 1 pipeline.
   *
   * This is intentionally rebuilt only after Engine 6 has completed
   * its final canonical Engine 3/4 recalculation and approved lock.
   * Engine 26B consumes the finalized locked paper package plus the
   * canonical Engine 26A location/zone facts.
   */
  engine26ProposedGeometry =
    buildEngine26BPipeline({
      symbol,
      strategyId: s.strategyId,
      permission: finalPermission,
      engine26LocationCandidate,
      engine26GeometryHandoff,
    });
}
  

if (
  String(symbol || "").toUpperCase() === "ES" &&
  s.strategyId === "intraday_scalp@10m" &&
  s.tf === "10m"
) {
  try {
    engine23Interpretation = interpretWaveEnvironment({
      symbol,
      price: Number.isFinite(price) ? price : null,
      engine22WaveStrategy,
      fib,
      engine2State,
      barsByTf: {
        "10m":
          marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
        "1h":
          marketMeter?.layers?.emaPosture?.oneHour?.bars || [],
        "4h":
          marketMeter?.layers?.emaPosture?.fourHour?.bars || [],
        "1d":
          marketMeter?.layers?.emaPosture?.daily?.bars || [],
      },
    });
  } catch (err) {
    console.error("[E23 ERROR]", err);

    engine23Interpretation = {
      ok: false,
      engine: "engine23.waveBehaviorInterpreter.v1",
      mode: "READ_ONLY",
      symbol,
      environment: "UNKNOWN",
      state: "W5_UNKNOWN",
      health: "UNKNOWN",
      directionBias: "NEUTRAL",
      activeDegree: null,
      higherDegreeContext: null,
      chaseAllowed: false,
      preferredEntry: "WAIT_FOR_ENGINE23_FIX",
      activeTargets: null,
      higherTargets: null,
      needs: ["FIX_ENGINE23_ERROR"],
      reasonCodes: ["ENGINE23_COMPUTE_FAILED"],
      summary:
        "Engine 23 failed while reading Engine 22 wave behavior.",
      debug: {
        error: String(err?.message || err),
        stack: String(err?.stack || ""),
      },
    };
  }
}
        

   const engine5TimingContext = buildEngine5TimingContext({
    confluence: patchedConfluence,
    engine15Decision,
    engine22WaveStrategy,
    engine23Interpretation,
  });

  patchedConfluence.timingContext = engine5TimingContext;

  if (analytics?.engine5) {
    analytics.engine5.timingContext = engine5TimingContext;
  }

  /*
   * Engine 26 Phase 9B — read-only Engine 22 Micro timing shadow.
   *
   * This is deliberately built AFTER Engine 26A candidate discovery and after
   * permission/geometry calculation. It cannot affect the candidate, identity,
   * reaction eligibility, Engine 6 permission, sizing, management or execution.
   */
  const engine26MicroTimingShadow =
    isEsIntradayScalp
      ? buildEngine26MicroTimingShadow({
          engine22WaveStrategy,
          engine26LocationCandidate,
        })
      : null;

  /*
   * Engine 28A Phase 10 — read-only acceptance telemetry.
   * This reads the already-computed canonical chain and records the first
   * waiting gate. It is intentionally assembled last and cannot feed upstream.
   */
  const engine28AMicroTimingAutomationShadow =
    isEsIntradayScalp
      ? buildMicroTimingAutomationShadow({
          engine22WaveStrategy,
          engine26MicroTimingShadow,
          engine26LocationCandidate,
          confluence: patchedConfluence,
          permission: finalPermission,
        })
      : null;

  /*
   * Micro + negotiated midpoint confluence.
   * Read-only quality context only: does not mutate Engine 26 setupGrade or
   * create permission. W1-W5 can qualify when the active Micro wave is at/near
   * the canonical negotiated midpoint.
   */
  const engine22MicroNegotiatedMidlineConfluence =
    isEsIntradayScalp
      ? buildMicroNegotiatedMidlineConfluence({
          engine22WaveStrategy,
          engine26LocationCandidate,
          bars10m:
            marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
          currentPrice:
            validPrice(price) ??
            validPrice(engine26LocationCandidate?.currentPrice) ??
            null,
          tickSize: 0.25,
        })
      : null;

  /*
   * Micro Position Awareness — read-only comparison of canonical Engine 10
   * OPEN ES/MES-family positions against Engine 22 Micro structure.
   * This is assembled after all canonical Strategy 1 owners so it cannot
   * create or alter permission, sizing, management, execution, or journal.
   */
  const microPositionContext =
    isEsIntradayScalp
      ? buildMicroPositionContext({
          engine22WaveStrategy,
          engine3Reaction:
            patchedConfluence?.context?.reaction?.paperScalpReaction || null,
          engine4Participation:
            patchedConfluence?.context?.volume?.engine4AuthorizedReactionParticipation || null,
          openTrades:
            engine10OpenEsFamilyTrades,
          currentPrice:
            validPrice(price) ??
            validPrice(engine26LocationCandidate?.currentPrice) ??
            null,
          realFillObserverState:
            readEngine8RealFillObserverState(),
          evaluationTimeMs,
          realMaxStalenessSec:
            Number(
              process.env.ENGINE13_REAL_POSITION_MAX_STALENESS_SECONDS ??
              120
            ),
        })
      : null;
     
   return {
    strategyId: s.strategyId,
    lockedSignal, 
    tf: s.tf,
    degree: s.degree,
    wave: s.wave,
    marketRegime,
    engine25Context,
    confluence: patchedConfluence,
    analytics,

    permissionPreliminary,

    permission: finalPermission,
     
    engine26GeneralLocation,
    engine26LocationCandidate,
    engine26ReactionHandoff,
    engine26GeometryHandoff,
    // engine26.location.v3 (null unless ENGINE26_LOCATION_V3 is on)
    ...(engine26LocationV3 ? { engine26Location: engine26LocationV3 } : {}),
    engine26MicroTimingShadow,
    engine28AMicroTimingAutomationShadow,
    engine22MicroNegotiatedMidlineConfluence,
    microPositionContext,

    engine26ImbalanceWatch,
    engine26StructuralContext,
    engine26TradePlanPreview,
    engine26GeometryPreviews,
    engine26PaperTradePlan,
    engine26PaperTradeTicket,
    engine26ProposedGeometry,
    engine7SizingPreview,
    engine26PaperTradeExecution,
    engine26ReplayMarker,

    engine6v2:
      isEsIntradayScalp
        ? {
            ...(permissionV2Resp?.json || {
              ok: false,
              status: permissionV2Resp?.status || 0,
              error: permissionV2Resp?.text || "no_v2",
            }),
            experimental: true,
            ignoredForES: true,
            authority: false,
            reason: "ENGINE6_V2_STALE_USES_ENGINE5_SCORE_NOT_ENGINE15",
          }
        : permissionV2Resp?.json || {
            ok: false,
            status: permissionV2Resp?.status || 0,
            error: permissionV2Resp?.text || "no_v2",
          },
    engine2,
    fibLevels: fib,
    engine16,
    engine22Scalp,
    engine22WaveStrategy,
    engine23Interpretation,
    engine15,
    engine15Decision,
    executionBias,
    momentum,
    context: engine1Context,
  };
}

async function buildEngine2State(symbol) {
  const contextResp = await fetchJson(
    `${CORE_BASE}/api/v1/engine5-context?symbol=${symbol}&tf=1h`,
    30000
  );

  const engine1Context = contextResp?.json || {};

  const contextPrice = Number(engine1Context?.meta?.current_price ?? NaN);

  const futuresPrice = isFuturesSymbol(symbol)
    ? await fetchCurrentPriceForSymbol({
        symbol,
        tf: "10m",
      }).catch(() => null)
    : null;

  const currentPrice =
    futuresPrice != null
      ? futuresPrice
      : Number.isFinite(contextPrice)
      ? contextPrice
      : null;

  const [primaryRaw, intermediateRaw, minorRaw, minuteRaw, microRaw] = await Promise.all([
    buildEngine2Block({ symbol, degree: "primary", tf: "1d", currentPrice }).catch(() => null),
    buildEngine2Block({ symbol, degree: "intermediate", tf: "1h", currentPrice }).catch(() => null),
    buildEngine2Block({ symbol, degree: "minor", tf: "1h", currentPrice }).catch(() => null),
    buildEngine2Block({ symbol, degree: "minute", tf: "10m", currentPrice }).catch(() => null),
    buildEngine2Block({ symbol, degree: "micro", tf: "10m", currentPrice }).catch(() => null),
  ]); 

  const intermediateLevelRows = getManualLevelRowsFor({
    symbol,
    degree: "intermediate",
  });

  const minorLevelRows = getManualLevelRowsFor({
    symbol,
    degree: "minor",
  });

  const minuteLevelRows = getManualLevelRowsFor({
    symbol,
    degree: "minute",
    tf: "10m",
  });

  const microLevelRows = getManualLevelRowsFor({
    symbol,
    degree: "micro",
    tf: "10m",
  });

  const intermediateWithLevels = attachManualLevelsToEngine2Block(
    intermediateRaw,
    intermediateLevelRows
  );

  const minorWithLevels = attachManualLevelsToEngine2Block(
    minorRaw,
    minorLevelRows
  );

  const minuteWithLevels = attachManualLevelsToEngine2Block(
    minuteRaw,
    minuteLevelRows
  );

  const microWithLevels = attachManualLevelsToEngine2Block(
    microRaw,
    microLevelRows
  );

  const primary = enrichEngine2BlockWithExtensions(primaryRaw);
  const intermediate = enrichEngine2BlockWithExtensions(intermediateWithLevels);
  const minor = enrichEngine2BlockWithExtensions(minorWithLevels);
  const minute = enrichEngine2BlockWithExtensions(minuteWithLevels);
  const micro = enrichEngine2BlockWithExtensions(microWithLevels);
   
  const activeExtensions = {
    scalp: pickActiveExtension(
      micro?.waveExtension,
      pickActiveExtension(minute?.waveExtension, minor?.waveExtension)
    ),
    swing: pickActiveExtension(
      minor?.waveExtension,
      intermediate?.waveExtension
    ),
    position: pickActiveExtension(
      intermediate?.waveExtension,
      primary?.waveExtension
    ),
  };
  let correctionDirection = null;

  if (intermediate?.waveMode === "CORRECTIVE") {
    correctionDirection = "UP";
  }

  return {
    primary,
    intermediate,
    minor,
    minute,
    micro,

    activeExtensions,

    primaryPhase: primary?.phase ?? "UNKNOWN",
    intermediatePhase: intermediate?.phase ?? "UNKNOWN",
    minorPhase: minor?.phase ?? "UNKNOWN",
    minutePhase: minute?.phase ?? "UNKNOWN",
    microPhase: micro?.phase ?? "UNKNOWN",

    intermediateWaveMode: intermediate?.waveMode ?? null,
    correctionDirection,
  };
}
/* -----------------------------
   Build snapshot
------------------------------*/
async function buildSnapshot() {
  console.log("Starting strategy snapshot build...");
  const evaluationTimeMs = Date.now();

  const previousSnapshot = loadPreviousSnapshotSafe();
  const engine25Context = loadEngine25Context();

  const momentum = await fetchMomentumContext(symbol);
  const engine2State = await buildEngine2State(symbol);
  console.log("Momentum fetched");

const [
  marketMind,
  engine21TenMin,
  engine21ThirtyMin,
  tenMinuteLayer,
  emaPosture,
  spyReactionQuality,
  spyVolumeBehavior,
  engine3DiagnosticBars,
] = await Promise.all([
  fetchLiveMarketMeter(),
   
  fetchEngine21Alignment("10m"),
   
  fetchEngine21Alignment("30m"),
   
  buildTenMinuteLayer({   
    symbol,
    coreBase: CORE_BASE,
    fetchJson,
    limit: 120,
  }).catch((err) => ({
    label: "10m Trigger Layer",
    close: null,
    ema10: null,
    ema20: null,
    distanceToEma10: null,
    distanceToEma10Pct: null,
    distanceToEma20: null,
    distanceToEma20Pct: null,
    state: "UNKNOWN",
    lastBarTime: null,
    barCount: 0,
    source: "/api/v1/ohlc",
    error: String(err?.message || err),
  })),
   buildEmaPostureBlock(symbol, evaluationTimeMs).catch((err) => ({
    symbol,
    source: "EMA10_POSTURE_FAILED",
    tenMinute: {
      ok: false,
      tf: "10m",
      state: "UNKNOWN",
      error: String(err?.message || err),
    },
    oneHour: {
      ok: false,
      tf: "1h",
      state: "UNKNOWN",
      error: String(err?.message || err),
    },
    fourHour: {
      ok: false,
      tf: "4h",
      state: "UNKNOWN",
      error: String(err?.message || err),
    },
    daily: {
      ok: false,
      tf: "1d",
      state: "UNKNOWN",
      error: String(err?.message || err),
    },
  })),
  fetchSpyReactionQuality(symbol, "10m").catch((err) => ({
    ok: false,
    error: "SPY_REACTION_QUALITY_FETCH_FAILED",
    detail: String(err?.message || err),
  })),
  fetchSpyVolumeBehavior(symbol, "10m").catch((err) => ({
    ok: false,
    error: "SPY_VOLUME_BEHAVIOR_FETCH_FAILED",
    detail: String(err?.message || err),
  })),
String(symbol || "").toUpperCase() === "ES"
  ? fetchEngine3DiagnosticBarStack({
      symbol,
      limit: 120,
      coreBase: CORE_BASE,
      fetchJson,
    })
  : Promise.resolve({
      oneMinute: {
        ok: false,
        timeframe: "1m",
        bars: [],
        diagnosticOnly: true,
        reasonCode: "ENGINE3_DIAGNOSTIC_NOT_ENABLED_FOR_NON_ES",
        detail: null,
      },

      fiveMinute: {
        ok: false,
        timeframe: "5m",
        bars: [],
        diagnosticOnly: true,
        reasonCode: "ENGINE3_DIAGNOSTIC_NOT_ENABLED_FOR_NON_ES",
        detail: null,
      },
    }),
]);
   

// NEW Engine 3 (audit F07): 600 completed 5m bars (~50 h) so a GO is rebuilt from its own visit even in long sessions,
// across the daily halt and weekends. Only when ENGINE3_NEXT_ENABLED or ENGINE3_V8_ENABLED (v8 builds its 10m candles and
// the 30m trend line from them); a failure falls back to the shared 120 bars (v8 then says WAIT if the visit is cut off).
if ((engine3NextEnabled(process.env) || engine3V8Enabled(process.env)) && String(symbol || "").toUpperCase() === "ES" && engine3DiagnosticBars) {
  try {
    engine3DiagnosticBars.fiveMinuteNext = await fetchEngine3DiagnosticBars({ symbol, timeframe: "5m", limit: 600, coreBase: CORE_BASE, fetchJson });
  } catch { engine3DiagnosticBars.fiveMinuteNext = null; }
}

console.log("Live Market Meter fetched");
console.log("Engine21 alignment fetched");

  const marketRegime = computeMarketRegime({
    score10m: marketMind?.score10m,
    score30m: marketMind?.score30m,
    score1h: marketMind?.score1h,
    score4h: marketMind?.score4h,
    scoreEOD: marketMind?.scoreEOD,
    state10m: marketMind?.state10m,
    state30m: marketMind?.state30m,
    state1h: marketMind?.state1h,
    state4h: marketMind?.state4h,
    stateEOD: marketMind?.stateEOD,
  });

  console.log(
    "Market regime computed:",
    marketRegime?.regime,
    marketRegime?.directionBias,
    marketRegime?.strictness
  );

  const marketMeter = buildMarketMeterLayers(marketMind);

  marketMeter.layers = marketMeter.layers || {};
  marketMeter.layers.tenMinute = {
    ...tenMinuteLayer,
    score: marketMind?.score10m ?? null,
    trendState: marketMind?.state10m ?? null,
  };

  marketMeter.layers.emaPosture = emaPosture;
  marketMeter.layers.tenMinuteEma10 = emaPosture?.tenMinute || null;
  marketMeter.layers.oneHourEma10 = emaPosture?.oneHour || null;
  marketMeter.layers.fourHourEma10 = emaPosture?.fourHour || null;
  marketMeter.layers.dailyEma10 = emaPosture?.daily || null; 
  const result = {
  ok: true,
  symbol,
  now: nowIso(),
  includeContext: true,
  marketMind,
  marketMeter,
  emaPosture,
  marketRegime,
  engine25Context,
  momentum,
  engine2State,
  engine21Alignment: {
    tenMin: engine21TenMin,
    thirtyMin: engine21ThirtyMin,
  },
  engine16: null,
  strategyAccountRegistry:
    String(symbol || "").toUpperCase() === "ES"
      ? getStrategyAccountRegistry()
      : null,
  strategyAccountMonitoring: null,
  strategies: {},
};

  // Independent read-only history solely for the legacy Micro W3-touch / W4
  // candidate sidecar. Never feeds execution, permission, or legacy wave inputs.
  let engine22MicroW3EvidenceBars = [];
  if (String(symbol).toUpperCase() === "ES") {
    try {
      const evidenceResponse = await fetchJson(
        `${CORE_BASE}/api/v1/futures/ohlc?symbol=ES&timeframe=10m&limit=500`,
        15000,
      );
      const payload = evidenceResponse?.json;
      if (evidenceResponse?.ok === true) {
        engine22MicroW3EvidenceBars = Array.isArray(payload)
          ? payload : Array.isArray(payload?.bars) ? payload.bars : [];
      }
    } catch (error) {
      console.warn("[Engine22 W3/W4 shadow] standalone 10m evidence unavailable:",
        String(error?.message || error));
    }
  }

  // V3 shadow-only native 5m source; legacy Micro/Engine3 inputs are unchanged.
  let engine22V3FiveMinuteBars = [];
  if (String(symbol).toUpperCase() === "ES") {
    try {
      const v3Response = await fetchJson(
        `${CORE_BASE}/api/v1/futures/ohlc?symbol=ES&timeframe=5m&limit=300`,
        15000,
      );
      const payload = v3Response?.json;
      if (v3Response?.ok === true) {
        engine22V3FiveMinuteBars = Array.isArray(payload)
          ? payload : Array.isArray(payload?.bars) ? payload.bars : [];
      }
    } catch (error) {
      console.warn("[Engine22 V3 shadow] independent 5m evidence unavailable:",
        String(error?.message || error));
    }
  }

  for (const s of STRATEGIES) {
    let engine16ForStrategy = null;
  try {
  let engine2Context = {
    primary: engine2State?.primary ?? null,
    intermediate: engine2State?.intermediate ?? null,
    minor: engine2State?.minor ?? null,
  };

  if (isFuturesSymbol(symbol)) {
    if (s.strategyId === "intraday_scalp@10m") {
      engine16ForStrategy = await computeEngine16EsRegimeLayers({
        symbol,
        emaPosture,
        engine2State,
        reaction: null,
        volume: null,
      });

      console.log(`Engine16ES regime layers built for ${s.strategyId} @ ${s.tf}`);
    } else {
      engine16ForStrategy = skippedEngine16(
        symbol,
        s.tf,
        marketRegime,
        engine2Context
      );

      console.log(`Engine16ES skipped for ${s.strategyId} @ ${s.tf}`);
    }
  } else if (isEngine16EnabledForStrategy(s.strategyId)) {
    engine16ForStrategy = await buildEngine16Direct(
      symbol,
      s.tf,
      marketRegime,
      engine2Context
    );

    console.log(`Engine16 built directly for ${s.strategyId} @ ${s.tf}`);
  } else {
    engine16ForStrategy = skippedEngine16(
      symbol,
      s.tf,
      marketRegime,
      engine2Context
    );

    console.log(`Engine16 skipped for ${s.strategyId} @ ${s.tf}`);
  }
  const strategy = await processStrategy(
  s,
  momentum,
  marketMind,
  marketMeter,
  marketRegime,
  engine16ForStrategy,
  engine2State,
  spyReactionQuality,
  spyVolumeBehavior,
  engine25Context,
  previousSnapshot,
  evaluationTimeMs, 
  engine3DiagnosticBars,
  engine22MicroW3EvidenceBars,
  engine22V3FiveMinuteBars
);

const executionSymbol =
  strategy?.symbol ||
  strategy?.instrument ||
  strategy?.underlyingSymbol ||
  strategy?.confluence?.context?.symbol ||
  strategy?.confluence?.context?.instrument ||
  (String(s.strategyId || "") === "intraday_scalp@10m" ? "ES" : symbol);

const executionState = getExecutionState(executionSymbol, s.strategyId);

result.strategies[s.strategyId] = {
  ...strategy,
  executionState,
};

// Development-only opt-in. Never blocks strategy snapshots or trading.
// Persist on a durable mounted volume before enabling in any environment.
if (process.env.ENGINE22_WAVE_HISTORY_ENABLED==="true" && String(symbol).toUpperCase()==="ES" && s.strategyId==="intraday_scalp@10m") {
  const wave=result.strategies[s.strategyId]?.engine22WaveStrategy;
  const observation=buildWaveHistoryObservation({
    strategy:wave,
    observedAt:Number.isFinite(evaluationTimeMs)?new Date(evaluationTimeMs).toISOString():new Date().toISOString(),
    sourceSnapshotId:result.snapshotId??null,
  });
  const directory=process.env.ENGINE22_WAVE_HISTORY_DURABLE_DIR || "/var/data/replay/engine22-wave-history";
  if (!directory) {
    result.strategies[s.strategyId].engine22WaveHistory={available:false,reason:"DURABLE_JOURNAL_NOT_CONFIGURED"};
  } else if (!observation.ok) {
    result.strategies[s.strategyId].engine22WaveHistory={available:false,reason:observation.reason};
  } else if (!verifyEngine22HistoryMount({directory}).ok) {
    result.strategies[s.strategyId].engine22WaveHistory={available:false,reason:"ENGINE22_HISTORY_PERSISTENT_MOUNT_UNVERIFIED"};
  } else {
    try {
      const originalSourceEvents=collectExistingOwnerNodesV1({directory,publishedAt:observation.observedAt});
      const publishedWorkingEvents=collectPublishedWorkingNodeEventsV1({
        directory,packet:wave?.workingWaveNodes??null,
        publishedAt:observation.observedAt,
      });
      const nodeEvents=[...originalSourceEvents,...publishedWorkingEvents];
      const journal=appendWaveHistoryObservation({directory,observation,nodeEvents});
      let workbookStatus="UNCHANGED",workbookError=null;
      const workbookPath=joinWaveHistoryPath(directory,"Frye_Elliott_Wave_History.xlsx");
      const journalPath=joinWaveHistoryPath(directory,"wave-history.v1.jsonl");
      const workbookStale=!existsSync(workbookPath) ||
        (existsSync(journalPath) && statSync(workbookPath).mtimeMs<statSync(journalPath).mtimeMs);
      if(journal.status==="APPENDED" || workbookStale){
        try{exportWaveHistoryWorkbook({directory});workbookStatus="UPDATED";}
        catch(error){workbookStatus="FAILED";workbookError=String(error?.message||error);console.error("[ENGINE22 WAVE XLSX EXPORT ERROR]",workbookError);}
      }
      result.strategies[s.strategyId].engine22WaveHistory={
        available:true,schema:"engine22.waveHistoryObservation.v1",
        latestRevision:journal.revision,contentHash:journal.contentHash,
        workbookStatus,workbookFile:"Frye_Elliott_Wave_History.xlsx",workbookError,
        latestObservation:observation.content,
        historicalAsOfSupported:false,noExecution:true,
      };
    } catch (error) {
      console.error("[ENGINE22 WAVE HISTORY JOURNAL ERROR]",String(error?.message||error));
      result.strategies[s.strategyId].engine22WaveHistory={available:false,reason:"JOURNAL_PERSISTENCE_FAILED"};
    }
  }
}
} catch (err) {
  
      result.strategies[s.strategyId] = {
        strategyId: s.strategyId,
        tf: s.tf,
        degree: s.degree,
        wave: s.wave,
        marketRegime,
        confluence: { ok: false, error: String(err?.message || err) },
        permission: { ok: false, error: "builder_strategy_failed" },
        engine6v2: { ok: false, error: "builder_strategy_failed" },
        engine2: null,
        engine16: engine16ForStrategy || fallbackEngine16(symbol, s.tf, marketRegime),
        engine15: {
          ok: false,
          error: "builder_strategy_failed",
          readiness: "NO_SETUP",
          strategyType: "NONE",
          direction: "NONE",
          active: false,
          freshEntryNow: false,
        },
        engine15Decision: {
          ok: false,
          engine: "engine15.decisionReferee.v8.3",
          error: "builder_strategy_failed",
          strategyType: "NONE",
          direction: "NONE",
          readinessLabel: "WAIT",
          executionBias: "NONE",
          action: "NO_ACTION",
          priority: 0,
          entryStyle: "NONE",
          reasonCodes: ["BUILDER_STRATEGY_FAILED"],
          blockers: [String(err?.message || err)],
          conflicts: [],
          qualityGatePassed: false,
          momentumGatePassed: false,
          permissionGatePassed: false,
          qualityScore: 0,
          qualityGrade: "IGNORE",
          qualityBand: "INVALID",
          qualityBreakdown: {
            engine1: 0,
            engine2: 0,
            engine3: 0,
            engine4: 0,
            compression: 0,
          },
          permission: "UNKNOWN",
          sizeMultiplier: null,
          lifecycle: {
            lifecycleStage: "BUILDING",
            isFreshSetup: false,
            entryWindowOpen: false,
            freshEntryNow: false,
            signalPrice: null,
            currentPrice: null,
            barsSinceSignal: null,
            moveFromSignalPts: null,
            moveFromSignalAtr: null,
            zonesInPath: [],
            zonesHit: 0,
            targetCount: 0,
            targetProgress01: 0,
            firstTargetHit: false,
            secondTargetHit: false,
            runnerActive: false,
            setupCompleted: false,
            edgeRemainingPct: 100,
            nextFocus: "LOOK_FOR_NEXT_SETUP",
          },
          debug: {},
        },
        executionBias: "NORMAL",
        momentum,
        context: { ok: false, error: "builder_strategy_failed" },
      };
    }
  }

  /*
   * Engine 26 Subminute lane.
   *
   * Builds a genuine Subminute-owned Engine 26 contract.
   * Does not copy Minute candidate, zone, control map, or geometry.
   */
  if (String(symbol || "").toUpperCase() === "ES") {
    const minuteStrategy =
      result.strategies?.["intraday_scalp@10m"] || null;

    const subminuteSnapshotTime =
      result?.now ||
      nowIso();

    const subminuteCurrentPrice =
      validPrice(
        result?.marketMeter?.layers?.emaPosture
          ?.tenMinute?.close
      ) ??
      validPrice(
        result?.marketMeter?.layers?.tenMinute?.close
      ) ??
      validPrice(
        minuteStrategy?.context?.meta?.current_price
      ) ??
      validPrice(
        minuteStrategy?.context?.meta?.currentPrice
      ) ??
      null;

    const subminuteEngine26 =
      buildSubminuteEngine26({
        symbol,

        currentPrice:
          subminuteCurrentPrice,

        snapshotTime:
          subminuteSnapshotTime,

        engine22WaveStrategy:
          minuteStrategy?.engine22WaveStrategy ||
          null,

        engine1Context:
          minuteStrategy?.context ||
          null,

        tickSize:
          0.25,
      });

    const subminuteEngine26Candidate =
      subminuteEngine26?.engine26LocationCandidate ||
      null;

    const subminuteEngine26Identity =
      subminuteEngine26?.engine26PipelineIdentity ||
      subminuteEngine26Candidate?.pipelineIdentity ||
      null;

    const subminuteEngine27Decision =
      result.engine27Strategies
        ?.engine27TraderDecision
        ?.decisions
        ?.subminute ||
      null;

    const subminuteEngine6CandidateId =
      subminuteEngine26Candidate?.candidateId ||
      subminuteEngine26Identity?.candidateId ||
      null;

    const subminuteEngine6ZoneId =
      subminuteEngine26Candidate?.zoneId ||
      subminuteEngine26Identity?.zoneId ||
      null;

    const subminuteEngine6Symbol =
      subminuteEngine26Candidate?.symbol ||
      subminuteEngine26Identity?.symbol ||
      symbol ||
      "ES";

    const subminuteEngine6Direction =
      subminuteEngine26Candidate?.direction ||
      subminuteEngine26Identity?.direction ||
      subminuteEngine27Decision?.direction ||
      "NONE";

    const subminuteEngine6SetupType =
      subminuteEngine26Candidate?.setupType ||
      subminuteEngine26Identity?.setupType ||
      subminuteEngine27Decision?.setupType ||
      "SUBMINUTE_ENGINE26_LOCATION_CANDIDATE";

    const subminuteEngine6SnapshotTime =
      subminuteEngine26Candidate?.snapshotTime ||
      subminuteEngine26Identity?.snapshotTime ||
      subminuteEngine27Decision?.snapshotTime ||
      subminuteSnapshotTime ||
      result?.now ||
      nowIso();

    const subminuteEngine6IdentityValid =
      subminuteEngine26Candidate != null &&
      subminuteEngine6CandidateId != null &&
      subminuteEngine6ZoneId != null &&
      subminuteEngine26Candidate?.candidateId ===
        subminuteEngine6CandidateId &&
      subminuteEngine26Candidate?.zoneId ===
        subminuteEngine6ZoneId &&
      (
        subminuteEngine26Identity?.candidateId == null ||
        subminuteEngine26Identity.candidateId === subminuteEngine6CandidateId
      ) &&
      (
        subminuteEngine26Identity?.zoneId == null ||
        subminuteEngine26Identity.zoneId === subminuteEngine6ZoneId
      );
    const subminuteEngine6Permission = {
      engine: "engine6.subminute.permission.v1",
      source: "buildStrategySnapshot.subminuteEngine6Permission",
      mode: "PAPER_ONLY",

      laneId: "subminute",
      strategyId: "subminute_scalp@10m",
      symbol: subminuteEngine6Symbol,

      candidateId: subminuteEngine6CandidateId,
      zoneId: subminuteEngine6ZoneId,

      direction: subminuteEngine6Direction,
      setupType: subminuteEngine6SetupType,
      snapshotTime: subminuteEngine6SnapshotTime,

      decision: "PAPER_STAND_DOWN",
      permissionState: subminuteEngine6IdentityValid
        ? "WATCH_ONLY_CONFIRMATION_REQUIRED"
        : "IDENTITY_MISMATCH_STAND_DOWN",

      allowed: false,
      paperAllowed: false,
      ticketAllowed: false,
      watchOnly: true,
      executable: false,
      noExecution: true,

      realExecutionAllowed: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,

      identity: {
        laneId: "subminute",
        strategyId: "subminute_scalp@10m",
        candidateId: subminuteEngine6CandidateId,
        zoneId: subminuteEngine6ZoneId,
        engine26CandidateId:
          subminuteEngine26Candidate?.candidateId || null,
        engine26ZoneId:
          subminuteEngine26Candidate?.zoneId || null,
        pipelineCandidateId:
          subminuteEngine26Identity?.candidateId || null,
        pipelineZoneId:
          subminuteEngine26Identity?.zoneId || null,
        identityValid: subminuteEngine6IdentityValid,
      },

      sourceInputs: {
        engine26LocationCandidate:
          subminuteEngine26Candidate != null,
        engine26PipelineIdentity:
          subminuteEngine26Identity != null,
        engine26LocationContext:
          subminuteEngine26?.engine26LocationContext != null,
        engine26ControlMap:
          subminuteEngine26?.engine26ControlMap != null,
        engine26ProposedGeometry:
          subminuteEngine26?.engine26ProposedGeometry != null,
        engine27TraderDecision:
          subminuteEngine27Decision != null,
        engine3SubminuteReaction:
          false,
        engine4SubminuteParticipation:
          false,
      },

      reasonCodes: [
        "ENGINE6_SUBMINUTE_PERMISSION_ATTACHED",
        subminuteEngine6IdentityValid
          ? "SUBMINUTE_IDENTITY_CONFIRMED"
          : "SUBMINUTE_IDENTITY_MISMATCH",
        "ENGINE26_SUBMINUTE_CANDIDATE_CONSUMED",
        subminuteEngine27Decision
          ? "ENGINE27_SUBMINUTE_DECISION_CONSUMED"
          : "ENGINE27_SUBMINUTE_DECISION_NOT_AVAILABLE",
        "ENGINE3_SUBMINUTE_REACTION_REQUIRED",
        "ENGINE4_SUBMINUTE_PARTICIPATION_REQUIRED",
        "PAPER_ALLOWED_FALSE",
        "TICKET_ALLOWED_FALSE",
        "WATCH_ONLY",
        "NO_EXECUTION",
      ].filter(Boolean),
    };

    result.strategies["subminute_scalp@10m"] = {
      strategyId:
        "subminute_scalp@10m",

      laneId:
        "subminute",

      tf:
        "10m",

      triggerTimeframe:
        "10m",

      contextTimeframe:
        "1h",

      engine15Required:
        false,

      engine15Bypassed:
        true,

      engine26LocationCandidate:
        subminuteEngine26
          ?.engine26LocationCandidate ||
        null,

      engine26PipelineIdentity:
        subminuteEngine26
          ?.engine26PipelineIdentity ||
        null,

      engine26LocationContext:
        subminuteEngine26
          ?.engine26LocationContext ||
        null,

      engine26ControlMap:
        subminuteEngine26
          ?.engine26ControlMap ||
        null,

      engine26ProposedGeometry:
        subminuteEngine26
          ?.engine26ProposedGeometry ||
        null,

      engine6Permission:
        subminuteEngine6Permission,

      permissionState:
        subminuteEngine6Permission.permissionState,

      noPermissionCreated:
        false,

      noExecution:
        true,
    };
  }

  preserveLastGoodEngine22Timeline(result, previousSnapshot);

  // Engine 27 — five independent read-only strategy decisions.
  // Reads completed Engine 22, Engine 3, Engine 4, Engine 6, and Engine 26 context.
  // Does not create permission, sizing, tickets, execution, or journal records.
  result.engine27Strategies = buildEngine27Strategies({
  snapshot: result,
});
  // Optional, read-only cross-market level publication. This is POST Engine 6:
  // it cannot change reaction, permission, execution or Engine 10 accounting.
  // Optional, lock-guarded update on the SAME instance that owns the Render disk.
  // Best-effort only, after Engine6 is settled; no permission or journal mutation.
  result.engine27Strategies.engine27CrossMarketRefresh =
    await maybeRefreshEngine27CrossMarketLevelsV1({
      filePath: process.env.ENGINE27_CROSS_MARKET_LEVELS_PATH ?? null,
      apiKey: process.env.POLYGON_API_KEY ?? process.env.MASSIVE_API_KEY ?? null,
    });
  result.engine27Strategies.engine27CrossMarketLevels =
    readEngine27CrossMarketLevelsV1({
      filePath: process.env.ENGINE27_CROSS_MARKET_LEVELS_PATH ?? null,
    });
  result.engine27Strategies.engine27CrossMarketAssessment =
    buildEngine27CrossMarketAssessmentV1({publication:result.engine27Strategies.engine27CrossMarketLevels});
  result.engine27Strategies.engine27LiveCrossMarketReactions =
    await buildEngine27LiveCrossMarketReactionsV1({levels:result.engine27Strategies.engine27CrossMarketLevels,apiKey:process.env.POLYGON_API_KEY ?? process.env.MASSIVE_API_KEY ?? null});
  // Canonical Engine1 ES chart zones, read-only: never infer from chart pixels.
  result.engine27Strategies.engine27EsInstitutionalContext =
    String(symbol).toUpperCase()==="ES"
      ? readEngine27EsInstitutionalContextV1()
      : {schema:"engine27.esInstitutionalContext.v1",symbol:"ES",available:false,
         reasonCodes:["ES_ONLY_SOURCE"],institutionalParents:[],negotiatedZones:[]};
  result.engine27Strategies.engine27UnifiedMarketContext =
    buildEngine27UnifiedMarketContextV1({
      snapshot: result,
      levels: result.engine27Strategies.engine27CrossMarketLevels,
      assessment: result.engine27Strategies.engine27CrossMarketAssessment,
      esZones: result.engine27Strategies.engine27EsInstitutionalContext,
      engine25: engine25Context,
      engine29: loadJsonFileSafe(`${DATA_DIR}/engine29-cross-market-stress.json`),
    });
  result.engine27Strategies.engine27MicroIntelligence = buildEngine27MicroIntelligenceV1({
    working: result.engine27Strategies.engine27WorkingSevenDegrees,
    context: result.engine27Strategies.engine27UnifiedMarketContext,
    reactions: result.engine27Strategies.engine27LiveCrossMarketReactions,
    price: Number.isFinite(result?.strategies?.["intraday_scalp@10m"]?.engine22WaveStrategy?.currentWavelength?.currentPrice)
      ? result.strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength.currentPrice : null,
  });


  // Operational proof — source status only; no prices, credentials or private positions.
  console.log("[ENGINE27_CROSS_MARKET_STATUS]", JSON.stringify({
    refreshState: result.engine27Strategies.engine27CrossMarketRefresh?.state ?? "UNKNOWN",
    publicationAvailable: result.engine27Strategies.engine27CrossMarketLevels?.available === true,
    QQQ: {
      available: result.engine27Strategies.engine27CrossMarketLevels?.instruments?.QQQ?.available === true,
      asOf: result.engine27Strategies.engine27CrossMarketLevels?.instruments?.QQQ?.lastCandleTime ?? null,
      zones: result.engine27Strategies.engine27CrossMarketLevels?.instruments?.QQQ?.levels?.length ?? 0,
    },
    VIX: {
      available: result.engine27Strategies.engine27CrossMarketLevels?.instruments?.VIX?.available === true,
      asOf: result.engine27Strategies.engine27CrossMarketLevels?.instruments?.VIX?.lastCandleTime ?? null,
      zones: result.engine27Strategies.engine27CrossMarketLevels?.instruments?.VIX?.levels?.length ?? 0,
    },
  }));



/*
 * Engine 8 — Subminute canonical execution state.
 *
 * Read-only attachment only.
 *
 * This block:
 * - consumes only Subminute-owned contracts
 * - preserves current Engine 26 / Engine 6 identity
 * - does not create Engine 7 or Engine 9 readiness
 * - does not create IDs, orders, fills, journal entries, or broker calls
 * - does not change the Engine 27 lifecycle
 */
if (
  String(symbol || "").toUpperCase() === "ES"
) {
  const subminute =
    result.strategies?.[
      "subminute_scalp@10m"
    ] || null;

  if (subminute) {
    const subminuteEngine6Permission =
      subminute.engine6Permission ||
      null;

    const subminuteEngine9Plan =
      subminute
        .engine9OfficialManagementPlan ||
      null;

    const subminuteEngine7Sizing =
      subminute.engine7PositionSizing ||
      null;

    const subminuteStrategyId =
      subminute.strategyId ||
      subminuteEngine6Permission
        ?.strategyId ||
      "subminute_scalp@10m";

    const subminuteCandidateId =
      subminuteEngine9Plan
        ?.candidateId ||
      subminuteEngine7Sizing
        ?.candidateId ||
      subminuteEngine6Permission
        ?.candidateId ||
      subminuteEngine6Permission
        ?.identity
        ?.candidateId ||
      subminute
        ?.engine26LocationCandidate
        ?.candidateId ||
      null;

    const subminuteZoneId =
      subminuteEngine9Plan
        ?.zoneId ||
      subminuteEngine7Sizing
        ?.zoneId ||
      subminuteEngine6Permission
        ?.zoneId ||
      subminuteEngine6Permission
        ?.identity
        ?.zoneId ||
      subminute
        ?.engine26LocationCandidate
        ?.zoneId ||
      null;

    const subminutePlanId =
      subminuteEngine9Plan?.planId ||
      subminuteEngine7Sizing?.planId ||
      null;

    const subminuteDuplicateState =
      getEngine8DuplicateState({
        strategyId:
          subminuteStrategyId,

        candidateId:
          subminuteCandidateId,

        planId:
          subminutePlanId,
      });

    subminute.engine8PaperOrder =
      buildEngine8CanonicalPaperAdapter({
        engine6PaperPermission:
          subminuteEngine6Permission,

        engine9OfficialManagementPlan:
          subminuteEngine9Plan,

        engine7PositionSizing:
          subminuteEngine7Sizing,

        duplicateState:
          subminuteDuplicateState,

        paperExecutionEnabled:
          process.env
            .ENGINE8_PAPER_ONLY === "1",

        liveTradingEnabled:
          process.env
            .ENGINE8_LIVE_TRADING_ENABLED ===
          "1",

        allowLiveFutures:
          process.env
            .ENGINE8_ALLOW_LIVE_FUTURES ===
          "1",
      });
  }
}  
  /*
 * Engine 9 — Official Management Plan
 *
 * Runs after Engine 27E so it can read the final Minute readiness
 * and the validated Minute Fibonacci target ladder.
 *
 * Engine 9:
 * - validates official entry / stop / targets
 * - preserves candidate identity
 * - creates planId
 * - remains non-executing
 *
 * Engine 9 does not:
 * - create permission
 * - create quantity
 * - create tradeId
 * - create idempotencyKey
 * - create orders
 * - call Engine 8
 */
if (
  String(symbol || "").toUpperCase() === "ES"
) {
  const scalp =
    result.strategies?.[
      "intraday_scalp@10m"
    ] || null;

  if (scalp) {
    const engine27MinuteDecision =
      result
        ?.engine27Strategies
        ?.engine27TraderDecision
        ?.decisions
        ?.minute ||
      null;

    const engine27MinuteFib =
      result
        ?.engine27Strategies
        ?.engine27FibIntelligence
        ?.minute ||
      null;

    /*
     * Rebuild Engine 7A once after Engine 27E exists.
     *
     * The earlier per-strategy pass currently supplies:
     * engine27MinuteReadiness: null
     *
     * This second deterministic build replaces it with the completed
     * Engine 27E Minute readiness object.
     */
// Strategy 1 one stop number (owner Dec 19 14:36, switch STRATEGY1_RISK40_SIZING_ENABLED): the trade uses
// Engine 3 v8's shown stop; the plan's stop only when Engine 3 shows none. Everything downstream
// (Engine 7, Engine 9, Engine 8, the ticket) reads this one geometry.
if (scalp.engine26ProposedGeometry) {
  try {
    scalp.engine26ProposedGeometry = withEngine3StopForTrade(
      scalp.engine26ProposedGeometry,
      scalp.confluence?.context?.reaction?.engine3V8 ?? null
    );
  } catch (err) {
    console.error("[STRATEGY1 ENGINE3 STOP ERROR]", err?.message || err);
  }
}
const engine26BMinuteGeometry =
  scalp.engine26ProposedGeometry ||
  null;

const engine6MinutePaperPermission =
  scalp.permission?.paper ||
  null;

const engine27EMinuteReadiness =
  engine27MinuteDecision ||
  null;

/*
 * Engine 7A Phase 7 consumes only the canonical Minute contracts:
 *
 * Engine 6:
 * strategies["intraday_scalp@10m"].permission.paper
 *
 * Engine 26B:
 * strategies["intraday_scalp@10m"].engine26ProposedGeometry
 *
 * Engine 27E:
 * engine27Strategies.engine27TraderDecision.decisions.minute
 *
 * Engine 7A performs no identity repair and creates no management
 * or execution authority.
 */
const engine7MinuteInputs = {
  engine26ProposedGeometry:
    engine26BMinuteGeometry,

  engine6PaperPermission:
    engine6MinutePaperPermission,

  engine27MinuteReadiness:
    engine27EMinuteReadiness,

  riskConfig:
    ES_PAPER_RISK_CONFIG,

  snapshotTime:
    engine26BMinuteGeometry
      ?.snapshotTime ||
    result?.now ||
    nowIso(),
};

scalp.engine7SizingPreview =
  buildEngine7ProposedSizingPreview({
    ...engine7MinuteInputs,
    // 40-point rule (switch on): one stop number — Engine 3 v8's shown stop.
    engine3V8: scalp.confluence?.context?.reaction?.engine3V8 ?? null,
  });

// Engine 7 v3 in SHADOW (#987): same inputs, records any difference from v2. Never decides.
scalp.engine7V3Shadow = buildEngine7V3Shadow({
  inputs: engine7MinuteInputs,
  v2Preview: scalp.engine7SizingPreview,
});

scalp.engine9OfficialManagementPlan =
  buildEngine9OfficialManagementPlan({
    engine26ProposedGeometry:
      scalp.engine26ProposedGeometry || null,

    engine26LocationCandidate:
      scalp.engine26LocationCandidate || null,

    engine7SizingPreview:
      scalp.engine7SizingPreview || null,

    engine6PaperPermission:
      scalp.permission?.paper || null,

    engine27MinuteDecision,

    engine27MinuteFib,

    snapshotTime:
      scalp.engine26ProposedGeometry?.snapshotTime ||
      result?.now ||
      nowIso(),
  });

    

scalp.engine7PositionSizing =
  buildEngine7PositionSizingCompatibility({
    engine7Sizing:
      scalp.engine7SizingPreview || null,

    engine9OfficialManagementPlan:
      scalp.engine9OfficialManagementPlan || null,
  });

const engine8DuplicateState =
  getEngine8DuplicateState({
    strategyId:
      scalp.engine9OfficialManagementPlan
        ?.strategyId ||
     scalp.engine7PositionSizing
       ?.strategyId ||
     scalp.strategyId ||
     "intraday_scalp@10m",

    candidateId:
      scalp.engine9OfficialManagementPlan
        ?.candidateId ||
      scalp.engine7PositionSizing
        ?.candidateId ||
      null,

    planId:
      scalp.engine9OfficialManagementPlan
        ?.planId ||
      scalp.engine7PositionSizing
        ?.planId ||
      null,
  });

  scalp.engine8PaperOrder =
    buildEngine8CanonicalPaperAdapter({
      engine26LocationCandidate:
        scalp.engine26LocationCandidate || null,

      engine6PaperPermission:
        scalp.permission?.paper || null,

      engine9OfficialManagementPlan:
        scalp.engine9OfficialManagementPlan || null,

      engine7PositionSizing:
        scalp.engine7PositionSizing || null,

      duplicateState:
        engine8DuplicateState,

      paperExecutionEnabled:
        process.env.ENGINE8_PAPER_ONLY === "1",

      liveTradingEnabled:
        process.env.ENGINE8_LIVE_TRADING_ENABLED === "1",

      allowLiveFutures:
        process.env.ENGINE8_ALLOW_LIVE_FUTURES === "1",
    });

  // GO limit backup (ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF: same object): a RETEST_LIMIT permission never
  // gives a READY market order; Engine 8's working-order step freezes the adapter result at placement.
  scalp.engine8PaperOrder =
    wrapEngine8OrderForRetest({
      env: process.env,
      engine8PaperOrder: scalp.engine8PaperOrder,
      permission: scalp.permission?.paper || null,
    });

/*
 * Engine 10 — attach the existing durable Strategy 1 Journal record.
 *
 * Assembly-only:
 * - reads the Journal
 * - attaches the matching record
 * - creates no trade
 * - changes no lifecycle state
 * - performs no Replay calculation
 */
await attachEngine10JournalToCanonicalStrategy({
  result,
  strategyId: "intraday_scalp@10m",
  symbol: "ES",
});

    
const minuteDecision =
  result.engine27Strategies
    ?.engine27TraderDecision
    ?.decisions
    ?.minute ||
  null;

scalp.strategyTimeline =
  buildStrategyTimeline({
    laneId: "minute",
    strategyId: "intraday_scalp@10m",

    strategy: scalp,

    engine22:
      scalp.engine22WaveStrategy
        ?.degreeStates
        ?.minute ||
      null,

    engine26A:
      scalp.engine26LocationCandidate ||
      null,

    engine3:
      scalp.confluence
      ?.context
      ?.reaction
      ?.paperScalpReaction ||
    null,

    engine4:
      scalp.confluence
      ?.context
      ?.volume
      ?.engine4AuthorizedReactionParticipation ||
    null,

    engine6:
      scalp.permission?.paper ||
      null,

    engine26B:
      scalp.engine26ProposedGeometry ||
      null,

    engine27A:
      result.engine27Strategies
        ?.engine27WaveIntelligence
        ?.minute ||
      null,

    engine27B:
      result.engine27Strategies
        ?.engine27FibIntelligence
        ?.minute ||
      null,

    engine27E:
      minuteDecision,

    engine7A:
      scalp.engine7SizingPreview ||
      null,

    engine9:
      scalp.engine9OfficialManagementPlan ||
      null,

    engine7B:
      scalp.engine7PositionSizing ||
      null,

    engine8:
      scalp.engine8PaperOrder ||
      null,

    engine10:
      scalp.engine10Journal ||
      null,

    currentPrice:
      scalp.engine26LocationCandidate
        ?.currentPrice ??
      minuteDecision?.currentPrice ??
      result.engine27Strategies
        ?.engine27FibIntelligence
        ?.minute
        ?.currentPrice ??
      null,

    snapshotTime:
      scalp.engine26LocationCandidate
        ?.snapshotTime ??
      minuteDecision?.snapshotTime ??
      result.now ??
      null,
  });
  }
}

/*
 * Engine 27G — Canonical Subminute Strategy Timeline
 *
 * Uses only explicit Subminute-owned contracts.
 * No Minute candidate, zone, permission, geometry, sizing,
 * management, execution, or journal fallback is allowed.
 */
if (String(symbol || "").toUpperCase() === "ES") {
  const subminuteStrategy =
    result.strategies?.["subminute_scalp@10m"] ||
    null;

  const minuteStrategy =
    result.strategies?.["intraday_scalp@10m"] ||
    null;

  const subminuteDecision =
    result.engine27Strategies
      ?.engine27TraderDecision
      ?.decisions
      ?.subminute ||
    null;

  if (subminuteStrategy) {
    subminuteStrategy.strategyTimeline =
      buildStrategyTimeline({
        laneId: "subminute",
        strategyId: "subminute_scalp@10m",

        strategy: subminuteStrategy,

        /*
         * Engine 22 owns the five-degree structure under the existing
         * Engine 22 wave strategy. Only the explicit Subminute degree
         * object is provided here.
         */
        engine22:
          minuteStrategy
            ?.engine22WaveStrategy
            ?.degreeStates
            ?.subminute ||
          null,

        /*
         * Genuine Subminute-owned Engine 26A candidate/location.
         */
        engine26A:
          subminuteStrategy
            ?.engine26LocationCandidate ||
          null,

        /*
         * Use only explicitly attached Subminute Engine 3 output.
         * No Minute confluence fallback.
         */
        engine3:
          subminuteStrategy
            ?.engine3Reaction ||
          subminuteStrategy
            ?.engine3AuthorizedReaction ||
          null,

        /*
         * Use only explicitly attached Subminute Engine 4 output.
         * No Minute confluence fallback.
         */
        engine4:
          subminuteStrategy
            ?.engine4Participation ||
          subminuteStrategy
            ?.engine4AuthorizedParticipation ||
          null,

        /*
         * Genuine Subminute-owned Engine 6 permission.
         */
        engine6:
          subminuteStrategy
            ?.engine6Permission ||
          null,

        /*
         * Genuine Subminute-owned Engine 26B proposed geometry.
         */
        engine26B:
          subminuteStrategy
            ?.engine26ProposedGeometry ||
          null,

        /*
         * Engine 27 lane-owned read-only intelligence.
         */
        engine27A:
          result.engine27Strategies
            ?.engine27WaveIntelligence
            ?.subminute ||
          null,

        engine27B:
          result.engine27Strategies
            ?.engine27FibIntelligence
            ?.subminute ||
          null,

        engine27E:
          subminuteDecision,

        /*
         * Downstream contracts remain unavailable unless explicitly
         * attached to the Subminute strategy node.
         */
        engine7A:
          subminuteStrategy
            ?.engine7SizingPreview ||
          null,

        engine9:
          subminuteStrategy
            ?.engine9OfficialManagementPlan ||
          null,

        engine7B:
          subminuteStrategy
            ?.engine7PositionSizing ||
          null,

        /*
         * Engine 8 alone owns top-level executability.
         */
        engine8:
          subminuteStrategy
            ?.engine8PaperOrder ||
          null,

        engine10:
          subminuteStrategy
            ?.engine10Lifecycle ||
          subminuteStrategy
            ?.engine10Journal ||
          null,

        currentPrice:
          subminuteStrategy
            ?.engine26LocationCandidate
            ?.currentPrice ??
          subminuteDecision
            ?.currentPrice ??
          result.engine27Strategies
            ?.engine27FibIntelligence
            ?.subminute
            ?.currentPrice ??
          null,

        symbol:
          subminuteStrategy
            ?.engine26LocationCandidate
            ?.symbol ||
          subminuteStrategy
            ?.engine26PipelineIdentity
            ?.symbol ||
          symbol ||
          "ES",

        snapshotTime:
          subminuteStrategy
            ?.engine26LocationCandidate
            ?.snapshotTime ??
          subminuteStrategy
            ?.engine26PipelineIdentity
            ?.snapshotTime ??
          subminuteDecision
            ?.snapshotTime ??
          result.now ??
          null,
      });
  }
}

  if (String(symbol || "").toUpperCase() === "ES") {
    const scalp = result.strategies?.["intraday_scalp@10m"];

    if (scalp?.engine22WaveStrategy) {
      try {
       
        scalp.engine23Interpretation = interpretWaveEnvironment({
          symbol,
          price:
            Number.isFinite(Number(scalp.engine22WaveStrategy?.currentPrice))
            ? Number(scalp.engine22WaveStrategy.currentPrice)
            : null,
          engine22WaveStrategy: scalp.engine22WaveStrategy,
          fib: scalp.fibLevels || null,
          engine2State,
          barsByTf: {
            "10m": result.marketMeter?.layers?.emaPosture?.tenMinute?.bars || [],
            "1h": result.marketMeter?.layers?.emaPosture?.oneHour?.bars || [],
            "4h": result.marketMeter?.layers?.emaPosture?.fourHour?.bars || [],
            "1d": result.marketMeter?.layers?.emaPosture?.daily?.bars || [],
          },
        });

        scalp.aiTradeCopilot = buildAiTradeCopilotRead({
          symbol,
          strategy: scalp,
          marketRegime: result.marketRegime || null,
          marketMeter: result.marketMeter || null,
        });
         
      } catch (err) {
        console.error("[E23 FINAL ERROR]", err);

        scalp.engine23Interpretation = {
          ok: false,
          engine: "engine23.waveBehaviorInterpreter.v1",
          mode: "READ_ONLY",
          symbol,
          environment: "UNKNOWN",
          state: "W5_UNKNOWN",
          health: "UNKNOWN",
          directionBias: "NEUTRAL",
          activeDegree: null,
          higherDegreeContext: null,
          chaseAllowed: false,
          preferredEntry: "WAIT_FOR_ENGINE23_FINAL_FIX",
          activeTargets: null,
          higherTargets: null,
          needs: ["FIX_ENGINE23_FINAL_ERROR"],
          reasonCodes: ["ENGINE23_FINAL_COMPUTE_FAILED"],
          summary: "Engine 23 failed while reading the final Engine 22 wave behavior.",
          debug: {
            error: String(err?.message || err),
            stack: String(err?.stack || ""),
          },
        };

        scalp.aiTradeCopilot = {
          ok: false,
          engine: "aiTradeCopilot.v1",
          mode: "READ_ONLY",
          symbol,
          headline: "AI Trade Copilot unavailable",
          bias: "UNKNOWN",
          action: "WAIT",
          confidence: "LOW",
          shouldChase: false,
          reasonCodes: ["ENGINE23_FINAL_ERROR"],
          summary:
            "AI Trade Copilot could not run because the final Engine 23 interpretation failed.",
        }; 
      }
    }
  } 

  if (String(symbol || "").toUpperCase() === "ES") {
    try {
      const openReal =
        await listTrades({
          status: "OPEN",
          accountMode: "REAL",
        });

      result.strategyAccountMonitoring =
        buildStrategyAccountMonitoring({
          openTrades:
            Array.isArray(openReal?.trades)
              ? openReal.trades
              : [],
          engine22WaveStrategy:
            result.strategies
              ?.["intraday_scalp@10m"]
              ?.engine22WaveStrategy ||
            null,
        });
    } catch (error) {
      console.error(
        "[STRATEGY ACCOUNT MONITORING ERROR]",
        error
      );

      result.strategyAccountMonitoring = {
        version:
          "redline.strategyAccountMonitoring.v1",
        mode:
          "READ_ONLY",
        available:
          false,
        reasonCodes: [
          "ENGINE10_REAL_OPEN_POSITION_READ_FAILED",
        ],
        error:
          String(
            error?.message || error
          ),
        noPermissionCreated:
          true,
        noExecution:
          true,
        noJournalMutation:
          true,
      };
    }
  }

  // Engine 6E read-only advisory publication: after all authoritative decisions.
  // This cannot enter Phase 4 qualification, PAPER locking, sizing, or execution.
  if (String(symbol || "").toUpperCase() === "ES") {
    const readAdvisoryJson = (name) => {
      try { return JSON.parse(fs.readFileSync(`${DATA_DIR}/${name}`, "utf8")); }
      catch { return null; }
    };
    const strategy1 = result.strategies?.["intraday_scalp@10m"];
    if (strategy1 && typeof strategy1 === "object") {
      try {
        strategy1.engine6AdvisoryContext = buildEngine6AdvisoryContext({
          snapshot: result,
          engine25Participation: readAdvisoryJson("engine25-participation.json"),
          engine29Stress: readAdvisoryJson("engine29-cross-market-stress.json"),
        });
      } catch (error) {
        strategy1.engine6AdvisoryContext = {
          schema: "engine6.marketIntelligenceAdvisory.v1",
          mode: "READ_ONLY_ADVISORY", available: false,
          noPermissionCreated: true, noEntryVeto: true,
          reasonCodes: ["ENGINE6_ADVISORY_CONTEXT_UNAVAILABLE"],
        };
      }
    }
  }

  // Engine6 vNext event observer: production-OFF by default.
  // Reads actual in-process Engine3 v7 / Engine4 v8 publications only.
  // This is an additive shadow receipt and NEVER mutates permission or Engine8.
  // This batch hook is NOT the eventual event-driven publisher/worker.
  if (String(symbol || "").toUpperCase() === "ES" &&
      process.env.ENGINE6_IMMEDIATE_SHADOW_ENABLED === "1") {
    const strategy1 = result.strategies?.["intraday_scalp@10m"];
    if (strategy1 && typeof strategy1 === "object") {
      try {
        const beforePermission = JSON.stringify(strategy1.permission ?? null);
        const beforeOrder = JSON.stringify(strategy1.engine8PaperOrder ?? null);
        const shadow = observeEngine6ImmediateShadowFromStrategy({
          strategy: strategy1,
          nowMs: Date.now(),
        });
        strategy1.engine6ImmediateShadow = shadow;
        if (JSON.stringify(strategy1.permission ?? null) !== beforePermission ||
            JSON.stringify(strategy1.engine8PaperOrder ?? null) !== beforeOrder) {
          // Explicit invariant: a shadow observer may NEVER affect live authority.
          delete strategy1.engine6ImmediateShadow;
          console.error("[ENGINE6 IMMEDIATE SHADOW] AUTHORITY_MUTATION_REJECTED");
        }
      } catch (error) {
        console.error("[ENGINE6 IMMEDIATE SHADOW] best-effort observer failed", error?.message || error);
      }
    }
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(result, null, 2));
  console.log("Strategy snapshot written:", SNAPSHOT_FILE);
}

/* -----------------------------
   Run builder
------------------------------*/
(SNAPSHOT_SYMBOL === "SPY"
  ? Promise.resolve(console.log("[snapshot] SPY retired; no file generated"))
  : buildSnapshot())
  .then(() => {
    console.log("Snapshot build completed successfully");
  })
  .catch((err) => {
    console.error("Snapshot builder failed:", err);
  });
