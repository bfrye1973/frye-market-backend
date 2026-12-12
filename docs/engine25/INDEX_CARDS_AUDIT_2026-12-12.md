# Engine 25 — 10m and 1h Index Sector Cards audit (Dec 12 2026)

By: Engine 25 Builder (Claude). Checked against the code on `main` (8d4bb77), the live branches (`data-live-10min`, `data-live-hourly`), the 10m archive for Dec 11 (241 records) and the GitHub Actions run history. Also checks the ChatGPT index-card teammate's write-up. No code changed.

## Part 1 — ChatGPT write-up: what holds and what doesn't
| Claim | Verdict |
|---|---|
| Cards use individual stocks (5,470 in 11 sectors), not ETFs/SPY/ES | ✅ for the **sector cards**. ⚠️ But the 10m header numbers `breadth_10m_pct` / `momentum_10m_pct` are overwritten by `compute_trend10m.py` with **sector-ETF EMA10>20 alignment** and a **SPY** momentum combo — not the stock cards. |
| Completed candles only, forming candle dropped | ✅ |
| "Historical data requested: 20 calendar days" | ❌ `FD_LOOKBACK_DAYS=20` in the workflow is **never read**. The script reads `FD_INTRADAY_DAYS` (default 2) and then keeps only today's candles. `FD_RETRY_MAX` and `FD_SCALPER_ENABLE` are also unused. |
| NH/NL lookback 3 = close vs the 2 previous candles' high/low | ✅ |
| Momentum = strict 3-close UP / DOWN sequences | ✅ |
| 50 % when nothing qualifies | ✅ in the scanner. ⚠️ But if a sector is **missing**, `make_dashboard.py` fills it with 0 % / 0 % → it shows **Bearish**. Same when the Polygon key is missing (every sector 0/0 → all Bearish). |
| Mode B hysteresis (enter 55/45, stay 51/49) | ⚠️ Code is there but **never works**: the state file `data/sector_outlook_state_10m.json` is not in the repo and not published, and every run starts from a fresh checkout. So every run starts at Neutral → plain 55/45 cut-offs, no "stay" band. Config file `config/sector_outlook_10m.json` doesn't exist either (defaults used). |
| Volume fields | ✅ shapes correct. Only 3-streak stocks count as buying/selling — **54 % of volume is "neither"** (Dec 11 median, regular session). |
| Uses today's UTC date, not a New York session | ✅ — and it matters (see A2, A3). |
| Negative volume accepted | ✅ true; minor. |
| (not covered) 1-hour cards | See Part 3. |

## Part 2 — 10m cards: findings (worst first)
**A1. Stale stocks are counted as if current (unmeasured, likely large).** Each stock uses *its last candle today*, not *this candle*. A stock that didn't trade in the last 10 min keeps its old NH/NL/3U/3D flags. "stocksWithVolume" (81–86 % of 5,470 on Dec 11) only means "had any candle today". The size of the stale share can't be measured from the archive (needs per-stock candles). v2 fixes this (only the current candle counts).

**A2. Pre-market in the lookback.** UTC "today" starts at 4 AM ET pre-market. The first regular candles (7:30–7:50 AZ) compare against thin pre-market candles for NH/NL and 3U/3D. Dec 11: pre-market readings had ~35 M volume vs 487 M for the 7:30 candle. v2 fixes this.

**A3. Runs and publishes on weekends and overnight.** 100 10m runs and 16 1h runs on **Saturday Dec 12**. The live file at 8:56 AZ Saturday shows Real Estate **Bearish** and Consumer Staples momentum 100 % from a handful of off-hours trades (24–241 stocks per sector). Engine 25's distribution-pressure reader has its own session guard; the dashboard cards do not.

**A4. Every candle is published twice.** Runs fire at :x0:30 and :x4:06. The two readings are identical (143 of 241 archive records on Dec 11 repeat the previous one). Wasted calls (~5,470 per duplicate run) and the archive double-counts candles; anything that counts "readings in a row" (e.g. "2 readings in a row") can be fooled — 2 readings may be 1 candle. The Volume Turn add-on keys by candle, so it is safe; other readers should check.

