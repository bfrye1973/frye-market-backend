// Engine 4 shadow — input normalizers. Pure: raw objects in, small typed reads out.
// Every read is { status: "OK" | "UNKNOWN", reason, ... }. Missing, stale or odd data is UNKNOWN,
// never "no signal" and never a vote. No fallback to older or other sources.

import { ENGINE4_SHADOW_CONFIG } from "./config.js";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ms = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
  const t = Date.parse(String(v ?? ""));
  return Number.isFinite(t) ? t : null;
};
const unknown = (reason, extra = {}) => ({ status: "UNKNOWN", reason, ...extra });
const DIR_SIDE = { UP: "BUYERS", DOWN: "SELLERS" };
export const OTHER = { BUYERS: "SELLERS", SELLERS: "BUYERS" };

/** BUYERS / SELLERS / null from a 0-100 score. */
export function voteOf(score, cfg = ENGINE4_SHADOW_CONFIG) {
  const s = num(score);
  if (s === null) return null;
  if (s >= cfg.buyersAt) return "BUYERS";
  if (s <= cfg.sellersAt) return "SELLERS";
  return null;
}

/**
 * Engine 22 map from the shared reader (readSubmicroCard): the side of the wave in progress now;
 * once the wave is complete, the side of the expected next wave. A map, not a vote.
 */
export function normMap(card) {
  if (!card || typeof card !== "object") return unknown("ENGINE22_NOT_READ");
  if (card.read === false || card.ok === false) return unknown(card.reasonIfNot ?? card.reason ?? "ENGINE22_NOT_READ");
  const dir = card.complete === true ? card.expectedNext?.direction : card.direction;
  const side = DIR_SIDE[String(dir ?? "").toUpperCase()] ?? null;
  if (!side) return unknown("ENGINE22_NO_DIRECTION");
  return { status: "OK", reason: null, side, wave: card.wave ?? null, waveDirection: card.direction ?? null,
    complete: card.complete === true, basis: card.complete === true ? "EXPECTED_NEXT" : "WAVE_IN_PROGRESS" };
}

/**
 * Market control: breadth 1h, stock volume 1h (Engine 25 participation tactical1h — the cockpit numbers),
 * health (Engine 25 composite headline, the cockpit number) + ES meter master (one vote, only when both agree).
 * Distribution is logged, not a vote (4h structural; slow).
 */
export function normMarket({ tactical1h = null, distributionScore = null, health = null, meter = null, nowMs }, cfg = ENGINE4_SHADOW_CONFIG) {
  const out = { status: "OK", reason: null, votes: {}, numbers: {}, side: null, control: "MIXED" };
  // 1h breadth + stock volume: Engine 25's own freshness rule (maxAgeMs 90 min).
  const t = tactical1h && typeof tactical1h === "object" ? tactical1h : null;
  const t1hOk = t && t.available === true && t.freshnessState === "FRESH" && t.coverageValid !== false;
  const t1hReason = !t ? "TACTICAL1H_MISSING" : t1hOk ? null
    : t.available !== true ? `TACTICAL1H_${t.reason ?? "NOT_AVAILABLE"}` // Engine 25's own reason, e.g. INCOMPLETE_CANONICAL_EVIDENCE
    : t.freshnessState !== "FRESH" ? `TACTICAL1H_${t.freshnessState ?? "UNKNOWN_FRESHNESS"}` : "TACTICAL1H_COVERAGE_INVALID";
  const breadth = t1hOk ? num(t.advancingBreadthPct) : null;
  const volume = t1hOk ? num(t.advancingVolumeSharePct) : null;
  out.numbers.breadth1h = { value: breadth, asOf: t?.sourceTimestamp ?? null, reason: breadth === null ? t1hReason ?? "VALUE_MISSING" : null };
  out.numbers.stockVolume1h = { value: volume, asOf: t?.sourceTimestamp ?? null, reason: volume === null ? t1hReason ?? "VALUE_MISSING" : null };
  // Health + ES meter.
  const hAt = ms(health?.asOf), mAt = ms(meter?.asOf);
  const hOk = num(health?.score) !== null && hAt !== null && nowMs - hAt <= cfg.healthMaxAgeMs && hAt <= nowMs;
  const mOk = num(meter?.score) !== null && mAt !== null && nowMs - mAt <= cfg.meterMaxAgeMs && mAt <= nowMs;
  out.numbers.health = { value: hOk ? num(health.score) : null, asOf: health?.asOf ?? null, reason: hOk ? null : health ? "HEALTH_STALE_OR_MISSING" : "HEALTH_MISSING" };
  out.numbers.esMeter = { value: mOk ? num(meter.score) : null, asOf: meter?.asOf ?? null, reason: mOk ? null : meter ? "METER_STALE_OR_MISSING" : "METER_MISSING" };
  const ds = num(distributionScore);
  out.numbers.distributionPct = { value: ds === null ? null : Math.round((100 - ds) * 100) / 100, note: "logged, not a vote (cockpit % = 100 - score)" };

  out.votes.breadth1h = voteOf(breadth, cfg);
  out.votes.stockVolume1h = voteOf(volume, cfg);
  const hv = hOk ? voteOf(health.score, cfg) : null, mv = mOk ? voteOf(meter.score, cfg) : null;
  out.votes.healthAndMeter = hOk && mOk && hv && hv === mv ? hv : null;
  const known = [breadth !== null, volume !== null, hOk && mOk].filter(Boolean).length;
  const count = (s) => Object.values(out.votes).filter((v) => v === s).length;
  const b = count("BUYERS"), s = count("SELLERS");
  if (b >= cfg.votesNeeded && b > s) { out.side = "BUYERS"; out.control = "BUYERS"; }
  else if (s >= cfg.votesNeeded && s > b) { out.side = "SELLERS"; out.control = "SELLERS"; }
  else if (known < cfg.votesNeeded) { out.status = "UNKNOWN"; out.reason = "NOT_ENOUGH_MARKET_INPUTS"; out.control = "UNKNOWN"; }
  out.voteCount = { buyers: b, sellers: s, known };
  return out;
}

