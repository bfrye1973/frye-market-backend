// Engine 22 scanner: enumerate Elliott counts for the latest swing sequence.
// Every candidate ends at the latest confirmed pivot. Valid counts are ALL listed (no winner);
// rejected counts carry the rule(s) they broke. Research only.
import {
  reject, beyond, checkW2, checkW3BeyondW1, checkW4Overlap, checkW3NotShortest, checkDiagonalW4,
  checkLegDirections, REGULAR_FLAT_MIN_B_RATIO, ZIGZAG_MAX_B_RATIO,
} from "./rules.js";
import { tick, projections, RATIOS } from "./targets.js";

const len = (a, b) => tick(Math.abs(b - a));
const sideFor = dir => (dir > 0 ? "BELOW" : "ABOVE"); // an up structure breaks when price goes below
const anchor = (label, p) => ({ label, price: p.price, type: p.type, t: p.t, timeAz: p.timeAz });
const idOf = (pattern, pts) => `${pattern}@${pts.map(p => p.price).join(">")}`;

function invalidation(price, dir, rule, note) {
  return { price: tick(price), side: sideFor(dir), rule, kind: "RULE_BREAK", note };
}

const IMPULSE_LABELS = ["W1 origin", "W1 end", "W2 end", "W3 end", "W4 end", "W5 end"];
const IMPULSE_STAGE = { 2: "1-2 (W3 next)", 3: "1-2-3 (W4 next)", 4: "1-2-3-4 (W5 next)", 5: "1-2-3-4-5 complete" };

function impulseCandidates(pts) {
  const legs = pts.length - 1;
  const dir = pts[0].type === "LOW" ? 1 : -1;
  const P = pts.map(p => p.price);
  const l1 = len(P[0], P[1]), l3 = legs >= 3 ? len(P[2], P[3]) : null, l5 = legs >= 5 ? len(P[4], P[5]) : null;
  const common = [checkW2(P[0], P[2], dir)];
  if (legs >= 3) common.push(checkW3BeyondW1(P[1], P[3], dir));
  if (legs >= 5) common.push(checkW3NotShortest(l1, l3, l5));
  const overlap = legs >= 4 ? checkW4Overlap(P[1], P[4], dir) : null;
  const diagW4 = legs >= 4 ? checkDiagonalW4(P[2], P[4], dir) : null;
  const anchors = pts.map((p, i) => anchor(IMPULSE_LABELS[i], p));
  const lengths = { w1: l1, w2: len(P[1], P[2]) };
  if (legs >= 3) lengths.w3 = l3;
  if (legs >= 4) lengths.w4 = len(P[3], P[4]);
  if (legs >= 5) lengths.w5 = l5;

  const build = (pattern, diagonal, broken) => {
    const base = { id: idOf(pattern, pts), family: "IMPULSE", pattern, diagonal,
      direction: dir > 0 ? "UP" : "DOWN", stage: IMPULSE_STAGE[legs], anchors, lengths };
    if (broken.length) return { valid: false, count: { ...base, rule: broken[0].rule, rulesBroken: broken } };
    let inv, nextWave, targets, extra = [], constraints = [];
    if (legs === 2) {
      nextWave = "W3";
      inv = invalidation(P[0], dir, "W2_BEYOND_W1_ORIGIN", "W2 may not go beyond W1 origin");
      targets = projections({ from: P[2], length: l1, ratios: RATIOS.W3_FROM_W2, dir, basis: "W3 = W2 end + W1 x ratio", invalidation: inv });
    } else if (legs === 3) {
      nextWave = "W4";
      inv = invalidation(P[1], dir, "W4_OVERLAPS_W1", "W4 may not enter W1 territory");
      targets = projections({ from: P[3], length: l3, ratios: RATIOS.W4_RETRACE_W3, dir: -dir, basis: "W4 = W3 end - W3 x ratio", invalidation: inv });
      if (l3 < l1) constraints.push({ rule: "W3_SHORTEST", note: `W3 shorter than W1: W5 may not exceed ${l3.toFixed(2)} points`, maxW5Length: l3 });
    } else if (legs === 4) {
      nextWave = "W5";
      inv = diagonal
        ? invalidation(P[2], dir, "DIAGONAL_W4_BEYOND_W2_END", "Diagonal: W4 may not go beyond the W2 end")
        : invalidation(P[1], dir, "W4_OVERLAPS_W1", "W4 may not enter W1 territory");
      targets = projections({ from: P[4], length: l1, ratios: RATIOS.W5_FROM_W4, dir, basis: "W5 = W4 end + W1 x ratio", invalidation: inv });
      if (l3 < l1) {
        extra.push({ price: tick(P[4] + dir * l3), side: dir > 0 ? "ABOVE" : "BELOW", rule: "W3_SHORTEST", kind: "RULE_BREAK",
          note: "W5 longer than W3 would make W3 the shortest" });
        targets = targets.map(t => (dir > 0 ? t.price > P[4] + l3 : t.price < P[4] - l3) ? { ...t, breaksW3NotShortest: true } : t);
      }
    } else {
      nextWave = "CORRECTION_OF_1_5";
      inv = { price: P[5], side: dir > 0 ? "ABOVE" : "BELOW", rule: "W5_EXTENDS", kind: "COUNT_CHANGE",
        note: "Not a rule break: beyond the W5 end, W5 is still extending and the count changes" };
      targets = projections({ from: P[5], length: len(P[0], P[5]), ratios: RATIOS.RETRACE_COMPLETE, dir: -dir, basis: "Retrace of W1 origin -> W5 end" });
    }
    const count = { ...base, nextWave, invalidation: inv, additionalInvalidations: extra, constraints, targets };
    if (diagonal) count.label = "DIAGONAL (W4 overlaps W1)";
    return { valid: true, count };
  };

  const out = [];
  const commonBroken = common.filter(Boolean);
  out.push(build(legs >= 4 ? "IMPULSE" : `IMPULSE_PARTIAL_${legs}`, false, [...commonBroken, ...(overlap ? [overlap] : [])]));
  if (legs >= 4) {
    const diagBroken = [...(overlap ? [] : [reject("DIAGONAL_REQUIRES_OVERLAP", { w1End: P[1], w4End: P[4] })]), ...commonBroken, ...(diagW4 ? [diagW4] : [])];
    out.push(build("DIAGONAL", true, diagBroken));
  }
  return out;
}

