// Strategy 1 or Strategy 2? The ES Master line on the 30-minute chart (docs/engines/ENGINE3.md §0; Brian, Dec 30 2026 14:16, 14:21).
// Yellow = Strategy 1 trades. Red or green = Strategy 2's turn: Strategy 1 takes no new trade, and an open one gets out only if the
// line turned against it. Same readings and same colour rules as his chart line (Engine 19). Pure except readEsMasterRows.
const MIN = 60000, HALF_HOUR = 30 * MIN;
/** Brian's numbers, Dec 30 2026 11:04. A colour holds until its own "off" number. */
export const ES_MASTER_BANDS = Object.freeze({ redUnder: 48, redUntil: 50, greenOver: 61, greenUntil: 59 });

const fin = (x) => typeof x === "number" && Number.isFinite(x);
export function nextColor(prev, x, b = ES_MASTER_BANDS) {
  if (x < b.redUnder || (prev === "RED" && x < b.redUntil)) return "RED";
  if (x > b.greenOver || (prev === "GREEN" && x >= b.greenUntil)) return "GREEN";
  return "YELLOW";
}

/** The last finished 30-minute candle: the latest completed 10m candle that closed on the hour or half hour (its close time), or null. */
export const last30mCloseMs = (ten) => { for (let i = (ten?.length ?? 0) - 1; i >= 0; i--) if (ten[i].closeTimeMs % HALF_HOUR === 0) return ten[i].closeTimeMs; return null; };

/**
 * The line at one finished 30-minute close.
 * @param rows     the ES Master history [{ time (sec, a 10-minute close), master }]
 * @param closeMs  last30mCloseMs(...)
 * @returns {{ ok, color, reading, atMs, reason }} ok false = not known yet: no new trade, and no exit because of it
 */
export function esMasterLineAt(rows, closeMs) {
  const no = (reason) => ({ ok: false, color: null, reading: null, atMs: closeMs ?? null, reason });
  if (!fin(closeMs)) return no("NO_FINISHED_30M_CANDLE");
  const a = (Array.isArray(rows) ? rows : []).filter((r) => fin(r?.time) && fin(r?.master)).sort((x, y) => x.time - y.time);
  let color = null, last = null, later = false;
  for (const r of a) { if (r.time * 1000 > closeMs) { later = true; break; } color = nextColor(color, r.master); last = r; }
  if (!last) return no("ES_MASTER_NOT_READ");
  const lateMin = (closeMs - last.time * 1000) / MIN;
  // the reading of that very close; an older one only when a newer reading proves this one never came, and at most 20 minutes old
  if (lateMin !== 0 && !(later && lateMin <= 20)) return no("ES_MASTER_READING_NOT_IN_YET");
  return { ok: true, color, reading: last.master, atMs: closeMs, reason: null };
}

/** Did the line turn against this open trade? Only a 30-minute candle that finished after the entry counts. */
export function lineAgainstTrade(line, { direction, entryMs }) {
  const d = String(direction ?? "").toUpperCase();
  return line?.ok === true && fin(entryMs) && line.atMs > entryMs && ((d === "LONG" && line.color === "RED") || (d === "SHORT" && line.color === "GREEN"));
}

/** The readings from our own history route (asking also makes it refresh): the last ~6 days, or since `fromMs` for a backtest. [] when it cannot be read. */
export async function readEsMasterRows({ env = process.env, fetchImpl = globalThis.fetch, nowMs = Date.now(), fromMs = nowMs - 6 * 86400e3, timeoutMs = 8000 } = {}) {
  const base = String(env.CORE_BASE_URL || `http://127.0.0.1:${Number(env.PORT) || 8080}`).replace(/\/+$/, "");
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/api/v1/futures/es-master-history?from=${new Date(fromMs).toISOString()}`, { headers: { accept: "application/json" }, signal: ac.signal });
    const j = res.ok ? await res.json() : null;
    return Array.isArray(j?.rows) ? j.rows : [];
  } catch { return []; } finally { clearTimeout(t); }
}
