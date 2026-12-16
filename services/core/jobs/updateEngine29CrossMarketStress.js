// services/core/jobs/updateEngine29CrossMarketStress.js
// Engine 29 — canonical persisted cross-market stress output
// Owns persistence only. Core Engine 29 logic remains under logic/engine29/.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { persistEngineRuntimeFiles } from "../logic/durableEngineRuntimeState.js";
import { buildEngine29DownstreamContext, recordEngine29DownstreamContext } from "../logic/engine29/downstreamContext.js";
import { compactEngine29PublicOutput } from "../logic/engine29/publicOutput.js";
import { withEngine29BuildLock } from "../logic/engine29/buildLock.js";
import { migrateLegacyEngine29TrapCampaign } from "../logic/engine29/trapDetection/trapCampaignStore.js";
import { isLaneBuildError, runOptionalLane } from "../logic/engine29/laneIsolation.js";
import { appendEngine29ForEngine4DayFile } from "../logic/engine29/forEngine4/engine29ForEngine4DayFile.js";
import { buildEngine29SqueezeVerdictV2 } from "../logic/engine29/v2/buildLiveTenMinuteV2.js";
import { activeMoveMemoryFromCard } from "../logic/engine29/v2/buildEsActiveMove.js";
import { readEngine29ActiveMoveMemory, writeEngine29ActiveMoveMemory } from "../logic/engine29/v2/activeMoveStore.js";
import { activeMoveV3MemoryFromCard } from "../logic/engine29/v3/esActiveMoveV3.js";
import { readEngine29ActiveMoveV3Memory, writeEngine29ActiveMoveV3Memory } from "../logic/engine29/v3/activeMoveV3Store.js";
import { levelsTrapsMemoryFromCard } from "../logic/engine29/v2/buildLevelsTraps.js";
import { readEngine29LevelsTrapsMemory, writeEngine29LevelsTrapsMemory } from "../logic/engine29/v2/levelsTrapsStore.js";
import { squeezeMemoryFromCard } from "../logic/engine29/v2/buildSqueeze.js";
import { readEngine29SqueezeMemory, writeEngine29SqueezeMemory } from "../logic/engine29/v2/squeezeStore.js";
import { attachChartReaderToOutput } from "../logic/engine29/chartReader/cardView.js";
import {
  buildEngine29CrossMarketStress,
  buildEngine29TrapCampaign,
  readEngine29TrapCampaign,
  writeEngine29TrapCampaign,
  buildEngine29SqueezeV2Campaign,
  readEngine29SqueezeV2Campaign,
  writeEngine29SqueezeV2Campaign,
} from "../logic/engine29/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CORE_DIR = path.join(__dirname, "..");
const DATA_DIR = path.join(CORE_DIR, "data");
const OUTPUT_FILE = path.join(DATA_DIR, "engine29-cross-market-stress.json");
// Ephemeral on purpose: a restart must never leave a build locked out.
export const ENGINE29_BUILD_LOCK_FILE = path.join(DATA_DIR, "engine29-build.lock");

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readPriorMoveParent() {
  if (!fs.existsSync(OUTPUT_FILE)) return null;

  try {
    const prior = JSON.parse(fs.readFileSync(OUTPUT_FILE, "utf8"));
    return (
      prior?.marketCharacter?.move?.parent ||
      prior?.moveCharacter?.directionalMoveParent ||
      null
    );
  } catch {
    return null;
  }
}

function readPriorTrapApproach() {
  if (!fs.existsSync(OUTPUT_FILE)) return null;
  try {
    const previous = JSON.parse(fs.readFileSync(OUTPUT_FILE, "utf8"));
    const event = previous?.trapDetection?.auctionEvent;
    if (!event?.engine26ZoneId || !event?.approachOrigin || !event?.firstTouchTime) return null;
    return {
      engine26ZoneId: event.engine26ZoneId,
      approachDirection: event.approachDirection,
      approachOrigin: event.approachOrigin,
      entryBoundary: event.entryBoundary,
      liquidityLocation: event.liquidityLocation,
      firstTouchTime: event.firstTouchTime,
      zoneLo: event.liquidityLevel?.lo ?? null,
      zoneHi: event.liquidityLevel?.hi ?? null,
    };
  } catch { return null; }
}

