# Gear Coach: first intraday-gear test (Dec 9 2026)

Research only (owner approved Dec 9, 09:58 AZ). No live code, flag, env or meter change. The master gear and its formula are unchanged.
Tables only: no bars, snapshots or journal bodies committed. Script: `node scripts/research/engine28GearCoach/runIntradayGearTest.mjs --best G2:A`
(Replay reads: `fetchChecks.mjs`). Lights are REBUILT from completed bars, so small differences from what the cockpit showed live are expected.

## Result in plain words
- **Strategy 1 wins by buying weakness and selling strength.** For every blend, and for the master, entries taken while the gear was
  AGAINST the trade won more often than entries WITH the gear (all events: 64-74% vs 29-45%). This holds for LONGs and SHORTs separately.
  So an "only trade with the gear" filter would have removed the best trades. The gear is not an entry filter.
- **A fresh turn helps a little.** If the gear had shifted the trade's way in the 60 minutes before entry, the win rate was slightly higher:
  10m only 60% vs 49%; 10m 50 / 30m 50 57-58% vs 53-54%. The master did the opposite (39% vs 58%): it is too slow for timing, as expected.
- **Exiting on a gear turn would have cost a lot.** On the 10 real trades, live exits made 1,535 points x contracts.
  "Exit when the intraday gear turns against" made 342-623 (blends with 30m) and -38 (10m only). The gear turns against within minutes of most
  entries, because they are reversal entries. Not an exit signal.
- **Whipsaws:** about half of all intraday-gear shifts reverse within 30 minutes (44-54%), vs 31% for the master.
  10m only shifts 11 times per day session and 17-26 times overnight; 10m 50 / 30m 50 shifts 6.5 per day session and 9 overnight.
- **Best blend: G2, 10m 50 / 30m 50, master bands.** It keeps most of the 10m light's timing (turned the trade's way within an hour before
  41% of good entries, median 88 min), halves the 10m-only shift count, and is easy to read beside the master (same bands).
  10m only times entries better (65% within an hour, median 41 min) but is too jumpy to read as a gear.
- **Sample is small:** 10 real trades (4 with known bad fills, scored at the market price) and 216 Engine 3 held calls (17 traded) over
  about 2 weeks of one market. Counts are descriptive, not probabilities.

## Recommendation (one line)
No trading use. If the owner wants it on the cockpit, show G2 (10m 50 / 30m 50, master bands) as a display-only "timing" gauge next to the master,
after a smoothing test (hold the new gear for 2 bars, or a 2-point band buffer) to cut the 50% fast reversals; re-test at 30+ real trades.

## Method
- **Lights:** the meter's 10m / 30m / 1H / 4H / EOD formulas copied verbatim from `services/core/routes/futuresMarketMeter.js` (main 82fee77b;
  a test fails if the live block changes). At every 10m bar close from Nov 24 17:10 AZ, each light uses only bars of its timeframe that had
  completed by then (open time + length; daily bar counted complete at 22:00Z), the last 260 (live limit). The 10m light had its full 260 bars
  from the start (archive bars from Nov 19).
- **Candidates:** G1 10m only; G2 10m 50 / 30m 50; G3 10m 60 / 30m 40; G4 10m 40 / 30m 40 / 1H 20; G5 10m 50 / 30m 30 / 1H 20;
  MASTER = live weights 10/15/25/30/20. Bands A = master bands (R < 50, N 50-61.99, 1-4 in 7-pt steps, TURBO 90+);
  bands B = tighter (R < 47, N 47-54.99, 1-4 in 6-pt steps, TURBO 79+). No smoothing.
- **Gear vs trade:** WITH = LONG with gear 1 or higher / SHORT with R; AGAINST = the opposite; NEUTRAL = N. A shift in the trade's favour =
  gear up for a LONG, down for a SHORT. Gear at a time = after the last completed 10m bar at or before it.
- **Events:** (a) Strategy 1 PAPER journal trades since Nov 25 (7; the 4 known bad fills from #659 are scored from the market price at the
  entry time, exits as recorded) and the 3 tracked Nov 25-27 trades; (b) Engine 3 held calls from Replay, Nov 30 to Dec 9 10:20 AZ
  (5,336 checks): v7 heldCycles >= 2, or v5 handoff qualified on 2 checks in a row; one per call episode; the same side from v5 and v7 within
  30 min counts once; no Engine 4 condition. "Traded" = a real trade on the same side from 30 min before to 90 min after the call.
  (c) Zone-visit outcomes were not added (the calls already cover the zone visits).
