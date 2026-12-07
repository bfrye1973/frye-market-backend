# Engine 28 Backtester: retest limit orders after a missed move (#645)

Research only (Dec 6 2026). No live code, flag or env change. Scripts: `scripts/research/engine28RetestLimit/`. Summary tables only; no bars, snapshots or journal bodies are committed.

## Read this first (sample-size caveat)
- **Only 6 rule-compliant cases** (1-minute bars, Nov 30 to Dec 6) plus 5 coarse cases (Nov 23–29, 5m/10m bars, not rule-compliant fills) and the Dec 4 counterfactual. Results swing by hundreds of dollars on a single trade. Nothing here is statistically meaningful; it is a description of what would have happened, not a probability.
- Nov 17–22 cannot be replayed: those Replay snapshots have expired (Replay starts Nov 23).
- **Dec 6 is still open** (data to 17:59 AZ): the retest filled at 17:31 AZ and is marked to the last close.
- Cases are replayed independently. Cases 9 and 10 (Dec 3, same zone, 5 h apart) could overlap under "one working order at a time".
- The owner volume rule could not be judged on most cases: before Nov 29 there are no 5m bars for a baseline, and most fills happen within minutes of the departure, before any 5m pullback bar has closed.

## Headline (6 rule-compliant cases, life 2h)
| Variant | Filled | False fills | Wins | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|
| E2T / S-B / T-B (Atlas suggestion), no volume filter | 6 (1 open) | 3 | 2 | $380 | $489 |
| E2T / S-B / T-C (1.5R P1), no volume filter | 5 (1 open) | 0 | 4 | $749 | $1,009 |
| E2T / S-A / T-A, no volume filter | 4 | 2 | 2 | $790 | $1,318 |
| Any price / stop / P1, volume 60, 70 or 80% strict (FADING required at the touch) | **0** | 0 | 0 | $0 | $0 |
| E2T / S-B / T-B, volume 70% lenient (only RISING blocks) | 4 | 2 | 2 | $733 | $1,018 |
| E2T / S-B / T-C, volume 70% lenient | 4 | 0 | 4 | $941 | $1,298 |

E2T = zone edge + 2 ticks. Order life (E2T/S-B/T-B, 3 MES): 1h −$76, 2h +$489, end of session −$365 ("session" ends at the 15:00 AZ halt, so it can be shorter than 2h late in the day).
Session split (E2T/S-B/T-B, 2h, no filter): overnight 3 filled, 1 false fill, $244 (2 MES) / $325 (3 MES); day 3 filled, 2 false fills, $136 / $164.

Dec 4 (counterfactual, the +50 runner): the retest never came back inside 2h (expired at every price except edge + 2 pts, which filled at 04:28 AZ and was stopped). With end-of-session life it filled at 07:00 AZ after the high and was stopped. The retest would not have caught this move.
Dec 6: room check skips T-A for every price and stop (0.76–1.18R). S-B + T-B passes (1.95R at 7308.5). Filled 17:31 AZ, open at −19.25 per contract at 17:59 AZ. With the volume filter it does not fill (pullback volume ratio 0.74 at 17:00 AZ: not fading at 70%).

## Generated report
## Retest limit orders after a missed move: replay (#645, Dec 6 2026)

Data: Replay checks Nov 23 to Dec 6 (Nov 17–22 snapshots have expired). Engine 3 v5 checks: 2888; v7 shadow checks: 1451 (v7 from 12-02 12:42 AZ; v5 used before that). Bars to 12-06 17:59 AZ. 1m bars exist from Nov 29 23:48 AZ; earlier cases run on 5m/10m bars and are marked **coarse** (not rule-compliant fills, shown apart). MES $5/pt.

Rules as built: arm at the first closed bar that closes beyond zone + buffer in the call direction after the call held 2 checks (no 10m close back beyond the midline first). Kill = Engine 22 wave end from v7 when on the right side, else the midline; S-A = kill − 2 pts; S-B = midline − 3 pts (mirror for shorts). P2 = next-zone midline, or the zone after when P1 is already the next-zone midline. Fill = closed bar trades through the limit (1m bars). A stop touched inside the fill bar counts as a stop. Stop first when stop and target share a bar. Volume: 5m time-of-day relative volume (same 5m UTC slot, up to 10 prior sessions, min 3); RISING on any closed 5m bar after arm cancels; at the touch it must be FADING, UNKNOWN does not fill.

### Cases

| # | Armed at | Session | Side | Zone | Engine 3 | Kill | Bars | Note |
|---|---|---|---|---|---|---|---|---|
| 1 | 11-23 07:50 AZ | day | LONG | 7138–7210.75 | v5, held 5 | 7174.5 (midline) | 10m (coarse) |  |
| 2 | 11-24 08:00 AZ | day | LONG | 7138–7210.75 | v5, held 2 | 7174.5 (midline) | 10m (coarse) | zone from the previous owner file (engine had not picked up the edit) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7145–7205 | v5, held 3 | 7175 (midline) | 10m (coarse) |  |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7145–7205 | v5, held 6 | 7175 (midline) | 10m (coarse) |  |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7295.75–7334.5 | v5, held 3 | 7315.25 (midline) | 5m (coarse) |  |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7420.25–7445.25 | v5, held 2 | 7432.75 (midline) | 1m |  |
| 7 | 12-02 07:21 AZ | day | SHORT | 7420.25–7445.25 | v5, held 2 | 7432.75 (midline) | 1m |  |
| 8 | 12-03 08:29 AZ | day | LONG | 7325.25–7378.5 | v7, held 10 | 7352 (midline) | 1m |  |
| 9 | 12-03 09:53 AZ | day | SHORT | 7420.25–7445.25 | v7, held 3 | 7432.75 (midline) | 1m |  |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7420.25–7445.25 | v7, held 3 | 7432.75 (midline) | 1m |  |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7325.25–7364.25 | v7, held 43 | 7318 (wave end) | 1m | counterfactual: a real entry existed |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7268–7308 | v7, held 9 | 7278.75 (wave end) | 1m |  |

