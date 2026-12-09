# Engine 3 v7 (SHADOW)

Contract: `docs/engines/ENGINE3_REBUILD_SPEC.md`. Issue #511. Shadow only: published as
`confluence.context.reaction.engine3V7`; nothing reads it; live v5, Engines 4/6/8 unchanged.
Kill switch `ENGINE3_V7_SHADOW_ENABLED=no`. Go-live switch (default OFF): `ENGINE3_V7_LIVE_ENABLED=yes` makes v7 drive
Engine 6 PAPER permission via `logic/engine6/engine3V7LiveGate.js` (see `docs/engines/ENGINE3.md`); with it OFF nothing reads v7.
The record's `call` block (`candidateId`, `evidenceBarCloseAt`, `evidenceTf`, `publishedAt`) is frozen when a call is made; the switch uses it. State file `ENGINE3_V7_STATE_FILE`
(default `/var/data/replay/engine3/engine3-v7-shadow-es.json`). No runtime import of v5/v6.

**Read order (R5, owner §11, standing design):** before any part runs, v7 reads (1) the Engine 22 Submicro card, (2) Engine 26
location, (3) Engine 18 liquidity, (4) price action, (5) Engine 4 v8 (record only), all through `context.js`. See "R5" below.

Order each cycle (`runEngine3V7.js`): Location → Visit → Zone memory → Evidence → Decision → Entry checks.
A later part can only stop or downgrade a call.

