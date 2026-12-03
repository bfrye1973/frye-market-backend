// Engine 3 v7 — Part 5: DECISION + GRADE (spec §2.5; rules 11, 12, 13, 14, 19, 20, 24).
// Pure, never throws (the orchestrator catches). One decision state per visit:
// a new visit starts NEUTRAL (rule 2), nothing is carried over.
//
// - Rule 11: candidates from paths A/B/C; several agreeing paths = one signal,
//   tagged with the best path (C > B > A). Conviction is never a sum of facts.
// - Rule 12: a direction is published only after the same candidate direction
//   held 2 consecutive cycles; a cycle = an evaluation with a NEW completed 1m
//   bar (the same unchanged candle never counts twice). A reversal passes
//   through NEUTRAL: a cancel ends that evaluation at NEUTRAL.
// - Rule 19: fast approach + violent midline rejection cancels the call on that
//   bar; the opposite call comes on the next completed bar that holds (the one
//   allowed fast flip, no extra hold).
// - Rule 20 / rule 7 (R1) INVALIDATION cancels at once: the reaction anchor fails
//   (completed 5m close beyond it), a confirmed opposing zone break, a failed
//   breakout + reclaim, a completed 5m close back across the defended midline,
//   genuine opposing control (opposite evidence AND observed 5m control on the
//   other side), a verified violent rejection (rule 19).
//   WEAKENING only downgrades (1 sign) or holds entry (2+ signs): compression
//   (smaller, overlapping candles), slowing progress, an ordinary pullback,
//   opposing pressure without control, mixed evidence, a wearing-out defense.
//   One lower low never cancels a LONG by itself.
// - Rule 13 / 17: Engine 22 Submicro is GRADE ONLY: a wave end at the zone in the
//   call direction raises; a call into a B-wave extreme lowers; its trend (rule 17)
//   agrees +1 / disagrees -1 / unknown 0 (not on top of a wave-end raise from the
//   same fact). Never blocks, never calls, never changes chop.
// - Persistence vs confirmation (R1): heldCycles counts new completed bars the
//   call survived; `confirmations` counts DISTINCT evidence facts (ledger ids), so
//   the same evidence across cycles is never counted twice.
// - Rule 14: a conflict with the Engine 26 watch side or Engine 18 sweep state
//   lowers the grade one step (owner-open: or WAIT).
// - Rule 24: sirens. Strong zone memory at a level -> `watch` before any call.
//   Dashboard only; never a call.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { inZoneOrApproachBand } from "./zoneBuffer.js";
import { memoryLine } from "./zoneState.js";
import { readStructure } from "./structure.js";

const SCHEMA = "engine3.v7.decision.v1";
const SIDE = { LONG: "BUYERS", SHORT: "SELLERS" };
const OPP = { LONG: "SHORT", SHORT: "LONG" };
const MOVE = { LONG: "UP", SHORT: "DOWN" };

// Rule 7 weakening (R1): signs on the completed 5m bars since the call. Never cancels.
function weakeningOf(s, { bars5m, evidence, zone, now, config, oppositeWithoutControl }) {
  if (!s.held) return [];
  const D = s.held, L = D === "LONG";
  const after = bars5m.filter((b) => b.closeTimeMs > s.establishedBarCloseMs && b.closeTimeMs <= now).slice(-config.structure.contactWindow5mBars);
  const w = after.slice(-config.decision.weakeningWindow5mBars);
  const signs = [];
  if (w.length >= 2) {
    const st = readStructure(w, config);
    if (st.compression || (st.heavyOverlap && st.contraction === false && !(L ? st.upProgress : st.downProgress))) signs.push("COMPRESSION");
    const net = w.at(-1).close - w[0].open;
    if (!(L ? st.upProgress : st.downProgress) && (L ? net <= 0 : net >= 0)) signs.push("SLOWING_PROGRESS");
    if (L ? st.downProgress : st.upProgress) signs.push("OPPOSING_PRESSURE");
  }
  const last = after.at(-1);
  if (last && (L ? last.close < last.open : last.close > last.open) && !signs.includes("SLOWING_PROGRESS")) signs.push("PULLBACK");
  if (oppositeWithoutControl) signs.push("MIXED_EVIDENCE");
  // CHOP (last 6 1m bars) and PULLBACK (the last 5m bar) read the same few minutes: one family, counted once
  // (Sentinel #519 finding 4: together they held entry on Case 001 short 2's 2nd-candle window).
  if (evidence?.chop?.chop && !signs.includes("PULLBACK")) signs.push("CHOP");
  const lv = s.level && ["MIDLINE", "TOP", "BOTTOM"].includes(s.level) ? s.level : null;
  // Read on the call's own timeframe when it has one (a 10m thesis is not weakened by a 5m reading).
  const tfs = config.evidence.defenseTimeframes.includes(s.tf) ? [s.tf] : config.evidence.defenseTimeframes;
  if (lv && tfs.some((tf) => { const d = zone?.defense?.[`${tf}|${lv}`]; return d?.side === SIDE[D] && d.quality?.state === "WEAKENING" && d.lastTestCloseMs > s.establishedBarCloseMs; })) signs.push("DEFENSE_WEAKENING");
  return signs;
}
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const toMs = (x) => {
  if (x === null || x === undefined || x === "") return null;
  if (typeof x === "number") return x < 1e12 ? x * 1000 : x;
  const p = Date.parse(String(x));
  return Number.isFinite(p) ? p : null;
};

