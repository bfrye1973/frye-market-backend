// Engine 22: Minute (iii) UP candidate + Submicro 1 up / Submicro 2 down cards (owner 2026-12-08 06:12 AZ: "put next levels to look for
// in minute 3 up and submicro 1 up in strategy card"). From RECOUNT_1208_UTC (13:12Z); earlier views unchanged.
//   Extension targets: low + length x ratio from the established Fib engine (buildMicroW2W3TransitionFibs: 1.0 / 1.272 / 1.618 / 2.0);
//   2.618 (not in that engine's list) uses the same rule and rounding, tick(low + length x 2.618).
//   Submicro 2 running low: the owner low-so-far point, then every CLOSED 10m bar after the owner bar that prints a lower low (same
//   step rules as the Minute (ii) C running low, runningLowStepsV1; a step exists only from its bar close, never backdated). Submicro 2
//   retrace levels are TOUCHED by the first step that reached them (touchedAt = that bar's close). The "NEXT: Submicro 3 up" targets
//   are recomputed from the running low. A 10m close below the hard limit (Submicro 1 start) = Submicro 1 broken: Minute (ii) C not done.
// Pure: no I/O, never throws on bad input (returns null). Research only: noExecution, noPermissionCreated; never buy / sell wording.
import buildMicroW2W3TransitionFibs from "../microV2/buildMicroW2W3TransitionFibs.js";
import {runningLowStepsV1} from "./minuteW2CWaveEndV1.js";

export const MINUTE_III_FROM_UTC = "2026-12-08T13:12:00Z";
export const MINUTE_W3_CANDIDATE_STAGE = "W3_UP_CANDIDATE_AFTER_W2_C_END";
export const SUBMICRO_W2_IN_W3_STAGE = "W2_DOWN_AFTER_W1_UP_CANDIDATE";
export const NEXT_TARGET_RATIOS = Object.freeze([1, 1.272, 1.618, 2, 2.618]);
// Owner 2026-12-08 15:03 AZ ("update strategy cards subminute"; WAVE_RULES P14), from 22:03Z: Subminute A-B-C after the Minute (ii) low,
// Subminute (1) up from (C), Subminute (2) down in motion (same card shape and running-low rules as the Submicro 2 card). The old Submicro
// 1 / 2 count is superseded: the Submicro card is neutral (no live levels, no kill line) from then on.
export const SUBMINUTE_W2_STAGE = "W2_DOWN_AFTER_W1_UP_AFTER_ABC_CANDIDATE";
export const SUBMICRO_SUPERSEDED_STAGE = "SUPERSEDED_BY_SUBMINUTE_ABC";
const RUNNING_W2_STAGES = new Set([SUBMICRO_W2_IN_W3_STAGE, SUBMINUTE_W2_STAGE]);
const BAR = 600000;
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const tick = v => Math.round(v / 0.25) * 0.25;
const f2 = x => Number(x).toFixed(2);
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
const keyOf = r => "e" + String(Math.round(r * 1000));

// low + (w1High - origin) x ratio for each ratio; null when the inputs do not make a valid W1 / W2.
export function extensionTargetsV1({origin, w1High, w2Low, ratios = NEXT_TARGET_RATIOS, levelType = "EXTENSION_FROM_LOW"} = {}) {
  if (![origin, w1High, w2Low].every(x => fin(x) !== null) || !(w1High > origin) || !(w2Low < w1High)) return null;
  const fibs = buildMicroW2W3TransitionFibs({
    canonicalState: {activeWave: "W3", countId: "engine22.extensionTargetsV1", origin: {price: origin},
      waves: {W1: {lockedAnchor: w1High}, W2: {lockedAnchor: w2Low, lifecycle: "COMPLETE"}, W3: {lifecycle: "DEVELOPING"}}},
  });
  if (!fibs?.available) return null;
  const len = w1High - origin;
  const engine = new Map((fibs.w3Up?.levels ?? []).map(l => [Number(l.label), l.price]));
  return ratios.map(r => {
    const fromEngine = engine.has(r);
    return {key: keyOf(r), ratio: r, label: r.toFixed(3), price: fromEngine ? engine.get(r) : tick(w2Low + len * r), status: "WATCH", provisional: true,
      touchEvidenceAvailable: false, touchEvidenceType: null, levelType, notWaveEnding: true,
      fibSource: fromEngine ? "engine22.microW2W3TransitionFibs.v1" : "SAME_RULE_LOW_PLUS_LENGTH_X_RATIO"};
  });
}

