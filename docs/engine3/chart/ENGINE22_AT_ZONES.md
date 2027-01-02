# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|

(starts with the Engine 22 Zone Learner's first run)

No counted moments on Dec 18 (no Submicro fib inside an approach-side midline buffer was reached by price). Week Dec 14–18 total: 1 counted moment (Dec 17 02:10 AZ, 7103.25 vs 7106, BROKE_THROUGH — row on the Dec 17 branch / PR #950).

## Daily notes

### 2026-12-18 (Fri; Thursday 16:00 AZ open → Friday 15:00 AZ close; 30-min notes 07:35 – 13:35 AZ saved, no overnight notes, 14:05 / 14:35 AZ notes not saved)
- **Counted fib-at-midline moments: 0.** TURNED 0 · GRABBED_AND_TURNED 0 · BROKE_THROUGH 0.
- **Card through the day:** overnight to ~11:30 AZ Submicro A DOWN (from the Dec 17 14:00 AZ high); count voided by Engine 22 at 07:50 AZ, card build failed 11:24 AZ (count gate UNKNOWN). From 11:30 AZ Submicro **W5 UP** (W1 7236 → 7292.75, W2 7268, W3 7360, W4 7346.75, W5 end CANDIDATE 7383.75 at 10:27 AZ, confirmed only by a 10m close below W4 and the owner's yes; ESH7 display = card + 63.75). W5 boxes (ESH7): 0.618 7381.75 TOUCHED (before publish, not graded), 1.0 **7403.50** WATCH, 0.618 7423.50 WATCH. Not confirmed by the owner to the close; NEXT row (correction after W5) not started.
- **Correction to the 07:35 – 11:35 AZ hourly notes (contract mix):** those notes compared the A-down card prices **untranslated** (ESZ6) with ESH7 zones. Translated (+63.75): A start 7276.75 (the Dec 17 W3-end high), 0.236 7235.25 TOUCHED, **0.382 7209.50**, .5 7188.75, .618 7167.75, .786 7138.25, 1.0 7100.50. So the "0.618 7104 vs 7106 midline" leftover was not real (true 7167.75, no midline), and Engine 3's copy (0.382 7209.50) was the right one. Engine 22's own 07:50 AZ void ("10m close 7218.75 above the A start 7213.00") also looks like it compared a raw card price with an ESH7 close — flag for the Engine 22 Manager / Recorder, not changed here. Price did go above the real A start 7276.75 from ~07:50–08:00 AZ, so the count was dead anyway by ~08:00.
- **Near-miss, not counted (NO_TOUCH):** A-down 0.382 **7209.50** sat 3.50 above the **7206** midline (zone 7186–7226, buffer 6, approach from above → buffer 7206–7212, fib inside). Engine 3 next fired ENGINE22_ALERT ×4 (00:00, 00:31, 00:38, 02:09 AZ, price 7224–7232). Session low **7218.50** (Dec 17 19:40 AZ) stopped 9.00 above the fib and 6.50 above the buffer, then price ran +165 to 7383.75 → NO_TOUCH. Publish time of 7209.50 vs the 19:40 low cannot be checked point in time from today's feed.
- **Static fib at a midline that price never reached:** W5 1.0 **7403.50** sat 5.50 under the **7409** midline (zone 7390–7428, buffer 5.7, approach from below, inside) from 11:30 AZ; afternoon high 7379.25 (14:00 AZ), 24 short of the fib, close 7373 → NO_TOUCH. Engine 18 at 7409: UNTESTED / UNDEFENDED, no size class (feed STALE at the close).
- **Midline / edge events with no counted Engine 22 fib (grey-zone log, not scored):**
  - 7268 bottom (zone 7268–7308), 07:40 AZ: sweep to 7258.75 under the bottom, closed back inside → **grab and turn** at the edge; then held break up through 7288 mid and 7308 top (08:00–08:30 AZ, heavy volume opening drive).
  - 7335.25 bottom, 08:50 AZ: sweep to 7332.50, closed back inside → **grab and turn** at the edge.
  - 7354.25 midline: held break up 09:20–09:30 AZ (buyers take mid); 10:30–11:00 AZ three 10m pierces from above (lows 7348.50, 7352.75, 7353), each closed back above on the same candle → **grabs that turned** (bounces 7–9.25); 34 10m closes in a row above it to the close. Engine 18 midline vote BROKEN / FAILING, BIG (sellers' side failing).
  - 7354.25 midline, 13:50 AZ: dip from 7365 into the approach buffer (low 7358, 3.75 above the midline), closed 7374.75 on the same candle on the **heaviest 10m volume bar of the session** → **turn without a pierce**.
  - 7373.25 top: broken up 09:30–10:00 AZ (high 7383.75 10:27), back inside 10:30; then swept and closed back at 13:00, 14:00, 14:10, 14:20, 14:50 AZ (7376 tried 4× from below, a ceiling) → **grabs** at the top, no held break either way.
- **Sign check (grab vs real break, day 5: Dec 14–18):** "a grab closes back on the same or next 10m candle" held again (07:40, 08:50, 10:30–11:00, the top sweeps). "The heaviest 10m bar of the session is a grab / turn, not the break" held **Dec 16, 17, 18** but failed **Dec 14, 15** (heaviest bar was the real break) → 3 for / 2 against, so it does not separate grabs from breaks; and none of it sits at a counted Engine 22 fib (1 moment all week, 0 grabs). **No proposal.**
- Proposals: none.
