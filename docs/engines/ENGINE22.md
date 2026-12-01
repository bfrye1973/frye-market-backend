# Engine 22: Elliott Wave authority (seven degrees)

**Purpose:** owner-selected Elliott Wave counts across Primary, Intermediate, Minor, Minute, Subminute, Micro and Submicro. Shown on the Strategies cards. Research only: Engine 22 never creates trade permission (Engine 6 authority unchanged).

**Code:** `services/core/logic/engine22/wave/` (cards fed by `buildCurrentWavelength.js`; owner research builders `buildOwnerWaveRoadmapV1.js`, `buildOwnerNov29LowerDegreeResearchV1.js`; invalidation strip `buildHigherDegreeBearishProtectionV1.js`). Frontend: `Frye-Dashboard/src/pages/rows/RowChart/overlays/Engine22MarketStructureCard.jsx`.

**Owner anchors (single source, A6):** `services/core/data/engine22/owner-anchors.json`, read by `logic/engine22/anchors/readOwnerAnchorsV1.js` (validated; on any error the cards use built-in values, report `anchorSource: FALLBACK_BUILT_IN` and log one warning). Read once per process: an edit takes effect after deploy/restart. `scripts/engine22SheetRowsFromAnchors.js` prints append-only History rows plus `mismatches` and `skipped` (time-conflict anchors); it never calls Google.

**Wave history:** Google Sheet "Engine22 Seven Degree Elliott Wave Master — Nov 2026" (ID `1oLsBV4Hbzg-6jApd2k960XU_CTxmCQwAxFcot4yQKJc`). There are `[Degree] Current` (A:E) and `[Degree] History` (A:F) tabs. History is append-only by discipline (not enforced): add a new row with source and status, and never edit old rows. Edits are manual or made through the connector; no backend writer.

## Team (owner decision 2026-11-30)
Manager: Claude (`.claude/agents/engine22-manager.md`). Developers: **Wave Reader** (pivots, counts, rules, Fib, invalidation) **Scorer/Calibrator** (guideline score, forecast ledger, outcomes, calibration) and **Recorder** (one owner-anchor file, card + Sheet sync every 2 h in session and after the close). **Independent reviewer** checks every PR head. Status and queue: `docs/engine22/STATE.md`. Decisions: `docs/engine22/OWNER_DECISIONS.md`.

The constant reading is **code** (runs every bar, same rules every time). AI agents build, improve and audit it, and later run a scheduled review in session hours. The engine proposes counts; the owner approves labels.

**Probabilities:** a guideline score is not a probability. A count is shown as a percentage only after it is calibrated on logged outcomes (default at least 50 cases per pattern), with the sample size shown. Until then: `NOT CALIBRATED`.

## Locked decisions (owner)
- **2026-11-29: wick extremes for every degree** (no body-only pivots).
- **2026-11-29: Intermediate structural reference 6899** (W1 origin = Primary W4 low, 2026-11-20). Was 6407.
- **2026-11-29: Primary structural reference 4807** (W1 high / W4 overlap line). Was 5182 (old W4 low 2025-04-09).
- **2026-11-29: Minor W1 low = 6899 (wick)**; W1 high 7314.25 (11/23 08:30); W2 low 6982.75 (11/25 07:30).
- **2026-11-29: Micro W1 = 6982.75 → 7340.50**; Submicro W1 = 7005.25 → 7340.50. **W2 DOWN is not complete** at either degree. Cards show W2 retracement support in the Intermediate-card layout.
- **2026-12-01: Micro + Submicro W2 complete at 7223.50** (11/27 08:00 AZ), W3 UP; structural reference 7223.50, early warning 7359.25; expanded flat superseded (issue #479).
- **2026-12-01 11:31 AZ: degree mapping.** Micro W1 6899 → 7314.25, W2 6982.75, W3 UP (targets 7398.00 / 7654.50 / 8069.75, invalid below 6982.75). Submicro W2 7223.50 inside Micro W3 (targets 7558.75 / 7650.00 / 7766.00, early warning 7359.25). Point in time: an anchor file role can keep earlier anchors (`SUPERSEDED` + `supersededFromUtc`) so Replay shows what was in force then; cards use `cardAnchorsAt(t)`.

## Open
- Nov 23 Minor History rows call the Nov 20 low "Minor W2 6900", while the Nov 29 notes call it Minor W1 low. Label to reconcile.
- Contract-basis tags on all anchors before the Dec 13 roll (see Engine 11 rollover proposal).
- 10 pre-existing failing `engine22*` tests on main (unrelated to Nov 29 changes).
