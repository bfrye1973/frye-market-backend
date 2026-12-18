// Engine 8 side of the GO limit backup: the WORKING limit order. Pure; never throws.
//
// One working order at a time, keyed by GO start + side (idempotent: a key is placed at most once, ever).
//   PLACE   Engine 6 publishes RETEST_LIMIT_ALLOW and the Engine 8 adapter built a READY order for it
//           (frozen at placement), no other working order, no open trade, kill switch off.
//   FILL    a COMPLETED 1m bar that opened at/after the placement minute trades through the limit
//           (LONG: low <= limit, SHORT: high >= limit). Fill price = the limit; fill time = that bar's close.
//   CANCEL  Engine 6 cancel (reason = go.endReason etc.), kill switch, another trade open, GO replaced, expiry
//           (backstop when Engine 6 publishes nothing: go.startedAtMs + go.maxMinutes).
// A fill that completed before the cancel was published wins (a real resting limit would have filled);
// the kill switch always wins (no new position).
// Nothing here books a fill, writes the journal or talks to a broker: FILL only marks FILL_PENDING; the Engine 8
// executor books the PAPER fill at the limit through the protected route. A WORKING order is never mirrored.
import { ENTRY_TYPE_RETEST_LIMIT, GO_LIMIT_CONFIG } from "./goLimitConfig.js";

// Orders placed on an Engine 6 v2 decision carry this authority (same string as logic/engine6/v2/engine6V2.js).
export const ENGINE6_V2_AUTHORITY = "engine6.v2";

export const WORKING_ORDER_SCHEMA = "engine8.goLimitWorkingOrder.v1";
export const ACTIVE_STATUSES = Object.freeze(["WORKING", "FILL_PENDING"]);
const num = (x) => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const iso = (ms) => (num(ms) !== null ? new Date(ms).toISOString() : null);
const fmt = (x) => (num(x) === null ? "?" : String(Math.round(x * 100) / 100));
const hhmmAz = (ms) => (num(ms) === null ? "?" : new Date(ms - 7 * 3600e3).toISOString().slice(11, 16));

export function emptyStore() {
  return { schema: WORKING_ORDER_SCHEMA, orders: {} };
}
export function activeOrder(store) {
  const orders = store?.orders && typeof store.orders === "object" ? Object.values(store.orders) : [];
  return orders.find((o) => ACTIVE_STATUSES.includes(o?.status)) ?? null;
}

/** 1m bar -> { openMs, closeMs, high, low } (time in seconds or ms). */
export function normalizeBar1m(b, barMs = GO_LIMIT_CONFIG.fillBarMs) {
  const raw = b?.time ?? b?.t ?? b?.timestamp ?? b?.startMs;
  let openMs = null;
  if (typeof raw === "number" || /^\d+(\.\d+)?$/.test(String(raw ?? ""))) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) openMs = n < 1e12 ? Math.round(n * 1000) : Math.round(n);
  } else if (raw) {
    const t = Date.parse(String(raw));
    openMs = Number.isFinite(t) ? t : null;
  }
  const high = num(b?.high ?? b?.h), low = num(b?.low ?? b?.l);
  if (openMs === null || high === null || low === null) return null;
  return { openMs, closeMs: openMs + barMs, high, low };
}

/** First completed 1m bar (opened at/after the placement minute, closed by now) that trades through the limit. */
export function findLimitFill({ order, bars1m = [], nowMs, config = GO_LIMIT_CONFIG }) {
  const limit = num(order?.limitPrice), placed = num(order?.placedAtMs), now = num(nowMs);
  if (limit === null || placed === null || now === null) return null;
  const firstOpen = Math.ceil(placed / config.fillBarMs) * config.fillBarMs; // the placement minute itself is not used
  const bars = (Array.isArray(bars1m) ? bars1m : []).map((b) => normalizeBar1m(b, config.fillBarMs))
    .filter((b) => b && b.openMs >= firstOpen && b.closeMs <= now).sort((a, b) => a.openMs - b.openMs);
  for (const b of bars) {
    const through = order.side === "LONG" ? b.low <= limit : order.side === "SHORT" ? b.high >= limit : false;
    if (through) return { price: limit, barOpenMs: b.openMs, barCloseMs: b.closeMs, barOpenTime: iso(b.openMs), barCloseTime: iso(b.closeMs), barLow: b.low, barHigh: b.high };
  }
  return null;
}

