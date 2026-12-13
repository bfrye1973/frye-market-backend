# Engine 25 10-minute sector cards — research (Dec 11 2026) and v2 plan

Owner: Brian. Manager: Claude (Engine 29 Manager). Status: **v2 approved as a shadow comparison (Dec 11 21:23 AZ); built Dec 12 — see `TEN_MIN_CARDS_V2.md`**. v1 stays live and unchanged.
Times are AZ. US stocks open **7:30 AM AZ** (9:30 ET) and close 2:00 PM AZ.

## What v1 is (as written today)
- Source: `scripts/build_outlook_source_from_polygon.py` (10m) and `scripts/build_outlook_hourly_source.py` (1h), sector lists `data/sectors/*.csv` (11 sectors, 5,470 stocks), volume roll-up `scripts/sector_volume.py`. Published to `data-live-10min` / `data-live-hourly`; every 10m run archived on `data-archive-10min` (`data/engine25-10m-history/YYYY-MM-DD/HHMMSS/`).
- **10m (finished candles only, ~every 10 min):** per stock, last candle closes above the high of the prior 2 candles = new high; below their low = new low; 3 rising closes = 3U, 3 falling = 3D. Last candle's volume counts as buying if 3U, selling if 3D, otherwise neither. Per sector: breadth % = NH/(NH+NL), momentum % = 3U/(3U+3D), buy/sell volume %.
- **1h (hourly at ~:02):** same idea on 1h candles; new high/low vs the prior 10 hours; last hour's volume.

## How it ran on Dec 11 (one day; strong hint, not proof)
| AZ | ES | 10m stocks up | 10m buying vol | 1H buying vol |
|---|---|---|---|---|
| 8:02 | ~7044 (low) | 25% | 21% | 44% (8:02) |
| 8:12 | ~7052 | 52% | 58% | still sellers |
| 8:42 | ~7085 | 80% | 86% | — |
| 9:41 | ~7118 (high) | 79% | 76% | 72% (9:04) |
| 9:52 | ~7102 | 52% | 34% | 85% (10:04) |
| 12:21 | ~7094 | 25% | 12% | 40% (12:04) |
| 13:12 | ~7085 | 20% | 19% | 25% (13:02) |
- **10m cards caught both turns fast:** flipped to buyers at 8:12 (~8 pts off the low, ES then +65); flipped to sellers at 9:52 right after the high.
- **1h cards lagged ~1 hour** (peak buying 85% at 10:04, after the 9:41 top).
- That gap is the **"1H rolling over"** signal (10m flipped, 1H still the other way) — it was the early signal both times.
- Low stock coverage before ~7:40 was **pre-market** (market opens 7:30 AZ), not a bug.
- The cards publish reliably every 10 min (runs every ~5 min). The 10–21 min gaps seen earlier are in **Engine 25's reader** (participation / distribution pressure 10m history), not the cards.
- Notes: v1 buying volume only counts stocks on a 3-candle streak (most volume = neither); 1h candles start on the clock hour, so the first stock-session hour mixes 30 min of pre-market.

## Not the same thing: Engine 29's 10m tiles
Engine 29's "10M LIVE CONDITION" tiles are % price moves of ~13 funds/indexes (SPY/QQQ, RUT/IWM/MDY/RSP, SOX/SMH/XLK, HYG/JNK, XLF/KRE, VIX), often on a forming candle. Dec 11: they moved with ES at the same time (Headline 0.94, VIX −0.89) but did not predict the next 10 min (all ≈0). The 1H Engine 29 card said STRESS/RISK OFF at the day's low and RECOVERING at the high. → Fix in the Engine 29 rewrite (finished candles, rename "Breadth", drop/hide Credit and Financials, two-sided 1H).

## v2 plan (shadow, side by side with v1)
1. **Count all the volume:** each stock's last finished 10m candle volume is buying or selling by its own candle (close vs prior close), not only 3-candle streaks. Faster (1 candle, not 3).
2. **Heavy trading counts more:** weight by relative volume vs the same time of day.
3. **"ES stocks" view:** S&P 500 members on their own, next to all 5,470.
4. **Regular-session candles only** in the lookback (no pre-market), including the first hour.
5. **Keep:** 10m new high / new low, sectors, finished candles only, every 10 minutes.
- **Prove it:** same candles for v1 and v2; score who flipped first at turns, false flips, and points from the low/high. v1 history is in the archive; v2 replay needs past 10m candles for 5,470 stocks — **check it fits the current Polygon plan first (no new cost without owner OK)**.
- Fits the Engine 25 rewrite and feeds the Volume Turn add-on. Runs after the add-on; does not change the weekend timeline. v1 stays live until Brian approves a switch.
