# Engine 4 — GOs that volume blocked (case list)
Owner-approved Dec 19 2026 (issue #446). Every Engine 3 GO that Engine 6 blocked because Engine 4 was not confirmed on the same side. Price moves are points in the trade's direction from the GO close. "Bars" = the two 5m bars of the GO's 10m candle, volume vs the normal for that time slot (TOD median, last 10 sessions).
Source until v8 runs live: replay reconstruction of v8 take-and-hold GOs (approximate: no Active Move lock, no strong-break GOs).

| # | GO (AZ) | Zone | Side / price | Engine 4 read | Bars vs normal | +30 min | +60 min | Best / worst in 60 min | Volume block was |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Thu 12-11 03:30 | NEG 7082 | LONG 7113.25 | NONE | 0.48× buy, 0.49× sell | +3.25 | +5.50 | +12.25 / −2.75 | **wrong** (missed a small winner) |
| 2 | Sun 12-14 12:20 (Sunday open) | NEG 7082 | SHORT 7095.25 | NONE | 0.82× buy, 0.78× sell | −2.50 | +12.25 | +16.50 / −7.75 | **wrong** (missed a winner) |
| 3 | Mon 12-15 10:30 | NEG 6988 | SHORT 7002.75 | two-sided | 1.40× buy, 1.02× sell | +6.25 | +1.50 | +10.50 / −31.50 | **right** (saved a 31-pt drawdown) |

Notes:
- #1 and #2: both bars were well under normal volume on both sides. Thin markets (overnight, Sunday open). Price drifted the GO's way slowly.
- #3: buyers showed up at 1.4× right at the GO. Volume disagreed with price and price later went 31 pts against the short.
