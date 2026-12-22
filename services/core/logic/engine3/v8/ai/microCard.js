// Engine 3 v8 AI caller — Engine 22's MICRO card next to the Submicro card (owner Dec 22 08:05: "I want your bot to start looking at
// micro and submicro. Tell them micro is a bigger picture"). Pure.
// The Micro card has the same shape as the Submicro card, so it goes through the ONE shared reader (contract roll, publish time,
// touches, broken line) and fails closed the same way. For the AI bot only: the cage and the GO read the Submicro card, not this.
import { readSubmicroCard } from "../../v7/sourceEngine22.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const p2 = (x) => (fin(x) ? x.toFixed(2) : "n/a");

/** Engine 22's own marks on the card (countDead, a COUNT_DEAD / COUNT_VOID / KILLED status, a BROKEN line) and its hard limit on the
 *  completed 10m closes since the card was published. The shared reader checks only the one reader line; a Micro count has two. */
function deadReason(m, now, bars10m) {
  const seen = (x) => { const t = Date.parse(x ?? ""); return !Number.isFinite(t) || t <= now; }; // a mark without a time counts (cautious)
  for (const k of ["countDead", "countVoid"]) if (m[k] && typeof m[k] === "object" && seen(m[k].closeUtc ?? m[k].since)) return k;
  if (/^(COUNT_DEAD|COUNT_VOID|KILLED)/.test(String(m.status ?? "")) && !m.countDead && !m.countVoid) return "STATUS";
  for (const k of ["invalidation", "mustHold", "hardLimit", "hardFloor"]) if (m[k]?.status === "BROKEN" && seen(m[k].brokenAtUtc)) return `${k}_BROKEN`;
  const h = m.hardLimit, roll = m.contractRoll, rolled = roll?.barContract && roll.anchorContract && roll.barContract !== roll.anchorContract;
  const line = Number(rolled ? h?.displayPrice : h?.price), from = Date.parse(m.publishedAtUtc ?? m.publishFromUtc ?? "");
  if (h && Number.isFinite(line) && ["CLOSE_ABOVE", "CLOSE_BELOW"].includes(h.type) && (bars10m ?? []).some((b) => b.closeTimeMs <= now && (!Number.isFinite(from) || b.startMs >= from)
    && (h.type === "CLOSE_BELOW" ? b.close < line : b.close > line))) return "HARD_LIMIT_CLOSED_THROUGH";
  return null;
}

/** { read, wave, direction, complete, broken, levels, invalidation, expectedNext, publishedAt } or { read: false, reason }. */
export function readMicroCard({ engine22WaveStrategy = null, now = null, bars10m = [] } = {}) {
  const cw = engine22WaveStrategy?.currentWavelength, pack = cw?.ownerNov29LowerDegree;
  // degree is checked: only the Micro card may stand in for the Submicro one in the shared reader
  if (!pack?.micro || pack.micro.degree !== "micro") return { read: false, reason: "MICRO_CARD_NOT_IN_SNAPSHOT" };
  const c = readSubmicroCard({ engine22WaveStrategy: { currentWavelength: { ...cw, ownerNov29LowerDegree: { ...pack, submicro: pack.micro } } }, now, bars10m });
  if (c?.read !== true) return { read: false, reason: String(c?.reasonIfNot ?? "NOT_READ").replace("SUBMICRO", "MICRO") };
  const dead = c.expectation?.state === "CANCELLED" ? c.expectation.reason ?? "CANCELLED" : deadReason(pack.micro, now, bars10m);
  return { read: true, wave: c.wave ?? null, direction: c.direction ?? null, complete: c.complete === true, broken: dead !== null, brokenReason: dead,
    levels: (c.levels ?? []).map((l) => ({ ratio: l.ratio, price: l.price, touched: l.touched === true, touchedAt: l.touchedAt ?? null })),
    invalidation: c.invalidation?.price != null ? { price: c.invalidation.price, when: c.invalidation.when } : null,
    expectedNext: c.expectedNext ? { wave: c.expectedNext.wave ?? null, direction: c.expectedNext.direction ?? null } : null, publishedAt: c.publishedAt ?? null };
}

/** The Micro card in plain lines, and how the Submicro wave stands to it. */
export function microLines(record) {
  const e22 = record?.facts?.engine22 ?? null, m = e22?.micro ?? null, s = e22?.submicro ?? null, price = record?.facts?.price;
  if (!m?.read) return ["MICRO (the bigger picture): no live Micro count. Use the Submicro card alone."];
  if (m.broken) return [`MICRO (the bigger picture): the count is dead, Brian has to recount. Do not use it; use the Submicro card alone.`];
  if (m.complete) { const n = m.expectedNext, sub = s?.wave ? `Submicro ${s.wave} ${s.direction}` : null;
    return [`MICRO (the bigger picture): ${m.wave} ${m.direction} is complete.${n?.direction ? ` Next: ${n.wave} ${n.direction}, no Micro levels for it yet.` : ""}`,
      ...(sub && n?.direction ? [s.direction === n.direction ? `${sub} goes the way of that next Micro wave.` : `${sub} does not go the way of that next Micro wave yet.`] : [])]; }
  const hit = m.levels.filter((l) => l.touched), left = m.levels.filter((l) => !l.touched);
  const list = (a) => a.map((l) => `${p2(l.price)} (${l.ratio})`).join(", ") || "none";
  const out = [`MICRO (the bigger picture): ${m.wave} ${m.direction}${m.complete ? ", complete" : ""}. Levels hit: ${list(hit)}. Levels not hit: ${list(left)}.${m.invalidation ? ` Wrong on a 10m close ${m.invalidation.when === "CLOSE_ABOVE" ? "above" : "below"} ${p2(m.invalidation.price)}.` : ""}${m.publishedAt ? ` Count set ${new Date(Date.parse(m.publishedAt) - 7 * 3600e3).toISOString().slice(5, 16).replace("T", " ")} AZ.` : ""}`];
  // the next level still ahead of price in the wave's direction (a level price just passed may not be marked as hit yet)
  const next = fin(price) ? left.find((l) => (m.direction === "DOWN" ? l.price < price : l.price > price)) : null;
  if (next) out.push(`Next Micro level: ${p2(next.price)}, ${p2(Math.abs(price - next.price))} pts ${m.direction === "DOWN" ? "below" : "above"} price.`);
  if (s?.wave && s?.direction && m.direction) out.push(s.direction === m.direction
    ? `Submicro ${s.wave} ${s.direction} goes the SAME way as Micro ${m.wave} ${m.direction}.`
    : `Submicro ${s.wave} ${s.direction} goes AGAINST Micro ${m.wave} ${m.direction}: a smaller move inside the bigger one.`);
  return out;
}
