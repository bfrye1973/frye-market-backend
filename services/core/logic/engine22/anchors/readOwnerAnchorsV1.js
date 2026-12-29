// Engine 22 Recorder: reader + validator for the single owner-anchor file.
// Research only. Fails closed: if the file is missing or invalid, callers get the
// built-in fallback values (identical to the values cards showed before the file
// existed) and `source` says FALLBACK_BUILT_IN.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {validateContractRoll, normalizeEsContract, FALLBACK_CONTRACT_ROLL} from "../roll/contractRollV1.js";

export const OWNER_ANCHORS_SCHEMA = "engine22.ownerAnchors.v1";
export const DEFAULT_OWNER_ANCHORS_FILE = fileURLToPath(new URL("../../../data/engine22/owner-anchors.json", import.meta.url));
export const ANCHOR_SOURCE_FILE = "OWNER_ANCHORS_FILE";
export const ANCHOR_SOURCE_FALLBACK = "FALLBACK_BUILT_IN";

export const DEGREES = ["primary", "intermediate", "minor", "minute", "subminute", "micro", "submicro"];
export const STATUSES = ["OWNER_APPROVED", "CANDIDATE", "PENDING_OWNER_CONFIRMATION", "SUPERSEDED", "SCANNER_PROPOSAL", "REJECTED"];
// Card roles the dashboard needs. Each must have exactly one CURRENT anchor with status OWNER_APPROVED.
// Point in time (A11): a role may also keep earlier anchors that were in force before a later owner
// decision. Such an anchor has status SUPERSEDED and `supersededFromUtc`; its successor has
// `publishFromUtc` equal to that time. Cards evaluated before the change use the earlier anchor,
// so Replay never shows a later decision early (cardAnchorsAt(ms)).
export const REQUIRED_CARD_ROLES = [
  "primary.structuralReference", "intermediate.structuralReference",
  "micro.w1.low", "micro.w1.high", "submicro.w1.low", "submicro.w1.high",
];
const ROLES_NEEDING_LABEL = ["primary.structuralReference", "intermediate.structuralReference"];
// Optional card roles (A11, owner 2026-12-01): a completed W2 low. The Micro/Submicro cards switch to
// W3 UP while one is in force. Only an OWNER_APPROVED current one is active and checked; one with any
// other status (CANDIDATE, REJECTED, ...) is ignored for that degree only: that card keeps the W2 view
// and the rest of the file still loads (A11 review M2).
export const OPTIONAL_CARD_ROLES = ["micro.w2.low", "submicro.w2.low", "submicro.sequence.origin", "submicro.w5.end", "micro.w3.high", "submicro.w3.high", "micro.w4.first.low", "submicro.w4.first.low", "micro.w4.b.high", "submicro.w4.b.high", "micro.w4.low", "submicro.w4.low",
  "micro.w5.inner1.high", "submicro.w5.inner1.high", "micro.w5.inner2.low", "submicro.w5.inner2.low", "micro.w5.inner3.high", "submicro.w5.inner3.high",
  "minute.w1.low", "minute.w1.high", "minute.w2.low", "minor.w1.low",
  "micro.w2.a.low", "submicro.w2.a.low", "micro.w2.b.high", "submicro.w2.b.high",
  "minute.w3.high", "minute.w4.a.low", "minute.w4.b.high", "minute.w4.c.low", "micro.w5.high",
  "minute.w2.a.low", "minute.w2.b.high", "minor.w1.high", "minor.w2.low",
  "minute.w2.c.low", "submicro.s1.high", "submicro.s2.low", "minute.w2.invalidation",
  "subminute.a.low", "subminute.b.high", "subminute.c.low", "subminute.w1.high", "subminute.w2.low",
  "submicro.tri.a.low", "submicro.tri.b.high", "submicro.tri.c.low", "submicro.tri.d.high", "submicro.tri.e.low",
  "submicro.p14.a.low", "submicro.p14.b.high", "minute.w2.stop.line",
  "submicro.ra.a.low", "submicro.ra.a.high", "submicro.ra.b.low", "submicro.ra.c.high",
  "micro.ab.a.low", "micro.ab.a.high", "submicro.cb.a.low", "submicro.cb.b.high", "minute.w2.end.1214", "micro.b.low.1214b",
  "minute.ii1215.i.low", "minute.ii1215.i.high", "minute.ii1215.low.so.far",
  "submicro.s1215.a.high", "submicro.s1215.a.low", "submicro.s1215.b.high", "micro.m1215.high", "micro.m1215.low.so.far",
  "submicro.o1215.a.start", "submicro.o1215.a.end", "submicro.o1215.b.end", "submicro.o1215.c.end",
  "micro.o1216.a.start", "micro.o1216.a.end", "micro.o1216.b.end", "micro.o1216.c.end",
  "submicro.o1216.w1.start", "submicro.o1216.w1.end", "submicro.o1216.w2.low",
  "minute.r1217.i.start", "minute.r1217.w1.start", "minute.r1217.w1.end", "minute.r1217.w2.low", "minute.r1217.w3.high", "minute.r1217.w4.low", "minute.r1217.i.end",
  "submicro.r1218.w1.start", "submicro.r1218.w1.end", "submicro.r1218.w2.low", "submicro.r1218.w3.high", "submicro.r1218.w4.low", "submicro.r1218.w5.high",
  "minute.r1218.i.start", "minute.r1218.w1.start", "minute.r1218.w1.end", "minute.r1218.w2.low", "minute.r1218.w3.high", "minute.r1218.w4.low", "minute.r1218.i.end",
  "submicro.r1222.w5.high", "micro.r1222.a.end", "submicro.r1222.a.end", "submicro.r1222.b.end", "micro.r1222.b.end",
  "submicro.r1223.b.end",
  "minute.r1227.w1.start", "minute.r1227.w1.end", "minute.r1227.w2.low", "micro.r1227.w1.end", "micro.r1227.w2.low",
  "submicro.r1227.w1.end", "submicro.r1227.w2.low",
  "submicro.r1229.a.start", "submicro.r1229.a.end", "submicro.r1229.b.end"];
// Owner degree shift 2026-12-07 08:18-08:34 AZ (from RECOUNT_1207_UTC): Minute (i) = 6982.50 -> 7438.25 and Minute (ii) DOWN marked by
// its legs: minute.w2.a.low, minute.w2.b.high (correctionType optional: the owner did not name the pattern; without one B must stay
// below the A start = the (i) high). minute.w2.b.high may carry legLowSoFar {price, dateAz, timeAz} = the owner's C low so far (not a
// wave end). The old Minute (i)/(ii) moves up a degree: minor.w1.high / minor.w2.low (Minor 1 / 2; owner may rename). Optional, point in time.
export const MINUTE_W2_ROLES = ["minute.w2.a.low", "minute.w2.b.high"];
// Owner 2026-12-08 06:12 AZ (from RECOUNT_1208_UTC): Minute (ii) C end CANDIDATE (minute.w2.c.low) and, inside the candidate Minute (iii),
// Submicro 1 up high (submicro.s1.high; Submicro 1 starts at the C low) and the Submicro 2 low so far (submicro.s2.low, a running point,
// not a wave end). Optional, point in time. Fail closed (builder): C low below B and above the (i) start; Submicro 1 high above the C low
// and after it; Submicro 2 low between them and after the Submicro 1 high.
export const MINUTE_III_ROLES = ["minute.w2.c.low", "submicro.s1.high", "submicro.s2.low"];
// Owner 2026-12-08 08:41 AZ ("lets make the invalidation zone 7190 not 7209"), from OWNER_INVALIDATION_1208_UTC: an owner OVERRIDE of the
// Minute (iii) MUST HOLD / Submicro 2 hard-limit line (data, not a new rule type). A price line, not a pivot: dateAz / timeAz = the owner
// decision time; lineType INVALIDATION_10M_CLOSE_BELOW. Optional, point in time; needs the (ii) C low in force. Fail closed (builder): the
// line must sit below the C low and above the (i) start, else the rule-based line (the C low) stays.
export const OWNER_LINE_ROLES = ["minute.w2.invalidation"];
// Owner 2026-12-08 15:03 AZ ("update strategy cards subminute"; WAVE_RULES P14 "label A-B-C before wave 1"), from SUBMINUTE_ABC_1208_UTC:
// after the Minute (ii) low, Subminute (A) = first low, (B) = first bounce high, (C) = higher retest low (all CANDIDATE); Subminute (1) up
// starts at (C); subminute.w2.low = the Subminute (2) low so far (a running point, not a wave end). Optional, point in time; needs the
// (ii) C low in force. Fail closed (builder): A above the (ii) C low and after it; B above A and after it; C above A, below B, after B;
// (1) high above C and after it; (2) low between C and the (1) high and after it. Supersedes submicro.s1.high / submicro.s2.low.
export const SUBMINUTE_ABC_ROLES = ["subminute.a.low", "subminute.b.high", "subminute.c.low", "subminute.w1.high", "subminute.w2.low"];
// Owner 2026-12-09 10:51 AZ ("just update submicro saying were are abcde pattern waiting on direction no trades should be taken"), from
// TRIANGLE_1209_UTC; WAVE_RULES P15 (the degree is the owner's: owner 12/09 10:06 AZ "i never said to move to subminute. subminute should be
// 0 right now ... it should of been submicro"). The A-B-C-D-E points after the Minute (ii) drop sit on the SUBMICRO card (candidate);
// the Subminute points end at the same time (Subminute = (0), no owner count). Optional, point in time; A needs the (ii) C low in force,
// each later point the one before it. Every point carries ownerQuote (verbatim) + ownerQuoteAz (P15.4). submicro.tri.e.low may carry
// watchLines {up: {holdAbove, through[]}, down: {closeBelow}} (owner 12/09 10:39 AZ deciding lines; prices in the ES band). Fail closed
// (builder): A below C and E; B and D above C and E; D not above B (contracting); every point after the one before it. C vs E is not
// checked (owner chart shows C below E; feed C 7212.75 is above E 7212.00: owner price to record, priceToConfirm).
export const SUBMICRO_TRIANGLE_ROLES = ["submicro.tri.a.low", "submicro.tri.b.high", "submicro.tri.c.low", "submicro.tri.d.high", "submicro.tri.e.low"];
// Owner 2026-12-11 06:05 AZ ("i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot
// can start doing its job"), from P14_1211_UTC: P14 A-B-C after the Minute (ii) low on the SUBMICRO card. submicro.p14.a.low = A (first
// low; also the Minute (ii) end CANDIDATE), submicro.p14.b.high = B (first bounce high); C = retest in progress (closed 10m bars, no
// anchor). minute.w2.stop.line = the ONE stop-new-trades line (10m close below): the Minute (ii) hard limit 6982.50 (owner 06:43 AZ "Yes1
// 6982.50 is correct"; ownerToConfirm 13:05Z-13:43Z): a one-line change in the file. A close below A then voids only the A-B-C (P14(d)). Every point carries ownerQuote + ownerQuoteAz (P15.4). Optional,
// point in time; B needs A, the stop line needs A. Fail closed (builder): B above A and after it; A above the Minute (ii) hard limit; the
// stop line at or below A. The 12/08-12/09 Minute (ii) C low 7209.50, the owner line 7190.00 and the A-B-C-D-E points end at that time.
export const P14_ABC_1211_ROLES = ["submicro.p14.a.low", "submicro.p14.b.high"];
export const STOP_LINE_ROLES = ["minute.w2.stop.line"];
// Owner 2026-12-11 10:27-10:29 AZ ("now i need you to put this abc in submicro now — A low 12/11 2:00am 6990. A high 12/11 5:00 am 7082.25.
// B low 12/11 8:00am 7035.25" + "c might of stopped at 7126.50" / "put these numbers in now"), from the owner decision
// submicro-red-a-abc-20261211 (effectiveFromUtc, at/after deploy): SUBMICRO small zigzag up a-b-c = red (A) of a bigger A-B-C up.
// submicro.ra.a.low = a start, submicro.ra.a.high = a end, submicro.ra.b.low = b, submicro.ra.c.high = c end = red (A) end CANDIDATE.
// submicro.ra.c.high may carry ownerTargets {redB, redC} (owner chart targets, notes only) and feedPrice (the feed value, note only).
// Every point carries ownerQuote + ownerQuoteAz (P15.4). Optional, point in time. Fail closed (builder): a.low < b.low < a.high < c.high,
// times in order, a.low above the stop line.
export const SUBMICRO_RED_A_ABC_ROLES = ["submicro.ra.a.low", "submicro.ra.a.high", "submicro.ra.b.low", "submicro.ra.c.high"];
// Owner 2026-12-14 10:07-10:42 AZ (red = Micro, blue = Submicro; ESH7 prices, stored in ESZ6 = ESH7 - 63.75 under the approved roll):
// micro.ab.a.low = Micro (A) start, micro.ab.a.high = Micro (A) end (= Submicro start), submicro.cb.a.low = Submicro a low inside
// Micro (B), submicro.cb.b.high = Submicro b high. Optional, point in time. Fail closed (builder): A0 < a < b < A1, times in order.
export const MICRO_AB_1214_ROLES = ["micro.ab.a.low", "micro.ab.a.high", "submicro.cb.a.low", "submicro.cb.b.high"];
export const MICRO_AB_1214_DECISION_ID = "micro-ab-submicro-c-20261214";
export const MICRO_AB_1214_FALLBACK_UTC = "2026-12-14T17:55:00Z";
// Owner 2026-12-14 15:03 AZ ("for right now remove it complete we will add it back tomorrow"): the stop-new-trades line is OFF from
// this decision's effectiveFromUtc until the owner sets it again. Point in time (Replay = LIVE).
// Owner 2026-12-15 13:11-13:16 AZ ("6898.00 is bottom of 4 primary"; "minute A low 11/20 1:30pm 6898, A high 12/02 6:30 am 7438.25,
// Wave 2 is still not done yet"; "go ahead and up minute card now"): Minute (i) = 6898.00 -> 7438.25, Minute (ii) DOWN not done, hard
// limit 6898.00. Roles minute.ii1215.* (point in time); the card switches at this decision's effectiveFromUtc (Replay = LIVE).
export const MINUTE_II_1215_ROLES = ["minute.ii1215.i.low", "minute.ii1215.i.high", "minute.ii1215.low.so.far"];
// Owner 2026-12-15 14:57-14:59 AZ ("yes go with that direction get it done now please"): Submicro = the bot's count (A 7126.00 -> 6984.50,
// B 7022.75, C down now; ESH7 prices) and Micro = the drop from 7126.00 still running (labels open). Point in time from the decision.
export const MICRO_SUBMICRO_1215_ROLES = ["submicro.s1215.a.high", "submicro.s1215.a.low", "submicro.s1215.b.high", "micro.m1215.high", "micro.m1215.low.so.far"];
export const MICRO_SUBMICRO_1215_DECISION_ID = "micro-submicro-bot-count-20261215";
// Owner 2026-12-15 16:05-16:08 AZ (his chart, blue Submicro; "just put those in"): (A) 7196.75 -> 7038.75, (B) 7126.00, (C) END 6957.50.
export const SUBMICRO_OWNER_1215B_ROLES = ["submicro.o1215.a.start", "submicro.o1215.a.end", "submicro.o1215.b.end", "submicro.o1215.c.end"];
export const SUBMICRO_OWNER_1215B_DECISION_ID = "submicro-owner-abc-20261215";
// Owner 2026-12-16 06:15-06:17 AZ (his 1h chart, red Micro; "lock this abc micro in now"): (0) 7196.75 -> (A) 7038.75, (B) 7126.00, (C) END 6922.25.
export const MICRO_OWNER_1216_ROLES = ["micro.o1216.a.start", "micro.o1216.a.end", "micro.o1216.b.end", "micro.o1216.c.end"];
export const MICRO_OWNER_1216_DECISION_ID = "micro-owner-abc-20261216";
export function microOwner1216FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_OWNER_1216_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
// Owner 2026-12-16 08:15-08:25 AZ ("put that in primary so i stop getting all these alerts"): Primary 4 END CANDIDATE 6922.25, Intermediate /
// Minor / Minute up from it, Submicro first leg up. Point in time from the decision.
export const P4_END_1216_DECISION_ID = "primary4-end-candidate-20261216";
export function p4End1216FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === P4_END_1216_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
// Owner 2026-12-16 ~12:20 AZ (issue #475 OWNER CALL): Submicro (1) start / end and the (2) low, straight from the Primary 4 end candidate
// (no A-B-C first); (3) UP developing. Supersedes the 12/15 submicro.s1215.* / submicro.o1215.* points and the bot-read first leg.
export const SUBMICRO_123_1216_ROLES = ["submicro.o1216.w1.start", "submicro.o1216.w1.end", "submicro.o1216.w2.low"];
export const SUBMICRO_123_1216_DECISION_ID = "submicro-123-count-20261216";
export function submicro123Owner1216FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_123_1216_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
// Owner 2026-12-17 17:45-18:03 AZ ("same thing"; "start bottom wave at that number. so know minute 1 is complete. do minute 2 fibs done
// with submicro abc down"; "yes wave 1 start at 6948.75"; "micro stays blank i guess for now") on the Wave Reader proposal 17:50 AZ:
// Minute (i) complete 6922.25 -> 7276.75 ESH7 with its inner (1)-(5), Minute (ii) DOWN, Submicro A DOWN from the (i) end, Micro blank.
export const MINUTE_II_SUBMICRO_A_1217_ROLES = ["minute.r1217.i.start", "minute.r1217.w1.start", "minute.r1217.w1.end", "minute.r1217.w2.low",
  "minute.r1217.w3.high", "minute.r1217.w4.low", "minute.r1217.i.end"];
