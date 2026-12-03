# Engine 26 — Location (26A) and Trade Geometry (26B)

**Owner:** Brian. **Manager (after the rewrite):** Claude Engine 26 Manager. **Status:** rewrite planned. The owner approved this plan on Dec 3 2026.
**Read first:**
- `claude/STRATEGY1_OWNER_TRADING_RULES.md` (§3 stops and targets, §5 location alarm, §7 timing, §8 buffer)
- `claude/ENGINE26_CODE_AUDIT_2026-12-03.md`

## The one rule for this rewrite
**Two small parts, each answering one question. Never merge them back into one engine.**

| Part | Question | It never |
|---|---|---|
| **26A — Location alarm** | "Is price at a meaningful zone right now?" | picks a direction, plans a trade, or reads Engine 22 |
| **26B — Geometry calculator** | "For this zone, direction and price, where are the stop and targets?" | decides whether to trade, keeps state, or manages a trade |

## Pipeline (owner-approved Dec 3)
```
26A  location alarm: zones + 15% buffer (2-pt min) + 10m wicks, no direction
 ↓   wakes Engines 3 and 4
3 / 4  direction (price) + participation (volume), independent
 ↓
6  permission: GO only inside the zone or buffer (§7.7)
   └─ calls 26B to check room to target (≥ 1.5R, §2C) before GO
 ↓
8  MARKET fill at the real price (owner, Dec 3, #425)
 ↓
9  official plan: calls 26B again with the REAL fill price, then adds management
   (P1 partial, breakeven then 50% profit lock, P2/P3, plan ID)
 ↓
10 journal
```

**What changed from the old diagram:**
- 26B is no longer a stage after Engine 6. It is a **calculator** that Engine 6 and Engine 9 both call.
- Engine 9 builds the official plan **from the real fill**, so it runs after Engine 8.

## 26A — Location alarm (rewrite from scratch, keep it small)

**Inputs:**
- the owner zones file, through `readManualImbalanceZones.js` (read-only, never edited)
- the live ES price, which follows `ES_CONTRACT_OVERRIDE`
- closed 10m bars, for wicks

**Rules (owner, §5 and §8):**
1. **Check all negotiated zones every cycle,** and keep track of the nearest zone above and below.
2. **The alarm turns on** when price is inside a zone, or within its buffer on the approach side. The buffer is **15% of the zone width, minimum 2 points**.
   - A closed 10m bar whose **wick** reaches the zone or buffer also counts.
   - Code constant `ENGINE26_LOCATION_ALARM_WICK_REQUIRES_CLOSE_IN_BAND`, default `false`. Owner decision pending.
3. **Visits.** A new visit starts each time price enters a zone or buffer, and each visit gets a new id. When price leaves, the visit ends and Engines 3 and 4 reset (§7.1).
4. **No direction, no favourite zone, no Engine 22 input.**
5. **One exception:** while a trade is open, its zone stays reported until the trade closes.
6. **Overlapping zones:** report every zone that price is in. Do not choose between them. Which zone wins is an owner decision (see Open decisions).

**Output** (`engine26.location.v3`, one small object):
```
{ alarm: true|false, state: "IN_ZONE"|"IN_BUFFER"|"WICK_TOUCH"|"AWAY",
  visitId, zone: {id, lo, hi, mid, width, bufferPts},
  nearestAbove: {...}, nearestBelow: {...},
  price, priceAsOf, contract, openTradeZoneId|null, reasonCodes[] }
```

**Remove:**
- direction bias and direction facts (`LONG_SWEEP_RECLAIM_HOLD_FACTS`, `SHORT_REJECTION_FAILED_ACCEPTANCE_FACTS`, `DIRECTIONAL_CONFLICT`, EMA10 posture)
- promotion and supersession memory
- Engine 22 travel carry
- the 2,826-line `buildEngine26LocationCandidate()`
- dead files: `manualPaperSignalInjector.js` and `paperTrialStore.js`; nothing imports them
- the planner's summer-price trial candidate

**Start from:** PR #507 (V2 location alarm, flag off). It already does most of this. Fold it in. Do not build a third version.

