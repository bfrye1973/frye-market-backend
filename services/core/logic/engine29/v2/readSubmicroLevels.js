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
// contractGuard anchorContract) and either
//   - equals the contract of Engine 29's ES 5m bars, or
//   - (#865, owner Dec 14 2026) Engine 22 publishes an OWNER-APPROVED roll
//     translation on the card (contractRoll status TRANSLATED, both approvals,
//     coefficient on a quarter tick) whose fromContract = the levels' contract
//     and toContract = the bars' contract, and the shared reader read the card
//     on Engine 22's own translated prices (displayPrice = price + coefficient).
//     The original Engine 22 price is kept on each level (originalPrice).
// Anything else -> refused (fail closed). Engine 29 never makes up a
// coefficient: it only uses the one Engine 22 published.
//
// Evidence only: the card's `expectedSide` (an Engine 3 field) is never read
// or copied. Nothing here writes to Engine 22.

import { readEngine22SubmicroCard } from "../../engine3/v7/sourceEngine22.js";
import { normalizeEsContract, translationApproved } from "../../engine22/roll/contractRollV1.js";

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

function cardsOf(engine22WaveStrategy, readFrom) {
  const pack = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree;
  return { pack, card: pack?.[readFrom === "subminute" ? "subminute" : "submicro"] };
}

function levelsContractOf(engine22WaveStrategy, readFrom) {
  const { pack, card } = cardsOf(engine22WaveStrategy, readFrom);
  const stated = [
    card?.contractRoll?.anchorContract,
    card?.contractGuard?.anchorContract,
    pack?.submicro?.contractGuard?.anchorContract,
    pack?.contractGuard?.anchorContract,
  ].map(normalizeEsContract).filter(Boolean);
  const set = [...new Set(stated)];
  return set.length === 1 ? set[0] : set.length > 1 ? "MIXED" : null;
}

// The owner-approved roll Engine 22 published on the card read, checked against
// Engine 29's own contracts. Returns { ok, roll } or { ok: false, reason }.
function approvedRoll({ rawRoll, readerRoll, levelsContract, barsContract }) {
  const no = (reason) => ({ ok: false, reason });
  if (!rawRoll || typeof rawRoll !== "object" || readerRoll?.translated !== true) return no("LEVELS_CONTRACT_DIFFERS_FROM_BARS");
  // Engine 22's own approval rule (translationEnabled is what status TRANSLATED records on the card).
  if (rawRoll.status !== "TRANSLATED" || !translationApproved({ ...rawRoll, translationEnabled: true })) return no("LEVELS_ROLL_NOT_OWNER_APPROVED");
  const from = normalizeEsContract(rawRoll.fromContract), to = normalizeEsContract(rawRoll.toContract);
  if (from !== levelsContract || to !== barsContract) return no("LEVELS_ROLL_CONTRACTS_DO_NOT_MATCH");
  const coefficient = num(rawRoll.coefficient);
  if (coefficient === null || num(readerRoll.coefficient) !== coefficient) return no("LEVELS_ROLL_NO_COEFFICIENT");
  return { ok: true, roll: { from, to, coefficient, label: typeof rawRoll.label === "string" ? rawRoll.label : readerRoll.label ?? null } };
}

// Engine 22's original (untranslated) price for a level the reader returned on its translated price.
function originalPriceOf(rawLevels, l, coefficient) {
  const hit = rawLevels.find((r) => (r?.key ?? null) === l.key && num(r?.ratio ?? r?.label) === l.ratio && num(r?.displayPrice) === l.price);
  const original = num(hit?.price);
  return original !== null && Math.abs(l.price - original - coefficient) <= 0.125 ? original : null;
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
  // The shared reader returns translated prices whenever Engine 22 marked the card TRANSLATED,
  // so a translated card is used only through the approved-roll check, even if contract === bars.
  const raw = cardsOf(engine22WaveStrategy, readFrom).card;
  let roll = null;
  if (card.contractRoll || contract !== bars) {
    const r = approvedRoll({ rawRoll: raw?.contractRoll, readerRoll: card.contractRoll, levelsContract: contract, barsContract: bars });
    if (!r.ok) return off(r.reason, meta);
    roll = r.roll;
  }
  const rawLevels = Array.isArray(raw?.levels) ? raw.levels : [];
  const levels = (card.levels || []).map((l) => ({
    key: l.key ?? null, ratio: l.ratio, price: l.price, levelType: l.levelType ?? null,
    touched: l.touched === true, touchedAt: l.touchedAt ?? null,
    ...(roll ? { originalPrice: originalPriceOf(rawLevels, l, roll.coefficient) } : {}),
  }));
  if (roll && levels.some((l) => l.originalPrice === null)) return off("LEVELS_ROLL_TRANSLATION_INCOMPLETE", meta);
  const rollMeta = roll ? { priceContract: roll.to, translatedFrom: roll.from, coefficient: roll.coefficient, rollLabel: roll.label } : {};
  return { available: true, reason: null, ...meta, ...rollMeta, wave: card.wave ?? null, levels, levelCount: levels.length };
}

export default readSubmicroLevels;