// ---- Engine 22 Submicro context (rule 13) ---------------------------------
// Clean interface: pass `engine22Submicro` already normalized, or the in-process
// `engine22WaveStrategy` (built earlier in the same snapshot cycle). No network.
// Point in time: a wave end counts only from when Engine 22 published it
// (scenario bHigh.confirmedAtUtc, or a publishFromUtc on the card; else the first
// cycle v7 saw it, kept in `seen`), and only for engine22WaveEndMaxAgeMs.
// R3 fix (Sentinel #536 finding 1): "first seen by v7" is NOT a publish time. A replay
// fed a later card would see the wave end hours before Engine 22 published it. Such a
// wave end is kept for display, flagged UNKNOWN_PUBLISH_TIME, and never raises a grade
// or gives the A++ GO (neither does the C label / trend derived from it). Only an
// explicit publish / known-at time <= the evaluation time does (`publishTimeKnown`).
// Normalized input: waveEnd.publishedAtMs / knownAtMs / atMs is the caller's known-at
// time (an as-of feed); `publishTimeKnown: false` on it marks it unknown.
// A missing wave direction is UNKNOWN (never defaults to DOWN).
// TODO(Engine 22 Manager): confirm this reading of the Submicro card
// (currentWavelength.ownerNov29LowerDegree.submicro: stage/activeWave/direction,
// scenarios.w4AbcBuilding.bHigh, A16 w4BHigh). Shapes change as the owner relabels waves;
// anything unrecognised returns available=false and Engine 3 works on price alone.
const dirWord = (x) => { const v = String(x ?? "").toUpperCase(); return v === "UP" || v === "DOWN" ? v : null; };
export function normalizeEngine22Submicro({ engine22Submicro = null, engine22WaveStrategy = null, now = null, seen = null, config = ENGINE3_V7_CONFIG } = {}) {
  const seenNext = seen && typeof seen === "object" ? { ...seen } : {};
  const off = (reason) => ({ available: false, reason, phase: "UNKNOWN", wave: null, waveDirection: null, expectedNextDirection: null, waveEnd: null, trendDirection: null, gradeFromWaveEnd: false, flags: [], seen: seenNext });
  // known: Engine 22 had published it by now; age: from the wave-end bar itself when
  // the card gives its time (Sentinel N4), else from when it was published.
  const fresh = (knownAt, ageFrom = knownAt) => knownAt !== null && knownAt <= now && Number.isFinite(ageFrom) && now - ageFrom <= config.decision.engine22WaveEndMaxAgeMs;
  const azBarEnd = (dateAz, timeAz, barMs = 10 * 60000) => {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(String(dateAz ?? "")) && /^\d{1,2}:\d{2}/.test(String(timeAz ?? "")) ? Date.parse(`${dateAz}T${String(timeAz).padStart(5, "0").slice(0, 5)}:00-07:00`) : NaN;
    return Number.isFinite(t) ? t + barMs : null;
  };
  try {
    if (!Number.isFinite(now)) return off("NO_EVALUATION_TIME");
    if (engine22Submicro && typeof engine22Submicro === "object") {
      const asOf = toMs(engine22Submicro.asOfMs ?? engine22Submicro.asOf);
      if (asOf === null || asOf > now) return off("ENGINE22_TIME_INVALID_OR_FUTURE");
      if (now - asOf > config.decision.engine22MaxAgeMs) return off("ENGINE22_STALE");
      const we = engine22Submicro.waveEnd;
      const weAt = toMs(we?.publishedAtMs ?? we?.knownAtMs ?? we?.atMs ?? we?.at);
      const weKnown = we?.publishTimeKnown !== false && weAt !== null;
      const weOk = we && num(we.price) !== null && fresh(weAt);
      return {
        available: true, reason: "ENGINE22_SUBMICRO_CONTEXT", source: "NORMALIZED_INPUT",
        phase: ["CORRECTION", "TREND"].includes(engine22Submicro.phase) ? engine22Submicro.phase : "UNKNOWN",
        wave: engine22Submicro.wave ?? null,
        waveDirection: dirWord(engine22Submicro.waveDirection),
        expectedNextDirection: dirWord(engine22Submicro.expectedNextDirection),
        waveEnd: weOk ? { price: num(we.price), wave: we.wave ?? null, atMs: weAt, publishTimeKnown: weKnown, knownAtSource: weKnown ? "NORMALIZED_INPUT" : "UNKNOWN_PUBLISH_TIME" } : null,
        trendDirection: dirWord(engine22Submicro.trendDirection) ?? dirWord(engine22Submicro.expectedNextDirection) ?? (engine22Submicro.phase === "TREND" ? dirWord(engine22Submicro.waveDirection) : null),
        // The normalized feed's trend is its own published read, not derived from an unknown-time wave end.
        gradeFromWaveEnd: true,
        flags: weOk && !weKnown ? ["WAVE_END_UNKNOWN_PUBLISH_TIME"] : [],
        seen: seenNext,
      };
    }
    const m = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree?.submicro;
    if (!m || typeof m !== "object") return off("SUBMICRO_NOT_IN_SNAPSHOT");
    if (m.ownerCountStatus === "INVALIDATED_CONFIRMED") return off("SUBMICRO_COUNT_INVALID_RECOUNT_PENDING");
    const stage = String(m.stage ?? ""), wave = String(m.activeWave ?? "").toUpperCase();
    const correction = /W2|W4|ABC|CORRECT/.test(stage.toUpperCase()) || ["2", "4", "W2", "W4", "A", "B", "C"].includes(wave);
    const trend = /W1|W3|W5|IMPULSE/.test(stage.toUpperCase()) || ["1", "3", "5", "W1", "W3", "W5"].includes(wave);
    const corrDir = dirWord(m.direction); // UNKNOWN when absent
    const sb = m.scenarios?.w4AbcBuilding?.bHigh;
    let bPrice = null, bAt = null, bAge = null, bPublished = false;
    if (num(sb?.price) !== null) {
      bPrice = num(sb.price); bAt = toMs(sb.confirmedAtUtc); bPublished = bAt !== null;
      const bs = toMs(sb.barStartUtc); bAge = bs !== null ? bs + 10 * 60000 : bAt;
    } else if (num(m.w4BHigh?.price) !== null) {
      bPrice = num(m.w4BHigh.price);
      const key = `w4BHigh|${bPrice}`;
      const pub = toMs(m.w4BHigh.publishFromUtc ?? m.w4BHigh.visibleFromUtc);
      if (pub !== null) { bAt = pub; bPublished = true; }
      // First cycle v7 saw it: correct live (causal), a lookahead in a replay fed a later card. Display only.
      else { if (!Number.isFinite(seenNext[key])) seenNext[key] = now; bAt = seenNext[key]; }
      bAge = azBarEnd(m.w4BHigh.dateAz, m.w4BHigh.timeAz) ?? bAt; // the card's own bar time never restarts
      bAt = Math.max(bAt, bAge ?? -Infinity);
    }
    // Owner-marked wave points (R1, OWNER-OPEN `ownerWavePointsNoAge`): the owner's B stays valid for the
    // trend and the wave label until Engine 22 changes the count (or the kill level hits, Part 5 input);
    // the 6 h age limit applies only to the "wave end at the zone" grade raise.
    const ownerMarked = bPrice !== null && (Boolean(m.w4BHigh) || m.scenarios?.w4AbcBuilding?.bHigh?.rule === "OWNER_MARKED");
    const bKnown = bPrice !== null && fresh(bAt, bAge);
    const bLive = bKnown || (config.decision.ownerWavePointsNoAge && ownerMarked && bAt !== null && bAt <= now);
    return {
      available: true, reason: "ENGINE22_SUBMICRO_CONTEXT", source: "ENGINE22_WAVE_STRATEGY_IN_PROCESS",
      phase: correction ? "CORRECTION" : trend ? "TREND" : "UNKNOWN",
      wave: bLive ? "C" : correction ? "B_OR_UNKNOWN" : wave || null,
      waveDirection: bLive ? corrDir : null,
      expectedNextDirection: bLive ? corrDir : null,
      waveEnd: bKnown ? { price: bPrice, wave: "B", atMs: bAt, publishTimeKnown: bPublished, knownAtSource: bPublished ? "ENGINE22_PUBLISH_TIME" : "UNKNOWN_PUBLISH_TIME" } : null,
      // Rule 17 trend (R1): the direction Engine 22 expects now (C leg after a known B; an impulse's own direction).
      trendDirection: bLive ? corrDir : trend && !correction ? dirWord(m.direction) : null,
      // A C-leg trend that rests on a B with no publish time may not move the grade (Sentinel #536 finding 1).
      gradeFromWaveEnd: !bLive || bPublished,
      flags: bPrice !== null && (bKnown || bLive) && !bPublished ? ["WAVE_END_UNKNOWN_PUBLISH_TIME"] : [],
      seen: seenNext,
    };
  } catch {
    return off("ENGINE22_CONTEXT_ERROR_IGNORED");
  }
}

