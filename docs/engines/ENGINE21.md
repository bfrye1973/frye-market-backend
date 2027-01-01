# Engine 21 — index alignment

**Owner:** Brian. **Manager:** Claude Engine 21 (from Dec 22 2026). **Read by one trading rule:** Strategy 1's index rule (Brian approved Dec 30 2026 17:23, before a full backtest): `logic/strategy1/indexAlignment.js`, 30-minute frame, `docs/engines/ENGINE3.md` rule 6 (since Dec 31 written down only, it blocks no trade yet). Changing the symbols, the direction rule or the 30m output changes trades: tell the Engine 3 Manager first.

## Rule sheet, v1
- **Symbols (8):** ES, SPY, QQQ, IWM, DIA, NVDA, MDY, VIX.
- **ES** is the futures contract the system is on now (`/api/v1/futures/ohlc?symbol=ES`). In the stock feed "ES" is a different company; never use it.
- **Two separate reads:** 10m and 30m. Finished, clock-aligned candles only.
- **Direction:** UP = EMA10 > EMA20 and close > EMA20. DOWN = the opposite. Anything else = FLAT. EMAs run over the full series, extended hours included.
- **VIX is inverse:** VIX up = BEAR for the market, VIX down = BULL.
- **Leading side** = the side with more symbols. Each symbol is aligned or not aligned with it. 8 of 8 = FULL, 7 of 8 = NEAR, a tie = SPLIT.
- **No fresh candle = NO DATA.** It never counts as aligned.
- **Price** is live; **change** is measured from the 9:30 ET stock open for all 8, ES included. Neither one affects alignment.

## Owner's words (Dec 22 2026, AZ)
- 10:59 "You need to use our current ES futures contract that we are currently using."
- 11:01 "i want to see which ones are aligning and which one are not aliging remember vix is inverse"
- 11:11 "i want current price and how much has price go down or up since open" / "I want a 10-minute one and a 30-minute one."
- 11:14 "Let's make it live so we can see it."

## Chosen by Claude, not by the owner
- Measuring ES change from the 9:30 ET stock open instead of the futures session open.
- The 60-candle minimum before a symbol gets a direction.

## Files
- v1: `services/core/logic/engine21AlignmentV1.js`, route `GET /api/v1/engine21-alignment/v1`, tests `services/core/tests/engine21AlignmentV1.test.js`
- v0 (SPY, QQQ, DIA, UVXY): `services/core/logic/engine21Alignment.js`. Unchanged; it still feeds the strategy snapshot.

## Not tested yet
Nobody has measured whether alignment comes before a hard ES move. Test sheet to the owner first, then the backtest. No alerts and no trading use before that.

## Known v0 problems (not fixed here)
- EMAs start from only the last 10 / 20 bars.
- The stock feed cuts candles from the minute of the request, so v0 reads can change with the time of the call.
