// services/core/logic/futuresMeter/esMasterHistory.js
//
// ES Master history (owner Dec 12 2026): the ES Master meter reading every 10 minutes, rebuilt from
// saved ES bars with the live formula (computeEsMeterFromBars), for the chart's "ES Master" line.
// DISPLAY ONLY: nothing here feeds an engine or a trade.
//
// At each 10m close T the meter sees what the live route saw at T: every completed bar of each
// timeframe plus the bar still forming at T, built from the 10m bars completed by T.
// Checked against saved live readings Dec 1-10 2026: within 1-2 pts at 6 of 7 times.

import { computeEsMeterFromBars, TF_CONFIG } from "./esMarketMeterCore.js";

export const ES_MASTER_HISTORY_VERSION = "esMasterHistory.v2";
export const TF_SEC = Object.freeze({ "10m": 600, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400 });
export const DEFAULT_HISTORY_FROM = "2026-10-23T00:00:00Z"; // owner Dec 12: one more month (bars fetched with a longer look-back)

/** Band as the owner reads it: under 50 RED, 50 to under 62 YELLOW, 62 and up GREEN. */
export function esMasterBand(score) {
  if (!Number.isFinite(score)) return null;
  if (score < 50) return "RED";
  if (score < 62) return "YELLOW";
  return "GREEN";
}

const toSec = (t) => {
  const n = Number(t);
  return n > 1e11 ? Math.floor(n / 1000) : n;
};

export function normalizeBars(bars) {
  const byTime = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const time = toSec(b?.time);
    const o = Number(b?.open), h = Number(b?.high), l = Number(b?.low), c = Number(b?.close);
    if (![time, o, h, l, c].every(Number.isFinite)) continue;
    byTime.set(time, { time, open: o, high: h, low: l, close: c, volume: Number(b?.volume) || 0 });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

// Number of bars with time <= t (bars sorted by time).
function countAtOrBefore(bars, t) {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** ES Master as the live route would have shown it at time t (seconds). */
export function esMasterAt(barsByTf, t) {
  const ten = barsByTf["10m"] || [];
  const n10 = countAtOrBefore(ten, t - TF_SEC["10m"]); // 10m bars completed by t
  const windows = {};
  const short = [];
  for (const tf of Object.keys(TF_SEC)) {
    const limit = TF_CONFIG[tf].limit;
    let win;
    if (tf === "10m") {
      win = ten.slice(Math.max(0, n10 - limit), n10);
    } else {
      const bars = barsByTf[tf] || [];
      const i = countAtOrBefore(bars, t);
      const last = bars[i - 1];
      if (last && last.time + TF_SEC[tf] > t) {
        win = bars.slice(Math.max(0, i - 1 - limit), i - 1);
        const parts = [];
        for (let k = n10 - 1; k >= 0 && ten[k].time >= last.time; k -= 1) parts.unshift(ten[k]);
        if (parts.length) {
          win.push({
            time: last.time,
            open: parts[0].open,
            high: Math.max(...parts.map((p) => p.high)),
            low: Math.min(...parts.map((p) => p.low)),
            close: parts[parts.length - 1].close,
            volume: parts.reduce((a, p) => a + p.volume, 0),
          });
        }
        win = win.slice(-limit);
      } else {
        win = bars.slice(Math.max(0, i - limit), i);
      }
    }
    if (tf !== "1d" && win.length < limit) short.push(tf);
    windows[tf] = win.length >= 30 ? win : undefined;
  }
  const r = computeEsMeterFromBars(windows);
  const master = Number.isFinite(r?.master?.score) ? r.master.score : null;
  return { master, band: esMasterBand(master), short };
}

/**
 * Readings at every completed 10m close from fromSec to the last completed 10m bar.
 * Points after `after` only (for incremental updates).
 */
export function buildEsMasterHistory(barsByTf, { fromSec, after = -Infinity } = {}) {
  const bars = {};
  for (const tf of Object.keys(TF_SEC)) bars[tf] = normalizeBars(barsByTf?.[tf]);
  const rows = [];
  for (const b of bars["10m"]) {
    const t = b.time + TF_SEC["10m"];
    if (t < fromSec || t <= after) continue;
    const m = esMasterAt(bars, t);
    if (m.master === null) continue;
    rows.push({ time: t, master: m.master, band: m.band, ...(m.short.length ? { approx: m.short } : {}) });
  }
  return rows;
}
