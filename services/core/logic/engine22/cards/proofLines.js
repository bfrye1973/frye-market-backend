// Engine 22 wave cards: rule 22. The lines of an idea (proven if, dead if) must sit on the wick high or low of a real finished swing.
// The swing test is the wave scanner's own (scanner/pivots.js), on finished 10-minute candles. A swing high is a candle whose high is
//   - above the highs of the 3 candles before it,
//   - not below the high of the candle after it, and that candle has finished,
//   - at least 10 points above the swing low before it.
// A swing low is the same upside down. The swing still counts while no finished candle has closed past it. "Closes above" needs a swing high,
// "closes below" a swing low.
import {findWickPivots} from "../scanner/pivots.js";
import {CANDLE_MS, candleStartMs} from "./candles.js";
import {closedPast} from "./lines.js";
import {convertPrice, knownContract} from "./priceFrame.js";
import {money} from "./waveNames.js";

export const SWING = Object.freeze({type: "BARS", left: 3, right: 1, minSwingPts: 10});

/** The swing highs and lows no finished candle has closed past since. Only candles printed in today's contract. */
export function standingSwings({finished, contract, nowMs}, rolls) {
  const from = Math.max(-Infinity, ...rolls.map(r => Date.parse(r.feedSwitchUtc)).filter(t => t <= nowMs));
  const bars = finished.map(b => ({t: candleStartMs(b) / 1000, o: b.open ?? b.close, h: b.high, l: b.low, c: b.close})).filter(b => b.t * 1000 >= from);
  return findWickPivots({bars, evaluationTimeMs: nowMs, barSeconds: CANDLE_MS / 1000, rule: SWING}).pivots
    .map(p => ({side: p.type === "HIGH" ? "ABOVE" : "BELOW", price: p.price, t: p.t}))
    .filter(p => !bars.some(b => b.t > p.t && closedPast(b.c, p)));
}
/** The two lines of one idea against price. bad = it cannot be used; notSwing = rule 22, a refusal for the bot and a remark for Brian. */
export function lineFindings(idea, look, rolls) {
  const bad = [], notSwing = [], {contract, lastClose} = look;
  let swings = null;
  for (const [k, name] of [["prove", "proven-if"], ["kill", "dead-if"]]) {
    const l = idea[k];
    if (!l || !["ABOVE", "BELOW"].includes(l.side) || typeof l.price !== "number" || !Number.isInteger(l.price * 4)) { bad.push(`it has no usable ${k} line (price, contract, ABOVE or BELOW)`); continue; }
    if (!knownContract(l.contract, rolls)) { bad.push(`its ${k} line names the contract ${l.contract ?? "(none)"}, which is not on file; the cards are ${contract}`); continue; }
    const price = convertPrice(l.price, l.contract, contract, rolls), side = l.side.toLowerCase();
    if (lastClose !== null && closedPast(lastClose, {side: l.side, price})) { bad.push(`the last candle already closed ${money(lastClose)} ${side} its ${k} line ${money(price)}`); continue; }
    swings ??= standingSwings(look, rolls);
    if (!swings.some(s => s.side === l.side && s.price === price)) notSwing.push(`its ${name} line ${money(price)} is not the ${l.side === "ABOVE" ? "high" : "low"} of a finished swing that price has not closed past`);
  }
  return {bad, notSwing};
}