### Summary per variant (1m cases, Dec 4 counterfactual excluded)

#### Price × stop × P1, life 2h, no volume filter

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| EDGE/S-A/T-A/2h/noVol | 6 | 6 | 4 | 4 | 2 | 2 | +269.5 | $810 | $1,348 |
| EDGE/S-A/T-B/2h/noVol | 6 | 6 | 5 | 5 | 3 | 2 | +171 | $625 | $855 |
| EDGE/S-A/T-C/2h/noVol | 6 | 6 | 6 | 5 (1 open) | 0 | 4 | +192.25 | $704 | $961 |
| EDGE/S-B/T-A/2h/noVol | 6 | 6 | 4 | 4 | 2 | 2 | +263.5 | $790 | $1,318 |
| EDGE/S-B/T-B/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 3 | 2 | +105.75 | $408 | $529 |
| EDGE/S-B/T-C/2h/noVol | 6 | 6 | 6 | 5 (1 open) | 0 | 4 | +202.25 | $744 | $1,011 |
| E2T/S-A/T-A/2h/noVol | 6 | 6 | 4 | 4 | 2 | 2 | +263.5 | $790 | $1,318 |
| E2T/S-A/T-B/2h/noVol | 6 | 6 | 5 | 5 | 3 | 2 | +164.5 | $603 | $823 |
| E2T/S-A/T-C/2h/noVol | 6 | 6 | 6 | 5 (1 open) | 0 | 4 | +195.75 | $719 | $979 |
| E2T/S-B/T-A/2h/noVol | 6 | 6 | 4 | 4 | 2 | 2 | +257.5 | $770 | $1,288 |
| E2T/S-B/T-B/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 3 | 2 | +97.75 | $380 | $489 |
| E2T/S-B/T-C/2h/noVol | 6 | 6 | 6 | 5 (1 open) | 0 | 4 | +201.75 | $749 | $1,009 |
| E2P/S-A/T-A/2h/noVol | 6 | 6 | 4 | 4 | 2 | 2 | +245.5 | $730 | $1,228 |
| E2P/S-A/T-B/2h/noVol | 6 | 6 | 5 | 5 | 3 | 2 | +145 | $535 | $725 |
| E2P/S-A/T-C/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 0 | 5 | +462 | $1,465 | $2,310 |
| E2P/S-B/T-A/2h/noVol | 6 | 6 | 4 | 4 | 2 | 2 | +239.5 | $710 | $1,198 |
| E2P/S-B/T-B/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 3 | 2 | +73.75 | $298 | $369 |
| E2P/S-B/T-C/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 1 | 4 | +365.75 | $1,134 | $1,829 |
| POC/S-A/T-A/2h/noVol | 6 | 6 | 4 | 3 | 1 | 2 | +291.25 | $883 | $1,456 |
| POC/S-A/T-B/2h/noVol | 6 | 6 | 5 | 4 | 2 | 2 | +195.75 | $705 | $979 |
| POC/S-A/T-C/2h/noVol | 6 | 6 | 2 | 2 (1 open) | 0 | 1 | +24 | $106 | $120 |
| POC/S-B/T-A/2h/noVol | 6 | 6 | 4 | 3 | 1 | 2 | +288.25 | $873 | $1,441 |
| POC/S-B/T-B/2h/noVol | 6 | 6 | 5 | 4 | 2 | 2 | +189.75 | $685 | $949 |
| POC/S-B/T-C/2h/noVol | 6 | 6 | 2 | 2 (1 open) | 0 | 1 | +25.5 | $114 | $128 |

#### Price × stop × P1, life 2h, volume filter 70%

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| EDGE/S-A/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| EDGE/S-A/T-B/2h/vol70 | 6 | 6 | 5 | 0 | 0 | 0 | 0 | $0 | $0 |
| EDGE/S-A/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| EDGE/S-B/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| EDGE/S-B/T-B/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| EDGE/S-B/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-B/2h/vol70 | 6 | 6 | 5 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2P/S-A/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2P/S-A/T-B/2h/vol70 | 6 | 6 | 5 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2P/S-A/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2P/S-B/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2P/S-B/T-B/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2P/S-B/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| POC/S-A/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| POC/S-A/T-B/2h/vol70 | 6 | 6 | 5 | 0 | 0 | 0 | 0 | $0 | $0 |
| POC/S-A/T-C/2h/vol70 | 6 | 6 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |
| POC/S-B/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| POC/S-B/T-B/2h/vol70 | 6 | 6 | 5 | 0 | 0 | 0 | 0 | $0 | $0 |
| POC/S-B/T-C/2h/vol70 | 6 | 6 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |

#### Order life (E2T, S-B, T-B)

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| E2T/S-B/T-B/1h/noVol | 6 | 6 | 6 | 4 | 3 | 1 | -15.25 | -$24 | -$76 |
| E2T/S-B/T-B/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 3 | 2 | +97.75 | $380 | $489 |
| E2T/S-B/T-B/SESSION/noVol | 6 | 6 | 6 | 5 (1 open) | 3 | 1 | -73 | -$216 | -$365 |

