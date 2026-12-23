// Engine 22 wave cards: the ONE card builder for all six waves (Brian, 12/22: "Group 1 should write all of them").
// Input is data: the count file, finished 10-minute candles, the zone text, and the memory of breaks and green boxes. A recount is a new
// entry in the count file, never new code. Rule numbers below are the card builder rule sheet's.
// Display and evidence only: no trade permission, and a failed check always shows as a problem (rule 9), never as an older count.
// Pure apart from filling `memory.data`; the caller opens and saves the memory. Never throws.
import {globexOpenAtV1} from "../gate/countGateV1.js"; // market-hours helper only
import {analyse, familyProblem, issue, sha} from "./analyseCount.js";
import {CANDLE_MS, finishedCandles} from "./candles.js";
import {replayMemory} from "./cardMemory.js";
import {biggerLimits, countCard} from "./countCard.js";
import {azTime, countInForce, utcMs, validateFile} from "./countFile.js";
import {flatInside, flatNotSettled} from "./flats.js";
import {follow} from "./followCount.js";
import {markLineUps} from "./lineUps.js";
import {contractAt} from "./priceFrame.js";
import {readIdeas, settleIdeas, writtenTogether} from "./readIdeas.js";
import {renderCardText} from "./renderCardText.js";
import {PATTERN_LABELS} from "./shapeRules.js";
import {checkSmallWaves, legsInA, smallHistory} from "./smallWaves.js";
import {DEGREES, DEGREE_NAMES, isIntraday, waveText} from "./waveNames.js";
import {parseZones} from "./zones.js";

export const WAVE_CARDS_SCHEMA = "engine22.waveCards.v1";
const SAFE = Object.freeze({researchOnly: true, noExecution: true, noPermissionCreated: true});
const STALE_MS = 20 * 60000; // the live gate's own "two missed candles"
const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

const problemCard = (degree, problem, count) => ({degree, status: "PROBLEM", wave: null, direction: null, levels: [], waves: [], running: null, problem, alertNeeded: true, settled: false,
  alertKey: `${degree}:${count?.id ?? "file"}:${sha([problem.rule, problem.text, problem.detail ?? null])}`, warnings: [], lookFor: [], notChecked: []});

/** One message when every idea is dead, also when Micro and Submicro share the ideas. */
const deadIdeas = cards => Object.values(Object.fromEntries(DEGREES.filter(d => cards[d].ideas?.allDead).map(d => { const i = cards[d].ideas, key = `ideas-dead:${i.joint ?? i.setId}`;
  return [key, {kind: "ALL_IDEAS_DEAD", degree: d, key, text: `${DEGREE_NAMES[d]}: every idea is dead, new ones are needed`}]; })));

/** What every step needs: the candles in the cards' contract, price now, the zones, and whether the feed is late. */
function lookAtMarket({doc, bars10m, barContract, currentPrice, zonesText, evalMs, memory}) {
  const contract = contractAt(doc.rolls, evalMs), sameContract = barContract === contract;
  const {candles, dropped} = finishedCandles(sameContract ? bars10m : [], evalMs), last = candles.at(-1) ?? null;
  const have = new Set(candles.map(c => c.t));
  const missingBetween = (a, b) => { let n = 0; for (let t = a; t < b; t += CANDLE_MS) if (!have.has(t) && globexOpenAtV1(t)) n++; return n; };
  let openSince = evalMs;
  while (evalMs - openSince < STALE_MS && globexOpenAtV1(openSince)) openSince -= CANDLE_MS;
  const stale = globexOpenAtV1(evalMs) && evalMs - openSince >= STALE_MS && !(last && evalMs - (last.t + CANDLE_MS) <= STALE_MS);
  const candleNote = !sameContract ? `candles are ${barContract ?? "an unknown contract"}, the cards are ${contract}: touches and breaks are paused`
    : stale ? "no new 10-minute candle for 20 minutes: touches and breaks may be late" : null;
  return {doc, rolls: doc.rolls, evalMs, memory, legsInA: (count, smallNow) => legsInA(count, smallHistory({doc, evalMs, rolls: doc.rolls}, count.degree, smallNow)), contract, barContract, candles, dropped, last, missingBetween, candleNote, zones: parseZones(zonesText),
    now: sameContract && typeof currentPrice === "number" && Number.isFinite(currentPrice) ? currentPrice : last?.close ?? null};
}