function planPrices(frozen) {
  const targets = Array.isArray(frozen?.officialTargets) ? frozen.officialTargets
    : Array.isArray(frozen?.engine9OfficialManagementPlan?.officialTargets) ? frozen.engine9OfficialManagementPlan.officialTargets : [];
  const p1 = num((targets.find((t) => String(t?.targetId) === "T1") || targets[0])?.price);
  const stop = num(frozen?.officialStopPrice ?? frozen?.engine9OfficialManagementPlan?.officialStopPrice);
  return { stop, p1 };
}

/** Watchdog texts (owner wording): "limit working @X (stop, P1, expires)", "filled", "cancelled: reason". */
export function alertFor(event, order) {
  const side = order?.side ?? "?";
  if (event === "PLACED") {
    return { title: `S1 ${side} LIMIT WORKING @${fmt(order.limitPrice)}`,
      message: `Strategy 1 PAPER ${side} limit working @${fmt(order.limitPrice)} (stop ${fmt(order.stop)}, P1 ${fmt(order.p1)}, expires ${hhmmAz(order.expiresAtMs)} AZ). Retest of the GO entry area; not filled yet. Ironbeam does not copy a working order.` };
  }
  if (event === "FILLED") {
    return { title: `S1 ${side} LIMIT FILLED @${fmt(order.fill?.price)}`,
      message: `Strategy 1 PAPER ${side} limit filled @${fmt(order.fill?.price)} on the ${hhmmAz(order.fill?.barOpenMs)} AZ 1m bar (stop ${fmt(order.stop)}, P1 ${fmt(order.p1)}). Normal management from here.` };
  }
  if (event === "CANCELLED") {
    return { title: `S1 ${side} LIMIT CANCELLED`,
      message: `Strategy 1 PAPER ${side} limit @${fmt(order.limitPrice)} cancelled: ${order.cancelReason ?? "?"}${order.cancelDetail ? ` (${order.cancelDetail})` : ""}.` };
  }
  if (event === "FILL_UNKNOWN") {
    return { title: `S1 ${side} LIMIT FILL UNKNOWN`,
      message: `Strategy 1 PAPER ${side} limit @${fmt(order.limitPrice)}: fill could not be confirmed (${order.cancelReason ?? "?"}). Check the Journal.`, priority: 1 };
  }
  if (event === "FILL_REJECTED") {
    return { title: `S1 ${side} LIMIT FILL NOT BOOKED`,
      message: `Strategy 1 PAPER ${side} limit @${fmt(order.limitPrice)} traded but Engine 8 did not book it: ${order.cancelReason ?? "?"}.`, priority: 1 };
  }
  return null;
}

/**
 * One cycle of the working order.
 * @param store     { orders } from the durable store (not mutated)
 * @param decision  Engine 6 go-limit record from this cycle's snapshot (null when missing)
 * @param engine8PaperOrder adapter result from the same snapshot (frozen at placement when READY)
 * @returns { store, events: [{ type, goKey }], changed, blockMarket, fillRequest: goKey | null }
 */
