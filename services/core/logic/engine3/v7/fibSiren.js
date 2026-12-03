// Engine 3 v7 — FIB + ZONE SIREN (R1, owner request Dec 2 15:18 AZ). Pure, never throws. HEADS-UP: it never
// makes a candidate, a call, a direction or an entry. Its only effect on a call is the GRADE (spec rule 13):
// while price is IN the band (SIREN) the grading trend is the next wave's direction. A call still needs a
// completed bar showing the defenders winning (Parts 4-5) plus Engine 4.
//
// Reads Engine 22's live fib targets for the current wave from IN-PROCESS data (no network): the
// Submicro card (currentWavelength.ownerNov29LowerDegree.submicro: scenarios.w4AbcBuilding.cTargets,
// the W4 retracement `levels`, early warning, A low, card confluence, decider kill rules), or an
// already-normalized `engine22Fib` (the interface). Missing / stale / unknown shape = OFF with a health flag.
//
// Likely turn zone (config fibSiren): a target with ratio 0.5..1.272 (plus 1.618, 2.0) that falls inside
// the next owner zone ahead or its 15% approach band, or within ~3 pts of a zone edge, the midline or
// another fib / W4 level (near the zone). Stacked levels are counted: more = stronger.
// Bands, in the leg direction: band 1 = the first qualifying target + every level within the tolerance;
// once a completed 10m close goes through band 1, band 2 = the remaining in-zone targets merged with the
// levels between them. States: ARMED (band ahead, price not near) / WATCH (approaching: within 15% of the
// zone width) / SIREN (price in the band: band low - tolerance .. band high) / THROUGH (price below the band or
// the kill level, the 10m close not in yet: no siren, no grade effect) / OFF (no data, count killed: a completed 10m close through a
// kill / invalid level, or Engine 22 marks the count invalid). DOWN leg = LONG turn; UP leg = SHORT (mirror).

import { ENGINE3_V7_CONFIG } from "./engine3V7Config.js";
import { zoneBufferPoints } from "./zoneBuffer.js";

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const toMs = (x) => (typeof x === "number" ? (x < 1e12 ? x * 1000 : x) : Number.isFinite(Date.parse(String(x ?? ""))) ? Date.parse(String(x)) : null);
const fmt = (x) => String(Math.round(x * 100) / 100);

export function normalizeEngine22Fib({ engine22Fib = null, engine22WaveStrategy = null, now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const off = (reason) => ({ available: false, reason });
  try {
    if (!Number.isFinite(now)) return off("NO_EVALUATION_TIME");
    if (engine22Fib && typeof engine22Fib === "object") {
      const asOf = toMs(engine22Fib.asOfMs ?? engine22Fib.asOf);
      if (asOf === null || asOf > now) return off("ENGINE22_FIB_TIME_INVALID_OR_FUTURE");
      if (now - asOf > config.fibSiren.maxAgeMs) return off("ENGINE22_FIB_STALE");
      if (toMs(engine22Fib.fromMs) !== null && toMs(engine22Fib.fromMs) > now) return off("ENGINE22_FIB_CARD_FROM_THE_FUTURE");
      const leg = String(engine22Fib.legDirection ?? "").toUpperCase();
      const targets = (engine22Fib.targets ?? []).map((t) => ({ ratio: num(t.ratio), price: num(t.price), label: t.label ?? `fib ${t.ratio}` })).filter((t) => t.ratio !== null && t.price !== null);
      if (!["UP", "DOWN"].includes(leg) || !targets.length) return off("ENGINE22_FIB_SHAPE_UNKNOWN");
      return { available: true, reason: "ENGINE22_FIB_NORMALIZED_INPUT", legDirection: leg, wave: engine22Fib.wave ?? null, targets,
        refs: (engine22Fib.refs ?? []).map((r) => ({ price: num(r.price), label: r.label ?? "ref" })).filter((r) => r.price !== null),
        kills: (engine22Fib.kills ?? []).map((k) => ({ price: num(k.price), when: k.when, id: k.id ?? null })).filter((k) => k.price !== null && ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(k.when)),
        fromMs: toMs(engine22Fib.fromMs), countInvalid: engine22Fib.countInvalid === true };
    }
    const m = engine22WaveStrategy?.currentWavelength?.ownerNov29LowerDegree?.submicro;
    const s1 = m?.scenarios?.w4AbcBuilding, cT = s1?.cTargets;
    if (!m || !Array.isArray(cT?.levels) || !cT.levels.length) return off("ENGINE22_FIB_NOT_IN_SNAPSHOT");
    const method = String(cT.fibMethod ?? "");
    const leg = /C_DOWN/.test(method) ? "DOWN" : /C_UP/.test(method) ? "UP" : null;
    if (!leg) return off("ENGINE22_FIB_SHAPE_UNKNOWN");
    const refs = [
      ...(Array.isArray(m.levels) ? m.levels : []).map((l) => ({ price: num(l.price), label: `W4 ${num(l.ratio)}` })),
      { price: num(m.earlyWarning), label: "owner early warning" },
      { price: num(m.w4FirstLow?.price), label: "A low" },
      ...(Array.isArray(cT.confluence) ? cT.confluence : []).map((c) => ({ price: num(c.price), label: c.label ?? "card confluence" })),
    ].filter((r) => r.price !== null);
    const kills = (Array.isArray(m.scenarios?.decider?.rules) ? m.scenarios.decider.rules : [])
      .map((r) => ({ price: num(r.price), when: /^CLOSE_BELOW/.test(r.id ?? "") ? "CLOSE_BELOW" : /^CLOSE_ABOVE/.test(r.id ?? "") ? "CLOSE_ABOVE" : null, id: r.id }))
      .filter((k) => k.price !== null && k.when);
    if (num(m.hardFloor?.price) !== null && !kills.some((k) => k.price === num(m.hardFloor.price))) kills.push({ price: num(m.hardFloor.price), when: "CLOSE_BELOW", id: "HARD_FLOOR" });
    const b = m.w4BHigh;
    const pub = toMs(b?.publishFromUtc ?? s1?.bOwner?.publishFromUtc ?? m.publishFromUtc);
    if (pub !== null && pub > now) return off("ENGINE22_FIB_CARD_FROM_THE_FUTURE");
    const bEnd = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.dateAz ?? "")) && /^\d{1,2}:\d{2}/.test(String(b?.timeAz ?? ""))
      ? Date.parse(`${b.dateAz}T${String(b.timeAz).padStart(5, "0").slice(0, 5)}:00-07:00`) + 10 * 60000 : null;
    if (bEnd !== null && bEnd > now) return off("ENGINE22_FIB_CARD_FROM_THE_FUTURE"); // replay-safe: no later card
    return { available: true, reason: "ENGINE22_SUBMICRO_CARD_IN_PROCESS", legDirection: leg, wave: m.w4ActiveSubwave ?? "C",
      targets: cT.levels.map((l) => ({ ratio: num(l.ratio), price: num(l.price), label: `C ${Number(l.ratio).toFixed(3)}` })).filter((t) => t.ratio !== null && t.price !== null),
      refs, kills, fromMs: bEnd, countInvalid: /INVALID/.test(String(m.ownerCountStatus ?? "")) };
  } catch {
    return off("ENGINE22_FIB_READ_ERROR_IGNORED");
  }
}