// Context of the Submicro 2 (or, from 12/08 22:03Z, the Subminute (2)) running low from the card (null when the card is not this stage).
export function submicro2ContextV1(card) {
  if (!card || !RUNNING_W2_STAGES.has(card.stage)) return null;
  const seed = fin(card.w2LowSoFar?.price), seedClose = Date.parse(card.w2LowSoFar?.barCloseUtc ?? "");
  const lo = fin(card.w1?.low?.price), hi = fin(card.w1?.high?.price), kill = fin(card.killRule?.price);
  if (seed === null || !Number.isFinite(seedClose) || lo === null || hi === null || kill === null || !(lo < seed && seed < hi)) return null;
  return {seed, seedStartMs: seedClose - BAR, seedCloseMs: seedClose, kill, w1Low: lo, w1High: hi, ...(card.stage === SUBMINUTE_W2_STAGE ? {degree: "subminute"} : {})};
}
export const submicro2StoreIdV1 = ctx => JSON.stringify(["e22", ctx.degree === "subminute" ? "subminuteW2AfterAbcLow" : "submicroW2InMinuteIiiLow",
  {seed: ctx.seed, seedCloseUtc: iso(ctx.seedCloseMs), w1Low: ctx.w1Low, w1High: ctx.w1High}]);

// Running low, touches and the Submicro 3 targets. Returns {low, steps, killed, levelTouch(price), next, store} or null.
export function evaluateSubmicro2V1({card = null, bars10m = [], now = null, stored = null} = {}) {
  const ctx = submicro2ContextV1(card);
  if (!ctx || !Number.isFinite(now) || now < Date.parse(MINUTE_III_FROM_UTC)) return null;
  const {steps, kill, store} = runningLowStepsV1({ctx, bars10m, now, stored});
  const visible = steps.filter(s => Date.parse(s.closeUtc) <= now);
  const seedPoint = {price: ctx.seed, barStartUtc: iso(ctx.seedStartMs), closeUtc: iso(ctx.seedCloseMs), source: "OWNER_SUBMICRO_2_LOW_SO_FAR"};
  const points = [seedPoint, ...visible];
  const low = points[points.length - 1];
  const killed = kill && Date.parse(kill.closeUtc) <= now ? kill : null;
  const levelTouch = price => {
    const hit = points.find(x => x.price <= price);
    if (!hit || hit.source === "OWNER_SUBMICRO_2_LOW_SO_FAR") return null;
    return {touchedAt: hit.closeUtc, touchedAtUtc: hit.closeUtc, touchObservedAtUtc: hit.closeUtc, touchBarStartUtc: hit.barStartUtc, low: hit.price};
  };
  const len = tick(ctx.w1High - ctx.w1Low);
  const belowLimit = low.price < ctx.w1Low;
  const levels = belowLimit ? [] : extensionTargetsV1({origin: ctx.w1Low, w1High: ctx.w1High, w2Low: low.price, levelType: "NEXT_W3_UP_FROM_W2_LOW_SO_FAR"}) ?? [];
  const next = {fromLow: low.price, fromLowAtUtc: low.closeUtc, fromLowSource: low.source, length: len, levels,
    ...(belowLimit ? {notValid: true, notValidLabel: `Submicro 2 low ${f2(low.price)} is below the Submicro 1 start ${f2(ctx.w1Low)}: no Submicro 3 targets`} : {})};
  const cLow = {price: low.price, barStartUtc: low.barStartUtc, touchedAt: low.closeUtc, source: low.source, steps: visible.length,
    ownerPoint: {price: ctx.seed, closeUtc: iso(ctx.seedCloseMs)}, rule: "min of the owner Submicro 2 low-so-far point and closed 10m lows after it (point in time)"};
  return {low: cLow, killed, levelTouch, next, store};
}

