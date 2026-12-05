# Engine 1 Grader — midline error (research only)

Owner-locked rules 2–4 (`docs/engines/ENGINE1.md`, Dec 4 2026), with the measures agreed by the Engine 3 and Engine 4
Leads (Dec 4 23:53 AZ). Midline error is Engine 1's main score. All locked numbers come from
`../engine1Surveyor/engine1Rules.js`.

## Per visit: completed bars only
- **`fightPrice10m` (Engine 3 method):** the median of the defended closed 10m closes. A **defense** is a 10m close inside
  midline ± 0.15 × zone width that holds: it is within ± 0.5 pt of the midline, or on the defender's side (above the
  midline when price came down into the zone, below when it came up). Closes count, wicks do not.
- **`fightPriceVolW` (Engine 4 method):** the volume-weighted typical price of completed 5m bars with relVol ≥ 1.0 that
  turn at or cross the midline. Touch = within max(0.25, 0.1 × 5m ATR14).
- **Error per visit:** the mean of the two errors when both exist, otherwise whichever exists.
- **Secondary evidence only:** the Engine 18 in-zone POC and the order-book wall price. They never move the fight price.

## Per zone: `midlineError(zone, visits)`
- Average error overall and per measure, and the side bias.
- **Confidence tag:**
  - CONFIRMED: average ≤ 3 over ≥ 3 visits, and each measure present ≤ 3.
  - UNCERTAIN: average > 5, a consistent one-side miss, or not yet CONFIRMED. The reason is always given.
  - NEW: fewer than 3 visits.
- **`nudgeSuggestion` (amber midline):** given only when the defense lands on the same side by ≥ 5 pts on ≥ 3 visits.
  - Never given while the latest visit has `tradeOpen: true`.
  - Status is `PENDING_OWNER_APPROVAL`, with `enginesMayUse: false` and `applyWhen: OUTSIDE_ZONE`. The stableId never changes.
  - Measurement limit: the 10m measure can only see the ±15% band, so its error is capped at 0.15 × width (5.25 pts on a 35-wide zone). With the 10m measure alone, a nudge needs defenses near the band edge.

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
