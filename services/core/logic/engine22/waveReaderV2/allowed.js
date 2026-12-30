// Engine 22 Wave Reader V2: what he may answer right now, for Micro and for Submicro. One copy: his page shows this list and the checker holds him
// to it. Source: rule sheet lines 2, 3, 6 and 10. A count changes only when price gives a reason:
//   it broke (a 10-minute close past the wrong-if line)          -> NEW_IDEAS, or DONT_KNOW
//   a wave finished: he wrote "end possible" with a proof line before, and a close passed that line since -> WAVE_DONE
//   price proved an other idea he had written down before        -> IDEA_PROVED
// The rest of the time: KEEP, and a doubt is a note.
// Brian's own count that still holds: KEEP or END_POSSIBLE, nothing else (brianCount.js). A proven other idea is then only a note.
import {isBriansCard} from "../cards/brianCount.js";
import {candleOf} from "../cards/countFile.js";
import {CANDLE_MS} from "../cards/candles.js";
import {closedPast} from "../cards/lines.js";
import {INTRADAY} from "../cards/waveNames.js";
import {cardMode} from "./countHelper.js";

export const ANSWERS = Object.freeze({
  KEEP: "the count on the card stays", END_POSSIBLE: "the running wave may be over; the count stays", WAVE_DONE: "that wave is over and the next one started",
  IDEA_PROVED: "price proved one of the other ideas you wrote down before", NEW_IDEAS: "the count broke; these are your ideas, best first", FIRST_COUNT: "there is no count on the card; this is the first one", DONT_KNOW: "no count for now",
});
const good = r => r.status === "ACCEPTED" || r.status === "KEPT";
export const lastGoodRead = records => records.filter(good).at(-1) ?? null;

/** The first finished close past a line, in the candles that closed after `sinceMs`. */
export const closeSince = (line, sinceMs, candles) => candles.find(c => c.t + CANDLE_MS > sinceMs && closedPast(c.close, line)) ?? null;

/** His "end possible" for the count that is on the card, with what price did to it since, or null. One that still stands is carried from read to
 *  read, with the moment he first wrote it: only a close after that moment proves it. */
export function endMark(degree, {records, pack, candles}) {
  const card = pack.cards[degree], read = lastGoodRead(records);
  if (!read?.ends?.[degree] || read.cards?.[degree]?.countId !== card.countId || card.status !== "RUNNING" || read.ends[degree].wave !== card.wave || read.contract !== pack.contract) return null; // prices of another contract prove nothing
  const mark = read.ends[degree], up = card.direction === "UP", end = candleOf(mark.at);
  const passed = candles.find(c => c.t > end && (up ? c.high > mark.price : c.low < mark.price)) ?? null, sinceMs = mark.writtenMs ?? read.asOfMs, proof = closeSince(mark.prove, sinceMs, candles);
  return {...mark, writtenMs: sinceMs, passed: passed && {price: up ? passed.high : passed.low, t: passed.t}, provenBy: !passed && proof ? {close: proof.close, t: proof.t} : null};
}
/** The other ideas he wrote down, carried the same way, while the same counts are on the cards: OPEN, PROVEN or DEAD by the closes since. */
export function otherIdeas({records, pack, candles}) {
  const read = lastGoodRead(records);
  if (!read?.others?.length || read.contract !== pack.contract) return [];
  return read.others.filter(o => Object.keys(o.change).every(d => read.cards?.[d]?.countId === pack.cards[d].countId)).map(o => {
    const sinceMs = o.writtenMs ?? read.asOfMs, proof = closeSince(o.prove, sinceMs, candles), kill = closeSince(o.kill, sinceMs, candles);
    return {...o, writtenMs: sinceMs, state: kill && (!proof || kill.t <= proof.t) ? "DEAD" : proof ? "PROVEN" : "OPEN", by: kill && (!proof || kill.t <= proof.t) ? kill.close : proof?.close ?? null};
  });
}

/** {micro: {answers, mark, why, his}, submicro: {...}, others}. onCard = the count on each of the two cards. An idea that would touch a count of
 *  Brian's that holds is marked blockedByHis: also the part of it for the other card, because the two cards change together. */
export function allowedNow({records, pack, candles, onCard}) {
  const his = d => isBriansCard(pack.cards[d], onCard[d]);
  const others = otherIdeas({records, pack, candles}).map(o => ({...o, blockedByHis: Object.keys(o.change).some(his)})), proven = d => others.some(o => o.state === "PROVEN" && !o.blockedByHis && o.change[d]);
  const out = Object.fromEntries(INTRADAY.map(d => {
    const card = pack.cards[d], mode = cardMode(card), mark = endMark(d, {records, pack, candles});
    if (mode === "WAIT") return [d, {answers: ["KEEP"], mark, why: "your ideas are open and price decides"}];
    if (mode === "IDEAS") return [d, {answers: ["NEW_IDEAS", "DONT_KNOW"], mark, why: card.ideas?.allDead ? "every idea is dead" : "the count broke"}];
    if (his(d)) return [d, {answers: ["KEEP", ...(card.status === "RUNNING" ? ["END_POSSIBLE"] : [])], mark, his: true,
      why: `this count is Brian's and it holds: only his own line or his word takes it off${card.status === "PROBLEM" ? ". The card has a problem; say so in doubt" : ""}`}];
    if (card.status === "NO_COUNT" || card.status === "PROBLEM") return [d, {answers: ["FIRST_COUNT", "DONT_KNOW"], mark, why: card.status === "PROBLEM" ? "the card has a problem" : "there is no count"}];
    const done = card.status === "DONE" || Boolean(mark?.provenBy);
    return [d, {answers: ["KEEP", ...(card.status === "RUNNING" ? ["END_POSSIBLE"] : []), ...(done ? ["WAVE_DONE"] : []), ...(proven(d) ? ["IDEA_PROVED"] : [])], mark,
      why: card.status === "DONE" ? "the last wave of this count is over" : mark?.provenBy ? "price closed past the proof line of your end mark" : "the count is good"}];
  }));
  return {...out, others};
}
