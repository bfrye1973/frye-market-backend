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
// - The repo file is only a first seed, taken over once by startCounts.js. The newest revision seen is remembered with the breaks, so a lost
//   file, an old copy or a deploy cannot bring older counts back: the cards then show a problem.
import fs from "node:fs";
import {identity} from "./analyseCount.js";
import {DEFAULT_DIR, writeWhole} from "./cardMemory.js";
import {samePoints} from "./breakRecord.js";
import {buildWith, checkChange, checkIdeas, countOnCard, lookAt} from "./checkSave.js";
import {azText, countInForce, MAX_IDEAS, utcMs, validateFile} from "./countFile.js";
import {brianPartOf, keepsCount, sameSoFar} from "./countPoints.js";
import {withFileLock} from "./fileLock.js";
import {ownLineMisplaced, ownLinesFor} from "./ownLine.js";
import {validateRolls} from "./priceFrame.js";
import {ideaCount} from "./readIdeas.js";
import {CHANGE, COUNT, shapeProblems} from "./submissionShape.js";
import {DEGREES, DEGREE_NAMES, INTRADAY, isIntraday} from "./waveNames.js";

export const DEFAULT_STORE_PATH = `${DEFAULT_DIR}/engine22-wave-counts.json`;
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
/** {document, revision, source, error, state}. document null = unusable, and the builder shows a problem on every card.
 *  With a storePath only the saved counts are read. The repo file is never used in their place: starting from it is startCounts.js, once, by
 *  Brian's word. With only a seedPath (looking back, or a machine without a disk) the repo file is read. */
export function readCounts({storePath = null, seedPath = null, lastRevision = 0, io = fs} = {}) {
  const none = (error, state = "BAD") => ({document: null, revision: null, source: null, error, state});
  if (!storePath) {
    try { return {document: JSON.parse(io.readFileSync(seedPath, "utf8")), revision: 0, source: "SEED", error: null, state: "OK"}; } catch { return none("the count file is missing or unreadable"); }
  }
  const main = readOne(io, storePath), bak = readOne(io, `${storePath}.bak`), best = main.state === "OK" ? main : bak.state === "OK" ? bak : null;
  if (best) return best.doc.revision < lastRevision ? none(`the saved counts went back from revision ${lastRevision} to ${best.doc.revision}`)
    : {document: best.doc, revision: best.doc.revision, source: best === main ? "STORE" : "STORE_BACKUP", error: null, state: "OK"};
  if (main.state === "BAD" || bak.state === "BAD") return none("the saved counts cannot be read");
  return none(lastRevision > 0 ? `the saved counts are gone (last seen: revision ${lastRevision})` : "no counts were started on this server yet", "MISSING");
}
/** The memory next to saved counts must exist too. Gone = a count that broke earlier would look good again, so it is a problem. */
export const lostMemory = (memory, counts) => (memory.status === "NEW" && counts.revision > 0 ? Object.assign(memory, {status: "LOST", note: "the memory files are gone"}) : memory);

export function withLock(io, storePath, fn) {
  const {done, value, busy, error} = withFileLock(io, storePath, fn);
  return done ? value : {ok: false, reasons: [busy ? "another save is running, try again" : `the counts cannot be saved here (${error?.code ?? error})`]};
}
/** The six boxes each count gives, for counts that were accepted before (undo, picking an idea). */
export function boxesOf({counts, words, reason, doc, ...look}) {
  const d = {...doc, counts: counts.map((c, i) => ({...c, id: `undo-${i}`, madeBy: "owner", words: words ?? reason ?? "undo", publishFromUtc: new Date(look.nowMs).toISOString()}))};
  const pack = buildWith(d, look);
  return Object.fromEntries(counts.map(c => [c.degree, (pack.cards[c.degree].levels ?? []).map(l => l.price)]));
}
const no = (...reasons) => ({ok: false, reasons});

