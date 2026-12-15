// Engine 4 shadow — reads its inputs from files this server already writes. No web calls in the cycle.
// Each file is re-read only when its mtime / size changed. Never throws: a failed read is null (-> UNKNOWN).
//
//   data/engine25-participation.json        participation.distributionPressure.{tactical1h, score}  (cockpit breadth / stock volume / distribution)
//   data/engine25-composite-overlay-6mo.json last row engine25CompositeScore, generatedAtUtc        (cockpit market health)
//   data/engine25-context.json               marketInternals.esMarketMeter.{masterScore, updatedAtUtc} (cockpit ES meter)
//   Engine 25 Volume Turn state               currentBody() (same as GET /live/engine25-volume-turn)
//   Engine 29 summary for Engine 4            ENGINE29_FOR_ENGINE4_MODULE (built by Engine 29; until then UNKNOWN)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { currentBody as volumeTurnCurrentBody } from "../../engine25/volumeTurn/readVolumeTurnFiles.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, "../../../data");
export const FILES = Object.freeze({
  participation: "engine25-participation.json",
  composite: "engine25-composite-overlay-6mo.json",
  context: "engine25-context.json",
});
// Engine 29 publishes readEngine29ForEngine4({ nowMs }) -> { latest, zoneVisitEvents } at this path (agreed Dec 14).
export const ENGINE29_FOR_ENGINE4_MODULE = "../../engine29/forEngine4/index.js";

const cache = new Map(); // file -> { mtimeMs, size, json }

export function readCachedJson(file) {
  try {
    const st = fs.statSync(file);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.json;
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, json });
    return json;
  } catch {
    return null;
  }
}

export function clearSourceCacheForTests() { cache.clear(); }

/** Raw Engine 25 market numbers, as the cockpit shows them. */
export function readMarketSources({ dataDir = DATA_DIR } = {}) {
  const p = readCachedJson(path.join(dataDir, FILES.participation));
  const c = readCachedJson(path.join(dataDir, FILES.composite));
  const x = readCachedJson(path.join(dataDir, FILES.context));
  const dp = p?.participation?.distributionPressure ?? null;
  const rows = Array.isArray(c?.rows) ? c.rows : [];
  const last = rows.length ? rows[rows.length - 1] : null;
  const m = x?.marketInternals?.esMarketMeter ?? null;
  return {
    tactical1h: dp?.tactical1h ?? null,
    distributionScore: dp?.score ?? null,
    health: last ? { score: last.engine25CompositeScore ?? null, asOf: c?.generatedAtUtc ?? c?.finishedAt ?? null } : null,
    meter: m && m.available !== false ? { score: m.masterScore ?? null, asOf: m.updatedAtUtc ?? null } : null,
  };
}

export function readVolumeTurn({ nowMs, dir } = {}) {
  try { return volumeTurnCurrentBody({ dir, nowMs }); } catch { return null; }
}

let engine29Reader; // undefined = not tried, null = not available
export async function loadEngine29Reader() {
  if (engine29Reader !== undefined) return engine29Reader;
  try {
    const mod = await import(ENGINE29_FOR_ENGINE4_MODULE);
    engine29Reader = typeof mod.readEngine29ForEngine4 === "function" ? mod.readEngine29ForEngine4 : null;
  } catch {
    engine29Reader = null;
  }
  return engine29Reader;
}

/** { summary } or { unavailable: reason }. */
export async function readEngine29({ nowMs } = {}) {
  const fn = await loadEngine29Reader();
  if (!fn) return { unavailable: "ENGINE29_SUMMARY_NOT_BUILT" };
  try { return { summary: await fn({ nowMs }) }; } catch { return { unavailable: "ENGINE29_SUMMARY_READ_FAILED" }; }
}

export function resetEngine29ReaderForTests(fn) { engine29Reader = fn === undefined ? undefined : fn; }
