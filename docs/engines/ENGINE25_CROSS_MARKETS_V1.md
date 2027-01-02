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
51 deterministic isolated checks passed in a V8 JavaScript execution harness after reading
the GitHub branch (Dec 10). This is **not** a substitute for repository Node test runner,
CI, live data acceptance, calendar/parity tests or backtest outcomes.
Tests: `services/core/tests/engine25CrossMarketsV1.test.js` and
`services/core/tests/engine25CrossMarketsFeedAdapterV1.test.js`.

## Phase 2: replay and existing futures-route conversion (isolated)
- `crossMarketsReplayV1.js`: derives timestamped closed-candle SMI crossing and confirmed swing events;
  compares historical market turns with direction-consistent ES events within a supplied bounded time
  window and requires **matching event family** (SMI to SMI, swing to swing). A leader event cannot be
  reused to count multiple ES turns; an event after ES cannot count as preceding ES.
- Separate hindsight-only ES response grading records baseline, completed future horizon, end close,
  favorable/adverse excursion, and ungradable cases. Descriptive counts are **not** predictive probabilities.
- Existing `/api/v1/futures/ohlc?timeframe=4h&debug=1` explicitly supports 4-hour candles for
  futures roots ES/BTC/CL/BZ. Its chart-bar `time` field is **Unix seconds**, while the core requires
  milliseconds. `packetFromExistingFuturesOhlc` converts only validated trusted debug payloads,
  checks root/resolved contract, and rejects incompatible units. It does not fetch data.
- CME BTC futures have futures trading breaks, not continuous spot-crypto hours. No spot feed claims.
- Engine 29's CL/BZ builder currently supports daily, 1h, 30m, 10m but not native 4h;
  use a verified existing 4h futures route view rather than pretend Engine 29's existing payload is 4h.
- Current isolated tests: `engine25CrossMarketsV1.test.js`,
  `engine25CrossMarketsFeedAdapterV1.test.js`, `engine25CrossMarketsReplayV1.test.js`.
  51/51 direct V8 checks passed; **Node CI and true market-data parity remain pending**.

## Parallel assignment awareness
Issue #738 also describes Cross Markets but omits VIX and originally presumed BTC/USD spot.
This Engine 25 assignment #740 follows the owner's *later* explicit decisions to add VIX and
50/5/5 4-hour SMI and to place the module inside Engine 25. No live changes are made to #738.

## Phase 3: verified TradingView SMI arithmetic, session-aware research cohorts, diagnostic read

### TradingView reference correction (2026-12-10)
Source: https://www.tradingview.com/support/solutions/43000707882-stochastic-momentum-index-smi/
- `%K Length` is the high/low range window.
- `%D Length` is the double-EMA smoothing period, **not** the final signal EMA.
- `EMA Length` is the EMA of the SMI line.
- Pine `ta.ema` uses the first non-na source value as its seed, unlike
  an SMA-seeded EMA warm-up. We corrected both parameter wiring and initial seed.
- The owner's initial 50/5/5 settings gave equal smoothing lengths, masking
  the swapped-parameter defect. Regression now uses deliberately unequal
  D/EMA settings against an independent streaming recurrence.
- This is mathematical parity with the published formula on synthetic bars,
  **not** verified line-by-line parity with the owner's exact TradingView candles.

### Session-aware historical cohort
- `crossMarketsCohortStudyV1.js` accepts explicit, validated *overlapping*
  market eligibility windows for each ES/leader pair. Rejects ambiguous
  overlapping windows, excludes simultaneous events as evidence of leadership,
  and never joins events across the ES/BTC futures trading break or equity close.
- Chronological train/holdout split with configurable time embargo; historical
  ES outcomes may not look into the holdout side of the split.
- Declusters rapid repeated leader events into episodes. Each distinct window
  is evaluated separately; overlapping/missing periods are not interpolated.
- Event-follow-through percentages are suppressed until the minimum
  independent-episode count is met. Passing that count is descriptive,
  not proof of predictability or causation.
- Future response grading requires both a fully completed horizon and ES bars
  inside the same eligibility window. A market closure produces an
  **UNGRADABLE** observation, never a success.

