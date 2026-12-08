# Engine 28 Backtester: approach-buffer stop (owner request Dec 8 2026)

Research only. Nothing here is imported by the app; no order, flag or env change. GET requests only.

Question: for Strategy 1 entries in the approach buffer (outside the zone, approach side, within 20% or
15%/min 2 pts of the zone width), compare the live stop S0 (0.25% beyond the far edge) with S1 (halfway
far edge to midline) and S2 (far edge + 1 pt). Entries inside the zone keep S0.

- `bufferStop.core.js`: pure rules (buffer test, stops, live P1, trade simulator with halfway-to-P1
  breakeven and the 50% lock after P1, summary, Replay check extraction, held + Engine 4 call finder).
- `fetchChecks.mjs`: walks Replay (`/api/v1/replay/es/times`, `/snapshot?strategyId=intraday_scalp@10m`),
  at most 2 requests at a time, and keeps a compact record per check in `/tmp/engine28-buffer-stop/checks/`.
  Reuses the PR #648 call cache (`/tmp/engine28-retest-limit/calls`) where Engine 4 cannot matter.
  `--bars FILE` skips checks whose price is far from every owner zone.
- `runBufferStop.mjs`: builds the trade sets and prints the markdown summary (`--out FILE`). Needs in
  `/tmp/engine28-buffer-stop/raw/`: `arch_{1m,5m,10m}.json` (`/api/v1/es-bar-archive?tf=&from=&to=`),
  `live_{1m,5m,10m,15m}.json` (`/api/v1/futures/ohlc?symbol=ES&timeframe=&limit=50000`),
  `journal.json` (`/api/v1/trade-journal?limit=200`), `notexec.json` (`/api/v1/trade-journal/not-executed`).
- Owner zones come from the git history of `services/core/data/es-smz-manual-zones.txt` (read only).
- `bufferStop.test.js`: synthetic fixtures only (`node --test scripts/research/engine28BufferStop/bufferStop.test.js`).

Results: `docs/engine28/backtests/BUFFER_STOP_2026-12-08.md`. Never commit bars, snapshots or journal bodies.
