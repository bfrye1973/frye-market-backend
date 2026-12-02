# Strategies S1: AMD cycle replay report

**Status: NOT CALIBRATED. Small sample.** Descriptive counts from one two-week window. None of these numbers is a probability, and nothing here is a trade instruction. Research only; Engine 6 permission is unchanged.

## 1. Data and its limits (read first)
- **Bars:** 1,328 closed ES 10m bars (OHLC), 2026-11-18 00:00Z to 2026-12-02 01:50Z (front contract, all ESZ6: before the Dec 11–18 roll, so no basis adjustment). The Engine 22 manager fetched them read-only. They are **not in the repo**.
- **Holes in the data:** the daily 16:00–17:00 CT halt, the weekends, Thanksgiving (11/26–11/27), and two intraday holes on 11/24 (18:00–18:50Z and 20:00–20:50Z are missing). The detector never builds a range or an FVG across a hole.
- **Stored history was not reachable from this environment.** The Replay archive (`/var/data/replay/es`) lives on the Render disk. The live endpoint returns only the last 24 bars with high/low/close and no open. Run on that endpoint (asOf 2026-12-02 01:57Z, bars 20:50Z–01:40Z): 24 bars, 24 without an open, **0 ranges, 0 setups**. With no open there is no displacement body, so the live endpoint alone cannot test step 3.
- **Confluence split: not available in this run.** The tags need the Engine 26 zone, Engine 22 Fib levels and Engine 18 lines **as they were at each sweep**. Only the current values are reachable, so every replay setup is tagged `UNAVAILABLE`. No with/without split is reported.
- **No fills, no costs.** MFE/MAE are measured in points from the close of the bar that formed the FVG (the first moment the full setup was knowable) until the setup ended or the data ended. They are not an entry.

### How to run the full replay (proposal; needs the owner's OK for any Render shell)
```
node services/core/jobs/replayAmdCycleV1.js --replay-root /var/data/replay/es --max-range-atr 1.0,1.5,2.0 --json /tmp/amd-replay.json
```
- Read-only. It reads the archive's `YYYY-MM-DD/HHMM.json` snapshots (the same layout as `auditMicroReplayLearning.js`), collects the closed 10m bars from `emaPosture.tenMinute` and de-duplicates them by bar time. It writes only the `--json` file, outside the repo.
- The archive reader is tested only on synthetic snapshot files. Check the first real run for bar coverage, and confirm that the archived bars keep `open`.
- For the confluence split, a v2 of the script would read each snapshot's Engine 26 zone and Engine 22 Fib levels at the sweep time (point in time). That is not built yet.
- Alternative: any read-only export of a longer 10m OHLC history, kept outside the repo: `--bars <file>`.

## 2. Results
**How to read a target cell:** `hits/FVG setups (hit after FVG / still open at FVG), median minutes from the sweep reclaim to the hit`.
- "Hit after FVG" counts only bars **after** the FVG bar closed. Those are the only hits the setup could have pointed to in advance.
- **Opposite edge is close to automatic.** The structure-break rule needs a close beyond that edge (or a swing), so in all 14 FVG setups it was taken before the FVG formed.
- "Retested" = a closed bar traded back into the FVG.

### Threshold sensitivity (accumulation range ≤ N × ATR; every other rule unchanged)
| maxRangeAtr | Ranges | Sweeps (setups) | FVG setups |
|---|---|---|---|
| **1.0 (owner v1 default)** | 1 | 1 | 0 |
| 1.5 | 31 | 39 | 7 |
| 2.0 | 53 | 51 | 7 |

At the owner's 1.0× setting, the detector found **one** range in two weeks. Measured on these bars: a single 10m bar's range has a median of 0.92 × ATR (middle half 0.69–1.20). Of 1,309 six-bar windows (any position, overlap rule ignored), the median spans 2.32 × ATR; 1 fits within 1.0×, 117 within 1.5× and 435 within 2.0×. The default is **not changed** here; that is the owner's call.

### maxRangeAtr 1: 1 ranges, 1 sweeps, 0 FVG setups

| Group | Sweeps | FVG setups | Retested | Opp. edge | 1.0× | 1.272× | 1.618× | Invalidated | Median MFE / MAE (pts) |
|---|---|---|---|---|---|---|---|---|---|
| **All** | 1 | 0 | 0/0 | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0 | – / – |
| BULLISH/OVERNIGHT | 1 | 0 | 0/0 | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0 | – / – |

### maxRangeAtr 1.5: 31 ranges, 39 sweeps, 7 FVG setups