### Non-scoring six-group assessment
- `crossMarketsAssessmentV1.js` describes oil, Treasury yields/TLT,
  CME BTC futures, QQQ+NVDA (one related group), and direct VIX.
- ES is an observed reference; it is not a sixth confirmation vote.
- Downtrend plus rising SMI remains *unconfirmed early improvement*.
  SMI rising does **not** overwrite bearish price structure.
- Neither declining oil nor declining yields automatically counts as
  favorable for ES; demand/recession explanations and the inverse bond
  price/yield relationship remain explicit.
- No trading state, permission, order, macro-shock label, or journal mutation.

Validation: **51/51** isolated V8 checks passed (seven test files), including
unequal-parameter SMI, separate market sessions, chronological holdout,
non-independent QQQ/NVDA grouping, and incomplete 4h bars. Repository Node CI,
real-feed/TradingView bar parity, exchange calendars, held-out performance
and independent review still pending. The draft is not merge/deploy ready.

## Default-OFF preview assembler
- `crossMarketsPreviewV1.js` accepts already verified and fetched packets;
  it opens **no** provider socket, makes no HTTP call, and does not publish routes.
- Feature flag `ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED=YES` must be explicitly
  supplied by the caller. The default returns `DISABLED` with
  `OWNER_APPROVAL_REQUIRED`.
- An enabled offline preview only returns the point-in-time observation
  and the descriptive, non-scoring six-group assessment. Missing feeds,
  malformed settings, or an invalid clock fail closed to degraded output.
- The flag is **not registered in production settings**, no runtime consumer is
  wired, and no owner permission to activate it has been requested or given.
- Four additional tests cover disabled, missing time, partial sources and bad SMI
  settings. **51/51** isolated V8 checks passing total; repository Node CI,
  verified historical sources and real TradingView chart parity remain pending.

## Phase 5: offline real-feed acceptance scaffolding
- `crossMarketsOfflineAcceptanceV1.js` builds a *local* report from captured
  existing routes, with no HTTP, credentials, additional subscriptions, or file writes.
  ES/BTC/WTI/Brent must pass the existing futures debug contract; QQQ/NVDA/TLT/
  direct VIX require verified licensed 4h finality and session timestamps.
- Verified equity/ETF/index 4h ingestion **requires explicit endTime and
  completed=true** to handle half-day and partial-session final bars. Daily
  Engine 25 summaries are not 4h source candles. Direct I:VIX cannot be
  replaced by UVXY.
- Missing U.S. Treasury intraday yield history remains explicitly PENDING;
  FRED daily observations will not be disguised as 4h observations.
- Triple duplicate open timestamps fail closed even when a third record follows
  two conflicting observations.
- Current **51/51** deterministic V8 checks passed, including four local
  capture acceptance cases. **These are isolated synthetic validations, not
  a live replay, official Node CI or proof of predictor accuracy.**

No live connector has been attached to the offline assembler. Next acceptance
requires an authorized point-in-time capture from existing internal read-only
feeds, contract-roll and exchange-session checks, exact TradingView bar parity,
and independent review before any production configuration or deployment.

## Phase 6: Node CI and offline capture inspection
- Isolated GitHub Actions workflow `.github/workflows/engine25-cross-markets-isolated.yml`
  validates Node 22 syntax and runs the seven Cross Markets regression test files;
  a dedicated PR run has **passed**. The workflow only has `contents: read`.
  It has no credentials, deployments, or source modification.
- Existing `/api/v1/ohlc?symbol=QQQ&timeframe=4h` (similarly NVDA/TLT)
  returns timestamps in **seconds**, and supports direct requested 4-hour
  aggregates. There is no independent bar endTime, market session calendar
  or finality tag on that route. `packetFromExistingStockOhlc` requires
  independently verified, one-to-one candle open/end mappings before it
  recognizes a bar as comparable with TradingView RTH 4h.
