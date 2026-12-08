# Engine 28 Backtester — index

One row per backtest, newest first. Research only: no backtest changes trading by itself; the owner decides.
Each report sits in `docs/engine28/backtests/` once its PR is merged (until then, read it in the PR).
Samples are small (about 5 real Strategy 1 trades plus proxy trades): counts are descriptive, not probabilities.

| Date | Question | Answer in plain words | PR |
|---|---|---|---|
| 2026-12-08 | Entries in the approach buffer (just outside the zone): live 0.25% stop vs halfway (far edge to midline) vs far edge + 1? | Too few cases to decide. No real trade entered in the buffer (all filled inside the zone). Only 3 Engine 3 + Engine 4 calls did (1 at 15%); every stop gave the same result. In a wider look (14 calls, Engine 4 not required) the halfway stop never stopped out a winner and cut the average loss about 40%. Keep the live stop; keep scoring it in shadow. | PR (this) |
| 2026-12-07 | $300 risk sizing (max 3 MES) and scale-in at +20/+30/+40: better than fixed 3 MES? | Fixed 3 MES made the most. $300 sizing cut the largest loss (-$1,125 to about -$300) and drawdown by about two thirds, but net fell 80-90% because most stops are 30-60 pts (1 MES). Adding at +40 got back most of the profit with a third of the drawdown, mostly from two Nov 25 longs. | #659 |
| 2026-12-07 | Where should P1 sit: near edge with 80% on wide gaps (live), or 80%/70% always? | Live rule stayed best on 32 trades ($6,753 with 3 MES). The other placements turn 1-2 misses into P1 hits but give back more on big winners. The owner then chose 80 pts as the wide-gap line for win rate (PR #658). | #656 |
| 2026-12-07 | Do big Bitcoin moves line up with Engine 22 count breaks? | The breaks clustered in the Dec 2-4 Bitcoin slide (one episode, not independent cases); one break came while Bitcoin rose. No trading change; at most a display-only "BTC stress" tag, re-tested at 30+ graded counts. | #651 |
| 2026-12-06 | Block or downgrade an Engine 3 call when the other side shows evidence at the edge? | No hard block yet: on 21 full-data calls the blocks would have saved money, but a sweep alone is a bad blocker and the sample is tiny. At most a B tag in shadow; re-test at about 30 full-data calls. | #649 |
| 2026-12-06 | After a missed move, does a retest limit order at the zone edge pay? | Only 6 clean cases. Edge + 2 ticks with a 1.5R P1 filled 5 times with no false fills (+$1,009 with 3 MES); the strict volume rules filled nothing. Too few cases to decide. | #648 |
| 2026-12-04 | Early profit protection or a stop cap: better than the live rules? | No early lock or stop cap beat the live rules on net $. A trailing 50% lock before P1 cuts most big runners. Taking C1 at +20 kept about 80% of the net; a 25-pt cap cost far less than a 20-pt cap. | #594 |
