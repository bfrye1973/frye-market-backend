// Engine 7 v3 — rule sheet tests (docs/engines/ENGINE7.md, owner-approved Dec 19 2026; #987).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  sizeStrategy1Trade,
  readRiskConfig,
  SIZING_RULE,
  SIZING_BASIS,
} from "../logic/engine7/v3/sizingRules.js";
import {
  buildEngine7SizingPreviewV3,
  buildEngine7PositionSizingCompatibilityV3,
} from "../logic/engine7/v3/buildEngine7Sizing.js";
import {
  buildEngine7ProposedSizingPreview as v2Preview,
  buildEngine7PositionSizingCompatibility as v2Compat,
} from "../logic/engine7/v2/buildProposedSizingPreview.js";
import { ES_PAPER_RISK_CONFIG as MES } from "../config/paperRiskConfig.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const T = "2026-12-19T00:00:00.000Z";

const actual = (direction, entryPrice, stopPrice, over = {}) =>
  sizeStrategy1Trade({
    direction,
    entryPrice,
    stopPrice,
    riskConfig: MES,
    rule: SIZING_RULE.RISK40,
    basis: SIZING_BASIS.ACTUAL,
    ...over,
  });

// ---------------------------------------------------------------- RISK40 rule table (§2)

test("RISK40 boundary table, both directions, market and limit", () => {
  const cases = [
    ["LONG", 999.75, 960, 39.75, 3],
    ["LONG", 1000, 960, 40, 3],
    ["LONG", 1000.25, 960, 40.25, 1],
    ["SHORT", 1005.25, 1045, 39.75, 3],
    ["SHORT", 1005, 1045, 40, 3], // limit entry at 1005
    ["SHORT", 1004.75, 1045, 40.25, 1],
  ];
  for (const [dir, entry, stop, pts, n] of cases) {
    const r = actual(dir, entry, stop);
    assert.equal(r.ok, true, `${dir} ${entry}`);
    assert.equal(r.riskPoints, pts);
    assert.equal(r.contracts, n, `${dir} ${pts} pts`);
    assert.equal(r.singleContractP1Only, n === 1);
    assert.equal(r.basis, "ACTUAL");
    assert.equal(r.rule, "RISK40");
  }
});

test("owner-accepted gross risk examples (MES $5/pt)", () => {
  const rows = [
    [30, 3, 450],
    [39.75, 3, 596.25],
    [40, 3, 600],
    [40.25, 1, 201.25],
    [60, 1, 300],
  ];
  for (const [pts, n, gross] of rows) {
    const r = actual("LONG", 7100, 7100 - pts);
    assert.equal(r.contracts, n, `${pts} pts`);
    assert.equal(r.totalRiskGross, gross, `${pts} pts gross`);
    assert.equal(r.rawRiskPerContract, pts * 5);
  }
  // Costs are reported separately and never move the 40.00 line.
  const at40 = actual("LONG", 7100, 7060);
  assert.equal(at40.estimatedRiskPerContract, 204); // 200 + 2.50 slippage + 1.50 commission
  assert.equal(at40.contracts, 3);
});

test("real cases: Dec 17 short, Dec 9 long, Dec 9 short", () => {
  const dec17 = actual("SHORT", 7075.5, 7148);
  assert.equal(dec17.riskPoints, 72.5);
  assert.equal(dec17.contracts, 1);
  assert.equal(dec17.totalRiskGross, 362.5); // was 3 contracts, -1,087.50

  const dec17Planned = actual("SHORT", 7106, 7148, { basis: SIZING_BASIS.PLANNED });
  assert.equal(dec17Planned.riskPoints, 42);
  assert.equal(dec17Planned.contracts, 1);
  assert.equal(dec17Planned.basis, "PLANNED");

  const dec9Long = actual("LONG", 7227, 7168);
  assert.equal(dec9Long.riskPoints, 59);
  assert.equal(dec9Long.contracts, 1);

  const dec9Short = actual("SHORT", 7192, 7244.25);
  assert.equal(dec9Short.riskPoints, 52.25);
  assert.equal(dec9Short.contracts, 1);
});