const dirOfMove = (d) => (d === "UP" ? "LONG" : d === "DOWN" ? "SHORT" : null);
// R3 (Sentinel #536 finding 2): only the END of a corrective wave (owner: B, C, 2, 4) may give A++.
// Labels as Engine 22 publishes them: "B", "(b)", "W4", "w2", "4" ... -> B / C / 2 / 4. A missing label is not corrective.
export function isCorrectiveWaveEnd(wave, config = ENGINE3_V7_CONFIG) {
  const k = String(wave ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^W(?=\d)/, "");
  return k !== "" && config.decision.engine22CorrectiveWaveEndLabels.includes(k);
}
// A wave end may raise the grade / give the A++ GO only with a real publish time <= now (finding 1) and only
// when it ends a corrective wave (finding 2).
export function waveEndUsableForGrade(we, now, config = ENGINE3_V7_CONFIG) {
  return Boolean(we) && we.publishTimeKnown === true && Number.isFinite(we.atMs) && Number.isFinite(now) && we.atMs <= now && isCorrectiveWaveEnd(we.wave, config);
}
function waveEndAtZone(e22, g, dir, now = null, config = ENGINE3_V7_CONFIG, approachSide = "UNKNOWN") {
  if (!e22?.available || !e22.waveEnd || !g) return false;
  if (!waveEndUsableForGrade(e22.waveEnd, Number.isFinite(now) ? now : e22.waveEnd.atMs, config)) return false;
  const p = e22.waveEnd.price;
  // Owner §8: zone or the buffer on the visit's approach side only.
  return inZoneOrApproachBand(p, g, approachSide) && dirOfMove(e22.expectedNextDirection) === dir;
}

// ---- grade ----------------------------------------------------------------
const STEPS = ["B", "A", "A++"];
const step = (g, k) => (g ? STEPS[Math.max(0, Math.min(2, STEPS.indexOf(g) + k))] : g);
export function baseGrade({ path, subtype, level, position, confirmedBy = null }) {
  if (path === "C") {
    // R3 rule 2 (owner): a midline call that rests on repeated defense (no response bar) is grade A; the
    // Engine 22 corrective-wave end at the midline makes it A++ (WAVE_END_REJECTION, or the rule 13 raise).
    if (subtype === "WAVE_END_REJECTION") return "A++";
    if (subtype === "MIDLINE_BIAS_DEFENSE") return "A";
    if (subtype === "MIDLINE_HOLD") return confirmedBy === "REPEATED_DEFENSE" ? "A" : "A++";
    if (subtype === "REPEATED_DEFENSE") return "A";
    if (subtype === "EDGE_HOLD") return "B";
    return "A";
  }
  return ["TOP_HALF", "BOTTOM_HALF", "MIDLINE_BAND"].includes(position) ? "A" : "B";
}

function gradeFor(s, { g, position, e22, location, engine18, config, now = null, weakening = [], visit = null }) {
  const notes = [];
  let grade = baseGrade({ path: s.path, subtype: s.subtype, level: s.level, position, confirmedBy: s.confirmedBy });
  const waveRaise = waveEndAtZone(e22, g, s.held, now, config, visit?.bufferSide);
  if (waveRaise) { grade = step(grade, +1); notes.push(`Engine 22 wave ${e22.waveEnd.wave ?? ""} end at the zone raises the grade`); }
  if (e22?.available && e22.flags?.includes("WAVE_END_UNKNOWN_PUBLISH_TIME")) notes.push("Engine 22 wave end has no publish time (unknown publish time): no grade raise from it");
  // Only while the wave is still B (Sentinel #519 re-review 1): once it is C (owner B known / live), a call in
  // C's direction is not "into a B-wave extreme", and the next-wave / trend rule below grades it once.
  if (config.decision.engine22MayLowerGrade && e22?.available && !e22.waveEnd && e22.wave !== "C" && e22.phase === "CORRECTION" &&
      dirOfMove(e22.waveDirection) === s.held) { grade = step(grade, -1); notes.push("Engine 22: call into a B-wave extreme, grade lowered"); }
  // Rule 17 trend, grade only, never blocks. At / inside the fib-siren band of the current corrective leg (count
  // not killed), Engine 22's expected next direction is the NEXT wave's (after C down -> W5 UP): spec rule 13.
  const fibTurn = e22?.fibTurn?.turnDirection === "LONG" || e22?.fibTurn?.turnDirection === "SHORT" ? e22.fibTurn.turnDirection : null;
  const trend = fibTurn ?? (e22?.available && e22.gradeFromWaveEnd !== false ? dirOfMove(e22.trendDirection) : null);
  if (trend && !waveRaise) {
    const why = fibTurn ? "Engine 22 next wave at the fib + zone band (rules 13/17)" : "Engine 22 trend (rule 17)";
    if (trend === s.held) { grade = step(grade, +1); notes.push(`${why} agrees, grade raised`); }
    else { grade = step(grade, -1); notes.push(`${why} disagrees, grade lowered`); }
  }
  const conflicts = [];
  if (location?.engine26WatchSide === OPP[s.held]) conflicts.push("ENGINE26_WATCH_SIDE_OPPOSITE");
  if (engine18?.available && engine18.defendedAgainst?.[s.held]) conflicts.push("ENGINE18_SWEEP_STATE_AGAINST");
  if (conflicts.length && config.decision.conflictAction === "LOWER_GRADE") { grade = step(grade, -1); notes.push("conflict lowers the grade one step (rule 14)"); }
  if (weakening.length >= config.decision.weakeningGradeMinSigns) { grade = step(grade, -1); notes.push(`weakening (rule 7: ${weakening.join(", ").toLowerCase().replace(/_/g, " ")}), grade lowered`); }
  return { grade, conflicts, notes };
}

