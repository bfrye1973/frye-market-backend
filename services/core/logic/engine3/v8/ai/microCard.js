// Engine 3 v8 AI caller — Engine 22's MICRO card next to the Submicro card (owner Dec 22 08:05: "I want your bot to start looking at
// micro and submicro. Tell them micro is a bigger picture"). Pure.
// The Micro card has the same shape as the Submicro card, so it goes through the ONE shared reader (contract roll, publish time,
// touches, broken line) and fails closed the same way. For the AI bot only: the cage and the GO read the Submicro card, not this.
import { readSubmicroCard } from "../../v7/sourceEngine22.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const p2 = (x) => (fin(x) ? x.toFixed(2) : "n/a");

/** { read, wave, direction, complete, broken, levels, invalidation, expectedNext, publishedAt } or { read: false, reason }. */
export function readMicroCard({ engine22WaveStrategy = null, now = null, bars10m = [] } = {}) {
  const cw = engine22WaveStrategy?.currentWavelength, pack = cw?.ownerNov29LowerDegree;
  // degree is checked: only the Micro card may stand in for the Submicro one in the shared reader
  if (!pack?.micro || pack.micro.degree !== "micro") return { read: false, reason: "MICRO_CARD_NOT_IN_SNAPSHOT" };
  const c = readSubmicroCard({ engine22WaveStrategy: { currentWavelength: { ...cw, ownerNov29LowerDegree: { ...pack, submicro: pack.micro } } }, now, bars10m });
  if (c?.read !== true) return { read: false, reason: String(c?.reasonIfNot ?? "NOT_READ").replace("SUBMICRO", "MICRO") };
  return { read: true, wave: c.wave ?? null, direction: c.direction ?? null, complete: c.complete === true, broken: c.expectation?.state === "CANCELLED",
    levels: (c.levels ?? []).map((l) => ({ ratio: l.ratio, price: l.price, touched: l.touched === true, touchedAt: l.touchedAt ?? null })),
    invalidation: c.invalidation?.price != null ? { price: c.invalidation.price, when: c.invalidation.when } : null,
    expectedNext: c.expectedNext ? { wave: c.expectedNext.wave ?? null, direction: c.expectedNext.direction ?? null } : null, publishedAt: c.publishedAt ?? null };
}

/** The Micro card in plain lines, and how the Submicro wave stands to it. */
export function microLines(record) {
  const e22 = record?.facts?.engine22 ?? null, m = e22?.micro ?? null, s = e22?.submicro ?? null, price = record?.facts?.price;
  if (!m?.read) return ["MICRO (the bigger picture): no live Micro count. Use the Submicro card alone."];
  if (m.broken) return [`MICRO (the bigger picture): its count is broken (line ${p2(m.invalidation?.price)}). Do not use it.`];
  const hit = m.levels.filter((l) => l.touched), left = m.levels.filter((l) => !l.touched);
  const list = (a) => a.map((l) => `${p2(l.price)} (${l.ratio})`).join(", ") || "none";
  const out = [`MICRO (the bigger picture): ${m.wave} ${m.direction}${m.complete ? ", complete" : ""}. Levels hit: ${list(hit)}. Levels not hit: ${list(left)}.${m.invalidation ? ` Wrong on a 10m close ${m.invalidation.when === "CLOSE_ABOVE" ? "above" : "below"} ${p2(m.invalidation.price)}.` : ""}`];
  if (left[0] && fin(price)) out.push(`Next Micro level: ${p2(left[0].price)}, ${p2(Math.abs(price - left[0].price))} pts ${left[0].price < price ? "below" : "above"} price.`);
  if (s?.wave && s?.direction && m.direction) out.push(s.direction === m.direction
    ? `Submicro ${s.wave} ${s.direction} goes the SAME way as Micro ${m.wave} ${m.direction}.`
    : `Submicro ${s.wave} ${s.direction} goes AGAINST Micro ${m.wave} ${m.direction}: a smaller move inside the bigger one.`);
  return out;
}
