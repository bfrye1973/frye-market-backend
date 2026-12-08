// Engine 3 v7 (SHADOW) — orchestrator. Spec: docs/engines/ENGINE3_REBUILD_SPEC.md.
// Runs the six parts in order every cycle and returns the spec §5 record:
//   1 Location -> 2 Visit -> 3 Zone state -> 4 Evidence -> 5 Decision -> 6 Entry checks
// A later part can only stop or downgrade a call. Completed bars only; no
// lookahead (every bar must have closed at or before the evaluation instant).
//
// SHADOW ONLY: published as confluence.context.reaction.engine3V7. Nothing reads
// it for permission; it never changes live v5, Engine 4, Engine 6, Engine 8 or
// any trade. No network calls. runEngine3V7Cycle never throws; failures go to
// `health` and to stderr ("[E3 V7 SHADOW ERROR]", max 1 line per minute).
// Kill switch: ENGINE3_V7_SHADOW_ENABLED = no/false/off/0.

import fs from "node:fs";
import path from "node:path";
import { ENGINE3_V7_CONFIG, ENGINE3_V7_VERSION, ENGINE3_V7_REVISION } from "./engine3V7Config.js";
import { readLocation } from "./location.js";
import { trackVisit } from "./visit.js";
import { updateZoneState } from "./zoneState.js";
import { buildEvidence } from "./evidence.js";
import { decide } from "./decision.js";
import { checkEntry, normalizeRoomCheckMode, ROOM_CHECK_MODES } from "./entryChecks.js";
import { buildFibSiren } from "./fibSiren.js";
import { readOrderEnabled, r6Enabled, readEngine22Step, readEngine18Step, readEngine4Step, buildContextRecord, midlineDefenseRead } from "./context.js";
import { buildConfluence, confluenceSiren } from "./confluence.js";
import { acceptanceOn, engine3V7AcceptanceEnabled } from "./midlineAcceptance.js";
import { stableGoOn, engine3V7StableGoEnabled, stepGo } from "./stableGo.js";
export { engine3V7AcceptanceEnabled, engine3V7StableGoEnabled };

export const ENGINE3_V7_SCHEMA = "engine3.v7.record.v1";
const STATE_SCHEMA = "engine3.v7.state.v1";
export const ENGINE3_V7_LOG_PREFIX = "[E3 V7 SHADOW ERROR]";
const OFF = new Set(["no", "false", "off", "0"]);
const MIN = 60000;

const GUARANTEES = Object.freeze({
  mode: "SHADOW_READ_ONLY", noPermissionCreated: true, noExecution: true, confirmationOnly: true,
  authoritativeDownstream: false, consumedByEngine4: false, consumedByEngine6: false, v5RemainsLive: true,
});

// R5 read-order switch (default OFF): ENGINE3_V7_READ_ORDER_ENABLED = yes/true/on/1.
const ON = new Set(["yes", "true", "on", "1"]);
export function engine3V7ReadOrderEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_READ_ORDER_ENABLED ?? "").trim().toLowerCase());
}

// R6 switch (default OFF; needs R5): ENGINE3_V7_R6_ENABLED = yes/true/on/1.
export function engine3V7R6Enabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_R6_ENABLED ?? "").trim().toLowerCase());
}

// Rule 17 room check mode (owner Dec 7 2026): ENGINE3_V7_ROOM_CHECK_MODE = CURRENT (default) | MIDLINE | OFF.
// Alias: ENGINE3_V7_ROOM_MIDLINE_ENABLED = yes/true/on/1 -> MIDLINE (only when the mode var is unset/unknown).
// Read by runEngine3V7Cycle when args.roomCheckMode is not given (buildEngine3V7 itself never reads env).
export function engine3V7RoomCheckMode(env = process.env) {
  const raw = String(env?.ENGINE3_V7_ROOM_CHECK_MODE ?? "").trim().toUpperCase();
  if (ROOM_CHECK_MODES.includes(raw)) return raw;
  return ON.has(String(env?.ENGINE3_V7_ROOM_MIDLINE_ENABLED ?? "").trim().toLowerCase()) ? "MIDLINE" : "CURRENT";
}

// R6 (Engine 18's request): the NEUTRAL visit id other engines may read without reading Engine 3's call.
// Only these fields; never a direction, grade or entry. Published by the snapshot at confluence.context.visit.
// engine26VisitId = visitId (same value; Engine 18 and Engine 4 read confluence.context.visit.engine26VisitId).
export const NEUTRAL_VISIT_KEYS = Object.freeze(["engine26VisitId", "visitId", "zoneId", "zoneLow", "zoneHigh", "startedAt", "bufferSide", "source"]);
export function neutralVisitOf(output) {
  const v = output?.visit, z = output?.location?.zone;
  if (!v?.active || !v.visitId) return null;
  return { engine26VisitId: v.visitId, visitId: v.visitId, zoneId: output.location?.zoneId ?? null, zoneLow: z?.low ?? null, zoneHigh: z?.high ?? null,
    startedAt: v.startedAt ?? null, bufferSide: v.bufferSide ?? null, source: "engine3.v7" };
}

export function engine3V7ShadowEnabled(env = process.env) {
  const raw = env?.ENGINE3_V7_SHADOW_ENABLED;
  return raw === undefined || raw === null || !OFF.has(String(raw).trim().toLowerCase());
}

