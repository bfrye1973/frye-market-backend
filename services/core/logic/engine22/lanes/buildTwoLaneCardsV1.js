// Engine 22 two-lane strategy cards (owner 12/22/2026 ~10:00 AZ: "update these strategy cards every 10 minutes with 2 different
// lanes"; 09:53 AZ "We are making this live right now"; 09:54 AZ "Let's just do submicro and micro right now to get it dialed down").
// Rule sheet: docs/engine22/TWO_LANE_CARDS_RULE_SHEET.md (WAVE_RULES P17).
//
// OWNER lane = the card exactly as it is (read only here; nothing on the card is changed).
// BOT lane = code only (no AI call, no cost): from the owner lane's last point (the start of the owner's active wave) it labels swings
// from real closed 10m bar highs / lows (P12, no lookahead: a swing exists only after the bar that confirms it has closed), gives the
// leading count (wave, direction, RUNNING / NEAR_END / CANDIDATE_END), the expected next wave, six boxes on one ruler (P3; Micro /
// Submicro never past 1.618) and the wrong-if line. Labelled BOT — UNVERIFIED. Evidence only: it never writes owner-anchors.json,
// never changes an owner label, never touches the count gate or any trade permission. This module does no I/O.
import {createHash} from "node:crypto";
import {retraceSixBoxLevelsV1} from "../wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {arizonaMarketTimeUtc} from "../wave/buildEngine22WorkingWaveNodesV1.js";
import {globexSessionV1} from "../gate/countGateV1.js";

export const TWO_LANE_SCHEMA = "engine22.twoLaneCards.v1";
export const TWO_LANE_READER_SCHEMA = "engine22.twoLaneReader.v1";
export const BOT_LANE_LABEL = "BOT — UNVERIFIED";
// Per-degree list (owner 12/22 09:54 AZ: Submicro and Micro first). Minor / Minute are added here later, nothing else changes.
export const TWO_LANE_DEGREES = Object.freeze(["micro", "submicro"]);
// Swing sizes per degree: a wave end is a CANDIDATE once the pullback from it is >= 0.236 of the wave (P5 first move) and >= minPts;
// the next wave is labelled once the pullback is >= 0.382 of the wave (P7 minimum depth) and >= minPts.
export const BOT_DEGREE_SETTINGS = Object.freeze({
  submicro: Object.freeze({minPts: 6, candidateRatio: 0.236, newLegRatio: 0.382}),
  micro: Object.freeze({minPts: 15, candidateRatio: 0.236, newLegRatio: 0.382}),
});
export const STALE_AFTER_MIN = 20;          // no check for 20 min in the Globex session = UNKNOWN for every reader (P10)
export const NEAR_END_POINTS = 3;           // P6a APPROACH band
export const AI_READ_MAX_AGE_MIN = 20;      // an AI read is shown beside the bot count only while this fresh
export const BOT_LANE_ALERT_KIND = "BOT_LANE_DISAGREES";
const BAR_MS = 600000;
const EXT_RATIOS = Object.freeze([0.618, 0.786, 1, 1.272, 1.382, 1.618]);   // C / W3 (intraday set, P3)
const W5_RATIOS = Object.freeze([0.382, 0.618, 1, 1.272, 1.382, 1.618]);    // W5 from W4, W1 x (owner 12/21 20:44)
const NAMES = {micro: "Micro", submicro: "Submicro", minute: "Minute", minor: "Minor"};

const tick = v => Math.round(v / 0.25) * 0.25;
const fin = v => (typeof v === "number" && Number.isFinite(v) ? v : null);
const f2 = v => Number(v).toFixed(2);
const sha = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const azOf = ms => (Number.isFinite(ms) ? new Date(ms - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ") : null);
const isoOf = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const minutes = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((a - b) / 60000)) : null);

function barStartMs(b) {
  const v = b?.time ?? b?.t ?? b?.startUtc ?? b?.barStartUtc;
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e11 ? v * 1000 : v;
  if (typeof v === "string") { const n = Date.parse(v); return Number.isFinite(n) ? n : NaN; }
  return NaN;
}
/** Closed 10m bars only (no lookahead), sorted, one per start. */
export function closedBarsV1(bars, nowMs) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const t = barStartMs(b), h = fin(b?.high ?? b?.h), l = fin(b?.low ?? b?.l), c = fin(b?.close ?? b?.c);
    if (!Number.isFinite(t) || h === null || l === null || c === null) continue;
    if (Number.isFinite(nowMs) && t + BAR_MS > nowMs) continue;
    m.set(t, {t, h, l, c});
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

// Wave names: W1–W5 / A–C (E7.5). The card uses 1..5 or "W1".
export const waveName = w => { const s = String(w ?? "").trim().replace(/^\((.*)\)$/, "$1"); return /^[1-5]$/.test(s) ? "W" + s : /^W[1-5]$/i.test(s) ? s.toUpperCase() : /^[A-E]$/i.test(s) ? s.toUpperCase() : null; };
export const nextWaveName = w => ({W1: "W2", W2: "W3", W3: "W4", W4: "W5", W5: "A", A: "B", B: "C", C: "W1"})[w] ?? null;
const flip = d => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);
const RETRACE_WAVES = new Set(["W2", "W4", "B"]);

