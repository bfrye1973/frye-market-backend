// Engine 22 wave cards: the one place a price moves from one contract to another. The offset and the switch time are data
// (wave-counts.json `rolls`), never a constant here. Works in quarter points, so nothing drifts.
export class PriceFrameError extends Error {}
const quarter = p => { const q = Math.round(p * 4); if (Math.abs(p * 4 - q) > 1e-6) throw new PriceFrameError(`price ${p} is not on a quarter point`); return q; };
const switchMs = r => Date.parse(r.feedSwitchUtc);
export const sortedRolls = rolls => [...(rolls ?? [])].sort((a, b) => switchMs(a) - switchMs(b));

export function validateRolls(rolls) {
  const errors = [];
  if (!Array.isArray(rolls) || !rolls.length) return ["the contract list is missing"];
  const s = sortedRolls(rolls);
  s.forEach((r, i) => {
    if (typeof r?.from !== "string" || typeof r?.to !== "string" || r.from === r.to) errors.push(`contract change ${i + 1} has no from / to`);
    if (typeof r?.points !== "number" || !Number.isFinite(r.points) || !Number.isInteger(r.points * 4)) errors.push(`contract change ${i + 1} has no offset in quarter points`);
    if (!Number.isFinite(switchMs(r ?? {}))) errors.push(`contract change ${i + 1} has no switch time`);
    if (r?.approvedBy !== "owner") errors.push(`contract change ${i + 1} is not approved by Brian`);
    if (i && s[i - 1]?.to !== r?.from) errors.push(`contract change ${i + 1} does not follow the one before it`);
  });
  return errors;
}
/** The contract the price feed and the chart use at time t. */
export function contractAt(rolls, t) {
  const s = sortedRolls(rolls);
  let c = s[0]?.from ?? null;
  for (const r of s) if (t >= switchMs(r)) c = r.to;
  return c;
}
const chain = rolls => { const s = sortedRolls(rolls); return s.length ? [s[0].from, ...s.map(r => r.to)] : []; };
export function convertPrice(price, from, to, rolls) {
  let q = quarter(price);
  if (from === to) return q / 4;
  const names = chain(rolls), s = sortedRolls(rolls), a = names.indexOf(from), b = names.indexOf(to);
  if (a < 0 || b < 0) throw new PriceFrameError(`no contract change on file between ${from} and ${to}`);
  for (let i = a; i < b; i++) q += quarter(s[i].points);
  for (let i = a; i > b; i--) q -= quarter(s[i - 1].points);
  return q / 4;
}
export const knownContract = (name, rolls) => chain(rolls).includes(name);
/** A converted price may only be compared with candles that started after the last contract change in between. */
export function comparableFromMs(from, to, rolls) {
  if (from === to) return -Infinity;
  const names = chain(rolls), s = sortedRolls(rolls), a = names.indexOf(from), b = names.indexOf(to);
  if (a < 0 || b < 0) throw new PriceFrameError(`no contract change on file between ${from} and ${to}`);
  return switchMs(s[Math.max(a, b) - 1]);
}
/** One fixed contract for comparing counts written in different contracts. */
export const baseContract = rolls => chain(rolls)[0] ?? null;
