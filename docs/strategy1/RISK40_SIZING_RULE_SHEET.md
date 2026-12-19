# Strategy 1 — 40-point sizing rule (rule sheet)

**Owner decision:** Dec 9 2026 (project doc `STRATEGY1_STOP_AND_SIZE_RULES_2026-12-09.md`, thread #446). **Owner clarifications:** Dec 19 2026 14:15 AZ (PR #983 review). **Built:** Dec 19 2026 (Engine 8 lead, #629 / #983). **Switch:** `STRATEGY1_RISK40_SIZING_ENABLED=1` (default OFF = today's behaviour, unchanged).

## The rule
- **Risk** = the **real entry** to the stop, in points, per contract:
  - MARKET order: the real market fill (last closed 1m bar close, Engine 8's PAPER fill rule).
  - LIMIT / retest-limit order: the limit price.
  - Never the zone midline.
- **One stop number:** the Strategy 1 stop Engine 3 v8 shows (`go.stopShown`, 0.25% beyond the far edge). Engine 26B's stop must equal it, or there is **no trade**. If v8 shows no stop (no active GO, or the other side), there is also no trade.
- **Risk ≤ 40.00 pts** → 3 contracts (P1, P2, P3), as today.
- **Risk > 40.00 pts** → **1 contract**, target **P1 only** (zone edge). The trade closes at P1 or at the stop.
- **No valid stop** (missing, or on the wrong side of the real entry) → **no fill.** Never 3 by default.
- Same stop for every contract. Halfway-to-P1 breakeven still applies.
- The rule only ever **lowers** the size to 1. It never raises it.

## Who does what
| Engine | Job |
|---|---|
| Engine 7 | Switch on: checks the one stop number (26B stop = v8 `stopShown`). If they differ or one is missing → 0 contracts. Otherwise sizes as before (3). |
| Engine 9 | `toStrategy1SingleContractP1Plan()` builds the P1-only plan: BLOCK_1 → T1, `CLOSE_REMAINDER`, 1 contract. T2/T3 are kept with 0 contracts and status `NOT_TRADED_RISK_OVER_40`. |
| Engine 8 | At the fill, when the real entry is known: risk > 40.00 → 1 contract, with Engine 9's P1-only plan on the ticket, the order, the journal and the Ironbeam copy. Logs `ENGINE8_RISK40_AT_ENTRY`. Before the fill it refuses a size that doesn't match the plan. The trade manager manages a 1-contract, 1-block trade. The Ironbeam copy never takes more contracts than PAPER holds. |
| Engine 10 | Journals the 1-contract trade. Its risk basis is set to 1 contract (frozen risk = per-contract risk), so R stays right. There is no per-block contract allocation (that applies to 3-contract trades only). |

## Not built yet
The **adds**: P2/P3 by limit order once risk is back to ≤ 40 pts, while the GO is valid and before P1. The owner works on this with Engine 8 on Sunday Dec 20 (#629).

## Known limits
- A ticket without Engine 9's plan and with risk > 40 is refused (`RISK40_SINGLE_CONTRACT_NEEDS_ENGINE9_PLAN`).
- A stop on the wrong side of the fill is refused and not recorded, so the next cycle may retry. The GO and age checks upstream still apply.
- **Owner check before switching on:** this rule needs Engine 3 v8 publishing an active GO with the same stop as Engine 26B. Look at `strategies["intraday_scalp@10m"].engine7SizingPreview.risk40.stopsAgree` during a GO with the switch off. It must be `true`, otherwise every trade would be refused.
- Trader View still lists P2/P3 on a 1-contract trade. This is display only: the plan carries them with 0 contracts.

## Tests
- `tests/strategy1Risk40RealEntry.test.js` covers Engine 8 at the real fill:
  - 40.00 from the market → 3.
  - 40.25 → 1, with a P1-only plan in the order and the journal.
  - A limit order is measured from the limit price.
  - A stop on the wrong side → no fill.
  - Switch OFF → unchanged.
- `tests/strategy1Risk40Sizing.test.js` covers Engine 7's one stop number and Engine 9's P1-only plan:
  - Stops agree → 3.
  - Stops differ, missing, inactive or on the other side → 0.
  - Missing stop → 0.
  - Switch OFF → unchanged.
- `tests/strategy1Risk40Executor.test.js` (a size that doesn't match the plan is refused).
- `tests/strategy1Risk40Lifecycle.test.js` (a 1-contract trade exits at P1, and at the stop).
- `tests/engine8IronbeamMirror.test.js` (1 PAPER contract → 1 MES).
