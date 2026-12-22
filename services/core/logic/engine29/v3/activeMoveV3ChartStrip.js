// Engine 29 Active Move v3 — chart strip data (SHADOW, display only).
// Reads the saved v3 memory (current Globex session) and returns the state
// changes so the chart can paint one colored block per finished 10m candle.
// Evidence only: no buy / sell words, no trading authority.
import { ACTIVE_MOVE_V3_COLOURS } from "./esActiveMoveV3.js";

const STALE_MS = 10 * 60 * 1000;
const toMs = (x) => (typeof x === "string" ? Date.parse(x) : Number(x));

export function buildActiveMoveV3ChartStrip(memory, { from = null, to = null, now = Date.now() } = {}) {
  if (!memory || !Array.isArray(memory.transitions) || !memory.machine) {
    return { available: false, reason: "NO_V3_MEMORY_YET", colours: ACTIVE_MOVE_V3_COLOURS };
  }
  const savedMs = toMs(memory.savedAt);
  const inWindow = (t) => {
    const ms = toMs(t.at);
    return Number.isFinite(ms) && (from === null || ms >= from) && (to === null || ms <= to);
  };
  const m = memory.machine;
  return {
    available: true,
    shadowOnly: true,
    contract: memory.contract || null,
    savedAt: memory.savedAt || null,
    stale: !Number.isFinite(savedMs) || now - savedMs > STALE_MS,
    sessionStart: m.sessionStart || null,
    current: {
      state: m.state || null,
      since: m.since || null,
      box: m.box ? { high: m.box.high, low: m.box.low } : null,
    },
    // Each change: the state holds from `at` (the close of the 10m/30m candle that caused it).
    transitions: memory.transitions.filter(inWindow).map((t) => ({
      at: t.at, from: t.from, to: t.to, rule: t.rule, timeframe: t.timeframe, close: t.close, box: t.box || null,
    })),
    colours: ACTIVE_MOVE_V3_COLOURS,
  };
}

export default buildActiveMoveV3ChartStrip;
