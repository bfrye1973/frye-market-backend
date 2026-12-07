// Engine 28 Backtester — Bitcoin shock vs Engine 22 count breaks (#446). Research only.
// Pure functions. No network, no app imports, no order/flag/env access.
//
// Bars: { time (bar START, unix seconds), open, high, low, close }.
// No lookahead: a bar's close is known only at time + tfSec. Every "price at t" read uses the last
// bar whose END is <= t.

export const H = 3600;

/** Last close known at t (bar end <= t). Returns { price, at } or null. */
export function priceAt(bars, t, tfSec) {
  let lo = 0, hi = bars.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time + tfSec <= t) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (best < 0) return null;
  return { price: bars[best].close, at: bars[best].time + tfSec };
}

/**
 * % change over the window ending at t. The last known close stands for the price while a market is
 * closed (ES weekend) or has no trades (thin CME BTC hours). Reads older than maxStaleSec (default
 * 72h, longer than a weekend) return null, so a real feed gap shows as missing, not as a fake zero.
 */
export function pctChange(bars, t, windowSec, tfSec, maxStaleSec = 72 * H) {
  const now = priceAt(bars, t, tfSec);
  const then = priceAt(bars, t - windowSec, tfSec);
  if (!now || !then) return null;
  if (t - now.at > maxStaleSec || t - windowSec - then.at > maxStaleSec) return null;
  return ((now.price - then.price) / then.price) * 100;
}

/** Point change (for VIX). Same staleness rule. */
export function pointChange(bars, t, windowSec, tfSec, maxStaleSec = 72 * H) {
  const now = priceAt(bars, t, tfSec);
  const then = priceAt(bars, t - windowSec, tfSec);
  if (!now || !then) return null;
  if (t - now.at > maxStaleSec || t - windowSec - then.at > maxStaleSec) return null;
  return now.price - then.price;
}

export function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3 || ys.length !== n) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/**
 * Rolling BTC-ES correlation of 1h returns over the window ending at t (default 3 days).
 * Uses only 1h bars that ended by t, joined on the same bar start, and only consecutive joined
 * hours exactly 1h apart (true 1h returns in both markets). Returns { r, n }.
 */
export function rollingCorr(esBars1h, btcBars1h, t, windowSec = 72 * H) {
  const inWin = (b) => b.time + H <= t && b.time >= t - windowSec - H;
  const btc = new Map(btcBars1h.filter(inWin).map((b) => [b.time, b.close]));
  const joined = esBars1h.filter(inWin).filter((b) => btc.has(b.time)).map((b) => ({ time: b.time, es: b.close, btc: btc.get(b.time) }));
  const xs = [], ys = [];
  for (let i = 1; i < joined.length; i++) {
    if (joined[i].time - joined[i - 1].time !== H) continue;
    xs.push(joined[i].btc / joined[i - 1].btc - 1);
    ys.push(joined[i].es / joined[i - 1].es - 1);
  }
  return { r: pearson(xs, ys), n: xs.length };
}

/** BTC move "against the count" = toward the count's kill side. Positive = adverse. */
export function adverse(pct, killSide) {
  if (pct == null) return null;
  return killSide === "DOWN" ? -pct : pct;
}

/**
 * Walk the count's live window [start, end] in steps (default 10 min) using only data known at each
 * step. Returns the largest adverse BTC 24h move, and for each threshold the first time it was reached.
 */
export function liveWindowShock(btcBars, start, end, killSide, thresholds, { tfSec = 600, stepSec = 600, windowSec = 24 * H } = {}) {
  let maxAdv = null, maxAt = null;
  const firstAt = Object.fromEntries(thresholds.map((x) => [x, null]));
  for (let t = start; t <= end; t += stepSec) {
    const a = adverse(pctChange(btcBars, t, windowSec, tfSec), killSide);
    if (a == null) continue;
    if (maxAdv == null || a > maxAdv) { maxAdv = a; maxAt = t; }
    for (const x of thresholds) if (firstAt[x] == null && a >= x) firstAt[x] = t;
  }
  // The end point itself (end may not sit on a step).
  const aEnd = adverse(pctChange(btcBars, end, windowSec, tfSec), killSide);
  if (aEnd != null) {
    if (maxAdv == null || aEnd > maxAdv) { maxAdv = aEnd; maxAt = end; }
    for (const x of thresholds) if (firstAt[x] == null && aEnd >= x) firstAt[x] = end;
  }
  return { maxAdv, maxAt, firstAt };
}

