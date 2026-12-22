// services/core/logic/engine29/aggregate/buildCrossMarketStress.js

import { ENGINE29_VERSION } from "../constants.js";
import { buildEngine29MarketDataBundle } from "../data/buildMarketDataBundle.js";
import { buildEngine29StructureBundle } from "../structure/buildStructureBundle.js";
import { buildEngine29GroupStateBundle } from "../groups/buildGroupStateBundle.js";
import { buildEngine29TacticalCharacter } from "../tacticalCharacter/buildTacticalCharacter.js";
import { buildEngine29EsFuturesAnchor } from "../tacticalCharacter/buildEsFuturesAnchor.js";
import { buildEngine29SqueezeTransitionMonitor } from "../tacticalCharacter/buildSqueezeTransitionMonitor.js";
import { buildEngine29SqueezeV2Observation } from "../tacticalCharacter/buildSqueezeV2Observation.js";
import { buildEngine29TrapDetection } from "../trapDetection/buildTrapDetection.js";
import { resolveEngine29StructuralState } from "./resolveStructuralState.js";
import { resolveEngine29TacticalState } from "./resolveTacticalState.js";
import { resolveEngine29FastTacticalShift } from "./resolveFastTacticalShift.js";
import { readEngine25Participation } from "../participation/readEngine25Participation.js";
import { buildEngine29StructuralParticipationContext } from "../participation/buildStructuralParticipationContext.js";
import { buildEngine29EsPriceActionContext } from "../structure/buildEsPriceActionContext.js";
import { resolveEngine29BiggerPictureCharacter } from "./resolveBiggerPictureCharacter.js";
import { runOptionalLane, isLaneBuildError } from "../laneIsolation.js";
import { buildEngine29Health } from "../health.js";
import { buildEngine29LiveTenMinuteV2 } from "../v2/buildLiveTenMinuteV2.js";
import { loadEngine29FoundationInputs, summarizeEngine29Foundations } from "../v2/buildFoundations.js";
import { resolveEngine29EsActiveMove } from "../v2/buildEsActiveMove.js";
import { resolveEngine29LevelsTraps } from "../v2/buildLevelsTraps.js";
import { loadEngine18ForEngine29 } from "../v2/readEngine18LevelRecord.js";
import { resolveEngine29Squeeze } from "../v2/buildSqueeze.js";
import { resolveEngine29OneHour } from "../v2/buildOneHour.js";
import { buildEngine29LiveTenMinuteCard } from "../v2/buildLiveTenMinuteCard.js";
import { detectEngine29Range } from "../v2/rangeDetector.js";
import { resolveEngine29EsActiveMoveV3 } from "../v3/esActiveMoveV3.js";
import { loadStockParticipationV2, ENGINE29_STOCKS_CACHE_FILE, read1h as readStocks1h, attachStocksEvidence, summarizeStocksSnapshot } from "../v2/stockParticipation.js";

function unique(values = []) {
  return [...new Set(values.filter(Boolean))];
}

function compactView(view) {
  if (!view) return null;

  return {
    state: view.classification?.state ?? null,
    stage: view.classification?.stage ?? null,
    confidence: view.classification?.confidence ?? null,

    // Canonical per-symbol freshness is preserved unchanged from
    // Engine 29's existing validation layer.
    freshness: view.freshness ?? null,

    latest: view.latest ?? null,
    movingAverages: view.movingAverages ?? null,
    levels: view.levels ?? null,
  };
}

function compactSymbols(structureBundle) {
  const out = {};

  for (const [symbol, entry] of Object.entries(
    structureBundle?.symbols || {}
  )) {
    out[symbol] = {
      canonicalSymbol: entry.canonicalSymbol,
      label: entry.label,
      group: entry.group,
      subgroup: entry.subgroup ?? null,
      provider: entry.provider ?? null,
      sourceSymbol: entry.sourceSymbol ?? null,
      sourceSeriesId: entry.sourceSeriesId ?? null,
      isProxy: Boolean(entry.isProxy),
      proxyFor: entry.proxyFor ?? null,
      evidenceQuality: entry.evidenceQuality ?? null,
      structural: compactView(entry.structural),
      tactical: compactView(entry.tactical),
      fastTactical: compactView(entry.fastTactical),
    };
  }

  return out;
}

