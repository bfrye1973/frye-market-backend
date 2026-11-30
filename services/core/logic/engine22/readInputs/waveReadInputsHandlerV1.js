// Engine 22 A10 (issue #469): request handler for GET /api/engine22/wave-read-inputs.
// Reads the latest cached strategy snapshot file (written by jobs/buildStrategySnapshot.js);
// re-parses it only when its mtime/size changes. No provider calls, no writes. Never throws.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { getOwnerAnchors } from "../anchors/readOwnerAnchorsV1.js";
import { extractWaveReadState, buildWaveReadInputsResponse, unavailable } from "./buildWaveReadInputsV1.js";

export const DEFAULT_SNAPSHOT_FILE = fileURLToPath(new URL("../../../data/strategy-snapshot-es.json", import.meta.url));
// Engine 18 is not on main (2026-11-30). Replace with a read-only feed reader once it is.
export const engine18NotOnMain = () => ({ status: "UNAVAILABLE", reason: "ENGINE18_NOT_ON_MAIN" });

export function createWaveReadInputsHandler({
  snapshotFile = DEFAULT_SNAPSHOT_FILE,
  statFile = p => fs.statSync(p),
  readFile = p => fs.readFileSync(p, "utf8"),
  getAnchors = () => getOwnerAnchors(),
  getEngine18 = engine18NotOnMain,
  now = () => Date.now(),
} = {}) {
  let cache = { key: null, state: null };
  function loadState(symbol) {
    let st;
    try { st = statFile(snapshotFile); } catch { return { status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY" }; }
    let e18 = null;
    try { e18 = getEngine18(); } catch (err) { e18 = { status: "UNAVAILABLE", reason: `ENGINE18_READ_ERROR: ${err?.message || err}` }; }
    let anchors = null;
    try { anchors = getAnchors(); } catch { anchors = null; }
    const key = `${st?.mtimeMs}:${st?.size}:${symbol}:${e18?.status}:${e18?.asOf ?? ""}:${anchors?.source ?? ""}`;
    if (cache.key === key && cache.state) return cache.state;
    let snapshot;
    try { snapshot = JSON.parse(readFile(snapshotFile)); }
    catch { return { status: "UNAVAILABLE", reason: "SNAPSHOT_INVALID_JSON_OR_UNREADABLE" }; }
    const state = extractWaveReadState({ snapshot, ownerAnchors: anchors, engine18Feed: e18, symbol });
    cache = { key, state };
    return state;
  }
  // Returns { status: httpStatus, body }. Data-level problems are status 200 with body.status UNAVAILABLE.
  function handle(rawQuery = {}) {
    try {
      const query = rawQuery && typeof rawQuery === "object" ? rawQuery : {};
      const symbol = String(query.symbol ?? "ES").trim().toUpperCase() || "ES";
      if (symbol !== "ES") return { status: 200, body: unavailable("SYMBOL_NOT_SUPPORTED", { symbol }) };
      const since = typeof query.since === "string" ? query.since : null;
      const anchorsDigest = typeof query.anchorsDigest === "string" ? query.anchorsDigest : null;
      const state = loadState(symbol);
      return { status: 200, body: buildWaveReadInputsResponse(state, { since, anchorsDigest, nowMs: now() }) };
    } catch (err) {
      return { status: 200, body: unavailable(`HANDLER_ERROR: ${err?.message || err}`, { symbol: "ES" }) };
    }
  }
  return { handle, _cache: () => cache };
}
