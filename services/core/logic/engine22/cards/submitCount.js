// Engine 22 wave cards: THE way in for a new count. The Wave Reader (and later Brian's own entry) calls this, and the call itself is the
// wake-up: it checks, saves and rebuilds the cards before it returns. There is no timer.
//
// Not wired to anything yet. It has no route, and it trusts `author`: whoever connects it must make sure only Brian's own entry can say
// "owner". See PLAN.md.
//
// submitCount({submission, bars10m, barContract})   bars10m = the price feed's own 10-minute candles, never prices the model typed.
//
// submission = {
//   author: "bot" | "owner", who: text, reason: text (bot), words: Brian's words (owner), saidAz: "YYYY-MM-DD HH:MM" (owner),
//   status: "CURRENT"     the count goes on (a wave ended), or Brian's own count
//           "NOT_PROVEN"  a count broke and these are the ideas, best first
//   An idea that price proves needs no submission: from that close on it is the count on the card, by itself.
//   replaces: {micro: id, submicro: id}   the countId now on each card being changed, as the caller saw it
//   counts: {micro?: COUNT, submicro?: COUNT, ...}                     for CURRENT
//   ideas: [{name, prove: LINE, kill: LINE, counts: {micro?: COUNT, submicro?: COUNT}, boxes: {micro?: [6], submicro?: [6]}}]   1 to 3, for NOT_PROVEN
//   pickIdea: 1 | 2 | 3                                                instead of counts: Brian takes that idea before price decides
//   roll: {from, to, points, feedSwitchUtc}                            instead of counts: a contract change (Brian only). Every price moves by
//                                                                      `points` on the cards from the moment the feed switches
//   boxes: {micro?: [6], submicro?: [6]}                               the six prices the bot worked out itself (needed from the bot)
// }
// COUNT = {pattern: "1-5" | "A-B-C" | "W-X-Y" | "W-X-Y-X-Z" | "a-b-c-d-e", direction: "UP" | "DOWN" (of its first wave), points: [POINT, ...],
//          parent: {degree, wave}, lastMove?, correction?, abcLookedFor?, bringBack?, ownLine?}
//          ownLine: LINE = Brian's own line on the wave that runs in this count, in place of the normal one (Brian only, ownLine.js). It stays while that
//          wave runs, also when it is not sent again; null takes it off. The bigger wave it is in holds the number until that wave ends
//          bringBack: true = Brian looked at a broken count and it stands again, from this moment on (Brian only, breakRecord.js)
//          correction = "ZIGZAG" | "FLAT" | "REGULAR_FLAT" | "EXPANDING_FLAT" | "RUNNING_FLAT": the bot must say it from the end of wave A on
//          (FLAT = the kind is not known yet). The second X is called "X2". First point = the start of the first wave, each later point = the end of the next wave (countFile.js has the full format)
// POINT = {price, contract, at: "YYYY-MM-DD HH:MM" Arizona time, start of the 10-minute candle that printed it}
// LINE  = {price, contract, side: "ABOVE" | "BELOW"}   a finished 10-minute close past it
//
// Answer: {accepted: true, revision, startsAtUtc, cards: {degree: text}, pack, tookMs, notChecked, lookAgain, note}
//      or {accepted: false, reasons: [every reason], tookMs}. A refusal changes nothing. Never throws.
import fs from "node:fs";
import {buildWaveCards} from "./buildWaveCards.js";
import {defaultMemoryPath, openMemory} from "./cardMemory.js";
import {boxesOf, defaultStorePath, lostMemory, readCounts, saveCounts} from "./countStore.js";
import {shapeProblems, SUBMISSION} from "./submissionShape.js";
import {DEGREES, DEGREE_NAMES} from "./waveNames.js";
import {ZONE_FILE} from "./zones.js";

const STATUSES = ["CURRENT", "NOT_PROVEN"];
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);

