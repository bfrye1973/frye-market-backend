// Engine 3 v8 — replay entry point for the Strategy 1 backtest (#986, owner Dec 20 13:19 "I need it built now").
// Same code as live: every decision is decideV8 (decide.js). Pure: no clock, file or network inside; time is passed in.
// The GO ledger lives in `state` (passed back each step) instead of the disk file live uses.
//
// What the replay supplies in place of live inputs (labelled in every record under `replay`):
//   zone + at-the-zone  — the owner zone (as drawn that day) whose zone-or-buffer holds the last completed 10m close,
//                         or the zone the current visit started in while price stays in it (Engine 26's job live);
//   Engine 22           — one read from the hindsight history (#997, "hindsight wave labels"), MINUTE degree in place
//                         of Submicro; countKilled from that read (option C at 11/11–11/13);
//   Active Move         — Engine 29 feed row (reconstructed history) when given; otherwise UNKNOWN (labelled).
// Research only. Never writes anything; never trades.

import { decideV8, zoneOf } from "./decide.js";
import { V8_CONFIG } from "./config.js";
import { ledgerForDecision } from "./v8Store.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js";

export const ENGINE3_V8_REPLAY_VERSION = "engine3.v8.replay.1";
const MIN = 60000;
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

/** Engine 22 for the cage from one hindsight read (#997 line). null / not read -> no read (cage blocks, owner Dec 7). */
export function engine22FromHindsight(line) {
  if (!line || line.read !== true) return { countKilled: null, reason: line?.reasonIfNot ?? "ENGINE22_NOT_READ", submicro: null, source: "HINDSIGHT" };
  return {
    countKilled: line.countKilled === true,
    reason: line.countKilled === true ? `HINDSIGHT_COUNT_KILLED ${line.invalidation?.rule ?? ""}`.trim() : null,
    source: "HINDSIGHT",
    degree: line.degree ?? null,
    submicro: { wave: line.wave ?? null, direction: line.direction ?? null, status: line.status ?? null, complete: line.complete ?? false,
      nextLevel: line.nextLevel ?? null, // the touch time under the live card's name (the wave 5 close-out reads it)
      levels: (Array.isArray(line.levels) ? line.levels : []).map((l) => ({ ...l, touchedAt: l?.touchedAt ?? l?.touchedAtUtc ?? null })), invalidation: line.invalidation ?? null,
      expectedNext: line.expectedNext ?? null, publishedAt: line.barCloseUtc ?? null, text: null },
  };
}

/** The zone for this cycle: keep the zone of a visit in progress; else the zone whose zone-or-buffer holds the close. */
export function pickZone({ zones, last, priorZone }) {
  const zs = (Array.isArray(zones) ? zones : []).map(zoneOf).filter(Boolean);
  if (!last) return { zone: null, atZone: false };
  const inBand = (z) => { const b = zoneBufferPoints(z.width) ?? 0; return last.close >= z.low - b && last.close <= z.high + b; };
  const touches = (z) => last.high >= z.low && last.low <= z.high;
  if (priorZone) {
    const p = zs.find((z) => z.low === priorZone.low && z.high === priorZone.high);
    if (p && (inBand(p) || touches(p))) return { zone: p, atZone: inBand(p) };
  }
  const hit = zs.filter(inBand).sort((a, b) => Math.abs(last.close - a.midline) - Math.abs(last.close - b.midline))[0] ?? null;
  return { zone: hit, atZone: !!hit };
}

/**
 * One replay step at `nowMs` (a completed 5m close).
 * @param state         { ledger: [], zone } from the previous step (or null at the start)
 * @param bars10m       completed 10m candles up to nowMs [{startMs, closeTimeMs, open, high, low, close, volume}] (the caller trims the window)
 * @param bars5m        completed 5m candles up to nowMs. A GO forms at the 5m close AFTER a 10m close, so step at every 5m close:
 *                      stepping only at 10m closes (or without 5m candles) never sees a GO form (record.replay.confirm5m says so)
 * @param zones         owner zones as drawn that day [{low, high, id}]
 * @param engine22Line  the hindsight read in force at nowMs (#997)
 * @param engine29Row   Active Move feed row { latest: {...} } or null
 * @param lastTrade     lastTradeFrom(the replay's own trades, nowMs) (afterClose.js); null = the after-a-closed-trade rule is not applied
 * @returns { record, nextState } — record null when price is at no zone
 */
export function replayEngine3V8Step({ state = null, bars10m = [], bars5m = [], zones = [], engine22Line = null, engine29Row = null, lastTrade = null, contract = null, nowMs } = {}, cfg = V8_CONFIG) {
  const prior = state ?? { ledger: [], zone: null };
  const last = bars10m.length ? bars10m[bars10m.length - 1] : null;
  const { zone, atZone } = pickZone({ zones, last, priorZone: prior.zone });
  if (!zone) return { record: null, nextState: { ...prior, zone: null } };
  const am = engine29Row?.latest?.activeMove ?? null;
  const record = decideV8({
    zone, zones, bars10m, bars5m, now: nowMs, atZone,
    activeMove: am ? { ...am, feedStatus: engine29Row?.latest?.freshness?.status ?? null } : { value: "UNKNOWN", reason: "REPLAY_NO_ENGINE29_HISTORY" },
    engine22: engine22FromHindsight(engine22Line),
    fill: null, lastTrade, ledger: ledgerForDecision(prior.ledger), market: null,
    identity: { contract, contractSource: "REPLAY_BARS", candidateId: null, zoneId: zone.id ?? null, visitId: null },
  }, cfg);
  const ledger = [...prior.ledger, ...(Array.isArray(record.ledgerUpdates) ? record.ledgerUpdates : [])];
  const out = { ...record, replay: { version: ENGINE3_V8_REPLAY_VERSION, label: "hindsight wave labels",
    engine22Source: engine22Line ? `HINDSIGHT_${engine22Line.degree ?? "?"}` : "NONE", confirm5m: bars5m.length ? "BARS_5M" : "NO_5M_CANDLES_NO_GO_CAN_FORM", afterClosedTrade: lastTrade ? "APPLIED" : "NOT_APPLIED_NO_TRADES_GIVEN", activeMoveSource: am ? "ENGINE29_ROW" : "UNKNOWN_NO_HISTORY" } };
  return { record: out, nextState: { ledger: ledgerForDecision(ledger), zone } };
}

export { MIN as REPLAY_MIN };
export const _num = num;
