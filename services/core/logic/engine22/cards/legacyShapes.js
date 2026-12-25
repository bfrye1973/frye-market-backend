// Engine 22 wave cards -> the field names today's readers use (Engine 3, 29, 26/27 through the strategy, Trader View, Engine 6 advisory, the
// chart, the two-lane cards, the dashboard). Read-only translation; nothing is worked out here. Used only side by side until Brian switches.
// Different from today, on purpose: `price` is already in the chart's contract, so there is no contractRoll block (displayPrice = price).
// A card with a problem has no active wave, so every reader says "not read". A broken or not-proven card carries ownerCountStatus
// INVALIDATED_CONFIRMED, which today's readers already treat as "count not usable", settled: false, and boxes marked displayOnly, which today's
// shared reader never hands on as a level.
// A W-X-Y, a triple or a triangle has waves today's readers do not know. Such a card gives them no active wave, no direction and no levels, so it
// reads as "not read", never as a trade direction. What it really says is in `newShape`, a field of its own, for a reader that has learned it.
import {DEGREE_NAMES, isKnownToReaders, isPullback, money, readerWave} from "./waveNames.js";
const LOWER = ["minor", "minute", "micro", "submicro"];
const azParts = ms => { if (!Number.isFinite(ms)) return {dateAz: null, timeAz: null}; const s = new Date(ms - 7 * 3600000).toISOString(); return {dateAz: s.slice(0, 10), timeAz: s.slice(11, 16)}; };
const point = (p, contract, publishFromUtc) => (p && p.price !== null ? {price: p.price, displayPrice: p.price, displayContract: contract, ...(p.exact ? azParts(p.ms) : {...azParts(p.ms), timeAz: null}), publishFromUtc} : null);
const lineOf = (l, contract, extra) => ({price: l.price, displayPrice: l.price, displayContract: contract, type: `CLOSE_${l.side}`, timeframe: "10m",
  rule: `10m close ${l.side.toLowerCase()} ${money(l.price)}`, label: `Wrong if a 10m close ${l.side.toLowerCase()} ${money(l.price)} (${l.what})`, ...extra});

