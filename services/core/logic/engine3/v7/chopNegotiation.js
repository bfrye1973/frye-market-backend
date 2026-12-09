// Engine 3 v7 — CHOP = NEGOTIATION (rulebook P12; owner Dec 8 2026 17:51-17:52 AZ, "write that rule in your code").
// Owner: "All you need to know is if price is holding above or below the midline. All chop is, is price at a negotiated
// line, meaning somebody is buying a bunch of options."
//
// One question, every cycle: which side of the midline is price HOLDING on completed 10m closes?
//   - the owner by DEFENSE (zoneState 10m defended-test bias), else
//   - the owner by ACCEPTANCE / held 10m break (midlineAcceptance.js), else
//   - a STANDING held 10m break (midlineR4.js, unchanged: a break that came out of 5m midline chop is still not one), else
//   - the side of the CURRENT RUN of completed 10m closes (>= chopNegotiation.minRunCloses10m in a row; a close in the hold
//     band counts for the run's side).
// The side that holds is never blocked or neutralized by chop (overlapping 1m bars, a huge two-way 5m bar, 5m midline
// crosses, a contested midline, heavy 5m overlap, the swing-chop lockout, a 1m poke across the midline during the rule 12
// hold, a 5m close back across the midline): chop lowers its grade at most chopGradeSteps (owner §10). Ownership still
// changes only on a held 10m break (P3).
// Neither side holding (true 50/50) + chop at the midline = NEUTRAL: "negotiation at the midline: neither side holding yet".
//
// Switch: ENGINE3_V7_CHOP_NEGOTIATION_ENABLED (default OFF; config chopNegotiation.enabled, OWNER_LOCKED). OFF = the live
// record is unchanged; a parallel ON run publishes `chopNegotiationShadow` (runEngine3V7.js).

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

const ON = new Set(["yes", "true", "on", "1"]);
export const CHOP_NEGOTIATION_SHADOW_SCHEMA = "engine3.v7.chopNegotiationShadow.v1";
export const NEGOTIATION_REASON = "negotiation at the midline: neither side holding yet";

/** Env switch (default OFF): ENGINE3_V7_CHOP_NEGOTIATION_ENABLED = yes/true/on/1. */
export function engine3V7ChopNegotiationEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_CHOP_NEGOTIATION_ENABLED ?? "").trim().toLowerCase());
}

/** Per-evaluation switch: args.chopNegotiationEnabled wins; else config.chopNegotiation.enabled. */
export function chopNegotiationOn(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.chopNegotiationEnabled === true || (args?.chopNegotiationEnabled === undefined && config?.chopNegotiation?.enabled === true);
}

const DIR = { BUYERS: "LONG", SELLERS: "SHORT" };

/**
 * Who holds the midline (pure). Inputs are what evidence.js already read this cycle.
 * @returns {{ direction: "LONG"|"SHORT"|null, source: "DEFENSE"|"ACCEPTANCE"|"HELD_10M_BREAK"|"RUN"|null, closesInRow: number, side: string|null }}
 */
export function midlineHolder({ bias = null, acceptance = null, accOwner = null, heldBreak = null, config = ENGINE3_V7_CONFIG } = {}) {
  const run = { closesInRow: acceptance?.closesInRow ?? 0, side: acceptance?.side ?? null };
  if (bias?.side && DIR[bias.side]) return { direction: DIR[bias.side], source: "DEFENSE", ...run };
  if (accOwner?.side && DIR[accOwner.side]) return { direction: DIR[accOwner.side], source: accOwner.source === "HELD_10M_BREAK" ? "HELD_10M_BREAK" : "ACCEPTANCE", ...run };
  const hb = ["LONG", "SHORT"].map((d) => (heldBreak?.[d]?.standing ? { d, at: heldBreak[d].confirmCloseMs } : null)).filter(Boolean).sort((a, b) => b.at - a.at)[0];
  if (hb) return { direction: hb.d, source: "HELD_10M_BREAK", ...run };
  if (run.side && DIR[run.side] && run.closesInRow >= config.chopNegotiation.minRunCloses10m) return { direction: DIR[run.side], source: "RUN", ...run };
  return { direction: null, source: null, ...run };
}

/** Plain-language line, e.g. "buyers hold the midline (run of 3 completed 10m closes)". */
export function holderText(h) {
  if (!h?.direction) return "neither side holding the midline";
  const who = h.direction === "LONG" ? "buyers" : "sellers";
  const how = { DEFENSE: "defended tests", ACCEPTANCE: "acceptance", HELD_10M_BREAK: "held 10m break", RUN: `run of ${h.closesInRow} completed 10m closes` }[h.source] ?? h.source;
  return `${who} hold the midline (${how})`;
}

export default midlineHolder;