// Owner line 12/08 (Sentinel #681 finding 6): the Minute (ii) C low 7209.50 is both the Minute (iii) MUST HOLD line and the Submicro 2 hard
// limit. One evaluation for both cards, on closed 10m bars that start at or after the C-low bar close:
//   WICK : first bar with a LOW below the line (close at or above) -> "hard limit breached by wick" flag, Submicro 3 targets hidden.
//   CLOSE: first bar with a CLOSE below the line -> Minute (ii) C not done (mustHold BROKEN, Submicro 1 broken).
// Events exist only from their bar close (never backdated) and persist in the touch store (never revert); a CLOSE event is stored only
// 60 s after its bar close (a revised bar in that minute leaves nothing behind).
export const C_LOW_BREACH_CLOSE_FINAL_SEC = 60;
export const C_LOW_BREACH_STATES = Object.freeze({OK: "HOLDING", WICK: "BREACHED_BY_WICK", CLOSE: "BROKEN"});
export const cLowBreachStoreIdV1 = ({line, fromMs}) => JSON.stringify(["e22", "minuteIiiCLowBreach", {line, fromUtc: iso(fromMs)}]);
export function cLowBreachV1({line = null, fromMs = null, bars10m = [], now = null, stored = null} = {}) {
  if (fin(line) === null || !Number.isFinite(fromMs) || !Number.isFinite(now)) return null;
  const barMs = b => { const raw = b?.time ?? b?.timestamp ?? b?.t; const p = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
    return Number.isFinite(p) ? (p < 1e11 ? p * 1000 : p) : NaN; };
  const bars = (Array.isArray(bars10m) ? bars10m : []).map(x => ({t: barMs(x), l: fin(Number(x?.low ?? x?.l)), c: fin(Number(x?.close ?? x?.c))}))
    .filter(x => Number.isFinite(x.t) && x.t >= fromMs && x.t + BAR <= now && x.l !== null && x.c !== null).sort((x, y) => x.t - y.t);
  const ev = (x, v) => (x ? {barStartUtc: iso(x.t), closeUtc: iso(x.t + BAR), [v]: v === "low" ? x.l : x.c, source: "ES_10M_COMPLETED_OHLC"} : null);
  const ok = (e, v) => e && typeof e === "object" && fin(e[v]) !== null && e[v] < line && Date.parse(e.barStartUtc) >= fromMs && Date.parse(e.closeUtc) === Date.parse(e.barStartUtc) + BAR;
  const early = (x, y) => (!x ? y : !y ? x : Date.parse(x.barStartUtc) <= Date.parse(y.barStartUtc) ? x : y);
  const wickAll = early(ok(stored?.wick, "low") ? stored.wick : null, ev(bars.find(x => x.l < line), "low"));
  const closeAll = early(ok(stored?.close, "close") ? stored.close : null, ev(bars.find(x => x.c < line), "close"));
  const vis = e => (e && Date.parse(e.closeUtc) <= now ? e : null);
  const wick = vis(wickAll), close = vis(closeAll);
  // Sentinel #672: a close event is stored (permanent) only C_LOW_BREACH_CLOSE_FINAL_SEC after its bar close, because a bar can still
  // be revised just after it closes (same rule as the count gate's kill finalisation). Until then it shows from the close but is not kept.
  const closeFinal = closeAll && now - Date.parse(closeAll.closeUtc) >= C_LOW_BREACH_CLOSE_FINAL_SEC * 1000 ? closeAll : null;
  return {line, state: close ? C_LOW_BREACH_STATES.CLOSE : wick ? C_LOW_BREACH_STATES.WICK : C_LOW_BREACH_STATES.OK, wick, close,
    store: {...(wickAll ? {wick: wickAll} : {}), ...(closeFinal ? {close: closeFinal} : {})}};
}

// P5 completion levels of a correction end E (owner 12/08 decision 2), mirrored for an UP first move: status from the running low of the
// child wave 2 and the must-hold breach (cLowBreachV1 result). TOUCHED = the running low reached the best zone (0.5 - 0.618 of the first
// move); DEEP = past 0.786 (still allowed); BREACHED_BY_WICK / BROKEN from the must hold; CROSSED = a closed 10m bar closed above the end of
// the first move after the running low (never "confirmed": the owner's confirm line is separate). Otherwise HOLDING.
export function completionLevelsStatusV1({levels = null, runningLow = null, breach = null, crossedBy = null} = {}) {
  if (!levels || fin(levels.mustHold?.price) === null) return null;
  if (breach?.state === C_LOW_BREACH_STATES.CLOSE) return "BROKEN";
  if (breach?.state === C_LOW_BREACH_STATES.WICK) return "BREACHED_BY_WICK";
  if (crossedBy) return "CROSSED";
  const lo = fin(runningLow);
  if (lo !== null && fin(levels.deepest?.price) !== null && lo <= levels.deepest.price) return "DEEP";
  if (lo !== null && fin(levels.bestZone?.high) !== null && lo <= levels.bestZone.high) return "TOUCHED";
  return "HOLDING";
}
// First closed 10m bar that starts at or after fromMs and CLOSES above `line` (null when none, or before its close).
export function firstCloseAboveV1({line = null, fromMs = null, bars10m = [], now = null} = {}) {
  if (fin(line) === null || !Number.isFinite(fromMs) || !Number.isFinite(now)) return null;
  const barMs = b => { const raw = b?.time ?? b?.timestamp ?? b?.t; const p = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
    return Number.isFinite(p) ? (p < 1e11 ? p * 1000 : p) : NaN; };
  const hit = (Array.isArray(bars10m) ? bars10m : []).map(x => ({t: barMs(x), c: fin(Number(x?.close ?? x?.c))}))
    .filter(x => Number.isFinite(x.t) && x.t >= fromMs && x.t + BAR <= now && x.c !== null).sort((x, y) => x.t - y.t).find(x => x.c > line);
  return hit ? {barStartUtc: iso(hit.t), closeUtc: iso(hit.t + BAR), close: hit.c, source: "ES_10M_COMPLETED_OHLC"} : null;
}
