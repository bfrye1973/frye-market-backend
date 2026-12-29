// Engine 22 Wave Reader V2: one read from start to end. The same code runs live (liveReader.js) and on a past day (replayDay.js); only the clock, the
// candles and the model are handed in. Order: trial files, cards, swings, count helper, page, model, checker, Card Builder's door, record.
// A refusal goes back to him once with the reasons. After a second one the old count stays, and the record and his cards say so.
import fs from "node:fs";
import path from "node:path";
import {buildWaveCards} from "../cards/buildWaveCards.js";
import {CANDLE_MS, candleStartMs, finishedCandles} from "../cards/candles.js";
import {globexSessionV1} from "../gate/countGateV1.js";
import {countOnCard} from "../cards/checkSave.js";
import {azText, candleOf} from "../cards/countFile.js";
import {contractAt} from "../cards/priceFrame.js";
import {standingSwings} from "../cards/proofLines.js";
import {parseZones} from "../cards/zones.js";
import {DEGREES, INTRADAY} from "../cards/waveNames.js";
import {allowedNow, endMark} from "./allowed.js";
import {readAnswer} from "./answer.js";
import {cardMode, listCounts} from "./countHelper.js";
import {factsPage} from "./factsPage.js";
import {gapRecord, gapsNow} from "./gaps.js";
import {readDiary} from "./diary.js";
import {checkMinuteIdeas, hisCards, planAnswer, sendPlan} from "./handOff.js";
import {afterBreak, boxesDid, hourSwings, mayBeOver} from "./lookBack.js";
import {ordersText} from "./rulebook.js";
import {FACTS_LIMIT, NEW_EXTREME, READER_VERSION, STALE_MS, trialPaths} from "./settings.js";
import {findSwings} from "./swings.js";
import {makeTrialCheck} from "./trialCheck.js";
import {openTrial} from "./trialStore.js";

const DAY = 24 * 3600000;
export const recordFile = (dir, ms) => path.join(dir, `${azText(ms).slice(0, 10)}.jsonl`);
/** His records of the last days, oldest first. A line that cannot be read is skipped. */
export function readRecords(dir, nowMs, {days = 4, io = fs} = {}) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    let text = "";
    try { text = io.readFileSync(recordFile(dir, nowMs - i * DAY), "utf8"); } catch { continue; }
    for (const line of text.split("\n")) if (line.trim()) try { const r = JSON.parse(line); if (r?.asOfMs <= nowMs) out.push(r); } catch { /* a half written line */ }
  }
  return out;
}
export function saveRecord(dir, record, io = fs) { io.mkdirSync(dir, {recursive: true}); io.appendFileSync(recordFile(dir, record.asOfMs), `${JSON.stringify(record)}\n`); }

const cardNow = pack => Object.fromEntries(DEGREES.map(d => { const c = pack.cards[d]; return [d, {countId: c.countId ?? null, status: c.status, wave: c.wave ?? null, direction: c.direction ?? null, wrongIf: c.wrongIf ? {price: c.wrongIf.price, side: c.wrongIf.side} : null}]; }));
/** The cards alone: cheap, and enough to see whether something happened since his last read. */
export function trialCards({dir, live, bars10m, barContract, nowMs, zonesText}) {
  const paths = trialPaths(dir), opened = openTrial({paths, live, nowMs});
  if (opened.error) return {error: opened.error};
  const {document, memory, tookOver} = opened;
  memory.rolls = document.rolls;
  const pack = buildWaveCards({document, bars10m, barContract, evaluationTimeMs: nowMs, zonesText, memory});
  if (!["UNREADABLE", "LOST"].includes(memory.status)) memory.save();
  return {paths, document, memory, tookOver, pack};
}
/** What happened on the cards since his last read that he should look at now, also between his usual times: the names of the reasons. */
export function wakeReasons({pack, records, tookOver, candles}) {
  const last = records.filter(r => r.cards).at(-1), out = [];
  if (tookOver.length) out.push("BRIAN_ENTERED_A_COUNT");
  for (const d of INTRADAY) {
    const c = pack.cards[d], was = last?.cards?.[d];
    if (cardMode(c) === "IDEAS" && was && !["BROKEN", "NO_COUNT"].includes(was.status)) out.push(c.ideas?.allDead ? "ALL_IDEAS_DEAD" : "COUNT_BROKE");
    if (c.provenByPrice && was?.status === "NOT_PROVEN") out.push("IDEA_PROVEN");
    // Broken and no idea open: he looks again when price went 10 points past everything since the break.
    if (cardMode(c) === "IDEAS" && last && c.broken) {
      const all = candles.filter(x => x.t + CANDLE_MS >= Date.parse(c.broken.closeAtUtc)), old = all.filter(x => x.t + CANDLE_MS <= last.asOfMs), high = l => Math.max(...l.map(x => x.high)), low = l => Math.min(...l.map(x => x.low));
      if (old.length && (high(all) >= high(old) + NEW_EXTREME || low(all) <= low(old) - NEW_EXTREME)) out.push("NEW_EXTREME");
    }
    const mark = endMark(d, {records, pack, candles});
    if (mark?.provenBy && last && mark.provenBy.t + 600000 > last.asOfMs) out.push("END_PROVEN");
  }
  return [...new Set(out)];
}

