# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-22 07:20 (Engine 3 wakes 07:20 / 07:30 / 07:40) | 7390–7428 / **7409** (buffer 5.7, approach from below) | W5 UP (end CANDIDATE; card changed to A DOWN by 08:35) | 1.0 @ **7403.50** (published Dec 18) | 5.50 below | W5 ends at the fib → turn DOWN | 7409 NORMAL size, vote BROKEN, untested; 7390 bottom BIG, BROKEN | **NO_TOUCH** — closest 7390.75 (7390 bottom tried 3x, 12.75 short of the fib), then fell to 7366.25 / 7357; not in the turn tally (no touch) | n/a (no touch); price ~−17 by 08:05 | not in feed | **Yes** — 08:35 AZ card became Submicro A DOWN (W5 complete per owner at 7434.50, Dec 21 07:30), so the 7403.50 fib left the card |

(starts with the Engine 22 Zone Learner's first run)

## Daily notes

### 2026-12-22 (Tue; Monday 16:00 AZ open → Tuesday 15:00 AZ close; 30-min notes 07:35 – 13:35 AZ saved (:35 runs only), no overnight notes)
- **Counted fib-at-midline moments: 0.** TURNED 0 · GRABBED_AND_TURNED 0 · BROKE_THROUGH 0. One NO_TOUCH row (07:20 AZ, W5 1.0 7403.50 under the 7409 midline, price stopped at the 7390 bottom). Running tally since Dec 14 unchanged: **4 counted moments, 4 broke through, 0 turned** (rows for Dec 17 / Dec 18 / Dec 21 are in open PRs #976 and #1035).
- **Card:** started the day as Submicro **W5 UP** (1.0 7403.50 the level under 7409). By the 08:35 AZ note it became **Submicro A DOWN** (stage `SUBMICRO_A_DOWN_AFTER_W5_COMPLETE_1222`, W5 complete per owner at the Dec 21 07:30 high 7434.50; card wrong on a 10m close above 7434.50). Six boxes (chart prices) 0.236 7413.75, 0.382 7401.00, 0.5 7390.75, 0.618 7380.25, 0.786 7365.50, 1.0 7346.75 — **all TOUCHED** by the close; next on the card: B UP after A completes (no B card published yet). Count health ALIVE, count gate OK, no stand-down. Scanner shadow logged a count invalidated at 14:05 AZ; the card did not change.
- **Follow-up on the Dec 21 rows (PR #1035):** their "count later changed?" is now **Yes** — Engine 22 (owner) ended W5 at 7434.50, so the W5 1.0 7403.50 that broke through three times on Dec 21 was a fib of a wave that had already finished at 07:30 that morning (the 02:50 row came before the end, the 08:10 and 10:30 rows after it).
- **Not counted, and why:**
  - **00:00 AZ wake (W5 1.0 7403.50 vs 7409, price 7406.25):** price came from **above** (session opened 7416), the fib sits on the far side of the midline → non-approach side. Price kept falling (Engine 3 SHORT on 7409 from 23:45 AZ).
  - **11:59 / 12:08 / 14:10 AZ wakes (A-down 0.236 7413.75 vs 7409, 4.75 away):** the fib sits **above** the midline while price came from below → far side; price never got within 17 pts of it (session-end high 7391.75).
  - **A-down 1.0 7346.75 vs 7354.25:** 7.50 apart, outside the 5.7 buffer.
- **Grey-zone log (not at a counted Engine 22 fib, not scored):**
  - **7354.25 midline + 1.0 7346.75, 10:20 – 11:00 AZ:** sellers took the midline by a **held break** (two 10m closes under it, 10:20 bar close 7346 and the next, per the 10:35 / 11:35 notes), low **7344.25 (10:30 bar)** = 2.50 under the 1.0 and 10.00 under the midline, back above it on the third close, then buyers took the midline by held break at 11:00. **From the 7344.25 low: +30 min (11:00 bar close 7360.25) +16.00; +60 min (11:30 bar close 7376.25) +32.00.** Session low; price never came back to the midline (closest 7368, tried 2x from above at 13:00–13:10). Note for the grey zone: a **held break (2+ closes beyond) that still turned within ~40 min** — a counter-example to "two closes beyond = real break".
  - **7390 bottom (from below), late session:** price climbed back to it from 13:50 AZ (10m closes 7386.25 → 7390.75), bottom swept by the 14:50 bar (7389.50) and closed back inside; close 7390.75, 18.25 under the 7409 midline. Engine 3 shadow GO_SHORT (14:05 AZ at 7387.50) with a "green 10m candle against the SHORT" warning at the close.
  - **0.786 7365.50 (not at a midline), 08:05 AZ:** price went 8.50 past it to 7357 and snapped back +27.75 in two 10m bars.
- **Sign check (grab vs real break, Dec 14–22):** "a grab closes back on the same or next 10m candle" — the 7390 bottom sweep (14:50) fits; the 7354.25 midline today does **not** (two closes beyond — a held break — then it turned on the third). "The heaviest 10m bar is a grab / turn, not the break": today's heaviest bar (13:50 AZ, green, into the 7390 bottom) was neither — tally stays 3 for / 2 against. Neither sign sits at a counted Engine 22 fib. **No proposal.**
- **Engine 3 next (day log):** 21 GOs (12 LONG / 9 SHORT), 18 entries OK, 7 ENGINE22_ALERT events, 2 negotiation alerts (7354.25, 10:05 and 10:45 AZ). Engine 18 at the close: 7409 NORMAL size, vote BROKEN, untested this visit; 7354.25 BIG, DEFENDED, untested; feed STALE (6.5 min old).
- **What stands out (descriptive, not a probability):** today Engine 22's levels mostly sat **beside** the owner's midlines rather than on them (7.50 and 4.75 away, both on the wrong side), and the one big turn of the day (7344.25) came 2.50 past an Engine 22 1.0 and 10 past a midline, outside the buffer. Still 4 counted moments total; too few to say anything about trust.
- Proposals: none. Weekly scorecard: Friday.
