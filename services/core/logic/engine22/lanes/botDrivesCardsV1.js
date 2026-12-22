// Engine 22: the bot drives the Submicro card (owner Brian 12/22/2026 12:21 AZ "yes he should kill line and stops"; 12:22 AZ "I want the
// bot to run the Submicro card on its own, on closed 10-minute candles, and recount by itself when a count breaks. Grade every call after
// the close, turn repeated misses into lessons, and send me one short daily note. Micro and above stay mine for now. My word still wins
// any time."). Rule sheet docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md (WAVE_RULES E8). Switch ENGINE22_BOT_DRIVES_CARDS (off by default).
//
// For each degree in the switch (Submicro only today): the published card = the bot's count on closed 10m bars, started at the owner
// card's active wave (the owner's newer decision always wins: a new owner card = a new start). Its kill line feeds the C1 count gate.
// A break kills the gate until the next closed 10m bar; then the bot publishes its own recount. Every call is logged (append-only),
// alerted once, graded after the close and summarised in one daily note. Never writes owner-anchors.json, never confirms a wave end,
// never says buy or sell. Strategy 1 PAPER is mirrored to Ironbeam: a bot kill stops new trades there too (Engine 22 only removes
// permission). Switch off = nothing here runs (byte-identical output).
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {retraceSixBoxLevelsV1} from "../wave/buildOwnerNov29LowerDegreeResearchV1.js";
import {globexSessionV1} from "../gate/countGateV1.js";
import {BOT_DEGREE_SETTINGS, BOT_LANE_ALERT_KIND, STALE_AFTER_MIN, NEAR_END_POINTS, closedBarsV1, ownerLaneV1, nextWaveName, waveName,
  withDisplayPricesV1, buildReaderBlockV1} from "./buildTwoLaneCardsV1.js";

export const BOT_DRIVES_SCHEMA = "engine22.botDrivenCard.v1";
export const BOT_DRIVES_ENV = "ENGINE22_BOT_DRIVES_CARDS";
// Degrees the rule sheet allows the bot to drive (owner 12/22 12:22 AZ: Submicro only; "Micro and above stay mine for now").
export const BOT_DRIVES_ALLOWED = Object.freeze(["submicro"]);
export const BOT_DRIVES_LABEL = "BOT-DRIVEN (owner 12/22 12:22 AZ)";
export const BOT_CARD_CALL_KINDS = Object.freeze(["NEW_WAVE", "MERGED", "WAVE_END_CANDIDATE", "BREAK", "RECOUNT"]);
export const ALERT_KINDS = new Set(["NEW_WAVE", "MERGED", "BREAK", "RECOUNT"]);
export const ALERT_MAX_AGE_MIN = 20;          // only calls this recent alert (nothing old on the first run)
export const MAX_RECOUNTS = 50;
export const C_CAP_RATIO = 1.618;             // P3 intraday cap (Submicro never past 1.618)
export const DAILY_GRADE_AZ_MINUTE = 14 * 60 + 15; // grade + daily note at or after 14:15 AZ
const BAR = 600000;
const EXT_RATIOS = Object.freeze([0.618, 0.786, 1, 1.272, 1.382, 1.618]);
const W5_RATIOS = Object.freeze([0.382, 0.618, 1, 1.272, 1.382, 1.618]);
const NAMES = {submicro: "Submicro", micro: "Micro", minute: "Minute"};
const RETRACE = new Set(["W2", "W4", "A", "B"]);
const IMPULSE = new Set(["W1", "W2", "W3", "W4", "W5"]);

const tick = v => Math.round(v / 0.25) * 0.25;
const fin = v => (typeof v === "number" && Number.isFinite(v) ? v : null);
const f2 = v => Number(v).toFixed(2);
const flip = d => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);
const sha = x => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const isoOf = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const azOf = ms => (Number.isFinite(ms) ? new Date(ms - 7 * 3600000).toISOString().slice(0, 16).replace("T", " ") : null);
const azPt = ms => { const s = azOf(ms); return s ? {dateAz: s.slice(0, 10), timeAz: s.slice(11, 16)} : {dateAz: null, timeAz: null}; };
const azDay = ms => azOf(ms)?.slice(0, 10) ?? null;
const azMinute = ms => { const s = azOf(ms); return s ? Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) : NaN; };
const past = (close, line) => (line.type === "CLOSE_BELOW" ? close < line.price : close > line.price);
const sideWord = type => (type === "CLOSE_BELOW" ? "below" : "above");
const against = dir => (dir === "UP" ? "CLOSE_BELOW" : "CLOSE_ABOVE"); // a close back past a wave's start, against its direction

/** Switch: "off" / empty = []; "submicro" (comma list) = the bot drives those degrees. Names the sheet does not allow are ignored. */
export function botDrivesDegreesV1(env = process.env) {
  const raw = String(env?.[BOT_DRIVES_ENV] ?? "").trim().toLowerCase();
  if (!raw || ["off", "0", "no", "false", "none"].includes(raw)) return {on: false, degrees: [], ignored: [], raw};
  const asked = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
  const degrees = asked.filter(d => BOT_DRIVES_ALLOWED.includes(d));
  return {on: degrees.length > 0, degrees, ignored: asked.filter(d => !BOT_DRIVES_ALLOWED.includes(d)), raw};
}

// ---- The count (one origin; leg by leg on closed bars) ---------------------------------------------------------------------------
function newCount({origin, armedAtMs, ownerWaves = [], n = 0, why = null, priorFromT = null}) {
  return {n, why, origin, armedAtMs, ownerWaves, priorFromT,
    legs: [{wave: origin.wave, dir: origin.dir, start: {price: origin.price, t: origin.t}, ext: {price: origin.price, t: origin.t}, react: null,
      labelledAtMs: armedAtMs, candidateAtMs: null, origin: true}]};
}
// Most recent leg with this name (bot legs first, then the owner's completed waves before the start).
function findWave(count, name, beforeIdx = count.legs.length) {
  for (let j = beforeIdx - 1; j >= 0; j--) if (count.legs[j].wave === name) return {start: count.legs[j].start.price, end: count.legs[j].ext.price, leg: count.legs[j], j};
  if (count.n === 0) { const w = [...count.ownerWaves].reverse().find(x => x.wave === name && x.start !== null && x.end !== null); if (w) return {start: w.start, end: w.end, leg: null, j: -1}; }
  return null;
}
const lineOf = (price, type, basis, armedAtMs) => ({price: tick(price), type, timeframe: "10m", basis, armedAtMs,
  rule: `10m close ${sideWord(type)} ${f2(tick(price))}`});

