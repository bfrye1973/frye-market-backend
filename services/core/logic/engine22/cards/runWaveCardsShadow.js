// Engine 22 wave cards: the only way in from the live strategy. OFF unless ENGINE22_CARD_BUILDER_SHADOW is "on".
// On = the new cards are built beside the live ones and published under a new name nobody reads. It never changes the live cards.
// Never throws: any failure here becomes a reason string.
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {buildWaveCards} from "./buildWaveCards.js";
import {defaultStorePath, lostMemory, readCounts} from "./countStore.js";
import {defaultMemoryPath, openMemory, replayMemory} from "./cardMemory.js";
import {ZONE_FILE} from "./zones.js";
import {legacyPacks} from "./legacyShapes.js";
import {buildTwoLaneCardsV1, withLanesOnCardsV1} from "../lanes/buildTwoLaneCardsV1.js";

export const CARD_SWITCH = "ENGINE22_CARD_BUILDER_SHADOW";
/** The seed in the repo: taken over once by startCounts.js, and read here only when there is no disk or when looking back. */
export const COUNT_FILE = fileURLToPath(new URL("../../../data/engine22/wave-counts.json", import.meta.url));
const LIVE_WINDOW_MS = 30 * 60000; // same as the live touch, gate and alert layers
export const cardShadowOn = (env = process.env) => String(env?.[CARD_SWITCH] ?? "").trim().toLowerCase() === "on";
const read = (io, file) => { try { return io.readFileSync(file, "utf8"); } catch { return null; } };

export function runWaveCardsShadow({env = process.env, bars10m = [], barContract = null, currentPrice = null, evaluationTimeMs = null, nowMs = Date.now(), aiWaveRead = null, io = fs,
  countFile = COUNT_FILE, storePath = undefined, zoneFile = ZONE_FILE, memoryPath = undefined} = {}) {
  if (!cardShadowOn(env)) return null;
  try {
    const live = Number.isFinite(evaluationTimeMs) && Math.abs(nowMs - evaluationTimeMs) <= LIVE_WINDOW_MS;
    const memory = live ? openMemory({file: memoryPath === undefined ? defaultMemoryPath(env) : memoryPath, io}) : replayMemory();
    // Read once per build, so every reader of this snapshot sees the same counts. The repo file is only the seed (countStore.js).
    const store = storePath === undefined ? defaultStorePath(env) : storePath;
    let counts = readCounts({storePath: store, seedPath: countFile, lastRevision: memory.data.countRevision ?? 0, io});
    if (!live && !counts.document) counts = readCounts({seedPath: countFile, io}); // only looking back; never for the live cards
    if (live) lostMemory(memory, counts);
    const {document} = counts;
    memory.rolls = document?.rolls ?? null;
    const pack = buildWaveCards({document, documentError: counts.error, bars10m, barContract, currentPrice, evaluationTimeMs, zonesText: read(io, zoneFile), memory});
    pack.counts = {source: counts.source, revision: counts.revision, error: counts.error};
    if (counts.revision > (memory.data.countRevision ?? 0)) memory.data.countRevision = counts.revision;
    if (document && !["UNREADABLE", "LOST"].includes(memory.status)) memory.save(); // never a fresh memory beside counts it knows nothing about
    pack.memory = {status: memory.status, note: memory.note ?? null};
    if (memory.status === "NOT_SAVED") pack.alertsNeeded.push({kind: "MEMORY_NOT_SAVED", degree: null, key: "memory-not-saved", text: `Broken counts are not being saved: ${memory.note}`});
    const today = legacyPacks(pack, {stopLine: document?.stopNewTradesLine ?? null});
    // Rule 10: Submicro and Micro also carry lane 2, from the existing two-lane module, unchanged.
    let lanes = null;
    try {
      lanes = buildTwoLaneCardsV1({cards: today.ownerNov29LowerDegree, bars10m, evaluationTimeMs, contractsMatch: barContract === pack.contract, aiWaveRead, symbol: "ES"});
    } catch (err) { lanes = {available: false, reason: String(err?.message ?? err)}; }
    return {...pack, shadow: true, todayShapes: withLanesOnCardsV1(today, lanes)};
  } catch (err) {
    return {schema: "engine22.waveCards.v1", shadow: true, available: false, reason: String(err?.message ?? err), noExecution: true, noPermissionCreated: true};
  }
}
