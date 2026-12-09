# Gear Coach: intraday gear test (owner-locked Dec 9 2026)

Research only. Nothing here is imported by the app; no order, flag, env or meter change. GET requests only.
The master gear and the meter formula are never changed: this folder only re-weights the existing light scores.

Question: which fast blend of the existing 10m / 30m / 1H meter lights best times Strategy 1 entries and exits?

- `meterLights.core.js`: the light formulas, copied verbatim from `services/core/routes/futuresMarketMeter.js`
  (main 82fee77b). A test fails if the live block changes, so the copy cannot drift silently.
- `intradayGear.core.js`: pure rules. Point-in-time light timeline (each 10m close; a light uses only its
  completed bars, last 260, min 60), candidate blends G1-G5 + the live master, band sets A (master bands)
  and B (tighter), shifts, with/against relation, favour-shift minutes, 20-before-20 outcome, giveback,
  "exit when the gear turns against" overlay, sessions (day 06:30-13:00 AZ), whipsaw counts, scoring.
- `replayChecks.core.js`: compact Replay check record (`extractCheck`, copied from the Backtester PR #697)
  and the Engine 3 held-call finder (v7 heldCycles >= 2, or v5 qualified on 2 checks in a row; no Engine 4 condition).
- `fetchChecks.mjs`: walks Replay (`/api/v1/replay/es/times`, `/snapshot?strategyId=intraday_scalp@10m`),
  at most 2 requests at a time; cache `/tmp/gc-intraday/checks/` (outside the repo).
- `runIntradayGearTest.mjs`: builds everything from the cache and prints the markdown tables (`--out FILE`,
  `--best G2:A` picks the gear shown line by line). Needs in `/tmp/gc-intraday/raw/`:
  `arch_{1m,5m,10m}.json` (`/api/v1/es-bar-archive?tf=&from=&to=`),
  `live_{1m,5m,10m,30m,1h,4h,1d}.json` (`/api/v1/futures/ohlc?symbol=ES&timeframe=&limit=50000`),
  `journal.json` (`/api/v1/trade-journal?limit=200`), `notexec.json` (`/api/v1/trade-journal/not-executed`).
- `intradayGear.test.js`: synthetic fixtures only (`node --test scripts/research/engine28GearCoach/intradayGear.test.js`).

- `caseStudy.mjs`: one-trade case study (Dec 9 LONG, Dec 4 LONG; `--from`, `--one`, `--after-min`): point-in-time lights, master, G2/G3/G5 at every 10m close,
  first Bull 2/3/4 vs the exits, price after the exit, peak tells (10m >= 83, G3 Bull 2) and down-turns, exit what-ifs. `--core PATH` runs it on another copy of
  the meter core (e.g. main `esMarketMeterCore.js`). Cache `/tmp/gc-case09/raw/`, `/tmp/gc-case04/raw/` (outside the repo).

Results: `docs/engine28/gear/INTRADAY_GEAR_TEST_2026-12-09.md`, `docs/engine28/gear/CASE_DEC09_LONG.md`, `docs/engine28/gear/CASE_DEC04_LONG.md`. Never commit bars, snapshots or journal bodies.