/** Measures for one event at its anchor time T (kill observed, or expected move reached). */
export function measureEvent(ev, data, thresholds) {
  const T = ev.anchorUtc;
  const out = { id: ev.id, outcome: ev.outcome, killSide: ev.killSide, T };
  for (const w of [4, 12, 24]) {
    out[`btc${w}`] = pctChange(data.btc10m, T, w * H, 600);
    out[`es${w}`] = pctChange(data.es10m, T, w * H, 600);
  }
  out.corr = rollingCorr(data.es1h, data.btc1h, T);
  out.vix24 = data.vix1h ? pointChange(data.vix1h, T, 24 * H, H) : null;
  out.adv24 = adverse(out.btc24, ev.killSide);
  out.live = liveWindowShock(data.btc10m, ev.startUtc, T, ev.killSide, thresholds);
  return out;
}

/**
 * 2x2 for one threshold. view "atT": adverse BTC 24h at the anchor time >= x.
 * view "live": adverse BTC 24h >= x at any time in the count's live window (decision-time data only).
 */
export function table2x2(measures, x, view) {
  const t = { shockBroke: 0, shockWorked: 0, calmBroke: 0, calmWorked: 0, missing: 0 };
  for (const m of measures) {
    const a = view === "live" ? m.live.maxAdv : m.adv24;
    if (a == null) { t.missing++; continue; }
    const shock = a >= x;
    const broke = m.outcome === "BROKE";
    if (shock && broke) t.shockBroke++;
    else if (shock) t.shockWorked++;
    else if (broke) t.calmBroke++;
    else t.calmWorked++;
  }
  const breaks = t.shockBroke + t.calmBroke;
  const shocks = t.shockBroke + t.shockWorked;
  const calms = t.calmBroke + t.calmWorked;
  return {
    ...t,
    breakRateWithShock: shocks ? t.shockBroke / shocks : null,
    breakRateNoShock: calms ? t.calmBroke / calms : null,
    breaksFlagged: breaks ? t.shockBroke / breaks : null,
    falseAlarms: t.shockWorked,
  };
}

/** One-sided Fisher exact p for "breaks are more common with a shock" (a=shockBroke, b=shockWorked, c=calmBroke, d=calmWorked). */
export function fisherOneSided(a, b, c, d) {
  const lf = (n) => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
  const r1 = a + b, r2 = c + d, c1 = a + c, n = a + b + c + d;
  const pOf = (x) => Math.exp(lf(r1) + lf(r2) + lf(c1) + lf(n - c1) - lf(n) - lf(x) - lf(r1 - x) - lf(c1 - x) - lf(r2 - c1 + x));
  let p = 0;
  for (let x = a; x <= Math.min(r1, c1); x++) if (r2 - c1 + x >= 0) p += pOf(x);
  return Math.min(1, p);
}

/** Lead of the first BTC threshold crossing before the kill, in hours (positive = BTC first). */
export function leadHours(m, x) {
  const f = m.live.firstAt[x];
  if (f == null) return null;
  return (m.T - f) / H;
}

/**
 * Context: how often BTC made a |24h| move >= x, counted as distinct UTC days, using 1h bars.
 */
export function shockDays(btcBars1h, x, fromT, toT) {
  const days = new Set();
  for (const b of btcBars1h) {
    const t = b.time + H;
    if (t < fromT || t > toT) continue;
    const p = pctChange(btcBars1h, t, 24 * H, H);
    if (p != null && Math.abs(p) >= x) days.add(new Date(t * 1000).toISOString().slice(0, 10));
  }
  return [...days].sort();
}

export const fmtPct = (v, d = 1) => (v == null ? "n/a" : `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`);
export const fmtNum = (v, d = 2) => (v == null ? "n/a" : `${v >= 0 ? "+" : ""}${v.toFixed(d)}`);
export function fmtAz(t) {
  const d = new Date((t - 7 * H) * 1000).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 16)} AZ`;
}
