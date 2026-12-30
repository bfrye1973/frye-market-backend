// Engine 22 Wave Reader V2: from a good answer to the cards. First his answer is held against what he may answer now (allowed.js) and against the
// candles, then the count or the ideas go through the Card Builder's door (cards/submitCount.js), always as the bot, into the trial files.
// Every "no" comes back as reasons. Nothing here decides what a good count is.
import {candleOf} from "../cards/countFile.js";
import {lineFindings, standingSwings} from "../cards/proofLines.js";
import {ZONE_FILE} from "../cards/zones.js";
import {submitCount} from "../cards/submitCount.js";
import {DEGREE_NAMES, INTRADAY, money, PATTERNS} from "../cards/waveNames.js";
import {bare, boxesOfCount, mayGoOnNow, submissionFor} from "./countHelper.js";
import {START_OVER_TYPES} from "./settings.js";

const short = (s, n = 300) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`); // only the short reason on the card; the record keeps all his words
const runningWave = c => (c && !c.blank ? PATTERNS[c.pattern]?.[c.points.length - 1] ?? null : null);
const samePoints = (a, b) => a.pattern === b.pattern && a.points.length === b.points.length && a.points.every((p, i) => p.price === b.points[i].price && p.at === b.points[i].at);

/** What he took, as {change: {micro?, submicro?}, lines?, id?}: a number from the list, or his own count with the contract and parent filled in. */
function taken(take, {list, onCard, contract}) {
  if (typeof take === "string") {
    const c = list.counts.find(x => x.id === take);
    return c ? {id: c.id, change: c.change, lines: c.lines} : {why: `${take} is not on the list`};
  }
  const point = p => ({price: p.price, contract, at: p.at}), change = {};
  for (const d of INTRADAY) {
    if (!take[d]) continue;
    const {pattern, direction, points, correction, lastMove, shown, abcLookedFor} = take[d];
    if (!PATTERNS[pattern] || !["UP", "DOWN"].includes(direction)) return {why: `${DEGREE_NAMES[d]}: the pattern or the direction is not one of the form`};
    const micro = change.micro ?? onCard.micro, inMicro = d === "submicro" ? runningWave(micro) : null;
    const parent = inMicro ? {degree: "micro", wave: inMicro} : onCard[d]?.parent?.degree === "micro" ? null : onCard[d]?.parent ?? null;
    change[d] = {pattern, direction, points: points.map(point), parent, ...(correction ? {correction} : {}), ...(abcLookedFor === true ? {abcLookedFor} : {}),
      ...(lastMove ? {lastMove: {from: point(lastMove.from), to: point(lastMove.to), inside: lastMove.inside.map(point), finished: lastMove.finished, label: `the ${DEGREE_NAMES[d]} move before it`}} : {}),
      ...(shown?.length ? {shown: shown.map(m => ({from: point(m.from), to: point(m.to), inside: m.inside.map(point), finished: m.finished, label: "the smaller waves inside"}))} : {})};
  }
  return {change};
}
/** The possible end must be the furthest price of the running wave, on the candle that printed it, and its proof line a real swing the other way. */
function endProblem(degree, {end, prove}, {pack, candles, standing}) {
  const card = pack.cards[degree], up = card.direction === "UP", name = `${DEGREE_NAMES[degree]}, the possible end`, t = candleOf(end.at), c = candles.find(x => x.t === t), from = card.start?.ms ?? -Infinity;
  if (!c || (up ? c.high : c.low) !== end.price) return `${name}: the candle of ${end.at} did not print ${money(end.price)} as its ${up ? "high" : "low"}`;
  if (t < from) return `${name}: ${end.at} is before this wave started`;
  if (candles.some(x => x.t > from && (up ? x.high > end.price : x.low < end.price))) return `${name}: price went further than ${money(end.price)} in this wave`;
  if (prove.side !== (up ? "BELOW" : "ABOVE")) return `${name}: the end of a wave ${card.direction.toLowerCase()} is proven by a close ${up ? "below" : "above"} a line`;
  return standing.some(s => s.side === prove.side && s.price === prove.price) ? null : `${name}: ${money(prove.price)} is not a real ${up ? "low" : "high"} that no close has passed yet`;
}
/** May this count replace the one on the card for the reason he gives? */
function changeProblems(degrees, answers, change, {allowed, onCard}) {
  return degrees.flatMap(d => {
    const name = DEGREE_NAMES[d], {answer} = answers[d], mark = allowed[d].mark, old = onCard[d];
    if (["KEEP", "END_POSSIBLE", "DONT_KNOW"].includes(answer)) return [`${name}: you took a count that changes ${name}, but your answer for ${name} is ${answer}`];
    if (allowed[d].his) return [`${name}: the count on the card is Brian's and it holds. Write what you think in "disagree"`];
    if (answer === "IDEA_PROVED") return allowed.others.some(o => o.state === "PROVEN" && !o.blockedByHis && o.change[d] && samePoints(o.change[d], change[d])) ? [] : [`${name}: this is not the idea that price proved`];
    if (answer === "WAVE_DONE" && mark?.provenBy && old) {
      const ends = change[d].points.length > old.points.length ? change[d].points[old.points.length] : change[d].points[0];
      if (ends.price !== mark.price || ends.at !== mark.at) return [`${name}: your proven end mark is ${money(mark.price)} at ${mark.at}, and this count ends the wave somewhere else`];
    }
    return [];
  });
}
const lineOf = (l, contract) => ({price: l.price, side: l.side, contract});
/** One idea of his, whole: the count, and two lines on real swings. */
function ideaOf(x, i, state) {
  const t = taken(x.take, state), {contract, look, document} = state, where = `idea ${i + 1}`;
  if (t.why) return {why: `${where}: ${t.why}`};
  const lines = {prove: x.prove ? lineOf(x.prove, contract) : t.lines?.prove, kill: x.kill ? lineOf(x.kill, contract) : t.lines?.kill}, missing = ["prove", "kill"].filter(k => !lines[k]);
  if (missing.length) return {why: `${where}: it needs a ${missing.join(" and a ")} line on a real high or low`};
  if (lines.prove.side === lines.kill.side) return {why: `${where}: the two lines must be on two sides of price, one ABOVE and one BELOW`};
  const found = lineFindings(lines, look, document.rolls), wrong = [...found.bad, ...found.notSwing];
  return wrong.length ? {why: `${where}: ${wrong.join("; ")}`} : {idea: {name: short(x.name, 200), change: t.change, ...lines, ...(t.id ? {listId: t.id} : {})}};
}
const boxesFor = (change, state) => Object.fromEntries(Object.entries(change).map(([d, c]) => [d, boxesOfCount(d, c, {...state, small: change.submicro ?? null}).boxes ?? []]));