// ---- bars -----------------------------------------------------------------
const toNum = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
function toStartMs(b) {
  const t = toNum(b?.time ?? b?.t ?? b?.tSec ?? b?.startMs);
  if (t === null || t <= 0) return null;
  return t < 1e12 ? t * 1000 : t;
}
export function completedBars(bars, durMs, now, max) {
  if (!Array.isArray(bars) || !Number.isFinite(now)) return [];
  const byStart = new Map();
  for (const b of bars) {
    const s = toStartMs(b);
    const o = toNum(b?.open), h = toNum(b?.high), l = toNum(b?.low), c = toNum(b?.close);
    if (s === null || o === null || h === null || l === null || c === null || h < l || o > h || o < l || c > h || c < l) continue;
    if (s + durMs > now) continue; // forming or future bar: never evidence (rule 18)
    byStart.set(s, { startMs: s, closeTimeMs: s + durMs, open: o, high: h, low: l, close: c, volume: toNum(b?.volume ?? b?.v) });
  }
  return [...byStart.values()].sort((a, b) => a.startMs - b.startMs).slice(-max);
}
// 10m bars = clock-aligned pairs of completed 5m bars (one candle pipeline).
export function aggregate10m(bars5m) {
  const map = new Map();
  for (const b of bars5m) {
    const k = Math.floor(b.startMs / (10 * MIN)) * 10 * MIN;
    const a = map.get(k);
    if (!a) map.set(k, { startMs: k, closeTimeMs: k + 10 * MIN, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, n: 1, first: b.startMs, last: b.startMs });
    else {
      if (b.startMs < a.first) { a.open = b.open; a.first = b.startMs; }
      if (b.startMs > a.last) { a.close = b.close; a.last = b.startMs; }
      a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low);
      a.volume = Number.isFinite(a.volume) && Number.isFinite(b.volume) ? a.volume + b.volume : null; a.n += 1;
    }
  }
  return [...map.values()].filter((a) => a.n === 2).sort((x, y) => x.startMs - y.startMs)
    .map(({ startMs, closeTimeMs, open, high, low, close, volume }) => ({ startMs, closeTimeMs, open, high, low, close, volume }));
}
// As-of price, in order: the snapshot's in-process price; the forming 1m close;
// the last completed 1m close (<= priceMaxAgeMs old); a passed-in fallback (the
// last completed 10m close) only if it is just as fresh. Else UNAVAILABLE.
// Feed check (Dec 3 2026 incident, Sentinel #543) on the snapshot price:
//   valid forming 1m bar present -> price must be inside the high/low of the forming bar and the
//     completed 1m bars of the last maxAgeMs, +/- rangeTol (a real fast move stays inside it),
//     AND within maxDiff of the forming close;
//   else fresh completed 1m close (<= maxAgeMs) -> within maxDiff of that close;
//   else -> no check (`unchecked`, warning PRICE_FEED_UNCHECKED, price kept).
// A failed check: the 1m close (forming, else completed) is used and `mismatch` is set
// (warning PRICE_FEED_MISMATCH); the snapshot price never starts or keeps a visit.
function asOfPrice(currentPrice, rawBars1m, now, fallback = null, maxAgeMs = 2 * MIN, check = {}) {
  const p = toNum(currentPrice);
  const raw = Array.isArray(rawBars1m) ? rawBars1m : [];
  let forming = null;
  for (const b of raw) {
    const s = toStartMs(b), h = toNum(b?.high), l = toNum(b?.low), c = toNum(b?.close);
    // Sentinel #546: an invalid forming bar (non-finite, high < low, close outside high/low) is ignored.
    if (s === null || c === null || h === null || l === null || h < l || c > h || c < l) continue;
    if (s <= now && now < s + MIN && (!forming || s > forming.s)) forming = { s, c, h, l };
  }
  const recent = completedBars(raw, MIN, now, 5).filter((b) => now - b.closeTimeMs <= maxAgeMs);
  const freshDone = recent.at(-1) ?? null;
  if (p !== null && p > 0) {
    const tol = toNum(check.rangeTol) ?? 1.0, maxDiff = toNum(check.maxDiff) ?? 10.0;
    const r2 = (x) => Math.round(x * 100) / 100;
    if (forming) {
      const lo = Math.min(forming.l, ...recent.map((b) => b.low)), hi = Math.max(forming.h, ...recent.map((b) => b.high));
      const inRange = p >= lo - tol && p <= hi + tol;
      // Sentinel #546: inside the range is not enough (one bad print can stretch it); also within maxDiff of the forming close.
      const nearClose = Math.abs(p - forming.c) <= maxDiff;
      if (inRange && nearClose) return { price: p, source: "CURRENT_PRICE", feedCheck: "IN_FORMING_1M_RANGE" };
      return { price: forming.c, source: "FORMING_1M_CLOSE_AS_OF",
        mismatch: { rule: inRange ? "FAR_FROM_FORMING_1M_CLOSE" : "OUTSIDE_FORMING_1M_RANGE", rejectedPrice: p, rangeLow: lo, rangeHigh: hi, tolerancePts: tol,
          formingClose: forming.c, maxPts: maxDiff, diffPts: r2(inRange ? p - forming.c : p > hi ? p - hi : p - lo), usedPrice: forming.c } };
    }
    if (freshDone) {
      if (Math.abs(p - freshDone.close) <= maxDiff) return { price: p, source: "CURRENT_PRICE", feedCheck: "NEAR_LAST_COMPLETED_1M_CLOSE" };
      return { price: freshDone.close, source: "LAST_COMPLETED_1M_CLOSE",
        mismatch: { rule: "FAR_FROM_LAST_COMPLETED_1M_CLOSE", rejectedPrice: p, lastCompleted1mClose: freshDone.close,
          lastCompleted1mCloseAt: new Date(freshDone.closeTimeMs).toISOString(), diffPts: r2(p - freshDone.close), maxPts: maxDiff, usedPrice: freshDone.close } };
    }
    return { price: p, source: "CURRENT_PRICE", feedCheck: "UNCHECKED_NO_FRESH_1M_BAR", unchecked: true };
  }
  if (forming) return { price: forming.c, source: "FORMING_1M_CLOSE_AS_OF" };
  if (freshDone) return { price: freshDone.close, source: "LAST_COMPLETED_1M_CLOSE" };
  const fp = toNum(fallback?.price), fat = toNum(fallback?.atMs);
  if (fp !== null && fp > 0 && fat !== null && fat <= now && now - fat <= maxAgeMs) return { price: fp, source: fallback?.source ?? "FALLBACK_PRICE" };
  return { price: null, source: "UNAVAILABLE" };
}
// 10m bars: pairs of completed 5m bars, plus any completed 10m bars passed in
// (the snapshot's marketMeter 10m layer, ~20 h) for the part of the session the
// 5m window does not cover. The 5m-built bar wins where both exist.
export function merge10m(built, given) {
  const map = new Map(given.map((b) => [b.startMs, b]));
  for (const b of built) map.set(b.startMs, b);
  return [...map.values()].sort((a, b) => a.startMs - b.startMs);
}
function sessionLabel(now) {
  const az = new Date(now - 7 * 3600000);
  const m = az.getUTCHours() * 60 + az.getUTCMinutes();
  return m >= 390 && m < 510 ? "OPEN" : m >= 510 && m < 840 ? "MIDDAY" : "OVERNIGHT";
}

