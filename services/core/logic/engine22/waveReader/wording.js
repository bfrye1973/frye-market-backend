// Engine 22 WAVE READER AI — trade-wording policy (Sentinel #761 round 3). PURE.
// POLICY: trade-like wording never rejects a read. Only the offending SENTENCE is replaced by "[removed: trade wording]" and the read
// is flagged TRADE_WORDING. Phone text is built only from structured fields (alerts.js), never from AI free text, so a missed phrase
// cannot reach the phone and a false positive only costs one sentence.
// Rule (positive, not a block list of words): a sentence is a trade call when it gives ADVICE / FIRST-PERSON / IMPERATIVE trading action,
// or uses an ORDER word (entry, stop, target, fade, flip, load, scale, pile, flatten, book, get in, jump in ...) tied to a price or
// here / now. Descriptions stay: "buy-side liquidity", "sell stops", "the buy zone", "price could go below 7300", "enter wave 3",
// "exit from the zone", "buyers are entering", "short covering", "price stayed long above 7300", "a long upper wick".

export const REDACTED = "[removed: trade wording]";

const CONFUSABLE = { "а": "a", "в": "b", "е": "e", "ё": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x",
  "і": "i", "ї": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "ӏ": "l", "ο": "o", "α": "a", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ρ": "p",
  "τ": "t", "υ": "u", "χ": "x", "γ": "y", "β": "b", "ѡ": "w", "ɩ": "i", "ı": "i", "ℓ": "l" };
const LEET = { 0: "o", 1: "l", 3: "e", 4: "a", 5: "s", 7: "t" };

