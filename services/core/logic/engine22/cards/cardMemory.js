// Engine 22 wave cards: what must outlive a restart. Breaks, green boxes, the furthest price of a wave, proven / dead ideas.
// What a break belongs to, and that it stays, is breakRecord.js. What is kept is a fact: a close and its time. Nothing here ever deletes a break.
//
// Where: ENGINE22_CARD_STATE_PATH, else DEFAULT_PATH when that disk is mounted, else this process only.
// - Restart: the file is read again.
// - Full disk or failed write: the data goes to a spare file in the system temp folder (each snapshot is its own process, so keeping it in
//   the process alone would lose it), the real write is tried again on the next run, and status says NOT_SAVED. A deploy loses the spare.
// - Main file gone or corrupt: the .bak copy is used.
// - Both gone: status NEW. Fine once, when the counts are started (startCounts.js). With saved counts there it means LOST: a problem on every card.
// - Both unreadable: status UNREADABLE, the files are left as they are, and the builder shows a problem on every card (it cannot know what
//   was broken).
// Two processes writing at once: one waits for the other (fileLock.js), then joins its own with what is on disk. Entries are only ever added, first
// one kept. When the wait is too long the data goes to the spare file, like any write that failed.
// Never throws.
import {createHash} from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {joinSeen} from "./coverage.js";
import {withFileLock} from "./fileLock.js";
import {waveInContract} from "./waveProgress.js";

export const MEMORY_SCHEMA = "engine22.waveCardMemory.v1";
export const DEFAULT_DIR = "/var/data/replay";
export const DEFAULT_PATH = `${DEFAULT_DIR}/engine22-wave-card-memory.json`;
const LOCK_WAIT_MS = 3000; // a write takes milliseconds
const inProcess = new Map(); // path -> data; survives a failed write, not a restart
const empty = () => ({schema: MEMORY_SCHEMA, countRevision: 0, breaks: {}, waves: {}, ideas: {}});
export const spareFile = file => path.join(os.tmpdir(), `spare-${createHash("sha256").update(path.resolve(file)).digest("hex").slice(0, 16)}-wave-card-memory.json`);
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const valid = d => isObj(d) && d.schema === MEMORY_SCHEMA && ["breaks", "waves", "ideas"].every(k => isObj(d[k]) && Object.values(d[k]).every(isObj));

export function defaultMemoryPath(env = process.env, exists = fs.existsSync) {
  if (typeof env?.ENGINE22_CARD_STATE_PATH === "string" && env.ENGINE22_CARD_STATE_PATH.trim()) return env.ENGINE22_CARD_STATE_PATH.trim();
  return exists(DEFAULT_DIR) ? DEFAULT_PATH : null;
}
const earlier = (a, b) => (!a ? b : !b ? a : (a.closeAtUtc ?? a.atUtc) <= (b.closeAtUtc ?? b.atUtc) ? a : b);
const furthestClose = (x, y, sign) => (!x ? y ?? null : !y || sign * (x.close - y.close) >= 0 ? x : y);
const lastLook = w => w.seen?.at(-1)?.[1] ?? 0;
/** Two records of one wave, both in the contract of the later one: prices from before and after a contract change must never be compared as
 *  they are. Without the contract list the later record stands, and only the fact that a box was touched is taken from the other. */
