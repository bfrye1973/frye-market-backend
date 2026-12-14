# Engine 25 — state (manager keeps this current)

Updated: 2026-12-14 (Engine 25 Builder, live refresh unblock)

| Item | Who | Status | Waits on |
|---|---|---|---|
| Volume Turn add-on (shadow) — #801 / PR #802 | engine25-builder | Superseded by the v2 PR below (do not merge #802) | Manager closes #802 |
| Volume Turn add-on on cards v2 + owner sequence live (shadow) + routes + preview | engine25-builder | Backend PR #854 + frontend preview PR frye-dashboard #324 (`/engine25-volume-turn-preview`) | Manager + Sentinel review; owner: look at the preview, merge both (not while price is at a zone) |
| Cards v2 10m + 1h (shadow) — #805 / PR #803 | engine25-cards-developer (built by manager so far) | Round 2 fixes at `1bc5860`, CI green, 44 tests | ChatGPT teammate review; owner: private repo + token, merge, enable (1h OK given 12-12) |
| Cards audit 10m + 1h — PR #804 | manager | Done (docs) | Owner merge |
| Session phases for ES hours (extended / overnight / closed) | engine25-cards-developer | Design on #805 | Teammate AGREE; check Massive overnight candles after Sun 9 PM ET |
| Scoring: owner's "1h weakens, then 10m burst" sequence + THIN rule — #814 | engine25-cards-developer | PR #815 (stacked on #803), 60 tests; manager answers + reviewer CHANGES (one credit per event, burst events, wrong order, window filter) applied | Reviewer re-check |
| Cards v2 switch-ready (drop-in for v1, OFF) — #826 | engine25-cards-developer | PR open: compat cards + colors in the shadow job, `INDEX_CARDS_SOURCE` switch with v1 fallback, `/live/index-cards-status`; Python + JS tests | Manager review; owner: merge, `INDEX_CARDS_V2_READ_TOKEN`, then `INDEX_CARDS_SOURCE=v2` when he wants |
| Cards v2 dashboard preview (two bars, VOL + H/L) — #837 | engine25-cards-developer | Backend PR: read-only `GET /live/index-cards-v2/10m` and `/1h` (v2 file whatever `INDEX_CARDS_SOURCE`, `{ok:false, reason}` otherwise), 7 new tests; frontend PR: `/engine25-cards-v2-preview` page (live panel untouched) | Manager review; owner: look at the preview, merge both (needs `INDEX_CARDS_V2_READ_TOKEN` on Render to show real cards) |
| Volume Turn all ES hours — Part A: cards v2 PRE/POST + Volume Turn extended streams (shadow) | engine25-builder | PR (branch `engine25-volume-turn-extended-20261214`); probe done (private repo `engine25-probes`) | Manager + Sentinel review; owner: merge, set `ENGINE25_CARDS_V2_EXTENDED_ENABLED=1`, extend Task Scheduler to 02:00–18:00 AZ, OK the 10 % extended coverage floor and ~313k calls/day |
| Volume Turn all ES hours — Part B: overnight from index futures (INDEX_FUTURES source, `session` / `source` fields) | engine25-builder | PR (branch `engine25-volume-turn-overnight-20261214`, stacked on Part A) | Manager + Sentinel review; owner: review the overnight rules (draft), merge after Part A; Engine 11 / owner: NQ/RTY/YM front-month overrides (Z6 vs ESH7 this week) |
| Baseline from flat files (fewer calls) | engine25-cards-developer | To do | — |
| Live v1 fixes (0/0 → unavailable, weekend skip, one run per candle, 1h names) | engine25-cards-developer | To do | Owner preview + OK per fix |
| 4h + EOD audit | manager | After 10m + 1h are done (owner 12-12) | — |
| Full Engine 25 rebuild | manager + owner | After cards | — |
| Live refresh unblock after the ESZ6 → ESH7 roll (live never waits on history; shared ES daily source, Engine 11 interim join) | engine25-builder | PR #863; Sentinel APPROVE; Engine 25 reviewer changes applied (consistency rebuild, MARKET_HEALTH_MISSING / NO_CONTEXT, timeouts, per-step cooldown, 3 history files in the check) | Reviewer re-check; owner merge (not while price is at a zone). Later: `ENGINE25_ES_CONTINUOUS=1` after Engine 11 Option B (~Dec 16) |
| Trader View: show Engine 25 `freshnessStatus` / `zoneContextSource` next to score, regime, permission (`logic/traderView/buildTraderView.js` ~712; Sentinel #863 finding 3; DEGRADED can last days until Option B) | engine25-builder (or Trader View owner) | Follow-up, not in #863 | Manager assigns; owner preview (display change) |
| Persistence of Engine 25 data files across restarts (next assignment, plan below) | engine25-builder | Planned | Manager assigns; owner OK (uses the existing `/var/data` disk, no new cost) |

## Next assignment: Engine 25 files survive restarts (plan, 2026-12-14)
Assessment: moving `services/core/data/engine25-*.json` to `/var/data` would touch ~46 files (jobs, routes, Engine 29 / Engine 27 readers, `server.js`, `buildStrategySnapshot.js`), so it is **not** in the unblock PR. A smaller path already exists and is the plan:
1. `logic/durableEngineRuntimeState.js` already copies a list of files to `/var/data/replay/engine-runtime-state` and restores them at server start (`server.js`), without overwriting newer files. Today only `updateEngine25Full.js` saves 8 live files; the bootstrap inputs and the history files are not saved, so every restart rebuilds history.
2. Add an Engine 25 **history** list (the 12 outputs of `updateEngine25HistoricalReplayFull.js` + `engine25-composite-overlay-6mo.json`) and the bootstrap inputs (`engine25-data-test.json`, `engine25-market-feeds-test.json`, `engine25-intraday-macro.json`) to the restore list; save them at the end of a successful history replay / composite build and after each successful LIVE refresh. Readers unchanged (they keep reading `services/core/data`).
3. Restored history is labelled by its own `generatedAtUtc`; the LIVE bootstrap check keeps treating a restored file as present, and Core refresh rebuilds it on its schedule. Add a max age (e.g. 3 days) after which a restored history file is not restored.
4. Tests: save/restore round trip with synthetic files (temp dirs), restart → LIVE runs only LIVE steps.
Owner check: Engine 29 shares the same persist dir (`engine29-cross-market-stress.json`) — keep its entry unchanged.

