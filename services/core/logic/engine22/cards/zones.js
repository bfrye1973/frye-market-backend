// Engine 22 wave cards: Brian's zones, READ ONLY. A box within 5 points of a zone's top, middle or bottom gets a mark (rule 13).
// The mark never moves a box, changes a count or gives permission for anything. Zone prices are what is on his chart now (never shifted).
import {fileURLToPath} from "node:url";
import {money} from "./waveNames.js";
export const ZONE_FILE = fileURLToPath(new URL("../../../data/es-smz-manual-zones.txt", import.meta.url));
export const ZONE_MATCH_POINTS = 5;
const RANGE = /^(?:NEG\s+)?(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/i;
/** [{low, high, middle, line}] or null when the text holds no usable zone, or any line cannot be read. */
export function parseZones(textIn) {
  if (typeof textIn !== "string") return null;
  const zones = [];
  let bad = false;
  textIn.split(/\r?\n/).forEach((raw, i) => {
    const body = raw.split("#")[0].trim();
    if (!body) return;
    for (const part of body.split("|").map(s => s.trim()).filter(Boolean)) {
      const m = RANGE.exec(part);
      if (!m) { bad = true; continue; }
      const a = Number(m[1]), b = Number(m[2]), low = Math.min(a, b), high = Math.max(a, b);
      zones.push({low, high, middle: (low + high) / 2, line: i + 1});
    }
  });
  return bad || !zones.length ? null : zones;
}
/** The nearest zone edge or middle within 5 points of a price, or null. */
export function zoneMatch(price, zones) {
  let best = null;
  for (const z of zones ?? []) for (const [part, at] of [["TOP", z.high], ["MIDDLE", z.middle], ["BOTTOM", z.low]]) {
    const distance = Math.abs(price - at);
    if (distance <= ZONE_MATCH_POINTS && (!best || distance < best.distance)) best = {part, price: at, distance, zone: {low: z.low, high: z.high}};
  }
  return best ? {...best, text: `AT ZONE ${best.part} ${money(best.price)}`} : null;
}
