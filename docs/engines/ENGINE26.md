# Engine 26 — Location (26A) and Trade Geometry (26B)

Owner: Brian. Builder: Claude Engine 26 Manager. Reviewer (manager role for the rewrite): ChatGPT Engine 26A teammate. Independent review: Sentinel.
Plan: claude.ai Project docs `claude/ENGINE26_REWRITE_PLAN.md`, `claude/ENGINE26A_PAPER_PLAN_2026-12-03.md`, audit `claude/ENGINE26_CODE_AUDIT_2026-12-03.md`.

## The one rule
Two small parts, each answering one question. Never merge them back into one engine.

| Part | Question | It never |
|---|---|---|
| 26A location alarm | "Is ES price at a meaningful owner negotiated zone right now?" | picks a direction, plans a trade, reads Engine 22 |
| 26B geometry | "For this zone, direction and price, where are the stop and targets?" | decides whether to trade, keeps state, manages a trade |

Engine 3 owns direction, Engine 4 participation, Engine 6 permission.

## 26A — location alarm v3 (`ENGINE26_LOCATION_V3`, default OFF)
Code: `services/core/logic/engine26/engine26ALocation.js` (pure), adapter `engine26ALegacyAdapter.js`, wired in `jobs/buildStrategySnapshot.js` (flag picks the builder; flag off = legacy `buildEngine26A`, unchanged). Replaces PR #507 (V2).

Rules (owner §5, §8, locked):
- All owner negotiated zones every cycle (`readManualImbalanceZones.js`, read-only). Identical lines counted once in memory.
- Buffer = max(15% of zone width, 2.0 pts), approach side only. Same code as Engine 3 v7 (`logic/engine3/v7/zoneBuffer.js`).
- Approach side = side of the last completed 10m close outside the zone and both buffers. Price that came through the zone and is past the far edge: AWAY (sweep/break is Engine 3's call).
- States: IN_ZONE > IN_BUFFER (live price) > WICK_TOUCH (last completed 10m bar reached the zone or approach buffer) > AWAY.
- **Wick rule (owner, Dec 3 11:36 AZ, LOCKED):** once a completed 10m wick reaches the zone or buffer, Engines 3 and 4 are notified to start watching. The bar does NOT need to close in the band (`ENGINE26_LOCATION_V3_WICK_REQUIRES_CLOSE_IN_BAND = false`). Entry still needs live price in the zone or buffer (Engine 6 v7 gate).
- Overlapping zones: every active zone reported, no winner (owner decision pending).
- Visit id `E26V-…` = logical zone key (original-contract prices, stable across the roll) + start of the first completed 10m bar of the unbroken contact run, re-derived from bars every cycle. Previous cycle (≤ 75 min old) keeps a visit across the daily break and gives a new id when the alarm went off and came back inside one bar. Restart without a previous cycle can only fall back to an OLDER id (Engine 8 already refuses it).
- Open PAPER trade: its zone and its own candidateId stay reported until it closes.
- Output `engine26.location.v3` on the strategy as `engine26Location` (flag on only).

Adapter (temporary): rebuilds the old field names for current consumers. Direction NEUTRAL, no target zone, no trip memory, fact blocks null. Alarm off = the legacy waiting contract. 26B still gets the zone inventory and picks its own target after Engine 6 locks a direction. Legacy single-zone fields on overlap: open-trade zone > only zone > the real zone whose visit clearly started first. Zones that started on the same bar: legacy fields UNRESOLVED (fail closed: inactive, no candidate, `ENGINE26A_COMPAT_OVERLAP_UNRESOLVED`). Never a synthetic zone (reviewer, Dec 3).

Open owner decisions:
- Overlapping / duplicate zones in the owner file.

## 26B — geometry
Current code `logic/engine26/strategy1/` (unchanged in the 26A PR). Rewrite into one pure `engine26bGeometry.js` comes after 26A.
