// Engine 22 Wave Reader V2: ask the Card Builder "would you take this count?" without saving anything. The question goes through its real door
// (cards/submitCount.js) on a copy of the files that lives in memory only, so the answer is the one the count would really get.
import {submitCount} from "../cards/submitCount.js";
import {ZONE_FILE} from "../cards/zones.js";

/** A tiny disk in memory: just the calls the Card Builder's stores make. */
export function memoryDisk(files) {
  const disk = new Map(Object.entries(files)), open = new Map();
  let next = 3;
  const gone = (file, code = "ENOENT") => Object.assign(new Error(`${code}: ${file}`), {code});
  const need = file => { if (!disk.has(file)) throw gone(file); return disk.get(file); };
  return {
    readFileSync: need, mkdirSync() {}, fsyncSync() {}, existsSync: f => disk.has(f), statSync: f => { need(f); return {mtimeMs: Date.now()}; },
    openSync(file, flag) { if (flag === "wx" && disk.has(file)) throw gone(file, "EEXIST"); disk.set(file, ""); open.set(++next, file); return next; },
    writeSync(fd, text) { const f = open.get(fd); disk.set(f, disk.get(f) + text); return text.length; }, closeSync(fd) { open.delete(fd); },
    renameSync(from, to) { disk.set(to, need(from)); disk.delete(from); }, unlinkSync(file) { need(file); disk.delete(file); },
  };
}
const STORE = "/trial/counts.json", MEMORY = "/trial/memory.json";

/** (submission, {open}) => submitCount's own answer. open = the cards named here are emptied on the copy first: is it a good count at all, apart
 *  from the question whether the count that is on the card may be changed now? */
export function makeTrialCheck({document, memoryData, bars10m, barContract, nowMs, zonesText = ""}) {
  const blank = degree => ({id: `${degree}-trial-open`, degree, blank: true, madeBy: "owner", words: "trial copy only", publishFromUtc: new Date(nowMs - 1).toISOString()});
  const files = {[MEMORY]: JSON.stringify(memoryData), [ZONE_FILE]: zonesText};
  return (submission, {open = []} = {}) => submitCount({bars10m, barContract, nowMs, storePath: STORE, memoryPath: MEMORY,
    submission: {...submission, replaces: {...submission.replaces, ...Object.fromEntries(open.map(d => [d, blank(d).id]))}},
    io: memoryDisk({...files, [STORE]: JSON.stringify({...document, counts: [...document.counts, ...open.map(blank)]})})});
}
