# Engine 28 Backtester: Bitcoin shock vs Engine 22 count breaks (#446)

Research only. Nothing here is imported by the app; no order, flag or env change. GET requests only.

Owner theory (Dec 7): Engine 22 counts hold in normal markets and break when an outside shock (this week, BTC
~60,000 -> 40,842) drives ES.

- `events.js`: the Engine 22 counts Nov 30 -> Dec 7 as made at the time (Learner log + kill levels from
  `owner-anchors.json`), one event per kill bar, outcome BROKE / WORKED, kill side, live window.
- `btcShock.core.js`: pure functions: last-closed-bar price reads (no lookahead), 4/12/24h % changes, rolling
  BTC-ES correlation of 1h returns (3 days), VIX point change, BTC move against the count while it was live,
  2x2 tables, Fisher exact p, lead/lag, shock-day counts.
- `fetchBars.mjs`: caches BTC (CME futures via `/api/v1/futures/ohlc?symbol=BTC`), ES and VIX (`/api/v1/ohlc?symbol=I:VIX`)
  bars under `/tmp/e28btc` (refuses a path inside the repo). Behind a proxy: `NODE_USE_ENV_PROXY=1`.
- `runBtcShock.mjs`: prints every table (`--out FILE`).
- `btcShock.test.js`: synthetic fixtures only (`node --test scripts/research/engine28BtcShock/btcShock.test.js`).

Results: `docs/engine28/backtests/BTC_SHOCK_2026-12-07.md`. Never commit bars.
