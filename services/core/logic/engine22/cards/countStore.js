// Engine 22 wave cards: the saved counts. A new count is saved here while the server runs; the next card build picks it up. No code change,
// no PR, no deploy, no restart (Brian, 12/23 07:34: 30 to 45 minutes for one card "is unacceptable").
//
// This module has NO route and does not decide who may save. It only knows how to save safely. Callers must be approved by Brian first.
//
// One file = the count file format of countFile.js plus {revision, history}. One file, one rename: a reader sees all of a change or none of
// it, so Micro and Submicro saved together switch together.
// - Every save is checked in full first, by building the cards with it (wave rules, prices against printed candle wicks, order in time, box
//   math, small fits in big, and the memory of broken counts). A rejected save changes nothing and returns every reason.
// - A count starts at the moment it is saved. Nothing is dated back.
// - Entries and history are only ever added. Undo is a new entry that repeats the count before, through the same checks.
// - The repo file is only a first seed, used while nothing was ever saved. The newest revision seen is remembered with the breaks, so a lost
//   file, an old copy or a deploy cannot bring older counts back: the cards then show a problem.
import fs from "node:fs";
import {DEGREES, DEGREE_NAMES, INTRADAY, isIntraday, money} from "./waveNames.js";
import {CANDLE_MS, candleStartMs} from "./candles.js";
import {azTime, countInForce, MAX_IDEAS, utcMs, validateFile} from "./countFile.js";
import {comparableFromMs, contractAt, convertPrice} from "./priceFrame.js";
import {buildWaveCards, countKey} from "./buildWaveCards.js";
import {barsForGate, botFindings, extremeFindings, pointsOf, samePoint} from "./botGate.js";
import {finishedCandles} from "./candles.js";
import {closedPast} from "./lines.js";
import {DEFAULT_DIR, replayMemory, writeWhole} from "./cardMemory.js";

export const DEFAULT_STORE_PATH = `${DEFAULT_DIR}/engine22-wave-counts.json`;
export const LOCK_STALE_MS = 10000;
export function defaultStorePath(env = process.env, exists = fs.existsSync) {
  if (typeof env?.ENGINE22_COUNT_STORE_PATH === "string" && env.ENGINE22_COUNT_STORE_PATH.trim()) return env.ENGINE22_COUNT_STORE_PATH.trim();
  return exists(DEFAULT_DIR) ? DEFAULT_STORE_PATH : null;
}
function readOne(io, file) {
  let raw;
  try { raw = io.readFileSync(file, "utf8"); } catch (err) { return {state: err?.code === "ENOENT" ? "MISSING" : "BAD"}; }
  try {
    const doc = JSON.parse(raw);
    return Number.isInteger(doc?.revision) && doc.revision > 0 && Array.isArray(doc.history) && doc.history.at(-1)?.revision === doc.revision && !validateFile(doc).length ? {state: "OK", doc} : {state: "BAD"};
  } catch { return {state: "BAD"}; }
}
/** {document, revision, source, error}. document null = unusable, and the builder shows a problem on every card. */
export function readCounts({storePath = null, seedPath = null, lastRevision = 0, io = fs} = {}) {
  const none = error => ({document: null, revision: null, source: null, error});
  if (storePath) {
    const main = readOne(io, storePath), bak = readOne(io, `${storePath}.bak`), best = main.state === "OK" ? main : bak.state === "OK" ? bak : null;
    if (best) return best.doc.revision < lastRevision ? none(`the saved counts went back from revision ${lastRevision} to ${best.doc.revision}`)
      : {document: best.doc, revision: best.doc.revision, source: best === main ? "STORE" : "STORE_BACKUP", error: null};
    if (main.state === "BAD" || bak.state === "BAD") return none("the saved counts cannot be read");
  }
  if (lastRevision > 0) return none(`the saved counts are gone (last seen: revision ${lastRevision})`);
  try { return {document: JSON.parse(io.readFileSync(seedPath, "utf8")), revision: 0, source: "SEED", error: null}; } catch { return none("the count file is missing or unreadable"); }
}

