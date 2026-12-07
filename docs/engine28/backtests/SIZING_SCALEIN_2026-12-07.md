# Engine 28 Backtester: $300 sizing + scale-in (#435, Dec 7 2026)

Research only (owner approval Dec 7, 10:48 AZ). No live code, flag or env change. Tables only; no bars or journal bodies committed.
Script: `node scripts/research/engine28SizingScaleIn/runSizing.mjs` (harness from PR #656 / #594).

## Result in one line
Fixed 3 MES (V0, live) makes the most on both sets (all 32: $6,668; real 5: $5,143). $300 sizing (V1/V1b) cuts the largest loss from
-$1,125 to -$285/-$375 and drawdown from $3,843 to about $1,160, but net falls 80-90% because almost every stop is 30-60 pts (= 1 MES) and
10 of 32 stops are over 60 pts. Scale-in at +20/+30 adds little or loses; +40 (V2b) recovers most of V0's profit with a third of its
drawdown, but that comes mainly from two Nov 25 longs on 10m bars. Sample is small (5 real trades, 27 proxy); treat as descriptive only.

## Method
- Trades: same 32 as PR #656: 5 real Strategy 1 trades with good fills (3 tracked Engine 8 errors Nov 25-27, the Dec 4 long, the Dec 7 short
  `...2026-12-07T04-34-59-787Z-3a92`, still open and marked to the last completed 1m close) + 27 zone-touch proxy trades (Nov 16 to Dec 4, owner zones
  as they stood in git at each time). 4 known bad fills excluded.
- Live rules unchanged: recorded stop (0.25% past the far zone edge); P1 at the near edge, 80% of entry->edge when the midline gap > 80 (today's rule;
  so the Dec 7 short uses P1 7236.75 and the Dec 4 long 7397.75, not their recorded P90 targets); after P1 stop = max(breakeven, 50% of best profit),
  tighten only; P2/P3 at the target-zone midline. $5/pt.
- Sizing: V0 = 3 MES. V1 = floor(300 / (stop pts x 5)), max 3, skip if 0. V1b = 1 MES instead of skip.
- Scale-in (V2a/V2/V2b at +20/+30/+40): start with V1's contracts; the first time open profit reaches the trigger before P1, all stops go to the entry
  and contracts are added up to 3 at entry +/- trigger. C1 -> P1, C2/C3 -> P2. After P1 the 50% lock applies. Worst-case risk after adding =
  added x trigger x $5 ($200/$300/$400 with 2 added). If P1 is no further than the trigger, P1 comes first and there is no add.
- Bars: finest available (1m for the Dec 4 and Dec 7 trades, 10m/15m for older ones). No lookahead: a bar's extreme moves the lock stop only from the
  next bar. Stop first when a bar touches stop and target. Trigger bar: the original stop counts first; whether the new breakeven stop is hit later in
  the same bar uses the OHLC path (open nearer the low -> O-L-H-C, else O-H-L-C). A worst-case version is shown as sensitivity.
- Win rate counts taken trades only (breakeven = not a win). Max drawdown = peak-to-trough of closed trade $ in time order.

Data as of 12-07 17:47Z (last completed 1m bar). MES $5/pt. Bars: finest available at each entry (1m from 12-04 00:00Z, 5m from 11-30 00:00Z, 10m from 11-23 00:00Z, 15m before).

Stop distance (pts) across all 32: <=20: 0, 20-30: 1, 30-60: 21, >60: 10. $300 sizing gives 3 MES at <=20, 2 MES at 20-30, 1 MES at 30-60, 0 (skip) above 60.

#### All 32 trades (5 real + 27 proxy)

| Variant | Taken | Skipped | Scaled in | Net $ | Win rate | Avg win | Avg loss | Largest loss | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| V0 Fixed 3 MES (live) | 32 (1 open) | 0 | - | $6,668 | 18/32 (56%) | $951 | -$746 | -$1,125 | $3,843 |
| V1 $300 sizing, skip if 0 | 22 | 10 | - | $755 | 11/22 (50%) | $299 | -$230 | -$285 | $1,166 |
| V1b $300 sizing, 1 MES if 0 | 32 | 0 | - | $1,428 | 18/32 (56%) | $281 | -$259 | -$375 | $1,158 |
| V2a $300 sizing + scale-in at +20 | 22 (1 open) | 10 | 14 | $1,223 | 8/22 (36%) | $532 | -$217 | -$285 | $826 |
| V2 $300 sizing + scale-in at +30 | 22 (1 open) | 10 | 11 | $85 | 8/22 (36%) | $456 | -$255 | -$300 | $1,071 |
| V2b $300 sizing + scale-in at +40 | 22 (1 open) | 10 | 10 | $4,960 | 11/22 (50%) | $711 | -$260 | -$400 | $1,271 |