function pointMs(p) {
  if (!p || typeof p.dateAz !== "string" || typeof p.timeAz !== "string") return NaN;
  const m = /^(\d{1,2}):(\d{2})$/.exec(p.timeAz.trim());
  if (!m) return NaN;
  const iso = arizonaMarketTimeUtc(`${p.dateAz} ${m[1].padStart(2, "0")}:${m[2]} AZ`);
  return iso ? Date.parse(iso) : NaN;
}

/** The owner lane, read from the card exactly as published (nothing changed). */
export function ownerLaneV1(card, degree, nowMs) {
  if (!card || typeof card !== "object" || card.degree !== degree) return {available: false, reason: "NO_CARD"};
  if (card.live === false || (card.ownerCountStatus != null && card.ownerCountStatus !== "CURRENT")) return {available: false, reason: "CARD_NOT_CURRENT"};
  const waves = Array.isArray(card.waves) ? card.waves : [];
  const active = waveName(card.activeWave);
  const dir = card.direction === "UP" || card.direction === "DOWN" ? card.direction : null;
  const idx = waves.findIndex(w => waveName(w?.wave) === active);
  if (!active || !dir || idx < 0) return {available: false, reason: "NO_ACTIVE_WAVE"};
  const w = waves[idx];
  // The active wave starts at its own `from`, else at the end of the wave before it (owner points carry AZ times).
  const fromPt = [w.from, waves[idx - 1]?.to].find(p => fin(p?.price) !== null && Number.isFinite(pointMs(p))) ?? null;
  if (!fromPt) return {available: false, reason: "ACTIVE_WAVE_START_UNKNOWN"};
  const ended = w.to && fin(w.to.price) !== null;
  const status = ended ? (/COMPLETE|CONFIRMED/.test(String(w.status ?? "")) ? "CONFIRMED_END" : "CANDIDATE_END")
    : /CANDIDATE/.test(String(card.waveEnd?.status ?? "")) ? "CANDIDATE_END" : "RUNNING";
  const nextEntry = waves[idx + 1];
  const nextW = waveName(nextEntry?.wave) ?? nextWaveName(active);
  const mh = card.mustHold && fin(card.mustHold.price) !== null ? card.mustHold : null;
  const kr = card.killRule && fin(card.killRule.price) !== null ? card.killRule : null;
  const wrong = mh ? {price: mh.price, rule: String(mh.rule ?? ""), source: "mustHold"} : kr ? {price: kr.price, rule: String(kr.rule ?? ""), source: "killRule"} : null;
  const pub = Date.parse(card.publishFromUtc ?? "");
  const prev = waves[idx - 1];
  return {
    available: true, wave: active, direction: dir, status, mark: String(w.mark ?? w.wave),
    from: {price: fromPt.price, atUtc: isoOf(pointMs(fromPt)), timeAz: `${fromPt.dateAz} ${fromPt.timeAz}`},
    ...(ended ? {to: {price: w.to.price, timeAz: w.to.dateAz ? `${w.to.dateAz} ${w.to.timeAz}` : null}} : {}),
    priorWave: prev && fin(prev?.from?.price) !== null && fin(prev?.to?.price) !== null
      ? {wave: waveName(prev.wave), start: prev.from.price, end: prev.to.price} : null,
    waves: waves.map(x => ({wave: waveName(x?.wave), start: fin(x?.from?.price), end: fin(x?.to?.price)})).filter(x => x.wave),
    expectedNext: nextW ? {wave: nextW, direction: flip(dir), text: `${nextW} ${flip(dir)}`} : null,
    wrongIf: wrong,
    boxes: (Array.isArray(card.levels) ? card.levels : []).filter(l => fin(l?.price) !== null).slice(0, 6)
      .map(l => ({key: String(l.key ?? l.ratio), ratio: fin(l.ratio), price: l.price, label: String(l.displayLabel ?? l.label ?? (fin(l.ratio) !== null ? Number(l.ratio).toFixed(3) : l.key)),
        status: l.status === "TOUCHED" ? "TOUCHED" : "WATCH", displayOnly: l.displayOnly === true || l.isHardLimit === true})),
    stage: card.stage ?? null, publishFromUtc: Number.isFinite(pub) ? isoOf(pub) : null, ageMin: minutes(nowMs, pub),
  };
}

/**
 * Swings from closed 10m bars, starting at the owner point. legs[0] = the owner's active wave; every later leg is the bot's.
 * 1. The owner's wave runs to the furthest extreme since the owner point (every swing before it is an inner wave of that degree, never
 *    relabelled here: the degree is the owner's, P15). A 10m CLOSE back past the owner point = the owner's wave is wrong (stop).
 * 2. After that extreme, the next wave is labelled once a later CLOSED bar has pulled back >= newLegRatio x the wave before it (and
 *    >= minPts); a pullback seen only on the extreme bar itself is not counted (bar order inside a bar is unknown). The same rule then
 *    runs leg by leg; the running leg passed by its own start (before the next leg is labelled) belongs to the leg before (merged back).
 */
