// Engine 22 WAVE READER AI + WAVE OVERLAY — switches and settings. Both default OFF (research / display only).
//   ENGINE22_WAVE_OVERLAY_ENABLED   Engine 22 wave layer on Engine 3's shared pictures (off = pictures byte-identical).
//   ENGINE22_WAVE_READER_ENABLED    the AI Wave Reader (needs ANTHROPIC_API_KEY, Render env only).
//   ENGINE22_WAVE_READER_MODEL      default = Engine 3 Chart Reader's model (claude-sonnet-5-5).
//   ENGINE22_WAVE_READER_MAX_PER_DAY (300), ENGINE22_WAVE_READER_MAX_USD_PER_DAY (20; owner 12/14: the $75 org spend limit was
//   hit 12/14 03:01 AZ and every AI reader failed): a cap hit sends ONE phone alert that day.
//   ENGINE22_WAVE_READER_OFF_HOURS_MIN (30): 10m-close reads outside the regular session only every N minutes.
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
    maxUsdPerDay: posNum(env?.ENGINE22_WAVE_READER_MAX_USD_PER_DAY, 20),
    timeoutMs: posNum(env?.ENGINE22_WAVE_READER_TIMEOUT_MS, 240000),
    pollMs: posNum(env?.ENGINE22_WAVE_READER_POLL_MS, 30000),
    // Owner 12/14 09:19 AZ ("set it up for what u just said"): 10m closes are read every 10 min in the regular session
    // (Mon-Fri 09:30-16:00 New York = 07:30-14:00 AZ winter, 06:30-13:00 summer) and every ENGINE22_WAVE_READER_OFF_HOURS_MIN (30) min otherwise. Event reads (status change,
    // gate emergency, stand-down extreme, Engine 3 wake) are never slowed.
    offHoursEveryMin: posNum(env?.ENGINE22_WAVE_READER_OFF_HOURS_MIN, 30),
  };
}