/** Why this change may not even be looked at, or null. */
function refuseCaller(change) {
  if (!["owner", "bot"].includes(change?.by)) return no("the save does not say who made it");
  if (change.by === "owner") return change.words?.trim?.() ? null : no("the save does not carry Brian's words");
  if (!change.reason?.trim?.()) return no("the bot did not say why");
  if (change.words || change.saidAz) return no("the bot cannot send words of Brian's");
  const notBots = (change.counts ?? []).filter(c => !INTRADAY.includes(c?.degree));
  if (notBots.length) return no(...notBots.map(c => `only Brian counts ${DEGREE_NAMES[c?.degree] ?? "that wave"}: the bot may only write Submicro and Micro`));
  const all = [...(change.counts ?? []), ...(change.ideas ?? []).flatMap(i => Object.values(i?.counts ?? {}))];
  if (all.some(c => c?.bringBack)) return no("only Brian can bring a broken count back");
  if (all.some(c => c?.ownLine !== undefined)) return no("only Brian can give a wave a line of his own, or take it off. It stays by itself while that wave runs");
  return change.roll ? no("only Brian approves a contract change") : null;
}
/** Why the contents cannot be saved together, or null. */
function refuseShape({counts = [], ideas = [], roll}) {
  const cards = idea => Object.keys(idea?.counts ?? {}).sort(), degrees = cards(ideas[0]);
  if (!counts.length && !ideas.length && !roll) return no("there is nothing to save");
  if (ideas.length && (counts.length || roll)) return no("send counts or ideas, not both at once");
  if (ideas.length > MAX_IDEAS) return no(`there must be 1 to ${MAX_IDEAS} ideas`);
  if (ideas.length && (!degrees.length || degrees.some(d => !isIntraday(d)) || ideas.some(g => cards(g).join() !== degrees.join()))) return no("every idea must give a count for the same cards: Micro, Submicro or both");
  if (ideas.some(i => Object.values(i?.counts ?? {}).some(c => c?.bringBack))) return no("a broken count is brought back as a count, not as an idea");
  if (ideas.some(i => Object.values(i?.counts ?? {}).some(c => c?.ownLine))) return no("a line of Brian's own goes with a count, not with an idea");
  const misplaced = counts.map(c => [c, ownLineMisplaced(c)]).filter(([, why]) => why);
  if (misplaced.length) return no(...misplaced.map(([c, why]) => `${DEGREE_NAMES[c.degree] ?? "that wave"}: ${why}`));
  if (new Set(counts.map(c => c?.degree)).size !== counts.length || counts.some(c => !DEGREES.includes(c?.degree))) return no("each count must name a different one of the six wave sizes");
  return null;
}
/** What Brian said about a count, kept with it: which points are his, when he said how they are read, when he brought it back after a break, and his own
 *  lines (ownLine.js). */
const marksOf = c => (!c || c.blank ? {} : {part: brianPartOf(c), saidUtc: c.madeBy === "owner" ? c.publishFromUtc : c.brianSaidUtc, broughtBackUtc: c.broughtBackUtc, ownLines: c.ownLines});
/** The marks of a new entry. They stay when the bot takes his count further, and come back when someone steps back to it (restored). c.ownLine = what
 *  Brian sends now. His lines never go along on a count that is not his. */