- **Win / good:** 20 points in favour before 20 against from the entry price (1m bars from Nov 29 23:48 AZ, 5m / 10m before; one bar
  touching both counts as against). Used for every event so trades and calls are scored the same way.
- **Exit test (real trades):** the gear signal closes every contract still open at that 10m close; contracts already closed keep their live
  exit. "First shift against" = the first gear step against the trade; "gear on wrong side" = the first time the gear is AGAINST.
  Giveback = price came back 15+ points from its best after being at least 15 in profit; "warned" = the gear shifted against before that.
- **Sessions:** day 06:30-13:00 AZ, overnight the rest. Whipsaw = a shift followed by the opposite shift within 30 minutes.
- **Bars:** `/api/v1/futures/ohlc` was read once per timeframe with a large limit (the route always reads the same window and has no
  paging, so `limit=260` pages were not possible), plus `/api/v1/es-bar-archive` for 1m/5m/10m history. Requests were one or two at a time.

## Tables

Data as of 2026-12-09T17:20Z (last completed 10m bar). Lights REBUILT from completed bars only.
Light grid: every 10m close from 11-24 17:10 AZ; the 10m light has its full 260 bars from 11-24 17:10 AZ (60-259 bars before that, as the live meter allows).
Excursions: 1m bars from 11-29 23:48 AZ, 5m from 11-25 17:00 AZ, 10m before.
Events: 10 real trades (7 PAPER, 3 tracked), 216 Engine 3 held calls (17 traded, 199 missed). Good (20 in favour before 20 against): 125. Replay checks 5336 (11-30 00:00 to 12-09 10:20 AZ; 0 without an Engine 3 read).

### Summary (all sessions)

| Gear | Bands | Good entries: shifted in favour within 60 min | Median min since favour shift | Win% if favour shift in last 60 min / if not | Win% WITH gear | Win% AGAINST gear | Givebacks warned (shift before -15) | Exit pts: live | Exit pts: + first shift against | Exit pts: + gear on wrong side | Shifts / session (day / night) | Reversed in 30 min |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| G1 10m only | A | 81/125 (65%) | 41.4 | 60% (136) / 49% (90) | 42% (31/74) | 64% (41/64) | 9/10 | 1535.3 | -37.5 | 252.5 | 10.9 / 17.5 | 50% (166/330) |
| G1 10m only | B | 85/125 (68%) | 32.5 | 56% (153) / 55% (73) | 45% (42/94) | 68% (56/82) | 9/10 | 1535.3 | -91.5 | 263.5 | 11.7 / 26.3 | 51% (227/444) |
| G2 10m 50 / 30m 50 | A | 51/125 (41%) | 88.1 | 57% (90) / 54% (136) | 40% (28/70) | 65% (52/80) | 7/10 | 1535.3 | 341.8 | 469.5 | 6.5 / 9.3 | 49% (90/183) |
| G2 10m 50 / 30m 50 | B | 59/125 (47%) | 68.2 | 58% (101) / 53% (125) | 40% (29/73) | 68% (50/74) | 7/10 | 1535.3 | 539.5 | 376.3 | 7.5 / 14.3 | 46% (117/254) |
| G3 10m 60 / 30m 40 | A | 54/125 (43%) | 86.1 | 55% (98) / 55% (128) | 41% (27/66) | 64% (49/77) | 7/10 | 1535.3 | 538 | 549.8 | 7.5 / 11.1 | 50% (109/216) |
| G3 10m 60 / 30m 40 | B | 67/125 (54%) | 49 | 57% (118) / 54% (108) | 40% (31/77) | 68% (50/74) | 7/10 | 1535.3 | 425 | 367.3 | 10 / 15.1 | 48% (141/291) |
| G4 10m 40 / 30m 40 / 1H 20 | A | 35/125 (28%) | 153.7 | 53% (66) / 56% (160) | 36% (25/69) | 70% (57/81) | 6/10 | 1535.3 | 569.3 | 591.8 | 5.6 / 10.2 | 52% (95/184) |
| G4 10m 40 / 30m 40 / 1H 20 | B | 49/125 (39%) | 92.5 | 56% (88) / 55% (138) | 29% (21/73) | 71% (59/83) | 7/10 | 1535.3 | 466 | 146.5 | 7 / 13.2 | 46% (108/235) |
| G5 10m 50 / 30m 30 / 1H 20 | A | 43/125 (34%) | 106.5 | 54% (80) / 56% (146) | 37% (26/71) | 70% (56/80) | 7/10 | 1535.3 | 622.8 | 591.8 | 8 / 10.5 | 54% (115/214) |
| G5 10m 50 / 30m 30 / 1H 20 | B | 62/125 (50%) | 61.2 | 57% (108) / 53% (118) | 33% (26/78) | 74% (65/88) | 7/10 | 1535.3 | 449 | 272.5 | 8.7 / 15.2 | 44% (123/278) |
| MASTER Live master 10/15/25/30/20 (benchmark) | A | 13/125 (10%) | 671.7 | 39% (33) / 58% (193) | 37% (28/76) | 68% (63/92) | 4/10 | 1535.3 | 744.3 | 405.3 | 1.9 / 4.8 | 31% (24/78) |
| MASTER Live master 10/15/25/30/20 (benchmark) | B | 17/125 (14%) | 348.8 | 49% (35) / 57% (191) | 38% (36/96) | 68% (76/111) | 5/10 | 1535.3 | 775.3 | 313.3 | 2.6 / 6.1 | 32% (33/102) |

