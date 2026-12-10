# Strategy 1 PAPER scorecard

Generated 2026-12-10 00:47Z by `scripts/research/strategy1Scorecard/scorecard.mjs` from the Engine 10 trade journal. Research only.

**Goal (owner, Dec 9 2026):** win 70–80% of trades. Win = more than +1 pt, loss = worse than −1 pt, breakeven in between. Counted from 2026-12-04 (earlier fills were the old midline-fill bug). About 30 counted trades are needed before the rate means much.

## Overall

| | Trades | W-L-BE | Win rate | Not a loss | Avg win | Avg loss | Pts/trade | Total pts |
|---|---|---|---|---|---|---|---|---|
| All counted | 3 | 2-1-0 | 67% | 67% | 167.25 | -114 | 73.5 | 220.5 |
| LONG | 2 | 1-1-0 | 50% | 50% | 150.5 | -114 | 18.25 | 36.5 |
| SHORT | 1 | 1-0-0 | 100% | 100% | 184 | — | 184 | 184 |

Open now: SHORT 1 @ 7271.5 (stop 7326.5, risk 55) since 2026-12-09 14:56 AZ.

## By Engine 3 grade

| | Trades | W-L-BE | Win rate | Not a loss | Avg win | Avg loss | Pts/trade | Total pts |
|---|---|---|---|---|---|---|---|---|
| A | 1 | 1-0-0 | 100% | 100% | 184 | — | 184 | 184 |
| B | 2 | 1-1-0 | 50% | 50% | 150.5 | -114 | 18.25 | 36.5 |

## By Engine 3 setup

| | Trades | W-L-BE | Win rate | Not a loss | Avg win | Avg loss | Pts/trade | Total pts |
|---|---|---|---|---|---|---|---|---|
| MIDLINE_ACCEPTANCE | 0 | 0-0-0 | — | — | — | — | — | 0 |
| NORMAL_DEVELOPMENT | 2 | 1-1-0 | 50% | 50% | 150.5 | -114 | 18.25 | 36.5 |
| SWEEP_MIDLINE_HOLD | 1 | 1-0-0 | 100% | 100% | 184 | — | 184 | 184 |

## By risk at entry (entry to stop)

| | Trades | W-L-BE | Win rate | Not a loss | Avg win | Avg loss | Pts/trade | Total pts |
|---|---|---|---|---|---|---|---|---|
| > 40 | 2 | 2-0-0 | 100% | 100% | 167.25 | — | 167.25 | 334.5 |
| ≤ 40 | 1 | 0-1-0 | 0% | 0% | — | -114 | -114 | -114 |

## Every trade

| Opened (AZ) | Dir | Fill | Stop | Risk | Grade | Setup | Engine 4 | Outcome | Pts | $ | Exits | Counted |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-30 04:00 | LONG | 7315.25 | 7277.5 | 37.75 | — | — | — | WIN | 134.75 | 673.75 | BLOCK_1:TARGET_EXIT, FINAL:STOP_EXIT | no (fill bug) |
| 2026-11-30 20:01 | LONG | 7352 | 7306.75 | 45.25 | — | — | — | WIN | 194 | 970 | BLOCK_1:OWNER_ADJUSTMENT, BLOCK_2:OWNER_ADJUSTMENT, FINAL:OWNER_ADJUSTMENT (owner) | no (fill bug) |
| 2026-12-02 08:26 | SHORT | 7432.75 | 7464 | 31.25 | — | — | — | WIN | 111.25 | 556.25 | BLOCK_1:TARGET_EXIT, FINAL:STOP_EXIT | no (fill bug) |
| 2026-12-02 23:01 | SHORT | 7432.75 | 7464 | 31.25 | none | — | — | WIN | 215.75 | 1078.75 | BLOCK_1:TARGET_EXIT, BLOCK_2:TARGET_EXIT, FINAL:TARGET_EXIT | no (fill bug) |
| 2026-12-04 02:02 | LONG | 7344.75 | 7306.75 | 38 | B | NORMAL_DEVELOPMENT | BUYERS | LOSS | -114 | -570 | FINAL:STOP_EXIT | yes |
| 2026-12-06 21:34 | SHORT | 7279 | 7326.5 | 47.5 | A | SWEEP_MIDLINE_HOLD | SELLERS | WIN | 184 | 920 | BLOCK_1:TARGET_EXIT, BLOCK_2:OWNER_ADJUSTMENT, FINAL:OWNER_ADJUSTMENT (owner) | yes |
| 2026-12-09 00:11 | LONG | 7227 | 7168 | 59 | B | NORMAL_DEVELOPMENT | BUYERS | WIN | 150.5 | 752.5 | BLOCK_1:TARGET_EXIT, BLOCK_2:TARGET_EXIT, FINAL:TARGET_EXIT | yes |
| 2026-12-09 14:56 | SHORT | 7271.5 | 7326.5 | 55 | B | MIDLINE_ACCEPTANCE | SELLERS | OPEN | — | — |  | yes |

Notes: "(owner)" = Brian closed part of the trade by hand. Points are summed over all contracts (3 MES = $5/pt each).
