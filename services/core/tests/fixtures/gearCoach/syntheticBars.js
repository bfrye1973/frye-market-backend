// Synthetic ES-like bars for Gear Coach tests. Deterministic (sine waves), no market data.
export const TF_SEC = Object.freeze({ "10m": 600, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400 });

/** n bars of timeframe tf ending with the bar that STARTS at lastStartSec. */
export function synthBars(tf, n, lastStartSec, { base = 7000, amp = 25, drift = 0.05, phase = 0 } = {}) {
  const step = TF_SEC[tf];
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const time = lastStartSec - (n - 1 - i) * step;
    const k = time / step;
    const mid = base + drift * k * (step / 600) + amp * Math.sin(k / 9 + phase) + (amp / 3) * Math.sin(k / 2.3 + phase);
    const open = Math.round((mid - 1.5 * Math.sin(k)) * 4) / 4;
    const close = Math.round((mid + 1.5 * Math.cos(k / 1.7)) * 4) / 4;
    const high = Math.max(open, close) + 2 + Math.abs(Math.sin(k / 3)) * 3;
    const low = Math.min(open, close) - 2 - Math.abs(Math.cos(k / 4)) * 3;
    out.push({ time, open, high: Math.round(high * 4) / 4, low: Math.round(low * 4) / 4, close, volume: 1000 + Math.round(500 * (1 + Math.sin(k / 5))) });
  }
  return out;
}