/** {ok, submission: what goes to the cards or null, ends, others, noCount} or {ok: false, reasons}. state = what prepareRead gives (readOnce.js). */
export function planAnswer(answer, state) {
  const {allowed, onCard, pack, document, candles, contract, trial} = state, reasons = [], by = d => answer[d].answer;
  for (const d of INTRADAY) if (!allowed[d].answers.includes(by(d))) reasons.push(`${DEGREE_NAMES[d]}: ${by(d)} is not possible now (${allowed[d].why}). You may answer ${allowed[d].answers.join(", ")}`);
  if (reasons.length) return {ok: false, reasons};
  const standing = standingSwings(state.look, document.rolls), ends = {};
  for (const d of INTRADAY.filter(x => by(x) === "END_POSSIBLE")) {
    const why = endProblem(d, answer[d], {pack, candles, standing});
    if (why) reasons.push(why); else ends[d] = {wave: pack.cards[d].wave, price: answer[d].end.price, at: answer[d].end.at, prove: lineOf(answer[d].prove, contract)};
  }
  const noCount = INTRADAY.filter(d => by(d) === "DONT_KNOW"), ideasFor = INTRADAY.filter(d => by(d) === "NEW_IDEAS"), changing = INTRADAY.filter(d => ["WAVE_DONE", "IDEA_PROVED", "FIRST_COUNT"].includes(by(d)));
  const ideas = answer.ideas.map((x, i) => ideaOf(x, i, state));
  reasons.push(...ideas.flatMap(x => (x.why ? [x.why] : [])));
  if (ideasFor.length && !ideas.length) reasons.push("the count broke, so you must give one to three ideas, or say DONT_KNOW");
  if (ideasFor.length && changing.length) reasons.push("ideas for a broken count and a change of the other card cannot go together; write the ideas first");
  // Brian, 12/25: every time we are off he starts over with the charts, goes through chapter 3 type by type, and says why he was wrong.
  const broke = noCount.filter(d => pack.cards[d].broken && !state.records.some(r => r.whyWrong && r.asOfMs >= Date.parse(pack.cards[d].broken.closeAtUtc))); // "I don't know" is fine, but once per break he still does the work
  if (ideasFor.length || broke.length) {
    if (!answer.whyWrong) reasons.push("the count broke: say why it was wrong (whyWrong)");
    const said = answer.startOver.map(x => x.type), missing = START_OVER_TYPES.filter(t => !said.includes(t));
    if (missing.length) reasons.push(`the count broke: startOver must go through every type. Missing: ${missing.join(", ")}`);
  }
  let submission = null;
  if (changing.length) {
    const t = answer.take ? taken(answer.take, state) : {why: "you change a count, but take is empty"};
    if (t.why) reasons.push(t.why);
    else {
      const {degrees, how} = mayGoOnNow(t.change, state), change = Object.fromEntries(degrees.map(d => [d, t.change[d]])), proved = changing.every(d => by(d) === "IDEA_PROVED");
      if (how === "ON_CARD") reasons.push("this is the count that is on the card already");
      if (how === "OTHER" && !proved && !changing.every(d => by(d) === "FIRST_COUNT")) reasons.push("this count is not the next step of the one on the card, so it can only be an other idea");
      for (const d of changing.filter(x => !degrees.includes(x))) reasons.push(`${DEGREE_NAMES[d]}: you say ${by(d)}, but the count you took does not change ${DEGREE_NAMES[d]}`);
      reasons.push(...changeProblems(degrees, answer, change, state));
      submission = submissionFor(change, boxesFor(change, state), pack, short(degrees.map(d => answer[d].why).join(" ")));
    }
  } else if (answer.take) reasons.push("you took a count, but your answers do not change one");
  if (ideasFor.length && !reasons.length) {
    const only = change => Object.fromEntries(ideasFor.map(d => [d, change[d]])), lost = ideas.findIndex(x => ideasFor.some(d => !x.idea.change[d]));
    if (lost >= 0) reasons.push(`idea ${lost + 1}: it must hold a count for ${ideasFor.map(d => DEGREE_NAMES[d]).join(" and ")}`);
    else submission = {...submissionFor(only(ideas[0].idea.change), {}, pack, short(ideasFor.map(d => answer[d].why).join(" "))), counts: undefined, boxes: undefined, status: "NOT_PROVEN",
      ideas: ideas.map(({idea}) => ({name: idea.name, prove: idea.prove, kill: idea.kill, counts: only(idea.change), boxes: boxesFor(only(idea.change), state)}))};
  }
  // Other ideas next to a good count go on no card. They are still checked as counts, so price can only prove one the cards would take.
  const others = ideasFor.length ? [] : ideas.filter(x => x.idea).map(x => x.idea);
  others.forEach((o, i) => { if (!o.listId) { const r = trial(submissionFor(o.change, boxesFor(o.change, state), pack), {open: Object.keys(o.change)}); if (!r.accepted) reasons.push(`idea ${i + 1}: ${r.reasons.join("; ")}`); } });
  const done = Object.fromEntries(changing.filter(d => by(d) === "WAVE_DONE" && allowed[d].mark).map(d => [d, {wave: allowed[d].mark.wave, price: allowed[d].mark.price, at: allowed[d].mark.at}]));
  return reasons.length ? {ok: false, reasons: [...new Set(reasons)]} : {ok: true, submission, ends, others, noCount, done};
}

