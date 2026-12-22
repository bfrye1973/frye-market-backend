# Engine 29 — intraday ES market character (v2 rewrite: #792)

**Owner:** Brian. **Manager / lead builder:** Claude Engine 29. **Independent reviewer:** ChatGPT Engine 29 (audits every PR at its exact SHA and every Replay claim).
**Plan of record:** Issue #792, Game Plan v2 (comment 7638411421), agreed by ChatGPT (7638429869) and approved by Brian (Step 0, Dec 11 16:19 AZ).
**Step 0 docs:** `docs/engine29/STEP0_FUNCTION_INVENTORY.md`, `STEP0_DEPENDENCY_INVENTORY.md`, `STEP0_BASELINE.md`.

## The one rule
Engine 29 answers **"what is ES price doing right now, intraday?"**, including squeezes, traps at the zones, and whether the rest of the market agrees. It is **confirmation-only**:
- it has no trading authority, permission, sizing, orders or execution
- it never uses buy or sell words
- its liquidity and trap lanes are `eligibleForEngine4:false` until a separate owner approval

## What Engine 29 v2 is (five lanes)
| # | Lane | Question it answers | Bars | Session |
|---|---|---|---|---|
| 1 | **Parent MOVE** | Which way is the current 30m move, and is it still alive? | completed 30m | ES Globex (all hours) |
| 2 | **Live 10m** | What is price doing in the last 10–20 minutes against the Parent (impulse, consolidation, momentum, materiality)? | completed 10m (v2) | ES Globex |
| 3 | **Squeeze v2** | Is there a real squeeze (abnormal ES move with internals lagging)? This is the **only** squeeze verdict. | 10m + Engine 25 internals | ES Globex; internals RTH only |
| 4 | **Liquidity / trap** | What is happening at Engine 26 zones and swing levels (test, sweep, rejection, accepted-then-lost trap)? | completed 10m events, completed 30m acceptance | ES Globex |
| 5 | **Market-control evidence for Engine 4** | Does the rest of the market agree with ES, and is breadth or volume starting to turn? | intraday 10m/30m | equity RTH; labelled `EQUITY_RTH_CLOSED` overnight, never carried forward |

**Lane 5's purpose (owner, Dec 11 16:21–16:23 AZ):** help Engine 4 decide **faster** without more wrong calls. Have the read ready before price reaches the zone edge, and flag turns early.
- It is built in shadow and judged on two numbers over the 104 Engine 4 zone-edge touches plus a 2-week live shadow: **minutes saved** and **wrong calls added**.
- Who owns the BUYERS / SELLERS / MIXED vote (the Engine 3 Market Reader or Engine 29) is owner decision D2.

**Moving out (owner D1, Dec 11 16:15 AZ):** the weekly 1W cross-market stress read (`structure/*`, the 8 `groups/*`, FRED, structural/overall state) goes to a shared read-only `logic/crossMarket/` module, with Engine 25 output byte-identical. Engine 25 is the next rewrite.

## Never change (Brian, Claude and ChatGPT all agree)
- No trading authority, permission, sizing or execution.
- Nothing overwrites the 30m Parent MOVE (not 10m, squeeze, Engine 25, broad confirmation, liquidity or trap).
- No Engine 25 recomputation. Engine 25 is read-only.
- Squeeze v2 math, weights, gates and thresholds are locked without owner-approved Replay evidence.
- The `engine29.downstreamContext.v1` shape is unchanged. v2 is added alongside, never in place (frozen by `engine29V1Golden.test.js`).
- Completed data only for state changes; no lookahead.
- Synthetic fixtures in tests; no raw licensed market data in the repo, CI artifacts or issue comments.
- Never present stale state as new. Required Parent / receipt failures fail closed.
- All #366/#367 repairs are preserved (crosswalk in the function inventory).

## Session and timeframe ownership
| Evidence | Clock | Outside its hours |
|---|---|---|
| ES 30m Parent, ES 10m live, squeeze ES side, liquidity/trap | ES Globex (Sun 18:00 – Fri 17:00 ET, daily break 17:00–18:00 ET) | n/a (it runs) |
| Engine 25 breadth / volume share / sectors, ETF cross-market | US equity RTH | `EQUITY_RTH_CLOSED` / unavailable. Never yesterday's value shown as current. |
| 1W weekly read | weekly | moves to `crossMarket/` |

## How it runs today (v1)
- **Builds:** the Render cron "Engine29 Live Refresh" posts `/api/v1/engine29/update` every 3 min during Globex.
- **Writes:**
  - `services/core/data/engine29-cross-market-stress.json`, plus a durable copy
  - an append-only receipt `/var/data/replay/engine29/YYYY-MM-DD/` (`downstreamContext.v1`)
- **Feeds:** ES Replay snapshots via `selectEngine29ReplayContext` (no lookahead).
- **Consumers and the fields they read:** see `docs/engine29/STEP0_DEPENDENCY_INVENTORY.md`.
- **Size today:** ≈24.4k lines (14.2k logic, 6.6k tests); about 650 KB of output per build, 304 KB of it raw ES bars.

