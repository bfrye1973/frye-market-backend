// Engine 4 shadow — the rule. Pure: normalized inputs + prior state -> { record, nextState, events }.
//
// Shadow GO (side S) needs, all at once, while price is in an Engine 26 zone visit:
//   1. Market control = S (2 of 3 votes: breadth 1h, stock volume 1h, health + ES meter together).
//   2. Engine 22 map not pointing the other way (UNKNOWN map does not block; it is logged).
//   3. A trigger toward S: Engine 25 Volume Turn sequence (1h weakening then 10m burst),
//      an Engine 29 CONFIRMED trap of the other side at the midline / edge, or Engine 4 v8 CONFIRMED.
//   4. No Engine 29 blocker against S (in-zone risk, squeeze).
// Once given, the GO holds for the visit until the opposite side meets the same test (flip) or the visit ends.
// Every read says where price is in the zone (points from the midline). No buy / sell words.

import { ENGINE4_SHADOW_CONFIG, ENGINE4_SHADOW_SCHEMA, ENGINE4_SHADOW_GUARANTEES } from "./config.js";
import { OTHER } from "./inputs.js";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);

export function zonePosition(zone, price) {
  const lo = num(zone?.low), hi = num(zone?.high), p = num(price);
  const mid = num(zone?.midline) ?? (lo !== null && hi !== null ? (lo + hi) / 2 : null);
  if (lo === null || hi === null || mid === null || p === null || hi <= lo) return { price: p, midline: mid, pointsFromMid: null, pctFromBottom: null, where: "UNKNOWN" };
  const pct = ((p - lo) / (hi - lo)) * 100;
  const where = p > hi ? "ABOVE_ZONE" : p < lo ? "BELOW_ZONE" : pct >= 75 ? "TOP_QUARTER" : pct <= 25 ? "BOTTOM_QUARTER" : "MIDDLE_HALF";
  return { price: p, midline: mid, pointsFromMid: r2(p - mid), pctFromBottom: r2(pct), where };
}

/** Which sides pass every test now, and why the others do not. */
export function sideTests({ market, map, volumeTurn, engine29, v8 }, cfg = ENGINE4_SHADOW_CONFIG) {
  const out = {};
  for (const side of ["BUYERS", "SELLERS"]) {
    const why = [];
    if (market.control !== side) why.push(`MARKET_${market.control}`);
    if (cfg.mapBlocksAgainst && map.status === "OK" && map.side === OTHER[side]) why.push("MAP_AGAINST");
    const triggers = [];
    if (volumeTurn.status === "OK" && volumeTurn.triggerSide === side) triggers.push("E25_VOLUME_TURN");
    if (engine29.status === "OK" && engine29.triggerSides.includes(side)) triggers.push("E29_TRAP");
    if (v8.status === "OK" && v8.side === side) triggers.push("V8_CONFIRMED");
    if (!triggers.length) why.push("NO_TRIGGER");
    const blockers = engine29.status === "OK" && engine29.blocks.includes(side) ? ["E29_BLOCK"] : [];
    why.push(...blockers);
    out[side] = { pass: why.length === 0, triggers, blockers, why };
  }
  return out;
}

/**
 * @param ctx { nowMs, visit: { id, active, zone: {low,high,midline}, zoneId }, price, inputs: { market, map, volumeTurn, engine29, v8 } }
 * @param prior previous nextState (or null)
 */
export function evaluateShadow(ctx, prior = null, cfg = ENGINE4_SHADOW_CONFIG) {
  const { nowMs, visit, price, inputs } = ctx;
  const events = [];
  const at = new Date(nowMs).toISOString();
  const inZone = Boolean(visit?.active && visit.zoneId);
  // Own visit per zone (Engine 26's visitId is logged, not trusted for continuity).
  const sameZone = prior?.zoneId && inZone && prior.zoneId === visit.zoneId && nowMs - prior.lastInZoneMs <= cfg.visitGapMs;
  // The old visit ends when price was out of its zone longer than the gap (even if it is back now), or a new zone starts.
  const gapOver = Boolean(prior?.zoneId) && !sameZone && (nowMs - prior.lastInZoneMs > cfg.visitGapMs || (inZone && prior.zoneId !== visit.zoneId));
  if (gapOver) events.push({ type: "VISIT_END", visitKey: prior.visitKey, zoneId: prior.zoneId, at, goAtEnd: prior.go?.side ?? null });
  let mem = null;
  if (inZone) mem = sameZone ? { ...prior, lastInZoneMs: nowMs } : { visitKey: `${visit.zoneId}@${at}`, zoneId: visit.zoneId, startedAt: at, lastInZoneMs: nowMs, go: null };
  else if (prior?.zoneId && !gapOver) mem = prior; // briefly out of the zone: the visit (and its GO) is kept
  let go = mem?.go ?? null;
  const pos = zonePosition(visit?.zone, price);
  const tests = inZone ? sideTests(inputs, cfg) : null;
  if (inZone) {
    const passing = ["BUYERS", "SELLERS"].filter((s) => tests[s].pass);
    const side = passing.length === 1 ? passing[0] : null;
    if (side && go?.side !== side) {
      const next = { side, atMs: nowMs, at, price: pos.price, pointsFromMid: pos.pointsFromMid,
        pctFromBottom: pos.pctFromBottom, where: pos.where, triggers: tests[side].triggers, flipFrom: go?.side ?? null };
      events.push({ type: go ? "FLIP" : "GO", visitKey: mem.visitKey, zoneId: mem.zoneId, engine26VisitId: visit.id ?? null, ...next });
      go = next;
      mem = { ...mem, go };
    }
  }
  const record = {
    schema: ENGINE4_SHADOW_SCHEMA, ...ENGINE4_SHADOW_GUARANTEES,
    at,
    visitKey: inZone ? mem.visitKey : null, zoneId: inZone ? visit.zoneId : null, engine26VisitId: visit?.id ?? null, zone: visit?.zone ?? null,
    position: pos,
    read: !inZone ? "OFF" : go ? `GO_${go.side}` : inputs.market.control === "UNKNOWN" ? "UNKNOWN" : "WAITING",
    go: inZone ? go : null,
    tests,
    inputs: {
      market: { control: inputs.market.control, reason: inputs.market.reason, votes: inputs.market.votes, voteCount: inputs.market.voteCount, numbers: inputs.market.numbers },
      map: inputs.map,
      volumeTurn: inputs.volumeTurn,
      engine29: inputs.engine29,
      v8: inputs.v8,
    },
    events,
  };
  return { record, nextState: mem, events };
}