// ---- sirens (rule 24) -----------------------------------------------------
// Midline siren filter (R1, Reader study PR #517, research / owner-open): no midline siren when the midline is
// two-sided. R2: two-sided only per the 10m contested state (Part 4); 5m readings never make it two-sided.
// Evidence is in-sample only.
function midlineSirenFilter(zone, visit, dir, tf, now, c, contested = false) {
  return c.sirenSuppressTwoSidedMidline && contested ? "TWO_SIDED_MIDLINE" : null;
}

function watchOf({ zone, visit, e22, g, held, config, now, contested = false, owner = null }) {
  if (!visit?.active || !zone) return { state: "NONE" };
  const c = config.decision;
  let best = null;
  const suppressed = [];
  for (const dir of ["LONG", "SHORT"]) {
    if (held === dir) continue; // a published call is not a siren
    for (const tf of config.evidence.defenseTimeframes) for (const level of ["MIDLINE", "TOP", "BOTTOM"]) {
      const d = zone.defense?.[`${tf}|${level}`];
      if (!d || d.side !== SIDE[dir] || d.count < c.watchMinTests) continue;
      const f = level === "MIDLINE" ? midlineSirenFilter(zone, visit, dir, tf, now, c, contested) : null;
      if (f) { suppressed.push(`${dir}|${tf}|MIDLINE|${f}`); continue; }
      if (!best || d.count > best.count || (d.count === best.count && d.lastTestCloseMs > best.lastTestCloseMs)) best = { dir, tf, level, ...d };
    }
  }
  if (!best) return suppressed.length ? { state: "NONE", suppressed } : { state: "NONE" };
  const wave = waveEndAtZone(e22, g, best.dir, now, config, visit?.bufferSide);
  // Case 001 / P1: WATCH at 2, SIREN at 3+; a wearing-out defense (rule 3 quality) stays a WATCH.
  const confidence = best.quality?.confidence ?? null;
  const strength = best.count >= c.sirenMinTests && (confidence === null || confidence >= config.zoneState.defenseMinConfidence) ? "SIREN" : "WATCH";
  const levelPrice = best.level === "MIDLINE" ? g.midline : best.level === "TOP" ? g.high : g.low;
  const memory = [memoryLine(zone, best.level, best.dir === "LONG" ? "BUYERS" : "SELLERS", best.tf)];
  if (wave) memory.push(`Engine 22 wave ${e22.waveEnd.wave ?? ""} end at ${e22.waveEnd.price}`);
  // R4 rule 6: the far-edge defense while the other side holds the midline is that side's TARGET, not a signal.
  const ownerSide = best.dir === "SHORT" && best.level === "TOP" ? owner?.LONG : best.dir === "LONG" && best.level === "BOTTOM" ? owner?.SHORT : null;
  if (ownerSide) memory.push(`${best.dir === "SHORT" ? "buyers" : "sellers"} hold the midline: this edge is their target, not ${best.dir} evidence (R4 rule 6)`);
  return {
    state: `${best.dir}_FORMING`, strength, side: best.dir, level: best.level, levelPrice, timeframe: best.tf, tests: best.count,
    defenseConfidence: confidence, defenseState: best.quality?.state ?? null, ...(suppressed.length ? { suppressed } : {}),
    ...(ownerSide ? { targetOfMidlineOwner: ownerSide.side ?? (best.dir === "SHORT" ? "BUYERS" : "SELLERS"), notEvidence: true } : {}),
    memory: memory.filter(Boolean).join("; "),
    text: `${best.dir} forming at ${levelPrice}: ${memory.filter(Boolean).join("; ")}`,
    notACall: true,
  };
}

function freshState(visitId) {
  return { schema: SCHEMA, visitId, held: null, path: null, subtype: null, level: null, tf: null, anchor: null, fastFlip: false,
    establishedAtMs: null, establishedBarCloseMs: null, establishedPrice: null, lastSupportCloseMs: null, heldCycles: 0,
    callCandidateId: null, callEvidenceCloseMs: null, callEvidenceTf: null,
    pending: null, cancelledAtBarCloseMs: null, cancelledDir: null, cancelReason: null, exitAtMs: null, reentryAtMs: null, lastHeldView: null, lastBarCloseMs: null, calls: 0, evidenceIds: [], weakening: [] };
}

// R4: the held 10m midline break (rule 1) is the background call: any other qualified path of the same direction
// tags the signal first (the reaction that is happening now), the break tags it only when it stands alone.
const BACKGROUND = new Set(["MIDLINE_10M_BREAK_HELD"]);
const pick = (list, prec) => [...list].sort((a, b) => (BACKGROUND.has(a.subtype) ? 1 : 0) - (BACKGROUND.has(b.subtype) ? 1 : 0) ||
  prec.indexOf(a.path) - prec.indexOf(b.path) || b.latestEvidenceCloseMs - a.latestEvidenceCloseMs)[0];