/** Is there something to read? null, or why not. While the market is open the newest candle may be 20 minutes old, counted from the open at the earliest. */
export function notReadable({bars10m, nowMs, session = globexSessionV1}) {
  const s = session(nowMs), last = finishedCandles(bars10m, nowMs).candles.at(-1);
  if (!s?.open) return "the market is closed";
  if (!last) return "there are no finished candles";
  const from = Math.max(last.t + CANDLE_MS, s.openedAtMs ?? -Infinity);
  return nowMs - from > STALE_MS ? `the newest candle closed ${Math.round((nowMs - last.t - CANDLE_MS) / 60000)} minutes ago, too old to read` : null;
}
/** Minutes until the stock market opens in New York (9:30, a weekday), when that is within 90 minutes. Else null. */
export function minutesToOpen(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const left = 570 - (Number(p.hour) * 60 + Number(p.minute));
  return ["Sat", "Sun"].includes(p.weekday) || left < 0 || left > 90 ? null : left;
}
/** Everything one read needs, and the page. {error} when the trial files or the candles cannot be used. */
export async function prepareRead(input) {
  const no = notReadable(input);
  if (no) return {error: no};
  const {bars10m, barContract, nowMs, triggers = ["TEN_MIN_CLOSE"], story = [], tv = [], zonesText = "", records = []} = input, base = trialCards(input);
  if (base.error) return base;
  if (input.tookOver?.length) base.tookOver = input.tookOver; // the wake-up check just before this read took them over
  const {document, pack, memory} = base, contract = contractAt(document.rolls, nowMs);
  if (barContract !== contract) return {error: `the candles are ${barContract ?? "an unknown contract"} and the cards are ${contract}`};
  const onCard = Object.fromEntries(INTRADAY.map(d => [d, countOnCard(document, pack.cards[d], nowMs)])), starts = INTRADAY.map(d => candleOf(onCard[d]?.points?.[0]?.at)).filter(t => t !== null), began = starts.length ? Math.min(...starts) : null; // Submicro can have started before Micro
  const switched = Math.max(-Infinity, ...document.rolls.map(r => Date.parse(r.feedSwitchUtc)).filter(t => t <= nowMs)), fromMs = Math.max(began ?? nowMs - 2 * DAY, switched);
  const {swings, forming} = findSwings({bars10m, nowMs, fromMs}), opens = new Map(bars10m.map(b => [candleStartMs(b), b.open ?? b.o ?? null]));
  const candles = finishedCandles(bars10m, nowMs).candles.filter(c => c.t >= Math.min(fromMs, nowMs - DAY)).map(c => ({...c, open: opens.get(c.t)}));
  if (!candles.length) return {error: "there are no finished candles"};
  const finished = bars10m.filter(b => candleStartMs(b) !== null && candleStartMs(b) + 600000 <= nowMs), look = {finished, contract, nowMs, lastClose: candles.at(-1).close}, standing = standingSwings(look, document.rolls);
  const near = bars10m.filter(b => candleStartMs(b) >= fromMs - DAY); // a check on a copy needs no older candles
  const trial = makeTrialCheck({document, memoryData: memory.data, bars10m: near, barContract, nowMs, zonesText});
  const list = await listCounts({document, pack, swings, candles: candles.filter(c => c.t >= fromMs), bars10m: finished, nowMs, trial});
  const allowed = allowedNow({records, pack, candles}), modes = list.modes;
  const pageCandles = candles.filter(c => c.t >= fromMs), minute = pack.cards.minute, left = minutesToOpen(nowMs);
  const haveIdeas = records.some(r => r.minuteIdeas?.length && r.cards?.minute?.countId === (minute.countId ?? null) && r.cards?.minute?.status === minute.status), broken = Boolean(minute.broken) || minute.status === "NO_COUNT";
  const minuteAsk = broken && (!haveIdeas || (left !== null && left <= 30 && !records.some(r => r.minuteIdeas?.length && r.asOfMs > nowMs - 90 * 60000)))
    ? `The Minute count is ${minute.broken ? "broken" : "missing"}${left !== null ? `, and the market opens in ${left} minutes` : ""}. Give up to 3 Minute ideas in "minuteIdeas", each with a line that proves it and one that kills it. They are suggestions; Brian picks.` : null;
  const more = {diary: input.diary ?? readDiary(input.dir), boxes: boxesDid({pack, candles}), broke: afterBreak({pack, candles, standing}), hours: hourSwings({candles: finishedCandles(bars10m, nowMs).candles.filter(c => c.t >= switched), nowMs}), over: mayBeOver({pack, swings, candles: pageCandles}), levels18: input.levels18 ?? null, minuteAsk, charts: input.charts ?? []};
  const gaps = gapsNow({dir: input.dir, bars10m: bars10m.filter(b => candleStartMs(b) >= switched), contract, rolls: document.rolls, nowMs, pack, zones: parseZones(zonesText) ?? []});
  const state = {...base, ...more, gaps, bars10m, barContract, nowMs, triggers, story, tv: tv.filter(s => Date.parse(s.receivedAtUtc) >= fromMs && Date.parse(s.receivedAtUtc) <= nowMs), zonesText, records, contract, onCard, swings, forming, candles, look, standing, trial, list, allowed, modes, candleNote: pack.candles?.note ?? null};
  return {...state, page: factsPage(state)};
}

