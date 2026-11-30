// services/core/logic/strategy1/zoneRules/applyZoneRules.js
//
// Publish the Strategy 1 zone rules v1 result on each engine's own contract
// (issue #444). Used only when STRATEGY1_ZONE_RULES_V1 is on.
//
// - Engine 26A: engine26LocationCandidate.strategy1ZoneEntry (wake-up state).
// - Engine 3:   paperScalpReaction is withdrawn (not qualified for Engine 6)
//               until its reaction has held the required cycles inside the
//               zone, and reset/off while price is out of the zone.
// - Engine 4:   engine4AuthorizedReactionParticipation is not confirmed until
//               relative volume >= floor has held the required cycles in the
//               same (non-neutral) direction as Engine 3.
//
// Raw engine values are preserved under strategy1ZoneRules.raw so nothing is
// hidden from Replay / Engine 12.

function uniq(values = []) {
  return [...new Set(values.filter(Boolean))];
}

export function attachZoneEntryToEngine26Candidate(candidate, zoneEntry) {
  if (!candidate || typeof candidate !== "object") return candidate;
  return { ...candidate, strategy1ZoneEntry: zoneEntry || null };
}

// Rule 1: outside the zone Engine 3 is reset and off, before Engine 4 reads it.
export function resetEngine3HandoffOutsideZone(handoff, zoneEntry) {
  if (!handoff || typeof handoff !== "object") return handoff;
  if (zoneEntry?.engineLookingActive === true) return handoff;
  return withdrawEngine3(handoff, {
    reset: true,
    blockers: ["ZONE_RULES_ENGINE3_OFF_OUTSIDE_ZONE"],
    rules: { phase: zoneEntry?.phase ?? null, resetNow: zoneEntry?.resetNow === true },
  });
}

function withdrawEngine3(handoff, { reset = false, blockers = [], rules = {} }) {
  const raw = {
    direction: handoff.direction ?? null,
    engine3Strategy1QualifiedForEngine6: handoff.engine3Strategy1QualifiedForEngine6 ?? null,
    allowed: handoff.allowed ?? null,
    reactionConfirmed: handoff.reactionConfirmed ?? null,
    participationEvaluationEligible: handoff.participationEvaluationEligible ?? null,
    authorizedReactionState: handoff.authorizedReactionState ?? null,
  };
  return {
    ...handoff,
    engine3Strategy1QualifiedForEngine6: false,
    allowed: false,
    ...(reset
      ? {
          reactionConfirmed: false,
          confirmed: false,
          participationEvaluationEligible: false,
        }
      : {}),
    blockers: uniq([...(Array.isArray(handoff.blockers) ? handoff.blockers : []), ...blockers]),
    reasonCodes: uniq([
      ...(Array.isArray(handoff.reasonCodes) ? handoff.reasonCodes : []),
      reset ? "STRATEGY1_ZONE_RULES_ENGINE3_RESET_OUTSIDE_ZONE" : "STRATEGY1_ZONE_RULES_ENGINE3_WITHHELD",
    ]),
    strategy1ZoneRules: {
      ...(handoff.strategy1ZoneRules || {}),
      ...rules,
      enabled: true,
      gated: true,
      reset,
      raw: handoff.strategy1ZoneRules?.raw || raw,
    },
  };
}

export function applyZoneRulesToEngine3Handoff(handoff, holds) {
  if (!handoff || typeof handoff !== "object") return handoff;
  const e3 = holds?.engine3 || null;
  if (e3?.held === true) {
    return {
      ...handoff,
      strategy1ZoneRules: { ...(handoff.strategy1ZoneRules || {}), ...e3, enabled: true, gated: false },
      reasonCodes: uniq([
        ...(Array.isArray(handoff.reasonCodes) ? handoff.reasonCodes : []),
        "STRATEGY1_ZONE_RULES_ENGINE3_HELD_2_CYCLES",
      ]),
    };
  }
  return withdrawEngine3(handoff, {
    reset: handoff.strategy1ZoneRules?.reset === true,
    blockers: e3?.blockers || ["ZONE_RULES_ENGINE3_HOLD_STATE_MISSING"],
    rules: e3 || {},
  });
}

export function applyZoneRulesToEngine4Participation(participation, holds) {
  if (!participation || typeof participation !== "object") return participation;
  const e4 = holds?.engine4 || null;
  if (e4?.held === true) {
    // INDEPENDENT_5M: Engine 4's own held read is the confirmation.
    const promote =
      e4.confirmationMode === "INDEPENDENT_5M" &&
      participation.participationConfirmed !== true;
    return {
      ...participation,
      ...(promote
        ? {
            participationConfirmed: true,
            confirmed: true,
            allowed: true,
            participationState: "PARTICIPATION_CONFIRMED",
            status: "PARTICIPATION_CONFIRMED",
            direction: e4.direction,
            intendedDirection: e4.direction,
            blockers: [],
          }
        : {}),
      strategy1ZoneRules: { ...e4, enabled: true, gated: false, promoted: promote },
      reasonCodes: uniq([
        ...(Array.isArray(participation.reasonCodes) ? participation.reasonCodes : []),
        "STRATEGY1_ZONE_RULES_ENGINE4_HELD_2_CYCLES",
      ]),
    };
  }
  const raw = {
    participationConfirmed: participation.participationConfirmed ?? null,
    confirmed: participation.confirmed ?? null,
    allowed: participation.allowed ?? null,
    participationState: participation.participationState ?? null,
    status: participation.status ?? null,
    direction: participation.direction ?? null,
  };
  return {
    ...participation,
    participationConfirmed: false,
    confirmed: false,
    allowed: false,
    participationState: "PARTICIPATION_WAITING",
    status: "PARTICIPATION_WAITING",
    blockers: uniq([
      ...(Array.isArray(participation.blockers) ? participation.blockers : []),
      ...(e4?.blockers || ["ZONE_RULES_ENGINE4_HOLD_STATE_MISSING"]),
    ]),
    reasonCodes: uniq([
      ...(Array.isArray(participation.reasonCodes) ? participation.reasonCodes : []),
      "STRATEGY1_ZONE_RULES_ENGINE4_WITHHELD",
    ]),
    strategy1ZoneRules: { ...(e4 || {}), enabled: true, gated: true, raw },
  };
}
