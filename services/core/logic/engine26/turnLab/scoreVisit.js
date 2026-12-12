// services/core/logic/engine26/turnLab/scoreVisit.js
//
// Engine 26 Turn Lab: what happened after a visit started (research only).
// Window: the visit's first bar (known at its close, when the ES Master
// reading is taken) plus every completed 10m bar that closes within
// `horizonMinutes` of that close. Completed bars only.
//
// near edge = the edge price came from (zone top FROM_ABOVE, bottom FROM_BELOW)
// far edge  = the other edge
// TURNED: price moves back away on the approach side by >= max(turnMinPts,
//         turnWidthFrac x width) from the near edge, before any BROKE.
//         First bar: its CLOSE must be that far away (the bar's own extreme
//         may have been printed before it reached the zone). Later bars: the
//         bar's extreme on the approach side.
// BROKE:  a completed 10m close beyond the far edge by >= breakPts, before TURNED.
//         Same bar does both -> BROKE (order inside the bar is unknown; counted
//         against the turn, flagged sameBarConflict).
// STALLED: neither inside the window. INCOMPLETE: no event and the bars end
//         before the window does (excluded from rates).
// fadeMaxPts: best move in the turn direction from the near edge inside the
//         window (first bar: close; later bars: extreme). Negative = never back
//         to the near edge. againstMaxPts: worst move from the near edge
//         toward/through the zone (first bar: close; later: extreme).

export const TURN_LAB_DEFAULTS = Object.freeze({ turnMinPts: 15, turnWidthFrac: 0.5, breakPts: 2 });

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

export function scoreVisit(visit, bars, { horizonMinutes = 180, turnMinPts = 15, turnWidthFrac = 0.5, breakPts = 2 } = {}) {
  const base = { horizonMinutes, outcome: "UNSCORED", eventMs: null, minutesToEvent: null, fadeMaxPts: null, againstMaxPts: null, sameBarConflict: false };
  if (!visit || !Array.isArray(bars) || visit.approach === "UNKNOWN") return base;
  const fromAbove = visit.approach === "FROM_ABOVE";
  const dir = fromAbove ? 1 : -1;
  const near = fromAbove ? visit.zoneHi : visit.zoneLo;
  const far = fromAbove ? visit.zoneLo : visit.zoneHi;
  const width = visit.zoneHi - visit.zoneLo;
  const turnPts = Math.max(turnMinPts, turnWidthFrac * width);
  const t0 = visit.arrivalCloseMs;
  const windowEnd = t0 + horizonMinutes * 60 * 1000;

  let outcome = null;
  let eventMs = null;
  let conflict = false;
  let fade = -Infinity;
  let against = -Infinity;
  for (let k = visit.startIndex; k < bars.length; k++) {
    const bar = bars[k];
    if (bar.closeMs > windowEnd) break;
    const first = k === visit.startIndex;
    const favPrice = first ? bar.close : fromAbove ? bar.high : bar.low;
    const advPrice = first ? bar.close : fromAbove ? bar.low : bar.high;
    const fav = dir * (favPrice - near);
    fade = Math.max(fade, fav);
    against = Math.max(against, dir * (near - advPrice));
    if (outcome) continue;
    const turned = fav >= turnPts;
    const broke = dir * (far - bar.close) >= breakPts;
    if (broke) {
      outcome = "BROKE";
      conflict = turned;
      eventMs = bar.closeMs;
    } else if (turned) {
      outcome = "TURNED";
      eventMs = bar.closeMs;
    }
  }
  if (!outcome) {
    const lastClose = bars.length ? bars[bars.length - 1].closeMs : -Infinity;
    outcome = lastClose < windowEnd ? "INCOMPLETE" : "STALLED";
  }
  return {
    horizonMinutes,
    turnPts: r2(turnPts),
    outcome,
    eventMs,
    minutesToEvent: eventMs === null ? null : Math.round((eventMs - t0) / 60000),
    fadeMaxPts: r2(fade),
    againstMaxPts: r2(against),
    sameBarConflict: conflict,
  };
}
