// Engine 7 is the single sizing owner (docs/engines/ENGINE7.md). Ported to Engine 7 v3 on Dec 20 2026:
// the forced-3 data-collection mode and the $1,000 budget were retired by the owner; the protections
// this file guards (sizing never depends on upstream permission; bad geometry -> no size; the
// compatibility view never recalculates) are unchanged.
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildEngine7SizingPreviewV3,
  buildEngine7PositionSizingCompatibilityV3,
} from "../logic/engine7/v3/buildEngine7Sizing.js";
import { ES_PAPER_RISK_CONFIG } from "../config/paperRiskConfig.js";

const geometry = (overrides = {}) => ({
  strategyId: "intraday_scalp@10m",
  symbol: "ES",
  direction: "SHORT",
  candidateId: "E26C-1216",
  zoneId: "E26Z-1216",
  proposedEntryPrice: 7600,
  proposedStopPrice: 7605,
  proposedStopDistancePoints: 5,
  proposedTargets: [],
  snapshotTime: "2026-09-28T19:16:00.000Z",
  ...overrides,
});

test("SHORT sizing succeeds without setup metadata or upstream requalification", () => {
  const out = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: geometry({
      laneId: null,
      setupClass: null,
      setupGrade: null,
      identitySetupKey: null,
      candidateIdentityVersion: null,
    }),
    engine6PaperPermission: { decision: "WAIT", allowed: false, planningAllowed: false },
    engine27MinuteReadiness: {
      readiness: {
        reactionReady: false,
        participationReady: false,
        permissionReady: false,
        plannerReady: false,
        invalidated: true,
      },
    },
    riskConfig: ES_PAPER_RISK_CONFIG,
  });

  assert.equal(out.status, "FINAL_SIZE_READY");
  assert.equal(out.allowed, true);
  assert.equal(out.executableSizing, true);
  assert.equal(out.finalContracts, 3); // 5 pts <= 40
  assert.equal(out.finalSizingMode, "RISK40");
  assert.equal(out.blockers.length, 0);
});

test("the owner's 40-point rule controls quantity (no budget)", () => {
  const over = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: geometry({ proposedStopPrice: 7650.25, proposedStopDistancePoints: 50.25 }),
    riskConfig: ES_PAPER_RISK_CONFIG,
  });
  assert.equal(over.finalContracts, 1);
  assert.equal(over.productionRiskSupportedContracts, 1);
  assert.equal(over.finalProductionContracts, 1);
  assert.equal(over.status, "FINAL_SIZE_READY");
  assert.equal(over.riskBudgetDollars, null);
});

test("genuine sizing geometry failure still returns zero", () => {
  const out = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: geometry({ proposedStopPrice: 7595 }),
    riskConfig: ES_PAPER_RISK_CONFIG,
  });

  assert.equal(out.finalContracts, 0);
  assert.equal(out.allowed, false);
  assert.equal(out.executableSizing, false);
  assert.equal(out.status, "SIZING_GEOMETRY_INVALID");
  assert.ok(out.blockers.includes("ENGINE7_STOP_DIRECTION_INVALID_FOR_SIZING"));
});

test("compatibility publication does not recalculate size", () => {
  const sizing = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: geometry(),
    riskConfig: ES_PAPER_RISK_CONFIG,
  });

  const view = buildEngine7PositionSizingCompatibilityV3({
    engine7Sizing: sizing,
    engine9OfficialManagementPlan: {
      planId: "E9P-1216",
      candidateId: "E26C-1216",
      zoneId: "E26Z-1216",
      strategyId: "intraday_scalp@10m",
      symbol: "ES",
      direction: "SHORT",
      setupType: "TEST",
      snapshotTime: "2026-09-28T19:16:00.000Z",
      officialEntryPrice: 7600,
      officialStopPrice: 7605,
      officialStopDistancePoints: 5,
      planStatus: "OFFICIAL_PLAN_READY",
      managementReady: true,
      official: true,
    },
  });

  assert.equal(view.finalContracts, sizing.finalContracts);
  assert.equal(view.status, sizing.status);
  assert.equal(view.allowed, sizing.allowed);
  assert.equal(view.executableSizing, sizing.executableSizing);
  assert.equal(view.planId, "E9P-1216");
});