export function labelSwingsV1({start, direction, bars, settings}) {
  const {minPts, newLegRatio} = settings;
  const up0 = direction === "UP";
  const legs = [{start: {price: start.price, t: start.t, owner: true}, dir: direction, ext: {price: start.price, t: start.t}, confirmedAtMs: null, react: null}];
  const seq = [];
  for (const b of bars) {
    if (b.t < start.t) continue;
    if (b.t > start.t && (up0 ? b.c < start.price : b.c > start.price)) {
      return {legs: [legs[0]], wrongIfFired: {barStartUtc: isoOf(b.t), close: b.c}, innerSwings: 0};
    }
    seq.push(b);
  }
  // 1. The owner's wave: to the furthest extreme since the owner point (the latest bar on a tie).
  let ext = {price: start.price, t: start.t};
  for (const b of seq) { const p = up0 ? b.h : b.l; if (up0 ? p >= ext.price : p <= ext.price) ext = {price: p, t: b.t}; }
  legs[0].ext = ext;
  // Inner swings of the owner's wave (count only, for the card): direction changes of >= minPts before its extreme.
  let innerSwings = 0;
  { let hi = -Infinity, lo = Infinity, mode = null;
    for (const b of seq) { if (b.t > ext.t) break; hi = Math.max(hi, b.h); lo = Math.min(lo, b.l);
      if (mode !== "UP" && b.h - lo >= minPts) { if (mode) innerSwings++; mode = "UP"; lo = b.l; hi = b.h; }
      else if (mode !== "DOWN" && hi - b.l >= minPts) { if (mode) innerSwings++; mode = "DOWN"; hi = b.h; lo = b.l; } } }
  // 2. Bars after the extreme bar, leg by leg.
  for (const b of seq) {
    if (b.t <= ext.t) continue;
    const cur = legs[legs.length - 1];
    const up = cur.dir === "UP";
    const beyond = up ? b.h > cur.ext.price : b.l < cur.ext.price;
    if (beyond) { cur.ext = {price: up ? b.h : b.l, t: b.t}; cur.react = null; }
    if (legs.length > 1 && (up ? b.l < cur.start.price : b.h > cur.start.price)) {
      legs.pop();
      const prev = legs[legs.length - 1];
      prev.ext = {price: up ? b.l : b.h, t: b.t}; prev.confirmedAtMs = null; prev.react = null;
      continue;
    }
    if (beyond) continue;
    const opp = up ? b.l : b.h;
    if (!cur.react || (up ? opp < cur.react.price : opp > cur.react.price)) cur.react = {price: opp, t: b.t};
    const len = Math.abs(cur.ext.price - cur.start.price), pull = Math.abs(cur.ext.price - cur.react.price);
    if (len > 0 && pull >= Math.max(minPts, newLegRatio * len)) {
      cur.confirmedAtMs = b.t + BAR_MS;
      legs.push({start: {price: cur.ext.price, t: cur.ext.t}, dir: flip(cur.dir), ext: {price: cur.react.price, t: cur.react.t}, confirmedAtMs: null, react: null});
    }
  }
  return {legs, wrongIfFired: null, innerSwings};
}

const extBoxes = (base, len, dir, ratios, what) => ratios.map(r => ({key: `x${r}`, ratio: r, price: tick(base + (dir === "UP" ? 1 : -1) * len * r),
  label: `${what} × ${r === 1 ? "1.000" : String(r)}`, status: "WATCH", displayOnly: false}));
const retraceBoxes = (s, e, hardLimit, what) => (retraceSixBoxLevelsV1({impulseStart: s, impulseEnd: e, hardLimit}) ?? [])
  .map(l => ({key: l.key, ratio: fin(l.ratio), price: l.price, label: String(l.displayLabel ?? l.label) + (l.isHardLimit ? "" : ` of ${what}`),
    status: "WATCH", displayOnly: l.displayOnly === true || l.isHardLimit === true}));

