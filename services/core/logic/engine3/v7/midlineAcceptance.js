// Engine 3 v7 — MIDLINE ACCEPTANCE (owner Dec 7 2026, 19:22 AZ "yes change that now"; owner rules §10).
// Pure, never throws on valid bars (the orchestrator catches). Completed 10m bars only (closeTimeMs <= now).
//
// Owner §10: "Who holds the midline owns the zone. ... Only real proof that the defense failed changes the direction.
// The other side wins only on a completed 10m close beyond the midline that the next 10m bar holds."
// Before this rule a side could only own the midline by DEFENDED TESTS (zoneState.js 10m bias). Price that sits on one
// side all day without ever testing the midline (Dec 7: zone 7,186-7,226, midline 7,206, closes 7,215-7,235) gave
// "midline: no owner yet". Acceptance is a second way to become the owner:
//
//   Rule A (acceptance = ownership): over the completed 10m bars of the zone episode (midlineR4.episodeBars: the visit,
//     reaching back past a late visit start, never past a 10m close outside the zone + buffer or the session open),
//     count consecutive 10m closes on one side of the midline. The R2 hold band (+-midlineHoldBandPts) applies: a close
//     within the band counts for the side that has been holding (the run's side; with no run, the owner's side; with
//     neither, it starts nothing); a close beyond the band on the other side breaks the run (it starts the other side's
//     run at 1). acceptanceBars10m (6) in a row = that side OWNS the midline (source ACCEPTANCE).
//   Ownership then stands until the owner-locked held break against it (R4 rule 1 shape): a completed 10m close beyond
//     the band on the other side AND the next completed 10m close also beyond it. That hands ownership to the other side
//     (source HELD_10M_BREAK). A single close against = `flipPending` (grade lowered by Decision, never a flip).
//   Rule B (no fighting the owner) is applied by evidence.js / decision.js while the switch is ON.
//
// Switch: config.acceptance.enabled / args.acceptanceEnabled (env ENGINE3_V7_ACCEPTANCE_ENABLED, read by
// runEngine3V7Cycle). OFF = only the shadow (`evidence.midline.acceptanceShadow`) is published; decisions unchanged.

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";

export const ACCEPTANCE_SUBTYPE = "MIDLINE_ACCEPTANCE";
const ON = new Set(["yes", "true", "on", "1"]);

/** Env switch (default OFF): ENGINE3_V7_ACCEPTANCE_ENABLED = yes/true/on/1. */
export function engine3V7AcceptanceEnabled(env = process.env) {
  return ON.has(String(env?.ENGINE3_V7_ACCEPTANCE_ENABLED ?? "").trim().toLowerCase());
}

/** Per-evaluation switch: args.acceptanceEnabled wins; else config.acceptance.enabled. */
export function acceptanceOn(args = {}, config = ENGINE3_V7_CONFIG) {
  return args?.acceptanceEnabled === true || (args?.acceptanceEnabled === undefined && config?.acceptance?.enabled === true);
}

const OTHER = { BUYERS: "SELLERS", SELLERS: "BUYERS" };

/**
 * Read the acceptance run and owner from the episode's completed 10m bars (real prices, both sides).
 * Returns { side, closesInRow, owner: { side, source, sinceMs } | null, flipPendingMs, lastResetMs, lastCloseMs, bars }.
 */
export function readAcceptance({ e10 = [], g = null, now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const empty = { side: null, closesInRow: 0, owner: null, flipPendingMs: null, lastResetMs: null, lastCloseMs: null, bars: 0 };
  if (!g || !Number.isFinite(g.midline) || !Number.isFinite(now)) return empty;
  const need = config.acceptance.acceptanceBars10m, hb = config.zoneState.midlineHoldBandPts, mid = g.midline;
  const bars = e10.filter((b) => b.closeTimeMs <= now).sort((a, b) => a.startMs - b.startMs);
  let side = null, count = 0, owner = null, pending = null, lastResetMs = null;
  for (const b of bars) {
    const s = b.close > mid + hb ? "BUYERS" : b.close < mid - hb ? "SELLERS" : null;
    // Run (Rule A).
    if (s === null) { if (side === null && owner) side = owner.side; if (side !== null) count += 1; }
    else if (s === side) count += 1;
    else { if (side !== null) lastResetMs = b.closeTimeMs; side = s; count = 1; }
    // Owner: a held 10m break against it hands it over; a close back on the owner's side (or in the band) clears a
    // pending break (a close within the band is the owner holding, not a held break).
    if (owner) {
      if (s === OTHER[owner.side]) {
        if (pending !== null) { owner = { side: s, source: "HELD_10M_BREAK", sinceMs: b.closeTimeMs }; pending = null; }
        else pending = b.closeTimeMs;
      } else pending = null;
    }
    if (!owner && side !== null && count >= need) owner = { side, source: "ACCEPTANCE", sinceMs: b.closeTimeMs };
  }
  return { side, closesInRow: count, owner, flipPendingMs: pending, lastResetMs, lastCloseMs: bars.at(-1)?.closeTimeMs ?? null, bars: bars.length };
}

/** Plain-language "looked at" line for the price-action step. */
export function acceptanceOwnerText(acc, config = ENGINE3_V7_CONFIG) {
  const o = acc?.owner;
  if (!o) return null;
  const who = o.side === "BUYERS" ? "buyers" : "sellers";
  if (o.source === "ACCEPTANCE") return `${who} own (accepted ${o.side === "BUYERS" ? "above" : "below"} ${acc.need ?? config.acceptance.acceptanceBars10m}×10m)`;
  return `${who} own (held 10m break ${o.side === "BUYERS" ? "above" : "below"} the midline)`;
}

export default readAcceptance;
