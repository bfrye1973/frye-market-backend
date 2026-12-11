# Engine 29 Step 0 — v1 baseline and Replay extraction (#792)

Pinned to `main` @ `1fddfb2aca06177bb51af01e04470ae66cfc026e`. Synthetic fixtures only in the repo. No raw market rows appear in this document.

> **What the golden does NOT freeze (read this first):** it is a synthetic *component* baseline of four lanes plus the `downstreamContext.v1` key shape. It does **not** freeze:
> - the real full assembler output (`buildCrossMarketStress`)
> - source / provider quality or freshness behaviour
> - the 1W/1H group states
> - cross-repo consumer outputs (Engine 25, Engine 27, the dashboard)
>
> Those are protected by the existing suites and, for Engine 25, by the byte-identical requirement in Step 3. A curated metadata-only live contract baseline (field names, types and enums from a real build, with no market values) is proposed for Step 1c.

## 1. Frozen v1 behaviour (golden)
`services/core/qa/engine29Step0/goldenScenario.js` drives the **current v1 functions** through one deterministic synthetic ES session (87 ten-minute steps, built 7 min into each bar so the latest 10m bar is still forming, as in production). It carries state forward the way the job does:

| Lane | v1 functions driven | States the scenario reaches |
|---|---|---|
| 30m Parent MOVE | `deriveAdaptiveDirectionalMove` → `resolveDirectionalMoveParent` | established UP/DOWN, continued, persisted through a pause, invalidated by retracement |
| 10m live (legacy monitor) | `buildEngine29SqueezeTransitionMonitor` | 9 states, including `UPSIDE/DOWNSIDE_MOMENTUM_*`, `COUNTERTREND_*_FADING`, `CONSOLIDATING_NEAR_LOWS`, `RANGE_COMPRESSION` |
| Liquidity / auction | `buildEngine29MacroLiquidityMap` → `detectEngine29TrapAuctionEvent` (with prior-approach carry) | `TESTING_HIGH` from BELOW, `TESTING_LOW` / `ACCEPTING_BELOW` / `SWEPT_LOW` from ABOVE on a synthetic zone |
| Squeeze v2 campaign | `buildEngine29SqueezeV2Campaign` over scripted observations | WATCH → FORMING → ACTIVE → HOLDING → WEAKENING → TRANSITIONED_TO_BROAD_MOVE |
| `downstreamContext.v1` | `buildEngine29DownstreamContext` | key shape frozen; `eligibleForEngine4:false` for liquidity and trap |

**Fixtures:**
- `services/core/tests/fixtures/engine29Golden/v1/session-a.json`
- `services/core/tests/fixtures/engine29Golden/v1/downstream-context-v1-shape.json`

**Test:** `services/core/tests/engine29V1Golden.test.js` checks four things:
- the harness is deterministic
- every step matches the frozen output
- the scenario still covers every state family
- the contract shape is unchanged

**Rule:** the fixtures are regenerated (`--write`) only for an owner-approved v1 change, in the same PR, with the diff explained.

**Not covered by the golden (and why):**
- **1W/1H group states:** covered by the existing `runOverallStateAcceptanceTests` and moved as a unit in Step 3 with byte-identical Engine 25 output.
- **Trap state resolution after the auction:** needs Engine 25 participation and cross-market inputs; covered by `engine29TrapDetectionPhaseB` and `engine29P0ZoneMatrix`.
- **Squeeze v2 scoring math:** owner-locked; covered by its own tests.

## 2. All current tests (baseline run on the pinned SHA)
- 29 Engine 29 test files plus the direct-consumer suites (Engine 25 orchestration, Engine 4 consumption, Engine 27 context): **287/287 pass**.
- Both legacy acceptance scripts pass, 5/5 each.
- The Step 0 suites (golden + scripts) pass, 10/10.

`npm ci` fails on a clean checkout: `package-lock.json` is out of sync with `package.json` (`luxon`). The new workflow uses `npm install --package-lock=false`, like the existing Engine 29 workflows. The lock-file fix is left to its own PR.

## 3. Replay extraction (read-only; rev 2 after ChatGPT F01–F04)
`services/core/qa/engine29Step0/extractReplayCohorts.js` reads **recorded** `downstreamContext.v1` objects and never recomputes them. It reports, per **ES Globex session day** (named by the ET date the session closes at 17:00 ET; open/close also shown in AZ time):
- **Coverage against the expected session (F01):**
  - expected open minutes from the weekly CME calendar (holidays not modelled, and labelled so)
  - expected vs actual observations at the 3-min cadence
  - leading, interior and trailing gaps measured in *open-session* minutes across the whole series, so they span UTC midnight, the daily break and the weekend
  - status: `VERIFIED_COMPLETE_AT_CADENCE` / `PARTIAL` / `MISSING` / `SAMPLED_UNVERIFIED` / `NO_GLOBEX_SESSION`. A single point or a late start is never called complete.
- **Provenance (F04):**
  - source type and range, thresholds
  - per-day files seen / accepted / rejected by reason
  - days with no directory, duplicate timestamps, HTTP status counts
  - days without data report `null` / `NO_DATA`, never zero events
  - sampled transition lists are labelled lower bounds with inexact times
- **Session days vs source dates (F05):** `--from` / `--to` are **session days** (ET close dates) in both modes. A session opens the previous evening (18:00 ET = 23:00Z in winter / 22:00Z in summer = 16:00 / 15:00 AZ), so the tool derives the source dates to read from the session calendar:
  - UTC folder dates for receipts (e.g. session Dec 8 → folders Dec 7–8)
  - Arizona dates for ES Replay
  It then keeps only observations whose own session day is in range, and counts the rest as `outsideRequestedSessions`. Source provenance is reported per source date (`perSourceDate`), never attached to a session day.
