// Engine 22 Wave Reader V2: read a past day again. Same code as live. At every step he gets only the candles that had finished and only the counts
// Brian had entered by then, so nothing peeks. The model is handed in: a stub in tests, a real one when somebody decides to pay for it.
// Everything goes into the folder that is given. It refuses the folder of the live trial.
import path from "node:path";
import {CANDLE_MS, candleStartMs, finishedCandles, SETTLE_MS} from "../cards/candles.js";
import {contractAt} from "../cards/priceFrame.js";
import {updateDiary} from "./diary.js";
import {readRecords, readOnce, trialCards, wakeReasons} from "./readOnce.js";
import {readerV2Dir} from "./settings.js";

/** {records, summary}. counts = a count file (its later counts are hidden until their time). fromMs to toMs, one read every `everyMin` minutes, and
 *  always one when something happens on his cards. The worked examples are left out of the rulebook unless examples is true: they hold real past days. extras(nowMs) may give {story, tv, images, pictures} of that moment. */
export async function replayDay({bars10m, counts, fromMs, toMs, everyMin = 10, dir, ask, zonesText = "", examples = false, extras = () => ({})}) {
  if (!dir || path.resolve(dir) === path.resolve(readerV2Dir())) throw new Error("a replay needs a folder of its own");
  const records = [];
  for (let close = Math.ceil(fromMs / CANDLE_MS) * CANDLE_MS; close <= toMs; close += CANDLE_MS) {
    const nowMs = close + SETTLE_MS + 1000, bars = bars10m.filter(b => candleStartMs(b) + CANDLE_MS <= nowMs);
    if (!bars.some(b => candleStartMs(b) + CANDLE_MS === close)) continue; // the market was closed
    const live = {...counts, counts: counts.counts.filter(c => Date.parse(c.publishFromUtc) <= nowMs), ideas: []}, barContract = contractAt(counts.rolls, nowMs), look = {dir, live, bars10m: bars, barContract, nowMs, zonesText};
    const cards = trialCards(look);
    if (cards.error) throw new Error(cards.error);
    const before = readRecords(dir, nowMs), woke = wakeReasons({pack: cards.pack, records: before, tookOver: cards.tookOver, candles: finishedCandles(bars, nowMs).candles});
    if (!woke.length && Math.round(close / 60000) % everyMin !== 0) continue;
    records.push(await readOnce({...look, ...extras(nowMs), records: before, triggers: woke.length ? woke : ["TEN_MIN_CLOSE"], ask, tookOver: cards.tookOver, examples, diary: updateDiary({dir, records: before, candles: finishedCandles(bars, nowMs).candles, contract: barContract})}));
  }
  const count = k => records.filter(r => r.status === k).length;
  return {records, summary: {reads: records.length, accepted: count("ACCEPTED"), kept: count("KEPT"), refused: count("REFUSED"), failed: count("FAILED") + count("NOT_READ"), secondTries: records.filter(r => r.attempts > 1).length, usd: Math.round(records.reduce((n, r) => n + r.usd, 0) * 100) / 100}};
}