function marksFor(c, {by, was, restored, rolls}) {
  if (c.blank) return {};
  const {part, saidUtc, broughtBackUtc} = restored ?? marksOf(was), his = by === "bot" && part && (restored || keepsCount(c, was, part));
  const ownLines = by === "owner" || his ? ownLinesFor(c, restored ? {...c, ownLines: restored.ownLines} : was, rolls) : [];
  return {...(his ? {brianPart: part, ...(saidUtc ? {brianSaidUtc: saidUtc} : {})} : {}), ...(broughtBackUtc && (restored || sameSoFar(c, was)) ? {broughtBackUtc} : {}), ...(ownLines.length ? {ownLines} : {})};
}
/** What of Brian's a bot count would carry when it is saved over the count on the card. For whoever works a count out before sending it. */
export const carriedMarks = (c, was, rolls) => marksFor(c, {by: "bot", was, restored: undefined, rolls});
/** The next file: everything before, plus the new entries and one history line. */
function nextDocument({change, before, old, rolls, revision, nowMs, undoOf, restored}) {
  const publishFromUtc = new Date(nowMs).toISOString(), {by, who = null, words = null, saidAz = null, reason = null, counts = [], ideas: given = [], roll} = change, inForce = d => countInForce(before, d, nowMs).count;
  const about = {madeBy: by, words, saidAz, reason, savedBy: who, publishFromUtc};
  const fresh = counts.map(({bringBack, ownLine, ...c}) => ({...c, ...about, id: `${c.degree}-r${revision}`, ...(by === "bot" ? {replaces: inForce(c.degree)?.id ?? null} : {}),
    ...marksFor({...c, ownLine}, {by, was: countOnCard(before, old.cards[c.degree], nowMs), restored: restored.get(c.degree), rolls}), ...(bringBack ? {broughtBackUtc: publishFromUtc} : {})}));
  const ideas = Object.keys(given[0]?.counts ?? {}).sort().map(d => ({id: `${d}-ideas-r${revision}`, degree: d, joint: `ideas-r${revision}`, forCount: inForce(d)?.id ?? null,
    list: given.map(({name, prove, kill, counts: c}) => ({name, prove, kill, count: c[d]})), ...about}));
  const changes = fresh.map((c, i) => ({degree: c.degree, oldCount: inForce(c.degree)?.id ?? null, newCount: c.id, ...(counts[i].ownLine === undefined ? {} : {ownLine: counts[i].ownLine ?? "taken off"}), ...(c.broughtBackUtc === publishFromUtc ? {broughtBack: true} : {}), ...(old.cards[c.degree].provenByPrice ? {provenIdea: old.cards[c.degree].provenByPrice.id} : {})}));
  const line = {revision, atUtc: publishFromUtc, action: undoOf ? "UNDO" : "SAVE", ...(undoOf ? {undoOf} : {}), by, who, words, reason, changes, ideas: ideas.map(i => i.id), ...(roll ? {roll} : {})};
  return {about, fresh, ideas, doc: {...before, revision, rolls, counts: [...before.counts, ...fresh], ideas: [...(before.ideas ?? []), ...ideas], history: [...(before.history ?? []), line]}};
}
/** Writes the file and its backup. Returns a note when only the backup failed. */
export function writeStore(io, storePath, doc) {
  const out = JSON.stringify(doc);
  writeWhole(io, storePath, out);
  try { writeWhole(io, `${storePath}.bak`, out); return null; } catch (err) { return `saved, but the backup copy failed (${err?.code ?? err})`; }
}

const isBrokenOnFile = (c, rolls, memory) => Array.isArray(c.points) && Object.values(memory.data.breaks).some(b => b.degree === c.degree && samePoints(b, identity(c, rolls)));
/** Save new counts, ideas or a contract change in one step.
 *  change: {by: "owner" | "bot", who, words (owner), saidAz, reason (bot), counts: [{degree, pattern, direction, points, ...} | {degree, blank: true}],
 *           ideas: [{name, prove: {price, contract, side}, kill: {...}, counts: {micro?, submicro?}, boxes: {micro?, submicro?}}, ...] best first,
 *           roll: a contract change (owner), boxes: {degree: [six prices]} (needed from the bot)}
 *  Counts or ideas, never both in one save.
 *  basedOn: the revision the caller was looking at. Returns {ok, revision, startsAtUtc, notChecked} or {ok: false, reasons}. Never throws. */
