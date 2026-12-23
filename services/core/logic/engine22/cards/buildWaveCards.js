// Engine 22 wave cards: the ONE card builder for all six waves (Brian, 12/22: "Group 1 should write all of them").
// Input is data: the count file, finished 10-minute candles, the zone text, and the memory of breaks and green boxes. A recount is a new
// entry in the count file, never new code. Rule numbers below are the card builder rule sheet's.
// Display and evidence only: no trade permission, and a failed check always shows as a problem (rule 9), never as an older count.
// Pure apart from filling `memory.data`; the caller opens and saves the memory. Never throws.
import {createHash} from "node:crypto";
import {globexOpenAtV1} from "../gate/countGateV1.js"; // market-hours helper only
import {DEGREES, DEGREE_NAMES, flip, isIntraday, isPullback, money, nextWave, patternInside} from "./waveNames.js";
import {baseContract, comparableFromMs, contractAt, convertPrice} from "./priceFrame.js";
import {boxesFor, ratiosFor} from "./fibs.js";
import {CANDLE_MS, finishedCandles} from "./candles.js";
import {azText, azTime, countInForce, countProblem, MAX_IDEAS, utcMs, validateFile} from "./countFile.js";
import {countLines, legProblem, wavesOf} from "./waveRules.js";
import {checkLine, closedPast, candlesFor} from "./lines.js";
import {emptyWave, followWave, waveInContract} from "./waveProgress.js";
import {parseZones, zoneMatch} from "./zones.js";
import {markLineUps} from "./lineUps.js";
import {renderCardText} from "./renderCardText.js";
import {replayMemory} from "./cardMemory.js";

export const WAVE_CARDS_SCHEMA = "engine22.waveCards.v1";
const SAFE = Object.freeze({researchOnly: true, noExecution: true, noPermissionCreated: true});
const DAY = 24 * 3600000, STALE_MS = 20 * 60000; // the live gate's own "two missed candles"
const sha = x => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 24);
const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const issue = (rule, what, detail = null) => ({rule, text: `Problem: ${what}`, ...(detail ? {detail} : {})});

/** The identity of a count: what was counted, not who published it, when, or under which id. */
export const countKey = (c, rolls) => {
  const base = baseContract(rolls);
  return sha([c.degree, c.pattern, c.direction, c.points.map(p => [p.price === null ? null : convertPrice(p.price, p.contract, base, rolls), p.at ?? null])]);
};

/** One file point in the chart's contract, with its time. afterMs: candles must start after this (a day without a time ends that day). */
function place(p, contract, rolls) {
  const at = azTime(p.at);
  return {price: p.price === null ? null : convertPrice(p.price, p.contract, contract, rolls), ms: at?.ms ?? null, exact: at?.exact === true,
    afterMs: at ? (at.exact ? at.ms : at.ms + DAY - 1) : null, comparableMs: p.price === null ? -Infinity : comparableFromMs(p.contract, contract, rolls)};
}

/** Count + rules -> everything a card needs before candles are looked at. {problem} stops the card. */
function analyse(count, doc, contract) {
  const pts = count.points.map(p => place(p, contract, doc.rolls)), shape = wavesOf({...count, points: pts});
  const bad = legProblem(shape);
  if (bad) return {problem: bad};
  const lines = countLines(count, shape), {running, waves} = shape;
  if (lines.diagonal && !lines.diagonal.allowed) return {problem: issue(2, "this is marked a diagonal but does not pass", lines.diagonal.failed.join("; "))};
  const w = Object.fromEntries(waves.map(x => [x.wave, x]));
  let ruler = null, swing = null;
  if (running && running.wave !== "1") {
    if (running.wave === "A") {
      const from = place(count.lastMove.from, contract, doc.rolls), to = place(count.lastMove.to, contract, doc.rolls);
      if (from.price === null || to.price === null) return {problem: issue(4, "the move wave A is measured on has no price")};
      if (to.price !== running.from.price) return {problem: issue(4, "wave A does not start where the last move ended", `${money(running.from.price)} and ${money(to.price)}`)};
      if (from.price === to.price || (from.price < to.price) !== (running.direction === "DOWN")) return {problem: issue(4, "wave A goes the same way as the move it is measured on")};
      swing = {from, to, name: count.lastMove.label};
    } else if (isPullback(running.wave)) { const p = waves.at(-1); swing = {from: p.from, to: p.to, name: `${DEGREE_NAMES[count.degree]} wave ${p.wave}`}; }
    else { const p = w[running.wave === "C" ? "A" : "1"]; swing = {from: p.from, to: p.to, name: `${DEGREE_NAMES[count.degree]} wave ${p.wave}`}; }
    if (swing.from.price === null || swing.to.price === null) return {problem: issue(4, `${swing.name} has no price, so the boxes cannot be measured`)};
    const length = Math.abs(swing.to.price - swing.from.price);
    if (!(length > 0)) return {problem: issue(4, `${swing.name} has no size, so the boxes cannot be measured`)};
    ruler = {from: swing.from.price, to: swing.to.price, points: length, name: swing.name, contract};
  }
  const boxes = ruler ? boxesFor({base: running.from.price, size: (running.direction === "UP" ? 1 : -1) * ruler.points, ratios: ratiosFor(count.degree, running.wave)}) : [];
  return {pts, shape, lines, ruler, swing, boxes, key: countKey(count, doc.rolls), candlesFromMs: Math.max(...pts.map(p => p.comparableMs))};
}

