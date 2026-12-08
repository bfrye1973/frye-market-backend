// Engine 6 COUNT_UNCERTAIN gate (Rule C1, owner Dec 7 2026; docs/engine22/WAVE_RULES.md §6a; issue #668).
//
// Flag: ENGINE6_COUNT_GATE_ENABLED (Render env var). Default OFF.
//   OFF -> nothing in this file runs; the Engine 6 permission object is returned as is (same reference).
//   ON  -> reads the Engine 22 count status (OK / KILLED / UNKNOWN) at ENGINE22_COUNT_GATE_STATUS_PATH.
//          Status exactly "OK" and fresh -> no change (same reference).
//          KILLED, UNKNOWN, missing, unrecognised, or stale -> no NEW trade in either direction
//          (scale-ins included: a scale-in is a new Engine 6 approval), reason COUNT_UNCERTAIN.
//          A WAIT / blocked input is returned unchanged: this gate never creates permission.
// Rollback: set ENGINE6_COUNT_GATE_ENABLED to anything else (or delete it). Read every cycle.
//
// Authority: only takes away a NEW Engine 6 PAPER approval. Open trades are never touched:
// stops, targets, breakeven and profit lock stay with Engines 8 / 9. No orders, no network.
// The only side effect is the skip log: one JSONL line per blocked approval episode, written
// outside the Replay tree so the 14-day Replay retention never deletes it. Never throws.

import fs from "node:fs";
import path from "node:path";

export const ENGINE6_COUNT_GATE_VERSION = "engine6.countUncertainGate.v1";
export const ENGINE6_COUNT_GATE_FLAG = "ENGINE6_COUNT_GATE_ENABLED";
export const COUNT_UNCERTAIN = "COUNT_UNCERTAIN";

// PROVISIONAL (Engine 22 Navigator sends the final path; change only this constant).
// The count-gate block is the parent object of the status field (".status" dropped).
export const ENGINE22_COUNT_GATE_STATUS_PATH = "engine22WaveStrategy.countGate.status";

// PRE_REGISTERED interim upper bound (Engine 6 Manager; owner / Engine 22 to confirm): Engine 22 count evidence
// (its newest closed 10m bar) older than this is UNKNOWN. Same value in RTH and overnight.
export const ENGINE22_COUNT_GATE_MAX_AGE_MS = 20 * 60 * 1000;

export const ENGINE6_COUNT_GATE_SKIP_SCHEMA = "engine6.countGateSkip.v1";
export const ENGINE6_COUNT_GATE_SKIP_LOG_DIR_ENV = "ENGINE6_COUNT_GATE_SKIP_LOG_DIR";
// Outside /var/data/replay/es (the only tree Engine 12 retention prunes). Never pruned here.
export const DEFAULT_ENGINE6_COUNT_GATE_SKIP_LOG_DIR = "/var/data/engine6/count-gate-skips";

export const ENGINE6_COUNT_GATE_CONFIG = Object.freeze({
  statusPath: ENGINE22_COUNT_GATE_STATUS_PATH, // PROVISIONAL (Navigator)
  maxAgeMs: ENGINE22_COUNT_GATE_MAX_AGE_MS,    // PRE_REGISTERED: 20 min, RTH and overnight
  futureSkewMs: 60 * 1000,      // PRE_REGISTERED: an as-of time more than 1 min in the future is not usable (no lookahead)
  requirePublishedAt: true,     // PRE_REGISTERED: OK without a usable publishedAtUtc = UNKNOWN (fail closed, §6a.2/§6a.5)
  maxSkipRecordsPerDay: 2000,   // PRE_REGISTERED: skip-log size cap (episodes per Arizona day)
  maxSkipLogBytesPerDay: 2 * 1024 * 1024, // PRE_REGISTERED: skip-log size cap (bytes per day file)
  okStatus: "OK",               // OWNER_LOCKED §6a: only OK lets an approval through
  knownStatuses: Object.freeze(["OK", "KILLED", "UNKNOWN"]),
});

const APPROVAL_FLAGS = Object.freeze([
  "allowed", "paperAllowed", "planningAllowed", "ticketAllowed", "intradayPaperLane",
  "fastIntradayPaperAllow", "standardPaperAllow", "paperLongAllowed", "paperShortAllowed",
]);

