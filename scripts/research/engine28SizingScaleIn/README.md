# Engine 28 Backtester: $300 sizing + scale-in (#435)

Research only. Nothing here is imported by the app; no order, flag or env change.

- `sizing.core.js`: pure simulator (live Engine 9 management, P1 rule "80% when midline gap > 80") with fixed 3 MES, $300 risk sizing, and the scale-in at +20/+30/+40 pts.
- `runSizing.mjs`: same 32-trade set as PR #656 (`../engine28P1Pct`, built on #594). Reads GET routes, caches OUTSIDE the repo (`/tmp/engine28-sizing`). Options: `--out <file>`, `--offline`, `--cache <dir>`.
- `sizing.test.js`: synthetic fixtures only (`node --test scripts/research/engine28SizingScaleIn/sizing.test.js`).

Results: `docs/engine28/backtests/SIZING_SCALEIN_2026-12-07.md`. Never commit bars or journal bodies.
