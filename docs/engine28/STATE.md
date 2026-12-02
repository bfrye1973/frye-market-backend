# Engine 28 — State

Updated: 2026-12-02 (Engine 28 developer, #506 Engine 26 location alarm V2). Previously 2026-12-02 (Engine 28 developer, #503 Engine 26 near-zone V1). Previously 2026-12-01 (Verifier, #493 Daily Trade Review). Previously 2026-11-29 (Atlas, Engine 28 Manager). Reviewer: Sentinel. Team merged (#436). Every Engine 28 PR updates this file (CI enforces it).

## Now
- Team set up: Manager, Developer and Reviewer agents (`.claude/agents/`), records, labels, assignment template, STATE check.
- Live since Nov 28: 0.25% stop (#428), not-executed journal (#429/#430), 80% C1 target + 50% profit lock (#431), Journal PAPER tab tracking (frontend #242–#244).
- First live PAPER test of the new rules: next Engine 6 approval after Sunday's open. Engine 8 fix (#426) still unproven until an approval shows `AUTO_PAPER_EXECUTION_COMPLETED`.

## Assignment queue
| # | Developer | Assignment | Status | Issue / PR |
|---|---|---|---|---|
| 0 | **Coach** | **Main mission:** learn from every trade (wins, losses, missed, avoided) and make Strategy 1 more efficient | Not started; can start on saved Replay data | #438 |
| 1 | **Verifier** | Finish and release #412 automatic PAPER verification | Built; waiting on reviews of #419/#422 and owner merge OK | #412, #417, #419, #420, #422, #423 |
| 1a | **Verifier** | Daily Trade Review page, phase 1: `GET /api/v1/daily-trade-review?date=` (display only) + dashboard page after Journal | Built, PRs #495 / FE #262; Sentinel PASS WITH FIXES, fixes pushed; waiting on Sentinel re-check + owner preview OK | #493 |
| 1b | **Watchdog** | Phone alerts: trade taken, each exit (price, reason, points, $), trade not taken (which engine, why), pipeline problems; end-of-day taken/missed report | Part 1 (taken + exit alerts) merged via PR #440, Sentinel PASS; switched on Nov 29. Part 2 (not-taken, pipeline, end-of-day, ES session hours) waits on #412 | #439, #440 |
| 2 | **Reversal** | Engine 25/29 reversal-exit engine (research first; check trades 1–2 for false exits) | Not started | #432 |
| 3 | **Doctor** | Pipeline Doctor: add Engines 22 and 27 | Not started | #433 |
| 4 | **Compass** | Engine 26A direction label disagrees with trade direction (trades 1 and 3) | Not started | #434 |
| 5 | **Backtester** | Backtest 0.25% stop, 80% C1 and 50% lock across all saved Strategy 1 approvals | Not started | #435 |
| 6 | **Engine 28 developer** | Engine 26: nearest zone in approach direction + owner §8 15% near-zone band, flag `ENGINE26_NEAR_ZONE_V1` (default OFF) | Merged flag OFF (PR #505); to be retired once #506 is proven | #503 |
| 7 | **Engine 28 developer** | Engine 26 rebuild: location alarm only (all zones, 15% band + wicks, no direction), flag `ENGINE26_LOCATION_ALARM_V2` (default OFF, supersedes V1) | Built, PR open; waiting on Sentinel review, then owner replay review and flag decision | #506 |

## Engine 3 rebuild (coordinated, owned by the Claude Engine 3 Lead)
- Passover: `docs/engines/ENGINE3.md`. Team: Claude Engine 3 Lead, Zone Lab, Builder, Sentinel; ChatGPT Engine 3 audits.
- **Zone Lab A1** (#458): live Engine 3 v5 baseline scorecard on Nov 17–30 Replay; scorer in `scripts/research/engine3ZoneLab/` (draft PR, research only).
- Gatekeeper #444 / PR #445 (zone timing gate, switch off) **parked** until the Engine 3 design is agreed; its state, config and replay harness are reused.
- **Builder B1** (#465, draft PR): shadow Engine 3 on top of #389 (rebased). Publishes `reaction.engine3Shadow` (zone episode, 15% approach-side tolerance, entryEligible expires on departure, direction diagnostic). Read-only; kill switch `ENGINE3_SHADOW_ENABLED=NO`. Waiting on Sentinel review + owner merge OK.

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

## Engine 26 location alarm V2 (#506, flag `ENGINE26_LOCATION_ALARM_V2`, default OFF)
- Owner design Dec 2: Engine 26 = location alarm only. Code: `services/core/logic/engine26/engine26LocationAlarmV2.js` (pure rules) + gated hooks in `buildEngine26LocationCandidate.js`. Flag off: byte-identical (golden hashes vs main 22a3a4c6, flags off and V1-only). Flag on supersedes `ENGINE26_NEAR_ZONE_V1`.
- Every cycle, all approved owner zones: `locationAlarm` on the candidate (zone list, `atZone`, `alarms`, `nearestAbove`/`nearestBelow`, `openTradeZone`, `direction: null`); a summary on the reaction handoff.
- AT_ZONE = price inside, or the last completed 10m bar's range touched the zone. NEAR_ZONE = within 15% of width on the side price is on (live price or last completed bar wick). 15% from `ENGINE3_SHADOW_CONFIG.zone.approachTolerancePctOfWidth`. Forming bar never used; an unflagged last bar counts once its 10 minutes have ended.
- Candidate zone: open Strategy 1 PAPER trade's zone (kept until it closes), else the alarm zone, else the nearest zone (inactive). Active (Engine 3/4 awake) only on alarm or open-trade zone; status `INSIDE_LOCATION` on alarm.
- Strategy 1 child (flag on): `directionBias` NEUTRAL, `directionState` OBSERVING_ZONE_REACTION (active) / NEUTRAL, no continuity child, no Engine 26 memory read or write, no Engine 22 input. General parent unchanged. Target left to 26B after Engine 6 (real zone lines, §3).
- Engine 3 needs no direction from Engine 26 (v5 canonical direction from completed 5m price action; v6 shadow from its own fixture; Engine 6 accepts NEUTRAL Engine 26 once Engine 3 is qualified). No Engine 3 code changed.
- Replay Nov 19-Dec 2 08:18 (4,281 cycles, offline): 43 alarm visits (31 with an Engine 3 direction) vs 52 Engine 3-authorized visits today; 31 of 39 Engine 6 approval cycles fall inside an alarm, 8 do not (incl. Nov 30 04:00). Dec 1: alarm on the lower zone at 20:36, 20:43-21:10, 22:52-23:09 and 23:36-01:10. Details in the PR.
- Sentinel #507 @86c476b7: PASS WITH FIXES. Fixes pushed: one candidateId per alarm visit (Engine 8 refuses any id it has ever ordered; the open-trade zone keeps the trade's own id); wick rule switch `ENGINE26_LOCATION_ALARM_WICK_REQUIRES_CLOSE_IN_BAND` (default false = owner design; true = wick-only touch needs the bar to close in zone/band; owner to decide); no LONG/SHORT token in V2 reason codes; tick-rounded midlines; open-trade zone missing from inventory keeps the trade's stored bounds; >1 open trade: most recently opened trade's zone kept, all listed; owner decision recorded in OWNER_DECISIONS.md.
- Engine 3 v5 does NOT reset on a new candidate id by itself (identity change is only a reason code; full reset needs Engine 26's FULL_TARGET_COMPLETION handoff). A prior direction can carry into a new visit while completed 5m still supports it. Proposal for #446 (Engine 3 Lead), not implemented.
- Rollback: Engine 26 memory is frozen while V2 is on; turning it off resumes from the old records (review them first).
- Owner questions in the PR (band after a break-through, wick rule, approvals that would no longer get an alarm, several open trades).

## Owner exit tool (PR #482)
- `services/core/scripts/ownerPaperExit.js` (Render Shell): labeled OWNER_ADJUSTMENT exit for an open Strategy 1 PAPER trade through Engine 8's existing lifecycle route; price must have traded; lock-stop preview/guard. Watchdog labels it "owner adjustment".
- First use: P1 of the Nov 30 20:01 LONG (3 MES @ 7352) at 7421, observed Dec 1 08:56 AZ.
- Lifecycle job bar window raised 720 → 4000: it had stopped managing overnight trades after 12 h (INSUFFICIENT_1M_BAR_COVERAGE since Dec 1 15:03Z).

## PAPER $ fix (PR pending)
- Journal valued Strategy 1 PAPER trades at $1/pt (Engine 8 tickets carry no dollarsPerPoint) and the frontend open-P&L at ES $50/pt. Fix: Strategy 1 PAPER futures = MES $5/pt in the journal (new trades + one-time repair script `scripts/repairStrategy1PaperDollars.js`, writes a dated backup; run `--execute` right after a cycle, not near a stop/target). Points unchanged. Follow-up: carry Engine 7 sizing (dollarsPerPoint, frozenOpeningRiskDollars) onto the Engine 8 ticket.

## Daily Trade Review (#493, Verifier, phase 1)
- Backend `services/core/logic/dailyTradeReview/` + `routes/dailyTradeReview.js`: trades taken (journal), tracked not-executed, Replay episodes from the Pipeline Doctor, approvals, Engine 3 flips (within 30 min), zone at approval, summary.
- Approval = contiguous cycles where Engine 6 allowed the same direction (independent of timeline episodes). Fill match is exact (Engine 8 tradeId, then Engine 9 planId = journal planId) only when Engine 8 passed; a 5 min before / 15 min after time window is the fallback. Zone at the approval cycles: IN_ZONE / OUT_OF_ZONE / MIXED / UNKNOWN (missing Engine 26A status).
- Overnight trades: result counts in the closing session; the opening day shows "carried (open at close)" with no win/loss/$. Exits listed per day.
- Reads only the needed snapshot fields (byte scanner), each snapshot file once (parsed cycles cached in memory), one Replay walk at a time; the journal part is rebuilt per request (repairs show at once).
- Session = prior 16:00 CT close to 16:00 CT close (15:00 AZ winter). Times shown = Replay file time (AZ).
- Dec 1 (local run on live read-only data): 1 trade (Nov 30 20:01 LONG 3 MES @ 7352, P1 7421, P2/P3 7414.50 owner adjustment, +194 pts / +$970, fill matched by plan id); 4 approvals, 3 refused by Engine 8 (open trade): 03:46 LONG, 08:16 SHORT (in zone), 08:46 LONG; 16 Engine 3 flips. Engine 3 was LONG at 08:07 and 08:10, so the flip is 08:10 LONG -> 08:16 SHORT -> 08:31 LONG.
- Owner questions: out-of-zone = Engine 26A not INSIDE_LOCATION (OK?); should same-direction refusals (adds while a trade is open) count as "missed"?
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
