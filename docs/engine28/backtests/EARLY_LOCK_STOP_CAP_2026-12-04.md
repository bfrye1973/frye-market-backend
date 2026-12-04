# Engine 28 Backtester: early profit protection + stop caps (#435, Dec 4 2026)

Research only. No live code, flag or env change. Summary tables only; no bars or journal bodies committed.
Script: `scripts/research/engine28EarlyLock/` (`node scripts/research/engine28EarlyLock/runEarlyLock.mjs --exploratory`).

## Method
- Trades: Strategy 1 (`intraday_scalp@10m`) PAPER journal trades since Nov 25 with the official Engine 9 levels
  (`officialStopPrice`, block target prices), plus the 3 tracked "Engine 8 error" trades (C1 = zone touch / T1, C2/C3 = target-zone midline).
- Known bad fills (entry price never traded at the fill time): Nov 30 04:00 AZ, Nov 30 20:01 AZ (journal Dec 1 03:01Z), Dec 2, Dec 3.
  Both Nov 30 AZ entries fail the check (7315.25 and 7352 were not traded within 30 minutes). Run at the recorded entry, flagged, and also excluded.
- Bigger sample: zone-visit proxy, Nov 16 to now. Owner NEG zones as they stood in git at each time (no later redraws).
  Entry = close of the first completed 10m bar (15m before Nov 20) that touches a zone or its 15% approach-side band after closing outside it;
  direction = approach side. Same plan rules: stop 0.25% beyond the far edge, P1 at the next zone edge (80% from entry if midline gap > 90), P2/P3 at its midline.
  One trade at a time. This is a mechanical stand-in, not Strategy 1's Engine 3/4/6 filters. A list of "owner-setup prototype trades (Nov 16–23)" was not found in the repo or issues, so the proxy covers that window.
