// Engine 3 — one live cycle inside the strategy snapshot. Reads what the snapshot already has and hands it to decide.js:
//   the zone and its ids from Engine 26 (Engine 3 never picks its own zone) · completed 5m candles -> 10m candles ·
//   the ES Master readings (the 30-minute line) · the index alignment · Engine 22's Submicro card · the last Strategy 1 PAPER trade · the GO list. The Micro card and the second lane are facts for the
//   watching AI bot only; no rule reads them.
import { decideV8 } from "./decide.js";
import { V8_CONFIG } from "./config.js";
import { completed, tenFromFive, zoneOf, num } from "./rules.js";
import { esMasterLineAt, last30mCloseMs } from "../../strategy1/esMasterLine.js";
import { readSubmicroCard } from "../v7/sourceEngine22.js"; // the shared reader of Engine 22's card (contract roll, touches, broken line)
import { readMicroCard } from "./ai/microCard.js";
import { readSecondLane } from "./ai/secondLane.js";

/** The zone Engine 26 says price is at, with Engine 26's ids. */
export function zoneFromEngine26({ engine26LocationCandidate: c = null, engine26ReactionHandoff: h = null, engine26Location = null } = {}) {
  const g = zoneOf(c?.locationAlarm?.atZone) ?? zoneOf(c?.entryZone) ?? zoneOf(h?.entryZone);
  const zoneId = c?.locationAlarm?.atZone?.zoneId ?? c?.zoneId ?? h?.zoneId ?? null;
  const same = (x) => g && Math.abs(num(x?.lo ?? x?.low) - g.low) <= 0.01 && Math.abs(num(x?.hi ?? x?.high) - g.high) <= 0.01;
  const visit = (Array.isArray(engine26Location?.zones) ? engine26Location.zones : []).find(same) ?? null;
  return { zone: g && zoneId ? { ...g, id: String(zoneId) } : null, zoneId, candidateId: c?.candidateId ?? h?.candidateId ?? null, visitId: visit?.visitId ? String(visit.visitId) : null };
}

/** Engine 22's card for the rules. countKilled: true = dead, false = alive, null = not read. */
export function engine22ForV8(card) {
  if (!card || card.read !== true) return { countKilled: null, reason: card?.reasonIfNot ?? "ENGINE22_NOT_READ", submicro: null };
  const dead = card.expectation?.state === "CANCELLED";
  return { countKilled: dead, reason: dead ? card.expectation?.reason ?? "ENGINE22_COUNT_CANCELLED" : null,
    submicro: { wave: card.wave ?? null, direction: card.direction ?? null, status: card.status ?? null, complete: card.complete ?? null, nextLevel: card.nextLevel ?? null,
      levels: Array.isArray(card.levels) ? card.levels : [], invalidation: card.invalidation ?? null, expectedNext: card.expectedNext ?? null, publishedAt: card.publishedAt ?? null, text: card.text ?? null } };
}

const factOnly = (read, failed) => { try { return read(); } catch { return failed; } };

export function runEngine3V8Cycle({ engine26LocationCandidate = null, engine26ReactionHandoff = null, engine26Location = null, bars5m = [], bars10m = [],
  evaluationTimeMs = null, engine22WaveStrategy = null, esMasterRows = [], indexes = null, ledger = [], lastTrade = null, contract = null, contractSource = null } = {}, cfg = V8_CONFIG) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const five = completed(bars5m, now, 5), ten = five.length ? tenFromFive(five) : completed(bars10m, now, 10);
  const at = zoneFromEngine26({ engine26LocationCandidate, engine26ReactionHandoff, engine26Location });
  const engine22 = { ...engine22ForV8(readSubmicroCard({ engine22WaveStrategy, now, bars10m: ten })),
    micro: factOnly(() => readMicroCard({ engine22WaveStrategy, now, bars10m: ten }), { read: false, reason: "MICRO_CARD_READ_FAILED" }),
    secondLane: factOnly(() => readSecondLane({ engine22WaveStrategy, now }), { submicro: { read: false, reason: "SECOND_LANE_READ_FAILED" }, micro: { read: false, reason: "SECOND_LANE_READ_FAILED" } }) };
  return { record: decideV8({ zone: at.zone, bars10m: ten, bars5m: five, now, engine22, line: esMasterLineAt(esMasterRows, last30mCloseMs(ten)), indexes, lastTrade, ledger,
    identity: { contract: contract ?? null, contractSource: contract ? contractSource ?? "PRICE_FEED" : "PRICE_FEED_DID_NOT_NAME_IT", candidateId: at.candidateId, zoneId: at.zoneId, visitId: at.visitId } }, cfg) };
}
