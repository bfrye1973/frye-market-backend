// Engine 6 v2 — final trade permission for Strategy 1 (docs/engines/ENGINE6.md; owner Dec 18 2026, #960 / #446).
//
// Switch ENGINE6_V2_LIVE_ENABLED (default OFF). OFF = nothing here runs; the old chain is unchanged.
// ON  = Engine 6 v2 is the ONLY Strategy 1 permission. It never falls back to the old v7 / NEXT gate.
//
// One cycle (pure; never throws) — v2.3, MARKET ONLY (owner Dec 19 2026; limit orders belong to Engine 8, #629):
//   1. Qualified candidate: Engine 3 v8 GO (schema, call = GO side, key, Engine 22 count lock, completed 10m) + entryOk;
//      same side / candidate / zone / visit Engine 4 v8 confirmation (schema, health, active visit, CONFIRMED, two
//      completed bars); inherited safety (kill switch, Engine 26 candidate live and matching).
//   2. Market rule (owner table, #960): a fresh Engine 29 Active Move RUNNING against the trade = no entry.
//      OFF since owner Dec 20 15:14 AZ ("Remove that rule for right now"); back on only with
//      ENGINE6_ACTIVE_MOVE_VETO_ENABLED=1. When on: fading / ended / sideways / stale / missing / wrong contract /
//      not-yet-closed = no block (the market abstains).
//   3. The order rule at the GO, on LIVE price against v8's entryArea: inside -> MARKET; past it -> no order for now
//      (the limit at the edge returns when Engine 8's limit path passes audit); moved against -> no order.
//   4. One entry per GO (no Strategy 1 PAPER entry since the GO started).
//   Final permission (same cycle): the record must be final, built from THIS cycle's Engine 3 v8 record (same time,
//   same contract / candidate / zone / visit / GO), and the final Engine 26 candidate must be that one and still live;
//   inherited hard blockers on the built permission still deny. An allow carries Engine 6's own package marker
//   (`locked`, `lockSource: ENGINE6_V2_FINAL`) for Engine 26B / Engine 9; the old remembered-approval lock stays off.
//   While ON, the old GO-limit backup never evaluates or places anything.
import { evaluateDirectionPermission, INPUT_SCHEMA, SOURCES } from "../directionRebuild/evaluateDirectionPermission.js";
import { V8_CONFIG } from "../../engine3/v8/config.js";
import { GO_LIMIT_CONFIG, GO_LIMIT_VERSION } from "../../engine28GoLimit/goLimitConfig.js";
import { V8_RECORD_SCHEMA } from "../../engine3/v8/config.js";

// Engine 4 v8 record schema (services/core/logic/engine4/v8/runEngine4V8.js ENGINE4_V8_SCHEMA).
export const ENGINE4_V8_RECORD_SCHEMA = "engine4.v8.record.v1";
export const ENGINE6_V2_AUTHORITY = "engine6.v2";

export const ENGINE6_V2_FLAG = "ENGINE6_V2_LIVE_ENABLED";
// Owner Dec 20 2026 15:14 AZ: "Remove that rule for right now." The Engine 29 Active Move veto (no entry against a
// fresh RUNNING move) is OFF by default. Only an explicit 1/true/yes/on turns it back on.
export const ENGINE6_ACTIVE_MOVE_VETO_FLAG = "ENGINE6_ACTIVE_MOVE_VETO_ENABLED";
// Engine 4 memory (Engine 20 backtest finding, owner Dec 20 21:05 AZ; rule sheet in docs/engines/ENGINE6.md).
// OFF by default. ON = Engine 6 also accepts Engine 4's last CONFIRMED read on the GO's side for the same visit,
// if it confirmed within the window. Engine 4 owns the memory (publishes `lastConfirmedBySide`); Engine 6 owns this rule.
export const ENGINE6_E4_MEMORY_FLAG = "ENGINE6_E4_MEMORY_ENABLED";
export const E4_MEMORY_CONFIG = Object.freeze({
  windowMin: 60,          // owner to confirm 60 vs 30 (Engine 20 replays both)
  oppositeCancels: true,  // owner to confirm: a NEWER confirmed opposite read in the visit cancels the memory
});
export const ENGINE6_V2_VERSION = "engine6.v2.5";
export const ENGINE6_V2_RECORD_SCHEMA = "engine6.v2.record.v1";
export const ENGINE6_V2_ENTRY_TYPES = Object.freeze({ MARKET: "MARKET" });

