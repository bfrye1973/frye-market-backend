# Case study: Strategy 1 PAPER LONG, Dec 4 2026 (Gear Coach, research only)

Owner request Dec 9 10:50 AZ. Trade `TRD-ES-intraday_scalp_10m-2026-12-04T09-02-31-148Z-0d3a`, LONG 3 MES:
entry 7344.75 at 02:02 AZ; best 7396.25 at 06:56 (P1 7411 missed by 14.75); stopped 3 contracts at 7306.75 at
11:02 AZ (journal STOP_EXIT 18:02:12Z). Result -114 pts (-38 x 3), -$570.

**Method.** Same as `CASE_DEC09_LONG.md`: REBUILT, point in time, completed bars only, every 10m close from 22:00 AZ
Dec 3 to 13:02 AZ (2 h after the stop). Live light formulas; master bands. G2 = 10m 50 / 30m 50, G3 = 10m 60 /
30m 40, G5 = 10m 50 / 30m 30 / 1H 20. Script `scripts/research/engine28GearCoach/caseStudy.mjs`
(`--cache /tmp/gc-case04 --from 2026-12-04T05:00:00Z --one arch_1m.json`). Prices after entry from the 1m bar archive.
Check against the Gear Coach recorder (REBUILT): entry 10m 53.09 / 30m 46 / 1H 35, master 38.0 R; stop master
35.1 R: matches.

## 1. At entry (02:00 close)

| Reading | Value |
|---|---|
| 10m light | 53.1 neutral |
| 30m light | 46 neutral |
| 1H light | 35 bear |
| Master | 38.0, gear R |
| G2 / G3 / G5 | 49.5 R / 50.3 N / 47.3 R |

Bearish backdrop again (master R, G2 R), but unlike Dec 9 the 10m light had not just turned up: it had been
neutral around 48-56 for 30 min. Low after entry 7337.25 (02:15) before the run up.

## 2. Near the peak (7396.25 at 06:56)

| Series | Peak in trade | Reached the tell? |
|---|---|---|
| 10m light | 67.5 neutral at 06:40 (16 min before the price peak) | No: never 69 (Bull 2), never 83 |
| G3 | 60.1 N at 06:40 | No: never Bull 1, never Bull 2 |
| G2 | 58.3 N at 06:40 | No: never Bull 1 |
| G5 | 60.1 N at 06:40 | No |
| 30m light | 49 neutral (capped), 05:00-06:50 | No |
| Master | 49.4 R at 06:40 | No: R the whole trade |

| Exit rule | Signal | Exit price | 3 contracts (pts) | 2 runners at signal + 1 at the live stop (pts) | Live |
|---|---|---|---|---|---|
| 10m light >= 83 | never | - (held to stop) | -114 | -114 | -114 |
| G3 Bull 2 | never | - (held to stop) | -114 | -114 | -114 |
| For comparison: 10m light first back to bear after the peak | 07:00 close | 7361.5 | +50.25 | -4.5 | -114 |

P1 never filled, so the "2 runners" column keeps 1 contract on the live stop (-38). Neither tell fires on a move
that never got the 10m light past 67.5: the take-profit tell does not help a trade that misses P1.

## 3. After the peak

| Event | AZ | Minutes after the 06:56 peak |
|---|---|---|
| Price 10 / 20 pts off the peak | 06:58 | +2 |
| Price 30 pts off the peak | 06:59 | +3 |
| 10m light 64.9 to 38 bear; G2, G3, G5 N to R | 07:00 close (7361.5) | +4 |
| One bounce: 10m 62.1, G2 53.1 N | 07:10 close | +14 |
| G2 back to R; R to the stop except one N bar (10:00 close, 51.8, back near entry 7344) | 07:20 close | +24 |
| 30m light 49 to 44 bear | 07:00 close | +4 |
| 1H light 55 to 38 bear; master 44.8 to 39.3 | 08:00 close | +64 |
| Price 50 / 80 pts off the peak | 07:47 / 08:08 | +51 / +72 |
| Stop 7306.75 (first touch 11:01) | 11:02 | +246 |