// R6 grade adjustments (only lower). An A++ from the Engine 22 confluence turn needs a known confirming (evidence) bar
// close and, when Engine 22 published a wave end, its publish time <= that close (Sentinel #590: unknown time = no A++).
// Midline chop allowed by r6.chopMode B / C: grade down gradeStepsDown.
const GRADE_STEPS = ["B", "A", "A++"];
export function r6GradeAdjust({ grade, fibTurn = false, waveEnd = null, callEvidenceCloseMs = null, gradeStepsDown = 0 } = {}) {
  const down = (gr, k) => (GRADE_STEPS.includes(gr) ? GRADE_STEPS[Math.max(0, GRADE_STEPS.indexOf(gr) - k)] : gr);
  const notes = [];
  let g = grade;
  const weMs = Date.parse(waveEnd?.publishedAt ?? "");
  if (g === "A++" && fibTurn && !Number.isFinite(callEvidenceCloseMs)) {
    g = down(g, 1); notes.push("confirming bar time unknown: no A++ from the Engine 22 turn, grade lowered");
  } else if (g === "A++" && fibTurn && waveEnd?.aPlusPlusEligible && weMs > callEvidenceCloseMs) {
    g = down(g, 1); notes.push("Engine 22 wave end published after the confirming bar: no A++ from it, grade lowered");
  }
  if (gradeStepsDown) { const g0 = g; g = down(g, gradeStepsDown); notes.push(`midline chop allowed (r6.chopMode): grade ${g0} -> ${g} (caution, not a block)`); }
  return { grade: g, notes };
}

