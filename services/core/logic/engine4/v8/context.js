// Engine 4 v8 — wave context (owner rules ENGINE4_CONTEXT_RULES.md §1–2). Pure; never throws.
// Engine 22 Submicro is read every cycle as CONTEXT for what volume means. It never sets
// Engine 4's side; the side still comes only from volume. Missing/stale = volume alone.

import { normalizeEngine22Submicro } from "../../engine3/v7/decision.js";
import { normalizeEngine22Fib } from "../../engine3/v7/fibSiren.js";

const sideOfDir = (d) => (d === "UP" ? "BUYERS" : d === "DOWN" ? "SELLERS" : null);

/**
 * Returns { available, reason, phase: IMPULSE|CORRECTION|UNKNOWN, wave, moveSide, expectedNextSide,
 *           waveEndNearZone, waveEndPrice, fibNearZone[], countHealth, seen, summary }.
 * moveSide = the side driving the current wave; expectedNextSide = the side Engine 22 expects next.
 */
export function readWaveContext({ engine22WaveStrategy = null, zone = null, now = null, seen = null } = {}) {
  const off = (reason, s = seen) => ({ available: false, reason, phase: "UNKNOWN", wave: null, moveSide: null, expectedNextSide: null,
    waveEndNearZone: false, waveEndPrice: null, fibNearZone: [], countHealth: "UNKNOWN", seen: s ?? {}, summary: `Submicro: ${reason.toLowerCase().replace(/_/g, " ")} (volume read alone)` });
  try {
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
