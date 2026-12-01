# Engine 22 state

**Updated:** 2026-12-01 · **Manager:** Claude

## Assignment queue
| # | Assignment | Owner of work | Status |
|---|---|---|---|
| A1 | Micro/Submicro scanner: wick pivots from ES bars, enumerate valid counts, hard-rule checks, Fib targets and invalidation per count; shadow output only | engine22-wave-reader | PR #452 OPEN (issue #449): `logic/engine22/scanner/`, `currentWavelength.scannerShadow` (Submicro, 5m bars); owner 11/30 expanded-flat test passes; review HOLD @8f70a3c fixed (B1 pivot direction, S1 diagonal W4 vs W2 end, S2 exact touch allowed, S3 barSeconds 300); waits on re-review + owner merge OK. **Follow-up:** wire a Micro entry (`DEGREE_PIVOT_RULES.micro`, minSwing 20) and a longer bar window (300 5m bars ≈ 25 h cannot see the 7005.25 origin live) |
| A2 | Guideline score + append-only forecast ledger + outcome tracking (label `NOT CALIBRATED`) | engine22-scorer | QUEUED (after A1 output shape) |
| A3 | Candidate-scenarios panel on the Micro/Submicro cards (top counts, score, invalidation) | engine22-wave-reader | QUEUED (after A1) |
| A4 | Scheduled AI review in session hours: compare scanner vs owner counts, post disagreements to issue and Sheet | manager | LATER (needs owner OK: usage cost) |
| A6 | Recorder: single owner-anchor file (`services/core/data/engine22/owner-anchors.json`) read by the Intermediate/Primary refs and Micro/Submicro cards (fail-closed fallback, values unchanged); `scripts/engine22SheetRowsFromAnchors.js` prints append-only History rows (A:F) for the manager to write + read back | engine22-recorder | DONE: PR #451 merged (8944744). Follow-up N1 (strict Sheet status parsing, before A7 runs unattended): PR open, awaiting review |
| A7 | Scheduled sync on the **ES Globex session** (Sun 17:00 CT → Fri 16:00 CT, halt 16:00–17:00 CT), scheduled in America/Chicago so DST follows CME: every 2 h at :37 (odd hours) + 16:07 CT after each daily close. Winter AZ = CT − 1 h. Crons: `37 17-23/2 * * 0` · `37 1-23/2 * * 1-4` · `37 1-15/2 * * 5` · `7 16 * * 1-5` | manager | AFTER A6 (owner approved 11/30) |
| A5 | Fix the pre-existing failing `engine22*` tests on main (10 on main; #454 fixes the stale Nov2 Submicro selectionRevision test, leaving 9) | engine22-wave-reader | QUEUED |
| A8 | Fib levels turn green when price hits them (#453): Micro/Submicro W2 support (completed 10m LOW <= level, bars from the W1 high read from the owner-anchor file via the card with the anchor reader's parser, now 2026-11-27 01:50 AZ / 08:50Z; bad time = end of that AZ day; no usable date = 08:50Z) and Intermediate W1 resistance (completed 10m HIGH >= level, bars from the owner-marked low 2026-11-20 12:00 AZ / 19:00Z) in `applyOwnerPriceTouchesV1.js`; owner seeds Micro/Submicro 0.236, Intermediate 0.236/0.382; persisted per anchor+level key; never throws | engine22-wave-reader | #454 MERGED; window follow-up PR open (branch `engine22-touch-window-0850z-20261130`) |

## Follow-ups
- Touch store (`applyOwnerPriceTouchesV1.js`, pre-existing): fixed `.tmp` file name (concurrent writers can collide) and no pruning of old model keys. Left as is in A8 (#454 review item 6).
- Legacy (non-A8) touch ladders accept stored/previous-snapshot touches without a point-in-time check (pre-existing; A8 ladders are gated).

| A9 | Wave Analyst: 30-min wave read per WAVE_READ_PLAYBOOK.md (code inputs every 30m; AI read every 30m RTH, events overnight; owner approved cadence 2026-11-30) | engine22-wave-analyst | PLAYBOOK WRITTEN. Inputs come from the A10 endpoint (`/api/engine22/wave-read-inputs`) once it merges; Engine 18 liquidity still needs the E18 feed on main (#460), until then `engine18: UNAVAILABLE` |
| A10 | Wave-read inputs endpoint + event cursor (#469): `GET /api/engine22/wave-read-inputs?symbol=ES&since=<ISO>`, served from the cached snapshot (owner anchors + flags, scanner counts, Micro/Submicro/Intermediate Fib TOUCHED/WATCH, closed 10m/30m H/L/C, Engine 18 UNAVAILABLE), events for all 7 types with stable ids, observable times and an exactly-once id cursor (`cursor` token; `since` for the first read); never throws, < 100 KB | engine22-wave-reader | PR #471 OPEN; review HOLD @75a420f fixed; re-review PASS WITH FIXES @47aa8b6 fixed (S4 cursor carries ids across a section outage for 48 h, M7 token capped with a floor, M8 smaller event pages instead of RESPONSE_TOO_LARGE, M9 strict date round trip); waits on reviewer check of the new head + owner merge OK |
| A11 | Auto-transition on count invalidation + Pushover confirm (#479). **Part 1:** owner 12/01 transitions, point in time: 17:54Z Micro+Submicro W2 7223.50 W3 UP; 18:31Z owner degree mapping: Micro W1 6899→7314.25, W2 6982.75, W3 UP (7398.00/7654.50/8069.75, invalid below 6982.75); Submicro W2 7223.50 inside Micro W3 (7558.75/7650.00/7766.00, early warning 7359.25). **Part 2:** auto-transition engine (closed-bar kill rules → PROPOSED_PENDING_OWNER), `transitionState` for Engines 3/6, Pushover flag (default off), owner-only confirm/reject Action, nesting rule (5 Submicro = 1 Micro) | engine22-wave-reader (+ recorder) | Part 1 #480 + FE #255 updated for the mapping, waiting on re-review. Part 2 #481 + FE #256 (stacked) waiting on review. Owner: pre-register an alternate + kill rule for the current counts (none yet, so nothing is watched live); Micro parent label (Minor?) |
| A12 | Fib levels for intraday (owner 12/01: "way off"): W3 cards keep both maps of the Engine 22 method (`buildMicroW2W3TransitionFibs`), locked W2 retracement 0.236–0.786 and provisional W3 extension 0.382–2.0, same ratios for every degree; A8 touches; published in wave-read-inputs; method in the playbook and agent file. From 2026-12-01T21:30Z | engine22-wave-reader | PR pair open, stacked on #491/#259 |

## Open PRs
- #441 (Intermediate 6899 / Primary 4807 refs), FE #245, #443 (Micro/Submicro cards), FE #246. All wait on owner merge OK and preview.

## Blockers / waiting on owner
- Merge OK for the PRs above.
- Historical bars for backtesting: Replay snapshots omit raw bars. A1 tests use synthetic fixtures; historical evaluation will need the Engine 2C research archive (read-only, owner OK to run).