// ---- one pure evaluation ---------------------------------------------------
function core(args) {
  const config = args.config ?? ENGINE3_V7_CONFIG;
  const now = toNum(args.evaluationTimeMs);
  const prior = args.priorState?.schema === STATE_SCHEMA && args.priorState?.version === ENGINE3_V7_VERSION ? args.priorState : null;
  if (now === null) return { output: emptyRecord(null, "NO_EVALUATION_TIME"), nextState: prior };
  if (prior && now <= prior.lastEvaluatedAtMs) {
    return { output: { ...prior.lastOutput, reasonCodes: [...(prior.lastOutput?.reasonCodes ?? []), "DUPLICATE_OR_REWOUND_EVALUATION_IGNORED"] }, nextState: prior };
  }
  const bars1m = completedBars(args.bars1m, MIN, now, config.input.maxBars1m);
  const bars5m = completedBars(args.bars5m, 5 * MIN, now, config.input.maxBars5m);
  const bars10m = merge10m(aggregate10m(bars5m), completedBars(args.bars10m, 10 * MIN, now, 200));
  const asOf = asOfPrice(args.currentPrice, args.bars1m, now, args.fallbackPrice, config.input.priceMaxAgeMs,
    { rangeTol: config.input.priceRangeTolerancePoints, maxDiff: config.input.priceMismatchMaxPoints });
  const price = asOf.price;
  // R5 read order, step 1 (owner §11): the Engine 22 Submicro card is read FIRST, before any other part runs.
  const r5 = readOrderEnabled(args, config);
  const r6 = r6Enabled(args, config);
  const e22Read = readEngine22Step({ args, now, seen: prior?.engine22Seen ?? args.carry?.engine22Seen, bars10m, config, r5, r6 });
  const card = e22Read.card;

  let location = readLocation({ engine26LocationCandidate: args.engine26LocationCandidate, engine26ReactionHandoff: args.engine26ReactionHandoff, price, last10m: bars10m.at(-1) ?? null, bars10m, now, priorVisit: prior?.visit ?? null, config });
  const g = location.zone;
  const v = trackVisit({ prior: prior?.visit, location, bars1m, bars10m, now, config });
  // A visit that started this cycle after a session gap may have a different buffer side than the one location
  // carried from the ended visit: read location again with the new visit's side (Engine 6 gate reads it).
  if (v.state?.active && location.zone && location.approachSide !== v.state.active.bufferSide) {
    location = readLocation({ engine26LocationCandidate: args.engine26LocationCandidate, engine26ReactionHandoff: args.engine26ReactionHandoff, price, last10m: bars10m.at(-1) ?? null, bars10m, now, priorVisit: v.state, config });
  }
  const zs = updateZoneState({ prior: prior?.zoneState, zone: g, bars5m, bars10m, now, config });
  const engine22 = e22Read.engine22;
  // Read order step 3: Engine 18 (legacy rule 14 input unchanged; R5 liquidity at the midline / edges).
  const e18Read = readEngine18Step({ args, g, now, approachSide: location.approachSide, config, r5, r6 });
  const engine18 = e18Read.legacy;
  // Fib + zone siren (R1): heads-up only, never a call; runs with or without an active visit. Computed before
  // Decision only so grading knows when price is in the band of the corrective leg's targets (next-wave turn).
  const fib = e22Read.fib;
  const fibSirenC = buildFibSiren({ fib, zones: [g, location.nearestBelow, location.nearestAbove], price, bars10m, now, config });
  // R5: generic level confluence (Submicro levels x zone x Engine 18). It drives the siren when the Engine 22
  // C-target siren has no data (legacy shape kept while Engine 22 publishes it; Zone Lab compares).
  const confluence = r5 ? buildConfluence({ card, g, liquidity: e18Read.liquidity, ...(r6 ? { inZone: e18Read.inZone } : {}), price, bars10m, now, config }) : null;
  const useConfluence = r5 && !fib.available;
  const latchedTurn = useConfluence && prior?.frozen?.visitId && prior.frozen.visitId === v.view.visitId ? prior.frozen.siren ?? null : null;
  const fibSiren = useConfluence ? confluenceSiren(confluence, card) : fibSirenC;
  // A count killed by a completed 10m close (kill / invalid level) ends the owner wave point's trend too.
  const killed = fibSiren.reason === "COUNT_KILLED_10M_CLOSE" || fibSiren.reason === "ENGINE22_COUNT_INVALID";
  const e22Grade = { ...engine22, ...(killed ? { trendDirection: null, waveDirection: null, expectedNextDirection: null } : {}),
    fibTurn: !useConfluence ? (fibSiren.state === "SIREN" ? { turnDirection: fibSiren.turnDirection, band: fibSiren.band } : null)
      // R5: the confluence turn grades while SIREN now or latched earlier this visit (R4 rule 4 latch: cleared by a 10m
      // kill or a 5m close beyond the band), so the grade does not depend on the cycle a call is published in.
      : confluence.gradeRaise || (latchedTurn && confluence.side === latchedTurn.turn && confluence.state !== "OFF" && card?.publishTimeKnown === true
          && (!r6 || !card?.waveEnd || card.waveEnd.aPlusPlusEligible === true))
        ? { turnDirection: confluence.side, band: confluence.gradeRaise ? fibSiren.band : { low: latchedTurn.low, high: latchedTurn.high } } : null };
  // Midline acceptance (owner Dec 7; switch OFF by default): shadow always, effect only ON.
  const accOn = acceptanceOn(args, config);
  // Stable GO (rulebook P14, owner Dec 8; switch OFF by default): shadow always, effect only ON.
  const goOn = stableGoOn(args, config);
  const evidence = buildEvidence({ g, visit: v.view, zone: zs.view, bars1m, bars5m, bars10m, price, now, engine22, frozen: prior?.frozen, fibSiren, config, acceptanceEnabled: accOn,
    stableGoEnabled: goOn });
  const d = decide({ prior: prior?.decision, visit: v.view, location, zone: zs.view, evidence, engine22: e22Grade, engine18, bars5m, bars1m, bars10m, price, now, config });
  // R6: who defends the midline for the call's side (read order steps 3 + 4); chop then lowers the grade instead of blocking.
  const midDefense = r6 ? midlineDefenseRead({ side: d.direction, inZone: e18Read.inZone, liquidity: e18Read.liquidity, evidence, zoneView: zs.view, card, config }) : null;
  const entry = checkEntry({ decision: d, visit: v.view, location, zone: zs.view, engine18, engine22, bars1m, bars5m, bars10m, price, now, priorScoring: prior?.scoring, midline: evidence?.midline ?? null,
    ...(r6 ? { midlineDefense: midDefense } : {}), config,
    roomMode: args.roomCheckMode === undefined ? undefined : normalizeRoomCheckMode(args.roomCheckMode), stableGo: goOn });
  // A forming 1m bar is observation only (rule 18); never evidence.
  const formingRaw = (Array.isArray(args.bars1m) ? args.bars1m : []).map((b) => ({ s: toStartMs(b), o: toNum(b?.open), c: toNum(b?.close) }))
    .find((b) => b.s !== null && b.s <= now && now < b.s + MIN && b.o !== null && b.c !== null);
  const openTradeDirection = ["LONG", "SHORT"].includes(String(args.openTradeDirection ?? "").toUpperCase()) ? String(args.openTradeDirection).toUpperCase() : null;

  const isCall = d.direction === "LONG" || d.direction === "SHORT";
  // R6 grade adjustments (only lower): midline chop while the midline is defended (owner §10: chop lowers the grade,
  // never overrules a defended midline); an A++ from the confluence turn needs the Engine 22 wave end published by the
  // call's confirming (evidence) bar close.
  let grade = d.grade ?? "none";
  let r6Notes = [];
  if (r6 && isCall) ({ grade, notes: r6Notes } = r6GradeAdjust({ grade, fibTurn: Boolean(e22Grade.fibTurn), waveEnd: card?.waveEnd ?? null,
    callEvidenceCloseMs: d.callEvidenceCloseMs, gradeStepsDown: entry.gradeStepsDown ?? 0 }));
  let reason;
  if (isCall && entry.entryOk) reason = `Decision: ${d.direction} ${grade} path ${d.path} (${d.subtype.toLowerCase().replace(/_/g, " ")}), held ${d.heldCycles} cycles; entry OK${entry.cautions?.length ? ` (caution: ${entry.cautions[0].text})` : ""}`;
  else if (isCall) reason = `Entry checks: ${d.direction} ${grade} path ${d.path} held, entry not OK now: ${entry.blockers[0]?.text}${entry.blockers[0]?.rule ? ` (rule ${entry.blockers[0].rule})` : ""}`;
  else reason = `${d.part}: ${d.why}`;
  if (r5) {
    // R5: the reason says what Engine 3 looked at first (owner §11.4: "Submicro not read" instead of guessing).
    const parts = [card?.read ? `Submicro ${card.wave} ${card.direction} ${card.status.toLowerCase()}${card.expectation.state === "CANCELLED" ? " (expectation cancelled)" : ""}` : "Submicro not read",
      ...(fibSiren.text && ["SIREN", "WATCH"].includes(fibSiren.state) ? [fibSiren.text] : []),
      ...(e18Read.liquidity?.read ? [] : ["Engine 18 not read"])];
    reason += ` [${parts.join("; ")}]`;
  } else {
    const missing = [!engine22.available && "Engine 22 unavailable", !engine18.available && "Engine 18 unavailable"].filter(Boolean);
    if (missing.length) reason += ` [price only: ${missing.join(", ")}]`;
  }
  const warnings = [...(price === null ? ["NO_AS_OF_PRICE"] : []), ...(asOf.mismatch ? ["PRICE_FEED_MISMATCH"] : [])];
  // Not a v7 warning (scoring/health unchanged), but the Engine 6 v7 live gate blocks on it (Sentinel #546).
  const priceNotes = asOf.unchecked ? ["PRICE_FEED_UNCHECKED"] : [];

  // Stable GO step (P14). START uses this cycle's call + entry OK (all entry checks, once); afterwards only the P14 end
  // conditions end it. OFF: the same step runs as a shadow on the live record (the #680 acceptance in-zone blocker, which
  // the switch removes, is treated as not blocking so the shadow shows what ON would start).
  const callRec = isCall ? { candidateId: d.callCandidateId ?? null, evidenceBarCloseAt: Number.isFinite(d.callEvidenceCloseMs) ? new Date(d.callEvidenceCloseMs).toISOString() : null,
    evidenceTf: d.callEvidenceTf ?? null, publishedAt: Number.isFinite(d.establishedAtMs) ? new Date(d.establishedAtMs).toISOString() : null } : null;
  const goStartOk = isCall && (entry.entryOk || (!goOn && entry.blockers.length > 0 && entry.blockers.every((b) => b.code === "ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE")));
  const killWhen = fibSiren.kill?.when ?? (card?.expectation?.reason === "INVALIDATION_BROKEN_10M_CLOSE" ? card?.invalidation?.when ?? null : null);
  const goRun = stepGo({ prior: goOn ? prior?.go : prior?.goShadow, now, price, call: { direction: d.direction, grade, heldCycles: d.heldCycles, call: callRec },
    startOk: goStartOk, startBlockers: entry.blockers.map((b) => b.code), g, bufferSide: v.view.bufferSide ?? location.approachSide ?? null, visitId: v.view.visitId,
    candidateId: location.candidateId ?? null, bars10m, killed: { killed, when: killWhen, reason: fibSiren.reason }, openTradeDirection,
    maxMinutes: args.goMaxMinutes, config });

  const output = {
    schema: ENGINE3_V7_SCHEMA, version: ENGINE3_V7_VERSION, revision: `${r6 ? `${ENGINE3_V7_REVISION}+R5+R6` : r5 ? `${ENGINE3_V7_REVISION}+R5` : ENGINE3_V7_REVISION}${accOn ? "+ACC" : ""}${goOn ? "+GO" : ""}`, ...GUARANTEES, ok: true,
    evaluatedAt: new Date(now).toISOString(),
    session: sessionLabel(now),
    // spec §5 record
    direction: d.direction,
    grade,
    entryOk: isCall && entry.entryOk ? "yes" : "no",
    path: d.path,
    // R2: no zone state any more (owner: "take that out"); the midline bias / contested read is published instead.
    midlineBias: evidence.midline?.bias ?? null,
    heldCycles: d.heldCycles,
    fastFlip: isCall && d.fastFlip === true,
    watch: d.watch,
    reason,
    // detail for Zone Lab
    subtype: d.subtype,
    callAnchor: isCall ? d.anchor : null,
    // R4: first target of a midline call (rule 1 / 7: the zone edge ahead). Informational; rule 17 room is unchanged.
    firstTarget: isCall && ["MIDLINE_10M_BREAK_HELD", "SWEEP_MIDLINE_HOLD"].includes(d.subtype) && g ? (d.direction === "LONG" ? g.high : g.low) : null,
    // Frozen at the call: Engine 26 candidate, evidence (reaction) bar close + timeframe, publish time.
    call: callRec,
    heldView: d.heldView,
    // Rule 7 (R1): four separate views. v7 never changes an open trade; it only reports its direction.
    observedControl: d.observedControl,
    directionalConviction: d.directionalConviction,
    entryEligibility: { ok: isCall && entry.entryOk, blockers: entry.blockers.map((b) => b.code), weakening: d.weakening },
    openTradeDirection: { direction: openTradeDirection, source: args.openTradeDirection === undefined ? "NOT_PROVIDED" : "IN_PROCESS", v7ChangesIt: false },
    confirmations: d.confirmations,
    midline: isCall && d.subtype === "MIDLINE_HOLD" ? { touch: d.midlineTouch ?? null, distancePctOfWidth: d.midlineDistancePctOfWidth ?? null } : null,
    fibSiren,
    observation1m: formingRaw ? { forming: true, direction: formingRaw.c > formingRaw.o ? "UP" : formingRaw.c < formingRaw.o ? "DOWN" : "FLAT", observationOnly: true } : null,
    decidedBy: isCall && entry.entryOk ? "Decision" : isCall ? "Entry checks" : d.part,
    pending: d.pending,
    location: { source: location.source, alarm: location.alarm, alarmSource: location.alarmSource, relation: location.relation, position: location.position, priceInZoneOrBand: location.priceInZoneOrBand,
      approachSide: location.approachSide, approachSideSource: location.approachSideSource,
      price, priceSource: asOf.source, priceFeedCheck: asOf.mismatch ? "MISMATCH" : asOf.feedCheck ?? null, priceFeedMismatch: asOf.mismatch ?? null, zoneId: location.zoneId, candidateId: location.candidateId,
      zone: g ? { low: g.low, high: g.high, midline: g.midline, band: g.band } : null, engine26Authorized: location.engine26Authorized, engine26WatchSide: location.engine26WatchSide },
    visit: { active: v.view.active, visitId: v.view.visitId, number: v.view.number, startedAt: v.view.startedAtMs ? new Date(v.view.startedAtMs).toISOString() : null,
      approachSide: v.view.approachSide, bufferSide: v.view.bufferSide, barsInVisit: v.view.barsInVisit, lastExit: v.view.lastExit },
    zone: zs.view ? { bias: zs.view.bias, lastBiasFlip: zs.view.lastBiasFlip, lastSweep: zs.view.lastSweep, defense: zs.view.defense, memory: memorySummary(zs.view) } : null,
    warnings,
    priceNotes,
    evidence: { arrival: evidence.arrival, chop: evidence.chop, blocks: evidence.blocks, rule19: evidence.rule19, midline: evidence.midline ?? null,
      ladder: evidence.ladder ? Object.fromEntries(["1m", "5m", "10m"].map((tf) => [tf, slimLadder(evidence.ladder[tf])])) : null,
      candidates: { LONG: evidence.candidates.LONG.map(slimCand), SHORT: evidence.candidates.SHORT.map(slimCand) }, ledger: evidence.ledger.slice(-30) },
    grading: { conflicts: d.conflicts, notes: r6Notes.length ? [...(d.gradeNotes ?? []), ...r6Notes] : d.gradeNotes },
    entry: { blockers: entry.blockers, ...(r6 ? { cautions: entry.cautions ?? [], midlineDefense: midDefense } : {}), stop: entry.stop, stopRule: "STRATEGY1_0_25PCT_BEYOND_ZONE_EDGE", scoring: entry.scoring,
      ownerRuleEntry: entry.timing, ownerCaseStop: entry.timing?.ownerCaseStop ?? null, ownerCaseStopLabel: "OWNER_OPEN_INFORMATIONAL",
      room: entry.room, tooLate: entry.tooLate, trend: entry.trend, ema10: entry.ema10 },
    engine22: { available: engine22.available, reason: engine22.reason, phase: engine22.phase, wave: engine22.wave, waveEnd: engine22.waveEnd, trendDirection: engine22.trendDirection ?? null, flags: engine22.flags ?? [], gradeOnly: true,
      ...(r5 ? { submicroCard: card } : {}) },
    engine18: { available: engine18.available, reason: engine18.reason, ...(r5 ? { liquidity: e18Read.liquidity } : {}), ...(r6 ? { inZone: e18Read.inZone } : {}) },
    // R6: Engine 18 inZone minute tag as EVIDENCE / WARNING on the record (never a trigger; decisions stay on completed
    // 5m / 10m bars): DEFENSE_IN_PROGRESS -> WATCH, DEFENSE_FAILING -> AT_RISK.
    ...(r6 ? { engine18Alert: e18Read.inZone?.read && e18Read.inZone.data.alert ? { state: e18Read.inZone.data.alert, level: e18Read.inZone.data.tag?.level ?? null,
      at: new Date(e18Read.inZone.data.tag.atMs).toISOString(), text: `${e18Read.inZone.data.alert === "WATCH" ? "WATCH" : "AT RISK"}: ${e18Read.inZone.data.tag.reason ?? ""}${e18Read.inZone.data.evidenceText ? ` (${e18Read.inZone.data.evidenceText})` : ""}`,
      evidenceOnly: true, cancelsCall: false } : null,
      // SHADOW: what v7 WOULD have said on Engine 18's early events (time, price). No live effect.
      engine18Shadow: e18Read.inZone?.read ? e18Read.inZone.data.shadowEvents.map((e) => ({ type: e.type, at: new Date(e.atMs).toISOString(), price: e.price, level: e.level, levelPrice: e.levelPrice,
        wouldSay: e.type === "SHADOW_EARLY_FORMING" ? `WATCH: early ${String(e.defender ?? "").toLowerCase()} defense forming at ${String(e.level ?? "").toLowerCase()} ${e.levelPrice ?? ""}`.trim()
          : `AT RISK: early defense failing at ${String(e.level ?? "").toLowerCase()} ${e.levelPrice ?? ""}`.trim(),
        callNow: isCall ? `${d.direction} ${grade}` : d.direction, liveEffect: false })) : [] } : {}),
    // R5: what Engine 3 looked at, in the owner's read order (Trader View "What Engine 3 looked at").
    ...(r5 ? { context: buildContextRecord({ now, card, location, liquidity: e18Read.liquidity, ...(r6 ? { inZone: e18Read.inZone } : {}), zoneView: zs.view, evidence, engine4: readEngine4Step({ args, now }),
      confluence, siren: fibSiren, sirenSource: useConfluence ? "ENGINE3_V7_R5_CONFLUENCE" : "ENGINE22_C_TARGETS" }) } : {}),
    zoneLab: { e3: isCall && entry.entryOk ? d.direction : "NEUTRAL", direction: d.direction, grade: d.grade === undefined || d.grade === null ? null : grade, entryOk: isCall && entry.entryOk, visitId: v.view.visitId,
      path: isCall ? d.path : null, pathMode: isCall ? d.mode ?? null : null, midlineTouch: isCall && d.subtype === "MIDLINE_HOLD" ? d.midlineTouch ?? null : null,
      fibSiren: fibSiren.state, watch: d.watch?.strength ?? null,
      scoreable: warnings.length === 0, ...(warnings.length ? { unscoreableReason: warnings[0] } : {}) },
    reasonCodes: [...v.view.reasonCodes, ...d.reasonCodes],
    error: null,
  };
  if (goOn) applyStableGo(output, goRun.record, { d, isCall, entry });
  else output.goShadow = { ...goRun.record, shadow: true, liveEffect: false };
  const nextState = { schema: STATE_SCHEMA, version: ENGINE3_V7_VERSION, lastEvaluatedAtMs: now, visit: v.state, zoneState: zs.state, decision: d.state,
    frozen: evidence.frozen ?? null, scoring: entry.scoring ?? prior?.scoring ?? null, engine22Seen: engine22.seen ?? {}, lastOutput: output,
    ...(goOn ? { go: goRun.state } : { goShadow: goRun.state }) };
  return { output, nextState };
}

