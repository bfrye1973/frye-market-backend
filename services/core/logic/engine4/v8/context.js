// Engine 4 v8 — wave context (owner rules ENGINE4_CONTEXT_RULES.md §1–2). Pure; never throws.
// Engine 22 Submicro is read every cycle as CONTEXT for what volume means. It never sets
// Engine 4's side; the side still comes only from volume. Missing/stale = volume alone.

import { normalizeEngine22Submicro } from "../../engine3/v7/decision.js";
import { normalizeEngine22Fib } from "../../engine3/v7/fibSiren.js";

const sideOfDir = (d) => (d === "UP" ? "BUYERS" : d === "DOWN" ? "SELLERS" : null);
const otherSide = (s) => (s === "BUYERS" ? "SELLERS" : s === "SELLERS" ? "BUYERS" : null);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const pts = (x) => String(Math.round(x * 100) / 100);

/**
 * Reads the owner's Submicro card as Engine 22 publishes it now
 * (engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree.submicro):
 * activeWave W1..W5, direction UP/DOWN, legs.activeLeg A/B/C, levels[] (TOUCHED/WATCH), killRule, hardLimit.
 * Correction (W2/W4): the move side is the correction's direction; the side expected next is the
 * opposite (the trend resumes). Impulse (W1/W3/W5): both are the impulse's own side.
 * Wave end at the zone = an untouched level of the active card (or the hard limit) inside the zone ± band.
 * Returns null when the card is not in that shape, so the older reader is used.
 */
export function readOwnerSubmicroCard({ engine22WaveStrategy = null, zone = null, now = null } = {}) {
  const m = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree?.submicro;
  if (!m || typeof m !== "object") return null;
  const w = String(m.activeWave ?? "").toUpperCase().replace(/^\(?(\d)\)?$/, "W$1");
  const dir = String(m.direction ?? "").toUpperCase();
  if (!/^W[1-5]$/.test(w) || !["UP", "DOWN"].includes(dir)) return null;
  const invalid = /INVALID/.test(String(m.ownerCountStatus ?? ""));
  const correction = w === "W2" || w === "W4";
  const moveSide = sideOfDir(dir);
  const expectedNextSide = correction ? otherSide(moveSide) : moveSide;
  const leg = m.legs?.activeLeg ? String(m.legs.activeLeg).toUpperCase() : null;
  const wave = `(${w.slice(1)})${leg && correction ? ` ${leg}` : ""}`;
  const inArea = (p) => zone && Number.isFinite(p) && p >= zone.low - (zone.band ?? 0) && p <= zone.high + (zone.band ?? 0);
  const levels = (Array.isArray(m.levels) ? m.levels : [])
    .map((l) => ({ price: num(l?.price), ratio: num(l?.ratio), touched: l?.status === "TOUCHED" || l?.status === "BELOW_W2_LOW" }))
    .filter((l) => l.price !== null);
  const ahead = levels.filter((l) => !l.touched && inArea(l.price)).map((l) => ({ price: l.price, label: l.ratio !== null ? `${w} ${l.ratio}` : w }));
  const hard = num(m.hardLimit?.price);
  if (hard !== null && inArea(hard) && !ahead.some((a) => a.price === hard)) ahead.push({ price: hard, label: "hard limit" });
  // nearest to price-direction first: for a DOWN wave the highest untouched level is next, UP the lowest.
  ahead.sort((a, b) => (dir === "DOWN" ? b.price - a.price : a.price - b.price));
  const kill = num(m.killRule?.price);
  const waveEndNearZone = !invalid && ahead.length > 0;
  const waveEndPrice = waveEndNearZone ? ahead[0].price : null;
  const parts = [`wave ${wave} ${dir.toLowerCase()}`, correction ? "correction" : "impulse"];
  if (waveEndNearZone) parts.push(`wave end at this zone ${ahead.map((a) => `${pts(a.price)} (${a.label})`).join(", ")}`);
  if (expectedNextSide && !invalid) parts.push(`next: ${expectedNextSide.toLowerCase()}`);
  if (kill !== null) parts.push(`count breaks on a 10m close ${dir === "DOWN" ? "below" : "above"} ${pts(kill)}`);
  return {
    available: !invalid, reason: invalid ? "SUBMICRO_COUNT_INVALID_RECOUNT_PENDING" : "ENGINE22_OWNER_SUBMICRO_CARD",
    phase: correction ? "CORRECTION" : "IMPULSE", wave, moveSide: invalid ? null : moveSide, expectedNextSide: invalid ? null : expectedNextSide,
    waveEndNearZone, waveEndPrice, fibNearZone: ahead, killPrice: kill,
    countHealth: invalid ? "BROKEN_WAITING_FOR_OWNER" : "LIVE",
    summary: invalid ? "Submicro: count invalid, waiting for owner recount (volume read alone)" : `Submicro: ${parts.join(", ")}`,
  };
}

/**
 * Returns { available, reason, phase: IMPULSE|CORRECTION|UNKNOWN, wave, moveSide, expectedNextSide,
 *           waveEndNearZone, waveEndPrice, fibNearZone[], countHealth, seen, summary }.
 * moveSide = the side driving the current wave; expectedNextSide = the side Engine 22 expects next.
 */
export function readWaveContext({ engine22WaveStrategy = null, zone = null, now = null, seen = null } = {}) {
  const off = (reason, s = seen) => ({ available: false, reason, phase: "UNKNOWN", wave: null, moveSide: null, expectedNextSide: null,
    waveEndNearZone: false, waveEndPrice: null, fibNearZone: [], countHealth: "UNKNOWN", seen: s ?? {}, summary: `Submicro: ${reason.toLowerCase().replace(/_/g, " ")} (volume read alone)` });
  try {
    // Owner card first (current Engine 22 shape: activeWave / direction / legs / levels / killRule).
    const card = readOwnerSubmicroCard({ engine22WaveStrategy, zone, now });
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
