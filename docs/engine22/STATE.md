# Engine 22 state

**Updated:** 2026-11-30 · **Manager:** Claude

## Assignment queue
| # | Assignment | Owner of work | Status |
|---|---|---|---|
| A1 | Micro/Submicro scanner: wick pivots from ES bars, enumerate valid counts, hard-rule checks, Fib targets and invalidation per count; shadow output only | engine22-wave-reader | PR #452 OPEN (issue #449): `logic/engine22/scanner/`, `currentWavelength.scannerShadow` (Submicro, 5m bars); owner 11/30 expanded-flat test passes; review HOLD @8f70a3c fixed (B1 pivot direction, S1 diagonal W4 vs W2 end, S2 exact touch allowed, S3 barSeconds 300); waits on re-review + owner merge OK. **Follow-up:** wire a Micro entry (`DEGREE_PIVOT_RULES.micro`, minSwing 20) and a longer bar window (300 5m bars ≈ 25 h cannot see the 7005.25 origin live) |
| A2 | Guideline score + append-only forecast ledger + outcome tracking (label `NOT CALIBRATED`) | engine22-scorer | QUEUED (after A1 output shape) |
| A3 | Candidate-scenarios panel on the Micro/Submicro cards (top counts, score, invalidation) | engine22-wave-reader | QUEUED (after A1) |
| A4 | Scheduled AI review in session hours: compare scanner vs owner counts, post disagreements to issue and Sheet | manager | LATER (needs owner OK: usage cost) |
| A6 | Recorder: single owner-anchor file (`services/core/data/engine22/owner-anchors.json`) read by the Intermediate/Primary refs and Micro/Submicro cards (fail-closed fallback, values unchanged); `scripts/engine22SheetRowsFromAnchors.js` prints append-only History rows (A:F) for the manager to write + read back | engine22-recorder | PR #451 — R1–R5 fixed, rebased on main; owner 11/30 feed times + Primary 4807 confirmed in anchor file; awaiting re-review + owner merge OK |
| A7 | Scheduled sync on the **ES Globex session** (Sun 17:00 CT → Fri 16:00 CT, halt 16:00–17:00 CT), scheduled in America/Chicago so DST follows CME: every 2 h at :37 (odd hours) + 16:07 CT after each daily close. Winter AZ = CT − 1 h. Crons: `37 17-23/2 * * 0` · `37 1-23/2 * * 1-4` · `37 1-15/2 * * 5` · `7 16 * * 1-5` | manager | AFTER A6 (owner approved 11/30) |
| A5 | Fix the 10 pre-existing failing `engine22*` tests on main | engine22-wave-reader | QUEUED |

## Open PRs
- #441 (Intermediate 6899 / Primary 4807 refs), FE #245, #443 (Micro/Submicro cards), FE #246. All wait on owner merge OK and preview.

## Blockers / waiting on owner
- Merge OK for the PRs above.
- Historical bars for backtesting: Replay snapshots omit raw bars. A1 tests use synthetic fixtures; historical evaluation will need the Engine 2C research archive (read-only, owner OK to run).
