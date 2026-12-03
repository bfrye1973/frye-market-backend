# Engine 3 Rebuild Spec (v1, Dec 2 2026; R2 and R3 owner orders applied)

Owner-reviewed draft. Living copy (with comments): claude.ai doc "Engine 3 Rebuild Spec (v1 draft)". Requirements ledger: Project doc `claude/ENGINE3_CODE_AUDIT_2026-12-02.md` §3. Pattern evidence: `docs/engine3/zone-reader/PATTERN_LIBRARY.md`.

## 1. Purpose and limits
One new Engine 3 (v7), about 1,500–2,500 lines in six small parts, replaces the five stacked layers (about 25,000 lines). It answers: **is price confirming a LONG, a SHORT, or nothing yet, at an owner zone?**

- Reads price action at a zone Engine 26 flags (inside, or within the 15% approach band).
- Outputs LONG / SHORT / NEUTRAL / WAIT, a grade (A++ / A / B), whether entry is OK now, and a one-line reason.
- Never picks its own zone, never places/routes orders, never says buy/sell. Confirmation only, PAPER only.
- Completed bars only. No lookahead. Never counts a fact twice. Never calls from one 1m bar.
- No one-off patches: a bad trade becomes a ledger case; changes go spec → shadow → scorecard → Sentinel → owner OK.

## 2. The six parts (run in this order each cycle; files in `services/core/logic/engine3/v7/`)
1. **Location** (reads Engine 26 alarm): in the zone or 15% band? approach side.
2. **Visit**: start, reset on leaving, patience on re-entry.
3. **Zone memory** (rule 23): who defended each midline/edge test on 5m and 10m, the 10m midline bias, sweeps as evidence. R2 (owner, Dec 2): no intact / swept / broken states.
4. **Evidence**: midline hold/wick, repeated defense, momentum, arrival speed, chop; each fact once.
5. **Decision + grade**: paths A/B/C, 2-cycle hold, fast-flip exception, Engine 22 context, A++/A/B, setup watch.
6. **Entry checks**: half-zone, no top from below, short wait, too late, room to target.

A later part can only stop or downgrade a call. All thresholds live in one settings file, each labelled owner-locked, pre-registered or owner-open. Engine 4 and Engine 6 stay separate small files.

