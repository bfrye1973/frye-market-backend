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
| 2026-12-01 | **No stand-down in a trade (for now, testing).** Engines 3, 4 and 6 keep evaluating while a Strategy 1 trade is open so their calls can be scored; Engine 8's one-trade guard is the only block on a second entry. Trader View "STAND DOWN — in trade" stays display only. | #446, #444 |
| 2026-12-01 | Engine 4 (independent, relVol ≥ 1.0 held 2 cycles) goes to the Engine 3 team (Builder, shadow); Engine 6 gate update (15% band, paths A/B/C, keep Nov 25 winner) to Gatekeeper; Zone Lab scores Engines 3/4/6 daily from the Daily Trade Review. | #446, #444, #493 |
| 2026-12-05 | **Halfway-to-P1 breakeven:** before P1, once price has gone at least halfway from entry to P1, the stop on all open contracts moves to breakeven (from the next 1m bar; never loosens; recorded durably; one phone "MOVE STOP" alert). After P1 the breakeven + 50% profit lock is unchanged. Off switch `ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1`. Case: Dec 4 02:02 LONG 7344.75, P1 7411, high 7395.75, stopped at 7306.75 on Dec 5 (−38 × 3). | PR #626 |
| 2026-12-05 | Owner mirrors every Strategy 1 PAPER trade by hand at Schwab with **2 MES** from Sunday Dec 6 (C1 at P1, C2 at P2, same rules). Keep **one Strategy 1 trade at a time**; merge #593 (MARKET entry at the real price) after Sentinel; Sunday starts on the 0.25% stop. | #623 |
| 2026-12-07 | **Wide-gap P1 threshold lowered from 90 to 80 pts** (midline to midline). Above 80, contract 1 takes profit at 80% of entry→target-zone edge. Owner: "I am all about protecting profits right now with higher win rate." Backtester #656 showed slightly less net ($6,425 vs $6,753 on 32 trades); owner chose win rate. Applies to new trades; an open trade keeps its frozen plan. | PR (this) |
| 2026-12-07 | **What-If Log (12:00 AZ):** keep trading fixed 3 MES with the live stops/targets; log on every Strategy 1 PAPER trade what other rules would have done (SIZE300_ADD40, SIZE300_ONLY / V1b, EDGE20_HALFSTOP, ZW15_STOP), labelled SHADOW — not traded, so the owner can decide with real trades. Flag `ENGINE28_WHAT_IF_LOG_ENABLED` default OFF; the owner switches it on. Nothing changes trading. | PR #660 |
| 2026-12-08 | **What-If variant `BUFFER_HALFSTOP` (17:18 AZ, via the Engine 3 Lead):** score approach-buffer entries (outside the zone, within 20% of its width, approach side) with the stop halfway between the far edge and the midline; other entries keep the live stop. Shadow only; re-test at 20-30 buffer entries. Same approval: GO limit backup (Engine 6 RETEST_LIMIT + Engine 8 working limit) behind `ENGINE6_GO_LIMIT_BACKUP_ENABLED`, default OFF. | #705, #704 |
| 2026-12-09 / 12-19 | **40-point sizing rule (Strategy 1):** risk (**real entry** — market fill, or the limit price — to the one stop Engine 3 v8 shows; owner Dec 19 14:15) ≤ 40 pts → 3 contracts; > 40 → 1 contract, P1 only; no valid stop → no trade. Decided Dec 9 (#446), built Dec 19 for Sunday paper behind `STRATEGY1_RISK40_SIZING_ENABLED` (default OFF; owner switches it on). Adds (P2/P3 by limit) not built yet (#629). Replaces the fixed-3-MES line above once the switch is on. | PR #983 |

## 2026-12-09 16:42 — Dec 9 stop changes reverted (owner)
- Owner: changing the stop rules mid-stream would break the learning system. #716 (halfway -> entry zone midline) and #717 (after P1: BE until halfway P1->P2, then 30%) are reverted. Original rules are live again: halfway to P1 -> breakeven; after P1 -> stop locks 50% of the best profit right away, only tightening, never worse than breakeven.

## 2026-12-21 — Strategy 1 stop is 11 points past the far edge of the entry zone (owner)
- Replaces the 0.25% stop of 2026-11-28 above. Recorded in `docs/engines/ENGINE3.md` §00 and `ENGINE9.md` R3; added here Dec 30 so this list agrees.

## 2026-12-30 — New Engine 28 Manager (owner)
- 11:58 AZ, to Atlas: "i want you to be the manager and create a new Engine 28 manager to run the operation." Atlas is the overall manager; the new Engine 28 Manager reports to Atlas.
- 12:23 AZ: "give your self a name". The new manager's name is **Foreman**. Replaces "Atlas (Manager)" of 2026-11-29.

## 2026-12-30 — Strategy 1 locked (owner, 10:38 AZ)
- "i want you to lock this strategy 1 down and save it." Project doc `claude/STRATEGY1_RULE_SHEET_LOCKED_2026-12-30.md`. No rule in it changes without his word. The mixed Strategy 1 + ES Master sheets of Dec 26 and Dec 27 are not part of it.

## 2026-12-30 — ES Master colours: green over 61, red under 48 (owner, 11:04 AZ)
- "move green to 61 and red to 48", for the chart line. At 11:35 AZ he moved Strategy 2's green to 61 to match. Replaces 63 / 45 of Dec 27. The LIVE chart changes only when he merges Frye-Dashboard #400. The gear and the history route label are not decided.
