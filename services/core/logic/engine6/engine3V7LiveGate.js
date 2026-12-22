// Engine 3 v7 LIVE switch for Strategy 1 PAPER permission (owner request Dec 2, 13:12 AZ).
//
// Flag: ENGINE3_V7_LIVE_ENABLED (Render env var). Default OFF.
//   OFF -> nothing in this file runs; Engine 6 permission is exactly what it was.
//   ON  -> Engine 6 approves a Strategy 1 PAPER entry only when ALL of these hold
//          (owner rules STRATEGY1 §7.5 / §7.6 / §7.7):
//            - Engine 3 v7 direction is LONG or SHORT
//            - v7 entryOk = yes
//            - v7 held the direction 2 or more cycles
//            - price is inside the zone or its near-zone buffer, max(20% of width, 2 pts) (v7 location, v7/zoneBuffer.js)
//            - Engine 4 v8 confirms on its own volume read (never v7's direction): BUYERS
//              for LONG / SELLERS for SHORT, two distinct completed 5m bars, same visitId
//              (engine4Source "v8"; the old v2 rerun is only "v2_stand_in")
//            - Engine 26 still authorizes Engine 3 (v7 location.engine26Authorized; Sentinel
//              #515 7360707037, drop 1)
//            - the Engine 26 candidate is a Strategy 1 v2 identity: setupClass and
//              identitySetupKey NEGOTIATED_ZONE_ROTATION, candidateIdentityVersion
//              engine26.strategy1.v2* (drop 2)
//            - INTERIM until the independent Engine 4: no Engine 4 v2 ADVERSE participation
//              against v7's direction on any completed 5m bar since v7's call evidence
//              (drop 3; never the old Engine 4 contract's v5-derived direction)
//          The old Engine 4 fast lane and Engine 3 v5 never feed an approval while ON.
//          v7 missing / error / unhealthy / no as-of price / stale -> no approval (fail
//          closed, health warning). No fallback to v5.
// Rollback: set ENGINE3_V7_LIVE_ENABLED to anything else (or delete it). Read every
// cycle from process.env, so it takes effect on the next cycle.
//
// Authority: this module only narrows / replaces the Engine 6 PAPER decision for new
// entries. It never touches an open trade: stops, targets and exits stay with
// Engines 8 / 9. No execution, no orders, no network, no state file.

import { buildEngine4V2Shadow } from "../engine4/v2/buildEngine4V2Shadow.js";
import { applyGoLimitToPermission } from "../engine28GoLimit/engine6GoLimit.js";
import { engine6V2Enabled, engine6V2Permission } from "./v2/engine6V2.js";

export const ENGINE3_V7_LIVE_GATE_VERSION = "engine6.engine3V7LiveGate.v2";
export const ENGINE3_V7_LIVE_FLAG = "ENGINE3_V7_LIVE_ENABLED";

// Every value in one place (Zone Lab / Backtester can tune the PRE_REGISTERED ones).
// Engine 4 "relVol >= 1.0 for 2 cycles" readings (owner to choose; OWNER_OPEN):
//   LAST_TWO_COMPLETED_5M     the 2 newest completed 5m bars at evaluation time (default)
//   REACTION_BAR_PLUS_NEXT_5M spec §6: the reaction bar (v7's evidence bar, frozen at the
//                             call; for a 10m evidence bar its second 5m half) plus the
//                             next completed 5m bar
export const ENGINE4_MODES = Object.freeze(["LAST_TWO_COMPLETED_5M", "REACTION_BAR_PLUS_NEXT_5M"]);
export const ENGINE3_V7_LIVE_CONFIG = Object.freeze({
  minHeldCycles: 2,              // OWNER_LOCKED §7.5: a reaction holds 2 cycles
  engine4MinRelVol: 1.0,         // OWNER_LOCKED §7.6: relative volume >= 1.0
  engine4BarsRequired: 2,        // OWNER_LOCKED §7.6: for 2 cycles (2 completed 5m bars)
  engine4Mode: "LAST_TWO_COMPLETED_5M", // OWNER_OPEN: which 2 bars (see ENGINE4_MODES)
  v7MaxAgeMs: 3 * 60 * 1000,     // PRE_REGISTERED: v7 record must be from this cycle (<= 3 min old)
  engine4MaxBarAgeMs: 10 * 60 * 1000, // PRE_REGISTERED: newest completed 5m bar closed <= 10 min ago
  warningLogIntervalMs: 60 * 1000,    // PRE_REGISTERED: [E3 V7 LIVE WARNING] at most once a minute
  requiredSetupClass: "NEGOTIATED_ZONE_ROTATION",          // OWNER_LOCKED: Strategy 1 setup (same as the v5 contract)
  requiredIdentityVersionPrefix: "engine26.strategy1.v2",  // OWNER_LOCKED: Strategy 1 candidate identity v2
  engine4AdverseVetoInterim: true,   // INTERIM (legacy v2 path only; unused when engine4Source = "v8")
  engine4AdverseMaxBars: 24,         // PRE_REGISTERED: bound on the 5m bars scanned since the call evidence
  // Engine 4 source for the live gate. "v8" = the independent Engine 4 v8 verdict
  // (confluence.context.volume.engine4V8). "v2_stand_in" = the old rerun of v2 in v7's direction.
  engine4Source: "v8",
  engine4V8MaxAgeMs: 3 * 60 * 1000,  // PRE_REGISTERED: the v8 record must be from this cycle
  // Owner rules §5 (proposed, OFF until the owner says yes): on a v7 A++ call, an EARLY Engine 4
  // read for the same side (DEVELOPING, NOT_AGAINST, ABSORPTION, TRAP) is enough; grade A still
  // needs CONFIRMED; an opposite CONFIRMED always blocks.
  engine4EarlyGoAplusplus: false,
  engine4EarlyGoRequiresWaveEnd: true, // the early read must also fit the Engine 22 wave end at this zone
});
export const ENGINE3_V7_LIVE_PROVENANCE = Object.freeze({
  minHeldCycles: "OWNER_LOCKED", engine4MinRelVol: "OWNER_LOCKED", engine4BarsRequired: "OWNER_LOCKED",
  engine4Mode: "OWNER_OPEN", v7MaxAgeMs: "PRE_REGISTERED", engine4MaxBarAgeMs: "PRE_REGISTERED", warningLogIntervalMs: "PRE_REGISTERED",
  requiredSetupClass: "OWNER_LOCKED", requiredIdentityVersionPrefix: "OWNER_LOCKED",
  engine4AdverseVetoInterim: "INTERIM", engine4AdverseMaxBars: "PRE_REGISTERED",
  engine4Source: "OWNER (Dec 2: replace the old Engine 4 asap)", engine4V8MaxAgeMs: "PRE_REGISTERED",
  engine4EarlyGoAplusplus: "OWNER_OPEN (ENGINE4_CONTEXT_RULES.md §5)", engine4EarlyGoRequiresWaveEnd: "PRE_REGISTERED (Engine 4 Lead: stricter than §5)",
});

