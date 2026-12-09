# Case study: Strategy 1 PAPER LONG, Dec 9 2026 (Gear Coach, research only)

Owner request Dec 9 10:31 AZ. Trade `TRD-ES-intraday_scalp_10m-2026-12-09T07-11-40-969Z-bb93`, LONG 3 MES:
entry 7227 at 00:11 AZ, P1 7255.5 at 06:50, P2/P3 7288 at 07:51. Result +150.5 pts ($752.50).

Owner's theory: enter on confirmation while the crowd is bearish; exit when most people are trying to get in;
a liquidity raid often follows right after the exit. Question: does the fast intraday gear catch that in and out?

**Method.** REBUILT, point in time, completed bars only, every 10m close from 22:00 AZ Dec 8 to 10:20 AZ Dec 9.
Light formulas = `services/core/logic/futuresMeter/esMarketMeterCore.js` (main); the run with that file and the
research copy gave identical output. Gears on master bands (R < 50, N 50-62, Bull 1-4 in 7-pt steps, TURBO 90).
G2 = 10m 50 / 30m 50, G3 = 10m 60 / 30m 40, G5 = 10m 50 / 30m 30 / 1H 20. Script:
`scripts/research/engine28GearCoach/caseDec09Long.mjs`. A signal is the 10m close where it first shows; no fill delay modelled.

**Check against the Gear Coach recorder** (REBUILT records, `/api/v1/engine28/gear-coach`): 10m, 30m, 1H, 4H lights match
to 0.01 at entry, P1 and P2/P3. Only the EOD light differs (43.66 here vs 43.26 recorder: daily-bar timing), so the
master differs by at most 0.1 (38.09 vs 38.01 at entry). Gears identical. G2/G3/G5 do not use EOD.

## 1. At entry (00:11)

| Reading (00:10 close) | Value |
|---|---|
| 10m light | 56.0 neutral (was 38 bear at 00:00: it turned up on the entry bar) |
| 30m light | 33.6 bear |
| 1H light | 33.6 bear |
| Master | 38.1, gear R (R since 14:00 AZ Dec 8) |
| G2 / G3 / G5 | 44.8 R / 47.0 R / 44.8 R |

Yes: the crowd was bearish. Every gear was R; only the 10m light had just flipped up. Overnight G2 stayed R/N
(41-54) and price dipped to 7213.75 (02:29) before the move.

## 2. Into the exits

| Series | Peak in trade | First Bull 2 | First Bull 3 | First Bull 4 |
|---|---|---|---|---|
| G2 (10m 50 / 30m 50) | Bull 1, 66.5 at 07:50 | never | never | never |
| G3 (10m 60 / 30m 40) | Bull 2, 70.0 at 07:50 | 07:50 (P1 +60 min, P2/P3 -1 min) | never | never |
| G5 (10m 50 / 30m 30 / 1H 20) | Bull 2, 72.5 at 08:00 | 08:00 (P2/P3 +9 min) | never | never |
| 10m light | 84.0 (Bull 4 band) at 07:50 | 06:10 (P1 -40 min) | 07:50 (P2/P3 -1 min) | 07:50 (P2/P3 -1 min) |
| 30m light | 49 neutral, flat 06:00-08:30 | never | never | never |
| Master | N, 54.8 at 08:00 | never | never | never |

At P1 (06:50): 10m 73.6 bull, G2 61.3 N, G3 63.8 Bull 1. At P2/P3 (07:51): 10m 84.0, G2 66.5 Bull 1 (its peak),
G3 70.0 Bull 2. Right after the exit the slow side caught up: the 1H light jumped 58 to 79.6 bull and the master
went R to N at 08:00, 9 min after the exit ("the crowd getting in"). The 30m light was capped at 49
(`above50_reclaim`) the whole morning, which held G2 below Bull 2.

## 3. After the exit (from 7288 at 07:51)

| Window | High | Low | Drop from 7288 | Low at |
|---|---|---|---|---|
| 30 min | 7295.25 | 7273.25 | 14.75 | 08:21 |
| 60 min | 7295.25 | 7255.25 | 32.75 | 08:32 |
| 120 min | 7295.25 | 7254.25 | 33.75 | 09:50 |