- Bars (backend OHLC route, retrospective): finest available at each entry: 1m from Dec 1, 5m from Nov 27, 10m from Nov 20, 15m before. Management starts at the first bar opening after entry.
- No lookahead: stop moves use completed bars only (a bar's extreme moves the stop from the next bar). Stop and target in the same bar: stop first. Gap through a stop fills at the open.
- 3 MES at $5/pt. Open trades are marked to the last completed close (`*`).
- Definitions: win = net > 0. Profit given back = best open profit (all 3 contracts) minus final. Big winner = baseline trade reached P1; cut short = variant kept less than half of the baseline profit. Shakeout = capped stop took all 3 contracts out on a trade that finished positive with the zone stop under the same lock rule.
- Variant notes: L-variants lock the given share of the best open profit from the trigger on (at the trigger that is already above breakeven). After P1 the live BE + 50% lock takes over; stops only tighten.
  P1F20 = C1 out at +20, C2/C3 keep the original stop until the original P1 level. P1F20-BE = the C1 exit arms BE + 50% (what Engine 8 would do if only the C1 target changed).
  `X-` rows were not on the owner's list: hybrids checked on the same small sample, so hypotheses only.
- Zone-width stops (owner addition 08:29 AZ): ZW10/15/20 = that share of the entry-zone width beyond the far edge, min 2 pts. Entry zone for journal trades = the owner zone (as of entry) whose 0.25% stop equals the official stop.
- Resolution check: with every trade forced onto 10m bars the ranking holds (LIVE first, P1F20 second among owner variants).

Data as of 12-04 15:17Z (last completed 1m bar). 3 MES at $5/pt. Stop first when stop and target share a bar. Stop moves use completed bars only.
Data as of 12-04 15:17Z (last completed 1m bar). 3 MES at $5/pt. Stop first when stop and target share a bar. Stop moves use completed bars only.

### Sample 1: Strategy 1 PAPER trades since Nov 25 + tracked Engine 8 errors

#### All (bad fills run at their recorded entry)

| Variant | Trades | Net $ | Win rate | Avg win | Avg loss | Profit given back | Big winners cut | Losers improved | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| LIVE | 8 (2 open) | $7,048 | 75% | $1,234 | -$178 | $3,654 | 0 of 6 | 0 | $233 |
| L15 | 8 | $3,448 | 100% | $431 | $0 | $2,436 | 4 of 6 | 2 | $0 |
| L20 | 8 | $3,448 | 100% | $431 | $0 | $2,436 | 4 of 6 | 2 | $0 |
| L25 | 8 | $3,448 | 100% | $431 | $0 | $2,436 | 4 of 6 | 2 | $0 |
| L30 | 8 | $3,448 | 100% | $431 | $0 | $2,436 | 4 of 6 | 2 | $0 |
| L20-33 | 8 | $2,960 | 100% | $370 | $0 | $2,924 | 4 of 6 | 2 | $0 |
| L20-66 | 8 | $3,143 | 100% | $393 | $0 | $1,984 | 3 of 6 | 2 | $0 |
| BE20 | 8 | $1,981 | 25% | $991 | $0 | $4,128 | 4 of 6 | 2 | $0 |
| P1F20 | 8 (2 open) | $5,425 | 87.5% | $783 | -$55 | $2,835 | 0 of 6 | 2 | $55 |
| P1F20-BE | 8 | $3,048 | 100% | $381 | $0 | $2,078 | 3 of 6 | 2 | $0 |
| X-P1F20+BE30 | 8 | $2,070 | 100% | $259 | $0 | $3,105 | 4 of 6 | 2 | $0 |
| X-P1F20+BE40 | 8 | $5,320 | 100% | $665 | $0 | $2,723 | 1 of 6 | 2 | $0 |
| X-BE30 | 8 | $1,981 | 25% | $991 | $0 | $4,128 | 4 of 6 | 2 | $0 |
| X-L40-33 | 8 | $7,484 | 100% | $935 | $0 | $2,438 | 1 of 6 | 2 | $0 |

#### Excluding the 4 bad fills

| Variant | Trades | Net $ | Win rate | Avg win | Avg loss | Profit given back | Big winners cut | Losers improved | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| LIVE | 4 (1 open) | $4,971 | 75% | $1,698 | -$124 | $1,451 | 0 of 3 | 0 | $124 |
| L15 | 4 | $1,596 | 100% | $399 | $0 | $1,621 | 2 of 3 | 1 | $0 |
| L20 | 4 | $1,596 | 100% | $399 | $0 | $1,621 | 2 of 3 | 1 | $0 |
| L25 | 4 | $1,596 | 100% | $399 | $0 | $1,621 | 2 of 3 | 1 | $0 |
| L30 | 4 | $1,596 | 100% | $399 | $0 | $1,621 | 2 of 3 | 1 | $0 |
| L20-33 | 4 | $1,375 | 100% | $344 | $0 | $1,843 | 2 of 3 | 1 | $0 |
| L20-66 | 4 | $1,763 | 100% | $441 | $0 | $1,268 | 2 of 3 | 1 | $0 |
| BE20 | 4 | $903 | 25% | $903 | $0 | $2,356 | 2 of 3 | 1 | $0 |
| P1F20 | 4 (1 open) | $3,745 | 100% | $936 | $0 | $1,153 | 0 of 3 | 1 | $0 |
| P1F20-BE | 4 | $1,325 | 100% | $331 | $0 | $1,369 | 2 of 3 | 1 | $0 |
| X-P1F20+BE30 | 4 | $863 | 100% | $216 | $0 | $1,831 | 2 of 3 | 1 | $0 |
| X-P1F20+BE40 | 4 | $3,828 | 100% | $957 | $0 | $1,070 | 0 of 3 | 1 | $0 |
| X-BE30 | 4 | $903 | 25% | $903 | $0 | $2,356 | 2 of 3 | 1 | $0 |
| X-L40-33 | 4 | $5,346 | 100% | $1,337 | $0 | $1,076 | 0 of 3 | 1 | $0 |

| Trade | Source | Bars | LIVE | L15 | L20 | L25 | L30 | L20-33 | L20-66 | BE20 | P1F20 | P1F20-BE | X-P1F20+BE30 | X-P1F20+BE40 | X-BE30 | X-L40-33 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11-25 15:15Z LONG @7021.5 | Engine 8 error (tracked) | 10m | $2,178 | $53 | $53 | $53 | $53 | $53 | $53 | $0 | $1,655 | $135 | $100 | $1,655 | $0 | $2,178 |
| 11-25 18:35Z LONG @7175 | Engine 8 error (tracked) | 10m | $2,015 | $255 | $255 | $255 | $255 | $169 | $338 | $0 | $1,510 | $270 | $100 | $1,510 | $0 | $2,015 |
| 11-27 12:55Z SHORT @7315.25 | Engine 8 error (tracked) | 5m | $903 | $903 | $903 | $903 | $903 | $903 | $990 | $903 | $563 | $563 | $563 | $563 | $903 | $903 |
| 11-30 11:00Z LONG @7315.25 (bad fill) | PAPER journal | 5m | $674 | $259 | $259 | $259 | $259 | $169 | $341 | $0 | $443 | $273 | $100 | $100 | $0 | $229 |
| 12-01 03:01Z LONG @7352 (bad fill) | PAPER journal | 1m | -$232* | $240 | $240 | $240 | $240 | $158 | $319 | $0 | -$55* | $260 | $100 | $100 | $0 | $274 |
| 12-02 15:26Z SHORT @7432.75 (bad fill) | PAPER journal | 1m | $556 | $274 | $274 | $274 | $274 | $180 | $364 | $0 | $385 | $283 | $100 | $385 | $0 | $556 |
| 12-03 06:01Z SHORT @7432.75 (bad fill) | PAPER journal | 1m | $1,079 | $1,079 | $1,079 | $1,079 | $1,079 | $1,079 | $356 | $1,079 | $908 | $908 | $908 | $908 | $1,079 | $1,079 |
| 12-04 09:02Z LONG @7344.75 | PAPER journal | 1m | -$124* | $386 | $386 | $386 | $386 | $251 | $383 | $0 | $18* | $358 | $100 | $100 | $0 | $251 |

`*` still open: marked to the last completed bar close.

### Sample 2: zone-visit proxy, Nov 16 to now (owner NEG zones as of each time)

#### Zone-visit proxy (27 trades)

| Variant | Trades | Net $ | Win rate | Avg win | Avg loss | Profit given back | Big winners cut | Losers improved | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| LIVE | 27 (1 open) | $2,303 | 51.85% | $838 | -$725 | $16,363 | 0 of 14 | 0 | $3,511 |
| L15 | 27 | $1,101 | 81.48% | $191 | -$621 | $9,095 | 11 of 14 | 8 | $1,354 |
| L20 | 27 | -$1,016 | 66.67% | $255 | -$623 | $12,658 | 9 of 14 | 5 | $2,793 |
| L25 | 27 | -$810 | 66.67% | $304 | -$697 | $13,490 | 6 of 14 | 4 | $2,901 |
| L30 | 27 | -$1,454 | 62.96% | $317 | -$684 | $14,134 | 6 of 14 | 3 | $2,938 |
| L20-33 | 27 | -$412 | 66.67% | $289 | -$623 | $13,241 | 9 of 14 | 5 | $2,853 |
| L20-66 | 27 | -$1,185 | 66.67% | $246 | -$623 | $11,914 | 10 of 14 | 5 | $2,736 |
| BE20 | 27 | $2,556 | 33.33% | $907 | -$311 | $13,386 | 5 of 14 | 5 | $3,059 |
| P1F20 | 27 (1 open) | $1,944 | 51.85% | $684 | -$587 | $14,259 | 0 of 14 | 5 | $3,154 |
| P1F20-BE | 27 | -$669 | 70.37% | $257 | -$694 | $11,400 | 9 of 14 | 5 | $2,533 |
| X-P1F20+BE30 | 27 | $1,774 | 62.96% | $470 | -$621 | $12,996 | 2 of 14 | 5 | $2,675 |
| X-P1F20+BE40 | 27 | $2,609 | 59.26% | $590 | -$621 | $13,251 | 1 of 14 | 5 | $2,675 |
| X-BE30 | 27 | $2,261 | 44.44% | $759 | -$456 | $14,506 | 2 of 14 | 3 | $2,788 |
| X-L40-33 | 27 | $2,580 | 59.26% | $656 | -$720 | $14,836 | 2 of 14 | 2 | $2,788 |

#### Combined: sample 1 without bad fills + proxy

| Variant | Trades | Net $ | Win rate | Avg win | Avg loss | Profit given back | Big winners cut | Losers improved | Max drawdown |
|---|---|---|---|---|---|---|---|---|---|
| LIVE | 31 (2 open) | $7,274 | 54.84% | $990 | -$682 | $17,814 | 0 of 17 | 0 | $3,511 |
| L15 | 31 | $2,698 | 83.87% | $223 | -$621 | $10,716 | 13 of 17 | 9 | $1,354 |
| L20 | 31 | $580 | 70.97% | $281 | -$623 | $14,279 | 11 of 17 | 6 | $2,793 |
| L25 | 31 | $786 | 70.97% | $321 | -$697 | $15,111 | 8 of 17 | 5 | $2,901 |
| L30 | 31 | $143 | 67.74% | $333 | -$684 | $15,755 | 8 of 17 | 4 | $2,938 |
| L20-33 | 31 | $963 | 70.97% | $299 | -$623 | $15,084 | 11 of 17 | 6 | $2,853 |
| L20-66 | 31 | $578 | 70.97% | $281 | -$623 | $13,181 | 12 of 17 | 6 | $2,736 |
| BE20 | 31 | $3,459 | 32.26% | $907 | -$267 | $15,743 | 7 of 17 | 6 | $3,059 |
| P1F20 | 31 (2 open) | $5,689 | 58.06% | $740 | -$587 | $15,411 | 0 of 17 | 6 | $3,154 |
| P1F20-BE | 31 | $656 | 74.19% | $270 | -$694 | $12,769 | 11 of 17 | 6 | $2,533 |
| X-P1F20+BE30 | 31 | $2,636 | 67.74% | $421 | -$621 | $14,828 | 4 of 17 | 6 | $2,675 |
| X-P1F20+BE40 | 31 | $6,436 | 64.52% | $664 | -$621 | $14,321 | 1 of 17 | 6 | $2,675 |
| X-BE30 | 31 | $3,164 | 41.94% | $770 | -$380 | $16,863 | 4 of 17 | 4 | $2,788 |
| X-L40-33 | 31 | $7,926 | 64.52% | $793 | -$720 | $15,913 | 2 of 17 | 3 | $2,788 |

### Stop caps (owner addition, Dec 4 08:20 AZ)

Stop = zone stop (0.25% beyond the far edge) but never more than N points from entry; a closer zone stop is kept. Shakeout = the capped stop took all 3 contracts out on a trade that finished positive with the zone stop under the same lock rule.

#### Sample 1 without bad fills: caps alone (live lock rules)

| Stop | Net $ | Win rate | Avg loss / contract | Initial-stop exits | Shakeouts (stopped, would have won) | Max drawdown |
|---|---|---|---|---|---|---|
| Zone stop (no cap) | $4,971 | 75% | -$41 | 0 of 4 | 0 | $124 |
| Cap 15 | $2,468 | 50% | -$75 | 2 of 4 | 1 | $225 |
| Cap 20 | $2,318 | 50% | -$100 | 2 of 4 | 1 | $300 |
| Cap 25 | $4,720 | 75% | -$125 | 1 of 4 | 0 | $375 |
| Cap 30 | $4,645 | 75% | -$150 | 1 of 4 | 0 | $450 |

#### Sample 1 without bad fills: net $ grid (rows = stop, columns = lock)

| Stop | LIVE | L15 | L20 | L25 | L30 | BE20 | P1F20 |
|---|---|---|---|---|---|---|---|
| No cap | $4,971 | $1,596 | $1,596 | $1,596 | $1,596 | $903 | $3,745 |
| S15 | $2,468 | $1,319 | $1,319 | $1,319 | $1,319 | $678 | $1,798 |
| S20 | $2,318 | $1,596 | $1,596 | $1,596 | $1,596 | $903 | $1,873 |
| S25 | $4,720 | $1,596 | $1,596 | $1,596 | $1,596 | $903 | $3,578 |
| S30 | $4,645 | $1,596 | $1,596 | $1,596 | $1,596 | $903 | $3,528 |

#### Sample 1 without bad fills: top 8 combinations by net $

| Combination | Net $ | Win rate | Avg loss / contract | Shakeouts | Big winners cut | Profit given back | Max drawdown |
|---|---|---|---|---|---|---|---|
| NOCAP+LIVE | $4,971 | 75% | -$41 | 0 | 0 of 3 | $1,451 | $124 |
| S25+LIVE | $4,720 | 75% | -$125 | 0 | 0 of 3 | $1,703 | $375 |
| S30+LIVE | $4,645 | 75% | -$150 | 0 | 0 of 3 | $1,778 | $450 |
| NOCAP+P1F20 | $3,745 | 100% | $0 | 0 | 0 of 3 | $1,153 | $0 |
| S25+P1F20 | $3,578 | 75% | -$50 | 0 | 0 of 3 | $1,320 | $150 |
| S30+P1F20 | $3,528 | 75% | -$67 | 0 | 0 of 3 | $1,370 | $200 |
| S15+LIVE | $2,468 | 50% | -$75 | 1 | 1 of 3 | $1,871 | $225 |
| S20+LIVE | $2,318 | 50% | -$100 | 1 | 1 of 3 | $2,423 | $300 |

#### Sample 1 all (bad fills at recorded entry): caps alone (live lock rules)

| Stop | Net $ | Win rate | Avg loss / contract | Initial-stop exits | Shakeouts (stopped, would have won) | Max drawdown |
|---|---|---|---|---|---|---|
| Zone stop (no cap) | $7,048 | 75% | -$59 | 0 of 8 | 0 | $233 |
| Cap 15 | $4,551 | 62.5% | -$75 | 3 of 8 | 1 | $225 |
| Cap 20 | $4,326 | 62.5% | -$100 | 3 of 8 | 1 | $300 |
| Cap 25 | $6,654 | 75% | -$125 | 2 of 8 | 0 | $375 |
| Cap 30 | $6,504 | 75% | -$150 | 2 of 8 | 0 | $450 |

#### Sample 1 all (bad fills at recorded entry): net $ grid (rows = stop, columns = lock)

| Stop | LIVE | L15 | L20 | L25 | L30 | BE20 | P1F20 |
|---|---|---|---|---|---|---|---|
| No cap | $7,048 | $3,448 | $3,448 | $3,448 | $3,448 | $1,981 | $5,425 |
| S15 | $4,551 | $3,170 | $3,170 | $3,170 | $3,170 | $1,756 | $3,483 |
| S20 | $4,326 | $3,448 | $3,448 | $3,448 | $3,448 | $1,981 | $3,508 |
| S25 | $6,654 | $3,448 | $3,448 | $3,448 | $3,448 | $1,981 | $5,163 |
| S30 | $6,504 | $3,448 | $3,448 | $3,448 | $3,448 | $1,981 | $5,063 |

#### Sample 1 all (bad fills at recorded entry): top 8 combinations by net $

| Combination | Net $ | Win rate | Avg loss / contract | Shakeouts | Big winners cut | Profit given back | Max drawdown |
|---|---|---|---|---|---|---|---|
| NOCAP+LIVE | $7,048 | 75% | -$59 | 0 | 0 of 6 | $3,654 | $233 |
| S25+LIVE | $6,654 | 75% | -$125 | 0 | 0 of 6 | $4,048 | $375 |
| S30+LIVE | $6,504 | 75% | -$150 | 0 | 0 of 6 | $4,198 | $450 |
| NOCAP+P1F20 | $5,425 | 87.5% | -$18 | 0 | 0 of 6 | $2,835 | $55 |
| S25+P1F20 | $5,163 | 75% | -$50 | 0 | 0 of 6 | $3,098 | $150 |
| S30+P1F20 | $5,063 | 75% | -$67 | 0 | 0 of 6 | $3,198 | $200 |
| S15+LIVE | $4,551 | 62.5% | -$75 | 1 | 1 of 6 | $4,066 | $225 |
| S20+LIVE | $4,326 | 62.5% | -$100 | 1 | 1 of 6 | $4,693 | $300 |

#### Zone-visit proxy: caps alone (live lock rules)

| Stop | Net $ | Win rate | Avg loss / contract | Initial-stop exits | Shakeouts (stopped, would have won) | Max drawdown |
|---|---|---|---|---|---|---|
| Zone stop (no cap) | $2,303 | 51.85% | -$242 | 12 of 27 | 0 | $3,511 |
| Cap 15 | $394 | 22.22% | -$75 | 21 of 27 | 8 | $2,145 |
| Cap 20 | $1,175 | 25.93% | -$100 | 20 of 27 | 7 | $3,045 |
| Cap 25 | $1,105 | 29.63% | -$125 | 19 of 27 | 6 | $3,570 |
| Cap 30 | $1,548 | 37.04% | -$150 | 17 of 27 | 4 | $3,569 |

#### Zone-visit proxy: net $ grid (rows = stop, columns = lock)

| Stop | LIVE | L15 | L20 | L25 | L30 | BE20 | P1F20 |
|---|---|---|---|---|---|---|---|
| No cap | $2,303 | $1,101 | -$1,016 | -$810 | -$1,454 | $2,556 | $1,944 |
| S15 | $394 | -$676 | -$972 | -$1,201 | -$1,617 | $1,294 | $343 |
| S20 | $1,175 | -$1,434 | -$2,247 | -$2,551 | -$3,042 | $19 | $623 |
| S25 | $1,105 | -$425 | -$1,280 | -$2,596 | -$3,162 | $1,299 | $973 |
| S30 | $1,548 | -$556 | -$1,406 | -$2,205 | -$2,846 | $1,173 | $1,115 |

#### Zone-visit proxy: top 8 combinations by net $

| Combination | Net $ | Win rate | Avg loss / contract | Shakeouts | Big winners cut | Profit given back | Max drawdown |
|---|---|---|---|---|---|---|---|
| NOCAP+BE20 | $2,556 | 33.33% | -$208 | 0 | 5 of 14 | $13,386 | $3,059 |
| NOCAP+LIVE | $2,303 | 51.85% | -$242 | 0 | 0 of 14 | $16,363 | $3,511 |
| NOCAP+P1F20 | $1,944 | 51.85% | -$196 | 0 | 0 of 14 | $14,259 | $3,154 |
| S30+LIVE | $1,548 | 37.04% | -$150 | 4 | 4 of 14 | $13,868 | $3,569 |
| S25+BE20 | $1,299 | 25.93% | -$125 | 2 | 7 of 14 | $11,349 | $2,625 |
| S15+BE20 | $1,294 | 22.22% | -$75 | 3 | 8 of 14 | $9,108 | $1,800 |
| S20+LIVE | $1,175 | 25.93% | -$100 | 7 | 7 of 14 | $10,980 | $3,045 |
| S30+BE20 | $1,173 | 29.63% | -$149 | 1 | 6 of 14 | $12,019 | $2,324 |

#### Combined (sample 1 without bad fills + proxy): caps alone (live lock rules)

| Stop | Net $ | Win rate | Avg loss / contract | Initial-stop exits | Shakeouts (stopped, would have won) | Max drawdown |
|---|---|---|---|---|---|---|
| Zone stop (no cap) | $7,274 | 54.84% | -$227 | 12 of 31 | 0 | $3,511 |
| Cap 15 | $2,861 | 25.81% | -$75 | 23 of 31 | 9 | $2,145 |
| Cap 20 | $3,493 | 29.03% | -$100 | 22 of 31 | 8 | $3,045 |
| Cap 25 | $5,825 | 35.48% | -$125 | 20 of 31 | 6 | $3,570 |
| Cap 30 | $6,193 | 41.94% | -$150 | 18 of 31 | 4 | $3,569 |

#### Combined (sample 1 without bad fills + proxy): net $ grid (rows = stop, columns = lock)

| Stop | LIVE | L15 | L20 | L25 | L30 | BE20 | P1F20 |
|---|---|---|---|---|---|---|---|
| No cap | $7,274 | $2,698 | $580 | $786 | $143 | $3,459 | $5,689 |
| S15 | $2,861 | $643 | $346 | $118 | -$299 | $1,971 | $2,140 |
| S20 | $3,493 | $163 | -$651 | -$955 | -$1,446 | $921 | $2,495 |
| S25 | $5,825 | $1,171 | $316 | -$1,000 | -$1,566 | $2,201 | $4,550 |
| S30 | $6,193 | $1,040 | $190 | -$609 | -$1,250 | $2,075 | $4,643 |

#### Combined (sample 1 without bad fills + proxy): top 8 combinations by net $

| Combination | Net $ | Win rate | Avg loss / contract | Shakeouts | Big winners cut | Profit given back | Max drawdown |
|---|---|---|---|---|---|---|---|
| NOCAP+LIVE | $7,274 | 54.84% | -$227 | 0 | 0 of 17 | $17,814 | $3,511 |
| S30+LIVE | $6,193 | 41.94% | -$150 | 4 | 4 of 17 | $15,645 | $3,569 |
| S25+LIVE | $5,825 | 35.48% | -$125 | 6 | 6 of 17 | $14,886 | $3,570 |
| NOCAP+P1F20 | $5,689 | 58.06% | -$196 | 0 | 0 of 17 | $15,411 | $3,154 |
| S30+P1F20 | $4,643 | 41.94% | -$122 | 3 | 4 of 17 | $13,808 | $3,018 |
| S25+P1F20 | $4,550 | 35.48% | -$99 | 4 | 6 of 17 | $12,974 | $3,025 |
| S20+LIVE | $3,493 | 29.03% | -$100 | 8 | 8 of 17 | $13,403 | $3,045 |
| NOCAP+BE20 | $3,459 | 32.26% | -$208 | 0 | 7 of 17 | $15,743 | $3,059 |

#### Today under each cap

| Stop | LIVE | L15 | L20 | L25 | L30 | BE20 | P1F20 |
|---|---|---|---|---|---|---|---|
| No cap | -$124* | $386 | $386 | $386 | $386 | $0 | $18* |
| S15 | -$225 (stopped 7329.75) | $386 | $386 | $386 | $386 | $0 | -$50 |
| S20 | -$300 (stopped 7324.75) | $386 | $386 | $386 | $386 | $0 | -$100 |
| S25 | -$375 (stopped 7319.75) | $386 | $386 | $386 | $386 | $0 | -$150 |
| S30 | -$450 (stopped 7314.75) | $386 | $386 | $386 | $386 | $0 | -$200 |

### Zone-width stops (owner addition, Dec 4 08:29 AZ)

Stop = 10/15/20% of the entry zone width beyond the far edge (min 2 pts, outward to the tick), alone and with cap 25. P1F20 = C1 at +20, no breakeven jump for C2/C3. Shakeout = stopped on all 3 contracts where the live zone stop with the same lock finished positive.

Entry zones (sample 1): 11-25 15:15Z LONG: 7002.75-7040 (as of entry); 11-25 18:35Z LONG: 7145-7205 (as of entry); 11-27 12:55Z SHORT: 7295.75-7334.5 (as of entry); 11-30 11:00Z LONG: 7295.75-7334.5 (as of entry); 12-01 03:01Z LONG: 7325.25-7378.5 (as of entry); 12-02 15:26Z SHORT: 7420.25-7445.25 (as of entry); 12-03 06:01Z SHORT: 7420.25-7445.25 (as of entry); 12-04 09:02Z LONG: 7325.25-7364.25 (as of entry)

| Stop + lock | Net $ (real) | Net $ (all) | Win rate (all) | Shakeouts (all) | Avg loss / contract (all) | Big winners cut (all) | Max drawdown (all) | Today |
|---|---|---|---|---|---|---|---|---|
| ZONE+LIVE | $4,971 | $7,274 | 54.84% | 0 | -$227 | 0 of 17 | $3,511 | -$124 open |
| ZONE+P1F20 | $3,745 | $5,689 | 58.06% | 0 | -$196 | 0 of 17 | $3,154 | $18 open |
| ZONE+S25+LIVE | $4,720 | $5,825 | 35.48% | 0 | -$125 | 6 of 17 | $3,570 | -$375 (stopped 7319.75) |
| ZONE+S25+P1F20 | $3,578 | $4,550 | 35.48% | 0 | -$99 | 6 of 17 | $3,025 | -$150 |
| ZW10+LIVE | $4,743 | $9,355 | 54.84% | 0 | -$178 | 0 of 17 | $2,351 | -$352 (stopped 7321.25) |
| ZW10+P1F20 | $3,593 | $7,645 | 54.84% | 0 | -$135 | 0 of 17 | $1,908 | -$135 |
| ZW10+S25+LIVE | $4,743 | $6,320 | 35.48% | 6 | -$117 | 6 of 17 | $3,488 | -$352 (stopped 7321.25) |
| ZW10+S25+P1F20 | $3,593 | $5,019 | 35.48% | 4 | -$91 | 6 of 17 | $2,943 | -$135 |
| ZW15+LIVE | $4,713 | $8,943 | 54.84% | 0 | -$188 | 0 of 17 | $2,524 | -$382 (stopped 7319.25) |
| ZW15+P1F20 | $3,573 | $7,295 | 54.84% | 0 | -$143 | 0 of 17 | $2,061 | -$155 |
| ZW15+S25+LIVE | $4,720 | $6,193 | 35.48% | 6 | -$119 | 6 of 17 | $3,540 | -$375 (stopped 7319.75) |
| ZW15+S25+P1F20 | $3,578 | $4,905 | 35.48% | 4 | -$93 | 6 of 17 | $2,995 | -$150 |
| ZW20+LIVE | $4,683 | $8,508 | 54.84% | 0 | -$198 | 0 of 17 | $2,711 | -$412 (stopped 7317.25) |
| ZW20+P1F20 | $3,553 | $6,924 | 54.84% | 0 | -$152 | 0 of 17 | $2,264 | -$175 |
| ZW20+S25+LIVE | $4,720 | $6,110 | 35.48% | 6 | -$120 | 6 of 17 | $3,570 | -$375 (stopped 7319.75) |
| ZW20+S25+P1F20 | $3,578 | $4,828 | 35.48% | 4 | -$94 | 6 of 17 | $3,025 | -$150 |

### Today: 12-04 09:02Z LONG @7344.75, stop 7306.75, targets 7411 / 7427 / 7427

**LIVE** (Live rules (baseline)): -$124 (open, marked to last close); best open $773, given back $896
- C1 still open, 7336.5 (-8.25 pts)
- C2 still open, 7336.5 (-8.25 pts)
- C3 still open, 7336.5 (-8.25 pts)

**L15** (At +15: BE, then lock 50%): $386; best open $773, given back $386
- 12-04 10:17Z stop 7306.75 -> 7352.25 (EARLY_LOCK_50, best +15)
- stop tightened 26 more times; last 12-04 13:57Z -> 7370.5 (best +51.5)
- 12-04 13:59Z C1 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C2 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C3 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)

