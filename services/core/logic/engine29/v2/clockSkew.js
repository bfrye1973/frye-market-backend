// Engine 29 v2 — clock-skew tolerance for sources written by ANOTHER process
// with its own clock (issue #848, manager Dec 13 live finding).
//
// The build captures `now` when it starts; another job (e.g. the strategy
// snapshot job, every ~3 min) may stamp its file a few seconds later. A stamp
// up to SOURCE_CLOCK_SKEW_TOLERANCE_MS after `now` is accepted and labelled
// with `clockSkewMs`; beyond that it is still refused as "from the future".
// Not used for bars, Engine 18 per-minute records or the shared Engine 22
// reader (see the readers for why).

export const SOURCE_CLOCK_SKEW_TOLERANCE_MS = 60 * 1000;

// { future: true } when asOf is more than the tolerance after now; otherwise
// clockSkewMs (> 0 only when asOf is after now) and ageMs (never negative).
export function checkSourceClock(asOfMs, now, toleranceMs = SOURCE_CLOCK_SKEW_TOLERANCE_MS) {
  const skew = Number(asOfMs) - Number(now);
  if (skew > toleranceMs) return { future: true, clockSkewMs: skew, ageMs: null };
  return { future: false, clockSkewMs: Math.max(0, skew), ageMs: Math.max(0, -skew) };
}

export default checkSourceClock;