| Group | Sweeps | FVG setups | Retested | Opp. edge | 1.0× | 1.272× | 1.618× | Invalidated | Median MFE / MAE (pts) |
|---|---|---|---|---|---|---|---|---|---|
| **All** | 39 | 7 | 3/7 | 7/7 (0/0), 20m | 7/7 (1/1), 50m | 4/7 (1/4), 55m | 4/7 (1/4), 60m | 3 | 8.25 / 16.5 |
| BEARISH/OVERNIGHT | 12 | 1 | 0/1 | 1/1 (0/0), 10m | 1/1 (0/0), 70m | 1/1 (0/0), 70m | 1/1 (0/0), 70m | 0 | – / – |
| BEARISH/RTH | 7 | 2 | 1/2 | 2/2 (0/0), 30m | 2/2 (0/0), 40m | 1/2 (0/1), 50m | 1/2 (0/1), 60m | 1 | 10.75 / 25.25 |
| BULLISH/OVERNIGHT | 13 | 3 | 2/3 | 3/3 (0/0), 30m | 3/3 (1/1), 70m | 1/3 (1/3), 60m | 1/3 (1/3), 60m | 2 | 5.75 / 15 |
| BULLISH/RTH | 7 | 1 | 0/1 | 1/1 (0/0), 10m | 1/1 (0/0), 10m | 1/1 (0/0), 10m | 1/1 (0/0), 20m | 0 | – / – |

### maxRangeAtr 2: 53 ranges, 51 sweeps, 7 FVG setups

| Group | Sweeps | FVG setups | Retested | Opp. edge | 1.0× | 1.272× | 1.618× | Invalidated | Median MFE / MAE (pts) |
|---|---|---|---|---|---|---|---|---|---|
| **All** | 51 | 7 | 2/7 | 7/7 (0/0), 20m | 6/7 (2/3), 65m | 5/7 (1/3), 60m | 5/7 (2/4), 70m | 2 | 12.25 / 19.375 |
| BEARISH/OVERNIGHT | 15 | 2 | 0/2 | 2/2 (0/0), 15m | 2/2 (0/0), 55m | 2/2 (0/0), 55m | 2/2 (0/0), 55m | 0 | – / – |
| BEARISH/RTH | 9 | 2 | 1/2 | 2/2 (0/0), 15m | 1/2 (0/1), 20m | 1/2 (0/1), 20m | 1/2 (0/1), 20m | 1 | 10.75 / 25.25 |
| BULLISH/OVERNIGHT | 19 | 2 | 1/2 | 2/2 (0/0), 30m | 2/2 (2/2), 85m | 1/2 (1/2), 70m | 1/2 (1/2), 70m | 1 | 10.875 / 7 |
| BULLISH/RTH | 8 | 1 | 0/1 | 1/1 (0/0), 50m | 1/1 (0/0), 60m | 1/1 (0/0), 60m | 1/1 (1/1), 100m | 0 | 36.75 / 31 |

