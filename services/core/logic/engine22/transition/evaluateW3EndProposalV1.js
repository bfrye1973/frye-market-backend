// Engine 22 A14 (owner 2026-12-01: "the card should move on its own"): automatic W3-end PROPOSAL.
// When the wave-read W3-end test passes on CLOSED bars and the owner has not marked a W3 high for the
// degree yet (card still W3_UP_DEVELOPING), the card shows
//   "W3 END PROPOSED <price> — W4 DOWN (needs owner confirm)"
// as a PROPOSED alternate through the A11 transition path (Pushover behind the same flag, owner
// confirm/reject Action). Never auto-confirmed. Generic for Micro and Submicro.
// Research only: noExecution, noPermissionCreated. Never throws. Point in time: only bars that have
// closed by the evaluation time count, and the proposal is observable from the close of the bar that
// completed the test.
//
// W3-end test (WAVE_READ_PLAYBOOK "W3 END WATCH"), on the W3 high candidate H = highest high of the
// closed 10m bars since the W2-low bar:
//   (a) 10% / 3-bar test: within the first 3 closed bars after H (5m bars when given, else 10m), a close
//       at or below H - 10% of W1 length (rounded to 0.25).
//   (b) a closed 10m bar closes below the latest confirmed swing low after H, followed by a confirmed
//       lower swing high (below H). Swings: wick pivots, 2 bars each side, confirmed when the 2nd bar
//       after the pivot has closed.
import {parseOwnerAnchorAzTimeV1} from "../anchors/readOwnerAnchorsV1.js";