const STRATEGY = "intraday_scalp@10m";
const SYMBOL = "ES";
const LANE = "minute";
const MIN = 60 * 1000;
// Every value below is an existing setting, not a new one:
//   receipt life of a record built this cycle = GO_LIMIT_CONFIG.goRecordMaxAgeMs (3 min, same as the v7 live gate)
//   Active Move reading age                   = V8_CONFIG.activeMoveMaxAgeMin (45 min, Engine 3 v8's own cage)
//   GO life without a fill                    = V8_CONFIG.goMaxNoFillMin (60 min, owner-locked P14 (d))
const RECEIPT_MS = GO_LIMIT_CONFIG.goRecordMaxAgeMs;

/** ON only for an explicit 1/true/yes/on. Anything else (missing, typo) = OFF. */
export function engine6ActiveMoveVetoEnabled(env = process.env) {
  try {
    return ["1", "TRUE", "YES", "ON"].includes(String(env?.[ENGINE6_ACTIVE_MOVE_VETO_FLAG] ?? "").trim().toUpperCase());
  } catch {
    return false;
  }
}

export function engine6E4MemoryEnabled(env = process.env) {
  try {
    return ["1", "TRUE", "YES", "ON"].includes(String(env?.[ENGINE6_E4_MEMORY_FLAG] ?? "").trim().toUpperCase());
  } catch {
    return false;
  }
}

export function engine6V2Enabled(env = process.env) {
  try {
    return ["1", "TRUE", "YES", "ON"].includes(String(env?.[ENGINE6_V2_FLAG] ?? "").trim().toUpperCase());
  } catch {
    return false;
  }
}

const num = (x) => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const up = (x) => String(x ?? "").trim().toUpperCase();
const str = (x) => (typeof x === "string" && x.trim() !== "" ? x.trim() : x === null || x === undefined ? null : String(x));
const toMs = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  const t = Date.parse(String(x ?? ""));
  return Number.isFinite(t) ? t : null;
};
const uniq = (a) => [...new Set(a.filter(Boolean))];

/** The v8 GO key carries its start: `${zoneId}|${side}|${startMs}`. */
export function goStartMsOfKey(goKey) {
  const parts = String(goKey ?? "").split("|");
  return parts.length >= 3 ? num(parts[parts.length - 1]) : null;
}

/**
 * Where is live price against v8's entryArea, for the trade's side?
 *   INSIDE | BEYOND_FAVORABLE (ran past it in the trade's direction) | BEYOND_AGAINST | UNKNOWN
 */
export function priceVsEntryArea(side, price, area) {
  const p = num(price), lo = num(area?.low), hi = num(area?.high);
  if (p === null || lo === null || hi === null || lo > hi || (side !== "LONG" && side !== "SHORT")) return "UNKNOWN";
  if (p >= lo && p <= hi) return "INSIDE";
  if (side === "LONG") return p > hi ? "BEYOND_FAVORABLE" : "BEYOND_AGAINST";
  return p < lo ? "BEYOND_FAVORABLE" : "BEYOND_AGAINST";
}

/** Engine 29 Active Move (the same feed Engine 3 v8 reads) -> the evaluator's receipt. Never throws. */
export function activeMoveReceipt(engine29Feed, { nowMs, cfg = V8_CONFIG } = {}) {
  try {
    const latest = engine29Feed?.latest ?? null;
    const am = latest?.activeMove ?? null;
    const closeMs = toMs(am?.candleCloseUtc);
    const value = up(am?.value);
    const healthy = up(latest?.freshness?.status) === "OK" && (value === "UP" || value === "DOWN" || value === "NONE");
    if (!am || closeMs === null) return { receipt: null, reason: am ? "ACTIVE_MOVE_TIME_UNKNOWN" : "ACTIVE_MOVE_MISSING" };
    // A candle that has not closed yet is not evidence (never clamped to now).
    if (closeMs > nowMs) return { receipt: null, reason: "ACTIVE_MOVE_CANDLE_AFTER_NOW" };
    return {
      receipt: {
        source: SOURCES.activeMove,
        identity: { symbol: SYMBOL, contract: str(latest?.contract) },
        healthy,
        stale: !healthy,
        completedEvidence: true,
        publishedAtMs: closeMs,
        lastCompletedAtMs: closeMs,
        validUntilMs: closeMs + cfg.activeMoveMaxAgeMin * MIN,
        state: value === "UP" || value === "DOWN" ? value : "NONE",
        phase: am.phase === null || am.phase === undefined ? null : up(am.phase),
      },
      reason: healthy ? null : am.reason ?? `FEED_${up(latest?.freshness?.status) || "UNKNOWN"}`,
    };
  } catch {
    return { receipt: null, reason: "ACTIVE_MOVE_READ_ERROR" };
  }
}

/**
 * Two distinct completed 5m bars, both inside the visit, both on the confirmed side, the later one closing at the
 * confirmation and not after now (same evidence rule the NEXT path required, engine3V7LiveGate.js).
 */
