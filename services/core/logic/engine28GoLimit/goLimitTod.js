// Time-of-day volume table for the GO limit pullback-volume check: the same 5m bar archive and table Engine 4 v8
// uses (21 days, prior sessions only at read time). Read only when a GO is beyond its entry area or an order is
// working. Never throws: no archive = null table = volume UNKNOWN (allowed, owner rule).
import { archiveRoot, readArchive } from "../barArchive/esBarArchive.js";
import { buildTodTable } from "../engine4/v8/volumeRead.js";

export function goLimitTodTable(nowMs, env = process.env, readFn = readArchive) {
  try {
    const root = archiveRoot(env);
    if (!root) return null;
    const to = new Date(nowMs - 7 * 3600e3).toISOString().slice(0, 10);
    const from = new Date(nowMs - 7 * 3600e3 - 21 * 86400e3).toISOString().slice(0, 10);
    const bars = readFn({ root, tf: "5m", from, to });
    return Array.isArray(bars) && bars.length ? buildTodTable(bars) : null;
  } catch {
    return null;
  }
}