/** Sends the plan to the Card Builder's door. {ok, pack, endOnCard} or {ok: false, reasons}. */
export function sendPlan(plan, state, {paths, io}) {
  const {bars10m, barContract, nowMs, pack, onCard} = state, send = submission => submitCount({submission, bars10m, barContract, nowMs, storePath: paths.storePath, memoryPath: paths.memoryPath, zoneFile: state.zoneFile ?? ZONE_FILE, ...(io ? {io} : {})});
  if (plan.submission) {
    const r = send(JSON.parse(JSON.stringify(plan.submission)));
    return r.accepted ? {ok: true, pack: r.pack, revision: r.revision} : {ok: false, reasons: r.reasons};
  }
  // "End possible" on a count of his own goes on the card. On Brian's own count the cards take no mark from the bot, so there it stays in his read.
  const own = Object.keys(plan.ends).filter(d => onCard[d].madeBy === "bot" && !onCard[d].brianPart), marked = Object.fromEntries(own.map(d => [d, {...bare(onCard[d]), possibleEnd: {price: plan.ends[d].price, contract: state.contract, at: plan.ends[d].at}}]));
  const fresh = Object.fromEntries(Object.entries(marked).filter(([d, c]) => onCard[d].possibleEnd?.price !== c.possibleEnd.price || onCard[d].possibleEnd?.at !== c.possibleEnd.at));
  if (!Object.keys(fresh).length) return {ok: true, pack};
  const r = send(submissionFor(fresh, Object.fromEntries(Object.keys(fresh).map(d => [d, pack.cards[d].levels.map(l => l.price)])), pack, "end possible"));
  return r.accepted ? {ok: true, pack: r.pack, revision: r.revision} : {ok: true, pack, endNotOnCard: r.reasons};
}