Exit pts = points x contracts on the real trades (sum). "+ first shift against" / "+ gear on wrong side": contracts still open when the signal fires exit at that 10m close; contracts already closed keep their live exit. NEUTRAL entries are not in either win column.

### With / against split by side (all events)

The bands are not symmetric (R is anything under 50; a bullish gear needs 62+), so a SHORT is rarely AGAINST and a LONG rarely WITH. Read the win columns per side.

| Gear | Bands | LONG W / N / A (wins/n) | SHORT W / N / A (wins/n) |
|---|---|---|---|
| G1 | A | 6/18 / 28/51 / 34/56 | 25/56 / 25/37 / 7/8 |
| G1 | B | 18/41 / 18/33 / 32/51 | 24/53 / 9/17 / 24/31 |
| G2 | A | 1/2 / 15/43 / 52/80 | 27/68 / 30/33 / 0/0 |
| G2 | B | 6/18 / 20/43 / 42/64 | 23/55 / 26/36 / 8/10 |
| G3 | A | 1/4 / 19/45 / 48/76 | 26/62 / 30/38 / 1/1 |
| G3 | B | 7/22 / 23/44 / 38/59 | 24/55 / 21/31 / 12/15 |
| G4 | A | 1/4 / 13/43 / 54/78 | 24/65 / 30/33 / 3/3 |
| G4 | B | 4/20 / 19/39 / 45/66 | 17/53 / 26/31 / 14/17 |
| G5 | A | 1/5 / 14/43 / 53/77 | 25/66 / 29/32 / 3/3 |
| G5 | B | 7/26 / 15/33 / 46/66 | 19/52 / 19/27 / 19/22 |
| MASTER | A | 7/24 / 14/31 / 47/70 | 21/52 / 20/27 / 16/22 |
| MASTER | B | 18/47 / 5/10 / 45/68 | 18/49 / 8/9 / 31/43 |

### Real trades only vs Engine 3 calls only

Win = 20 pts in favour before 20 against. W/N/A = gear WITH / NEUTRAL / AGAINST the trade at entry.

| Gear | Bands | Real trades W / N / A (wins/n) | Real: favour shift in last 60 min (wins/n) / not | Calls W / N / A (wins/n) | Calls: favour shift in last 60 min (wins/n) / not |
|---|---|---|---|---|---|
| G1 | A | 3/6 / 3/4 / 0/0 | 5/8 / 1/2 | 28/68 / 50/84 / 41/64 | 76/128 / 43/88 |
| G1 | B | 4/7 / 2/3 / 0/0 | 4/7 / 2/3 | 38/87 / 25/47 / 56/82 | 81/146 / 38/70 |
| G2 | A | 3/5 / 0/1 / 3/4 | 2/4 / 4/6 | 25/65 / 45/75 / 49/76 | 49/86 / 70/130 |
| G2 | B | 3/6 / 1/2 / 2/2 | 3/6 / 3/4 | 26/67 / 45/77 / 48/72 | 56/95 / 63/121 |
| G3 | A | 3/5 / 1/2 / 2/3 | 3/5 / 3/5 | 24/61 / 48/81 / 47/74 | 51/93 / 68/123 |
| G3 | B | 3/6 / 2/3 / 1/1 | 4/7 / 2/3 | 28/71 / 42/72 / 49/73 | 63/111 / 56/105 |
| G4 | A | 3/5 / 0/2 / 3/3 | 2/5 / 4/5 | 22/64 / 43/74 / 54/78 | 33/61 / 86/155 |
| G4 | B | 3/5 / 0/2 / 3/3 | 3/6 / 3/4 | 18/68 / 45/68 / 56/80 | 46/82 / 73/134 |
| G5 | A | 3/5 / 0/2 / 3/3 | 2/5 / 4/5 | 23/66 / 43/73 / 53/77 | 41/75 / 78/141 |
| G5 | B | 3/6 / 1/2 / 2/2 | 4/7 / 2/3 | 23/72 / 33/58 / 63/86 | 58/101 / 61/115 |
| MASTER | A | 0/3 / 2/3 / 4/4 | 1/4 / 5/6 | 28/73 / 32/55 / 59/88 | 12/29 / 107/187 |
| MASTER | B | 0/3 / 0/0 / 6/7 | 1/3 / 5/7 | 36/93 / 13/19 / 70/104 | 16/32 / 103/184 |