/** Kill lines in force for the count's leading wave (rule sheet §4). primary = the card's killRule; extra = checked by the bot too. */
export function countLinesV1(count) {
  const legs = count.legs, i = legs.length - 1, L = legs[i], W = L.wave;
  const arm = ms => Math.max(Number.isFinite(ms) ? ms : -Infinity, count.armedAtMs);
  const origin = legs[0];
  const originLine = lineOf(origin.start.price, against(origin.dir), `${origin.wave} ${origin.dir} start ${f2(origin.start.price)} broken (the count's own start)`, count.armedAtMs);
  const extra = [];
  // C cap: B end ∓ 1.618 × A (the last Submicro box), for a C and for the W1 right after it.
  const cCap = cIdx => {
    const c = legs[cIdx], b = findWave(count, "B", cIdx), a = findWave(count, "A", cIdx);
    if (!c || !b || !a) return null;
    const aLen = Math.abs(a.end - a.start), sgn = c.dir === "UP" ? 1 : -1;
    return lineOf(b.end + sgn * aLen * C_CAP_RATIO, c.dir === "UP" ? "CLOSE_ABOVE" : "CLOSE_BELOW", `C past B ∓ 1.618 × A (P3 intraday cap): the A-B-C read is wrong`, arm(c.labelledAtMs));
  };
  let primary;
  if (W === "C" || W === "A" || W === "B") {
    const aIdx = (() => { for (let j = i; j >= 0; j--) if (legs[j].wave === "A") return j; return -1; })();
    if (aIdx > 0) { // A after a bot W5: the whole impulse retraced = 1.000 hard limit
      const w1 = findWave(count, "W1", aIdx);
      primary = w1 ? lineOf(w1.start, against(legs[aIdx - 1]?.dir === "UP" ? "UP" : "DOWN"), `the whole impulse retraced past its W1 start ${f2(w1.start)} (1.000 = hard limit)`, arm(legs[aIdx].labelledAtMs)) : originLine;
    } else primary = originLine;
    if (W === "C") { const cap = cCap(i); if (cap) extra.push(cap); }
  } else if (W === "W1") {
    const cap = i > 0 && legs[i - 1].wave === "C" ? cCap(i - 1) : null;
    primary = cap ?? originLine;
  } else {
    const w1 = findWave(count, "W1", i);
    if (!w1) primary = originLine;
    else {
      const w1Dir = w1.end > w1.start ? "UP" : "DOWN";
      if (W === "W2" || W === "W3") primary = lineOf(w1.start, against(w1Dir), `P1.1 W2 never beyond the W1 start ${f2(w1.start)}`, arm((findWave(count, "W2", i + 1)?.leg ?? L).labelledAtMs));
      else primary = lineOf(w1.end, against(w1Dir), `P1.3 W4 never closes into W1 territory (W1 end ${f2(w1.end)})`, arm((findWave(count, "W4", i + 1)?.leg ?? L).labelledAtMs));
      if (W === "W5") {
        const w3 = findWave(count, "W3", i), w4 = findWave(count, "W4", i);
        if (w3 && w4) {
          const l1 = Math.abs(w1.end - w1.start), l3 = Math.abs(w3.end - w3.start);
          if (l3 < l1) extra.push(lineOf(w4.end + (w1Dir === "UP" ? 1 : -1) * l3, w1Dir === "UP" ? "CLOSE_ABOVE" : "CLOSE_BELOW", `P1.2 W3 never the shortest: W5 past W4 + W3 (${f2(l3)})`, arm(L.labelledAtMs)));
        }
      }
    }
  }
  return {primary, extra};
}

/** One closed bar into the count (mutates). Returns the calls it made (NEW_WAVE / MERGED / WAVE_END_CANDIDATE). */
function stepCount(count, b, settings) {
  const calls = [];
  const cur = count.legs[count.legs.length - 1], up = cur.dir === "UP", closeMs = b.t + BAR;
  const beyond = up ? b.h > cur.ext.price : b.l < cur.ext.price;
  if (beyond) { cur.ext = {price: up ? b.h : b.l, t: b.t}; cur.react = null; cur.candidateAtMs = null; }
  if (count.legs.length > 1 && (up ? b.l < cur.start.price : b.h > cur.start.price)) {
    count.legs.pop();
    const prev = count.legs[count.legs.length - 1];
    prev.ext = {price: up ? b.l : b.h, t: b.t}; prev.react = null; prev.candidateAtMs = null;
    calls.push({kind: "MERGED", atMs: closeMs, wave: prev.wave, dir: prev.dir, merged: cur.wave, price: prev.ext.price,
      text: `${cur.wave} ${cur.dir} passed its start ${f2(cur.start.price)}: ${prev.wave} ${prev.dir} extends to ${f2(prev.ext.price)}`});
    return calls;
  }
  if (beyond) return calls;
  const opp = up ? b.l : b.h;
  if (!cur.react || (up ? opp < cur.react.price : opp > cur.react.price)) cur.react = {price: opp, t: b.t};
  const len = Math.abs(cur.ext.price - cur.start.price), pull = Math.abs(cur.ext.price - cur.react.price);
  if (len > 0 && cur.candidateAtMs === null && pull >= Math.max(settings.minPts, settings.candidateRatio * len)) {
    cur.candidateAtMs = closeMs;
    calls.push({kind: "WAVE_END_CANDIDATE", atMs: closeMs, wave: cur.wave, dir: cur.dir, price: cur.ext.price, extT: cur.ext.t, start: cur.start.price,
      lengthPts: len, text: `${cur.wave} ${cur.dir} end CANDIDATE ${f2(cur.ext.price)} (pullback ${f2(pull)} >= 0.236)`});
  }
  if (len > 0 && pull >= Math.max(settings.minPts, settings.newLegRatio * len)) {
    const nx = nextWaveName(cur.wave), nd = flip(cur.dir);
    count.legs.push({wave: nx, dir: nd, start: {price: cur.ext.price, t: cur.ext.t}, ext: {price: cur.react.price, t: cur.react.t}, react: null,
      labelledAtMs: closeMs, candidateAtMs: null});
    calls.push({kind: "NEW_WAVE", atMs: closeMs, wave: nx, dir: nd, price: cur.ext.price, startT: cur.ext.t, prevLength: len,
      text: `${cur.wave} ${cur.dir} ended ${f2(cur.ext.price)} (pullback ${f2(pull)} >= 0.382): ${nx} ${nd} from ${f2(cur.ext.price)}`});
  }
  return calls;
}

/**
 * The bot's count for one degree on closed bars (pure). Starts at `start` (owner point or a stored recount), steps bar by bar, detects
 * breaks (a close past a kill line armed before that bar closed) and recounts on the next closed bar (rule sheet §5).
 */