// Six boxes of one bot leg, on one ruler (P3). Leg 0 = the owner's active wave: the owner card's own boxes.
function legBoxes(i, legs, labels, owner) {
  const L = labels[i], leg = legs[i];
  if (i === 0) return {boxes: owner.boxes, ruler: "OWNER_CARD_BOXES", label: "owner card boxes (same ruler)"};
  const find = name => { // the most recent leg (bot first, then the owner's waves) with this name
    for (let j = i - 1; j >= 0; j--) if (labels[j] === name) return {start: legs[j].start.price, end: legs[j].ext.price};
    const w = [...owner.waves].reverse().find(x => x.wave === name && x.start !== null && x.end !== null);
    return w ? {start: w.start, end: w.end} : null;
  };
  const prev = {start: legs[i - 1].start.price, end: legs[i - 1].ext.price};
  if (RETRACE_WAVES.has(L) || L === "A") {
    const hard = L === "W4" ? find("W1")?.end ?? null : L === "B" ? null : prev.start;
    const what = labels[i - 1];
    return {boxes: retraceBoxes(prev.start, prev.end, hard ?? prev.start, what), ruler: `RETRACE_OF_${what}`,
      label: `${L} ${leg.dir} — retrace of ${what} ${f2(prev.start)} → ${f2(prev.end)}`};
  }
  if (L === "C" || L === "W3") {
    const ref = find(L === "C" ? "A" : "W1");
    if (!ref) return {boxes: [], ruler: null, label: `${L} boxes need ${L === "C" ? "A" : "W1"} (not known)`};
    const what = L === "C" ? "A" : "W1";
    return {boxes: extBoxes(leg.start.price, Math.abs(ref.end - ref.start), leg.dir, EXT_RATIOS, what), ruler: `${what}_EXTENSION`,
      label: `${L} ${leg.dir} — ${labels[i - 1]} end ${f2(leg.start.price)} ± ${what} × 0.618–1.618`};
  }
  if (L === "W5") {
    const w1 = find("W1");
    if (!w1) return {boxes: [], ruler: null, label: "W5 boxes need W1 (not known)"};
    return {boxes: extBoxes(leg.start.price, Math.abs(w1.end - w1.start), leg.dir, W5_RATIOS, "W1"), ruler: "W5_FROM_W4",
      label: `W5 ${leg.dir} — W4 end ${f2(leg.start.price)} + W1 × 0.382–1.618`};
  }
  return {boxes: [], ruler: null, label: `${L}: no boxes`};
}

// P1 hard rules on the bot's labels (a count that breaks one is invalid); B past the A start is a warning (flat).
function ruleChecks(legs, labels, owner) {
  const out = [];
  const get = name => {
    for (let j = legs.length - 1; j >= 0; j--) if (labels[j] === name) return {start: legs[j].start.price, end: legs[j].ext.price, j};
    const w = [...owner.waves].reverse().find(x => x.wave === name && x.start !== null && x.end !== null);
    return w ? {start: w.start, end: w.end, j: -1} : null;
  };
  const w1 = get("W1"), w2 = get("W2"), w3 = get("W3"), w4 = get("W4"), w5 = get("W5"), a = get("A"), b = get("B");
  const upImp = w1 ? w1.end > w1.start : null;
  if (labels.includes("W2") && w1 && w2) out.push({rule: "P1.1 W2 never beyond the W1 start", status: (upImp ? w2.end > w1.start : w2.end < w1.start) ? "PASS" : "FAIL"});
  if (labels.includes("W4") && w1 && w4) out.push({rule: "P1 W4 never in W1 territory (diagonal only if the owner labels it)", status: (upImp ? w4.end > w1.end : w4.end < w1.end) ? "PASS" : "FAIL"});
  if (labels.includes("W5") && w1 && w3 && w5 && legs[legs.length - 1] && labels[labels.length - 1] !== "W5") {
    const l1 = Math.abs(w1.end - w1.start), l3 = Math.abs(w3.end - w3.start), l5 = Math.abs(w5.end - w5.start);
    out.push({rule: "P1.2 W3 never the shortest", status: l3 < l1 && l3 < l5 ? "FAIL" : "PASS"});
  }
  if (labels.includes("B") && a && b) {
    const past = a.end < a.start ? b.end > a.start : b.end < a.start;
    out.push({rule: "B past the A start (zigzag hard limit; a flat B may pass it)", status: past ? "WARNING" : "PASS"});
  }
  return out;
}

const priceOut = (p, k) => (fin(p) === null ? null : {price: p, displayPrice: Number.isFinite(k) ? tick(p + k) : p});
// Every wrong-if line: price + rule in the owner levels' contract (as the card) and displayPrice + displayRule on the chart contract.
const shiftText = (t, k) => (Number.isFinite(k) ? String(t ?? "").replace(/\b([4-9]\d{3}\.\d{2})\b/g, m => f2(tick(Number(m) + k))) : String(t ?? ""));
const wrongOut = (w, k) => (w ? {price: w.price, displayPrice: Number.isFinite(k) ? tick(w.price + k) : w.price, rule: w.rule, displayRule: shiftText(w.rule, k)} : null);
const ruleText = (side, p) => `10m close ${side} ${f2(p)}`;

