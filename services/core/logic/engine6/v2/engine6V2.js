// Engine 6 v2 — final trade permission for Strategy 1 (docs/engines/ENGINE6.md; owner Dec 18 2026, #960 / #446).
//
// Switch ENGINE6_V2_LIVE_ENABLED (default OFF). OFF = nothing here runs; the old chain is unchanged.
// ON  = Engine 6 v2 is the ONLY Strategy 1 permission. It never falls back to the old v7 / NEXT gate.
//       It also needs the working-order machinery (ENGINE6_GO_LIMIT_BACKUP_ENABLED) for the limit case;
//       without it Engine 6 v2 approves nothing.
//
// One cycle (pure; never throws):
//   1. Qualified candidate: Engine 3 v8 GO + entryOk, same-visit same-side Engine 4 v8 confirmation,
//      every inherited safety check clear (kill switch, invalidation, Engine 26 candidate, count, risk flags).
//   2. The one market rule (owner table, #960): a fresh Engine 29 Active Move RUNNING against the trade = no entry.
//      Fading / ended / sideways / stale / missing = no block (the market abstains).
//   3. The order rule at the GO (owner Dec 18 13:09), on LIVE price against v8's entryArea:
//        inside the area            -> MARKET   (the normal Engine 8 market path)
//        past it in trade direction -> LIMIT at the area's edge (Engine 8 working order; fills only on a pullback)
//        moved against the trade    -> no order
//        GO ends / replaced / running move turns against / cage blocks the side -> the working limit is cancelled
//   A denial is final for the cycle: nothing downstream (approval lock, GO-limit backup, ticket) may turn it back
//   into an allow (enforced in jobs/buildStrategySnapshot.js and tested).
import { evaluateDirectionPermission, INPUT_SCHEMA, SOURCES } from "../directionRebuild/evaluateDirectionPermission.js";
import { V8_CONFIG } from "../../engine3/v8/config.js";
import { tickInsideArea } from "../../engine28GoLimit/engine6GoLimit.js";
import { ENTRY_TYPE_RETEST_LIMIT, GO_LIMIT_CONFIG, GO_LIMIT_VERSION, goLimitEnabled } from "../../engine28GoLimit/goLimitConfig.js";

export const ENGINE6_V2_FLAG = "ENGINE6_V2_LIVE_ENABLED";
export const ENGINE6_V2_VERSION = "engine6.v2.1";
export const ENGINE6_V2_RECORD_SCHEMA = "engine6.v2.record.v1";
export const ENGINE6_V2_ENTRY_TYPES = Object.freeze({ MARKET: "MARKET", LIMIT: ENTRY_TYPE_RETEST_LIMIT });

const STRATEGY = "intraday_scalp@10m";
const SYMBOL = "ES";
const LANE = "minute";
const MIN = 60 * 1000;
// Every value below is an existing setting, not a new one:
//   receipt life of a record built this cycle = GO_LIMIT_CONFIG.goRecordMaxAgeMs (3 min, same as the v7 live gate)
//   Active Move reading age                   = V8_CONFIG.activeMoveMaxAgeMin (45 min, Engine 3 v8's own cage)
//   GO life without a fill                    = V8_CONFIG.goMaxNoFillMin (60 min, owner-locked P14 (d))
const RECEIPT_MS = GO_LIMIT_CONFIG.goRecordMaxAgeMs;

// Engine 4 memory (Dec 20 2026, docs/engines/ENGINE4.md "memory"; owner OK needed). Switch default OFF.
export const ENGINE6_E4_MEMORY_FLAG = "ENGINE6_E4_MEMORY_ENABLED";
export const ENGINE6_E4_MEMORY_WINDOW_MIN = 60;

/** ON only for an explicit 1/true/yes/on. Anything else (missing, typo) = OFF. */
export function engine6E4MemoryEnabled(env = process.env) {
  try {
    return ["1", "TRUE", "YES", "ON"].includes(String(env?.[ENGINE6_E4_MEMORY_FLAG] ?? "").trim().toUpperCase());
  } catch {
    return false;
  }
}

/**
 * Engine 4 memory rule (ENGINE6_E4_MEMORY_RULE_SHEET_2026-12-20 / ENGINE4.md "memory"). Engine 4 owns the facts
 * (lastConfirmedBySide, this visit only); Engine 6 owns this rule. Returns { use: engine4 record to read | null, reason, source }.
 * Options (owner to choose; Engine 20 replays each):
 *   windowMin        60 (or 30)
 *   windowFrom       "CONFIRMED" = from the confirming bar (default) | "LAST_SAID" = from the last bar Engine 4 still said it
 *   cancelOnOpposite true (default) = a newer confirmation of the other side in the visit cancels the memory
 */