export function runBotCountV1({start, bars, nowMs, settings, ownerWaves = [], priorWave = null}) {
  const calls = [], breaks = [];
  let count = newCount({origin: start, armedAtMs: start.armedAtMs, ownerWaves, n: start.n ?? 0, why: start.why ?? null});
  let pendingBreak = null;
  const startBar = start.t - (((start.t % BAR) + BAR) % BAR);
  const seq = bars.filter(b => b.t >= startBar);
  for (let idx = 0; idx < seq.length; idx++) {
    const b = seq[idx], closeMs = b.t + BAR;
    if (pendingBreak) {
      // The next closed bar after a break: the bot publishes its recount (armed from this bar's close).
      const rc = recountAfterBreak({count, brk: pendingBreak, bars: seq, uptoIdx: idx, armedAtMs: closeMs, priorWave});
      calls.push({kind: "RECOUNT", atMs: closeMs, wave: rc.origin.wave, dir: rc.origin.dir, price: rc.origin.price, startT: rc.origin.t, n: rc.n,
        candidates: rc.candidates, text: `recount #${rc.n}: ${rc.candidates[0].text} (after ${pendingBreak.text})`, killLine: {price: tick(rc.origin.price), type: against(rc.origin.dir)}});
      count = newCount({origin: rc.origin, armedAtMs: closeMs, ownerWaves: [], n: rc.n, why: rc.why, priorFromT: rc.priorFromT});
      // Re-run the new count over the bars from its origin up to and including this one (breaks only after its armed time).
      for (const bb of seq.slice(0, idx + 1)) if (bb.t >= rc.originBarT) calls.push(...stepCount(count, bb, settings).map(c => ({...c, n: count.n, replay: true})));
      pendingBreak = null;
      if (count.n >= MAX_RECOUNTS) break;
      continue;
    }
    if (b.t > start.t || count.n > 0) {
      const {primary, extra} = countLinesV1(count);
      const fired = [primary, ...extra].find(ln => closeMs > ln.armedAtMs && past(b.c, ln));
      if (fired) {
        const L = count.legs[count.legs.length - 1];
        pendingBreak = {atMs: closeMs, barStartMs: b.t, close: b.c, line: fired, n: count.n, leading: {wave: L.wave, dir: L.dir, start: L.start.price, ext: L.ext.price, startT: L.start.t},
          text: `${L.wave} ${L.dir} count broken: 10m close ${f2(b.c)} ${sideWord(fired.type)} ${f2(fired.price)} at ${azOf(b.t)} AZ (${fired.basis})`};
        breaks.push(pendingBreak);
        calls.push({kind: "BREAK", atMs: closeMs, wave: L.wave, dir: L.dir, price: fired.price, close: b.c, n: count.n, line: {price: fired.price, type: fired.type, basis: fired.basis}, text: pendingBreak.text});
        stepCount(count, b, settings);
        continue;
      }
    }
    calls.push(...stepCount(count, b, settings).map(c => ({...c, n: count.n})));
  }
  // Calls made while re-running a fresh recount over earlier bars are not logged (the bot made them at the recount, which is logged).
  return {count, calls: calls.filter(c => !c.replay), breaks, pendingBreak, lastBar: seq.length ? seq[seq.length - 1] : null};
}

// Rule sheet §5: ranked candidates; the leading one = A in the break direction from the last swing extreme before the break (P14).
function recountAfterBreak({count, brk, bars, uptoIdx, priorWave}) {
  const bd = brk.line.type === "CLOSE_BELOW" ? "DOWN" : "UP";
  const fromT = brk.leading.startT;
  let ext = null;
  for (const b of bars.slice(0, uptoIdx)) {
    if (b.t < fromT - (((fromT % BAR) + BAR) % BAR) || b.t > brk.barStartMs) continue;
    const p = bd === "DOWN" ? b.h : b.l;
    if (!ext || (bd === "DOWN" ? p > ext.price : p < ext.price)) ext = {price: p, t: b.t};
  }
  if (!ext) ext = {price: brk.leading.start, t: brk.leading.startT};
  if (bd === "DOWN" ? brk.leading.start > ext.price : brk.leading.start < ext.price) ext = {price: brk.leading.start, t: brk.leading.startT};
  const n = count.n + 1;
  const candidates = [
    {rank: 1, wave: "A", direction: bd, from: ext.price, text: `A ${bd} from ${f2(ext.price)} (P14: the first move after a turn is A)`, leading: true},
    {rank: 2, wave: "W1", direction: bd, from: ext.price, text: `W1 ${bd} from ${f2(ext.price)}`, leading: false},
    ...(count.n === 0 && brk.line.basis.includes("count's own start") && priorWave ? [{rank: 3, wave: priorWave, direction: bd, from: null,
      text: `owner ${priorWave} ${bd} still extending (owner start broken)`, leading: false}] : []),
  ];
  return {n, origin: {price: ext.price, t: ext.t, wave: "A", dir: bd}, originBarT: ext.t, candidates, priorFromT: count.origin.t,
    why: `${brk.text}; leading candidate ${candidates[0].text}`};
}

// ---- Boxes (P3, one ruler, Submicro never past 1.618) -----------------------------------------------------------------------------
const extBoxes = (base, len, dir, ratios, what) => ratios.map(r => ({key: `x${r}`, ratio: r, price: tick(base + (dir === "UP" ? 1 : -1) * len * r),
  label: `${what} × ${r === 1 ? "1.000" : String(r)}`, displayLabel: `${what} × ${r === 1 ? "1.000" : String(r)}`, status: "WATCH", displayOnly: false, levelType: "BOT_EXTENSION"}));
const retraceBoxes = (s, e, hardLimit, what) => (retraceSixBoxLevelsV1({impulseStart: s, impulseEnd: e, hardLimit, levelType: "BOT_RETRACEMENT"}) ?? [])
  .map(l => ({...l, label: String(l.label), displayLabel: String(l.displayLabel ?? l.label) + (l.isHardLimit ? "" : ` of ${what}`),
    status: "WATCH", displayOnly: l.displayOnly === true || l.isHardLimit === true}));

function boxesFor(count, ownerLevels, priorMove) {
  const legs = count.legs, i = legs.length - 1, leg = legs[i], L = leg.wave;
  if (i === 0 && count.n === 0) return {boxes: (ownerLevels ?? []).slice(0, 6).map(l => ({...l})), ruler: "OWNER_CARD_BOXES", label: "owner card boxes (same ruler)", rulerLegPts: null};
  if (RETRACE.has(L)) {
    const prev = i > 0 ? {wave: legs[i - 1].wave, start: legs[i - 1].start.price, end: legs[i - 1].ext.price} : priorMove;
    if (!prev || prev.start === prev.end) return {boxes: [], ruler: null, label: `${L}: no prior move to measure`, rulerLegPts: null};
    const hard = L === "W4" ? findWave(count, "W1", i)?.end ?? prev.start : prev.start;
    return {boxes: retraceBoxes(prev.start, prev.end, hard, prev.wave), ruler: `RETRACE_OF_${prev.wave}`, rulerLegPts: Math.abs(prev.end - prev.start),
      label: `${L} ${leg.dir} — retrace of ${prev.wave} ${f2(prev.start)} → ${f2(prev.end)} (${f2(Math.abs(prev.end - prev.start))} pts, Submicro swing)`};
  }
  if (L === "C" || L === "W3") {
    const what = L === "C" ? "A" : "W1", ref = findWave(count, what, i);
    if (!ref) return {boxes: [], ruler: null, label: `${L} boxes need ${what} (not known)`, rulerLegPts: null};
    const len = Math.abs(ref.end - ref.start);
    return {boxes: extBoxes(leg.start.price, len, leg.dir, EXT_RATIOS, what), ruler: `${what}_EXTENSION`, rulerLegPts: len,
      label: `${L} ${leg.dir} — from ${f2(leg.start.price)} ± ${what} (${f2(len)} pts) × 0.618–1.618`};
  }
  if (L === "W5") {
    const w1 = findWave(count, "W1", i);
    if (!w1) return {boxes: [], ruler: null, label: "W5 boxes need W1 (not known)", rulerLegPts: null};
    const len = Math.abs(w1.end - w1.start);
    return {boxes: extBoxes(leg.start.price, len, leg.dir, W5_RATIOS, "W1"), ruler: "W5_FROM_W4", rulerLegPts: len,
      label: `W5 ${leg.dir} — W4 end ${f2(leg.start.price)} + W1 (${f2(len)} pts) × 0.382–1.618`};
  }
  // W1: no boxes of its own until it ends (its NEXT row is the W2 retrace).
  return {boxes: [], ruler: null, label: `${L} ${leg.dir}: boxes once ${L} ends (W2 = retrace of W1)`, rulerLegPts: null};
}

