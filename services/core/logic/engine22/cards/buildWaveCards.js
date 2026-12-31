// Engine 22 wave cards: the ONE card builder for all six waves (Brian, 12/22: "Group 1 should write all of them").
// Input is data: the count file, finished 10-minute candles, the zone text, and the memory of breaks and green boxes. A recount is a new
// entry in the count file, never new code. Rule numbers below are the card builder rule sheet's.
// Display and evidence only: no trade permission, and a failed check always shows as a problem (rule 9), never as an older count.
// Pure apart from filling `memory.data`; the caller opens and saves the memory. Never throws.
import {openAt} from "./marketOpen.js"; // market-hours helper only
import {analyse, familyProblem, issue, sha} from "./analyseCount.js";
import {rememberBreak} from "./breakRecord.js";
import {CANDLE_MS, finishedCandles} from "./candles.js";
import {replayMemory} from "./cardMemory.js";
import {biggerLimits, countCard} from "./countCard.js";
import {azTime, countInForce, utcMs, validateFile} from "./countFile.js";
import {brianPartOf} from "./countPoints.js";
import {flatNotSettled} from "./flats.js";
import {follow} from "./followCount.js";
import {markLineUps} from "./lineUps.js";
import {contractAt} from "./priceFrame.js";
import {renderCardText} from "./renderCardText.js";
import {PATTERN_LABELS} from "./shapeRules.js";
import {checkSmallWaves, legsInA, smallHistory} from "./smallWaves.js";
import {DEGREES, DEGREE_NAMES, isIntraday, standsAlone, waveText} from "./waveNames.js";
import {countsNow} from "./whichCount.js";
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
  const missingBetween = (a, b) => { let n = 0; for (let t = a; t < b; t += CANDLE_MS) if (!have.has(t) && openAt(t)) n++; return n; };
  let openSince = evalMs;
  while (evalMs - openSince < STALE_MS && openAt(openSince)) openSince -= CANDLE_MS;
  const stale = openAt(evalMs) && evalMs - openSince >= STALE_MS && !(last && evalMs - (last.t + CANDLE_MS) <= STALE_MS);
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
    if (f.problem) { it.problem = f.problem; it.analysis = null; } else if (f.note) Object.assign(it, {familyNote: f.note, parentGone: f.gone === true, tellNote: f.tell === true});
  }
  return items;
}

/** Micro broke while this Submicro count was on: the small count inside it is void too (what the live cards do today). Remembered. Not when the Submicro
 *  count is Brian's and the Micro count is a bot's: his count comes off only by his own line (locked 12/30). It stays on the card and is not settled, also
 *  after price proved a new Micro idea or the bot wrote a next Micro count: new trades stay stopped until Brian gives a count (remembered by count id). */
function brokeWithMicro(it, cards, {contract, memory}, micro) {
  const {degree, count, analysis} = it, his = degree === "submicro" && brianPartOf(count) !== null, key = `${count.id}:microBroke`; // kept next to the ideas: in the list of breaks it would read as a break of his own count
  if (his && memory.data.ideas[key]) it.microBroke = true;
  const top = degree === "submicro" && count.parent?.degree === "micro" ? cards.micro.broken ?? cards.micro.provenByPrice?.before ?? null : null;
  if (!top || Date.parse(top.closeAtUtc) < utcMs(count.publishFromUtc)) return null;
  if (his && micro?.madeBy === "bot") {
    memory.data.ideas[key] ??= {id: key, atUtc: top.closeAtUtc, close: top.close};
    it.microBroke = true;
    return null;
  }
  return rememberBreak({count, analysis, memory}, {line: "BIGGER_WAVE", what: "Micro, the bigger wave, broke", price: top.price, side: top.side, contract,
    close: top.close, closeAtUtc: top.closeAtUtc, startMs: Date.parse(top.closeAtUtc) - CANDLE_MS});
}
const NOTHING = {wave: null, direction: null, levels: [], waves: [], running: null, warnings: [], lookFor: [], notChecked: []};
const ideaFacts = ideas => (ideas ? {ideas: {setId: ideas.setId, joint: ideas.joint, madeBy: ideas.madeBy, publishFromUtc: ideas.publishFromUtc, showing: ideas.showing, allDead: ideas.allDead, problems: ideas.problems,
  list: ideas.list.map(({card: _card, ...facts}) => facts)}} : {});
