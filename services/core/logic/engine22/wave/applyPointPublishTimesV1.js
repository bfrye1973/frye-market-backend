// Engine 22: point and level times on the owner lower-degree cards (owner-approved 12/03 21:18 AZ, Engine 3 Lead request).
// Additive only: every existing field keeps its value; this layer adds
//   - on every wave point (an object with a price and a bar time): printedAtUtc / atUtc (bar start, UTC) and localTime
//     ("YYYY-MM-DD HH:MM AZ"): when the price happened; publishedAtUtc (and publishFromUtc where the point has none):
//     when the point first showed on the card = the owner anchor's publish time (later if the anchor is shown only once a
//     role it needs is in force), or for an automatic pivot Engine 22's confirmation time. Never the bar time, never
//     guessed: unknown -> null.
//   - on the card: publishFromUtc (null when the card has none), waveEnd {wave, price, atUtc, status, publishedAtUtc},
//     expectedNext {wave, direction, after}, summary (one line).
//   - on levels: touchedAtUtc = start of the first completed 10m bar that touched it (closed-bar evidence only), and
//     touchedAt where a level has none.
// waveEnd: the active wave's end only (see waveEndOf): CANDIDATE = correctionEnd PROPOSED (publishedAtUtc = close of the
// bar that met the reversal test, as in the live-fibs proposedAtUtc); CONFIRMED = owner W2 / W4 low; else null. completionConfirmed / w2CompletionConfirmed are not changed (they already mean "owner confirmed").
// Research only: never Engine 6 permission, never a buy/sell instruction.
export const POINT_TIMES_VERSION = "engine22.pointTimes.v1";
const DEGREES = ["micro", "submicro", "minute", "minor"];
const NEXT_WAVE = { W1: "W2", W2: "W3", W3: "W4", W4: "W5", W5: "NEXT_CORRECTION" };
const CLOSED_BAR = "ES_10M_COMPLETED_OHLC";
const fin = x => typeof x === "number" && Number.isFinite(x);
const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const azMs = (dateAz, timeAz) => (/^\d{4}-\d{2}-\d{2}$/.test(String(dateAz ?? "")) && /^\d{1,2}:\d{2}$/.test(String(timeAz ?? ""))
  ? Date.parse(`${dateAz}T${String(timeAz).padStart(5, "0")}:00-07:00`) : NaN);
const azLocal = ms => (Number.isFinite(ms) ? `${new Date(ms - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ")} AZ` : null);
const f2 = x => (fin(x) ? x.toFixed(2) : "?");
const flip = d => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);

