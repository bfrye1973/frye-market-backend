const DEFAULT_TICK_SIZE = 0.25;

// Owner decision (Nov 28, 2026): Strategy 1 protective stop sits 0.25% beyond
// the entry negotiated zone edge (below zone low for LONG, above zone high for
// SHORT), rounded outward to the tick, never closer than one tick. Replaces the
// former one-tick-beyond-the-edge rule, which was taken out by a 1-point wick
// on the Nov 25 08:01 trade before the zone-to-zone move.
export const DEFAULT_STOP_BUFFER_PCT = 0.0025;

function toNum(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function upper(value) {
  return String(value || "").trim().toUpperCase();
}

function roundToTick(value, tickSize = DEFAULT_TICK_SIZE) {
  const n = toNum(value);
  const tick = toNum(tickSize) ?? DEFAULT_TICK_SIZE;
  if (n == null || tick <= 0) return null;
  return Number((Math.round(n / tick) * tick).toFixed(2));
}

function protectiveStopBeyondZone({ direction, entry, tickSize, stopBufferPct }) {
  const tick = toNum(tickSize) ?? DEFAULT_TICK_SIZE;
  const pctRaw = toNum(stopBufferPct);
  const pct = pctRaw != null && pctRaw >= 0 && pctRaw < 0.05 ? pctRaw : DEFAULT_STOP_BUFFER_PCT;
  if (tick <= 0) return null;
  const edge = direction === "LONG" ? entry.low : entry.high;
  const buffer = Math.max(edge * pct, tick);
  const raw = direction === "LONG" ? edge - buffer : edge + buffer;
  const ticks = raw / tick;
  // Round outward so the buffer is never smaller than requested.
  const rounded =
    direction === "LONG"
      ? Math.floor(ticks + 1e-9) * tick
      : Math.ceil(ticks - 1e-9) * tick;
  return Number(rounded.toFixed(2));
}

function normalizeZone(zone) {
  if (!zone || typeof zone !== "object") return null;

  const low = toNum(zone.low ?? zone.lo);
  const high = toNum(zone.high ?? zone.hi);
  if (low == null || high == null) return null;

  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  const midline =
    toNum(zone.midline ?? zone.mid) ??
    Number(((lo + hi) / 2).toFixed(2));

  return {
    ...zone,
    id: zone.id ?? zone.zoneId ?? null,
    zoneId: zone.zoneId ?? zone.id ?? null,
    low: lo,
    high: hi,
    midline,
    lo,
    hi,
    mid: midline,
  };
}

function sameZone(a, b) {
  const za = normalizeZone(a);
  const zb = normalizeZone(b);
  if (!za || !zb) return false;

  if (za.zoneId && zb.zoneId && za.zoneId === zb.zoneId) return true;
  if (za.id && zb.id && za.id === zb.id) return true;

  return za.low === zb.low && za.high === zb.high;
}

export function selectEngine26BTargetZone({
  direction,
  entryZone,
  approvedNegotiatedZones = [],
} = {}) {
  const dir = upper(direction);
  const entry = normalizeZone(entryZone);
  const zones = Array.isArray(approvedNegotiatedZones)
    ? approvedNegotiatedZones.map(normalizeZone).filter(Boolean)
    : [];

  if (!entry || !["LONG", "SHORT"].includes(dir)) return null;

  const candidates = zones.filter((zone) => !sameZone(zone, entry));

  // ENGINE26_MIDLINE_ZONES ON (entry zone carries tradeZone): the next zone is
  // the next MIDLINE in the trade direction (owner Dec 6-7). Drawn overlaps no
  // longer hide a neighbour; P1 is that zone's trading edge.
  if (entry.tradeZone && entry.midlineZones === true) {
    const byMid = candidates.filter((zone) => zone.tradeZone && zone.midline !== entry.midline);
    if (dir === "LONG") {
      return byMid.filter((zone) => zone.midline > entry.midline).sort((a, b) => a.midline - b.midline)[0] || null;
    }
    return byMid.filter((zone) => zone.midline < entry.midline).sort((a, b) => b.midline - a.midline)[0] || null;
  }

  if (dir === "LONG") {
    return (
      candidates
        .filter((zone) => zone.low > entry.high)
        .sort((a, b) => {
          if (a.low !== b.low) return a.low - b.low;
          if (a.high !== b.high) return a.high - b.high;
          return String(a.zoneId || a.id || "").localeCompare(
            String(b.zoneId || b.id || "")
          );
        })[0] || null
    );
  }

  return (
    candidates
      .filter((zone) => zone.high < entry.low)
      .sort((a, b) => {
        if (a.high !== b.high) return b.high - a.high;
        if (a.low !== b.low) return b.low - a.low;
        return String(a.zoneId || a.id || "").localeCompare(
          String(b.zoneId || b.id || "")
        );
      })[0] || null
  );
}

export function buildEngine26BTargetStopGeometry({
  direction,
  entryZone,
  approvedNegotiatedZones = [],
  tickSize = DEFAULT_TICK_SIZE,
  stopBufferPct = DEFAULT_STOP_BUFFER_PCT,
} = {}) {
  const dir = upper(direction);
  const entry = normalizeZone(entryZone);

  if (!["LONG", "SHORT"].includes(dir)) {
    return {
      ready: false,
      status: "DIRECTION_UNAVAILABLE",
      direction: dir || "NEUTRAL",
      entryZone: entry,
      targetZone: null,
      locationInvalidationBoundary: null,
      locationStopReference: null,
      reasonCodes: ["ENGINE26B_TARGET_STOP_DIRECTION_UNAVAILABLE"],
    };
  }

  if (!entry) {
    return {
      ready: false,
      status: "ENTRY_ZONE_UNAVAILABLE",
      direction: dir,
      entryZone: null,
      targetZone: null,
      locationInvalidationBoundary: null,
      locationStopReference: null,
      reasonCodes: ["ENGINE26B_TARGET_STOP_ENTRY_ZONE_UNAVAILABLE"],
    };
  }

  const locationInvalidationBoundary = protectiveStopBeyondZone({
    direction: dir,
    entry,
    tickSize,
    stopBufferPct,
  });

  const targetZone = selectEngine26BTargetZone({
    direction: dir,
    entryZone: entry,
    approvedNegotiatedZones,
  });

  // P1 = the target zone's trading edge when midline zones are ON, else its drawn near edge.
  const target1Edge = targetZone?.tradeZone && targetZone?.midlineZones === true ? targetZone.tradeZone : targetZone;
  const target1Price = targetZone
    ? dir === "LONG"
      ? roundToTick(target1Edge.low, tickSize)
      : roundToTick(target1Edge.high, tickSize)
    : null;

  const target2Price = targetZone
    ? roundToTick(targetZone.midline, tickSize)
    : null;

  const ready =
    locationInvalidationBoundary != null &&
    targetZone != null &&
    target1Price != null &&
    target2Price != null;

  return {
    ready,
    status: ready ? "TARGET_STOP_GEOMETRY_READY" : "TARGET_ZONE_UNAVAILABLE",
    direction: dir,
    entryZone: entry,
    targetZone,
    locationInvalidationBoundary,
    locationStopReference: locationInvalidationBoundary,
    target1Price,
    target2Price,
    target3Price: target2Price,
    tickSize,
    stopBufferPct:
      toNum(stopBufferPct) != null && toNum(stopBufferPct) >= 0 && toNum(stopBufferPct) < 0.05
        ? toNum(stopBufferPct)
        : DEFAULT_STOP_BUFFER_PCT,
    target1Rule: target1Edge !== targetZone ? "NEXT_ZONE_TRADING_EDGE_MIDLINE_20" : "NEXT_ZONE_DRAWN_NEAR_EDGE",
    targetSelectionRule: entry.midlineZones === true && entry.tradeZone
      ? (dir === "LONG" ? "NEXT_MIDLINE_ABOVE_ENTRY_MIDLINE" : "NEXT_MIDLINE_BELOW_ENTRY_MIDLINE")
      : dir === "LONG"
        ? "NEAREST_APPROVED_NEGOTIATED_ZONE_COMPLETELY_ABOVE_ENTRY"
        : "NEAREST_APPROVED_NEGOTIATED_ZONE_COMPLETELY_BELOW_ENTRY",
    stopRule:
      dir === "LONG"
        ? "ENTRY_ZONE_LOW_MINUS_PCT_BUFFER"
        : "ENTRY_ZONE_HIGH_PLUS_PCT_BUFFER",
    reasonCodes: [
      "ENGINE26B_TARGET_STOP_GEOMETRY_EVALUATED",
      dir === "LONG"
        ? "ENGINE26B_LONG_GEOMETRY_FROM_LOCKED_DIRECTION"
        : "ENGINE26B_SHORT_GEOMETRY_FROM_LOCKED_DIRECTION",
      targetZone
        ? "ENGINE26B_DIRECTIONAL_TARGET_ZONE_SELECTED"
        : "ENGINE26B_DIRECTIONAL_TARGET_ZONE_UNAVAILABLE",
      locationInvalidationBoundary != null
        ? "ENGINE26B_DIRECTIONAL_STOP_CALCULATED"
        : "ENGINE26B_DIRECTIONAL_STOP_UNAVAILABLE",
    ].filter(Boolean),
  };
}

export default buildEngine26BTargetStopGeometry;