#### Volume filter 60 / 70 / 80% vs none (E2T, S-B, T-B, 2h)

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| E2T/S-B/T-B/2h/noVol | 6 | 6 | 6 | 6 (1 open) | 3 | 2 | +97.75 | $380 | $489 |
| E2T/S-B/T-B/2h/vol60 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/vol80 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/vol70L | 6 | 6 | 6 | 4 | 2 | 2 | +203.5 | $733 | $1,018 |

#### Volume filter 70% strict vs lenient (only RISING blocks), all stops/P1, E2T, 2h

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| E2T/S-A/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-A/2h/vol70L | 6 | 6 | 4 | 3 | 1 | 2 | +308.5 | $940 | $1,543 |
| E2T/S-A/T-B/2h/vol70 | 6 | 6 | 5 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-B/2h/vol70L | 6 | 6 | 5 | 4 | 2 | 2 | +209.5 | $753 | $1,048 |
| E2T/S-A/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-C/2h/vol70L | 6 | 6 | 6 | 4 | 0 | 4 | +253.5 | $911 | $1,268 |
| E2T/S-B/T-A/2h/vol70 | 6 | 6 | 4 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-A/2h/vol70L | 6 | 6 | 4 | 3 | 1 | 2 | +305.5 | $930 | $1,528 |
| E2T/S-B/T-B/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/vol70L | 6 | 6 | 6 | 4 | 2 | 2 | +203.5 | $733 | $1,018 |
| E2T/S-B/T-C/2h/vol70 | 6 | 6 | 6 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-C/2h/vol70L | 6 | 6 | 6 | 4 | 0 | 4 | +259.5 | $941 | $1,298 |

### Overnight vs day session (E2T, life 2h; no filter and 70%)

#### overnight

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| E2T/S-A/T-A/2h/noVol | 3 | 3 | 2 | 2 | 1 | 1 | +131.75 | $395 | $659 |
| E2T/S-A/T-A/2h/vol70 | 3 | 3 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-B/2h/noVol | 3 | 3 | 2 | 2 | 1 | 1 | +125.75 | $446 | $629 |
| E2T/S-A/T-B/2h/vol70 | 3 | 3 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-C/2h/noVol | 3 | 3 | 3 | 3 (1 open) | 0 | 2 | +50.75 | $191 | $254 |
| E2T/S-A/T-C/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-A/2h/noVol | 3 | 3 | 2 | 2 | 1 | 1 | +128.75 | $385 | $644 |
| E2T/S-B/T-A/2h/vol70 | 3 | 3 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/noVol | 3 | 3 | 3 | 3 (1 open) | 1 | 1 | +65 | $244 | $325 |
| E2T/S-B/T-B/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-C/2h/noVol | 3 | 3 | 3 | 3 (1 open) | 0 | 2 | +53.75 | $206 | $269 |
| E2T/S-B/T-C/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |

#### day

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| E2T/S-A/T-A/2h/noVol | 3 | 3 | 2 | 2 | 1 | 1 | +131.75 | $395 | $659 |
| E2T/S-A/T-A/2h/vol70 | 3 | 3 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-B/2h/noVol | 3 | 3 | 3 | 3 | 2 | 1 | +38.75 | $156 | $194 |
| E2T/S-A/T-B/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-C/2h/noVol | 3 | 3 | 3 | 2 | 0 | 2 | +145 | $528 | $725 |
| E2T/S-A/T-C/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-A/2h/noVol | 3 | 3 | 2 | 2 | 1 | 1 | +128.75 | $385 | $644 |
| E2T/S-B/T-A/2h/vol70 | 3 | 3 | 2 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/noVol | 3 | 3 | 3 | 3 | 2 | 1 | +32.75 | $136 | $164 |
| E2T/S-B/T-B/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-C/2h/noVol | 3 | 3 | 3 | 2 | 0 | 2 | +148 | $543 | $740 |
| E2T/S-B/T-C/2h/vol70 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | $0 | $0 |

### All cases including coarse (pre-Nov 30) and the Dec 4 counterfactual (E2T, 2h)

#### All

| Variant (price / stop / P1 / life / volume) | Cases | Armed | Room ≥ 1.5R | Filled | False fills | Wins | Net pts (3 MES) | Net $ 2 MES | Net $ 3 MES |
|---|---|---|---|---|---|---|---|---|---|
| E2T/S-A/T-A/2h/noVol | 12 | 12 | 9 | 7 | 3 | 4 | +470 | $1,579 | $2,350 |
| E2T/S-A/T-A/2h/vol70 | 12 | 12 | 9 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-B/2h/noVol | 12 | 12 | 10 | 8 | 5 | 3 | +107.75 | $473 | $539 |
| E2T/S-A/T-B/2h/vol70 | 12 | 12 | 10 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-A/T-C/2h/noVol | 12 | 12 | 12 | 8 (1 open) | 1 | 6 | +312 | $1,140 | $1,560 |
| E2T/S-A/T-C/2h/vol70 | 12 | 12 | 12 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-A/2h/noVol | 12 | 12 | 10 | 7 | 3 | 4 | +461 | $1,549 | $2,305 |
| E2T/S-B/T-A/2h/vol70 | 12 | 12 | 10 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-B/2h/noVol | 12 | 12 | 12 | 9 (1 open) | 5 | 3 | +35 | $230 | $175 |
| E2T/S-B/T-B/2h/vol70 | 12 | 12 | 12 | 0 | 0 | 0 | 0 | $0 | $0 |
| E2T/S-B/T-C/2h/noVol | 12 | 12 | 12 | 8 (1 open) | 1 | 6 | +318 | $1,175 | $1,590 |
| E2T/S-B/T-C/2h/vol70 | 12 | 12 | 12 | 0 | 0 | 0 | 0 | $0 | $0 |

