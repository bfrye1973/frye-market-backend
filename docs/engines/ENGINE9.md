# Engine 9 — Official trade-management plan and trade management

Owner: Brian · Engine 9 Manager: **Claude Engine 9 (from Dec 19 2026)** · Co-builder and independent reviewer: ChatGPT Engine 9 · Date: 2026-12-19.
Status: **rule sheet DRAFT, waiting for owner approval.** Rebuild (v2) planned; no v2 code yet. Live code is v1 (see "Code today").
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
| R3 | **Stop** = 0.25% beyond the far edge of the entry zone, rounded outward to the tick. Under `STRATEGY1_RISK40_SIZING_ENABLED`, it is the stop Engine 3 v8 shows, else the plan's own stop. | Nov 28; Dec 19 14:36 |
| R4 | **Halfway breakeven.** Before P1: once price has gone at least half the way from entry to P1, the stop on all open contracts moves to the entry price. Off switch: `ENGINE9_HALFWAY_BREAKEVEN_DISABLED=1`. | Dec 5 |
| R5 | **50% profit lock.** After C1 exits at P1: the stop on the open contracts = entry + 50% of the best open profit since entry (mirrored for shorts), rounded toward entry to the tick. Never worse than breakeven. | Nov 28–29; 30% test reverted Dec 9 |
| R6 | **The stop only tightens.** Nothing (a new bar, a restart, missing data) may ever move it back. | Nov 28, Dec 5 |
| R7 | **Next bar only.** A closed 1-minute bar's high or low moves the stop starting from the *next* bar, never the same bar. | Dec 5 |
| R8 | **Gap fills.** If a 1m bar *opens* through the stop, the exit fills at that open. A target touched inside a bar fills at the target price. | existing |
| R9 | **40-pt rule** (switch OFF until Brian turns it on). Risk from the real entry to the stop > 40 pts → 1 contract, P1 only. ≤ 40 → 3 contracts. No valid stop → no trade. | Dec 9, Dec 19 |
| R10 | **MOVE STOP phone alerts.** One alert when breakeven arms. After P1, one alert each time the lock tightens by ≥ 2 pts. | Dec 5 |
| R11 | **One Strategy 1 trade at a time.** An open trade keeps the plan it opened with, even if the rules change later. | Dec 5, Dec 7 |
| R12 | **Not built:** P2/P3 add-limit orders (#629). Engine 9 does not plan adds. | — |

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
- **Exits that are already recorded count first.** An exit already in the Engine 10 journal (including the owner's own manual exits) counts before any new bar is read. A C1 exit at P1, whoever booked it, arms the profit lock.

## PENDING owner decisions (both managers recommend the first option)
| # | Question | Recommended |
|---|---|---|
| D1 | One 1m bar touches both the stop and a target and its open does not show which came first. | Treat it as **stop first** (worst case). Record it as *assumed*, not a confirmed fill, with the bar attached. A real broker fill overrides it. Management never stops. |
| D2 | 1m bars are missing for part of an open trade. | Record the gap as **unknown** (no fill is invented for it). Send an alert, then keep enforcing the stored stop on the bars that do exist. Never claim the stop was enforced during the gap. |
| D3 | The 40-pt rule turns a 3-contract plan into 1 contract. | Keep the same `planId` (trade lineage). Add `planFingerprint` + `planVersion`, so the two allocations are never confused. |
| D4 | Kill switch `ENGINE8_KILL_SWITCH=1`. Today it also stops management of open trades. | The kill switch blocks **new** entries. Protective exits for open PAPER trades keep running. |
| D5 | Switching from v1 to v2 management. | Only while **no** Strategy 1 PAPER trade is open. |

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

## Change log
- 2026-12-19: file created (draft rule sheet). Claude Engine 9 Manager.