| Drop from 7288 | First reached |
|---|---|
| 10 pts | 08:18 (+27 min) |
| 20 pts | 08:25 (+34 min) |
| 30 pts | 08:32 (+41 min) |

Yes, a rug pull: price poked 7 pts higher (7295.25) and then fell 33 pts within 41 minutes, back to about P1.
G2 turned down (Bull 1 to N) at the 08:20 close (7276.25): 29 min after the exit, about 12 pts into the drop, before
the 20-pt mark. At 08:30 G2 was R (45.5). So G2 turned down during the raid, not before it. The 10m light gave the
earlier tell: it was at its extreme (84) on the exit bar and stayed 83+ until 08:10, then fell to 73.5 at 08:20.

## 4. Candidate exit rule: "take profit / tighten when G2 reaches Bull X in the trade direction"

| Rule | Signal | Price at signal close | All 3 out (pts) | P1 live, rest at signal (pts) | Live result |
|---|---|---|---|---|---|
| G2 Bull 2 | never | - | - | - | 150.5 |
| G2 Bull 3 | never | - | - | - | 150.5 |
| G2 Bull 4 | never | - | - | - | 150.5 |
| G3 Bull 2 (for comparison) | 07:50 | 7283.75 | 170.25 | 142.0 | 150.5 |
| G5 Bull 2 (for comparison) | 08:00 | 7288.5 | 184.5 | 150.5 (after the exit) | 150.5 |
| 10m light Bull 2 (for comparison) | 06:10 | 7249.5 | 67.5 | 73.5 | 150.5 |
| 10m light Bull 4 (for comparison) | 07:50 | 7283.75 | 170.25 | 142.0 | 150.5 |

On master bands G2 never got past Bull 1 today, so a G2 Bull 2/3/4 rule gives no exit. The signals that lined up
with the 7288 exit were the 10m light at Bull 4 (84) and G3 at Bull 2, both on the 07:50 close (1 min before the
exit, 4.25 pts below it). One trade: descriptive only, not a rule.

## 5. Engine 18 liquidity near 7288 (Replay snapshots, 07:40-08:10 AZ)

| AZ | Price | Zone | Midline 7288 | Votes top / mid / bottom | Siren | Expected defender |
|---|---|---|---|---|---|---|
| 07:40-07:45 | - | no read (FEED_IN_FUTURE) | - | - | - | - |
| 07:47-07:58 | 7279-7289 | NEG 7268-7308 | NONE | UNDEFENDED / UNDEFENDED / BROKEN | FORMING LONG (bottom sweep 07:40) | SELLERS |
| 08:00-08:03 | 7288.5-7289 | NEG 7268-7308 | DEFENDED by SELLERS | UNDEFENDED / FAILING / BROKEN | FORMING LONG | SELLERS |
| 08:07-08:09 | 7284-7289 | NEG 7268-7308 | DEFENDED by SELLERS | UNDEFENDED / DEFENDED / BROKEN | FORMING LONG | SELLERS |

The P2/P3 target 7288 was exactly the midline of a negative zone (7268-7308) whose expected defender was SELLERS.
Engine 18 marked the midline DEFENDED by SELLERS from 08:00 (9 min after the exit, 25 min before the 20-pt drop).
Next liquidity below: 7265.5 (shelf); price reached 7255.25. Some snapshots had no read (FEED_IN_FUTURE).

## Plain answer

- Entry: matches the theory. Everything was R; the 10m light had just turned up.
- Exit: G2 did not reach an extreme (peak Bull 1). The 10m light did (Bull 4, 84, on the 07:50 close) and G3 hit
  Bull 2 at the same close; the master and 1H turned up only after the exit.
- Rug pull: yes, 33 pts in 41 min. G2 turned down at 08:20, during the drop, not before.
- Engine 18 saw sellers defend the 7288 midline at 08:00, before the main drop.
- Next: test "10m light 83+ (or G3 Bull 2) in the trade direction" as a take-profit tell across all trades (Backtester).
  One case only. PROPOSED nothing; the owner approves every rule.

