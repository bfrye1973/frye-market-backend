// Engine 22 scanner: wick-extreme swing pivots from OHLC bars.
// Research only. No lookahead: only bars that have CLOSED at evaluationTimeMs are read,
// and a pivot exists only once its confirming bars are among those closed bars.
// Bars: {t (seconds), o, h, l, c}; also accepts time/open/high/low/close.

const num = x => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const AZ_OFFSET_SEC = 7 * 3600; // Arizona = UTC-7, no DST.

export function timeAz(tSec) {
  if (!Number.isFinite(tSec)) return null;
  return new Date((tSec - AZ_OFFSET_SEC) * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export function normalizeBar(bar) {
  const t = num(bar?.t ?? bar?.time ?? bar?.tSec);
  const o = num(bar?.o ?? bar?.open), h = num(bar?.h ?? bar?.high);
  const l = num(bar?.l ?? bar?.low), c = num(bar?.c ?? bar?.close);
  if (![t, o, h, l, c].every(v => v != null && v > 0)) return null;
  if (h < Math.max(o, c) || l > Math.min(o, c)) return null;
  return { t, o, h, l, c };
}

// Bar length in seconds. Never inferred from gaps between bars: one irregular gap (e.g. a
// session boundary) would make a forming bar look closed (lookahead). Default 300 (5m).
export const DEFAULT_BAR_SECONDS = 300;
export function resolveBarSeconds(explicit = null) {
  const v = Number(explicit);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_BAR_SECONDS;
}

// Sorted, de-duplicated, valid bars that have closed at evaluationTimeMs.
export function closedBars(bars, evaluationTimeMs, barSeconds = null) {
  if (!Array.isArray(bars)) return { bars: [], barSeconds: resolveBarSeconds(barSeconds) };
  const all = bars.map(normalizeBar).filter(Boolean).sort((a, b) => a.t - b.t)
    .filter((b, i, arr) => i === 0 || b.t > arr[i - 1].t);
  const sec = resolveBarSeconds(barSeconds);
  const now = Number(evaluationTimeMs);
  if (!Number.isFinite(now)) return { bars: [], barSeconds: sec };
  return { bars: all.filter(b => (b.t + sec) * 1000 <= now), barSeconds: sec };
}

export const DEFAULT_PIVOT_RULE = Object.freeze({ type: "BARS", left: 3, right: 3, minSwingPts: 0 });

function pivot(type, bar, index, confirmBar, sec) {
  return {
    type, price: type === "HIGH" ? bar.h : bar.l, index, t: bar.t, timeAz: timeAz(bar.t),
    confirmedAtT: confirmBar.t + sec, confirmedAtAz: timeAz(confirmBar.t + sec), wick: true,
  };
}

// Keep pivots alternating HIGH/LOW and moving the right way:
// - two same-type pivots in a row: keep the more extreme one;
// - an opposite pivot is kept only if it is beyond the last pivot in its own direction by at
//   least minSwingPts (signed: a HIGH must be ABOVE the LOW before it, a LOW BELOW the HIGH
//   before it). A wrong-way or too-small opposite pivot is dropped, so the more extreme
//   same-type pivot that follows replaces the last one.
function alternate(pivots, minSwingPts = 0) {
  const out = [];
  const min = Math.max(0, Number(minSwingPts) || 0);
  for (const p of pivots) {
    const last = out.at(-1);
    if (!last) { out.push(p); continue; }
    if (p.type === last.type) {
      const moreExtreme = p.type === "HIGH" ? p.price > last.price : p.price < last.price;
      if (moreExtreme) out[out.length - 1] = p;
      continue;
    }
    const signed = p.type === "HIGH" ? p.price - last.price : last.price - p.price;
    if (signed > 0 && signed >= min) out.push(p);
  }
  return out;
}

// BARS rule: bar i is a swing high when its high is above the `left` bars before it and
// not below the `right` bars after it (lows mirrored). Confirmed when bar i+right closes.
function barsRulePivots(bars, rule, sec) {
  const left = Math.max(1, Math.floor(rule.left ?? 3));
  const right = Math.max(1, Math.floor(rule.right ?? 3));
  const found = [];
  for (let i = left; i + right < bars.length; i++) {
    const b = bars[i];
    let isHigh = true, isLow = true;
    for (let k = i - left; k < i; k++) {
      if (bars[k].h >= b.h) isHigh = false;
      if (bars[k].l <= b.l) isLow = false;
    }
    for (let k = i + 1; k <= i + right; k++) {
      if (bars[k].h > b.h) isHigh = false;
      if (bars[k].l < b.l) isLow = false;
    }
    const confirm = bars[i + right];
    if (isHigh) found.push(pivot("HIGH", b, i, confirm, sec));
    if (isLow) found.push(pivot("LOW", b, i, confirm, sec));
  }
  return alternate(found, Number(rule.minSwingPts) || 0);
}

// REVERSAL rule: an extreme is a pivot once a later closed bar has reversed at least
// `points` from it (classic zigzag). Confirmed at the close of that reversing bar.
function reversalRulePivots(bars, rule, sec) {
  const pts = Number(rule.points);
  if (!(pts > 0) || !bars.length) return [];
  const out = [];
  let dir = null, extIdx = 0, hiIdx = 0, loIdx = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (dir == null) {
      if (b.h > bars[hiIdx].h) hiIdx = i;
      if (b.l < bars[loIdx].l) loIdx = i;
      if (bars[hiIdx].h - b.l >= pts && hiIdx < i) {
        out.push(pivot("HIGH", bars[hiIdx], hiIdx, b, sec)); dir = "DOWN"; extIdx = i;
      } else if (b.h - bars[loIdx].l >= pts && loIdx < i) {
        out.push(pivot("LOW", bars[loIdx], loIdx, b, sec)); dir = "UP"; extIdx = i;
      }
      continue;
    }
    if (dir === "UP") {
      if (b.h > bars[extIdx].h) extIdx = i;
      else if (bars[extIdx].h - b.l >= pts) { out.push(pivot("HIGH", bars[extIdx], extIdx, b, sec)); dir = "DOWN"; extIdx = i; }
    } else {
      if (b.l < bars[extIdx].l) extIdx = i;
      else if (b.h - bars[extIdx].l >= pts) { out.push(pivot("LOW", bars[extIdx], extIdx, b, sec)); dir = "UP"; extIdx = i; }
    }
  }
  return out;
}

// Returns { pivots, closedBarCount, barSeconds, rule, afterLastPivot }.
// afterLastPivot = high/low/close of closed bars after the last confirmed pivot (the
// unconfirmed leg in progress). It is NOT a pivot.
export function findWickPivots({ bars = [], evaluationTimeMs = null, rule = DEFAULT_PIVOT_RULE, barSeconds = null } = {}) {
  const { bars: closed, barSeconds: sec } = closedBars(bars, evaluationTimeMs, barSeconds);
  const r = { ...DEFAULT_PIVOT_RULE, ...(rule || {}) };
  const pivots = r.type === "REVERSAL" ? reversalRulePivots(closed, r, sec) : barsRulePivots(closed, r, sec);
  const last = pivots.at(-1);
  const tail = last ? closed.slice(last.index + 1) : [];
  const afterLastPivot = tail.length ? {
    high: Math.max(...tail.map(b => b.h)), low: Math.min(...tail.map(b => b.l)),
    lastClose: tail.at(-1).c, lastBarT: tail.at(-1).t, barCount: tail.length,
  } : null;
  return { pivots, closedBarCount: closed.length, barSeconds: sec, rule: r, afterLastPivot };
}
