// Engine 4 v8 — the zone visit from Engine 26 (owner Dec 10 2026, via the Engine 3 Lead's #757 audit).
// The new Engine 3 and Engine 6 use Engine 26 location v3's visit (id + start). Engine 6 needs Engine 3's and Engine 4's
// visit ids to match, so Engine 4 takes the SAME visit straight from Engine 26 — never from Engine 3.
// Switch ENGINE4_V8_ENGINE26_VISIT_ENABLED (default OFF); it must be on before or with ENGINE3_NEXT_LIVE_ENABLED.
// Location only: visit id, start, approach side. Pure; never throws.

const OFF = new Set(["no", "false", "off", "0", ""]);
export function engine4Engine26VisitEnabled(env = process.env) {
  const raw = env?.ENGINE4_V8_ENGINE26_VISIT_ENABLED;
  return raw !== undefined && raw !== null && !OFF.has(String(raw).trim().toLowerCase());
}

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

/** Engine 26 location v3's visit for this zone (same match as the new Engine 3's engine26VisitFor). Null when absent. */
export function engine26VisitForZone(engine26Location, zone) {
  try {
    if (!zone) return null;
    const zs = Array.isArray(engine26Location?.zones) ? engine26Location.zones : [];
    const z = zs.find((x) => Math.abs(num(x.lo ?? x.low) - zone.low) <= 0.01 && Math.abs(num(x.hi ?? x.high) - zone.high) <= 0.01);
    if (!z || !z.visitId) return null;
    const startedAtMs = Date.parse(z.visitStartedAt ?? "");
    return { visitId: String(z.visitId), startedAtMs: Number.isFinite(startedAtMs) ? startedAtMs : null,
      approachSide: z.approachSide === "ABOVE" || z.approachSide === "BELOW" ? z.approachSide : null };
  } catch {
    return null;
  }
}

/**
 * Engine 4's visit: Engine 26's id and start when Engine 26 has this zone's visit. Bars are counted from Engine 26's start.
 * Sticky: if Engine 26's visit drops out for a cycle while Engine 4's own visit is unchanged, the last Engine 26 visit is kept,
 * so the two-bar count never restarts on a blip. A new own visit ends the hold. Returns { view, source, link }.
 */
export function useEngine26Visit(own, e26, priorLink = null) {
  if (!own?.active) return { view: own, source: "OWN_VISIT_RULE", link: null };
  if (e26?.visitId) {
    const link = { ownVisitId: own.visitId, visitId: e26.visitId, startedAtMs: e26.startedAtMs ?? own.startedAtMs };
    return { view: { ...own, visitId: e26.visitId, startedAtMs: link.startedAtMs }, source: "ENGINE26_VISIT", link };
  }
  if (priorLink && priorLink.ownVisitId === own.visitId) {
    return { view: { ...own, visitId: priorLink.visitId, startedAtMs: priorLink.startedAtMs }, source: "ENGINE26_VISIT_HELD", link: priorLink };
  }
  return { view: own, source: "OWN_VISIT_RULE (no Engine 26 visit for this zone)", link: null };
}