/** Every new price against the wick its candle printed. A price that was already saved is not asked again. */
function wickCheck({count, name, doc, before, candles, contract, bars}) {
  const wrong = [], notSeen = [], known = before.counts.filter(c => !c.blank).flatMap(pointsOf), up = count.direction === "UP";
  const list = [...count.points.map((p, i) => [p, i === 0 ? `the start of wave ${count.pattern === "1-5" ? 1 : "A"}` : `the end of wave ${count.pattern === "1-5" ? i : "ABC"[i - 1]}`, (i % 2 === 1) === up])];
  const last = list.at(-1)?.[2], began = list[0][2]; // began: is the start of the first wave a top?
  if (count.lastMove) list.push([count.lastMove.from, "the start of the last move", !began], ...(count.lastMove.inside ?? []).map((p, i) => [p, `turn ${i + 1} inside the last move`, (i % 2 === 0) === began]), [count.lastMove.to, "the end of the last move", began]);
  if (count.possibleEnd) list.push([count.possibleEnd, "the possible end", !last]);
  for (const [p, what, top] of list) {
    if (p.price === null || known.some(k => samePoint(k, p))) continue;
    const at = azTime(p.at), t = at?.exact ? Math.floor(at.ms / CANDLE_MS) * CANDLE_MS : null, price = convertPrice(p.price, p.contract, contract, doc.rolls);
    const label = `${name}, ${what} ${money(p.price)} (${p.at ?? "no time"})`;
    if (t === null || !candles || t < candles.first || t < comparableFromMs(p.contract, contract, doc.rolls)) { notSeen.push(label); continue; }
    const c = candles.byStart.get(t);
    if (!c) { wrong.push(`${label}: no finished candle printed at that time`); continue; }
    const printed = top ? c.high : c.low;
    if (printed !== price) {
      const near = bars.find(b => Math.abs(candleStartMs(b) - t) <= 6 * CANDLE_MS && (top ? b.high : b.low) === price);
      wrong.push(`${label}: that candle's ${top ? "high" : "low"} is ${money(printed)}${near ? `; ${money(price)} printed at ${new Date(candleStartMs(near) - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ")}` : ""}`);
    }
  }
  return {wrong, notSeen};
}

/** Checks a finished candidate document by building the cards with it now. Returns {reasons, notChecked, pack}. */
function checkChange({doc, before, fresh, bars10m, barContract, nowMs, memory, boxes, asIdea = false}) {
  const reasons = [...validateFile(doc)], notChecked = [], lookAgain = [], gateBars = [];
  if (reasons.length) return {reasons, notChecked};
  if (memory.status === "UNREADABLE") return {reasons: ["the memory of broken counts cannot be read, so a new count cannot be checked"], notChecked};
  const contract = contractAt(doc.rolls, nowMs);
  if (barContract !== contract) return {reasons: [`the candles are ${barContract ?? "an unknown contract"} and the cards are ${contract}, so a new count cannot be checked`], notChecked};
  const finished = (bars10m ?? []).filter(b => candleStartMs(b) !== null && candleStartMs(b) + CANDLE_MS <= nowMs);
  if (!finished.length) return {reasons: ["there are no candles to check the new count with"], notChecked};
  const candles = {byStart: new Map(finished.map(b => [candleStartMs(b), b])), first: Math.min(...finished.map(candleStartMs))};
  const build = d => buildWaveCards({document: d, bars10m, barContract, evaluationTimeMs: nowMs, memory: {...replayMemory(), data: structuredClone(memory.data)}});
  const pack = build(doc), old = build(before);
  gateBars.push(...barsForGate(finished));
  for (const c of fresh) {
    const name = DEGREE_NAMES[c.degree], pick = countInForce(doc, c.degree, nowMs), refused = pick.refused.find(r => r.id === c.id), card = pack.cards[c.degree];
    if (refused) { reasons.push(`${name}: ${refused.reason}`); continue; }
    if (card.status === "PROBLEM") { reasons.push(`${name}: ${card.problem.text.replace(/^Problem: /, "")}${card.problem.detail ? ` (${card.problem.detail})` : ""}`); continue; }
    if (card.broken) { reasons.push(`${name}: this count is already broken, a 10-minute candle closed ${money(card.broken.close)} ${card.broken.side.toLowerCase()} ${money(card.broken.price)}`); continue; }
    if (c.blank) { if (c.madeBy === "bot") reasons.push(...botFindings({count: c, name, old: countInForce(before, c.degree, nowMs).count, oldPack: old})); continue; }
    const w = wickCheck({count: c, name, doc, before, candles, contract, bars: finished});
    reasons.push(...w.wrong);
    if (c.madeBy === "bot") reasons.push(...w.notSeen.map(s => `${s}: no candle on hand to check it, and a bot count must be checked`)); else notChecked.push(...w.notSeen);
    const known = before.counts.filter(x => !x.blank).flatMap(pointsOf), gate = {count: c, name, doc, known, bars: gateBars, contract, rolls: doc.rolls};
    if (c.madeBy === "bot") reasons.push(...botFindings({...gate, old: countInForce(before, c.degree, nowMs).count, pack, oldPack: old, boxes: boxes?.[c.degree], nowMs, asIdea, small: countInForce(doc, "submicro", nowMs).count})); else lookAgain.push(...extremeFindings(gate));
    const got = card.levels.map(l => l.price), rising = card.direction === "UP";
    if (got.length && (got.length !== 6 || got.some((p, i) => i && (rising ? p <= got[i - 1] : p >= got[i - 1])))) reasons.push(`${name}: the six boxes do not come out in order (${got.map(money).join(", ")})`);
    const sent = boxes?.[c.degree];
    if (Array.isArray(sent) && JSON.stringify(sent) !== JSON.stringify(got)) reasons.push(`${name}: the boxes sent (${sent.map(money).join(", ")}) are not the ones this count gives (${got.map(money).join(", ")})`);
  }
  const mine = new Set(fresh.map(c => c.degree));
  for (const d of DEGREES) if (!mine.has(d) && pack.cards[d].status === "PROBLEM" && old.cards[d].settled) reasons.push(`this would break the ${DEGREE_NAMES[d]} card: ${pack.cards[d].problem.text}. Save both together.`);
  return {reasons, notChecked, lookAgain, pack};
}

/** Ideas (the Broken Count Rule): each one is checked as if it were the count, with every check a count gets. Then: is the old count really
 *  broken, are the prove and kill lines still ahead of price, and was this same idea already dead? */
function checkIdeas({ideas, doc, before, sets, about, revision, bars10m, barContract, nowMs, memory}) {
  const reasons = [], notChecked = [], contract = contractAt(doc.rolls, nowMs), degrees = sets.map(s => s.degree);
  const mem = {...replayMemory(), data: structuredClone(memory.data)}; // the build below fills in what died up to now
  const now = buildWaveCards({document: before, bars10m, barContract, evaluationTimeMs: nowMs, memory: mem});
  for (const d of degrees) if (!now.cards[d].broken) reasons.push(`${DEGREE_NAMES[d]}: that count is not broken, so it needs no ideas`);
  // New ideas come when the old ones are dead. Otherwise the bot could keep moving its own prove and kill lines ahead of price.
  if (about.madeBy === "bot") for (const d of degrees) { const live = now.cards[d].ideas?.list.find(i => i.state === "OPEN" || i.state === "PROVEN");
    if (live) reasons.push(`${DEGREE_NAMES[d]}: idea ${live.rank} is still ${live.state === "OPEN" ? "open" : "the one price proved"}. The bot writes new ideas when all of them are dead; Brian can change them any time`); }
  if (reasons.length) return {reasons, notChecked};
  const deadIds = new Set(Object.entries(mem.data.ideas).filter(([k]) => k.endsWith(":dead")).map(([, f]) => f.id));
  const lastClose = finishedCandles(bars10m, nowMs).candles.at(-1)?.close ?? null;
  ideas.forEach((idea, i) => {
    const say = list => reasons.push(...list.map(x => `idea ${i + 1}: ${x}`));
    if (typeof idea.name !== "string" || !idea.name.trim()) say(["it has no name"]);
    const counts = degrees.map(d => ({...idea.counts[d], ...about, degree: d, id: `${d}-idea-r${revision}`, ...(about.madeBy === "bot" ? {replaces: countInForce(before, d, nowMs).count?.id ?? null} : {})}));
    const seen = checkChange({doc: {...doc, ideas: before.ideas ?? [], counts: [...before.counts, ...counts]}, before, fresh: counts, bars10m, barContract, nowMs, memory, boxes: idea.boxes, asIdea: true});
    say(seen.reasons); notChecked.push(...(seen.notChecked ?? []));
    if (seen.reasons.length) return;
    for (const k of ["prove", "kill"]) {
      const l = idea[k];
      if (!l || !["ABOVE", "BELOW"].includes(l.side) || typeof l.price !== "number" || !Number.isInteger(l.price * 4)) { say([`it has no usable ${k} line (price, contract, ABOVE or BELOW)`]); continue; }
      const price = convertPrice(l.price, l.contract, contract, doc.rolls);
      if (lastClose !== null && closedPast(lastClose, {side: l.side, price})) say([`the last candle already closed ${money(lastClose)} ${l.side.toLowerCase()} its ${k} line ${money(price)}`]);
    }
    for (const c of counts) for (const s of (before.ideas ?? []).filter(s => s.forCount === countInForce(before, c.degree, nowMs).count?.id)) (s.list ?? []).forEach((x, n) => {
      if (deadIds.has(`${s.id}#${n + 1}`) && countKey({...x.count, degree: c.degree}, doc.rolls) === countKey(c, doc.rolls)) say([`${DEGREE_NAMES[c.degree]}: this same count was already an idea and died`]);
    });
  });
  return {reasons: [...new Set(reasons)], notChecked};
}

function withLock(io, storePath, fn) {
  const lock = `${storePath}.lock`;
  for (let i = 0; ; i++) {
    try { io.closeSync(io.openSync(lock, "wx")); break; } catch (err) {
      if (err?.code !== "EEXIST" || i > 0) return {ok: false, reasons: [err?.code === "EEXIST" ? "another save is running, try again" : `the counts cannot be saved here (${err?.code ?? err})`]};
      try { if (Date.now() - io.statSync(lock).mtimeMs < LOCK_STALE_MS) return {ok: false, reasons: ["another save is running, try again"]}; io.unlinkSync(lock); } catch { /* it just went away */ }
    }
  }
  try { return fn(); } finally { try { io.unlinkSync(lock); } catch { /* a leftover lock is ignored after 10 seconds */ } }
}
export function boxesOf({counts, by, words, reason, doc, bars10m, barContract, nowMs, memory}) {
  const d = {...doc, counts: counts.map((c, i) => ({...c, id: `undo-${i}`, madeBy: "owner", words: words ?? reason ?? "undo", publishFromUtc: new Date(nowMs).toISOString(), by}))};
  const pack = buildWaveCards({document: d, bars10m, barContract, evaluationTimeMs: nowMs, memory: {...replayMemory(), data: structuredClone(memory.data)}});
  return Object.fromEntries(counts.map(c => [c.degree, (pack.cards[c.degree].levels ?? []).map(l => l.price)]));
}
const no = (...reasons) => ({ok: false, reasons});

/** Save new counts and / or ideas in one step.
 *  change: {by: "owner" | "bot", who, words (owner), saidAz, reason (bot), counts: [{degree, pattern, direction, points, ...} | {degree, blank: true}],
 *           ideas: [{name, prove: {price, contract, side}, kill: {...}, counts: {micro?, submicro?}, boxes: {micro?, submicro?}}, ...] best first,
 *           roll: a contract change (owner), boxes: {degree: [six prices]} (needed from the bot)}
 *  Counts or ideas, never both in one save.
 *  basedOn: the revision the caller was looking at. Returns {ok, revision, startsAtUtc, notChecked} or {ok: false, reasons}. Never throws. */
export function saveCounts({storePath, seedPath, change, basedOn, bars10m, barContract, memory, nowMs = Date.now(), io = fs, undoOf = null, restored = new Set()}) {
  try {
    if (!storePath) return no("there is no disk to save counts on");
    if (!memory) return no("the memory of broken counts was not given");
    if (!["owner", "bot"].includes(change?.by)) return no("the save does not say who made it");
    if (change.by === "owner" && !change.words?.trim?.()) return no("the save does not carry Brian's words");
    if (change.by === "bot" && !change.reason?.trim?.()) return no("the bot did not say why");
    const notBots = change.by === "bot" ? (change.counts ?? []).filter(c => !INTRADAY.includes(c?.degree)) : [];
    if (notBots.length) return no(...notBots.map(c => `only Brian counts ${DEGREE_NAMES[c?.degree] ?? "that wave"}: the bot may only write Submicro and Micro`));
    if (change.by === "bot" && change.roll) return no("only Brian approves a contract change");
    io.mkdirSync(storePath.slice(0, Math.max(1, storePath.lastIndexOf("/"))), {recursive: true});
    return withLock(io, storePath, () => {
      const now = readCounts({storePath, seedPath, lastRevision: memory.data.countRevision ?? 0, io}), before = now.document;
      if (!before) return no(now.error);
      if (basedOn !== now.revision) return no(`the counts changed since you looked (you had revision ${basedOn}, it is now ${now.revision})`);
      const revision = now.revision + 1, publishFromUtc = new Date(nowMs).toISOString(), last = Math.max(0, ...before.counts.map(c => utcMs(c.publishFromUtc) ?? 0));
      if (nowMs <= last) return no("the clock is behind the last saved count");
      const about = {madeBy: change.by, words: change.words ?? null, saidAz: change.saidAz ?? null, reason: change.reason ?? null, savedBy: change.who ?? null, publishFromUtc};
      const list = change.counts ?? [], given = change.ideas ?? [];
      if (!list.length && !given.length && !change.roll) return no("there is nothing to save");
      if (given.length && (list.length || change.roll)) return no("send counts or ideas, not both at once");
      if (given.length > MAX_IDEAS) return no(`there must be 1 to ${MAX_IDEAS} ideas`);
      const ideaDegrees = given.length ? Object.keys(given[0]?.counts ?? {}).sort() : [];
      if (given.length && (!ideaDegrees.length || ideaDegrees.some(d => !isIntraday(d)) || given.some(g => Object.keys(g?.counts ?? {}).sort().join() !== ideaDegrees.join()))) return no("every idea must give a count for the same cards: Micro, Submicro or both");
      if (new Set(list.map(c => c?.degree)).size !== list.length || list.some(c => !DEGREES.includes(c?.degree))) return no("each count must name a different one of the six wave sizes");
      const inForce = d => countInForce(before, d, nowMs).count;
      const fresh = list.map(({brianCount: _x, ...c}) => ({...c, ...about, id: `${c.degree}-r${revision}`, ...(change.by === "bot" ? {replaces: inForce(c.degree)?.id ?? null} : {}), ...(restored.has(c.degree) ? {brianCount: true} : {})}));
      if (ideaDegrees.some(d => !inForce(d))) return no("ideas are only for a Submicro or Micro count in force");
      const ideas = ideaDegrees.map(d => ({id: `${d}-ideas-r${revision}`, degree: d, joint: `ideas-r${revision}`, forCount: inForce(d).id, list: given.map(({name, prove, kill, counts}) => ({name, prove, kill, count: counts[d]})), ...about}));
      const changes = fresh.map(c => ({degree: c.degree, oldCount: inForce(c.degree)?.id ?? null, newCount: c.id}));
      const doc = {...before, revision, rolls: change.roll ? [...before.rolls, change.roll] : before.rolls, counts: [...before.counts, ...fresh], ideas: [...(before.ideas ?? []), ...ideas],
        history: [...(before.history ?? []), {revision, atUtc: publishFromUtc, action: undoOf ? "UNDO" : "SAVE", ...(undoOf ? {undoOf} : {}), by: change.by, who: change.who ?? null, words: change.words ?? null, reason: change.reason ?? null,
          changes, ideas: ideas.map(i => i.id), ...(change.roll ? {roll: change.roll} : {})}]};
      const check = given.length ? checkIdeas({ideas: given, doc, before, sets: ideas, about, revision, bars10m, barContract, nowMs, memory})
        : checkChange({doc, before, fresh, bars10m, barContract, nowMs, memory, boxes: change.boxes});
      if (given.length && !check.reasons.length) { // and the real thing: every idea must also be usable on the card it will be shown on
        const shown = buildWaveCards({document: doc, bars10m, barContract, evaluationTimeMs: nowMs, memory: {...replayMemory(), data: structuredClone(memory.data)}});
        for (const s of ideas) { const i = shown.cards[s.degree].ideas; if (i?.setId !== s.id || i.problems.length) check.reasons.push(...(i?.problems.length ? i.problems : ["the ideas do not show on the card"]).map(p => `${DEGREE_NAMES[s.degree]}: ${p}`)); }
      }
      if (check.reasons.length) return no(...check.reasons);
      const out = JSON.stringify(doc);
      writeWhole(io, storePath, out);
      let note = null;
      try { writeWhole(io, `${storePath}.bak`, out); } catch (err) { note = `saved, but the backup copy failed (${err?.code ?? err})`; }
      return {ok: true, revision, startsAtUtc: publishFromUtc, counts: fresh.map(c => c.id), ideas: ideas.map(i => i.id), notChecked: check.notChecked, lookAgain: check.lookAgain, note};
    });
  } catch (err) { return no(`the counts could not be saved (${err?.code ?? err?.message ?? err})`); }
}

/** One step back: the counts before the last save become the counts again, from now on, through the same checks. A broken count stays
 *  broken, so it is refused. The bot may only undo its own save. An undo cannot be undone with this. */
export function undoLastCount({storePath, seedPath, by, who = null, words = null, reason = null, bars10m, barContract, memory, nowMs = Date.now(), io = fs}) {
  try {
    if (!memory) return no("the memory of broken counts was not given");
    const now = readCounts({storePath, seedPath, lastRevision: memory.data.countRevision ?? 0, io});
    if (!now.document) return no(now.error);
    const h = (now.document.history ?? []).filter(x => x.changes.length).at(-1);
    if (!h) return no("nothing was saved yet, so there is nothing to undo");
    if (h.action === "UNDO") return no("the last change was already an undo");
    if (by === "bot" && h.by !== "bot") return no("the bot cannot undo Brian's count");
    // A count Brian made stays his when the bot steps back to it.
    const his = c => c && (c.madeBy === "owner" || c.brianCount), restored = new Set(h.changes.filter(c => his(now.document.counts.find(x => x.id === c.oldCount))).map(c => c.degree));
    const counts = h.changes.map(c => {
      const old = now.document.counts.find(x => x.id === c.oldCount);
      if (!old) return {degree: c.degree, blank: true};
      const {id: _i, madeBy: _m, words: _w, saidAz: _s, reason: _r, savedBy: _b, publishFromUtc: _p, replaces: _q, brianCount: _h, ...what} = old;
      return what;
    });
    // An undo repeats counts that were already accepted, so there are no boxes from the caller to compare.
    const boxes = boxesOf({counts, by, words, reason, doc: now.document, bars10m, barContract, nowMs, memory});
    return saveCounts({storePath, seedPath, basedOn: now.revision, change: {by, who, words, reason, counts, boxes}, bars10m, barContract, memory, nowMs, io, undoOf: h.revision, restored});
  } catch (err) { return no(`the undo failed (${err?.message ?? err})`); }
}
