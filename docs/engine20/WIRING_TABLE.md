# Engine 20 — Gate 1 wiring table (live vs backtest)

**Question:** does the backtest call every engine exactly the way live does?
**Owner of this file:** Engine 20 Wiring developer. **Reviewer:** Sentinel (Engine 28), at the PR head SHA.
**Line numbers:** `file:line` at this PR's head. This PR changes none of the live files; line numbers are after the Dec 21 merge of `main` (#1025 Engine 3 v8.3, #1026 shared stop). Harness = `services/core/logic/engine20/chain.js` (`C:`).
Live snapshot = `services/core/jobs/buildStrategySnapshot.js` (`S:`). Engine 6 answers 1–13 = #986 comment 7918338857.

**Marks:** **SAME** = same function, same input (or a difference the engine never reads) ·
**FIXED** = was different, fixed in this PR (or its Gate 0 base, marked "Gate 0") ·
**NAMED** = still different, with the reason and its effect (optimistic = more or better trades than live,
pessimistic = fewer or worse, neutral / unknown).

**Count:** 55 rows — **SAME 26 · FIXED 12 (10 in this PR, 2 in Gate 0 #1018) · NAMED 17** (E6-11 is FIXED and also named not-live).

---

## 0. Timing (when each engine runs)

| # | Live | Harness | Mark |
|---|---|---|---|
| T1 | `routes/runAllEngines.js`: one pipeline at a time (`ALREADY_RUNNING` otherwise). Started by the Engine 6 fast trigger on each new completed ES 1m bar (`logic/engine6/engine6FastBarTrigger.js`, polls every 10 s; `ES_FAST_BAR_PIPELINE_BUSY` while a cycle runs) and by the 3-min cron. Measured (Render logs `frye-market-backend-1`, gaps between `[run-all-engines] END build_es_strategy_snapshot`, the moment Engine 6 decides): **RTH median 75.5 s, p10 66.9 s, p90 100.0 s** (389 gaps, Dec 16/17/18/21); **overnight median 62.9 s, p90 70.3 s** (Dec 21 03–08Z). Cycle (REQUEST START→END): Dec 21 RTH ~59–81 s; Dec 18 ~60–114 s. A cycle is longer than a minute, so cycles run back to back; fast-bar receipts Dec 21 15:00–16:30Z: 59 dispatched, 26 BUSY; bar steps between dispatches 1 min ×37, 2 min ×16, 3–5 min ×5. | `C:115 makeEngine6CheckClock` / `C:149 engine6CheckTimes` with `LIVE_CADENCE` (`C:74`): one cycle clock per contract segment, anchored at the segment start (deterministic: same inputs = same check times). Cycles run all session, back to back, **by session**: RTH (9:30–16:00 ET, Mon–Fri) 75.5 s, otherwise 62.9 s (the measured medians). Each cycle sees the newest 1m bar closed when it starts; if none is new it waits for the next 1m close (a cron tick sees nothing new). The **phase carries across 10m closes**, so the bars never seen alone drift as in live (RTH ~1 bar in 5; overnight rarely). Before the 1m history: 5m closes only. `--cadence EVERY_1M / TEN_MINUTE_CLOSES_ONLY` for comparison runs, labelled. | **FIXED** (was every 1m in the WIP, then one fixed 75.5 s cycle reset at each 10m close (review of af85847); 10m closes only before Gate 1) |
| T2 | Engine 8 fills in step 4 of the same cycle, after the snapshot, and fetches its own fresh 1m bars (`logic/trading/engine8Paper.js:467 fetchMarketFill`, `nowMs = Date.now()`). Measured: the snapshot ends a median **94.6 s** after the close of the newest bar the cycle could see (p90 117 s; Dec 18: 110 / 140 s). So the fill price is the close of a **later** 1m bar than Engine 6 saw (the next one, at the median and the p90). | `C:483` fill `asOf = check + fillLagMs (95 s)`; Engine 8 gets only the bars closed by then. Labelled `ENGINE8_FILLS_95S_AFTER_THE_BAR_ENGINE6_SAW`. | **FIXED** |
| T3 | Live price for Engine 6 = `engine1Context.meta.current_price`, read at the start of the cycle (`S:9255`). | Last closed 1m close at the check (`C:453`). | **SAME** (Engine 6 answer 11: fair, slightly conservative) |
| T4 | Live decides ~1 min after its cycle starts (snapshot step is late in the cycle: start→decision median 64 s Dec 21, 80 s Dec 18). | The check is stamped at the close of the bar it saw; `nowMs` = that close everywhere. Labelled. | **NAMED** — neutral: only clocks move (Engine 6's 3-min receipt window is never reached at 75 s). |
| T5 | Engine 9 manages every cycle (step 0, `jobs/engine9ManagementStep.js`). | `manage()` at every 10m close and every check; it walks all closed bars in order, so exits are the same bars. A trade that closes between 10m closes lets the same GO enter at the next check (`C:515` loop now continues, not stops, while a trade is open). | **FIXED** (the WIP stopped looking for an entry after an open trade until the next 10m close) |
| T6 | Live sees a 10m close's bar only if a cycle starts in that minute; otherwise inside a later cycle. | The harness always checks at the 10m close (Engine 3's candle; manager's Gate 1 rule), plus the clock's checks. | **NAMED** — slightly optimistic: about 1 RTH 10m bar in 5 is checked here up to a minute earlier than live would. |

## 1. Engine 3 v8 — live `runEngine3V8Cycle` (`S:9214`) vs harness `replayEngine3V8Step` (`C:377`)

Both end in the same `decideV8` (`logic/engine3/v8/decide.js:229`). **The entry points differ** (live: `logic/engine3/v8/runEngine3V8.js`; replay: `logic/engine3/v8/replay.js:59`) — reported to the Engine 3 manager, not patched.

| # | Argument | Live | Harness | Mark |
|---|---|---|---|---|
| E3-1 | zone + identity | `readLocation` on the Engine 26 candidate / handoff at live price; visit id from Engine 26 location v3 (`runEngine3V8.js` `engine26VisitFor`) | replay `pickZone`: zone whose zone ± buffer holds the last 10m close (buffer both sides), kept while price touches it; ids from `visitIds()` | **NAMED** — slightly optimistic: live's buffer is approach-side only (`v7/zoneBuffer.js`), so the replay is "at the zone" a little more often. Engine 3 manager. |
| E3-2 | `atZone` (the AT_THE_ZONE cage lock) | Engine 26 `priceInZoneOrBand` at the live price, **every cycle** | replay `pickZone` at the 10m close only; the record is reused until the next 10m close | **NAMED** — unknown direction: in live this lock can flip between 10m closes. Engine 3 manager to say whether a GO's `go.active` can change mid-10m. |
| E3-3 | `bars10m` | built from deep completed 5m bars (`fiveMinuteNext`, ~50 h), else 10m bars | provider 10m bars, last 400 closed | **NAMED** — small, neutral: same completed candles; the 30m trend EMA starts from a different first bar. |
| E3-4 | `evaluationTimeMs` / `asOfMs` | snapshot time, rebuilt every cycle | 10m close; `asOfMs` stamped to each check (`C:448`) | **FIXED** (Gate 1 WIP, answer 12) |
| E3-5 | `engine22WaveStrategy` | live Engine 22 Submicro card (`engine22ForV8`) | #997 hindsight read (`engine22FromHindsight`) at the **MINUTE** degree in place of live's **SUBMICRO** (`jobs/engine20Backtest.js:136`, `l.degree === "MINUTE"`; the file has only MINUTE and MINOR, no Submicro history) | **NAMED** — (a) **unknown direction:** a bigger wave means different targets and a different kill line, so a candle blocked live can be allowed here, or the reverse. The Engine 3 rules that read the Submicro wave — the end-of-wave-5 lock `NOT_AT_END_OF_WAVE5` (v8.3+, `decide.js:133–165`) and the count-dead kill `ENGINE22_COUNT_OK` (`decide.js:169`) — run on MINUTE waves here and **cannot be proven by the backtest until Submicro history exists** (live days only until then). (b) optimistic: hindsight labels (owner-approved, labelled "hindsight wave labels"; each point used only after its confirmation close; strict vs assumed is Gate 4). Printed in every run's limits as `ENGINE22_DEGREE`. |
| E3-6 | `engine29Feed` / Active Move | read from the Engine 29 feed | none → `UNKNOWN` | **SAME** for CODE (Active Move only adds AI exception calls, `decide.js` cage). AI / BOTH: no `*_HOLDING_*_ZONE` exceptions (pessimistic, labelled). |
| E3-7 | `zoneInventory` | the zones file as it is at that cycle | the git version before that session (`zonesAt`) | **NAMED** — neutral: owner edits during a session are not replayed. |
| E3-8 | `ledger` | disk ledger (`engine3V8LedgerForDecision(readEngine3V8Ledger)`) | replay state ledger (`ledgerForDecision`) | **SAME** (same rule, in memory) |
| E3-9 | `fill`, `market` | `null`, not passed | `null` | **SAME** |
| E3-10 | `contract` | price-feed contract name | segment contract | **SAME** |
| E3-11 | `fill` and re-entry after no fill (v8.3, #1025) | `fill: null` (`S:9227`, "Engine 8 fill hand-off: not wired"): every GO, filled or not, ends at 60 min as `NO_FILL_60_MIN` and opens the 2-h re-entry window; a re-entry GO has a new `startMs` (`decide.js:287, 362`) | replay passes `fill: null` too (`replay.js:69`); same `decideV8` | **SAME**. Finding for Engines 3 / 6: because live never hands Engine 3 the fill, a re-entry GO can follow a GO that **did** fill (its new `startMs` is after the first entry, so Engine 6's `GO_ALREADY_TRADED` does not stop it). The backtest does exactly what live does here. |

## 2. Engine 4 v8 — live `runEngine4V8Cycle` (`S:9100`) vs harness `engine4V8ReplayStep` (`C:400`)

Both end in `updateVerdict` (`logic/engine4/v8/verdict.js:24`). **Entry points differ** (`runEngine4V8.js:70 buildEngine4V8` vs `replay.js:28`) — reported to the Engine 4 manager.

| # | Argument | Live | Harness | Mark |
|---|---|---|---|---|
| E4-1 | visit (and its start) | `trackVisit` (v7 visit rule) or Engine 26's visit (`ENGINE4_V8_ENGINE26_VISIT_ENABLED`) | `{ active: true, visitId, startedAtMs }` = the 10m candle that put price at the zone | **NAMED** — unknown: the start bar decides which 5m bars count for this visit. Engine 4 manager: which visit rule is live? |
| E4-2 | zone | `readLocation` (`readBandMode`, Engine 26 midline zones) | Engine 3 replay's zone | **NAMED** — neutral when both pick the same owner zone (they read the same file). |
| E4-3 | `bars5m` | completed, last `maxBars5m` (300) | completed by the step, last 300 | **SAME** |
| E4-4 | time-of-day table | `todTableFor(now)` from the bar archive | `engine4V8ReplayTodTable` from earlier front-contract sessions (Dec 10/11/14 left out) | **NAMED** — neutral (Engine 11 decision Dec 20). |
| E4-5 | `wave` (Engine 22 context) | `readWaveContext` | `null` | **SAME** for Engine 6: wave only changes the named reads and the A++ flag, never `side` (`verdict.js:186–208`). |
| E4-6 | usable gate (stale 5m, no price, visit inactive → no side) | `runEngine4V8.js` `usable` | replay: no side when the visit is inactive; bars are complete | **SAME** on bars with data |
| E4-7 | `ok`, `health.ok`, `schema` | true on a normal cycle; schema `engine4.v8.record.v1` | true; same schema (`C engine4ForEngine6`) | **SAME** (answer 5; schema Gate 0) |
| E4-8 | `visitActive` passed to Engine 6 | Engine 26 visit active | **now** = price inside the visit's zone + buffer at the check (`C:456`) | **FIXED** (was hard-coded true) |
| E4-9 | `evaluatedAt`, ids, `lastConfirmedBySide` | this cycle; Engine 26 ids | the check time; the harness's shared ids | **SAME** |

## 3. Engine 6 v2 `decideEngine6V2` — live `S:9257` vs harness `C:463`

| # | Argument | Live | Harness | Mark |
|---|---|---|---|---|
| E6-1 | `engine3V8` | this cycle's v8 record | the 10m record, `asOfMs` = check | **SAME** (see E3-4) |
| E6-2 | `engine4V8` | `confluence.context.volume.engine4V8` | `engine4ForEngine6` copy of the replay step | **SAME** (see §2) |
| E6-3 | `engine29Feed` | read | `null` | **SAME** (veto OFF → not read, answer 6) |
| E6-4 | `candidate.active` | Engine 26 candidate (`INSIDE_LOCATION` at the zone) | **now** price inside the visit's zone + buffer (`C:456–460`), counted as `candidateInactiveChecks` | **FIXED** (was the visit flag, always true). Remaining gap NAMED in E6-10. |
| E6-5 | `livePrice` | `current_price` | last closed 1m close | **SAME** (T3) |
| E6-6 | `strategyTrades` | `listTrades` PAPER (`S:9252`) | `harnessJournal` (every trade the harness opened) | **FIXED** (Gate 0) |
| E6-7 | `openTradeDirection` | `openTradeDirectionOf(engine26OpenPaperTrades)` (`S:9264`) | the open replay trade | **FIXED** (Gate 0) |
| E6-8 | `killSwitch`, `activeMoveVeto`, `e4Memory`, `nowMs` | env `ENGINE8_KILL_SWITCH`; switches unset (OFF; #1013 merged, `ENGINE6_E4_MEMORY_ENABLED` OFF); snapshot time | false; `"0"`, `"0"` (`BACKTEST_SWITCHES`); check time | **SAME** (answer 7; `ENGINE6_GO_LIMIT_BACKUP_ENABLED` = `"0"` as live — main still had `"1"`) |
| E6-9 | `store` | not passed | `null` (not a parameter of v2.4) | **SAME** |
| E6-10 | Engine 26 candidate lifecycle | `buildEngine26LocationCandidate.js:4802`: active while within `safeMonitoringRange` (wider than zone + buffer) or near-zone | zone + buffer at the check's price | **NAMED** — slightly pessimistic (Engine 6 also needs price inside the entry area, so the effect is small). |
| E6-11 | AI rule GO (tradeRule `AI`) | **no live AI trade path**: `record.ai.slot` is `EMPTY` (`decide.js:257`); the AI caller (`routes/engine3V8Ai.js`) is display-only | a research-only GO, shaped like a real Engine 3 GO so Engine 6's receipt checks it the same way (`engine6V2.js:270 engine3Receipt`: key `zoneId|side|startMs`, `call` = side); healthy / Engine 22 count lock / 10m evidence stay the code's record (`C:433, 449`). One AI GO per visit and side: its start = the first cycle in the visit where the AI said that side, kept while the AI keeps it (so `filledKeys` / `GO_ALREADY_TRADED` hold). The AI side must be in `record.allowedCalls` (or its exception call in `cage.aiExceptionCalls`), else no GO, `AI_SIDE_<side>_NOT_IN_ALLOWED_CALLS` (`C:177`). Labelled `AI_GO_RESEARCH_ONLY_NOT_LIVE`. | **FIXED** (Prover #1023: the old key `…|AI` and `call` WAIT made Engine 6 refuse every AI GO; review of af85847: a new AI GO every 10m, and no cage check) + **NAMED** not-live |

## 4. Engine 6 v2 `engine6V2Permission` — live `logic/engine6/engine3V7LiveGate.js:656` (via `selectEngine6PaperPermission`, `S:3440`, twice a cycle with the same record) vs harness `C:473` (once)

| # | Argument | Live | Harness | Mark |
|---|---|---|---|---|
| P-1 | `env` | `process.env` (reads only `ENGINE8_KILL_SWITCH`) | `{ ENGINE6_GO_LIMIT_BACKUP_ENABLED: "0", ENGINE8_KILL_SWITCH: "0" }` | **SAME** |
| P-2 | `built` | `buildEngine6PaperPermission(...)` output: inherited blockers, `countGate`, `strategy1Phase4Contract.invalidation` | stub: no blockers, `countGate OK`, invalidation false (`C:304`) | **NAMED — optimistic:** no invalidations modelled and none of the hard blockers (answer 10: `COUNT_UNCERTAIN`, `CANDIDATE_/LOCATION_INVALIDATED`, Engine 26 STALE / EXPIRED / TERMINAL, kill switch, `ENGINE8_PAPER_*`). Printed in every run's limits. |
| P-3 | `record`, `engine3V8`, `engine26LocationCandidate` | this cycle's | the check's (same objects as §3) | **SAME** |
| P-4 | `nowMs` | not passed → `Date.now()` (seconds after the decision) | the check time | **SAME** (3-min window never reached) |

## 5. Engine 26B — live `buildEngine26BPipeline` (`S:10259`) vs harness `buildEngine26BPipeline` (`C:232`, via `buildTradePlan`)

| # | Argument | Live | Harness | Mark |
|---|---|---|---|---|
| G-1 | entry point, target zone, stop | `buildEngine26BPipeline` → `buildEngine26BTargetStopGeometry` (nearest approved zone in the direction; stop = `strategy1StopPrice` (`logic/strategy1/strategy1Stop.js`, owner Dec 21: 11 pts past the far edge, outward to 0.25), called at `buildEngine26BTargetStopGeometry.js:144`) → `evaluateStrategy1Geometry` | **now the same pipeline**, with the day's owner zones as `approvedNegotiatedZoneInventory`; the trade's stop = Engine 9's `officialStopPrice` | **FIXED** (was `evaluateStrategy1Geometry` fed Engine 3's `nextZone` and `go.stopShown`: same rule written twice; `stopEngine3Shown` kept on the row to compare) |
| G-2 | `permission` | `finalPermission` (Engine 6's locked PAPER package) | `{ paper: { allowed, paperAllowed, locked, direction, ids } }` | **SAME** for the fields 26B reads (`isLockedEngine6PaperPackageValid`) |
| G-3 | `engine26LocationCandidate` / handoff lineage fields (prior rotation, promotion, contact state, …) | full live candidate | identity + entry zone + inventory only | **NAMED** — neutral for prices (entry = zone midline, stop, P1/P2 come from the zones); lineage fields only label the geometry. |
| G-4 | stop rule setting (owner Dec 21: "pass the old number in as a backtest setting") | live = the shared rule only | `stopRule` (`C:207 STOP_RULES`): `SHARED_11PT` (default) = live's path above; `LEGACY_0P25_PCT` (comparison) = 0.25 % of the far edge passed to the same `strategy1StopPrice` as `pointsPastEdge`, then Engine 26B's own `evaluateStrategy1Geometry` with that stop as input (no rule copied, no Engine 26 code changed). Recorded in the run (`stopRule`, `switches.STOP_RULE`, limits) and on each trade. Engine 3's shown stop is display only and stays the shared rule. | **SAME** at the default; LEGACY runs are labelled COMPARISON. |

## 6. Engine 9 plan — live `buildEngine9OfficialManagementPlan` **v1** (`S:11612`, `logic/engine9/v1/buildOfficialManagementPlan.js`) vs harness `buildEngine9PlanV2` (`C:244`)

| # | Live | Harness | Mark |
|---|---|---|---|
| E9-1 | v1 plan builder, with the Engine 7 sizing preview and Engine 27 inputs | v2 plan builder | **NAMED** — `ENGINE9.md` says v2's 3-contract plan is a drop-in for v1 (same fields and planId, 3,000 random inputs). **Engine 9 manager to confirm** for Strategy 1 at the GO prices. |

## 7. Engine 8 fill (Engine 7 sizing inside) — live chain `engine7SizingPreview` → `engine7PositionSizing` → `buildEngine8CanonicalPaperAdapter` (`S:11672`) → `wrapEngine8OrderForRetest` → `jobs/autoExecuteCanonicalPaperTrade.js` → `POST /api/trading/paper/execute-canonical` → `engine8Paper.js` (price `:467 fetchMarketFill`, size `:743 sizeStrategy1ActualEntry`) vs harness `replayPaperFill` (`C:485`, `logic/trading/engine8ReplayFill.js`)

| # | Live | Harness | Mark |
|---|---|---|---|
| E8-1 | entry point: the adapter + executor + route | `replayPaperFill` calls the same `selectMarketFill`, `sizeStrategy1ActualEntry`, `withEngine7ActualSize` | **NAMED** — neutral for price and size; the adapter's gates (duplicate state, `ENGINE8_PAPER_ONLY`, executor switches) are not modelled (they are environment checks, all on in live). Engine 8 manager. |
| E8-2 | fill time / price | fresh bars at step 4 (T2) | `check + 95 s`, bars closed by then | **FIXED** (T2) |
| E8-3 | stop on the ticket | Engine 9 plan stop (from 26B) | `plan.officialStopPrice` | **FIXED** (G-1); the stop follows the shared rule (or the run's `stopRule`) |
| E8-4 | one trade at a time, one fill per GO | Engine 10 journal + `GO_ALREADY_TRADED` | `open` + `filledKeys` + `harnessJournal` | **SAME** |

## 8. Engine 9 management — live `advanceManagement` (`jobs/engine9ManageTradesV2.js:179`, **only when `ENGINE9_MANAGEMENT_MODE=V2_PAPER_ACTIVE`**; unset = v1 manages, `jobs/engine9ManagementStep.js:45`) vs harness `advanceManagement` (`C:321`)

| # | Argument | Live | Harness | Mark |
|---|---|---|---|---|
| M-1 | which manager is live | v1 unless the mode switch is set (value not visible from here) | v2 | **NAMED** — Engine 9 manager / owner: which mode is live today? If v1, the backtest's exits are v2's rules. |
| M-2 | `feed` | 4,000 1m bars of the trade's contract, `contractOk` checked | the segment's bars from entry, `contractOk: true` | **SAME** (contract fixed per segment) |
| M-3 | `seed` (halfway breakeven arm time) | passed on the first step | not passed | **SAME** (used only when bars from entry are missing, `advanceManagement.js:227–234`) |
| M-4 | `policy`, `isExpectedGap`, `nowMs`, `barMs` | `readPolicy(env)`, session gaps, cycle time, 1m | `readPolicy({})`, the job passes the same `isExpectedGap`, check time, 1m (5m weeks labelled) | **SAME** (5m weeks NAMED in the run limits) |

## 9. FOMC / CPI

| # | Live | Harness | Mark |
|---|---|---|---|
| F-1 | not coded (owner Dec 10 rule decided; Engine 6 manager will build it before the January CPI if the owner says yes) | window rule by default, checked at the check **and** at the fill (check + 95 s, `C:441`) (`eventWindowLookup`; job `--event-whole-day` = Dec 20 session block, `--trade-event-days` = off); open trades not closed; recorded as `switches.FOMC_CPI_NO_NEW_TRADES` | **NAMED** — backtest-only rule until the owner decides live. |

## For engine managers
- **Engine 3:** E3-1 / E3-2 (live picks the zone and `atZone` from Engine 26 at the live price every cycle; the replay uses its own `pickZone` at 10m closes). Can a GO start, or stop, between 10m closes in live?
- **Engine 4:** E4-1 — which visit rule (and start bar) is live?
- **Engine 9:** E9-1 / M-1 — is v1 or v2 live for plan and management?
- **Engine 8:** E8-1 — confirm the adapter adds no price or size rule beyond `engine8Paper.js`.
- **Engine 6:** P-2 — a replayable source for invalidation / hard blockers, if one exists (else it stays optimistic and labelled).