/**
 * Engine 4 confirmation from the independent Engine 4 v8 verdict. Pure; never throws.
 * Confirmed only when v8 is healthy, from this cycle, CONFIRMED (two distinct completed
 * 5m bars), and in the SAME visit as Engine 3 v7. BUYERS -> LONG, SELLERS -> SHORT.
 * The gate then requires that side to match v7's direction (either engine can come first).
 */
export function engine4ConfirmFromV8({ v8 = null, v7 = null, evaluationTimeMs = null, config = ENGINE3_V7_LIVE_CONFIG } = {}) {
  const out = { source: "engine4.v8", confirmed: false, direction: null, side: null, state: null, visitId: null,
    confirmedAtBarCloseMs: null, bar1: null, bar2: null, reason: null, blockers: [], healthWarnings: [] };
  try {
    if (!v8 || typeof v8 !== "object") { out.blockers.push("ENGINE4_V8_MISSING"); out.healthWarnings.push("ENGINE4_V8_MISSING_WHILE_LIVE"); return out; }
    Object.assign(out, { side: v8.side ?? null, state: v8.state ?? null, visitId: v8.visitId ?? null,
      confirmedAtBarCloseMs: v8.confirmedAtBarCloseMs ?? null, bar1: v8.bar1 ?? null, bar2: v8.bar2 ?? null, reason: v8.reason ?? null });
    if (v8.ok !== true || v8.health?.ok !== true) { out.blockers.push("ENGINE4_V8_UNHEALTHY"); out.healthWarnings.push("ENGINE4_V8_UNHEALTHY_WHILE_LIVE"); }
    const evalMs = Date.parse(v8.evaluatedAt ?? "");
    const now = num(evaluationTimeMs);
    if (now === null || !Number.isFinite(evalMs) || now - evalMs > config.engine4V8MaxAgeMs || evalMs > now + 1000) {
      out.blockers.push("ENGINE4_V8_STALE"); out.healthWarnings.push("ENGINE4_V8_STALE_WHILE_LIVE");
    }
    // NEXT: independent completed 5m bar evidence is mandatory. Do not
    // change v7's already-live gate until its separate migration.
    if (v7?.engine3Source === "next") {
      const t = num(evaluationTimeMs);
      const visitStart = Date.parse(v8.visitStartedAt ?? "");
      const one = v8.bar1 ?? {};
      const two = v8.bar2 ?? {};
      const a = num(one.startMs), b = num(two.startMs);
      const ac = num(one.closeTimeMs), bc = num(two.closeTimeMs);
      const confirmedAt = num(v8.confirmedAtBarCloseMs);
      const evidenceOk = t !== null && Number.isFinite(visitStart) &&
        a !== null && b !== null && ac !== null && bc !== null &&
        confirmedAt !== null && a !== b && b > a &&
        ac === a + 300000 && bc === b + 300000 &&
        b >= ac && ac > visitStart && bc <= t &&
        confirmedAt === bc && one.side === v8.side &&
        two.side === v8.side && ["BUYERS","SELLERS"].includes(v8.side) &&
        v8.state === `${v8.side}_CONFIRMED`; // v8 public verdict uses side-qualified state
      if (!evidenceOk) out.blockers.push("ENGINE4_V8_COMPLETED_BAR_EVIDENCE_INVALID");
    }
    const v7Visit = v7?.visit?.visitId ?? null;
    if (!v8.visitId || !v7Visit || String(v8.visitId) !== String(v7Visit)) out.blockers.push("ENGINE4_V8_VISIT_NOT_V7_VISIT");
    const v7Side = v7?.direction === "LONG" ? "BUYERS" : v7?.direction === "SHORT" ? "SELLERS" : null;
    const opposite = v7Side && (v8.side === "BUYERS" || v8.side === "SELLERS") && v8.side !== v7Side;
    if (opposite) out.blockers.push("ENGINE4_V8_OPPOSITE_CONFIRMED");
    const early = config.engine4EarlyGoAplusplus === true && v7?.grade === "A++" && v7Side && v8.early?.side === v7Side && !opposite
      && (config.engine4EarlyGoRequiresWaveEnd === false || v8.early?.fitsWaveEnd === true);
    out.mode = v8.side === "BUYERS" || v8.side === "SELLERS" ? "CONFIRMED" : early ? "EARLY_APLUSPLUS" : null;
    if (!out.mode) out.blockers.push("ENGINE4_V8_NOT_CONFIRMED");
    out.read = v8.read ?? null;
    const sideUsed = out.mode === "CONFIRMED" ? v8.side : out.mode === "EARLY_APLUSPLUS" ? v8.early.side : null;
    out.direction = sideUsed === "BUYERS" ? "LONG" : sideUsed === "SELLERS" ? "SHORT" : null;
    out.confirmed = out.blockers.length === 0;
    return out;
  } catch (e) {
    out.confirmed = false;
    out.blockers.push("ENGINE4_V8_CONFIRM_ERROR");
    out.healthWarnings.push("ENGINE4_V8_CONFIRM_ERROR");
    return out;
  }
}

