// Engine 22 Scorer (A2, issue #455): catalogue of PUBLISHED Micro/Submicro Fib levels, point in time.
// RESEARCH ONLY. Reads the card builder; never changes it, never creates trade permission.
//
// A level counts as published from the first minute the Micro/Submicro card shows it as an ACTIVE map
// (the card builder is point in time: it only shows an owner anchor from its publishFromUtc on), until
// the first minute it is no longer shown (moved to history, replaced, or the scenario not chosen).
// If the same level comes back later it is a new publication segment with its own id.
// Levels already shown at the FIRST sample are left-censored (true publish time unknown) and dropped,
// so a level's id (identity + publish minute) does not depend on where the sampling starts.
//
// Publish time here is the card's point-in-time publish (the owner decision time, publishFromUtc).
// It is NOT when production first served the level: a change is live only after its PR merges and
// deploys (A12 21:30Z -> merged 22:11Z, A14 00:00Z -> 04:32Z, A15 11:55Z -> 12:48Z, A16 17:25Z -> 18:01Z).
import {buildOwnerNov29LowerDegreeResearchV1} from "../wave/buildOwnerNov29LowerDegreeResearchV1.js";

export const PUBLISHED_FIB_LEVELS_SCHEMA = "engine22.scorer.publishedFibLevels.v1";
export const SCORED_DEGREES = ["micro", "submicro"];
const MINUTE = 60_000;

// Parent wave length (the wave the ratio is measured on) by level type. X = 10% of this length.
export function parentLengthFor(levelType, section) {
  const t = String(levelType || "");
  const w1 = section?.w1?.length;
  const w3 = section?.w3?.length;
  const a = section?.scenarios?.w4AbcBuilding?.waveA?.length;
  if (/_OF_A$|C_DOWN/.test(t)) return num(a);
  if (/^W4_DOWN|W3_LENGTH/.test(t)) return num(w3);
  return num(w1);
}
const num = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

// Scenario decider rules (closed 10m CLOSE vs price) and the scenario maps each one breaks.
// CLOSE_BELOW_W1_HIGH (overlap) breaks every scenario map of the count.
export const DECIDER_BREAKS = Object.freeze({
  CLOSE_ABOVE_W3_HIGH: {type: "CLOSE_ABOVE", breaks: ["scenarios.w4AbcBuilding.bUpLevels", "scenarios.w4AbcBuilding.cTargets.levels"]},
  CLOSE_ABOVE_B_CEILING: {type: "CLOSE_ABOVE", breaks: ["scenarios.w4AbcBuilding.bUpLevels", "scenarios.w4AbcBuilding.cTargets.levels"]},
  CLOSE_ABOVE_FLAT_B_MAX: {type: "CLOSE_ABOVE", breaks: ["scenarios.w4AbcBuilding.bUpLevels", "scenarios.w4AbcBuilding.cTargets.levels"]},
  CLOSE_BELOW_W4_FIRST_LOW: {type: "CLOSE_BELOW", breaks: ["scenarios.w4CompleteW5Up.w5Levels"]},
  CLOSE_BELOW_W1_HIGH: {type: "CLOSE_BELOW", breaks: ["scenarios.w4AbcBuilding.bUpLevels", "scenarios.w4AbcBuilding.cTargets.levels", "scenarios.w4CompleteW5Up.w5Levels"]},
});
export function breakRulesFor(section, mapPath) {
  const rules = section?.scenarios?.decider?.rules;
  if (!Array.isArray(rules)) return [];
  return rules.filter(r => r && !r.ownerDecides && typeof r.price === "number" && DECIDER_BREAKS[r.id]?.breaks.includes(mapPath))
    .map(r => ({id: r.id, type: DECIDER_BREAKS[r.id].type, price: r.price}));
}

