# Strategies S1: AMD cycle replay report

**Status: NOT CALIBRATED. Small sample.** Descriptive counts from one two-week window. None of these numbers is a probability, and nothing here is a trade instruction. Research only; Engine 6 permission is unchanged.

*Revised after the independent review of PR #500 (PASS WITH FIXES). Every number below was re-run on the fixed code; section 2 shows what changed.*

## 1. Data and its limits (read first)
- **Bars:** 1,328 closed ES 10m bars (OHLC), 2026-11-18 00:00Z to 2026-12-02 01:50Z. The Engine 22 manager fetched them read-only. They are **not in the repo**.
- **Contract:** every setup carries a contract tag. Here it is `REPLAY_BARS_FRONT_CONTRACT_UNVERIFIED`: the file has no contract code, and the sample is before the roll, so it is presumably ESZ6. Setups and ranges that touch the Dec 11–18 roll window are flagged `INSIDE_ROLL_WINDOW` or `SPANS_ROLL_BOUNDARY`; there are none in this sample.
- **Data gaps (review fix M1):** the sample has 12 gaps longer than 10 minutes. They are the daily 16:00–17:00 CT halt, the 11/20–11/22 weekend, the Thanksgiving break (11/26 17:50Z–23:00Z), the 11/27 early close through the weekend (18:10Z to 11/29 23:00Z), and two intraday holes on 11/24 (18:00–18:50Z and 20:00–20:50Z are missing). The detector now handles them like this:
  - A gap **ends the active range** (`GAP_INTERRUPTED`), so a range never carries across a halt or a weekend. A sweep still pending at the gap ends with it.
  - The reclaim, FVG and expiry windows are **clock time**, not bar counts. A deadline that passes during a gap expires the setup at the deadline itself, before the first bar after the gap is read. Setups that already exist keep running across a gap, on clock time.
  - The jump at the reopen is **left out of the ATR true range** (the bar after a gap uses its own high−low).
  - No range or FVG is built across a gap (unchanged).
- **Stored history was not reachable from this environment.** The Replay archive (`/var/data/replay/es`) lives on the Render disk. The live endpoint returns only the last 24 bars, with high/low/close and no open. Run on that endpoint (asOf 2026-12-02 01:57Z, bars 20:50Z–01:40Z): 24 bars, 24 without an open, **0 ranges, 0 setups**. With no open there is no displacement body, so the live endpoint alone cannot test step 3.
- **Confluence split: not available in this run.** The tags need the Engine 26 zone, the Engine 22 Fib levels and the Engine 18 lines **as they were at each sweep**. Only the current values are reachable, so every replay setup is tagged `UNAVAILABLE`. No with/without split is reported.
- **No fills, no costs.** MFE and MAE are measured in points from the close of the bar that formed the FVG (the first moment the full setup was knowable) until the setup ended or the data ended. They are not an entry.

### How to run the full replay (proposal; needs the owner's OK for any Render shell)
```
node services/core/jobs/replayAmdCycleV1.js --replay-root /var/data/replay/es --max-range-atr 1.0,1.5,2.0 --json /tmp/amd-replay.json
```
- Read-only. It reads the archive's `YYYY-MM-DD/HHMM.json` snapshots (the same layout as `auditMicroReplayLearning.js`), collects the closed 10m bars from `emaPosture.tenMinute` and de-duplicates them by bar time. It writes only the `--json` file, outside the repo. `--contract-code ESZ26` labels the bars if the contract is known.
- The archive reader is tested only on synthetic snapshot files. Check the first real run for bar coverage, and confirm that the archived bars keep `open`.
- For the confluence split, a v2 of the script would read each snapshot's Engine 26 zone and Engine 22 Fib levels at the sweep time (point in time). That is not built yet.
- Alternative: any read-only export of a longer 10m OHLC history, kept outside the repo: `--bars <file>`.

## 2. Results
**How to read a target cell:** `hits/FVG setups (hit after FVG / still open at FVG), median minutes from the sweep reclaim to the hit`.
- "Hit after FVG" counts only bars **after** the FVG bar closed. Those are the only hits the setup could have pointed to in advance.
- **Opposite edge is close to automatic.** The structure-break rule needs a close beyond that edge (or a swing), so in all 12 FVG setups it was taken before the FVG formed.
- "Retested" = a closed bar traded back into the FVG.