export function stepWorkingOrder({ store = null, decision = null, engine8PaperOrder = null, bars1m = [], nowMs, killSwitch = false,
  openTradeDirection = null, config = GO_LIMIT_CONFIG } = {}) {
  const next = { ...(store && typeof store === "object" ? store : emptyStore()), schema: WORKING_ORDER_SCHEMA };
  next.orders = { ...(store?.orders ?? {}) };
  const events = [];
  let changed = false;
  const now = num(nowMs);
  const put = (o) => { next.orders[o.goKey] = o; changed = true; };
  const cancel = (o, reason, detail = null) => {
    put({ ...o, status: "CANCELLED", cancelReason: reason, cancelDetail: detail, endedAtMs: now, endedAt: iso(now) });
    events.push({ type: "CANCELLED", goKey: o.goKey });
  };
  try {
    let cur = activeOrder(next);
    if (cur && cur.status === "WORKING" && cur.authority === ENGINE6_V2_AUTHORITY) {
      // Engine 6 v2 order (#960 F02/F03): it may fill only while Engine 6 v2 authorizes it. Every cycle needs a
      // fresh v2 HOLD for this exact GO; anything else cancels it with no fill. A fill counts only on a completed
      // 1m bar that opened at/after the last authorization and closed by this authorizing decision; a touch the
      // engine cannot prove was authorized is withheld (never fabricated).
      const decisionAt = num(decision?.evaluatedAtMs);
      const fresh = decisionAt !== null && now - decisionAt <= config.goRecordMaxAgeMs && decisionAt <= now + 1000;
      const authorized = fresh && decision?.authority === ENGINE6_V2_AUTHORITY && decision?.action === "RETEST_LIMIT_HOLD" && decision?.goKey === cur.goKey;
      const since = num(cur.lastAuthorizedAtMs) ?? num(cur.placedAtMs);
      const expired = num(cur.expiresAtMs) !== null && now >= cur.expiresAtMs;
      if (killSwitch) cancel(cur, "KILL_SWITCH");
      else if (openTradeDirection) cancel(cur, "ANOTHER_TRADE_OPEN", `open ${openTradeDirection} trade`);
      else if (!authorized) {
        const v2Cancel = decision?.authority === ENGINE6_V2_AUTHORITY && decision?.action === "RETEST_LIMIT_CANCEL" && decision?.goKey === cur.goKey;
        cancel(cur, v2Cancel ? decision.cancelReason ?? "ENGINE6_CANCEL" : "ENGINE6_V2_NOT_AUTHORIZED",
          v2Cancel ? decision.cancelDetail ?? null : !decision ? "no Engine 6 v2 decision" : !fresh ? "Engine 6 v2 decision not fresh" : `Engine 6 v2 ${decision.action ?? "?"}`);
      } else {
        const fill = findLimitFill({ order: { ...cur, placedAtMs: since }, bars1m, nowMs: Math.min(now, decisionAt), config });
        if (fill && (!expired || fill.barCloseMs <= cur.expiresAtMs)) {
          put({ ...cur, status: "FILL_PENDING", fill, fillDetectedAtMs: now, authorizedByDecisionAtMs: decisionAt });
          events.push({ type: "FILL_DETECTED", goKey: cur.goKey });
        } else if (expired) cancel(cur, "EXPIRED_GO_TIME_LIMIT", `expired ${iso(cur.expiresAtMs)}`);
        else {
          const nextSince = Math.floor(decisionAt / config.fillBarMs) * config.fillBarMs;
          if (nextSince > (since ?? 0)) put({ ...cur, lastAuthorizedAtMs: nextSince });
        }
      }
    } else if (cur && cur.status === "WORKING") {
      const decisionAt = num(decision?.evaluatedAtMs) ?? now;
      const cancelNow = decision?.action === "RETEST_LIMIT_CANCEL" && (decision.goKey === cur.goKey || decision.cancelReason === "GO_REPLACED");
      const otherTrade = openTradeDirection && !cur.fill;
      const fill = killSwitch ? null : findLimitFill({ order: cur, bars1m, nowMs: now, config });
      const expired = num(cur.expiresAtMs) !== null && now >= cur.expiresAtMs;
      // No expiry known and no fresh Engine 6 / v7 read: nothing bounds the order -> cancel (Sentinel #704).
      const decisionFresh = decision && num(decision.evaluatedAtMs) !== null && now - decision.evaluatedAtMs <= config.goRecordMaxAgeMs;
      const staleGo = num(cur.expiresAtMs) === null && (!decisionFresh || (decision.blockers ?? []).some((b) => String(b).startsWith("ENGINE3_V7_NOT_HEALTHY_OR_STALE")));
      if (killSwitch) cancel(cur, "KILL_SWITCH");
      else if (fill && (!cancelNow || fill.barCloseMs <= decisionAt) && (!expired || fill.barCloseMs <= cur.expiresAtMs) && !otherTrade) {
        put({ ...cur, status: "FILL_PENDING", fill, fillDetectedAtMs: now });
        events.push({ type: "FILL_DETECTED", goKey: cur.goKey });
      } else if (otherTrade) cancel(cur, "ANOTHER_TRADE_OPEN", `open ${openTradeDirection} trade`);
      else if (cancelNow) cancel(cur, decision.cancelReason ?? "ENGINE6_CANCEL", decision.cancelDetail ?? null);
      else if (expired) cancel(cur, "EXPIRED_GO_TIME_LIMIT", `expired ${iso(cur.expiresAtMs)}`);
      else if (staleGo) cancel(cur, "STALE_GO", "no expiry and no fresh Engine 3 / Engine 6 read");
      else {
        const last = (Array.isArray(bars1m) ? bars1m : []).map((b) => normalizeBar1m(b, config.fillBarMs)).filter((b) => b && b.closeMs <= now).at(-1);
        if (last && last.openMs !== cur.lastCheckedBarOpenMs) put({ ...cur, lastCheckedBarOpenMs: last.openMs });
      }
    } else if (cur && cur.status === "FILL_PENDING" && killSwitch) {
      cancel(cur, "KILL_SWITCH", "fill not booked");
    } else if (cur && cur.status === "FILL_PENDING" && num(cur.fillDetectedAtMs) !== null && now - cur.fillDetectedAtMs > config.fillConfirmMaxMs) {
      put({ ...cur, status: "FILL_UNKNOWN", cancelReason: "FILL_NOT_CONFIRMED_IN_TIME (check the Journal)", endedAtMs: now, endedAt: iso(now) });
      events.push({ type: "FILL_UNKNOWN", goKey: cur.goKey });
    }
    cur = activeOrder(next);
    // Place a new working order (never in the same cycle as an end, never twice for a key).
    const rl = engine8PaperOrder?.retestLimit;
    const v2Fresh = decision?.authority !== ENGINE6_V2_AUTHORITY
      || (num(decision?.evaluatedAtMs) !== null && now - decision.evaluatedAtMs <= config.goRecordMaxAgeMs && decision.evaluatedAtMs <= now + 1000);
    if (!cur && !events.length && !killSwitch && !openTradeDirection && v2Fresh && decision?.action === "RETEST_LIMIT_ALLOW" && rl && rl.goKey === decision.goKey
      && !next.orders[rl.goKey] && String(rl.adapterStatus ?? "").toUpperCase() === "READY_TO_CREATE_PAPER_ORDER" && rl.adapterExecutable === true
      && num(rl.limitPrice) !== null && (rl.side === "LONG" || rl.side === "SHORT")) {
      const frozenOrder = { ...engine8PaperOrder, status: rl.adapterStatus, executable: true, entryType: ENTRY_TYPE_RETEST_LIMIT, limitPrice: rl.limitPrice, goKey: rl.goKey };
      delete frozenOrder.retestLimit;
      const { stop, p1 } = planPrices(frozenOrder);
      const v2 = decision?.authority === ENGINE6_V2_AUTHORITY;
      put({ schema: WORKING_ORDER_SCHEMA, goKey: rl.goKey, side: rl.side, limitPrice: rl.limitPrice, visitId: rl.visitId ?? null, status: "WORKING",
        ...(v2 ? { authority: ENGINE6_V2_AUTHORITY, lastAuthorizedAtMs: now } : {}),
        placedAtMs: now, placedAt: iso(now), expiresAtMs: num(rl.expiresAtMs), stop, p1, lastCheckedBarOpenMs: null, fill: null,
        cancelReason: null, cancelDetail: null, endedAtMs: null, tradeId: null, alerted: [], frozenOrder });
      events.push({ type: "PLACED", goKey: rl.goKey });
    }
    // Trim history (keep active + newest).
    const all = Object.values(next.orders).sort((a, b) => (b.placedAtMs ?? 0) - (a.placedAtMs ?? 0));
    if (all.length > config.historyKeep) {
      next.orders = Object.fromEntries(all.filter((o, i) => i < config.historyKeep || ACTIVE_STATUSES.includes(o.status)).map((o) => [o.goKey, o]));
      changed = true;
    }
    const act = activeOrder(next);
    return { store: next, events, changed, blockMarket: Boolean(act), fillRequest: act?.status === "FILL_PENDING" ? act.goKey : null };
  } catch (e) {
    // Fail closed for new entries: an existing active order keeps blocking the market path.
    return { store: store ?? emptyStore(), events: [], changed: false, blockMarket: Boolean(activeOrder(store)), fillRequest: null, error: String(e?.message ?? e).slice(0, 200) };
  }
}