// Stable GO ON (P14): publish the GO. While it is active Engine 3's published call is the GO (direction, grade, entryOk =
// yes, held cycles, call record); the fresh per-minute entry blockers are kept as information only
// (entryEligibility.freshBlockersIgnoredByGo, entry.blockers). Location / visit / warnings stay as read (Engine 6 keeps
// its own health and location checks).
function applyStableGo(out, go, { d, isCall, entry }) {
  out.go = go;
  if (!go.active) return;
  const agrees = isCall && d.direction === go.side;
  out.direction = go.side;
  out.grade = agrees && out.grade && out.grade !== "none" ? out.grade : go.grade;
  out.entryOk = "yes";
  out.heldCycles = agrees ? Math.max(d.heldCycles ?? 0, go.heldCycles ?? 0) : go.heldCycles;
  if (!agrees || !out.call) out.call = go.call ?? null;
  out.decidedBy = "Stable GO";
  const t = new Date(go.startedAtMs).toISOString().slice(11, 16);
  out.reason = `Stable GO (P14): ${go.side} ${out.grade} since ${t}Z at ${go.startPrice}; price ${go.priceVsEntryArea === "INSIDE" ? "inside the entry area" : go.priceVsEntryArea === "BEYOND_FAVORABLE" ? `beyond the entry area in the ${go.side} direction (pullback limit ${go.limitPrice})` : `beyond the entry area against the ${go.side}`}. Now: ${out.reason}`;
  out.entryEligibility = { ...out.entryEligibility, ok: true, blockers: [], freshBlockersIgnoredByGo: entry.blockers.map((b) => b.code), goActive: true };
  out.zoneLab = { ...out.zoneLab, e3: go.side, entryOk: true, goActive: true };
}