// [E3 V7 LIVE WARNING] rate limiter: at most one line per interval (a clock that
// goes backwards logs again). Logging never throws.
export const ENGINE3_V7_LIVE_LOG_PREFIX = "[E3 V7 LIVE WARNING]";
let lastWarnLoggedAtMs = null;
export function resetEngine3V7LiveLogLimiter() { lastWarnLoggedAtMs = null; }
export function logEngine3V7LiveWarnings(warnings, { logger = (l) => console.error(l), nowMs = Date.now(), config = ENGINE3_V7_LIVE_CONFIG } = {}) {
  try {
    if (!Array.isArray(warnings) || warnings.length === 0) return false;
    const t = Number.isFinite(nowMs) ? nowMs : Date.now();
    if (lastWarnLoggedAtMs !== null && t - lastWarnLoggedAtMs < config.warningLogIntervalMs && t >= lastWarnLoggedAtMs) return false;
    lastWarnLoggedAtMs = t;
    logger(`${ENGINE3_V7_LIVE_LOG_PREFIX} ${warnings.join(",")}`);
    return true;
  } catch {
    return false;
  }
}

const LANE = "minute";
const SYMBOL = "ES";
const STRATEGY = "intraday_scalp@10m";

const num = (x) => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const up = (x) => String(x ?? "").trim().toUpperCase();
const isDir = (d) => d === "LONG" || d === "SHORT";

/** ON only for an explicit yes/true/on/1. Anything else (missing, typo) = OFF. */
/**
 * The legacy eight-point target threshold is deleted only for a fully
 * activated, exact-schema Engine3 NEXT record. This is NOT a general target
 * or geometry waiver: E26B/E7/E9 still require official stop and destination.
 * OFF, shadow, partial switch and ordinary v7 keep the original threshold.
 */
export function engine3NextZoneToZoneActive({ env = process.env, confluence = null } = {}) {
  const enabled = (name) => ["YES","TRUE","ON","1"].includes(up(env?.[name]));
  return enabled("ENGINE3_NEXT_ENABLED") &&
    enabled("ENGINE3_NEXT_LIVE_ENABLED") &&
    engine3V7LiveEnabled(env) &&
    confluence?.context?.reaction?.engine3V7?.engine3Source === "next" &&
    confluence?.context?.reaction?.engine3V7?.nextSchema === "engine3.next.record.v1";
}

export function engine3V7LiveEnabled(env = process.env) {
  try {
    return ["YES", "TRUE", "ON", "1"].includes(up(env?.[ENGINE3_V7_LIVE_FLAG]));
  } catch {
    return false;
  }
}

function barStartSec(b) {
  const t = num(b?.time ?? b?.t ?? b?.tSec);
  if (t === null) return null;
  return t > 1e12 ? Math.floor(t / 1000) : t;
}

/**
 * Engine 4 confirmation for the v7 live path (owner rule §7.6).
 * Uses the Engine 4 v2 participation read (completed 5m bars, relVol = volume /
 * median of the prior 20 completed bars). The in-process v2 read must be there and
 * carry relVol; the same pure v2 read is then taken against v7's direction for the
 * newest completed bar and for the bar before it (bars after it are removed first,
 * so nothing from the future is used). One candle never confirms.
 */
