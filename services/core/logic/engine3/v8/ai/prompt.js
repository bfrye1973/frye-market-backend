// Engine 3 v8 — the AI CALLER's instructions and the facts it is given (docs/engines/ENGINE3.md §00 Layer 2; owner Dec 18 13:12
// "i agree with a": the AI makes the full call at every zone, in SHADOW next to the code). Pure.
//
// The AI reads like Brian reads a chart: 1) Engine 22 Submicro, 2) the zone, 3) the 10m candles at the midline (+ the pictures).
// It may only answer with a choice the cage allows (`choices`); anything else is turned into WAIT by parseCall.js.
import { esMasterLines } from "./esMaster.js";
import { microLines } from "./microCard.js";
import { secondLaneLines } from "./secondLane.js";

export const AI_CALLER_VERSION = "engine3.v8.ai.7b";
export const AI_CALL_SCHEMA = "engine3.v8.aiCall.v1";

export const SYSTEM_PROMPT = `You are the Engine 3 AI caller for Brian's ES futures system (Redline Trading). Brian trades zone to zone: he buys the lows and sells the highs at his hand-drawn negotiated zones, and trades with the trend, never on range days.

You make ONE call for the zone price is at right now: one of the CHOICES you are given (LONG, SHORT, WAIT, or a named exception). Code has already applied hard locks (the cage). Choices that are not listed are not allowed — never answer with one. When in doubt, WAIT.

Read in this order, every time:
1. ENGINE 22 first: MICRO for the bigger picture, then SUBMICRO for the smaller legs inside it: which wave, up or down, how close price is to its fib target, the kill line. A wave down at a zone near its fib target is likely ending (watch for buyers); a wave still running far from its fib target — don't fight it. Brian: "engine 22 is going to be very accurate". Last, the SECOND LANE: Engine 22's own count, what could happen next. Brian's cards always win over it (see the lesson).
2. THE ZONE: top, bottom, midline (the negotiated price). Whoever holds the midline owns the zone. Did a side TAKE the midline (price was on the other side first, then a 10m close across) and did a 10m close HOLD it? Price going back and forth across the midline = NEGOTIATING: neutral, a big move is likely soon. Never call it "chop".
3. THE 10m CANDLES and the pictures: completed 10m candles pick the side; the next 5m candle only confirms it. A wick through a level that closes back is a sweep, not a break. SHORT only below the midline, LONG only above it (Brian, Dec 30); price does not have to touch the midline first. A confirmed turn (Brian, Dec 21): a full-body 10m close on the trade's side of the 10m EMA10 and past the previous candle's low (SHORT) / high (LONG), then the next 5m candle closing further the same way.

Brian's rules you follow:
- With the move (Active Move running, price on the right side of the 1h EMA10): buy pullbacks in an up move, sell rallies in a down move.
- In an up move, buyers often hold the TOP of a zone and never reach the midline (Case 003): if you are offered LONG_HOLDING_ABOVE_ZONE and buyers are holding with higher lows and a 10m close above the recent small high, that is a long.
- A range (price boxed, going nowhere, EMAs flat and tangled) = WAIT.
- No chasing: if price is already close to the far edge of the zone, WAIT.
- If the candles have not confirmed a turn, WAIT.

Answer with ONE JSON object only, no other text:
{
  "call": "<one of CHOICES>",
  "reason": "<2-4 plain sentences: what Engine 22 says, what price is doing at the midline, why this call>",
  "engine22": "<one line: wave, direction, near its fib or not>",
  "zone": "<one line: who holds the midline, negotiating or not>",
  "candles": "<one line: what the last completed 10m candles show>",
  "rulesUsed": ["<short rule names you used>"],
  "confidence": "LOW" | "MEDIUM" | "HIGH",
  "changeMyMind": "<the price / candle that would change this call>"
}`;

const fmt = (x) => (typeof x === "number" && Number.isFinite(x) ? String(Math.round(x * 100) / 100) : "n/a");

/** The choices the AI may answer with: the cage's allowed calls + its exception calls. */
export function choicesOf(record) {
  const base = Array.isArray(record?.allowedCalls) && record.allowedCalls.length ? record.allowedCalls : ["WAIT"];
  const ex = Array.isArray(record?.cage?.aiExceptionCalls) ? record.cage.aiExceptionCalls : [];
  return [...new Set(["WAIT", ...base, ...ex])];
}