export function saveCounts({storePath, change, basedOn, bars10m, barContract, memory, nowMs = Date.now(), io = fs, undoOf = null, restored = new Map()}) {
  try {
    if (!storePath) return no("there is no disk to save counts on");
    if (!memory) return no("the memory of broken counts was not given");
    const odd = shapeProblems(change, CHANGE, "the save");
    if (odd.length) return no(...odd);
    const stop = refuseCaller(change) ?? refuseShape(change);
    if (stop) return stop;
    if (change.roll) change = {...change, roll: {...change.roll, approvedBy: "owner", approvedOn: azText(nowMs).slice(0, 10)}}; // only his own save gets this far
    io.mkdirSync(storePath.slice(0, Math.max(1, storePath.lastIndexOf("/"))), {recursive: true});
    return withLock(io, storePath, () => {
      const now = readCounts({storePath, lastRevision: memory.data.countRevision ?? 0, io}), before = now.document;
      if (!before) return no(now.error);
      if (basedOn !== now.revision) return no(`the counts changed since you looked (you had revision ${basedOn}, it is now ${now.revision})`);
      if (nowMs <= Math.max(0, ...before.counts.map(c => utcMs(c.publishFromUtc) ?? 0))) return no("the clock is behind the last saved count");
      const rolls = change.roll ? [...before.rolls, change.roll] : before.rolls, wrong = validateRolls(rolls);
      if (wrong.length) return no(...wrong);
      const look = lookAt({bars10m, barContract, nowMs, memory}, rolls);
      if (look.why) return no(look.why);
      const strange = (change.counts ?? []).filter(c => c.bringBack && !isBrokenOnFile(c, rolls, memory));
      if (strange.length) return no(...strange.map(c => `${DEGREE_NAMES[c.degree]}: no count with these points is broken, so there is nothing to bring back. To say it is still good, send it again without bringBack`));
      const old = buildWith(before, look), revision = now.revision + 1, {about, fresh, ideas, doc} = nextDocument({change, before, old, rolls, revision, nowMs, undoOf, restored});
      if (ideas.some(i => !i.forCount)) return no("ideas are only for a Submicro or Micro count in force");
      const check = ideas.length ? checkIdeas({ideas: change.ideas, doc, before, old, sets: ideas, about, revision, look}) : checkChange({doc, before, old, fresh, look, boxes: change.boxes});
      if (check.reasons.length) return no(...check.reasons);
      const note = writeStore(io, storePath, doc);
      return {ok: true, revision, startsAtUtc: about.publishFromUtc, counts: fresh.map(c => c.id), ideas: ideas.map(i => i.id), notChecked: check.notChecked, lookAgain: check.lookAgain, note};
    });
  } catch (err) { return no(`the counts could not be saved (${err?.code ?? err?.message ?? err})`); }
}

/** One step back: the counts before the last save become the counts again, from now on, through the same checks. A broken count stays
 *  broken, so it is refused. The bot may only undo its own save. An undo cannot be undone with this. */
export function undoLastCount({storePath, by, who = null, words = null, reason = null, bars10m, barContract, memory, nowMs = Date.now(), io = fs}) {
  try {
    if (!memory) return no("the memory of broken counts was not given");
    const now = readCounts({storePath, lastRevision: memory.data.countRevision ?? 0, io});
    if (!now.document) return no(now.error);
    const h = (now.document.history ?? []).filter(x => x.changes.length).at(-1);
    if (!h) return no("nothing was saved yet, so there is nothing to undo");
    if (h.action === "UNDO") return no("the last change was already an undo");
    if (by === "bot" && h.by !== "bot") return no("the bot cannot undo Brian's count");
    // A count Brian made stays his when the bot steps back to it.
    const was = c => (c.provenIdea ? ideaCount(now.document, c.provenIdea) : now.document.counts.find(x => x.id === c.oldCount));
    const restored = new Map(h.changes.map(c => [c.degree, marksOf(was(c))]));
    const counts = h.changes.map(c => {
      const old = was(c);
      if (!old) return {degree: c.degree, blank: true};
      return Object.fromEntries(Object.entries(old).filter(([k]) => Object.hasOwn(COUNT, k)));
    });
    // An undo repeats counts that were already accepted, so there are no boxes from the caller to compare.
    const boxes = boxesOf({counts: counts.map(c => ({...c, ...Object.fromEntries(["broughtBackUtc", "ownLines"].filter(k => restored.get(c.degree)[k]).map(k => [k, restored.get(c.degree)[k]]))})), words, reason, doc: now.document, bars10m, barContract, nowMs, memory});
    return saveCounts({storePath, basedOn: now.revision, change: {by, who, words, reason, counts, boxes}, bars10m, barContract, memory, nowMs, io, undoOf: h.revision, restored});
  } catch (err) { return no(`the undo failed (${err?.message ?? err})`); }
}