const CORRECTION_LABELS = ["W1 origin (correction is W2 of this leg)", "A start (W1 end)", "A end", "B end", "C end"];

function correctionCandidates(pts) {
  const complete = pts.length === 5;
  const legDir = pts[0].type === "LOW" ? 1 : -1; // direction of the leg being corrected
  const P = pts.map(p => p.price);
  const A = len(P[1], P[2]), B = len(P[2], P[3]);
  const bRatio = A > 0 ? B / A : null;
  const bBeyondAStart = beyond(P[3], P[1], legDir);
  const anchors = pts.map((p, i) => anchor(CORRECTION_LABELS[i], p));
  const w2 = [checkW2(P[0], P[2], legDir)];
  if (complete) w2.push(checkW2(P[0], P[4], legDir));
  const cBeyondAEnd = complete ? beyond(P[2], P[4], legDir) : null;

  const patterns = [
    ["ZIGZAG", RATIOS.ZIGZAG_C, [
      bBeyondAStart ? reject("ZIGZAG_B_BEYOND_A_START", { aStart: P[1], bEnd: P[3] })
        : !(bRatio <= ZIGZAG_MAX_B_RATIO) && reject("ZIGZAG_B_RETRACE_ABOVE_99_9_PCT", { aStart: P[1], bEnd: P[3], bRatioOfA: bRatio }),
      complete && !cBeyondAEnd && reject("ZIGZAG_C_NOT_BEYOND_A_END", { aEnd: P[2], cEnd: P[4] }),
    ]],
    ["REGULAR_FLAT", RATIOS.REGULAR_FLAT_C, [
      (bBeyondAStart || !(bRatio >= REGULAR_FLAT_MIN_B_RATIO)) &&
        reject("REGULAR_FLAT_B_RANGE", { aStart: P[1], bEnd: P[3], bRatioOfA: bRatio }),
    ]],
    ["EXPANDED_FLAT", RATIOS.EXPANDED_FLAT_C, [
      !bBeyondAStart && reject("EXPANDED_FLAT_B_NOT_BEYOND_A_START", { aStart: P[1], bEnd: P[3] }),
      complete && !cBeyondAEnd && reject("EXPANDED_FLAT_C_NOT_BEYOND_A_END", { aEnd: P[2], cEnd: P[4] }),
    ]],
  ];
  return patterns.map(([pattern, ratios, checks]) => {
    const broken = [...w2, ...checks].filter(Boolean);
    const base = {
      id: idOf(pattern + (complete ? "_COMPLETE" : "_C_PENDING"), pts), family: "CORRECTION", pattern,
      direction: legDir > 0 ? "DOWN" : "UP", correctsLeg: legDir > 0 ? "UP" : "DOWN",
      contextLabel: "W2 of the leg W1 origin -> A start",
      stage: complete ? "A-B-C complete (W3 of parent next)" : "A-B done (C next)", anchors,
      lengths: { a: A, b: B, ...(complete ? { c: len(P[3], P[4]) } : {}) },
      bRatioOfA: bRatio == null ? null : Math.round(bRatio * 10000) / 10000,
      bPctOfA: bRatio == null ? null : Math.round(bRatio * 1000) / 10,
    };
    if (broken.length) return { valid: false, count: { ...base, rule: broken[0].rule, rulesBroken: broken } };
    const inv = invalidation(P[0], legDir, "W2_BEYOND_W1_ORIGIN", "As W2: may not go beyond W1 origin");
    const targets = complete
      ? projections({ from: P[4], length: len(P[0], P[1]), ratios: RATIOS.W3_FROM_W2, dir: legDir, basis: "Parent W3 = C end + W1 x ratio", invalidation: inv })
      : projections({ from: P[3], length: A, ratios, dir: -legDir, basis: "C = B end - A x ratio", invalidation: inv });
    return { valid: true, count: { ...base, nextWave: complete ? "W3" : "C", invalidation: inv,
      additionalInvalidations: [], constraints: [], targets } };
  });
}