export function decide({
  prior = null, visit = null, location = null, zone = null, evidence = null, engine22 = null, engine18 = null,
  bars5m = [], bars1m = [], bars10m = [], price = null, now = null, config = ENGINE3_V7_CONFIG,
} = {}) {
  const c = config.decision;
  const g = location?.zone ?? null;
  const codes = [];
  if (!visit?.active && location?.alarm === "UNKNOWN") {
    return finish(freshState(null), { direction: "WAIT", part: "Location", why: "no as-of price available (health warning), location unknown", codes: ["NO_AS_OF_PRICE"] });
  }
  if (!visit?.active) {
    return finish(freshState(null), { direction: "WAIT", part: "Location", why: location?.alarm === "NONE" || !location?.alarm
      ? `no Engine 26 alarm${g ? ` (price ${location?.price ?? "?"} outside zone ${g.low}-${g.high} and its near-zone buffer (15%, min 2 pts))` : " (no zone)"}`
      : "no active visit", codes: ["NO_ACTIVE_VISIT"] });
  }
  let s = prior?.schema === SCHEMA && prior.visitId === visit.visitId ? structuredClone(prior) : freshState(visit.visitId);
  if (prior?.visitId && prior.visitId !== visit.visitId) codes.push("NEW_VISIT_STARTS_NEUTRAL");
  const latest = visit.newBarCloseMs;
  const newBar = latest !== null && (s.lastBarCloseMs === null || latest > s.lastBarCloseMs);
  const ctx = { g, position: location?.position, e22: engine22, location, engine18, config, zone, visit, now, evidence, bars10m, weakening: [] };

  // No as-of price: location is unknown, not "outside". No decision, no cycle
  // counted, nothing cleared; the orchestrator raises a health warning.
  if (location?.price === null || location?.price === undefined) {
    return finish(s, { direction: "WAIT", part: "Location", why: "no as-of price available (health warning), no decision this cycle", codes: [...codes, "NO_AS_OF_PRICE"] }, ctx);
  }
  if (visit.firstBarBack) {
    if (newBar) s.lastBarCloseMs = latest;
    return finish(s, { direction: "WAIT", part: "Visit", why: "first completed bar back in the zone, no direction yet (rule 3)", codes: [...codes, "FIRST_BAR_BACK"] }, ctx);
  }
  // Rule 2 (Sentinel N1): leaving the zone and band clears the call even while the
  // visit lives on (Engine 26 still alarms on a completed 10m wick). Coming back into
  // the band is treated like a new visit for calls: rule 3 patience and evidence newer
  // than the exit. Zone memory is kept (it lives in Part 3).
  // R2: a poke past the band not yet confirmed by completed 1m closes: no call is published outside the zone +
  // band (rule 2), but the visit and its state are kept (nothing cleared, no cycle counted).
  if (location?.priceInZoneOrBand === false && visit.outsideUnconfirmed) {
    return finish(s, { direction: "WAIT", part: "Location", heldView: s.held ?? null, why: `price just outside the zone and its near-zone buffer (15%, min 2 pts) (not confirmed by completed 1m closes yet), no call (rule 2)${s.held ? `; the ${s.held} call is kept` : ""}`, codes: [...codes, "OUTSIDE_BAND_UNCONFIRMED"] }, ctx);
  }
  if (location?.priceInZoneOrBand === false) {
    const was = s.held;
    if (was) {
      Object.assign(s, { held: null, path: null, subtype: null, level: null, tf: null, anchor: null, fastFlip: false, heldCycles: 0,
        establishedAtMs: null, establishedBarCloseMs: null, establishedPrice: null, cancelledAtBarCloseMs: latest ?? s.lastBarCloseMs, cancelledDir: was,
        cancelReason: "LEFT_ZONE_AND_BAND_RULE2", lastHeldView: was });
      codes.push("CALL_CLEARED_LEFT_ZONE_AND_BAND_RULE2");
    }
    s.pending = null; s.exitAtMs = now; s.reentryAtMs = null;
    if (newBar) s.lastBarCloseMs = latest;
    return finish(s, { direction: "WAIT", part: "Location", heldView: s.lastHeldView ?? null,
      why: `price outside the zone and its near-zone buffer (15%, min 2 pts) now, no call (rule 2)${s.lastHeldView ? `; the ${s.lastHeldView} call is cleared, re-entry needs fresh evidence` : ""}`, codes }, ctx);
  }
  if (Number.isFinite(s.exitAtMs) && !Number.isFinite(s.reentryAtMs)) { s.reentryAtMs = Math.floor(now / 60000) * 60000; codes.push("BACK_IN_BAND_SAME_VISIT"); }
  if (Number.isFinite(s.reentryAtMs) && !s.held) {
    const barsBack = latest !== null ? Math.floor((latest - s.reentryAtMs) / 60000) : 0;
    if (barsBack < config.visit.minCompleted1mBarsBeforeDirection) {
      if (newBar) s.lastBarCloseMs = latest;
      return finish(s, { direction: "WAIT", part: "Visit", why: "first completed bar back in the band, no direction yet (rule 3)", codes: [...codes, "FIRST_BAR_BACK_IN_BAND"] }, ctx);
    }
  }
  if (!newBar) {
    codes.push("NO_NEW_COMPLETED_BAR_NO_CHANGE");
    return finish(s, { direction: s.held ?? "NEUTRAL", part: "Decision", why: s.held ? `${s.held} held, no new completed bar` : "no new completed bar", codes, unchanged: true }, ctx);
  }

  const cands = evidence?.candidates ?? { LONG: [], SHORT: [] };
  // After a cancel, the cancelled direction needs evidence newer than the cancel;
  // the opposite direction may use any fresh evidence (it still holds 2 cycles).
  // R3 rule 1: after the first midline rejection cancelled a call, that direction needs the midline WON first (a
  // 10m close beyond the band that the next 10m bar holds); until then the defenders own it (R2 memory decides).
  const wonSince = (dir, since) => {
    const hb = config.zoneState.midlineHoldBandPts, mid = g?.midline;
    const tens = bars10m.filter((b) => b.closeTimeMs > since && b.closeTimeMs <= now);
    const by = (b) => (dir === "LONG" ? b.close > mid + hb : b.close < mid - hb);
    return tens.some((b, i) => by(b) && tens[i + 1] && by(tens[i + 1]));
  };
  const rejLocked = (x) => s.midlineRejectedDir === x.direction && !wonSince(x.direction, s.midlineRejectedAtMs);
  // Sentinel #549 F2: a held 10m break whose call was cancelled never calls again (only a NEW held break can).
  const usedBreak = (x) => x.subtype === "MIDLINE_10M_BREAK_HELD" && (s.cancelledBreaks ?? []).includes(x.heldBreak?.confirmCloseMs);
  const fresh = (x) => !rejLocked(x) && !usedBreak(x) && (s.cancelledAtBarCloseMs === null || x.direction !== s.cancelledDir || x.latestEvidenceCloseMs > s.cancelledAtBarCloseMs) &&
    (!Number.isFinite(s.exitAtMs) || x.latestEvidenceCloseMs > s.exitAtMs) &&
    now - x.latestEvidenceCloseMs <= c.staleAfterMs;
  let part = "Decision", why = null, cancelledNow = false;

  if (s.held) {
    const D = s.held, mid = g.midline, est = s.establishedBarCloseMs;
    const cancels = [];
    // R4 rule 2 (owner §10.1): while a held 10m midline break on the call's side STANDS, the midline decides on 10m
    // closes only: a completed 10m close back across the midline band cancels the call; the 5m-close checks (rule
    // 20a close back across, reaction anchor / fib floor, R3 untested-midline rejection) and the 1m box check are not
    // used. Genuine opposing control (rule 7) and rule 19 still cancel (Builder interpretation, see README R4).
    const hbD = evidence?.midline?.heldBreak?.[D] ?? null;
    const tenOnly = config.r4.heldBreakTenMinuteCancelOnly && hbD?.standing === true;
    if (config.r4.heldBreakTenMinuteCancelOnly && hbD && !hbD.standing && hbD.endedAtMs > est && hbD.endedAtMs <= now) cancels.push("MIDLINE_10M_CLOSE_BACK_ACROSS_R4");
    if (tenOnly) codes.push("HELD_10M_BREAK_STANDS_10M_CANCEL_ONLY_R4");
    // R4 rule 4: a call in the fib-siren turn direction (siren SIREN now or earlier this visit) is not cancelled by
    // its reaction anchor (nor by a 5m control read alone, below); a completed 5m close beyond the band floor (LONG) /
    // ceiling (SHORT) cancels it.
    // Sentinel #549 F3: only a call made while price was in the band or on its approach side (`sirenAtCall`, frozen at
    // the call) gets the guard; Engine 22 killing the count removes it (normal anchor cancel returns).
    if (evidence?.fibSirenCleared === "ENGINE22_COUNT_KILLED") s.sirenAtCall = null;
    const sr = s.sirenAtCall ?? null;
    const sirenGuard = config.r4.fibSirenAnchorGuard && sr?.turn === D && Number.isFinite(sr.low) && Number.isFinite(sr.high);
    const floor = sirenGuard ? (D === "LONG" ? sr.low - config.r4.fibBandFloorTolPts : sr.high + config.r4.fibBandFloorTolPts) : null;
    if (!tenOnly) {
      // Rule 20a: completed close back across the midline against the call.
      let tradeSeen = D === "LONG" ? s.establishedPrice >= mid : s.establishedPrice <= mid;
      for (const b of bars5m) {
        if (b.closeTimeMs <= est || b.closeTimeMs > now) continue;
        // R2 hold band: a close within the band (or AT the midline) is a hold, never a close back across.
        const hb = config.zoneState.midlineHoldBandPts;
        const onTrade = D === "LONG" ? b.close > mid : b.close < mid;
        const against = D === "LONG" ? b.close < mid - hb : b.close > mid + hb;
        if (onTrade) tradeSeen = true;
        else if (against && tradeSeen) { cancels.push("CLOSE_BACK_ACROSS_MIDLINE_RULE20"); break; }
      }
      // Rule 20 (interpretation, see README): a completed 5m close beyond the
      // call's reaction anchor (the pivot extreme) means the reaction failed.
      if (sirenGuard) {
        if (bars5m.some((b) => b.closeTimeMs > est && b.closeTimeMs <= now && (D === "LONG" ? b.close < floor : b.close > floor))) cancels.push("FIB_BAND_FLOOR_BROKEN_RULE20_R4");
        else if (Number.isFinite(s.anchor) && bars5m.some((b) => b.closeTimeMs > est && b.closeTimeMs <= now && (D === "LONG" ? b.close < s.anchor : b.close > s.anchor))) codes.push("ANCHOR_BREAK_INSIDE_FIB_SIREN_BAND_KEPT_R4");
      } else if (Number.isFinite(s.anchor) && bars5m.some((b) => b.closeTimeMs > est && b.closeTimeMs <= now && (D === "LONG" ? b.close < s.anchor : b.close > s.anchor))) cancels.push("REACTION_ANCHOR_BROKEN_RULE20");
      // Failed balance breakout (Sentinel #519 re-review 3): a call made on a breakout from a tight box is
      // invalidated by a completed 1m close back into the box.
      const bx = s.breakoutBox;
      if (bx && bars1m.some((b) => b.closeTimeMs > est && b.closeTimeMs <= now && (D === "LONG" ? b.close <= bx.boxHigh : b.close >= bx.boxLow))) cancels.push("FAILED_BREAKOUT_BACK_IN_BOX_RULE7");
      // R3 rule 1 (owner): a call made while price pushed toward a midline nobody had tested this visit drops to
      // NEUTRAL on the FIRST completed-bar rejection there (a 5m / 10m midline test defended by the other side),
      // unless a 10m close beyond the midline band held first (the next 10m bar also beyond): then it is kept.
      // Sentinel #536 finding 3: when both first appear in the same cycle, the EARLIER bar wins (by bar close
      // time, not check order). The hold counts from the close of the 10m bar that confirms it; a tie = rejection.
      if (s.untestedMidline) {
        const hb = config.zoneState.midlineHoldBandPts;
        const beyond = (b) => (D === "LONG" ? b.close > mid + hb : b.close < mid - hb);
        const tens = (ctx.bars10m ?? []).filter((b) => b.closeTimeMs > est && b.closeTimeMs <= now);
        const heldIdx = tens.findIndex((b, i) => beyond(b) && tens[i + 1] && beyond(tens[i + 1]));
        const heldAtMs = heldIdx >= 0 ? tens[heldIdx + 1].closeTimeMs : Infinity;
        const rejAtMs = Math.min(Infinity, ...(zone?.tests ?? []).filter((t) => t.level === "MIDLINE" && t.defended && t.winner === SIDE[OPP[D]] && t.barCloseMs > est && t.barCloseMs <= now).map((t) => t.barCloseMs));
        if (rejAtMs <= heldAtMs && Number.isFinite(rejAtMs)) cancels.push("FIRST_MIDLINE_REJECTION_R3");
        else if (Number.isFinite(heldAtMs)) s.untestedMidline = false;
      }
    }
    // R4 rule 5 failed reclaim (Sentinel #549): after the reclaim GO a completed 5m close back inside the zone ends it.
    if (config.r4.fibReclaimFailOnCloseInside && Number.isFinite(s.reclaimCloseMs) && bars5m.some((b) => b.closeTimeMs > s.reclaimCloseMs && b.closeTimeMs <= now && (D === "LONG" ? b.close < g.high : b.close > g.low))) cancels.push("FIB_BAND_RECLAIM_FAILED_R4");
    const r19 = evidence?.rule19?.[OPP[D]];
    if (r19 && r19.rejectionCloseMs > est) cancels.push("FAST_APPROACH_MIDLINE_REJECTION_RULE19");
    // Opposite evidence cancels only when it is genuine opposing control: a path C reaction (completed
    // defense / response bar / rule 19 hold = renewed control) or the observed 5m control on the other side.
    // A path A/B opposite read without that is mixed evidence = weakening, not a cancel.
    const opp = (cands[OPP[D]] ?? []).filter((x) => x.latestEvidenceCloseMs > est && fresh(x));
    const oppNew = opp.length > 0;
    const oc = evidence?.observedControl;
    // An opposite defense of a zone EDGE (resistance / support on the way to target) is weakening unless the
    // observed 5m control has also flipped (Sentinel #519 finding 6). Midline / rule 19 reactions are renewed control.
    // R4 rule 4: inside a fib siren band in the call's turn direction only the band floor (or a path C reaction)
    // ends the call: a 5m control read from the poke itself is not opposing control there.
    const flipped = oc?.side === SIDE[OPP[D]] && oc.tf === "5m" && !sirenGuard;
    // R4 rule 5: a fib-band reclaim of the edge is the owner's GO (renewed control), not an edge defense on the way.
    const midlineReaction = (x) => x.path === "C" && ((!["TOP", "BOTTOM"].includes(x.level) && !["EDGE_HOLD"].includes(x.subtype)) || x.subtype === "FIB_BAND_RECLAIM");
    if (oppNew && (opp.some(midlineReaction) || flipped)) cancels.push("GENUINE_OPPOSING_CONTROL_RULE7");
    ctx.oppositeWithoutControl = oppNew && !cancels.includes("GENUINE_OPPOSING_CONTROL_RULE7");
    if (cancels.length) {
      why = cancels[0] === "FIRST_MIDLINE_REJECTION_R3" ? `${D} cancelled: first completed-bar rejection at an untested midline (R3 rule 1)`
        : cancels[0] === "MIDLINE_10M_CLOSE_BACK_ACROSS_R4" ? `${D} cancelled: completed 10m close back across the midline band after the held 10m break (R4 rule 2)`
        : cancels[0] === "FIB_BAND_RECLAIM_FAILED_R4" ? `${D} cancelled: completed 5m close back inside the zone after the fib-band reclaim (R4 rule 5)`
        : cancels[0] === "FIB_BAND_FLOOR_BROKEN_RULE20_R4" ? `${D} cancelled: completed 5m close beyond the fib siren band ${D === "LONG" ? "floor" : "ceiling"} (R4 rule 4)`
        : `${D} cancelled: ${cancels[0].replace(/_RULE(\d+)$/, " (rule $1)").replace(/_/g, " ").toLowerCase()}`;
      Object.assign(s, { held: null, path: null, subtype: null, level: null, tf: null, anchor: null, fastFlip: false, heldCycles: 0, pending: null,
        establishedAtMs: null, establishedBarCloseMs: null, establishedPrice: null, cancelledAtBarCloseMs: latest, cancelledDir: D, cancelReason: cancels[0], evidenceIds: [], weakening: [], breakoutBox: null });
      if (cancels[0] === "FIRST_MIDLINE_REJECTION_R3") Object.assign(s, { midlineRejectedDir: D, midlineRejectedAtMs: latest });
      if (hbD) s.cancelledBreaks = [...(s.cancelledBreaks ?? []), hbD.confirmCloseMs].slice(-20);
      Object.assign(s, { reclaimCloseMs: null, sirenAtCall: null });
      codes.push("DIRECTION_CANCELLED_TO_NEUTRAL", ...cancels);
      cancelledNow = true;
    } else {
      const same = (cands[D] ?? []).filter(fresh);
      if (same.length) {
        const best = pick(same, c.pathPrecedence);
        s.lastSupportCloseMs = Math.max(s.lastSupportCloseMs ?? -Infinity, ...same.map((x) => x.latestEvidenceCloseMs));
        if (best.subtype === "FIB_BAND_RECLAIM" && best.subtype !== s.subtype) s.reclaimCloseMs = best.latestEvidenceCloseMs;
        if (best.path !== s.path || best.subtype !== s.subtype) { Object.assign(s, { breakoutBox: s.breakoutBox ?? best.breakoutBox ?? null, path: best.path, subtype: best.subtype, level: best.level, tf: best.tf, mode: best.mode ?? null, confirmedBy: best.confirmedBy ?? null, midlineTouch: best.midlineTouch ?? null, midlineDistancePctOfWidth: best.midlineDistancePctOfWidth ?? null }); codes.push("PATH_RETAGGED_SAME_SIGNAL"); }
        addIds(s, same);
      } else codes.push("HELD_NO_NEW_SUPPORT");
      s.heldCycles += 1;
      ctx.weakening = weakeningOf(s, { bars5m, evidence, zone, now, config, oppositeWithoutControl: ctx.oppositeWithoutControl });
      if (ctx.weakening.length) codes.push("WEAKENING_NOT_INVALIDATION_RULE7");
      s.weakening = ctx.weakening;
      why = `${D} held${ctx.weakening.length ? ` (weakening: ${ctx.weakening.join(", ").toLowerCase().replace(/_/g, " ")})` : ""}`;
    }
  } else {
    const longs = (cands.LONG ?? []).filter(fresh), shorts = (cands.SHORT ?? []).filter(fresh);
    const flip = [...longs, ...shorts].find((x) => x.fastFlip);
    if (flip) {
      s.evidenceIds = []; addIds(s, [flip]);
      establish(s, flip, flip.direction, latest, now, price, 1, location); // honest count; fastFlip=true is published
      r4AtCall(s, flip, evidence, price, config);
      codes.push("FAST_FLIP_RULE19");
      why = `${flip.direction} on the bar holding after a fast approach + midline rejection (rule 19)`;
    } else if (longs.length && shorts.length) {
      s.pending = null; codes.push("CONFLICTING_EVIDENCE_NEUTRAL"); part = "Evidence"; why = "LONG and SHORT evidence at the same time, NEUTRAL";
    } else if (longs.length || shorts.length) {
      const d = longs.length ? "LONG" : "SHORT";
      const best = pick(longs.length ? longs : shorts, c.pathPrecedence);
      // R2 rule 12: a candidate raised with price on its side of the midline (beyond the hold band) has not held
      // if price is beyond the band on the OTHER side when it would be confirmed: the hold restarts (no call).
      const hb = config.zoneState.midlineHoldBandPts, mid = g.midline;
      const sideOf = (p) => (!Number.isFinite(p) ? 0 : p > mid + hb ? 1 : p < mid - hb ? -1 : 0);
      const want = d === "LONG" ? 1 : -1;
      // R4 rule 2: while a held 10m break on this side stands, a price poke back over the midline does not restart it.
      const tenOnlyPending = config.r4.heldBreakTenMinuteCancelOnly && evidence?.midline?.heldBreak?.[d]?.standing === true;
      const crossedBack = !tenOnlyPending && s.pending?.dir === d && s.pending.midSide === want && sideOf(price) === -want;
      s.pending = s.pending?.dir === d && !crossedBack ? { ...s.pending, cycles: s.pending.cycles + 1 } : { dir: d, cycles: 1, midSide: sideOf(price) };
      if (crossedBack) codes.push("CANDIDATE_CROSSED_MIDLINE_DURING_HOLD_RULE12");
      if (s.pending.cycles === 1) s.evidenceIds = [];
      addIds(s, longs.length ? longs : shorts);
      if (s.pending.cycles >= c.holdCycles) {
        establish(s, best, d, latest, now, price, s.pending.cycles, location);
        r4AtCall(s, best, evidence, price, config);
        // R3 rule 1: made while nobody has tested the midline this visit (completed bars); it is not won until a
        // 10m close beyond the band holds (checked in the cancel block).
        s.untestedMidline = !(zone?.tests ?? []).some((t) => t.level === "MIDLINE" && t.defended && t.barStartMs >= (visit?.startedAtMs ?? Infinity) && t.barCloseMs <= now);
        codes.push("DIRECTION_ESTABLISHED", `PATH_${best.path}_${best.subtype}`);
        why = `${d} held ${c.holdCycles} cycles`;
      } else {
        codes.push("CANDIDATE_PENDING_HOLD_RULE12");
        why = `${d} candidate (path ${best.path} ${best.subtype.toLowerCase().replace(/_/g, " ")}) must hold ${c.holdCycles} cycles (rule 12)`;
      }
    } else {
      s.pending = null;
      const bl = evidence?.blocks ?? {};
      if (evidence?.chop?.chop) { part = "Evidence"; why = `chop, NEUTRAL (rule 10: ${evidence.chop.why.toLowerCase().replace(/_/g, " ")})`; codes.push("CHOP_NEUTRAL"); }
      else if ((bl.LONG?.fastArrival && !bl.LONG?.controlDeveloped) || (bl.SHORT?.fastArrival && !bl.SHORT?.controlDeveloped)) {
        // R2: name the side whose arrival fired (it blocks only calls in the arrival direction).
        const up = bl.LONG?.fastArrival && !bl.LONG?.controlDeveloped;
        part = "Evidence"; why = `fast impulse ${up ? "up" : "down"} into the zone is not a reason to call ${up ? "LONG" : "SHORT"} with it (rule 21); no other qualified path yet`; codes.push(up ? "FAST_ARRIVAL_UP_NO_LONG" : "FAST_ARRIVAL_DOWN_NO_SHORT");
      }
      else { part = "Evidence"; why = "no qualified path A/B/C yet"; codes.push("NO_QUALIFIED_CANDIDATE"); }
    }
  }
  s.lastBarCloseMs = latest;
  const direction = s.held ?? "NEUTRAL";
  return finish(s, { direction, part, why, codes }, ctx);
}