export const MINUTE_II_SUBMICRO_A_1217_DECISION_ID = "minute-ii-submicro-a-20261217";
export function minuteIiSubmicroA1217FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MINUTE_II_SUBMICRO_A_1217_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callAz: d.callAz ?? null, callLabel: d.callLabel ?? null,
    callStatus: d.callStatus ?? null} : null;
}
// Owner 2026-12-18 ~10:57 / ~11:00 AZ (issue #475: "please update submicro right now show wave 5 could possible be done show wave 5 fibs up";
// "... put these in submicro now") on the Wave Reader proposal: Submicro W1-W5 UP from 7236.00 ESH7, W5 end CANDIDATE 7383.75, W5 boxes.
export const SUBMICRO_W5_UP_1218_ROLES = ["submicro.r1218.w1.start", "submicro.r1218.w1.end", "submicro.r1218.w2.low", "submicro.r1218.w3.high",
  "submicro.r1218.w4.low", "submicro.r1218.w5.high"];
export const SUBMICRO_W5_UP_1218_DECISION_ID = "submicro-w5-up-20261218";
export function submicroW5Up1218FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_W5_UP_1218_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callAz: d.callAz ?? null, callLabel: d.callLabel ?? null,
    callStatus: d.callStatus ?? null, sixFibs: submicroW5SixFibs1221V1(anchors), simple: submicroCardSimple1221V1(anchors)} : null;
}
// Owner 2026-12-21 09:33 AZ ("put all 6 fibs in submicro ... yes and merge it now"): the Submicro W5 UP card shows six W5 boxes and a
// second structural line (count wrong on a 10m close above W4 + W3 length) from this decision's effectiveFromUtc; earlier views keep the
// three 12/18 boxes. Same points and same touch rules (the 12/18 decision time) as submicro-w5-up-20261218.
export const SUBMICRO_W5_SIX_FIBS_1221_DECISION_ID = "submicro-w5-six-fibs-20261221";
export function submicroW5SixFibs1221V1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_W5_SIX_FIBS_1221_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : []} : null;
}
// Owner 2026-12-21 20:24 AZ ("Rewrite the submicro card like the rest so its easy to read and not confusing bots"): from this decision's
// effectiveFromUtc the Submicro W5 UP card reads like the MINOR card (plain title, PARENT, NEXT, one levels box, one structural line) and
// the W5 ceiling line is gone (P1.2 caps W5 only when W3 < W1). Same points, six boxes and touch rules; earlier views keep the #1020 card.
export const SUBMICRO_CARD_SIMPLE_1221_DECISION_ID = "submicro-card-simple-20261221";
export function submicroCardSimple1221V1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_CARD_SIMPLE_1221_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : []} : null;
}
// Owner 2026-12-18 12:03-12:04 AZ (issue #475: "tell reader to minute wave 1 fibs in when should be around 7381") on the Wave Reader
// proposal 12:10 AZ: Minute (i) 6922.25 -> 7383.75 ESH7 (end CANDIDATE), (ii) DOWN six boxes. Minute only.
export const MINUTE_II_1218_ROLES = ["minute.r1218.i.start", "minute.r1218.w1.start", "minute.r1218.w1.end", "minute.r1218.w2.low",
  "minute.r1218.w3.high", "minute.r1218.w4.low", "minute.r1218.i.end"];
export const MINUTE_II_1218_DECISION_ID = "minute-ii-20261218";
export function minuteIi1218FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MINUTE_II_1218_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callAz: d.callAz ?? null, callLabel: d.callLabel ?? null,
    callStatus: d.callStatus ?? null} : null;
}
// Owner 2026-12-19 13:13-13:14 AZ: Minute (i) UP developing; "minute 1 will end when submicro 1-5 end" (WAVE_RULES P1, owner-locked);
// (i) wave (5) boxes on the Minute card. No new price anchors: points = minute.r1218.* (start, (1)-(4)), the end = submicro.r1218.w5.high.
export const MINUTE_I_TIED_1219_DECISION_ID = "minute-i-tied-submicro-20261219";
export function minuteITied1219FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MINUTE_I_TIED_1219_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callAz: d.callAz ?? null, callLabel: d.callLabel ?? null,
    callStatus: d.callStatus ?? null, recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : []} : null;
}
// Owner 2026-12-22 ~07:05 / ~07:10 AZ (issue #475: "Complete wave 5. Now do fibs for micro a down and fibs for submicro a down" / "Put these in
// right now so I can make sure they're correct in strategy card"): Submicro W5 COMPLETE at 7434.50 ESH7 (12/21 07:30 AZ wick); Submicro a DOWN and
// Micro A DOWN boxes from that end. One new point (the W5 end); every other point is an existing role (minute.r1218.i.start, submicro.r1218.w4.low).
export const SUBMICRO_A_DOWN_1222_ROLES = ["submicro.r1222.w5.high"];
export const SUBMICRO_A_DOWN_1222_DECISION_ID = "submicro-w5-complete-a-down-20261222";
export function submicroADown1222FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_A_DOWN_1222_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callAz: d.callAz ?? null, callLabel: d.callLabel ?? null,
    callStatus: d.callStatus ?? null, recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [], recordedLowSoFar: d.recordedLowSoFar ?? null} : null;
}
// Owner 2026-12-22 09:53 AZ ("We are making this live right now"; two-lane cards rule sheet, "Fix first"): Minute (i) COMPLETE at the
// Submicro W5 end (WAVE_RULES P1 owner line 12/19 13:14) + Minute (ii) six boxes; Submicro A DOWN six boxes on one ruler. No new points.
export const MINUTE_I_END_SUBMICRO_SIX_1222_DECISION_ID = "minute-i-end-submicro-six-20261222";
export function minuteIEndSubmicroSix1222FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MINUTE_I_END_SUBMICRO_SIX_1222_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callAz: d.callAz ?? null, callLabel: d.callLabel ?? null,
    callStatus: d.callStatus ?? null, recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [],
    recordedLowSoFar: Array.isArray(d.recordedLowSoFar) ? d.recordedLowSoFar : []} : null;
}
// Owner 2026-12-22 10:54 AZ ("whoever writes the fibs, have them redo the fibs for micro now, for intraday level"; 10:50 "They did the
// long-term fibs"; WAVE_RULES P3 Intraday ruler, PR #1053): Micro A DOWN boxes on the Micro's own last swing (Submicro 1-5). No new points.
export const MICRO_INTRADAY_RULER_1222_DECISION_ID = "micro-intraday-ruler-20261222";
export function microIntradayRuler1222FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_INTRADAY_RULER_1222_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null,
    quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null, callStatus: d.callStatus ?? null, ruler: d.ruler ?? null,
    rollCoefficient: Number.isFinite(k) ? k : null, recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [],
    recordedLowSoFar: Array.isArray(d.recordedLowSoFar) ? d.recordedLowSoFar : []} : null;
}
// Owner 2026-12-22 14:32-14:54 AZ ("Remember, for the submicro, you need an ABC up, like I just did, for every move in the micro." / "And
// micro A is done. So the best way to do this is update B up on micro, and that will tell you where C submicro should end."): Micro A
// COMPLETE -> Micro B UP six boxes; Submicro A COMPLETE -> Submicro A-B-C up inside Micro B, C running (c = a from b). Points
// micro.r1222.a.end / submicro.r1222.a.end / submicro.r1222.b.end. The cards' publish time = the decision time (publishFromUtc).
export const MICRO_B_SUBMICRO_ABC_1222_DECISION_ID = "micro-b-submicro-abc-20261222";
export const MICRO_B_SUBMICRO_ABC_1222_ROLES = ["micro.r1222.a.end", "submicro.r1222.a.end", "submicro.r1222.b.end"];
export function microBSubmicroAbc1222FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_B_SUBMICRO_ABC_1222_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), pub = Date.parse(d.publishFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, publishUtc: Number.isFinite(pub) && pub <= from ? d.publishFromUtc : d.effectiveFromUtc,
    quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null, quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null,
    callStatus: d.callStatus ?? null, rulers: d.rulers ?? null, rollCoefficient: Number.isFinite(k) ? k : null,
    recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [], recordedHighSoFar: Array.isArray(d.recordedHighSoFar) ? d.recordedHighSoFar : []} : null;
}
// Owner 2026-12-22 19:29 AZ ("Yes to both", to the Recorder: Submicro c done at 7398.75 with a new move down; Micro B done at 7398.75 with
// Micro C DOWN running): Micro B COMPLETE -> Micro C DOWN six boxes (C = A x ratio from the B end); Submicro A DOWN inside Micro C (retrace
// of the Submicro a-b-c up). Point micro.r1222.b.end. The cards' publish time = the decision time (publishFromUtc).
export const MICRO_C_SUBMICRO_A_1222_DECISION_ID = "micro-c-submicro-a-20261222";
export const MICRO_C_SUBMICRO_A_1222_ROLES = ["micro.r1222.b.end"];
export function microCSubmicroA1222FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_C_SUBMICRO_A_1222_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), pub = Date.parse(d.publishFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, publishUtc: Number.isFinite(pub) && pub <= from ? d.publishFromUtc : d.effectiveFromUtc,
    quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null, quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null,
    callStatus: d.callStatus ?? null, rulers: d.rulers ?? null, rollCoefficient: Number.isFinite(k) ? k : null,
    recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [], recordedLowSoFar: Array.isArray(d.recordedLowSoFar) ? d.recordedLowSoFar : []} : null;
}
// Owner 2026-12-23 07:59 AZ ("Yes, you are correct. Price ran to 7413. It tried to to talk more liquidity", relayed by the Engine 22
// Manager, to "drop #1067 and build Micro B still going up instead"): Micro B UP still running from 7344.25 ESH7 (a 7398.75 / b 7353.75 /
// c up running); Submicro C UP from 7353.75 inside Micro B (c = a 54.50 x ratio from b). Point submicro.r1223.b.end (12/22 19:30 AZ low).
export const MICRO_B_SUBMICRO_C_1223_DECISION_ID = "micro-b-submicro-c-20261223";
export const MICRO_B_SUBMICRO_C_1223_ROLES = ["submicro.r1223.b.end"];
export function microBSubmicroC1223FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_B_SUBMICRO_C_1223_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), pub = Date.parse(d.publishFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, publishUtc: Number.isFinite(pub) && pub <= from ? d.publishFromUtc : d.effectiveFromUtc,
    quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null, quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null,
    callStatus: d.callStatus ?? null, rulers: d.rulers ?? null, rollCoefficient: Number.isFinite(k) ? k : null,
    recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [], recordedHighSoFar: Array.isArray(d.recordedHighSoFar) ? d.recordedHighSoFar : []} : null;
}
// Owner 2026-12-27 11:28 / 11:47 / 12:00 AZ (relayed by the Engine 22 Manager; "perfect now u can update submicro and micro" / "Yes go ahead"):
// MINUTE W3 UP (Brian's blue count) 6922.25 / 7276.75 / 7218.50; MICRO W3 UP inside it (Brian's black count) 7218.50 / 7434.50 / 7344.25;
// SUBMICRO W3 UP inside Micro W3 (changed 14:45 AZ after the owner's 14:43 "Can't you just update sub micro and micro?": the Manager's pick B,
// not Brian's labels, not proven) 7344.25 / 7398.75 / 7353.75. Points minute.r1227.* / micro.r1227.* / submicro.r1227.* (ESH7 - 63.75 stored).
// The decision id keeps its first name (submicro5) so nothing that already names it breaks.
export const MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID = "minute3-micro3-submicro5-20261227";
export const MINUTE3_MICRO3_SUBMICRO5_1227_ROLES = ["minute.r1227.w1.start", "minute.r1227.w1.end", "minute.r1227.w2.low", "micro.r1227.w1.end",
  "micro.r1227.w2.low", "submicro.r1227.w1.end", "submicro.r1227.w2.low"];
