// Engine 22 wave cards: every check a new count or idea must pass before it is saved. A candidate file is checked by building the cards with
// it, so the saved count and the shown card can never follow different rules. Nothing here writes.
import {identity, readingKey} from "./analyseCount.js";
import {samePoints} from "./breakRecord.js";
import {barsForGate, botFindings, extremeFindings} from "./botGate.js";
import {buildWaveCards} from "./buildWaveCards.js";
import {CANDLE_MS, candleStartMs, finishedCandles} from "./candles.js";
import {replayMemory} from "./cardMemory.js";
import {azText, azTime, candleOf, countInForce, validateFile} from "./countFile.js";
import {knownPoints, namedPoints} from "./countPoints.js";
import {lineFindings} from "./proofLines.js";
import {ideaCount} from "./readIdeas.js";
import {comparableFromMs, contractAt, convertPrice} from "./priceFrame.js";
import {DEGREES, DEGREE_NAMES, money} from "./waveNames.js";

/** A copy of the live memory, so a trial build cannot leave marks in it. */
const trial = memory => ({...replayMemory(), data: structuredClone(memory.data)});
export const buildWith = (document, {bars10m, barContract, nowMs, memory}, mem = trial(memory)) => buildWaveCards({document, bars10m, barContract, evaluationTimeMs: nowMs, memory: mem});

/** Every new price against the wick its candle printed. A price that was already saved is not asked again. */
function wickCheck({count, name, doc, known, look}) {
  const wrong = [], notSeen = [], {byStart, first, finished, contract} = look;
  for (const {point: p, role, what, top} of namedPoints(count)) {
    if (p.price === null || known(p, role)) continue;
    const t = candleOf(p.at), price = convertPrice(p.price, p.contract, contract, doc.rolls);
    const label = `${name}, ${what} ${money(p.price)}${p.contract === contract ? "" : ` ${p.contract}, which is ${money(price)} ${contract}`} (${p.at ?? "no time"})`;
    if (t !== null && t !== azTime(p.at).ms) { wrong.push(`${label}: no 10-minute candle starts at that time. Give the start of its candle, ${azText(t)}`); continue; }
    if (t === null || t < first || t < comparableFromMs(p.contract, contract, doc.rolls)) { notSeen.push(label); continue; }
    const c = byStart.get(t);
    if (!c) { wrong.push(`${label}: no finished candle printed at that time`); continue; }
    const printed = top ? c.high : c.low;
    if (printed === price) continue;
    const near = finished.find(b => Math.abs(candleStartMs(b) - t) <= 6 * CANDLE_MS && (top ? b.high : b.low) === price);
    wrong.push(`${label}: that candle's ${top ? "high" : "low"} is ${money(printed)}${near ? `; ${money(price)} printed at ${azText(candleStartMs(near))}` : ""}`);
  }
  return {wrong, notSeen};
}
function boxFindings(name, card, sent) {
  const got = card.levels.map(l => l.price), rising = card.direction === "UP", list = p => p.map(money).join(", "), out = [];
  if (got.length && (got.length !== 6 || got.some((p, i) => i && (rising ? p <= got[i - 1] : p >= got[i - 1])))) out.push(`${name}: the six boxes do not come out in order (${list(got)})`);
  if (Array.isArray(sent) && JSON.stringify(sent) !== JSON.stringify(got)) out.push(`${name}: the boxes sent (${list(sent)}) are not the ones this count gives (${list(got)})`);
  return out;
}
/** The count a card shows: the idea price proved, or the newest saved one. */
export const countOnCard = (document, card, nowMs) => (card.provenByPrice ? ideaCount(document, card.provenByPrice.id) : countInForce(document, card.degree, nowMs).count);
/** One new count. Returns {reasons, notChecked, lookAgain}. */
function checkOne(c, {doc, before, pack, old, look, boxes, asIdea}) {
  const {nowMs, contract, finished} = look, name = DEGREE_NAMES[c.degree], card = pack.cards[c.degree], stop = why => ({reasons: [`${name}: ${why}`]});
  const refused = countInForce(doc, c.degree, nowMs).refused.find(r => r.id === c.id), inForce = countOnCard(before, old.cards[c.degree], nowMs);
  if (refused) return stop(refused.reason);
  if (card.status === "PROBLEM") return stop(`${card.problem.text.replace(/^Problem: /, "")}${card.problem.detail ? ` (${card.problem.detail})` : ""}`);
  if (card.broken) return stop(`this count is already broken, a 10-minute candle closed ${money(card.broken.close)} ${card.broken.side.toLowerCase()} ${money(card.broken.price)}. ${c.madeBy === "bot" ? "The same points under another name are the same count, also on another card" : "To bring it back, say so (bringBack)"}`);
  if (c.blank) return {reasons: c.madeBy === "bot" ? botFindings({count: c, name, old: inForce, oldPack: old}) : []};
  const known = knownPoints([...before.counts, inForce].filter(Boolean), c.degree), w = wickCheck({count: c, name, doc, known, look}), bot = c.madeBy === "bot";
  const gate = {count: c, name, doc, known, bars: barsForGate(finished), contract, rolls: doc.rolls};
  const reasons = [...w.wrong, ...(bot ? w.notSeen.map(s => `${s}: no candle on hand to check it, and a bot count must be checked`) : []),
    ...(bot ? botFindings({...gate, old: inForce, pack, oldPack: old, boxes: boxes?.[c.degree], nowMs, asIdea, small: countInForce(doc, "submicro", nowMs).count}) : []), ...boxFindings(name, card, boxes?.[c.degree])];
  return {reasons, notChecked: bot ? [] : w.notSeen, lookAgain: bot ? [] : extremeFindings(gate)};
}