/** Rules 5, 12 and 17: a card against the card of the wave it belongs to. */
function familyProblem(small, bigger) {
  const p = small.count.parent;
  if (!p || !bigger?.analysis || bigger.count.blank) return {note: p ? `${DEGREE_NAMES[p.degree]} has no usable count to check against` : "the bigger wave it belongs to is not named"};
  const b = bigger.analysis.shape, mine = small.analysis, name = `${DEGREE_NAMES[p.degree]} wave ${p.wave}`;
  const wave = b.running?.wave === p.wave ? b.running : b.waves.find(x => x.wave === p.wave);
  const nextUp = DEGREES.indexOf(small.degree) - DEGREES.indexOf(p.degree) === 1;
  if (nextUp && patternInside(p.wave) !== small.count.pattern) return {problem: issue(12, `${DEGREE_NAMES[small.degree]} is counted ${small.count.pattern} inside ${name}, which is always ${patternInside(p.wave)}`)};
  const a = mine.swing, c = bigger.analysis.swing;
  if (a && c && a.from.price === c.from.price && a.to.price === c.to.price) return {problem: issue(5, `the boxes are measured on ${DEGREE_NAMES[p.degree]}'s move, not on ${DEGREE_NAMES[small.degree]}'s own`)};
  if (!wave) return {note: `the ${DEGREE_NAMES[p.degree]} card no longer has a wave ${p.wave}`};
  const start = mine.pts[0];
  if (start.afterMs === null || wave.from.ms === null) return {note: `the start times of this count and ${name} are not both on file`};
  if (start.afterMs < wave.from.ms) return {problem: issue(17, `${DEGREE_NAMES[small.degree]} starts before ${name}, the wave it belongs to`, `${azText(start.ms)} and ${azText(wave.from.ms)} Arizona time`)};
  return {};
}