The peak was a spike: up 20 pts in the 06:30-06:40 bar, then -30 pts in 3 minutes. The fast lights and G2 turned
down on the first 10m close after the drop (4 min after the peak, price already 35 pts lower). From 07:20 G2 was R
for 3 h 40 min before the stop, except one N bar at 10:00 when price bounced back to the entry. After the stop price fell only 12 more (low 7294.75 by 13:02; 7295.5 within 30 min).

## 4. Engine 18 near the peak (Replay, 06:44-07:07 AZ)

| AZ | Zone read | Midline | Edges | Next liquidity |
|---|---|---|---|---|
| 06:44, 06:49 | NEG 7411-7443 (above price; P1 = 7411) | 7427 NONE | top UNDEFENDED (expected sellers), bottom ACCUMULATION | below 7331.25 floor |
| 06:52 | NEG 7325.25-7364.25 (entry zone) | 7344.75 BROKEN, sellers | top DISTRIBUTION | above 7411 (owner NEG low) |
| 06:55 | no read (FEED_IN_FUTURE) | - | - | - |
| 06:57, 06:58 | NEG 7411-7443 | 7427 NONE | bottom ACCUMULATION | below 7369.25 HVN |
| 07:00-07:07 | NEG 7325.25-7364.25 | 7344.75 BROKEN, sellers | top DEFENSE_FAILING, vote top DEFENDED by 07:03 | above 7369.25 / 7388.25 |

At the peak price was about 15 pts below the 7411-7443 zone, not inside it, so Engine 18 had no in-zone read and no
siren there. The read switched between the zone above and the entry zone, whose midline (7344.75 = the entry
price) it marked BROKEN by sellers. Descriptive only.

## Plain answer

- Entry: the gears were bearish (master R, G2 R), as on Dec 9, but the 10m light had not just flipped up.
- Peak: no extreme. The 10m light topped at 67.5 and G3 at N, so "10m >= 83" and "G3 Bull 2" never fired; the trade
  rode to the -114 stop. The tell only helps trades that already run hard (Dec 9).
- After the peak: G2 and the 10m light turned to R 4 min after the peak, after a 35-pt spike down, and were R for
  nearly all of the 4 h before the stop (N only at 07:10 and 10:00). Exiting on the first 10m close with G2 at R after
  the peak (07:00, 7361.5) would have given +50.25 pts instead of -114. That is a different rule from the take-profit
  tell; one case only, to backtest across all trades. Caveat: "after the peak" is not known live. G2 also went
  N to R at 02:20 (7339.5, -15.75 x 3) and at 06:10 (7371, +26.25 x 3), so a plain "exit on G2 R" rule would have
  left at 02:20; the backtest must fix the arming condition (e.g. only after N/Bull 1 with X pts open profit).

## Timeline (key 10m closes, AZ; readings as known at that close)