export function evaluateEngine4V7LiveConfirm({
  engine4V2InProcess = null,
  bars5m = [],
  evaluationTimeMs = null,
  direction = null,
  zone = null,
  candidateId = null,
  zoneId = null,
  v7Call = null,
  config = ENGINE3_V7_LIVE_CONFIG,
} = {}) {
  const mode = ENGINE4_MODES.includes(config?.engine4Mode) ? config.engine4Mode : null;
  const out = {
    source: "engine4.v2.participation (completed 5m relVol)",
    mode,
    reactionBar: null,
    fastLaneUsed: false,
    direction: isDir(up(direction)) ? up(direction) : null,
    minRelVol: config.engine4MinRelVol,
    barsRequired: config.engine4BarsRequired,
    bars: [],
    confirmed: false,
    blockers: [],
  };
  try {
    const now = num(evaluationTimeMs);
    const dir = out.direction;
    if (!mode) { out.blockers.push("ENGINE4_MODE_UNKNOWN"); return out; }
    if (!dir) { out.blockers.push("ENGINE4_NO_V7_DIRECTION"); return out; }
    const inProc = engine4V2InProcess;
    const inProcRelVol = num(inProc?.evidence?.relVol);
    if (!inProc || inProc.available !== true || inProcRelVol === null) {
      out.blockers.push("ENGINE4_V2_RELVOL_UNAVAILABLE");
      return out;
    }
    if (now === null) { out.blockers.push("ENGINE4_NO_EVALUATION_TIME"); return out; }

    const zoneArg = zone && num(zone.low) !== null && num(zone.high) !== null ? { low: num(zone.low), high: num(zone.high) } : null;
    const read = (bars, evalMs) => buildEngine4V2Shadow({
      bars5m: bars, evaluationTimeMs: evalMs, direction: dir, zone: zoneArg, zoneEligible: zoneArg !== null,
      candidateId, zoneId, priorState: null,
    });
    const all = (Array.isArray(bars5m) ? bars5m : []).filter((b) => barStartSec(b) !== null);
    const latest = read(all, now);
    if (latest?.available !== true || num(latest?.evidence?.relVol) === null) {
      out.blockers.push("ENGINE4_V2_RELVOL_UNAVAILABLE");
      return out;
    }
    const latestStart = latest.evidence.completedBarTime;
    if (inProc?.evidence?.completedBarTime !== latestStart) {
      out.blockers.push("ENGINE4_V2_INPROCESS_BAR_MISMATCH");
      return out;
    }
    if (now - (latestStart + 300) * 1000 > config.engine4MaxBarAgeMs) {
      out.blockers.push("ENGINE4_V2_BARS_STALE");
      return out;
    }
    // Read the bar that is the newest completed one as of `endSec` (bars from
    // endSec on are removed first: no lookahead).
    const readEndingAt = (endSec) => {
      const r = read(all.filter((b) => barStartSec(b) < endSec), endSec * 1000);
      return r?.available === true && num(r?.evidence?.relVol) !== null && r.evidence.completedBarTime === endSec - 300 ? r : null;
    };
    const reads = [];
    if (mode === "LAST_TWO_COMPLETED_5M") {
      reads.push(latest);
      let cursor = latestStart;
      for (let k = 1; k < config.engine4BarsRequired; k++) {
        const r = readEndingAt(cursor);
        if (!r) break;
        reads.unshift(r);
        cursor = r.evidence.completedBarTime;
      }
      reads.reverse();
    } else {
      // Spec §6: reaction bar (frozen at the call) + the next completed 5m bar(s).
      const evMs = Date.parse(v7Call?.evidenceBarCloseAt ?? "");
      if (!Number.isFinite(evMs)) { out.blockers.push("ENGINE4_REACTION_BAR_UNKNOWN"); return out; }
      const evSec = Math.floor(evMs / 1000);
      out.reactionBar = { barStart: new Date((evSec - 300) * 1000).toISOString(), evidenceTf: v7Call?.evidenceTf ?? null };
      for (let k = 0; k < config.engine4BarsRequired; k++) {
        const endSec = evSec + k * 300;
        if (endSec * 1000 > now) break; // not completed yet
        const r = readEndingAt(endSec);
        if (!r) break;
        reads.push(r);
      }
      reads.reverse(); // newest first, like the default mode
      if (reads.length < config.engine4BarsRequired && (evSec + (config.engine4BarsRequired - 1) * 300) * 1000 > now) out.blockers.push("ENGINE4_NEXT_BAR_NOT_COMPLETED");
    }
    out.bars = reads.map((r) => ({
      barStart: new Date(r.evidence.completedBarTime * 1000).toISOString(),
      relVol: r.evidence.relVol,
      barDirection: r.evidence.barDirection,
      progressPoints: r.evidence.progressPoints,
      participationState: r.participationState,
      withV7Direction: r.participationState === "SUPPORTIVE",
      relVolOk: r.evidence.relVol >= config.engine4MinRelVol,
    }));
    if (reads.length < config.engine4BarsRequired) out.blockers.push("ENGINE4_NOT_ENOUGH_CONSECUTIVE_COMPLETED_BARS");
    if (out.bars.some((b) => !b.relVolOk)) out.blockers.push("ENGINE4_RELVOL_BELOW_1_0");
    if (out.bars.some((b) => !b.withV7Direction)) out.blockers.push("ENGINE4_BAR_NOT_WITH_V7_DIRECTION");
    // INTERIM adverse veto (Sentinel #515 drop 3; pending the owner's OK): every completed 5m bar from the
    // one that CONTAINS v7's call-evidence close (it completes after the call; Sentinel #518 finding 1: never
    // the bar before it when 1m evidence is not on a 5m boundary), read against v7's own direction. Unknown call evidence or
    // a missing bar in the window = not verified = blocked, with a health warning (finding 2).
    if (config.engine4AdverseVetoInterim !== false) {
      out.adverse = { interim: true, scannedBars: 0, expectedBars: 0, missingBars: 0, adverseBars: [] };
      const evMs = Date.parse(v7Call?.evidenceBarCloseAt ?? "");
      if (!Number.isFinite(evMs)) out.blockers.push("ENGINE4_ADVERSE_SCAN_NO_CALL_EVIDENCE");
      else {
        const lastEnd = latestStart + 300, maxN = config.engine4AdverseMaxBars ?? 24;
        const firstEnd = Math.ceil(evMs / 1000 / 300) * 300; // end of the 5m bar containing the evidence close
        out.adverse.firstBarStart = new Date((firstEnd - 300) * 1000).toISOString();
        let endSec = Math.max(firstEnd, lastEnd - (maxN - 1) * 300);
        out.adverse.truncated = endSec > firstEnd;
        for (; endSec <= lastEnd; endSec += 300) {
          out.adverse.expectedBars += 1;
          const r = endSec === lastEnd ? latest : readEndingAt(endSec);
          if (!r) { out.adverse.missingBars += 1; continue; }
          out.adverse.scannedBars += 1;
          if (r.participationState === "ADVERSE") out.adverse.adverseBars.push({ barStart: new Date(r.evidence.completedBarTime * 1000).toISOString(), relVol: r.evidence.relVol });
        }
        if (out.adverse.adverseBars.length) out.blockers.push("ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM");
        if (out.adverse.missingBars) {
          out.blockers.push("ENGINE4_ADVERSE_SCAN_INCOMPLETE");
          out.healthWarnings = [...(out.healthWarnings ?? []), "ENGINE4_ADVERSE_SCAN_INCOMPLETE"];
        }
      }
    }
    out.confirmed = out.blockers.length === 0;
    return out;
  } catch (e) {
    out.confirmed = false;
    out.blockers.push("ENGINE4_V7_LIVE_CONFIRM_ERROR");
    out.error = String(e?.message ?? e).slice(0, 200);
    return out;
  }
}

