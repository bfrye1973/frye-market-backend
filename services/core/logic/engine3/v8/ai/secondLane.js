// Engine 3 v8 AI caller — Engine 22's SECOND LANE on the Submicro and Micro cards (its code's own count, rebuilt every closed 10m bar;
// owner Dec 22 10:48 "he needs to know what could happen", 12:10 "teach Engine 3 AI bot about the second lane"). Pure.
// Brian's card is the main count and always wins. The second lane is evidence for the AI bot only: the cage and the GO never read it.
// The bot gets no second set of levels: only the wave, how far it went, what could come next and the price that proves it wrong.
const ms = (x) => { const t = Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const p2 = (x) => (num(x) !== null ? x.toFixed(2) : "n/a");
const STALE_MIN = 20; // Engine 22's own limit (TWO_LANE_CARDS_RULE_SHEET §3)
const STATES = new Set(["RUNNING", "NEAR_END", "CANDIDATE_END"]);

/** One degree: { read, wave, direction, status, start, extreme, next, wrongIf, agrees, checkedAt } or { read: false, reason }. */
function readDegree(card, degree, now) {
  const no = (reason) => ({ read: false, reason });
  const l = card?.degree === degree ? card.lanes : null, b = l?.bot, w = b?.leading;
  if (l?.schema !== "engine22.twoLaneCards.v1" || l.degree !== degree) return no("NO_SECOND_LANE");
  const checked = ms(l.freshness?.lastBarCloseUtc);
  if (checked === null || checked > now || l.freshness?.stale === true || now - checked > STALE_MIN * 60000) return no("SECOND_LANE_NOT_FRESH");
  if (b?.available !== true || !w || !STATES.has(b.status) || !w.wave || !["UP", "DOWN"].includes(w.direction)) return no(`SECOND_LANE_${b?.status ?? "NOT_AVAILABLE"}`);
  // the lane stores the anchor contract; the chart's contract is `displayPrice`. A price without its translation = not read.
  const px = (o) => (l.displayContract ? num(o?.displayPrice) : num(o?.price)), z = b.expectedNext?.zone ?? null;
  const start = px(w.start), extreme = px(w.extreme), wrongIf = px(b.wrongIf);
  if (start === null || extreme === null || wrongIf === null) return no("SECOND_LANE_PRICE_NOT_TRANSLATED");
  const low = l.displayContract ? num(z?.lowDisplay) : num(z?.low), high = l.displayContract ? num(z?.highDisplay) : num(z?.high);
  const side = /close (above|below)/i.exec(b.wrongIf?.rule ?? "")?.[1]?.toLowerCase() ?? null;
  return { read: true, wave: w.wave, direction: w.direction, status: b.status, start, extreme,
    next: b.expectedNext?.wave && b.expectedNext.direction ? { wave: b.expectedNext.wave, direction: b.expectedNext.direction, low, high } : null,
    wrongIf: side ? { price: wrongIf, side } : null, agrees: l.agreesWithOwner === "yes" ? true : l.agreesWithOwner === "no" ? false : null, checkedAt: new Date(checked).toISOString() };
}

export function readSecondLane({ engine22WaveStrategy = null, now = null } = {}) {
  const pack = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree ?? null;
  return { submicro: readDegree(pack?.submicro, "submicro", now), micro: readDegree(pack?.micro, "micro", now) };
}

const STATE_WORDS = { RUNNING: "still running", NEAR_END: "near its end", CANDIDATE_END: "may have ended" };

/** The second lane in plain lines: what could happen, never a call. */
export function secondLaneLines(record) {
  const e22 = record?.facts?.engine22 ?? null, s = e22?.secondLane?.submicro ?? null, m = e22?.secondLane?.micro ?? null, own = e22?.submicro ?? null;
  const head = "SECOND LANE (Engine 22's own count, rebuilt every 10 minutes, not checked by Brian; what COULD happen, never a call)";
  if (e22?.countKilled !== false) return [`${head}: not used, there is no live main count.`];
  if (!s?.read) return [`${head}: no read. Use Brian's cards alone.`];
  const up = s.direction === "UP", far = up ? "high" : "low";
  const out = [`${head}:`, `Submicro ${s.wave} ${s.direction} from ${p2(s.start)}, ${far} so far ${p2(s.extreme)}, ${STATE_WORDS[s.status]}.`
    + (s.agrees === true ? " Agrees with Brian's card." : s.agrees === false ? ` DIFFERENT from Brian's card${own?.wave ? ` (${own.wave} ${own.direction})` : ""}: Brian's card is the main count.` : "")];
  if (s.next && s.status !== "RUNNING") out.push(`Could happen: while price stays ${up ? "under" : "above"} ${p2(s.extreme)}, ${s.wave} may be done and ${s.next.wave} ${s.next.direction} could start`
    + `${num(s.next.low) !== null && num(s.next.high) !== null ? ` (toward ${p2(s.next.low)}–${p2(s.next.high)})` : ""}. A new ${far} means ${s.wave} is still going.`);
  else if (s.next) out.push(`After ${s.wave}: ${s.next.wave} ${s.next.direction}.`);
  // Engine 22: running / near end = a close back past the wave's start; "may have ended" = a close further the wave's own way
  if (s.wrongIf) out.push(s.status === "CANDIDATE_END" ? `A 10m close ${s.wrongIf.side} ${p2(s.wrongIf.price)} proves ${s.wave} is NOT done.`
    : `A 10m close ${s.wrongIf.side} ${p2(s.wrongIf.price)} means ${s.wave} ${s.direction} is over, or was counted wrong.`);
  if (m?.read) out.push(m.wave === s.wave && m.direction === s.direction && m.start === s.start
    ? "Micro second lane: counts the same leg, so it adds nothing. Brian's Micro card stays the bigger picture."
    : `Micro second lane: ${m.wave} ${m.direction}, ${STATE_WORDS[m.status]}.${m.agrees === false ? " Different from Brian's Micro card, which stays the bigger picture." : ""}`);
  return out;
}
