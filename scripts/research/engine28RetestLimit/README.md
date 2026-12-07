# Engine 28 Backtester: retest limit orders after a missed move (#645)

Research only. Nothing here is imported by the app; no order, flag or env change. GET requests only.

- `retestLimit.core.js`: pure rules (arm, retest prices, time-of-day relative volume, fill/cancel on closed bars, trade management).
- `fetchCalls.mjs`: walks the Replay snapshots one at a time and keeps a compact Engine 3 record per check
  (price, v5 handoff call, v7 shadow call, zone, wave-end kill) in `/tmp/engine28-retest-limit/calls/`.
- `runRetestLimit.mjs`: builds the missed-move cases and replays every variant; prints markdown (`--out FILE`).
  Needs ES bars and the journal cached in `/tmp/engine28-retest-limit/raw/`:
  `arch_{1m,5m,10m}.json` (`/api/v1/es-bar-archive?tf=&from=&to=`), `live_{1m,5m,10m}.json`
  (`/api/v1/futures/ohlc?symbol=ES&timeframe=&limit=50000`), `journal.json` (`/api/v1/trade-journal?limit=200`),
  `notexec.json` (`/api/v1/trade-journal/not-executed`).
- Owner zones come from the git history of `services/core/data/es-smz-manual-zones.txt` (read only).
- `retestLimit.test.js`: synthetic fixtures only (`node --test scripts/research/engine28RetestLimit/retestLimit.test.js`).

Results: `docs/engine28/backtests/RETEST_LIMIT_2026-12-06.md`. Never commit bars, snapshots or journal bodies.