/** One degree: owner lane + bot lane + freshness + agreement + the reader block. */
export function buildDegreeLanesV1({card, degree, bars, nowMs, k = null, contracts = {}, aiWaveRead = null} = {}) {
  const settings = BOT_DEGREE_SETTINGS[degree] ?? BOT_DEGREE_SETTINGS.submicro;
  const owner = ownerLaneV1(card, degree, nowMs);
  const session = globexSessionV1(nowMs);
  const lastBar = bars.length ? bars[bars.length - 1] : null;
  const lastCloseMs = lastBar ? lastBar.t + BAR_MS : NaN;
  const checkAge = minutes(nowMs, lastCloseMs);
  const stale = session.open && (checkAge === null || checkAge > STALE_AFTER_MIN);
  const freshness = {lastBarCheckedUtc: lastBar ? isoOf(lastBar.t) : null, lastBarCheckedAz: lastBar ? azOf(lastBar.t) : null,
    lastBarCloseUtc: lastBar ? isoOf(lastCloseMs) : null, ageMin: checkAge, globexOpen: session.open, stale,
    staleRule: `no closed 10m bar checked for ${STALE_AFTER_MIN} min in the Globex session = UNKNOWN for every reader (P10)`};
  const base = {schema: TWO_LANE_SCHEMA, degree, label: BOT_LANE_LABEL, rule: "docs/engine22/TWO_LANE_CARDS_RULE_SHEET.md",
    priceContract: contracts.levels ?? null, displayContract: contracts.bars ?? null, displayPlus: Number.isFinite(k) ? k : null,
    readOnly: true, displayOnly: true, evidenceOnly: true, noExecution: true, noPermissionCreated: true, noOwnerLabelChange: true, noCountGateEffect: true};
  let bot;
  if (!owner.available) bot = {available: false, status: "NO_OWNER_POINT", reason: owner.reason};
  else {
    const startT = Date.parse(owner.from.atUtc);
    const startBar = startT - (((startT % BAR_MS) + BAR_MS) % BAR_MS);
    const window = bars.length && bars[0].t > startBar ? "OWNER_POINT_OLDER_THAN_LOADED_BARS" : "FULL";
    const after = bars.filter(b => b.t >= startBar);
    if (!after.length) bot = {available: false, status: "NO_BARS", reason: "NO_CLOSED_10M_BARS_SINCE_OWNER_POINT"};
    else {
      const sw = labelSwingsV1({start: {price: owner.from.price, t: startBar}, direction: owner.direction, bars: after, settings});
      if (sw.wrongIfFired) {
        const prior = owner.priorWave?.wave ?? null;
        bot = {available: true, status: "WRONG_IF_FIRED", window,
          leading: {wave: prior, direction: flip(owner.direction), status: "RUNNING", text: `${prior ?? "prior wave"} ${flip(owner.direction)} extending — owner ${owner.wave} start ${f2(Number.isFinite(k) ? tick(owner.from.price + k) : owner.from.price)} broken on a 10m close (${f2(Number.isFinite(k) ? tick(sw.wrongIfFired.close + k) : sw.wrongIfFired.close)} at ${azOf(Date.parse(sw.wrongIfFired.barStartUtc))} AZ)`},
          wrongIfFired: sw.wrongIfFired, expectedNext: null, boxes: [], boxesLabel: null, wrongIf: null, legs: [], ruleChecks: []};
      } else {
        const labels = [owner.wave];
        for (let i = 1; i < sw.legs.length; i++) labels.push(nextWaveName(labels[i - 1]));
        const legs = sw.legs;
        const i = legs.length - 1, leg = legs[i], L = labels[i];
        const len = Math.abs(leg.ext.price - leg.start.price);
        const {boxes, ruler, label: boxesLabel} = legBoxes(i, legs, labels, owner);
        const checks = ruleChecks(legs, labels, owner);
        // Minimum ratio before a NEAR_END (P6a): C >= 1.0 x A; W2 / B >= 0.382; W4 >= 0.236; W3 >= 1.0 x W1; else any box.
        const minOk = box => (box.displayOnly ? false : L === "C" || L === "W3" ? (box.ratio ?? 0) >= 1 : L === "W2" || L === "B" ? (box.ratio ?? 0) >= 0.382 : L === "W4" ? (box.ratio ?? 0) >= 0.236 : true);
        const near = boxes.filter(minOk).map(bx => ({bx, d: Math.abs(bx.price - leg.ext.price)})).filter(x => x.d <= NEAR_END_POINTS + 1e-9).sort((a, b) => a.d - b.d)[0] ?? null;
        const pull = leg.react ? Math.abs(leg.ext.price - leg.react.price) : 0;
        const candidate = i > 0 || leg.ext.t !== startBar ? len > 0 && pull >= Math.max(settings.minPts, settings.candidateRatio * len) : false;
        const status = checks.some(c => c.status === "FAIL") ? "COUNT_INVALID" : candidate ? "CANDIDATE_END" : near ? "NEAR_END" : "RUNNING";
        const endBasis = status === "CANDIDATE_END" ? (near ? "P6b REACTION: box within 3.00 + pullback >= 0.236 on closed 10m bars" : "P5 first move: pullback >= 0.236 on closed 10m bars (no box within 3.00)")
          : status === "NEAR_END" ? `P6a APPROACH: within 3.00 of ${near.bx.label} ${f2(Number.isFinite(k) ? tick(near.bx.price + k) : near.bx.price)}` : null;
        const up = leg.dir === "UP";
        // Wrong-if: RUNNING / NEAR_END = a 10m close back past the leg start. CANDIDATE_END = a 10m close past the next box beyond the
        // extreme (that box is where the wave would be "not done"), else past the extreme itself.
        let wrong;
        if (status === "CANDIDATE_END") {
          const beyond = boxes.filter(bx => (up ? bx.price > leg.ext.price : bx.price < leg.ext.price)).sort((a, b) => (up ? a.price - b.price : b.price - a.price))[0];
          const p = beyond ? beyond.price : leg.ext.price;
          wrong = {price: p, rule: `${ruleText(up ? "above" : "below", p)} = ${L} not done`};
        } else {
          const p = leg.start.price;
          wrong = {price: p, rule: `${ruleText(up ? "below" : "above", p)} = ${L} ${leg.dir} count wrong`};
        }
        const hardLimit = L === "B" && i >= 1 ? {price: legs[i - 1].start.price, rule: `zigzag B hard limit: ${ruleText(up ? "above" : "below", legs[i - 1].start.price)} (a flat B may pass it; warning)`}
          : L === "W2" ? (() => { const w1 = i >= 1 ? legs[i - 1].start.price : null; return w1 === null ? null : {price: w1, rule: `P1.1 W2 never beyond the W1 start: ${ruleText(up ? "below" : "above", w1)}`}; })() : null;
        // Expected next wave, provisional from the running extreme: a retrace-type next = 0.382–0.618 (mid 0.5) of this leg; a C next =
        // this extreme ∓ A × 1.0 (to 1.272); a W3 next = W1 × 1.0–1.618 (mid 1.618); a W5 next = W1 × 0.618–1.0.
        const nx = nextWaveName(L), nd = flip(leg.dir);
        let zone = null;
        const sgn = nd === "UP" ? 1 : -1;
        if (nx && (RETRACE_WAVES.has(nx) || nx === "A")) zone = {low: tick(leg.ext.price + sgn * len * 0.382), mid: tick(leg.ext.price + sgn * len * 0.5), high: tick(leg.ext.price + sgn * len * 0.618), basis: `0.382–0.618 retrace of ${L} (provisional, from the running extreme)`};
        else if (nx === "C" && i >= 1) { const a = Math.abs(legs[i - 1].ext.price - legs[i - 1].start.price); zone = {low: tick(leg.ext.price + sgn * a), mid: tick(leg.ext.price + sgn * a), high: tick(leg.ext.price + sgn * a * 1.272), basis: "B end ∓ A × 1.0–1.272 (provisional)"}; }
        else if (nx === "W3" || nx === "W5") {
          const w1 = (() => { for (let j = i; j >= 0; j--) if (labels[j] === "W1") return Math.abs(legs[j].ext.price - legs[j].start.price); const w = owner.waves.find(x => x.wave === "W1" && x.start !== null && x.end !== null); return w ? Math.abs(w.end - w.start) : null; })();
          if (w1) zone = nx === "W3" ? {low: tick(leg.ext.price + sgn * w1), mid: tick(leg.ext.price + sgn * w1 * 1.618), high: tick(leg.ext.price + sgn * w1 * 1.618), basis: "W2 end ± W1 × 1.0–1.618 (provisional)"}
            : {low: tick(leg.ext.price + sgn * w1 * 0.618), mid: tick(leg.ext.price + sgn * w1), high: tick(leg.ext.price + sgn * w1), basis: "W4 end + W1 × 0.618–1.0 (provisional)"};
        }
        const zoneOut = zone ? {...zone, lowDisplay: priceOut(Math.min(zone.low, zone.high), k).displayPrice, highDisplay: priceOut(Math.max(zone.low, zone.high), k).displayPrice, midDisplay: priceOut(zone.mid, k).displayPrice,
          low: Math.min(zone.low, zone.high), high: Math.max(zone.low, zone.high)} : null;
        const dp = p => f2(Number.isFinite(k) ? tick(p + k) : p);
        const legsOut = legs.map((g, j) => ({wave: labels[j], direction: g.dir, start: {...priceOut(g.start.price, k), atUtc: isoOf(g.start.t), timeAz: azOf(g.start.t), owner: g.start.owner === true},
          extreme: {...priceOut(g.ext.price, k), atUtc: isoOf(g.ext.t), timeAz: azOf(g.ext.t)}, lengthPts: Math.round(Math.abs(g.ext.price - g.start.price) * 100) / 100,
          status: j < i ? "CANDIDATE_END" : status, confirmedAtUtc: isoOf(g.confirmedAtMs)}));
        const prevText = i > 0 ? `${labels[i - 1]} ${legs[i - 1].dir} ${dp(legs[i - 1].start.price)} → ${dp(legs[i - 1].ext.price)} (CANDIDATE end); ` : "";
        bot = {available: true, status, window, endBasis,
          leading: {wave: L, direction: leg.dir, status, start: legsOut[i].start, extreme: legsOut[i].extreme, lengthPts: legsOut[i].lengthPts,
            text: `${prevText}${L} ${leg.dir} from ${dp(leg.start.price)}, ${up ? "high" : "low"} so far ${dp(leg.ext.price)} (${status})`},
          expectedNext: nx ? {wave: nx, direction: nd, text: `${nx} ${nd}`, zone: zoneOut} : null,
          boxes: boxes.slice(0, 6).map(bx => ({...bx, displayPrice: priceOut(bx.price, k).displayPrice,
            status: (up ? leg.ext.price >= bx.price : leg.ext.price <= bx.price) && !bx.displayOnly && i > 0 ? "TOUCHED" : bx.status})),
          boxesRuler: ruler, boxesLabel, wrongIf: wrongOut(wrong, k), hardLimit: hardLimit ? wrongOut(hardLimit, k) : null,
          legs: legsOut, innerSwingsOfOwnerWave: sw.innerSwings, ruleChecks: checks, thresholds: settings};
      }
    }
  }
  // AI read beside the code's count (never overwrites it): the latest Wave Reader AI read, when fresh and it has this degree.
  if (bot?.available && aiWaveRead && Array.isArray(aiWaveRead.counts)) {
    const at = Date.parse(aiWaveRead.asOf ?? ""), c = aiWaveRead.counts.find(x => x?.degree === degree);
    const age = minutes(nowMs, at);
    if (c && age !== null && age <= AI_READ_MAX_AGE_MIN) bot.aiRead = {source: "WAVE_READER_AI", asOf: isoOf(at), ageMin: age,
      wave: waveName(c.wave) ?? String(c.wave ?? ""), direction: c.direction ?? null, status: c.status ?? null, besideCodeCount: true, overwritesCodeCount: false};
  }
  // Agreement: same wave + direction as the owner's active wave = yes; another wave = no (FLAG ONLY: it does not make the card UNKNOWN
  // and does not touch the count gate); no owner count = none.
  let agrees = "none", disagreement = null;
  if (owner.available && bot?.available && bot.leading?.wave) {
    agrees = bot.leading.wave === owner.wave && bot.leading.direction === owner.direction && bot.status !== "COUNT_INVALID" && bot.status !== "WRONG_IF_FIRED" ? "yes" : "no";
    if (agrees === "no") {
      const text = `BOT DISAGREES: ${bot.leading.text}`;
      disagreement = {text, policy: "FLAG_ONLY", key: sha([degree, owner.wave, owner.direction, owner.from.price, bot.leading.wave, bot.leading.direction,
        bot.leading.start?.price ?? null, bot.status === "WRONG_IF_FIRED" ? "WIF" : bot.status === "COUNT_INVALID" ? "INV" : "LEG"]).slice(0, 20)};
    }
  }
  const reader = buildReaderBlockV1({owner, bot, agrees, freshness, k});
  return {...base, available: owner.available || Boolean(bot?.available),
    owner: owner.available ? {...owner, from: {...owner.from, ...priceOut(owner.from.price, k)}, ...(owner.to ? {to: {...owner.to, ...priceOut(owner.to.price, k)}} : {}), wrongIf: wrongOut(owner.wrongIf, k),
      boxes: owner.boxes.map(bx => ({...bx, displayPrice: priceOut(bx.price, k).displayPrice})), waves: undefined, priorWave: owner.priorWave} : owner,
    bot, freshness, agreesWithOwner: agrees, disagreement, reader};
}

