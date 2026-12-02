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
| `evidence.js` | Part 4: paths A/B/C candidates, arrival speed, chop, rule 19 recognition, one fact ledger |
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
| 13 | Engine 22 Submicro context | `decision.js : normalizeEngine22Submicro, gradeFor, watchOf`; `evidence.js : chopOf (correction)` |
| 14 | Conflict lowers the grade one step | `decision.js : gradeFor`, `finish` (`conflictAction`) |
| 15 | Half-zone rule with a 10m midline close (wait 10 min) | `entryChecks.js : checkEntry` |
| 16 | §2C no LONG into the top from below (mirror) | `entryChecks.js : checkEntry` |
| 17 | Room ≥ 1.5R, capitulation, trend (open) | `entryChecks.js : checkEntry` |
| 18 | Completed bars only, no lookahead | `runEngine3V7.js : completedBars, aggregate10m`; every part filters `closeTimeMs <= now` |
| 19 | Fast approach + violent midline rejection | `evidence.js : reversal19`; `decision.js : decide` (cancel + fast flip) |
| 20 | Cancels | `decision.js : decide` |
| 21 | Arrival is evidence (fast impulse ≠ reason) | `evidence.js : arrivalOf`, `buildEvidence (blocks.fastArrival)` |
| 22 | Too late | `entryChecks.js : checkEntry` |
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