test("missing or wrong-side stop -> no size, never 3 by default", () => {
  for (const r of [
    actual("LONG", 7100, null),
    actual("LONG", 7100, undefined),
    actual("LONG", 7100, 7110), // stop above a long
    actual("SHORT", 7100, 7090), // stop below a short
    actual("LONG", 7100, 7100), // zero distance
    actual("SIDEWAYS", 7100, 7090),
  ]) {
    assert.equal(r.ok, false);
    assert.equal(r.contracts, 0);
    assert.ok(r.reasons.length > 0);
  }
});

test("strict config: no ES $50 fallback, booleans are not numbers", () => {
  const missing = readRiskConfig({ ...MES, dollarsPerPoint: undefined });
  assert.equal(missing.valid, false);
  assert.ok(missing.reasonCodes.includes("INVALID_DOLLARS_PER_POINT"));

  const bool = readRiskConfig({ ...MES, dollarsPerPoint: true });
  assert.equal(bool.valid, false);

  const r = actual("LONG", 7100, 7060, { riskConfig: { ...MES, dollarsPerPoint: undefined } });
  assert.equal(r.ok, false);
  assert.equal(r.contracts, 0);

  assert.equal(readRiskConfig(MES).config.dollarsPerPoint, 5);
});

test("RISK40 config is strict: MES, $5/pt, min 1, max 3; no budget needed (ChatGPT #987 finding 2)", () => {
  const bad = [
    [{ ...MES, dollarsPerPoint: 50 }, "ENGINE7_RISK40_REQUIRES_5_DOLLARS_PER_POINT"],
    [{ ...MES, instrument: "ES" }, "ENGINE7_RISK40_REQUIRES_MES"],
    [{ ...MES, instrument: undefined }, "ENGINE7_RISK40_REQUIRES_MES"],
    [{ ...MES, maximumContracts: 2 }, "ENGINE7_RISK40_REQUIRES_MAXIMUM_3_CONTRACTS"],
    [{ ...MES, maximumContracts: 5 }, "ENGINE7_RISK40_REQUIRES_MAXIMUM_3_CONTRACTS"],
    [{ ...MES, minimumContracts: 2 }, "ENGINE7_RISK40_REQUIRES_MINIMUM_1_CONTRACT"],
    [{ ...MES, dollarsPerPoint: "5" }, null], // numeric string 5 is still $5 (accepted)
  ];
  for (const [cfg, reason] of bad) {
    const r = actual("LONG", 7100, 7080, { riskConfig: cfg });
    if (reason === null) { assert.equal(r.ok, true); continue; }
    assert.equal(r.ok, false, JSON.stringify(cfg));
    assert.equal(r.contracts, 0);
    assert.ok(r.reasons.includes(reason), `${reason} in ${r.reasons}`);
  }
  const noBudget = { ...MES };
  delete noBudget.riskBudgetDollars;
  assert.equal(actual("LONG", 7100, 7080, { riskConfig: noBudget }).contracts, 3, "RISK40 does not use the legacy budget");
  // The legacy BUDGET_FLOOR path keeps its own validation (budget required).
  assert.equal(sizeStrategy1Trade({ direction: "LONG", entryPrice: 7100, stopPrice: 7080, riskConfig: noBudget, rule: SIZING_RULE.BUDGET_FLOOR }).ok, false);
});

// ---------------------------------------------------------------- legacy (feature-OFF) parity (§9.6–9.7)

const keepEnv = () => {
  const saved = {
    dc: process.env.ENGINE_STRATEGY1_PAPER_DATA_COLLECTION,
    r40: process.env.STRATEGY1_RISK40_SIZING_ENABLED,
  };
  delete process.env.ENGINE_STRATEGY1_PAPER_DATA_COLLECTION;
  delete process.env.STRATEGY1_RISK40_SIZING_ENABLED;
  return () => {
    if (saved.dc === undefined) delete process.env.ENGINE_STRATEGY1_PAPER_DATA_COLLECTION;
    else process.env.ENGINE_STRATEGY1_PAPER_DATA_COLLECTION = saved.dc;
    if (saved.r40 === undefined) delete process.env.STRATEGY1_RISK40_SIZING_ENABLED;
    else process.env.STRATEGY1_RISK40_SIZING_ENABLED = saved.r40;
  };
};

// v3-only fields and the #983 leftover that v3 deliberately does not carry.
const V3_ONLY = ["implementation", "sizingRule", "sizingBasis", "plannedRisk40"];
const strip = (o, extra = []) => {
  const c = { ...o };
  for (const k of [...V3_ONLY, ...extra]) delete c[k];
  return c;
};

