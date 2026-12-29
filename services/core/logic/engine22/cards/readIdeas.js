// Engine 22 wave cards: the ideas of the Broken Count Rule.
import {analyse, familyProblem, sha} from "./analyseCount.js";
import {CANDLE_MS} from "./candles.js";
import {away, biggerLimits, countCard} from "./countCard.js";
import {countProblem, MAX_IDEAS, utcMs} from "./countFile.js";
import {follow} from "./followCount.js";
import {checkLine} from "./lines.js";
import {baseContract, convertPrice} from "./priceFrame.js";
import {isIntraday} from "./waveNames.js";

const byTime = (x, y) => Date.parse(x.atUtc) - Date.parse(y.atUtc);
/** The newest set of ideas written for this broken count, or null. */
const setFor = (doc, count, evalMs) => (doc.ideas ?? []).filter(s => s?.forCount === count.id && utcMs(s.publishFromUtc) !== null && utcMs(s.publishFromUtc) <= evalMs)
  .sort((x, y) => utcMs(y.publishFromUtc) - utcMs(x.publishFromUtc))[0] ?? null;

/** The count of one idea, as a count entry. id = the idea's own id, "set#1". */
const entryOf = (set, idea, degree, id) => ({...idea.count, degree, id, madeBy: set.madeBy, words: set.words, reason: set.reason, saidAz: set.saidAz ?? null, publishFromUtc: set.publishFromUtc});
export function ideaCount(doc, id) {
  const [setId, n] = String(id).split("#"), set = (doc.ideas ?? []).find(s => s.id === setId), idea = set?.list?.[Number(n) - 1];
  return idea ? entryOf(set, idea, set.degree, id) : null;
}
/** Were the ideas for these two cards written together? */
export const writtenTogether = (doc, a, b, evalMs) => { const x = a && setFor(doc, a, evalMs), y = b && setFor(doc, b, evalMs); return Boolean(x?.joint && x.joint === y?.joint); };

/** The prove and kill lines in today's contract. {problem} when one is missing or they cross. */
function linesOf(idea, rank, fromMs, {contract, rolls}) {
  const lines = {};
  for (const k of ["prove", "kill"]) {
    const l = idea[k];
    if (!l || !["ABOVE", "BELOW"].includes(l.side) || typeof l.price !== "number") return {problem: `it has no ${k} line`};
    lines[k] = {side: l.side, price: convertPrice(l.price, l.contract, contract, rolls), fromMs, what: `idea ${rank} ${k} line`};
  }
  const {prove, kill} = lines;
  return prove.side === kill.side || (prove.side === "ABOVE" ? prove.price <= kill.price : prove.price >= kill.price) ? {problem: "its prove and kill lines cross"} : {lines};
}
/** What price has decided so far: the first close past the prove line, and the first one that kills it. Kept in the memory. */
function decidedBy({idea, id, analysis, lines, state, publishFromUtc}, {contract, rolls, candles, memory, evalMs}) {
  const base = baseContract(rolls), key = sha([analysis.key, publishFromUtc, ...["prove", "kill"].map(k => convertPrice(idea[k].price, idea[k].contract, base, rolls))]), found = {};
  const hits = {proven: [checkLine(lines.prove, candles).broken], dead: [checkLine(lines.kill, candles).broken, state.broken]};
  for (const k of ["proven", "dead"]) {
    const seen = hits[k].filter(Boolean).map(h => ({state: k, id, atUtc: h.closeAtUtc, close: h.close, contract})), kept = memory.data.ideas[`${key}:${k}`];
    found[k] = [kept, ...seen].filter(f => f && Date.parse(f.atUtc) <= evalMs).sort(byTime)[0] ?? null;
  }
  return {key, found};
}
/** The Submicro half of a Micro idea they were written with, or null. */
function halfOf(set, rank, {doc, contract, evalMs, legsInA}) {
  const other = set.joint && set.degree === "micro" ? (doc.ideas ?? []).find(s => s.joint === set.joint && s.degree === "submicro" && utcMs(s.publishFromUtc) <= evalMs) : null, idea = other?.list?.[rank - 1];
  const c = idea ? entryOf(other, idea, "submicro", `${other.id}#${rank}`) : null, a = c && !c.blank && !countProblem(c, doc) ? analyse(c, doc, contract, legsInA(c, null)) : null;
  return a && !a.problem ? {degree: "submicro", count: c, analysis: a} : null;
}
/** One idea, checked like a count. {why} when it cannot be used. */
function readIdea({idea, rank, id, set, degree, bigger, withFlat, smallNow}, item, market) {
  const {doc, contract, rolls, legsInA} = market, c = entryOf(set, idea, degree, id);
  const shape = countProblem(c, doc);
  if (shape || c.blank) return {why: shape?.text ?? "no count"};
  const half = halfOf(set, rank, market), read = analyse(c, doc, contract, legsInA(c, half?.count ?? smallNow));
  if (read.problem) return {why: read.problem.text};
  const a = withFlat({degree, count: c, analysis: read}, half).analysis;
  Object.assign(item, {count: c, analysis: a}); // for the smaller wave of the same idea, taken off again in settleIdeas
  const family = familyProblem({degree, count: c, analysis: a}, c.parent ? bigger(c.parent.degree) : null);
  if (family.problem) return {why: family.problem.text};
  const {lines, problem} = linesOf(idea, rank, utcMs(set.publishFromUtc) - CANDLE_MS, {contract, rolls});
  if (problem) return {why: problem};
  const state = follow({count: c, analysis: a, ...market});
  if (state.problem) return {why: state.problem.text};
  return {state: "OPEN", ...decidedBy({idea, id, analysis: a, lines, state, publishFromUtc: set.publishFromUtc}, market), countKey: a.key, lines,
    cardOf: () => countCard({degree, count: c, analysis: a, state, ...market, above: biggerLimits(c, bigger)})};
}