/** What his two cards say after this read: the card's own text, his "no count", and his end mark with the name of the wave. */
export function hisCards({pack, noCount = [], marks = {}, done = {}, answer = null}) {
  return Object.fromEntries(INTRADAY.map(d => {
    const card = pack.cards[d], mark = marks[d], name = DEGREE_NAMES[d];
    if (noCount.includes(d)) return [d, {status: "NO_COUNT", countId: card.countId ?? null, text: `${name.toUpperCase()}\nNo count: the bot does not know now. ${answer?.[d]?.why ?? ""}`.trim()}];
    const end = done[d] ? `Done: ${name} wave ${done[d].wave} at ${money(done[d].price)} (${done[d].at.slice(5)} AZ).` : mark && !mark.passed ? `End possible: ${name} wave ${mark.wave} at ${money(mark.price)} (${mark.at.slice(5)} AZ). Done when a 10-minute candle closes ${mark.prove.side.toLowerCase()} ${money(mark.prove.price)}.` : null;
    return [d, {status: card.status, countId: card.countId ?? null, wave: card.wave, direction: card.direction, end: end ? {state: done[d] ? "DONE" : "POSSIBLE", wave: (done[d] ?? mark).wave, price: (done[d] ?? mark).price} : null, text: [card.text, end].filter(Boolean).join("\n")}];
  }));
}

/** His Minute ideas for Brian: each one held against the same wave rules and real highs and lows. They go on no card and in no count file. */
export function checkMinuteIdeas(ideas, state) {
  const good = [], left = [];
  ideas.forEach((x, i) => {
    const {contract, look, document, nowMs} = state, point = p => ({price: p.price, contract, at: p.at}), {pattern, direction, points, correction, lastMove, abcLookedFor} = x.count;
    const where = `Minute idea ${i + 1} "${x.name}"`;
    if (!PATTERNS[pattern] || !["UP", "DOWN"].includes(direction)) { left.push(`${where}: the pattern or the direction is not one of the form`); return; }
    const count = {pattern, direction, points: points.map(point), parent: null, ...(correction ? {correction} : {}), ...(abcLookedFor === true ? {abcLookedFor} : {}), ...(lastMove ? {lastMove: {from: point(lastMove.from), to: point(lastMove.to), inside: lastMove.inside.map(point), finished: lastMove.finished, label: "the Minute move before it"}} : {})};
    const prove = lineOf(x.prove, contract), kill = lineOf(x.kill, contract), a = boxesOfCount("minute", count, {document, contract, nowMs}), found = lineFindings({prove, kill}, look, document.rolls), bad = [...(a.problem ? [a.problem] : []), ...found.bad, ...found.notSwing];
    if (bad.length) left.push(`${where}: ${bad.join("; ")}`); else good.push({name: short(x.name, 200), why: x.why, count, prove, kill, boxes: a.boxes, wrongIf: a.wrongIf});
  });
  return {good, left};
}