#### Real Strategy 1 trades only (5)

| Variant | Taken | Skipped | Scaled in | Net $ | Win rate | Avg win | Avg loss | Largest loss | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| V0 Fixed 3 MES (live) | 5 (1 open) | 0 | - | $5,143 | 4/5 (80%) | $1,428 | -$570 | -$570 | $570 |
| V1 $300 sizing, skip if 0 | 5 | 0 | - | $1,438 | 4/5 (80%) | $407 | -$190 | -$190 | $190 |
| V1b $300 sizing, 1 MES if 0 | 5 | 0 | - | $1,438 | 4/5 (80%) | $407 | -$190 | -$190 | $190 |
| V2a $300 sizing + scale-in at +20 | 5 (1 open) | 0 | 5 | $771 | 2/5 (40%) | $686 | -$200 | -$200 | $400 |
| V2 $300 sizing + scale-in at +30 | 5 (1 open) | 0 | 5 | $271 | 2/5 (40%) | $586 | -$300 | -$300 | $600 |
| V2b $300 sizing + scale-in at +40 | 5 (1 open) | 0 | 5 | $3,713 | 4/5 (80%) | $1,028 | -$400 | -$400 | $400 |

#### Proxy only (27)

| Variant | Taken | Skipped | Scaled in | Net $ | Win rate | Avg win | Avg loss | Largest loss | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| V0 Fixed 3 MES (live) | 27 | 0 | - | $1,525 | 14/27 (52%) | $814 | -$760 | -$1,125 | $3,843 |
| V1 $300 sizing, skip if 0 | 17 | 10 | - | -$682 | 7/17 (41%) | $237 | -$234 | -$285 | $1,166 |
| V1b $300 sizing, 1 MES if 0 | 27 | 0 | - | -$10 | 14/27 (52%) | $245 | -$264 | -$375 | $1,158 |
| V2a $300 sizing + scale-in at +20 | 17 | 10 | 9 | $451 | 6/17 (35%) | $481 | -$221 | -$285 | $826 |
| V2 $300 sizing + scale-in at +30 | 17 | 10 | 6 | -$186 | 6/17 (35%) | $413 | -$242 | -$300 | $1,071 |
| V2b $300 sizing + scale-in at +40 | 17 | 10 | 5 | $1,248 | 7/17 (41%) | $530 | -$246 | -$400 | $1,271 |

#### Sensitivity: scale-in bar judged worst case

If the bar that triggers the add also touches the entry at any point, assume the add is stopped out at breakeven in that bar.

| Variant | All 32 net $ | All 32 win rate | Real 5 net $ | Real 5 win rate |
|---|---|---|---|---|
| V2a | $325 | 6/22 (27%) | $771 | 2/5 (40%) |
| V2 | -$470 | 7/22 (32%) | $271 | 2/5 (40%) |
| V2b | $4,405 | 10/22 (45%) | $3,713 | 4/5 (80%) |

### Real trades line by line

| Trade | Bars | Stop pts | P1 / P2 | V0 | V1 | V1b | V2a | V2 | V2b |
|---|---|---|---|---|---|---|---|---|---|
| 11-25 15:15Z LONG @7021.5 | 10m | 36.50 | 7120.25 / 7177 | 3: $2,049 | 1: $494 | 1: $494 | 1, +2 at 7041.5: -$200 | 1, +2 at 7051.5: -$300 | 1, +2 at 7061.5: $1,649 |
| 11-25 18:35Z LONG @7175 | 10m | 48.00 | 7271.5 / 7316 | 3: $1,893 | 1: $483 | 1: $483 | 1, +2 at 7195: -$200 | 1, +2 at 7205: -$300 | 1, +2 at 7215: $1,493 |
| 11-27 12:55Z SHORT @7315.25 | 10m | 37.75 | 7227.25 / 7175 | 3: $903 | 1: $440 | 1: $440 | 1, +2 at 7295.25: $703 | 1, +2 at 7285.25: $603 | 1, +2 at 7275.25: $503 |
| 12-04 09:02Z LONG @7344.75 | 1m | 38.00 | 7397.75 / 7427 | 3: -$570 | 1: -$190 | 1: -$190 | 1, +2 at 7364.75: -$200 | 1, +2 at 7374.75: -$300 | 1, +2 at 7384.75: -$400 |
| 12-07 04:35Z SHORT @7279 | 1m | 47.50 | 7236.75 / 7206 | 3: $869* | 1: $211 | 1: $211 | 1, +2 at 7259: $669* | 1, +2 at 7249: $569* | 1, +2 at 7239: $469* |

Cell = contracts at entry[, contracts added at price]: result. `*` still open, marked to the last completed 1m close.