export function minute3Micro3Submicro5_1227FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MINUTE3_MICRO3_SUBMICRO5_1227_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), pub = Date.parse(d.publishFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, publishUtc: Number.isFinite(pub) && pub <= from ? d.publishFromUtc : d.effectiveFromUtc,
    quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null, quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null,
    callStatus: d.callStatus ?? null, cardCalls: d.cardCalls && typeof d.cardCalls === "object" ? d.cardCalls : {}, rulers: d.rulers ?? null,
    warnings: Array.isArray(d.warnings) ? d.warnings : [], rollCoefficient: Number.isFinite(k) ? k : null,
    recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [], recordedHighSoFar: Array.isArray(d.recordedHighSoFar) ? d.recordedHighSoFar : []} : null;
}
// Owner 2026-12-29 09:16 / 09:34 / 09:38 AZ (relayed by the Engine 22 Manager; "I want you to make the sub Micro showing be ended. C is currently
// intact." / "we need this abc down in submicro now" / "No, don't worry about that right now. Just worry about some Micro room"): SUBMICRO
// A-B-C DOWN (Brian's own count), C running: 7499.75 / 7441.00 / 7488.00 ESH7. Points submicro.r1229.* (ESH7 - 63.75 stored). Submicro only.
export const SUBMICRO_ABC_DOWN_1229_DECISION_ID = "submicro-abc-down-20261229";
export const SUBMICRO_ABC_DOWN_1229_ROLES = ["submicro.r1229.a.start", "submicro.r1229.a.end", "submicro.r1229.b.end"];
export function submicroAbcDown1229FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_ABC_DOWN_1229_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), pub = Date.parse(d.publishFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  const obj = x => (x && typeof x === "object" ? x : null);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, publishUtc: Number.isFinite(pub) && pub <= from ? d.publishFromUtc : d.effectiveFromUtc,
    quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null, quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null,
    callStatus: d.callStatus ?? null, cardCalls: obj(d.cardCalls) ?? {}, rulers: d.rulers ?? null, warnings: Array.isArray(d.warnings) ? d.warnings : [],
    cProof: obj(d.cProof), ownerTarget: obj(d.ownerTarget), microRecountLine: obj(d.microRecountLine), parentNote: typeof d.parentNote === "string" ? d.parentNote : null,
    priorMove: obj(d.priorMove), rollCoefficient: Number.isFinite(k) ? k : null,
    recordedTouches: Array.isArray(d.recordedTouches) ? d.recordedTouches : [], recordedLowSoFar: Array.isArray(d.recordedLowSoFar) ? d.recordedLowSoFar : []} : null;
}
export function submicroOwner1215bFromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_OWNER_1215B_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
export function microSubmicro1215FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_SUBMICRO_1215_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
export const MINUTE_II_1215_DECISION_ID = "minute-ii-not-done-20261215";
export function minuteIi1215FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MINUTE_II_1215_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? "");
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
export const STOP_LINE_OFF_1214_DECISION_ID = "stop-line-off-20261214";
export function stopLineOff1214FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === STOP_LINE_OFF_1214_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), until = Date.parse(d.effectiveUntilUtc ?? "");
  return Number.isFinite(from) ? {fromMs: from, untilMs: Number.isFinite(until) ? until : null, quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null} : null;
}
export function microAb1214FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === MICRO_AB_1214_DECISION_ID) : null;
  return typeof d?.effectiveFromUtc === "string" && Number.isFinite(Date.parse(d.effectiveFromUtc)) ? d.effectiveFromUtc : MICRO_AB_1214_FALLBACK_UTC;
}
export const OWNER_LINE_TYPES = ["INVALIDATION_10M_CLOSE_BELOW"];
// Owner recount 2026-12-06 13:26 / 14:01 AZ (from RECOUNT_1206_UTC): Minute (iii) ended at 7437 (= Micro ⑤ high), Minute (iv)
// DOWN is a flat marked by its legs: minute.w4.a.low, minute.w4.b.high (correctionType), minute.w4.c.low (the (iv) end
// CANDIDATE). Optional, point in time. Fail closed: the (iii) high above the (ii) low and after it; A below the (iii) high and
// after it; B by the generic B rule (A start = the (iii) high) and after A; C below B, above the (ii) low (hard limit) and after
// B. A C below the (i) high (overlap) must carry overlapAccepted: true (owner-accepted R2 overlap, flagged on the card).
// micro.w5.high: the owner Micro ⑤ high (needs the Micro ④ low in force; above it and after it in time).
export const MINUTE_W4_ROLES = ["minute.w3.high", "minute.w4.a.low", "minute.w4.b.high", "minute.w4.c.low"];
export const W5_HIGH_ROLES = ["micro.w5.high"];
// Required roles retired by an owner count change (retiredRoles[] in the file): the role's last slice ends at fromUtc and the
// role has no current anchor from then on (2026-12-06: the Submicro (1)/(2) count; the Submicro card shows the Minute (iv)
// C targets instead). Only REQUIRED roles listed here may end.
export const RETIRABLE_REQUIRED_ROLES = ["submicro.w1.low", "submicro.w1.high"];
// Owner 2026-12-03 16:19 AZ: a W2 that is not complete may be marked by its legs: <degree>.w2.a.low (wave A end) and
// <degree>.w2.b.high (wave B end, with correctionType; the generic B rule applies with the W1 high as the A start).
// Optional, point in time. Fail closed: A below the W1 high, above the W1 low, after the W1 high; B above the A low and
// after it in time (zigzag: below the W1 high). B needs its A in force (else inactive for that degree only).
export const W2_A_LOW_ROLES = ["micro.w2.a.low", "submicro.w2.a.low"];
export const W2_B_HIGH_ROLES = ["micro.w2.b.high", "submicro.w2.b.high"];
const W2AB_ROLES = [["micro.w2.a.low", "micro.w2.b.high", "micro.w1.low", "micro.w1.high"], ["submicro.w2.a.low", "submicro.w2.b.high", "submicro.w1.low", "submicro.w1.high"]];
// Owner degree recount 2026-12-03 15:44 AZ (ladder Primary > Intermediate > Minor > Minute > Micro > Submicro): Minute (i) / (ii)
// points and the Minor 1 start. Optional, point in time from publishFromUtc. Fail closed: a known date, a time or
// timeUnknown: true, a publish time at or after the point; Minute (ii) inside (i) and after the (i) high.
export const RECOUNT_POINT_ROLES = ["minute.w1.low", "minute.w1.high", "minute.w2.low", "minor.w1.low", "minor.w1.high", "minor.w2.low"];
// A14 (owner 2026-12-01 ~17:00 AZ): an owner-marked W3 high (W3 complete, W4 DOWN started). Optional,
// point in time from publishFromUtc. Fail closed: it must sit above the degree's W2 low in force and
// come after it in time; otherwise the file falls back (the cards never show a W4 off a bad anchor).
export const W3_HIGH_ROLES = ["micro.w3.high", "submicro.w3.high"];
// A15 (owner 2026-12-02 04:51-04:55 AZ, issue #502): first confirmed W4 low. The owner approved the PRICE
// but not the wave label: it is EITHER W4 wave A (W4 ABC still building) OR the W4 low (W5 up). The card
// shows both scenarios; the engine never picks one. Optional, point in time from publishFromUtc. Fail
// closed: the degree's W3 high must be in force; the low must be below it, above the W1 high (a W4 below
// the W1 high overlaps W1) and after it in time.
export const W4_FIRST_LOW_ROLES = ["micro.w4.first.low", "submicro.w4.first.low"];
// A16 (owner 2026-12-02 10:20 AZ): owner-marked W4 wave B high. The owner chose scenario 1 (W4 ABC) and
// names the pattern (correctionType). Generic B rule, fail closed: ZIGZAG -> B below the A start (W3 high);
// FLAT -> B up to 1.618 x A above the A low; EXPANDED_FLAT -> B above the A start and up to 1.618 x A.
// B must come after the W4 first low (= the A low), which must be in force.
export const W4_B_HIGH_ROLES = ["micro.w4.b.high", "submicro.w4.b.high"];
export const W4_CORRECTION_TYPES = ["ZIGZAG", "FLAT", "EXPANDED_FLAT"];
export const FLAT_B_MAX_RATIO = 1.618;
// W5 UP (owner 2026-12-02 20:49 AZ): owner-marked W4 low = the end of the whole W4 correction (W4 complete,
// W5 up). Optional, point in time from publishFromUtc. Fail closed: the degree's W4 wave B high, A low and W3
// high must be in force (without them the W4 low is inactive for that degree only); the low must be below the
// B high, above the W1 high (no overlap) and after the B high in time.
export const W4_LOW_ROLES = ["micro.w4.low", "submicro.w4.low"];
// W5 inner-wave owner anchors (owner 2026-12-03 12:21 AZ: "7432 at 11:00 was wave 1 end point"). An owner inner-wave
// anchor overrides the engine's auto pivot. Optional, point in time. Need the degree's W4 low in force (else inactive for
// that degree only). Fail closed: inner 1 high above the W4 low; inner 2 low below inner 1 high and above the W4-low kill
// line (or the W4 low); inner 3 high above inner 1 high; each after the previous point in time.
export const W5_INNER_ROLES = ["micro.w5.inner1.high", "submicro.w5.inner1.high", "micro.w5.inner2.low", "submicro.w5.inner2.low", "micro.w5.inner3.high", "submicro.w5.inner3.high"];
// Owner rule 2026-12-01: degrees nest; five Submicro waves make one Micro wave (A11 Part 2).
// submicro.sequence.origin: a new Submicro W1 starts at the start of the Micro wave it subdivides.
// submicro.w5.end: owner-marked end of that Submicro W5 -> the transition engine proposes the next
// Micro wave to the owner. Neither is set in the live file yet.
export const NEST_PARENT = Object.freeze({submicro: "micro", micro: "minor"});
const W2_ROLES = [["micro.w2.low", "micro.w1.low", "micro.w1.high"], ["submicro.w2.low", "submicro.w1.low", "submicro.w1.high"], ["minute.w2.low", "minute.w1.low", "minute.w1.high"], ["minor.w2.low", "minor.w1.low", "minor.w1.high"]];
const W3_ROLES = [["micro.w3.high", "micro.w2.low"], ["submicro.w3.high", "submicro.w2.low"]];
const W4_ROLES = [["micro.w4.first.low", "micro.w3.high", "micro.w1.high"], ["submicro.w4.first.low", "submicro.w3.high", "submicro.w1.high"]];
const W4B_ROLES = [["micro.w4.b.high", "micro.w4.first.low", "micro.w3.high"], ["submicro.w4.b.high", "submicro.w4.first.low", "submicro.w3.high"]];
const W4END_ROLES = [["micro.w4.low", "micro.w4.b.high", "micro.w4.first.low", "micro.w3.high", "micro.w1.high", "micro.w2.low"],
  ["submicro.w4.low", "submicro.w4.b.high", "submicro.w4.first.low", "submicro.w3.high", "submicro.w1.high", "submicro.w2.low"]];
// Owner recount 2026-12-03: an owner W4 low may carry waveStructure DIAGONAL (owner keeps the 5-wave label after W4
// overlapped W1). Then W4 may overlap W1 but must stay above the W2 low.
export const WAVE_STRUCTURES = ["DIAGONAL"];
// Owner degree recount 2026-12-03: an owner W4 low may be marked as a point only (ownerPointOnly: true), without the W4 first
// low / B high (the owner gave the end of the correction, not its legs). Needs the degree's W3 high in force; the low must be
// below the W3 high, above the W2 low (W4 may dip into W1 territory: the owner keeps the count) and after the W3 high in time.
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?Z$/;