### Per case (E2T, life 2h)

| # | Armed at | Session | Side | Limit | Stop / P1 variant | Armed? | Filled? | Result pts/contract | $ 2 MES | $ 3 MES | With vol 70% |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 11-23 07:50 AZ | day | LONG | 7211.25 | S-A / T-A | yes | yes 11-23 08:00 AZ | +62.17 | $678 | $933 | no fill (VOLUME_UNKNOWN) |
| 1 | 11-23 07:50 AZ | day | LONG | 7211.25 | S-A / T-B | yes | yes 11-23 08:00 AZ | -38.75 false fill | -$387 | -$581 | no fill (VOLUME_UNKNOWN) |
| 1 | 11-23 07:50 AZ | day | LONG | 7211.25 | S-A / T-C | yes | yes 11-23 08:00 AZ | +53.42 | $546 | $801 | no fill (VOLUME_UNKNOWN) |
| 1 | 11-23 07:50 AZ | day | LONG | 7211.25 | S-B / T-A | yes | yes 11-23 08:00 AZ | +62.17 | $678 | $933 | no fill (VOLUME_UNKNOWN) |
| 1 | 11-23 07:50 AZ | day | LONG | 7211.25 | S-B / T-B | yes | yes 11-23 08:00 AZ | -39.75 false fill | -$397 | -$596 | no fill (VOLUME_UNKNOWN) |
| 1 | 11-23 07:50 AZ | day | LONG | 7211.25 | S-B / T-C | yes | yes 11-23 08:00 AZ | +53.92 | $554 | $809 | no fill (VOLUME_UNKNOWN) |
| 2 | 11-24 08:00 AZ | day | LONG | 7211.25 | S-A / T-A | yes | yes 11-24 08:10 AZ | -38.75 false fill | -$387 | -$581 | no fill (VOLUME_UNKNOWN) |
| 2 | 11-24 08:00 AZ | day | LONG | 7211.25 | S-A / T-B | yes | yes 11-24 08:10 AZ | -38.75 false fill | -$387 | -$581 | no fill (VOLUME_UNKNOWN) |
| 2 | 11-24 08:00 AZ | day | LONG | 7211.25 | S-A / T-C | yes | yes 11-24 08:10 AZ | -38.75 false fill | -$387 | -$581 | no fill (VOLUME_UNKNOWN) |
| 2 | 11-24 08:00 AZ | day | LONG | 7211.25 | S-B / T-A | yes | yes 11-24 08:10 AZ | -39.75 false fill | -$397 | -$596 | no fill (VOLUME_UNKNOWN) |
| 2 | 11-24 08:00 AZ | day | LONG | 7211.25 | S-B / T-B | yes | yes 11-24 08:10 AZ | -39.75 false fill | -$397 | -$596 | no fill (VOLUME_UNKNOWN) |
| 2 | 11-24 08:00 AZ | day | LONG | 7211.25 | S-B / T-C | yes | yes 11-24 08:10 AZ | -39.75 false fill | -$397 | -$596 | no fill (VOLUME_UNKNOWN) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7205.5 | S-A / T-A | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7205.5 | S-A / T-B | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7205.5 | S-A / T-C | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7205.5 | S-B / T-A | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7205.5 | S-B / T-B | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 3 | 11-24 14:30 AZ | overnight | LONG | 7205.5 | S-B / T-C | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7144.5 | S-A / T-A | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7144.5 | S-A / T-B | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7144.5 | S-A / T-C | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7144.5 | S-B / T-A | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7144.5 | S-B / T-B | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 4 | 11-25 02:20 AZ | overnight | SHORT | 7144.5 | S-B / T-C | yes | no (EXPIRED) | - | - | - | no fill (EXPIRED) |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7335 | S-A / T-A | yes | yes 11-29 17:35 AZ | +45.42 | $499 | $681 | no fill (VOLUME_UNKNOWN) |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7335 | S-A / T-B | yes | yes 11-29 17:35 AZ | +58.58 | $645 | $879 | no fill (VOLUME_UNKNOWN) |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7335 | S-A / T-C | yes | yes 11-29 17:35 AZ | +24.08 | $263 | $361 | no fill (VOLUME_UNKNOWN) |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7335 | S-B / T-A | yes | yes 11-29 17:35 AZ | +45.42 | $499 | $681 | no fill (VOLUME_UNKNOWN) |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7335 | S-B / T-B | yes | yes 11-29 17:35 AZ | +58.58 | $645 | $879 | no fill (VOLUME_UNKNOWN) |
| 5 | 11-29 16:55 AZ | overnight | LONG | 7335 | S-B / T-C | yes | yes 11-29 17:35 AZ | +24.58 | $270 | $369 | no fill (VOLUME_UNKNOWN) |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7419.75 | S-A / T-A | yes | yes 12-01 14:26 AZ | -15 false fill | -$150 | -$225 | no fill (VOLUME_UNKNOWN) |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7419.75 | S-A / T-B | yes | yes 12-01 14:26 AZ | -15 false fill | -$150 | -$225 | no fill (VOLUME_UNKNOWN) |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7419.75 | S-A / T-C | yes | yes 12-01 14:26 AZ | +20.5 | $210 | $308 | no fill (VOLUME_UNKNOWN) |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7419.75 | S-B / T-A | yes | yes 12-01 14:26 AZ | -16 false fill | -$160 | -$240 | no fill (VOLUME_UNKNOWN) |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7419.75 | S-B / T-B | yes | yes 12-01 14:26 AZ | -16 false fill | -$160 | -$240 | no fill (VOLUME_UNKNOWN) |
| 6 | 12-01 14:11 AZ | overnight | SHORT | 7419.75 | S-B / T-C | yes | yes 12-01 14:26 AZ | +21 | $218 | $315 | no fill (VOLUME_UNKNOWN) |
| 7 | 12-02 07:21 AZ | day | SHORT | 7419.75 | S-A / T-A | yes | yes 12-02 07:48 AZ | -15 false fill | -$150 | -$225 | no fill (VOLUME_RISING) |
| 7 | 12-02 07:21 AZ | day | SHORT | 7419.75 | S-A / T-B | yes | yes 12-02 07:48 AZ | -15 false fill | -$150 | -$225 | no fill (VOLUME_RISING) |
| 7 | 12-02 07:21 AZ | day | SHORT | 7419.75 | S-A / T-C | yes | no (TARGET_FIRST) | - | - | - | no fill (VOLUME_RISING) |
| 7 | 12-02 07:21 AZ | day | SHORT | 7419.75 | S-B / T-A | yes | yes 12-02 07:48 AZ | -16 false fill | -$160 | -$240 | no fill (VOLUME_RISING) |
| 7 | 12-02 07:21 AZ | day | SHORT | 7419.75 | S-B / T-B | yes | yes 12-02 07:48 AZ | -16 false fill | -$160 | -$240 | no fill (VOLUME_RISING) |
| 7 | 12-02 07:21 AZ | day | SHORT | 7419.75 | S-B / T-C | yes | no (TARGET_FIRST) | - | - | - | no fill (VOLUME_RISING) |
| 8 | 12-03 08:29 AZ | day | LONG | 7379 | S-A / T-A | skipped: room 1.42R < 1.5R | - | - | - | - | skipped (room 1.42R < 1.5R) |
| 8 | 12-03 08:29 AZ | day | LONG | 7379 | S-A / T-B | yes | yes 12-03 08:38 AZ | -29 false fill | -$290 | -$435 | no fill (VOLUME_UNKNOWN) |
| 8 | 12-03 08:29 AZ | day | LONG | 7379 | S-A / T-C | yes | yes 12-03 08:38 AZ | +32.33 | $351 | $485 | no fill (VOLUME_UNKNOWN) |
| 8 | 12-03 08:29 AZ | day | LONG | 7379 | S-B / T-A | skipped: room 1.38R < 1.5R | - | - | - | - | skipped (room 1.38R < 1.5R) |
| 8 | 12-03 08:29 AZ | day | LONG | 7379 | S-B / T-B | yes | yes 12-03 08:38 AZ | -30 false fill | -$300 | -$450 | no fill (VOLUME_UNKNOWN) |
| 8 | 12-03 08:29 AZ | day | LONG | 7379 | S-B / T-C | yes | yes 12-03 08:38 AZ | +32.83 | $359 | $493 | no fill (VOLUME_UNKNOWN) |
| 9 | 12-03 09:53 AZ | day | SHORT | 7419.75 | S-A / T-A | yes | yes 12-03 09:57 AZ | +58.92 | $545 | $884 | no fill (VOLUME_UNKNOWN) |
| 9 | 12-03 09:53 AZ | day | SHORT | 7419.75 | S-A / T-B | yes | yes 12-03 09:57 AZ | +56.92 | $596 | $854 | no fill (VOLUME_UNKNOWN) |
| 9 | 12-03 09:53 AZ | day | SHORT | 7419.75 | S-A / T-C | yes | yes 12-03 09:57 AZ | +16 | $176 | $240 | no fill (VOLUME_UNKNOWN) |
| 9 | 12-03 09:53 AZ | day | SHORT | 7419.75 | S-B / T-A | yes | yes 12-03 09:57 AZ | +58.92 | $545 | $884 | no fill (VOLUME_UNKNOWN) |
| 9 | 12-03 09:53 AZ | day | SHORT | 7419.75 | S-B / T-B | yes | yes 12-03 09:57 AZ | +56.92 | $596 | $854 | no fill (VOLUME_UNKNOWN) |
| 9 | 12-03 09:53 AZ | day | SHORT | 7419.75 | S-B / T-C | yes | yes 12-03 09:57 AZ | +16.5 | $184 | $248 | no fill (VOLUME_UNKNOWN) |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7419.75 | S-A / T-A | yes | yes 12-03 16:02 AZ | +58.92 | $545 | $884 | no fill (VOLUME_UNKNOWN) |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7419.75 | S-A / T-B | yes | yes 12-03 16:02 AZ | +56.92 | $596 | $854 | no fill (VOLUME_UNKNOWN) |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7419.75 | S-A / T-C | yes | yes 12-03 16:02 AZ | +15.67 | $174 | $235 | no fill (VOLUME_UNKNOWN) |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7419.75 | S-B / T-A | yes | yes 12-03 16:02 AZ | +58.92 | $545 | $884 | no fill (VOLUME_UNKNOWN) |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7419.75 | S-B / T-B | yes | yes 12-03 16:02 AZ | +56.92 | $596 | $854 | no fill (VOLUME_UNKNOWN) |
| 10 | 12-03 14:42 AZ | overnight | SHORT | 7419.75 | S-B / T-C | yes | yes 12-03 16:02 AZ | +16.17 | $181 | $243 | no fill (VOLUME_UNKNOWN) |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7364.75 | S-A / T-A | skipped: room 0.95R < 1.5R | - | - | - | - | skipped (room 0.95R < 1.5R) |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7364.75 | S-A / T-B | skipped: room 1.28R < 1.5R | - | - | - | - | skipped (room 1.28R < 1.5R) |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7364.75 | S-A / T-C | yes | no (EXPIRED) | - | - | - | no fill (VOLUME_RISING) |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7364.75 | S-B / T-A | yes | no (EXPIRED) | - | - | - | no fill (VOLUME_RISING) |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7364.75 | S-B / T-B | yes | no (EXPIRED) | - | - | - | no fill (VOLUME_RISING) |
| 11 | 12-04 04:13 AZ | overnight | LONG | 7364.75 | S-B / T-C | yes | no (EXPIRED) | - | - | - | no fill (VOLUME_RISING) |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7308.5 | S-A / T-A | skipped: room 0.84R < 1.5R | - | - | - | - | skipped (room 0.84R < 1.5R) |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7308.5 | S-A / T-B | skipped: room 1.44R < 1.5R | - | - | - | - | skipped (room 1.44R < 1.5R) |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7308.5 | S-A / T-C | yes | yes 12-06 17:31 AZ | -19.25 open | -$192 | -$289 | no fill (VOLUME_RISING) |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7308.5 | S-B / T-A | skipped: room 1.14R < 1.5R | - | - | - | - | skipped (room 1.14R < 1.5R) |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7308.5 | S-B / T-B | yes | yes 12-06 17:31 AZ | -19.25 open | -$192 | -$289 | no fill (VOLUME_RISING) |
| 12 | 12-06 16:18 AZ | overnight | LONG | 7308.5 | S-B / T-C | yes | yes 12-06 17:31 AZ | -19.25 open | -$192 | -$289 | no fill (VOLUME_RISING) |