function plainGroupLabel(key, state, group) {
  if (
    key === "volatility" &&
    !state &&
    group?.structural?.missingRequiredMembers?.includes(
      "VIX_DIRECT"
    )
  ) {
    return "NO DIRECT VIX FEED";
  }

  if (
    key === "financialConditions" &&
    !state
  ) {
    return "NOT ACTIVE YET";
  }

  if (!state) return "NO RELIABLE SIGNAL";
  if (state === "HEALTHY") return "HEALTHY";
  if (state === "RECOVERING") return "RECOVERING";
  if (state === "SEVERE") return "SEVERE STRESS";

  if (state === "FORMING") {
    if (key === "ratesDuration") {
      return "PRESSURE BUILDING";
    }

    if (key === "energyInflation") {
      return "STRESS BUILDING";
    }

    if (key === "credit") {
      return "WEAKENING";
    }

    if (key === "headlineIndex") {
      return "WEAKENING";
    }

    return "WEAKENING";
  }

  if (state === "CONFIRMED") {
    if (
      key === "breadth" ||
      key === "leadership" ||
      key === "headlineIndex"
    ) {
      return "BREAKING";
    }

    if (key === "credit") {
      return "CREDIT STRESS CONFIRMED";
    }

    if (key === "ratesDuration") {
      return "STRESS CONFIRMED";
    }

    if (key === "energyInflation") {
      return "STRESS CONFIRMED";
    }

    if (key === "volatility") {
      return "VOLATILITY CONFIRMED";
    }

    return "CONFIRMED";
  }

  return state;
}

function buildMissingConfirmations(
  groupBundle,
  structural,
  tacticalCharacter
) {
  const missing = [];
  const groups = groupBundle?.groups || {};

  if (!structural?.gates?.creditConfirmed) {
    missing.push("CREDIT");
  }

  if (!tacticalCharacter?.directVixAvailable) {
    missing.push("DIRECT_VIX");
  }

  for (const group of Object.values(groups)) {
    for (
      const member of
      group?.structural?.missingRequiredMembers || []
    ) {
      missing.push(member);
    }
  }

  return unique(missing);
}

function structuralSummary(state) {
  if (state === "NORMAL") {
    return "Cross-market conditions are broadly healthy.";
  }

  if (state === "EARLY_WARNING") {
    return "Early weakness is appearing, but stress is not yet broad.";
  }

  if (state === "BROAD_DETERIORATION") {
    return "Weakness is confirmed across multiple independent parts of the market.";
  }

  if (state === "RISK_OFF_CONFIRMED") {
    return "Credit and volatility have joined broad market deterioration.";
  }

  if (state === "SYSTEMIC_STRESS") {
    return "Stress is broad across indexes, internals, credit, volatility and financial conditions.";
  }

  return "Not enough reliable evidence for a structural state.";
}

function tacticalSummary(state) {
  if (state === "NORMAL") {
    return "Intraday cross-market conditions are calm.";
  }

  if (state === "CAUTION") {
    return "Intraday pressure is present under the surface.";
  }

  if (state === "RISK_OFF_ACTIVE") {
    return "Multiple 1-hour groups are confirming active risk-off pressure.";
  }

  if (state === "STRESS_ACCELERATING") {
    return "1-hour stress is active and the faster ES move is accelerating lower.";
  }

  if (state === "RECOVERING") {
    return "ES is repairing intraday while broader confirmation remains limited.";
  }

  return "No reliable 1-hour state.";
}

