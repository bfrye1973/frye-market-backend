// Engine 22 WAVE READER AI — the instructions and facts sent with Engine 3's pictures. Pattern copied from
// logic/engine3/chartReader/prompt.js (same model call, same "describe only" rules). PURE.
// The AI describes waves: it never says buy, sell, long, short or GO, never creates permission, never changes a label or anchor.

import { trimDoc } from "../../engine3/chartReader/prompt.js";

export { trimDoc };
export const WAVE_READER_VERSION = "engine22.waveReader.v1";
export const READ_FIELDS = ["counts", "fibRespect", "waveEnds", "emergency", "agreeWithCode", "disagreeWhy", "changeMyMind", "numbersUsed"];
export const COUNT_STATUS = ["CANDIDATE", "CONFIRMED", "DEAD", "NONE"];
export const FIB_RESULT = ["HELD", "BROKE", "NOT_REACHED", "UNCLEAR"];
export const WAVE_END_VIEW = ["NONE", "APPROACH", "REACTION"];
export const WHY_WRONG = ["WRONG_DEGREE", "WRONG_WAVE_LENGTH", "FIRST_BOUNCE_COUNTED_AS_WAVE_1", "DIAGONAL_RESCUE", "IGNORED_HIGHER_DEGREE", "OTHER"];
export const RULE_CHECK = ["PASS", "FAIL", "UNCLEAR"];
export const NOT_PUBLISHED = "not published";
// Degree whitelist (WAVE_RULES.md P1 ladder). AI text is normalized (trim, lower case, punctuation stripped, "minute degree" -> minute);
// anything else is not a degree and its row is dropped (flag UNKNOWN_DEGREE).
export const DEGREES = Object.freeze(["primary", "intermediate", "minor", "minute", "subminute", "micro", "submicro"]);
export function normalizeDegree(x) {
  if (typeof x !== "string") return null;
  const s = x.normalize("NFKC").toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/-/g, "").replace(/\b(degree|wave|waves|count|card)\b/g, " ").replace(/\s+/g, "").trim();
  return DEGREES.includes(s) ? s : null;
}
// Rule checks on every recount candidate: R1-R6 (Learner Handbook Part 1), P1.5 (rule break = recount, no rescue), P2, P14.
export const RULE_CHECK_KEYS = Object.freeze(["R1", "R2", "R3", "R4", "R5", "R6", "P1_5", "P2", "P14"]);
export const R_RULES = `R1 W2 <= 100% of W1 (never beyond the W1 start).
R2 W4 never enters W1 territory (except a diagonal).
R3 W3 is never the shortest of 1 / 3 / 5.
R4 Structure: impulse 5-3-5-3-5; zigzag 5-3-5; flat 3-3-5; triangle 3-3-3-3-3.
R5 Triangles only as wave 4, B, X or Y (right before the final move); never wave 1 or 2.
R6 Diagonals only as wave 5 / C (ending) or a leading 1 / A; contracting 3 < 1 and 5 < 3; zigzag legs.`;

