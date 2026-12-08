# Engine 22 rulebook coverage: old rule → where it lives now

Rulebook rewrite of 2026-12-08 (Count Engine v2 phase P1, design PR #682, owner approved 12/08 07:30 AZ). Every rule sentence / bullet of the old `WAVE_RULES.md` (main at fa311b01a6, before the rewrite) and every Lessons Learned item is listed with the place that now holds it. **Nothing maps to "dropped".** Where the owner's 12/08 decisions changed a rule, the row says so.

Targets: **P1–P14** = principles in `WAVE_RULES.md`; **§1 / §9** = kept rulebook sections; **COUNT_HISTORY** = `docs/engine22/COUNT_HISTORY.md` (word for word); **ENGINE22.md Alerts** = `docs/engines/ENGINE22.md` "Alerts" (word for word); **P13 pending** = waits for the owner.

## Old header and §1–§7, §9

| Old | Old rule (short) | Now |
|---|---|---|
| Header | Source: Part B, Dec 2 2026 | Header (kept) |
| Header | Every bot reads this first; new owner rules here first, then code | Header (kept) |
| Header | Research only; never buy/sell, never Engine 6 permission; nothing live without Brian | Header (kept) |
| §1 | Authority table: Brian / Navigator / Wave Analyst-scanner | §1 (kept word for word) |
| §2.1 | W2 never beyond the W1 start | P1.1 |
| §2.2 | W3 never shortest; W3 < W1 → W5 < W3 | P1.2 |
| §2.3 | W4 never closes into W1; a close = invalid or diagonal | P1.3 |
| §2.4 | Zigzag B inside A; flat B may pass A start; expanded flat 123.6–138.2%, up to 161.8% | P1.4 |
| §2.5 | Degrees nest: five waves = one wave of next degree | P1 Degrees |
| §3 intro | Applies to every W2/W4, every degree, legs A, B, C | P2 |
| §3 Structure | Zigzag 5-3-5; flat 3-3-5; owner reads inner a-b-c inside C | P2 table |
| §3 Inside A | Bounce inside A = A's inner b; A not done until inner c / 5 | P2 table |
| §3 Inside B | Dip inside B = B's inner b, not C; B not done until inner c | P2 table |
| §3 Inside C | Drop out of B + strong bounce = C's inner b; stays below B; under B = C in progress | P2 table |
| §3 Complete when | Inner pattern done; whole correction needs C ≥ ~1.0 × A | P2 table + P7 |
| §3 Always project | Inner c = inner a × 1.0/1.272/1.618 from inner b; show clusters | P2 table + P3 table |
| §3 Lesson Dec 2 | 7438.25 B, 7393.00 inner a, 7437.25 inner b; wrongly leaned W4 done | P2 example |
| §3 A18 | `buildCorrectionInnerLegsV1.js` publishes legs, blocks "complete" proposals; method in playbook | P2 |
| §4 table W2 | W2 retracement locked once W2 ends, 0.236–0.786 | P3 table |
| §4 table W3 | W3 extension W2 low + W1 × 0.382…2.0 | P3 table (+ 2.618, owner 12/08 decision 7) |
| §4 table W4 | W4 0.236/0.382 primary, 0.5 secondary; nothing past W1 high | P3 table |
| §4 table C | C = B ± A × 1.0/1.272/1.618/2.0 | P3 table (+ 0.618 / 2.618, owner 12/08 decision 7) |
| §4 table inner c | Inner b ± inner a × 1.0/1.272/1.618 | P3 table |
| §4 bullet 1 | Same ratios every degree; round to 0.25 | P3 |
| §4 bullet 2 | Fast degrees: Submicro 0.236/0.382/0.5; Micro 0.382/0.5/0.618 | P3 |
| §4 bullet 3 | TOUCHED only on a closed bar; levels passed in W2 stay green | P3 Touches |
| §4a intro | Applies always, every degree, every W2/W4; from 2026-12-03T23:29Z | P3 One list |
| §4a.1 | One list = retrace of prior impulse + hard limit | P3 One list |
| §4a.2 | W4 hard limit = W1 top (12/06 15:19), never W3 start | P3 One list + P1.7 |
| §4a.2 | Accepted overlap → floor/kill = C low; 10m close below = count dead | P1.7 |
| §4a.2 | Rows below floor "count dead", not WATCH; C targets below floor "not valid", never offered | P1.7 |
| §4a.3 | C targets not a second list; tag nearest retrace within 3.00; `cConfirms` | P3 One list |
| §4a.4 | Example table Submicro (2) incl. 0.786 row note "owner to confirm"; hard limit 7318.00 | P3 example (word for word) |
| §5.1 | Wick extremes every degree | P12 |
| §5.2 | Closed 10m bars only; no lookahead | P12 |
| §5.3 | Point in time; Replay never changes | P12 |
| §5.4 | Contract roll ESZ6 → ESH7; never mix contracts without adjustment | P12 |
| §6.1 | Every live count: armed kill rule (10m close) + pre-set alternate | P9 |
| §6.2 | Kill fired → "ALTERNATE PROPOSED, needs owner confirm"; nothing auto-confirms | P9 + P4 |
| §6.3 | W3/W4-end proposal never before inner pattern complete | P2 + P6 (refined by owner 12/08 decision 6: candidates incl. the automatic A14 "W3 END PROPOSED" don't wait for A18 and are never auto-confirmed; a CONFIRMED W3/W4 end waits) |
| §6.4 | Pushover alerts off until Brian turns them on | P9 (meaning) + ENGINE22.md Alerts (word for word) |
| §6.5 | Phone priority env vars, retry/expire, log line | ENGINE22.md Alerts (word for word) |
| §6.5 | Count-broken alert lists kill line, hard limit, levels or "none published" | P9 (meaning) + ENGINE22.md Alerts |
| §6.5 | `ENGINE22_ALERT_TEST_ONCE=YES` test alert | ENGINE22.md Alerts (word for word) |
| §6a.1 | Kill at any degree → KILLED; wave extending counts; retired counts never count | P10.1 (+ P9) |
| §6a.2 | Missing/stale → UNKNOWN | P10.2 |
| §6a.3 | KILLED/UNKNOWN → no new trades; scale-ins = new; open trades keep stops etc. | P10.3 |
| §6a.4 | Back to OK only on owner recount for every dead degree; no timer; alert + reminders | P10.4 |
| §6a.5 | Engine 22 can take permission away, never give it; stand down | P10.5 |
| §6a.6 | Skipped trades logged; win rate with/without gate; goal > 75% paper | P10.6 |
| §6a.7 | Phase 2 outside shock (BTC, VIX/NQ) → everything stands down | P10.7 (+ P13 #7) |
| §6a.8 | Contract roll: block holds until owner re-registers | P10.8 |
| §6a Why | Dead count = don't know; 12/06 21:35 SHORT case (#13) | P10 Why |
| §6a Design | One status; Engine 6 COUNT_UNCERTAIN check with off switch; not Engine 8/7B; needs "build the count gate" | P10 Design |
| §6b scope | Minute (ii) C card, `MINUTE_W2_C`, from 2026-12-07T20:03Z | P6 "Built today" + ENGINE22.md Alerts |
| §6b Running C low | Owner point then closed 10m lower lows; never backdated; persisted | P6 Running extreme (general) + P12 + ENGINE22.md Alerts |
| §6b Touches | `touchedAt` = first bar close; stored touch visible from bar close (#662) | P3 Touches + ENGINE22.md Alerts |
| §6b CANDIDATE | Within 3.00 pts + C ≥ 1.0 × A; publish = bar close; band/rung updates; > 3.00 = DEVELOPING; siren, not complete; inner a-b-c not checked; never auto-CONFIRMED | P6 APPROACH + Candidate mechanics + ENGINE22.md Alerts |
| §6b KILLED | 10m close < 6982.50, stored, never reverts | P6 (general) + ENGINE22.md Alerts (price) |
| §6b Zone | Engine 26 not reachable; `zoneConfluence` null; shape | P6 REACTION zone + ENGINE22.md Alerts |
| §6b Phone | One alert first + per rung; interval; flag; dedupe key; skipped rung; priority; text | P6 Phone (meaning) + ENGINE22.md Alerts (word for word) |
| §7 | Fib within 3.00 of Engine 26 midline + price within 3.00 = HIGH CONFLUENCE; logged; not probability; example | P11 (word for word) |
| §9.1 | Sheet History append-only; every owner call a row | §9 (kept) |
| §9.2 | Repo files list | §9 (kept, + COUNT_HISTORY, RULEBOOK_COVERAGE) |
| §9.3 | No secrets, account data or raw market data on GitHub | §9 (kept) |

## Old count sections (8d, 8, 8c, 8b) and 8a

| Old | Old rule / content (short) | Now |
|---|---|---|
| 8d all | Dec 8 count table, 7209.50 rule text, code roles/stages | COUNT_HISTORY (word for word) |
| 8d rule | A wave in motion shows only its own fibs; next wave = one NEXT row | P3 |
| 8d rule | NEXT wave 3 recomputed from the running low; must exceed wave 1 end | P3 (NEXT row example) |
| 8d rule | Wick below / close at or above = "breached by wick", next targets hidden, parent targets flagged | P5.5 + P12 |
| 8d rule | 10m close below = BROKEN, "C not done", targets to `invalidLevels`, child "BROKEN", fired time | P5.5 + P5.6 |
| 8d rule | Closed 10m bars from the wave-end bar close; each event shown from bar close, stored, never reverts | P5.5 + P12 |
| 8d rule | Kill line and C1 reading unchanged by a must-hold break | P5.5 + P10 — CHANGED by owner 12/08 07:58 AZ: a broken must hold now stops new trades (C1) until the count is fixed |
| 8d rule | Missing wave-end bar → owner anchor `OWNER_C_LOW_ANCHOR`, never a completed bar, not stored | P12 |
| 8d rule | Same leg id → no second phone alert | P6 Phone |
| 8d rule | 2.618 uses the same rule as the Fib engine (low + length × ratio, rounded 0.25) | P3 |
| 8d / fixture | Minute (ii) 7209.50 / Submicro 1 7273.25 levels | P5 test fixture + COUNT_HISTORY |
| 8 all | Dec 7 count table (Minor, Minute, Micro, Submicro), code roles/stages | COUNT_HISTORY (word for word) |
| 8 rule | Retired (iv)/(v) wording not shown from 15:32Z | P12 (retired wording) |
| 8 rule | HARD LIMIT = wave 2 never below the wave 1 start | P1.1 |
| 8 rule | Kill 10m close, confirm condition (5 up + close > 7319.75) | P9 (general) + COUNT_HISTORY (prices) |
| 8 rule | ③ < ① so ⑤ < ③ holds | P1.2 |
| 8 rule | Engines 3/4 may read a LONG at the C end zone (owner OK 08:46 AZ, that count only) | COUNT_HISTORY (count-specific owner OK) |
| 8c all | Dec 6 count table, owner 15:39 corrections, retired list, code roles | COUNT_HISTORY (word for word) |
| 8c rule | Hard limit = (i) top; accepted overlap → floor/kill = C low; rows below = count dead; R2 overlap owner accepted, flagged, not blocking | P1.7 + P3 One list |
| 8c rule | (v) projections (i) × 0.618 / (i) start → (iii) end × 0.618 / (i) × 1.0 | P3 table W5 (generic: W1 × 0.618, (W1 start → W3 end) × 0.618, W1 × 1.0) |
| 8c rule | Bear-case confirm levels | P4 |
| 8c rule | Kill/confirm on cards, not in A11 (fact at the time) | COUNT_HISTORY |
| 8b ladder | Primary > Intermediate > Minor > Minute > Micro > Submicro; five waves = one | P1 Degrees |
| 8b colours | Primary black large circled … Submicro lime | P1 Degrees (word for word; + Subminute sky blue #38bdf8 and dark-chart stand-ins Primary white / Micro silver, from frontend #293, Sentinel #684) |
| 8b Subminute | "Subminute is not in the ladder (owner to confirm)" | P1 Degrees: owner 12/08 decision 5 keeps Subminute in the ladder, unused until labelled |
| 8b all | Dec 3 count table, retired list | COUNT_HISTORY (word for word) |
| 8b rule | ⑤ cap below ③ length when ③ < ① | P1.2 + P3 W5 |
| 8b rule | ⑤ targets ③ × 0.618 / ③ × 1.0 (= cap) / ① × 0.618 | P3 table W5 (generic: W3 × 0.618, W3 × 1.0, W1 × 0.618) |
| 8b rule | (2) complete only when C's inner a-b-c done and C ≥ ~1.0 × A, owner confirms | P2 + P7 |
| 8b rule | Kill line + early warning line | P9 |
| 8b rule | 8a inner retrace no longer publishes for Submicro (module kept) | P3 W5 inner retrace (note) + COUNT_HISTORY |
| 8a | W5 inner retrace: inner 2 / inner 4 retracements, hard limits (W5 kill line; inner-1 high; DIAGONAL inner-2 low) | P3 W5 inner retrace (word for word) |
| 8a | Owner inner anchors override AUTO pivot | P3 W5 inner retrace |
| 8a | TOUCHED on closed 10m wick, BROKEN on closed 10m close through | P3 W5 inner retrace |
| 8a | Statuses RETRACE_ZONE_ACTIVE / COMPLETE_PROPOSED (owner decides) | P3 W5 inner retrace |
| 8a | Inner-3 targets = inner-2 low + inner-1 × 1.0/1.618/2.0/2.618 | P3 W5 inner retrace |
| 8a | Research only; never buy/sell, never Engine 6 permission | P3 W5 inner retrace + Header |

## Lessons Learned (Master Sheet) and Learner items

| Lesson | Rule (short) | Now |
|---|---|---|
| #1 | Check 5 waves of the next degree before calling B | P8.1 |
| #2 / #4 | Correction end CANDIDATE until C ≥ 0.618 × A (ideally 1.0); C own a-b-c; 10m close beyond B | P7 confirmation checklist (+ P4) |
| #3 | Rule break = recount; diagonal only with all checks + owner | P1.5, P1.6 |
| #5 | Failed retest of prior high at midline = B | P8.2 |
| #6 | Min depth W4 ≥ 0.236 (main 0.382), W2 ≥ 0.382 | P7 (a minimum, used as in P6 APPROACH) |
| #7 | Risk-off flag (pending build) | P13 pending (+ P10.7) |
| #8 | Higher degree leads; bear case first; CANDIDATE until confirmed | P8.1 + P4 |
| #9 | Note: trust bigger-degree map; the errors were all in the small degrees | P8.1 + P8 Why |
| #10 | Inside W3 test dip/new high as ④/⑤; overlap of ① = recount | P8.3 + P1.8 |
| #11 | Shrinking waves 3 < 1 → small 5; new high then break of 4 = impulse over | P8.4 + P7 (impulse end) + P1.2 |
| #12 | Degree size/time test (Learner PROPOSED) | P13 pending |
| #13 | 12/06 SHORT during a dead count → Rule C1 | P10 (Why / case) |
| #14 (12/08) | C POSSIBLY DONE (CANDIDATE) = C end zone (1.618 × A ↔ W2 0.5) with C ≥ 1.0 × A + inside an active owner zone + strong reaction; C low must HOLD (10m close below = C not done); W2 CONFIRMED only on 5 up + the confirm line, owner confirms | P6 example (quoted word for word) + P5 (must hold) + P7 (W2 confirmed on 5 up + confirm line) |
| 12/06 approval fixes | #2/#4/#6 approved with fixes: the #2/#4 fix is a confirmation checklist (C ≥ 0.618 × A minimum, ideally ≥ 1.0, complete ≈ 1.0; C own a-b-c; 10m close beyond B; owner confirms); W4 main 0.382 | P7 |
| C1 | Rule C1, all 8 items | P10 |
| Run 2 finding | "Close beyond B" can come at the top on a short ⑤; pair with #11 | P7 Why |
| Run 9 | "Wave 1 starts at the end of the last finished correction" (A-B-C must pass its rules) | P14 (owner 12/08 15:03 AZ; was P13 pending). Run 9's "higher low in 3 waves = wave 2" is replaced: that low is C, wave 1 starts at C |
| Run 9 | "Move labels up a degree / recount at the higher degree first" | P14 (a) + P8 (owner 12/08 15:03 AZ; was P13 pending) |
| Open owner question (12/08 cards, #681) | Does a child-degree kill at a must-hold line (Submicro 7209.50) count for the C1 gate? | P13 pending (+ P5.5 one must-hold definition) |

## New wording (not in the old rulebook), with its source
Each line below was added to a principle from another approved source; it changes no rule, except the P14 rows and the P5.1 'after a low, check P14 first' line (new owner rule, 12/08 15:03 AZ).

| Principle | New wording | Source |
|---|---|---|
| P1.4 | "beyond that (161.8%) the flat is unlikely" | `WAVE_READ_PLAYBOOK.md`, read step 2 |
| P1.5 | "No rescue count" | `LEARNING_LOG.md` (Run 2 table "#3 rule break = recount, no diagonal rescue"; Run 6 / 10 "no rescue") |
| P1.6 | diagonal checks listed (wedge, zigzag legs, contracting, 3 < 1, 5 < 3) + "owner confirms" | design §3 P1, Lesson #3 |
| P1 Degrees | Subminute sky blue #38bdf8; Primary white / Micro silver stand-ins | frontend #293, Sentinel #684 |
| P4 | "a retired point is RETIRED" | design §4 (`pointState`) |
| P5 | whole principle | owner 12/08 decision 2, design §5.3; Sentinel #684 (one must-hold definition) |
| P6 | APPROACH per wave type, REACTION, A14 = candidate | owner 12/08 decisions 3 and 6, design §3 P6 / §5.4, Sentinel #684 |
| P7 | "W2 CONFIRMED only on 5 up + the confirm line" | Lesson #14 |
| P9 | "a confirm condition" for every live count | design §3 P9 |
| P9 | "an optional early-warning line; not a kill" | old 8b (early warning 7359.00) and ENGINE22.md locked decisions (early warning 7359.25) |
| P12 | "the forming bar never decides anything" | `WAVE_READ_PLAYBOOK.md`, Inputs 6 |
| P12 | "the contract guard pauses touches and kill rules on a mismatch"; "owner-approved adjustment" | ENGINE22.md contract roll (#525), design §4 |
| P12 | "AZ, fixed −07:00, no DST" | design §3 P12 |
| P13 | child-degree kill vs C1, pending | HANDOFF_LOG 12/08 (#681), Sentinel #684 |
| P13 | C1 during the P14 "1-2 or B-C" period (B → P14 e), pending | owner 12/08 15:03 AZ (P14 h) |
| P13 | which line kills the Dec 2026 A-B-C (7209.50 / 7212.25 / 7190.00 override), pending | Sentinel #699; P14 (d), P9 |
| P14 | whole principle; case study (4 cases Apr 2025 / Spring 2026 / Nov 2026 / Dec 2026) in P14 (i); Sentinel #699 wording (every degree / "P14 unclear – owner", one degree below, prices vs legs, two lines, override, C not a P6/P7 end, (e) separate from the card confirm line) | owner 12/08 13:33, 13:37, 13:41, 13:46, 15:03 AZ (charts, "lock this rule in"); Engine 22 wave analyst case study |
| P5 | P5.1 "after a low, check P14 first"; fixture note: the 12/08 first move 7209.50 → 7273.25 is P14's B bounce, not Submicro 1 | owner 12/08 15:03 AZ (P14 Dec 2026 case) |

## Owner 12/08 decisions applied (design §11)
| Decision | Where |
|---|---|
| 1 Principles P1–P13 = rule set; lessons are evidence | Rulebook structure; "Lessons are evidence" section |
| 2 Completion levels 0.5–0.618 / 0.786 / end of first move; first move = owner point or closed-10m pullback ≥ 0.236 | P5 |
| 3 Keep APPROACH, add REACTION | P6 |
| 4 Only kill lines stop new trades; broken must hold = warning + alert | P10, P5.5 |
| 5 Subminute stays in the ladder, unused until labelled | P1 Degrees |
| 6 APPROACH/REACTION never wait for A18; CONFIRMED always does | P2, P6 |
| 7 C × 0.618 / 2.618 and W3 × 2.618 standard | P3 |
| 8 Order P1 → P1b → P2 → P6; no new one-off rules | Build plan (design §7); this PR = P1 |
