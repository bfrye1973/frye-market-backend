# Engine 29 Step 0 — dependency inventory (#792)

Pinned to backend `main` @ `1fddfb2` plus frontend `bfrye1973/frye-dashboard` `main` (Dec 11 2026).
**Reproduce:** `node services/core/qa/engine29Step0/inventoryDependencies.js --frontend <path-to-frye-dashboard>`. It is a read-only source scan; the tables below were reviewed by hand on top of it.

## How Engine 29 runs
| What | Where | Cadence |
|---|---|---|
| Build | Render cron **"Engine29 Live Refresh"** (`crn-daukeu97lnhs738thsag`) runs `curl POST /api/v1/engine29/update` with `X-ENGINE-CRON-TOKEN` | every **3 min**; the route skips outside the ES Globex session unless `force=1` |
| Other builders of the same file | `POST /engine29/dashboard-refresh` (from the browser, with a 60 s cooldown) · `jobs/updateEngine29Then25.js` (startup bootstrap in `server.js` when the canonical files are missing) | ad hoc. **No shared lock between them** (fix in Step 1b). |
| Outputs | `services/core/data/engine29-cross-market-stress.json` (≈1.1 MB pretty / 650 KB compact), a durable copy in `/var/data/replay/engine-runtime-state/`, the append-only receipt `/var/data/replay/engine29/YYYY-MM-DD/*.json` (`downstreamContext.v1`), the trap campaign `services/core/data/engine29-trap-campaign.json` (**ephemeral**), the squeeze campaign `/var/data/replay/engine29-squeeze-v2-campaign.json` | per build |
| Public API | `GET /api/v1/engine29/cross-market-stress` (full, **no auth**, includes 1,490 raw ES 10m bars) · `GET …/summary` · `POST …/update` (token) · `POST …/dashboard-refresh` (open) · `GET …/receipt-verify` (header auth) | |