/** One read. ask({system, text, images}) -> {text, usd, model, usage}; it may throw. Returns the record, which is saved too. Never throws for a bad answer. */
export async function readOnce({ask, images = [], pictures = [], mayAskAgain = () => true, ...input}) {
  const {dir, nowMs, triggers} = input;
  let state;
  try { state = await prepareRead(input); } catch (err) { state = {error: `the page could not be made (${String(err?.message ?? err).slice(0, 200)})`}; }
  const record = {schema: READER_VERSION, id: new Date(nowMs).toISOString(), asOf: new Date(nowMs).toISOString(), asOfMs: nowMs, triggers, shadow: true, noExecution: true, noPermissionCreated: true, usd: 0, attempts: 0, refusals: [], flags: []};
  if (state.error) return finish({...record, status: "NOT_READ", error: state.error}, dir);
  Object.assign(record, {price: state.candles.at(-1).close, contract: state.contract, listed: state.list.counts.map(({id, words, how}) => ({id, words, how})), allowed: Object.fromEntries(INTRADAY.map(d => [d, state.allowed[d].answers])), pageLength: state.page.length, pageTooLong: state.page.length > FACTS_LIMIT, cards: cardNow(state.pack)});
  if (state.tookOver?.length) record.tookOver = state.tookOver.map(({degree, words, publishFromUtc}) => ({degree, words, publishFromUtc}));
  record.gaps = gapRecord(state.gaps);
  record.boxes = state.boxes; if (state.list.historyTooShort) { record.historyTooShort = state.list.note; return finish({...record, status: "NOT_READ", error: state.list.note}, dir); }
  const system = ordersText({examples: input.examples !== false});
  let text = state.page, best = null;
  while (record.attempts < 2 && (record.attempts === 0 || mayAskAgain(record))) {
    record.attempts++;
    let reply;
    try { reply = await ask({system, text, images}); } catch (err) {
      record.usd += err?.usd ?? 0; record.error = String(err?.message ?? err).slice(0, 200);
      continue; // one failed call must not cost him the candle: he is asked again, once
    }
    record.usd = Math.round((record.usd + (reply.usd ?? 0)) * 10000) / 10000; record.model = reply.model ?? null; record.usage = reply.usage ?? null; delete record.error;
    const read = readAnswer(reply.text, {page: state.page, pictures}), plan = read.ok ? planAnswer(read.answer, state) : read, sent = plan.ok ? sendPlan(plan, state, {paths: state.paths}) : plan;
    if (sent.ok) { best = {answer: read.answer, flags: read.flags, leftOut: read.leftOut ?? [], plan, sent}; break; }
    record.refusals.push(sent.reasons); record.refusedAnswer = read.answer ?? String(reply.text ?? "").slice(0, 4000);
    text = `${state.page}\n\n== YOUR ANSWER WAS REFUSED ==\n${sent.reasons.map(r => `- ${r}`).join("\n")}\nYour answer was:\n${JSON.stringify(read.answer ?? String(reply.text ?? "").slice(0, 4000))}\nNothing changed on the cards. This is your second and last try. KEEP or DONT_KNOW is fine when it is on your list of possible answers.`;
  }
  if (!best) {
    const why = record.refusals.length ? "his answers were refused, so the old count stays" : "the model did not answer, so the old count stays";
    return finish({...record, status: record.refusals.length ? "REFUSED" : "FAILED", note: why, hisCards: hisCards({pack: state.pack, marks: marksOf(state)})}, dir);
  }
  const {answer, plan, sent, flags} = best, minute = state.minuteAsk ? checkMinuteIdeas(answer.minuteIdeas, state) : {good: [], left: []}, changed = Boolean(plan.submission);
  Object.assign(record, {status: changed ? "ACCEPTED" : "KEPT", answer, flags, ends: {...keptMarks(state, sent.pack), ...plan.ends}, others: plan.others, done: plan.done, submitted: plan.submission, revision: sent.revision ?? null, cards: cardNow(sent.pack), ...(sent.endNotOnCard ? {endNotOnCard: sent.endNotOnCard} : {})});
  Object.assign(record, {whyWrong: answer.whyWrong, startOver: answer.startOver, disagree: answer.disagree || null, minuteIdeas: minute.good});
  if (best.leftOut.length || minute.left.length) record.minuteLeftOut = [...best.leftOut, ...minute.left];
  if (!changed && !record.others.length) record.others = carried(state, sent.pack);
  record.hisCards = hisCards({pack: sent.pack, noCount: plan.noCount, done: plan.done, answer, marks: marksOf({...state, pack: sent.pack, records: [...state.records, record]})});
  return finish(record, dir);
}
const marksOf = ({records, pack, candles}) => Object.fromEntries(INTRADAY.map(d => [d, endMark(d, {records, pack, candles})]).filter(([, m]) => m));
/** An end mark that still stands is carried into the new record, with the moment it was written, so a later KEEP does not lose it. */
function keptMarks({allowed}, pack) {
  return Object.fromEntries(INTRADAY.flatMap(d => { const m = allowed[d].mark; return m && !m.passed && pack.cards[d].wave === m.wave ? [[d, {wave: m.wave, price: m.price, at: m.at, prove: m.prove, writtenMs: m.writtenMs}]] : []; }));
}
const carried = ({allowed}) => allowed.others.filter(o => o.state !== "DEAD").map(({name, change, prove, kill, listId, writtenMs}) => ({name, change, prove, kill, ...(listId ? {listId} : {}), writtenMs}));
function finish(record, dir) {
  try { saveRecord(dir, record); } catch (err) { record.notSaved = String(err?.code ?? err?.message ?? err); }
  return record;
}
