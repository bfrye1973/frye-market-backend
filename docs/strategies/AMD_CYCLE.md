# Strategies S1: AMD cycle (ICT) research detector

**Owner request (2026-12-01, 18:47 AZ):** "Accumulation, then manipulation, then fair value gap then distribution — can we create a strategy of this."
**Status:** Phase 1, shadow only. Research and confirmation only. **NOT CALIBRATED.**
**Agent:** Strategies (`.claude/agents/strategies.md`). Issue #499 ("Strategies S1: AMD cycle research detector").

## Guardrails
- Never a buy or sell instruction. Never Engine 6 permission (outputs are byte-identical with and without this code; proven per PR).
- Closed 10m bars only. A bar counts at bar start + 10m. Every state change is stamped at the close of the bar that caused it. A run on any prefix of the bars gives exactly the events of the full run up to that time, and every range ends at the time it became knowable (tested on synthetic bars and on the 1,394 real bars, both modes, all three range limits).
- No market data in the repo. Tests use synthetic bars. The replay reads stored bars from outside the repo.
- Owner zones are read-only inputs (Engine 26 zone used only as a tag).
- Thresholds below are the owner's v1 starting values. Changing them needs the owner's OK after he sees the replay.

## Code
| Piece | Path |
|---|---|
| Detector (pure) | `services/core/logic/strategies/amd/detectAmdCyclesV1.js` |
| Replay statistics (pure) | `services/core/logic/strategies/amd/summarizeAmdReplayV1.js` |
| Replay script | `services/core/jobs/replayAmdCycleV1.js` |
| Live section | `amdCycle` in `GET /api/engine22/wave-read-inputs` (`buildWaveReadInputsV1.js`) |
| Tests | `services/core/tests/strategiesAmdCycleS1.test.js` (CI: `.github/workflows/strategies-amd-cycle.yml`) |
| Replay report | `docs/strategies/AMD_REPLAY_REPORT.md` |

## The rules (v1)
Bullish shown; bearish is the mirror image. Each setup is tagged `OVERNIGHT` (17:00–08:30 America/Chicago, DST-aware) or `RTH`, by the sweep bar.

**Data gaps and contract** (review fixes M1/M2):
- A gap of more than 10 minutes (the daily halt, weekends, missing bars) ends the active range as `GAP_INTERRUPTED`. The end is stamped at the close of the first bar after the gap (when it becomes knowable); `lastBarBeforeGapUtc` keeps the last bar before it.
- The reclaim, FVG and expiry windows are clock time. A deadline that passes during a gap expires the setup at the deadline; with no new bar, the clock at `asOf` also expires it.
- The bar after a gap uses its own high−low as its true range: the reopen jump is left out of ATR.
- Every setup and range carries a `contract` tag: the basis from the read's `contract` section, plus `rollWindow` = `OUTSIDE`, `INSIDE_ROLL_WINDOW` or `SPANS_ROLL_BOUNDARY` for the Dec 11–18 2026 ESZ6 → ESH7 roll.

1. **Accumulation.** At least **6** consecutive closed 10m bars whose total high−low range is **≤ 1.0 × ATR(14)** (simple mean true range, as of the last bar). Each bar must overlap the range of the bars before it. The run cannot span a data gap. Recorded: high, low, midline (0.25 ticks), start, end, bar count, ATR. One range is tracked at a time. It keeps growing while closes stay inside, and it ends after **3** consecutive closes outside it (a break).
2. **Manipulation (sweep).** A closed bar wicks past an edge by **≥ 1 tick**, and a bar closes back inside within the sweep bar or the **2** bars after it. A sweep of the **low** starts a BULLISH setup; a sweep of the **high** starts a BEARISH one. Each edge can be swept once per range. Recorded: side, extreme, start, reclaim time.
   - Until the FVG forms, a further wick beyond the extreme that does not close beyond it is still the manipulation leg: the extreme follows it (`extremeAtReclaim` keeps the first value), and `AMD_SWEEP_EXTENDED` publishes the new invalidation level. *(Interpretation; see open questions.)*
   - **Confluence tags (never gates):** Engine 26 active zone touched, or within **15%** of zone width on the approach side (above the zone for a low sweep, below it for a high sweep). Engine 22 Fib level (either map) within **3 pts** of the extreme. Engine 18 line within 3 pts whose state is a sweep or absorption (a plain touch does not count), else `UNAVAILABLE`. Tags come from the read's current context (`contextAsOfRead: true`), so they are not point in time for older sweeps.
