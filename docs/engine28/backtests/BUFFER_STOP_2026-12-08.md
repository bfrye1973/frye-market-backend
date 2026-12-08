# Engine 28 Backtester: approach-buffer stop (Dec 8 2026)

Research only (owner request Dec 8, relayed by the Engine 3 Lead). No live code, flag or env change. Tables only; no bars, snapshots or journal bodies committed.
Script: `node scripts/research/engine28BufferStop/runBufferStop.mjs` (Replay records: `fetchChecks.mjs`; simulator reused from PRs #594 / #656 / #660).

## Result in plain words
- **None of the real Strategy 1 trades entered in the buffer.** All 9 (6 PAPER journal, 3 tracked) filled inside the drawn zone, so every stop variant gives the same result on them.
  One real approval was in the buffer: Dec 1 03:00Z LONG at 7382.25 (3.75 above 7378.50); the journal filled it at 7352 (one of the 4 known bad fills).
- **Engine 3 held calls with Engine 4 confirmation in the buffer: 3 at 20%, 1 at 15%** (Nov 25 to Dec 8). All three came out the same under S0, S1 and S2
  (+$1,525, $0, $0 with 3 MES): no stop was touched. Closest call: Dec 4 15:35Z SHORT went 31.75 pts against, 5 pts short of the S1 stop.
- Wider look (sensitivity, NOT the owner's question: same held calls without the Engine 4 condition): 14 buffer entries at 20%. **No S0 winner was stopped out by S1 or S2.**
  The 3 losers lost less with the tighter stops: S1 average loss -$651 vs S0 -$1,110 (3 MES); net S1 $2,081, S2 $1,481, S0 $705. All 3 losers fell 64-104 pts, through every stop.
- **Sample is far too small to decide** (3 confirmed buffer entries, 0 real). Counts are descriptive, not probabilities.

## Recommendation (one line)
Keep S0 for now; S1 did not stop out any winner and cut losses about 40% in the wider sample, so keep scoring it in shadow (What-If `EDGE20_HALFSTOP` already covers it) and re-test at 20-30 buffer entries.

## Method
- Buffer: entry outside the zone on the approach side (LONG above the top, SHORT below the bottom), within 20% of the zone width (no minimum) or 15% with a 2-pt minimum (§8).
  Beyond the buffer or on the far side: not a buffer entry. Inside the zone: S0 in every variant.
- Stops (rounded outward to the tick): S0 = 0.25% beyond the far edge; S1 = halfway far edge to midline; S2 = far edge -1 (LONG) / +1 (SHORT).
  Owner example: zone 7186-7226, LONG 7230 -> S0 7168, S1 7196, S2 7185 (synthetic test).
- Trades:
  - (a) Strategy 1 PAPER journal trades. The 4 known bad fills (#659) are listed but not in totals.
  - (b) Tracked not-executed trades (Nov 25-27).
  - (c) Replay: Engine 3 v7 (heldCycles >= 2 and live-gate Engine 4 v8 confirmed, same direction) or v5 (handoff direction qualified on this and the previous check,
    and Engine 4 authorized participation confirmed, not hard-blocked, not opposite). First qualifying check per call episode; entry = price at that check, bars from the next minute.
    Calls during a real trade (or up to 20 min before its entry), or while an earlier call's S0 trade is still open, are dropped (one trade at a time).
    The same call from both engine versions within 30 min counts once.
- Zones: owner NEG zones from the git history of `services/core/data/es-smz-manual-zones.txt` as of each entry (journal/tracked: the zone whose 0.25% stop equals the recorded stop).
  Target zone = next owner zone beyond (journal: the one whose midline is the recorded P2).
- Exits (live rules): P1 = target-zone near edge, or 80% of entry->edge when the midline gap > 80 pts (recomputed for every trade, so the Dec 7 short uses 7236.75, not its recorded 7226);
  halfway-to-P1 breakeven from the next bar; after P1 stop = max(breakeven, 50% of best), tighten only; P2/P3 at the target-zone midline. Stop first when one bar touches stop and target;
  a gap through the stop fills at the open. 3 MES (C1/C2/C3) and 2 MES (C1/C2), $5/pt.
- Bars: completed bars, finest available at each entry: 1m from Nov 30 06:48Z; **before that 5m (from Nov 26) or 10m (from Nov 19): flagged in the Bars column.**
  `?` = a bar gap that is not the market close (Nov 24 21:50 -> Nov 25 00:00 10m data gap).
- "Winners stopped out" = won under S0 but hit the variant's protective stop. "Losers saved" = lost under S0, positive under the variant. Win rate = wins / closed; BE = $0 (halfway breakeven).
- Replay coverage: 6,784 checks, Nov 23 to Dec 8 13:43 AZ. Nov 17-22 snapshots have expired; Nov 23-24 survive only as PR #648 call records without Engine 4
  (used in the sensitivity group only). 87 checks far from every zone were not fetched (cannot be buffer entries). Of 29 confirmed call episodes, 16 were inside the zone.

## Tables

Data as of 12-08 20:51Z (last completed 1m bar). MES $5/pt. Bars: finest available at each entry (1m from 11-30 06:48Z, 5m from 11-26 00:00Z, 10m from 11-19 00:00Z, 15m before). Replay checks read: 2026-11-23 to 2026-12-08 (6784 checks); Engine 4 not readable (snapshots expired) on 2026-11-23, 2026-11-24.

### 3 MES (C1 at P1, C2/C3 at the target-zone midline)

#### Buffer 20% of zone width (owner's number)

| Group | Variant | Trades in buffer | Net $ | Win rate | Winners stopped out | Losers saved | Avg loss | Largest loss | Avg stop (pts) |
|---|---|---|---|---|---|---|---|---|---|
| Real trades: journal (good fills) + tracked | S0 | 0 | $0 | - | - | - | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S1 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S2 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S0 | 3 | $1,525 | 33% (1W 2BE 0L) | - | - | $0 | $0 | 76 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S1 | 3 | $1,525 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 44.92 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S2 | 3 | $1,525 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 58.58 |
| Combined | S0 | 3 | $1,525 | 33% (1W 2BE 0L) | - | - | $0 | $0 | 76 |
| Combined | S1 | 3 | $1,525 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 44.92 |
| Combined | S2 | 3 | $1,525 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 58.58 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S0 | 14 (1 open) | $705 | 38% (5W 5BE 3L) | - | - | -$1,110 | -$1,496 | 65.21 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S1 | 14 (1 open) | $2,081 | 38% (5W 5BE 3L) | 0 | 0 | -$651 | -$956 | 36.13 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S2 | 14 (1 open) | $1,481 | 38% (5W 5BE 3L) | 0 | 0 | -$851 | -$1,241 | 47.75 |

#### Buffer 15% of zone width, min 2 pts (locked §8 rule)

| Group | Variant | Trades in buffer | Net $ | Win rate | Winners stopped out | Losers saved | Avg loss | Largest loss | Avg stop (pts) |
|---|---|---|---|---|---|---|---|---|---|
| Real trades: journal (good fills) + tracked | S0 | 0 | $0 | - | - | - | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S1 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S2 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S0 | 1 | $0 | 0% (0W 1BE 0L) | - | - | $0 | $0 | 75.5 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S1 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 43.75 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S2 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 58 |
| Combined | S0 | 1 | $0 | 0% (0W 1BE 0L) | - | - | $0 | $0 | 75.5 |
| Combined | S1 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 43.75 |
| Combined | S2 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 58 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S0 | 13 (1 open) | -$752 | 33% (4W 5BE 3L) | - | - | -$1,110 | -$1,496 | 65.31 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S1 | 13 (1 open) | $624 | 33% (4W 5BE 3L) | 0 | 0 | -$651 | -$956 | 36.15 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S2 | 13 (1 open) | $24 | 33% (4W 5BE 3L) | 0 | 0 | -$851 | -$1,241 | 47.85 |

### 2 MES (C1 at P1, C2 at the target-zone midline)

#### Buffer 20% of zone width (owner's number)

| Group | Variant | Trades in buffer | Net $ | Win rate | Winners stopped out | Losers saved | Avg loss | Largest loss | Avg stop (pts) |
|---|---|---|---|---|---|---|---|---|---|
| Real trades: journal (good fills) + tracked | S0 | 0 | $0 | - | - | - | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S1 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S2 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S0 | 3 | $954 | 33% (1W 2BE 0L) | - | - | $0 | $0 | 76 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S1 | 3 | $954 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 44.92 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S2 | 3 | $954 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 58.58 |
| Combined | S0 | 3 | $954 | 33% (1W 2BE 0L) | - | - | $0 | $0 | 76 |
| Combined | S1 | 3 | $954 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 44.92 |
| Combined | S2 | 3 | $954 | 33% (1W 2BE 0L) | 0 | 0 | $0 | $0 | 58.58 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S0 | 14 (1 open) | $421 | 38% (5W 5BE 3L) | - | - | -$740 | -$997 | 65.21 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S1 | 14 (1 open) | $1,339 | 38% (5W 5BE 3L) | 0 | 0 | -$434 | -$637 | 36.13 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S2 | 14 (1 open) | $939 | 38% (5W 5BE 3L) | 0 | 0 | -$567 | -$827 | 47.75 |

#### Buffer 15% of zone width, min 2 pts (locked §8 rule)

| Group | Variant | Trades in buffer | Net $ | Win rate | Winners stopped out | Losers saved | Avg loss | Largest loss | Avg stop (pts) |
|---|---|---|---|---|---|---|---|---|---|
| Real trades: journal (good fills) + tracked | S0 | 0 | $0 | - | - | - | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S1 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Real trades: journal (good fills) + tracked | S2 | 0 | $0 | - | 0 | 0 | $0 | $0 | - |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S0 | 1 | $0 | 0% (0W 1BE 0L) | - | - | $0 | $0 | 75.5 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S1 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 43.75 |
| Replay calls (Engine 3 held 2+ checks + Engine 4) | S2 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 58 |
| Combined | S0 | 1 | $0 | 0% (0W 1BE 0L) | - | - | $0 | $0 | 75.5 |
| Combined | S1 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 43.75 |
| Combined | S2 | 1 | $0 | 0% (0W 1BE 0L) | 0 | 0 | $0 | $0 | 58 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S0 | 13 (1 open) | -$464 | 33% (4W 5BE 3L) | - | - | -$740 | -$997 | 65.31 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S1 | 13 (1 open) | $454 | 33% (4W 5BE 3L) | 0 | 0 | -$434 | -$637 | 36.15 |
| Sensitivity: Replay held calls, Engine 4 NOT required | S2 | 13 (1 open) | $54 | 33% (4W 5BE 3L) | 0 | 0 | -$567 | -$827 | 47.85 |

### Real trades line by line (3 MES)

| Trade | Source | Bars | Zone -> target | Where (20% / 15%) | Stops S0 / S1 / S2 (in buffer) | P1 / P2 | S0 $ | S1 $ (20%) | S2 $ (20%) | S1 $ (15%) | S2 $ (15%) | Live journal $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11-25 15:15Z LONG @7021.5 | Tracked (Engine 8 error) | 10m | 7002.75-7040 -> 7145-7205 | INSIDE / INSIDE | 6985 / 7012 / 7001.75 | 7120.25 / 7175 | $2,029 | $2,029 | $2,029 | $2,029 | $2,029 | - |
| 11-25 18:35Z LONG @7175 | Tracked (Engine 8 error) | 10m | 7145-7205 -> 7295.75-7334.5 | INSIDE / INSIDE | 7127 / 7160 / 7144 | 7271.5 / 7315 | $1,883 | $1,883 | $1,883 | $1,883 | $1,883 | - |
| 11-27 12:55Z SHORT @7315.25 | Tracked (Engine 8 error) | 5m | 7295.75-7334.5 -> 7145-7205 | INSIDE / INSIDE | 7353 / 7325 / 7335.5 | 7227.25 / 7175 | $903 | $903 | $903 | $903 | $903 | - |
| 11-30 11:00Z LONG @7315.25 | PAPER journal (bad fill, not in totals) | 1m | 7295.75-7334.5 -> 7398.25-7436 | INSIDE / INSIDE | 7277.5 / 7305.25 / 7294.75 | 7381.5 / 7417 | $0 | $0 | $0 | $0 | $0 | $674 |
| 12-01 03:01Z LONG @7352 | PAPER journal (bad fill, not in totals) | 1m | 7325.25-7378.5 -> 7501.25-7525 | INSIDE / INSIDE | 7306.75 / 7338.5 / 7324.25 | 7471.25 / 7513 | $0 | $0 | $0 | $0 | $0 | $970 |
| 12-02 15:26Z SHORT @7432.75 | PAPER journal (bad fill, not in totals) | 1m | 7420.25-7445.25 -> 7325.25-7378.5 | INSIDE / INSIDE | 7464 / 7439 / 7446.25 | 7389.5 / 7352 | $0 | $0 | $0 | $0 | $0 | $556 |
| 12-03 06:01Z SHORT @7432.75 | PAPER journal (bad fill, not in totals) | 1m | 7420.25-7445.25 -> 7325.25-7378.5 | INSIDE / INSIDE | 7464 / 7439 / 7446.25 | 7389.5 / 7352 | $1,024 | $1,024 | $1,024 | $1,024 | $1,024 | $1,079 |
| 12-04 09:02Z LONG @7344.75 | PAPER journal | 1m | 7325.25-7364.25 -> 7411-7443 | INSIDE / INSIDE | 7306.75 / 7335 / 7324.25 | 7397.75 / 7427 | $0 | $0 | $0 | $0 | $0 | -$570 |
| 12-07 04:35Z SHORT @7279 | PAPER journal | 1m | 7268-7308 -> 7186-7226 | INSIDE / INSIDE | 7326.5 / 7298 / 7309 | 7236.75 / 7206 | $559 | $559 | $559 | $559 | $559 | $920 |

INSIDE = entry between the zone lines (S0 in every variant). Distances in points beyond the near edge. `*` still open (marked to the last close). `?` bar gap that is not the market close.

### Replay calls in the 20% buffer (3 MES)

| Call | Engine | Bars | Zone -> target | Distance (pts) / in 15% band | Stops S0 / S1 / S2 | P1 / P2 | S0 $ | S1 $ | S2 $ | S0 worst (pts) |
|---|---|---|---|---|---|---|---|---|---|---|
| 11-25 09:15Z SHORT @7135.75 | v5 | 10m | 7145-7205 -> 7002.75-7040 | 9.25 / no | 7223.25 / 7190 / 7206 | 7059.25 / 7021.5 | $1,525 | $1,525 | $1,525 | 0.5 |
| 12-01 03:00Z LONG @7382.25 (approval behind journal trade 12-01 03:01Z, bad fill @7352) | v5 | 1m | 7325.25-7378.5 -> 7501.25-7525 | 3.75 / yes | 7306.75 / 7338.5 / 7324.25 | 7477.25 / 7513 | $0 | $0 | $0 | 30.75 |
| 12-04 15:35Z SHORT @7317.75 | v5 | 1m | 7325.25-7364.25 -> 7159.25-7205.75 | 7.5 / no | 7382.75 / 7354.5 / 7365.25 | 7228.25 / 7182.5 | $0 | $0 | $0 | 31.75 |

Replay call filter: 29 held + Engine 4 confirmed call episodes; 16 inside the zone, 5 beyond the 20% buffer or on the far side, 0 same call from the other engine version, 4 during a real trade (or within 20 min before it), 1 while an earlier call's trade was still open (S0), 0 with no target zone, 0 without bars -> 3 in the buffer.

### Sensitivity calls in the 20% buffer (Engine 4 not required, 3 MES)

| Call | Engine | Bars | Zone | Distance / in 15% | Stops S0 / S1 / S2 | S0 $ | S1 $ | S2 $ | S0 worst (pts) |
|---|---|---|---|---|---|---|---|---|---|
| 11-24 01:18Z SHORT @7289 | v5 | 10m | 7295.75-7334.5 | 6.75 / no | 7353 / 7325 / 7335.5 | $1,458 | $1,458 | $1,458 | 2 |
| 11-24 14:54Z LONG @7219.75 | v5 | 10m | 7138-7210.75 | 9 / yes | 7120 / 7156 / 7137 | -$1,496? | -$956 | -$1,241? | 103.5 |
| 11-27 08:54Z LONG @7337 | v5 | 5m | 7295.75-7334.5 | 2.5 / yes | 7277.5 / 7305.25 / 7294.75 | -$892 | -$476 | -$634 | 82 |
| 11-27 16:45Z SHORT @7290.25 | v5 | 5m | 7295.75-7334.5 | 5.5 / yes | 7353 / 7325 / 7335.5 | -$941 | -$521 | -$679 | 63.75 |
| 11-30 15:48Z LONG @7338.5 | v5 | 1m | 7295.75-7334.5 | 4 / yes | 7277.5 / 7305.25 / 7294.75 | $0 | $0 | $0 | 11.5 |
| 12-01 03:00Z LONG @7382.25 (approval behind journal trade 12-01 03:01Z, bad fill @7352) | v5 | 1m | 7325.25-7378.5 | 3.75 / yes | 7306.75 / 7338.5 / 7324.25 | $0 | $0 | $0 | 30.75 |
| 12-03 00:12Z LONG @7378.75 | v5 | 1m | 7325.25-7378.5 | 0.25 / yes | 7306.75 / 7338.5 / 7324.25 | $395 | $395 | $395 | 0 |
| 12-03 15:46Z LONG @7382.75 | v7 | 1m | 7325.25-7378.5 | 4.25 / yes | 7306.75 / 7338.5 / 7324.25 | $335 | $335 | $335 | 7.5 |
| 12-03 16:46Z SHORT @7418.5 | v7 | 1m | 7420.25-7445.25 | 1.75 / yes | 7464 / 7439 / 7446.25 | $0 | $0 | $0 | 13.75 |
| 12-03 21:25Z SHORT @7419.5 | v7 | 1m | 7420.25-7445.25 | 0.75 / yes | 7464 / 7439 / 7446.25 | $839 | $839 | $839 | 2.5 |
| 12-04 15:26Z SHORT @7320 | v7 | 1m | 7325.25-7364.25 | 5.25 / yes | 7382.75 / 7354.5 / 7365.25 | $1,009 | $1,009 | $1,009 | 29.5 |
| 12-08 09:41Z SHORT @7265.75 | v7 | 1m | 7268-7308 | 2.25 / yes | 7326.5 / 7298 / 7309 | $0 | $0 | $0 | 2.75 |
| 12-08 12:57Z SHORT @7262.75 | v5 | 1m | 7268-7308 | 5.25 / yes | 7326.5 / 7298 / 7309 | $0 | $0 | $0 | 1.25 |
| 12-08 15:51Z LONG @7227.75 | v7 | 1m | 7186-7226 | 1.75 / yes | 7168 / 7196 / 7185 | $545* | $545* | $545* | 15 |

Sensitivity filter: 300 held call episodes; 186 inside, 44 beyond the 20% buffer / far side, 11 duplicate engine, 18 during a real trade, 27 overlapping, 0 no target zone, 0 no bars -> 14.
