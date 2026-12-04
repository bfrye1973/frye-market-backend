// Engine 22 midline first (owner-approved 12/03 19:09 AZ): read-only pass-through of the Engine 18 zone-feed field
// `midlineFirst` (nearest owner SMZ midline above and below price, and whether each was tested this session) into
// wave-read-inputs as engine26Zone.midlineFirst. Source: the zone-feed file the Engine 18 collector writes on the server
// disk (<ENGINE18_ZONE_FEED_DIR>/latest.json, flag ENGINE18_ZONE_FEED_ENABLED=YES).
// Point in time: a feed reading is used only if its asOf is at or before the wave-read snapshot time and at most
// ZONE_FEED_MAX_AGE_MS older. The reader keeps the last few readings so a feed written after the snapshot does not hide
// the one in force at the snapshot time. Never throws. Research only.
import fs from "node:fs";
import path from "node:path";
import { zoneFeedEnabled, zoneFeedDir, ZONE_FEED_MAX_AGE_MS } from "../../engine18/engine18ZoneRead.js";

export const MIDLINE_FIRST_RULE = "If an untested owner midline sits between price and the next Fib target, name the midline as the first decision point.";
const HISTORY = 20;
const num = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = ms => new Date(ms).toISOString();
const side = m => (m && typeof m === "object" ? { zoneId: typeof m.zoneId === "string" ? m.zoneId.slice(0, 60) : null, midline: num(m.midline),
  testedThisSession: typeof m.testedThisSession === "boolean" ? m.testedThisSession : null, distancePts: num(m.distancePts) } : null);

export function midlineFirstSection(feed, asOfMs) {
  const mf = feed.midlineFirst;
  if (!mf || typeof mf !== "object") return { status: "UNAVAILABLE", reason: "MIDLINE_FIRST_NOT_IN_FEED", feedAsOf: iso(feed.asOfMs) };
  return { status: "OK", source: "ENGINE18_ZONE_FEED", feedAsOf: iso(feed.asOfMs), ageSec: Math.round((asOfMs - feed.asOfMs) / 1000),
    price: num(feed.price), above: side(mf.above), below: side(mf.below), rule: MIDLINE_FIRST_RULE,
    researchOnly: true, noExecution: true, noPermissionCreated: true };
}

export function createMidlineFirstReader({ env = process.env, dir = null, statFile = p => fs.statSync(p), readFile = p => fs.readFileSync(p, "utf8"),
  maxAgeMs = ZONE_FEED_MAX_AGE_MS } = {}) {
  let key = null;
  const history = []; // feed readings {asOfMs, price, midlineFirst}, oldest first
  return async function getMidlineFirst(asOfMs) {
    if (!zoneFeedEnabled(env)) return { status: "UNAVAILABLE", reason: "ZONE_FEED_DISABLED" };
    const file = path.join(dir ?? zoneFeedDir(env), "latest.json");
    try {
      const st = statFile(file);
      const k = `${st?.mtimeMs}:${st?.size}`;
      if (k !== key) {
        const doc = JSON.parse(readFile(file));
        key = k;
        if (doc && Number.isFinite(doc.asOfMs) && !history.some(h => h.asOfMs === doc.asOfMs)) {
          history.push({ asOfMs: doc.asOfMs, price: doc.price, midlineFirst: doc.midlineFirst ?? null });
          history.sort((a, b) => a.asOfMs - b.asOfMs);
          if (history.length > HISTORY) history.splice(0, history.length - HISTORY);
        }
      }
    } catch (err) {
      if (!history.length) return { status: "UNAVAILABLE", reason: err?.code === "ENOENT" ? "NO_ZONE_FEED" : "ZONE_FEED_UNREADABLE" };
    }
    if (!Number.isFinite(asOfMs)) return { status: "UNAVAILABLE", reason: "SNAPSHOT_TIME_MISSING" };
    const inForce = history.filter(h => h.asOfMs <= asOfMs).at(-1);
    if (!inForce) return { status: "UNAVAILABLE", reason: history.length ? "FEED_NEWER_THAN_SNAPSHOT" : "NO_ZONE_FEED" };
    if (asOfMs - inForce.asOfMs > maxAgeMs) return { status: "UNAVAILABLE", reason: "ZONE_FEED_STALE", feedAsOf: iso(inForce.asOfMs) };
    return midlineFirstSection(inForce, asOfMs);
  };
}