const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const num = (x) => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const up = (x) => String(x ?? "").trim().toUpperCase();
const uniq = (a) => [...new Set(a.filter(Boolean))];
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** ON only for an explicit yes/true/on/1. Anything else (missing, typo) = OFF. */
export function engine6CountGateEnabled(env = process.env) {
  try {
    return ["YES", "TRUE", "ON", "1"].includes(up(env?.[ENGINE6_COUNT_GATE_FLAG]));
  } catch {
    return false;
  }
}

function getPath(root, dotted) {
  let cur = root;
  for (const key of String(dotted).split(".")) {
    if (!isObj(cur) || !Object.hasOwn(cur, key)) return undefined;
    cur = cur[key];
  }
  return cur;
}

/** True when the Engine 6 permission approves anything new (any approval flag is true). */
export function engine6PermissionApproves(permission) {
  return isObj(permission) && APPROVAL_FLAGS.some((k) => permission[k] === true);
}

/**
 * Read the Engine 22 count status at decision time. Pure; never throws.
 * effectiveStatus is "OK" only for status exactly "OK" with a usable, fresh as-of time.
 */
export function readEngine22CountStatus({ engine22WaveStrategy = null, nowMs = null, config = ENGINE6_COUNT_GATE_CONFIG } = {}) {
  const out = {
    path: config.statusPath, rawStatus: null, effectiveStatus: "UNKNOWN", statusProblem: null,
    reason: null, degree: null, killLine: null, killTime: null,
    publishedAtUtc: null, dataAgeSec: null, lastClosed10mBarCloseUtc: null, statusSinceUtc: null,
    staleAfterSec: null, maxAgeSecUsed: null, ageSec: null, stale: false,
  };
  try {
    const root = { engine22WaveStrategy };
    const raw = getPath(root, config.statusPath);
    const parentPath = String(config.statusPath).split(".").slice(0, -1).join(".");
    const block = parentPath ? getPath(root, parentPath) : null;
    const g = isObj(block) ? block : {};
    // Display only. Top-level fields first, else the first KILLED degree in degreesChecked
    // (engine22.countGate.v1 shape), else the first degree checked.
    const degrees = Array.isArray(g.degreesChecked) ? g.degreesChecked.filter(isObj) : [];
    const d = degrees.find((x) => x.state === "KILLED") ?? null;
    const reasons = Array.isArray(g.reasons) ? g.reasons.filter((x) => typeof x === "string") : [];
    Object.assign(out, {
      rawStatus: raw === undefined ? null : raw,
      reason: g.reason ?? g.label ?? (reasons.length ? reasons.join(", ") : null),
      degree: g.degree ?? d?.degree ?? null,
      killLine: g.killLine ?? d?.killLine ?? null,
      killTime: g.killTime ?? g.killedAtUtc ?? d?.killedAtUtc ?? d?.killBarCloseUtc ?? null,
      publishedAtUtc: g.publishedAtUtc ?? null,
      dataAgeSec: g.dataAgeSec ?? null,
      lastClosed10mBarCloseUtc: g.lastClosed10mBarCloseUtc ?? null,
      statusSinceUtc: g.statusSinceUtc ?? null,
      staleAfterSec: g.staleAfterSec ?? null,
    });

    if (raw === undefined || raw === null || raw === "") {
      out.statusProblem = "STATUS_MISSING";
      return out;
    }
    if (typeof raw !== "string" || !config.knownStatuses.includes(raw)) {
      out.statusProblem = "STATUS_UNRECOGNIZED";
      return out;
    }

    // Freshness of the ORIGINAL evidence (Engine 6 Manager, #668 comment): the age of the newest
    // closed 10m bar Engine 22 used, not just the publish time (which may refresh every snapshot).
    //   evidence time = lastClosed10mBarCloseUtc when published, else publishedAtUtc - dataAgeSec.
    // Point in time: an as-of time after the decision is not usable (no lookahead). One max age
    // for RTH and overnight. Missing / unparseable / negative age = UNKNOWN (fail closed).
    // Reopen (Sunday / daily Globex reopen): the newest closed bar is from before the break, so
    // new trades stay blocked until the first post-open 10m bar closes and Engine 22 republishes.
    const now = num(nowMs);
    const publishedMs = typeof out.publishedAtUtc === "string" ? Date.parse(out.publishedAtUtc) : NaN;
    const barCloseMs = typeof out.lastClosed10mBarCloseUtc === "string" ? Date.parse(out.lastClosed10mBarCloseUtc) : NaN;
    const hasDataAge = out.dataAgeSec !== null && out.dataAgeSec !== undefined;
    const dataAge = hasDataAge ? num(out.dataAgeSec) : null;
    let staleProblem = null;
    let evidenceMs = NaN;
    if (now === null) staleProblem = "NO_EVALUATION_TIME";
    else if (!Number.isFinite(publishedMs)) staleProblem = config.requirePublishedAt ? "PUBLISHED_AT_MISSING" : null;
    else if (publishedMs > now + config.futureSkewMs) staleProblem = "PUBLISHED_AT_IN_FUTURE";
    else if (hasDataAge && (dataAge === null || dataAge < 0)) staleProblem = "DATA_AGE_INVALID";
    else if (out.lastClosed10mBarCloseUtc != null && !Number.isFinite(barCloseMs)) staleProblem = "EVIDENCE_TIME_INVALID";
    else if (Number.isFinite(barCloseMs)) evidenceMs = barCloseMs;
    else if (dataAge !== null) evidenceMs = publishedMs - dataAge * 1000;
    else staleProblem = "EVIDENCE_AGE_MISSING";
    if (!staleProblem && Number.isFinite(evidenceMs)) {
      if (evidenceMs > publishedMs + config.futureSkewMs || evidenceMs > now + config.futureSkewMs) staleProblem = "EVIDENCE_TIME_IN_FUTURE";
      else {
        // Engine 22's own staleAfterSec when published (never looser than the 20-min bound).
        const e22 = num(out.staleAfterSec);
        const maxAgeMs = e22 !== null && e22 > 0 ? Math.min(e22 * 1000, config.maxAgeMs) : config.maxAgeMs;
        out.maxAgeSecUsed = Math.round(maxAgeMs / 1000);
        const ageMs = Math.max(0, now - evidenceMs);
        out.ageSec = Math.round(ageMs / 1000);
        if (ageMs > maxAgeMs) staleProblem = "STALE";
      }
    }
    out.stale = staleProblem !== null;

    if (raw === config.okStatus) {
      if (staleProblem) { out.statusProblem = staleProblem; return out; }
      out.effectiveStatus = "OK";
      return out;
    }
    out.effectiveStatus = raw; // KILLED or UNKNOWN: blocks whatever the age
    out.statusProblem = staleProblem;
    return out;
  } catch {
    out.effectiveStatus = "UNKNOWN";
    out.statusProblem = "STATUS_READ_ERROR";
    return out;
  }
}