**L20** (At +20: BE, then lock 50%): $386; best open $773, given back $386
- 12-04 11:07Z stop 7306.75 -> 7354.75 (EARLY_LOCK_50, best +20)
- stop tightened 22 more times; last 12-04 13:57Z -> 7370.5 (best +51.5)
- 12-04 13:59Z C1 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C2 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C3 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)

**L25** (At +25: BE, then lock 50%): $386; best open $773, given back $386
- 12-04 11:12Z stop 7306.75 -> 7357.25 (EARLY_LOCK_50, best +25)
- stop tightened 18 more times; last 12-04 13:57Z -> 7370.5 (best +51.5)
- 12-04 13:59Z C1 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C2 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C3 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)

**L30** (At +30: BE, then lock 50%): $386; best open $773, given back $386
- 12-04 11:36Z stop 7306.75 -> 7359.75 (EARLY_LOCK_50, best +30)
- stop tightened 14 more times; last 12-04 13:57Z -> 7370.5 (best +51.5)
- 12-04 13:59Z C1 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C2 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)
- 12-04 13:59Z C3 out at 7370.5 (EARLY_LOCK_50, +25.75 pts)

**L20-33** (At +20: lock 33%): $251; best open $773, given back $521
- 12-04 11:07Z stop 7306.75 -> 7351.25 (EARLY_LOCK_33, best +20)
- stop tightened 21 more times; last 12-04 13:32Z -> 7361.5 (best +51)
- 12-04 13:59Z C1 out at 7361.5 (EARLY_LOCK_33, +16.75 pts)
- 12-04 13:59Z C2 out at 7361.5 (EARLY_LOCK_33, +16.75 pts)
- 12-04 13:59Z C3 out at 7361.5 (EARLY_LOCK_33, +16.75 pts)

