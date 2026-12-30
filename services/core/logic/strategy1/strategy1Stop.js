// Strategy 1 — THE stop. One rule, one place (Brian, Dec 30 2026 14:05 AZ: "once price is taken. stop loss at 40 points of price taken").
// Stop = 40 points from the price we got in at: below it for a LONG, above it for a SHORT. The zone no longer sets it (that was 11 points
// past the far edge, Dec 21). Engine 8 sets it from the real fill (stopFromFill); before a fill, Engine 26B plans it from the planned entry
// and Engine 3 shows it from the GO price. 40.00 points is "40 or less" in Engine 7's size rule: 3 MES.
export const STRATEGY1_STOP_POINTS = 40;
export const STRATEGY1_TICK = 0.25;
export const STRATEGY1_STOP_RULE = "ENTRY_40_POINTS";
export const STRATEGY1_ID = "intraday_scalp@10m";

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** side "LONG" | "SHORT", entryPrice = the price we got in at. Null when either is unusable. Rounded toward the entry, never wider than 40. */
export function strategy1StopPrice(side, entryPrice, { points = STRATEGY1_STOP_POINTS, tick = STRATEGY1_TICK } = {}) {
  const s = String(side ?? "").trim().toUpperCase(), e = num(entryPrice), p = num(points), t = num(tick);
  if (!["LONG", "SHORT"].includes(s) || e === null || e <= 0 || p === null || p <= 0 || t === null || t <= 0) return null;
  const ticks = (s === "LONG" ? e - p : e + p) / t;
  return Number(((s === "LONG" ? Math.ceil(ticks - 1e-9) : Math.floor(ticks + 1e-9)) * t).toFixed(2));
}

/**
 * The ticket with its stop set from the real fill: the ticket's own stop and every copy of the plan's stop on it. Returns a new ticket;
 * the input is never changed. Null when there is no valid stop (then there is no fill).
 */
export function stopFromFill(ticket, direction, fillPrice) {
  const stop = strategy1StopPrice(direction, fillPrice);
  if (stop === null || !ticket || typeof ticket !== "object") return null;
  const distance = Math.round(Math.abs(fillPrice - stop) * 100) / 100, planned = num(ticket.stop?.price);
  const PRICE = new Set(["officialStopPrice", "sharedProtectiveStopPrice"]);
  const walk = (o) => {
    if (Array.isArray(o)) return o.map(walk);
    if (!o || typeof o !== "object") return o;
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, PRICE.has(k) ? stop : k === "officialStopDistancePoints" ? distance : walk(v)]));
  };
  return { ...walk(ticket), stop: { ...(ticket.stop ?? {}), price: stop, distancePoints: distance, rule: STRATEGY1_STOP_RULE, plannedPrice: planned } };
}
