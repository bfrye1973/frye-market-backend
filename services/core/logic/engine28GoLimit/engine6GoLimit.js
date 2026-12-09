// Engine 6 side of the GO limit backup (flag ENGINE6_GO_LIMIT_BACKUP_ENABLED, default OFF). Pure; never throws.
//
// Reads Engine 3 v7's stable GO record (#696) and publishes ONE action per cycle:
//   NONE                    no GO, or nothing to do
//   MARKET_PATH             go INSIDE the entry area: the existing MARKET approval path decides (unchanged)
//   NO_ENTRY_BEYOND_AGAINST go BEYOND_AGAINST: no entry
//   RETEST_LIMIT_ALLOW      go BEYOND_FAVORABLE and every retest check holds: Engine 8 may keep a WORKING limit
//                           at go.limitPrice
//   RETEST_LIMIT_BLOCKED    go BEYOND_FAVORABLE but a retest check fails (blockers say which)
//   RETEST_LIMIT_HOLD       a working limit exists for this GO and it still stands
//   RETEST_LIMIT_CANCEL     a working limit exists and must go: GO ended (go.endReason), GO replaced, Engine 4 turned
//                           opposite, pullback volume RISING
// Retest checks (owner Dec 8): limit inside the zone or its approach buffer (20%) and on the trade side of the
// midline; Engine 4 not opposite; pullback volume not RISING (UNKNOWN allowed); no open trade or working order;
// one per visit.
// Authority: decides PAPER permission for a new entry only. Never touches an open trade, never places an order.
import { zoneBufferPoints } from "../engine3/v7/zoneBuffer.js";
import { GO_LIMIT_CONFIG, GO_LIMIT_VERSION, GO_LIMIT_FLAG, ENTRY_TYPE_RETEST_LIMIT, RETEST_OVERRIDABLE_BLOCKERS, goLimitEnabled } from "./goLimitConfig.js";
import { pullbackVolume } from "./pullbackVolume.js";

const num = (x) => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const up = (x) => String(x ?? "").trim().toUpperCase();
const MIN = 60000;

/** Idempotency key of a GO: start time + side (Engine 8 keeps at most one order per key). */
export function goKeyOf(go) {
  const t = num(go?.startedAtMs);
  const s = up(go?.side);
  return t !== null && (s === "LONG" || s === "SHORT") ? `GO-${t}-${s}` : null;
}

export const ES_TICK = 0.25;
/**
 * go.limitPrice is the edge of the entry area (zone + 20% buffer), often between ticks. The order price is the
 * nearest tick INSIDE the area: a LONG limit (top of the area) rounds down, a SHORT limit (bottom) rounds up.
 */
export function tickInsideArea(side, px) {
  if (px === null || px === undefined || !Number.isFinite(px)) return null;
  const t = px / ES_TICK;
  const r = side === "SHORT" ? Math.ceil(t - 1e-9) : side === "LONG" ? Math.floor(t + 1e-9) : Math.round(t);
  return Math.round(r * ES_TICK * 100) / 100;
}

/** Direction of the Strategy 1 PAPER trade that is open now (journal trades), or null. */
export function openTradeDirectionOf(trades = []) {
  try {
    for (const t of Array.isArray(trades) ? trades : []) {
      if (up(t?.status) && up(t?.status) !== "OPEN") continue;
      const d = up(t?.direction);
      if (d === "LONG" || d === "SHORT") return d;
    }
    return null;
  } catch {
    return null;
  }
}

/** Is the limit inside the zone or its approach-side buffer, and on the trade side of the midline? */
export function limitPlacement({ side, limitPrice, zone, bufferSide, config = GO_LIMIT_CONFIG }) {
  const lo = num(zone?.low), hi = num(zone?.high), px = num(limitPrice);
  if (lo === null || hi === null || px === null || !(hi > lo)) return { ok: false, reason: "LIMIT_OR_ZONE_MISSING" };
  const mid = num(zone?.midline) ?? (lo + hi) / 2;
  const band = zoneBufferPoints(hi - lo, config.bufferPctOfWidth, config.bufferMinPoints) ?? 0;
  const areaLo = up(bufferSide) === "BELOW" ? lo - band : lo;
  const areaHi = up(bufferSide) === "ABOVE" ? hi + band : hi;
  const inArea = px >= areaLo - 1e-9 && px <= areaHi + 1e-9;
  const tradeSide = side === "LONG" ? px > mid : side === "SHORT" ? px < mid : false;
  return { ok: inArea && tradeSide, inZoneOrBuffer: inArea, tradeSideOfMidline: tradeSide, band, areaLow: areaLo, areaHigh: areaHi, midline: mid,
    reason: !inArea ? "LIMIT_OUTSIDE_ZONE_AND_BUFFER" : !tradeSide ? "LIMIT_WRONG_SIDE_OF_MIDLINE" : null };
}

