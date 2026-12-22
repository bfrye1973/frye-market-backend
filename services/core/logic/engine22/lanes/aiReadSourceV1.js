// Where the two-lane cards get the latest Wave Reader AI summary (set once by server.js; null when the reader switch is off).
// Read only: shown beside the bot lane's code count, never instead of it. No AI call is made here.
let source = null;
export function setAiReadSourceV1(fn) { source = typeof fn === "function" ? fn : null; }
export function latestAiWaveReadV1() { try { return source ? source() ?? null : null; } catch { return null; } }