- The standalone `crossMarketsOfflineReport.mjs` CLI consumes a locally
  captured JSON document, emits *derived statuses only*, reads no credentials,
  never contacts vendor/backend APIs, never saves raw licensed market data.
  It is a diagnostic only and is not mounted in the dashboard or scheduler.

  ```bash
  node services/core/scripts/crossMarketsOfflineReport.mjs \
    --input /private/existing-feed-capture.json \
    --as-of 1796932800000
  ```

  The input must contain the already-captured and verified `futures` /
  `equity` packet structures described by
  `crossMarketsOfflineAcceptanceV1.js`; missing sources remain
  UNAVAILABLE. A production read-only capture was **attempted** from
  this environment but its Render endpoint was not network-accessible.
  Therefore no actual 2026-12-10 ES/BTC/QQQ/NVDA validation claim is made.

- Triple duplicate open times remain rejected.
- Latest isolated JavaScript checks: **54/54**, with the three new equity
  calendar alignment tests included; complete Node CI results should be
  checked again after subsequent commits.

## Phase 7: strict TradingView 4h SMI parity harness and replay gap rejection
- Added `crossMarketsTradingViewParityV1.js`: an **offline** comparison of
  imported completed TradingView OHLC and SMI columns with the Engine 25
  mathematical formula. It requires matching timestamps, candle close times,
  high/low/close prices, and completed bars before comparing SMI values.
  A missing bar, different session boundary, chart 49-vs-50 K setting, or
  SMI value mismatch is visibly rejected rather than silently inner-joined.
  The match tolerance is explicit; the tool does not fetch TradingView data.
- Added `engine25CrossMarketsTradingViewParityV1.test.js` with positive parity,
  49-vs-50, mismatched SMI, absent bars, shortened-candle and forming-bar tests.
- Tightened research cohorts to reject duplicate overlapping-window identifiers
  and any historical ES outcome path with missing internal 4h candles.
  No path completion is inferred across missing data or closed sessions.
- GitHub Actions isolated Node CI (run `48625471867`, Dec 10 2026):
  **65 tests, 65 passed, 0 failed**.
- Authentic market-data/chart comparison remains pending; the result above
  demonstrates deterministic code behavior on controlled input only.

## Phase 8: futures contract-roll provenance and episode boundaries
- New pure `crossMarketsContractRollV1.js` audits contract-specific
  ES/BTC/CL/BZ histories using explicit outright contract names, raw
  unadjusted OHLC receipts, verified time units and completed bar closes.
- Detects overlapping contracts, duplicate/open-time overlaps, internal gaps,
  expired/forming data and unverified back-adjustments. **Never stitches**
  multiple contract histories into a synthetic continuous 4h SMI series.
  A single contract with internal missing bars also remains ineligible for
  seamless study unless eligible exchange breaks are independently validated.
- Research episodes reset at each distinct certified market window; two
  separate sessions are not forcibly collapsed merely because their event
  timestamps are close together.
- Added nine new isolated Node tests. CI run `48626478171`:
  **74 tests / 74 passed / 0 failures**.
- These checks do **not** validate real contract roll calendars or price
  adjustment methods; those still require actual source receipts and review.

Before live-readiness review, verify 4h session/calendars, real historical
contract-roll mapping, source as-of availability, and TradingView parity. No
merge, deploy, new market-data connections or trading-path changes.

## Phase 9: certified 4h expected-slot completeness (Dec 10)
- New `crossMarketsBarContinuityV1.js` verifies the *entire set of expected
  4h candle slots*, rather than merely the freshness of the last candle.
  Only independently verified exchange/source slots are accepted. A legitimate
  overnight/holiday/shortened close requires a certified interval; missing
  observed bars within a certified interval fail closed.
- New `crossMarketsCalendarPreviewV1.js` gates **every** instrument packet
  before it can reach the offline-only preview. It checks source identity
  (e.g. BTCZ6 cannot be relabeled NVDA), timeframe, verified calendar,
  exact expected bar open/end boundaries, unexpected bars and duplicates.
  Incomplete packets are excluded; no implicit gap-filling, no additional
  provider calls or production wiring.
- This solves a distinct risk from contract rolls: an absent interior candle
  previously could leave a numerically fresh SMI that used discontinuous
  history. Market closures and unobserved bars must never be conflated.
- Added 14 synthetic regression cases for expected slots, calendar identity,
  shortened sessions, stale/missing bars and preview fail-closed behavior.