test("frozen legacy grid: v3 matches v2's recorded answers on all 1,600 stop distances", () => {
  const fixture = JSON.parse(
    fs.readFileSync(path.join(here, "fixtures/engine7/legacyGridV2.json"), "utf8")
  );
  const keys = fixture.keys;
  assert.equal(fixture.rows.length, 1600);
  for (const row of fixture.rows) {
    const [direction, d] = row;
    const entry = 7100;
    const stop = direction === "LONG" ? entry - d : entry + d;
    const out = buildEngine7SizingPreviewV3({
      engine26ProposedGeometry: {
        strategyId: "intraday_scalp@10m",
        symbol: "ES",
        direction,
        proposedEntryPrice: entry,
        proposedStopPrice: stop,
        proposedStopDistancePoints: d,
        snapshotTime: T,
      },
      riskConfig: MES,
      snapshotTime: T,
    });
    keys.slice(2).forEach((k, i) => {
      assert.deepEqual(out[k], row[i + 2], `${direction} ${d} pts: ${k}`);
    });
  }
});

test("full-object parity with v2 on Strategy 1 geometry (flags off)", () => {
  const restore = keepEnv();
  try {
    const geoms = [];
    for (const direction of ["LONG", "SHORT"]) {
      for (const d of [0.25, 5, 20, 39.75, 40, 40.25, 42, 65.75, 66, 99, 99.25, 100, 150, 199.75, 200, 250]) {
        const e = 7106;
        geoms.push({
          direction,
          proposedEntryPrice: e,
          proposedStopPrice: direction === "LONG" ? e - d : e + d,
          proposedStopDistancePoints: d,
        });
      }
    }
    // invalid geometry
    geoms.push({ direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: 7110, proposedStopDistancePoints: 10 });
    geoms.push({ direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: null, proposedStopDistancePoints: 10 });
    geoms.push({ direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: 7060, proposedStopDistancePoints: null });
    geoms.push({ direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: 7060, proposedStopDistancePoints: 45 });
    geoms.push({ direction: null, proposedEntryPrice: 7100, proposedStopPrice: 7060, proposedStopDistancePoints: 40 });
    geoms.push({ direction: "short", proposedEntryPrice: "7100", proposedStopPrice: "7140", proposedStopDistancePoints: "40" });

    const contexts = [
      { e6: null, e27: null },
      { e6: { decision: "PAPER_ALLOW", allowed: true, planningAllowed: true, sizeMultiplier: 1 }, e27: { decisionState: "READY", permissionReady: true, reactionReady: true } },
      { e6: { paper: { decision: "WAIT", allowed: false } }, e27: { readiness: { ready: false }, invalidated: true } },
    ];
    const identity = {
      strategyId: "intraday_scalp@10m",
      symbol: "ES",
      candidateId: "E26C-1",
      zoneId: "Z-1",
      laneId: "minute",
      setupType: "ZONE",
      setupClass: "NEGOTIATED_ZONE_SWEEP_RECLAIM_ROTATION",
      setupGrade: "A",
      identitySetupKey: "k",
      candidateIdentityVersion: 2,
      proposedTargets: [{ targetId: "T1", price: 7050 }, null, { targetId: "T2", price: 7020 }],
      snapshotTime: T,
    };

    let n = 0;
    for (const g of geoms) {
      for (const c of contexts) {
        const input = {
          engine26ProposedGeometry: { ...identity, ...g },
          engine6PaperPermission: c.e6,
          engine27MinuteReadiness: c.e27,
          riskConfig: MES,
          snapshotTime: T,
        };
        const v3 = buildEngine7SizingPreviewV3(input);
        const v2 = v2Preview(input);
        assert.deepEqual(strip(v3), strip(v2, ["risk40"]), `case ${JSON.stringify(g)} ctx ${JSON.stringify(c)}`);
        // compatibility publication
        const plan = { planId: "P-1", officialEntryPrice: 7106, officialStopPrice: 7148, officialTargets: [], planStatus: "OFFICIAL_PLAN_READY", managementReady: true, official: true };
        assert.deepEqual(
          strip(buildEngine7PositionSizingCompatibilityV3({ engine7Sizing: v3, engine9OfficialManagementPlan: plan })),
          strip(v2Compat({ engine7Sizing: v2, engine9OfficialManagementPlan: plan }), ["risk40"])
        );
        n++;
      }
    }
    assert.ok(n >= 100);
  } finally {
    restore();
  }
});