const nextDown = degree => DEGREES[DEGREES.indexOf(degree) + 1] ?? null;
/** The count in force for each size, checked on its own and against the bigger wave. */
function readCountsInForce({doc, evalMs, contract, legsInA}) {
  const items = {};
  for (const degree of DEGREES) {
    const pick = countInForce(doc, degree, evalMs);
    items[degree] = {degree, count: pick.count, refused: pick.refused, analysis: null, problem: pick.problem};
  }
  for (const degree of DEGREES) {
    const it = items[degree];
    if (!it.count || it.problem || it.count.blank) continue;
    try {
      const a = analyse(it.count, doc, contract, legsInA(it.count, items[nextDown(degree)]?.count));
      if (a.problem) it.problem = a.problem; else it.analysis = a;
    } catch (err) { it.problem = issue(9, "the count could not be read", String(err?.message ?? err)); }
  }
  for (const degree of DEGREES.slice(1)) { // big to small, so a small wave is checked against a bigger one that passed
    const it = items[degree];
    if (!it.analysis) continue;
    const f = familyProblem(it, it.count.parent ? items[it.count.parent.degree] : null);
    if (f.problem) { it.problem = f.problem; it.analysis = null; } else if (f.note) Object.assign(it, {familyNote: f.note, parentGone: f.gone === true});
  }
  return items;
}

/** The same count, told whether its running wave may be a flat (flats.js). */
const withFlat = (it, small) => (it?.analysis ? {...it, analysis: {...it.analysis, flat: flatInside(it, small)}} : it);
/** The next size down as it counts now: the idea price proved, else the saved count, with its own inside looked at the same way. This is a look
 *  ahead, before the smaller cards are built, so the ideas read here are kept apart (peek) and read again when their own card is built. */
function smallerOf(degree, items, market, peek = {}) {
  const next = nextDown(degree);
  if (!next) return null;
  if (degree === "micro" && writtenTogether(market.doc, items.micro.count, items.submicro.count, market.evalMs)) ideasForCard("micro", items, market, peek);
  const live = ideasForCard(next, items, market, peek)?.live;
  return withFlat(live ? {degree: next, count: live.count, analysis: live.analysis} : items[next], smallerOf(next, items, market, peek));
}
/** The ideas for one card. Micro and Submicro ideas written together are read and decided together: a Submicro idea is checked against the Micro
 *  half of the same idea. Ideas for Submicro alone wait until the Micro card is known. */
function ideasForCard(degree, items, market, ready) {
  if (!isIntraday(degree) || degree in ready || !items[degree].analysis) return ready[degree] ?? null;
  const together = degree === "micro" && items.submicro.analysis && writtenTogether(market.doc, items.micro.count, items.submicro.count, market.evalMs), mine = {};
  for (const d of together ? ["micro", "submicro"] : [degree]) mine[d] = readIdeas({degree: d, count: items[d].count, smallNow: items[nextDown(d)]?.count ?? null, ...market,
    bigger: (up, joint, i) => (together && d !== up && mine[up]?.list[i]?.analysis ? mine[up].list[i] : items[up]),
    withFlat: (it, half) => withFlat(it, together && d === "micro" ? half : smallerOf(d, items, market))});
  settleIdeas(mine, market);
  return Object.assign(ready, mine)[degree];
}

/** Micro broke while this Submicro count was on: the small count inside it is void too (what the live cards do today). Remembered. */
function brokeWithMicro({degree, count, analysis}, cards, {contract, memory}) {
  const top = degree === "submicro" && count.parent?.degree === "micro" ? cards.micro.broken ?? cards.micro.provenByPrice?.before ?? null : null;
  if (!top || Date.parse(top.closeAtUtc) < utcMs(count.publishFromUtc)) return null;
  return memory.data.breaks[analysis.breakKey] = {degree, countId: count.id, countKey: analysis.key, line: "BIGGER_WAVE", what: "Micro, the bigger wave, broke", price: top.price, side: top.side, contract,
    close: top.close, closeAtUtc: top.closeAtUtc, startMs: Date.parse(top.closeAtUtc) - CANDLE_MS};
}
const NOTHING = {wave: null, direction: null, levels: [], waves: [], running: null, warnings: [], lookFor: [], notChecked: []};
const ideaFacts = ideas => (ideas ? {ideas: {setId: ideas.setId, joint: ideas.joint, madeBy: ideas.madeBy, publishFromUtc: ideas.publishFromUtc, showing: ideas.showing, allDead: ideas.allDead, problems: ideas.problems,
  list: ideas.list.map(({card: _card, ...facts}) => facts)}} : {});
