// NEW Engine 3 ("next") — the day log on the server disk (never the repo). One line per change: a GO starts, a GO ends,
// entry timing met, an Engine 22 alert or the negotiation (chop) alert appears or goes away. Used by the daily review (what it said and when) and by the
// wake watcher (an Engine 22 alert wakes the Chart Reader and the Engine 22 Zone Learner).
// Written by the strategy snapshot each cycle, only when something changed (the snapshot keeps no memory between runs,
// so the last line of today's file is the memory). Never throws into the caller.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PERSISTENT = "/var/data/replay";
export const azDate = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 10);

export function nextLogDir(env = process.env) {
  const explicit = String(env.ENGINE3_NEXT_LOG_DIR || "").trim();
  if (explicit) return explicit;
  return path.join(fs.existsSync(PERSISTENT) ? PERSISTENT : os.tmpdir(), "engine3", "next");
}

/** The compact state that is compared between cycles. */
export function stateKey(record) {
  const go = record?.go;
  const a = record?.alerts?.engine22;
  return {
    zone: record?.zone ? `${record.zone.low}-${record.zone.high}` : null,
    go: go ? `${go.side}:${go.signal}:${go.startMs}` : null,
    entryOk: record?.entryOk === "yes" && Boolean(go), // the full entry answer (audit F19)
    alert: a?.active ? `${a.price}` : null,
    negotiation: record?.alerts?.negotiation?.active === true,
  };
}

export function readLastState(dir, ms) {
  try {
    const f = path.join(dir, `${azDate(ms)}.jsonl`);
    if (!fs.existsSync(f)) return null;
    const lines = fs.readFileSync(f, "utf8").trim().split("\n");
    for (let i = lines.length - 1; i >= 0; i--) { const x = JSON.parse(lines[i]); if (x?.key) return x.key; }
    return null;
  } catch { return null; }
}

export function readDay(dir, date) {
  try {
    const f = path.join(dir, `${date}.jsonl`);
    if (!fs.existsSync(f)) return [];
    return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

/** Events between the last logged state and this record. */
export function eventsOf(prev, key, record) {
  const ev = [];
  const go = record?.go, last = record?.lastGo;
  if (prev?.go && prev.go !== key.go && last && `${last.side}:${last.signal}:${last.startMs}` === prev.go)
    ev.push({ type: "GO_END", side: last.side, signal: last.signal, startMs: last.startMs, endMs: last.endMs, endReason: last.endReason });
  else if (prev?.go && prev.go !== key.go) ev.push({ type: "GO_END", go: prev.go, endReason: "NOT_IN_RECORD" });
  if (key.go && prev?.go !== key.go) ev.push({ type: "GO_START", side: go.side, signal: go.signal, startMs: go.startMs, price: go.startPrice, stop: go.stop, detail: go.detail ?? null });
  if (key.entryOk && !(prev?.entryOk && prev?.go === key.go)) ev.push({ type: "ENTRY_OK", side: go.side, atMs: record.entry?.atMs ?? null, price: record.price });
  if (key.alert && prev?.alert !== key.alert) ev.push({ type: "ENGINE22_ALERT", ...record.alerts.engine22 });
  if (!key.alert && prev?.alert) ev.push({ type: "ENGINE22_ALERT_CLEARED" });
  if (key.negotiation && !prev?.negotiation) ev.push({ type: "NEGOTIATION_ALERT", ...record.alerts.negotiation });
  if (!key.negotiation && prev?.negotiation) ev.push({ type: "NEGOTIATION_CLEARED" });
  return ev;
}

/** Append this cycle's changes (if any). Returns the events written. */
export function logCycle(record, { env = process.env, nowMs = Date.now() } = {}) {
  try {
    if (!record || record.ok !== true) return [];
    const dir = nextLogDir(env);
    const key = stateKey(record), prev = readLastState(dir, nowMs);
    if (prev && JSON.stringify(prev) === JSON.stringify(key)) return [];
    const ev = eventsOf(prev, key, record);
    fs.mkdirSync(dir, { recursive: true });
    const line = { atMs: nowMs, at: new Date(nowMs).toISOString(), zone: record.zone ?? null, price: record.price ?? null, state: record.state, key, events: ev };
    fs.appendFileSync(path.join(dir, `${azDate(nowMs)}.jsonl`), JSON.stringify(line) + "\n");
    return ev;
  } catch { return []; }
}
