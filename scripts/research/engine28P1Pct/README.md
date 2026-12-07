# Engine 28 Backtester: P1 placement (#435)

Research only. Nothing here is imported by the app; no order, flag or env change.

- `p1Pct.core.js`: pure trade simulator (2 or 3 MES, live Engine 9 management, same as the PR #594 harness) with the P1 variants P90 / P80T / A80 / A70, and the zone-touch proxy.
- `runP1Pct.mjs`: reads the journal, tracked not-executed trades and ES bars with GET requests, caches them OUTSIDE the repo (`/tmp/engine28-p1-pct`), prints the markdown summary. Options: `--out <file>`, `--offline`, `--cache <dir>`.
- `p1Pct.test.js`: synthetic fixtures only (`node --test scripts/research/engine28P1Pct/p1Pct.test.js`).

Results: `docs/engine28/backtests/P1_PCT_2026-12-07.md`. Never commit bars or journal bodies.