// Touches from closed bars after the leg start (wick reaches the box), time = that bar's close. Display-only rows are never touched.
function touchBoxes(boxes, leg, bars, isOwnerBoxes) {
  const up = leg.dir === "UP";
  return boxes.map(bx => {
    if (bx.displayOnly) return bx;
    if (isOwnerBoxes && bx.status === "TOUCHED") return bx;
    const hit = bars.find(b => b.t >= leg.start.t && (up ? b.h >= bx.price : b.l <= bx.price));
    if (!hit || !(up ? leg.ext.price >= bx.price : leg.ext.price <= bx.price)) return {...bx, status: isOwnerBoxes ? bx.status ?? "WATCH" : "WATCH"};
    return {...bx, status: "TOUCHED", touchedAt: isoOf(hit.t + BAR), touchedAtUtc: isoOf(hit.t + BAR), touchBarStartUtc: isoOf(hit.t),
      touchEvidenceAvailable: true, touchEvidenceType: "ES_10M_COMPLETED_OHLC",
      touchEvidence: {verified: true, evidenceClass: "COMPLETED_CANDLE", rule: up ? "BAR_HIGH_AT_OR_ABOVE_LEVEL" : "BAR_LOW_AT_OR_BELOW_LEVEL", [up ? "high" : "low"]: up ? hit.h : hit.l}};
  });
}

// P1 checks on the bot labels (display; the kill lines above are what stop trading).
function ruleChecks(count) {
  const out = [], g = n => findWave(count, n);
  const w1 = g("W1"), w2 = g("W2"), w3 = g("W3"), w4 = g("W4"), w5 = g("W5"), a = g("A"), b = g("B");
  const up = w1 ? w1.end > w1.start : null;
  if (w1 && w2 && w2.j >= 0) out.push({rule: "P1.1 W2 never beyond the W1 start", status: (up ? w2.end > w1.start : w2.end < w1.start) ? "PASS" : "WICK_PAST (close decides)"});
  if (w1 && w4 && w4.j >= 0) out.push({rule: "P1.3 W4 never in W1 territory", status: (up ? w4.end > w1.end : w4.end < w1.end) ? "PASS" : "WICK_PAST (close decides)"});
  if (w1 && w3 && w5 && w5.j >= 0) { const l1 = Math.abs(w1.end - w1.start), l3 = Math.abs(w3.end - w3.start), l5 = Math.abs(w5.end - w5.start);
    out.push({rule: "P1.2 W3 never the shortest", status: l3 < l1 && l3 < l5 ? "WICK_PAST (close decides)" : "PASS"}); }
  if (a && b && b.j >= 0) out.push({rule: "B past the A start (zigzag limit; a flat B may pass it)", status: (a.end < a.start ? b.end > a.start : b.end < a.start) ? "WARNING" : "PASS"});
  return out;
}

const markOf = w => (/^W[1-5]$/.test(w) ? w.slice(1) : w);
const waveField = w => (/^W[1-5]$/.test(w) ? Number(w.slice(1)) : w);

/**
 * One bot-driven card (pure). ownerCard = the owner's published card (roll display applied). Returns {card, summary, calls, breaks,
 * store} or {card: ownerCard, summary: {available: false, reason}} when the bot cannot drive it (no owner point, no bars).
 */
