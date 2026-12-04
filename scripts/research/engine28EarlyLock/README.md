# Engine 28 Backtester: early profit protection + stop caps (#435)

Research only. Nothing here is imported by the app; no order, flag or env change.

- `earlyLock.core.js`: pure trade simulator (3 contracts, live Engine 9 rules, early-lock variants, stop caps) and the zone-visit proxy.
- `runEarlyLock.mjs`: reads the journal, tracked not-executed trades and ES bars with GET requests, caches them OUTSIDE the repo
  (`/tmp/engine28-early-lock`), prints a markdown summary. Options: `--exploratory` (extra `X-` hybrids), `--tf 10m` (force one bar size), `--out <file>`, `--offline`.
- `earlyLock.test.js`: synthetic fixtures only (`node --test scripts/research/engine28EarlyLock/earlyLock.test.js`).

Results: `docs/engine28/backtests/EARLY_LOCK_STOP_CAP_2026-12-04.md`. Never commit bars or journal bodies.