function writeJsonAtomic(filePath, value) {
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  // Compact JSON (Step 1a): same content, about half the bytes of 2-space indent.
  fs.writeFileSync(tempPath, `${JSON.stringify(value)}\n`, "utf8");
  fs.renameSync(tempPath, filePath);
}

// #824 shadow: keep the ES Active Move memory. A failed card build holds the
// prior memory exactly (not rewritten); a write error never fails the build.
export function persistEngine29ActiveMoveMemory(card, write = writeEngine29ActiveMoveMemory) {
  if (!card || isLaneBuildError(card)) return { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" };
  const memory = activeMoveMemoryFromCard(card);
  if (!memory) return { written: false, reason: "NO_MEMORY" };
  try {
    write(memory);
    return { written: true };
  } catch (error) {
    console.error(`[engine29] ACTIVE_MOVE_MEMORY_WRITE_FAILED ${String(error?.message || error).slice(0, 200)}`);
    return { written: false, reason: "WRITE_FAILED" };
  }
}

// #937 shadow: keep the ES Active Move v3 memory (own file). A failed card
// holds the prior memory exactly; a write error never fails the build.
export function persistEngine29ActiveMoveV3Memory(card, write = writeEngine29ActiveMoveV3Memory) {
  if (!card || isLaneBuildError(card)) return { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" };
  const memory = activeMoveV3MemoryFromCard(card);
  if (!memory) return { written: false, reason: "NO_MEMORY" };
  try {
    write(memory);
    return { written: true };
  } catch (error) {
    console.error(`[engine29] ACTIVE_MOVE_V3_MEMORY_WRITE_FAILED ${String(error?.message || error).slice(0, 200)}`);
    return { written: false, reason: "WRITE_FAILED" };
  }
}

// #828 shadow: keep the Levels & Traps memory (event log, open breaks,
// warnings). A failed or unavailable card holds the prior memory exactly; a
// write error never fails the build.
export function persistEngine29LevelsTrapsMemory(card, priorMemory = null, write = writeEngine29LevelsTrapsMemory) {
  if (!card || isLaneBuildError(card) || card.available !== true) return { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" };
  const memory = levelsTrapsMemoryFromCard(card, priorMemory);
  if (!memory) return { written: false, reason: "NO_MEMORY" };
  try {
    write(memory);
    return { written: true };
  } catch (error) {
    console.error(`[engine29] LEVELS_TRAPS_MEMORY_WRITE_FAILED ${String(error?.message || error).slice(0, 200)}`);
    return { written: false, reason: "WRITE_FAILED" };
  }
}

// #842 shadow: keep the Squeeze memory (current squeeze, warnings, history,
// event log). A failed or unavailable card holds the prior memory exactly; a
// write error never fails the build.
export function persistEngine29SqueezeMemory(card, priorMemory = null, write = writeEngine29SqueezeMemory) {
  if (!card || isLaneBuildError(card) || card.available !== true) return { written: false, reason: "CARD_UNAVAILABLE_MEMORY_HELD" };
  const memory = squeezeMemoryFromCard(card, priorMemory);
  if (!memory) return { written: false, reason: "NO_MEMORY" };
  try {
    write(memory);
    return { written: true };
  } catch (error) {
    console.error(`[engine29] SQUEEZE_MEMORY_WRITE_FAILED ${String(error?.message || error).slice(0, 200)}`);
    return { written: false, reason: "WRITE_FAILED" };
  }
}

// Step 1c (#792): if the trap lane failed to build, hold the prior campaign
// exactly (an outage is not an observation) and do not rewrite the file.
export function resolveEngine29TrapCampaignForBuild({ priorTrapCampaign = null, trapDetection = null, now = Date.now() } = {}) {
  if (isLaneBuildError(trapDetection)) {
    return {
      writeCampaign: false,
      trapCampaign: { version: "engine29.trapCampaign.v1", active: priorTrapCampaign?.active === true,
        campaign: priorTrapCampaign || null, heldReason: "TRAP_LANE_UNAVAILABLE_PRIOR_HELD" },
    };
  }
  return {
    writeCampaign: true,
    trapCampaign: buildEngine29TrapCampaign({ priorCampaign: priorTrapCampaign, trapDetection, now }),
  };
}

// Step 1a (#792): the persisted/served output never carries raw bar arrays.
export function prepareEngine29PersistedOutput(output) {
  return compactEngine29PublicOutput(output);
}

function compactLog(output) {
  return {
    timestamp: output?.timestamp ?? null,
    overallState: output?.overallState ?? null,
    tacticalState: output?.tacticalState ?? null,
    fastTacticalState: output?.fastTacticalState ?? null,
    esResolvedSymbol: output?.dataQuality?.esResolvedSymbol ?? null,
    moveCharacter: output?.moveCharacter?.moveCharacter ?? null,
    underlyingPressure:
      output?.moveCharacter?.underlyingPressure?.state ??
      output?.display?.underTheHood?.pressure?.state ??
      null,
    dataDegraded: Boolean(output?.dataDegraded),
    missingConfirmations: output?.missingConfirmations || [],
    liquidityState:
      output?.marketCharacter?.liquidity?.state ??
      output?.trapDetection?.liquidity?.state ??
      "NO_LIQUIDITY_EVENT",
    moveLane:
      output?.marketCharacter?.move?.moveCharacter ??
      output?.moveCharacter?.moveCharacter ??
      "NO_ACTIVE_MOVE",
    trapSide:
      output?.marketCharacter?.trap?.side ??
      output?.trapDetection?.trapSide ??
      "NONE",
    trapState:
      output?.marketCharacter?.trap?.state ??
      output?.trapDetection?.state ??
      "NO_ACTIVE_TRAP",
    trapCampaignActive:
      output?.trapCampaign?.active === true,
    trapCampaignId:
      output?.trapCampaign?.active === true
        ? output?.trapCampaign?.campaign?.campaignId ?? null
        : null,
    trapCampaignSide:
      output?.trapCampaign?.active === true
        ? output?.trapCampaign?.campaign?.side ?? null
        : null,
    trapCampaignState:
      output?.trapCampaign?.active === true
        ? output?.trapCampaign?.campaign?.state ?? null
        : null,
    competingTrapSide:
      output?.trapCampaign?.active === true
        ? output?.trapCampaign?.campaign?.competingDetection?.trapSide ?? null
        : null,
    competingTrapState:
      output?.trapCampaign?.active === true
        ? output?.trapCampaign?.campaign?.competingDetection?.state ?? null
        : null,
    squeezeCampaignId:
      output?.marketCharacter?.squeezeCampaign?.campaignId ?? null,
    squeezeDirection:
      output?.marketCharacter?.squeezeCampaign?.direction ?? null,
    squeezeState:
      output?.marketCharacter?.squeezeCampaign?.state ?? "NO_ACTIVE_SQUEEZE",
    squeezePressure:
      output?.marketCharacter?.squeezeCampaign?.squeezePressure ?? null,
  };
}

// Step 1b (#792): one build at a time across the cron route, the dashboard
// refresh and the Engine 29 -> 25 bootstrap. A build that finds the lock held
// skips cleanly (writes nothing); the next scheduled build runs normally.
export async function updateEngine29CrossMarketStress({ now = Date.now(), lockFile = ENGINE29_BUILD_LOCK_FILE } = {}) {
  ensureDataDir();
  const result = await withEngine29BuildLock(lockFile, () => buildAndPersistEngine29({ now }));
  if (result?.skipped) {
    console.log(`[engine29] BUILD SKIPPED_LOCKED state=${result.lockState} holder=${JSON.stringify(result.holder || null)}`);
  }
  return result;
}

async function buildAndPersistEngine29({ now }) {
  // Step 1b: move the trap campaign from the ephemeral folder to the durable disk once.
  const migration = migrateLegacyEngine29TrapCampaign();
  if (migration.migrated) console.log(`[engine29] TRAP_CAMPAIGN ${migration.reason}`);

  const startedAt = new Date().toISOString();
  const startedMs = Date.now();

  console.log(`[engine29] BUILD START @ ${startedAt}`);

  const priorMoveParent = readPriorMoveParent();

  // #828 shadow: read once, used for the build and for the save.
  const priorLevelsTraps = readEngine29LevelsTrapsMemory();
  // #842 shadow: same pattern.
  const priorSqueeze = readEngine29SqueezeMemory();

  const output = await buildEngine29CrossMarketStress({
    now,
    priorMoveParent,
    priorTrapApproach: readPriorTrapApproach(),
    // #824 shadow: own state file, never the published output.
    priorActiveMove: readEngine29ActiveMoveMemory(),
    // #937 shadow: v3's own state file.
    priorActiveMoveV3: readEngine29ActiveMoveV3Memory(),
    priorLevelsTraps,
    priorSqueeze,
  });

  const priorSqueezeCampaign =
    readEngine29SqueezeV2Campaign();

  const squeezeCampaign =
    buildEngine29SqueezeV2Campaign({
      priorCampaign: priorSqueezeCampaign,
      observation: output?.squeezeV2Observation || null,
      parentMove:
        output?.marketCharacter?.move?.parent ||
        output?.moveCharacter?.directionalMoveParent ||
        null,
      now,
    });

  if (!output.marketCharacter || typeof output.marketCharacter !== "object") {
    output.marketCharacter = {};
  }

  output.marketCharacter.squeezeCampaign =
    squeezeCampaign?.public || null;

  // Step 2 shadow (#792): one squeeze verdict = Squeeze v2; legacy is diagnostic.
  output.marketCharacter.vnext = {
    ...(output.marketCharacter.vnext || { shadowOnly: true }),
    squeezeVerdict: buildEngine29SqueezeVerdictV2({
      squeezeCampaign: squeezeCampaign?.public || null,
      legacyCharacter: output?.moveCharacter?.character || null,
    }),
  };

  // #914 shadow: the Engine 29 Chart Reader AI's latest read beside the cards (vnext.chartReader + per-card
  // chartReaderAgrees). Only when ENGINE29_CHART_READER_ENABLED is on (off = output unchanged); isolated.
  await runOptionalLane("vnextChartReader", () => attachChartReaderToOutput(output, { nowMs: now }), []);

  const priorTrapCampaign =
    readEngine29TrapCampaign();

  const { trapCampaign, writeCampaign: writeTrapCampaign } = resolveEngine29TrapCampaignForBuild({
    priorTrapCampaign,
    trapDetection: output?.trapDetection || null,
    now,
  });

  output.trapCampaign = trapCampaign;

  if (output?.trapDetection) {
    // Canonical live pointer exposes only an active campaign.
    // Historical/inactive campaign memory remains preserved under
    // output.trapCampaign for audit and replay.
    output.trapDetection.campaign =
      trapCampaign?.active === true
        ? trapCampaign?.campaign || null
        : null;
  }

  if (!output || typeof output !== "object") {
    throw new Error("Engine 29 build returned no canonical output");
  }

  if (!output.version || !output.timestamp || !output.overallState) {
    throw new Error(
      `Engine 29 output missing required canonical fields: ${JSON.stringify({
        version: output.version ?? null,
        timestamp: output.timestamp ?? null,
        overallState: output.overallState ?? null,
      })}`
    );
  }

  // Record the exact context served to live downstream consumers BEFORE overwriting latest.
  output.downstreamContext = buildEngine29DownstreamContext(output);
  const downstreamReceiptFile = recordEngine29DownstreamContext(output.downstreamContext);
  console.log(`[engine29] IMMUTABLE_CONTEXT ${downstreamReceiptFile}`);
  const persisted = prepareEngine29PersistedOutput(output);
  console.log(`[engine29] PUBLIC_OUTPUT rawBarArraysRemoved=${persisted.removed.join(",") || "none"}`);
  writeJsonAtomic(OUTPUT_FILE, persisted.output);

  const persistence = persistEngineRuntimeFiles({
    fileNames: ["engine29-cross-market-stress.json"],
  });
  console.log(
    `[engine29] DURABLE SAVE ok=${persistence.ok} saved=${persistence.saved.join(",") || "none"}`
  );

  writeEngine29SqueezeV2Campaign(squeezeCampaign);
  if (writeTrapCampaign) writeEngine29TrapCampaign(trapCampaign);
  persistEngine29ActiveMoveMemory(output?.marketCharacter?.vnext?.cards?.activeMove);
  persistEngine29ActiveMoveV3Memory(output?.marketCharacter?.vnext?.cards?.activeMoveV3);
  persistEngine29LevelsTrapsMemory(output?.marketCharacter?.vnext?.cards?.levelsTraps, priorLevelsTraps);
  persistEngine29SqueezeMemory(output?.marketCharacter?.vnext?.cards?.squeeze, priorSqueeze);
  // #873 shadow: Engine 29 -> Engine 4 day file, after every file above is
  // saved (reads them back exactly as Engine 4's reader does). Switch
  // ENGINE29_FOR_ENGINE4_ENABLED=1 (default OFF); isolated, never fails the build.
  const forEngine4 = await runOptionalLane("forEngine4DayFile", () => appendEngine29ForEngine4DayFile({ nowMs: now }), []);
  if (forEngine4?.written) console.log(`[engine29] FOR_ENGINE4 lines=${forEngine4.lines}`);
  else if (forEngine4?.reason && !["SWITCH_OFF", "NO_CHANGE"].includes(forEngine4.reason)) console.log(`[engine29] FOR_ENGINE4 skipped=${forEngine4.reason}`);

  const stat = fs.statSync(OUTPUT_FILE);
  const finishedAt = new Date().toISOString();
  const elapsedMs = Date.now() - startedMs;

  const result = {
    ok: true,
    engine: "engine29.crossMarketStress.update.v1",
    startedAt,
    finishedAt,
    elapsedMs,
    outputFile: OUTPUT_FILE,
    sizeBytes: stat.size,
    summary: compactLog(persisted.output),
    data: persisted.output,
  };

  console.log(
    `[engine29] BUILD SUCCESS @ ${finishedAt} elapsedMs=${elapsedMs} ` +
      `overall=${result.summary.overallState} ` +
      `1h=${result.summary.tacticalState} ` +
      `30m=${result.summary.fastTacticalState} ` +
      `move=${result.summary.moveCharacter} ` +
      `liquidity=${result.summary.liquidityState} ` +
      `trap=${result.summary.trapSide}/${result.summary.trapState} ` +
      `campaign=${result.summary.trapCampaignSide || "NONE"}/${result.summary.trapCampaignState || "NONE"} ` +
      `squeeze=${result.summary.squeezeDirection || "NONE"}/${result.summary.squeezeState}`
  );

  return result;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  updateEngine29CrossMarketStress()
    .then((result) => {
      if (result?.skipped) {
        console.log(JSON.stringify({ ok: true, skipped: true, reason: result.reason }, null, 2));
        return;
      }
      console.log(JSON.stringify({
        ok: result.ok,
        engine: result.engine,
        outputFile: result.outputFile,
        sizeBytes: result.sizeBytes,
        elapsedMs: result.elapsedMs,
        summary: result.summary,
      }, null, 2));
    })
    .catch((error) => {
      console.error("[engine29] BUILD FAIL");
      console.error(error?.stack || error?.message || String(error));
      process.exit(1);
    });
}
