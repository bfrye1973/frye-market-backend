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

## Walk-forward replay test (`replay.core.js`, `runReplay.mjs`; owner approved Dec 5 2026 09:02 AZ)
```
node scripts/research/engine1Grader/runReplay.mjs --bars1h /path/es_v2adj_1h.json \
  --bars10m /path/ES_10m_2020_to_2026-12-04.csv --from 2021-01 --to 2026-11 --out /path/outside/repo \
  [--seed 20261205] [--stop-pct-width 0.2] [--stop-pct-price 0.0025]
```
- **Survey time T** = first 10m bar of the first CME session of each month. `surveyAsOf` (all owner-locked rules, three
  windows, look-left on the same 1h bars) reads only 1h bars closed by T. Zones = proposals overlapping price ± 150.
- **Prices:** the 1h/10m series are back-adjusted (Engine 11 history v2). The survey runs on the series shifted by
  −`adjustment(T)` (= the traded contract's own prices at T, so round-100 rules see real prices); zones are shifted
  back for the 10m measurement. A constant shift known at T: no lookahead.
- **Visit** (10m closes, approach buffer max(15% width, 2)): armed by a close outside zone + buffer; starts when a bar
  touches the zone. `HELD` = close back beyond the near edge + buffer; `BROKE` = two consecutive closes beyond the
  far edge after a fight; `PASS_THROUGH` = the same with no fight (NO_FIGHT); `IN_PROGRESS` at month end.
- **Measures:** reaction at +10/+30/+60 min from the near edge in the bounce direction; MFE/MAE touch → exit;
  whole-zone midline error (`fightPriceZone`, 10m only: **no 5m bars exist**, so the Engine 4 5m measure is absent),
  relVol baseline = the 20 CME sessions before the visit's session.
- **Zone to zone:** target = next zone's near edge in the bounce direction; stop = far edge + 20% of width, and far edge
  + 0.25% of price; a bar hitting both = stop; cap 10 sessions (UNRESOLVED). Reported from HELD visits (conditioned on
  an outcome known only at exit) and from every visit.
- **Control:** 10 random copies per real zone per month (fixed seed), same width, same midline position, same
  zone-to-zone target distance, placed in the same ± 150 window ≥ 20 pts from every real zone. Same measurement.
- **Breakdowns:** type, tier, width, look-left score, round 100 inside (traded prices), year, approach side; midline
  alternatives (Surveyor midline vs geometric centre vs pure-volume POC, recent 20 sessions and ~6 months).
- Outputs (outside the repo): `replay_summary.json`, `replay_visits.json`, `replay_headline.txt`. Descriptive counts,
  buckets < 30 visits flagged `small`. Tests: `node --test scripts/research/engine1Grader/replay.test.js`.

**v1 reading (Sentinel review of #609):** no difference was detected on measures with a strong geometric baseline. A pure
random walk gives ~86% HELD with the v1 visit rule, and the v1 whole-zone midline error mostly measures how deep price got
into the zone. v1 does not show that the zones have no edge; use v2.

## Replay v2 (`replay2.core.js`, `runReplayV2.mjs`; Sentinel review of #609)
```
node scripts/research/engine1Grader/runReplayV2.mjs --bars1h /path/es_v2adj_1h.json \
  --bars10m /path/ES_10m_2020_to_2026-12-04.csv --from 2021-01 --to 2026-11 --out /path/outside/repo \
  [--held-move 0.5] [--walk-draws 10] [--random-draws 10] [--bootstrap 1000] [--seed 20261205]
```
- **Adjustment check first:** every 1h open/close must equal the 10m open at the same start and the 10m close 50 min
  later, per source contract; any mismatch = exit 3.
- **Visits:** first touch per zone per approach; re-arm only after a close ≥ 1 zone width beyond an edge. Visits per
  zone-day reported (the `n` column of that row = zone-days).
- **Outcome:** HELD = a bar after the touch reaches the near edge + 0.5 × width in the bounce direction before a held
  break (two consecutive 10m closes beyond the far edge, checked first on the same bar) = BROKE; neither by month end =
  UNRESOLVED.
- **Midline-first entry (owner method, Engine 3 rule):** the first 10m close inside mid ± 15% of width that holds (within
  0.5 pt of the midline or on the defender's side) and whose next close holds. The defense is known only at that next
  close, so **entry = the close of the confirming bar**. From entry: reactions +30/+60/+120 min, MFE/MAE over 120 min,
  zone to zone (next zone's near edge vs far edge + 20% of width, and + 0.25% of price; same-bar = stop; 10-session cap).
  Not conditioned on the outcome.
- **Midline error** (whole-zone, 10m only) only on visits that reached the band; Surveyor midline vs centre vs volume POC.
- **Three sets:** REAL zones; RANDOM levels (10 copies per zone: same width and midline position, same |distance from
  price at T| bucket 0–50/50–100/100–150/150+, the candidate with the closest 6-month local volume among 40, midline ≥ half
  a width from every real midline, i.e. outside every real zone; an edge-to-edge rule cannot fit between real zones and
  pushed the control away from price); WALK (the real zones on the month's own 10m bars shuffled: matched volatility, no
  structure; 10 paths per month).
- **95% intervals:** month bootstrap (1000 resamples of the 71 months, ratio of sums) on real − random and real − walk.
- Outputs (outside the repo): `replay2_summary.json`, `replay2_visits.json`, `replay2_headline.txt`.
  Tests: `node --test scripts/research/engine1Grader/replay2.test.js`.