export function buildBotDrivenCardV1({ownerCard, degree = "submicro", bars = [], nowMs, k = null, stored = null}) {
  const settings = BOT_DEGREE_SETTINGS[degree] ?? BOT_DEGREE_SETTINGS.submicro;
  const name = NAMES[degree] ?? degree, DEG = name.toUpperCase();
  const owner = ownerLaneV1(ownerCard, degree, nowMs);
  const keep = reason => ({card: ownerCard, summary: {schema: BOT_DRIVES_SCHEMA, degree, available: false, drivenByBot: false, reason}, calls: [], breaks: [], store: stored});
  if (!owner.available) return keep(`NO_OWNER_POINT:${owner.reason}`);
  if (!bars.length) return keep("NO_CLOSED_10M_BARS");
  const ownerPub = Date.parse(ownerCard.publishFromUtc ?? ownerCard.publishedAtUtc ?? "");
  const ownerT = Date.parse(owner.from.atUtc);
  const ownerKey = sha([degree, ownerCard.ownerDecision?.id ?? null, ownerCard.stage ?? null, owner.wave, owner.direction, owner.from.price, owner.from.atUtc, ownerCard.publishFromUtc ?? null]).slice(0, 24);
  const ownerWaves = owner.waves.filter(w => w.wave !== owner.wave || w.end !== null);
  // Start: the latest stored recount for this owner card that was published by now (point in time), else the owner point.
  const recs = stored?.ownerKey === ownerKey && Array.isArray(stored.recounts) ? stored.recounts.filter(r => Date.parse(r.publishedAtUtc) <= nowMs) : [];
  const last = recs[recs.length - 1] ?? null;
  const start = last ? {price: last.origin.price, t: Date.parse(last.origin.atUtc), wave: last.origin.wave, dir: last.origin.dir, armedAtMs: Date.parse(last.publishedAtUtc), n: last.n, why: last.why}
    : {price: owner.from.price, t: ownerT, wave: owner.wave, dir: owner.direction, armedAtMs: Number.isFinite(ownerPub) ? ownerPub : ownerT + BAR, n: 0, why: null};
  const run = runBotCountV1({start, bars, nowMs, settings, ownerWaves: last ? [] : ownerWaves, priorWave: owner.priorWave?.wave ?? null});
  const {count, pendingBreak} = run;
  const legs = count.legs, i = legs.length - 1, leg = legs[i], L = leg.wave, up = leg.dir === "UP";
  // Prior move for a recount A (its boxes = the retrace of the move that ended at the recount origin).
  const priorMove = count.n > 0 ? (() => {
    const from = Number.isFinite(count.priorFromT) ? count.priorFromT : count.origin.t - 6 * 3600000;
    let ex = null;
    for (const b of bars) { if (b.t < from || b.t > count.origin.t) continue; const p = count.origin.dir === "UP" ? b.h : b.l; if (ex === null || (count.origin.dir === "UP" ? p > ex : p < ex)) ex = p; }
    return ex === null || ex === count.origin.price ? null : {wave: "the move into the recount", start: ex, end: count.origin.price};
  })() : null;
  const {boxes: rawBoxes, ruler, label: boxesLabel, rulerLegPts} = boxesFor(count, Array.isArray(ownerCard.levels) ? ownerCard.levels : [], priorMove);
  const ownerBoxes = ruler === "OWNER_CARD_BOXES";
  const boxes = touchBoxes(rawBoxes, leg, bars, ownerBoxes).slice(0, 6);
  // Status (rule sheet §3).
  const len = Math.abs(leg.ext.price - leg.start.price);
  const minOk = bx => (bx.displayOnly ? false : L === "C" || L === "W3" ? (bx.ratio ?? 0) >= 1 : L === "W2" || L === "B" ? (bx.ratio ?? 0) >= 0.382 : L === "W4" ? (bx.ratio ?? 0) >= 0.236 : true);
  const near = boxes.filter(minOk).map(bx => ({bx, d: Math.abs(bx.price - leg.ext.price)})).filter(x => x.d <= NEAR_END_POINTS + 1e-9).sort((a, b) => a.d - b.d)[0] ?? null;
  const lastBar = run.lastBar ?? bars[bars.length - 1];
  const lastCloseMs = lastBar ? lastBar.t + BAR : NaN;
  const session = globexSessionV1(nowMs);
  const ageMin = Number.isFinite(lastCloseMs) ? Math.max(0, Math.round((nowMs - lastCloseMs) / 60000)) : null;
  const stale = session.open && (ageMin === null || ageMin > STALE_AFTER_MIN);
  const waveStatus = leg.candidateAtMs !== null ? "CANDIDATE_END" : near ? "NEAR_END" : "RUNNING";
  const status = stale ? "UNKNOWN" : pendingBreak ? "COUNT_BROKEN_RECOUNT_NEXT_BAR" : waveStatus;
  // Kill line: in the break window the fired line (the gate sees the break); else the primary line of the leading wave.
  const lines = countLinesV1(count);
  const killLine = pendingBreak ? pendingBreak.line : lines.primary;
  // Publish time = the bot's last change (new wave, merge, recount, break), never before the owner card's publish time.
  const changes = run.calls.filter(c => ALERT_KINDS.has(c.kind)).map(c => c.atMs);
  const pubMs = Math.max(Number.isFinite(ownerPub) ? ownerPub : -Infinity, ...changes.filter(t => t <= nowMs), count.armedAtMs);
  const dp = p => (Number.isFinite(k) ? tick(p + k) : p);
  const pt = (price, t, extra = {}) => ({price, ...azPt(t), ...extra});
  // Waves: the owner's completed waves before the start (only for the owner-started count), then the bot's legs.
  const ownerAll = Array.isArray(ownerCard.waves) ? ownerCard.waves : [];
  const ownerIdx = ownerAll.findIndex(w => waveName(w?.wave) === owner.wave);
  const ownerPrior = count.n === 0 && ownerIdx > 0 ? ownerAll.slice(0, ownerIdx).filter(w => w?.to && fin(w.to.price) !== null && w.status !== "NEXT") : [];
  const botWaves = legs.map((g, j) => ({wave: waveField(g.wave), mark: markOf(g.wave), from: pt(g.start.price, g.start.t),
    to: j < i ? pt(g.ext.price, g.ext.t) : null, length: Math.round(Math.abs(g.ext.price - g.start.price) * 100) / 100,
    status: j < i ? "CANDIDATE_END" : waveStatus === "CANDIDATE_END" ? "DEVELOPING_END_CANDIDATE" : "DEVELOPING", source: j === 0 && count.n === 0 ? "OWNER_START" : "BOT"}));
  const nx = nextWaveName(L), nd = flip(leg.dir);
  const killText = `${killLine.rule} = ${pendingBreak ? "count broken (recount on the next closed 10m bar)" : `${L} ${leg.dir} count wrong (${killLine.basis})`}`;
  const kill = {price: killLine.price, type: killLine.type, timeframe: "10m", rule: killLine.rule, armedFromUtc: isoOf(killLine.armedAtMs),
    label: killText, basis: killLine.basis, source: "BOT", ...(pendingBreak ? {firedAtUtc: isoOf(pendingBreak.atMs), firedClose: pendingBreak.close} : {})};
  const headline = `${DEG} ${L} ${leg.dir} — from ${f2(leg.start.price)} (bot)`;
  const card0 = {
    degree, parentDegree: ownerCard.parentDegree ?? null, parentWave: ownerCard.parentWave ?? null, parentLabel: ownerCard.parentLabel ?? null,
    activeWave: L, direction: leg.dir, stage: `${DEG}_BOT_${L}_${leg.dir}`, status: `${DEG}_BOT_${L}_${leg.dir}_${status}`, headline,
    ownerCountStatus: "CURRENT", waves: [...ownerPrior, ...botWaves],
    ...(up ? {highSoFar: pt(leg.ext.price, leg.ext.t, {source: "BOT_10M_BARS", label: `${L} high so far ${f2(leg.ext.price)}`})}
      : {lowSoFar: pt(leg.ext.price, leg.ext.t, {source: "BOT_10M_BARS", label: `${L} low so far ${f2(leg.ext.price)}`})}),
    fibMethod: ruler ? `BOT_${ruler}` : null, fibSource: ownerBoxes ? ownerCard.fibSource ?? null : "engine22.botDrivesCardsV1",
    levelsLabel: `${DEG} ${boxesLabel}`, levels: boxes,
    killRule: kill, readerInvalidation: {price: kill.price, type: kill.type, timeframe: "10m", rule: kill.rule, label: `WRONG IF ${killText}`},
    ...(pendingBreak ? {countVoid: {since: isoOf(pendingBreak.atMs), reason: "BOT_COUNT_BROKEN_RECOUNT_NEXT_BAR", label: `${pendingBreak.text}; the bot recounts on the next closed 10m bar`}} : {}),
    expectedNext: {active: true, after: `${L} ENDS`, wave: nx, direction: nd, label: `${nx} ${nd} after ${L} (bot)`},
    next: {status: `AFTER_${L}`, label: `NEXT: ${nx} ${nd} after ${L}`, rows: [{wave: nx, mark: markOf(nx), direction: nd, status: "NOT_STARTED", displayOnly: true, label: `${nx} ${nd} after ${L}`, levels: []}], levels: []},
    ownerDecision: ownerCard.ownerDecision ?? null, contractRoll: ownerCard.contractRoll, contractGuard: ownerCard.contractGuard,
    publishFromUtc: isoOf(pubMs), publishedAtUtc: isoOf(pubMs), callBy: "BOT", callStatus: "CANDIDATE",
    researchOnly: true, noExecution: true, noPermissionCreated: true, completionConfirmed: false,
    botDriven: {
      schema: BOT_DRIVES_SCHEMA, label: BOT_DRIVES_LABEL, rule: "docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md (WAVE_RULES E8)", degree,
      ownerStart: {wave: owner.wave, direction: owner.direction, price: owner.from.price, displayPrice: dp(owner.from.price), timeAz: owner.from.timeAz,
        ownerDecisionId: ownerCard.ownerDecision?.id ?? null, ownerCardStage: ownerCard.stage ?? null, ownerCardPublishFromUtc: ownerCard.publishFromUtc ?? null},
      ownerKey, recountNo: count.n, origin: {wave: count.origin.wave, direction: count.origin.dir, price: count.origin.price, displayPrice: dp(count.origin.price),
        timeAz: azOf(count.origin.t), source: count.n === 0 ? "OWNER" : "BOT_RECOUNT", why: count.why},
      status, waveStatus, endBasis: waveStatus === "CANDIDATE_END" ? "P5 first move: pullback >= 0.236 on closed 10m bars" : waveStatus === "NEAR_END" ? `P6a APPROACH: within 3.00 of ${near.bx.displayLabel ?? near.bx.label}` : null,
      leading: {wave: L, direction: leg.dir, start: {price: leg.start.price, displayPrice: dp(leg.start.price), timeAz: azOf(leg.start.t)},
        extreme: {price: leg.ext.price, displayPrice: dp(leg.ext.price), timeAz: azOf(leg.ext.t)}, lengthPts: Math.round(len * 100) / 100},
      ruler: {kind: ruler, legPts: rulerLegPts, degree, label: boxesLabel},
      killLine: {...kill}, alsoKillIf: lines.extra.map(x => ({price: x.price, type: x.type, rule: x.rule, basis: x.basis, armedFromUtc: isoOf(x.armedAtMs)})),
      breakWindow: pendingBreak ? {brokenAtUtc: isoOf(pendingBreak.atMs), close: pendingBreak.close, line: pendingBreak.line.price, rule: pendingBreak.line.rule, text: pendingBreak.text,
        recountAt: "the next closed 10m bar"} : null,
      breaks: run.breaks.slice(-5).map(x => ({atUtc: isoOf(x.atMs), close: x.close, line: x.line.price, type: x.line.type, basis: x.line.basis, text: x.text})),
      recountCandidates: run.calls.filter(c => c.kind === "RECOUNT").slice(-1)[0]?.candidates ?? null,
      legs: legs.map(g => ({wave: g.wave, direction: g.dir, start: g.start.price, end: g.ext.price, startAz: azOf(g.start.t), endAz: azOf(g.ext.t),
        labelledAtUtc: isoOf(g.labelledAtMs), candidateAtUtc: isoOf(g.candidateAtMs)})),
      ruleChecks: ruleChecks(count), thresholds: settings,
      freshness: {lastBarCheckedAz: lastBar ? azOf(lastBar.t) : null, lastBarCloseUtc: isoOf(lastCloseMs), ageMin, globexOpen: session.open, stale,
        staleRule: `no closed 10m bar for ${STALE_AFTER_MIN} min in the Globex session = UNKNOWN (P10)`},
      ownerOverride: "a newer owner decision for this degree wins from its publish time and becomes the bot's new start",
      noExecution: true, noPermissionCreated: true, neverConfirms: true,
    },
  };
  const card = withDisplayPricesV1(card0, Number.isFinite(k) ? k : null);
  // Store: the recounts (rule sheet §5) for this owner card.
  const newRecounts = run.calls.filter(c => c.kind === "RECOUNT" && c.n > (last?.n ?? 0)).map(c => ({n: c.n, publishedAtUtc: isoOf(c.atMs),
    origin: {price: c.price, atUtc: isoOf(c.startT), wave: c.wave, dir: c.dir}, why: c.text}));
  const store = {schema: "engine22.botDrivenCardStore.v1", degree, ownerKey, recounts: [...recs, ...newRecounts].slice(-200)};
  const calls = run.calls.map(c => ({...c, degree, ownerKey, id: `bot-card:${degree}:${sha([ownerKey, c.kind, c.n ?? 0, c.wave, c.dir, c.price, c.atMs]).slice(0, 20)}`,
    atUtc: isoOf(c.atMs), atAz: azOf(c.atMs), ...(c.kind === "NEW_WAVE" || c.kind === "RECOUNT" ? {killLineAfter: null} : {})}));
  // Kill line in force after each NEW_WAVE / RECOUNT (for grading): the card's current line for the latest one.
  const lastNew = [...calls].reverse().find(c => c.kind === "NEW_WAVE" || c.kind === "RECOUNT");
  if (lastNew && !pendingBreak) lastNew.killLineAfter = {price: lines.primary.price, type: lines.primary.type};
  const summary = {schema: BOT_DRIVES_SCHEMA, degree, available: true, drivenByBot: true, status, wave: L, direction: leg.dir, killLine: {price: kill.price, displayPrice: dp(kill.price), type: kill.type, rule: kill.rule},
    recountNo: count.n, publishFromUtc: isoOf(pubMs), lastBarCheckedAz: lastBar ? azOf(lastBar.t) : null, stale, ownerKey};
  return {card, summary, calls, breaks: run.breaks, store, count};
}

