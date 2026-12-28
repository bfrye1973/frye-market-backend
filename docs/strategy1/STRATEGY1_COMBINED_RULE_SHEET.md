# Strategy 1 — Combined: ES Master line + Engines 3 & 4 at the zone (RULE SHEET)

**Owner:** Brian. Locked Dec 27 2026, 17:51 AZ: "Lock down all the rules, what we've talked about with merging these two strategies together. Then have another developer keep an eye on what you do."
**Status:** rule sheet only. **No code until the owner approves this sheet.** Then: replay → independent review → owner checks the chart → live shadow next to PAPER. No live orders.
**Replaces:** `STRATEGY1_UPDATE_ES_MASTER_AND_TRAIL.md` (Dec 26–27 draft) wherever they differ.
**How to read it:** every rule has a number. Code must carry the same numbers. Anything not written here is not a rule — it goes to section 9 ("Owner's call") until Brian decides.

Short words used below: **line** = the ES Master line on the chart; **10 EMA** = the 10 EMA on 30-minute candles; **zone** = an owner zone from Engine 1's file; **midline** = the middle of a zone.

---

## 1. Which way (direction)
1. **Line colour** (2-point buffer, owner Dec 27):
   - turns **green** at 60; goes back to yellow only under 58.
   - turns **red** under 48; goes back to yellow only at 52 or more.
   - (Tested Dec 27: changing to red 46/44 or green 61/62 did not help sideways markets. Bands stay as above.)
2. **Green → longs only. Red → shorts only. Yellow → no new trades.**
3. **10 EMA side:** a new long only if the last 30-minute candle closed **above** the 10 EMA; a new short only if it closed **below** it.

## 2. Way in A — at a zone (the old Strategy 1, slow and careful)
4. **Midline cross:** the line is red, and a 30-minute candle closes **below the midline** of the zone price is in, after price had closed **above** that midline since the last trade ended. (Mirror for longs: green line, close **above** the midline after a close below it.)
5. **Engine 3 confirms:** Engine 3 shows GO in the same direction (its normal 10-minute confirmation, with its own locks).
6. **Engine 4 confirms:** Engine 4 shows volume on the same side (its normal two 5-minute bars).
7. **All of rules 2, 3, 4, 5 and 6 true → enter 3 contracts** at the close of the candle that completes them.

## 3. Way in B — a fast move (the flip)
8. **Flip:** the line **changes colour** and the 30-minute candle **closes past the 10 EMA** in the new direction (green + close above → long; red + close below → short). Enter 3 contracts at that close. Inside or outside a zone. No Engine 3 / 4 needed.
9. **If a trade is open the other way** when rule 8 happens: close it at that close and enter the new way.
10. **If a trade was just stopped in that same candle**, rule 8 still enters (Dec 16 12:00).
11. **A long stays long** when the line turns red but price is still above the 10 EMA. **A short stays short** when the line turns green but price is still below the 10 EMA. Only rule 8 (colour **and** a close past the 10 EMA) turns it around.

## 4. Stop
12. **Zone entry:** 11 points past the far edge of the zone (above the top for a short, below the bottom for a long). Same as today's Strategy 1 (`logic/strategy1/strategy1Stop.js`).
13. **Flip entry:** 11 points past the far edge of the zone price is in, or, outside a zone, of the nearest zone behind price.
14. The stop is checked on every 10-minute candle.

## 5. Size
15. **3 contracts** on every entry (owner Dec 27: "take 3 contracts"). Paper only for now.

## 6. Getting out
16. **Running:** the trade is "running" once a 30-minute candle that closes **after the entry** closes **0.5% or more** past the 10 EMA in the trade's favour.
17. **Sell 2:** while running, the first 10-minute candle that **touches the 10 EMA** sells 2 contracts at the 10 EMA price (at the candle's open if it opens past it). Only when that is a **profit**; otherwise hold. (owner Dec 27: "close when it hits 10 ema for now while we are testing")
18. **Runner:** the last contract takes profit at the **next zone midline** past the price where the 2 were sold.
19. **Before running:** the stop (rule 12/13) or a flip (rule 9) ends the trade.

## 7. After a trade
20. **One trade at a time.** When all 3 contracts are out, look for the next trade with sections 1–3. Re-entries use the same rules as first entries ("if it stays red we should get back in" — rule 4 already needs a new midline cross).

## 8. Safety (unchanged)
21. Engine 6 permission, the kill switches, the FOMC/CPI blackout and every guardrail in CLAUDE.md stay as they are. Engines stay confirmation-only; only Engine 8 places PAPER (and the Ironbeam mirror the owner has approved).

## 9. Owner's call (NOT rules yet — the code must not guess these)
| # | Question | Options | Replay uses until decided |
|---|---|---|---|
| A | Runner's stop once the 2 are sold | stay at the first stop / move to breakeven / move to where the 2 were sold | stays at the first stop (flagged) |
| B | Weekend | hold / close everything at Friday's close (3:00 PM AZ) | hold (flagged) |
| C | Flip stop can be far (Dec 16: 69.75 pts) | keep / cap it / use the last 3 candles | keep (flagged) |
| D | "Reload" while the runner is open (price holds the 10 EMA, buy 2 again) | yes / no | no |
| E | Sideways guard on the zone entry beyond Engines 3 & 4 (two strikes per zone, daily brake) | none / one of them | none |
| F | Does the flip need Engine 6's permission? | yes / no | yes (rule 21) |

## 10. How it is built and checked (owner Dec 27 17:50: "not doing it half ass")
1. Owner approves this sheet.
2. Atlas codes only these rules; each line carries its rule number.
3. Atlas checks 3 moves trade by trade against this sheet with chart pictures: Nov 19–22, Dec 9–10, Dec 16–18.
4. **Independent reviewer** (did not write the code) checks the script and every trade against this sheet; reports mismatches; no merge until it passes.
5. Replay limits stated plainly: Engines 3 v8 / 4 v8 have records only from Dec 21; before that, Engine 3's candle rule is approximated and Engine 4 is not available — labelled on every trade.
6. Owner checks the trades on the chart; flags; fixes.
7. Live shadow next to PAPER with the real Engines 3 and 4; daily side-by-side report. Owner decides after that.
