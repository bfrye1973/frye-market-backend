# Engine 25 — 10-minute sector cards v2 (SHADOW)

Owner: Brian. Manager: Claude (Engine 29 Manager). Builder: Engine 25 Builder. Plan: `TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md`.
Status: built Dec 12 2026, **shadow, OFF until the owner turns it on**. v1 stays live and unchanged until Brian approves a switch. Evidence only — no buy/sell words, no vote.

## What v2 does (per finished 10m candle, 7:30–14:00 AZ)
| | v1 (live) | v2 (shadow) |
|---|---|---|
| Which volume counts | only stocks on a 3-candle streak | every stock's own candle (close vs prior close; first candle of the day: close vs open, so the overnight gap is not counted) |
| Heavy trading | same weight | weight = volume ÷ median volume of the same time of day over the last 20 sessions, kept between 0.25 and 4 (1 when no history) |
| Stocks | 5,470 | 5,470 ("all") **and** S&P 500 ("es", 503; 14 of them are outside the 5,470 and are fetched for this view only) |
| Candles | today in UTC, includes pre-market | regular session only (no pre-market in the lookback) |
| Kept | 10m new high / new low, sectors, finished candles | same rules, on regular-session candles |

Each reading is keyed by its candle (`candleStartUtc`), counted once. Forming candles are never used. Status: `OK`, `LOW_COVERAGE` (< 50 % of stocks had a candle), `SESSION_CLOSED` (not published).
Every reading also carries a **v1 replica** — v1's own flag function on the same fetched candles — so v1 and v2 compare candle for candle.

Main numbers per view (totals and each sector): `volumeBuyPct` (buy ÷ (buy + sell) volume), `volumeBuyPctWeighted`, `stocksUpPct`, `breadthPct` (new highs ÷ (highs + lows)), `coveragePct`, `unusualVolume` (stocks at ≥ 2× normal). Aliases `advancingVolumeSharePct` / `advancingBreadthPct` match what the Volume Turn add-on reads. No per-stock prices or volume are written.

## Files
- `scripts/engine25_10m_v2.py` — pure logic. `scripts/build_engine25_10m_v2_shadow.py` — CLI: `baseline`, `build`, `replay` (offline only).
- `scripts/score_engine25_10m_turns.py` — scoring: at each ES turn (zigzag ≥ 15 pts, hindsight label only), which series flipped first (2 readings in a row past 50 ± 5), lag in minutes, ES points from the low/high at the flip, false flips. Reads v2 readings (+ v1 replica) and, optionally, the live v1 archive (`data-archive-10min`).
- `data/engine25/sp500_members.csv` — S&P 500 member list (public; see README next to it).
- `.github/workflows/engine25-10m-v2-shadow.yml` — every 10 min (2 min after each candle), runs only when repo variable `ENGINE25_10M_V2_ENABLED=1`. Publishes to branch `data-shadow-engine25-10m-v2`: `data/engine25_10m_v2.json` (latest) and `data/history/YYYY-MM-DD/HHMM.json` (AZ candle start, 60-day retention). Never touches `data-live-10min` or the v1 archive. The time-of-day baseline lives in the GitHub Actions cache only (not in the repo).
- Tests: `tests/test_engine25_10m_v2.py` (26, synthetic), CI `engine25-10m-v2-tests.yml`.

## Polygon calls (same plan, no new data)
- Live: 5,484 calls per run (1 per stock, like v1), ~39 runs per day ≈ 214k calls/day — about the same as v1 already makes. Plus 5,484 calls once a day for the baseline (32 days of 10m candles each).
- Replay of past days (to score v2 before live data builds up): ~5,484 calls once for up to ~30 days of history. **Not run — needs owner OK**; the downloaded candles stay outside the repo.

## How to score
```
python scripts/score_engine25_10m_turns.py --es-bars es_10m.json \
  --v2-dir <shadow branch>/data/history --v1-archive <archive branch>/data/engine25-10m-history \
  --out-md score.md
```

## Open / owner decisions
1. Turn it on (repo variable) after merge; confirm the extra Polygon calls are fine on the current plan.
2. OK for the one-time replay download (~5.5k calls).
3. Later: switch v1 → v2 only after 2–3 weeks of scoring.
