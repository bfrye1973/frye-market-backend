// Engine 3 — the same decision for backtests (Engine 20's chain and jobs/engine3V8Backtest.js). Pure: time is passed in.
// It plays Engine 26's part (which zone price is at) and turns a hindsight Engine 22 line into the live card's shape. Every rule is decide.js.
import { decideV8 } from "./decide.js";
import { zoneOf } from "./rules.js";
import { V8_CONFIG } from "./config.js";
import { ledgerForDecision } from "./v8Store.js";
import { esMasterLineAt, last30mCloseMs } from "../../strategy1/esMasterLine.js";
import { zoneBufferPoints } from "../v7/zoneBuffer.js"; // Engine 26's own buffer rule: when price counts as at a zone

export const ENGINE3_V8_REPLAY_VERSION = "engine3.v8.replay.2";

/** One hindsight read (#997) as the live card. Not read = no trade. */
export function engine22FromHindsight(line) {
  if (!line || line.read !== true) return { countKilled: null, reason: line?.reasonIfNot ?? "ENGINE22_NOT_READ", submicro: null, source: "HINDSIGHT" };
  return {
    countKilled: line.countKilled === true, reason: line.countKilled === true ? `HINDSIGHT_COUNT_KILLED ${line.invalidation?.rule ?? ""}`.trim() : null,
    source: "HINDSIGHT", degree: line.degree ?? null,
    submicro: { wave: line.wave ?? null, direction: line.direction ?? null, status: line.status ?? null, complete: line.complete ?? false, nextLevel: line.nextLevel ?? null,
      levels: (Array.isArray(line.levels) ? line.levels : []).map((l) => ({ ...l, touchedAt: l?.touchedAt ?? l?.touchedAtUtc ?? null })),
      invalidation: line.invalidation ?? null, expectedNext: line.expectedNext ?? null, publishedAt: line.barCloseUtc ?? null, text: null },
  };
}

/** The ES Master line as it was known at `nowMs`. The reading of a close arrives a few minutes later live: `delayMs` keeps that out of the test. */
export const lineForReplay = (rows, ten, nowMs, delayMs = 5 * 60000) => esMasterLineAt(rows, last30mCloseMs(ten.filter((b) => b.closeTimeMs + delayMs <= nowMs)));

/** Engine 26's part: keep the zone of a visit in progress; else the zone whose lines or buffer hold the close. */
export function pickZone({ zones, last, priorZone }) {
  const zs = (Array.isArray(zones) ? zones : []).map(zoneOf).filter(Boolean);
  if (!last) return null;
  const near = (z) => { const b = zoneBufferPoints(z.width) ?? 0; return last.close >= z.low - b && last.close <= z.high + b; };
  const prior = priorZone ? zs.find((z) => z.low === priorZone.low && z.high === priorZone.high) : null;
  if (prior && (near(prior) || (last.high >= prior.low && last.low <= prior.high))) return prior;
  return zs.filter(near).sort((a, b) => Math.abs(last.close - a.midline) - Math.abs(last.close - b.midline))[0] ?? null;
}

/**
 * One step at `nowMs`. `line` = lineForReplay(rows, bars10m, nowMs), `indexes` = indexesAtFrom(...)(nowMs) (engine20/indexHistory.js). state = { ledger, zone } from the step before (null at the start).
 * @returns {{ record, nextState }} record null when price is at no zone
 */
export function replayEngine3V8Step({ state = null, bars10m = [], bars5m = [], zones = [], engine22Line = null, line = null, indexes = null, lastTrade = null, contract = null, nowMs } = {}, cfg = V8_CONFIG) {
  const prior = state ?? { ledger: [], zone: null }, zone = pickZone({ zones, last: bars10m.at(-1) ?? null, priorZone: prior.zone });
  if (!zone) return { record: null, nextState: { ...prior, zone: null } };
  const record = decideV8({ zone, bars10m, bars5m, now: nowMs, engine22: engine22FromHindsight(engine22Line), line, indexes, lastTrade, ledger: ledgerForDecision(prior.ledger),
    identity: { contract, contractSource: "REPLAY_BARS", candidateId: null, zoneId: zone.id, visitId: null } }, cfg);
  return { record: { ...record, replay: { version: ENGINE3_V8_REPLAY_VERSION, engine22Source: engine22Line ? `HINDSIGHT_${engine22Line.degree ?? "?"}` : "NONE", afterClosedTrade: lastTrade ? "APPLIED" : "NOT_APPLIED_NO_TRADES_GIVEN" } },
    nextState: { ledger: ledgerForDecision([...prior.ledger, ...record.ledgerUpdates]), zone } };
}
