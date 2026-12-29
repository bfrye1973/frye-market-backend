// Engine 22 Wave Reader V2: how good was he? Plain counts, never a chance or a promise. Only candles that closed after a read are used.
//   - his ideas and the wave ends he called: from the diary (which line closed first).
//   - every count he kept or took: did it still stand 10, 30 and 60 minutes later?
// Also: his record in the shape the old reader had, for the Wave Coach, the old scorecard and everyone who reads `aiWaveRead`.
import {CANDLE_MS} from "../cards/candles.js";
import {closedPast} from "../cards/lines.js";
import {DEGREES, INTRADAY} from "../cards/waveNames.js";
import {diaryScore} from "./diary.js";

export const LATER = Object.freeze([10, 30, 60]);
export function gradeRead(record, candles, nowMs) {
  const out = {id: record.id, status: record.status, counts: {}};
  for (const d of INTRADAY) {
    const c = record.cards?.[d];
    if (!c?.wrongIf || !["RUNNING", "NOT_PROVEN"].includes(c.status)) continue;
    out.counts[d] = Object.fromEntries(LATER.map(min => {
      const end = record.asOfMs + min * 60000, seen = candles.filter(x => x.t + CANDLE_MS > record.asOfMs && x.t + CANDLE_MS <= end);
      return [min, end > nowMs ? "NOT_YET" : !seen.length ? "NO_CANDLES" : seen.some(x => closedPast(x.close, c.wrongIf)) ? "BROKE" : "STOOD"];
    }));
  }
  return out;
}
export function scorecard({records, diary, candles, nowMs}) {
  const stood = Object.fromEntries(LATER.map(m => [m, {STOOD: 0, BROKE: 0}])), n = k => records.filter(r => r.status === k).length;
  for (const r of records) for (const g of Object.values(gradeRead(r, candles, nowMs).counts)) for (const m of LATER) if (g[m] in stood[m]) stood[m][g[m]]++;
  return {reads: records.length, took: n("ACCEPTED"), kept: n("KEPT"), refused: n("REFUSED"), failed: n("FAILED") + n("NOT_READ"), usd: Math.round(records.reduce((s, r) => s + (r.usd ?? 0), 0) * 100) / 100, countStillStood: stood, diary: diaryScore(diary),
    note: "Counts, not chances. Practice days do not prove anything; only new days do."};
}

const numbers = v => (v === null || v === undefined ? [] : typeof v === "number" ? [v] : typeof v === "object" ? Object.values(v).flatMap(numbers) : []);
const oldStatus = {RUNNING: "CANDIDATE", NOT_PROVEN: "CANDIDATE", DONE: "CONFIRMED", BROKEN: "DEAD"};
/** The old reader's fields, filled from a new record. Null when he gave no answer. */
export function oldShape(record) {
  if (!record) return null;
  const a = record.answer, base = {schema: "engine22.aiWaveRead.v1", from: record.schema, shadow: true, noEffectOnTrading: true, noExecution: true, noPermissionCreated: true, asOf: record.asOf, triggers: record.triggers, status: a ? "OK" : "REJECTED", reasons: (record.refusals ?? []).flat(), kinds: [], model: record.model ?? null};
  if (!a) return {...base, counts: null, waveEnds: null, emergency: null, agreeWithCode: null, disagreeWhy: null, changeMyMind: null};
  const counts = DEGREES.filter(d => record.cards?.[d]?.wave).map(d => ({degree: d, wave: record.cards[d].wave, direction: record.cards[d].direction, status: oldStatus[record.cards[d].status] ?? "NONE", seenOnPicture: a[d]?.why ?? ""}));
  const waveEnds = INTRADAY.map(d => ({degree: d, view: record.ends?.[d] ? "APPROACH" : "NONE", why: a[d]?.why ?? "", rollProposal: null}));
  const emergency = record.submitted?.ideas ? {whatBroke: "", whyWrong: "OTHER", whyDetail: a.whyWrong?.words ?? "", recounts: record.submitted.ideas.map((x, i) => ({rank: i + 1, label: x.name, ruleChecks: {}, mustHold: x.kill?.price ?? null, kill: x.kill?.price ?? null, confirm: x.prove?.price ?? null}))} : null;
  return {...base, kinds: [...(a.disagree ? ["CONFLICT"] : []), ...(emergency ? ["EMERGENCY"] : [])], counts, waveEnds, emergency, agreeWithCode: !a.disagree, disagreeWhy: a.disagree ?? "", changeMyMind: a.changeMyMind ?? ""};
}
/** A whole record the old scorecard (gradeReadsV1.js) can grade. */
export function oldRecord(record) {
  const o = oldShape(record);
  return {schema: "engine22.waveReader.read.v1", id: record.id, asOf: record.asOf, asOfMs: record.asOfMs, triggers: record.triggers, price: record.price ?? null, usd: record.usd, status: o.status, reasons: o.reasons, kinds: o.kinds, codeWaveEnds: {},
    read: record.answer ? {counts: o.counts, fibRespect: (record.boxes ?? []).map(b => ({degree: b.degree, level: b.price, ratio: b.ratio, result: b.result, on10mClose: b.at ?? ""})), waveEnds: o.waveEnds, emergency: o.emergency, agreeWithCode: o.agreeWithCode, disagreeWhy: o.disagreeWhy, changeMyMind: o.changeMyMind, numbersUsed: numbers(record.answer)} : null};
}