## 3. Inputs
| Input | From | Used for | Authority |
|---|---|---|---|
| Location alarm (zone, inside/band, approach side) | Engine 26 (rebuild #506) | Visit start/end | Required. No alarm = no call |
| Completed bars 1m/5m/10m/30m/1h | Candle pipeline | All price evidence | 1m supporting only |
| Submicro wave context (correction/trend, wave, expected direction) | Engine 22 | Raise/lower grade; chop in corrections | Context only (~75% right); never calls alone |
| Liquidity levels + sweep state | Engine 18 per-minute record, read from disk | Edge story, conflicts | Location context only; Engine 18 "defended" is its own vote |
| Owner zones + midlines | `es-smz-manual-zones.txt` (read-only) | Edges, midline, width | Never edited |

Missing/stale Engine 22 or 18 → work on price alone and say so in the reason. No network calls inside the cycle.

## 4. Rules (each in exactly one part)
| # | Rule | Part | Source |
|---|---|---|---|
| 1 | Location from Engine 26: inside or within the 15% approach band; 10m wicks count | Location | §5, §8 |
| 2 | Out of zone and band = no call (WAIT at once on live price); the visit ends when live price is outside the zone + band and the last 2 completed 1m closes are outside (R2); signals reset on leaving; nothing held | Visit | §7.1, R2 |
| 3 | Re-entry starts a new visit; no direction on the first completed bar back | Visit | §7.2, Dec 1 |
| 4 | **Arrival per approach (R2)**: arrival speed is classified for each approach into the zone + band (recomputed after price leaves the band, measured from the approach-side extreme), never frozen from the visit start; it stops counting 30 min after that approach began. The reason names the side whose arrival fired. (R1's intact/swept/broken zone state is removed; a wick beyond an edge that closes back inside is recorded as sweep evidence only) | Evidence | Dec 2 owner R2 |
| 5 | *Removed (owner R2, Dec 2): no zone-broken concept, no break-retest path.* | — | Dec 2 owner R2 |
| 6 | A run that sweeps an edge and closes back inside is sweep evidence for the defenders, never strength. (R2: no rejected-push block) | Zone memory | Dec 1, R2 |
| 7 | **Midline memory decides direction (R2)**: on 10m, 3+ defences of the midline by one side in the session = that side's bias; the next completed rejection/hold bar at the midline is the call (path C, A++). The opposite direction is forbidden until a 10m close beyond the midline hold band AND the next 10m bar holds there. A midline pullback that holds (incl. a wick rejection closing back on the trade side) = A++. Engine 22 only grades | Evidence | §2A, §7.3, Dec 2 owner R2 |
| 7b | **R3 rule 1 — momentum into an untested midline**: a LONG (mirror SHORT) is allowed while price pushes toward a midline nobody has defended this visit; the FIRST completed-bar rejection there (a 5m/10m midline test defended by the other side) = NEUTRAL at once, and that direction stays off until a 10m close beyond the band holds (next 10m bar too). Repeated rejections by the other side flip it (rule 7 memory). A 10m close beyond the midline that holds keeps the original call | Decision | Dec 2 owner R3 |
| 7c | **R3 rule 2 — A++ GO**: Engine 22 Submicro has published (by then) a corrective-wave end at / near the midline (within 25% of the zone width, OWNER_OPEN) AND a completed candle is rejected at the midline by that side, no completed 5m close beyond the band since, price on the defenders' side → A++, GO on that FIRST confirmed rejection (no 3 defences). Without the wave end: repeated defense = grade A (rule 25 timing = the 2nd candle). Engine 22 alone never calls | Evidence + Decision | Dec 2 owner R3 |
| 8 | Repeated defense: 3+ real tests of one level that each recover; failed defense resets (5m and 10m) | Evidence | Dec 1–2 |
| 9 | Momentum (path B) needs 2+ completed bars, never one 1m bar | Evidence | §9 |
| 10 | Choppy, overlapping or huge two-way bars = NEUTRAL. **Midline chop (R2)**: completed 5m closes crossing the midline beyond the hold band 3+ times in the last 12 bars = no new path and no entry (a held call keeps its direction; rule 20 ends it) | Evidence + Entry checks | Dec 1–2, R2 |
| 11 | Paths A (normal), B (momentum), C (pullback/retest = A++); pullback optional | Decision | §9 |
| 12 | Direction must hold 2 consecutive cycles; reversals pass through NEUTRAL (except rule 19). A candidate raised beyond the midline hold band that is beyond the band on the other side when it would be confirmed has not held: the hold restarts (R2) | Decision | §7.5, R2 |
| 13 | Engine 22 Submicro: in a correction chop stays NEUTRAL; longs into a B-wave top / shorts into a B-wave bottom downgraded; a wave end at a zone raises the grade. Never blocks or calls alone | Decision | Dec 2 owner |
| 14 | Conflict with Engine 26 watch side or Engine 18 sweep state lowers the grade one step (starting value; owner-open vs WAIT) | Decision | Dec 1 |
| 15 | No SHORT in top half / LONG in bottom half until a completed 10m close across the midline after time in zone (wait: owner-open, start 10 min; rule 19 skips the wait) | Entry checks | §7.4 |
| 16 | No LONG into the top of a zone from below; no SHORT into the bottom from above; unknown approach near an edge = not eligible | Entry checks | §2C |
| 17 | Trade with the trend (definition owner-open, reported only); room to target ≥ ~1.5R. (R2: the capitulation-spike block is removed) | Entry checks | §2C, R2 |
| 18 | Completed bars only, no lookahead, confirmation only | All | §16 |
| 19 | **Fast approach + violent midline rejection = reversal**: fast run into the zone, wick to/through the midline (often a liquidity grab), completed bar closes back below → LONG cancelled on that bar; SHORT on the next completed bar holding below. Mirror. The one allowed fast flip. R2: it strengthens the defenders and never blocks them (a fast arrival only blocks calls in its own direction) | Evidence + Decision | Dec 2 owner, R2 |
| 20 | What cancels a call: a completed 5m close back across the midline beyond the hold band against it, a close beyond the reaction anchor, genuine opposing control (rule 7 invalidation), or rule 19 → NEUTRAL immediately. (R2: no zone-break cancel) | Decision | Dec 2, R2 |
| 21 | Arrival is evidence: a fast impulse into a zone is not a reason to call with it; a slow drift that holds is | Evidence | Dec 2, owner "no chasing" |
| 22 | Too late: once price has run well away from the zone or the 10m EMA10 after the reaction, entryOk = no | Entry checks | Dec 2 |
| 23 | **Zone memory**: calls reset on leaving, zone history does not. Remember for the session every midline/edge test on 5m and 10m: who won, how fast, volume. A second test of a level that already rejected price is stronger, not weaker. **Hold band (R2)**: a close within ±0.5 pt of the level, or AT it, is a HOLD for the side defending it, never the other side's win. **Contested** only when the other side wins a 10m test (a 10m close beyond the band that the next 10m bar holds); 5m closes alone never make the midline two-sided | Zone memory | Dec 2 owner, Case 001, R2 |
| 24 | **Sirens (setup watch)**: price returns to a zone with strong memory → `watch` = "SHORT/LONG forming at <level>: <memory>" before any call. Not a call | Decision | Dec 2 owner |
| 25 | **Entry timing (owner rule)**: enter on the 2nd candle down from the bar that made the high (if the high bar is red it counts as the 1st); mirror for longs. Used for scoring R | Entry checks | Dec 2 owner, Case 001 |

Session (overnight / open / midday) is recorded on every call for Zone Lab, not used as a rule yet. Contract roll (Dec 13): zone prices must be checked for the new contract before cut-over.

## 5. Outputs
| Field | Values | Meaning |
|---|---|---|
| direction | LONG / SHORT / NEUTRAL / WAIT | WAIT = out of zone and band, or first bar back |
| grade | A++ / A / B / none | No "STRONG" label exists |
| entryOk | yes / no | Entry checks |
| path | A / B / C | Which path produced the direction |
| midlineBias | SELLERS / BUYERS / none, tests, last flip | Zone memory (R2; replaces zoneState) |
| heldCycles | number | Consecutive cycles held |
| watch | none / LONG forming / SHORT forming + level + memory | Sirens; dashboard only, Engines 4/6 ignore it |
| reason | one line | Which part decided and why |

Engines 4 and 6 read only this record.

## 6. Engine 4 and Engine 6 (separate, small)
- **Engine 4**: relVol ≥ 1.0 held 2 consecutive cycles; same direction from its own volume read; judged on the reaction/rejection bar plus the next; never one candle; displayed reason matches Engine 3's current state. Fast lane deleted at cut-over.
- **Engine 6**: approve only when Engines 3 and 4 each held 2 cycles, Engine 3 entryOk = yes, price inside zone or 15% band. Must keep Nov 25 +401; block Nov 30 04:00. Engine 8's one-trade guard stays.

## 7. Test set (synthetic fixtures in repo; real days via Zone Lab replay, never committed)
| Case | Required result |
|---|---|
| Dec 2 06:30–07:00: B high 7,438, midline 7,432.75 rejected 4x on 10m | Siren, then SHORT A++ (entry 07:00 bar, stop 7,440.25) |
| Dec 2 07:40–08:00: fast run back to 7,438, 07:50 wick rejected | No LONG; WATCH at 07:52; second SHORT on 08:00 bar |
| Dec 2 morning | Far fewer than 6 flips |
| Dec 2 10:30–10:50 (R2) | No LONG; SHORT at the midday midline cap |
| Dec 2 06:35 / 06:40 5m closes (R2) | Do not make the midline two-sided |
| Dec 1 07:30: LONG STRONG above zone after 7,400 sweep | WAIT; the sweep is evidence (R2) |
| Dec 1 08:16: SHORT on pullback into zone top that held | LONG (path C) or WAIT, never SHORT |
| Dec 1–2 overnight band touch ~7,382, +32 | LONG once Engine 26 alarms |
| Nov 30 04:00: LONG 17.5 pts out, relVol 0.63 | No call |
| Nov 30 05:01: SHORT 3 min after top touch | No short |
| Nov 30 05:04–05:22: midline pullback to ~7,320 | LONG A++ |
| Nov 30 07:13–07:28: flip-flops | NEUTRAL |
| Nov 25 11:31: +401 winner | Must stay a trade |
| Nov 24 07:52, Nov 25 08:01: chases out of band | No call |

Scorecard (new vs live, every saved day): flips/day, wrong-way calls, missed A++, out-of-zone calls, R per call, calls by grade, sirens raised before calls.

## 8. Plan
1. Dec 2–3: owner spec review + decisions.
2. Dec 3–9: Builder writes v7 in shadow (reuse v5 evidence and v6 B1/B2 where they fit; B2 #477 and Phase C #389 folded in, not merged separately).
3. Dec 10–11: Zone Lab replays every saved day + ledger case; Sentinel reviews exact SHA.
4. After the Dec 13 roll: owner approves; switch on behind a flag, old kept as fallback.
5. ~1 week stable: delete layers A, B, C, E and the fast lane.

## 9. Owner decisions (starting values in brackets)
- Conflicts: lower grade or WAIT? [lower grade]
- Engine 22 may lower grades? [yes, never block]
- Short wait: none/10/20 min? [10; rule 19 skips]
- Keep rule 5? [**no** — owner R2, Dec 2: zone-broken concept removed; sweep = evidence only]
- R2 starting values (pre-registered, Zone Lab may tune): midline chop = 3 crosses beyond the band in 12 5m bars; visit exit = 2 completed 1m closes outside the band (accepted by the Lead); contested window after a 10m flip = 60 min
- Sweep re-arm LONG below midline? [no]
- 1m in path B (2+ completed bars)? [yes, never alone]
- Short-side A++ mirror? [yes, research flag]
- Engine 18 from disk? [yes, location only]
- Trend definition for rule 17? [open]
