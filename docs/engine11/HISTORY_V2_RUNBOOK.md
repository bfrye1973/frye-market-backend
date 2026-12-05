# Engine 11 history v2 — runbook

## What it is
- **2020+ Continuous ES UNADJUSTED research history.** It's rebuilt from Massive and stored on Backend-1's **persistent disk** at `/var/data/replay/engine11`. It no longer depends on a GitHub Actions artifact; the artifact expired on 2026-12-02 and the chart lost its history.
- **Coverage:** 2020-03-01 → `asOf` 2026-12-05T00:00Z, which is the Friday Dec 4 close.
- **Size:** 768,364 rows in 772 pages: 5m 477,815 · 10m 239,119 · 1h 39,929 · 4h 9,452 · 1d 1,670 · 1w 325 · 1mo 54.
- **Pinned dataset:** `research-dataset:8fdd3630…9897965` / `price-basis:5e3c36ed…c9b5c`. The backend pin lives in `services/core/logic/engine11/historyV2/pins.js`; the frontend pin is the same values.
- **Research only:** no trading authority. It's not used by Engine 3/6, Replay or LIVE OHLC.

## Proof
- **Data:** the owner-approved Massive download of Dec 4 2026 (Phase A ESZ4–ESH7, Phase B ESH0–ESU4), plus 10 tail requests to `asOf`. 0 failures.
- **vs the original builders:** the new streaming builder's output is **row-for-row identical**, on every frame, to the original pre-2024 builder (524,395 rows) and to `series.js` @45a351f through 2026-10-31 (233,082 rows).
- **vs the recovered ZIP:** 226,931 of 226,950 rows are identical. The rest are provider revisions accepted by the owner (see #600).
- **Repeatability:** a second full rebuild from the same receipts (boot simulation) reproduces the pinned dataset byte for byte.
- **Change from the original:** a bar whose nominal period ends after `asOf` (still forming) is left out. That keeps rebuilds byte-identical.

## Boot behaviour (`historyV2/prepare.mjs`, spawned by `server.js` at low priority)
1. If verified pages exist on the disk, reuse them. This is the normal case and takes seconds. Log: `ENGINE11_V2_HISTORY_READY {"reused":true,...}`.
2. If they're missing or fail verification, and `ENGINE11_HISTORY_REBUILD` is not set: log `ENGINE11_V2_HISTORY_NOT_READY REBUILD_NOT_ENABLED`. The chart falls back to recent candles, which is safe.
3. With `ENGINE11_HISTORY_REBUILD=yes`, and **only during the CME weekend close** (Fri 16:00 → Sun 17:00 Chicago):
   - Download any missing Massive receipts (resumable; about 980 requests the first time, 0 afterwards).
   - Rebuild, which takes about 6 minutes and uses about 340 MB of memory.
   - Verify against the pins.
   - Install atomically.
4. `ENGINE11_HISTORY_REBUILD=force` skips the weekend guard. Use it only with the owner's OK.
- `ENGINE11_HISTORY_REBUILD=offline` rebuilds from the receipts already in `<root>/receipts`. No key, no network.
- `ENGINE11_HISTORY_RESTORE_FROM=<folder>` installs a backed-up page folder, after it verifies against the pins. No key, no network.
- Guards checked before any rebuild:
  - one rebuild at a time (exclusive lock; a lock older than 3 h is replaced)
  - at least 2 GB of free disk and 600 MB of free memory
  - the child's heap is capped at 512 MB, and an RSS watchdog stops it above 800 MB
  - memory is logged for each frame
- **Verification:** for every row the verifier recomputes the candle id and the per-frame row-vector digest from the page content, and compares them with the pins. The catalog hash is pinned too.
- **Backup copy 2:** `C:\Users\brian\Engine 11\backup-2026-12-05-v2` on the owner's PC: all 993 receipts and the pinned pages, 84 MB, with SHA256SUMS.
- **Restore tested on 2026-12-05** from that PC copy, with no key and no network:
  - page restore: READY
  - offline rebuild: READY, an identical pinned dataset, 325 MB peak memory
5. If a rebuild doesn't match the pins, it's **not installed**. It's kept as `rejected-<time>` and the log line shows its counts and IDs.

## First install (owner approval required)
1. Merge the backend PR and the frontend PR. Both repos auto-deploy from `main`.
2. On Backend-1, set the env var `ENGINE11_HISTORY_REBUILD=yes`. That restarts the service.
3. If it's the weekend close, the rebuild starts right away. Watch the logs for `ENGINE11_V2_HISTORY_READY` (about 10–15 minutes).
4. Set `ENGINE11_HISTORY_REBUILD=no` again. Later boots reuse the pages.
5. Open the chart and check that history loads back to March 2020.

Uses the existing `POLYGON_API_KEY` / `MASSIVE_API_KEY`, `ENGINE2C_HISTORY_*` access settings and the route `/engine2c-private-history/page`.

## Backups
- Copy 1: Backend-1 persistent disk, `/var/data/replay/engine11` (receipts and pages).
- Copy 2: owner PC, `C:\Users\brian\Engine 11\backup-2026-12-04`. It holds the receipts, the rebuilt rows and the scripts. The receipts are enough to rebuild the exact pinned pages.
- Licensed data: never on GitHub.

## Extending past `asOf`
A newer `asOf`, including ESH2027 after the Dec 13 roll, is a **new dataset version**: new pins, a new frontend pin and owner approval. Until then the chart bridges from the archive end to now with the bounded recent-futures request.
