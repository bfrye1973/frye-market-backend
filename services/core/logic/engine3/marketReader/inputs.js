// Engine 3 MARKET READER — the exact numbers it reads (owner Dec 11 2026 10:58–11:00 AZ: "create an ai developer to just
// read this [the cockpit]... C top might be done then u look at dashboard and confirms it"; owner: Engine 3 owns it,
// customized for Engines 3 and 4; every 10 minutes, all ES futures hours). Pure: the caller fetches.
// Sources (this server): Engine 25 full dashboard, the ES market meter, the 1h live feed, and the strategy snapshot
// (new Engine 3 record, Engine 4 v8, Engine 22 Submicro card as Engine 3 reads it). Never a trade input.

import { marketFromEngine25 } from "../picture/market.js";

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r1 = (x) => (fin(x) ? Math.round(x * 10) / 10 : null);
const words = (s) => (s ? String(s).toLowerCase().replace(/_/g, " ") : null);

/** The cockpit numbers in one flat object (null = not available). */
export function marketFacts({ e25 = null, meter = null, hourly = null, nowMs = Date.now() } = {}) {
  const base = marketFromEngine25(e25, meter, { nowMs }) ?? null;
  const zc = e25?.zoneClassification?.inputs ?? {};
  const al = e25?.marketInternals?.alignment ?? {};
  const nS = e25?.narratorEvidence?.sectors ?? {};
  const hm = hourly?.metrics ?? {};
  // The cockpit's own numbers (owner screenshot Dec 11): BREADTH 80% ADV and STOCK VOLUME 85% BUY are Engine 25's 1h
  // reads (distributionPressure.tactical1h), DISTRIBUTION 82% is its raw pressure (4h structural).
  const dp = e25?.participationArtifact?.participation?.distributionPressure ?? {};
  const t1h = dp.tactical1h ?? {};
  // meter.lights is keyed by timeframe ({ "10m": {label, score, state}, "1h": …, "1d": … }).
  const lights = meter?.lights && typeof meter.lights === "object" ? Object.entries(meter.lights) : [];
  return {
    schema: "engine3.marketReader.facts.v1",
    asOfMs: nowMs,
    engine25At: e25?.generatedAtUtc ?? null, engine25AgeMin: base?.ageMin ?? null,
    hourlyAt: hourly?.updated_at_utc ?? null,
    esMaster: r1(num(meter?.master?.score)),
    esMasterState: meter?.master?.state ?? null,
    meterLights: ["10m", "30m", "1h", "4h", "1d"].map((tf) => {
      const l = lights.find(([k]) => k === tf)?.[1];
      return l && l.ok !== false ? { name: tf, score: r1(num(l.score)), state: l.state ?? null } : null;
    }).filter(Boolean),
    marketHealth: base?.marketHealth ?? { score: null, label: null },
    breadthToday: base?.breadth ?? null,
    stockVolumeToday: base?.stockVolume ?? null,
    distribution: { pressurePct: r1(num(dp.rawPressure)), label: dp.pressureLabel ?? null, state: words(dp.integratedState) },
    cockpit1h: { breadthAdvPct: r1(num(t1h.advancingBreadthPct)), volumeBuyPct: r1(num(t1h.advancingVolumeSharePct)) },
    sectors: { ...(base?.sectors ?? {}), oneHourState: words(nS.oneHourState), fourHourState: words(nS.fourHourState), oneHourWeak: num(zc.sector1hWeakSectors), fourHourRiskOnPct: num(zc.sector4hRiskOnPct) },
    newHighs1h: num(zc.sector1hNh), newLows1h: num(zc.sector1hNl), netHighsLowsToday: base?.netHighsLows ?? null,
    alignment: { oneHour: words(al.oneHour), fourHour: words(al.fourHour) },
    hour: {
      breadthPct: r1(num(hm.breadth_1h_pct)), trendStrengthPct: r1(num(hm.trend_strength_1h_pct)), momentumPct: r1(num(hm.momentum_1h_pct)),
      squeezePct: r1(num(hm.squeeze_1h_pct)), ema10PosturePct: r1(num(hm.ema10_posture_1h_pct)),
      sectorsRisingPct: r1(num(hourly?.hourly?.sectorDirection1h?.risingPct)), riskOnPct: r1(num(hourly?.hourly?.riskOn1h?.riskOnPct)),
    },
    zoneClassification: base?.zoneClassification ?? null,
  };
}

