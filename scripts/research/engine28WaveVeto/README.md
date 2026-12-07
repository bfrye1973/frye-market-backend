# Engine 28 Backtester: block or downgrade an Engine 3 call on the other side's evidence (#446)

Research only. Nothing here is imported by the app; no order, flag or env change. GET requests only.

Owner redirect (Dec 6, 20:11 AZ): Engine 22 wave counts are not trusted for this test. The main test uses
price/volume evidence of the other side at the edge; Engine 22 "C at its end" accuracy is a side table only.

- `extract.js`: one Replay snapshot -> compact check (price, Engine 3 v7 call else v5, zone, Engine 18 edge votes,
  Engine 4 v8 absorption, Engine 22 Submicro card). As published at that time (no lookahead).
- `fetchChecks.mjs`: walks `/api/v1/replay/es/times` + `/snapshot` (at most 2 requests in flight) and writes
  `/tmp/e28wv/checks/YYYY-MM-DD.jsonl`.
- `waveVeto.core.js`: pure rules: calls (held 2+ checks), evidence (a) Engine 18 defended edge, (b) Engine 4
  absorption >= 2x time-of-day in the last 60 min, (c) §10.4 sweep + 10m close back inside in the last 6 x 10m bars,
  lift on a 10m close beyond the swept / defended extreme, variants P0-P3, live Strategy 1 exits, +/-20 first,
  Engine 22 side table.
- `runWaveVeto.mjs`: builds every table (`--out FILE`). Bars: `/tmp/engine28-retest-limit/raw/` (PR #648 cache) plus
  `/tmp/e28wv/raw/live_{1m,5m,10m}.json` (`/api/v1/futures/ohlc?symbol=ES&timeframe=&limit=`). v5-era checks are
  reused from `/tmp/engine28-retest-limit/calls/`. Owner zones from the git history of
  `services/core/data/es-smz-manual-zones.txt` (read only).
- `waveVeto.test.js`: synthetic fixtures only (`node --test scripts/research/engine28WaveVeto/waveVeto.test.js`).

Results: `docs/engine28/backtests/WAVE_VETO_2026-12-06.md`. Never commit bars or snapshots.