/**
 * The v7 live gate (owner rule §7.7). Pure; never throws.
 * Published at confluence.context.reaction.engine3V7LiveGate (flag ON only).
 */
export function evaluateEngine3V7LiveGate({
  v7 = null,
  engine4Confirm = null,
  engine26LocationCandidate = null,
  evaluationTimeMs = null,
  config = ENGINE3_V7_LIVE_CONFIG,
} = {}) {
  const gate = {
    version: ENGINE3_V7_LIVE_GATE_VERSION,
    engine3Source: "v7",
    approved: false,
    direction: null,
    grade: null,
    entryOk: null,
    heldCycles: null,
    priceInZoneOrBand: null,
    zoneId: null,
    candidateId: null,
    callCandidateId: null,
    zone: null,
    v7Reason: null,
    engine4: engine4Confirm ?? null,
    blockers: [],
    healthWarnings: [],
  };
  try {
    const now = num(evaluationTimeMs);
    if (!v7 || typeof v7 !== "object") {
      gate.blockers.push("ENGINE3_V7_MISSING");
      gate.healthWarnings.push("ENGINE3_V7_MISSING_WHILE_LIVE");
      return gate;
    }
    // Engine 3 next (§0c) qualifies using completed candles, not the removed
    // v7 two-evaluation hold. Require its exact versioned adapter identity;
    // unknown/malformed next records fail closed rather than impersonating v7.
    const nextRequested = v7.engine3Source === "next";
    const nextSource = nextRequested && v7.nextSchema === "engine3.next.record.v1";
    if (nextRequested && !nextSource) gate.blockers.push("ENGINE3_NEXT_SCHEMA_INVALID");
    if (nextSource) gate.engine3Source = "next";
    const dir = up(v7.direction);
    gate.direction = dir || null;
    gate.grade = v7.grade ?? null;
    gate.entryOk = v7.entryOk ?? null;
    gate.heldCycles = num(v7.heldCycles);
    gate.priceInZoneOrBand = v7.location?.priceInZoneOrBand ?? null;
    gate.zoneId = v7.location?.zoneId ?? null;
    gate.candidateId = v7.location?.candidateId ?? null;
    gate.zone = v7.location?.zone ?? null;
    gate.v7Reason = typeof v7.reason === "string" ? v7.reason : null;

    if (v7.ok !== true || v7.error) {
      gate.blockers.push("ENGINE3_V7_ERROR");
      gate.healthWarnings.push("ENGINE3_V7_ERROR_WHILE_LIVE");
    }
    if (v7.health?.ok !== true) {
      gate.blockers.push("ENGINE3_V7_UNHEALTHY");
      gate.healthWarnings.push("ENGINE3_V7_UNHEALTHY_WHILE_LIVE");
    }
    const warnings = Array.isArray(v7.warnings) ? v7.warnings : [];
    if (warnings.includes("NO_AS_OF_PRICE") || num(v7.location?.price) === null) {
      gate.blockers.push("ENGINE3_V7_NO_AS_OF_PRICE");
      gate.healthWarnings.push("ENGINE3_V7_NO_AS_OF_PRICE");
    }
    // Dec 3 2026 feed incident: v7 replaced a snapshot price that disagreed with the 1m bars.
    // Engine 26's candidate/alarm was built from that price, so never approve on it.
    if (warnings.includes("PRICE_FEED_MISMATCH") || v7.location?.priceFeedMismatch) {
      gate.blockers.push("ENGINE3_V7_PRICE_FEED_MISMATCH");
      gate.healthWarnings.push("ENGINE3_V7_PRICE_FEED_MISMATCH");
    }
    // No fresh 1m bar: v7 could not check the snapshot price at all. Never approve on an unchecked price.
    if (Array.isArray(v7.priceNotes) && v7.priceNotes.includes("PRICE_FEED_UNCHECKED")) {
      gate.blockers.push("ENGINE3_V7_PRICE_FEED_UNCHECKED");
      gate.healthWarnings.push("ENGINE3_V7_PRICE_FEED_UNCHECKED");
    }
    const evalMs = Date.parse(v7.evaluatedAt ?? "");
    if (now === null || !Number.isFinite(evalMs) || now - evalMs > config.v7MaxAgeMs || evalMs > now + 1000) {
      gate.blockers.push("ENGINE3_V7_STALE");
      gate.healthWarnings.push("ENGINE3_V7_STALE_WHILE_LIVE");
    }
    if (!isDir(dir)) gate.blockers.push("ENGINE3_V7_NO_DIRECTION");
    if (v7.entryOk !== "yes") gate.blockers.push("ENGINE3_V7_ENTRY_NOT_OK");
    // Owner Dec 10 §0c: NEXT's GO is determined by completed 10m/5m
    // evidence (or approved EMA10 ride). No second v7 hold-cycle wait.
    // Preserve the existing v7 predicate byte-for-byte for v7 records.
    if (!nextSource && !(gate.heldCycles !== null && gate.heldCycles >= config.minHeldCycles)) gate.blockers.push("ENGINE3_V7_HELD_LESS_THAN_2_CYCLES");
    if (gate.priceInZoneOrBand !== true) gate.blockers.push("ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND");

    const e26Zone = engine26LocationCandidate?.zoneId ?? null;
    if (!e26Zone || !gate.zoneId || String(e26Zone) !== String(gate.zoneId)) gate.blockers.push("ENGINE3_V7_ZONE_NOT_ENGINE26_ZONE");
    // The call must have been made under the current Engine 26 candidate (frozen at
    // the call in v7's record). A call carried over from an earlier candidate at the
    // same zone, or with no recorded candidate, never approves.
    const e26Cand = engine26LocationCandidate?.candidateId ?? null;
    gate.callCandidateId = v7.call?.candidateId ?? null;
    if (!e26Cand || !gate.candidateId || String(e26Cand) !== String(gate.candidateId)) gate.blockers.push("ENGINE3_V7_CANDIDATE_NOT_ENGINE26_CANDIDATE");
    if (!gate.callCandidateId || String(gate.callCandidateId) !== String(e26Cand)) gate.blockers.push("ENGINE3_V7_CALL_MADE_UNDER_OTHER_CANDIDATE");

    // Sentinel #515 drop 1: Engine 26 must still authorize Engine 3 for this trip (active
    // candidate, authorizeEngine3Evaluation, not terminal), as v7 publishes it.
    if (v7.location?.engine26Authorized !== true) gate.blockers.push("ENGINE26_NOT_AUTHORIZING_ENGINE3");
    // Sentinel #515 drop 2: the Engine 26 candidate itself must be a Strategy 1 v2 identity.
    const c26 = engine26LocationCandidate ?? {};
    if (c26.setupClass !== config.requiredSetupClass) gate.blockers.push("SETUP_CLASS_MISMATCH");
    if (c26.identitySetupKey !== config.requiredSetupClass) gate.blockers.push("IDENTITY_SETUP_KEY_MISMATCH");
    if (!String(c26.candidateIdentityVersion ?? "").startsWith(config.requiredIdentityVersionPrefix)) gate.blockers.push("CANDIDATE_IDENTITY_VERSION_INCOMPATIBLE");
    for (const code of ["ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM", "ENGINE4_ADVERSE_SCAN_NO_CALL_EVIDENCE", "ENGINE4_ADVERSE_SCAN_INCOMPLETE"]) {
      if (Array.isArray(engine4Confirm?.blockers) && engine4Confirm.blockers.includes(code)) gate.blockers.push(code);
    }
    // Engine 4 v8 reasons are shown in the gate so the owner sees why volume did not confirm.
    if (Array.isArray(engine4Confirm?.blockers)) for (const code of engine4Confirm.blockers) if (String(code).startsWith("ENGINE4_V8_")) gate.blockers.push(code);
    if (Array.isArray(engine4Confirm?.healthWarnings)) gate.healthWarnings.push(...engine4Confirm.healthWarnings);
    if (!engine4Confirm || engine4Confirm.confirmed !== true) {
      gate.blockers.push("ENGINE4_V7_LIVE_NOT_CONFIRMED");
    } else if (engine4Confirm.direction !== dir) {
      gate.blockers.push("ENGINE4_DIRECTION_NOT_V7_DIRECTION");
    }
    gate.approved = gate.blockers.length === 0;
    return gate;
  } catch (e) {
    gate.approved = false;
    gate.blockers.push("ENGINE3_V7_LIVE_GATE_ERROR");
    gate.healthWarnings.push("ENGINE3_V7_LIVE_GATE_ERROR");
    gate.error = String(e?.message ?? e).slice(0, 200);
    return gate;
  }
}

