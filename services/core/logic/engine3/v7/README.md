# Engine 3 v7 (SHADOW)

Contract: `docs/engines/ENGINE3_REBUILD_SPEC.md`. Issue #511. Shadow only: published as
`confluence.context.reaction.engine3V7`; nothing reads it; live v5, Engines 4/6/8 unchanged.
Kill switch `ENGINE3_V7_SHADOW_ENABLED=no`. Go-live switch (default OFF): `ENGINE3_V7_LIVE_ENABLED=yes` makes v7 drive
Engine 6 PAPER permission via `logic/engine6/engine3V7LiveGate.js` (see `docs/engines/ENGINE3.md`); with it OFF nothing reads v7.
The record's `call` block (`candidateId`, `evidenceBarCloseAt`, `evidenceTf`, `publishedAt`) is frozen when a call is made; the switch uses it. State file `ENGINE3_V7_STATE_FILE`
(default `/var/data/replay/engine3/engine3-v7-shadow-es.json`). No runtime import of v5/v6.

Order each cycle (`runEngine3V7.js`): Location → Visit → Zone state → Evidence → Decision → Entry checks.
A later part can only stop or downgrade a call.

| File | Job |
|---|---|
| `location.js` | Part 1: Engine 26 alarm (V2 `locationAlarm` from #506 when present, else the candidate zone + 15% band + completed 10m wick); Engine 18 location context (interface + TODO) |
| `visit.js` | Part 2: visit start/end, approach side, first bar back |
| `zoneState.js` | Part 3: intact / swept / broken, rejection, session zone memory + defense counters |
| `structure.js` | the v5 price-action ladder (1m / 5m / 10m): HH/HL/LH/LL, closes, range, overlap, wicks, de-duplicated control, EMA10 travel (context) |
| `evidence.js` | Part 4: paths A/B/C candidates, arrival speed, chop, contested midline, rule 19 recognition, one fact ledger |
| `fibSiren.js` | fib + zone siren (R1): Engine 22 live fib targets (in-process) x owner zone; heads-up only |
| `decision.js` | Part 5: 2-cycle hold, cancels, fast flip, grade, Engine 22 context (interface), sirens |
| `entryChecks.js` | Part 6: entryOk blockers, entry timing (rule 25), room, too late |
| `engine3V7Config.js` | every threshold, each labelled OWNER_LOCKED / PRE_REGISTERED / OWNER_OPEN |
| `runEngine3V7.js` | orchestrator, spec §5 record + `reason`, store, health, kill switch |

## Spec rule → file / function
| # | Rule | File : function |
|---|---|---|
| 1 | Location from Engine 26, 15% band, 10m wicks | `location.js : readLocation, computeAlarm` |
| 2 | Out of zone and band = no call; reset on leaving | `visit.js : trackVisit` (visit ends); `decision.js : decide` (state keyed by visitId) |
| 3 | Re-entry = new visit; no direction on the first bar back | `visit.js : trackVisit / viewOf (firstBarBack)`; `decision.js : decide` |
| 4 | Intact / swept / broken (5m full body) | `zoneState.js : edgeEvents` |
| 5 | Broken: midline A++ against it off; intact again = close back inside + held retest | `zoneState.js : edgeEvents`; `evidence.js : buildEvidence (blocks.midlineOffBrokenAgainst)` |
| 6 | Sweep / short excursion closing back inside = rejection | `zoneState.js : edgeEvents (rejection)`; `evidence.js : buildEvidence (blocks.rejectedPush)` |
| 7 | Midline pullback / wick rejection that holds = A++ | `evidence.js : midlineHold`; `decision.js : baseGrade` |
| 8 | Repeated defense 3+ tests, failed defense resets (5m, 10m) | `zoneState.js : recordTests (defense counters)`; `evidence.js : buildEvidence (defenseAt)` |
| 9 | Momentum needs 2+ completed bars, never one 1m bar | `evidence.js : pathB` |
| 10 | Chop = NEUTRAL | `evidence.js : chopOf` |
| 11 | Paths A / B / C | `evidence.js : pathA, pathB, midlineHold, edgeRetest`; `decision.js : pick` |
| 12 | Hold 2 cycles; reversals through NEUTRAL | `decision.js : decide` (pending, cancel ends the evaluation) |
| 13 | Engine 22 Submicro context: GRADE ONLY (R1; chop no longer reads it) | `decision.js : normalizeEngine22Submicro, gradeFor, watchOf` |
| 14 | Conflict lowers the grade one step | `decision.js : gradeFor`, `finish` (`conflictAction`) |
| 15 | Half-zone rule with a 10m midline close (wait 10 min) | `entryChecks.js : checkEntry` |
| 16 | §2C no LONG into the top from below (mirror) | `entryChecks.js : checkEntry` |
| 17 | Room ≥ 1.5R, capitulation; trend = Engine 22 Submicro, grade only (R1) | `entryChecks.js : checkEntry`; `decision.js : gradeFor` |
| 18 | Completed bars only, no lookahead | `runEngine3V7.js : completedBars, aggregate10m`; every part filters `closeTimeMs <= now` |
| 19 | Fast approach + violent midline rejection | `evidence.js : reversal19`; `decision.js : decide` (cancel + fast flip) |
| 20 | Cancels = invalidation only; weakening downgrades / holds entry (R1 rule 7) | `decision.js : decide, weakeningOf`; `entryChecks.js : checkEntry` |
| 21 | Arrival is evidence (fast impulse ≠ reason) | `evidence.js : arrivalOf`, `buildEvidence (blocks.fastArrival)` |
| 22 | Too late = trade geometry only (R1; no EMA10 distance) | `entryChecks.js : checkEntry` |
| 23 | Zone memory for the session | `zoneState.js : recordTests, updateZoneState, memoryLine` |
| 24 | Sirens (`watch`) | `decision.js : watchOf` |
| 25 | Entry timing (2nd candle) | `entryChecks.js : entryTiming` |

## Interpretations to confirm (Lead / auditor / owner)
- Rule 12: a "cycle" is an evaluation with a new completed 1m bar; the direction is published on the 2nd cycle.
  A rule 19 fast flip publishes with the honest `heldCycles: 1` and `fastFlip: true` (Engine 6 decides).
- Rule 2: when live price is outside the zone and band the direction is WAIT and the call is CLEARED, even if
  Engine 26 still alarms on a completed 10m wick (the cleared call is shown as `heldView`). Coming back into the
  band in the same visit is treated like a new visit for calls: rule 3 patience and evidence newer than the exit.
  Zone memory is kept.
- Rule 20: two cancels beyond the spec list: opposite evidence that qualifies (needed for reversals) and a
  completed 5m close beyond the call's reaction anchor (the pivot extreme).
- Rule 7: the SHORT mirror (research flag on); the pivot is a completed 10m bar that reached the midline band
  from the trade side (an open or close exactly AT the midline = hold); among pivots the one that went deepest
  toward / through the midline wins and is the cancel anchor. Confirmed by a response bar (the next completed 5m or
  10m bar, moving away without touching the midline again) or by 3+ defended tests. Owner question: Sentinel/Lead
  asked for "the pivot must reach the midline itself"; that would drop the Nov 30 A++ (pullback held ~4.6 pts above
  the midline, inside the band), so the band reach is kept and the deepest pivot wins instead.
- Rule 15: applied only while price is in the wrong half (spec wording); B2 applied the 10m close to every SHORT.
- Rule 17: R uses the locked Strategy 1 stop (0.25% beyond the zone edge). Target = the next owner zone from
  the #506 alarm, its MIDLINE by default (Engine 26B T2/T3; owner-open, `roomTarget`); the near-edge (T1) room is
  reported too. Unknown target = not blocking. Capitulation (owner-open) = huge 5m bar closing outside zone + band;
  it rarely blocks on its own.
- Rule 19: needs a fast run INTO the rejection bar (1m bars just before its extreme, >= 80% of the zone width
  and >= 6 x the frozen pre-visit ATR), not just a fast visit start.
- Rule 21: arrival and the pre-visit ATRs are frozen at the visit start; a fast arrival blocks paths A/B in the
  arrival direction for the visit; chop, rule 6 and rule 21 never block path C.
- Rule 24: WATCH at 2 defended tests, SIREN at 3+ (Case 001 / P1); an Engine 22 wave end is added to the text only.
- Rule 25: the owner-rule entry and `ownerCaseStop` (Case 001: 7,440.25, owner-open) are informational.
  R is scored from the first price at/after the call (`entry.scoring`), never before it.
- Engine 22: a wave end counts from when Engine 22 published it (scenario `confirmedAtUtc` / card publish time /
  first cycle v7 saw it), aged from the card's own bar time when given (a reset or version bump never restarts
  it; first-seen times carry over a version change), for at most 6 h; a missing direction is UNKNOWN.
