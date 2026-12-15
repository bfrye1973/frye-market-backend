# Volume Turn add-on (for Engine 4) — locked game plan

Owner-approved direction: **Dec 11 2026, 20:38 AZ** (Brian: "yes"). Manager: Claude (Engine 29 Manager). Plain-language plan; details are settled in the check step.

## The problem
Engine 4 reads volume. Its GO comes too late — at the bottom of the zone. Engine 3 (price action at the zone) is mostly right. We want Engine 4's volume read to turn **closer to the zone midline**.

## The fix
A small **add-on next to Engine 25**. It reads Engine 25's numbers **read-only** and never changes any Engine 25 value. It runs in **shadow** (logs only) on every finished 10-minute candle.
**Engine 29 is left out** of this (Brian, 20:26–20:29): Engine 29 = what ES price is doing; this add-on = what volume is doing. Engine 4 combines them.

## Who does what
| Who | Job |
|---|---|
| Engine 3 | Price action at the zone (unchanged) |
| Engine 29 | What ES price is doing (Parent move, v2 10m read). Not in this add-on. |
| Engine 25 | Whole-market stock and volume numbers (source, unchanged) |
| Volume Turn add-on | Turns Engine 25 numbers into an early "turning" read |
| Engine 4 | Combines everything and **owns the vote** (D2, Dec 11 20:00) |

## What the add-on watches (finished 10m candles only)
1. **Who is winning the volume** — % of stock volume buying, % of stocks up (Engine 25 10m `advancingVolumeSharePct`, `advancingBreadthPct`).
2. **1H rolling over** — 1H still on one side, 10m flipped to the other side **2 readings in a row** → early warning the 1H is about to turn.
3. **Speed of the turn** — e.g. buying 30% → 42% → 55% = sellers fading before the flip.
4. **Divergence** — ES makes a new 10m low, but **QQQ, RSP, MDY** do not make new lows and **VIX** does not make a new high. Count how many of 4 do not confirm (more = stronger). Same in reverse at highs.
5. **Agreement** — volume and stocks turning together = STRONG; only one = WEAK; opposite = SPLIT.
6. **Where in the zone** — each reading records zone and position (top / middle / bottom) so we can prove it helps. Owner zones read-only.

## What Engine 4 gets
One read: **TURNING_TO_BUYERS / TURNING_TO_SELLERS / NONE**, strength, and the numbers behind it, with freshness labels (stale data never shown as new). Evidence only — never a buy/sell word, never a vote.

## Steps
1. **Check (no code):** does Engine 25 really update every 10 min (Dec 11 it was every 10–21 min)? What would faster updates cost? Do we already have QQQ / RSP / MDY / VIX finished 10m data (reuse, no double fetch)?
2. **Build in shadow** (logs only, nothing live changes), tests on synthetic data, green CI.
3. **Live testing from Mon Dec 14** (stock market opens 7:30 AM AZ). Score for 2–3 weeks: did it turn before the zone middle, vs Engine 4 today? (Engine 4 Volume Lab can score it.)
4. **Brian decides** whether Engine 4 uses it.
5. **Dashboard line** on the Engine 25 cockpit — only after Brian approves a preview.

## Research backing (Dec 11)
Engine 25's 10m sector cards caught both of the day's turns within ~10 min, while the 1h cards lagged ~1 hour; the 10m-vs-1H gap was the early signal both times. Details: [TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md](../engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md). A 10m cards **v2** runs in shadow beside v1 (approved 21:23).

