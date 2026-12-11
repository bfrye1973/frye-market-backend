# New Engine 3 — first replay (Dec 10 2026, Engine 3 Lead)

Research only. Engine: `services/core/logic/engine3/next/` (rulebook §0c), shadow, switch `ENGINE3_NEXT_ENABLED` OFF, not wired to the server.
Script: `scripts/research/engine3Next/runReplay.mjs` (bars from the ES bar archive, owner zones from the zones file, read-only).

**Data:** 1m bars Nov 30 – Dec 10 2026 (9 sessions, ~11,900 bars), all 13 owner NEG zones as of today's file.
**Scoring:** stop = Strategy 1 (0.25% beyond the far edge); target = near edge of the next zone, else 2R; first touch, one
session max; no fees. Counts are descriptive, not probabilities.

## Results (aggregate)
| Break confirm | GOs | Entry | Filled | Target | Stop | Total R | Avg stop (pts) | Minutes after GO |
|---|---|---|---|---|---|---|---|---|
| 10m+5m (owner pick) | 103 | at the GO | 103 | 45 | 40 | -2.6 | 45.9 | 0 |
| | | 2nd 5m candle | 83 | 39 | 31 | -4.3 | 48.6 | 18 |
| | | 2nd 10m candle | 62 | 34 | 19 | +1.0 | 51.7 | 37 |
| | | limit at midline | 59 | 20 | 28 | -5.6 | 37.8 | 13 |
| 5m+5m | 107 | at the GO | 107 | 48 | 40 | +0.7 | 45.6 | 0 |
| | | 2nd 5m candle | 84 | 40 | 31 | -3.9 | 48.7 | 18 |
| | | 2nd 10m candle | 63 | 33 | 20 | -0.1 | 51.5 | 37 |
| | | limit at midline | 61 | 21 | 28 | -4.7 | 37.8 | 12 |
| 10m+10m | 95 | at the GO | 95 | 44 | 37 | -0.4 | 46.3 | 0 |
| | | 2nd 5m candle | 81 | 40 | 30 | -2.4 | 48.8 | 18 |
| | | 2nd 10m candle | 65 | 35 | 20 | +1.2 | 51.5 | 35 |
| | | limit at midline | 49 | 17 | 24 | -5.4 | 37.9 | 15 |

GOs by signal (10m+5m): held break 45, acceptance 36, edge sweep 15, defense 7, liquidity grab 0.
The Dec 10 09:52 LONG that v7 gave on zone 7,082–7,130 does **not** happen in the new engine.

## Limits (read before deciding)
- Only 9 sessions; Dec 10 (CPI + rate decision) included.
- No Engine 4 history in the replay, so the liquidity grab (rule 19) can never pass its Engine 4 check: 0 grabs.
- No fills fed back, so many GOs end on the 60-minute no-fill limit and re-start later (live, Engine 8's fill keeps it on).
- Zones are today's file; any zone edits during the period are not replayed.
- Stops average ~46 pts because most GOs come mid-zone: the stop sits beyond the far edge.