### Threshold sensitivity (accumulation range ≤ N × ATR; every other rule unchanged)
| maxRangeAtr | Ranges (gap-interrupted) | Sweeps (setups) | FVG setups | Before the review fixes: ranges / sweeps / FVG |
|---|---|---|---|---|
| **1.0 (owner v1 default)** | 1 (0) | 1 | 0 | 1 / 1 / 0 |
| 1.5 | 32 (6) | 39 | 5 | 31 / 39 / 7 |
| 2.0 | 61 (8) | 54 | 7 | 53 / 51 / 7 |

**What the gap fix changed at 1.5×:**
- The two FVG setups that are gone:
  - 11/24 00:00Z bullish: its range started 11/23 21:00Z, before the halt, and is now `GAP_INTERRUPTED` at the halt.
  - 12/01 01:40Z bullish: its range came from a chain that started before the 11/30 halt.
- Expiry times now fall on the clock deadline rather than the first bar after a halt or weekend. Example at 2.0×: the 11/20 20:50Z sweep now expires on 11/20 at 22:50Z, not on 11/22 at 23:10Z. The 1.0× setup now expires at 19:40 AZ, not 19:50.

At the owner's 1.0× setting, the detector found **one** range in two weeks. Measured on these bars:
- A single 10m bar's range has a median of 0.92 × ATR (middle half 0.70–1.20).
- Of 1,249 gap-free six-bar windows (any position, overlap rule ignored), the median spans 2.31 × ATR. 1 fits within 1.0×, 109 within 1.5× and 411 within 2.0×.

The default is **not changed** here; that is the owner's call.

### maxRangeAtr 1: 1 ranges, 1 sweeps, 0 FVG setups

| Group | Sweeps | FVG setups | Retested | Opp. edge | 1.0× | 1.272× | 1.618× | Invalidated | Median MFE / MAE (pts) |
|---|---|---|---|---|---|---|---|---|---|
| **All** | 1 | 0 | 0/0 | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0 | – / – |
| BULLISH/OVERNIGHT | 1 | 0 | 0/0 | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0/0 (0/0), –m | 0 | – / – |

### maxRangeAtr 1.5: 32 ranges, 39 sweeps, 5 FVG setups

| Group | Sweeps | FVG setups | Retested | Opp. edge | 1.0× | 1.272× | 1.618× | Invalidated | Median MFE / MAE (pts) |
|---|---|---|---|---|---|---|---|---|---|
| **All** | 39 | 5 | 1/5 | 5/5 (0/0), 10m | 5/5 (1/1), 50m | 4/5 (1/2), 55m | 4/5 (1/2), 60m | 1 | 12.25 / 12.875 |
| BEARISH/OVERNIGHT | 12 | 1 | 0/1 | 1/1 (0/0), 10m | 1/1 (0/0), 70m | 1/1 (0/0), 70m | 1/1 (0/0), 70m | 0 | – / – |
| BEARISH/RTH | 7 | 2 | 1/2 | 2/2 (0/0), 30m | 2/2 (0/0), 40m | 1/2 (0/1), 50m | 1/2 (0/1), 60m | 1 | 10.75 / 25.25 |
| BULLISH/OVERNIGHT | 13 | 1 | 0/1 | 1/1 (0/0), 10m | 1/1 (1/1), 50m | 1/1 (1/1), 60m | 1/1 (1/1), 60m | 0 | 13.75 / 0.5 |
| BULLISH/RTH | 7 | 1 | 0/1 | 1/1 (0/0), 10m | 1/1 (0/0), 10m | 1/1 (0/0), 10m | 1/1 (0/0), 20m | 0 | – / – |

### maxRangeAtr 2: 61 ranges, 54 sweeps, 7 FVG setups

