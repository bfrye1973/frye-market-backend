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
- Open PAPER trade: its zone and its own candidateId stay reported until it closes. **Dec 7 fix:** the trade's zone/candidateId stay on the legacy candidate (Engines 6/8/9), but `locationAlarm.atZone` (what Engine 3 reads) is always the zone PRICE is in. Before, a short from 7268-7308 kept Engine 3 on that zone 09:30-12:48 AZ while price sat in 7186-7226. While the trade is open, Engine 3's zone differs from the candidate's, so Engine 6 still cannot approve a second trade.
- Output `engine26.location.v3` on the strategy as `engine26Location` (flag on only).

Adapter (temporary): rebuilds the old field names for current consumers. Direction NEUTRAL, no target zone, no trip memory, fact blocks null. Alarm off = the legacy waiting contract. 26B still gets the zone inventory and picks its own target after Engine 6 locks a direction. Legacy single-zone fields on overlap: open-trade zone > only zone > the real zone whose visit clearly started first. Zones that started on the same bar: legacy fields UNRESOLVED (fail closed: inactive, no candidate, `ENGINE26A_COMPAT_OVERLAP_UNRESOLVED`). Never a synthetic zone (reviewer, Dec 3).

Open owner decisions:
- Overlapping / duplicate zones in the owner file.

## Midline zones (`ENGINE26_MIDLINE_ZONES`, default OFF) — owner Dec 6-7 2026
**Owner Dec 10 17:20 AZ: ON HOLD. Keep the §8 buffer (15% of zone width, 2-pt minimum, approach side only). Do not turn on `ENGINE26_MIDLINE_ZONES` until the owner says so.** (Earlier, superseded for now — Owner LOCKED Dec 7 17:40 AZ: the ±30 reading area REPLACES the §8 15% / 2-pt buffer (no two buffers at once), with the visit end rule below (a completed 10m candle fully outside). Switch goes ON together with the Engine 3 reader change, so Engine 6's in-zone check uses the same ±30.
Code: `logic/engine26/zoneGeometry.js` (pure, one source for Engines 3, 4 and Engine 6's in-zone check), used by `engine26ALocation.js` and the adapter (not by 26B).
- Midline = (low + high) / 2 of each owner zone (owner zones file only; Engine 1 writes it).
- **Trading zone** = midline ± 20 (reading only; not used for targets). **Reading area** = midline ± 30. Neither goes past halfway to the next zone's midline; midlines < 40 apart → trading zones meet halfway. The halfway price belongs to the upper zone (bands never overlap, so one zone at a time; drawn overlaps resolve themselves).
- **Visit:** starts when live price enters a reading area. **Ends only when a completed 10m bar lies fully outside it** (Dec 7 replay: the literal live-price rule flickered at the edge, 34 visits / 33 shut-offs on Dec 6-7; with the bar-end rule 4 visits / 0 shut-offs). The hold only keeps an existing visit alive, never starts one. Live presence in a neighbour's area wins over a hold; between two areas only the zone that had the visit stays held.
- **Hand-off:** crossing the halfway line ends zone A's visit and starts zone B's with a new id and `handoffFrom` (`ENGINE26A_HANDOFF_AT_HALFWAY`).
- §8 far-side rule and the 15%/2-pt approach buffer do not apply to Engines 3/4 when ON (owner Dec 6).
- **26B: unchanged with the switch on or off (owner Dec 7 16:44).** P1 stays on the next zone's DRAWN near edge; P2/P3 at its midline; wide gap > 80 pts (#658) unchanged; stop beyond the far DRAWN edge (now 11 pts, see below). The ±20 / ±30 numbers are only for Engine 3/4 reading and Engine 6's in-zone check; they never reach 26B (test: targets and stop identical on/off).
- One order per visit (Engine 8) is OK with longer visits (owner Dec 6).
- OFF: everything as before; the midline view is published as `engine26Location.midlineShadow` and the geometry fields (`midline`, `tradeZone`, `readBand`, `nextZoneUp/Down`) ride on every zone and on `locationAlarm` for Engine 3 to compare.
- Week replay (Dec 2-7, today's zones): buffer 24 visits / 14 shut-offs; midline bar-end 75 visits / 1 shut-off. With zones every ~60-80 pts the alarm is on ~100% of the time.

## Strategy 1 stop — 11 points past the far edge (owner Dec 21 2026 11:29–11:33)

- **Rule:** stop = **11 points past the FAR drawn edge** of the entry zone (below the low for LONG, above the high for SHORT), rounded outward to the 0.25 tick, never closer than one tick.
- **Why:** six months of pokes outside the owner's zones — 11 pts survives ~90%. The old 0.25% (~18 pts at ES 7,200) pushed almost every trade to 1 contract under the 40-point rule.
- **One rule, one place:** `services/core/logic/strategy1/strategy1Stop.js`. Engine 26B (planned stop) and Engine 3 v8 (`go.stopShown`) both call it, so they can't disagree. A test checks they match.
- **Retired:** the 0.25% rule (Nov 28 #428, re-locked Dec 7 §12) is deleted from the live path. A backtest that compares distances passes its own number.
- Targets unchanged (P1 = next zone's near drawn edge with the >80-pt rule; P2/P3 = its midline).

## Visit continuity v2 (`ENGINE26_VISIT_CONTINUITY_V2`, default OFF) — issue #771, Dec 11 2026

Rule: **a visit never restarts while price stays in the zone or its buffer, including after a server restart.**
- Only a **completed 10m bar** that does not touch the zone or its approach-side buffer ends a visit. One odd cycle (crash, missing price, second builder) never starts a new one. The old single-cycle "re-entry same bar" rule is not used when the switch is on.
- While a visit continues its start time (and visitId) never changes.
- A cycle with no price or no completed 10m bars holds the last location for up to 15 min (`ENGINE26A_INPUT_MISSING_HELD_PREVIOUS`).
- Last location is saved on the persistent disk (`$REPLAY_DATA_DIR/engine26/visit-state-es.json`, atomic write) so out-of-memory kills and deploys don't lose it.
- Replay Dec 11 09:00–10:10, zone 7082–7130, with the morning's crash times: old code restarted at 09:15, 09:19, 09:35, 09:38; v2 gives one visit (start 08:30 bar).
- Cause found: the server was killed for running out of memory (2 GB) 9 times that morning; each restart lost the previous cycle. Memory itself is a separate owner item.
- Switch flip needs owner OK.

## 26B — geometry
Current code `logic/engine26/strategy1/` (unchanged in the 26A PR). Rewrite into one pure `engine26bGeometry.js` comes after 26A.