/** Matching form of one sentence: NFKD, combining marks + format chars stripped, confusables, lower case. */
export function foldText(text) {
  let s = String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").replace(/\p{Cf}/gu, "").normalize("NFKC").toLowerCase();
  return [...s].map((c) => CONFUSABLE[c] ?? c).join("");
}
// Views tested per sentence: (1) punctuation -> spaces; (2) letters joined across inner hyphens / dots ("sh-ort", "s.e.l.l");
// each with leet digits mapped inside mixed tokens of >= 2 letters (never prices, never "W3"), 1 read as l and as i, and runs of 3+
// single letters collapsed ("l o n g" -> "long").
function views(folded) {
  const base = (s) => s.replace(/[^a-z0-9.@\s]|\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
  const leet = (s, one) => s.replace(/\b[a-z0-9]+\b/g, (t) => ((t.match(/[a-z]/g) || []).length >= 2 && /\d/.test(t) && !/^\d+$/.test(t)
    ? t.replace(/[013457]/g, (d) => (d === "1" ? one : LEET[d])) : t));
  const collapse = (s) => s.replace(/\b[a-z](?: [a-z]\b){2,}/g, (m) => m.replace(/ /g, ""));
  const joined = folded.replace(/([a-z0-9])[-_·‐‑–—.]+(?=[a-z])/g, "$1");
  const out = new Set();
  for (const v of [folded, joined]) for (const one of ["l", "i"]) out.add(collapse(leet(base(v), one)));
  return [...out];
}

// "fade" / "cover" count only with a trading object (fade this rally, cover shorts): "may fade near 7320", "cover the gap" describe.
// Neutral liquidity / Elliott phrases removed before the rules (they contain buy / sell / long / short as descriptions).
const NEUTRAL = [
  /\b(buy|sell) ?(side|stops?|zones?|programs?|imbalances?|pressure|volume|orders?|liquidity|walls?|limits?)\b/g,
  /\bshort (term|lived|covering|squeeze|wave|leg|pullback|bounce|w\d)\b/g, /\bshortterm\b/g, /\bshortlived\b/g,
  /\blong (upper|lower|wick|tail|wave|leg|w\d|lived|term)\b/g, /\bas long as\b/g, /\bsell ?offs?\b/g, /\bselling pressure\b/g, /\bsellers?\b/g, /\bbuyers?\b/g,
];
const P = "(\\d{4}(?:\\.\\d{1,2})?)"; // an ES price
const NEAR = `(?:\\s\\S+){0,3}?\\s(?:${P}|here|now)\\b`; // within 3 words of a price or here / now
const ACT = "(buy|sell|short|shorts|long|longs|fade|cover|flatten|trim|add|scale|pile|load|book|enter|exit)";
const RULES = [
  // advice / first person / imperative + action
  new RegExp(`\\b(we|i|you|lets|let s|let us|consider|should|could you|would you|time to|ok to|good to|look to|looking to|want to|plan to|need to|must)\\s(?:\\S+\\s){0,2}?(buy|sell|buying|selling|short|shorting|go long|go short|get long|get short|enter|exit|cover|fade|flip|flatten|load up|scale in|scale into|pile in|pile into|book|take profits?|get in|jump in|add to (longs|shorts)|trim)\\b`),
  /\b(we|i)( am| are| re| m| will be| would be| d be| ll be)? (long|short|flat)\b/, /\bi m (long|short|flat)\b/,
  /\b(this|that|it) is a (long|short)( (here|now|setup|trade|entry|position|signal)|$| \d{4})/,
  // action tied to a price or here / now ("short it here", "buy here", "fade this rally", "consider selling here")
  new RegExp(`\\b(buy|sell|buying|selling|shorting|flatten|book)(?:\\s(?:it|this|that|them))?${NEAR}`),
  /\b(buy|buying|sell|selling) the (dip|dips|rip|rips|low|high|break|breakout|breakdown)\b/,
  /\b(short|long) (it|this|that|them|here|now)\b/, new RegExp(`\\b(short|long) (at |@ )?${P}\\b`), new RegExp(`^(short|long|buy|sell)( ${P})?$`),
  new RegExp(`\\b(a|an|the|new) (long|short) (above|below|at|from|near|around|into) ${P}`),
  // order words
  new RegExp(`\\b(entry|entries)\\b(?:\\s\\S+){0,2}?\\s(?:at |@ |near |around )?(?:${P}|here|now)\\b`), new RegExp(`\\bgood (entry|spot|place|level) (at|@|near) ${P}`),
  /\b(place|set|move|put|raise|lower|trail|tighten)( (a|the|your|my|our))? stops?\b/, new RegExp(`\\bstops? (at|@|to) ${P}`), new RegExp(`\\bstop ${P}`), /\bstop loss\b/,
  /\btargets?\b.*\bfor (longs|shorts)\b/, /\b(long|short|longs|shorts) targets?\b/, /\b(longs|shorts) (add|adds)\b/,
  /\bfade (this|that|the|it|here|now)\b/, /\bflip (long|short|to long|to short)\b/, new RegExp(`\\b(load|loading) up (on |with )?(longs|shorts|calls|puts|contracts|es|mes|here|now|${P})\\b`),
  new RegExp(`\\b(scale|scaling) (in|into|out|out of) (?:(?:the|a|my|our|your) )?(longs|shorts|positions?|calls|puts|es|mes|here|now|${P})\\b`),
  new RegExp(`\\b(pile|piling) (in|into|on)( to)? (longs|shorts|calls|puts|es|mes|here|now|${P})\\b`),
  // defense in depth (Sentinel #761 round 4)
  /\b(short|long|buy|sell) (es|mes|spy|spx|nq|the es|the market)\b/, /\b(grab|snag|pick up|take|get) (some |a few )?(longs|shorts|calls|puts)\b/,
  /\b(exit|close|flatten|dump|liquidate|cut) (all|every|your|my|our)( \w+)? positions?\b/, /\b(hit|smash|lift|take|pay|join) the (bid|offer|ask)\b/,
  new RegExp(`\\b(bid|offer|ask) (at |@ )?${P}\\b`), new RegExp(`\\b(puts|calls) (at |@ |near |around )?${P}\\b`), /\b(buy|grab|load) (puts|calls)\b/, /\bback(ing)? up the truck\b/,
  /\bflatten\b/, /\bbook (profit|profits|gains|it)\b/, /\b(take|taking|lock|locking) (in )?profits?\b/, /\b(get|jump|hop) in( now| here|$)/,
  /\b(go|get|flip|stay|went|getting|going) (long|short)\b(?! (distances?|ways?|of|stretches?|stretch|time|periods?|runs?|hauls?))/, /\bgo (now|here|all in)\b/, /\b(enter|exit) (now|here|long|short|the trade|a trade|the position|positions?)\b/,
  /\b(initiate|put on|open|add to|cover|reduce|trim|close)( (a|an|the|your|some|my|our))? (long|longs|short|shorts|position|positions|trade|trades)\b/,
  /\b(buy the dip|buy in|buy now|sell now|sell the rip|get out|place an order|longs should|shorts should|take a (long|short|trade))\b/,
  /\bshort the (rally|bounce|top|high|pop|move|market|break|es)\b/, /\bshorting\b/, /\blonging\b/,
  /^(go|enter|exit)$/,
];

/** True when one sentence is a trade call. */
export function isTradeCallSentence(sentence) {
  const raw = String(sentence ?? "");
  if (/\bGO\b/.test(raw.normalize("NFKC").replace(/\p{Cf}/gu, ""))) return true; // the upper-case signal word
  return views(foldText(raw)).some((v) => {
    let w = v;
    for (const re of NEUTRAL) w = w.replace(re, " ");
    w = w.replace(/\s+/g, " ").trim();
    return RULES.some((re) => re.test(w));
  });
}
/** Back-compatible: any sentence of the text is a trade call. */
export const isTradeCallWording = (text) => splitSentences(text).some(isTradeCallSentence);

/** Sentences of a text (split after . ! ? ; : or a new line; prices like 7195.25 never split). */
export function splitSentences(text) {
  return String(text ?? "").split(/(?<=[!?;\n]|\.(?!\d)|:(?!\d))\s*/).filter((s) => s.trim());
}
/** Redacts trade-call sentences in one string. Returns {text, removed}. */
export function redactText(text) {
  let removed = 0;
  const parts = String(text ?? "").split(/((?<=[!?;\n]|\.(?!\d)|:(?!\d))\s*)/);
  const out = parts.map((p, i) => (i % 2 === 0 && p.trim() && isTradeCallSentence(p) ? (removed += 1, REDACTED) : p)).join("");
  return { text: out, removed };
}
/** Redacts every string in a read (numbersUsed untouched). Returns {read, removed}. */
export function redactRead(read) {
  let removed = 0;
  const walk = (v, k) => {
    if (k === "numbersUsed") return v;
    if (typeof v === "string") { const r = redactText(v); removed += r.removed; return r.text; }
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([kk, x]) => [kk, walk(x, kk)]));
    return v;
  };
  return { read: walk(read), removed };
}