/** What broke: the close, and which wave of which count it was. */
function breakFacts({degree, count, analysis}, state, {now, contract}) {
  const old = countCard({degree, count, analysis, state, zones: null, now, contract}), {countId: _c, startMs: _s, ...broken} = state.broken;
  return {...broken, wave: old.wave, pattern: old.pattern, direction: old.direction, start: old.start};
}
/** A broken count: the best idea if there is one, else no boxes. */
function brokenCard({degree}, broken, ideas) {
  const show = ideas?.list.find(i => i.id === ideas.showing) ?? null;
  return {...(show ? show.card : {degree, ...NOTHING}), status: show ? "NOT_PROVEN" : "BROKEN", broken, waitingFor: isIntraday(degree) ? "the bot's ideas or a new count" : "Brian's recount",
    ...(show ? {idea: {id: show.id, rank: show.rank, name: show.name, state: show.state, proveLine: show.proveLine, killLine: show.killLine, decidedAtUtc: show.decidedAtUtc}} : {}), ...ideaFacts(ideas)};
}
/** One count through the candles and the memory. {problem}, or {state}: state.broken says whether it is broken. */
function followOne(it, {cards, market}, ideas = null) {
  const state = follow({count: it.count, analysis: it.analysis, keepBroken: Boolean(ideas), ...market});
  if (state.problem) return {problem: state.problem};
  state.broken ??= brokeWithMicro(it, cards, market);
  return {state};
}
function oneCard(degree, {items, cards, market, ready}) {
  const all = {items, cards, market};
  let it = items[degree];
  try {
    if (it.problem) return problemCard(degree, it.problem, it.count);
    if (!it.count || it.count.blank) return {degree, status: "NO_COUNT", ...NOTHING};
    const ideas = ideasForCard(degree, items, market, ready), stop = problem => { Object.assign(items[degree], {problem, analysis: null}); return problemCard(degree, problem, items[degree].count); };
    it = items[degree] = withFlat(it, smallerOf(degree, items, market));
    let {state, problem} = followOne(it, all, ideas), proven = {};
    if (problem) return stop(problem);
    const good = () => ({...countCard({degree, count: it.count, analysis: it.analysis, state, ...market, above: biggerLimits(it.count, d => items[d])}), ...proven});
    if (!state.broken) return good();
    const before = breakFacts(it, state, market);
    if (!ideas?.live) return brokenCard(it, before, ideas);
    // Price proved an idea: from that moment it is the count, by itself (the Broken Count Rule). Nobody has to send it again.
    const {id, count, analysis} = ideas.live, {rank, name, provenAtUtc, decidedByClose, proveLine} = ideas.list.find(i => i.id === id);
    it = items[degree] = withFlat({...it, count, analysis}, smallerOf(degree, items, market));
    proven = {provenByPrice: {id, rank, name, atUtc: provenAtUtc, close: decidedByClose, line: {price: proveLine.price, side: proveLine.side}, before}, ...ideaFacts(ideas)};
    ({state, problem} = followOne(it, all));
    if (problem) return stop(problem);
    return state.broken ? brokenCard(it, breakFacts(it, state, market), {...ideas, showing: null}) : good();
  } catch (err) { return problemCard(degree, issue(9, "the card script failed on this count", String(err?.message ?? err)), items[degree].count); }
}
/** A count that price just proved, or a Submicro count whose Micro count was: checked again against the bigger wave as it is now. */
function checkFamilyAgain(it, card, items, cards) {
  const p = it.count?.parent;
  if (!it.analysis || !(card.provenByPrice || cards[p?.degree]?.provenByPrice)) return;
  const f = familyProblem(it, p ? items[p.degree] : null);
  Object.assign(it, {familyNote: f.note ?? f.problem?.text.replace(/^Problem: /, ""), parentGone: f.gone === true || Boolean(f.problem)});
}
/** Why this card may not be read as THE count, or []. A broken, not proven or problem card never may; nor may one whose lines are not being
 *  checked, because a close past them could be hiding. */
function notSettledBecause(card, {parentGone, familyNote}, candleNote, memory) {
  if (card.status !== "RUNNING" && card.status !== "DONE") return card.status === "NO_COUNT" ? ["there is no count"] : [`the card is ${card.status.toLowerCase().replaceAll("_", " ")}`];
  const missing = card.checkedSince.holes.reduce((n, h) => n + h.candles, 0);
  return [...(parentGone ? [`${familyNote}, so this count needs a new look`] : []),
    ...(missing ? [`${missing} candle${missing === 1 ? " is" : "s are"} missing, so the wrong-if line was not checked there`] : []),
    ...flatNotSettled(card), ...(candleNote ? [candleNote] : []),
    ...(memory.status === "PROCESS_ONLY" ? [memory.note] : [])];
}
/** Who made the count, when it was looked at, and whether it is settled. */
function label(card, it, {now, contract, last, candleNote, zones, memory}) {
  const {count, familyNote, refused} = it;
  const about = count ? {countId: count.id ?? null, madeBy: count.madeBy ?? null, publishFromUtc: count.publishFromUtc ?? null, parent: count.parent ?? null, words: count.words ?? null, saidAz: count.saidAz ?? null} : {};
  const why = notSettledBecause(card, it, candleNote, memory);
  return {...card, ...about, settled: why.length === 0, notSettledBecause: why, asOf: {price: now, contract, lastCandleCloseUtc: last ? iso(last.t + CANDLE_MS) : null, note: candleNote},
    zonesAvailable: Boolean(zones), ...(familyNote ? {notChecked: [...(card.notChecked ?? []), familyNote]} : {}), ...(refused.length ? {refusedCounts: refused} : {}), ...SAFE};
}