export function engine4BarEvidenceOk(e4, nowMs) {
  try {
    const visitStart = toMs(e4?.visitStartedAt);
    const one = e4?.bar1 ?? {}, two = e4?.bar2 ?? {};
    const a = num(one.startMs), b = num(two.startMs), ac = num(one.closeTimeMs), bc = num(two.closeTimeMs);
    const confirmedAt = num(e4?.confirmedAtBarCloseMs);
    const side = up(e4?.side);
    return visitStart !== null && a !== null && b !== null && ac !== null && bc !== null && confirmedAt !== null &&
      b > a && ac === a + 5 * MIN && bc === b + 5 * MIN && b >= ac && ac > visitStart && bc <= nowMs && confirmedAt === bc &&
      up(one.side) === side && up(two.side) === side && (side === "BUYERS" || side === "SELLERS");
  } catch {
    return false;
  }
}

/**
 * Engine 4 v8 -> receipt. Engine 4's OWN candidate / zone / visit are compared with Engine 3's (never copied from it).
 * Engine 4 publishes no contract: the contract is the shared ES feed's, checked once on Engine 3's identity.
 */
/**
 * Engine 4 memory (switch ENGINE6_E4_MEMORY_ENABLED): the last CONFIRMED read on `e4Side` in this visit, from Engine 4's
 * own `lastConfirmedBySide`. Valid only when: same visit / candidate / zone as Engine 3; two completed 5m bars on that
 * side inside the visit (same evidence rule as a current read); confirmed at or before now and within the window;
 * and (oppositeCancels) no newer confirmed opposite read and no current opposite confirmation. Never throws.
 */
export function engine4MemoryFor(e4, e4Side, identity, { nowMs, cfg = E4_MEMORY_CONFIG } = {}) {
  try {
    const opp = e4Side === "BUYERS" ? "SELLERS" : e4Side === "SELLERS" ? "BUYERS" : null;
    if (!opp) return { ok: false, reason: "ENGINE4_MEMORY_NO_SIDE" };
    const book = e4?.lastConfirmedBySide && typeof e4.lastConfirmedBySide === "object" ? e4.lastConfirmedBySide : null;
    if (!book) return { ok: false, reason: "ENGINE4_MEMORY_NOT_PUBLISHED" };
    const m = book[e4Side];
    if (!m || typeof m !== "object") return { ok: false, reason: "ENGINE4_MEMORY_NONE_FOR_SIDE" };
    for (const k of ["candidateId", "zoneId", "visitId"]) {
      if (!str(m[k]) || str(m[k]) !== identity?.[k] || str(e4[k]) !== identity?.[k]) return { ok: false, reason: `ENGINE4_MEMORY_${up(k)}_NOT_ENGINE3` };
    }
    const at = num(m.confirmedAtBarCloseMs);
    if (at === null || at > nowMs) return { ok: false, reason: "ENGINE4_MEMORY_TIME_INVALID" };
    if (nowMs - at > cfg.windowMin * MIN) return { ok: false, reason: "ENGINE4_MEMORY_TOO_OLD" };
    const evidence = { visitStartedAt: e4.visitStartedAt, bar1: m.bar1, bar2: m.bar2, confirmedAtBarCloseMs: at, side: e4Side };
    if (!engine4BarEvidenceOk(evidence, nowMs)) return { ok: false, reason: "ENGINE4_MEMORY_BAR_EVIDENCE_INVALID" };
    if (cfg.oppositeCancels) {
      const o = book[opp];
      const oAt = num(o?.confirmedAtBarCloseMs);
      if (oAt !== null && oAt > at && str(o?.visitId) === identity?.visitId) return { ok: false, reason: "ENGINE4_MEMORY_CANCELLED_BY_NEWER_OPPOSITE" };
      if (up(e4.side) === opp && up(e4.state) === `${opp}_CONFIRMED`) return { ok: false, reason: "ENGINE4_MEMORY_CANCELLED_BY_CURRENT_OPPOSITE" };
    }
    return { ok: true, atMs: at, side: e4Side };
  } catch {
    return { ok: false, reason: "ENGINE4_MEMORY_READ_ERROR" };
  }
}

