# Engine 22 Scorer report: Fib levels and the confluence rule (A2, issue #455)

**Status:** first numbers, 2026-12-02 (as of 23:10Z). **NOT CALIBRATED.** Research only: no buy/sell, no Engine 6 permission.

## Bottom line
- The sample is far too small to say whether Fib levels work.
  - 44 published Micro/Submicro levels have a final outcome. Only **4 were touched** while their map was still valid, and **2 of 4 reversed**.
  - 3 of the 4 touches come from **one leg on one day** (Submicro W4 wave B, Dec 2), so they are not independent.
- **Fib vs random:** no measurable difference yet.
  - Touch rate: Fib 0.070 vs random 0.076 (43 levels, K = 200, p = 0.74).
  - Reversal after a touch: Fib 0.67 (n = 3) vs random 0.49 (p = 0.32).
- **Confluence rule:** **0 scored cases.**
  - Five Fib/zone clusters were published and never reached. Two more are still open.
  - The owner's example (Submicro W3 0.618 at 7430.75 vs midline 7432.75; top 7428.25) cannot be scored forward. The card first showed 7430.75 at 21:30Z (A12), and the W3 top came earlier, on the 20:40Z bar. It is logged as an owner-reported case, not a measured one.

## Method (as built)
| Item | Rule |
|---|---|
| Published levels | The real card builder (`buildOwnerNov29LowerDegreeResearchV1`), sampled every minute, point in time. A level counts from the first minute the card shows it as an **active** map, until it leaves the card. History (`w3History`), the scenario the owner did not choose, and B-up levels after the owner marked B are not active. Levels already shown at the first sample are dropped, because their publish time is unknown. Ledger ids (level identity + publish minute) therefore do not depend on `--from`. |
| Broken maps | A scenario map stops counting at the close of the first closed 10m bar that breaks it under the card's decider rules, captured at the map's publish: B-up and C-down on a close above the W3 high / B ceiling / flat max, W5 on a close below the W4 first low, all scenario maps on a close below the W1 high. A touch on the breaking bar itself still counts. The scorecard also prints the run with breaks ignored, for comparison. |
| Bars | Closed 10m bars only. Wick highs and lows. A bar counts only if it **starts** at or after the publish minute. |
| Approach side | The close of the last closed bar before publish that is not exactly at the level: above the level = approach from above. |
| Touch | First closed bar whose low (from above) or high (from below) reaches the level exactly (tolerance 0). Time to touch = touch-bar close minus publish. |
| Reversal | A move of ≥ X **against the approach**, measured from the level, within N **subsequent** closed bars. The touch bar never counts, because its high/low order is unknown. X = 10% of the parent wave; N = 3 (Submicro) or 6 (Micro). |
| Parent wave | W2 retracement, W3 extension and W5×W1: W1. W4 retracement and W5×W3: W3. B-up and C-down: wave A. |
| Tradeable | MFE/MAE from the level in the reversal direction over 1 / 3 / 6 bars after the touch bar (+10/+30/+60 min). Gross points, floored at 0, before costs. |
| Random baseline | For every Fib level, 200 levels at uniformly random ratios inside the same map's ratio span, with the same anchor, parent length, publish window and break, scored the same way. Seed 455, so the baseline can be reproduced. One-sided p = share of random replications at or above the Fib rate. Controls are their own ledger records, written only once every random level is final. A control still open is re-evaluated on later runs. |
| Confluence | A published Fib level within 3.00 of a NEG zone midline (zone in force at publish), then a closed bar within 3.00 of the cluster [Fib, midline]. Wave end = the extreme after the trigger, confirmed by a **later** bar moving ≥ X back. HIT if the extreme stays within X of the cluster edge (also reported: within 3.00). If price overshoots by more than X, the case is a MISS. |
| Roll | ESZ6 → ESH7, Dec 11–18: levels published inside the roll are excluded, and open windows stop at the roll start. |

## First numbers (2026-11-18 → 2026-12-02 23:10Z, 1,449 closed 10m bars)
| Group | Final levels | Touched | Reversed / resolved | MFE/MAE +10 | +30 | +60 |
|---|---|---|---|---|---|---|
| All | 44 | 4 | 2/4 (0.50; Wilson 95% 0.15–0.85) | 4.6 / 2.1 | 7.1 / 2.3 | 9.3 / 5.2 |
| Micro | 13 | 1 | 0/1 | 1.0 / 2.8 | 4.3 / 3.5 | 4.3 / 9.0 |
| Submicro | 31 | 3 | 2/3 | 5.8 / 1.9 | 8.1 / 1.9 | 10.9 / 3.9 |

Median time to touch: 30 min. 19 published levels are still open and untouched (they are not in the ledger yet).

**Fib vs random uses 43 levels, not 44.** The Micro W3 1.000 7398.00 outcome is final. Its random controls are not, because they sit in a window that is still open (the Micro W3 map is still on the card) and some are untouched. That control is re-evaluated on every run and joins the comparison once it is final.

The touches (all 6 found; 2 do not count with decider breaks on):

| Level | Approach | Touched (closed) | X | Reversal | MFE/MAE +30 | Counts? |
|---|---|---|---|---|---|---|
| Micro W3 1.000 7398.00 | above | 12/02 02:30Z | 41.5 | no | 4.25 / 3.50 | yes |
| Submicro B-up 0.618 7410.00 | above | 12/02 12:10Z | 4.8 | yes (1st bar) | 13.75 / 0.00 | yes |
| Submicro B-up 0.786 7418.00 | below | 12/02 12:20Z | 4.8 | no | 2.50 / 5.75 | yes |
| Submicro B-up 0.900 7423.50 | below | 12/02 12:30Z | 4.8 | yes (1st bar) | 8.00 / 0.00 | yes |
| Submicro B-up 0.500 7404.50 | above | 12/02 14:30Z | 4.8 | yes (1st bar) | 33.75 / 11.50 | **no**: B-up map broken at the 13:40Z close (bar starting 13:30Z) |
| Submicro B-up 0.382 7398.75 | above | 12/02 14:40Z | 4.8 | yes (1st bar) | 39.50 / 5.75 | **no**: B-up map broken at the 13:40Z close (bar starting 13:30Z) |