// The maps a card shows as ACTIVE now. History (w3History), decider rules, confluence notes and
// the scenario the owner did not choose are not active maps.
export function activeMapsV1(section) {
  if (!section || typeof section !== "object") return [];
  const maps = [];
  if (Array.isArray(section.levels)) maps.push({path: "levels", levels: section.levels});
  if (Array.isArray(section.retracementLevels)) maps.push({path: "retracementLevels", levels: section.retracementLevels});
  const sc = section.scenarios;
  if (sc && typeof sc === "object") {
    const chosen = sc.ownerChosenScenario || null;
    const abc = sc.w4AbcBuilding, w5 = sc.w4CompleteW5Up;
    const abcActive = !chosen || chosen === abc?.scenario || chosen === "W4_ABC_BUILDING";
    const w5Active = !chosen || chosen === w5?.scenario || chosen === "W4_COMPLETE_W5_UP";
    const bDone = !!(section.w4BHigh || abc?.bOwner);
    if (abcActive && !bDone && Array.isArray(abc?.bUpLevels)) maps.push({path: "scenarios.w4AbcBuilding.bUpLevels", levels: abc.bUpLevels});
    if (abcActive && Array.isArray(abc?.cTargets?.levels)) maps.push({path: "scenarios.w4AbcBuilding.cTargets.levels", levels: abc.cTargets.levels});
    if (w5Active && Array.isArray(w5?.w5Levels)) maps.push({path: "scenarios.w4CompleteW5Up.w5Levels", levels: w5.w5Levels});
  }
  return maps;
}

const identity = (degree, path, lv) => `${degree}|${path}|${lv.levelType}|${lv.key}|${lv.price}`;

/**
 * Sample the card builder every `stepMs` from fromMs to toMs and return each published level
 * with its publish window. `build(tMs)` defaults to the real card builder (owner-anchors.json).
 */
export function collectPublishedFibLevelsV1({fromMs, toMs, stepMs = MINUTE, build = null, degrees = SCORED_DEGREES} = {}) {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return [];
  fromMs = Math.floor(fromMs / stepMs) * stepMs; // minute grid, independent of --from
  const builder = build || (t => buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: t}));
  const open = new Map(); // identity -> level record
  const done = [];
  const censored = new Set(); // identities shown at the first sample: publish time unknown
  for (let t = fromMs; t <= toMs; t += stepMs) {
    let r = null;
    try { r = builder(t); } catch { r = null; }
    const seen = new Set();
    for (const degree of degrees) {
      const section = r?.[degree];
      for (const map of activeMapsV1(section)) {
        for (const lv of map.levels) {
          if (!lv || typeof lv.price !== "number" || typeof lv.ratio !== "number") continue;
          const idn = identity(degree, map.path, lv);
          seen.add(idn);
          if (t === fromMs) censored.add(idn);
          if (open.has(idn) || censored.has(idn)) continue;
          open.set(idn, {
            id: `${idn}|${new Date(t).toISOString()}`,
            identity: idn,
            degree, mapPath: map.path, levelType: lv.levelType ?? null, key: lv.key ?? null,
            ratio: lv.ratio, label: lv.label ?? String(lv.ratio), price: lv.price,
            basis: lv.basis ?? null,
            parentLength: parentLengthFor(lv.levelType, section),
            stage: section?.stage ?? null,
            breakRules: breakRulesFor(section, map.path),
            groupKey: `${degree}|${map.path}|${lv.levelType}|${new Date(t).toISOString()}`,
            publishFromMs: t, validToMs: null,
          });
        }
      }
    }
    for (const idn of censored) if (!seen.has(idn)) censored.delete(idn); // a later return is a new, known publication
    for (const [idn, rec] of open) {
      if (!seen.has(idn)) { rec.validToMs = t; done.push(rec); open.delete(idn); }
    }
  }
  const all = [...done, ...open.values()];
  // Group key must tie levels published together in one map (same degree/path/type and same minute).
  return all.sort((a, b) => a.publishFromMs - b.publishFromMs || a.degree.localeCompare(b.degree) || a.price - b.price)
    .map(x => ({...x, publishFromUtc: new Date(x.publishFromMs).toISOString(), validToUtc: x.validToMs == null ? null : new Date(x.validToMs).toISOString()}));
}
