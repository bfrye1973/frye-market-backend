# Engine 29 — card-by-card code audit (Assignment 1, issue #818)

Author: Engine 29 developer (Claude). Manager: Claude (Engine 29 Manager). Date: Dec 12 2026.
Pinned to backend `main` @ `origin/main` (Dec 12) and frontend `bfrye1973/Frye-Dashboard` `main` (`src/pages/engine29/`).
**Audit only — no code changes.** Plan of record: `docs/engines/ENGINE29.md` → "Card rebuild game plan" (LOCKED Dec 12) and Case #1 (Dec 10).

All paths below are under `services/core/` unless they start with `src/` (frontend).

## Summary (plain language)
| New card | Today's cards | Verdict |
|---|---|---|
| **ES Active Move** | ES Parent Move, 30m Fast Shift, Move Authority details | The 30m Parent rule is sound (keep it, Step 5). It has no **start price** and its "best price" is a best **close**. 30m Fast Shift and Move Authority are mixed layers (ETF pressure, legacy squeeze, broad confirmation), not price. Keep the Parent; drop the rest from the new card. |
| **1H Bigger Picture** | 1H Current Pressure | **Replace.** It is stress-only (one-sided), built from 8 ETF/FRED groups plus 30m pressure and the 30m Parent, and reads the **forming** 1h bar. This is why it said RISK OFF at the Dec 11 low and RECOVERING at the high. |
| 1W Bigger Picture | 1W Bigger Picture | Moves to the Engine 25 rebuild. Dependencies listed below. |
| **Live 10m Read** | 10m Live Condition + 8 tiles + "Why this state?" | **Keep v2** (`v2/buildLiveTenMinuteV2.js`, finished 10m bars). Retire the legacy monitor's labels, tiles and 257 lines of reason text. |
| **Squeeze** | Squeeze v2 + legacy squeeze | **Keep the scoring ideas and the campaign pattern; replace the clock and the failure rule.** Squeeze v2 runs on 10m bars (including the forming bar) and on Engine 25's 10–21 min update clock; it fails only after an opposite strong 10m bar or 20 min of lost evidence. That is why Dec 10 said "failed" at 8:04, 66 pts off the top. |
| **Levels & Traps** | Liquidity + Trap Detection | **Replace the levels and the trap rule; keep the plumbing.** Levels today are owner zones + 4H/2H/1H swings; a trap needs a 30m accepted close then a loss, plus 30m/1H momentum repair, a high-quality location, Engine 25 participation and cross-market confirmation. On Dec 10 it never said "buyers trapped". |

---

## Card 1 — ES Active Move (from ES Parent Move, 30m Fast Shift, Move Authority details)

### 1. What it should tell the owner
Is ES in an active move UP or DOWN, or NONE; where the move started, the best price so far, and how many points.

### 2. What the code does
**ES Parent Move** (the rule to keep):
- `logic/engine29/tacticalCharacter/tacticalCharacterUtils.js` `deriveAdaptiveDirectionalMove`: **completed 30m bars only** (`completedBars`). A move qualifies when the last 4 × 30m bars (`barsBack: 4`, anchor close → latest close) move at least `max(0.03%, median + MAD of the same 4-bar window over the last 40 windows)`, with ≥ 75% of bars aligned and path efficiency ≥ 0.55 (`moveCharacterConstants.js` lines 84–88).
- `tacticalCharacter/resolveDirectionalMoveParent.js` `resolveDirectionalMoveParent`: lifecycle. Establish / continue / reverse on a qualified 30m move; otherwise persist through a pause until the retracement from the **best close** reaches `max(current threshold, activation threshold)` → `PARENT_INVALIDATED_BY_COMPLETED_30M_RETRACEMENT`. Stale 30m data fails closed. Step 5 (Dec 12): no faster end rule ended moves at a better price → keep (owner D3 pending).
- Prior state: `jobs/updateEngine29CrossMarketStress.js` `readPriorMoveParent` reads the Parent back from the **published output file** (`marketCharacter.move.parent` or `moveCharacter.directionalMoveParent`).
- Data: `tacticalCharacter/buildEsFuturesAnchor.js` → `providers/futuresOhlcProvider.js` `fetchFuturesBars` (ES 1d, 1h, 30m, 10m, 4h; 5 calls per build).

