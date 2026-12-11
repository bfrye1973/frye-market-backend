// Engine 22: Submicro P14 A-B-C after the Minute (ii) low (owner 2026-12-11 06:05 AZ "i agree … have them put that in submicro strategy
// card so system knows whats going on. once thats in ai bot can start doing its job"), from P14_1211_UTC (13:05Z); WAVE_RULES P14 / P4 / P15.
// Closed-10m-bar state of the card (touch layer):
//   C low so far : the running low of closed 10m bars that start at or after the B bar close (strictly below B), stored, never backdated.
//                  C retest levels are TOUCHED by the first step that reached them (touchedAt = that bar's close).
//   Must hold A  : a 10m close below A = A-B-C void (Minute (ii) still running — watch for a new low); a wick below = flag only. Display / alerts,
//                  not the stop line (the stop line is the one owner anchor minute.w2.stop.line, read by the count gate as the kill line).
//   Close above B: P14 confirm line seen (5 waves up from C + owner confirm still needed); the bear case is weakened.
//   Stop line    : a 10m close below it, watched from the B bar close (Sentinel #726: a card already dead at its publish time is dead).
//   Hard limit   : a 10m close below the Minute (ii) hard limit (from the B bar close) = count dead, whatever the stop line is.
// Pure: no I/O, never throws on bad input (returns null). Research only: noExecution, noPermissionCreated; never buy / sell wording.
import {runningLowStepsV1} from "./minuteW2CWaveEndV1.js";
import {cLowBreachV1, firstCloseAboveV1, C_LOW_BREACH_CLOSE_FINAL_SEC} from "./minuteIiiSubmicro2V1.js";

export const SUBMICRO_P14_C_RETEST_STAGE = "P14_ABC_C_RETEST_IN_PROGRESS";
export const SUBMICRO_P14_POINTS_FAILED_STAGE = "P14_ABC_POINTS_FAILED_CHECKS";
export const MINUTE_W2_END_P14_A_STAGE = "W2_END_CANDIDATE_P14_A";
const BAR = 600000;
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");

export const p14StoreIdV1 = ({a, b, bCloseMs, stopLine, stopFromMs}) =>
  JSON.stringify(["e22", "submicroP14AbcAfterLow", {a, b, bCloseUtc: iso(bCloseMs), stopLine, stopFromUtc: iso(stopFromMs)}]);

// {cLow: {price, barStartUtc, closeUtc} | null, steps, levelTouch(price), aWick, aClose, aboveB, stop: {state, wick, close}, store} or null.
export function evaluateP14AbcV1({a = null, b = null, bCloseMs = null, stopLine = null, stopFromMs = null, hardLimit = null, bars10m = [], now = null, stored = null} = {}) {
  if (fin(a) === null || fin(b) === null || !(b > a) || !Number.isFinite(bCloseMs) || fin(stopLine) === null || !Number.isFinite(stopFromMs) || !Number.isFinite(now)) return null;
  // Running low below B from the B bar close; its "kill" = the first 10m close below A (A-B-C void).
  const ctx = {seed: b, seedCloseMs: bCloseMs, kill: a};
  const run = runningLowStepsV1({ctx, bars10m, now, stored: stored?.c ?? null});
  const steps = run.steps.filter(s => Date.parse(s.closeUtc) <= now);
  const cLow = steps.length ? steps[steps.length - 1] : null;
  const aClose = run.kill && Date.parse(run.kill.closeUtc) <= now ? run.kill : null;
  const aWickStep = steps.find(s => s.price < a) ?? null;
  const levelTouch = price => { const h = steps.find(s => s.price <= price); return h ? {touchedAt: h.closeUtc, touchedAtUtc: h.closeUtc, touchBarStartUtc: h.barStartUtc, low: h.price} : null; };
  // First 10m close above B (stored once final, like every close event).
  const rawB = stored?.aboveB && typeof stored.aboveB === "object" ? stored.aboveB : null;
  const okB = rawB && fin(rawB.close) !== null && rawB.close > b && Date.parse(rawB.barStartUtc) >= bCloseMs && Date.parse(rawB.closeUtc) === Date.parse(rawB.barStartUtc) + BAR ? rawB : null;
  const freshB = firstCloseAboveV1({line: b, fromMs: bCloseMs, bars10m, now});
  const allB = !okB ? freshB : !freshB ? okB : Date.parse(okB.barStartUtc) <= Date.parse(freshB.barStartUtc) ? okB : freshB;
  const aboveB = allB && Date.parse(allB.closeUtc) <= now ? allB : null;
  const stop = cLowBreachV1({line: stopLine, fromMs: stopFromMs, bars10m, now, stored: stored?.stop ?? null});
  const hard = fin(hardLimit) !== null ? cLowBreachV1({line: hardLimit, fromMs: bCloseMs, bars10m, now, stored: stored?.hard ?? null}) : null;
  return {cLow, steps, levelTouch, aWick: aWickStep && !aClose ? aWickStep : null, aClose, aboveB, stop, hardClose: hard?.close ?? null,
    store: {c: run.store, ...(allB && now - Date.parse(allB.closeUtc) >= C_LOW_BREACH_CLOSE_FINAL_SEC * 1000 ? {aboveB: allB} : {}), stop: stop?.store ?? {}, hard: hard?.store ?? {}}};
}
