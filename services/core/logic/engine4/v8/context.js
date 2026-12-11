// Engine 4 v8 — wave context (owner rules ENGINE4_CONTEXT_RULES.md §1–2). Pure; never throws.
// Engine 22 Submicro is read every cycle as CONTEXT for what volume means. It never sets
// Engine 4's side; the side still comes only from volume. Missing/stale = volume alone.

import { normalizeEngine22Submicro } from "../../engine3/v7/decision.js";
import { normalizeEngine22Fib } from "../../engine3/v7/fibSiren.js";
import { readSubmicroCard } from "../../engine3/v7/sourceEngine22.js";

const sideOfDir = (d) => (d === "UP" ? "BUYERS" : d === "DOWN" ? "SELLERS" : null);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const pts = (x) => String(Math.round(x * 100) / 100);

/**
 * Owner's Submicro card through the ONE shared reader (Engine 3 v7 sourceEngine22.readSubmicroCard), so Engine 3
 * and Engine 4 can never disagree on the wave. Mapped to Engine 4's context:
 * correction = move side is the wave's direction, side expected next = the reader's expected next direction
 * (none when its expectation is CANCELLED); impulse = both its own side.
 * Wave end at the zone = any card level inside the zone ± band: untouched (still ahead) or touched (reached here).
 * Returns null when the reader could not read the card, so the older reader is used.
 */
export function readOwnerSubmicroCard({ engine22WaveStrategy = null, zone = null, now = null, bars10m = [] } = {}) {
  const c = readSubmicroCard({ engine22WaveStrategy, now, bars10m });
  if (!c?.read) return null;
  // Count broken: a 10m close beyond the card limit, or Engine 22 itself says the count is broken (expectation CANCELLED).
  const broken = Boolean(c.invalidation?.brokenAt) || c.expectation?.state === "CANCELLED";
  const correction = c.corrective === true;
  const moveSide = sideOfDir(c.direction);
  const cancelled = c.expectation?.state === "CANCELLED";
  const expectedNextSide = broken || cancelled ? null : correction ? sideOfDir(c.expectedNext?.direction) : moveSide;
  const leg = c.legs?.c && !c.legs.c.end && correction ? " C" : "";
  const wave = `(${String(c.wave).replace(/^W/, "")})${leg}`;
  const inArea = (p) => zone && Number.isFinite(p) && p >= zone.low - (zone.band ?? 0) && p <= zone.high + (zone.band ?? 0);
  // Display-only rows (Engine 22 hard limit / 1.000 box, #765) are never a wave end (the shared reader already drops them).
  const inZone = (Array.isArray(c.levels) ? c.levels : []).filter((l) => l?.displayOnly !== true && inArea(l.price))
    .map((l) => ({ price: l.price, label: `${c.wave} ${l.ratio}`, touched: l.touched === true }));
  const ahead = inZone.filter((l) => !l.touched), reached = inZone.filter((l) => l.touched);
  const kill = c.invalidation?.price ?? null;
  const waveEndNearZone = !broken && inZone.length > 0;
  const waveEndPrice = !waveEndNearZone ? null : (ahead[0] ?? reached.at(-1)).price;
  const parts = [`wave ${wave} ${String(c.direction).toLowerCase()}`, correction ? "correction" : "impulse"];
  if (reached.length) parts.push(`wave end reached at this zone ${reached.map((l) => `${pts(l.price)} (${l.label})`).join(", ")}`);
  if (ahead.length) parts.push(`wave end ahead at this zone ${ahead.map((l) => `${pts(l.price)} (${l.label})`).join(", ")}`);
  if (expectedNextSide) parts.push(`next: ${expectedNextSide.toLowerCase()}`);
  if (kill !== null) parts.push(`count breaks on a 10m close ${c.invalidation.when === "CLOSE_BELOW" ? "below" : "above"} ${pts(kill)}`);
  return {
    available: !broken, reason: broken ? "SUBMICRO_COUNT_BROKEN_WAITING_FOR_OWNER" : "ENGINE22_SUBMICRO_CARD_SHARED_READER",
    phase: correction ? "CORRECTION" : "IMPULSE", wave, moveSide: broken ? null : moveSide, expectedNextSide,
    waveEndNearZone, waveEndPrice, fibNearZone: inZone.map(({ price, label, touched }) => ({ price, label, touched })), killPrice: kill,
    countHealth: broken ? "BROKEN_WAITING_FOR_OWNER" : "LIVE",
    summary: broken ? `Submicro: wave ${wave} count broken (${c.invalidation?.brokenAt ? `10m close beyond ${pts(kill)}` : String(c.expectation?.reason ?? "Engine 22").toLowerCase().replace(/_/g, " ")}), waiting for owner recount (volume read alone)` : `Submicro: ${parts.join(", ")}`,
  };
}