- Zone memory resets at the CME session open, 17:00 America/Chicago (16:00 AZ winter, 15:00 AZ summer). OWNER-OPEN.
- Zone memory (live fix #514): a test that closes exactly AT the level counts as a hold for the defenders (it did
  not close through); the next bar is a test from the side it came from. A bar that only opens at the level is a new
  test only if it pokes through by more than the touch tolerance. Owner question: confirm how a close exactly at
  the midline should count.
- No as-of price: the location alarm is UNKNOWN (adapter mode) and the visit is left unchanged (no start, no end).

## R1 (final revision, Dec 2; owner "program this" 15:18 AZ; issue #446)
1. **Path B** (`evidence.js : pathB, sustainedControl`). Fast arrival -> rejection stays rule 19 (no chase). Fast arrival
   -> sustained control: the rule 21 block lifts once the last 3 completed 1m bars hold beyond the midline inside the
   zone with higher lows + higher closes (mirror). Evidence: one strong completed 5m bar + the 2 distinct completed 1m
   bars after it, the 2nd closing beyond the 5m range (NEW progression), or an exceptional 2+ completed 1m run before
   the next 5m close with stronger values (`exceptional*`, owner-open switch). No pivot / pullback needed. A forming
   1m bar is `observation1m` only; one completed 1m bar is never a call.
