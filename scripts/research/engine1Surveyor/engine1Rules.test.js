// Docs and code cannot drift: ENGINE1.md "Owner-locked rules (Dec 4 2026)" vs engine1Rules.js.
// Run: node --test scripts/research/engine1Surveyor/engine1Rules.test.js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINE1_RULES } from "./engine1Rules.js";
import { SURVEYOR_CONFIG } from "./surveyor.core.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const doc = fs.readFileSync(path.resolve(here, "../../../docs/engines/ENGINE1.md"), "utf8");

function lockedSection() {
  const start = doc.indexOf("### Owner-locked rules (Dec 4 2026)");
  assert.ok(start >= 0, "ENGINE1.md is missing the 'Owner-locked rules (Dec 4 2026)' section");
  const end = doc.indexOf("\n### ", start + 5);
  return doc.slice(start, end < 0 ? undefined : end);
}
const parseValue = (v) => {
  const t = v.replace(/[`"]/g, "").trim();
  if (t === "true") return true;
  if (t === "false") return false;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
};
function docTable() {
  const out = {};
  for (const line of lockedSection().split("\n")) {
    const m = line.match(/^\|\s*([A-Za-z]\w*)\s*\|\s*([^|]+?)\s*\|/);
    if (m && m[1] !== "key") out[m[1]] = parseValue(m[2]);
  }
  return out;
}

test("engine1Rules is frozen", () => {
  assert.equal(Object.isFrozen(ENGINE1_RULES), true);
  assert.throws(() => { "use strict"; ENGINE1_RULES.minWidth = 30; });
});

test("ENGINE1.md locked-numbers table matches engine1Rules.js exactly (same keys, same values)", () => {
  const t = docTable();
  assert.deepEqual(Object.keys(t).sort(), Object.keys(ENGINE1_RULES).sort());
  for (const [k, v] of Object.entries(ENGINE1_RULES)) assert.equal(t[k], v, `ENGINE1.md says ${k} = ${t[k]}, code says ${v}`);
});

test("ENGINE1.md rule text states the same numbers as the code", () => {
  const s = lockedSection();
  const R = ENGINE1_RULES;
  const must = [
    `average error ≤ ${R.midlineTargetErr} pts`,
    `same side by ≥ ${R.nudgeMinPts} pts on ≥ ${R.nudgeMinVisits} separate visits`,
    `CONFIRMED (average error ≤ ${R.confirmedMaxErr} over ≥ ${R.nudgeMinVisits} visits, and each measure present within ${R.confirmedMaxErr})`,
    `UNCERTAIN (average error > ${R.uncertainErr}`,
    `NEW (< ${R.nudgeMinVisits} visits)`,
    `width ≥ ${R.minWidth} (max ${R.maxWidth} by default, MAJOR up to ${R.majorMaxWidth}+)`,
    `edge to edge ≥ ${R.minEdgeGap}`,
    `a 100 within ${R.roundExtendPts} pts of an edge`,
    `within ${R.roundBonusPts} pts of a 100 get a bonus`,
    "Zones are never retired",
    `measured on closed ${R.errorTf} candles`,
    `midline ± ${R.midlineBandPctOfWidth} × full zone width`,
    `within ± ${R.holdTolPts} pt of the midline`,
    "A midline never changes during a visit",
    `max(${R.approachBufferPctOfWidth} × width, ${R.approachBufferMinPts} pts)`,
    "keyed by the E1Z `stableId`",
    `relVol ≥ ${R.minRelVol.toFixed(1)}`,
    `within max(${R.touchMinPts}, ${R.touchAtrMult} × ${R.volWTf} ATR${R.atrPeriod})`,
    "`midlineErrorPts` = the whole-zone error only (NO_FIGHT when there is none",
    `the next closed ${R.errorTf} close holds it (no further than ${R.holdTolPts} pt beyond it`,
    `relVol ≥ ${R.minRelVol.toFixed(1)}) completed 5m turns land anywhere inside the zone`,
    `prior ${R.baselineSessions} sessions of the same timeframe`,
    `5m pivot (low/high over ± ${R.turnPivotBars} bar)`,
    "Midline from the LEFT, width from the RIGHT",
    "Midline always dead center",
    "100-levels sit inside the zone",
    `at least ${R.roundInsidePts} pts inside BOTH edges`,
    `shift the whole zone ≤ ${R.roundShiftMaxPts} pts`,
    "PROVISIONAL",
    "except while any trade is active — then the whole file is frozen",
    "a zone cannot be changed while price is inside it or its approach buffer",
    `repeats on ${R.autoLessonMinRepeats} or more visits/days`,
    "Never shift owner zones on a contract roll",
    "built **evenly** around it",
    `moves ≤ ${R.maxShiftPts} pts`,
  ];
  for (const m of must) assert.ok(s.includes(m), `ENGINE1.md locked rules must contain: "${m}"`);
  assert.equal(R.neverRetire, true);
});

test("Surveyor config derives its locked numbers from engine1Rules.js", () => {
  const R = ENGINE1_RULES;
  assert.equal(SURVEYOR_CONFIG.minZoneWidthPts, R.minWidth);
  assert.equal(SURVEYOR_CONFIG.maxZoneWidthPts, R.maxWidth);
  assert.equal(SURVEYOR_CONFIG.majorMaxWidthPts, R.majorMaxWidth);
  assert.equal(SURVEYOR_CONFIG.minEdgeGapPts, R.minEdgeGap);
  assert.equal(SURVEYOR_CONFIG.roundEdgeExtendPts, R.roundExtendPts);
  assert.equal(SURVEYOR_CONFIG.roundMidPts, R.roundBonusPts);
  const src = fs.readFileSync(path.join(here, "surveyor.core.js"), "utf8");
  for (const k of ["minZoneWidthPts", "maxZoneWidthPts", "majorMaxWidthPts", "minEdgeGapPts", "roundEdgeExtendPts", "roundMidPts"]) {
    assert.match(src, new RegExp(`${k}: R\\.`), `${k} must be derived from engine1Rules.js, not hard-coded`);
  }
});

// The older "Method detail" section restates some locked numbers: they must match too.
test("ENGINE1.md Method detail restates the same locked numbers", () => {
  const start = doc.indexOf("### Method detail");
  assert.ok(start >= 0, "missing '### Method detail'");
  const end = doc.indexOf("\n## ", start + 5);
  const s = doc.slice(start, end < 0 ? undefined : end);
  const R = ENGINE1_RULES;
  const must = [
    `minimum ${R.minWidth} pts`,
    `minimum ${R.minEdgeGap} pts`,
    `never below ${R.minWidth} wide`,
    `cannot reach ${R.minEdgeGap}`,
    `each zone ≥ ${R.minWidth} wide`,
    `**Width:** minimum ${R.minWidth} (locked); maximum ${R.maxWidth} by default; a MAJOR zone may go to ${R.majorMaxWidth}`,
    `would break the ${R.minEdgeGap}-pt gap`,
    `within ~${R.roundExtendPts} pts of a zone edge`,
  ];
  for (const m of must) assert.ok(s.includes(m), `Method detail must contain: "${m}"`);
});