**30m Fast Shift**: `aggregate/resolveFastTacticalShift.js`. Not price: it combines the Parent state with `detectUnderlyingPressure` (30m ETF blocks SPY/QQQ, IWM/MDY/RSP, SMH/SOX/XLK, HYG/JNK/LQD, XLF/KRE) and broad confirmation. States SELLING/BUYING_PRESSURE_INCREASING, RECOVERY_ATTEMPT, STABILIZING, NEUTRAL.

**Move Authority card** (frontend `MoveCharacterCard`) shows Parent, Parent source, move character (`buildTacticalCharacter.js` `buildMoveCharacterLayer`), Squeeze v2 campaign, **legacy squeeze character** (`detectSqueezeCharacter.js`, 30m), broad confirmation, live condition, 30m fast pressure, underlying pressure.

### 3. Band-aids
- **No start price.** The Parent stores `activationReturnPct`, `establishedBarTime`, `extremeClose`, but not the price the move started from (the 4-bar window's anchor close). The card cannot show "start / best / points" today without re-deriving it.
- **Best price is a close** (`extremeClose`), not the best high/low. Fine for the rule; the owner may expect the wick (question Q2).
- Parent state lives in the **published output** (`readPriorMoveParent`), so the lane's memory depends on the whole output file being written and readable. A separate small state record (like the squeeze campaign store) is cleaner.
- The Parent is mirrored in 3+ places (`marketCharacter.move.parent`, `moveCharacter.directionalMoveParent`, `display.thirtyMinute`, `downstreamContext.v1.lanes.parentMove`); the frontend view model (`engine29MoveV2ViewModel.js`) tries 4 fallbacks per field.
- Fast Shift is asymmetric: a DOWN Parent with positive pressure = RECOVERY_ATTEMPT, but an UP Parent with negative pressure = STABILIZING (no pullback mirror).
- Fast Shift and Move Authority mix 30m ETF pressure (incl. Credit / Financials), legacy squeeze and broad confirmation into a "move" card: mixed jobs.
- Frontend: "30m Fast Shift" and "ES Parent MOVE" tiles both use `display.thirtyMinute.summary` as their subtitle (duplicated text); `EsMoveCard` repeats the Parent a third time.

### 4. Correct for its job?
The Parent **direction and lifecycle are correct for the job** (finished 30m, no lookahead, fails closed; Step 5 replay Nov 19 – Dec 11 supports it). It is missing the start price and point count. Fast Shift and Move Authority do not answer "what is ES doing".

### 5. Keep / replace
- **Keep:** `deriveAdaptiveDirectionalMove`, `resolveDirectionalMoveParent` unchanged (golden-protected).
- **New:** a pure projection `buildEsActiveMoveCard({ parent, bars30m })` → `{ state: UP|DOWN|NONE, startPrice, startBarTime, bestPrice, bestBarTime, points, lastFinished30mTime, stale }`. Start price = the close of the anchor bar of the establishing window (bar at `establishedBarTime − 4 × 30m`), read from the finished 30m bars; no new rule.
- **Drop from the new card:** Fast Shift, move character, legacy squeeze, broad confirmation, underlying pressure. (They stay in v1 output for Engines 4/6/27 until Step 6.)

---

## Card 2 — 1H Bigger Picture (from 1H Current Pressure)

### 1. What it should tell the owner
On finished 1h candles: are buyers or sellers in control of the bigger intraday picture, two-sided.

### 2. What the code does
- `aggregate/resolveTacticalState.js` `resolveEngine29TacticalState` → `tacticalState` (states NORMAL / CAUTION / RISK_OFF_ACTIVE / STRESS_ACCELERATING / RECOVERING).
- Inputs: the `tactical` (1H) state of **8 cross-market groups** (`groups/*`: headline index, breadth, leadership, credit, rates, energy, volatility, financial conditions), the **30m** underlying pressure, the ES 1h structure state, and the 30m Parent + broad confirmation (for RECOVERING).
- Group 1H states come from `structure/classifySymbolStructure.js` per symbol: stress direction only (LOWER / HIGHER / CONTEXTUAL), break of the recent support/resistance, EMA stress, swing trend. Uses `bars.at(-1)` — **the forming 1h bar** — for `close`, and has an explicit `INTRAPERIOD_BREAK` stage (forming-bar break = BREAKING).
- Data: Polygon ETF/index 1h bars (`data/buildMarketDataBundle.js`), FRED daily (rates/financial conditions; `ratesDuration` is skipped when degraded).
- Frontend: `StateCard label="1H Current Pressure"` ← `moveView.oneHour.state` ← `display.oneHour.state` / `tacticalState`.

### 3. Band-aids
- **One-sided:** it only measures stress (risk-off). "Buyers in control" does not exist; RECOVERING is a stress-ending label.
- **Forming bar:** the 1h state can change inside the hour (`INTRAPERIOD_BREAK`).
- **Mixed timeframes:** a "1H" card that depends on 30m underlying pressure and the 30m Parent.
- **Mixed jobs:** depends on credit, rates, energy, FRED financial conditions (weekly/daily data); the rates group is special-cased (`stateOf` returns null when degraded).
- Freshness budget for 1H was 36 h (moved to session-aware shadow in Step 1c; v1 still reads the old one).

### 4. Correct for its job?
**No.** Dec 11 (research doc `docs/engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md`): the 1H card said STRESS / RISK OFF at the day's low and RECOVERING at the high — it lagged the turn by about an hour and pointed the wrong way at both turns.

### 5. Keep / replace
- **Replace** with a new ES-price card on **finished 1h ES bars** (already fetched by `buildEsFuturesAnchor`, 1h): two-sided buyers / sellers. Candidate reusable pieces: `structure/detectSwingStructure.js` (swing highs/lows), the completion helper.
- **Do not reuse** `resolveEngine29TacticalState` or the groups (they move with the 1W module in the Engine 25 rebuild).
- The exact two-sided rule is a **trading rule → owner/manager must define it before build** (Q8). Options to put to the owner: (a) last finished 1h close vs the prior finished 1h range (above high = buyers, below low = sellers, inside = balanced); (b) 1h swing structure (higher high + higher low = buyers, mirror = sellers); (c) both, with the Engine 25 1h cards v2 breadth shown as evidence beside it (read-only, not voted).

---

## 1W Bigger Picture → Engine 25 rebuild (dependencies only)
Card: frontend `BiggerPictureCard` ← `marketCharacter.biggerPicture.*`, `display`, `structuralState`, `overallState`. Depends on:
- `aggregate/resolveStructuralState.js` (`structural.state`, `overallState`), `aggregate/resolveBiggerPictureCharacter.js`, `aggregate/overallStateConstants.js`
- `participation/buildStructuralParticipationContext.js` ← `participation/readEngine25Participation.js` (Engine 25 read)
- `structure/*` (EMA, swings, S/R, `aggregateDailyToWeekly.js`, `classifySymbolStructure.js`, `buildSymbolStructure.js`) and the 8 `groups/*` with `groupUtils.js`
- `data/buildMarketDataBundle.js` (weekly/daily ETF + `data/providers/fredMarketData.js`), `ratesDurationDiagnostic.js`
- `structure/buildEsPriceActionContext.js` (ES daily/weekly; owner decision whether it stays in Engine 29)
- Consumers that must stay byte-identical: Engine 25 market health (`groups.*`, `symbols.VIX`), Engine 25↔29 parity, Engine 27, Redline brief, frontend `RowEngine29.jsx` and `Engine29CrossMarketStressPanel.jsx` (see `STEP0_DEPENDENCY_INVENTORY.md`).

---

## Card 3 — Live 10m Read (from 10m Live Condition + 8 tiles + "Why this state?")

### 1. What it should tell the owner
What ES did over the last finished 10–20 minutes: impulse, holding, pullback/bounce, stall/consolidation, or no material move — and how that sits against the Active Move.

### 2. What the code does
- **v1 (live card):** `tacticalCharacter/buildSqueezeTransitionMonitor.js` (1,306 lines) → `liveMonitor`. ES 10m/20m return from `esAnchor.liveMonitor.bars` **including the forming bar** (R1), ±0.015% direction rule (~1 ES pt), materiality 0.03% / 0.05%, a 171-line `resolveState` ladder (labels like SQUEEZE_WEAKENING, COUNTERTREND_*_FADING), `participationFor` from headline + breadth ETFs, and `buildReasons` / `displayFor` (257 lines of text → "Why this state?").
- **8 tiles** (frontend `LiveMonitorCard` ← `liveMonitor.metrics`): Headline 10m/20m (SPY/QQQ), "Breadth" 10m/20m (IWM/MDY/RSP **ETF prices**, not breadth), Leadership 10m, Credit 10m, Financials 10m, VIX 10m — % moves, often on a forming candle.
- **v2 (shadow, Step 2):** `v2/buildLiveTenMinuteV2.js` `buildEngine29LiveTenMinuteV2`: `completedTenMinuteBars` (open + 10 min ≤ now), materiality 0.03% / 0.05% (same as v1), stateless anti-flip working direction over 12 finished bars (`deriveWorkingDirection`), consolidation from v1 `detectConsolidation`, states UNAVAILABLE / NO_MATERIAL_MOVE / UP|DOWN_IMPULSE / UP|DOWN_HOLDING / PULLBACK_IN_UP / BOUNCE_IN_DOWN / CONSOLIDATING, and the relation to the Parent. Published at `marketCharacter.vnext.liveTenMinute`; frontend `LiveV2ShadowCard.jsx` + `engine29V2ShadowViewModel.js`.

### 3. Band-aids
- v1: forming bar (R1); labels on immaterial moves (Dec 11 receipt scan: 64% of samples were `ES_10M_MOVE_NOT_MATERIAL` yet labelled SQUEEZE_WEAKENING etc.); 1.84 flips/h; text generation inside engine logic; "Breadth" mislabel; `legacyContextFromParent`.
- v2: imports `detectConsolidation` from the 1,306-line legacy file (coupling to a file that is to be retired); no explicit STALL state (CONSOLIDATING covers it — confirm wording with the owner).

### 4. Correct for its job?
- v1 tiles: **no** — Dec 11 they moved with ES at the same moment (Headline 0.94, VIX −0.89) but did not predict the next 10 min (all ≈ 0).
- v2: **yes for the job**, on ~10 days of ES 10m bars 1.14 flips/h vs 1.84 (Step 2). Accuracy not yet scored (live v1-vs-v2 watch from Dec 14).

### 5. Keep / replace
- **Keep** `buildLiveTenMinuteV2` as the card. **Move** `detectConsolidation` (and its small helpers) into `v2/` as its own module; the legacy file re-exports it so the v1 golden stays byte-identical.
- **Drop** the 8 tiles, "Why this state?" text, Credit and Financials from the new card (they stay in v1 output until Step 6).
- One shared finished-bar helper for all cards (R3).

---

## Card 4 — Squeeze (from Squeeze v2 + legacy squeeze)

### 1. What it should tell the owner
A squeeze on **finished 5m** candles: WATCH → ACTIVE → AT RISK → FAILED. AT RISK = fast move into an Engine 22 Submicro level with few stocks joining. FAILED = a 5m close back past the squeeze's last higher low (mirror for down).

### 2. What the code does
- **Observation** `tacticalCharacter/buildSqueezeV2Observation.js`: ES 10m and 20m return from `esAnchor.liveMonitor.bars` via `currentReturn(bars, 1|2)` — **includes the forming 10m bar** (R1, still open). Abnormality vs the same window over the last 40 windows (`squeezeV2Scoring.js`). Internals: HTTP GET to its own backend `/live/intraday` (Engine 25 sector cards: 11 sectors, advancing/declining counts and volume, NH/NL); stale if > 15 min. Gates: WATCH = 10m quality ≥ 45, divergence ≥ 45, pressure ≥ 25; ACTIVE = ES score ≥ 50, divergence ≥ 55, pressure ≥ 40 (owner-locked). `observationId = Engine 25 sourceTimestamp`.
- **Campaign** `tacticalCharacter/buildSqueezeV2Campaign.js` (+ `squeezeV2CampaignStore.js`, durable `/var/data/replay`): NONE → WATCH → FORMING → ACTIVE → ACCELERATING → HOLDING → WEAKENING → FAILED / TRANSITIONED_TO_BROAD_MOVE. FAILED only when an **opposite-direction** observation has 10m quality ≥ 45 or ES score ≥ 50, or after **2 consecutive evidence-loss observations** (~20 min). BROAD when participation ≥ 70.
- Built in the **job** (`jobs/updateEngine29CrossMarketStress.js`), not as an isolated lane; `v2/buildLiveTenMinuteV2.js` `buildEngine29SqueezeVerdictV2` wraps it as `marketCharacter.vnext.squeezeVerdict` (legacy as a diagnostic).
- **Legacy squeeze:** `tacticalCharacter/detectSqueezeCharacter.js` (30m ES move vs the 1H group states) → `moveCharacter.character.squeeze`, shown on the Move Authority card.
- Frontend: `LiveMonitorCard` and `MoveCharacterCard` ← `marketCharacter.squeezeCampaign` (via `moveView.squeezeCampaign`); `LiveV2ShadowCard` ← `vnext.squeezeVerdict`. Alert: `jobs/alertEngine29Squeeze.js`.

### 3. Band-aids
- Forming 10m bar in the observation (R1).
- **Clock is Engine 25's**, not ES's: the campaign advances only when Engine 25 publishes (10–21 min, `observationId` dedupe). A squeeze is seen at best one Engine 25 update late.
- **No price-structure failure.** FAILED needs an opposite abnormal 10m bar or 20 min of lost evidence; there is no "close back below the last higher low".
- No level awareness (nothing about running into a level).
- Two squeeze readings on screen (v2 campaign + legacy 30m character) on two cards.
- Campaign built outside `runOptionalLane` in the job (a throw there is not isolated like the lanes).
- Self-HTTP call to `/live/intraday` inside the build.

### 4. Correct for its job?
**No for the new job.** Case #1 (Dec 10): squeeze +94 to 7,273.75 at 7:30–7:40, buyers trapped ~7:45, −36 pt candle at 8:00; Engine 29 said "squeeze failed" only at **8:04, 66 pts off the top**. Only ~34% of stocks joined — that participation evidence existed but was not used to warn.

### 5. Keep / replace
- **Keep:** the campaign pattern (durable store, `observationIdentity` duplicate guard, explicit states), the abnormality idea (current window vs same-window history, `squeezeV2Scoring.js` helpers), and the Engine 25 breadth read (`normalizeEngine25` → directional breadth %) as the "stocks joining" evidence for AT RISK.
- **Replace:** the 10m/Engine-25 clock with **finished 5m ES bars**; FAILED = a finished 5m close back past the squeeze's **last higher low** (UP) / **last lower high** (DOWN); AT RISK = fast move into a Submicro level + low participation. Remove the legacy squeeze from the new card.
- The Squeeze v2 thresholds are owner-locked **for 10m**. Using them on 5m, and the numbers for "fast", "into a level" and "few stocks", are owner decisions (Q4–Q6). Build with named constants and a fixture; do not guess.

---

## Card 5 — Levels & Traps (from Liquidity + Trap Detection)

### 1. What it should tell the owner
At Engine 22 Submicro levels only: price pokes past a level by any amount and a **finished 5m candle closes back inside** → **SELLERS TRAPPED** (poke below, close back above) / **BUYERS TRAPPED** (poke above, close back below), immediately.

### 2. What the code does
- **Levels** `trapDetection/buildMacroLiquidityMap.js` (471 lines): owner zones via `readInstitutionalLiquidity.js` → `engine26/readManualImbalanceZones.js`, plus confirmed 4H / 2H / 1H swing highs/lows, prior session / overnight highs-lows, 30m swings, with confluence and location quality.
- **Auction** `trapDetection/detectTrapAuctionEvent.js` (699 lines): completed 10m (by time), completed 30m and 1h; first-touch approach lock (`rangeApproach`, prior-approach carry from the output file); sweep threshold `max(0.03%, median 30m range × fraction)` ≈ 2–4 pts at 7,200; states TESTING / SWEPT / REJECTED / FAILED_ACCEPTANCE / ACCEPTING. **A trap needs a completed 30m accepted close beyond the level followed by a completed loss** (`priorAcceptedThenLost`) — a single poke-and-reject is labelled REJECTION, never a trap (P0-C).
- **Trap state** `trapDetection/resolveTrapState.js`: TRAP_WATCH → TRAP_FORMING (needs 30m failed acceptance + 30m/1H momentum repair, `buildTrapMomentumRepair.js`) → TRAP_CONFIRMED (needs high-quality location + Engine 25 primary participation `readEngine25TrapParticipation.js` + cross-market secondary `buildTrapCrossMarketConfirmation.js`). Campaign `buildTrapCampaign.js` + `trapCampaignStore.js`; freshness `buildTrapLaneFreshness.js`. `eligibleForEngine4:false`.
- Overlapping older detectors: `tacticalCharacter/detectLiquiditySweep.js`, `detectFailedMove.js`.
- Frontend: `LiquidityCard` ← `marketCharacter.liquidity` (state, level, auction, sweep, reclaim); `TrapCard` ← `marketCharacter.trap` + `trapDetection.{auctionEvent, momentumRepair, participation}`; also `KeyTakeawaysCard`, `MissingConfirmationCard`, `Engine25ParticipationCard`.

### 3. Band-aids
- **Slow levels** (1H–4H swings, institutional zones) for a fast-level job.
- **Slow confirmation stack:** 30m acceptance + 30m/1H momentum + location + Engine 25 + cross-market. Each was a correct repair for its own problem (#366/#367), but together they make "trapped" almost unreachable intraday.
- Sweep needs ~2–4 pts (Case #1: the buyers' trap poked only 0.5 pt).
- Approach state read back from the published output file (`readPriorTrapApproach`).
- Two sweep/failed-move detectors (`detectLiquiditySweep`, `detectFailedMove`) beside the trap lane.
- Frontend falls back between `marketCharacter.trap` and `trapDetection.trap`.

### 4. Correct for its job?
**No for the new job.** Case #1: sellers trapped readable at 7:25 (7:20 5m close back above the swept ~7,186 low); Engine 29 said it at 7:34. Buyers trapped at ~7:45 (0.5 pt poke over 7,273.25, close back below); Engine 29 looked at the wrong side ("swept low") 7:44–7:50, said "testing high" at 7:55, and **never** said buyers trapped.

### 5. Keep / replace
- **Keep:** completed-bar filtering by bar time, the first-touch idea (one event per level per poke, counted once), campaign store + migration pattern, lane freshness, `eligibleForEngine4:false`, the old lane itself (stays live until Step 6).
- **Replace for the new card:** levels = Engine 22 Submicro levels only (below); trap rule = poke by any amount + finished 5m close back inside, immediately, no 30m/1H/participation gates. Participation can be **shown** beside the trap as evidence, never as a gate.
- **Note for the manager:** the new rule deliberately differs from repair P0-C (REJECTION ≠ TRAP). This is the owner's locked plan for the new card; the old lane and its P0 tests stay unchanged.

---

## How to read Engine 22 Submicro levels (read-only, point in time)
- **Function:** `logic/engine3/v7/sourceEngine22.js` `readEngine22SubmicroCard({ engine22WaveStrategy, now, bars10m, r6: true })` (contract `engine3.v7.submicroCard.v1`). It is the **one shared reader** already used by Engine 3 and Engine 4 (`engine3/v7/context.js`, `engine4/v8/context.js`). Pure, never throws, no lookahead: a card, touch or wave end published after `now` is not seen (`publishFromUtc` / `publishedAtUtc`, `SUBMICRO_CARD_FROM_THE_FUTURE`).
- **Source object:** `strategies["intraday_scalp@10m"].engine22WaveStrategy` inside `services/core/data/strategy-snapshot-es.json`, written by `jobs/buildStrategySnapshot.js` (run by `run-all-engines`, Render cron every 3 min). Card path: `…currentWavelength.ownerNov29LowerDegree.submicro`. Engine 29 would read this file read-only (0 data calls).
- **Update timing:** the snapshot refreshes every ~3 min; the levels themselves change only when the owner moves anchors (Engine 22 actions) or a level is touched.
- **Shape (what Engine 29 needs):** `{ read, reasonIfNot, source, readFrom?, wave, direction, status, corrective, complete, origin, levels: [{ key, ratio, price, cardStatus, touched, touchedAt, verified, levelType }], nextLevel, invalidation: { price, when, timeframe: "10m", label }, earlyWarning, publishedAt }`. Use `levels[].price` (+ `invalidation.price`, `earlyWarning.price` if the owner says they count — Q1).
- **Cautions:**
  - Since Dec 8 the Submicro card is **superseded** and the reader **redirects to the Subminute card** (`readerRedirect: "subminute"`, `readFrom: "subminute"`). So "Submicro levels" today = Subminute A-B-C levels. Owner to confirm (Q1).
  - **Contract roll Sun Dec 13 (ESZ6 → ESH7):** card levels are in the anchor contract; the reader carries `contractRoll` status. Engine 29 must compare levels to bars of the same contract and fail closed when the roll is not translated.
  - The card carries `expectedSide: LONG|SHORT` for Engine 3; Engine 29 must not copy it (evidence-only rule).
  - Case #1's two traps were at the **pre-market low (~7,186)** and the **1H high (7,273.25)**. Those are not necessarily Engine 22 Submicro levels. A Case #1 replay on Submicro-only levels may not show either trap (Q1).

## How to get finished ES 5m candles live (no new paid data)
- **Live:** `providers/futuresOhlcProvider.js` `fetchFuturesBars({ symbol: "ES", timeframe: "5m", limit })` — 5m is already in `FUTURES_TF_MAP` (`"5m": "5min"`), same Polygon futures source and contract resolution as the 10m/30m/1h bars Engine 29 already fetches in `buildEsFuturesAnchor.js`. Bar `time` = bar **open** time (UTC ms); finished = `time + 5 min ≤ now` (use the shared helper; consider a small settle margin).
- **Cost:** +1 call per Engine 29 build → about 20 per hour, ~460 per Globex day. Existing plan, no new provider. (Alternative: rebuild 5m from 1m like Engine 3 `runEngine3Next.js` `build5m` — same call count.)
- **Archive (replay, not live):** `logic/barArchive/esBarArchive.js` keeps completed 1m / 5m / 10m bars at `/var/data/replay/bars/ES/5m/<date>.json`, written once a day (`jobs/archiveEsBars.js`, 14:05–14:55 AZ, off unless `ES_BAR_ARCHIVE_ENABLED=yes`); read via `routes/esBarArchive.js`. Use it for Case #1 / Tracker replays, not for the live card.
- **Latency:** Engine 29 builds every 3 min, so a 5m close is seen 0–3 min after it finishes (Case #1: 7:20 bar closes 7:25 → card by ~7:28). Faster would need a schedule change (owner).

## What the frontend reads (bfrye1973/Frye-Dashboard `src/pages/engine29/`)
`Engine29FullDashboard.jsx` polls `GET /api/v1/engine29/cross-market-stress` + `/summary`.
| Card | Component | Fields |
|---|---|---|
| ES Parent Move | `StateCard` "ES Parent MOVE", `EsMoveCard` | `moveView.parent.{state,direction}` ← `marketCharacter.move.parent` (fallbacks `moveCharacter.*`, `display.thirtyMinute`); subtitle `display.thirtyMinute.summary` |
| 30m Fast Shift | `StateCard` "30m Fast Shift" | `moveView.fastTactical.state` ← `fastTacticalState`; subtitle `display.thirtyMinute.summary` |
| Move Authority | `MoveCharacterCard` | `moveView.{parent, character, liveCondition, squeezeCampaign, fastTactical}`, `moveCharacter.underlyingPressure.state` |
| 1H Current Pressure | `StateCard` | `moveView.oneHour.state` ← `display.oneHour.state`; subtitle `display.oneHour.summary` |
| 1W Bigger Picture | `BiggerPictureCard` | `marketCharacter.biggerPicture.*`, `display` |
| 10m Live Condition + tiles + Why | `LiveMonitorCard` | `liveMonitor.{state, metrics.*, participation, contextVsParent}`, `display.liveMonitor.why` |
| Live 10m v2 (shadow) | `LiveV2ShadowCard` + `engine29V2ShadowViewModel.js` | `marketCharacter.vnext.{liveTenMinute, squeezeVerdict}`, `engine29Health` |
| Squeeze | inside `LiveMonitorCard` / `MoveCharacterCard` | `marketCharacter.squeezeCampaign` (+ legacy `moveCharacter.character.squeeze`) |
| Liquidity | `LiquidityCard` | `marketCharacter.liquidity` (fallback `trapDetection.liquidity`) |
| Trap Detection | `TrapCard` (+ KeyTakeaways, MissingConfirmation, Engine25Participation) | `marketCharacter.trap`, `trapDetection.{auctionEvent, momentumRepair, participation}` |
| Under the hood | `GroupCard` × 8, `PressureCard`, `DivergencesCard` | `groups.*`, `display.underTheHood.*` |

## Proposed file layout (shadow, beside the old cards)
```
services/core/logic/engine29/v2/
  finishedBars.js            one "finished" helper for every timeframe (R3)
  detectConsolidation.js     moved from the legacy monitor (legacy re-exports it; golden unchanged)
  readSubmicroLevels.js      read-only wrapper: strategy-snapshot-es.json -> readEngine22SubmicroCard -> levels[] (point in time, contract-checked)
  cards/
    buildEsActiveMoveCard.js     projection of the existing Parent + start price
    buildOneHourPictureCard.js   two-sided, finished 1h (after the owner defines the rule)
    buildSqueezeCard5m.js        5m squeeze lifecycle + durable store (copy of the v2 store pattern)
    buildLevelsTrapsCard.js      poke + 5m close back inside at Submicro levels
    buildEngine29CardsV2.js      composer; each card in its own runOptionalLane
```
Output: `marketCharacter.vnext.cards.{activeMove, oneHour, liveTenMinute, squeeze, levelsTraps}` (additive; `downstreamContext.v1` and the v1 golden untouched). ES 5m fetched once per build in the ES anchor step and passed in-process (never in the public output). Tests: synthetic fixtures only, including a **Case #1 synthetic fixture** (same shape and sequence as Dec 10 7:15–8:30, synthetic prices).

## Proposed build order (one PR each)
1. **Foundations:** `finishedBars.js`, ES 5m fetch (in-process), `readSubmicroLevels.js`, Case #1 synthetic fixture. (Report the +1 call/build to the owner first.)
2. **ES Active Move** — smallest, uses existing rule and data.
3. **Levels & Traps** — the biggest Case #1 miss; clear rule once Q1 is answered.
4. **Squeeze (5m)** — needs the 5m bars, the Submicro levels (AT RISK) and the owner's numbers (Q4–Q6).
5. **Live 10m Read** — move `detectConsolidation`, card wrapper; tiles dropped.
6. **1H Bigger Picture** — after the owner picks the two-sided rule (Q8).
7. Frontend shadow cards (Frye-Dashboard), then live compare from Dec 14; chart indicator and LONG/SHORT RISK flags after owner approval.

## Questions for the owner / manager
- **Q1 (blocks Levels & Traps):** "Engine 22 Submicro levels" = the shared reader's `levels[]` (today redirected to the Subminute card)? Do invalidation / early-warning lines count? Case #1's traps were at the pre-market low and 1H high — should session highs/lows be added, or is Submicro-only final?
- **Q2:** Active Move "best price" = best close (current rule) or best high/low?
- **Q3:** OK that the new trap rule intentionally differs from repair P0-C (REJECTION ≠ TRAP) in the new card only?
- **Q4:** Squeeze WATCH/ACTIVE on 5m: reuse the Squeeze v2 abnormality math on 5m windows (needs owner OK — thresholds are locked for 10m), or a new simple 5m rule?
- **Q5:** AT RISK numbers: "fast move" (points per 5m bar?), "into a level" (within how many points?), "few stocks joining" (directional breadth below what %? Case #1 was ~34%). Engine 25 breadth updates every 10–21 min — acceptable as the participation source?
- **Q6:** "Last higher low" = last finished-5m swing low (which swing definition — 1 bar each side?).
- **Q7:** 0–3 min latency from the 3-min build — acceptable, or a faster cadence later (schedule change)?
- **Q8 (blocks 1H):** which two-sided 1H rule (options a/b/c above)?

## Data calls
New: +1 Polygon futures call per build (ES 5m) ≈ 20/hour, ≈ 460/day. Submicro levels: 0 (local file). No new provider or plan.
