# Engine 25 — Cross Markets V1 (isolated research module)

**Owner instruction:** December 10, 2026. **Assignment:** #740. **Draft review:** #741.
**Status:** Read-only calculation foundation on an isolated branch. Not wired into scheduled jobs,
dashboard, permissions, alerts, or execution. No merge/deploy authorization.

## Market universe and authority
- ES is the reference, never an independent confirmation vote.
- Oil: WTI (existing CL futures source), Brent (existing BZ futures source).
- Bonds: U.S. 10Y and 30Y Treasury yields, and TLT. **FRED DGS10/DGS30 are daily** and
  cannot provide current 4-hour SMI; present as DAILY CONTEXT separately until verified
  intraday-yield candles exist. Never invent intraday OHLC from daily yield snapshots.
- Bitcoin: **CME BTC futures** through existing `/api/v1/futures/ohlc?symbol=BTC`.
  Per #653, Massive X:BTCUSD spot is not entitled; do not poll or subscribe to it.
  Futures roll/contract mapping is owned by the existing route.
- QQQ and NVDA: existing Engine 25 market-data providers. Historical daily summary
  records are not 4-hour candles. Reuse verified 4-hour OHLC only.
- VIX: direct I:VIX, not UVXY mislabeled as VIX.
- Engine 29 retains its own authority; no 25/29 score, trading, alert, or risk changes.

## Phase 1: point-in-time evidence
Core: `services/core/logic/engine25/crossMarketsV1.js`.
Adapter: `services/core/logic/engine25/crossMarketsFeedAdapterV1.js`.
- SMI is an initial **4-hour (50,5,5) research candidate**, not yet a calibrated signal.
- Pivot highs/lows require two completed bars to the right, confirmed at the right bar's
  **close** timestamp. Do not present a historical pivot as known at the pivot's timestamp.
- Reject forming bars, duplicate timestamps, unverified source contracts, proxies, wrong
  timeframe, and unknown market sessions. A closed equity session cannot supply new live
  confirmations even while ES and BTC trade.
- Preserve source symbol, provider, endTime, timestamp contract and last observation date.
- Missing or insufficient-history evidence is NOT interpreted as market agreement.
- NVDA is a QQQ constituent, so their correlated moves must not count as independent votes.
- Falling oil/yields are NOT automatically ES-positive: cross-check recession/growth shocks.
- No detection of *intentional manipulation* from price alone. Liquidity raid remains a
  hypothesis requiring order-book or other directly supporting evidence.

## Pending integration (not implemented)
1. Verify each provider 4h bar timestamp convention, exchange/calendar alignment, and
   closed/short session endTime. Especially confirm QQQ/NVDA 4h bars and VIX market hours.
2. Feed already fetched OHLC through `analyzeExistingCrossMarkets`. Must be feature-flag
   default OFF and not open duplicate websocket/provider connections.
3. Add separate daily contextual yields and explicit per-asset exchange-session freshness
   policy; do not treat daily FRED as a 4-hour oscillator.
4. Compare SMI output with TradingView 50/5/5 on matched **completed bars**. The chart
   screenshot displayed 49 for %K; owner verbally described setting to 50. Confirm
   expected value before chart-parity acceptance.
5. Replay ES, BTC, NVDA, QQQ, oil, rates, VIX over FOMC/CPI and ordinary sessions.
   Track actual lead/lag distributions, subsequent ES follow-through, false positives,
   alerts delayed by confirmation, and results on a held-out period.
6. Independent Engine 25/29 review, CI Node test execution, owner approval before any
   merge or production scheduling/UI change.

## Validation
13 deterministic isolated checks passed in a V8 JavaScript execution harness after reading
the GitHub branch (Dec 10). This is **not** a substitute for repository Node test runner,
CI, live data acceptance, calendar/parity tests or backtest outcomes.
Tests: `services/core/tests/engine25CrossMarketsV1.test.js` and
`services/core/tests/engine25CrossMarketsFeedAdapterV1.test.js`.