// Session zone memory (rule 23), summarised per timeframe and level.
function memorySummary(view) {
  const out = {};
  for (const t of view?.tests ?? []) {
    const k = `${t.tf}|${t.level}`;
    const m = out[k] ?? (out[k] = { price: t.price, tests: 0, defendedBySellers: 0, defendedByBuyers: 0, accepted: 0, firstTestAt: null, lastTestAt: null });
    m.tests += 1;
    if (t.defended && t.winner === "SELLERS") m.defendedBySellers += 1;
    else if (t.defended && t.winner === "BUYERS") m.defendedByBuyers += 1;
    else m.accepted += 1;
    m.firstTestAt = m.firstTestAt ?? new Date(t.barStartMs).toISOString();
    m.lastTestAt = new Date(t.barStartMs).toISOString();
  }
  return out;
}

const slimLadder = (x) => (x ? { bars: x.bars, upProgress: x.upProgress, downProgress: x.downProgress, compression: x.compression, expansion: x.expansion ?? false, contraction: x.contraction ?? false,
  avgOverlap: x.avgOverlap ?? null, control: x.control } : null);
const slimCand = (c) => ({ path: c.path, subtype: c.subtype, mode: c.mode, midlineTouch: c.midlineTouch, tf: c.tf, level: c.level, anchor: c.anchor, confirmedBy: c.confirmedBy,
  latestEvidenceAt: new Date(c.latestEvidenceCloseMs).toISOString(), facts: c.facts.map((f) => f.id) });

