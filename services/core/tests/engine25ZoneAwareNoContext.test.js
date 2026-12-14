// Zone-aware read fallback labels (#863): with no history file AND no market-health file it says
// NO_CONTEXT, never LIVE_MARKET_HEALTH_FALLBACK. Permission stays A_PLUS_ONLY (conservative).
// The function is taken from the job source and run with fake file reads (the job runs main() on import).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, "../jobs/buildEngine25EsZoneAwareRead.js"), "utf8");
const start = src.indexOf("function getLatestContext(");
const end = src.indexOf("\nfunction ", start + 10);
const fnSource = src.slice(start, end);

function run(files) {
  const ctx = {
    MARKET_HEALTH_FILE: "market-health",
    readJsonFileOptional: (p) => files[p] ?? null,
    normalizeRows: (block) => (Array.isArray(block?.rows) ? block.rows : (() => { throw new Error("no rows"); })()),
    Date,
  };
  vm.runInNewContext(`${fnSource}\nglobalThis.out = getLatestContext("history");`, ctx);
  return ctx.out;
}

test("history file present -> historical context", () => {
  const out = run({ history: { rows: [{ date: "2026-12-12" }] } });
  assert.equal(out.contextSource, "HISTORICAL_REPLAY_MACRO_DISTRIBUTION_BREADTH");
});

test("history missing, market health present -> LIVE_MARKET_HEALTH_FALLBACK", () => {
  const out = run({ "market-health": { score: 55, latestEodDate: "2026-12-12" } });
  assert.equal(out.contextSource, "LIVE_MARKET_HEALTH_FALLBACK");
  assert.equal(out.historicalEsPermissionMacroDistributionBreadthAware, "A_PLUS_ONLY_LIVE_FALLBACK");
  assert.equal(out.distributionPressure.label, "DISTRIBUTION_PRESSURE_LIVE_FALLBACK");
  assert.equal(out.engine25HistoricalScoreMacroAware, 55);
});

test("history AND market health missing -> NO_CONTEXT, still A_PLUS_ONLY", () => {
  const out = run({});
  assert.equal(out.contextSource, "NO_CONTEXT");
  assert.equal(out.historicalEsPermissionMacroDistributionBreadthAware, "A_PLUS_ONLY_NO_CONTEXT");
  assert.ok(out.historicalEsPermissionMacroDistributionBreadthAware.includes("A_PLUS_ONLY"));
  assert.equal(out.distributionPressure.label, "DISTRIBUTION_PRESSURE_NO_CONTEXT");
  assert.equal(out.breadthParticipation.label, "BREADTH_PARTICIPATION_NO_CONTEXT");
  assert.match(out.warnings[0], /market-health file both missing/);
  assert.doesNotMatch(JSON.stringify(out), /LIVE_MARKET_HEALTH_FALLBACK|used live market-health/);
});