**A5. Hysteresis doesn't stick** (Part 1). Colors can flip on every candle around 55/45.

**A6. Most volume isn't counted.** Only 3-close streaks classify volume → ~54 % "neither". A reversal shows in volume only after 3 candles (30 min). v2 counts every candle.

**A7. Small samples swing whole sectors.** Utilities and Real Estate often decide on 15–40 qualifying stocks (Dec 11 regular-session minimums: Real Estate 17 up/down and 15 NH/NL; Utilities 18 / 15). One or two stocks move a card 5–10 points. No minimum-sample rule.

**A8. Silent failures.** Any per-stock error (timeout, 429) becomes 0/0/0/0 and still counts as scanned; there is no failure count in the output. A Polygon outage looks like a quiet market.

**A9. Missing sector → Bearish** (Part 1).

**A10. Who triggers the runs is not in the repo.** Every run on Dec 11–12 is `workflow_dispatch`; the YAML `schedule:` produced none. The dispatcher (an outside cron) is undocumented — single point of failure.

## Part 3 — 1h cards: findings
**B1. Different rules from 10m, same-looking card.** 1h NH/NL = this hour's **high/low** vs the prior **10 hours** (10m uses **close** vs 2 candles). 1h momentum = 3 rising/falling hourly closes. Mixed definitions make 10m-vs-1h comparisons apples-to-oranges.

**B2. Extended hours in the 10-hour lookback.** Polygon hourly candles include 4 AM–8 PM ET (16 a day). "Prior 10 hours" during the session reaches back into pre-market and yesterday's after-hours — thin, low-volume candles.

**B3. First hour is half pre-market.** Candles are clock hours: the 9:00–10:00 ET (7:00–8:00 AZ) candle mixes 30 min pre-market + the open.

**B4. Built-in ~1 hour lag.** Runs at :00:15, publishes at :02–:04, covering the hour that just ended. That's the lag seen on Dec 11 (peak buying at 10:04 after the 9:41 top). This is by design; it's why the 10m vs 1h "rolling over" read works.

**B5. Sector names not cleaned.** 1h cards publish raw names `tech` and `Healthcare`. `make_dashboard_hourly.py` looks up "information technology" and "health care" for **risk-on**, so risk-on silently uses 6 of 8 sectors (Tech and Health Care missing).

**B6. No outlook label in the backend.** 1h cards carry no Bullish/Neutral/Bearish; the dashboard decides colors itself (thresholds not verified here).

**B7. Same issues as 10m:** stale stocks (last hourly candle may be old), 24/7 runs incl. weekends, silent per-stock failures, 0/0 fill on missing key, undocumented dispatcher (YAML has no schedule at all).

## Part 4 — What to do (proposals; owner decides)
| # | Fix | Where | Risk to live |
|---|---|---|---|
| 1 | Count only the current candle; regular session only; all volume; S&P view | **10m v2 (PR #803, shadow)** — covers A1, A2, A3, A6 | none (shadow) |
| 2 | Stop the duplicate :x4 dispatch (or skip publish when the candle hasn't changed) | outside dispatcher / workflow | low; saves ~50 % of 10m calls |
| 3 | Skip outside the stock session (weekends, overnight) or label `SESSION_CLOSED` | 10m + 1h workflows | low; dashboard shows the last session's cards |
| 4 | Fix 1h sector names (canonicalize like 10m) | `make_dashboard_hourly.py` | changes 1h risk-on value |
| 5 | Make hysteresis real (persist state on the live branch) or remove it | `make_dashboard.py` + workflow | changes 10m card colors |
| 6 | Missing sector / no key → "UNAVAILABLE", not 0/0 Bearish; add a failed-stock count | both scanners | low |
| 7 | Minimum sample per sector (e.g. < 25 qualifying stocks → show "thin") | both | display only |
| 8 | 1h v2 in shadow: regular-session hours (9:30-anchored), close-based NH/NL like 10m, current-candle only | new shadow script | none (shadow) |
| 9 | Document the dispatcher (what calls the workflows, from where) | docs | none |

Items 2–7 touch live outputs → owner OK + preview first. Items 1 and 8 are shadow.
