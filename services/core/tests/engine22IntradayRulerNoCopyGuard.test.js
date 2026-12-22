// Guard, WAVE_RULES P3 Intraday ruler (3) "No copying" (owner 12/22 10:50 AZ: "Whoever did the micro fibs did not do the intraday fibs.
// They did the long-term fibs."). From the micro-intraday-ruler-20261222 switch on, no Micro or Submicro card may share a box price with
// the Minute card (the 12/22 07:10 Micro A card copied the Minute (ii) boxes). Live anchors file; hourly for three days after the switch.
import test from "node:test";
import assert from "node:assert/strict";
import {loadOwnerAnchors, MICRO_INTRADAY_RULER_1222_DECISION_ID} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";

const A = loadOwnerAnchors();
const T = Date.parse(A.document.policyDecisions.find(d => d.id === MICRO_INTRADAY_RULER_1222_DECISION_ID).effectiveFromUtc);
const prices = c => (Array.isArray(c?.levels) ? c.levels : []).map(l => l?.price).filter(p => typeof p === "number" && Number.isFinite(p));

test("no Micro / Submicro card shares its box prices with the Minute card (from the intraday-ruler switch on)", () => {
  for (let t = T; t <= T + 72 * 3600000; t += 3600000) {
    const c = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t, ownerAnchors: A});
    const minute = new Set(prices(c?.minute));
    if (!minute.size) continue;
    for (const d of ["micro", "submicro"]) {
      const shared = prices(c?.[d]).filter(p => minute.has(p));
      assert.deepEqual(shared, [], `${d} shares Minute box prices ${shared.join(", ")} at ${new Date(t).toISOString()}`);
    }
  }
});

test("the guard catches a copy (a card built on the Minute ruler)", () => {
  const c = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: T - 60000, ownerAnchors: A});
  const minute = new Set(prices(c.minute));
  assert.ok(prices(c.micro).some(p => minute.has(p)), "before the switch the 07:10 Micro card copied the Minute boxes");
});

// E8 (owner 12/22 12:22 AZ): the bot-driven Submicro card measures only Submicro swings (P3 intraday ruler): it never shares a box price
// with the Micro or Minute card, and its ruler leg is smaller than the Micro wave (198.50 pts).
import {buildBotDrivenCardV1} from "../logic/engine22/lanes/botDrivesCardsV1.js";
import {closedBarsV1} from "../logic/engine22/lanes/buildTwoLaneCardsV1.js";
test("bot-driven Submicro boxes never copy the Micro / Minute boxes and use a Submicro-size ruler", () => {
  const now = Date.parse("2026-12-22T19:40:00Z"), t0 = Date.parse("2026-12-21T14:30:00Z");
  const c = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: now, ownerAnchors: A});
  const tk = v => Math.round(v / 0.25) * 0.25;
  for (const legs of [[[7370.75, 7280.5, 10], [7280.5, 7323, 6], [7323, 7265, 8]], [[7370.75, 7280.5, 10], [7280.5, 7323, 6], [7323, 7265, 8], [7265, 7300, 5], [7300, 7280, 4]]]) {
    const bars = [];
    let t = t0;
    for (const [a, b, n] of legs) for (let j = 0; j < n; j++) { const p0 = tk(a + (b - a) * j / n), p1 = tk(a + (b - a) * (j + 1) / n);
      bars.push({time: t / 1000, high: Math.max(p0, p1), low: Math.min(p0, p1), close: p1}); t += 600000; }
    const r = buildBotDrivenCardV1({ownerCard: c.submicro, degree: "submicro", bars: closedBarsV1(bars, t + 60000), nowMs: t + 60000, k: 63.75});
    assert.equal(r.summary.drivenByBot, true);
    const parent = new Set([...prices(c.micro), ...prices(c.minute)]);
    const shared = prices(r.card).filter(p => parent.has(p));
    assert.deepEqual(shared, [], `bot Submicro (${r.card.activeWave}) shares ${shared.join(", ")}`);
    const leg = r.card.botDriven.ruler.legPts;
    if (leg !== null) assert.ok(leg < 198.5, `ruler ${leg} pts is not a Submicro swing`);
  }
});
