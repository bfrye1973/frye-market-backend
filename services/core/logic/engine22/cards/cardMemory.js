// Engine 22 wave cards: what must outlive a restart. Breaks, green boxes, the furthest price of a wave, proven / dead ideas.
// A break is keyed by the count's own content (countKey in buildWaveCards.js), never by its id or publish time, so publishing the same
// count again cannot clear it. Nothing here ever deletes a break.
//
// Where: ENGINE22_CARD_STATE_PATH, else DEFAULT_PATH when that disk is mounted, else this process only.
// Restart: the file is read again.            Full disk / failed write: the data stays in this process, the write is retried on the next
// run, and status says NOT_SAVED.             Main file gone or corrupt: the .bak copy is used. Both unreadable: status UNREADABLE, the
// files are left as they are, and the builder shows a problem on every card (it cannot know what was broken).
// Two processes writing at once: every save merges with what is on disk; entries are only ever added, first one kept.
// Never throws.
import fs from "node:fs";
import path from "node:path";

export const MEMORY_SCHEMA = "engine22.waveCardMemory.v1";
export const DEFAULT_DIR = "/var/data/replay";
export const DEFAULT_PATH = `${DEFAULT_DIR}/engine22-wave-card-memory.json`;
const inProcess = new Map(); // path -> data; survives a failed write, not a restart
const empty = () => ({schema: MEMORY_SCHEMA, breaks: {}, waves: {}, ideas: {}});
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const valid = d => isObj(d) && d.schema === MEMORY_SCHEMA && ["breaks", "waves", "ideas"].every(k => isObj(d[k]) && Object.values(d[k]).every(isObj));

export function defaultMemoryPath(env = process.env, exists = fs.existsSync) {
  if (typeof env?.ENGINE22_CARD_STATE_PATH === "string" && env.ENGINE22_CARD_STATE_PATH.trim()) return env.ENGINE22_CARD_STATE_PATH.trim();
  return exists(DEFAULT_DIR) ? DEFAULT_PATH : null;
}
const earlier = (a, b) => (!a ? b : !b ? a : (a.closeAtUtc ?? a.atUtc) <= (b.closeAtUtc ?? b.atUtc) ? a : b);
function mergeWave(a, b) {
  if (!a) return b;
  if (!b) return a;
  const touches = {...a.touches};
  for (const [k, v] of Object.entries(b.touches ?? {})) touches[k] = earlier(touches[k], v);
  const further = !a.furthest ? b.furthest : !b.furthest ? a.furthest : (a.up ? a.furthest.price >= b.furthest.price : a.furthest.price <= b.furthest.price) ? a.furthest : b.furthest;
  return {...a, touches, furthest: further ?? null, wholeWave: a.wholeWave === true || b.wholeWave === true, wickOnly: {...a.wickOnly, ...b.wickOnly}, wicks: {...b.wicks, ...a.wicks},
    checkedFromUtc: [a.checkedFromUtc, b.checkedFromUtc].filter(Boolean).sort()[0] ?? null, checkedToUtc: [a.checkedToUtc, b.checkedToUtc].filter(Boolean).sort().at(-1) ?? null};
}
export function mergeMemory(a, b) {
  const out = empty();
  for (const k of new Set([...Object.keys(a.breaks), ...Object.keys(b.breaks)])) out.breaks[k] = earlier(a.breaks[k], b.breaks[k]);
  for (const k of new Set([...Object.keys(a.waves), ...Object.keys(b.waves)])) out.waves[k] = mergeWave(a.waves[k], b.waves[k]);
  for (const k of new Set([...Object.keys(a.ideas), ...Object.keys(b.ideas)])) out.ideas[k] = earlier(a.ideas[k], b.ideas[k]);
  return out;
}
function readOne(io, file) {
  let raw;
  try { raw = io.readFileSync(file, "utf8"); } catch (err) { return {state: err?.code === "ENOENT" ? "MISSING" : "BAD", error: String(err?.code ?? err)}; }
  try { const d = JSON.parse(raw); return valid(d) ? {state: "OK", data: d} : {state: "BAD", error: "wrong shape"}; } catch { return {state: "BAD", error: "not readable as JSON"}; }
}
function readDisk(io, file) {
  const main = readOne(io, file);
  if (main.state === "OK") return {status: "SAVED", data: main.data, note: null};
  const bak = readOne(io, `${file}.bak`);
  if (bak.state === "OK") return {status: "SAVED", data: bak.data, note: `main file ${main.state === "MISSING" ? "missing" : "corrupt"}, backup copy used`, mainBad: main.state === "BAD"};
  if (main.state === "MISSING" && bak.state === "MISSING") return {status: "SAVED", data: empty(), note: "no memory file yet: started empty"};
  return {status: "UNREADABLE", data: empty(), note: `memory file: ${main.error ?? "missing"}; backup: ${bak.error ?? "missing"}`};
}
/** Opens the memory for a live run. `path` null = process only. Replay callers use replayMemory(). */
export function openMemory({file = null, io = fs} = {}) {
  if (!file) {
    const data = inProcess.get("(process)") ?? empty();
    inProcess.set("(process)", data);
    return {status: "PROCESS_ONLY", note: "no disk for the memory: a restart forgets breaks", data, save: () => ({saved: false})};
  }
  const disk = readDisk(io, file);
  if (disk.status === "UNREADABLE") return {...disk, save: () => ({saved: false})};
  const mem = {status: "SAVED", note: disk.note, data: inProcess.has(file) ? mergeMemory(disk.data, inProcess.get(file)) : disk.data};
  mem.save = () => {
    inProcess.set(file, mem.data);
    try {
      const now = readDisk(io, file);
      if (now.status === "UNREADABLE") throw new Error(now.note);
      const data = mergeMemory(now.data, mem.data), out = JSON.stringify(data);
      if (now.status === "SAVED" && !now.note && out === JSON.stringify(mergeMemory(now.data, now.data))) { inProcess.delete(file); return {saved: true, changed: false}; }
      io.mkdirSync(path.dirname(file), {recursive: true});
      const write = target => {
        const tmp = `${target}.${process.pid}.tmp`;
        try {
          const fd = io.openSync(tmp, "w");
          try { io.writeSync(fd, out); io.fsyncSync(fd); } finally { io.closeSync(fd); }
          if (io.readFileSync(tmp, "utf8") !== out) throw new Error("the write came back short");
          io.renameSync(tmp, target);
        } catch (err) { try { io.unlinkSync(tmp); } catch { /* nothing to clean */ } throw err; }
      };
      if (now.mainBad) { try { io.renameSync(file, `${file}.corrupt`); } catch { /* kept in place; the rename below replaces it */ } }
      write(file);
      write(`${file}.bak`);
      inProcess.delete(file);
      mem.data = data;
      return {saved: true, changed: true};
    } catch (err) {
      mem.status = "NOT_SAVED";
      mem.note = `the memory could not be saved (${err?.code ?? err?.message ?? err}); kept in this process and tried again next run`;
      return {saved: false};
    }
  };
  return mem;
}
/** For looking at a past moment: empty, never read from or written to disk. */
export const replayMemory = () => ({status: "REPLAY", note: null, data: empty(), save: () => ({saved: false})});
export const forgetProcessMemory = () => inProcess.clear(); // tests: act like a restart
