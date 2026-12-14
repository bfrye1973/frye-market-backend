// services/core/logic/engine25/volumeTurn/zonePosition.js
// Volume Turn add-on (shadow): tag a price with the owner zone it is in and
// its position in that zone (BOTTOM / MIDDLE / TOP). Pure; zones are passed in
// (read-only, from readEngine26ManualImbalanceZones). Evidence only.

function finite(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round2(value) {
  return value === null ? null : Math.round(value * 100) / 100;
}

function usable(zone) {
  const lo = finite(zone?.lo);
  const hi = finite(zone?.hi);
  return (
    lo !== null &&
    hi !== null &&
    hi > lo &&
    zone?.active !== false &&
    zone?.invalidated !== true &&
    zone?.expired !== true
  );
}

export function positionLabel(fraction) {
  if (fraction === null) return null;
  if (fraction < 1 / 3) return "BOTTOM";
  if (fraction > 2 / 3) return "TOP";
  return "MIDDLE";
}

function describe(zone, price, kind) {
  const lo = Number(zone.lo);
  const hi = Number(zone.hi);
  const fraction = (price - lo) / (hi - lo);
  return {
    zoneId: zone.id || null,
    zoneKind: kind,
    lo: round2(lo),
    hi: round2(hi),
    mid: round2((lo + hi) / 2),
    positionPct: round2(fraction * 100),
    position: positionLabel(fraction),
  };
}

// zones: { zones: [...parent], negotiatedZones: [...] } as returned by Engine 26 reader.
export function tagZonePosition({ price, zones } = {}) {
  const p = finite(price);
  if (p === null) {
    return { available: false, reason: "NO_PRICE", price: null, inZone: false };
  }
  const negotiated = (zones?.negotiatedZones || []).filter(usable);
  const parents = (zones?.zones || []).filter(usable);
  if (!negotiated.length && !parents.length) {
    return { available: false, reason: "NO_ZONES", price: round2(p), inZone: false };
  }

  const inside = (z) => p >= Number(z.lo) && p <= Number(z.hi);
  const neg = negotiated.find(inside);
  const parent = parents.find(inside);

  if (neg || parent) {
    return {
      available: true,
      price: round2(p),
      inZone: true,
      zone: neg ? describe(neg, p, "NEGOTIATED") : describe(parent, p, "MANUAL"),
      parentZone: parent ? describe(parent, p, "MANUAL") : null,
    };
  }

  let above = null;
  let below = null;
  for (const z of [...negotiated, ...parents]) {
    const lo = Number(z.lo);
    const hi = Number(z.hi);
    if (lo > p && (!above || lo < above.lo)) above = { zoneId: z.id || null, lo, hi };
    if (hi < p && (!below || hi > below.hi)) below = { zoneId: z.id || null, lo, hi };
  }
  return {
    available: true,
    price: round2(p),
    inZone: false,
    zone: null,
    position: "NONE",
    nearestAbove: above
      ? { zoneId: above.zoneId, lo: round2(above.lo), hi: round2(above.hi), distancePts: round2(above.lo - p) }
      : null,
    nearestBelow: below
      ? { zoneId: below.zoneId, lo: round2(below.lo), hi: round2(below.hi), distancePts: round2(p - below.hi) }
      : null,
  };
}