function sameContract(a, b, rolls) {
  if (a.contract === b.contract) return [a, b];
  const [older, newer] = lastLook(a) <= lastLook(b) ? [a, b] : [b, a];
  if (rolls) return [waveInContract(older, newer.contract, rolls), newer];
  return [newer, {...newer, ...(older.room ? {room: older.room} : {}), touches: Object.fromEntries(Object.entries(older.touches ?? {}).map(([k, v]) => [k, {...v, price: null}]))}];
}
/** What was allowed past the start of one wave, from two records, the earlier first (waveProgress.js). */
function mergeRoom(rooms) {
  const accepted = rooms.map(r => r.acceptedMs).filter(Number.isFinite), [doubt] = rooms.map(r => r.doubt).filter(Boolean).sort((p, q) => q.forMs - p.forMs || p.sinceMs - q.sinceMs), {doubt: _d, acceptedMs: _a, ...first} = rooms[0];
  return {...first, ...(rooms.some(r => r.own) ? {own: true} : {}), lastMs: Math.max(...rooms.map(r => r.lastMs)), ...(doubt ? {doubt} : {}), ...(accepted.length ? {acceptedMs: Math.max(...accepted)} : {})};
}
function mergeWave(x, y, rolls) {
  if (!x) return y;
  if (!y) return x;
  const [a, b] = sameContract(x, y, rolls);
  const touches = {...a.touches};
  for (const [k, v] of Object.entries(b.touches ?? {})) touches[k] = earlier(touches[k], v);
  const further = !a.furthest ? b.furthest : !b.furthest ? a.furthest : (a.up ? a.furthest.price >= b.furthest.price : a.furthest.price <= b.furthest.price) ? a.furthest : b.furthest;
  const rooms = [a.room, b.room].filter(Boolean).sort((p, q) => p.first.startMs - q.first.startMs), room = rooms.length ? {room: mergeRoom(rooms)} : {};
  return {...a, ...room, touches, furthest: further ?? null, wickOnly: {...a.wickOnly, ...b.wickOnly}, wicks: {...b.wicks, ...a.wicks},
    closes: {highest: furthestClose(a.closes?.highest, b.closes?.highest, 1), lowest: furthestClose(a.closes?.lowest, b.closes?.lowest, -1)}, seen: joinSeen([...(a.seen ?? []), ...(b.seen ?? [])])};
}
export function mergeMemory(a, b, rolls = null) {
  const out = empty();
  out.countRevision = Math.max(a.countRevision ?? 0, b.countRevision ?? 0); // newest saved count list ever seen (countStore.js)
  for (const k of new Set([...Object.keys(a.breaks), ...Object.keys(b.breaks)])) out.breaks[k] = earlier(a.breaks[k], b.breaks[k]);
  for (const k of new Set([...Object.keys(a.waves), ...Object.keys(b.waves)])) out.waves[k] = mergeWave(a.waves[k], b.waves[k], rolls);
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
  if (main.state === "MISSING" && bak.state === "MISSING") return {status: "SAVED", isNew: true, data: empty(), note: "there is no memory file"};
  return {status: "UNREADABLE", data: empty(), note: `memory file: ${main.error ?? "missing"}; backup: ${bak.error ?? "missing"}`};
}
/** All or nothing: write a temp file, flush it, read it back, then rename it over the target. A reader sees the old file or the new one. */
export function writeWhole(io, target, out) {
  io.mkdirSync(path.dirname(target), {recursive: true});
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    const fd = io.openSync(tmp, "w");
    try { io.writeSync(fd, out); io.fsyncSync(fd); } finally { io.closeSync(fd); }
    if (io.readFileSync(tmp, "utf8") !== out) throw new Error("the write came back short");
    io.renameSync(tmp, target);
  } catch (err) { try { io.unlinkSync(tmp); } catch { /* nothing to clean */ } throw err; }
}
/** Opens the memory for a live run. `path` null = process only. Replay callers use replayMemory(). The caller sets `rolls` (the contract
 *  changes of the count file) before save(), so records from before and after a contract change can be merged. */
export function openMemory({file = null, io = fs} = {}) {
  if (!file) {
    const data = inProcess.get("(process)") ?? empty();
    inProcess.set("(process)", data);
    return {status: "PROCESS_ONLY", note: "no disk for the memory: a restart forgets breaks", data, save: () => ({saved: false})};
  }
  const disk = readDisk(io, file);
  if (disk.status === "UNREADABLE") return {...disk, save: () => ({saved: false})};
  const spare = readOne(io, spareFile(file)), held = [inProcess.get(file), spare.state === "OK" ? spare.data : null].filter(Boolean);
  const isNew = disk.isNew && !held.length, mem = {status: isNew ? "NEW" : "SAVED", note: disk.note, data: held.reduce((x, y) => mergeMemory(x, y), disk.data)};
  const settled = () => { inProcess.delete(file); if (spare.state !== "MISSING") try { io.unlinkSync(spareFile(file)); } catch { /* read again next run; merging it twice is harmless */ } };
  // Read, join and write as one step, or a break another process wrote in between would be lost.
  const mergeAndWrite = () => {
    const now = readDisk(io, file);
    if (now.status === "UNREADABLE") throw new Error(now.note);
    const data = mergeMemory(now.data, mem.data, mem.rolls), out = JSON.stringify(data);
    if (now.status === "SAVED" && !now.note && out === JSON.stringify(mergeMemory(now.data, now.data, mem.rolls))) { settled(); mem.status = "SAVED"; return {saved: true, changed: false}; }
    if (now.mainBad) { try { io.renameSync(file, `${file}.corrupt`); } catch { /* kept in place; the rename below replaces it */ } }
    writeWhole(io, file, out);
    writeWhole(io, `${file}.bak`, out);
    settled();
    Object.assign(mem, {data, status: "SAVED", note: isNew ? null : mem.note});
    return {saved: true, changed: true};
  };
  mem.save = () => {
    inProcess.set(file, mem.data);
    try {
      io.mkdirSync(path.dirname(file), {recursive: true});
      const {done, value, busy, error} = withFileLock(io, file, mergeAndWrite, {waitMs: LOCK_WAIT_MS});
      if (!done) throw busy ? new Error("another writer holds it") : error;
      return value;
    } catch (err) {
      mem.status = "NOT_SAVED";
      mem.note = `the memory could not be saved (${err?.code ?? err?.message ?? err}); kept in a spare file and tried again next run`;
      let spareSaved = true;
      try { writeWhole(io, spareFile(file), JSON.stringify(mem.data)); } catch { spareSaved = false; mem.note = `the memory could not be saved (${err?.code ?? err?.message ?? err}), and neither could the spare: only this process has it`; }
      return {saved: false, spareSaved};
    }
  };
  return mem;
}
/** For looking at a past moment: empty, never read from or written to disk. */
export const replayMemory = () => ({status: "REPLAY", note: null, data: empty(), save: () => ({saved: false})});
export const forgetProcessMemory = () => inProcess.clear(); // tests: act like a restart