/** The candles a save is checked with. {why} when they cannot be used. */
export function lookAt({bars10m, barContract, nowMs, memory}, rolls) {
  if (memory.status === "UNREADABLE" || memory.status === "LOST") return {why: "the memory of broken counts cannot be read, so a new count cannot be checked"};
  const contract = contractAt(rolls, nowMs), finished = (bars10m ?? []).filter(b => candleStartMs(b) !== null && candleStartMs(b) + CANDLE_MS <= nowMs);
  if (barContract !== contract) return {why: `the candles are ${barContract ?? "an unknown contract"} and the cards are ${contract}, so a new count cannot be checked`};
  if (!finished.length) return {why: "there are no candles to check the new count with"};
  return {bars10m, barContract, nowMs, memory, contract, finished, byStart: new Map(finished.map(b => [candleStartMs(b), b])), first: Math.min(...finished.map(candleStartMs)),
    lastClose: finishedCandles(bars10m, nowMs).candles.at(-1)?.close ?? null};
}
/** Checks a finished candidate document. Returns {reasons, notChecked, lookAgain, pack}. */
export function checkChange({doc, before, old, fresh, look, boxes, asIdea = false}) {
  const errors = validateFile(doc), reasons = [], notChecked = [], lookAgain = [];
  if (errors.length) return {reasons: errors, notChecked};
  const pack = buildWith(doc, look), mine = new Set(fresh.map(c => c.degree));
  for (const c of fresh) {
    const r = checkOne(c, {doc, before, pack, old, look, boxes, asIdea});
    reasons.push(...r.reasons); notChecked.push(...(r.notChecked ?? [])); lookAgain.push(...(r.lookAgain ?? []));
  }
  // A count of Brian's that holds may not be turned into a problem card by a save of the bot either, settled or not (his rule of 12/30).
  const his = d => fresh.every(c => c.madeBy === "bot") && old.cards[d].madeBy === "owner" && !old.cards[d].broken && ["RUNNING", "DONE"].includes(old.cards[d].status);
  for (const d of DEGREES) if (!mine.has(d) && pack.cards[d].status === "PROBLEM" && (old.cards[d].settled || his(d))) reasons.push(`this would break the ${DEGREE_NAMES[d]} card: ${pack.cards[d].problem.text}. Save both together.`);
  return {reasons, notChecked, lookAgain, pack};
}

