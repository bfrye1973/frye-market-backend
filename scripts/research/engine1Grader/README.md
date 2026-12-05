# Engine 1 Grader — midline error (research only)

Owner-locked rules 2–4 (`docs/engines/ENGINE1.md`, Dec 4 2026), with the measures agreed by the Engine 3 and Engine 4
Leads (Dec 4 23:53 AZ). Midline error is Engine 1's main score. All locked numbers come from
`../engine1Surveyor/engine1Rules.js`.

## Per visit: completed bars only (`closed === true`)
- **`fightPriceZone` (Engine 1 whole-zone measure, PRIMARY; owner Dec 5 00:18 AZ):** where the fight landed anywhere
  inside the zone (low–high), volume-weighted. It combines two kinds of point:
  - Defended closed 10m closes: the next closed 10m close holds within ± 0.5 pt, in the approach direction.
  - Heavy-volume (relVol ≥ 1.0) completed 5m turns.
  Points are weighted by relative volume: bar volume ÷ its own timeframe's prior-20-session average (`baseline10m` /
  `prior10m`, `baseline5m` / `prior5m`), so 10m and 5m points are comparable. A 10m bar without volume uses the median
  baseline volume. A visit with no defense at the owner midline but a fight elsewhere in the zone counts as a miss
  with that error. A visit with no fight anywhere in the zone (price passes straight through) is **NO_FIGHT**: it is
  unscored, and the band measures never stand in for it.
  Engines 3 and 4 keep their ± 15% band measures, which stay here as matched evidence:
- **`fightPrice10m` (Engine 3 method):** the median of the defended closed 10m closes. As in the whole-zone measure,
  the next close must hold. A **defense** is a 10m close inside
  midline ± 0.15 × zone width that holds: it is within ± 0.5 pt of the midline, or on the defender's side (above the
  midline when price came down into the zone, below when it came up). Closes count, wicks do not.
- **`fightPriceVolW` (Engine 4 method):** the volume-weighted typical price of completed 5m bars with relVol ≥ 1.0 that
  turn at or cross the midline. Touch = within max(0.25, 0.1 × 5m ATR14).
- **Turn vs touch:** a turn is a 5m pivot (low or high over ± 1 bar); a touch is price within the touch tolerance.
  The Engine 4 measure uses bars that cross the midline or turn at it.
- **Baseline:** relVol and ATR come from the prior 20 sessions of the same timeframe (`baseline5m`, or `prior5m`
  bars), never from the visit's own bars. With no baseline and no per-bar relVol, it fails closed. The Engine 4 Lead
  may refine this.
- **Error per visit:** the whole-zone error only (NO_FIGHT when there is none).
- **Secondary evidence only:** the Engine 18 in-zone POC and the order-book wall price. They never move the fight price.

## Per zone: `midlineError(zone, visits)`
- Average error overall and per measure, and the side bias.
- **Confidence tag:**
  - CONFIRMED: average ≤ 3 over ≥ 3 visits, and each measure present (zone, 10m, 5m) ≤ 3.
  - UNCERTAIN: average > 5, a consistent one-side miss, or not yet CONFIRMED. The reason is always given.
  - NEW: fewer than 3 visits.
- **`nudgeSuggestion` (amber midline):** given only when the defense lands on the same side by ≥ 5 pts on ≥ 3 visits.
  - Never given while a trade is open. This comes from the current `opts.tradeState.open`, not a flag on a visit.
  - Status is `PENDING_OWNER_APPROVAL`, with `enginesMayUse: false` and `applyWhen: OUTSIDE_ZONE`. The stableId never changes.
  - The whole-zone measure removes the ± 15% band cap, so a fight at + 10 on a 35-wide zone is measured as + 10.

## Record for Engine 26's zone object and Engine 18's zone record (keyed by the E1Z stableId)
`zoneRecord(zone, result, ownerDecision?)` returns:
```
{ zoneId, midlineConfidence: CONFIRMED|UNCERTAIN|NEW, midlineErrorPts, suggestedMidline: { price, status: NONE|SUGGESTED|OWNER_APPROVED|OWNER_REJECTED } }
```
Engines 3 and 4 record and show it only. Nothing gates on it without the owner's approval.

## Applying an owner-approved change
- `canApplyMidlineChange(zone, price, { tradeOpen })` allows the change only between visits: price outside the zone plus
  the approach buffer, max(0.15 × width, 2 pts), and no open trade.
- `midlineChangeNotice()` is the record that notifies Engines 3 and 4.

Tests use synthetic fixtures only: `node --test scripts/research/engine1Grader/midlineError.test.js`.
