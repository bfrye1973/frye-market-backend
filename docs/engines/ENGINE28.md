# Engine 28 — Intelligence and continuity

Owner: Brian. Overall manager: **Atlas** (Claude). Engine 28 Manager: **Foreman** (Claude, from Dec 30, 2026). Independent reviewer: **Sentinel**. Outside reviewers where an extra check helps: the ChatGPT managers and Codex.

The Nov 27 master plan draft is still in PR #421 and was never merged. Current status: [`docs/engine28/STATE.md`](../engine28/STATE.md). Owner decisions: [`docs/engine28/OWNER_DECISIONS.md`](../engine28/OWNER_DECISIONS.md). Older status notes: [`docs/engine28/STATE_HISTORY.md`](../engine28/STATE_HISTORY.md).

**What trades today (Dec 30 2026):** Strategy 1, locked by the owner Dec 30, on PAPER, with Engine 3 v8, Engine 4 v8 and Engine 6 v2.5. Read the project doc `claude/STRATEGY1_RULE_SHEET_LOCKED_2026-12-30.md` and `docs/engines/ENGINE3.md` §00 before any work that touches Engine 3 records. `docs/engine28/ENGINE3_NEXT.md` describes the Dec 11 version and is history.

## Three missions (priority order — owner decision Nov 29, 2026)
| Priority | Mission | Question | Who |
|---|---|---|---|
| **1 — main mission** | **B. Trading intelligence** | What does every trade (win, loss, missed, avoided loss) teach us, and how do we make Strategy 1 more efficient? | **Coach** (learning), Backtester, Reversal |
| 2 — foundation | A. Operational truth | Did each approved trade execute and get recorded correctly? If not, which engine stopped it and why? Coach can only learn from true records. | Verifier, Watchdog, Doctor, Compass |
| 3 — continuity | C. Engineering continuity | Can any AI teammate be replaced without the owner retraining it? | Atlas, Foreman, Sentinel, these records |

The Frye Dashboard owns the knowledge; AI providers supply the workers.

## Team
| Name | Role | Defined in |
|---|---|---|
| **Brian** | Owner. Approves every merge, setting, cost and trading rule | — |
| **Atlas** | Overall manager, above Foreman. Checks plans before they reach the owner | — |
| **Foreman** | Engine 28 Manager. Runs Engine 28 day to day | `.claude/agents/engine28-manager.md` |
| **Sentinel** | Independent reviewer of every Engine 28 PR. Never wrote the code | `.claude/agents/engine28-reviewer.md` |
| Developers | One agent for one assignment; not standing teams | `.claude/agents/engine28-developer.md` |

Developer job names: **Coach** (learning, the main mission), **Doctor**, **Watchdog**, **Verifier**, **Backtester**, **Gear Coach**, **Reversal**, **Compass**, **Strategy Checker**. What each one does and where it stands: the Jobs table in [`STATE.md`](../engine28/STATE.md).

Other AI tools (ChatGPT, Codex) read `AGENTS.md`, which points here.

## How work flows
1. Owner states a goal → Manager writes an assignment issue (`engine28-assignment` label, template "Engine 28 assignment") with plain-language "done when" checks.
2. A developer agent builds it: one branch, one PR, tests, STATE.md line updated.
3. The reviewer agent reviews the exact head SHA → PASS / PASS WITH FIXES / HOLD.
4. Atlas checks it. Plans get one project doc each, `claude/E28_PLAN_<topic>_<date>.md`, with his answer under "ATLAS REVIEW" at the bottom.
5. Foreman asks the owner with the exact reply needed ("merge 431"). `main` auto-deploys.
6. Questions for the owner go to issues labeled `owner-decision`. Ideas to test go to issues labeled `hypothesis`.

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
Every trade → Coach records what each engine saw, the plan, entry, exits, best/worst price while open → daily report → weekly patterns → `hypothesis` issue → Backtester tests on all saved trades → Sentinel checks → Atlas checks → Foreman asks the owner → owner decides. Nothing changes the strategy automatically.

**Status Dec 30:** this loop is the goal. Coach has not been built, so it does not run yet.

## Modules (code that runs daily)
- **28A Pipeline Doctor:** step 3B of every 3-minute cycle; meant to name the first engine that stopped a trade. **It still reads Engine 3 v5 and the old Engine 4, so its answer can be wrong.** Rebuild planned.
- **28A Micro timing shadow:** runs inside the strategy snapshot; reads the old engines. Deletion proposed.
- **What-If Log** (`/api/v1/engine28/what-if`) and **Gear Coach** (`/api/v1/engine28/gear-coach`): record only, run outside the trading cycle. Known faults are in STATE.md.
- **Watchdog:** phone texts for trades taken and exits.
- **Daily Trade Review:** `/api/v1/daily-trade-review?date=`, read only.
- **Not used by Engine 6 v2:** the GO limit backup (`logic/engine28GoLimit/`) is old code still hooked into the trading path. Its switch value is not confirmed. Read the checks in STATE.md before touching it.
- **Lifecycle monitor:** `jobs/autoManageCanonicalPaperLifecycle.js` (targets, stops, profit lock).
- **Not-executed trade journal (Engine 10):** `/api/v1/trade-journal/not-executed`.

## Pipeline order (Strategy 1, Dec 30 2026)
22 (count, a lock inside Engine 3) and 26 (zone) → 3 v8 (GO) → 4 v8 (volume) → 6 v2.5 (permission) → 26B (stop, targets) → 7 (size) → 9 (management) → 8 (PAPER order) → 10 (journal) → Replay.