### Every FVG setup (all of them; ES points; times UTC)
| maxRangeAtr | Direction | Session | Range (bars) | Sweep reclaim, extreme | FVG @ formed | Retested | Targets hit | End |
|---|---|---|---|---|---|---|---|---|
| 1.5 | BEARISH | RTH | 7021.5–7051.5 (7 bars) | 2026-11-20T18:40Z, ext 7071.75 | 6998.25–7005.5 @ 19:40Z | no | OPPOSITE_EDGE 7021.5 (before FVG), X1000 6991.5 (before FVG), X1272 6983.25 (before FVG), X1618 6973 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 1.5 | BULLISH | OVERNIGHT | 7252.25–7273 (9 bars) | 2026-11-24T00:00Z, ext 7239.5 | 7277–7284.75 @ 01:20Z | yes | OPPOSITE_EDGE 7273 (before FVG), X1000 7293.75 (before FVG) | INVALIDATED (FVG_CLOSED_THROUGH) |
| 1.5 | BULLISH | RTH | 7153–7180.5 (6 bars) | 2026-11-24T14:40Z, ext 7152.25 | 7187–7209 @ 15:00Z | no | OPPOSITE_EDGE 7180.5 (before FVG), X1000 7208 (before FVG), X1272 7215.5 (before FVG), X1618 7225 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 1.5 | BEARISH | OVERNIGHT | 7069.5–7086.5 (8 bars) | 2026-11-25T13:30Z, ext 7089 | 7021–7058.25 @ 14:50Z | no | OPPOSITE_EDGE 7069.5 (before FVG), X1000 7052.5 (before FVG), X1272 7048 (before FVG), X1618 7042 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 1.5 | BEARISH | RTH | 7353.25–7367.75 (11 bars) | 2026-11-30T20:40Z, ext 7383.75 | 7356.75–7363.75 @ 21:10Z | yes | OPPOSITE_EDGE 7353.25 (before FVG), X1000 7338.75 (before FVG) | INVALIDATED (FVG_CLOSED_THROUGH) |
| 1.5 | BULLISH | OVERNIGHT | 7355.5–7368.25 (7 bars) | 2026-12-01T01:40Z, ext 7352.75 | 7374.75–7380.25 @ 03:10Z | yes | OPPOSITE_EDGE 7368.25 (before FVG), X1000 7381 (before FVG) | INVALIDATED (FVG_CLOSED_THROUGH) |
| 1.5 | BULLISH | OVERNIGHT | 7368.5–7377.75 (11 bars) | 2026-12-01T10:10Z, ext 7364 | 7375.75–7380.5 @ 10:50Z | no | OPPOSITE_EDGE 7377.75 (before FVG), X1000 7387, X1272 7389.5, X1618 7392.75 | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BEARISH | RTH | 7300.25–7347 (6 bars) | 2026-11-19T16:50Z, ext 7354 | 7280.5–7330 @ 17:10Z | no | OPPOSITE_EDGE 7300.25 (before FVG), X1000 7253.5 (before FVG), X1272 7240.75 (before FVG), X1618 7224.5 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BEARISH | OVERNIGHT | 7069.5–7086.5 (8 bars) | 2026-11-25T13:30Z, ext 7089 | 7021–7058.25 @ 14:50Z | no | OPPOSITE_EDGE 7069.5 (before FVG), X1000 7052.5 (before FVG), X1272 7048 (before FVG), X1618 7042 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BULLISH | RTH | 7006–7058.5 (6 bars) | 2026-11-25T16:20Z, ext 7001.5 | 7048.75–7087 @ 17:20Z | no | OPPOSITE_EDGE 7058.5 (before FVG), X1000 7111 (before FVG), X1272 7125.25 (before FVG), X1618 7143.5 | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BEARISH | OVERNIGHT | 7244.75–7253.75 (6 bars) | 2026-11-26T05:30Z, ext 7254.75 | 7228–7237.75 @ 06:20Z | no | OPPOSITE_EDGE 7244.75 (before FVG), X1000 7235.75 (before FVG), X1272 7233.25 (before FVG), X1618 7230.25 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BULLISH | OVERNIGHT | 7223.75–7238.25 (7 bars) | 2026-11-26T11:10Z, ext 7216 | 7238.5–7238.75 @ 12:20Z | yes | OPPOSITE_EDGE 7238.25 (before FVG), X1000 7252.75 | INVALIDATED (FVG_CLOSED_THROUGH) |
| 2 | BEARISH | RTH | 7352–7370 (12 bars) | 2026-11-30T20:40Z, ext 7383.75 | 7356.75–7363.75 @ 21:10Z | yes | OPPOSITE_EDGE 7352 (before FVG) | INVALIDATED (FVG_CLOSED_THROUGH) |
| 2 | BULLISH | OVERNIGHT | 7366.25–7377.75 (12 bars) | 2026-12-01T10:00Z, ext 7364 | 7375.75–7380.5 @ 10:50Z | no | OPPOSITE_EDGE 7377.75 (before FVG), X1000 7389.25, X1272 7392.5, X1618 7396.25 | COMPLETE (ALL_TARGETS_HIT) |

### What the numbers say (plain language, small sample)
- **Sample:** 7 FVG setups at 1.5× and 7 at 2.0× (3 setups appear in both). Every group is under 30, and most groups have 1–3 setups. No hit rate here should be used.
- **Most of the move happens before the 10m FVG is confirmed.** At 1.5×, the 1.0× target was already reached in 6 of 7 setups when the FVG bar closed. Only 1 of 4 open 1.272× targets and 1 of 4 open 1.618× targets were hit afterwards. At 2.0×: 2 of 3, 1 of 3 and 2 of 4.
- **Retest:** 3 of 7 (1.5×) and 2 of 7 (2.0×) came back into the FVG. All the retested setups at 1.5× were later invalidated by a close through the FVG (3 of 3); at 2.0×, 2 of 2.
- **Median MFE / MAE from the FVG close:** 8.25 / 16.5 pts (1.5×) and 12.25 / 19.375 pts (2.0×). The adverse excursion was larger than the favorable one, but the sample is too small to judge.
- **Sessions:** at 1.5×, OVERNIGHT 4 FVG setups and RTH 3; at 2.0×, OVERNIGHT 4 and RTH 3. Too few to compare.