/**
 * The gate decision. Pure; never throws. Returns { permission, blocked, status, skipRecord }.
 * OK, or nothing approved -> the SAME permission object (byte-identical).
 */
export function applyEngine6CountGate(args = {}) {
  const { permission } = args; // as given: a missing input comes back unchanged
  const {
    engine22WaveStrategy = null, nowMs = null, price = null,
    engine26LocationCandidate = null, config = ENGINE6_COUNT_GATE_CONFIG,
  } = args;
  const status = readEngine22CountStatus({ engine22WaveStrategy, nowMs, config });
  try {
    if (status.effectiveStatus === "OK" || !engine6PermissionApproves(permission)) {
      return { permission, blocked: false, status, skipRecord: null };
    }
    const base = permission;
    const dirIn = up(base.direction);
    const wouldHaveDirection = dirIn === "LONG" || dirIn === "SHORT" ? dirIn : null;
    const candidateId = base.candidateId ?? engine26LocationCandidate?.candidateId ?? null;
    const zoneId = base.zoneId ?? engine26LocationCandidate?.zoneId ?? null;
    const countGate = {
      version: ENGINE6_COUNT_GATE_VERSION,
      flag: ENGINE6_COUNT_GATE_FLAG,
      reasonCode: COUNT_UNCERTAIN,
      statusPath: status.path,
      status: status.effectiveStatus,
      rawStatus: status.rawStatus,
      statusProblem: status.statusProblem,
      reason: status.reason,
      degree: status.degree,
      killLine: status.killLine,
      killTime: status.killTime,
      publishedAtUtc: status.publishedAtUtc,
      dataAgeSec: status.dataAgeSec,
      lastClosed10mBarCloseUtc: status.lastClosed10mBarCloseUtc,
      statusSinceUtc: status.statusSinceUtc,
      ageSec: status.ageSec,
      evaluatedAtUtc: iso(num(nowMs)),
      wouldHaveAllowed: true,
      wouldHaveDirection,
      wouldHaveDecision: base.decision ?? null,
    };
    const blocked = {
      ...base,
      decision: "PAPER_STAND_DOWN",
      allowed: false,
      paperAllowed: false,
      planningAllowed: false,
      ticketAllowed: false,
      permissionState: "COUNT_UNCERTAIN_STAND_DOWN",
      intradayPaperLane: false,
      fastIntradayPaperAllow: false,
      standardPaperAllow: false,
      direction: "NONE",
      paperLongAllowed: false,
      paperShortAllowed: false,
      reason: COUNT_UNCERTAIN,
      // Safety: unchanged, always paper only.
      realExecutionAllowed: false,
      executable: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
      countGate,
      blockers: uniq([...(Array.isArray(base.blockers) ? base.blockers : []), COUNT_UNCERTAIN]),
      reasonCodes: uniq([
        ...(Array.isArray(base.reasonCodes) ? base.reasonCodes : []),
        COUNT_UNCERTAIN,
        `ENGINE22_COUNT_${status.effectiveStatus}`,
        status.statusProblem ? `ENGINE22_COUNT_${status.statusProblem}` : null,
        "NO_NEW_TRADES_RECOUNT_NEEDED",
      ]),
    };
    const skipRecord = {
      schema: ENGINE6_COUNT_GATE_SKIP_SCHEMA,
      gateVersion: ENGINE6_COUNT_GATE_VERSION,
      evaluatedAtUtc: countGate.evaluatedAtUtc,
      direction: wouldHaveDirection,
      price: num(price),
      candidateId,
      zoneId,
      setupClass: base.setupClass ?? null,
      grade: base.grade ?? null,
      targetPoints: num(base.targetPoints),
      decision: base.decision ?? null,
      stage: args.stage ?? "ENGINE6_SELECTION",
      // Episode = direction + canonical candidate + zone + Engine 22 status revision (statusSinceUtc).
      episodeKey: `${wouldHaveDirection ?? "NONE"}|${candidateId ?? "-"}|${zoneId ?? "-"}|${status.statusSinceUtc ?? "-"}`,
      engine22: {
        statusPath: status.path, status: status.effectiveStatus, rawStatus: status.rawStatus,
        statusProblem: status.statusProblem, reason: status.reason, degree: status.degree,
        killLine: status.killLine, killTime: status.killTime, publishedAtUtc: status.publishedAtUtc,
        dataAgeSec: status.dataAgeSec, lastClosed10mBarCloseUtc: status.lastClosed10mBarCloseUtc,
        statusSinceUtc: status.statusSinceUtc, ageSec: status.ageSec,
      },
    };
    return { permission: blocked, blocked: true, status, skipRecord };
  } catch {
    // Fail closed on an approval we could not evaluate: a minimal stand-down copy.
    if (!engine6PermissionApproves(permission)) return { permission, blocked: false, status, skipRecord: null };
    const off = Object.fromEntries(APPROVAL_FLAGS.map((k) => [k, false]));
    return {
      permission: { ...permission, ...off, decision: "PAPER_STAND_DOWN", direction: "NONE", reason: COUNT_UNCERTAIN,
        executable: false, realExecutionAllowed: false, brokerExecutionAllowed: false, schwabExecutionAllowed: false },
      blocked: true, status, skipRecord: null,
    };
  }
}