- **Content:** Parent transitions, 10m live state changes and direction flips per session hour, the "not material" share, Squeeze v2 transitions (with counter-to-Parent), liquidity / trap transitions with the zone id, global and per-lane health.

**Two sources:**
| Source | Use | Cost | Exact? |
|---|---|---|---|
| `--receipts /var/data/replay/engine29` | run where the disk is mounted (Render shell / one-off job); **writes nothing** | ~50 KB per receipt; `--max-files` bound (default 50,000) | exact transition times, real coverage |
| `--es-replay <api> --stride N` | ES Replay HTTP | **~13 MB per snapshot** | labelled `SAMPLED_EVERY_N_SNAPSHOTS`; no gap claims |

### ES Replay coverage found (snapshot counts, HTTP `replay/es/times`, checked Dec 11 16:30 AZ)
| Date | Snapshots | Date | Snapshots |
|---|---|---|---|
| Nov 20, 23, 24, 25, 26, 27, 28 | **0** | Dec 4 (Fri) | **0 (missing trading day)** |
| Nov 29 (Sun) | 160 | Dec 5, 6 (weekend) | 0 |
| Nov 30 | 454 | Dec 7 | 400 |
| Dec 1 | 456 | Dec 8 | 1,061 |
| Dec 2 | 449 | Dec 9 | 841 |
| Dec 3 | 531 | Dec 10 | 781 |
| | | Dec 11 | 638 |

- ES Replay holds **9 trading days** (Nov 30 – Dec 11) and is **missing Dec 4**. Nov 23–24 snapshots referenced in older test fixtures are no longer served.
- The receipts directory (written since the P0 work around Nov 23) may reach further back. **That's unverified until it's run on the disk.**

### Proof run (sampled, Dec 11, stride 30 → 22 contexts, labels only)
- **Parent:** DOWN → UP (sampled at 10:48Z) → DOWN (14:24Z) → none (16:09Z) → UP (17:09Z) → DOWN (20:15Z sample; the live record shows it was established 20:00:46Z).
- **Squeeze v2:** one counter-to-Parent `SQUEEZE_WATCH` (UP, 08:51Z), back to none by 10:12Z.
- **Liquidity:** 14 sampled state changes, mostly `TEST_LOW` / `SWEEP_LOW` at an owner zone; no trap.
- **Health:** global `dataDegraded` true in **100%** of samples (rates group). Per lane: Engine 25 participation degraded in 23%, squeeze in 18%, every ES lane 0%.
- **10m live:** 64% of samples carried `ES_10M_MOVE_NOT_MATERIAL`, yet the state labels were things like `SQUEEZE_WEAKENING`, `COUNTERTREND_*_FADING` and `BROAD_MOVE_NARROWING`.

This run proves the extractor works on real records. **It isn't the baseline measurement:** it's one day, sampled, with no exact times. Re-run with rev 2: `2026-12-11 SAMPLED_UNVERIFIED obs=22/460`, now correctly labelled sampled rather than given a coverage verdict.

### Reader safety (F02, F03)
- **Accepted:** only `YYYY-MM-DD` day directories and the exact receipt filename pattern (`<ISO time with - for : and .>-<uuid v1-8>.json`, whose date must match the directory). This is the same pattern as `verifyImmutableReceipt.js`.
- **Refused and counted by reason:**
  - symlinked root, day directories or files
  - non-regular files
  - anything resolving outside the root
  - files over 4 MiB
  - unparsable JSON
- **How a file is read:** opened with `O_NOFOLLOW`, re-checked with `fstat` (same inode/device), bounded by `--max-files` (sets `truncated`).
- **Never touched:** the content of a rejected entry is never read or echoed.
- **No writes:**
  - In `--receipts` mode, `--out` is refused (exit 2). `--out` is refused under `/var/data` in any mode.
  - Default stdout is aggregated counts per day.
  - `--detail` adds per-day transition lists: labels and timestamps only, no prices.

### Production read: exact command and boundary (NOT authorized yet)
The PR review and the Step 0 approval do **not** authorize running this on production. Brian must approve the run separately. The proposed one-time run, by Claude through the Render shell on `frye-market-backend-1`, at a time Brian picks outside RTH:
```
cd /opt/render/project/src && \
node services/core/qa/engine29Step0/extractReplayCohorts.js \
  --receipts /var/data/replay/engine29 --from <first session day> --to <last session day> --max-files 50000
```
- **Read-only:** no `--out`, no file writes, no deploy, schedule, env var or code change.
- **Output:** counts printed to the shell only. A summary goes to #792 (counts and labels; no prices, no raw rows, no secrets).
- **Second pass only if Brian also approves it:** `--detail` for per-day transition timestamps, kept private (not on GitHub).
- The script runs from the deployed code, so it can only be run after this PR is merged and deployed. The read itself is separately authorized.

## 4. What Step 4–5 measurement needs (owner OK requested in the PR)
1. Run `--receipts` on the Render disk (read-only shell or one-off job) for every day available. Report coverage per day, with gaps labelled.
2. Cohorts to tag:
   - Globex vs RTH
   - the contract roll (the Dec contract rolls this week)
   - rates outage days
   - the squeeze watches / false positives
   - zone tests / rejections / traps
   - duplicate refreshes
   - the 10 paper trades and the 104 Engine 4 zone-edge touches (Nov 26 – Dec 10)
3. Keep the outputs **off** public CI artifacts and issue comments (they contain derived levels). Summaries go to #792; files go to the private Replay disk.
