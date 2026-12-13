// Engine 29 v2 — Engine 18 lines as trap levels + Engine 18 proof on events,
// SHADOW ONLY (issue #833). Input: the in-process read from
// readEngine18LevelRecord.js. Read-only, point in time.
//
// Lines as levels (always-on, source `engine18_line`):
//   - for a 5m bar, the lines of the latest record at or before the bar's
//     open (t <= bar open), at most LINES_MAX_AGE_S old;
//   - only lines whose record contract equals the 5m bar contract (ESZ6
//     lines are never put on ESH7 bars; skipped with a reason);
//   - never a line before its firstSeenT (unknown firstSeenT = not used);
//   - a line is keyed on (contract, homeSide, price, firstSeenT): Engine 18
//     ids may renumber.
//
// Proof (evidence only, never changes how an event is decided): for each
// trap / rejection, the Engine 18 lines at / near the level and the
// market-wide currentRead of every minute of the poke bar and the close-back
// bar, each minute with its gap label.

import { minuteGap, NOT_AVAILABLE } from "./readEngine18LevelRecord.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";

export const ENGINE18_LINE_SOURCE = "engine18_line";
export const LINES_MAX_AGE_S = 10 * 60;
// "At / near the level" for proof: within this many points (same as the
// card's touch distance, 4 ES ticks).
export const NEAR_LEVEL_PTS = 1.0;

const BAR_S = 300;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const isoS = (s) => (fin(s) ? new Date(s * 1000).toISOString() : null);
const r2 = (x) => Math.round(x * 100) / 100;

export const engine18LineKey = (contract, line) =>
  `${contract}|${line.homeSide ?? line.side ?? "?"}|${r2(line.price).toFixed(2)}|${line.firstSeenT}`;

const usable = (engine18) => engine18 && engine18.available === true && Array.isArray(engine18.records);

function lineView(contract, line, recordT) {
  return {
    lineKey: engine18LineKey(contract, line),
    id: line.id, side: line.side, homeSide: line.homeSide, price: line.price, state: line.state, vote: line.vote,
    sweepsCounted: line.sweepsCounted, pokes: line.pokes,
    firstSeenT: isoS(line.firstSeenT), readAt: isoS(recordT),
  };
}

// Lines usable as levels for the bar that opens at `barTimeMs`.
export function engine18LinesAt(engine18, barTimeMs, barsContract) {
  if (!usable(engine18)) return { lines: [], reason: engine18?.reason ?? engine18?.unavailableReason ?? "ENGINE18_NOT_LOADED", recordT: null };
  const contract = normalizeEsContract(barsContract);
  const openS = Math.floor(barTimeMs / 1000);
  let rec = null;
  for (const r of engine18.records) { if (r.t <= openS) rec = r; else break; }
  if (!rec || openS - rec.t > LINES_MAX_AGE_S) return { lines: [], reason: "ENGINE18_NO_RECORD_BEFORE_BAR", recordT: rec?.t ?? null };
  if (!contract || rec.contract !== contract) {
    return { lines: [], reason: "ENGINE18_CONTRACT_DIFFERS_FROM_5M", recordT: rec.t, recordContract: rec.contract ?? null, barsContract: contract };
  }
  const lines = [];
  let unknownFirstSeen = 0, notYetSeen = 0;
  for (const l of rec.lines) {
    if (!fin(l.firstSeenT)) { unknownFirstSeen += 1; continue; }
    if (l.firstSeenT > openS) { notYetSeen += 1; continue; }
    lines.push(lineView(contract, l, rec.t));
  }
  return { lines, reason: null, recordT: rec.t, skipped: { unknownFirstSeen, notYetSeen } };
}

// The five Engine 18 minutes of the 5m bar that opens at `barTimeMs`.
export function engine18MinutesOf(engine18, barTimeMs) {
  const openS = Math.floor(barTimeMs / 1000);
  const byT = new Map(usable(engine18) ? engine18.records.map((r) => [r.t, r]) : []);
  const out = [];
  for (let t = openS + 60; t <= openS + BAR_S; t += 60) {
    const rec = byT.get(t) || null;
    out.push({ t: isoS(t), currentRead: rec?.currentRead ?? null, contract: rec?.contract ?? null, ...minuteGap(rec, t) });
  }
  return out;
}