/** A card in a shape today's readers do not know. */
function newShapeCard(c, base) {
  const stage = {BROKEN: "COUNT_BROKEN", NOT_PROVEN: "COUNT_NOT_PROVEN"}[c.status] ?? "SHAPE_NOT_READ", b = c.broken ?? null, at = c.wave ? c : b;
  return {...base, settled: false, stage, status: stage, ownerCountStatus: b ? "INVALIDATED_CONFIRMED" : null, headline: c.text.split("\n")[0],
    newShape: {pattern: at.pattern, wave: at.wave, direction: at.direction, settled: c.settled === true, startPrice: at.start?.price ?? null, wrongIf: c.wrongIf ?? null, limit: c.limit ?? null,
      boxes: (c.levels ?? []).map(l => ({ratio: l.ratio, price: l.price, touched: l.touched, notAllowed: l.notAllowed}))},
    ...(b ? {broken: b, countDead: {closeUtc: b.closeAtUtc, close: b.close, line: b.price}} : {}), ...(c.idea ? {idea: c.idea} : {}), ...(c.ideas ? {ideas: c.ideas} : {})};
}
export function legacyCard(c, {stopLine = null, evaluatedAtUtc = null} = {}) {
  const contract = c.asOf?.contract ?? null, flags = {researchOnly: true, noExecution: true, noPermissionCreated: true};
  const base = {degree: c.degree, activeWave: null, direction: null, levels: [], text: c.text, publishFromUtc: c.publishFromUtc ?? null, publishedAtUtc: c.publishFromUtc ?? null,
    madeBy: c.madeBy ?? null, settled: c.settled === true, ...flags,
    contractGuard: {status: "OK", anchorContract: contract, barContract: contract}, cardStatus: c.status};
  if (c.status === "PROBLEM") return {...base, stage: "CARD_PROBLEM", status: "PROBLEM", headline: `${DEGREE_NAMES[c.degree].toUpperCase()} — ${c.problem.text}`, problem: c.problem, alertNeeded: true, ownerCountStatus: null};
  if (c.status === "NO_COUNT") return {...base, stage: "NO_OWNER_COUNT", status: "NO_OWNER_COUNT", headline: `${DEGREE_NAMES[c.degree]} — no count`};
  const usable = c.settled === true;
  const b = c.broken ?? null, dead = b ? {closeUtc: b.closeAtUtc, close: b.close, line: b.price} : null;
  if (!isKnownToReaders(c.pattern ?? b?.pattern ?? "1-5")) return newShapeCard(c, base);
  if (!c.wave) return {...base, activeWave: readerWave(b.wave), direction: b.direction, stage: `${readerWave(b.wave)}_${b.direction}_COUNT_BROKEN`, status: "COUNT_DEAD",
    ownerCountStatus: "INVALIDATED_CONFIRMED", headline: `${DEGREE_NAMES[c.degree].toUpperCase()} — COUNT BROKEN`, countDead: dead, broken: b, ideas: c.ideas ?? null};
  const pub = c.publishFromUtc, w = Object.fromEntries((c.waves ?? []).map(x => [x.wave, x])), pt = p => point(p, contract, pub), active = readerWave(c.wave);
  const levels = c.levels.map(l => ({
    key: `${isPullback(c.wave) ? "r" : "e"}${Math.round(l.ratio * 1000)}`, ratio: l.ratio, label: l.ratio.toFixed(3), price: l.price, displayPrice: l.price, displayContract: contract, status: l.touched ? "TOUCHED" : "WATCH",
    touchEvidenceAvailable: l.touched, touchEvidenceType: l.touched ? "COMPLETED_10M_CANDLE" : null, levelType: `${active}_${isPullback(c.wave) ? "RETRACEMENT" : "EXTENSION"}`, notWaveEnding: true, cConfirms: null,
    ...(l.touched ? {touchedAt: l.touch.atUtc, touchedAtUtc: l.touch.atUtc, touchBarStartUtc: l.touch.candleStartUtc, touchEvidence: {verified: true, evidenceClass: "COMPLETED_CANDLE", price: l.touch.price}} : {}),
    ...(l.showOnly || !usable ? {displayOnly: true} : {}), ...(l.isLimit ? {isHardLimit: true} : {}), ...(l.notAllowed ? {notAllowed: true, notAllowedBecause: l.notAllowedBecause} : {}),
    ...(l.zone ? {zoneMatch: l.zone} : {}), ...(l.linesUpWith.length ? {linesUpWith: l.linesUpWith} : {})}));
  // While a wave 2, 4 or B may be a flat, today's readers keep the strict line, the start of the wave: they do not know "good only as a flat".
  // A line Brian gave himself is the line, for them too.
  const strict = c.flatOnly && !c.flatOnly.own ? c.flatOnly.start : c.wrongIf, wrong = lineOf(strict, contract, {status: usable ? "WATCHING" : "BROKEN", fromUtc: pub}), side = c.direction === "UP" ? "highSoFar" : "lowSoFar";
  const up = c.waves.length ? c.waves[0].direction === "UP" : c.direction === "UP";
  return {
    ...base, activeWave: active, direction: c.direction, stage: `${active}_${c.direction}_${usable || !["RUNNING", "DONE"].includes(c.status) ? c.status : "NOT_CHECKED"}`,
      status: usable || !["RUNNING", "DONE"].includes(c.status) ? c.status : "NOT_CHECKED", ownerCountStatus: usable ? "CURRENT" : "INVALIDATED_CONFIRMED",
    headline: c.text.split("\n")[0], parentDegree: c.parent?.degree ?? null, parentWave: c.parent ? readerWave(c.parent.wave) : null,
      parentLabel: c.parent ? `${DEGREE_NAMES[c.parent.degree].toUpperCase()} ${readerWave(c.parent.wave)}` : null, levels,
    waves: [...c.waves, ...(c.running ? [c.running] : [])].map(x => ({wave: x.wave, mark: x.wave, direction: x.direction, from: pt(x.from), to: x.to ? pt(x.to) : null, status: x.to ? "COMPLETE" : "DEVELOPING"})),
    ...(c.ruler ? {ruler: {degree: c.degree, from: {price: c.ruler.from, displayPrice: c.ruler.from}, to: {price: c.ruler.to, displayPrice: c.ruler.to}, length: c.ruler.points, contract,
      label: `measured on ${c.ruler.name}, ${money(c.ruler.points)} points`}} : {}),
    // Today's reader takes wave 1 as low -> high, so these are only given for an up count; a down count still has everything in `waves`.
    ...(up && w["1"] ? {w1: {low: pt(w["1"].from), high: pt(w["1"].to), length: Math.abs((w["1"].to.price ?? 0) - (w["1"].from.price ?? 0))}} : {}),
    ...(up && w["2"] ? {w2Low: pt(w["2"].to)} : {}), ...(up && w["3"] ? {w3High: pt(w["3"].to)} : {}), ...(up && w["4"] ? {w4Low: pt(w["4"].to)} : {}),
    ...(c.furthest ? {[side]: {price: c.furthest.price, displayPrice: c.furthest.price, displayContract: contract, atUtc: c.furthest.atUtc}} : {}),
    invalidation: wrong, mustHold: wrong, readerInvalidation: wrong, ...(c.limit ? {hardLimit: lineOf(c.limit, contract, {status: usable ? "WATCHING" : "BROKEN"})} : {}),
    ...(stopLine?.removedByOwner === true ? {killRule: {price: strict.price, displayPrice: strict.price, type: wrong.type, timeframe: "10m", ownerRemoved: true,
      removedFromUtc: stopLine.fromUtc ?? null, label: "Stop-new-trades line removed by the owner"}} : {}),
    completionConfirmed: c.status === "DONE", expectedNext: c.expectedNext
      ? {active: true, wave: readerWave(c.expectedNext.wave), direction: c.expectedNext.direction, label: `${readerWave(c.expectedNext.wave)} ${c.expectedNext.direction} next`} : null,
    next: {status: `AFTER_${active}`, label: c.expectedNext ? `NEXT: ${readerWave(c.expectedNext.wave)} ${c.expectedNext.direction}, not started` : null, rows: [], levels: []},
    nextBox: c.nextBox, wrongIf: c.wrongIf, ...(c.flatOnly ? {flatOnly: c.flatOnly} : {}), ...(c.threeOrFive ? {threeOrFive: c.threeOrFive} : {}), checkBiggerWave: c.checkBiggerWave ?? null, checkThisWave: c.checkThisWave ?? [], warnings: c.warnings,
    ...(b ? {countDead: dead, broken: b} : {}), ...(c.idea ? {idea: c.idea} : {}), ...(c.ideas ? {ideas: c.ideas} : {}), evaluatedAtUtc,
  };
}
/** Both packs readers know: the lower four cards, and Primary / Intermediate. */
export function legacyPacks(pack, {stopLine = null} = {}) {
  const o = {stopLine, evaluatedAtUtc: pack.evaluatedAtUtc}, flags = {researchOnly: true, noExecution: true, noPermissionCreated: true};
  const card = d => legacyCard(pack.cards[d], o);
  // Trader View and Engine 6's advice read wave and direction from this pack without looking at ownerCountStatus, so a count that is broken or
  // not proven gives them no wave at all.
  const road = d => { const c = card(d); return c.settled || !c.activeWave ? c
    : {...c, activeWave: null, direction: null, stage: {BROKEN: "COUNT_BROKEN", NOT_PROVEN: "COUNT_NOT_PROVEN"}[pack.cards[d].status] ?? "COUNT_NOT_CHECKED", levels: []}; };
  return {
    ownerNov29LowerDegree: {schema: "engine22.ownerNov29LowerDegreeResearch.v1", source: "engine22.waveCards.v1", anchorSource: "OWNER_ANCHORS_FILE", anchorSourceErrors: [], ...Object.fromEntries(LOWER.map(d => [d, card(d)])),
      contractGuard: {status: "OK", anchorContract: pack.contract ?? null, barContract: pack.contract ?? null}, ...flags},
    ownerWaveRoadmap: {schema: "engine22.ownerWaveRoadmap.v1", source: "engine22.waveCards.v1", publicationType: "WAVE_CARDS", effectiveAtUtc: pack.evaluatedAtUtc, primary: road("primary"),
      intermediate: road("intermediate"), micro: road("micro"), submicro: road("submicro"), ...flags},
  };
}
