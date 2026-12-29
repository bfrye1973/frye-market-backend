// Engine 22 Wave Reader V2 (group 2, the AI bot): every setting and every guide number, in one place.
// OFF unless ENGINE22_WAVE_READER_V2 is "on". It counts Submicro and Micro on its own trial files. It never touches a trade or a
// permission. His counts reach the live cards only with ENGINE22_BOT_CARDS_LIVE "on" (cards/liveCards.js), which reads them there. Model, effort, daily limits and off-hours pace are the old reader's own settings (waveReader/switches.js).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {SWING} from "../cards/proofLines.js";
import {FLAT_B_LEAST} from "../cards/shapeRules.js";
import {FLAT_B_LIMIT} from "../cards/waveRules.js";

export const V2_SWITCH = "ENGINE22_WAVE_READER_V2";
export const READER_VERSION = "engine22.waveReaderV2.1";
export const readerV2On = (env = process.env) => String(env?.[V2_SWITCH] ?? "").trim().toLowerCase() === "on";

/** Its own folder: the trial counts, the trial memory of broken counts, and one record file a day. Never the live ones. */
export function readerV2Dir(env = process.env, exists = fs.existsSync) {
  const given = String(env?.ENGINE22_WAVE_READER_V2_DIR ?? "").trim();
  return given || path.join(exists("/var/data/replay") ? "/var/data/replay" : os.tmpdir(), "engine22", "wave-reader-v2");
}
export const trialPaths = dir => ({storePath: path.join(dir, "trial-counts.json"), memoryPath: path.join(dir, "trial-memory.json")});

/** The one swing finder's setting. It is the Card Builder's own (its proof lines are tested with it), so a swing on his page is a swing there. */
export const SWING_RULE = SWING;

/** Only to look INSIDE a finished Micro wave when it holds no swing of the normal size: smaller turns. His page says so when a count leans on them. */
export const FINE_RULE = Object.freeze({type: "BARS", left: 1, right: 1, minSwingPts: 4});

/** Where waves often end. Guides only: they put the likelier counts higher on his list and are words in his rulebook. They never refuse a count.
 *  best = [from, to], least = at least this much. */
export const GUIDES = Object.freeze({
  "2": {best: [0.5, 0.618], least: 0.382}, "3": {best: [1.618, 2], least: 1}, "4": {best: [0.236, 0.382]},
  ZIGZAG_B: {best: [0.5, 0.618]}, ZIGZAG_C: {best: [1, 1.236]}, FLAT_B: {least: FLAT_B_LEAST, best: [FLAT_B_LEAST, FLAT_B_LIMIT]}, REGULAR_FLAT_B: {best: [FLAT_B_LEAST, 1]}, REGULAR_FLAT_C: {best: [1, 1.236]},
  EXPANDING_FLAT_B: {best: [1.236, FLAT_B_LIMIT]}, EXPANDING_FLAT_C: {best: [1.618, 1.618]}, X: {best: [0.5, 0.618]}, Y: {best: [1, 1.236]}, TRIANGLE_LEG: {best: [0.618, 0.618]},
});

export const LIST_MS = 5000;        // no longer than this on the checks: other engines share the server
export const LIST_MOST = 10;        // counts on his list
export const OTHERS_KEPT = 4;       // places kept on the list for counts he can only write down as other ideas
export const SAME_SUBMICRO_MOST = 2; // readings of Micro around one and the same Submicro count
export const FINE_MOST = 26;         // more small turns than this between two swings: not looked at
export const NEW_STARTS = 5;         // places a new count may start when the card gives none
export const NEW_MICRO_MOST = 16;    // new Micro counts with waves finished already, closest to the usual sizes
export const NEAR_MISS_MOST = 8;    // refused counts shown with the reason
export const SAME_MICRO_MOST = 2;    // counts on the list around one and the same new Micro
export const SAME_MICRO_TRIES = 5;   // and tries spent on it
export const CHECK_MOST = 60;       // counts sent through the Card Builder's full check in one read
export const CANDLES_SHOWN = 36;    // six hours
export const ZONES_WITHIN = 120;    // points from price
export const TV_SIGNALS_SHOWN = 10;
export const FACTS_LIMIT = 60000;   // characters. Nothing is ever cut: a longer page is sent whole and marked (tests fail on it)
export const ORDERS_LIMIT = 45000;
export const STALE_MS = 20 * 60000;  // older than this while the market is open: no read, no cost
export const NEW_EXTREME = 10;       // points past the high or low since a break: he looks again
export const MINUTE_IDEAS_MOST = 3;
export const LEVELS_SHOWN = 16;      // Engine 18 levels, nearest first
export const GAP_LEAST = 1;          // points: a smaller fair value gap is not shown (the same as on Brian's chart)
export const GAP_STRONG_ATR = 1;     // the middle candle's body against the usual candle size (14 candles); less = his page calls the gap weak
export const GAPS_SHOWN_4H = 8;      // above price, and below price, nearest first
export const GAPS_SHOWN_30M = 2;

/** Why a count was wrong. He picks one when a count broke; the diary adds them up. */
export const WHY_WRONG = Object.freeze({
  SMALL_END_TAKEN_FOR_BIG: "a small wave ended and I called the bigger one done", FIRST_BOUNCE_AS_WAVE_1: "I took the first bounce for a new wave 1", WRONG_TYPE: "right points, wrong type of correction",
  STARTED_AT_WRONG_POINT: "I started the count at the wrong high or low", BIGGER_WAVE_IGNORED: "the bigger wave said something else", STRETCHED_WAVE_MISSED: "a stretched wave was not finished", RULE_BENT: "I bent a rule to keep the count", OTHER: "something else",
});
/** Every type of chapter 3 he goes through when he starts over. */
export const START_OVER_TYPES = Object.freeze(["ZIGZAG", "REGULAR_FLAT", "EXPANDING_FLAT", "RUNNING_FLAT", "SHRINKING_TRIANGLE", "BARRIER_TRIANGLE", "RUNNING_TRIANGLE", "WIDENING_TRIANGLE", "W-X-Y", "W-X-Y-X-Z"]);