### Day session (06:30-13:00 AZ)

| Gear | Bands | Good entries: favour shift within 60 min | Median min | Win% WITH | Win% NEUTRAL | Win% AGAINST | Exit pts live / first shift / wrong side | Shifts per session | Reversed in 30 min |
|---|---|---|---|---|---|---|---|---|---|
| G1 | A | 30/40 | 26.7 | 44% (14/32) | 55% (12/22) | 58% (14/24) | 854.5 / -14.2 / 35.5 | 10.9 (120 in 11) | 54% |
| G1 | B | 29/40 | 26.7 | 42% (16/38) | 40% (4/10) | 67% (20/30) | 854.5 / -6.7 / -30.7 | 11.7 (129 in 11) | 51% |
| G2 | A | 22/40 | 58.4 | 44% (11/25) | 57% (17/30) | 52% (12/23) | 854.5 / 333.8 / 49.8 | 6.5 (72 in 11) | 54% |
| G2 | B | 22/40 | 55 | 45% (14/31) | 48% (10/21) | 62% (16/26) | 854.5 / 427.3 / 163 | 7.5 (83 in 11) | 45% |
| G3 | A | 25/40 | 42.5 | 42% (11/26) | 59% (17/29) | 52% (12/23) | 854.5 / 445.3 / 35.5 | 7.5 (83 in 11) | 55% |
| G3 | B | 27/40 | 36.5 | 44% (14/32) | 44% (7/16) | 63% (19/30) | 854.5 / 333.8 / 143.5 | 10 (110 in 11) | 55% |
| G4 | A | 17/40 | 76.2 | 41% (11/27) | 55% (16/29) | 59% (13/22) | 854.5 / 445.3 / 163 | 5.6 (62 in 11) | 50% |
| G4 | B | 23/40 | 55.1 | 40% (10/25) | 48% (13/27) | 65% (17/26) | 854.5 / 445.3 / 36 | 7 (77 in 11) | 45% |
| G5 | A | 22/40 | 52.4 | 39% (11/28) | 58% (15/26) | 58% (14/24) | 854.5 / 445.3 / 163 | 8 (88 in 11) | 58% |
| G5 | B | 25/40 | 46.3 | 42% (13/31) | 35% (6/17) | 70% (21/30) | 854.5 / 351.8 / 41.3 | 8.7 (96 in 11) | 46% |
| MASTER | A | 5/40 | 617.6 | 48% (14/29) | 55% (11/20) | 52% (15/29) | 854.5 / 434.8 / -45.7 | 1.9 (21 in 11) | 33% |
| MASTER | B | 9/40 | 175.6 | 52% (17/33) | 70% (7/10) | 46% (16/35) | 854.5 / 425 / 0 | 2.6 (29 in 11) | 41% |

### Overnight