export const W3_END_KIND = "W3_END";
export const W3_END_ALTERNATE_TYPE = "W3_END_W4_DOWN";
export const W3_END_RULE_PREFIX = "w3-end-";
export const W3_END_TEST_A_RATIO = 0.1;
export const W3_END_TEST_A_BARS = 3;
export const W3_END_SWING_STRENGTH = 2;
const SPAN = {"5m": 300000, "10m": 600000};
const AZ_OFFSET_MS = 7 * 3600000;
const tick = x => Math.round(x * 4) / 4;
const iso = ms => new Date(ms).toISOString();
const azText = ms => { const d = new Date(ms - AZ_OFFSET_MS).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)} AZ`; };
const azParts = ms => { const d = new Date(ms - AZ_OFFSET_MS).toISOString(); return {dateAz: d.slice(0, 10), timeAz: d.slice(11, 16)}; };
const cap = x => String(x).charAt(0).toUpperCase() + String(x).slice(1);

export const w3EndRuleId = (degree, price) => `${W3_END_RULE_PREFIX}${degree}-${price.toFixed(2).replace(".", "-")}`;
export function parseW3EndRuleId(ruleId) {
  const m = /^w3-end-(micro|submicro)-(\d+)-(\d{2})$/.exec(String(ruleId ?? ""));
  return m ? {degree: m[1], price: Number(`${m[2]}.${m[3]}`)} : null;
}
export const w3EndLabel = price => `W3 END PROPOSED ${price.toFixed(2)} — W4 DOWN (needs owner confirm)`;

function barTimeMs(bar) {
  const raw = bar?.time ?? bar?.timestamp ?? bar?.t;
  const parsed = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(parsed) ? (parsed < 1e11 ? parsed * 1000 : parsed) : NaN;
}
function closedBars(bars, tf, fromMs, now) {
  const span = SPAN[tf], seen = new Set();
  return (Array.isArray(bars) ? bars : []).map(b => ({t: barTimeMs(b), h: Number(b?.high ?? b?.h), l: Number(b?.low ?? b?.l), c: Number(b?.close ?? b?.c)}))
    .filter(b => Number.isFinite(b.t) && [b.h, b.l, b.c].every(Number.isFinite) && b.l <= b.h && b.t + span > fromMs && b.t + span <= now)
    .sort((a, b) => a.t - b.t)
    .filter(b => (seen.has(b.t) ? false : (seen.add(b.t), true)));
}
const isSwingLow = (b, j, k) => j - k >= 0 && j + k < b.length && b.slice(j - k, j).every(x => x.l > b[j].l) && b.slice(j + 1, j + k + 1).every(x => x.l >= b[j].l);
const isSwingHigh = (b, j, k) => j - k >= 0 && j + k < b.length && b.slice(j - k, j).every(x => x.h < b[j].h) && b.slice(j + 1, j + k + 1).every(x => x.h <= b[j].h);

// Pure. card = the degree's W3_UP_DEVELOPING card (w1, w2Low). Returns {status, ...}.
export function evaluateW3EndTestV1({card = null, bars10m = [], bars5m = [], evaluationTimeMs = null, swingStrength = W3_END_SWING_STRENGTH} = {}) {
  const now = Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : Date.now();
  if (!card || card.stage !== "W3_UP_DEVELOPING") return {status: "NOT_APPLICABLE", reason: "CARD_NOT_W3_UP_DEVELOPING"};
  const w2 = card.w2Low, w1Len = Number(card.w1?.length);
  const w2At = parseOwnerAnchorAzTimeV1(w2?.dateAz, w2?.timeAz);
  if (!w2At.timeValid || !Number.isFinite(w2?.price) || !(w1Len > 0)) return {status: "UNAVAILABLE", reason: "W2_LOW_OR_W1_LENGTH_MISSING"};
  const b = closedBars(bars10m, "10m", w2At.ms, now);
  if (!b.length) return {status: "NOT_MET", reason: "NO_CLOSED_BARS_SINCE_W2_LOW"};
  let hi = 0;
  for (let i = 1; i < b.length; i++) if (b[i].h > b[hi].h) hi = i;
  const H = b[hi];
  if (!(H.h > w2.price)) return {status: "NOT_MET", reason: "NO_HIGH_ABOVE_W2_LOW"};
  const base = {w3HighCandidate: {price: H.h, barStartUtc: iso(H.t), ...azParts(H.t)}, barsSinceW2Low: b.length, firstBarUtc: iso(b[0].t)};
  // (a) 10% of W1 within the first 3 closed bars after H.
  const drop = tick(w1Len * W3_END_TEST_A_RATIO), line = tick(H.h - drop);
  let testA = {met: false, timeframe: null, dropPoints: drop, closeAtOrBelow: line};
  const five = closedBars(bars5m, "5m", w2At.ms, now);
  const fiveHi = five.length ? five.reduce((m, x, i) => (x.h > five[m].h ? i : m), 0) : -1;
  const useFive = fiveHi >= 0 && five[fiveHi].h === H.h && five[fiveHi].t >= H.t && five[fiveHi].t < H.t + SPAN["10m"];
  const [series, from, tf] = useFive ? [five, fiveHi, "5m"] : [b, hi, "10m"];
  testA.timeframe = tf;
  const window = series.slice(from + 1, from + 1 + W3_END_TEST_A_BARS);
  const aHit = window.find(x => x.c <= line);
  if (aHit) testA = {...testA, met: true, barStartUtc: iso(aHit.t), close: aHit.c, observedAtMs: aHit.t + SPAN[tf]};
  else testA.windowComplete = window.length === W3_END_TEST_A_BARS;
  // (b) close below the latest confirmed swing low after H, then a confirmed lower swing high.
  const k = swingStrength;
  let testB = {met: false, swingLow: null, breakBar: null, lowerHigh: null};
  let latestLow = null;
  for (let m = hi + 1; m < b.length && !testB.breakBar; m++) {
    for (let j = hi + 1; j + k <= m; j++) if (isSwingLow(b, j, k) && (!latestLow || j > latestLow)) latestLow = j;
    if (latestLow !== null && b[m].c < b[latestLow].l) testB = {...testB, swingLow: {price: b[latestLow].l, barStartUtc: iso(b[latestLow].t)},
      breakBar: {barStartUtc: iso(b[m].t), close: b[m].c, index: m}};
  }
  if (testB.breakBar) {
    const m = testB.breakBar.index;
    for (let q = m + 1; q + k < b.length; q++) if (isSwingHigh(b, q, k) && b[q].h < H.h) {
      testB = {...testB, met: true, lowerHigh: {price: b[q].h, barStartUtc: iso(b[q].t), confirmedAtUtc: iso(b[q + k].t + SPAN["10m"])},
        observedAtMs: b[q + k].t + SPAN["10m"]};
      break;
    }
    delete testB.breakBar.index;
  }
  const met = [testA, testB].filter(x => x.met).sort((x, y) => x.observedAtMs - y.observedAtMs);
  const clean = x => { const {observedAtMs, ...rest} = x; return rest; };
  if (!met.length) return {status: "NOT_MET", ...base, testA: clean(testA), testB: clean(testB)};
  const observedAtMs = met[0].observedAtMs;
  return {status: "MET", ...base, metBy: met[0] === testA ? "A" : "B", observedAtUtc: iso(observedAtMs), observedAtMs, h: H, testA: clean(testA), testB: clean(testB)};
}

// Transition in the A11 shape (kind W3_END). Its id = w3-end-<degree>-<price>@<H bar start>.
export function makeW3EndTransition(degree, card, test) {
  const H = test.h, ruleId = w3EndRuleId(degree, H.h);
  const rule = test.metBy === "A"
    ? `W3-end test (a): close ${test.testA.close.toFixed(2)} <= ${test.testA.closeAtOrBelow.toFixed(2)} within ${W3_END_TEST_A_BARS} closed ${test.testA.timeframe} bars of the high`
    : `W3-end test (b): 10m close ${test.testB.breakBar.close.toFixed(2)} below swing low ${test.testB.swingLow.price.toFixed(2)}, then lower high ${test.testB.lowerHigh.price.toFixed(2)}`;
  return {
    id: `${ruleId}@${iso(H.t)}`, ruleId, kind: W3_END_KIND, degrees: [degree],
    ownerCount: `${cap(degree)} W3 UP from W2 ${card.w2Low.price.toFixed(2)}`,
    invalidation: {
      status: "W3_END_TEST_PASSED", rule, killRule: null, test: test.metBy,
      barStartUtc: iso(H.t), barStartAz: azText(H.t),
      observedAtUtc: test.observedAtUtc, observedAtAz: azText(test.observedAtMs), closePrice: H.h,
    },
    alternate: {type: W3_END_ALTERNATE_TYPE, label: w3EndLabel(H.h),
      w3High: {price: H.h, ...azParts(H.t)}, w2Low: null, earlyWarningPrice: null,
      structuralReference: card.w1?.high?.price ?? null},
  };
}
