# Engine 9 — Official trade-management plan and trade management

Owner: Brian · Engine 9 Manager: **Claude Engine 9 (from Dec 19 2026)** · Co-builder and independent reviewer: ChatGPT Engine 9 · Date: 2026-12-19.
Status: **rule sheet DRAFT, waiting for owner approval.** **v2 is written** (Dec 19, owner "rewrite the entire script now") and is **OFF**: `ENGINE9_MANAGEMENT_MODE` is unset, so v1 runs exactly as before. See "v2 (built) and how it is switched on".
Threads: #986 (audit, rebuild design v2), #629 (Engine 8 / Ironbeam, adds), #983 (40-pt rule).

## What Engine 9 does (one job)
Engine 9 builds one official plan for an approved Strategy 1 trade, then manages that open trade bar by bar. The plan says where the stop is, where each contract takes profit, and how the stop moves. Management turns that plan into exit requests for Engine 8.

**Engine 9 never:**
- decides whether to trade (Engine 6);
- sizes the trade (Engine 7);
- calculates zone prices, targets or the stop (Engine 26B, plus Engine 3 v8's stop under the 40-pt switch);
- places orders (Engine 8);
- writes the journal (Engine 10).

## LOCKED owner rules (do not change without Brian)
Sources: `docs/engine28/OWNER_DECISIONS.md`, `docs/strategy1/RISK40_SIZING_RULE_SHEET.md`.

| # | Rule | Decided |
|---|---|---|
| R1 | **3 contracts, 1 / 1 / 1.** C1 exits at **P1**. C2 and C3 exit at **P2 = P3 = the destination zone's midline**. No runner, no trailing. | Nov 28 – Dec 7 |
| R2 | **P1** = the destination zone's near edge. If the gap from entry-zone midline to target-zone midline is **more than 80 pts**, P1 = 80% of entry → target-zone edge. Engine 26B computes it; Engine 9 only checks it. | Nov 28; 90 → 80 on Dec 7 |
| R3 | **Stop = 40 points from the price we got in at** (Brian Dec 30 2026 14:05: "stop loss at 40 points of price taken"). Set once by Engine 8 from the real fill (`logic/strategy1/strategy1Stop.js`, `stopFromFill`). Engine 9 never computes it. Replaces 11 points past the zone (Dec 21). | Dec 30 14:05 |
| R4 | **Halfway breakeven.** Before P1: once price has gone at least half the way from entry to P1, the stop on all open contracts moves to the entry price. Off switch: `ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1`. | Dec 5 |
| R5 | **50% profit lock.** After C1 exits at P1: the stop on the open contracts = entry + 50% of the best open profit since entry (mirrored for shorts), rounded toward entry to the tick. Never worse than breakeven. | Nov 28–29; 30% test reverted Dec 9 |
| R6 | **The stop only tightens.** Nothing (a new bar, a restart, missing data) may ever move it back. | Nov 28, Dec 5 |
| R7 | **Next bar only.** A closed 1-minute bar's high or low moves the stop starting from the *next* bar, never the same bar. | Dec 5 |
| R8 | **Gap fills (PAPER simulation).** If a 1m bar *opens* through the stop, the exit fills at that open. A target touched inside a bar fills at the target price. If one bar touches both the stop and a target and the open doesn't show which came first, that is **pending D1**. | existing |
| R9 | **40-pt rule** (Engine 7 decides the count at the real fill; #992, switch `STRATEGY1_RISK40_SIZING_ENABLED=1`, ON since Dec 19). Risk from the real entry (market fill, or the limit price) to the stop: **> 40.00 pts → 1 contract, P1 only**; **≤ 40.00 → 3 contracts, even if the plan was for 1** (owner Dec 20 10:30 AZ: "the real fill decides"; `docs/engines/ENGINE7.md` §3). The count is always 3 or 1. A stop missing or on the wrong side of the real entry → no trade. Engine 9 never sizes: it builds the plan for Engine 7's count. | Dec 9, Dec 19, Dec 20 |
| R10 | **MOVE STOP phone alerts.** One alert when breakeven arms. After P1, one alert each time the lock tightens by ≥ 2 pts. | Dec 5 |
| R11 | **One Strategy 1 trade at a time.** An open trade keeps the plan it opened with, even if the rules change later. | Dec 5, Dec 7 |
| R12 | **Not built:** P2/P3 add-limit orders (#629). Engine 9 does not plan adds. | — |
| R13 | **2-contract plan** (owner-approved Dec 19; the plan must exist even though RISK40 only ever gives 3 or 1). If any path ever produces 2: C1 exits at P1, C2 exits at P2 (the destination midline). Same halfway breakeven (R4) and, after P1, the same 50% lock on C2 (R5, R6). Never rejected silently (`docs/engines/ENGINE7.md` §2). | Dec 19 19:37, Dec 20 |
| R14 | **A 3 → 1 plan gets a new plan ID** (owner, Dec 19 19:37). The 1-contract P1-only plan is a different plan from the 3-contract one, so it carries its own `planId`, with a link back to the plan it came from. This decides D3. | Dec 19 19:37 |
| R15 | **The ES Master line turns against an open trade: get out**, all contracts (Brian Dec 30 2026 14:21). Against = long and the 30-minute line turns red, or short and it turns green, judged on a 30-minute candle that finished after the entry. Turning our way, or back to yellow, changes nothing. Line not known = no exit because of it. Booked at the last closed 1-minute close, `LINE_TURNED_EXIT`. Rule: `logic/strategy1/esMasterLine.js`. It is in **both** managers: v1 (`jobs/autoManageCanonicalPaperLifecycle.js`, the one live: the Dec 17, 22 and 30 exits carry its `AUTO_` ids) and v2. **PAPER only:** the Ironbeam copy is not closed by this; it alerts "PAPER closed, Ironbeam still open". | Dec 30 14:21 |

## Management states (one per open trade)

```
OPEN_BEFORE_P1 ──(best profit ≥ ½ of entry→P1)──► BREAKEVEN_ARMED
OPEN_BEFORE_P1 / BREAKEVEN_ARMED ──(C1 exits at P1)──► PROFIT_LOCK_ACTIVE
any state ──(stop touched)──► CLOSED (all open contracts out at the stop)
PROFIT_LOCK_ACTIVE ──(P2 touched)──► CLOSED (C2 + C3 out at P2)
1-contract trade (R9): OPEN_BEFORE_P1 / BREAKEVEN_ARMED ──(P1 touched)──► CLOSED
```

The stop in each state:

| State | Stop |
|---|---|
| `OPEN_BEFORE_P1` | the official stop (R3) |
| `BREAKEVEN_ARMED` | the entry price (R4) |
| `PROFIT_LOCK_ACTIVE` | the tighter of the stored stop and entry + 50% of the best profit (R5, R6) |

- **Which candles decide:** closed 1-minute ES bars of the trade's own contract, in time order, each bar once (R7).
- **A touch is not an exit.** Engine 9 *requests* an exit when a bar touches a level. A block (or the trade) counts as exited only when **Engine 8 has filled it and the Engine 10 journal confirms the remaining quantity**. `CLOSED` means the journal shows 0 remaining.
- **The journal is the truth for what has exited.** That includes the owner's manual exits, at any price and for any part of a block. The profit lock (R5) arms when the journal shows **C1 (BLOCK_1) exited**, whoever booked it and at whatever price; it then locks 50% of the best profit since entry. A partial block exit counts only for the quantity the journal shows.
- **Unclear bars and missing bars:** pending D1 / D2. Until Brian decides, nothing is invented: v1 stops managing that trade (a known bug; see below).

## PENDING owner decisions (both managers recommend the first option)
| # | Question | Recommended |
|---|---|---|
| D1 | One 1m bar touches both the stop and a target and its open does not show which came first. | Treat it as **stop first** (worst case). Record it as *assumed*, not a confirmed fill, with the bar attached. A real broker fill overrides it. Management never stops. |
| D2 | 1m bars are missing for part of an open trade. | Record the gap as **unknown** (no fill is invented for it). Send an alert, then keep enforcing the stored stop on the bars that do exist. Never claim the stop was enforced during the gap. |
| ~~D3~~ | **Decided by Brian Dec 19 19:37 → R14:** the 1-contract plan gets a **new** `planId`. | Proposed: the new plan carries `parentPlanId` = the 3-contract plan's ID. Engine 8's "already ordered" check stays keyed on the approved parent plan, so the same approval can't be ordered twice. To confirm with ChatGPT Engine 9 and Engine 8. |
| D4 | Kill switch `ENGINE8_KILL_SWITCH=1`. Today it also stops management of open trades. | The kill switch blocks **new** entries. Protective exits for open PAPER trades keep running. |
| D5 | Switching from v1 to v2 management. | Only while **no** Strategy 1 PAPER trade is open. |

## After Sunday (owner, Dec 19 19:37) — goes into Plan v2 (Stage 2)
Nothing in Engine 9 changes for Sunday Dec 20. Today Engine 8 applies Engine 9's `toStrategy1SingleContractP1Plan` tool at the fill. Then:
1. **2-contract plan (R13).** Engine 9 builds the plan from Engine 7's approved size: 3 → C1 at P1, C2 + C3 at P2; **2 → C1 at P1, C2 at P2**; 1 → C1 at P1. This also closes finding CG5: today an Engine 7 approval of 2 is refused by Engine 8 (`REJECTED_SIZE_PLAN_MISMATCH`) because the plan is always 3 blocks. **Confirmed by Brian Dec 19 19:42:** the 2-contract plan uses the same halfway breakeven (R4) and, after P1, the same 50% lock (R5) on C2.
2. **New plan ID for 3 → 1 (R14).** The new `planId` links back with `parentPlanId`. The goldens CG3 / P7 that pin "same planId" today are changed on purpose in that PR.
3. **Engine 9 builds the 1-contract plan itself.** **Settled (Engine 7, Dec 19 19:41; PR #992, approved by Engine 8):**
   - **Engine 7 decides the contract count at the real fill** (the 40-pt rule), and Engine 8 asks Engine 7 for it.
   - **Engine 9 builds the plan for whatever count Engine 7 decides:** 3, 2 (R13) or 1.
   - Engine 8 stops reshaping plans; it only places the order and records the fill. Engine 9 never sizes.
   - The goldens CG3–CG5 are updated on purpose when #992 and Plan v2 land.

## v2 (built Dec 19) and how it is switched on
**Files** (`services/core/`):

| File | Lines | Job |
|---|---|---|
| `logic/engine9/v2/rules.js` | 58 | Owner constants (R4, R5, R10, tick) and the pending D1 / D2 policies |
| `logic/engine9/v2/buildPlan.js` | 370 | The plan. The 3-contract plan is a drop-in for v1 (same fields, same planId; proven on 3,000 random inputs). `buildEngine9PlanForContracts(plan, 3/2/1)` gives R13's 2-contract plan and R14's new planId with `parentPlanId`. P1 beyond P2 is rejected. |
| `logic/engine9/v2/advanceManagement.js` | 355 | Management, pure: forward-only bars, stored stop (only tightens), journal truth, stable exit ids, D1 / D2 policies, contract / stale / conflict checks |
| `logic/engine9/v2/stateStore.js` | 104 | Per-trade state: atomic write, backup, lock, compare-and-swap, fails loudly |
| `jobs/engine9ManageTradesV2.js` | 277 | Runner: Engine 8 posts, MOVE STOP alerts (v1's alert helpers), Ironbeam mirror, shadow log |
| `jobs/engine9ManagementStep.js` | 61 | Run-all step 0: picks v1 or v2 by mode |

**Modes** (`ENGINE9_MANAGEMENT_MODE` on `frye-market-backend-1`; Brian only):
- **unset / `LEGACY_ONLY`:** v1, exactly as before (tested).
- **`SHADOW_COMPARE`:** v1 manages as before. v2 runs after it on its own store, posts nothing, sends nothing, and writes `engine9/v2/shadow-compare.jsonl` (v1's exits next to v2's, with `exitsAgree`).
- **`V2_PAPER_ACTIVE`:** v2 manages. Only while flat (D5). Rollback: unset the switch.

**A trade is never left unmanaged (owner Dec 22, after the Dec 22 overnight trade):**
- **Handover.** If v2 cannot manage an open trade (`CONTRACT_MISMATCH`, `BAR_CONFLICT`, `TRADE_UNREADABLE`, `PLAN_UNREADABLE`, `STATE_MISMATCH` or an error), v1 manages that trade **in the same cycle** and keeps it until it closes. v2 saves a handover marker, sends one alert ("OLD Engine 9 took over your trade") and posts nothing for it. v1 runs with `ENGINE9_V1_ONLY_TRADE_IDS` = the handed-over trades.
- **v2 crash.** If v2 crashes or stops on an ERROR, v1 manages every open trade that cycle. The step stays red so it gets fixed.
- **Ironbeam.** On a handover, v1 does the mirror sync that cycle and v2 skips it (one sync per cycle; Strategy 1 holds one trade at a time).
- Not handed over: `SOURCE_STALE` (v1 reads the same route), `STATE_LOCKED` (clears in 2 min), owner policy holds (D1 / D2).

**Bars for the trade's contract (fixed Dec 22).**
- The OHLC route returns a plain array and never names the contract. A request for an explicit contract (`symbol=ESH7`) is served for exactly that contract, or refused (502 / empty).
- So v2 asks for `symbol=<trade contract>`: bars back = right contract; none back = `CONTRACT_MISMATCH`, which means handover.
- Trades with no recorded contract use `symbol=ES`.

**Stale feed (fixed Dec 22).** Stale = more than 5 minutes of **open** market with no new closed bar. The daily break, weekends and holidays never count, so the reopen is not stale.

**Not wired yet (next PRs, after #992):**
- the snapshot still builds the plan with v1;
- Engine 8 still reshapes 3 → 1 with v1's `toStrategy1SingleContractP1Plan`.

The v2 plan builder is ready for both.

**D4 needs Engine 8 too:** v2 keeps managing under the kill switch, but Engine 8's exit route still refuses while `ENGINE8_KILL_SWITCH=1`. v2 then sends a loud "KILL SWITCH is blocking a protective exit" alert every cycle and keeps the exit pending.

**Rollout order** (step 2 was skipped Dec 21 → the Dec 22 failure; it is required now):
1. Merge (OFF).
2. `SHADOW_COMPARE` for ≥ 5 sessions plus every saved day, with `exitsAgree` on every line (or each difference explained: only R1 / R2 / J / the loosening are expected to differ).
3. ChatGPT exact-SHA review.
4. Brian sets `V2_PAPER_ACTIVE` while flat.
5. Delete v1 after the rollback window.

## Code today (v1) and known problems
- **Plan:** `services/core/logic/engine9/v1/buildOfficialManagementPlan.js` (built in `jobs/buildStrategySnapshot.js`). Strategy 1 uses the `PHASE_8A` path. About 640 lines are a legacy path that can't trade.
- **Rules math:**
  - `logic/engine9/profitLock.js` (R4, R5);
  - `logic/engine9/halfwayBreakevenState.js` (durable breakeven record);
  - `logic/engine9/profitLockMoveAlert.js` (R10).
- **Management:** `jobs/autoManageCanonicalPaperLifecycle.js` (Engine 28A step 0, every run-all cycle). It rebuilds the stop from the last ~3 days of bars on every cycle.
- **Proven problems** (audit `claude/ENGINE9_FULL_CODE_AUDIT_2026-12-19.md`, #986): one ambiguous bar, or a trade older than the bar window, stops all management of that trade for good. The kill switch also stops management (J). Other gaps:
  - no contract check on bars;
  - the 1-contract plan keeps the 3-contract `planId`;
  - Engine 9 doesn't re-check the T1/T2 order;
  - behaviour hangs on label strings.

## Rebuild (v2) — how it will be built
Design v2: #986 comment 7876654697. Steps:
1. Rule sheet (this file).
2. Tests first: reproducers + golden outputs.
3. Plan v2 + durable per-trade state + Engine 8's lifecycle store as the outbox.
4. Pure `advance()` + thin runner, in `SHADOW_COMPARE` only.
5. Exact-SHA review across Engines 7, 8 and 10, plus owner decisions D1–D5.
6. Brian sets `ENGINE9_MANAGEMENT_MODE=V2_PAPER_ACTIVE` while flat.
7. Delete v1 after the rollback window.

Every step: one `DESIGN` PR, CI green, ChatGPT Engine 9 review at the exact SHA, Brian's "merge #" outside a zone.

## Locked test matrix (before v2 takes authority)
Stage 1 (#988): golden G1–G8, golden plan P1–P8, reproducers R1/R2/J/P9 (`todo`), truncated-history restart (`todo`). Stage 1b (`engine9ConsumerGoldens.test.js`): the real chain Engine 7 → Engine 9 → Engine 8 adapter → executor → Engine 10 journal → What-If / Trader View / Owner Exit → 28A, for LONG 3, SHORT 3, 40-pt > 40 (1 contract), 40-pt = 40.00 (3 contracts), and an Engine 7 approval of 2. Full-output goldens are in `tests/fixtures/engine9/`; the list of plan consumers is pinned (CG6). Stage 2 must add, LONG and SHORT:
1. **Same bar:**
   - halfway + stop;
   - P1 + stop;
   - P1 + P2;
   - P2 + stop;
   - stop-at-open vs target-at-open;
   - P1 = P2 after rounding.
2. **Thresholds:**
   - wide gap 80.00 vs 80.25;
   - real-fill risk 40.00 vs 40.25;
   - 80% P1 rounding (LONG floor, SHORT ceiling);
   - lock tick rounding;
   - planned entry ≠ real fill.
3. **Journal events:**
   - C1 manual exit at another price;
   - partial C1 / C2;
   - owner full exit;
   - `JOURNAL_PENDING` → completed;
   - a restart between the C2 and C3 exits.
4. **Bar feed:**
   - overnight / session break;
   - longer than the 3-day source window;
   - contract mismatch / roll;
   - stale feed;
   - duplicate conflicting OHLC;
   - out-of-order bars;
   - an incomplete minute.
5. **State:**
   - a corrupt file / backup;
   - two runners at once;
   - Engine 8 filled but the response was lost;
   - reserved vs `JOURNAL_PENDING` vs completed;
   - the peak no longer in the bar window;
   - the cursor only moves after reconcile.
6. **Kill switch (D4):** PAPER protective exits only. This is separate from any REAL broker kill / flatten.

## Change log
- 2026-12-19: file created (draft rule sheet). Claude Engine 9 Manager.
- 2026-12-20: v2 `advanceManagement({ barMs })`: 60000 live (default, unchanged); 300000 lets Engine 20 manage backtest weeks that have only 5m bars (Oct 20 – Nov 29). Closed-bar-only, next-bar and gap rules work in whole bars; a state never switches bar length.
- 2026-12-21: R3 = the shared 11-pt stop from Engine 26B (owner Dec 21; brief STRATEGY1_STOP_11PT_BRIEF_ENGINES_7_8_9_20). Engine 9 had no 0.25% of its own; test added.
- 2026-12-20: R9 corrected to the merged #992 rule and ENGINE7.md §3 (owner Dec 20 10:30: the real fill decides; ≤ 40.00 → 3 even if planned 1; always 3 or 1). Flagged by Atlas and Engine 20 on #986. R13 kept as the fallback plan for a count of 2.
- 2026-12-19 20:30: v2 written (1,225 lines vs v1 3,747) behind `ENGINE9_MANAGEMENT_MODE` (default LEGACY_ONLY = v1 unchanged). Brian: "rewrite the entire script now".
- 2026-12-19 19:42: Brian: the 2-contract plan uses the same halfway breakeven and 50% lock (R13).
- 2026-12-19 19:41: Engine 7: the 40-pt count at the real fill is Engine 7's (PR #992); Engine 9 builds the plan for that count.
- 2026-12-19 19:37: Brian, after-Sunday items → R13 (2-contract plan), R14 (new planId for 3 → 1, decides D3), Engine 9 builds the 1-contract plan itself.
- 2026-12-19: ChatGPT Engine 9 review of #988 @ 7ff2aac (PASS WITH FOCUSED CHANGES):
  - R9 corrected (≤ 40 keeps Engine 7's size; the rule only lowers it);
  - R8 caveat added;
  - "touch ≠ exit", journal truth and manual exits made explicit;
  - test matrix added.