/** The fixed reader block (Engine 3 and every reader take ONLY these fields, as EVIDENCE). */
export function buildReaderBlockV1({owner, bot, agrees, freshness, k}) {
  const stale = freshness.stale === true;
  const st = s => (stale ? "UNKNOWN" : s);
  return {schema: TWO_LANE_READER_SCHEMA, evidenceOnly: true, noVeto: true, noPermissionCreated: true,
    owner: owner.available ? {expectedNext: owner.expectedNext?.text ?? null, status: st(owner.status), wrongIf: wrongOut(owner.wrongIf, k), ageMin: owner.ageMin,
      publishFromUtc: owner.publishFromUtc} : {expectedNext: null, status: "UNKNOWN", wrongIf: null, ageMin: null, publishFromUtc: null},
    bot: bot?.available ? {expectedNext: bot.expectedNext?.text ?? null, status: st(bot.status), wrongIf: bot.wrongIf ?? null, ageMin: freshness.ageMin,
      label: BOT_LANE_LABEL} : {expectedNext: null, status: "UNKNOWN", wrongIf: null, ageMin: freshness.ageMin, label: BOT_LANE_LABEL},
    agreesWithOwner: agrees, stale, readerStatus: stale ? "UNKNOWN" : "OK", lastBarCheckedAz: freshness.lastBarCheckedAz, lastBarCloseUtc: freshness.lastBarCloseUtc};
}