function emptyRecord(now, status, error = null) {
  return {
    schema: ENGINE3_V7_SCHEMA, version: ENGINE3_V7_VERSION, ...GUARANTEES, ok: error === null,
    evaluatedAt: Number.isFinite(now) ? new Date(now).toISOString() : null,
    direction: "WAIT", grade: "none", entryOk: "no", path: null, zoneState: null, heldCycles: 0, watch: { state: "NONE" },
    reason: `Location: ${status}`, decidedBy: "Location",
    zoneLab: { e3: "NEUTRAL", direction: "WAIT", entryOk: false, scoreable: false, unscoreableReason: status },
    reasonCodes: [status], error,
  };
}

export function buildEngine3V7(args = {}) {
  try {
    return core(args || {});
  } catch (error) {
    const msg = String(error?.message ?? error).slice(0, 300);
    return { output: emptyRecord(toNum(args?.evaluationTimeMs), "V7_ERROR_CAUGHT", msg), nextState: null };
  }
}

// ---- persistence (isolated file; never shares v5/B1/Engine 4/6 state) ------
const defaultFile = () => process.env.ENGINE3_V7_STATE_FILE || "/var/data/replay/engine3/engine3-v7-shadow-es.json";
export function loadEngine3V7State({ filePath = defaultFile() } = {}) {
  try {
    if (!fs.existsSync(filePath)) return { found: false, state: null, reasonCode: "NO_STATE" };
    const st = JSON.parse(fs.readFileSync(filePath, "utf8"))?.state;
    // A version change is a clean cold start, but the Engine 22 first-seen times
    // carry over so a version bump never restarts a wave-end clock (Sentinel N4).
    if (st?.schema === STATE_SCHEMA && st?.version !== ENGINE3_V7_VERSION) {
      return { found: false, state: null, reasonCode: "STATE_VERSION_CHANGED", carry: { engine22Seen: st?.engine22Seen && typeof st.engine22Seen === "object" ? st.engine22Seen : {} } };
    }
    return st?.schema === STATE_SCHEMA && Number.isFinite(st?.lastEvaluatedAtMs)
      ? { found: true, state: st, reasonCode: "STATE_LOADED" } : { found: false, state: null, reasonCode: "STATE_INVALID" };
  } catch {
    return { found: false, state: null, reasonCode: "STATE_READ_FAILED" };
  }
}
export function saveEngine3V7State({ state, filePath = defaultFile() } = {}) {
  if (state?.schema !== STATE_SCHEMA || !Number.isFinite(state?.lastEvaluatedAtMs)) return { saved: false, reasonCode: "STATE_NOT_VALID" };
  let tmp = null;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ state }), "utf8");
    fs.renameSync(tmp, filePath);
    return { saved: true, reasonCode: "STATE_SAVED" };
  } catch {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { /* gone */ } }
    return { saved: false, reasonCode: "STATE_SAVE_FAILED" };
  }
}