/**
 * Engine 25 Volume Turn (currentBody of /live/engine25-volume-turn). Trigger = the owner's sequence:
 * 1h weakening, then a 10m burst (BURST_AFTER_WEAKENING), toward a side, recent.
 */
export function normVolumeTurn(body, nowMs, cfg = ENGINE4_SHADOW_CONFIG) {
  if (!body || body.ok !== true) return unknown(body?.reason ?? "VOLUME_TURN_MISSING");
  if (body.status !== "OK") return unknown(`VOLUME_TURN_${body.status ?? "NOT_OK"}`);
  const st = body.state?.status ?? null;
  if (!st) return unknown("VOLUME_TURN_NO_STATUS");
  if (st.read === "SESSION_CLOSED" || st.v2Status === "SESSION_CLOSED") return unknown("SESSION_CLOSED");
  if (st.v2Status !== "OK") return unknown(`VOLUME_TURN_${st.v2Status ?? "V2_UNAVAILABLE"}`);
  if (st.freshness !== "FRESH") return unknown(`VOLUME_TURN_${st.freshness ?? "NOT_FRESH"}`);
  const seqStatus = st.sequenceStatus?.status ?? body.sequenceStatus?.status ?? null;
  if (seqStatus === "UNAVAILABLE") return unknown(`SEQUENCE_${st.sequenceStatus?.reason ?? body.sequenceStatus?.reason ?? "UNAVAILABLE"}`);
  const seq = st.sequence?.state ?? "NONE";
  const burst = st.tenMinBurst ?? null;
  const burstAt = ms(burst?.candleUtc);
  const flipSide = { TO_SELLERS: "SELLERS", TO_BUYERS: "BUYERS" }[burst?.flipDirection] ?? null;
  const recent = burstAt !== null && burstAt <= nowMs && nowMs - burstAt <= cfg.triggerWindowMs;
  const triggerSide = seq === "BURST_AFTER_WEAKENING" && st.sequence?.wrongOrder !== true && flipSide && recent ? flipSide : null;
  const weakenSide = { BUYERS_FADING: "SELLERS", SELLERS_FADING: "BUYERS" }[st.oneHourWeakening?.direction] ?? null;
  return { status: "OK", reason: null, read: st.read ?? "NONE", strength: st.strength ?? null, sequence: seq,
    weakeningToward: st.oneHourWeakening?.active ? weakenSide : null, burstAt: burstAt ? new Date(burstAt).toISOString() : null,
    burstToward: flipSide, triggerSide, asOf: st.sourceTimestamp ?? null };
}