- GitHub Node CI **run 48629395986 passed: 88 tests, 0 failures**.
  Test source is synthetic, not a real data receipt or a guarantee of trading
  performance. Unrelated Engine6E workflow remains outside this PR's scope.

Next acceptance is an externally verified, time-stamped exchange calendar
and independently captured licensed market bars to feed this audit. Until
then the default-off preview remains offline research only and no live ES
recovery reading or probability is certified.

## Phase 10: existing backend OHLC route bridge (owner requested, Dec 10)
- NEW `crossMarketsExistingRouteBridgeV1.js`: an explicit **read-only**
  bridge that calls the existing backend's OHLC routes, not Polygon/Massive
  directly. Futures ES/BTC/CL/BZ use
  `/api/v1/futures/ohlc?timeframe=4h&debug=1`. QQQ/NVDA/TLT use
  `/api/v1/ohlc?timeframe=4h`. No new websocket, provider account,
  scheduler or trading route is installed.
- Market-specific session status and separately verified full historical
  exchange slots are **required inputs**. The bridge matches source open
  timestamps to certified close times, then feeds qualified packets to the
  existing calendar-gated research preview. It refuses to infer "OPEN" from
  the local clock, or complete a bar by assuming a fixed close at +4h.
- Direct VIX 4h historical endpoint, and US10Y/US30Y intraday yield candles,
  remain explicitly unavailable; their status is exposed, not proxied.
- `engine25CrossMarketsExistingRouteBridgeV1.test.js` covers mocked real
  route response shapes, source errors, missing session/calendar data,
  disabled feature, zero calls when disabled, and GET-only access.
- **Node CI: 95 tests passed, 0 failed**, run `48635919074`.
- IMPORTANT: the bridge code is now connected **in the isolated development
  branch**, but has not been invoked against real production market-data
  endpoints and has no active scheduler/UI route. The environment did not
  reach the deployed Render OHLC endpoint; no live 4h SMI readings can be
  claimed yet. Production still runs main. Do not merge/deploy until reviewed
  and authorized by the owner.

## Phase 11: Real backend source receipt and provisional SMI, Dec 10, 2026
- The chat workspace could not resolve the Render backend, so a **one-time
  no-secret, read-only GitHub Actions source probe** reached the existing
  `frye-market-backend-1` chart endpoints. It logged metadata and latest
  reported close only, no licensed OHLC dumps, and did not deploy.
- CI source probe run `48638324150` verified 100 returned 4h-requested
  bars for ESZ6, BTCZ6, QQQ, NVDA and TLT. The CL and BZ futures routes
  returned HTTP 502. Second source probe run `48638547221` confirmed
  existing direct `I:VIX` 4h-requested endpoint also returns data.
- The latest probe excluded the potentially forming final bar and ran the
  **actual engine `calculateSMI` function on the preceding 99 real returned
  candles**. These values are PROVISIONAL because exchange-specific
  closure/alignment and TradingView bar parity are not independently
  certified. At 2026-12-10 20:19Z, provisional SMI (main/signal/direction):
  ES −61.668/−55.157/FALLING, CME BTC −24.888/−23.862/FALLING,
  QQQ −16.648/−0.357/FALLING, NVDA −60.965/−61.847/FALLING,
  direct VIX −40.808/−43.705/RISING, TLT +15.206/−0.627/RISING.
  No trading signal, forecast or numerical confidence implied.
- Existing-route bridge now supports **I:VIX** directly via the existing
  read-only stock/index OHLC route with the same external verified calendar
  requirement. No UVXY substitute.
- Node test workflow run `48638901588`: 95 tests / 95 passed / 0 failed.
- **No live production Cross Markets job is active.** The source probe ran
  only from GitHub CI; the branch is still unmerged, and the gated preview
  is not mounted in production. For live continuous signal publication,
  owner-approved rollout plus certified session/calendar data, source
  availability, and actual TradingView parity are still required.

