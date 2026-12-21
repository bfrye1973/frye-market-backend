# ENGINE 7 — Position Sizing (rule sheet)

**Status:** APPROVED by Brian, Dec 19 2026 17:08 AZ; $200 / costs wording updated from his Dec 19 18:47–18:49 AZ rule (#987). ChatGPT Engine 7's final rules check is pending on #987. Change this sheet first, then the code.
**Discussion:** issue #987.
**Owner:** Brian, final authority on every rule, switch and merge.
**Roles:**
- Claude Engine 7 Manager: rule sheet, code, tests.
- ChatGPT Engine 7: independent rules check and code review at the exact PR head SHA.

---

## 1. Purpose

Engine 7 answers one question: **how many MES contracts, and how many dollars at risk, for this trade?**

It never:
- gives or refuses trade permission;
- picks direction;
- sets or moves the stop;
- picks targets;
- places orders or fills;
- writes the journal.

## 2. The sizing rule (owner-approved)

**RISK40. Owner: Dec 9 2026; clarified Dec 19 2026 14:15 / 14:36 and in #987.**

| Item | Rule |
|---|---|
| Instrument | MES, **$5 per point**, tick 0.25 (ES prices and zones, MES dollars) |
| Entry used for sizing (ACTUAL) | MARKET: the real PAPER fill (last closed 1-minute bar close, Engine 8's fill rule). LIMIT: the limit price. **Never the zone midline.** |
| Stop used for sizing | **The official stop from Engine 26B** (`proposedStopPrice`), handed to Engine 7. Engine 7 **never computes, chooses or changes a stop**. Today's official rule (owner Dec 21 2026): **11 points past the far edge** of the entry zone, rounded outward to the 0.25 tick, computed only in `logic/strategy1/strategy1Stop.js` (Engine 26B and Engine 3 v8 both call it). It replaces the old 0.25% rule (#428, ~18 pts). The **same stop applies to the Engine 3 "hold just outside the zone" setup**. No midline stop (owner Dec 19, decision A). |
| Risk points | \|entry − stop\| |
| ≤ 40.00 points | **3 MES** (C1 → P1, C2 → P2, C3 → P3) |
| > 40.00 points | **1 MES**, P1 only (exits at P1 or the stop). P2/P3 stay as reference prices with 0 contracts. |
| Missing stop, or stop on the wrong side of the entry | **No size, so no fill.** Never 3 by default. |
| Maximum | 3 MES. Engine 7 never rounds up to force a trade. |
| Dollars | **Max loss $200 per contract, $600 for 3 contracts** (owner, Dec 19 18:47–18:49 AZ, #987) = 40 pts × $5 on MES. Exactly 40.00 pts = $200 → **3 contracts**. **Over 40 pts → 1 contract, P1 only**, even though that one contract loses more than $200 at the stop (owner: "you just take one contract over 40 points"). $200 is **not** a hard block. |
| Costs | **Not counted for the $200 / 40-point line** (owner: "not worried about slippage right now"). Est. slippage 0.25 pt per side and $1.50 round-trip commission per contract are **reported separately** and never move the line. The journal's frozen risk includes them, so it reads slightly above $200 per contract at 40 pts (e.g. $204). |

**Boundary examples:**

| Trade | Entry | Stop | Risk | Contracts |
|---|---|---|---|---|
| LONG | 999.75 | 960 | 39.75 | 3 |
| LONG | 1000.00 | 960 | 40.00 | 3 |
| LONG | 1000.25 | 960 | 40.25 | 1 |
| SHORT, limit | 1005 | 1045 | 40.00 | 3 |
| Dec 17 SHORT | 7075.50 | 7148 | 72.5 | **1**, $362.50 gross (was 3, −$1,087.50) |

**Gross risk examples (owner-accepted):**

| Risk | Contracts | Gross risk |
|---|---|---|
| 30 pts | 3 | $450 |
| 39.75 pts | 3 | $596.25 |
| 40 pts | 3 | $600 |
| 40.25 pts | 1 | $201.25 |
| 60 pts | 1 | $300 |

### 2b. Strategy context Engine 7 relies on (owned by other engines; listed so sizing is never read out of context)

- **Targets (Engine 26B):**
  - P1 = near edge of the destination zone.
  - P2 = P3 = destination-zone midline.
  - **Wide-gap exception (80-point rule).** Owner Nov 28 2026; lowered from 90 to 80 on Dec 7 2026. Checked in Engine 26B code (`evaluateStrategy1Geometry.js`).
    - **Why:** when the next zone is far away, price often turns before it reaches that zone. So contract 1 takes profit a bit early instead of waiting for the zone touch.
    - **When it applies:** the distance from the **entry zone's midline** to the **destination zone's midline** is **more than 80.00 pts**. Exactly 80.00 uses the normal rule.
    - **Where P1 goes:** start at the **planned entry** (the entry zone's midline) and go **80% of the way to the near edge of the destination zone**. Round toward the entry to the 0.25 tick, so P1 is never farther away than the 80% level.
    - **Formula:** LONG: P1 = entry + 0.8 × (destination low − entry), rounded **down**. SHORT: P1 = entry − 0.8 × (entry − destination high), rounded **up**.
    - **P2 and P3 do not change.** They stay at the destination zone's midline.
    - **Example, Dec 9 LONG:**
      - Entry zone 7186–7226, midline 7206. Destination 7268–7308, midline 7288.
      - Gap 7288 − 7206 = 82 > 80, so the rule applies.
      - P1 = 7206 + 0.8 × (7268 − 7206) = 7255.60, rounded down = **7255.50** (instead of 7268). P2 = P3 = 7288.
    - **Note:** P1 is measured from the **planned** entry, not the real fill. It is a target rule, not a sizing rule. Engine 7 does not use it to size.
    - **Retired:** the old 90-point threshold.
- **Management (Engine 9):**
  - When price reaches **halfway from the actual entry to P1**, the stop moves to **breakeven**.
  - **After P1**, the remaining contracts use the **50% profit lock**.
  - Stops only tighten.
  - A 1-contract trade keeps the halfway breakeven and exits at P1 or the stop.
  - **Stop moves (owner confirmed Dec 19 17:02 AZ; checked in `engine9/profitLock.js` and `jobs/autoManageCanonicalPaperLifecycle.js`):**
    - **Halfway:** measured from the **real fill** to **P1** (the 80% level on a wide-gap trade).
    - **Breakeven:** the stop on every open contract moves to the entry from the next 1-minute bar, only if that is tighter. There is one phone alert.
    - **After P1 fills:** the C2/C3 stop = entry ± 50% of the best open profit since entry, rounded toward entry. It is never worse than breakeven, only tightens, and updates from the next 1-minute bar.
    - **Example, Dec 9 LONG** (fill 7227, P1 7255.50, P2/P3 7288):
      - stop 7168 at entry;
      - 7227 once price reaches 7241.25;
      - 7241.25 when P1 fills;
      - 7257.50 when price reaches 7288.

### 2c. Adding C2/C3 after a 1-contract entry (owner's intended strategy — NOT BUILT, details pending owner approval)

When the first entry's risk is over 40 pts, Strategy 1 enters 1 contract targeting P1.

The owner's intended next step is to add **C2 and C3 by limit order** once their entry risk is **40 pts or less**, while:
- the **original Engine 3 GO is still valid**; and
- **P1 has not filled**.

Pending, and needing the owner's approval (#629, Engine 8):
- limit price and timing;
- total exposure;
- separate entry prices with one shared stop;
- management hand-off from P1-only to 3-block;
- cancelling unfilled adds;
- partial fills;
- journal accounting.

Engine 7 will size each add with the same RISK40 function when the design is approved. **Not available until then.**

### 2a. Two-contract contingency (owner Dec 19)

RISK40 only ever gives 3 or 1. If any other path ever produces 2 contracts:
- C1 takes profit at **P1** (price reaches the target zone);
- C2 takes profit at **P2** (the target zone's midline).

It must be planned and tested, never rejected silently.

## 3. Planned vs actual sizing

Both come from **one Engine 7 function**. Each result is labelled and never overwritten.

| Result | Basis | When | Authority |
|---|---|---|---|
| `engine7SizingPreview` | PLANNED (Engine 26B planned entry) | Every snapshot | Information and dashboard only: the same 40-point rule applied to the planned entry, labelled PLANNED. |
| `engine7ActualSizing` (new) | ACTUAL (executable entry) | Once, when Engine 8 is about to book the fill | **The size of the trade.** Engine 9 plans from it, Engine 8 orders it, Engine 10 records its risk. |

**How it runs (from Dec 20 2026; owner: "$200 or less for each contract", the only rule):**
- The snapshot's `engine7SizingPreview` uses the 40-point rule on Engine 26B's planned entry. The old $1,000 budget and the old Engine 7 code are deleted.
- With `STRATEGY1_RISK40_SIZING_ENABLED=1`, Engine 8 sizes the ACTUAL trade through Engine 7 (`sizeStrategy1ActualEntry`) at the fill and orders that count. **The real fill decides** (owner Dec 20 10:30 AZ): ≤ 40.00 → 3 even if planned at 1; > 40.00 → 1.
- The planned count cannot block a valid trade:
  - Engine 8 has no pre-fill planned-count check.
  - Engine 9 builds the 3-block plan regardless of the planned count.
  - The planned count is never 0 for valid geometry.
- **Keep the switch ON.** With it OFF, Engine 8 would order the planned count with no check at the fill.
- The stop Engine 7 sizes from is the official Strategy 1 stop: 11 points past the far edge (`strategy1Stop.js`, owner Dec 21). Engine 26B's `proposedStopPrice` and Engine 3 v8's `stopShown` both come from that one rule, so they match. Engine 7 never computes a stop.

Downstream engines never recompute or rescale Engine 7's numbers. In particular, risk is never "planned total ÷ planned contracts".

For real broker orders, the quantity is fixed before submission from the executable price. The actual broker fill is reconciled afterwards and never assumed in advance.

## 4. Who owns what

| Engine | Owns | Never |
|---|---|---|
| 26B | Planned entry, standard stop, targets | Sizing |
| 3 v8 | GO, side, entry area, the stop it shows | Sizing |
| 6 | Permission and order type (market vs limit) | Sizing |
| **7** | **Contract count and dollar risk, PLANNED and ACTUAL. Writes the sizing rule (`sizeStrategy1Trade`).** | Permission, stops, targets, orders, journal |
| 9 | Management plan for the actual count (3-block, P1-only, or the 2-contract contingency) | Sizing math |
| 8 | Executable entry price; calls Engine 7; places the order for exactly Engine 7's count | Its own sizing math. **Never changes Engine 7 code** (owner, Dec 19 18:48) |
| 10 | Records Engine 7's ACTUAL risk (gross and estimated separately) | Trading decisions |

**Open (needs Engines 3, 26 and 8):** where the "one stop number" is chosen. Today it's a swap inside the snapshot (`withEngine3StopForTrade`). Engine 8 agrees that's the wrong place. Engine 7 sizes whatever official stop it is given.

## 5. Published interfaces (kept)

- **`engine7SizingPreview` and `engine7PositionSizing`** keep every field a live consumer reads (audit §E in #987). Identity fields are carried for correlation only and never checked by Engine 7.
- **`engine7PositionSizing`** keeps the same quantity, plus Engine 9 provenance. It will also show Engine 7's own sized entry and stop next to Engine 9's official ones.
- **New:** `engine7ActualSizing` with fields `basis`, `rule`, `entryPrice`, `stopPrice`, `riskPoints`, `contracts`, `riskPerContractGross`, `riskPerContractEst`, `totalRiskGross`, `totalRiskEst`, `ok` and `reasons`.

## 6. Switches

| Switch | Meaning | State |
|---|---|---|
| `STRATEGY1_RISK40_SIZING_ENABLED=1` | RISK40 decides the ACTUAL size at the fill | **Owner: ON for PAPER by Sun Dec 20 2026, 16:00 AZ.** Not REAL Ironbeam. |
| `ENGINE_STRATEGY1_PAPER_DATA_COLLECTION` | Forced 3 contracts | **Retired** (owner Dec 19). Removed with the old code (Dec 20); nothing reads it. |

The switch is read once, in one place. No raw reads spread across engines.

## 7. Retired rules (do not bring back)

- **Forced-3 data collection** (owner Dec 19).
- **$1,000 risk budget** inherited from ES (never owner-approved for MES). **Deleted Dec 20 2026** (owner: "$200 or less for each contract"), together with the old Engine 7 code (`engine7/v2`) and `engine7/positionSizing.js`.
- **ES $50/point sizing**, and any fallback to it.
- **Regime-multiplier sizing** (`engine7/positionSizing.js`).
- **Engine 7A / 7B two-stage sizing** (removed Sep 28 2026).
- **"Runner" third block.** P3 = target-zone midline; there is no runner.
- **$300 max-loss sizing and add-back at +40.** Parked; the owner chose RISK40.

## 8. Not built (do not claim)

- **P2/P3 add-on contracts** after a 1-contract entry. Owner and Engine 8 are designing it, #629. Engine 7 will size the add when the design is approved.
- **Ironbeam quantity from the executable quote** before submission. Engine 8.

## 9. Required tests before any switch or merge

1. Boundary table in §2, both directions, market and limit.
2. Missing stop → no size. Wrong-side stop → no size.
3. $600 gross at 40.00 pts × 3. MES $5/pt only; a missing or invalid dollar value is an error, never $50.
4. Dec 17 SHORT, Dec 9 LONG, Dec 9 SHORT replays.
5. Engine 9 plan contracts = Engine 8 order quantity = Engine 10 risk basis = Engine 7 ACTUAL contracts, for 3, 1 and the 2-contract contingency.
6. **Feature-OFF regression:** with RISK40 OFF, every published Engine 7 field matches today's output, so the PAPER behaviour that works stays the same during the transition. Any deliberate change, such as rejecting an invalid dollar value instead of using $50, is listed by name and approved.
7. **Characterization grid of today's Engine 7** (0.25–200 pts, both sides). The new code matches field for field. Intended changes are named one by one.
8. Existing suites stay green. A failure is classified as a regression or an obsolete expectation, never deleted to pass.

## 10. Owner approval needed for

- any rule in §2;
- any switch in §6;
- any merge or deploy;
- any change to another engine's code. That also needs that engine's owner (owner Dec 19).
