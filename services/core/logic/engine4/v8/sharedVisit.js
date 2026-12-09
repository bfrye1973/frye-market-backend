// Neutral visit record (owner Dec 8: Engine 3, Engine 4 and Engine 18 must be on the SAME zone visit).
// LOCATION ONLY: the Engine 26 zone and the visit id / start / buffer side from the shared visit rule.
// It carries no direction, grade, call or entry, so the engines stay independent.
// Published at confluence.context.visit after Engine 3 v7 runs; Engine 4 v8 and Engine 18 key their state by it.
// Pure; never throws.

export const NEUTRAL_VISIT_SCHEMA = "engine26.neutralVisit.v1";

/** Extract the neutral visit from the v7 record (visit + zone only). */
export function neutralVisitFrom(rec, nowMs = Date.now()) {
  try {
    const v = rec?.visit, z = rec?.location?.zone;
    if (!v || v.active !== true || !v.visitId || !z || !Number.isFinite(z.low) || !Number.isFinite(z.high)) return null;
    const startedAtMs = v.startedAt ? Date.parse(v.startedAt) : null;
    return {
      schema: NEUTRAL_VISIT_SCHEMA, source: "engine3.v7", active: true,
      visitId: v.visitId, engine26VisitId: v.visitId, zoneId: rec.location.zoneId ?? null,
      zoneLow: z.low, zoneHigh: z.high, startedAt: v.startedAt ?? null, startedAtMs: Number.isFinite(startedAtMs) ? startedAtMs : null,
      bufferSide: v.bufferSide ?? null, publishedAtMs: nowMs,
    };
  } catch {
    return null;
  }
}

/** Engine 4 uses the neutral visit id when it is active on the same zone as Engine 4's own location read. */
export function useNeutralVisit(own, neutral, zone) {
  if (!neutral?.active || !neutral.visitId || !own?.active || !zone) return { view: own, source: "OWN_VISIT_RULE" };
  if (Math.abs(neutral.zoneLow - zone.low) > 0.5 || Math.abs(neutral.zoneHigh - zone.high) > 0.5) return { view: own, source: "OWN_VISIT_RULE_DIFFERENT_ZONE" };
  return { view: { ...own, visitId: neutral.visitId, startedAtMs: neutral.startedAtMs ?? own.startedAtMs }, source: "NEUTRAL_VISIT" };
}