/** Follow one count through the candles and the memory. Returns {problem}, or the state the card shows. */
function follow({count, analysis: a, memory, candles, missingBetween, contract, rolls, evalMs}) {
  const mine = candles.filter(c => c.t >= a.candlesFromMs), rec0 = waveInContract(memory.data.waves[a.key], contract, rolls);
  const {running, waves} = a.shape, dir = running ? running.direction : flip(waves.at(-1).direction), start = running ? running.from : waves.at(-1).to;
  let rec = rec0 ?? emptyWave(dir === "UP", contract);
  // Finished waves that wicked past a line: fine when no candle closed past it. Once seen, that answer is remembered.
  const warnings = [];
  for (const l of a.lines.finished) {
    if (!rec.wickOnly[l.id]) {
      const inside = candlesFor(mine, l), r = checkLine(l, mine);
      if (r.broken) return {problem: issue(2, l.brokenWords, `10-minute close ${money(r.broken.close)} past ${money(l.price)}`)};
      const last = inside.at(-1);
      const whole = l.fromMs !== null && l.toMs !== null && last && last.t + CANDLE_MS > l.toMs && missingBetween(Math.floor(l.fromMs / CANDLE_MS) * CANDLE_MS + CANDLE_MS, inside[0].t) === 0
        && inside.every((c, i) => i === 0 || missingBetween(inside[i - 1].t + CANDLE_MS, c.t) === 0);
      if (!whole) return {problem: issue(2, `wave ${l.limited} went past ${l.what} and the candles to check the close are missing`, `${money(l.end)} past ${money(l.price)}`)};
      rec = {...rec, wickOnly: {...rec.wickOnly, [l.id]: true}};
    }
    warnings.push(`Wave ${l.limited} wicked past ${l.what} ${money(l.price)}; no 10-minute close past it.`);
  }
  rec = followWave({rec, start, up: dir === "UP", boxes: a.boxes, candles: mine, missingBetween});
  // Breaks. The memory first: the same count stays broken, and a remembered close still counts against a new count's line.
  const live = [a.lines.wrongIf, a.lines.limit].filter(Boolean);
  let broken = memory.data.breaks[a.key] ?? null;
  if (broken && Date.parse(broken.closeAtUtc) > evalMs) broken = null;
  if (!broken) for (const l of live) {
    const r = checkLine(l, mine);
    if (r.wick && !rec.wicks[l.id]) rec = {...rec, wicks: {...rec.wicks, [l.id]: r.wick}};
    const old = Object.values(memory.data.breaks).filter(b => b.degree === count.degree && Date.parse(b.closeAtUtc) <= evalMs && b.startMs > l.fromMs)
      .map(b => ({...b, close: convertPrice(b.close, b.contract, contract, rolls)})).filter(b => closedPast(b.close, l)).sort((x, y) => x.startMs - y.startMs)[0];
    const hit = [r.broken, old].filter(Boolean).sort((x, y) => x.startMs - y.startMs)[0];
    if (hit && (!broken || hit.startMs < broken.startMs)) broken = {degree: count.degree, countId: count.id, line: l.id, what: l.what, price: l.price, side: l.side, contract, close: hit.close, closeAtUtc: hit.closeAtUtc, startMs: hit.startMs};
  }
  memory.data.waves[a.key] = rec;
  if (broken && !memory.data.breaks[a.key]) memory.data.breaks[a.key] = broken;
  if (!broken) for (const l of live) if (rec.wicks[l.id]) warnings.push(`A candle wicked past ${l.id === "WRONG_IF" ? "the wrong-if line" : l.what} ${money(l.price)} (${money(rec.wicks[l.id].price)}) and closed back. The count is still good.`);
  if (broken) broken = {...broken, price: convertPrice(broken.price, broken.contract, contract, rolls), close: convertPrice(broken.close, broken.contract, contract, rolls), contract};
  return {rec, broken, warnings};
}

/** The boxes with their marks. A box past a line the wave may not close past stays visible, marked "not allowed". */
function levelsOf(a, rec, zones, wave) {
  const limit = a.lines.limit;
  return a.boxes.map(b => {
    const t = rec.touches[String(b.ratio)] ?? null, notAllowed = Boolean(limit && closedPast(b.price, limit));
    return {ratio: b.ratio, price: b.price, touched: Boolean(t), touch: t, isLimit: Boolean(limit && b.price === limit.price),
      showOnly: notAllowed || (isPullback(wave) && b.ratio === 1), notAllowed, ...(notAllowed ? {notAllowedBecause: `past ${limit.what}`} : {}),
      zone: notAllowed || !zones ? null : zoneMatch(b.price, zones), linesUpWith: []};
  });
}
const away = (price, now) => (Number.isFinite(now) ? Math.abs(price - now) : null);

/** The card for a count that passed its checks. */
function countCard({degree, count, analysis: a, state, zones, now, contract}) {
  const {running, waves, done} = a.shape, last = waves.at(-1) ?? null, wave = running ?? last;
  const levels = done ? [] : levelsOf(a, state.rec, zones, running.wave), open = levels.find(l => !l.touched && !l.notAllowed) ?? null;
  const wrong = a.lines.wrongIf, line = l => ({price: l.price, side: l.side, what: l.what, pointsAway: away(l.price, now)});
  const next = done ? (last.wave === "5" ? "A" : null) : nextWave(running.wave);
  const look = [];
  if (running && (running.wave === "2" || running.wave === "4")) look.push(`Wave ${running.wave} is running: look for A-B-C.`);
  if (done && last.wave === "5") look.push("Five waves are done: look for A-B-C.");
  if (running?.wave === "1" && count.abcLookedFor !== true) look.push("Look for A-B-C first. Is this really wave 1?");
  return {
    degree, status: done ? "DONE" : "RUNNING", wave: wave.wave, direction: wave.direction, start: wave.from, end: done ? last.to : null,
    pattern: count.pattern, waves, running, ruler: a.ruler, levels,
    nextBox: open ? {ratio: open.ratio, price: open.price, pointsAway: away(open.price, now)} : null,
    allBoxesTouched: levels.length > 0 && !open, wrongIf: line(wrong), limit: a.lines.limit ? line(a.lines.limit) : null,
    furthest: state.rec.furthest, checkedSince: {wholeWave: state.rec.wholeWave, fromUtc: state.rec.checkedFromUtc, toUtc: state.rec.checkedToUtc},
    expectedNext: next ? {wave: next, direction: flip(wave.direction)} : null, possibleEnd: count.possibleEnd ? {price: a.possibleEnd.price, ms: a.possibleEnd.ms} : null,
    lookFor: look, warnings: state.warnings, notChecked: [...a.lines.notRun], contract,
  };
}