function brokenAlready(count, after) {
  if (!after) return null;
  for (const inv of [count.invalidation, ...(count.additionalInvalidations || [])]) {
    if (!inv || !Number.isFinite(inv.price)) continue;
    // Exact touch allowed; trading through breaks. COUNT_CHANGE is reported under its own rule.
    const rule = inv.kind === "COUNT_CHANGE" ? inv.rule : "PRICE_BROKE_INVALIDATION";
    if (inv.side === "BELOW" && after.low < inv.price) return reject(rule, { invalidation: inv, observed: after.low });
    if (inv.side === "ABOVE" && after.high > inv.price) return reject(rule, { invalidation: inv, observed: after.high });
  }
  return null;
}

// pivots: alternating confirmed pivots (oldest first). afterLastPivot: closed-bar extremes
// since the last pivot (optional), used only to reject counts already broken by price.
export function enumerateCounts({ pivots = [], afterLastPivot = null } = {}) {
  const results = [];
  const n = pivots.length;
  // Defensive guard: a candidate whose legs do not move in their labeled direction is never counted.
  const add = (pts, fn) => {
    const bad = checkLegDirections(pts);
    if (!bad) { results.push(...fn(pts)); return; }
    results.push({ valid: false, count: { id: idOf("LEG_GUARD", pts), family: "GUARD", pattern: "ANY",
      anchors: pts.map(p => anchor(p.type, p)), rule: bad.rule, rulesBroken: [bad] } });
  };
  for (let legs = 2; legs <= 5; legs++) if (n >= legs + 1) add(pivots.slice(n - legs - 1), impulseCandidates);
  if (n >= 4) add(pivots.slice(n - 4), correctionCandidates);
  if (n >= 5) add(pivots.slice(n - 5), correctionCandidates);
  const validCounts = [], rejectedCounts = [];
  for (const r of results) {
    if (!r.valid) { rejectedCounts.push(r.count); continue; }
    const broke = brokenAlready(r.count, afterLastPivot);
    if (broke) {
      const { invalidation: _i, additionalInvalidations: _a, constraints: _c, targets: _t, nextWave: _n, ...rest } = r.count;
      rejectedCounts.push({ ...rest, rule: broke.rule, rulesBroken: [broke] });
    } else validCounts.push(r.count);
  }
  return { validCounts, rejectedCounts };
}