/**
 * Engine 8 refused the booking as a duplicate (its ledger / duplicate guard already has this key, e.g. the fill was
 * booked by an earlier run that stopped before writing FILLED). Never a rejection: confirm from the journal.
 */
export function isDuplicateFillResult(result) {
  const codes = [result?.status, result?.blocker, result?.reason, ...(Array.isArray(result?.reasonCodes) ? result.reasonCodes : [])].map((x) => String(x ?? ""));
  return result?.duplicate === true || result?.duplicateBlocked === true || result?.duplicateState?.idempotencyKeyAlreadyUsed === true
    || codes.some((c) => c === "DUPLICATE_ORDER_BLOCKED" || c === "FINAL_DUPLICATE_CHECK_FAILED" || c.startsWith("ORIGINAL_PAPER_EXECUTION_RESERVED"));
}

/** Journal trade that is this order's fill: Strategy 1 PAPER, same side, entry RETEST_LIMIT with this GO key (or at the limit after the fill bar opened). */
export function journalTradeForOrder(order, trades = []) {
  for (const t of Array.isArray(trades) ? trades : []) {
    if (String(t?.strategyId ?? "") !== "intraday_scalp@10m" || String(t?.accountMode ?? "").toUpperCase() !== "PAPER") continue;
    if (String(t?.direction ?? "").toUpperCase() !== order?.side) continue;
    const me = t?.entry?.marketEntry ?? {};
    if (me.goKey && me.goKey === order.goKey) return t;
    const at = Date.parse(t?.entry?.time ?? "");
    if (me.entryType === ENTRY_TYPE_RETEST_LIMIT && num(t?.entry?.price) === num(order.limitPrice) && Number.isFinite(at) && at >= (order.fill?.barOpenMs ?? Infinity)) return t;
  }
  return null;
}