// Built-in fallback: the same owner values as the file, with the same point-in-time slices, so a
// fallback never brings back a superseded value and never shows a later one early.
// - Nov 29 card values (PR #441 / #443) with the 11/30 W1 high time correction (~01:50 AZ).
// - 12/01 17:54Z: Micro/Submicro W2 complete at 7223.50, W3 UP (issue #479).
// - 12/01 18:31Z: owner degree mapping. Micro W1 6899 -> 7314.25, W2 6982.75, W3 UP (targets 1.0 /
//   1.618 / 2.618). 7223.50 is the Submicro W2 inside Micro W3 (parent "Micro W3").
// - 12/02 00:00Z (A14): owner Submicro W3 high 7428.25 (12/01 13:45 AZ); W3 complete, W4 DOWN.
const MAP_UTC = "2026-12-01T18:31:00Z", W3_UTC = "2026-12-01T17:54:00Z", W4_UTC = "2026-12-02T00:00:00Z";
// - 12/02 11:55Z (A15): owner Submicro W4 first low 7380.50 (12/02 00:10 AZ); dual scenario (W4 A or W4 low).
const W4_LOW_UTC = "2026-12-02T11:55:00Z";
// - 12/02 17:25Z (A16): owner W4 wave B high 7438.25 (12/02 06:30 AZ; owner said 7439), scenario 1 chosen,
//   relabelled W4 EXPANDED FLAT, C down.
const W4_B_UTC = "2026-12-02T17:25:00Z";
// - 12/03 03:49Z (owner 12/02 20:49 AZ; close-out 21:57 AZ): Submicro W4 complete at 7376.00 (12/02 17:00 AZ, owner
//   value; feed wick 7375.50 @ 16:50 AZ); W5 UP.
const W4_END_UTC = "2026-12-03T03:49:00Z";
// - 12/03 18:33Z (owner recount 11:33 AZ): the 7376.00 low failed; W4 low 7318.00 (05:15 AZ), DIAGONAL (W4 overlaps W1).
const W4_RECOUNT_UTC = "2026-12-03T18:33:00Z";
// - 12/03 22:44Z (owner degree recount 15:44 AZ): the old Submicro pivots 7340.50 / 7223.50 / 7438.25 / 7318 are Micro ①-④;
//   Micro W1 6899 -> 7314.25 / W2 6982.75 are Minute (i) / (ii); Submicro (1) 7318 -> 7432.00, (2) 7394.25 inside Micro ⑤.
export const RECOUNT_UTC = "2026-12-03T22:44:00Z";
// - 12/03 23:19Z (owner 16:19 AZ): Submicro (2) is not complete: zigzag ABC down, A 7392.75 (12:30 AZ), B 7422.50 (14:00 AZ),
//   C in progress. The (2) 7394.25 slice ends (22:44Z-23:19Z).
export const W2_ABC_UTC = "2026-12-03T23:19:00Z";
// - 12/06 21:01Z (owner 13:26 AZ "our call is good, lets roll with that"; 14:01 AZ Submicro card = (iv) C targets): Micro red
//   count ③ 7428.25 / ④ 7380.50 / ⑤ 7437 = Minute (iii) end; Minute (iv) flat A 7315.50, B 7433.50, C 7278.75 (end CANDIDATE).
//   The black Micro ③ 7438.25 / ④ 7318 and the Submicro (1) 7318 -> 7432 / (2) ABC count end here.
export const RECOUNT_1206_UTC = "2026-12-06T21:01:00Z";
// - 12/06 22:39Z (owner 15:39 AZ): Minute (0) 6899 @ 11/20 14:00; (ii) 6983.75 @ 11/25 07:00 (= Micro ① start); (iii) = Micro ⑤
//   7437.25 @ 12/02 10:00.
export const POINTS_1206_UTC = "2026-12-06T22:39:00Z";
// - 12/07 15:32Z (owner 08:18-08:34 AZ; the Minute (iv) count was killed 12/06 18:00 AZ): degree shift. Minute (i) 6982.50 -> 7438.25
//   (= Micro ①-⑤, ⑤ 7438.25), Minute (ii) DOWN candidate A 7315.50 / B 7433.50 / C falling; old Minute (i)/(ii) = Minor 1 / 2.
export const RECOUNT_1207_UTC = "2026-12-07T15:32:00Z";
// - 12/07 16:04Z (owner 09:04 AZ "yes everything use 6982.50"): Minor 2 low and Micro ① start 6983.75 -> 6982.50 (11/25 07:00, wick).
export const POINTS_1207_UTC = "2026-12-07T16:04:00Z";
// - 12/08 13:12Z (owner 06:12 AZ): Minute (ii) C end CANDIDATE 7209.50 -> Minute (iii) UP CANDIDATE; Submicro 1 up 7209.50 -> 7273.25,
//   Submicro 2 DOWN in motion (low so far 7244.75).
export const RECOUNT_1208_UTC = "2026-12-08T13:12:00Z";
// - 12/08 15:41Z (owner 08:41 AZ "lets make the invalidation zone 7190 not 7209"): Minute must hold / Submicro kill 7209.50 -> 7190.00.
export const OWNER_INVALIDATION_1208_UTC = "2026-12-08T15:41:00Z";
// - 12/08 22:03Z (owner 15:03 AZ "update strategy cards subminute"): Subminute (A) 7212.25 / (B) 7273.25 / (C) 7212.75 after the Minute (ii)
//   low 7209.50, Subminute (1) 7212.75 -> 7272.25, (2) down in motion (low so far 7250.50). Supersedes Submicro 1 / 2 (s1.high / s2.low).
export const SUBMINUTE_ABC_1208_UTC = "2026-12-08T22:03:00Z";
// - 12/09 17:51Z (owner 10:51 AZ "just update submicro saying were are abcde pattern waiting on direction no trades should be taken"; P15):
//   Submicro = A-B-C-D-E pattern waiting on direction (A 7209.50, B 7273.25, C 7212.75, D 7272.25, E 7212.00); Subminute = (0), its points end.
export const TRIANGLE_1209_UTC = "2026-12-09T17:51:00Z";
// - 12/11 13:05Z (owner 06:05 AZ "i agree … have them put that in submicro strategy card ..."): Submicro P14 A 6990.50 (12/11 01:20 AZ) /
//   B 7083.25 (04:50 AZ) / C retest in progress; Minute (ii) end CANDIDATE 6990.50; stop line 10m close below 6982.50 (owner to confirm).
//   Minute (ii) C low 7209.50, owner line 7190.00 and the A-B-C-D-E points end.
export const P14_1211_UTC = "2026-12-11T13:05:00Z";
// - 12/11 13:43Z (owner 06:43 AZ "Yes1  6982.50 is correct"): stop line 6982.50 confirmed (no "owner to confirm").
// Six-box card ladder (owner 12/11 07:08 / 07:21 AZ): ONE switch time, an owner decision in the anchors file (policyDecisions id
// card-ladder-six-box-20261211, effectiveFromUtc), set at/after deploy (Sentinel #765: point in time). Fallback if the file is missing
// or carries no valid time. Before it every card is what was published.
export const CARD_LADDER_SIX_BOX_DECISION_ID = "card-ladder-six-box-20261211";
export const CARD_LADDER_SIX_BOX_FALLBACK_UTC = "2026-12-11T16:30:00Z";
export function cardLadderSixBoxFromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === CARD_LADDER_SIX_BOX_DECISION_ID) : null;
  const v = typeof d?.effectiveFromUtc === "string" && Number.isFinite(Date.parse(d.effectiveFromUtc)) ? d.effectiveFromUtc : CARD_LADDER_SIX_BOX_FALLBACK_UTC;
  return v;
}
export const STOP_LINE_1211_UTC = "2026-12-11T13:43:00Z";
// Submicro red (A) a-b-c (owner 12/11 10:27-10:29 AZ): ONE switch time, owner decision submicro-red-a-abc-20261211 (effectiveFromUtc, set
// at/after deploy). Fallback if the file is missing or carries no valid time. Before it every card is what was published (Replay = LIVE).
export const SUBMICRO_RED_A_ABC_DECISION_ID = "submicro-red-a-abc-20261211";
export const SUBMICRO_RED_A_ABC_FALLBACK_UTC = "2026-12-11T18:30:00Z";
export function submicroRedAAbcFromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === SUBMICRO_RED_A_ABC_DECISION_ID) : null;
  return typeof d?.effectiveFromUtc === "string" && Number.isFinite(Date.parse(d.effectiveFromUtc)) ? d.effectiveFromUtc : SUBMICRO_RED_A_ABC_FALLBACK_UTC;
}
const FALLBACK_ANCHORS = Object.freeze([
  {sourceContract: "ESZ6", cardRole: "primary.structuralReference", price: 4807, label: "Primary W1 high (W4 overlap line)", sourceId: "OWNER_20261129_PRIMARY_REF_4807"},
  {sourceContract: "ESZ6", cardRole: "intermediate.structuralReference", price: 6899, label: "Intermediate W1 origin (Primary W4 low)", sourceId: "OWNER_20261129_INTERMEDIATE_REF_6899"},
  {sourceContract: "ESZ6", cardRole: "micro.w1.low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", cardNote: "MINOR W2 LOW", sourceId: "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50", supersededFromUtc: MAP_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w1.low", price: 6899, dateAz: "2026-11-20", timeAz: null, cardNote: "WICK LOW, TIME UNKNOWN", sourceId: "OWNER_20261201_MICRO_W1_6899_TO_7314_25", publishFromUtc: MAP_UTC, supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w1.high", price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50", sourceId: "OWNER_20261129_MICRO_W1_6982_75_TO_7340_50", supersededFromUtc: MAP_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w1.high", price: 7314.25, dateAz: "2026-11-23", timeAz: "08:30", sourceId: "OWNER_20261201_MICRO_W1_6899_TO_7314_25", publishFromUtc: MAP_UTC, supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w1.low", price: 7005.25, dateAz: "2026-11-25", timeAz: "09:30", sourceId: "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50", supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w1.high", price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50", sourceId: "OWNER_20261129_NOTES_SUBMICRO_W1_7005_25_TO_7340_50", supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w2.low", price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00", earlyWarningPrice: 7359.25, decisionDate: "2026-12-01", supersededCountId: "submicro-micro-w2-expanded-flat", sourceId: "OWNER_20261201_MICRO_W2_COMPLETE_7223_50", publishFromUtc: W3_UTC, supersededFromUtc: MAP_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w2.low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", earlyWarningPrice: null, decisionDate: "2026-12-01", supersededCountId: null, w3TargetRatios: [1, 1.618, 2.618],
    parentDegree: "minor", parentWave: null, parentLabel: "Minor (owner to confirm)", parentConfirmed: false, sourceId: "OWNER_20261201_MICRO_W2_6982_75_MAPPING", publishFromUtc: MAP_UTC, supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w2.low", price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00", earlyWarningPrice: 7359.25, decisionDate: "2026-12-01", supersededCountId: "submicro-micro-w2-expanded-flat", sourceId: "OWNER_20261201_SUBMICRO_W2_COMPLETE_7223_50", publishFromUtc: W3_UTC,
    parentDegree: "micro", parentWave: "W3", parentLabel: "Micro W3", parentConfirmed: true, parentFromUtc: MAP_UTC, supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w3.high", price: 7428.25, dateAz: "2026-12-01", timeAz: "13:45", decisionDate: "2026-12-01", sourceId: "OWNER_20261201_SUBMICRO_W3_HIGH_7428_25", publishFromUtc: W4_UTC, supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w4.first.low", price: 7380.5, dateAz: "2026-12-02", timeAz: "00:10", decisionDate: "2026-12-02", labelStatus: "DUAL_SCENARIO_OWNER_TO_DECIDE",
    sourceId: "OWNER_20261202_SUBMICRO_W4_FIRST_LOW_7380_50", publishFromUtc: W4_LOW_UTC, supersededFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w4.b.high", price: 7438.25, dateAz: "2026-12-02", timeAz: "06:30", decisionDate: "2026-12-02", correctionType: "EXPANDED_FLAT",
    ownerChosenScenario: "W4_ABC_BUILDING", priceToConfirm: true, ownerSaidPrice: 7439, sourceId: "OWNER_20261202_SUBMICRO_W4_B_HIGH_7438_25", publishFromUtc: W4_B_UTC, supersededFromUtc: RECOUNT_UTC,
    confluenceReferences: [{price: 7350, label: "W4 0.382"}, {price: 7359.25, label: "Owner early warning"},
      {price: 7378.5, label: "Engine 26 zone top (12/02)", source: "ENGINE26_ACTIVE_ZONE_AS_OF_2026-12-02"}]},
  {sourceContract: "ESZ6", cardRole: "submicro.w4.low", price: 7376, dateAz: "2026-12-02", timeAz: "17:00", decisionDate: "2026-12-02",
    correctionType: "EXPANDED_FLAT", sourceId: "OWNER_20261202_SUBMICRO_W4_LOW_7376_W5_UP", publishFromUtc: W4_END_UTC, supersededFromUtc: W4_RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w4.low", price: 7318, dateAz: "2026-12-03", timeAz: "05:15", decisionDate: "2026-12-03",
    correctionType: "EXPANDED_FLAT", waveStructure: "DIAGONAL", w5MinimumMet: {high: 7432.25, highTimeAz: "10:50", close: 7429, closeTimeAz: "10:40"}, w5KillCloseBelow: 7315.5,
    sourceId: "OWNER_20261203_SUBMICRO_W4_LOW_7318_DIAGONAL", publishFromUtc: W4_RECOUNT_UTC, supersededFromUtc: RECOUNT_UTC},
  // - 12/03 19:21Z (owner 12:21 AZ): Submicro W5 inner 1 high 7432.00 @ 11:00 AZ (feed 10m high 7432.25 @ 10:50).
  {sourceContract: "ESZ6", cardRole: "submicro.w5.inner1.high", price: 7432, dateAz: "2026-12-03", timeAz: "11:00", decisionDate: "2026-12-03",
    sourceId: "OWNER_20261203_SUBMICRO_W5_INNER1_HIGH_7432", publishFromUtc: "2026-12-03T19:21:00Z", supersededFromUtc: RECOUNT_UTC},
  // - 12/03 22:44Z: owner degree recount (Micro ①-④, Submicro (1)-(2) inside Micro ⑤, Minute (i)-(ii), Minor 1 start).
  {sourceContract: "ESZ6", cardRole: "micro.w1.low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", cardNote: "MINUTE (ii) LOW", sourceId: "OWNER_20261203_RECOUNT_MICRO_1_6982_75_TO_7340_50", publishFromUtc: RECOUNT_UTC, supersededFromUtc: POINTS_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w1.high", price: 7340.5, dateAz: "2026-11-27", timeAz: "01:50", sourceId: "OWNER_20261203_RECOUNT_MICRO_1_6982_75_TO_7340_50", publishFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w2.low", price: 7223.5, dateAz: "2026-11-27", timeAz: "08:00", earlyWarningPrice: null, decisionDate: "2026-12-03",
    parentDegree: "minute", parentWave: "W3", parentLabel: "Minute (iii)", parentConfirmed: true, parentFromUtc: RECOUNT_UTC, sourceId: "OWNER_20261203_RECOUNT_MICRO_2_7223_50", publishFromUtc: RECOUNT_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w3.high", price: 7438.25, dateAz: "2026-12-02", timeAz: "06:30", decisionDate: "2026-12-03", sourceId: "OWNER_20261203_RECOUNT_MICRO_3_7438_25", publishFromUtc: RECOUNT_UTC, supersededFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w4.low", price: 7318, dateAz: "2026-12-03", timeAz: "05:15", decisionDate: "2026-12-03", ownerPointOnly: true, w5KillCloseBelow: 7315.5,
    sourceId: "OWNER_20261203_RECOUNT_MICRO_4_7318", publishFromUtc: RECOUNT_UTC, supersededFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w1.low", price: 7318, dateAz: "2026-12-03", timeAz: "05:15", sourceId: "OWNER_20261203_RECOUNT_SUBMICRO_1_7318_TO_7432", publishFromUtc: RECOUNT_UTC, supersededFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w1.high", price: 7432, dateAz: "2026-12-03", timeAz: "11:00", sourceId: "OWNER_20261203_RECOUNT_SUBMICRO_1_7318_TO_7432", publishFromUtc: RECOUNT_UTC, supersededFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w2.low", price: 7394.25, dateAz: "2026-12-03", timeAz: "12:40", earlyWarningPrice: null, decisionDate: "2026-12-03",
    parentDegree: "micro", parentWave: "W5", parentLabel: "Micro ⑤", parentConfirmed: true, parentFromUtc: RECOUNT_UTC, sourceId: "OWNER_20261203_RECOUNT_SUBMICRO_2_7394_25", publishFromUtc: RECOUNT_UTC, supersededFromUtc: W2_ABC_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w2.a.low", price: 7392.75, dateAz: "2026-12-03", timeAz: "12:30", decisionDate: "2026-12-03",
    parentDegree: "micro", parentWave: "W5", parentLabel: "Micro ⑤", parentConfirmed: true, parentFromUtc: W2_ABC_UTC, sourceId: "OWNER_20261203_SUBMICRO_2_A_LOW_7392_75", publishFromUtc: W2_ABC_UTC, supersededFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.w2.b.high", price: 7422.5, dateAz: "2026-12-03", timeAz: "14:00", decisionDate: "2026-12-03", correctionType: "ZIGZAG",
    sourceId: "OWNER_20261203_SUBMICRO_2_B_HIGH_7422_50", publishFromUtc: W2_ABC_UTC, supersededFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w1.low", price: 6899, dateAz: "2026-11-20", timeAz: null, decisionDate: "2026-12-03", sourceId: "OWNER_20261203_RECOUNT_MINUTE_I_6899_TO_7314_25", publishFromUtc: RECOUNT_UTC, supersededFromUtc: POINTS_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w1.high", price: 7314.25, dateAz: "2026-11-23", timeAz: "08:30", decisionDate: "2026-12-03", sourceId: "OWNER_20261203_RECOUNT_MINUTE_I_6899_TO_7314_25", publishFromUtc: RECOUNT_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w2.low", price: 6982.75, dateAz: "2026-11-25", timeAz: "07:30", decisionDate: "2026-12-03", sourceId: "OWNER_20261203_RECOUNT_MINUTE_II_6982_75", publishFromUtc: RECOUNT_UTC, supersededFromUtc: POINTS_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "minor.w1.low", price: 6899, dateAz: "2026-11-20", timeAz: null, decisionDate: "2026-12-03", sourceId: "OWNER_20261203_RECOUNT_MINOR_1_START_6899", publishFromUtc: RECOUNT_UTC},
  // - 12/06 21:01Z: Micro red count (③ 7428.25, ④ 7380.50, ⑤ 7437) and Minute (iii) 7437 / (iv) flat A / B / C (CANDIDATE).
  {sourceContract: "ESZ6", cardRole: "micro.w3.high", price: 7428.25, dateAz: "2026-12-01", timeAz: "13:45", decisionDate: "2026-12-06", sourceId: "OWNER_20261206_MICRO_RED_3_7428_25", publishFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w4.low", price: 7380.5, dateAz: "2026-12-02", timeAz: "00:10", decisionDate: "2026-12-06", ownerPointOnly: true, sourceId: "OWNER_20261206_MICRO_RED_4_7380_50", publishFromUtc: RECOUNT_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w5.high", price: 7437, dateAz: "2026-12-02", timeAz: "06:30", decisionDate: "2026-12-06", timePending: true, ownerAlternateTimeAz: "10:30",
    feedValue: {price: 7438.25, timeAz: "06:30", kind: "10m high"}, sourceId: "OWNER_20261206_MICRO_RED_5_7437_MINUTE_III_END", publishFromUtc: RECOUNT_1206_UTC, supersededFromUtc: POINTS_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w3.high", price: 7437, dateAz: "2026-12-02", timeAz: "06:30", decisionDate: "2026-12-06", timePending: true, ownerAlternateTimeAz: "10:30", waveEndStatus: "CANDIDATE",
    feedValue: {price: 7438.25, timeAz: "06:30", kind: "10m high"}, sourceId: "OWNER_20261206_MINUTE_III_HIGH_7437", publishFromUtc: RECOUNT_1206_UTC, supersededFromUtc: POINTS_1206_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w4.a.low", price: 7315.5, dateAz: "2026-12-03", timeAz: "05:30", decisionDate: "2026-12-06", sourceId: "OWNER_20261206_MINUTE_IV_A_LOW_7315_50", publishFromUtc: RECOUNT_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w4.b.high", price: 7433.5, dateAz: "2026-12-03", timeAz: "10:30", decisionDate: "2026-12-06", correctionType: "FLAT", sourceId: "OWNER_20261206_MINUTE_IV_B_HIGH_7433_50", publishFromUtc: RECOUNT_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w4.c.low", price: 7278.75, dateAz: "2026-12-04", timeAz: "13:00", decisionDate: "2026-12-06", waveEndStatus: "CANDIDATE", overlapAccepted: true,
    feedValue: {price: 7278.25, timeAz: "13:20", kind: "10m low"}, firstTouchBar: {startUtc: "2026-12-04T20:20:00Z", low: 7278.25, source: "ES_BAR_ARCHIVE_10M_ESZ6"},
    sourceId: "OWNER_20261206_MINUTE_IV_C_LOW_7278_75_END_CANDIDATE", publishFromUtc: RECOUNT_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  // - 12/06 22:39Z: owner point corrections (15:39 AZ).
  {sourceContract: "ESZ6", cardRole: "minute.w1.low", price: 6899, dateAz: "2026-11-20", timeAz: "14:00", decisionDate: "2026-12-06", sourceId: "OWNER_20261206_MINUTE_0_6899_1400", publishFromUtc: POINTS_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w2.low", price: 6983.75, dateAz: "2026-11-25", timeAz: "07:00", decisionDate: "2026-12-06", sourceId: "OWNER_20261206_MINUTE_II_6983_75", publishFromUtc: POINTS_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w1.low", price: 6983.75, dateAz: "2026-11-25", timeAz: "07:00", cardNote: "MINUTE (ii) LOW", decisionDate: "2026-12-06", sourceId: "OWNER_20261206_MICRO_1_START_6983_75", publishFromUtc: POINTS_1206_UTC, supersededFromUtc: POINTS_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w3.high", price: 7437.25, dateAz: "2026-12-02", timeAz: "10:00", decisionDate: "2026-12-06", waveEndStatus: "CANDIDATE", sourceId: "OWNER_20261206_MINUTE_III_HIGH_7437_25", publishFromUtc: POINTS_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w5.high", price: 7437.25, dateAz: "2026-12-02", timeAz: "10:00", decisionDate: "2026-12-06", sourceId: "OWNER_20261206_MICRO_5_7437_25", publishFromUtc: POINTS_1206_UTC, supersededFromUtc: RECOUNT_1207_UTC},
  // - 12/07 15:32Z: owner degree shift (08:18-08:34 AZ): Minute (i) 6982.50 -> 7438.25, (ii) A / B (C low so far 7241.25); Minor 1 / 2.
  {sourceContract: "ESZ6", cardRole: "minute.w1.low", price: 6982.5, dateAz: "2026-11-25", timeAz: "07:00", decisionDate: "2026-12-07", sourceId: "OWNER_20261207_MINUTE_0_6982_50", publishFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w1.high", price: 7438.25, dateAz: "2026-12-02", timeAz: "10:00", decisionDate: "2026-12-07", sourceId: "OWNER_20261207_MINUTE_I_HIGH_7438_25", publishFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w2.a.low", price: 7315.5, dateAz: "2026-12-03", timeAz: "05:30", decisionDate: "2026-12-07", sourceId: "OWNER_20261207_MINUTE_II_A_7315_50", publishFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w2.b.high", price: 7433.5, dateAz: "2026-12-03", timeAz: "10:30", decisionDate: "2026-12-07",
    legLowSoFar: {price: 7241.25, dateAz: "2026-12-07", timeAz: "07:30", kind: "C low so far (owner)"}, sourceId: "OWNER_20261207_MINUTE_II_B_7433_50", publishFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w5.high", price: 7438.25, dateAz: "2026-12-02", timeAz: "10:00", decisionDate: "2026-12-07", sourceId: "OWNER_20261207_MICRO_5_7438_25", publishFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minor.w1.high", price: 7314.25, dateAz: "2026-11-23", timeAz: "08:30", decisionDate: "2026-12-07", labelStatus: "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME", sourceId: "OWNER_20261207_MINOR_1_HIGH_7314_25", publishFromUtc: RECOUNT_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "minor.w2.low", price: 6983.75, dateAz: "2026-11-25", timeAz: "07:00", decisionDate: "2026-12-07", labelStatus: "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME", sourceId: "OWNER_20261207_MINOR_2_LOW_6983_75", publishFromUtc: RECOUNT_1207_UTC, supersededFromUtc: POINTS_1207_UTC},
  // - 12/07 16:04Z: owner 09:04 AZ, everything uses 6982.50.
  {sourceContract: "ESZ6", cardRole: "minor.w2.low", price: 6982.5, dateAz: "2026-11-25", timeAz: "07:00", decisionDate: "2026-12-07", labelStatus: "NAVIGATOR_DEFAULT_OWNER_MAY_RENAME", sourceId: "OWNER_20261207_MINOR_2_LOW_6982_50", publishFromUtc: POINTS_1207_UTC},
  {sourceContract: "ESZ6", cardRole: "micro.w1.low", price: 6982.5, dateAz: "2026-11-25", timeAz: "07:00", cardNote: "MINUTE (0) LOW", decisionDate: "2026-12-07", sourceId: "OWNER_20261207_MICRO_1_START_6982_50", publishFromUtc: POINTS_1207_UTC},
  // - 12/08 13:12Z: owner 06:12 AZ, Minute (ii) C end candidate 7209.50; Submicro 1 high 7273.25; Submicro 2 low so far 7244.75.
  {sourceContract: "ESZ6", cardRole: "minute.w2.c.low", price: 7209.5, dateAz: "2026-12-07", timeAz: "12:50", decisionDate: "2026-12-08", waveEndStatus: "CANDIDATE", sourceId: "OWNER_20261208_MINUTE_II_C_7209_50", publishFromUtc: RECOUNT_1208_UTC, supersededFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.s1.high", price: 7273.25, dateAz: "2026-12-08", timeAz: "02:00", decisionDate: "2026-12-08", sourceId: "OWNER_20261208_SUBMICRO_1_HIGH_7273_25", publishFromUtc: RECOUNT_1208_UTC, supersededFromUtc: SUBMINUTE_ABC_1208_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.s2.low", price: 7244.75, dateAz: "2026-12-08", timeAz: "03:50", decisionDate: "2026-12-08", runningPoint: true, sourceId: "OWNER_20261208_SUBMICRO_2_LOW_SO_FAR_7244_75", publishFromUtc: RECOUNT_1208_UTC, supersededFromUtc: SUBMINUTE_ABC_1208_UTC},
  // - 12/08 15:41Z: owner 08:41 AZ, invalidation 7190.00 (override of the 7209.50 C-low line).
  {sourceContract: "ESZ6", cardRole: "minute.w2.invalidation", price: 7190, dateAz: "2026-12-08", timeAz: "08:41", decisionDate: "2026-12-08", lineType: "INVALIDATION_10M_CLOSE_BELOW",
    ownerQuote: "lets make the invalidation zone 7190 not 7209", sourceId: "OWNER_20261208_INVALIDATION_7190", publishFromUtc: OWNER_INVALIDATION_1208_UTC, supersededFromUtc: P14_1211_UTC},
  // - 12/08 22:03Z: owner 15:03 AZ, Subminute A-B-C after the (ii) low (P14), Subminute (1) up, (2) low so far.
  {sourceContract: "ESZ6", cardRole: "subminute.a.low", price: 7212.25, dateAz: "2026-12-07", timeAz: "17:00", decisionDate: "2026-12-08", waveEndStatus: "CANDIDATE", ownerQuote: "update strategy cards subminute", sourceId: "OWNER_20261208_SUBMINUTE_A_7212_25", publishFromUtc: SUBMINUTE_ABC_1208_UTC, supersededFromUtc: TRIANGLE_1209_UTC},
  {sourceContract: "ESZ6", cardRole: "subminute.b.high", price: 7273.25, dateAz: "2026-12-08", timeAz: "02:00", decisionDate: "2026-12-08", waveEndStatus: "CANDIDATE", ownerQuote: "update strategy cards subminute", sourceId: "OWNER_20261208_SUBMINUTE_B_7273_25", publishFromUtc: SUBMINUTE_ABC_1208_UTC, supersededFromUtc: TRIANGLE_1209_UTC},
  {sourceContract: "ESZ6", cardRole: "subminute.c.low", price: 7212.75, dateAz: "2026-12-08", timeAz: "09:00", decisionDate: "2026-12-08", waveEndStatus: "CANDIDATE", ownerQuote: "update strategy cards subminute", sourceId: "OWNER_20261208_SUBMINUTE_C_7212_75", publishFromUtc: SUBMINUTE_ABC_1208_UTC, supersededFromUtc: TRIANGLE_1209_UTC},
  {sourceContract: "ESZ6", cardRole: "subminute.w1.high", price: 7272.25, dateAz: "2026-12-08", timeAz: "13:00", decisionDate: "2026-12-08", waveEndStatus: "CANDIDATE", ownerQuote: "update strategy cards subminute", sourceId: "OWNER_20261208_SUBMINUTE_1_HIGH_7272_25", publishFromUtc: SUBMINUTE_ABC_1208_UTC, supersededFromUtc: TRIANGLE_1209_UTC},
  {sourceContract: "ESZ6", cardRole: "subminute.w2.low", price: 7250.5, dateAz: "2026-12-08", timeAz: "14:30", decisionDate: "2026-12-08", runningPoint: true, ownerDrawn: {w2: 7228, w3: 7331, w4: 7303}, ownerQuote: "update strategy cards subminute", sourceId: "OWNER_20261208_SUBMINUTE_2_LOW_SO_FAR_7250_50", publishFromUtc: SUBMINUTE_ABC_1208_UTC, supersededFromUtc: TRIANGLE_1209_UTC},
  // - 12/09 17:51Z: owner 10:51 AZ, Submicro A-B-C-D-E pattern waiting on direction (P15: Submicro, not Subminute; Subminute = (0)).
  {sourceContract: "ESZ6", cardRole: "submicro.tri.a.low", price: 7209.5, dateAz: "2026-12-07", timeAz: "12:50", decisionDate: "2026-12-09", waveEndStatus: "CANDIDATE", ownerQuote: "just update submicro saying were are abcde pattern waiting on direction no trades should be taken", ownerQuoteAz: "2026-12-09 10:51", sourceId: "OWNER_20261209_SUBMICRO_TRI_A_7209_50", publishFromUtc: TRIANGLE_1209_UTC, supersededFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.tri.b.high", price: 7273.25, dateAz: "2026-12-08", timeAz: "02:00", decisionDate: "2026-12-09", waveEndStatus: "CANDIDATE", ownerQuote: "just update submicro saying were are abcde pattern waiting on direction no trades should be taken", ownerQuoteAz: "2026-12-09 10:51", sourceId: "OWNER_20261209_SUBMICRO_TRI_B_7273_25", publishFromUtc: TRIANGLE_1209_UTC, supersededFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.tri.c.low", price: 7212.75, dateAz: "2026-12-08", timeAz: "09:00", decisionDate: "2026-12-09", waveEndStatus: "CANDIDATE", priceToConfirm: true, ownerQuote: "just update submicro saying were are abcde pattern waiting on direction no trades should be taken", ownerQuoteAz: "2026-12-09 10:51", sourceId: "OWNER_20261209_SUBMICRO_TRI_C_7212_75_FEED", publishFromUtc: TRIANGLE_1209_UTC, supersededFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.tri.d.high", price: 7272.25, dateAz: "2026-12-08", timeAz: "13:00", decisionDate: "2026-12-09", waveEndStatus: "CANDIDATE", ownerQuote: "just update submicro saying were are abcde pattern waiting on direction no trades should be taken", ownerQuoteAz: "2026-12-09 10:51", sourceId: "OWNER_20261209_SUBMICRO_TRI_D_7272_25", publishFromUtc: TRIANGLE_1209_UTC, supersededFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.tri.e.low", price: 7212, dateAz: "2026-12-08", timeAz: "22:00", decisionDate: "2026-12-09", waveEndStatus: "CANDIDATE", ownerSaidPrice: 7213, ownerQuote: "just update submicro saying were are abcde pattern waiting on direction no trades should be taken", ownerQuoteAz: "2026-12-09 10:51",
    watchLines: {up: {holdAbove: 7213, through: [7280.5, 7295.25]}, down: {closeBelow: 7213}}, sourceId: "OWNER_20261209_SUBMICRO_TRI_E_7212", publishFromUtc: TRIANGLE_1209_UTC, supersededFromUtc: P14_1211_UTC},
  // - 12/11 13:05Z: owner 06:05 AZ, Submicro P14 A-B-C after the Minute (ii) low; one stop line 6982.50 (owner to confirm until 13:43Z).
  {sourceContract: "ESZ6", cardRole: "submicro.p14.a.low", price: 6990.5, dateAz: "2026-12-11", timeAz: "01:20", decisionDate: "2026-12-11", waveEndStatus: "CANDIDATE", ownerQuote: "i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot can start doing its job.", ownerQuoteAz: "2026-12-11 06:05", sourceId: "OWNER_20261211_SUBMICRO_P14_A_6990_50", publishFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "submicro.p14.b.high", price: 7083.25, dateAz: "2026-12-11", timeAz: "04:50", decisionDate: "2026-12-11", waveEndStatus: "CANDIDATE", ownerQuote: "i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot can start doing its job.", ownerQuoteAz: "2026-12-11 06:05", sourceId: "OWNER_20261211_SUBMICRO_P14_B_7083_25", publishFromUtc: P14_1211_UTC},
  {sourceContract: "ESZ6", cardRole: "minute.w2.stop.line", price: 6982.5, dateAz: "2026-12-11", timeAz: "06:05", decisionDate: "2026-12-11", lineType: "INVALIDATION_10M_CLOSE_BELOW", ownerToConfirm: true, ownerAlternatePrice: 6990.5, ownerQuote: "i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot can start doing its job.", ownerQuoteAz: "2026-12-11 06:05", sourceId: "OWNER_20261211_STOP_LINE_6982_50_TO_CONFIRM", publishFromUtc: P14_1211_UTC, supersededFromUtc: STOP_LINE_1211_UTC},
  // - 12/11 13:43Z: owner 06:43 AZ confirms the stop line 6982.50 (Minute (ii) hard limit).
  {sourceContract: "ESZ6", cardRole: "minute.w2.stop.line", price: 6982.5, dateAz: "2026-12-11", timeAz: "06:43", decisionDate: "2026-12-11", lineType: "INVALIDATION_10M_CLOSE_BELOW", ownerQuote: "Yes1  6982.50 is correct", ownerQuoteAz: "2026-12-11 06:43", sourceId: "OWNER_20261211_STOP_LINE_6982_50", publishFromUtc: STOP_LINE_1211_UTC},
]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z0-9-]+$/;
// Sane ES price band (index points). Catches typos such as 48070 for 4807.
export const PRICE_MIN = 1000;
export const PRICE_MAX = 20000;
// W1 pairs: low and high are named by price extreme, so low < high for both up and
// down waves (a down W1 runs high -> low; the same inequality holds).
const W1_PAIRS = [["micro.w1.low", "micro.w1.high"], ["submicro.w1.low", "submicro.w1.high"], ["minute.w1.low", "minute.w1.high"], ["minor.w1.low", "minor.w1.high"]];
// Card anchors whose note the cards display ("MINOR W2 LOW" on the Micro W1 low).
const ROLES_NEEDING_CARD_NOTE = ["micro.w1.low"];
const ROLES_NEEDING_TIME = ["micro.w1.low", "micro.w1.high", "submicro.w1.low", "submicro.w1.high"];
const TIME_RE = /^\d{1,2}:\d{2}(\b.*)?$/;
const isText = v => typeof v === "string" && v.trim().length > 0;
// Shared AZ date/time parser for anchor consumers (Engine 22 A8 touch window).
// Same format rules as validation: DATE_RE (YYYY-MM-DD) and TIME_RE (H:MM or HH:MM,
// optional trailing text such as " AZ"; " AM"/" PM" is honoured). Arizona = UTC-7, no DST.
// Never throws. Returns {dateValid, dayStartMs, nextDayStartMs, timeValid, ms}.
const AZ_OFFSET_MS = 7 * 3600000;
export function parseOwnerAnchorAzTimeV1(dateAz, timeAz) {
  const out = {dateValid: false, dayStartMs: null, nextDayStartMs: null, timeValid: false, ms: null};
  if (typeof dateAz !== "string" || !DATE_RE.test(dateAz)) return out;
  const [y, mo, d] = dateAz.split("-").map(Number);
  const utcMidnight = Date.UTC(y, mo - 1, d);
  const check = new Date(utcMidnight);
  // Reject calendar rollover (2026-02-31 must not become 2026-03-03).
  if (!Number.isFinite(utcMidnight) || check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return out;
  out.dateValid = true;
  out.dayStartMs = utcMidnight + AZ_OFFSET_MS;
  out.nextDayStartMs = out.dayStartMs + 86400000;
  if (typeof timeAz !== "string" || !TIME_RE.test(timeAz.trim())) return out;
  const m = /^(\d{1,2}):(\d{2})(.*)$/.exec(timeAz.trim());
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = /\b(AM|PM)\b/i.exec(m[3] || "");
  if (meridiem) {
    if (hour < 1 || hour > 12) return out;
    hour = (hour % 12) + (meridiem[1].toUpperCase() === "PM" ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return out;
  out.timeValid = true;
  out.ms = out.dayStartMs + (hour * 60 + minute) * 60000;
  return out;
}

export function validateOwnerAnchors(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return {valid: false, errors: ["DOCUMENT_NOT_OBJECT"]};
  if (doc.schema !== OWNER_ANCHORS_SCHEMA) errors.push("SCHEMA_MISMATCH");
  if (doc.noExecution !== true || doc.noPermissionCreated !== true) errors.push("RESEARCH_FLAGS_MISSING");
  if (!Array.isArray(doc.anchors) || doc.anchors.length === 0) return {valid: false, errors: [...errors, "ANCHORS_MISSING"]};
  const ids = new Set();
  const byRole = new Map(); // role -> active slices (anchors)
  doc.anchors.forEach((a, i) => {
    const at = `anchors[${i}]`;
    if (!a || typeof a !== "object") { errors.push(`${at}:NOT_OBJECT`); return; }
    if (!isText(a.id)) errors.push(`${at}:ID_MISSING`);
    else if (!ID_RE.test(a.id)) errors.push(`${at}:ID_FORMAT_INVALID`);
    else if (ids.has(a.id)) errors.push(`${at}:ID_DUPLICATE`);
    else ids.add(a.id);
    if (!DEGREES.includes(a.degree)) errors.push(`${at}:DEGREE_INVALID`);
    if (!isText(a.wave)) errors.push(`${at}:WAVE_MISSING`);
    // submicro.w5.end prices are checked by the transition engine (a bad one disables only nesting).
    if (a.cardRole === "submicro.w5.end") { if (!(typeof a.price === "number" && Number.isFinite(a.price))) errors.push(`${at}:PRICE_INVALID`); }
    else if (!(typeof a.price === "number" && Number.isFinite(a.price) && a.price > 0 && Number.isInteger(a.price * 4))) errors.push(`${at}:PRICE_INVALID`);
    else if (a.price < PRICE_MIN || a.price > PRICE_MAX) errors.push(`${at}:PRICE_OUT_OF_RANGE`);
    if (!(a.dateAz === null || (typeof a.dateAz === "string" && DATE_RE.test(a.dateAz)))) errors.push(`${at}:DATE_INVALID`);
    if (!(a.timeAz === null || (typeof a.timeAz === "string" && TIME_RE.test(a.timeAz)))) errors.push(`${at}:TIME_INVALID`);
    if (!isText(a.basis)) errors.push(`${at}:BASIS_MISSING`);
    // Contract roll ESZ6 -> ESH7 (Dec 2026): every anchor names the contract its price was read on.
    if (normalizeEsContract(a.sourceContract) === null || normalizeEsContract(a.sourceContract) !== a.sourceContract) errors.push(`${at}:SOURCE_CONTRACT_INVALID`);
    if (!isText(a.source)) errors.push(`${at}:SOURCE_MISSING`);
    if (!(typeof a.decisionDate === "string" && DATE_RE.test(a.decisionDate))) errors.push(`${at}:DECISION_DATE_INVALID`);
    if (!STATUSES.includes(a.status)) errors.push(`${at}:STATUS_INVALID`);
    if (a.timeConflict !== undefined && typeof a.timeConflict !== "boolean") errors.push(`${at}:TIME_CONFLICT_NOT_BOOLEAN`);
    // priceToConfirm flags an owner price question; it never blocks the sync or the cards.
    if (a.priceToConfirm !== undefined && typeof a.priceToConfirm !== "boolean") errors.push(`${at}:PRICE_TO_CONFIRM_NOT_BOOLEAN`);
    if (a.cardNote !== undefined && a.cardNote !== null && !isText(a.cardNote)) errors.push(`${at}:CARD_NOTE_NOT_TEXT`);
    if (a.publishFromUtc !== undefined && !Number.isFinite(isoMs(a.publishFromUtc))) errors.push(`${at}:PUBLISH_FROM_INVALID`);
    if (a.supersededFromUtc !== undefined && !Number.isFinite(isoMs(a.supersededFromUtc))) errors.push(`${at}:SUPERSEDED_FROM_INVALID`);
    if (a.cardRole !== undefined) {
      if (!REQUIRED_CARD_ROLES.includes(a.cardRole) && !OPTIONAL_CARD_ROLES.includes(a.cardRole)) { errors.push(`${at}:CARD_ROLE_UNKNOWN`); return; }
      const sliced = a.supersededFromUtc !== undefined;
      if (sliced && a.status !== "SUPERSEDED") errors.push(`${at}:SUPERSEDED_FROM_NEEDS_SUPERSEDED_STATUS`);
      // M2: a current optional role that is not owner-approved is inactive (that degree only).
      if (!sliced && OPTIONAL_CARD_ROLES.includes(a.cardRole) && a.status !== "OWNER_APPROVED") return;
      if (!byRole.has(a.cardRole)) byRole.set(a.cardRole, []);
      byRole.get(a.cardRole).push({a, at});
    }
  });
  // Slices per role: contiguous [publishFromUtc, supersededFromUtc), exactly one current, approved.
  for (const [role, list] of byRole) {
    const slices = list.map(({a, at}) => ({a, at, ...sliceOf(a)})).sort((x, y) => x.from - y.from);
    const current = slices.filter(x => x.until === Infinity);
    if (current.length > 1) for (const x of current.slice(1)) errors.push(`${x.at}:CARD_ROLE_DUPLICATE`);
    if (current.length === 0) {
      if (REQUIRED_CARD_ROLES.includes(role)) {
        const last = slices[slices.length - 1];
        const ret = retiredRoleAt(doc.retiredRoles, role);
        if (!(RETIRABLE_REQUIRED_ROLES.includes(role) && ret !== null && last && last.until === ret)) errors.push(`CARD_ROLE_NO_CURRENT:${role}`);
      }
    }
    else if (current[0].a.status !== "OWNER_APPROVED") errors.push(`CARD_ROLE_NOT_OWNER_APPROVED:${role}`);
    const ordered = slices.filter(x => x.until !== Infinity || x === current[0]); // optional roles may end (no current)
    for (let i = 0; i < ordered.length; i++) {
      const x = ordered[i];
      if (!(x.from < x.until)) errors.push(`CARD_ROLE_SLICE_EMPTY:${role}`);
      if (i > 0 && ordered[i - 1].until !== x.from) errors.push(`CARD_ROLE_SLICES_NOT_CONTIGUOUS:${role}`);
    }
    if (REQUIRED_CARD_ROLES.includes(role) && ordered.length && ordered[0].from !== -Infinity) errors.push(`CARD_ROLE_NOT_IN_FORCE_FROM_START:${role}`);
    for (const {a} of slices) checkRoleAnchor(role, a, errors);
  }
  for (const role of REQUIRED_CARD_ROLES) if (!byRole.has(role)) errors.push(`CARD_ROLE_MISSING:${role}`);
  // Cross-role rules at every slice boundary (each moment a card value can change).
  const bounds = [-Infinity, ...new Set([...byRole.values()].flat().map(({a}) => sliceOf(a).from).filter(Number.isFinite))];
  for (const b of bounds) checkCrossRoles(selectAt(byRole, b), errors);
  if (doc.retiredRoles !== undefined) {
    if (!Array.isArray(doc.retiredRoles)) errors.push("RETIRED_ROLES_INVALID");
    else doc.retiredRoles.forEach((r, i) => {
      if (!r || !isText(r.id) || !Array.isArray(r.roles) || !r.roles.length || !r.roles.every(x => RETIRABLE_REQUIRED_ROLES.includes(x))
        || !Number.isFinite(isoMs(r.fromUtc)) || !isText(r.reason)) errors.push(`retiredRoles[${i}]:INVALID`);
    });
  }
  // Contract roll config (display translation OFF until the owner approves; see roll/contractRollV1.js).
  for (const e of validateContractRoll(doc.contractRoll)) errors.push(e);
  return {valid: errors.length === 0, errors: [...new Set(errors)]};
}

const isoMs = s => (typeof s === "string" && ISO_UTC_RE.test(s) ? Date.parse(s) : NaN);
// fromUtc (ms) of the retirement that lists the role, or null.
function retiredRoleAt(list, role) {
  if (!Array.isArray(list)) return null;
  const r = list.find(x => Array.isArray(x?.roles) && x.roles.includes(role) && Number.isFinite(isoMs(x.fromUtc)));
  return r ? isoMs(r.fromUtc) : null;
}
function sliceOf(a) {
  const from = a.publishFromUtc === undefined ? -Infinity : isoMs(a.publishFromUtc);
  const until = a.supersededFromUtc === undefined ? Infinity : isoMs(a.supersededFromUtc);
  return {from: Number.isNaN(from) ? Infinity : from, until: Number.isNaN(until) ? -Infinity : until};
}
// Anchor in force at ms for each role (ms = Infinity -> current).
function selectAt(byRole, ms) {
  const out = {};
  for (const [role, list] of byRole) {
    const hit = list.map(x => x.a ?? x).find(a => { const s = sliceOf(a); return s.from <= ms && (ms < s.until || (ms === Infinity && s.until === Infinity)); });
    if (hit) out[role] = hit;
  }
  return out;
}
function checkRoleAnchor(role, a, errors) {
  if (!isText(a.sourceId)) errors.push(`CARD_ROLE_SOURCE_ID_MISSING:${role}`);
  if (a.degree !== role.split(".")[0]) errors.push(`CARD_ROLE_DEGREE_MISMATCH:${role}`);
  if (a.timeConflict === true) errors.push(`CARD_ROLE_TIME_CONFLICT:${role}`);
  if (REQUIRED_CARD_ROLES.includes(role)) {
    if (ROLES_NEEDING_LABEL.includes(role) && !isText(a.label)) errors.push(`CARD_ROLE_LABEL_MISSING:${role}`);
    if (a.dateAz === null || a.dateAz === undefined) errors.push(`CARD_ROLE_DATE_MISSING:${role}`);
    // An owner pivot whose time is unknown must say so explicitly (timeUnknown: true).
    if (ROLES_NEEDING_TIME.includes(role) && (a.timeAz === null || a.timeAz === undefined) && a.timeUnknown !== true) errors.push(`CARD_ROLE_TIME_MISSING:${role}`);
    if (ROLES_NEEDING_CARD_NOTE.includes(role) && !isText(a.cardNote)) errors.push(`CARD_ROLE_CARD_NOTE_MISSING:${role}`);
    return;
  }
  if (role === "submicro.sequence.origin") return checkSequenceOrigin(role, a, errors);
  if (RECOUNT_POINT_ROLES.includes(role)) return checkRecountPoint(role, a, errors);
  // submicro.w5.end is checked by the transition engine (validateW5EndV1): a bad one disables only
  // the nesting transition, never the whole file (review M4).
  if (role === "submicro.w5.end") return;
  if (W3_HIGH_ROLES.includes(role)) return checkW3High(role, a, errors);
  if (W4_FIRST_LOW_ROLES.includes(role)) return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W4_LOW");
  if (W2_A_LOW_ROLES.includes(role)) return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W2_A_LOW");
  if (W2_B_HIGH_ROLES.includes(role)) {
    if (!W4_CORRECTION_TYPES.includes(a.correctionType)) errors.push(`CORRECTION_TYPE_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W2_B_HIGH");
  }
  if (W4_B_HIGH_ROLES.includes(role)) {
    if (!W4_CORRECTION_TYPES.includes(a.correctionType)) errors.push(`CORRECTION_TYPE_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W4_B_HIGH");
  }
  if (W5_INNER_ROLES.includes(role)) return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W5_INNER_POINT");
  if (MINUTE_W2_ROLES.includes(role)) {
    if (a.correctionType !== undefined && !W4_CORRECTION_TYPES.includes(a.correctionType)) errors.push(`CORRECTION_TYPE_INVALID:${role}`);
    if (a.legLowSoFar !== undefined) {
      const l = a.legLowSoFar;
      if (role !== "minute.w2.b.high" || !l || typeof l !== "object" || !(typeof l.price === "number" && Number.isInteger(l.price * 4) && l.price >= PRICE_MIN && l.price < a.price)
        || !parseOwnerAnchorAzTimeV1(l.dateAz, l.timeAz).timeValid || !(parseOwnerAnchorAzTimeV1(l.dateAz, l.timeAz).ms > parseOwnerAnchorAzTimeV1(a.dateAz, a.timeAz).ms)
        || (Number.isFinite(isoMs(a.publishFromUtc)) && parseOwnerAnchorAzTimeV1(l.dateAz, l.timeAz).ms > isoMs(a.publishFromUtc))) errors.push(`LEG_LOW_SO_FAR_INVALID:${role}`);
    }
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (MINUTE_III_ROLES.includes(role)) {
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    if (a.runningPoint !== undefined && typeof a.runningPoint !== "boolean") errors.push(`RUNNING_POINT_NOT_BOOLEAN:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (SUBMINUTE_ABC_ROLES.includes(role)) {
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    if (a.runningPoint !== undefined && typeof a.runningPoint !== "boolean") errors.push(`RUNNING_POINT_NOT_BOOLEAN:${role}`);
    if (a.ownerQuote !== undefined && !isText(a.ownerQuote)) errors.push(`OWNER_QUOTE_NOT_TEXT:${role}`);
    // Owner chart drawing (approximate prices, a note only): {w2?, w3?, w4?} numbers in the ES band, only on the running (2) point.
    if (a.ownerDrawn !== undefined && (role !== "subminute.w2.low" || !a.ownerDrawn || typeof a.ownerDrawn !== "object" || Array.isArray(a.ownerDrawn)
      || !Object.entries(a.ownerDrawn).every(([k, v]) => ["w2", "w3", "w4"].includes(k) && typeof v === "number" && v >= PRICE_MIN && v <= PRICE_MAX))) errors.push(`OWNER_DRAWN_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (SUBMICRO_TRIANGLE_ROLES.includes(role)) {
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    // P15.4: every point records the owner's verbatim words and their time.
    if (!isText(a.ownerQuote)) errors.push(`OWNER_QUOTE_MISSING:${role}`);
    if (!(typeof a.ownerQuoteAz === "string" && /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(a.ownerQuoteAz))) errors.push(`OWNER_QUOTE_AZ_INVALID:${role}`);
    if (a.ownerSaidPrice !== undefined && !(typeof a.ownerSaidPrice === "number" && Number.isInteger(a.ownerSaidPrice * 4) && a.ownerSaidPrice >= PRICE_MIN && a.ownerSaidPrice <= PRICE_MAX)) errors.push(`OWNER_SAID_PRICE_INVALID:${role}`);
    if (a.watchLines !== undefined && (role !== "submicro.tri.e.low" || !validTriangleWatchLines(a.watchLines))) errors.push(`WATCH_LINES_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (MICRO_AB_1214_ROLES.includes(role) || role === "minute.w2.end.1214" || role === "micro.b.low.1214b" || MINUTE_II_1215_ROLES.includes(role) || MICRO_SUBMICRO_1215_ROLES.includes(role) || SUBMICRO_OWNER_1215B_ROLES.includes(role) || MICRO_OWNER_1216_ROLES.includes(role) || SUBMICRO_123_1216_ROLES.includes(role) || MINUTE_II_SUBMICRO_A_1217_ROLES.includes(role) || SUBMICRO_W5_UP_1218_ROLES.includes(role) || MINUTE_II_1218_ROLES.includes(role) || SUBMICRO_A_DOWN_1222_ROLES.includes(role)) {
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    if (!isText(a.ownerQuote)) errors.push(`OWNER_QUOTE_MISSING:${role}`); // P15.4
    if (!(typeof a.ownerQuoteAz === "string" && /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(a.ownerQuoteAz))) errors.push(`OWNER_QUOTE_AZ_INVALID:${role}`);
    if (a.feedPrice !== undefined && !tickPx(a.feedPrice)) errors.push(`FEED_PRICE_INVALID:${role}`);
    if (a.ownerPrice !== undefined && !tickPx(a.ownerPrice)) errors.push(`OWNER_PRICE_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (SUBMICRO_RED_A_ABC_ROLES.includes(role)) {
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    if (!isText(a.ownerQuote)) errors.push(`OWNER_QUOTE_MISSING:${role}`); // P15.4
    if (!(typeof a.ownerQuoteAz === "string" && /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(a.ownerQuoteAz))) errors.push(`OWNER_QUOTE_AZ_INVALID:${role}`);
    if (a.feedPrice !== undefined && !tickPx(a.feedPrice)) errors.push(`FEED_PRICE_INVALID:${role}`);
    if (a.ownerTargets !== undefined && (role !== "submicro.ra.c.high" || !a.ownerTargets || typeof a.ownerTargets !== "object" || Array.isArray(a.ownerTargets)
      || !Object.entries(a.ownerTargets).every(([k, v]) => ["redB", "redC"].includes(k) && tickPx(v)))) errors.push(`OWNER_TARGETS_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (P14_ABC_1211_ROLES.includes(role) || STOP_LINE_ROLES.includes(role)) {
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    if (!isText(a.ownerQuote)) errors.push(`OWNER_QUOTE_MISSING:${role}`); // P15.4
    if (!(typeof a.ownerQuoteAz === "string" && /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(a.ownerQuoteAz))) errors.push(`OWNER_QUOTE_AZ_INVALID:${role}`);
    if (STOP_LINE_ROLES.includes(role)) {
      if (!OWNER_LINE_TYPES.includes(a.lineType)) errors.push(`LINE_TYPE_INVALID:${role}`);
      if (a.ownerToConfirm !== undefined && typeof a.ownerToConfirm !== "boolean") errors.push(`OWNER_TO_CONFIRM_NOT_BOOLEAN:${role}`);
      if (a.ownerAlternatePrice !== undefined && !tickPx(a.ownerAlternatePrice)) errors.push(`OWNER_ALTERNATE_PRICE_INVALID:${role}`);
      return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_DECISION");
    }
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (OWNER_LINE_ROLES.includes(role)) {
    if (!OWNER_LINE_TYPES.includes(a.lineType)) errors.push(`LINE_TYPE_INVALID:${role}`);
    if (a.ownerQuote !== undefined && !isText(a.ownerQuote)) errors.push(`OWNER_QUOTE_NOT_TEXT:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_DECISION");
  }
  if (MINUTE_W4_ROLES.includes(role) || W5_HIGH_ROLES.includes(role)) {
    if (role === "minute.w4.b.high" && !W4_CORRECTION_TYPES.includes(a.correctionType)) errors.push(`CORRECTION_TYPE_INVALID:${role}`);
    if (a.timePending !== undefined && typeof a.timePending !== "boolean") errors.push(`TIME_PENDING_NOT_BOOLEAN:${role}`);
    if (a.overlapAccepted !== undefined && typeof a.overlapAccepted !== "boolean") errors.push(`OVERLAP_ACCEPTED_NOT_BOOLEAN:${role}`);
    if (a.waveEndStatus !== undefined && !["CANDIDATE", "CONFIRMED"].includes(a.waveEndStatus)) errors.push(`WAVE_END_STATUS_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_POINT");
  }
  if (W4_LOW_ROLES.includes(role)) {
    if (a.waveStructure !== undefined && !WAVE_STRUCTURES.includes(a.waveStructure)) errors.push(`WAVE_STRUCTURE_INVALID:${role}`);
    // Optional owner kill line (10m close below) at or below the low, e.g. the actual feed low under the owner value.
    const k = a.w5KillCloseBelow;
    if (k !== undefined && !(typeof k === "number" && Number.isInteger(k * 4) && k <= a.price && k > a.price - 50)) errors.push(`W5_KILL_LINE_INVALID:${role}`);
    return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W4_LOW_END");
  }
  // Completed W2 low.
  const w2At = parseOwnerAnchorAzTimeV1(a.dateAz, a.timeAz);
  if (!w2At.timeValid) errors.push(`CARD_ROLE_TIME_MISSING:${role}`);
  const ew = a.earlyWarningPrice;
  if (ew !== undefined && ew !== null && !(typeof ew === "number" && Number.isInteger(ew * 4) && ew >= PRICE_MIN && ew <= PRICE_MAX && ew > a.price)) errors.push(`EARLY_WARNING_INVALID:${role}`);
  const from = isoMs(a.publishFromUtc);
  if (!Number.isFinite(from)) errors.push(`PUBLISH_FROM_INVALID:${role}`);
  else if (w2At.timeValid && from < w2At.ms) errors.push(`PUBLISH_FROM_BEFORE_W2:${role}`);
  const r = a.w3TargetRatios;
  if (r !== undefined && !(Array.isArray(r) && r.length >= 1 && r.length <= 6 && r.every((x, i) => typeof x === "number" && x >= 1 && x <= 5 && (i === 0 || x > r[i - 1])))) errors.push(`W3_TARGET_RATIOS_INVALID:${role}`);
  if (a.parentFromUtc !== undefined && !Number.isFinite(isoMs(a.parentFromUtc))) errors.push(`PARENT_FROM_INVALID:${role}`);
}
// A14: owner W3 high. Needs a valid AZ time and a publish time at or after it. Its relation to the W2
// low (above it, after it) is checked at every slice boundary in checkCrossRoles.
function checkW3High(role, a, errors) { return checkPointRole(role, a, errors, "PUBLISH_FROM_BEFORE_W3_HIGH"); }
// Shared by the W3-high and W4-first-low roles: valid AZ time, publish time at or after the pivot.
// {up: {holdAbove, through: [p1, p2, ...] rising}, down: {closeBelow}}: tick prices in the ES band, through above holdAbove.
const tickPx = v => typeof v === "number" && Number.isInteger(v * 4) && v >= PRICE_MIN && v <= PRICE_MAX;
function validTriangleWatchLines(w) {
  if (!w || typeof w !== "object" || Array.isArray(w) || !w.up || !w.down || Object.keys(w).some(k => !["up", "down"].includes(k))) return false;
  const th = w.up.through;
  return tickPx(w.up.holdAbove) && Array.isArray(th) && th.length > 0 && th.every(tickPx) && th.every((x, i) => x > (i ? th[i - 1] : w.up.holdAbove)) && tickPx(w.down.closeBelow);
}
function checkPointRole(role, a, errors, earlyCode) {
  const at = parseOwnerAnchorAzTimeV1(a.dateAz, a.timeAz);
  if (!at.timeValid) errors.push(`CARD_ROLE_TIME_MISSING:${role}`);
  const from = isoMs(a.publishFromUtc);
  if (!Number.isFinite(from)) errors.push(`PUBLISH_FROM_INVALID:${role}`);
  else if (at.timeValid && from < at.ms) errors.push(`${earlyCode}:${role}`);
}
function checkRecountPoint(role, a, errors) {
  if (!(typeof a.dateAz === "string" && DATE_RE.test(a.dateAz))) errors.push(`CARD_ROLE_DATE_MISSING:${role}`);
  const at = parseOwnerAnchorAzTimeV1(a.dateAz, a.timeAz);
  if (!at.timeValid && a.timeUnknown !== true) errors.push(`CARD_ROLE_TIME_MISSING:${role}`);
  const from = isoMs(a.publishFromUtc);
  if (!Number.isFinite(from)) errors.push(`PUBLISH_FROM_INVALID:${role}`);
  else if (at.timeValid && from < at.ms) errors.push(`PUBLISH_FROM_BEFORE_POINT:${role}`);
}
function checkSequenceOrigin(r, seq, errors) {
  if (seq.parentDegree !== NEST_PARENT.submicro || !/^W[1-5]$/.test(String(seq.parentWave ?? ""))) errors.push(`SEQUENCE_PARENT_INVALID:${r}`);
  if (seq.activeWave !== "W1" || !["UP", "DOWN"].includes(seq.direction)) errors.push(`SEQUENCE_WAVE_INVALID:${r}`);
  const at = parseOwnerAnchorAzTimeV1(seq.dateAz, seq.timeAz);
  if (!at.timeValid) errors.push(`CARD_ROLE_TIME_MISSING:${r}`);
  const from = isoMs(seq.publishFromUtc);
  if (!Number.isFinite(from)) errors.push(`PUBLISH_FROM_INVALID:${r}`);
  else if (at.timeValid && from < at.ms) errors.push(`PUBLISH_FROM_BEFORE_ORIGIN:${r}`);
}
function checkCrossRoles(at, errors) {
  // A Submicro sequence inside Micro W3 starts at the Micro W2 low (when that is in force).
  const seq = at["submicro.sequence.origin"], pw2 = at["micro.w2.low"];
  if (seq && seq.parentWave === "W3" && pw2 && (pw2.price !== seq.price || pw2.dateAz !== seq.dateAz || pw2.timeAz !== seq.timeAz))
    errors.push("SEQUENCE_ORIGIN_NOT_PARENT_WAVE_START:submicro.sequence.origin");
  for (const [lowRole, highRole] of W1_PAIRS) {
    const low = at[lowRole], high = at[highRole];
    if (!low || !high || typeof low.price !== "number" || typeof high.price !== "number") continue;
    if (!(high.price - low.price > 0)) errors.push(`W1_LENGTH_NOT_POSITIVE:${lowRole.split(".")[0]}`);
  }
  // Hard rule: W2 never goes beyond W1's origin (and comes after the W1 high).
  for (const [w2Role, lowRole, highRole] of W2_ROLES) {
    const w2 = at[w2Role], low = at[lowRole], high = at[highRole];
    if (!w2) continue;
    if (low && high && typeof w2.price === "number" && !(w2.price > low.price && w2.price < high.price)) errors.push(`W2_OUTSIDE_W1:${w2Role}`);
    const w2At = parseOwnerAnchorAzTimeV1(w2.dateAz, w2.timeAz), highAt = high ? parseOwnerAnchorAzTimeV1(high.dateAz, high.timeAz) : null;
    if (w2At.timeValid && highAt?.timeValid && !(w2At.ms > highAt.ms)) errors.push(`W2_NOT_AFTER_W1_HIGH:${w2Role}`);
  }
  // A14 hard rule: a W3 high needs the degree's W2 low in force, above it in price and after it in time.
  for (const [w3Role, w2Role] of W3_ROLES) {
    const w3 = at[w3Role], w2 = at[w2Role];
    if (!w3) continue;
    if (!w2) { errors.push(`W3_HIGH_WITHOUT_W2_LOW:${w3Role}`); continue; }
    if (!(typeof w3.price === "number" && typeof w2.price === "number" && w3.price > w2.price)) errors.push(`W3_HIGH_NOT_ABOVE_W2_LOW:${w3Role}`);
    const w3At = parseOwnerAnchorAzTimeV1(w3.dateAz, w3.timeAz), w2At = parseOwnerAnchorAzTimeV1(w2.dateAz, w2.timeAz);
    if (!(w3At.timeValid && w2At.timeValid && w3At.ms > w2At.ms)) errors.push(`W3_HIGH_NOT_AFTER_W2_LOW:${w3Role}`);
  }
  // A15 hard rules: a W4 low must sit below the W3 high, above the W1 high (no overlap) and after the W3 high.
  // Without a W3 high in force the W4 low is inactive for that degree only (cardViews drops it), like the
  // sequence origin (M2): an owner W3_EXTENDING confirm that ends the W3-high slice must not send the whole
  // file to FALLBACK.
  for (const [w4Role, w3Role, w1HighRole] of W4_ROLES) {
    const w4 = at[w4Role], w3 = at[w3Role], w1h = at[w1HighRole];
    if (!w4 || !w3) continue;
    if (!(typeof w4.price === "number" && typeof w3.price === "number" && w4.price < w3.price)) errors.push(`W4_LOW_NOT_BELOW_W3_HIGH:${w4Role}`);
    if (!(w1h && typeof w1h.price === "number" && w4.price > w1h.price)) errors.push(`W4_LOW_OVERLAPS_W1:${w4Role}`);
    const w4At = parseOwnerAnchorAzTimeV1(w4.dateAz, w4.timeAz), w3At = parseOwnerAnchorAzTimeV1(w3.dateAz, w3.timeAz);
    if (!(w4At.timeValid && w3At.timeValid && w4At.ms > w3At.ms)) errors.push(`W4_LOW_NOT_AFTER_W3_HIGH:${w4Role}`);
  }
  // Owner 12/03 16:19 AZ: W2 legs (A start = W1 high).
  for (const [aRole, bRole, w1LowRole, w1HighRole] of W2AB_ROLES) {
    const a = at[aRole], b = at[bRole], lo = at[w1LowRole], hi = at[w1HighRole];
    if (!a || !hi) continue;
    if (!(a.price < hi.price && (!lo || a.price > lo.price))) errors.push(`W2_A_LOW_OUTSIDE_W1:${aRole}`);
    const aAt = parseOwnerAnchorAzTimeV1(a.dateAz, a.timeAz), hiAt = parseOwnerAnchorAzTimeV1(hi.dateAz, hi.timeAz);
    if (!(aAt.timeValid && hiAt.timeValid && aAt.ms > hiAt.ms)) errors.push(`W2_A_LOW_NOT_AFTER_W1_HIGH:${aRole}`);
    if (!b) continue;
    const err = w4BRuleError({b: b.price, aStart: hi.price, aLow: a.price, correctionType: b.correctionType});
    if (err) errors.push(`${err}:${bRole}`);
    const bAt = parseOwnerAnchorAzTimeV1(b.dateAz, b.timeAz);
    if (!(bAt.timeValid && aAt.timeValid && bAt.ms > aAt.ms)) errors.push(`W2_B_HIGH_NOT_AFTER_A_LOW:${bRole}`);
  }
  // A16: W4 wave B high vs the A leg (A start = W3 high, A low = W4 first low).
  for (const [bRole, aLowRole, w3Role] of W4B_ROLES) {
    const b = at[bRole], aLow = at[aLowRole], w3 = at[w3Role];
    // Same as the W4 first low: without its A leg in force the B high is inactive (dropped by cardViews).
    if (!b || !aLow || !w3) continue;
    const err = w4BRuleError({b: b.price, aStart: w3.price, aLow: aLow.price, correctionType: b.correctionType});
    if (err) errors.push(`${err}:${bRole}`);
    const bAt = parseOwnerAnchorAzTimeV1(b.dateAz, b.timeAz), lowAt = parseOwnerAnchorAzTimeV1(aLow.dateAz, aLow.timeAz);
    if (!(bAt.timeValid && lowAt.timeValid && bAt.ms > lowAt.ms)) errors.push(`W4_B_HIGH_NOT_AFTER_A_LOW:${bRole}`);
  }
  // W5 UP (owner 12/02 20:49 AZ): the W4 low (end of C) vs the B high and the W1 high.
  for (const [endRole, bRole, aLowRole, w3Role, w1HighRole, w2Role] of W4END_ROLES) {
    const lo = at[endRole], b = at[bRole], w1h = at[w1HighRole];
    // Owner point only (degree recount 12/03): checked against the W3 high and the W2 low; inactive without the W3 high.
    if (lo && lo.ownerPointOnly === true) {
      const w3 = at[w3Role], w2 = at[w2Role];
      if (!w3) continue;
      if (!(lo.price < w3.price && (!w2 || lo.price > w2.price))) errors.push(`W4_POINT_LOW_OUTSIDE_W2_W3:${endRole}`);
      const loAt = parseOwnerAnchorAzTimeV1(lo.dateAz, lo.timeAz), hiAt = parseOwnerAnchorAzTimeV1(w3.dateAz, w3.timeAz);
      if (!(loAt.timeValid && hiAt.timeValid && loAt.ms > hiAt.ms)) errors.push(`W4_LOW_NOT_AFTER_W3_HIGH:${endRole}`);
      continue;
    }
    if (lo && lo.ownerPointOnly !== undefined) errors.push(`OWNER_POINT_ONLY_INVALID:${endRole}`);
    // Without its B high / A low / W3 high in force the W4 low is inactive (dropped by cardViews).
    if (!lo || !b || !at[aLowRole] || !at[w3Role]) continue;
    const err = w4LowRuleError({low: lo.price, bHigh: b.price, w1High: w1h?.price, w2Low: at[w2Role]?.price, waveStructure: lo.waveStructure});
    if (err) errors.push(`${err}:${endRole}`);
    const loAt = parseOwnerAnchorAzTimeV1(lo.dateAz, lo.timeAz), bAt = parseOwnerAnchorAzTimeV1(b.dateAz, b.timeAz);
    if (!(loAt.timeValid && bAt.timeValid && loAt.ms > bAt.ms)) errors.push(`W4_LOW_NOT_AFTER_B_HIGH:${endRole}`);
  }
  checkW5InnerPoints(at, errors);
  checkMinuteW4Points(at, errors);
  checkMinuteW2Points(at, errors);
}
// Owner 2026-12-07: Minute (ii) legs vs Minute (i). A below the (i) high, above the (i) start, after the (i) high; B above A and after
// it; B by the generic B rule when the owner named the pattern, else below the A start; the C low so far above the hard limit.
function checkMinuteW2Points(at, errors) {
  const lo = at["minute.w1.low"], hi = at["minute.w1.high"], a = at["minute.w2.a.low"], b = at["minute.w2.b.high"];
  const t = p => parseOwnerAnchorAzTimeV1(p.dateAz, p.timeAz);
  if (a && hi) {
    if (!(a.price < hi.price && (!lo || a.price > lo.price))) errors.push("W2_A_LOW_OUTSIDE_W1:minute.w2.a.low");
    if (!(t(a).timeValid && t(hi).timeValid && t(a).ms > t(hi).ms)) errors.push("W2_A_LOW_NOT_AFTER_W1_HIGH:minute.w2.a.low");
  }
  if (b && a && hi) {
    const err = b.correctionType !== undefined ? w4BRuleError({b: b.price, aStart: hi.price, aLow: a.price, correctionType: b.correctionType})
      : !(b.price > a.price) ? "W4_B_HIGH_NOT_ABOVE_A_LOW" : !(b.price < hi.price) ? "W2_B_NOT_BELOW_A_START_PATTERN_NOT_NAMED" : null;
    if (err) errors.push(`${err}:minute.w2.b.high`);
    if (!(t(b).timeValid && t(a).timeValid && t(b).ms > t(a).ms)) errors.push("W2_B_HIGH_NOT_AFTER_A_LOW:minute.w2.b.high");
    if (b.legLowSoFar && lo && !(b.legLowSoFar.price > lo.price)) errors.push("W2_C_LOW_SO_FAR_BEYOND_W1_START:minute.w2.b.high");
  }
}
// Owner 2026-12-06: Minute (iii) high and the (iv) legs; Micro ⑤ high. Each point is checked only while what it needs is in force.
function checkMinuteW4Points(at, errors) {
  const t = p => parseOwnerAnchorAzTimeV1(p.dateAz, p.timeAz);
  const after = (p, q, code) => { const x = t(p), y = t(q); if (!(x.timeValid && y.timeValid && x.ms > y.ms)) errors.push(code); };
  const w1h = at["minute.w1.high"], w2 = at["minute.w2.low"], w3 = at["minute.w3.high"], a = at["minute.w4.a.low"], b = at["minute.w4.b.high"], c = at["minute.w4.c.low"];
  if (w3) {
    if (!w2) errors.push("W3_HIGH_WITHOUT_W2_LOW:minute.w3.high");
    else { if (!(w3.price > w2.price)) errors.push("W3_HIGH_NOT_ABOVE_W2_LOW:minute.w3.high"); after(w3, w2, "W3_HIGH_NOT_AFTER_W2_LOW:minute.w3.high"); }
  }
  if (a && w3) { if (!(a.price < w3.price && (!w2 || a.price > w2.price))) errors.push("W4_A_LOW_OUTSIDE_W2_W3:minute.w4.a.low"); after(a, w3, "W4_A_LOW_NOT_AFTER_W3_HIGH:minute.w4.a.low"); }
  if (b && a && w3) {
    const err = w4BRuleError({b: b.price, aStart: w3.price, aLow: a.price, correctionType: b.correctionType});
    if (err) errors.push(`${err}:minute.w4.b.high`);
    after(b, a, "W4_B_HIGH_NOT_AFTER_A_LOW:minute.w4.b.high");
  }
  if (c && b && a && w3) {
    if (!(c.price < b.price && (!w2 || c.price > w2.price))) errors.push("W4_C_LOW_OUTSIDE_W2_B:minute.w4.c.low");
    if (w1h && !(c.price > w1h.price) && c.overlapAccepted !== true) errors.push("W4_LOW_OVERLAPS_W1:minute.w4.c.low");
    after(c, b, "W4_C_LOW_NOT_AFTER_B_HIGH:minute.w4.c.low");
  }
  const lo = at["micro.w4.low"], hi = at["micro.w5.high"];
  if (hi && lo) { if (!(hi.price > lo.price)) errors.push("W5_HIGH_NOT_ABOVE_W4_LOW:micro.w5.high"); after(hi, lo, "W5_HIGH_NOT_AFTER_W4_LOW:micro.w5.high"); }
}
// W5 inner points: [degree] -> W4 low, inner1 high, inner2 low, inner3 high (each optional after the W4 low).
function checkW5InnerPoints(at, errors) {
  for (const d of ["micro", "submicro"]) {
    const lo = at[`${d}.w4.low`], i1 = at[`${d}.w5.inner1.high`], i2 = at[`${d}.w5.inner2.low`], i3 = at[`${d}.w5.inner3.high`];
    if (!lo) continue; // inactive without the W4 low (dropped by cardViews)
    const ms = p => parseOwnerAnchorAzTimeV1(p.dateAz, p.timeAz);
    const after = (p, q, code) => { const x = ms(p), y = ms(q); if (!(x.timeValid && y.timeValid && x.ms > y.ms)) errors.push(code); };
    if (i1) { if (!(i1.price > lo.price)) errors.push(`W5_INNER1_NOT_ABOVE_W4_LOW:${d}.w5.inner1.high`); after(i1, lo, `W5_INNER1_NOT_AFTER_W4_LOW:${d}.w5.inner1.high`); }
    if (i2) {
      if (!i1) errors.push(`W5_INNER2_WITHOUT_INNER1:${d}.w5.inner2.low`);
      else {
        const floor = typeof lo.w5KillCloseBelow === "number" ? lo.w5KillCloseBelow : lo.price;
        if (!(i2.price < i1.price && i2.price >= floor)) errors.push(`W5_INNER2_OUTSIDE_INNER1:${d}.w5.inner2.low`);
        after(i2, i1, `W5_INNER2_NOT_AFTER_INNER1:${d}.w5.inner2.low`);
      }
    }
    if (i3) {
      if (!i2) errors.push(`W5_INNER3_WITHOUT_INNER2:${d}.w5.inner3.high`);
      else { if (!(i3.price > i1.price)) errors.push(`W5_INNER3_NOT_ABOVE_INNER1:${d}.w5.inner3.high`); after(i3, i2, `W5_INNER3_NOT_AFTER_INNER2:${d}.w5.inner3.high`); }
    }
  }
}
// W4 low (end of the correction) rule: below the B high, above the W1 high (a W4 at or below it overlaps W1).
// DIAGONAL (owner-labelled): W4 may overlap W1, but must stay above the W2 low.
export function w4LowRuleError({low, bHigh, w1High, w2Low = null, waveStructure = null} = {}) {
  if (![low, bHigh].every(x => typeof x === "number" && Number.isFinite(x))) return "W4_LOW_INVALID";
  if (!(low < bHigh)) return "W4_LOW_NOT_BELOW_B_HIGH";
  if (waveStructure === "DIAGONAL") return typeof w2Low === "number" && Number.isFinite(w2Low) && low > w2Low ? null : "DIAGONAL_W4_LOW_NOT_ABOVE_W2_LOW";
  if (!(typeof w1High === "number" && Number.isFinite(w1High) && low > w1High)) return "W4_LOW_BREACHES_W1_HIGH";
  return null;
}
// Generic corrective B rule (A16): zigzag B stays below the A start; a flat B may go up to 1.618 x A above
// the A low (an expanded flat's B exceeds the A start). Returns an error code or null.
export function w4BRuleError({b, aStart, aLow, correctionType} = {}) {
  if (![b, aStart, aLow].every(x => typeof x === "number" && Number.isFinite(x)) || !(aStart > aLow)) return "W4_B_HIGH_A_LEG_INVALID";
  if (!(b > aLow)) return "W4_B_HIGH_NOT_ABOVE_A_LOW";
  const max = Math.round((aLow + (aStart - aLow) * FLAT_B_MAX_RATIO) * 4) / 4;
  if (correctionType === "ZIGZAG") return b < aStart ? null : "ZIGZAG_B_NOT_BELOW_A_START";
  if (correctionType === "FLAT") return b <= max ? null : "FLAT_B_ABOVE_1618_OF_A";
  if (correctionType === "EXPANDED_FLAT") return !(b > aStart) ? "EXPANDED_FLAT_B_NOT_ABOVE_A_START" : b <= max ? null : "FLAT_B_ABOVE_1618_OF_A";
  return "CORRECTION_TYPE_INVALID";
}

const CARD_KEYS_OPTIONAL = ["earlyWarningPrice", "publishFromUtc", "decisionDate", "replacesAnchor", "supersededCountId", "w3TargetRatios",
  "activeWave", "direction", "parentWaveStart",
  "parentDegree", "parentWave", "parentLabel", "parentConfirmed", "parentFromUtc", "labelStatus",
  "correctionType", "ownerChosenScenario", "priceToConfirm", "ownerSaidPrice", "confluenceReferences", "waveStructure", "w5MinimumMet", "w5KillCloseBelow", "ownerPointOnly",
  "timePending", "ownerAlternateTimeAz", "waveEndStatus", "overlapAccepted", "feedValue", "firstTouchBar", "legLowSoFar", "runningPoint", "lineType", "ownerQuote", "ownerDrawn", "ownerQuoteAz", "watchLines", "ownerToConfirm", "ownerAlternatePrice", "feedPrice", "ownerTargets", "ownerPrice", "ownerPriceContract"];
function cardOf(a) {
  return Object.freeze({
    price: a.price, dateAz: a.dateAz ?? null, timeAz: a.timeAz ?? null, label: a.label ?? null,
    cardNote: a.cardNote ?? null, sourceId: a.sourceId, anchorId: a.id ?? null,
    ...(OPTIONAL_CARD_ROLES.includes(a.cardRole)
      ? Object.fromEntries(CARD_KEYS_OPTIONAL.filter(k => a[k] !== undefined).map(k => [k, Array.isArray(a[k]) ? Object.freeze([...a[k]]) : a[k]]))
      : {}),
  });
}
// Builds {cardAnchors (current), cardAnchorsAt(ms)} from role anchors (already validated).
function cardViews(anchors) {
  const byRole = new Map();
  for (const a of anchors) {
    if (!a?.cardRole) continue;
    const sliced = a.supersededFromUtc !== undefined;
    if (!sliced && OPTIONAL_CARD_ROLES.includes(a.cardRole) && a.status !== undefined && a.status !== "OWNER_APPROVED") continue;
    if (!byRole.has(a.cardRole)) byRole.set(a.cardRole, []);
    byRole.get(a.cardRole).push(a);
  }
  const memo = new Map(), contractMemo = new Map();
  const at = ms => {
    const key = ms === null || ms === undefined || !Number.isFinite(ms) ? Infinity : ms;
    if (!memo.has(key)) {
      const sel = selectAt(byRole, key);
      // A Submicro sequence inside Micro W3 needs a Micro W2 low in force (M2: else inactive).
      if (sel["submicro.sequence.origin"]?.parentWave === "W3" && !sel["micro.w2.low"]) delete sel["submicro.sequence.origin"];
      // A15: a W4 first low needs its degree's W3 high in force (else inactive; no scenario view).
      for (const [w4Role, w3Role] of W4_ROLES) if (sel[w4Role] && !sel[w3Role]) delete sel[w4Role];
      for (const [bRole, aLowRole, w3Role] of W4B_ROLES) if (sel[bRole] && (!sel[aLowRole] || !sel[w3Role])) delete sel[bRole];
      for (const [aRole, bRole] of W2AB_ROLES) if (sel[bRole] && !sel[aRole]) delete sel[bRole];
      for (const [endRole, bRole, , w3Role] of W4END_ROLES) if (sel[endRole] && (sel[endRole].ownerPointOnly === true ? !sel[w3Role] : !sel[bRole])) delete sel[endRole];
      for (const r of W5_INNER_ROLES) if (sel[r] && !sel[`${r.split(".")[0]}.w4.low`]) delete sel[r];
      // 2026-12-06: the (iv) legs need the Minute (iii) high and the earlier legs; the Micro ⑤ high needs the Micro ④ low.
      if (!sel["minute.w3.high"]) delete sel["minute.w4.a.low"];
      if (!sel["minute.w4.a.low"]) delete sel["minute.w4.b.high"];
      if (!sel["minute.w4.b.high"]) delete sel["minute.w4.c.low"];
      if (sel["micro.w5.high"] && !sel["micro.w4.low"]) delete sel["micro.w5.high"];
      // 2026-12-07: the Minute (ii) legs need the Minute (i) high and the A leg; Minor 2 needs Minor 1's high.
      if (!sel["minute.w1.high"]) delete sel["minute.w2.a.low"];
      if (!sel["minute.w2.a.low"]) delete sel["minute.w2.b.high"];
      if (!sel["minor.w1.high"]) delete sel["minor.w2.low"];
      // 2026-12-08: the (ii) C low needs B; Submicro 1 high needs the C low; the Submicro 2 low needs the Submicro 1 high.
      if (!sel["minute.w2.b.high"]) delete sel["minute.w2.c.low"];
      if (!sel["minute.w2.c.low"]) delete sel["submicro.s1.high"];
      if (!sel["submicro.s1.high"]) delete sel["submicro.s2.low"];
      // 2026-12-08 15:41Z: the owner invalidation line overrides the (ii) C-low line, so it needs the C low.
      if (!sel["minute.w2.c.low"]) delete sel["minute.w2.invalidation"];
      // 2026-12-08 22:03Z: the Subminute A-B-C / (1) / (2) points chain from the (ii) C low (each needs the one before it).
      for (let i = 0; i < SUBMINUTE_ABC_ROLES.length; i++) if (sel[SUBMINUTE_ABC_ROLES[i]] && !sel[i ? SUBMINUTE_ABC_ROLES[i - 1] : "minute.w2.c.low"]) delete sel[SUBMINUTE_ABC_ROLES[i]];
      // 2026-12-09 17:51Z: the Submicro A-B-C-D-E points chain from the (ii) C low (each needs the one before it).
      for (let i = 0; i < SUBMICRO_TRIANGLE_ROLES.length; i++) if (sel[SUBMICRO_TRIANGLE_ROLES[i]] && !sel[i ? SUBMICRO_TRIANGLE_ROLES[i - 1] : "minute.w2.c.low"]) delete sel[SUBMICRO_TRIANGLE_ROLES[i]];
      // 2026-12-11 13:05Z: P14 B needs A; the stop line needs A.
      if (!sel["submicro.p14.a.low"]) { delete sel["submicro.p14.b.high"]; delete sel["minute.w2.stop.line"]; }
      memo.set(key, Object.freeze(Object.fromEntries(Object.entries(sel).map(([r, a]) => [r, cardOf(a)]))));
      contractMemo.set(key, Object.freeze(Object.fromEntries(Object.entries(sel).map(([r, a]) => [r, a.sourceContract ?? null]))));
    }
    return memo.get(key);
  };
  // Contract roll: source contract of each card anchor in force at ms (same selection as cardAnchorsAt).
  const contractsAt = ms => { at(ms); return contractMemo.get(ms === null || ms === undefined || !Number.isFinite(ms) ? Infinity : ms); };
  return {cardAnchors: at(Infinity), cardAnchorsAt: at, contractsAt};
}

export const FALLBACK_CARD_ANCHORS = cardViews(FALLBACK_ANCHORS).cardAnchors;

function fallback(errors, filePath) {
  return {
    source: ANCHOR_SOURCE_FALLBACK, valid: false, filePath, errors,
    document: null, anchors: [], ...cardViews(FALLBACK_ANCHORS), contractRoll: FALLBACK_CONTRACT_ROLL,
  };
}

// Read and validate. Never throws. `warn` (optional) gets one line when falling back.
export function loadOwnerAnchors({filePath = DEFAULT_OWNER_ANCHORS_FILE, readFile = readFileSync, warn = null} = {}) {
  const fail = errors => {
    if (typeof warn === "function") warn(`[engine22] owner-anchors ${ANCHOR_SOURCE_FALLBACK}: ${errors.join(", ")} (${filePath})`);
    return fallback(errors, filePath);
  };
  let doc;
  try { doc = JSON.parse(readFile(filePath, "utf8")); }
  catch (err) { return fail([err?.code === "ENOENT" ? "FILE_MISSING" : "FILE_UNREADABLE_OR_NOT_JSON"]); }
  const {valid, errors} = validateOwnerAnchors(doc);
  if (!valid) return fail(errors);
  return {source: ANCHOR_SOURCE_FILE, valid: true, filePath, errors: [], document: doc, anchors: doc.anchors, ...cardViews(doc.anchors), contractRoll: Object.freeze({...doc.contractRoll})};
}

let cached = null;
// Cached default read for card builders: the file is read once per process, so an
// edit takes effect after a deploy/restart. Logs a single warning line on fallback.
export function getOwnerAnchors({filePath = DEFAULT_OWNER_ANCHORS_FILE, warn = msg => console.warn(msg)} = {}) {
  if (!cached) cached = loadOwnerAnchors({filePath, warn});
  return cached;
}
export function resetOwnerAnchorsCacheForTests() { cached = null; }

export default loadOwnerAnchors;
// Owner 2026-12-24 09:43 AZ ("Make that line 7510 if 7510   breaks our whole Model is broken we will have reevaluate it"; 09:50 "Yes",
// relayed by the Engine 22 Manager): the running count (Minute (ii) DOWN, Micro B UP) stays alive until a 10m CLOSE above 7510.00 ESH7.
// No new anchor point: the line is a decision field (line.stored / line.esh7); the Minute (i) end stays 7434.50.
export const COUNT_LINE_7510_1224_DECISION_ID = "count-line-7510-20261224";
export function countLine7510_1224FromUtcV1(anchors) {
  const d = Array.isArray(anchors?.document?.policyDecisions) ? anchors.document.policyDecisions.find(x => x?.id === COUNT_LINE_7510_1224_DECISION_ID) : null;
  if (!d || d.status === "WITHDRAWN") return null;
  const from = Date.parse(d.effectiveFromUtc ?? ""), pub = Date.parse(d.publishFromUtc ?? "");
  const k = Number(anchors?.contractRoll?.coefficient ?? anchors?.document?.contractRoll?.coefficient);
  return Number.isFinite(from) ? {id: d.id, fromMs: from, fromUtc: d.effectiveFromUtc, publishUtc: Number.isFinite(pub) && pub <= from ? d.publishFromUtc : d.effectiveFromUtc,
    quote: d.ownerQuote ?? null, quoteAz: d.ownerQuoteAz ?? null, quotes: Array.isArray(d.ownerQuotes) ? d.ownerQuotes : [], callBy: d.callBy ?? null,
    line: d.line ?? null, previousLines: Array.isArray(d.previousLines) ? d.previousLines : [], rollCoefficient: Number.isFinite(k) ? k : null} : null;
}
