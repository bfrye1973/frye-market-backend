# Engine 6 — Engine 3 NEXT promotion and rollback matrix (Dec 10, 2026)

Scope: Strategy 1 ES PAPER lane only. No REAL permission, no order routing, no changes to active position stop/target/exit. Owner-approved `docs/engines/ENGINE3.md` §0c; Engine 3 PR #757; Engine 4 independent visit migration PR #764 (merged into main); Engine 6 PR #763 (draft during authoring).

## Authority switches
| E3_NEXT_ENABLED | E3_NEXT_LIVE_ENABLED | E3_V7_LIVE_ENABLED | Engine 6 behavior |
|---|---|---|---|
| OFF | OFF | OFF | Unchanged legacy Engine 6 output (same object) |
| ON | OFF | OFF | NEXT may publish a **shadow** only; legacy E6 unchanged |
| OFF | OFF | ON | Original v7 live gate, original 2-cycle hold |
| ON | OFF | ON | Original v7 live gate, original 2-cycle hold. NEXT shadow has no authority |
| OFF | ON | any | STAND_DOWN (invalid half-on promotion) |
| ON | ON | OFF | STAND_DOWN (v7-shaped Engine6 gate not enabled) |
| ON | ON | ON | NEXT exact-schema record and NEXT gate required; otherwise STAND_DOWN. No old 2-cycle hold; entryOk and independent E4 required |

**Additional dependency:** `ENGINE4_V8_ENGINE26_VISIT_ENABLED=1` must be on before or with NEXT live. Engine 4 must get BOTH visitId and visit start from Engine 26 v3 independently of Engine 3. Until then no same-visit match is accepted. `ENGINE6_COUNT_GATE_ENABLED` and its real E22 publisher must be separately reviewed under owner Rule C1, and must never be bypassed by GO locks. Neither #763 nor this matrix activates that rule.

**ROLLBACK:** Set `ENGINE3_NEXT_LIVE_ENABLED=0`; if the old NEXT record still occupies the v7-shaped input, E6 returns `ENGINE3_NEXT_STALE_AFTER_ROLLBACK` until a fresh v7 evaluation is available. If v7 is also switched OFF, the pre-existing legacy path is restored only according to the explicit operator/owner rollback decision. Do not disable E4 volume, Engine26 visit/identity checks, the PAPER-only operator controls, or any independent safety lock.

## Eligibility vs GO state
NEXT directional GO derives from completed 10m+following 5m midline evidence or the completed-candle EMA10 ride; no additional E6 v7 hold count. NEXT `entryOk=yes` and current Engine26-authorized price inside the zone or approach-side buffer are still mandatory for a NEW entry. A surviving GO outside the zone does not authorize chasing. Owner Dec10 21:14 AZ parked the special ride limit/fallback plan; current approved ride order is MARKET at GO, **only after** E4's independent same-visit volume confirmation and all current E6/8/10 safeguards. No special NEXT GO-limit/retest substitution is approved; `engine28GoLimit` remains v7-specific.

Owner removed the legacy arbitrary 8-point minimum for NEXT zone-to-zone trading. This is a qualification-floor deletion ONLY: Engine26B must still establish a valid zone-to-zone destination and stop; Engine7 sizing, Engine9 frozen geometry, Engine8 risk/idempotency and Engine10 journaling remain mandatory. Older v7 keeps the 8-point rule.

## Test evidence required for promotion
- [x] NEXT vs v7 hold and target-floor isolation; wrong schema fails closed.
- [x] E4 receipt has two distinct completed 5m bars after visit start, bar2 confirmation timestamp, same side and source-valid visit. Missing, future, stale and mismatched data deny.
- [x] Named inherited hard safety denials from Engine6 base retained for NEXT, absent invalidation truth denies; retire only old source-specific v5 reaction signals, not safety.
- [x] Partial switches, rollback stale NEXT record and valid v7 resumption.
- [ ] Independent Sentinel review of #763 exact head and E3/4 integration on #757/#764.
- [ ] Full snapshot synthetic/realistic regression proving no final lock can resurrect an approval denied by C1, independent E4 or risk, plus no new order on stale permission.
- [ ] Engine 3 PR #757 independently accepted, merged and live flags separately authorized.
- [ ] Proof current PAPER execution/Journal, not just isolated unit tests; do not claim a fill without an execution receipt.

PR #763 has no activation, no env change and no automatic order creation.
