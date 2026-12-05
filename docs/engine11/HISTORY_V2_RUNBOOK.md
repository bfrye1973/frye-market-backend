# Engine 11 history v2 — runbook

## What it is
- **2020+ Continuous ES UNADJUSTED research history** on Backend-1's **persistent disk** at `/var/data/replay/engine11`. It replaces the GitHub-artifact copy, which expired on 2026-12-02.
- **Coverage:** 2020-03-01 → `asOf` 2026-12-05T00:00Z (the Friday Dec 4 close).
- **Size:** 768,364 rows in 772 pages: 5m 477,815 · 10m 239,119 · 1h 39,929 · 4h 9,452 · 1d 1,670 · 1w 325 · 1mo 54.
- **Pinned dataset:** `research-dataset:8fdd3630…9897965` / `price-basis:5e3c36ed…c9b5c` / catalog `f63345b7…`. The backend pin is in `services/core/logic/engine11/historyV2/pins.js`; the frontend pin has the same values.
- **Research only:** no trading authority. It's not used by Engine 3/6, Replay or LIVE OHLC.

## Proof
- **Data:** the owner-approved Massive download of Dec 4 2026 (Phase A ESZ4–ESH7, Phase B ESH0–ESU4), plus 10 tail requests to `asOf`. 993 receipts, 0 failures.
- **vs the original builders:** row-for-row identical on every frame: the pre-2024 builder (524,395 rows) and `series.js` @45a351f through 2026-10-31 (233,082 rows).
- **vs the recovered Oct 13 ZIP:** 226,931 of 226,950 rows are identical. That leaves **19** of the ZIP's rows not identical (16 changed, 3 no longer served), and the rebuild has **2** extra rows: **21 items** in all.
  - They're listed one by one on #600.
  - The **owner approved all 21** on 2026-12-04 (#600 comment 7432944134).
  - v2 is a **new versioned dataset**. The ZIP stays unchanged as the reference.
- **Repeatability:** three independent full builds produced the identical pinned dataset: the workspace build, a boot simulation, and an offline rebuild from the PC backup.
- **Change from the original:** a bar whose nominal period ends after `asOf` (still forming) is left out. That keeps rebuilds byte-identical.

## Verification ("verified" means all of this)
Every page:
- page hash, cursor chain, row contract and DESC order

Every row:
- **recomputed** candle id from the row's own prices
- **recomputed** per-frame row-vector digest, compared with the pinned digest

Also:
- pinned catalog digest
- pinned per-frame counts and totals

A changed price can't pass, even if its page and catalog entry are re-hashed (tested).

## Boot behaviour (`historyV2/prepare.mjs`, spawned by `server.js` at low priority with a 512 MB heap cap)
1. **Normal boot:** if verified pages are on the disk, reuse them (about 2–15 s). Log: `ENGINE11_V2_HISTORY_READY {"reused":true,...}`.
2. **Missing or invalid and nothing enabled:** log `ENGINE11_V2_HISTORY_NOT_READY REBUILD_NOT_ENABLED`. The chart keeps its safe fallback (recent candles only).
3. **Install paths.** Each one is owner-enabled by an env var, runs **only during the CME weekend close** (Fri 16:00 → Sun 17:00 Chicago) unless `ENGINE11_HISTORY_ALLOW_WEEKDAY=yes`, and verifies against the pins before installing:
   - `ENGINE11_HISTORY_RESTORE_FROM=<folder>` (**preferred**): install a backed-up page folder. No key, no network, no rebuild.
   - `ENGINE11_HISTORY_REBUILD=offline`: rebuild from receipts already at `<root>/receipts`. No key, no network.
   - `ENGINE11_HISTORY_REBUILD=yes`: download any missing receipts from Massive (about 980 requests if none are on disk), then rebuild. Use only if the backup is unavailable, and only with the owner's OK.
4. **Guards:**
   - Exclusive lock with owner token: atomic `link()` create, released only by its owner. **There is no automatic stale takeover.** If `/var/data/replay/engine11/.rebuild.lock` exists, prepare does nothing and logs `NOT_READY LOCK_PRESENT`. Tested with 25 concurrent acquirers, with old/empty/malformed locks (left intact), and to show a loser never touches `.staging`.
   - At least 2 GB of free disk.
   - At least 600 MB of container memory for rebuilds and 200 MB for a restore (cgroup-aware).
   - RSS watchdog at 800 MB.
   - Memory logged per frame (measured peak 325 MB).
5. **Never installed:** a result that doesn't match the pins. It's kept as `rejected-<time>`, and the log shows its IDs and counts.

## First install: restore from the verified backup (owner approval required)
No Massive requests are needed.
1. **Owner merges** backend #603 and frontend Frye-Dashboard #284. Both auto-deploy from `main`.
   - After the deploy, the logs show `ENGINE11_V2_HISTORY_NOT_READY REBUILD_NOT_ENABLED`. That's expected, and the chart keeps its fallback.
2. **Copy the backup to the disk,** during the weekend close:
   1. Set up Render SSH for Backend-1 (add your SSH public key to your Render account, as described in Render's SSH docs).
   2. From the PC, in the `backup-2026-12-05-v2` folder:
      - `ssh srv-d2ds5nodl3ps73b7i2og@ssh.oregon.render.com "mkdir -p /var/data/replay/engine11/incoming"`
      - `scp e11_v2_backup_20261205.tar.gz.part0* SHA256SUMS.txt srv-d2ds5nodl3ps73b7i2og@ssh.oregon.render.com:/var/data/replay/engine11/incoming/`
3. **On Backend-1** (Render Shell or ssh):
   ```
   cd /var/data/replay/engine11/incoming
   sha256sum -c <(head -4 SHA256SUMS.txt)
   cat e11_v2_backup_20261205.tar.gz.part0* > backup.tar.gz
   sha256sum backup.tar.gz        # must equal the last line of SHA256SUMS.txt (9a7cd150…)
   tar -xzf backup.tar.gz         # creates v2receipts/ and continuousRaw2020plusV2/
   mkdir -p ../receipts && cp -a v2receipts/. ../receipts/   # keeps the receipts for any later offline rebuild
   ```
4. **Enable the restore:** set `ENGINE11_HISTORY_RESTORE_FROM=/var/data/replay/engine11/incoming/continuousRaw2020plusV2`. Render restarts.
5. **Watch for** `ENGINE11_V2_HISTORY_READY {"restored":true,"totalRows":768364,"pages":772,...}`.
6. **Remove** `ENGINE11_HISTORY_RESTORE_FROM`. Render restarts, and the log must show `READY {"reused":true}`.
7. **Check the chart:** 5m/10m/1h/4h/1d history back to March 2020. The LIVE bridge appends after Dec 4.
8. **Optional:** delete `incoming/backup.tar.gz` and its parts once the copy has been confirmed READY. Keep `../receipts`.

**Fallback:** if SSH/SCP isn't possible, use `ENGINE11_HISTORY_REBUILD=yes` during the weekend close, with the owner's OK. It downloads from Massive, rebuilds and must reproduce the same pins, or nothing installs.

## Leftover lock after a crash (owner/operator only)
If the logs show `LOCK_PRESENT` and no install is running:
1. Confirm no prepare process is running on Backend-1: `ps aux | grep historyV2/prepare.mjs` shows nothing.
2. Then delete the leftover lock: `rm /var/data/replay/engine11/.rebuild.lock`.
3. Restart the service.

Never delete the lock while a prepare process is running.

## Rollback
- **Frontend:** revert #284. The chart returns to its fallback (recent candles only).
- **Backend:** revert #603. The old (broken) state comes back: there's no 2020+ history either way, and nothing else depends on v2.
- **Disk:** pages stay in `/var/data/replay/engine11`, separate from Replay. Deleting that folder removes v2 completely.
- **Disk snapshots:** Render takes a daily snapshot of the persistent disk, so a pre-install snapshot exists automatically.

## Backups (single list)
- **Copy 1:** Backend-1 persistent disk, `/var/data/replay/engine11` (`pages/` plus `receipts/` after install).
- **Copy 2:** owner PC, `C:\Users\brian\Engine 11\backup-2026-12-05-v2`.
  - Holds all 993 receipts **and** the pinned pages: 84 MB in 4 parts, plus SHA256SUMS.
  - **Restore tested 2026-12-05**, with no key and the network blocked:
    - page restore: READY
    - offline rebuild: READY, the identical pinned dataset
- **Reference:** the recovered original ZIP (unchanged, SHA-256 `4f306d7c…`), in the owner's Downloads plus a copy in `C:\Users\brian\Engine 11`.
- The older `backup-2026-12-04` folder holds the Phase A/B receipts in their pre-v2 layout. It's superseded by `backup-2026-12-05-v2`, but kept.
- Licensed data never goes on GitHub or in artifacts.

## CI note: `trader-view`
- The Trader View workflow runs on any PR that touches `services/core/server.js`, and its *display-only guard* fails when a PR changes files outside Trader View.
- The tests in that job pass on this PR. The same guard failed on other teams' server.js PRs (engine22-live-fibs, engine3-v7-r5, engine4-e22-context, engine6-vnext; Dec 3–4).
- Engine 11 does **not** modify that guard. **Disposition:** the owner decides whether to accept this failure for #603 (as for those PRs), or to ask the Trader View owner to scope the guard to trader-view branches.

## Extending past `asOf`
A newer `asOf`, including ESH2027 after the Dec 13 roll, is a **new dataset version**: new pins, a new frontend pin and owner approval. Until then the chart bridges from the archive end to now with the bounded recent-futures request.
