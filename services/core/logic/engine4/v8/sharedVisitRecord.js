// Shared visit record (owner Dec 8: Engines 3, 4 and 18 must be on the SAME zone visit).
// LOCATION ONLY: the Engine 26 zone and the visit id / start / buffer side from Engine 3 v7's visit rule.
// It carries no direction, grade, call or entry, so the engines stay independent.
// Published at confluence.context.visit right after Engine 3 v7 runs (snapshot builder). Engine 4 v8 keys its
// state by it when ENGINE4_V8_SHARED_VISIT_ENABLED is on (default OFF); Engine 18's finishZoneRead prefers it.
// Pure; never throws.

export const SHARED_VISIT_SCHEMA = "engine3.v7.sharedVisit.v1";
export const SHARED_VISIT_FIELDS = Object.freeze(["schema", "source", "active", "visitId", "engine26VisitId", "zoneId",
  "zoneLow", "zoneHigh", "startedAt", "startedAtMs", "bufferSide", "publishedAtMs"]);

const OFF = new Set(["no", "false", "off", "0", ""]);
/** Switch for Engine 4 using the shared visit (default OFF: it changes Engine 6 approvals). */
export function engine4SharedVisitEnabled(env = process.env) {
  const raw = env?.ENGINE4_V8_SHARED_VISIT_ENABLED;
  return raw !== undefined && raw !== null && !OFF.has(String(raw).trim().toLowerCase());
}

/** Extract the shared visit from the v7 record (visit + zone only). */
export function sharedVisitFrom(rec, nowMs = Date.now()) {
  try {
    const v = rec?.visit, z = rec?.location?.zone;
    if (!v || v.active !== true || !v.visitId || !z || !Number.isFinite(z.low) || !Number.isFinite(z.high)) return null;
    const startedAtMs = v.startedAt ? Date.parse(v.startedAt) : null;
    return {
      schema: SHARED_VISIT_SCHEMA, source: "engine3.v7", active: true,
      visitId: v.visitId, engine26VisitId: v.visitId, zoneId: rec.location.zoneId ?? null,
      zoneLow: z.low, zoneHigh: z.high, startedAt: v.startedAt ?? null, startedAtMs: Number.isFinite(startedAtMs) ? startedAtMs : null,
      bufferSide: v.bufferSide ?? null, publishedAtMs: nowMs,
    };
  } catch {
    return null;
  }
}

const sameZone = (a, z) => a && z && Math.abs(a.zoneLow - z.low) <= 0.5 && Math.abs(a.zoneHigh - z.high) <= 0.5;

/**
 * Engine 4's visit: the shared id when it is active on the same zone as Engine 4's own location read.
 * Sticky: if the shared record drops out for a cycle (v7 error -> null) while Engine 4's own visit is unchanged,
 * the last shared id is kept, so the two-bar count never restarts on a blip. A new own visit or another zone ends it.
 * Returns { view, source, link } — link is saved in Engine 4's state for the next cycle.
 */
export function useSharedVisit(own, shared, zone, priorLink = null) {
  if (!own?.active || !zone) return { view: own, source: "OWN_VISIT_RULE", link: null };
  if (shared?.active && shared.visitId && sameZone(shared, zone)) {
    const link = { ownVisitId: own.visitId, sharedVisitId: shared.visitId, startedAtMs: shared.startedAtMs ?? own.startedAtMs, zoneLow: shared.zoneLow, zoneHigh: shared.zoneHigh };
    return { view: { ...own, visitId: shared.visitId, startedAtMs: link.startedAtMs }, source: "SHARED_VISIT", link };
  }
  if (priorLink && priorLink.ownVisitId === own.visitId && sameZone(priorLink, zone)) {
    return { view: { ...own, visitId: priorLink.sharedVisitId, startedAtMs: priorLink.startedAtMs }, source: "SHARED_VISIT_HELD", link: priorLink };
  }
  return { view: own, source: shared ? "OWN_VISIT_RULE_DIFFERENT_ZONE" : "OWN_VISIT_RULE", link: null };
}