## Left out (agreed)
Credit, financials, small caps (**IWM**), **DIA** (30 price-weighted stocks; RSP is better), **SPX** (moves with ES almost point for point), speed into the edge and sweep/reclaim (Engine 3's job). Squeeze = warning only. IWM can be added later if scoring shows a gap.

## Parked for the Engine 25 rewrite (found Dec 11)
- Engine 25's 30-minute observation has not updated since **Oct 30** (always UNAVAILABLE).
- The distribution-pressure feed Engine 6 receives (`engine6AdvisoryContext.marketHealth.distributionPressure`) is empty (all null).

## Owner approvals needed
This direction (**approved Dec 11 20:38**), any extra data cost (faster Engine 25 updates), each merge, the dashboard preview, and Engine 4 using it after scoring.

## Timeline (Brian, Dec 11 20:40: "start live testing after we get this done this weekend")
- **Sat Dec 12:** add-on check step → build in shadow → PR for owner merge.
- **Sun Dec 13 (before ES opens 4 PM AZ):** Engine 29 Step 3 and Step 5 (shadow); deploy while the market is closed.
- **Mon Dec 14 on:** live testing — add-on logs every 10 min; Engine 29 v2 10m read runs beside v1.
- **Later:** Engine 29 Step 6 (cutover) only after live testing proves v2; Engine 4 use after scoring. Then the Engine 25 rewrite folds the add-on in.
- Engine 29 rewrite does **not** wait for the 2–3 week scoring; both run side by side.

## v2 inputs + owner sequence (Dec 14 2026, shadow) — supersedes PR #802's v1 inputs
Owner 09:26 AZ: "start the volume turn work in shadow, and build the preview". Cards v2 went live the same morning.
- **Inputs:** Engine 25 cards v2 readings from the private data repo (`data/engine25_cards_v2.json`, today's missing candles from `data/history/YYYY-MM-DD/HHMM.json`, at most 40 per run, 4 at a time, 25 s budget), read with `INDEX_CARDS_V2_READ_TOKEN` via `cardsV2Switch.readV2RepoPath` (read-only, same repo/branch as the live switch). Market totals from the `all` view's **first published revision** (as the scorer); per-sector `volumeBuyPct`, `stocksUpPct`, `unusualVolume`, `rvolDirectionalPct`, `status` for 10m and 1h; `sp500` view totals shown beside.
- **No v1 fallback:** token missing / fetch failed / invalid / run status not OK / latest candle > 20 min old during the session / latest reading not OK → `status.read = V2_UNAVAILABLE` + `reason`. Before today's first v2 candle: `WAITING_FIRST_CANDLE`.
- **#802 read kept** (TURNING_TO_BUYERS / TURNING_TO_SELLERS / NONE, strength, speed, divergence, agreement, zone), now on v2 numbers. A reading counts only when the v2 run status, the view status and both metrics' own statuses are OK (THIN rule); a not-OK reading or a missing candle breaks the "2 in a row" run.
- **Owner sequence (live):** same rules as `scripts/score_engine25_10m_turns.py` (`find_weakens`, `find_bursts`, `find_flips`, firing rule; band 5, confirm 2, SEQ_DEFAULTS). Port: `services/core/logic/engine25/volumeTurn/ownerSequence.js`. Parity: `services/core/tests/fixtures/engine25VolumeTurn/sequenceParity.json` (synthetic; expected values from the Python scorer) checked by `engine25VolumeTurnParity.test.py` and `engine25VolumeTurnV2.test.js`. Rule changes go into the Python file first.
  - `oneHourWeakening {active, direction BUYERS_FADING | SELLERS_FADING, side TOP | BOTTOM, sinceCandleUtc, pointsTowards50, metric, from, to, hoursInRun}` — active while the latest weakening hour is within 240 min (the sequence window). Weakenings in consecutive hours are one run; `sinceCandleUtc` = the run's first hour (its last 10m candle).
  - `tenMinBurst {active, candleUtc, unusualVolumeX, flipDirection TO_BUYERS | TO_SELLERS, flipMetric(s), afterWeakening}` — active while the burst candle is within 2 candles of the latest reading. `unusualVolumeX` = unusualVolume ÷ max(median of prior OK readings (≤ 6), 5).
  - `sequence {state NONE | WEAKENING | BURST_AFTER_WEAKENING, wrongOrder}` — BURST_AFTER_WEAKENING = an active burst with a same-side weakening in the prior 240 min (the scorer's "firing"). `wrongOrder` (live reading of the scorer's rule) = weakening active and a same-side burst came in the 240 min before the run's first weakening, none after.
  - Evaluated at each reading's **availability time** (v2 `publication.publishedAtUtc`) on readings and finished ES 10m bars known by then — no lookahead.
- **Files** (own only, `/var/data/replay/engine25-volume-turn/`): `state.json`, `turns-YYYY-MM-DD.jsonl` (each finished reading once), `markers-YYYY-MM-DD.json` (keyed once; `firstSeenAtUtc` kept).
- **Routes (read-only, core service):** `GET /live/engine25-volume-turn` → `{ok, date, state, markers}`; `GET /live/engine25-volume-turn/history?date=YYYY-MM-DD` → `{ok, date, markers, readings (compact), reason}` (bad date → 400). Markers: `WEAKENING_START | BURST | SEQUENCE_COMPLETE`, `candleStartUtc`, `candleEndUtc` (the 10m candle the marker sits on), `availableAtUtc`, `direction`, `side`, `numbers`.
- Data calls: 1 GitHub contents read per run (+1 listing and the missing files only when a candle was missed). Bars as in #802 (QQQ/RSP/MDY/VIX + ES, one fetch per run with a new reading). No new paid data.
- Dashboard preview: frontend `/engine25-volume-turn-preview` (Turn Watch strip + ES 10m chart with markers, "SHADOW — evidence only"). Live page untouched.
- Engine 4 does not read any of this until scoring and the owner say so.

### Review fixes (Dec 14, Engine 25 reviewer + Sentinel on #854)
- `sequenceStatus {status OK | UNAVAILABLE, reason, asOfCandleUtc}` on every reading, in `state.json` and in the markers file. Reasons: `ES_BARS_MISSING`, `ES_BARS_STALE` (last finished ES bar > 20 min before the reading), `V2_READING_NOT_OK`, `SEQUENCE_ERROR`, or the v2 status. When UNAVAILABLE, `oneHourWeakening` / `tenMinBurst` / `sequence` are **null (unknown)**, never "no weakening"; markers are not updated.
- v2 not OK → `ownerSequence` is cleared (only `lastOwnerSequenceAsOfCandleUtc` kept); BURST_AFTER_WEAKENING is never shown under V2_UNAVAILABLE. A new session never carries the previous day's sequence.
- Every value comes from the **first published revision** (totals, sp500, sectors, 1h). Missing there → null, never filled from a later revision (publisher revisions keep totals only, so sectors are null after a replace). Readings carry `revision`, `latestRevision`, `firstRevisionUsed`.
- Live refresh: the shadow step runs **last**, after every required step, with its own 50 s timeout (killed, code 124, non-fatal); the job caps itself at 45 s.
- Routes return **reason codes only** (`errors`, `reason`, `reasonCodes` reduced to their CODE parts). `GET /live/engine25-volume-turn` adds `status: OK | STALE` (`STATE_NOT_UPDATED` when `state.updatedAt` is > 20 min old during the regular session), `stateAgeMs`, `sequenceStatus`.
- Logging idempotent: a candle already in `turns-YYYY-MM-DD.jsonl` is never appended again; the history route also dedupes by candle (first line wins).

## Extended stock sessions PRE / POST (Dec 14 2026, shadow) — branch `engine25-volume-turn-extended-20261214`
Owner 14:52 AZ: extend the Volume Turn to all ES hours. Part A = stock cards in PRE (04:00–09:30 ET) and POST (close–20:00 ET). Overnight futures = Part B (separate PR).
- **Inputs:** the cards v2 extended files (`data/extended/engine25_cards_v2_extended.json` + `data/extended/history/`), same token and reader (`readV2Readings({ phase })`). A file must carry `phase` PRE/POST, else refused. REGULAR reading unchanged.
- **Streams:** REGULAR (unchanged, runs first), PRE, POST — each with its own series, log, markers and owner sequence. State: REGULAR stays at the top level (unchanged fields); new `session` (PRE | REGULAR | POST | OUTSIDE_STOCK_PHASES) and `phases.PRE` / `phases.POST` `{session, source: STOCK_CARDS_V2, lowerConfidence: true, active, sessionDate, updatedAt, v2, tenMinute, hourly, turns, ownerSequence, sequenceStatus, status}`. Every reading carries `session`; extended readings and markers carry `lowerConfidence: true`.
- **Sequence restarts at every phase boundary** (#805: "no cross-phase lookback"): a POST reading never uses REGULAR 10m or 1h rows, and the 1h rule needs 3 contiguous hours inside the phase (PRE from ~07:00 ET, POST at 19:00/20:00 ET). ES bars for the new-extreme check stay continuous (ES is one market across the boundary) — flagged for owner review.
- Same rules otherwise (scorer = source of truth; THIN / not-OK readings break the run; v2 missing/stale → `V2_UNAVAILABLE`, `WAITING_FIRST_CANDLE` until the phase's first candle; never "no turn").
- **Files:** `turns-PRE-YYYY-MM-DD.jsonl`, `markers-PRE-YYYY-MM-DD.json` (and POST). REGULAR files keep their names.
- **Routes:** `GET /live/engine25-volume-turn` adds `currentStockPhase`, `phaseStatus {PRE, POST}` (OK / STALE after 20 min in its phase / PHASE_CLOSED / NO_STATE) and `markersBySession {PRE, POST}`; REGULAR `status` / `markers` unchanged. `GET /live/engine25-volume-turn/history?date=&session=PRE|POST` (default REGULAR; other → 400 `BAD_SESSION`).
- **Markers file status (manager, for frontend #329):** both routes add `markersFile` (`OK` | `NOT_FOUND` | `READ_FAILED` | `FILE_TOO_LARGE`) and `markersReason` (`MARKERS_<status>` or null) next to `markers` (history: for the requested session), so "no markers file" (unknown) is never read as "no turns".
- **Switch:** `ENGINE25_VOLUME_TURN_EXTENDED_ENABLED` (default on; `0` turns the extended streams off). With the cards extended workflow still OFF, PRE/POST show `V2_UNAVAILABLE` (no file) — honest, never "no turn".
- **Budget / isolation (review fix):** the REGULAR state is written (atomic) **before** any other stream runs; each extended stream then writes its own section. A slow or hanging extended read can never drop the regular reading. Each extended stream's history backfill is capped at 8 s (REGULAR keeps 25 s); job cap 45 s unchanged. The REGULAR block keeps `status.read = "SESSION_CLOSED"` when the regular phase is closed (frontends #324 / #329 read that).
- **Route status per phase (review fix):** `phaseStatus[s]` = the stream's own state — `STALE` (no state / not updated for 20 min while open), the stream's unknown read passed through (`V2_UNAVAILABLE`, `WAITING_FIRST_CANDLE`, …), `SEQUENCE_<reason>` when the sequence is unknown, `OK` only when the stream read OK and is fresh; `PHASE_CLOSED` / `NO_STATE` when closed. `markersBySession[s] = { markers, markersFile, markersReason }`.
- **Known limits (honest STALE, not "no turn"):** the Volume Turn step runs inside the Engine 25 live refresh, which runs only while CME is open. So POST is **not read during the 17:00–18:00 ET halt** (Mon–Thu the 18:00 ET run backfills those candles from history, labelled late) and **Friday POST after 17:00 ET is never logged**. `phaseStatus.POST` shows STALE then.

## Overnight from index futures — source INDEX_FUTURES (Dec 14 2026, shadow, Part B) — branch `engine25-volume-turn-overnight-20261214`
Owner 14:52 AZ. Stocks are effectively closed 20:00–04:00 ET, so the overnight read comes from the four index futures. **All rules below are Builder choices, draft — flagged for owner review.** Code: `logic/engine25/volumeTurn/futuresParticipation.js` (pure), `readInputs.readIndexFuturesBars`, `jobs/updateEngine25VolumeTurn.js` (`runFuturesStream`).

**Data (no new cost):** ES, NQ, RTY, YM finished 10m bars from the existing futures provider (`fetchFuturesAggs`, Polygon futures aggs — the same source as `/api/v1/futures/ohlc`). Contract per root from the **shared resolver** `resolveFuturesContract` (Engine 11): explicit > `ES_CONTRACT_OVERRIDE` / `FUTURES_<ROOT>_CONTRACT_OVERRIDE` > nearest settlement then volume. No new resolver. Forming bars dropped; a candle is read ≥ 2 min after it ends. Calls: 4 aggs (3 days) + the resolver's cached snapshot per 5-min run; once per Globex session a 40-day fetch for the baseline.
- **Found 2026-12-14 (live `/api/v1/futures/ohlc?debug=1`):** ES = ESH7 (override), but NQ / RTY / YM = **Z6** (nearest settlement, expires Dec 18) — no override for them. Readings carry `contracts` and `contractMonthMismatch: true` in that case (contract month parsed with the shared `parseExplicitFuturesContract`: month code + year digit, so ESH7 = NQH27). **Review fix:** a mismatched root keeps its direction (same index) but is **left out of the RVOL-weighted metrics** (`upVolumeSharePct`, `compositeRvol`; its volume vs baseline is distorted by the roll: the rolled-off month reads very low); readings, rows, markers state carry `lowerConfidence: true` and `excludedFromWeighted`, reason `CONTRACT_MONTH_MISMATCH`. With 3 roots excluded the weighted metrics are not OK and the read is UNKNOWN until the overrides are set. Futures 10m bars checked on the clock grid (300 of 300 live ES bars at :x0, 2026-12-14). Engine 11 / owner: set `FUTURES_NQ_CONTRACT_OVERRIDE=NQH7`, `FUTURES_RTY_CONTRACT_OVERRIDE=RTYH7`, `FUTURES_YM_CONTRACT_OVERRIDE=YMH7` if they should follow ES (existing mechanism; not changed here).

**Session:** CME Globex Sun 18:00 ET → Fri 17:00 ET, daily halt 17:00–18:00 ET. `tradeDate` = ET date the Globex session ends. Exchange holidays are not modelled (a closed holiday shows as missing bars → STALE / UNAVAILABLE, never "no turn"). Label of a moment (`session`): **SESSION_CLOSED only when ES is closed**; else the stock phase PRE / REGULAR / POST if one is open; else **OVERNIGHT** (also on NYSE holidays when Globex trades). `source` = INDEX_FUTURES in OVERNIGHT, STOCK_CARDS_V2 in PRE / REGULAR / POST, null when closed. The futures stream runs in **every** Globex hour (also beside the stock cards); its sequence restarts at each Globex session (trade date), not at stock phase boundaries (one continuous market).

**Per instrument, per finished 10m candle:**
- Direction = close vs the previous 10m close of the same Globex session (that candle must exist); first candle of the session (18:00 ET) = close vs open.
- RVOL = volume ÷ baseline of the **same ET clock slot** (Engine 4 Session Clock idea: 02:10 ET vs 02:10 ET of earlier sessions): median over the last 20 complete Globex sessions, ≥ 5 sessions with a bar in that slot, else null (never 1).
- **Roll guard:** a baseline session counts only if its total volume ≥ 50 % of the latest complete session's total — after a roll the new front month's thin pre-roll sessions drop out (RVOL null until 5 sessions exist). Baseline rebuilt when a contract changes.

**Across the 4 (10m reading):** `instrumentsUpPct` = up ÷ (up + down); `upVolumeSharePct` = RVOL-weighted up share (weights = RVOL clamped 0.25–4, same as cards v2); `compositeRvol` = median RVOL (needs ≥ 3 with a baseline). Status: ES missing or < 2 instruments → UNAVAILABLE (values null); 2 → THIN; ≥ 3 → OK. Metric status OK needs ≥ 3 directional (and ≥ 3 with a baseline for the weighted metric).
**1h reading (clock hours :00–:00 inside the session):** per instrument the hour's last close vs the previous hour's last close (both final 10m candles needed; first hour = vs the hour's open). `instrumentsUpPct` on hour directions; `upVolumeSharePct` = RVOL-weighted share of **up 10m candles inside the hour**, over the 4 (continuous, like "% of volume buying"). Status OK needs ES + ≥ 3 instruments with the hour's final candle.
**Point in time:** each 10m / 1h reading is stored **once**, the first time it is computed, with `availableAtUtc` = that run's time; an OK reading is final at once; a THIN / UNAVAILABLE candle is re-read until 15 min after its end, then stored as it is (`firstComputedLate` / `loggedLate` when first computed > 15 min late — 10m rows, 1h rows and markers alike, e.g. the backfill of a session's first run).

**Owner sequence on futures (same rule shapes and numbers as `score_engine25_10m_turns.py`; metric names swapped via `ownerSequence.js` cfg, stock defaults unchanged):**
- **1h weakening:** `instrumentsUpPct` or `upVolumeSharePct` moves ≥ 10 pts toward 50 from its side over the last 2 completed hours (3 contiguous hourly readings, all OK), while ES makes a new high (TOP) / low (BOTTOM) in that window vs the prior 120 min.
- **10m burst:** a reading (status OK, weighted OK) with `compositeRvol` ≥ 2 × max(median `compositeRvol` of the prior ≤ 6 OK readings of the session, **1.0**) and a confirmed flip (2 readings in a row past 50 ± 5) of `upVolumeSharePct` or `instrumentsUpPct` within 2 candles. Floor 1.0 = "normal for this time of day" (stock rule floor = 5 stocks).
- Sequence: BURST_AFTER_WEAKENING = active burst with a same-side weakening in the prior 240 min; wrong order as for stocks.
- **#802 read** (TURNING_TO_BUYERS / TURNING_TO_SELLERS / NONE, strength, speed, agreement) on the same rows (`upVolumeSharePct` in the "volume" slot, `instrumentsUpPct` in the "stocks" slot; `numbers.metricKeys` says so). Divergence: ES new 10m low/high not confirmed by **NQ / RTY / YM** (count of 3; no VIX overnight).
- Not OK reading (THIN / UNAVAILABLE / a metric not OK) → **read `UNKNOWN`** with reason `FUTURES_READING_<status>` (or `FUTURES_READING_NOT_OK`), never NONE; `sequenceStatus` UNAVAILABLE (`FUTURES_READING_THIN` / `_UNAVAILABLE`); ES bars missing / stale → UNAVAILABLE; futures unreadable → `status.read FUTURES_UNAVAILABLE`, sequence cleared. Never "no turn".
- Note: with only 4 instruments `instrumentsUpPct` moves in steps of 25–33 pts; the 10-pt weakening threshold is easy to meet on it — owner review after a few nights of logs.

**State / files / routes:** `state.session`, `state.source`, `state.inputs`, `state.futures {source INDEX_FUTURES, session, tradeDate, contracts, contractMonthMismatch, baseline, tenMinute, hourly, turns, ownerSequence, sequenceStatus, status}`. REGULAR block (review fix): `status.read` stays **SESSION_CLOSED** when the regular phase is closed (frontends #324 / #329 read it); new `regularPhase` (OPEN / PHASE_CLOSED) and `status.phaseState: PHASE_CLOSED` say it is the stock phase. Top-level `session` is SESSION_CLOSED only when ES is closed. Top-level `tenMinute` / `hourly` / `turns` / `ownerSequence` / `status` are the **REGULAR stream only** (extended in `phases`, futures in `futures`). Every reading and marker carries `session` and `source`. Files: `turns-FUTURES-<tradeDate>.jsonl`, `markers-FUTURES-<tradeDate>.json`, `futures-baseline-<tradeDate>.json`. `GET /live/engine25-volume-turn` adds `esSession` (read time), `futuresStatus` (the stream's own state: OK only when it read OK and is fresh; STALE after 20 min while ES is open; FUTURES_UNAVAILABLE / WAITING_FIRST_CANDLE / UNKNOWN / SEQUENCE_<reason> passed through; SESSION_CLOSED) + `futuresReason`, `futuresLowerConfidence`, `futuresStateAgeMs`, `futuresMarkers`; `GET …/history?source=INDEX_FUTURES&date=<tradeDate>` (with `markersFile` / `markersReason`; current body adds `futuresMarkersFile` / `futuresMarkersReason`).

**Scheduling (checked 2026-12-14):** Render cron `Engine25 Live Refresh` runs `*/5 * * * *` (24/7). The route runs the full LIVE step list (Volume Turn last) whenever CME is operating (`resolveSystemOperatingSession`); only during the daily halt / weekend it switches to `closedEquitySync` (participation only). So the Volume Turn step already runs in all ES hours — **no scheduling change** and no other step touched (live state stamped 21:55Z after the stock close, nothing after the 22:00Z halt). Risk kept as is: a failing **required** LIVE step overnight stops the refresh before the Volume Turn step (same as in the day). Switch: `ENGINE25_VOLUME_TURN_FUTURES_ENABLED=0` turns the futures stream off (default on).

**Run order and budget (review fix):** REGULAR state written first → PRE / POST streams (each writes its section) → futures. Futures runs always when it is the source (OVERNIGHT) or in the 20-min catch-up after the halt; in stock phases only if the run is < 20 s old (`FUTURES_SKIPPED_NO_TIME` otherwise — the route then ages it to STALE). Its bar read is raced against `ENGINE25_VOLUME_TURN_FUTURES_BUDGET_MS` (default 12 s) → `FUTURES_UNAVAILABLE` / `FUTURES_READ_TIMEOUT`. A slow provider never blocks or drops the regular reading.

**Known limits:** CME holidays are not modelled (Christmas: `session` OVERNIGHT, futures STALE / UNAVAILABLE — honest). The step does not run during the daily halt or the weekend, so nothing is logged then (by design: ES closed).