export function engine4FromMemory(engine4V8, goSide, identity, nowMs,
  { windowMin = ENGINE6_E4_MEMORY_WINDOW_MIN, windowFrom = "CONFIRMED", cancelOnOpposite = true } = {}) {
  const e4 = engine4V8 && typeof engine4V8 === "object" ? engine4V8 : null;
  const need = goSide === "LONG" ? "BUYERS" : goSide === "SHORT" ? "SELLERS" : null;
  const opp = need === "BUYERS" ? "SELLERS" : "BUYERS";
  const no = (reason) => ({ use: null, reason, source: "CURRENT" });
  if (!e4 || !need) return no("ENGINE4_MEMORY_NOT_APPLICABLE");
  const cur = up(e4.side);
  if (cur === need) return no(null); // the current read already confirms
  if (cur === opp) return no("ENGINE4_MEMORY_CANCELLED_BY_CURRENT_OPPOSITE");
  const by = e4.lastConfirmedBySide && typeof e4.lastConfirmedBySide === "object" ? e4.lastConfirmedBySide : null;
  if (!by) return no("ENGINE4_MEMORY_NOT_PUBLISHED");
  const m = by[need] && typeof by[need] === "object" ? by[need] : null;
  if (!m || up(m.side) !== need) return no("ENGINE4_MEMORY_NONE_FOR_SIDE");
  for (const k of ["visitId", "candidateId", "zoneId"]) {
    if (!str(m[k]) || str(m[k]) !== identity?.[k]) return no(`ENGINE4_MEMORY_${up(k)}_NOT_ENGINE3`);
  }
  const conf = num(m.confirmedAtBarCloseMs), said = num(m.lastSaidAtBarCloseMs);
  const from = windowFrom === "LAST_SAID" ? said : conf;
  if (conf === null || from === null || conf > nowMs || from > nowMs) return no("ENGINE4_MEMORY_TIME_INVALID");
  if (nowMs - from > windowMin * MIN) return no("ENGINE4_MEMORY_TOO_OLD");
  const o = by[opp] && typeof by[opp] === "object" ? by[opp] : null;
  if (cancelOnOpposite && o && str(o.visitId) === str(m.visitId) && num(o.confirmedAtBarCloseMs) > conf) return no("ENGINE4_MEMORY_CANCELLED_BY_NEWER_OPPOSITE");
  const use = { ...e4, side: need, bar1: m.bar1 ?? null, bar2: m.bar2 ?? null, confirmedAtBarCloseMs: conf };
  if (!engine4BarEvidenceOk(use, nowMs)) return no("ENGINE4_MEMORY_BAR_EVIDENCE_INVALID");
  return { use, reason: "ENGINE4_FROM_MEMORY", source: "MEMORY", atMs: conf };
}

/** ON only for an explicit 1/true/yes/on. Anything else (missing, typo) = OFF. */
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

