// Engine 7 v3 shadow record (#987): never decides trades, flags only unexpected differences.
import test from "node:test";
import assert from "node:assert/strict";
import { buildEngine7V3Shadow } from "../logic/engine7/v3/engine7V3Shadow.js";
import { buildEngine7ProposedSizingPreview as v2 } from "../logic/engine7/v2/buildProposedSizingPreview.js";
import { ES_PAPER_RISK_CONFIG as MES } from "../config/paperRiskConfig.js";

const T = "2026-12-19T00:00:00.000Z";
const geometry = { strategyId: "intraday_scalp@10m", symbol: "ES", direction: "SHORT", proposedEntryPrice: 7106, proposedStopPrice: 7148, proposedStopDistancePoints: 42, candidateId: "C1", snapshotTime: T };

test("matches live v2 on a real Strategy 1 geometry; never decides trades", () => {
  const inputs = { engine26ProposedGeometry: geometry, riskConfig: MES, snapshotTime: T };
  const r = buildEngine7V3Shadow({ inputs, v2Preview: v2(inputs), env: {} });
  assert.equal(r.decidesTrades, false);
  assert.equal(r.matchesLive, true, JSON.stringify(r.differences));
  assert.equal(r.live.finalContracts, 3);
  assert.equal(r.v3.finalContracts, 3);
  assert.equal(r.v3.plannedRisk40.contracts, 1);
});

test("no geometry: the no-$50 change is deliberate, not a mismatch", () => {
  const inputs = { engine26ProposedGeometry: null, riskConfig: MES, snapshotTime: T };
  const r = buildEngine7V3Shadow({ inputs, v2Preview: v2(inputs), env: {} });
  assert.equal(r.matchesLive, true);
  assert.deepEqual(r.deliberateDifferences, ["dollarsPerPoint"]);
});

test("a real difference is reported", () => {
  const inputs = { engine26ProposedGeometry: geometry, riskConfig: MES, snapshotTime: T };
  const fake = { ...v2(inputs), finalContracts: 2 };
  const r = buildEngine7V3Shadow({ inputs, v2Preview: fake, env: {} });
  assert.equal(r.matchesLive, false);
  assert.ok(r.differences.includes("finalContracts"));
});

test("off switch and never throws", () => {
  assert.equal(buildEngine7V3Shadow({ inputs: {}, v2Preview: {}, env: { ENGINE7_V3_SHADOW_DISABLED: "1" } }), null);
  const r = buildEngine7V3Shadow({ inputs: { engine26ProposedGeometry: { get strategyId() { throw new Error("boom"); } } }, v2Preview: {}, env: {} });
  assert.equal(r.decidesTrades, false);
  assert.ok(r.error);
});