/** Up to three ideas for a broken Submicro or Micro count (the Broken Count Rule). Prices decide each idea's state, on finished candles that
 *  close after the ideas were written: past the kill line, or past a line of the idea's own count = DEAD for good; past the prove line =
 *  PROVEN, and from then on it is the count on the card (set.live). Both are remembered. bigger(degree, joint, index) = the bigger wave's half of the same idea, or its count in force. */
export function readIdeas({degree, count, bigger, withFlat, smallNow, ...market}) {
  const set = isIntraday(degree) && count && !count.blank ? setFor(market.doc, count, market.evalMs) : null;
  if (!set) return null;
  const out = {setId: set.id ?? null, joint: set.joint ?? null, madeBy: set.madeBy ?? null, publishFromUtc: set.publishFromUtc, problems: [], list: []};
  if (!Array.isArray(set.list) || !set.list.length || set.list.length > MAX_IDEAS) return {...out, problems: [`there must be 1 to ${MAX_IDEAS} ideas`]};
  out.list = set.list.map((idea, i) => {
    const rank = i + 1, id = `${set.id}#${rank}`, item = {id, rank, name: idea?.name ?? null, state: "CANNOT_USE"};
    let r;
    try { r = readIdea({idea, rank, id, set, degree, bigger: d => bigger(d, out.joint, i), withFlat, smallNow}, item, market); } catch (err) { r = {why: String(err?.message ?? err)}; }
    if (r.why === undefined) return Object.assign(item, r);
    out.problems.push(`idea ${rank}: ${r.why}`);
    return item;
  });
  return out;
}
/** Micro and Submicro ideas written together are one idea: what decides one decides both. Then each idea gets its state. */
export function settleIdeas(byDegree, {memory, now, contract, rolls}) {
  const sets = Object.values(byDegree).filter(Boolean), joint = sets.length === 2 && sets[0].joint && sets[0].joint === sets[1].joint;
  if (joint) for (const [i, a] of sets[0].list.entries()) {
    const b = sets[1].list[i];
    if (!a?.found || !b?.found) { for (const x of [a, b]) if (x?.found) { x.state = "CANNOT_USE"; delete x.found; } continue; }
    for (const k of ["proven", "dead"]) a.found[k] = b.found[k] = [a.found[k], b.found[k]].filter(Boolean).sort(byTime)[0] ?? null;
  }
  for (const set of sets) {
    set.live = null;
    set.list = set.list.map(({count, analysis, key, found, lines, cardOf, ...idea}) => {
      if (!found) return idea;
      const {dead} = found, proven = found.proven && !(dead && Date.parse(dead.atUtc) <= Date.parse(found.proven.atUtc)) ? found.proven : null;
      for (const [k, f] of [["proven", proven], ["dead", dead]]) if (f && !memory.data.ideas[`${key}:${k}`]) memory.data.ideas[`${key}:${k}`] = {...f, id: idea.id};
      if (proven && !dead) set.live ??= {id: idea.id, count, analysis};
      const fact = dead ?? proven, shown = l => ({price: l.price, side: l.side, pointsAway: away(l.price, now)});
      return {...idea, state: dead ? "DEAD" : proven ? "PROVEN" : "OPEN", provenAtUtc: proven?.atUtc ?? null, deadAtUtc: dead?.atUtc ?? null, decidedAtUtc: fact?.atUtc ?? null,
        decidedByClose: fact ? convertPrice(fact.close, fact.contract, contract, rolls) : null, proveLine: shown(lines.prove), killLine: shown(lines.kill), card: cardOf()};
    });
    const usable = set.list.filter(i => i.state !== "CANNOT_USE");
    set.showing = (usable.find(i => i.state === "PROVEN") ?? usable.find(i => i.state === "OPEN"))?.id ?? null;
    set.allDead = usable.length > 0 && usable.every(i => i.state === "DEAD");
  }
}