export function engine4Receipt(engine4V8, identity, { nowMs, needSide = null, memory = false, memoryCfg = E4_MEMORY_CONFIG } = {}) {
  const e4 = engine4V8 && typeof engine4V8 === "object" ? engine4V8 : null;
  if (!e4) return { receipt: null, reason: "ENGINE4_V8_MISSING", source: null };
  // Memory path (switch ON): only when the CURRENT read does not already confirm the GO's side.
  const needE4 = needSide === "LONG" ? "BUYERS" : needSide === "SHORT" ? "SELLERS" : null;
  const currentConfirms = needE4 !== null && up(e4.side) === needE4 && up(e4.state) === `${needE4}_CONFIRMED`;
  if (memory === true && needE4 && !currentConfirms) {
    const mem = engine4MemoryFor(e4, needE4, identity, { nowMs, cfg: memoryCfg });
    if (mem.ok) {
      const evalMs = toMs(e4.evaluatedAt);
      return {
        source: "MEMORY",
        memoryAtMs: mem.atMs,
        receipt: {
          source: SOURCES.engine4,
          identity: { symbol: identity?.symbol, strategyId: identity?.strategyId, contract: identity?.contract,
            candidateId: str(e4.candidateId), zoneId: str(e4.zoneId), visitId: str(e4.visitId) },
          // The CURRENT Engine 4 record must still be healthy, fresh and on the active visit.
          healthy: e4.ok === true && e4.schema === ENGINE4_V8_RECORD_SCHEMA && e4.health?.ok === true && e4.visitActive === true,
          stale: evalMs === null || nowMs - evalMs > RECEIPT_MS || evalMs > nowMs + 1000,
          completedEvidence: true,
          publishedAtMs: evalMs === null ? null : Math.min(evalMs, nowMs),
          lastCompletedAtMs: mem.atMs,
          validUntilMs: evalMs === null ? null : evalMs + RECEIPT_MS,
          confirmed: true,
          direction: needSide,
        },
        reason: null,
      };
    }
    // Memory not usable: fall through to the current read (which does not confirm) with the memory's reason.
    const cur = engine4Receipt(e4, identity, { nowMs });
    return { ...cur, source: "CURRENT", reason: [cur.reason, mem.reason].filter(Boolean).join(",") || null };
  }
  const evalMs = toMs(e4.evaluatedAt);
  const side = up(e4.side);
  const own = { candidateId: str(e4.candidateId), zoneId: str(e4.zoneId), visitId: str(e4.visitId) };
  const mismatch = ["candidateId", "zoneId", "visitId"].filter((k) => !own[k] || own[k] !== identity?.[k]);
  const evidenceOk = engine4BarEvidenceOk(e4, nowMs);
  return {
    receipt: {
      source: SOURCES.engine4,
      identity: { symbol: identity?.symbol, strategyId: identity?.strategyId, contract: identity?.contract,
        candidateId: own.candidateId ?? "ENGINE4_NO_CANDIDATE", zoneId: own.zoneId ?? "ENGINE4_NO_ZONE", visitId: own.visitId ?? "ENGINE4_NO_VISIT" },
      healthy: e4.ok === true && e4.schema === ENGINE4_V8_RECORD_SCHEMA && e4.health?.ok === true && e4.visitActive === true,
      stale: evalMs === null || nowMs - evalMs > RECEIPT_MS || evalMs > nowMs + 1000,
      completedEvidence: evidenceOk,
      publishedAtMs: evalMs === null ? null : Math.min(evalMs, nowMs),
      lastCompletedAtMs: num(e4.confirmedAtBarCloseMs),
      validUntilMs: evalMs === null ? null : evalMs + RECEIPT_MS,
      confirmed: (side === "BUYERS" || side === "SELLERS") && up(e4.state) === `${side}_CONFIRMED`,
      direction: side === "BUYERS" ? "LONG" : side === "SELLERS" ? "SHORT" : null,
    },
    reason: mismatch.length ? `ENGINE4_${mismatch.map(up).join("_")}_NOT_ENGINE3` : evidenceOk ? null : "ENGINE4_COMPLETED_BAR_EVIDENCE_INVALID",
    source: "CURRENT",
  };
}

/** The newest completed 10m candle close in v8's facts (start + 10 min), or null. */
function lastCompleted10mCloseMs(v8, nowMs) {
  const bars = Array.isArray(v8?.facts?.last10m) ? v8.facts.last10m : [];
  const closes = bars.map((b) => toMs(b?.start)).filter((t) => t !== null).map((t) => t + 10 * MIN).filter((t) => t <= nowMs);
  return closes.length ? Math.max(...closes) : null;
}

/**
 * Engine 3 v8 record -> receipt. Every piece must agree: schema, healthy, call = GO side, GO key = zone|side|start,
 * the Engine 22 count lock passing in the cage, and a completed 10m candle no older than the GO.
 */