/**
 * Engine 29 summary for Engine 4 (contract agreed Dec 14: latest + zoneVisitEvents[] keyed by Engine 26 visitId).
 * Triggers: CONFIRMED trap of the other side at the zone midline / edge, first published within the window.
 * Blockers: inZoneRisk against the side; squeeze ACTIVE against it, or AT_RISK / FAILED in its own direction.
 */
export function normEngine29(summary, { visitId, zoneId = null, nowMs }, cfg = ENGINE4_SHADOW_CONFIG) {
  if (!summary || typeof summary !== "object") return unknown("ENGINE29_SUMMARY_NOT_AVAILABLE");
  const latest = summary.latest ?? null;
  if (!latest) return unknown("ENGINE29_LATEST_MISSING");
  if (latest.freshness && latest.freshness !== "OK") return unknown(`ENGINE29_${latest.freshness}`);
  const at = ms(latest.asOfUtc);
  if (at === null || at > nowMs || nowMs - at > cfg.engine29MaxAgeMs) return unknown("ENGINE29_STALE");
  const events = (Array.isArray(summary.zoneVisitEvents) ? summary.zoneVisitEvents : [])
    // Same zone (preferred) or the same Engine 26 visit id.
    .filter((e) => (zoneId && e?.zoneId === zoneId) || (visitId && e?.visitId === visitId));
  const traps = [];
  for (const e of events) {
    const pub = ms(e.firstPublishedUtc);
    if (pub === null || pub > nowMs) continue; // not seen yet (no lookahead)
    if (e.type !== "TRAP" || e.stage !== "CONFIRMED") continue;
    if (!cfg.engine29TrapLevels.includes(e.levelType)) continue;
    const toward = { BUYERS_TRAPPED: "SELLERS", SELLERS_TRAPPED: "BUYERS" }[e.side] ?? null;
    if (!toward) continue;
    traps.push({ toward, levelType: e.levelType, levelPrice: num(e.levelPrice), price: num(e.price), at: new Date(pub).toISOString(), recent: nowMs - pub <= cfg.triggerWindowMs });
  }
  const recentTraps = traps.filter((t) => t.recent);
  const triggerSides = [...new Set(recentTraps.map((t) => t.toward))];
  const blocks = new Set();
  const risk = latest.inZoneRisk;
  if (risk === "LONG_RISK") blocks.add("BUYERS");
  if (risk === "SHORT_RISK") blocks.add("SELLERS");
  const sq = latest.squeeze ?? null, sqSide = DIR_SIDE[String(sq?.direction ?? "").toUpperCase()] ?? null;
  if (sq && sqSide) {
    if (sq.state === "ACTIVE") blocks.add(OTHER[sqSide]);
    if (sq.state === "AT_RISK" || sq.state === "FAILED") blocks.add(sqSide);
  }
  return { status: "OK", reason: null, asOf: latest.asOfUtc, inZoneRisk: risk ?? null, squeeze: sq ? { state: sq.state ?? null, direction: sq.direction ?? null } : null,
    activeMove: latest.activeMove?.direction ?? null, live10m: latest.live10m ?? null, oneHourControl: latest.oneHourControl ?? null,
    traps: recentTraps, triggerSides: triggerSides.length === 1 ? triggerSides : [], conflictingTraps: triggerSides.length > 1, blocks: [...blocks] };
}

/** Engine 4 v8 (today's volume GO). Its published state is "<SIDE>_CONFIRMED" (verdict.js viewOf); that side is a trigger. */
export function v8ConfirmedSide(v8) {
  const side = v8?.side;
  if (side !== "BUYERS" && side !== "SELLERS") return null;
  return v8.state === `${side}_CONFIRMED` || v8.state === "CONFIRMED" ? side : null;
}

export function normV8(v8) {
  if (!v8 || v8.ok === false) return unknown(v8?.error ?? "V8_MISSING");
  return { status: "OK", reason: null, state: v8.state ?? null, side: v8ConfirmedSide(v8),
    developingSide: v8.developingSide ?? null, confirmedAt: v8.confirmedAtBarCloseMs ? new Date(v8.confirmedAtBarCloseMs).toISOString() : null };
}
