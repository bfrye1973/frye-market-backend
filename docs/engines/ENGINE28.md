# Engine 28 — Intelligence and continuity

Owner: Brian. Manager: **Claude Engine 28 Manager** (owner decision Nov 28, 2026). Reviewers: ChatGPT Engine 8 / Engine 28 managers, Engine 10B, Engine 12, and Codex where an independent check helps.

Full plan (draft v1.0): `docs/engine28/MASTER_PLAN.md` (PR #421). Current status: [`docs/engine28/STATE.md`](../engine28/STATE.md). Owner decisions: [`docs/engine28/OWNER_DECISIONS.md`](../engine28/OWNER_DECISIONS.md).

## Three missions (priority order — owner decision Nov 29, 2026)
| Priority | Mission | Question | Who |
|---|---|---|---|
| **1 — main mission** | **B. Trading intelligence** | What does every trade (win, loss, missed, avoided loss) teach us, and how do we make Strategy 1 more efficient? | **Coach** (learning), Backtester, Reversal |
| 2 — foundation | A. Operational truth | Did each approved trade execute and get recorded correctly? If not, which engine stopped it and why? Coach can only learn from true records. | Verifier, Watchdog, Doctor, Compass |
| 3 — continuity | C. Engineering continuity | Can any AI teammate be replaced without the owner retraining it? | Atlas, Sentinel, these records |

The Frye Dashboard owns the knowledge; AI providers supply the workers.

## Team
| Role | Who | Defined in |
|---|---|---|
| Engine 28 Manager | Claude | `.claude/agents/engine28-manager.md` |
| Developers | Claude agents, one per assignment (not standing teams) | `.claude/agents/engine28-developer.md` |
| Independent reviewer | Fresh Claude agent that did not write the code; ChatGPT managers / Codex as outside reviewers | `.claude/agents/engine28-reviewer.md` |
| Owner | Brian | Approves merges to `main`, settings, costs, trading-rule changes |

Other AI tools (ChatGPT, Codex) read `AGENTS.md`, which points here.

### Names (owner request, Nov 29 2026)
Agents are named by job so the owner can tell who is who. New assignments get a new job name.

| Name | Role | Assignment |
|---|---|---|
| **Atlas** | Engine 28 Manager | — |
| **Sentinel** | Independent reviewer | every Engine 28 PR |
| **Coach** | Developer — learning (main mission) | #438 learn from every trade |
| **Verifier** | Developer | #412 automatic PAPER verification |
| **Watchdog** | Developer | #439 phone alerts for every trade (taken, each exit, not taken) + end-of-day report |
| **Reversal** | Developer | #432 Engine 25/29 reversal-exit research |
| **Doctor** | Developer | #433 Pipeline Doctor covers Engines 22 and 27 |
| **Compass** | Developer | #434 Engine 26A direction label |
| **Backtester** | Developer | #435 backtest of the Nov 28 rules |

## How work flows
1. Owner states a goal → Manager writes an assignment issue (`engine28-assignment` label, template "Engine 28 assignment") with plain-language "done when" checks.
2. A developer agent builds it: one branch, one PR, tests, STATE.md line updated.
3. The reviewer agent reviews the exact head SHA → PASS / PASS WITH FIXES / HOLD.
4. Manager asks the owner with the exact reply needed ("merge 431"). `main` auto-deploys.
5. Questions for the owner go to issues labeled `owner-decision`. Ideas to test go to issues labeled `hypothesis`.

## Rules that never change
- **YES / NO / UNKNOWN:** YES only with a verified fill; NO only with proven complete coverage; otherwise UNKNOWN.
- **Observer boundary:** monitoring never places, cancels or retries orders and never slows or changes the cycle.
- **Engines do not block trades.** Engine 6 is the permission authority; a missed approved trade is an engine error (owner, Nov 28).
- **No automatic trading changes.** Every change passes the eight gates below, and the owner decides.
- **Public repo:** sanitized counts only; no credentials, account numbers, balances, sizes or raw licensed data.
- **No lookahead** in research; evidence counts are descriptive until validated.

## Eight gates for any trading change
1 research observation · 2 statistics · 3 backtest vs current · 4 out-of-sample / walk-forward · 5 independent review · 6 owner approval · 7 controlled PAPER rollout · 8 monitoring with rollback. The owner may approve a change ahead of gates 2–5 (as on Nov 28); that is recorded in OWNER_DECISIONS.md and the backtest still follows.

## Learning loop (Coach)
Every trade → Coach records what each engine saw, the plan, entry, exits, best/worst price while open → daily report → weekly patterns → `hypothesis` issue → Backtester tests on all saved trades → Sentinel checks → Atlas asks the owner → owner decides. Nothing changes the strategy automatically.

## Modules (code that runs daily)
- **28A Pipeline Doctor:** step 3B of every 3-minute cycle; names the first engine that stopped a trade. Gap: does not yet cover Engines 22 and 27.
- **28A observers (#412):** verification receipts and coverage; bounded, non-interfering (PRs #419/#422).
- **Lifecycle monitor:** `jobs/autoManageCanonicalPaperLifecycle.js` (targets, stops, profit lock).
- **Not-executed trade journal (Engine 10):** `/api/v1/trade-journal/not-executed`.

## Pipeline order (one engine per question)
22 → 26A → 27 (setup) → 3 → 4 → 6 → 26B → 27 (readiness) → 7 → 9 → 8 → 10 → Replay. Engine 27 is one engine with stages A–E.

## Engine 6 count gate — Rule C1 (#668, PR #673; Engine 22 side #672)
Rule: `docs/engine22/WAVE_RULES.md` §6a (owned by Engine 22). Engine 6 side, owned here as in #645:
- Code: `services/core/logic/engine6/countUncertainGate.js`. Switch `ENGINE6_COUNT_GATE_ENABLED`, default OFF (same object back, byte-identical).
- Reads `engine22WaveStrategy.countGate.status` (one constant, `ENGINE22_COUNT_GATE_STATUS_PATH`). Only an exact `OK` passes. `KILLED` (whatever its age), `UNKNOWN`, missing, unrecognised or stale = no new LONG / SHORT / scale-in, reason `COUNT_UNCERTAIN`. Never creates permission; open trades untouched.
- Freshness: age of Engine 22's newest closed 10m bar (`lastClosed10mBarCloseUtc`, else `publishedAtUtc - dataAgeSec`), max = Engine 22 `staleAfterSec` when published, never looser than 20 min (`ENGINE22_COUNT_GATE_MAX_AGE_MS`), RTH and overnight. Missing / invalid / future times = UNKNOWN. **Reopen:** new trades stay blocked until the first post-open 10m bar closes and Engine 22 republishes.
- Two checks in `buildStrategySnapshot.js`: after `selectEngine6PaperPermission`, and after the final recalculation + approved-permission lock (the lock cannot restore a GO; the top level is stamped STAND_DOWN when the paper was blocked).
- Skip log: `/var/data/engine6/count-gate-skips/YYYY-MM-DD.jsonl` (env `ENGINE6_COUNT_GATE_SKIP_LOG_DIR`), outside Replay retention. One line per episode per Arizona day; episodeKey = direction | candidate | zone | Engine 22 `statusSinceUtc`. Cap 2000 lines / 2 MB per day. The #669 report dedupes by `episodeKey`.
