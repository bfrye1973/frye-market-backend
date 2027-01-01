# Engine 22 — wave-call learning log (Learner)

## 2027-01-01 (Fri, New Year's Day) — Run 30 (scheduled, 14:23 AZ)

CME holiday: ES closed all day (last bar 12/31). Nothing to grade; count unchanged (Minute W4 low 7272.00 CANDIDATE, R2 crossed → owner to recount; Minute count dead on a 10m close < 7218.50). Weekly one-pager is in Run 29 (12/31). All Run 29 items still pending owner review.

---

## 2026-12-31 (Thu) — Run 29 (scheduled, 14:23 AZ) + weekly one-pager (Friday 1/1 is a CME holiday)

**Data:** wave-read-inputs at 14:23 AZ (24 closed 10m bars 10:20 → 14:10, 15 events, no more pages). Archive 10m 11/14 → 12/31 13:50 (3 calls; ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/14, 30m from the Minute (0) 6948.75, 10m from 12/30 12:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES; no change since 12/22; image list on Render still empty). Projects tool OK. Sheet: 7 bot Wave Reads today (07:37 → 13:37), **none 12/30 13:40 → 12/31 07:37 (11th night)**; 4 new Wave-End Proposal rows (39–42). Old Wave Reader AI still off → no AI reads to grade. **Owner today:** 07:12 "complete the minute cards … looks like wave 4 should be done but not sure yet" → **Minute count now starts at (0) 6948.75**: 1 7276.75 / 2 7218.50 / 3 7499.75 / W4 down running; Minor 1 shows no boxes (#1123). 07:32–07:34 "i need the fibs for wave 1 up for minor" → Minor 1 fibs from the running W4 low, Minute W1 328 × 0.382 / 0.5 / 0.618 / 0.786 + limit = W3 length (#1125). 11:08 "Even though they get touched doesn't mean you need to delete them. Have them put them back" → after the 10:50 close 7276.25 under 7276.75 the Minute and Minor cards stay up with "LINE CROSSED — Brian decides" (#1126 HOTFIX). 12/30 16:51: Micro = A-B-C down inside Minute W4 (7499.75 / A 7441 / B 7488 / C running), Submicro a-b-c inside that C (7488 / a 7438 / b 7472 / c running) (#1122). Trader View at 14:23: E26 zone 7268–7308 **INSIDE_LOCATION** (price 7308.50 at the zone top) → log PR opened, merge held (owner rule 12/12).

**What happened since Run 28:** quiet evening 7374–7393, slow slide overnight: **10m/30m closes under 7359.00 from 01:30** (7353.75), low **7346.25** (06:05). Cash-open spike to **7377.50** (07:30), then a fast drop: 7333.25 (07:40), 7313.25 (08:30), 7293.75 (09:00), 7286.00 (10:10, zone mid 7288), **low 7272.00 (10:50 bar; closed 7276.25 — 0.50 under the Minute W1 top 7276.75)**. That low sits 4.00 above the owner zone bottom 7268, 6.75 under the Minute W4 0.786 box 7278.75, 3.75 under E18 BUY 7275.75 (swept & held). Bounce with higher lows 7277.50 / 7287.50 / 7292.25 / 7300.00 and highs 7293.25 / 7300.75 / 7302.50 / 7322.50 / **7323.00** (13:50); turn proof (10m close > 7303) met at 12:50. Last close 7308.50. Down leg 7499.75 → 7272.00 = 227.75; bounce 51.00 = 0.22 of it.

### Calls graded (since Run 28, 12/30 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 28 bear case: 7359 is only (A) of W4; (B) 7446–7469.50, then (C) 7326 / 7278.75 | Minute | CANDIDATE | **targets RIGHT, path WRONG** — no (B) bounce (high 7393.50); price fell straight through 7326.00 to 7272.00 (= 0.786 box 7278.75 zone, 6.75 past it) | W4 0.81 | OVERNIGHT break; OPEN–MIDDAY drop | (B) leg skipped (faster bear path, as Run 28's "faster bear" line said) |
| 2 | Learner Run 28 line: < 7276.75 = R2 → owner to recount | Minute | flag | **fired** 10:50 (close 7276.25, wick 7272.00); owner kept the cards (#1126 "LINE CROSSED — Brian decides") | — | MIDDAY | none — see count check |
| 3 | Learner Run 28 owner case: W4 ended 7359.00, W5 up | Minute | CANDIDATE | **WRONG** — closes under 7359 from 01:30 | — | OVERNIGHT | too early |
| 4 | Bot row 38 (12/30 13:40): Minute W4 REACTION 7359.00 at the 0.5 box | Minute (bot) | CANDIDATE | **EARLY** — 87 pts lower | depth 0.50 at call | OVERNIGHT break | too early |
| 5 | Bot row 39 (07:37): row 38 RULE BREAK, low 7346.25, next 0.618 7326 | Minute (bot) | flag | **RIGHT** flag (late: the 01:30 break was unread until 07:37); named 7346.25 as the low — it ran 74 lower | — | OVERNIGHT | extreme at the break bar |
| 6 | Bot read 07:37: "5-down 7393.50 → 7346.25 looks done (CANDIDATE)" | Submicro (bot) | CANDIDATE | **FAILED** 07:40 (7333.25) | — | OPEN | too early |
| 7 | Owner 07:12: "wave 4 should be done but not sure yet" (low then 7346.25) | Minute | OWNER (hedged) | **EARLY** — 74.25 lower | depth 0.55 at the time | OPEN | too early |
| 8 | Bot read 09:37: Minute W4 "0.5 7295.50, 0.618 7262.25 TOUCHED"; next box 7290.75 | Minute / Submicro (bot) | level | **wrong numbers** — 7295.50 / 7262.25 are ESZ6 (ESH7 = 7359.25 / 7326.00); 7262.25 was never touched in ESH7 | — | MIDDAY | one contract (L#19) |
| 9 | Bot row 40 (10:37): Submicro C APPROACH 7286.00 at zone mid 7288; "1.618 × A 7327.25 touched, next 2.618 × A 7277.25" | Submicro (bot) | CANDIDATE | **EARLY** — 7272.00 at 10:50. Box numbers are ESZ6 (= 7391 / 7341 ESH7) | real c 3.72 × a at call | MIDDAY; zone mid | too early + one contract |
| 10 | Bot rows 41–42 (11:37): Submicro / Micro C APPROACH 7272.00 at "2.618 × A 7277.25 / 7270.50" + zone bottom 7268 | Submicro / Micro (bot) | CANDIDATE | **PENDING** — low held 3.5 h, +51.00, closes > 7303, four higher lows. Came ~40 min after the low (L#17 says same bar). **The 2.618 boxes are ESZ6 numbers** (ESH7: Submicro 7341, Micro 7334); the real confluence was zone bottom 7268 + Minute 0.786 7278.75 + E18 BUY 7275.75 + R2 7276.75 | Micro C 3.68 × A · Submicro c 4.00 × a | MIDDAY; zone bottom | late (if it holds); fake box |
| 11 | Bot reader 14:05 (both lanes): C ended 7272.00, W1 up, wrong if close < 7272 | Micro / Submicro (bot) | CANDIDATE | **PENDING** | — | CLOSE | — |
| 12 | Owner 12/30 16:51: Micro b ended 7488 (not B running); Submicro a 7438 / b 7472 / c running | Micro / Submicro | OWNER COUNT | **held**: c ran to 7272.00 | — | — | none |

Totals: Learner bear targets right (path wrong), Learner R2 flag fired, Learner owner case wrong; owner hedged W4 end early; bot rows: 2 EARLY, 1 flag right, 2 open (late, wrong-contract box); 2 bot reads wrong (one early, one wrong contract).
Lesson check: L#2/#4 CANDIDATE wording ✓. **L#3 ✓ / open:** nobody rescued the R2 cross with a diagonal; the owner kept the count by choice ("Brian decides"). L#8 bear case first ✓ (bots). **L#11:** W3 (281.25) < W1 (328.00, new start 6948.75) → small W5 if the count lives. **L#16 ✓** (row 42 says a bounce is more likely a B of a bigger move). **L#17 ✗ (late):** 7272 = zone bottom + 0.786 + E18; first row ~40 min after. L#18 ✓ (bots counted 5-down themselves). **L#19 ✗ (10th run, now in the proposal rows):** the ESZ6 Submicro/Micro boxes (7327.25 / 7277.25 / 7270.50) were compared with ESH7 prices and reported as touched / as the confluence at the low; the wave-read chart still draws micro/submicro lines in ESZ6 on the ESH7 axis (micro 1.618 "7329.25" = 7393 real). L#21 ✓ (rulers per degree; wrong contract only).

### Wave-End Proposals
- Column L written: **row 38 EARLY**, **row 39 RIGHT (flag)**, **row 40 EARLY** (wrong-contract boxes noted). Rows 41–42 left blank (low holding, not resolved). — pending owner review
- Owner-labelled wave ends since Run 28: none confirmed (Brian's 07:12 "W4 should be done" was hedged and early). Candidate wave end 7272.00 — rows 41–42 named it ~40 min after the low, before Brian (open).
- Hit rate, all resolved rows (35): **RIGHT 5 / EARLY 22 / LATE 7 / WRONG 1** (+4 right flags). Submicro 4/20 · Micro 0/8 · Minute 0/4 · Minor 1/1 · Intermediate 0/1 · Subminute 0/1. By wave: C 3/18, W1 1/2, W3 1/4, W5 0/3, B 0/4, W4 0/2, A 0/1, W2 0/1.
- **Headline (called before Brian / all wave ends): 0 / 0 owner-labelled today (7272 pending with rows 41–42); 4 / 28 since 12/09.**
- Repeat 3+: too early (rows 38, 40, 07:37 read, owner 07:12) is covered by Lessons rows 19/20 (PROPOSED). Wrong-contract numbers are covered by owner Lesson #19 (a data bug, not a wave rule). **No new Lessons Learned row.** Principle proposal: weekly #1 below.

### Repeat-miss count
too early 42 → **45** (rows 38, 40, 07:37 read) · late at a Lesson #17 box + zone spot: 6 → **7** (rows 41–42, if 7272 holds) · overnight bot wave reads missing: **11th night** (the 01:30 break of 7359 unread until 07:37) · ESZ6 numbers on ESH7: **10 runs**, and now inside 3 proposal rows + 1 read · RULE BREAK extreme at the break bar: +1 (row 39) · bot note in column L: 9 rows (no new).

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute (owner, (0) 6948.75) | W3 vs W1 | **0.86** — W3 < W1 → W5 < 281.25 (R3); small W5 (L#11) | W1 328.00 (6948.75 → 7276.75); W3 281.25 |
| Minute | W4 depth (candidate low) | **0.81 of W3** — past 0.786 by 6.75; inside W1 by 4.75 wick / 0.50 close (R2) | 7499.75 → 7272.00 = 227.75 |
| Minute | alternation | W2 0.18, ~6 h, sharp · W4 0.81, 7 days, A-B-C | held (time); depth deep both ways |
| Micro (owner) | A-B-C inside W4 | B **0.80** of A · C **3.68 × A** | A 58.75 (7441), B 7488, C 216.00 (→ 7272) |
| Submicro (owner) | a-b-c inside Micro C | b **0.68** of a · c **4.00 × a** | a 50.00 (7438), b 7472, c 200.00 (→ 7272) |
| Minor (bear case) | 2 depth so far | **0.41** of 6948.75 → 7499.75 (551.00) | 0.382 = 7289.25 |
| Bounce | from 7272 | 51.00 = 0.22 of W4 | high 7323.00 |
| Note | ES C legs vs A | 2.20 · 3.68 · 4.00 this week | the textbook 1.0–1.618 band did not hold again |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** two big 4h down bars from 7377.50 to 7272, the low on the Minute W4 0.786 box and the old 12/17 high 7276.75 (Minute (1) top, now tested from above), then a small up bar. The 4h still shows the double top 7502 / 7499.75 with lower highs (7488, 7472, 7393.50, 7377.50). The rise from 6948.75 is now more than 0.786 retraced in its W3–W4 part.
- **Rules:** **R2 crossed** — Minute W4 wick 7272.00 is 4.75 inside W1 territory (top 7276.75) and the 10:50 bar closed 7276.25 under it. A normal impulse W4 may not do that; a diagonal needs owner confirm (L#3). Brian kept the cards on purpose ("Brian decides", #1126). **Learner: owner to recount.** Not relabelled here.
- **BEAR CASE first:** **Minor 1 ended at 7499.75** (5 waves from 6948.75; bot row 29 called that top as Minor W1 on 12/24) and **Minor 2 is down**. Low 7272 = 0.41 of Minor 1. **Lesson #16:** the Micro A-B-C down (7499.75 / 7441 / 7488 / 7272, C 3.68 × A) has completed, but Minor 2 at 0.41 and 7 days is not proven finished → call it **(A)**; **(B)** up into 0.618–0.786 of (A) = **7412.75–7451.00**; then **(C)** toward the Minor 2 0.5 **7224.25** / 0.618 **7159.25** ((C) = (A) from a 7412.75 (B) ≈ 7185). Bear for the owner count: a 10m close < 7272.00 (new low), then **< 7218.50 (Minute 2 low) = Minute 1-2-3 count dead**.
- **Owner / bot case:** Minute W4 ended at **7272.00** (0.81 deep, at zone bottom + 0.786 + E18, closes back above 7303, four higher lows). Minute W5 up, small (L#11): must stay < 281.25 from the W4 end → cap **7553.25** (R3); Minor 1 fibs from 7272 (owner formula, W1 328): 0.382 **7397.25** / 0.5 **7436.00** / 0.618 **7474.75** / 0.786 **7529.75** / limit 7553.25. First proof: 10m close > 7323.00, then 5 waves up and > 7377.50 (open spike high).
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7323.00 bounce extending · > 7377.50 W5 view gains · > 7412.75 in the bear (B) zone · < 7272.00 W4 / Micro C not done · **< 7218.50 Minute count dead** · R2 already crossed → owner to recount.

### Weekly one-pager (12/28 → 12/31)
- **Calls graded:** 52 (Runs 26–29: 13 / 11 / 16 / 12; per-run totals in each entry). Best: the Learner's bear case named the Minute top 7499.75 ~22 h before Brian; bot row 33 called the 7472 top before the 113-pt drop; R2 / RULE BREAK flags right every time. Worst: every Micro / Minute end call on the drop from 7499.75 was early (Minute 0 of 4 rows right, Micro 0 of 2 this week).
- **Wave-end proposal score:** called before Brian **2 of 5** owner wave ends this week (7499.75 by row 29 — wrong degree; 7472 by row 33). No row: A 7441, Submicro a 7438 (row 32 named it as Micro W4 — WRONG). Late: none. 7272 open. Rows graded this week: **right 2 / early 6 / late 0 / wrong 1** (+2 right flags). Since 12/09: **4 / 28**.
- **Top repeat mistake:** calling the end of the Minute W4 drop too early, at every box on the way down. Example: 7438 (Micro W4, row 32) → 7409.25 (row 35) → 7402.50 (row 36) → 7359.00 (row 38, owner card) → 7346.25 (07:37 read, owner 07:12) → 7286.00 (row 40); the low came at 7272.00, at the zone bottom + 0.786 + R2 line. Same family as last week's Micro B leg (0 of 7).
- **Ratio changes:** Minute W4 0.81 (deeper than any ES W4 measured so far; prior 0.35, 0.23, 0.14); ES C legs 2.20 / 3.68 / 4.00 × A; Minute W3 < W1 again (0.79–0.86).
- **Proposed rules (yes / no) — all pending owner review:**
  1. **One contract in every proposal row and read.** Every box in a row or read is printed in the live contract (ESH7), with the stored number in brackets, and a confluence or "TOUCHED" check uses only live-contract numbers. Evidence: rows 40–42 and the 09:37 read used ESZ6 boxes (7327.25 / 7277.25 / 7270.50 / 7262.25) against ESH7 prices and reported confluence and touches that did not exist; the wave-read chart has drawn ESZ6 lines on ESH7 for 10 runs (Lesson #19). — pending owner review
  2. **R2 alarm line on every live wave-4 card** (carried from 12/28–29): a 10m close inside wave 1's territory says "R2 crossed — count broken unless Brian confirms a diagonal", separate from the card's own lines. Evidence: today's 10:50 close 7276.25 first cleared the cards, then came back as "LINE CROSSED" without naming the rule; 12/29 Micro R2 7434.50 broke the same way. — pending owner review
  3. **Run the wave-end proposer every 10m bar, day and night** (carried; 11 nights). Evidence this week: the 12/31 01:30 break of 7359 and the 7346.25 low were unread until 07:37; the 7472 top was read only at 07:37 on 12/30. — pending owner review

### Flags
1. **R2 crossed on Minute W4** (10:50 close 7276.25 < 7276.75, wick 7272.00). Cards kept by owner order (#1126). Learner: owner to recount. — pending owner review
2. **Wrong-contract boxes in proposal rows 40–42 and the 09:37 read** (Lesson #19). The real confluence at 7272 was zone bottom 7268 + Minute 0.786 7278.75 + E18 BUY 7275.75 + R2 7276.75. — pending owner review
3. Wave-read chart still draws ESZ6 micro/submicro lines on ESH7 (10th run). — pending owner review
4. No bot Wave Reads 12/30 13:40 → 12/31 07:37 (11th night). — pending owner review
5. Sheet History tabs have no rows for the 12/30 and 12/31 owner counts (Minute 3 / W4, Minute start 6948.75, Micro A-B-C, Submicro a-b-c). — pending owner review
6. Old Wave Reader AI still off; owner image list on Render still empty. — pending owner review
7. Log PR merge held: price inside E26 zone 7268–7308 at 14:23 (owner rule 12/12). — pending owner review

### Waiting for Brian
1. **Minute W4 vs R2:** W4 went 4.75 inside W1 (close 0.50 inside). Keep Minute W4 ended at 7272 (W5 up, cap 7553.25), or bear case: Minor 1 ended 7499.75 and Minor 2 is down ((A) done 7272, (B) 7412.75–7451, (C) 7224 / 7159)? — pending owner review
2. Weekly proposals 1–3 above: yes or no. — pending owner review
3. Carried: Micro card degree (now under Minute W4 ✓ — closed); Intermediate W1/W2 contracts (R1 note); weekly proposals of 12/24 (B past 1.382 × A is not a flat B; no wave 2 live until 0.236); Lessons rows 19, 20; bot notes out of column L; rows 12, 16, 17, 18; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---


## 2026-12-30 (Wed) — Run 28 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs at 14:23 AZ (24 closed 10m bars 10:20 → 14:10, 13 events, no more pages). Archive 10m 11/14 → 12/30 13:50 (3 calls; ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/14, 30m from the Minute (0) 6922.25, 10m from 12/29 06:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES; no change since 12/22). Projects tool OK. Sheet: 7 bot Wave Reads today (07:37 → 13:40), **none 12/29 13:38 → 12/30 07:37 (10th night)**; 6 new Wave-End Proposal rows (33–38). Old Wave Reader AI still off (saved route: "Wave Reader is off") → no AI reads to grade. **New owner counts today:** 09:28 "rebuild the wave c down" — Submicro A-B-C DOWN back on the card (7499.75 / A 7441.00 / B 7488.00, C running; #1110), inside a bot Micro A-B-C (A up 7344.25 → 7499.75, B down). **12:49 "Yes. Now mark off minute ends at 7,500"** — **Minute 1-2-3 UP done: (0) 6922.25 → (1) 7276.75 → (2) 7218.50 → (3) 7499.75; Minute W4 DOWN running**; boxes 0.236 7433.50 / 0.382 7392.25 / 0.5 7359.25 / 0.618 7326.00 / 0.786 7278.75; R2 floor 7276.75; card breaks on a 10m close > 7499.75 (#1114, live 13:10). **13:01 Intermediate W3 UP** (Brian's numbers: W1 6895 → 7440, W2 6923; boxes 7616.25 / 7804.75 / 8013.00 / 8349.75). Trader View 14:25: verdict NO TRADE — WAITING, but the location section shows **GO — Engines 3, 4 & 6 working** (price 2.75 under zone 7390–7428, in its buffer) → log PR opened, **merge held** (owner rule 12/12).

**What happened since Run 27:** quiet overnight 7446.50–7471; **top 7472.00** (05:50, = Submicro 1.272 box 7473.25, under zone 7470 top band). Slide from the open: 7448.25 (07:30), 7460.50 (07:40), 7446.75 (08:00), **10m close 7443.00 (08:20) under the Submicro kill 7446.50**, then **08:30 close 7431.25 — under 7438.00 and the Micro W1 top 7434.50 (R2)**. Fast drop: 7409.25 (09:20; Brian's C target 7408.25, zone mid 7409), 7402.50 (10:00), 7386.00 (10:50), 7383.25 (11:10), 7376.00 (12:00), **low 7359.00** (12:40 bar) = **Minute W4 0.5 box 7359.25** (0.25 away), inside zone 7335.25–7373.25. Bounce: 7375.75 (12:50), higher low 7362.25 (13:00), 10m closes 7376 / 7381 above the zone top 7373.25, **7397.50** (13:50, swept E18 SELL 7395.50), last close 7386.75. Down leg from 7499.75 = 140.75; from 7472.00 = 113.00.

### Calls graded (since Run 27, 12/29 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 27 bear case: Minute W3 (or Micro W3) ended 7499.75; the A-B-C down is only (A); (B) 7476.25–7486.50; (C) ~7415–7425 through 7434.50 → owner to recount | Minute | CANDIDATE | **RIGHT in degree and direction, ~22 h before Brian** (12:49: Minute 3 done 7499.75). (B) stopped at 7472.00 (4.25 short of the zone); (C) ran to 7359.00, 56 pts past the target | (B) 0.55 of (A); W4 0.50 | OVERNIGHT (B); OPEN–MIDDAY drop | (C) target too shallow |
| 2 | Learner Run 27 owner case: C ended 7438, Micro W5 up next (> 7488) | Micro | CANDIDATE | **WRONG** — 08:30 close 7431.25 under 7438 and R2 7434.50 | — | OPEN | one wave behind |
| 3 | Learner Run 27 flag 2: Brian's C target 7408.25 sits under Micro R2 7434.50 | Micro | flag | **RIGHT** — C reached 7409.25 after breaking R2; the Micro W3/W4 count was dropped (bot Micro B, then owner Minute W4) | — | — | none |
| 4 | Owner 12/29 09:34: Submicro C target 7408.25 | Submicro | OWNER COUNT | **level RIGHT** (7409.25, 1.00 away, 09:20; bounce only to 7411.25), **not the end** — C ran on to 7359.00 | C 2.20 × A | OPEN; zone mid 7409 | C past its target |
| 5 | Bot row 32 (12/29 12:41): Micro W4 APPROACH 7438.00 at 0.382 | Micro (bot) | CANDIDATE | **WRONG** — bounce to 7472, then R2 broken 08:30; low 7359 | — | MIDDAY | rule break (R2) |
| 6 | Bot row 33 (07:37): Submicro W3 top 7472.00 REACTION (with CONFLICT note) | Submicro (bot) | CANDIDATE | **RIGHT** — top held; call came before the 113-pt drop. Label W3 wrong (end of the bounce inside Brian's C) | W3 1.21 × W1 at call | OVERNIGHT top; zone top band | none (label) |
| 7 | Bot row 34 (08:39): Submicro RULE BREAK, kill 7446.50 | Submicro (bot) | flag | **RIGHT** flag; named wick 7442.75 not an extreme (Lessons row 18 pattern) | — | OPEN | extreme at the break bar |
| 8 | Bot row 35 + 09:40 read: 5-down W5 end 7409.25 (= W1 7409.00, Brian 7408.25, zone mid 7409) | Submicro (bot) | CANDIDATE | **EARLY** — 49.75 lower | — | MIDDAY | too early |
| 9 | Bot row 36 (10:37): Micro B end 7402.50 at the 0.618 box 7403.75 | Micro (bot) | CANDIDATE | **EARLY** — 43.50 lower (B 0.906 of A) | B 0.625 at call | MIDDAY; inside zone 7390–7428 | too early |
| 10 | Bot row 37 (11:40): Submicro C RULE BREAK, C 1.78 × A past the 1.618 cap | Submicro (bot) | flag | flag **RIGHT** (C went to 2.20 × A); column L holds a bot note → not graded there | — | MIDDAY | — |
| 11 | Bot row 29 (12/24): Minor W1 APPROACH 7499.00 | Minor (bot) | CANDIDATE | **RIGHT extreme** (top held 6 days, drop 140.75); **wrong degree** — Brian: Minute (3), Minor 1 still running | — | zone top | wrong degree |
| 12 | Bot reads 07:37 (Submicro W3 running) / 08:39 (Micro W5 from 7438, AT_RISK) | Submicro / Micro (bot) | CANDIDATE | **FAILED** 08:20 / 08:30 | — | OPEN | one wave behind |
| 13 | Bot read 12:42: Micro B running, hard limit 7344.25 | Micro (bot) | level | **held** (low 7359, 14.75 above) | B 0.906 | MIDDAY | none |
| 14 | Bot row 38 (13:40): Minute W4 REACTION 7359.00 at the 0.5 box 7359.25 | Minute (bot) | CANDIDATE | **PENDING** — +38.50, higher low 7362.25; must hold 7359. Came **60 min after the low**, after most of the first move away (Lesson #17 says same bar) | depth 0.50 | MIDDAY; box + zone 7335.25–7373.25 | late (if it holds) |
| 15 | Owner 12:49: Minute (3) done 7499.75, W4 down | Minute | OWNER COUNT | **holding**; W4 low so far 7359.00 at the 0.5 box | W3 0.79 × W1 | — | flag (R3 / L#11) |
| 16 | Owner 13:01: Intermediate W1 6895 → 7440, W2 6923, W3 up | Intermediate | OWNER COUNT | mixed contracts: 6895 is ESZ6, 6923 ESH7; in March prices W1 started 6964.25 → **W2 6923 is under it (R1)** | — | — | rule break (one contract, L#19) |

Totals: Learner bear case right (before Brian), Learner owner case wrong, 1 Learner flag right; bot rows: 2 RIGHT (one wrong degree), 2 EARLY, 1 WRONG, 2 flags right, 1 open-late; 2 bot reads failed.
Lesson check: L#2/#4 CANDIDATE wording ✓. **L#8 / #1 ✓ late:** the higher degree (Minute 3 top) was in the Learner bear case 12/28–12/29; the bots kept the move inside Minute W3 (Micro W4, then Micro A-B-C) until Brian ruled. **L#11** applies now: Minute W3 (281.25) < W1 (354.50) → small W5. **L#16 ✓** (row 38 lists next boxes if 7359 fails). **L#17 ✗ (late):** 7359 = 0.5 box (0.25) inside an owner zone; first row 60 min later. L#18 ✓ (bots counted 5-down themselves). **L#19 ✗ (9th run):** the wave-read chart draws "micro 1 7450.75 / 0.786 7417.50 / 0.618 7391.25" — ESZ6 numbers; in ESH7 they are **7514.50 / 7481.25 / 7455.00** (Micro C from 7359); the 0.618 line sits at today's price and looks like a box that is not there. The Trader View AI uses the right 7455. Intermediate card mixes contracts (row 16). L#21 ✓.

### Wave-End Proposals
- Column L written: **row 29 RIGHT** (wrong degree noted), **row 32 WRONG**, **row 33 RIGHT**, **row 34 RIGHT (flag)**, **row 35 EARLY**, **row 36 EARLY**. Row 37 holds a bot note in column L (not graded there; flag right). Row 38 left blank (open). — pending owner review
- Owner-labelled wave ends since Run 27: **Minute (3) 7499.75** (12:49) — row 29 named it 12/24, 6 days before Brian (degree wrong). Candidate: Minute W4 low 7359.00 — row 38 (open, 60 min late). 7472.00 top: row 33 (not labelled by Brian).
- Hit rate, all resolved rows (33): **RIGHT 5 / EARLY 20 / LATE 7 / WRONG 1** (+3 right flags). Submicro 4/19 · Micro 0/8 · Minute 0/3 · Minor 1/1 · Intermediate 0/1 · Subminute 0/1. By wave: C 3/17, W1 1/2, W3 1/4, W5 0/3, B 0/4, W4 0/1, A 0/1, W2 0/1.
- **Headline (called before Brian / all wave ends): 1 / 1 today; 4 / 28 since 12/09.**
- Repeat 3+: too early (rows 35, 36) is covered by Lessons rows 19/20 (PROPOSED). Late at a box + zone spot is covered by owner Lesson #17 (root cause: reads run hourly at :37/:40). **No new Lessons Learned row, no new principle.**

### Repeat-miss count
too early 40 → **42** (rows 35, 36) · late at a Lesson #17 box + zone spot: 5 → **6** (row 38) · overnight bot wave reads missing: **10th night** (the 7472 top unread until 07:37) · ESZ6 numbers on the ESH7 wave-read chart: **9 runs** · bot note in column L: **9 rows** (row 37) · RULE BREAK extreme at the break bar: +1 (row 34) · owner wave end with no row: 0 today.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute (owner 12/30) | W3 vs W1 | **0.79** — W3 shorter than W1 → W5 must be < 281.25 (R3); small W5 (L#11) | W1 354.50 (6922.25 → 7276.75); W3 281.25 (7218.50 → 7499.75) |
| Minute | W4 depth (candidate low) | **0.500 of W3** (box 7359.25, 0.25 away) | 7499.75 → 7359.00 = 140.75 |
| Minute | alternation | W2 0.16, ~6 h, sharp · W4 0.50, 6 days, A-B-C | held (time and depth) |
| Minute W4 as A-B-C | B / C | B **0.80** of A · C **2.20 × A** | A 58.75 (7441), B 7488, C 129.00 (→ 7359) |
| Micro (bot) | B vs A | **0.906** | A 155.50 (7344.25 → 7499.75); B 140.75 |
| Submicro | C vs owner target | target 7408.25 hit within 1.00, then +49.25 | ES C past its first target again |
| Bounce | from 7359 | 38.50 = 0.27 of W4 | high 7397.50 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** a double top at P4 B 7502 / 7499.75, then the first big 4h down bar (7472 → 7359) and a hammer-type close back to 7386. The low sits on the Minute 0.5 box and the (0)-(3) 0.236 (7363.45). The rise from 6922.25 is intact; R2 floor 7276.75 is 82 pts below.
- **Rules:** owner Minute 1-2-3 passes R1–R3 so far (W2 above (0); W4 above W1 top). **R3 limit:** W3 < W1, so W5 must stay under 281.25 from the W4 end (from 7359: under **7640.25**). No kill fired → no recount for Minute. **Intermediate:** W2 6923 under the March W1 start 6964.25 = R1 break in one contract → **owner to recount** (or give both prices in one contract). **Micro card:** bot "Micro C UP" still has Minute W3 as its parent — two degrees for one move.
- **BEAR CASE first:** Minute W4 is not finished. Alternation favours a long sideways W4 (W2 was quick and shallow), so the A-B-C down to 7359 is only **(A)** of W4 (Lesson #16 on the degree above). **(B)** up into 0.618–0.786 of (A) = **7446.00–7469.50**; then **(C)** down to ~7359 retest / **0.618 7326.00** / zone bottom 7335.25; deepest 0.786 **7278.75**. Faster bear: a 10m close < 7359.00 now → 7326 / 7278.75. **A 10m close < 7276.75 = Minute W4 inside W1 (R2) → owner to recount** (then Minor 1 likely ended at 7499.75, as row 29 said).
- **Owner / bot case:** Minute W4 ended at **7359.00** (0.5 box, C = 2.20 × A, closes back above the zone top 7373.25, higher low 7362.25). Then Minute W5 up, small (L#11): a new high over 7499.75 is enough; 0.618 × W3 ≈ **7533**; cap **7640.25** (R3). First proof: 10m close > 7397.50 (bot "W1 not done" line), then 5 waves up and > 7472.00.
- **Lesson #16:** the Submicro A-B-C down (7499.75 / 7441 / 7488 / 7359) has completed. The degree above (Minute W4) is **not proven finished**: depth is normal (0.50) but time and alternation say it may run sideways → call it (A) under the bear case, (B) zone 7446.00–7469.50, (C) targets 7359 / 7326.00 / 7278.75.
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7397.50 bounce extending · > 7446.00 in the (B) zone · > 7472.00 W5 view gains · > 7499.75 Minute card BROKEN → owner to recount · < 7359.00 W4 not done · < 7326.00 deep W4 · **< 7276.75 R2 → owner to recount**.

### Flags
1. **Micro card vs Minute:** the live bot Micro count (A up to 7499.75, B down, C up next) sits inside Minute W3, but Brian closed Minute W3 at 7499.75. Micro should now be a part of Minute W4 (or W5). — pending owner review
2. **Intermediate card mixes contracts:** 6895 (ESZ6) and 6923 (ESH7); in March prices W2 is 41.25 under the W1 start (R1). Brian was told before he decided; the card carries a note. Learner: owner to recount. — pending owner review
3. Wave-read chart still prints ESZ6 numbers on ESH7 (Lesson #19, 9th run): "micro 0.618 7391.25" = 7455.00 real. — pending owner review
4. No bot Wave Reads 12/29 13:38 → 12/30 07:37 (10th night); the 7472 top was read only at 07:37. — pending owner review
5. Bot row 38 came 60 min after the 7359 low at a box + zone spot (Lesson #17); no read ran between 12:42 and 13:40. — pending owner review
6. Old Wave Reader AI is still off; nothing replaces its saved reads for grading. — pending owner review
7. Log PR merge held: Trader View location showed GO at 14:25 (price in the zone buffer, owner rule 12/12). — pending owner review

### Waiting for Brian
1. **Minute W4:** is 7359.00 (the 0.5 box) the W4 end, or only (A) of a longer sideways W4 ((B) 7446–7469.50, then (C) toward 7326)? — pending owner review
2. **Micro card:** move the bot Micro count under Minute W4 (it still says Micro C up inside Minute W3)? — pending owner review
3. **Intermediate:** keep W1 6895 / W2 6923 with the R1 note, or give all three points in March prices? — pending owner review
4. Carried: weekly proposals 1–3 (B past 1.382 × A is not a flat B; no wave 2 live until 0.236; proposer every 10m bar day and night — 10 nights now); Lessons rows 19, 20; R2 alarm line idea; bot notes out of column L; rows 12, 16, 17, 18; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---


## 2026-12-29 (Tue) — Run 27 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs at 14:23 AZ (24 closed 10m bars 10:20 → 14:10, 9 events, no more pages). Archive 10m 11/14 → 12/29 13:50 (2 calls; ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/17, 30m from the Minute (0) 6922.25, 10m from 12/27 16:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES; no change since 12/22). Projects tool OK. Sheet: 7 bot Wave Reads today (07:38 → 13:38), **none 12/28 13:40 → 12/29 07:38 (9th night)**; 1 new Wave-End Proposal row (32). **New owner count (12/29 09:16 / 09:34):** "we need this abc down in submicro now" — **Submicro A-B-C DOWN: start 7499.75, A 7441.00, B 7488.00 (12/29 00:20), C running**; C boxes 0.618 7451.75 / 0.786 7441.75 / 1.0 7429.25 / 1.272 7413.25 / 1.382 7406.75 / 1.618 7393.00; Brian's own C target 7408.25; wrong if a 10m close > 7488.00; C proven on a 10m close < 7441.00. Brian 09:38: Micro card not changed (W3 UP). **#1101 (merged 11:00 AZ) put the new bot cards live** with **Micro W4 DOWN as a bot count** (not Brian's words); #1099 / #1100 closed. **Old Wave Reader AI switched off** (ENGINE22_WAVE_READER_ENABLED off): the saved-reads route returns nothing, so no AI grading today. Trader View 14:25: **NO TRADE — WAITING** (E26 zone UNAVAILABLE, not at a zone) → log PR merged.

**What happened since Run 26:** quiet overnight 7467–7488; **B high 7488.00** (00:20, 11.75 under 7499.75 — second lower high). Slide: 7467.25 (04:10–05:00), 7481.25 (06:50), 7467.75 (07:20), 7459.00 (08:20), 7455.00 (09:00), 7462.50 (09:40), 7449.50 (10:10), first 10m close under 7448.75 at 11:20 (7447), **low 7438.00** (11:40 bar; = A end 7441 − 3.00, Micro 0.382 7440.35, C 0.786 7441.75, E18 BUY 7440 swept & held). Lowest close **7441.25** (11:40) — 0.25 above the C-proof line. Bounce to **7459.00** (13:30), higher low 7441.25 (12:20), last close 7452. No 10m close below 7441.00 or 7434.50, none above 7488.

### Calls graded (since Run 26, 12/28 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 26 bear case: Micro W3 topped 7499.75; W4 A 7441, B 7485.50, C down next to ~7449.25; must stay above R2 7434.50 | Micro | CANDIDATE | **RIGHT in shape, ~19 h before Brian** — B ran to 7488 (+2.50), C came to 7438 (0.85 × A); R2 held by 3.50. Brian took the same A-B-C at 09:34 (Submicro), bot card made it Micro W4 | C 0.85 × A | OVERNIGHT B; MIDDAY C; E18 BUY 7440 | C target 7449.25 short by 11.25 |
| 2 | Learner Run 26 owner case: Submicro W5 running to 7495.50–7537; dip zone 7458 / 7450.50, must hold 7448.75 | Submicro | CANDIDATE | **WRONG** — no new high (7488), close < 7448.75 at 11:20; owner dropped Submicro W3 for the A-B-C | — | — | one wave behind (B read as W5) |
| 3 | Learner Run 26 Lesson #16: the a-b-c up from 7441 is only B, C down next | Submicro | CANDIDATE | **RIGHT** | B a-b-c c 1.32 × a | — | none |
| 4 | Bot row 31 (12/28 12:40): Submicro c top APPROACH 7483.75 at 1.272 box 7486.50 | Submicro (bot) | CANDIDATE | **EARLY** — top 7488.00, 4.25 past the extreme (box was 1.50 away); then −50 | c 1.32 × a final | MIDDAY → OVERNIGHT | too early (right box, extreme moved) |
| 5 | Bot read 08:38: Submicro W4 a-b-c down, (c) 7459.00 = 1.07 × a | Submicro (bot) | CANDIDATE | **FAILED** — new lows 7455 / 7449.50 / 7438 | — | OPEN | too early |
| 6 | Bot reads 09:37 / 10:37: next box 7436–7442 | Submicro (bot) | level | **RIGHT** — low 7438.00 inside it | — | MIDDAY | none |
| 7 | Bot read 11:39: C 1.0 × A 7429.25 sits under the Micro hard limit 7434.50; Intermediate 0.5 touch = frame mismatch | Submicro / Micro (bot) | flag | **RIGHT** (both) | — | — | none |
| 8 | Bot row 32 (12:41): Micro W4 APPROACH 7438.00 at 0.382 7440.25 | Micro (bot) | CANDIDATE | **PENDING** — +21.00 to 7459, higher low 7441.25, 2 h 40 m; not resolved (column L blank) | depth 0.397 | MIDDAY; E18 BUY 7440 | open |
| 9 | Owner 09:34: Submicro A-B-C down, C running, target 7408.25 | Submicro | OWNER COUNT | **PENDING** — C low 7438.00 (0.85 × A), **C not proven** (lowest close 7441.25); 7408.25 is under R2 7434.50 | C 0.85 × A | — | flag 2 |
| 10 | Bot row 29 (12/24): Minor W1 APPROACH 7499.00 | Minor (bot) | CANDIDATE | **PENDING** — 7499.75 still the high; owner says Minor 1 running | — | — | open |
| 11 | Bot read 13:38: 7438 is only C's wave 3, 5th leg pending | Submicro (bot) | CANDIDATE | **PENDING** | — | — | open |

Totals: Learner bear case right (before Brian), Learner owner case wrong, 1 bot row EARLY, 1 bot read failed, 2 bot level/flag reads right, 4 open.
Lesson check: L#2/#4 CANDIDATE wording ✓. L#8 bear case first ✓ (bots). **L#16 ✓** — bots and the owner card all say the degree above is unfinished after C. **L#17: not testable** (E26 zone UNAVAILABLE all day); the low matched E18 BUY 7440 + box cluster. L#18 ✓. **L#19 ✗ (8th run):** the wave-read chart draws "intermediate 0.5 7445.50 watch" (ESZ6; ESH7 = 7509.25) right at today's low; the feed's FIB_LEVEL_TOUCHED events print card numbers in ESZ6 (7388 / 7376.50 / 7378 = 7451.75 / 7440.25 / 7441.75). The Micro 7496.50 line from Run 26 is gone. L#21 ✓ (C ruler = Submicro A 58.75).

### Wave-End Proposals
- Column L written: **row 31 EARLY**. Rows 29 and 32 left blank (not resolved). Rows 17–24 still hold the bot note in column L. — pending owner review
- Owner-labelled wave ends since Run 26: **A 7441.00** (no row) and **B 7488.00** (row 31 named the 7486.50 box before Brian, extreme 4.25 short → EARLY). C low so far 7438.00 has row 32 (open).
- Hit rate, all resolved rows (28): **RIGHT 3 / EARLY 18 / LATE 7 / WRONG 0** (+1 right flag). Submicro 3/17 · Micro 0/6 · Minute 0/3 · Intermediate 0/1 · Subminute 0/1 · Minor 0 resolved (1 open). By wave: C 3/17, A 0/1, B 0/3, W1 0/1 (+1 open), W2 0/1, W3 0/3, W5 0/2, W4 0 (+1 open).
- **Headline (called before Brian / all wave ends): 0 / 2 today; 3 / 27 since 12/09.** (The Learner's Run 26 bear case called the A-B-C before Brian, but the Learner is not the proposer.)
- Repeat 3+: too early (row 31, 08:38 read) is covered by Lessons rows 19/20 (PROPOSED) — **no new Lessons Learned row, no new principle.** Watch (1 case): right box named, row graded EARLY because the extreme moved 4.25 to the box.

### Repeat-miss count
too early 38 → **40** (row 31, 08:38 read) · overnight bot wave reads missing: **9th night** (the 7488 B top unread) · ESZ6 numbers on the ESH7 wave-read chart / feed events: **8 runs** · bot note in column L: 8 rows · owner wave end with no proposal row: +1 (A 7441) · call voided on a wick: 1 (no new case).

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Submicro (owner 12/29) | B vs A | **0.80** | A 7499.75 → 7441.00 = 58.75; B 7488.00 = 47.00 |
| Submicro | C so far vs A | **0.85** (beyond A's end by 3.00) — zigzag shape | 7488.00 → 7438.00 = 50.00 |
| Submicro | C inner 1 / 3 / 5 (one reading) | 20.75 / 26.25 / 24.50; 2 = 0.69, 4 = 0.29 | 7467.25 / 7481.25 / 7455.00 / 7462.50 / 7438.00 |
| Submicro | B inner a-b-c | b 0.74 · c **1.32 × a** | 7441 / 7470.75 / 7448.75 / 7488.00 |
| Micro (bot W4) | depth so far | **0.397 of W3** (0.382 box 7440.35) | 7499.75 → 7438.00 = 61.75 of 155.50 |
| Micro | alternation (if W4) | W2 sharp 0.42 / W4 sideways 5 days 0.40 | held |
| Minute | pullback so far | 0.107 of 6922.25 → 7499.75 | 61.75 / 577.50 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** a double top at P4 B 7502 / 7499.75, then a slow, overlapping drift down with lower highs (7499.75 → 7488) and today's first 4h lower low (7438 under 7441). Price sits right on 7434.50 (the 12/21 high, Micro W1 top), old resistance now support. The rise from 6922.25 is still steep; the pullback is small (0.107).
- **Rules:** owner Micro W3 UP and the bot Micro W4 both pass R1–R3 so far (low 7438 above R2 7434.50 by 3.50). No kill fired → **no recount.** Flag: Brian's C target 7408.25 and the C boxes 1.0 and lower are under 7434.50 — if C reaches them, the Micro count breaks (R2).
- **BEAR CASE first:** the A-B-C down (7499.75 / 7441 / 7488 / 7438) is only **(A)** of a bigger correction (Lesson #16 on the degree above: Micro W3 or Minute W3 ended at 7499.75, at the P4 B double top). Then **(B)** up into 0.618–0.786 of 61.75 = **7476.25–7486.50**, then **(C)** down ≈ (A) → ~7415–7425 = through R2 7434.50 → owner to recount. Faster bear: a 10m close < 7441.00 (C proven) then < **7434.50** now → Micro count broken → owner to recount; Brian's 7408.25 lies there. Minute W4 floor (R2) = Minute W1 top 7276.75.
- **Owner / bot case:** C ended (or nearly) at 7438.00 = 0.85 × A, 5 small waves down, at the Micro 0.382 (Micro W4 done if the bot card is right). Then Micro W5 up: needs > 7488 (C wrong line) then > 7499.75. Because Micro W3 (155.50) < W1 (216), **W5 must be shorter than 155.50 → cap 7593.50 (R3)**; normal 0.618 × W3 ≈ **7534**, 0.618 × W1 ≈ **7571.50**; Minute W3 1.0 box 7573.
- **Lesson #16:** a Submicro a-b-c down has just completed (or needs one more low). The degree above is **not finished** under any count: owner Micro W3 needs a new high; bot Micro W4 → W5 up next; bear → this is (A), (B) zone 7476.25–7486.50, (C) targets ~7415–7425.
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7459.00 bounce extending · > 7488.00 C wrong (owner card) · > 7499.75 W5 / W3 new high · < 7441.00 C proven, lower · **< 7434.50 = R2, owner to recount** · < 7344.25 Micro wrong · < 7218.50 Minute wrong.

### Flags
1. **Two degrees for one move:** Brian's card says Submicro A-B-C with Micro W3 UP unchanged (09:38); the live bot cards (#1101) say Micro W4 DOWN (bot count). The Learner grades against both until Brian picks. — pending owner review
2. **Brian's C target 7408.25 is under the Micro W1 top 7434.50.** Reaching it breaks his own Micro count (R2). — pending owner review
3. Old Wave Reader AI is off; nothing replaces its saved reads for grading (no AI reads graded today). — pending owner review
4. Wave-read chart and feed events still show ESZ6 numbers on ESH7 (Lesson #19, 8th run): "intermediate 0.5 7445.50" sits at today's low. — pending owner review
5. No bot Wave Reads 12/28 13:40 → 12/29 07:38 (9th night); the 7488 B top was never read live. — pending owner review
6. Sheet History tabs have no row for the 12/29 owner A-B-C. — pending owner review

### Waiting for Brian
1. **Degree:** is today's A-B-C Submicro inside Micro W3 (your 09:38 card), or Micro W4 (bot card)? And keep the C target 7408.25 knowing it breaks the Micro count at 7434.50? — pending owner review
2. **Add the R2 line 7434.50** to the Micro card as a "count broken → recount" alarm (carried; today's low was 3.50 above it). Yes or no. — pending owner review
3. Carried: weekly proposals 1–3 (B past 1.382 × A is not a flat B; no wave 2 live until 0.236; proposer every 10m bar day and night — 9 nights now); Lessons rows 19, 20; bot notes out of column L; rows 12, 16, 17, 18; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---


## 2026-12-28 (Mon) — Run 26 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs at 14:23 AZ (bars trimmed to the last 12 closed 10m bars 12:20 → 14:10; 9 events, 3 per page). Archive 10m 11/17 → 12/28 13:50 (2 calls, 31-day limit; ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/17, 30m from the Minute (0) 6922.25, 10m from 12/27 16:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: 7 bot Wave Reads today (07:37 → 13:40), **none 12/24 10:40 → 12/28 07:37** (holiday + weekend + Sunday night); 2 new Wave-End Proposal rows (30, 31). **New owner count (12/27, PR #1089, live 12/27 12:00 AZ):** Minute W3 UP (W1 6922.25 → 7276.75, W2 7218.50) · Micro W3 UP (W1 7218.50 → 7434.50, W2 7344.25) · Submicro W3 UP (W1 7344.25 → 7398.75, W2 7353.75 — the Manager's pick, not Brian's labels). It replaces Minute (ii) DOWN / Micro B UP / Submicro C UP and ends the 7510 line. Wave Reader AI: 18 reads 12/27 evening (4 EMERGENCY 21:45 → 23:01 AZ, cause = data failure RESPONSE_TOO_LARGE, not a broken count), 55 reads today (**11 FAILED, HTTP 400, 07:31 → 08:51 AZ — the whole cash-open low and spike**), 1 REACTION (11:20). Trader View at 14:27: **GO — Engines 3, 4 & 6 working** (7483.50 inside E26 zone 7470–7510) → log PR opened, merge held (owner rule 12/12).

**What happened since Run 24 (12/24):** holiday close 7490.25. Sunday open bar wicked **7498.00** (12/27 16:00, 1.75 under 7499.75 — lower high), then a slow, overlapping slide: 7463.25 (18:20), 7459 (22:30), **7443.50** (00:50), drift 7444–7464 overnight, cash-open spike to 7467.50 and drop to **7441.00** (07:40 bar; closed 7450). Then up: **7470.75** (08:10 = zone bottom), dip **7448.75** (09:00), three tests of 7470 (09:50–10:20), first 10m close above 7470.75 at 11:20 (7473), highs **7484.25** (12:30), **7485.50** (13:20), 7484.75 (14:10, close 7484). No 10m close under 7441 or above 7499.75.

### Calls graded (since Run 24, 12/24 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 24 flag: Micro B 1.72 × A is past every flat range → count likely wrong (L#3) | Micro | flag | **RIGHT** — owner recounted 12/27 (Micro B dropped; now Micro W3) | B 1.72 × A | — | none |
| 2 | Learner Run 24 other case: Minute (i) still running, target 7502 | Minute | CANDIDATE | **direction RIGHT** (owner now counts the rise as up waves); 7502 **missed** by 2.25 (7499.75) and 4.00 (7498) | — | zone top area | none |
| 3 | Learner Run 24 bear case: Micro B ends 7499.75, Micro C down to 7409.50 / 7385 / 7353.75 | Micro | CANDIDATE | **top part right so far** (7499.75 still the high, 3 sessions); **C targets WRONG** — low 7441.00, then +44.50 | down leg 58.75 | OPEN / OVERNIGHT | (C) targets too deep |
| 4 | Bot row 29 (12/24 09:40): Minor W1 APPROACH 7499.00 at 1.000 box 7502 + zone top 7510 | Minor (bot) | CANDIDATE | **PENDING** — top 7499.75 holding; REACTION came (12/28 00:00 close 7459.75 < 7470); owner count says Minor 1 still running (Minute W3 inside it) → degree disputed | — | zone top; L#17 spot | open (column L blank) |
| 5 | Bot read 12/24 10:40: "Submicro 5 up late, top 7499.75" | Submicro (bot) | CANDIDATE | **top holding** (lower high 7498 on 12/27); drop 58.75 | — | late morning | none so far |
| 6 | Bot read 07:37: "Submicro W4 ended 7443.50, W5 up" | Submicro (bot) | CANDIDATE | **RIGHT within the 3.00 band** — next bar wicked 7441.00 (−2.50) but **closed 7450**, above 7443.50; then +44.50. At 08:38 the bot dropped the call ("7441 voided 7443.50") on that wick | W4 0.40 of W3 | OPEN; wick vs close | **voided a call on a wick** (closes never broke it) |
| 7 | Bot row 30 (08:40): Submicro c end 7470.75 at 1.618 × a + zone bottom 7470 | Submicro (bot) | CANDIDATE | **EARLY** — dip to 7448.75, then 11:30 close 7477 > wrong-if 7474.75; high 7485.50 | c 1.60 × a at call | OPEN; zone bottom | too early |
| 8 | Bot read 09:40: Submicro A down 7470.75 → 7448.75, B up, C down next | Submicro (bot) | CANDIDATE | **FAILED** 11:20–11:30 (closes 7473 / 7477 above A start 7470.75) | — | MIDDAY | too early / one wave behind |
| 9 | Bot read 08:38 bear case: Micro W3 done 7499.75, B bounce now | Micro (bot) | CANDIDATE | **PENDING** — matches the chart (see count check) | — | — | open |
| 10 | Bot row 31 (12:40): Submicro c APPROACH 7483.75 at 1.272 × a 7486.50; zone mid 7490 at 1.382 7489.75 | Submicro (bot) | CANDIDATE | **PENDING** — high 7485.50 (1.00 under the box); last close 7484; no REACTION | c 1.235 × a | MIDDAY / CLOSE; zone mid | open |
| 11 | Wave Reader AI 11:20: Submicro REACTION on the 7498 top (boxes used up) | Submicro (AI) | CANDIDATE | **LATE** if the top holds — the first move away (7498 → 7441) was done by 07:40; the call came 3 h 40 min after the low and 19 h after the top, on the bar that broke back above 7470.75 | — | MIDDAY | late |
| 12 | Wave Reader AI 12/27 21:45–23:01: EMERGENCY ×4 | all (AI) | stand-down | **RIGHT by P16** (did not go quiet) but the cause was the feed (RESPONSE_TOO_LARGE), not a count | — | OVERNIGHT | data failure |
| 13 | Owner 12/27: Minute W3 / Micro W3 / Submicro W3 UP | Minute / Micro / Submicro | OWNER COUNT | **holding** (no line touched; lowest close 7446.25 vs wrong-if 7353.75 / 7344.25 / 7218.50) | see ratios | — | flags below |

Totals: 1 Learner flag right (owner recounted), 1 Learner C target wrong, 1 bot row EARLY, 1 bot read failed, 1 bot call right but abandoned on a wick, 1 AI REACTION late, 4 open.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 ✓ (the Run 24 flag led to a recount, not a rescue). L#8 bear case first ✓ (08:38 read). **L#16** applied by row 31 ("degree above not finished") ✓. **L#17 ✓** rows 30–31 (box + zone edge / mid). **L#18 ✓** (bots counted the a-b-c themselves). **L#19 ✗ (7th run, worse):** the wave-read chart header prints the Submicro count in ESZ6 (W1 7280.50 → 7335.00, W2 7290.00) and draws "micro 1 7496.50 watch" on the ESH7 axis — the real Micro 1.0 box is **7560.25**; 7496.50 sits right at today's tops and looks like a box that is not there. L#21 ✓.

### Wave-End Proposals
- Column L written: **row 30 EARLY**. Rows 29 and 31 left blank (not resolved). Rows 17–24 still hold the bot note in column L. — pending owner review
- Wave ends since Run 24: **7441.00** low (07:40) = Submicro W4 candidate (owner count) or Micro W4 A (bear case) — **no proposal row** (the 07:37 read named 7443.50 in text, 2.50 away, then dropped it). **7499.75 / 7498** top — row 29 (Minor) at 7499.00, 0.75 away, before any owner call; unresolved, degree disputed.
- Hit rate, all resolved rows (27): **RIGHT 3 / EARLY 17 / LATE 7 / WRONG 0** (+1 right flag). Submicro 3/16 · Micro 0/6 · Minute 0/3 · Intermediate 0/1 · Subminute 0/1 · Minor 0 resolved (1 open). By wave: C 3/16, A 0/1, B 0/3, W1 0/1 (+1 open), W2 0/1, W3 0/3, W5 0/2.
- **Headline (called before Brian / all wave ends): 0 / 0 owner-resolved today; 3 / 25 since 12/09.** Two candidate wave ends open (7499.75 with an early row; 7441.00 with none).
- Repeat 3+: too early (row 30, 09:40 read) is covered by Lessons rows 19/20 (PROPOSED) — **no new Lessons Learned row**. New single case: call voided on a wick (watch; 1).

### Repeat-miss count
too early 36 → **38** (row 30, 09:40 read) · AI late REACTION after the first move away: +1 · call dropped on a wick that closed back inside: **1 (new, watch)** · AI FAILED through a wave end: 12/18, 12/21, **12/28 (07:31–08:51)** = 3 · overnight bot wave reads missing: 8th night (12/27 Sunday night; the 7443.50 low unread) · ESZ6 numbers on the ESH7 wave-read chart: **7 runs** · bot note in column L: 8 rows.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute (owner 12/27) | W2 depth | **0.16 of W1** (under the 0.382 W2 minimum; 4th ES "wave 2" under 0.236) | W1 6922.25 → 7276.75 = 354.50; W2 7218.50 |
| Minute | W3 so far vs W1 | 0.79 (281.25) | 7218.50 → 7499.75; 1.0 box 7573 |
| Micro (owner 12/27) | W2 depth | 0.42 of W1 | W1 216.00 (over the owner's 200-pt Micro limit); W2 90.25 |
| Micro | W3 so far vs W1 | **0.72** (155.50) — shorter than W1 so far | 7344.25 → 7499.75; 1.0 box 7560.25 |
| Submicro | W2 depth | 0.83 of W1 | W1 54.50; W2 45.00 |
| Submicro | W3 (if ended 7499.75) | **2.68 × W1** (146.00) | extended |
| Submicro | W4 candidate depth | **0.40 of W3** (58.75; 0.382 box 7444.00, 3.00 away) | 7499.75 → 7441.00 |
| Submicro | alternation | W2 sharp/deep 0.83 · W4 sideways ~2 days | held |
| Submicro (bot) | a-b-c up from 7441.00 | b 0.74 of a · c **1.235 × a** so far | a 29.75 (7470.75), b 7448.75, c 36.75 (7485.50) |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** price is in the 7470–7510 zone for the **third time** (11/18 ~7500, 12/01–12/03 ~7500, now 7499.75 / 7498). The rise from 6922.25 is steep and clean; the last 4h bars are a sideways pullback inside the top of it. No 4h lower low yet.
- **Rules:** owner count passes R1–R3 as labelled (W2s above their W1 starts; no W4 yet). No kill fired → **no recount.** Flags: Minute W2 only 0.16 deep (below the W2 depth guide); Micro W1 216 > 200-pt Micro limit (Recorder warning kept).
- **BEAR CASE first:** Micro W3 topped at **7499.75** (only 0.72 × W1 — then W3 is shorter than W1 and W5 must be shorter than 155.50, a shrinking pattern, L#11). Micro W4 is under way: A 7499.75 → 7441.00 (= the Micro W4 0.382 box **7440.35**, 0.65 away), B now 7485.50 (0.76 of A), C down next. **Micro W4 cannot go below Micro W1's top 7434.50 (R2).** C = 0.618 × A ≈ 7449.25 fits; C = A ≈ 7426.75 would break R2. **A 10m close below 7434.50 = Micro W4 inside W1 territory = owner Micro count broken → owner to recount** (bigger bear: the whole rise from 6922.25 is a 3-wave move into the triple-top zone).
- **Owner case:** Submicro W4 ended at 7441.00 (0.40 of W3, textbook) and Submicro W5 is running: = W1 **7495.50**, 1.618 × W1 **7529.25**, 0.618 × net W1–W3 **7537.00**; it needs a new high above 7499.75 (else a truncated 5th). Micro W3 still needs **7560.25** for its 1.0 box.
- **Lesson #16:** the small a-b-c up from 7441.00 (7470.75 / 7448.75 / 7485.50) is not the end: the degree above is unfinished either way. Bear: it is only **B of Micro W4** → C targets 7449.25 / R2 line 7434.50. Owner: it is the start of Submicro W5 → next dip zone 0.618–0.786 of the rise = **7458.00 / 7450.50**, must hold 7448.75 (b), then 7441.00.
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7499.75 = W5 / W3 extending (bear case weakens) · < 7448.75 = B over, C down under way · < 7441.00 = Submicro W5 view void · **< 7434.50 = R2, owner to recount** · < 7353.75 Submicro wrong · < 7344.25 Micro wrong · < 7218.50 Minute wrong.

### Flags
1. Wave-read chart: Submicro header in ESZ6 numbers and the Micro 1.0 box drawn at **7496.50** (ESZ6) on the ESH7 chart instead of 7560.25 — Lesson #19, 7th run; this one sits right at today's highs. — pending owner review
2. Wave Reader AI FAILED 11 reads (HTTP 400) 07:31 → 08:51 AZ, through the 7441 low and the 7470.75 spike (3rd outage over a wave end). — pending owner review
3. wave-read-inputs failed overnight with RESPONSE_TOO_LARGE (AI went into EMERGENCY 21:45 → 23:01 for a data reason). Today the snapshot trims bars to 12. — pending owner review
4. The owner count has no R2 line on the cards: the Micro wrong-if is 7344.25, but if W3 ended at 7499.75 the real structural line is **7434.50**. — pending owner review
5. Log PR merge held: Trader View GO at 14:27 (price in zone 7470–7510, owner rule 12/12). — pending owner review

### Waiting for Brian
1. **Count:** did Micro W3 top at 7499.75 (bear case: Micro W4 A 7441, B 7485.50, C next, must stay above **7434.50**), or is Submicro W5 still running to 7495.50–7537? — pending owner review
2. **Add the R2 line 7434.50** to the Micro card as a "count broken → recount" alarm. Yes or no. — pending owner review
3. Carried: weekly proposals 1–3 (B past 1.382 × A is not a flat B; no wave 2 live until 0.236 — note your new Minute W2 is 0.16; proposer every 10m bar day and night); Lessons rows 19, 20; bot notes out of column L; rows 12, 16, 17, 18; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---


## 2026-12-25 (Fri, Christmas) — Run 25 (scheduled, 14:23 AZ)

CME holiday: ES closed all day (last 10m bar 12/24 11:10 AZ, holiday close 7490.25). Nothing to grade; count unchanged (Minute (ii) / Micro B CANDIDATE, owner line 10m close > 7510.00, Micro B wrong < 7344.25). Weekly one-pager is in Run 24 (12/24). Old log PRs #1078, #1060, #1033 are superseded by this one. All Run 24 items still pending owner review.

---

## 2026-12-24 (Thu, Christmas Eve, CME early close 11:15 AZ) — Run 24 (scheduled, 14:23 AZ) + weekly one-pager (Friday 12/25 is a CME holiday)

**Data:** wave-read-inputs since 12/23 21:00Z (24 closed 10m bars 07:20 → 11:10 AZ, 9 events, no more pages). Archive 10m 11/18 → 12/24 11:10 (2 calls; ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from the Minute (0) 6922.25, 10m from 12/23 06:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: **no bot Wave Reads after the 12/23 RTH reads until 12/24 07:40 (7th night in a row)**; 4 RTH reads today; 3 new Wave-End Proposal rows (27, 28, 29). New owner decision: **count line 7510** (09:43 AZ, PR #1076 merged 10:28, live 11:00): Minute (ii) DOWN and Micro B UP stay alive until a 10m close above **7510.00**; the 7434.50 line and its 12/23 13:50 break are kept as history. Wave Reader AI: 42 reads today (27 OK_WITH_FLAGS, 11 OK, 3 REJECTED, 1 FAILED); EMERGENCY every read until 18:00Z, then none (the new line took effect).

**What happened since Run 23:** after 7447.25 (12/23 14:10) a slow climb: 7455 (14:30), **7464.50** (16:00), dip 7440.00 (18:00), then flat overnight 7449–7466. Cash open: 07:30 bar 7457.75 → 7477.25 (close **7476.75**, above the Run 23 flat-B cap 7469.00), 7494.25 (08:10), **7499.00** (09:20), **7499.75** (10:20 bar). Five tests of 7496–7499.75 from below, inside E26 zone 7470–7510 (mid 7490), 2.25 under P4 B 7502. Lowest pullback 7483.25 (10:40). Holiday close 7490.25. No 10m close above 7510 and none under 7470.

### Calls graded (since Run 23, 12/23 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 23 bear case: Minute (ii) expanded flat, Micro B ≤ 7469.00, then C down 7357 / 7332.50 / 7301.25 | Minute / Micro | CANDIDATE | **(B) zone WRONG** — 07:30 close 7476.75 > 7469; B ran to 7499.75 = **1.72 × A**. C not started | B 1.72 × A | OPEN thrust; zone 7470–7510 | (B) zone too short (3rd run in a row) |
| 2 | Learner Run 23 other case: (i) still running; > 7469 close = flat unlikely; targets 7459 / 7502 | Minute | CANDIDATE | 7459 hit (16:00 7464.50); **7502 missed by 2.25** (7499.75); open | (i) so far 577.50 | OPEN; P4 B 7502 | none so far |
| 3 | Bot read 07:40: B/C top near 7466.50; "above 7470 = my top call wrong" | Micro (bot) | CANDIDATE | **FAILED** 07:30 bar close 7476.75 (read published after it) | B 1.35 × A at call | OPEN | too early (B end) |
| 4 | Bot row 27 (08:40): Micro B RULE BREAK at 7494.25 (B 1.66 × A past 1.618 cap 7490.25) | Micro (bot) | flag | flag **right**; extreme **EARLY** (7499.00, 7499.75 later) | B 1.66 → 1.72 | OPEN; zone mid 7490 | too early (extreme) |
| 5 | Bot row 28 (08:40): Submicro C RULE BREAK at 7494.25, past last box 7442.00 | Submicro (bot) | flag | flag **right**; extreme **EARLY** | c 2.58 → 2.68 × a | OPEN | too early (extreme) |
| 6 | Bot row 29 (09:40): Minor W1 APPROACH 7499.00 at 1.000 box 7502.00 + zone top 7510 | Minor (bot) | CANDIDATE | **PENDING** — high 7499.75 (+0.75) into the holiday close; no REACTION (no close < 7470) | — | MIDDAY; zone top; Lesson #17 spot | open |
| 7 | Bot read 10:40: "Submicro 5 up late, top 7499.75; close < 7483.75 = 5 in" | Submicro (bot) | CANDIDATE | **PENDING** — lowest close after it 7487.00 | — | late morning, holiday | open |
| 8 | Owner 09:43: count lives until a 10m close > 7510 (line moved up from 7434.50) | Minute / Micro | OWNER LINE | **holding** (high 7499.75, best close 7497.25) | — | — | see flag 1 |
| 9 | Wave Reader AI 00:00 → 11:00: EMERGENCY (Minute dead) every read, then none after the 7510 line | Minute | stand-down | **RIGHT** by P16 (it never went quiet while the card was dead) | — | all sessions | none |

Totals: 2 bot rows EARLY (flags right), 1 bot top call failed, 1 Learner (B) zone wrong, 2 open, AI stand-down right.
Lesson check: L#2/#4 CANDIDATE wording ✓. **L#3 ✗-risk:** a B now 1.72 × A is past every flat range (regular 0.90–1.05, expanded 1.05–1.38) and past the 1.618 cap; the count survives only because its line moved up (see flag 1). L#8 bear case first ✓. **L#16** applied, (B) zone short again. **L#17 ✓** (row 29 at box + zone top — the right spot to watch). L#18 ✓. **L#19 ✗** — the wave-read chart header still says "from the b end 7290.00" (ESZ6; ESH7 = 7353.75), 6th run. L#21 ✓.

### Wave-End Proposals
- Column L written: row 27 **EARLY**, row 28 **EARLY**. Row 29 left blank (not resolved: holiday close). Rows 17–24 still hold the bot note in column L. — pending owner review
- Wave ends since Run 23: **none resolved**. 7499.75 is a candidate top (rows 27–29 + 10:40 read), unresolved.
- Hit rate, all resolved rows (26): **RIGHT 3 / EARLY 16 / LATE 7 / WRONG 0** (+1 right flag). Submicro 3/15 · Micro 0/6 · Minute 0/3 · Intermediate 0/1 · Subminute 0/1 · Minor 0 resolved (1 open). By wave: C 3/15, A 0/1, B 0/3, W1 0/1 (+1 open), W2 0/1, W3 0/3, W5 0/2.
- **Headline (called before Brian / all wave ends): 0 / 0 today; 3 / 25 since 12/09.**
- Repeat 3+: B ends called too early again (07:40 read, rows 27, 28). Already covered by Lessons Learned row 20 (PROPOSED) — evidence added here, **no new row**. Today's B (1.72 × A) is beyond row 20's own 1.382 cap, which supports weekly proposal 1 below.

### Repeat-miss count
too early 32 → **36** (Run 23 (B) zone, 07:40 top, rows 27, 28) · B end called before a close under B's last higher low: 4 → **7** on the Micro B leg · overnight wave reads missing: **7 nights** · ESZ6 numbers on the ESH7 wave-read chart: 6 runs · bot note in column L: 8 rows.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Micro | B so far vs A | **1.72** (past the expanded-flat range 1.05–1.38 and the 1.618 cap) | A 7434.50 → 7344.25 = 90.25; B → 7499.75 = 155.50 |
| Submicro (in Micro B) | c vs a | **2.68** | a 54.50; b 7353.75; c → 7499.75 = 146.00 |
| Minute (if (i) still running) | (i) so far | 577.50; 0.997 of the P4 C leg (7502 → 6922.25 = 579.75) | 6922.25 → 7499.75 |
| Note | ES flat B vs A | 0.93 · 0.94 · 1.12 · 1.14 · **1.72** | Lessons row 20 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** price is back at the P4 B high 7502 (12/02), 2.25 under it, after a near-straight rise from 6922.25. The picture shows a sharp leg 6922 → 7434, a small sideways dip (12/21–12/23, 0.176 deep) and a new leg up. That dip looks like a 4th wave, not an A of a deep (ii). Double-top test of 7502 now.
- **Rules:** no R1–R6 break in the owner count (Micro B above A's start is allowed in a flat). But Micro B 1.72 × A is past every flat guideline and the P3 1.618 cap. Kill lines (10m close): **> 7510.00** = whole count dead, owner recounts (owner line) · **< 7344.25** = Micro B wrong.
- **BEAR CASE first:** Micro B ends at **7499.75** in zone 7470–7510 at the P4 B double top (Lesson #17 spot: 1.000 box 7502 + zone top 7510). Then Micro **C down**: 1.0 × A **7409.50** / 1.272 × A **7385.00** / 1.618 × A **7353.75** (= Submicro b low). First signs: 10m close < **7483.25**, then < **7470** (zone low) with a lower high = REACTION.
- **Lesson #16:** the Submicro a-b-c up inside B (7398.75 / 7353.75 / 7499.75, c 2.68 × a) may be done, but the degree above is not done under either case: bear — it is only Micro B, C down still to come; other — it is not an a-b-c but the 5th of (i).
- **Other case (the chart favours it):** Minute (i) did not end at 7434.50; 7344.25 was its 4th and the rise is its 5th, now = 0.997 of the P4 C leg at P4 B. A 10m close > 7510 = owner count dead → owner recounts.
- **Status: CANDIDATE. Nothing CONFIRMED.** Kill: > 7510.00 close (owner) · < 7344.25 close (Micro B wrong).

### Weekly one-pager (12/21 → 12/24)
- **Calls graded:** 41 (Runs 21–24: 11 / 11 / 10 / 9). Right: 11 · early / failed / wrong: 18 · late: 2 · half right: 1 · open when graded: 9. Worst spot: the Micro B leg from 7344.25 — 0 right of 7 B-end calls (owner 2, bot 4, Learner zone 1). Best: Submicro C ends at boxes inside owner zones (7383.00, 7344.25) and the AI stand-downs (P16).
- **Wave-end proposal score:** called before Brian **2 of 4** wave ends this week (7434.50 late but first, 7344.25 right; 7398.75 and 7353.75 had no row — both overnight/after hours). Rows graded this week: right 1 / early 5 / late 2 / wrong 0. Since 12/09: **3 / 25**.
- **Top repeat mistake:** calling a B (or wave-2) end too early inside a strong trend. Example: Micro B from 7344.25 — called ended at 7398.75, 7406.50, 7413.75, 7429.00, 7466.50, 7494.25; it is at 7499.75 (1.72 × A) and the 7434.50 count line broke on the way.
- **Ratio changes:** ES flat B vs A now 0.93 / 0.94 / 1.12 / 1.14 / 1.72; Minute (ii) "depth at failure" 0.176 (third case under 0.236); Submicro c vs a up to 2.68.
- **Proposed rules (yes / no) — all pending owner review:**
  1. **A B past 1.382 × A is not a flat B.** When a B passes 1.382 × A on a 10m close, the proposer stops calling B ends and puts the "wave 4 / still trending" case first. Evidence: Micro B 1.72 (this week), Micro (B) 1.12 (12/14), Lessons row 20. — pending owner review
  2. **No wave 2 / (ii) is live until it reaches 0.236 of the wave before** (carried; 3 of 3 failed under 0.236: 7276.75, 7383.75, 7434.50). — pending owner review
  3. **Run the wave-end proposer every 10m bar, day and night** (carried; 7 nights with no reads; 2 of 4 wave ends this week had no row, both after hours). — pending owner review

### Flags
1. **Count line moved after the old one broke.** 7434.50 broke 12/23 13:40; the line moved to 7510 on 12/24 09:43 with B at 1.72 × A. By the owner's "two strikes" rule (CLAUDE.md, Dec 16) a second fix to the same count line is a redesign signal. Brian's call; the Learner only notes it. — pending owner review
2. Wave-read chart still prints ESZ6 numbers on the ESH7 chart ("b end 7290.00" = 7353.75) — Lesson #19, 6th run. — pending owner review
3. No bot Wave Reads after the 12/23 RTH reads until 12/24 07:40 (7th night). — pending owner review
4. Bot note in Wave-End Proposals column L (rows 17–24). — pending owner review

### Waiting for Brian
1. Weekly proposals 1–3 above: yes or no. — pending owner review
2. **Lessons Learned row 20** (flat B zone; no B-end row until a close below B's last higher low): yes or no — today's B passed even its 1.382 cap. — pending owner review
3. Flag 1: keep the 7510 line, or recount Minute now (7344.25 = (i) wave 4, 5th up)? — pending owner review
4. Carried: rows 12, 16, 17, 18, 19; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---

## 2026-12-23 (Wed) — Run 23 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/22 21:00Z (12 closed 10m bars 12:20 → 14:10 AZ, 16 events, no more pages). Archive 10m 11/18 → 12/23 14:00 (ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from the Minute (0) 6922.25, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: **no bot Wave Reads 12/22 13:37 → 12/23 07:37 (6th night in a row)**; 7 RTH reads today; 1 new Wave-End Proposal row (12:06). New owner anchor: Submicro b end 7353.75 inside Micro B (12/22 19:30). Owner "idea 2" (06:54, PR #1067, open, not live): Micro B end 7406.50, Micro C down. Wave Reader AI: 72 reads today, 0 FAILED; EMERGENCY reads 07:30 → 12:00 (dead Micro/Submicro cards) and again from 13:52. Trader View at 14:27: **WAIT** (7445.25 not at a zone).

**What happened since Run 22:** b low **7353.75** (12/22 19:30), slow climb overnight to **7406.50** (06:30), drop to **7366.50** (07:30 bar), cash-open spike to **7413.75** (07:40), pullback **7379.25** (08:20), then a steady climb: 7417.75 (10:30), 7429.00 (11:50), 7431.25 (13:10), and the break: **10m closes 7435.50 (13:40) and 7442.25 (13:50) above the Minute (i) end 7434.50**, high **7447.25** (14:10). The Minute card went DEAD at 13:51 (owner rule: close above 7434.50 = (i) not done, owner recounts). Micro B UP and Submicro C UP cards stay alive.

### Calls graded (since Run 22, 12/22 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Owner 12/22 07:05: Submicro W5 / Minute (i) end 7434.50, (ii) down | Minute | CANDIDATE | **FAILED** 12/23 13:40 (close 7435.50), after 54 h | pullback only **0.176** of (i) | CLOSE; above E26 zone top 7428 | too early — 3rd wave end called on a pullback under 0.236 (all 3 failed) |
| 2 | Learner Run 22 bear case: 7344.25 = (A) of (ii); (B) 7390–7415; then (C) down | Minute | CANDIDATE | **(A)-(B) shape still possible, (B) zone WRONG** — B ran to 1.14 × (A), past the (i) top | B 1.14 × A | — | (B) zone too short (2nd run in a row) |
| 3 | Learner Run 22 other case: (ii) ended shallow, (iii) needs close > 7434.50 | Minute | CANDIDATE | trigger **fired** 13:40 — open (owner recounts) | — | CLOSE | none so far |
| 4 | Owner 12/22 (#1061/#1066): Micro B end 7398.75, Micro C down | Micro | CANDIDATE | **FAILED** 12/23 06:20 (close 7400.25) | B 0.60 of A at call | OVERNIGHT | too early (B end) |
| 5 | Owner idea 2 (06:54, PR #1067 not merged): Micro B end 7406.50, C down | Micro | CANDIDATE | **FAILED** 07:40 (close 7408.50), 46 min later | B 0.69 of A | OPEN spike | too early (B end) |
| 6 | Bot reads 08:37–09:37: Micro B top 7413.75, C down next | Micro (bot) | CANDIDATE | **FAILED** 10:40 (close 7415.75) | B 0.77 of A | MIDDAY | too early (B end) |
| 7 | Bot row 26 (12:06): Submicro C end APPROACH 7429.00 at 1.382 × a + zone top 7428 (L#17) | Submicro (bot) | CANDIDATE | **EARLY** — closes above 13:40 / 13:50; high 7447.25 | c 1.38 × a at call → 1.72 × a | MIDDAY; zone top | too early (B end, 4th on this leg) |
| 8 | Bot row 25 (12/22 13:37): A down end 7344.25 | Submicro (bot) | CANDIDATE | **held** (owner: Micro A end) — **LATE** (3 h after the low) | A 1.03 × W5 | — | late |
| 9 | Bot row 24 (12/22 10:40): APPROACH 7345.75 at 1.0 box 7346.75 (low 7344.25) | Submicro (bot) | CANDIDATE | **RIGHT** — the low held 28 h; owner labelled it Micro A end | c 1.51 × a | MIDDAY; inside zone 7335.25–7373.25 | none (column L holds a bot note, not graded there) |
| 10 | Wave Reader AI 13:52 / 14:01: EMERGENCY, "Minute (i) end 7434.50 broken, (ii) card has no room" | Minute | stand-down | **RIGHT** — one bar after the break (P16 worked); still "NUMBER_NOT_IN_FACTS" flags | — | CLOSE | none |

Totals: owner (i) end 7434.50 failed after 54 h; 4 B-end calls on the same Micro B leg failed (2 owner, 2 bot); 1 bot row right (7344.25), 1 late, 1 early; AI stand-down right.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 ✓ (nobody rescued the dead (ii) with a new shape). L#8 bear case first ✓. **L#16** applied, but its (B) zone 0.618–0.786 was too short again (Bs ran 0.94 and 1.14). **L#17 ✓** in wording (row 26 at box + zone top), but price ran through. **L#18 ✓**. **L#19 ✗** — the wave-read chart header says "from the b end 7290.00" and draws "Intermediate 0.5 7445.50" on the ESH7 chart; both are ESZ6 numbers (ESH7 = 7353.75 / 7509.25). 7445.50 looks like a box at today's high; it is not (5th run). **L#21 ✓**.

### Wave-End Proposals
- Column L written: row 25 (7344.25) **LATE**; row 26 (7429.00) **EARLY**. Rows 17–24 still hold the bot note in column L (row 24 would be RIGHT). — pending owner review
- Wave ends since Run 22: 7344.25 resolved (owner Micro A end; row 24 came before Brian) · 7353.75 (owner b, 12/22 19:30) — **no row** (no overnight read).
- Hit rate, all resolved rows (24, row 24 graded here): **RIGHT 3 / EARLY 14 / LATE 7 / WRONG 0** (+1 right flag). Submicro 3/14 · Micro 0/5 · Minute 0/3 · Intermediate 0/1 · Subminute 0/1. By wave: C 3/14, A 0/1, B 0/2, W1 0/1, W2 0/1, W3 0/3, W5 0/2.
- **Headline (called before Brian / all wave ends): 1 / 2 today (7344.25 yes, 7353.75 no); 3 / 25 since 12/09.**
- Repeat 3+ → **appended Lessons Learned row 20 (PROPOSED BY LEARNER, pending owner review):** B legs of ES flats run 0.93–1.14 of A; B end called too early 4 times today on one leg. Default: B zone 0.90 → 1.382 × A, no B-end row until a 10m close below B's last higher low.

### Repeat-miss count
too early 27 → **32** (owner (i) end 7434.50; owner B 7398.75 / 7406.50; bot 7413.75; row 26) · **wave end called on a pullback under 0.236: 3 of 3 failed** (7276.75 at 0.16, 7383.75 at 0.08, 7434.50 at 0.176) → weekly proposal 3 now has full evidence · B end called at/under A's start on ES flats: 4 today + 12/14 + 12/21 → new row 20 · overnight wave reads missing: **6 nights** · ESZ6 numbers on the ESH7 wave-read chart: 5 runs · bot note in column L: 8 rows.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Micro | B so far vs A | **1.14** (expanded-flat range 1.05–1.38) | A 7434.50 → 7344.25 = 90.25; B → 7447.25 = 103.00 |
| Submicro (in Micro B) | c vs a | **1.72** (past the 1.618 cap 7441.95) | a 7344.25 → 7398.75 = 54.50; b 7353.75 (0.83); c → 7447.25 = 93.50 |
| Minute | (ii) depth at failure | **0.176 of (i)** — never reached 0.236 | 3rd failed case under 0.236 |
| Minute (if (i) still running) | (i) so far vs P4 C leg | 0.906 | 6922.25 → 7447.25 = 525.00; P4 B 7502 is 54.75 above |
| Note | ES flat B vs A | 0.93 · 0.94 · 1.12 · 1.14 | Lessons row 20 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the 12/18–12/23 sideways range 7344–7434 broke up today: first 4h close above 7434.50, a higher high after a 0.176 pullback. Next 4h line: P4 B **7502** (1.0 of the P4 C leg). No 4h lower high yet.
- **Rules:** the owner Minute card's own line fired (10m close > 7434.50 = "(i) not done") → **owner to recount.** No R1–R6 break in the Micro / Submicro counts (Micro B above A's end; b 7353.75 above a start 7344.25).
- **BEAR CASE first:** Minute (ii) is an **expanded flat**: A 7434.50 → 7344.25, **B now 1.14 × A** (normal 1.05–1.38 → up to **7469.00**), then **C down** = 1.0 × A **7357.00** / 1.272 × A **7332.50** / 1.618 × A **7301.25**, next to (ii) 0.236 **7313.50**. This matches the live Micro card (B UP, C DOWN next). First signs: 10m close < 7429.00, then < 7413.75; C under way < 7353.75.
- **Lesson #16:** the Submicro a-b-c up (7398.75 / 7353.75 / 7447.25, c 1.72 × a) may be done, but the degree above is not: under the bear case it is only Micro **B**, so the next leg is **C down** (targets above). Under the other case it is not an a-b-c at all but the end of (i)'s 5th.
- **Other case:** Minute (i) is still running (its 5th extended); targets **7459** (1.272 × A as a B cap, if it is a flat) and **7502** (P4 B). A 10m close > **7469.00** (B past 1.382 × A) makes the flat unlikely → (i) still running.
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7469.00 flat B too big, (i) running · < 7429.00 / 7413.75 B ending · < 7353.75 Submicro C up wrong · < 7344.25 Micro B wrong, (C) under way · < 6922.25 every up count dead.

### Flags
- Wave-read chart in ESZ6 prices on the ESH7 chart: header "b end 7290.00" and line "Intermediate 0.5 7445.50" (ESH7 7509.25) — Lesson #19, 5th run. — pending owner review
- No bot Wave Reads 12/22 13:37 → 12/23 07:37 (6th night); the 7353.75 b low got no read or row. — pending owner review
- PR #1067 (owner idea 2, B end 7406.50) is open but price closed above 7406.50 at 07:40; it should not be merged as is. — pending owner review
- Bot note in Wave-End Proposals column L (rows 17–24). — pending owner review
- Old log PRs #975, #1033, #1060 were held (GO); this PR carries Runs 20–23 and supersedes them. — pending owner review

### Waiting for Brian
1. **Recount Minute:** 7434.50 broke (13:40 close 7435.50, high 7447.25). Bear case: expanded-flat (ii), B up to ≤ 7469, then C to 7357 / 7332.50 / 7301.25. Or (i) still running toward 7502? — pending owner review
2. **Lessons Learned row 20** (flat B zone 0.90–1.382 × A; no B-end row until a close below B's last higher low): yes or no. — pending owner review
3. **Weekly proposal 3 now 3 of 3:** no wave 2 / (ii) is live until it reaches 0.236 of the wave before. Yes or no. — pending owner review
4. Carried: proposer every 10m bar day and night; rows 12, 16, 17, 18, 19; bot notes out of column L; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---

## 2026-12-22 (Tue) — Run 22 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/21 21:00Z (24 closed 10m bars 10:20 → 14:10 AZ, 16 events, no more pages). Archive 10m 11/18 → 12/22 14:00 (3 calls, 31-day limit; ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from the Minute (0) 6922.25, 10m from 12/21 05:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#21 incl. today's **#21 intraday ruler**, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: **no bot Wave Reads 12/21 13:37 → 12/22 07:41 (5th night in a row)**; 7 RTH reads today; 4 new Wave-End Proposal rows (09:37, 10:40 ×2, 13:37). New owner rows: Submicro W5 COMPLETE 7434.50 (07:05), Submicro A / Micro A DOWN, Minute (i) END 7434.50 + (ii) six boxes (09:53), Micro intraday ruler (10:50). Wave Reader AI: 22 reads 12/21 evening + 80 today (2 FAILED 03:30 / 05:30, 1 REJECTED 12:41), REACTION flagged from 12/21 22:30 on. Trader View at 14:26: **GO — Engines 3, 4 & 6 working** (price 7386.25 in the buffer of E26 zone 7390–7428).

**What happened since Run 21:** after the 13:50 high 7421.50, a second top **7431.25** (12/21 16:10; 3.25 under 7434.50, a lower high), then a slow overnight drift down (7402 → 7382 → 7366.25 at 06:10), b **7390.25** (07:10), lows **7357.00** (08:00), **7355.50** (09:20), and **7344.25** (10:30 bar; 2.50 under the Submicro 1.0 box 7346.75, inside zone 7335.25–7373.25). Bounce to **7386.75** (11:40), higher low **7368.00** (13:10), **7389.75** (13:55), last close 7385. Owner 07:05 (Wave Reader proposal, issue #475): **Submicro W5 COMPLETE 7434.50 = Minute (i) end** (overrides the W4 close-below line); Minute (ii) DOWN, boxes 0.236 7313.50 / 0.382 7238.75 / 0.5 7178.50 / 0.618 7118.00 / 0.786 7031.75, hard limit 6922.25. Owner 10:50 (Lesson #21): Micro A card had copied the Minute ruler; now Micro ruler 7236.00 → 7434.50 (0.236 7387.75 / 0.382 7358.75 / 0.5 7335.25 / 0.618 7311.75 / 0.786 7278.50).

### Calls graded (since Run 21, 12/21 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 21 bear case: W5 / (i) ended 7434.50; flat = (A) of (ii); (B) 7414.75–7423.50; (C) ~7370 / 7338.25 | Minute | CANDIDATE | **RIGHT** — owner took 7434.50 as the (i) end 07:05; (B) came higher (7431.25, +7.75 over the zone); low 7344.25 between the two (C) targets | (C) 1.69 × (A) | OVERNIGHT drift; zone-top sweep | (B) zone short (flat B 0.94, not 0.618–0.786) |
| 2 | Learner Run 21 owner line: W5 still up, room to 7438.75 | Submicro | CANDIDATE | **WRONG** — no new high; owner closed W5 at 7434.50 | — | — | none (shown second) |
| 3 | Bot rows 18–19 (12/21 08:37): Micro C top 7434.50, APPROACH → REACTION | Micro (bot) | CANDIDATE | **LATE but right extreme** — held 31 h; owner took it 23 h after the row. Row came 67 min after the high, after the first move to 7386.50 | — | OPEN; zone-top sweep 7428; wick | late; degree differs (owner: Submicro W5 / Minute (i)) |
| 4 | Bot rows 20–21 (12/21 10:40 / 12:37): c-down end 7383.00 = (A) of (ii)?, (B) boxes 7408.75 / 7414.75 / 7423.50 | Submicro (bot) | CANDIDATE | **RIGHT as a pivot** — held 18 h; (B) ran past all boxes to 7431.25; owner never labelled 7383.00 (inside his one A leg) | A 51.50, B 0.94 | MIDDAY; zone-bottom sweep | none (Lesson #16 applied) |
| 5 | Wave Reader AI 12/21 22:30 → 12/22 06:00: REACTION on the 7434.50 top (CONFLICT with the stale W5 card) | Submicro | CANDIDATE | **RIGHT** — its proposal (#475) is what Brian approved at 07:05 | — | OVERNIGHT | none — 2nd bot wave end Brian took |
| 6 | Owner 07:05: W5 complete 7434.50 = Minute (i) end; (ii) down | Submicro / Minute | CANDIDATE | **HOLDING 31 h** — no 10m close above 7434.50; pullback 0.176 of (i) | (i) 512.25 | — | none so far (depth still under 0.236) |
| 7 | Bot row 22 (09:37): c-down end 7355.50 at zone mid 7354.25 / 1.272 box 7352.75 | Submicro (bot) | CANDIDATE | **EARLY** — closes under 10:10 / 10:20; low 7344.25 | c 1.18 × a at call | MIDDAY | too early |
| 8 | Bot row 23 (10:40): RULE BREAK, c extends | Submicro (bot) | flag | **RIGHT** — self-correction 30 min after the call | — | MIDDAY | none |
| 9 | Bot row 24 (10:40): APPROACH 7345.75 at 1.0 box 7346.75 (low printed 7344.25) | Submicro (bot) | CANDIDATE | **HOLDING 4 h** — +45.50, higher low 7368; open | c 1.51 × a | MIDDAY; inside zone 7335.25–7373.25 (L#17 spot) | none so far (row 10 min after the bar closed) |
| 10 | Bot row 25 (13:37): A down end 7344.25 (1.03 × W5) | Submicro (bot) | CANDIDATE | **open** — if it holds: LATE (3 h after the low, after the move to 7386.75) | A 90.25 = 1.03 × W5 | — | late |
| 11 | Card: Micro A boxes copied from the Minute (i) ruler (07:10 → 10:50) | Micro | card | **WRONG ruler** — owner fixed 10:50 (Lesson #21) | — | — | rule break of P3 (now a rule) |

Totals: Learner bear case right; owner W5 / (i) end 7434.50 holding; AI proposal accepted by Brian; bot 7434.50 rows late but right; bot 7383.00 pivot right; 1 bot row early, 1 open, 1 open-late.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 ✓. L#8 bear case first ✓. **L#16 ✓** — the bots called the 7434.50 → 7344.25 a-b-c "A done, B up", not the end of (ii). **L#17 ✓** — 7344.25 at the 1.0 box inside the zone was proposed 10 min after the bar closed. **L#18 ✓** (bots + AI counted from candles). **L#19 ✗** — the wave-read chart still prints ESZ6 numbers (W5 end 7370.75, fib 7350.00) on the ESH7 bars (4th run). **L#21** applied from 10:50.

### Wave-End Proposals
- Column L: nothing written — rows 17–24 hold the bot's note ("Proposed by bot read #475; owner yes/no pending") in column L; row 25 is blank but not resolved. Grades for those rows are in the table above (18–19 LATE, 20–21 RIGHT as pivots, 22 EARLY, 23 RIGHT flag, 24 open, 25 open). — pending owner review
- Wave ends since Run 21: **7434.50** (owner-labelled today: W5 / Minute (i) end) — proposed by bot rows 18–19 and the AI **before** Brian. Unlabelled pivots: 7431.25 (no row), 7344.25 (rows 24–25, open).
- Hit rate, all resolved rows (21): RIGHT 2 / EARLY 13 / LATE 6 / WRONG 0 (+1 right flag, row 23); 2 open. Minute 0/3 · Micro 0/5 · Submicro 2/11 · Intermediate 0/1 · Subminute 0/1. By wave: C 2/12, B 0/2, W1 0/1, W2 0/1, W3 0/3, W5 0/2.
- **Headline (called before Brian / all wave ends): 1 / 1 today (7434.50, late by time but before Brian); 2 / 23 since 12/09.**
- No new principle change: the repeats (late rows, bot notes in column L) are covered by pending proposals.

### Repeat-miss count
too early 26 → **27** (row 22) · late row after the first move away: **6** (proposal "proposer every 10m bar" pending) · bot note in column L: **9 rows** (pending) · overnight wave reads missing: **5 nights** (the 7431.25 top and the overnight drift had no bot read; the AI did read) · ESZ6 numbers on the ESH7 wave-read chart: 4 runs (L#19) · card copies parent ruler: 1 (owner rule #21 now) · wave end called on a pullback under 0.236: 7276.75 / 7383.75 failed; **7434.50 holding at 0.176** — first case where it may be right (watch; affects weekly proposal 3). No new Lessons Learned row.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (i) final | 512.25 = **0.88 of the P4 C leg** | 6922.25 → 7434.50 |
| Minute (i) inner | (1) / (3) / (5) | 109.75 / 257.25 / **216.00 (1.97 × (1))** | (5) 7218.50 → 7434.50; (3) not the shortest ✓ |
| Submicro | W5 final vs W1 / W3 | **1.55 / 0.95** | 87.75; W1 56.75, W3 92.00 |
| Submicro (bot) | first down a-b-c from 7434.50 | A 51.50 · B **0.94** · C **1.69 × A** | 7383.00 / 7431.25 / 7344.25 — regular flat |
| Minute | (ii) depth so far | **0.176 of (i)** | 7434.50 → 7344.25 = 90.25 (0.236 = 7313.50 not reached) |
| Submicro (bot) | B so far | 0.50 of A | 7344.25 → 7389.75 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the rise from 6922.25 stopped at 0.88 of the P4 C leg, under P4 B 7502; the last 4h bars are a small, overlapping pullback (7434.50 → 7344.25), nothing like the steep legs on the way up. No 4h lower-low structure yet.
- **Rules:** Minute (i) (1)-(5): (2) > (0) ✓, (4) 7218.50 > (1) top 7058.50 ✓, (3) not shortest ✓. Submicro 1–5 ✓. (ii) above 6922.25 ✓. Nothing broken, no kill fired → **no recount.**
- **BEAR CASE first (deeper (ii)):** 7434.50 → 7344.25 is only a 3-wave (A) of (ii) (flat, C 1.69 × A) and only 0.176 deep. **Lesson #16:** (ii) is not finished → expect (B) up into **7389.75–7400** (zone bottom 7390 / Submicro 0.382 7401.00; 0.618–0.786 of (A) = 7400.00–7415.25), then **(C)** down: (C) = (A) ≈ **7310** from a (B) near 7400 (= (ii) 0.236 7313.50 + Micro 0.618 7311.75, confluence); 1.618 × (A) ≈ **7254** toward (ii) 0.382 **7238.75**. First signs: 10m close < 7368.00, then < 7344.25.
- **Other case:** (ii) ended shallow at 7344.25 (0.176) and (iii) has started — needs 5 up from 7344.25 and a 10m close > 7434.50; by the owner's card a close above 7434.50 = "(i) not done, owner recounts".
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7390 back in the zone · > 7434.50 owner recount · < 7368.00 bear gains · < 7344.25 (C) under way · < 6922.25 count dead.

### Flags
- Wave-read chart header and fib lines in ESZ6 prices on the ESH7 chart (W5 end 7370.75, 0.236 7350.00) — Lesson #19, 4th run. — pending owner review
- No bot Wave Reads 12/21 13:37 → 12/22 07:41 (5th night). — pending owner review
- Bot writes its note into Wave-End Proposals column L (rows 17–24); the Learner cannot grade there. — pending owner review
- Log PR merge held: Trader View showed GO (price in the zone buffer) at 14:26 (owner rule 12/12). Old log PRs #975 and #1033 are superseded by this one. — pending owner review

### Waiting for Brian
1. **Count:** is 7344.25 only (A) of Minute (ii) (bear case: (B) ~7390–7415, (C) toward 7313.50 / 7238.75), or did (ii) end shallow (0.176)? — pending owner review
2. **Proposal:** bot notes go in column K/J, never L (9 rows blocked). Yes or no. — pending owner review
3. Carried: the 3 weekly proposals (proposer every 10m bar day and night; Lessons row 19; no wave 2 / (ii) until 0.236 — note 7434.50 is a live counter-case); Lessons rows 12, 16, 17, 18; Lesson #14 rule 3; Run 9 wording; PR #940. — pending owner review

---

## 2026-12-21 (Mon) — Run 21 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/20 22:00Z (24 closed 10m bars 10:20 → 14:10 AZ, 18 events, no more pages). Archive 10m 11/18 → 12/21 14:10 (ESZ6 days +63.75; every price here is March ESH7). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from the Minute (0) 6922.25, 10m from 12/18 06:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#20, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: **no bot Wave Reads 12/18 13:40 → 12/21 07:40** (weekend + Sunday night: 4th night in a row with no overnight read); 7 RTH reads today; 4 new Wave-End Proposal rows (08:37 ×2, 10:40, 12:37). No new owner History rows since 12/18 (the 12/19 Minute (i) decision and today's 09:33 Submicro six boxes are in the repo only). Wave Reader AI: 25 saved reads 12/20 (5 FAILED), 82 today (**32 FAILED, 22:00 Sun → 08:13 AZ Mon**, through the 07:30 top; same outage as the Engine 3 AI). Count gate OK. Trader View at 14:25: price 7419 inside E26 zone 7390–7428 (merge held, owner rule 12/12).

**What happened since Run 20:** Fri afternoon drift under 7383.75 (highs 7379.25). Sunday open wicked **7386.25** (16:00); first 10m close above 7383.75 at 17:10 (7384.25), then a dip to **7354.50** (18:30; 7.75 above Submicro W4 7346.75) and a slow, overlapping climb: 7402.50 (21:50, close 7395), 7418 (06:00). Cash open spike **7434.50** (07:30 bar, closed 7404) = swept the zone top 7428, 4.00 under the W5 ceiling box 7438.50. Then a regular flat down: A **7386.50** (08:10), B **7431.25** (08:50, 0.93 of A), C **7383.00** (10:10, C = 1.005 × A), then back up to **7421.50** (13:50). Owner 12/19 13:13: Minute (i) UP developing, ends when Submicro 1–5 ends. Owner 09:33 today: Submicro W5 six boxes 7368.50 / 7381.75 / 7403.50 / 7419.00 / 7423.50 / 7438.50 (ceiling; count wrong on a 10m close above 7438.75).

### Calls graded (since Run 20, 12/18 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 20 bear case: (i) done 7383.75, (ii) flat c to 7344.00 / 7331.00 | Minute | CANDIDATE | **WRONG** — low 7354.50 (Sun 18:30), no close < W4 7346.75, then +80 | pullback 0.06 of (i) | OVERNIGHT Sunday open | too early (end called on a pullback far under 0.236) |
| 2 | Learner Run 20 up line: close > 7383.75 = W5 extending; boxes 7403.50 / 7423.50; cap 7438.75 | Submicro | CANDIDATE | **RIGHT** — both boxes hit; high 7434.50 under the cap | W5 1.55 × W1 | OVERNIGHT / OPEN | none |
| 3 | Owner + Wave Reader 12/18 ("dead on"): Submicro W5 end 7383.75 | Submicro | CANDIDATE | **FAILED / EARLY** — close above 12/20 17:10, clear 21:50; held 2 trading sessions | — | MIDDAY 12/18; Sunday evening break | too early (inner wave end called the W5 end) |
| 4 | Owner 12/18 (PR #965): Minute (i) end 7383.75, (ii) boxes | Minute | CANDIDATE | **EARLY** — owner withdrew it himself 12/19 13:13 (before price broke) | — | — | none (owner self-corrected first) |
| 5 | Bot rows 15–17 (12/18): Intermediate W1 APPROACH / Submicro W5 APPROACH + REACTION 7383.75 | Intermediate / Submicro | CANDIDATE | **EARLY** (rows 15, 16 graded; row 17 column L holds a bot note) | — | MIDDAY | too early; row 15 wrong degree |
| 6 | Bot read 12/18 13:40: Micro (a) 7348.50, (b) 7375.50, (c) down next | Micro | CANDIDATE | **half right** — (c) came (7354.50) but stopped 6.00 above (a), then up | — | OVERNIGHT | none (shape right, depth short) |
| 7 | Owner 12/19: Minute (i) UP developing, (5) boxes 7396.00 / 7421.25 / 7546.50 | Minute | CANDIDATE | **RIGHT so far** — 7396.00 and 7421.25 hit; 13:50 high 7421.50 sits on 7421.25 again | — | — | none |
| 8 | Bot rows 18–19 (08:37): Micro C top 7434.50 at 1.272 × A box 7434.00 + zone top 7428, APPROACH → REACTION | Micro (bot count) | CANDIDATE | **HOLDING 7 h** (lower high 7431.25, low 7383.00) — open | C 1.29 × A | OPEN; zone-top sweep; wick | if it holds: LATE (row 67 min after the high; first move away done 08:10) |
| 9 | Bot rows 20–21 (10:40 / 12:37): Submicro c down end 7383.00 at 1.0 × A box 7383.25 + zone bottom 7390; "= (A) of (ii)?", (B) boxes 7408.75 / 7414.75 / 7423.50 | Submicro (bot count) | CANDIDATE | **HOLDING 4 h** — +38.50 into the (B) boxes — open | C 1.005 × A | MIDDAY; zone-bottom sweep | none so far (30 min after the low; Lesson #16 applied) |
| 10 | Wave Reader AI 08:18 → 11:40: APPROACH / REACTION / NONE on 7434.50 (changes almost every read) | Submicro | CANDIDATE / flag | open | — | OPEN / MIDDAY | flip-flop: strict 3.00 band (high 4.00 from 7438.50) vs zone-top sweep |
| 11 | Wave Reader AI 11:43 → 14:00: NONE every read; code W5 end 7383.75 flagged stale (CONFLICT) all day | all | NONE | silent while price came back to 7421.50 = Minute box 7421.25 + flat 0.786 7423.50 inside the zone | — | CLOSE | Lesson #17 / #18 not applied (strict band only) |

Totals: Learner up line right, Learner bear case wrong; owner/Wave Reader W5 end 7383.75 failed after 2 sessions; owner Minute (i) end withdrawn by the owner first; owner 12/19 (5) boxes right so far; 3 bot rows early; 4 bot rows open (7434.50, 7383.00).
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 ✓. L#8 bear case first ✓ (AI, bots). **L#16 ✓** — bot rows 20–21 called the finished flat "(A) of (ii)?" with (B) boxes, not the end. **L#17:** today's top swept the zone top 7428 but the nearest box (7438.50) was 4.00 away, so the strict reading said no; the AI went back and forth all morning. **L#18 ✓** for the bots (own Micro / Submicro counts); not for the AI after 11:43. **L#19:** the wave-read chart header still prints ESZ6 numbers (7320.25 / 7320.00) on the ESH7 chart.

### Wave-End Proposals
- Column L: rows 15 (Intermediate W1 7383.75) and 16 (Submicro W5 APPROACH 7383.75) graded **EARLY**. Row 17 (EARLY by price) and rows 18–21 (open) cannot be graded: **the bot writes "Proposed by bot read #475; owner yes/no pending" into column L** (5 rows now). — pending owner review
- Wave ends since Run 20: Sunday low 7354.50 (18:30, no read ran, no row); today's top 7434.50 (rows 18–19, 67 min later) and low 7383.00 (rows 20–21, 30 min later) — both open, not labelled by Brian. Owner-labelled wave ends: 0.
- Hit rate, all rows (16 resolved, counting row 17): RIGHT 0 / EARLY 12 / LATE 4 / WRONG 0; 4 open. Intermediate 0/1 · Minute 0/3 · Subminute 0/1 · Micro 0/3 · Submicro 0/8. By wave: C 0/7, B 0/2, W1 0/1, W2 0/1, W3 0/3, W5 0/2.
- **Headline (called before Brian / all wave ends): 0 / 0 today (2 bot calls open, Brian has not answered); 1 / 22 since 12/09** (7383.75 drops out: W5 kept going; 7360 W3 stays, late).
- Repeat 3+ (process, not a wave lesson): bot notes in the Learner's column L — 5 rows. **Proposed default: the bot writes its note in column K/J, never L.** — pending owner review

### Repeat-miss count
too early 24 → **26** (Learner bear (ii); owner/Wave Reader W5 end 7383.75; + 3 early rows) · **wave end called on a pullback under 0.236 of the wave:** 7276.75 (0.16, 12/17), 7383.75 (0.08, 12/18) resolved; 7434.50 (0.10 so far) open → backs weekly proposal 3 · real pivot 3.75–6.00 outside the 3.00 band: 6948.75 (6.00), 7276.75 (3.75), 7434.50 (4.00, open) — watch, 2 resolved · overnight wave reads missing: **4 nights** · AI outage over a wave end: 2 (12/18 07:52–11:57, 12/21 22:00–08:13) · card headline stale after the wave extended: 2 (12/17 PR #940, 12/21 7383.75 all day) · bot note in column L: 5. No new Lessons Learned row (wave repeats are covered by owner lessons or pending rows 18/19 and weekly proposal 3).

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Submicro | W5 so far vs W1 / W3 | **1.55 / 0.95** | 7346.75 → 7434.50 = 87.75; W1 56.75, W3 92.00 |
| Submicro (inside W5) | pullback after 7383.75 | 0.08–0.06 of Minute (i) | 7348.50 / 7354.50 — an inner wave, not (ii) |
| Minute | (i) so far | 512.25 = **0.88 of the P4 C leg** | 6922.25 → 7434.50 (C leg 579.75) |
| Submicro (bot) | today's flat down: B / C | **B 0.93 of A · C 1.005 × A** | A 48.00, B 44.75, C 48.25 — first ES flat with C ≈ A (textbook); counter-case to Lessons row 16 (earlier flats 2.5–3.6 × A) |
| Submicro (bot) | bounce from C | 0.75 of the flat | 7383.00 → 7421.50 = 38.50 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the rise from 6922.25 is above the P4 C 0.786 (7377.93) and has held it 3 days; high 7434.50 = 0.88 of the C leg, P4 B 7502 above. The last 4h bars are small and overlapping (7354–7434): stalling, not falling.
- **Rules:** Submicro W2 7268.00 > W1 start 7236.00 ✓; W4 7346.75 > W1 top 7292.75 ✓; W3 not the shortest ✓. Minute (i): (4) 7218.50 > (1) top 7058.50 ✓. Nothing broken → **no recount.**
- **BEAR CASE first:** Submicro W5 = Minute (i) ended at **7434.50** (zone-top sweep, 4.00 under the 7438.50 ceiling; the Sunday–Monday climb overlaps like an ending wedge). Today's flat 7434.50 / 7386.50 / 7431.25 / 7383.00 is only **(A) of Minute (ii)** (Lesson #16: a (ii) needs at least 0.236 = **7313.50**). Price is now in the **(B) zone** 0.618–0.786 of (A) = **7414.75 → 7423.50** (13:50 high 7421.50, also the Minute box 7421.25). **(C)** from a (B) near 7421.50: (C) = (A) ~**7370.00**, 1.618 × (A) ~**7338.25**; normal (ii) 0.382 **7238.75** / 0.5 **7178.50**. First signs: 10m close < 7383.00, then < W4 **7346.75** (owner's end-confirm line).
- **Owner count:** Submicro W5 still UP; it needs a new high above 7434.50, with room only to 7438.75 (owner line). A 10m close above 7438.75 = owner's "count wrong" line → **owner to recount** (R3 would still pass, so it would be a degree question, not a broken rule).
- **Status: CANDIDATE. Nothing CONFIRMED.** Lines (10m closes): > 7434.50 W5 extending · > 7438.75 owner recount · < 7383.00 flat C extending / bear gains · < 7346.75 W5 end confirmed (owner confirms), Minute (ii) boxes on · < 7268.00 Submicro dead · < 6922.25 Minute dead.

### Flags
- Submicro card headline still "W5 end CANDIDATE 7383.75" all day although price ran 51 pts above it; the AI flagged CONFLICT in every read. — pending owner review
- Wave Reader AI FAILED 22:00 Sun → 08:13 AZ Mon (32 reads), through the 07:30 top. — pending owner review
- No bot Wave Reads from 12/18 13:40 to 12/21 07:40 (no Sunday-night read; 4th night). The 7354.50 low went unread. — pending owner review
- Bot writes into Wave-End Proposals column L (rows 17–21). — pending owner review
- Wave-read chart header in ESZ6 prices on the ESH7 chart (Lesson #19, still open). — pending owner review
- Sheet History tabs have no rows for the 12/19 Minute decision or today's 09:33 Submicro boxes. — pending owner review
- Log PR merge held: price inside the E26 zone at 14:25 (owner rule 12/12). Run 20 PR #975 was also held; this PR carries Runs 20 + 21. — pending owner review

### Waiting for Brian
1. **Count:** is 7434.50 the Submicro W5 / Minute (i) top (bear case: today's flat = (A) of (ii), (B) now 7414.75–7423.50), or is W5 still running to 7438.75? — pending owner review
2. **Card:** move the Submicro W5 end candidate off 7383.75 (to 7434.50, or "running, high so far 7434.50"). — pending owner review
3. **Proposal:** bot notes go in column K/J, never L (5 rows blocked from grading). Yes or no. — pending owner review
4. Carried from Friday: the 3 weekly proposals (proposer every 10m bar day and night; Lessons row 19; no wave 2 / (ii) until 0.236 — now 2 resolved cases + today's open one); rows 18, 16, 17, 12; Lesson #14 rule 3; Run 9 wording; PR #940 (superseded, open). — pending owner review

---

## 2026-12-18 (Fri) — Run 20 (scheduled, 14:23 AZ) + weekly one-pager

**Data:** wave-read-inputs since 12/17 21:00Z (24 closed 10m bars 10:20 → 14:10 AZ, 15 events, no more pages). Archive 10m 11/18 → 12/18 13:50 (ESZ6 days +63.75). **Every price is March (ESH7)**; the owner anchors are stored ESZ6 (−63.75). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from the Minute (0) 6922.25, 10m from 12/17 18:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#20, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: 7 bot Wave Reads (07:37 → 13:40), **none between 12/17 13:37 and 12/18 07:37 (3rd night in a row)**; 4 new Wave-End Proposal rows (09:40, 10:40, 11:40, 12:37); new owner rows: Minute History (12/17 18:42 recount, 12/18 12:34 recount), Submicro History (12/18 11:30 W1–W5). Wave Reader AI: 48 saved reads today (1 REJECTED), **none 07:52 → 11:57 AZ** (the whole rally; gate UNKNOWN / WAVE_BUILD_FAILED ~10:40–12:30). Trader View at 14:27: **GO — Engines 3, 4 & 6 working** (price inside E26 zone 7335.25–7373.25).

**What happened since Run 19:** owner 12/17 17:45–18:42 (Wave Reader proposal): Minute (i) COMPLETE at **7276.75**, Minute (ii) down with Submicro A down (PR #956). The pullback stopped at **7218.50** (12/17 19:40; 0.16 of the rise), drifted up overnight, then the cash open ran: 10m close **7282.50** at 07:40–07:50 killed Minute (ii) and Submicro A; Submicro 1 **7292.75** (07:50), 2 **7268.00** (08:00), 3 **7360.00** (09:10), 4 **7346.75** (09:20), 5 **7383.75** (10:20). Pullback to **7348.50** (10:50, 1.75 above W4), then a sideways 7355–7379 drift (highs 7368.50, 7375.50, 7379.25). Owner ~11:00 on the Wave Reader's 10:57 proposal: "that was dead on" → Submicro W1–W5, W5 end CANDIDATE 7383.75 (PR #963, live 11:30). Owner 12:04: Minute (i) end ~7381 → **Minute (i) 6922.25 → 7383.75**, inner (3) 7276.75, (4) 7218.50, (5) 7383.75; Minute (ii) boxes 0.236 7274.75 / 0.382 7207.50 / 0.5 7153.00 / 0.618 7098.50 / 0.786 7021.00, hard limit 6922.25 (PR #965, live 12:34).

### Calls graded (since Run 19, 12/17 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 19 bear case: 5 up done at 7276.75, (ii)/(B) to 7141 / 7099 / 7057 | Minute | CANDIDATE | **WRONG** — closes < 7241.25 / 7233.25 came (16:00–16:20), but the low was 7218.50 (0.16 deep), then +165 | — | CLOSE / OVERNIGHT | too early (inner (3) called the end) |
| 2 | Learner Run 19 up line: 10m close > 7280.50 that holds = 5th extending; next 4h lower high 7366 | Minute | CANDIDATE | **RIGHT** — 07:40 close 7282.50; ran through 7366 to 7383.75 | — | OPEN | none |
| 3 | Learner Run 19 degree flag: a 354-pt five is Micro / Minute (i), not Submicro | Minute | flag | **RIGHT** — owner relabelled it Minute (i) at 17:45 | — | — | none |
| 4 | Owner / Wave Reader 12/17 17:50–18:42: Minute (i) end 7276.75, (ii) + Submicro A down | Minute / Submicro | CANDIDATE | **FAILED** 12/18 07:50 (10m close 7282.50) | (ii) only 0.16 | OPEN | too early — 7276.75 was inner (3) |
| 5 | Bot read 07:37: Submicro A low 7218.50, B c? 7273.75, C down next (7215.50 / 7199.75 / 7179.50) | Submicro | CANDIDATE | **WRONG** 13 min later (close 7282.50) | — | OPEN | one wave behind |
| 6 | Bot read 08:38: Minute (ii) expanded flat, B 1.64 × A, "C down next if 7314 holds" | Minute | CANDIDATE | **WRONG** — 7314 broke at 08:30, ran to 7383.75 | B 1.64 × A | OPEN | kept a dead count alive with a new shape (L#3 spirit) |
| 7 | Bot row 09:40: Submicro W3 APPROACH 7361.75 at the 1.618 × W1 box 7359.75 | Submicro | CANDIDATE | **LATE** — owner W3 7360 (09:10), W4 7346.75 (09:20); the 09:30 bar had already closed 7367.50 | W3 1.62 × W1 | OPEN; box + E26 zone (L#17 spot) | late (30 min, after W4) |
| 8 | Bot row 10:40: "Intermediate W1" APPROACH 7383.75 at 0.382 box 7385.75 | Intermediate (owner: Minute) | CANDIDATE | **HOLDING 4 h** (no close above; pullback 7348.50) — open | — | MIDDAY | wrong degree (owner calls it Minute (i)) |
| 9 | Wave Reader 10:57 proposal: Submicro W1–W5, W5 end CANDIDATE 7383.75 → owner "dead on" | Submicro | CANDIDATE | **HOLDING 4 h** — highs since 7379.25; no close < W4 7346.75 yet | W5 0.65 × W1 (box 0.618 = 7381.75) | MIDDAY; 2.00 past the box; E26 zone top 7373.25 | none — **first bot wave end Brian took before calling it himself** |
| 10 | Bot rows 11:40 / 12:37: Submicro W5 APPROACH → REACTION 7383.75 (lower high 7368.50) | Submicro | CANDIDATE | **HOLDING** — open | — | MIDDAY | APPROACH row 80 min after the high |
| 11 | Owner 12:04 / PR #965: Minute (i) end 7383.75, (ii) boxes | Minute | CANDIDATE | **HOLDING 4 h** — open | (i) = 461.50 | — | none |
| 12 | Wave Reader AI overnight (00:00–07:30): Minute REACTION at 7276.75; change-my-mind "close > 7276.75 = (i) not done" | Minute | CANDIDATE | REACTION **wrong**; change-my-mind **RIGHT**, and the 07:52 EMERGENCY read came one bar after the break with "(i) still running" as rank 1 | — | OVERNIGHT | none (stand-down worked as P16 says) |

Totals: 2 owner/Learner end calls failed (7276.75), 3 bot reads wrong or late, 1 Learner up line right, 1 degree flag right, 4 calls on 7383.75 holding (unconfirmed).
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. **L#3:** bot 08:38 re-shaped the dead (ii) into a 1.64 × A flat B instead of recounting — one case. L#8 bear case first ✓ (AI, bots). **L#16 ✓** — nobody called the 7218.50 dip a finished (ii) a-b-c. **L#17:** two box + zone spots today (09:10: 1.618 box 7359.75 inside E26 zone; 10:20: W5 0.618 box 7381.75 at zone top 7373.25 + Minor 0.786 7378 + Intermediate 0.382 7385.75) — first one proposed 30 min late, second one 20 min (wrong degree) / 37 min (Wave Reader). **L#18 ✓** — the Wave Reader counted 1–5 itself from the candles. **L#19:** the wave-read chart header still prints ESZ6 numbers (7320 / 7283 / 7172.25) on the ESH7 chart.

### Wave-End Proposals
- Column L: row 14 (09:40, Submicro W3 7361.75) graded **LATE**. Rows 15–17 (7383.75) not resolved yet — left blank / open. **Row 17 column L already holds a bot note** ("Proposed by bot read #475; owner yes/no pending"), so the Learner cannot grade it there. — pending owner review
- Wave ends since Run 19: **6** — (4) 7218.50 (12/17 19:40), 1 7292.75, 2 7268.00, 3 7360.00, 4 7346.75, 5 / (i) 7383.75. NO proposal row: 4 (7218.50 overnight, 1, 2, 4).
- Hit rate, all rows (13 resolved): RIGHT 0 / EARLY 9 / LATE 4 / WRONG 0; 3 open. Minute 0/3 · Subminute 0/1 · Micro 0/3 · Submicro 0/6. By wave: C 0/7, B 0/2, W2 0/1, W3 0/3; W5 0/0 (3 open).
- **Headline (called before Brian / all wave ends): 2 / 6 today** (7383.75 on time via the Wave Reader + row 15; 7360 late) — **2 / 22 since 12/09.** First non-zero day.

### Repeat-miss count
too early 22 → **24** (owner + Learner (i) end 7276.75; row 19 pending) · late at a box + zone spot (L#17): 12/16 ×3, 12/18 ×2 → **5** (L#17 covers it; root cause = reads run hourly at :37/:40, not every 10m bar) · overnight wave reads missing: **3 nights in a row** (no read saw the 7218.50 (4) low) · dead count re-shaped instead of recounted: 1 (watch) · RULE BREAK extreme at break bar 7/7 (row 18 pending). No new Lessons Learned row (every repeat is covered by an owner lesson or a pending row).

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute (i) inner | (3) vs (1) / (5) vs (1) | **2.34 / 1.51** | (1) 6948.75 → 7058.50 = 109.75; (3) 7019.50 → 7276.75 = 257.25; (5) 7218.50 → 7383.75 = 165.25 (3 extended) |
| Minute (i) inner | (2) / (4) depth | 0.35 of (1) / **0.23 of (3)** | 7019.50; 7218.50 |
| Minute | (i) total | 461.50 = 0.80 of the Primary 4 C leg | 6922.25 → 7383.75; 4h: tagged the 0.786 retrace 7377.93 |
| Submicro (in (5)) | 2 / 3 / 4 / 5 | 2 **0.44** · 3 **1.62 × W1** · 4 **0.14 of W3** · 5 **0.65 × W1** | W1 7236 → 7292.75 = 56.75; W3 92.00; W4 13.25; W5 37.00 |
| Note | ES W4 depth | Submicro 0.34 (12/16) · 0.14 (12/18) · Minute (4) 0.23 | 2 of 3 under the 0.236 minimum — Lesson #6 would have blocked real ends (watch, 3rd case after Micro ④ 0.233) |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the rise from 6922.25 broke every lower high from 7502 and tagged the **0.786 retrace of the Primary 4 C leg (7377.93)** with a 7383.75 wick; the last 4h bars are small, under that line. Intermediate 0.382 7385.75 sits 2 above the high.
- **Rules:** Minute (i): (2) 7019.50 > (1) start ✓; (3) longest ✓; (4) 7218.50 > (1) top 7058.50 ✓. Submicro 1–5: W2 > W1 start ✓, W4 7346.75 > W1 top 7292.75 ✓, W3 not shortest ✓. Nothing broken → **no recount.** Flag: owner (4) low 7218.50 vs Submicro W1 origin 7236.00 — two starts for the 5th wave. — pending owner review
- **BEAR CASE first:** (i) ended at 7383.75 and (ii) has started as a flat: a 7348.50, b 7379.25 (0.88 of a), c down next — c = a **7344.00**, 1.272 × a **7331.00** (under the E26 zone bottom 7335.25). **Lesson #16:** a small a-b-c to ~7331–7344 would be only (A) of (ii) — (ii) needs at least 0.236 (7274.75), normally 0.382 **7207.50** to 0.5 **7153.00**; then (B), then (C) into that zone. Bigger bear: the whole rise is a B at 0.80 of the C leg and Primary 4 is not over — only on a 10m close < 6922.25.
- **Up alternative:** the W4 was very shallow (0.14) and the pullback held 1.75 above it; a 10m close > 7383.75 = W5 / (i) still extending → W5 boxes 7403.50 (= W1) / 7423.50, cap 7438.75.
- **Status: CANDIDATE. Nothing CONFIRMED.** End confirm: 10m close < W4 7346.75 (owner confirms). Not done: 10m close > 7383.75. Count dead: 10m close < W2 7268.00 (Submicro) / < 6922.25 (Minute, owner recounts).

### Flags
- No overnight wave reads 12/17 13:37 → 12/18 07:37 (3rd night). The (4) low 7218.50 went unread. — pending owner review
- Wave Reader AI saved no reads 07:52 → 11:57 AZ, the whole 1–5 rally (WAVE_BUILD_FAILED / gate UNKNOWN). — pending owner review
- Wave-End Proposals row 17: the bot wrote its note into column L (the Learner's grade column). — pending owner review
- Wave-read chart header in ESZ6 prices on the ESH7 chart (Lesson #19, still open). — pending owner review
- Log PR merge: Trader View showed GO at 14:27 (price in zone, owner rule 12/12) — merged only once it shows WAIT. — pending owner review

### WEEKLY ONE-PAGER (12/14 – 12/18)
**Calls by degree** (owner + Learner + bots: wave ends and key lines)
| Degree | Made | Held / right | Failed / wrong | Open |
|---|---|---|---|---|
| Minute | 9 ((ii) end 7052.50; Run 16 + 17 bear; 12/15 hard limit 6961.75; Run 18 (B) bear; Run 19 bear; Run 19 up line; (i) end 7276.75; (i) end 7383.75) | 3 (two bear cases, Run 19 up line) | 5 | 1 (7383.75) |
| Micro | 4 ((A) 7196.75; (B) 7038.75; (C) 6922.25; Run 16 up case) | 2 ((A), (C) = Primary 4 end, 3 days) | 2 | 0 |
| Submicro — owner pivots | 17 (12/14 a/b; 12/15 a-b-c up, A, B, C; 12/15 (C) 6957.50; 12/16 1/2/3/4; 12/18 1/2/3/4/5) | 14 | 2 (C 6984.50, (C) 6957.50) | 1 (W5 7383.75) |
| Submicro — bot / engine / AI end calls | 13 (RULE BREAK rows 12/14–15 ×4; W3 ends 7202.75 / 7240 / 7253.75; AI 7103.25; 12/18 C-down ×2; row 14; rows 16–17 + 10:57) | 0 | 11 (9 early or wrong, 1 late, 1 kept a dead count) | 3 (7383.75) |

**Wave-end proposal score:** called before Brian **2 / 18** wave ends this week (both 12/18: 7383.75 on time, 7360 late) · rows this week: right 0 / early 7 / late 4 / wrong 0 / open 3.

**Top repeat mistake — calling the end one swing too early inside a wave that is still running.** Example: 12/17 the owner and the Learner called Minute (i) done at 7276.75; it was only inner (3). The pullback was 0.16 deep (well under the 0.382 a wave 2 needs) and price ran +165 to 7383.75. Same family: 5 Submicro W3-end calls on 12/17, all EARLY.

**Ratio changes:** first textbook W3 this month (Submicro 1.62 × W1); Minute (i) inner (3) extended 2.34 × (1); ES wave 4s shallow (0.14 / 0.23 / 0.34); zigzag (C) 1.28 × (A) (12/16) vs flat Cs 2.5–3.6 × A (earlier).

**Proposed for Brian (yes / no):**
1. **Proposer checks every closed 10m bar, all day and all night** (not the hourly :37/:40 read), and a missing read is an alarm. Evidence: 3 nights with no read (12/15–18; 6922.25 and 7218.50 lows unread); today's two box + zone turns were proposed 30 and 20–37 min late; 4 of 4 timed rows this week were LATE. — pending owner review
2. **Lessons Learned row 19** (past the last box: no wave-end row from swing highs alone; wait for a 10m close below the last higher low). Evidence: 5 EARLY W3-end calls 12/17, plus the 7276.75 (i) end that failed 12/18. — pending owner review
3. **No wave 2 / (ii) is live until it reaches at least 0.236 of the wave before** (until then the old wave is "maybe still running"). Evidence: 7276.75 → 7218.50 was 0.16 and failed; 12/17's (ii) bear case was built on it. — pending owner review

### Waiting for Brian
1. **Count:** 5th wave start — Minute (4) 7218.50 or Submicro W1 origin 7236.00? And is (i) done at 7383.75 (confirm on a 10m close < 7346.75)? — pending owner review
2. The 3 weekly proposals above: yes or no. — pending owner review
3. Carried: Lessons Learned rows 18, 16, 17, 12; Lesson #14 rule 3 strict; Run 9 wording; PR #940 (superseded, still open). — pending owner review

---

## 2026-12-17 (Thu) — Run 19 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/16 21:00Z (24 closed 10m bars 10:20 → 14:10 AZ, 21 events, no more pages). Archive 10m 11/18 → 12/17 13:50 (ESZ6 days +63.75). **Every price is March (ESH7).** Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from Micro (A) start 12/13, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#20, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: 8 bot Wave Reads (12/17 07:37 → 13:37), **none between 12/16 13:39 and 12/17 07:37 (2nd night in a row)**; 2 new Wave-End Proposal rows (08:37, 12:42); no new owner rows since the 12/16 W3 close. Wave Reader AI: 65 saved reads today (1 FAILED). Trader View WAIT at 14:25 (not at a zone).

**What happened since Run 18:** Submicro (4) low held at **7019.50** (12/16 14:00), 1.75 above the W1-top hard limit 7017.75. Then a steady climb overnight (7089.75 at 23:20, 7124 at 02:40, a 7124–7130 ceiling under the owner zone top 7130 until 07:20, pullback low 7100.50 at 06:50), and a strong cash open: 07:30–08:10 ran 7120 → **7202.75**, then higher highs 7240.00 (10:00), 7253.75 (11:30), 7262.00 (13:00) and **7276.75** (14:00 bar; closed 7260.00, back under the owner zone bottom 7268). Rise from the Primary 4 end 6922.25 = **354.50 pts = 0.61 of the 7502 → 6922.25 fall**. PR #940 (owner W3 close 7056 + W4 boxes) is **still not merged**, so the live card showed "Submicro W3 UP developing" all day, with every box behind price.

### Calls graded (since Run 18, 12/16 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 18 bear case: rise = (A); (B) 6973.25–6950.75, then (C) | Minute | CANDIDATE | **WRONG** — no (B); the 7019.50 low held and price ran +257 | — | CLOSE / OVERNIGHT | none (bear case shown first, as required) |
| 2 | Learner Run 18 owner count: W4 low 7019.50 at the 0.382 + W1 top; W5 targets 7078.50 / 7115 | Submicro | CANDIDATE | **RIGHT** — W4 held; both targets hit overnight; W5 ran far past (7276.75) | W4 0.34 of W3 | CLOSE | targets short (extended 5th) |
| 3 | Owner W3 close 7056 + W4 boxes, hard limit 7017.75 (12/16 14:30, PR #940) | Submicro | CANDIDATE | **HELD** — W4 ended 7019.50, 1.75 above the hard limit; 7056 passed 12/16 19:00 | — | CLOSE | none — but the card never went live (PR open), so every reader used the old W3 card |
| 4 | Engine A14 / bot row: W3 end 7202.75 (08:25 / 08:37) | Submicro | CANDIDATE | **EARLY** — 10m closes above from 09:00 | W3 2.66 × W1 at call | OPEN; zone bottom 7186, Minute 1.0 7196.75 | too early — wave past its last box |
| 5 | Engine A14: W3 end 7240.00 (10:00) | Submicro | CANDIDATE | **EARLY** — 7253.75 at 11:30 | — | MIDDAY | same |
| 6 | Engine A14 / bot row: W3 end 7253.75 (11:45 / 12:42); bot lean "(v) done 7253.75" | Submicro | CANDIDATE | **EARLY** — closes above 12:50; 7262, 7276.75 | W3 3.19 × W1 at call | MIDDAY | same |
| 7 | Wave Reader AI 02:21–02:31: APPROACH at 1.618 7103.25 + zone mid 7106 (P11 confluence) | Submicro | CANDIDATE | **EARLY** — ran to 7124 in 20 min | — | OVERNIGHT | same |
| 8 | Wave Reader AI 05:00–07:00: "7129.50 ceiling at zone top 7130 may be the W3 top" (flag only) | Submicro | flag | **WRONG** — the 07:30 bar broke it | — | OVERNIGHT / OPEN | none (worded as a flag) |
| 9 | Wave Reader AI rest of day: "past every published box, no NEXT row → no wave-end view" | all | NONE | silent while price reached Minor 0.618 (7280.50, 3.75 away) + zone bottom 7268 at 14:00 | — | CLOSE | **Lesson #18** (count it yourself) not applied |
| 10 | Micro (C) end 6922.25 / Primary 4 end (owner 12/16) | Micro / Primary | CANDIDATE | **HOLDING 43 h**; 4h staircase from 7502 broken (above 7126 and 7196.75) | (C) 1.28 × (A) | — | none |

Totals: owner W3 close + W4 held; owner 6922.25 holding; Learner owner-count targets hit; Learner bear case wrong; 4 bot/engine/AI W3-end calls EARLY.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 ✓. L#8 bear case first ✓. **L#17**: the only live fib + zone spot (Minor 0.618 7280.50 / zone bottom 7268) came at 14:00 with no alert — 7276.75 is 3.75 from the box, just outside the 3.00 band, and the bar closed back under 7268. **L#18** missed by the AI most of the day. **Row 12 (wrong degree)**: a Submicro "W3" of 328 pts (3.4 × W1) is bigger than the Micro (C) it follows.

### Wave-End Proposals
- Column L: rows 12 (7202.75) and 13 (7253.75) graded **EARLY**.
- Wave ends with NO proposal row: **1** — Submicro (4) low 7019.50 (12/16 14:00, not labelled by the owner yet; the card never left "W3 developing").
- Hit rate, all rows (12 resolved): RIGHT 0 / EARLY 9 / LATE 3 / WRONG 0. Minute 0/3 · Subminute 0/1 · Micro 0/3 · Submicro 0/5. By wave: C 0/7, B 0/2, W2 0/1, W3 0/2.
- **Headline (called before Brian / all wave ends): 0 / 1 today; 0 / 16 since 12/09.** (12/16 W3 7056: bot text came before Brian but no row.)
- **Repeat 3+ → appended Lessons Learned row 19 (PROPOSED BY LEARNER, pending owner review):** W3 end proposed at every swing high of a wave already past its last box — 5 times today, all EARLY. Default: past the last box, use the next degree's boxes + owner zones as end rungs, and write a row only after a 10m close below the last higher low.

### Repeat-miss count
too early 17 → **22** (5 W3-end calls today; new row 19) · RULE BREAK extreme at break bar 7/7 (row 18 pending) · ES flat C legs past 2.5 × A 4 of 4 (row 16 pending) · overnight wave reads missing: **2 nights in a row** (12/15–16, 12/16–17) — proposer default from Run 18 still pending · wrong degree: +1 (Submicro W3 328 pts; row 12 pending) · owner card not live because its PR is open: 1 (PR #940; watch).

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Submicro | 4 depth (final) | **0.34 of 3** | 7056 → 7019.50; W1 top 7017.75 held by 1.75 |
| Submicro | 5 vs 1 / vs 3 (so far) | **2.69 / 2.40** | 7019.50 → 7276.75 = 257.25 (extended 5th) |
| Submicro (card reading) | W3 vs W1 (so far) | 3.43 | 6948.75 → 7276.75 = 328.00 (past the 1.618 cap by 173.50) |
| Note | 2 vs 4 alternation | 2 deep (0.72) / 4 shallow (0.34) | held |
| Primary 4 C leg | retrace by the rise | **0.61** | 7502 → 6922.25 = 579.75; rise 354.50 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the lower-high staircase from 7502 is broken (closes above (B) 7126 and the Micro (A) start 7196.75): first higher high since 12/02. Supports 6922.25 as the Primary 4 end CANDIDATE. Price sits at 0.61 of the last fall, at the owner zone bottom 7268.
- **Rules:** owner Submicro 1–5 (6922.25 / 7017.75 / 6948.75 / 7056 / 7019.50 / 7276.75): R1 ✓ (2 above the start), R2 ✓ (4 above the W1 top by 1.75), R3 ✓ (3 longer than 1). Nothing broken → no recount.
- **BEAR CASE first:** 5 waves up are complete or nearly (extended 5th) at Minor 0.618 7280.50 + zone bottom 7268; the 14:00 bar wicked 7276.75 and closed 7260 back under 7268. Then a wave (ii) / (B) down: 0.382 **7141.25** / 0.5 **7099.50** / 0.618 **7057.75** of 6922.25 → 7276.75. First sign: 10m close < 7241.25, then < 7233.25 (last higher lows). Bigger bear: the rise is a B at the 0.618 of the C leg and Primary 4 is not over — needs a 10m close < 6922.25.
- **Lesson #16:** the rise is 5 waves, not an a-b-c (as a-b-c the c would be 3.43 × a, too long). The degree above (Minor 1 / Intermediate (1)) is not finished → this whole rise is wave 1 (or (A)) of Minor 1; the next leg is a pullback, then more up.
- **Degree flag (P15, row 12):** a 354-pt five from 6922.25 looks like Micro or Minute (i), not Submicro. Owner to say.
- **Status: CANDIDATE. Nothing CONFIRMED.** Kills (10m close): < 7017.75 (Submicro count wrong) · < 6948.75 · < 6922.25 (P4 end void, owner to recount). Up: a 10m close > 7280.50 that holds = the 5th still extending; next 4h lower high 7366.

### Flags
- PR #940 (owner W3 close 7056 + W4 boxes) still open after 24 h; the cards showed the old W3 card all day and every reader judged against boxes 170 pts behind price. — pending owner review
- No overnight wave reads 12/16 13:39 → 12/17 07:37 (2nd night). — pending owner review
- Log PR #941 (Run 18) was held; this run merges it and adds Run 19. — pending owner review

### Waiting for Brian
1. **Count:** is 7276.75 the end of the 5 up from 6922.25 (Submicro 5, extended), and is the whole rise really Submicro, or Micro / Minute (i)? — pending owner review
2. **PR #940:** merge (W3 7056 / W4 7019.50), or replace with your new count. — pending owner review
3. **Lessons Learned row 19** (past the last box: no wave-end row from swing highs alone; use next-degree boxes + zones; wait for a 10m close below the last higher low): yes or no. — pending owner review
4. Carried: proposer checks every closed 10m bar overnight (Run 18); rows 18, 16, 17, 12; Lesson #14 rule 3 strict; Run 9 wording. — pending owner review

---

## 2026-12-16 (Wed) — Run 18 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/15 21:00Z (24 closed 10m bars 10:20 → 14:10 AZ, 26 events, no more pages). Archive 10m 11/15 → 12/16 14:00 (first call 502, retry after 60 s OK; ESZ6 days +63.75). **Every price is March (ESH7)**; owner ESZ6 in brackets. Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from 12/09, 10m from 12/15 16:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS #1–#20, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: 10 bot Wave Reads (12/16 07:37 → 13:37), **none between 12/15 13:37 and 12/16 07:37**; 3 Wave-End Proposal rows (07:37). Wave Reader AI: 86 saved reads today (7 REJECTED; 1 trade-wording line removed by the guard at 12:00).

**What happened since Run 17:** owner 12/15 16:08 set Submicro (C) end CANDIDATE 6957.50 → broken on the 16:30 close. Low **6922.25** at 18:40 (12/15) [6858.50] = 1.272 × (A) box 6925.00, inside owner zone 6892–6944. Owner 06:15–06:17: Micro (A) 7038.75 / (B) 7126.00 / **(C) END CANDIDATE 6922.25** (C 1.28 × A); later Primary 4 end = 6922.25, Minute (i) / Minor 1 up from it. Rise: 1 **7017.75** (02:30) → 2 **6948.75** (09:10) → 3 **7058.50** (11:50; owner **7056**) → pullback low **7019.50** (14:00, close 7038.25).
**Owner 14:30 (live):** "close wave 3 at 7056, create fibs for wave 4, asap" → passed to the Recorder: **PR #940** (HOTFIX, not merged): Submicro W3 end CANDIDATE 7056.00 (feed 7058.50); W4 boxes 0.236 7030.75 / 0.382 7015.00 / 0.5 7002.50 / 0.618 6989.75 / 0.786 6971.75; hard limit = W1 top 7017.75 (10m close below = count wrong). Sheet Submicro History rows 90–102 appended.

### Calls graded (since Run 17, 12/15 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 17 bear case: P-W4 not over; new low < 6957.50 confirms | Primary / Minute | CANDIDATE | **RIGHT** — low 6922.25 (12/15 18:40) | — | OVERNIGHT | none |
| 2 | Learner Run 17 Lesson #16: (B) zone 6934.75 → 6755.50 | Minute | CANDIDATE | low 6922.25 inside the zone (near 1.05 × (A) 6934.75); then +136 | — | OVERNIGHT | none so far |
| 3 | Owner Submicro (C) end 6957.50 (12/15 16:08) | Submicro | CANDIDATE | **FAILED** 20 min later (16:30 close 6955.25) | C 1.07 × A → 1.29 × A (A 158.00) | evening | too early (6th low called on this leg) |
| 4 | Owner Micro (C) end 6922.25 (12/16 06:17), then Primary 4 end | Micro / Primary | CANDIDATE | **HOLDING 19 h** — lows since 6955.00, 6948.75; high 7058.50 | (C) 1.28 × (A) | OVERNIGHT 18:40; 1.272 box 6925 (2.75 away); in owner zone 6892–6944 | none — first low on this leg that held |
| 5 | Bot / AI 09:37–11:40: P14 bear case, rise = B, C retest 6965–6927 | Submicro | CANDIDATE | **FAILED**: retest stopped 6948.75 (inside the zone) and price broke above 7017.75 | — | OPEN / MIDDAY | none (P14 retest came; it was wave 2) |
| 6 | Bot 12:40 / 13:37: (3) up from 6948.75; "W3 end 7058.50 proposed, owner asked" | Submicro | CANDIDATE | **HOLDING**: no higher high; W4 low 7019.50 held W1 top by 1.75; owner closed W3 at 7056 | W3 1.15 × W1 | MIDDAY | none — **first bot wave end proposed before Brian** (text only, no proposal row) |
| 7 | Wave Reader AI (86 reads) | all | CANDIDATE | REACTION from 04:01 AZ on; conflict flags right (dead cards 07:00–10:00); 12:00 read had trade wording removed by the guard | — | — | none |

Totals: Learner bear case right; owner 6957.50 failed in 20 min; owner 6922.25 holding; bot W3 end 7058.50 holding.
Lesson check: L#2/#4 CANDIDATE ✓. L#3 ✓. L#8 bear case first ✓. L#14 shape ✓ at 6922.25 (target + zone + reaction). L#16 ✓ applied by the bots. **L#17:** 6922.25 = box 2.75 from 6925 in an owner zone — no bot was running (no overnight reads). L#19 ✓ ESH7 everywhere in the bot rows.

### Wave-End Proposals
- Column L rows 9–11 (07:37: Micro (C) REACTION 6922.25; Submicro (C) and Minute/Minor RULE BREAK, extreme 6922.25) graded **LATE**: the extreme was right for the first time, but each row came 13–15 h after the low and after Brian's 06:15 chart.
- Wave ends with NO proposal row: **2** — Submicro 1 top 7017.75 (02:30) and 2 low 6948.75 (09:10; 0.723 of W1, 6.00 from the 0.786 box, outside the 3.00 band). W3 7056 was named in text before Brian, but no row.
- Hit rate, all rows (10 resolved): RIGHT 0 / EARLY 7 / LATE 3 / WRONG 0. Minute 0/3 · Subminute 0/1 · Micro 0/3 · Submicro 0/3. By wave: C 0/7, B 0/2, W2 0/1.
- **Headline (called before Brian / all wave ends): 0 / 3 today; 0 / 15 since 12/09.** (W3 7056: bot text came first — counts as 1 if it holds and the proposer writes rows.)
- Repeat 3+ → **PROPOSED default (pending owner review):** overnight wave ends get no proposal row in time — 7196.75 (12/14 01:00), 7126.00 (12/15 00:20), 7118.50 (06:10), 6922.25 (12/15 18:40; no overnight reads ran at all). Default: the proposer checks every closed 10m bar overnight too (not only the 2-hourly read), and a missing overnight read is an alarm.

### Repeat-miss count
too early 16 → **17** (owner 6957.50) · RULE BREAK extreme at break bar 7/7 (row 18 pending; today's rows named the true extreme because they were late) · ES flat C legs past 2.5 × A still 4 of 4 — row 16 pending; **today's zigzag (C) ended at 1.28 × A** (first counter-case, zigzag not flat) · **overnight wave end with no timely row: 4** → proposal above · real wave end 6.00 outside the 3.00 band: 2 (watch). No new Lessons Learned row (process default, not a wave lesson).

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Micro | (C) vs (A) | **1.28** | (A) 158.00; (B) 7126.00 → 6922.25 = 203.75 (zigzag; (B) 0.55) |
| Submicro | 2 depth | **0.723 of 1** | 1 = 95.50 (6922.25 → 7017.75); 2 → 6948.75 |
| Submicro | 3 vs 1 | **1.12** (owner 7056) / 1.15 (feed) | 107.25 / 109.75 — not extended |
| Submicro | 4 depth so far | 0.34 of 3 | 7056 → 7019.50; W1 top 7017.75 held by 1.75 |
| Note | alternation | 2 sharp/deep (0.72) vs 4 shallow so far | holds |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the lower-high staircase from 7502 ended at 6922.25, 39.50 under the Nov low 6961.75; the last 4h bars are a strong up bar. First break of the staircase needs > 7126.00 ((B)).
- **Rules:** R1–R3 pass for (1)-(2)-(3)-(4). R3: W3 (107.25) > W1 (95.50). Nothing broken → no recount.
- **BEAR CASE first:** the rise is 3 waves (a 7017.75 / b 6948.75 / c 7056, c = 1.12 × a) and only 0.23 of the 7502 → 6922.25 fall. **Lesson #16:** if that a-b-c is done, the degree above (Minute (i)) is not → call it **(A)**; **(B) zone** 0.618–0.786 of 6922.25 → 7056 = **6973.25 → 6950.75**; **(C)** = (A) from the (B) low (~7085–7108). Bear for the count: a 10m close < 7017.75 (W4 into W1).
- **Owner count:** Submicro W4 down, low so far 7019.50 at the 0.382 box (7015.00) and W1 top; 14:00 bar closed back up 18.75 off the low. W5 targets: 0.618 × W1 → ~7078.50; = W1 → ~7115.
- **Status: CANDIDATE. Nothing CONFIRMED.** Kills (10m close): < 7017.75 (impulse wrong); < 6948.75 (Submicro dead); < 6922.25 (Micro (C) end void, owner to recount).

### Flags
- No overnight wave reads 12/15 14:37 → 12/16 07:37 (8 runs missing); the 6922.25 low went unread. — pending owner review
- Wave-read chart draws ESZ6 card levels (1.272 7006.50, 1.618 7039.50) on the ESH7 axis (Lesson #19 bug, still open). — pending owner review
- Trader View Engine 3 submicroContext showed "count broken (10m close beyond 6922.25)" with price at 7040 — looks like a basis bug. — pending owner review
- Log PR merge held: Trader View showed "GO — Engines 3, 4 & 6 working" at 14:28 (owner rule 12/12). — pending owner review

### Waiting for Brian
1. **PR #940 (W3 close + W4 boxes):** 7056 is not a printed high (11:50 bar 7058.50; 13:00 bar 7056.25). Keep 7056 at the 11:50 bar? Then reviewer + merge when Trader View shows WAIT. — pending owner review
2. **Proposer default:** check every closed 10m bar overnight for wave ends; a missing overnight read = alarm. Yes or no. — pending owner review
3. Lessons Learned row 18 (RULE BREAK rows: no extreme until the ~2 h reaction) and Friday's proposals (row 16 — ES flat Cs 4 of 4 past 2.5 × A, but today's zigzag C ended at 1.28 × A; row 17): yes or no. — pending owner review
4. Carried: Lessons row 12, Lesson #14 rule 3 strict, Run 9 wording. — pending owner review

---

## 2026-12-15 (Tue) — Run 17 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/14 21:00Z (24 closed 10m bars 10:20 → 14:10 AZ, 17 pivot events, no more pages). Archive 10m 11/15 → 12/15 13:50 (ESZ6 days +63.75 to March). **Every price in this entry is March (ESH7)** — Lesson #19, one contract; owner ESZ6 numbers in brackets. Charts drawn in /tmp and checked by eye: 4h from 11/15 (archive start), 30m from Minute (0) 11/20, 10m from 12/14 12:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS incl. #16, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES) **plus owner Lessons #17–#20 and Example 11 from open PR #900** (taught today 12:35–12:47). Projects tool OK. Sheet: 15 bot Wave Reads (12/14 14:09 → 12/15 13:37); 3 Wave-End Proposal rows (08:37). Wave Reader AI: 64 saved reads today (1 FAILED, 3 REJECTED). Held log PR #855 (Runs 15 + 16) merged this run (Trader View WAIT, E26 alarm false).

**What happened since Run 16:** owner set Micro (B) end CANDIDATE **7038.75** (12/14 14:00 wick). Overnight up a-b-c: a **7089** → b **7058.75** → c **7126.00** (00:20; Micro (C) 0.618 box 7126.25, zone top 7130). Then down: A **7077.25**, B **7118.50** (06:10), C fell through 7038.75 on the 08:00/08:10 closes, lows 7007.00 → 6992.25 → **6984.50** (11:50; 2.618 × A box 6990.75, zone bottom 6988), bounce to 7022.75 (zone mid 7011 passed). Owner 13:11 recount: **Minute (i) 6961.75 → 7502.00** [6898 → 7438.25], (ii) NOT done, hard limit 6961.75 (PR #901, open). Then the 13:50 bar fell 6987.25 → **6957.50** and **closed 6958.50 — 3.25 under 6961.75**. Next closes 6971.75, 6967.00. Gate OK (owner removed the stop line 12/14 15:03).

### Calls graded (since Run 16, 12/14 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 16 up case: 7038.75 = Minute (ii) low / end of expanded-flat Micro (B); (C) targets 7180.25 / 7218.75 | Micro | CANDIDATE | **Pivot RIGHT** (rally to 7126.00, +87); (C) targets **not reached**; low broke 12/15 08:10 | (B) 1.12 × (A) | CLOSE wick; E18 BUY 7051.75 swept | too early (5th low call on this leg) |
| 2 | Learner Run 16 bear case: decline is not a wave (ii); close < 7046.25 confirms, then 6962.75 | Minute | CANDIDATE | **RIGHT**: 08:10 close through 7046.25; 13:50 close 6958.50 through 6962.75 | — | OPEN / CLOSE | none |
| 3 | Owner Micro (B) end 7038.75 (12/14 ~15:00) | Micro | CANDIDATE | **HELD 18 h**, then **FAILED** 12/15 08:10 | — | OVERNIGHT held; OPEN broke | too early |
| 4 | Owner (after the fact, 12:35–12:45): up a-b-c 7089 / 7058.75 / **7126.00** | Submicro | label | all three **HELD** as pivots | c 1.34 × a | OVERNIGHT 00:20; box 7126.25 + zone top 7130 | none — but **no bot proposed 7126** (02:22 read: "missed by 0.25 … no proposal, C only 0.62 × A") → Lesson #17 |
| 5 | Owner (after the fact): down A 7077.25 / B 7118.50 / **C 6984.50** | Submicro | label | A, B **HELD**; C **FAILED 2 h later** (13:50 close 6958.50) | C 2.75 × A at 6984.50 → **3.30 × A** at 6957.50 | MIDDAY 11:50; 2.618 box 6990.75 + zone bottom 6988; reaction to zone mid 7011 came (7022.75) | too early on the hold (the reaction part of Lesson #17 was right) |
| 6 | Owner 13:11 Minute recount: (i) 6961.75 → 7502, (ii) NOT done, hard limit 6961.75 | Minute | CANDIDATE | **Hard limit closed through 40 min later** (13:50 close 6958.50, −3.25); closes since back above | (ii) 1.008 of (i) by wick | CLOSE; one heavy bar | rule line on a 4h double bottom — see count check |
| 7 | Bot reads overnight (8) + RTH (7) | all | CANDIDATE | Bear case first in every read; levels behaved as written. 08:37 → 13:37 said "count dead, owner to recount" ✓ | — | — | **silent proposer again**: no APPROACH at 7126 (00:20) or 6990.75/6988 (10:50, 11:50) |
| 8 | Wave Reader AI 14:01: Minute / Micro / Submicro DEAD, scanner W3 down CANDIDATE, wave-end view NONE | all | CANDIDATE | matches the picture | — | CLOSE | none; it did not name 6961.75 (PR #901 not live) |

Totals: Learner bear case right; Learner up case pivot right, targets missed; owner 7038.75 held 18 h then failed; owner a-b-c up and A, B down held; owner C 6984.50 failed in 2 h; owner 13:11 hard limit closed through in 40 min.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 no rescue ✓. L#8 bear case first ✓ (bots, AI). **Lesson #16** ✓ applied below. **Lesson #17** (new): both live examples were reached with no bot alert; on the 6984.50 one the reaction to the midline came, but the low did not hold. **Lesson #19**: bots still mixed bases (12/15 08:37 "Intermediate origin 6899.00" written as the next line while the 13:37 read gave 6962.75) — every bot read now carries both, which is error-prone.
RULE C1: gate OK all run (stop line removed by the owner). Trade outcomes still not in the Sheet → no with/without-gate win rate.

### Wave-End Proposals
- Column L: rows 6–8 (12/15 08:37, Minute / Micro / Submicro RULE BREAK, extreme 7014.75) graded **EARLY** — the leg ran to 6957.50.
- Wave ends since Run 16 with NO proposal row: **5** — Micro (B) 7038.75 (12/14 14:00), Submicro c 7126.00 (00:20), A 7077.25, B 7118.50 (06:10), C 6984.50 (11:50). Brian set all five (12/14 evening, 12/15 12:35–12:45).
- Hit rate, all rows (7 resolved): RIGHT 0 / EARLY 7 / LATE 0 / WRONG 0. Minute 0/2 · Subminute 0/1 · Micro 0/2 · Submicro 0/2. By wave: C 0/5, B 0/2; W2–W5 and A none proposed.
- **Headline (called before Brian / all wave ends): 0 / 5 today; 0 / 12 since 12/09.**
- Repeat: RULE BREAK rows naming the breaking bar's wick as the extreme — now **7 of 7 EARLY** (Lessons row 18, pending owner review). Silent proposer at fib-box + zone-edge turns — now covered by owner Lesson #17 (no new row).

### Repeat-miss count
too early 13 → **16** (Run 16 up case; owner 7038.75; owner C 6984.50 — L#2/#4/#14 cover it) · RULE BREAK extreme at break bar **7/7** (row 18 pending) · ES flat / C legs past 2.5 × A: **4 of 4** (2.52, 3.61, 2.67, now 3.30) — row 16 pending · double bottom as P14 C 3 (row 17 pending) · wrong degree 4+ (row 12 pending) · fib box at zone edge not proposed: 2 today → owner Lesson #17. **No new Lessons Learned row** (every repeat is covered by an owner lesson or a pending row).
Watch (not a row): on this falling leg every low called a wave end has failed — 7209.50, 7163.25, 7052.50, 7038.75, 6984.50 (5 of 5). In all five the 4h lower-high staircase from 7502 was unbroken.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Submicro | up a-b-c from 7038.75: b / c | b 0.60 of a · c **1.34 × a** | a 50.25 (→7089), b 7058.75, c 67.25 (→7126.00) |
| Submicro | down A-B-C from 7126.00: B / C | B **0.85** of A · C **2.75 × A** (owner) → **3.30 × A** to 6957.50 | A 48.75, B 41.25, C 134.00 → 161.00 |
| Micro | (B) depth | 1.12 × (A) at 7038.75 → 1.70 × (A) to 6957.50 | (A) 141.50 |
| Minute (owner 13:11) | (ii) depth | **1.008 of (i)** by wick · 1.006 by close | (i) 540.25; 7502 → 6957.50 = 544.50 |
| Note | ES C legs vs A | 2.52 · 3.61 · 2.67 · 3.30 | the textbook 1.0–1.618 band has not held once |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the whole rise 6961.75 → 7502 is now fully retraced: a 4h double bottom with the 11/20 Primary W4 low, the last 4h bar closing at its low. Lower-high staircase from 7502 intact (7366 → 7196.75 → 7126 → 7118.50 → 7034.25 → 7022.75).
- **Rules:** owner Minute (ii) hard limit 6961.75 (= Primary W4 low) broken on a 10m close by 3.25 (13:50), just outside the 3.00 band; closes since back above. R1 → **owner to recount.** Basis note: 6961.75 is the ESZ6 low + 63.75, not a March print.
- **BEAR CASE first:** 6961.75 → 7502 was 3 waves and the Primary W4 low did not hold → Primary W4 is not over (or a bigger flat). Confirms on more 10m closes < 6961.75 and a new low < 6957.50. Weakens > 7022.75 / 7034.25; dies > 7118.50.
- **Lesson #16:** the 3-wave rise 6961.75 → 7502 is done; the degree above is not finished (P-W4 low taken) → that rise = **(A)** of a bigger flat (owner's "Minor 1 (or A)", PR #901). **(B)** = the fall from 7502, now 1.008 × (A); expanded-flat (B) zone 1.05–1.382 × (A) = **6934.75 → 6755.50** (1.236 = 6834.25). **(C)** after (B): up, ≥ the 7502 area (C = 1.272–1.618 × (A) from the (B) low).
- **Up case (CANDIDATE):** 6957.50 = a sweep of the P-W4 low with closes back above (Lesson #14 shape). Must hold 6957.50; P14 applies (first bounce = B, retest = C) before any wave 1. Confirm: 5 up + 10m close > 7034.25, then > 7118.50; owner confirms.
- **Status: CANDIDATE. Nothing CONFIRMED.**
- **Levels (10m closes, March):** down 6961.75 (hard limit) → 6957.50 (low) → 6934.75 (1.05) → 6834.25 (1.236) → 6755.50 (1.382). Up 6984.50 / 6988 (zone bottom) → 7011 (mid) → 7022.75 / 7034.25 (lower highs, zone top) → 7118.50.

### Flags
- PR #901 (owner Minute card, hard limit 6961.75) and PR #900 (Lessons #17–#20) are still open; the hard limit was closed through before the card went live. — pending owner review
- The 6961.75 line is a translated ESZ6 low; check it on the March chart (Lesson #19) before calling R1 final. — pending owner review
- Sheet History tabs still have no 12/11, 12/14 or 12/15 owner rows. — pending owner review

### Waiting for Brian
1. **Recount:** 13:50 10m close 6958.50 is 3.25 under your new Minute hard limit 6961.75 (P-W4 low). Keep the count (inside tolerance), or (A)-(B)-(C) flat / P-W4 not over? — pending owner review
2. Lessons Learned row 18 (RULE BREAK rows: no extreme or must hold until the ~2 h reaction): now 7 of 7 EARLY. Yes or no. — pending owner review
3. Friday's proposals (row 16 reworded — now 4 of 4 ES C legs past 2.5 × A; row 17; proposer default when the count is dead): yes or no. — pending owner review
4. Carried: Lessons row 12, Lesson #14 rule 3 strict, Run 9 wording. — pending owner review

---

## 2026-12-14 (Mon) — Run 16 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 12/13 22:00Z (24 closed 10m bars to 14:10 AZ, 18 events, no more pages). Archive 10m 11/18 → 12/14 13:50 (each day keeps its own contract since #869: ESZ6 to 12/11, ESH7 from 12/13). **Every price in this entry is ESH7** (ESZ6 + 63.75). Run 15 used ESZ6; the cards show ESH7 since #859 / #864. Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from Minute (0) 7046.25, 10m from 12/10 22:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS incl. #16, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: still no History rows for the 12/11 or 12/14 owner counts (they are in owner-anchors: #858, #859, #867); 11 bot Wave Reads since Run 15 (09:40 → 14:09); 2 new Wave-End Proposal rows (14:09). Wave Reader AI: 97 reads today (42 FAILED 03:01–09:21, spend limit).

**What happened since Run 15 (09:40):** Owner recount 10:34–10:42: **Micro (A) 7055.25 → 7196.75** (12/14 01:00), Micro (B) down; inside it **Submicro a 7138.50** (03:00), **b 7194.00** (07:30), c down. Owner 11:09–11:43: **Minute (ii) end CANDIDATE 7052.50** (12/11 01:00) + NEXT (iii) boxes. Price: slide 7153 → 7066.00 (10:30), bounce 7115.00 (11:40), lower highs 7103 / 7101.75, then the 13:50 bar fell 7077.75 → 7049.00 and **closed 7049.75**, under the Micro (A) start 7055.25 and under 7052.50 → Micro + Submicro count VOID (owner rule: alert only, no stop). The 14:00 bar wicked **7038.75**, 7.50 under the stop line 7046.25 (= Minute (i) start 6982.50 ESZ6), and **closed 7069.50**. Last close 7064.50. Gate OK since 08:33 (no 10m close under 7046.25). Price is inside the E26 zone 7051.75–7097.75.

### Calls graded (since Run 15, 09:40 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 15 main: red (B) = expanded flat, a 7127.00 / b 7197.75, c down into 7134.50 → 7071.25 (2.0 × a), must hold 7053.75 | Submicro | CANDIDATE | **Shape RIGHT** (owner relabelled the same legs at 10:42: high = Micro (A) end, a-b-c down). **Must hold FAILED** 13:50 (close 7049.75); c ran to 7038.75 | c 2.51 × Run-15 a | MIDDAY / CLOSE; E26 zone bottom 7051.75 swept | too early on depth (flat C again past 2.0 × a) |
| 2 | Learner Run 15 bear case: new low under the P14 A, toward the 7046.25 hard limit; a close under 7046.25 kills | Minute | CANDIDATE | **RIGHT so far**: new low 7038.75; kill not fired (wick only) | — | CLOSE | none |
| 3 | Owner Micro (A) end 7196.75 (set 10:42) | Micro | CANDIDATE | **HELD** — no higher high; b 7194.00 failed under it | (A) 141.50 | OVERNIGHT 01:00; E18 SELL 7193.75 / zone top | none |
| 4 | Owner Submicro a 7138.50 / b 7194.00 | Submicro | CANDIDATE | both **HELD** as pivots | b 0.95 of a (regular flat) | OVERNIGHT / OPEN 07:30 | none |
| 5 | Owner Micro (B) hard limit = (A) start 7055.25 | Micro | rule | **Fired** 13:50 (close 7049.75) → VOID by the card rule. Note: a flat (B) may pass the (A) start (P1.4); (B) is now 1.12 × (A), a normal expanded-flat B | (B) 1.12 × (A) | CLOSE | flag, not a miss |
| 6 | Owner Minute (ii) end CANDIDATE 7052.50 (set 11:31) | Minute | CANDIDATE | **FAILED** 2 h 20 m later: close 7049.75 under it, new low 7038.75 | (ii) 1.016 of (i) by wick, 0.992 by close | CLOSE; E18 BUY 7051.75 swept 2× | too early (5th low called on this leg: 7209.50 → 7163.25 → 7052.50 → now 7038.75) |
| 7 | Bot reads 10:10 / 10:37: "(B) may end in the best zone 7122–7106" / "hold + close > 7083 → (B) ends deep" | Submicro | conditional | never fired / new lows | — | MIDDAY | none (conditional held back) |
| 8 | Bot read 11:38: "leans (B) ended at 7066.00" | Micro | CANDIDATE lean | **FAILED** 13:50 | — | MIDDAY | too early (worded CANDIDATE, no harm) |
| 9 | Bot read 14:09 + 2 proposal rows: RULE BREAK at the (A) start, owner to recount | Micro / Submicro | RULE BREAK | flag **RIGHT**; extreme **EARLY** (7038.75 ten minutes later) | c 2.67 × a | CLOSE | see proposals |
| 10 | Wave Reader AI 09:41: "red (B) down" label does not fit a rally above 7190.25; ladder stale | Submicro | CONFLICT | **RIGHT** — owner relabelled ~1 h later | — | OPEN | none (good catch) |
| 11 | Wave Reader AI 14:11: bear first, (ii) NOT_DONE, "a flat B may go below the A start (P1.4)", kill = close < 7046.25 | Minute / Micro | CANDIDATE | matches the picture; open | — | CLOSE | none |

Totals: owner Micro (A) end and Submicro a/b held; owner (ii) end 7052.50 failed; card void line fired (alert only); Learner shape right but must hold failed; Learner bear case right; 1 bot lean failed; AI conflict right.
Lesson check: L#2/#4 CANDIDATE wording ✓. L#3 no rescue ✓ (no diagonal called). L#8 bear case first ✓ (AI, bots). L#14: the 7052.50 must hold broke → card NOT_DONE ✓. **P14 live case (12/11) FAILED**: the retest went below A (close 13:50). **Lesson #16** applied below. Row 17 (double bottom): not relevant — today's low is a lower low (13.75 under 7052.50).
RULE C1: gate OK 08:33 → now. Trade outcomes still not in the Sheet → no with/without-gate win rate.

### Wave-End Proposals
- Column L: rows 4–5 (14:09, Micro (B) and Submicro c RULE BREAK, extreme 7049.00) graded **EARLY** — the 14:00 bar wicked 7038.75 ten minutes later.
- Wave ends with NO proposal row: **3** — Micro (A) end 7196.75 (01:00), Submicro a 7138.50 (03:00), Submicro b 7194.00 (07:30). Brian set all three at 10:34–10:42. Overnight the proposer was paused by the roll guard; after 08:33 the reads said "no proposal (red (B) running low / (C) levels not published)" while the card still showed red (B) down under a new high.
- Hit rate, all rows so far (4 resolved): RIGHT 0 / EARLY 4 / LATE 0 / WRONG 0. Minute 0/1 · Subminute 0/1 · Micro 0/1 · Submicro 0/1. By wave: C 0/3, B 0/1; W2–W5 and A none proposed.
- **Headline (called before Brian / all wave ends): 0 / 3 today; 0 / 7 since 12/09.**
- **Repeat 3+ → PROPOSED default (Lessons Learned row 18):** all 4 RULE BREAK rows named the breaking bar's wick as the extreme (new extremes 10 min, 70 min and ~19 h later). Default: write "running (low so far X)", no must hold yet; name the extreme only after the ~2 h reaction window (a 10m close back across the broken line, or a higher low at the child degree). The rule-break flag itself stays immediate. — pending owner review

### Repeat-miss count
too early 11 → **13** (owner (ii) end 7052.50; Run 15 c depth) · flat C short of its ES length: **now 3 of 3 ES flat Cs past 2.5 × A** (2.52, 3.61, today's Submicro c 2.67) — row 16 pending · double bottom as P14 C 3 (row 17 pending) · wrong degree 4+ (row 12 pending) · **new: RULE BREAK extreme named at the break bar, 4 of 4 → appended Lessons Learned row 18.** Watch (2 cases, no row): P14 with a small bounce failed 2 of 2 (12/08 B 28% of the A leg, 12/11 B 51%); the 3 good cases had B 74–130%.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Micro | (A) | 141.50 | 7055.25 → 7196.75 (owner) |
| Micro | (B) depth so far | **1.12 of (A)** (expanded-flat range 1.05–1.38) | 7196.75 → 7038.75 = 158.00 |
| Submicro | b vs a | 0.95 | a 58.25 (7196.75 → 7138.50), b 55.50 |
| Submicro | c vs a | **2.67** | 7194.00 → 7038.75 = 155.25 (the 1.618 cap 7099.75 passed by 61) |
| Minute | (ii) depth | 1.016 of (i) by wick · 0.992 by close | 7502.00 → 7038.75 = 463.25 / 455.75 |
| P14 (12/11 live) | B % of A leg / outcome | 51% / **FAILED** (C below A) | bounce 7052.50 → 7196.75 = 144.25 vs A leg 7337.50 → 7052.50 = 285 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the lower-high staircase from (i) 7502.00 is intact (7497.25 → 7366 → 7337.50 → 7196.75). Today's low sits on the 11/25 launch low: a triple-low area 7046.25 / 7052.50 / 7038.75. Primary W4 low 6962.75 (6899 ESZ6) is 76 pts below.
- **Rules:** R1 for Minute (ii) is breached **by wick** (7038.75 < 7046.25 by 7.50), not by 10m close. Strict reading: wave 2 cannot pass the wave 1 start → **owner to recount** (Micro / Submicro already VOID). The owner's close-based kill has not fired; gate OK. Basis note: 7046.25 is the ESZ6 low + 63.75, not an ESH7 print.
- **BEAR CASE first:** the 7052.50 → 7196.75 rise was 3 waves with a triple top (7192.50 / 7196.75 / 7194.00) at E18 SELL 7193.75, and today's fall is the stronger leg (bigger bars, faster). Read: 6962.75 → 7502 was 3 waves and the decline is not a wave (ii). Confirms on a 10m close < 7046.25 (gate KILLED, P16), then < 6962.75 (Primary W4 low; Primary 5 in doubt). Weakens > 7115.00 (last lower high); dies > 7196.75.
- **Up case (CANDIDATE):** 7038.75 = the Minute (ii) low — wick sweep of the hard limit, close back +30.75 in the same bar, E18 BUY 7051.75 swept & held (Lesson #14 shape). Under the owner's Micro frame it is the end of an **expanded-flat (B)** ((B) 1.12 × (A), c 2.67 × a). Must hold 7038.75 (wick) / 7046.25 (close).
- **Lesson #16:** if the Submicro a-b-c down is done at 7038.75, the degree above is NOT finished — Micro still needs (C) up. Report it as "a-b-c done = (B)". (C) targets: (C) = (A) **7180.25**; 1.272 × (A) **7218.75**; 1.618 × (A) **7267.75** (expanded-flat C norm 1.272–1.618). P14 applies to the new low: first bounce = B, retest = C, before any wave 1.
- **Status: CANDIDATE. Nothing CONFIRMED.** Confirm path: 5 up from 7038.75 + a 10m close > 7115.00, then > 7196.75; owner confirms.
- **Levels (10m closes):** down 7055.25 / 7052.50 → **7046.25 (stop: count dead)** → 7038.75 (wick low) → 6962.75 (Primary W4 low). Up 7069.50 → 7097.75 (zone top) → 7115.00 (lower high) → 7196.75 (Micro (A) end) → 7218.75 / 7267.75.

### Flags
- Log PR merge held again: price inside the E26 zone (owner rule 12/12). PR #855 carries Runs 15 + 16; the next run merges it once Trader View shows WAIT. — pending owner review
- The card's (B) void line = the (A) start, but a flat (B) may pass it (P1.4). Today it voided a legal expanded-flat B. — pending owner review
- Run 15 (ESZ6) and Run 16 (ESH7) use different price bases. — pending owner review
- Carried: Sheet History has no 12/11 or 12/14 owner rows; Lessons row 16 vs Lesson #16 numbering; owner pictures not re-sent. — pending owner review
- Resolved: Run 15 item "red (A) high 7126.50 or 7134.00" — owner set Micro (A) end 7196.75 (= 7133.00 ESZ6) at 10:42.

### Waiting for Brian
1. **Recount Minute (ii):** hard limit 7046.25 wicked to 7038.75 (no close under). New (ii) low at 7038.75, or bear case? Micro / Submicro VOID. — pending owner review
2. Lessons Learned row 18 (RULE BREAK rows: no extreme or must hold until the ~2 h reaction): yes or no. — pending owner review
3. Friday's 3 proposals (row 16 reworded — now 3 of 3 ES flat Cs past 2.5 × A; row 17; proposer default when the count is dead or NEXT is missing): yes or no. — pending owner review
4. Carried: Lessons row 12, Lesson #14 rule 3 strict, Run 9 wording. — pending owner review

---

## 2026-12-14 (Mon) — Run 15 (scheduled, 09:40 AZ)

**Data:** wave-read-inputs at 09:32 AZ (24 closed 10m bars 05:30 → 09:20, 16 × 1h from Sun 17:00, 19 events, no more pages). Archive 10m 11/15 → 12/11 14:20 (ESZ6; nothing after Friday). **Gap:** Fri 14:30 → close and Sun 15:57 → 17:00 not seen; Sun 17:00 → Mon 05:30 judged on 1h bars. **Contract roll:** bars are ESH7 from 12/13 22:57Z; owner levels stay ESZ6. Every price below is **ESZ6 basis (ESH7 bar − 63.75, owner-approved coefficient, PR #850)**; add 63.75 for the ESH7 chart. Charts drawn in /tmp and checked by eye: 4h from 11/15, 30m from Minute (0) 6982.50, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS incl. #16, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES). Projects tool OK. Sheet: no new owner History rows since 12/08; no new Wave-End Proposal rows since 12/09; 12 bot Wave Reads (12/11 14:37 → 12/14 09:10). Wave Reader AI: 49 reads 12/13, 63 reads 12/14 (41 FAILED 03:01–09:21 AZ — Anthropic spend limit, fixed 09:20).

**What happened:** Fri close ~7084 after the 7063.25 low (14:00). Sunday open ~7091; drift up in a 7098–7122 box. Mon 00:00–01:20: push to **7134.00** (wick), one 10m close **7127.50**, 1.00 above the red (A) end 7126.50 (card: bear case WEAKENED). Then a fast drop to **7074.25** (03:xx), retest 7074.75 (06:20). Cash open: spike to **7130.50** (07:40, a lower high, rejected at the E26 zone top / E18 SELL 7193.75 ESH7), then lower highs 7121.75 / 7111.50 / 7104.25 and a 10m close **7087.00** (09:20), low 7086.50. Since 12/11 09:30 the whole thing is a sideways, overlapping 7063–7134 range. Count gate UNKNOWN (contract mismatch) 12/13 15:57 → 12/14 08:33, OK since. No kill line came near (6982.50 is ~105 below).

### Calls graded (since Run 14, 12/11 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Owner red (A) end 7126.50 (12/11 10:06) | Submicro | CANDIDATE | **OVERRUN, still open**: wick 7134.00 (+7.50) and one 10m close 7127.50 (+1.00) Mon ~01:10, then −60 pts. Either (A) ended at 7134.00, or 7134.00 is the b of an expanded-flat (B) | (A) 136.50 (144 to 7134) | OVERNIGHT; thin; wick + marginal close | none yet (owner to say which high) |
| 2 | Learner Run 14 main: 7063.25 is only (a) of (B); bounce (b), then (c) into 7058.25–7008.25 | Submicro | CANDIDATE | **(b) RIGHT so far** (bounce came, 70.75 = 1.12 × a, expanded-flat type); (c) **PENDING** — low so far 7074.25 | b 112% of a | OVERNIGHT / OPEN | none yet |
| 3 | Learner Run 14 alternate: (B) done 7063.25 if 10m close > 7100 then > 7126.50 | Submicro | CANDIDATE (conditional) | Trigger **fired** by 1.00 pt (7127.50) and **failed**: no follow-through, −60 by 03:xx, lower high 7130.50 | — | OVERNIGHT | too early: a 1-pt close over the line was counted as a break (watch item, 1 case) |
| 4 | Owner red (B) ~7008.25 / red (C) ~7164 (12/11) | Submicro | CANDIDATE | **PENDING** — (B) low 7063.25; (C) not started | — | — | — |
| 5 | Wave Reader AI Fri 14:41 / 14:51: "a 10m close above 7126.50 = (A) not finished, not a clean (B)" | Submicro | change-my-mind line | Fired by 1.00 pt, then failed (same as #3) | — | OVERNIGHT | none (it named the line; worded as a warning) |
| 6 | Wave Reader AI 12/13 21:11 → 12/14 00:31 (stand-down EMERGENCY reads): correctly said "data/contract problem, not a rule break", kept bear case first and Lesson #16 | all | CANDIDATE | Right: no line broke; count was paused, not dead | — | OVERNIGHT, roll | none |
| 7 | Wave Reader AI 12/14 00:31 rank 1: "rally = red (C) up, near its 1.618 target, card's 1.272–1.618 already reached" | Submicro | CANDIDATE | **WRONG**: it read ESZ6 card rungs against ESH7 pictures (+63.75). On the ESZ6 basis price was at 7123, under 1.0 (7127.50); then fell 50 | — | OVERNIGHT, roll | **frame mismatch** (contract basis), not a wave-count error |
| 8 | Bot overnight reads 12/13 16:22 → 12/14 06:22 (7): stand-down, levels paused, scanner only | all | CANDIDATE | Wording right. Scanner: W3-up target 7198.00 ESH7 (= 7134.25) hit within 0.25; 4 scanner counts invalidated in the chop | — | OVERNIGHT | none |
| 9 | Bot RTH reads 07:37 → 09:10 (4): scanner W3-up 7187.00 ESH7 hit (wick 7194.25); W4 held 7166; then "W5 dead, lean back to (B) down" | Submicro | CANDIDATE | Levels behaved as written | — | OPEN; E18 SELL 7193.75 swept & held | none. 08:40/09:10 reads flagged "Submicro fibs drawn at ESZ6 prices on ESH7 bars" |

Totals: 0 wave ends failed by a kill line; 1 owner end overrun by 7.50 (open); 1 Learner main read right so far; 1 Learner conditional + 1 AI change-my-mind line triggered by a 1-pt close and failed; 1 AI read wrong from the contract frame; 2 scanner targets hit.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 no rescue ✓. L#8 bear case first ✓ (every read). **Lesson #16** ✓ applied by Learner, AI and bots — nobody called the red (B) done. P14 ✓ (no wave 1 numbered). C1 ✓ (gate UNKNOWN during the roll = stand down, as written).

### Wave-End Proposals
- Column L: no blank rows (rows 2–3 already EARLY). No new rows since 12/09.
- Wave ends since Run 14 with NO proposal row: **0 owner wave ends set** (owner count unchanged since 12/11). Open pivots without an owner label: 7063.25 (Fri) and 7134.00 (Mon).
- Hit rate unchanged: Minute C 0/1 (1 early), Subminute C 0/1 (1 early); W2/W4/W5/A/B none.
- **Headline (called before Brian / all wave ends): 0 / 0 today; 0 / 4 since 12/09.** The proposer was paused all night by the contract guard (correct), so no new silent-proposer evidence.

### Repeat-miss count
too early 10 → **11** (Run 14 alternate, 1-pt trigger) · rule break kept alive 3 · wrong degree 4+ (row 12 pending) · flat C short of its ES length 4 calls / 2 legs (row 16 pending) · double bottom as P14 C 3 (row 17 pending) · a-b-c called the end with degree above unfinished: **0 today** (Lesson #16 working). New, not a wave lesson: **ESZ6 levels read against ESH7 prices** — 3 places (AI 00:31 read; wave-read chart; priceAction fibs). It is a data bug, so no Lessons Learned row; manager item below. New watch: **a 10m close only 1 pt past a line** counted as a break — 1 case today; at 3 it becomes a proposal for the 3.00-pt band. No new Lessons Learned row.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Submicro | red (B) a depth | 0.46 of (A) | 7126.50 → 7063.25 = 63.25 / 136.50 |
| Submicro | red (B) b vs a (if expanded flat) | **1.12** | 7063.25 → 7134.00 = 70.75 / 63.25 (normal expanded-flat B 1.05–1.38) |
| Submicro | red (A) overrun of the owner end | +7.50 wick / +1.00 close | 7126.50 vs 7134.00 / 7127.50 |
| Submicro | (B) c targets if flat (from 7134.00, a 63.25) | 1.0 7070.75 · 1.618 7031.75 · **2.0 7007.50** | 2.0 × a sits on the owner's ~7008.25 and near the 0.786 7019.25; ES flat Cs ran 2.5–3.6 × A |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** lower-high staircase from 7438.25 still intact; the rise from 6990.50 is small (+143.50 = 0.32 of (ii)) and has not reached the last 4h lower high 7273.75. Last 3 days = a flat 4h range 7063–7134. Primary W4 low 6899 is 91.50 under the (ii) low.
- **BEAR CASE first:** the rise from 6990.50 is 3 waves (corrective), the 7063–7134 range is a pause, and Minute (ii) is not over: a new low under 6990.50 toward the 6982.50 hard limit. Gains on 10m closes < 7063.25, then < 6990.00 (A-B-C void); **< 6982.50 kills every up count (stand down, owner recount)**; then 6899. Bear weakens > 7134.00; dies > 7273.75.
- **Owner count:** (ii) end CANDIDATE 6990.50 · red (A) 6990.00 → 7126.50 CANDIDATE (overrun to 7134.00) · red (B) DOWN. R1 pass. No kill fired → **not** owner-to-recount.
- **Lesson #16 check:** no smaller a-b-c has just finished. The degree above is NOT finished: red (B) is only 0.46 deep, short of the P14 retest band (0.55–0.95) and Brian's ~7008.25, and the picture is a sideways overlapping range, not a finished leg. Best read: red (B) = **expanded flat** — a 7063.25, b 7134.00 (112%), **c down now**. (c) zone: 1.0 × a 7070.75 → 0.5 7058.25 → 0.618 7042.25 → 0.786 7019.25 / **2.0 × a 7007.50 / owner 7008.25**. Must hold 6990.00. Alternate: (A) ended 7134.00 (owner picks the high), same (B) zone, levels shift ~3 pts lower.
- **(C) targets after (B) ends:** (C) = (A) from the (B) low (from 7008 → ~7145–7152); 0.618 of 7273.75 → 6990.50 = **7165.50** (owner ~7164).
- **Status: CANDIDATE. Nothing CONFIRMED.**
- **Levels (10m closes, ESZ6 / ESH7):** down 7074.25 / 7138.00 → 7063.25 / 7127.00 → 7058.25 / 7122.00 → 7042.25 / 7106.00 → 7019.25 / 7083.00 → 7008.25 / 7072.00 → 6990.00 / 7053.75 (must hold) → **6982.50 / 7046.25 (kill)**. Up 7104.25 / 7168.00 → 7130.50 / 7194.25 → 7134.00 / 7197.75 → 7165.50 / 7229.25.

### Flags
- Wave-read chart (script) and priceAction fibs still draw ESZ6 Submicro rungs on ESH7 bars (7152.50 / 7162.75 / 7184.50 shown inside today's candles). The AI's 00:31 read was misled the same way. Fix = translated levels (manager follow-up #4 in the 12/14 roll note). — pending owner review
- Red (A) high: keep 7126.50, or move it to 7134.00 (Mon 01:xx wick, 10m close 7127.50)? It decides whether 7134.00 is (A) end or (B) b. — pending owner review
- The Sheet History tabs still have no row for the 12/11 owner count (6990.50 / red (A) / red (B)). — pending owner review
- Carried: 6990.50 vs 6990.00 (which low), Lessons row 16 vs Lesson #16 numbering, owner pictures not re-sent (Render image list empty). — pending owner review

### Waiting for Brian
1. Red (A) high 7126.50 or 7134.00? — pending owner review
2. Friday's 3 proposals (row 16 reworded, row 17 double bottom, proposer default when the count is dead): yes or no. — pending owner review
3. Lessons Learned row 12 (wrong degree), Lesson #14 rule 3 strict, Run 9 lesson wording: yes or no. — pending owner review

---

## 2026-12-11 (Fri) — Run 14 (scheduled, 14:23 AZ) + weekly one-pager

**Data:** wave-read-inputs since 12/10 21:00Z (24 closed 10m bars to 14:10 AZ, no more pages). Archive 10m 11/18 → 12/11 13:50. Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from Minute (0) 6982.50, 10m from 12/10 20:00, plus the wave-read chart. Knowledge base read (README, HANDBOOK, LESSONS incl. #16, EXAMPLES #9–#10, MEASURED_RATIOS, GRADED_CALLS, IMAGES — image list on Render is empty, all 5 owner pictures "pending re-send"). Projects tool OK. Sheet: no new History rows since 12/08 (today's owner count is in the owner-anchors file + knowledge base, not in the Sheet); 22 bot Wave Reads (12/10 14:40 → 12/11 14:09); Wave Reader AI 153 saved reads (summaries only); **no new Wave-End Proposal rows since 12/09 13:38.**

**What happened:** C kept falling overnight to **6990.50** (12/11 01:20), 8 pts above the Minute hard limit 6982.50, inside the E26 zone 6988–7034. Retest 6991.75 (02:05), then a 3-wave rise: **7083.25** (04:50, stopped at E18/zone 7082) → **7031.75** (08:00; owner 7035.25) → **7128.75** (09:30; owner 7126.50). Owner 06:59: Minute (ii) end CANDIDATE 6990.50 = P14 A, gate back to OK. Owner 10:06–10:29 (Lesson #16): that rise = blue a-b-c = **red (A)**; red (B) down to ~7008.25, then red (C) ~7164. Since 09:30: an overlapping slide with lower highs (7117.75 / 7116.25 / 7100 / 7087.75) to **7063.25** (14:00), last close 7085.25.

### Calls graded (since Run 13, 12/10 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 13 up case: (ii) C ends as 5 waves into E26 zone 6988–7034, above 6982.50 | Minute | CANDIDATE | **RIGHT so far** — low 6990.50 inside the zone, 8 pts above the hard limit; +136 bounce | depth 0.98; C 3.61 × A | OVERNIGHT 01:20; E26 zone bottom 6988; wick | none |
| 2 | Learner Run 13 bear confirm (10m close < 6982.50) | Minute | CANDIDATE | not triggered (lowest 10m close 6995.00, 02:00) | — | OVERNIGHT | none |
| 3 | Bot overnight reads 12/10 16:21 → 12/11 06:22 (8): tracked each new low, flagged pivots 6990.50 (02:23) and 7083.25 (06:22), "bounce = B, wait for C" (P14) | Submicro / Minute | CANDIDATE | levels behaved as written | — | OVERNIGHT | **no wave-end proposal at 6990.50** (silent proposer, see below) |
| 4 | Owner 06:59 / 07:10: (ii) end CANDIDATE 6990.50 = P14 A; B 7083.25; C retest zone 7032.25–6995.25, likely 7009–6995 | Minute / Submicro | CANDIDATE | 6990.50 **HOLDING** 13 h. Retest printed 7031.75 (0.555 of bounce, edge of the band), then crossed B 08:50. Owner relabelled at 10:06: that retest was blue b, not the P14 C → C zone still **PENDING** (red (B) may be it) | B 33% of A; retest 0.555 | OPEN; E18 7036.75 swept & held 4× | none yet |
| 5 | Bot reads 08:38 → 10:40: "C candidate 7031.75; close > B = half of P14(e); owner confirm 5 up?" | Submicro | CANDIDATE | **WRONG** (owner 10:06): 7031.75 was blue b inside red (A) | c = 1.05 × a | OPEN | a-b-c called the end while the degree above was unfinished (Lesson #16) — worded CANDIDATE, no harm |
| 6 | Learner 10:06 (zigzag = END) and Wave Reader AI 10:06 (C done 7031.75) | Submicro | CANDIDATE | **WRONG** (owner), already in GRADED_CALLS | — | OPEN | Lesson #16 |
| 7 | Owner red (A) end 7126.50 (10:06 / 10:29) | Submicro | CANDIDATE | **HOLDING** 4 h 50 m; no higher high, price fell 63.25 | (A) 136.50 | OPEN; 1.25 under E26 zone top 7130 / Int 0.236 7131.75 | none |
| 8 | Bot 10:40 scanner: pullback from 7128.75, targets 7084.75 / 7064.25 | Submicro | CANDIDATE (scanner) | **RIGHT** — low 7063.25 (1.00 from 7064.25) | — | MIDDAY | none |
| 9 | Bot reads 11:37 → 14:09: Lesson #16 applied, (B) zone 7042.25–7019.25, (C) ~7164, bear first, no wave-end proposal ((B) not at a rung) | Submicro | CANDIDATE | levels behaved as written ((B) 0.382 touched, 0.5 not reached) | (B) 0.46 | MIDDAY / CLOSE | none |
| 10 | Owner red (B) ~7008.25, red (C) ~7164 | Submicro | CANDIDATE | **PENDING** — (B) low so far 7063.25 (0.46 of (A)) | — | — | — |

Totals: 1 owner wave end holding (6990.50) + 1 holding (7126.50) + 2 pivots held (7083.25, 7035.25); 1 Learner up case right; 1 bot scanner target right; 3 sets of reads wrong on Lesson #16 (owner taught it at 10:15; bots fixed by 11:37).
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 no rescue ✓ (AI 14:21 rejected the scanner's down "diagonal": W3 > W1). L#8 bear case first ✓ in every read since 11:37. **P14** applied overnight ✓. **Lesson #16** missed 08:38–10:40, applied from 11:37 ✓. Lessons row 17 (double bottom): today's retest held 41.25 above A (0.44 of the bounce) — a real higher low, so row 17 would not have blocked it ✓.
RULE C1: gate KILLED until 06:59 AZ, OK since. Trade outcomes still not in the Sheet → no with/without-gate win rate.

### Wave-End Proposals
- Column L: both rows (12/09 12:38, 13:38) already graded EARLY; no blank rows, no new rows.
- **Wave ends today with NO proposal row: 4** — 6990.50 ((ii) end CANDIDATE / P14 A, 01:20), 7083.25 (blue a / P14 B), 7035.25 (blue b), 7126.50 (red (A)). Brian set all four (06:59, 10:06). The bots saw 6990.50 and 7083.25 as pivots but wrote "no wave-end proposal (no published rungs / NEXT row missing)".
- Hit rate: Minute C 0/1 right (1 early); Subminute C 0/1 right (1 early); W2/W4/W5/A/B: none proposed.
- **Headline (called before Brian / all wave ends): 0 / 4 today; 0 / 4 for the week** (the 3 owner ends that later failed are left out).
- Repeat: the proposer went silent while the count was dead or the NEXT row was missing — 12/09 16:22 → 12/11 10:40, ~35 reads in a row, through the (ii) end. Same proposal as Run 13 (item 3), stronger evidence. — pending owner review

### Repeat-miss count
too early 9 → **10** (Minute (ii) C: 7209.50 → 7163.25 → 7040.50 → real low 6990.50; covered by L#2/#4/#14, rows 16 pending) · rule break kept alive 3 (L#3) · wrong degree 4+ (row 12 pending) · flat C short of its ES length 4 calls on 2 legs (row 16 pending) · double bottom as P14 C 3 (row 17 pending) · **a-b-c called the end, degree above unfinished: 3 today (Learner, AI, bots) — covered by owner Lesson #16, no new row.** No new Lessons Learned row.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (ii) depth (CANDIDATE end) | **0.98 of (i)** | 7438.25 → 6990.50 = 447.75 / 455.75; Nov's (ii) 0.80 |
| Minute | (ii) C vs A | **3.61** | 7433.50 → 6990.50 = 443.00 / 122.75 (regular flat; textbook C ≈ A) |
| Minute (ii) C inner | 1 / 3 / 5 | 116.75 / 233.00 / 311.50 (5 = 2.67 × 1, 1.34 × 3) | 1 → 7316.75; 2 7396.25; 3 → 7163.25; 4 7302.00; 5 → 6990.50 (extended 5th) |
| P14 (live) | B % of A / retest depth / C − A | 33% / 0.555 / 0.44 of the bounce | A leg 7273.75 → 6990.50 = 283.25; bounce 92.75 |
| Submicro | blue c vs a | 1.05 (feed) / 0.99 (owner) | a 92.75 / c 97.00; owner 92.25 / 91.25 |
| Submicro | red (B) depth so far | 0.46 of (A) | 7126.50 → 7063.25 = 63.25 / 136.50 |
| Note | ES flat C length | 2.52 × A (12/03) · **3.61 × A** (12/11) | the Lessons row 16 band (2.0–2.618) was also too short |

(The repo files `knowledge/MEASURED_RATIOS.md` and `GRADED_CALLS.md` are not changed by this run — this PR may touch only the log. Rows above are for the manager to copy.)

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the lower-high staircase from 7438.25 ended in a long-tailed low at 6990.50, right above the 11/25 launch low 6982.50 — a near double bottom with Minute (0). The bounce has not broken the last 4h lower high (7273.75). 6899 (Primary W4 low) is 91.50 below.
- **BEAR CASE first:** the 136-pt rise is a 3-wave move (blue a-b-c), so it is corrective by shape; the fall from 7126.50 is the next leg and Minute (ii) is not over. Gains on 10m closes < 7042.25, then < 6990.00 / 6990.50 (A-B-C void), < 6982.50 (every up count dead, stand down), then < 6899. Bear weakens on a close > 7126.50; dies > 7273.75.
- **Owner count:** (ii) end CANDIDATE 6990.50 · red (A) 6990.00 → 7126.50 CANDIDATE · red (B) DOWN, low so far 7063.25. R1 pass (above 6982.50); (B) above (A) start. No kill fired → **not** owner-to-recount.
- **Lesson #16 check:** is the red (B) a-b-c done at 7063.25? The fall is overlapping and choppy (looks like 3 waves). But the degree above is not finished: (B) is only 0.46 of (A), short of the P14 retest band (0.55–0.95) and of Brian's ~7008.25. So 7063.25 is more likely only (a) of (B) → expect a bounce (b), then (c) into **7058.25–7008.25** (0.5 → owner target; 0.786 7019.25). Alternate (AI 14:21): (B) done at 7063.25 shallow — needs a 10m close > 7100 then > 7126.50.
- **(C) targets (after (B) ends):** (C) = (A) from the (B) low (from 7063.25 → 7199.75; from 7008.25 → 7144.75); 0.618 of 7273.75 → 6990.50 = **7165.50** (owner ~7164).
- **Status: CANDIDATE. Nothing CONFIRMED.** P14 confirm still needs a C (= red (B) end), 5 up from it and a 10m close above B; owner confirms.
- **Levels (10m closes):** up 7087.75 (last LH) → 7100 → 7117.75 → 7126.50 ((A) end) → 7164 / 7165.50. Down 7063.25 → 7058.25 (0.5) → 7042.25 (0.618) → 7019.25 (0.786) / 7008.25 (owner (B)) → 6990.00 (must hold) → 6982.50 (stop).

### Flags
- Two prices for the same low: P14 A **6990.50** (01:20) vs red (A) start **6990.00** (02:00; feed low that hour 6991.75). The card's must hold uses 6990.00. — pending owner review
- Numbering clash: Sheet Lessons Learned row **16** = Learner flat-C proposal, knowledge-base **Lesson #16** = owner's "a-b-c may be (A)". — pending owner review
- Owner chart pictures: the Render image list is empty; all 5 rows in IMAGES.md still "pending re-send". — pending owner review
- Today's owner count is not in the Sheet History tabs (last Minute row 12/08 15:03). — pending owner review

### WEEKLY ONE-PAGER (12/07 – 12/11)
**Calls by degree** (owner + Learner + bots, wave ends and key levels)
| Degree | Made | Held | Failed | Open |
|---|---|---|---|---|
| Minute | 7 (degree shift; 7235/7210.50 zone; 7209.50; Learner 7188 5th-of-C; Learner 7163.25; Learner retest 7169; 6990.50) | 3 (degree shift; 7188 shape right; 6990.50 so far) | 3 (7209.50; 7163.25; 7169) | 1 (zone, superseded) |
| Subminute | 1 ((A)/(B)/(C) 7212.25 / 7273.25 / 7212.75) | 0 | 1 | 0 |
| Submicro | 9 (S1 7273.25; S2 end 7212.75; P14 B 7083.25; blue b 7035.25; red (A) 7126.50; 3 scanner targets; Learner/AI/bot "a-b-c = end") | 7 (S1 pivot; 7083.25; 7035.25; 7126.50; 3 scanner targets) | 2 (S2 end 7212.75; "a-b-c = end" ×3 reads, one call) | 1 (red (B) / (C)) |

**Wave-end proposal score:** called before Brian **0 / 4** owner wave ends this week · right 0 / early 2 / late 0 / wrong 0.

**Top repeat mistake — calling a correction's end before it had run its ES length.** Example: Minute (ii) C was called done at 7209.50 (1.83 × A), then 7163.25 (2.20 × A), then 7040.50 was "not done" (3.20 × A); it found a low at 6990.50 (3.61 × A, 0.98 deep), 8 pts above the hard limit, inside an E26 zone. Four calls on one leg; ratio bands never found it — the zone + hard limit + 5-wave C did.

**Ratio changes:** Minute (ii) depth 0.98 (Nov 0.80; textbook 0.5–0.618). ES flat C 2.52 × A and 3.61 × A (textbook ≈ 1.0). Small-degree W2s: 0.33 / 0.95 — very shallow or very deep.

**Proposed for Brian (yes / no):**
1. **Flat C end on ES (rewords Lessons row 16):** don't call a flat's C end from a C × A ratio. The C end is a CANDIDATE only when C shows 5 waves AND sits in an owner/E26 zone or at the deep fibs (0.786 → hard limit); proof = a 10m close above C's own wave 4. Evidence: 2 of 2 ES flat Cs ran past 2.5 × A (2.52, 3.61); 4 calls on 12/07–12/10 failed by ratio; the real end (6990.50) matched zone + hard limit + 5-wave C. — pending owner review
2. **Lessons row 17 (double bottom ≠ P14 C):** retest within ~0.07 of the bounce above A = "P14 unclear". Evidence: 3 failures held 0.01–0.04; the 4 real cases and today's retest held 0.07–0.44. — pending owner review
3. **Proposer default:** when the owner count is dead or the NEXT row is missing, the wave-end proposer still proposes from the parent wave's one list ((ii) retrace of (i) + C × A) and any new extreme that reacts within ~2 h. Evidence: 0 of 4 wave ends called before Brian this week; ~35 silent reads through the (ii) end. — pending owner review

### Waiting for Brian
1. The 3 proposals above (rows 16 reworded, 17, proposer default): yes or no. — pending owner review
2. Lessons Learned row 12 (wrong degree), Lesson #14 rule 3 strict, Run 9 lesson wording: yes or no. — pending owner review
3. Which price is the low: 6990.50 or 6990.00? — pending owner review

---

## 2026-12-10 (Thu) — Run 13 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 05:24Z (24 closed 10m bars to 14:10 AZ, no more pages). Archive 10m 11/18 → 12/10 13:50. Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from Minute (0) 6982.50, plus the wave-read chart. Projects tool OK. Sheet: **no new owner rows** since 12/08 15:03; 24 bot Wave Reads (12/09 14:37 → 12/10 14:09); no new Wave-End Proposal rows since 12/09 13:38.

**What happened:** after the Fed whipsaw price held 7163.25 overnight: bounce to **7302.00** (12/09 16:40), retest **7169.00** (18:50), then a 7196–7240 box. 12/10 06:30 data window: spike 7259 → 7180; 07:30 open spike **7273.75** (rejected at E18 SELL 7268), then a 230-pt slide with lower highs: 7163.25 broken on the 08:30 close (7157.25), 0.786 (7080.00) broken on the ~11:20 close, small bounce 7064.75 → 7094.00 → retest 7065.25, then new lows. **Low 7040.50 (14:10), last close 7045.00.** Price is 58 pts above the Minute hard limit 6982.50, just above the new E26 zone 6988–7034 (mid 7011). Count gate still KILLED (C1) since 12/09 13:30. Flag: the 12/09 14:40 bar shows a 7136.50 wick with neighbours at 7258–7279 (likely bad print; bots carried "low so far 7136.50" all night).

### Calls graded (since Run 12, 12/09 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Learner Run 12 best up fit: (ii) C ended 7163.25, P14 retest next, must hold 7163.25 | Minute | CANDIDATE | **FAILED** 12/10 08:30 (10m close 7157.25); low now 7040.50 | C 2.20 × A at call → **3.20 × A**; depth 0.603 → **0.873** | OPEN after 06:30 data; E18 7186/7150 swept; close through | too early (flat C length again — 4th call on this C) |
| 2 | Learner Run 12 bear case: P14 retest 7217.50–7169.25, then bear gains on closes < 7163.25 / < 7156.50 | Minute | CANDIDATE | **RIGHT** — retest 7169.00 (12/09 18:50) inside the range, then both lines broke 12/10 08:30 | retest 0.96 of the bounce | OVERNIGHT → OPEN | none |
| 3 | Learner retest low 7169.00 as a P14 C (5.75 above A) | Minute | CANDIDATE | **FAILED** 08:30 | C − A = 0.04 of the bounce | OVERNIGHT | double bottom read as higher low (new, see row 17) |
| 4 | Bot 12:36 read: "close > 7086.75 (B) = P14 C 7065.25" (0.50 above 7064.75) | Submicro | CANDIDATE (conditional) | Never fired (12:30 close 7086.75 = B, not above); low broke 13:20 | C − A = 0.02 of the bounce | MIDDAY | none (conditional held back) |
| 5 | Bot 09:09 scanner: impulse down, W3 7051.50 | Submicro | CANDIDATE (scanner) | **RIGHT** — low 7040.50 | — | MIDDAY | none |
| 6 | Bot reads 12/09 14:37 → 12/10 14:09 (24 rows): count dead, C1 in force, bear case + kill lines in every read; 16:22 read flagged the 14:40 spike bar | all | CANDIDATE | Levels behaved as written | — | — | none. Gap: every read since 16:22 says "no wave-end proposal (no published rungs)" while price made 6 new lows |

Totals: 1 Learner wave-end call failed, 1 Learner bear call right, 1 Learner retest read failed, 1 bot scanner target right, 1 bot conditional held back correctly, 24 bot reads correct in wording.
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#3 no rescue ✓. L#8 bear case first ✓ (and it was the right case). **Lessons row 16 (ES flat C 2.0–2.618 × A, or 0.618 first):** its own band was also too short — C passed 2.618 × A (7112.25) and 0.618 (7156.50) and is now 3.20 × A. A ratio band alone does not find this C's end; structure must (see count check). **P14:** three near-equal retests (7212.75, 7169.00, 7065.25) all failed → new row 17.
RULE C1: gate KILLED all run; no owner recount → no trades allowed. Trade outcomes still not in the Sheet, so no with/without-gate win rate.

### Wave-End Proposals
| Row | Proposal | Grade |
|---|---|---|
| 2 (12/09 12:38) | Subminute RULE BREAK, possible (C) 7185.00 | EARLY (graded Run 12) |
| 3 (12/09 13:38) | Minute RULE BREAK at 7190, must hold 7163.25 if owner sets C there | **EARLY** — rule break right; 7163.25 broke 12/10 08:30, C ran to 7040.50 |
- Wave ends with no proposal row: none resolved (no owner wave end since the tab started; C still running).
- Hit rate: Subminute C 0/1 RIGHT (1 EARLY); Minute C 0/1 RIGHT (1 EARLY). Total 0 right / 2 early / 0 late / 0 wrong.
- **Headline (called before Brian / all wave ends): 0 / 0 resolved.**
- **Repeat (3+): the proposals bot goes silent when the owner count is dead.** 13 reads in a row (12/09 16:22 → 12/10 14:09) wrote "no wave-end proposal (no published rungs)" through 6 new lows. Proposed default below. — pending owner review

### Repeat-miss count
too early 9 (L#2/#4/#6/#14; row 16 pending) · rule break kept alive 3 (L#3) · wrong degree 4+ (row 12 pending) · flat C called short of its ES length 4 calls on 2 legs (row 16 pending) · **new: double bottom read as P14 higher low 3 (12/08 7212.75, 12/09 7169.00, 12/10 7065.25) → appended Lessons Learned row 17 (PROPOSED BY LEARNER — owner review).**

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (ii) depth (low so far) | **0.873 of (i)** | 7438.25 → 7040.50 = 397.75 / 455.75; past 0.786; last Nov (ii) was 0.80 |
| Minute | (ii) C vs A (so far) | **3.20** | 7433.50 → 7040.50 = 393.00 / 122.75 (regular flat; textbook C ≈ A) |
| Minute (ii) C inner (one reading) | 1 / 3 / 5 | 116.75 / 233.00 (2.0 × 1) / 261.50+ (2.24 × 1) | 1 → 7316.75; 2 = 7396.25; 3 → 7163.25; 4 = 7302.00 (0.60 of 3, no overlap with 7316.75); 5 → 7040.50 so far |
| After-low retest | P14 C − A, real cases vs failures | 0.07–0.44 of bounce vs 0.01–0.04 | see Lessons row 17 |
| Note for Friday | ES flat C length | 2.52 × A (12/03) · 3.20+ × A (12/10) | row 16's 2.0–2.618 band also too short |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** a clean staircase of lower highs from 7438.25 (7433.50 → 7302 → 7273.75), today a long red 4h bar. Price is back near the 11/25 launch area: E26 zone 6988–7034 sits right on top of the Minute (0) 6982.50. 6899 (Primary W4 low) is 141 pts below.
- **Owner count: DEAD since 12/09 13:30 (must hold 7190), no recount yet. Owner to recount.** Not relabelled here.
- **BEAR CASE first:** 6899 → 7438.25 was 3 waves under 7440.50, and the fall from 7438.25 is the next leg down. Picture supports it: today's drop is steep, one-sided, every bounce < 0.382 of the leg. Confirms on a 10m close < 6982.50 (kills every up count), then < 6899 (Primary W4 not over → bigger recount). Kill of the bear case: > 7440.50.
- **Up case (still valid by the rules):** Minute (ii) is a deep flat whose C is ending as 5 waves (1 7316.75 / 2 7396.25 / 3 7163.25 / 4 7302 / 5 now), with confluence: E26 zone 6988–7034 above the hard limit. R1 pass (above 6982.50). R3 pass inside C (3 is not shortest). R4: C reads as 5 waves. Depth 0.873 is past the normal 0.786 (Nov's (ii) was 0.80).
- **Status: CANDIDATE at best. Nothing CONFIRMED.** No 5 waves up from any low. End-of-C proof = 10m close > 7302.00 (C wave 4); then > 7319.75 and the owner's new count. Under P14 + row 17: any first bounce from the low is B until a clear higher low.
- **Levels (10m closes):** down 7040.50 (low) → 7034 / 7011 / 6988 (E26 zone top / mid / bottom) → **6982.50 (every up count dead)** → 6899 (Primary W4 low). Up 7064.75 / 7081 → 7094.00 (today's bounce high: first sign) → 7136.50 (E18) → 7163.25 → **7302.00 (C over)** → 7319.75.

### Flags
- 12/09 14:40 10m bar: 7136.50 wick in a 7258–7279 neighbourhood, likely a bad print; the feed and bots still use it as "low so far". — pending owner review
- Wave-read chart header still reads "SUPERSEDED_BY_SUBMINUTE_ABC" two days after the kill. — pending owner review

### Waiting for Brian
1. **Recount Minute (ii):** dead since 12/09 13:30; now 0.873 deep, C 3.20 × A, 58 pts above the 6982.50 hard limit. Bear case leads on the 4h. — pending owner review
2. **Lessons Learned row 17 (double bottom ≠ P14 higher low; C must hold ≳ 0.07 of the bounce above A):** yes or no. — pending owner review
3. **Proposals default:** when the owner count is dead, the wave-end proposer keeps proposing from the parent wave's one list ((ii) retrace of (i) + C × A) instead of going silent. Evidence: 13 silent reads through 6 new lows. Yes or no. — pending owner review
4. Lessons Learned row 16 (ES flat C length): note its 2.0–2.618 band was also passed (3.20 × A); yes / no / reword. — pending owner review
5. Lessons Learned row 12 (wrong degree), Lesson #14 rule 3 strict, Run 9 lesson wording: yes or no. — pending owner review

---

## 2026-12-09 (Wed) — Run 12 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 05:00Z (24 closed 10m bars to 14:10 AZ, no more pages). Archive 10m 11/18 → 12/09 13:50. Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from Minute (0) 6982.50, 10m from 12/08 16:00, plus the wave-read chart. Projects tool OK. Sheet: no new owner rows today; 19 bot Wave Reads (12/08 14:37 → 12/09 14:10); first 2 rows in the new Wave-End Proposals tab (12:38, 13:38).

**What happened:** quiet overnight above 7212. At the 07:30 open price broke above Subminute (B) 7273.25 (07:40 close 7283.75), topped **7295.25** (08:10) under E18 SELL 7300, and fell back under 7273.25 (08:20). Midday drift to 7240. Then the **12:00 AZ Fed-day whipsaw** (FOMC timing): 7252.75 → **7185.00** (12:10) → 7243.50 → **7163.25** (13:20) → **7284.00** (14:00). The owner kill fired: **10m close 7180.50 < 7190 at 13:30 → count gate KILLED (Minute + Subminute), RULE C1 in force.** Last close 7273.75 (14:10), back above 7273.25 and the (ii) 0.382 (7264.25).

### Calls graded (since Run 11, 12/08 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Minute (ii) C end 7209.50 → (iii) up (owner 12/08 06:12, Lesson #14) | Minute | CANDIDATE | **FAILED.** First 10m close below 7209.50 = 12:10 bar (7198.25); owner kill < 7190 at 13:30 (7180.50). New low 7163.25 | C 1.825 × A at call → **2.20 × A** at 7163.25; (ii) depth 0.502 → **0.603** | MIDDAY, Fed window 12:00; inside E26 zone 7186–7226 at call; wick and close both through | too early (C short of its run; L#14 rule 3 weak — the first leg up was given back 95%) |
| 2 | Subminute (A) 7212.25 / (B) 7273.25 / (C) 7212.75, wave (1) up, (2) running (owner 12/08 15:03, P14) | Subminute | CANDIDATE | **FAILED.** (2) closed below the (1) start 7212.75 at 12:10 (7198.25) = R1 break; pattern died at 13:30 (< 7190) | (C) was 0.50 above (A): a double bottom, not a real higher low | MIDDAY, Fed | too early (P14 applied, but A was not the low) |
| 3 | Owner kill = 10m close < 7190 (owner 12/08 08:41) | Minute / Subminute | rule/level | **Worked as designed:** held on closes through the 12:10 wick (7185, close 7198.25) and fired at 13:30 | — | Fed | none |
| 4 | Learner Run 10/11 bear case: the box is wave 4 of C, a 5th wave of C to a new low is due, best fit 7188 (C = 2.0 × A), "2 pts under your 7190 kill" | Minute | CANDIDATE | **RIGHT in shape, short in size:** 5th wave came and wicked 7185 (12:10), then ran on to 7163.25 (6.75 above the 0.618 7156.50) | C wave 5 = 1.13 × wave 1 | — | none (target short by 25 pts) |
| 5 | Bot 12:09 read: scanner bear "expanded flat, wave 3 down 7219.75 / 7196.25 / 7158.25" | Submicro | CANDIDATE (scanner) | **RIGHT:** low 7163.25, 5 pts from 7158.25 | — | 1 h before Fed | none |
| 6 | Bot 08:07 read: first close above (B) 7273.25 = P14(e) close part met (5 up still needed) | Subminute | CANDIDATE | Break **failed** at 08:20 (close 7266.50); 08:37 read flagged the failure at once | — | OPEN; E18 SELL 7300 / E26 mid 7288 | none (worded right, no wave end claimed) |
| 7 | Bot reads 12/08 14:37 → 12/09 14:10 (19 rows): bear case and kill lines in every read, all CANDIDATE, 14:10 read applies P14 to the new low ("close > 7276 = bounce extending, likely B") | all | CANDIDATE | Levels behaved as written | — | — | none |

Totals: 2 owner wave-end calls **failed** (7209.50, (C) 7212.75), 1 kill rule worked, 2 Learner/bot bear targets right, 1 bot conditional failed but flagged at once.
Lesson check: L#2/#4 CANDIDATE wording ✓ (no harm beyond the C1 stand-down). L#3 no rescue ✓. L#8 bear case first ✓. **L#14:** live case failed. Rules 1–2 were met; rule 3 (strong reaction) was weak, as Run 11 noted. L#14 back-test: 2 screened out correctly, 1 unclear, **1 passed rules 1–2 only → failed.** Rule 3 is the part that matters. **P14:** the Subminute A-B-C read failed because the "A" (7209.50) was not the real low; P14 now applies to 7163.25.
RULE C1: gate KILLED 13:30 AZ → no new trades until the owner sets a new count. Trade outcomes are still not in the Sheet, so no with/without-gate win rate.

### Wave-End Proposals (new tab, first grading)
| Row | Proposal | Grade |
|---|---|---|
| 2 (12:38) | Subminute RULE BREAK, possible new (C) 7185.00 | **EARLY** — rule break right, but the low went on to 7163.25 (70 min later) |
| 3 (13:38) | Minute RULE BREAK at 7190, must hold 7163.25 if owner sets C there | open (50 min old, not resolved) |
- Wave ends with no proposal row: none (no owner wave-end rows since the tab started at 12:38).
- Hit rate so far: Subminute 0/1 RIGHT (1 EARLY); Minute 0 resolved. By wave type: C 0/1 (1 EARLY).
- **Headline (called before Brian / all wave ends): 0 / 0 resolved.** One candidate (7163.25) was flagged at 13:38, before any owner call — pending.
- No 3+ repeat inside the tab yet → no principle change from the proposals tab today.

### Repeat-miss count
too early 8 (covered by L#2/#4/#6/#14) · rule break kept alive 3 (L#3) · wrong degree 4+ (row 12 pending). **New:** "flat C called before it had run its ES length" 3 calls on 2 legs (12/02 7376 at 1.31 × A; 12/06 7278.75 at 1.27 × A; 12/07 7209.50 at 1.825 × A; final Cs 2.52 and 2.20 × A). Not covered by any lesson → **appended Lessons Learned row 16 (PROPOSED BY LEARNER — owner review).**

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (ii) depth (CANDIDATE low) | **0.603 of (i)** | 7438.25 → 7163.25 = 275 / 455.75; textbook 0.5–0.618 ✓ |
| Minute | (ii) C vs A | **2.20** | 7433.50 → 7163.25 = 270.25 / 122.75 (regular flat; textbook C ≈ A) |
| Minute (ii) C inner | 3 vs 1 / 5 vs 1 | 1.60 / 1.13 | 1 = 7433.50→7316.75 (116.75); 2 = 7396.25; 3 → 7209.50 (186.75); 4 = 7295.25 (12/09 08:10, no overlap with 7316.75); 5 → 7163.25 (132) |
| Subminute | (2) depth | > 1.0 of (1) (R1 broke) | (1) 7212.75 → 7272.25; (2) to 7185 / 7163.25 |
| After-low bounce | first bounce so far | +120.75 in 40 min = 0.45 of C | 7163.25 → 7284.00 (14:00) |
| Note for Friday | ES flat C length | 2.52 × A (12/03) · 2.20 × A (12/09) | see Lessons row 16 |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** the lower-high staircase from 7438.25 made one more low; the 13:00 4h bar is a long-tail hammer at 7163.25 near the (ii) 0.618, closing back near 7270. Still 180 pts above the hard limit 6982.50; (i) intact.
- **Owner count: DEAD.** Minute must hold 7190 broken (13:30 close 7180.50), Subminute A-B-C dead, gate KILLED. **Owner to recount.** Not relabelled here.
- **BEAR CASE first:** the drop from 7438.25 is not a finished (ii) but waves 1-2-3 down (or the 6899 → 7438.25 rally was 3 waves under 7440.50), and the +120 bounce is a fast 3-wave B (P14 main tell: a sharp spike at a news time). Expect a retest: P14 range 0.55–0.95 of the bounce = **7217.50 – 7169.25**. Bear gains on a 10m close < 7163.25, then < 7156.50 (0.618); < 6982.50 kills every up count. Kill of the bear case: > 7440.50.
- **Best up fit (Learner, for the owner):** (ii) C ended **7163.25** as 5 waves (5 ≈ 1.13 × 1), depth 0.603, C 2.20 × A. Under **P14**: A = 7163.25, B = first bounce high (7284.00 so far), C = the retest still to come; wave (iii)'s first wave starts at that C, not at 7163.25. **Must hold 7163.25**; dies on a 10m close below it.
- **Rules:** R1 pass ((ii) above 6982.50). R2 n/a. R3 pass inside C (3 = 186.75 is not shortest). R4: C reads as 5 waves.
- **Status: CANDIDATE. Not CONFIRMED.** Needs a 10m close > **7295.25** (C's wave 4 high: the book's end-of-C proof), then 5 waves up and a 10m close > 7319.75, and the owner's new count. C1 stays on until the owner confirms.
- **Levels (10m closes):** up 7276 / 7284.00 (E18 SELL / bounce high) → 7295.25 (C wave 4: C end proof) → 7319.75 (confirm line) → 7433.50 / 7440.50. Down 7264.25 (0.382, now support) → 7217.50–7169.25 (normal P14 retest) → 7163.25 (C not done) → 7156.50 (0.618; (ii) getting deep) → 7080.00 (0.786) → 6982.50 (every up count dead).

### Flags
- Fed-day closes past a kill line: the 12:10 wick to 7185 and the 13:20 close 7180.50 came inside the FOMC window; price was back 100 pts higher within 40 min. One case only — watch, no proposal. — pending owner review
- Wave-read chart header still reads "SUPERSEDED_BY_SUBMINUTE_ABC" after the kill. — pending owner review

### Waiting for Brian
1. **Recount Minute (ii):** must hold 7190 broke at 13:30; gate KILLED. Learner best fit: (ii) C ended 7163.25 (CANDIDATE, P14: watch for the B-C retest 7217.50–7169.25). — pending owner review
2. **Lessons Learned row 16 (ES flat C length default 2.0–2.618 × A):** yes or no. — pending owner review
3. Lesson #14 rule 3: make "strong reaction" strict (first leg up must not give back more than 0.786)? 1 live case so far. — pending owner review
4. Lessons Learned row 12 (wrong degree: size/time test): yes or no. — pending owner review
5. Lesson wording from Run 9: yes or no. — pending owner review

---

## 2026-12-08 (Tue) — Run 11 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 05:00Z (24 closed 10m bars 10:20–14:10 AZ, 16 × 1h, no more pages). Archive 10m 11/18 → 12/08 13:50 (now needs `from`/`to` as plain dates). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from 6899, 10m 12/07 08:00 → now, plus the wave-read chart. Projects tool OK. Sheet: new owner rows Minute History 39–40 (06:12, 08:41 AZ), Submicro History (13:27 AZ), Lessons Learned #14 (owner, 06:12), and 27 bot Wave Reads (12/07 14:37 → 12/08 14:07). Engine 26 zone UNAVAILABLE in the feed today (no confluence check possible).

**What happened:** price has sat in a 68-pt box **7209.50 – 7277.50** for 26 hours. Overnight Submicro 1 ran 7209.50 → 7273.25 (02:00). At the 07:30 open price wicked to **7277.50** (07:50, 4.25 over S1's top) and closed the bar at its low 7247.75, then fell to **7212.75** (09:00), 3.25 above the C low. Since then: higher lows 7216.25 / 7234.50 / 7250.50 / 7251, three pushes stalled at 7269.50 / 7272.25 / 7272.00 under 7273.25. Last close 7253.75. No kill line touched.

### Calls graded (since Run 10, 12/07 14:23 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Minute (ii) C end 7209.50 → (iii) up (PR #662 12/07 13:03; owner 12/08 06:12, Lesson #14) | Minute | CANDIDATE | **HOLDING** 26 h. Retests 7212.25 (12/07 17:00) and 7212.75 (12/08 09:00); lowest 10m close since 7214.75. Not confirmed: no 5 up, no close > 7319.75 | (ii) 0.502; C 1.825 × A | MIDDAY→OVERNIGHT→OPEN; inside E26 zone 7186–7226; wick lows, closes above | none so far |
| 2 | Submicro 1 = 7209.50 → 7273.25 (owner 06:12) | Submicro | CANDIDATE | **HELD as a pivot**, but its top was wicked by 7277.50 (07:50, close back under) | S1 63.75 = 0.14 of (i) | OVERNIGHT; E18 SELL 7268 / E26 zone floor 7268 | none |
| 3 | "Submicro 2 low so far 7244.75" (owner 06:12, worded as running, not an end) | Submicro | running | S2 went on to 7212.75 (0.95 deep) | — | — | none (wording correct) |
| 4 | Bot 07:37 trigger: "close > 7254.75 then > 7262 → S2 possibly done 7241.50" | Submicro | CANDIDATE (conditional) | **Fired** (07:30 close 7262, 07:40 close 7270) and **FAILED** within 1 h (7216 at 08:40) | S2 at call 0.50 | OPEN 07:30; sweep of S1 top 7273.25 then reversal bar | too early (worded CANDIDATE, no harm) |
| 5 | Bot 08:05: two options, (a) S2 done 7240 / (b) expanded flat B 7277.50, C down | Submicro | CANDIDATE | **(b) right** — 7277.50 was a failed retest of the S1 top (Lesson #5 pattern) | — | OPEN | none (good: two counts carried) |
| 6 | Owner 08:41: invalidation moved 7209.50 → 7190.00 (10m close) | Submicro / Minute | rule/level | Not tested (lowest after 7212.75). Note: moved when price was 6.50 above the old line (08:40 low 7216). Lesson #14 meaning kept: a close 7190–7209.50 still = "C not done", only the C1 kill moved | — | OPEN | flag only, not a miss |
| 7 | Submicro 2 END 7212.75 (09:00) → Submicro 3 up (owner 13:27) | Submicro | CANDIDATE | **HOLDING** 1 h; S3 not yet above 7273.25 (third push 7272.00 rejected 13:50) | S2 depth **0.95** of S1 | OPEN; inside E26 zone; 3.25 above C low | none so far |
| 8 | Bot reads 12/07 14:37 → 12/08 14:07 (27 rows): bear case first, every one CANDIDATE, kill lines stated | all | CANDIDATE | Levels behaved as written | — | — | none. Flag: reads at 13:37 / 14:07 still say "Submicro 2 DOWN in motion" after the owner's 13:27 S2 end |

Totals: 2 owner wave-end calls holding (7209.50, 7212.75), 1 owner pivot held, 1 bot conditional failed (too early, harmless), 1 bot dual read right. **No new miss pattern.**
Lesson check: L#2/#4 CANDIDATE wording ✓ everywhere. L#5 (failed retest of prior high = B) ✓ caught by the 08:05 read. L#8 bear case first ✓. L#3 no rescue ✓. L#14 applied by the owner at 06:12 ✓.
**Lesson #14 back-test (job from the Handbook):** two past C ends that failed would NOT have been flagged by its rule 1 (C must reach the 1.618 × A ↔ 0.5 end zone): 12/02 W4 C 7376 (1.31 × A; end zone 7361–7326 not reached) and 12/06 Minute (iv) C 7278.75 (1.27 × A; zone 7237–7210.50 not reached). One is unclear: 12/03 C 7318 (2.52 × A) went *through* the zone, then failed. Live case 7209.50: rules 1–2 met, rule 3 (strong reaction) is weak — the first leg up was 95% given back. Score so far: 2 for 2 screened out, 1 unclear, 1 open.
RULE C1: gate OK all day (no kill fired), so no new violations. Trade outcomes are still not in the Sheet → with/without-gate win rate can't be computed.

### Repeat-miss count (no new Lessons row)
too early 6 (covered by L#2/#4/#6) · rule break kept alive 3 (L#3) · wrong degree 4+ (row 12 pending). Nothing new at 3+ without a lesson.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Submicro | 2 depth | **0.95 of 1** | 60.50 / 63.75 (7273.25 → 7212.75). Normal W2 range is 0.382–0.786: very deep |
| Submicro | 3 so far vs 1 | 0.93 | 7212.75 → 7272.25 = 59.50; not yet past S1 |
| Minute | (ii) bounce so far | 0.30 of C | max 7277.50 = +68 vs C 224.00 |
| Note for Friday | small-degree W2 depth | Micro ② 0.33 · Submicro 2 0.95 · old Minute (ii) 0.80 | W2s at our small degrees are either very shallow or very deep; textbook 0.5–0.618 rarely seen |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** still a staircase of lower highs from 7438.25; the 12/07 07:35 lower high 7277 is only wicked (7277.50), never closed above. The last 4h candles are small bodies sitting on the (ii) 0.5 / E26 zone: basing, not yet turning.
- **BEAR CASE first:** the 26-h box is a pause inside C, not the end. One reading: wave 4 of C (C wave 1 = 7316.75, wave 3 = 7209.50), with wave 5 of C still due. Best fit **7188.00 (C = 2.0 × A), 2.00 from the zone low 7186** — note this is **2 pts below the owner kill 7190**. The S1 rise was slow and overlapping (looks like 3 waves, R4 open), S2 gave back 95%, and S3 has failed three times under the S1 top. Confirms: 10m close < 7209.50 (C not done), then < 7190 (C1), then < 7156.50. Kill of the wave-4-of-C reading: > 7316.75.
- **Owner count:** Minute (ii) end 7209.50 CANDIDATE → Submicro 1/2 done → Submicro 3 up from 7212.75. Rules: R1 pass (S2 above 7209.50; (ii) above 6982.50). R3/R4 open (S1 not clearly 5 waves). No kill fired → **not** owner-to-recount.
- **Status: CANDIDATE. Not CONFIRMED.** Needs a 10m close > 7273.25 then > 7277.50 (breaks the 4h lower high), 5 waves up, and a 10m close > 7319.75.
- **Levels (10m closes):** up 7273.25 → 7277.50 (S3 under way, 4h lower high broken) → 7293.75 / 7316.00 (S3 1.272 / 1.618) → 7319.75 (confirms (ii) over). Down 7250 (S3 stalling) → 7212.75 (S3 void, S2 extending) → 7209.50 (C not done, Lesson #14) → 7190 (owner kill, C1) / 7188 (bear C = 2.0 × A) → 7156.50 (bear gains) → 6982.50 (every up count dead).

### Flags
- Wave-read chart header and the 13:37 / 14:07 bot reads still show "SUBMICRO 2 DOWN in motion / low so far 7244.75" after the owner set the S2 end 7212.75 at 13:27 (cards/anchors not updated yet). — pending owner review
- Engine 26 zone UNAVAILABLE in the feed most of the day → no confluence or Lesson #14 "inside zone" check by the bots. — pending owner review

### Waiting for Brian
1. Lesson wording from Run 9 ("start wave 1 at the end of the correction, but call the low C only if the A-B-C passes its rules"): yes or no. — pending owner review
2. Lessons Learned row 12 (wrong degree: size/time test before locking a degree): yes or no. — pending owner review
3. Bear target 7188 (C = 2.0 × A) sits 2 pts under your new 7190 kill: a 5th wave of C to 7188 would close just under 7190 and trip C1. Keep 7190 as is (Learner: fine), or move it? Your call. — pending owner review
4. Dashboard wave header stale (Run 8 flag, plus today's S2 label). — pending owner review

---

## 2026-12-07 (Mon) — Run 10 (scheduled, 14:23 AZ)

**Data:** wave-read-inputs since 14:00Z (24 closed 10m bars 10:20–14:10 AZ, 16 × 1h, no more pages). Archive 10m 11/18 17:00 → 12/07 14:00 (the archive now needs `from`/`to`; nothing before 11/18). Charts drawn in /tmp and checked by eye: 4h from 11/18, 30m from 6899, 10m 12/04 → now, plus the wave-read chart. Projects tool OK. Sheet: new owner rows Minute History 34–38 (08:18–09:04 AZ) and 10 bot Wave Reads (09:09–14:07 AZ). The bots are writing again; the Run 6/8 flag about missing reads is closed.

**What happened:** the owner adopted the degree shift at 08:18–08:46 AZ. Minute (i) = 6982.50 → 7438.25 (455.75). Minute (ii) DOWN: A 7315.50 / B 7433.50 / C down. Kill: 10m close < 6982.50. Confirm: 5 waves up + 10m close > 7319.75. The owner also gave LONG OK in the C end zone 7235.00 / 7210.50. Price went through 7235 (08:50) and made a double bottom at **7209.75 (10:50) / 7209.50 (12:50)** on the (ii) 0.5 retrace (7210.50). The lowest 10m close was 7210.50, so no close went below the level. PR #662 (merged 13:43 AZ) publishes **CANDIDATE 7209.50** with a phone alert. Since then: a higher low at 7216.00 (13:30), the first 10m close above the 7230.25 lower high (13:50, 7231.50), last close 7228.50.

### Calls graded (since Run 9, 08:30 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Degree shift: Minute (i) 6982.50→7438.25, (ii) down, hard limit 6982.50 (owner 08:18–08:46; Learner best fit Runs 5–9) | Minute | CANDIDATE | **HOLDING**: no rule broken, price 228 pts above the limit | (ii) depth 0.502 | OPEN | none |
| 2 | C end zone 7235.00 (1.618×A) / 7210.50 (0.5) (owner 08:46) | Minute | CANDIDATE zone | 7235 rung **passed** (−25.50, low 7209.50). The zone as a whole **held**: no 10m close < 7210.50 | C/A 1.825 | OPEN→MIDDAY; E26 zone 7186–7226 (mid 7206); E18 7223.50 / 7226 flipped twice | none as a zone; the single 7235 rung was early |
| 3 | waveEnd CANDIDATE 7209.50 at 0.5 (PR #662, published 13:03 AZ) | Minute (ii) C | CANDIDATE (owner confirms) | **HOLDING** 1h20m: higher low 7216, close > 7230.25 | depth 0.502; C 1.825×A | MIDDAY; 0.5 is 4.50 from E26 mid 7206 (no confluence under the 3.00 rule) | none so far |
| 4 | Bot reads 09:09 → 14:07 (10 rows): bear case first, every one CANDIDATE, kill 6982.50 | Minute / Submicro | CANDIDATE | Levels behaved as written. 11:38 "C a-b-c possibly complete" was followed by a lower low only 0.25 lower | — | — | none (wording correct, L#8 applied) |
| 5 | Learner Run 8/9 levels: 7236.50/7235 next, then 7210.50 normal (ii) | Minute | level | both reached; held at 0.5 | — | — | none |

Totals: 3 wave/level calls holding, 0 failed, 10 bot reads correct. **No new miss.**
Lesson check: L#2/#4 (CANDIDATE) applied everywhere ✓. L#6 depth (W2 ≥ 0.382) met at 0.502 ✓. L#8 bear case first: in every bot read ✓. L#3: no rescue ✓. L#12 (degree size test): proposal still open. The new count's Minute (i) (455.75 / 7 days) is bigger than Minor 1 (415.25 / 3 days) — still a flag.
RULE C1: the count was dead 12/06 18:00 → 12/07 08:46 (owner confirmed the new count). One known trade opened in that window: paper SHORT 3 @ 7279, 12/06 21:35 (Lesson #13) = **1 C1 violation**. Its targets 7226 / 7206 were reachable today (low 7209.50). The trade outcome is not in the Sheet, so a with/without-gate win rate can't be computed yet. The gate is not built.

### Repeat-miss count (no new Lessons row)
too early 5 · rule break kept alive 3 · wrong degree 4+ (row 12 pending). Nothing new reached 3+ without a lesson.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (ii) depth | **0.502 of (i)** | low 7209.50 vs 6982.50→7438.25 (455.75); textbook 0.5–0.618 ✓ |
| Minute | (ii) C vs A | **1.825** | 224.00 / 122.75. Regular flat (B 97%) norm is C ≈ A |
| Minute | (ii) B vs A | 0.965 | regular flat |
| Minute (ii) C inner (one reading) | 3 vs 1 | 1.60 | 1 = 7433.50→7316.75 (116.75); 2 = 7396.25; 3 = →7209.50 (186.75) |
| Note for Friday | flat C length | 1.27 → 1.39 → 1.83 × A | the same leg measured three times as it ran. On ES this flat's C ran far past the textbook C ≈ A. One correction only, so no proposal yet |

### Current count check (4h, 30m, 10m)
- **Higher degree (4h):** a staircase of lower highs from 7438.25 (7433.50 → 7331 → 7319.75 → 7277 → 7245.75 → 7238.50). Today's 10m chart shows the first close above a lower high (7230.25). Price is at the 0.5 of (i) and on top of the E26 zone 7186–7226. Far above 6982.50.
- **BEAR CASE first:** 6899→7438.25 is a 3-wave zigzag under the 11/19 high 7440.50, and the drop is wave 3 down (1.825 × wave 1 so far). Step 1 confirms on a 10m close < 7209.50 (not yet). Bots use < 7156.50. Kill: > 7440.50.
- **Rules:** R1 pass (above 6982.50). R2 n/a. R3 pass inside (i) (① 358 / ③ 204.75 / ⑤ 57.75). R4 open: C has to be 5 waves, and its inner count is not clear.
- **Second up reading (watch):** the bounce from 7209.50 is only **wave 4 inside C** (1 = 7316.75, 3 = 7209.50 at 1.60 × wave 1), so a 5th wave of C to a new low is still due. The best fit is **7188.00 (C = 2.0 × A), 2.00 pts from the E26 zone low 7186.00, a confluence under the owner's rule 4**. 0.5 at 7210.50 has no confluence (4.50 from the midline). The wave 4 of C limit is 7316.75.
- **Status: Minute (ii) end 7209.50 = CANDIDATE. Not CONFIRMED.** Needs 5 waves up from 7209.50 (the bounce so far is small and overlapping) and a 10m close > 7319.75. No owner-to-recount: no kill line has fired.
- **Levels (10m closes):** up 7238.50 → 7245.75 (lower highs; above = wave-4-of-C reading weakens) → 7268.75 / 7277 → 7319.75 (confirms (ii) over) → 7440.50 (kills bear). Down 7209.50 (new low = C still running) → 7188.00 (C 2.0×A + zone edge 7186) → 7156.50 (0.618; bear gains) → 6982.50 (kills every up count; owner recount + C1).

### Waiting for Brian
1. Lesson wording from Run 9 ("start wave 1 at the end of the correction, but call the low C only if the A-B-C passes its rules"): yes or no. — pending owner review
2. Lessons Learned row 12 (wrong degree: size/time test before locking a degree): yes or no. — pending owner review
3. Confirm the (ii) end at 7209.50, or wait for a 5th wave of C toward 7188 / 7186 (Learner: CANDIDATE, not confirmed). — pending owner review
4. Dashboard wave header showing the stale "(iv) C LOW 7278.75 … END CANDIDATE" (Run 8 flag): not rechecked this run. — pending owner review

---

## 2026-12-07 (Mon) — Run 9 (manual LESSON CHECK, 08:30 AZ)

No grading and no repo log PR (requested by whoever fired this run manually); this entry goes to the repo with the next scheduled run. Charts: 1h for 11/19 → 11/25 (archive 10m; the weekend gap 11/20 15:00 → 11/22 16:00 is squeezed out), 30m and 4h from Run 8. /tmp only.

**Owner's idea:** blue ABC down: (0) 7440.50 → (A) 6899 → (B) 7314.25 → (C) 6983.75. Then a new Minute count: (i) 6983.75 → 7437.25, (ii) now. Lesson: "when price bottoms out, label the ABC, then start wave 1 from the end of C."

### 1. Is 7440.50 → 6899 → 7314.25 → 6983.75 an A-B-C? Not by the rules.
- A 541.50; B 415.25 = 76.7% of A; C 330.50 = 0.61 × A, ending **84.75 above** A's end.
- Flat: needs B ≥ 90%. **Fails.** Running flat: needs B ≥ 105%. **Fails.**
- Zigzag: B 76.7% is fine, but C stops far short of A's end. That is a truncated C. Truncation is rare and needs C to be a clear 5 waves. On the 1h chart the drop 7314.25 → 6983.75 looks like **3 waves**: a = 7144.75 (168.50), b = 7240.75 (a big overlapping bounce), c = 6983.75 (257 = 1.53 × a). A C leg has to be 5 waves (R4), so as a C it **fails**.
- Inside 6899 → 7314.25 the picture can be read either way: 5 waves (1 = 6974.75, 2 = 6924.50, 3 → 7142.50, 4 = 7082.50 with no overlap, 5 → 7314.25, 5 extended; R1–R3 pass) or 3 waves (a → 7142.50, b 7082.50, c → 7314.25, c ≈ a). The weekend gap hides part of it.
- Context: 6899 is the owner's Primary ④ low. Calling 6983.75 the end of the correction moves the end of Primary ④ to a higher low and leaves the true low in the middle of the pattern.

### 2. The other reading fits better.
6899 = end of Primary ④ (the lowest point). 6899 → 7314.25 = Minor 1 (a valid 5-wave read). 7314.25 → 6983.75 = Minor 2: a 3-wave zigzag (c = 1.53 × a), 0.80 deep, R1 passes. Minute (i) of Minor 3 starts at 6983.75.
- No rule broken, no truncation, and the correction ends at its own extreme.
- Caveats: the Minor 2 depth of 0.80 is at the deep end of the normal W2 range (0.382–0.786). Minute (i) (453.50) is bigger than Minor 1 (415.25), which is allowed but unusual (Lesson row 12 flag).

### 3. Current count: the same under both readings.
- Minute (i) = 6983.75 → 7437.25 (Micro ① 357.75 / ③ 204.75 / ⑤ 56.75; ④ 7380.50 stays above ① 7340.50: valid impulse, shrinking waves).
- (ii) now. **Hard limit 6983.75** (R1: wave 2 never goes below the wave 1 start).
- It also clears the old R2 problem, because there is no wave 4 overlapping a wave 1 any more.
- (ii) so far: regular flat, A 7315.50 / B 7433.50 (97%) / C low 7241.25 = 1.58 × A, depth 0.432. Normal W2 levels: 7236.50 (C = 1.618 × A), 7210.50 (0.5), 7157.00 (0.618), 7080.75 (0.786).
- **CANDIDATE.** It needs C's own a-b-c to finish and a 10m close back above a lower high (7277, then 7319.75 / 7331; 7433.50 confirms).
- **Bear case still first:** 6899 → 7437.25 is 3 waves under the 11/19 high 7440.50. A 10m close < 7210.50 is the first warning; < 6983.75 kills every up count. Kill of the bear case: > 7440.50.

### 4. The lesson, in one true sentence (proposed wording)
"When price bottoms out, start wave 1 at the end of the correction, but only call the low the end of C if the A-B-C passes its rules (a zigzag's C goes beyond A's end; a flat's B is at least 90% of A); if the decline stops at a higher low in 3 waves, that low is wave 2 of the new trend, and wave 1 started at the true low."
Applied today it gives the same live count: Minute (i) from 6983.75, (ii) now, hard limit 6983.75. It just names 6983.75 Minor 2, not "C".

### Waiting for Brian
1. Lesson wording above: yes or no (Navigator writes it into Lessons Learned after your OK). — pending owner review
2. Labels: 6983.75 = Minor 2 (Learner) or blue (C) (owner chart)? The live count is the same either way. — pending owner review
3. Lessons Learned row 12 (wrong degree): yes or no. — pending owner review

---

## 2026-12-07 (Mon) — Run 8 (scheduled, 08:24 AZ)

**Data:** wave-read-inputs since 12/06 22:00Z (24 closed 10m bars from 04:20 AZ, 16 × 1h, 16 × 30m, no more pages). Archive 10m 11/18 → 12/04 13:50 (archive has nothing before 11/18, so the 4h chart starts there). Charts 4h, 30m (from 6899) and 10m/1h drawn in /tmp and checked by eye. Projects tool OK. Sheet: no new owner rows and no new Wave Reads since Run 7 (bots still silent since 12/04 06:21).

**What happened:** the 07:30 open bar fell 7277 → **7241.25** (10m close 7249.00), through 0.382 (7264.00) and the E18 levels 7268 / 7265.50 that were marked DEFENDED. Since then: sideways 7244–7270, lower highs 7277 → 7270.25 → 7268.75. Last close 7252.75.

### Calls graded (since Run 7, 07:22 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Bounce 7271.25 → 7319.75 is corrective, more down first (Learner Run 7) | Minute | CANDIDATE | **HELD** — new low 7241.25 at 07:30 | — | OPEN 07:30; no big news; wick, close 7249 | none |
| 2 | 10m close < 7264.00 → C extending toward 7236.50 (Run 7) | Minute | level | **HELD** — close 7249 (07:30 bar), low 7241.25, 4.75 short of 7236.50 | C/A 1.58 | OPEN; through E18 7268 / 7265.50 | none |
| 3 | E18 BUY 7265.50 "defended" (tag used in Runs 6–7) | location | — | **FAILED** at 07:30 | — | OPEN | not a wave call; flag only |

Totals: 2 Learner level calls held; 0 owner or bot wave-end calls (none made). No new miss.

### Repeat-miss count (no new Lessons row)
- too early 5, rule break kept alive 3, wrong degree 4+ (row 12 pending). Nothing new at 3+ without a lesson.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (iv)/(ii) depth so far | **0.432 of (iii)** | low 7241.25 (12/07 07:30) vs 453.50 |
| Minute | C vs A (from B 7433.50) | **1.58** | 192.25 / 121.75 (1.618 = 7236.50) |
| Bear case | wave 3 vs wave 1 so far | 1.58 | same legs; 1.618 = 7236.50 |

### Current count check (charts 4h, 30m, 10m/1h)
- **Higher degree (4h):** clean down-staircase from 7437.25; every bounce a lower high (7433.50 → 7331 → 7319.75 → 7314.50 → 7277). Price is between 0.382 (7264) and 0.5 (7210.50). Far above 6983.75.
- **Owner count:** still KILLED since 12/06 18:00 (10m close < 7278.75). No recount in the Sheet. **Owner to recount.** RULE C1 is in force (no new trades until the owner confirms a new count).
- **BEAR CASE first:** 6899 → 7437.25 = 3-wave zigzag under the 11/19 high 7440.50; now wave 3 down from 7433.50, 1.58 × wave 1 so far, 1.618 = **7236.50** (4.75 away). Then a wave 4 bounce and a wave 5 down would be normal. Confirms: 10m close < 7210.50, then < 6983.75. Kill: > 7440.50.
- **Best up fit (degree shift, Minute (ii) of Minor 3):** depth 0.432 is now inside the normal W2 range (≥ 0.382 met); C ≥ 0.618 × A met (1.58). Not met: C's own a-b-c is not clean (the drop from 7314.50 overlaps: 7276 bounce above the 7273 low), no 10m close above a lower high, higher degree still pointing down. A normal (ii) can still reach 7210.50 / 7157.00. Kill: < 6983.75.
- **Rules:** R2 still broken for any count that keeps 7437.25 as (iii) at the owner degree. Expanding diagonal needs < 7105.50 first.
- **Status: CANDIDATE for every count. Nothing CONFIRMED.** 7236.50 alone is not an end signal (no confluence within 3 pts at the low).
- **Levels (10m closes):** down 7241.25 → 7236.50 (C = 1.618 × A / bear wave 3 target) → 7210.50 (0.5; bear step 1) → 7157.00 (0.618; (ii) too deep) → 7105.50 (opens diagonal) → 6983.75 (kills every up count). Up 7277.00 (07:35 lower high; first sign) → 7319.75 → 7331.00 → 7433.50 (confirms a low) → 7440.50 (kills bear case).

### Flags
- Dashboard wave chart header still reads "C LOW 7278.75 HIT … END CANDIDATE" though the kill fired 12/06 18:00 (Navigator to check the header source). — pending owner review
- Wave bots: still no Wave Reads rows since 12/04 06:21. — pending owner review

### Waiting for Brian
1. Recount Minute (iv): count dead since 12/06 18:00; price now 0.432 deep, C = 1.58 × A. Learner best up fit = degree shift; bear case leads on the 4h. — pending owner review
2. Lessons Learned row 12 (wrong degree): yes or no. — pending owner review

---

## 2026-12-07 (Mon) — Run 7 (manual COUNT SESSION, 07:22 AZ)

No grading, no repo log PR (owner request). Live bar feed went UNAVAILABLE at 07:28 (retried once after 60 s); charts (30m, 4h, 1h) drawn from the 07:23 snapshot + archive, /tmp only. Owner facts: kill fired 12/06 18:00 AZ (10m close 7275.00 < 7278.75); card waveEnd = KILLED.
Note: the feed's Sunday 18:00 hour wick low is **7264.00** (= 0.382 of (iii) to the tick), not ~7270.50 (that was the 22:55 low). Today's 7265.50 is a slightly higher low than that wick.

1. **Bear case first.** 6899→7437.25 = 3-wave zigzag under the 11/19 high 7440.50. From 7437.25: wave 1 = 7315.50 (121.75), wave 2 = 7433.50 (97%, deep), wave 3 down now. Wave 3 ≥ 1.618×wave 1 = **7236.50**. The 1h chart is a clean down-staircase since 7433.50 (lower highs 7396.25 → 7331 → 7319.75 → 7314.50), and price keeps failing at the old (i) top 7314.25 (old support now resistance). Confirms: 10m close < 7210.50, then < 6983.75. Kill: > 7440.50.
2. **Bounce 7271.25 → 7319.75 = corrective (3 waves), yes.** Small legs overlap (7295 high, then 7291 low), it ended with a spike only 5.50 over the (i) top, and it was **fully retraced** by 06:50 (7265.50). A rally that is fully given back is a correction, not a new impulse.
3. **Best count.** The owner-degree "(iv) then (v)" is dead (R2 + kill). The only valid up count left is the **Learner degree shift (Minute (ii) of Minor 3, hard limit 6983.75)**. It is the main UP count, but it is **not ahead of the bear case**: both expect more down first, and they only split later. C is extending: C/A = 1.39 (169.50 / 121.75). The ladder is the same for both counts: 7236.50 (C = 1.618×A = bear wave 3) → 7210.50 (0.5) → 7157.00 (0.618). A normal W2 ends at 0.5–0.618, so 7210–7157 is "normal" for (ii). A 10m close under 7157 makes (ii) too deep and favours the bear case. C's own inner a-b-c is not clean yet (no 5 down from 7331), so there is no end signal at 7264/7265.50. **CANDIDATE only; nothing CONFIRMED.**
4. **10m-close levels today**
   - < 7264.00: Sunday wick and 0.382 give way → C extending, heading for 7236.50.
   - < 7236.50: C = 1.618×A done / bear wave 3 on target; watch for a 5-wave finish there.
   - < 7210.50: bear case step 1 confirmed (0.5); (ii) still allowed.
   - < 7157.00: past 0.618 → (ii) too deep; bear case leads.
   - < 7105.50: expanding diagonal only (owner degree).
   - < 6983.75: kills every up count.
   - > 7319.75: breaks the overnight lower high; first sign a low is in (still CANDIDATE).
   - > 7331.00: breaks the Sunday high and the lower-high chain.
   - > 7433.50: confirms (ii)/(iv) is over.
   - > 7440.50: kills the bear case.

### Waiting for Brian
1. Recount: the degree shift is the only valid up count (owner decides). — pending owner review
2. Lessons Learned row 12 (wrong degree): yes or no. — pending owner review

---

## 2026-12-07 (Mon) — Run 6 (scheduled, 07:24 AZ)

**Data:** wave-read-inputs since 12/06 22:00Z (24 closed 10m bars from 03:20 AZ, 16 1h bars from closed 10m, no more pages). Archive 10m to 12/04 13:50. **Gap:** no 10m bars for Sun 16:00 → Mon 03:10 (feed gives only the last 24 × 10m; archive not yet written for 12/06–07), so Sunday was judged on 1h bars (each 1h close = its last 10m close). Charts 10m/1h, 30m, 4h drawn in /tmp and checked by eye. Projects tool OK.
**Bots:** no new Wave Reads rows since 12/04 06:21 AZ (Sunday 16:22 overnight read and today's RTH reads did not write to the Sheet). Flag for Navigator.

### Calls graded (since Run 5, 12/06 12:50 AZ)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | Minute (iv) C = end at 7278.75, (v) up next (owner 12/06 13:26 / 15:39; Submicro card "C 1.272×A HIT") | Minute | CANDIDATE (correct label) | **FAILED.** Sun 18:00 hour wick to **7264.00**; 10m close below 7278.75 confirmed by 22:50 AZ at the latest (hour close 7271.75; exact first bar unknown, gap). Mon: 7266.50 close 06:30, low 7265.50 06:55 | depth 0.35 at call; new low 7264.00 = **0.382 of (iii) exactly**. C/A now 1.39 (was 1.27) | OVERNIGHT (Sunday open); no known news; E26 zone 7268–7308, E18 BUY 7265.50 defended; wick | too early (depth under the 0.382 main target, L#6) + rule break kept alive (R2 overlap accepted, L#3) |
| 2 | (iv) hard limit = (i) top 7314.25; kill = 10m close < 7278.75 (owner 15:19) | Minute | rule/level | **Worked as designed** — the kill fired and named the failure the same night | — | — | none |
| 3 | Learner Run 5 levels: (iv)/(ii) "depth 0.35 under 0.382 → CANDIDATE; next 7263.50" | Minute | CANDIDATE | 0.382 printed (7264.00) within hours | — | — | none (self-graded) |

Totals: 1 owner wave-end call → failed; 1 kill rule worked. Lesson check: L#2/#4 (CANDIDATE label) **was applied** — good, no harm done. L#6 (main target 0.382) **would have caught it**: 0.35 was short and price went to 0.382 to the tick. L#3 (rule break = recount) was **not applied** (owner accepted the R2 overlap).

### Repeat-miss count (no new Lessons row)
- too early: now 5 (Run 1 #4, #5, #7; Run 2 #11; today) — covered by L#2/#4/#6.
- rule break kept alive: 3 (12/03 diagonal 7318; 12/03 black ④ overlap; 12/06 R2 overlap accepted) — covered by L#3.
- No uncovered pattern at 3+. Row 12 (wrong degree) still waits.
- Note for Friday: L#6 hurt twice at Micro (Run 2) but was right at Minute today. Depth minimums may need to differ by degree.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (iv)/(ii) depth so far | **0.382 of (iii)** | low 7264.00 (12/06 18:xx AZ) vs (iii) 6983.75→7437.25 = 453.50 |
| Minute | C vs A (from B 7433.50) | 1.39 | 169.50 / 121.75; was 1.27 at the call |
| Minute | (iii) vs (i) (owner points) | 1.09 | 453.50 / 415.25 |

### Current count check (charts: 4h, 30m, 10m/1h)
- **Higher degree (4h):** lower highs since 12/02 (7437.25 → 7433.50 → 7331 → 7319.75 → 7314.50), price 7273, still far above 6983.75. Two Monday rallies stalled right at the old (i) top 7314.25 — it now acts as a ceiling.
- **Owner count ((iv) done 7278.75, (v) up): KILLED** by its own rule (10m close < 7278.75, owner 15:19: "count dead, owner to recount"). **Owner to recount.** Not relabelled here.
- **BEAR CASE first:** 6899→7314.25→6983.75→7437.25 is a 3-wave zigzag (C = 1.09×A) under the 11/19 high 7440.50; the drop from 7437.25 is the next leg down. Confirms: 10m close < 7210.50 (0.5), then < 6983.75. Kill: > 7440.50.
- **Best up fit (Learner count 2, degree shift):** Minor 1 = 6899→7314.25, Minor 2 = 6983.75, Minute (i) = 6983.75→7437.25, Minute (ii) in progress. 0.382 (7264.00) reached; next 7210.50 (0.5) / 7157.00 (0.618). Kill: < 6983.75. Needs a 5-wave rise from the low and a close > 7433.50 to confirm.
- **Expanding diagonal (owner degree):** needs a (iv) low below 7105.50 first. Not live yet.
- Rules: R2 still broken for any impulse that labels 7437.25 as (iii) at the owner degree.
- **Status: CANDIDATE for every count. Nothing CONFIRMED.** No 5 waves up from 7264, no close > 7433.50.
- **Levels (10m closes):** down 7264.00 / 7265.50 (low; E18 BUY defended) → 7210.50 (confirms bear step 1; 0.5) → 7157.00 → 7105.50 (opens diagonal) → 6983.75 (kills every up count). Up 7314.25 / 7319.75 (Monday lower highs) → 7331 → 7433.50 → 7440.50 (kills bear case).

### Waiting for Brian
1. Recount Minute (iv): the "(iv) done 7278.75" count was killed Sunday night (10m close < 7278.75; low 7264.00 = 0.382). Learner best fit = degree shift (count 2). — pending owner review
2. Lessons Learned row 12 (wrong degree): yes or no. — pending owner review
3. Wave bots wrote no Wave Reads since 12/04 06:21, and their prompts carried the retired 12/03 count (Navigator to check). — pending owner review

---

## 2026-12-06 (Sun) — Run 5 (manual COUNT SESSION, 12:50 AZ, before the open)

No grading (owner request). No repo log PR this run (owner request). Charts drawn from the ES archive 10m (11/20 → 12/04 13:50 AZ), 30m + 4h, kept in /tmp only. Archive misses Fri 14:00–14:50 (late low 7281.25, close 7299.50 per live feed).

**Owner reading (30m chart 12:47):** (iii) 7437; (iv) = A 7318 / B 7432 / C 7278.25; (v) up next.

### Test of the owner's (iv)
| Check | Result |
|---|---|
| Type | Regular flat: B = 7432 is 96% of A (119). Not a zigzag (B too deep), not expanded (B < 100%). |
| C vs A | 153.75 / 119 = 1.29 (C = 1.272×A 7280.75 hit). Passes C ≥ 0.618×A. |
| C's inner a-b-c | Fits complete: a 7432→7316.75 (12/03 23:00) = 115.25; b 7396.25 (12/04 06:30) = 0.69; c 7396.25→7278.25 = 118 = 1.02×a. c could still stretch (c = 1.618×a ≈ 7210). |
| Depth | 0.35 of (iii); main 0.382 = 7263.50 not reached. |
| 10m close beyond B 7432 | No. |
| Rule R2 | **Broken** — (iv) low 7278.25 is below the (i) high 7314.25 (first 10m close under: 12/04 10:30, 7312.50). |
→ The A-B-C shape fits well. Status **CANDIDATE**, and the impulse label fails R2.

### Diagonal?
- Contracting: no ((iii) 454.25 > (i) 415.25).
- Expanding leading diagonal: needs (iv) > (ii) 331.50 → a low **below 7105.50** (and above 6982.75); then (v) > (iii) 454.25 from that low; legs must be zigzags ((iii) is counted as 5 Micro waves → fails unless recounted); owner confirms. **At 7278.25 it does not fit.** A diagonal would need ~170+ more points down first.
→ "(iv) done at 7278.25, (v) up" fits **neither** a normal impulse **nor** a diagonal. **Owner to recount.**

### Counts (bear case first; all levels are 10m closes)
1. **BEAR — 6899→7437 is 3 waves (zigzag A 6899→7314.25 / B 6982.75 / C →7437, C = 1.09×A), near-double-top under 11/19 high 7440.50.** Confirms: < 7210.00, then < 6982.75. Kill: > 7440.50.
2. **BEST FIT (degree shift, keeps every owner Micro label): Minor 1 = 6899→7314.25, Minor 2 = 6982.75, Minute (i) of Minor 3 = 6982.75→7437 (Micro ①–⑤), Minute (ii) = 7437→7278.25 (the owner's A-B-C).** No overlap problem. (ii) depth 0.35 is below the 0.382 W2 minimum (Lesson #6) → CANDIDATE; usual (ii) levels 7263.50 / 7210.00 / 7156.25. Confirms: impulsive move up and > 7432 then > 7440.50. Kill: < 6982.75. Caveat (Lesson row 12): this Minute (i) (454.25) is bigger than Minor 1 (415.25) — possible in an extending 3, but flag it.
3. **Expanding diagonal (owner's degree).** Needs (iv) low 7105.50–6982.75, then (v) > (iii). Kill: < 6982.75, or a new high before 7105.50 is reached.
4. **Owner's (v)-up from 7278.25 (as drawn).** Breaks R2 → not valid as an impulse. If owner keeps it anyway: targets (v) = 0.618×net (i)–(iii) (538) → **7610.75**; (v) = (i) 415.25 → **7693.50**; diagonal (v) > (iii) → **> 7732.50**. Confirms (iv) ended: > 7432. Kill of "(iv) done": < 7278.25.

**(iv)/(ii) status: CANDIDATE** (no close > 7432; depth under 0.382; R2 open).

### Levels for tonight (10m closes)
Up: 7314.25 (back above (i) high) → 7432 (B; confirms the low) → 7440.50 (kills bear case 1).
Down: 7278.25 (new low = (iv)/(ii) not done) → 7263.50 (0.382) → 7210.00 (0.5; confirms bear case 1 first step) → 7105.50 (opens diagonal) → 6982.75 (kills every up count).

### Waiting for Brian
1. Recount Minute (iv): R2 broken; owner's (v)-up as drawn is not a valid impulse or diagonal. Learner's best fit = count 2 (degree shift). — pending owner review
2. Lessons Learned row 12 (wrong degree): yes or no. — pending owner review
3. Bot prompts still carry the retired 12/03 count; overnight bot at 16:22 AZ. — pending owner review

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (iv) B vs A | 0.96 | regular flat |
| Minute | (iv) C inner c vs a | 1.02 | 118 / 115.25 |
| Minute | (iv) C vs A | 1.29 | near 1.272 |

---

## 2026-12-06 (Sun) — Run 4 (scheduled, 12:48 AZ)

Market closed (Sunday; ES reopens 16:00 AZ). No new bars, bot reads or owner rows since Run 3. Nothing graded; count unchanged (Minute (iv) CANDIDATE, R2 broken → owner to recount). Waiting items 1–3 from Run 3 still pending owner review.

---

## 2026-12-06 (Sun) — Run 3 (scheduled, 12:42 AZ)

Market closed (Sunday; ES reopens 16:00 AZ). No new bars, no new bot reads (last 12/04 06:21 AZ) and no new owner rows since Run 2. Nothing new to grade; count status unchanged (Minute (iv) CANDIDATE, R2 broken → owner to recount).

**Waiting for Brian (carried from Run 2):**
1. Recount Minute (iv): R2 broken 12/04 10:30 (close 7312.50 below (i) high 7314.25). Expanding-diagonal bull case needs your confirm. — pending owner review
2. Lessons Learned row 12 (wrong degree): yes or no. — pending owner review
3. Bot prompts still carry the retired 12/03 count; the overnight bot runs at 16:22 AZ today (Navigator). — pending owner review

---

## 2026-12-06 (Sun) — Run 2 (manual first-run back-test, before the 16:00 AZ open)

**Data:** 10m bars from the ES bar archive (`/api/v1/es-bar-archive?tf=10m`), 11/18 17:00 → 12/04 13:50 AZ, ESZ6; plus live 10m bars 12/04 11:00–14:50 AZ. `wave-read-inputs` only returns the last ~16 h whatever the `since`, so the archive was used for the back-test.
**Missing:** the weekend/holiday gaps 11/20 14:50 → 11/22 16:00 and 11/27 11:10 → 11/29 16:00. Wave Reads only start 11/30 18:21, so the bots made no calls before then.
**Feed vs owner values:** archive prints 6898 / 7313.25 / 6982.50 / 7343 / 7222.75, where the owner has 6899 / 7314.25 / 6982.75 / 7340.50 / 7223.50. Owner values are used; the difference is 1–3 pts.

### A) Back-test: every wave-end call, 11/20 → 12/04
| # | Call (when) | Degree then → now | Outcome |
|---|---|---|---|
| 1 | 6899 = Primary W4 low (owner 11/23) | Primary | holds (no close < 6982.75 since) — still CANDIDATE, see B |
| 2 | 6900 = Minor W2 low (owner 11/23) | Minor → Primary W4 / Minute start | wrong degree |
| 3 | 7314.25 = Minor W1 / Micro W1 (11/29, 12/01) | → Minute (i) | price held; wrong degree |
| 4 | 6982.75 = Minor W2 / Micro W2 (11/29, 12/01) | → Minute (ii) | price held; wrong degree |
| 5 | 6982.75→7340.50 = Micro W1 (11/29) → Submicro (12/01) → Micro ① (12/03) | → Micro ① | price held; degree changed twice |
| 6 | W2 = expanded flat A 7223.50 / B 7376.50 / C down (owner 11/30; bots stretched B to 7384.25, 7408, 7411.25 = 137–160% of A) | Submicro | **FAILED** 12/01 09:00 (close 7415.50 > 7412.75). W2 had ended at 7223.50 |
| 7 | W2 = 7223.50, W3 up (owner 12/01 10:53) | → Micro ② | **HELD** |
| 8 | W3 top 7428.25 (bot 12/01 16:21, owner ~17:00) | Submicro → Micro ③ | HELD; wrong degree |
| 9 | 7380.50: W4 A or W4 done, dual (owner 12/02 04:51) | → Micro ④ | "W4 done" was right |
| 10 | 7438.25 = W4 B, expanded flat (owner 12/02 10:20) | → Micro ⑤ = Minute (iii) end | **FAILED** |
| 11 | W4 done 7375.50 / 7376 (engine + owner 12/02 20:49–21:57) | Submicro | **FAILED** 12/03 02:50 (close 7361.25) |
| 12 | W4 done 7318, DIAGONAL (owner 12/03 11:33) | → Minute (iv) A | **FAILED** 12/04 10:30 (close 7312.50) |
| 13 | 7432 = inner 1 / Submicro (1) (owner 12/03 12:21) | → Minute (iv) B | **FAILED** (count dead 12/04 08:00) |
| 14 | (2) done 7394.25 (owner chart 12/03 15:40) | Submicro | **FAILED** 16:19 (only A) |
| 15 | (2) zigzag, C down, hold 7318 (owner 12/03 16:19) | Submicro | **FAILED** 12/04 08:00 (close 7317.50) |
| 16 | Micro ④ 7318 / ⑤ up (degree recount 12/03 15:44) | Micro | **FAILED** 12/04 10:30 |
| 17 | Bot reads 12/04 (conditional "fits C done 7316.75, owner to mark") | Submicro | no miss (worded as CANDIDATE) |
| 18 | Minute (iii) end 7437 (owner 12/06) | Minute | HELD (first 10m close < ④ 7380.50 = 12/02 16:50, 7375.75) |

Score: 18 calls. Price ends held 9 (#1–5, 7–9, 18), of which 5 were at the wrong degree. Failed 8 (#6, 10–16). 1 no-miss conditional.

### Lessons vs history (would it catch the miss / would it block a right call?)
| Lesson | Catches | Blocks a right call? |
|---|---|---|
| #1 check 5 waves of next degree before calling B | #10, #16 | no |
| #2/#4 CANDIDATE until C ≥ 0.618×A + C's a-b-c + 10m close beyond B | #11, #12, #14, #15 | **delays** Micro ④: its "close beyond B" (> 7428.25) first came at 12/02 06:30, the same bar as the ⑤ top. Confirmation would have come at the very top. |
| #3 rule break = recount, no diagonal rescue | #12, #16 | no |
| #5 failed retest of prior high at midline = B | #13 (7432 vs top 7437, midline 7432.75); also fits #6 the other way (B "broke" the prior high 7340.50, so #5 says not corrective) | no |
| #6 depth minimum (W2 ≥ 0.382, W4 ≥ 0.236) | none clean: #11 was 0.255 of the then-W3 (passes); #12 0.56 (passes) | **YES, twice:** Micro ② = 0.327 (real end) and Micro ④ = 0.233 (real end). In call #6 it would have backed the wrong flat. |
| #7 risk-off flag | n/a (not built; BTC drop 12/04 matches deep (iv)) | — |
| #8 higher degree leads + bear case first | #10, #11, #12, #16 (all built bottom-up on 10m) | no |
| #9 note | — | — |
| #10 inside W3, test dip/new high as ④/⑤ | #10, #16 | no |
| #11 shrinking waves + break of ④ = impulse over | #10, #11 (fired **12/02 16:50 close 7375.75**, the exact bar called "W4 done"), #16 | no |

**Takeaways**
- The best catchers were #11, #8 and #2/#4. #11 would have reversed the 12/02 evening call on the same bar.
- #6 is the only lesson that hurt: 2 real Micro ends would have been blocked, and it caught nothing. That is 2 cases, below the 3-case bar for a proposal. Flag for the Friday report: depth minimums may need Micro-degree values.
- #2's "close beyond B" is too slow for a short ⑤. Pair it with #11.

### B) Current count, before the open
**Owner count:** Minute (iv) down. A 7318 (12/03 05:15), B 7432 (12/03 11:00), C low 7278.25 (12/04 13:20). Fri close 7299.50 (late low 7281.25 @ 14:40).
**R2:** first 10m close below (i) high 7314.25 = **12/04 10:30 (7312.50)**. A normal impulse is broken. → **OWNER TO RECOUNT** (Lesson #3).
*Correction to Run 1:* Run 1 said a diagonal can't fit. That is only true of a **contracting** diagonal. An **expanding** diagonal is still possible (below).

**Higher degree first.** Primary W4 = A 7885 → 7316, B 7677, C 6899 (owner 11/23). The rally from 6899 topped at 7437/7438.25. On the feed, the 7438.25 top is 99.6% of the 11/19 → 11/20 drop (7440.50 → 6898) and 0.69 of the W4 C leg.

**BEAR CASE 1 (different count, deepest).** 6899 → 7314.25 → 6982.75 → 7437 is a 3-wave zigzag, not wave 1 (C = 1.09 × A; C = A is the usual zigzag). It is a near-double-top under the 11/19 high 7440.50. Primary W4 would then not be over.
- Confirms: 10m close < 7210.00 (0.5 of (iii)), then < 6982.75 (the zigzag B / (ii) low), then < 6899.
- Kills: 10m close > 7440.50 (above the 11/19 high and the 7437 top).

**BEAR CASE 2 (deeper correction, count still up).** The drop from 7437 keeps going. Levels: 0.5 of (iii) 7210.00, 0.618 of (iii) 7156.25, C = 1.618 × A 7239.50. On the whole 6899 → 7437 rally: 0.5 7168.00, 0.618 7104.50.
- Confirms deeper: 10m close < 7278.25, then < 7239.50.
- Kills every up count: 10m close < 6982.75.

**BULL CASE (owner must confirm): leading EXPANDING diagonal = Minor 1, (i)-(v).**
| Diagonal check | Status |
|---|---|
| Position: leading diagonal at wave 1 (R6) | PASS |
| (iii) > (i) (expanding): 454.25 > 415.25 | PASS |
| (iv) overlaps (i) (required in a diagonal) | PASS |
| (iv) > (ii) (expanding): needs (iv) > 331.50 → low below **7105.50**. Now 158.75 | **NOT MET** |
| (iv) stays above the (ii) low 6982.75 | PASS so far |
| (v) > (iii): (v) must run > 454.25 from the (iv) low (e.g. from 7105 → above ~7559) | not started |
| Legs are zigzags (Handbook R6, Lesson #3 fix): (iii) is counted by the owner as 5 Micro waves → **FAILS** unless recounted as a zigzag (① 357.75 = A, ② = B, C 7223.50→7437 = 213.50 = 0.60 × A, so it fits). (i) on 1h: 6898 → 7104.25 → 7075.75 → 7142.50 → 7082.50 → 7313.25, which can be read either way | OPEN |
| Wedge (1-3 and 2-4 lines diverging) | can't check until (iv) ends |
| Owner confirms | needed |
- So the diagonal **needs more downside first**: a (iv) end between 7105.50 and 6982.75 (0.786 of (iii) = 7080.00 is inside). Then (v) has to clear 7437 and be longer than (iii).
- Kills: 10m close < 6982.75. Also dead if (iv) turns up from above 7105.50 and (v) can't beat (iii).
- Other bull reading (no diagonal, against the owner's 12/06 label): 7437 was only the first wave of a longer (iii), and 7278.25 is its pullback. Kill: < 6982.75. Confirms: impulsive 10m closes above 7440.50.

**Is (iv) CONFIRMED? NO, it is CANDIDATE.**
| Checklist | |
|---|---|
| Depth ≥ 0.236 (main 0.382): 0.35 | pass |
| C ≥ 0.618 × A: 153.75 / 119 = 1.29 | pass |
| C's own a-b-c complete | unclear (the 12/04 06:50 push to 7396.25 sits inside C) |
| 10m close above B 7432, or 5 waves up from 7278.25 | no (Fri bounce 7314.50, then 7281.25) |
| Higher degree agrees | no |
| No rule broken | **R2 broken** |

### C) Flag: bot prompts are stale
The RTH :07, RTH :37 and overnight wave-bot prompts (checked in the scheduled-task list) still carry the **retired 12/03 count**: Micro ⑤ up from 7318, Submicro (2) WATCH table, kill 7315.50 / 7318, "cap 7532.75". Both kills fired on 12/04. The overnight bot's next run is **today 16:22 AZ**, right after the open. Not edited by the Learner; this is for Navigator and the owner.

### Ratio table additions
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | rally 6899→7437 vs prior drop | 99.6% (feed 7438.25 vs 7440.50 → 6898) | near double top |
| Minute | (ii) | 0.80 of (i) | from 6982.75 |
| Minute | (iv) so far vs (ii) | 158.75 vs 331.50 (0.48) | expanding diagonal needs > 1.0 |
| Micro | C of zigzag reading of (iii) | 0.60 × A | 213.50 / 357.75 |

### Waiting for Brian
1. Recount Minute (iv) (R2 broken 12/04 10:30). If you want the expanding-diagonal bull case kept, you must confirm it.
2. Lessons row 12 (wrong degree): yes or no.
3. Bot prompts: update to your recount before tonight's 16:22 overnight read (Navigator).

---

## 2026-12-06 (Sun) — Run 1 (first run, baseline)

**Market:** closed since Fri 14:50 AZ (Sunday, not a CME holiday). Last close 7299.50. No new bot reads since 12/04 06:21 AZ. Because there was no earlier log, this run graded the week of 12/01–12/04.
**Inputs:** Handbook + Handover read (Projects OK). Sheet: Lessons Learned, Start Here, Minor, Minute, Micro and Submicro History, Wave Reads (99 rows). Price: wave-read-inputs since 12/04 13:00Z (24 closed 10m bars + 16 1h bars, no more pages).

### Calls graded (point in time)
| # | Call (made) | Degree | Status at call | Outcome | Ratio | Tags | Miss type |
|---|---|---|---|---|---|---|---|
| 1 | W3 top 7428.25 (bot 12/01 16:21 "W3 END TEST CONFIRMED"; owner ~17:00) | Submicro → really Micro ③ | called CONFIRMED | **HELD** as an end (price); degree wrong | ③/① = 0.57 | CLOSE/overnight; 2.50 under E26 midline 7432.75 | wrong degree |
| 2 | Dual scenario: 7380.50 = W4 A **or** W4 done (owner 12/02 04:51) | Submicro → Micro ④ | CANDIDATE | Scenario 2 (W4 done) was right; owner then picked scenario 1 at 10:20 | ④ = 0.233 of ③ | overnight | none (good: two counts carried) |
| 3 | 7438.25 = B of W4 expanded flat (owner 12/02 10:20) | Submicro | taken as fact | **FAILED** — was Micro ⑤ = Minute (iii) end | — | OPEN; wick through E26 midline, 10m close back under | one wave behind; shrinking waves missed (L#1, #10, #11) |
| 4 | W4 done 7375.50/7376, W5 up (engine "W4 END PROPOSED" + owner 12/02 20:49–21:57) | Submicro | CONFIRMED by owner | **FAILED** 12/03 02:50 (10m close 7361.25) | 0.14 of Minute (iii) | evening/overnight; wick | too early (L#2, #6) |
| 5 | W4 done 7318, DIAGONAL (owner 12/03 11:33) | Submicro → really Minute (iv) A | CONFIRMED by owner | **FAILED** 12/04 10:30 (10m close < 7315.50) | 0.26 of (iii) | overnight low; overlap of ① | rule break → diagonal rescue (L#3) |
| 6 | 7432 = Submicro (1) of ⑤ (owner 12/03 12:21) | Submicro | taken as fact | **FAILED** — was B of Minute (iv); count dead 12/04 08:00 | B = 0.96 × A | MIDDAY; 0.75 under E26 midline 7432.75, below 7437 top | failed retest read as impulse (L#5) |
| 7 | (2) done 7394.25 (owner chart 12/03 15:40) | Submicro | taken as fact | **FAILED** same day 16:19 (owner: only A) | — | MIDDAY | too early (L#4) |
| 8 | (2) C down, B 7422.50, must hold 7318 (owner 12/03 16:19) | Submicro | CANDIDATE | **FAILED** 12/04 08:00 (10m close < 7318) | — | OPEN | follows #5/#6 |
| 9 | Bot reads 12/04 04:22 / 06:21: "close >7375/7384 fits C done 7316.75 (owner to mark)"; flagged card 7395 as wrong | Submicro | CANDIDATE (conditional) | C kept going (7278.25 at 13:20) | — | overnight; at E18 SELL 7380.50 | **none** — wording correct, flag of card was right |
| 10 | Minute (iii) end 7437 (owner 12/06, after the fact) | Minute | CONFIRMED | **HELD** — broke Micro ④ 7380.50 (7376 wick 12/02; close 7361.25 12/03 02:50) | (iii)/(i) 1.09 | OPEN, news-free; E26 midline | — |

Totals: 10 calls → 2 held, 7 failed, 1 open-ended (good conditional). Every failed call came from the Submicro/Micro labelling; the Minute map was right.

### Miss types this week
- too early: 3 (#4, #5, #7) — covered by Lessons #2/#4/#6.
- one wave behind / shrinking waves: 2 (#3, #6) — covered by #1, #5, #10, #11.
- diagonal rescue: 1 (#5) — covered by #3.
- **wrong degree: 4+** (6899–7314.25 / 6982.75 as Minor then Micro then Minute; 6982.75–7340.50 as Micro → Submicro → Micro; 7428.25 Submicro → Micro ③; 7438.25 / 7376 / 7318 Submicro W4 legs → Minute (iv) A). **Not covered** → appended Lessons Learned row 12, PROPOSED BY LEARNER (owner review).

### Back-test of approved rules on the final (red) count
- Rule #6 depth minimum would have kept two REAL ends as CANDIDATE: Micro ② = 0.33 of ① (minimum 0.382) and Micro ④ = 0.233 of ③ (minimum 0.236). Cost: confirmation later, not a wrong call. Watch it; 2 cases, no proposal yet.
- Rules #2/#4 (C ≥ 0.618×A, C's a-b-c, 10m close beyond B) would have blocked calls #4, #5 and #7.
- Rule #11 (shrinking waves + break of ④) would have flagged #3 at the 12/02 evening break of 7380.50.

### Measured-ratio table (ES)
| Degree | Wave | Ratio | Case |
|---|---|---|---|
| Minute | (iii) vs (i) | 1.09 | 454.25 / 415.25 (not extended) |
| Minute | (ii) depth | 0.80 of (i) | deep, sharp |
| Minute | (iv) depth so far | 0.35 of (iii) | low 7278.25 (12/04 13:20), CANDIDATE |
| Minute | (iv) B vs A | **0.96** | A 7437→7318 = 119; B 7432 → regular-flat range (90–105%), not expanded |
| Minute | (iv) C vs A so far | 1.29 | 7432→7278.25 = 153.75; regular-flat norm is C ≈ A |
| Micro | ② depth | **0.33 of ①** | 117 / 357.75 — below the 0.382 minimum |
| Micro | ③ vs ① | 0.57 | 204.75 / 357.75 (shrinking) |
| Micro | ④ depth | **0.233 of ③** | 47.75 / 204.75 — at the 0.236 minimum |
| Micro | ⑤ vs ③ | 0.28 | 57.75 / 204.75 (short 5th, marginal new high) |

### Current count check (owner count = Minute (iv) down: A 7318, B 7432, C low 7278.25)
- **R2 broken:** (iv) low 7278.25 is below Minute (i) high 7314.25, with 10m closes down to 7285.25. A wave 4 may not enter wave 1. A diagonal does not fit either ((iii) 454.25 is longer than (i) 415.25). → **OWNER TO RECOUNT.** (Lesson #9 says "(iv) lined up exactly"; it does not mention the overlap.) *[Corrected in Run 2: only a contracting diagonal is ruled out.]*
- Higher degree: Minor 1 from 6899; Primary 5 / Intermediate (1) unchanged.
- Bear case: 6899 → 7314.25 → 6982.75 → 7437 is a 3-wave move (C ≈ 1.09 × A), not an impulse. Confirmed by a break of 6982.75.
- Bull alternate without the overlap: 6899 → 7314.25 = (i), 6982.75 = (ii), and 6982.75 → 7437 is only the first small up wave of (iii), with 7278.25 its pullback. Same kill: 6982.75.
- Status: **CANDIDATE.** There is no 10m close above B 7432 and no 5 waves up from 7278.25 (Friday bounce 7314.50, close 7299.50).
- Levels: C = 1.618 × A 7239.50; (iv) 0.5 7210.00; hard kill for every up count 6982.75.

### Waiting for Brian
- Lessons Learned row 12 (wrong degree): approve yes or no.
- Recount of Minute (iv) because of the overlap with (i).