export function submitCount({submission, bars10m = [], barContract = null, env = process.env, nowMs = Date.now(), storePath = undefined, memoryPath = undefined, zoneFile = ZONE_FILE, io = fs} = {}) {
  const began = performance.now(), took = () => Math.round((performance.now() - began) * 10) / 10;
  const refuse = (...reasons) => ({accepted: false, reasons, tookMs: took()});
  try {
    const s = submission;
    if (!isObj(s)) return refuse("there is no submission");
    const odd = shapeProblems(s, SUBMISSION, "the submission");
    if (odd.length) return refuse(...odd);
    if (!["owner", "bot"].includes(s.author)) return refuse("the submission does not say who made it");
    if (!STATUSES.includes(s.status)) return refuse(`the status must be one of ${STATUSES.join(", ")}`);
    const memory = openMemory({file: memoryPath === undefined ? defaultMemoryPath(env) : memoryPath, io});
    if (memory.status === "UNREADABLE") return refuse("the memory of broken counts cannot be read, so a new count cannot be checked");
    const store = storePath === undefined ? defaultStorePath(env) : storePath;
    if (!store) return refuse("there is no disk to save counts on");
    const now = readCounts({storePath: store, lastRevision: memory.data.countRevision ?? 0, io});
    if (!now.document) return refuse(now.error);
    if (lostMemory(memory, now).status === "LOST") return refuse("the memory of broken counts is gone, so a new count cannot be checked");
    memory.rolls = now.document.rolls;
    const picked = s.pickIdea !== undefined;
    const build = document => buildWaveCards({document, bars10m, barContract, evaluationTimeMs: nowMs, zonesText: zones(io, zoneFile), memory});
    const before = build(now.document); // also takes any break up to this minute into the memory

    let counts = {}, boxes = s.boxes;
    if (s.roll) {
      if (s.author !== "owner") return refuse("only Brian approves a contract change");
      if (s.status !== "CURRENT" || s.counts || s.ideas || picked) return refuse("send a contract change on its own");
    } else if (s.status === "NOT_PROVEN") {
      if (!Array.isArray(s.ideas) || !s.ideas.length || s.counts || picked) return refuse("NOT_PROVEN needs ideas, and nothing else");
    } else if (s.ideas) return refuse("ideas are always NOT_PROVEN");
    else if (picked) {
      if (s.author !== "owner") return refuse("only Brian picks an idea. One that price proves is the count by itself");
      if (s.counts) return refuse("send counts or pick an idea, not both");
      const cards = DEGREES.filter(d => before.cards[d].ideas?.list.some(i => i.rank === s.pickIdea && i.state !== "CANNOT_USE"));
      if (!cards.length) return refuse(`there is no usable idea ${s.pickIdea} on the cards`);
      for (const d of cards) counts[d] = now.document.ideas.find(x => x.id === before.cards[d].ideas.setId).list[s.pickIdea - 1].count;
      boxes = boxesOf({counts: cards.map(d => ({...counts[d], degree: d})), words: s.words, reason: s.reason, doc: now.document, bars10m, barContract, nowMs, memory});
    } else {
      if (!isObj(s.counts) || !Object.keys(s.counts).length) return refuse("there is no count in the submission");
      counts = s.counts;
    }
    const cards = s.status === "NOT_PROVEN" ? [...new Set(s.ideas.flatMap(i => Object.keys(i?.counts ?? {})))] : Object.keys(counts);
    const strange = cards.filter(d => !DEGREES.includes(d));
    if ((!cards.length && !s.roll) || strange.length) return refuse(strange.length ? `${strange.join(", ")} is not one of the six wave sizes` : "the submission names no card");
    for (const d of cards) {
      const on = before.cards[d].countId ?? null, seen = s.replaces?.[d] ?? null;
      if (on !== seen) return refuse(`${DEGREE_NAMES[d]}: the count in force is ${on ?? "none"}, not ${seen ?? "none"}. Look again and resend`);
    }
    if (s.status === "CURRENT" && s.author === "bot") {
      const broke = cards.filter(d => before.cards[d].broken);
      if (broke.length) return refuse(...broke.map(d => `${DEGREE_NAMES[d]}: the count in force is broken. Send ideas (NOT_PROVEN)`));
    }
    const kept = memory.save(); // the breaks just seen must be on disk before the count they belong to is replaced
    if (!kept.saved && !kept.spareSaved) return refuse(`${memory.note}. Nothing was changed`);
    const saved = saveCounts({storePath: store, basedOn: now.revision, bars10m, barContract, memory, nowMs, io,
      change: {by: s.author, who: s.who ?? null, words: s.words, saidAz: s.saidAz, reason: s.reason, boxes, roll: s.roll, ideas: s.ideas ?? [], counts: Object.entries(counts).map(([degree, c]) => ({...c, degree}))}});
    if (!saved.ok) return refuse(...saved.reasons);
    const after = readCounts({storePath: store, io});
    memory.rolls = after.document.rolls;
    const pack = build(after.document);
    memory.data.countRevision = Math.max(memory.data.countRevision ?? 0, saved.revision);
    memory.save();
    return {accepted: true, revision: saved.revision, startsAtUtc: saved.startsAtUtc, counts: saved.counts, ideas: saved.ideas, notChecked: saved.notChecked ?? [], lookAgain: saved.lookAgain ?? [], note: saved.note,
      memory: {status: memory.status, note: memory.note ?? null}, cards: Object.fromEntries((s.roll ? DEGREES : cards).map(d => [d, pack.cards[d].text])), pack, tookMs: took()};
  } catch (err) { return refuse(`the count could not be submitted (${err?.message ?? err})`); }
}
function zones(io, file) { try { return io.readFileSync(file, "utf8"); } catch { return null; } }
