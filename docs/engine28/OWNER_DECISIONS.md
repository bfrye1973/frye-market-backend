# Engine 28 — Owner decisions

Dated record of decisions by the owner (Brian). Never delete an entry; if a decision changes, add a new dated entry that says what it replaces.

| Date (AZ) | Decision | Where it lives |
|---|---|---|
| 2026-11-27 | Engine 28 game plan approved: three missions (operational, trading intelligence, engineering continuity). | `docs/engine28/MASTER_PLAN.md` (PR #421) |
| 2026-11-27 | Claude is lead programmer for #412 automatic PAPER verification; the ChatGPT Engine 8 Manager reviews independently. | #412, PRs #417/#419/#420/#422/#423 |
| 2026-11-27 | Released the Engine 8 acceptance-lock fix (PR #402 code via #426) and set continuous PAPER execution on. | #426 |
| 2026-11-27 | A new Claude Engine 8 teammate owns Engine 8 trading files and issue #425; Claude Engine 28 focuses on Engine 28. | CLAUDE.md roles (PR #424) |
| 2026-11-27 | **Engine 8 must never stop an Engine 6-approved trade.** Only the kill switch, the PAPER-only guard and a true same-trade-ID duplicate guard may stop an order, each with a logged reason and an alert. | Issue #425 owner directive |
| 2026-11-27 | There is only one Engine 27 (stages A–E). | `docs/engines/ENGINE28.md` pipeline order |
| 2026-11-28 | Strategy 1 protective stop = **0.25% beyond the entry negotiated zone edge**, rounded outward to the tick. Applied ahead of the multi-trade backtest. | PR #428 |
| 2026-11-28 | Strategy 1 holds overnight to targets. | Missed-trade replay, trade 2 |
| 2026-11-28 | Engines do not block trades: an approved trade that did not execute is an **engine error**; no "Blocked" label. | PRs #429/#430 |
| 2026-11-28 | The three Nov 25–27 trades that Engine 8 failed to execute are tracked in the Journal and **count in the PAPER win/loss**. They are shown on the PAPER tab and in the executions list, labeled "Engine 8 error"; the account's fill records stay as-is. | Frontend PRs #242/#243/#244 |
| 2026-11-28 | **Contract 1 at 80% on wide gaps:** when entry-zone midline to target-zone midline is > 90 points, C1 exits at 80% of the distance to the target zone edge. | PR #431 |
| 2026-11-28 | **50% profit lock on C2/C3** after C1 fills, never worse than breakeven; a backstop until the Engine 25/29 reversal-exit engine is proven. | PR #431 |
| 2026-11-28 | Trade 3 (Nov 27 04:46 SHORT) closed under the new rules: C1 7227.25, C2/C3 7269. | Not-executed journal |
| 2026-11-28 | Strategy 1 stays on the December contract (MESZ26/ESZ6) until the owner rolls his chart; the MESH27 position is a separate long-term hold. | — |
| 2026-11-28 | **Claude is the Engine 28 Manager**; developers are created per assignment; ChatGPT managers become reviewers. | `docs/engines/ENGINE28.md`, `.claude/agents/` |
| 2026-11-29 | Agents are named by job: Atlas (Manager), Sentinel (reviewer), Verifier, Reversal, Doctor, Compass, Backtester. | `docs/engines/ENGINE28.md` Names |
| 2026-11-29 | **Learning from every trade to make Strategy 1 more efficient is the most important part of Engine 28.** New developer **Coach** owns it (#438); operational verification is its foundation. | `docs/engines/ENGINE28.md` missions |
| 2026-11-29 | Confirmed: **50% profit lock on ALL trades** once P1 hits its target (stop moves to breakeven, then locks 50% of the best profit and only moves in the trade's favor). The 80% P1 rule applies only to wide gaps (> 90 pts midline to midline). Backtester (#435) compares 40/50/60% and all-trades vs wide-only, split narrow vs wide. | PR #431 (live) |
| 2026-11-29 | New developer **Watchdog** (#439): instant phone alert when an approved trade is not taken, naming the engine and reason, plus an end-of-day report of trades taken and missed. Uses the existing Pushover alerts; no new cost. | `docs/engines/ENGINE28.md` |
| 2026-11-29 | Watchdog also alerts the phone **when a trade is taken and on every exit** (price, reason, points, MES $). | #439 |
| 2026-11-30 | Strategy 1 zone timing rules (§7) locked: reset when price leaves the zone, wake-up on re-entry, midline LONG/SHORT rules, holds of 2 cycles, Engine 4 relative volume ≥ 1.0. | Project doc §7; #444 |
| 2026-11-30 | **Engine 3 gets its own Claude team** (Lead, Zone Lab, Builder; Sentinel review; ChatGPT Engine 3 audits). Keep the v5 intelligence, fix how it is combined and timed, build in shadow mode, promote only with the owner's OK. | `docs/engines/ENGINE3.md` |
| 2026-12-01 | **Owner-adjusted exits count as real PAPER trades.** A trade closed (fully or partly) with the owner exit tool counts in the PAPER win/loss and Coach learns from it like any other trade; it is not set aside for audit. The exit is labeled `OWNER_ADJUSTMENT` so Coach learns the right lesson (e.g. "target zone was missing"), not that its own rules picked the price. The price must have actually traded. | PR #482 |
| 2026-12-01 | Trader View shows an open Strategy 1 trade as **TRADE TAKEN** (time, contracts, value, stop, targets); Engines 3/4/6 show STAND DOWN until every Strategy 1 position is closed (display). | PRs #478 / FE #254 |
| 2026-12-02 | **Engine 26 = location alarm only** (replaces the "one active zone" design; #505 near-zone V1 to be retired once proven). Check all owner zones every cycle; report nearest zone above and below; price inside a zone, or within the §8 15% band on the side price is on (live price or a completed 10m bar's wick; never the forming bar), fires AT_ZONE / NEAR_ZONE and wakes Engines 3 and 4. Engine 26 never decides direction (Engine 3 does, incl. no-chasing) and holds no favourite zone; only an open Strategy 1 trade keeps its entry zone until it closes. Stops/targets use real zone lines after Engine 3 picks a direction (target = next zone in that direction; near-zone stop = midline + buffer once #435 sets it). Engine 22 is not read by Engine 26. Behind flag `ENGINE26_LOCATION_ALARM_V2`, default OFF; Sentinel reviews, the owner turns it on. | #506, PR #507 |
