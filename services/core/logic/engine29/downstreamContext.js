// Engine 29 — one read-only, schema-versioned downstream context for live and Replay.
// The canonical 30m parent is copied, never recomputed from companion lanes.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { diagnoseEngine29RatesDuration } from "./ratesDurationDiagnostic.js";
import { buildEngine29TrapLaneFreshness } from "./trapDetection/buildTrapLaneFreshness.js";

export const ENGINE29_DOWNSTREAM_SCHEMA = "engine29.downstreamContext.v1";

export function buildEngine29DownstreamContext(output) {
  const character = output?.marketCharacter || {};
  const move = character.move || {};
  const trap = output?.trapDetection || {};
  const quality = output?.dataQuality || {};
  const parent = move.parent || null;
  const live = move.liveCondition || null;
  const squeeze = character.squeezeCampaign || null;
  const sourceTimestamp = output?.squeezeV2Observation?.sourceTimestamp ??
    output?.squeezeV2Observation?.timestamp ?? null;
  const observationId = output?.squeezeV2Observation?.observationId ?? null;
  const timestamp = output?.timestamp ?? null;
  const squeezeObs = output?.squeezeV2Observation || null;
  const trapFreshness = buildEngine29TrapLaneFreshness({
    detection: trap,
    dataQuality: quality,
    structuralParticipation: output?.structuralParticipation || null,
  });
  const ageMs = sourceTimestamp && Number.isFinite(Date.parse(sourceTimestamp)) &&
    Number.isFinite(Date.parse(timestamp))
    ? Math.max(0, Date.parse(timestamp) - Date.parse(sourceTimestamp))
    : null;

  return {
    schema: ENGINE29_DOWNSTREAM_SCHEMA,
    timestamp,
    authority: "OBSERVATION_ONLY_NO_PERMISSION_OR_EXECUTION",
    dataDegraded: output?.dataDegraded === true,
    degradedGroups: quality.degradedGroups || [],
    observationId,
    sourceTimestamp,
    observationAgeMs: ageMs,
    lanes: {
      parentMove: { dataDegraded: parent == null || parent?.stale === true ||
        quality.esThirtyMinuteFreshness?.stale === true,
        state: move.moveCharacter ?? "NO_ACTIVE_MOVE",
        direction: parent?.direction ?? null, parent,
        freshness: quality.esThirtyMinuteFreshness ?? parent?.freshness ?? null },
      oneHour: { state: output?.tacticalState ?? null,
        freshness: quality.esOneHourFreshness ?? null,
        dataDegraded: output?.tacticalState == null || quality.esOneHourFreshness?.stale === true },
      thirtyMinute: { state: output?.fastTacticalState ?? null,
        freshness: quality.esThirtyMinuteFreshness ?? null,
        dataDegraded: output?.fastTacticalState == null || quality.esThirtyMinuteFreshness?.stale === true },
      // Step 1c: a failed live-monitor lane is degraded, never a healthy-looking empty lane.
      liveTenMinute: { ...live, dataDegraded: !live || quality.esLiveMonitorFreshness?.stale === true ||
        output?.liveMonitor?.available === false,
        freshness: quality.esLiveMonitorFreshness ?? null },
      broadConfirmation: move.character?.broadConfirmation ?? null,
      squeeze: { campaign: squeeze, observationId, sourceTimestamp, observationAgeMs: ageMs,
        freshness: { ageMs, sourceTimestamp, reasonCodes: squeezeObs?.reasonCodes || [] },
        dataDegraded: !squeeze || squeezeObs?.available !== true || squeezeObs?.dataDegraded === true },
      liquidity: { ...character.liquidity,
        freshness: quality.esLiveMonitorFreshness ?? null,
        dataDegraded: !character.liquidity || quality.esLiveMonitorFreshness?.stale === true,
        eligibleForEngine4: false, reason: "P0_REPAIR_AND_REGRESSION_PENDING" },
      trap: { ...character.trap, campaign: output?.trapCampaign ?? null,
        freshness: trapFreshness,
        dataDegraded: !character.trap || trapFreshness.dataDegraded,
        eligibleForEngine4: false,
        reason: "P0_REPAIR_AND_REGRESSION_PENDING" },
      engine25Participation: { ...output?.structuralParticipation,
        freshness: output?.structuralParticipation?.freshness ?? null,
        dataDegraded: output?.structuralParticipation?.available !== true },
      ratesDuration: { structural: output?.groups?.ratesDuration?.structural ?? null,
        oneHour: output?.groups?.ratesDuration?.tactical ?? null,
        thirtyMinute: output?.groups?.ratesDuration?.fastTactical ?? null,
        dataDegraded: (quality.degradedGroups || []).includes("ratesDuration"),
        diagnostics: diagnoseEngine29RatesDuration(output) },
    },
    engine26ZoneId: trap?.auctionEvent?.engine26ZoneId ??
      trap?.auctionEvent?.liquidityLevel?.zoneId ?? null,
    reasonCodes: [...new Set([...(output?.reasonCodes || []), ...(trap?.reasonCodes || [])])],
  };
}

// Point-in-time receipts are append-only and stored under the existing Replay mount.
// A failed write is fatal so production cannot claim a recorded observation that was lost.
// Step 1b (#792): the receipt is written to a hidden temp file in the same
// folder, fsynced, then hard-linked to its final name. A link never replaces
// an existing file (append-only kept), and a crash mid-write can only leave a
// hidden temp file, never a truncated receipt (37 corrupt receipts were found
// in the Dec 11 scan). Readers only accept the exact receipt filename pattern.
export function recordEngine29DownstreamContext(context, { replayBaseDir =
  process.env.REPLAY_DATA_DIR || "/var/data", now = new Date() } = {}) {
  const base = path.join(replayBaseDir, "replay", "engine29", now.toISOString().slice(0,10));
  fs.mkdirSync(base, { recursive: true });
  const name = `${now.toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.json`;
  const file = path.join(base, name);
  const temp = path.join(base, `.tmp-${process.pid}-${name}`);
  const fd = fs.openSync(temp, "wx");
  try {
    fs.writeSync(fd, JSON.stringify(context) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    try {
      fs.linkSync(temp, file); // fails with EEXIST rather than overwrite
    } catch (error) {
      // Filesystems without hard links: rename, still refusing to replace.
      if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV"].includes(error?.code)) throw error;
      if (fs.existsSync(file)) throw Object.assign(new Error(`EEXIST: ${file}`), { code: "EEXIST" });
      fs.renameSync(temp, file);
    }
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return file;
}
