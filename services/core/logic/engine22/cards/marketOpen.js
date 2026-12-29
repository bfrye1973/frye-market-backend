// Engine 22 wave cards: was the market open at this candle? The one market clock (gate/countGateV1.js), with its answer per candle remembered: it never
// changes, working it out is slow, and one read asks it many thousands of times.
import {globexOpenAtV1} from "../gate/countGateV1.js";
const known = new Map();
export function openAt(t) {
  if (!known.has(t)) { if (known.size > 20000) known.clear(); known.set(t, globexOpenAtV1(t)); }
  return known.get(t);
}