### Dec 4 line by line

**Case 11: LONG zone 7325.25–7364.25 (midline 7344.75, buffer 5.85), Engine 3 v7 held 43 checks from 12-04 03:22 AZ; left at 12-04 04:13 AZ (close 7370.5); kill 7318 (wave end); next zone 7411–7443; POC 7362.5; counterfactual (the real Strategy 1 entry existed).**

| Price | Stop | P1 | Limit | Stop px | Risk | P1 px | Room | Life 1h | Life 2h | Life session | 2h + volume 70% |
|---|---|---|---|---|---|---|---|---|---|---|---|
| EDGE | S-A | T-A | 7364.25 | 7316 | 48.25 | 7411 | 0.97R | skip: room 0.97R < 1.5R | skip: room 0.97R < 1.5R | skip: room 0.97R < 1.5R | skip: room 0.97R < 1.5R |
| EDGE | S-A | T-B | 7364.25 | 7316 | 48.25 | 7427 | 1.30R | skip: room 1.30R < 1.5R | skip: room 1.30R < 1.5R | skip: room 1.30R < 1.5R | skip: room 1.30R < 1.5R |
| EDGE | S-A | T-C | 7364.25 | 7316 | 48.25 | 7436.75 | 1.50R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7316; -48.25/contract, -$482 (2 MES), -$724 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| EDGE | S-B | T-A | 7364.25 | 7341.75 | 22.5 | 7411 | 2.08R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -22.5/contract, -$225 (2 MES), -$337 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| EDGE | S-B | T-B | 7364.25 | 7341.75 | 22.5 | 7427 | 2.79R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -22.5/contract, -$225 (2 MES), -$337 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| EDGE | S-B | T-C | 7364.25 | 7341.75 | 22.5 | 7398 | 1.50R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -22.5/contract, -$225 (2 MES), -$337 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| E2T | S-A | T-A | 7364.75 | 7316 | 48.75 | 7411 | 0.95R | skip: room 0.95R < 1.5R | skip: room 0.95R < 1.5R | skip: room 0.95R < 1.5R | skip: room 0.95R < 1.5R |
| E2T | S-A | T-B | 7364.75 | 7316 | 48.75 | 7427 | 1.28R | skip: room 1.28R < 1.5R | skip: room 1.28R < 1.5R | skip: room 1.28R < 1.5R | skip: room 1.28R < 1.5R |
| E2T | S-A | T-C | 7364.75 | 7316 | 48.75 | 7438 | 1.50R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7316; -48.75/contract, -$487 (2 MES), -$731 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| E2T | S-B | T-A | 7364.75 | 7341.75 | 23 | 7411 | 2.01R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -23/contract, -$230 (2 MES), -$345 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| E2T | S-B | T-B | 7364.75 | 7341.75 | 23 | 7427 | 2.71R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -23/contract, -$230 (2 MES), -$345 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| E2T | S-B | T-C | 7364.75 | 7341.75 | 23 | 7399.25 | 1.50R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -23/contract, -$230 (2 MES), -$345 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| E2P | S-A | T-A | 7366.25 | 7316 | 50.25 | 7411 | 0.89R | skip: room 0.89R < 1.5R | skip: room 0.89R < 1.5R | skip: room 0.89R < 1.5R | skip: room 0.89R < 1.5R |
| E2P | S-A | T-B | 7366.25 | 7316 | 50.25 | 7427 | 1.21R | skip: room 1.21R < 1.5R | skip: room 1.21R < 1.5R | skip: room 1.21R < 1.5R | skip: room 1.21R < 1.5R |
| E2P | S-A | T-C | 7366.25 | 7316 | 50.25 | 7441.75 | 1.50R | filled 12-04 04:28 AZ; 3× STOP 7316; -50.25/contract, -$502 (2 MES), -$754 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7316; -50.25/contract, -$502 (2 MES), -$754 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7316; -50.25/contract, -$502 (2 MES), -$754 (3 MES) | no fill: VOLUME_UNKNOWN 12-04 04:28 AZ |
| E2P | S-B | T-A | 7366.25 | 7341.75 | 24.5 | 7411 | 1.83R | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | no fill: VOLUME_UNKNOWN 12-04 04:28 AZ |
| E2P | S-B | T-B | 7366.25 | 7341.75 | 24.5 | 7427 | 2.48R | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | no fill: VOLUME_UNKNOWN 12-04 04:28 AZ |
| E2P | S-B | T-C | 7366.25 | 7341.75 | 24.5 | 7403 | 1.50R | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | filled 12-04 04:28 AZ; 3× STOP 7341.75; -24.5/contract, -$245 (2 MES), -$367 (3 MES) | no fill: VOLUME_UNKNOWN 12-04 04:28 AZ |
| POC | S-A | T-A | 7362.5 | 7316 | 46.5 | 7411 | 1.04R | skip: room 1.04R < 1.5R | skip: room 1.04R < 1.5R | skip: room 1.04R < 1.5R | skip: room 1.04R < 1.5R |
| POC | S-A | T-B | 7362.5 | 7316 | 46.5 | 7427 | 1.39R | skip: room 1.39R < 1.5R | skip: room 1.39R < 1.5R | skip: room 1.39R < 1.5R | skip: room 1.39R < 1.5R |
| POC | S-A | T-C | 7362.5 | 7316 | 46.5 | 7432.25 | 1.50R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7316; -46.5/contract, -$465 (2 MES), -$697 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| POC | S-B | T-A | 7362.5 | 7341.75 | 20.75 | 7411 | 2.34R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -20.75/contract, -$207 (2 MES), -$311 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| POC | S-B | T-B | 7362.5 | 7341.75 | 20.75 | 7427 | 3.11R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | filled 12-04 07:00 AZ; 3× STOP 7341.75; -20.75/contract, -$207 (2 MES), -$311 (3 MES) | no fill: VOLUME_RISING 12-04 04:30 AZ |
| POC | S-B | T-C | 7362.5 | 7341.75 | 20.75 | 7393.75 | 1.51R | no fill: EXPIRED 12-04 05:13 AZ | no fill: EXPIRED 12-04 06:13 AZ | no fill: TARGET_FIRST 12-04 06:31 AZ | no fill: VOLUME_RISING 12-04 04:30 AZ |