/**
 * Returns { available, reason, phase: IMPULSE|CORRECTION|UNKNOWN, wave, moveSide, expectedNextSide,
 *           waveEndNearZone, waveEndPrice, fibNearZone[], countHealth, seen, summary }.
 * moveSide = the side driving the current wave; expectedNextSide = the side Engine 22 expects next.
 */
export function readWaveContext({ engine22WaveStrategy = null, zone = null, now = null, seen = null, bars10m = [] } = {}) {
  const off = (reason, s = seen) => ({ available: false, reason, phase: "UNKNOWN", wave: null, moveSide: null, expectedNextSide: null,
    waveEndNearZone: false, waveEndPrice: null, fibNearZone: [], countHealth: "UNKNOWN", seen: s ?? {}, summary: `Submicro: ${reason.toLowerCase().replace(/_/g, " ")} (volume read alone)` });
  try {
    // Owner card first (current Engine 22 shape: activeWave / direction / legs / levels / killRule).
    const card = readOwnerSubmicroCard({ engine22WaveStrategy, zone, now, bars10m });
    if (card) return { ...card, seen: seen ?? {} };
    const m = normalizeEngine22Submicro({ engine22WaveStrategy, now, seen });
    if (!m?.available) {
      const r = off(m?.reason ?? "SUBMICRO_UNAVAILABLE", m?.seen);
      if (/INVALID|RECOUNT/.test(r.reason)) r.countHealth = "BROKEN_WAITING_FOR_OWNER";
      return r;
    }
    const fib = normalizeEngine22Fib({ engine22WaveStrategy, now });
    const inArea = (p) => zone && Number.isFinite(p) && p >= zone.low - zone.band && p <= zone.high + zone.band;
    const fibNearZone = fib?.available ? fib.targets.filter((t) => inArea(t.price)).map((t) => ({ price: t.price, label: t.label })) : [];
    const waveEndPrice = m.waveEnd?.price ?? null;
    const waveEndNearZone = inArea(waveEndPrice) || fibNearZone.length > 0;
    const phase = m.phase === "TREND" ? "IMPULSE" : m.phase === "CORRECTION" ? "CORRECTION" : "UNKNOWN";
    const moveSide = sideOfDir(m.waveDirection) ?? (phase === "IMPULSE" ? sideOfDir(m.trendDirection) : null);
    const expectedNextSide = sideOfDir(m.expectedNextDirection) ?? sideOfDir(m.trendDirection);
    const parts = [`wave ${m.wave ?? "?"}`, phase.toLowerCase()];
    if (waveEndNearZone) parts.push(`wave end at this zone${waveEndPrice ? ` (${waveEndPrice})` : ""}${fibNearZone.length ? `, fib ${fibNearZone.map((f) => f.price).join("/")}` : ""}`);
    if (expectedNextSide) parts.push(`next: ${expectedNextSide.toLowerCase()}`);
    return { available: true, reason: m.reason, phase, wave: m.wave ?? null, moveSide, expectedNextSide, waveEndNearZone, waveEndPrice,
      fibNearZone, countHealth: "LIVE", seen: m.seen ?? {}, summary: `Submicro: ${parts.join(", ")}` };
  } catch {
    return off("SUBMICRO_CONTEXT_ERROR_IGNORED");
  }
}