2. **Engine 22 is grade only.** Chop has no Engine 22 input (`correctionChopMinDirectionChanges` removed). Rule 17
   trend = Engine 22 Submicro `trendDirection`: agree +1, disagree -1, unknown 0, never blocks, not stacked on a
   wave-end raise from the same fact. No other trend input (the 10m EMA slope is gone).
3. **v5 -> v7 coverage map** (below).
4. **Rule 7** (`decision.js : decide, weakeningOf`). Invalidation cancels: reaction anchor (5m close beyond), confirmed
   opposing zone break, failed breakout + reclaim (a confirmed 5m break in the call direction closed back inside; a
   wick sweep is not a breakout), 5m close back across the defended midline (rule 20), genuine opposing control
   (opposite path C reaction, or opposite path A/B with the observed 5m control on the other side), rule 19.
   Weakening: COMPRESSION, SLOWING_PROGRESS, OPPOSING_PRESSURE, PULLBACK, MIXED_EVIDENCE, CHOP, DEFENSE_WEAKENING
   -> 1 sign lowers the grade, 2+ hold entry (`WEAKENING_HOLD_ENTRY`). Published apart: `observedControl`,
   `directionalConviction`, `entryEligibility`, `openTradeDirection` (input only, `NOT_PROVIDED` until wired).
5. **Near-midline A++** (`evidence.js : midlineHold`): pivot distance as % of zone width (`nearMidlineMaxPctOfWidth`
   0.15, owner-open); NEAR needs a response bar (renewed control + failed opposing progress), never memory alone.
   Tagged `MIDLINE_EXACT` / `MIDLINE_NEAR` (`zoneLab.midlineTouch`, `midline.distancePctOfWidth`).
   **Contested midline** (Engine 3D "clean hold vs repeated cross"): 3+ in-visit 5m closes across it in 30 min, or
   both sides defended it this visit -> no midline path C and no midline siren.
6. **Rule 3 defense quality** (`zoneState.js : scoreTest`): RESEARCH HYPOTHESIS, values in config. Confidence 0.4 / 0.7
   / 1.0 over tests 1-3; from test 4 it holds while bounces stay strong and falls 0.34 per test showing
   SHRINKING_BOUNCE / LOWER_HIGHS_PRESSING / DEEPER_PENETRATION (a clearly bigger bounce offsets them). No decay by
   count; a close through resets; repeated defense (rule 8) needs confidence >= 0.5; a wearing-out level is WATCH.