3. **FVG / displacement.** Three contiguous closed bars, bar 1 at or after the sweep bar: bullish `bar1.high < bar3.low` (bearish `bar1.low > bar3.high`). The middle bar moves away from the sweep with a body **≥ 1.0 × ATR**, where ATR is taken as of bar 1 (before the displacement). A close from the sweep bar to bar 3 must break the opposite range edge or the last confirmed 2-bar swing before the sweep. The FVG must complete within **2 h** (12 × 10m, clock time) of the reclaim, else `EXPIRED`. Recorded: FVG low/high, CE (midpoint, 0.25 ticks), the structure break, the close at formation. The `AMD_FVG` event carries the current sweep extreme and both invalidation levels.
4. **Distribution.** `AWAITING_FVG_RETEST` → `RETESTED` (a closed bar trades into the FVG) → `EXPANDING` (a close beyond the FVG in the move's direction).
   - **Targets, in order (0.25 ticks):** the opposite range edge, then range height × **1.0 / 1.272 / 1.618** projected from that edge. Targets already reached up to and including the FVG bar are recorded with `beforeFvg: true`.
   - **Invalidation:** a **close** beyond the sweep extreme, or a close through the far side of the FVG against the move.
   - The setup ends `COMPLETE` when all targets are hit, or `EXPIRED` 48 h (clock time) after the reclaim. A setup that is already running continues across a halt.

## Sensitivity option: BOX manipulation (not the owner's rule; default STRICT)
The owner's AMD diagram shows the manipulation as a box below the range: price stays outside for several swings, then reclaims. `manipulationMode: "BOX"` (replay flag `--manipulation-mode BOX`) measures that idea without changing the v1 rules:
- a sweep may reclaim within 12 bars (2 h, `manipulationMaxBars`) instead of 2, and the range is only ended as a break after more than 12 closes outside it;
- before the FVG, a close beyond the sweep extreme does not invalidate; the extreme follows it;
- the manipulation leg (sweep start → latest new extreme) is capped at 2 h (a new extreme on a bar starting more than 12 bars after the sweep bar); a new extreme after that invalidates (`MANIPULATION_TOO_LONG`);
- the FVG window (2 h) runs from the latest new extreme;
- once the FVG forms, the STRICT invalidation rules apply unchanged.

It catches Case Study 002 (12/01–12/02 overnight) at 1.5× and 2.0×; STRICT does not. Results: report §6.

## Outputs
- **`amdCycle` section** in wave-read-inputs: `status`, `rules`, `activeRange`, `active` setups, the last 4 finished setups (`recent`, each with its `contract` tag), `barsUsed`, `barsWithoutOpen`, and the labels `researchOnly`, `noPermissionCreated`, `noExecution`, `noTradeInstruction`. The window is the snapshot's closed 10m bars (about 120 bars, ~20 h). Near the 100 KB cap, `amdCycle` is trimmed first, before any Engine 22 section. Window stability is in report §3: it must be re-checked before any threshold change.
- **Events** with stable ids (`AMD:<type>:<direction|RANGE>:<range start>:<bar start>[:<target>]`), each timed at the close of the bar that caused it: `AMD_ACCUMULATION`, `AMD_SWEEP`, `AMD_SWEEP_EXTENDED`, `AMD_FVG`, `AMD_RETEST`, `AMD_TARGET_HIT`, `AMD_INVALIDATED`.
- Bars with no open are counted in `barsWithoutOpen`. The body test then fails and no FVG is claimed. Nothing is guessed.

## How it fits Strategy 1 (owner rules)
- §2A/2B: a wick through a zone that closes back inside is a **sweep**, not a break. That is exactly step 2 here. Closes outside for 3 bars are a break, and no setup is made.
- §2C (no chasing): in the replay, most target hits happen **before** the 10m FVG is confirmed (see the report). This is a description of the sample, not a recommendation.
- §8: the 15% near-zone tolerance is used for the zone tag.

## Phases
1. Backend detector and replay report (this PR; shadow, no display change).
2. Owner reviews the numbers, then tunes thresholds if he asks.
3. FE card (a "Strategies" panel or a section on the Engine 22 card): preview first, then owner approval.
4. Optional: the 30-minute wave reader uses AMD state. Coordinate through the Engine 22 manager.

## Open questions (owner)
1. Accumulation threshold: 1.0 × ATR found 1 range in 2 weeks. Keep 1.0, or try 1.5 / 2.0 (see the report)? A threshold change needs the window-stability step in report §3 first.
2. Should the sweep extreme follow further wicks until the FVG forms (current choice), or stay at the first sweep bar?
3. Displacement ATR as of bar 1 (current) or bar 3?
4. The 10m FVG confirms late. Should Phase 2 test a 5m FVG after a 10m sweep?
5. Should a setup that is still open end at the daily halt, or keep running on clock time (current)?
6. BOX manipulation (report §6): make it the rule, keep it as a sensitivity, or drop it? Is 2 h the right cap?
