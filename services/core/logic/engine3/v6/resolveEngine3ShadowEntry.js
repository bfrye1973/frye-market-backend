// Engine 3 SHADOW (Builder B2): entry eligibility, kept SEPARATE from the
// direction. Pure. Every rule is checked on every evaluation; any blocker
// makes entryEligible false. Shadow only: no permission, no execution.
//
// Rules (owner / Lead B2, #446; PENDING_OWNER items are marked in the config):
// - Visit active, Engine 26 authorized, as-of price known.
// - F3: the 15% approach tolerance is touch-only. Entry needs the as-of price
//   inside the real zone lines; the only exceptions are path C RETEST,
//   EDGE_HOLD and REPEATED_DEFENSE within edgeRetestMaxBeyondPctOfWidth of the
//   edge (owner Dec 1 07:47: "eligible within tolerance").
// - Far-edge wick now: blocked. After a far-edge breach: blocked until a
//   direction is (re)established after the breach.
// - Direction must be established in this visit.
// - §7.4 mirror: no SHORT above the midline, no LONG below it, unless path C
//   MIDLINE or RETEST (configurable).
// - §2C (Lead reading): no LONG near the top edge unless the visit came from
//   above; mirror for shorts (exempt only RETEST / EDGE_HOLD, and only while
//   their evidence is current).
// - Zone broken against the direction (completed 5m full-body, not reclaimed).
// - Engine 18 DEFENSE_FAILING early warning on a level at the zone (if wired).
// - Conflicts (Engine 26 watch side, Engine 18 sweep state) only lower the
//   grade (owner Dec 1 07:47); they never block and never make a call STRONG.
// - Stale setup: no new supporting evidence for staleAfterMs.

import { ENGINE3_SHADOW_CONFIG } from "./engine3ShadowConfig.js";
import { aggregateCompleted } from "./buildEngine3ShadowEvidence.js";

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

// Owner directive Dec 1 rule 5: the A++ long needs the midline hold, a
// reaction candle (in the path C response) AND Engine 4 volume on a completed
// bar; without the volume the grade is A (reason published by the builder).
export function gradeFor({ path, subtype, position, volumeConfirmed = true }) {
  if (path === "C" && subtype === "MIDLINE") return volumeConfirmed ? "A++" : "A";
  if (position === "MIDLINE_BAND" || position === "TOP_HALF" || position === "BOTTOM_HALF") return "A";
  if (position === "ABOVE_ZONE" || position === "BELOW_ZONE") return "B";
  return null;
}

const LOWER = { "A++": "A", A: "B", B: "B" };
export const lowerGrade = (g) => (g ? LOWER[g] ?? g : g);