export function engine3Receipt(v8, identity, { nowMs } = {}) {
  if (!v8 || typeof v8 !== "object") return { receipt: null, reason: "ENGINE3_V8_MISSING" };
  const asOf = num(v8.asOfMs);
  const go = v8.go && typeof v8.go === "object" ? v8.go : {};
  const side = up(go.side);
  const startMs = num(go.startMs);
  const problems = [];
  if (v8.schema !== V8_RECORD_SCHEMA) problems.push("ENGINE3_V8_SCHEMA");
  if (go.active === true && up(v8.call) !== side) problems.push("ENGINE3_CALL_NOT_GO_SIDE");
  if (go.active === true && (startMs === null || str(go.key) !== `${identity?.zoneId}|${side}|${startMs}`)) problems.push("ENGINE3_GO_KEY_INCONSISTENT");
  const countLock = Array.isArray(v8.cage?.locks) ? v8.cage.locks.find((l) => l?.name === "ENGINE22_COUNT_OK") : null;
  if (countLock?.pass !== true) problems.push("ENGINE3_ENGINE22_COUNT_NOT_OK");
  const last10 = lastCompleted10mCloseMs(v8, nowMs);
  if (last10 === null || (startMs !== null && last10 < startMs)) problems.push("ENGINE3_NO_COMPLETED_10M_EVIDENCE");
  return {
    receipt: {
      source: SOURCES.engine3,
      identity: { ...identity },
      healthy: v8.healthy === true && v8.ok !== false && problems.length === 0,
      stale: asOf === null || nowMs - asOf > RECEIPT_MS || asOf > nowMs + 1000,
      completedEvidence: last10 !== null,
      publishedAtMs: asOf === null ? null : Math.min(asOf, nowMs),
      lastCompletedAtMs: last10,
      validUntilMs: asOf === null ? null : asOf + RECEIPT_MS,
      go: go.active === true,
      entryOk: v8.entryOk === true,
      direction: go.active === true ? side : up(v8.call),
    },
    reason: problems.length ? problems.join(",") : null,
  };
}

/** Engine 26 candidate + kill switch -> what Engine 6 can see of the inherited safety this early in the cycle. */
export function safetyReceipt({ identity, candidate, killSwitch, nowMs }) {
  const reasons = [];
  if (killSwitch) reasons.push("ENGINE8_KILL_SWITCH_ACTIVE");
  if (!candidate?.candidateId || !candidate?.zoneId) reasons.push("ENGINE26A_CANDIDATE_MISSING");
  else if (String(candidate.candidateId) !== String(identity?.candidateId) || String(candidate.zoneId) !== String(identity?.zoneId)) reasons.push("ENGINE26_CANDIDATE_NOT_ENGINE3_CANDIDATE");
  // invalidatedAt (owner Dec 21 09:21): Engine 26 stamps the time a setup is cancelled; any stamp = no entry.
  if (candidate?.candidateInvalidated === true || candidate?.locationInvalidated === true || candidate?.terminal === true || candidate?.active === false
    || (candidate?.invalidatedAt !== null && candidate?.invalidatedAt !== undefined && candidate?.invalidatedAt !== "")) {
    reasons.push("ENGINE26_CANDIDATE_TERMINAL_OR_INVALID");
  }
  return {
    receipt: {
      source: SOURCES.safety, identity: { ...identity }, healthy: true, stale: false, completedEvidence: false,
      publishedAtMs: nowMs, validUntilMs: nowMs + RECEIPT_MS, validated: true, clear: reasons.length === 0,
    },
    reasons,
  };
}

/** Entry time of a journal trade (ms), or null. */
function tradeEntryMs(t) {
  return toMs(t?.entry?.entryTime ?? t?.entryTime ?? t?.entry?.filledAt ?? t?.filledAt ?? t?.openedAt ?? t?.createdAt);
}

/**
 * Engine 6 v2, one cycle — MARKET ONLY (owner Dec 19: limit orders move to Engine 8, #629). Pure; never throws.
 * @param engine3V8  confluence.context.reaction.engine3V8 (this cycle)
 * @param engine4V8  confluence.context.volume.engine4V8 (this cycle)
 * @param engine29Feed the same Engine 29 feed Engine 3 v8 read
 * @param candidate  Engine 26 location candidate
 * @param livePrice  live ES price this cycle
 * @param strategyTrades Strategy 1 PAPER journal trades (any status) — one entry per GO
 * @param openTradeDirection LONG / SHORT when a Strategy 1 PAPER trade is open
 * @returns record { action: MARKET_ALLOW | STAND_DOWN, ... }
 */
