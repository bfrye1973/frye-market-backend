# Engine 22 at the zones — every Submicro fib-at-midline moment (Engine 22 Zone Learner)

One row per moment a Submicro fib level sat within the zone buffer of an owner zone midline and price came near it.
Point in time (Engine 22 publish times only). Sanitized summaries, never raw bars. Newest at the bottom.

| Date / time (AZ) | Zone / midline | Submicro wave + dir | Fib ratio @ price | Dist. to mid | Expected turn | E18 liquidity | Outcome (TURNED / GRABBED_AND_TURNED / BROKE_THROUGH / NO_TOUCH) | +30 / +60 min | E4 volume | Count later changed? |
|---|---|---|---|---|---|---|---|---|---|---|

No counted moments yet (Dec 14: none inside the approach-side buffer).

## Daily notes

### 2026-12-14 (Mon; Sunday 16:00 AZ open → Monday 15:00 AZ close; 30-min notes 16:05 Sun – 14:35 Mon AZ)
- **Counted fib-at-midline moments: 0.** TURNED 0 · GRABBED_AND_TURNED 0 · BROKE_THROUGH 0.
- **16:05 Sun – 08:05 Mon AZ: nothing scorable.** Contract roll open: bars / Engine 18 on ESH7, Submicro card on ESZ6, translation PENDING_OWNER (CONTRACT_MISMATCH, touches + kill rules paused, P16 stand-down). Seen but not counted: display-only (A)-C 1.382 sat 7.00 below the 7169.75 midline (approach side, below) all night; price turned at SELL 7167 at 04:45 AZ (2.5 short of the midline, ~−17.5 after) — would have read TURNED at the buffer, unscored.
- **From 08:35 AZ (roll done, #850; ESH7 = card + 63.75, count gate OK):** card red (B) DOWN, then owner recast 10:34 AZ to blue Submicro c DOWN inside Micro (B). No card fib inside a midline buffer at any note: (B) 0.786 7083.00 sat 1.35 outside the 7074.75 buffer (8.25 above the midline); (B) 1.000 7053.75 / Micro (B) 1.000 7055.25 sat at the 7051.75 zone bottom, not the midline (fib-at-zone-edge, not counted); c 1.618 7099.75 sat 2.00 above the 7097.75 zone top (fib-at-zone-edge, not counted). After 14:00 AZ the (A)-(B)-(C) was VOID: no live Submicro levels to the close.
- **Midline events with no Engine 22 fib (grey-zone log, not scored):**
  - 7169.75 (zone 7145.75–7193.75), overnight: the midline flipped side 5+ times on 10m closes (18:40, 19:10, 20:30, 22:40, 23:10 AZ ...), several pokes of 1–4 pts closed back (grabs); held break up 07:30–07:50 AZ (opening drive, biggest volume of the session), then held break down from 08:40 AZ (B down).
  - 7074.75 (zone 7051.75–7097.75), 10:20–10:30 AZ: fast drop from above (−56), poked the midline ~8.75 (low 7066), one 10m close below (7073.50), back above on the next 10m candle and held above → looks like **grab and turn**; no fib there (nearest (B) 0.786 7083.00 just outside the buffer).
  - 7074.75, 13:50 AZ: one heavy-volume 10m candle 7077.75 → 7049.75 straight through the midline and the zone bottom (**broke through**), low 7038.75 on the 14:00 bar (wick 7.5 under the 7046.25 Minute kill line, but that bar closed 7069.50 — no kill close), swept bottom reclaimed; 10m closes back above the midline from 14:30 AZ (7077.25, 7078.75, close **7076.50** at 15:00 AZ). Engine 3 next GO_LONG from 14:45 AZ.
- Signs seen (one day only, not a pattern): the midline grab (10:20–10:30) came on a fast drop and was closed back on the next 10m candle; the real break (13:50) came on the heaviest 10m volume of the day and closed 25+ pts beyond. Watch for this again on days with a counted fib.
- **Data notes for the Lead (not proposals):** Engine 26 HIGH_CONFLUENCE flagged subC.1 7072.00 near the 7074.75 midline from 11:05 to 13:35 AZ, but that was the untranslated ESZ6 price (ESH7 7135.75) → false flag. Engine 3 next did not read the card until ~11:35 AZ (ENGINE22_CONTRACT_MISMATCH). Engine 3 next re-logged Dec 11 GO_START/GO_END pairs on the old zone over the weekend.
- Proposals: none (no sign repeated on 3+ days with a counted moment).