/**
 * Engine 6 PAPER permission while the flag is ON. Takes the permission Engine 6
 * built (v5 path) and replaces its decision with the v7 gate. The v5 decision is
 * kept only as a diagnostic. Non-Engine-3/4 checks that stay: ES minute lane with
 * Engine 6 as fast-lane authority, an Engine 26 candidate with ids, not invalidated,
 * target >= 8 points. Never throws; any problem = stand down.
 */
export function applyEngine3V7LivePermission({ basePaper = null, gate = null, engine26LocationCandidate = null } = {}) {
  const base = basePaper && typeof basePaper === "object" ? basePaper : {};
  try {
    const g = gate && typeof gate === "object" ? gate : null;
    const blockers = [];
    const warnings = [];
    if (!g) { blockers.push("ENGINE3_V7_LIVE_GATE_MISSING"); warnings.push("ENGINE3_V7_LIVE_GATE_MISSING"); }
    else {
      blockers.push(...(Array.isArray(g.blockers) ? g.blockers : []));
      warnings.push(...(Array.isArray(g.healthWarnings) ? g.healthWarnings : []));
    }
    const laneOk = (!base.laneId || base.laneId === LANE) && up(base.symbol) === SYMBOL && base.strategyId === STRATEGY && base.engine15FastLaneExcluded === true;
    if (!laneOk) blockers.push("ENGINE6_NOT_STRATEGY1_FAST_LANE");
    const cand = engine26LocationCandidate;
    if (!cand?.candidateId || !cand?.zoneId) blockers.push("ENGINE26A_CANDIDATE_MISSING");
    const inv = base.strategy1Phase4Contract?.invalidation ?? {};
    if (inv.candidateInvalidated === true) blockers.push("CANDIDATE_INVALIDATED");
    if (inv.locationInvalidated === true) blockers.push("LOCATION_INVALIDATED");
    if (g?.engine3Source === "next") {
      // Retire old-v5 reaction/participation judgments, NOT safety denials.
      // The named, hard sources are checked again after the final Engine6
      // permission lock and by Engine8's own execution interlocks.
      const safe = base.strategy1Phase4Contract?.invalidation;
      if (!safe || safe.candidateInvalidated !== false || safe.locationInvalidated !== false)
        blockers.push("ENGINE6_NEXT_INVALIDATION_TRUTH_UNAVAILABLE");
      if (cand?.candidateInvalidated === true || cand?.locationInvalidated === true ||
          cand?.terminal === true || cand?.active === false)
        blockers.push("ENGINE26_CANDIDATE_TERMINAL_OR_INVALID");
      const isHard = (s) => [
        "COUNT_UNCERTAIN", "CANDIDATE_INVALIDATED", "LOCATION_INVALIDATED",
        "ENGINE8_KILL_SWITCH_ACTIVE", "ENGINE8_PAPER_OPERATOR_DISABLED",
        "ENGINE8_PAPER_ONLY_NOT_SET", "ENGINE6_NEXT_INVALIDATION_TRUTH_UNAVAILABLE",
      ].includes(s) || /^(?:ENGINE26.*(?:INVALID|TERMINAL|STALE|EXPIRED)|(?:ENGINE6|ENGINE7|ENGINE8).*?(?:RISK_LIMIT|KILL_SWITCH|OPERATOR_DISABLED))/.test(s);
      for (const reason of Array.isArray(base.blockers) ? base.blockers : [])
        if (typeof reason === "string" && isHard(reason)) blockers.push(reason);
      // Prior count-gate denial must never be cleared by the v7-shaped adapter.
      if (base.countGate?.status && base.countGate.status !== "OK")
        blockers.push("COUNT_UNCERTAIN");
    }
    const targetPoints = num(base.targetPoints);
    // Owner Dec 10 19:39 AZ: NEXT is zone-to-zone; the legacy 8-point
    // minimum is not an entry qualification. Do not relax v7's old rule.
    // Entry/stop/target validity remains with E26B/E7/E9/E8.
    if (g?.engine3Source !== "next" && (targetPoints === null || targetPoints < 8))
      blockers.push("PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL");

    const uniq = (a) => [...new Set(a.filter(Boolean))];
    const finalBlockers = uniq(blockers);
    const approved = g?.approved === true && finalBlockers.length === 0;
    const dir = approved ? g.direction : "NONE";
    const decision = approved ? "FAST_INTRADAY_PAPER_ALLOW" : "PAPER_STAND_DOWN";

    return {
      ...base,
      decision,
      allowed: approved,
      paperAllowed: approved,
      planningAllowed: approved,
      ticketAllowed: false,
      permissionState: approved ? "FAST_INTRADAY_PAPER_ALLOW" : "ENGINE3_V7_LIVE_STAND_DOWN",
      intradayPaperLane: approved,
      fastIntradayPaperAllow: approved,
      standardPaperAllow: false,
      direction: dir,
      watchBiasDirection: null,
      structuralWatchDirection: null,
      shortResearchWatchDirection: null,
      shortResearchWatch: false,
      structuralWatchOnly: false,
      fastWatch: false,
      shortResearchOnly: false,
      paperShortAllowed: approved && dir === "SHORT",
      paperLongAllowed: approved && dir === "LONG",
      grade: approved ? g.grade : base.grade,
      candidateId: cand?.candidateId ?? null,
      zoneId: cand?.zoneId ?? null,
      // Safety: unchanged, always paper only.
      realExecutionAllowed: false,
      executable: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
      engine3Source: g?.engine3Source === "next" ? "next" : "v7",
      engine3V7Live: {
        version: ENGINE3_V7_LIVE_GATE_VERSION,
        flag: ENGINE3_V7_LIVE_FLAG,
        approved,
        direction: g?.direction ?? null,
        grade: g?.grade ?? null,
        entryOk: g?.entryOk ?? null,
        heldCycles: g?.heldCycles ?? null,
        priceInZoneOrBand: g?.priceInZoneOrBand ?? null,
        zoneId: g?.zoneId ?? null,
        callCandidateId: g?.callCandidateId ?? null,
        zone: g?.zone ?? null,
        v7Reason: g?.v7Reason ?? null,
        engine4: g?.engine4 ?? null,
        healthWarnings: uniq(warnings),
        engine3V5Diagnostic: {
          decision: base.decision ?? null,
          allowed: base.allowed === true,
          direction: base.direction ?? null,
          authority: "DIAGNOSTIC_ONLY_WHILE_V7_LIVE",
        },
      },
      blockers: finalBlockers,
      warnings: uniq(warnings),
      reasonCodes: uniq([
        "ENGINE3_V7_LIVE_ENABLED",
        g?.engine3Source === "next" ? "ENGINE3_SOURCE_NEXT" : "ENGINE3_SOURCE_V7",
        "ENGINE4_FAST_LANE_NOT_USED_FOR_APPROVAL",
        "ENGINE3_V5_DIAGNOSTIC_ONLY",
        approved ? "FAST_INTRADAY_PAPER_ALLOW" : "ENGINE3_V7_LIVE_STAND_DOWN",
        approved ? "ENGINE3_V7_ENGINE4_RELVOL_2_BARS_CONFIRMED" : null,
        "PAPER_ONLY_NO_REAL_EXECUTION",
        "REQUIRES_ENGINE8_PAPER",
        "REQUIRES_ENGINE10_JOURNAL",
      ]),
    };
  } catch (e) {
    let kept = {};
    try { kept = { ...base }; } catch { kept = {}; }
    return {
      ...kept,
      decision: "PAPER_STAND_DOWN", allowed: false, paperAllowed: false, planningAllowed: false, ticketAllowed: false,
      permissionState: "ENGINE3_V7_LIVE_STAND_DOWN", intradayPaperLane: false, fastIntradayPaperAllow: false, standardPaperAllow: false,
      direction: "NONE", paperShortAllowed: false, paperLongAllowed: false,
      realExecutionAllowed: false, executable: false, brokerExecutionAllowed: false, schwabExecutionAllowed: false,
      engine3Source: "v7",
      engine3V7Live: { version: ENGINE3_V7_LIVE_GATE_VERSION, approved: false, error: String(e?.message ?? e).slice(0, 200), healthWarnings: ["ENGINE3_V7_LIVE_PERMISSION_ERROR"] },
      blockers: ["ENGINE3_V7_LIVE_PERMISSION_ERROR"],
      warnings: ["ENGINE3_V7_LIVE_PERMISSION_ERROR"],
      reasonCodes: ["ENGINE3_V7_LIVE_ENABLED", "ENGINE3_V7_LIVE_STAND_DOWN"],
    };
  }
}