// Lines at / near `level`, from the record at the event bar's close (or the
// last record inside that bar), same contract only.
function linesNear(engine18, barTimeMs, level, contract) {
  const openS = Math.floor(barTimeMs / 1000);
  const inBar = engine18.records.filter((r) => r.t > openS && r.t <= openS + BAR_S);
  const rec = inBar.at(-1) || null;
  if (!rec) return { lines: [], readAt: null, readFrom: null, reason: "ENGINE18_NO_RECORD_IN_BAR" };
  const readFrom = rec.t === openS + BAR_S ? "BAR_CLOSE_MINUTE" : "EARLIER_MINUTE_IN_BAR";
  if (rec.contract !== contract) return { lines: [], readAt: isoS(rec.t), readFrom, reason: "ENGINE18_CONTRACT_DIFFERS_FROM_5M" };
  const lines = rec.lines
    .filter((l) => fin(l.firstSeenT) && l.firstSeenT <= rec.t && Math.abs(l.price - level) <= NEAR_LEVEL_PTS)
    .map((l) => ({ ...lineView(contract, l, rec.t), distancePts: r2(Math.abs(l.price - level)) }));
  return { lines, readAt: isoS(rec.t), readFrom, reason: lines.length ? null : "NO_ENGINE18_LINE_NEAR_LEVEL" };
}

// Proof for one Levels & Traps event. Evidence only.
export function engine18ProofFor(event, engine18, barsContract) {
  const hooks = { flowBeyondLevel: NOT_AVAILABLE, walls: NOT_AVAILABLE };
  if (!usable(engine18)) {
    return { available: false, reason: engine18?.reason ?? engine18?.unavailableReason ?? "ENGINE18_NOT_LOADED", ...hooks };
  }
  const contract = normalizeEsContract(barsContract);
  const barMs = Date.parse(event.barTime);
  const pokeMs = event.pokeBarTime ? Date.parse(event.pokeBarTime) : null;
  const near = linesNear(engine18, barMs, event.level, contract);
  const closeBackMinutes = engine18MinutesOf(engine18, barMs);
  const pokeMinutes = pokeMs === null ? null : pokeMs === barMs ? closeBackMinutes : engine18MinutesOf(engine18, pokeMs);
  const minutes = pokeMinutes && pokeMinutes !== closeBackMinutes ? [...pokeMinutes, ...closeBackMinutes] : closeBackMinutes;
  return {
    available: true,
    reason: null,
    gapRule: "INTERIM_ENGINE29", // until Engine 18 ships dataGap
    contract,
    linesAtLevel: near.lines,
    linesReadAt: near.readAt,
    linesReadFrom: near.readFrom,
    linesReason: near.reason,
    nearLevelPts: NEAR_LEVEL_PTS,
    pokeMinutes, // null for a rejection (no poke)
    closeBackMinutes, // the event bar's minutes
    gapMinutes: minutes.filter((m) => m.gap).length,
    ...hooks,
  };
}

// Card summary (no records, no prices).
export function summarizeEngine18ForCard(engine18, barsContract, latestBarCloseMs = null) {
  const hooks = { flowBeyondLevel: NOT_AVAILABLE, walls: NOT_AVAILABLE, dataGap: NOT_AVAILABLE };
  if (!engine18) return { available: false, reason: "ENGINE18_NOT_LOADED", ...hooks };
  const fetch = engine18.fetch ?? null;
  if (!usable(engine18)) {
    return { available: false, reason: engine18.reason ?? engine18.unavailableReason ?? "ENGINE18_NOT_LOADED",
      ...(engine18.error ? { error: engine18.error } : {}), fetch, ...hooks };
  }
  const contract = normalizeEsContract(barsContract);
  const now = fin(latestBarCloseMs) ? engine18LinesAt(engine18, latestBarCloseMs, contract) : null;
  const last = engine18.records.at(-1);
  const lastGap = last ? minuteGap(last, last.t) : null;
  return {
    available: true,
    reason: null,
    recordsInWindow: engine18.records.length,
    windowFrom: engine18.windowFrom,
    lastRecordT: engine18.lastRecordT,
    lastRecordedAt: engine18.lastRecordedAt,
    recordContract: engine18.contract,
    contractMatch: contract ? engine18.contract === contract : null,
    lastMinuteGap: lastGap,
    linesUsableNow: now ? now.lines.length : 0,
    linesReason: now?.reason ?? null,
    fetch,
    ...(engine18.stateWriteError ? { stateWriteError: engine18.stateWriteError } : {}),
    ...hooks,
  };
}