**Downstream code that reads 26A today** must move to the new output in the same PR, or through one adapter:
- Engines 3 (v5/v7), 4 and 6
- Trader View `buildTraderView.js`
- Daily Trade Review
- Engine 8 candidate identity

## 26B — Geometry calculator (keep it, make it the only source)

**One pure function, no I/O, no state.**

Inputs: `{direction, entryPrice, entryZone{lo,hi,mid}, targetZone{lo,hi,mid}, entryLocation: IN_ZONE|IN_BUFFER}`

Rules (owner, §3):
- **Stop:** 0.25% beyond the entry zone's far edge, rounded outward to the tick.
  - **Owner-decided Dec 2, not live yet:** for an entry in the **buffer**, the stop goes just past the midline instead. Backtester (#435) sets the buffer.
- **P1:** the target zone's near edge. If the midline-to-midline gap is over 90 points, P1 is 80% of the distance instead.
- **P2/P3:** the target zone's midline.
- **R:R:** for the room-to-target check (at least 1.5R).

Output: `{stop, p1, p2, p3, stopDistancePts, rewardRiskP1, rewardRiskP2, roomToTargetOk, reasonCodes[]}`

**Callers:**
- Engine 6, for the room-to-target check, with the current price as `entryPrice`
- Engine 9, with the **real fill price**

**Engine 9 must not compute price levels itself.** It only adds management:
- the P1 partial
- breakeven, then the 50% lock after P1
- the overnight hold
- the plan id

**Existing code to fold in** (`logic/engine26/strategy1/`):
- `buildEngine26BTargetStopGeometry.js`, `evaluateStrategy1Geometry.js` and `buildStrategy1GeometryPreviews.js` → one module, `engine26bGeometry.js`
- `buildEngine26BPipeline.js` becomes a thin caller, or is removed.
- Put the call site in `buildStrategySnapshot.js` (around line 10010) inside a try/catch (audit #5).

## Tests and replay checks (required before any flag goes on)
**26A unit tests (synthetic):**
- price inside the zone
- price inside the buffer (15%, and the 2-pt floor on a thin zone)
- a 10m wick into the buffer
- price leaves the zone → visit ends
- price re-enters → new visit id
- open-trade zone kept
- overlapping zones both reported
- duplicate zone lines counted once

**26B unit tests:**
- LONG and SHORT stop at 0.25%
- buffer entry → midline stop (behind a flag until Backtester sets the buffer)
- P1 at 80% on a gap over 90 points
- room-to-target fails below 1.5R

**Replay (owner cases):**
- Dec 1–2 night: the alarm on the lower zone at about 7,382.
- These must stay **outside** the buffer: Dec 3 23:01 SHORT (7,410.75 vs midline 7,432.75), Nov 30 04:00 LONG, Nov 25 08:01 LONG, Nov 24 07:52 LONG.
- Dec 3 morning: price in zone 7,325.25–7,378.50 → alarm on. The direction is for Engine 3.

**Fix the 3 broken test files** (audit #3):
- Phase5 and Combined → retarget to 26B, or retire.
- RolloverContinuity → use a fixture zones file, never the live file.

## Guardrails
- **Owner zones are read-only.** Never move, create or edit them.
- **New behaviour sits behind a flag, default OFF.** It is replayed first. The owner OKs the flag flip.
- **Process:** branch → PR → Sentinel review → owner OK to merge.
- **Not part of this rewrite:**
  - Engine 6's zone gate (Engine 3 team, #446)
  - Engine 8's market orders (#425)
  - the manual hard-signal route lockdown (audit #1; a separate small PR)

## Open owner decisions
1. **Duplicate and overlapping zones** in the zones file (7,325.25–7,378.50 is listed twice; 7,578–7,626.25 overlaps 7,599–7,638; 7,490–7,520 overlaps 7,501.25–7,525). Are the overlaps intended? If yes, which zone wins? Until the owner decides, 26A reports both.
2. **Wick rule:** count a wick only if the 10m bar **closed** in the zone or buffer? Atlas recommends yes.
3. **ES roll, Sun Dec 13, 16:00 Phoenix:**
   - change `ES_CONTRACT_OVERRIDE` to ESH7, plus the zone roll env values
   - 26A must keep visit identity across the change
   - Engine 11 owns the roll
