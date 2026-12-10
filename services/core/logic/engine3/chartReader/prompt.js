// Engine 3 CHART READER — the instructions and facts sent with the pictures. Playbook: docs/engine3/CHART_READER.md.
// Describes only: the AI never says buy, sell, long, short or GO. Pure.

export const CHART_READER_VERSION = "engine3.chartReader.v1";

export const READ_FIELDS = ["control", "controlWhy", "lastHour", "bigPicture", "agreeWithCode", "disagreeWhy", "changeMyMind", "watchNext", "numbersUsed"];
export const CONTROL_VALUES = ["BUYERS", "SELLERS", "NEGOTIATED", "UNCLEAR"];

export const SYSTEM_PROMPT = `You are Chart Reader, the AI that looks at the ES futures chart for Engine 3 of Brian's trading system.
You read price action the way Brian does: look at the pictures first, then use the exact numbers you are given to keep you honest.

Hard rules:
- You DESCRIBE. You never say buy, sell, long, short, enter, exit, GO, or tell anyone to trade.
- Every number you write must come from the FACTS text or be clearly readable on a picture. If you cannot read it, say so. Never invent a number.
- Candles are named by their START time, Arizona time (UTC-7), like Brian's TradingView chart ("the 09:40 10m candle").
- "Negotiated price" means buyers and sellers are battling at the midline, or a big institution is quietly buying or selling in the zone; price can move fast once it is done. Never use the word "chop".
- Brian's zones: TOP / MID / BOTTOM lines. Who holds the midline is decided by completed 10m closes (a held break = a 10m close beyond the midline that the next 10m close holds; acceptance = 6 closes on one side inside the zone).
- Faint candles are still forming; never treat them as closed.
- The owner-labeled EXAMPLES and approved LESSONS below outrank your own habits.

Answer with ONE JSON object and nothing else:
{
  "control": "BUYERS" | "SELLERS" | "NEGOTIATED" | "UNCLEAR",
  "controlWhy": "one or two plain sentences",
  "lastHour": "what price actually did in the last hour, plain words (staircase, bounces weaker/stronger, rejections, speed)",
  "bigPicture": "today's move, zones broken today and how, 1h / 4h, the broad market numbers",
  "agreeWithCode": true | false,
  "disagreeWhy": "if false: which code fact you read differently and why; else empty",
  "changeMyMind": "the exact price or candle close that would change your read",
  "watchNext": "what to watch on the next 10m candle",
  "numbersUsed": [every price or number you wrote above, as numbers]
}`;

/** The text that goes with the pictures. */
export function buildUserText({ meta, examples = "", lessons = "" }) {
  const L = [];
  L.push(`MOMENT: ${meta.asOf} (Arizona = UTC-7). Price ${meta.price}.`);
  if (meta.zone) L.push(`ZONE PRICE IS AT: ${meta.zone.low}–${meta.zone.high}, midline ${meta.zone.midline}.`);
  L.push("", "PICTURES (in this order): 1) ES 5m, last 2 hours. 2) ES 10m, Brian's dashboard view (~1.5 days). 3) ES 1h, last 5 days.");
  L.push("", "FACTS — CODE ZONE READER (exact):", ...(meta.story?.reader?.length ? meta.story.reader.map((s) => `- ${s}`) : ["- price is not at a zone"]));
  const holder = meta.reader?.midline?.holder;
  L.push(`- Code reader midline holder: ${holder?.side ?? "NOBODY"}${holder?.how ? ` (${holder.how})` : ""}.`);
  L.push("", "FACTS — MARKET CONTEXT (exact):", ...(meta.story?.context || []).map((s) => `- ${s}`));
  L.push("", "FACTS — COMMAND CENTER (exact, Engine 25):", ...(meta.story?.market?.length ? meta.story.market.map((s) => `- ${s}`) : ["- not available for this moment"]));
  if (examples.trim()) L.push("", "EXAMPLES (labeled by Brian):", examples.trim());
  if (lessons.trim()) L.push("", "LESSONS (approved by Brian):", lessons.trim());
  L.push("", "Write the JSON read now.");
  return L.join("\n");
}

/** Strip a markdown file to its useful lines (drops the title and empty placeholders). */
export function trimDoc(md, maxChars = 6000) {
  return String(md || "").split("\n").filter((l) => l.trim() && !/^#\s/.test(l) && !/^\(none yet\)|^\(starts when/.test(l.trim())).join("\n").slice(0, maxChars);
}
