// services/core/logic/futuresMeter/esMasterHistory.js
//
// ES Master history (owner Dec 12 2026): the ES Master meter reading every 10 minutes, rebuilt from
// saved ES bars with the live formula (computeEsMeterFromBars), for the chart's "ES Master" line.
// DISPLAY ONLY: nothing here feeds an engine or a trade.
//
// At each 10m close T the meter sees what the live route saw at T: every completed bar of each
// timeframe plus the bar still forming at T, built from the 10m bars completed by T.
// Checked against 394 saved live readings Nov 29 - Dec 11 2026 (every 30 min): median 0.23 pts,
// 90% within 1.95 pts, same color 96.4% (before the daily-session fix: 0.66 / 2.34 / 95.4%).
// What is left is mostly timing: the live meter also counts the 10m bar still forming when it was read.

import { computeEsMeterFromBars, TF_CONFIG } from "./esMarketMeterCore.js";

export const ES_MASTER_HISTORY_VERSION = "esMasterHistory.v4"; // v4: finished 10m candles only (Dec 31 2026); v3: daily session timing + back-adjusted rolls, from Jun 23
export const TF_SEC = Object.freeze({ "10m": 600, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400 });
export const DEFAULT_HISTORY_FROM = "2026-06-23T00:00:00Z"; // owner Dec 12: six months, across the Sep roll (esContinuousBars.js)

/** Band as the owner reads it: under 50 RED, 50 to under 60 YELLOW, 60 and up GREEN (owner Dec 26 2026; green was 62). */
export function esMasterBand(score) {
  if (!Number.isFinite(score)) return null;
  if (score < 50) return "RED";
  if (score < 60) return "YELLOW";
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

// Polygon labels an ES daily bar with 00:00 UTC of the day its session OPENS (17:00 Chicago): the bar
// labelled Wed 00:00 UTC is the Thursday session (Wed 17:00 CT -> Thu 16:00 CT). Taken at face value,
// that bar looked "completed" up to a day early (lookahead) and the forming day was built from the
// wrong 10m bars. Re-time each daily bar to its real session open (owner check Dec 12 2026).
const CHICAGO = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
export function dailySessionOpenSec(labelSec) {
  if (labelSec % 86400 !== 0) return labelSec; // not a 00:00 UTC label: leave as is
  const target = (labelSec + 17 * 3600) * 1000; // 17:00 on the label date, as if UTC
  const parts = Object.fromEntries(CHICAGO.formatToParts(new Date(target)).filter((x) => x.type !== "literal").map((x) => [x.type, x.value]));
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.floor((target + (target - shown)) / 1000);
}

/** Normalized bars for esMasterAt: sorted, de-duplicated, daily bars re-timed to their session open. */
export function prepareBars(barsByTf) {
  const out = {};
  for (const tf of Object.keys(TF_SEC)) out[tf] = normalizeBars(barsByTf?.[tf]);
  out["1d"] = out["1d"].map((b) => ({ ...b, time: dailySessionOpenSec(b.time) }));
  return out;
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
export function esMasterAt(barsByTf, t, opts = {}) {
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
    if (win.length < limit) short.push(tf); // fewer bars than the live window: reading is approximate
    windows[tf] = win.length >= 30 ? win : undefined;
  }
  const r = computeEsMeterFromBars(windows, opts);
  const master = Number.isFinite(r?.master?.score) ? r.master.score : null;
  const lights = Object.fromEntries(Object.entries(r?.lights || {}).map(([tf, l]) => [tf, Number.isFinite(l?.score) ? l.score : null]));
  return { master, band: esMasterBand(master), short, lights };
}

function rowAt(bars, t, opts = {}) {
  const m = esMasterAt(bars, t, opts);
  if (m.master === null) return null;
  return { time: t, master: m.master, band: m.band, ...(m.short.length ? { approx: m.short } : {}) };
}

/**
 * Readings at every completed 10m close from fromSec to the last 10m bar completed by `nowSec`.
 * The bar feed also returns the candle still forming: it gets no reading until it has closed.
 * Pass the time taken BEFORE the bars were fetched, so a candle that closes during the fetch waits too.
 * Points after `after` only (for incremental updates).
 */
export function buildEsMasterHistory(barsByTf, { fromSec, after = -Infinity, noVolume = false, nowSec = Date.now() / 1000 } = {}) {
  const bars = prepareBars(barsByTf);
  const rows = [];
  for (const b of bars["10m"]) {
    const t = b.time + TF_SEC["10m"];
    if (t < fromSec || t <= after || t > nowSec) continue;
    const r = rowAt(bars, t, { noVolume });
    if (r) rows.push(r);
  }
  return rows;
}

/** Same rows as buildEsMasterHistory, yielding to the event loop every `chunk` rows (server use). */
export async function buildEsMasterHistoryAsync(barsByTf, { fromSec, after = -Infinity, chunk = 100, noVolume = false, nowSec = Date.now() / 1000 } = {}) {
  const bars = prepareBars(barsByTf);
  const rows = [];
  let n = 0;
  for (const b of bars["10m"]) {
    const t = b.time + TF_SEC["10m"];
    if (t < fromSec || t <= after || t > nowSec) continue;
    const r = rowAt(bars, t, { noVolume });
    if (r) rows.push(r);
    if (++n % chunk === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  return rows;
}

/** Rows rebuilt on every refresh (1 hour), so a candle that arrived late or was corrected repairs itself. */
export const REBUILD_ROWS = 6;

/** `after` for a refresh: the last saved row that is kept as is; -Infinity rebuilds everything. */
export function rebuildAfter(rows, n = REBUILD_ROWS) {
  return rows.length > n ? rows[rows.length - 1 - n].time : -Infinity;
}

/** Saved rows with the fresh ones on top: one row per time, in order. A row the feed no longer covers is kept. */
export function mergeRows(have, fresh) {
  if (!fresh.length) return have;
  const byTime = new Map(have.map((r) => [r.time, r]));
  for (const r of fresh) byTime.set(r.time, r);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}