/** Reader view at read time (wave-read-inputs is served from a cached snapshot): ages and staleness from nowMs. */
export function twoLaneReaderViewV1(reader, nowMs) {
  if (!reader || typeof reader !== "object") return reader;
  const age = minutes(nowMs, Date.parse(reader.lastBarCloseUtc ?? ""));
  const stale = reader.stale === true || (globexSessionV1(nowMs).open && (age === null || age > STALE_AFTER_MIN));
  const st = s => (stale ? "UNKNOWN" : s);
  const ownerAge = minutes(nowMs, Date.parse(reader.owner?.publishFromUtc ?? ""));
  return {...reader, stale, readerStatus: stale ? "UNKNOWN" : "OK",
    owner: reader.owner ? {...reader.owner, status: st(reader.owner.status), ageMin: ownerAge ?? reader.owner.ageMin} : reader.owner,
    bot: reader.bot ? {...reader.bot, status: st(reader.bot.status), ageMin: age} : reader.bot};
}

/** Every two-lane degree. bars10m must be in the owner levels' contract (ownerLayerInputsV1); k = the chart offset (levels + k). */
export function buildTwoLaneCardsV1({cards = null, bars10m = [], evaluationTimeMs = null, barTranslation = null, contractsMatch = true, aiWaveRead = null, symbol = "ES", degrees = TWO_LANE_DEGREES} = {}) {
  const base = {schema: TWO_LANE_SCHEMA, readOnly: true, displayOnly: true, evidenceOnly: true, noExecution: true, noPermissionCreated: true,
    noOwnerLabelChange: true, noCountGateEffect: true, policy: {disagreement: "FLAG_ONLY", engine3: "EVIDENCE_ONLY_NO_VETO"}};
  if (symbol !== "ES") return {...base, available: false, reason: "ES_ONLY"};
  if (!cards || typeof cards !== "object") return {...base, available: false, reason: "NO_CARDS"};
  const nowMs = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  const k = Number(barTranslation?.subtract);
  const kk = Number.isFinite(k) && k !== 0 ? k : null;
  const contracts = {levels: barTranslation?.to ?? null, bars: barTranslation?.from ?? null};
  const bars = contractsMatch ? closedBarsV1(bars10m, nowMs) : [];
  const out = {};
  for (const d of degrees) out[d] = buildDegreeLanesV1({card: cards[d], degree: d, bars, nowMs, k: kk, contracts, aiWaveRead});
  return {...base, available: true, symbol: "ES", evaluatedAtUtc: isoOf(nowMs), degreeOrder: [...degrees], degrees: out,
    ...(contractsMatch ? {} : {reason: "CONTRACT_GUARD_NOT_OK_NO_BARS"})};
}

