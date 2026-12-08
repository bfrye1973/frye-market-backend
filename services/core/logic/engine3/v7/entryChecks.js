// Engine 3 v7 — Part 6: ENTRY CHECKS (spec §2.6; rules 15, 16, 17, 22, 25).
// Pure, never throws (the orchestrator catches). Entry checks can only STOP an
// entry (entryOk = no); they never create or change a direction.
//
// - Rule 15: no SHORT in the top half / LONG in the bottom half until a completed
//   in-visit 10m close across the midline after the wait (owner-open, 10 min).
//   A rule 19 fast flip skips it (its rejection bar closed across the midline).
// - Rule 16 (§2C): no LONG into the top of a zone from below, no SHORT into the
//   bottom from above; unknown approach near an edge = not eligible.
// - Rule 17: room to target >= 1.5R (target = the next owner zone, when Engine 26
//   gives it; unknown = reported, not blocking). R2: the capitulation check is REMOVED (owner Dec 2: it blocked
//   short 2 because of short 1's own flush). Trend = Engine 22 Submicro, GRADE ONLY
//   (Decision), reported here, never a blocker (R1).
// - Rule 22 (R1): "too late" is trade geometry only: R:R at the current price vs the
//   stop and the target (that is rule 17's room check); with no known target, a run
//   of 1R from where the call was made. The 10m EMA10 distance is NOT an entry check
//   (a big gap during a hard move = strength, the owner's hold rule); EMA10 travel is
//   published as context only.
// - Rule 7 (R1): weakening with 2+ signs holds entry (never cancels the call).
// - Rule 25 (owner entry timing): enter on the 2nd candle in the trade direction
//   counted from the bar that made the extreme (a red high bar counts as the 1st
//   for a short); reported as a field (owner-rule entry). Stop = one tick beyond
//   the round level past the extreme (Case 001: 7,438 -> 7,440.25) is reported as
//   ownerCaseStop, informational and owner-open; it never gates entryOk.
// - R (rules 17, 22, scoring) uses the locked Strategy 1 stop: 0.25% beyond the zone
//   edge. R is scored from the first price at/after the call is published.
// - Rule 17 room MODE (owner Dec 7 2026, arg `roomMode` / config entry.roomCheckMode, default CURRENT):
//   CURRENT = room from the current price (rules 17 / 22 exactly as before); MIDLINE = reward this zone's midline ->
//   the next zone's midline (same next zone), risk this zone's midline -> the same Strategy 1 stop; OFF = rule 17
//   never blocks ("trading zone to zone"). Both R values are recorded in every mode (room.roomR,
//   room.midlineToMidline). MIDLINE / OFF: rule 22 blocks a chase on its own: a run of tooLateR from the call price
//   vs the stop (the same measure as the no-target case).
// Also: price outside the zone and band, held < 2 cycles, stale setup, Engine 18
// DEFENSE_FAILING (if Engine 18 is ever wired).

import { tradeZoneGeometry, priceInBand, inEntryBuffer, entryBufferBand } from "./readBand.js";
import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { zoneBufferText } from "./zoneBuffer.js";
import { ema10Travel } from "./structure.js";

const round = (x) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null);

export function ema(values, period) {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let e = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return round(e);
}

