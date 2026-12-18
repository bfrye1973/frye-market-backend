// Engine 3 v8 — checks every AI call before it is saved or shown. Pure.
//   * One JSON object; `call` must be one of the choices the cage allowed at that moment — anything else -> WAIT (INVALID_CHOICE).
//   * No answer / not JSON -> WAIT (REJECTED).
//   * Exception calls (LONG_HOLDING_ABOVE_ZONE / SHORT_HOLDING_BELOW_ZONE) map to LONG / SHORT with `exception` set.

const EXCEPTION_SIDE = { LONG_HOLDING_ABOVE_ZONE: "LONG", SHORT_HOLDING_BELOW_ZONE: "SHORT" };
const CONF = new Set(["LOW", "MEDIUM", "HIGH"]);

export function extractJson(text) {
  const s = String(text || "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

/** @returns {{ ok, status: "OK"|"INVALID_CHOICE"|"REJECTED", call, side, exception, read, reasons }} */
export function checkCall(text, choices) {
  const j = extractJson(text);
  if (!j || typeof j !== "object") return { ok: false, status: "REJECTED", call: "WAIT", side: null, exception: null, read: null, reasons: ["NOT_JSON"] };
  const raw = String(j.call ?? "").trim().toUpperCase();
  const allowed = new Set((choices || ["WAIT"]).map((c) => String(c).toUpperCase()));
  const read = {
    reason: String(j.reason ?? "").slice(0, 1200), engine22: String(j.engine22 ?? "").slice(0, 300), zone: String(j.zone ?? "").slice(0, 300),
    candles: String(j.candles ?? "").slice(0, 300), rulesUsed: Array.isArray(j.rulesUsed) ? j.rulesUsed.map(String).slice(0, 10) : [],
    confidence: CONF.has(String(j.confidence ?? "").toUpperCase()) ? String(j.confidence).toUpperCase() : null, changeMyMind: String(j.changeMyMind ?? "").slice(0, 300),
  };
  if (!allowed.has(raw)) return { ok: false, status: "INVALID_CHOICE", call: "WAIT", side: null, exception: null, read, reasons: [`ANSWERED_${raw || "NOTHING"}_NOT_IN_CHOICES`] };
  const side = raw === "LONG" || raw === "SHORT" ? raw : EXCEPTION_SIDE[raw] ?? null;
  return { ok: true, status: "OK", call: side ?? "WAIT", side, exception: EXCEPTION_SIDE[raw] ? raw : null, read, reasons: [] };
}
