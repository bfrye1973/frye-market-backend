# Engine 21 — index alignment

**Owner:** Brian. **Manager:** Claude Engine 21 (from Dec 22 2026). **Display only:** no trading engine reads v1.

## Rule sheet, v1
- **Symbols (8):** ES, SPY, QQQ, IWM, DIA, NVDA, MDY, VIX.
- **ES** is the futures contract the system is on now (`/api/v1/futures/ohlc?symbol=ES`). In the stock feed "ES" is a different company; never use it.
- **Two separate reads:** 10m and 30m. Finished, clock-aligned candles only.
- **Direction:** UP = EMA10 > EMA20 and close > EMA20. DOWN = the opposite. Anything else = FLAT. EMAs run over the full series, extended hours included.
- **VIX is inverse:** VIX up = BEAR for the market, VIX down = BULL.
- **Leading side** = the side with more symbols. Each symbol is aligned or not aligned with it. 8 of 8 = FULL, 7 of 8 = NEAR, a tie = SPLIT.
- **No fresh candle = NO DATA.** It never counts as aligned.
- **Price** is live; **change** is measured from the 9:30 ET stock open for all 8, ES included. Neither one affects alignment.

## Saved readings (from Dec 22 2026, for Engine 3 to test later)
- Every closed 10m and 30m reading: close time, leading side, count, and each symbol's direction, aligned flag and close.
- `GET /api/v1/engine21-alignment/v1/history?date=YYYY-MM-DD&tf=10m|30m` (Arizona day; both optional). Files: `/var/data/replay/engine21/alignment/`.
- **LIVE** = saved within 5 minutes of the close. **REBUILT** = filled in later from price history, using only bars up to that candle. Gaps up to 24 hours fill themselves.
- For a no-lookahead test, a reading is known at `candleClose` plus about 1 minute, not at `candleStart`.
- Nothing is saved when all 8 markets are closed. Overnight, symbols that are not trading are NO_DATA.
- Record only: no engine reads this to trade.

## Owner's words (Dec 22 2026, AZ)
- 10:59 "You need to use our current ES futures contract that we are currently using."
- 11:01 "i want to see which ones are aligning and which one are not aliging remember vix is inverse"
- 11:11 "i want current price and how much has price go down or up since open" / "I want a 10-minute one and a 30-minute one."
- 11:14 "Let's make it live so we can see it."
- 12:38 (message he passed on) "Please save every closed 10-minute and 30-minute alignment reading from today on, with the time and each symbol's direction, so Engine 3 can test it later."

## Chosen by Claude, not by the owner
- Measuring ES change from the 9:30 ET stock open instead of the futures session open.
- The 60-candle minimum before a symbol gets a direction.

## Files
- v1: `services/core/logic/engine21AlignmentV1.js`, route `GET /api/v1/engine21-alignment/v1`, tests `services/core/tests/engine21AlignmentV1.test.js`
- History: `services/core/logic/engine21AlignmentHistory.js`, tests `services/core/tests/engine21AlignmentHistory.test.js`
- v0 (SPY, QQQ, DIA, UVXY): `services/core/logic/engine21Alignment.js`. Unchanged; it still feeds the strategy snapshot.

## Not tested yet
Nobody has measured whether alignment comes before a hard ES move. Test sheet to the owner first, then the backtest. No alerts and no trading use before that.

## Known v0 problems (not fixed here)
- EMAs start from only the last 10 / 20 bars.
- The stock feed cuts candles from the minute of the request, so v0 reads can change with the time of the call.
