// Engine 4 shadow — storage. Server disk only (never GitHub). Small and append-only:
//   <dir>/state.json            last logged record + per-visit memory (atomic write)
//   <dir>/YYYY-MM-DD.jsonl      one line per 5m bucket while in a zone visit, plus GO / FLIP / VISIT_END lines
// <dir> = ENGINE4_SHADOW_DIR, else $REPLAY_DATA_DIR/replay/engine4-shadow, else services/core/data/engine4-shadow.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DIR = path.resolve(__dirname, "../../../data/engine4-shadow");
const AZ_OFFSET_MS = -7 * 3600 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_DAY_FILE_BYTES = 16 * 1024 * 1024;

export function shadowDir(env = process.env) {
  if (env?.ENGINE4_SHADOW_DIR) return String(env.ENGINE4_SHADOW_DIR);
  const base = String(env?.REPLAY_DATA_DIR || "").trim().replace(/\/+$/, "");
  return base ? path.join(base, "replay", "engine4-shadow") : LOCAL_DIR;
}

export const azDate = (msUtc) => new Date(msUtc + AZ_OFFSET_MS).toISOString().slice(0, 10);

export function readState(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8")); } catch { return null; }
}

export function writeState(dir, state) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "state.json");
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), "utf8");
  fs.renameSync(tmp, file);
}

export function appendLines(dir, nowMs, lines) {
  if (!lines.length) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${azDate(nowMs)}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n", "utf8");
}

/** Lines of one AZ day. Bad lines are skipped and counted, never thrown. */
export function readDay(dir, date) {
  if (!DATE_RE.test(String(date || ""))) return { ok: false, reason: "BAD_DATE", lines: [] };
  const file = path.join(dir, `${date}.jsonl`);
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_DAY_FILE_BYTES) return { ok: false, reason: "FILE_TOO_LARGE", lines: [] };
    let bad = 0;
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { bad++; return null; }
    }).filter(Boolean);
    return { ok: true, date, lines, badLines: bad };
  } catch (e) {
    return { ok: false, reason: e?.code === "ENOENT" ? "NOT_FOUND" : "READ_FAILED", lines: [] };
  }
}