export function resolveEngine3ShadowEntry({
  authorized = false,
  ep = null,
  g = null,
  reducer = null,
  breakState = null,
  engine18 = null,
  engine26WatchSide = "NEUTRAL",
  visit1m = [],
  evaluationTimeMs = null,
  config = ENGINE3_SHADOW_CONFIG,
} = {}) {
  const c = config.entry;
  const blockers = [];
  const D = reducer?.direction === "LONG" || reducer?.direction === "SHORT" ? reducer.direction : "NEUTRAL";
  const price = num(ep?.asOfPrice);
  const now = num(evaluationTimeMs);
  // Sentinel #1: a path C exemption applies only while THIS evaluation still has
  // a fresh candidate of that subtype (reducer.currentSubtypes). A stale tag
  // from an earlier call never unlocks anything.
  const live = (list) => reducer?.path === "C" && list.includes(reducer?.subtype) &&
    Array.isArray(reducer?.currentSubtypes) && reducer.currentSubtypes.includes(reducer.subtype);
  const isRetest = live(c.edgeExceptionSubtypes);
  const farEdgeExempt = live(c.farEdgeExemptPathCSubtypes);

  if (!authorized) blockers.push("ENGINE26_NOT_AUTHORIZED");
  if (!ep?.active) blockers.push(ep?.lastExit ? "PRICE_LEFT_ZONE_EPISODE_ENDED" : "NO_ACTIVE_ZONE_EPISODE");
  if (ep?.active && price === null) blockers.push("AS_OF_PRICE_UNAVAILABLE");
  if (ep?.active && ep.farEdgeBreachNow) blockers.push("PRICE_BEYOND_FAR_EDGE_NOW");
  else if (ep?.active && price !== null && !ep.priceInsideBandNow) blockers.push("PRICE_OUTSIDE_BAND_NOW");

  if (D === "NEUTRAL") blockers.push("NO_SHADOW_DIRECTION");

  if (ep?.active && g && price !== null && !ep.farEdgeBreachNow && c.requireInsideZone && (price < g.low || price > g.high)) {
    const maxBeyond = c.edgeRetestMaxBeyondPctOfWidth * g.width;
    const retestOk = isRetest && ((D === "LONG" && price > g.high && price - g.high <= maxBeyond) ||
      (D === "SHORT" && price < g.low && g.low - price <= maxBeyond));
    if (!retestOk) blockers.push("PRICE_OUTSIDE_ZONE_TOLERANCE_IS_TOUCH_ONLY");
  }

  if (D !== "NEUTRAL" && ep?.active) {
    const est = num(reducer?.establishedAtMs);
    if (est === null || est <= ep.startedAtMs) blockers.push("DIRECTION_NOT_ESTABLISHED_IN_THIS_VISIT");
    if (num(ep.lastFarEdgeBreachAtMs) !== null && (est === null || est <= ep.lastFarEdgeBreachAtMs)) {
      blockers.push("DIRECTION_NOT_REESTABLISHED_AFTER_FAR_EDGE_BREACH");
    }
    if (g && price !== null) {
      const exempt = live(c.halfGateExemptPathCSubtypes);
      if (c.halfGateEnabled && !exempt) {
        if (D === "SHORT" && price > g.midline) blockers.push("NO_SHORT_ABOVE_MIDLINE_TOP_HALF");
        if (D === "LONG" && price < g.midline) blockers.push("NO_LONG_BELOW_MIDLINE_BOTTOM_HALF");
      }
      const farBand = c.farEdgeNoEntryPctOfWidth * g.width;
      if (!farEdgeExempt) {
        // Only a visit that came from above may buy at the top (edge hold); an
        // UNKNOWN approach treats both edges as real lines (mirror for shorts).
        if (D === "LONG" && ep.approachSide !== "ABOVE" && price >= g.high - farBand) blockers.push("NO_LONG_INTO_TOP_OF_ZONE_FROM_BELOW");
        if (D === "SHORT" && ep.approachSide !== "BELOW" && price <= g.low + farBand) blockers.push("NO_SHORT_INTO_BOTTOM_OF_ZONE_FROM_ABOVE");
      }
    }
    const brk = breakState?.active;
    if (brk && ((D === "LONG" && brk.direction === "DOWN") || (D === "SHORT" && brk.direction === "UP"))) {
      blockers.push("ZONE_BROKEN_AGAINST_DIRECTION_5M");
    }
    if (config.engine18.blockOnDefenseFailing && engine18?.available && engine18.defenseFailing?.[D]) {
      blockers.push("ENGINE18_DEFENSE_FAILING_EARLY_WARNING");
    }
    // Owner directive Dec 1 rule 4: SHORT only after time in the zone AND
    // below the midline and holding (completed 1m closes). A top-edge poke is
    // never enough.
    if (c.shortRuleEnabled && D === "SHORT" && g && !live(c.shortRuleExemptPathCSubtypes)) {
      if ((ep.timeInEpisodeMs ?? 0) < c.shortMinTimeInZoneMs) blockers.push("SHORT_NEEDS_MIN_TIME_IN_ZONE_OWNER_OPEN");
      // Owner §7.4 (LOCKED): a completed 10m close below the midline, from a 10m
      // bar that lies entirely inside this visit, and price still at/below it.
      const tf = config.htf.shortMidlineCloseTimeframeMs;
      const tens = aggregateCompleted(visit1m, tf, now, config.htf.minCoverage).filter((b) => b.startMs >= ep.startedAtMs);
      const last10 = tens.at(-1);
      const holding = Boolean(last10) && last10.close < g.midline && price !== null && price <= g.midline;
      if (!holding) blockers.push("SHORT_NEEDS_10M_CLOSE_BELOW_MIDLINE_HOLDING");
    }
    const support = num(reducer?.lastSupportCloseMs) ?? num(reducer?.establishedBarCloseMs);
    if (now !== null && support !== null && now - support > c.staleAfterMs) blockers.push("SETUP_STALE_NO_NEW_SUPPORT");
  }

  // Owner rule 6 as updated Dec 1 07:47: a conflict with Engine 26's watch
  // side or Engine 18's sweep state LOWERS the grade one step; never WAIT.
  const conflicts = [];
  if (D !== "NEUTRAL") {
    const opp = D === "LONG" ? "SHORT" : "LONG";
    if (engine26WatchSide === opp) conflicts.push("ENGINE26_WATCH_SIDE_OPPOSITE");
    if (engine18?.available && engine18.defendedAgainst?.[D]) conflicts.push("ENGINE18_SWEEP_STATE_AGAINST");
  }
  const entryEligible = blockers.length === 0;
  const cleanGrade = D !== "NEUTRAL" ? gradeFor({ path: reducer?.path, subtype: reducer?.subtype, position: ep?.positionNow?.position, volumeConfirmed: reducer?.volumeConfirmed !== false }) : null;
  const grade = conflicts.length && c.conflictLowersGrade ? lowerGrade(cleanGrade) : cleanGrade;
  return { entryEligible, blockers: [...new Set(blockers)], grade, cleanGrade, conflicts };
}

export default resolveEngine3ShadowEntry;