## Timeline (key 10m closes, AZ; readings as known at that close)

| AZ | 10m light | 30m light | 1H light | Master | Gear | G2 | G3 | G5 | Event |
|---|---|---|---|---|---|---|---|---|---|
| 00:00 | 38 bear | 33.6 bear | 33.6 bear | 36.3 | R | 35.8 R | 36.2 R | 35.8 R |  |
| 00:10 | 56 neutral | 33.6 bear | 33.6 bear | 38.1 | R | 44.8 R | 47 R | 44.8 R | ENTRY 7227 (00:11) |
| 00:20 | 55.1 neutral | 33.6 bear | 33.6 bear | 38 | R | 44.4 R | 46.5 R | 44.3 R |  |
| 00:30 | 57.8 neutral | 44 bear | 33.6 bear | 39.8 | R | 50.9 N | 52.3 N | 48.8 R |  |
| 00:40 | 55.3 neutral | 44 bear | 33.6 bear | 39.6 | R | 49.7 R | 50.8 N | 47.6 R |  |
| 00:50 | 53.7 neutral | 44 bear | 33.6 bear | 39.4 | R | 48.9 R | 49.8 R | 46.8 R |  |
| 05:50 | 64 neutral | 44 bear | 35 bear | 40.9 | R | 54 N | 56 N | 52.2 N |  |
| 06:00 | 63.5 neutral | 49 neutral | 54.9 neutral | 46.6 | R | 56.3 N | 57.7 N | 57.4 N |  |
| 06:10 | 71.5 bull | 49 neutral | 54.9 neutral | 47.4 | R | 60.2 N | 62.5 1 | 61.4 N |  |
| 06:20 | 70.6 bull | 49 neutral | 54.9 neutral | 47.3 | R | 59.8 N | 61.9 N | 61 N |  |
| 06:30 | 67.7 neutral | 49 neutral | 54.9 neutral | 47 | R | 58.3 N | 60.2 N | 59.5 N |  |
| 06:40 | 67.4 neutral | 49 neutral | 54.9 neutral | 47 | R | 58.2 N | 60 N | 59.4 N |  |
| 06:50 | 73.6 bull | 49 neutral | 54.9 neutral | 47.6 | R | 61.3 N | 63.8 1 | 62.5 1 | BLOCK_1_EXIT 7255.5 (06:50) |
| 07:00 | 71.2 bull | 49 neutral | 58 neutral | 48.2 | R | 60.1 N | 62.3 1 | 61.9 N |  |
| 07:10 | 71.3 bull | 49 neutral | 58 neutral | 48.2 | R | 60.1 N | 62.4 1 | 61.9 N |  |
| 07:20 | 73.3 bull | 49 neutral | 58 neutral | 48.4 | R | 61.1 N | 63.6 1 | 62.9 1 |  |
| 07:30 | 42 bear | 49 neutral | 58 neutral | 45.3 | R | 45.5 R | 44.8 R | 47.3 R |  |
| 07:40 | 74.6 bull | 49 neutral | 58 neutral | 48.5 | R | 61.8 N | 64.4 1 | 63.6 1 |  |
| 07:50 | 84 bull | 49 neutral | 58 neutral | 49.5 | R | 66.5 1 | 70 2 | 68.3 1 | FINAL_EXIT 7288 (07:51) |
| 08:00 | 83.8 bull | 49 neutral | 79.6 bull | 54.8 | N | 66.4 1 | 69.9 2 | 72.5 2 |  |
| 08:10 | 83.3 bull | 49 neutral | 79.6 bull | 54.8 | N | 66.1 1 | 69.6 2 | 72.2 2 |  |
| 08:20 | 73.5 bull | 49 neutral | 79.6 bull | 53.8 | N | 61.2 N | 63.7 1 | 67.3 1 |  |
| 08:30 | 42 bear | 49 neutral | 79.6 bull | 50.7 | N | 45.5 R | 44.8 R | 51.6 N |  |
| 08:40 | 64.5 neutral | 49 neutral | 79.6 bull | 52.9 | N | 56.7 N | 58.3 N | 62.8 1 |  |
