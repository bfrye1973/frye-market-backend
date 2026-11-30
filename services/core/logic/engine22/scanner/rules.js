// Engine 22 scanner: Elliott rule checks. Each check returns null (pass) or a rejection.
// HARD_RULE = Elliott rule a count may never break.
// PATTERN_DEFINITION = what makes the swings that pattern (e.g. expanded flat needs B beyond A's start).
// "dir" is +1 for an up structure (impulse up / correction of an up leg) and -1 for down.

export const RULES = Object.freeze({
  W2_BEYOND_W1_ORIGIN: { type: "HARD_RULE", text: "Wave 2 never goes beyond the origin of wave 1." },
  W3_SHORTEST: { type: "HARD_RULE", text: "Wave 3 is never the shortest of waves 1, 3 and 5." },
  W4_OVERLAPS_W1: { type: "HARD_RULE", text: "Wave 4 never enters wave 1 price territory (only a diagonal may, labeled as one)." },
  W3_NOT_BEYOND_W1_END: { type: "PATTERN_DEFINITION", text: "Wave 3 must travel beyond the end of wave 1." },
  DIAGONAL_REQUIRES_OVERLAP: { type: "PATTERN_DEFINITION", text: "A diagonal label is used only when wave 4 overlaps wave 1." },
  ZIGZAG_B_BEYOND_A_START: { type: "PATTERN_DEFINITION", text: "In a zigzag, B does not go beyond A's start." },
  ZIGZAG_C_NOT_BEYOND_A_END: { type: "PATTERN_DEFINITION", text: "In a zigzag, C travels beyond A's end." },
  REGULAR_FLAT_B_RANGE: { type: "PATTERN_DEFINITION", text: "In a regular flat, B retraces at least 90% of A and does not go beyond A's start." },
  EXPANDED_FLAT_B_NOT_BEYOND_A_START: { type: "PATTERN_DEFINITION", text: "In an expanded flat, B goes beyond A's start." },
  EXPANDED_FLAT_C_NOT_BEYOND_A_END: { type: "PATTERN_DEFINITION", text: "In an expanded flat, C travels beyond A's end." },
  W5_EXTENDS: { type: "COUNT_STATE", text: "Price beyond the wave 5 end means wave 5 is still extending; the completed-five count no longer holds." },
  PRICE_BROKE_INVALIDATION: { type: "HARD_RULE", text: "A closed bar after the last pivot already traded through this count's invalidation price." },
});

export const REGULAR_FLAT_MIN_B_RATIO = 0.9;

export function reject(rule, detail = {}) {
  return { rule, ruleType: RULES[rule]?.type || "HARD_RULE", ruleText: RULES[rule]?.text || null, ...detail };
}

// a is "beyond" b in direction dir (dir=+1: higher; dir=-1: lower).
export const beyond = (a, b, dir) => (dir > 0 ? a > b : a < b);
// For impulse up (dir=+1) "W2 beyond W1 origin" means W2 low below W1 low.
export const w2BeyondOrigin = (w1Origin, w2End, dir) => beyond(w1Origin, w2End, dir);

export function checkW2(p0, p2, dir) {
  return w2BeyondOrigin(p0, p2, dir) ? reject("W2_BEYOND_W1_ORIGIN", { w1Origin: p0, w2End: p2 }) : null;
}
export function checkW3BeyondW1(p1, p3, dir) {
  return beyond(p3, p1, dir) ? null : reject("W3_NOT_BEYOND_W1_END", { w1End: p1, w3End: p3 });
}
export function checkW4Overlap(p1, p4, dir) {
  // Up impulse: W4 low must stay above the W1 high.
  return beyond(p4, p1, dir) ? null : reject("W4_OVERLAPS_W1", { w1End: p1, w4End: p4 });
}
export function checkW3NotShortest(len1, len3, len5) {
  return len3 < len1 && len3 < len5 ? reject("W3_SHORTEST", { w1Length: len1, w3Length: len3, w5Length: len5 }) : null;
}
