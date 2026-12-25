// Engine 22 Wave Reader V2 (group 2, the AI bot): every setting and every guide number, in one place.
// OFF unless ENGINE22_WAVE_READER_V2 is "on". It counts Submicro and Micro on its own trial files. It never touches the live cards, the live
// counts, a trade or a permission. Model, effort, daily limits and off-hours pace are the old reader's own settings (waveReader/switches.js).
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

/** Where waves often end. Guides only: they put the likelier counts higher on his list and are words in his rulebook. They never refuse a count.
 *  best = [from, to], least = at least this much. */
export const GUIDES = Object.freeze({
  "2": {best: [0.5, 0.618], least: 0.382}, "3": {best: [1.618, 2], least: 1}, "4": {best: [0.236, 0.382]},
  ZIGZAG_B: {best: [0.5, 0.618]}, ZIGZAG_C: {best: [1, 1.236]}, FLAT_B: {least: FLAT_B_LEAST, best: [FLAT_B_LEAST, FLAT_B_LIMIT]}, REGULAR_FLAT_B: {best: [FLAT_B_LEAST, 1]}, REGULAR_FLAT_C: {best: [1, 1.236]},
  EXPANDING_FLAT_B: {best: [1.236, FLAT_B_LIMIT]}, EXPANDING_FLAT_C: {best: [1.618, 1.618]}, X: {best: [0.5, 0.618]}, Y: {best: [1, 1.236]}, TRIANGLE_LEG: {best: [0.618, 0.618]},
});

export const LIST_MOST = 10;        // counts on his list
export const OTHERS_KEPT = 4;       // places kept on the list for counts he can only write down as other ideas
export const SAME_SUBMICRO_MOST = 2; // readings of Micro around one and the same Submicro count
export const NEAR_MISS_MOST = 8;    // refused counts shown with the reason
export const CHECK_MOST = 48;       // counts sent through the Card Builder's full check in one read
export const CANDLES_SHOWN = 36;    // six hours
export const ZONES_WITHIN = 120;    // points from price
export const TV_SIGNALS_SHOWN = 10;
export const FACTS_LIMIT = 60000;   // characters. Nothing is ever cut: a longer page is sent whole and marked (tests fail on it)
export const ORDERS_LIMIT = 24000;
