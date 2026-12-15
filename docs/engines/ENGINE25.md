# Engine 25 — Market Health and Index Sector Cards

Owner: Brian (final say). **Manager: Claude (Engine 25 Manager), from Dec 12 2026.**
Engine 25 is evidence only: market health and participation. It never says buy / sell / long / short / GO and never votes (Engine 4 owns the vote; D2).

## Team
| Role | Who | File |
|---|---|---|
| Manager | Claude | `.claude/agents/engine25-manager.md` |
| Index Sector Cards developer | Claude agent | `.claude/agents/engine25-cards-developer.md` |
| Builder (Volume Turn add-on, other Engine 25 work) | Claude agent | `.claude/agents/engine25-builder.md` |
| Reviewer (independent, per PR SHA) | Claude agent | `.claude/agents/engine25-reviewer.md` |
| Card design review | ChatGPT Index Sector Manager + Index Sector teammate | #805, #806 |
| Engine 4-facing review | Sentinel | `.claude/agents/engine28-reviewer.md` |

## Plan
1. **Now — Index Sector Cards rewrite** (#805): 10m and 1h v2 in shadow (PR #803), live v1 bug fixes (separate, owner preview), 4h and EOD audit and rewrite, session phases for ES hours (regular / extended / overnight / closed). Score v1 vs v2 2–3 weeks; owner switches.
2. **Then — full Engine 25 rebuild** with the owner, run like the Engine 29 rewrite (`docs/engines/ENGINE29.md`): full audit → agreed game plan → steps in shadow → owner switch.

## Key docs
- Cards v2 spec: `docs/engine25/TEN_MIN_CARDS_V2.md`. Audit: `docs/engine25/INDEX_CARDS_AUDIT_2026-12-12.md`. Research: `docs/engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md`.
- Volume Turn add-on: `docs/engines/VOLUME_TURN_ADDON.md` (PR #802, superseded by PR #854: v2 inputs + owner sequence live in shadow; preview frye-dashboard #324). All ES hours (2026-12-14): PRE/POST stock-card streams (Part A) and the INDEX_FUTURES overnight source (Part B); `session` / `source` on state, readings and markers.
- Status: `docs/engine25/STATE.md`.

## Facts to remember
- v1 cards are started by the owner's **Windows Task Scheduler** (Ferrari 10m Scheduler, Ferrari 1h, Ferrari 30m, Ferrari 5m Pulse) via GitHub workflow_dispatch, every day including weekends.
- Market data: **Massive Stocks Advanced — Individual Use, non-pro, unlimited calls, real-time.** Personal use only. The backend repo is public, so v2 output goes to a private repo.
- US stocks trade 23/5 on exchanges from Dec 2026 (overnight 9 PM–4 AM ET); overnight volume is very concentrated.
- **Live refresh is never blocked by history** (2026-12-14, PR #863). `routes/engine25Refresh.js` LIVE mode with missing files (data dir `services/core/data` is wiped on every deploy/restart; the check list includes all 5 history files): market health first (non-required, timeout `ENGINE25_LIVE_MARKET_HEALTH_TIMEOUT_MS` 5 min) → all LIVE steps (same required flags) → history phase, non-required: replay when a replay file is missing (timeout 15 min), composite when missing and the replay files exist, even after a late replay failure (timeout 3 min). Timeouts kill the whole process group and release the lock. Each step has its own retry cooldown (`ENGINE25_LIVE_HISTORY_RETRY_MS`, 30 min). If history changed any history or zone-aware file, zone-aware read, zone classification and context are rebuilt in the same request so the published set agrees. Response: `liveHistoryBootstrap` and `degraded.reasons` (`ENGINE25_HISTORY_MISSING`, `MARKET_HEALTH_MISSING`, `LIVE_SET_MAY_DISAGREE`). Zone-aware read says `NO_CONTEXT` (permission `A_PLUS_ONLY_NO_CONTEXT`) when both history and market health are missing. Core and Full refreshes still require history.
- **Core refresh waits for a running refresh** (2026-12-14, #863): the Render cron `Engine25 Core Refresh` (POST `?mode=core` at :30, curl `--max-time 600`) used to get 409 most hours because the 5-minute LIVE refresh held the lock. Core now waits for a running LIVE / FULL refresh, polling every 1 s up to `ENGINE25_CORE_REFRESH_WAIT_MS` (default 240 s), then runs; it still returns 409 on timeout (`reason: ENGINE25_CORE_REFRESH_WAIT_TIMEOUT`), when a Core is already running, or when another Core is already waiting. LIVE still skips while busy. A long LIVE history bootstrap (replay timeout 15 min) can still outlast the wait: that hour's Core gets 409 and the next hour runs.
- **ES daily bars for the 6-month jobs** (forward returns, daily technical, setups) come from one helper, `logic/engine25/esDailyBarsSource.js`: `&continuous=back_adjusted` when `ENGINE25_ES_CONTINUOUS=1` **and** the route confirms it (Engine 11 Option B), else Engine 11's interim join (ESZ6 `days=400` sessions before the switch +gap, ESH7 sessions from the switch on). Roll config only there: `ES_ROLL_FROM_CONTRACT` / `ES_ROLL_TO_CONTRACT` / `ES_ROLL_SWITCH_UTC` / `ES_ROLL_GAP_POINTS` (defaults ESZ6 → ESH7, 2026-12-13T23:00Z, +63.75). Not `ES_ROLL_ADJUSTMENT_POINTS` (owner-zone adapter). Each output records `source.esDailySource`. Fewer than 126 bars → that job fails clearly (history only). The interim join refuses after ESH7 stops being front (`ES_ROLL_CONFIG_OUTDATED`, ~2027-03-14): Option B must be on by then. Never the v3 dataset.

## Owner decisions (dated, never delete)
- 2026-12-11: 10m cards v2 approved as a shadow comparison; v1 stays live until the owner approves a switch.
- 2026-12-12: Claude becomes Engine 25 Manager and builds an AI developer team; after the cards, a full Engine 25 rebuild like Engine 29.
- 2026-12-12: 10m and 1h cards must run during ES futures hours (platform runs then). 4h and EOD cards in scope.
- 2026-12-12: Data use is personal only; v2 output to a private repo.
- 2026-12-12 11:45: **1h cards v2 approved for shadow (test mode).** Finish 10m + 1h first; 4h and EOD after.
- 2026-12-12: Owner's thesis to test: before a turn the 1h weakens first, then the 10m shows a burst of action (unusual volume, flip). Add to scoring.
- 2026-12-14 09:23 AZ: **10m and 1h cards v2 are LIVE; v1 becomes the shadow.** Owner set Render `INDEX_CARDS_SOURCE=v2` (verified 16:23Z: `/live/intraday` and `/live/hourly` serve `indexCardsSource: v2`). v1 jobs keep running and remain the automatic fallback. v2 runs are dispatched every 10 min by the owner's Windows Task Scheduler task `Engine25 Cards v2` (C:\ferrari-scheduler\trigger_engine25_cards_v2.py, daily 7:31 AM AZ, repeat 10 min); the GitHub cron is unreliable.

- 2026-12-14 14:52 AZ: **extend the Engine 25 Volume Turn (shadow) to all ES futures hours** — Part A stock cards PRE/POST (`TEN_MIN_CARDS_V2.md` "Extended stock sessions"), Part B overnight from index futures. Extended cards OFF until `ENGINE25_CARDS_V2_EXTENDED_ENABLED=1`.

- 2026-12-14 18:35 AZ: **Volume Turn extended + overnight (shadow) approved.** (A) Extended PRE/POST stock cards on: repo var `ENGINE25_CARDS_V2_EXTENDED_ENABLED=1` (owner sets; Claude sessions cannot set Actions variables); the owner's Task Scheduler task `Engine25 Cards v2` already repeats every 10 min around the clock. (B) Extended coverage floor **10%** approved, readings labelled lowerConfidence; trial 1–2 weeks, keep only if useful. (C) NQ/RTY/YM to the March contract (H7) like ES — requested from Engine 11 (owns the futures feed; other engines read NQ). Until then overnight futures reads are UNKNOWN (CONTRACT_MONTH_MISMATCH).
- 2026-12-14: Merged #871 (Volume Turn state on the persistent disk `/var/data/replay`), #874 (PRE/POST), #877 (overnight futures, rules draft), Frye-Dashboard #329 (main-chart toggle, preview flag OFF — live flip needs owner OK).

## Manager decisions (dated, never delete)
- 2026-12-13: **Cards v2 compat cards (the switch-served v1-shaped cards) use 50 for a breadth or momentum with no events** in an OK/THIN/DEGRADED sector — the v1 scanner's own convention (`build_outlook_source_from_polygon.py`) — with the real state kept in `v2.metricStatus` (NO_EVENTS). Approved exception to #826 "never 0/50": live consumers (Engine 25 health, sector-card breadth snapshot) turn null into 0, which would be worse. A 50 never creates a color (colors use the raw values). Any UNAVAILABLE/missing sector → the whole file falls back to v1. The native v2 files keep null + NO_EVENTS.
- 2026-12-14: Owner (09:26 AZ): "start the volume turn work in shadow, and build the preview". Volume Turn add-on reads the **v2** cards (10m + 1h, `all` view totals + per-sector numbers) through `cardsV2Switch.readV2RepoPath` (same read-only token); if v2 cannot be read it says `V2_UNAVAILABLE` with a reason and **never** uses v1 numbers. The owner's sequence runs live with the scorer's rules — **one source of truth: `scripts/score_engine25_10m_turns.py`**; the JS port (`logic/engine25/volumeTurn/ownerSequence.js`) is held to it by a shared synthetic parity fixture checked in both Python and JS CI.