| Group | Sweeps | FVG setups | Retested | Opp. edge | 1.0× | 1.272× | 1.618× | Invalidated | Median MFE / MAE (pts) |
|---|---|---|---|---|---|---|---|---|---|
| **All** | 54 | 7 | 2/7 | 7/7 (0/0), 20m | 6/7 (2/3), 65m | 5/7 (1/3), 60m | 5/7 (2/4), 70m | 2 | 12.25 / 19.375 |
| BEARISH/OVERNIGHT | 17 | 2 | 0/2 | 2/2 (0/0), 15m | 2/2 (0/0), 55m | 2/2 (0/0), 55m | 2/2 (0/0), 55m | 0 | – / – |
| BEARISH/RTH | 9 | 2 | 1/2 | 2/2 (0/0), 15m | 1/2 (0/1), 20m | 1/2 (0/1), 20m | 1/2 (0/1), 20m | 1 | 10.75 / 25.25 |
| BULLISH/OVERNIGHT | 20 | 2 | 1/2 | 2/2 (0/0), 30m | 2/2 (2/2), 85m | 1/2 (1/2), 70m | 1/2 (1/2), 70m | 1 | 10.875 / 7 |
| BULLISH/RTH | 8 | 1 | 0/1 | 1/1 (0/0), 50m | 1/1 (0/0), 60m | 1/1 (0/0), 60m | 1/1 (1/1), 100m | 0 | 36.75 / 31 |

### Every FVG setup (all of them; ES points; times UTC)
| maxRangeAtr | Direction | Session | Range (bars) | Sweep reclaim, extreme | FVG @ formed | Retested | Targets hit | End |
|---|---|---|---|---|---|---|---|---|
| 1.5 | BEARISH | RTH | 7021.5–7051.5 (7 bars) | 2026-11-20T18:40Z, ext 7071.75 | 6998.25–7005.5 @ 19:40Z | no | OPPOSITE_EDGE 7021.5 (before FVG), X1000 6991.5 (before FVG), X1272 6983.25 (before FVG), X1618 6973 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 1.5 | BULLISH | RTH | 7153–7180.5 (6 bars) | 2026-11-24T14:40Z, ext 7152.25 | 7187–7209 @ 15:00Z | no | OPPOSITE_EDGE 7180.5 (before FVG), X1000 7208 (before FVG), X1272 7215.5 (before FVG), X1618 7225 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 1.5 | BEARISH | OVERNIGHT | 7069.5–7086.5 (8 bars) | 2026-11-25T13:30Z, ext 7089 | 7021–7058.25 @ 14:50Z | no | OPPOSITE_EDGE 7069.5 (before FVG), X1000 7052.5 (before FVG), X1272 7048 (before FVG), X1618 7042 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 1.5 | BEARISH | RTH | 7353.25–7367.75 (11 bars) | 2026-11-30T20:40Z, ext 7383.75 | 7356.75–7363.75 @ 21:10Z | yes | OPPOSITE_EDGE 7353.25 (before FVG), X1000 7338.75 (before FVG) | INVALIDATED (FVG_CLOSED_THROUGH) |
| 1.5 | BULLISH | OVERNIGHT | 7368.5–7377.75 (11 bars) | 2026-12-01T10:10Z, ext 7364 | 7375.75–7380.5 @ 10:50Z | no | OPPOSITE_EDGE 7377.75 (before FVG), X1000 7387, X1272 7389.5, X1618 7392.75 | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BEARISH | RTH | 7300.25–7347 (6 bars) | 2026-11-19T16:50Z, ext 7354 | 7280.5–7330 @ 17:10Z | no | OPPOSITE_EDGE 7300.25 (before FVG), X1000 7253.5 (before FVG), X1272 7240.75 (before FVG), X1618 7224.5 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BEARISH | OVERNIGHT | 7069.5–7086.5 (8 bars) | 2026-11-25T13:30Z, ext 7089 | 7021–7058.25 @ 14:50Z | no | OPPOSITE_EDGE 7069.5 (before FVG), X1000 7052.5 (before FVG), X1272 7048 (before FVG), X1618 7042 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BULLISH | RTH | 7006–7058.5 (6 bars) | 2026-11-25T16:20Z, ext 7001.5 | 7048.75–7087 @ 17:20Z | no | OPPOSITE_EDGE 7058.5 (before FVG), X1000 7111 (before FVG), X1272 7125.25 (before FVG), X1618 7143.5 | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BEARISH | OVERNIGHT | 7244.75–7253.75 (6 bars) | 2026-11-26T05:30Z, ext 7254.75 | 7228–7237.75 @ 06:20Z | no | OPPOSITE_EDGE 7244.75 (before FVG), X1000 7235.75 (before FVG), X1272 7233.25 (before FVG), X1618 7230.25 (before FVG) | COMPLETE (ALL_TARGETS_HIT) |
| 2 | BULLISH | OVERNIGHT | 7223.75–7238.25 (7 bars) | 2026-11-26T11:10Z, ext 7216 | 7238.5–7238.75 @ 12:20Z | yes | OPPOSITE_EDGE 7238.25 (before FVG), X1000 7252.75 | INVALIDATED (FVG_CLOSED_THROUGH) |
| 2 | BEARISH | RTH | 7352–7370 (12 bars) | 2026-11-30T20:40Z, ext 7383.75 | 7356.75–7363.75 @ 21:10Z | yes | OPPOSITE_EDGE 7352 (before FVG) | INVALIDATED (FVG_CLOSED_THROUGH) |
| 2 | BULLISH | OVERNIGHT | 7366.25–7377.75 (12 bars) | 2026-12-01T10:00Z, ext 7364 | 7375.75–7380.5 @ 10:50Z | no | OPPOSITE_EDGE 7377.75 (before FVG), X1000 7389.25, X1272 7392.5, X1618 7396.25 | COMPLETE (ALL_TARGETS_HIT) |