/** Is the old count really broken, and is no idea of it still alive? Returns the reasons and the memory after this moment's build. */
function maySendIdeas(before, degrees, about, look) {
  const mem = trial(look.memory), now = buildWith(before, look, mem), reasons = []; // the build fills in what died up to now
  for (const d of degrees) if (!now.cards[d].broken) reasons.push(`${DEGREE_NAMES[d]}: that count is not broken, so it needs no ideas`);
  // New ideas come when the old ones are dead. Otherwise the bot could keep moving its own prove and kill lines ahead of price.
  if (!reasons.length && about.madeBy === "bot") for (const d of degrees) { const live = now.cards[d].idea; // the one shown: not dead, and not taken along by a broken Micro
    if (live) reasons.push(`${DEGREE_NAMES[d]}: idea ${live.rank} is still open. The bot writes new ideas when all of them are dead; Brian can change them any time`); }
  return {reasons, died: new Map(Object.entries(mem.data.ideas).filter(([k]) => k.endsWith(":dead")).map(([, f]) => [f.id, f.atUtc]))};
}
/** Ideas (the Broken Count Rule): each one is checked as if it were the count, with every check a count gets. Then: are the prove and kill
 *  lines still ahead of price, and was this same idea already dead? */
export function checkIdeas({ideas, doc, before, old, sets, about, revision, look}) {
  const degrees = sets.map(s => s.degree), {reasons, died} = maySendIdeas(before, degrees, about, look), notChecked = [], lookAgain = [], inForce = d => countInForce(before, d, look.nowMs).count;
  if (reasons.length) return {reasons, notChecked, lookAgain};
  ideas.forEach((idea, i) => {
    const say = list => reasons.push(...list.map(x => `idea ${i + 1}: ${x}`));
    if (typeof idea.name !== "string" || !idea.name.trim()) say(["it has no name"]);
    const counts = degrees.map(d => ({...idea.counts[d], ...about, degree: d, id: `${d}-idea-r${revision}`, ...(about.madeBy === "bot" ? {replaces: inForce(d)?.id ?? null} : {})}));
    const seen = checkChange({doc: {...doc, ideas: before.ideas ?? [], counts: [...before.counts, ...counts]}, before, old, fresh: counts, look, boxes: idea.boxes, asIdea: true});
    say(seen.reasons); notChecked.push(...seen.notChecked);
    if (seen.reasons.length) return;
    lookAgain.push(...(seen.lookAgain ?? []));
    const lines = lineFindings(idea, look, doc.rolls);
    say(lines.bad);
    if (about.madeBy === "bot") say(lines.notSwing); else lookAgain.push(...lines.notSwing.map(x => `idea ${i + 1}: ${x}`));
    for (const c of counts) for (const s of (before.ideas ?? []).filter(s => s.forCount === inForce(c.degree)?.id)) (s.list ?? []).forEach((x, n) => {
      const closeAtUtc = died.get(`${s.id}#${n + 1}`), was = {...x.count, degree: c.degree}; // another name for the same points is no new count, unless Brian says it
      if (closeAtUtc && (c.madeBy === "bot" ? samePoints({...identity(was, doc.rolls), closeAtUtc}, identity(c, doc.rolls)) : readingKey(was, doc.rolls) === readingKey(c, doc.rolls))) say([`${DEGREE_NAMES[c.degree]}: this same count was already an idea and died`]);
    });
  });
  if (!reasons.length) reasons.push(...ideasOnCards(doc, sets, look));
  return {reasons: [...new Set(reasons)], notChecked, lookAgain};
}
/** The real thing: every idea must also be usable on the card it will be shown on. */
function ideasOnCards(doc, sets, look) {
  const shown = buildWith(doc, look), out = [];
  for (const s of sets) {
    const i = shown.cards[s.degree].ideas, why = i?.problems.length ? i.problems : i?.setId === s.id ? [] : ["the ideas do not show on the card"];
    out.push(...why.map(p => `${DEGREE_NAMES[s.degree]}: ${p}`));
  }
  return out;
}
