// Engine 29 v2 — Engine 22 Submicro levels, READ-ONLY and point in time (issue #822).
//
// Wraps the one shared reader Engine 3 and Engine 4 already use
// (logic/engine3/v7/sourceEngine22.js readEngine22SubmicroCard). That reader
// never sees a card published after `now` and counts a touch only with a touch
// time <= now; since Dec 8 it reads the Subminute card when the Submicro card
// redirects to it (readFrom: "subminute").
// No clock-skew tolerance here (#848): the reader is shared with Engines 3/4;
// a card published a few seconds after `now` is read by the next build.
//
// Contract rule: Engine 22 card prices are in the card's anchor contract. A
// level is used only when that contract is stated on the card (contractRoll /
// contractGuard anchorContract) and equals the contract of Engine 29's ES 5m
// bars. Unknown or different -> refused (fail closed; ESZ6 -> ESH7 roll is
// Sun Dec 13). Prices are never translated here.
//
// Evidence only: the card's `expectedSide` (an Engine 3 field) is never read
// or copied. Nothing here writes to Engine 22.

import { readEngine22SubmicroCard } from "../../engine3/v7/sourceEngine22.js";
import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";

function levelsContractOf(engine22WaveStrategy, readFrom) {
  const pack = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree;
  const card = pack?.[readFrom === "subminute" ? "subminute" : "submicro"];
  const stated = [
    card?.contractRoll?.anchorContract,
    card?.contractGuard?.anchorContract,
    pack?.submicro?.contractGuard?.anchorContract,
    pack?.contractGuard?.anchorContract,
  ].map(normalizeEsContract).filter(Boolean);
  const set = [...new Set(stated)];
  return set.length === 1 ? set[0] : set.length > 1 ? "MIXED" : null;
}

export function readSubmicroLevels({ engine22WaveStrategy = null, now = null, barsContract = null } = {}) {
  const off = (reason, extra = {}) => ({ available: false, reason, levels: [], levelCount: 0, ...extra });
  if (!Number.isFinite(Number(now))) return off("NO_EVALUATION_TIME");
  // bars10m [] : this reader needs the levels only, not Engine 22's own 10m invalidation check.
  const card = readEngine22SubmicroCard({ engine22WaveStrategy, now: Number(now), bars10m: [], r6: true });
  if (!card?.read) return off(card?.reasonIfNot || "SUBMICRO_NOT_READ");
  const readFrom = card.readFrom || "submicro";
  const contract = levelsContractOf(engine22WaveStrategy, readFrom);
  const bars = normalizeEsContract(barsContract);
  const meta = { readFrom, levelsContract: contract, barsContract: bars, publishedAt: card.publishedAt ?? null };
  if (!bars) return off("BARS_CONTRACT_UNKNOWN", meta);
  if (!contract || contract === "MIXED") return off("LEVELS_CONTRACT_UNKNOWN", meta);
  if (contract !== bars) return off("LEVELS_CONTRACT_DIFFERS_FROM_BARS", meta);
  const levels = (card.levels || []).map((l) => ({
    key: l.key ?? null, ratio: l.ratio, price: l.price, levelType: l.levelType ?? null,
    touched: l.touched === true, touchedAt: l.touchedAt ?? null,
  }));
  return { available: true, reason: null, ...meta, wave: card.wave ?? null, levels, levelCount: levels.length };
}

export default readSubmicroLevels;
