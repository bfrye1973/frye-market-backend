// Engine 28 Gear Coach — pure core (owner approved Dec 9 2026). RECORD ONLY — no trading effect.
//
// For every Strategy 1 PAPER journal event (entry fill, P1/P2/P3 exits, stop, owner adjustment) this module
// builds a point-in-time record of the ES Master meter (master score, gear, each light's score / state / cap
// reasons), how long each light and the gear had been in their current state, and the Engine 25 cockpit
// readings (market health, breadth advancing %, buy volume %, distribution).
//
// Pure functions: no network, no file access, no clock reads (time is always passed in), no order,
// journal or trading authority. The meter formula is the live route's own (esMarketMeterCore.js).

import { TF_CONFIG, computeEsMeterFromBars } from "../futuresMeter/esMarketMeterCore.js";
import { gearFromMasterScore } from "../traderView/buildTraderView.js";
import { contractExpiryMs, parseExplicitFuturesContract } from "../../providers/futuresContractSelection.js";

export const GEAR_COACH_SCHEMA = "engine28GearCoach.v1";
export const GEAR_COACH_LABEL = "RECORD ONLY — no trading effect";
export const STRATEGY1_ID = "intraday_scalp@10m";
export const DEFAULT_FROM = "2026-11-25T00:00:00Z";
export const MES_DOLLARS_PER_POINT = 5;

export const SOURCE = Object.freeze({ LIVE: "LIVE", REBUILT: "REBUILT", APPROX: "APPROX" });
export const GEARS = Object.freeze(["R", "N", "1", "2", "3", "4", "TURBO"]);
export const TF_SEC = Object.freeze({ "10m": 600, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400 });
// Light keys as the cockpit names them.
export const LIGHT_LABEL = Object.freeze({ "10m": "10m", "30m": "30m", "1h": "1H", "4h": "4H", "1d": "EOD" });
// How far back to look for the last state change (per light) and the last gear shift.
export const LOOKBACK_SEC = Object.freeze({ "10m": 2 * 86400, "30m": 3 * 86400, "1h": 5 * 86400, "4h": 15 * 86400, "1d": 60 * 86400 });
export const GEAR_LOOKBACK_SEC = 5 * 86400;
// A LIVE capture must happen within this long of the journal event; later ones are rebuilt instead.
export const LIVE_MAX_LAG_SEC = 90; // Sentinel #721: was 180
// Cockpit: hourly sector cards count only when fresh (same 90 min rule as the Engine 25 X-ray page).
export const HOURLY_FRESH_MS = 90 * 60 * 1000;

const NON_EXIT_EVENT_TYPES = new Set(["ENTRY_FILLED", "RUNNER_ARMED", "TRADE_CLOSED"]);

const text = (v) => String(v ?? "").trim();
const upper = (v) => text(v).toUpperCase();
const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const r2 = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const toMs = (v) => { const t = Date.parse(text(v)); return Number.isFinite(t) ? t : null; };

export function gearIndex(gear) {
  const i = GEARS.indexOf(gear == null ? "" : String(gear));
  return i < 0 ? null : i;
}

export function gearLabel(gear) {
  if (gear == null) return null;
  if (gear === "R") return "Reverse";
  if (gear === "N") return "Neutral";
  if (gear === "TURBO") return "Turbo";
  return `Bull ${gear}`;
}

/** LONG in R, or SHORT in Bull 1-4 / TURBO. Neutral is never "against". */
export function againstGear(side, gear) {
  const i = gearIndex(gear);
  if (i === null) return null;
  if (side === "LONG") return i === 0;
  if (side === "SHORT") return i >= 2;
  return null;
}

// ---------------- journal ----------------

export function isStrategy1PaperTrade(trade) {
  return (
    upper(trade?.accountMode) === "PAPER" &&
    text(trade?.strategyId ?? trade?.identity?.strategyId) === STRATEGY1_ID &&
    text(trade?.tradeId) !== ""
  );
}