/** What Engines 3 / 4 / 22 say right now, from the strategy snapshot node (intraday_scalp@10m). */
export function engineFacts(node = null) {
  const r = node?.confluence?.context?.reaction?.engine3Next ?? null;
  const v8 = node?.confluence?.context?.volume?.engine4V8 ?? null;
  const z = r?.zone ?? null;
  return {
    price: num(r?.price),
    zone: z ? { low: num(z.low), high: num(z.high), midline: num(z.midline) } : null,
    priceInZoneOrBuffer: r?.priceInZoneOrBand === true,
    engine3: r ? { state: r.state ?? null, winning: r.winning ?? null, go: r.go ? { side: r.go.side, signal: r.go.signal, startMs: r.go.startMs } : null,
      negotiation: r.alerts?.negotiation?.active === true, healthy: r.health?.ok !== false } : null,
    engine4: v8 ? { side: v8.side ?? null, state: v8.state ?? null, developingSide: v8.developingSide ?? null } : null,
    engine22Submicro: r?.engine22Card?.text ?? null,
    engine6: node?.permission?.paper ? { allowed: node.permission.paper.allowed === true, engine3Source: node.permission.paper.engine3Source ?? null } : null,
  };
}

/** Change since the last facts (only numbers that moved). */
export function changesSince(prev, cur) {
  if (!prev) return [];
  const out = [];
  const pairs = [["ES master", prev.esMaster, cur.esMaster], ["market health", prev.marketHealth?.score, cur.marketHealth?.score],
    ["breadth today % up", prev.breadthToday?.upPct, cur.breadthToday?.upPct], ["stock volume today % rising", prev.stockVolumeToday?.buyPct, cur.stockVolumeToday?.buyPct],
    ["distribution %", prev.distribution?.pressurePct, cur.distribution?.pressurePct], ["1h breadth advancing %", prev.cockpit1h?.breadthAdvPct, cur.cockpit1h?.breadthAdvPct], ["1h stock volume rising %", prev.cockpit1h?.volumeBuyPct, cur.cockpit1h?.volumeBuyPct], ["1h breadth %", prev.hour?.breadthPct, cur.hour?.breadthPct],
    ["1h trend strength %", prev.hour?.trendStrengthPct, cur.hour?.trendStrengthPct], ["1h momentum %", prev.hour?.momentumPct, cur.hour?.momentumPct],
    ["1h new highs", prev.newHighs1h, cur.newHighs1h], ["1h new lows", prev.newLows1h, cur.newLows1h]];
  for (const [label, a, b] of pairs) if (fin(a) && fin(b) && a !== b) out.push(`${label} ${a} → ${b} (${b > a ? "+" : ""}${r1(b - a)})`);
  if (prev.alignment?.oneHour !== cur.alignment?.oneHour && cur.alignment?.oneHour) out.push(`1h alignment ${prev.alignment?.oneHour ?? "?"} → ${cur.alignment.oneHour}`);
  return out;
}