| Gear | Bands | Good entries: favour shift within 60 min | Median min | Win% WITH | Win% NEUTRAL | Win% AGAINST | Exit pts live / first shift / wrong side | Shifts per session | Reversed in 30 min |
|---|---|---|---|---|---|---|---|---|---|
| G1 | A | 51/85 | 46.9 | 40% (17/42) | 62% (41/66) | 68% (27/40) | 680.8 / -23.2 / 217 | 17.5 (210 in 12) | 48% |
| G1 | B | 56/85 | 35.1 | 46% (26/56) | 58% (23/40) | 69% (36/52) | 680.8 / -84.7 / 294.3 | 26.3 (315 in 12) | 51% |
| G2 | A | 29/85 | 137.3 | 38% (17/45) | 61% (28/46) | 70% (40/57) | 680.8 / 8 / 419.8 | 9.3 (111 in 12) | 46% |
| G2 | B | 37/85 | 79.8 | 36% (15/42) | 62% (36/58) | 71% (34/48) | 680.8 / 112.3 / 213.3 | 14.3 (171 in 12) | 47% |
| G3 | A | 29/85 | 133.1 | 40% (16/40) | 59% (32/54) | 69% (37/54) | 680.8 / 92.8 / 514.3 | 11.1 (133 in 12) | 47% |
| G3 | B | 40/85 | 63.9 | 38% (17/45) | 63% (37/59) | 70% (31/44) | 680.8 / 91.3 / 223.8 | 15.1 (181 in 12) | 45% |
| G4 | A | 18/85 | 324.7 | 33% (14/42) | 57% (27/47) | 75% (44/59) | 680.8 / 124 / 428.8 | 10.2 (122 in 12) | 52% |
| G4 | B | 26/85 | 132.1 | 23% (11/48) | 74% (32/43) | 74% (42/57) | 680.8 / 20.8 / 110.5 | 13.2 (158 in 12) | 46% |
| G5 | A | 21/85 | 226.1 | 35% (15/43) | 57% (28/49) | 75% (42/56) | 680.8 / 177.5 / 428.8 | 10.5 (126 in 12) | 51% |
| G5 | B | 37/85 | 85 | 28% (13/47) | 65% (28/43) | 76% (44/58) | 680.8 / 97.3 / 231.3 | 15.2 (182 in 12) | 43% |
| MASTER | A | 8/85 | 671.7 | 30% (14/47) | 61% (23/38) | 76% (48/63) | 680.8 / 309.5 / 451 | 4.8 (57 in 12) | 30% |
| MASTER | B | 8/85 | 606.7 | 30% (19/63) | 67% (6/9) | 79% (60/76) | 680.8 / 350.3 / 313.3 | 6.1 (73 in 12) | 29% |

### Real trades line by line (master gear vs G2 10m 50 / 30m 50, bands A)

Gear at a time = the gear after the last completed 10m bar at or before that time. AZ times.