// R4 state frozen at the call (Sentinel #549): the fib siren band when price was in it or on its approach side
// (rule 4 guard scope) and the reclaim bar of a rule 5 call (failed-reclaim check).
function r4AtCall(s, best, evidence, price, config) {
  const sr = evidence?.fibSirenLatch, t = config.r4.fibBandFloorTolPts, d = s.held;
  const inScope = sr && sr.turn === d && Number.isFinite(price) && (d === "LONG" ? price >= sr.low - t : price <= sr.high + t);
  s.sirenAtCall = inScope ? { ...sr } : null;
  s.reclaimCloseMs = best.subtype === "FIB_BAND_RECLAIM" ? best.latestEvidenceCloseMs : null;
}

// Distinct evidence (ledger ids) behind the current pending / held direction; never counts a fact twice.
function addIds(s, list) {
  const ids = new Set(s.evidenceIds ?? []);
  for (const c of list) for (const f of c.facts ?? []) if (f.id) ids.add(f.id);
  s.evidenceIds = [...ids].slice(-60);
}

function establish(s, best, d, latest, now, price, cycles, location = null) {
  Object.assign(s, { held: d, path: best.path, subtype: best.subtype, level: best.level, tf: best.tf, anchor: best.anchor, fastFlip: best.fastFlip === true,
    mode: best.mode ?? null, confirmedBy: best.confirmedBy ?? null, untestedMidline: false, midlineTouch: best.midlineTouch ?? null, midlineDistancePctOfWidth: best.midlineDistancePctOfWidth ?? null, breakoutBox: best.breakoutBox ?? null,
    establishedAtMs: now, establishedBarCloseMs: latest, establishedPrice: Number.isFinite(price) ? price : null,
    lastSupportCloseMs: best.latestEvidenceCloseMs, heldCycles: cycles, pending: null, calls: s.calls + 1, weakening: [],
    // Call identity (frozen at the call): the Engine 26 candidate it was made under and
    // the evidence (reaction) bar that qualified it. Read by the go-live switch only.
    callCandidateId: location?.candidateId ?? null, callEvidenceCloseMs: best.latestEvidenceCloseMs ?? null, callEvidenceTf: best.tf ?? null });
}