/** Up to three ideas for a broken Submicro or Micro count. Prices decide each idea's state; the first line reached is final and remembered. */
function readIdeas({doc, count, evalMs, contract, memory, candles, missingBetween, zones, now}) {
  if (!isIntraday(count.degree)) return null;
  const sets = (doc.ideas ?? []).filter(s => s?.forCount === count.id && utcMs(s.publishFromUtc) !== null && utcMs(s.publishFromUtc) <= evalMs).sort((x, y) => utcMs(y.publishFromUtc) - utcMs(x.publishFromUtc));
  const set = sets[0];
  if (!set) return null;
  if (!Array.isArray(set.list) || !set.list.length || set.list.length > MAX_IDEAS) return {setId: set.id ?? null, list: [], problems: [`there must be 1 to ${MAX_IDEAS} ideas`], showing: null, allDead: false};
  const from = utcMs(set.publishFromUtc), problems = [];
  const list = set.list.map((idea, i) => {
    const rank = i + 1, id = `${set.id}#${rank}`, out = {id, rank, name: idea?.name ?? null, state: "CANNOT_USE"};
    const no = why => { problems.push(`idea ${rank}: ${why}`); return out; };
    try {
      const c = {...idea.count, degree: count.degree, id, madeBy: set.madeBy, words: set.words, reason: set.reason, publishFromUtc: set.publishFromUtc};
      const shape = countProblem(c, doc);
      if (shape || c.blank) return no(shape?.text ?? "no count");
      const a = analyse(c, doc, contract);
      if (a.problem) return no(a.problem.text);
      const lines = {};
      for (const k of ["prove", "kill"]) {
        const l = idea[k];
        if (!l || !["ABOVE", "BELOW"].includes(l.side) || typeof l.price !== "number") return no(`it has no ${k} line`);
        lines[k] = {side: l.side, price: convertPrice(l.price, l.contract, contract, doc.rolls), fromMs: from - 1, what: `idea ${rank} ${k} line`};
      }
      if (lines.prove.side === lines.kill.side || (lines.prove.side === "ABOVE" ? lines.prove.price <= lines.kill.price : lines.prove.price >= lines.kill.price)) return no("its prove and kill lines cross");
      const state = follow({count: c, analysis: a, memory, candles, missingBetween, contract, rolls: doc.rolls, evalMs});
      if (state.problem) return no(state.problem.text);
      const k = sha([a.key, set.publishFromUtc, lines.prove.price, lines.kill.price]);
      let fact = memory.data.ideas[k] ?? null;
      if (fact && Date.parse(fact.atUtc) > evalMs) fact = null;
      if (!fact) {
        const hits = [["PROVEN", checkLine({...lines.prove, fromMs: from - CANDLE_MS}, candles).broken], ["DEAD", checkLine({...lines.kill, fromMs: from - CANDLE_MS}, candles).broken], ["DEAD", state.broken]].filter(([, h]) => h)
          .map(([s, h]) => ({state: s, atUtc: h.closeAtUtc, close: h.close})).sort((x, y) => Date.parse(x.atUtc) - Date.parse(y.atUtc));
        fact = hits[0] ?? null;
        if (fact) memory.data.ideas[k] = fact;
      }
      const shown = l => ({price: l.price, side: l.side, pointsAway: away(l.price, now)});
      return {...out, state: fact?.state ?? "OPEN", decidedAtUtc: fact?.atUtc ?? null, decidedByClose: fact?.close ?? null, proveLine: shown(lines.prove), killLine: shown(lines.kill),
        card: countCard({degree: count.degree, count: c, analysis: a, state, zones, now, contract})};
    } catch (err) { return no(String(err?.message ?? err)); }
  });
  const usable = list.filter(i => i.state !== "CANNOT_USE");
  const showing = usable.find(i => i.state === "PROVEN") ?? usable.find(i => i.state === "OPEN") ?? null;
  return {setId: set.id, madeBy: set.madeBy, publishFromUtc: set.publishFromUtc, list, problems, showing: showing?.id ?? null, allDead: usable.length > 0 && usable.every(i => i.state === "DEAD")};
}

