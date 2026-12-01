# Engine 2 Zone Finder v1 (issue #484): research only, SHADOW only

This tool learns how the owner draws his negotiated (NEG) and parent zones. It proposes zones in shadow and scores them against his zones.
- It never writes `services/core/data/es-smz-manual-zones.txt`.
- It never touches the LIVE chart.
- It uses no buy/sell wording.

## Files
| File | Purpose |
|---|---|
| `ownerZoneHistory.core.js` | Parses every git version of the owner zones file into a point-in-time dataset: kind, edges, midline, first-seen commit time, removed time, lineage, price basis |
| `zoneFinder.core.js` | Baseline volume-profile proposer (HVN clusters, shelves, value area), plus scoring: IoU, midline distance, timing and first-touch reaction |
| `engine1Method.core.js` | The owner's old Engine 1 method, used as a second proposer and as candidate features (read-only imports, nothing changed) |
| `volumeProfileCore.vendored.js` | Verbatim copy of `engine18VolumeProfileCore.js`. Engine 18 is not on `main` yet. |
| `runZoneFinder.mjs` | Shadow run. Bars come from local files and outputs go to a folder outside the repo. |
| `zoneFinder.test.js` | Unit tests, synthetic fixtures only |

```
node scripts/research/engine2ZoneFinder/runZoneFinder.mjs --contract ESZ6 \
  --bars1h /tmp/esz6_1h.json --bars30m /tmp/esz6_30m.json --bars5m /tmp/esz6_5m.json --out /tmp/zf-out
```
Bars are licensed data. Keep them out of the repo, and never commit the outputs.

## Where the owner-zone history lives (and its gaps)
- **Source:** the zones file and its git history. The owner confirmed on 2026-12-01 that there is no other archive.
  - `main` was re-rooted on 2026-11-24: commit `e42a16815` has no parent.
  - The older history (2026-05-12 to 2026-11-24) is reachable only via other refs: `engine18b-*`, `probe18`, `dbo18`. The loader uses `git log --all --full-history`.
- **Gap:** there are no versions between 2026-10-27 06:55 and 2026-11-24 17:12 (MST).
  - Zones that first appear at `e42a16815` are marked `UPPER_BOUND_HISTORY_GAP`.
  - For timing, they are checked as of the gap start, so no lookahead is possible.
- **First version (2026-05-12):** it holds SPY-scale prices (~690). It is skipped as `NON_ES_SCALE`.
- **Basis shift:** on 2026-09-29 (`02ab744a0`) 14 zones moved by exactly +67.50 points.
  - This matches the ESU26 to ESZ26 adjustment documented in `services/core/logic/rollover/esManualZoneRolloverAdapter.js`.
  - Zones after the shift are labeled `MESZ26_OUTRIGHT_OWNER_STATED`. The owner said on issue #484 that MESZ26 is on the same scale as ESZ6 outright.
  - Earlier zones are labeled `UNCONFIRMED_ERA_0`. They are kept in the dataset but not scored.
- **Duplicates:** zones that appear twice in one version are kept once. The NEG 7325.25-7378.50 duplicate on lines 2 and 7 is an example.
- **First-seen time:** this is the commit time, when the owner saved the file to GitHub. It may be later than when he drew the zone.
- **HAND-zone history:** the Engine 18 R2 history (`engine18HandZoneR2History.js`) is encrypted in private R2 and is not readable from a dev session. It is not used.

## Engine 1 method summary (old owner code: hints to test, not ground truth)
1. **Engine 1, SPY** (`smzEngine.js`, `smzInstitutionalRubric.js`)
   - Bucket the 1h/4h price grid by ATR. A bucket qualifies at ≥5 touches on 1h or ≥3 on 4h.
   - Score each bucket with a 0-100 rubric:
     - compression duration, tightness and pocket (max 45)
     - failed attempts and wick clarity (max 18)
     - retest (max 14)
     - displacement (max 8)
     - 4h agreement (max 10)
     - context (max 5)
     - 2-month pocket memory (max 15)
     - minus a break penalty
   - Keep zones scoring ≥75 (if none, keep the top 12). Re-anchor each zone to the last tight 6-24 bar consolidation before a 2-bar 1h exit, then collapse overlaps into parent structures.
   - Each structure gets a POCKET child: a 3-8 bar window ≤4 points wide, with `negotiationMid` set to the median close.
   - The thresholds are in SPY points (≤4 pt structures). On ES nearly everything is demoted to "micro".
2. **Engine 1B, ES shelves** (`esSmzShelvesScanner.js`)
   - Scan 30m windows of 4, 6 or 8 bars, 3-18 points wide, with body/range ≤0.65 and overlap ≥0.55.
   - Require a breakout within 8 bars of ≥0.45 ATR, plus a 1h confirmation boost.
   - Classify each shelf as accumulation or distribution by 3-day and 7-day relevance.
3. **Smart Money Zones checklist** (Frye-Dashboard `checklistEngine.js` / `smartMoneyEngine.js`), 100 points in total:
   - 1H wick tests ≥3 (10) and 10m wick tests ≥7 (10)
   - correct wick direction (10) and bodies stay outside (10)
   - volume absorption, effort ≠ result (15)
   - liquidity sweep / SFP (10)
   - 4H displacement candle (10)
   - 4H true gap (10)
   - 4H confirmation (10)
   - zone not exhausted (5)
   - Re-expressed point-in-time. The original reads bars after the event for the SFP reclaim and the 4H exhaustion check.

The run scores each rule by its pass rate on the owner's zones minus its pass rate on volume-profile zones he did not draw, both measured when he drew his zone. The verdicts are HELPS / NO_SIGNAL / POINTS_AWAY / TOO_FEW. Keep only rules that HELP, and only after the owner confirms.