**L20-66** (At +20: lock 66%): $383; best open $585, given back $203
- 12-04 11:07Z stop 7306.75 -> 7357.75 (EARLY_LOCK_66, best +20)
- stop tightened 21 more times; last 12-04 12:55Z -> 7370.25 (best +39)
- 12-04 13:09Z C1 out at 7370.25 (EARLY_LOCK_66, +25.5 pts)
- 12-04 13:09Z C2 out at 7370.25 (EARLY_LOCK_66, +25.5 pts)
- 12-04 13:09Z C3 out at 7370.25 (EARLY_LOCK_66, +25.5 pts)

**BE20** (At +20: breakeven only): $0; best open $773, given back $773
- 12-04 11:07Z stop 7306.75 -> 7344.75 (EARLY_BREAKEVEN, best +20)
- 12-04 14:47Z C1 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)
- 12-04 14:47Z C2 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)
- 12-04 14:47Z C3 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)

**P1F20** (C1 exits at +20; C2/C3 keep live rules (lock arms at the original P1 level)): $18 (open, marked to last close); best open $615, given back $598
- 12-04 11:06Z C1 out at 7364.75 (FIXED_+20, +20 pts)
- C2 still open, 7336.5 (-8.25 pts)
- C3 still open, 7336.5 (-8.25 pts)

