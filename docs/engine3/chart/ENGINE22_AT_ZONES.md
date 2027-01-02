# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|

(starts with the Engine 22 Zone Learner's first run)

No counted moments on Dec 28 (rows for Dec 17 / Dec 18 / Dec 21 / Dec 22 are in open PRs #950, #976, #1035, #1062; Dec 23 / Dec 24 notes in #1073, #1079).

## Daily notes

### 2026-12-28 (Mon; Sunday 16:00 AZ open → Monday 15:00 AZ close; 30-min notes 07:35 – 13:35 AZ saved (:35 runs only), no overnight notes, 14:05 / 14:35 AZ notes not saved)
- **Counted fib-at-midline moments: 0.** TURNED 0 · GRABBED_AND_TURNED 0 · BROKE_THROUGH 0. Running tally since Dec 14 unchanged: **4 counted moments, 4 broke through, 0 turned.**
- **Card all day:** Submicro **W3 UP, developing** inside Micro W3 UP (owner count CURRENT; ESH7 chart = card + 63.75; wrong if a 10m close below 7353.75 chart = card 7290.00). All six boxes (chart 0.382 7374.50 … 1.618 7442.00) were already TOUCHED before the session, so **no untouched level was published all day**; next on the card: W4 DOWN after W3 completes (not started). Engine 22 did not change or kill the count (still the same text on Engine 3 next at 15:03 AZ). Confirmed Submicro pivots in the hourly notes: low 7441 (07:40 AZ), low 7448.75 (09:05), high 7470.5 (09:55), high 7480 (11:40), low 7469.5 (12:05), high 7484.25 (12:35). Scanner counts invalidated 07:20, 11:30, 12:50 AZ (scanner info only, no label change).
- **Data gap at the close:** Engine 22 wave-read-inputs answered **UNAVAILABLE / RESPONSE_TOO_LARGE** at 15:06 AZ for both a full-session and a 40-min window (retried after 60 s, same). Count gate shows UNKNOWN for that reason; the AI wave reader flagged it as a data failure, not a rule break. Card facts above come from the hourly notes and Engine 3 next. Engine 18 feed STALE at the close (6.4 min old).
- **Why nothing to count:** the only owner midline price reached was **7490** (zone 7470–7510, buffer 6, approach from below), and no Submicro fib sat within 6 pts of it (closest, the touched 1.618 7442.00, is 48 below). Engine 3 next logged **0 ENGINE22_ALERT** wakes and 0 negotiation alerts today.
- **Not counted, and why:** the **1.618 7442.00** lined up with the session lows (7443.50 at 00:53 AZ; **7441 at 07:40 AZ**, 1.00 under it) and price turned up from there (+29.75 to 7470.75 by 08:15; +44.50 to the 7485.50 high by ~13:30). Looks like a fib turn, but 7442 is not within the buffer of an owner midline (28 under the 7470 bottom, and the touch was not new: the level was already TOUCHED) → logged, not scored.
- **Grey-zone log (not at a counted Engine 22 fib, not scored):**
  - **7490 midline, Sunday open 16:00–16:05 AZ:** opened 7488.50, first 10m candle spiked to **7498** (8 through the midline, 2 under SELL 7500), Engine 18 logged a buyers' midline test, then sold off the same candle and kept falling → a **grab that turned down** (−54.50 to 7443.50 by 00:53 AZ). Never back to the midline all day.
  - **7470 bottom:** sellers broke it overnight (Engine 18 BROKEN 10× from 16:35 AZ, zone exit 22:36); from below it was swept 08:15 AZ (7470.75, turned back), Engine 3 GO SHORT; bottom broken back up 10:00–10:10 (closes 7464.75 / 7468.75 per the reader), then swept from above 11:20 (7467) and 12:00 (7469.50), each **closed back inside on the same candle** → grabs that held the floor. Engine 18 at the close: 7470 RECLAIMED / DEFENDED.
  - **Under 7490, 11:25 AZ to the close:** 32 10m closes in a row below the midline; 7485.50 tried 5× from below and turned back (a ceiling, 1.50 into the buffer, 4.50 short of the midline). Engine 18 at 7490: UNTESTED this visit, UNDEFENDED, size NORMAL.
- **Sign check (grab vs real break, Dec 14–28):** "a grab closes back on the same or next 10m candle" held again (Sunday-open 7498 spike, 11:20 and 12:00 bottom sweeps). "The heaviest 10m bar is a grab / turn, not the break": today's heaviest 10m bar (~13:50 AZ per the 10m picture) was a quick drop to 7471, 1 pt above the bottom, that closed back up → a turn; tally **5 for / 3 against**, still does not separate them (and it was not a sweep of a level). Neither sign sits at a counted Engine 22 fib (0 grabs among 4 counted moments). **No proposal.**
- **Engine 3 next (day log, shadow):** 3 GOs (0 LONG / 3 SHORT, all SIDE_WINNING), 2 entries OK, 0 ENGINE22_ALERT, 0 negotiation alerts; GO_SHORT at the close (start 7465.50, 32 10m closes under the midline).
- **What stands out (descriptive, not a probability):** a third day in a row with no new Submicro level published — W3 has run 40+ pts past its last box (1.618 7442) and the card has nothing at the 7490 midline. Until W3 ends and W4 DOWN boxes appear, there is nothing for this job to count at the zone. Still 4 counted moments total; too few to say anything about trust.
- Proposals: none. Weekly scorecard: Friday.
