// Engine 22 WAVE READER AI + WAVE OVERLAY — switches and settings. Both default OFF (research / display only).
//   ENGINE22_WAVE_OVERLAY_ENABLED   Engine 22 wave layer on Engine 3's shared pictures (off = pictures byte-identical).
//   ENGINE22_WAVE_READER_ENABLED    the AI Wave Reader (needs ANTHROPIC_API_KEY, Render env only).
//   ENGINE22_WAVE_READER_MODEL      default = Engine 3 Chart Reader's model (claude-sonnet-5-5).
//   ENGINE22_WAVE_READER_MAX_PER_DAY (300), ENGINE22_WAVE_READER_MAX_USD_PER_DAY (50): runaway caps only (owner 12/10 17:16 AZ:
//   "do not worry how much it's going to cost").
// Never creates permission, never changes labels / anchors, never trades.

const ON = new Set(["yes", "true", "on", "1"]);
const isOn = (v) => ON.has(String(v ?? "").trim().toLowerCase());

export const waveOverlayEnabled = (env = process.env) => isOn(env?.ENGINE22_WAVE_OVERLAY_ENABLED);
export const waveReaderEnabled = (env = process.env) => isOn(env?.ENGINE22_WAVE_READER_ENABLED);

const posNum = (v, d) => { const n = Number(v); return String(v ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? n : d; };

export function waveReaderSettings(env = process.env) {
  const effort = String(env?.ENGINE22_WAVE_READER_EFFORT || "").toLowerCase();
  return {
    enabled: waveReaderEnabled(env),
    keyPresent: !!env?.ANTHROPIC_API_KEY,
    // Same default as the Engine 3 Chart Reader (routes/engine3ChartReader.js), unless Engine 3's own override is set.
    model: String(env?.ENGINE22_WAVE_READER_MODEL || env?.ENGINE3_CHART_READER_MODEL || "claude-sonnet-5-5"),
    effort: ["low", "medium", "high"].includes(effort) ? effort : "high",
    maxPerDay: posNum(env?.ENGINE22_WAVE_READER_MAX_PER_DAY, 300),
    maxUsdPerDay: posNum(env?.ENGINE22_WAVE_READER_MAX_USD_PER_DAY, 50),
    timeoutMs: posNum(env?.ENGINE22_WAVE_READER_TIMEOUT_MS, 240000),
    pollMs: posNum(env?.ENGINE22_WAVE_READER_POLL_MS, 30000),
  };
}