// ---- Two-lane reader block: on a bot-driven degree its bot side = this count (no disagreement flag) -------------------------------
export function withBotDrivenLaneV1(lane, card, k = null) {
  if (!lane || !card?.botDriven) return lane;
  const bd = card.botDriven;
  const status = bd.status === "COUNT_BROKEN_RECOUNT_NEXT_BAR" ? "WRONG_IF_FIRED" : bd.status === "UNKNOWN" ? "UNKNOWN" : bd.waveStatus;
  // Same shapes as the bot lane of buildTwoLaneCardsV1 (Engine 3 v8 ai/secondLane.js reads leading.start / extreme, wrongIf, expectedNext).
  const zone = (() => {
    const len = bd.leading.lengthPts, ext = bd.leading.extreme.price, nd = card.expectedNext.direction, sgn = nd === "UP" ? 1 : -1, nx = card.expectedNext.wave;
    if (!(len > 0) || !(RETRACE.has(nx) || nx === "W2" || nx === "W4")) return null;
    const a = tick(ext + sgn * len * 0.382), b = tick(ext + sgn * len * 0.618), m = tick(ext + sgn * len * 0.5);
    const lo = Math.min(a, b), hi = Math.max(a, b), d = p => (Number.isFinite(k) ? tick(p + k) : p);
    return {low: lo, mid: m, high: hi, lowDisplay: d(lo), midDisplay: d(m), highDisplay: d(hi), basis: `0.382–0.618 retrace of ${card.activeWave} (provisional, from the running extreme)`};
  })();
  const bot = {available: true, status, drivenByBot: true,
    leading: {wave: card.activeWave, direction: card.direction, status, start: {...bd.leading.start}, extreme: {...bd.leading.extreme}, lengthPts: bd.leading.lengthPts,
      text: `${card.activeWave} ${card.direction} from ${f2(bd.leading.start.displayPrice)}, ${card.direction === "UP" ? "high" : "low"} so far ${f2(bd.leading.extreme.displayPrice)} (${bd.status}, bot-driven card)`},
    expectedNext: {wave: card.expectedNext.wave, direction: card.expectedNext.direction, text: `${card.expectedNext.wave} ${card.expectedNext.direction}`, zone},
    wrongIf: {price: card.killRule.price, displayPrice: card.killRule.displayPrice ?? card.killRule.price, rule: card.killRule.rule,
      displayRule: `10m close ${sideWord(card.killRule.type)} ${f2(card.killRule.displayPrice ?? card.killRule.price)}`},
    boxes: card.levels, legs: bd.legs};
  const agrees = lane.owner?.available ? (bot.leading.wave === lane.owner.wave && bot.leading.direction === lane.owner.direction ? "yes" : "no") : "none";
  const freshness = {...(lane.freshness ?? {}), stale: lane.freshness?.stale === true || bd.freshness.stale === true};
  const reader = buildReaderBlockV1({owner: lane.owner ?? {available: false}, bot, agrees, freshness, k});
  if (lane.reader?.owner) reader.owner = lane.reader.owner;
  return {...lane, bot, freshness, drivenByBot: true, agreesWithOwner: agrees, disagreement: null, reader: {...reader, drivenByBot: true}};
}

