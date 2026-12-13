# Engine 25 — Index Sector Cards v2 (10m + 1h, SHADOW)

Owner: Brian. Builder: Engine 25 Builder (Claude). Reviewer: ChatGPT Index Sector Manager + Index Sector teammate (#805, #806). Audit: `INDEX_CARDS_AUDIT_2026-12-12.md`.
Status: **shadow, OFF until the owner turns it on. 1h reading OFF unless `ENGINE25_CARDS_V2_1H_ENABLED=1` (owner OK pending). Output only to a private repo (Massive plan = individual use).** v1 cards, Market Meter header metrics and Engine 25 inputs are unchanged. Evidence only — no trade words, no vote. Thresholds are a draft until shadow scoring picks them.

## One scan, two timeframes
- One Polygon call per stock per run (10m candles, 6 calendar days). The 1h reading is built from the **same 10m candles** when a session hour completes.
- **Session:** NYSE regular session from an exchange calendar (holidays, early closes, DST; years 2026–2028 verified against nyse.com). Off-session candles are never used. Outside the session nothing is published; status says why (`SESSION_PRE_OPEN`, `SESSION_CLOSED`, `SESSION_CLOSED_WEEKEND`, `SESSION_CLOSED_HOLIDAY`).
- **10m candles:** slots from 9:30 ET. **1h candles:** session hours 9:30–10:30 … 14:30–15:30, then **15:30–16:00 (30 min, `partial: true`)**; on early-close days the last hour is 12:30–13:00. Hour bar = first open, max high, min low, last close, sum of valid volume. No forward fill; stocks whose last 10m slot of the hour is missing are counted (`closeNotAtHourEnd`).

## Per stock, per candle
- Counts only with a bar at **this** candle. Separate counts: `fetchFailed`, `noCurrentCandle`, `invalidBar` (bad OHLC), `volumeInvalid` (missing/negative).
- **Direction:** close vs the **immediately preceding** slot/hour close; if that bar is missing → `directionUnknown` (no older close used). First slot/hour of the day: close vs open (**bar direction**), with the overnight **gap** reported separately (`gapUp/gapDown/gapFlat/gapUnknown`, first 10m slot only).
- **New high / new low:** close vs the high/low of the prior **2** contiguous candles (10m and 1h); 1h also prior **3** hours (`breadth3Pct`). Not contiguous → not counted.
- **3-close momentum:** contiguous only (`momentum3Pct`), kept for continuity with v1.
- **Relative volume:** volume ÷ median volume of the same slot over the last 20 sessions (1h: sum of the hour's slot medians). Stocks without a baseline are left out of weighted metrics — never weight 1.

## Per view (`all` = 5,470 universe; `sp500` = "S&P 500 constituents", list as of 2026-12-07) and per sector
- `stocksUpPct`, `volumeBuyPct` (raw share: up-volume ÷ (up + down volume)), `breadthPct`, `momentum3Pct`; exploratory `volumeBuyPctVolTimesRvol` and `rvolDirectionalPct` (null unless ≥ 70 % of directional stocks have a baseline; `baselineCoveragePct`, `weightedStatus`).
- Every denominator: `eligible, observed, up, down, unchanged, directionUnknown, validVolume, nhnlEligible, nh, nl, mom3Eligible, …`.
- Status (provisional, shadow): `UNAVAILABLE` (none observed or > 20 % failed — values null), `DEGRADED` (> 5 % failed), `THIN` (coverage < 50 % or directional stocks < floor = max(5, min(25, ceil(0.2 × eligible)))), `OK`. Each metric also has its own status (`metricStatus`: OK / THIN / NO_EVENTS / UNAVAILABLE); NH/NL and momentum need ≥ 5 events.
- Volume reconciles: `totalValidVolume` = up + down + unchanged + unknown volume, with each share published.
- 1h endpoint rule: direction, breakout, momentum and RVOL need the hour's final 10m slot (and the previous hour's for direction); otherwise UNKNOWN. Slow comparator `breadthSlow10Pct`: hour high/low vs prior 10 session hours (session analog of legacy v1 1h).
- Calendar outside 2026–2028 → `CALENDAR_UNVERIFIED` (fails closed). Baseline file rejected unless schema, session date and positive medians check out.
- Run status: `FEED_FAILURE` when > 5 % of the universe's requests failed (fails closed: no views), `LOW_COVERAGE` (< 50 %), `OK`.
- `v1RulesOnV2Input`: v1's own rules on the v2 fetch — a comparator only, not the live v1 output.

## Publishing (private repo `vars.ENGINE25_CARDS_V2_REPO`, branch `engine25-cards-v2`)
- Target candle pinned once at job start. Each file records `publication.publishedAtUtc` and `revision`; replaced readings keep `priorRevisions`. Scoring uses the first published value at its publication time (no backdating). `data/history/YYYY-MM-DD/HHMM.json` (AZ candle start) — one file per candle; replaced only by a better reading (status, then coverage) within 15 min of the candle end. `data/engine25_cards_v2.json` only moves forward. Push races retry from a fresh clone.
- Baseline: once per session day, only when a regular candle exists; kept in the GitHub Actions cache (not the repo). Missing/stale baseline → weighted metrics null.
- Workflow `engine25-10m-v2-shadow.yml` runs only when repo variable `ENGINE25_10M_V2_ENABLED=1`.

## Scoring (`scripts/score_engine25_10m_turns.py`)
- ES turns ≥ 15 pts (hindsight labels). Flip = 2 readings in a row past 50 ± 5, timed when the reading was **available** (v2 `builtAtUtc`, v1 publish time). Readings deduped by candle; the run resets on a missing candle and at each new session. Reports turns caught/missed, lag, ES points from the low/high, false flips, readings. 10m and 1h series; live v1 archive deduped by candle.
- **THIN rule (#805, #814):** a v2 reading whose view status or the metric's own `metricStatus` is not OK cannot confirm a flip and breaks the confirmation run.
- **Turn sequence (owner thesis, #814):** (a) **1h weakens** — 1h `stocksUpPct` or `volumeBuyPct` moves ≥ 10 pts toward 50 from its side over the last 2 completed hours (contiguous, all OK; may cross 50), while ES makes a new high/low in the prior direction (window extreme beats the prior 120 min). Each weaken records `spanMinutes` (minutes actually covered: 90 when the 30-min closing hour is in the span) and `partialHourInSpan`; the rule is the same. (b) **10m burst event** — a reading qualifies when it is OK (`weightedStatus` OK), `unusualVolume` ≥ 2 × max(median of the prior OK readings of the session, up to 6 — fewer in the first hour, none → 0 —, 5) (`--burst-floor`, so a jump from a quiet baseline counts) AND a confirmed `volumeBuyPct` or `rvolDirectionalPct` flip lands within 2 candles. Same-side qualifying readings within 2 candles of each other are **one event**, any metric (`flipMetrics` lists which flipped), timed at its first qualifying availability. (c) **Window** per turn starts at max(turn end − 240 min, end of the previous opposite turn); (a) in [start, turn end], (b) after (a) and by turn end + 20 min; also reported **caught strictly** = (b) by turn end. Each weaken and burst event is credited to at most one turn (the first eligible). **Wrong order** = both present but the burst came before the weaken (not counted as 1h only / 10m only). False alarm = a burst event with a same-side (a) in the prior 240 min that falls in no turn window after that window's weaken; counted per event. Reports caught / strict / missed / wrong order / false alarms / 1h only / 10m only, median lead (min) and ES points from the low/high. `score(window=…)` filters ES, series and readings. All numbers are CLI flags; draft until evidence.
- A 2–3 week comparison is evidence, not proof of prediction. Replay uses today's S&P list (survivorship bias, labelled).

## Polygon calls (owner to confirm plan/licence)
- ~5,484 calls per 10m run (v1 makes ~5,470 per run, twice per candle today) + 5,484 once a day for the baseline. One-time replay ~5,484 calls — not run without owner OK.

## Not in this PR (separate, owner preview first)
- Live v1 bug fixes (duplicate dispatch, weekend runs, 0/0 → UNAVAILABLE, 1h sector names).
- New stock-participation header metrics (Market Meter ETF/SPY metrics stay as they are — D9).

## Switching (v1 → v2 cards, #826) — OFF by default
**What switches:** only `sectorCards` in `GET /live/intraday` and `GET /live/hourly` (core service, `services/core/routes/live.js`; also wired in root `server.js`). Market Meter header metrics, `engineLights`, `intraday`, `hourly`, `meta` stay v1 (D9). Every consumer that reads cards through these routes switches together.

**Compat files (written by the shadow job, normal runs only, private repo branch `engine25-cards-v2`):** `data/compat/outlook_intraday_cards_v2.json` (each 10m candle) and `data/compat/outlook_hourly_cards_v2.json` (only when a 1h reading exists, i.e. `ENGINE25_CARDS_V2_1H_ENABLED=1`). Body: `schema, asOfUtc, candleStartUtc, candleEndUtc, sessionDate, status, sectorCards[11], colorState, colorStateIn, publication`. Same rules as `latest`: only move forward; the same candle is rewritten only on REPLACE.
- 11 cards, v1 names, `make_dashboard.py` ORDER, from the `all` view. `breadth_pct`=breadthPct; `momentum_pct`=stocksUpPct; `nh/nl/up/down` = v2 counts; `stocksScanned`=eligible; `stocksWithVolume`=validVolume; `advancingVolume`=buyVolume; `decliningVolume`=sellVolume; `unchangedVolume`=unchanged+unknown volume; `totalVolume`=totalValidVolume; `advancingVolumePct`/`decliningVolumePct` = share of total valid volume. Extras under `v2` (status, statusReasons, metricStatus, stocksUpPct, volumeBuyPct, momentum3Pct, rvolDirectionalPct, unusualVolume, coveragePct). UNAVAILABLE or missing sector → percentages null, `v2.status` says why.
- **Colors (D7, provisional, 10m and 1h, `outlook`):** inputs stocksUpPct and volumeBuyPct. Enter Bullish when both ≥ 55, enter Bearish when both ≤ 45; stay Bullish while both ≥ 51, stay Bearish while both ≤ 49; else Neutral. State = the previous published color for that sector and timeframe **in the same session** (a new session starts Neutral). A sector colors only when its status is OK and both inputs' `metricStatus` are OK; THIN / DEGRADED / UNAVAILABLE → Neutral. Thresholds: `publish --color-enterBull/--color-enterBear/--color-stayBull/--color-stayBear`.

**Switch (Render env, core service):** `INDEX_CARDS_SOURCE` = `v1` (default) | `v2`; `INDEX_CARDS_V2_READ_TOKEN` (required for v2); optional `INDEX_CARDS_V2_REPO` (default `bfrye1973/frye-market-data`), `INDEX_CARDS_V2_BRANCH` (default `engine25-cards-v2`), `INDEX_CARDS_V2_CACHE_MS` (60000), `INDEX_CARDS_V2_TIMEOUT_MS` (2500). Files are read through the GitHub contents API, cached 60 s (failures too), never waiting longer than the timeout.
- **1h is a true drop-in:** on `/live/hourly` the v2 cards take the **same sector names and order as the v1 hourly file being replaced** (e.g. Information Technology → `tech`, Health Care → `Healthcare`). A v1 name that cannot be matched one-to-one → v1 cards, reason `V2_NAME_MAP`. 10m already matches v1 (canonical names, ORDER). 1h cards keep `outlook` (extra field, manager 12-13).
- v2 response adds `indexCardsSource: "v2"` and `indexCardsV2: {asOfUtc, candleStartUtc, candleEndUtc, status, sessionState}`.
- **Falls back to v1 cards** (`indexCardsSource: "v1-fallback"`, `indexCardsFallbackReason`): `V2_TOKEN_MISSING`, `V2_FETCH_FAILED`, `V2_FETCH_TIMEOUT`, `V2_INVALID_FILE`, `V2_STATUS_NOT_OK` (status ≠ OK), `V2_CARD_COUNT` (not the 11 sectors in order), `V2_STALE` (during the NYSE regular session: 10m candle end > 20 min ago, 1h hour end > 90 min ago), `V2_NAME_MAP` (1h only), `V2_CALENDAR_UNVERIFIED` (outside 2026–2028), `V2_ERROR`.
- Outside the regular session the last v2 reading is served with `sessionState: "CLOSED"` (v1 overnight cards are not used).
- **Session start (manager 12-13):** until v2 has a candle of today's session, the last v2 reading is served with `sessionState: "WAITING_FIRST_CANDLE"` (10m) / `"WAITING_FIRST_HOUR"` (1h) — v1 early cards are pre-market-polluted. The stale clock starts when the first candle / hour completes: no v2 reading of today by 9:40 + 20 min (10m) or 10:30 + 90 min (1h) ET → `V2_STALE`. After that, normal `OPEN` rules.
- With `v1` (or unset) the routes return exactly what they returned before (same object; no new keys).
- `GET /live/index-cards-status` → `{source, v2Reachable, v2AsOfUtc, v2HourlyAsOfUtc, v2Check, lastFallbackReason, tokenConfigured, checkedAtUtc}`. It probes v2 even while the source is v1, so the owner can check before switching.

**Owner steps:**
1. Create a fine-grained GitHub token, **read-only** (Contents: Read) on `frye-market-data` only.
2. Render (core service) → env `INDEX_CARDS_V2_READ_TOKEN` = that token. Open `/live/index-cards-status`: `v2Reachable: true`, `v2Check: "OK"` during the session.
3. Render env `INDEX_CARDS_SOURCE=v2`. Switch back: `INDEX_CARDS_SOURCE=v1` (or delete it).
4. A setting change restarts the server: **not while price is at a zone** (Engine 26 must show WAIT).