/** Rule 14: a small count finished (its last wave ended, or a new one started after it finished) while its bigger wave still runs. */
function askAboutBiggerWaves(items, cards) {
  for (const degree of DEGREES.slice(1)) {
    const it = items[degree], card = cards[degree], p = it.count?.parent, up = p ? items[p.degree] : null, done = card.status === "DONE";
    if (p && cards[p.degree].broken) card.warnings = [...card.warnings, `${DEGREE_NAMES[p.degree]}, the bigger wave, has a broken count.`];
    if (!done && card.status !== "RUNNING") continue;
    const running = up?.analysis?.shape.running;
    if (!running || running.wave !== p.wave || cards[p.degree].status !== "RUNNING") continue;
    const lm = it.count.lastMove, finished = done ? it.count.pattern : lm?.finished ?? null, endMs = done ? it.analysis.pts.at(-1).ms : azTime(lm?.to?.at)?.ms ?? null;
    if (!finished || endMs === null || running.from.ms === null || endMs <= running.from.ms) continue;
    const ask = {small: degree, bigger: p.degree, wave: p.wave, text: `${DEGREE_NAMES[degree]} ${PATTERN_LABELS[finished]} ${finished === "1-5" ? "are" : "is"} done. Is ${DEGREE_NAMES[p.degree]} ${waveText(p.wave)} done too?`};
    card.checkBiggerWave = ask;
    cards[p.degree].checkThisWave = [...(cards[p.degree].checkThisWave ?? []), ask];
  }
}

function finish(cards, {evalMs, memory}, extra = {}) {
  for (const d of DEGREES) cards[d].text = renderCardText(cards[d]);
  const problems = DEGREES.filter(d => cards[d].alertNeeded).map(d => ({kind: "CARD_PROBLEM", degree: d, key: cards[d].alertKey, text: `${DEGREE_NAMES[d]}: ${cards[d].problem.text}`}));
  return {schema: WAVE_CARDS_SCHEMA, evaluatedAtUtc: iso(evalMs), ...SAFE, degreeOrder: DEGREES, cards, alertsNeeded: [...problems, ...deadIdeas(cards)],
    notSettled: DEGREES.filter(d => !cards[d].settled && cards[d].status !== "NO_COUNT"), memory: {status: memory.status, note: memory.note ?? null}, ...extra};
}
/** Something that makes every card unusable, or null. */
function wholeProblem(doc, documentError, evaluationTimeMs, evalMs, memory) {
  if (evaluationTimeMs === null || !Number.isFinite(evalMs)) return issue(9, "there is no time to build the cards for");
  if (!doc && documentError) return issue(9, documentError);
  const errors = validateFile(doc);
  if (errors.length) return issue(9, "the count file cannot be used", errors.join("; "));
  if (memory.status === "UNREADABLE") return issue(7, "the saved list of broken counts cannot be read", memory.note);
  return memory.status === "LOST" ? issue(7, "the saved list of broken counts is gone", "a count that broke earlier could look good again") : null;
}

export function buildWaveCards({document: doc = null, documentError = null, bars10m = [], barContract = null, currentPrice = null, evaluationTimeMs = null, zonesText = null, memory = replayMemory()} = {}) {
  const evalMs = Number(evaluationTimeMs), every = p => finish(Object.fromEntries(DEGREES.map(d => [d, problemCard(d, p, null)])), {evalMs, memory});
  try {
    const bad = wholeProblem(doc, documentError, evaluationTimeMs, evalMs, memory);
    if (bad) return every(bad);
    const market = lookAtMarket({doc, bars10m, barContract, currentPrice, zonesText, evalMs, memory}), items = readCountsInForce(market), cards = {}, ready = {};
    for (const degree of DEGREES) { // big to small
      const card = oneCard(degree, {items, cards, market, ready});
      checkFamilyAgain(items[degree], card, items, cards);
      cards[degree] = label(card, items[degree], market);
    }
    markLineUps(DEGREES.map(d => cards[d]).filter(c => c.status === "RUNNING" || c.status === "DONE")); // a broken or not proven card marks nothing
    askAboutBiggerWaves(items, cards);
    checkSmallWaves(items, cards, market);
    const {contract, zones, candles, dropped, last, missingBetween, candleNote} = market;
    return finish(cards, market, {contract, zones: {available: Boolean(zones), note: zones ? null : "zones not available"},
      candles: {contract: barContract, used: candles.length, dropped, missing: candles.length ? missingBetween(candles[0].t, last.t) : null, note: candleNote}});
  } catch (err) { return every(issue(9, "the card script failed", String(err?.message ?? err))); }
}
