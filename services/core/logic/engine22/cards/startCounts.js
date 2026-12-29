// Engine 22 wave cards: the one deliberate step that starts the saved counts on a server, or starts again after files were lost. It never
// happens by itself: without it, missing files are a problem on every card. If the memory of broken counts is gone, a count that broke
// earlier would look good again, so Brian has to look at the cards and say so. His words are kept in the history.
import fs from "node:fs";
import {buildWaveCards} from "./buildWaveCards.js";
import {openMemory} from "./cardMemory.js";
import {validateFile} from "./countFile.js";
import {readCounts, withLock, writeStore} from "./countStore.js";
import {COUNT_FILE} from "./runWaveCardsShadow.js";
import {DEGREES} from "./waveNames.js";

const no = (...reasons) => ({ok: false, reasons});
/** What is there now, and which counts to start from. {why} = refused. */
function startFrom({storePath, seedPath, memory, io}) {
  if (memory.status === "UNREADABLE") return {why: `the memory files are there but cannot be read (${memory.note}). Move them away first`};
  const lastRevision = memory.status === "NEW" ? 0 : memory.data.countRevision ?? 0, saved = readCounts({storePath, io});
  if (saved.document && memory.status !== "NEW") return {why: "the counts were already started and nothing is missing"};
  if (saved.document) return {before: saved.document, revision: saved.revision + 1, from: "the saved counts; the memory of broken counts was gone"};
  if (saved.state === "BAD") return {why: "the saved counts are there but cannot be read. Move them away first"};
  const seed = readCounts({seedPath, io}).document, errors = validateFile(seed);
  return errors.length ? {why: `the count file in the repo cannot be used (${errors.join("; ")})`} : {before: seed, revision: lastRevision + 1, from: lastRevision ? "the repo file; the saved counts were gone" : "the repo file"};
}

/** Returns {ok, revision, from, cards: {degree: text}, pack} to look at, or {ok: false, reasons}. words = Brian's own. Never throws. */
export function startCounts({storePath, memoryPath, seedPath = COUNT_FILE, words, who = null, bars10m = [], barContract = null, nowMs = Date.now(), io = fs}) {
  try {
    if (!storePath || !memoryPath) return no("there is no disk to start the counts on");
    if (typeof words !== "string" || !words.trim()) return no("starting the counts needs Brian's words");
    io.mkdirSync(storePath.slice(0, Math.max(1, storePath.lastIndexOf("/"))), {recursive: true});
    return withLock(io, storePath, () => {
      const memory = openMemory({file: memoryPath, io}), start = startFrom({storePath, seedPath, memory, io});
      if (start.why) return no(start.why);
      const {before, revision, from} = start, atUtc = new Date(nowMs).toISOString();
      const doc = {...before, revision, confirmedAtUtc: atUtc, history: [...(before.history ?? []), {revision, atUtc, action: "START", by: "owner", who, words, from, changes: [], ideas: []}]};
      memory.rolls = doc.rolls;
      const pack = buildWaveCards({document: doc, bars10m, barContract, evaluationTimeMs: nowMs, memory: {...memory, status: "SAVED"}});
      if (DEGREES.every(d => pack.cards[d].status === "PROBLEM")) return no(pack.cards.primary.problem.text);
      memory.data.countRevision = revision;
      if (!memory.save().saved) return no(`the memory of broken counts cannot be saved here (${memory.note})`); // first: a store without a memory is a problem, the other way round can be started again
      const note = writeStore(io, storePath, doc);
      return {ok: true, revision, from, note, cards: Object.fromEntries(DEGREES.map(d => [d, pack.cards[d].text])), pack};
    });
  } catch (err) { return no(`the counts could not be started (${err?.code ?? err?.message ?? err})`); }
}