/**
 * One cycle of the live gate from the real snapshot shape: reads
 * confluence.context.reaction.engine3V7 and confluence.context.volume.engine4V2Shadow.
 * Never throws (an error returns a gate that does not approve).
 */
export function buildEngine3V7LiveGateForCycle({ confluence = null, bars5m = [], evaluationTimeMs = null, engine26LocationCandidate = null, config = ENGINE3_V7_LIVE_CONFIG } = {}) {
  try {
    const v7 = confluence?.context?.reaction?.engine3V7 ?? null;
    const engine4Confirm = config.engine4Source === "v8"
      ? engine4ConfirmFromV8({ v8: confluence?.context?.volume?.engine4V8 ?? null, v7, evaluationTimeMs, config })
      : evaluateEngine4V7LiveConfirm({
      engine4V2InProcess: confluence?.context?.volume?.engine4V2Shadow ?? null,
      bars5m,
      evaluationTimeMs,
      direction: v7?.direction ?? null,
      zone: v7?.location?.zone ?? null,
      candidateId: engine26LocationCandidate?.candidateId ?? null,
      zoneId: engine26LocationCandidate?.zoneId ?? null,
      v7Call: v7?.call ?? null,
      config,
    });
    return evaluateEngine3V7LiveGate({ v7, engine4Confirm, engine26LocationCandidate, evaluationTimeMs, config });
  } catch (e) {
    return { version: ENGINE3_V7_LIVE_GATE_VERSION, engine3Source: "v7", approved: false, blockers: ["ENGINE3_V7_LIVE_GATE_ERROR"],
      healthWarnings: ["ENGINE3_V7_LIVE_GATE_ERROR"], error: String(e?.message ?? e).slice(0, 200) };
  }
}