## Phase 12: owner priorities 2 & 3 — real SMI readout and inverse VIX
- Added `crossMarketsVixConfirmationV1.js`, consumed by
  `crossMarketsAssessmentV1.js`: ES SMI falling + VIX SMI rising is
  **BEARISH_ES_PRESSURE_CONFIRMED_BY_VIX**; ES rising + VIX falling is
  **BULLISH_ES_MOMENTUM_SUPPORTED_BY_VIX**; same SMI direction is
  **ES_VIX_DIRECTIONAL_DIVERGENCE**. This is an inverse momentum
  observation, not a standalone order/permission/structure signal.
- Compare direction, **not SMI sign**: VIX SMI can be negative while
  rising. Timestamp skew, missing data, stale source, and provisional
  status are explicit gates.
- A real, read-only source probe now also reports ES/VIX inverse
  confirmation using the existing OHLC feeds. CI probe run
  `48642943373` at 2026-12-10 20:42Z emitted
  `status=PROVISIONAL,state=BEARISH_ES_PRESSURE_CONFIRMED_BY_VIX`.
  ES SMI −61.668 falling; VIX SMI −40.808 rising. Bitcoin,
  QQQ and NVDA SMI also falling. Neither source's historical
  4h candle calendar/TradingView parity is independently certified.
- CI run `48642979853`: **103/103 Node tests passed**; includes
  inverse-VIX bullish/bearish/divergence/unknown/as-of-skew cases,
  and an assessment integration regression.
- This is still an **on-demand GitHub diagnostic**, NOT an automatically
  scheduled live Engine25 production readout. Feature remains default
  OFF and the PR is not merged or deployed. Intraday US10Y/US30Y
  and oil futures CL/BZ 502s remain unresolved.

## Phase 13: FIRST ACTUAL HISTORICAL BACKTEST — HOLD/NOT LOCKED (Dec 10, 2026)
- New fixed-rule actual OHLC study `crossMarketsActualBarStudyV1.js` and
  one-time existing-route runner `crossMarketsActualBarStudy.mjs`.
  GitHub Actions `engine25-cross-markets-real-study.yml` executed at
  2026-12-10 21:50 UTC, successful run **48655810898**.
- Data received: 899 ESZ6 candles, 324 BTCZ6 candles and 899 each
  QQQ/NVDA/direct I:VIX, all **4-hour requested**. Latest forming bar
  excluded. No data or credentials were written to the repository.
- Exact same-opening-timestamp join in initial run 48655482324 gave
  **zero valid pairs** because equity and ES 4h bars use different start
  conventions. No accuracy claim based on that failed join.
- Corrected next run uses latest available completed leader bar
  (`open+4h <= ES bar close`) within an 8h data age window;
  this is conservative *assuming* source bars actually use 4h close
  timestamps, but not independently exchange-calendar-certified.
- **Primary outcome** is ES next **contiguous** 4h bar's direction,
  with fixed 50/5/5 SMI; chronological 70/30 train/holdout.
  812 eligible ES observations; last 244 are holdout. Holdout:
  - ES SMI alone: **133/244 = 54.5%**.
  - ES SMI + inverse VIX momentum agreement: **90/161 = 55.9%**.
  - ES SMI + inverse VIX disagreement: **27/47 = 57.4%**.
  - For the 208 holdout ES bars where VIX was available, baseline
    was **117/208 = 56.3%**; VIX agreement **did NOT improve** it.
  - Full five-market consensus ES+VIX+BTC+QQQ+NVDA:
    **30/56 = 53.6%**.
  - First eligible ES signal per UTC date (reduces overlapping
    repeated observations but is not independent-event proof):
    ES-only **19/41 = 46.3%**, ES+inverse-VIX
    **10/26 = 38.5%**, full five-market **3/13 = 23.1%**.
- Training ES-only 284/568=50.0%; VIX agreement 161/325=49.5%,
  full five-market 3/8=37.5%. These do not independently demonstrate
  the desired directional advantage.
- **Decision: DO NOT LOCK / ACTIVATE TRADING DECISIONS**. Real-data
  provisional backtest provides **no convincing evidence** of predictive
  improvement in the tested horizon. Keep SMI display as a research
  indicator only. Other horizons, event-level reversals, proper
  exchange/session parity, and true out-of-sample replication need
  separate predeclared validation before considering claims of accuracy.