export function decideEngine6V2({ engine3V8 = null, engine4V8 = null, engine29Feed = null, candidate = null, livePrice = null,
  strategyTrades = null, openTradeDirection = null, killSwitch = false, nowMs = null, activeMoveVeto = false, e4Memory = false } = {}) {
  const now = num(nowMs);
  const out = {
    schema: ENGINE6_V2_RECORD_SCHEMA, version: ENGINE6_V2_VERSION, flag: ENGINE6_V2_FLAG, mode: "MARKET_ONLY", activeMoveVeto: activeMoveVeto === true, e4Memory: e4Memory === true,
    evaluatedAtMs: now, evaluatedAt: now === null ? null : new Date(now).toISOString(), checkId: null, final: false,
    action: "STAND_DOWN", entryType: null, side: null, goKey: null, entryArea: null, livePrice: num(livePrice),
    priceVsEntryArea: null, expiresAtMs: null, visitId: null, identity: null, marketVote: null, activeMove: null,
    reasons: [], evaluation: null,
  };
  const deny = (...r) => { out.reasons.push(...r); out.action = "STAND_DOWN"; return out; };
  try {
    if (now === null) return deny("ENGINE6_V2_NO_EVALUATION_TIME");
    const v8 = engine3V8 && typeof engine3V8 === "object" ? engine3V8 : null;
    const go = v8?.go && typeof v8.go === "object" ? v8.go : null;
    const side = go?.active === true ? up(go.side) : null;
    const idIn = v8?.identity ?? {};
    const identity = {
      symbol: SYMBOL, strategyId: STRATEGY, contract: str(idIn.contract), candidateId: str(idIn.candidateId),
      zoneId: str(idIn.zoneId), visitId: str(idIn.visitId),
    };
    Object.assign(out, { identity, visitId: identity.visitId, side: side === "LONG" || side === "SHORT" ? side : null,
      goKey: go?.active === true ? str(go.key) : null, entryArea: v8?.entryArea ?? null });
    out.checkId = `${out.goKey ?? "NO_GO"}@${now}`;

    // The Active Move veto is OFF unless switched on (owner Dec 20). OFF = Engine 29 is not read at all.
    const am = activeMoveVeto === true ? activeMoveReceipt(engine29Feed, { nowMs: now }) : { receipt: null, reason: "ACTIVE_MOVE_VETO_OFF" };
    out.activeMove = am.receipt ? { state: am.receipt.state, phase: am.receipt.phase, fresh: am.receipt.healthy, reason: am.reason } : { reason: am.reason };

    if (!v8) return deny("ENGINE3_V8_MISSING");
    if (!out.side || !out.goKey) return deny("ENGINE3_NO_ACTIVE_GO");
    if (openTradeDirection) return deny("OPEN_TRADE");
    if (!Array.isArray(strategyTrades)) return deny("TRADE_HISTORY_UNAVAILABLE");
    const goStart = num(go.startMs);
    if (goStart !== null && strategyTrades.some((t) => { const e = tradeEntryMs(t); return e === null || e >= goStart; })) return deny("GO_ALREADY_TRADED");

    // The full qualification: Engine 3, Engine 4, safety, and the one market rule (#959 evaluator, VETO_ONLY).
    const e3 = engine3Receipt(v8, identity, { nowMs: now });
    const e4 = engine4Receipt(engine4V8, identity, { nowMs: now, needSide: out.side, memory: e4Memory === true });
    out.engine4Source = e4.source ?? null;      // CURRENT | MEMORY
    out.engine4MemoryAtMs = e4.memoryAtMs ?? null;
    const saf = safetyReceipt({ identity, candidate, killSwitch, nowMs: now });
    const ev = evaluateDirectionPermission({
      schema: INPUT_SCHEMA, asOfMs: now, identity,
      engine3: e3.receipt, engine4: e4.receipt, safety: saf.receipt, activeMove: am.receipt, liveTenMinute: null,
    });
    out.evaluation = ev;
    out.marketVote = ev.marketVote;
    if (ev.decision !== "WOULD_ALLOW") return deny(...(ev.reasonCodes ?? []), e3.reason, e4.reason, ...saf.reasons);

    // The order rule at the GO, on live price (market only until Engine 8's limit path passes audit).
    const pv = priceVsEntryArea(out.side, livePrice, out.entryArea);
    out.priceVsEntryArea = pv;
    out.expiresAtMs = goStart !== null ? goStart + V8_CONFIG.goMaxNoFillMin * MIN : null;
    if (pv === "INSIDE") {
      out.reasons.push(...ev.reasonCodes);
      Object.assign(out, { action: "MARKET_ALLOW", entryType: ENGINE6_V2_ENTRY_TYPES.MARKET, final: true });
      return out;
    }
    if (pv === "BEYOND_FAVORABLE") return deny("PRICE_PAST_ENTRY_AREA_LIMIT_NOT_ENABLED");
    if (pv === "BEYOND_AGAINST") return deny("PRICE_MOVED_AGAINST_NO_ORDER");
    return deny("LIVE_PRICE_OR_ENTRY_AREA_UNKNOWN");
  } catch (e) {
    out.action = "STAND_DOWN";
    out.final = false;
    out.reasons.push("ENGINE6_V2_ERROR");
    out.error = String(e?.message ?? e).slice(0, 200);
    return out;
  } finally {
    out.reasons = uniq(out.reasons);
  }
}