export function entryTiming({ dir, bars10m = [], bars1m = [], visit = null, now = null, config = ENGINE3_V7_CONFIG }) {
  if (!visit?.active || (dir !== "LONG" && dir !== "SHORT")) return { status: "NONE" };
  const tick = config.tick, e = config.entry;
  const bars = bars10m.filter((b) => b.closeTimeMs > visit.startedAtMs && b.closeTimeMs <= now);
  if (!bars.length) return { status: "NO_COMPLETED_10M_BAR_IN_VISIT", timeframe: e.entryTimingTimeframe };
  const S = dir === "SHORT";
  let x = 0;
  bars.forEach((b, i) => { if (S ? b.high >= bars[x].high : b.low <= bars[x].low) x = i; });
  const ext = bars[x];
  const isTrade = (b) => (S ? b.close < b.open : b.close > b.open);
  let count = isTrade(ext) ? 1 : 0, first = count ? ext : null, second = null;
  for (const b of bars.slice(x + 1)) {
    if (!isTrade(b)) continue;
    count += 1;
    if (count === 1) first = b;
    if (count === 2) { second = b; break; }
  }
  const extreme = S ? ext.high : ext.low;
  // Informational only (OWNER_OPEN): the Case 001 owner stop, one tick beyond the
  // round level past the extreme (7,438 -> 7,440.25). Never used for entryOk.
  const r = e.ownerCaseStopRoundToPts;
  const ownerCaseStop = S ? Math.ceil((extreme + tick) / r) * r + e.ownerCaseStopTicksBeyond * tick : Math.floor((extreme - tick) / r) * r - e.ownerCaseStopTicksBeyond * tick;
  let entryBarStartMs = null, entryPrice = null, status;
  if (second) { status = "SECOND_CANDLE_CONFIRMED"; entryBarStartMs = second.startMs; entryPrice = second.open; }
  else if (count === 1) {
    status = "SECOND_CANDLE_FORMING";
    entryBarStartMs = bars.at(-1).closeTimeMs;
    const firstMinute = bars1m.find((b) => b.startMs >= entryBarStartMs && b.closeTimeMs <= now);
    entryPrice = firstMinute ? firstMinute.open : bars.at(-1).close;
  } else status = "WAITING_FOR_FIRST_CANDLE";
  return {
    status, timeframe: e.entryTimingTimeframe,
    extremeBarStart: new Date(ext.startMs).toISOString(), extreme,
    firstCandleStart: first ? new Date(first.startMs).toISOString() : null,
    entryBarStart: entryBarStartMs !== null ? new Date(entryBarStartMs).toISOString() : null,
    entryBarStartMs, entryPrice: round(entryPrice),
    ownerCaseStop: round(ownerCaseStop), ownerCaseStopLabel: "OWNER_OPEN_INFORMATIONAL_CASE001",
    ownerRuleEntryOnly: true,
  };
}

// Locked Strategy 1 stop (owner Nov 28, PR #428): 0.25% beyond the entry zone
// edge, rounded outward to the tick, never closer than one tick (same formula as
// Engine 26B buildEngine26BTargetStopGeometry).
export function strategy1Stop(dir, g, config = ENGINE3_V7_CONFIG) {
  if (!g || (dir !== "LONG" && dir !== "SHORT")) return null;
  const tick = config.tick, edge = dir === "LONG" ? g.low : g.high;
  const buffer = Math.max(edge * config.entry.strategy1StopPctBeyondZoneEdge, tick);
  const t = (dir === "LONG" ? edge - buffer : edge + buffer) / tick;
  return Number(((dir === "LONG" ? Math.floor(t + 1e-9) : Math.ceil(t - 1e-9)) * tick).toFixed(2));
}

// R scoring: the first entry available AT OR AFTER the call was published. The
// rule 25 entry bar if it opens at/after the publish time, else the open of the
// next 1m bar. Never a price from before the call. Frozen once known.
export function scoringEntry({ decision, timing, bars1m, now, prior = null }) {
  const pub = decision?.establishedAtMs;
  if (!Number.isFinite(pub)) return null;
  if (prior && prior.publishedAtMs === pub && prior.entryPrice !== null) return prior;
  let entry = null;
  if (Number.isFinite(timing?.entryBarStartMs) && timing.entryBarStartMs >= pub) {
    const first = bars1m.find((b) => b.startMs >= timing.entryBarStartMs && b.closeTimeMs <= now);
    if (first) entry = { entryPrice: first.open, entryAtMs: first.startMs, source: "RULE25_ENTRY_BAR_AFTER_CALL" };
  }
  if (!entry) {
    const next = bars1m.find((b) => b.startMs >= pub && b.closeTimeMs <= now);
    if (next) entry = { entryPrice: next.open, entryAtMs: next.startMs, source: "NEXT_1M_OPEN_AFTER_CALL" };
  }
  return { publishedAtMs: pub, entryPrice: entry?.entryPrice ?? null, entryAtMs: entry?.entryAtMs ?? null, source: entry?.source ?? "PENDING_NEXT_BAR" };
}