// ---------------------------------------------------------------- skip log

/** America/Phoenix calendar date of an ISO time (the trading-day file name). */
export function countGateSkipDate(isoTime) {
  const t = new Date(isoTime ?? "");
  if (Number.isNaN(t.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix", year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
}

export function countGateSkipLogDir(env = process.env) {
  const v = String(env?.[ENGINE6_COUNT_GATE_SKIP_LOG_DIR_ENV] ?? "").trim();
  return v || DEFAULT_ENGINE6_COUNT_GATE_SKIP_LOG_DIR;
}

export function appendCountGateSkip(record, { dir = countGateSkipLogDir() } = {}) {
  if (record?.schema !== ENGINE6_COUNT_GATE_SKIP_SCHEMA) throw new Error("INVALID_COUNT_GATE_SKIP_RECORD");
  const date = countGateSkipDate(record.evaluatedAtUtc);
  if (!date) throw new Error("INVALID_COUNT_GATE_SKIP_TIME");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${date}.jsonl`);
  fs.appendFileSync(file, JSON.stringify({ ...record, recordedAtUtc: new Date().toISOString() }) + "\n", { encoding: "utf8", flag: "a" });
  return { date, file };
}

export function readCountGateSkips(date, { dir = countGateSkipLogDir() } = {}) {
  const file = path.join(dir, `${date}.jsonl`);
  if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r?.schema === ENGINE6_COUNT_GATE_SKIP_SCHEMA) out.push(r); } catch { /* partial line */ }
  }
  return out;
}

// One record per approval episode, per Arizona trading day. Episode key = direction + canonical
// candidate + zone + Engine 22 status revision (statusSinceUtc). The snapshot runs Engine 6 twice
// per cycle and every cycle repeats a blocked approval, and each snapshot run can be a fresh
// process, so the set of keys already written today is read back from the day file (bounded by
// the cap below). The #669 with/without-gate report also dedupes by episodeKey.
// Size cap: at most maxSkipRecordsPerDay lines and maxSkipLogBytesPerDay per day file; past the
// cap nothing more is written that day (one console line); the block itself is unchanged.
const dayKeys = new Map(); // `${dir}|${date}` -> { keys: Set(episodeKey), capLogged }
export function resetCountGateEpisodeState() { dayKeys.clear(); }

function dayState(dir, date) {
  const k = `${dir}|${date}`;
  if (!dayKeys.has(k)) {
    if (dayKeys.size > 4) dayKeys.clear(); // only today (and a day boundary) matter
    let keys = new Set();
    try { keys = new Set(readCountGateSkips(date, { dir }).map((r) => r.episodeKey).filter(Boolean)); } catch { /* empty */ }
    dayKeys.set(k, { keys, capLogged: false });
  }
  return dayKeys.get(k);
}

function dayFileBytes(dir, date) {
  try { return fs.statSync(path.join(dir, `${date}.jsonl`)).size; } catch { return 0; }
}

/**
 * Record a blocked approval if it starts a new episode. Never throws.
 * Returns { written, reason }.
 */
export function recordCountGateSkip(result, {
  nowMs = Date.now(), dir = countGateSkipLogDir(), writer = appendCountGateSkip,
  logger = (l) => console.warn(l), config = ENGINE6_COUNT_GATE_CONFIG,
} = {}) {
  try {
    if (!result?.blocked) return { written: false, reason: "NOT_BLOCKED" };
    const rec = result.skipRecord;
    if (!rec) return { written: false, reason: "NO_RECORD" };
    const date = countGateSkipDate(rec.evaluatedAtUtc ?? iso(nowMs));
    if (!date) return { written: false, reason: "NO_DATE" };
    const st = dayState(dir, date);
    if (st.keys.has(rec.episodeKey)) return { written: false, reason: "SAME_EPISODE" };
    if (st.keys.size >= config.maxSkipRecordsPerDay || dayFileBytes(dir, date) >= config.maxSkipLogBytesPerDay) {
      if (!st.capLogged) {
        st.capLogged = true;
        try { logger(`[E6 COUNT GATE] skip log day cap reached (${date}); further skips not written today`); } catch { /* never throws */ }
      }
      return { written: false, reason: "DAY_CAP" };
    }
    st.keys.add(rec.episodeKey);
    writer(rec, { dir });
    try {
      logger(`[E6 COUNT GATE] ${COUNT_UNCERTAIN} blocked new ${rec.direction ?? "NONE"} (Engine 22 ${rec.engine22.status}${rec.engine22.statusProblem ? ` ${rec.engine22.statusProblem}` : ""})`);
    } catch { /* logging never throws */ }
    return { written: true, reason: "NEW_EPISODE" };
  } catch {
    return { written: false, reason: "SKIP_LOG_ERROR" };
  }
}

/**
 * The single call site in buildStrategySnapshot.js (right after selectEngine6PaperPermission).
 * OFF -> returns `permission` itself. ON -> the gated permission; the skip log is best-effort.
 */
export function selectEngine6CountGatePermission(args = {}) {
  // `permission` is read as given (no default), so OFF returns exactly what came in, even undefined.
  const { permission } = args;
  const {
    env = process.env, engine22WaveStrategy = null, engine26LocationCandidate = null,
    price = null, nowMs = Date.now(), recordSkip = recordCountGateSkip,
  } = args;
  if (!engine6CountGateEnabled(env)) return permission;
  const result = applyEngine6CountGate({ permission, engine22WaveStrategy, nowMs, price, engine26LocationCandidate });
  try { recordSkip(result, { nowMs, dir: countGateSkipLogDir(env) }); } catch { /* observer only */ }
  return result.permission;
}

/**
 * Second (final) application, after Engine 6's final recalculation and the approved-permission
 * lock in processStrategy(). The lock can restore an earlier FAST_INTRADAY_PAPER_ALLOW; this makes
 * sure no approval leaves Engine 6 while the count is uncertain. Works on the top-level
 * Strategy 1 permission ({ permission, paper, ... }).
 * OFF, OK, or nothing approved -> the same object. Blocked -> top-level STAND_DOWN + gated paper.
 */
export function enforceEngine6CountGateOnFinalPermission(args = {}) {
  const { permission } = args;
  const {
    env = process.env, engine22WaveStrategy = null, engine26LocationCandidate = null,
    price = null, nowMs = Date.now(), recordSkip = recordCountGateSkip,
  } = args;
  if (!engine6CountGateEnabled(env)) return permission;
  try {
    if (!isObj(permission)) return permission;
    const result = applyEngine6CountGate({
      permission: permission.paper, engine22WaveStrategy, nowMs, price, engine26LocationCandidate,
      stage: "ENGINE6_FINAL_AFTER_LOCK",
    });
    try { recordSkip(result, { nowMs, dir: countGateSkipLogDir(env) }); } catch { /* observer only */ }
    // Already blocked at check 1 (e.g. the standard Engine 15 lane, where the top level can still
    // read ALLOW / executable / LONG): make the top level agree with the denied paper.
    const paperBlockedEarlier = !result.blocked && isObj(permission.paper)
      && permission.paper.countGate?.reasonCode === COUNT_UNCERTAIN && !engine6PermissionApproves(permission.paper);
    if (!result.blocked && !paperBlockedEarlier) return permission;
    return {
      ...permission,
      permission: "STAND_DOWN",
      sizeMultiplier: 0,
      executable: false,
      watchOnly: true,
      setupEligible: false,
      direction: "NONE",
      realExecutionAllowed: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
      paper: result.blocked ? result.permission : permission.paper,
      reasonCodes: uniq([...(Array.isArray(permission.reasonCodes) ? permission.reasonCodes : []), COUNT_UNCERTAIN]),
    };
  } catch {
    // Fail closed: if the paper approves anything and we could not evaluate, stand down.
    if (!engine6PermissionApproves(permission?.paper)) return permission;
    const off = Object.fromEntries(APPROVAL_FLAGS.map((k) => [k, false]));
    return { ...permission, permission: "STAND_DOWN", sizeMultiplier: 0, executable: false, direction: "NONE",
      paper: { ...permission.paper, ...off, decision: "PAPER_STAND_DOWN", direction: "NONE", reason: COUNT_UNCERTAIN } };
  }
}

/**
 * The Engine 6 immediate shadow is not authoritative and is computed before / without Rule C1.
 * Switch ON only: attach a source-attributed note so a shadow WOULD_ALLOW is never read as a GO
 * while the official permission is blocked by COUNT_UNCERTAIN. OFF -> the same object.
 */
export function annotateEngine6ShadowWithCountGate({ env = process.env, shadow = null, officialPaper = null } = {}) {
  if (!engine6CountGateEnabled(env) || !isObj(shadow)) return shadow;
  const blocked = officialPaper?.reason === COUNT_UNCERTAIN;
  return {
    ...shadow,
    countGate: {
      source: ENGINE6_COUNT_GATE_VERSION,
      shadowIsPreCountGate: true,
      officialBlockedByCountGate: blocked,
      status: blocked ? officialPaper?.countGate?.status ?? null : null,
      note: "Shadow is pre-Rule C1 and hypothetical; official Engine 6 permission is authoritative.",
    },
  };
}
