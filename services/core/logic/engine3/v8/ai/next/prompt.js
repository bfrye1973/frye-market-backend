// Engine 3 v8 AI caller — NEXT teaching (owner Dec 21 19:15 "yes": build the new teaching and test it against the live one).
// NOT LIVE: only jobs/engine3AiTeachingTest.js imports this file. When Brian switches, it replaces ../prompt.js and the old one is
// deleted. The rules are written once, as principles, in docs/engine3/v8ai/next/TEACHING.md; the facts are worded in facts.js.
import { choicesOf } from "../prompt.js";
import { esMasterLines } from "../esMaster.js";
import { microLines } from "../microCard.js";
import { secondLaneLines } from "../secondLane.js";
import { engine22Lines, trendLines, confirmationLines, roomLines } from "./facts.js";

export const NEXT_AI_CALLER_VERSION = "engine3.v8.ai.8";

export const nextSystemPrompt = (teaching) => `You are the Engine 3 AI caller for Brian's ES futures system. Brian trades zone to zone at his hand-drawn negotiated zones. You make ONE call for the zone price is at right now: one of the CHOICES you are given. Choices that are not listed are not allowed.

${String(teaching ?? "").trim()}

Answer with ONE JSON object only, no other text:
{
  "call": "<one of CHOICES>",
  "reason": "<2-4 plain sentences: what Engine 22 says, what price is doing in the zone, why this call>",
  "engine22": "<one line: wave, direction, state, which side is open>",
  "zone": "<one line: who holds the zone, negotiating or not>",
  "candles": "<one line: what the last completed 10m candles show, confirmed or not>",
  "rulesUsed": ["<short rule names you used>"],
  "confidence": "LOW" | "MEDIUM" | "HIGH",
  "changeMyMind": "<the price / candle that would change this call>"
}`;

const n = (x) => (typeof x === "number" && Number.isFinite(x) ? String(Math.round(x * 100) / 100) : "n/a");

/** The facts text for one call. The code's own call is NOT shown: the AI makes its own full call and both are scored side by side. */
export function nextUserText({ record, examples = "", lessons = "", esMaster = null }) {
  const f = record?.facts ?? {}, z = record?.zone ?? {}, zr = f.zoneRead ?? {};
  const L = [`CHOICES: ${choicesOf(record).join(", ")}`, `TIME: ${record?.asOf ?? "n/a"} (last completed 10m candle closed ${record?.lastCompleted10mCloseUtc ?? "n/a"})`, ""];
  L.push("1) ENGINE 22", ...microLines(record), "SUBMICRO (the smaller legs inside it):", ...engine22Lines(record), ...secondLaneLines(record), "");
  L.push("2) THE 1h", ...trendLines(record), "ES Master (market strength; see the lesson):", ...esMasterLines(esMaster), "");
  L.push("3) THE ZONE", `Zone ${n(z.low)}–${n(z.high)}, midline ${n(z.midline)}. Price ${n(f.price)}.`,
    `Price came from ${zr.arrivedFrom ?? "n/a"}. Zone held by: ${zr.owner === "SHORT" ? "sellers" : zr.owner === "LONG" ? "buyers" : "nobody"}. Negotiating: ${zr.negotiating ? "YES" : "no"}.`, ...roomLines(record),
    `This visit: ${(f.events ?? []).filter((e) => !/^GO/.test(e.type)).slice(-8).map((e) => `${e.at?.slice(11, 16) ?? ""}Z ${e.type}${e.side ? " " + e.side : ""}${e.close ? " @" + e.close : ""}`).join("; ") || "nothing yet"}`, "");
  L.push("4) THE CANDLES", ...confirmationLines(record), "Last completed 10m candles (UTC start, O/H/L/C):");
  for (const b of (f.last10m ?? []).slice(-12)) L.push(`${String(b.start).slice(11, 16)} ${n(b.open)}/${n(b.high)}/${n(b.low)}/${n(b.close)}`);
  if (examples) L.push("", "BRIAN'S LABELLED EXAMPLES:", examples);
  if (lessons) L.push("", "LESSONS (owner-approved):", lessons);
  return L.join("\n");
}