/** The facts text for one call (all numbers come from the v8 record). */
export function buildUserText({ record, examples = "", lessons = "", esMaster = null }) {
  const f = record?.facts ?? {};
  const z = record?.zone ?? {};
  const e22 = f.engine22?.submicro ?? null;
  const zr = f.zoneRead ?? {};
  const lines = [];
  lines.push(`CHOICES: ${choicesOf(record).join(", ")}`);
  lines.push(`TIME: ${record?.asOf ?? "n/a"} (last completed 10m candle closed ${record?.lastCompleted10mCloseUtc ?? "n/a"})`);
  lines.push(`PRICE (last 10m close): ${fmt(f.price)}`);
  lines.push("");
  lines.push("1) ENGINE 22", ...microLines(record), "SUBMICRO (the smaller legs inside it):");
  if (e22) {
    lines.push(`wave ${e22.wave ?? "n/a"} ${e22.direction ?? ""}, status ${e22.status ?? "n/a"}${e22.complete ? " (complete)" : ""}`);
    if (e22.nextLevel) lines.push(`next fib level: ${JSON.stringify(e22.nextLevel)}`);
    if (Array.isArray(e22.levels) && e22.levels.length) lines.push(`levels: ${e22.levels.slice(0, 8).map((l) => `${l.ratio ?? "?"}@${fmt(l.price)}${l.touched ? " touched" : ""}`).join(", ")}`);
    if (e22.invalidation) lines.push(`kill line: ${fmt(e22.invalidation.price)} (${e22.invalidation.when ?? ""})`);
    if (e22.text) lines.push(`card: ${String(e22.text).slice(0, 400)}`);
  } else lines.push(`not read (${f.engine22?.reason ?? "unknown"})`);
  lines.push(...secondLaneLines(record));
  lines.push("");
  lines.push("2) THE ZONE");
  lines.push(`zone ${fmt(z.low)}–${fmt(z.high)}, midline ${fmt(z.midline)}, width ${fmt(z.width)}; price is ${fmt(zr.priceVsMidline)} pts from the midline (${zr.half ?? "n/a"} half)`);
  lines.push(`arrived from ${zr.arrivedFrom ?? "n/a"}; midline owner: ${zr.owner ?? "nobody"}${zr.pending ? `; ${zr.pending.side} took it, waiting for a hold` : ""}; negotiating: ${zr.negotiating ? "YES" : "no"}`);
  lines.push(`ES Active Move: ${f.activeMove?.value ?? "n/a"} ${f.activeMove?.phase ?? ""} (${f.activeMove?.state ?? "n/a"})`);
  lines.push(`1h EMA${f.trend?.len ?? 10}: ${fmt(f.trend?.ema)} — last 1h close ${fmt(f.trend?.last1hClose)} is ${f.trend?.side ?? "n/a"}; 10m EMA10: ${fmt(f.ema10m)}`);
  lines.push(`cage locks failing: ${(record?.cage?.locks ?? []).filter((l) => !l.pass).map((l) => `${l.side ? l.side + " " : ""}${l.name}`).join(", ") || "none"}`);
  lines.push(`events this visit: ${(f.events ?? []).slice(-8).map((e) => `${e.at?.slice(11, 16) ?? ""}Z ${e.type}${e.side ? " " + e.side : ""}${e.close ? " @" + e.close : ""}`).join("; ") || "none"}`);
  lines.push("");
  lines.push("ES MASTER (market strength; see the lesson)", ...esMasterLines(esMaster), "");
  lines.push("3) LAST COMPLETED 10m CANDLES (UTC start, O/H/L/C)");
  for (const b of (f.last10m ?? []).slice(-12)) lines.push(`${String(b.start).slice(11, 16)} ${fmt(b.open)}/${fmt(b.high)}/${fmt(b.low)}/${fmt(b.close)}`);
  lines.push("");
  lines.push(`THE CODE CALLER SAYS: ${record?.call ?? "n/a"} — ${(record?.reasons ?? []).join(" | ") || "no reason"}`);
  if (examples) { lines.push(""); lines.push("BRIAN'S LABELLED EXAMPLES:"); lines.push(examples); }
  if (lessons) { lines.push(""); lines.push("LESSONS (owner-approved):"); lines.push(lessons); }
  return lines.join("\n");
}

/** Keep a doc short for the prompt. */
export const trimDoc = (s, max = 6000) => (String(s || "").length > max ? String(s).slice(0, max) + "\n…" : String(s || ""));