function finish(s, { direction, part, why, codes, unchanged = false, heldView = null }, ctx = null) {
  let grade = null, conflicts = [], notes = [];
  let dir = direction;
  if (s.held && ctx && (dir === "LONG" || dir === "SHORT")) {
    if (unchanged) ctx.weakening = s.weakening ?? []; // same candle: the last read stands, nothing re-counted
    ({ grade, conflicts, notes } = gradeFor(s, ctx));
    if (conflicts.length && ctx.config.decision.conflictAction === "WAIT") { dir = "WAIT"; part = "Decision"; why = `conflict (${conflicts.join(", ")}), WAIT (rule 14)`; }
  }
  const watch = ctx ? watchOf({ zone: ctx.zone, visit: ctx.visit, e22: ctx.e22, g: ctx.g, held: dir === "LONG" || dir === "SHORT" ? dir : null, config: ctx.config, now: ctx.now, contested: ctx.evidence?.midline?.contested === true || ctx.evidence?.midline?.chop5m === true, owner: ctx.evidence?.midline?.owner ?? null }) : { state: "NONE" };
  const isDir = dir === "LONG" || dir === "SHORT";
  const weakening = isDir ? ctx?.weakening ?? [] : [];
  const oc = ctx?.evidence?.observedControl ?? { side: "NONE", tf: null };
  return {
    state: s,
    direction: dir,
    grade: dir === "LONG" || dir === "SHORT" ? grade : null,
    path: dir === "LONG" || dir === "SHORT" ? s.path : null,
    subtype: dir === "LONG" || dir === "SHORT" ? s.subtype : null,
    mode: s.mode ?? null, midlineTouch: s.midlineTouch ?? null, midlineDistancePctOfWidth: s.midlineDistancePctOfWidth ?? null,
    level: s.level,
    heldCycles: dir === "LONG" || dir === "SHORT" ? s.heldCycles : 0,
    pending: s.pending,
    anchor: s.anchor,
    establishedPrice: s.establishedPrice,
    establishedAtMs: s.establishedAtMs,
    callCandidateId: s.callCandidateId ?? null,
    callEvidenceCloseMs: s.callEvidenceCloseMs ?? null,
    callEvidenceTf: s.callEvidenceTf ?? null,
    heldView,
    lastSupportCloseMs: s.lastSupportCloseMs,
    fastFlip: s.fastFlip,
    conflicts, gradeNotes: notes, watch,
    weakening,
    confirmations: (s.held || s.pending) ? (s.evidenceIds ?? []).length : 0,
    observedControl: oc,
    // Rule 7 (R1): what price shows now (observedControl) is published apart from the held view.
    directionalConviction: isDir
      ? { direction: dir, grade, state: weakening.length >= (ctx?.config?.decision?.weakeningHoldEntryMinSigns ?? 2) ? "WEAKENING_HOLD_ENTRY" : weakening.length ? "WEAKENING" : "HOLDING" }
      : { direction: null, state: s.pending ? "PENDING" : "NONE" },
    part, why, reasonCodes: codes, unchanged,
  };
}

export default decide;