export function buildFibSiren({ fib = null, zones = [], price = null, bars10m = [], now = null, config = ENGINE3_V7_CONFIG } = {}) {
  const c = config.fibSiren;
  const base = { state: "OFF", notACall: true, health: fib?.available ? "OK" : "ENGINE22_FIB_UNAVAILABLE", reason: fib?.reason ?? "NO_ENGINE22_FIB" };
  try {
    if (!fib?.available) return base;
    const turn = fib.legDirection === "DOWN" ? "LONG" : "SHORT";
    const out = { ...base, turnDirection: turn, wave: fib.wave };
    if (fib.countInvalid) return { ...out, reason: "ENGINE22_COUNT_INVALID" };
    const done = bars10m.filter((b) => b.closeTimeMs <= now && (!Number.isFinite(fib.fromMs) || b.startMs >= fib.fromMs));
    const kill = fib.kills.find((k) => done.some((b) => (k.when === "CLOSE_BELOW" ? b.close < k.price : b.close > k.price)));
    if (kill) return { ...out, reason: "COUNT_KILLED_10M_CLOSE", kill };
    const p = num(price);
    if (p === null) return { ...out, reason: "NO_AS_OF_PRICE" };
    // Work in the DOWN-leg view (UP = mirrored prices).
    const D = fib.legDirection === "DOWN", v = (x) => (D ? x : -x);
    const zs = zones.filter((z) => z && num(z.low) !== null && num(z.high) !== null).map((z) => {
      const lo = Math.min(v(z.low), v(z.high)), hi = Math.max(v(z.low), v(z.high)), w = hi - lo;
      return { lo, hi, mid: (lo + hi) / 2, w, band: zoneBufferPoints(w, config.location.bandPctOfWidth, config.location.bandMinPoints), raw: { low: z.low, high: z.high } };
    }).filter((z) => z.w > 0);
    const P = v(p);
    const tol = c.confluenceTolPts;
    const near = (a, b) => Math.abs(a - b) <= tol + 1e-9;
    const tg = fib.targets.map((t) => ({ ...t, v: v(t.price) }));
    const refs = fib.refs.map((r) => ({ ...r, v: v(r.price) }));
    const ratioOk = (r) => (r >= c.turnRatioMin - 1e-9 && r <= c.turnRatioMax + 1e-9) || c.turnExtraRatios.some((x) => Math.abs(x - r) < 1e-9);
    const lvOf = (zone) => [{ v: zone.hi, label: D ? "zone top" : "zone bottom" }, { v: zone.mid, label: "midline" }, { v: zone.lo, label: D ? "zone bottom" : "zone top" }];
    const qualify = (zone) => {
      const inZone = (x) => x >= zone.lo && x <= zone.hi + zone.band;
      const others = (t) => [...lvOf(zone), ...refs, ...tg.filter((x) => x !== t)];
      return tg.filter((t) => ratioOk(t.ratio) && (inZone(t.v) || (t.v >= zone.lo - tol && t.v <= zone.hi + zone.band + tol && others(t).some((o) => near(o.v, t.v)))))
        .sort((a, b) => b.v - a.v);
    };
    // The next owner zone ahead in the leg direction that carries a target (the one price is in first).
    const ahead = zs.filter((z) => z.lo < P).sort((a, b) => b.hi - a.hi);
    const zone = ahead.find((z) => qualify(z).length);
    if (!ahead.length) return { ...out, reason: "NO_OWNER_ZONE_AHEAD" };
    if (!zone) return { ...out, reason: "NO_FIB_TARGET_AT_THE_ZONE", zone: ahead[0].raw };
    const Q = qualify(zone);
    const zoneLv = lvOf(zone);
    const all = [...zoneLv, ...refs, ...tg];
    const dedupe = (xs) => { const m = new Map(); for (const x of xs) if (!m.has(x.v)) m.set(x.v, x); return [...m.values()]; }; // one level per price (zone levels first)
    const mk = (stage, lv) => ({ stage, levels: lv.sort((x, y) => y.v - x.v), lo: Math.min(...lv.map((x) => x.v)), hi: Math.max(...lv.map((x) => x.v)) });
    // Band 1: the first qualifying target + every level within the tolerance of it (kill levels are never in `all`).
    const bands = [mk(1, dedupe(all.filter((x) => near(x.v, Q[0].v))))];
    const rest = Q.slice(1).filter((t) => t.v < bands[0].lo);
    if (rest.length && c.mergeLaterTargets) {
      // Later band: the remaining in-zone targets merged with the levels between them.
      const lo = Math.min(...rest.map((t) => t.v)), hi = Math.max(...rest.map((t) => t.v));
      bands.push(mk(2, dedupe(all.filter((x) => x.v >= lo - tol - 1e-9 && x.v <= hi + tol + 1e-9 && x.v < bands[0].lo))));
    } else rest.forEach((t, i) => bands.push(mk(i + 2, dedupe(all.filter((x) => near(x.v, t.v) && x.v < bands[0].lo)))));
    // "The band fails": a completed 10m close through it (in the leg direction) moves to the next band.
    const failed = (b) => done.some((x) => v(x.close) < b.lo);
    const band = bands.find((b) => !failed(b));
    if (!band) return { ...out, reason: "ALL_FIB_BANDS_FAILED", zone: zone.raw };
    const approach = c.approachPctOfWidth * zone.w;
    // Bounded both sides (Sentinel #519 finding 3): below the band (or below a kill level) before the 10m close
    // confirms it = THROUGH: no siren, no grade effect.
    const belowKill = fib.kills.some((k) => (D ? k.when === "CLOSE_BELOW" : k.when === "CLOSE_ABOVE") && P < v(k.price));
    const state = belowKill || P < band.lo - tol - 1e-9 ? "THROUGH" : P <= band.hi + 1e-9 ? "SIREN" : P - band.hi <= approach ? "WATCH" : "ARMED";
    const lo = D ? band.lo : -band.hi, hi = D ? band.hi : -band.lo;
    const levels = band.levels.map((x) => ({ label: x.label, price: D ? x.v : -x.v }));
    const reasons = levels.map((x) => `${x.label} ${fmt(x.price)}`).join("; ");
    return {
      ...out, state, reason: { ARMED: "BAND_AHEAD_NOT_NEAR_YET", WATCH: "APPROACHING_THE_BAND", SIREN: "PRICE_IN_THE_BAND",
        THROUGH: belowKill ? "BELOW_KILL_LEVEL_WAITING_FOR_10M_CLOSE" : "THROUGH_THE_BAND_WAITING_FOR_10M_CLOSE" }[state],
      stage: band.stage, band: { low: lo, high: hi }, levels, confluences: levels.length, strong: levels.length >= c.strongMinLevels,
      zone: zone.raw, kills: fib.kills,
      text: state === "ARMED" || state === "THROUGH" ? null : `${turn} forming at ${fmt(lo)}-${fmt(hi)}: ${reasons}${state === "SIREN" ? " (price in the band)" : ""}`,
    };
  } catch (e) {
    return { ...base, state: "OFF", health: "FIB_SIREN_ERROR_IGNORED", reason: String(e?.message ?? e).slice(0, 120) };
  }
}

export default buildFibSiren;