// Owner roles of one degree in force at t: [{price, ms (bar start), publishedAtUtc}].
function ownerPointsOf(degree, anchors, t) {
  const card = typeof anchors?.cardAnchorsAt === "function" ? anchors.cardAnchorsAt(t) : null;
  const pubs = typeof anchors?.publishTimesAt === "function" ? anchors.publishTimesAt(t) : {};
  if (!card) return [];
  return Object.entries(card).filter(([r]) => r.startsWith(`${degree}.`))
    .map(([r, a]) => ({ role: r, price: a.price, ms: azMs(a.dateAz, a.timeAz), dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null, publishedAtUtc: pubs?.[r] ?? null }));
}
// When the price happened: owner date/time (AZ bar start) or an engine bar start.
function barMs(o) {
  if (typeof o.barStartUtc === "string") return Date.parse(o.barStartUtc);
  return azMs(o.dateAz, o.timeAz);
}
function publishedOf(o, owners, cardFrom = null) {
  const ms = barMs(o);
  // Owner point: same price and the same bar (or the same date with no time on both).
  const hits = owners.filter(p => p.price === o.price && (Number.isFinite(ms) ? p.ms === ms
    : !Number.isFinite(p.ms) && "dateAz" in o && p.dateAz === o.dateAz && (o.timeAz ?? null) === p.timeAz));
  if (hits.length) {
    const known = hits.map(h => h.publishedAtUtc);
    if (known.some(x => x === null)) return null; // ambiguous / unknown: never guess
    return known.sort().at(-1);
  }
  // Automatic pivot (A18 legs, inner waves): Engine 22's confirmation time, but never before the card that shows it.
  if (o.confirmed === true && typeof o.confirmedAtUtc === "string" && Number.isFinite(Date.parse(o.confirmedAtUtc))) {
    const c = Date.parse(o.confirmedAtUtc), from = Date.parse(cardFrom ?? "");
    return Number.isFinite(from) && from > c ? cardFrom : o.confirmedAtUtc;
  }
  return null;
}
function decoratePoints(card, owners) {
  const cardFrom = typeof card.publishFromUtc === "string" ? card.publishFromUtc : null;
  const seen = new WeakSet();
  const visit = o => {
    if (!o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) { o.forEach(visit); return; }
    if (fin(o.price) && ("dateAz" in o || "barStartUtc" in o)) {
      const ms = barMs(o);
      const pub = publishedOf(o, owners, cardFrom);
      if (!("printedAtUtc" in o)) o.printedAtUtc = iso(ms);
      if (!("atUtc" in o)) o.atUtc = iso(ms);
      if (!("localTime" in o)) o.localTime = azLocal(ms);
      if (!("publishedAtUtc" in o)) o.publishedAtUtc = pub;
      if (!("publishFromUtc" in o)) o.publishFromUtc = pub;
    }
    for (const [k, v] of Object.entries(o)) if (k !== "levels" || !Array.isArray(v)) visit(v);
  };
  visit(card);
  // A wave's start is the previous wave's end (same point): carry its times to the undated start.
  const waves = Array.isArray(card.waves) ? card.waves : [];
  for (let i = 1; i < waves.length; i++) {
    const from = waves[i]?.from, prev = waves[i - 1]?.to;
    if (from && prev && from.price === prev.price && !("printedAtUtc" in from) && "printedAtUtc" in prev)
      for (const k of ["printedAtUtc", "atUtc", "localTime", "publishedAtUtc", "publishFromUtc"]) from[k] = prev[k];
  }
}
function decorateLevels(list) {
  for (const l of Array.isArray(list) ? list : []) {
    if (!l || typeof l !== "object") continue;
    const closed = l.status === "TOUCHED" && typeof l.touchedAt === "string" && (l.touchEvidenceType === CLOSED_BAR || l.touchEvidenceType === undefined);
    l.touchedAtUtc = closed ? l.touchedAt : null;
    if (!("touchedAt" in l)) l.touchedAt = l.touchedAtUtc;
  }
}
// waveEnd is about the ACTIVE wave of the card's degree, never an A / B / C leg end and never an earlier impulse end:
//   corrective card (W2 / W4): CANDIDATE when correctionEnd is PROPOSED for it; CONFIRMED only if the owner marked its end
//     (owner W2 low / W4 low anchor on the card); else null (a C still in progress -> null).
//   impulse card (W1 / W3 / W5): CANDIDATE when its inner 5 end is proposed (w5End PROPOSED); else, right after the owner
//     marked the preceding correction's end (owner W2 low on a W3 card, owner W4 low on a W5 card), that correction's end
//     CONFIRMED; else null.
const CORRECTION_LOW = { W2: "w2Low", W4: "w4Low" };
const PRECEDING_CORRECTION = { W3: "W2", W5: "W4" };
const confirmed = (wave, p) => (p && fin(p.price) ? { wave, price: p.price, atUtc: p.printedAtUtc ?? null, status: "CONFIRMED", publishedAtUtc: p.publishedAtUtc ?? null } : null);
function waveEndOf(card) {
  const wave = card.activeWave;
  if (wave === "W2" || wave === "W4") {
    const ce = card.correctionEnd;
    if (ce?.status === "PROPOSED_NEEDS_OWNER_CONFIRM") {
      const C = card.legs?.C, p = C?.inner?.c ?? C?.extremeSoFar ?? null;
      if (p && fin(p.price)) return { wave, price: p.price, atUtc: typeof p.barStartUtc === "string" ? p.barStartUtc : null, status: "CANDIDATE",
        publishedAtUtc: typeof ce.reversalTest?.observedAtUtc === "string" ? ce.reversalTest.observedAtUtc : null };
    }
    return confirmed(wave, card[CORRECTION_LOW[wave]]);
  }
  if (card.w5End?.status === "PROPOSED_NEEDS_OWNER_CONFIRM" && wave === "W5" && fin(card.w5End.proposedEnd)) {
    const w5 = (Array.isArray(card.innerWaves?.waves) ? card.innerWaves.waves : []).find(w => w?.wave === 5);
    return { wave, price: card.w5End.proposedEnd, atUtc: typeof w5?.barStartUtc === "string" ? w5.barStartUtc : null, status: "CANDIDATE",
      publishedAtUtc: w5?.publishedAtUtc ?? null };
  }
  const prev = PRECEDING_CORRECTION[wave];
  return prev ? confirmed(prev, card[CORRECTION_LOW[prev]]) : null;
}
function expectedNextOf(card) {
  const wave = card.activeWave, dir = card.direction === "UP" || card.direction === "DOWN" ? card.direction : null;
  if (!NEXT_WAVE[wave] || !dir) return null;
  const complete = card.completionConfirmed === true;
  const after = complete ? "NOW" : `${wave} COMPLETE`;
  // A W5 completes its parent wave: the next wave is the parent's next one (Micro ⑤ end = Minute (iii) end -> Minute (iv)).
  const pw = typeof card.parentWave === "string" ? card.parentWave.toUpperCase() : null;
  if (wave === "W5" && card.parentDegree && NEXT_WAVE[pw] && pw !== "W5") return { wave: NEXT_WAVE[pw], degree: card.parentDegree, direction: flip(dir), after };
  return { wave: NEXT_WAVE[wave], direction: flip(dir), after };
}
function invalidationOf(card) {
  const price = [card.hardLimit?.price, card.killRule?.price, card.structuralReference].find(fin);
  if (!fin(price)) return null;
  // A count is invalid on a close through its start, against the wave it is in (a W2/W4 DOWN in an up count: below).
  const corrective = card.activeWave === "W2" || card.activeWave === "W4";
  const below = card.direction === "DOWN" ? corrective : !corrective;
  return { price, side: below ? "below" : "above" };
}
function summaryOf(card, waveEnd, next) {
  const wave = card.activeWave, dir = card.direction;
  if (!wave) return null;
  const parts = [`${wave} ${dir ?? "?"} ${card.completionConfirmed === true ? "complete" : "developing"}`];
  const lv = (Array.isArray(card.levels) ? card.levels : []).filter(l => fin(l?.price));
  // Price "at" the furthest level touched (closed bars) in the wave's direction; else the next level.
  const touched = lv.filter(l => l.touchedAtUtc).sort((a, b) => (dir === "DOWN" ? a.price - b.price : b.price - a.price))[0];
  const nextLv = lv.filter(l => !l.touchedAtUtc).sort((a, b) => (dir === "DOWN" ? b.price - a.price : a.price - b.price))[0];
  if (touched) parts.push(`at ${touched.ratio ?? touched.key ?? ""} ${f2(touched.price)}`.replace("at  ", "at "));
  else if (nextLv) parts.push(`next level ${nextLv.ratio ?? nextLv.key ?? ""} ${f2(nextLv.price)}`);
  if (waveEnd?.status === "CANDIDATE") parts.push(`end proposed ${f2(waveEnd.price)}`);
  const inv = invalidationOf(card);
  if (inv) parts.push(`invalid ${inv.side} ${f2(inv.price)}`);
  if (next) parts.push(`next ${next.degree ? `${next.degree.charAt(0).toUpperCase()}${next.degree.slice(1)} ` : ""}${next.wave.replace(/_/g, " ").toLowerCase().replace(/^w(\d)$/, "W$1")} ${next.direction}`);
  return parts.join(" · ");
}

