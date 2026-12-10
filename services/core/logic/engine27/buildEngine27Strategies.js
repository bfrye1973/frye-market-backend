// services/core/logic/engine27/buildEngine27Strategies.js

import {
  getEngine27StrategyLanes,
} from "./strategyLaneRegistry.js";

import {
  buildHigherTimeframeWickContext,
} from "./buildHigherTimeframeWickContext.js";

import {
  buildEngine27StrategyDecision,
} from "./buildStrategyDecision.js";

import {
  buildWaveIntelligence,
} from "./wave/buildWaveIntelligence.js";

import {
  buildFibIntelligence,
} from "./fib/buildFibIntelligence.js";

import {
  buildMultiDegreeAlignment,
} from "./alignment/buildMultiDegreeAlignment.js";

import {
  buildMarketStory,
} from "./story/buildMarketStory.js";

import {
  buildTraderDecision,
} from "./decision/buildTraderDecision.js";

import { buildQqqKeyLevelsV1 } from "./crossMarket/buildQqqKeyLevelsV1.js";
import { buildVixKeyLevelsV1 } from "./crossMarket/buildVixKeyLevelsV1.js";

import {
  buildEngine27TraderIntelligenceV2,
} from "./v2/buildTraderIntelligenceV2.js";
import { buildEngine27WorkingSevenDegrees } from "./v2/buildWorkingSevenDegrees.js";
import { buildEngine27SevenInvalidationsV1 } from "./v2/buildSevenInvalidationsV1.js";

import {
  buildEngine27TraderIntelligenceV3,
} from "./v3/buildTraderIntelligenceV3.js";

function barsForTimeframe(
  snapshot,
  timeframe
) {
  const posture =
    snapshot?.marketMeter
      ?.layers
      ?.emaPosture ||
    snapshot?.emaPosture ||
    {};

  if (timeframe === "10m") {
    return posture?.tenMinute?.bars || [];
  }

  if (timeframe === "1h") {
    return posture?.oneHour?.bars || [];
  }

  if (timeframe === "4h") {
    return posture?.fourHour?.bars || [];
  }

  if (timeframe === "1d") {
    return posture?.daily?.bars || [];
  }

  return [];
}

function getDegreeStates(snapshot) {
  return (
    snapshot
      ?.strategies
      ?.["intraday_scalp@10m"]
      ?.engine22WaveStrategy
      ?.degreeStates ||
    {}
  );
}