### What the numbers say (plain language, small sample)
- **Sample:** 5 FVG setups at 1.5× and 7 at 2.0×.
  - Three market moves appear in both runs: 11/25 13:30Z bearish, 11/30 20:40Z bearish, and 12/01 ~10:00Z bullish (the last with slightly different ranges).
  - So the two runs together hold 9 distinct setups. Every group is under 30, and most groups have 1–2 setups. No hit rate here should be used.
- **Most of the move happens before the 10m FVG is confirmed.**
  - At 1.5×, the 1.0× target had already been reached in 4 of 5 setups when the FVG bar closed. Only 1 of 2 open 1.272× targets and 1 of 2 open 1.618× targets were hit afterwards.
  - At 2.0×: 2 of 3 open 1.0× targets, 1 of 3 open 1.272× and 2 of 4 open 1.618×.
- **Retests:** 1 of 5 setups came back into the FVG at 1.5×, and 2 of 7 at 2.0×. Each retested setup was later invalidated by a close through the FVG (1 of 1 and 2 of 2).
- **Median MFE / MAE from the FVG close:** 12.25 / 12.875 pts (1.5×) and 12.25 / 19.375 pts (2.0×). The sample is too small to judge.
- **Sessions:**
  - At 1.5×: OVERNIGHT 2 FVG setups, RTH 3.
  - At 2.0×: OVERNIGHT 4, RTH 3.
  - Too few to compare.

## 3. Window stability of the live section (review fix L1)
The live `amdCycle` runs on the snapshot's rolling window of about 120 bars. The detector depends on its path: one range is tracked at a time, and an early range can block a later one. So a window that starts at a different bar can, in principle, find different ranges than the full history.

**Measured on this sample only.** The 120-bar window was re-run at every 10-minute step and compared with the full-history run, for every event observable after the first full window:

| Threshold | Events | Window-only ids | Ids missing from the window |
|---|---|---|---|
| 1.0× | 3 | 0 | 0 |
| 1.5× | 125 | 0 | 0 |
| 2.0× | 196 | 0 | 0 |

- The earlier version of this section compared a different set (it also counted events from before the warm-up). It reported 2 extra ids at 2.0×, which was wrong.
- Ranges now end at every halt, which limits how far back the path dependence reaches. It is **not proven** stable on other data.
- **Before any threshold change,** the live section must do one of two things: drop events from setups whose range starts in the window's first 20 bars (ATR(14) plus the 6-bar range), or be fed a longer history. Then re-measure on a longer sample.
- The full-history replay remains the authority for statistics. A prefix run equals the full run up to its time at every threshold (no lookahead).

## 4. Case Study 001 (11/30 to 12/01): the owner's AMD example
**Owner's read:** "accumulation, manipulation, then move down… could move up to grab liquidity at B then move down". B = **7376.50** (Submicro B, 11/30 12:30 AZ).

**What the bars show (AZ, bar start times):**
- 08:40–10:40: price held 7327–7361.75.
- 10:50–11:10: a push to **7379.50** (11:10 bar). This area is near B. In this bar data the 12:30 AZ bar's high is 7366, so the owner's 12:30 time does not match the bar where 7376–7379 traded. To confirm with the owner.
- 11:30–13:20: a tighter range, about 7352–7370.
- 13:30: wick to 7372, closes back inside.
- 13:40: wick to 7376.25.
- **13:50: wick to 7383.75 (through B), then a close at 7346.50.**
- 14:00: low 7336.
- 15:00–16:00: the daily halt.

