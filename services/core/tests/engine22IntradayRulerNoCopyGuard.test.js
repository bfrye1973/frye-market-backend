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