export function decorateCardTimesV1(card, { degree, ownerAnchors = null, evaluationTimeMs = null } = {}) {
  if (!card || typeof card !== "object") return card;
  const out = structuredClone(card);
  const owners = Number.isFinite(evaluationTimeMs) ? ownerPointsOf(degree ?? out.degree, ownerAnchors, evaluationTimeMs) : [];
  decoratePoints(out, owners);
  decorateLevels(out.levels);
  decorateLevels(out.retracementLevels);
  decorateLevels(out.innerRetrace?.levels);
  if (!("publishFromUtc" in out)) out.publishFromUtc = null;
  const waveEnd = waveEndOf(out);
  const expectedNext = expectedNextOf(out);
  out.waveEnd = waveEnd;
  out.expectedNext = expectedNext;
  out.summary = summaryOf(out, waveEnd, expectedNext);
  out.pointTimes = { version: POINT_TIMES_VERSION, evaluatedAtUtc: iso(evaluationTimeMs) };
  return out;
}

// Layer on currentWavelength (after touches and transitions). Never throws; on error returns the input unchanged.
export function applyPointPublishTimesV1({ currentWavelength = null, ownerAnchors = null, evaluationTimeMs = null } = {}) {
  try {
    const nov29 = currentWavelength?.ownerNov29LowerDegree;
    if (!nov29 || typeof nov29 !== "object" || !Number.isFinite(evaluationTimeMs)) return currentWavelength;
    const next = { ...nov29 };
    for (const d of DEGREES) if (nov29[d] && typeof nov29[d] === "object") next[d] = decorateCardTimesV1(nov29[d], { degree: d, ownerAnchors, evaluationTimeMs });
    return { ...currentWavelength, ownerNov29LowerDegree: next };
  } catch (err) {
    return currentWavelength;
  }
}