| AZ | 10m light | 30m light | 1H light | Master | Gear | G2 | G3 | G5 | Event |
|---|---|---|---|---|---|---|---|---|---|
| 01:50 | 48.1 neutral | 46 bear | 33 bear | 37 | R | 47 R | 47.2 R | 44.4 R |  |
| 02:00 | 53.1 neutral | 46 neutral | 35 bear | 38 | R | 49.5 R | 50.3 N | 47.3 R | ENTRY 7344.75 (02:02) |
| 02:10 | 56.5 neutral | 46 neutral | 35 bear | 38.4 | R | 51.3 N | 52.3 N | 49.1 R |  |
| 02:20 | 53.2 neutral | 46 neutral | 35 bear | 38 | R | 49.6 R | 50.3 N | 47.4 R |  |
| 05:00 | 55.6 neutral | 49 neutral | 56.2 neutral | 47.7 | R | 52.3 N | 53 N | 53.7 N |  |
| 05:10 | 63.2 neutral | 49 neutral | 56.2 neutral | 48.5 | R | 56.1 N | 57.5 N | 57.5 N |  |
| 05:20 | 64.5 neutral | 49 neutral | 56.2 neutral | 48.6 | R | 56.8 N | 58.3 N | 58.2 N |  |
| 05:30 | 63.3 neutral | 49 neutral | 56.2 neutral | 48.5 | R | 56.1 N | 57.6 N | 57.6 N |  |
| 05:40 | 64.2 neutral | 49 neutral | 56.2 neutral | 48.6 | R | 56.6 N | 58.1 N | 58.1 N |  |
| 05:50 | 64.7 neutral | 49 neutral | 56.2 neutral | 48.6 | R | 56.9 N | 58.4 N | 58.3 N |  |
| 06:00 | 59.4 neutral | 49 neutral | 58 neutral | 48.6 | R | 54.2 N | 55.3 N | 56 N |  |
| 06:10 | 42 bear | 49 neutral | 58 neutral | 46.8 | R | 45.5 R | 44.8 R | 47.3 R |  |
| 06:20 | 42 bear | 49 neutral | 58 neutral | 46.8 | R | 45.5 R | 44.8 R | 47.3 R |  |
| 06:30 | 42 bear | 49 neutral | 58 neutral | 46.8 | R | 45.5 R | 44.8 R | 47.3 R |  |
| 06:40 | 67.5 neutral | 49 neutral | 58 neutral | 49.4 | R | 58.3 N | 60.1 N | 60.1 N |  |
| 06:50 | 64.9 neutral | 49 neutral | 58 neutral | 49.1 | R | 56.9 N | 58.5 N | 58.7 N |  |
| 07:00 | 38 bear | 44 bear | 55 neutral | 44.9 | R | 41 R | 40.4 R | 43.2 R |  |
| 07:10 | 62.1 neutral | 44 bear | 55 neutral | 47.3 | R | 53.1 N | 54.9 N | 55.3 N |  |
| 07:20 | 42 bear | 44 bear | 55 neutral | 45.3 | R | 43 R | 42.8 R | 45.2 R |  |
| 07:30 | 38 bear | 44 bear | 55 neutral | 44.9 | R | 41 R | 40.4 R | 43.2 R |  |
| 07:40 | 38 bear | 44 bear | 55 neutral | 44.9 | R | 41 R | 40.4 R | 43.2 R |  |
| 07:50 | 37 bear | 44 bear | 55 neutral | 44.8 | R | 40.5 R | 39.8 R | 42.7 R |  |
| 08:00 | 38 bear | 35 bear | 38 bear | 39.3 | R | 36.5 R | 36.8 R | 37.1 R |  |
| 08:10 | 35.9 bear | 35 bear | 38 bear | 39.1 | R | 35.5 R | 35.6 R | 36.1 R |  |
| 08:20 | 38 bear | 35 bear | 38 bear | 39.3 | R | 36.5 R | 36.8 R | 37.1 R |  |
| 08:30 | 38 bear | 35 bear | 38 bear | 39.3 | R | 36.5 R | 36.8 R | 37.1 R |  |
| 10:40 | 38 bear | 32.1 bear | 38 bear | 35.9 | R | 35.1 R | 35.7 R | 36.2 R |  |
| 10:50 | 38 bear | 32.1 bear | 38 bear | 35.9 | R | 35.1 R | 35.7 R | 36.2 R |  |
| 11:00 | 37.1 bear | 32.1 bear | 35 bear | 35.1 | R | 34.6 R | 35.1 R | 35.2 R | FINAL_EXIT 7306.75 (11:02) |
| 11:10 | 37.2 bear | 32.1 bear | 35 bear | 35.1 | R | 34.6 R | 35.1 R | 35.2 R |  |
| 11:20 | 38 bear | 32.1 bear | 35 bear | 35.2 | R | 35 R | 35.6 R | 35.6 R |  |
| 12:00 | 38 bear | 32.9 bear | 35 bear | 35.3 | R | 35.5 R | 36 R | 35.9 R |  |
| 13:00 | 38 bear | 34.4 bear | 35 bear | 34.9 | R | 36.2 R | 36.5 R | 36.3 R |  |