/** What broke: the close, and which wave of which count it was. */
function breakFacts({degree, count, analysis}, state, {now, contract}) {
  const old = countCard({degree, count, analysis, state, zones: null, now, contract}), {countId: _c, startMs: _s, ...broken} = state.broken;
  // Brian's own Minute and bigger counts are never wiped by a line (Brian, 12/31 11:08): his waves and boxes go along, for the live card to keep showing.
  const kept = !isIntraday(degree) && count.madeBy === "owner" ? {kept: old} : {};
  return {...broken, wave: old.wave, pattern: old.pattern, direction: old.direction, start: old.start, ...kept};
}
/** A broken count: the best idea if there is one, else no boxes. */
function brokenCard({degree}, broken, ideas) {
  const show = ideas?.list.find(i => i.id === ideas.showing) ?? null, {kept, ...facts} = broken;
  return {...(show ? show.card : {degree, ...NOTHING}), status: show ? "NOT_PROVEN" : "BROKEN", broken: facts, ...(kept && !show ? {kept} : {}), waitingFor: isIntraday(degree) ? "the bot's ideas or a new count" : "Brian's recount",
    ...(show ? {idea: {id: show.id, rank: show.rank, name: show.name, state: show.state, proveLine: show.proveLine, killLine: show.killLine, decidedAtUtc: show.decidedAtUtc}} : {}), ...ideaFacts(ideas)};
}
/** One count through the candles and the memory. {problem}, or {state}: state.broken says whether it is broken. */
function followOne(it, {cards, market, micro}) {
  const state = follow({count: it.count, analysis: it.analysis, ...market});
  if (state.problem) return {problem: state.problem};
  state.broken ??= brokeWithMicro(it, cards, market, micro);
  return {state};
}
/** The card of one size. now = the count on each card, saved = the count it took over from (whichCount.js). A card that turns out to be a problem, or a
 *  saved count that is still good, is written back into `now`, so the smaller cards see it. */
function oneCard(degree, {ideas: {[degree]: ideas = null}, now, saved, cards, market}) {
  const it = saved[degree], all = {cards, market, micro: saved.micro?.count ?? null};
  const stop = problem => { now[degree] = {...now[degree], problem, analysis: null}; return problemCard(degree, problem, now[degree].count); };
  const good = (x, state) => countCard({degree, count: x.count, analysis: x.analysis, state, ...market, above: biggerLimits(x.count, d => (cards[d]?.broken ? null : now[d]))});
  try {
    if (it.problem) return problemCard(degree, it.problem, it.count);
    if (!it.count || it.count.blank) return {degree, status: "NO_COUNT", ...NOTHING};
    const first = followOne(it, all);
    if (first.problem) return stop(first.problem);
    if (!first.state.broken) { now[degree] = it; return good(it, first.state); }
    const before = breakFacts(it, first.state, market);
    if (!ideas?.live) return brokenCard(it, before, ideas);
    // Price proved an idea: from that moment it is the count, by itself (the Broken Count Rule). Nobody has to send it again.
    const {rank, name, provenAtUtc, decidedByClose, proveLine, id} = ideas.list.find(i => i.id === ideas.live.id), live = now[degree], next = followOne(live, all);
    if (next.problem) return stop(next.problem);
    if (next.state.broken) return brokenCard(live, breakFacts(live, next.state, market), {...ideas, showing: null});
    return {...good(live, next.state), provenByPrice: {id, rank, name, atUtc: provenAtUtc, close: decidedByClose, line: {price: proveLine.price, side: proveLine.side}, before}, ...ideaFacts(ideas)};
  } catch (err) { return stop(issue(9, "the card script failed on this count", String(err?.message ?? err))); }
}
/** A count that price just proved, or a Submicro count whose Micro count was: checked again against the bigger wave as it is now. */
function checkFamilyAgain(it, card, items, cards) {
  const p = it.count?.parent;
  if (!it.analysis || !(card.provenByPrice || cards[p?.degree]?.provenByPrice)) return;
  const f = familyProblem(it, p ? items[p.degree] : null);
  Object.assign(it, {familyNote: f.note ?? f.problem?.text.replace(/^Problem: /, ""), parentGone: f.gone === true || Boolean(f.problem), tellNote: f.tell === true});
}
/** Why this card may not be read as THE count, or []. A broken, not proven or problem card never may; nor may one whose lines are not being
 *  checked, because a close past them could be hiding. */
