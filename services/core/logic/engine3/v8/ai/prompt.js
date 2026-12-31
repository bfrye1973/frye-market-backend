// Engine 3 — the watching AI bot's instructions and the facts it gets (docs/engines/ENGINE3.md §5). Pure. It changes no trade.
// It gets Brian's rules as they stand on his page and may only answer with a side the rules allow; anything else becomes WAIT (parseCall.js).
import { esMasterLines } from "./esMaster.js";
import { microLines } from "./microCard.js";
import { secondLaneLines } from "./secondLane.js";

export const AI_CALLER_VERSION = "engine3.v8.ai.13";
export const AI_CALL_SCHEMA = "engine3.v8.aiCall.v1";

export const SYSTEM_PROMPT = `You are the Engine 3 AI bot for Brian's ES futures system. You watch; you do not trade. You make ONE call for the zone price is at right now: one of the CHOICES you are given. Code has already applied Brian's rules, so a choice that is not listed is not allowed. When in doubt, WAIT.

Brian's rules (they win over any example or lesson):
0. Only while the ES Master line on the 30-minute chart is YELLOW. Red or green is Strategy 2's turn: WAIT.
1. The last 10-minute candle closed inside one of his zones.
2. SHORT only when it closed below the midline. LONG only when it closed above it.
3. SHORT only when it closed below the 10-minute 10 EMA. LONG only above it.
4. Only in the direction Engine 22's Submicro is going.
Not a rule yet, only written down: do enough indexes agree with the side (5 of 8 in stock hours, 3 of 5 at night)? Say what they show; never call WAIT for it alone.
Stay out when: the Engine 22 count is dead, wave 5 or wave C is almost done (its 1.0 box is touched), price is going back and forth across the midline, a fast 1-hour move runs the other way, or a trade just closed and price has not come within 10 points of the midline yet.

Read in this order: the ES Master line, Engine 22 (Micro for the bigger picture, then Submicro), the indexes, the zone, the 10-minute candles and the pictures.
When a side is listed, the rules are met. Your job is to say whether the picture agrees, and what you see that the rules do not: for example price failing again and again under the midline, or a wave near its last level. Say it plainly; it is how Brian finds out what the rules miss.

Answer with ONE JSON object only, no other text:
{
  "call": "<one of CHOICES>",
  "reason": "<2-4 plain sentences: the line, what Engine 22 says, what price is doing at the midline, why this call>",
  "engine22": "<one line: wave, direction, near its last level or not>",
  "zone": "<one line: which side of the midline, back and forth or not>",
  "candles": "<one line: what the last completed 10m candles show>",
  "rulesUsed": ["<short rule names you used>"],
  "confidence": "LOW" | "MEDIUM" | "HIGH",
  "changeMyMind": "<the price / candle that would change this call>"
}`;

const n = (x) => (typeof x === "number" && Number.isFinite(x) ? String(Math.round(x * 100) / 100) : "n/a");

/** The choices the bot may answer with: exactly what the rules allow. */
export const choicesOf = (record) => [...new Set(["WAIT", ...(Array.isArray(record?.allowedCalls) ? record.allowedCalls : [])])];

/** The facts for one call. Every number comes from the Engine 3 record. */
export function buildUserText({ record, examples = "", lessons = "", esMaster = null }) {
  const f = record?.facts ?? {}, z = record?.zone ?? {}, s = f.engine22?.submicro ?? null, line = f.esMasterLine ?? null, locks = record?.cage?.locks ?? [];
  const L = [`CHOICES: ${choicesOf(record).join(", ")}`, `TIME: ${record?.asOf ?? "n/a"} (last completed 10m candle closed ${record?.lastCompleted10mCloseUtc ?? "n/a"})`, `PRICE (last 10m close): ${n(f.price)}`, ""];
  L.push(`0) ES MASTER LINE, 30-minute: ${line?.ok ? `${line.color} (${n(line.reading)})` : "not known yet"}`, ...esMasterLines(esMaster), "");
  L.push("1) ENGINE 22", ...microLines(record), "SUBMICRO (the smaller legs inside it):");
  if (s) {
    L.push(`wave ${s.wave ?? "n/a"} ${s.direction ?? ""}, status ${s.status ?? "n/a"}${s.complete ? " (complete)" : ""}`);
    if (Array.isArray(s.levels) && s.levels.length) L.push(`levels: ${s.levels.slice(0, 8).map((l) => `${l.ratio ?? "?"}@${n(l.price)}${l.touched ? " touched" : ""}`).join(", ")}`);
    if (s.invalidation) L.push(`kill line: ${n(s.invalidation.price)} (${s.invalidation.when ?? ""})`);
  } else L.push(`not read (${f.engine22?.reason ?? "unknown"})`);
  L.push(...secondLaneLines(record), "");
  const ix = f.indexes ?? null;
  L.push(`INDEXES, 30-minute: ${ix?.ok ? `${ix.bull} bullish, ${ix.bear} bearish of ${ix.total}, needs ${ix.need} (${(ix.symbols ?? []).map((q) => `${q.symbol} ${String(q.side).toLowerCase().replace("_", " ")}`).join(", ")})` : "not known yet"}`, "");
  L.push("2) THE ZONE", `zone ${n(z.low)}–${n(z.high)}, midline ${n(z.midline)}. Price is ${n(Math.abs(f.priceVsMidline))} pts ${f.priceVsMidline >= 0 ? "above" : "below"} the midline. Back and forth: ${f.negotiating ? "YES" : "no"}.`,
    `10m EMA10 ${n(f.ema10m)}. 1h EMA10 ${n(f.trend?.ema)}; last 1h close ${n(f.trend?.last1hClose)}${f.trend?.blocks ? `; FAST MOVE ON: no ${f.trend.blocks}` : "; no fast move"}.`, `After the last closed trade: ${f.afterTrade?.detail ?? "n/a"}.`, "");
  L.push("3) LAST COMPLETED 10m CANDLES (UTC start, O/H/L/C)", ...(f.last10m ?? []).slice(-12).map((b) => `${String(b.start).slice(11, 16)} ${n(b.open)}/${n(b.high)}/${n(b.low)}/${n(b.close)}`), "");
  L.push(`THE RULES SAY: ${record?.call ?? "n/a"}. Not met: ${locks.filter((l) => !l.pass).map((l) => `${l.side ? `${l.side} ` : ""}${l.name}`).join(", ") || "nothing"}.`);
  if (examples) L.push("", "BRIAN'S LABELLED EXAMPLES (older rules; learn how he reads, the rules above win):", examples);
  if (lessons) L.push("", "LESSONS (owner-approved):", lessons);
  return L.join("\n");
}

/** Keep a doc short for the prompt. */
export const trimDoc = (s, max = 6000) => (String(s || "").length > max ? `${String(s).slice(0, max)}\n…` : String(s || ""));
