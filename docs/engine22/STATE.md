# Engine 22 state

**Updated:** 2026-11-30 · **Manager:** Claude

## Assignment queue
| # | Assignment | Owner of work | Status |
|---|---|---|---|
| A1 | Micro/Submicro scanner: wick pivots from ES bars, enumerate valid counts, hard-rule checks, Fib targets and invalidation per count; shadow output only | engine22-wave-reader | QUEUED |
| A2 | Guideline score + append-only forecast ledger + outcome tracking (label `NOT CALIBRATED`) | engine22-scorer | QUEUED (after A1 output shape) |
| A3 | Candidate-scenarios panel on the Micro/Submicro cards (top counts, score, invalidation) | engine22-wave-reader | QUEUED (after A1) |
| A4 | Scheduled AI review in session hours: compare scanner vs owner counts, post disagreements to issue and Sheet | manager | LATER (needs owner OK: usage cost) |
| A6 | Recorder: single owner-anchor file read by the cards; sheet sync (append-only History, read-back) | engine22-recorder | QUEUED (first) |
| A7 | Scheduled sync: weekdays 08:37, 10:37, 12:37 AZ during RTH + 14:17 AZ after close | manager | AFTER A6 (owner approved 11/30) |
| A5 | Fix the 10 pre-existing failing `engine22*` tests on main | engine22-wave-reader | QUEUED |

## Open PRs
- #441 (Intermediate 6899 / Primary 4807 refs), FE #245, #443 (Micro/Submicro cards), FE #246. All wait on owner merge OK and preview.

## Blockers / waiting on owner
- Merge OK for the PRs above.
- Historical bars for backtesting: Replay snapshots omit raw bars. A1 tests use synthetic fixtures; historical evaluation will need the Engine 2C research archive (read-only, owner OK to run).