/** What the old GO-limit slot shows while v2 is ON: nothing to place, ever (limits belong to Engine 8). */
export function engine6V2GoLimitSlot(record) {
  return { version: GO_LIMIT_VERSION, source: ENGINE6_V2_VERSION, action: "NONE", reason: "ENGINE6_V2_MARKET_ONLY",
    goKey: null, side: null, limitPrice: null, evaluatedAtMs: record?.evaluatedAtMs ?? null, blockers: ["ENGINE6_V2_MARKET_ONLY"] };
}

// Inherited hard safety on the old built permission (same list the NEXT path keeps, engine3V7LiveGate.js).
const HARD = new Set(["COUNT_UNCERTAIN", "CANDIDATE_INVALIDATED", "LOCATION_INVALIDATED", "ENGINE8_KILL_SWITCH_ACTIVE",
  "ENGINE8_PAPER_OPERATOR_DISABLED", "ENGINE8_PAPER_ONLY_NOT_SET"]);
export function isInheritedHardBlocker(s) {
  return typeof s === "string" && (HARD.has(s) ||
    /^(?:ENGINE26.*(?:INVALID|TERMINAL|STALE|EXPIRED)|(?:ENGINE6|ENGINE7|ENGINE8).*?(?:RISK_LIMIT|KILL_SWITCH|OPERATOR_DISABLED)|.*BLACKOUT)/.test(s));
}

const STAND_DOWN_FIELDS = Object.freeze({
  decision: "PAPER_STAND_DOWN", allowed: false, paperAllowed: false, planningAllowed: false, ticketAllowed: false,
  intradayPaperLane: false, fastIntradayPaperAllow: false, standardPaperAllow: false, direction: "NONE",
  paperShortAllowed: false, paperLongAllowed: false,
});
const NO_REAL = Object.freeze({ realExecutionAllowed: false, executable: false, brokerExecutionAllowed: false, schwabExecutionAllowed: false });

/**
 * Engine 6 v2 final PAPER permission. Replaces the old v7 / NEXT gate and the GO-limit permission wrap when ON.
 * Allows only on MARKET_ALLOW / LIMIT_ALLOW with every inherited hard safety check clear. Never throws.
 */