### Dec 6 line by line

**Case 12: LONG zone 7268–7308 (midline 7288, buffer 6), Engine 3 v7 held 9 checks from 12-06 16:11 AZ; left at 12-06 16:18 AZ (close 7317); kill 7278.75 (wave end); next zone 7335.25–7373.25; POC 7313.5.**

| Price | Stop | P1 | Limit | Stop px | Risk | P1 px | Room | Life 1h | Life 2h | Life session | 2h + volume 70% |
|---|---|---|---|---|---|---|---|---|---|---|---|
| EDGE | S-A | T-A | 7308 | 7276.75 | 31.25 | 7335.25 | 0.87R | skip: room 0.87R < 1.5R | skip: room 0.87R < 1.5R | skip: room 0.87R < 1.5R | skip: room 0.87R < 1.5R |
| EDGE | S-A | T-B | 7308 | 7276.75 | 31.25 | 7354.25 | 1.48R | skip: room 1.48R < 1.5R | skip: room 1.48R < 1.5R | skip: room 1.48R < 1.5R | skip: room 1.48R < 1.5R |
| EDGE | S-A | T-C | 7308 | 7276.75 | 31.25 | 7355 | 1.50R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:32 AZ; 3× OPEN_MARK 7289.25; -18.75/contract, -$187 (2 MES), -$281 (3 MES), open (marked) | filled 12-06 17:32 AZ; 3× OPEN_MARK 7289.25; -18.75/contract, -$187 (2 MES), -$281 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| EDGE | S-B | T-A | 7308 | 7285 | 23 | 7335.25 | 1.18R | skip: room 1.18R < 1.5R | skip: room 1.18R < 1.5R | skip: room 1.18R < 1.5R | skip: room 1.18R < 1.5R |
| EDGE | S-B | T-B | 7308 | 7285 | 23 | 7354.25 | 2.01R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:32 AZ; 3× OPEN_MARK 7289.25; -18.75/contract, -$187 (2 MES), -$281 (3 MES), open (marked) | filled 12-06 17:32 AZ; 3× OPEN_MARK 7289.25; -18.75/contract, -$187 (2 MES), -$281 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| EDGE | S-B | T-C | 7308 | 7285 | 23 | 7342.5 | 1.50R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:32 AZ; 3× OPEN_MARK 7289.25; -18.75/contract, -$187 (2 MES), -$281 (3 MES), open (marked) | filled 12-06 17:32 AZ; 3× OPEN_MARK 7289.25; -18.75/contract, -$187 (2 MES), -$281 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| E2T | S-A | T-A | 7308.5 | 7276.75 | 31.75 | 7335.25 | 0.84R | skip: room 0.84R < 1.5R | skip: room 0.84R < 1.5R | skip: room 0.84R < 1.5R | skip: room 0.84R < 1.5R |
| E2T | S-A | T-B | 7308.5 | 7276.75 | 31.75 | 7354.25 | 1.44R | skip: room 1.44R < 1.5R | skip: room 1.44R < 1.5R | skip: room 1.44R < 1.5R | skip: room 1.44R < 1.5R |
| E2T | S-A | T-C | 7308.5 | 7276.75 | 31.75 | 7356.25 | 1.50R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:31 AZ; 3× OPEN_MARK 7289.25; -19.25/contract, -$192 (2 MES), -$289 (3 MES), open (marked) | filled 12-06 17:31 AZ; 3× OPEN_MARK 7289.25; -19.25/contract, -$192 (2 MES), -$289 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| E2T | S-B | T-A | 7308.5 | 7285 | 23.5 | 7335.25 | 1.14R | skip: room 1.14R < 1.5R | skip: room 1.14R < 1.5R | skip: room 1.14R < 1.5R | skip: room 1.14R < 1.5R |
| E2T | S-B | T-B | 7308.5 | 7285 | 23.5 | 7354.25 | 1.95R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:31 AZ; 3× OPEN_MARK 7289.25; -19.25/contract, -$192 (2 MES), -$289 (3 MES), open (marked) | filled 12-06 17:31 AZ; 3× OPEN_MARK 7289.25; -19.25/contract, -$192 (2 MES), -$289 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| E2T | S-B | T-C | 7308.5 | 7285 | 23.5 | 7343.75 | 1.50R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:31 AZ; 3× OPEN_MARK 7289.25; -19.25/contract, -$192 (2 MES), -$289 (3 MES), open (marked) | filled 12-06 17:31 AZ; 3× OPEN_MARK 7289.25; -19.25/contract, -$192 (2 MES), -$289 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| E2P | S-A | T-A | 7310 | 7276.75 | 33.25 | 7335.25 | 0.76R | skip: room 0.76R < 1.5R | skip: room 0.76R < 1.5R | skip: room 0.76R < 1.5R | skip: room 0.76R < 1.5R |
| E2P | S-A | T-B | 7310 | 7276.75 | 33.25 | 7354.25 | 1.33R | skip: room 1.33R < 1.5R | skip: room 1.33R < 1.5R | skip: room 1.33R < 1.5R | skip: room 1.33R < 1.5R |
| E2P | S-A | T-C | 7310 | 7276.75 | 33.25 | 7360 | 1.50R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:30 AZ; 3× OPEN_MARK 7289.25; -20.75/contract, -$207 (2 MES), -$311 (3 MES), open (marked) | filled 12-06 17:30 AZ; 3× OPEN_MARK 7289.25; -20.75/contract, -$207 (2 MES), -$311 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| E2P | S-B | T-A | 7310 | 7285 | 25 | 7335.25 | 1.01R | skip: room 1.01R < 1.5R | skip: room 1.01R < 1.5R | skip: room 1.01R < 1.5R | skip: room 1.01R < 1.5R |
| E2P | S-B | T-B | 7310 | 7285 | 25 | 7354.25 | 1.77R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:30 AZ; 3× OPEN_MARK 7289.25; -20.75/contract, -$207 (2 MES), -$311 (3 MES), open (marked) | filled 12-06 17:30 AZ; 3× OPEN_MARK 7289.25; -20.75/contract, -$207 (2 MES), -$311 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| E2P | S-B | T-C | 7310 | 7285 | 25 | 7347.5 | 1.50R | no fill: EXPIRED 12-06 17:18 AZ | filled 12-06 17:30 AZ; 3× OPEN_MARK 7289.25; -20.75/contract, -$207 (2 MES), -$311 (3 MES), open (marked) | filled 12-06 17:30 AZ; 3× OPEN_MARK 7289.25; -20.75/contract, -$207 (2 MES), -$311 (3 MES), open (marked) | no fill: VOLUME_RISING 12-06 17:00 AZ |
| POC | S-A | T-A | 7313.5 | 7276.75 | 36.75 | 7335.25 | 0.59R | skip: room 0.59R < 1.5R | skip: room 0.59R < 1.5R | skip: room 0.59R < 1.5R | skip: room 0.59R < 1.5R |
| POC | S-A | T-B | 7313.5 | 7276.75 | 36.75 | 7354.25 | 1.11R | skip: room 1.11R < 1.5R | skip: room 1.11R < 1.5R | skip: room 1.11R < 1.5R | skip: room 1.11R < 1.5R |
| POC | S-A | T-C | 7313.5 | 7276.75 | 36.75 | 7368.75 | 1.50R | filled 12-06 16:24 AZ; 3× OPEN_MARK 7289.25; -24.25/contract, -$242 (2 MES), -$364 (3 MES), open (marked) | filled 12-06 16:24 AZ; 3× OPEN_MARK 7289.25; -24.25/contract, -$242 (2 MES), -$364 (3 MES), open (marked) | filled 12-06 16:24 AZ; 3× OPEN_MARK 7289.25; -24.25/contract, -$242 (2 MES), -$364 (3 MES), open (marked) | no fill: VOLUME_UNKNOWN 12-06 16:24 AZ |
| POC | S-B | T-A | 7313.5 | 7285 | 28.5 | 7335.25 | 0.76R | skip: room 0.76R < 1.5R | skip: room 0.76R < 1.5R | skip: room 0.76R < 1.5R | skip: room 0.76R < 1.5R |
| POC | S-B | T-B | 7313.5 | 7285 | 28.5 | 7354.25 | 1.43R | skip: room 1.43R < 1.5R | skip: room 1.43R < 1.5R | skip: room 1.43R < 1.5R | skip: room 1.43R < 1.5R |
| POC | S-B | T-C | 7313.5 | 7285 | 28.5 | 7356.25 | 1.50R | filled 12-06 16:24 AZ; 3× OPEN_MARK 7289.25; -24.25/contract, -$242 (2 MES), -$364 (3 MES), open (marked) | filled 12-06 16:24 AZ; 3× OPEN_MARK 7289.25; -24.25/contract, -$242 (2 MES), -$364 (3 MES), open (marked) | filled 12-06 16:24 AZ; 3× OPEN_MARK 7289.25; -24.25/contract, -$242 (2 MES), -$364 (3 MES), open (marked) | no fill: VOLUME_UNKNOWN 12-06 16:24 AZ |

### Calls not used

- no bar coverage: 12
- Strategy 1 trade already open: 11