function isExitEvent(e) {
  if (NON_EXIT_EVENT_TYPES.has(upper(e?.eventType))) return false;
  const qty = num(e?.qtyClosed ?? e?.fillQuantity);
  return qty !== null && qty > 0;
}

/** OWNER_ADJUSTMENT | STOP | BLOCK_1 | BLOCK_2 | BLOCK_3 | EXIT_OTHER */
export function classifyExit(e) {
  const exitReason = upper(e?.exitReason);
  const type = upper(e?.eventType);
  if (exitReason === "OWNER_ADJUSTMENT" || type === "OWNER_ADJUSTMENT") return "OWNER_ADJUSTMENT";
  if (exitReason === "STOP_EXIT" || upper(e?.stopReason) || /STOP/.test(type)) return "STOP";
  const m = /^BLOCK_([123])/.exec(upper(e?.blockId)) || /^BLOCK_([123])/.exec(type);
  if (m) return `BLOCK_${m[1]}`;
  return "EXIT_OTHER";
}

function exitId(e, index) {
  const id = text(e?.executionId) || text(e?.idempotencyKey) || text(e?.orderId);
  if (id) return id;
  return [upper(e?.eventType), text(e?.ts), upper(e?.blockId), text(e?.qtyClosed ?? e?.fillQuantity), index].join("~");
}

