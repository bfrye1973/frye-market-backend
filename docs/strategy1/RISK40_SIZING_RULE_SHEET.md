# Strategy 1 — 40-point sizing rule (rule sheet)

**Owner decision:** Dec 9 2026 (project doc `STRATEGY1_STOP_AND_SIZE_RULES_2026-12-09.md`, thread #446). **Built:** Dec 19 2026 (Engine 8 lead, #629). **Switch:** `STRATEGY1_RISK40_SIZING_ENABLED=1` (default OFF = today's behaviour, unchanged).

## The rule
- **Risk** = planned entry to stop, in points, per contract (Engine 26B geometry, the same numbers Engine 7 already checks).
- **Risk ≤ 40.00 pts** → 3 contracts (P1, P2, P3), as today.
- **Risk > 40.00 pts** → **1 contract**, target **P1 only** (zone edge). The trade closes at P1 or at the stop.
- **No valid stop / stop distance** → **0 contracts, no trade.** Never 3 by default.
- Same stop for every contract (0.25% beyond the far edge, unchanged). Halfway-to-P1 breakeven still applies.
- The rule only ever **lowers** a size to 1. It never raises a size.
- **Known gap:** risk is measured from the **planned** entry (Engine 26B), not the real fill. A market fill that slips can make real risk a little over 40 with 3 contracts (plan 39.75, fill 1 pt worse → 40.75). A better limit fill errs the other way.
- Trader View still lists P2/P3 on a 1-contract trade (display only; the plan carries them with 0 contracts, status `NOT_TRADED_RISK_OVER_40`).

## Who does what
| Engine | Job |
|---|---|
| Engine 7 | Computes risk; sends `finalContracts` 3 or 1 (`risk40` block, reason `ENGINE7_RISK_OVER_40_SINGLE_CONTRACT`). |
| Engine 9 | For a 1-contract size: one block (BLOCK_1 → T1, `CLOSE_REMAINDER`), `totalContracts: 1`; T2/T3 kept for reference with 0 contracts. A 1-contract size whose identity doesn't match → no plan. |
| Engine 8 | Refuses any trade whose size ≠ the plan's contracts (`REJECTED_SIZE_PLAN_MISMATCH`, switch on). The trade manager manages a 1-contract, 1-block trade (P1 and stop). The Ironbeam copy never takes more contracts than PAPER (1 → 1 MES at P1). |
| Engine 10 | Journals a 1-contract trade as a normal single-allocation trade. |

## Not built yet
The **adds** (P2/P3 by limit order once risk comes back to ≤ 40 pts while the GO is valid and before P1). That work belongs to Engine 8's limit-order lifecycle and needs ChatGPT's audit first (#629). Until then, a > 40-pt trade stays at 1 contract.

## Tests
`tests/strategy1Risk40Sizing.test.js` (E7 + E9: 40.00 → 3, 40.25 → 1, 90 → 1, missing stop → 0, identity mismatch → no plan, switch OFF unchanged), `tests/strategy1Risk40Executor.test.js` (size ≠ plan refused), `tests/strategy1Risk40Lifecycle.test.js` (1-contract trade exits at P1 / at the stop; 1-block plan on 3 contracts refused), `tests/engine8IronbeamMirror.test.js` (1 PAPER contract → 1 MES).
