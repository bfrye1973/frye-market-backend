// services/core/logic/futuresMeter/esMasterSignal.js
//
// ES Master Signal (owner Dec 27 2026): a shadow version of the ES Master line, shown side by side with
// it on the chart. DISPLAY ONLY: no engine or trade reads it.
// Two changes from ES Master, same formula otherwise (esMarketMeterCore.js):
//   1. closed candles only: the 30m / 1h / 4h / daily parts leave out the candle still forming;
//   2. smoothed: the signal is the average of the last 3 readings (30 minutes).
// Why: ES Master often changed colour at the end of a short burst (Dec 27 loss review: 28 of 45
// losing ES Master trades never went +5 pts their way). Colours and the 2-point buffer are drawn by
// the chart, the same as the ES Master line.

import { esMasterAt, prepareBars, TF_SEC } from "./esMasterHistory.js";

export const ES_MASTER_SIGNAL_VERSION = "esMasterSignal.v1";
export const SIGNAL_SMOOTH_READINGS = 3;

/** Closed-candle readings ({time, raw}) at every completed 10m close from fromSec, after `after`. */
export async function buildEsMasterSignalRawAsync(barsByTf, { fromSec, after = -Infinity, chunk = 100 } = {}) {
  const bars = prepareBars(barsByTf);
  const rows = [];
  let n = 0;
  for (const b of bars["10m"]) {
    const t = b.time + TF_SEC["10m"];
    if (t < fromSec || t <= after) continue;
    const m = esMasterAt(bars, t, { closedOnly: true });
    if (m.master !== null) rows.push({ time: t, raw: Math.round(m.master * 100) / 100 });
    if (++n % chunk === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  return rows;
}

/** Adds `signal` = average of the last n raw readings (fewer at the very start). */
export function smoothSignal(rows, n = SIGNAL_SMOOTH_READINGS) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < rows.length; i += 1) {
    sum += rows[i].raw;
    if (i >= n) sum -= rows[i - n].raw;
    const k = Math.min(n, i + 1);
    out.push({ time: rows[i].time, raw: rows[i].raw, signal: Math.round((sum / k) * 100) / 100 });
  }
  return out;
}
