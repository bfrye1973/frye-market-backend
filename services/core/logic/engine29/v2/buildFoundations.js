// Engine 29 v2 — card rebuild foundations, SHADOW ONLY (issue #822).
//
// Loads the inputs the new cards will use, once per build:
//   - finished ES 5m bars (1 provider call, bounded, contract-aware)
//   - Engine 22 Submicro levels (read-only, point in time, same contract as the bars
//     or Engine 22's owner-approved roll translation into it, #865)
//   - recent levels for the always-on trap watch (pre-market / session / 5m swings)
//   - the Engine 26 zone gate (read-only: is price in an owner zone)
// Engine 22 and Engine 26 come from the strategy snapshot file the snapshot job
// already writes every ~3 min (0 data calls; read-only).
//
// Publishes only a summary at marketCharacter.vnext.foundations (freshness,
// bar counts, level counts, zone gate). No bars, no level prices, no
// direction words. Nothing reads it yet. Errors stay inside the shadow lane.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { loadEs5mBars } from "./loadEs5mBars.js";
import { readSubmicroLevels } from "./readSubmicroLevels.js";
import { buildRecentLevels } from "./recentLevels.js";
import { readZoneGate } from "./readZoneGate.js";
import { checkSourceClock } from "./clockSkew.js";

export const ENGINE29_V2_FOUNDATIONS_SCHEMA = "engine29.vnext.foundations.v1";
export const STRATEGY_ID = "intraday_scalp@10m";
// Labelling only (the snapshot job runs every ~3 min).
export const SNAPSHOT_STALE_AFTER_MS = 10 * 60 * 1000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_STRATEGY_SNAPSHOT_FILE = path.resolve(__dirname, "../../../data/strategy-snapshot-es.json");

export function readStrategySnapshotFile(file = DEFAULT_STRATEGY_SNAPSHOT_FILE) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Point in time: a snapshot stamped more than 60 s after `now` is not used
// (replay safety). The snapshot job has its own clock and may write a few
// seconds after this build started: a smaller skew is accepted and shown as
// `clockSkewMs` (#848).
export function strategyNodeAt(snapshot, now) {
  if (!snapshot || typeof snapshot !== "object") return { node: null, reason: "SNAPSHOT_NOT_FOUND", asOf: null, ageMs: null };
  const asOf = Date.parse(String(snapshot.now ?? ""));
  if (!Number.isFinite(asOf)) return { node: null, reason: "SNAPSHOT_TIME_UNKNOWN", asOf: null, ageMs: null };
  const clock = checkSourceClock(asOf, now);
  if (clock.future) return { node: null, reason: "SNAPSHOT_FROM_THE_FUTURE", asOf: new Date(asOf).toISOString(), ageMs: null, clockSkewMs: clock.clockSkewMs };
  const node = snapshot?.strategies?.[STRATEGY_ID] ?? null;
  return { node, reason: node ? null : "STRATEGY_NOT_IN_SNAPSHOT", asOf: new Date(asOf).toISOString(), ageMs: clock.ageMs, clockSkewMs: clock.clockSkewMs };
}

export async function loadEngine29FoundationInputs({
  now = Date.now(),
  anchorContract = null,
  fetchBars,
  readSnapshot = readStrategySnapshotFile,
} = {}) {
  const bars5m = await loadEs5mBars({ now, anchorContract, ...(fetchBars ? { fetchBars } : {}) });
  let snapshot = null, snapshotError = null;
  try { snapshot = readSnapshot(); } catch (error) { snapshotError = String(error?.message || error).slice(0, 200); }
  const snap = snapshotError ? { node: null, reason: "SNAPSHOT_READ_ERROR", asOf: null, ageMs: null, error: snapshotError } : strategyNodeAt(snapshot, now);
  const submicro = snap.node
    ? readSubmicroLevels({ engine22WaveStrategy: snap.node.engine22WaveStrategy ?? null, now, barsContract: bars5m.contract })
    : { available: false, reason: snap.reason, levels: [], levelCount: 0 };
  const zoneGate = snap.node
    ? readZoneGate({ engine26Location: snap.node.engine26Location ?? null, now, barsContract: bars5m.contract })
    : { available: false, reason: snap.reason, inZone: null };
  const recentLevels = bars5m.available ? buildRecentLevels({ bars5m: bars5m.bars, now }) : null;
  return { now, bars5m, snapshot: snap, submicro, recentLevels, zoneGate };
}

export function summarizeEngine29Foundations(inputs) {
  const { now, bars5m, snapshot, submicro, recentLevels, zoneGate } = inputs;
  const snapshotStatus = snapshot.asOf === null || snapshot.reason === "SNAPSHOT_FROM_THE_FUTURE" ? "MISSING"
    : snapshot.ageMs > SNAPSHOT_STALE_AFTER_MS ? "STALE" : "OK";
  return {
    schema: ENGINE29_V2_FOUNDATIONS_SCHEMA,
    shadowOnly: true,
    evaluatedAt: new Date(now).toISOString(),
    dataCalls: bars5m.dataCalls,
    es5m: {
      available: bars5m.available, reason: bars5m.reason, contract: bars5m.contract,
      anchorContractMatch: bars5m.anchorContractMatch ?? null,
      finishedBarCount: bars5m.bars.length, freshness: bars5m.freshness,
      ...(bars5m.error ? { error: bars5m.error } : {}),
    },
    strategySnapshot: { status: snapshotStatus, reason: snapshot.reason, asOf: snapshot.asOf, ageMs: snapshot.ageMs, clockSkewMs: snapshot.clockSkewMs ?? null },
    submicroLevels: {
      available: submicro.available, reason: submicro.reason, readFrom: submicro.readFrom ?? null,
      levelsContract: submicro.levelsContract ?? null, levelCount: submicro.levelCount,
      untouchedCount: submicro.levels.filter((l) => !l.touched).length, publishedAt: submicro.publishedAt ?? null,
      ...(submicro.translatedFrom ? { priceContract: submicro.priceContract, translatedFrom: submicro.translatedFrom,
        coefficient: submicro.coefficient, rollLabel: submicro.rollLabel } : {}),
    },
    recentLevels: recentLevels
      ? { available: true, sessionStart: recentLevels.sessionStart, preMarketFinal: recentLevels.preMarket?.final ?? null,
        levelCount: recentLevels.levelCount, swingHighCount: recentLevels.swingHighs.length, swingLowCount: recentLevels.swingLows.length }
      : { available: false, reason: "NO_FINISHED_5M_BARS", levelCount: 0 },
    zoneGate: zoneGate.available
      ? { available: true, inZone: zoneGate.inZone, state: zoneGate.state, zones: zoneGate.zones, asOf: zoneGate.asOf, ageMs: zoneGate.ageMs, clockSkewMs: zoneGate.clockSkewMs ?? 0 }
      : { available: false, reason: zoneGate.reason, inZone: null, ...(zoneGate.stale ? { stale: true } : {}),
        ...(zoneGate.clockSkewMs !== undefined ? { clockSkewMs: zoneGate.clockSkewMs } : {}) },
  };
}

export async function buildEngine29FoundationsV2(args = {}) {
  return summarizeEngine29Foundations(await loadEngine29FoundationInputs(args));
}

export default buildEngine29FoundationsV2;
