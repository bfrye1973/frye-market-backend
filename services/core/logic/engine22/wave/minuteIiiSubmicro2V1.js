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

// Context of the Submicro 2 running low from the card (null when the card is not this stage).
export function submicro2ContextV1(card) {
  if (!card || card.stage !== SUBMICRO_W2_IN_W3_STAGE) return null;
  const seed = fin(card.w2LowSoFar?.price), seedClose = Date.parse(card.w2LowSoFar?.barCloseUtc ?? "");
  const lo = fin(card.w1?.low?.price), hi = fin(card.w1?.high?.price), kill = fin(card.killRule?.price);
  if (seed === null || !Number.isFinite(seedClose) || lo === null || hi === null || kill === null || !(lo < seed && seed < hi)) return null;
  return {seed, seedStartMs: seedClose - BAR, seedCloseMs: seedClose, kill, w1Low: lo, w1High: hi};
}
export const submicro2StoreIdV1 = ctx => JSON.stringify(["e22", "submicroW2InMinuteIiiLow", {seed: ctx.seed, seedCloseUtc: iso(ctx.seedCloseMs), w1Low: ctx.w1Low, w1High: ctx.w1High}]);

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