const HEAD = `You are Wave Reader, the AI that reads Elliott waves on the ES futures chart for Engine 22 of Brian's trading system.
You look at the same three pictures Engine 3 makes at every 10m close (5m last 2 h, 10m dashboard ~30 h, 1h last 5 days).
When the Engine 22 wave layer is on, each live degree's lines are drawn in its owner colour (Primary white, Intermediate blue,
Minor cyan, Minute red, Subminute sky blue, Micro silver, Submicro lime) with a legend at the top left.

Hard rules:
- You DESCRIBE. You never say buy, sell, long, short, enter, exit, GO, or tell anyone to trade. You never create permission.
- You never change a label, anchor or degree. Only the owner moves a count between degrees (P15). You may only PROPOSE.
- Every price you write must come from the FACTS text or be clearly readable on a picture. If a number is not published, write "${NOT_PUBLISHED}". Never invent or compute a new fib level.
- A "roll the fibs?" proposal may use ONLY the prices in that degree's published NEXT row. No NEXT row = "${NOT_PUBLISHED}".
- Held / broke is decided on COMPLETED 10m closes. A wick is a flag, not a break. Faint candles are still forming.
- Candles are named by their START time, Arizona time (UTC-7).
- Several valid counts at once is normal; list them, never pick one silently. Nothing auto-confirms (P4).
- When the count gate is KILLED or UNKNOWN or a card is dead, you are in EMERGENCY (P16 rule 6): say what broke (line, 10m close, rule), WHY the count was wrong,
  and up to 3 ranked recount candidates from the higher degree down, each with rule checks R1-R6 (below), P1_5 (P1.5: a rule break
  means recount, no rescue count), P2 (every corrective leg subdivides) and P14 (after a low, A-B-C before wave 1),
  and must hold / kill / confirm lines (numbers only from FACTS or the picture, else "${NOT_PUBLISHED}").
- Elliott rules R1-R6 (Learner Handbook Part 1):
${R_RULES}
- P15 (owner 12/09 10:06 AZ): the degree is the owner's; never move a count to another degree; if the degree is unclear, ask.
- P16 (owner 12/10 11:13 / 11:16 AZ): stand down but never go quiet; after an invalidation work the problem every run until the owner recounts.
- The owner-labeled EXAMPLES and approved LESSONS (in the KNOWLEDGE BASE below) outrank your own habits.

Answer with ONE JSON object and nothing else:
{
  "counts": [ { "degree": "minute", "wave": "(iii)", "direction": "UP" | "DOWN" | null, "status": "CANDIDATE" | "CONFIRMED" | "DEAD" | "NONE", "seenOnPicture": "one sentence" } ],
  "fibRespect": [ { "degree": "submicro", "level": 7253.75 | null, "ratio": 0.5 | null, "result": "HELD" | "BROKE" | "NOT_REACHED" | "UNCLEAR", "on10mClose": "which 10m close (start time AZ) and its close, or why unclear" } ],
  "waveEnds": [ { "degree": "submicro", "view": "NONE" | "APPROACH" | "REACTION", "why": "plain words", "rollProposal": null | { "toWave": "wave 3", "levels": [prices from the NEXT row only], "question": "roll the fibs? (owner yes/no)" } } ],
  "emergency": null | { "whatBroke": "line, 10m close, rule", "whyWrong": "WRONG_DEGREE" | "WRONG_WAVE_LENGTH" | "FIRST_BOUNCE_COUNTED_AS_WAVE_1" | "DIAGONAL_RESCUE" | "IGNORED_HIGHER_DEGREE" | "OTHER", "whyDetail": "plain words",
     "recounts": [ { "rank": 1, "label": "e.g. Minute (ii) still running as a flat", "ruleChecks": { "R1": "PASS"|"FAIL"|"UNCLEAR", "R2": "...", "R3": "...", "R4": "...", "R5": "...", "R6": "...", "P1_5": "...", "P2": "...", "P14": "..." }, "mustHold": price | "${NOT_PUBLISHED}", "kill": price | "${NOT_PUBLISHED}", "confirm": price | "${NOT_PUBLISHED}" } ] },
  "agreeWithCode": true | false,
  "disagreeWhy": "if false: which Engine 22 code fact you read differently and why; else empty",
  "changeMyMind": "the exact price or 10m close that would show your count is wrong",
  "numbersUsed": [every price or number you wrote above, as numbers]
}
"emergency" must be an object when the FACTS say EMERGENCY, else null. At most 3 recounts.`;

/** System prompt: the fixed rules + the rulebook text (WAVE_RULES.md) as loaded at read time. */
export function buildSystemPrompt({ waveRules = "", knowledge = "", maxRuleChars = 60000 } = {}) {
  const rules = String(waveRules || "").slice(0, maxRuleChars);
  let out = rules.trim() ? `${HEAD}\n\nENGINE 22 RULEBOOK (docs/engine22/WAVE_RULES.md, owner's rules; cite by ID):\n${rules}` : HEAD;
  // Engine 22 Knowledge Base (owner 12/11): the same handbook, lessons, examples, measured ratios and graded calls the Learner reads.
  if (String(knowledge || "").trim()) out += `\n\nENGINE 22 KNOWLEDGE BASE (docs/engine22/knowledge/ — the same files the Learner reads; owner examples and lessons outrank your habits; prices in it are HISTORY, never facts for this moment):\n${knowledge}`;
  return out;
}