/** Rule 17 room check mode (owner Dec 7 2026): CURRENT | MIDLINE | OFF; anything else = CURRENT (today's rule). */
export const ROOM_CHECK_MODES = Object.freeze(["CURRENT", "MIDLINE", "OFF"]);
export function normalizeRoomCheckMode(v) {
  const m = String(v ?? "").trim().toUpperCase();
  return ROOM_CHECK_MODES.includes(m) ? m : "CURRENT";
}

export function checkEntry({
  decision = null, visit = null, location = null, zone = null, engine18 = null, engine22 = null,
  bars1m = [], bars5m = [], bars10m = [], price = null, now = null, priorScoring = null, midline = null, midlineDefense = undefined, config = ENGINE3_V7_CONFIG,
  roomMode = undefined,
} = {}) {
  const e = config.entry, g = location?.zone ?? null;
  const D = decision?.direction;
  const blockers = [];
  const block = (code, rule, text) => blockers.push({ code, rule, text });
  const timing = entryTiming({ dir: D, bars10m, bars1m, visit, now, config });
  const closes10 = bars10m.filter((b) => b.closeTimeMs <= now).map((b) => b.close);
  const ema10 = ema(closes10, e.ema10Period);
  const tDir = engine22?.available ? engine22.trendDirection ?? null : null;
  const trend = { definition: e.trendDefinition, enforced: false, gradeOnly: true, engine22TrendDirection: tDir,
    agrees: tDir && (D === "LONG" || D === "SHORT") ? (tDir === "UP") === (D === "LONG") : null };
  const travel = ema10Travel({ dir: D, sinceMs: decision?.establishedAtMs ?? null, bars10m, now, period: e.ema10Period, emaOf: ema });
  const ema10Context = { ema10, contextOnly: true, travel };
  if (D !== "LONG" && D !== "SHORT" || !g || !visit?.active) {
    return { entryOk: false, blockers: [{ code: "NO_DIRECTION", rule: null, text: "no LONG/SHORT call" }], timing, room: null, tooLate: null, trend, ema10: ema10Context, stop: null, scoring: null };
  }
  const S = D === "SHORT", mid = g.midline, p = Number.isFinite(price) ? price : null;

  if (p === null) block("NO_PRICE", null, "no as-of price");
  const rb = location?.readBand?.mode === "MIDLINE" ? location.readBand : null;
  // Engine 26 midline zones ON: the reading area (midline ± 30) replaces the buffer. HELD (price stepped out, the last
  // completed 10m bar still in the reading area): the visit and call stay, no new entry (Engine 3 Lead, Dec 7).
  if (rb && visit.readBandHeld && config.location.readBandHeldBlocksEntry) {
    block("HELD_OUTSIDE_READ_BAND_NO_ENTRY", 2, `price outside the reading area ${rb.readBand.low}-${rb.readBand.high}; visit held by the last completed 10m bar: call kept, no new entry`);
  } else if (p !== null && !location.priceInZoneOrBand) {
    block("PRICE_OUTSIDE_ZONE_AND_BAND", 2, rb ? `price outside the reading area ${rb.readBand.low}-${rb.readBand.high} (midline ± 30)` : `price outside the zone and its near-zone buffer (${zoneBufferText(config.location.bandPctOfWidth, config.location.bandMinPoints)}, approach side only)`);
  } else if (rb && p !== null && config.location.readBandWatchOnlyNoEntry && !priceInBand(p, rb.tradeZone)
    && !inEntryBuffer(p, g, visit.approachSide ?? location.approachSide, config)) {
    // Owner + Engine 3 Lead Dec 7 (replay Dec 6-7: every LONG B entry in the reading area above the drawn top lost at
    // 30 and 60 min): the reading area (midline ± 30) is WATCH ONLY. Owner Dec 8 08:47 AZ: the §8 buffer is back for
    // entries: a new entry needs price inside Engine 26's trading zone (midline ± 20, same half-open test) OR within
    // max(20% of the drawn width, 2 pts) outside it on the APPROACH side (never beyond the reading area). Far side and
    // past the buffer: watch only. Visit, call, memory, acceptance counting and Rule B continue there.
    const eb = entryBufferBand(g, visit.approachSide ?? location.approachSide, config);
    const bufTxt = eb?.low != null ? ` or the ${eb.side.toLowerCase()} entry buffer ${eb.low}-${eb.high}` : " (no entry buffer: approach side unknown)";
    block("READ_BAND_WATCH_ONLY_NO_ENTRY", 2, `price in the reading area ${rb.readBand.low}-${rb.readBand.high} but outside the trading zone ${rb.tradeZone.low}-${rb.tradeZone.high} (midline ± 20)${bufTxt}: watch only, no new entry`);
  }
  // Rule 19 fast flip is the one allowed exception (published honestly as heldCycles=1, fastFlip=true).
  // Owner Dec 7 19:56 (Sentinel #680 F3): an entry on an acceptance call needs price inside the drawn zone (low <= price
  // <= high); the approach buffer is not enough. Only acceptance calls (switch ON) carry this subtype.
  if (p !== null && decision.subtype === "MIDLINE_ACCEPTANCE" && config.acceptance?.callNeedsPriceInsideZone !== false && (p < g.low || p > g.high))
    block("ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE", 2, `acceptance call needs price inside the zone ${g.low}-${g.high}`);
  if ((decision.heldCycles ?? 0) < config.decision.holdCycles && !decision.fastFlip) block("HELD_LESS_THAN_2_CYCLES", 12, "call not held 2 cycles yet");

  // R2 rule 10 midline chop: two-way trade at the midline (5m closes crossing beyond the hold band 3+ times in
  // 12 bars) gives no entry; a call held from before keeps its direction (rule 20 decides when it ends).
  // R6 (owner §10 core principle; Sentinel #590), `midlineDefense` given only with R6 on, r6.chopMode:
  //   A (default) = the R2 rule above, unchanged; B = chop is a caution + grade down while the midline is independently
  //   defended; C = after the chop, entry once ONE completed 10m close is beyond the midline hold band in the call's
  //   direction since the last 5m cross against it, with >= 2 independent sources agreeing (grade down). B and C keep
  //   the block on failure proof, when Engine 18 is not read, or when Engine 18 shows the other side holding.
  const cautions = [];
  let gradeStepsDown = 0;
  if (midline?.chop5m) {
    const md = midlineDefense, mode = config.r6.chopMode;
    const base = `two-way trade at the midline (${midline.crosses5m} 5m crosses beyond the hold band)`;
    const stop = md?.failureProof?.length ? `; defense failed: ${md.failureProof[0]}` : md?.against?.length ? `; ${md.against[0]}` : "";
    let ok = null;
    if (md && md.side === D && !md.failureProof.length && !md.against.length && (mode === "B" || mode === "C")) {
      if (mode === "B" && md.defended) ok = `while the midline is defended (${md.by[0]})`;
      if (mode === "C" && md.agreeing.length >= 2) {
        const hb = config.zoneState.midlineHoldBandPts, mid = g.midline, beyondAgainst = (b) => (S ? b.close > mid + hb : b.close < mid - hb);
        const lastCross = bars5m.filter((b) => b.closeTimeMs <= now && b.startMs >= visit.startedAtMs && beyondAgainst(b)).at(-1);
        const conf = lastCross ? bars10m.find((b) => b.closeTimeMs <= now && b.startMs >= lastCross.closeTimeMs && (S ? b.close < mid - hb : b.close > mid + hb)) : null;
        if (conf) ok = `after a completed 10m close beyond the midline band (${new Date(conf.closeTimeMs).toISOString().slice(11, 16)}Z) with ${md.agreeing.length} sources agreeing`;
      }
    }
    if (ok) {
      cautions.push({ code: `MIDLINE_CHOP_CAUTION_MODE_${mode}`, rule: 10, text: `${base} ${ok}: grade lowered` });
      gradeStepsDown = config.r6.chopDefendedGradeSteps;
    } else block("MIDLINE_CHOP_NO_ENTRY", 10, `${base}${md ? stop : ""}`);
  }
  // Rule 15 half-zone.
  if (p !== null && !decision.fastFlip && (S ? p > mid : p < mid)) {
    const tens = bars10m.filter((b) => b.startMs >= visit.startedAtMs && b.closeTimeMs <= now && b.closeTimeMs >= visit.startedAtMs + e.halfZoneWaitMs);
    const last = tens.at(-1);
    const crossed = last && (S ? last.close < mid : last.close > mid);
    if (!crossed) block(S ? "NO_SHORT_TOP_HALF_WITHOUT_10M_CLOSE_BELOW_MIDLINE" : "NO_LONG_BOTTOM_HALF_WITHOUT_10M_CLOSE_ABOVE_MIDLINE", 15,
      `${S ? "top" : "bottom"} half: needs a completed 10m close ${S ? "below" : "above"} the midline after ${e.halfZoneWaitMs / 60000} min in the zone`);
  }
  // Rule 16 §2C.
  // Midline zones ON: on the trading zone (midline ± 20), so it matches the reading view; drawn zone otherwise.
  const tz = rb && config.location.tradeZoneForMidlineBandAndRule16 ? tradeZoneGeometry(g, config.location.midlineBandPctOfWidth) : null;
  const g16 = tz ?? g;
  const far = e.farEdgeNoEntryPctOfWidth * g16.width;
  if (p !== null) {
    if (!S && visit.approachSide !== "ABOVE" && p >= g16.high - far) block("NO_LONG_INTO_TOP_FROM_BELOW", 16, `no LONG into the top of the ${tz ? "trading zone" : "zone"} from below (or unknown approach)`);
    if (S && visit.approachSide !== "BELOW" && p <= g16.low + far) block("NO_SHORT_INTO_BOTTOM_FROM_ABOVE", 16, `no SHORT into the bottom of the ${tz ? "trading zone" : "zone"} from above (or unknown approach)`);
  }
  // Rules 17 / 22 use the locked Strategy 1 stop (0.25% beyond the zone edge).
  const stop = strategy1Stop(D, g, config);
  const risk = p !== null && stop !== null ? Math.abs(p - stop) : null;
  // Rule 17 room: target = the next owner zone (from the #506 alarm) beyond price,
  // its midline (Engine 26B T2/T3) by default, or its near edge (T1). Unknown = not blocking.
  const nz = S ? location.nearestBelow : location.nearestAbove;
  const nzOk = nz && (S ? nz.high < (p ?? -Infinity) : nz.low > (p ?? Infinity));
  const nearEdge = nzOk ? (S ? nz.high : nz.low) : null;
  const nzMid = nzOk ? (nz.low + nz.high) / 2 : null;
  const target = e.roomTarget === "TARGET_ZONE_NEAR_EDGE" ? nearEdge : nzMid;
  const rOf = (t) => (t !== null && risk ? round(Math.abs(t - p) / risk) : null);
  const room = { target, targetRule: e.roomTarget, riskPts: round(risk), roomR: rOf(target), roomRNearEdgeT1: rOf(nearEdge), roomRMidlineT2: rOf(nzMid),
    source: target !== null ? "ENGINE26_NEXT_ZONE" : "UNKNOWN_NOT_BLOCKING" };
  // Rule 17 mode (owner Dec 7): CURRENT | MIDLINE | OFF. Midline R: same next zone and stop, from this zone's midline.
  const mode = normalizeRoomCheckMode(roomMode ?? config.entry.roomCheckMode);
  const useMid = mode === "MIDLINE", current = mode === "CURRENT";
  const midRisk = stop !== null && Number.isFinite(mid) ? Math.abs(mid - stop) : null;
  const midReward = nzMid !== null && Number.isFinite(mid) ? Math.max(0, S ? mid - nzMid : nzMid - mid) : null;
  const midR = midReward !== null && midRisk ? round(midReward / midRisk) : null;
  room.midlineToMidline = { mode, fromMidline: round(mid), toMidline: round(nzMid), rewardPts: round(midReward), riskPts: round(midRisk),
    roomR: midR, wouldBlock: midR !== null && midR < e.minRoomR };
  if (useMid) {
    room.rule17Basis = "MIDLINE_TO_MIDLINE";
    if (midR !== null && midR < e.minRoomR) block("ROOM_TO_TARGET_BELOW_1_5R", 17, `room ${midR}R midline→midline < ${e.minRoomR}R`);
  } else if (mode === "OFF") {
    room.rule17Basis = "OFF_NOT_BLOCKING";
    room.currentWouldBlock = room.roomR !== null && room.roomR < e.minRoomR;
  } else if (room.roomR !== null && room.roomR < e.minRoomR) block("ROOM_TO_TARGET_BELOW_1_5R", 17, `room to target ${room.roomR}R < ${e.minRoomR}R`);
  // Rule 22 too late (geometry only). Target known: R:R now = rule 17 room (one blocker, not two).
  // Target unknown: a run of tooLateR from the call price, measured against the Strategy 1 stop.
  // Mode MIDLINE / OFF: rule 17 no longer looks at the current price, so rule 22 keeps the chase guard itself:
  // a run of tooLateR from the call price vs the stop blocks (target known or not); rrNow = current-price R (reference).
  const ref = decision.establishedPrice;
  const refRisk = Number.isFinite(ref) && stop !== null ? Math.abs(ref - stop) : null;
  const runR = Number.isFinite(ref) && p !== null && refRisk ? round((S ? ref - p : p - ref) / refRisk) : null;
  const tooLate = { runR, rrNow: room.roomR, basis: current && room.roomR !== null ? "RR_NOW_VS_TARGET" : "RUN_FROM_CALL_VS_STOP", late: false };
  if (current && room.roomR !== null) tooLate.late = room.roomR < e.minRoomR;
  else if (runR !== null && runR >= e.tooLateR) {
    tooLate.late = true;
    block("TOO_LATE", 22, room.roomR !== null ? `price ran ${runR}R from the call (room from here ${room.roomR}R)` : `price ran ${runR}R from the call with no known target`);
  }
  if (!current) tooLate.rrNowBelowMinRoomR = room.roomR !== null ? room.roomR < e.minRoomR : null;
  // Rule 7 (R1): weakening holds entry (2+ signs); the call itself stands.
  const weak = Array.isArray(decision.weakening) ? decision.weakening : [];
  if (weak.length >= config.decision.weakeningHoldEntryMinSigns) block("WEAKENING_HOLD_ENTRY", 7, `weakening: ${weak.join(", ").toLowerCase().replace(/_/g, " ")}`);
  if (Number.isFinite(decision.lastSupportCloseMs) && now - decision.lastSupportCloseMs > config.decision.staleAfterMs) block("SETUP_STALE", null, "no new supporting evidence for 30 min");
  if (engine18?.available && engine18.defenseFailing?.[D]) block("ENGINE18_DEFENSE_FAILING", null, "Engine 18 defense failing at this zone");
  const sc = scoringEntry({ decision, timing, bars1m, now, prior: priorScoring });
  const scoring = sc ? { ...sc, stop, riskPts: sc.entryPrice !== null && stop !== null ? round(Math.abs(stop - sc.entryPrice)) : null, stopRule: "STRATEGY1_0_25PCT_BEYOND_ZONE_EDGE" } : null;
  return { entryOk: blockers.length === 0, blockers, timing, room, tooLate, trend, ema10: ema10Context, stop, scoring,
    ...(midlineDefense !== undefined ? { cautions, gradeStepsDown } : {}) };
}

export default checkEntry;
