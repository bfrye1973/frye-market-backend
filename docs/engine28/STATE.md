# Engine 28 — State

Updated: 2026-12-30 (Foreman, Engine 28 Manager: rewritten to match today). Older notes and build details: [`STATE_HISTORY.md`](./STATE_HISTORY.md).
Every Engine 28 PR updates this file (CI enforces it). All times Arizona.

## Now
- **New manager (owner, Dec 30).** Foreman runs Engine 28 day to day. Atlas is the overall manager above it. Sentinel stays the independent reviewer.
- **Nothing in Engine 28 places, changes or blocks a trade today.** Several parts still read old engines or old rules (Atlas's audit, Dec 30; project doc `claude/ENGINE28_CODE_AUDIT_2026-12-30.md`). They get deleted or rebuilt from rule sheets, not patched.
- **No developer is working right now.**

## The trading chain Engine 28 has to watch
Strategy 1, PAPER, locked by the owner Dec 30 10:38. Full rules: project doc `claude/STRATEGY1_RULE_SHEET_LOCKED_2026-12-30.md`.

Engine 22 count (a lock inside Engine 3) and Engine 26 zone → Engine 3 v8 GO → Engine 4 v8 volume → Engine 6 v2.5 permission (market orders only) → Engine 26B stop and targets (stop 11 points past the zone) → Engine 7 size → Engine 9 management → Engine 8 PAPER (plus the Ironbeam mirror) → Engine 10 journal.

Strategy 2 is separate, paper-logged by its own engine: project doc `claude/STRATEGY2_RULE_SHEET_ZONE_TO_ZONE_LOCKED_2026-12-29.md`. How the two fit together is not decided; the owner will explain it. Do not design it.

## Open question: 13 GOs in a row did not trade (Dec 22 – Dec 30)
- **The dry spell ended Dec 30 12:25.** Engine 4 confirmed SELLERS at 12:00, Engine 3's SHORT GO showed at 12:25, Engine 6 allowed it and Engine 8 filled the PAPER trade. It was open when this was written (12:36).
- The trade before it was a SHORT, entered Dec 21 21:20 and closed Dec 22 07:15.
- Between that close and Dec 30 12:00, Engine 3's day log shows **13 GOs**. None traded. (The passover said 5; Atlas agrees that was wrong.)

| Date | GO first shown | Side |
|---|---|---|
| Dec 22 | 09:25, 22:35 | SHORT, SHORT |
| Dec 23 | 01:55, 03:55 | LONG, LONG |
| Dec 24 | 07:45 | LONG |
| Dec 27 | 20:45 | LONG |
| Dec 28 | 11:35, 13:25, 20:25, 23:15 | LONG ×4 |
| Dec 29 | 01:25, 03:55 | LONG, LONG |
| Dec 30 | 10:45 | SHORT |

- **Why:** in the saved snapshots checked, Engine 4 had no usable volume confirmation on the GO's side, so Engine 6 stood down as its rules say. The Engine 3 Manager found the volume too low on the first 12 and no hand-off fault (`claude/ENGINE3_TO_ENGINE23_STRATEGY1_ANSWERS_2026-12-30.md`).
- **Dec 30 is different:** Engine 4 did confirm SELLERS at 09:15, but the GO was first shown at 10:45, 90 minutes later. The limit is 60.
- **Limit of this check:** start and end of most GOs, and most cycles for Dec 22 09:25 and Dec 30. Not every cycle of every GO.
- **For the Engine 4 team (not sent yet):** is "normal volume" a fair yardstick in holiday weeks? Any rule change is the owner's.

## Engine 28 parts
| Part | Today | Plan |
|---|---|---|
| **Pipeline Doctor** (28A, every 3-minute cycle) | Runs, but reads Engine 3 v5 and the old Engine 4, so **it can name the wrong engine. Do not trust its answer.** | New rule sheet for the owner, then rebuild. Add Engine 22. |
| **GO limit backup** (`logic/engine28GoLimit/`) | Not used since Engine 6 v2, but still hooked into the trading path. See the checks below. | Delete, if the owner says yes |
| **Micro timing shadow** (28A, every cycle, no switch) | Reads the old engines | Delete, with its audit job and workflows, if the owner says yes |
| **What-If Log** (switch ON, shadow) | Finds the zone by the old 0.25% stop, so trades on the 11-point stop show UNAVAILABLE (example: the Dec 21–22 trade) | Owner: rebuild or switch off |
| **Gear Coach** (switch ON, record only) | Gear uses 50 / 62, which does not match the chart line | Wait for one set of ES Master numbers |
| **Watchdog** (taken and exit texts live) | The "taken" text shows 2 contracts by default, the owner's own hand copy (his Dec 6 choice); a PAPER trade can be 1 or 3 | Owner: keep his 2, or show the real count? |
| **Daily Trade Review, not-executed journal** | Read only. The Review reads the Pipeline Doctor's saved results, so its "which engine" part has the same fault | Keep; follow the Doctor rebuild |

### Before anyone deletes the GO limit backup
1. **The switch is not confirmed.** `ENGINE6_GO_LIMIT_BACKUP_ENABLED` exists on Render, but nobody on the team has seen its value. The live snapshot points to OFF: with the switch ON it would publish an `engine6GoLimit` record, and there is none. The owner's look on Render is the final check.
2. **Saved orders are not checked.** `working-orders.json`, in the `go-limit` folder beside the Engine 8 PAPER files (or under `ENGINE6_GO_LIMIT_DIR`), has to be read once in the Render shell.
3. **The folder is not fully dead.** Engine 6 v2 (`engine6V2.js`) imports `GO_LIMIT_CONFIG` (its 3-minute record life) and `GO_LIMIT_VERSION`. These also import from the folder: `engine3V7LiveGate.js`, `engine8Paper.js`, `engine8PaperExecutor.js`, `runEngine8PaperExecution.js`, `buildStrategySnapshot.js`, `autoExecuteCanonicalPaperTrade.js`, `runGoLimitBackup.js` and `routes/trading.js`. Deleting the folder alone breaks Engines 6 and 8. Move what Engine 6 needs and remove every hook in the same PR.
4. **Engine 20's test chain** (`logic/engine20/chain.js`) also sets the switch. Its comment says Engine 6 approves nothing without it; that is out of date, the current Engine 6 permission never reads the switch.
5. The Engine 6 and Engine 8 owners review the PR.

## Jobs
The owner decides which of these stay. Nothing was formally dropped.

| Name | Job | Status | Issue / PR |
|---|---|---|---|
| **Coach** | Learn from every trade (main mission) | Never built, under any name | #438 |
| **Doctor** | Pipeline Doctor | Old version runs; rebuild waits for a rule sheet | #433 |
| **Watchdog** | Phone texts | Taken and exit texts live (#440). Missed-trade texts and end-of-day report never built | #439 |
| **Verifier** | Prove PAPER trades were recorded right | Daily Trade Review live (#495). The rest is stuck in old drafts | #412, #493; drafts #417–#420, #422 |
| **Backtester** | Test rule changes | Research only, on older rules; never merged | #435; #594, #648, #649, #651, #656, #659 |
| **Gear Coach** | Record the gear at each trade | Running, record only | #721 |
| **Reversal** | Early-exit research | Not started | #432 |
| **Compass** | Engine 26A direction label | Not started | #434 |
| **Strategy Checker** | Independent check of strategy work | Agent file waits for the owner's merge | #1091 |

## Waiting on the owner
1. Delete the GO limit backup? (Atlas and Foreman: yes, after the checks above.)
2. What-If: rebuild it, or switch it off?
3. ES Master numbers. He chose red 48 / green 61 on Dec 30 for the chart line and Strategy 2; the chart changes when Frye-Dashboard #400 is merged. Still open: do the gear (50 / 62) and the history route label (50 / 60) follow?
4. Frontend overlays #388 / #389 / #392: relabel as Strategy 2 research, or remove?
5. Close the stale PRs? Backend #1088, #1090, #442, #445, #594, #648, #649, #651, #656, #659, #673, #697, #719, #722, #723, #725, #732, and the old verification drafts #417, #418, #419, #420, #422. Frontend #379, #385. (#393 only if he wants the Strategy 2 test trades on the chart.)
6. Which jobs in the table above stay?
7. Strategy 1 sheet against the code: after a trade closes, does the "midline first" wait end when price has been away more than 2 hours? The sheet says yes; the code keeps waiting until a side wins the midline.
8. Watchdog "taken" text: keep showing his own 2 contracts, or show the real count?
9. #733, the FOMC / CPI blackout: decided Dec 10, never coded.

## Next, one at a time
1. This docs update.
2. Send the 13 GOs to the Engine 4 team.
3. Pipeline Doctor rule sheet: Atlas checks it, then the owner.
4. The owner's decisions above, then one DESIGN PR for each delete or rebuild, after the close.

## Known gaps
- Lifecycle job looks back about 3 days of 1-minute bars; older open trades fail safe.
- Many existing test suites fail on `main` (stale fixtures); developers compare the failures before and after.
