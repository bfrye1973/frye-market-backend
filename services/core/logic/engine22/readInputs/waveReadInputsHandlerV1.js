// Engine 22 A10 (issue #469): request handler for GET /api/engine22/wave-read-inputs.
// Reads the latest cached strategy snapshot file (written by jobs/buildStrategySnapshot.js);
// re-reads it only when its mtime/size changes. No provider calls, no writes. Never throws.
// - Snapshot over the size cap → UNAVAILABLE SNAPSHOT_TOO_LARGE (env ENGINE22_WAVE_READ_MAX_SNAPSHOT_BYTES).
// - Unreadable/partial file (writer is not atomic) → serve the last good state with stale: true.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { getOwnerAnchors } from "../anchors/readOwnerAnchorsV1.js";
import { createEngine18LevelRecordReader } from "./readEngine18LevelRecordV1.js";
import { extractWaveReadState, buildWaveReadInputsResponse, unavailable, echoCursor } from "./buildWaveReadInputsV1.js";
import { buildLiveFibsV1, liveFibsUnavailable, DEFAULT_LIVE_FIBS_MAX_AGE_MS } from "./buildLiveFibsV1.js";
import { createMidlineFirstReader } from "./readEngine18MidlineFirstV1.js";

export const DEFAULT_SNAPSHOT_FILE = fileURLToPath(new URL("../../../data/strategy-snapshot-es.json", import.meta.url));
export const DEFAULT_MAX_SNAPSHOT_BYTES = 120 * 1024 * 1024;
// Engine 18 is not on main (2026-11-30). Replace with a read-only feed reader once it is.
export const engine18NotOnMain = () => ({ status: "UNAVAILABLE", reason: "ENGINE18_NOT_ON_MAIN" });
const str = v => (typeof v === "string" ? v : null);

export function createWaveReadInputsHandler({
  snapshotFile = DEFAULT_SNAPSHOT_FILE,
  statFile = p => fs.promises.stat(p),
  readFile = p => fs.promises.readFile(p, "utf8"),
  getAnchors = () => getOwnerAnchors(),
  getEngine18 = engine18NotOnMain,
  // #520: Engine 18 level states, read-only from the level record on the server disk.
  getEngine18Levels = createEngine18LevelRecordReader(),
  // Live fibs / midline first (owner 12/03 19:09 AZ): Engine 18 zone-feed `midlineFirst` (latest.json on the server disk).
  getMidlineFirst = createMidlineFirstReader(),
  liveFibsMaxAgeMs = Number(process.env.ENGINE22_LIVE_FIBS_MAX_AGE_SEC) * 1000 || DEFAULT_LIVE_FIBS_MAX_AGE_MS,
  maxSnapshotBytes = Number(process.env.ENGINE22_WAVE_READ_MAX_SNAPSHOT_BYTES) || DEFAULT_MAX_SNAPSHOT_BYTES,
  now = () => Date.now(),
} = {}) {
  let cache = { key: null, state: null };
  let lastGood = null;
  let inflight = null; // one parse at a time per snapshot version

  async function loadState() {
    let st;
    try { st = await statFile(snapshotFile); } catch { return { state: { status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY" } }; }
    if (Number(st?.size) > maxSnapshotBytes) return { state: { status: "UNAVAILABLE", reason: "SNAPSHOT_TOO_LARGE" } };
    let e18 = null;
    try { e18 = await getEngine18(); } catch (err) { e18 = { status: "UNAVAILABLE", reason: `ENGINE18_READ_ERROR: ${err?.message || err}` }; }
    let e18Levels = null;
    try { e18Levels = await getEngine18Levels(); } catch (err) { e18Levels = { status: "UNAVAILABLE", reason: `ENGINE18_LEVEL_RECORD_READ_ERROR: ${err?.message || err}` }; }
    let anchors = null;
    try { anchors = getAnchors(); } catch { anchors = null; }
    const key = `${st?.mtimeMs}:${st?.size}:${e18?.status}:${e18?.asOf ?? ""}:${anchors?.source ?? ""}:${e18Levels?.status}:${e18Levels?.key ?? ""}:${e18Levels?.latestT ?? ""}`;
    if (cache.key === key && cache.state) return { state: cache.state };
    if (inflight?.key === key) return inflight.promise;
    const promise = (async () => {
      let snapshot;
      try { snapshot = JSON.parse(await readFile(snapshotFile)); }
      catch {
        // Partial write or unreadable: keep the cache key unset so the next request retries.
        if (lastGood) return { state: lastGood, stale: "SNAPSHOT_READ_FAILED_SERVING_LAST_GOOD" };
        return { state: { status: "UNAVAILABLE", reason: "SNAPSHOT_INVALID_JSON_OR_UNREADABLE" } };
      }
      const state = extractWaveReadState({ snapshot, ownerAnchors: anchors, engine18Feed: e18, engine18LevelFeed: e18Levels, symbol: "ES" });
      cache = { key, state };
      if (state.status === "OK") lastGood = state;
      return { state };
    })();
    inflight = { key, promise };
    try { return await promise; } finally { if (inflight?.promise === promise) inflight = null; }
  }

  // Returns { status: httpStatus, body }. Data-level problems are HTTP 200 with body.status UNAVAILABLE.
  async function handle(rawQuery = {}) {
    const query = rawQuery && typeof rawQuery === "object" ? rawQuery : {};
    const since = str(query.since), cursor = str(query.cursor);
    try {
      const symbol = (str(query.symbol) ?? "ES").trim().toUpperCase() || "ES";
      if (symbol !== "ES") return { status: 200, body: unavailable("SYMBOL_NOT_SUPPORTED", { symbol: symbol.slice(0, 12), cursor: echoCursor({ since, cursor }) }) };
      const { state, stale = null } = await loadState();
      let midlineFirst;
      try { midlineFirst = state?.status === "OK" ? await getMidlineFirst(state.asOfMs) : undefined; }
      catch (err) { midlineFirst = { status: "UNAVAILABLE", reason: `MIDLINE_FIRST_READ_ERROR: ${err?.message || err}` }; }
      return { status: 200, body: buildWaveReadInputsResponse(state, { since, cursor, stale, nowMs: now(), midlineFirst }) };
    } catch (err) {
      return { status: 200, body: unavailable(`HANDLER_ERROR: ${err?.message || err}`, { symbol: "ES", cursor: echoCursor({ since, cursor }) }) };
    }
  }
  // GET /api/v1/engine22/live-fibs?symbol=ES: { status, body }; 503 whenever no usable snapshot (never stale maps as OK).
  async function liveFibs(rawQuery = {}) {
    try {
      const query = rawQuery && typeof rawQuery === "object" ? rawQuery : {};
      const symbol = (str(query.symbol) ?? "ES").trim().toUpperCase() || "ES";
      if (symbol !== "ES") return { status: 400, body: { ...liveFibsUnavailable("SYMBOL_NOT_SUPPORTED").body, status: "BAD_REQUEST" } };
      const { state, stale = null } = await loadState();
      return buildLiveFibsV1(state, { stale, nowMs: now(), maxAgeMs: liveFibsMaxAgeMs });
    } catch (err) {
      return liveFibsUnavailable(`HANDLER_ERROR: ${err?.message || err}`);
    }
  }
  return { handle, liveFibs, _cache: () => cache };
}