/** The area's edge for a limit: LONG = top of the area (rounded down to a tick), SHORT = bottom (rounded up). */
export function limitAtEdge(side, area) {
  return side === "LONG" ? tickInsideArea("LONG", num(area?.high)) : side === "SHORT" ? tickInsideArea("SHORT", num(area?.low)) : null;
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
    return {
      receipt: {
        source: SOURCES.activeMove,
        identity: { symbol: SYMBOL, contract: str(latest?.contract) },
        healthy,
        stale: !healthy,
        completedEvidence: true,
        publishedAtMs: Math.min(closeMs, nowMs),
        lastCompletedAtMs: Math.min(closeMs, nowMs),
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
export function engine4Receipt(engine4V8, identity, { nowMs } = {}) {
  const e4 = engine4V8 && typeof engine4V8 === "object" ? engine4V8 : null;
  if (!e4) return { receipt: null, reason: "ENGINE4_V8_MISSING" };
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
      healthy: e4.ok === true && e4.health?.ok !== false && e4.visitActive !== false,
      stale: evalMs === null || nowMs - evalMs > RECEIPT_MS || evalMs > nowMs + 1000,
      completedEvidence: evidenceOk,
      publishedAtMs: evalMs === null ? null : Math.min(evalMs, nowMs),
      lastCompletedAtMs: num(e4.confirmedAtBarCloseMs),
      validUntilMs: evalMs === null ? null : evalMs + RECEIPT_MS,
      confirmed: side === "BUYERS" || side === "SELLERS",
      direction: side === "BUYERS" ? "LONG" : side === "SELLERS" ? "SHORT" : null,
    },
    reason: mismatch.length ? `ENGINE4_${mismatch.map(up).join("_")}_NOT_ENGINE3` : evidenceOk ? null : "ENGINE4_COMPLETED_BAR_EVIDENCE_INVALID",
  };
}

/** Engine 3 v8 record -> receipt. */
export function engine3Receipt(v8, identity, { nowMs } = {}) {
  if (!v8 || typeof v8 !== "object") return { receipt: null, reason: "ENGINE3_V8_MISSING" };
  const asOf = num(v8.asOfMs);
  const go = v8.go && typeof v8.go === "object" ? v8.go : {};
  return {
    receipt: {
      source: SOURCES.engine3,
      identity: { ...identity },
      healthy: v8.healthy === true && v8.ok !== false,
      stale: asOf === null || nowMs - asOf > RECEIPT_MS || asOf > nowMs + 1000,
      completedEvidence: num(go.startMs) !== null,
      publishedAtMs: asOf === null ? null : Math.min(asOf, nowMs),
      lastCompletedAtMs: num(go.startMs),
      validUntilMs: asOf === null ? null : asOf + RECEIPT_MS,
      go: go.active === true,
      entryOk: v8.entryOk === true,
      direction: go.active === true ? up(go.side) : up(v8.call),
    },
    reason: null,
  };
}

/** Engine 26 candidate + kill switch -> what Engine 6 can see of the inherited safety this early in the cycle. */
export function safetyReceipt({ identity, candidate, killSwitch, nowMs }) {
  const reasons = [];
  if (killSwitch) reasons.push("ENGINE8_KILL_SWITCH_ACTIVE");
  if (!candidate?.candidateId || !candidate?.zoneId) reasons.push("ENGINE26A_CANDIDATE_MISSING");
  else if (String(candidate.candidateId) !== String(identity?.candidateId) || String(candidate.zoneId) !== String(identity?.zoneId)) reasons.push("ENGINE26_CANDIDATE_NOT_ENGINE3_CANDIDATE");
  if (candidate?.candidateInvalidated === true || candidate?.locationInvalidated === true || candidate?.terminal === true || candidate?.active === false) {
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

/** The working (or fill-pending) order in the Engine 8 working-order store, or null. */
function activeWorkingOrder(store) {
  const orders = store?.orders && typeof store.orders === "object" ? Object.values(store.orders) : [];
  return orders.find((o) => o?.status === "WORKING" || o?.status === "FILL_PENDING") ?? null;
}

/**
 * Fill hand-off to Engine 3 v8 (#446 Q3): the newest working-order fill, as { goStartMs, filled, filledAtMs }.
 * v8 counts it only for the GO that started at goStartMs and only inside that GO's 60 min.
 */
export function v8FillFromStore(store) {
  try {
    const orders = store?.orders && typeof store.orders === "object" ? Object.values(store.orders) : [];
    const filled = orders
      .filter((o) => (o?.status === "FILLED" || o?.status === "FILL_PENDING") && num(o?.fill?.barCloseMs) !== null && goStartMsOfKey(o.goKey) !== null)
      .sort((a, b) => b.fill.barCloseMs - a.fill.barCloseMs)[0];
    return filled ? { goStartMs: goStartMsOfKey(filled.goKey), filled: true, filledAtMs: filled.fill.barCloseMs, goKey: filled.goKey } : null;
  } catch {
    return null;
  }
}

/**
 * Engine 6 v2, one cycle. Pure; never throws.
 * @param engine3V8  confluence.context.reaction.engine3V8 (this cycle)
 * @param engine4V8  confluence.context.volume.engine4V8 (this cycle)
 * @param engine29Feed the same Engine 29 feed Engine 3 v8 read
 * @param candidate  Engine 26 location candidate
 * @param livePrice  live ES price this cycle
 * @param store      Engine 8 working-order store (read only)
 * @param openTradeDirection LONG / SHORT when a Strategy 1 PAPER trade is open
 * @returns record { action: MARKET_ALLOW | LIMIT_ALLOW | STAND_DOWN | HOLD_WORKING | CANCEL_WORKING, ... }
 */
export function decideEngine6V2({ engine3V8 = null, engine4V8 = null, engine29Feed = null, candidate = null, livePrice = null,
  store = null, openTradeDirection = null, killSwitch = false, nowMs = null, engine4Memory = false, engine4MemoryOptions = null } = {}) {
  const now = num(nowMs);
  const out = {
    schema: ENGINE6_V2_RECORD_SCHEMA, version: ENGINE6_V2_VERSION, flag: ENGINE6_V2_FLAG, evaluatedAtMs: now,
    evaluatedAt: now === null ? null : new Date(now).toISOString(),
    action: "STAND_DOWN", entryType: null, side: null, goKey: null, limitPrice: null, entryArea: null, livePrice: num(livePrice),
    priceVsEntryArea: null, expiresAtMs: null, visitId: null, identity: null, workingGoKey: null,
    cancelReason: null, cancelDetail: null, marketVote: null, activeMove: null, reasons: [], evaluation: null, engine4Memory: null,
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

    const am = activeMoveReceipt(engine29Feed, { nowMs: now });
    out.activeMove = am.receipt ? { state: am.receipt.state, phase: am.receipt.phase, fresh: am.receipt.healthy, reason: am.reason } : { reason: am.reason };
    const runningAgainst = (s) => Boolean(am.receipt) && am.receipt.healthy && am.receipt.phase === "RUNNING"
      && now <= am.receipt.validUntilMs && am.receipt.state === (s === "LONG" ? "DOWN" : s === "SHORT" ? "UP" : "-");

    // ---- a working limit exists: hold it or cancel it (cancel = the GO ended or the trade is no longer allowed) ----
    const working = activeWorkingOrder(store);
    if (working) {
      out.workingGoKey = working.goKey ?? null;
      const cancel = (reason, detail = null) => Object.assign(out, { action: "CANCEL_WORKING", goKey: working.goKey, side: working.side ?? out.side, cancelReason: reason, cancelDetail: detail });
      if (working.status === "FILL_PENDING") { out.action = "HOLD_WORKING"; out.goKey = working.goKey; out.reasons.push("FILL_BEING_BOOKED"); return out; }
      if (killSwitch) return cancel("KILL_SWITCH");
      if (!v8) return cancel("ENGINE3_V8_MISSING");
      if (!go || go.active !== true) return cancel(go?.lastEnded?.reason ?? "GO_ENDED", go?.lastEnded ? `GO ended ${go.lastEnded.reason ?? ""}`.trim() : null);
      if (str(go.key) !== str(working.goKey)) return cancel("GO_REPLACED", `new GO ${go.key}`);
      if (runningAgainst(working.side)) return cancel("OPPOSES_RUNNING_ACTIVE_MOVE", `Active Move ${am.receipt.state} RUNNING`);
      if (v8.healthy === true && v8.entryOk !== true) return cancel("ENGINE3_CAGE_BLOCKS_SIDE");
      const e4side = up(engine4V8?.side);
      const e4Opp = (working.side === "LONG" && e4side === "SELLERS") || (working.side === "SHORT" && e4side === "BUYERS");
      if (e4Opp && String(engine4V8?.visitId ?? "") === String(identity.visitId ?? "")) return cancel("ENGINE4_OPPOSITE", `Engine 4 ${e4side}`);
      const saf = safetyReceipt({ identity, candidate, killSwitch, nowMs: now });
      if (saf.reasons.includes("ENGINE26_CANDIDATE_TERMINAL_OR_INVALID")) return cancel("ENGINE26_CANDIDATE_TERMINAL_OR_INVALID");
      out.action = "HOLD_WORKING"; out.goKey = working.goKey; out.reasons.push("LIMIT_WORKING");
      // A data hiccup on Engine 3 holds the order; its 60-min expiry (Engine 8) still bounds it.
      if (v8.healthy !== true) out.reasons.push("ENGINE3_V8_UNHEALTHY_HOLDING_TO_EXPIRY");
      return out;
    }

    // ---- a new entry ----
    if (!v8) return deny("ENGINE3_V8_MISSING");
    if (!out.side || !out.goKey) return deny("ENGINE3_NO_ACTIVE_GO");
    if (openTradeDirection) return deny("OPEN_TRADE");
    const used = store?.orders && typeof store.orders === "object" ? store.orders[out.goKey] : null;
    if (used) return deny("GO_ALREADY_ORDERED");

    const e3 = engine3Receipt(v8, identity, { nowMs: now });
    let e4Read = engine4V8;
    if (engine4Memory === true) {
      const m = engine4FromMemory(engine4V8, out.side, identity, now, engine4MemoryOptions ?? {});
      out.engine4Memory = { engine4Source: m.source, engine4MemoryAtMs: m.atMs ?? null, reason: m.reason, used: Boolean(m.use) };
      if (m.use) e4Read = m.use;
    }
    const e4 = engine4Receipt(e4Read, identity, { nowMs: now });
    const saf = safetyReceipt({ identity, candidate, killSwitch, nowMs: now });
    const input = {
      schema: INPUT_SCHEMA, asOfMs: now, identity,
      engine3: e3.receipt, engine4: e4.receipt, safety: saf.receipt, activeMove: am.receipt, liveTenMinute: null,
    };
    const ev = evaluateDirectionPermission(input);
    out.evaluation = ev;
    out.marketVote = ev.marketVote;
    if (ev.decision !== "WOULD_ALLOW") return deny(...ev.reasonCodes, ...saf.reasons, e4.reason);
    // Belt and braces: the one market rule, checked here too.
    if (runningAgainst(out.side)) return deny("OPPOSES_RUNNING_ACTIVE_MOVE");

    // ---- the order rule at the GO, on live price ----
    const pv = priceVsEntryArea(out.side, livePrice, out.entryArea);
    out.priceVsEntryArea = pv;
    out.expiresAtMs = num(go.startMs) !== null ? go.startMs + V8_CONFIG.goMaxNoFillMin * MIN : null;
    out.reasons.push(...ev.reasonCodes);
    if (out.engine4Memory?.used) out.reasons.push("ENGINE4_FROM_MEMORY");
    if (pv === "INSIDE") {
      Object.assign(out, { action: "MARKET_ALLOW", entryType: ENGINE6_V2_ENTRY_TYPES.MARKET });
      return out;
    }
    if (pv === "BEYOND_FAVORABLE") {
      const limit = limitAtEdge(out.side, out.entryArea);
      if (limit === null || out.expiresAtMs === null) return deny("LIMIT_PRICE_OR_EXPIRY_UNKNOWN");
      Object.assign(out, { action: "LIMIT_ALLOW", entryType: ENGINE6_V2_ENTRY_TYPES.LIMIT, limitPrice: limit });
      return out;
    }
    if (pv === "BEYOND_AGAINST") return deny("PRICE_MOVED_AGAINST_NO_ORDER");
    return deny("LIVE_PRICE_OR_ENTRY_AREA_UNKNOWN");
  } catch (e) {
    out.action = "STAND_DOWN";
    out.reasons.push("ENGINE6_V2_ERROR");
    out.error = String(e?.message ?? e).slice(0, 200);
    return out;
  } finally {
    out.reasons = uniq(out.reasons);
  }
}

/**
 * The record in the shape the Engine 8 working-order step reads (confluence.context.reaction.engine6GoLimit).
 * LIMIT_ALLOW -> RETEST_LIMIT_ALLOW; HOLD_WORKING -> RETEST_LIMIT_HOLD; CANCEL_WORKING -> RETEST_LIMIT_CANCEL;
 * MARKET_ALLOW -> MARKET_PATH; anything else -> NONE (nothing placed).
 */
export function toWorkingOrderDecision(record, { openTradeDirection = null } = {}) {
  const r = record ?? {};
  const action = r.action === "LIMIT_ALLOW" ? "RETEST_LIMIT_ALLOW" : r.action === "HOLD_WORKING" ? "RETEST_LIMIT_HOLD"
    : r.action === "CANCEL_WORKING" ? "RETEST_LIMIT_CANCEL" : r.action === "MARKET_ALLOW" ? "MARKET_PATH" : "NONE";
  return {
    version: GO_LIMIT_VERSION, source: ENGINE6_V2_VERSION, entryType: ENTRY_TYPE_RETEST_LIMIT, evaluatedAtMs: r.evaluatedAtMs ?? null,
    action, goKey: r.goKey ?? null, side: r.side ?? null, limitPrice: action === "RETEST_LIMIT_ALLOW" ? r.limitPrice ?? null : null,
    priceVsEntryArea: r.priceVsEntryArea ?? null, goActive: Boolean(r.goKey), entryArea: r.entryArea ?? null, visitId: r.visitId ?? null,
    expiresAtMs: r.expiresAtMs ?? null, cancelReason: r.cancelReason ?? null, cancelDetail: r.cancelDetail ?? null,
    openTradeDirection: openTradeDirection ?? null, workingGoKey: r.workingGoKey ?? null,
    blockers: action === "RETEST_LIMIT_ALLOW" || action === "MARKET_PATH" ? [] : [...(r.reasons ?? [])],
  };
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
export function engine6V2Permission({ env = process.env, built = null, record = null, engine26LocationCandidate = null } = {}) {
  const base = built && typeof built === "object" ? built : {};
  try {
    const r = record && typeof record === "object" ? record : null;
    const blockers = [];
    if (!r) blockers.push("ENGINE6_V2_RECORD_MISSING");
    if (!goLimitEnabled(env)) blockers.push("ENGINE6_V2_REQUIRES_GO_LIMIT_MACHINERY");
    const laneOk = (!base.laneId || base.laneId === LANE) && up(base.symbol || SYMBOL) === SYMBOL && (base.strategyId ?? STRATEGY) === STRATEGY;
    if (!laneOk) blockers.push("ENGINE6_NOT_STRATEGY1");
    const inv = base.strategy1Phase4Contract?.invalidation;
    if (!inv || inv.candidateInvalidated !== false || inv.locationInvalidated !== false) blockers.push("ENGINE6_V2_INVALIDATION_TRUTH_UNAVAILABLE");
    for (const b of Array.isArray(base.blockers) ? base.blockers : []) if (isInheritedHardBlocker(b)) blockers.push(b);
    if (base.countGate?.status && base.countGate.status !== "OK") blockers.push("COUNT_UNCERTAIN");
    if (String(env?.ENGINE8_KILL_SWITCH ?? "") === "1") blockers.push("ENGINE8_KILL_SWITCH_ACTIVE");
    const allowAction = r?.action === "MARKET_ALLOW" || r?.action === "LIMIT_ALLOW";
    if (r && !allowAction) blockers.push(...(r.reasons?.length ? r.reasons : [`ENGINE6_V2_${r.action}`]));
    const cand = engine26LocationCandidate;
    const finalBlockers = uniq(blockers);
    const approved = allowAction && finalBlockers.length === 0;
    const dir = approved ? r.side : "NONE";
    const isLimit = approved && r.action === "LIMIT_ALLOW";
    return {
      ...base,
      ...(approved ? {} : STAND_DOWN_FIELDS),
      ...(approved ? {
        decision: "FAST_INTRADAY_PAPER_ALLOW", allowed: true, paperAllowed: true, planningAllowed: true, ticketAllowed: false,
        intradayPaperLane: true, fastIntradayPaperAllow: true, standardPaperAllow: false, direction: dir,
        paperShortAllowed: dir === "SHORT", paperLongAllowed: dir === "LONG",
      } : {}),
      permissionState: approved ? (isLimit ? "ENGINE6_V2_LIMIT_ALLOW" : "ENGINE6_V2_MARKET_ALLOW") : "ENGINE6_V2_STAND_DOWN",
      candidateId: cand?.candidateId ?? base.candidateId ?? null,
      zoneId: cand?.zoneId ?? base.zoneId ?? null,
      engine3Source: "v8",
      ...(isLimit ? {
        entryType: ENTRY_TYPE_RETEST_LIMIT,
        limitPrice: r.limitPrice,
        retestLimit: { goKey: r.goKey, side: r.side, limitPrice: r.limitPrice, visitId: r.visitId ?? null, expiresAtMs: r.expiresAtMs, allowed: true, source: ENGINE6_V2_VERSION },
      } : { entryType: approved ? "MARKET" : null, retestLimit: null }),
      engine6V2: {
        version: ENGINE6_V2_VERSION, flag: ENGINE6_V2_FLAG, approved, action: r?.action ?? null, goKey: r?.goKey ?? null,
        priceVsEntryArea: r?.priceVsEntryArea ?? null, entryArea: r?.entryArea ?? null, marketVote: r?.marketVote ?? null,
        activeMove: r?.activeMove ?? null, finalDenial: !approved,
      },
      ...NO_REAL,
      blockers: finalBlockers,
      reasonCodes: uniq([ENGINE6_V2_FLAG, approved ? (isLimit ? "ENGINE6_V2_LIMIT_ALLOW" : "ENGINE6_V2_MARKET_ALLOW") : "ENGINE6_V2_STAND_DOWN",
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