## Consumers (who reads what)
| # | Consumer | How it reads | Fields read | Affected by |
|---|---|---|---|---|
| 1 | **Engine 4 v2 shadow** `logic/engine4/v2/buildEngine4V2Shadow.js` + `readEngine29ForEngine4.js` (via `jobs/buildStrategySnapshot.js`) | `downstreamContext.v1` selected by `selectEngine29ReplayContext` (no lookahead); legacy path via `engine25Context.intradayMacro.engine29Parity.engine29` | `lanes.parentMove`, `lanes.thirtyMinute.state`, `lanes.liveTenMinute` (direction, momentum), `lanes.squeeze`; legacy: `fastTacticalState`, `dataDegraded`, `timestamp` | 1c (health), 2 (live-10m v2 is additive), lane 5 |
| 2 | **Engine 25 market health** `logic/engine25MarketHealth.js`, `logic/engine25/engine29/build{Breadth,Energy,Rates}Authority.js`, `logic/engine25/buildMacroPressure.js`, `jobs/updateEngine25MarketHealth.js` | reads the Engine 29 file | `groups.{breadth, credit, headlineIndex, leadership, volatility, ratesDuration, energyInflation}`, `symbols`, `symbols.VIX`, `dataQuality.degradedGroups` | **Step 3: must stay byte-identical** |
| 3 | **Engine 25 ↔ 29 parity** `logic/engine25Engine29Parity.js` → `engine25Context.intradayMacro.engine29Parity` (embedded in every ES Replay snapshot) | file | `groups.*.{structural, tactical, fastTactical}.state`, `directionalState`, `overallState`, `tacticalState`, `fastTacticalState`, `dataDegraded`, `degradedGroups` | Step 3; 1c (`engine29Quality` is always "DEGRADED" today) |
| 4 | **Engine 25 orchestration** `jobs/updateEngine29Then25.js` + `logic/engine25/engine29/validateEngine29Canonical.js` | runs the Engine 29 job, validates, then runs Engine 25 | version, timestamp, overallState, age | Step 3 (the circle E29 ↔ E25 ends) |
| 5 | **Engine 27 v2** `logic/engine27/v2/buildUnifiedMarketContextV1.js` (→ `buildMicroIntelligenceV1`) | file, via the strategy snapshot | `overallState`, `tacticalState`, `fastTacticalState`, `moveCharacter.underlyingPressure.state`, `marketCharacter.liquidity.state`, `marketCharacter.trap.state`, `timestamp`, **`dataDegraded` (makes `fresh` false at all times)** | 1c |
| 6 | **Engine 6 advisory** `logic/engine6/6b-market-intelligence/buildEngine6AdvisoryContext.js`; 6E funnel `6e-funnel/buildNoTradeFunnel.js` | file (read-only advisory, no veto) | `tacticalState`, `fastTacticalState`, `marketCharacter`, `squeezeV2Observation`, `dataDegraded`, `timestamp` | 1c, 2 |
| 7 | **Redline market brief** `logic/engine25/buildRedlineMarketBrief.js` | via Engine 25 context | `overallState`, `moveCharacter.{moveCharacter, direction, confidence, underlyingPressure.state}`, `display.underTheHood.pressure.state`, `dataDegraded` (always adds the "treat cautiously" sentence) | 1c, 2 |
| 8 | **Trader View** `logic/traderView/buildTraderView.js` | via the strategy snapshot | `live.state`, `parentDirection`, `squeeze`, `trend`, `receipt` | 2 |
| 9 | **ES Replay archive** `jobs/archiveEsReplaySnapshot.js` | `selectEngine29ReplayContext` | the whole `downstreamContext.v1` | contract frozen (golden) |
| 10 | **Squeeze alert** `jobs/alertEngine29Squeeze.js` (called by the update routes) | in-process | `marketCharacter.squeezeCampaign` | — |
| 11 | **Engine 25 full dashboard route** `routes/engine25FullDashboard.js` | file | passthrough | Step 3 |
| 12 | **Durable runtime state** `logic/durableEngineRuntimeState.js` | file copy | whole file | 1b |
| F1 | **Frontend `Engine29FullDashboard.jsx`** (1,492 lines, route `/engine29-full`, also embedded in `Engine25MarketXrayPreview`) | `GET /cross-market-stress` (full) **every 15 s** + `/summary` | `marketCharacter.{biggerPicture.*, liquidity, move, trap}`, `moveCharacter.*`, `display.*`, `groups`, `symbols`, `trapDetection`, `liveMonitor`, `structuralParticipation`, `esPriceAction`, `overallState`, `structuralState`, `tactical`, `dataQuality.esResolvedSymbol`, `missingConfirmations`. **Doesn't read the raw bars.** | 1a (compact payload), 5–6 (UI preview) |
| F2 | **Frontend `RowEngine29.jsx`** (main dashboard row) | `/summary` every 60 s | `display`, `structuralState`, `tacticalState`, `fastTacticalState`, `moveCharacter` | 3, 6 |
| F3 | **Frontend `Engine29CrossMarketStressPanel.jsx`** (chart overlay) | full GET | `display`, `esPriceAction`, `marketCharacter.biggerPicture`, `overallState`, `structuralState` | 3 (1W read), 6 |
| F4 | Frontend `TraderViewPage.jsx` | backend trader view | `engine29` block (generic rows) | 2 |

**Not consumers:** Engine 3 (including the Market Reader), Engine 22, Engine 26, Engine 8 and Engine 10 don't read Engine 29.

**CI:** 10 existing `engine29-*` workflows only trigger on old branch names or by hand. **New:** `engine29-v1-baseline.yml` runs on every PR that touches Engine 29 or its direct consumers.

## What this means for the plan
- **Step 1a (drop raw bars):** no frontend or backend consumer reads `moveCharacter.esLiveMonitor.bars` from the output. Trap and squeeze read the bars in-process before output. Safe, but the API is versioned so it isn't a silent change.
- **Step 3 (move the weekly groups):** Engine 25 is the biggest dependency. Its market-health components embed Engine 29 group objects (`marketHealth.components.*.inputs.engine29*Group`), and those flow into every ES Replay snapshot (≈13 MB each). The move must keep those objects identical.
- **Step 1c (health):** consumers 3, 5 and 7 react to the global `dataDegraded`, which is true on every build. Engine 4 (consumer 1) already uses per-lane health.