// ---- one cycle: load -> build -> save, with health --------------------------
let lastLoggedAtMs = null;
export function resetEngine3V7LogLimiter() { lastLoggedAtMs = null; }
const LOAD_OK = new Set(["STATE_LOADED", "NO_STATE", "STATE_VERSION_CHANGED"]);
const safe = (fn, fallback) => { try { return fn(); } catch (e) { return { ...fallback, thrown: String(e?.message ?? e).slice(0, 200) }; } };

export function runEngine3V7Cycle({ args = {}, load = loadEngine3V7State, save = saveEngine3V7State, logger = (l) => console.error(l), nowMs = Date.now() } = {}) {
  const errors = [];
  let output = null, health;
  try {
    const loaded = safe(() => load(), { found: false, state: null, reasonCode: "STATE_READ_FAILED" });
    if (!LOAD_OK.has(loaded?.reasonCode)) errors.push(`state load: ${loaded?.reasonCode ?? "UNKNOWN"}`);
    const envMode = args?.roomCheckMode === undefined ? engine3V7RoomCheckMode(process.env) : null;
    const roomEnv = envMode && envMode !== "CURRENT" ? { roomCheckMode: envMode } : {};
    // Midline acceptance switch (owner Dec 7): ENGINE3_V7_ACCEPTANCE_ENABLED=yes, only when args do not set it.
    const accEnv = args?.acceptanceEnabled === undefined && engine3V7AcceptanceEnabled(process.env) ? { acceptanceEnabled: true } : {};
    // Stable GO switch (owner Dec 8, P14): ENGINE3_V7_STABLE_GO_ENABLED=yes, only when args do not set it.
    const goEnv = args?.stableGoEnabled === undefined && engine3V7StableGoEnabled(process.env) ? { stableGoEnabled: true } : {};
    const run = buildEngine3V7({ ...(args || {}), ...roomEnv, ...accEnv, ...goEnv, priorState: loaded?.found ? loaded.state : null, carry: loaded?.carry ?? null });
    output = run?.output ?? null;
    if (!output || output.ok !== true) errors.push(`v7: ${output?.error ?? "NO_OUTPUT"}`);
    let saved = { saved: false, reasonCode: "NO_STATE_TO_SAVE" };
    if (run?.nextState) {
      saved = safe(() => save({ state: run.nextState }), { saved: false, reasonCode: "STATE_SAVE_FAILED" });
      if (saved?.saved !== true) errors.push(`state save: ${saved?.reasonCode ?? "UNKNOWN"}`);
    }
    const warnings = Array.isArray(output?.warnings) ? output.warnings : [];
    health = { ok: errors.length === 0, warnings, lastError: errors.length ? errors.join("; ").slice(0, 500) : null,
      stateLoaded: loaded?.found === true, stateLoadReason: loaded?.reasonCode ?? null, stateSaved: saved?.saved === true, stateSaveReason: saved?.reasonCode ?? null };
  } catch (e) {
    errors.push(`cycle: ${String(e?.message ?? e).slice(0, 300)}`);
    health = { ok: false, lastError: errors.join("; "), stateLoaded: false, stateLoadReason: null, stateSaved: false, stateSaveReason: null };
  }
  const warn = health?.warnings?.length ? `warning: ${health.warnings.join(",")}` : null;
  if (errors.length || warn) {
    try {
      const t = Number.isFinite(nowMs) ? nowMs : Date.now();
      if (lastLoggedAtMs === null || t - lastLoggedAtMs >= MIN || t < lastLoggedAtMs) { lastLoggedAtMs = t; logger(`${ENGINE3_V7_LOG_PREFIX} ${[health.lastError, warn].filter(Boolean).join("; ")}`); }
    } catch { /* logging never breaks the cycle */ }
  }
  const base = output && typeof output === "object" ? output : emptyRecord(null, "V7_ERROR_CAUGHT", "no output");
  const zoneLab = !health.ok ? { ...(base.zoneLab ?? {}), scoreable: false, unscoreableReason: "V7_HEALTH_NOT_OK" } : base.zoneLab;
  const out = { ...base, zoneLab, health };
  // Published only when R5 and R6 are both on (Sentinel #590).
  let r6on = false;
  try { r6on = r6Enabled(args || {}, args?.config ?? ENGINE3_V7_CONFIG); } catch { r6on = false; }
  return { output: out, health, ...(r6on ? { neutralVisit: neutralVisitOf(out) } : {}) };
}

export default runEngine3V7Cycle;
