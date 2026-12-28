# Strategy 1 combined — full rules audit (Atlas, Dec 27 2026, 19:10–19:35 AZ)

Owner (19:08): "go through all the rules that we have written and lock down. Reread all these rules and make sure the functionality is working and you're not screwing up everything."
Nothing was changed in this audit. Every rule below was read against rule sheet v3, the Engine 3 check (`ATLAS_CHECK_OF_ENGINE3_REVIEWS.md`), the owner's decisions in chat, and the replay code (`walkthrough.py`). Then the code was run against the **known-trades check** (`known_trades.py`, 11 trades Brian already judged on the chart).

## 1. Every rule, where it stands
| # | Rule (short) | Status | Code today |
|---|---|---|---|
| C | Line colour: red below 45 (holds to 47), green above 63 (holds to 61), yellow between | LOCKED 18:28 (chart #390) | rule sheet v3 still says 48/60 — **out of date**; replay code default still 48/60 (new colours only passed in from outside) |
| 1 | Red → shorts only, green → longs only, yellow → no new trade | v3 rule; **in conflict** with Brian's newer idea (yellow = Strategy 1 trades, green/red = Strategy 2) — not decided | code: yellow → no trade |
| 2 | New short only below the 30m 10 EMA (long above) | LOCKED 17:36 | yes |
| 3 | Zone entry: 30m close crosses the zone midline, armed by a close on the other side since the last trade | LOCKED (walk-through 14:41) | yes |
| 6–7 | Zone entry also needs Engine 3 (`call` + `entryOk`) and Engine 4 | LOCKED 17:46 | **not in the replay** (no Engine 3/4 history before Dec 21) |
| 9 | Flip: colour changes + 30m close past the 10 EMA | LOCKED 17:36 | yes, but counts yellow→red/green (sheet default said only green↔red; Q6 open) |
| 10–11 | Flip closes an open trade (runner too); a stop-out in the same candle does not block it | LOCKED 17:36 | yes |
| 12 | Colour alone never turns a trade around while price stays on its side of the 10 EMA | LOCKED 17:36 | yes |
| E | **Get out when price comes back to the 10 EMA against the trade** | LOCKED 19:03 ("as soon as price hit 10 ema going other direction we should have gotten out") | **not in the code** |
| 14–15 | Stop 11 pts past the zone's far edge; flip outside a zone → nearest zone behind | v3 | yes; flip stops can be 70–90 pts (Q1) |
| 16 | Stop on every 10m candle; a gap past the stop fills at the open | v3 | **mismatch**: code fills at the stop price even on a gap |
| 17 | Size 3 contracts (Q1: or the 40-point rule) | OPEN | always 3 |
| 18 | "Running" = a 30m close after entry ≥ 0.5% past the 10 EMA | OPEN (Q7, Atlas's number) | yes |
| 19 | While running, sell 2 when a 10m candle touches the 10 EMA, only at a profit | LOCKED 17:12 | yes |
| 20 | Runner to the next zone midline; its stop stays (Q8) | OPEN | yes |
| 21 | Before running only the stop or a flip ends the trade | v3 — **now conflicts with rule E** | yes |
| 23 | One trade at a time | v3 | yes |
| G | Chop guard (2 flips in 3 h, price agrees, 20 pts room, 2 losses a day) | LOCKED 12:35, dropped from v3 by mistake | **not in the code** |
| H | Colour must hold 20 minutes | OPEN | not in the code |
| M | "Never take a short when price is moving up" | asked 19:03 — needs a definition | not in the code |
| X | Hand-offs between Strategy 1 (yellow) and Strategy 2 (green/red) | OPEN (3 questions asked 18:54) | n/a |

## 2. Rules that fight each other
1. **Rule E vs rule 21.** Rule 21 says nothing but the stop or a flip ends a trade before "running"; rule E says get out at the 10 EMA. Rule E must replace rule 21.
2. **Rule E vs rule 19 at the same touch.** Before "running", the 10 EMA touch = everything out (E). After "running", the same touch = sell 2, keep the runner (19). Needs Brian's OK that this split is right.
3. **Rule E on a "touch" fights every entry.** Flips and zone entries happen right next to the 10 EMA, so the very next candle often touches it. Tested (section 3): a touch exit doubles the trades (99–110) and the losses (66–72). A **30m close back across the 10 EMA** works.
4. **Rule C vs the good flips.** The flips Brian liked on Dec 16 12:00 (meter 61.69) and Dec 18 00:30 (61.46) are below 63, so the new colours remove them. The sideways losses he wanted gone had greens of 58–62.8 and reds of 45.6–48. **No single colour level keeps the good flips and drops the sideways trades** — the price-based tools (Engines 3/4, fair value gaps, liquidity) have to do that part.
5. **Rule 1 vs Brian's newer idea** (yellow = Strategy 1). Rule 3's zone entry requires red/green; under the newer idea zone trades happen on yellow.

## 3. Known-trades check (11 trades Brian already judged), Oct 26 – Dec 24
| | K1 Nov 19 short | K2 Nov 20 5:30 loss | K3 Nov 20 8:30 ride | K4 Dec 16 12:00 long | K5 stay long Dec 16 5 PM | K6 long through Dec 17 | K7 Dec 18 re-entry ~7230 | K8 Nov 10 out at 10 EMA | K9 Dec 22–23 no trades | K10 Dec 9 no weak longs | K11 Nov 26 no weak short | Passed | Points |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Code today, old colours | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔* | ✘ | ✘ | ✘ | 8 | +2,286 |
| Code today, **new colours (what the chart shows)** | ✘† | ✔ | ✔ | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ | ✔ | ✔ | **6** | +2,432 |
| + rule E as a 30m close, old colours | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ | 8 | +2,665 |
| + rule E as a 30m close, new colours | ✘† | ✔ | ✔ | ✘ | ✘ | ✔ | ✘ | ✔ | ✔ | ✔ | ✔ | 7 | +1,919 |
| + rule E as a touch, new colours | ✘ | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ | ✔ | ✔ | ✔ | ✔ | 6 | +1,723 (99 trades, 66 losses) |

\* with old colours the Nov 10 7,603.50 short is never taken. † a Nov 18 8:30 PM short (+587) catches the same drop instead, holding through a 69-pt move against it with a 90-pt stop.

## 4. What this means
- The colour change did what it was for (K9–K11) but broke the flips Brian liked (K4, K5, K7) and let the Nov 10 loss in (K8). That is the "one change breaks another" problem, now measured.
- Rule E is right as a **30m close back across the 10 EMA**, not a touch.
- No colour level passes all 11. Sideways protection has to come from price (Engines 3/4 at the zone, fair value gaps, liquidity), not from the colour alone.

## 5. Decisions needed from Brian before v4 (nothing changes until then)
1. Rule E = a **30m close** back across the 10 EMA ends the trade before "running"; after "running" the touch sells 2 (rule 19).
2. Colours: keep 45–63 and accept losing the Dec 16 / Dec 18 flips, **or** use 48/60 for flips and 45–63 only to decide who is in charge (yellow = Strategy 1).
3. Strategy 1 on yellow / Strategy 2 on green-red, with the 3 hand-off answers.
4. Q1 size (40-point rule), Q2/Q3 flips vs Engines 3/4/6, Q8 runner stop, and the definition of "moving up".
5. Fix the replay's gap fill (rule 16) and set the code default colours to whatever Brian locks.
After that: v4 sheet → code → known-trades check must pass → Sentinel → chart.
