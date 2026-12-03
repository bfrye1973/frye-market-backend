// Engine 22 wave-read inputs (issue #520): READ-ONLY reader of the Engine 18 per-minute level record
// (engine18.levelRecord.v1, written on the server disk by logic/engine18/engine18LevelRecord.js, #473).
// Reads only the tail of today's and yesterday's UTC files; never writes, never fetches, never throws.
// The wave-read builder picks the record known at the snapshot time (point in time).
import fsp from "node:fs/promises";
import path from "node:path";
import { recordDir, utcDate } from "../../engine18/engine18LevelRecord.js";

export const TAIL_BYTES = 384 * 1024; // ~100+ compact records per file
export const MAX_RECORDS = 120;

async function tailLines(file, fs) {
  let fh;
  try {
    fh = await fs.open(file, "r");
    const { size } = await fh.stat();
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    const lines = buf.toString("utf8").split("\n");
    if (start > 0) lines.shift(); // first line may be cut
    return { size, lines };
  } finally {
    await fh?.close().catch(() => {});
  }
}

export function createEngine18LevelRecordReader({ dir = recordDir(), fs = fsp, now = () => Date.now() } = {}) {
  // Parsed records per file, re-read only when the file size changes (the collector only appends).
  const cache = new Map();
  return async function readEngine18LevelRecord() {
    try {
      const t = Math.floor(now() / 1000);
      const days = [utcDate(t - 86400), utcDate(t)];
      for (const f of cache.keys()) if (!days.some(d => f.endsWith(`${d}.jsonl`))) cache.delete(f);
      const records = [], keys = [];
      for (const d of days) {
        const file = path.join(dir, `${d}.jsonl`);
        let size;
        try { size = (await fs.stat(file)).size; } catch { cache.delete(file); continue; }
        let hit = cache.get(file);
        if (!hit || hit.size !== size) {
          let got;
          try { got = await tailLines(file, fs); } catch { cache.delete(file); continue; }
          const parsed = [];
          for (const line of got.lines) {
            if (!line) continue;
            try { const r = JSON.parse(line); if (r && Number.isSafeInteger(r.t)) parsed.push(r); } catch { /* partial line */ }
          }
          hit = { size: got.size, records: parsed };
          cache.set(file, hit);
        }
        keys.push(`${d}:${hit.size}`);
        records.push(...hit.records);
      }
      if (!records.length) return { status: "UNAVAILABLE", reason: "ENGINE18_LEVEL_RECORD_NOT_FOUND (collector ENGINE18_LEVEL_RECORD_ENABLED off or no records yet)" };
      records.sort((a, b) => a.t - b.t);
      const recent = records.slice(-MAX_RECORDS);
      return { status: "OK", key: keys.join("|"), latestT: recent.at(-1).t, records: recent };
    } catch (err) {
      return { status: "UNAVAILABLE", reason: `ENGINE18_LEVEL_RECORD_READ_ERROR: ${err?.message || err}` };
    }
  };
}