export function buildEngine27Strategies({
  snapshot,
} = {}) {
  const lanes =
    getEngine27StrategyLanes();

  const degreeStates =
    getDegreeStates(snapshot);

  const engine27WaveIntelligence =
    buildWaveIntelligence({
      degreeStates,
    });

  const engine27FibIntelligence =
    buildFibIntelligence({
      engine27WaveIntelligence,
      degreeStates,
    });

  const engine27Alignment =
    buildMultiDegreeAlignment({
      engine27WaveIntelligence,
      engine27FibIntelligence,
    });

  const engine27MarketStory =
    buildMarketStory({
      engine27WaveIntelligence,
      engine27FibIntelligence,
      engine27Alignment,
    });

  const decisions = {};

  for (const lane of lanes) {
    const sourceStrategy =
      snapshot?.strategies?.[
        lane.sourceStrategyId
      ] || null;

    const degreeState =
      degreeStates?.[
        lane.degree
      ] || null;

    const triggerBars =
      barsForTimeframe(
        snapshot,
        lane.triggerTimeframe
      );

    const contextTf =
      lane.contextTimeframes?.[0] ||
      null;

    const higherTimeframeContext =
      contextTf
        ? buildHigherTimeframeWickContext({
            bars: barsForTimeframe(
              snapshot,
              contextTf
            ),
            timeframe: contextTf,
            completedBarsOnly: true,
            sampleSize: 3,
          })
        : null;

    decisions[lane.laneId] =
      buildEngine27StrategyDecision({
        lane,
        degreeState,
        sourceStrategy,
        triggerBars,
        higherTimeframeContext,
      });
  }

  /*
   * Minute Strategy 1 canonical pipeline context.
   *
   * Direction / location:
   *   engine26LocationCandidate
   *
   * Dual hypothetical geometry:
   *   engine26GeometryPreviews
   *
   * Canonical Engine 3 reaction:
   *   confluence.context.reaction.paperScalpReaction
   *
   * Canonical Engine 4 participation:
   *   confluence.context.volume.engine4AuthorizedReactionParticipation
   *
   * Permission:
   *   permission.paper
   *
   * Single-direction proposed geometry:
   *   engine26ProposedGeometry
   *
   * engine26PaperTradePlan remains compatibility-only and is not a
   * Strategy 1 direction authority.
   */
  const intradayPaperStrategy =
    snapshot?.strategies?.[
      "intraday_scalp@10m"
    ] || null;

  const pipelineContext =
    intradayPaperStrategy
      ? {
          engine26LocationCandidate:
            intradayPaperStrategy
              .engine26LocationCandidate ||
            null,

          engine26ReactionHandoff:
            intradayPaperStrategy
              .engine26ReactionHandoff ||
            null,

          engine26GeometryPreviews:
            intradayPaperStrategy
              .engine26GeometryPreviews ||
            null,

          strategySymbol:
            intradayPaperStrategy
              .symbol ||
            intradayPaperStrategy
              ?.engine26LocationCandidate
              ?.symbol ||
            snapshot?.symbol ||
            null,

          engine3AuthorizedReaction:
            intradayPaperStrategy
              .confluence
              ?.context
              ?.reaction
              ?.paperScalpReaction ||
            null,

          engine4AuthorizedParticipation:
            intradayPaperStrategy
              .confluence
              ?.context
              ?.volume
              ?.engine4AuthorizedReactionParticipation ||
            null,

          engine6Permission:
            intradayPaperStrategy
              .permission
              ?.paper ||
            null,

          // Compatibility-only visibility. Not direction authority.
          engine26Planner:
            intradayPaperStrategy
              .engine26PaperTradePlan ||
            null,

          engine26ProposedGeometry:
            intradayPaperStrategy
              .engine26ProposedGeometry ||
            null,
        }
      : null;

  /*
   * Authorized Subminute Engine 26 context.
   *
   * Reads only:
   * strategies["subminute_scalp@10m"]
   *
   * No Minute fallback.
   * No search for alternate geometry.
   * No strategyTimeline attachment.
   */
  const subminuteStrategy =
    snapshot?.strategies?.[
      "subminute_scalp@10m"
    ] || null;

  const subminutePipelineContext =
    subminuteStrategy
      ? {
          engine26LocationCandidate:
            subminuteStrategy
              .engine26LocationCandidate ||
            null,

          engine26PipelineIdentity:
            subminuteStrategy
              .engine26PipelineIdentity ||
            null,

          engine26LocationContext:
            subminuteStrategy
              .engine26LocationContext ||
            null,

          engine26ControlMap:
            subminuteStrategy
              .engine26ControlMap ||
            null,

          engine26ProposedGeometry:
            subminuteStrategy
              .engine26ProposedGeometry ||
            null,
        }
      : null;

  const engine27TraderDecision =
    buildTraderDecision({
      engine27WaveIntelligence,
      engine27FibIntelligence,
      engine27Alignment,
      engine27MarketStory,
      alphaDecisions: decisions,
      pipelineContext,
      subminutePipelineContext,
    });

  /*
   * Engine 27 V2 is additive and read-only.
   * It consumes canonical Engine 22 / Strategy 1 facts from the snapshot
   * and does not replace or mutate Engine 27A–27E production contracts.
   */
  const engine27TraderIntelligenceV2 =
    buildEngine27TraderIntelligenceV2({
      snapshot,
    });

  // Additive migration-only contract. V2 remains production-frozen while
  // Submicro is introduced and the true parent Micro structure is mapped.
  const engine27TraderIntelligenceV3 =
    buildEngine27TraderIntelligenceV3({
      snapshot,
    });

  return {
    active: true,

    engine:
      "engine27.multiStrategyDecision.v1",

    mode:
      "READ_ONLY",

    symbol:
      snapshot?.symbol ||
      null,

    builtAt:
      new Date().toISOString(),

    engine27WaveIntelligence,
    engine27FibIntelligence,
    engine27Alignment,
    engine27MarketStory,
    engine27TraderDecision,

    // Additive V2 presentation contract. Existing A–E fields remain frozen.
    engine27TraderIntelligenceV2,
    // Additive current owner working interpretation; historical V2 is unchanged.
    engine27WorkingSevenDegrees: buildEngine27WorkingSevenDegrees({snapshot}),
    engine27SevenInvalidations: buildEngine27SevenInvalidationsV1({snapshot}),
    // Read-only source-qualified optional QQQ daily bars; unavailable until a canonical feed supplies them.
    engine27VixKeyLevels: buildVixKeyLevelsV1({
      candles: snapshot?.crossMarketLevelSources?.VIX?.dailyCandles,
      source: snapshot?.crossMarketLevelSources?.VIX?.source,
      asOf: snapshot?.crossMarketLevelSources?.VIX?.asOf,
      symbol: snapshot?.crossMarketLevelSources?.VIX?.symbol ?? "I:VIX",
      timeframe: snapshot?.crossMarketLevelSources?.VIX?.timeframe ?? "1d",
    }),
    engine27QqqKeyLevels: buildQqqKeyLevelsV1({
      candles: snapshot?.crossMarketLevelSources?.QQQ?.dailyCandles,
      source: snapshot?.crossMarketLevelSources?.QQQ?.source,
      asOf: snapshot?.crossMarketLevelSources?.QQQ?.asOf,
      symbol: snapshot?.crossMarketLevelSources?.QQQ?.symbol ?? "QQQ",
      timeframe: snapshot?.crossMarketLevelSources?.QQQ?.timeframe ?? "1d",
    }),

    // Additive V3 migration contract: seven structural degrees / six accounts.
    // Frontend and account routing do not switch until explicit acceptance.
    engine27TraderIntelligenceV3,

    laneCount:
      lanes.length,

    laneOrder:
      lanes.map(
        (lane) =>
          lane.laneId
      ),

    lanes,

    decisions,

    noPermissionCreated: true,
    noSizingCreated: true,
    noTicketCreated: true,
    noExecution: true,
    noJournalWrite: true,

    reasonCodes: [
      "ENGINE27_WAVE_INTELLIGENCE_BUILT",
      "ENGINE27_FIB_INTELLIGENCE_BUILT",
      "ENGINE27_ALIGNMENT_BUILT",
      "ENGINE27_MARKET_STORY_BUILT",
      "ENGINE27_TRADER_DECISION_BUILT",
      "ENGINE27_V2_SIX_DEGREE_PRESENTATION_BUILT",
      "ENGINE27_V3_SUBMICRO_MIGRATION_CONTRACT_BUILT",
      "ENGINE27_FIVE_INDEPENDENT_STRATEGIES_BUILT",
      "READ_ONLY",
      "NO_PERMISSION_CREATED",
      "NO_EXECUTION",
    ],
  };
}

export default buildEngine27Strategies;
