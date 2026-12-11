// services/core/logic/engine26/engine26VisitStore.js
//
// Engine 26A visit continuity v2 (issue #771, Dec 11 2026): keep the last
// engine26.location.v3 on the persistent disk (REPLAY_DATA_DIR, /var/data on
// Render) so a crash (out-of-memory kill) or a deploy does not restart every
// open visit. Only used when ENGINE26_VISIT_CONTINUITY_V2 is on.
// Failures are swallowed: Engine 26 then falls back to the 10m bars.

import fs from "node:fs";
import path from "node:path";

const STORE_VERSION = "engine26.visitStore.v1";

export function engine26VisitStorePath(symbol = "ES", env = process.env) {
  const base = String(env?.REPLAY_DATA_DIR || "").trim() || "/var/data/replay";
  return path.join(base, "engine26", `visit-state-${String(symbol).toLowerCase()}.json`);
}

/** Compact copy: only what visit continuity needs. */
function compact(location) {
  if (!location || typeof location !== "object") return null;
  const keep = (z) =>
    z && {
      id: z.id ?? null,
      logicalKey: z.logicalKey ?? null,
      lo: z.lo ?? null,
      hi: z.hi ?? null,
      mid: z.mid ?? null,
      midline: z.midline ?? null,
      state: z.state ?? null,
      visitId: z.visitId ?? null,
      visitStartedAt: z.visitStartedAt ?? null,
    };
  const keepView = (v) =>
    v && { zones: (v.zones || []).map(keep).filter((z) => z?.logicalKey && z?.visitStartedAt) };
  return {
    engine: location.engine,
    midlineZones: location.midlineZones === true,
    alarm: location.alarm === true,
    state: location.state ?? null,
    visitId: location.visitId ?? null,
    visitStartedAt: location.visitStartedAt ?? null,
    priceAsOf: location.priceAsOf ?? null,
    price: location.price ?? null,
    zones: keepView(location).zones,
    midlineShadow: location.midlineShadow ? keepView(location.midlineShadow) : null,
    nearestAbove: null,
    nearestBelow: null,
    reasonCodes: [],
    fromVisitStore: true,
  };
}

export function readEngine26VisitStore({ symbol = "ES", env = process.env, filePath } = {}) {
  try {
    const p = filePath || engine26VisitStorePath(symbol, env);
    if (!fs.existsSync(p)) return null;
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    return j?.version === STORE_VERSION ? j.location ?? null : null;
  } catch {
    return null;
  }
}

export function writeEngine26VisitStore(location, { symbol = "ES", env = process.env, filePath } = {}) {
  try {
    const p = filePath || engine26VisitStorePath(symbol, env);
    const body = compact(location);
    if (!body) return false;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: STORE_VERSION, savedAt: new Date().toISOString(), location: body }));
    fs.renameSync(tmp, p); // atomic: a crash mid-write never leaves half a file
    return true;
  } catch {
    return false;
  }
}

/**
 * The previous cycle to use: the newer of the in-memory/previous-snapshot
 * location and the disk copy (the disk copy wins after a crash or deploy).
 */
export function pickPreviousLocation(fromSnapshot, fromStore) {
  const t = (l) => {
    const ms = Date.parse(l?.priceAsOf ?? "");
    return Number.isFinite(ms) ? ms : -Infinity;
  };
  if (!fromStore) return fromSnapshot ?? null;
  if (!fromSnapshot) return fromStore;
  return t(fromStore) > t(fromSnapshot) ? fromStore : fromSnapshot;
}