function notSettledBecause(card, {parentGone, familyNote, microBroke}, candleNote, memory, bigger) {
  if (card.status !== "RUNNING" && card.status !== "DONE") return card.status === "NO_COUNT" ? ["there is no count"] : [`the card is ${card.status.toLowerCase().replaceAll("_", " ")}`];
  const missing = card.checkedSince.holes.reduce((n, h) => n + h.candles, 0);
  return [...(parentGone ? [`${familyNote}, so this count needs a new look`] : []),
    ...(microBroke ? ["Micro, the bigger wave, broke while this count was on, so it needs Brian's look"] : []),
    ...(bigger?.status === "PROBLEM" && !standsAlone(card.degree, bigger.degree) ? [`the ${DEGREE_NAMES[bigger.degree]} card, the bigger wave, has a problem`] : []),
    ...(missing ? [`${missing} candle${missing === 1 ? " is" : "s are"} missing, so the wrong-if line was not checked there`] : []),
    ...flatNotSettled(card), ...(candleNote ? [candleNote] : []),
    ...(memory.status === "PROCESS_ONLY" ? [memory.note] : [])];
}
/** Who made the count, when it was looked at, and whether it is settled. */
function label(card, it, {now, contract, last, candleNote, zones, memory}, bigger) {
  const {count, familyNote, refused} = it;
  const about = count ? {countId: count.id ?? null, madeBy: count.madeBy ?? null, publishFromUtc: count.publishFromUtc ?? null, parent: count.parent ?? null, words: count.words ?? null, saidAz: count.saidAz ?? null} : {};
  const why = notSettledBecause(card, it, candleNote, memory, bigger[count?.parent?.degree]);
  return {...card, ...about, settled: why.length === 0, notSettledBecause: why, asOf: {price: now, contract, lastCandleCloseUtc: last ? iso(last.t + CANDLE_MS) : null, note: candleNote},
    zonesAvailable: Boolean(zones), ...(familyNote ? {notChecked: [...(card.notChecked ?? []), familyNote]} : {}), ...(refused.length ? {refusedCounts: refused} : {}), ...SAFE};
}

/** The nearest bigger wave of this count whose count is broken, or whose card has a problem: its size, or null. */
function wrongAbove(count, items, cards) {
  for (let p = count?.parent; p; p = items[p.degree].count?.parent) if (cards[p.degree].broken || cards[p.degree].status === "PROBLEM") return p.degree;
  return null;
}
/** Rule 14: a small count finished (its last wave ended, or a new one started after it finished) while its bigger wave still runs. */
function askAboutBiggerWaves(items, cards) {
  for (const degree of DEGREES.slice(1)) {
    const it = items[degree], card = cards[degree], p = it.count?.parent, up = p ? items[p.degree] : null, done = card.status === "DONE", broke = wrongAbove(it.count, items, cards), live = done || card.status === "RUNNING";
    const alone = live && standsAlone(degree, broke ?? p?.degree) ? " This count stands on its own." : "";
    const say = [...(broke && card.status !== "PROBLEM" ? [`${DEGREE_NAMES[broke]}, the bigger wave, has a ${cards[broke].broken ? "broken count" : "problem on its card"}`] : []),
      ...(alone && it.tellNote ? [`${it.familyNote[0].toUpperCase()}${it.familyNote.slice(1)}`] : [])];
    card.warnings = [...card.warnings, ...say.map(x => `${x}.${alone}`)];
    if (!live) continue;
    const running = up?.analysis?.shape.running;
    if (!running || running.wave !== p.wave || cards[p.degree].status !== "RUNNING") continue;
    const lm = it.count.lastMove, finished = done ? it.count.pattern : lm?.finished ?? null, endMs = done ? it.analysis.pts.at(-1).ms : azTime(lm?.to?.at)?.ms ?? null;
    if (!finished || endMs === null || running.from.ms === null || endMs <= running.from.ms) continue;
    const ask = {small: degree, bigger: p.degree, wave: p.wave, text: `${DEGREE_NAMES[degree]} ${PATTERN_LABELS[finished]} ${finished === "1-5" ? "are" : "is"} done. Is ${DEGREE_NAMES[p.degree]} ${waveText(p.wave)} done too?`};
    card.checkBiggerWave = ask;
    cards[p.degree].checkThisWave = [...(cards[p.degree].checkThisWave ?? []), ask];
  }
}

