# ES Active Move v3 — rule sheet (owner-approved Dec 16 2026, 13:22 AZ; arrow 1 margin owner-approved Dec 22 2026, 08:29 AZ; arrow 9 owner-approved Dec 22 2026, 08:33 AZ)

Written from scratch; it does not wrap the old 30m Parent rule. **Decisions use finished 10-minute candles; finished 30-minute candles confirm.** Shadow and evidence only, never a trade call.

## The box (one box, owned only by this card)
- **Forms** when 4 finished 10m candles in a row overlap (each candle's range overlaps the common range of the others) and the whole range (highest high − lowest low of those 4) is no wider than 2 × a normal 30m candle. A normal 30m candle is the average high − low of the last 24 finished 30m candles.
- **Edges** = the highest high and lowest low of the candles that formed it.
- **Never stretches.** A later wick outside the box that closes back inside is a REJECTION (counted, shown); it does not move an edge. Only a new box replaces the box.

## States and colours
| State | Colour | Means |
|---|---|---|
| NEGOTIATING | yellow | price inside the box. Show the box, how long it has held, rejections at each edge, and any 100-level inside it or within 15 pts (e.g. "7,000 round number") |
| BREAKOUT_UP / BREAKOUT_DOWN | green / red | a finished 10m candle closed outside the box by the breakout margin (arrow 1). Not confirmed yet |
| TRENDING_UP / TRENDING_DOWN | green / red | confirmed: a finished 30m candle closed outside the box (same side). Show points from the box edge, the best price, and points now |
| FADING | yellow | a breakout or trend gave back more than half of its points (box edge → best) |
| FAILED_BREAKOUT | yellow | a finished 10m candle closed back inside the box after a breakout. Shown for 30 minutes, then NEGOTIATING (same box) |
| CLOSED / NO_DATA | gray | market closed or data missing / stale |

## Transitions (one rule per arrow)
1. NEGOTIATING → BREAKOUT_x: a finished 10m close outside the box by **at least 2 pts or 10% of the box width, whichever is bigger** (owner Dec 22 2026). A close outside but closer than that stays NEGOTIATING; the box does not move.
2. BREAKOUT_x → TRENDING_x: a finished 30m close outside the box on the same side.
3. BREAKOUT_x → FAILED_BREAKOUT: a finished 10m close back inside the box. The box is kept.
4. FAILED_BREAKOUT → NEGOTIATING: 30 minutes pass (3 finished 10m candles) inside the box.
5. TRENDING_x or BREAKOUT_x → FADING: more than half of (box edge → best) given back, measured on finished 10m closes.
6. TRENDING_x, FADING or BREAKOUT_x → NEGOTIATING with a NEW box: a new box forms (4 overlapping candles, width rule).
7. FADING → TRENDING_x: a new best beyond the old best on a finished 10m close.
8. Before the first box of a session exists: NO_BOX_YET (gray) until one forms. Never guess a box.
9. FADING or FAILED_BREAKOUT → BREAKOUT the other way: a finished 10m close past the **other** edge of the box by the same margin as arrow 1 (2 pts or 10% of the box width, whichever is bigger). Same box (owner Dec 22 2026).

## Never
- Never stretch a box. Never use a forming candle. Never read ahead.
- Never write buy / sell / long / short / GO.
- No old-rule wrappers: no use of resolveDirectionalMoveParent or the v1 tactical character.



---
_Above: the owner-approved text, copied exactly from issue #937. Below: added by the developer (constants, how the code reads the sheet, open questions). Code: `services/core/logic/engine29/v3/esActiveMoveV3.js`; published in shadow at `marketCharacter.vnext.cards.activeMoveV3`; memory `engine29-vnext-active-move-v3.json` (own file)._

## Constants
| Name | Value | Source |
|---|---|---|
| `BOX_CANDLES` | 4 finished 10m candles in a row | sheet |
| `BOX_MAX_WIDTH_MULT` | 2 × a normal 30m candle | sheet |
| `NORMAL_30M_BARS` | average high − low of the last 24 finished 30m candles (as of the 4th candle's close) | sheet |
| `FADE_GIVEBACK_FRAC` | more than 0.5 of (box edge → best), on a finished 10m close | sheet |
| `FAILED_SHOW_10M_BARS` | 3 finished 10m candles (30 min) | sheet |
| `BREAKOUT_MIN_PTS` / `BREAKOUT_BOX_FRAC` | breakout close ≥ max(2 pts, 0.10 × box width) past the edge | sheet (owner Dec 22 2026) |
| `ROUND_NUMBER_STEP` / `ROUND_NUMBER_NEAR_PTS` | 100-levels inside the box or within 15 pts of it | sheet (shared `v2/roundNumber.js` constants) |
| `NO_DATA_MISSING_10M_BARS` | 2 finished 10m bars missing in Globex hours → NO_DATA | **guess, to be tested** (sheet says "stale" without a number) |
| `TRANSITIONS_KEPT` | 300 | memory size cap, display only |

## How the code reads the sheet (traceable, no extra rules)
- **Overlap:** "each candle's range overlaps the common range of the others" is true exactly when all 4 candles share a price: `max(lows) ≤ min(highs)`.
- **Best** = best high (UP) / best low (DOWN) since the breakout candle (manager decision Dec 12: best = high/low). Points from the box edge.
- **Close on the edge** counts as inside.
- **Session:** the Globex session (18:00 ET open). The machine restarts at each session open in NO_BOX_YET (arrow 8). Every box candle is from the current session.
- **CLOSED** = Globex closed now; **NO_DATA** = no finished 10m bar / contract unknown / stale (constant above). The machine state behind them is kept as `machineState`, never shown as new.
- **One 10m arrow per finished 10m candle**, checked in this order: BREAKOUT_x: 3, 6, 5 · TRENDING_x: 6, 5 · FADING: 6, 9, 7 · FAILED_BREAKOUT: 9, 4 · NEGOTIATING: 1 · NO_BOX_YET: 8. Then a 30m candle that closed at the same time applies arrow 2.
- **Rejections** are counted on candles that start in NEGOTIATING or FAILED_BREAKOUT and close inside the box with a wick outside (both edges can count on one candle).
- **Restart:** memory keeps the machine; with no usable memory (missing file, new session, other contract, memory newer than the bars) the card replays the session's finished bars from the session open and gets the same answer (`recovery` is labelled).

## Open questions (literal reading used until the owner decides)
1. **Which 4 candles can form a NEW box during a move (arrow 6)?** Literally "4 overlapping candles"; but the 4 candles ending at the breakout candle usually overlap (3 inside the box + a small break), which would end every breakout on its own candle. Used: **all 4 candles must close after the breakout candle.**
2. **Arrow 5 on the breakout candle.** One arrow per candle, so a long-wick breakout candle goes BREAKOUT → FADING on the **next** candle if its close is still more than half back. In the Dec 10–16 replay FADING follows a breakout often (the breakout candle's wick sets the best).
3. **10m and 30m closing at the same time** (every :00 / :30): the 10m arrow is applied first, then arrow 2. So a breakout on the :30 10m close plus the 30m close outside = BREAKOUT and TRENDING at the same minute.
4. **FAILED_BREAKOUT and a close outside the box in its 30 minutes.** The table says "shown for 30 minutes, then NEGOTIATING"; arrow 4 says "30 minutes pass (3 finished 10m candles) inside the box". Used: NEGOTIATING after 3 finished 10m candles in any case (no arrow leaves FAILED_BREAKOUT otherwise, so the card could stick); closes outside in that window are logged (`CLOSES_OUTSIDE_DURING_FAILED`). The next candle in NEGOTIATING can break out again.
5. **FADING → TRENDING_x when the move was never confirmed by a 30m close** (it faded from BREAKOUT_x). The sheet says TRENDING_x; used as written.
6. **FADING after a close back inside the box.** No arrow from FADING to FAILED_BREAKOUT or NEGOTIATING (same box). Used: stays FADING until a new box (6), a close past the other edge (9, owner Dec 22 2026) or a new best (7).
7. **A 30m close outside while FADING** has no arrow; nothing happens.
8. **"Session"** for arrow 8 read as the Globex session (18:00 ET), not the stock-market session.
9. **"In a row" with a missing 10m bar** (data gap): the 4 newest finished bars in the list are used; a gap is not filled.
