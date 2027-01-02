# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|

(starts with the Engine 22 Zone Learner's first run)

No counted moments on Dec 23 (rows for Dec 17 / Dec 18 / Dec 21 / Dec 22 are in open PRs #976, #1035, #1062).

## Daily notes

### 2026-12-23 (Wed; Tuesday 16:00 AZ open → Wednesday 15:00 AZ close; 30-min notes 07:35 – 13:35 AZ saved (:35 runs only), no overnight notes, 14:05 / 14:35 AZ notes not saved)
- **Counted fib-at-midline moments: 0.** TURNED 0 · GRABBED_AND_TURNED 0 · BROKE_THROUGH 0. Running tally since Dec 14 unchanged: **4 counted moments, 4 broke through, 0 turned.**
- **Card through the day:** until late morning Submicro **A DOWN** (from 7398.75 chart), count **VOID** from 06:30 AZ (10m close above the A start). Recounted by the owner to **Submicro C UP inside Micro B UP** (stage `SUBMICRO_C_UP_IN_MICRO_B_1223`; a 7344.25 → 7398.75, b end 7353.75 at Dec 22 19:30 AZ; chart = card + 63.75). The C card was published between the 11:35 note (still A DOWN) and the first Engine 3 ENGINE22_ALERT on its 1.0 (12:30 AZ). C boxes (chart): 0.618 7387.50, 0.786 7396.50, 1.0 **7408.25**, 1.272 7423.00, 1.382 7429.00, **1.618 7442.00** — all TOUCHED by the close (1.618 on the 14:00 AZ 10m bar). Wrong if a 10m close below 7353.75 chart; count health ALIVE, owner count CURRENT, not changed or killed after the recount.
- **Correction to the 12:35 / 13:35 AZ hourly notes:** they called the C 1.0 7408.25 vs the 7409 midline "BROKE_THROUGH" (touch 07:50 AZ). That touch (07:40 AZ bar, high 7413.75) came about 4.5 h **before** the C card was published, so by the point-in-time rule it is **not counted**. After publish, price stayed 12+ pts above 7409 (afternoon floor 7425.75) and the fib sits on the far side of the midline from price → no counted touch. Six Engine 3 ENGINE22_ALERT wakes on 7408.25 / 7356 today were all standing levels, not live touches.
- **Not counted, and why:**
  - **A-down 0.786 7356.00 vs the 7354.25 midline (1.75 apart, approach side from above):** the session low **7353.75 at Dec 22 19:30 AZ** is 0.50 under the midline and 2.25 under that fib, then price turned up (+52.75 to 7406.50 by 06:30 AZ; +101.25 to the 7455 high at 14:45 AZ). Looks like a fib-at-midline turn, but the A-down card's publish time cannot be checked point in time from today's feed (Engine 3's first logged alert on 7356 is 00:00 AZ, after the low), and the owner's recount later made that low the Submicro b end. Logged here, not scored.
  - **C 1.618 7442.00 (14:00 AZ):** not near an owner midline (14 above the 7428 top, 28 below the 7470 zone). Price went through it to 7455 (14:45 AZ), no turn.
- **Grey-zone log (not at a counted Engine 22 fib, not scored):**
  - **7409 midline, 07:40 AZ:** spike to 7413.75 (4.75 through the midline from below), BREAK FAILED / sellers defended, back under the 7390 bottom on the same hour → **grab and turn** (the level where the C 1.0 later appeared).
  - **7409 midline, 10:55 AZ onward:** buyers took it (10m close 7415.75, Engine 3 GO LONG), never closed back under → held break up.
  - **7428 top:** swept 11:50, 12:00, 12:10 AZ and closed back inside each time (**grabs**); then 2 h hugging it and broke out ~13:15 AZ; top re-tested from above 3× at 7425.75 (13:30 wick 7426.25) and held → old ceiling became a floor. Engine 18 at the close: 7428 BIG, vote BROKEN; 7409 BIG, vote BROKEN; 7390 BIG, DEFENDED.
  - **7390 bottom / 7400 / 7379 buy levels:** swept and held repeatedly (picture: BUY 7400 swept 7×, BUY 7379 swept 3×), each closed back → grabs that turned up.
- **Sign check (grab vs real break, Dec 14–23):** "a grab closes back on the same or next 10m candle" held again (07:40 at 7409, the three 7428 sweeps); the real 7428 break never closed back. "The heaviest 10m bar is a grab / turn, not the break": today the heaviest 10m bar (~13:50 AZ, per the 10m picture) was the **real break** up through 7428 → tally 3 for / 3 against, it does not separate them. Neither sign sits at a counted Engine 22 fib (0 grabs among 4 counted moments). **No proposal.**
- **Engine 3 next (day log, shadow):** 6 GOs (3 LONG / 3 SHORT), 11 entries OK, 6 ENGINE22_ALERT events, 3 negotiation alerts at 7409 (07:45, 08:05, 10:45 AZ); WAIT at the close (no Engine 26 zone).
- **What stands out (descriptive, not a probability):** today Engine 22's best line-up with a midline (7408.25 vs 7409, 0.75 apart) only appeared after a recount, hours after price had already reacted there (a grab and turn at 07:40). The levels line up with the owner's midlines in hindsight; point in time they were not there yet. Still 4 counted moments total; too few to say anything about trust.
- Proposals: none. Weekly scorecard: Friday.