/** Journal events of one trade, oldest first: [{ key, tradeId, event, side, time, price, qty, ... }]. */
export function tradeEvents(trade) {
  const tradeId = text(trade?.tradeId);
  const side = upper(trade?.direction ?? trade?.identity?.direction) || null;
  const out = [];
  const entryMs = toMs(trade?.entry?.time);
  if (entryMs !== null) {
    out.push({ key: `${tradeId}|ENTRY_FILLED`, tradeId, event: "ENTRY_FILLED", side, time: new Date(entryMs).toISOString(), price: num(trade?.entry?.price), qty: num(trade?.entry?.qty) });
  }
  (Array.isArray(trade?.events) ? trade.events : []).forEach((e, i) => {
    if (!isExitEvent(e)) return;
    const ms = toMs(e?.ts ?? e?.eventTime ?? e?.time ?? e?.timestamp);
    if (ms === null) return;
    const event = classifyExit(e);
    out.push({
      key: `${tradeId}|${event}|${exitId(e, i)}`, tradeId, event, side, time: new Date(ms).toISOString(),
      price: num(e?.price ?? e?.exitPrice), qty: num(e?.qtyClosed ?? e?.fillQuantity),
      blockId: text(e?.blockId) || null, stopReason: text(e?.stopReason) || null,
    });
  });
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

/** Result facts read from the journal (no recompute). */
export function tradeOutcome(trade) {
  const status = upper(trade?.status) === "CLOSED" ? "CLOSED" : "OPEN";
  const points = num(trade?.summary?.realizedPoints);
  let dollars = num(trade?.summary?.realizedPnL);
  if (dollars === null && points !== null) dollars = r2(points * MES_DOLLARS_PER_POINT * (num(trade?.entry?.qty) || 1));
  const result = status !== "CLOSED" ? null : points === null ? (text(trade?.result).toUpperCase() || null) : points > 0 ? "WIN" : points < 0 ? "LOSS" : "BREAKEVEN";
  return { status, result, points, dollars };
}

// ---------------- contracts ----------------
// A trade's ES Master readings must come from the contract it traded (Sentinel #721): never mix contracts
// across a roll (ESZ6 -> ESH7 on Dec 13 2026). Contracts are compared in one form: root + month + 1-digit year.

/** "ESZ6" / "ESZ26" / "esz6" -> "ESZ6"; anything else -> null. */
export function canonContract(v) {
  const p = parseExplicitFuturesContract(String(v ?? ""));
  if (!p || !p.yearCode) return null;
  return `${p.productCode}${p.monthCode}${p.yearCode.slice(-1)}`;
}

/** The quarterly contract with the nearest last-trade time after `ms` (the route's no-override rule). */
export function expiryRuleContract(ms, product = "ES") {
  const y = new Date(ms).getUTCFullYear();
  let best = null;
  for (const year of [y, y + 1]) {
    for (const m of "HMUZ") {
      const code = `${product}${m}${String(year).slice(-2)}`;
      const exp = contractExpiryMs(code, ms);
      if (exp !== null && exp > ms && (!best || exp < best.exp)) best = { code, exp };
    }
  }
  return best ? canonContract(best.code) : null;
}

/** APPROX reasons for timeframes whose bars came from another contract than the trade's. */
export function contractIssues(tradeContract, barsContract = {}) {
  const want = canonContract(tradeContract);
  const out = [];
  for (const tf of Object.keys(TF_SEC)) {
    const got = canonContract(barsContract?.[tf]);
    if (!want || got !== want) out.push(`${LIGHT_LABEL[tf]}:CONTRACT_${got || "NONE"}_NOT_${want || "UNKNOWN"}`);
  }
  return out;
}

// ---------------- meter ----------------

function lightView(light) {
  if (!light) return { score: null, state: null, capReasons: null, ok: false, reason: "MISSING" };
  return {
    score: num(light.score),
    state: light.state ?? null,
    capReasons: light.ok ? light.reason ?? null : null,
    formula: light.formula ?? null,
    ok: light.ok === true,
    ...(light.ok ? {} : { reason: light.reason ?? null }),
  };
}

/** Master / gear / lights from a meter JSON (the live route's body). */
export function meterReading(meter) {
  const masterScore = num(meter?.master?.score);
  const gear = gearFromMasterScore(masterScore);
  const lights = {};
  for (const tf of Object.keys(TF_CONFIG)) lights[LIGHT_LABEL[tf]] = lightView(meter?.lights?.[tf]);
  return { masterScore: r2(masterScore), masterState: meter?.master?.state ?? null, gear, gearLabel: gearLabel(gear), lights };
}

function sortBars(bars) {
  return (Array.isArray(bars) ? bars : [])
    .map((b) => ({ ...b, time: num(b?.time) > 1e12 ? Math.floor(num(b.time) / 1000) : num(b?.time) }))
    .filter((b) => b.time !== null)
    .sort((a, b) => a.time - b.time);
}

/** Bars sorted once; keep them sorted for the binary searches below. */
export function prepareBars(barsByTf) {
  const out = {};
  for (const tf of Object.keys(TF_SEC)) out[tf] = barsByTf?.[tf] ? sortBars(barsByTf[tf]) : null;
  return out;
}

// Number of bars whose end (start + tf) is at or before asOfSec. bars are sorted by start time.
function completedCount(bars, tfSec, asOfSec) {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time + tfSec <= asOfSec) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Completed bars only, as of asOfSec (point-in-time), last `limit` of them. */
export function completedWindow(bars, tf, asOfSec, limit = TF_CONFIG[tf].limit) {
  if (!Array.isArray(bars)) return null;
  const n = completedCount(bars, TF_SEC[tf], asOfSec);
  return bars.slice(Math.max(0, n - limit), n);
}

function spansWeekend(fromSec, toSec) {
  for (let t = fromSec; t <= toSec; t += 6 * 3600) if (new Date(t * 1000).getUTCDay() === 6) return true;
  return false;
}

/** Why a rebuilt light may not match what the live route would have used (empty = reproducible). */
// fullHistory: the bar source holds every bar that exists for this timeframe (its first bar is the start of the
// contract's data, not the edge of our read window), so the live route had the same short history then.
export function windowIssues(tf, window, asOfSec, { fullHistory = false } = {}) {
  if (!window) return ["NO_BARS"];
  const issues = [];
  const limit = TF_CONFIG[tf].limit;
  if (window.length < limit && !fullHistory) issues.push(`SHORT_HISTORY_${window.length}_OF_${limit}`);
  const last = window[window.length - 1];
  if (last) {
    const gap = asOfSec - (last.time + TF_SEC[tf]);
    const allowed = tf === "1d" ? 4 * 86400 : TF_SEC[tf] + 65 * 60 + (spansWeekend(last.time, asOfSec) ? 51 * 3600 : 0);
    if (gap > allowed) issues.push("STALE_LAST_BAR");
  }
  return issues;
}

/** Light-only compute with a per-run cache keyed by (tf, last completed bar). */
export function makeLightCache(prepared) {
  const cache = new Map();
  return (tf, asOfSec) => {
    const bars = prepared[tf];
    if (!bars) return { light: null, lastIdx: -1, window: null };
    const n = completedCount(bars, TF_SEC[tf], asOfSec);
    const key = `${tf}|${n}`;
    if (!cache.has(key)) {
      const window = bars.slice(Math.max(0, n - TF_CONFIG[tf].limit), n);
      const light = computeEsMeterFromBars({ [tf]: window }).lights[tf];
      cache.set(key, { light, lastIdx: n - 1, window });
    }
    return cache.get(key);
  };
}

function masterFrom(lightsByTf) {
  const present = Object.fromEntries(Object.entries(lightsByTf).filter(([, l]) => l && Number.isFinite(l.score)));
  let sum = 0, w = 0;
  for (const [tf, cfg] of Object.entries(TF_CONFIG)) if (present[tf]) { sum += present[tf].score * cfg.weight; w += cfg.weight; }
  return w > 0 ? Math.round(Math.max(0, Math.min(100, sum / w)) * 100) / 100 : null;
}

/**
 * Point-in-time ES Master rebuild at asOfSec from completed bars, with the time since each light's last state
 * change and since the last gear shift (also completed bars only). Returns a meter block for a record.
 */
export function rebuildMeterAt(prepared, asOfSec, { lightAt = makeLightCache(prepared), fullHistory = {} } = {}) {
  const lights = {};
  const approxReasons = [];
  const byTf = {};
  for (const tf of Object.keys(TF_CONFIG)) {
    const { light, window } = lightAt(tf, asOfSec);
    byTf[tf] = light;
    const issues = windowIssues(tf, window, asOfSec, { fullHistory: fullHistory[tf] === true });
    for (const i of issues) approxReasons.push(`${LIGHT_LABEL[tf]}:${i}`);
    const shortButComplete = window && window.length < TF_CONFIG[tf].limit && fullHistory[tf] === true;
    lights[LIGHT_LABEL[tf]] = { ...lightView(light), barCount: window ? window.length : 0, lastBarStart: window?.length ? window[window.length - 1].time : null, ...(shortButComplete ? { note: "fewer than 260 bars exist for this contract; the live route had the same" } : {}), ...(issues.length ? { approx: issues } : {}) };
  }
  const masterScore = masterFrom(byTf);
  const gear = gearFromMasterScore(masterScore);
  return {
    masterScore, gear, gearLabel: gearLabel(gear), lights,
    since: sinceAt(prepared, asOfSec, { lightAt, current: { byTf, gear } }),
    approxReasons,
    basis: "COMPLETED_BARS_AS_OF_EVENT",
  };
}

/**
 * Minutes since each light last changed state, and since the gear last shifted (completed bars only).
 * A light can only change when one of its own bars completes; the gear when any light's bar completes.
 */
export function sinceAt(prepared, asOfSec, { lightAt = makeLightCache(prepared), current = null } = {}) {
  const cur = current || (() => {
    const byTf = {};
    for (const tf of Object.keys(TF_CONFIG)) byTf[tf] = lightAt(tf, asOfSec).light;
    return { byTf, gear: gearFromMasterScore(masterFrom(byTf)) };
  })();
  const lights = {};
  for (const tf of Object.keys(TF_CONFIG)) {
    const bars = prepared[tf];
    const now = cur.byTf[tf];
    const label = LIGHT_LABEL[tf];
    if (!bars || !now?.ok) { lights[label] = { state: now?.state ?? null, minutesSinceChange: null, reason: "NO_LIGHT" }; continue; }
    const n = completedCount(bars, TF_SEC[tf], asOfSec);
    let changedAtSec = null, prevState = null;
    for (let i = n - 2; i >= 0; i -= 1) {
      const endSec = bars[i].time + TF_SEC[tf]; // as of the moment bar i completed
      if (asOfSec - endSec > LOOKBACK_SEC[tf]) break;
      const before = lightAt(tf, endSec).light;
      if (!before?.ok) break;
      if (before.state !== now.state) { changedAtSec = bars[i + 1].time + TF_SEC[tf]; prevState = before.state; break; }
    }
    lights[label] = changedAtSec === null
      ? { state: now.state, minutesSinceChange: null, beyondLookbackMinutes: Math.round(LOOKBACK_SEC[tf] / 60) }
      : { state: now.state, previousState: prevState, changedAt: new Date(changedAtSec * 1000).toISOString(), minutesSinceChange: Math.round((asOfSec - changedAtSec) / 60) };
  }
  // Gear: step back over 10m bar completions (every light changes only on its own bar close, all multiples of 10m).
  let gearShift = { gear: cur.gear, minutesSinceShift: null, beyondLookbackMinutes: Math.round(GEAR_LOOKBACK_SEC / 60) };
  const b10 = prepared["10m"];
  if (cur.gear != null && b10) {
    const n = completedCount(b10, TF_SEC["10m"], asOfSec);
    for (let i = n - 1; i >= 0; i -= 1) {
      const t = b10[i].time; // just before 10m bar i completed (its start)
      if (asOfSec - t > GEAR_LOOKBACK_SEC) break;
      const byTf = {};
      for (const tf of Object.keys(TF_CONFIG)) byTf[tf] = lightAt(tf, t).light;
      const g = gearFromMasterScore(masterFrom(byTf));
      if (g == null) break;
      if (g !== cur.gear) {
        const at = t + TF_SEC["10m"]; // the current gear began when bar i completed
        gearShift = { gear: cur.gear, previousGear: g, shiftedAt: new Date(at * 1000).toISOString(), minutesSinceShift: Math.round((asOfSec - at) / 60), direction: gearIndex(cur.gear) > gearIndex(g) ? "UP" : "DOWN" };
        break;
      }
    }
  }
  return { basis: "COMPLETED_BARS", lights, gear: gearShift };
}

// ---------------- Engine 25 cockpit ----------------

const field = (value, extra = {}) => (value === null || value === undefined ? { value: null, status: "UNAVAILABLE", ...extra } : { value, status: "OK", ...extra });

/**
 * Cockpit readings exactly as the Engine 25 Market X-ray page shows them (frontend Engine25MarketXrayPreview):
 *   market health = /api/v1/engine25/full-dashboard headline.score (label/state)
 *   distribution  = full-dashboard participationArtifact.participation.distributionPressure.rawPressure (4h)
 *   breadth adv % = up / (up + down) over /live/hourly sectorCards (only when 11 cards, <= 90 min old)
 *   buy volume %  = advancingVolume / (advancing + declining) over the same cards
 */
export function cockpitFromLive({ fullDashboard, hourly, nowMs }) {
  const headline = fullDashboard?.headline || {};
  const dist = fullDashboard?.participationArtifact?.participation?.distributionPressure || null;
  const cards = Array.isArray(hourly?.sectorCards) ? hourly.sectorCards : [];
  const ts = hourly?.updated_at_utc || hourly?.generated_at_utc || hourly?.meta?.ts_utc || hourly?.meta?.last_run_utc || null;
  const tsMs = toMs(ts);
  const fresh = cards.length === 11 && tsMs !== null && nowMs - tsMs <= HOURLY_FRESH_MS;
  const t = cards.reduce((o, c) => ({ up: o.up + (num(c?.up) || 0), down: o.down + (num(c?.down) || 0), av: o.av + (num(c?.advancingVolume) || 0), dv: o.dv + (num(c?.decliningVolume) || 0) }), { up: 0, down: 0, av: 0, dv: 0 });
  const breadth = fresh && t.up + t.down > 0 ? r2((t.up / (t.up + t.down)) * 100) : null;
  const buyVol = fresh && t.av + t.dv > 0 ? r2((t.av / (t.av + t.dv)) * 100) : null;
  const integrated = typeof dist?.integratedState === "string" ? dist.integratedState : dist?.integratedState?.state ?? null;
  return {
    marketHealth: field(num(headline?.score), { label: headline?.label || headline?.state || null, source: "engine25/full-dashboard headline" }),
    breadthAdvPct: field(breadth, { source: "live/hourly sectorCards up/(up+down)", hourlyAsOf: ts, ...(fresh ? {} : { reason: "HOURLY_CARDS_STALE_OR_INCOMPLETE" }) }),
    buyVolumePct: field(buyVol, { source: "live/hourly sectorCards advancingVolume share", hourlyAsOf: ts, ...(fresh ? {} : { reason: "HOURLY_CARDS_STALE_OR_INCOMPLETE" }) }),
    distribution: field(num(dist?.rawPressure), { label: dist?.pressureLabel ?? null, integratedState: integrated, source: "engine25 participation distributionPressure.rawPressure (4h)" }),
  };
}

/**
 * Past events: only stored history, never a later reading.
 *   distributionHistory: Engine 25 distribution v2 history file ({ history: { "4h": [{ sourceTimestamp, pressure, label }] } })
 *   replayEngine25: engine25Context from the Replay snapshot at or before the event (or null)
 */
export function cockpitFromHistory({ eventMs, distributionHistory = null, replayEngine25 = null, replayAt = null }) {
  const rows = Array.isArray(distributionHistory?.history?.["4h"]) ? distributionHistory.history["4h"] : [];
  let row = null;
  for (const r of rows) { const t = toMs(r?.sourceTimestamp); if (t !== null && t <= eventMs && (!row || t >= toMs(row.sourceTimestamp))) row = r; }
  const mhScore = num(replayEngine25?.marketHealth?.score ?? replayEngine25?.score);
  const unavailable = (why) => ({ value: null, status: "UNAVAILABLE", reason: why });
  return {
    marketHealth: mhScore === null
      ? unavailable("NO_STORED_HISTORY")
      : { value: mhScore, status: "APPROX", label: replayEngine25?.marketHealth?.regime ?? replayEngine25?.regime ?? null, source: "Replay snapshot engine25Context market health (not the cockpit headline composite)", asOf: replayAt },
    breadthAdvPct: unavailable("NO_STORED_HISTORY"),
    buyVolumePct: unavailable("NO_STORED_HISTORY"),
    distribution: row
      ? { value: num(row.pressure), status: "OK", label: row.label ?? null, source: "engine25 distribution v2 history (4h)", asOf: row.sourceTimestamp }
      : unavailable("NO_STORED_HISTORY"),
  };
}

// ---------------- records & summary ----------------

export function buildRecord({ ev, source, capturedAt, meter, since, cockpit, approxReasons = [], extra = {} }) {
  return {
    key: ev.key, tradeId: ev.tradeId, event: ev.event, side: ev.side, price: ev.price, qty: ev.qty, time: ev.time,
    ...(ev.blockId ? { blockId: ev.blockId } : {}), ...(ev.stopReason ? { stopReason: ev.stopReason } : {}),
    source, capturedAt,
    lagSec: source === SOURCE.LIVE ? Math.round((toMs(capturedAt) - toMs(ev.time)) / 1000) : null,
    masterScore: meter?.masterScore ?? null, gear: meter?.gear ?? null, gearLabel: gearLabel(meter?.gear ?? null),
    againstGear: ev.event === "ENTRY_FILLED" ? againstGear(ev.side, meter?.gear ?? null) : null,
    lights: meter?.lights ?? null,
    since: since ?? null,
    cockpit: cockpit ?? null,
    ...(approxReasons.length ? { approxReasons } : {}),
    ...extra,
  };
}

/** Per trade: entry record + exit records; summary by gear at entry x side; gear change; trades against the gear. */
export function summarize(records, trades, { exclude = [] } = {}) {
  const byTrade = new Map();
  for (const r of Object.values(records || {})) {
    if (!byTrade.has(r.tradeId)) byTrade.set(r.tradeId, []);
    byTrade.get(r.tradeId).push(r);
  }
  const excluded = new Set(exclude);
  const rows = [];
  for (const t of trades) {
    const recs = (byTrade.get(t.tradeId) || []).sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const entry = recs.find((r) => r.event === "ENTRY_FILLED") || null;
    const exits = recs.filter((r) => r.event !== "ENTRY_FILLED");
    const lastExit = exits[exits.length - 1] || null;
    const ei = gearIndex(entry?.gear), xi = gearIndex(lastExit?.gear);
    const change = ei !== null && xi !== null && t.status === "CLOSED" ? xi - ei : null;
    rows.push({
      ...t,
      excludedFromSummary: excluded.has(t.tradeId),
      gearAtEntry: entry?.gear ?? null, gearAtExit: t.status === "CLOSED" ? lastExit?.gear ?? null : null,
      gearChangeSteps: change,
      gearChangeWithTradeSteps: change === null ? null : t.side === "SHORT" ? -change : change,
      againstGear: entry?.againstGear ?? null,
      entry, exits,
    });
  }
  const bucket = () => ({ trades: 0, wins: 0, losses: 0, winRatePct: null, dollars: 0 });
  const byGear = {};
  const counted = rows.filter((r) => r.status === "CLOSED" && !r.excludedFromSummary && r.gearAtEntry != null && (r.side === "LONG" || r.side === "SHORT"));
  for (const r of counted) {
    byGear[r.gearAtEntry] = byGear[r.gearAtEntry] || { LONG: bucket(), SHORT: bucket() };
    const b = byGear[r.gearAtEntry][r.side];
    b.trades += 1;
    if (r.result === "WIN") b.wins += 1;
    if (r.result === "LOSS") b.losses += 1;
    b.dollars = r2(b.dollars + (r.dollars || 0));
  }
  for (const g of Object.values(byGear)) for (const b of Object.values(g)) b.winRatePct = b.trades ? r2((b.wins / b.trades) * 100) : null;
  const changes = counted.map((r) => r.gearChangeSteps).filter((x) => x !== null);
  const withTrade = counted.map((r) => r.gearChangeWithTradeSteps).filter((x) => x !== null);
  const avg = (xs) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const against = counted.filter((r) => r.againstGear === true);
  const sources = {};
  for (const r of Object.values(records || {})) sources[r.source] = (sources[r.source] || 0) + 1;
  return {
    trades: rows,
    summary: {
      closedTradesCounted: counted.length,
      excludedTrades: rows.filter((r) => r.excludedFromSummary).map((r) => r.tradeId),
      byGearAtEntry: Object.fromEntries(GEARS.filter((g) => byGear[g]).map((g) => [g, byGear[g]])),
      avgGearChangeSteps: avg(changes),
      avgGearChangeWithTradeSteps: avg(withTrade),
      gearChangeNote: "Steps on R, N, 1, 2, 3, 4, TURBO from entry to the last exit. 'With trade' counts a rise as + for LONG and a fall as + for SHORT.",
      openedAgainstGear: { count: against.length, wins: against.filter((r) => r.result === "WIN").length, dollars: r2(against.reduce((a, r) => a + (r.dollars || 0), 0)), tradeIds: against.map((r) => r.tradeId) },
      againstGearRule: "LONG opened in R, or SHORT opened in Bull 1-4 / TURBO. Neutral is never against.",
      recordsBySource: sources,
    },
  };
}
