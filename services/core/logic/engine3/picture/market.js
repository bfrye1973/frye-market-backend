// Engine 3 PICTURE — the command-center numbers (owner Dec 10: "do you want to take a pic of this command center"),
// passed to the Chart Reader as exact numbers, never read off a picture. Source: Engine 25 full dashboard
// (/api/v1/engine25/full-dashboard) and the ES market meter (/api/v1/futures/market-meter). Pure: the caller fetches.
// Not point-in-time: Engine 25 keeps no history here, so the picture job saves these numbers with every picture.

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (fin(Number(x)) && x !== null && x !== "" ? Number(x) : null);
const pct = (a, b) => (fin(a) && fin(b) && a + b > 0 ? Math.round((a / (a + b)) * 100) : null);
const ev = (block, label) => (Array.isArray(block?.evidence) ? block.evidence.find((e) => e.label === label)?.value ?? null : null);

export function marketFromEngine25(e25, meter = null, { nowMs = Date.now() } = {}) {
  if (!e25 || e25.ok === false) return null;
  const part = e25.participationArtifact?.participation || {};
  const vol = part.stockVolume?.intraday || {};
  const nP = e25.narratorEvidence?.participation || {}, nS = e25.narratorEvidence?.sectors || {};
  const up = num(ev(nP, "advancingCount")), down = num(ev(nP, "decliningCount"));
  const strong = ev(nS, "oneHourStrongSectors"), weak = ev(nS, "oneHourWeakSectors");
  const generatedMs = Date.parse(e25.generatedAtUtc || "") || null;
  const m = {
    schema: "engine3.picture.market.v1", source: "engine25.full-dashboard + futures.market-meter",
    generatedAt: e25.generatedAtUtc ?? null, ageMin: generatedMs ? Math.round((nowMs - generatedMs) / 60000) : null,
    marketHealth: { score: num(e25.headline?.score), label: e25.headline?.label ?? null },
    esMaster: { score: num(meter?.master?.score) },
    breadth: { advancing: up, declining: down, upPct: pct(up, down), state: nP.canonicalState ?? part.breadth?.label ?? null, direction: nP.direction ?? null },
    stockVolume: { buyPct: pct(num(vol.advancingVolume), num(vol.decliningVolume)), coveragePct: num(vol.coveragePct) },
    distribution: { score: num(part.distributionPressure?.score), label: part.distributionPressure?.label ?? null },
    sectors: {
      strong: Array.isArray(strong) ? strong.length : null, weak: Array.isArray(weak) ? weak.length : null,
      state: nS.combinedState ?? e25.sectorBreadth?.combinedRead?.label ?? null, direction: nS.direction ?? null,
    },
    netHighsLows: num(part.breadth?.inputs?.intraday?.totalNetHighsLows),
    zoneClassification: e25.zoneClassification?.finalZoneClassification?.label ?? null,
  };
  m.story = storyOf(m);
  return m;
}

function storyOf(m) {
  const L = [];
  const age = fin(m.ageMin) ? ` (Engine 25, ${m.ageMin} min old)` : "";
  if (fin(m.marketHealth.score)) L.push(`Market health ${m.marketHealth.score}/100 — ${m.marketHealth.label ?? "?"}${age}.`);
  if (fin(m.breadth.upPct)) L.push(`Breadth today so far: ${m.breadth.upPct}% of stocks up, ${100 - m.breadth.upPct}% down (${m.breadth.advancing} up / ${m.breadth.declining} down).`);
  if (fin(m.stockVolume.buyPct)) L.push(`Stock volume today so far: ${m.stockVolume.buyPct}% in rising stocks, ${100 - m.stockVolume.buyPct}% in falling stocks.`);
  if (m.distribution.label) L.push(`Distribution (selling pressure): ${String(m.distribution.label).toLowerCase().replace(/_/g, " ")}.`);
  if (fin(m.sectors.strong) || m.sectors.state) L.push(`Sectors: ${fin(m.sectors.strong) ? `${m.sectors.strong} strong, ${m.sectors.weak} weak; ` : ""}${String(m.sectors.state ?? "").toLowerCase().replace(/_/g, " ")}.`);
  if (fin(m.netHighsLows)) L.push(`Net new highs minus new lows: ${m.netHighsLows}.`);
  if (fin(m.esMaster.score)) L.push(`ES master meter: ${Math.round(m.esMaster.score)}/100.`);
  return L;
}