| File | Job |
|---|---|
| `location.js` | Part 1: Engine 26 alarm (V2 `locationAlarm` from #506 when present, else the candidate zone + near-zone buffer max(20%, 2 pts) on the APPROACH side only + completed 10m wick; approach side from the active visit, else completed 10m closes (B1 rule), UNKNOWN = no buffer); Engine 18 location context (interface + TODO) |
| `visit.js` | Part 2: visit start/end, approach side, first bar back |
| `zoneState.js` | Part 3: session zone memory + defense counters (0.5 pt hold band), 10m midline bias + flip, sweeps as evidence (R2: no intact / swept / broken) |
| `structure.js` | the v5 price-action ladder (1m / 5m / 10m): HH/HL/LH/LL, closes, range, overlap, wicks, de-duplicated control, EMA10 travel (context) |
| `evidence.js` | Part 4: paths A/B/C candidates, per-approach arrival, chop + midline chop, midline bias / forbidden side / contested, rule 19 recognition, one fact ledger |
| `fibSiren.js` | fib + zone siren (R1): Engine 22 live fib targets (in-process) x owner zone; heads-up only |
| `midlineR4.js` | R4 owner midline rules: zone episode bars, held 10m midline break, midline owner, sweep -> midline hold, fib-band reclaim |
| `stableGo.js` | Stable GO (rulebook P14, owner Dec 8): a GO stays on until a held 10m break against it, an Engine 22 kill against it, an opposite call or `go.maxMinutes` with no fill; order-side fields (switch `ENGINE3_V7_STABLE_GO_ENABLED`, default OFF) |
| `midlineAcceptance.js` | Midline acceptance (owner Dec 7): 10m closes in a row on one side of the midline = owner; held 10m break hands it over (switch `ENGINE3_V7_ACCEPTANCE_ENABLED`, default OFF) |
| `decision.js` | Part 5: 2-cycle hold, cancels, fast flip, grade, Engine 22 context (interface), sirens |
| `entryChecks.js` | Part 6: entryOk blockers, entry timing (rule 25), room, too late |
| `context.js` | R5 read order: the ONLY file that reads other engines; publishes `context` |
| `sourceEngine22.js` | Engine 22 readers: Submicro card (R5), legacy `normalizeEngine22Submicro` / `normalizeEngine22Fib` (moved unchanged) |
| `sourceEngine18.js` | Engine 18 readers: liquidity at the midline / edges (R5), legacy `readEngine18Context` (moved unchanged) |
| `confluence.js` | R5 generic level confluence (Submicro x zone x Engine 18) -> the siren when the C-target siren has no data |
| `preOpenBrief.js` | pre-open brief (Dec 6): capture at the close, brief at 15:45 AZ, carry / guards at the reopen (switch, default OFF) |
| `engine3V7Config.js` | every threshold, each labelled OWNER_LOCKED / PRE_REGISTERED / OWNER_OPEN |
| `runEngine3V7.js` | orchestrator, spec §5 record + `reason`, store, health, kill switch |

## Spec rule → file / function
| # | Rule | File : function |
|---|---|---|
| 1 | Location from Engine 26, approach-side buffer max(20%, 2 pts), 10m wicks | `location.js : readLocation, computeAlarm, resolveApproachSide`; `zoneBuffer.js : inZoneOrApproachBand` |
| 2 | Out of zone and band = no call (WAIT on live price); visit ends when live price is outside AND the last 2 completed 1m closes are outside (R2) | `visit.js : trackVisit` (`exitConfirmBars1m`, `outsideUnconfirmed`); `decision.js : decide` (OUTSIDE_BAND_UNCONFIRMED WAIT, state keyed by visitId) |
| 3 | Re-entry = new visit; no direction on the first bar back | `visit.js : trackVisit / viewOf (firstBarBack)`; `decision.js : decide` |
| 4 | Arrival per approach, from the approach-side extreme, 30 min max; reason names the side (R2) | `evidence.js : arrivalOf, buildEvidence (approachKey)`; `decision.js : decide` (FAST_ARRIVAL_UP_NO_LONG / FAST_ARRIVAL_DOWN_NO_SHORT) |
| 5 | Removed (owner R2): no zone-broken concept, no BREAK_RETEST | — |
| 6 | Sweep closing back inside = evidence for the defenders only (R2: no rejected-push block) | `zoneState.js : edgeEvents (lastSweep)` |
| 7 | Midline memory decides direction: 10m 3+ defences = bias; next hold/rejection bar = the call (MIDLINE_BIAS_DEFENSE / MIDLINE_HOLD, A++); opposite side forbidden until a 10m close beyond the band + the next 10m bar holds (R2) | `zoneState.js : updateBias`; `evidence.js : buildEvidence (midline, blocks.forbiddenByMidlineBias)`, `midlineHold`; `decision.js : baseGrade` |
| 8 | Repeated defense 3+ tests, failed defense resets (5m, 10m) | `zoneState.js : recordTests (defense counters)`; `evidence.js : buildEvidence (defenseAt)` |
| 9 | Momentum needs 2+ completed bars, never one 1m bar | `evidence.js : pathB` |
| 10 | Chop = NEUTRAL; midline chop (3+ 5m crosses beyond the band in 12 bars) = no new path, no entry (R2) | `evidence.js : chopOf, buildEvidence (midline.chop5m)`; `entryChecks.js : checkEntry (MIDLINE_CHOP_NO_ENTRY)` |
| 11 | Paths A / B / C | `evidence.js : pathA, pathB, midlineHold, edgeRetest`; `decision.js : pick` |
| 12 | Hold 2 cycles; reversals through NEUTRAL; a candidate that crosses the midline band against itself during the hold restarts (R2) | `decision.js : decide` (pending, CANDIDATE_CROSSED_MIDLINE_DURING_HOLD_RULE12) |
| 13 | Engine 22 Submicro context: GRADE ONLY (R1; chop no longer reads it) | `sourceEngine22.js : normalizeEngine22Submicro`; `decision.js : gradeFor, watchOf` |
| 14 | Conflict lowers the grade one step | `decision.js : gradeFor`, `finish` (`conflictAction`) |
| 15 | Half-zone rule with a 10m midline close (wait 10 min) | `entryChecks.js : checkEntry` |
| 16 | §2C no LONG into the top from below (mirror) | `entryChecks.js : checkEntry` |
| 17 | Room ≥ 1.5R (mode switch CURRENT / MIDLINE / OFF, Dec 7); trend = Engine 22 Submicro, grade only (R1); capitulation block removed (R2) | `entryChecks.js : checkEntry`; `decision.js : gradeFor` |
| 18 | Completed bars only, no lookahead | `runEngine3V7.js : completedBars, aggregate10m`; every part filters `closeTimeMs <= now` |
| 19 | Fast approach + violent midline rejection: strengthens the defenders, never blocks (R2) | `evidence.js : reversal19`; `decision.js : decide` (cancel + fast flip) |
| 20 | Cancels = invalidation only (midline close beyond the band, reaction anchor, genuine opposing control, rule 19; R2: no zone-break cancel); weakening downgrades / holds entry (R1 rule 7) | `decision.js : decide, weakeningOf`; `entryChecks.js : checkEntry` |
| 21 | Arrival is evidence (fast impulse ≠ reason) | `evidence.js : arrivalOf`, `buildEvidence (blocks.fastArrival)` |
| 22 | Too late = trade geometry only (R1; no EMA10 distance) | `entryChecks.js : checkEntry` |
| 23 | Zone memory for the session; ±0.5 pt hold band (a close within it or AT the level = a hold for the defenders); contested only after a 10m flip (R2) | `zoneState.js : recordTests, updateBias, updateZoneState, memoryLine`; `evidence.js : buildEvidence (midline.contested)` |
| 24 | Sirens (`watch`) | `decision.js : watchOf` |
| 25 | Entry timing (2nd candle) | `entryChecks.js : entryTiming` |

## Interpretations to confirm (Lead / auditor / owner)
- Rule 12: a "cycle" is an evaluation with a new completed 1m bar; the direction is published on the 2nd cycle.
  A rule 19 fast flip publishes with the honest `heldCycles: 1` and `fastFlip: true` (Engine 6 decides).
- Rule 2 (R2): when live price is outside the zone and band the direction is WAIT at once (`OUTSIDE_BAND_UNCONFIRMED`,
  the call shown as `heldView`, state kept); once the last 2 completed 1m closes are also outside, the visit ends
  (a 1-bar poke does not lose the pivot). Coming back is a new visit: rule 3 patience, a new approach, fresh evidence.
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
| sweep (evidence only) | 5m | `zoneState.js : edgeEvents` (lastSweep, defenders) | R2: broken / reclaimed / rejection states and their cancels removed (owner) |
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

## R2 (owner order, Dec 2) — what changed and what to confirm
- Removed: intact / swept / broken zone states, rule 5, BREAK_RETEST, the rule 6 rejected-push block, the zone-break
  and failed-breakout cancels, `CAPITULATION_SPIKE_ENDS_ENTRIES`, the R1 5m-cross "contested" read.
- Midline memory decides direction (10m, 3+ defences, opposite side forbidden until a held 10m flip); hold band 0.5 pt;
  contested only within 60 min after a 10m flip (pre-registered); arrival per approach (30 min); live visit end.
- Builder interpretations (Lead / owner to confirm): midline chop = 3+ 5m crosses beyond the band in 12 bars blocks
  new paths and entries (replaces the R1 5m contested read, which the owner order removed; without it the chop probes
  made dozens of calls); visit exit needs 2 completed 1m closes outside (accepted by the Lead); a path response bar
  with an EQUAL low is a held retest (Nov 30 pullback 2 on real bars); a rule 12 candidate that crosses the midline
  band against itself during the hold restarts; the approach is measured from the approach-side extreme.
- Known cost: the first leg of a swing chop can still be called at 1m / 4m cadence before the range shows (then
  cancelled by rule 20, no entry once the midline chop read fires). Dec 1 top-edge retests that R1 caught via
  BREAK_RETEST are mostly not called now.

## R3 (owner rules, Dec 2 night; Project doc `claude/ENGINE3_R3_QUEUE.md`)
- Rule 1, momentum into an untested midline: `decision.js : decide` (`untestedMidline` set at the call when no defended
  midline test exists this visit; cancel `FIRST_MIDLINE_REJECTION_R3` on the first 5m/10m midline test defended by the
  other side; the direction stays off (`midlineRejectedDir`) until a 10m close beyond the band holds; a held 10m close
  beyond the band before the rejection keeps the call).
- Rule 2, A++ GO: `evidence.js : buildEvidence` (`WAVE_END_REJECTION`, path C, needs the published Engine 22 wave end
  within `waveEndNearMidlinePctOfWidth` (0.25, OWNER_OPEN) of the midline + a defended midline test from the defenders'
  side + no 5m close beyond the band since + price on the defenders' side; anchor = the deepest defended pivot);
  `decision.js : baseGrade` (WAVE_END_REJECTION = A++; MIDLINE_HOLD confirmed by repeated defense, REPEATED_DEFENSE and
  MIDLINE_BIAS_DEFENSE = A; MIDLINE_HOLD with a response bar stays A++, Nov 30 P3). The rule 13 wave-end raise still
  lifts an A midline call to A++ when Engine 22 knows the wave end.
- Interpretations to confirm: "tested" = a DEFENDED midline test (a break-through is not a test); the 2nd seller candle
  of the A path is the existing rule 25 entry timing; GO still needs the rule 12 2-cycle hold.
- Sentinel #536 fixes:
  1. Publish time (no replay lookahead): `sourceEngine22.js : normalizeEngine22Submicro` marks each wave end
     `publishTimeKnown` / `knownAtSource`. A wave end with no Engine 22 publish time (only "first seen by v7") is kept
     for display, flagged `WAVE_END_UNKNOWN_PUBLISH_TIME`, and never gives the A++ GO, the rule 13 raise, or a rule 17
     trend raise derived from it (`gradeFromWaveEnd: false`). Only a real publish / known-at time <= now does
     (`waveEndUsableForGrade`). Note: the live card's `w4BHigh` carries no `publishFromUtc` today, so live A++ GO from the
     in-process card stays off until Engine 22 publishes that time.
  2. Corrective only: `isCorrectiveWaveEnd` (config `decision.engine22CorrectiveWaveEndLabels` = B, C, 2, 4; labels
     normalized, e.g. "(b)", "W4"). An impulse end (1, 3, 5) or a missing label gives no A++ GO and no wave-end raise.
     The next direction must be published (no guess from the side of the midline).
  3. Rule 1 same-cycle order: a held 10m close (confirmed by the 2nd 10m close) and a rejection first seen in one cycle
     are ordered by bar close time; the earlier wins, a tie = the rejection.

## R4 (owner midline rules, Dec 3; rules doc §4 / §10, OWNER-LOCKED; issue #446)
v7 is LIVE for Engine 6 PAPER since 07:55 AZ Dec 3 (`ENGINE3_V7_LIVE_ENABLED`). Every rule has its own switch in
`engine3V7Config.js` (`r4`) (Zone Lab can replay with any rule off). State version unchanged (no cold start on deploy);
records carry `revision: "R4"`. Fixes three misses (Zone Lab #446 comments 7379228612, 7369432488; owner live Dec 3).
| # | Rule | Code | Miss |
|---|---|---|---|
| 1 | Held 10m midline break = that side's call (path C `MIDLINE_10M_BREAK_HELD`, tf 10m, `firstTarget` = zone edge). Break = a completed 10m close beyond the 0.5 pt hold band, the 10m close before it not beyond; held = the next completed 10m close is also beyond the band (a close inside the band = the defenders holding, as R3). Stands until a later 10m close back across. A NEW call only while the hold bar is the latest completed 10m bar (fresh); its evidence time is the hold bar's close; a break whose call was cancelled never calls again (`cancelledBreaks`); no new call once a completed 1m bar reached the target. | `midlineR4.js : heldBreakLong`; `evidence.js : buildEvidence` | A |
| 2 | While the held break on the call's side stands: only a completed 10m close back across cancels (`MIDLINE_10M_CLOSE_BACK_ACROSS_R4`). Not used meanwhile: rule 20a 5m close across, reaction anchor / fib floor, R3 untested-midline rejection, 1m box, the rule 12 "crossed the midline during the hold" restart. | `decision.js : decide` (`tenOnly`, `tenOnlyPending`) | A |
| 3 | The 5m midline-chop count restarts after the latest STANDING held break's confirming 10m close (also clears `MIDLINE_CHOP_NO_ENTRY`). | `evidence.js : crossesUpTo`, `midline.chopResetAfterMs` | A |
| 4 | Siren SIREN (now or earlier this visit, latched in `frozen.siren`; cleared when Engine 22 kills the count or a completed 5m close goes beyond the latched band floor / ceiling), frozen on the call (`sirenAtCall`) only when price was in the band or on its approach side at the call, in the call's turn direction: no anchor cancel; a killed count removes it; cancel on a completed 5m close below band low - `fibBandFloorTolPts` (3, the siren's own tolerance) for LONG / above band high + 3 for SHORT (`FIB_BAND_FLOOR_BROKEN_RULE20_R4`); a 5m control read alone is not opposing control there. | `decision.js : decide` (`sirenGuard`) | B |
| 5 | Fib-band reclaim GO: siren latched for this turn, a completed 5m bar trades inside the zone and the band (low < top, low <= band high) and closes back above the zone top (mirror) = path C `FIB_BAND_RECLAIM` (level TOP; counts as renewed control against an opposite call). Dropped after a 5m close below the floor; after the GO a completed 5m close back inside the zone cancels it (`FIB_BAND_RECLAIM_FAILED_R4`, switch `fibReclaimFailOnCloseInside`, OWNER_OPEN). | `midlineR4.js : fibReclaimLong` | B |
| 6 | Midline owner beats the edge: buyers own the midline while price is above it and, since the last completed 5m/10m close below the hold band, >= 1 pullback into the midline band (15% of width) came back after price got away, every one held (or a held 10m break stands). Then SHORT evidence AT THE TOP (repeated defense / edge) is removed (`blocks.SHORT.farEdgeDefenseIsTarget`) and the top siren is marked `targetOfMidlineOwner` / `notEvidence`. Mirror for sellers / the bottom. | `midlineR4.js : midlineOwnerLong`; `evidence.js` (filter); `decision.js : watchOf` | C |
| 7 | Bottom sweep (a 5m/10m bar after a close inside wicks below the bottom and closes back inside), climb above the hold band, price gets away from the midline band, the FIRST pullback into the midline band from above that holds, then the 2nd candle: qualifies once the candles before the owner's 2nd candle completed (the pullback bar counts as the 1st if green, as rule 25) = path C `SWEEP_MIDLINE_HOLD` (10m first, else 5m). Fresh only: the go candle closed within `sweepMidlineHoldMaxAge10mBars` (3) 10m bars of now. Reads the zone episode, so a late visit start still sees the sweep. | `midlineR4.js : sweepMidlineHoldLong, episodeBars` | C |
Zone episode (rules 1, 6, 7): completed 5m/10m bars from the later of the session open, visit start - 240 min
(`r4.episodeLookbackMs`) and the last completed 10m close outside zone + buffer (both sides) before the visit; never later
than the visit start. Rule 1 is the background call: any other path of the same direction tags the signal first.

R4 interpretations to confirm (Lead / owner):
- Rule 2 keeps genuine opposing control (rule 7) and rule 19 as cancels while the break stands (needed for the Sentinel
  #519 / R2 sweep regressions); the owner's words ("only a 10m close") would drop them too.
- Rule 1 / 3: a held break that comes out of an already established 5m midline chop (3+ crosses at its confirming close)
  is published (`midline.heldBreakInChop`) but gives no call, no chop reset and no 10m-only cancel (Sentinel #519-1 swing
  chop fixture).
- Sentinel #549 fixes (F1-F5 + minor): rule 1 / 7 freshness, no re-call of a cancelled break, siren memory scope, "held"
  = beyond the band (same as R3 `decision.js` untested-midline check), failed reclaim, chop reset only while standing.
  With every R4 switch off the record equals main (11,452 synthetic evaluations, all v7 + R4 fixtures, mirrors, 1m and
  3-min cadence).
- Rule 6 is narrow: only the far-EDGE defense stops being evidence. A broad reading (no SHORT evidence at all while buyers
  hold the midline) also drops path A SHORTs in the top half, but it moves the existing Nov 25 +401 regression by one
  minute, so it was not taken. Rule 15 still blocks such SHORT entries.
- Rule 7 "then the 2nd candle": the call is ready when the owner's 2nd candle starts (entry on it, rule 25), plus the
  rule 12 hold. Grade A by default (A++ only through the existing Engine 22 raises).
- Rule 4: the siren latch covers "is or was SIREN in this visit"; the floor is the latest SIREN band low - 3 pts.
- Not done (Zone Lab fix (d)): rule 16 still blocks a §10 SHORT near the bottom edge it targets.

## R5 (owner §11 "Submicro first", Dec 3 19:49 / 19:54 / 19:55 AZ; draft PR, switch default OFF)
Switch: `config.r5.enabled` / `args.r5Enabled`; the snapshot sets it from `ENGINE3_V7_READ_ORDER_ENABLED` (yes/true/on/1).
OFF = the R4 record byte for byte (main-vs-branch replay: 6,673 synthetic evaluations, output and state identical).
1. **Read order** (`context.js : readEngine22Step, readEngine18Step, readEngine4Step, buildContextRecord`). Step 1 runs
   first in `core`. Every source: `{ step, source, read, reasonIfNot, ageMs, data, text }`; missing / stale = "not read".
   Published as `context` (read order, each source, the agreeing levels, `lookedAt` lines for the Trader View) plus
   `engine22.submicroCard` and `engine18.liquidity`; the `reason` ends with `[Submicro ...; <siren text>; Engine 18 not read]`.
2. **Submicro card** (`sourceEngine22.js : readSubmicroCard`): source = the object the dashboard card is drawn from
   (`currentWavelength.ownerNov29LowerDegree.submicro`). Generic on wave label + direction (W2 / W4 / W3 / W5 / A / B / C).
   Wave start = the end of its origin leg (owner bar time), else the card publish time; invalidation = hard limit / kill /
   structural reference, checked on completed 10m closes since the wave start; Engine 22's own "count invalid / alternate
   proposed" also cancels. Touch = card TOUCHED with a touch time <= now. Publish times only as Engine 22 wrote them
   (the W1 points carry none today: published as null).
3. **Engine 18 liquidity** (`sourceEngine18.js : readEngine18Liquidity`): the zone-feed file the snapshot reads each cycle
   (`latest.json`; the collector now also keeps the Zone Watcher cards `negZones`: size class + edge votes). Same zone
   (±0.5 pt), max `r5.engine18MaxAgeMs` (150 s) old, fails closed. The legacy rule 14 input (`engine18Record`) is unchanged
   and still not wired: Engine 18 does not move the grade or the entry checks in R5 (framing only).
4. **Generic confluence** (`confluence.js : levelList, buildConfluence, confluenceSiren`): see the file header. Tonight:
   0.618 7,361.5 = zone top 7,364.25 (2 sources); 0.786 7,342.5 = midline 7,344.75 = Engine 18 BIG bids (3 sources).
   The confluence siren replaces the C-target siren only when Engine 22 publishes no C targets (`normalizeEngine22Fib`
   unavailable), so the W4 shape keeps its R4 behaviour. Its `reclaimLine` (the agreeing level's far side) generalises the
   R4 rule 5 reclaim: at the top band it is the zone top (unchanged); at the midline it is the midline (a completed 5m bar
   that trades into the band and closes back above the midline; failed on a 5m close back below it).
5. **Grade:** one step up (rule 13/17 turn) while the confluence is SIREN now or latched this visit, only with the card's
   publish time <= now (`r5.gradeNeedsPublishTime`); otherwise grade A at most from it. Engine 22 never calls.
6. **Engine 4 v8** publishes the same card at `submicroContext.card` (switch ON only); its verdict does not read it.

R5 interpretations to confirm (Lead / owner):
- Engine 26 zone levels and Engine 18 levels sit at the same owner prices; they count as separate sources because Engine
  18's vote is the independent part (size / defense). With `r5.confluenceRequireSubmicroLevel` (default ON) a zone +
  Engine 18 agreement alone never turns the siren on; the Submicro card gives the side.
- Engine 18 BIG = the zone's Zone Watcher size class, attached to the midline only (as the chart labels it).
- Engine 18 FAILING / BROKEN at the active level cancels the expectation for the visit while it lasts (no move to the
  next level).
- A grade raise latched for the visit (cleared by the 10m kill or a 5m close beyond the band) also gives a SHORT in that
  visit one step down (rule 17 disagree).
- Known (not R5): on the midline fixture v7's path A SHORT evidence still conflicts for ~4 min after the midline reclaim
  (NEUTRAL "LONG and SHORT evidence"); with the switch OFF that SHORT is published (20:12-20:14).

## R6 (Dec 3 evening; draft PR, switch `ENGINE3_V7_R6_ENABLED`, default OFF, needs R5)
Switch: `config.r6.enabled` / `args.r6Enabled`; the snapshot sets it from `ENGINE3_V7_R6_ENABLED` (yes/true/on/1).
OFF = the R5 record byte for byte (main-vs-branch replay, every R6 input present: 4,276 synthetic evaluations, identical hash).
1. **Engine 18 inZone** (`sourceEngine18.js : readEngine18InZone`, through `context.js : readEngine18Step`). Read order step 3
   reads `engine18.inZone.v1` first: in-process `engine18ZoneRead.inZone`, then the zone-feed API object (what
   `GET /api/v1/engine18/zone-feed` serves, built in-process by the snapshot, no network). Fails closed: missing, stale
   (> 150 s), health not ok, other zone, other / unknown contract (vs `resolveBarContractV1`), unknown schema. Absent / other
   zone = the R5 zone card is the fallback; a stale / other-contract feed fails the card too (same file).
   Liquidity-map levels inside zone + buffer (BUY FLOOR / POC / VAH / VAL for a LONG turn, SELL WALL / POC / VAH / VAL for a
   SHORT) join `confluence.js : levelList`; a cluster also takes the levels within the zone buffer of its Submicro level.
   Only a DEFENDED (or held, no-vote) Engine 18 level counts as an agreeing source; POC / VAH / VAL without a vote and
   UNDEFENDED / ACCUMULATION floors are shown in the cluster, not counted (Submicro 7,333 + POC 7,333 = no cluster).
   inZone FAILING / BROKEN votes and levels cancel there (R5 rule). The 1m tag is evidence only: `engine18Alert`
   WATCH / AT_RISK (never a trigger, never cancels); `engine18Shadow` = what v7 would have said on SHADOW_EARLY_* (no effect).
   `barSoFar` is never read.
2. **Midline chop** (owner §10 core principle; Sentinel #590; `context.js : midlineDefenseRead`, `entryChecks.js`), setting
   `r6.chopMode` (OWNER_OPEN, default **"A"**: R6 on does not change the chop rule):
   - A = rule 10 as before (chop blocks entry until the held-break reset / the crosses age out);
   - B = chop is a caution + grade one step down (A++ -> A, A -> B) while the midline is INDEPENDENTLY defended for the call;
   - C = after the chop, entry once ONE completed 10m close is beyond the midline hold band in the call's direction since the
     last 5m cross against it, with >= 2 independent sources agreeing (Engine 18 defence, v7 held tests, Submicro side); grade down.
   Independent proof = Engine 18 midline DEFENDED with its current holder = that side, Engine 18 zone card midline DEFENDED for
   that side, or >= 3 held midline tests for that side (Engine 18 holder or v7 5m / 10m tests). v7's 10m bias / midline owner
   alone is not proof. B / C keep the block when Engine 18 is not read, shows the other side holding, or on failure proof:
   v7 held 10m break against, a BROKEN midline from EITHER Engine 18 source, DEFENSE_FAILING at the midline 2 straight minutes.
3. **Engine 22 publish times** (`sourceEngine22.js : readSubmicroCard`, r6): `publishedAtUtc`, per point `publishedAtUtc` /
   `printedAtUtc`, per level `touchedAtUtc`, `waveEnd { status, publishedAtUtc }`, `summary`, `expectedNext`. CANDIDATE =
   siren only (no raise); CONFIRMED with a publish time <= now = A++ eligible; an A++ from the confluence turn drops to A when
   the wave end was published after the call's evidence bar close. Missing times stay null.
4. **Neutral visit** (`runEngine3V7.js : neutralVisitOf`): `confluence.context.visit = { engine26VisitId, visitId (same value),
   zoneId, zoneLow, zoneHigh, startedAt, bufferSide, source: "engine3.v7" }`, outside the v7 record, published only when
   R5 and R6 are both on. Engine 18 and Engine 4 read
   `engine26VisitId` (agreed with the Engine 4 Lead, Dec 3 21:47 AZ).
5. **Strict Engine 18 votes** (`sourceEngine18.js : strictVote`, r6): only DEFENDED / UNDEFENDED / FAILING / BROKEN /
   ACCUMULATION are read; anything else (e.g. DISTRIBUTION_RECLAIMED, missing) = that level NOT_READ (fail closed: neither
   support nor cancel). Big bids / offers (the "hard to break" confluence) only for size class BIG / HUGE with a DEFENDED vote.
6. **One shared Submicro reader**: `sourceEngine22.js : readEngine22SubmicroCard` (= `readSubmicroCard`, contract
   `engine3.v7.submicroCard.v1`). Engine 4 v8 uses it for its R5 card; its `submicroContext` (`engine4/v8/context.js`) still
   uses `normalizeEngine22Submicro` — the Engine 4 Lead switches it (Engine 3 does not edit Engine 4 files).
Flag (no change): the pre-visit ATR14 baselines (`evidence.js : atrBefore`, frozen at the visit start) include the drop
into the zone. Synthetic climax (calm 1m bars of 1 pt, then a 40-pt drop in 12 min): ATR1 1.00 -> 3.38. Thresholds
for the whole visit scale with it: fast arrival net 6 -> 20.3 pts (bar 3 -> 10.1), chop max net 0.75 -> 2.54, exceptional
run 3 -> 10.1, plus path A / B (ATR5) and rule 19 min run. 20-pt drop: ATR1 1.95 (net needed 11.7). Same inflation as
Engine 4's 20-bar volume median. Zone memory uses session medians of range / volume (less sensitive).
Open: rule 20 still cancels a call on a 5m close back across the midline (seen in the chop fixture 20:25); the §10 principle
may want that to be a grade cut too — owner decision, not changed here.

## Rule 17 room check mode (owner Dec 7 2026; draft PR #671, `ENGINE3_V7_ROOM_CHECK_MODE`, default `CURRENT`)
- Today rule 17 measures from the current price: reward = price -> next zone's midline, risk = price -> Strategy 1 stop.
  A call confirmed a few points past the midline is blocked (Dec 6 16:11 LONG @ 7,311.5 = 0.69R).
- One mode switch (config `entry.roomCheckMode`, OWNER_LOCKED; env `ENGINE3_V7_ROOM_CHECK_MODE`, unknown value = CURRENT;
  alias `ENGINE3_V7_ROOM_MIDLINE_ENABLED=yes` = MIDLINE, the mode var wins). Code: `entryChecks.js : checkEntry`
  (arg `roomMode`), env read only by `runEngine3V7Cycle` (`args.roomCheckMode` wins); the snapshot is not changed.
  - **CURRENT** (default): rule 17 / 22 exactly as before (blockers and tooLate identical to main; the record gains
    `entry.room.midlineToMidline`).
  - **MIDLINE**: reward = this zone's midline -> the next zone's midline (call direction), risk = this zone's midline ->
    the same Strategy 1 stop (0.25% beyond the far drawn edge). Block below `minRoomR` 1.5 (same code
    `ROOM_TO_TARGET_BELOW_1_5R`, text "room xR midline→midline"). `room.rule17Basis = "MIDLINE_TO_MIDLINE"`.
  - **OFF** (owner 17:35 AZ: "remove the room block, I am just trading zone to zone"): rule 17 never blocks.
    `room.rule17Basis = "OFF_NOT_BLOCKING"`, `room.currentWouldBlock` = what CURRENT would have said.
- Every mode records both R values: `entry.room.roomR` (current price) and `entry.room.midlineToMidline`
  `{ mode, fromMidline, toMidline, rewardPts, riskPts, roomR, wouldBlock }`. Same next zone in all modes (Engine 26
  nearestAbove / nearestBelow beyond price; unknown = not blocking). The Trader View "Room" line
  ("0.69R from price · 1.73R midline→midline · room check off (zone to zone)") is display-only PR #676 (the
  Trader View CI guard does not allow engine and Trader View files in one PR).
- **Rule 22 in MIDLINE and OFF keeps the chase guard:** it blocks `TOO_LATE` when price has run `tooLateR` (1.0R, vs
  the Strategy 1 stop) from the call price, target known or not (the measure it already used with no known target).
  `tooLate.rrNow` = current-price R and `tooLate.rrNowBelowMinRoomR` are recorded for reference.
- Rule 16, the leave-the-zone reset, the stop and targets (§12) are unchanged in every mode.

## Midline acceptance (owner Dec 7 2026 19:22 AZ; switch `ENGINE3_V7_ACCEPTANCE_ENABLED`, default OFF)
Owner §10: "Who holds the midline owns the zone ... The other side wins only on a completed 10m close beyond the midline
that the next 10m bar holds." Before this, ownership came only from defended TESTS (10m bias), so price that sat on one
side all day without testing the midline (Dec 7, 7,186-7,226) read "midline: no owner yet" and v7 called SHORT on the
sellers' rejections of the zone top.
- **Rule A (`midlineAcceptance.js : readAcceptance`):** completed 10m closes of the zone episode (`midlineR4.episodeBars`:
  the visit, never past a 10m close outside the zone + buffer or the session open). A close within the 0.5 pt hold band
  counts for the side that has been holding (run side, else owner, else nothing); a close beyond the band on the other side
  breaks the run. `acceptance.acceptanceBars10m` (6, PRE_REGISTERED) in a row = that side owns the midline (`ACCEPTANCE`).
  Ownership then stands until a held 10m break against it (close beyond the band + the next 10m close also beyond), which
  hands it to the other side (`HELD_10M_BREAK`). One close against = `flipPending`.
- **Merge with defended tests:** the 10m bias (3+ defences) stays the owner when it exists; acceptance acts only without
  one or when it agrees.
- **Call:** path C `MIDLINE_ACCEPTANCE` (tf 10m, level MIDLINE, anchor = midline) while price is on the owner's side
  (hold band counts). Evidence time = the latest 10m close of the run (one new fact per 10m bar). Not blocked by arrival /
  chop / contested; background tag like the held break (another path of the same side tags the call first). Grade A
  (`baseGrade`); A++ only with the existing wave-end support (Engine 22 wave end at the zone, or the next-wave turn at the
  fib / confluence band); a plain rule 17 trend raise stops at A.
- **Rule B (no fighting the owner):** while a side owns the midline by acceptance, the other direction's candidates
  (path A, repeated defense at the far edge, rule 19, ...) are removed and published in `evidence.midline.acceptance.suppressed`;
  no path B memory is kept for them. Decision: a held call against the owner (acceptance or bias) is cancelled to NEUTRAL
  (`MIDLINE_OWNER_AGAINST_CALL_ACCEPTANCE`, "SHORT suppressed: buyers own the midline (acceptance) ..."); with nothing else
  qualified the reason is the same (`OPPOSITE_SUPPRESSED_MIDLINE_OWNER_ACCEPTANCE`). Suppressed evidence newer than the
  owner's call, and a single 10m close against the owner, each lower the owner's grade one step; they never flip it.
- **Held call of the owner's side:** the 10m-only cancel set (as R4 rule 2): no rule 20a 5m close across, no reaction
  anchor / fib floor, no R3 untested-midline rejection, no 1m box, no single-10m-close R4 cancel. It ends on the held break
  against the owner (Rule B cancel) or `MIDLINE_ACCEPTANCE_ENDED` (acceptance call, owner gone).
- **Price inside the zone (owner Dec 7 19:56 AZ, Sentinel #680 finding 3; `acceptance.callNeedsPriceInsideZone` true,
  OWNER_LOCKED):** a NEW acceptance call, and an entry on an acceptance call, only while price is inside the drawn zone
  (v7 zone geometry, low <= price <= high). In the approach buffer (or beyond) acceptance keeps ownership, its run and Rule
  B suppression, but no `MIDLINE_ACCEPTANCE` candidate is made (NEUTRAL `ACCEPTANCE_CALL_NEEDS_PRICE_INSIDE_ZONE`, "LONG not
  called: acceptance call needs price inside the zone ...") and a held acceptance call keeps its direction with entry
  blocked (`ACCEPTANCE_NEEDS_PRICE_INSIDE_ZONE`, "acceptance call needs price inside the zone ..."). Other paths (edge hold,
  path A) in the buffer are unchanged. Note: the Dec 6 23:26 @7,275.5 / 23:38 @7,277.25 SHORTs were INSIDE 7,268-7,308
  (7.5 / 9.25 pts above the bottom), so this rule does not remove them.
- **Unchanged:** entry checks (rules 2, 10, 12, 15, 16, 22, rule 7 weakening hold), Engine 4 confirmation in Engine 6, room
  mode, stop / targets.
- **Record:** `evidence.midline.acceptanceShadow` always (`enabled`, `side`, `closesInRow`, `owner`, `flipPending`,
  `wouldOwn`, `wouldCall`, `wouldSuppress`, `liveEffect`, `priceInZone`, `callBlockedOutsideZone`). ON only: `evidence.midline.acceptance`, revision `+ACC`, R5
  line "4. midline: buyers own (accepted above 6×10m)" and `context.sources[3].data.acceptance`. OFF: the record equals main
  except the shadow field.
- **Builder interpretations (Lead to confirm):** episode scope (a 10m close outside zone + buffer, or the session gap at
  the CME break that ends the visit, restarts the count; tests "reset: ..."); an in-band close with no run and no owner starts nothing; Rule B for an existing bias now
  also cancels a held opposite call (ON only); the owner's held call uses the 10m-only cancels.

## Stable GO (rulebook P14; owner Dec 8 2026 11:31–11:37 AZ; switch `ENGINE3_V7_STABLE_GO_ENABLED`, default OFF)
- **Cause (Dec 8 09:38–10:00 AZ):** "entry OK" was re-decided from scratch every minute (weakening, rule 15 / 16 / 22, the
  #680 in-zone rule), so a legitimate GO flickered off while price poked 1–4 pts into the buffer, and the visit ending
  above the buffer ended it; Engine 4 confirmed buyers at ~09:52, in a minute Engine 3 was off. The #680 rule
  (`acceptance.callNeedsPriceInsideZone`) also contradicted §8 / P9 (the buffer counts as the zone).
- **`stableGo.js : stepGo`** (pure): START = this cycle's call + entry OK (all entry checks, once). END only on
  `HELD_10M_BREAK_AGAINST` (two completed 10m closes beyond the midline hold band against it, the second after the start),
  `ENGINE22_COUNT_INVALIDATED` (the v7 kill read — `COUNT_KILLED_10M_CLOSE` / `ENGINE22_COUNT_INVALID` — turning on while
  the GO is on, against its side or with no known side), `OPPOSITE_CALL`, `TIME_LIMIT_NO_FILL` (`go.maxMinutes`, 60,
  PRE_REGISTERED; `null` = none; a trade in the GO's direction in `args.openTradeDirection` = filled, no limit). No restart
  on the cycle that ended a GO.
- **ON:** record `go {active, side, grade, startedAtMs, startPrice, endedAtMs, endReason, endDetail, minutesActive,
  maxMinutes, zone, entryArea, limitPrice, priceVsEntryArea, heldCycles, filled, startChecksOnce}`. While active:
  `direction` = GO side, `entryOk` = yes (= `go.active`), `heldCycles`, `call` (frozen at the start unless the live call
  agrees), `decidedBy` "Stable GO", `reason` "Stable GO (P14): ... Now: <this minute's read>",
  `entryEligibility.freshBlockersIgnoredByGo`. Location, visit, warnings and price-feed notes stay as read. Acceptance
  follows P9 (`evidence.js` / `entryChecks.js` skip the #680 in-zone rule). Revision `+GO`. State `nextState.go`.
- **OFF:** the record equals main except a new `goShadow` (same step on the live record, with the #680 blocker treated as
  not blocking, `liveEffect: false`); state `nextState.goShadow`. Real-data check Nov 30 → Dec 8 (8,990 evaluations,
  acceptance on and off): every output and state byte-identical to main once `goShadow` is removed.
- **Checked once at the start (not every minute):** rule 2 / P9 location, rule 12 held 2 cycles, rule 10 midline chop,
  rule 15 half zone, rule 16, rule 17 room, rule 22 chase guard, rule 7 weakening, setup stale, Engine 18 defense failing.
  Still every cycle: v7 health, as-of price and price-feed checks (Engine 6 reads them), the four end conditions.
- **Engine 6 gate (not edited):** with ON, v7's `entryOk` = `go.active` and the held / direction checks pass. The gate's
  own `priceInZoneOrBand` check, the Engine 4 v8 same-visit check and the Engine 26 candidate / zone match still block once
  price is beyond the buffer or the visit / candidate changed: Engine 28 team to switch those to the `go` fields.

## Pre-open brief (owner "go" Dec 6 2026 16:49 AZ; switch `ENGINE3_V7_PREOPEN_BRIEF_ENABLED`, default OFF)
Why: Dec 6 16:00 AZ reopen, v7 started a fresh visit (rule 3, then rule 21) although buyers had owned the 7,288 midline into
Friday's close, reached LONG A++ only at the zone top (rule 17 blocked) and the move left. v7 forgot everything over the halt.
Config `config.preOpen` (all keys labelled). Clock in America/Chicago: halt 16:00 CT (15:00 AZ winter), build 16:45 CT
(15:45 AZ), reopen 17:00 CT (Friday -> Sunday).
1. **Capture** (`preOpenBrief.js : captureOf`, every cycle outside a halt with a completed 1m bar <= 2 min old): zone, visit,
   midline owner / defended 10m tests per side / bias / held breaks, last call, Engine 22 Submicro card (shared reader
   `readEngine22SubmicroCard`, through `context.js : readPreOpenSources`), Engine 18 votes + their time.
2. **Brief** (`buildBrief`, record `engine3V7.preOpenBrief.v1`), built once per halt at halt start + 45 min (or the first cycle
   after it) from the stored capture (taken at or before the halt start) and completed bars that closed at or before the halt
   start (no lookahead): candle action (10m / 5m swing high / low, higher lows / lower highs, last N 10m closes vs the midline,
   who held the close, last sweep), asOf + source times. Capture > 30 min before the halt = `CAPTURE_STALE` (logged, unused).
3. **Carry** (`decideCarry`, `finishCarry`, decided once inside 30 min after the reopen): the first completed 1m bar after the
   reopen inside the SAME zone (zoneId or low / high) or its §8 approach buffer -> after 2 completed bars the carried call must
   re-pass: price feed ok (else deferred), midline owner at the close on its side, kill level (brief + card read now) not broken
   by any completed 1m / 5m / 10m close or the as-of price, Engine 22 expectation not cancelled, no held 10m break against it
   (at the close, now, or two 10m closes since the reopen), every 1m close since the reopen and the as-of price on its side of
   the midline (hold band counts), then `decide` + `checkEntry` re-run on the seeded call (`decision.js : seedCarriedCall`;
   rule 17 etc.). Pass + switch ON = the call is held from the re-check bar, held cycles restart from the carried count.
   Fail = `CARRY_DROPPED` (today's behaviour). Gap outside zone + buffer / other zone = fresh visit, brief as context only.
4. **Guard** (`carriedGuard`): while the carried call is held, a completed close beyond the kill or a held 10m break against it
   ends it (`decision.js : dropHeldCall`). Normal v7 cancels apply as for any call.
5. **Record**: `preOpenBrief` (full until the carry window ends, then a summary), `preOpenBrief.carry`, `preOpenBrief.lookedAt`
   (added as line 6 of `context.lookedAt` when R5 is on); switch OFF also publishes `preOpenBriefShadow` (what would have been
   carried, `liveEffect: false`). OFF = decisions byte-identical to v7 without any brief (test).
6. **Persistence**: the v7 state file (`ENGINE3_V7_STATE_FILE`, default on the Render persistent disk `/var/data/...`) holds
   `preOpen` (capture, brief, carry); a state version change carries it over.
7. **Engine 22 at the reopen (fix, owner "go" Dec 7 14:30 AZ; Zone Lab real Dec 4 -> 6 replay on @9a8929ed)**: the kill and wave
   context of the carry come from the CURRENT Engine 22 Submicro card read that cycle (`preOpenBrief.js : currentCardRule`, shared
   reader, point in time), never from the card saved in the brief (`engine22.contextOnly: true`, `cancelledAtClose`). On Dec 6 the
   saved card was Friday's W2 count (kill 7,318, broken 08:10 AZ Friday, expectation cancelled) and dropped the carry. Modes:
   `CURRENT_CARD` (its kill checked on closes since the reopen / since the carry), `KILLED_SINCE` (count killed since then: drop /
   end), `PRICE_RULES_ONLY` (not read, no kill, or cancelled / KILLED / recount before the reopen: no kill from it; midline side,
   held 10m break, price guard and entry checks still apply; said in `carry.context.engine22Now.note`, the reason and the
   looked-at line). `carriedGuard` uses the same rule.
Interpretations to confirm (Lead / owner): the kill check for the carry uses 1m closes too (stricter than Engine 22's 10m kill);
an entry-check block at the re-check drops the carry for the session (literal reading of the order); a carried call needs a
published call at the close (midline ownership alone carries nothing); grade is recomputed at the reopen (the close grade is
context). Holidays are not modelled: an early close makes the capture stale (brief ignored).

## Engine 22 wave-end state (owner "go" Dec 7 2026 14:30 AZ; switch `ENGINE3_V7_WAVE_END_STATE_ENABLED`, default OFF)
Why: Engine 22 publishes `waveEnd.status` CANDIDATE | DEVELOPING | CONFIRMED | KILLED on the Submicro card (#642, #662), but v7
read only `completionConfirmed` / a CONFIRMED wave end, so it showed "Submicro C DOWN developing" next to a CANDIDATE C end.
1. **Shared reader** (`sourceEngine22.js : readEngine22SubmicroCard`, option `waveEndState: true`, additive): adds `waveEndState`
   { status, visible, price, wave, scope, level, levelPrice, levelList, levelKey, levelTouched, levelTouchedBy, levelTouchedAt,
   kill { price, when, timeframe }, confirm, touchedAt, statusChangedAt, publishedAt (known-at), label }. Read from
   `ownerNov29LowerDegree.submicro.waveEnd` (status, price, wave, scope, level, levelDetail { list, key, price }, kill, confirm,
   touchedAt / observedAtUtc, statusChangedAtUtc, publishedAtUtc / publishFromUtc); the level touch from `submicro.levels` (C
   ladder) or `minute.levels` (Minute (ii) retrace) with a touch time <= now, else the wave-end price at / beyond the level. Known-at
   (or status change) after now = NOT_YET_PUBLISHED, none = NO_PUBLISH_TIME: never used. Callers that do not ask (Engine 4 v8, R6)
   get the same card as before (test).
2. **Support** (`waveEndState.js : waveEndSupport`, read in `context.js : readWaveEndStep` every cycle): CANDIDATE + level touched +
   kill not broken (no completed 10m close beyond it since the wave-end bar) + corrective wave + expectation active = the wave-end
   siren for the side after the wave (C DOWN -> LONG). CONFIRMED = the same, confidence HIGH (level not re-checked). KILLED (or a
   10m close beyond the kill) drops any wave-end support at once. DEVELOPING / unknown = none.
3. **ON**: the support fills the wave-end slot the existing rules already read: the normalized Engine 22 context
   (`applyToEngine22`: R3 A++ path `WAVE_END_REJECTION`, rule 13 "wave end at the zone" raise) and the card view of the R5/R6
   confluence raise (`applyToCard`: `aPlusPlusEligible`, still lowered by `r6GradeAdjust` when published after the call's confirming
   bar). Price proof is unchanged: the wave end never calls alone. Record `waveEndState`; the Submicro line of "What Engine 3 looked
   at" and the reason add e.g. "wave end CANDIDATE at 7,209.50 ((ii) 0.5): LONG siren (price must still confirm)".
4. **OFF**: live record unchanged (test: identical to a card with no wave end, and to a run without the shadow; real Dec 7 replay main
   vs branch identical). While the card shows a published wave end, a parallel shadow v7 with the switch ON runs on its own state
   chain (`state.waveEndShadow`) and publishes `waveEndStateShadow` { live, wouldBe, differs, liveEffect: false }.
Note for the Lead: Engine 22's `publishedAtUtc` is the rule's from-time, not the deploy time. On Dec 7 the CANDIDATE carried
20:03Z (13:03 AZ) but first appeared in Replay at the 13:50 AZ snapshot (#662 deploy). Live is causal; a replay fed a later card
for an earlier time would not be.

## #647 x stable GO (#696) — rebased Dec 8 2026 on main d8c89b11
- **Halt (P14 e, pre-open switch ON only).** `stepGo({ sessionBoundaryMs })`: a GO started before the latest daily / weekend
  halt start ends `SESSION_HALT` on the first cycle at or after it; no GO starts while `inHalt(now)`. At the reopen the carried
  call (decideCarry + finishCarry, then this cycle's full entry checks) is the only way the close's story starts a GO, and that
  GO is new: `startedAtMs` = the reopen cycle, `go.maxMinutes` counts from it. Carry dropped = no GO from the close.
  Switch OFF: `sessionBoundaryMs` = null, `stepGo` exactly as #696.
- **Engine 22 kill (P14 b).** The card's own kill (fibSiren `COUNT_KILLED_10M_CLOSE` / `ENGINE22_COUNT_INVALID`, expectation
  `INVALIDATION_BROKEN_10M_CLOSE`) is read exactly as #696. With the wave-end state switch ON, `waveEndSupport.dropAll`
  (Engine 22 wave end KILLED, or a completed 10m close beyond the wave-end kill) is also a P14 (b) kill, with the wave-end
  kill's side (CLOSE_BELOW ends a LONG, CLOSE_ABOVE a SHORT, unknown = both) and the same "only if not already killed at the
  GO start" rule. Wave-end switch OFF: the KILLED state is shadow only (`waveEndStateShadow`).
- **Carry guard vs GO.** The carried call itself is still dropped by a completed 1m / 5m / 10m close beyond the CURRENT card's
  kill (`preOpen.killCheckTimeframes`); a GO started from it ends only on P14 (a)–(e) (10m reads), as every other GO.
- **Switch-OFF output.** With both #647 switches OFF the live record equals main field for field; #647 only adds
  `preOpenBrief` (with its own `reasonCodes` / `lookedAt`), `preOpenBriefShadow`, `waveEndStateShadow` and state keys
  `preOpen` / `waveEndShadow`. Pre-open codes and the "6. pre-open brief" looked-at line join the live record only when ON.
