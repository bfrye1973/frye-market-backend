// Engine 22 Wave Reader V2: his diary. A read has no memory of its own, so what he learned is written down by code and put on his page again.
// One line per thing that was settled: an idea that price proved or killed, a wave end he called, a count that broke and why he was wrong, and every
// time Brian changed his count. Lines are only added. The file holds all of them; his page shows the score and the newest ones.
import fs from "node:fs";
import path from "node:path";
import {candleOf} from "../cards/countFile.js";
import {DEGREE_NAMES, money, waveText} from "../cards/waveNames.js";
import {closeSince} from "./allowed.js";
import {azText} from "../cards/countFile.js";

export const DIARY_SHOWN = 14;
export const diaryFile = dir => path.join(dir, "diary.jsonl");
export function readDiary(dir, io = fs) {
  let text = "";
  try { text = io.readFileSync(diaryFile(dir), "utf8"); } catch { return []; }
  return text.split("\n").filter(l => l.trim()).flatMap(l => { try { const e = JSON.parse(l); return e && typeof e === "object" && e.key ? [e] : []; } catch { return []; } });
}
const day = ms => azText(ms);
/** Price against one idea: which of its two lines closed first after it was written. null = still open. */
function settled({prove, kill}, sinceMs, candles) {
  const p = closeSince(prove, sinceMs, candles), k = closeSince(kill, sinceMs, candles);
  return !p && !k ? null : k && (!p || k.t <= p.t) ? {right: false, t: k.t, close: k.close} : {right: true, t: p.t, close: p.close};
}
/** The new lines these records and candles give, without the ones that are there already. Only what is settled; nothing is written about an open one. */
export function newEntries({records, candles, contract = null, have = new Set()}) {
  const out = [], add = e => { if (!have.has(e.key)) { have.add(e.key); out.push(e); } };
  for (const r of records) {
    for (const c of r.tookOver ?? []) add({key: `brian:${c.degree}:${c.publishFromUtc}`, atMs: Date.parse(c.publishFromUtc), kind: "BRIAN", degree: c.degree, result: "CHANGED", text: `Brian changed the ${DEGREE_NAMES[c.degree]} count. His words: "${c.words}"`});
    if (r.whyWrong && ["ACCEPTED", "KEPT"].includes(r.status)) add({key: `why:${r.id}`, atMs: r.asOfMs, kind: "WHY_WRONG", degree: r.whyWrong.degree ?? null, result: r.whyWrong.reason, text: `The count broke. You said why: ${r.whyWrong.words}`});
    if (contract && r.contract && r.contract !== contract) continue; // his lines are prices of another contract: these candles prove nothing
    const ideas = r.submitted?.ideas ?? [];
    ideas.forEach((x, i) => {
      const s = settled(x, r.asOfMs, candles);
      if (s) add({key: `idea:${r.id}:${i}`, atMs: s.t, kind: "IDEA", rank: i + 1, degree: Object.keys(x.counts ?? {})[0] ?? null, result: s.right ? "RIGHT" : "WRONG", text: `Idea ${i + 1} "${x.name}" was ${s.right ? "proven" : "killed"} by a close at ${money(s.close)}`});
    });
    for (const [d, m] of Object.entries(r.ends ?? {})) {
      const up = m.prove.side === "BELOW", from = candleOf(m.at), written = m.writtenMs ?? r.asOfMs, past = candles.find(c => c.t > from && (up ? c.high > m.price : c.low < m.price)), proof = closeSince(m.prove, written, candles);
      if (!past && !proof) continue;
      const right = proof && (!past || proof.t < past.t);
      add({key: `end:${d}:${m.wave}:${m.price}:${m.at}`, atMs: (right ? proof : past).t, kind: "END", degree: d, result: right ? "RIGHT" : "WRONG", text: `You said ${DEGREE_NAMES[d]} ${waveText(m.wave)} may have ended at ${money(m.price)}. ${right ? `Proven by a close at ${money(proof.close)}` : `Price went on to ${money(up ? past.high : past.low)}`}`});
    }
  }
  return out.sort((a, b) => a.atMs - b.atMs);
}
export function updateDiary({dir, records, candles, contract = null, io = fs}) {
  const old = readDiary(dir, io), news = newEntries({records, candles, contract, have: new Set(old.map(e => e.key))});
  if (news.length) { io.mkdirSync(dir, {recursive: true}); io.appendFileSync(diaryFile(dir), news.map(e => `${JSON.stringify(e)}\n`).join("")); }
  return [...old, ...news];
}
/** The score, in plain counts. */
export function diaryScore(entries) {
  const n = (kind, f = () => true) => entries.filter(e => e.kind === kind && f(e)).length, why = {};
  for (const e of entries.filter(x => x.kind === "WHY_WRONG")) why[e.result] = (why[e.result] ?? 0) + 1;
  return {ideas: {right: n("IDEA", e => e.result === "RIGHT"), wrong: n("IDEA", e => e.result === "WRONG"), firstRight: n("IDEA", e => e.rank === 1 && e.result === "RIGHT"), firstWrong: n("IDEA", e => e.rank === 1 && e.result === "WRONG")},
    ends: {right: n("END", e => e.result === "RIGHT"), wrong: n("END", e => e.result === "WRONG")}, why, brianChanged: n("BRIAN")};
}
export function diaryLines(entries) {
  if (!entries.length) return [];
  const s = diaryScore(entries), why = Object.entries(s.why).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
  return [`- Score so far: your first idea was right ${s.ideas.firstRight} and wrong ${s.ideas.firstWrong} times. Wave ends you called: ${s.ends.right} right, ${s.ends.wrong} wrong. Brian changed your count ${s.brianChanged} times.${why ? ` Why your counts broke: ${why}.` : ""}`,
    ...entries.slice(-DIARY_SHOWN).map(e => `- ${day(e.atMs).slice(5)} ${e.result === "RIGHT" ? "RIGHT. " : e.result === "WRONG" ? "WRONG. " : ""}${e.text}`)];
}
