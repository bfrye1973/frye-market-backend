// Engine 22 wave cards: wave sizes, wave names and directions. No prices, no dates.
export const DEGREES = Object.freeze(["primary", "intermediate", "minor", "minute", "micro", "submicro"]); // big to small
export const DEGREE_NAMES = Object.freeze({primary: "Primary", intermediate: "Intermediate", minor: "Minor", minute: "Minute", micro: "Micro", submicro: "Submicro"});
export const INTRADAY = Object.freeze(["micro", "submicro"]);   // short boxes (rule 3), and the two cards the bot runs (rule 8)
// Every wave of a pattern has its own name, so the second X of a W-X-Y-X-Z is "X2". Small letters are the legs of a triangle.
export const PATTERNS = Object.freeze({"1-5": Object.freeze(["1", "2", "3", "4", "5"]), "A-B-C": Object.freeze(["A", "B", "C"]), "W-X-Y": Object.freeze(["W", "X", "Y"]),
  "W-X-Y-X-Z": Object.freeze(["W", "X", "Y", "X2", "Z"]), "a-b-c-d-e": Object.freeze(["a", "b", "c", "d", "e"])});
export const flip = d => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);
export const signOf = d => (d === "UP" ? 1 : -1);
const AGAINST = ["2", "4", "B", "X", "X2", "b", "d"], STARTS_BACK = ["A", "W", "a"], TRIANGLE_LEGS = ["a", "b", "c", "d", "e"];
export const isAgainst = w => AGAINST.includes(w);                       // runs against the pattern's direction
export const startsCorrection = w => STARTS_BACK.includes(w);            // the first wave of a correction: measured on the move before it
export const isPullback = w => isAgainst(w) || startsCorrection(w) || TRIANGLE_LEGS.includes(w); // measured back over the last finished move
export const rulerWave = w => ({C: "A", Y: "W", Z: "W"})[w] ?? "1";       // every other wave is measured on the first wave of its pattern
export const waveDirection = (w, patternDirection) => (isAgainst(w) ? flip(patternDirection) : patternDirection);
export const isIntraday = degree => INTRADAY.includes(degree);
/** Micro and Submicro stand on their own next to Minute and bigger: the state of that count never makes them unsettled (Brian, 12/23 13:08, 14:18). */
export const standsAlone = (small, bigger) => isIntraday(small) && Boolean(bigger) && !isIntraday(bigger);
export const isKnownToReaders = pattern => pattern === "1-5" || pattern === "A-B-C";
/** The name today's readers use. They know W1 to W5 and A to C, and some make every letter a capital, so a new wave gets a name that cannot be
 *  taken for one of those: a W is not a W1, and leg a of a triangle is not a wave A. */
export const readerWave = w => (/^[1-5]$/.test(w) ? `W${w}` : /^[ABC]$/.test(w) ? w : TRIANGLE_LEGS.includes(w) ? `TRIANGLE_LEG_${w.toUpperCase()}` : `COMBO_${w}`);
export const waveText = w => (w === "X2" ? "the second wave X" : TRIANGLE_LEGS.includes(w) ? `leg ${w}` : `wave ${w}`);
/** The wave after this one. After a finished 1-5 the correction starts: A for short, its shape shows later. */
export const nextWave = (pattern, w) => PATTERNS[pattern][PATTERNS[pattern].indexOf(w) + 1] ?? (w === "5" ? "A" : null);
export const money = p => Number(p).toFixed(2);