export function engine6V2Permission({ env = process.env, built = null, record = null, engine26LocationCandidate = null, engine3V8 = null,
  nowMs = Date.now() } = {}) {
  const base = built && typeof built === "object" ? built : {};
  try {
    const r = record && typeof record === "object" ? record : null;
    const blockers = [];
    if (!r) blockers.push("ENGINE6_V2_RECORD_MISSING");
    const laneOk = (!base.laneId || base.laneId === LANE) && up(base.symbol || SYMBOL) === SYMBOL && (base.strategyId ?? STRATEGY) === STRATEGY;
    if (!laneOk) blockers.push("ENGINE6_NOT_STRATEGY1");
    const inv = base.strategy1Phase4Contract?.invalidation;
    if (!inv || inv.candidateInvalidated !== false || inv.locationInvalidated !== false) blockers.push("ENGINE6_V2_INVALIDATION_TRUTH_UNAVAILABLE");
    for (const b of Array.isArray(base.blockers) ? base.blockers : []) if (isInheritedHardBlocker(b)) blockers.push(b);
    if (base.countGate?.status && base.countGate.status !== "OK") blockers.push("COUNT_UNCERTAIN");
    if (String(env?.ENGINE8_KILL_SWITCH ?? "") === "1") blockers.push("ENGINE8_KILL_SWITCH_ACTIVE");
    const allowAction = r?.action === "MARKET_ALLOW";
    if (r && !allowAction) blockers.push(...(r.reasons?.length ? r.reasons : [`ENGINE6_V2_${r.action}`]));
    const cand = engine26LocationCandidate;
    if (r && allowAction) {
      // Same cycle: the record was built from THIS cycle's Engine 3 v8 record (same evaluation time, same identity).
      const v8 = engine3V8 && typeof engine3V8 === "object" ? engine3V8 : null;
      const at = num(r.evaluatedAtMs);
      if (r.schema !== ENGINE6_V2_RECORD_SCHEMA || r.final !== true) blockers.push("ENGINE6_V2_RECORD_NOT_FINAL");
      if (at === null || !v8 || num(v8.asOfMs) !== at) blockers.push("ENGINE6_V2_RECORD_NOT_THIS_CYCLE");
      if (at !== null && (at > nowMs + 1000 || nowMs - at > RECEIPT_MS)) blockers.push("ENGINE6_V2_RECORD_STALE_OR_FUTURE");
      const vid = v8?.identity ?? {};
      for (const k of ["contract", "candidateId", "zoneId", "visitId"]) {
        if (!r.identity?.[k] || String(vid[k] ?? "") !== String(r.identity[k])) blockers.push(`ENGINE6_V2_${k.toUpperCase()}_CHANGED`);
      }
      if (v8?.go?.active !== true || str(v8.go.key) !== str(r.goKey) || up(v8.go.side) !== r.side) blockers.push("ENGINE6_V2_GO_CHANGED");
      // The final Engine 26 candidate must still be the qualified one, and still live.
      if (!cand?.candidateId || String(cand.candidateId) !== String(r.identity?.candidateId ?? "")
        || String(cand.zoneId ?? "") !== String(r.identity?.zoneId ?? "")) blockers.push("ENGINE6_V2_FINAL_CANDIDATE_NOT_QUALIFIED_CANDIDATE");
      if (cand && (cand.terminal === true || cand.active === false || cand.candidateInvalidated === true || cand.locationInvalidated === true
        || (cand.invalidatedAt !== null && cand.invalidatedAt !== undefined && cand.invalidatedAt !== ""))) {
        blockers.push("ENGINE6_V2_FINAL_CANDIDATE_TERMINAL_OR_INVALID");
      }
    }
    const finalBlockers = uniq(blockers);
    const approved = allowAction && finalBlockers.length === 0;
    const dir = approved ? r.side : "NONE";
    return {
      ...base,
      ...(approved ? {} : STAND_DOWN_FIELDS),
      ...(approved ? {
        decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, paperAllowed: true, planningAllowed: true, ticketAllowed: false,
        intradayPaperLane: true, fastIntradayPaperAllow: true, standardPaperAllow: false, direction: dir,
        paperShortAllowed: dir === "SHORT", paperLongAllowed: dir === "LONG",
        // Engine 6 v2's own final package marker (Engine 26B / Engine 9 require `locked`). Set only on a fresh
        // v2 allow of this cycle; never remembered or re-applied to a later recalculation.
        locked: true, lockSource: "ENGINE6_V2_FINAL", lockReason: "ENGINE6_V2_FINAL_PERMISSION_THIS_CYCLE",
        lockedAt: new Date().toISOString(), identity: { ...(base.identity ?? {}), ...(r.identity ?? {}) },
      } : { locked: false, lockSource: null }),
      permissionState: approved ? "ENGINE6_V2_MARKET_ALLOW" : "ENGINE6_V2_STAND_DOWN",
      candidateId: approved ? r.identity.candidateId : cand?.candidateId ?? base.candidateId ?? null,
      zoneId: approved ? r.identity.zoneId : cand?.zoneId ?? base.zoneId ?? null,
      engine3Source: "v8",
      entryType: approved ? "MARKET" : null, retestLimit: null, limitPrice: null,
      engine6V2: {
        version: ENGINE6_V2_VERSION, flag: ENGINE6_V2_FLAG, approved, final: true, checkId: r?.checkId ?? null, orderType: approved ? "MARKET" : null,
        evaluatedAtMs: r?.evaluatedAtMs ?? null, identity: r?.identity ?? null, side: approved ? r.side : null, action: r?.action ?? null, goKey: r?.goKey ?? null,
        priceVsEntryArea: r?.priceVsEntryArea ?? null, entryArea: r?.entryArea ?? null, marketVote: r?.marketVote ?? null,
        activeMove: r?.activeMove ?? null, finalDenial: !approved,
      },
      ...NO_REAL,
      blockers: finalBlockers,
      reasonCodes: uniq([ENGINE6_V2_FLAG, approved ? "ENGINE6_V2_MARKET_ALLOW" : "ENGINE6_V2_STAND_DOWN",
        "PAPER_ONLY_NO_REAL_EXECUTION", "REQUIRES_ENGINE8_PAPER", "REQUIRES_ENGINE10_JOURNAL"]),
    };
  } catch (e) {
    return {
      ...base, ...STAND_DOWN_FIELDS, ...NO_REAL, permissionState: "ENGINE6_V2_STAND_DOWN", engine3Source: "v8", entryType: null, retestLimit: null,
      engine6V2: { version: ENGINE6_V2_VERSION, approved: false, finalDenial: true, error: String(e?.message ?? e).slice(0, 200) },
      blockers: ["ENGINE6_V2_PERMISSION_ERROR"], reasonCodes: [ENGINE6_V2_FLAG, "ENGINE6_V2_STAND_DOWN"],
    };
  }
}

/** True when this permission is an Engine 6 v2 denial: final, nothing downstream may turn it into an allow. */
export function isEngine6V2FinalDenial(permission) {
  const p = permission?.paper ?? permission;
  return p?.engine6V2?.finalDenial === true;
}