/** Engine 4 v8 confirmed the other side (BUYERS vs a SHORT, SELLERS vs a LONG). Missing / NONE = not opposite. */
export function engine4Opposite(side, engine4V8) {
  const s = up(engine4V8?.side);
  if (s !== "BUYERS" && s !== "SELLERS") return false;
  return side === "LONG" ? s === "SELLERS" : side === "SHORT" ? s === "BUYERS" : false;
}

/**
 * @param v7          Engine 3 v7 record (confluence.context.reaction.engine3V7); reads v7.go
 * @param engine4V8   Engine 4 v8 record (confluence.context.volume.engine4V8)
 * @param bars5m      completed 5m bars (in-process); todTable = Engine 4 v8 time-of-day table (optional)
 * @param openTradeDirection direction of the open Strategy 1 PAPER trade (null = none)
 * @param store       Engine 8 working-order store ({ orders: { [goKey]: order } }), read only here
 */
export function evaluateGoLimit({ v7 = null, engine4V8 = null, bars5m = [], todTable = null, openTradeDirection = null, store = null,
  evaluationTimeMs = null, relVolOf = null, config = GO_LIMIT_CONFIG } = {}) {
  const out = { version: GO_LIMIT_VERSION, flag: GO_LIMIT_FLAG, entryType: ENTRY_TYPE_RETEST_LIMIT, evaluatedAtMs: num(evaluationTimeMs),
    action: "NONE", goKey: null, side: null, limitPrice: null, priceVsEntryArea: null, goActive: false, zone: null, entryArea: null,
    visitId: null, expiresAtMs: null, cancelReason: null, cancelDetail: null, openTradeDirection: openTradeDirection ?? null,
    workingGoKey: null, blockers: [], placement: null, volume: null, engine4Side: engine4V8?.side ?? null };
  try {
    const now = num(evaluationTimeMs);
    const orders = store?.orders && typeof store.orders === "object" ? Object.values(store.orders) : [];
    const working = orders.find((o) => o?.status === "WORKING" || o?.status === "FILL_PENDING") ?? null;
    out.workingGoKey = working?.goKey ?? null;
    const go = v7?.go && typeof v7.go === "object" ? v7.go : null;
    const fresh = (() => {
      const t = Date.parse(v7?.evaluatedAt ?? "");
      return now !== null && Number.isFinite(t) && now - t <= config.goRecordMaxAgeMs && t <= now + 1000;
    })();
    const healthy = v7?.ok === true && v7?.health?.ok !== false && fresh;
    const key = goKeyOf(go);
    if (go) {
      Object.assign(out, { goKey: key, side: up(go.side) || null, goActive: go.active === true, limitPrice: tickInsideArea(up(go.side), num(go.limitPrice)),
        goLimitPrice: num(go.limitPrice), priceVsEntryArea: go.priceVsEntryArea ?? null,
        zone: go.zone ?? null, entryArea: go.entryArea ?? null, visitId: go.visitId ?? null,
        expiresAtMs: num(go.startedAtMs) !== null && num(go.maxMinutes) !== null ? go.startedAtMs + go.maxMinutes * MIN : null });
    }

    // ---- a working order exists: hold or cancel it ----
    if (working) {
      const sameGo = key && working.goKey === key;
      if (!healthy) {
        // No fresh v7 read: hold only while the order has a known expiry (Engine 8 enforces it); otherwise cancel.
        if (num(working.expiresAtMs) === null) return Object.assign(out, { action: "RETEST_LIMIT_CANCEL", cancelReason: "STALE_GO", cancelDetail: "no fresh Engine 3 read and no expiry", goKey: working.goKey });
        out.action = "RETEST_LIMIT_HOLD"; out.blockers.push("ENGINE3_V7_NOT_HEALTHY_OR_STALE_HOLDING"); return out;
      }
      if (!go || !sameGo) return Object.assign(out, { action: "RETEST_LIMIT_CANCEL", cancelReason: "GO_REPLACED", cancelDetail: go ? `new GO ${key}` : "no GO record", goKey: working.goKey });
      if (go.active !== true) return Object.assign(out, { action: "RETEST_LIMIT_CANCEL", cancelReason: go.endReason || "GO_ENDED", cancelDetail: go.endDetail ?? null });
      if (engine4Opposite(out.side, engine4V8)) return Object.assign(out, { action: "RETEST_LIMIT_CANCEL", cancelReason: "ENGINE4_OPPOSITE", cancelDetail: `Engine 4 ${engine4V8.side}` });
      out.volume = pullbackVolume({ bars5m, side: out.side, legStartMs: go.startedAtMs, nowMs: now, todTable, relVolOf, config });
      if (out.volume.state === "RISING") return Object.assign(out, { action: "RETEST_LIMIT_CANCEL", cancelReason: "PULLBACK_VOLUME_RISING", cancelDetail: `pullback ${out.volume.pbAvg} vs leg ${out.volume.legAvg}` });
      out.action = "RETEST_LIMIT_HOLD";
      return out;
    }

    if (!go || go.active !== true) return out;
    if (!healthy) { out.blockers.push("ENGINE3_V7_NOT_HEALTHY_OR_STALE"); return out; }
    const pv = up(go.priceVsEntryArea);
    if (pv === "INSIDE") { out.action = "MARKET_PATH"; return out; }
    if (pv === "BEYOND_AGAINST") { out.action = "NO_ENTRY_BEYOND_AGAINST"; return out; }
    if (pv !== "BEYOND_FAVORABLE") { out.blockers.push("PRICE_VS_ENTRY_AREA_UNKNOWN"); return out; }

    // ---- BEYOND_FAVORABLE: the retest checks ----
    out.placement = limitPlacement({ side: out.side, limitPrice: out.limitPrice, zone: go.zone, bufferSide: go.entryArea?.bufferSide, config });
    if (!out.placement.ok) out.blockers.push(out.placement.reason);
    if (engine4Opposite(out.side, engine4V8)) out.blockers.push("ENGINE4_OPPOSITE");
    out.volume = pullbackVolume({ bars5m, side: out.side, legStartMs: go.startedAtMs, nowMs: now, todTable, relVolOf, config });
    if (out.volume.state === "RISING") out.blockers.push("PULLBACK_VOLUME_RISING");
    if (openTradeDirection) out.blockers.push("OPEN_TRADE");
    const visitKey = go.visitId ?? key;
    if (orders.some((o) => o && (o.goKey === key || (visitKey && (o.visitId ?? o.goKey) === visitKey)))) out.blockers.push("ONE_PER_VISIT_USED");
    out.action = out.blockers.length ? "RETEST_LIMIT_BLOCKED" : "RETEST_LIMIT_ALLOW";
    return out;
  } catch (e) {
    out.action = "NONE";
    out.blockers.push("GO_LIMIT_EVALUATION_ERROR");
    out.error = String(e?.message ?? e).slice(0, 200);
    return out;
  }
}

