# Volume Turn add-on (for Engine 4) — locked game plan

Owner-approved direction: **Dec 11 2026, 20:38 AZ** (Brian: "yes"). Manager: Claude (Engine 29 Manager). Plain-language plan; details are settled in the check step.

## The problem
Engine 4 reads volume. Its GO comes too late — at the bottom of the zone. Engine 3 (price action at the zone) is mostly right. We want Engine 4's volume read to turn **closer to the zone midline**.

## The fix
A small **add-on next to Engine 25**. It reads Engine 25's numbers **read-only** and never changes any Engine 25 value. It runs in **shadow** (logs only) on every finished 10-minute candle.
**Engine 29 is left out** of this (Brian, 20:26–20:29): Engine 29 = what ES price is doing; this add-on = what volume is doing. Engine 4 combines them.

## Who does what
| Who | Job |
|---|---|
| Engine 3 | Price action at the zone (unchanged) |
| Engine 29 | What ES price is doing (Parent move, v2 10m read). Not in this add-on. |
| Engine 25 | Whole-market stock and volume numbers (source, unchanged) |
| Volume Turn add-on | Turns Engine 25 numbers into an early "turning" read |
| Engine 4 | Combines everything and **owns the vote** (D2, Dec 11 20:00) |

## What the add-on watches (finished 10m candles only)
1. **Who is winning the volume** — % of stock volume buying, % of stocks up (Engine 25 10m `advancingVolumeSharePct`, `advancingBreadthPct`).
2. **1H rolling over** — 1H still on one side, 10m flipped to the other side **2 readings in a row** → early warning the 1H is about to turn.
3. **Speed of the turn** — e.g. buying 30% → 42% → 55% = sellers fading before the flip.
4. **Divergence** — ES makes a new 10m low, but **QQQ, RSP, MDY** do not make new lows and **VIX** does not make a new high. Count how many of 4 do not confirm (more = stronger). Same in reverse at highs.
5. **Agreement** — volume and stocks turning together = STRONG; only one = WEAK; opposite = SPLIT.
6. **Where in the zone** — each reading records zone and position (top / middle / bottom) so we can prove it helps. Owner zones read-only.

## What Engine 4 gets
One read: **TURNING_TO_BUYERS / TURNING_TO_SELLERS / NONE**, strength, and the numbers behind it, with freshness labels (stale data never shown as new). Evidence only — never a buy/sell word, never a vote.

## Steps
1. **Check (no code):** does Engine 25 really update every 10 min (Dec 11 it was every 10–21 min)? What would faster updates cost? Do we already have QQQ / RSP / MDY / VIX finished 10m data (reuse, no double fetch)?
2. **Build in shadow** (logs only, nothing live changes), tests on synthetic data, green CI.
3. **Live testing from Mon Dec 14** (stock market opens 7:30 AM AZ). Score for 2–3 weeks: did it turn before the zone middle, vs Engine 4 today? (Engine 4 Volume Lab can score it.)
4. **Brian decides** whether Engine 4 uses it.
5. **Dashboard line** on the Engine 25 cockpit — only after Brian approves a preview.

## Research backing (Dec 11)
Engine 25's 10m sector cards caught both of the day's turns within ~10 min, while the 1h cards lagged ~1 hour; the 10m-vs-1H gap was the early signal both times. Details: [TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md](../engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md). A 10m cards **v2** runs in shadow beside v1 (approved 21:23).

## Left out (agreed)
Credit, financials, small caps (**IWM**), **DIA** (30 price-weighted stocks; RSP is better), **SPX** (moves with ES almost point for point), speed into the edge and sweep/reclaim (Engine 3's job). Squeeze = warning only. IWM can be added later if scoring shows a gap.

## Parked for the Engine 25 rewrite (found Dec 11)
- Engine 25's 30-minute observation has not updated since **Oct 30** (always UNAVAILABLE).
- The distribution-pressure feed Engine 6 receives (`engine6AdvisoryContext.marketHealth.distributionPressure`) is empty (all null).

## Owner approvals needed
This direction (**approved Dec 11 20:38**), any extra data cost (faster Engine 25 updates), each merge, the dashboard preview, and Engine 4 using it after scoring.

## Timeline (Brian, Dec 11 20:40: "start live testing after we get this done this weekend")
- **Sat Dec 12:** add-on check step → build in shadow → PR for owner merge.
- **Sun Dec 13 (before ES opens 4 PM AZ):** Engine 29 Step 3 and Step 5 (shadow); deploy while the market is closed.
- **Mon Dec 14 on:** live testing — add-on logs every 10 min; Engine 29 v2 10m read runs beside v1.
- **Later:** Engine 29 Step 6 (cutover) only after live testing proves v2; Engine 4 use after scoring. Then the Engine 25 rewrite folds the add-on in.
- Engine 29 rewrite does **not** wait for the 2–3 week scoring; both run side by side.
