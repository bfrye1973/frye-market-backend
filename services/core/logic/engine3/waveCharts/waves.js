// Engine 3 WAVE CHARTS — turns Engine 22's published cards into points to draw. PURE.
// Nothing is worked out here: only the wave starts, ends and marks a card published are used. A wave with no published end is
// "running": it gets no end point. Card prices are stored in the older contract; Engine 22's own published shift
// (contractGuard.barTranslation.levelsPlus) puts them on the candles' contract. If the contracts do not match, no wave is drawn.

import { DEGREES } from "./config.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const tick = (x) => Math.round(x * 4) / 4;

/** Arizona date + time -> ms (Arizona has no daylight saving). Null when the card gives no exact time. */
export function azMs(p) {
  if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(p.dateAz || "") || !/^\d{2}:\d{2}$/.test(p.timeAz || "")) return null;
  const t = Date.parse(`${p.dateAz}T${p.timeAz}:00-07:00`);
  return Number.isFinite(t) ? t : null;
}

/** @returns {{status, reason, contract, degrees: [{key,name,color,width, headline, dead, waves:[{mark,status,direction,from,to}]}]}} */
export function wavesFromCards(inputs, now) {
  const contract = inputs?.contract?.barContract?.code ?? null;
  const none = (reason) => ({ status: "NO_WAVES", reason, contract, degrees: [] });
  if (inputs?.status !== "OK" || !inputs.fibLevels) return none("ENGINE 22 CARDS NOT AVAILABLE");
  const guard = inputs.contract?.contractGuard;
  if (guard?.status !== "OK") return none("CONTRACTS DO NOT MATCH");
  const plus = guard.barTranslation ? Number(guard.barTranslation.levelsPlus) : 0;
  if (!fin(plus)) return none("PRICE SHIFT MISSING");
  const deadList = new Set(inputs.standDown?.active === true ? inputs.standDown.deadDegrees || [] : []);
  const checked = new Map((inputs.countGate?.degreesChecked || []).map((d) => [d.degree, d.state]));
  const degrees = [];
  for (const d of DEGREES) {
    const card = inputs.fibLevels[d.key];
    if (!card || card.status !== "OK" || card.live === false) continue;
    const dead = deadList.has(d.key) || checked.get(d.key) === "KILLED" || card.stage === "COUNT_INVALID_RECOUNT_PENDING";
    const waves = [];
    let prev = null;
    for (const w of Array.isArray(card.waves) ? card.waves : []) {
      if (!fin(w?.from?.price)) continue; // "NEXT" rows have no start yet
      let fromMs = azMs(w.from);
      // A card may leave the start time empty when the wave starts exactly where the one before it ended.
      if (fromMs === null && prev?.to && prev.rawTo === w.from.price) fromMs = prev.to.ms;
      const toMs = azMs(w.to);
      const hasEnd = fin(w?.to?.price) && toMs !== null && toMs <= now;
      if (fromMs === null || fromMs > now) continue;
      const wave = {
        mark: String(w.mark ?? w.wave ?? "?"), running: !hasEnd,
        from: { ms: fromMs, price: tick(w.from.price + plus) },
        to: hasEnd ? { ms: toMs, price: tick(w.to.price + plus) } : null, rawTo: hasEnd ? w.to.price : null,
      };
      wave.direction = hasEnd ? (wave.to.price >= wave.from.price ? "UP" : "DOWN") : card.direction ?? null;
      waves.push(wave);
      prev = wave;
    }
    if (waves.length) degrees.push({ ...d, dead, waves });
  }
  return degrees.length ? { status: "OK", reason: null, contract, degrees } : none("NO WAVE POINTS ON THE CARDS");
}