/**
 * One cycle from the snapshot shape (called only inside the snapshot builder's ENGINE6_GO_LIMIT_BACKUP_ENABLED block):
 * reads the Engine 3 v7 record and Engine 4 v8 from the confluence, the working-order store read, and builds the
 * time-of-day table only when the pullback volume is needed. Never throws.
 */
export function evaluateGoLimitForCycle({ confluence = null, bars5m = [], todTableFn = null, openTradeDirection = null, storeRead = null, evaluationTimeMs = null } = {}) {
  try {
    const v7 = confluence?.context?.reaction?.engine3V7 ?? null;
    const store = storeRead?.status === "CORRUPT" ? null : storeRead?.store ?? null;
    const working = store?.orders && Object.values(store.orders).some((o) => o?.status === "WORKING" || o?.status === "FILL_PENDING");
    const needsVolume = v7?.go?.active === true && (v7.go.priceVsEntryArea === "BEYOND_FAVORABLE" || working);
    const out = evaluateGoLimit({ v7, engine4V8: confluence?.context?.volume?.engine4V8 ?? null, bars5m,
      todTable: needsVolume && typeof todTableFn === "function" ? todTableFn() : null, openTradeDirection, store, evaluationTimeMs });
    if (storeRead?.status === "CORRUPT") {
      out.blockers.push("GO_LIMIT_STORE_UNREADABLE");
      if (out.action === "RETEST_LIMIT_ALLOW") out.action = "RETEST_LIMIT_BLOCKED";
    }
    return out;
  } catch (e) {
    return { version: GO_LIMIT_VERSION, action: "NONE", blockers: ["GO_LIMIT_EVALUATION_ERROR"], error: String(e?.message ?? e).slice(0, 200) };
  }
}

