// Engine 22: Submicro A-B-C-D-E pattern WAITING ON DIRECTION (owner 2026-12-09 10:51 AZ: "just update submicro saying were are abcde
// pattern waiting on direction no trades should be taken"), from TRIANGLE_1209_UTC (17:51Z); earlier views unchanged. Degree per the owner
// 10:06 AZ ("i never said to move to subminute. subminute should be 0 right now ... it should of been submicro"; WAVE_RULES P15).
//   The card has NO fib / retrace list and NO wave targets (nothing to trade off). Two watch lines only (owner 10:39 AZ deciding lines):
//     DOWN: a 10m close below E (owner ~7213) = triangle dead, bear case, owner recounts (a wick = flag only).
//     UP  : holds above E + 5 waves back up through 7280.50 then 7295.25 = triangle ended Minute (ii), owner recounts. This code only sees
//           the 10m closes above those lines (TOUCHED = first line, CROSSED = last line); the 5 waves and the recount are the owner's.
//   Both are watched from the 10m bar that holds the owner time (never earlier), on closed 10m bars; events persist in the touch store
//   (a close event is stored only 60 s after its bar close, like every close event) and show only from their bar close.
// Pure: no I/O, never throws on bad input (returns null). Research only: noExecution, noPermissionCreated; never buy / sell wording.
import {cLowBreachV1, firstCloseAboveV1, C_LOW_BREACH_STATES, C_LOW_BREACH_CLOSE_FINAL_SEC} from "./minuteIiiSubmicro2V1.js";

export const SUBMICRO_TRIANGLE_WAIT_STAGE = "ABCDE_TRIANGLE_WAITING_DIRECTION";
export const SUBMICRO_TRIANGLE_POINTS_FAILED_STAGE = "ABCDE_POINTS_FAILED_CHECKS";
export const SUBMINUTE_NO_COUNT_STAGE = "NO_OWNER_COUNT";
export const TRIANGLE_WATCH_STATES = Object.freeze({WATCHING: "WATCHING", WICK: C_LOW_BREACH_STATES.WICK, BROKEN: C_LOW_BREACH_STATES.CLOSE, TOUCHED: "TOUCHED", CROSSED: "CROSSED"});
const BAR = 600000;
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");

export const triangleWatchStoreIdV1 = ({eLine, through, fromMs}) => JSON.stringify(["e22", "submicroTriangleWatch", {eLine, through, fromUtc: iso(fromMs)}]);

// {down: {state, wick, close}, up: {state, events: [{price, event}]}, first: "DOWN" | "UP" | null, store} or null.
// first = the earlier decisive event (DOWN BROKEN vs UP CROSSED), by bar close.
export function triangleWatchV1({eLine = null, through = [], fromMs = null, bars10m = [], now = null, stored = null} = {}) {
  const lines = Array.isArray(through) ? through.filter(x => fin(x) !== null) : [];
  if (fin(eLine) === null || !lines.length || !Number.isFinite(fromMs) || !Number.isFinite(now)) return null;
  const down = cLowBreachV1({line: eLine, fromMs, bars10m, now, stored: stored?.down ?? null});
  if (!down) return null;
  const upStore = {};
  const events = lines.map(p => {
    const raw = stored?.up && typeof stored.up === "object" ? stored.up[String(p)] : null;
    const okSt = raw && typeof raw === "object" && fin(raw.close) !== null && raw.close > p && Date.parse(raw.barStartUtc) >= fromMs
      && Date.parse(raw.closeUtc) === Date.parse(raw.barStartUtc) + BAR ? raw : null;
    const fresh = firstCloseAboveV1({line: p, fromMs, bars10m, now});
    const all = !okSt ? fresh : !fresh ? okSt : Date.parse(okSt.barStartUtc) <= Date.parse(fresh.barStartUtc) ? okSt : fresh;
    if (all && now - Date.parse(all.closeUtc) >= C_LOW_BREACH_CLOSE_FINAL_SEC * 1000) upStore[String(p)] = all;
    return {price: p, event: all && Date.parse(all.closeUtc) <= now ? all : null};
  });
  const last = events[events.length - 1].event;
  const upState = last ? TRIANGLE_WATCH_STATES.CROSSED : events.some(e => e.event) ? TRIANGLE_WATCH_STATES.TOUCHED : TRIANGLE_WATCH_STATES.WATCHING;
  const dClose = down.close ? Date.parse(down.close.closeUtc) : Infinity, uClose = last ? Date.parse(last.closeUtc) : Infinity;
  const first = dClose === Infinity && uClose === Infinity ? null : dClose <= uClose ? "DOWN" : "UP";
  // cLowBreachV1 says HOLDING when nothing happened: a watch line says WATCHING.
  const dState = down.state === C_LOW_BREACH_STATES.OK ? TRIANGLE_WATCH_STATES.WATCHING : down.state;
  return {down: {state: dState, wick: down.wick, close: down.close}, up: {state: upState, events}, first,
    store: {down: down.store, up: upStore}};
}
