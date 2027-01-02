# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|

(starts with the Engine 22 Zone Learner's first run)

No counted moments on Dec 24 (rows for Dec 17 / Dec 18 / Dec 21 / Dec 22 are in open PRs #950, #976, #1035, #1062; Dec 23 notes in #1073).

## Daily notes

### 2026-12-24 (Thu, Christmas Eve early close; Wednesday 15:00 AZ open → Thursday 11:00 AZ close (12:00 CT); 30-min notes 07:35 – 10:35 AZ saved (:35 runs only), no overnight notes)
- **Counted fib-at-midline moments: 0.** TURNED 0 · GRABBED_AND_TURNED 0 · BROKE_THROUGH 0. Running tally since Dec 14 unchanged: **4 counted moments, 4 broke through, 0 turned.**
- **Card all day:** Submicro **C UP inside Micro B UP** (stage `SUBMICRO_C_UP_IN_MICRO_B_1223`, owner count CURRENT, count health ALIVE; ESH7 = card + 63.75; wrong if a 10m close below 7353.75 chart = card 7290.00). All six C boxes (chart 0.618 7387.50 … 1.618 7442.00) were already TOUCHED on Dec 23, so the card published **no untouched level all session**; next on the card: the DOWN impulse after C completes (not started). Engine 22 did not change or kill the count. New Submicro pivots (all inside the 7470–7510 zone): highs 7499.25 (09:30 AZ), 7499.75 (10:25 AZ); lows 7483.75 (09:45 AZ), 7483.25 (10:40 AZ).
- **Why nothing to count:** the only owner midline price reached was **7490** (zone 7470–7510, buffer 6, approach from below), and no Submicro fib sat within 6 pts of it (closest, the touched 1.618 7442.00, is 48 below). Overnight range 7440 (Dec 23 18:05 AZ low) – 7466.50 never reached the 7428 top / 7409 midline below or the 7470 bottom above. Engine 3 next logged **0 ENGINE22_ALERT** wakes today.
- **Grey-zone log (not at a counted Engine 22 fib, not scored):**
  - **7470 bottom (from below), 06:40 – 07:30 AZ:** pushed into the bottom, 10m "bottom broken down" closes 7463.25 / 7464.00 (06:50, Engine 3 GO SHORT 07:15), then swept to 7457.75 on the 07:30 bar and closed back → **grab and turn** up; price ran through the bottom to the midline by 08:30.
  - **7490 midline, 08:30 AZ to the close:** buyers took it by held break (08:30 10m close 7491.75); then 2.5 h of chop 7483.25 – 7499.75 around it; sellers' break failed at 10:50 (close back 7487 → 7496.50) — **grab that turned**; the 11:00 bar closed 7488.25 just under it and the session ended there (close 7490.25). Highs 7499.25 / 7499.75 stopped under 7500 twice ("break failed" marks on the 10m picture). Engine 18 at 7490 at the close: vote FAILING (sellers' defence failing), buyers held 6 of the last 13 midline tests, sweep closed back; 7510 top BIG, UNDEFENDED, untested; feed STALE after the early close.
  - Engine 3 next: 5 GOs (4 LONG / 1 SHORT), all ended CHOP_NEGOTIATION; 4 negotiation alerts at 7490 (08:15, 09:45, 10:45, 11:15 AZ).
- **Sign check (grab vs real break, Dec 14–24):** "a grab closes back on the same or next 10m candle" held again (07:30 bottom sweep, 10:50 midline). "The heaviest 10m bar is a grab / turn, not the break": today's heaviest 10m bar (late session, ~10:50 AZ per the 10m picture) was the failed sellers' break that closed back → a grab; tally **4 for / 3 against**, still does not separate them. Neither sign sits at a counted Engine 22 fib (0 grabs among 4 counted moments). **No proposal.**
