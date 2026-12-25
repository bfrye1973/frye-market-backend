// Engine 22 wave cards: what a submission may contain, and how big it may be. Nobody looks at a bot count before it is live, so a field that
// is not on this list, or a text that is not a text, is refused by name and never saved.
const POINT = {price: "price", contract: "short", at: "short", note: "text"}, LINE = {price: "price", contract: "short", side: "short"}, PARENT = {degree: "short", wave: "short"};
const MOVE = {from: POINT, to: POINT, inside: [POINT, 4], label: "text", finished: "short"}, DIAGONAL = {ownerYes: "yesno", words: "long", zigzagLegs: "yesno"};
export const COUNT = {degree: "short", blank: "yesno", pattern: "short", direction: "short", points: [POINT, 6], lastMove: MOVE, correction: "short", diagonal: DIAGONAL, parent: PARENT,
  shown: [MOVE, 5], possibleEnd: POINT, abcLookedFor: "yesno", bringBack: "yesno", ownLine: LINE, note: "text"};
const perCard = x => Object.fromEntries(["primary", "intermediate", "minor", "minute", "micro", "submicro"].map(d => [d, x]));
const BOXES = perCard(["price", 6]), IDEA = {name: "text", prove: LINE, kill: LINE, counts: perCard(COUNT), boxes: BOXES};
export const ROLL = {from: "short", to: "short", points: "price", feedSwitchUtc: "short", source: "text", approvedBy: "short", approvedOn: "short"};
/** What submitCount is sent, and what saveCounts is sent. */
export const SUBMISSION = {author: "short", who: "text", reason: "text", words: "long", saidAz: "short", status: "short", replaces: perCard("text"), counts: perCard(COUNT), ideas: [IDEA, 10], pickIdea: "price", boxes: BOXES, roll: ROLL};
// The most ideas a count may have is a rule of its own (countFile.js), with its own words.
export const CHANGE = {by: "short", who: "text", reason: "text", words: "long", saidAz: "short", counts: [COUNT, 6], ideas: [IDEA, 10], boxes: BOXES, roll: ROLL};

const LENGTH = {short: 30, text: 300, long: 2000}; // characters
export const MAX_SIZE = 20000; // characters, the whole submission
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
function look(v, shape, where, out) {
  if (v === undefined || v === null || out.length >= 10) return;
  if (Array.isArray(shape)) {
    if (!Array.isArray(v)) out.push(`${where} is not a list`);
    else if (v.length > shape[1]) out.push(`${where} has more than ${shape[1]}`);
    else v.forEach((x, i) => look(x, shape[0], `${where} ${i + 1}`, out));
  } else if (isObj(shape)) {
    if (!isObj(v)) { out.push(`${where} is not readable`); return; }
    for (const k of Object.keys(v)) if (!Object.hasOwn(shape, k)) { if (v[k] !== undefined) out.push(`${where} has a field that does not belong there: ${k.slice(0, 30)}`); } else look(v[k], shape[k], `${where}, ${k}`, out);
  } else if (shape === "price") { if (typeof v !== "number" || !Number.isFinite(v)) out.push(`${where} is not a number`); }
  else if (shape === "yesno") { if (typeof v !== "boolean") out.push(`${where} is not yes or no`); }
  else if (typeof v !== "string") out.push(`${where} is not a text`);
  else if (v.length > LENGTH[shape]) out.push(`${where} is longer than ${LENGTH[shape]} characters`);
}
/** Every reason this may not be read any further, or []. */
export function shapeProblems(value, shape, name) {
  let size;
  try { size = JSON.stringify(value).length; } catch { return [`${name} cannot be read`]; }
  if (size > MAX_SIZE) return [`${name} is too big: ${size} characters, ${MAX_SIZE} is the most`];
  const out = [];
  look(value, shape, name, out);
  return out;
}
