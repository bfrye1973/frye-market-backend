# The new Engine 3 — what Engine 28 needs to know

> **History (Dec 30 2026).** This describes the Dec 11 Engine 3. Engine 3 v8 trades now: read `docs/engines/ENGINE3.md` §00 instead.

Written by the Engine 3 Lead for Engine 28 (Atlas, Sentinel, Coach, Doctor, Watchdog, Backtester), owner request Dec 11 2026 08:04 AZ:
"update engine 28 with all you new code we did last night so he understands all of engine 3 rules".

**The full rulebook is `docs/engines/ENGINE3.md` §0c.** It wins if this page ever disagrees. Code: `services/core/logic/engine3/next/`.

## 1. Status (Dec 11 2026)

- **The new Engine 3 trades.** It went live 06:42 AZ on Dec 11 (PRs #757 Engine 3, #763 Engine 6, #764 Engine 4; dashboard #766, #767, Frye-Dashboard #304/#305).
- **Old Engine 3 v7** still runs, kept under `engine3V7Legacy`, but it no longer drives Engine 6. **v5** is shown on the Trader View for comparison only.
- **Switches (Render env, all three needed for live):**

| Switch | Value | Meaning |
|---|---|---|
| `ENGINE3_NEXT_ENABLED` | yes | new Engine 3 runs and publishes |
| `ENGINE3_NEXT_LIVE_ENABLED` | yes | its record replaces v7's in `confluence.context.reaction.engine3V7`; Engine 6 reads it |
| `ENGINE3_V7_LIVE_ENABLED` | yes (already on) | Engine 6 uses the Engine 3 gate at all |
| `ENGINE4_V8_ENGINE26_VISIT_ENABLED` | yes | Engine 4 takes its visit id and start from Engine 26; **must be on before or with** the live switch, otherwise Engine 6 blocks every trade (visit ids differ) |

- **Rollback:** turn `ENGINE3_NEXT_LIVE_ENABLED` off. Engine 6 then stands down on any leftover new-engine record (`ENGINE3_NEXT_STALE_AFTER_ROLLBACK`) until a real v7 read arrives.

## 2. The rules in plain words

**Who is winning (the only direction rule).** Engine 3 looks at the last completed 10m close and the 5m close right after it, counted by candle, not by clock.
- Both above the zone midline → **LONG winning**. Both below → **SHORT winning**.
- One above and one below → **CHOP**: NEUTRAL, plus the alert *"Negotiation at the midline: a big move is likely soon."* The alert wakes the Chart Reader.
- A close within 0.5 pt of the midline counts for the side already holding; with nobody holding it is NEUTRAL.

**Two ways to get a GO:**
1. `SIDE_WINNING`: a side starts winning inside the visit.
2. `EMA10_RIDE`: price arrives moving one way, already on that side of the 10m EMA10. A completed 5m candle reaches the midline and closes holding past it. The gap from the midline to the EMA10 must be at least 1× the 10m ATR (ATR frozen at the visit start, needs a full 14 bars). A small gap means no ride GO; the midline rule reads fresh from there.
   - A blocked ride candle (e.g. too near the far edge) does not GO later away from the midline; the GO waits for price to come back and hold the midline again (owner Dec 10 20:52).

**Entry:**
- `SIDE_WINNING`: on the second of two 5m candles **in a row** in the trade direction (owner C).
- `EMA10_RIDE`: a **market order at the GO** (owner Dec 10 21:14). The midline-limit plan is on hold and not published (`entryPlan` is always null).
- Every entry also needs: price inside the zone or its buffer (15% of the zone width, min 2 pts, approach side only), the same Engine 26 visit, and healthy data.

**What ends a GO:** chop; the other side winning; the next zone reached; for a ride, a 10m close across the EMA10. **Leaving the zone never ends a GO, and there is no time limit.** Leaving the zone does stop new entries.

**What blocks a new GO:**
- price not in the zone or its buffer;
- anything before Engine 26's exact visit start;
- the GO candle already reached the next zone;
- rules 15, 16 and 16b (15 and 16b don't apply during a ride);
- stale data (last 5m candle more than 10 min old);
- short history (the 5m candles don't reach back to the visit start);
- price feed problems (no snapshot price, or it disagrees with the 1m bars).

All of these fail closed: no new GO, entry "no", record unhealthy.

**Other engines:**
- **Engine 22** is an alert only. When a Submicro fib is within the buffer of the midline, it wakes the Chart Reader and the Engine 22 Zone Learner. It never makes or blocks a GO; Rule C1 (Engine 22 veto, PR #673) is separate and still pending.
- **Engine 18** is context only.
- **Engine 4** is never read by Engine 3. Engine 6 still requires Engine 4 v8 to confirm the same side in the same visit (two completed 5m bars), including for rides.

**Deleted (owner Dec 10):** grades, held break / 3 tests / acceptance as signals, edge sweep, liquidity grab, first-bar-back wait, sirens, the 60-minute limit, "Engine 18 defender must match", and Engine 6's 8-point target check for the new engine. **Zone Lab learns grading** (`docs/engine3/GRADING.md`); it never gates a trade.

**Stateless:** every cycle rebuilds everything from candles (no state file). Visit and approach side come from Engine 26 location v3.

## 3. Where to read it (fields Engine 28 should use)

| What | Path in the strategy snapshot (`strategies.intraday_scalp@10m`) |
|---|---|
| Full new record | `confluence.context.reaction.engine3Next` (schema `engine3.next.record.v1`) |
| What Engine 6 reads (v7-shaped) | `confluence.context.reaction.engine3V7` with `engine3Source: "next"`, `nextSchema` |
| Old v7, not trading | `confluence.context.reaction.engine3V7Legacy` |
| Engine 6 gate | `confluence.context.reaction.engine3V7LiveGate` (`engine3Source: "next"`) |
| Engine 6 permission | `permission.paper` (`engine3Source: "next"`, reason code `ENGINE3_SOURCE_NEXT`) |

Key fields of `engine3Next`: `state` (WAIT / GO_LONG / GO_SHORT), `winning`, `negotiating`, `go {side, signal, startMs}`, `lastGo {…, endReason, endMs}`, `entry {ok, candlesInDirection, needed, atMs}`, `entryOk` ("yes" / "no"), `alerts {engine22, negotiation, warning}`, `ride`, `zone`, `price`, `priceInZoneOrBand`, `visitId`, `visitStartMs`, `approachSide`, `health {ok, warnings}`, `reason`.

**Endpoints:** `GET /api/v1/engine3/next/latest`, `/api/v1/engine3/next/day` (day log with GO_START, GO_END, ENTRY_OK, alert events), `/api/v1/engine3/next/wakes`.

**New Engine 6 block codes for the new engine:** `ENGINE3_NEXT_PROMOTION_NOT_READY` (switches half on), `ENGINE3_NEXT_SCHEMA_INVALID` (bad or errored record), `ENGINE3_NEXT_STALE_AFTER_ROLLBACK`, `ENGINE4_V8_COMPLETED_BAR_EVIDENCE_INVALID` (Engine 4's two bars missing, not distinct, not completed, or before the visit).

## 4. What this means for Engine 28's code (to do; owner decides)

1. **Pipeline Doctor (`engine28a/buildPipelineDoctor.js`)** still reads the old v5 Engine 3 (`paperScalpReaction`) and the old Engine 4 (`engine4AuthorizedReactionParticipation`). With the new engine live it can name the wrong first failing engine. It should read `engine3Next` / `engine3V7` (source "next") and `engine4V8`.
2. **GO-limit backup (`engine28GoLimit/engine6GoLimit.js`)** works only with v7: it reads `v7.go.limitPrice` / `maxMinutes` and requires `engine3Source === "v7"`. With the new engine it never allows (fails closed). The switch `ENGINE6_GO_LIMIT_BACKUP_ENABLED` is off. Whether it comes back is the owner's call, after the ride limit order (on hold) is decided.
3. **What-If log / Coach / Backtester:** grade the new engine with its own signals (`SIDE_WINNING`, `EMA10_RIDE`), not v7 paths or grades. There are no grades now. A GO's end reason is in `lastGo.endReason`.
4. **Replay:** `scripts/research/engine3Next/runReplay.mjs` uses Engine 26's own visit code and the live entry rules (mode `LIVE`). Old-data results check behaviour, not profit (owner Dec 10 15:07).

## 5. Bots around the new engine

- **Chart Reader** (shadow): woken by the negotiation and Engine 22 alerts.
- **Engine 22 Zone Learner:** every 30 min during all ES futures hours (:05 and :35 CT); daily wrap at 16:05 CT opens a docs PR for the owner.
- **Zone Lab daily learner:** 15:13 AZ weekdays; learns grading.