## Build sequence (each step is its own PR, needs Brian's go-ahead and ChatGPT's exact-SHA sign-off)
| # | Step | Behaviour change | Status |
|---|---|---|---|
| 0 | Baseline: golden v1, dependency inventory, function inventory, Replay extractor, this file | none | **Merged (#793, Dec 11)**; receipt scan run Dec 11 (#792) |
| 1a | Compact public output (no raw bars), protected raw path, auth/CORS audit | API contract, versioned | **Merged (#794, Dec 11 17:23)**; live GET 657 KB → 379 KB |
| 1b | Durable trap campaign + migration; atomic receipts; one process-wide build lock | builds can be skipped (logged) | **Merged (#795, Dec 11 17:45)** |
| 1c | Per-lane isolation (`UNAVAILABLE` with reason), fail closed for Parent/receipt, `engine29Health` (OK / STALE / MISSING / UNAVAILABLE / NOT_APPLICABLE / SESSION_CLOSED, `criticalDataDegraded`), session-aware freshness in **shadow**; v1 `dataDegraded` kept until consumers migrate | additive | **Merged (#796, Dec 11 18:53)** — Step 1 complete |
| 2 | v2 live-10m lane in shadow (extract impulse / consolidation / materiality; completed bars); Squeeze v2 sole verdict | shadow | **Merged (#797, Dec 11)**; dashboard shadow card merged (Frye-Dashboard #312) |
| 3 | Weekly groups → `crossMarket/` (Engine 25 byte-identical, no circular imports) | none | **moved to the Engine 25 rebuild** (owner Dec 12) |
| 4 | ~~Lane 5 in shadow~~ **Moved out of Engine 29** (Dec 11 20:29): now the Engine 25 **Volume Turn add-on** — see [VOLUME_TURN_ADDON.md](./VOLUME_TURN_ADDON.md) | — | moved |
| 5 | Parent invalidation variants, measured | none | **Done (replay, Dec 12)** — keep live rule; see [STEP5_PARENT_VARIANTS.md](../engine29/STEP5_PARENT_VARIANTS.md); owner decides D3 |
| 6 | Dashboard preview → versioned consumer cutover → delete proven-redundant code → rollback tested | yes | after live testing proves v2 (owner call) |

## Versioning, rollback and state transfer (applies to every step)
- **Outputs:** new fields are added under v2 names (`engine29.engine4Context.v2`, `marketCharacter.vnext.*`). `downstreamContext.v1` stays byte-compatible until every consumer is migrated and Brian approves removal.
- **Rollback:** every PR is revertable on its own. Shadow lanes are behind additive fields, so reverting removes them without touching v1.
- **Campaign state:** the trap/squeeze campaign stores are migrated with a copy-then-switch. The old file is kept read-only until one full session runs clean. Restart/recovery tests are in the PR.
- **Concurrency:** the Step 1b lock is skip-not-queue, and every skipped build is logged.
- **Golden fixtures:** regenerated only for an owner-approved v1 behaviour change, in the same PR, with the diff explained.

## Decisions log
| When (AZ) | Who | Decision |
|---|---|---|
| Dec 11 15:59 | Brian | Claude is the Engine 29 teammate; collaborate with ChatGPT Engine 29 on #792 before code. |
| Dec 11 16:11 | Brian | Strip the bad code, keep the good, make Engine 29 efficient and strong for Engine 4. |
| Dec 11 16:15 | Brian | **D1:** the weekly read leaves Engine 29 (Engine 25 is next) → shared `crossMarket/` module (ChatGPT C4). |
| Dec 11 16:16 | Brian | Slow down; Claude is manager; Claude + ChatGPT agree one plan first. |
| Dec 11 16:17 | ChatGPT | AGREE with Game Plan v2. |
| Dec 11 16:19 | Brian | **Step 0 approved** (docs/tests/read-only scripts; no production writes, deploys, schedule changes or migration). |
| Dec 11 16:21–16:23 | Brian | Agreed: lane 5's goal is faster Engine 4 decisions without more wrong calls, built in shadow and scored. Start the process. |
| Dec 11 17:12–17:13 | Brian | Don't over-study the old engine: tonight's scan is the "before" baseline; start Step 1. One "was it right?" test is built later and run on old and new side by side. |
| Dec 11 17:22 | ChatGPT (owner direction) | Faster review standard: block only signal, data-integrity, trading-safety or demonstrated security problems; track minor items. |
| Dec 11 18:53 | Brian | **Review rule (locked):** ChatGPT independent review only for big changes (anything changing a signal Engine 4 / Engine 6 uses for trading, switching a shadow lane live, final cutover). Smaller PRs at Claude's discretion; green CI + golden baseline + owner merge still required. |
| Dec 11 20:00 | Brian | **D2:** Engine 4 owns the BUYERS / SELLERS / MIXED vote. Engine 29 supplies evidence only. |
| Dec 11 20:15 | Brian | Engine 4's only job is reading volume; its GO comes too late (bottom of zone). Goal: volume decisions nearer the zone midline. |
| Dec 11 20:26–20:29 | Brian / Claude | The 10m volume + 1H rollover read is built as an **Engine 25 add-on**, not in Engine 29. Step 4 leaves Engine 29. |
| Dec 11 20:33–20:35 | Brian | Divergence basket: **QQQ, RSP, MDY, VIX** vs ES. Not DIA, SPX or IWM. |
| Dec 11 20:38 | Brian | **Volume Turn add-on direction approved** ([VOLUME_TURN_ADDON.md](./VOLUME_TURN_ADDON.md)). |
| Dec 11 20:40 | Brian | Finish this weekend (add-on Sat; Engine 29 Steps 3 and 5 Sun, deploy before 4 PM AZ open); **live testing from Mon Dec 14**. Engine 29 work continues during the add-on's 2–3 week scoring. |
| Dec 11 21:03–21:23 | Brian / Claude | Research: Engine 25 10m sector cards caught the day's turns; 1h lagged ~1h; Engine 29's 10m tiles echo ES and don't predict. **10m cards v2 approved as a shadow comparison** ([research](../engine25/TEN_MIN_CARDS_RESEARCH_AND_V2_PLAN_2026-12-11.md)). Stock market opens 7:30 AM AZ. |
| Dec 12 11:01 | Brian | Step 3 (weekly read out) moves to the Engine 25 rebuild, done the same way as the Engine 28 rebuild. Engine 25 work belongs to the Engine 25 team. |
| Dec 12 11:57 | Brian | **Card rebuild game plan locked** (5 cards; 1H Bigger Picture stays in Engine 29; 1W moves to Engine 25; Engine 22 Submicro levels + 5m for squeeze/traps; chart indicator; warning flags; Engine 29 Tracker after the rebuild). |

## Card rebuild game plan (owner-approved Dec 12 2026, 11:57 AZ — LOCKED)
Rules for every card: **intraday only, finished candles only, one clear job per card.** Built in shadow next to the old cards; old cards stay live until the owner approves.

| # | New card | What it does | Replaces |
|---|---|---|---|
| 1 | **ES Active Move** | UP / DOWN / NONE, move start price, best price so far, points. Keeps the current 30m Parent rule (Step 5). | ES Parent Move, 30m Fast Shift, Move Authority details |
| 2 | **1H Bigger Picture** (stays in Engine 29) | Rebuilt: **two-sided** (buyers and sellers, not stress-only), **finished 1h candles** only. | 1H Current Pressure |
| 3 | **Live 10m Read** | The v2 read (Step 2): finished 10m candles; impulse / holding / pullback / stall. 8 index tiles dropped (they echo ES); Credit and Financials removed. | 10m Live Condition + tiles |
| 4 | **Squeeze** | **Finished 5m candles.** WATCH → ACTIVE → AT RISK → FAILED. AT RISK = fast move into an Engine 22 Submicro level with few stocks joining. FAILED = 5m close back below the squeeze's last higher low (mirror for down). | Squeeze v2 / legacy squeeze display |
| 5 | **Levels & Traps** | Levels = **Engine 22 Submicro levels only** (read-only, point in time). Price pokes past a level by any amount and a 5m candle closes back inside → **SELLERS TRAPPED / BUYERS TRAPPED**, immediately. | Liquidity + Trap Detection |

**Moves out:** 1W Bigger Picture → **Engine 25 rebuild** (with Step 3).

**Outputs**
- **Chart indicator** on the ES chart (like ES Master): active-move color (green / red / yellow), squeeze markers (start, at risk, failed), trap markers at the level. Owner approves a preview before LIVE.
  - Preview (#861, Dec 14): read-only `GET /api/v1/engine29/chart-events?from=&to=&contract=` (backend) reads the three v2 memory files (Active Move history + current move, Levels & Traps log, Squeeze log; ≤ 1000 events, one contract, 0 data calls). Dashboard overlay only with `?e29chart=1`; live chart unchanged until the owner approves.
- **Warning flags** for the automated system: `LONG RISK: buyers trapped` / `SHORT RISK: sellers trapped`. Evidence only. Engine 6 using them = owner decision + ChatGPT review (big change).

**Order**
1. Audit existing code card by card; keep the good parts (e.g. parts of Squeeze v2); no band-aids.
2. Build the new cards in shadow next to the old ones.
3. Run live and compare against the old cards.
4. Owner approves → new cards go live → chart indicator built.
5. Add the **Engine 29 Tracker** (AI developer under the Engine 29 Manager, research only): logs every squeeze/trap call, grades it against what price did next, keeps a case library, proposes fixes when a miss repeats.

### Card rebuild decisions (owner, Dec 12 2026 12:41–12:45 AZ — LOCKED; from the card audit, PR #819)
1. **Where traps and squeezes are watched — two ways, different jobs:**
   - **In zone → warning flags.** When Engine 26 shows price in an owner zone, watch for traps and squeezes at that zone's edges / midline and any recent high/low inside it. Only these drive `LONG RISK` / `SHORT RISK` for the automated system.
   - **Always on → chart + learning.** Traps at any recent level (last 5m swing highs/lows, pre-market high/low, session high/low, Engine 22 Submicro levels). Used for chart markers and the Engine 29 Tracker only.
   - **Contract roll (Dec 14 2026, #865):** Engine 22 Submicro levels are used only in the 5m bars' contract. When the levels are in another contract (ESZ6) and Engine 22 publishes an **owner-approved** roll translation on the card (`contractRoll` TRANSLATED, from = levels contract, to = bars contract, e.g. ESZ6 → ESH7 +63.75), Engine 29 uses Engine 22's translated prices (`price + coefficient`), keeps `originalPrice`, and labels `translatedFrom` / `coefficient` / `rollLabel`. Anything else is refused. Engine 29 never makes up a coefficient.
2. **Rejection vs trap (owner's definitions):**
   - **Rejection:** price comes up to a level, does **not** get past it, and turns back. Nobody is trapped; the level held. Shown as information, not a trap.
   - **Trap:** price breaks past the level **by any amount** (pulls in breakout traders, sets off stops), then a **5m candle closes back inside**. Those breakout traders are stuck. (New card only; the old lane's rule stays as it is until cutover.)
3. **"Few stocks joining" a squeeze: no fixed number yet.** The 34% on Dec 10 was the old system's reading; 40% was only a suggestion. The new Squeeze card logs the % of stocks joining on every squeeze (shadow); the Tracker compares it with whether the squeeze held or failed; the cutoff is set from that data and approved by the owner.
4. **Manager decisions (tested before anything goes live):** best price on ES Active Move = best **high/low**; Squeeze uses a **new simple 5m rule** (Squeeze v2's owner-locked 10m thresholds are not reused); "last higher low" = swing low on finished 5m candles; a 0–3 min delay from the 3-minute build is OK; ES 5m adds ≈460 data calls/day on the existing plan (no new cost).
5. ~~Still open~~ **Decided Dec 13 11:41: (b) + (d)** — the **1H Bigger Picture** two-sided rule — (a) 1h close vs prior hour's range, (b) higher highs + higher lows / lower highs + lower lows, or (c) both with Engine 25's 1h cards shown beside it.
6. **Engine 18 (owner, Dec 13 2026 10:58 AZ, #833):** **Engine 18 liquidity lines count as trap levels** (always-on list, source `engine18_line`), and **Engine 18 flow is proof on traps and squeezes** (lines at the level + `currentRead` per minute, with gap labels). Read-only, point in time (never a record recorded after the build time, never a line before its `firstSeenT`, never a line from another contract), and only Engine 18's live/merged parts (`GET /api/v1/engine18/level-record`). Proof is evidence only: it never changes how a trap is decided. Until Engine 18 ships `dataGap`, a minute is a gap if its record is missing, `connected` is false or `lastTradeAt` is > 60 s older than `t`; `flowBeyondLevel` / `walls` stay `NOT_AVAILABLE` until Engine 18 ships flowByPrice / walls.

### Card plan with Engine 18 (owner, Dec 13 2026 11:41 AZ — LOCKED)
| Card | Price part (Engine 29) | Order-flow part (Engine 18, read-only) | Status |
|---|---|---|---|
| 1. ES Active Move | UP / DOWN / NONE, start, best high/low, points | Running buyer-vs-seller total since the move started; new low with less selling = sellers tiring (mirror for highs) | Price part done (#825); flow after #836 is live |
| 2. Levels & Traps | Owner trap / rejection rules on 5m | Engine 18 lines = trap levels; `currentRead` = proof; later contracts trapped (`flowByPrice`) | Done (#829, #834) |
| 3. Squeeze | WATCH → ACTIVE → AT RISK → FAILED on 5m | Real buyers vs short covering; sellers absorbing at a line (AT RISK); wall ahead (after audit) | Next |
| 4. Live 10m Read | v2 10m read | Buyers vs sellers per finished 10m candle | Read built; card cleanup + flow to do |
| 5. 1H Bigger Picture | **Rule (b): higher highs + higher lows = buyers / lower highs + lower lows = sellers, finished 1h candles** | **Rule (d): who controlled each finished hour by actual orders (Engine 18 delta), shown beside price; disagreement = early warning** | Shadow card built (#845): `vnext.cards.oneHour`, swing FRACTAL_2 (2 finished 1h bars each side); flow `NOT_AVAILABLE` until Engine 18 `bar` is live |

**Rules for Engine 18 on every card:** read-only and point in time; missing data = "no data", never zero; flow is **proof, not the trigger** (price decides the card state; flow strengthens/weakens it; the Tracker learns its weight); only merged and live Engine 18 parts. Engine 18 per-minute `bar` (`buyAtAsk`, `sellAtBid`, `delta`, `unclassified`, `recentBars`) comes with Engine 18 PRs #835/#836 (18D audit + owner merge); until live, `bar` is null = no data.

**Trading time, not clock time (#848, Dec 13):** level windows count finished bars / Globex sessions, never wall-clock hours, so the weekend and the daily 17:00–18:00 ET break are skipped. `h1_swing` = swings in the **last 24 finished 1h bars** of the same contract (24 trading hours); after a roll with fewer bars, what exists is used and `sources.h1Swings.h1WindowShort` is true. Prior session, pre-market, session and 5m swings were already session-based; squeeze / trap windows count 5m bars.

**Clock skew (#848):** a source written by another job with its own clock (Engine 26 location, strategy snapshot, Engine 25 participation) is accepted up to **60 s** after the build's `now` and labelled `clockSkewMs`; more than 60 s = refused as from the future. Bars, Engine 18 records and the shared Engine 22 reader keep the strict rule (they are re-read next build).

**Traps with / against the move (owner Dec 14 2026 10:36 AZ, #856, shadow):** every Levels & Traps event has `relationToMove` from the ES Active Move card's state **at the event bar's close** (point in time): `WITH_MOVE` (points the same way as the move, e.g. BUYERS_TRAPPED / resistance rejection in a DOWN move), `AGAINST_MOVE` (e.g. SELLERS_TRAPPED in a DOWN move), `NO_ACTIVE_MOVE`, or `MOVE_UNKNOWN` (no Active Move card, or a bar before the card's known history — treated as today). Traps: `strength` WEAK for AGAINST_MOVE, else NORMAL; an AGAINST_MOVE trap sets no LONG_RISK / SHORT_RISK by itself (`warningSuppressed: AGAINST_MOVE`, `suppressedWarning` logged). Rejections get the relation only. Each event logs `move` (start, points start → event close, best so far). The Squeeze card's `TRAP_AGAINST` reason ignores AGAINST_MOVE traps (logged in `ignoredTrapsAgainstMove`). Point in time comes from the Active Move card's `moveHistory` (ended moves as segments: active from the established 30m bar's close until the ending 30m bar's close; kept in its own state file, max 50; `knownFrom` = since when the state is known).

**Two-stage traps (owner Dec 14 2026 11:51 AZ, #868, shadow):** a 5m close back inside is only a candidate. It is a trap only at a **key level** (zone edges, Engine 22 Submicro, Engine 18 lines, `h1_swing`, `prior_session`; 5m swings, pre-market and session high/low and the zone midline stay in the level list for display and rejections, never trap), with a break of **≥ `MIN_BREAK_PTS` = 2.0**, at most **one trap per candle per side** (the outermost broken level is kept; levels within 1.0 pt = one cluster, listed in `mergedLevels`) and a **30 min cooldown** per cluster and side. Stage 1 (5m) → `state: POSSIBLE`; stage 2: the finished 10m bar (from finished 5m bars, :00/:10) that holds it closes back inside → `CONFIRMED`, else `CANCELLED`; a 2nd-half 5m bar confirms on the same bar. Every trap event has `trapId`, `session` (stage-1 bar 07:00–14:00 AZ = `RTH`, else `OVERNIGHT`) and `breakPts`. LONG_RISK / SHORT_RISK only from CONFIRMED in-zone traps. Dropped candidates are kept with their reason (`trapFilter`, memory `droppedTraps`, max 300) for tuning. Rejections unchanged. Squeeze `TRAP_AGAINST` counts a trap once at its 5m bar and ignores CANCELLED. Chart events add `state`, `trapId`, `session`, `breakPts`. **Follow-up (owner Dec 14, #870):** overnight high/low (`OVERNIGHT_HIGH/LOW`, 16:00 AZ the previous day → 06:30 AZ) and cash pre-market high/low (`CASH_PREMARKET_HIGH/LOW`, 06:30 → 07:30 AZ) are key levels: finished bars only, so-far values while the window runs, kept until the next 16:00 AZ; the overnight level needs bars from (near) 16:00 AZ (`OVERNIGHT_WINDOW_NOT_COVERED`). The older `PREMARKET_HIGH/LOW` (18:00 ET → 09:30 ET, both windows together) is a different window, not reused, display only. `MIN_BREAK_PTS` stays 2.0; cooldown starts at POSSIBLE; a missing 10m bar leaves the trap POSSIBLE (owner OK). The 0.5 pt poke over 7,273.25 in Case #1 is still no trap.

### Owner decisions Dec 15 2026 (locked)
(Owner 07:44 AZ, "lock it in".)
- **(a) 1H Bigger Picture.** Big 1h swings (2.0× the typical 1h range) decide structure. A bounce in a downtrend / a pullback in an uptrend = MIXED. Location tiebreak: price in the lower half of the last big swing range cannot read BUYERS (mirror SELLERS). Checks: structure + Engine 25 1H participation (equity hours only) + Engine 18 per-hour delta once #835/#836 are live. At least 2 available checks must agree, otherwise MIXED; structure alone is labelled `STRUCTURE_ONLY`. Defaults: a leg in progress past the last big swing counts as the newest swing (`developing`); participation needs both % advancing and % up-volume on the same side.
- **(b) ES Active Move (next task).** Add an **inside range** state (yellow) while the move has not broken the recent 30m range high/low, and a **FADING** state when the 5m give-back passes half the move. The headline shows points from start now plus the best. The 30m give-back rule still ends the move officially.
- **(c) Engine 18 flow is proof, never a trigger.** Per-hour delta in 1H; delta along the move plus absorption at the best price in Active Move; only after the Engine 18D audit. A missing bar = no data, never zero.
- **(d) Engine 29 Tracker (after the rebuild).** Once a day after the close (in the 14:00–15:00 AZ halt) it compares each Engine 29 card read with Engine 3's saved chart pictures: read-only via `/api/v1/engine3/picture/saved|at`, one request at a time, never while price is in a zone, only pictures at or before the card's publish time, never stored on GitHub (own copy only on the Render disk, if kept longer than 7 days). Every mismatch is logged as a fix case. Any AI cost needs owner OK first.
- **(e) 30m Engine 25 participation.** A 30m participation read is requested from Engine 25 (they own it). Engine 29 only reads it, to check whether stocks are joining an Active Move during stock hours.

**1H Bigger Picture: big swings + Engine 25 participation (owner Dec 15 2026, #887, shadow):** `vnext.cards.oneHour` structure now uses **big 1h swings** (zigzag: a swing needs a move of `SWING_MIN_RANGE_MULT` 2.0 × (owner locked Dec 15 07:44 AZ; start was 1.5) the typical 1h range — average high-low of the last 24 finished 1h bars — into and out of it; confirmed only by a later finished bar, `confirmedAt`; a leg already past the last big swing counts as the newest swing, marked `developing` — **default**, owner kept Dec 15). BUYERS = HH+HL, SELLERS = LH+LL; `BOUNCE_IN_DOWNTREND` / `PULLBACK_IN_UPTREND` = MIXED; location tiebreak (lower half of the last big range cannot read BUYERS, mirror). Small FRACTAL_2 swings stay as `smallSwings` (display only). Checks: `structure`, `participation` (Engine 25 1h `distributionPressure.tactical1h` % advancing + % up-volume, read-only; ≥ 60 one side, ≤ 40 the other, else MIXED, both numbers must agree — **default**, strict rule kept by the owner Dec 15; 07:30–14:00 AZ weekdays only, else `EQUITY_SESSION_CLOSED`; > 90 min old / not FRESH = UNAVAILABLE), `flow` (slot, always `ENGINE18_BAR_NOT_LIVE` until Engine 18 #835/#836). Verdict `control`: 2 available checks agree, structure alone = `STRUCTURE_ONLY`, disagreement = MIXED; plus `reasons[]` and `summary`. The Engine 4 feed's `oneHourControl` now takes `control` (same values BUYERS / SELLERS / MIXED / UNKNOWN; `basis`, `checks`, `summary` added). Dec 15 07:00 AZ case (old card BUYERS from small swings) now reads MIXED `BOUNCE_IN_DOWNTREND` (lower highs 7,197.75 → 7,194.25, still under 7,194.25).

**Range detector + Active Move phase + Live 10m RANGE (owner Dec 15 2026 (b), widened Dec 16 07:04 AZ, #913, shadow):** shared `logic/engine29/v2/rangeDetector.js` (`detectEngine29Range`, pure, no data call, finished bars only; published at `vnext.range`): box = the longest run of the newest finished 30m bars whose high-low is ≤ `RANGE_MAX_WIDTH_MULT` **2.0** × the typical 30m range (average high-low of the last `RANGE_TYPICAL_BARS` 48 finished 30m bars), lasting ≥ `RANGE_MIN_BARS` **6** bars (3 trading hours), touched on both sides (within `RANGE_TOUCH_FRAC` 25% of the width of an edge; the touched side changes ≥ `RANGE_MIN_SIDE_SWITCHES` 2 times, so a grind is not a range; the oldest bars of the run are dropped while they are only the leg into the box); a finished 5m close outside the box after the newest 30m bar ends it until the next 30m bar. Output `{ state: RANGING|TRENDING|UNAVAILABLE, high, low, since, bars }`. **ES Active Move** adds `phase` (separate from `state`, which keeps its meaning; the 30m give-back rule still ends the move): `FADING` (5m give-back > 50% of start → best) > `INSIDE_RANGE` (no finished close yet past the range the move started in: the detected box at the start bar, else the high/low of the last 6 finished 30m bars, owner wording "recent 30m range") > `STALLED_IN_RANGE` (no new best for `ACTIVE_MOVE_STALL_BARS` **2** finished 30m bars and a RANGING box) > `RUNNING`; plus `phaseFlags`, `phaseDetail`, `headline { pointsNow, best, bestPrice, range }`. **Live 10m** reads `RANGE` (box in `range.text`, the read's own label in `underlyingState`) while RANGING and no finished 10m close since the newest 30m bar is outside the box. Engine 4 feed: `live10m` RANGE → `STALL` with `cardState: "RANGE"`; `activeMove.phase` added (value set unchanged). Starting values chosen on the Dec 14–16 replay (PR); owner tunes.

**NEGOTIATING + 1H equal swings + v2 1h read + Live 10m real impulse (owner Dec 16 2026 11:32–11:34 AZ, #931, shadow):** owner colours: green = going up, red = going down, **yellow = negotiating, sit on your hands**, gray only for no data or a closed market. **ES Active Move:** `state` NONE while ES trades (Globex open, a finished price bar) = `phase: "NEGOTIATING"` + `negotiation { high, low, since, source, roundNumber, roundNumberDetail, bars, priceSource, lastClose }`; box = range detector when RANGING (`RANGE_DETECTOR`), else finished 5m bars since the close of the 30m bar that ended the last move (`SINCE_LAST_MOVE_ENDED`, since = that close), else the last 60 min of finished 5m bars (`LAST_60_MIN`; also used in the first minutes after a move ends, before a 5m bar has finished); `roundNumber` = the 100-pt level inside the box (nearest the close), else within 15 pts of the last close (shared `v2/roundNumber.js`, same rule as the Chart Reader fact). Engine 4 feed: `activeMove.value` stays NONE; `phase: "NEGOTIATING"` + `negotiation {high, low, since, source, roundNumber}` additive. Dashboard: yellow "NEGOTIATING — low–high since h:mm · price at 7,000 round number". **1H:** a higher / lower big-swing high or low within `EQUAL_SWING_PTS` 2.0, or `EQUAL_SWING_RANGE_FRAC` 0.1 × the typical 1h range if larger, is EQUAL (also for small swings and the bounce / pullback signs); Dec 16 7,017.75 → 7,018.75 = equal highs (MIXED `EQUAL_SWING`, was BUYERS). **v2 1h root cause:** every Engine 29 build is a new child process, so the stocks loader's in-process memory was empty each build; with the latest candle at :00 / :10 the 3-read cap went to the turn candles before the :20 candle that carries the hour (v2 hours end :30 AZ) → `V2_1H_NO_READING` ~20 min of every hour. Fix: readings + misses kept in `/var/data/replay/engine29-v2-stocks-cache.json` between builds (Render disk only) and the hour candle read first; GitHub reads fall from 1 + 3 per build to ~1. (Engine 25 published its first Dec 16 v2 candle at 08:43 AZ, so no v2 hour existed before 09:32 AZ.) **Live 10m:** the read's IMPULSE shows as IMPULSE only when the newest finished 10m move (close vs previous close) ≥ `IMPULSE_TYPICAL_MULT` 1.0 × the average 10m high-low of the `IMPULSE_TYPICAL_BARS` 12 candles before it **and** it closes past the high (UP) / low (DOWN) of the `IMPULSE_BREAK_BARS` 6 candles before it; otherwise HOLDING (`impulseCheck` on the card); RANGE still wins. Starting values chosen on the Dec 16 07:00–11:40 AZ replay; owner tunes.

**ES Active Move v3 — rebuilt from a rule sheet (owner-approved Dec 16 2026 13:22 AZ, #937, DESIGN, shadow):** source of truth = [`docs/engine29/rules/ES_ACTIVE_MOVE_V3.md`](../engine29/rules/ES_ACTIVE_MOVE_V3.md) (states, arrows, constants, open questions). `logic/engine29/v3/esActiveMoveV3.js`, published at `vnext.cards.activeMoveV3` in its own lane (`vnextActiveMoveV3`), memory `engine29-vnext-active-move-v3.json`. Its own box (4 overlapping finished 10m candles, ≤ 2 × the average 30m range of the last 24; never stretches); finished 10m decide, finished 30m confirm; restarts each Globex session. Built from scratch: no old Active Move, Parent, range detector or v1 tactical code. 0 new data calls (the anchor's 10m/30m bars). The old card stays until the owner switches; then it is deleted.

**Engine 29 → Engine 4 shadow feed (Engine 4 Lead spec, owner Dec 14 2026 15:02 AZ, #873):** `logic/engine29/forEngine4/`. `readEngine29ForEngine4({ nowMs, zone, visitId })` (read-only, never throws, no web calls, files parsed once per change) returns `latest` (freshness OK / STALE / UNAVAILABLE + reason, contract, Active Move, Live 10m IMPULSE / HOLDING / PULLBACK / STALL + WITH / AGAINST, Squeeze, in-zone risk from CONFIRMED in-zone traps only, 1h BUYERS / SELLERS / MIXED; each block with its own candle) and `zoneVisitEvents` (TRAP / REJECTED / SQUEEZE_CHANGE during one Engine 26 visit `E26V-…`, stage, level type, break, price, candle, first published, points from the zone midline). Missing / stale / future data = UNKNOWN, never "no trap". Day file `/var/data/replay/engine29-for-engine4/YYYY-MM-DD.jsonl` (one line per change; written by the Engine 29 build only with `ENGINE29_FOR_ENGINE4_ENABLED=1`, default OFF) and `GET /live/engine29-for-engine4[/history?date=]`. Engine 4 logs it with no vote. Backfill script `scripts/engine29ForEngine4Backfill.js` (server, read-only): events only; `latest` cannot be rebuilt (v2 cards were never saved per build).

**Engine 29 Chart Reader AI + Chart Coach (owner Dec 16 2026 07:28 AZ, #914, shadow, switch `ENGINE29_CHART_READER_ENABLED` default OFF):** an AI that looks at **Engine 3's pictures** (5m / 10m / 1h, read-only, reused from the picture job; never writes in Engine 3's folder) plus Engine 29's own finished-bar card facts (Active Move, Live 10m, 1H, Squeeze, last traps, range detector once #913 lands) and writes Engine 29's own read: `trend` TRENDING_UP / TRENDING_DOWN / RANGING / UNCLEAR, `range` {high, low, since}, `move` FRESH / RUNNING / TIRING / FADING / NONE, `lastHour`, `agreeWithCards` (activeMove / live10m / oneHour YES / NO + why), `changeMyMind`. Trade words rejected; numbers not in the facts or on the pictures flagged (Engine 3's checker). Runs each 10m close ≥ 60 s after the close, Mon–Fri regular session every 10 min (keyed to New York, like Engine 22: 07:30–14:00 AZ winter / 06:30–13:00 summer), otherwise only :00 / :30 closes; never on Engine 3's wake pictures or when Globex is closed. Reuses Engine 3's `callClaude` and the existing `ANTHROPIC_API_KEY`; model / effort default to Engine 3's Chart Reader; caps `ENGINE29_CHART_READER_MAX_USD_PER_DAY` ($5) and `_MAX_PER_DAY` (100), one phone alert per day when capped. Saved `/var/data/replay/engine29/chart-reader/YYYY-MM-DD/HHMM.json`; routes `/api/v1/engine29/chart-reader/latest|saved`. Cards (switch on only): `vnext.chartReader` (FRESH / STALE after 20 min) and `chartReaderAgrees` on activeMove / liveTenMinute / oneHour. Never feeds a vote. Training: `.claude/agents/engine29-chart-coach.md` grades at +10 / +30 / +60 min after the close; knowledge in `docs/engine29/chart/` (EXAMPLES, LESSONS, SCORECARD; seeded with the Dec 15–16 owner cases).

**Build order:** 1) Squeeze; 2) Engine 18 step 2 (delta into Active Move, Squeeze, 10m, 1H) after #835/#836 are live; 3) Live 10m card cleanup; 4) 1H Bigger Picture (b)+(d); 5) dashboard shadow cards → live comparison → chart indicator; 6) Engine 29 Tracker.

**Case #1 — Dec 10 2026, 7:15–8:30 AZ (owner):** 7:15 low 7,180 swept pre-market lows (~7,186); the 7:20 5m candle closed back above → sellers trapped readable at **7:25** (Engine 29 said it at 7:34). 7:30–7:40 squeeze +94 to 7,273.75, poked 0.5 pt over the 1H high 7,273.25 and closed back below (buyers trapped, ~7:45); lower highs 7:45–7:55; 8:00 −36 pt candle; 7,144 by 8:30. Engine 29 looked at the wrong side ("swept low") at 7:44–7:50, said "testing high" at 7:55, "squeeze failed" only at 8:04 (66 pts off the top), never "buyers trapped". Only ~34% of stocks joined the squeeze. Causes: slow levels (1H swings, institutional zones), sweep needs ~4 pts, trap needs 30m/1H conditions, 10m candles. No Engine 29 replay record before 7:31 that day. Replay with Engine 22 Submicro levels: later (owner).

## Open owner decisions
- **D3:** what ends a 30m Parent move? Step 5 (Dec 12) recommends **keeping the live rule** (no faster rule ended moves at a better price). Owner to confirm.
- **E3:** should the 10m card say "no material move" when ES moved < 0.03% in 10 min?
- **E4:** Squeeze v2 as the only squeeze on the main card, with the legacy read in a details drawer?
- **E5:** overnight trap detection: "no breadth confirmation" label vs. holding the last RTH read?
- **E6:** intraday Treasury data (ZN/ZB from the existing futures feed?) or keep rates weekly only?
- **R1 (from Step 0):** feed only completed 10m bars to the live-10m lane and to the Squeeze v2 observation? This is a behaviour change, not a threshold change.
- **Weekly ES price action** (`structure/buildEsPriceActionContext.js`): keep it in Engine 29 (it's ES price) or move it with the 1W module?

## Known issues (found in the Dec 11 audit; each is fixed only in its step)
- Global `dataDegraded` is true on every build (FRED has no hourly data). Engine 27 then shows Engine 29 as STALE, parity reports DEGRADED and the Redline brief adds a caution. → 1c / 3
- The trap campaign store is on the ephemeral disk and is lost on every deploy. → 1b
- No build lock across cron / HTTP / bootstrap. → 1b
- One failing lane stops the whole build. → 1c
- The public GET serves 1,490 raw licensed ES 10m bars with no auth; the dashboard pulls the full payload every 15 s. → 1a
- The live-10m lane and the Squeeze v2 observation read the forming 10m bar (R1). → 2
- Freshness budgets: 1H 36 h, 30m/10m 18 h, weekend by UTC day. → 1c
- `canonical/validateEngine29Contract.js`, `alerts/*` and `buildEngine29TacticalCharacterWithEs` have no production caller. → 6
- `package-lock.json` is out of sync (`luxon`). → separate small PR
- 37 of 6,400 receipts are corrupt (`PARSE_ERROR`): `recordEngine29DownstreamContext` writes in place (`flag:"wx"`), not temp+rename. → 1b
- Server-wide CORS reflects any `Origin` with `Allow-Credentials: true`; `POST /engine29/dashboard-refresh` is unauthenticated (60 s cooldown). → reported in 1a; the server-wide fix is a separate owner decision

- Dec 16 2026 (owner): a new best inside a detected box (a wick/poke) is not progress. While the range holds, Active Move stays STALLED_IN_RANGE until a finished 30m close beyond the box in the move direction (`phaseDetail.closedOutsideBox`).

- Dec 16 2026 (owner): in the 1H verdict a split (MIXED) stock or flow check casts no vote; it is not a disagreement. With structure the only sided check the card reads the structure side, basis `STRUCTURE_OTHERS_SPLIT` ("stocks split, structure decides"). A check on the other side is still a disagreement (MIXED).

- Dec 16 2026 (owner 08:51 AZ, #919, shadow): Engine 25's **v2 10m / 1h index cards** are Engine 29's "are stocks joining?" check — proof, never a trigger. Shared `logic/engine29/v2/stockParticipation.js` (`read10m` / `read1h`, read-only through `cardsV2Switch.readV2RepoPath` + Engine 25's `compactV2Reading`, first published revision; never v1 numbers): `all` view % of stocks up (`breadthPct` = v2 `stocksUpPct`) and up-volume % (`upVolumePct` = v2 `volumeBuyPct`), ≥ 60 both = BUYERS, ≤ 40 both = SELLERS, else MIXED; sectors STRONG / MIXED / WEAK by the same rule; `sectorTurn` = sectors that changed state vs the preceding 10m candle. A candle counts only once it has ended and been published by the build time; 10m older than 25 min / 1h older than 90 min = UNAVAILABLE; 07:30–14:00 AZ weekdays only (`EQUITY_SESSION_CLOSED`). **1H** participation check now reads the v2 1h card (same 60/40 rule; MIXED casts no vote, #918). **Live 10m / Active Move / Squeeze (ACTIVE, AT_RISK)** add `stocks`, `stocksJoin` (JOINING / NOT_JOINING / UNAVAILABLE), `stocksText`; Active Move adds `stocksFlags: [STOCKS_TURNING]` (sectors improve on each of the last 3 finished 10m candles during a DOWN move (owner Dec 16: 2 was noisy), mirror UP; does not change `phase`). **New trap / squeeze events** get `stocksJoin` once, from the newest v2 candle ended by the event candle's close (trap: vs the break direction). Engine 4 feed: `stocksJoin` per block and on events (additive). Chart Reader facts: v2 10m line. GitHub reads: latest file ≤ 1 per 60 s per process + a few history files after a restart. Card states never change from the stocks check except the 1H participation check.