/** Every card whose count is broken now, for the phone text "your count broke". The key stays the same for one break, so one break is one text. */
const brokenCounts = cards => DEGREES.filter(d => cards[d].broken && !cards[d].provenByPrice).map(d => {
  const b = cards[d].broken;
  return {kind: "COUNT_BROKEN", degree: d, key: `broken:${d}:${b.price}:${b.closeAtUtc}`, closeAtUtc: b.closeAtUtc, text: `${DEGREE_NAMES[d]} count broke: a 10-minute candle closed ${b.close.toFixed(2)}, ${String(b.side).toLowerCase()} ${b.price.toFixed(2)}.`};
});
function finish(cards, {evalMs, memory}, extra = {}) {
  for (const d of DEGREES) cards[d].text = renderCardText(cards[d]);
  const problems = DEGREES.filter(d => cards[d].alertNeeded).map(d => ({kind: "CARD_PROBLEM", degree: d, key: cards[d].alertKey, text: `${DEGREE_NAMES[d]}: ${cards[d].problem.text}`}));
  return {schema: WAVE_CARDS_SCHEMA, evaluatedAtUtc: iso(evalMs), ...SAFE, degreeOrder: DEGREES, cards, alertsNeeded: [...problems, ...deadIdeas(cards)], brokenCounts: brokenCounts(cards),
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

/** All six cards, big to small. */
function sixCards(market) {
  const {ideas, now: items, saved} = countsNow(readCountsInForce(market), market), cards = {};
  for (const degree of DEGREES) {
    const card = oneCard(degree, {ideas, now: items, saved, cards, market});
    checkFamilyAgain(items[degree], card, items, cards);
    cards[degree] = label(card, items[degree], market, cards);
  }
  return {items, cards};
}

export function buildWaveCards({document: doc = null, documentError = null, bars10m = [], barContract = null, currentPrice = null, evaluationTimeMs = null, zonesText = null, memory = replayMemory()} = {}) {
  const evalMs = Number(evaluationTimeMs), every = p => finish(Object.fromEntries(DEGREES.map(d => [d, problemCard(d, p, null)])), {evalMs, memory});
  try {
    const bad = wholeProblem(doc, documentError, evaluationTimeMs, evalMs, memory);
    if (bad) return every(bad);
    const market = lookAtMarket({doc, bars10m, barContract, currentPrice, zonesText, evalMs, memory});
    const {items, cards} = sixCards(market);
    markLineUps(DEGREES.map(d => cards[d]).filter(c => c.status === "RUNNING" || c.status === "DONE")); // a broken or not proven card marks nothing
    askAboutBiggerWaves(items, cards);
    checkSmallWaves(items, cards, market);
    const {contract, zones, candles, dropped, last, missingBetween, candleNote} = market;
    return finish(cards, market, {contract, zones: {available: Boolean(zones), note: zones ? null : "zones not available"},
      candles: {contract: barContract, used: candles.length, dropped, missing: candles.length ? missingBetween(candles[0].t, last.t) : null, note: candleNote}});
  } catch (err) { return every(issue(9, "the card script failed", String(err?.message ?? err))); }
}