**P1F20-BE** (C1 exits at +20, then C2/C3 BE + 50% lock): $358; best open $615, given back $258
- 12-04 11:07Z stop 7306.75 -> 7354.75 (PROFIT_LOCK_50, best +20)
- stop tightened 22 more times; last 12-04 13:57Z -> 7370.5 (best +51.5)
- 12-04 11:06Z C1 out at 7364.75 (FIXED_+20, +20 pts)
- 12-04 13:59Z C2 out at 7370.5 (PROFIT_LOCK_50, +25.75 pts)
- 12-04 13:59Z C3 out at 7370.5 (PROFIT_LOCK_50, +25.75 pts)

**X-P1F20+BE30** (C1 at +20; C2/C3 breakeven at +30): $100; best open $615, given back $515
- 12-04 11:36Z stop 7306.75 -> 7344.75 (EARLY_BREAKEVEN, best +30)
- 12-04 11:06Z C1 out at 7364.75 (FIXED_+20, +20 pts)
- 12-04 14:47Z C2 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)
- 12-04 14:47Z C3 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)

**X-P1F20+BE40** (C1 at +20; C2/C3 breakeven at +40): $100; best open $615, given back $515
- 12-04 13:31Z stop 7306.75 -> 7344.75 (EARLY_BREAKEVEN, best +49.75)
- 12-04 11:06Z C1 out at 7364.75 (FIXED_+20, +20 pts)
- 12-04 14:47Z C2 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)
- 12-04 14:47Z C3 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)