/**
 * Record the executor's answer for a FILL_PENDING order.
 * @param journalCheck for a duplicate answer: { ok: true, trades } (journal read) or { ok: false } (could not read)
 * FILLED when booked now or confirmed in the journal; FILL_UNKNOWN when a duplicate cannot be confirmed (never
 * FILL_REJECTED for a duplicate); FILL_REJECTED only for a real refusal; transport errors retry.
 */
export function applyFillResult({ store, goKey, result, nowMs, journalCheck = null }) {
  const o = store?.orders?.[goKey];
  if (!o || o.status !== "FILL_PENDING") return { store, events: [], changed: false };
  const next = { ...store, orders: { ...store.orders } };
  if (isDuplicateFillResult(result)) {
    const t = journalCheck?.ok === true ? journalTradeForOrder(o, journalCheck.trades) : null;
    if (t) {
      next.orders[goKey] = { ...o, status: "FILLED", tradeId: t.tradeId ?? null, confirmedBy: "JOURNAL_AFTER_DUPLICATE", bookedAtMs: nowMs, endedAtMs: nowMs, endedAt: iso(nowMs) };
      return { store: next, events: [{ type: "FILLED", goKey }], changed: true };
    }
    next.orders[goKey] = { ...o, status: "FILL_UNKNOWN", cancelReason: journalCheck?.ok === true ? "DUPLICATE_NOT_FOUND_IN_JOURNAL (check the Journal)" : "DUPLICATE_JOURNAL_UNREADABLE (check the Journal)", endedAtMs: nowMs, endedAt: iso(nowMs) };
    return { store: next, events: [{ type: "FILL_UNKNOWN", goKey }], changed: true };
  }
  if (result?.ok === true && (result?.fillCreated === true || result?.orderCreated === true)) {
    next.orders[goKey] = { ...o, status: "FILLED", tradeId: result?.tradeId ?? null, bookedAtMs: nowMs, endedAtMs: nowMs, endedAt: iso(nowMs) };
    return { store: next, events: [{ type: "FILLED", goKey }], changed: true };
  }
  if (result?.transportError === true) return { store, events: [], changed: false };
  const reason = result?.blocker || result?.reason || (Array.isArray(result?.reasonCodes) ? result.reasonCodes.join(",") : null) || "ENGINE8_REJECTED";
  next.orders[goKey] = { ...o, status: "FILL_REJECTED", cancelReason: String(reason).slice(0, 160), endedAtMs: nowMs, endedAt: iso(nowMs) };
  return { store: next, events: [{ type: "FILL_REJECTED", goKey }], changed: true };
}
