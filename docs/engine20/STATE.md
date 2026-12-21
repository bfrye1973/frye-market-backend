# Engine 20 — STATE (backtesting machine)

Manager: Claude Engine 20 Manager. Coordinator: Atlas (Engine 28). Gate sign-off: Sentinel. Owner: Brian.
Game plan: project doc `ENGINE20_BACKTEST_MACHINE_GAME_PLAN_2026-12-21` (#986, comment 7917674957).
Layout: `Engine20 AI Developer Layout v2` (owner-approved Dec 21 2026 09:56 AZ; trimmed with Atlas).

**Core rule:** no backtest result reaches the owner until the machine has passed Gates 0–4. Every message says which gate it is at.

## Team
| Agent | Gates | File |
|---|---|---|
| Engine 20 Manager (Claude) | plans, assignments, reviews, STATE, owner queue | — |
| Wiring | 1 + 4 | `.claude/agents/engine20-wiring.md` |
| Prover | 2 (must-pass cases in CI) | `.claude/agents/engine20-prover.md` |
| Runner | 3 + 5 | `.claude/agents/engine20-runner.md` |
| Time Machine Scout | after Gate 2 | `.claude/agents/engine20-timemachine-scout.md` |
| Engine 20 Reviewer | every PR | `.claude/agents/engine20-reviewer.md` |
| Learner | PARKED until after the big runs (owner's call) | `.claude/agents/engine20-learner.md` (PR #1010) |

## Gates
| Gate | Owner | Status (Dec 21) |
|---|---|---|
| 0 Fix: Engine 6 gets live's inputs; run validity | Manager | Done — backend #1018 + dashboard #366, waiting review + merge |
| 1 Wiring table, live timing, switches, FOMC/CPI window | Wiring | PR #1024 (stacked on #1018), head af85847, 23/23 tests; WIRING_TABLE.md 52 rows (24 SAME / 12 FIXED / 16 NAMED); waiting Sentinel + 5 manager answers (#986) |
| 2 11 real trades (+57.0), Dec 1–18 match, must-pass cases in CI | Prover | 2a + 2c in PR #1023: +57.0 reproduced; must-pass cases PASS with #1018; 2b waits for Gate 1 |
| 3 Funnel / FAILED on zero, one row per GO, blockers, chart proof | Runner | Not started |
| 4 Repeatable, no lookahead, strict/assumed E22, daily live-vs-replay | Wiring | Not started |
| 5 Big runs Oct 20 – Nov 29, then Dec 1–18; CODE/AI/BOTH | Runner | Waits for 0–4 |
| — Time machine estimate | Scout | After Gate 2 |

## Facts locked for the wiring (Dec 21)
- Live cadence (measured by Wiring from Render logs, Dec 16–21): snapshot cycles run back to back, started by the fast 1m trigger (cron usually finds the pipeline busy); median 75.5 s between Engine 6 decisions in market hours (p90 100 s); fills ~95 s after the decision, on the next 1m bar. Harness `LIVE_CADENCE` (#1024).
- Live switches (Engine 6 manager, #986 answer 7): `ENGINE6_V2_LIVE_ENABLED=1`, active-move veto unset (OFF), E4 memory unset (OFF; #1013 not merged), `ENGINE6_GO_LIMIT_BACKUP_ENABLED=0`. v2.4 is market only; `LIMIT_ALLOW` never returned.
- FOMC/CPI (owner Dec 10 rule, not coded live yet): CPI no new trades 1 h before 8:30 ET until 9:30 ET; FOMC 1 h before 2:00 PM ET until next 9:30 ET. Backtest uses the window, labelled. Whether live follows: owner's call.
- Engine 6 answers 1–13: #986 comment 7918338857.

## Run validity
`services/core/data/engine20/run-validity.json` (from #1018): `E20R-20261221T153507-go-live-check` = INVALID; Dec 20 runs = NOT_VERIFIED; any unlisted run = NOT_VERIFIED.

## Owner decision queue
1. Merge #1018 + #366 (Gate 0) after review, while Engine 26 shows WAIT.
2. AI spending cap per AI-only / BOTH run (earlier estimate ~$43 per 2-month run; CODE = $0).
3. Should live follow the FOMC/CPI window rule? (Engine 6 manager builds it before January CPI if yes.)
4. Learner: stays parked until after the big runs.
