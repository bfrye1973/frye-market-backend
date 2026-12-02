# Engine 3 Rebuild Spec (v1, Dec 2 2026)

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
3. **Zone state**: intact / swept / broken + **zone memory** (rule 23).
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
| 2 | Out of zone and band = no call; signals reset on leaving; nothing held | Visit | §7.1 |
| 3 | Re-entry starts a new visit; no direction on the first completed bar back | Visit | §7.2, Dec 1 |
| 4 | Zone state intact/swept/broken: full-body completed 5m close beyond an edge = broken; wick back inside = swept | Zone state | §2A/B |
| 5 | While broken, midline A++ against the break is off; break-retest allowed. **Intact again = close back inside AND a pullback to the broken edge from inside that holds on a completed bar** (starting value; owner reviewing whether to keep rule 5) | Zone state | Dec 2 |
| 6 | Run into big liquidity that sweeps and closes back inside = rejection, never strength | Zone state | Dec 1 |
| 7 | Midline pullback that holds, incl. midline wick rejection closing back on the trade side = A++ | Evidence | §2A, §7.3, Dec 2 |
| 8 | Repeated defense: 3+ real tests of one level that each recover; failed defense resets (5m and 10m) | Evidence | Dec 1–2 |
| 9 | Momentum (path B) needs 2+ completed bars, never one 1m bar | Evidence | §9 |
| 10 | Choppy, overlapping or huge two-way bars = NEUTRAL | Evidence | Dec 1–2 |
| 11 | Paths A (normal), B (momentum), C (pullback/retest = A++); pullback optional | Decision | §9 |
| 12 | Direction must hold 2 consecutive cycles; reversals pass through NEUTRAL (except rule 19) | Decision | §7.5 |
| 13 | Engine 22 Submicro: in a correction chop stays NEUTRAL; longs into a B-wave top / shorts into a B-wave bottom downgraded; a wave end at a zone raises the grade. Never blocks or calls alone | Decision | Dec 2 owner |
| 14 | Conflict with Engine 26 watch side or Engine 18 sweep state lowers the grade one step (starting value; owner-open vs WAIT) | Decision | Dec 1 |
| 15 | No SHORT in top half / LONG in bottom half until a completed 10m close across the midline after time in zone (wait: owner-open, start 10 min; rule 19 skips the wait) | Entry checks | §7.4 |
| 16 | No LONG into the top of a zone from below; no SHORT into the bottom from above; unknown approach near an edge = not eligible | Entry checks | §2C |
| 17 | Trade with the trend (definition owner-open); room to target ≥ ~1.5R; capitulation spike ends entries | Entry checks | §2C |
| 18 | Completed bars only, no lookahead, confirmation only | All | §16 |
| 19 | **Fast approach + violent midline rejection = reversal**: fast run into the zone, wick to/through the midline (often a liquidity grab), completed bar closes back below → LONG cancelled on that bar; SHORT on the next completed bar holding below. Mirror. The one allowed fast flip | Evidence + Decision | Dec 2 owner |
| 20 | What cancels a call: completed close back across the midline against it, a zone break against it, or rule 19 → NEUTRAL immediately | Decision | Dec 2 |
| 21 | Arrival is evidence: a fast impulse into a zone is not a reason to call with it; a slow drift that holds is | Evidence | Dec 2, owner "no chasing" |
| 22 | Too late: once price has run well away from the zone or the 10m EMA10 after the reaction, entryOk = no | Entry checks | Dec 2 |
| 23 | **Zone memory**: calls reset on leaving, zone history does not. Remember for the session every midline/edge test on 5m and 10m: who won, how fast, volume. A second test of a level that already rejected price is stronger, not weaker | Zone state | Dec 2 owner, Case 001 |
| 24 | **Sirens (setup watch)**: price returns to a zone with strong memory → `watch` = "SHORT/LONG forming at <level>: <memory>" before any call. Not a call | Decision | Dec 2 owner |
| 25 | **Entry timing (owner rule)**: enter on the 2nd candle down from the bar that made the high (if the high bar is red it counts as the 1st); mirror for longs. Used for scoring R | Entry checks | Dec 2 owner, Case 001 |

Session (overnight / open / midday) is recorded on every call for Zone Lab, not used as a rule yet. Contract roll (Dec 13): zone prices must be checked for the new contract before cut-over.

## 5. Outputs
| Field | Values | Meaning |
|---|---|---|
| direction | LONG / SHORT / NEUTRAL / WAIT | WAIT = out of zone, broken against, or first bar back |
| grade | A++ / A / B / none | No "STRONG" label exists |
| entryOk | yes / no | Entry checks |
| path | A / B / C | Which path produced the direction |
| zoneState | intact / swept / broken | Zone-state part |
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
| Dec 1 07:30: LONG STRONG above zone after 7,400 sweep | WAIT, then rejection |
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
- Keep rule 5? [yes, retest definition]
- Sweep re-arm LONG below midline? [no]
- 1m in path B (2+ completed bars)? [yes, never alone]
- Short-side A++ mirror? [yes, research flag]
- Engine 18 from disk? [yes, location only]
- Trend definition for rule 17? [open]