7. **EMA10** is out of entry checks. Too late = R:R now vs the stop and target (rule 17's room); with no known target,
   a 1R run from the call. `entry.ema10.travel` (v5 travel: holds while 10m closes stay on the EMA10's trade side) is
   context only.
8. **Fib + zone siren** (`fibSiren.js`), see the file header. Record field `fibSiren` (ARMED / WATCH / SIREN / OFF).
   Engine 22 read in-process from the Submicro card; missing = OFF with `health: ENGINE22_FIB_UNAVAILABLE`.
9. **Siren filter (a)** (Reader study PR #517): no midline siren on a two-sided midline (`sirenSuppressTwoSidedMidline`,
   research / owner-open, default ON in shadow). Filter (b) (opposite-edge sweep) was WITHDRAWN by the Lead.
   **The siren's evidence so far is in-sample only (out of sample 0/5 on the case stop).**

## R1 Sentinel fixes (#519 review 7361365475)
1. Path B / A never qualify in a two-sided range: contested midline, heavily overlapping completed 5m bars, or
   the OTHER side had Path B within 30 min (`pathBOppositeLockoutMs`). Path B must hold beyond the midline BAND
   (15% of width, `pathBMinBeyondMidlinePctOfWidth`); this costs 5-8 min on a clean powerful move (8 at the 4-min
   cadence; still caught inside the zone with entry OK) and gives 0 Path B calls in Sentinel's swing-chop probes at every cadence.
2. Control after a fast arrival is judged on structure since the midline cross (every close beyond it, HL / HC
   on >= 60% of pairs, efficient leg) and LATCHED for the visit while price stays beyond the midline. A
   qualified Path B stays evidence (same fact ids) while it holds, so cadence between 5m boundaries cannot lose it.
3. Fib siren bounded both sides: below the band (or a kill level) before the 10m close = THROUGH: no siren, no
   grade. A card dated after `now` is never read (replay-safe).
4. PULLBACK and CHOP are one weakening family (same minutes): Case 001 short 2 is entry OK 08:01-08:10 again.
5. DEEPER_PENETRATION needs > 1 pt (`defensePenetrationTolPts`); DEFENSE_WEAKENING is read on the call's own
   timeframe (a 10m thesis is not weakened by a 5m reading). Short 1 stays A++ through its window.
6. An opposite defense of a zone EDGE is weakening unless the observed 5m control has flipped too.
7. Owner-marked B does not age out for the trend / label (`ownerWavePointsNoAge`, OWNER-OPEN); a count killed by a
   10m close ends it. The 6 h limit applies only to the "wave end at the zone" raise.
- Re-review (7361581210): (1) the "call into a B-wave extreme" downgrade applies only while the wave is still B, so
  a SHORT in the C leg is graded once; (2) balance -> breakout (`evidence.js : balanceBreakout`): 3+ completed 5m
  bars in a tight box (<= 20% of width), then a completed 5m close beyond it with a directional body that every
  1m close since holds: the two-sided gate and the fast-arrival block stop applying in that direction (they hold
  only while the balance lasts); (3) rule 3 root cause: the attackers' probes getting shallower
  (`SHALLOWER_PROBES`) is a strength sign that offsets the bounce signs, so Case 001's winning defense reads
  HOLDING on 5m and 10m. Research hypothesis until Zone Lab scores it.
- Re-review 2 (7361697952): the balance breakout lifts only the heavy-overlap gate, NEVER a contested midline; the
  box sits on one side of the midline or the break closes beyond the midline band; follow-through = a 2nd
  completed 5m close beyond the box, still holding; the box is carried on the call and a completed 1m close back
  into it cancels (`FAILED_BREAKOUT_BACK_IN_BOX_RULE7`); the 30 min other-side block (`momentumOppositeLockoutMs`)
  covers Path A and B. Chop blocks fresh qualification only: under chop, Path B evidence whose bars all closed
  before the chop window counts (same answer at any cadence). Rule 3: the attacker-probe TREND over the last 3
  steps decides SHALLOWER_PROBES (strength) vs CREEPING_DEEPER (weakening). Cost: after a failed LONG, a real
  SHORT within 30 min comes by path C (about 5 min later every minute in Sentinel's probe).
- `evidence.midline` (crosses, two-sided defense, contested) is published.
- FITTED near the fixtures, Zone Lab must score: `nearMidlineMaxPctOfWidth` 0.15 (P3 at ~0.12 / 0.13; 0.10 loses 2
  of 3) and `midlineContestedCrosses5m` 3 (2 loses Case 001 short 2).

## v5 -> v7 coverage map
Ladder: **1m** early recognition (Path B exceptional run, sustained control, observation) / **5m** mature structure,
control, weakening, zone breaks / **10m** broader structure, midline holds, zone memory, EMA10 travel (context).
Pre-registered v5 starting values (`config.structure`): momentum window 5 completed 5m bars, contact window 8,
directional closes >= 67% of pairs, structural progression >= 50% (HH or HL), range +-15% vs the prior average,
heavy overlap >= 60% / low <= 30%, control >= 55 with advantage >= 15, strong >= 75.

| v5 item | Timeframe | v7 file : function | Status |
|---|---|---|---|
| HH/HL (higher highs / higher lows) | 1m, 5m, 10m | `structure.js : pairFacts`, `structure.js : readStructure` (upProgress) -> `evidence.js : pathA`, `evidence.js : sustainedControl` | ported R1 (HH was missing) |
| LH/LL (lower highs / lower lows) | 1m, 5m, 10m | `structure.js : readStructure` (downProgress); SHORT = mirrored bars in `evidence.js : buildEvidence` | ported R1 |
| close progression | 1m, 5m | `structure.js : readStructure` (hc / lc vs directionalCloseShare); `evidence.js : pathB` | ported R1 |
| range expansion / contraction | 5m | `structure.js : readStructure` (rangeRatio, expansion, contraction) | ported R1 (was missing) |
| buyer/seller control | 5m (1m early) | `structure.js : readStructure` (control, family-capped), `structure.js : readLadder` (observedControl); used by `decision.js : decide` | ported R1, de-duplicated |
| weakening opposition | 5m | `structure.js : readStructure` (weakeningOpposition) | ported R1 (was missing) |
| compression / overlap | 1m, 5m | `structure.js : readStructure` (compression); `evidence.js : chopOf`; `decision.js : weakeningOf` | ported R1 |
| wick rejection | 5m, 10m | `structure.js : wickRejection`; `evidence.js : midlineHold`; `evidence.js : reversal19`; `zoneState.js : recordTests` | kept + ported |
| sweep / reclaim, failed breaks | 5m | `zoneState.js : edgeEvents` (swept / broken / reclaimed / rule 6 rejection); cancel in `decision.js : decide` | kept |
| reaction + follow-through | 1m, 5m, 10m | `evidence.js : midlineHold` (response bar), `evidence.js : pathB` (2 new 1m bars after the 5m bar), `evidence.js : edgeRetest` | kept + R1 |
| structural invalidation | 5m | `decision.js : decide` (cancels), `decision.js : weakeningOf` (not invalidation) | R1 split |
| conviction | 5m | `decision.js : finish` (directionalConviction), `structure.js : readStructure` (control.strong) | R1 (published apart from entry) |
| EMA10 travel (context only) | 10m | `structure.js : ema10Travel` -> `entryChecks.js : checkEntry` (entry.ema10) | ported R1, never an entry check |

Not ported on purpose: v5's additive overlapping score sums (reaction + bias + follow-through + contact + sequence
counted the same move several times) and the v5 departure / travel lifecycle that kept a stale entry alive.

## R1 interpretations to confirm (Lead / Engine 3D / owner)
- Persistence vs confirmation: `heldCycles` still counts new completed 1m bars the call survived (owner rule 12,
  Case 001 timing unchanged); `confirmations` counts distinct evidence facts and never grows on repeats.
- "Genuine opposing control" includes an opposite path C reaction (defense / response bar / rule 19 hold).
- Rule 17 trend reading of the card: after a known B the trend is the C leg (DOWN); in a B wave it is unknown.
  At / inside the fib-siren band of the corrective leg's targets (count not killed), the grading trend is the NEXT
  wave (after C down -> W5 UP; spec rule 13): a LONG there is graded up, a SHORT down. Elsewhere in C, C's direction.
- The card's B high ages out after 6 h (`engine22WaveEndMaxAgeMs`), so late in the session the card alone may give
  no trend outside the band.
- Fib siren bands: band 1 = the first qualifying target +- 3 pts; after a completed 10m close through it, band 2 =
  the remaining in-zone targets merged (gives tonight's 7,342.75-7,361). `mergeLaterTargets` can split them.
- Fast-arrival "sustained control" uses 3 completed 1m bars (pre-registered).