## 3. Window stability of the live section
The live `amdCycle` runs on the snapshot's rolling ~120-bar window, and the detector depends on its path (one range at a time). Simulated every 10 minutes over these bars with a 120-bar window and compared with the full-history run (after a 240-bar warm-up):
- 1.0×: 0 window-only event ids, 0 missing.
- 1.5×: 0 window-only, 0 missing.
- 2.0×: 2 window-only ids. They would be delivered once each as extra events.

The full-history replay is the authority for statistics. A prefix run equals the full run up to its time at every threshold (no lookahead).

## 4. Case Study 001 (11/30 to 12/01): the owner's AMD example
**Owner's read:** "accumulation, manipulation, then move down… could move up to grab liquidity at B then move down". B = **7376.50** (Submicro B, 11/30 12:30 AZ).

**What the bars show (AZ, bar start times):**
- 08:40–11:20: a wide range, 7327–7361.75.
- 10:50–11:20: a push to **7379.50** (11:10). This area is near B. In this bar data the 12:30 AZ bar's high is 7366, so the owner's 12:30 time does not match the bar where 7376–7379 traded. To confirm with the owner.
- 11:30–13:30: a tighter range, about 7352–7370.
- 13:30: wick to 7372, closes back inside.
- 13:40: wick to 7376.25.
- **13:50: wick to 7383.75 (through B), then a close at 7346.50.**
- 14:00: low 7336.

**What the detector flagged:**
- **1.0× (owner default): not flagged.**
  - No 6-bar range fit within 1.0 × ATR (ATR about 15.5 pts at 10:40, 14.9 at 11:10, 10.8 at 13:40) before either push to B.
  - The first 1.0× range of the period was later: 16:10–17:10 AZ, 7364.75–7376.25 (evening session). It gave a BULLISH sweep of 7364.75 (reclaimed 17:40), no FVG within 2 h, and ended `EXPIRED` at 19:50 AZ.
- **2.0×, the 10:50–11:20 push to 7379.50: a break, not a sweep.** The 08:40–11:20 range had its high at 7361.75. The next three closes were 7370.75, 7372.50 and 7377.50, all above the range, so the range ended (owner §2A/2B: closes outside = break).
- **1.5× (2.0× is the same with a range of 7352–7370), the 13:30–13:50 push through B: flagged as a BEARISH AMD cycle.**

| AZ time (bar close = when it was knowable) | Event |
|---|---|
| 12:40 | AMD_ACCUMULATION: range 7353.25–7367.75, from 11:40 (6 bars) |
| 13:40 | AMD_SWEEP (high side): wick 7372, closed back inside; the extreme later follows the 13:50 wick to **7383.75** |
| 14:10 | AMD_FVG: **7356.75–7363.75**, CE 7360.25; structure break = close below the range low. Opposite edge 7353.25 and 1.0× 7338.75 were already hit by then (low 7336 at 14:00). |
| 14:20 | AMD_RETEST (high 7358.25, into the FVG) |
| 16:10 | AMD_INVALIDATED: the evening-session open bar closed at 7376.25, through the FVG |

- The 1.272× (7334.75) and 1.618× (7329.75) targets were not reached.
- Before that, at 12:50 the same range gave a BULLISH sweep of its low (7350.50). It was invalidated at 14:00 by the close at 7346.50.
- **12/01, the same zone idea:** at 1.5× a BEARISH sweep of a 7395–7422 range (from 08:40 AZ) came at 12:10 AZ (wick 7422.75). It was invalidated at 13:40 AZ, before the 7428.25 high at 13:45 AZ. The owner's confluence cluster (W3 0.618 at 7430.75, zone midline 7432.75) sits above it. Tags were not point in time, so no confluence tag is claimed here.

**Summary:** the owner's "move up to grab B, then move down" matches the 1.5× BEARISH cycle at 13:30–14:10 AZ. The v1 default (1.0×) does not see it, because no 6-bar range fits inside one ATR.

## 5. Open questions for the owner
1. Accumulation width: keep 1.0 × ATR, or replay with 1.5×?
2. Sweep extreme: follow further wicks until the FVG (current), or fix it at the first sweep bar?
3. Should Phase 2 test a 5m FVG after a 10m sweep, so the confirmation is earlier?
4. Case 001: B at 7376.50 at 12:30 AZ. Which bar did you mean? This feed traded 7376–7379.50 at 10:50–11:20 AZ and 7376.25–7383.75 at 13:40–13:50 AZ.
5. OK to run the full replay on the Render Replay archive (read-only, section 1)?
