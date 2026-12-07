# Engine 22 — wave-call learning log (Learner)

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
