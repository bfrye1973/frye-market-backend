// services/core/logic/engine26/turnLab/findVisits.js
//
// Engine 26 Turn Lab (research only, owner Dec 12 2026).
// Point-in-time zone visits, stepped over COMPLETED 10m bars with Engine 26's
// own location rules (engine26ALocation.js + engine3/v7/zoneBuffer.js):
//  - zones = owner negotiated zones, identical lines counted once
//    (normalizeOwnerZones, same code as the live alarm);
//  - buffer = max(15% of width, 2 pts), approach side only (approachBand);
//  - approach side before a bar = side of the last earlier completed close
//    outside the zone and both buffers (ABOVE / BELOW / UNKNOWN);
//  - a bar touches when its range (wicks count) reaches the zone or the
//    approach-side buffer;
//  - visit = unbroken run of touching completed bars; it starts at the first bar.
// Point-in-time zones: a visit only counts when its zone was in the owner file
// at the close of the visit's first bar (zoneTimeline). No lookahead: a bar's
// side and touch use only that bar and earlier closes.
// Pure: no network, no disk, never trades.

import { approachBand } from "../../engine3/v7/zoneBuffer.js";
import { normalizeOwnerZones, completedBars10m } from "../engine26ALocation.js";

const TEN_MIN_MS = 10 * 60 * 1000;

export const TURN_LAB_VERSION = "engine26.turnLab.v1";

const zoneKey = (lo, hi) => `${Number(lo)}|${Number(hi)}`;

/**
 * Bars -> sorted completed 10m bars { startMs, closeMs, high, low, close }.
 * asOf (ms or ISO) drops bars that had not closed yet; null keeps every bar
 * (historical research: every bar returned by the feed is finished).
 */
export function normalizeBars(bars = [], asOf = null) {
  const marked = (Array.isArray(bars) ? bars : []).map((b) => (b && b.completed === undefined ? { ...b, completed: true } : b));
  return completedBars10m(marked, asOf);
}

/**
 * zoneTimeline: [{ fromMs, negotiatedZones, label? }] — each entry is the
 * owner file from fromMs until the next entry. Returns a lookup
 * (ms) -> { label, keys:Set, zones:[normalized] } or null before the first entry.
 */
export function buildZoneLookup(zoneTimeline = [], symbol = "ES") {
  const entries = (Array.isArray(zoneTimeline) ? zoneTimeline : [])
    .filter((e) => e && Number.isFinite(Number(e.fromMs)))
    .map((e) => {
      const zones = normalizeOwnerZones(e.negotiatedZones || [], symbol);
      return { fromMs: Number(e.fromMs), label: e.label ?? null, zones, keys: new Set(zones.map((z) => zoneKey(z.lo, z.hi))) };
    })
    .sort((a, b) => a.fromMs - b.fromMs);
  return function zonesAt(ms) {
    let found = null;
    for (const e of entries) {
      if (e.fromMs <= ms) found = e;
      else break;
    }
    return found;
  };
}

function allZones(zoneTimeline, symbol) {
  const byKey = new Map();
  for (const e of Array.isArray(zoneTimeline) ? zoneTimeline : []) {
    for (const z of normalizeOwnerZones(e?.negotiatedZones || [], symbol)) {
      const k = zoneKey(z.lo, z.hi);
      if (!byKey.has(k)) byKey.set(k, z);
    }
  }
  return [...byKey.values()].sort((a, b) => a.lo - b.lo || a.hi - b.hi);
}

const geom = (z) => ({ low: z.lo, high: z.hi, band: z.bufferPts });

/** Per zone: approach side before each bar and whether the bar touched (live alarm scan). */
export function scanZoneBars(zone, bars) {
  let side = "UNKNOWN";
  return bars.map((bar) => {
    const sideBefore = side;
    const band = approachBand(geom(zone), sideBefore);
    const touched = Boolean(band) && bar.high >= band.low && bar.low <= band.high;
    if (bar.close > zone.hi + zone.bufferPts) side = "ABOVE";
    else if (bar.close < zone.lo - zone.bufferPts) side = "BELOW";
    return { sideBefore, touched };
  });
}

const APPROACH = { ABOVE: "FROM_ABOVE", BELOW: "FROM_BELOW", UNKNOWN: "UNKNOWN" };

/**
 * All visits. Options:
 *   startFromMs / startToMs: only visits whose first bar STARTS in [from, to)
 *   (e.g. one contract's front-month window). Earlier bars still seed the
 *   approach side.
 * Returns { visits, skipped: { zoneNotInFileAtStart, outsideWindow } }.
 */
export function findVisits({ bars = [], zoneTimeline = [], symbol = "ES", startFromMs = null, startToMs = null, asOf = null } = {}) {
  const b = normalizeBars(bars, asOf);
  const zonesAt = buildZoneLookup(zoneTimeline, symbol);
  const visits = [];
  const skipped = { zoneNotInFileAtStart: 0, outsideWindow: 0 };
  for (const zone of allZones(zoneTimeline, symbol)) {
    const key = zoneKey(zone.lo, zone.hi);
    const rows = scanZoneBars(zone, b);
    let i = 0;
    while (i < rows.length) {
      if (!rows[i].touched) {
        i += 1;
        continue;
      }
      let j = i;
      while (j + 1 < rows.length && rows[j + 1].touched) j += 1;
      const first = b[i];
      const fileAtStart = zonesAt(first.closeMs);
      const inWindow =
        (startFromMs === null || first.startMs >= startFromMs) && (startToMs === null || first.startMs < startToMs);
      if (!inWindow) skipped.outsideWindow += 1;
      else if (!fileAtStart || !fileAtStart.keys.has(key)) skipped.zoneNotInFileAtStart += 1;
      else {
        visits.push({
          zoneLo: zone.lo,
          zoneHi: zone.hi,
          width: zone.width,
          bufferPts: zone.bufferPts,
          approach: APPROACH[rows[i].sideBefore] || "UNKNOWN",
          startIndex: i,
          endIndex: j,
          barsInVisit: j - i + 1,
          startMs: first.startMs,
          arrivalCloseMs: first.closeMs,
          lastBarCloseMs: b[j].closeMs,
          zoneFile: fileAtStart.label,
        });
      }
      i = j + 1;
    }
  }
  visits.sort((x, y) => x.startMs - y.startMs || x.zoneLo - y.zoneLo);
  return { visits, bars: b, skipped };
}

export { TEN_MIN_MS };
