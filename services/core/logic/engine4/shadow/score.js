// Engine 4 shadow — scoring one day (pure). Shadow GOs and v8's own confirmations, per visit, against ES 1m bars.
// Completed bars after the signal only. "Right" = +4 pts in the signal's direction before -4 pts within 60 min.

const DIR = { BUYERS: 1, SELLERS: -1 };
const RIGHT_PTS = 4;
const r2 = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const azTime = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(11, 16);

/** Outcome of a signal at atMs, price p, side, using 1m bars ({time sec, open, high, low, close}). */
export function outcome(bars1m, atMs, price, side) {
  const d = DIR[side];
  const after = bars1m.filter((b) => b.time * 1000 >= atMs && b.time * 1000 < atMs + 60 * 60_000).sort((a, b) => a.time - b.time);
  if (!d || !Number.isFinite(price) || !after.length) return { after10: null, after30: null, after60: null, best60: null, worst60: null, result: "NO_DATA" };
  const closeAt = (min) => { const upto = after.filter((b) => b.time * 1000 + 60_000 <= atMs + min * 60_000); return upto.length ? r2((upto[upto.length - 1].close - price) * d) : null; };
  let best = -Infinity, worst = Infinity, result = "FLAT";
  for (const b of after) {
    const fav = ((d > 0 ? b.high : b.low) - price) * d, adv = ((d > 0 ? b.low : b.high) - price) * d;
    // within one bar, count the adverse side first (conservative)
    if (result === "FLAT" && adv <= -RIGHT_PTS) result = "WRONG";
    if (result === "FLAT" && fav >= RIGHT_PTS) result = "RIGHT";
    best = Math.max(best, fav); worst = Math.min(worst, adv);
  }
  return { after10: closeAt(10), after30: closeAt(30), after60: closeAt(60), best60: r2(best), worst60: r2(worst), result };
}

export function scoreDay({ date, lines = [], bars1m = [], eventDay = false } = {}) {
  const visits = new Map();
  const visitOf = (key) => {
    if (!visits.has(key)) visits.set(key, { visitKey: key, gos: [], v8: [], v8Seen: new Set(), lastRead: null, lastTests: null, lastMarket: null });
    return visits.get(key);
  };
  for (const l of lines) {
    for (const e of l.events ?? []) {
      if ((e.type === "GO" || e.type === "FLIP") && e.visitKey) visitOf(e.visitKey).gos.push(e);
    }
    if (!l.visitKey) continue;
    const v = visitOf(l.visitKey);
    v.lastRead = l.read; v.lastTests = l.tests; v.lastMarket = l.inputs?.market?.control ?? null;
    const v8 = l.inputs?.v8;
    if (v8?.side && v8.confirmedAt && !v.v8Seen.has(`${v8.side}@${v8.confirmedAt}`)) {
      v.v8Seen.add(`${v8.side}@${v8.confirmedAt}`);
      v.v8.push({ side: v8.side, atMs: Date.parse(v8.confirmedAt), zone: l.zone });
    }
  }
  const priceAt = (ms) => { const b = bars1m.filter((x) => x.time * 1000 + 60_000 <= ms).sort((a, z) => a.time - z.time).pop(); return b ? b.close : null; };
  const fromMid = (zone, p) => (zone && Number.isFinite(p) ? r2(p - (zone.midline ?? (zone.low + zone.high) / 2)) : null);
  const out = [];
  let shadowGos = 0, v8Confirms = 0;
  const tally = { shadow: { RIGHT: 0, WRONG: 0, FLAT: 0, NO_DATA: 0 }, v8: { RIGHT: 0, WRONG: 0, FLAT: 0, NO_DATA: 0 } };
  for (const v of visits.values()) {
    const v8 = v.v8.map((c) => {
      const p = priceAt(c.atMs);
      const o = outcome(bars1m, c.atMs, p, c.side);
      tally.v8[o.result]++; v8Confirms++;
      return { side: c.side, timeAz: azTime(c.atMs), atMs: c.atMs, price: p, pointsFromMid: fromMid(c.zone, p), ...o };
    });
    const gos = v.gos.map((g) => {
      const o = outcome(bars1m, g.atMs, g.price, g.side);
      tally.shadow[o.result]++; shadowGos++;
      const same = v8.find((c) => c.side === g.side);
      return { side: g.side, type: g.type, timeAz: azTime(g.atMs), price: g.price, pointsFromMid: g.pointsFromMid, where: g.where,
        triggers: g.triggers ?? [], vsV8Min: same ? Math.round((g.atMs - same.atMs) / 60_000) : null, ...o };
    });
    const side = v.lastMarket === "BUYERS" || v.lastMarket === "SELLERS" ? v.lastMarket : null;
    const whyNot = side && v.lastTests?.[side] ? v.lastTests[side].why.join(",") : `MARKET_${v.lastMarket ?? "UNKNOWN"}`;
    out.push({ visitKey: v.visitKey, gos, v8: v8.map(({ atMs, ...rest }) => rest), lastRead: v.lastRead, whyNot });
  }
  return { date, eventDay, visits: out, summary: { shadowGos, v8Confirms, tally } };
}
