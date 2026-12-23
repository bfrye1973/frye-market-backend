// Engine 22 wave cards: wave sizes, wave names and directions. No prices, no dates.
export const DEGREES = Object.freeze(["primary", "intermediate", "minor", "minute", "micro", "submicro"]); // big to small
export const DEGREE_NAMES = Object.freeze({primary: "Primary", intermediate: "Intermediate", minor: "Minor", minute: "Minute", micro: "Micro", submicro: "Submicro"});
export const INTRADAY = Object.freeze(["micro", "submicro"]);   // short boxes (rule 3), and the two cards the bot runs (rule 8)
export const PATTERNS = Object.freeze({"1-5": Object.freeze(["1", "2", "3", "4", "5"]), "A-B-C": Object.freeze(["A", "B", "C"])});
export const flip = d => (d === "UP" ? "DOWN" : d === "DOWN" ? "UP" : null);
export const signOf = d => (d === "UP" ? 1 : -1);
export const isAgainst = w => w === "2" || w === "4" || w === "B";       // runs against the pattern's direction
export const isPullback = w => isAgainst(w) || w === "A";                // measured back over the last finished move
export const waveDirection = (w, patternDirection) => (isAgainst(w) ? flip(patternDirection) : patternDirection);
export const isIntraday = degree => INTRADAY.includes(degree);
export const readerWave = w => (/^[1-5]$/.test(w) ? `W${w}` : w);        // the name today's readers use
// Locked page: 1, 3 and 5 hold five smaller waves; 2, 4, A, B and C hold a smaller a-b-c.
export const patternInside = w => (w === "1" || w === "3" || w === "5" ? "1-5" : "A-B-C");
export const nextWave = w => ({"1": "2", "2": "3", "3": "4", "4": "5", "5": "A", A: "B", B: "C"})[w] ?? null;
export const money = p => Number(p).toFixed(2);
