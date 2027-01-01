# Handoff log

Newest at the bottom. One short entry per work session.

## 2026-11-26 — Engine 18 (Claude)
- Done: Liquidity Map step 3 — sweep events as PROVEN, owner zones as OWNER_ZONE, broken levels marked, side-aware proof (PRs #408, #409 merged into probe branch; 54 tests). Real Nov 25 replay: 7,000 held all day; 7,100/7,150 shown FLIPPED after breaking; 7,200/7,211 SELL inside owner zones.
- Rithmic flags set back to NO.
- Handbook created (this file, `CLAUDE.md`, `docs/engines/`).
- Next: Engine 18 live worker + real-time panel v1 (offline first).
- Waiting on owner: PR #240 preview; Rithmic login extension before Nov 30; Engine 18D re-audit of PR #400.
- Handbook: added Engine 18 "Recording & history storage" section (Gate 1 recorder, PRs #291–#334, one real 1-min Ironbeam capture, standby worker, Rithmic plug-in path).

## 2026-11-26 (later)
- Owner decision: Engine 18 uses **Rithmic only**; Ironbeam retired. Old Ironbeam research service (`frye-engine18-liquidity-research`) to be suspended by owner. Recorder standby worker kept for Rithmic recording.
- Owner sent Rithmic tech support: login extension, second session, data-retention terms.
- Next: Engine 18D re-audit request for PR #400 → live Step A/B → Rithmic recorder source.

## 2026-11-28 — Missed-trade replay + Strategy 1 stop buffer
- Replayed the 3 Engine 8-blocked trades from production Replay (simulated only, not Journal). Engines 26A→9 passed all three; Engine 8 blocked all three (fixed Nov 27, #426). Results: `claude/MISSED_TRADES_REPLAY_TEST_2026-11-28.md` in the claude.ai Project.
- Trade 1 (Nov 25 08:01 LONG) was a zone-to-zone winner (owner exits: +435.5 pts on 3 contracts) but Engine 26B's one-tick stop (7002.5) was hit by a 1-point wick first.
- **Owner decision (Nov 28):** Strategy 1 protective stop = **0.25% beyond the entry negotiated zone edge** (below zone low for LONG, above zone high for SHORT), rounded outward to the tick. Owner approved skipping the multi-trade backtest for now; PAPER only. PR: engine26b-stop-buffer-025pct-20261128.
- Follow-ups: backtest 0.10/0.15/0.25/0.35% across all saved Strategy 1 approvals; check Engine 26A direction label mismatch (trades 1 and 3); Pipeline Doctor does not cover Engines 22/27; owner to say whether Strategy 1 holds overnight (trade 2: +401 held vs +65 flat at close); trade 3 still open at Friday close.

## 2026-11-28 (later) — Owner decisions: wide-gap target 1 + 50% profit lock
- **C1 at 80% on wide gaps:** when the entry-zone midline to target-zone midline is > 90 points, target 1 = entry + 80% of the distance to the target zone edge (rounded toward entry). C2/C3 stay at the zone midline. Engine 26B geometry (`evaluateStrategy1Geometry.js`).
- **50% profit lock on C2/C3:** after C1 (BLOCK_1) exits, the stop locks 50% of the best open profit since entry, never worse than breakeven; it moves from the next 1-minute bar on (no lookahead). Lifecycle monitor (`autoManageCanonicalPaperLifecycle.js`) + `logic/engine9/profitLock.js`. A backstop until the Engine 25/29 reversal-exit engine is proven.
- Replay check: Nov 25 08:01 → T1 7120.25; Nov 25 11:31 → T1 7271.5; Nov 27 04:46 SHORT → T1 7227.25.
- Not-executed Journal (Engine 10): trade 3 closed under these rules (+180.5 pts on 3 MES). The total for the 3 Engine 8-error trades is about +1,019 pts.
- Next: design the Engine 25/29 reversal-exit engine (Engine 29 10-minute "upside/downside momentum accelerating" led Engine 25 by ~15 min on Nov 27). Check it against trades 1–2 for false exits first.

## 2026-11-29 — Engine 28 team set up (Claude = Manager)
- Owner decision (Nov 28): Claude is the Engine 28 Manager; developers are created per assignment; ChatGPT managers review.
- Added: `.claude/agents/engine28-manager.md`, `engine28-developer.md`, `engine28-reviewer.md`; `docs/engines/ENGINE28.md`; `docs/engine28/STATE.md`; `docs/engine28/OWNER_DECISIONS.md` (all decisions Nov 27–28); `AGENTS.md` pointer for ChatGPT/Codex; assignment issue template; `engine28-state-check` CI; GitHub labels `engine28-assignment`, `owner-decision`, `hypothesis`.
- Assignment queue in STATE.md: (1) finish #412, (2) Engine 25/29 reversal-exit research, (3) Pipeline Doctor covers 22/27, (4) Engine 26A direction label, (5) backtest the Nov 28 rules.
- Waiting on owner: merge OK for this PR, #421, #424, #423 (before ~Dec 7).

## 2026-11-29 — Team live; Watchdog trade alerts
- PR #436 merged: Engine 28 team (Atlas Manager, Sentinel reviewer, developers by job name), records, labels, STATE check. Coach (#438) is the main mission; Watchdog (#439) added.
- #423 released via #437 (exact head 6b186c8). **Owner still needs to run it once in the Render Shell** (`node services/core/scripts/preserveIssue412Evidence.js --from 2026-11-24 --to 2026-11-27 --label issue412-nov24-27 --execute`) before ~Dec 7.
- PR #440 (Watchdog part 1): Pushover alerts on PAPER trade taken and every exit. Sentinel PASS @8ac0244; Atlas added a pre-send ledger-write probe. Off unless `PAPER_TRADE_ALERTS_ENABLED=1`.
- ES session hours requirement added to #412 and #439 (session-grouped day, closed slots never missed, CME holiday/early-close calendar).

## 2026-11-29 — Engine 22 owner decisions + Micro/Submicro card layout
- Owner decisions (see `docs/engines/ENGINE22.md`): wick extremes for every degree; Intermediate ref 6899; Primary ref 4807; Minor W1 6899→7314.25, W2 6982.75; Micro W1 6982.75→7340.50; Submicro W1 7005.25→7340.50; W2 not complete.
- PR #441 (refs) + FE #245 (label). New PR: Micro/Submicro cards in Intermediate layout with W2 retracement support levels (`buildOwnerNov29LowerDegreeResearchV1.js`).
- Rows logged in the Engine 22 Master Google Sheet: Minor History 22–27, Submicro History 18–21, Intermediate History 9, Primary History 14.
- Waiting on owner: merge OK for the PRs; Submicro W2 low when it forms.

## 2026-11-30 — Engine 22 team set up (Claude = Manager)
- Owner decision: Engine 22 team (Wave Reader, Scorer/Calibrator, independent reviewer) to read Micro/Submicro and build rule-based scenarios, later calibrated probabilities. Added agent files, `docs/engine22/STATE.md`, `OWNER_DECISIONS.md`, assignment template; ENGINE22.md team section.
- Queue: A1 scanner, A2 scoring + ledger, A3 candidate panel, A4 scheduled review (needs owner OK), A5 fix 10 failing engine22 tests.
- Stacked on #443.

## 2026-11-30 — First live trade; Engine 3 problems; Engine 3 team
- First live Strategy 1 PAPER trade since the Engine 8 fix: LONG 3 "filled" 7315.25 at 04:00:57 AZ. The chain worked end to end: Engine 6 → 8 → Journal → Watchdog alert. The Nov 28 rules are in the plan (stop 7277.50, P1 7381.50, P2/P3 7417.25).
- But the fill is unrealistic: the market was ~7349–7352; low since 10 PM was 7320. Reported on #425 (Engine 8 teammate).
- Engine 6 approved with price 17.5 pts outside the zone on a held Engine 3 signal and a one-cycle Engine 4 confirmation (0.63 relative volume). At 05:01 a SHORT was approved at the zone top. The A++ midline pullback was missed.
- Owner §7 zone timing rules locked. Gatekeeper #444 / PR #445 built them as a gate (switch off): it blocks the bad trades but also the Nov 25 +401 winner, and cannot create the A++ because Engine 3 never sees it. Parked.
- ChatGPT Engine 3 audit: the v5 price-action intelligence exists, but combination, timing and lifecycle are wrong (no 1m authority, rolling windows, loose reset, held direction tied to entry, double-counted evidence).
- Engine 3 team created: `docs/engines/ENGINE3.md`, `.claude/agents/engine3-zone-lab.md`, `engine3-builder.md`.

## 2026-11-30 — Engine 22 A1 scanner (Wave Reader, issue #449, PR #452)
- New `services/core/logic/engine22/scanner/`: wick pivots (BARS or REVERSAL confirmation, closed bars only), counts for the latest swings (impulse 1-2 / 1-2-3 / 1-2-3-4 / 5, diagonal label, zigzag, regular flat, expanded flat), hard-rule rejections with the rule, Fib targets (0.25) and invalidation per valid count. No winner chosen.
- Shadow only: `currentWavelength.scannerShadow` ("SCANNER PROPOSAL / UNCONFIRMED", noExecution, noPermissionCreated); null without bars; never throws. No card/UI change.
- Owner 11/30 read reproduced in tests: expanded flat, A 117.00, B 130.8%, C 7259.50 / 7227.75 / 7187.25 / 7142.50, invalid below 7005.25.
- Next: independent reviewer on the PR head; then A2 (scorer) and A3 (panel) can use the output shape.
- Review HOLD @8f70a3c addressed: pivots alternate the right way (signed swing; wrong-way pivot dropped) + leg-direction guard in enumerateCounts; diagonal W4 bounded by W2 end; one exact-touch rule (touch allowed, through breaks); bar length fixed at 300 s (never inferred); W5_EXTENDS labeled COUNT_CHANGE; zigzag B ≤ 99.9% of A; output pivots trimmed to last 20. Micro wiring left for a follow-up.

## 2026-11-30 — Engine 22 A6 Recorder (issue #450)
- New `services/core/data/engine22/owner-anchors.json`: all Nov 29–30 owner anchors (Primary ref 4807, Intermediate ref 6899, Minor W1/W2, Micro/Submicro W1, superseded Minor 6933.75, Submicro W2 expanded-flat A 7223.50 / B 7376.50 as CANDIDATE). Basis UNVERIFIED on all.
- Reader `logic/engine22/anchors/readOwnerAnchorsV1.js` validates and fails closed to built-in values; cards now report `anchorSource` (`OWNER_ANCHORS_FILE` or `FALLBACK_BUILT_IN`). Golden test proves card values unchanged.
- `scripts/engine22SheetRowsFromAnchors.js` prints History rows (JSON, `--since`, `--existing` skip). Does not call Google; manager writes rows.
- Open for owner: Submicro W2 A low time (11/27 08:00 AZ is before the W1 high 11:30); B high 12:30 AM/PM; A/B values vs OWNER_DECISIONS.md (7217.50/7380.75).
- Review fixes (PR #451, review at 5d0204c): sync dedupes on full content (wave, date, time, price, status), so same-day corrections are new rows; `mismatches` lists Sheet rows that disagree with the file (e.g. Submicro W1 / Minor W1 high + W2 Sheet CANDIDATE vs file OWNER_APPROVED); time-conflict anchors (Submicro W2 A/B) are skipped. Reader adds semantic checks (W1 low < high, ES band 1,000–20,000, degree = role, dates/times on card anchors, id format) and logs one warning on fallback. OWNER_DECISIONS.md Nov 30 flat line now uses A 7223.50 / B 7376.50 / C 7187.25.
- Re-review fixes (PR #451 @752b81b): sync compares each anchor with the latest Sheet row for its point (a demotion is a new row + mismatch); wave wording and date formats normalized, near-matches reported as `WAVE_LABEL_DIFFERS` without a duplicate row; `cardNote` required on Micro W1 low; mismatches report live `sheetRow` (1-based) + `arrayIndex`. OWNER_DECISIONS.md original Nov 30 line restored, correction added as a new dated line.
- Owner 11/30 "use feed times": anchor file updated (Micro/Submicro W1 high 7340.50 ~01:50 AZ 11/27, `ES_10M_FEED_APPROX_OWNER_APPROVED`; Submicro W2 A 08:00 / B 00:30 AZ, CANDIDATE, `timeConflict: false`; Primary 4807 confirmed). Card payload change: only `micro/submicro.w1.high.timeAz` 11:30 → 01:50; prices and levels unchanged. Dry run vs live Sheet: no duplicates of the manager's Nov 30 rows; 4 status rows still pending (Minor 6933.75, 7314.25, 6982.75; Submicro W1 low).

## 2026-11-30 — Engine 22 A8: Fib levels turn green when hit (#453)
- Wave Reader extended `services/core/logic/engine22/wave/applyOwnerPriceTouchesV1.js`: `ownerNov29LowerDegree.micro/submicro.levels` (W2 support, completed 10m bar LOW <= level, bars starting at/after 2026-11-27 18:30Z) and `ownerWaveRoadmap.intermediate.levels` (resistance, completed bar HIGH >= level, bars from 2026-11-20 00:00 AZ). The forming bar is ignored; the current price counts like the existing code.
- Owner seeds (`OWNER_CHART_OBSERVATION`, applied from the Nov 29 decision time 20:54Z): Micro 0.236 7256.00, Submicro 0.236 7261.50 (A low 7223.50); Intermediate 0.236 7131.75 and 0.382 7275.75 (B high 7376.50). Everything else stays WATCH until hit.
- Touches persist in the existing store, keyed by anchors + level prices. They never un-touch, and prices never change. The whole function now returns its input unchanged on error instead of throwing.
- Tests: new `tests/engine22FibTouchesA8.test.js` (8/8). `engine22*`: 492/10 failing before, 500/10 after, with the same 10 failures by name.
- Not merged or deployed. Next: independent reviewer on the exact head SHA, then owner merge OK.
- A8 review fixes (#454, PASS WITH FIXES): stored and previous-snapshot touches count only when their time is <= the evaluation time; owner seeds count only from 2026-11-29 20:54Z; a past-time (Replay) run keeps later store history instead of erasing it. The Intermediate window now starts at the owner-marked low, 11/20 12:00 AZ (19:00Z). Malformed store entries are dropped with a warning. A caught error logs one warning and sets `touchLayerError` on the output. Temp-file naming and pruning are noted as a follow-up in STATE.md. Tests 11/11; `engine22*` 503/10 failing, same 10 failures by name.
- CI "Engine22 Submicro Nov2 C Touch Validation" was red on #454 because the test was stale (it also fails on main). Commit 9df61275d0 (2026-11-16, owner revision 7, `OWNER_20261116_LATEST_MICRO_SUBMINUTE_ABC_SUBMICRO_W2_MINUTE_W2`) moved the archived manifest `ownerApprovedWorkingSelectionV1` from revision 6 to 7 and changed its Submicro selection to `ownerSubmicroW3Nov9InternalResearch`. The current selection is V8 (revision 8). The test now asserts revision 7 and cites that commit. `engine22*`: 503 tests, 9 failing (the other 9 A5 failures are unchanged).

## 2026-11-30 — Engine 18 live v1 test (owner-authorized)
- Owner approved: always-on server cost + 2nd Rithmic market-data session; "make indicator on live chart so we test it live."
- Rithmic: Step A PASS in a normal session (synced one-tick 83%). Diagnostic Step B: book arrives (10,873 orders), no DBO sequence numbers; re-snapshots 0/3 exact in a busy market. Plan B (#415) awaits 18D final check.
- Backend: PR #416 (live worker) and PR #461 (continuous read-only Rithmic session + `/engine18/live`) merged into `engine18b-rithmic-render-test-probe-20261117`.
- Render `frye-engine18-rithmic-test-probe` (srv-dbue1kgjo6nc739qfkq0) now runs `RITHMIC_LIVE_WORKER_ENABLED=YES` (probe flags NO). Trades + BBO only; no order book, no recording, no trading. Warm start from HISTORY plant minute bars, then streaming. Status log `ENGINE18_LIVE_STATUS` every 5 min.
- Frontend: Frye-Dashboard PR #248 merged. Indicators → Engine 18 → "Liquidity Map (Rithmic · live test)", default OFF, ES only, fails closed.
- Waiting on owner: upgrade the Render service from Free to Starter (free plan sleeps after ~15 min without traffic, stopping the worker); add the 2nd Rithmic session ($14) so R Trader Pro can run alongside (otherwise R Trader Pro login will force the worker off; it backs off 5 min, then retries).
- Next: 18D final check of #415 → add order-book lines; Engine 22 shared feed (issue #460).

## 2026-11-30 — Zone Lab A1: Engine 3 v5 baseline scorecard
- Issue #458, draft PR #459 (`scripts/research/engine3ZoneLab/`, reuses PR #390 `scorePhaseA`; 10 synthetic tests; CI `engine3-zonelab`). Research only.
- Scored all 4,364 Replay snapshots Nov 17–30 (browser pane; 1 request at a time). Scorecard posted on #446.
- Headline: 212 calls; right 50/45/46% at +10/+30/+60 min; +17.6R but −30.5R without 3 outliers; 43% of calls late (outside the zone); 91 flip-flops; 12 of 25 LONG A++ missed; 68% of held-direction snapshots outside the zone yet still Engine 6-qualified; 65% of departures returned within 60 min (owner's ~70% no-return not supported).
- Next: daily scorecard; shadow vs. live once Builder writes shadow calls. Waiting on owner: tolerance value (10/15/20%), PR #459 review/merge OK.

## 2026-11-30 — Wave Analyst playbook
- Owner: the 13:46 AZ read was "dead on"; train the AI to read like that. Added `docs/engine22/WAVE_READ_PLAYBOOK.md` (inputs, 6 steps, output format, worked example) and `.claude/agents/engine22-wave-analyst.md`. STATE A9.
## 2026-11-30 — Engine 22 Recorder N1 (status parsing)
- PR #451 merged (8944744). The manager appended the 4 status rows (Minor History 28–30, Submicro History 28).
- N1 fix: the sync reads a Sheet row's status only from explicit labels: a `BASIS / STATUS ·` prefix in F, a standalone `CANDIDATE.` sentence in F, or an exact column A label (`OWNER CONFIRMATION` only when A is exactly that). Awaiting/requested/needs/pending confirmation → PENDING_OWNER_CONFIRMATION.
- Live Sheet snapshot (read-only, all 7 History tabs, 103 rows): every row parses the same as before; dry run = 0 rows / 0 mismatches / 0 skipped.
- Owner 11/30 10:51 AZ: Submicro W2 B high time 01:00 AZ (was 00:30); stays CANDIDATE at 7376.50 with `priceToConfirm: true` (chart label 7,374.50). Not blocking the sync. Dry run vs live Sheet (incl. Submicro row 29): 0 rows / 0 mismatches.
## 2026-11-30 — Engine 22 A8 follow-up: Micro/Submicro touch window at the W1 high
- #454 merged (main 22799e9). Follow-up: the Micro/Submicro bar window in `applyOwnerPriceTouchesV1.js` now starts at the card's W1 high date/time (from `owner-anchors.json` via the Nov 29 builder; AZ = UTC-7). It is 2026-11-27 01:50 AZ = 08:50Z today; if the time is missing or malformed it falls back to 08:50Z. It was hard-coded 18:30Z (the old 11:30 AZ time).
- Tests: boundary 08:49:59Z ignored, 08:50Z counted, a later anchor time is followed, and the fallback is covered. A8 + Nov2 files 16/16. `engine22*`: main 547/9, branch 548/9, same 9 failures by name.
- Review fixes for #457 (PASS WITH FIXES @9c3629c): the W1 high time is parsed with the anchor reader's own rules through the new export `parseOwnerAnchorAzTimeV1` in `readOwnerAnchorsV1.js` (H:MM or HH:MM, trailing text such as " AZ", AM/PM honoured; 24:00 and 25:00 rejected). Rollover dates such as 2026-02-31 are rejected. A valid date with an unusable time starts the window at the end of that AZ day (fail closed). The 08:50Z constant is used only when there is no usable date. Tests cover the reviewer's 12/05 case, rollover, "9:30" and "01:50 AZ". `engine22*`: 549/9, same 9 failures by name as main.

## 2026-11-30 — Engine 3 Builder B1: shadow Engine 3 (zone episode + entry expiry)
- Issue #465, draft PR (branch `engine3-builder-shadow-20261130`). PR #389's 32 commits rebased onto main unchanged (71/71 tests), plus B1.
- New in `services/core/logic/engine3/v6/`: episode tracker (candidate + zone + visit; owner 15% approach-side tolerance; far edge real; completed 1m bars once each), shadow builder (reuses #389 causal control, reclaim, no same-evaluation reversal, identity reset; new visit starts NEUTRAL; `entryEligible` false once price leaves the band), one config, isolated store.
- Wired after Engine 4 in `buildStrategySnapshot.js` inside try/catch; kill switch `ENGINE3_SHADOW_ENABLED=NO`. Replay archives it unchanged. Tests prove Engine 4/6 ignore it and v5 is unchanged.
- Tests: 31 new synthetic. Related suites (engine3/4/6/12, strategy, Trader View, Investigator): 145 failures before and after, same names.
- Next: Sentinel review of the exact SHA; owner merge OK; then B2 (paths A/B/C). Zone Lab adds `engine3Shadow.zoneLab.e3` to its row extractor.

## 2026-11-30 — Builder: PR #466 fixes for Sentinel review (f426b18)
- #1 Leaving the band (as-of price) now ends the visit; a return is a new visit at NEUTRAL (no same-visit re-eligibility). Regression test SHORT -> outside -> return.
- #2 Diagnostic direction resets on candidate/zone change or no candidate.
- #3 New `runEngine3ShadowCycle.js`: `engine3Shadow.health {ok,lastError,stateLoaded,stateSaved,...}`; failures logged `[E3 SHADOW ERROR]` max once/min; never throws.
- #4 Shadow layer drops bars that start before the visit clock (no edit to #389 files).
- Minors: temp file removed on failed save; kill switch no/false/off/0 any case; cold-start first visit gets the tolerance.
- Tests 41 new-file; related suites same failure set before/after. Next: Sentinel re-review of new SHA; owner merge OK.

## 2026-11-30 — Builder: PR #466 N1 (Sentinel re-review of 8e5ef48)
- Far-edge wick seen by the as-of price no longer ends the visit: entry blocked at once, same visit and approach side kept; only a completed 1m close beyond the far edge ends it; old call needs a direction established after the breach. Approach-side exit unchanged (ends at once). Tests for both sides.
- ENGINE3.md: fix-4 trade-off recorded as pending owner confirmation (B1 misses fast touch-and-go until B2 1m Path B).
- Next: Sentinel re-review; owner confirmation of the trade-off; owner merge OK.

## 2026-11-30 — Engine 18: owner rules for Engine 3 / Engine 6 + level record
- Owner decisions locked in ENGINE18.md: 5-min full-body close = break; 1-min full-body = DEFENSE_FAILING warning; lines stay through their test, no bumping; strengthExOwnerZone; DEFENDED/UNDEFENDED/BROKEN vote; per-minute level record on the server disk.
- Live worker: #472 merged into the probe branch, deployed to srv-dbue1kgjo6nc739qfkq0 (schema engine18.live.v2).
- Main backend: #473 merged; collector enabled (ENGINE18_LEVEL_RECORD_ENABLED=YES); record at /var/data/replay/engine18/levels/, endpoint /api/v1/engine18/level-record.
- Answers to Engine 3 PM on #446. Next: Zone Lab reads the record; order book (Plan B #415) still waits on 18D.
## 2026-11-30 — Engine 22 A10: wave-read inputs endpoint + event cursor
- Issue #469. New read-only route `GET /api/engine22/wave-read-inputs?symbol=ES&since=<ISO>[&anchorsDigest=]` (`routes/engine22WaveReadInputs.js`, logic in `logic/engine22/readInputs/`). It is served from `data/strategy-snapshot-es.json`, re-parsed only when the file changes; no provider calls; never throws; < 100 KB (trims in steps). Research only.
- Returns owner anchors (with basis/time flags and a digest), scanner valid counts (invalidation, targets), Micro/Submicro/Intermediate Fib TOUCHED/WATCH, closed 10m bars and 30m bars aggregated from them (H/L/C only), `contract` (front contract, code not in the snapshot: UNVERIFIED), and `events` + `cursor`.
- Engine 18 is not on main (#462 was the handoff log only), so `engine18: {status:"UNAVAILABLE", reason:"ENGINE18_NOT_ON_MAIN"}`. The adapter already normalizes a future feed (`waveAnchorLevels[].events`, `mapLines`, `profileNodes`). The tests cover it with synthetic data.
- Tests: new file 11/11. `engine22*`: main 552/9 failing, branch 563/9 failing, same 9 failures by name. Usage section added to WAVE_READ_PLAYBOOK.md; STATE A9/A10 updated.
- Next: independent reviewer on the exact head SHA, owner merge OK. Engine 18 feed on main (#460) to fill the `engine18` section.
- A10 review fixes (#471, HOLD @75a420f):
  - Events now carry a stable `id` and the time they became observable. A closed-bar Fib touch is dated at the bar close (touchedAt + 10m); an intrabar touch is labeled LIVE_PRICE.
  - New id cursor (`cursor` token = the hashes of events already delivered). Each event is delivered exactly once, including events that arrive late.
  - Capped responses set `moreAvailable` and do not advance past undelivered events.
  - Trimming works on a copy, so the cached state is never changed.
  - The scanner now records its breaching 5m bar (`rulesBroken[0].breachObservedAtT`, additive), and the invalidation time comes from that bar.
  - Every UNAVAILABLE response echoes the cursor unchanged.
  - Owner-anchor changes are emitted once; a first read takes them as the baseline.
  - Snapshot size cap (`ENGINE22_WAVE_READ_MAX_SNAPSHOT_BYTES`, default 120 MB). The snapshot is read async, and the last good state is served (flagged stale) during a partial write.
  - `since` must be strict ISO.
  - `contract.zoneContractCrossRef` (Engine 26 zone contract) and `rollWindow` (Dec 11–18 2026) added.
  - Tests 16/16; `engine22*` 568/9, the same 9 failures by name.
- A10 re-review fixes (#471, PASS WITH FIXES @47aa8b6):
  - Cursor token v2 stores each id with "minutes since last present". Ids missing from a snapshot (for example scanner UNAVAILABLE) are carried for up to 48 h, so they are not re-delivered on recovery.
  - The token is capped at 4,096 characters when it is built. The oldest ids are dropped first, and a `floor` rises to cover them, so nothing is re-delivered.
  - A response that is still too large retries with smaller event pages.
  - `since` rejects impossible dates (round trip).
  - Tests 20/20; `engine22*` 572/9, the same 9 failures by name.

## 2026-12-01 — Atlas (Claude, Engine 28 Manager)
- Live: Trader View shows the open trade (TRADE TAKEN, value, stop, targets) and Engines 3/4/6 STAND DOWN while in a trade (PRs #478, FE #254).
- PR #482: owner exit tool (labeled OWNER_ADJUSTMENT, price must have traded) + lifecycle bar window fix (job had stopped managing the Nov 30 LONG after 12 h). Sentinel PASS. Owner decision: owner-adjusted exits count as real PAPER trades and feed Coach.
- Engine 3 cases posted to #446: Dec 1 07:30 false LONG at the top edge after the 7,400 sweep; 08:16 SHORT approved on the pullback (stopped only by the open-trade guard).
- Next: owner runs the P1 owner exit (dry run, then --execute). Open decision: make Engines 3/4/6 actually stand down while a Strategy 1 trade is open (not just display).

## 2026-12-01 — Engine 22 A11 Part 1: owner W2-complete / W3 UP transition (issue #479)
- `owner-anchors.json`: new OWNER_APPROVED `micro-w2-low` and `submicro-w2-low` at 7223.50 (2026-11-27 08:00 AZ), early warning 7359.25, `publishFromUtc` 2026-12-01T17:54Z (owner decision record). Flat A 7223.50 / B 7376.50 → SUPERSEDED (decisionDate 2026-12-01, `originalDecisionDate` kept). Whole flat count (B 7376.50/7379.50/7411.25) recorded in `supersededCounts` with its kill rule (10m close 7415.50 > 7412.75, 12/01 09:00 AZ).
- Reader: optional card roles `micro.w2.low` / `submicro.w2.low` (owner-approved, inside W1, after the W1 high, valid warning and publish time; else fallback). Fallback carries the same W2 lows.
- Cards (Nov 29 builder): from the decision time on, Micro/Submicro are W3 UP with targets W2 low + W1 × 1.000/1.272/1.618 (Micro 7581.25/7678.50/7802.25, Submicro 7558.75/7650.00/7766.00), structural reference 7223.50, early warning 7359.25. Before it: old W2 view, byte-identical (no Replay backfill).
- Touches: W3 targets are resistance, closed 10m HIGH ≥ level, bars from 7223.50's time. Map (working nodes): Micro/Submicro W1 low, W1 high, W2 low; older Micro/Submicro research models kept, not displayed.
- Tests: new `engine22W3TransitionA11.test.js` (whole `buildCurrentWavelength` output differs from the pre-change file only in Micro/Submicro). `engine22*`: main 572/9 failing, branch 581/9 failing, same 9 by name. Recorder tests updated for the supersede.
- Next: FE card PR (W3 UP layout), reviewer on exact SHAs, owner merge OK. Sheet rows already logged by the owner (Submicro 31–32, Micro 22); the sync script will propose SUPERSEDED status rows for flat A/B. Part 2 (auto-transition) follows.

## 2026-12-01 — Engine 22 A11 Part 2: auto-transition + Pushover + owner confirm (issue #479)
- New `logic/engine22/transition/`. `evaluateOwnerTransitionsV1.js` checks owner-count kill rules against closed 10m bars (no lookahead, stored proposals point-in-time) and publishes `PROPOSED_PENDING_OWNER`. Cards get `transitionState` (CURRENT / PROPOSED_PENDING_OWNER / CONFIRMED), `ownerCountStatus`, `invalidation` and `proposedAlternate`. `transitionAlertsV1.js` is the Pushover layer, behind `ENGINE22_TRANSITION_ALERTS_ENABLED` (default off), live evaluations only, deduped by id, at most 3 attempts.
- Wired in `buildEngine22WaveStrategy.js` after the touch layer. Map gets the alternate W2 node. Engine 6 advisory gets `wave.ownerLowerDegreeTransition` (PROPOSED = unconfirmed); a test shows permission is unchanged. Wave-read: 3 new event types and `transitionState` on the ladders. Sheet: `transitionRows` / `--transitions`.
- Confirm path: `.github/workflows/engine22-transition-confirm.yml` + `scripts/engine22ApplyTransitionDecision.js`. Owner-only (issue + comment author), exact `confirm`/`reject`, transition id from the issue, changes from the pre-registered rule; opens a PR labeled `owner-merge` and never merges.
- `owner-anchors.json`: `transitionRules` holds the first case (flat → W3) as CONFIRMED. No rule exists yet for the current W3 count, so nothing is watched live until the owner pre-registers an alternate.
- Part 1 review fixes folded in:
  - M2: a non-approved W2 low turns W3 off for that degree only.
  - L4: W1/W2 nodes `waveCompletionConfirmed: true`.
  - L5: decision date and superseded count read from data.
  - M1: Submicro parent shown as "Micro W3 (owner to confirm)".
  - Sheet: `loggedInSheet` rows recognised. The dry run against the live Micro row 22 and Submicro rows 31–32 proposes 0 rows.
- Tests: `engine22*` main 572/9; branch 596/9, same 9 by name. Engine 6 suites unchanged.
- A11 Part 2 follow-up (manager notes 12/01):
  - Generic nesting rule added: an owner-marked `submicro.w5.end` → proposed next Micro wave; decisions go to `nestingDecisions[]`. Generic `submicro.sequence.origin` role added.
  - **No anchor or Micro card change:** the owner's degree mapping is pending (teal = Micro W3 from 6982.75?).
  - Tests: `engine22*` 600/9, same 9.
- A11 Part 1 update, owner degree mapping (12/01 11:31 AZ):
  - **Micro** W1 6899 → 7314.25, W2 6982.75, W3 UP. Targets 7398.00 (exceeded, shows TOUCHED from closed bars) / 7654.50 / 8069.75, invalid below 6982.75, early warning NOT SET, parent "Minor (owner to confirm)".
  - **Submicro** W2 7223.50 inside Micro W3; values unchanged, parent "Micro W3".
  - The anchor reader is now point in time. A role keeps earlier anchors (`SUPERSEDED` + `supersededFromUtc`), and builders use `cardAnchorsAt(t)`. Old Micro W1/W2 anchors are SUPERSEDED from 18:31Z; new Micro anchors are published from 18:31Z.
  - Outputs before 18:31Z are byte-identical to #480 head (fixture `engine22A11Part1HeadGolden.json`) and to main before 17:54Z. M2 (per-degree inactive W2 low) and Sheet `loggedInSheet` are included.
  - Sheet dry run against the owner's Micro rows 22–26 and Submicro rows 31–33: 0 new rows.
  - Tests: `engine22*` 582/9, same 9.
- A11 Part 2 now includes the Part 1 mapping head (e9e749d). The nesting tests use Micro W3 from 6982.75. The Nov 30 replay uses main's anchor file plus the flat rule. Tests: `engine22*` 598/9, same 9.
- A11 Part 2 review fixes (#481 HOLD @ dddbf40):
  - H1: one transition per rule (earliest kill stored per rule); alert deduped by rule. Rolling-window test with 330 bars gives 1 id and 1 send.
  - H2: nodes stay inside the journal contract (`waveCompletionConfirmed: false`, `scenarioStatus: RESEARCH_ONLY` with a separate `proposalStatus`). Journal at 12/01 20:00Z: 32 events, as on 0467bc4.
  - M1: confirm supersedes the current slice at the decision time and keeps card roles. Tested on the live file.
  - M2: owner decisions are point in time (`decidedAtUtc`). W5 end needs `publishFromUtc`.
  - M3: alert state uses write-then-rename with logged failures, exponential backoff, and an O_EXCL claim per rule and attempt.
  - M4: W5 end checks moved to the engine, so a bad one disables only nesting.
  - M5: `watching` / `watchStatus` per degree; `resultAnchorIds` stop the 12/01 CONFIRMED from carrying over to the mapped Micro count.
  - Low: actions pinned by SHA with `persist-credentials: false`, kill price range check, `anchorsOnConfirm` removed, dead W5 sequence code removed, Engine 6 `ownerConfirmed` null when no rule.
  - Tests: `engine22*` 604/9, same 9.
- A11 Part 2, rebased onto main after #480 merged (3b7fbea):
  - Kill rules registered for the current counts, armed 12/01 19:26Z. Submicro: closed 10m bar below 7223.50, alternate W2_EXTENDING, watch levels 7133.25 / 7077.00 (the 7076.75 given rounds to 7077.00). Micro: closed 10m bar below 6982.75, alternate COUNT_INVALID, back to the 6899 reference. Both degrees show "KILL RULE ARMED"; alerts stay off.
  - Re-review fixes: confirm leaves `decisionDate` alone; alert recovery from claim files plus a `.sent` marker; ENGINE22.md says a confirm takes effect at `decidedAtUtc`, not at the merge; an off-tick W5-end price disables only nesting.
  - Tests: `engine22*` 608/9, same 9.
- A11 follow-up (on #481 6cc889d): owner-confirmed views.
  - COUNT_INVALID shows INVALIDATED_CONFIRMED with the 6899 reference, no W3 targets, and recount pending until a new W2-low slice.
  - W2_EXTENDING keeps the 7133.25 / 7077.00 watch levels.
  - Point in time from `decidedAtUtc`; the 12/01T19:00Z card is byte-identical. Engine 6 advisory adds `ownerCountStatus` and `recountPending`.
  - Tests: `engine22*` 610/9, same 9.

## 2026-12-01 — Engine 28 Verifier: Daily Trade Review phase 1 (#493)
- Backend: `GET /api/v1/daily-trade-review?date=YYYY-MM-DD` (display only, PAPER). Trades taken, tracked not-executed, Replay episodes (Pipeline Doctor), approved-not-filled, Engine 3 flips, out-of-zone approvals, summary. Tests: `services/core/tests/engine28DailyTradeReview.test.js` (synthetic).
- Frontend: "Daily Trade Review" sidebar item after Journal, route `/daily-trade-review`, page with date picker, tiles, tables, timeline, empty Coach section.
- Dec 1 check on live read-only data: acceptance items present (see STATE.md). Preview screenshot made for the owner; nothing merged or deployed.
- Next: Sentinel review, owner preview OK, then merge. Phase 2 (Coach lessons, Watchdog end-of-day alert).

- A12 (owner: Micro/Submicro Fib levels way off for intraday), stacked on #491:
  - W3 cards keep both maps of the Engine 22 method (`buildMicroW2W3TransitionFibs`, reused): locked W2 retracement (`retracementLevels`) and provisional W3 extension (`levels`, 0.382–2.0), same ratios for every degree, from 2026-12-01T21:30Z. Earlier views are byte-identical to 45b55f8 (fixture).
  - A8 touches on both maps; published in wave-read `fibLevels`; method and worked example added to WAVE_READ_PLAYBOOK.md and the wave-reader agent file.
  - Values match the manager's numbers exactly. Tests: `engine22*` 616/9, same 9.
- Lows from the #491 review, folded into A12: while Micro is INVALIDATED_CONFIRMED, the Engine 6 advisory and wave-read show `activeWave`/`direction` null and stage COUNT_INVALID_RECOUNT_PENDING. A nesting proposal cannot replace that state while the recount is pending (tested). The FE hides the watch row on the COUNT INVALID card.
- A12 review fixes (#492 PASS WITH FIXES):
  - M1: retracement levels at or above the owner W2 low are TOUCHED by `OWNER_W2_LOW_ANCHOR` from the W2 low's publish time. On production-shaped input (120 bars ending 12/01 22:00Z) Micro r236–r786 and Submicro r236 are green.
  - L1: retracement hits after the W2-low bar are tagged W3_PULLBACK; a level below the W2 low becomes BELOW_W2_LOW (count break).
  - L2: the docs say live-quote touches count, labeled as such.
  - **L3: one-time event-id change at the 2026-12-01T21:30Z cutover.** W3 target keys change from x1000/x1272/x1618 (3 levels) to the engine keys e382…e2000 (7 levels), plus r236…r786 for the retracement map. The wave-read cursor sees new FIB event ids once (Micro 7398.00 / 7654.50 reappear as e1000/e1618), and A8 touch-store keys change once.
- A12 re-review (#492 @ 28f3aa1):
  - BELOW_W2_LOW is now stored from closed bars, with its bar time, and visible from the bar close. It no longer flickers back to WATCH when the bar leaves the 120-bar window (reviewer repro is stable).
  - A live-quote break shows as a transient LIVE_BELOW_W2_LOW and is never stored.
  - Fail closed: with no W2 low price, post-W2 hits show WATCH (W2_LOW_UNKNOWN), never green.
  - The reader `fibLevels.note` documents the anchor, pullback and below-W2 labels.

## 2026-12-01 — Engine 22: Engine 26 active zone in wave-read-inputs (owner confluence rule)
- `GET /api/engine22/wave-read-inputs` now returns `engine26Zone`: the live Engine 26 location zone (low / high / midline, contract, active, candidate status). The midline is Engine 26's `mid`, or the low/high average when missing.
- Owner rule: a Fib level within 3 pts of the zone midline is flagged HIGH_CONFLUENCE, both in `engine26Zone.confluence` and on the level in `fibLevels`. It scans `levels` and, once A12 (#492) merges, `retracementLevels`. Research only.
- Tests: new `engine22WaveReadE26Zone.test.js`; `engine22*` 613/9, same 9.
- Re-review (#494): HIGH_CONFLUENCE is flagged only against an active Engine 26 zone, and each entry carries `zoneActive` / `candidateStatus`. The zone uses the same STRATEGY_ID fallback as the contract section. Stacked on #492 so the retracement confluence test is unconditional; retarget to main after #492 merges.
- 2026-12-01 Verifier: Daily Trade Review zone judgment switched to the owner §8 near-zone tolerance (price test, 15% of width on the approach side). Dec 1: 03:46 near zone, 08:16 in zone, 08:46 out of zone (27.75 above top, band 7.99). PRs open; no merge.

## 2026-12-01 — Strategies S1: AMD cycle research detector (#499)
- New **Strategies** agent (`.claude/agents/strategies.md`). First assignment: the ICT AMD cycle (accumulation → sweep → FVG → distribution) on closed 10m ES bars. Research only; shadow only, no display change.
- It builds on the Engine 22 "A13" work in progress, which was never pushed and is now reviewed. Fixes:
  - It moved to `logic/strategies/amd/`.
  - Added the 15% approach-side zone tolerance, no ranges or FVGs across data gaps, and a displacement bar that must move away from the sweep, with ATR as of bar 1.
  - Hits on or before the FVG bar are flagged `beforeFvg`, and missing opens are counted instead of guessed.
  - The sweep extreme follows the manipulation wick until the FVG forms.
- `amdCycle` section and 6 `AMD_*` events in wave-read-inputs. Replay script `jobs/replayAmdCycleV1.js`. Docs `docs/strategies/AMD_CYCLE.md` and `AMD_REPLAY_REPORT.md` (with Case Study 001).
- Replay on 1,328 manager-supplied 10m bars (11/18–12/02, kept outside the repo):
  - At the owner's 1.0×ATR default: 1 range, 0 FVG setups.
  - 1.5×: 39 sweeps, 7 FVG setups. 2.0×: 51 sweeps, 7 FVG setups. Small sample; NOT CALIBRATED.
  - Most target hits come before the 10m FVG confirms.
  - Case 001: the 11/30 13:30–14:10 AZ push through B is flagged as a BEARISH cycle at 1.5×, but not at 1.0×.
- Stored Replay history (Render disk) was not reachable. The full-replay command is in the report and waits on the owner's OK.
- Engine 6: no file changed, its import closure does not reach the new code, outputs hash the same as main, and the `engine6*` failures match main. `engine22*`: 624/9 on both main and the branch, the same 9 by name.
- Waits on the owner: the threshold choice (1.0 / 1.5 / 2.0), the sweep-extreme rule, the Case 001 B time, and a full replay run.
- Review fixes (#500 PASS WITH FIXES @ 83dfa44):
  - M1, data gaps: a gap of more than 10 min ends the active range (`GAP_INTERRUPTED`). The reclaim, FVG and expiry windows are clock time, and a lapsed deadline expires the setup at the deadline. The reopen jump is left out of ATR.
  - M2: a `contract` tag on setups and ranges, with roll-window flags for Dec 11–18.
  - L3: `AMD_SWEEP_EXTENDED` event, and `AMD_FVG` carries the current extreme and the invalidation levels.
  - L4: `amdCycle` is trimmed first near the size cap.
  - Nits: Engine 18 tags only on a sweep or absorption state; the test's temp folder is cleaned up.
  - Report re-run: 1.0× 1 range / 0 FVG; 1.5× 32 ranges (6 gap-interrupted) / 39 sweeps / 5 FVG; 2.0× 61 (8) / 54 / 7.
  - §3 window stability re-measured (0 discrepancies at every threshold on this sample). Case 001 12/01 invalidation time corrected to 13:50 AZ.
  - `engine22*` 624/9, same 9; Engine 6 byte-identical.
- 12/02 update (AMD Strategy teammate, PR #500):
  - Delta review of e702d36: PASS WITH FIXES. Fixed: a gap-ended range is now stamped at the close of the first bar after the gap (was the last bar before it), with `lastBarBeforeGapUtc`. Counts unchanged; prefix runs on the real bars now match for ranges and events (both modes, 1.0/1.5/2.0×).
  - New sensitivity option `manipulationMode: "BOX"` (default STRICT, owner rules unchanged): the diagram's manipulation box. Tests added.
  - Case Study 002 (12/01–12/02 overnight, the owner's model setup): sweep 7380.50 = Engine 22 Submicro W4 anchor (#504); FVG 7388.50–7393.25; retest 01:20 AZ; targets hit 04:30–04:50 AZ. STRICT misses it (first dip invalidated by the 22:40 close); BOX flags it in full at 1.5× and 2.0×. Report §6.
  - Replay re-run on 1,394 bars (to 12/02 12:50Z): STRICT 0/5/8 FVG setups, BOX 1/7/14 at 1.0/1.5/2.0×. Small sample.
  - Agent file `.claude/agents/amd-strategy.md` added (AMD-only teammate; `strategies.md` stays for other strategies).
  - Waits on the owner: BOX as rule or sensitivity; accumulation width; full read-only replay; Case 001 B bar; merge after the new head's review.

## 2026-12-01 — Engine 22 Recorder: owner label Submicro W3 high 7428.25, W4 started
- Owner (~17:00 AZ, "Yes"): Submicro W3 high 7428.25 (13:45 AZ, wick), W3 complete, W4 DOWN started. Recorded in `owner-anchors.json` (anchor `submicro-w3-high`, policy decision, rule note), OWNER_DECISIONS.md and STATE.md (A13).
- W4 0.5 = 7325.875 → **7326.00** with the playbook rounding (the manager's 7325.75 was off by one tick).
- No cardRole (no W3-high role in the reader; an unknown role would send the file to FALLBACK). Cards unchanged. W4 kill rules not registered: no alternate type for "W3 extending" / "overlap" yet.
- Master Sheet: Submicro History row 34 appended and read back.
- Tests: `engine22*` 616/9, same 9 as main.
- Next: owner merge OK; follow-up for the W3-high card role, W4 card view and W4 kill-rule alternate types.

## 2026-12-01 — Engine 22 Wave Reader: A14 Submicro W4 card (stacked on #498)
- Owner: the Submicro card still showed W3 UP; W4 confirmed ~17:00 AZ and 20:34 AZ. Card role `submicro.w3.high` (fail closed: above and after the W2 low; publishFromUtc 2026-12-02T00:00Z; fallback carries the same slice). Earlier cards byte-identical.
- Card `W4_DOWN_DEVELOPING`: W4 retracement 7380.00 / 7350.00 (primary), 7326.00 (secondary), 7301.75 (verified, reference); 7326.00 and 7301.75 tagged "BELOW W1 HIGH: COUNT BREAK ZONE"; hard floor 7340.50; early warning 7359.25; W5 < 204.75; "W5 projection after W4 low confirmed". A8 touches on closed 10m lows from 13:45 AZ. W3 map kept as collapsed history.
- Kill rules armed 00:00Z (KILL RULE ARMED): close < 7340.50 → COUNT_INVALID; close > 7428.25 → new W3_EXTENDING (7430.75 / 7558.75). The 7223.50 rule no longer watches (count = W3-high count).
- Automatic W3-end proposal (Micro/Submicro, tests (a)/(b), closed bars, armed 00:00Z) → PROPOSED, Pushover behind the existing flag, owner confirm adds the W3-high anchor. Never auto-confirmed. Micro skipped while Submicro subdivides Micro W3.
- Outputs: wave-read-inputs + Engine 6 advisory carry the stage; Engine 6 permission identical. Tests: new `engine22SubmicroW4A14.test.js`; `engine22*` same 9 failures as main.
- Next: owner merge OK (#498 first).

## 2026-12-02 — Engine 22 Manager: A15 Submicro W4 dual scenario (#502, PR #504)
- Owner "Yes" (live): continue #502. Owner-confirmed price 7380.50 (12/02 00:10 AZ) recorded as anchor `submicro-w4-first-low`, card role `submicro.w4.first.low`, OWNER_APPROVED price with `labelStatus` DUAL_SCENARIO_OWNER_TO_DECIDE (wave label not chosen), from 11:55Z. Submicro History row 35 was already in the Master Sheet (read back, no new row).
- The W4 card keeps the A14 view and adds both scenario maps (exact owner prices), B high from a confirmed pivot, C targets after it, decider events from closed 10m closes (persisted, point in time). wave-read-inputs carries `fibLevels.submicro.scenarios`. Engine 6 permission identical.
- Reader change: a W4 first low with no W3 high in force is inactive for that degree (not a file error), so an owner W3_EXTENDING confirm cannot send the file to FALLBACK.
- Tests: new `engine22SubmicroW4DualScenario.test.js` (9); `engine22*` per-file failure set identical to main (6 files). CI green.
- No subagent spawn tool was available this run: the manager wrote the code and self-checked. The independent engine22-reviewer pass on the head SHA is still owed before the owner is asked to merge.
- Flag for owner: a close above 7428.25 is treated as "scenario 1 broken" per the owner rule, but an expanded-flat W4 B could also exceed the W3 high.
- Next: reviewer on PR #504 head; then owner "merge 504". No merge/deploy by Claude.

## 2026-12-02 — Engine 26 near-zone V1 (#503), Engine 28 developer
- Owner: "fix Engine 26 right now". Built behind `ENGINE26_NEAR_ZONE_V1` (default OFF): approach-side 15% near-zone band (owner §8) as zone contact, LONG/SHORT handoff matching the approach, nearest zone in the confirmed swing direction when no Engine 26 child is active. Flag off is byte-identical (golden test).
- New `services/core/logic/engine26/engine26NearZoneV1.js`, hooks in `buildEngine26LocationCandidate.js`, tests `services/core/tests/engine26NearZoneV1.test.js` (synthetic). Existing Engine 26 suites: same failures as main.
- Offline replay Nov 19-Dec 2 (saved snapshots, read-only, no data committed): Dec 1-2 lower zone LONG near-zone from 23:36; Nov 30 04:00 / Nov 25 08:01 / Nov 24 07:52 not at zone; Nov 25 11:31 unchanged. Report in the PR.
- Waits on: Sentinel review; owner replay review and flag decision; owner answer on whether a running trip child should be replaced while price travels toward another zone.
- Sentinel fixes (#505): no direction override when an open Strategy 1 PAPER trade is on the selected zone (+ test of Sentinel's case); the docs and code comment now say band contact on another zone drops any continuity child (broader than inside contact; owner question); the tie-break also matches the previous candidate's old-basis zoneId after a rollover. Finding 3 (Daily Trade Review) goes in a separate PR.

## 2026-12-02 — Engine 22 Wave Reader: A16 Submicro W4 expanded flat, C down
- Owner 10:20 AZ: B topped 06:30 AZ at 7439 (feed 7438.25, priceToConfirm). Anchor `submicro-w4-b-high` (role `submicro.w4.b.high`, EXPANDED_FLAT, scenario 1 chosen) from 17:25Z; before that, cards, touches and transitions are byte-identical (tested against the pre-A16 file).
- Rule fix: flat B may exceed the A start up to 1.618 x A (7457.75); zigzag B below the A start (generic `w4BRuleError`). The 06:30 close above 7428.25 no longer breaks scenario 1 under the flat label.
- C-down Fibs 7390.50 / 7377.50 / 7361.00 / 7342.75 (closed-bar lows after the B bar); confluence 7350.00 / 7359.25 / 7378.50. Option B NOT CHOSEN. Next: W5 projection after the owner confirms the C low.
- Rules: overlap 7340.50 kept; new flat-invalid 7457.75 (COUNT_INVALID, owner decides) replaces the 7428.25 W3-extending rule; owner REJECT of `submicro-w3-extending-20261202@2026-12-02T13:30:00.000Z` recorded via the decision script (decidedAtUtc 17:25Z).
- Tests: new `engine22SubmicroW4FlatA16.test.js`; `engine22*` same 9 failures as main; Engine 6 permission identical.

## 2026-12-02 — Engine 22 Wave Reader: A17 Submicro chart nodes for the expanded flat
- Working-wave nodes (Submicro), from the owner B anchor's publish time 17:25Z: W4 (a) Low 7380.50 (00:10 AZ) and W4 (b) High 7438.25 (06:30 AZ, "owner said 7439"), model `engine22.ownerNov29LowerDegreeResearch.v1.submicro.w4ExpandedFlat`; journal contract kept (RESEARCH_ONLY, waveCompletionConfirmed false). The (a) label only exists once the owner chose the flat (no lookahead into 11:55-17:25Z).
- New `levelLines` on the Submicro section (display only): C targets 7390.50 / 7377.50 / 7361.00 / 7342.75 (status from the A8 touch layer), hard floor 7340.50, flat invalid 7457.75; label "W4 expanded flat — C down". Earlier slices byte-identical; Engine 6 permission identical.
- PR CI not triggering repo-wide: workflow test commands run locally (same results as main; journal's 4 failures are pre-existing on main).

## 2026-12-02 — Engine 3 Builder: v7 rebuild in shadow (#511, draft PR #513)
- Built Engine 3 v7 per `docs/engines/ENGINE3_REBUILD_SPEC.md` (branch `engine3-v7-rebuild-20261202`): `services/core/logic/engine3/v7/` location, visit, zoneState (with session zone memory, rule 23), evidence, decision (sirens, Engine 22 context), entryChecks (rule 25 entry timing), `engine3V7Config.js` (every value labelled), `runEngine3V7.js` (spec §5 record, reason names the deciding part). Rule-to-file map: `v7/README.md`.
- Wire-up: one guarded block in `buildStrategySnapshot.js` publishes `confluence.context.reaction.engine3V7` after Engine 4 and B1; kill switch `ENGINE3_V7_SHADOW_ENABLED`; no network; nothing consumes it. Engine 22 read from the in-process wave strategy; Engine 18 interface + TODO.
- Tests: `tests/engine3V7.test.js` (synthetic; every spec §7 row incl. Dec 2 Case 001 both shorts, symmetry, no-lookahead, same-candle-twice, never-throw, health, consumers-ignore-v7). CI: `engine3-v7-shadow.yml`. Related suites (engine3/4/6/26/12, trader view, investigator, strategy): same failure set as main.
- Waits on: Sentinel review of the exact SHA, ChatGPT Engine 3 audit, Zone Lab replay of saved days, owner decisions (spec §9) and the interpretations listed in `v7/README.md`. No merge/deploy by Builder.

## 2026-12-02 — Engine 3 Builder: v7 live fixes (first real snapshot 12:46 AZ)
- Bug 1: `location.price` null (diagnostic 1m bars carry no forming bar; v7 was given no price) → WAIT "outside the band" while ES was inside. Fix: the snapshot passes the in-process price chain (engine1 current price → Engine 26 candidate/handoff currentPrice → marketMeter 10m forming/close); v7 falls back to the last completed 1m close (≤ 2 min); no price = WAIT + health warning `NO_AS_OF_PRICE`, unscoreable, never "outside", nothing cleared.
- Bug 2: zone memory started at deploy. Fix: the snapshot passes `marketMeter.layers.emaPosture.tenMinute.bars` (~20 h); v7 seeds / back-fills 10m zone memory from the session open (completed bars only, each bar once). New `zone.memory` summary per level. Replay check on the 12:46 snapshot (read-only, not committed): price 7424.5 INSIDE / BOTTOM_HALF; midline 7432.75 defended 6x by sellers since 06:30 AZ.
- Tests: `tests/engine3V7LiveFix.test.js` (real snapshot shape, cold start mid-session). Waits on Sentinel + owner merge OK.

## 2026-12-02 — Engine 3 Builder: v7 go-live switch (owner 13:12 AZ "turn new system on now")
- Branch `engine3-v7-golive-20261202`: flag `ENGINE3_V7_LIVE_ENABLED` (Render env var, default OFF). OFF = Engine 6 permission identical (same object). ON = Engine 6 PAPER approval only on v7 LONG/SHORT + entryOk yes + held ≥ 2 cycles + price in zone/15% band + Engine 4 relVol ≥ 1.0 on 2 consecutive completed 5m bars in v7's direction (§7.6/§7.7). v5 and the old Engine 4 fast lane cannot approve while ON. Fail closed (v7 missing/error/unhealthy/NO_AS_OF_PRICE/stale → no approval, health warning, no v5 fallback). Engine 8/9 untouched.
- New `services/core/logic/engine6/engine3V7LiveGate.js`; two small hooks in `buildStrategySnapshot.js` (gate after v7; Engine 6 wrap). Tests `tests/engine3V7Live.test.js` (synthetic, real snapshot shape). Related suites: same failure set as main.
- Sentinel PASS-WITH-NITS, fixes: Trader View moved to its own PR (branch `engine3-v7-traderview-20261202`); the gate also requires the call's Engine 26 candidate (v7 now publishes a `call` block frozen at the call); `[E3 V7 LIVE WARNING]` max 1/min; Engine 4 reading is a config option (`engine4Mode`, OWNER-OPEN, default last 2 completed 5m bars; spec reading = reaction bar + next). Owner to pick the Engine 4 reading.
- Waits on: Sentinel on the exact SHA, owner merge OK, then the owner sets `ENGINE3_V7_LIVE_ENABLED=yes` in Render (rollback: `no`). Builder changed no env var and deployed nothing.


## 2026-12-02 — Engine 3 Builder: v7 revision R1 (final), SHADOW (branch `engine3-v7-r1-20261202`)
- Owner "program this" (15:18 AZ). Agreed by the owner, the Lead and Engine 3D (#446 7359234999 / 7360023056 / 7360078103).
- Path B redesigned (no pivot; 5m + 2 new 1m bars, or an exceptional 2+ 1m run; fast-arrival block lifts once control holds beyond the midline). Engine 22 grade only (chop no longer reads it; rule 17 trend = Engine 22 Submicro, +1/-1/0). New `structure.js` = the v5 ladder (HH/HL/LH/LL, closes, range, overlap, wicks, weakening opposition, de-duplicated control, EMA10 travel as context); coverage map in `v7/README.md`. Rule 7 weakening vs invalidation, four views published apart. Near-midline A++ (% of width, EXACT/NEAR tags) + contested-midline read. Rule 3 defense quality (research hypothesis). EMA10 out of entry checks. New `fibSiren.js` (Engine 22 C targets x owner zone, in-process). Siren filter (a) two-sided midline (research, ON in shadow); filter (b) withdrawn by the Lead.
- 5m midline pivots added after 10m (priority 10m): without them the Nov 30 08:30 exact pullback was missed at 3-4 min cadence.
- Version `engine3.v7.shadow.v3`: state file cold-starts once (zone memory re-seeds from the 10m layer).
- Tests: new `tests/engine3V7R1.test.js` (20); v7 suites 99/99; related suites: no new failures vs main.
- Side task: PR #518 (`engine6-v7-gate-blockers-20261202`) carries Sentinel's 3 dropped live-switch protections.
- Waits on: Sentinel on the exact SHA, owner decisions in the PR. No merge/deploy by Builder. Note: if `ENGINE3_V7_LIVE_ENABLED` is ON after a merge, R1 changes live PAPER behaviour.
## 2026-12-02 — Engine 3 Zone Reader: pattern library + Case 001 (owner read)
- Created `docs/engine3/zone-reader/PATTERN_LIBRARY.md`: format header, P1 (defended midline + wave end = A++, sirens), P2 (second-chance retest of a defended level), Case 001 (Dec 2, NEG 7,420.25–7,445.25, B high 7,438, two missed shorts, Engine 3 LONG ~07:52). Status OWNER READ; no market data pulled during market hours.
- Owner answered the 4 questions (10:28 AZ): A low = 7,380.50 anchor; 07:50 bar (completes 08:00) = second-short trigger; trade 1 = late; entry = open of 2nd red candle after the rejection, stop 7,440.25. Sentinel PASS-WITH-NITS on 3282639; nits 1-7 fixed (bar-open-time convention, Short 1 = ~41 pts, Engine 22 hindsight marked unknown, owner-rule tags).
- Next: after 15:00 AZ verify times/prices, Engine 22 live state, MFE/MAE in R from Daily Trade Review + Replay, one request at a time; Sentinel re-review of the new head.
- 12/02 after close (Reader data pass, one request at a time: Daily Trade Review, Replay times, snapshots 14:58 and 07:01; nothing committed):
  - Case 001 verified. Short 1 (07:00 open 7,432.25, stop 7,440.25): MFE 4.9R, MAE 0.75R. Short 2 (08:00 open 7,424.5): MFE 1.8R, MAE 0.37R. Neither stopped.
  - Live Engine 22 at 07:01 had the W4 ABC marked broken (06:30 close above 7,428.25) and W3 extending proposed. The owner chose the expanded flat at 10:25 (A16). P1 rule 1 is under review (owner Q10).
  - The 08:26 paper SHORT was approved out of zone. Its journal entry 7,432.75 was not a market price at 08:26 (bar range ~7,396–7,415.5); flagged for the Lead and Engine 28.
  - Case 002: midday balance resolved down. The 13:50 bar broke the bottom edge on the heaviest 10m volume of the day. Before the break, bounces shrank and highs stepped down; probes did not get deeper.
  - Waits on the owner: Q9, Q10 (Q8 answered 15:10 AZ: wave C still in progress, down). Sentinel re-review of PR #509 head.
- 12/02 Sentinel PASS WITH FIXES on ce3db80, fixed:
  - stop basis labelled (case stop vs locked Strategy 1 stop 7,464: Short 1 1.24R, Short 2 0.72R);
  - close AT a level = hold for the defenders (the v7 rule), so the 06:30 wick counts;
  - live 2nd-candle entry defined on completed bars;
  - spec glosses; P2 return bar about 35.5 pts; Case 002 highs compressed.

## 2026-12-02 — Engine 3 Zone Reader: saved-days study Nov 24 – Dec 1 (stacked on PR #509)
- Off-hours, one request at a time, no errors: Daily Trade Review + times + 1 late snapshot per day (Nov 24, 25, 26, 27, 30, Dec 1), plus 8 snapshots at swing ends for the Engine 22 fibs. Working data in /tmp only.
- New `docs/engine3/zone-reader/cases/STUDY_2026-11-24_to_2026-12-01.md`: visit reads, siren tally, fib + zone confluence count, paper-fill finding.
- Library:
  - P3 midline pullback that holds (count 3, Nov 30).
  - 5 candidates.
  - P1 tally: 7 zone-memory sirens, 2 won / 5 stopped. Uncontested with no opposite-edge sweep: 2/2.
- Fib + zone (11 swing ends): fib+zone 1, lone zone 6, live lone fib 0, stale fib 1, neither 3.
- Finding: the three filled paper trades (Nov 30, Dec 1, Dec 2) all record the zone midline as the entry price at the approval time.
- Next: Sentinel review; owner on refinements (a)/(b), the P3 tolerance, Q9 and Q10.
- 12/02 Sentinel #517 PASS WITH FIXES, fixed:
  - live zones used everywhere: the Nov 24 zone was 7,138–7,210.75 until 06:48; intraday zone changes are listed;
  - siren #3 has no opposite-edge sweep, the sweep-cancels candidate is withdrawn, fib row 1 is "inside zone only";
  - the 2/2 is stated as in-sample; out of sample the siren is 0 of 5 (1 of 5 on the locked stop);
  - rejection bars listed; #2 entry explained; locked-stop results added; P3 live-entry and locked-stop R.

## 2026-12-02 — Engine 22 Wave Reader: A18 every corrective leg subdivides (#524)
- Rulebook Part B now in the repo: `docs/engine22/WAVE_RULES.md`, linked from ENGINE22.md, WAVE_READ_PLAYBOOK.md ("read first") and every `.claude/agents/engine22-*.md`; owner rule 12/02 in OWNER_DECISIONS.md.
- New `services/core/logic/engine22/legs/buildCorrectionInnerLegsV1.js` (generic: any degree, W2/W4, down or up correction), called from the A14 transition path: `legs.{A,B,C}` (inner a / b / c, inner c targets, clusters ≤ 3 pts, statuses) and `correctionEnd` (BLOCKED / NOT_MET / PROPOSED_NEEDS_OWNER_CONFIRM; card proposal only, owner confirms the C low). A15 auto B-high C targets wait for B's inner c. wave-read-inputs carries `legs` / `correctionEnd`. Armed from 2026-12-03T00:00Z (earlier views byte-identical).
- Synthetic 12/02 replay: at the 10:50 AZ inner b 7437.25 the plain turn-up test is MET but the W4-complete proposal is BLOCKED (C inner pattern incomplete, C 45.25 < A 47.75); B's inner b (7405 after 7423.75) never reads as C. Inner c 7392.00 / 7379.75 / 7364.00 vs C 7390.50 / 7377.50 / 7361.00.
- Tests: `engine22InnerLegsA18.test.js` (11); `engine22*` same 9 failures as main; Engine 6 permission identical. Sentinel PASS WITH FIXES: F1 inner pivots now persist as point-in-time checkpoints (`<transition store>-inner-legs.json`), so legs stay readable after the window slides past the leg start; proposal label follows direction. No W4-end Pushover/Action plumbing yet.

## 2026-12-02 — Engine 22 developer: Wave Analyst eyes (#520)
- wave-read-inputs gains `bars.oneHour` (closed 1h from closed 10m, open carried), `priceAction` (wick swings HH/LH/HL/LL with a sequence line, per-bar wick ratios + close location for 10m/1h, Engine 26 zone position, nearest Fib level, owner key lines: B high / hard floor / invalidation) and `engine18Levels` (read-only from the Engine 18 level record on the server disk, latest record at or before the snapshot, max 10 min old; flipped, swept counts; `defendedCount` null because level record v1 drops defense history). Trimming: the new sections shrink, become TRIMMED stubs, then are removed before any existing section is cut, so existing sections trim exactly as on main. 1h swings use full hours only (Sentinel #522 fix). Event ids and cursor unchanged (also checked against main on a saved snapshot, not committed).
- New `services/core/scripts/engine22DrawWaveReadChart.py` (`python3 -I`, matplotlib): 10m + 1h candles, zone band/midline, Fibs (green = touched), owner anchors, B high / floor / invalidation, Engine 18 levels, swing labels. Playbook: draw it every run and look at it with Read before writing; worked example 2 = the 12/02 "C inner b" lesson (weigh price action against the owner count, say when it leans away, never change the count).
- Tests: `engine22WaveAnalystEyes.test.js` (synthetic); `engine22*` same 9 failures as main; Engine 6 permission identical. Next: Navigator updates the scheduled-task prompts after merge.

## 2026-12-02 — Engine 22 Scorer: A2 Fib level scorer (#455)
- New research module `services/core/logic/engine22/scorer/` (published levels from the card builder, point in time, minute resolution; touch / reversal / MFE-MAE on closed 10m bars; seeded random-ratio baseline; owner confluence rule vs NEG zone midlines from the zone file's git history; append-only JSONL ledger `ENGINE22_FIB_SCORE_LEDGER_PATH`, default `/var/data/replay/engine22-fib-score-ledger.jsonl`). Script `services/core/scripts/engine22FibScorecard.js` prints the scorecard. Nothing in production imports it; Engine 6 untouched.
- First numbers (live 10m endpoint, 14 days, bars not committed): 44 final levels, 4 touched while their map was valid (3 from one Submicro B leg), reversal 2/4 (4/6 if scenario decider breaks are ignored; B-up broken by the 13:40Z close 7432.75); Fib vs random touch 0.070 vs 0.076, reversal 0.67 (n=3) vs 0.49 (p=0.32). Publish = owner decision time; production showed A12/A14/A15/A16 only at merge (22:11Z / 04:32Z / 12:48Z / 18:01Z).
- Sentinel PASS WITH FIXES @5f11aa7, fixed: decider-broken maps dropped (both ways reported), left-censored levels dropped so ledger ids do not depend on --from, controls as separate records re-evaluated until final, reference close at the level, dry-run wording, actions pinned by SHA. Confluence: 0 resolved cases; owner example 7430.75 was published (21:30Z) after the W3 top (20:40Z), so not scorable forward. Report: `docs/engine22/SCORER_REPORT.md`. NOT CALIBRATED.
- Tests: new `engine22FibScorerA2.test.js` (18, synthetic); `engine22*` same 9 failures as main.
- Waits on: reviewer verdict; owner OK to run on the stored archive (Render disk); owner choice 10m vs 5m bars for the reversal rule; confirm 50 resolved confluence cases as the minimum.

## 2026-12-02 — Engine 22 Recorder: A7 Master Sheet sync plan (#450)
- `scripts/engine22SheetRowsFromAnchors.js --dry-run --existing <sheet-rows.json>`: one deterministic append plan for anchors, owner decisions (`policyDecisions`) and rule changes (`transitionRules`, phases ARMED/REPLACED/CONFIRMED/REJECTED). Column F `UNVERIFIED / <STATUS> ·`, dedupe tokens `decision <id>` / `rule <id> <PHASE>`; pre-A7 hand rows in `data/engine22/sheet-sync-ledger.json`. Accepts Sheets connector `get_values` output as-is. Fail closed: no Sheet read = no rows; unread tab = withheld.
- Live Sheet read 2026-12-02 (read-only): 0 rows to append (Sheet in sync). 5 team/process decisions have no degree tab (`unrouted`).
- Docs + scheduled-task prompt: `docs/engine22/SHEET_SYNC.md`. GitHub Action alternative described only (needs a service-account secret, owner OK).
- Tests `engine22SheetSyncA7.test.js` (21; Sentinel HOLD fixes: bad tab reads rejected and withheld, undated items never pass `--since`, workflow pinned + read-only). `engine22*`: same 9 failures as main. No runtime file changed (Engine 6 untouched).
- Next: Navigator creates the scheduled task after merge.

## 2026-12-02 — Atlas: Journal (Engine 10) design written down
- Frontend #270 merged (today running total, per-day averages, scroll fix). New `docs/engines/ENGINE10.md` documents the journal layout, how each number is built, the owner's locked rules (tracked + owner-adjusted trades count) and the 100vh gotcha.
## 2026-12-02 — Engine 22 Wave Reader: A5 fix the 9 old failing `engine22*` tests (issue #527)
- 8 stale expectations, updated with citations: owner commit 9df61275d0 (11/16, selection revision 6 → 7, Micro = `ownerMicroAbcDownNov16Research`) explains MicroCDownOct31Working, RealOwnerStrategyNodeFeedV1, WaveHistoryJournalV1 (3) and WaveHistoryWorkbookV1. The journal/workbook revision and corruption checks now edit the selected Micro model (same assertions, no contract weakened). Owner commit f26a703654 (11/16, Nov 9 Micro model display:false) explains PublishedWorkingNodeRevisionsV1 (2): the W2 anchor is read from that model, which is still published and journaled.
- 1 real bug: `v3/buildOwnerBootstrap.js` could not parse the owner's "YYYY-MM-DD HH:MM AZ" mark times (format since 91fa702414, 11/10), so V3 shadow Primary/Intermediate `sequenceDirection` was null. Fixed (AZ = UTC-7; other formats unchanged; anchor times not rewritten). Shadow only; Engine 6 permission identical (tested).
- Tests: `engine22*` 656/656 (was 645/654). Engine 6 / strategy-snapshot suites: same failure set as main.
- Open for owner: pre-Nov-16 Replay reports selection revision 7 because revision 6 was replaced in place (by design in #380); see PR.

## 2026-12-02 — Engine 22 Recorder: contract roll ESZ6 → ESH7 (#525)
- Read first: the Engine 26 manual-zone adapter (`ES_ROLL_ADJUSTMENT_POINTS`, the ESU26 → ESZ26 owner-zone spread), `ES_ROLL_WINDOWS` in wave-read-inputs (no coefficient), the futures OHLC resolver (env override, else nearest settlement). No shared ESZ6 → ESH7 roll table or coefficient exists in the repo; the Engine 11 rollover proposal is not in the repo (D4 as relayed by the Engine 22 lead).
- Built (branch `engine22-contract-roll-20261202`): `sourceContract: "ESZ6"` on every anchor, fail-closed; `contractRoll` config in `owner-anchors.json` (display switch 2026-12-13T23:00Z PENDING_OWNER, coefficient null PENDING_OWNER, translation OFF); new `logic/engine22/roll/contractRollV1.js` (bar-contract resolver, CONTRACT_MISMATCH guard for the A8 touch and A11 kill-rule layers, Micro/Submicro display translation labelled "translated from ESZ6 by +X.XX"); wave-read-inputs `contract` adds bar/anchor contracts; confirm Action stamps `sourceContract` on new anchors; Sheet rows show the contract.
- Before the switch the wavelength is byte-identical (tested against the pre-PR wiring at three times before the switch). Engine 6 advisory + permission byte-identical with and without the roll fields.
- Tests: new `engine22ContractRollEsz6Esh7.test.js` (12, synthetic bars spanning the switch); `engine22*` 666 tests, the same 9 failures as main by name. Fixture `engine22OwnerAnchorsMainF6e885f.json` gained the roll fields (prices unchanged).
- Sentinel #529 PASS WITH FIXES, fixed: workflow `contents: read` + pinned action SHAs; MES override codes map to the same ES month (MESZ26 → ESZ6, MESH27 → ESH7); `ESZ16` rejected; wave-read guard status matches the snapshot (CONTRACT_MISMATCH).
- Owner decisions open: (1) coefficient value + source (e.g. same-minute ESH7 − ESZ6 spread at the switch); (2) display switch time; (3) when to set `ES_CONTRACT_OVERRIDE=ESH7` in Render (feed stays ESZ6 until Dec 18 otherwise); (4) ESH7 kill rules after the roll (ESZ6 rules pause on CONTRACT_MISMATCH). Frontend card follow-up: show `displayPrice`, `contractRoll.label`, `contractGuard.label`.

## 2026-12-02 — Engine 3 Builder: v7 R2 (owner order, SHADOW, branch `engine3-v7-r2-20261202`)
- Removed the zone-broken concept (intact/swept/broken, rule 5, BREAK_RETEST, rule 6 rejected-push block, zone-break and failed-breakout cancels; sweep = evidence only) and `CAPITULATION_SPIKE_ENDS_ENTRIES`.
- Midline memory decides direction: 10m 3+ defences = bias, next hold/rejection bar = the call, opposite side forbidden until a 10m close beyond the ±0.5 pt band that the next 10m bar holds; contested only after such a flip. Arrival per approach (30 min, measured from the approach-side extreme, reason names the side). Visit ends on live price (2 completed 1m closes outside). Rule 10 midline chop blocks new paths and entries.
- Real-bar replay Nov 30-Dec 2 (local only, not committed), 3-min: calls 26→27, flips 6→4, wrong30 13→11, A++ missed 7/8→4/8; 1-min: wrong30 16→14, A++ missed 6/8→3/8. Degraded days: calls 11→21, wrong30 3→9 (cost). Dec 1 top-edge retests from BREAK_RETEST mostly lost (cost).
- Tests: new `tests/engine3V7R2.test.js` + `engine3V7R2.fixtures.js` (Dec 2 day shape, sanitized); old R1 tests rewritten for the removed rules; related suites: 0 new failures vs main (Engine 3/4 ordering test fixed: it failed on main since #518).
- Waits on: Sentinel on the exact SHA; owner decisions listed in the PR (midline chop read, 2-bar exit, equal-low response, rule 12 midline-cross restart).

## 2026-12-02 — Engine 3 Builder: v7 R3 (owner rules, SHADOW, branch `engine3-v7-r3-20261202`)
- Rule 1: momentum into an untested midline allowed; first completed-bar rejection = NEUTRAL (`FIRST_MIDLINE_REJECTION_R3`), that side off until a held 10m close beyond the band. Rule 2: A++ GO (`WAVE_END_REJECTION`) when Engine 22 has published a corrective-wave end near the midline and price is rejected there; without it repeated defense = A.
- Real bars Dec 2 (local): LONG 06:34 → NEUTRAL 06:40 → SHORT A 07:02 (as live); with the owner's B known at 06:40: SHORT A++ GO 06:51 (1m) / 06:54 (3-min). Replay headline unchanged vs main (R2). Note: the R2 "after Sentinel fixes" replay numbers reported on #534 were stale (score not rerun); main's real numbers are in the R3 PR.
- Waits on: Sentinel on the exact SHA; owner OK on the wave-end distance (25% of width) and the interpretations in `v7/README.md` "R3".

## 2026-12-02 — Engine 3 Builder: Sentinel #536 fixes (v7 R3, SHADOW, same branch)
- A++ GO / wave-end raise / C-leg trend raise need a real Engine 22 publish time <= now; a "first seen by v7" wave end is flagged `WAVE_END_UNKNOWN_PUBLISH_TIME` and stays A (no replay lookahead). Only corrective wave ends (B, C, 2, 4) give A++; next direction must be published. Rule 1: held 10m close vs rejection in one cycle ordered by bar time.
- Note for Engine 22: the live card's `w4BHigh` has no `publishFromUtc`, so live A++ GO from the in-process card stays off until Engine 22 publishes it.
- Waits on: Sentinel re-review of the new SHA; owner OK to merge.

## 2026-12-03 — Engine 22 Recorder: A7 follow-up, team/process decisions to "Start Here" (#450)
- Owner "yes to both": decisions that name no degree now go to the `Start Here` tab (A:F, append-only, token `decision <id>`); appends stay RAW. Script: `decisionTabs` / `START_HERE_TAB`; `unrouted` now only for rules without a degree.
- Live Start Here read (8 rows, read-only) added to the Sheet copy fixture; on that copy the plan puts the 5 team/process decisions at Start Here rows 9-13. Start Here not read = withheld (fail closed).
- SHEET_SYNC.md: Start Here added to the reads (failed/empty read = tab left out, never substituted); step 5 checks `updatedRange` vs `expectedRow`. Sentinel fixes: empty read rejected (`EMPTY_READ`). Tests: A7 suite 25 pass; `engine22*` 0 failures (same as main now).
## 2026-12-02 — Engine 3 Builder: owner §8 near-zone buffer min 2 pts (branch `engine3-zone-buffer-min2-20261202`)
- Owner rule (22:05 AZ): buffer = max(15% of width, 2.0 pts), approach side only; far side and stops/targets keep the real zone lines.
- One helper `zoneBufferPoints()` (`logic/engine3/v7/zoneBuffer.js`) now feeds v7 location + fib siren (`location.bandMinPoints: 2.0`, OWNER_LOCKED), B1 episode tracker (`zone.approachToleranceMinPoints`), Engine 26 near-zone V1 `nearZoneGeometry` (flag-off golden unchanged), and through v7 location the Engine 6 v7 live gate. Midline half-band unchanged. Zone Lab's research tolerance sweep left as is.
- Tests: new `tests/engine3V7ZoneBuffer.test.js` (13, synthetic: 6/13.33/39/73-pt zones, approach side only, Nov 30 04:00 / Nov 25 08:01 / Nov 24 07:52 stay blocked). v7 219/219, B1 132/132, Engine 26 105/105; whole repo: same failure set as before.
- Branched from PR #536 head 9fff5d30: rebase onto main after #536 merges. Comment posted on #507 (Engine 26 alarm V2) to apply the same helper.
- Waits on: Sentinel on the exact SHA; owner OK to merge (with `ENGINE3_V7_LIVE_ENABLED` ON this widens the Engine 6 v7 gate on thin zones).
- Sentinel #539 fix: v7 was widening BOTH sides. Now approach side only: `inZoneOrApproachBand()` in location (alarm + `priceInZoneOrBand`, which the Engine 6 v7 gate reads), visit start/exit, evidence re-approach, decision wave-end-at-zone, Engine 18 context. Approach side stored on the visit (`bufferSide`), fixed per visit. New tests: far edge 1.5 pts out = outside, approach side 1.5 = in band, UNKNOWN = no band, side fixed during a visit, far-edge wick that closes back inside keeps the visit, gate reads it. All R1/R2/R3 real cases unchanged.
- Sentinel #539 re-review fix: a visit that starts in the same cycle a SESSION_GAP ended the old one re-reads its buffer side from completed 10m closes as of its start (no lookahead); runner re-reads location with the new side. Evidence edge retest now keys on bufferSide (no test result changed). +1 test.

## 2026-12-03 — Engine 18 live: session rollover, 3-day profile, WATCH lines
- Backend #540 (probe branch, deployed on srv-dbue1kgjo6nc739qfkq0): time-based session rollover at the 16:00 MST open (works without a reconnect); `profile3d` (last 3 sessions) next to the session `profile`; warm start covers 3 sessions; `watchLines` = nearest owner zone edge below/above price when no drawn line on that side (untested, not proof); prior-session map lines flagged; detector APPROACHING clears (LEFT) when price walks > 10 pts away (fixed B showing APPROACHING ~50 pts away).
- Frontend Frye-Dashboard #272: Liquidity Map submenu "Volume profile: Session (default) / 3-day"; WATCH lines; "prior session" label suffix.
- Live check 05:58 MST: session start Dec 2 16:00 MST; session POC 7389 / VAH 7425 / VAL 7354 (this session; the earlier status field `warm.sessionStart` was only the warm-start anchor); 3-day POC 7415; WATCH 7205.75 (zone top) below price; B 7374.5 SWEPT_AND_HELD.

## 2026-12-03 — Engine 3 Lead: #539 merged; Engine 4 v8 PR opened
- Merged #536 (v7 R3) at 22:43 Dec 2 and #539 (owner §8 buffer = max(15% width, 2 pts), approach side only) at ~06:05 Dec 3, both after Sentinel PASS on the exact SHA, owner "merge ###".
- Opened the Engine 4 v8 PR from the Engine 4 Lead's patch (claude.ai Project doc claude/ENGINE4_V8_PR.md), adapted to #539: v8's location/visit now pass bars10m + the prior visit like runEngine3V7, so Engine 4 uses the same approach-side buffer and per-visit buffer side as v7 (new test). engine4V8 added to the engine3-v7-shadow CI workflow.
- Zone Lab traced Dec 2 16:50 miss (#446 comment 7369432488): v7 R1 called LONG 16:52/16:55 at the C low, then cancelled at 16:58 (anchor break, rule 20). Fixes proposed, waiting on the owner.
- Next: Sentinel on the v8 SHA; owner "merge ###". Zone Lab tracing the Dec 3 overnight short (owner: why no SHORT after the 7,350 midline break).
## 2026-12-03 — Builder: Engine 3 v7 price feed guard (Engine 3 half of the Dec 3 feed incident, branch `engine3-v7-price-feed-guard-20261203`)
- Feed half = Engine 11 #545 (merged). #543 (my combined PR) superseded by the split; owner direction: Engine 11 owns provider / route / shelves / streamer.
- v7 checks the snapshot price against the 1m bars (Sentinel #543 advice): with a forming 1m bar it must lie inside the forming bar + last-2-min completed 1m high/low +/- 1.0 pt (`input.priceRangeTolerancePoints`); without one, within 10.0 pts of the last completed 1m close <= 2 min old (`input.priceMismatchMaxPoints`); both PRE_REGISTERED. Fail = v7 uses the 1m close, warning `PRICE_FEED_MISMATCH` (unscoreable); never starts/keeps a visit. No fresh 1m bar = price kept, `priceNotes: ["PRICE_FEED_UNCHECKED"]` (informational). Null price (Engine 11 fail-closed) = unchanged fallbacks.
- Engine 6 v7 live gate: blocker `ENGINE3_V7_PRICE_FEED_MISMATCH` when the record carries the flag.
- Tests: new `engine3V7PriceFeedGuard.test.js` 10/10; v7 CI set 226/226 unchanged; all v7/live-gate suites 152/152.
- Owner locked: roll to March Sun Dec 13 16:00 Phoenix (`ES_CONTRACT_OVERRIDE=ESH7`).
- Waits on: Sentinel on the exact SHA; owner OK to merge.
- Sentinel #546 fixes: invalid forming 1m bar ignored; inside the forming range the price must also be within 10.0 pts of the forming close (one bad print can no longer widen it); Engine 6 v7 gate also blocks on `PRICE_FEED_UNCHECKED` (`ENGINE3_V7_PRICE_FEED_UNCHECKED`), still not a v7 warning. Guard tests 13/13, v7 CI set 226/226, v7/live-gate suites 155/155.

## 2026-12-03 — Engine 3 Builder: v7 R4 owner midline rules (branch `engine3-v7-r4-20261203`)
- Context: the owner turned `ENGINE3_V7_LIVE_ENABLED` ON (PAPER) at 07:55 AZ Dec 3, so v7 now drives Engine 6 PAPER approvals. R4 needs Sentinel on the exact SHA + a Zone Lab replay of saved days + owner OK before merge.
- Seven rules (rules doc §4 / §10, OWNER_LOCKED), each with a switch in `engine3V7Config.js` (`r4`); new file `logic/engine3/v7/midlineR4.js`: (1) held 10m midline break = that side's call (zone edge = first target); (2) while it stands only a 10m close back across cancels; (3) 5m midline-chop count restarts after it; (4) no anchor cancel inside a fib SIREN band, cancel only on a 5m close beyond the band floor; (5) fib-band reclaim GO; (6) midline owner: the far-edge defense is the target, not evidence; (7) sweep -> first held midline pullback -> 2nd candle, using the zone episode so a late visit start still works.
- Misses: Dec 3 04:50 SHORT (rules 1-3), Dec 2 C-low LONG (4-5), Dec 3 07:00 LONG (6-7). Synthetic fixtures `tests/engine3V7R4.fixtures.js`; `tests/engine3V7R4.test.js` 11 tests (every minute + 3/4-min production cadence + mirrors; misses reproduced with the rules off). Existing v7 CI set unchanged and green (248 -> 259 with R4). State version unchanged (no cold start); records carry `revision: "R4"`.
- Open for Lead/owner (see `v7/README.md` "R4"): rule 2 keeps genuine-opposing-control / rule 19 cancels; rule 6 is narrow (edge defense only); breaks out of an established midline chop give no call; rule 16 still blocks a §10 SHORT near the bottom it targets; price-guard PR #546 not merged yet (checked compatible).
- Sentinel #549 (PASS WITH FIXES, comment 7383193696) fixed on the same branch: rule 1 / 7 calls must be fresh (hold bar = latest completed 10m bar; rule 7 go candle <= 3 10m bars old); a cancelled break never calls again; siren memory cleared on an Engine 22 count kill / band invalidation and the rule 4 guard only for calls made in or above the band; rule 1 "held" = hold close beyond the band (as R3); failed reclaim (5m close back inside the zone) cancels; chop reset only while the break stands. R4 suite 11 -> 18 tests; all R4 switches off = main (11,452 evaluations). Waits on Sentinel re-check of the new SHA.

## 2026-12-03 — Engine 3 Builder: Trader View linked to Engine 3 v7 / Engine 4 v8 (preview, owner 09:42 AZ "link up the new panel")
- Backend branch `engine3-v7-traderview-link-20261203`: new `services/core/logic/traderView/engine3V7Cards.js`; `buildTraderView.js` uses it only while v7 is live (Engine 6 `paper.engine3Source = "v7"` or the v7 live gate on the snapshot). Engine 3 card = v7 (call, grade, entry OK + main reason, price, zone, distance to midline / edge, who holds the midline, siren, plan entry/stop/1st target, held cycles, path, Submicro); Engine 4 card = v8 (side + state, named read, bars in "x times normal", vs Engine 3, Submicro); Engine 6 card = v7 gate result with blockers in words (main reason first); checklist steps read v7/v8; headline price + active zone = v7's (feed-checked). v5 and old Engine 4 kept under "Show old Engine 3 (v5)" / "Show old Engine 4"; raw codes only under "Show details". v7 OFF = view unchanged (test).
- Frontend branch `trader-view-e3v7-link-20261203` (Frye-Dashboard): versioned card titles, old-engine toggles, top-bar zone from `activeZone`, `?mock=v7` synthetic preview fixture. Layout unchanged.
- Tests: backend traderView 45/45 before and after (it passes on main now) + new `traderViewV7.test.js` 11/11; frontend traderView 16 -> 18/18. Display only, no engine/env change.
- Preview: screenshots from a synthetic snapshot (3 scenarios). The Render preview site deploys `trader-view-v1`, an old branch that diverged from main; not pushed (would need a force push) — owner/Lead decide.
- Waits on: Sentinel review of both SHAs, owner OK of the preview, then merge (frontend + backend together). No merge/deploy by Builder.
## 2026-12-03 — Engine 26 Manager (Claude): 26A location alarm v3 (branch `engine26-location-v3-20261203`)
- Owner priority: 26A location alarm for PAPER first; no 26B, no legacy cleanup. Reviewer/manager for the rewrite: ChatGPT Engine 26A teammate.
- New `engine26ALocation.js` (pure) + `engine26ALegacyAdapter.js`, flag `ENGINE26_LOCATION_V3` (default OFF; flag off = legacy builder unchanged). Folds in PR #507; uses Engine 3 v7 `zoneBuffer.js` (max(15%, 2 pts), approach side only). Visit id from bars + previous cycle. See `docs/engines/ENGINE26.md`.
- Tests `engine26ALocationV3.test.js` 19/19; 4 snapshot wiring tests updated to the new call line. Replays on Engine 12 snapshots (read-only, data not committed): Dec 3 morning and Dec 1–2 pass; controls stay outside the buffer on price, but Dec 2 23:01 and Nov 25 08:01 keep the alarm via a 10m wick unless the wick close rule is on (Engine 6 v7 live gate blocks them on price either way).
- Waits on: reviewer + Sentinel on the exact SHA; owner decisions (wick rule, overlaps); owner OK to merge and to flip the flag. Close #507 when this replaces it.
- Reviewer (ChatGPT Engine 26A manager) on 74983b0: one blocker, fixed in 8e212c4. A same-bar overlap now leaves the legacy single-zone fields unresolved (fail closed), and no synthetic zone is created. Tests 20/20. Reviewer recommends turning the wick-close rule ON; that waits on the owner.
- Found while rebasing: main cannot boot after #553 (duplicate `buildParticipationV8`, Render deploy `update_failed`, production still on #552). One-line fix in PR #558; it needs the owner's OK before merging. #554 must not deploy before #558.

### 2026-12-03 (pm) — Engine 18: zone feed live + shadow midline-rejection siren
- Live: zone feed + two-stage siren (#556 worker, #557 main, #278 chart); Pushover on. Main had been crash-looping since #552/#553 (fixed by #558/#559).
- Owner case at 10:50 (NEG 7420.25-7445.25): siren silent (no sweep), map missed the 7432.75 seller wall, no exit alert. Built in shadow: midline-rejection siren, ZONE_EXIT, absorption wall line, midlineFirst for Engine 22 (#560 worker, main push labels in this PR).
- Next: replay more midline visits; Engines 3/4 start shadow logging; 18D final check on #415 (resting size / HUGE); Dec 13 roll prep.

## 2026-12-03 — Engine 22 Wave Reader: Submicro W5 UP, W4 low 7318.00 (owner recount, DIAGONAL) (#538, FE #271)
- Owner 12/02 20:49 / 21:57 AZ: W4 complete at 7376.00 (anchor `submicro-w4-low-7376`, from 03:49Z). It failed overnight (10m close 7361.25 @ 02:50 AZ = its kill; 7328.75 @ 05:00 below the W1 high).
- Owner recount 12/03 11:33 AZ: W4 low 7318.00 @ 05:15 AZ (feed 10m low 7317.75 @ 05:10, lowest wick 7315.50 @ 05:50), DIAGONAL (W4 may overlap W1, must stay above the W2 low). New slice `submicro-w4-low` from 18:33Z; 7376.00 kept as SUPERSEDED history (point in time); its kill confirmed (C extended), the overlap proposal REJECTED with resolution DIAGONAL_ACCEPTED_BY_OWNER.
- Card "SUBMICRO W5 UP — W4 COMPLETE AT 7318.00 (OWNER 12/03) — DIAGONAL": C 2.52 × A; W5 fibs from 7318 in fibLevels (7396.25 / 7420.50 / 7444.50 / 7446.00 / 7479.00 / 7479.50 / 7485.75; 0.5 × W1 rounds to 7485.75, message said 7485.50); W3 high cleared (owner-recorded feed 7432.25 / close 7429.00); cap 7522.75; kill 10m close below 7315.50 (no floor, owner recounts); no hard floor (diagonal). Inner waves: the breach line is the kill line 7315.50.
- Sheet: rows 37-39 in the A7 fixture + ledger; the 7376.00 supersede is recorded by row 39 (`recordsStatus`): accepted only when row 39 is OWNER_APPROVED, its "supersedes row N" names one of the anchor's own logged rows present in the read (38), and it is the recordsStatus row; else the SUPERSEDED row is appended (Sentinel M1, negative tests). Tests: `engine22SubmicroW5Up.test.js` (13); `engine22*` 748/748. Engine 6 permission identical; earlier slices byte-identical.

## 2026-12-03 — Engine 22 Wave Reader: Submicro W5 inner retrace (stacked on #538)
- Owner 12:20 AZ "update the retrace level so system knows when to get in"; 12:21 AZ "7432 at 11:00 was wave 1 end point". Anchor `submicro-w5-inner1-high` 7432.00 @ 11:00 AZ (feed 7432.25 @ 10:50), from 19:21Z; Sheet row 40 in the fixture + ledger.
- Generic `evaluateInnerRetraceV1` (legs module): inner 2 = retracement of inner 1 (7405.00 / 7388.50 / 7375.00 / 7361.50 / 7342.50 via the Fib engine), hard limit 7315.50; inner 4 = retracement of inner 3 (hard limit inner-1 high, DIAGONAL: inner-2 low). Owner anchors override the AUTO pivot (impulse zigzag point or a 2-bar swing pivot ≥ minSwing). Level status WATCH / TOUCHED (closed wick) / BROKEN (closed close); statuses INNER<n>_RETRACE_WATCH / _RETRACE_ZONE_ACTIVE / _COMPLETE_PROPOSED (inner a-b-c done + reversal test) / _HARD_LIMIT_BROKEN; inner-3 targets after the inner-2 low. Published from 19:20Z (earlier views unchanged).
- Outputs: card `innerRetrace`, `fibLevels.submicro.innerRetrace` (Engine 26 confluence 3.00 rule), chart lines INNER_RETRACE / INNER_TARGET / INNER_HARD_LIMIT (display only), `ownerTransitions.innerRetraceEvents` -> one Pushover per event through the A11 alert path (ENGINE22_TRANSITION_ALERTS_ENABLED off by default). Engine 6 permission identical.
- Sentinel #562 fixes: the proposed low is the reversal test's extreme (a deeper low moves the low, the inner-3 targets and the event id -> new alert); pivotSource on every chart line and confluence entry, "(AUTO)" in AUTO labels; zoneTouched (first touch at/below 0.382) apart from zonePosition (ABOVE_ZONE / IN_ZONE / BELOW_ZONE / BELOW_HARD_LIMIT, latest closed close); an AUTO inner 3 must exceed the inner-1 high.
- Tests: new `engine22W5InnerRetrace.test.js` (11); Sheet tests updated for row 40; `engine22*` 759/759. Alerts are live (flag ON in Render). FE pair: card box + lines (stacked on FE #271).

## 2026-12-03 — Engine 22 Wave Reader: HOTFIX inner retrace — owner inner anchor wins (live bug)
- Live (main 30303d3): `fibLevels.submicro.innerRetrace` showed INNER4 AUTO, inner 3 7315.50 -> 7432.25, because the impulse zigzag's AUTO points (7315.50 wick @ 12:50Z as "inner 2", 7432.25 as "inner 3") were used beside the owner inner-1 7432.00.
- Fix: owner inner anchors always win; AUTO points at or before the previous (owner) point are never used for numbering; an AUTO inner 2 must sit below inner 1 and at/above the kill line. A wick under the owner W4 low (at/above the kill line) before the inner-1 high is the W4/C extreme (`innerWaves.w4Extreme`); the zigzag starts after it, lengths from the owner W4 low 7318.00. A rejected owner inner anchor (file check or W5 checks) gives status OWNER_ANCHOR_REJECTED with `ownerAnchorRejected` reasons on the card, `ownerTransitions.innerRetraceChecks` and wave-read inputs, and no AUTO count.
- Regression `engine22InnerRetraceOwnerWins.test.js` (12/03 tape shape): INNER2, 7405.00 / 7388.50 / 7375.00 / 7361.50 / 7342.50, OWNER; before 19:21Z AUTO 7432.25 from 7318.00; fails on main, passes here. Engine 6 permission identical.

## 2026-12-03 — Engine 22 Wave Reader: owner degree recount 12/03 15:44 AZ (issue #568)
- Ladder Primary > Intermediate > Minor > Minute > Micro > Submicro. From 22:44Z: Minor 1 up from 6899; Minute (i) 6899 → 7314.25, (ii) 6982.75, (iii) up; Micro ① 7340.50, ② 7223.50, ③ 7438.25, ④ 7318.00, ⑤ up (cap below 7532.75, kill 10m close below 7315.50, end levels 7450.75 / 7532.75 / 7539.00, end zone 7508.25-7532.75); Submicro (1) 7318.00 → 7432.00, (2) 7394.25, (3) W2 extension 7437.75 … 7622.25 (top three flagged above the cap).
- Anchors: 14 SUPERSEDED from 22:44Z (earlier windows unchanged), 13 new slices; roles `minute.w1.low/high`, `minute.w2.low`, `minor.w1.low`; `micro.w4.low` may be `ownerPointOnly`. Rules: `micro-w5-below-7315-50-20261203` armed; the Micro W3 and Submicro W5 rules REPLACED. Fallback carries the same slices.
- Inner retrace stops for Submicro (card is W3 now; module kept). fibLevels micro/submicro/minute/minor; chart nodes ①-④ / (1)-(2).
- Proof: before 22:44Z cards, touches, transitions, fibLevels identical to the pre-recount file (`preRecountDoc(file)` == main's file); Engine 6 permission identical at all times. `engine22*` 776/776 (main 763/763). Sheet: against a 12/03 copy of the Master Sheet the plan appends nothing for the recount (ledger `anchors` + `loggedInSheet`).
- Older-count tests run on the pre-recount file (`tests/fixtures/engine22PreRecount20261203.js`). #567 / FE #280 paused.
- Open for the owner: Subminute in the ladder? Submicro (3) kill rule (none registered)? Minute / Minor levels (none published).
- Update (owner 12/03 16:19 AZ, from 23:19Z): Submicro (2) is a zigzag ABC (A 7392.75, B 7422.50, C down): new roles `<degree>.w2.a.low` / `.w2.b.high`; card "(2) DOWN — ABC, C IN PROGRESS" runs the A18 legs on the owner A / B; C targets 7383.25 / 7372.50 / 7359.00 / 7344.00; kill 10m close below 7318.00, early warning 7359.00; (3) levels from the C low once the correction end is proposed. 22:44Z-23:19Z unchanged. Sentinel #569 / #281 fixes folded in (7318.00 kill on the 22:44Z count, W3-end suppressed on a broken count, wave marks, row 32 reference, node kill label; FE strips). `engine22*` 781/781.
- Owner one-list standard (12/03 16:29 AZ, from 23:29Z, every W2/W4 card): levels = retracement of the prior impulse 0.236-0.786 + hard limit; C targets only tag the nearest level within 3.00 (`cConfirms`); no C list in fibLevels. Open: the rule also tags 0.786 7342.50 with 2.0 × A 7344.00 (owner table left it blank).


## 2026-12-03 — Engine 22 Wave Reader: Sentinel #569 / #281 follow-ups
- One-list standard, down impulses: each level = tick(low + length x ratio) directly (the mirror of the rounded up map was one tick off for some lengths). Tests for the W4 branch (retraceStandard, cConfirms only with the owner B, hard limit = W4 floor).
- 22:44Z-23:19Z window: the (2) ABC kill rule (7318.00) watches bars from 22:44Z, so a break inside the window stays covered after 23:19Z (before: dropped at 23:19Z); test added. Earlier views unchanged.
- FE: "Hard limit 7318.00" shown once in the (2) ABC group. Engine 3 untouched.

## 2026-12-03 — Engine 3 Builder: R5 read order + Submicro card first + Engine 18 liquidity (draft PR, branch `engine3-v7-r5-submicro-20261203`)
- Owner §11 (19:49 AZ) "Submicro first", 19:54 (Engine 18 big bids at the midline), 19:55 ("long-term fix, not band-aids").
- Card source found: dashboard Submicro card = `strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree.submicro`
  (backend `logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js`, touches `applyOwnerPriceTouchesV1.js`, called from
  `buildEngine22WaveStrategy`; FE `Engine22MarketStructureCard.jsx`). v7 already received that object in-process; its old
  reader only understood the W4 / B-high shape, so the W2 card read as "B_OR_UNKNOWN" and the fib siren was off.
- New: `v7/context.js` (read order, only reader of other engines), `sourceEngine22.js`, `sourceEngine18.js`, `confluence.js`;
  record `context`, `engine22.submicroCard`, `engine18.liquidity`; Engine 4 v8 `submicroContext.card`; Engine 18 collector keeps
  the Zone Watcher cards (`negZones`); Trader View details `lookedAt`. Switch `ENGINE3_V7_READ_ORDER_ENABLED` (default OFF).
- Tests: `tests/engine3V7R5.test.js` 15/15; full suite main 2356 pass / 183 fail vs branch 2371 / 183, identical failure list;
  main-vs-branch replay with the switch OFF: 6,673 evaluations, output + state identical.
- Not done: `.claude/agents/engine3-builder.md` / `engine3-zone-lab.md` "Read order" section (agent configuration: needs the
  owner's own OK; text is in ENGINE3.md §10). No env change, no merge.
- Waits on: Sentinel on the exact SHA, Zone Lab replay of Dec 3 evening, owner OK (v7 is LIVE for PAPER).

## 2026-12-03 — Engine 3 Builder: R6 (draft PRs, switch `ENGINE3_V7_R6_ENABLED` default OFF)
- Backend #590 (`engine3-v7-r6-20261203`): Engine 18 inZone = read-order step 3 (zone card fallback, fails closed on stale /
  other zone / other contract / health / schema; strict votes; big bids only BIG/HUGE + DEFENDED); inZone levels in the generic
  confluence; 1m tag = WATCH / AT RISK evidence only; `engine18Shadow`; owner §10: midline chop while the midline is defended =
  grade one step down + caution (failure proof keeps the block); Engine 22 waveEnd CANDIDATE / CONFIRMED + publish times;
  neutral visit `confluence.context.visit` (engine26VisitId); shared Submicro reader export. Replay main vs branch (switch OFF,
  every R6 input present): 4,276 evaluations identical. Fixed pre-existing failures: consumer guard (known gated readers),
  open-trade Trader View assertion (#552 price).
- Trader View backend PR (Submicro box = what v7 read, "What Engine 3 looked at"; fixes the "v7 live OFF" test after the
  Engine 4 v8 card change). Frontend preview PR (synthetic `?mock=v7` only).
- Flagged (no change): pre-visit ATR14 frozen at the visit start is inflated by a climax drop (1.00 -> 3.38 on a synthetic
  40-pt drop); rule 20 still cancels on a 5m close back across the midline.
- Waits on: Engine 4 Lead (switch Engine 4 `submicroContext` to `readEngine22SubmicroCard`), Sentinel on the exact SHAs, owner OK
  for the switch and the frontend preview.

## 2026-12-04 — Engine 1 Manager (Claude): Engine 1 team + zone registry (docs-only PR)
- Owner made Claude the Engine 1 Manager (find/grade/tune zones the way he draws them). New `docs/engines/ENGINE1.md` (owner method locked: midline first, then volume profile; TIME vs REJECTION zones; spacing 40–60 heavy action / 60–85 normal / >85 only through air pockets; ±150-pt window), agents `engine1-surveyor` and `engine1-grader`, registry format `docs/engine1/ZONE_REGISTRY.md` and initial `services/core/data/engine1-zone-registry.json` (15 entries, E1Z-0001…0015, from the current owner file; owner file untouched).
- Agreed with Engine 18: Engine 18 builds the zone-history file + endpoint, rolling 5-day profile, stableId stamping (reads the registry), resting size after 18D + owner. Zone Finder logic (#484/#487) moves to Engine 1; Engine 18 keeps the worker + amber toggle. Owner approved one bounded read-only Rithmic history test.
- Evidence (ES 1h, approximate): volume peaks 7,345 / 7,181 / 7,414 vs owner midlines 7,344.75 / 7,182.50 / 7,427; missing zone ~7,231–7,256 (owner confirmed, he adds it). Grader v0: 7411–7443 held 10/11, 7325.25–7364.25 held 14/16.
- Waits on owner: merge this PR; add the ~7,246 zone; answer 7,427 midline and 7490–7525 "main buy fill". Waits on Engine 18: zone history (a).

## 2026-12-04 — Engine 1 Surveyor: Zone Finder v1 in SHADOW (issue #598, branch `engine1-surveyor-v1-20261204`)
- New `scripts/research/engine1Surveyor/` (pure core + runner + synthetic tests, CI `engine1-surveyor.yml`): TIME nodes (volume+time profile, midline = profile peak blended with most body-crossed price), REJECTION clusters (≥3 big wicks on ≥2 days + fast move away), owner spacing (<40 merge, 40–60 tight, 60–85 normal, >85 air pocket / missing zone), ±150 scope with extension, registry matching, walk-forward ids (no lookahead).
- Owner rule (Dec 4 11:29 AZ) "always look left": recurrence score per midline (episodes + months, OHLC only, no lookback cap); every bar tagged with its contract, other contracts never mixed unadjusted (reported, not scored).
- Nov 13 → Dec 4 (1h ESZ6): 7340 vs 7344.75 (−4.75), 7183 vs 7182.5 (+0.5), REJECTION 7021.5–7042.5 mid 7022.5 vs 7021.38, new TIME 7205–7260 mid 7245 (owner-confirmed ~7,246), 7413 vs 7427 (−14, borderline), air pockets 7042.5–7152 (0.14) and 7260–7326 (0.29, borderline). Missed 7490–7525 (only passed through in this window). Lookback-sensitive: from Nov 1 the 7340 node merges into the 7407 node.
- Waits on: Sentinel review of the exact SHA; owner merge; Engine 18 zone history (a); roll offsets for older contracts (look-left beyond Sep 12).
- Sentinel PASS WITH NOTES fixes (same PR): CME sessions (17:00 CT) instead of UTC days; open-ended contract map with ESH7 after the Dec 13 16:00 AZ roll, UNKNOWN bars counted + warned, survey refuses stale/unknown latest bars; registry matching by `priceBasis` and rule 3 (`needsOwnerMatch` with candidates); look-left requires a timeframe; 40–60 spacing kept only with proven heavy action at both zones; owner note explains offsets and lookback dependence (`--compare-from`); `--from` documented as 00:00 UTC, `--from-tz AZ|CT` added.
- Owner rule Dec 4 11:37 AZ "the longer you go back, the more powerful the midline" added to ENGINE1.md and the look-left score (span × episodes, basis-aware). Multi-year data from the owner pending.
- Sentinel re-review notes: ESH7 ends at the ASSUMED Mar 11 2027 16:00 AZ roll (confirm with Engine 11; later bars UNKNOWN -> exit 3); look-left span = first -> last episode and < 2 episodes scores 0 (repeated defenses, not age alone); sessions counted from qualifying episodes only.

## 2026-12-04 — Engine 1 Surveyor v1.1: owner zone geometry + round numbers (branch `engine1-zone-geometry-rules-20261204`)
- Owner-locked rules (ENGINE1.md items 8 and 10 after renumbering, Manager commit 50fc72b) in `scripts/research/engine1Surveyor/`: min 35 wide (widen around the midline), preferred ~40 (trim), min 40 edge to edge (tighten toward volume peaks, else merge keeping the stronger), round 100s (edge extension re-checked, accounting list, +0.05 midline bonus). New `--range LO-HI`, optional `--zone-history` (Engine 18, evidence only, fails soft). 28 synthetic tests.
- Test run (2y ES 1h back-adjusted to ESZ6, 6840–7550): 7517 (REJECTION, two owner candidates 7501.25–7525 / 7490–7520), 7405, 7287, 7135, 7019 (owner 7021.38), 6905. Geometry merges absorbed the 7336.5–7374 rejection into 7405 and the 7178 rejection into 7135. The owner's own chart pair 7336.50–7371.25 / 7395.75–7432 is only 24.5 pts edge to edge (below his 40 rule). From May 1 2026: 7517, 7405, 7178 (owner 7182.5), 7022.5 (owner 7021.38).
- Waits on: Sentinel on the exact SHA; owner decisions on the 24.5-pt chart pair and whether a merge may instead shift a zone; owner merge.
- v1.2 (owner decisions Dec 4 22:12–22:19 AZ, same PR #602): three candidate windows (recent 20 sessions / ~6 months / all) with TIME, REJECTION and departure bases; edges from the recent profile; tiers MAJOR/MINOR as labels only; big-picture air pockets reported separately; shift before merge; MAJOR zones up to 50 wide; WATCH round lines; answer key `scoreAgainstOwner` with the owner's chart zones. ENGINE1.md renumbered (7 → 8) and item 9 added. Real-data run (2y, 6840–7550): answer key 5/6 (miss: 7247–7280, nearest 7245 MINOR, −18.5). 33 synthetic tests.
- Sentinel notes on 223bb14 fixed: ENGINE1.md item 8 now says tighten → shift → merge last; Engine 18 zone history cut at the survey time; no MAJOR without look-left (tier UNSCORED); round-number extensions re-checked against the width limit (else WATCH); departure proposals use the E1S-D- prefix. Real-data answer key unchanged (5/6). 35 synthetic tests.

## 2026-12-05 — Engine 1: midline-first locked rules in docs + code (branch `engine1-midline-first-rules-20261205`)
- Owner (Dec 4 23:49 AZ) "lock these rules in now": ENGINE1.md gets "Owner-locked rules (Dec 4 2026)", 10 rules plus a locked-numbers table. Added: the Engine 3 Lead defense measure (closed 10m closes in the ±15% band that hold), the Engine 4 Lead volume-weighted 5m measure (relVol ≥ 1, touch max(0.25, 0.1×ATR14)), apply only outside zone + buffer, and delivery on the Engine 26/18 zone records keyed by stableId.
- Code: `scripts/research/engine1Surveyor/engine1Rules.js` (frozen, single source; Surveyor config derives from it) + `engine1Rules.test.js` (doc↔code drift check). New `scripts/research/engine1Grader/midlineError.js` (both fight measures, confidence tag, nudge, zone record, apply gate, change notice). Answer key now reports `midlineError` (real data: 1.98 pts average on found zones, 4.73 over all, 5/6). Surveyor walk-forward keeps formed proposals (never retired). 63 synthetic tests (36 + 4 + 13) in CI.
- Not changed: `.claude/agents/engine1-grader.md` / `engine1-surveyor.md` (agent configuration needs the owner's own OK; proposed text is in the PR body).
- Waits on: Sentinel on the exact SHA; owner merge; owner OK for the two agent-file edits; Engine 26/18 wiring of the zone record.
- Follow-up on PR #606 (owner "yes on both", Dec 5 00:18 AZ, relayed by the Engine 1 Manager):
  - Whole-zone midline measure `fightPriceZone` is now the primary error (`wholeZoneMeasure: true`, locked + drift-tested).
  - Sentinel minor notes fixed: completed bars only (`closed === true`); relVol/ATR baseline = prior 20 sessions; turn vs touch separated; open-trade block from the current `tradeState`; drift test also covers "Method detail"; RETAINED_NOT_REDRAWN only after ≥ 5 sessions, shorter-lived proposals listed separately as TRANSIENT.
  - Answer key on the 2020+ adjusted dataset (`es_v2adj_1h`): 5/6, midline error 1.98 avg on found zones. No history in 6840–7550 before Sep 2025, so it matches the 2-year run.
  - Agent files `.claude/agents/engine1-*.md` still unchanged: the owner's OK came through the Manager, and agent configuration needs the owner's own message.
- Sentinel @68abda8 fixed: pass-through visits are NO_FIGHT (unscored, no band fallback); the 10m band measure also needs the next close to hold; whole-zone points weighted by relative volume per timeframe (10m bar without volume = median baseline).

## 2026-12-05 — Engine 1 Surveyor: chart indicator for Engine 1 zones (branch `engine1-zones-indicator-20261205`, backend + frontend PRs)
- Owner (Dec 5 09:44 AZ): "make an indicator in the chart section. I can turn these on and off so I can test them."
- Backend: `services/core/logic/engine1Zones/` (pure core + child job) and `routes/engine1Zones.js`, off unless `ENGINE1_ZONES_ENABLED=true`. Bars from the Engine 11 v2 1h pages on the disk + the server's own futures OHLC; roll offsets from the Engine 11 receipts already on the disk (no new access, no new cost). Writes derived levels only to `/var/data/replay/engine1/zones` (current hourly, 71 replay months once). Endpoints `/api/v1/engine1/zones`, `/zones/replay/months`, `/zones/replay?month=`. Real-data check outside the repo: 71/71 replay months identical to the #609 replay log. 7 synthetic tests in CI.
- Frontend: Indicators panel group "Engine 1 — Zone Finder (shadow)", all default OFF (current zones, replay month + picker, WATCH lines, air pockets). Orange bands, grey WATCH, faint grey air pockets. Replay drawn from the survey time in that month's contract prices (the chart's Engine 11 history is unadjusted, so they line up); optional shift to today's contract.
- Waits on: Sentinel on both SHAs; owner preview approval; owner sets `ENGINE1_ZONES_ENABLED=true` on frye-market-backend-1 after merge.

## 2026-12-05 — Engine 1 Manager (Claude)
- Locked rule 11 (midline from the LEFT = center of all price action; width from the RIGHT = recent turns; midline dead center) — PR #612 merged.
- Surveyor coded rule 11 (PR #613, OPEN, do not merge): avg midline error 7.0 vs 1.98 for the old finder — body-cross counting is too flat. Keep old finder's midline as main.
- Picture-bot test (charts rendered locally from licensed data, never committed): Sonnet blind runs inconsistent (half the zones missed). Opus + lessons file, one level at a time with owner feedback: 7336.5–7371.25 → bot 0.4 pts off ("perfect"); 7395.75–7432 → bot 7390–7428 (owner: better; his old 7405 bottom cost a $550 trade on Dec 4); 7470–7510 owner said "perfect"; 7557.5–7602.5 vs owner 7557.5–7612. Lessons file: /home/claude/out/vis/lessons.md (local).
- Measured 100-level overshoot on ES 10m 2020–2026 raw: no different from 25/50/75 levels.
- Rule 12 (PROVISIONAL, owner judgment): a 100 inside any zone sits ≥ 8 pts inside both edges; widen evenly → shift ≤ 5 → flag. Re-check ~Dec 26 with live trades.
- Next: round 5 of the picture-bot training (zone above 7557.5–7612); decide whether the picture bot becomes a paid service (owner approved paying if it clearly beats the number bot); owner updates his zones file himself.

## 2026-12-04/05 — Engine 8 (Claude, Engine 8 manager)
- Built PR #593: Strategy 1 PAPER entries are MARKET orders at the real price (last closed 1m ES close of the live contract); stale/missing/wrong contract → refused with a reason, no plan-price fallback; Journal keeps entry.price (real) + plannedEntryPrice.
- Owner decisions Dec 5 (#623): one Strategy 1 trade at a time (Engine 8's open-trade guard stays; #427 to be amended); merge #593 after Sentinel review, before Sunday's open; Sunday starts on the 0.25% stop. Owner mirrors every PAPER trade by hand with 2 MES (C1 at P1, C2 at P2). #621 closed: alerts go to Watchdog (#439).

## 2026-12-05 — Engine 8 (Claude): halfway-to-P1 breakeven
- Owner rule (Dec 5): before P1, once price has gone halfway from entry to P1, the stop on all open contracts moves to breakeven (next 1m bar on, never loosens, durable record, one priority-1 MOVE STOP alert). Case: Dec 4 02:02 LONG 7344.75, P1 7411, high 7395.75, stopped at 7306.75 on Dec 5 (−38 × 3). Off switch: ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1. Sentinel PASS @eeba68a. Merged with owner OK together with #627 (MARKET entries).

## 2026-12-05 (night) — Engine 8 (Claude): profit-lock MOVE STOP alerts
- Owner trades Schwab by hand until Ironbeam API keys arrive (Ironbeam demo login fails: "Invalid api key for this user"; owner gets a key Monday; Ironbeam needs a funded account for API access). Added a priority-1 "MOVE STOP to X" phone alert each time the PAPER 50% profit lock tightens >= 2 pts after P1. With the halfway breakeven alert and Watchdog's taken/exit alerts, every stop change now reaches the phone.

## 2026-12-06 — Engine 22: Emergency phone alerts (owner 10:25 AZ)
- pushover.js: priority 2 (Emergency) only when a caller passes 2 + retry + expire (retry >= 30 s, expire <= 10800 s); receipt returned when the API gives one. Every other call is byte-identical (test vs the old payload rule).
- Engine 22 transition + inner-retrace alerts: ENGINE22_ALERT_PRIORITY (unset = as before), _RETRY_SEC (60), _EXPIRE_SEC (3600); one log line per send attempt, no secrets. COUNT_INVALID body lists kill line, hard limit and the one-list levels (C tags) instead of "n/a".
- Boot TEST alert: ENGINE22_ALERT_TEST_ONCE=YES + PUSHOVER_ENABLED=1 -> one "Engine 22 TEST alert" per AZ day (marker in ENGINE22_ALERT_TEST_STATE_DIR, default /var/data/replay/engine22-alert-test).
- Waits on: Sentinel review, owner merge, then the env vars (coordinator).

## 2026-12-06 — Engine Learning page (Navigator / Engine 22 lead dev)
- Read-only `GET /api/v1/learning/engines` and `/api/v1/learning/engines/:id`. Registry `services/core/logic/learning/learningRegistry.js` (one entry per engine; 8 today). Docs read from GitHub main (5-min cache, deployed file fallback); missing source = "NO DATA YET" / "NOT LEARNING YET" with the reason. Frontend LEARNING nav item + page (separate PR).
- Sources: Engine 1 `docs/engine1/LEARNING_LOG.md` + `LESSONS.md`; Engine 22 Learner `docs/engine22/LEARNING_LOG.md` (created, placeholder); Engine 22 Trade Learning `services/core/data/engine22-trade-learning-log.json` (manual job, deploy folder); Engine 3 `docs/engine3/zone-reader/PATTERN_LIBRARY.md`; Engine 18 confluence files on the server disk. Engine 28 Coach, Engine 4, Engine 6: no learning output yet.
- Waits on: owner merge (backend first, then frontend).

## 2026-12-06 — Engine 22 Recorder: owner recount Minute (iv) (owner 13:26 / 14:01 AZ)
- Owner-anchor file: Micro red ③ 7428.25 / ④ 7380.50 / ⑤ 7437, Minute (iii) 7437 (time pending), Minute (iv) flat A 7315.50 / B 7433.50 / C 7278.75 (CANDIDATE), from 21:01Z; black Micro ③ / ④ and Submicro (1)/(2) superseded; `retiredRoles` for `submicro.w1.*`.
- Cards: Minute (iv) one list (7329.75 / 7263.50 / 7210.00 / 7156.25 / 7080.00, hard limit 6982.75), Micro ①-⑤ complete, Submicro = (iv) C targets (7312.00 / 7279.00 HIT / 7237.00 / 7190.50). Engine 3/4/6 code unchanged; Engine 6 permission byte-identical (test).
- Waits on: Sentinel review and owner merge of the backend + frontend PRs. Owner to confirm the (iii) top time (06:30 vs 10:30).

## 2026-12-06 (later) — Engine 22 Recorder: Minute (iv) floor fix (owner 15:19 AZ)
- W4 hard limit = W1 top (6982.75 was wrong). From 22:19Z: floor / kill = C low 7278.75 (count dead below, owner recounts); (iv) rows below the C low and Submicro 1.618 / 2.0 shown as not live. Engine 3/4 shared reader now invalidates on a 10m close below 7278.75; no next level below it. Engine 3/4/6 code unchanged.
- Waits on: Sentinel + owner merge of the backend / frontend pair.
- Same PR: owner 15:39 AZ point corrections (from 22:39Z) and the owner's chart request (Minute (0)-(iv) labels, (iv) A/B/C as Minute, retired 7671 hidden). Chart needs the owner's preview OK before merge.
- Sentinel #640 follow-ups (PR engine22-minute-iv-sentinel-20261206): Micro ⑤ label owner-set 7437.25 @ 12/02 10:00 from 22:39Z; no (0) chart node before the owner's time; Minute / Micro `publishedAtUtc` follow content changes (Submicro keeps 21:01Z, adds `contentUpdatedAtUtc`). Sheet rows for the 15:19 / 15:39 AZ decisions appended.
- Engine 3 Lead (12/06 16:09 AZ, PR engine22-minute-iv-wave-end-20261206, based on the #641 branch): Submicro card publishes the Minute (iv) C wave end as its own state from 23:09Z — waveEnd CANDIDATE 7278.75 "C 1.272", touchedAt 2026-12-04T20:20Z (bar start; ES bar archive: first 10m bar ≤ 7278.75 is 13:20 AZ, not the owner's 13:00 bar), observedAtUtc 20:30Z (bar close), publishFromUtc 2026-12-06T21:59:13Z (#639 deploy finished; #639 labelled 21:01Z). CONFIRMED on a 10m close > 7433.50 / KILLED on a 10m close < 7278.75 (stored). Card status END_CANDIDATE; expectedNext Minute (v) UP active; kill / confirm. Overlaps #588 (it would overwrite waveEnd): #588 must keep a card-published `waveEnd.scope` = MINUTE_W4_C.

## 2026-12-07 — Engine 22 Recorder: owner degree shift, Minute (ii) DOWN (owner 08:18–08:34 AZ; lines OK 08:46 AZ)
- Owner-anchor file (from 15:32Z): Minute (i) 6982.50 → 7438.25, (ii) A 7315.50 / B 7433.50 (C low so far 7241.25), Micro ⑤ 7438.25, Minor 1 7314.25 / Minor 2 6983.75; old Minute (i)/(ii)/(iii) and (iv) A/B/C superseded. Minute (iv) count (killed 12/06 18:00 AZ) retired.
- Cards: Minute "MINUTE (ii) DOWN — CANDIDATE" (7330.75 / 7264.25 / 7210.50 / 7156.50 / 7080.00, hard limit 6982.50, kill < 6982.50, confirm 5 waves up + > 7319.75, owner-approved); Micro ①-⑤ = Minute (i); Submicro = every C fib 7357.75 / 7310.75 / 7277.25 (passed) / 7235.00 (next) / 7188.00 / 7112.25, waveEnd DEVELOPING; Minor 1 / 2. Chart nodes Minute (0)/(i)/(ii) A/B/C, Minor 1/2. Engine 3/4 reader: invalidation 6982.50, next 7235, LONG expectation (owner OK). Engine 3/4/6 code unchanged.
- Sheet rows: already written by Navigator (Minute 34-36); not duplicated. Next scheduled sync will append the SUPERSEDED rows and the Minor / Micro tab rows (normal practice).
- Waits on: Sentinel + owner merge. Owner to confirm 6982.50 vs 6983.75 (Minor 2 / Micro ① start) and the Minor names.
- Sentinel #655 fix: Minute (ii) kill / confirm lines PROPOSED 15:32Z-15:46Z, OWNER_APPROVED from 15:46Z (owner OK 08:46 AZ), point in time.

## 2026-12-07 — Engine 22 Recorder: everything uses 6982.50 (owner 09:04 AZ)
- From 16:04Z: Minor 2 low and Micro ① start 6983.75 -> 6982.50 (11/25 07:00 wick) = Minute (0) = (ii) hard limit. Micro ① 358.00; ③ 204.75 < ① 358.00, ⑤ 57.75 < ③ holds. "Owner to confirm" notes gone (cards build them only when the prices differ).
- Sheet: Minute History row 38 written by Navigator; ledger entry added so the sync does not repeat it on the Minute tab. Waits on Sentinel + owner merge.

## 2026-12-07 — Engine 28 developer: What-If Log (shadow), branch `engine28-what-if-log-20261207`
- Owner (Dec 7 12:00 AZ): keep trading fixed 3 MES with the live stops/targets; log what other rules would have done on every Strategy 1 PAPER trade.
- Built `services/core/logic/engine28WhatIf/` + `GET /api/v1/engine28/what-if`: LIVE (journal) vs SIZE300_ADD40, SIZE300_ONLY (V1b), EDGE20_HALFSTOP, ZW15_STOP on completed 1m bars, every record "SHADOW — not traded". Child-process job every 5 min + after journal changes, behind `ENGINE28_WHAT_IF_LOG_ENABLED` (default OFF). 20 synthetic tests.
- Waits on: Sentinel, owner merge, owner sets the flag. Owner questions: halfway breakeven inside the variants; add fill when a bar gaps past +40.
## 2026-12-07 — Engine 28 developer: Learning tab shows every bot (branch `engine28-learning-tab-all-bots-20261207`, backend + frontend PRs)
- Owner (Dec 7 12:00 AZ): show every learning/research bot on the Learning tab. Registry now 26 entries in 5 groups (Zones, Price action, Volume, Waves, Strategy & trades); `githubDoc` only where a real file is on main (Engine 22 Scorer report, AMD replay report, new Backtester index), otherwise `none` with the reason.
- New `docs/engine28/backtests/README.md`: one row per backtest (#594, #648, #649, #651, #656, #659).
- Frontend: group headings; fixed a MiniMarkdown hang on table rows without a header line (would have frozen the Backtester detail page). Local preview screenshots only; no LIVE change.
- Next: when #660 merges and the flag is on, point the What-If card at `/api/v1/engine28/what-if` (needs an endpoint source type). Add each new backtest as a row in the index.
## 2026-12-07 — Engine 22 Wave Reader: Minute (ii) C wave-end CANDIDATE + phone alert (owner 13:03 AZ)
- From 20:03Z: the Submicro (Minute (ii) C) card follows the running C low (owner 7241.25 point, then closed 10m lows), marks C-ladder / (ii) retrace levels TOUCHED at the bar close, and publishes `waveEnd` CANDIDATE within 3.00 pts of a level (C >= 1.0 x A; owner confirms), DEVELOPING between levels, KILLED on a 10m close < 6982.50. Today's 7209.50 (12:50 AZ bar) = CANDIDATE at (ii) 0.5 7210.50, published 20:03Z.
- `WAVE_END_CANDIDATE` Pushover alert (per level, `PUSHOVER_MIN_INTERVAL_SEC`, behind `ENGINE22_TRANSITION_ALERTS_ENABLED`). Engine 3/4 reader passes `waveEnd.scope` / `level` / `wave`. Engine 6 permission unchanged (test).
- Waits on: Sentinel + owner merge. Open: zone confluence needs Engine 26 data in the Engine 22 builder (null now); touchedAt = bar close here vs bar start in #642.

## 2026-12-07 — Engine 1 Learner (scheduled daily run)
- First daily note in `docs/engine1/LEARNING_LOG.md`: midline error avg 5.3 pts over 3 scored visits (7268–7308 good at −1.5/−3.4; 7186–7226 fight +11 above mid 7206). Short 7279 → T1 7226 hit, T2 7206 missed by 3.5, +$920.
- No auto lesson (no miss repeated 3+). Flag for Analyst/owner: lesson 7 says 7188.75–7230.00 final, zones file still 7186–7226.

## 2026-12-05 (evening) — Engine 8 (Claude): Ironbeam REAL trading, steps 1–2 (#629, PR #630)
- Owner decision: mirror every Strategy 1 PAPER trade at Ironbeam with 2 MES; run the Ironbeam DEMO account as realistic paper alongside; LIVE after demo passes; no daily loss limit. Schwab can't move futures stops via API; Ironbeam can.
- Built: order client (auth, MARKET brackets, move stop with read-back, cancel, positions/fills, flatten) and mirror (entry after PAPER fill: two 1-contract brackets A→P1 / B→P2, same stop; stops follow the PAPER stop each lifecycle cycle, only tighter; reconciliation; kill switch). All off unless `IRONBEAM_DEMO_ORDERS_ENABLED=1` / live double switch.
- CLAUDE.md guardrail amended for this one path (owner to approve in the PR).
- Waiting on: Sentinel review; owner merge; owner turns on `IRONBEAM_DEMO_ORDERS_ENABLED=1` (demo creds already on backend-1); demo run on real PAPER signals; then live creds + live switches.
- Not yet: recording Ironbeam fills in the Engine 10 Journal (REAL/DEMO) — next step.

## 2026-12-07 — Engine 8 (Claude): Ironbeam mirror fixes after Sentinel FAIL (PR #630)
- Live Ironbeam login works (Engine 18 check). Owner wants the Ironbeam DEMO (paper) account traded alongside PAPER first; demo key still needed from Ironbeam.
- Fixed Sentinel @17a6bf8: kill switch closes SHORTs (side field first, was adding to them); kill switch runs first in the lifecycle job, on every account with credentials, even with the orders switch off; unclear entries (timeout/5xx) become ATTENTION and are managed, not "failed"; entry needs a flat Ironbeam account (no MES position/working order); entry and sync merge their file writes (no lost order IDs; sync leaves an in-flight entry alone 3 min); stop read-back searches nested child orders; stops found by symbol (covers missing IDs); only automatic canonical PAPER trades are mirrored (manual/test never); Ironbeam sync capped at 45 s; alert when a stop has nothing to follow; partial-move alert wording.
- Not done (owner to decide/defer before LIVE): auto-place a protective stop when one is missing, cancel-and-replace on a failed move, admin-route kill switch, quantity vs expected check. Breakeven = PAPER entry price (slippage can make it a small loss).
- Next: Sentinel re-review; owner merge; demo key in Render; read-only demo login; owner turns on IRONBEAM_DEMO_ORDERS_ENABLED=1.
- Sentinel re-review @0fd1986: PASS WITH NITS. Then fixed: nested stop children inherit symbol/parent (A), kill switch cancels only MES orders (B), one entry at a time per account in-process (D), STOP MOVE FAILED alert once per level (E), kill-switch counts, unclear entry not closed for 10 min (G). Left: C (sync skipped while Engine 10 / bars are down; reconcile resumes next good cycle). Kill switch acts on LIVE as soon as LIVE credentials exist in Render.

## 2026-12-07 — Engine 3 Builder: rule 17 room midline to midline (owner 16:53 AZ "start the builder")
- Branch `engine3-room-midline-20261207`, draft PR #671. Switch `ENGINE3_V7_ROOM_MIDLINE_ENABLED` (default OFF; config `entry.roomMidlineToMidline`, OWNER_LOCKED). reward = this zone's midline -> next zone's midline, risk = this zone's midline -> same Strategy 1 stop, block < 1.5R. OFF = live unchanged (scratch replay Nov 30-Dec 7: every record identical to main except the new shadow `entry.room.midlineToMidline`). ON = rule 17 uses it; rule 22 blocks a chase itself (run >= 1.0R from the call). Stop / targets / rule 16 / reset unchanged.
- Scratch replay (time-correct owner zones, no Engine 22/18 inputs): ON opens 56 entry episodes (468 -> 796 entry-OK minutes, none closed); 32 reached the next zone's near edge before the stop, 14 hit the stop first (13 = Dec 6-7 LONGs at 7268-7308 before the drop to 7209), 10 still open. Nov 30 04:00 / 05:01 bad chases: unchanged (no call in the replay). Nov 24-25: no 1m bars in the archive.
- Overlap with draft #647: small additive edits in `engine3V7Config.js` (entry block + lock map) and `runEngine3V7.js` (env reader, checkEntry arg, cycle arg); `context.js` untouched.
- Waits on: Sentinel on the exact SHA; owner decides whether to turn the switch on (Render env, owner only).

## 2026-12-07 — Engine 3 Builder: rule 17 room check MODE (owner 17:35 AZ "remove the room block, I am just trading zone to zone")
- PR #671 updated (same branch). The boolean switch is replaced by `ENGINE3_V7_ROOM_CHECK_MODE` = `CURRENT` (default, today's rule) | `MIDLINE` (midline -> midline, as built) | `OFF` (rule 17 never blocks). Config `entry.roomCheckMode`, OWNER_LOCKED. Alias `ENGINE3_V7_ROOM_MIDLINE_ENABLED=yes` -> MIDLINE (mode var wins). Every mode records both R values; the Trader View "Room" line is display-only PR #676 (the Trader View CI guard blocks mixing engine and Trader View files). MIDLINE / OFF: rule 22 blocks a chase itself (`TOO_LATE` at a run >= 1.0R from the call vs the stop). Rule 16, leave-the-zone reset, stop, targets unchanged.
- Tests: 12 in `engine3V7RoomMidline.test.js` (OFF passes the Dec 6 0.69R shape and tight pairs, OFF still blocks a >= 1.0R chase and rule 16; CURRENT = old behaviour). Related suites same as main (7 pre-existing engine6 failures on main too, not in CI).
- Scratch replay Nov 29 16:00 -> Dec 7 17:35 AZ (no Engine 22/18 inputs): CURRENT = main on all 7,913 minutes. OFF: 107 entries vs 70 (796 vs 468 entry-OK minutes); next zone first 46 vs 27, stop first 32 vs 21. OFF = MIDLINE on every minute in this window. Dec 6-7 LONGs at 7268-7308: CURRENT 7, OFF 17, all stop-first. Dec 7 16:45-17:35: no change (replay and live both SHORT, blocked by rule 15 half-zone + weakening, not rule 17).
- Overlap with draft #647: still small additive edits in `engine3V7Config.js` and `runEngine3V7.js`; `context.js` untouched.
- Waits on: Sentinel on the exact SHA; owner merge; owner sets `ENGINE3_V7_ROOM_CHECK_MODE` in Render (no env change made).
## 2026-12-07 — Engine 26 Manager (Claude): midline zones (`ENGINE26_MIDLINE_ZONES`, default OFF)
- Built the Engine 3 Lead's midline zone geometry with Brian's Dec 6/7 answers: trading zone ±20, reading area ±30 (capped halfway), targets and stop unchanged on the drawn edges (owner Dec 7 16:44; P1 stays on the drawn edge), far-side rule and wick carry retired for Engines 3/4 when ON, owner zones file only.
- Replay finding: ending a visit on the live price flickers at the edge (Dec 6-7: 34 visits / 33 shut-offs). Built the end rule as "a completed 10m bar fully outside the reading area" (4 visits / 0 shut-offs). This needs owner OK.
- Waits on: Engine 3 Lead review, Sentinel, then Brian (end rule + merge + switch).

## 2026-12-07 (evening) — Engine 8 (Claude): Ironbeam DEMO live; DEMO copies PAPER with 3 MES
- Real Ironbeam demo test passed (place bracket, find stop, move stop with read-back, cancel, flatten); formats match the code. Owner turned DEMO on (IRONBEAM_DEMO_ORDERS_ENABLED=1, set by Claude on owner request).
- Owner rule (Dec 7): DEMO is realistic PAPER, so it copies PAPER exactly: 3 MES (P1, P2, P3). LIVE (real money) stays 2 MES (P1, P2). Per-account hard caps (DEMO 3, LIVE 2); CLAUDE.md exception updated.
- Next: watch the first demo trades vs PAPER; LIVE after the owner's go (funds wired Dec 7).

## 2026-12-07 — Engine 26 Manager (Claude): wrong zone for Engine 3 while a trade was open
- Cause: the open PAPER short (zone 7268-7308, opened 21:34 AZ Dec 6) stayed open until ~12:50 AZ. Engine 26 v3 alarmed correctly on 7186-7226, but the adapter put the open trade's zone into `locationAlarm.atZone`, so Engine 3 read 7268-7308 ("no alarm") for 3.5 h.
- Fix (branch `engine26-open-trade-alarm-zone-20261207`): the alarm block shows the zone price is in; the trade's identity stays on the candidate. Engine 6 still blocks a second trade (zones differ). Same with ENGINE26_MIDLINE_ZONES on. Test added; checked on the real 11:00 snapshot.

## 2026-12-07 — Engine 3 Builder: midline acceptance = ownership (owner 19:22 AZ "yes change that now")
- Branch `engine3-midline-acceptance-20261207`, draft PR (see PR list). Switch `ENGINE3_V7_ACCEPTANCE_ENABLED` (default OFF; `acceptance.enabled` OWNER_LOCKED, `acceptanceBars10m` 6 PRE_REGISTERED). New `v7/midlineAcceptance.js`; additive edits in evidence / decision / context / config / runEngine3V7.
- Rule A: 6 completed 10m closes in a row on one side of the midline (hold band counts for the holder) in the zone episode = owner (path C `MIDLINE_ACCEPTANCE`, grade A, A++ only with the wave-end support); held 10m break hands it over; a defended-test bias stays the owner. Rule B: opposite direction NEUTRAL with the reason while a side owns; far-edge rejections lower the owner's grade.
- OFF: byte-identical to main (2,045 synthetic fixture records; Nov 29-Dec 7 scratch replays 7,303 + 706 minutes) except the new shadow `evidence.midline.acceptanceShadow`.
- Scratch replay Dec 7 (correct zone what-if, live Engine 22 / 18 inputs from snapshots): first acceptance LONG 12:42 @7,218; evening SHORT ends at 16:50, acceptance LONG 16:52 @7,216 (+6 / +7.5) and LONG to 19:15; Engine 4 v8 not confirmed on nearly every entry-OK minute. Week: Dec 6 21:32 SHORT kept; new acceptance SHORTs at the 7,268-7,308 bottom 23:26 / 23:38 lost.
- Sentinel #680 fixes (owner 19:56 AZ "fix number 1 and number 2"): rebased on main (#679). Fix 2: a new acceptance call / acceptance entry only while price is inside the drawn zone (`acceptance.callNeedsPriceInsideZone`, OWNER_LOCKED); buffer/beyond keeps ownership + Rule B, no call, no entry OK. Dec 6 23:26 @7,275.5 / 23:38 @7,277.25 SHORTs were INSIDE 7,268-7,308, so they stay (not Engine-4 confirmed). Tests added: Fix 2 (buffer owner, held call into buffer, Rule B outside, Dec 6-like), zone-exit and session-gap reset, Rule B vs defended-test owner. OFF still identical to main (3,445 fixture records; 7,303 + 706 replay minutes).
- Waits on: Lead review, Sentinel on the exact SHA, owner merge and switch (Render env, owner only; no env change made).

## 2026-12-08 — Engine 22 Wave Reader: Minute (iii) / Submicro 1-2 levels on the cards (owner 06:12 AZ)
- Branch `engine22-cards-iii-20261208` (PR, not merged). From 13:12Z: Minute card "MINUTE (ii) C END CANDIDATE 7209.50 — MINUTE (iii) UP CANDIDATE" ((iii) targets, hurdles, MUST HOLD 7209.50, (ii) backstop, kill 6982.50); Submicro card "SUBMICRO 1 UP (candidate) 7209.50 → 7273.25 — SUBMICRO 2 DOWN in motion" (only Submicro 2 fibs, hard limit 7209.50, running low from closed 10m bars, NEXT Submicro 3 targets from the running low). #662 wave end kept (same leg id). Three owner anchors added. WAVE_RULES 8d.
- Frontend PR for the new card layouts (separate, not merged). Chart: Minute adds the (ii) C node only; no new chart lines until the owner approves a preview.
- Waits on owner: confirm the Submicro kill at 7209.50 should count for the Rule C1 gate (#672 reads every live card's killRule); merge.
- Sentinel #681 fixes: owner low-so-far touches carry touchEvidenceAvailable (FE shows them touched); one 7209.50 rule for both cards (wick below = "hard limit breached by wick" flag + Submicro 3 hidden; 10m close below = Minute (ii) C NOT DONE headline / mustHold BROKEN / (iii) targets not valid, SUBMICRO 1 BROKEN headline + fired time); owner-seeded C-low step labelled OWNER_C_LOW_ANCHOR and never stored. WAVE_RULES 8d updated. Chart-line removal and the count-gate kill unchanged (owner questions pending).

## 2026-12-08 — Engine 22 Recorder: rulebook rewritten as principles P1–P13 (Count Engine v2 phase P1, owner approved 07:30 AZ)
- Branch `engine22-rulebook-principles-20261208` (PR, not merged; docs only). `WAVE_RULES.md` = §1 Authority + P1–P13 (each with rule, why, source) + §9 Records + old-section → principle map. Owner 12/08 decisions applied: C × 0.618 / 2.618 and W3 × 2.618 standard; only kill lines stop trades (C1); Subminute in the ladder; candidates (APPROACH / REACTION) don't wait for A18, CONFIRMED does; completion levels (P5) with case table, statuses, first-move rule, nesting, 12/08 fixture.
- Live count left the rulebook: old 8d / 8 / 8c / 8b moved word for word to `docs/engine22/COUNT_HISTORY.md` (newest first); rules hidden in them (8a W5 inner retrace + diagonal inner-4 limit, 8b ladder/colours, 8d own-fibs + NEXT row, wick vs close) are now in P1 / P3 / P5 / P12.
- Alert settings (old §6 priority env vars, test alert, Pushover switch, §6b mechanics) moved word for word to `docs/engines/ENGINE22.md` "Alerts"; rule meaning kept in P6 / P9 / P10.
- `docs/engine22/RULEBOOK_COVERAGE.md`: every old rule bullet and Lessons #1–#14, the 12/06 approval fixes, C1 and Learner Run 9 items → where they now live. Nothing maps to "dropped".
- Playbook: section references → principle IDs; one line: every read reports completion levels per live degree (P5).
- Not in this PR (design §7 P1 row, not in the assignment): BOT_STANDARD.md + CLAUDE.md line. Code comments still say "WAVE_RULES.md section 3" (= P2 via the map; code untouched, docs only).
- Next: Sentinel review; owner merge; then P1b (bot prompts read the count from wave-read-inputs).
- Sentinel #684 (CHANGES NEEDED, wording) fixed: Subminute colour + chart stand-ins (P1); P7 = confirmation checklist (no "0.618 = candidate"), min depth stays a minimum, W2 confirmed on 5 up + confirm line (#14); #14 quoted word for word in P6; one must-hold definition in P5 (child wrong + parent not done, not the parent's kill); child-kill vs C1 added to P13; P8 why (#9); generic W5 targets incl. W3-based (P3); A14 W3-end proposal = candidate (P2/P6); new wording marked with sources in RULEBOOK_COVERAGE.md. Code comments citing "section 3" left as a follow-up.

## 2026-12-07 — Engine 22 Wave Reader: Rule C1 count gate, Engine 22 half (owner "build count gate" 16:56 AZ)
- `engine22WaveStrategy.countGate` (OK / KILLED / UNKNOWN) + `countGate` on `/api/engine22/wave-read-inputs`; contract in WAVE_RULES.md 6a. KILLED at the close of a 10m bar past a live owner kill line (stored, stays until the owner recounts every dead degree); UNKNOWN on bars stale > 20 min in session, missing cards / kill line, anchor fallback, contract mismatch, build failure.
- Phone: one alert per entry into KILLED / UNKNOWN ("NO NEW TRADES – ..."), behind `ENGINE22_TRANSITION_ALERTS_ENABLED`. Engine 6 unchanged (byte-identical test); the Engine 6 COUNT_UNCERTAIN check is Engine 28's PR.
- 12/07 evening: OK (Minute (ii) + Submicro kill 10m close < 6982.50; Micro / Minor not live). Waits on: Sentinel + owner merge. Open: reminders (rule 4), Micro / Minor / Intermediate kill lines, holiday calendar.
- Sentinel CHANGES NEEDED @2284f86 fixed: explicit finished stages (W5_COMPLETE_*), watch from the earliest card time and bars closing after it, A11 kills under the same watch check, 60 s kill finalisation before store/alert, freshness from the last bar ever seen (store), UNKNOWN alerts debounced (2 runs + 5 min, also build failure / GATE_ERROR), unreadable store = UNKNOWN and never overwritten. Holidays and Engine 6 age check documented.
- Sentinel re-review PASS WITH FIXES @00d319c fixed: unreadable store alerts at once (one per process episode); UNKNOWN runs count snapshot times, not gate calls.
- Sentinel final check @d4aa662 fixed: unreadable-store alert id = bad file fingerprint (stable across snapshot processes; one alert per corruption).

## 2026-12-08 — Engine 22 Wave Reader: PR #672 count gate rebased on main + must hold stops new trades (owner 07:58 AZ)
- Rebased `engine22-count-gate-20261207` onto main (#681 Minute (iii) / Submicro 2 cards, #684 principles rulebook, #682, #689). Status contract moved under P10 in WAVE_RULES.md; phone alert / store details in ENGINE22.md "Alerts". One old test moved to before the 12/08 13:12Z recount (that recount gives Submicro a new count, so its old kill correctly no longer counts).
- New: the gate also watches each live card's `mustHold` (P5): a closed 10m close past it, or the card's mustHold BROKEN, = KILLED (stored per line, no reset on price; owner recount clears). A wick (BREACHED_BY_WICK) stays OK. Minute kill line stays 6982.50. Unreadable must hold on a live card = UNKNOWN.
- 12/08: 10m close < 7209.50 = KILLED (Minute must hold + Submicro kill). Next: Sentinel re-review of the must-hold change; owner merge. Open: reminders (P10 item 4), holiday calendar.
- Sentinel #672 CHANGES NEEDED @8285fe0 fixed: card must-hold close stored only after close + 60 s (`cLowBreachV1`); gate treats card BROKEN as final only after close + 60 s and ignores it when its own closed bars contradict it (revised bar); test for a 7205 -> 7215 revision (no permanent kill, no alert). P10 notes the P5.5 window (killedAtUtc can precede the card publish time). Minute mustHold `stopsNewTrades` label added.
- Same treatment for the card's waveEnd KILLED (coordinator 12/08): stored by `runningLowStepsV1` only after close + 60 s; gate final only after close + 60 s, ignored when its own bars contradict it, trusted once the bar left the window; revised-bar test (6980 -> 6990). Running-low steps are still stored at the bar close (not a kill; flagged for Sentinel).
## 2026-12-08 — Engine 3 Builder: §8 near-zone buffer 15% → 20% (owner 08:47 AZ)
- Branch `engine3-buffer20-20261208` (draft PR, not merged). One value: `ZONE_BUFFER_PCT_OF_WIDTH` 0.15 → 0.20 in `services/core/logic/engine3/v7/zoneBuffer.js` (min 2 pts unchanged). Read by Engine 3 v7 (`location.bandPctOfWidth`), B1 (`ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth`), Engine 4 v8 (via v7 location/visit), Engine 26 location V3 BUFFER mode (`engine26ALocation.js`) and Engine 26 near-zone V1 (via `ENGINE3_SHADOW_CONFIG`), Engine 28 daily review (`NEAR_ZONE_PCT_OF_WIDTH`). No Engine 26 code edit needed; the Engine 26 alarm moves with it (no mismatch).
- Blocker text now built from the config ("20%, min 2 pts"). ENGINE3.md §8 updated. Engine 3 tests updated (ZoneBuffer, v7, R6, B1).
- Not edited (other owners): Engine 26 tests `engine26NearZoneV1.test.js` (7), `engine26ALocationV3.test.js` (1) and Engine 28 `engine28DailyTradeReview.test.js` (2) still expect 15% and fail until their owners update them.
- Update 10:06 AZ: owner OK'd (this task only) editing those three TEST files; they now derive the band from `ZONE_BUFFER_PCT_OF_WIDTH` / `zoneBufferPoints` (no typed 15%/20%), same intents (inclusive edge vs one tick beyond, far side, approach unknown, no forming candle, Dec 1-2 shape). No engine logic changed. Note: Engine 28 `zoneCheck` uses pct x width without the 2-pt minimum (pre-existing; for its owner).
- Waits on: Sentinel, owner merge.

## 2026-12-08 — Engine 22 Wave Reader: owner invalidation 7190.00 (owner 08:41 AZ)
- Owner: "lets make the invalidation zone 7190 not 7209". Branch `engine22-owner-invalidation-7190-20261208`, rebased on main after #672 merged (cc6bf04); PR #690 open, not merged.
- From 15:41Z (owner time; earlier views unchanged): owner anchor `minute.w2.invalidation` 7190.00 overrides the 7209.50 line on both cards (Minute mustHold, Submicro hardLimit / killRule / kill; same fields the count gate reads). 7209.50 kept as the C low (rule-based). 10m close < 7190 = Minute (ii) C not done / count wrong, owner to recount (gate KILLED); wick = flag only; 7190-7209.50 = C extending (running C low, "Submicro count restarts from the new C low (owner to confirm)", (iii) targets provisional from 7209.50). The #672 60 s close-finalisation rule applies to the 7190 line. Minute kill 6982.50 unchanged. Engine 6 byte-identical.
- Frontend: small label PR so the cards say OWNER INVALIDATION instead of HARD LIMIT / Submicro 1 broken.
- Waits on owner: merge; confirm the Submicro count restart point if C extends below 7209.50.
- Sentinel #690 CHANGES NEEDED @44663d3 fixed: (B1) C extending voids the Submicro 1 / 2 count (`countVoid`, status SUBMICRO_COUNT_VOID_C_EXTENDING, headline "SUBMICRO COUNT VOID — MINUTE (ii) C EXTENDING ...", retrace kept in `voidedLevels`, no Submicro 3 targets); `readSubmicroCard` cancels the expectation on `countVoid` (ENGINE22_SUBMICRO_COUNT_VOID; transitionState is owned by the A11 engine, so not reused). (B3) 7190 line watched from 15:41Z on both cards. (B4) count gate alert episode carried when the kill bars (degree + bar close) are the same and only the line changed. (B6) Minute headline / waveEnd "(ii) C EXTENDING — C low so far X (was 7209.50)". (B2/B7) WAVE_RULES P10 / P9 wording. (B5) price never closed below 7209.50 between 13:12Z and 15:41Z (lows ~7235), nothing lost.

## 2026-12-08 — Engine 3 Lead: Engine 3 rulebook rewrite (step 1 of the long-run rebuild)
- Owner (Dec 8 09:55–09:56 AZ): rebuild Engine 3's bots for the long run under the bot standard; step 1 = one rulebook.
- `docs/engines/ENGINE3.md` rewritten as the single Engine 3 rulebook: job, read order, principles P1–P13 (general, not per-case), grades, where numbers live, switch table (live values as last set), team + learners-propose, how Engine 3 is changed, short code map.
- Old content moved unchanged to `docs/engines/ENGINE3_HISTORY.md` (passover, v5 audit, R1–R6 log, cases).
- P13 (base after a fast move) recorded as an OPEN owner proposal, not a rule.
- Next: step 2 (cut the Engine 3 agent instructions to "read the rulebook, read the published data, report"), step 3 (Zone Lab as the daily Engine 3 learner + Learning-tab entry). New Engine 3 fixes wait until then. Waits on owner: merge of this docs PR.

## 2026-12-08 — Engine 3 Lead: Engine 3 bot instructions cut to the standard (long-run rebuild step 2)
- Owner "do step 2" (10:02 AZ). `.claude/agents/engine3-builder.md`, `engine3-zone-lab.md`, `engine3-zone-reader.md` rewritten: read CLAUDE.md + bot standard + the Engine 3 rulebook (`docs/engines/ENGINE3.md`), read the published data, look at the chart, report.
- Removed from the prompts: the copied read-order block (Dec 3; now rulebook §2), typed numbers (15% buffer, "four rejected wicks"), and the stale "intact / swept / broken" zone state (owner removed zone-broken Dec 2). Learners propose principle changes; never patch.
- Next: step 3 — Zone Lab as the daily Engine 3 learner + Learning-tab entry. Waits on owner: merge.

## 2026-12-08 — Engine 3 Lead: Zone Lab as Engine 3's daily learner (long-run rebuild step 3)
- Owner "do step 3" (10:23 AZ). New `docs/engine3/LEARNING_LOG.md` (one note per day, newest first) and `docs/engine3/PROPOSALS.md` (repeat misses on 3+ days → proposal pending owner review; owner approves/rejects; nothing deleted).
- `.claude/agents/engine3-zone-lab.md`: short "daily learner run" section (grade the day → note → proposals → docs-only PR + summary to Brian). No rules or numbers in the prompt.
- Learning tab: `learningRegistry.js` Zone Lab entry now reads the log + counts open proposals (was "NOT LEARNING YET"). Tests 15/15.
- Rulebook §7 updated. Waits on owner: merge; OK to create the daily scheduled run after the close; whether Zone Lab may merge its own docs-only log PRs.

## 2026-12-08 — Engine 1 Learner (scheduled daily run)
- Daily note in `docs/engine1/LEARNING_LOG.md`: midline error avg 16.7 pts over 5 visits today (running 12.5 over 8). 7186–7226 held twice in its upper half (+15 / +16); 7268–7308 turned price at its bottom edge three times (−16 to −18). No trades today.
- Auto lesson A1 added (7186–7226 midline never defended, 3 visits) — pending owner review. Lesson 7 vs zones-file mismatch still open.

## 2026-12-08 — Engine 22 Recorder: rule P14 (A-B-C before wave 1)
- Owner 15:03 AZ: "make sure we never miss this again. lock this rule in". `docs/engine22/WAVE_RULES.md` new **P14** (after P12): after a low, first low A / first bounce B / retest C; wave 1 starts at C; must hold C; dies on a 10m close below A; confirm = 5 up from C + 10m close above B, owner confirms; 4-case table.
- P13: Run 9 items moved to "now P14" (+ P8); new pending item: Rule C1 during the "1-2 or B-C" period. P5 fixture note (7209.50 → 7273.25 is P14's B, not Submicro 1). RULEBOOK_COVERAGE, WAVE_READ_PLAYBOOK (every read after a low checks P14), ENGINE22.md, OWNER_DECISIONS, STATE updated. Docs only.
- Sentinel #699 CHANGES NEEDED (wording) applied: override line, two lines, every degree / one degree below, prices vs legs, Dec row numbers, playbook line.
- Waits on owner: merge; C1 decision for the B → confirm period; which line kills the Dec A-B-C (7209.50 / 7212.25 / 7190.00). Next: cards/anchors for the Dec A-B-C (Subminute A 7212.25 / B 7273.25 / C 7212.75) only on an owner anchor call; Sheet History row when anchors change.
## 2026-12-08 — Engine 3 Builder: stable GO (rulebook P14), switch OFF (owner 11:31–11:37 AZ)
- Branch `engine3-stable-go-20261208` (draft PR, not merged). New `v7/stableGo.js`; switch `ENGINE3_V7_STABLE_GO_ENABLED` (default OFF; `go.enabled` OWNER_LOCKED, `go.maxMinutes` 60 PRE_REGISTERED).
- Cause of the Dec 8 09:38–10:00 miss: "entry OK" re-decided every minute (weakening, rules 15/16/22, the #680 in-zone rule) and the visit ending above the buffer ended it; Engine 4 confirmed buyers at 09:50–09:53 in minutes Engine 3 was off. The #680 rule contradicted §8 / P9.
- ON: a GO starts on call + entry OK (all checks once) and ends only on a held 10m break against it, an Engine 22 kill against it, an opposite call, or the time limit with no fill. Published entryOk = go.active; order-side fields `go.entryArea`, `go.limitPrice`, `go.priceVsEntryArea`. Acceptance follows P9 (no in-zone special case). OFF: record byte-identical to main + `goShadow` (real-data check Nov 30–Dec 8, 8,990 evaluations, acceptance on and off).
- Rulebook: P14 added, P9 / P11 updated, §6 row, code map.
- Scratch replay (live settings): Dec 8 — ON (30 / 60 / none) Engine 6 would have approved LONG 09:50 @7,230.25 (+10 at 30 min, +22.25 at 60 min); OFF none. Dec 6 16:00 and Dec 7 evening: Engine 4 never confirmed buyers, so no approval either way. Dec 6 chop and the 23:26 / 23:38 shorts: still no approval (Engine 4 did not confirm the GO side).
- For Engine 28 team (Engines 6 / 8, not edited): the v7 gate's own `priceInZoneOrBand`, Engine 4 same-visit and Engine 26 candidate checks still block once price is beyond the buffer; to use the GO: market when INSIDE, limit at `go.limitPrice` when BEYOND_FAVORABLE, nothing when BEYOND_AGAINST, cancel when the GO ends.
- Waits on: Sentinel on the exact SHA, owner: time limit value (30 / 60 / none), merge, switch.

## 2026-12-06 — Engine 3 Builder: v7 pre-open brief (owner "go" 16:49 AZ; branch `engine3-preopen-brief-20261206`, draft PR)
- Problem: Dec 6 16:00 AZ reopen, v7 started a fresh visit (rule 3, rule 21) although buyers owned the 7,288 midline into Friday's close; LONG A++ came only at the zone top (rule 17), trade missed.
- Built `services/core/logic/engine3/v7/preOpenBrief.js` (+ `context.js : readPreOpenSources`, `decision.js : seedCarriedCall / dropHeldCall`, `config.preOpen`). Brief `engine3V7.preOpenBrief.v1` at 15:45 AZ (16:45 CT) from v7's last pre-halt view; carry at the reopen only if the first completed bars re-pass (price feed, kill, no held 10m break against, midline side, entry checks). Switch `ENGINE3_V7_PREOPEN_BRIEF_ENABLED` (default OFF; read in `runEngine3V7Cycle`, no snapshot change). OFF = brief + `preOpenBriefShadow` logged, decisions byte-identical.
- Synthetic Dec 6 case: OFF = LONG (entry OK) at 16:06; ON = LONG A++ (entry OK, carried) at 16:02. Tests `tests/engine3V7PreOpen.test.js` 22/22; v7 CI set 345/345; full suite main 2482 pass / 180 fail vs branch 2504 / 180, identical failure list.
- Persistence: the existing v7 state file (`/var/data/replay/engine3/...`, Render persistent disk) holds `preOpen`; survives restarts and state version changes.
- Waits on: Sentinel on the exact SHA; Lead / owner on the README "Pre-open brief" interpretations; owner OK to set the switch ON (no env change made).

## 2026-12-07 — Engine 3 Builder: pre-open carry fix + Engine 22 wave-end state (owner "go" 14:30 AZ; PR #647, rebased on main)
- Job 1 (Zone Lab, real Dec 4 -> 6 bars on @9a8929ed): the carry took its kill from the brief's saved Friday card (W2 count, kill 7,318, already broken, cancelled) and dropped at 16:02. Now the kill / wave context come from the CURRENT Engine 22 card read at the reopen (`preOpenBrief.js : currentCardRule`, also in `carriedGuard`); not read / cancelled / killed / recount before the reopen = price rules only, said in the record and reason. Real replay (scratch): old = CARRY_DROPPED (KILL_LEVEL_BROKEN); fixed = LONG A++ entry OK 16:02 AZ @ 7,291 (Friday zone fed from Sunday's Engine 26 zone E26Z-ca77…: Replay had no Engine 26 candidate there Friday afternoon).
- Job 2: shared reader `readEngine22SubmicroCard` option `waveEndState` (additive; Engine 4 v8 / R6 output unchanged); `v7/waveEndState.js`; switch `ENGINE3_V7_WAVE_END_STATE_ENABLED` (default OFF; OFF = parallel shadow `waveEndStateShadow`, live unchanged). Real Dec 7 replay: the live card showed DEVELOPING until the 13:45 snapshot and CANDIDATE 7,209.50 ((ii) 0.5) from 13:50 (labelled 13:03); ON = OFF except 14:30 grade B -> A; LONG A++ entry OK at 12:56 @ 7,211.75 and 13:06 @ 7,215.25 come from the midline hold in both; from 13:07 entry blocked by rule 17 room.
- Tests: v7 CI set 359/359 (new `tests/engine3V7WaveEndState.test.js` 13, pre-open 23); Engine 22 suites 829/829; full suite main 2508 pass / 180 fail vs branch 2544 / 180, identical failure list. Real Dec 7 replay main vs branch, switches OFF: 511 evaluations identical.
- Waits on: Sentinel on the exact SHA; owner OK for either switch (no env var changed). Overlap: #588 (Engine 22 waveEnd on lower-degree cards) must keep the field names read here.

## 2026-12-08 — Engine 3 Builder: PR #647 rebased on main d8c89b11 (#696 stable GO), interactions closed
- Rebased (squashed to one commit, then one follow-up). Conflicts in runEngine3V7.js / context.js / engine3V7Config.js / README / CI workflow / HANDOFF_LOG resolved additively: every #671 / #680 / #686 / #691 / #693–#696 feature kept; both #647 switches default OFF.
- Stable GO x pre-open (pre-open ON only): a GO never crosses the daily / weekend halt (`SESSION_HALT`, P14 e) and none starts inside a halt; the carried call starts a NEW GO only after its re-checks + entry checks, 60-min limit from the new start. OFF: #696 exactly (residual: with a fill, or `goMaxMinutes` null, a GO can still cross a halt — owner/Lead call).
- Stable GO x wave-end state (wave-end ON only): Engine 22 wave end KILLED / wave-end kill broken by a 10m close = P14 (b) kill (wave-end kill side). Card kill read unchanged.
- Switch OFF = main field for field: synthetic 39,620 cycles x 7 switch mixes, real-bars scratch replay Nov 30 -> Dec 8 (8,990 min x 5 mixes incl. stable GO / acceptance / R6): 0 output diffs, 0 state diffs (only the added shadow keys differ).
- Rulebook: P2 / P7 / P14 (e) wording, §6 #647 rows, code map; #647 build notes moved to ENGINE3_HISTORY.md. §6 stable GO row still says "(this PR) / off" — Lead to update.
- Waits on: Sentinel on the exact SHA; owner OK to merge and for either switch (no env var changed).


## 2026-12-08 — Engine 22 Wave Reader: Subminute A-B-C card (owner 15:03 AZ)
- Owner chart 15:03 AZ: "update strategy cards subminute". Branch `engine22-subminute-abc-20261208` (backend + frontend), PRs open, not merged.
- From 22:03Z (earlier views unchanged): new owner anchors `subminute.a/b/c`, `subminute.w1.high`, `subminute.w2.low` (running, owner-drawn notes); Submicro 1 / 2 points superseded. Subminute card: A-B-C (candidate), (1) up, (2) in motion with only its own fibs (7258.25 / 7249.50 / 7242.50 / 7235.50 / 7225.50, hard limit 7212.75), NEXT (3) from the running low, P5 completion levels, P14 confirm (5 up + close > 7273.25) and pattern dies on a close < 7190.00 (owner 16:43 AZ). Submicro card neutral. Minute (iii) unchanged.
- Count gate: Subminute added (kill 7190.00 only, from 22:03Z; owner 16:43 AZ "use 7190 current line"); a missing Subminute card while expected = UNKNOWN. A 10m close below (C) 7212.75 = count void (C extending), not a kill. Minute lines unchanged (kill 6982.50, must hold 7190.00).
- Engines 3/4: the shared reader follows the Submicro card's `readerRedirect` to the Subminute (2) card (LONG expectation at the (2) levels, invalidation 7190.00; cancelled on a 10m close < 7212.75 = count void). Permission input change: needs the Engine 3 Lead's OK.
- Waits on: Sentinel review, Engine 3 Lead OK (reader), owner merge; Master Sheet rows (Navigator); P14 docs PR.

## 2026-12-08 — Engine 28 developer: GO limit backup, PR A (owner Dec 8 17:18 AZ, via the Engine 3 Lead)
- PR #704, branch `engine28-go-limit-backup-20261208` (not merged). Flag `ENGINE6_GO_LIMIT_BACKUP_ENABLED` default OFF; OFF = main (identity tests + bridge output main vs branch, 12 runs, 0 diffs).
- Engine 6 reads Engine 3's stable GO: INSIDE = market path unchanged; BEYOND_FAVORABLE = RETEST_LIMIT_ALLOW at the limit (zone/buffer + midline side, Engine 4 not opposite, volume not rising, no open trade/working order, one per visit); BEYOND_AGAINST = no entry; GO end = cancel with go.endReason. Engine 8 keeps one WORKING limit (fills only on a completed 1m bar through it, at the limit; idempotent per GO; counts as the open trade; cancels on Engine 6 cancel / kill switch / another trade). Fill reported back to v7 (`openTradeDirection`). Ironbeam mirrors only the booked fill. Watchdog working / filled / cancelled.
- Replay Dec 4-8 (Engine 4 as recorded, #703 not merged): 4 placed, 3 filled, 1 cancelled, 0 false fills, +$330 (3 MES). `docs/engine28/backtests/GO_LIMIT_REPLAY_2026-12-08.md`.
- Touches Engine 8 files (executor, gateway, route) and the Engine 3 v7 guard test's known-reader list: Engine 8 teammate and Engine 3 Lead should look. Waits on: Sentinel, owner merge, then the owner sets the flag.
- Sentinel #704 fixes (same branch, rebased on main): cycle moved after the market path (step 4B); store lock + version CAS; duplicate booking -> journal confirm or FILL_UNKNOWN; STALE_GO cancel; Ironbeam age check by booking time. Tests 34 pass; full suite same 30 failing files as main.
- Sentinel re-check fixes: an order this cycle already cancels no longer blocks the same-cycle MARKET entry; Ironbeam skips a limit fill more than 2 min after its fill bar (never chase). Tests 35 pass.
## 2026-12-08 — Engine 28 developer: What-If variant BUFFER_HALFSTOP, PR B (owner Dec 8 17:18 AZ, via the Engine 3 Lead)
- PR #705, branch `engine28-what-if-buffer-halfstop-20261208` (not merged). SHADOW — not traded. Own name; `EDGE20_HALFSTOP` unchanged.
- Rule (#697 S1): entry in the approach buffer (outside the drawn zone, approach side, within 20% of the width, min 2 pts, shared `zoneBuffer.js` value) -> stop halfway between the far edge and the midline (LONG: zone bottom..midline; SHORT: zone top..midline), rounded outward; every other entry keeps the live stop. Totals show `bufferEntries`.
- Final records: earlier variants frozen; only BUFFER_HALFSTOP computed alone and updated until it settles. Zone match: 20% buffer only for BUFFER_HALFSTOP; EDGE20/ZW15 keep 15% (Sentinel #705 fixes).
- **Next: re-test at 20-30 buffer entries and send the owner the result** (Backtester #697 had 0 real buffer entries). Waits on: Sentinel, owner merge.

## 2026-12-08 — Engine 3 Builder: chop = negotiation (rulebook P12, owner 17:51–17:52 AZ) + R6 removed
- Owner: "All you need to know is if price is holding above or below the midline. All chop is, is price at a negotiated line." Branch `engine3-chop-negotiation-20261208`, PR #706 (not merged).
- Cause: chop blocked or neutralized the side holding the midline in several places — rule 10 entry block `MIDLINE_CHOP_NO_ENTRY` (blocked every call's entry, acceptance calls included: #680 only freed the acceptance CANDIDATE, not its entry / GO start), the evidence chop / contested / overlap / swing-lockout gates on paths A/B/C, the rule 12 restart on a 1m poke across, the rule 20a cancel on a 5m close back across, the CHOP / COMPRESSION weakening signs (2 signs hold entry), and LONG+SHORT conflict = NEUTRAL.
- New `v7/chopNegotiation.js` + switch `ENGINE3_V7_CHOP_NEGOTIATION_ENABLED` (default OFF; `chopNegotiation.*` in config). ON: holder = defense owner > acceptance / held-break owner > standing held break > run of 2+ completed 10m closes; for the holder chop is a caution + one grade step at most; 50/50 + midline chop/contested = NEUTRAL "negotiation at the midline: neither side holding yet". Held-break rules unchanged (P3). OFF: live record byte-identical to main + `chopNegotiationShadow`.
- R6 removed (switch, `config.r6`, inZone reader, chop modes, `r6GradeAdjust`, neutral visit, snapshot wiring, its tests). Kept: shared Engine 22 reader `r6` option and the strict Engine 18 votes (`r5.engine18Votes`), both used live by the pre-open brief / wave-end state. R6 notes moved to ENGINE3_HISTORY.md.
- Rulebook P12 rewritten, P4 touched, §6 rows. Tests: new `engine3V7ChopNegotiation.test.js` (8); v7 CI set 395/395; full suite main 2729 pass / 180 fail vs branch 2714 / 180, same failing files (R6 tests removed). Scratch replay Nov 30 → Dec 8 14:29 AZ, live settings: OFF = main on 9,150 minutes (4 switch mixes, 0 output / state diffs).
- Waits on: Sentinel on the exact SHA; owner OK to merge / switch. For Engine 18: the R6 neutral visit (`confluence.context.visit`) is gone (it was never on live).

## 2026-12-08 — Engine 3 Lead: Sentinel review of #696 / #647 / #706 + P14 (f) next-zone end
- Review (live code at b432a96): #647 and #706 no findings. #696 finding: a GO never ended when price reached a different zone, so a GO from one zone published entry OK at the next zone without that zone's start checks (rule 22 chase, rule 16), and kept the old zone's midline for its held-break end (only the 60-min limit ended it). Reproduced with stepGo.
- Minor (no action): go.filled stays false while ENGINE6_GO_LIMIT_BACKUP_ENABLED is off (openTradeDirection not passed); a GO survives a stop-out (Engine 8 idempotency key is per bar); Trader View shows "entry OK" while price is beyond the zone (gate still blocks).
- Fix (owner Dec 8 19:35 AZ "make the go signal end ... when it hits the next zone"): P14 (f) NEXT_ZONE_REACHED behind ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED (default OFF; shadow go.nextZoneShadow). Branch engine3-go-next-zone-end-20261208. Owner said skip tests; syntax check + one synthetic check only.
- Rulebook §6: chop negotiation row corrected to live (Dec 8 18:43).
- Waits on: owner "merge", then the switch. Check no open trade before merging.
- 20:00-20:25 AZ (same session): Dec 8 19:47 LONG A++ GO came from ONE 5m fib-band reclaim (19:40-19:45 bar) + Engine 18 "top 7226 DEFENDED" that was SELLERS defending (confluence was defender-blind). The stable GO then held through v7's own 5m band-floor cancel (20:00). Owner 20:03: the GO was meant to hold through flicker, not through a failed setup; 20:10: "use 10m for both starting and ending", 20:12: "change that right now ... we will test it live". Added to #709: ENGINE3_V7_FIB_RECLAIM_10M_ENABLED, ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED (10m only), and the #711 defender fix (ENGINE3_V7_E18_DEFENDER_MATCH_ENABLED). All default OFF. Owner agreed Engine 4 must not confirm without volume (no Engine 4 change). Crash check with all switches on: stable GO / R4 / R5 test files pass.

## 2026-12-09 09:05 AZ — Engine 22 Navigator → new manager
- Owner asked for a fresh Engine 22 manager (chat too long). Wrote `docs/engine22/MANAGER_HANDOFF.md`: start ritual, how Brian works, Elliott summary (pointers to WAVE_RULES P1–P14 + Learner Handbook), live count 12/09 (Subminute (2) 7212.00 / (3) 7295.75 from owner chart, NOT on cards yet; wave (4) 7276.00 / 7263.75 / 7254.00, limit 7272.25; kill 10m close < 7190), open work, team, guardrails.
- Merged 12/08: #701, FE #301. #708 (status-change alerts, every degree) Sentinel APPROVED f8f672f — waits on owner "merge 708".
- Next: card update for (2)/(3)/(4) after owner confirms; then Count Engine v2 P2 (engine finds pivots itself).

## 2026-12-08 — Engine 22 Wave Reader: status-change phone alerts, every degree (owner 18:55 AZ "start phone alerts")
- Branch `engine22-status-alerts-20261208`, PR open, not merged. Root cause of the missed 12/08 09:00 AZ Subminute (C) 7212.75 alert: `WAVE_END_ALERT_SCOPES` = Minute (ii) C only.
- New `transition/statusChangeAlertsV1.js`: walks the published wave-read-inputs `fibLevels` (now also carrying mustHold / w1MustHold / completionLevels / waveEnd / countVoid / submicroRestart / abcStatus) and alerts on status changes between settled closed 10m bars. No degree names in the code. Seeded silently, persisted, restart-safe, live only. Scope list retired (folded in).
- Dispatch now runs on every snapshot (Render cron every 3 min), not only when events exist. Same switch `ENGINE22_TRANSITION_ALERTS_ENABLED`, same claim / sent store; high priority for broken / wave end / confirm, normal for level / wick.
- Tests: new `engine22StatusChangeAlerts20261208.test.js` (11); engine22 suite 906/906 (main 895/895); full suite 180 fail before and after, same set.
- Waits on: review on the exact SHA, owner merge. Engine 6 / Engine 3 inputs unchanged.
- Sentinel #708 CHANGES NEEDED fixed on the same branch: replaced cards publish `live: false` and never alert; one message per bar (all degrees, most serious first); gate-phoned lines read from the gate record; only completed 10m bars / owner count as closed; queue high-first, newer bar replaces, drops logged, high never dropped for age; corrupt state = one alert + reseed; >3 bars missed = reseed + "alerts resumed"; "kill line"; no nulls in waveEnd; no positional ids. Repro (low 7185 close 7188 at 23:00Z) = gate alert + one status message.
- Navigator 12/08 (owner wants the siren to buzz): any move INTO a wave-end CANDIDATE is high priority; only CANDIDATE -> DEVELOPING is normal.
- Sentinel re-review (5fd305e) fixed: published waveEnd keeps main's 7 keys exactly (main vs branch fibLevels checked on real cards at 7 times: main is a subset, 0 diffs); stray test-output files removed; changes unsent > 3 bars (Pushover off) expire into one normal line; id / time / docs minors.

## 2026-12-09 — Engine 28 Gear Coach: trade-context recorder (owner approved Dec 9; record only)
- Branch `engine28-gear-coach-recorder-20261209`, PR open, not merged. Flag `ENGINE28_GEAR_COACH_ENABLED` default OFF.
- ES Master formula moved unchanged to `logic/futuresMeter/esMarketMeterCore.js` (route output byte-identical, golden hashes). New `logic/engine28GearCoach/` + `GET /api/v1/engine28/gear-coach` + Learning card "Engine 28 Gear Coach" (Strategy & trades).
- Records master, gear, five lights (score/state/cap reasons), minutes since each light's state change and the last gear shift, and the Engine 25 cockpit readings at every Strategy 1 entry/exit. LIVE within 3 min of the event, else REBUILT/APPROX from completed bars.
- Tests: new `engine28GearCoach.test.js` (12) + `esMarketMeterCore.test.js` (4); related suites (learning, What-If, Trader View, Engine 18 confluence) 115/115 on main, all pass on the branch (learning count 26 -> 27).
- Waits on: Sentinel on the exact SHA, owner merge, owner sets the flag (best before the ES roll). Owner questions in the PR.

## 2026-12-09 — Engine 1 Learner (scheduled daily run)
- Daily note in `docs/engine1/LEARNING_LOG.md`: midline error avg 10.1 pts over 4 visits today (running 11.6 over 12). 7186–7226 held in its upper half overnight again (+12.1), then the FOMC spike poked 22.75 under it and reclaimed (−9.9). 7268–7308 fought in its lower half from below (−11.5 / −6.8). Paper LONG 7227 → 7288 target (+$752.5) helped by the zones; paper SHORT 7271.5 still open at the run.
- Auto lesson A2 added (7268–7308 lower-half fights from below, 5 visits) — pending owner review. Waits on owner: A1/A2 review, lesson 7 vs zones-file mismatch.


## 2026-12-10 — Engine 3 Lead: rule 16b held midline (2 completed 10m closes) + Dec 9 evening SHORT
- Dec 9 18:46 AZ SHORT A GO at 7,195 (fill 7,192, stop 7,244.25, 3 MES) came inside the 18:40 crash candle (path A, held 2 one-minute cycles): no completed 10m close below the 7,206 midline yet; the next 10m bar came back up. Fill 7,192 was inside rule 16's no-short band (7,186-7,192); the stable GO checks rule 16 only at its start.
- Owner (07:26-07:39 AZ): wait for one more 10m close beyond the midline (= §10.1 held break). Built rule 16b behind ENGINE3_V7_HELD_MIDLINE_ENTRY_ENABLED (default OFF). Check on the v7 trades (completed 10m closes before entry): blocks Dec 4 LONG (-$570, all closes below) and Dec 9 evening SHORT; keeps Dec 7 SHORT, Dec 9 LONG, Dec 9 afternoon SHORT.
- FLAG for Engine 8/9: the Dec 9 evening SHORT's stop 7,244.25 was crossed by the 06:30 AZ Dec 10 10m bar (high 7,259, CPI) but the PAPER trade still showed OPEN at the initial stop at 07:09 AZ.
- Still open: re-check rule 16 at the moment of entry during a GO (owner not asked yet).

## 2026-12-10 — Engine 3 Lead: root-cause audit + OWNER-LOCKED rebuild plan (ENGINE3.md §0)
- Root-cause audit (Project doc `claude/ENGINE3_ROOT_CAUSE_AUDIT_2026-12-10.md`): 11 ways to call, half from old 1m/5m momentum code; decisions every minute mid-candle; rule 25 (2nd-candle entry) computed but never enforced; 14 behaviour switches never replayed together. Same diagnosis as Dec 2; the Dec 2 plan failed because old code was reused and the process was not enforced (incl. this Lead's #709 / #735).
- Owner Dec 10 09:32-09:36 AZ: price-action reading is Engine 3's first priority; build the READER first, then the decision; "lock this in" -> ENGINE3.md §0 (freeze, reader -> check vs owner's chart -> decision -> the rest; golden set; merge gate).
- Generic rulebook for every bot drafted: Project doc `claude/ENGINE_RULEBOOK_FOR_ALL_BOTS.md` (owner review pending, then CLAUDE.md).
- Dec 10 08:04 LONG removed by the owner (Engine 8). Dec 9 18:46 SHORT closed at its stop (-$783.75) but late (Engine 8 asked to investigate only).
- Next: the reader inventory (list of every reading piece: what, timeframe, owner rule or not) for the owner to mark keep / change / drop. No code changes.

## 2026-12-10 — Engine 3 Lead: rebuild step 1, the READER (owner "merge 737 and start step 1", 09:38 AZ)
- New `services/core/logic/engine3/reader/` (readZone.js + readerConfig.js): describes the zone only, never calls. Completed bars; midline holder from 10m closes of the zone episode only (held break / acceptance / defense); 5m detail; stateless; candles named by start time. Doc: `docs/engine3/READER.md` (incl. the inventory of v7 reading pieces: rewritten / dropped / not carried).
- Wired display-only into the v7 record behind ENGINE3_READER_ENABLED (default OFF). 12 reader tests; stable GO + R4 tests pass with it ON.
- First read of the Dec 4-10 cases matches what happened (see READER.md). Next: step 2, compare the reader's story with Brian's chart (`scripts/research/engine3Reader/readAt.mjs`).

## 2026-12-10 ~10:55 AZ — Engine 3 Lead: Chart Reader + Chart Coach locked
- Owner locked (10:52): AI Chart Reader that looks at chart pictures every 10m close, plus its assistant Chart Coach
  (learning loop). Rulebook `docs/engines/ENGINE3.md` §0b, playbook `docs/engine3/CHART_READER.md`, agent files
  `.claude/agents/engine3-chart-reader.md` / `engine3-chart-coach.md`, memory files `docs/engine3/chart/`.
- AI can only block or downgrade a GO, never create one; shadow first; golden set before promotion.
- Building now (branch `engine3-picture-20261210`, switch OFF): all candles 1m–daily, last 30/60/120 min + session /
  1h / 4h / zones-today context, chart pictures (SVG + PNG, no new dependencies).
- Waits on owner: OK for the live AI cost (Claude API key, ~$60/month estimate); merge of this docs PR.
## 2026-12-10 ~11:45 AZ — Engine 3 Lead: Engine 3 pictures (Chart Reader inputs), switch OFF
- New `services/core/logic/engine3/picture/`: every candle 1m–daily, market context (last 30/60/120 min, swings,
  tries, session, 1h/4h, zones today), command-center numbers (Engine 25), three chart pictures (5m close-up, 10m
  dashboard view, 1h macro) as PNG + SVG with no new packages. Job + routes `routes/engine3Picture.js`; script
  `scripts/research/engine3Picture/pictureAt.mjs`; CI `engine3-reader-picture` (also runs the reader tests, which had no CI).
- Lookahead found and fixed during the build (provider 1h bar held the whole hour); a test now guards it.
- Waits on owner: merge, then `ENGINE3_PICTURE_ENABLED=yes`; then the Chart Reader cost OK (~$60/month).
## 2026-12-10 ~12:10 AZ — Engine 3 Lead: Chart Reader AI built (shadow, switch OFF)
- Owner approved ~$60/month (11:50). `logic/engine3/chartReader/` + `routes/engine3ChartReader.js`: reads the three
  pictures + facts at each 10m close with Claude Sonnet 5.5; every read checked (no trade-call wording, invented numbers
  flagged, CONFLICT vs code reader); daily caps 150 reads / $3.50; saved next to the pictures. Tests with a stand-in API.
- Merges 742/743 held for the open PAPER SHORT (3 @ 7074.25, 11:45); scheduled check merges them once it closes.
- Waits on owner: create ANTHROPIC_API_KEY on Render; merge this PR after #743; then switch pictures + reader on.

## 2026-12-10 — Engine 22 Wave Reader: P16 "stand down, but never go quiet" (owner 11:13 AZ)
- Branch `engine22-standdown-reminders-20261210`, PR open, not merged. Root cause of the 22 h silence: after the 12/09 13:30 AZ kill the dead cards published no levels, so the #708 path had nothing to alert on.
- New `logic/engine22/gate/standDownV1.js`: `standDown` block (+ `emergency`: what broke) on engine22WaveStrategy and wave-read-inputs; dead-card `standDownWatch` maps (structural lines already on the card; wick = flag, 10m close = break) phoned by #708; reminders RTH 30 / ETH 60 min, never when Globex is closed; new-extreme alerts (10.00 step). Restart-safe, no history burst. Env switches in ENGINE22.md.
- Tests: new `engine22StandDownP16_20261210.test.js` (12); engine22 suite 927/927 (main 915/915); Engine 3/4/6/wave-read suites 146 fail before and after, same set.
- Not built (owner 11:16 AZ add-on): `recountCandidates` (ranked alternates with P1/P2/R5/P14 checks) — published as NOT_BUILT, never invented. Waits on: review on the exact SHA, owner merge.

## 2026-12-10 — Engine 8 (Claude): owner order ticket (back end)
- Owner (14:11 AZ): "build it now on my dashboard where I can place order and easily place stop loss." Claude may not place real-money orders itself; the owner's own system does, on his click.
- Back end: `/api/trading/ironbeam/owner/{status,order,move-stop,cancel-all}`, header `X-Owner-Order-Key` = `OWNER_ORDER_KEY`; switch `OWNER_ORDER_TICKET_ENABLED=1` (LIVE + `IRONBEAM_LIVE_CONFIRMED=YES`); refused while kill switch on; MES only (typed MESxNN); LIVE max 2, DEMO 3; prices must be on the 0.25 tick, sent exactly as typed.
- Next: dashboard screen (Frye-Dashboard repo), DEMO test (limit bracket with stop, stop-only bracket untested at Ironbeam), owner merge.
- Note: `IRONBEAM_KILL_SWITCH=1` (set 11:47 Dec 10 for the hold) flattens MES in every credentialed account, including the owner's own trades.

## 2026-12-10 — Engine 1 Learner (scheduled daily run)
- Daily note in `docs/engine1/LEARNING_LOG.md`: CPI trend day down (7302 → 7044). Midline error avg 7.6 pts over 5 visits (running 10.5 over 17). 7268–7308 fought on its midline from above (+0.4); 7186–7226 held its upper half overnight again (+10.3, A1), fought below after CPI (−7.5); 7082–7130 broke (−5.5). Paper SHORT 7192 fought a zone that held (−$783.75 at the CPI spike); Dec 9 SHORT +$165 at T1.
- No new auto lesson. Waits on owner: A1/A2 review, lesson 7 vs zones-file mismatch, whether A1 should cover news sessions.

## 2026-12-10 — Engine 26 Manager (Claude): midline ±30 on hold
- Owner (17:20 AZ): keep the §8 buffer (15% width, 2-pt min, approach side). Do not use the ±30 reading area for now. `ENGINE26_MIDLINE_ZONES` is not set on frye-market-backend-1 (off). Engine 3's reader PR #677 (draft) should not go live with the switch until the owner says so.

## 2026-12-10 (afternoon) — Engine 3 Lead: new Engine 3 built and wired (PR #757, both switches OFF)
- Owner talk-through 13:43–14:44 AZ → rulebook §0c (PR #756, merged): 5 GO signals, blocks 15/16/16b, GO end (2×5m past the midline / next zone / opposite call / 60 min no fill), decide at 5m closes, held break = 10m close + 5m hold, Engine 22 alert only (wakes Chart Reader + Zone Learner), stateless, full delete list.
- PR #751 merged: Engine 22 Zone Learner (AI bot) + Engine 22 Zone Developer (AI developer), docs only.
- PR #757: `services/core/logic/engine3/next/` + snapshot wiring + routes `/api/v1/engine3/next/*` + wake watcher + Trader View line + daily review + replay. 30 new tests; full-suite failures unchanged from main; CI green except the known Trader View scope check. Dashboard PR bfrye1973/Frye-Dashboard#304 (the line).
- Replay (Nov 26 – Dec 10): about break-even / slightly negative; ~10 GOs a day, many mid-zone (big stops). Owner 15:07: old-data replay has too many variables for a true result → turn it on, review daily, improve with the 5-point no-band-aid rule (docs/engine3/NEXT_ENGINE.md).
- Waits on owner: merge #757 and FE #304; then `ENGINE3_NEXT_ENABLED=yes` (shadow session), then `ENGINE3_NEXT_LIVE_ENABLED=yes` (Engine 6 PAPER from the new engine). Independent review on the exact commit before merge. To-do: E22 Zone Learner every 30 min + scheduled run.

## 2026-12-10 (evening) — Engine 3 Lead: new Engine 3 simplified, re-audited, fixed (PR #757, both switches OFF)
- Owner simplified §0c (18:31–20:52 AZ): who is winning = last 10m close + the 5m close after it (both above = LONG, both below = SHORT, split = CHOP → NEUTRAL + "Negotiation at the midline" alert); EMA10 ride GO at the midline only with gap ≥ 1× frozen 10m ATR, a candle that closes holding past the midline (A), ride order = limit at the midline → market only inside the zone after 5 min → no chase (B), entry = 2nd of two candles in a row (C); a blocked ride candle waits for a new midline hold (20:52). GO ends: chop, other side winning, next zone, EMA10 cross (ride). No time limit; leaving the zone never ends a GO. Grades dropped (Zone Lab learns grading, docs/engine3/GRADING.md). Engine 4 still confirms every trade incl. the ride (20:16).
- Buffer back to 15% (PR #762, merged).
- Two ChatGPT re-audits + Engine 4 audit: Engine 3 side all fixed. Replay now uses Engine 26's own visit code and the live entry rules; fail closed on no price / short history / partial ATR; entryOk "no" on unhealthy data; failed wakes retried. Latest code commit `344a4c1` (docs `49aa8e8` after). Engine 3 tests 113/113; full suite = main's failures.
- PR #764 (Engine 4 visit from Engine 26, switch `ENGINE4_V8_ENGINE26_VISIT_ENABLED` OFF) merged 21:00 AZ (no open trade). That switch must go on before or with `ENGINE3_NEXT_LIVE_ENABLED`.
- Engine 6 (#763): 2-cycle skip + 8-point removal coded; still to prove every base denial survives, Engine 4 receipt check, labels / switch matrix. Engine 8/28: ride order assigned.
- Engine 22 Zone Learner: two hourly scheduled tasks (:05 and :35 CT, weekdays) = every 30 min; notes on a day branch, one PR after the close (owner merges). Agent file updated to 30 min / 15% on #757.
- Waits on owner: auditors re-audit #757 at `344a4c1`; release approval; then merge #757 + #763 + FE #304 and turn on shadow, then live.

## 2026-12-10 — Engine 22 Wave Reader: P16 follow-ups (Sentinel review of #744)
- Branch `engine22-standdown-followups-20261210` on #744's head (rebase onto main after #744 merges). #744 unchanged.
- Re-arm after a break (reclaim close = new break, wick back = flag); shared CME equity holiday / early-close calendar (`logic/calendar/cmeEquityFuturesCalendarV1.js`, also the count gate session: holidays are no longer UNKNOWN); UNKNOWN reminders wait for the gate debounce; stand-down + reminders on Engine 22 build failure; archive seed / "since <window start>" label for high / low since.
- Tests: new `engine22StandDownFollowups20261210.test.js` (6); engine22 suite 933/933 (main 915/915, #744 927/927); Engine 3/4/6/wave-read suites 146 fail before and after, same set.
- Next: recountCandidates (report to the coordinator before starting). Waits on: review on the exact SHA, owner merge.

## 2026-12-10 — Engine 22 Wave Reader: P16 follow-ups round 2 (Sentinel review of #745)
- Branch `engine22-standdown-followups2-20261210` on #745's head (rebase onto main after #744 / #745 merge). #744 / #745 unchanged.
- Build-failure UNKNOWN runs keep the stored KILLED episode read-only (reminder: kill start / reason + "engine data unavailable since <t>"; continues exactly after recovery); reminder text never prints "?"; Good Friday 2026 = 08:15 CT abbreviated equity session (verify flags resolved); archive seed only from the live contract.
- Tests: new `engine22StandDownFollowups2_20261210.test.js` (4, incl. the flap scenario); engine22 suite 937/937 (main 915/915); Engine 3/4/6/wave-read suites 146 fail before and after, same set.
- recountCandidates still on hold for the owner's go.
- Sentinel #747 changes: gate OK closes the stored episode (KILLED -> OK -> failure never revives the old kill); frozen high / low labelled during outages. engine22 938/938.

## 2026-12-10 — Engine 22 Wave Reader (Claude): Wave Reader AI + wave overlay + Wave Coach (PR #761)
- Owner 12:31 / 17:16 AZ: build an AI bot like Engine 3's Chart Reader; cost is not the concern. Built on Engine 3's live pictures + Claude call (reused, not duplicated). SHADOW; switches `ENGINE22_WAVE_OVERLAY_ENABLED` / `ENGINE22_WAVE_READER_ENABLED` OFF.
- Reads every 10m close + on events (#708 status change, gate KILLED / UNKNOWN, stand-down extreme); fixed JSON (counts, fib respect, wave end + roll from NEXT row, EMERGENCY recounts, CONFLICT, change-my-mind); `aiWaveRead` on wave-read-inputs; JSONL log; Pushover CONFLICT / EMERGENCY / REACTION (one per bar per kind). Wave Coach agent + grading script. Docs: ENGINE22.md "Wave Reader AI", `docs/engine22/wavereader/`.
- Facts fall back to Engine 3's picture bars when the snapshot 10m bars are empty / stale (seen 12/10 from ~12:10 AZ).
- Tests: new 16/16; engine22* 0 failing before and after; Engine 3 picture / chart reader 23/23; Engine 3 pictures byte-identical with the overlay off (golden hashes).
- Waits on: Engine 3 Lead OK (renderer layer in chartModel / makePictures / engine3Picture), owner merge, then owner sets the switches on Render (est. 10–12¢ per read, ~$15–18/day).

## 2026-12-09 — Engine 22 Manager (new chat): start ritual, #708/#718 merged, training plan locked
- Start ritual done (handoff, rulebook, Learner Handbook, owner decisions, live wave-read-inputs). Flag to owner: Subminute pullback 7255.25 with 10m closes below the (1) top 7272.25, so "(4)" overlaps (1); alternate = C extended to 7212.00, wave 1 → 7295.25 (feed; owner chart 7295.75), wave 2 down. Waiting on the owner's count before the card update.
- Master Sheet tab Wave-End Proposals added; step 3b added to the three wave-read scheduled tasks; Learner step 4b grades proposals.
- Merged on the owner's words: #718 (handoff), #708 (status-change phone alerts; rebased, code identical to Sentinel-approved f8f672f).
- Owner locked the training game plan (handoff §4c, OWNER_DECISIONS 12/09 09:54). Owner answers wave-end proposals yes/no in chat.
- Next: step 1 (score past wave ends through APPROACH / REACTION); owner's count decision; then the card update and step 2.

## 2026-12-09 — Engine 22 Recorder: Submicro A-B-C-D-E waiting on direction; Subminute (0) (owner 10:51 AZ; P15)
- Owner 10:51 AZ: "just update submicro saying were are abcde pattern waiting on direction no trades should be taken". Degree per owner 10:06 AZ (Submicro, not Subminute; Subminute = 0).
- From 17:51Z (earlier views unchanged): Submicro card = A-B-C-D-E points (CANDIDATE), no fib list / targets, two watch lines (DOWN 10m close < E 7213; UP through 7280.50 then 7295.25), kill 7190.00 unchanged. Subminute card = (0), live:false. Minute card unchanged (byte-identical in tests).
- Five new owner anchors `submicro.tri.*` with `ownerQuote` + `ownerQuoteAz`; the five `subminute.*` anchors end at 17:51Z; policy decision `submicro-abcde-waiting-direction-20261209`.
- Engine 3/4 shared reader: Submicro not read (`SUBMICRO_CARD_SHAPE_UNKNOWN`) = no expectation (fail closed). Engine 6 permission byte-identical. Engine 6 advisory context shows the new Submicro stage (display only).
- PR #726. Tests: new `engine22SubmicroAbcdeWait20261209.test.js` (10); Engine 22 suite 925/925 (main 915/915).
- Waits on: Engine 3 Lead OK of the reader effect, Sentinel, owner merge; owner C price; manager writes the Sheet rows and the OWNER_DECISIONS entry (on #720 to avoid a conflict).

## 2026-12-11 — Engine 22 Recorder: Submicro P14 A-B-C after the Minute (ii) low (owner 06:05 AZ), PR #726 updated
- Owner 06:05 AZ: "i agree … have them put that in submicro strategy card so system knows whats going on. once thats in ai bot can start doing its job." #726 rebased on main.
- From 13:05Z (earlier views unchanged): Submicro = P14 A 6990.50 / B 7083.25 / C retest in progress (running low since B); C retest levels 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25; must hold A; P14 confirm 5 up from C + 10m close > 7083.25 (owner confirms); bear case. Minute = (ii) end CANDIDATE 6990.50, hard limit 6982.50 unchanged, (iii) not started. Subminute stays (0).
- One stop line anchor `minute.w2.stop.line` = 10m close < 6982.50 (Minute (ii) hard limit), watched from B's bar close 12:00Z (Sentinel #726). Owner to confirm 13:05Z-13:43Z; owner confirmed 06:43 AZ ("Yes1  6982.50 is correct"). 7190 / 7209.50 / A-B-C-D-E anchors end at 13:05Z.
- 10m close below A 6990.50: A-B-C void, "Minute (ii) still running — watch for a new low", Minute (ii) end NOT_DONE, Engine 3 LONG cancelled, one alert, gate OK (no stand-down). 10m close below 6982.50 (also before 13:05Z, after B): COUNT DEAD on both cards, gate KILLED, P16 stand-down. Rule written into WAVE_RULES P14(d) / P10; OWNER_DECISIONS 06:05 + 06:43 entries.
- Count gate: OK from 13:05Z (new lines, none fired) — re-allows trades under C1. Engine 3/4 reader: Submicro C DOWN, expected side LONG, invalidation A 6990.50. Engine 6 permission byte-identical in tests.
- Replay caveat: the 12/09 17:51Z – 12/11 13:05Z views come from this PR's A-B-C-D-E card, which was never on main; Replay of that window will not match what LIVE published (LIVE showed the 12/08 Subminute / superseded Submicro cards then).
- Tests: new `engine22SubmicroP14Abc20261211.test.js` (13). Engine 22: 961/962 (main 938/939). The one failure on both, `engine22WaveReaderAI.test.js`, is pre-existing on main: Sentinel's run shows a picture-hash mismatch (in this sandbox the file also cannot load `express`, so the hash check could not be reproduced here).
- Waits on: Engine 3 Lead OK, Sentinel, owner merge; owner stop-line choice; owner C when set; Sheet rows + OWNER_DECISIONS entry (manager).

## 2026-12-11 — Engine 22 Recorder: card ladder consistency (owner 07:08 AZ) + P14 examples (owner 07:10 AZ)
- Owner 07:08 AZ: "tell your agents when updating cards to be consistent. why did he only leave 3 fib extensions. he needs to leave 6 fib extensions like the rest of them." Root cause: the #726 P14 C retest builder hand-picked 0.5 / 0.618 / 0.786 from the shared ladder (the only card that did; every other retracement card since the 12/03 standard uses all five + hard limit). From the six-box switch (16:30Z) it uses the full ladder (0.236 7061.25 / 0.382 7047.75 / 0.5 7037.00 / 0.618 7026.00 / 0.786 7010.25 + 1.000 = A 6990.50); before 16:30Z the card is what main published (3 rows).
- Guard: `engine22CardLadderConsistency20261211.test.js` scans every recount era since 12/03 23:30Z and fails if a live retracement card publishes fewer than the 6 rows. WAVE_RULES P3 "Card consistency"; `.claude/agents/engine22-recorder.md` / `engine22-wave-reader.md` lines.
- EXAMPLES.md: the owner's 4 P14 cases (Apr 2025, Spring 2026, Nov 2026, Dec 2026) + today's live case as an owner projection (owner 07:10 AZ): C zone 7032.25 → 6995.25, most likely 7009.00 → 6995.25 (~0.786 7010.25), C above A 6990.50; APPROACH within 3.00 of that zone.
- Engine 3 / 4 readers: unchanged level set (readerRatios 0.5 / 0.618 / 0.786; hard-limit row skipped). Count gate and Engine 6 permission identical across the switch.
- Tests: Engine 22 973/974 (main 961/962; `engine22WaveReaderAI` fails on both: `express` not installed here). engine3*/4*/6*: same failing set as main (environment).
- Follow-up (same PR): six visible boxes from **2026-12-11T16:30Z** (one switch, an owner decision in the anchors file with effectiveFromUtc; Sentinel #765: no past switch times) (owner 07:08 AZ + 07:21 AZ "where are the minute 2 down new fibs too"). Shared `retraceSixBoxLevelsV1` / `retraceOneLevelV1` add 1.000 as a 6th `levels` entry ("1.000 — hard limit / must hold" where = hard limit; `hardLimit` kept), also wired into `withRetraceStandard` for future W2/W4 cards. Submicro P14: + 1.000 6990.50. Minute (ii): six boxes of (i) 6982.50 → 7438.25 (… / 1.000 6982.50 hard limit / stop line), status from closed 10m bars (TOUCHED / BROKEN_ON_CLOSE, stored once final) in the P14 touch layer, `w2EndCandidate` 6990.50 depth 0.98, one NEXT row (no numbers). fibLevels passes the new fields + `BROKEN_ON_CLOSE`. Guard test requires 6 entries from the switch on both live cards.
- Sentinel #765 fixes: one switch from the anchors file (16:30Z; before it every view = main, checked by hashing cards + touch layer + fibLevels + Engine 3 at 555 times vs main); hard-limit rows `displayOnly` (Engine 3 `readSubmicroCard` skips them and reads `readerRatios`; Engine 4 v8 `context.js` skips them) — needs the Engine 3 Lead's OK; W4 sixth box capped at the hard limit; `BROKEN_ON_CLOSE` in the #708 vocabulary (normal priority; older closes seeded silently).
- Frontend not checked (other repo): if the Minute card still says "Targets: none published", the dashboard may read `next.levels`; the NEXT row is in `next.rows` / fibLevels `nextRows`.
- Waits on: Engine 3 Lead OK, Sentinel, owner merge.

## 2026-12-11 — Engine 26 Manager (Claude): visit continuity v2 (#771)
- Cause of visit restarts at 09:00/09:19/09:34/09:38: server OOM-killed (2 GB limit) 9 times this morning (07:06–09:36 AZ) plus 9:00 deploy; each restart lost the previous cycle and the re-entry rule minted a new visit.
- Fix behind `ENGINE26_VISIT_CONTINUITY_V2` (default OFF): completed bars decide exits, continuing visits keep start, hold on missing inputs (15 min), last location saved on persistent disk. 9 new tests; replay of Dec 11 gives one visit.
- Pre-existing failing tests on main (not CI): tests/engine26/, engine26BPipeline #35, 26B geometry 105–109, rollover 111–112 — unchanged.
- Waits on owner: merge, then switch flip; separate decision on the memory kills (plan size / memory use).

## 2026-12-11 — Engine 22 Knowledge Base teammate: shared knowledge base + Lesson #16 (owner 10:12–10:15 AZ)
- New `docs/engine22/knowledge/` (README, HANDBOOK moved from the project doc, LESSONS, EXAMPLES, MEASURED_RATIOS, GRADED_CALLS, IMAGES); `wavereader/EXAMPLES.md` / `LESSONS.md` are pointers. One loader `logic/engine22/knowledge/loadKnowledgeV1.js`.
- Root cause found: the Wave Reader AI got EXAMPLES / LESSONS trimmed to 6000 chars each inside the facts (EXAMPLES was 6120, tail cut) and never saw the Handbook, measured ratios or graded calls. Now the whole knowledge base rides in the system prompt (+~8.5k tokens/read ≈ +$0.017/read, ~+$2.40/day — owner OK needed as a new cost). The invented-number check still uses facts only.
- Owner pictures: Render disk `/var/data/replay/engine22/knowledge/images/`, routes `GET /api/v1/engine22/knowledge[/images[/:name]]`, `POST …/images/:name` (`x-owner-key` = `ENGINE22_KNOWLEDGE_OWNER_KEY`, not set yet). Waiting on the owner to re-send the 4 P14 pictures + the 12/11 10:06 (A)-(B)-(C) chart.
- Lesson #16 (owner-approved 10:15): a finished smaller a-b-c may be only (A) of the next degree up. EXAMPLES #10; Handbook Part 5 + checklist; OWNER_DECISIONS entry.
- Agents: wave-reader-ai and wave-coach point at the knowledge base. Tests: new `engine22KnowledgeBase20261211.test.js` (8); Engine 22 1005/1006 (the 1 failure is the pre-existing picture-hash test, fails on main too).
- Next: Learner task + wave-read tasks read the knowledge base (step 1 loader for tasks); step 2 (AI gets 4h + longer 1h pictures); step 4 blind test. Waits on: Sentinel, owner merge, owner OK of the cost, owner key on Render, pictures.
## 2026-12-11 ~11:00 AZ — Engine 22 Recorder: Submicro red (A) a-b-c, red (B) down (PR #775)
- Owner 10:27–10:29 AZ. From 18:30Z (anchors decision `submicro-red-a-abc-20261211`; before it = main, tested byte-identical): Submicro red (B) DOWN card (six boxes of 6990.00 → 7126.50), red (A) a-b-c CANDIDATE, c = 1.0 × a TAGGED, owner notes (B) ~7008.25 / (C) ~7164, void on a 10m close below 6990.00; stop line 6982.50 unchanged (same killRule, count gate identical). Minute: inside text only. P14 card kept as `p14History` (its touch store keeps running the Minute ladder / stop statuses). Row keys `redB.*` so pre-switch touches seed silently.
- Engine 3 reader: wave B DOWN corrective → expectedSide LONG at readerRatios 0.5 / 0.618 / 0.786 (7058.25 / 7042.25 / 7019.25); same side and design as main's P14 card.
- Tests: new `engine22SubmicroRedAAbc20261211.test.js` (8). Engine 22 981/982 (only `engine22WaveReaderAI` fails, as on main). engine3*/4*/6*: 708 pass / 149 fail, same failing set as main (environment).
- Waits on: Engine 3 Lead OK, Sentinel, owner merge; if deploy is after 18:30Z, move `effectiveFromUtc` to at/after deploy (one line).

## 2026-12-11 ~13:00 AZ — Engine 8: owner ticket live price + safety fixes after a LIVE 3-lot short
- Merged today: #781/#307 (live price of the ticket's contract), #769 (Ironbeam fill recorder).
- What happened (LIVE, MESZ26): owner sent SELL 1 @7102, then "changed" it to 7099 by sending again (a second order), then a third. Ended SHORT 3 @7098.25 with a stop on 1. Cancel all removed every stop. Close Position cancelled, then failed (flatten capped at the 2-lot entry cap) → short 3 with NO stop. Fixed by Render-shell scripts: STOP BUY 3 @7105, then BUY 3 market → flat (~+4.75 pts).
- Lessons: (1) a cap that only checks each order is not a cap; count position + waiting orders. (2) Never cancel a stop before knowing the close can go through. (3) Closing/protecting/moving a stop must never be limited by the entry size. (4) The kill switch had the same partial-close bug (closed min(qty, cap)).
- Fix PRs: backend #785 (cancel one order, total cap, no order against an open position, Protect position, Close any size + pre-check, move stop any size, kill switch closes all), dashboard #309 (order rows + Cancel, duplicate tick-box, NO STOP warning + Protect, wrong-side block). Independent review running; waits on owner merge.
- Still open: 3 PM break wipes Ironbeam order visibility (#731 docs unmerged); demo AUTH_FAILED; journal archive + Ironbeam→journal; paper auto entries on hold.
- Review (engine28-reviewer, 2 rounds): fixed close-failure honesty, waiting-entry stops not counted as protection, one action at a time per account + just-sent orders count 20 s, confirm before cancelling a position stop, Protect refuses without a quote, unclear place = "may have been sent", size check. Mirror prefers its own bracket stops, falls back to the old symbol match so trailing never breaks. The lock/20 s memory live in one server process (fine while Render runs one instance).
- Before real-money use of the new rows: one DEMO order-list capture (bracket working, then filled) to confirm Ironbeam's child-order shape.

## 2026-12-11 — Engine 1 Learner (scheduled daily run)
- Daily note in `docs/engine1/LEARNING_LOG.md`: up day (6990.5 → 7128.75, close ~7083). 6988–7034 held overnight (fight +4.5; the run under 7000 stayed inside the zone); 7082–7130 fought 3 h (whole-zone −4.7, band measures on the midline), poked 18.75 under late. Edges sat where price turned (1.25–2.5 inside, four times). Midline error avg 13.2 over 4 visits (4.6 for the two full visits; two 1-point edge turns ±21); running 11.0 over 21.
- No Strategy 1 trades today. No new auto lesson. Waits on owner: A1/A2 review, lesson 7 vs zones-file mismatch, gap-parking (3 days, conflicts with rule 7), whether 1-point edge turns count.

## 2026-12-11 ~16:30 AZ — Engine 29 Manager (Claude): v2 rewrite plan agreed + Step 0 baseline (#792)
- Audit of Engine 29 on main `1fddfb2`: ≈24.4k lines; 650 KB output per build (304 KB raw ES bars); the global `dataDegraded` is always true (FRED has no 1H), so Engine 27 / parity / Redline treat Engine 29 as degraded. Trap store is ephemeral, no build lock, legacy 10m labels fire on immaterial moves, and the 10m live + Squeeze v2 observation read the forming bar (R1).
- Game Plan v2 agreed with ChatGPT Engine 29 on #792 (ChatGPT AGREE 7638429869). Owner approved Step 0 (16:19) and D1 (the weekly read moves to a shared `crossMarket/` module).
- Step 0 PR: `docs/engines/ENGINE29.md`; `docs/engine29/STEP0_{FUNCTION_INVENTORY,DEPENDENCY_INVENTORY,BASELINE}.md`; golden v1 harness + fixtures + `engine29V1Golden.test.js`; read-only `inventoryDependencies.js` and `extractReplayCohorts.js` + tests; CI `engine29-v1-baseline.yml`. Docs, tests and read-only scripts only.
- ES Replay holds 9 trading days (Nov 30 – Dec 11), **missing Dec 4**. The receipts dir on the Render disk is unverified.
- Rev 2 (ChatGPT review F01–F04 on PR #793): coverage judged against the expected Globex session (VERIFIED/PARTIAL/MISSING/SAMPLED; no false 'continuous'); a safe receipt reader (exact names, no symlinks / outside paths / oversize, O_NOFOLLOW + fstat, max-files); no writes in receipts mode; per-day provenance. 15 script tests. Docs: golden boundary, R2/R3 clarified, exact read-only production command (not yet authorized).
- Rev 3 (ChatGPT F05): --from/--to are ES session days; source folders/dates (UTC receipts, AZ ES Replay) derived from the session calendar so each session's evening opening is read; out-of-range sessions excluded and counted; provenance per source date. 19 script tests (EST, EDT, HTTP, regression guard).
- Waits on: ChatGPT exact-SHA re-review, owner merge, separate owner OK for the one-time read-only receipt scan, owner decisions D2/D3/E3–E6/R1.

## 2026-12-11 ~17:20 AZ — Engine 29 Manager (Claude): Step 0 merged, receipt scan, Step 1a started
- #793 merged (owner 17:02). Owner ran the read-only receipt scan in the Render shell. Results on #792: 9/15 sessions complete, Dec 4 present in receipts, 10m live ≈66 direction flips per session with 55% on not-material moves, Parent ≈5 changes per session, global dataDegraded 100%, 37 corrupt receipts.
- Step 1a (owner go 17:13): `logic/engine29/publicOutput.js` drops raw OHLC arrays from the persisted file and the GET route (live file 1,113 KB → 369 KB with compact JSON). Engine 25 authorities, parity, validateCanonical, downstreamContext and replay selection are identical on the live output. CORS/auth audit is in the PR.
- Next: 1a review (ChatGPT) + owner merge; then 1b (durable trap store, atomic receipts, build lock), 1c (health/isolation); the frontend poll change is a separate Frye-Dashboard PR.
- 17:23 #794 merged (owner). Live GET verified: 379 KB, raw bars summarized, downstreamContext.v1 present.
- Step 1b PR: trap campaign → `/var/data/replay` + a one-time copy of the legacy file (never overwrites); receipts written temp → fsync → hard-link (append-only, no truncated receipts); one-build lock across cron / dashboard refresh / bootstrap (skip, don't queue; stale after a dead pid or 10 min). Update routes report `SKIPPED_LOCKED`.
- 17:45 #795 merged (owner). Step 1c PR: optional lanes isolated (`laneIsolation.js`; trap / squeeze / live monitor / participation / ES price action / bigger picture publish UNAVAILABLE instead of aborting; the ES anchor and market bundle still fail closed); a failed trap lane holds the prior campaign unchanged; additive `engine29Health` (`health.js`). On the live Dec 11 output: criticalDataDegraded=false, legacy flag explained only by GROUP:ratesDuration, ratesIntraday NOT_APPLICABLE, ETFs SESSION_CLOSED after RTH. Session-aware freshness is shadow only.
- 18:53 #796 merged (owner); Step 1 complete. Owner review rule: ChatGPT only for big changes (see ENGINE29.md).
- Step 2 PR (shadow): `logic/engine29/v2/buildLiveTenMinuteV2.js` gives completed 10m bars only, NO_MATERIAL_MOVE, a stateless anti-flip working direction (flips only on a material 20m move; one opposite bar = PULLBACK/BOUNCE), reuses v1 `detectConsolidation` (now exported, unchanged), and reports the relation to the Parent. Published at `marketCharacter.vnext.liveTenMinute`; single squeeze verdict (Squeeze v2) at `marketCharacter.vnext.squeezeVerdict`. Local check on ~10 days of ES 10m bars: v1 direction rule (completed bars) 1.84 flips/h → v2 1.14 flips/h; v2 uses quiet states on 100% of not-material bars. Accuracy not yet measured.

## 2026-12-11 ~20:45 AZ — Engine 29 Manager (Claude): game plan locked (Volume Turn add-on, weekend timeline)
- #797 (Step 2 shadow) and Frye-Dashboard #312 (shadow card) merged. D2: Engine 4 owns the vote.
- Owner approved the **Volume Turn add-on** direction (20:38): shadow add-on next to Engine 25, read-only, finished 10m candles; 10m volume/breadth, 1H rolling over (2 readings in a row), speed of turn, divergence vs QQQ/RSP/MDY/VIX, agreement, position in zone. Engine 29 left out; Engine 29 Step 4 moved out. Plan: `docs/engines/VOLUME_TURN_ADDON.md`.
- Found: Engine 25 10m updates every 10–21 min (not every 10); Engine 25 30m observation dead since Oct 30; Engine 6's distribution-pressure feed is all null. Parked for the Engine 25 rewrite.
- Next: Sat — add-on check step (timing, cost, QQQ/RSP/MDY/VIX data) then shadow build PR. Sun — Engine 29 Steps 3 and 5, deploy before 4 PM AZ. Mon Dec 14 — live testing.
- Waits on owner: merges, any extra data cost, dashboard preview, `ENGINE_CRON_TOKEN` confirm.
- 21:23 AZ addendum: researched Engine 25 10m/1h sector cards (5,470 stocks) and Engine 29's 10m tiles on Dec 11 — `docs/engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md`. 10m cards flipped within ~10 min of the low (8:12) and high (9:52); 1h lagged ~1 h. Owner approved a **10m cards v2 in shadow** beside v1 (count all volume, relative-volume weight, S&P 500 view, regular-session only). Correction: stock market opens 7:30 AM AZ; early low coverage was pre-market.

## 2026-12-12 — Engine 25 Builder (Claude): Volume Turn add-on (#801)
- Part A check posted on #801: 10m history gaps come from 502s on backend-1 hitting the 5-min Engine 25 Live Refresh cron (each 10m candle gets ~2 chances); dedupe by `sourceTimestamp` is correct. QQQ/RSP/MDY/VIX 10m bars are fetched by Engine 29 but only in memory.
- Manager decisions: own bar fetch (option b, existing key, Engine 29 untouched); optional live-refresh step OK; archive catch-up fix and cron `-f` change wait for the owner; 502s go to the owner.
- Part B PR (shadow): `services/core/logic/engine25/volumeTurn/`, `jobs/updateEngine25VolumeTurn.js` (optional `engine25_volume_turn_shadow` step after `engine25_participation`, always exits 0, 45s cap). Own gap-free 10m series from `data-archive-10min`; writes only `/var/data/replay/engine25-volume-turn/state.json` and `turns-YYYY-MM-DD.jsonl`.
- Next: manager + Sentinel review; owner merge before Mon Dec 14 (not while price is at a zone). Then 2–3 weeks of scoring.

## 2026-12-12 — Engine 26 Manager (Claude): ES Master line on the chart; ops
- Owner raised the server to 4 GB (OOM kills on Dec 11). #800: no merges or server setting changes while price is at a zone (CLAUDE.md).
- ES Master line (owner Dec 12): backend #807 `GET /api/v1/futures/es-master-history` (ES Master every 10 min since Nov 23 2026, rebuilt from saved bars with the live formula; display only), frontend Frye-Dashboard #313 (Indicators → "ES Master line": 20 EMA colored red <50 / yellow 50–62 / green 62+, off by default). Owner skipped the preview ("make it live, fix there").
- Research (not in repo): 2-month rebuild Oct 13–Dec 11 — yellow periods were not clearly choppier than red; green the choppiest; small samples. Owner's thesis: Strategy 1 does best when ES Master is yellow (3/3 yellow-entry paper trades won so far).
- Next: owner tests the line; adjust EMA length / cut-offs if asked. Saved live ES Master snapshots only exist since Nov 30.

## 2026-12-12 — Engine 26 Manager (Claude, dev): ES Master history accuracy fix + six months
- Oct 23 history (#809) confirmed live: 4,893 rows Oct 22 17:00 AZ → Dec 11 15:00 AZ, 0 approximate.
- Accuracy vs 394 saved live readings (every 30 min, Nov 29 – Dec 11; computed locally with the repo code on the same Polygon bars, identical to the live endpoint): median 0.66 pts, 90% within 2.34, same color 95.4%.
- Cause found: Polygon labels an ES daily bar with 00:00 UTC of the day its session opens, so the history read the session's finished daily bar early (lookahead) and built the forming day from the wrong 10m bars. Fix: daily bars re-timed to the 17:00 Chicago open → median 0.23, 90% within 1.95, same color 96.4%. Remaining gaps: the live meter also counts the 10m bar still forming when read.
- History back to Jun 23 2026: one continuous ES series across rolls (Engine 11 calendar; ESM6→ESU6 Jun 14, ESU6→ESZ6 Sep 13), older prices back-adjusted by the price gap at each roll; the newest contract = the live route's. `futures/ohlc` reads an EXPLICIT expired contract directly (root ES unchanged); `days` cap 800. Readings before the Sep roll use continuous bars (cleaner than what the live meter read then from one contract).
- Next: after merge, check the endpoint's `contracts.failures` is empty and `approxCount` 0; re-run the accuracy check on the live endpoint. ESZ6→ESH7 calendar roll is Sun Dec 13 17:00 CT; the history follows whatever contract the live route resolves.

## 2026-12-12 ~11:30 AZ — Engine 25 Manager (Claude): Engine 25 team set up
- Owner made Claude the Engine 25 Manager and asked for an AI developer team; full Engine 25 rebuild (like Engine 29) after the cards rewrite.
- Added `.claude/agents/engine25-manager.md`, `engine25-cards-developer.md`, `engine25-reviewer.md`; builder now reports to the Engine 25 Manager. New `docs/engines/ENGINE25.md`, `docs/engine25/STATE.md`; README + CLAUDE.md roles updated.
- Waits on owner: merge (docs only); 1h shadow OK; private repo + token.
## 2026-12-12 — Engine 25 Builder (Claude): 10m + 1h Index Cards audit
- `docs/engine25/INDEX_CARDS_AUDIT_2026-12-12.md` (docs only). Checked the ChatGPT index-card write-up: mostly right; wrong on "20 days" (env var unused), hysteresis never persists, the 10m header breadth/momentum are ETF/SPY-based.
- Top findings: stale stocks counted as current; pre-market in the lookback; cards run and publish on weekends; every 10m candle published twice; 54 % of volume uncounted; 1h uses different rules + extended hours; 1h risk-on misses Tech and Health Care (raw sector names).
- Waits on owner: pick which fixes (Part 4); live-output fixes need a preview first.
## 2026-12-12 — Engine 25 Builder (Claude): 10m sector cards v2 shadow (Assignment 2)
- Volume Turn add-on PR #802: CI green, no reviews yet — waits on manager + Sentinel + owner merge (before Sun 4 PM AZ, not while price is at a zone).
- Built 10m cards v2 in shadow (`docs/engine25/TEN_MIN_CARDS_V2.md`): every stock's own finished candle counts, relative-volume weight vs same time of day, S&P 500 view beside all 5,470, regular session only, v1 new high/low kept; v1 replica on the same candles; turn scoring script (who flipped first, lag, points from low/high, false flips). 26 synthetic tests.
- Shadow workflow is OFF until repo variable `ENGINE25_10M_V2_ENABLED=1`; publishes only to `data-shadow-engine25-10m-v2`. v1 files/jobs untouched.
- Pre-existing failure on main (not mine): `tests/test_sector_volume_contract.py` EOD aggregation.
- Waits on owner: merge; turn on the variable; OK that live v2 adds ~214k Polygon calls/day (same as v1); OK for a one-time ~5.5k-call replay download.

## 2026-12-12 ~10:15 AZ — Engine 25 Builder (Claude): cards v2 review round 1 (#805)
- ChatGPT Index Sector Manager + new Index Sector teammate (#806) reviewed #805/#803/#804. Accepted their changes on D1–D12 incl. D9 (no in-place header replacement); "S&P 500 constituents" label.
- #803 updated at 0bff6f7: 1h built from the same 10m scan; NYSE calendar; fetch status + fail closed; adjacent-slot direction; per-sector status + denominators; weighted metrics null without baseline; safe publish; scoring on availability time. 35 tests, CI green. Reply: #805 comment 7655943947.
- Waits on: teammate SHA review + 3 open numbers; Brian — what dispatches the v1 workflows (his account token), Polygon plan/licence for shadow calls + baseline cache.

## 2026-12-12 ~11:30 AZ — Engine 25 Builder (Claude): cards v2 review round 2 (#805)
- Teammate A–E + manager rulings applied: 1h endpoint rule + slot diagnostics, unknown volume + reconciliation, metric statuses + proportional floor, DEGRADED sectors, calendar/baseline fail closed, publication provenance (no backdating), slow 10-hour comparator. 1h OFF by default (owner OK pending). Output only to a private repo (Massive Stocks Advanced = individual use). 44 tests.
- Dispatcher found (owner screenshot): Windows Task Scheduler on Brian's PC — Ferrari 10m Scheduler (every 10 min, every day), Ferrari 1h, Ferrari 30m, Ferrari 5m Pulse.
- Owner requirements logged on #805: 10m/1h during ES hours (phases incl. new 23/5 overnight stock session), 4h + EOD in scope.
- Waits on Brian: 1h shadow OK, private repo + token, merge/enable.

## 2026-12-12 ~11:45 AZ — Engine 25 Manager (Claude): owner decisions
- Merged #813 (Engine 25 team) and #804 (10m + 1h audit), owner OK.
- Owner: **yes to the 1h cards v2 in shadow (test mode)**. **Finish 10m and 1h before starting 4h / EOD.**
## 2026-12-12 ~11:30 AZ — Engine 29 Manager (Claude): Step 5 done (replay); Step 3 moved to Engine 25 rebuild
- Step 5: replayed the live 30m Parent and 3 faster "end of move" rules on the ES 10m archive (Nov 19 – Dec 11). No faster rule ended moves at a better price; the fastest added false ends (40% vs 24%). Recommendation for D3: keep the live rule. `docs/engine29/STEP5_PARENT_VARIANTS.md`, script `services/core/qa/engine29Step5/`.
- Owner: Step 3 (weekly read out) moves to the Engine 25 rebuild (Engine 25 team).
- Next for Engine 29: fix the 10m/1H cards in shadow (finished candles, rename "Breadth 10m", hide Credit/Financials, two-sided 1H); live v1-vs-v2 watch from Mon Dec 14; Step 6 later.
- Waits on owner: D3 confirm, `ENGINE_CRON_TOKEN` confirm.
- 11:57 AZ: owner locked the Engine 29 **card rebuild game plan** (ENGINE29.md "Card rebuild game plan"): 5 cards (ES Active Move, 1H Bigger Picture two-sided, Live 10m Read, Squeeze on 5m, Levels & Traps on Engine 22 Submicro levels); 1W → Engine 25; chart indicator; LONG/SHORT RISK warning flags (Engine 6 use = owner decision); Engine 29 Tracker after the rebuild. Case #1 = Dec 10 7:15–8:30. Next: code audit card by card.

## 2026-12-12 — Engine 29 developer (Claude): card-by-card code audit (Assignment 1, #818)
- `docs/engine29/CARD_AUDIT_2026-12-12.md` (docs only, no code). Keep: 30m Parent rule, Live 10m v2, Squeeze v2 campaign pattern + Engine 25 breadth read, trap plumbing (completed bars, campaign store). Replace: 1H Current Pressure (stress-only, forming 1h bar, mixed 30m inputs), squeeze clock/failure rule (10m + Engine 25 clock → finished 5m, last higher low), trap levels/rule (slow levels + 30m/1H/participation gates → Submicro levels, poke + 5m close back inside).
- Submicro levels: shared reader `readEngine22SubmicroCard` (engine3/v7/sourceEngine22.js) on `strategy-snapshot-es.json`; today redirected to the Subminute card. ES 5m: existing `fetchFuturesBars` 5m (+1 call/build, ~460/day).
- Waits on owner/manager: Q1–Q8 in the audit (Submicro level set, best price, P0-C difference, 5m squeeze numbers, 1H two-sided rule).
## 2026-12-12 ~12:50 AZ — Engine 29 Manager (Claude): card rebuild decisions locked
- Merged #812 (Step 5 + card plan) and #816 (Engine 29 developer). Developer's card audit: PR #819 (docs only).
- Owner decisions locked in ENGINE29.md "Card rebuild decisions": traps/squeezes two ways (in-zone → warning flags; always-on → chart + Tracker); owner's rejection vs trap definitions; no fixed "few stocks" % — learn it from data; manager defaults (best high/low, new simple 5m squeeze rule, 5m swing low, 0–3 min delay OK, ~460 calls/day).
- Open: 1H Bigger Picture rule (a/b/c). Next: developer Assignment 2 (foundations) after #819 merges.

## 2026-12-12 ~13:00 AZ — Engine 25 Manager (Claude): cards v2 enabled + test runs
- Owner merged #815 (scoring: owner turn sequence + THIN rule; reviewer APPROVE), #803 (cards v2 shadow; ChatGPT teammate approved), #817 (test-run option). Owner set the private output repo `bfrye1973/frye-market-data`, token secret and switches (10m + 1h ON).
- Test run 1 (Fri Dec 11 8:10–8:20 AZ candle) succeeded. v1 rules on v2's fetch matched live v1 closely (volume 70.2 vs 70.1 %, stocks 69.3 vs 69.3 %). 657 of 5,484 symbols returned no data in 6 days (dead/illiquid tickers in the universe).
- Test run 2 failed at publish: the branch check ran inside the backend checkout, whose saved GITHUB_TOKEN header overrode the private-repo token → "branch missing" → orphan push rejected. Would have broken every live run after the first. Fix PR: checkout without persisted credentials, branch check/clone from /tmp.
- Next: owner merge of the fix, re-run test 2, Monday 8:10 AZ check of first live readings.
## 2026-12-12 — Engine 29 developer (Claude): card rebuild foundations (Assignment 2, #822)
- Branch `engine29-foundations-20261212`, shadow only. New in `logic/engine29/v2/`: `finishedBars.js` (one finished-bar rule for 5m/10m/30m/1h; v2 10m lane now uses it), `loadEs5mBars.js` (+1 provider call/build, 8 s timeout, contract recorded), `readSubmicroLevels.js` (shared Engine 22 reader, point in time, refuses levels whose stated contract differs from the 5m bars or is not stated), `recentLevels.js` (pre-market / session high-low, 5m swings, strength 2), `readZoneGate.js` (Engine 26 `engine26Location` alarm/edges/midline, read-only), `buildFoundations.js` (lane; publishes only `marketCharacter.vnext.foundations`). Case #1 synthetic fixture: `tests/fixtures/engine29Foundations/case1Dec10Synthetic.json`.
- The shadow lane's errors stay out of v1 `laneErrors` / `dataDegraded`. v1 golden byte-identical.
- For the manager/owner: definitions to confirm (pre-market = 18:00 ET → 09:30 ET; session = Globex session so far; swing strength 2); Submicro levels are refused until Engine 22 stamps `contractRoll.anchorContract` (from the Dec 13 23:00Z display switch) and after the roll until the levels are in ESH7.

## 2026-12-12 — Engine 29 developer (Claude): ES Active Move card, shadow (Assignment 3, #824)
- Branch `engine29-active-move-20261212`, shadow only. `logic/engine29/v2/buildEsActiveMove.js` → `marketCharacter.vnext.cards.activeMove`: UP / DOWN / NONE straight from the live 30m Parent (rule unchanged); start price = anchor close of the establishing 30m window (recorded once); best high (UP) / best low (DOWN) on finished 30m bars; points start→best, start→latest close, give-back; established time; last ended move (GIVE_BACK / OPPOSITE_MOVE / NO_FRESH_30M_DATA); stale label (Parent stale, source stale, or ≥ 2 finished 30m bars missing in Globex hours).
- Own memory file `logic/engine29/v2/activeMoveStore.js` (`/var/data/replay/engine29-vnext-active-move.json`, atomic). No memory → start recovered from finished 30m bars and labelled. Lane isolated; errors kept out of v1 `laneErrors`. 0 new data calls. v1 golden byte-identical.
- Manager review (#825): best high/low + latest close now on the foundations' finished **ES 5m** bars (same contract, no extra call), finished 30m bars as a labelled fallback; **contract roll** ends the card's move as `CONTRACT_ROLL` (contract stored with the start price, prices never mixed) and the card waits for a NEW Parent move in the new contract. The Parent itself still carries its best close across a roll (its own limit, unchanged).

## 2026-12-13 — Engine 25 cards developer (Claude): cards v2 switch-ready, OFF (#826)
- Branch `engine25-cards-v2-switch-20261213`. Shadow job now also writes v1-shaped compat cards (11 sectors, v1 names/order, D7 colors with hysteresis, THIN/UNAVAILABLE → Neutral/null) to `data/compat/outlook_{intraday,hourly}_cards_v2.json` in the private repo (normal runs only).
- Switch module `services/core/logic/engine25/cardsV2Switch.js`, wired into the core `/live/intraday` + `/live/hourly` (`services/core/routes/live.js`, the running service) and root `server.js`; new `/live/index-cards-status`. `INDEX_CARDS_SOURCE` unset/v1 → unchanged. Every failure → v1 cards with a reason.
- Found: root `server.js` cannot start on main (imports missing `routes/ohlc.js`); the live routes the engines use are in `services/core/routes/live.js`.
- Owner: merge; Render env `INDEX_CARDS_V2_READ_TOKEN` (read-only token for frye-market-data), check `/live/index-cards-status`, then `INDEX_CARDS_SOURCE=v2` when wanted (not while price is at a zone).
- Manager decisions applied on PR #827: 1h v2 cards use the v1 hourly file's own names/order (fallback `V2_NAME_MAP`); 1h keeps `outlook`; color resets per session; session start serves the last v2 reading as `WAITING_FIRST_CANDLE` / `WAITING_FIRST_HOUR` (stale clock starts after the first candle/hour).
- Reviewer CHANGES on #827 applied: no-events → 50 and any UNAVAILABLE sector → file `SECTOR_UNAVAILABLE` (v1 served); CLOSED/WAITING only for today or the previous NYSE session; future candle end → invalid; timeout/cache clamped; `lastFallbackReason` clears; compat errors never block publish; 1h status from the hour view; doc lists readers that do not switch.

## 2026-12-13 — Engine 29 developer (Claude): Levels & Traps card, shadow (Assignment 4, #828)
- Branch `engine29-levels-traps-20261213`, shadow only. `logic/engine29/v2/buildLevelsTraps.js` → `marketCharacter.vnext.cards.levelsTraps`. Owner definitions as written: REJECTED (came up to a level, not past it, turned back) vs BUYERS_TRAPPED / SELLERS_TRAPPED (past by any amount, then a 5m close back inside). Finished ES 5m bars from the foundations (0 new data calls); levels as they stood when each bar opened; side from the previous close; each bar processed once.
- Always on: pre-market / session high-low, 5m swings, Engine 22 Submicro (same contract; applied from its publish time). In zone (Engine 26 gate, live bars only): + zone edges / midline; a trap at a level inside the zone sets `LONG_RISK` / `SHORT_RISK` (evidence only, nobody reads it).
- Constants (manager/owner to confirm): touch distance 1.0 pt; close back inside on the poke bar or within 3 more 5m bars; warning ends on a close beyond the trapped extreme or after 6 bars (30 min); contract change clears open breaks / warnings.
- Memory `engine29-vnext-levels-traps.json` (event log ≤ 500, atomic, via new shared `v2StateFile.js`; Active Move store now uses it too). Lane isolated, errors out of v1 `laneErrors`, v1 golden byte-identical.
- Owner Dec 13 10:56 AZ: always-on list adds **1h swing highs/lows of the last 24 h** (`h1_swing`, the anchor's finished 1h bars, 0 new calls) and **prior full Globex session high/low** (`prior_session`, from the same-contract 5m bars; skipped with a reason when not covered). Manager kept the constants (1.0 pt / 3 bars / 6 bars), all logged for the Tracker.
- Case #1 (synthetic, fixture now has a synthetic 1h swing high 7,273.25): SELLERS_TRAPPED 7,186 at the 07:20 bar (readable 07:25); BUYERS_TRAPPED 7,273.25 (`h1_swing`) at the 07:40 bar (readable 07:45); also BUYERS_TRAPPED at the 7,262 session high at the 07:50 bar.

## 2026-12-13 — Engine 29 developer (Claude): Engine 18 step 1 — lines as trap levels + flow proof, shadow (Assignment 5, #833)
- Branch `engine29-engine18-step1-20261213`, shadow only. New `logic/engine29/v2/readEngine18LevelRecord.js` (one bounded read-only call per build to `/api/v1/engine18/level-record`, incremental from last `t` + 1, 5 s timeout, first build reads ≤ 90 min; own state file `engine29-vnext-engine18-records.json` with compact records; a record recorded after `now` is never used) and `engine18Levels.js` (lines as levels, proof). Lane `vnextEngine18` (isolated, errors out of v1 `laneErrors`).
- Levels & Traps: Engine 18 lines added to the always-on levels (`engine18_line`; same contract as the 5m bars; never before `firstSeenT`; keyed on contract/homeSide/price/firstSeenT). Every trap / rejection carries `engine18Proof` (lines within 1.0 pt of the level from the event bar's close minute, `currentRead` for each minute of the poke and close-back bars, gap labels). Proof never changes how events are decided. Hooks `flowBeyondLevel` / `walls` / `dataGap` = `NOT_AVAILABLE`.
- Owner decisions recorded in ENGINE29.md "Card rebuild decisions" item 6. Case #2 (synthetic Dec 11 open, SELL 7,068 line) → BUYERS_TRAPPED with SWEPT_AND_HELD proof. v1 golden byte-identical.
- Data calls: +1 call per build to our own backend (≈480/day at the 3-min cadence, ~2 KB each; first build ≈170 KB). No new paid data.
- Note: Engine 18 lines are refused while their contract differs from Engine 29's 5m bars (Engine 18 on ESH7 while the 5m provider still resolves ESZ6 → `ENGINE18_CONTRACT_DIFFERS_FROM_5M`, no lines, no proof lines).

## 2026-12-13 ~11:45 AZ — Engine 29 Manager (Claude): card plan with Engine 18 locked
- Merged today: #825 (Active Move), #829 (Levels & Traps), #834 (Engine 18 step 1).
- Owner locked the card plan with Engine 18 (ENGINE29.md "Card plan with Engine 18") and the 1H rule **(b)+(d)**: 1h swing structure + who controlled each finished hour by Engine 18 delta.
- Roll: Engine 11 switches `ES_CONTRACT_OVERRIDE` to ESH7 at 3:55 PM AZ (owner-approved); roll gap +63.75. Engine 18 per-minute flow: Engine 18 PRs #835/#836 (18D audit, owner merge).
- Next: developer Assignment 6 — Squeeze card.

## 2026-12-13 — Engine 29 developer (Claude): Squeeze card, shadow (Assignment 6, #842)
- Branch `engine29-squeeze-20261213`, shadow only. `logic/engine29/v2/buildSqueeze.js` → `marketCharacter.vnext.cards.squeeze` (lane `vnextSqueeze`, isolated, errors out of v1 `laneErrors`); memory `squeezeStore.js` (`engine29-vnext-squeeze.json`, shared `v2StateFile.js`). 0 new data calls (foundations' 5m bars, this build's Engine 18 read and Levels & Traps card, Engine 25 participation file read-only).
- States UP / DOWN: NONE → WATCH → ACTIVE → AT_RISK → FAILED, ENDED (fade / WATCH not confirmed / session / contract change), AT_RISK → ACTIVE on a close past the risk extreme. New simple 5m rule: normal range = median 5m range ±30 min time of day in earlier sessions (≥ 10 bars); WATCH = move ≥ 2× normal; ACTIVE = ≥ 4× normal with ≥ 2 closes in a row; speed floor 1× normal per bar; WATCH max 3 bars; fade 6 bars. AT_RISK reasons: LEVEL_REACHED (Levels & Traps level ahead, within 1 pt, not closed past), TRAP_AGAINST, STALL. Engine 18 is proof only (manager #843): `engine18Proof.otherSideAbsorbing` true / false / NO_DATA on every event and on the card (UP: CEILING_DEFENDED(_CLUSTER), DOWN: FLOOR_DEFENDED(_CLUSTER), exact names; non-gap, same-contract minutes). FAILED = close past the last higher low (bar low confirmed when the next bar does not trade below it). Engine 25 % joining logged on every state change, never gates. `flow` / `walls` = NOT_AVAILABLE. In zone: AT_RISK / FAILED → LONG_RISK / SHORT_RISK (6-bar expiry, cleared by a close past the squeeze's best, or a contract change).
- Case #1 (synthetic, synthetic prior-session ranges): ACTIVE at the 07:25 bar (seen 07:30), AT_RISK at the 07:40 bar (7,273.25 reached + buyers trapped), FAILED at the 07:50 bar (seen 07:55, 16.75 pts off the top; old Engine 29: 08:04, 66 pts). DOWN flush before 07:15 does not qualify; DOWN squeeze ACTIVE at the 08:00 bar.
- Manager decisions on #843: 1-bar higher-low rule approved; constants approved as starting values (Tracker tunes); same-bar ACTIVE OK; a failing bar may start an opposite squeeze. Open: exact spelling of the CLUSTER read names (`*_CLUSTER` assumed).
## 2026-12-13 — Engine 25 cards developer (Claude): Cards v2 dashboard preview (#837)
- Backend branch `engine25-cards-v2-preview-route-20261213`: read-only `GET /live/index-cards-v2/10m` and `/1h` (core `routes/live.js` and root `server.js`) via new `preview()` on `cardsV2Switch.js`. Serves the v2 compat file after the switch's own checks **whatever `INDEX_CARDS_SOURCE` says**, or `{ok:false, tf, reason}` (same reasons; other tf → 404 `V2_BAD_TIMEFRAME`). Never throws, no token in output. Live `/live/intraday` and `/live/hourly` unchanged. 7 new tests (30 in the suite).
- Frontend (bfrye1973/frye-dashboard) branch `engine25-cards-v2-preview-20261213`: new page `/engine25-cards-v2-preview` (`SectorParticipationV2Preview.jsx` + `sectorParticipationV2Model.js`), live panel untouched. Two bars per sector (VOL / H/L), Strong / Mixed / Weak / Thin data from the card's own outlook; 4H / EOD as the live panel shows them.
- Waits on owner: look at the preview, merge both PRs (not while price is at a zone). Real cards on the preview need `INDEX_CARDS_V2_READ_TOKEN` on Render; without it the page says so (`V2_TOKEN_MISSING`).

## 2026-12-13 — Engine 29 developer (Claude): 1H Bigger Picture card, shadow (Assignment 8, #845)
- Branch `engine29-one-hour-20261213`, shadow only. `logic/engine29/v2/buildOneHour.js` → `marketCharacter.vnext.cards.oneHour` (lane `vnextOneHour`, isolated, errors out of v1 `laneErrors`). Stateless (recomputed from finished bars each build, no store). 0 new data calls: the anchor's finished 1h bars + this build's Engine 18 read.
- Rule (b): swing FRACTAL_2 (same rule as the v2 5m swings and `h1_swing` levels: high strictly above the 2 finished bars on each side, mirror for lows, confirmed when those 2 bars finished). Last two swing highs and lows: HH + HL = BUYERS, LH + LL = SELLERS, else MIXED (equal = MIXED); < 2 of either = NOT_ENOUGH_SWINGS. Last/prior swings shown.
- Rule (d): per finished hour, Engine 18 per-minute `bar.delta` summed over its 60 minutes (same contract, recordedAt ≤ now, each minute once). Null bar = no data. COMPLETE (≥ 54/60 minutes, `MIN_FLOW_MINUTES_FOR_CONTROL`, manager #846) → control BUYERS / SELLERS / EVEN with `coverage`; PARTIAL (< 54) → delta shown, no control. Card `flow` = last finished hour (COMPLETE) else `NOT_AVAILABLE`; `agreement` AGREE / DISAGREE / NO_FLOW, plus NOT_COMPARED (price MIXED / not enough swings, or flow EVEN). Today no record carries `bar` (`ENGINE18_BAR_NOT_LIVE`); Engine 18 step 2 must also keep `bar` in `compactEngine18Record`.
- Manager #846: 54/60 coverage rule; NOT_COMPARED approved. Step 2 note: reader's compact record must keep `bar`; record window may need > 90 min.
## 2026-12-13 — Engine 29 developer (Claude): Live 10m Read card, shadow (Assignment 7, #844)
- Branch `engine29-live10m-20261213`, shadow only. New `logic/engine29/v2/buildLiveTenMinuteCard.js` → `marketCharacter.vnext.cards.liveTenMinute` (lane `vnextLiveTenMinuteCard`, isolated, errors out of v1 `laneErrors`). Built on this build's v2 read (`vnext.liveTenMinute`) and Active Move card; 0 new data calls, no new threshold.
- Card: state IMPULSE / HOLDING / PULLBACK / CONSOLIDATING / NO_MOVE / UNAVAILABLE, direction, last finished 10m bar time, `relationToActiveMove` (WITH / AGAINST / NO_ACTIVE_MOVE / NO_LIVE_DIRECTION / ACTIVE_MOVE_UNAVAILABLE), freshness (stale when ≥ 2 Globex 10m bars missing — same rule as Active Move), `flow` = NOT_AVAILABLE until Engine 18 #835/#836. No index tiles, Credit, Financials or "Why" text.
- `detectConsolidation` / `detectRecentImpulseContext` moved unchanged to `v2/tenMinuteStructure.js`; the legacy monitor re-exports them (v1 golden byte-identical).
- Squeeze: `ENGINE18_OTHER_SIDE_ABSORBING` = UP `CEILING_DEFENDED`, DOWN `FLOOR_DEFENDED` only (Engine 18: no CLUSTER types, no ABSORPTION_SELLERS); tests fixed.
- Next: Engine 18 flow into the card after #835/#836 are live; old 10m card retired only at cutover (owner).

## 2026-12-13 — Engine 29 developer (Claude): 1h levels use trading hours (Assignment 9, #848)
- Branch `engine29-h1-levels-fix-20261213`, shadow only. Live finding: `sources.h1Swings` = `H1_NO_FINISHED_BARS` at the Sunday open (the 24 h window was wall-clock). Now `h1_swing` levels come from the last 24 finished 1h bars of the same contract (`H1_SWING_LOOKBACK_BARS`), weekend / daily break skipped; `h1BarsFor` keeps 24 + 2 bars before the session by count. Card `sources.h1Swings` adds `lookbackBasis`, `barsInWindow`, `h1WindowShort`, `windowFrom` / `windowTo` (`lookbackHours: 24` kept); the Squeeze card's `sources.h1Swings` shows the same window (no prices). 0 new data calls. v1 golden byte-identical.
- Other clock windows checked: prior session / pre-market / session / 5m swings are Globex-session based (OK); trap close-back, warning expiry, squeeze fade / WATCH counts are in 5m bars (OK); 5m bars are loaded by count (600); missing-bar labels on Active Move / Live 10m count only Globex-open slots (OK). Left as is (reported): Engine 18 record window is 90 clock minutes, so right after a weekend / daily break the 1H card's last-hour flow is `NOT_AVAILABLE` until a new hour finishes, and Engine 18 lines appear once Engine 18 writes its first record of the session.
- Same PR (manager live finding 23:27Z, zone gate `ENGINE26_LOCATION_FROM_THE_FUTURE`): new `v2/clockSkew.js`, `SOURCE_CLOCK_SKEW_TOLERANCE_MS = 60 s`. A source written by another job with its own clock may be stamped up to 60 s after the build's `now` (shown as `clockSkewMs`); beyond 60 s still refused. Applied to: Engine 26 location (zone gate), the strategy snapshot `now` (same writer; would have hidden Submicro and zone gate), Engine 25 participation timestamp (Squeeze). Not applied: shared Engine 22 Submicro reader (Engines 3/4 use it; a card published seconds later is read next build) and Engine 18 `recordedAt` (such records are held and re-read next build; no minute used early, none lost).
- Same PR (manager live finding: Active Move DATA STALE at the Sunday open, `missingSessionBars: 98`): the missing-bar count called `isEsGlobexSessionOpen` and read its result object as "open", so every weekend / daily-break slot counted. Now one shared `missingSessionSlots` in `v2/finishedBars.js` (reads `.open`; slots only in Globex hours) for the Active Move (30m) and Live 10m cards; their duplicate copies removed. Sunday 18:20 ET → 0 missing; a real gap inside the session is still caught.

## 2026-12-14 — Engine 29 developer (Claude): traps with / against the move (Assignment 11, #856)
- Backend branch `engine29-trap-vs-move-20261214` (stacked on #849), shadow only, 0 new data calls. Active Move card + memory keep `moveHistory` (ended move segments by bar close times, `knownFrom`; memory from before #856 seeds its last ended move); `activeMoveStateAt(card, barCloseMs, contract)` is the point-in-time lookup. Levels & Traps events: `relationToMove` (WITH_MOVE / AGAINST_MOVE / NO_ACTIVE_MOVE / MOVE_UNKNOWN), `strength` (traps), `move` points, `moveStateStale`; AGAINST_MOVE traps set no warning (`warningSuppressed`). Squeeze `TRAP_AGAINST` skips AGAINST_MOVE traps (`ignoredTrapsAgainstMove`). v1 golden byte-identical.
- Dashboard PR (frye-dashboard) shows "(with the move)" / "(against the move — weak)", weak traps muted; old backend → today's wording.
- Open for manager: `MOVE_UNKNOWN` is a 4th relation value (not in the issue) for bars before the known history / no card; treated as today.
## 2026-12-14 — Engine 22 Manager (Claude): roll ESZ6 → ESH7 for Engine 22 (+63.75)
- Branch `engine22-esh7-bar-translation-20261214`. Since the 12/13 22:57Z feed switch the count gate was UNKNOWN (CONTRACT_MISMATCH: ESZ6 levels vs ESH7 bars), touches and kill rules paused.
- `contractRoll` owner-approved (+63.75, switch 23:00Z, feed switch 22:57Z, translationEnabled). `contractGuardV1`: ESZ6 levels + ESH7 bars under the approved roll = OK with `barTranslation`; `ownerLayerInputsV1` shifts bars / quote / previous quote by −63.75. wave-read-inputs guard follows. Prices in owner-anchors.json unchanged.
- Tests: engine22ContractRollEsz6Esh7 (baseline = pending roll; 3 new tests: live file approved, inputs shifted, translated ESH7 bars = same market on ESZ6 bars for kill rule + touches); Sentinel #701-2 expects TRANSLATED.
- Next: frontend shows `displayPrice` on Micro/Submicro cards; new Micro (A)/(B) + Submicro cards from the owner's count (waits on owner after overnight (B) low 7126.75 ESH7 and wicks above 7191.75). Engine 3 reader still refuses translated cards (Engine 3 Lead OK needed).

## 2026-12-14 — Engine 25 Builder (Claude): Volume Turn add-on on cards v2 + owner sequence (shadow)
- Owner 09:26 AZ: "start the volume turn work in shadow, and build the preview". Branch `engine25-volume-turn-v2-20261214` = #802 + main merged; PR #854 supersedes #802 (not closed by the builder). Frontend preview: frye-dashboard #324.
- Inputs now the v2 cards (10m + 1h, market totals + per-sector numbers) via new read-only `cardsV2Switch.readV2RepoPath` (same `INDEX_CARDS_V2_READ_TOKEN`; switch and live routes unchanged). v2 unreadable / not OK / stale → `V2_UNAVAILABLE` + reason, never v1. v1 archive / `/live/hourly` readers removed from the add-on.
- Owner sequence live: `logic/engine25/volumeTurn/ownerSequence.js`, a port of `scripts/score_engine25_10m_turns.py` (source of truth) with a shared synthetic parity fixture checked in Python and JS CI. Fields `oneHourWeakening`, `tenMinBurst`, `sequence`; markers `WEAKENING_START | BURST | SEQUENCE_COMPLETE` in `markers-YYYY-MM-DD.json`.
- Routes (read-only): `GET /live/engine25-volume-turn`, `/live/engine25-volume-turn/history?date=`. Frontend preview `/engine25-volume-turn-preview` (separate PR in frye-dashboard).
- Next / waits on owner: manager + Sentinel review; owner looks at the preview and merges both (not while price is at a zone). After merge the add-on writes on the next Engine 25 live refresh during the session. Engine 4 does not use it until scoring + owner OK.
- Review fixes (manager: Engine 25 reviewer + Sentinel), same PRs: sequence UNAVAILABLE (ES bars missing/stale) = unknown not "none"; sequence cleared under V2_UNAVAILABLE; all values from the first published revision (no backfill); shadow step last with its own 50 s timeout; routes return reason codes only and STALE after 20 min; idempotent log + history dedupe. Frontend #324: "sequence unavailable (reason)", stale greys out the strip, marker count for the selected date only.
## 2026-12-14 — Engine 25 Manager (Claude): cards v2 live, v1 shadow
- Owner switched Render `INDEX_CARDS_SOURCE=v2` at 09:23 AZ. Verified: status source v2, v2Check OK; 10m and 1h routes serve v2. Automatic fallback to v1 on any check failure.
- v2 runs now come from the owner's Task Scheduler task `Engine25 Cards v2` (every 10 min from 7:31 AM AZ); first scheduled run 15:41Z succeeded. Manual dispatch reminders stopped. First 1h compat file built 15:34Z.
- Next (waits on owner): point the Volume Turn add-on (#802) at v2 for Engine 4 in shadow; Sentinel review. Later: dead tickers (657), live v1 bug fixes, overnight phases, 4h/EOD.
## 2026-12-14 — Engine 22 Manager (Claude): roll live, AI readers back, Micro (A)/(B) + Submicro c cards
- #850 (roll bar translation +63.75, P10.8 amended, owner yes) merged 08:31; gate OK 08:33. Frontend #323 shows ESH7 on Micro/Submicro/Subminute.
- AI readers down 03:01–09:21 AZ: org spend limit $75 hit; owner raised to $200. #852 merged (Wave Reader 10 min session / 30 min off-hours, $20/day cap + one alert). #851 (log API error text) open. Engine 3 briefed (project doc ENGINE22_TO_ENGINE3_ROLL_AND_AI_READERS_2026-12-14).
- Branch engine22-micro-ab-submicro-c-20261214: new Micro (B) card + Submicro c-down card (owner 12/14 count), switch 18:10Z.
- Next: Wave Reader prompt with translated levels; Engine 3 reader vs translated cards (Engine 3 Lead); count-as-data builder.

## 2026-12-14 — Engine 29 developer (Claude): Submicro levels through Engine 22's approved roll (#865, shadow)
- Branch `engine29-submicro-roll-20261214`. `v2/readSubmicroLevels.js`: ESZ6 levels + ESH7 bars are used when Engine 22's card carries an owner-approved TRANSLATED roll (from = levels contract, to = bars contract; Engine 22's `translationApproved`); prices = Engine 22's displayPrice (price + coefficient), `originalPrice` kept, `translatedFrom` / `coefficient` / `rollLabel` / `priceContract` labelled (also in the foundations summary). Unapproved / mismatched / missing coefficient / incomplete translation refused. Same-contract output unchanged. Engine 22 and the shared reader not edited.
- Tests: 8 new synthetic tests in engine29FoundationsV2; Engine 29 suites green; v1 golden identical. 0 new data calls.
- Next: manager review; owner merges (not while price is at a zone).
## 2026-12-14 — Engine 29 developer (Claude): chart indicator preview (Assignment 12, #861)
- Backend #862 (branch `engine29-chart-events-20261214`): read-only `GET /api/v1/engine29/chart-events?from=&to=&contract=` from the three v2 memory files (Active Move segments, Levels & Traps log, Squeeze log); one contract, ≤ 1000 events, 0 data calls, never writes. v1 golden byte-identical.
- Dashboard frye-dashboard #327 (branch `engine29-chart-indicator-20261214`): overlay only with `?e29chart=1` — Active Move strip, SQ?/SQ/SQ!/SQx, BT/ST at the level (faded against the move, ring in zone), rejections optional dots, legend + toggle. Live chart unchanged without the flag.
- Waits on owner: look at the preview, then merge #862 + #327 (not while price is at a zone). Going LIVE = owner approval.

## 2026-12-14 — Engine 29 developer (Claude): two-stage traps (Assignment, #868)
- Branch `engine29-trap-two-stage-20261214`, shadow only, 0 new data calls. New `logic/engine29/v2/trapTwoStage.js`; `buildLevelsTraps.js` keeps the old poke / close-back machinery (rejections unchanged) and filters its candidates: key levels only, break ≥ 2.0 pts, one trap per candle per side (1.0 pt clusters), 30 min cooldown. Stage 1 = POSSIBLE (5m), stage 2 = CONFIRMED / CANCELLED by the finished 10m bar; `session` RTH / OVERNIGHT; `breakPts`; warnings only from CONFIRMED in-zone traps. Card adds `possibleTraps`, `cooldowns`, `trapFilter`; memory adds `trapRule`, `awaiting`, `cooldowns`, `trapFilterSession`, `droppedTraps` (pre-#868 memory reads fine). Squeeze counts a trap once at its 5m bar, skips CANCELLED. Chart events add `state`, `trapId`, `session`, `breakPts`, `trapStateCounts`, `trapSessionCounts`. v1 golden byte-identical.
- Replay (live chart events, Dec 13 16:00 AZ → Dec 14 11:20 AZ, not committed): 162 traps before → 33 after min break + merge + cooldown (upper bound) → ~10 with key levels (matched to today's key-level prices, approximate). Dec 10 not in the live log (ESH7 log starts at the roll).
- Open for owner: Case #1 traps (pre-market low; 0.5 pt over the 1h high) no longer fire under these rules; pre-market / session high-low not key levels; cooldown starts at POSSIBLE even if later CANCELLED.
- Follow-up same PR #870 (owner Dec 14): overnight (16:00→06:30 AZ) and cash pre-market (06:30→07:30 AZ) high/low added as key levels (`OVERNIGHT_*`, `CASH_PREMARKET_*`; windows as constants in `trapTwoStage.js`; the old `PREMARKET_*` window differs and stays display only). Merge keeps the outermost broken level. Replay on the same ES 5m bars, old vs new code: Dec 14 146 → 15 traps (11 CONFIRMED, 4 CANCELLED; live log had 194), Dec 10 95 → 12 (10 / 2; the ESH7 sellers trap at the pre-market low POSSIBLE 07:20, CONFIRMED 07:25). Picture outside the repo.
## 2026-12-14 — Engine 25 Builder (Claude): live refresh unblocked after the ESZ6 → ESH7 roll
- Problem: every `POST /api/v1/engine25/refresh?mode=live` failed since 2026-12-13 22:55Z. After a restart the LIVE refresh re-ran the whole bootstrap with history **required**; the 6-month ES forward-returns job got 121 ESH7 daily bars (needs 126), so no LIVE step ran.
- Branch `engine25-live-refresh-unblock-20261214`. Route: LIVE with missing files = market health (non-required) → LIVE steps (unchanged) → history + composite last, non-required, retry cooldown 30 min (`ENGINE25_LIVE_HISTORY_RETRY_MS`); response `liveHistoryBootstrap` + `degraded`. Core/Full unchanged.
- New `logic/engine25/esDailyBarsSource.js` for the 3 ES daily 6-month jobs: Option B (`ENGINE25_ES_CONTINUOUS=1`, used only when the route confirms back_adjusted) else Engine 11's interim join (+63.75, `ES_ROLL_*` env). Output files record `source.esDailySource`.
- Tests: 17 new (8 route, 9 helper) + existing core contract / closed-equity / volume turn green.
- Next: persistence plan in `docs/engine25/STATE.md`. Waits on owner: merge (not while price is at a zone); turn on `ENGINE25_ES_CONTINUOUS=1` after Engine 11 Option B is live.
- Review round (#863): Sentinel APPROVE; Engine 25 reviewer CHANGES applied — live set rebuilt (zone-aware, classification, context) after history changes files; `degraded.reasons` adds MARKET_HEALTH_MISSING / LIVE_SET_MAY_DISAGREE; zone-aware `NO_CONTEXT` when market health is also missing; timeouts (process group) on market-health / replay / composite; per-step cooldown, composite runs after a late replay failure; 3 replay files added to the check. Follow-up in STATE.md: Trader View freshness label.
- #863 add-on (manager): Core refresh waits up to 240 s (`ENGINE25_CORE_REFRESH_WAIT_MS`) for a running LIVE / FULL refresh instead of 409 at once; 409 still on timeout, Core-on-Core, or a second waiting Core. LIVE unchanged (skips while busy). 4 new tests in the core contract suite.

## 2026-12-14 — Engine 29 developer (Claude): Engine 29 → Engine 4 shadow feed (#873)
- PR #878, branch `engine29-for-engine4-20261214` (on main after #870 merged), shadow only, switch `ENGINE29_FOR_ENGINE4_ENABLED` default OFF, 0 new data calls. New `logic/engine29/forEngine4/`: pure `buildEngine29ForEngine4`, reader `readEngine29ForEngine4({ nowMs, zone, visitId })` (reads the published output's v2 cards + Levels & Traps / Squeeze memories; mtime cache; never throws), day file + route bodies. Engine 29 job appends the day file after its saves (isolated lane, switch ON only). `GET /live/engine29-for-engine4[/history?date=]` in `routes/live.js`. Engine 4 code not changed.
- Rules: UNKNOWN on missing / stale (> 10 min) / future output or memory, never "no trap"; blocks whose candle closes after nowMs UNKNOWN; events listed only when finished and published by nowMs (+ 60 s skew). Zones: Engine 26 location, then caller, then the owner zones file via Engine 26's reader (read-only).
- Backfill: `scripts/engine29ForEngine4Backfill.js --date YYYY-MM-DD [--write]` on the server rebuilds zone-visit events from the event logs + ES Replay snapshots' Engine 26 visits into a separate `engine29-for-engine4-backfill/` folder; `latest` is not rebuildable (no saved v2 cards). Dec 10/11 likely gone from the 500-event logs (ESZ6); Dec 14 events before #870 deploy have no stage.
- Waits on manager / owner: review; owner merges (not at a zone) and turns the switch on; Engine 4 Lead wires the reader into Engine 4 (their change).
## 2026-12-14 — Engine 25 Builder (Claude): Volume Turn extended stock sessions PRE / POST (Part A, shadow)
- Owner 14:52 AZ: extend the Volume Turn to all ES hours. Branch `engine25-volume-turn-extended-20261214`.
- Probe (no new cost, aggregate counts only, private repo `frye-market-data` branch `engine25-probes`): mega names trade every PRE/POST/overnight slot; typical S&P 500 names have a bar in ~6–12 % of extended 10m slots; ~40 % of S&P names trade per 30 min at 06:30–09:00 ET. Extended readings are lower-confidence by nature.
- Cards v2: new `scripts/engine25_10m_v2_ext.py` + CLI `baseline-ext/build-ext/publish-ext`; own baselines per phase+slot, 10 % coverage floor (draft), `lowerConfidence`, `top10VolumeSharePct`; publishes only `data/extended/`. Workflow steps gated by `ENGINE25_CARDS_V2_EXTENDED_ENABLED=1`. Regular reading proven unchanged with extended bars present (test).
- Volume Turn: REGULAR stream unchanged and first; PRE/POST streams with own files and sequence (restart at phase boundary); routes add `phaseStatus`, `markersBySession`, `history?session=`.
- Tests: 12 Python (ext) + 72 existing; JS 6 new + 54 existing + parity OK.
- Waits on owner: merge (not while price is at a zone), enable the variable, extend Task Scheduler, OK 10 % floor and call volume. Part B (overnight futures) next.

## 2026-12-14 — Engine 25 Builder (Claude): Volume Turn overnight from index futures (Part B, shadow)
- Branch `engine25-volume-turn-overnight-20261214` (stacked on Part A). New INDEX_FUTURES stream: ES/NQ/RTY/YM finished 10m bars via the shared resolver + futures provider; per-instrument direction and RVOL vs the same ET slot (20 sessions, roll guard); 10m/1h `instrumentsUpPct`, `upVolumeSharePct`, `compositeRvol`; owner sequence with the same rule shapes (exact rules in `docs/engines/VOLUME_TURN_ADDON.md`, all flagged for owner review).
- State gains `session` (OVERNIGHT | PRE | REGULAR | POST | SESSION_CLOSED — closed only when ES is) and `source` (STOCK_CARDS_V2 | INDEX_FUTURES); markers/readings carry both. REGULAR phase closed now says PHASE_CLOSED.
- Scheduling checked: Render cron every 5 min 24/7; LIVE steps (incl. Volume Turn) run whenever CME is operating — no change needed.
- Found: NQ/RTY/YM resolve to Z6 while ES is on ESH7 (override) — `contractMonthMismatch` labelled; overrides are Engine 11 / owner's call.
- Tests: 8 new JS (synthetic overnight weakening → burst, closed, unavailable, roll mismatch); all Volume Turn / refresh / switch suites + parity green.
- Waits on owner: rules review, merge after Part A (not while price is at a zone).
### 2026-12-14 — Engine 4 Lead
- Merged #783/#784 (Dec 11): Engine 4 card shows the last 4 5m bar reads and "Toward GO n/2".
- Merged #869: ES bar archive keeps each day's contract across the ESZ6 -> ESH7 roll (would have overwritten Dec 1-11 ESZ6 bars with back-month ESH7 at the 14:05 run). Check of tonight's archive scheduled 15:00 AZ.
- Locked in ENGINE4.md: Engine 25 Volume Turn + Engine 29 summary as shadow inputs (no vote, unknown on stale, scorecard after 1-2 weeks, owner decides).
- Found: Nov 30-Dec 2 paper trades (4) were filled at the planned midline while ES was 22-37 pts away -> invalid; fills since Dec 4 match 1m bars. Dec 4 long ran +51 and closed -38 (Engine 8 management). Root cause of the fake fills not traced yet.
- Built the Engine 4 shadow GO (`logic/engine4/shadow/`, switch ENGINE4_SHADOW_ENABLED, default OFF): market control + Engine 22 map + trigger (Engine 25 Volume Turn / Engine 29 trap / v8) - blockers; own per-zone visit; day log + /live/engine4-shadow; replay + daily scorecard scripts; 18 tests.
- Found: Engine 6 gate requires v8.state === "CONFIRMED" but v8 publishes "<SIDE>_CONFIRMED" -> every v8 confirmation blocked as COMPLETED_BAR_EVIDENCE_INVALID. Reported to owner (fix belongs to the gate owner).
- Found: Engine 26 visitId switches between two ids for one zone (Dec 11, starts 8:30 and 12:30).
- Next: owner merges, sets ENGINE4_SHADOW_ENABLED=yes (outside a zone); Engine 29 ships `logic/engine29/forEngine4/index.js` (readEngine29ForEngine4); first scorecard after Tue Dec 15; Trader View card line (separate PR, preview first).
- Waiting on owner: Engine 4 Learner schedule; #688 preview; old Engine 4 removal plan (step 1).
## 2026-12-14 — Engine 25 Manager (Claude): Volume Turn state folder on the persistent disk
- Found: backend-1's persistent disk is mounted at `/var/data/replay` (not `/var/data`), so the Volume Turn job could not create `/var/data/engine25-volume-turn` and silently wrote nothing (route showed STATE_NOT_FOUND).
- Owner OK (14:31 AZ): Render env `ENGINE25_VOLUME_TURN_DIR=/var/data/replay/engine25-volume-turn` set on backend-1; this PR makes that the code default (job + route) with a test that the default sits under the disk mount.
- Note for the Engine 25 persistence assignment: persist under `/var/data/replay`, the only mounted disk on backend-1.

## 2026-12-14 — Engine 25 Builder (Claude): Volume Turn all-hours review fixes (#874, #877)
- Sentinel + Engine 25 reviewer changes applied. #874: REGULAR state written before PRE/POST; `phaseStatus` = stream's own status; `markersBySession[s] = {markers, markersFile, markersReason}`; docs (AZ Task Scheduler window winter 02:00–18:10 / summer 01:00–17:10, POST halt gap, Friday POST). #877: REGULAR `status.read` stays SESSION_CLOSED (+ `regularPhase` / `phaseState`); futures bounded (12 s race, runs when needed, section writes); not-OK futures candle → `UNKNOWN` + `FUTURES_READING_<status>`; `futuresStatus` = stream's own status; robust contract-month compare, mismatched roots out of weighted metrics + `lowerConfidence`; late flags on 1h rows and markers. Futures 10m bars confirmed on the clock grid. main merged (live.js header conflict only).

## 2026-12-15 — Engine 25 Manager (Claude): 4H card hours
- Found: dashboard-4h hourly handoff (after each 1H run) skipped every run outside 9:30–16:00 ET; the backup GitHub crons fire rarely (2 of ~6 in 25 h), so the 4H card went STALE overnight.
- Owner (06:29 AZ): 4H "market hours" start 6:00 AM Arizona every weekday (to the 4:00 PM ET close). Outside those hours the hourly handoff now refreshes from completed 4H bars (same as the scheduled checkpoint) instead of skipping. GitHub crons stay as backup.
- Owner (06:33–06:48 AZ): 5m, 30m, 1h, 4H and EOD run only during ES futures hours, not all weekend. New `scripts/es_futures_window.py` (Sun 17:00 CT → Fri 16:00 CT + 3 h grace so Friday's last bars/EOD publish; daily halt counts as open; CME holidays not modelled). Each workflow gets an `es_window` gate job (4H checks it inside its mode step). Manual runs can override with input `force=true`. 10m gated too (owner 06:50 AZ). Test: tests/test_es_futures_window.py (11 cases, winter and summer).

## 2026-12-15 — Engine 29 developer (Claude): 1H Bigger Picture on big swings + Engine 25 participation (#887)
- Branch `engine29-1h-bigger-swings-20261215`, shadow only, 0 new data calls in the build (Engine 25 participation file already read for Squeeze). `buildOneHour.js`: big 1h swings (zigzag, 1.5 × typical range of last 24 finished 1h bars), bounce / pullback / location rules, small swings kept as `smallSwings`; checks `structure` / `participation` (Engine 25 1h, equity hours, never stale) / `flow` (slot); verdict `control` + `controlBasis` + `reasons[]` + `summary`. Engine 4 feed `oneHourControl` reads `control` (same value set, additive fields). v1 golden byte-identical.
- Replay (local, 2 read-only `futures/ohlc` 1h calls, not committed; Engine 25 1h history not kept per hour → structure only): Dec 15 03:00–07:00 AZ BUYERS → MIXED; Dec 10 from 09:00 SELLERS (was MIXED); Dec 11 12:00–15:00 BUYERS → MIXED (same at 1.5 and 2.0). Picture outside the repo.
- Owner locked Dec 15 07:44 AZ (same PR): `SWING_MIN_RANGE_MULT` = 2.0; `developing` leg rule and strict participation (both numbers agree) kept as defaults; ENGINE29.md "Owner decisions Dec 15 2026 (locked)" (1H, Active Move inside-range / FADING next, Engine 18 as proof, Engine 29 Tracker, 30m Engine 25 read). Replay at 2.0: Dec 15 00:00–07:00 AZ MIXED BOUNCE_IN_DOWNTREND (lower highs 7,197.75 → 7,194.25). Next: ES Active Move inside-range / FADING. Waits on owner: merge #888 (not at a zone). Frontend follow-up: dashboard headline from `control`.
## 2026-12-15 — Engine 25 Builder: X-Ray "DATA: UNAVAILABLE" off-hours fix (as-of of the data)
- Cause: off-hours freshness used the 10m job's wall-clock run time as the session date; the job runs 24/7, so after midnight it read as "today" and failed the last-valid-session check.
- Fix (additive only): v1 writer stamps `meta.last_bar_end_utc` (end of last finished regular-session 10m candle seen); make_dashboard passes it through; sector health exposes `sources.intraday.dataAsOfUtc`; `buildIntradayFreshness` uses it for the session date (ignored if missing or in the future, then legacy behavior). New fields `dataAsOfUtc`, `sessionDateBasis`. No card values, in-session logic, Engine 4/6/8 or zones touched.
- Tests: `services/core/tests/engine25DataStatusAsOf.test.js`, `tests/test_engine25_bar_asof.py` (wired into engine25-closed-equity-refresh-guard.yml).
- Owner/manager: takes effect only after merge AND the next 10m job run publishes the new meta field. Early-close/holiday calendar is not supported by the existing session code (unchanged).

## 2026-12-15 — Engine 25 Manager (Claude): EOD completed bars only
- Found after #884: Engine 25 freshness.eod invalid (EOD_SESSION_DATE_MISMATCH) after the 7:30 AM AZ EOD run — make_eod.py used SPY's forming daily bar for today, so meta.completedSessionDate became null.
- Fix: make_eod.py drops today's SPY daily bar until 16:15 ET (completed sessions only). Morning runs (6:00 / 7:30 AM AZ) now publish the last completed session.

## 2026-12-15 — Engine 1 Learner (scheduled daily run)
- Graded Dec 15 and the missing Dec 14 note on the restored owner file (#892), ESH7 bars. 6988–7034 err +1.0 (dead on, 7000 inside held 5.5 h); 7082–7130 from below −9.3 (high 7126 at the 7130 edge) and a 2-pt edge turn −23.5. Day avg 11.3; running 11.2 over 27 visits.
- New auto lesson A3: the 20:50Z close bar pokes 19–43 under the bottom edge (Dec 10, 11, 14, 15) and price comes back next session — not a broken zone, not a reason to widen.
- For the owner: fights land on the approach side (7186–7226 lower half from below on Dec 14, against A1's upper half from above) — a rule-3 nudge from one direction would be wrong for the other; owner to decide. Lesson 7 vs file (7186–7226) still open. New owner zones 6892–6944 / 6790–6838 to be graded on first visit.

## 2026-12-16 — Engine 29 developer (Claude): Engine 29 Chart Reader AI + Chart Coach (#914, shadow, switch OFF)
- Branch `engine29-chart-reader-20261216`. New `logic/engine29/chartReader/` (settings, prompt, parseRead, facts, cardView) + `routes/engine29ChartReader.js`; server hooks the reader on Engine 3's picture job (`onBuilt`) and mounts `/api/v1/engine29/chart-reader/latest|saved`. Engine 29 job adds `vnext.chartReader` + per-card `chartReaderAgrees` only when `ENGINE29_CHART_READER_ENABLED` is on (isolated lane). Engine 3 code unchanged; reuses Engine 3 `callClaude` / `costUsd` / `extractJson` / `factPrices`, Engine 22 `regularSessionAzV1` / `offHoursReadDueV1` / `pictureNumbers` / `picturePngs`, Engine 4 feed `buildEngine29ForEngine4Latest`. 0 new data calls.
- Range detector (#913) is optional (`vnext.range`, else `cards.activeMove.range`, else `cards.liveTenMinute.range`; null until #913).
- Docs: `.claude/agents/engine29-chart-coach.md`, `docs/engine29/chart/EXAMPLES.md` / `LESSONS.md` (Dec 15–16 owner cases) / `SCORECARD.md`; ENGINE29.md line. Dashboard: AI line under Active Move and Live 10m (separate Frye-Dashboard PR).
- Tests: 11 new (mocked AI); Engine 29 suites 635/635, v1 golden byte-identical, Engine 4/25 consumers 64/64; Engine 3/22 reader suites 129/131 — the same 2 failures as on main before this change (Engine 22 overlay byte-identical hashes, Engine 6 v8 gate).
- Waits on owner: review + merge (not at a zone); confirm the seed LESSONS; then set `ENGINE29_CHART_READER_ENABLED=yes` (needs `ENGINE3_PICTURE_ENABLED=yes` and the existing `ANTHROPIC_API_KEY`). Open: issue says 06:30–13:00 AZ; code uses Engine 22's New York-keyed session (07:30–14:00 AZ in winter).
## 2026-12-16 — Engine 29 developer (Claude): range detector, Active Move phase, Live 10m RANGE (#913)
- Backend PR #916 (branch `engine29-range-phase-20261216`), dashboard PR Frye-Dashboard #337. Shadow only, 0 new data calls in the build, v1 golden byte-identical.
- New shared `logic/engine29/v2/rangeDetector.js` (box ≤ 2.0 × typical 30m range of last 48 bars, ≥ 6 finished 30m bars, both sides touched with ≥ 2 side changes, 5m close outside ends it); `vnext.range`. Active Move `phase` RUNNING / STALLED_IN_RANGE (2 bars without a new best + box) / INSIDE_RANGE / FADING (> 50% give-back) + `headline`; Live 10m `RANGE`; Engine 4 feed RANGE → STALL (`cardState` RANGE), `activeMove.phase` added.
- Replay Dec 14–16 (local, 3 read-only `futures/ohlc` calls, not committed): Dec 16 box 6,986–7,017.75 from 00:03 AZ, Active Move STALLED_IN_RANGE, Live 10m RANGE; Dec 15 UP from 7,085 FADING at 07:03. Picture outside the repo.
- Waits on the owner: constants OK? INSIDE_RANGE fallback (last 6 bars) OK? New best inside a box → RUNNING briefly: keep? Merge #916 then #337 (not at a zone).

## 2026-12-16 — Engine 29 developer (Claude): Engine 25 v2 index cards as "stocks joining?" evidence (#919, shadow)
- Branch `engine29-stocks-v2-20261216` (built on PR #918's branch, merged in). New `logic/engine29/v2/stockParticipation.js` (read10m / read1h / stocksJoin / STOCKS_TURNING / loader) + `equitySession.js` (shared stock hours). 1H participation check switched from Engine 25 v1 `distributionPressure.tactical1h` to the v2 1h card (same 60/40 rule). Live 10m, Active Move, Squeeze, new trap/squeeze events, Engine 4 feed and Chart Reader facts get additive stocks fields; no card state changes except the 1H check. Read-only on Engine 25, no Engine 25 edit, no v1 fallback, synthetic fixtures only, v1 golden byte-identical.
- Replay: Dec 15 not possible (no v2 history files for Dec 15 in the private repo); Dec 16 only 3 candles (08:30–08:50 AZ). Dec 14 (38 candles) read locally, labels only, nothing committed: the 10m stocks side flips often (BUYERS/SELLERS/MIXED), so STOCKS_TURNING fired ~5 times each way — noisy at 2 candles; the 13:50 AZ candle is published after 14:00 AZ and is never used (stock hours end).
- Waits on owner: review + merge after #918 (not at a zone); `INDEX_CARDS_V2_READ_TOKEN` must be on the service that runs the Engine 29 build (same core service as the v2 switch). Open questions in the PR.
## 2026-12-16 — Developer (Claude): owner ticket "Today's trades" panel, read-only (#921)
- Branch `ironbeam-owner-trades-panel-20261216` (backend + Frye-Dashboard). New `GET /api/trading/ironbeam/owner/fills?account=LIVE|DEMO` (same `requireOwner` key check, no new auth/secrets, no POST). Read-only: `getFills()` + `getOrders("ANY")` (for order types) on the ticket's cached client, merged with `readRecordedFills` by `fillKey`; 5 s cache per account.
- New pure `logic/trading/ironbeam/ownerTrades.js`: trading day 16:00 AZ prior day → 15:00 AZ (weekend shows Friday), FIFO round trips per contract, MES $5/pt before fees, how closed from the exit order type (STOP/STOP_LIMIT → STOP, LIMIT → TARGET, MARKET → MANUAL_CLOSE, unknown → OTHER). Ironbeam unreadable → `source: RECORDED_ONLY` + `reason`; never throws. No order code paths, Engine 8 or mirror logic changed.
- Tests: `tests/engine8IronbeamOwnerTrades.test.js` (10, synthetic fills, mocked client); Ironbeam/owner suites 71/71 before, 81/81 after.
- Waits on owner: review + merge both PRs (not at a zone). Check on DEMO first that the times, prices and "how it closed" match Ironbeam's own fills screen. Notes: the account's fills include Engine 8 mirror trades too; a plain LIMIT exit (e.g. from Ironbeam's own platform) shows as TARGET.

## 2026-12-16 — Engine 8: Ironbeam page on the Order Ticket (account, current trade, today, journal, fill alerts)
- Owner: "full Ironbeam dashboard so I don't have to keep writing shell code"; "put it in this section" (left of the ticket). Took over #923/#343 (Engine 29) — fill times are nanoseconds (`timeOrderEvent`); fixed.
- Backend #925 (replaces #924): /owner/dashboard, /account (value, today's P/L after fees = now − start of day − cash added, since start = value − deposits), /deposits (server disk only), /journal (every recorded trade), /fills. Fill recorder every 2 min + page reads save fills too (`saveNewFills`), order types saved, 14 daily backups, LIVE phone alert per fill labelled by the position before it (FILLED / STOPPED OUT / TARGET HIT / CLOSED). One shared login per client. Journal vs Ironbeam mismatch warning.
- Frontend #344: dashboard left of the ticket, follows its DEMO/LIVE toggle.
- LESSON: tests in this repo use synthetic numbers ONLY (repo is public). Real trades/balances were pushed on branches `engine08-ironbeam-dashboard-20261216` and `ironbeam-owner-trades-panel-20261216`; replaced by a clean PR. Deleting those branches waits on the owner; PR refs need GitHub Support to purge.
- Waits on owner: branch deletes; review re-check; merge #925 + #344.

## 2026-12-16 — Engine 22 Recorder (Claude): Submicro (1)-(2)-(3) UP count + W3 fibs (branch `engine22-submicro-123-count-20261216`)
- Owner call (issue #475, comment 7782626528, relayed 12:14 AZ): Submicro straight from the Primary 4 end candidate as (1) 6922.25 → 7017.75, (2) low 6948.75, (3) UP developing (ESH7; stored ESZ6 = minus 63.75). The Submicro card is now the standard W3 UP card: W2 retracement support 0.236–0.786 + W3 extension resistance 0.382–2.0 from the engine's own `buildMicroW2W3TransitionFibs` (checked against the owner/bot numbers in a test, not pasted). Wrong if a 10m close below the (2) low (new close rule in the touch layer); Micro (C) end 6858.50 stays the parent must-hold; stop line OFF.
- New decision `submicro-123-count-20261216` + roles `submicro.o1216.w1.start|w1.end|w2.low`; the seven `submicro-s1215-*` / `submicro-o1215-*` anchors are SUPERSEDED at its time; the bot-read first-leg / pullback Submicro of `primary4-end-candidate-20261216` stays for earlier times (point in time) and is replaced from this decision on. Minor / Minute / Micro unchanged.
- Flag: owner said (2) 6948.25 but 10m bars show 6948.75 (9:10 AZ); he has not picked. 6948.75 used. If he picks 6948.25 the boxes shift 0.50.
- Open: P14 (A-B-C first after a low) waiver for this low is unanswered. Owner's drawn path ((3) ~7099–7106, (4) ~7058–7060 must hold above 7017.75, (5) ~7145) is a note in the decision, not anchors.
- Tests: `engine22Submicro123Count1216.test.js` (5, synthetic). engine22* suite 1020/1022; the 2 failures (KnowledgeBase20261211, WaveReaderAI) are the same as on main before the change.
- Waits: independent engine22-reviewer on the exact head SHA; merge only when Engine 26 shows WAIT; set the decision `effectiveFromUtc` (and the three anchors' `publishFromUtc` plus the seven `supersededFromUtc`) to at/after deploy before merge (placeholder 2026-12-16T21:00Z); then Sheet rows (3 anchors + decision) appended by the Recorder sync.

## 2026-12-16 — Engine 29 developer (Claude): NEGOTIATING (yellow), 1H equal swings, v2 1h read, Live 10m real impulse (#931, shadow)
- Branch `engine29-negotiating-equal-impulse-20261216` (backend + Frye-Dashboard). Shadow only, 0 new data calls in the build (v2 GitHub reads drop from 1 + 3 to ~1 per build), v1 golden byte-identical, Engine 4 feed value sets unchanged (additive `phase: NEGOTIATING`, `negotiation`).
- Active Move NONE while ES trades → `phase: NEGOTIATING` + box (range detector / since the last move ended / last 60 min) + 100-pt round number (shared `v2/roundNumber.js`, Chart Reader uses it too). Dashboard: yellow "NEGOTIATING — box since … · price at 7,000 round number"; gray only closed / no data.
- 1H: equal swings within max(2.0, 0.1 × typical 1h range). Dec 16 11:00+ BUYERS (7,017.75 → 7,018.75 "higher high") → MIXED equal highs.
- v2 1h `V2_1H_NO_READING`: root cause = every build is a new process, in-process cache empty, 3-read cap spent on turn candles before the :20 hour candle → missing ~20 min per hour. Fixed with a Render-disk cache file + hour candle first. Replay 09:45–11:40 AZ: 40 min missing before, 0 after. Engine 25 published its first v2 candle Dec 16 at 08:43 AZ (no hour before 09:32 AZ).
- Live 10m IMPULSE needs size (≥ 1.0 × avg 10m range of last 2 h) + break of the last hour's 10m high/low, else HOLDING. Dec 16 07:00–11:40: 2 real impulses kept (07:50, 09:50), the 11:10 dip now HOLDING.
- Replay (local, 4 read-only `futures/ohlc` calls + read-only v2 files, nothing committed): `/home/claude/deliverables/engine29_negotiating_equal_impulse_before_after_dec16.png`.
- Waits on owner: review + merge both PRs (not at a zone); constants OK? NEGOTIATING box right after a move ends uses the 60-min fallback for ~5 min; a long-ago ended move gives a wide box.
## 2026-12-16 — Engine 8: Ironbeam 429 (too many requests) fix + account number on the panel
- After #925/#346 went live the panel showed IRONBEAM_HTTP_429: the ticket (5 s) and the panel (10 s) each read Ironbeam separately (~17 calls / 10 s, in bursts).
- Fix: one shared read per account (positions + orders 3 s, quotes 3 s, fills 15 s, balance 15 s, start-of-day balance 10 min), order lists read 2 at a time, when Ironbeam is busy, balance/fills show the last good read (max 60 s) marked stale; positions, orders and quotes are never shown stale (Sentinel). Actions read fresh and wipe the shared reads.
- Client: a 429 is retried up to 2 times (Retry-After max 3 s, else 1 s / 2 s) for reads, updates and cancels. A new order (POST /place) is never resent automatically (Sentinel: 429-means-not-acted is unproven).
- Panel header shows the Ironbeam account number, read at run time from the Render setting (never in code/GitHub). Layout gap above the panel fixed.

## 2026-12-16 — Engine 1 Learner (scheduled daily run)
- Graded Dec 16 (ESH7). 6892–6944 first visit (owner's Dec 15 add): held as a floor, low 6922.25, midline 6918 untested, err +17.9. 6988–7034 from below twice: −9.0 / −9.0 (band measures −1.0 to −4.75; fight pulled to the 7000 round number). RTH open broke it 39 under and the low stopped at the 6944 edge of 6892–6944; reclaimed 16:40Z. Day avg 12.0; running 11.3 over 30 visits.
- No new auto lesson. A3 now 4 of 4. Still for the owner: approach-side fights (rule 3) and the parked 7034–7082 gap, 3rd day (rule 7). Lesson 7 vs file (7186–7226) still open.

## 2026-12-17 — Engine 1 Learner (scheduled daily run)
- Graded Dec 17 (trend day up, +226). 7082–7130 from below +6.8 (upper half; top edge exact at 7129.5), broke up at the open; 7186–7226 from below −6.9 (fight on 7200); three shallow edge turns (6988–7034 +19.5, 7186–7226 retest +17.5, 7268–7308 close bar −11.3). Day avg 12.4; running 11.5 over 35 visits.
- PAPER short (planned 7106, market fill 7075.5 under the zone) stopped at 7148: −$1087.5 — for Coach. No Analyst runs; zones file unchanged.
- New auto lesson A4 (fights land on the 100-level inside the zone, 7 visits / 5 days) — pending owner review. Still for the owner: gap parking (rule 7), approach-side (rule 3, now mixed), lesson 7 vs file.

## 2026-12-17 — Strategies (Claude): ABC correction detector v1, SHADOW (branch `strategies-abc-detector-20261217`)
- Owner 12/17 13:46–13:48 AZ: "create something similar to this model" (TradingView ABC Model [TriggerTrades] V4) so the AI bot can tell when Submicro levels are done faster. Our own code from the public description; nothing copied.
- Rule sheet first: `docs/strategies/ABC_DETECTOR_RULE_SHEET.md` (DRAFT, owner approval pending, 11 open questions). Pure module `services/core/logic/strategies/abcDetectorV1.js`, replay `services/core/jobs/replayAbcDetectorV1.js`, 18 synthetic tests, CI `strategies-abc-detector.yml`. Not wired anywhere (no route, card, chart, Engine 6, Wave Reader).
- 12/17 reference (owner 5m chart): big ABC matches exactly at swing 18 (0 7184.75 implied, A 7253.75, B 7233.25, C 7262.00, 50% 7247.50, +.10/.236/.382A 7260.75/7270/7280); detector says TRIGGERED by iFVG at the 13:40 AZ 10m candle, HTF sweep yes, Against Bias. Small ABC matches on 5m, misses on 10m (C max). The tv-signals webhook so far holds only price-crossing alerts (no ABC alert yet).
- Replay Dec 11–17 (10m, ESH7 feed, data in /tmp): 190 setups, 91 triggered, 59 reached B. Descriptive only.
- Proof: new files only; nothing imports the detector except its test and replay script; engine22* (3 fails) and engine6* (6 fails) fail the same sets on main and the branch.
- Waits on owner: the open questions (swing size first), then review. No merge asked.

## 2026-12-17 16:25 AZ — Engine 22 Manager (Claude): ABC detector on the chart; wave-end decision locked
- Merged on owner's word: backend #948 (ABC detector + `GET /api/v1/strategies/abc-detector`), dashboard #352 (chart layer), #353 (TradingView look).
- Waiting on owner merge: backend #953 (`per=`), dashboard #354 (bigger letters, big-ABC history since 12/16, "C price" tag, TradingView ABC dots off).
- LOCKED (ENGINE22.md, ABC rule sheet §11): detector proposes C? (C moves with price; zone check), Wave Reader decides "C ended" (every 10m candle while in an owner zone, else 30 min), owner final say, Recorder only changes cards.
- Wave Reader told the owner's zone-weakness rule (WAVE-END WATCH). Example: 12/17 C 7276.75 in NEG 7268–7308.
- ABC watch: two temporary 30-min scheduled tasks (:03 / :33) end Fri 12/18 15:00 AZ; the hourly watch was not paused (auto mode blocked; owner not asked yet).
- Next: build step (1) of §11 in shadow, replay 12/16–12/17, show the owner.


## 2026-12-17 — Engine 22 Recorder: Minute (ii) + Submicro A DOWN + Micro blank (PR #956 reworked)
- Owner 12/17 17:45–18:03 AZ on the Wave Reader proposal 17:50 AZ: Minute (i) complete 6922.25 → 7276.75 (inner (1) from 6948.75, owner 18:03 "yes wave 1 start at 6948.75": (3) 110.00 > (1) 109.75, so P1.2 passes; from 6922.25 it would fail). Minute (ii) DOWN six boxes; Submicro A DOWN six boxes from 7276.75; Micro blank ("micro stays blank i guess for now").
- The earlier #956 version (Submicro A from 6922.25, owner 16:34) is replaced on the same branch. Own stages + own touch block (bars after 12/17 14:00 AZ only; Submicro and blank Micro skip the general A8 ladder). Real bars: Submicro 0.236 7235.25 touched (16:20 AZ low 7231.00 first), A low so far 7226.25; Minute boxes untouched.
- Readers: Engine 3 v7 / Engine 29 read Submicro A DOWN (6 levels); count gate: Micro NOT_LIVE, Minute must hold close < 6922.25; Engine 6 advisory, wave-read inputs handle the blank Micro. Minor / Intermediate / Primary unchanged.
- Placeholder effectiveFromUtc 2026-12-18T02:00Z: manager sets merge + a few min. #940 not closed (owner decides).

## 2026-12-17 — Engine 22 Recorder: Submicro A wrong-if read by Engine 3 v7 (branch `engine22-submicro-a-wrongif-20261217`)
- After #956 (owner 18:30 AZ "merge now, fix in the next PR"): Engine 3 v7 read the Submicro A DOWN invalidation as the removed stop line (close below 6922.25). Card now carries `readerInvalidation` (= the A wrong-if, 10m close ABOVE 7276.75); Engine 3 v7 `readSubmicroCard` reads it first with its own side (cards without it read as before). Readers of `invalidation.when` (Engine 3 confluence / preOpenBrief / runEngine3V7, Engine 4 context) already handle both sides.

## 2026-12-18 — Engine 22 Recorder: Submicro W5 UP end CANDIDATE 7383.75 (branch `engine22-submicro-w5-up-20261218`, on top of #957)
- Owner go-ahead in #475 (2026-12-18T18:01:05Z, "put these in submicro now") on the Wave Reader proposal (17:57:26Z). Submicro only (E7). All six points match the 10m wicks; the 09:20 AZ bar order checked on 1m bars (W4 low 7346.75 at 09:20 before the 7361.75 high at 09:28), so W3 = 7360.00.
- Card: W5 UP, waveEnd CANDIDATE 7383.75; boxes 7381.75 TOUCHED (at the 10:20 bar close) / 7403.50 / 7423.50, nothing ≥ 7438.75. Lines: confirm (close < 7346.75, owner confirms), extending (close > 7383.75), dead (close < 7268.00 = readerInvalidation / mustHold). Own touch block (bars from the decision time).
- Minute still the dead 12/17 (ii) DOWN card (owner decides); Micro blank; #958 left open (wrong now).
## 2026-12-18 — Engine 3 Manager (Claude, new chat): the cage and the AI locked (docs only)
- Owner locked how Engine 3 works (10:53 AZ): Layer 1 = hard locks in code (at the zone · never against a running ES Active Move · fresh data · Engine 8 stops/size); Layer 2 = the AI's reasoning inside them, learned from his charts. Until the AI earns it in shadow, the strict code caller (midline taken + one held 10m close, 25% location limit, 10m only) is the live version. Written as `docs/engines/ENGINE3.md` §00.
- Cases: 001 (Dec 16 short from below the zone, must WAIT), 002 (Dec 17 tap of 7268–7308, no short), 003 (Dec 17 night hold at the top of 7186–7226 — the midline rule misses it; the AI should catch it). Project doc `claude/ENGINE3_LOCKED_CASE_TESTS.md`.
- Tests run today (descriptive): ES Master 50–61 vs the owner's 4 ranges caught 22% inside vs 26% outside (no better than chance); price-only box/chop filters also failed — owner chose an AI Range Judge (~$30 test, after the code). Project doc `claude/ENGINE3_RANGE_FILTER_VS_OWNER_RANGES_2026-12-18.md`.
- Code: v8 core in progress on branch `engine3-v8-core-20261218` (local, not pushed): first version used 1.5x 10m swings; tests showed a 70-pt pullback reads "up move broken" (would allow a short where Brian buys the low) → replaced by the Active Move lock per §00. Trading still OFF (`ENGINE8_KILL_SWITCH=1`).
- Waits on owner: the "with the move" GO just above the zone top (safeguard change), its stop below the midline, ES Master 50–61, entry method, 3 vs 1 contracts.

## 2026-12-18 — Engine 22 Recorder (scheduled :15 run): Minute (i) end CANDIDATE 7383.75, (ii) DOWN (branch `engine22-minute-i-7383-20261218`)
- Owner 12/18 12:04 AZ in #475 (relayed by the Engine 22 Manager, 19:05:21Z): "tell reader to minute wave 1 fibs in when should be around 7381" on the Wave Reader proposal 12:10 AZ. Minute card only (E7). All seven points match the 10m wicks.
- Card: Minute (i) 6922.25 → 7383.75 (461.50), (ii) DOWN boxes 7274.75 / 7207.50 / 7153.00 / 7098.50 / 7021.00 / 6922.25 (hard limit, display only). Lines: (i) not done = 10m close above 7383.75; kill = close below 6922.25. Own touch block (bars after the 10:20 AZ (i) end bar).
- Submicro W5 still CANDIDATE (no 10m close below 7346.75 yet), so no Minor change; Micro blank. #958 left open (outdated).


## 2026-12-18 — Engine 3 Manager (Claude): v8 wired into the snapshot in SHADOW (branch `engine3-v8-wiring-20261218`)
- Owner 12:05: "we will not be using old engine 3 code, we will start using your new code"; 12:47 "yes" to the wiring PR + the review fixes. PRs #961 (§00) and #962 (v8.1) merged 12:05 on the owner's word.
- v8.2: Engine 22 count OK is a cage lock (killed or not read = no new trading, owner Dec 7); AI hold-just-outside exception only with the Active Move RUNNING that way; `entryArea` for a live-price check by Engine 6/8; fill counts only for this GO inside its 60 min; `go.how`; identity (contract, candidate, zone, visit) passed through; Engine 29 feed STALE = unknown.
- Wiring: `ENGINE3_V8_ENABLED` (default OFF) runs v8 each snapshot cycle (deep 5m -> 10m, Engine 26 zone + visit, Engine 22 card, Engine 29 feed, owner zones), publishes `confluence.context.reaction.engine3V8`, keeps the GO ledger + day log under `/var/data/replay/engine3/v8`, routes `/api/v1/engine3/v8/{latest,day,ledger}`. Nothing reads it for permission. The old `next` engine is untouched until Brian switches.
- Not wired yet: Engine 8 fill hand-off (an unfilled GO ends after 60 min — safe); Engine 6 reading v8 (Engine 6 team); dashboard card (frontend). Trading OFF.

## 2026-12-18 — Engine 6 Manager (Claude, from 13:01 AZ): Engine 6 v2 wiring (branch `engine6-v2-wiring-20261218`)
- Owner made Claude the Engine 6 Manager; ChatGPT Engine 6 is the independent reviewer. Reviewed #959 at `c5eae3ff` (no blocking findings) and carried it into this branch.
- Owner decisions today: rule table (#960 13:00), no shadow period — go live and watch (13:03), order rule at the GO (13:09: inside → market, past → limit at edge, against → no order, cancel on GO end), every GO needs same-visit Engine 4.
- Built Engine 6 v2 behind `ENGINE6_V2_LIVE_ENABLED` (default OFF): only permission source while ON, final denial (approval lock no-op), limit via the existing working-order step, fill hand-off to Engine 3 v8. 16 new synthetic tests; related suites green (engine3NextLive and engine6Strategy1Phase4 fail on main too).
- Next: ChatGPT exact-head review; Engine 3 Manager to source v8 contract from the ES feed; PR B (Ironbeam limit copy). Waits on owner: merge, then switches (`ENGINE3_V8_ENABLED`, `ENGINE6_GO_LIMIT_BACKUP_ENABLED`, `ENGINE6_V2_LIVE_ENABLED`) only outside a zone, and lifting `ENGINE8_KILL_SWITCH`.
## 2026-12-18 — Engine 3 Manager (Claude): v8 AI caller in SHADOW (branch `engine3-v8-ai-caller-20261218`)
- #966 merged 12:59 on Brian's word; `ENGINE3_V8_ENABLED=yes` set on frye-market-backend-1 (~13:03 AZ) — v8 runs live in shadow (first read: 7,374 just above 7,335–7,373, up move running, code WAIT, AI exception open). Trading OFF.
- Owner 13:12: the AI makes the full call at every zone in shadow (option A); cost ~$1–3/day approved. Built: `logic/engine3/v8/ai/{prompt,parseCall}.js`, `routes/engine3V8Ai.js` (picture-job consumer, caps, saves to `/var/data/replay/engine3/v8/ai/<date>/<hhmm>.json`), examples doc (Cases 001–004, range circles, negotiation). Switch `ENGINE3_V8_AI_ENABLED` (default OFF).
- Engine 6 (new Claude Engine 6 Manager, #446): reads the v8 record directly; Brian approved his original order rule for Engine 8 (market inside entryArea, limit at its edge if price ran past, none if against, cancel when the GO ends).

## 2026-12-18 — Engine 4 Lead: after-hours floor 1.3×
- Branch engine4-afterhours-1p3-20261218: v8 `afterHoursMinRelVol 1.3` (regular 1.0×), `minRelVolFor()`, tests 34/34. Read Engine 3 v8 (#962/#966/#968/#970) to line up: Engine 3 GO = 10m take + hold; Engine 6 still needs Engine 4 volume. Waits on owner: merge outside a zone.
## 2026-12-18 14:06 AZ — Engine 3 Manager: Trader View v8 card preview (PR #973)
- Built the Engine 3 v8 Trader View card with the owner's 8 items. Off by default; shows only with `?engine3=v8` or `TRADER_VIEW_ENGINE3=v8`. Display only.
- Engine 4 (#446) asked for the GO candle close time and the GO end reason: both already in the v8 record (`go.startMs` = GO candle close time; `go.lastEnded.reason`). Visit match: zone + side first, visit ID as backup (agreed).
- Waits on owner: approve the preview, then merge #973 (outside a zone) and set `TRADER_VIEW_ENGINE3=v8`; the dashboard app also needs to show the new fields (cage, AI).

## 2026-12-18 — Engine 4 Lead: fresh-at-GO rule sheet (proposed)
- ENGINE4.md: PROPOSED "Engine 4 must be fresh at Engine 3's GO" (last same-side bar ≤ 20 min before the GO close). Replay Dec 11–18: blocks 0 of 7 confirmed GOs; safety rail only. #971 merged (after hours 1.3×). Waits on owner: approve or drop the sheet.

## 2026-12-19 — Engine 4 Lead: Engine 3 answer (issue #446), owner-approved
- Volume stays required on every GO; 20-min freshness rule dropped. Started `docs/engine4/BLOCKED_GO_CASES.md` (3 cases: 2 missed winners in thin volume, 1 saved 31-pt loss). PR #974 updated to record the decision.

## 2026-12-19 — Engine 22 Recorder: Minute (i) UP developing, end tied to the Submicro W5 end (branch `engine22-minute-i-tied-submicro-20261219`)
- Owner 12/19 13:13–13:14 AZ; new owner-locked line in WAVE_RULES P1: "Minute (i) ends when Submicro 1–5 ends". Minute card only (E7); supersedes `minute-ii-20261218` (#965).
- (i) wave (5) boxes from (4) 7218.50 (P3, 0.25 rounding): 7286.25 / 7328.25 (touched 12/18 07:40 / 08:40 AZ) / 7396.00 / 7421.25 / 7546.50. No (ii) boxes until the Submicro end-confirm line (10m close < 7346.75) is met with W5 not extending; then the card switches to the prebuilt (ii) DOWN card (retrace of 6922.25 → the Submicro W5 end; shared builder) in the same touch pass. The Submicro W5 touch block now runs before the Minute blocks (moved, unchanged).
- No new price anchors (minute.r1218.* + submicro.r1218.w5.high). Placeholder go-live 2026-12-21T01:00Z; weekend: the owner merges.

## 2026-12-19 — Engine 22 Recorder: Minute (i) recorded touches (reviewer #981 note 1; branch `engine22-minute-i-recorded-touches-20261219`)
- The 12/18 touches of the Minute (i) (5) boxes (7286.25 at 07:40 AZ, 7328.25 at 08:40 AZ; 10m highs 7287.25 / 7335.50) are recorded in decision `minute-i-tied-submicro-20261219` (`recordedTouches`) and written into the card at build; "(i) high so far 7383.75 (12/18 10:20)" from the Submicro W5 end anchor. Window touching never downgrades or re-times them. Weekend (0 bars) and Monday-window tests added.
- Not done: ESH7 level labels — the dashboard's roll display already shifts every price in card text by +63.75 (`engine22RollDisplay.js`), so ESH7 labels would show double-shifted (7286.25 → 7350.00). Labels stay stored-frame (dashboard shows ESH7). Reviewer note 3 (window-based touches on all recent cards) logged in STATE.md as a design item.
## 2026-12-19 — Engine 8: Strategy 1 40-point sizing rule (switch OFF)
- Owner Dec 9 rule, built for Sunday 4 PM AZ paper: risk ≤ 40 pts → 3 contracts; > 40 → 1 contract, P1 only; no valid stop → no trade. Switch `STRATEGY1_RISK40_SIZING_ENABLED` (OFF by default).
- (Superseded by the Dec 19 14:15 rework below.) Engine 8's trade manager now manages a 1-contract trade (on main it skipped it: unmanaged). Ironbeam copy never exceeds PAPER contracts.
- Rule sheet: `docs/strategy1/RISK40_SIZING_RULE_SHEET.md`. Adds (P2/P3 by limit) not built: Engine 8 limit-order work (#629).
- Related suites: same 23 failures as main (pre-existing), +15 new passing tests.
- Waits on owner: review + merge, then set the switch to 1 before Sunday 4 PM.
- Dec 19 14:15 owner (via Engine 3 review on #983): risk from the REAL entry (market fill / limit price), one stop number (v8 `stopShown` = 26B stop, else no trade). Reworked: Engine 7 checks the stop agreement; Engine 8 decides 3 vs 1 at the fill using Engine 9's `toStrategy1SingleContractP1Plan`.
- Dec 19 14:36 owner: a stop mismatch must never block a trade. The trade uses Engine 3 v8's shown stop (it replaces 26B's), and the plan's stop only when Engine 3 shows none (`logic/strategy1/engine3StopForTrade.js`, applied in the snapshot before Engine 7).

## 2026-12-19 — Engine 9 Manager (Claude, new): audit, rebuild design, Stage 1 (branch `engine9-rebuild-tests-20261219`)
- Owner made Claude the Engine 9 Manager (writes the rebuild); ChatGPT Engine 9 helps write and double-checks every exact SHA. Thread #986.
- Audit (project doc `claude/ENGINE9_FULL_CODE_AUDIT_2026-12-19.md`): reproduced two permanent management freezes in 28A (ambiguous same-bar stop/target; trade older than the ~3-day 1m window). Root cause: state rebuilt from bar history every cycle. Design v2 (answers ChatGPT A–I): #986 comment 7876654697.
- Render step 0 (read-only): risk40 OFF, halfway breakeven ON, `ENGINE8_KILL_SWITCH` set (value unseen); 28A step `code=1` every cycle since 2026-12-17 15:15Z; 0 open PAPER trades. New finding J: the kill switch also stops protective management.
- Stage 1 (tests + docs only, no trading change): `docs/engines/ENGINE9.md` draft rule sheet (R1–R12, states, pending D1–D5); golden plan tests (8) and golden lifecycle tests (8, hand-computed from the owner rules, pass on v1); reproducers R1/R2/J + P1>P2 as `todo`; shared harness `tests/helpers/engine9LifecycleHarness.js`; CI `.github/workflows/engine9.yml`.
- Next: ChatGPT Engine 9 review at the exact SHA; Stage 2 (Plan v2 + durable state + Engine 8 outbox reconcile, no routing).
- Waits on owner: approve ENGINE9.md and decide D1–D5; confirm whether `ENGINE8_KILL_SWITCH` is on.

## 2026-12-19 — Engine 9 Manager: Stage 1b consumer goldens (branch `engine9-consumer-goldens-20261219`)
- #988 merged on Brian's word (17:42 AZ). Owner turned PAPER back on: `ENGINE8_KILL_SWITCH` off, `STRATEGY1_RISK40_SIZING_ENABLED=1` (17:06 AZ); first cycle after the restart: 28A `code=0`, execution `code=0`, run-all ok. Scheduled read-only check after the Sunday open.
- Stage 1b: `engine9ConsumerGoldens.test.js` runs the REAL chain (E7 → E9 → E8 adapter → executor → E10 journal → What-If / Trader View / Owner Exit → 28A) in isolated processes (`tests/helpers/engine9ChainRunner.mjs`). Cases: LONG 3, SHORT 3, 40-pt over (1 contract, P1 only, same planId), 40-pt at exactly 40.00 (3 kept), Engine 7 = 2. Full-output goldens in `tests/fixtures/engine9/`; consumer list pinned (CG6); CI now runs Engine 9 when any consumer file changes.
- Finding CG5: an Engine 7 approval of < 3 contracts is refused by Engine 8 (`REJECTED_SIZE_PLAN_MISMATCH`), because the plan is always 3 blocks. Waits on Brian / Engine 7.
- Next: ChatGPT review at the exact SHA; then Stage 2 (Plan v2 + state + outbox, no routing).

## 2026-12-19 — Engine 9 Manager: v2 written (branch `engine9-v2-rebuild-20261219`, OFF by default)
- Brian: "rewrite the entire script now". v2 = `logic/engine9/v2/{rules,buildPlan,advanceManagement,stateStore}.js` + `jobs/engine9ManageTradesV2.js` + `jobs/engine9ManagementStep.js` (run-all step 0 now calls the step; it runs v1 unchanged unless `ENGINE9_MANAGEMENT_MODE` is set). 1,225 lines vs v1's 3,747.
- Tests: plan drop-in vs v1 on 3,000 random inputs (same planId); management core passes every hand-computed golden G1–G8 and fixes R1 / R2 / J / the 1025 → 1024 loosening; property tests (500 random paths: stop never loosens; any split into cycles = one cycle); runner end to end in LEGACY / SHADOW / ACTIVE. Two v2 bugs were caught by these tests and fixed before the PR (an unconfirmed target exit was treated as done; v1's breakeven record was back-applied in shadow).
- Not wired yet: the snapshot plan (v1) and Engine 8's 3 → 1 reshape. They wait for #992, then a small PR. D4 also needs Engine 8's exit route to accept exits under the kill switch.
- Waits on owner: merge (OFF, safe), then `ENGINE9_MANAGEMENT_MODE=SHADOW_COMPARE`; D1 / D2 / D4 / D5; ChatGPT exact-SHA review.

## 2026-12-20 — Engine 9 Manager (Claude): Engine 20 alignment
- Replied AGREE on #986 (7893755629).
- R9 fixed in ENGINE9.md: the real fill decides; ≤ 40 → 3, even if planned 1; always 3 or 1 (#992). R13 kept as the fallback.
- v2 `advanceManagement({ barMs })` added for 5m backtest weeks; live default unchanged.
- #993 head 06f4fc6, #990 head c8d43cb. Tests: 113 pass, 0 fail.
- **Waiting on:** ChatGPT review; Brian's merge of #990 then #993; Engine 20 to fix passover §3.5.
## 2026-12-19 — Engine 7 Manager (Claude): rule sheet approved (#987)
- Owner made Claude the Engine 7 Manager (rewrites Engine 7). ChatGPT Engine 7 checks the rules and reviews every PR at its exact SHA.
- Audit of Engine 7 on `ef3ddf9`: the math is correct for its rules, but it's a 1,615-line file. Findings: two sizing owners when RISK40 is on (Engine 8 rescales Engine 7's fields); a 2-contract result has no plan; silent $50 (ES) fallback; Engine 7 built twice per snapshot; no rule sheet. `engine26Engine7Engine9CombinedVerification` already fails on main.
- Owner decisions:
  - RISK40 (≤ 40.00 pts from the real entry → 3 MES; over → 1 MES, P1 only; no valid stop → no trade). $200 per contract is the limit for 3.
  - Forced-3 data collection retired.
  - A 2-contract trade = C1 at P1, C2 at P2.
  - Engines 8/9 will ask Engine 7 at the fill; no edits to their code without the owner or their owners.
  - Hold-outside-zone setup uses the 0.25% far-edge stop (decision A).
  - Stop moves confirmed (halfway breakeven, 50% lock after P1).
  - RISK40 activation for PAPER by Sun Dec 20 16:00 AZ (recorded on #987).
- `docs/engines/ENGINE7.md` added (owner-approved Dec 19 17:08 AZ). No code changed.
- Next: ChatGPT final check of the sheet; then PR A (characterization tests + repair the broken combined test), no behaviour change.
- Waits on owner: how Sunday's activation is done (the existing #983 switch vs waiting for the rebuild).

## 2026-12-20 — Engine 22 Wave Reader: hindsight history builder for the Engine 3 backtest (#986)
- Built `services/core/logic/engine22/backtest/buildHindsightHistoryV1.js` + job `services/core/jobs/buildEngine22HindsightHistory.js` + owner labels `services/core/data/engine22/backtest/owner-wave-points-20261220.json` (20 points, MINOR + MINUTE; running rows kept as `notPoints`).
- Bars: the ES live-contract 10m feed (ESH7) from Aug 24 onward. Every owner price matches a 10m bar exactly in that feed. The Engine 11 `continuous=back_adjusted` series does not match (1.5–16.5 pts off before the roll).
- Dry run on real bars (scratch only, nothing committed): 5,268 lines per degree; all points confirmed. Flags: Minute (iv) 11/12 7749 is in (i) territory (7724), so the RULEBOOK kill fires 11/11; the Minute (iv) 12/11 7182.50 is not the wave high (7193.25 at 09:30 AZ, and 7185.50 on 12/14 before the (v)), so the W5 kill fires 12/14 01:30Z.
- Waits on owner: the confirmation rule (23.6% / 10 / 25), the W4 overlap policy (RULEBOOK vs OWNER_ACCEPTED), and whether (iv) 12/11 should be 7193.25. After that: merge, then one run on the server.
- Owner answers (12/20 11:34 / 11:37 AZ, via the Engine 22 Manager): the 23.6% rule is approved; the 11/12 (iv) overlap is OK (OWNER_ACCEPTED, kill = W3 start 7899.75); (iv) 12/11 is now 7193.25 @ 09:30 AZ (owner said 7191.50 @ 9:15, which is not on the feed). Re-run: no count killed anywhere in the window. Remaining note: a 12/14 wick to 7197.75 before the (v) (no close above 7193.25). Waits on owner merge, then one run on the server.
- Reviewer (PR #997 PASS WITH FIXES): the W4 kill line used the not-yet-confirmed (iv) point (a peek). Owner 12/20 12:52 AZ chose option C: the rulebook W1-end line holds while the W4 runs, and the count is revived at the (iv) confirmation close. Result: Minute W4 killed 11/11 17:20Z, revived 11/13 15:00Z; nothing else killed. A truncation test with a W4 overlap is added.

## 2026-12-20 13:20 AZ — Engine 3 Manager: two owner decisions for the backtest
- Hold-just-outside setup (Case 003): stop is the normal 0.25% beyond the far edge; the midline stop is dropped (it came before the 40-point rule). ENGINE3.md §00 item 5 updated.
- The AI caller runs in the Strategy 1 backtest on past days (owner yes); answers saved so reruns don't call the API again. Engine 3 replay entry point ETA Mon Dec 22.

## 2026-12-20 — Engine 8: replayPaperFill for the Engine 20 backtest (#986)
- Owner 14:39 AZ: build it now. New pure `logic/trading/engine8ReplayFill.js` → `replayPaperFill({ ticket, bars1m, asOf, contract, barMinutes, switches })`.
- Same functions as live: `selectMarketFill` (last closed bar close, 2-min freshness, now with an optional bar length for 5m days), Engine 7 `sizeStrategy1ActualEntry`, `withEngine7ActualSize`. Market only; one trade at a time; duplicates refused. 5m days flagged `FILL_ON_5M_APPROX`.
- Live fill unchanged (the `barMs` default is 1 minute). Refactoring live to call `replayPaperFill` is a separate later PR.

## 2026-12-20 15:20 AZ — Engine 3 Manager: Active Move lock removed (owner)
- Owner 15:18: remove the "never against a running ES Active Move (Engine 29)" rule; Engine 6 removes its backstop too.
- v8 cage: lock deleted (decide.js); AI prompt no longer says "never against a running move". Active Move still read (facts + AI-only hold-outside exception). Case 001 still blocked by 30m EMA10 + location. ENGINE3.md §00 item 2 updated. Tests 48 pass.

## 2026-12-20 — Engine 20 (Backtesting): full-chain harness (#986)
- Owner named Backtesting **Engine 20** (old `engine15*` untouched). All six engines AGREE on #986. Owner decisions today: Engine 3 is backtested on the #997 hindsight wave labels; zones as they were each day; raw contract prices (Engine 11); Active Move rule removed (E3 #1005 merged, E6 #972 pending); #993 merged.
- New: `logic/engine20/chain.js` (pure chain: E3 → visit ids → E4 → E6 → 26B → E9 plan → E8 fill/E7 size → E9 management; CODE / AI / BOTH trade rules; results sheet), `jobs/engine20Backtest.js` (server run; reads the reviewed Engine 22 file and the saved Engine 3 AI answers; never calls the AI), `routes/engine20Backtest.js` (read-only runs for the chart tab), `docs/engines/ENGINE20.md`, tests `engine20Chain.test.js` (synthetic; the real engines take, size and manage a trade to P1/P2 and the 50% lock).
- Next: owner merge → one run on the server (harness check Nov 30 – Dec 18, then Oct 20 – Dec 18) → BACKTEST tab (Frye-Dashboard) → must-pass report → the owner's 2 other strategies.
- Waits on owner: merge; the AI spend cap for Engine 3's paid AI pass ($50 suggested).
## 2026-12-18 — Engine 6 Manager (Claude): v2.2 fixes after ChatGPT's audit (branch `engine6-v2-fixes-20261218`)
- 13:47 Brian set `ENGINE3_V8_ENABLED=yes`, `ENGINE6_GO_LIMIT_BACKUP_ENABLED=1`, `ENGINE6_V2_LIVE_ENABLED=1` on backend-1 (via Claude). ChatGPT's audit of #969 (#960 7852910612) found 2 critical, 1 blocking and 3 high wiring issues. Claude turned `ENGINE6_V2_LIVE_ENABLED=0` and `ENGINE6_GO_LIMIT_BACKUP_ENABLED=0` (live 13:50 AZ). `ENGINE3_V8_ENABLED=yes` stays (shadow).
- Fixed F01–F05 with regressions (23 v2 tests); F06 safety map written, two items left open. Next: ChatGPT re-audit at the exact head; PR B (Ironbeam limit copy). Switch back on only after re-audit and Brian's OK.

## 2026-12-19 — Engine 6 Manager (Claude): v2.3 market only for the Sunday paper launch (#972)
- ChatGPT re-audit of #972 (7873632678): F01/F04 PASS; A–D (limit path) critical. Owner agreed the split: limit orders belong to Engine 8 (#629, Engine 8 agreed). Engine 6 v2.3 = market only, one entry per GO, same-cycle final checks (E). Working-order edits reverted.
- Found: FOMC/CPI blackout (Dec 10 rule) is not coded anywhere; live price has no timestamp. Recorded in ENGINE6.md.
- Sunday 4 PM AZ paper launch needs: re-audit + owner merge of #972; `ENGINE6_V2_LIVE_ENABLED=1`, `ENGINE3_V8_ENABLED=yes`, `ENGINE6_GO_LIMIT_BACKUP_ENABLED=0`, `ES_CONTRACT_OVERRIDE=ESH7`, `ENGINE8_KILL_SWITCH=0`, `IRONBEAM_KILL_SWITCH=1`; Engine 8 checks for stuck paper locks.

## 2026-12-20 — Engine 6 Manager (Claude): Active Move veto OFF (owner 15:14 AZ)
- Owner: "Remove that rule for right now. We have to move on." Engine 6 v2.4: the Engine 29 Active Move veto is behind `ENGINE6_ACTIVE_MOVE_VETO_ENABLED` (default OFF). #972 updated; 14/14 v2 tests. Engine 3 v8's own Active Move lock is unchanged (Engine 3's call).

## 2026-12-21 07:50 AZ — Engine 3 Manager: end-of-wave-5 lock (owner)
- Live 07:20: v8 GO LONG at 7417 (zone 7390–7428) while Engine 22 Submicro W5 UP had already touched its 1.0 target 7403.5 (02:50); price fell back under the midline. No trade (Engine 6 v2 stood down; Engine 4 waiting). The Engine 3 AI was down (API 400 since 21:20 Dec 20).
- New cage lock `NOT_AT_END_OF_WAVE5` (per side). Tests 121 pass. Needs the owner's merge OK (price is at a zone).

## 2026-12-21 — Engine 4 Lead: Engine 4 memory facts live (owner "make it live")
- PR (this): Engine 4 publishes `lastConfirmedBySide` (facts only, no change to its read). Replaces #1014; Engine 6 rule is Engine 6's #1013 (switch ENGINE6_E4_MEMORY_ENABLED OFF). Engine 20 tests on main already had 6 failures before this change.
## 2026-12-20 — Engine 6 Manager (Claude): Engine 4 memory rule sheet + switch (branch `engine6-e4-memory-20261220`, stacked on #972)
- Engine 20's backtest: accepting Engine 4's same-side, same-visit confirmation from the last 60 min took Strategy 1 from 24 trades / +346 pts to 31 / +668. Owner asked for a rule sheet and a switch, OFF by default.
- Decided: Engine 4 owns the memory (publishes `lastConfirmedBySide` from its own visit state); Engine 6 owns the rule (window, side, visit, cancel). Engine 6 part built behind `ENGINE6_E4_MEMORY_ENABLED` (OFF); 18/18 v2 tests. Waits on: owner OK of the sheet (60 vs 30 min; does a newer opposite read cancel), Engine 4 building the field, Engine 20 re-run after #1009.

## 2026-12-21 — Engine 6 Manager (Claude): #972 live + Trader View Engine 6 v2 card (preview)
- 07:45 AZ owner: "flip the new code we wrote to live" (no open trade). #972 merged → main 7f65447 (after merging main in; HANDOFF_LOG conflict, both sides kept). Live check 07:48: engine6.v2.4, market only, Active Move veto OFF.
- 08:46 owner: "update engine 6 tradview so i can look at and see everthing going". New card `logic/traderView/engine6V2Card.js`, same style as the Engine 3 v8 card: the call, Engine 3, Engine 4 (now or memory), price vs entry area → order type, Engine 6's checks one box each (✓ / ✗ / not reached), switches, all reasons in words. Preview `?engine6=v2`; owner switch `TRADER_VIEW_ENGINE6=v2`. Display only.

## 2026-12-21 — Engine 22 Recorder: Submicro W5 six boxes (owner 09:33 AZ)
- Owner: "put all 6 fibs in submicro ... yes and merge it now". Submicro W5 UP card only: new decision `submicro-w5-six-fibs-20261221` (switch = its effectiveFromUtc; earlier views keep the three 12/18 boxes). Six W5 boxes ESH7: 7368.50 / 7381.75 / 7403.50 / 7419.00 / 7423.50 / 7438.50 (LAST box / ceiling). Second structural line: count wrong on a 10m close above 7438.75 (alert, not a stop); W2 7268.00 count-dead line, stop line, other degrees unchanged.
- Next: the touch layer's ~120-bar window will drop today's touches (7403.50 / 7419.00 / 7423.50) in ~20 h, same as the existing boxes; add recordedTouches if the owner wants them kept.

## 2026-12-21 11:45 AZ — Engine 3 Manager: v8.3 — re-entry (2 h, rule A) + stop 11 pts past the edge (owner)
- Owner 10:44–11:33: look at the whole visit; a GO that expired with no fill can come back within 2 h of the first GO without a midline retake, on a 10m close past the midline AND past the previous candle's low/high (rule A). Stop = 11 pts past the far edge (6-month count of pokes outside owner zones: ~90% survive).
- decide.js: one shared `formGo` path for first GOs and re-entries; `reentry` state (opened only by NO_FILL_60_MIN; closed by the window, the other side owning the midline, next zone, Engine 22 kill); truthful reason line (the old one named an older blocked GO, which confused the AI twice today); `zoneRead.reentry`. config: `reentryWindowMin: 120`, `strategy1StopPtsPastEdge: 11`. Version engine3.v8.3.
- Replay of today's real candles: 09:40 GO SHORT 7404 → expired 10:40 → 11:10 re-entry blocked (30m EMA10) → 11:30 re-entry GO SHORT 7401.75, stop 7439.
- Tests: engine3V8* 4 new (stop, re-entry, window, other side). Needs owner merge OK (price at a zone during market hours). Engines 7/8/9/26/20 told about the stop.

## 2026-12-21 ~12:00 AZ — Engine 26 Manager: Strategy 1 stop = 11 pts past the far edge, one shared rule (owner "fix it and merge now")
- New `logic/strategy1/strategy1Stop.js` (11 pts past the far drawn edge, rounded outward). Engine 26B and Engine 3 v8 both use it; the 0.25% code is gone from 26B and v8 config. Tests: shared rule + 26B (11-pt values, off-tick rounding, 26B == Engine 3 v8). ENGINE26.md updated.
- Same 20 pre-existing failures before and after (engine20Chain, phase 4/5 Strategy 1, rollover, Engine 8/10 provenance) — not from this change.
- Still for other teams: Engine 7 rule sheet §2 (says 0.25%), Engine 9 management/stop-lock math, Engine 20 11-pt vs 0.25% backtest. Owner to confirm `STRATEGY1_RISK40_SIZING_ENABLED=1`.

## 2026-12-21 12:30 AZ — Engine 3 Manager: v8.4 — the side that owns the zone keeps it for the whole visit (no clock)
- Owner 12:13–12:23: #1025's 2-hour re-entry was built on top of the old "ownership wiped when a GO ends" rule (a patch). Replaced: ENGINE3.md §00 4b rewritten first, then decide.js.
- Removed: the ownership wipe after a no-fill or blocked GO, the 2-hour re-entry state/config/events, outdated header notes (shadow, Active Move lock). Fixed a dangling-else that hid the "who owns" reason line.
- New: one formGo path; ownership lost only on the other side's take+hold, leaving the zone, the next zone, an Engine 22 kill. Later GO = 10m close past the midline and past the previous candle's low/high, same checks. Reason line: "Sellers own the zone since …; next GO …".
- Replay of today (zone 7390–7428): GO SHORT 09:40, GO SHORT 11:30; at 12:30 "Sellers own since 09:40". Tests: 6 new/rewritten; engine3V8* + traderView* pass. Not merged: owner reviews the chart first.
- 12:35 (same PR #1029): owner 12:30–12:33 — price that leaves the zone and comes back within 2 h keeps the same story (who owns the zone; never an old GO). Away > 2 h = new story. config `awayFromZoneMaxMin: 120`; visit finder joins zone runs with gaps ≤ 2 h; ENGINE3.md §00 4b updated first. Case 003 test updated (buyers still own the zone there). 2 new tests (back within 2 h keeps sellers; away > 2 h starts fresh). 136 pass.
- 12:45 (PR #1029, reviewer findings): no later GO while NEGOTIATING (owner 12:37); an Engine 22 kill takes the zone away also with no GO live (ZONE_LOST in the GO ledger); a GO the ledger ended never revives when the kill clears. ENGINE3.md §00 4b first. 3 tests (each fails on the previous commit). 139 pass.
- 12:45: handoff for a NEW Engine 3 chat written to the claude.ai Project doc `claude/ENGINE3_MANAGER_PASSOVER_2026-12-21.md` (full passover: locked rules, crew, open questions) (owner: chat too long). #1029 NOT merged; open: Engine 22 kill = lose the zone or only pause (my wording, not the owner's), location 25%, Engine 22 gate redesign.
- 13:20 (PR #1029): owner 13:15 "If engine 22 kills a count, that means we can't take a trade. It doesn't matter what side we're on." → removed my own "a kill takes the zone away" rule and its ZONE_LOST ledger entry. A kill = no new GO either side (cage), the open GO ends and stays dead (Dec 18 rule); the owner is unchanged. 139 pass.

## 2026-12-21 13:30 AZ — Engine 8: owner ticket Close part + Split stops (DESIGN)
- Owner asked to close 1 contract alone and move each contract's stop alone. Rule sheet: `docs/strategy1/OWNER_TICKET_CLOSE_PART_RULE_SHEET.md`.
- Backend `ownerClosePart` / `ownerSplitStops` (+ routes `/close-part`, `/split-stops`); frontend buttons on the ticket. Each contract gets its own 1-lot stop; the existing per-order Move moves it. Target is not put back (v1).
- Waits on: owner merge of both PRs (backend first).

## 2026-12-21 14:45 AZ — Engine 3 Manager (new chat): v8.5 — the GO is a 10 EMA confirmation (owner 14:27 "Let's just put in that 10-minute rule right now")
- ENGINE3.md §00 4c first, then code. SHORT: 10m close below the 10m EMA10, full body past the previous low, next 5m closes lower (LONG mirror), anywhere in the zone. Forms at the 5m close.
- Removed: first GO (take + hold) and later GO (rule A) paths, `fresh` flag (audit #2 late GOs), 25%-past-the-midline limit, 30m EMA10 lock, `codeChecks`. Kept: #1029's zone story (includes #1029), GO ledger, 11-pt stop, wave-5 and Engine 22 locks.
- New locks from the owner today: 1h EMA10 (6 straight closes on, first close across off); wave 5 almost done = stay out until a 1h close across the 1h EMA10. Room 10 pts to the far edge is the Manager's number.
- Engine 20: a GO now forms at the 5m close after a 10m close. `replayEngine3V8Step` needs `bars5m` and a step at every 5m close; the chain steps at 10m closes only, so it shows no GO until it is updated (engine20Chain: 6 tests already failing on main, now 7).
- Reviewer (f83d851: REQUEST CHANGES) fixed: a missing 10m candle is never bridged; a resolved negotiation does not switch back on; a LIVE GO survives a revised candle; the next confirmation after a short kill can form; the confirming 5m close must be inside the zone; 6 more tests; bot prompt and docs wording. `engine3V8Backtest.js` now stops with a message (it cannot see GOs at 10m steps). Second review (1014649): every GO end is now saved to the ledger, so an ended GO cannot come back if the zone list fails or a candle is revised; a strong break or hold by the side that already owns the zone also ends the negotiation. Third review (2bc8ab6): the other side taking the midline back and holding it now ends the GO also when that side already owned the zone. Fourth review (ceac463): an Engine 22 kill now ends every open GO in the ledger, also while price is away from its zone. Fifth review (81152a9): an opposite GO ends the open one in any zone. Known and unchanged: more than ~50 h without leaving a zone = WAIT; Engine 6 counts "already traded" from the 10m close (go.startMs), not the 5m confirmation.
- Bot: still shadow; block + better inputs parked on local branch, not in this PR.
- Next: owner looks at the Dec 21 chart; independent review; merge only on his word.

## 2026-12-21 19:00 AZ — Engine 3 Manager: v8.6 — the 1h EMA10 rule is for fast moves only and closes out once met
- #1034 (v8.5) merged and live 18:19 on the owner's word. It turned the 1h rule back on at 17:00 inside a consolidation; that was not what the owner meant.
- Owner 18:42: the rule is for a big fast move; after a 1h close below the EMA10 it "should not come up again". 18:44: 10 closes in a row (was 6). 18:48: "price gapping out on 10 ema ... barely gapping out ... not considered price is moving fast".
- ENGINE3.md §00 items 2b and 6 first, then code: on = 10 straight 1h closes AND the last 10 on average 20+ pts from the 1h EMA10 (20 is the Manager's number: Dec 16 run 24, Dec 18 run 27, Dec 11 run 13, tonight 7). Wave-5 block against the wave: one 1h close across the EMA10 after the target was touched finishes it (the old "latest close" test is replaced; kept only when the card has no touch time).
- Replay Dec 14-21 (Engine 3 only, one strong up week, not a profit test): v8.5 14 GOs, 10 reach +20 first, 4 stop first. v8.6 19 GOs, 12 / 5, 2 still open (tonight 17:15 and 18:15 SHORT).
- 10 closes alone was also reviewed (1aa1bac AGREE), superseded by this commit in the same PR (#1038).

## 2026-12-21 19:40 AZ — Engine 3 Manager: AI bot — new teaching + test job (not live)
- Owner 19:15 "yes": build the new teaching and test it against the live one. Page: Project doc `claude/ENGINE3_AI_BOT_TEACHING_PAGE_DRAFT_2026-12-21.md`; Engine 22 answered our 16 questions.
- Why: the bot read wave 5 as near its end until 09:49, then said "7438.50 is still ahead, don't short" from 10:00 on, after two more levels went on the card (#1020). The state now comes from what price reached, worded from the v8 record.
- `logic/engine3/v8/ai/next/` (prompt, facts), `docs/engine3/v8ai/next/` (TEACHING, EXAMPLES), `jobs/engine3AiTeachingTest.js`, 15 moments in `data/engine3/`. Nothing live imports them (a test checks it). On the owner's switch they replace the live prompt and the old one is deleted.
- "Near its end" is for wave 5 only (not wave 3). The bot no longer sees the code's own call.
- Reviewer (db511ef: REQUEST CHANGES) fixed: rails off in the test (both are offered LONG / SHORT / WAIT everywhere, neither sees the code's call); unusable answers count as wrong; the Case 003 exception and range days are back in the teaching; three wrong fact lines; the money cap is a total over reruns and counts failed questions; the job is tested end to end.
- Next: owner OK to merge (restarts the server), then the ~$2 test in the Render shell, results to the owner before any switch. Engine 22 still owes checked moments for waves 2 and 4 and moves down.

## 2026-12-21 20:00 AZ — Engine 3 Manager: AI bot — ES Master lesson (owner 19:39, watching bot only)
- Owner 19:35–19:39: "when ES master is in between 50 and 61 it's consolidating but right now it's not consolidating ... price is getting weak"; "keep an eye on the ES master ... that will tell him if market is strong, getting heavy, consolidating or getting weak".
- `docs/engine3/v8ai/LESSONS.md` lesson 1. The wording of STRONG and GETTING HEAVY is the Manager's, from the owner's four names. Facts in `logic/engine3/v8/ai/esMaster.js` (now, 1 h and 6 h ago, last four sessions' high / low / last), from our own es-master-history route, saved with each call. Not read = the bot is told so; the call still happens.
- Both the live and the next teaching get it. It changes no trade, vote or lock (the 50–61 rule stays on hold, owner Dec 18).
- Held: the owner has a live short on (19:37). No merge or restart until he is out or says so. This branch includes #1039.

## 2026-12-21 20:40 AZ — Engine 22 Recorder: Submicro card rewritten plain (owner 20:24)
- Owner 20:23 "Why did you make these cards so confusing? It's confusing Engine 3's AI bot." / 20:24 "Rewrite the submicro card like the rest so its easy to read and not confusing bots" (MINOR card screenshot). Second change to this card today, by the owner's explicit order.
- Decision `submicro-card-simple-20261221` (switch = effectiveFromUtc, placeholder; the Manager sets it at merge). Title / PARENT / NEXT / levels box / box labels in the MINOR layout; one structural line (W2 7268.00, unchanged). Same six boxes, touches, wave W5 UP, stage.
- Removed the wrong W5 ceiling (#1020): the 7438.75 line, its wording, `ceilingLine` / `invalidationLines` / `w5MaxBelow`, and the touch-layer count-wrong rule. P1.2 caps W5 only when W3 < W1 (here W3 92.00 > W1 56.75). No 10m close above 7438.75 happened (high so far 7434.50), so it never fired.
- Frontend (not touched): the "EARLY WARNING — NOT SET" box is hard-coded in Frye-Dashboard `src/pages/rows/RowChart/overlays/Engine22MarketStructureCard.jsx` (INVALIDATION ZONES panel for any card with `structuralReference`); the generic card also shows an Origin row and a Status row (`waveEnd.label`, a reader field, kept).
- Owner 20:44 "Yes, that's what it should've been the entire time": all six boxes on ONE ruler (W1 from W4). Box 5 = W1 × 1.382 7425.25 (first touched 12/21 07:30 AZ bar, high 7434.50), replacing (W1 start → W3 end) × 0.618 7423.50. Plain card only.
- Next: reviewer on the head SHA, owner "merge N".

## 2026-12-22 07:30 AZ — Engine 22 Recorder: Submicro W5 complete, Submicro a DOWN + Micro A DOWN boxes (owner 07:05 / 07:10)
- Owner 07:05 "Complete wave 5. Now do fibs for micro a down and fibs for submicro a down" / 07:10 "Put these in right now so I can make sure they're correct in strategy card" (Wave Reader proposal, issue #475). Decision `submicro-w5-complete-a-down-20261222` (effectiveFromUtc placeholder; the Manager sets merge time + about 2 min) + one new anchor `submicro.r1222.w5.high` = 7434.50 ESH7 (12/21 07:30 AZ wick, owner-confirmed; the W4 close-below-7346.75 confirm line is not met, owner override).
- Submicro card: a DOWN, five boxes = retrace of W5 7346.75 -> 7434.50 at 0.618 7380.25 (touched 12/22 05:40 AZ) / 0.786 7365.50 / 1.0 7346.75 / 1.272 7323.00 / 1.618 7292.50; low so far 7366.25 (06:10 AZ); wrong on a 10m close above 7434.50. Micro card: A DOWN, six-box shared ladder of Minute (i) 6922.25 -> 7434.50: 7313.50 / 7238.75 / 7178.50 / 7118.00 / 7031.75 + 1.000 6922.25 hard limit (display only). Both: NEXT = B UP, no numbers.
- Two numbers differ from the proposal text by 0.25 because the shared tick (nearest 0.25) was used: Submicro 1.272 = 7323.00 (text 7322.75), Micro 0.786 = 7031.75 (text 7032.00). Owner to say if he wants the text numbers.
- NOT changed (flagged for the owner): the Minute card still shows (i) UP developing with its end tied to the old Submicro W5 candidate 7383.75 (owner 12/19 lock "minute 1 will end when submicro 1-5 end"); it needs its own owner word. The Submicro card was also changed twice on 12/21 (#1020, #1041); this change is a new owner order, not a patch of those.
- Touches before the decision time are recorded in the decision (`recordedTouches`, `recordedLowSoFar`) so the 10m window cannot drop them. Test: `engine22SubmicroMicroADown1222.test.js`.
- Next: reviewer on the head SHA, owner "merge N" (not while price is in a zone).

## 2026-12-22 08:15 AZ — Engine 3 Manager: AI bot reads MICRO and SUBMICRO together (owner 08:05, watching bot only)
- Owner 08:05: "I want your bot to start looking at micro and submicro. Tell them micro is a bigger picture ... Submicro are the 3 sublevels for micro."
- `logic/engine3/v8/ai/microCard.js`: Engine 22's Micro card through the one shared reader (`readSubmicroCard`; same contract roll, publish-time and fail-closed rules), as `facts.engine22.micro`. `decide.js` never reads it; a test proves the record is the same with any Micro card. Lesson 2 in `docs/engine3/v8ai/LESSONS.md`; both teachings show Micro first.
- Note: WAVE_RULES says a zigzag A has five waves inside; the owner reads three Submicro legs. The lesson follows the owner.
- Night of Dec 21: GO SHORT 21:05 → PAPER short 3 MES filled 21:20 at 7408.25, closed 07:15 at +77 pts, +$385. The GO ledger still says NO_FILL_60_MIN because the fill is not passed to Engine 3 (`fill: null`, audit Dec 21): open item. Target 1 (7373.25) was reached 06:00 and booked 07:15: question for Engine 9.

## 2026-12-22 09:00 AZ — Engine 22 Wave Reader: chart = current strategy cards only + Node Reader (owner 08:18–08:24)
- Owner: "we need to create a node elliot wave reader to make sure nodes line up on chart ..." / "before you fix this, we need to only draw the current strategy cards, not past strategy cards."
- Found: the chart's Micro / Submicro wave nodes came from `workingWaveNodes` November research models (Submicro `ownerSubmicroW3Nov9InternalResearch`, Micro `ownerMicroAbcDownNov16Research`), and the Submicro / Micro fib lines from the same November models (`cDownExtensionLevels` 7508.75 / 7473.25 / 7448 / 7416 / 7380.5 / 7323.25, ESZ6 numbers; Micro `w4RetracementLevels`). The 12/22 cards' stages are not in the `workingWaveNodes` stage list, so it fell back to November.
- Backend (DESIGN): rule sheet `docs/engine22/CHART_NODES_RULE_SHEET.md`; new `engine22WaveStrategy.currentCardChart` (`logic/engine22/chart/buildCurrentCardChartV1.js`): only the current card per degree, nodes = its wave points (ESH7), fib lines = its levels, Node Reader per node (ON_CANDLE / OFF_CANDLE with gap + reason / NO_BAR), flag only. Cards unchanged. `workingWaveNodes` left for other readers. Test `engine22CurrentCardChart20261222.test.js`.
- Frontend PR switches Submicro + Micro (nodes with owner price labels, card levels, Node Reader panel line). Minute / Minor / Subminute still draw from their older sources (Minute Nov 9 node, Minor degreeStates, Subminute Nov 16): owner to decide.
- Note: the backend has ~120 closed 10m bars (~20 h), so older nodes are NO_BAR there; the chart re-checks those on its loaded 10m candles.
- Next: reviewer on the head SHAs, owner preview + "merge" (not while price is in a zone).

## 2026-12-22 ~10:30 AZ — Engine 22 Wave Reader: two-lane cards, Micro + Submicro (owner ~10:00 "update these strategy cards every 10 minutes with 2 different lanes"; 09:53 "making this live right now"; 09:54 "just do submicro and micro")
- Backend (DESIGN): rule sheet `docs/engine22/TWO_LANE_CARDS_RULE_SHEET.md` + WAVE_RULES P17; `logic/engine22/lanes/buildTwoLaneCardsV1.js` adds `lanes` to the Micro / Submicro cards (owner lane = card unchanged; BOT — UNVERIFIED lane from closed 10m bars in the owner levels' contract: leading wave, RUNNING / NEAR_END / CANDIDATE_END, expected next + zone, six boxes, wrong-if, P1 checks, AI read beside; freshness; agreesWithOwner; `lanes.reader`). wave-read-inputs `twoLaneCards` (reader blocks, ages at read time). One alert per new disagreement on the existing path (`ENGINE22_TRANSITION_ALERTS_ENABLED`, normal priority). Never the gate, never the anchors file.
- Manager defaults (owner did not answer): disagreement = FLAG ONLY; Engine 3 = EVIDENCE only, no veto.
- Frontend PR: BOT lane block under the owner content of each laned card.
- Next: reviewer on the head SHAs, owner "merge" (not while price is in a zone). Minor / Minute: add to `TWO_LANE_DEGREES` when the owner says.
## 2026-12-22 10:05 AZ — Engine 22 Recorder: Minute (i) complete + (ii) six boxes; Submicro A six boxes (owner 09:53 "We are making this live right now")
- Two-lane rule sheet "Fix first": the Minute card still tied (i) end to the 7383.75 candidate; the Submicro a DOWN card had five boxes up to 1.618.
- MINUTE: P1 owner line ("minute 1 will end when submicro 1-5 end", 12/19 13:14) + Submicro W5 COMPLETE 7434.50 (12/22 07:05) -> (i) UP COMPLETE 6922.25 -> 7434.50 (512.25); (ii) DOWN six boxes from `retraceSixBoxLevelsV1`: 7313.50 / 7238.75 / 7178.50 / 7118.00 / 7031.75 / 6922.25 (hard limit, display only). Stage `MINUTE_II_DOWN_AFTER_I_1219` + flag `minuteIi1219` (the card the P1 line switches to; touch layer and readers already handle it). Wrong if 10m close above 7434.50 (alert). No box touched; low so far 7355.50 (12/22 09:20 AZ).
- SUBMICRO A DOWN: six boxes, one ruler (retrace of W5 7346.75 -> 7434.50, 87.75): 7413.75 / 7401.00 / 7390.75 / 7380.25 / 7365.50 touched; 7346.75 not. Wrong-if unchanged.
- Decision `minute-i-end-submicro-six-20261222`, recorded touches + low so far (stored ESZ6 lows) from the 10m feed (read-only). effectiveFromUtc placeholder: Manager sets merge + ~2 min. Test `engine22MinuteIEndSubmicroSix1222.test.js`; engine22/3/6/27/29 suites: same 146 failures as main.
- Next: reviewer on the head SHA, owner "merge N".

## 2026-12-22 ~11:00 AZ — Engine 22 Recorder: Micro A boxes on the intraday ruler (owner 10:50 / 10:54)
- Owner: "Whoever did the micro fibs did not do the intraday fibs. They did the long-term fibs." / "whoever writes the fibs, have them redo the fibs for micro now, for intraday level." Rule: WAVE_RULES P3 Intraday ruler (#1053).
- MICRO card only: Micro A DOWN six boxes = retrace of the Micro wave (Submicro 1-5) 7236.00 -> 7434.50 (198.50, ESH7), shared `retraceSixBoxLevelsV1`: 7387.75 / 7358.75 / 7335.25 / 7311.75 / 7278.50 / 7236.00 (Micro wave start, display only). Was the Minute (i) ruler (7313.50 ... 6922.25 = the Minute (ii) boxes). Ruler written on the card. Touched 0.236 (12/21 08:00 bar, low 7387.00), 0.382 (12/22 08:00, low 7357.00); low so far 7344.25 (12/22 10:30). Everything else on the card unchanged; Minute and Submicro unchanged.
- Decision `micro-intraday-ruler-20261222` (effectiveFromUtc placeholder; Manager sets merge + ~2 min). Tests `engine22MicroIntradayRuler1222.test.js` + guard `engine22IntradayRulerNoCopyGuard.test.js` (no Micro / Submicro box equals a Minute box).
- Next: reviewer on the head SHA, owner "merge N".

## 2026-12-22 ~14:45 AZ — Engine 22 Recorder: Micro B UP + Submicro A-B-C inside it (owner 14:32–14:54)
- Owner: "Remember, for the submicro, you need an ABC up, like I just did, for every move in the micro." / "Most of the time, you always see them ending on 0.618 to give you a heads up." / "Submicro A is done." / "And micro A is done. So the best way to do this is update B up on micro, and that will tell you where C submicro should end." New WAVE_RULES P3 rule "Every Micro move gets its own Submicro A-B-C" + c heads-up box 0.618.
- MICRO: A DOWN COMPLETE 7434.50 -> 7344.25; B UP six boxes (shared ladder, retrace of A, 90.25): 7365.50 / 7378.75 / 7389.50 / 7400.00 / 7415.25 / 7434.50 (display only). SUBMICRO: A DOWN COMPLETE; A UP 7344.25 -> 7386.75, B DOWN -> 7368.00, C UP running; c = a 42.50 from 7368.00: 7394.25 (heads-up) / 7401.50 / 7410.50 / 7422.00 / 7426.75 / 7436.75 (P3 c-up set, owner yes 15:15 AZ). Wrong-if 10m close < 7344.25 (Micro) / < 7368.00 (Submicro). Confluence: Micro B 0.618 7400.00 ~ Submicro C 0.786 7401.50. All points checked on the 10m bars.
- Decision `micro-b-submicro-abc-20261222` (effectiveFromUtc placeholder; set merge + ~5 min), new touch block (highs / close below start), test `engine22MicroBSubmicroAbc1222.test.js`. Bot lane code unchanged (its Submicro "expected next" reads W1 DOWN after C; the owner lane reads C DOWN).
- Next: reviewer on the head SHA, owner "merge N".

## 2026-12-16 — Engine 29 developer (Claude): ES Active Move v3 from the owner rule sheet (#937, DESIGN, shadow; PRs #938 + Frye-Dashboard #349)
- Owner approved the rule sheet 13:22 AZ (issue #937). Committed as `docs/engine29/rules/ES_ACTIVE_MOVE_V3.md` (exact text + constants + how the code reads it + 9 open questions). First card built under the new "no band-aid" rules.
- New `logic/engine29/v3/esActiveMoveV3.js` (pure state machine, own box, finished 10m decide / 30m confirm, session restart) + `activeMoveV3Store.js` (own state file). Lane `vnextActiveMoveV3` → `vnext.cards.activeMoveV3`; memory saved by the job. Nothing from the old card / Parent / range detector / v1 tactical imported (a test checks). 0 new data calls. v1 golden byte-identical; old card and Engine 4 feed unchanged.
- Dashboard (Frye-Dashboard): v3 card next to the current Active Move card on `/engine29-preview` only.
- Replay Dec 10, 11, 14, 15, 16 (local, 4 read-only `futures/ohlc` calls, nothing committed): PNGs `/home/claude/deliverables/engine29_active_move_v3_replay_2026-12-1{0,1,4,5,6}.png`. Dec 16: box 6,988.50–7,008 from 10:30 AZ (not 6,990–7,018), a 40-min FAILED_BREAKOUT 10:50–11:30, BREAKOUT_UP 11:40, TRENDING_UP 12:00, new box 7,036.50–7,058.50 at 12:30. 37–55 transitions per session (busy: FADING often right after a breakout).
- Waits on owner: the 9 open questions on the sheet (most important: Q1 which candles can form a new box during a move, Q2 FADING right after a breakout, Q4 a close outside during FAILED_BREAKOUT); review + merge both PRs (not at a zone). Old card deleted only when the owner switches.

## 2026-12-22 — Engine 29 Manager: Active Move v3 merged (owner OK 09:59 AZ, "merge now, don't worry if price is in a zone")
- Owner approved arrow 1 margin (breakout close >= max(2 pts, 10% of box width)) and new arrow 9 (FADING / FAILED_BREAKOUT break the other way past the other edge). Rule sheet `docs/engine29/rules/ES_ACTIVE_MOVE_V3.md` updated first.
- Live v2 card's box stretched with price (always NEGOTIATING); v3 locks the box. Replay Dec 15–22: v3 caught the Dec 21 7:30/8:10 stop grabs as FAILED_BREAKOUT and the Dec 22 8:00 break.
- #938 (backend): v3 shadow lane + `data.activeMoveV3` on /api/v1/engine29/chart-events. FD #349: v3 card. FD #327: chart preview (?e29chart=1) with the v3 strip at the bottom, old card as a thin strip above.
- Next: owner watches v3 next to v2, then switches the main card. Live 10m redesign (rule sheet first). Engine 4 shadow link (`forEngine4/index.js`) + duplicate day-file events still owed (#1022).

## 2026-12-22 — Engine 3 v8.7: after a trade closes, the midline first (NOT MERGED)
- Owner 09:36 AZ: "When we close out of a short or a long, before we get into another call, price has to hit the midline and see how price reacts around the midline before we can make another move." 09:39: build it without hurting the current code.
- One new lock `MIDLINE_AFTER_CLOSED_TRADE` (`logic/engine3/v8/afterClose.js`), ENGINE3.md §00 item 8. Reads the Strategy 1 PAPER trades (read only). Remembered in the GO ledger.
- Replay Dec 14–22 with the real closed trades: the Dec 22 09:25 short is blocked; with no trades given the calls are the same as before.
- Open: what "wins the midline" is (Manager's start rule: 10m close past it + the next 5m close). Engine 20's chain does not pass trades to Engine 3 yet, so its backtest does not apply the rule.

## 2026-12-22 — Engine 21 Manager (Claude): index alignment v1, display only
- Owner asked for ES, SPY, QQQ, IWM, DIA, NVDA, MDY and VIX (inverse) to the right of ES MASTER, 10m and 30m, with price and change since the open. 11:14 AZ: "Let's make it live so we can see it."
- New route `/api/v1/engine21-alignment/v1` beside v0; v0 and the strategy snapshot are unchanged. No engine reads v1. Rule sheet: `docs/engines/ENGINE21.md`.
- Next: test sheet for the owner (does alignment come before a hard ES move?), then the backtest.

## 2026-12-22 — Engine 3 AI bot: Engine 22's second lane (watching bot only; NOT MERGED)
- Owner 12:10 AZ: "you need to teach Engine 3 AI bot about the second lane so we can get an idea what's going on." 10:48: "i dont want to confuse engine 3 anymore but he needs to know what could happen."
- `ai/secondLane.js`: one short block after Brian's cards (the wave, how far it went, what could come next, the price that proves it wrong). Lesson 3. Prompt versions ai.7 (live) / ai.8 (next teaching). The code's call never reads it.
- Two differences from Engine 22's how-to-read page, told to the owner: "near its end" is a caution, not a stop; an old second lane means Brian's cards alone, not WAIT.
- Next: show the owner what the bot says with it on real moments.

## 2026-12-18 — Engine 1 Learner (scheduled daily run)
- Up day (7218.5–7383.75). Visits: 7186–7226 +17.3 (top edge, from above), 7268–7308 −8.3 (from below, A2), 7335.25–7373.25 −0.4 on the way up / +8.4 from above. Avg 8.6 today, running 11.2 over 39 visits (target ≤ 3).
- New auto lesson A5 (runs stop 4–14 pts short of the next zone's facing edge; today 7383.75 vs 7390). No trades; no Analyst runs; zones file unchanged.
- Waits on owner: review A1–A5; lesson 7 vs file (7188.75–7230 vs 7186–7226); approach-side (rule 3) and gap-parking (rule 7) notes.

## 2026-12-21 — Engine 1 Learner (scheduled daily run)
- Graded Dec 21 (up, 7354.5–7434.5) and Dec 18 late (no Dec 18 note was saved). Today: 7335.25–7373.25 turned on its midline (low 7354.5), fight +7.7; 7390–7428 first visits — fight on the 7400 overnight (−6.3, A4), RTH −2.3 with edge pokes 3–7 both sides, reclaimed. Day avg 6.7 (5.4 full visits); running 11.0 over 42.
- No Strategy 1 trades Dec 18–21. No Analyst runs; zones file unchanged. No new auto lesson.
- For the owner: A3 (close-bar poke) did not repeat on the last 3 up days; 7335.25–7373.25 upper-half watch (2 visits). Still open: lesson 7 vs file (7186–7226), gap parking (rule 7), approach side (rule 3).

## 2026-12-22 — Engine 1 Learner (scheduled daily run)
- Graded Dec 22 (−29). 7390–7428: overnight on the midline (+3.6), then parked on 7400 from above (−11.2, A4 +1). 7335.25–7373.25: RTH fight +4.4, two partial visits +16.1 / +12.3. Day avg 9.5 (4.0 for the two full fights); running 11.3 over 40 visits. Dec 18 and Dec 21 not graded (no saved note).
- PAPER short at the 7409 midline: T1 edge reached, +$385 — zone helped. Late T1 booking (~65 min) and profit-lock exit for Coach / Engine 8. No Analyst runs; zones file unchanged.
- No new auto lesson. Still for the owner: gap parking (rule 7; 7373.25–7390 today), lesson 7 vs file, shallow-edge-turn scoring.

## 2026-12-23 — Engine 1 Learner (scheduled daily run)
- Graded Dec 23 (up, +59; close 7446 over 7428). 7390–7428 from below: overnight −16.9 and pre-market −14.2 (both on the bottom edge, under 7400), RTH +3.8 (fight on both edges). 7335.25–7373.25 from above: wick on the midline (7353.75), closes above, +9.9; RTH-open wick +12.3. Day avg 11.4; running 10.7 over 53 visits.
- New auto lesson A6 (7335.25–7373.25 from above: midline = turn, closes 5–10 above; rule-3 count met) — pending owner review. No trades today; no Analyst runs; zones file unchanged.
- Housekeeping: the Dec 18 / 21 / 22 Learner PRs (#977, #1037, #1064) were never merged (held for price in a zone) and conflicted with each other; their notes, A5 and handoff entries are folded into this PR as written; the old PRs are closed as superseded.
- Still for the owner: review A1–A6; 7390–7428 rule-3 count met (lower side, mixed with 3 midline fights); gap parking (rule 7, 7373.25–7390); lesson 7 vs file (7186–7226).

## 2026-12-24 — Engine 22 Recorder: count line 7510 (PR #1076, NOT MERGED)
- Owner 09:43 AZ (relayed by the Engine 22 Manager): "Make that line 7510 if 7510   breaks our whole Model is broken we will have reevaluate it"; 09:50 "Yes" to build.
- Decision `count-line-7510-20261224`: Minute (ii) wrong-if moves from a 10m close above 7434.50 to a 10m close above 7510.00 ESH7 (old line + 12/23 13:50 AZ break kept as history); Micro B gets the same upper line. Submicro unchanged. Wick = warning only.
- Reviewer: PASS WITH NOTES. At merge: reset `effectiveFromUtc` to merge + ~5 min and check the 10m bars for any close above 7510.00 since 09:43 AZ (none through 09:50 AZ; high 7499.25).
- Waits on owner: "merge 1076".

## 2026-12-24 — Engine 1 Learner (scheduled daily run)
- Graded Dec 24 (Christmas Eve, early close; up +44, close ~7490). First visit to 7470–7510, from below at the open: fight 7493.8, err +3.8 (10m −0.4, 5m +0.9) — on the midline; highs capped at 7499–7499.75 (7500), top edge 7510 never tested. Overnight parked in the 7428–7470 gap; highs stopped 3.5–5.5 under 7470 (A5 case). Day 3.8; running 10.6 over 54 visits.
- No new auto lesson. No trades; no Analyst runs; zones file unchanged.
- Still for the owner: review A1–A6; 7390–7428 rule-3 count met (mixed); gap parking (rule 7); lesson 7 vs file (7186–7226).

## 2026-12-26 13:20 AZ — Atlas (Engine 28)
- Owner: ES Master chart line turns green at 60 (was 62). Frye-Dashboard #380 (line colours) + this backend PR (history band labels). Display only; Engine 3 AI's own 50–62 share and the gear shifter (50/62/69…) unchanged.
- Waits on owner: merge both (market closed Saturday).

## 2026-12-27 12:30 AZ — Engine 22 Recorder: Minute W3 UP + Micro W3 UP + Submicro W5 UP (owner 11:28 / 11:47 / 12:00, NOT MERGED)
- Owner (relayed by the Engine 22 Manager, order `claude/ENGINE22_TO_RECORDER_MINUTE_3_UP_ORDER_2026-12-27.md`): 11:28 "could this be the count i changed it blue is micro and and black submicro"; 11:47 "perfect now u can update submicro and micro"; 12:00 "Yes go ahead" (build only). Names: blue = MINUTE, black = MICRO (one size up, 200-point limit); Submicro = the Manager's pick with the AI bot's points, not Brian's labels.
- Decision `minute3-micro3-submicro5-20261227` + 9 anchors `minute.r1227.*` / `micro.r1227.*` / `submicro.r1227.*` (ESH7 − 63.75 stored). MINUTE W3 UP 6922.25 / 7276.75 / 7218.50, boxes 7437.50 (touched) / 7573.00 / 7669.50 / 7792.00 / 7927.50 / 8146.50, wrong < 7218.50. MICRO W3 UP 7218.50 / 7434.50 / 7344.25, boxes 7426.75 / 7452.25 / 7477.75 (touched) / 7560.25 / 7619.00 / 7693.75, wrong < 7344.25. SUBMICRO W5 UP 7344.25 / 7398.75 / 7353.75 / 7464.50 / 7440.00, boxes 7460.75 / 7473.75 / 7494.50 (touched) / 7509.25 / 7515.25 / 7528.25, wrong < 7440.00. High so far 7499.75 (12/24 10:20). All points checked on the 10m bars.
- Replaces the Minute (ii) DOWN / Micro B UP / Submicro C UP cards; the 7510 upper line (#1076) ends with them. Warning kept, not weakened: Micro W1 216.00 > the owner's 200-point limit. Submicro marked bot count with existing fields (callBy ENGINE22_MANAGER, callLabel, headline).
- effectiveFromUtc is a PROVISIONAL 2026-12-28T00:00:00Z: reset to merge + ~5 min at merge; not while price is in a zone. Test `engine22Minute3Micro3Submicro5_1227.test.js`.
- Next: engine22-reviewer on the head SHA; owner "merge #N".

## 2026-12-27 14:55 AZ — Engine 22 Recorder: PR #1089 updated — Submicro now W3 UP (owner 14:43, NOT MERGED)
- Owner 14:43 (relayed by the Engine 22 Manager, same order doc, part "CHANGE 14:45 AZ"): "Can't you just update sub micro and micro?" — the Manager read it as go and chose count B. Brian did not say B himself.
- SUBMICRO W3 UP (Manager's pick, bot count, not proven): 7344.25 (12/22 10:30) / 7398.75 (12/22 16:10) / 7353.75 (12/22 19:30), W3 running, high so far 7499.75. Boxes 7353.75 + 54.50 ×: 7374.50 / 7381.00 / 7387.50 / 7408.25 / 7423.00 / 7442.00 — all touched; the card says all boxes are used; no W4 numbers. Wrong if a 10m close below 7353.75. The two W5 points (submicro.r1227.w3.high / w4.low) are removed. Minute W3 UP and Micro W3 UP unchanged. Decision id kept (`minute3-micro3-submicro5-20261227`).
- Engine 3 v8: with Submicro W3 there is no end-of-wave-5 lock (new test runs the real `cage()`; control shows the old W5 card would have blocked new longs). The earlier PR text "End-of-wave-5 lock: none" was wrong for the W5 count; corrected.
- effectiveFromUtc PROVISIONAL 2026-12-27T22:55Z (15:55 AZ): good if merged by 15:50 AZ; later merge → reset to merge + ~5 min.
- Next: owner "merge #1089".

## 2026-12-28 — Engine 1 Learner (scheduled daily run)
- Graded Dec 28 (flat/down, −9; 7441–7498). Only 7470–7510 visited: overnight held on the 7470 bottom edge from above (−16.4, −19.1), RTH capped at 7470 from below (−19.4), then broke in 18:20Z (−10.4). Midline 7490 touched only by the open-bar wick. Day avg 16.3; running 11.0 over 58 visits.
- New auto lesson A7 (7470–7510: bottom edge = fight line from both sides; rule-3 count met; one day, counter-case Dec 24) — pending owner review. No trades; no Analyst runs; zones file unchanged.
- Merge held: Engine 26 showed price in 7470–7510 (GO) at run time (no merges while price is at a zone). Merge when it shows WAIT.
- Still for the owner: review A1–A7; gap parking (rule 7, 4th session); 7390–7428 rule-3 count (mixed); lesson 7 vs file (7186–7226).

## 2026-12-29 12:10 AZ — Engine 1: Analyst put on a schedule (trial, suggest only)
- Owner: "The analysis is supposed to look at it every 30- hour when price is near a zone"; "lets start every 30 min for a couple days". Found: no Analyst scheduled task ever existed; zones file unchanged since the owner's Dec 15 edit.
- Two scheduled tasks (:09 and :39 AZ, ES futures hours) run the Analyst in SUGGEST-ONLY mode until Dec 31 15:00 AZ, then turn themselves off. Quick exit when price is not within 20 pts of a zone. They text the owner when price reaches a zone or a new suggestion appears; nothing is written to the repo.
- The version that edits the zones file itself (rule 13) was blocked by auto mode; it waits on the owner's approval.
- Waits on owner: review auto lessons A1–A7; merge #1096 when Engine 26 shows WAIT; after the trial, choose keep / edit mode / stop.

## 2026-12-29 — Engine 1 Learner (scheduled daily run)
- Graded Dec 29 (down, −26; 7438–7488). Only 7470–7510 visited, from above: held on the 7470 bottom edge 23:00Z–15:10Z (errs −10.5, −15.4, −11.2), midline 7490 never reached (high 7488), then broke down; a retest from below stopped 7468–7469. Day avg 12.4; running 11.1 over 61 visits.
- A7 (7470 edge = fight line both sides) got its 2nd day; A5 +1 (low 7438, 10 above 7428). No new auto lesson. No trades; zones file unchanged; Analyst trial suggestions are texts only, not graded.
- Folded in the unmerged Dec 28 note + A7 (#1096, closed as superseded). Merged with Engine 26 at WAIT (location AWAY).
- Still for the owner: review A1–A7 (A7 now 2 days — rule-3 nudge for 7470–7510 is his call); gap parking (rule 7, 5th session); 7390–7428 rule-3 count (mixed); lesson 7 vs file (7186–7226).

## 2026-12-30 — Engine 1 Learner (scheduled daily run)
- Graded Dec 30 (down −69; 7359–7472). 7470–7510 capped from below at its 7470 edge twice (−20); 7390–7428 held on its midline for 80 min (−2.1) then fought on its bottom edge (−16.8, −16.5); 7335.25–7373.25 held its upper half from above (+13.2). Day avg 14.7; running 11.4 over 67 visits.
- PAPER SHORT planned at 7354.25 filled market 7365.5, stopped 7384.25: −$281.25 (zone held from above). Notes for Coach / Engine 8 in the log.
- A7 now 3 days, A6 +1; no new auto lesson. PR left OPEN, not merged: Engine 26 showed price in the 7390–7428 buffer (alarm true) at run time — next run folds it in, or the owner merges at WAIT.
- Still for the owner: A1–A7 review (A7 3 days — 7470–7510 nudge is his call); gap parking (rule 7, 6th session); 7390–7428 bottom-edge count (mixed); lesson 7 vs file.

## 2026-12-31 — Engine 1 Learner (scheduled daily run)
- Graded Dec 31 (down −71; 7272–7393.5). 7335.25–7373.25 from above: upper half then midline overnight (+10.7, +3.4), RTH open poked 2–4 under the bottom edge (−12.6), broke 15:30Z. 7268–7308 from above held on its midline (+5.7, −0.4), low 7272; 7300 capped from below. Day avg 6.6 (best since Dec 24); running 11.1 over 72 visits.
- PAPER SHORT planned 7288 filled market 7281, stopped 7319: −$570 (zone held from above; 2nd day running). Notes for Coach / Engine 8 in the log.
- No new auto lesson (A5 +1, A6 +1 mixed). Folded in the unmerged Dec 30 note (#1121, closed as superseded). Merged with Engine 26 at AWAY (alarm false, after the close).
- Still for the owner: A1–A7 review (A7 3 days — 7470–7510 nudge is his call); gap parking (rule 7, 7th session); Analyst trial ended today — keep / edit mode / stop; lesson 7 vs file.

## 2026-12-31 — Engine 19 (ES Master line): readings from finished candles only (v4, PR open, NOT MERGED)
- Order: project doc `STRATEGY2_TO_ENGINE19_ES_MASTER_FIX_ORDER_2026-12-30`, Job 1; owner sent it Dec 31 12:52 AZ. Rule sheet: project doc `ENGINE19_ES_MASTER_LINE_RULE_SHEET`.
- Cause: the bar feed returns the 10m candle still forming; the history gave it a reading, saved it and never corrected it. Now a candle gets its reading only once it has closed (time taken before the bars are fetched), each refresh rebuilds the last hour, and the version is `esMasterHistory.v4` (v3 files are ignored). Meter formula, colours, 20 EMA, Engine 11: unchanged.
- Checked on live candles Dec 31 12:54 AZ: 18,748 readings since Jun 23; only 3 differ from live v3, all since 12:00 (max 1.91 points).
- Found: the saved file goes to `$REPLAY_DATA_DIR/es-master`; the persistent disk is `/var/data/replay`, and the other stores add `/replay` themselves, so the file most likely sits off the disk and is rebuilt after each restart. Not moved here.
- Next: independent review; tell the Engine 3 Manager before the merge (#1115 reads this route); owner "merge #N". After live: check version v4, partial false, no future reading. Later, separate: old 50/60 `band` text.

## 2026-12-30 15:10 AZ — Engine 3 Manager: Strategy 1 rewritten from Brian's own rules (v9.0, PR #1115, not merged)
- Brian 14:05–14:21: five rules (in the zone · 10m close on the right side of the midline · right side of the 10m 10 EMA · with Submicro · stop 40 points from the entry), only while the 30-minute ES Master line is yellow. 14:10: "Rewrite the entire script". The page is `docs/engines/ENGINE3.md`; the old one is an archive (`ENGINE3_OLD_RULES_BEFORE_2026-12-30.md`). Section 6 of the page lists what was removed.
- Touches Engine 8 (stop from the fill, also with the size switch off), Engine 26B (planned stop), Engine 20 (tester on 5m steps), the Trader View card, the watching bot. Engine 6's code is unchanged; it reads `activeMoveMaxAgeMin` from Engine 3's config, so that number stays there.
- Deleted: the never-used draft bot teaching (`ai/next`), which taught the old rules.
- Backtest Oct 20 – Dec 30, before costs: 9 trades, 5 won, 4 lost, +421 pts, +$2,105. Without the line exit: +810.5 pts, +$4,052.50. Without the kept stay-outs: the same 9 trades. Too few to judge. Weak points: before Dec 18 the wave is the hindsight MINUTE, not live Submicro; Dec 18–30 is from the bot's notes; no FOMC/CPI blackout. The line was yellow about 28% of the time.
- Brian 14:54: Engine 23 = Strategy 1, Engine 24 = Strategy 2.
- Not built: Strategy 2 (Engine 24). Nothing trades on red or green until it is.
- 16:46 correction from Brian: the colour alone never closes a trade. Strategy 1 closes only when Strategy 2 takes a trade the other way; same direction = Strategy 2 stays out. The colour exit is removed from Engine 9 (v1 and v2 are back to main), Engine 20 and the pages. The close itself belongs to Strategy 2's build. So the backtest number for this PR is the "without the line exit" one.
- 17:23 AZ, rule 6 added (v9.1): 5 of 8 indexes in stock hours (Engine 21's 30m card), 3 of 5 at night (ES NQ YM RTY EMD). New entries only. `logic/strategy1/indexAlignment.js`; tester `engine20/indexHistory.js`. Backtest: 5 trades, 2 won, 1 lost, 2 even, +280.75 pts, +$1,403.75, against 9 trades and +$4,052.50 without it. It blocked Nov 3 (+$521), Nov 25 (+$1,817) and Dec 9 (-$600); Oct 20 (+$910) had no night history. No 100-point rule for longs (Brian 17:19).
- 17:59 AZ (v9.2): after a closed trade price only has to come within 10 points of the midline (`afterCloseMidlinePts`), not hit it. Brian, on the Dec 30 low (7359 against 7354.25): "it needs to come within 10 points of midline". Since Oct 20, 138 of 373 zone visits turned back out by 20 points without touching the midline. Backtest without the index rule: the same 9 trades. Open for Brian: a trade that itself closes within 10 points of the midline has nothing to wait for.
- Dec 31 07:15 AZ (v9.3): the index rule is written down only and blocks nothing (`indexRuleBlocks: false`). Brian: "index rule do not block trades yet". Each GO keeps whether the indexes agreed.
- Correction: the live system did take paper trades after Dec 18 (Dec 21 21:20 short +$385, Dec 30 12:25 short -$281, above the midline on a red line). Only the backtest had none.
- Dec 31 07:51 AZ (v9.4): the end-of-wave stay-out now covers Submicro wave C as well as wave 5 (1.0 box touched or complete = no new trade with it). Brian "yes please".
- Dec 31 17:45 AZ: main merged in after #1127 (ES Master v4) went live. Later readings checked: a GO at :00 or :30 can start up to about 8 minutes late; backtest with the line 10 minutes late = the same 9 trades.
- Waits on Brian: independent review yes/no, then his merge word (price outside zones, no open trade). Old Engine 3 code (v5–v7) is a separate clean-up.
