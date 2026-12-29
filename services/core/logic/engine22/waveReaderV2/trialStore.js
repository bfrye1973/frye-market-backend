// Engine 22 Wave Reader V2: his own trial files. They start as a copy of the counts the live cards use, and after that only two hands write in
// them: he does, through the Card Builder's door (handOff.js), and Brian's new counts are taken over here, because Brian's word wins.
// The live count file, its memory and the repo file are only read.
import fs from "node:fs";
import {defaultStorePath, readCounts, writeStore} from "../cards/countStore.js";
import {openMemory, writeWhole} from "../cards/cardMemory.js";
import {utcMs} from "../cards/countFile.js";
import {COUNT_FILE} from "../cards/runWaveCardsShadow.js";

/** The counts Brian's cards use now: the live saved file when it was started, else the file in the repo. */
export function liveCounts({env = process.env, io = fs, seedPath = COUNT_FILE} = {}) {
  const storePath = defaultStorePath(env), saved = storePath ? readCounts({storePath, io}) : null;
  if (saved?.document) return saved.document;
  if (saved?.state === "BAD") return null; // there, but not readable: do not fall back to older counts
  return readCounts({seedPath, io}).document;
}
const known = (doc, nowMs) => doc.counts.filter(c => utcMs(c.publishFromUtc) !== null && utcMs(c.publishFromUtc) <= nowMs);
const same = (a, b) => a.degree === b.degree && a.madeBy === b.madeBy && a.publishFromUtc === b.publishFromUtc;

/** Opens the trial files, starting them when they are not there, and takes over what Brian said since. {document, memory, tookOver: [count]} or
 *  {error}. A trial file that is there but cannot be read is left alone, and he does not count until someone looked. */
export function openTrial({paths, live, nowMs, io = fs}) {
  const {storePath, memoryPath} = paths;
  if (!live?.counts) return {error: "the counts Brian's cards use cannot be read"};
  const memory = openMemory({file: memoryPath, io});
  if (memory.status === "UNREADABLE") return {error: `the trial memory of broken counts cannot be read (${memory.note})`};
  const saved = readCounts({storePath, lastRevision: memory.data.countRevision ?? 0, io});
  if (!saved.document && (saved.state !== "MISSING" || memory.status !== "NEW")) return {error: saved.error};
  if (saved.document && memory.status === "NEW") return {error: "the trial memory of broken counts is gone"};
  const atUtc = new Date(nowMs).toISOString(), old = saved.document;
  const unseen = old ? known(live, nowMs).filter(c => !old.counts.some(x => same(x, c))) : [];
  // Brian's count, and a count put in at the same moment because his needs it (12/29: his Submicro pullback only fits inside Micro wave 4). It stays marked as a bot count.
  const news = unseen.filter(c => c.madeBy === "owner" || unseen.some(o => o.madeBy === "owner" && o.publishFromUtc === c.publishFromUtc));
  const rollsNew = old && live.rolls.length > old.rolls.length;
  if (old && !news.length && !rollsNew) return {document: old, memory, tookOver: []};
  const revision = (old?.revision ?? 0) + 1, line = {revision, atUtc, by: "copy", action: old ? "BRIANS_COUNTS" : "START", changes: [], ideas: []};
  const latest = degree => old.counts.filter(c => c.degree === degree).reduce((a, b) => (a && utcMs(a.publishFromUtc) > utcMs(b.publishFromUtc) ? a : b), null)?.id;
  const taken = old ? news.map(c => ({...c, ...(old.counts.some(x => x.id === c.id) ? {id: `${c.id}-brian`} : {}), ...(c.replaces ? {replaces: latest(c.degree) ?? c.replaces} : {})})) : known(live, nowMs);
  const document = old ? {...old, revision, rolls: rollsNew ? live.rolls : old.rolls, counts: [...old.counts, ...taken], history: [...old.history, line]}
    : {...live, revision, counts: taken, ideas: (live.ideas ?? []).filter(i => utcMs(i.publishFromUtc) <= nowMs), history: [line]};
  memory.rolls = document.rolls;
  memory.data.countRevision = revision;
  if (!memory.save().saved) return {error: `the trial memory cannot be saved (${memory.note})`};
  writeStore(io, storePath, document);
  return {document, memory, tookOver: old ? taken : []};
}
/** All or nothing, like every file of the Card Builder. */
export const writeFile = (file, text, io = fs) => writeWhole(io, file, text);
