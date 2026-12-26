// Engine 3 WAVE CHARTS — the separate picture set for the Engine 22 AI bot (owner Dec 25 2026).
// Own switch (ENGINE3_WAVE_CHARTS_ENABLED, default OFF), own data calls, own files. Engine 3's three pictures are not touched.
// Pictures only describe: no advice, no permission, no effect on trades.

export const WAVE_CHARTS_VERSION = "engine3.waveCharts.v1";

// How far back is counted in CANDLES or TRADING DAYS, never clock days, so a weekend or holiday never shortens a chart.
export const WAVE_CHARTS = Object.freeze({
  wave4h: { tf: "4h", sessions: 30, title: "4-HOUR · 6 WEEKS" },
  wave1h: { tf: "1h", sessions: 15, title: "1-HOUR · 3 WEEKS" },
  wave15m: { tf: "15m", sessions: 5, title: "15-MINUTE · 5 TRADING DAYS" },
  wave10m: { tf: "10m", bars: 180, title: "10-MINUTE · 30 HOURS OF TRADING" },
});
export const WAVE_CHART_NAMES = Object.freeze(Object.keys(WAVE_CHARTS));

// Degrees drawn, biggest first. Colours are Engine 22's own chart colours (buildWaveOverlayV1 DEGREE_COLORS).
export const DEGREES = Object.freeze([
  { key: "minute", name: "MINUTE", color: "#ef4444", width: 3 },
  { key: "micro", name: "MICRO", color: "#e5e7eb", width: 2 },
  { key: "submicro", name: "SUBMICRO", color: "#84cc16", width: 2 },
]);

export const SIZE = Object.freeze({ width: 1560, height: 900 });

const ON = new Set(["yes", "true", "on", "1"]);
export const waveChartsEnabled = (env = process.env) => ON.has(String(env?.ENGINE3_WAVE_CHARTS_ENABLED ?? "").trim().toLowerCase());