**Scenario 1 break.** The 10m bar starting 13:30Z closed at 7432.75 (at 13:40Z), above the W3 high 7428.25. That broke scenario 1 under the decider in force (`SCENARIO_1_BROKEN_OWNER_TO_DECIDE` on the card's touch layer), so the B-up map is broken at the 13:40Z close (bar starting 13:30Z).
- **Both ways:** with breaks respected, 4 touched and 2/4 reversed. With breaks ignored, 6 touched and 4/6 reversed.
- The owner revived scenario 1 at 17:25Z (A16: expanded flat, B 7438.25, flat B allowed up to 7457.75). That decision came after these touches, so it does not un-break them point in time.

The B-up 0.382 / 0.5 / 0.618 levels were already below price when they were published at 11:55Z. Their touches are pullbacks from above, so they are not B-leg resistance tests. Their X is small (4.8 points), which makes a "reversal" easy to reach.

**Sensitivity of the reversal rate** (breaks respected; X % of parent / N bars):

| X | N = 2 | N = 3 | N = 6 |
|---|---|---|---|
| 5% | 3/4 | 3/4 | 3/4 |
| 10% | 2/4 | 2/4 | 3/4 |
| 15% | 2/4 | 2/4 | 2/4 |

## Confluence cases
| Fib level | Zone midline | Gap | Status |
|---|---|---|---|
| Submicro W2 0.500 7173.00 | 7175.00 | 2.00 | not reached (final) |
| Micro W3 1.618 7802.25 | 7802.00 | 0.25 | not reached (final) |
| Submicro W3 0.382 7351.50 | 7351.875 | 0.38 | not reached (final) |
| Submicro W3 0.618 7430.75 | 7432.75 | 2.00 | not reached in its window (published 21:30Z, after the 20:40Z top) |
| Submicro W3 2.000 7894.00 | 7892.625 | 1.38 | not reached (final) |
| Submicro W5 0.618 7507.00 (scenario 2) | 7505.00 | 2.00 | not reached (final) |
| Submicro W4 0.382 7350.00 | 7351.875 | 1.88 | open |
| Micro W3 1.272 7511.00 | 7513.125 | 2.13 | open |

**Hit rate: none yet (0 resolved).** Minimum sample:
- **50 resolved cases** before the hit rate is quoted as an estimate. This is the Engine 22 default. At n = 50 the 95% interval is still about ±14 points.
- About **100** before it could become a probability label.
- Until then: `NOT CALIBRATED`, with n shown.

## Limits (read before using any number)
1. **Data.** The stored archive (Render disk `/var/data/replay`, Engine 2C research archive) is not reachable from here and needs owner OK. These numbers use only what the live endpoint serves:
   - `/api/v1/futures/ohlc?symbol=ES&timeframe=10m` = 14 days.
   - Published maps only exist from 2026-11-29 20:54Z.
   - Bars were not committed.
2. **Publish time is the owner decision time, not what production showed.** Levels come from today's card builder and anchor file, replayed point in time from each anchor's `publishFromUtc`. Production only showed a change after its PR merged and deployed:
   - A12 (dual W3 maps): 21:30Z → merged 22:11Z
   - A14 (W4 card): 00:00Z → merged 04:32Z
   - A15 (B-up / W5 scenarios): 11:55Z → merged 12:48Z
   - A16 (C-down): 17:25Z → merged 18:01Z

   All three counted B-up touches (12:10, 12:20, 12:30Z) came **before** the B-up map was in production. On a "visible in production" basis, only the Micro 7398.00 touch remains (0/1). Zone versions are dated by git commit time, which is also earlier than deploy. The scorer does not replay old code versions.
3. **Zones are a proxy.** Confluence uses every NEG zone in `es-smz-manual-zones.txt` in force by git commit time, not the single zone Engine 26 had selected as active (`zoneActiveVerified: false`). The Engine 26 selection history is not reachable.
4. **Bar size.** The assignment uses 10m bars (N = 3/6). The Engine 22 GPT comment on #455 (Nov 30) said 5m bars (15/30 min). The 10m rule is implemented, and N can be changed in the config.
5. **Not independent.** The touches cluster in one leg. MFE/MAE are gross points: no stop, no costs, no entry rule. Nothing here is a trade signal.

## How to run / accumulate
```
node services/core/scripts/engine22FibScorecard.js --bars <10m bars file or URL> --zones-git \
  [--ledger /var/data/replay/engine22-fib-score-ledger.jsonl] [--as-of <ISO>] [--sensitivity] [--json] [--dry-run]
```
- The ledger is append-only JSONL (`ENGINE22_FIB_SCORE_LEDGER_PATH`).
- Only final outcomes are written, once per level (identity + publish minute) and config hash. Random controls are separate records, written once final. Pending outcomes are recomputed on every run. `--dry-run` reports what it would append.
- Each run adds the levels that became final since the last run. Run it daily (or from the archive, with owner OK) to grow the sample.
- Code: `services/core/logic/engine22/scorer/`. Tests: `services/core/tests/engine22FibScorerA2.test.js` (synthetic bars).
