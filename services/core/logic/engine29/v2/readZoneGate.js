// Engine 29 v2 — zone gate, READ-ONLY (issue #822; owner decision Dec 12
// "In zone -> warning flags").
//
// Answers one question from Engine 26's own published location
// (engine26.location.v3 at strategies["intraday_scalp@10m"].engine26Location):
// is price in an owner zone or its buffer right now (`alarm`), and which zone
// (edges, midline). Engine 29 never re-decides location and never reads or
// edits the owner zones file. Point in time: a location stamped more than
// SOURCE_CLOCK_SKEW_TOLERANCE_MS (60 s) after `now` is refused (the snapshot job
// has its own clock and may write a few seconds after the build started; a
// smaller skew is accepted and shown as `clockSkewMs`, #848); an old one is labelled STALE and gives no answer. A zone contract
// that differs from the ES 5m bars contract gives no answer.

import { normalizeEsContract } from "../../engine22/roll/contractRollV1.js";
import { checkSourceClock } from "./clockSkew.js";

// Labelling only: the strategy snapshot (and this location) is rebuilt every ~3 min.
export const ZONE_GATE_STALE_AFTER_MS = 10 * 60 * 1000;

const ms = (x) => {
  const t = typeof x === "number" ? x : Date.parse(String(x ?? ""));
  return Number.isFinite(t) ? t : null;
};
const num = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x));

export function readZoneGate({ engine26Location = null, now = null, barsContract = null } = {}) {
  const off = (reason, extra = {}) => ({ available: false, reason, inZone: null, ...extra });
  if (!Number.isFinite(Number(now))) return off("NO_EVALUATION_TIME");
  const loc = engine26Location;
  if (!loc || typeof loc !== "object" || loc.engine !== "engine26.location.v3") return off("ENGINE26_LOCATION_V3_NOT_IN_SNAPSHOT");
  const asOf = ms(loc.priceAsOf);
  if (asOf === null) return off("ENGINE26_LOCATION_TIME_UNKNOWN");
  const clock = checkSourceClock(asOf, now);
  if (clock.future) return off("ENGINE26_LOCATION_FROM_THE_FUTURE", { asOf: new Date(asOf).toISOString(), clockSkewMs: clock.clockSkewMs });
  const ageMs = clock.ageMs;
  const meta = { asOf: new Date(asOf).toISOString(), ageMs, clockSkewMs: clock.clockSkewMs };
  if (ageMs > ZONE_GATE_STALE_AFTER_MS) return off("ENGINE26_LOCATION_STALE", { ...meta, stale: true });
  const zoneContract = normalizeEsContract(loc.contract);
  const bars = normalizeEsContract(barsContract);
  if (zoneContract && bars && zoneContract !== bars) return off("ZONE_CONTRACT_DIFFERS_FROM_BARS", { ...meta, zoneContract, barsContract: bars });
  const zones = (Array.isArray(loc.zones) ? loc.zones : []).map((z) => ({
    id: z.id ?? null, state: z.state ?? null,
    low: num(z.lo), high: num(z.hi), midline: num(z.midline ?? z.mid),
  }));
  return {
    available: true, reason: null, ...meta, stale: false,
    inZone: loc.alarm === true, state: loc.state ?? null, zones, zoneCount: zones.length,
    zoneContract, barsContract: bars, source: "strategies[intraday_scalp@10m].engine26Location",
  };
}

export default readZoneGate;