// ---- Server disk: store, append-only log, grades (live evaluations only) ----------------------------------------------------------
export function botCardsDirV1(transitionStorePath, env = process.env) {
  if (env?.ENGINE22_BOT_CARDS_DIR && path.isAbsolute(env.ENGINE22_BOT_CARDS_DIR)) return env.ENGINE22_BOT_CARDS_DIR;
  return typeof transitionStorePath === "string" && path.isAbsolute(transitionStorePath) ? path.join(path.dirname(transitionStorePath), "engine22-bot-cards") : null;
}
const memory = {stores: new Map(), logged: new Set(), loadedDays: new Set(), graded: new Set()};
export function resetBotDrivesMemoryForTests() { memory.stores.clear(); memory.logged.clear(); memory.loadedDays.clear(); memory.graded.clear(); }
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } }
function writeJson(p, doc) { try { fs.mkdirSync(path.dirname(p), {recursive: true}); const tmp = `${p}.tmp${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(doc)); fs.renameSync(tmp, p); return true; } catch { return false; } }
function loadStore(dir, degree) {
  if (memory.stores.has(degree)) return memory.stores.get(degree);
  const doc = dir ? readJson(path.join(dir, `state-${degree}.json`)) : null;
  const s = doc?.schema === "engine22.botDrivenCardStore.v1" ? doc : null;
  memory.stores.set(degree, s);
  return s;
}
function saveStore(dir, degree, doc) {
  const prev = memory.stores.get(degree);
  memory.stores.set(degree, doc);
  if (dir && JSON.stringify(prev) !== JSON.stringify(doc)) writeJson(path.join(dir, `state-${degree}.json`), doc);
}
function loggedIds(dir, day) {
  if (dir && !memory.loadedDays.has(day)) {
    memory.loadedDays.add(day);
    try { for (const l of fs.readFileSync(path.join(dir, `calls-${day}.jsonl`), "utf8").split("\n")) { try { const r = JSON.parse(l); if (r?.id) memory.logged.add(r.id); } catch {} } } catch {}
  }
  return memory.logged;
}
/** Append each call not yet written (one JSON line per call, file per AZ day). Returns the ids written. */
export function appendCallsV1(dir, calls) {
  const written = [];
  for (const c of calls) {
    const day = azDay(c.atMs);
    const seen = loggedIds(dir, day);
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const rec = {schema: "engine22.botCardCall.v1", id: c.id, kind: c.kind, degree: c.degree, atUtc: c.atUtc, atAz: c.atAz, wave: c.wave, direction: c.dir,
      price: c.price, ...(c.extT !== undefined ? {extremeBarStartUtc: isoOf(c.extT), lengthPts: c.lengthPts, start: c.start} : {}),
      ...(c.startT !== undefined ? {startBarStartUtc: isoOf(c.startT)} : {}), ...(c.close !== undefined ? {close: c.close} : {}),
      ...(c.line ? {line: c.line} : {}), ...(c.killLine ? {killLine: c.killLine} : {}), ...(c.killLineAfter ? {killLineAfter: c.killLineAfter} : {}),
      ...(c.candidates ? {candidates: c.candidates} : {}), recountNo: c.n ?? 0, ownerKey: c.ownerKey, text: c.text, gradedBy: "after the close (Wave Coach / Learner)"};
    if (dir) { try { fs.mkdirSync(dir, {recursive: true}); fs.appendFileSync(path.join(dir, `calls-${day}.jsonl`), JSON.stringify(rec) + "\n"); } catch {} }
    written.push(rec);
  }
  return written;
}

/** Phone lines (existing Engine 22 alert path; kind = the bot-lane kind, normal priority, deduped by id on the server disk). */
export function botCardAlertEventsV1(calls, nowMs) {
  return calls.filter(c => ALERT_KINDS.has(c.kind) && Number.isFinite(c.atMs) && c.atMs <= nowMs && nowMs - c.atMs <= ALERT_MAX_AGE_MIN * 60000)
    .map(c => ({id: c.id, kind: BOT_LANE_ALERT_KIND, botCardKind: c.kind, transitionState: "PROPOSED_PENDING_OWNER", degree: c.degree,
      alert: {title: `Engine 22: ${NAMES[c.degree] ?? c.degree} bot ${c.kind === "BREAK" ? "count broken" : c.kind === "RECOUNT" ? "recount" : "count"}`,
        message: `${NAMES[c.degree] ?? c.degree} (bot): ${c.textDisplay ?? c.text}. Research only.`}}));
}

// ---- Grading (rule sheet §7) -------------------------------------------------------------------------------------------------------
/** Grade one logged call on closed bars {t,h,l,c} that close after it, up to endMs. RIGHT / EARLY / LATE / WRONG / OPEN / NOT_GRADED. */
export function gradeBotCallV1(rec, bars, {endMs, settings = BOT_DEGREE_SETTINGS.submicro} = {}) {
  const at = Date.parse(rec?.atUtc ?? "");
  if (!Number.isFinite(at)) return {grade: "NOT_GRADED", why: "NO_TIME"};
  const bs = (bars ?? []).filter(b => b.t + BAR > at && b.t + BAR <= endMs).sort((a, b) => a.t - b.t);
  const up = rec.direction === "UP";
  if (rec.kind === "NEW_WAVE" || rec.kind === "RECOUNT") {
    const kl = rec.killLineAfter ?? rec.killLine ?? null, base = rec.price;
    for (const b of bs) {
      if (kl && past(b.c, kl)) return {grade: "WRONG", why: `10m close ${f2(b.c)} past ${f2(kl.price)} before it moved ${settings.minPts} pts its way`};
      if (up ? b.h - base >= settings.minPts : base - b.l >= settings.minPts) {
        const startT = Date.parse(rec.startBarStartUtc ?? "");
        const late = Number.isFinite(startT) && at - (startT + BAR) > 60 * 60000;
        return {grade: late ? "LATE" : "RIGHT", why: late ? "right, labelled more than 60 min after its start bar" : `moved ${settings.minPts} pts its way first`};
      }
    }
    return {grade: "OPEN", why: "neither by the close"};
  }
  if (rec.kind === "WAVE_END_CANDIDATE") {
    const e = rec.price, len = Number(rec.lengthPts) || 0, extT = Date.parse(rec.extremeBarStartUtc ?? "");
    let went = false, newExt = e;
    for (const b of bs) {
      if (up ? b.h > e + NEAR_END_POINTS : b.l < e - NEAR_END_POINTS) went = true;
      newExt = up ? Math.max(newExt, b.h) : Math.min(newExt, b.l);
      const wlen = Math.abs(newExt - (rec.start ?? e)) || len;
      const pull = up ? newExt - b.l : b.h - newExt;
      if (pull >= Math.max(settings.minPts, settings.newLegRatio * wlen)) {
        if (went) return {grade: "EARLY", why: `price went more than ${NEAR_END_POINTS} past ${f2(e)} first, then turned`};
        const late = Number.isFinite(extT) && at - (extT + BAR) > 30 * 60000;
        return {grade: late ? "LATE" : "RIGHT", why: late ? "right, called more than 30 min after the extreme bar closed" : "the next wave was labelled before price went past"};
      }
    }
    return went ? {grade: "WRONG", why: `went more than ${NEAR_END_POINTS} past ${f2(e)} and did not turn by the close`} : {grade: "OPEN", why: "neither by the close"};
  }
  return {grade: "NOT_GRADED", why: rec.kind === "BREAK" ? "a break is a fact" : "merge (part of the wave)"};
}

/** Grades + the 3-day repeat rule + the one-line daily note. history = earlier grade files ({day, items}). */
export function dailyGradeV1({day, records, bars, endMs, history = [], degree = "submicro"}) {
  const items = records.filter(r => r.degree === degree).map(r => ({id: r.id, kind: r.kind, atAz: r.atAz, wave: r.wave, direction: r.direction, price: r.price, ...gradeBotCallV1(r, bars, {endMs})}));
  const graded = items.filter(x => x.grade !== "NOT_GRADED");
  const n = g => graded.filter(x => x.grade === g).length;
  const misses = [...history.filter(h => h.day !== day), {day, items}].flatMap(h => (h.items ?? []).filter(x => ["EARLY", "LATE", "WRONG"].includes(x.grade)).map(x => ({kind: `${x.kind}:${x.grade}`, day: h.day})));
  const byKind = new Map();
  for (const m of misses) { if (!byKind.has(m.kind)) byKind.set(m.kind, new Set()); byKind.get(m.kind).add(m.day); }
  const lessons = [...byKind.entries()].filter(([, s]) => s.size >= 3).map(([kind, s]) => ({kind, days: [...s].sort(), proposal: "PROPOSED LESSON (owner yes / no; E5): same miss on 3+ days"}));
  // Short (owner: "one short daily note"): the two most repeated misses, then a count of the rest.
  const top = [...lessons].sort((a, b) => b.days.length - a.days.length);
  const learned = top.length ? top.slice(0, 2).map(l => `${l.kind.replace(":", " ").replace(/_/g, " ").toLowerCase()} on ${l.days.length} days`).join("; ")
    + ` — lesson${top.length > 1 ? "s" : ""} proposed${top.length > 2 ? ` (+${top.length - 2} more)` : ""}` : "no repeated miss yet";
  const note = `${NAMES[degree] ?? degree} bot ${day.slice(5).replace("-", "/")}: ${graded.length} calls — ${n("RIGHT")} right, ${n("EARLY")} early, ${n("LATE")} late, ${n("WRONG")} wrong, ${n("OPEN")} open. Learned: ${learned}.`;
  return {schema: "engine22.botCardGrades.v1", degree, day, gradedAtUtc: isoOf(endMs), counts: {calls: graded.length, right: n("RIGHT"), early: n("EARLY"), late: n("LATE"), wrong: n("WRONG"), open: n("OPEN")},
    items, lessons, note, gradedBy: "code (Wave Coach rules, rule sheet §7); the Learner / Recorder write the permanent record"};
}

/**
 * At or after 14:15 AZ, once per AZ day: grade every call made since the last grading (the overnight session included; at most 4 days back)
 * on the snapshot bars, write grades-<degree>-<day>.json, return the one note event.
 */
export function runDailyGradeV1({dir, degree, bars, nowMs, live}) {
  const day = azDay(nowMs);
  if (!live || !dir || !day || azMinute(nowMs) < DAILY_GRADE_AZ_MINUTE) return null;
  const key = `${degree}:${day}`;
  if (memory.graded.has(key)) return null;
  const gp = path.join(dir, `grades-${degree}-${day}.json`);
  if (fs.existsSync(gp)) { memory.graded.add(key); return null; }
  memory.graded.add(key);
  const history = [];
  let prevEnd = NaN;
  try { for (const f of fs.readdirSync(dir).filter(f => f.startsWith(`grades-${degree}-`) && f.endsWith(".json")).sort().slice(-20)) {
    const d = readJson(path.join(dir, f)); if (d?.items) history.push({day: d.day, items: d.items}); const e = Date.parse(d?.windowEndUtc ?? ""); if (Number.isFinite(e)) prevEnd = Math.max(Number.isFinite(prevEnd) ? prevEnd : e, e); } } catch {}
  const start = Math.max(Number.isFinite(prevEnd) ? prevEnd : nowMs - 24 * 3600000, nowMs - 4 * 24 * 3600000);
  const records = [];
  for (let t = start - 24 * 3600000; t <= nowMs + 1; t += 24 * 3600000) {
    try { for (const l of fs.readFileSync(path.join(dir, `calls-${azDay(t)}.jsonl`), "utf8").split("\n")) { try { const r = JSON.parse(l); if (r?.degree === degree && Date.parse(r.atUtc) > start && Date.parse(r.atUtc) <= nowMs && !records.some(x => x.id === r.id)) records.push(r); } catch {} } } catch {}
  }
  if (!records.length) return null;
  const g = {...dailyGradeV1({day, records, bars, endMs: nowMs, history, degree}), windowStartUtc: isoOf(start), windowEndUtc: isoOf(nowMs)};
  writeJson(gp, g);
  return {id: `bot-card-daily:${degree}:${day}`, kind: BOT_LANE_ALERT_KIND, botCardKind: "DAILY_NOTE", transitionState: "PROPOSED_PENDING_OWNER", degree,
    alert: {title: `Engine 22: ${NAMES[degree] ?? degree} bot daily note`, message: `${g.note} Research only.`}, grades: g};
}

const isLive = (evaluationTimeMs, nowMs) => Number.isFinite(evaluationTimeMs) && Math.abs(nowMs - evaluationTimeMs) <= 30 * 60000;

/**
 * Snapshot layer. Replaces the cards of the switched degrees with bot-driven cards (before the count gate reads them). Switch off =
 * returns the input object unchanged and does nothing else. Never throws.
 */
export function applyBotDrivesCardsV1({currentWavelength, bars10m = [], evaluationTimeMs, barTranslation = null, contractsMatch = true, env = process.env,
  transitionStorePath = null, nowMs = Date.now(), symbol = "ES"} = {}) {
  const sw = botDrivesDegreesV1(env);
  if (!sw.on) return {currentWavelength, ownerCards: currentWavelength?.ownerNov29LowerDegree ?? null, summary: null, alertEvents: []};
  const pack = currentWavelength?.ownerNov29LowerDegree;
  const base = {schema: "engine22.botDrivenCards.v1", switch: BOT_DRIVES_ENV, degrees: sw.degrees, ignoredDegrees: sw.ignored,
    rule: "docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md", noExecution: true, noPermissionCreated: true};
  try {
    if (symbol !== "ES" || !pack || typeof pack !== "object") return {currentWavelength, ownerCards: pack ?? null, summary: {...base, available: false, reason: symbol !== "ES" ? "ES_ONLY" : "NO_CARDS"}, alertEvents: []};
    const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : nowMs;
    const live = isLive(evaluationTimeMs, nowMs);
    const kRaw = Number(barTranslation?.subtract), k = Number.isFinite(kRaw) && kRaw !== 0 ? kRaw : null;
    const bars = contractsMatch ? closedBarsV1(bars10m, now) : [];
    const dir = botCardsDirV1(transitionStorePath, env);
    const out = {...pack}, perDegree = {}, alertEvents = [];
    for (const d of sw.degrees) {
      const stored = loadStore(dir, d);
      const r = buildBotDrivenCardV1({ownerCard: pack[d], degree: d, bars, nowMs: now, k, stored});
      perDegree[d] = r.summary;
      if (!r.summary.drivenByBot) continue;
      out[d] = r.card;
      const calls = r.calls.map(c => ({...c, textDisplay: k ? c.text.replace(/\b([4-9]\d{3}\.\d{2})\b/g, m => f2(tick(Number(m) + k))) : c.text}));
      if (live) {
        // Calls are logged / alerted only from the first live run with the switch on (a first run replays history; those are not calls).
        const liveSince = stored?.liveSinceUtc ?? isoOf(now);
        saveStore(dir, d, {...r.store, liveSinceUtc: liveSince});
        const fromLive = calls.filter(c => c.atMs >= Date.parse(liveSince) - BAR);
        appendCallsV1(dir, fromLive);
        alertEvents.push(...botCardAlertEventsV1(fromLive, now));
        const daily = runDailyGradeV1({dir, degree: d, bars, nowMs: now, live});
        if (daily) alertEvents.push(daily);
      }
    }
    return {currentWavelength: {...currentWavelength, ownerNov29LowerDegree: out}, ownerCards: pack, summary: {...base, available: true, evaluatedAtUtc: isoOf(now), byDegree: perDegree}, alertEvents};
  } catch (error) {
    return {currentWavelength, ownerCards: pack ?? null, summary: {...base, available: false, reason: `BOT_DRIVES_ERROR: ${error?.message || error}`}, alertEvents: []};
  }
}