/** The facts as plain lines for the AI (every number it may use is here). */
export function factLines(m, e, changes = [], priceStory = []) {
  const L = [];
  const p = (label, v, unit = "") => (v !== null && v !== undefined ? L.push(`- ${label}: ${v}${unit}`) : null);
  L.push("COCKPIT (exact):");
  p("ES master meter (0–100, under 50 = bear side)", m.esMaster != null ? `${m.esMaster}${m.esMasterState ? ` (${m.esMasterState})` : ""}` : null);
  p("Market health /100", m.marketHealth?.score != null ? `${m.marketHealth.score} (${words(m.marketHealth.label) ?? "?"})` : null);
  if (m.breadthToday?.upPct !== null && m.breadthToday?.upPct !== undefined) p("Breadth today so far", `${m.breadthToday.upPct}% of stocks up (${m.breadthToday.advancing} up / ${m.breadthToday.declining} down)`);
  p("Breadth last hour (cockpit BREADTH)", m.cockpit1h?.breadthAdvPct != null ? `${m.cockpit1h.breadthAdvPct}% of stocks advancing` : null);
  p("Breadth last hour (1h feed)", m.hour?.breadthPct, "%");
  p("Stock volume last hour (cockpit STOCK VOLUME)", m.cockpit1h?.volumeBuyPct != null ? `${m.cockpit1h.volumeBuyPct}% in rising stocks` : null);
  if (m.stockVolumeToday?.buyPct != null) p("Stock volume today so far", `${m.stockVolumeToday.buyPct}% in rising stocks`);
  p("Distribution (selling pressure, 4h structural; cockpit DISTRIBUTION)", m.distribution?.pressurePct != null ? `${m.distribution.pressurePct}% (${words(m.distribution.label) ?? "?"}${m.distribution.state ? `, ${m.distribution.state}` : ""})` : null);
  p("Sectors", m.sectors?.strong != null ? `${m.sectors.strong} strong / ${m.sectors.weak} weak; ${m.sectors.oneHourState ?? "1h ?"}; ${m.sectors.fourHourState ?? "4h ?"}` : null);
  p("Sectors rising last hour", m.hour?.sectorsRisingPct, "%");
  p("New highs / new lows last hour", fin(m.newHighs1h) ? `${m.newHighs1h} / ${m.newLows1h}` : null);
  p("Net new highs minus lows today", m.netHighsLowsToday);
  p("1h trend strength", m.hour?.trendStrengthPct, "%");
  p("1h momentum", m.hour?.momentumPct, "%");
  p("1h squeeze expansion", m.hour?.squeezePct, "%");
  p("1h risk-on", m.hour?.riskOnPct, "%");
  p("Alignment ES vs broad market", m.alignment?.oneHour ? `1h ${m.alignment.oneHour}; 4h ${m.alignment.fourHour ?? "?"}` : null);
  for (const l of m.meterLights || []) p(`ES meter ${l.name}`, l.score !== null ? `${l.score}${l.state ? ` (${l.state})` : ""}` : l.state);
  if (fin(m.engine25AgeMin)) L.push(`- Engine 25 numbers are ${m.engine25AgeMin} min old.`);
  L.push("", "CHANGE SINCE THE LAST READ (10 min ago):", ...(changes.length ? changes.map((c) => `- ${c}`) : ["- first read or nothing moved"]));
  L.push("", "ES AND THE ENGINES (exact):");
  p("ES price", e.price);
  if (e.zone) p("Zone price is at", `${e.zone.low}–${e.zone.high}, midline ${e.zone.midline}${e.priceInZoneOrBuffer ? " (price in the zone or its buffer)" : " (price not in the zone or its buffer)"}`);
  if (e.engine3) p("Engine 3 (price action, live)", `${e.engine3.state}; winning ${e.engine3.winning}${e.engine3.go ? `; GO ${e.engine3.go.side} (${e.engine3.go.signal})` : ""}${e.engine3.negotiation ? "; negotiation at the midline" : ""}${e.engine3.healthy ? "" : "; data not healthy"}`);
  if (e.engine4) p("Engine 4 (volume at the zone)", `${e.engine4.state ?? "?"}; side ${e.engine4.side ?? "none"}${e.engine4.developingSide ? `; developing ${e.engine4.developingSide}` : ""}`);
  p("Engine 22 Submicro card (owner may still be correcting it today)", e.engine22Submicro);
  if (priceStory.length) L.push("", "ES PRICE ACTION (exact, from the chart job):", ...priceStory.map((s) => `- ${s}`));
  return L;
}