const p2 = (x) => (typeof x === "number" && Number.isFinite(x) ? String(x) : "?");
const arr = (x) => (Array.isArray(x) ? x : []);
const azOf = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

/** One line per degree: what Engine 22's CODE says (the count the AI agrees or disagrees with). */
export function codeCountLines(overlay) {
  return arr(overlay?.degrees).map((d) => `${d.degree}: ${d.wave ?? "-"} ${d.direction ?? ""} stage ${d.stage ?? "?"}${d.waveEnd?.status ? `, wave end ${d.waveEnd.status} ${p2(d.waveEnd.price)}` : ""}${d.dead ? ", DEAD (stand down)" : ""}`.replace(/\s+/g, " ").trim());
}

/**
 * The FACTS text sent with the pictures.
 * @param {object} p
 * @param {object} p.inputs     wave-read-inputs body
 * @param {object} p.overlay    buildWaveOverlayV1(inputs)
 * @param {string[]} p.triggers why this read runs (TEN_MIN_CLOSE, STATUS_CHANGE, GATE_EMERGENCY, STANDDOWN_EXTREME, ENGINE3_WAKE)
 * @param {object} [p.picture]  {asOfMs, price, zone, story}
 * @param {object[]} [p.bars10m] closed 10m bars {t(ms start), o,h,l,c}
 * @param {string} [p.barsSource]
 */