| Trade | Side | Entry (AZ) | Entry px | 20/20 outcome | Best / worst px | Gave back 15+ | MASTER at entry | G2 at entry | G2 min since favour shift | Exits (AZ, px, reason) | MASTER at exits | G2 at exits | G2 first shift against |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tracked (Engine 8 error) | LONG | 11-25 08:15 | 7021.5 | GOOD | 7181.5 / 7001.5 | yes (11-25 08:30) | R (30.4) | R (43.5) | 405 | 11-25 11:10 7146 x1 NEGOTIATED_ZONE_TOUCH; 11-25 11:20 7177 x1 ZONE_MIDLINE; 11-25 11:20 7177 x1 ZONE_MIDLINE | R (44.5); R (44.9) | 1 (65.3); 1 (67.3) | 11-25 10:50 1->N @ 7135.5 |
| Tracked (Engine 8 error) | LONG | 11-25 11:35 | 7175 | GOOD | 7320.75 / 7164.75 | yes (11-25 11:40) | R (45.2) | 1 (68.7) | 35 | 11-26 19:20 7296 x1 TARGET_1; 11-26 20:50 7316 x1 TARGET_2; 11-26 20:50 7316 x1 TARGET_3 | 1 (63.4); 1 (65.7) | 1 (63.7); N (60.7) | 11-25 12:00 2->1 @ 7184.25 |
| Tracked (Engine 8 error) | SHORT | 11-27 05:55 | 7315.25 | GOOD | 7222.75 / 7320 | yes (11-27 07:30) | N (56.5) | R (43.4) | 105 | 11-27 07:55 7227.25 x1 TARGET_1_AT_80PCT_WIDE_GAP; 11-27 08:35 7269 x1 PROFIT_LOCK_50PCT; 11-27 08:35 7269 x1 PROFIT_LOCK_50PCT | N (54.4); N (51.3) | R (34.6); R (35.4) | 11-27 06:10 R->N @ 7319.75 |
| PAPER (bad fill) | LONG | 11-30 04:00 | 7352 (fill 7315.25) | BAD | 7383.75 / 7314.5 | yes (11-30 11:30) | 1 (63.1) | R (49.8) | 271 | 11-30 13:54 7381.5 x1 TARGET_EXIT; 11-30 14:00 7349.5 x2 STOP_EXIT | N (61.4); N (57.2) | N (54.1); R (43.5) | 11-30 04:20 N->R @ 7344 |
| PAPER (bad fill) | LONG | 11-30 20:01 | 7381.5 (fill 7352) | BAD | 7428.25 / 7351.5 | yes (12-01 05:01) | 1 (64.3) | N (55.8) | 41.1 | 12-01 11:51 7421 x1 OWNER_ADJUSTMENT; 12-01 13:58 7414.5 x1 OWNER_ADJUSTMENT; 12-01 13:58 7414.5 x1 OWNER_ADJUSTMENT | 2 (69.5); 2 (70.8); 2 (70.8) | N (50.8); N (57.2); N (57.2) | 11-30 20:40 N->R @ 7365 |
| PAPER (bad fill) | SHORT | 12-02 08:26 | 7401 (fill 7432.75) | BAD | 7375.5 / 7437.25 | yes (12-02 17:26) | N (61.1) | R (43.5) | 6.2 | 12-02 16:57 7378.5 x1 TARGET_EXIT; 12-02 18:36 7404.25 x2 STOP_EXIT | N (55.7); N (53.8) | R (34.1); N (50.1) | 12-02 09:00 R->N @ 7413 |
| PAPER (bad fill) | SHORT | 12-02 23:01 | 7410.75 (fill 7432.75) | GOOD | 7342 / 7413.75 | yes (12-03 03:04) | N (56.7) | R (43.5) | 41.2 | 12-03 02:54 7378.5 x1 TARGET_EXIT; 12-03 04:33 7352 x1 TARGET_EXIT; 12-03 04:33 7352 x1 TARGET_EXIT | R (48.3); R (47.7); R (47.7) | R (36.1); R (36.5); R (36.5) | none before exit |
| PAPER | LONG | 12-04 02:02 | 7344.75 | GOOD | 7396.25 / 7302.25 | yes (12-04 06:15) | R (38) | R (49.6) | 722.5 | 12-04 11:02 7306.75 x3 STOP_EXIT | R (35.1) | R (34.6) | 12-04 02:20 N->R @ 7339.5 |
| PAPER | SHORT | 12-06 21:34 | 7279 | BAD | 7209.75 / 7319.75 | yes (12-07 07:30) | R (32.3) | R (34.8) | 65 | 12-07 09:28 7226 x1 TARGET_EXIT; 12-07 12:49 7213.5 x1 OWNER_ADJUSTMENT; 12-07 12:50 7213.5 x1 OWNER_ADJUSTMENT | R (31.6); R (31.6); R (31.6) | R (36.5); R (36.5); R (36.5) | 12-07 01:00 R->N @ 7292.75 |
| PAPER | LONG | 12-09 00:11 | 7227 | GOOD | 7288 / 7213.75 | yes (12-09 07:27) | R (38.3) | R (44.8) | 821.7 | 12-09 06:50 7255.5 x1 TARGET_EXIT; 12-09 07:51 7288 x1 TARGET_EXIT; 12-09 07:51 7288 x1 TARGET_EXIT | R (47.8); R (49.7); R (49.7) | N (61.3); 1 (66.5); 1 (66.5) | 12-09 00:40 N->R @ 7227.75 |

### Engine 3 held calls: counts (G2 A vs master at the call)

| Group | Calls | Good / bad / open | Master W / N / A | G2 W / N / A | G2 favour shift in last 60 min |
|---|---|---|---|---|---|
| All | 216 | 119 / 97 / 0 | 73 / 55 / 88 | 65 / 75 / 76 | 86 |
| Traded | 17 | 12 / 5 / 0 | 2 / 9 / 6 | 4 / 5 / 8 | 8 |
| Missed | 199 | 107 / 92 / 0 | 71 / 46 / 82 | 61 / 70 / 68 | 78 |
| v7 (incl. v5+v7) | 67 | 43 / 24 / 0 | 21 / 9 / 37 | 16 / 22 / 29 | 20 |
| v5 only | 149 | 76 / 73 / 0 | 52 / 46 / 51 | 49 / 53 / 47 | 66 |
| LONG | 119 | 64 / 55 / 0 | 22 / 31 / 66 | 1 / 42 / 76 | 41 |
| SHORT | 97 | 55 / 42 / 0 | 51 / 24 / 22 | 64 / 33 / 0 | 45 |
| Day | 75 | 38 / 37 / 0 | 29 / 19 / 27 | 23 / 30 / 22 | 44 |
| Overnight | 141 | 81 / 60 / 0 | 44 / 36 / 61 | 42 / 45 / 54 | 42 |