const problemCard = (degree, problem, count) => ({degree, status: "PROBLEM", wave: null, direction: null, levels: [], waves: [], running: null, problem, alertNeeded: true,
  alertKey: `${degree}:${count?.id ?? "file"}:${sha([problem.rule, problem.text, problem.detail ?? null])}`, warnings: [], lookFor: [], notChecked: []});

export function buildWaveCards({document: doc = null, bars10m = [], barContract = null, currentPrice = null, evaluationTimeMs = null, zonesText = null, memory = replayMemory()} = {}) {
  const evalMs = Number(evaluationTimeMs);
  const base = {schema: WAVE_CARDS_SCHEMA, evaluatedAtUtc: iso(evalMs), ...SAFE};
  const finish = (cards, extra = {}) => {
    for (const d of DEGREES) cards[d].text = renderCardText(cards[d]);
    return {...base, degreeOrder: DEGREES, cards, alertsNeeded: DEGREES.filter(d => cards[d].alertNeeded).map(d => ({degree: d, key: cards[d].alertKey, text: `${DEGREE_NAMES[d]}: ${cards[d].problem.text}`})),
      memory: {status: memory.status, note: memory.note ?? null}, ...extra};
  };
  const everyCard = p => Object.fromEntries(DEGREES.map(d => [d, problemCard(d, p, null)]));
  try {
    if (evaluationTimeMs === null || !Number.isFinite(evalMs)) return finish(everyCard(issue(9, "there is no time to build the cards for")));
    const fileErrors = validateFile(doc);
    if (fileErrors.length) return finish(everyCard(issue(9, "the count file cannot be used", fileErrors.join("; "))));
    if (memory.status === "UNREADABLE") return finish(everyCard(issue(7, "the saved list of broken counts cannot be read", memory.note)));
    const contract = contractAt(doc.rolls, evalMs), sameContract = barContract === contract;
    const {candles, dropped} = finishedCandles(sameContract ? bars10m : [], evalMs);
    const have = new Set(candles.map(c => c.t));
    const missingBetween = (a, b) => { let n = 0; for (let t = a; t < b; t += CANDLE_MS) if (!have.has(t) && globexOpenAtV1(t)) n++; return n; };
    const last = candles.at(-1) ?? null, now = sameContract && typeof currentPrice === "number" && Number.isFinite(currentPrice) ? currentPrice : last?.close ?? null;
    const zones = parseZones(zonesText);
    let openSince = evalMs;
    while (evalMs - openSince < STALE_MS && globexOpenAtV1(openSince)) openSince -= CANDLE_MS;
    const stale = globexOpenAtV1(evalMs) && evalMs - openSince >= STALE_MS && !(last && evalMs - (last.t + CANDLE_MS) <= STALE_MS);
    const candleNote = !sameContract ? `candles are ${barContract ?? "an unknown contract"}, the cards are ${contract}: touches and breaks are paused` : stale ? "no new 10-minute candle for 20 minutes: touches and breaks may be late" : null;

    const items = {};
    for (const degree of DEGREES) {
      const pick = countInForce(doc, degree, evalMs), it = items[degree] = {degree, count: pick.count, refused: pick.refused, analysis: null, problem: pick.problem};
      if (!it.count || it.problem || it.count.blank) continue;
      try {
        const a = analyse(it.count, doc, contract);
        if (a.problem) { it.problem = a.problem; continue; }
        a.possibleEnd = it.count.possibleEnd ? place(it.count.possibleEnd, contract, doc.rolls) : null;
        it.analysis = a;
      } catch (err) { it.problem = issue(9, "the count could not be read", String(err?.message ?? err)); }
    }
    for (const degree of DEGREES.slice(1)) { // big to small, so a small wave is checked against a bigger one that passed
      const it = items[degree];
      if (!it.analysis) continue;
      const f = familyProblem(it, it.count.parent ? items[it.count.parent.degree] : null);
      if (f.problem) { it.problem = f.problem; it.analysis = null; } else if (f.note) it.familyNote = f.note;
    }
    const cards = {};
    for (const degree of DEGREES) {
      const it = items[degree], {count} = it;
      const about = count ? {countId: count.id ?? null, madeBy: count.madeBy ?? null, publishFromUtc: count.publishFromUtc ?? null, parent: count.parent ?? null, words: count.words ?? null, saidAz: count.saidAz ?? null} : {};
      let card;
      try {
        if (it.problem) card = problemCard(degree, it.problem, count);
        else if (!count || count.blank) card = {degree, status: "NO_COUNT", wave: null, direction: null, levels: [], waves: [], running: null, warnings: [], lookFor: [], notChecked: []};
        else {
          const state = follow({count, analysis: it.analysis, memory, candles, missingBetween, contract, rolls: doc.rolls, evalMs});
          if (state.problem) { it.problem = state.problem; it.analysis = null; card = problemCard(degree, state.problem, count); }
          else if (!state.broken) card = countCard({degree, count, analysis: it.analysis, state, zones, now, contract});
          else {
            const ideas = readIdeas({doc, count, evalMs, contract, memory, candles, missingBetween, zones, now}), show = ideas?.list.find(i => i.id === ideas.showing) ?? null;
            const {countId: _c, startMs: _s, ...broken} = state.broken;
            const old = countCard({degree, count, analysis: it.analysis, state, zones: null, now, contract});
            card = {...(show ? show.card : {degree, wave: null, direction: null, levels: [], waves: [], running: null, warnings: [], lookFor: [], notChecked: []}),
              status: show ? (show.state === "PROVEN" ? "PROVEN_BY_PRICE" : "NOT_PROVEN") : "BROKEN",
              broken: {...broken, wave: old.wave, direction: old.direction, start: old.start}, waitingFor: isIntraday(degree) ? "the bot's ideas or a new count" : "Brian's recount",
              ...(show ? {idea: {id: show.id, rank: show.rank, name: show.name, state: show.state, proveLine: show.proveLine, killLine: show.killLine, decidedAtUtc: show.decidedAtUtc}} : {}),
              ...(ideas ? {ideas: {setId: ideas.setId, madeBy: ideas.madeBy ?? null, showing: ideas.showing, allDead: ideas.allDead, problems: ideas.problems,
                list: ideas.list.map(({card: _card, ...facts}) => facts)}} : {})};
          }
        }
      } catch (err) { card = problemCard(degree, issue(9, "the card script failed on this count", String(err?.message ?? err)), count); }
      cards[degree] = {...card, ...about, asOf: {price: now, contract, lastCandleCloseUtc: last ? iso(last.t + CANDLE_MS) : null, note: candleNote}, zonesAvailable: Boolean(zones),
        ...(it.familyNote ? {notChecked: [...(card.notChecked ?? []), it.familyNote]} : {}), ...(it.refused.length ? {refusedCounts: it.refused} : {}), ...SAFE};
    }
    markLineUps(DEGREES.map(d => cards[d]).filter(c => c.levels.length));
    // Rule 14: a small count finished (its last wave has ended, or a new one started after it finished) while its bigger wave still runs.
    for (const degree of DEGREES.slice(1)) {
      const it = items[degree], p = it.count?.parent, up = p ? items[p.degree] : null;
      if (p && cards[p.degree].broken) cards[degree].warnings = [...cards[degree].warnings, `${DEGREE_NAMES[p.degree]}, the bigger wave, has a broken count.`];
      if (cards[degree].status !== "DONE" && cards[degree].status !== "RUNNING") continue;
      const running = up?.analysis?.shape.running;
      if (!running || running.wave !== p.wave || !["RUNNING"].includes(cards[p.degree].status)) continue;
      const lm = it.count.lastMove, finished = cards[degree].status === "DONE" ? it.count.pattern : lm?.finished ?? null;
      const endMs = cards[degree].status === "DONE" ? it.analysis.pts.at(-1).ms : azTime(lm?.to?.at)?.ms ?? null;
      if (!finished || endMs === null || running.from.ms === null || endMs <= running.from.ms) continue;
      const ask = {small: degree, bigger: p.degree, wave: p.wave, text: `${DEGREE_NAMES[degree]} ${finished === "1-5" ? "five waves are" : "a-b-c is"} done. Is ${DEGREE_NAMES[p.degree]} wave ${p.wave} done too?`};
      cards[degree].checkBiggerWave = ask;
      cards[p.degree].checkThisWave = [...(cards[p.degree].checkThisWave ?? []), ask];
    }
    return finish(cards, {contract, zones: {available: Boolean(zones), note: zones ? null : "zones not available"}, candles: {contract: barContract, used: candles.length, dropped, missing: candles.length ? missingBetween(candles[0].t, last.t) : null, note: candleNote}});
  } catch (err) {
    return finish(everyCard(issue(9, "the card script failed", String(err?.message ?? err))));
  }
}
