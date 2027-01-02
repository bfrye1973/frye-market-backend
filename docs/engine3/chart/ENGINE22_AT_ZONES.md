# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|

No counted moments yet (Dec 11: none inside the approach-side buffer).

## Daily notes

### 2026-12-11 (first trading day logged; notes 07:05–14:35 AZ, overnight not covered)
- **Counted fib-at-midline moments: 0.** No Submicro card level sat inside the approach-side buffer of a midline while price came near.
- Engine 22 feed for the session starts 06:25 AZ (first Submicro pivot); overnight (price inside 6988–7034, low 6990.50 at 01:25 AZ, through the 7011 midline per the 10m picture) has no point-in-time card record, so nothing could be scored there.
- **Near miss 1 (not counted, far side):** card C DOWN (P14 A-B-C), 0.786 **7010.25** vs midline **7011** (zone 6988–7034, buffer 6.90, approach from above = 7011–7017.90). 0.75 pts past the midline. Engine 3 next fired ENGINE22_ALERT on it 4× (07:09–08:08 AZ). Price: C low **7031.75** (08:00 bar, wick into the 7034 top), 13.85 short of the buffer edge 7017.90 → **NO_TOUCH**; then +97 to 7128.75. Count later changed: yes — C-down card replaced 10:29 AZ by red (A) up 6990 → 7126.50 / (B) down (owner card choice).
- **Near miss 2 (not counted, display-only level, far side):** C-extension `redAc` 0.786 **7107.75** vs midline **7106** (zone 7082–7130, buffer 7.20, approach from below = 7098.80–7106). 1.75 past the midline; TOUCHED on the 09:30 10m bar (Engine 22 event 09:40). Not a card level at that time (card was C DOWN). Price ran on to 7128.75 (1.25 short of the 7130 top; `redAc` 1.0 7127.50 also touched), then chopped at 7106 until sellers held a break from the 12:10 10m bar; 7106 never got a Submicro fib inside the buffer the rest of the day.
- Rest of the day (red (B) down from 7126.50): 0.236 7094.25 (12:30) and 0.382 7074.25 (13:20) TOUCHED — neither near a midline (7106 is 11.75 / 31.75 away; 0.382 sat 7.75 under the 7082 bottom edge). (B) low so far 7063.25 (14:00 AZ, 5 short of 0.5 7058.25). Close 15:00 AZ **7082.75**, at the 7082 bottom; last 30 min −1 (range 7080.50–7086).
- Grey zone: nothing to learn today (no poke-through at a counted fib).
- Seen for the Lead (not a proposal): Engine 3 next's ENGINE22_ALERT treats the buffer as both sides of the midline (fired on a fib 0.75 past it); this learner counts the approach side only (owner Dec 10, #762).
