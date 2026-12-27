# Engine 28 — State

Updated: 2026-12-19 (Engine 8 lead, #983: Strategy 1 40-point sizing rule behind `STRATEGY1_RISK40_SIZING_ENABLED`, OFF).
Updated: 2026-12-11 (Engine 3 Lead, owner request: briefing on the new Engine 3, `docs/engine28/ENGINE3_NEXT.md`).
Updated: 2026-12-09 (Engine 28 developer, Gear Coach recorder, flag OFF).
Updated: 2026-12-08 (Engine 28 developer, GO limit backup PR A, flag OFF).
Updated: 2026-12-08 (Engine 28 developer, What-If BUFFER_HALFSTOP, shadow).
Updated: 2026-12-07 (Engine 28 developer, What-If Log, shadow). Previously 2026-12-06 (Engine 8 manager, owner: taken text shows his 2 MES). Previously 2026-12-05 (Engine 8 manager, profit-lock MOVE STOP alerts). Previously 2026-12-05 (Engine 8 manager, #626 halfway-to-P1 breakeven). Previously 2026-12-02 (Engine 28 developer, #503 Engine 26 near-zone V1). Previously 2026-12-01 (Verifier, #493 Daily Trade Review). Previously 2026-11-29 (Atlas, Engine 28 Manager). Reviewer: Sentinel. Team merged (#436). Every Engine 28 PR updates this file (CI enforces it).
Updated: 2026-12-07 (Engine 28 developer, Learning tab: every bot + backtests index). Previously 2026-12-06 (Engine 8 manager, owner: taken text shows his 2 MES). Previously 2026-12-05 (Engine 8 manager, profit-lock MOVE STOP alerts). Previously 2026-12-05 (Engine 8 manager, #626 halfway-to-P1 breakeven). Previously 2026-12-02 (Engine 28 developer, #503 Engine 26 near-zone V1). Previously 2026-12-01 (Verifier, #493 Daily Trade Review). Previously 2026-11-29 (Atlas, Engine 28 Manager). Reviewer: Sentinel. Team merged (#436). Every Engine 28 PR updates this file (CI enforces it).

## Now
- **Dec 19 (owner):** 40-point sizing rule built (#983, switch `STRATEGY1_RISK40_SIZING_ENABLED`, default OFF): risk ≤ 40 pts → 3 contracts; > 40 → 1 contract, P1 only; no valid stop → no trade. Owner turns it on for Sunday paper. Adds (P2/P3 by limit) not built yet (#629).
- **Dec 11 06:42 AZ (owner):** the **new Engine 3 trades** (`ENGINE3_NEXT_LIVE_ENABLED=yes`, with Engine 4's `ENGINE4_V8_ENGINE26_VISIT_ENABLED=yes`). Read `docs/engine28/ENGINE3_NEXT.md`. To do for Engine 28 (owner decides): the Pipeline Doctor still reads the old v5 Engine 3 / old Engine 4; the GO-limit backup works only with v7 (off).
- **Dec 10 (owner):** the ES replay archive (run-all step 3C) no longer gates Engine 8's auto-paper step 4. Cause: disk 100% full; archive write failures blocked new PAPER entries.
- **Dec 9 16:42 (owner):** both Dec 9 stop changes (#716 midline at halfway, #717 BE-until-halfway-P2 + 30%) are REVERTED to keep the learning system consistent. Live again: halfway to P1 -> breakeven; after P1 -> 50% lock right away.
- **Dec 6 (owner):** Watchdog "TRADE TAKEN" text now shows the owner's own trade: 2 MES, risk for 2, P1 (contract 1) and P2 (contract 2); no P3 (same price as P2). `WATCHDOG_OWNER_CONTRACTS` can change the count.
- **Dec 5 (owner):** phone "MOVE STOP to X" alert each time the 50% profit lock tightens the stop by >= 2 pts after P1 (owner copies PAPER by hand at Schwab; Schwab's API cannot place futures orders). Completes the stop alerts with the halfway breakeven alert (#628) and Watchdog's taken/exit alerts.
- **Dec 5 (owner):** halfway-to-P1 breakeven (#626: durable per-trade record, applies only to bars after the arming bar, one priority-1 MOVE STOP alert, off switch `ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1`). Owner mirrors PAPER by hand with 2 MES from Sunday Dec 6 (#623). Watchdog MOVE STOP alerts for the profit lock still to be assigned.
- Team set up: Manager, Developer and Reviewer agents (`.claude/agents/`), records, labels, assignment template, STATE check.
- Live since Nov 28: 0.25% stop (#428), not-executed journal (#429/#430), 80% C1 target + 50% profit lock (#431), Journal PAPER tab tracking (frontend #242–#244).
- First live PAPER test of the new rules: next Engine 6 approval after Sunday's open. Engine 8 fix (#426) still unproven until an approval shows `AUTO_PAPER_EXECUTION_COMPLETED`.

## ES Master line colour (owner Dec 26)
- Green at 60 (was 62): backend #1087 (history band label) + Frye-Dashboard #380 (chart line). Display only; gear shifter, dashboard gauge and Engine 3 AI inputs unchanged. Waiting on owner merge.

## Strategy 1 update (owner-locked Dec 26, not coded)
- ES Master line entries + profit-lock trail (C). Rule sheet `docs/strategy1/STRATEGY1_UPDATE_ES_MASTER_AND_TRAIL.md`. Waiting on 3 owner answers, then Engine 20 backtest.

## Assignment queue
| # | Developer | Assignment | Status | Issue / PR |
|---|---|---|---|---|
| 0 | **Coach** | **Main mission:** learn from every trade (wins, losses, missed, avoided) and make Strategy 1 more efficient | Not started; can start on saved Replay data | #438 |
| 1 | **Verifier** | Finish and release #412 automatic PAPER verification | Built; waiting on reviews of #419/#422 and owner merge OK | #412, #417, #419, #420, #422, #423 |
| 1a | **Verifier** | Daily Trade Review page, phase 1: `GET /api/v1/daily-trade-review?date=` (display only) + dashboard page after Journal | Merged (#495 / FE #262). Follow-up: zone judgment by owner §8 near-zone tolerance (price test), PRs open | #493 |
| 1b | **Watchdog** | Phone alerts: trade taken, each exit (price, reason, points, $), trade not taken (which engine, why), pipeline problems; end-of-day taken/missed report | Part 1 (taken + exit alerts) merged via PR #440, Sentinel PASS; switched on Nov 29. Part 2 (not-taken, pipeline, end-of-day, ES session hours) waits on #412 | #439, #440 |
| 2 | **Reversal** | Engine 25/29 reversal-exit engine (research first; check trades 1–2 for false exits) | Not started | #432 |
| 3 | **Doctor** | Pipeline Doctor: add Engines 22 and 27 | Not started | #433 |
| 4 | **Compass** | Engine 26A direction label disagrees with trade direction (trades 1 and 3) | Not started | #434 |
| 5 | **Backtester** | Backtest 0.25% stop, 80% C1 and 50% lock across all saved Strategy 1 approvals | Not started | #435 |
| 6 | **Engine 28 developer** | Engine 26: nearest zone in approach direction + owner §8 15% near-zone band, flag `ENGINE26_NEAR_ZONE_V1` (default OFF) | Built, PR open; waiting on Sentinel review, then owner replay review and flag decision | #503 |
| 7 | **Engine 28 developer** | What-If Log (owner Dec 7 12:00 AZ): every Strategy 1 PAPER trade also scored under SIZE300_ADD40, SIZE300_ONLY (V1b), EDGE20_HALFSTOP, ZW15_STOP. SHADOW — not traded. `GET /api/v1/engine28/what-if`; flag `ENGINE28_WHAT_IF_LOG_ENABLED` default OFF (owner flips) | Built, PR open; waiting on Sentinel + owner merge, then owner sets the flag | branch `engine28-what-if-log-20261207` |
| 8 | **Engine 28 developer** | Learning tab shows every learning/research bot (26 cards in 5 area groups) + Backtester index `docs/engine28/backtests/README.md` (#594, #648, #649, #651, #656, #659). Cards without a real output file say why (`none`), nothing invented. What-If card switches to the endpoint after #660 | Built, PRs open (backend + frontend); waiting on Sentinel + owner preview/merge | branch `engine28-learning-tab-all-bots-20261207` |
| 10 | **Engine 28 developer** | GO limit backup (owner Dec 8 17:18 AZ): Engine 6 reads Engine 3's stable GO (#696): INSIDE = market path unchanged, BEYOND_FAVORABLE = `RETEST_LIMIT_ALLOW` at `go.limitPrice`, BEYOND_AGAINST = no entry, GO end = cancel; Engine 8 keeps one WORKING limit (fills on a completed 1m bar through it, at the limit). Flag `ENGINE6_GO_LIMIT_BACKUP_ENABLED` default OFF | Built, PR open; waiting on Sentinel, Engine 8 teammate + Engine 3 Lead look, owner merge and flag | #704, branch `engine28-go-limit-backup-20261208`, `docs/engine28/backtests/GO_LIMIT_REPLAY_2026-12-08.md` |
| 11 | **Engine 28 developer** | What-If variant `BUFFER_HALFSTOP` (owner Dec 8 17:18 AZ): entries in the approach buffer (outside the zone, approach side, within 20% of its width, min 2 pts) scored with the stop halfway between the far edge and the midline (LONG: bottom..midline, SHORT mirror); other entries keep the live stop. SHADOW — not traded. Not `EDGE20_HALFSTOP` (that one stays as it was) | Built, PR open; waiting on Sentinel + owner merge (What-If flag already ON since Dec 8). **Re-test at 20-30 buffer entries** (`totals.*.BUFFER_HALFSTOP.bufferEntries`) and send the owner the result | #705, branch `engine28-what-if-buffer-halfstop-20261208` |
| 12 | **Gear Coach** (Engine 28 developer) | Gear Coach recorder (owner Dec 9): ES Master score, gear, the five lights (score / state / cap reasons), minutes since each light's last state change and the last gear shift, and the Engine 25 cockpit readings at every Strategy 1 PAPER entry and exit. Past trades since Nov 25 rebuilt from completed bars (REBUILT / APPROX). `GET /api/v1/engine28/gear-coach`; Learning card. Record only. Flag `ENGINE28_GEAR_COACH_ENABLED` default OFF (owner flips) | Built, PR open; waiting on Sentinel + owner merge, then the owner sets the flag | branch `engine28-gear-coach-recorder-20261209` |

## Gear Coach recorder (owner Dec 9; flag `ENGINE28_GEAR_COACH_ENABLED`, default OFF; RECORD ONLY)
- Code: `services/core/logic/engine28GearCoach/` (pure core, run, store, child job) + `routes/engine28GearCoach.js`. The ES Master formula moved unchanged into `services/core/logic/futuresMeter/esMarketMeterCore.js`, shared by `/api/v1/futures/market-meter` and the rebuild; the route's output is byte-identical (golden hashes in `esMarketMeterCore.test.js`).
- Schedule: every minute the server only stats the journal file; on a change (or every 15 min) it runs the job as a low-priority child. Nothing runs inside the trading cycle; no order, journal or trading authority.
- Per event (ENTRY_FILLED, BLOCK_1/2/3, STOP, OWNER_ADJUSTMENT, other exits): master, gear (`gearFromMasterScore`), lights 10m/30m/1H/4H/EOD with score, state, cap reasons; minutes since each light's last state change and since the last gear shift (completed bars; look-back 2d/3d/5d/15d/60d per light, 5d for the gear); cockpit = what the Engine 25 X-ray page shows: market health (full-dashboard headline), breadth adv % and buy volume % (`/live/hourly` sector cards, fresh <= 90 min), distribution (participation distributionPressure.rawPressure, 4h).
- LIVE when the job runs within 3 min of the event (meter as served, may include the forming bar). Older events are rebuilt from completed bars as of the event time (route bars + disk 10m archive): REBUILT, or APPROX when a light lacks bars the live route would have had. Fewer than 260 bars because the contract's data starts there (EOD on ESZ6 has ~200) is not APPROX: the live route had the same.
- Past Engine 25: distribution from `/var/data/replay/engine25-distribution-v2-history.json` (4h rows at or before the event); market health from the Replay snapshot engine25Context (APPROX: not the headline composite); breadth / buy volume UNAVAILABLE (no stored history).
- Store: `/var/data/replay/engine28/gear-coach/gear-coach-log.json` (override `ENGINE28_GEAR_COACH_DIR`); records frozen once written. Summary: win rate and $ by gear at entry x side, average gear change entry -> exit, trades opened against the gear (LONG in R, SHORT in Bull 1-4/TURBO). The 4 known bad fills (What-If #659 list) are left out of the summary.
- Local dry run Dec 9 (production GETs only, nothing written there): 7 trades, 24 events, all REBUILT, contract ESZ6. Rebuilds made after the ES roll would read the new contract: turn the flag on before the roll so the backfill uses ESZ6.

## Engine 3 rebuild (coordinated, owned by the Claude Engine 3 Lead)
- Passover: `docs/engines/ENGINE3.md`. Team: Claude Engine 3 Lead, Zone Lab, Builder, Sentinel; ChatGPT Engine 3 audits.
- **Zone Lab A1** (#458): live Engine 3 v5 baseline scorecard on Nov 17–30 Replay; scorer in `scripts/research/engine3ZoneLab/` (draft PR, research only).
- Gatekeeper #444 / PR #445 (zone timing gate, switch off) **parked** until the Engine 3 design is agreed; its state, config and replay harness are reused.
- **Builder B1** (#465, draft PR): shadow Engine 3 on top of #389 (rebased). Publishes `reaction.engine3Shadow` (zone episode, 15% approach-side tolerance, entryEligible expires on departure, direction diagnostic). Read-only; kill switch `ENGINE3_SHADOW_ENABLED=NO`. Waiting on Sentinel review + owner merge OK.
- **Builder v7 rebuild** (#511, draft PR #513, SHADOW): Engine 3 v7 per `docs/engines/ENGINE3_REBUILD_SPEC.md` in `services/core/logic/engine3/v7/` (six parts + settings + orchestrator). Publishes `reaction.engine3V7`; kill switch `ENGINE3_V7_SHADOW_ENABLED=NO`; nothing consumes it; B1 keeps running. Every spec §7 row is a synthetic test. Waiting on Sentinel (exact SHA), ChatGPT Engine 3 audit, Zone Lab replay, owner decisions (spec §9). No merge/deploy by Builder.

## Engine 26 near-zone V1 (#503, flag `ENGINE26_NEAR_ZONE_V1`, default OFF)
- Code: `services/core/logic/engine26/engine26NearZoneV1.js` (pure rules) + gated hooks in `buildEngine26LocationCandidate.js`. Flag off: output byte-identical (golden hashes on synthetic scenarios vs main 74be8a23).
- Band = 0.15 x zone width, read from `ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth` (value unchanged). Approach side only: LONG when price is above the zone within the band and the last completed 10m close outside zone+bands was above; SHORT mirror. Far side and unknown approach: no band.
- Band contact on another zone drops any continuity child (directional, promoted-contact NEUTRAL observation, or memory-recovered), which is broader than today's inside-contact supersession (owner question), except when an open Strategy 1 trade belongs to that child. It selects the band zone and sets the handoff direction to the approach, unless a preserved child at that zone already has a direction, local evidence agrees, or an open Strategy 1 PAPER trade is on that zone (Sentinel fix). Status `INSIDE_LOCATION`, `active`, plus `nearZone`, `bandPoints`, `distanceToEdgePoints` (candidate and handoff) and a `nearZoneV1` diagnostic block.
- Price not at a zone and no preserved child: nearest zone in the confirmed swing direction (two completed-bar reads agree); unconfirmed keeps the previous zone. A preserved trip child is not replaced while price travels (owner question).
- Completed 10m bars only (no forming bar; close time <= snapshot). Stops/targets/invalidation still use the real zone lines.
- Replay (Nov 19-Dec 2, 4,223 cycles, offline): Dec 1 lower zone 7325.25-7378.50 selected from 20:36, `nearZone` LONG 23:36-00:57 (cycle prices 7382-7386); Nov 30 04:00, Nov 25 08:01, Nov 24 07:52 not at zone; Nov 25 11:31 winner unchanged. 31 near-zone visits, zone differs on 194 cycles, 2 of 39 Engine 6 approval cycles change (status/direction only). Details in the PR.
- Hysteresis tie-break matches the previous zone by today's canonical id or the previous candidate's own (old-basis, post-rollover) zoneId.
- Sentinel #505 @cd3fda5c: PASS WITH FIXES; fixes 1, 2, 4 pushed. Finding 3 (Daily Trade Review) is a separate PR.
- Owner turns the flag on only after Sentinel PASS and his replay review.

## What-If Log (owner Dec 7, SHADOW — not traded)
- Code: `services/core/logic/engine28WhatIf/` (pure core, run, store, child job) + `routes/engine28WhatIf.js`. Logic reused from Backtester #594/#656/#659 (copied, not imported).
- Every ~5 min and within ~1 min of a journal change (trade close), for each Strategy 1 PAPER journal trade since Nov 25 (open or closed): LIVE read from the journal; variants simulated on completed 1m bars starting at/after the fill, stop first in a shared bar, stops move only from the next bar, halfway-to-P1 breakeven and 50% lock after P1 kept in every variant (owner question below). C1 -> P1, C2/C3 -> P2 (journal openingPlan).
- Entry zone: openingPlan if it carries one (it does not today), else the owner zones file zone whose 0.25% stop equals the trade's stop (read-only); frozen in the log once found. Not found -> EDGE20/ZW15 UNAVAILABLE. Bar gap that is not the market close -> UNKNOWN.
- **Dec 8 (owner): variant `BUFFER_HALFSTOP`** (#697 S1): approach-buffer entries only, stop halfway far edge to midline; other entries = live stop. Totals carry `bufferEntries`. Records already final: earlier variants stay frozen; only BUFFER_HALFSTOP is computed (alone) and may update until it settles (`pendingVariants`); no bars = kept as is. Zone match: EDGE20/ZW15 keep the original 15% matching; only BUFFER_HALFSTOP may use the 20% buffer (min 2) when that finds no zone (`zonesBufferHalfstop`, frozen). Flag `ENGINE28_WHAT_IF_LOG_ENABLED` turned ON by Atlas Dec 8 (owner OK). Next: re-test at 20-30 buffer entries, send the owner the result.
- Store: `/var/data/replay/engine28/what-if/what-if-log.json` (override `ENGINE28_WHAT_IF_DIR`). Totals per variant (net $, win rate, largest loss, skipped, scaled in, reduced size) for all trades and since Dec 7; known bad fills (#659 list) flagged and left out.
- Flag `ENGINE28_WHAT_IF_LOG_ENABLED` default OFF; the owner sets it on Render after merge. Endpoint is read-only and answers NOT_RUN_YET until the first run.
- Sentinel fixes (Dec 7): bar-gap check only from entry to each variant's simulated exit; one contract per trade (entry contract by fill price; roll while open -> UNAVAILABLE_CONTRACT_ROLL); variants still open are reported apart from net $ / win rate; 1m bars cached on the disk between runs (`bars-1m-cache.json`), each run reads only the newest bars (15-min probe), a full read only on an empty or gapped cache (max every 30 min).

## GO limit backup (owner Dec 8 17:18 AZ; flag `ENGINE6_GO_LIMIT_BACKUP_ENABLED`, default OFF)
- Code: `services/core/logic/engine28GoLimit/` (Engine 6 read, Engine 8 working order, store, bridge step, fill route handler). Hooks, each behind the flag: snapshot builder (publishes `confluence.context.reaction.engine6GoLimit`; reports the open Strategy 1 trade to v7 as `openTradeDirection` so the GO time limit stops once filled), `selectEngine6PaperPermission`, Engine 8 adapter wrap, auto-entry bridge (runs first; skips the market path while a limit is WORKING), `POST /api/trading/paper/execute-retest-limit-fill`, gateway source, executor limit fill.
- Engine 6: `RETEST_LIMIT_ALLOW` only when the limit (nearest tick inside the entry area) is inside the zone or its 20% approach buffer and on the trade side of the midline, Engine 4 v8 is not opposite, pullback volume is not RISING (#648 70% rule; UNKNOWN allowed), no open trade or working order, one per visit; the other live-gate blockers (health, Engine 26 candidate/zone, target path) still stop it. While working: cancel on GO end (`go.endReason`), GO replaced, Engine 4 opposite, volume RISING.
- Engine 8: one WORKING order per GO key (`GO-<startMs>-<side>`), adapter order frozen at placement; fill = limit on the first completed 1m bar opened after the placement minute that trades through; cancel on Engine 6 cancel, kill switch, another trade, GO time-limit backstop. No `ENTRY_FILLED` before the fill; then the normal lifecycle; journal `entry.orderType: LIMIT`, `entry.marketEntry.entryType: RETEST_LIMIT`. Ironbeam mirrors only the booked PAPER fill (never a working order; fill < 2 min old). Watchdog: working / filled / cancelled (with `PAPER_TRADE_ALERTS_ENABLED`).
- Store: `<ENGINE8_PAPER_DATA_DIR>/go-limit/working-orders.json` (override `ENGINE6_GO_LIMIT_DIR`). Unreadable store: no new limits, market path not blocked.
- Replay Dec 4-8 (Engine 4 as recorded; #703 not merged): 4 limits, 3 filled, 1 cancelled, 0 false fills, +$330 (3 MES). Tiny sample.
- Sentinel #704 fixes: the working-order cycle is step 4B of run-all-engines (`jobs/runGoLimitBackup.js`), after the market path; the bridge only reads the store (no network). Store: exclusive lock per run + version compare-and-swap (a stale run can never overwrite FILLED). A DUPLICATE answer on booking is confirmed from the journal (FILLED) or marked FILL_UNKNOWN, never FILL_REJECTED. No expiry + stale v7 = cancel STALE_GO. Ironbeam never copies a limit fill booked more than 2 min after its fill bar (never chase; skipped with a reason). A WORKING order that this cycle's Engine 6 record already cancels does not block an approved MARKET entry in the same cycle.

## Owner exit tool (PR #482)
- `services/core/scripts/ownerPaperExit.js` (Render Shell): labeled OWNER_ADJUSTMENT exit for an open Strategy 1 PAPER trade through Engine 8's existing lifecycle route; price must have traded; lock-stop preview/guard. Watchdog labels it "owner adjustment".
- First use: P1 of the Nov 30 20:01 LONG (3 MES @ 7352) at 7421, observed Dec 1 08:56 AZ.
- Lifecycle job bar window raised 720 → 4000: it had stopped managing overnight trades after 12 h (INSUFFICIENT_1M_BAR_COVERAGE since Dec 1 15:03Z).

## PAPER $ fix (PR pending)
- Journal valued Strategy 1 PAPER trades at $1/pt (Engine 8 tickets carry no dollarsPerPoint) and the frontend open-P&L at ES $50/pt. Fix: Strategy 1 PAPER futures = MES $5/pt in the journal (new trades + one-time repair script `scripts/repairStrategy1PaperDollars.js`, writes a dated backup; run `--execute` right after a cycle, not near a stop/target). Points unchanged. Follow-up: carry Engine 7 sizing (dollarsPerPoint, frozenOpeningRiskDollars) onto the Engine 8 ticket.

## Daily Trade Review (#493, Verifier, phase 1)
- Backend `services/core/logic/dailyTradeReview/` + `routes/dailyTradeReview.js`: trades taken (journal), tracked not-executed, Replay episodes from the Pipeline Doctor, approvals, Engine 3 flips (within 30 min), zone at approval, summary.
- Approval = contiguous cycles where Engine 6 allowed the same direction (independent of timeline episodes). Fill match is exact (Engine 8 tradeId, then Engine 9 planId = journal planId) only when Engine 8 passed; a 5 min before / 15 min after time window is the fallback. Zone (owner §8, locked Nov 30): price test at each approval cycle against that cycle's Engine 26 zone (`entryZoneLow/High`): IN_ZONE inside the lines; NEAR_ZONE within 15% of the zone width on the approach side (LONG above the top, SHORT below the bottom), counts as in zone; OUT_OF_ZONE beyond that or beyond the far edge; MIXED / UNKNOWN. Engine 26A status is shown for information only.
- Overnight trades: result counts in the closing session; the opening day shows "carried (open at close)" with no win/loss/$. Exits listed per day.
- Reads only the needed snapshot fields (byte scanner), each snapshot file once (parsed cycles cached in memory), one Replay walk at a time; the journal part is rebuilt per request (repairs show at once).
- Session = prior 16:00 CT close to 16:00 CT close (15:00 AZ winter). Times shown = Replay file time (AZ).
- Dec 1 (local run on live read-only data): 1 trade (Nov 30 20:01 LONG 3 MES @ 7352, P1 7421, P2/P3 7414.50 owner adjustment, +194 pts / +$970, fill matched by plan id); 4 approvals, 3 refused by Engine 8 (open trade): 03:46 LONG (near zone, 4.25 above top), 08:16 SHORT (in zone), 08:46 LONG (out of zone, 27.75 above top; band 7.99 on zone 7325.25–7378.50); the filled 20:01 LONG approval cycle priced 7382.25 = near zone (fill 7352 inside); 16 Engine 3 flips. Engine 3 was LONG at 08:07 and 08:10, so the flip is 08:10 LONG -> 08:16 SHORT -> 08:31 LONG.
- Owner question: should same-direction refusals (adds while a trade is open) count as "missed"? (Out-of-zone rule answered: owner §8 near-zone tolerance.)
- Phase 2: Coach lessons, Watchdog end-of-day alert.

## Waiting on the owner
- PR #423: save Nov 24–27 evidence before ~Dec 7 (Replay snapshots expire after 14 days).
- PRs #421 (master plan docs) and #424 (Engine 8 passover + CLAUDE.md roles): merge OK.
- Pipeline Doctor gating: should a doctor failure stop step 4?
- Read-only Render access for complete-day proof (new secret).

## Known gaps
- Pipeline Doctor does not cover Engines 22 / 27.
- Lifecycle job looks back ~3 days of 1-minute bars (OHLC route window); older open trades fail safe.
- Many existing test suites fail on `main` (stale fixtures); developers compare before/after failure sets.
- 2026-12-03: Owner decisions Dec 1 recorded in OWNER_DECISIONS.md (#496, owner OK to merge).
- 2026-12-07: Owner decision: wide-gap P1 threshold 90 -> 80 pts (PR #658).
- 2026-12-09: Gear Coach recorder built (flag OFF), PR open. See the Gear Coach section.

## Dec 27 2026 — Strategy 1 ES Master update (Atlas)
- Owner locked: ES Master trade anywhere (inside or outside a zone), overrides Engines 3/4, tighter stop; colour buffer (green back to yellow <58, red back to yellow >=52); 4-part chop guard. Rule sheet: docs/strategy1/STRATEGY1_UPDATE_ES_MASTER_AND_TRAIL.md (PR #1088). Open: tight stop option, override vs Engine 3 locks, flip rule.