export async function buildEngine29CrossMarketStress({
  now = Date.now(),
  marketDataBundle = null,
  structureBundle = null,
  groupBundle = null,
  moveCharacter = null,
  priorMoveParent = null,
  priorTrapApproach = null,
  priorActiveMove = null,
  priorActiveMoveV3 = null,
  priorLevelsTraps = null,
  priorSqueeze = null,
  financialConditions = {},
  engine25Participation = null,
  // Test seam (Step 1c): lane builders can be injected; production uses defaults.
  deps = {},
} = {}) {
  const lanes = {
    buildStructuralParticipation: buildEngine29StructuralParticipationContext,
    buildEsPriceAction: buildEngine29EsPriceActionContext,
    resolveBiggerPicture: resolveEngine29BiggerPictureCharacter,
    buildLiveMonitor: buildEngine29SqueezeTransitionMonitor,
    buildSqueezeV2Observation: buildEngine29SqueezeV2Observation,
    buildTrapDetection: buildEngine29TrapDetection,
    readParticipation: readEngine25Participation,
    buildLiveTenMinuteV2: buildEngine29LiveTenMinuteV2,
    loadFoundationInputsV2: loadEngine29FoundationInputs,
    buildActiveMoveV2: resolveEngine29EsActiveMove,
    buildActiveMoveV3: resolveEngine29EsActiveMoveV3,
    buildLevelsTrapsV2: resolveEngine29LevelsTraps,
    readEngine18V2: loadEngine18ForEngine29,
    buildSqueezeV2: resolveEngine29Squeeze,
    buildOneHourV2: resolveEngine29OneHour,
    buildLiveTenMinuteCardV2: buildEngine29LiveTenMinuteCard,
    detectRangeV2: detectEngine29Range,
    // #931: readings kept between builds (each build is a new process).
    loadStocksV2: (args) => loadStockParticipationV2({ stateFile: ENGINE29_STOCKS_CACHE_FILE, ...args }),
    ...deps,
  };
  const market =
    marketDataBundle ||
    await buildEngine29MarketDataBundle({
      now,
    });

  const structure =
    structureBundle ||
    buildEngine29StructureBundle(
      market,
      { now }
    );

  const groups =
    groupBundle ||
    buildEngine29GroupStateBundle(
      structure,
      {
        now,
        financialConditions,
      }
    );

  const esAnchor =
    moveCharacter
      ? null
      : await buildEngine29EsFuturesAnchor({
          now,
          symbol: "ES",
        });

  const move =
    moveCharacter ||
    buildEngine29TacticalCharacter(
      structure,
      groups,
      {
        now,
        esAnchor,
        priorMoveParent,
      }
    );

  const structural =
    resolveEngine29StructuralState(groups);

  // Step 1c (#792): optional lanes are isolated; a throw publishes an explicit
  // UNAVAILABLE lane instead of aborting the build. Required inputs above
  // (market bundle, ES anchor -> Parent MOVE) still fail closed.
  const laneErrors = [];

  const structuralParticipation =
    await runOptionalLane("structuralParticipation", () =>
      lanes.buildStructuralParticipation(
        engine25Participation ||
        lanes.readParticipation()
      ), laneErrors);

  const esPriceAction =
    await runOptionalLane("esPriceAction", () =>
      lanes.buildEsPriceAction(
        esAnchor,
        { now }
      ), laneErrors);

  const biggerPictureCharacter =
    await runOptionalLane("biggerPictureCharacter", () =>
      lanes.resolveBiggerPicture({
        structuralState: structural.state,
        structuralParticipation,
      }), laneErrors);

  const tactical =
    resolveEngine29TacticalState(
      groups,
      move
    );

  const fastTactical =
    resolveEngine29FastTacticalShift(
      move
    );

  const liveMonitor =
    await runOptionalLane("liveMonitor", () =>
      lanes.buildLiveMonitor(
        market,
        {
          parentMoveCharacter: move,
          fastTacticalState:
            fastTactical.state,
          esLiveMonitor:
            move?.esLiveMonitor || null,
        }
      ), laneErrors);

  // Step 2 (#792): v2 live 10m lane, SHADOW ONLY (completed bars, materiality,
  // anti-flip). Published under marketCharacter.vnext; v1 lanes unchanged.
  const vnextLiveTenMinute =
    await runOptionalLane("vnextLiveTenMinute", () =>
      lanes.buildLiveTenMinuteV2({
        esBars: move?.esLiveMonitor?.bars || [],
        now,
        parent: move?.parent || move?.directionalMoveParent || null,
      }), laneErrors);

  // Card rebuild foundations (#822), SHADOW ONLY: ES 5m bars, Submicro levels,
  // recent levels, zone gate. Its errors are kept out of laneErrors so a
  // shadow failure can never change v1 output (dataDegraded / health).
  // The inputs (5m bars etc.) stay in-process for the v2 cards; only the
  // summary is published.
  const foundationInputs =
    await runOptionalLane("vnextFoundations", async () =>
      lanes.loadFoundationInputsV2({
        now,
        anchorContract: esAnchor?.resolvedSymbol ?? null,
      }), []);
  const vnextFoundations = isLaneBuildError(foundationInputs)
    ? foundationInputs
    : await runOptionalLane("vnextFoundations", () =>
      summarizeEngine29Foundations(foundationInputs), []);

  // Shared range detector (#913), SHADOW ONLY: the current sideways box from
  // the anchor's finished 30m bars + foundations' finished 5m bars. No data
  // call. Used by the Active Move phase and the Live 10m RANGE read. Errors
  // kept out of laneErrors.
  const vnextRange =
    await runOptionalLane("vnextRange", () =>
      lanes.detectRangeV2({
        bars30m: esAnchor?.structure?.fastTactical?.bars || [],
        bars5m: isLaneBuildError(foundationInputs) ? null : foundationInputs?.bars5m ?? null,
        contract: esAnchor?.resolvedSymbol ?? null,
        now,
      }), []);

  // v2 stocks read (#919), SHADOW ONLY, EVIDENCE ONLY: Engine 25's v2 10m /
  // 1h index cards through the existing read-only v2 path (readV2RepoPath).
  // Never v1 numbers. Feeds the 1H participation check; on the other cards
  // it only adds stocks / stocksJoin (attached after they are built).
  // Errors kept out of laneErrors.
  const stocksSnapshot =
    await runOptionalLane("vnextStocks", () => lanes.loadStocksV2({ now }), []);
  const stocksOk = !isLaneBuildError(stocksSnapshot) && stocksSnapshot && typeof stocksSnapshot === "object";
  if (stocksOk && (stocksSnapshot.calls?.latest || stocksSnapshot.calls?.history)) {
    console.log(`[engine29] STOCKS_V2 reads latest=${stocksSnapshot.calls.latest} history=${stocksSnapshot.calls.history} loaded=${stocksSnapshot.loaded} reason=${stocksSnapshot.reason ?? "none"}`);
  }

  // ES Active Move card (#824), SHADOW ONLY: state from the live 30m Parent,
  // plus start / best price and points. Errors kept out of laneErrors.
  const vnextActiveMove =
    await runOptionalLane("vnextActiveMove", () =>
      lanes.buildActiveMoveV2({
        parent: move?.parent || move?.directionalMoveParent || null,
        candidate: move?.directionalMove || null,
        bars30m: esAnchor?.structure?.fastTactical?.bars || [],
        contract: esAnchor?.resolvedSymbol ?? null,
        bars5m: isLaneBuildError(foundationInputs) ? null : foundationInputs?.bars5m ?? null,
        sourceFreshness: esAnchor?.fastTacticalFreshness || null,
        priorMemory: priorActiveMove,
        now,
        // #913: a failed range lane = no range (null), never a guess
        range: isLaneBuildError(vnextRange) ? null : vnextRange,
      }), []);

  // ES Active Move v3 (#937), SHADOW ONLY: built from scratch from the
  // owner rule sheet docs/engine29/rules/ES_ACTIVE_MOVE_V3.md. Its own box,
  // finished 10m bars decide, finished 30m bars confirm (the anchor's bars,
  // no new data call). Uses nothing from the old card / Parent / range
  // detector. Errors kept out of laneErrors.
  const vnextActiveMoveV3 =
    await runOptionalLane("vnextActiveMoveV3", () =>
      lanes.buildActiveMoveV3({
        bars10m: esAnchor?.liveMonitor?.bars || [],
        bars30m: esAnchor?.structure?.fastTactical?.bars || [],
        contract: esAnchor?.resolvedSymbol ?? null,
        priorMemory: priorActiveMoveV3,
        now,
      }), []);

  // Live 10m Read card (#844), SHADOW ONLY: the v2 read re-labelled
  // (impulse / holding / pullback / consolidating / no move) + relation to
  // the Active Move card + freshness. No data call. Errors kept out of
  // laneErrors.
  const vnextLiveTenMinuteCard =
    await runOptionalLane("vnextLiveTenMinuteCard", () =>
      lanes.buildLiveTenMinuteCardV2({
        read: vnextLiveTenMinute,
        activeMove: vnextActiveMove,
        now,
        // #913: RANGE read (shared box + the read's own 10m bars)
        range: vnextRange,
        bars10m: move?.esLiveMonitor?.bars || [],
      }), []);

  // Levels & Traps card (#828), SHADOW ONLY: traps / rejections on finished
  // ES 5m bars at recent + Submicro levels (always on) and, in an owner zone,
  // LONG_RISK / SHORT_RISK evidence flags. Foundations' inputs only (no data
  // call). Errors kept out of laneErrors.
  // Engine 18 level record (#833), SHADOW ONLY: lines as trap levels + proof
  // on events. One bounded read-only call to the main backend's level-record
  // route (incremental, own small state file). Errors kept out of laneErrors.
  const engine18Read =
    await runOptionalLane("vnextEngine18", () => lanes.readEngine18V2({ now }), []);

  const vnextLevelsTraps =
    await runOptionalLane("vnextLevelsTraps", () => {
      const inputs = isLaneBuildError(foundationInputs) ? null : foundationInputs;
      return lanes.buildLevelsTrapsV2({
        bars5m: inputs?.bars5m ?? null,
        submicro: inputs?.submicro ?? null,
        zoneGate: inputs?.zoneGate ?? null,
        // the anchor's 1h bars (already loaded; no new data call)
        bars1h: { bars: esAnchor?.structure?.tactical?.bars || [], contract: esAnchor?.resolvedSymbol ?? null },
        engine18: engine18Read,
        // #856: relation to the Active Move at each event bar (point in time)
        activeMove: vnextActiveMove,
        priorMemory: priorLevelsTraps,
        now,
      });
    }, []);

  // Squeeze card (#842), SHADOW ONLY: WATCH / ACTIVE / AT_RISK / FAILED /
  // ENDED on finished ES 5m bars. Foundations' inputs, this build's Engine 18
  // read and Levels & Traps card, Engine 25 participation (file read,
  // read-only, logged never gated). No new data call. Errors kept out of
  // laneErrors.
  const vnextSqueeze =
    await runOptionalLane("vnextSqueeze", () => {
      const inputs = isLaneBuildError(foundationInputs) ? null : foundationInputs;
      return lanes.buildSqueezeV2({
        bars5m: inputs?.bars5m ?? null,
        submicro: inputs?.submicro ?? null,
        zoneGate: inputs?.zoneGate ?? null,
        bars1h: { bars: esAnchor?.structure?.tactical?.bars || [], contract: esAnchor?.resolvedSymbol ?? null },
        engine18: engine18Read,
        levelsTraps: vnextLevelsTraps,
        participation: engine25Participation || lanes.readParticipation(),
        priorMemory: priorSqueeze,
        now,
      });
    }, []);

  // 1H Bigger Picture card (#845), SHADOW ONLY: rule (b) swing structure on
  // the anchor's finished 1h bars (big swings, #887) + Engine 25 1h
  // participation check (#887) + rule (d) Engine 18 delta per hour (this
  // build's read). No new data call. Errors kept out of laneErrors.
  const vnextOneHour =
    await runOptionalLane("vnextOneHour", () =>
      lanes.buildOneHourV2({
        bars1h: { bars: esAnchor?.structure?.tactical?.bars || [], contract: esAnchor?.resolvedSymbol ?? null, freshness: esAnchor?.tacticalFreshness || null },
        engine18: engine18Read,
        // #887 participation check; source = the v2 1h stocks read (#919)
        stocks1h: stocksOk && stocksSnapshot.loaded
          ? readStocks1h({ readings: stocksSnapshot.readings, now })
          : { status: "UNAVAILABLE", reason: stocksOk ? stocksSnapshot.reason ?? "V2_NOT_LOADED" : "V2_LANE_ERROR" },
        now,
      }), []);

  // #919: stocks evidence on Live 10m, Active Move, Squeeze and new trap /
  // squeeze events. Adds fields only; never changes a card state.
  const vnextStocks =
    await runOptionalLane("vnextStocksAttach", () => {
      const snapshot = stocksOk ? stocksSnapshot : { loaded: false, reason: "V2_LANE_ERROR", readings: [] };
      attachStocksEvidence({
        cards: { liveTenMinute: vnextLiveTenMinuteCard, activeMove: vnextActiveMove, squeeze: vnextSqueeze, levelsTraps: vnextLevelsTraps },
        snapshot,
        now,
      });
      return summarizeStocksSnapshot(snapshot, now);
    }, []);

  const squeezeV2Observation =
    await runOptionalLane("squeezeV2Observation", () =>
      lanes.buildSqueezeV2Observation({
        now,
        esAnchor,
      }), laneErrors);

  const trapDetection =
    await runOptionalLane("trapDetection", () =>
      lanes.buildTrapDetection({
        now,
        esAnchor,
        priorTrapApproach,
        moveCharacter: move,
        liveMonitor,
      }), laneErrors);

  const missingConfirmations =
    buildMissingConfirmations(
      groups,
      structural,
      move
    );

  const structuralStates =
    groups?.summary?.structuralStates || {};

  const displayGroups = {};

  for (
    const [key, state] of
    Object.entries(structuralStates)
  ) {
    displayGroups[key] =
      plainGroupLabel(
        key,
        state,
        groups?.groups?.[key]
      );
  }

  const result = {
    version:
      `${ENGINE29_VERSION}.phase5`,

    timestamp:
      new Date(now).toISOString(),

    dataDegraded:
      Boolean(market?.dataDegraded) ||
      Boolean(groups?.dataDegraded) ||
      Boolean(move?.dataDegraded),

    overallState:
      structural.state,

    structuralState:
      structural.state,

    tacticalState:
      tactical.state,

    fastTacticalState:
      fastTactical.state,

    esNqBackdrop:
      structural.backdrop,

    structural,
    esPriceAction,
    structuralParticipation,
    biggerPictureCharacter,
    tactical,
    fastTactical,
    moveCharacter: move,
    liveMonitor,
    squeezeV2Observation,
    trapDetection,

    marketCharacter: {
      biggerPicture: {
        structuralState: structural.state,
        character: biggerPictureCharacter,
        esPriceAction,
        priceBreadth: {
          owner: "ENGINE29",
          authority: "WEEKLY_PRICE_STRUCTURE",
          state:
            groups?.groups?.breadth?.structural?.state ?? null,
          confidence:
            groups?.groups?.breadth?.structural?.confidence ?? null,
          members:
            groups?.groups?.breadth?.structural?.members || [],
        },
        structuralParticipation,
      },

      liquidity:
        trapDetection?.liquidity || null,

      move: {
        // Canonical MOVE v2 authority.
        parent:
          move?.parent ||
          move?.directionalMoveParent ||
          null,

        // Companion evidence only; may never overwrite parent.
        character:
          move?.character || null,

        // Diagnostic-only 10m / 20m condition measured against parent.
        liveCondition: {
          timeframe:
            liveMonitor?.timeframe ?? "10m",
          persistenceWindow:
            liveMonitor?.persistenceWindow ?? "20m",
          authority:
            liveMonitor?.authority ?? "DIAGNOSTIC_ONLY",
          direction:
            liveMonitor?.direction ?? null,
          state:
            liveMonitor?.state ?? null,
          contextVsParent:
            liveMonitor?.contextVsParent ?? null,
          persistence20m:
            liveMonitor?.guardrails?.es20Material === true,
          participation:
            liveMonitor?.participation ?? null,
          metrics:
            liveMonitor?.metrics ?? null,
          guardrails:
            liveMonitor?.guardrails ?? null,
          reasonCodes:
            liveMonitor?.reasonCodes || [],
        },

        // One-way compatibility projection FROM parent only.
        moveCharacter:
          move?.moveCharacter ?? "NO_ACTIVE_MOVE",
        direction:
          move?.direction ?? "FLAT",
        fastState:
          fastTactical?.state ?? null,
        liveDirection:
          liveMonitor?.direction ?? null,
        participation:
          liveMonitor?.participation ?? null,
        context:
          liveMonitor?.context ?? null,
      },

      trap:
        trapDetection?.trap || null,

      // Step 2 shadow (#792). squeezeVerdict is added by the job once the
      // Squeeze v2 campaign is resolved.
      vnext: {
        shadowOnly: true,
        liveTenMinute: vnextLiveTenMinute,
        foundations: vnextFoundations,
        // #913: shared range detector (no bars, box + detail only)
        range: vnextRange,
        stocks: vnextStocks,
        cards: {
          activeMove: vnextActiveMove,
          activeMoveV3: vnextActiveMoveV3,
          levelsTraps: vnextLevelsTraps,
          squeeze: vnextSqueeze,
          oneHour: vnextOneHour,
          liveTenMinute: vnextLiveTenMinuteCard,
        },
      },
    },

    groups:
      groups?.groups || {},

    symbols:
      compactSymbols(structure),

    confirmations:
      structural.confirmedGroups,

    warnings:
      structural.activeGroups.filter(
        (key) =>
          !structural.confirmedGroups.includes(
            key
          )
      ),

    recoveries:
      Object.entries(
        groups?.groups || {}
      )
        .filter(
          ([, group]) =>
            group?.structural?.state ===
            "RECOVERING"
        )
        .map(([key]) => key),

    missingConfirmations,

    reasonCodes:
      unique([
        ...(structural.reasonCodes || []),
        ...(tactical.reasonCodes || []),
        ...(fastTactical.reasonCodes || []),
        ...(move?.reasonCodes || []),
        ...(liveMonitor?.reasonCodes || []),
      ]),

    // Step 1c: lanes that failed this build (empty when healthy).
    laneErrors,

    dataQuality: {
      marketSummary:
        market?.summary || null,

      degradedGroups:
        groups?.summary?.degradedGroups || [],

      directVixAvailable:
        Boolean(move?.directVixAvailable),

      esResolvedSymbol:
        move?.esResolvedSymbol || null,

      esLiveMonitorAvailable:
        Boolean(move?.esLiveMonitorAvailable),

      esLiveMonitorFreshness:
        move?.esLiveMonitorFreshness || null,
      // Reuse Engine29 source freshness, not downstream-invented thresholds.
      esOneHourFreshness: esAnchor?.tacticalFreshness || null,
      esThirtyMinuteFreshness: esAnchor?.fastTacticalFreshness || null,

      liveMonitorAvailableSymbols:
        market?.summary
          ?.liveMonitorAvailableSymbols || [],

      esDailyPriceActionAvailable:
        esPriceAction?.daily?.available === true,
      esWeeklyPriceActionAvailable:
        esPriceAction?.weekly?.available === true,

      engine25StructuralParticipationAvailable:
        structuralParticipation?.available === true,
      engine25ParticipationContractValid:
        structuralParticipation?.contractValid === true,
      engine25DistributionEngine:
        structuralParticipation?.distribution?.canonicalEngine || null,

      trapDetectionAvailable:
        Boolean(trapDetection) && trapDetection?.available !== false,
      trapPrimaryParticipationAvailable:
        trapDetection?.dataQuality
          ?.engine25PrimaryParticipationAvailable === true,
    },

    display: {
      overall:
        structural.state,

      overallSummary:
        structuralSummary(
          structural.state
        ),

      oneWeek: {
        state:
          structural.state,

        label:
          structural.state,

        summary:
          structuralSummary(
            structural.state
          ),

        priceBreadth: {
          state:
            groups?.groups?.breadth?.structural?.state ?? null,
          confidence:
            groups?.groups?.breadth?.structural?.confidence ?? null,
        },

        character:
          biggerPictureCharacter,

        esPriceAction,

        structuralParticipation: {
          available:
            structuralParticipation?.available === true,
          owner:
            structuralParticipation?.owner || "ENGINE25",
          role:
            structuralParticipation?.role ||
            "STRUCTURAL_PARTICIPATION_CONTEXT_ONLY",
          distributionLabel:
            structuralParticipation?.distribution?.label || null,
          distributionPressure:
            structuralParticipation?.distribution?.rawPressure ?? null,
          distributionScore:
            structuralParticipation?.distribution?.score ?? null,
          distributionPersistence:
            structuralParticipation?.distribution?.persistence || null,
          breadth:
            structuralParticipation?.breadth || null,
          stockVolume:
            structuralParticipation?.stockVolume || null,
          sectorParticipation:
            structuralParticipation?.sectorParticipation || null,
          freshness:
            structuralParticipation?.freshness || null,
        },
      },

      oneHour: {
        state:
          tactical.state,

        label:
          tactical.state,

        summary:
          tacticalSummary(
            tactical.state
          ),
      },

      thirtyMinute: {
        state:
          fastTactical.state,

        moveCharacter:
          move?.moveCharacter ?? null,

        status:
          move?.display?.status ?? null,

        summary:
          move?.display?.summary ?? null,
      },

      liveMonitor: {
        timeframe:
          liveMonitor?.timeframe ??
          "10m",

        persistenceWindow:
          liveMonitor
            ?.persistenceWindow ??
          "20m",

        authority:
          liveMonitor?.authority ??
          "DIAGNOSTIC_ONLY",

        anchor:
          liveMonitor?.anchor ?? null,

        state:
          liveMonitor?.state ?? null,

        direction:
          liveMonitor?.direction ?? null,

        participation:
          liveMonitor?.participation ?? null,

        context:
          liveMonitor?.context ?? null,

        contextVsParent:
          liveMonitor?.contextVsParent ?? null,

        parent30mState:
          liveMonitor
            ?.fastTacticalContext
            ?.state ?? null,

        parent30mDirection:
          liveMonitor
            ?.fastTacticalContext
            ?.direction ?? null,

        headline:
          liveMonitor
            ?.display
            ?.headline ?? null,

        summary:
          liveMonitor
            ?.display
            ?.summary ?? null,

        why:
          liveMonitor
            ?.display
            ?.why ?? [],
      },

      marketCharacter: {
        liquidity: {
          state:
            trapDetection?.liquidity?.state ??
            "NO_LIQUIDITY_EVENT",
          side:
            trapDetection?.liquidity?.side ?? null,
          level:
            trapDetection?.liquidity?.level ?? null,
          auctionResult:
            trapDetection?.liquidity?.auctionResult ??
            "NO_ACTIVE_AUCTION",
          reclaimObserved:
            trapDetection?.liquidity?.reclaimObserved === true,
        },

        move: {
          parent:
            move?.parent ||
            move?.directionalMoveParent ||
            null,
          character:
            move?.character || null,
          liveCondition: {
            state:
              liveMonitor?.state ?? null,
            direction:
              liveMonitor?.direction ?? null,
            contextVsParent:
              liveMonitor?.contextVsParent ?? null,
            persistence20m:
              liveMonitor?.guardrails?.es20Material === true,
            participation:
              liveMonitor?.participation ?? null,
          },

          // Compatibility fields remain parent-derived only.
          moveCharacter:
            move?.moveCharacter ??
            "NO_ACTIVE_MOVE",
          direction:
            move?.direction ??
            "FLAT",
          fastState:
            fastTactical?.state ??
            null,
          liveDirection:
            liveMonitor?.direction ??
            null,
          participation:
            liveMonitor?.participation ??
            null,
        },

        trap: {
          side:
            trapDetection?.trap?.side ??
            trapDetection?.trapSide ??
            "NONE",
          state:
            trapDetection?.trap?.state ??
            trapDetection?.state ??
            "NO_ACTIVE_TRAP",
          locationQuality:
            trapDetection?.trap?.locationQuality ??
            trapDetection?.locationQuality ??
            null,
          confirmationQuality:
            trapDetection?.trap?.confirmationQuality ??
            trapDetection?.confirmationQuality ??
            null,
          confirmationBlockedBy:
            trapDetection?.trap?.confirmationBlockedBy ??
            trapDetection?.confirmationBlockedBy ??
            [],
        },
      },

      trap: {
        side:
          trapDetection?.trapSide ?? "NONE",
        state:
          trapDetection?.state ?? "NO_ACTIVE_TRAP",
        locationQuality:
          trapDetection?.locationQuality ?? null,
        confirmationQuality:
          trapDetection?.confirmationQuality ?? null,
        confirmationBlockedBy:
          trapDetection?.confirmationBlockedBy || [],
      },

      underTheHood: {
        largeIndexes:
          displayGroups.headlineIndex,

        breadth:
          displayGroups.breadth,

        techLeadership:
          displayGroups.leadership,

        credit:
          displayGroups.credit,

        ratesBonds:
          displayGroups.ratesDuration,

        oil:
          displayGroups.energyInflation,

        volatility:
          displayGroups.volatility,

        financialConditions:
          displayGroups.financialConditions,

        pressure:
          move?.display
            ?.underlyingPressure ??
          null,
      },

      missingConfirmation:
        missingConfirmations,
    },
  };

  // Step 1c (#792): precise, additive health. v1 `dataDegraded` keeps its
  // meaning for existing consumers (plus lane build errors, fail closed).
  if (laneErrors.length) result.dataDegraded = true;
  result.engine29Health = buildEngine29Health(result, { now });
  return result;
}