- No fill/slippage model; chronological split is not embargoed around
  the boundary; 4h provider bars and roll/contract histories remain
  uncertified. Repeated adjacent 4h signals are correlated. Numbers are
  descriptive, not independent trade win rates or probabilities.

## Phase 14: Owner correction — hourly market LEAD, not ES alignment (Dec 10, 2026)
- Owner instruction: "first test needs to go off hour candles. we are testing what is causing es to go down not if they align".
- New isolated one-time real-feed research: `crossMarketsHourlyLeadStudyV1.js`,
  runner `crossMarketsHourlyLeadStudy.mjs`, workflow
  `engine25-real-hourly-lead-study.yml` run **48658731458**.
  Uses 1H OHLC, **NO SMI**. Studies preceding 0.30% adverse moves
  in QQQ/NVDA/BTC, rising VIX and rising TLT before a **next-hour ES
  decline of 0.30% or more**. Lag candidates 1/2/3 hours prior to
  the ES outcome; 70% early/30% holdout. Comparison is the **rate
  of ES selloffs in exactly the same hours where that particular
  leader has source coverage**, not ES/market same-direction agreement.
- Actual source received: ESZ6 1482 one-hour bars, BTCZ6 944,
  QQQ 1499, NVDA 1499, I:VIX 1499 and TLT 1499.
  Latest potentially forming bars excluded.
  Holdout: 425 contiguous ES target hours, 47 declines >=0.3%
  (11.1% raw ES outcome frequency); only some hours have eligible
  equity/VIX overlap.
- Holdout select **candidate** findings (lead move >=0.30%):
  - QQQ down, lag2h: 12/62=19.4% subsequent ES drop, vs 37/282=13.1%
    same-coverage baseline (normal non-triggered 25/220=11.4%).
  - NVDA down, lag3h: 22/102=21.6% vs 37/278=13.3%
    same-coverage baseline (non-triggered 15/176=8.5%).
  - VIX up, lag1h: 20/106=18.9% vs 35/241=14.5%
    same-coverage baseline (non-triggered 15/135=11.1%).
  - BTC down, lag1h: 22/144=15.3% vs 47/425=11.1%
    same-coverage baseline (non-triggered 25/281=8.9%).
  - TLT up lag2h: 4/10=40% vs 37/282=13.1%
    same-coverage baseline, **only 10 trigger hours** and not reliable.
- Training vs holdout is not uniformly stable across lags (e.g.
  BTC lag3 was 9/65=13.8% training vs 13/140=9.3% holdout, and
  BTC lag1 was 2/69=2.9% training vs 22/144=15.3% holdout).
- **Interpretation: exploratory timing associations ONLY**, not
  established market causes. Concurrent common information, Fed
  announcements, positioning, market hours and spillovers can generate
  these associations. Multiple comparisons across 5 markets x 3 lags
  invite selective winner bias; there is no out-of-sample holdout left
  once these candidates are inspected.
- 1-hour source candle finality, exact market sessions/holidays
  and ES/BTC roll provenance remain unverified; assumed bar close
  is open+1h. This is NOT a licensed execution backtest. No
  orders, production changes, monitoring activation, permission
  decisions, or locked trading rules.

## Phase 15: Real 1-hour ES selloff event investigation — matched controls (Dec 10, 2026)
- Owner objective: investigate what **precedes** ES selloffs, not market alignment
  or whether the next ES candle matches a same-direction indicator.
  Research uses NO SMI.
- Implemented `crossMarketsHourlyEventInvestigationV1.js`, wired into
  read-only `crossMarketsHourlyLeadStudy.mjs`. Successful read-only
  Actions runs **48681105319** (first event investigation) and
  **48681308389** (strictly matched controls).
- Threshold: ES one-hour close-to-close change <= -0.3%.
  Predeclared market warnings in six hours before ES selloff bar:
  BTC close-to-close <= -0.5%; QQQ <= -0.3%; NVDA <= -0.5%;
  direct I:VIX >= +1%; TLT >= +0.2%.
  Uses source 1h candle open plus one hour as **assumed** knownAt.
  It never uses a bar after the event opens to identify a prior warning.
- Real source: ESZ6 1463 1h bars, BTCZ6 947, each QQQ/NVDA/I:VIX/TLT 1499.
  Latest possibly forming bars excluded; no raw licensed series logged.
