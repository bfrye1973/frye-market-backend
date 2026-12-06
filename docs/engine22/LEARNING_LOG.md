# Engine 22 — wave-call learning log (Learner)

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