/**
 * Engine 6 PAPER permission with the retest path. Flag OFF or anything but RETEST_LIMIT_ALLOW: the permission object
 * is returned untouched (same reference). ON + ALLOW: the stand-down permission becomes a PAPER allow with
 * entryType RETEST_LIMIT, but only when every blocker on it is one the retest path replaces (price beyond the
 * buffer, Engine 4 not confirmed / other visit). Lane, Engine 26 candidate, invalidation, target path, health
 * and stale blockers still stop it.
 */
export function applyGoLimitToPermission({ env = process.env, permission = null, goLimit = null } = {}) {
  if (!goLimitEnabled(env)) return permission;
  try {
    if (!permission || typeof permission !== "object" || goLimit?.action !== "RETEST_LIMIT_ALLOW") return permission;
    const base = permission;
    if (base.allowed === true) return permission; // the MARKET path already allows: never replaced
    const blockers = Array.isArray(base.blockers) ? base.blockers : [];
    const hard = blockers.filter((b) => !RETEST_OVERRIDABLE_BLOCKERS.includes(b));
    const v7Live = base.engine3Source === "v7";
    if (hard.length || !v7Live) {
      return { ...base, retestLimit: { ...goLimit, allowed: false, permissionBlockers: v7Live ? hard : ["ENGINE3_V7_LIVE_NOT_ENABLED", ...hard] } };
    }
    const dir = goLimit.side;
    return {
      ...base,
      decision: "FAST_INTRADAY_PAPER_ALLOW",
      allowed: true,
      paperAllowed: true,
      planningAllowed: true,
      permissionState: "RETEST_LIMIT_ALLOW",
      intradayPaperLane: true,
      fastIntradayPaperAllow: true,
      direction: dir,
      paperLongAllowed: dir === "LONG",
      paperShortAllowed: dir === "SHORT",
      entryType: ENTRY_TYPE_RETEST_LIMIT,
      limitPrice: goLimit.limitPrice,
      retestLimit: { ...goLimit, allowed: true, overriddenBlockers: blockers },
      blockers: [],
      realExecutionAllowed: false,
      executable: false,
      brokerExecutionAllowed: false,
      schwabExecutionAllowed: false,
      reasonCodes: [...new Set([...(Array.isArray(base.reasonCodes) ? base.reasonCodes : []).filter((c) => c !== "ENGINE3_V7_LIVE_STAND_DOWN"), "RETEST_LIMIT_ALLOW", "ENGINE8_WORKING_LIMIT_ONLY"])],
    };
  } catch {
    return permission;
  }
}

/**
 * Engine 8 adapter result for a retest permission: never READY for a market fill. The adapter's own status is kept
 * inside `retestLimit` so Engine 8's working-order step can freeze it at placement. Flag OFF / market permission:
 * same object back.
 */
export function wrapEngine8OrderForRetest({ env = process.env, engine8PaperOrder = null, permission = null } = {}) {
  if (!goLimitEnabled(env)) return engine8PaperOrder;
  try {
    if (!engine8PaperOrder || typeof engine8PaperOrder !== "object" || permission?.entryType !== ENTRY_TYPE_RETEST_LIMIT) return engine8PaperOrder;
    const rl = permission.retestLimit ?? {};
    return {
      ...engine8PaperOrder,
      status: "RETEST_LIMIT_WORKING_REQUESTED",
      executable: false,
      entryType: ENTRY_TYPE_RETEST_LIMIT,
      retestLimit: {
        goKey: rl.goKey ?? null, side: rl.side ?? null, limitPrice: rl.limitPrice ?? null, visitId: rl.visitId ?? null, expiresAtMs: rl.expiresAtMs ?? null,
        adapterStatus: engine8PaperOrder.status ?? null, adapterExecutable: engine8PaperOrder.executable === true,
      },
    };
  } catch {
    return engine8PaperOrder;
  }
}
