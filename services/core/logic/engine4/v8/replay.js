// Engine 4 v8 replay entry point for the Strategy 1 full-chain backtest (#986, Dec 20 2026).
// Pure: inputs in, decision out. No server, clock, file or network inside; time is passed in.
// Calls the SAME decision code as live (updateVerdict / readBar / todBaseline). No second copy of the rules.
// Point in time: only 5m bars that closed at or before nowMs are used, and the time-of-day baseline only uses
// sessions before the bar's own session (todBaseline already filters `session < this session`).
// Not included (context only in live, never Engine 4's side): Engine 22 Submicro wave text, Engine 18 liquidity.
import { updateVerdict } from "./verdict.js";
import { buildTodTable } from "./volumeRead.js";
import { ENGINE4_V8_CONFIG, ENGINE4_V8_VERSION } from "./engine4V8Config.js";

export const ENGINE4_V8_REPLAY_SCHEMA = "engine4.v8.replay.v1";

/** Time-of-day table from history bars ({time: sec, volume}) that started before nowMs. Build once per day and pass it in. */
export function engine4V8ReplayTodTable(history5m = [], nowMs) {
  return buildTodTable(history5m.filter((b) => Number(b?.time) * 1000 < nowMs));
}

/**
 * One replay step.
 * @param prior    the `state` returned by the previous step of the same day (null at the start)
 * @param visit    { active: boolean, visitId, startedAtMs } — the zone visit (Engine 26 in the chain)
 * @param zone     { low, high, midline } or null
 * @param bars5m   5m bars { startMs, closeTimeMs, open, high, low, close, volume }; later bars are ignored
 * @param todTable from engine4V8ReplayTodTable (data before that day)
 * @param nowMs    replay clock
 * @returns { schema, version, side: BUYERS|SELLERS|null, read, state, reasonCodes, reason, lastBars, nextState }
 */
export function engine4V8ReplayStep({ prior = null, visit = null, zone = null, bars5m = [], todTable = null, nowMs, config = ENGINE4_V8_CONFIG }) {
  if (!Number.isFinite(nowMs)) throw new Error("engine4V8ReplayStep: nowMs is required");
  const closed = bars5m.filter((b) => Number.isFinite(b?.closeTimeMs) && b.closeTimeMs <= nowMs);
  const r = updateVerdict({ prior, visit, bars5m: closed, zone, todTable, wave: null, config });
  const v = r.view;
  const reasonCodes = [v.state, v.read !== v.state ? v.read : null, todTable ? null : "NO_TIME_OF_DAY_TABLE",
    visit?.active ? null : "NOT_AT_ZONE"].filter(Boolean);
  return {
    schema: ENGINE4_V8_REPLAY_SCHEMA, version: ENGINE4_V8_VERSION, nowMs,
    side: visit?.active ? v.side ?? null : null, // BUYERS | SELLERS | null (= NONE). Confirmed only, as live.
    read: v.read, state: v.state, developingSide: v.developingSide ?? null,
    reasonCodes, reason: v.reason,
    lastBars: (v.recentBars ?? []).slice(-2),
    lastConfirmedBySide: visit?.active ? v.lastConfirmedBySide ?? { BUYERS: null, SELLERS: null } : { BUYERS: null, SELLERS: null },
    nextState: r.state,
  };
}