/** Cards with `lanes` added (a new object per laned card; no existing field changed or removed). */
// E7 (reviewer #1051): every {price} object under lanes must carry displayPrice, or the Engine 3 v7 / Engine 29 roll
// translation fails closed (ENGINE22_ROLL_TRANSLATION_INCOMPLETE). Fill any missing one from the lane's display offset.
export function withDisplayPricesV1(o, k) {
  if (Array.isArray(o)) return o.map(x => withDisplayPricesV1(x, k));
  if (!o || typeof o !== "object") return o;
  const out = {};
  for (const [key, v] of Object.entries(o)) out[key] = withDisplayPricesV1(v, k);
  if (fin(o.price) !== null && fin(o.displayPrice) === null) out.displayPrice = Number.isFinite(k) ? tick(o.price + k) : o.price;
  return out;
}

export function withLanesOnCardsV1(currentWavelength, twoLane) {
  const nov = currentWavelength?.ownerNov29LowerDegree;
  if (!nov || typeof nov !== "object" || !twoLane?.available) return currentWavelength;
  const root = {...currentWavelength, ownerNov29LowerDegree: {...nov}};
  for (const d of twoLane.degreeOrder ?? []) if (nov[d] && typeof nov[d] === "object" && twoLane.degrees?.[d]) root.ownerNov29LowerDegree[d] = {...nov[d], lanes: withDisplayPricesV1(twoLane.degrees[d], twoLane.degrees[d].displayPlus)};
  return root;
}

/** One phone line per NEW disagreement (existing Engine 22 alert path; normal priority; deduped by the disagreement key). */
export function botLaneAlertEventsV1(twoLane) {
  if (!twoLane?.available) return [];
  const out = [];
  for (const d of twoLane.degreeOrder ?? []) {
    const lane = twoLane.degrees?.[d];
    if (!lane?.disagreement || lane.freshness?.stale) continue;
    const o = lane.owner;
    out.push({id: `bot-lane:${d}:${lane.disagreement.key}`, kind: BOT_LANE_ALERT_KIND, transitionState: "PROPOSED_PENDING_OWNER", degree: d,
      alert: {title: `Engine 22: ${NAMES[d] ?? d} bot lane disagrees`,
        message: [`${NAMES[d] ?? d} owner: ${o?.wave ?? "?"} ${o?.direction ?? ""} (${o?.status ?? "?"}).`, lane.disagreement.text + ".",
          lane.bot?.wrongIf?.displayRule ? `Bot wrong-if: ${lane.bot.wrongIf.displayRule}.` : null,
          `Prices ${lane.displayContract ?? "chart"}. BOT — UNVERIFIED, evidence only. Owner label unchanged. Research only.`].filter(Boolean).join("\n")}});
  }
  return out;
}