/**
 * Engine 6 hook. Flag OFF: returns `built` itself (same object, untouched).
 * Flag ON: the v7 live permission (fail closed when the gate is missing).
 */
export function selectEngine6PaperPermission({ env = process.env, built = null, confluence = null, engine26LocationCandidate = null } = {}) {
  const enabled = (name) => ["YES","TRUE","ON","1"].includes(up(env?.[name]));
  // Engine 6 v2 (owner Dec 18 2026, ENGINE6_V2_LIVE_ENABLED): the ONLY Strategy 1 permission while ON. It never
  // falls back to the v7 / NEXT gate or the old GO-limit permission wrap; its record missing = no approval.
  if (engine6V2Enabled(env)) {
    return engine6V2Permission({ env, built, record: confluence?.context?.reaction?.engine6V2 ?? null, engine26LocationCandidate,
      engine3V8: confluence?.context?.reaction?.engine3V8 ?? null });
  }
  // NEXT promotion is intentionally a three-switch handshake. Half-on states
  // must not silently fall back to the legacy v5/v7 permission.
  if (enabled("ENGINE3_NEXT_LIVE_ENABLED")) {
    if (!enabled("ENGINE3_NEXT_ENABLED") || !engine3V7LiveEnabled(env) ||
        confluence?.context?.reaction?.engine3V7?.engine3Source !== "next" ||
        confluence?.context?.reaction?.engine3V7LiveGate?.engine3Source !== "next") {
      return {
        ...(built && typeof built === "object" ? built : {}),
        decision:"PAPER_STAND_DOWN",allowed:false,paperAllowed:false,
        planningAllowed:false,ticketAllowed:false,fastIntradayPaperAllow:false,
        standardPaperAllow:false,paperLongAllowed:false,paperShortAllowed:false,
        intradayPaperLane:false,permissionState:"ENGINE3_NEXT_PROMOTION_NOT_READY",
        direction:"NONE",realExecutionAllowed:false,executable:false,
        brokerExecutionAllowed:false,schwabExecutionAllowed:false,
        blockers:["ENGINE3_NEXT_PROMOTION_NOT_READY"],
        reasonCodes:["ENGINE3_NEXT_PROMOTION_NOT_READY","NO_REAL_EXECUTION"],
      };
    }
  }
  // A stale NEXT adapter cannot stay authoritative across rollback. Once the
  // NEXT live flag is OFF, its payload cannot be interpreted as legacy v7.
  if (!enabled("ENGINE3_NEXT_LIVE_ENABLED") && engine3V7LiveEnabled(env) &&
      confluence?.context?.reaction?.engine3V7?.engine3Source === "next") {
    return {
      ...(built && typeof built === "object" ? built : {}),
      decision:"PAPER_STAND_DOWN",allowed:false,paperAllowed:false,
      planningAllowed:false,ticketAllowed:false,fastIntradayPaperAllow:false,
      standardPaperAllow:false,paperLongAllowed:false,paperShortAllowed:false,
      intradayPaperLane:false,permissionState:"ENGINE3_NEXT_STALE_AFTER_ROLLBACK",
      direction:"NONE",realExecutionAllowed:false,executable:false,
      brokerExecutionAllowed:false,schwabExecutionAllowed:false,
      blockers:["ENGINE3_NEXT_STALE_AFTER_ROLLBACK"],
      reasonCodes:["ENGINE3_NEXT_STALE_AFTER_ROLLBACK","NO_REAL_EXECUTION"],
    };
  }
  if (!engine3V7LiveEnabled(env)) return built;
  const live = applyEngine3V7LivePermission({
    basePaper: built,
    gate: confluence?.context?.reaction?.engine3V7LiveGate ?? null,
    engine26LocationCandidate,
  });
  // GO limit backup (owner Dec 8; ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF -> `live` unchanged, same object).
  // A RETEST_LIMIT_ALLOW from Engine 6's GO limit read may turn this stand-down into a PAPER allow with
  // entryType RETEST_LIMIT (Engine 8 then keeps a WORKING limit; never a market fill).
  return applyGoLimitToPermission({ env, permission: live, goLimit: confluence?.context?.reaction?.engine6GoLimit ?? null });
}