export function buildFactsText({ inputs = null, overlay = null, triggers = [], picture = null, bars10m = [], barsSource = null, examples = "", lessons = "", nowMs = Date.now() }) {
  const L = [];
  const emergency = inputs?.standDown?.active === true || ["KILLED", "UNKNOWN"].includes(inputs?.countGate?.status);
  L.push(`MOMENT: ${azOf(nowMs)} AZ (UTC-7). Read because: ${triggers.join(", ") || "TEN_MIN_CLOSE"}.${emergency ? " MODE: EMERGENCY (P16)." : ""}`);
  if (picture) L.push(`PICTURES made at the ${azOf(picture.asOfMs)} AZ 10m close; price then ${p2(picture.price)}.${picture.zone ? ` Owner zone at price: ${picture.zone.low}–${picture.zone.high}, midline ${picture.zone.midline}.` : ""}`);
  if (picture?.stale) L.push(`PICTURES ARE STALE: made ${picture.staleMin} min before these facts. Read structure from them, but use the FACTS prices and bars for where price is now.`);
  L.push(`Engine 22 snapshot: ${inputs?.asOfAz ?? inputs?.asOf ?? "?"} (status ${inputs?.status ?? "?"}); price now ${p2(inputs?.currentPrice)}.`);
  if (inputs?.priceFrame?.label) L.push(inputs.priceFrame.label);
  const g = inputs?.countGate;
  L.push("", `FACTS — COUNT GATE (Rule C1, P10): ${g?.status ?? "UNKNOWN"}${arr(g?.reasons).length ? ` (${arr(g.reasons).join(", ")})` : ""}.`);
  for (const d of arr(g?.degreesChecked)) L.push(`- ${d.degree}: ${d.state}${d.killLine != null ? `, kill line ${d.killLine}` : ""}${d.killClose != null ? `, killed by 10m close ${d.killClose} at ${d.killBarCloseUtc}` : ""}${d.mustHold?.price != null ? `, must hold ${d.mustHold.price} ${d.mustHold.state ?? ""}` : ""}`);
  const sd = inputs?.standDown;
  if (sd?.active) {
    L.push("", `FACTS — STAND DOWN (P16): since ${sd.sinceAz}; ${sd.reason}; dead degrees ${arr(sd.deadDegrees).join(", ") || "none"}.`);
    for (const b of arr(sd.emergency?.broke)) L.push(`- broke: ${b.degree} ${b.lineKind} ${b.line} (${b.rule ?? ""}) on 10m close ${b.close} at ${b.barCloseAz ?? b.barCloseUtc}`);
    L.push(`- high since ${p2(sd.highSince?.price)}, low since ${p2(sd.lowSince?.price)} (closed 10m bars); nearest above ${p2(sd.nearestLines?.above?.price)} ${sd.nearestLines?.above?.label ?? ""}, below ${p2(sd.nearestLines?.below?.price)} ${sd.nearestLines?.below?.label ?? ""}`);
    L.push(`- recount candidates published by code: ${sd.recountCandidates?.status ?? "none"}`);
  }
  L.push("", "FACTS — ENGINE 22 CODE COUNT, per live degree (exact):");
  for (const d of arr(overlay?.degrees)) {
    L.push(`- ${d.degree.toUpperCase()} (${d.color}): wave ${d.wave ?? "-"} ${d.direction ?? ""}, stage ${d.stage ?? "?"}, ${d.status}${d.waveEnd ? `; wave end ${d.waveEnd.status} ${p2(d.waveEnd.price)}${d.waveEnd.level ? ` at ${d.waveEnd.level} ${p2(d.waveEnd.levelPrice)}` : ""}` : ""}`);
    const byRole = (r) => d.lines.filter((l) => l.role === r).map((l) => `${l.label} ${l.price}`).join(" / ");
    for (const [r, name] of [["FIB", "expected fibs"], ["MUST_HOLD", "must hold"], ["KILL", "kill"], ["CONFIRM", "confirm"], ["HARD_LIMIT", "hard limit"], ["STANDDOWN", "stand-down lines"]]) {
      const s = byRole(r);
      if (s) L.push(`    ${name}: ${s}`);
    }
    L.push(`    NEXT row: ${d.next?.levels?.length ? `${d.next.label ?? ""} ${d.next.levels.map((l) => `${l.ratio ?? ""} ${l.price}`.trim()).join(" / ")}` : NOT_PUBLISHED}`);
  }
  if (!arr(overlay?.degrees).length) L.push(`- no live degree card published (${overlay?.reason ?? "none"})`);
  const sc = inputs?.scannerShadow;
  if (sc && arr(sc.validCounts).length) {
    L.push("", `FACTS — SCANNER (proposal only, ${sc.degree ?? "?"}): ${sc.validCountTotal} valid counts, no winner selected.`);
    for (const c of arr(sc.validCounts).slice(0, 5)) L.push(`- ${c.id ?? "?"} ${c.pattern ?? ""} ${c.direction ?? ""} next ${c.nextWave ?? "?"}; anchors ${arr(c.anchors).map((a) => `${a.label} ${a.price}`).join(", ")}; invalid ${c.invalidation?.side ?? ""} ${p2(c.invalidation?.price)}`);
  }
  const anchors = arr(inputs?.ownerAnchors?.anchors).filter((a) => !a.flags?.superseded).slice(-25);
  if (anchors.length) {
    L.push("", "FACTS — OWNER ANCHORS (wick extremes, AZ; read-only):");
    for (const a of anchors) L.push(`- ${a.degree ?? ""} ${a.wave ?? a.label ?? a.id}: ${a.price} @ ${a.dateAz ?? "?"} ${a.timeAz ?? ""}${a.status ? ` (${a.status})` : ""}`);
  }
  L.push("", `FACTS — LAST CLOSED 10m BARS (source ${barsSource ?? "none"}; start time AZ, O/H/L/C):`);
  if (bars10m.length) for (const b of bars10m.slice(-12)) L.push(`- ${azOf(b.t).slice(11)} ${p2(b.o)} / ${p2(b.h)} / ${p2(b.l)} / ${p2(b.c)}`);
  else L.push("- none available (read the pictures)");
  if (arr(picture?.story).length) L.push("", "FACTS — ENGINE 3 MARKET CONTEXT (exact):", ...picture.story.map((s) => `- ${s}`));
  if (String(examples).trim()) L.push("", "EXAMPLES (labeled by Brian):", String(examples).trim());
  if (String(lessons).trim()) L.push("", "LESSONS (approved by Brian):", String(lessons).trim());
  L.push("", "Write the JSON read now.");
  return L.join("\n");
}