test("invalid config parity with v2 except the deliberate no-$50 change", () => {
  const restore = keepEnv();
  try {
    const g = { strategyId: "intraday_scalp@10m", symbol: "ES", direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: 7060, proposedStopDistancePoints: 40, snapshotTime: T };
    for (const cfg of [null, { ...MES, riskBudgetDollars: 0 }, { ...MES, maximumContracts: 0 }, { ...MES, roundingRule: "ROUND" }, { ...MES, minimumContracts: 4 }]) {
      const v3 = buildEngine7SizingPreviewV3({ engine26ProposedGeometry: g, riskConfig: cfg, snapshotTime: T });
      const v2 = v2Preview({ engine26ProposedGeometry: g, riskConfig: cfg, snapshotTime: T });
      assert.equal(v3.status, v2.status, JSON.stringify(cfg));
      assert.equal(v3.finalContracts, v2.finalContracts);
      assert.equal(v3.allowed, v2.allowed);
      assert.deepEqual(v3.blockers, v2.blockers);
    }
    // Deliberate change: missing dollar value. v2 fell back to ES $50 and quietly sized 0;
    // v3 reports an invalid config.
    const noDpp = buildEngine7SizingPreviewV3({ engine26ProposedGeometry: g, riskConfig: { ...MES, dollarsPerPoint: undefined }, snapshotTime: T });
    assert.equal(noDpp.status, "RISK_CONFIG_INVALID");
    assert.equal(noDpp.finalContracts, 0);
    assert.equal(noDpp.allowed, false);
    assert.ok(noDpp.reasonCodes.includes("INVALID_DOLLARS_PER_POINT"));
  } finally {
    restore();
  }
});

test("missing geometry and out-of-scope geometry are never sized", () => {
  const none = buildEngine7SizingPreviewV3({ engine26ProposedGeometry: null, riskConfig: MES, snapshotTime: T });
  assert.equal(none.status, "PROPOSED_GEOMETRY_UNAVAILABLE");
  assert.notEqual(none.allowed, true);
  assert.equal(none.executableSizing, false);
  assert.equal(none.finalContracts, undefined);

  const other = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: { strategyId: "subminute_scalp@10m", symbol: "ES", direction: "LONG", proposedEntryPrice: 7100, proposedStopPrice: 7090, proposedStopDistancePoints: 10 },
    riskConfig: MES,
    snapshotTime: T,
  });
  assert.equal(other.status, "PROPOSED_GEOMETRY_NOT_STRATEGY1");
  assert.notEqual(other.allowed, true);
  assert.equal(other.executableSizing, false);
});

test("planned preview always shows the RISK40 reading as information", () => {
  const out = buildEngine7SizingPreviewV3({
    engine26ProposedGeometry: { strategyId: "intraday_scalp@10m", symbol: "ES", direction: "SHORT", proposedEntryPrice: 7106, proposedStopPrice: 7148, proposedStopDistancePoints: 42, snapshotTime: T },
    riskConfig: MES,
    snapshotTime: T,
  });
  assert.equal(out.finalContracts, 3); // legacy count still published (Engine 8 lowers at the fill)
  assert.equal(out.sizingRule, "BUDGET_FLOOR");
  assert.equal(out.sizingBasis, "PLANNED");
  assert.equal(out.plannedRisk40.contracts, 1);
  assert.equal(out.plannedRisk40.riskPoints, 42);
  assert.equal(out.plannedRisk40.informationOnly, true);
});

test("sizeStrategy1ActualEntry: Engine 7 owns rule and config; caller gives only the trade", async () => {
  const { sizeStrategy1ActualEntry } = await import("../logic/engine7/v3/strategy1ActualEntry.js");
  const three = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 1005, stopPrice: 1045 });
  assert.equal(three.contracts, 3);
  assert.equal(three.rule, "RISK40");
  assert.equal(three.basis, "ACTUAL");
  assert.equal(three.totalRiskGross, 600);
  const one = sizeStrategy1ActualEntry({ direction: "SHORT", entryPrice: 7075.5, stopPrice: 7148 });
  assert.equal(one.contracts, 1);
  assert.equal(one.totalRiskGross, 362.5);
  assert.equal(sizeStrategy1ActualEntry({ direction: "LONG", entryPrice: 1000, stopPrice: null }).ok, false);
});