- **73 qualifying ES drop hours**, separated into **45 events** spaced
  >=6h. 23 of those began after a prior non-falling ES hour, 22 after
  a prior declining ES hour. 184 normal-control hours remained after
  excluding windows within 6h of all selloffs and spacing controls >=6h.
- Naive event-vs-unmatched-control warning percentages looked encouraging:
  BTC 20/36=55.6% vs 37/86=43%;
  QQQ 18/39=46.2% vs 47/121=38.8%;
  NVDA 25/39=64.1% vs 54/121=44.6%;
  VIX 23/38=60.5% vs 53/119=44.5%;
  TLT 16/39=41% vs 36/121=29.8%.
- **CRITICAL FAIRNESS CHECK:** Matched each unique selloff to a unique
  normal control from the **same UTC hour** and same preceding ES
  direction. This yielded **32 event/control pairs** overall, and
  fewer pairs with both sources observed. Matched warnings:
  BTC 8/17=47.1% vs 9/17=52.9%;
  QQQ 10/25=40% vs 11/25=44%;
  NVDA 13/25=52% vs 12/25=48%;
  VIX 13/26=50% vs 16/26=61.5%;
  TLT 8/25=32% vs 8/25=32%.
  **Earlier broad warning-rate differences did NOT survive this
  comparator. NO demonstrated cause or robust early-warning edge.**
- Actual largest incident examples:
  2026-11-05T14:00Z ES subsequent 1h -1.693%, prior ES -0.052%;
  within six hours BTC -0.896%, QQQ -0.402%, NVDA -0.859% each
  with first warning 1h before the event's opening.
  2026-11-20T15:00Z ES subsequent 1h -1.305%,
  prior ES +0.907%; preceding warnings QQQ -0.332% (3h),
  NVDA -1.012% (2h), direct VIX +4.064% (5h).
  **These are observations, not evidence that those market moves caused
  ES to fall.** Associated 2026-11-20 market reporting describes
  broad technology/AI risk repricing and systemic deleveraging (CME
  https://www.youtube.com/watch?v=o5J-eNVs6jw and Schwab
  https://www.schwab.com/learn/story/market-volatility).
  2026-11-05 Reuters reporting describes a broad tech/AI selloff
  and election-related risk repricing
  (https://www.investing.com/news/economy-news/trading-day-a-november-5-market-bonfire-5005919).
  Published daily commentary is not a timestamp-exact event catalyst.
- Model status: **NOT VALIDATED; DO NOT LOCK.** Source calendar/end
  convention remains unverified; same-clock matched controls do not
  match market regime or news; sample small (17–26 source-complete
  pairs). Need independent additional history, actual trade-session
  times, event-time news, liquidity/positioning, and seasonally/session
  matched controls before source attribution or prediction claims.
- No merge/deploy/alerts/score/order/permissions changed.

## Phase 16: Owner adds NVDA to market-direction confirmation
- Owner specifically requested NVDA in addition to **ES, NDX, QQQ, VIX, DJI, MDY, IWM**, with SPX optional. Bitcoin is **not** in the required breadth list.
- Updated `crossMarketsIndexBreadthDirectionV1.js`: all **eight visible core instruments** (including NVDA) must agree for unanimous directional output; VIX is inverse. **NDX + QQQ + NVDA remain one correlated Nasdaq/technology group**, not three independent votes. Optional SPX is still part of the same S&P complex as ES, not an extra group. **Six breadth groups** remain.
- Missing, stale or opposite-direction NVDA suppresses confirmation, not silently ignored.
- Actual one-time OHLC source probe **48686389942**: backend returned 119 requested 1h historical observations for NVDA as well as all existing sources, no new paid feed. On this probe, QQQ and NVDA were both DOWN, but ES had a session gap and NDX/VIX/DJI/MDY were stale, so the **overall status correctly remained UNAVAILABLE**. No fabricated market agreement.
- Isolated regression **48686375469**: **115/115 tests passed**. No server deployment, live notifications, or trade execution changes. Calendar / market-session parity and separate holdout predictive validation still required before activation.