**What the detector flagged:**
- **1.0× (owner default): not flagged.**
  - No 6-bar range fit within 1.0 × ATR (ATR about 15.5 pts at 10:40, 14.9 at 11:10, 10.8 at 13:40) before either push to B.
  - The first 1.0× range of the period came after the halt: 16:10–17:10 AZ, 7364.75–7376.25. It gave a BULLISH sweep of 7364.75 (reclaimed 17:40, extreme extended to 7352.75 at 18:40) and no FVG within 2 h. It ended `EXPIRED` at 19:40 AZ.
- **2.0×, the 10:50–11:10 push to 7379.50: a break, not a sweep.**
  - At 2.0× a range of 7327–7361.75 was found at 09:40 AZ (from the 08:40 bar).
  - The 10:50 bar wicked to 7376.75. The 10:50, 11:00 and 11:10 bars closed at 7370.75, 7372.50 and 7377.50, all above 7361.75.
  - So the range ended at 11:20 AZ, the close of the third outside bar. Owner §2A/2B: closes outside = break.
- **1.5×, the 13:30–13:50 push through B: flagged as a BEARISH AMD cycle.** At 2.0× it is the same, with a range of 7352–7370.

| AZ time (bar close = when it was knowable) | Event |
|---|---|
| 12:40 | AMD_ACCUMULATION: range 7353.25–7367.75, from 11:40 (6 bars) |
| 13:40 | AMD_SWEEP (high side): wick 7372, closed back inside; invalidation = a close above 7372 |
| 13:50 | AMD_SWEEP_EXTENDED: extreme 7376.25 (new invalidation level) |
| 14:00 | AMD_SWEEP_EXTENDED: extreme **7383.75** (new invalidation level) |
| 14:10 | AMD_FVG: **7356.75–7363.75**, CE 7360.25, sweep extreme 7383.75. Structure break = a close below the range low. The opposite edge 7353.25 and the 1.0× level 7338.75 were already hit by then (low 7336 at 14:00). |
| 14:20 | AMD_RETEST (high 7358.25, into the FVG) |
| 15:00 | The range ends `GAP_INTERRUPTED` at the halt; the setup keeps running on clock time |
| 16:10 | AMD_INVALIDATED: the first bar after the halt closed at 7376.25, through the FVG |

- The 1.272× (7334.75) and 1.618× (7329.75) targets were not reached.
- Before that, at 12:50 the same range gave a BULLISH sweep of its low (7350.50). It was invalidated at 14:00 by the close at 7346.50.
- **12/01, the same zone idea:**
  - At 1.5×, a range of 7395–7422 formed from the 08:40 AZ bar. Its BEARISH high-side sweep was confirmed at 12:10 AZ (wick 7422.75).
  - The extreme extended to 7423.25 (13:30 close) and 7423.50 (13:40 close).
  - It was **invalidated at 13:50 AZ**: the 13:40 bar, which also made the **7428.25 high**, closed at 7426.50, above the extreme.
  - The owner's confluence cluster (the W3 0.618 at 7430.75 and the zone midline 7432.75) sits just above that high. Tags were not point in time, so no confluence tag is claimed here.

**Summary:** the owner's "move up to grab B, then move down" matches the 1.5× BEARISH cycle at 13:30–14:10 AZ. The v1 default (1.0×) does not see it, because no 6-bar range fits inside one ATR.

## 5. Open questions for the owner
1. Accumulation width: keep 1.0 × ATR, or replay with 1.5×?
2. Sweep extreme: follow further wicks until the FVG (current), or fix it at the first sweep bar?
3. Should Phase 2 test a 5m FVG after a 10m sweep, so the confirmation is earlier?
4. Case 001: B at 7376.50 at 12:30 AZ. Which bar did you mean? This feed traded 7376–7379.50 at 10:50–11:10 AZ and 7376.25–7383.75 at 13:40–13:50 AZ.
5. A setup that is still open runs across the daily halt (the 11/30 setup was invalidated by the first bar after the halt). Keep that, or end open setups at the halt too?
6. OK to run the full replay on the Render Replay archive (read-only, section 1)?