**X-BE30** (Breakeven only at +30): $0; best open $773, given back $773
- 12-04 11:36Z stop 7306.75 -> 7344.75 (EARLY_BREAKEVEN, best +30)
- 12-04 14:47Z C1 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)
- 12-04 14:47Z C2 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)
- 12-04 14:47Z C3 out at 7344.75 (EARLY_BREAKEVEN, +0 pts)

**X-L40-33** (At +40: lock 33%): $251; best open $773, given back $521
- 12-04 13:31Z stop 7306.75 -> 7361 (EARLY_LOCK_33, best +49.75)
- stop tightened 1 more times; last 12-04 13:32Z -> 7361.5 (best +51)
- 12-04 13:59Z C1 out at 7361.5 (EARLY_LOCK_33, +16.75 pts)
- 12-04 13:59Z C2 out at 7361.5 (EARLY_LOCK_33, +16.75 pts)
- 12-04 13:59Z C3 out at 7361.5 (EARLY_LOCK_33, +16.75 pts)

### Proxy trades

| Trade | Source | Bars | LIVE | L15 | L20 | L25 | L30 | L20-33 | L20-66 | BE20 | P1F20 | P1F20-BE | X-P1F20+BE30 | X-P1F20+BE40 | X-BE30 | X-L40-33 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11-16 01:00Z SHORT @7601.25 zone 7599-7638 | Zone-visit proxy | 15m | $303 | $303 | $303 | $303 | $303 | $303 | $303 | $303 | $325 | $325 | $325 | $325 | $303 | $303 |
| 11-16 01:15Z LONG @7581 zone 7571.5-7585.75 | Zone-visit proxy | 15m | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 | -$427 |
| 11-16 12:30Z LONG @7520 zone 7501.25-7525 | Zone-visit proxy | 15m | -$566 | $191 | $191 | $191 | -$566 | $124 | $251 | $0 | -$277 | $228 | -$277 | -$277 | -$566 | -$566 |
| 11-16 16:00Z SHORT @7507.75 zone 7501.25-7525 | Zone-visit proxy | 15m | $596 | $143 | $596 | $596 | $596 | $596 | $199 | $596 | $523 | $523 | $523 | $523 | $596 | $596 |
| 11-16 19:00Z SHORT @7457.75 zone 7457.75-7473 | Zone-visit proxy | 15m | $780 | $248 | $248 | $248 | $248 | $161 | $326 | $780 | $675 | $265 | $675 | $675 | $780 | $780 |
| 11-17 14:45Z LONG @7417.25 zone 7383.5-7416.75 | Zone-visit proxy | 15m | -$784 | $146 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 | -$784 |
| 11-17 15:45Z LONG @7348.5 zone 7290-7348 | Zone-visit proxy | 15m | $350 | $176 | $176 | $350 | $350 | $116 | $233 | $0 | $275 | $218 | $275 | $275 | $350 | $350 |
| 11-17 18:00Z LONG @7353.5 zone 7290-7348 | Zone-visit proxy | 15m | $320 | $146 | $4 | $206 | $320 | $4 | $4 | $0 | $270 | $103 | $270 | $270 | $320 | $320 |
| 11-17 23:30Z LONG @7411.25 zone 7383.5-7416.75 | Zone-visit proxy | 15m | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 | -$694 |
| 11-18 03:15Z SHORT @7381.75 zone 7383.5-7416.75 | Zone-visit proxy | 15m | $376 | $146 | $376 | $376 | $376 | $376 | $376 | $376 | $308 | $308 | $308 | $308 | $376 | $376 |
| 11-18 15:30Z LONG @7356.5 zone 7290-7348 | Zone-visit proxy | 15m | $273 | $116 | -$52 | $273 | $273 | -$52 | -$52 | -$52 | $238 | $65 | $238 | $238 | $273 | $273 |
| 11-19 00:30Z SHORT @7380.25 zone 7383.5-7416.75 | Zone-visit proxy | 15m | -$829 | $68 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 | -$829 |
| 11-19 13:45Z LONG @7413.25 zone 7383.5-7416.75 | Zone-visit proxy | 15m | -$724 | $86 | $86 | -$724 | -$724 | $86 | $86 | $0 | -$382 | $158 | -$382 | -$382 | -$724 | -$724 |
| 11-19 15:30Z LONG @7343.5 zone 7290-7348 | Zone-visit proxy | 15m | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 | -$1,076 |
| 11-19 17:15Z LONG @7232.25 zone 7190.25-7234.75 | Zone-visit proxy | 15m | $555 | $555 | $555 | $555 | $555 | $555 | $555 | $555 | $425 | $425 | $425 | $425 | $555 | $555 |
| 11-19 18:15Z LONG @7227.25 zone 7190.25-7234.75 | Zone-visit proxy | 15m | -$825 | $296 | $296 | $296 | $296 | $203 | $296 | $0 | -$450 | $298 | $100 | $100 | $0 | $203 |
| 11-23 14:00Z SHORT @7198.75 zone 7138-7210.75 | Zone-visit proxy | 10m | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 |
| 11-23 14:40Z LONG @7188.25 zone 7138-7210.75 | Zone-visit proxy | 10m | $1,055 | $255 | $255 | $255 | $255 | $169 | $338 | $1,055 | $725 | $270 | $725 | $725 | $1,055 | $1,055 |
| 11-24 01:10Z SHORT @7294.5 zone 7295.75-7334.5 | Zone-visit proxy | 10m | $1,535 | $353 | $353 | $353 | $353 | $233 | $375 | $1,535 | $1,300 | $335 | $1,300 | $1,300 | $1,535 | $233 |
| 11-24 15:20Z LONG @7199 zone 7145-7205 | Zone-visit proxy | 10m | -$1,080 | $135 | $135 | $259 | $259 | $98 | $135 | $0 | -$620 | $190 | $100 | -$620 | $0 | -$1,080 |
| 11-25 08:00Z SHORT @7142 zone 7145-7205 | Zone-visit proxy | 10m | $1,613 | $308 | $308 | $308 | $308 | $1,613 | $251 | $1,613 | $1,305 | $305 | $1,305 | $1,305 | $1,613 | $1,613 |
| 11-25 14:40Z LONG @7015.25 zone 7002.75-7040 | Zone-visit proxy | 10m | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 | -$454 |
| 11-25 15:20Z LONG @7019.5 zone 7002.75-7040 | Zone-visit proxy | 10m | $2,056 | $83 | $83 | $83 | $83 | $83 | $83 | $0 | $1,655 | $155 | $100 | $1,655 | $0 | $2,056 |
| 11-26 07:10Z LONG @7213 zone 7145-7205 | Zone-visit proxy | 10m | $1,350 | $120 | $225 | $225 | $225 | $146 | $296 | $1,350 | $1,120 | $250 | $1,120 | $1,120 | $1,350 | $1,350 |
| 11-27 16:50Z SHORT @7297.25 zone 7295.75-7334.5 | Zone-visit proxy | 5m | -$836 | $116 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 | -$836 |
| 11-30 09:30Z LONG @7340.25 zone 7295.75-7334.5 | Zone-visit proxy | 5m | $569 | $101 | $101 | $293 | $293 | $101 | $101 | $0 | $438 | $168 | $100 | $100 | $0 | $214 |
| 12-01 15:10Z LONG @7381.75 zone 7325.25-7378.5 | Zone-visit proxy | 1m | -$679* | $116 | $300 | $300 | $300 | $229 | $214 | $0 | -$352* | $300 | $100 | $100 | $0 | $229 |

`*` still open: marked to the last completed bar close.
