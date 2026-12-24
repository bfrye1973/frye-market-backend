# Engine 18 — Liquidity Intelligence

**Owner direction (locked Nov 25, 2026):** Engine 18 is an independent, confirmation-only engine. It never says buy or sell.
- **Warning:** no defense at a zone (resting buyers/sellers pulled) → stay out.
- **Confirmation:** resting orders absorbing / being bought quickly → price action seen one layer deeper.
- Later, all engines combine into one final answer; each stays independent.

Project docs (claude.ai Project): `claude/ENGINE18_LIQUIDITY_ENGINE_MASTER_PLAN.md`, `claude/ENGINE18_LIQUIDITY_MAP_STATUS.md`, `claude/ENGINE18_CASE_STUDY_001_NOV25_ES7000.md`, `claude/STRATEGY1_OWNER_TRADING_RULES.md` §6. Older Gate 1 / Ironbeam research docs: `docs/engine18/` (Nov 10–11; Ironbeam MBP-10 era).

## Architecture
```
Rithmic Paper (read-only WSS, R|Protocol)
 ├─ Step A: BBO + LastTrade probe ............ PR #399 (merged)
 ├─ Step B: full-depth DBO order book ........ PR #400 (OPEN — awaiting Engine 18D re-audit)
 └─ HISTORY_PLANT time-bar replay ............ PR #403 (merged)
      → minute bars {o,h,l,c,v,sellAtBid,buyAtAsk}
      → Flow reader (absorption / no defense / ceiling-floor / quiet zone) ... PR #405, #406 (merged)
      → Level-event detector (sweep / breakdown) .. PR #404 (open; code included via #408)
      → Liquidity Map registry (fixed-price lines) . PR #407, #408, #409 (merged)
Frontend: Volume Profile overlay ............... Frye-Dashboard PR #240 (OPEN, off by default; awaiting owner preview)
```
All merges above are into **`engine18b-rithmic-render-test-probe-20261117`**, not `main`.

## Files (`services/core/logic/engine18/` on the probe branch)
| File | Purpose | Main exports |
|---|---|---|
| `engine18RithmicPaperProbe.js` | Paper gateway discovery, login, BBO/trade Step A | `verifyPaperEnvironment`, `discoverPaperGateway`, `encodePaperLogin`, `parsePaperLogin`, `encodeMarketDataRequest`, `createStepASummary`, `evaluateStepA`, `runPaperStepA`, `SEND_ALLOWLIST` |
| `engine18RithmicPaperHistoryReplay.js` | History replay (SECOND/MINUTE bars), Case 001 analysis, map checkpoints | `verifyHistoryEnvironment`, `encodeSecondBarReplay`, `parseTimeBar`, `minuteTable`, `analyzeLevelEvent`, `runPaperHistoryReplay`, `replayLiquidityMap` |
| `engine18FlowReader.js` | Per-minute price-vs-aggressor reads | `createFlowReader`, `FLOW_DEFAULTS` |
| `engine18LevelEventDetector.js` | Armed level → APPROACHING → PENETRATED → RECLAIMED / ACCEPTED_BEYOND | `createLevelEventDetector`, `roundNumberLevels`, `DEFAULT_PARAMS` |
| `engine18LiquidityMap.js` | Level registry + producers | `createLiquidityMap`, `referenceCandidates`, `profileCandidates`, `provenCandidates`, `sweepCandidates`, `parseOwnerZones`, `ownerZoneCandidates`, `zonesContaining`, `MAP_DEFAULTS` |
| `engine18VolumeProfileCore.js` | Copy of Frye-Dashboard volumeProfileCore | `computeVolumeProfile`, `selectProfileBars`, `nearestNodeBelow/Above`, `detectShelfBreak` |
| `engine18RithmicRenderTestServer.js` | Render entrypoint; one mode per process | — |
| `engine18RithmicDboBook.js`, `engine18RithmicPaperDboProbe.js` | **PR #400 branch only** (`engine18d-rithmic-dbo-step-b-20261125`): DBO book (STRICT/OBSERVE), Step B probe | `createDboBook`, `evaluateStepB`, `runPaperDboStepB` |

Tests: `services/core/tests/engine18{RithmicPaperProbe,RithmicPaperHistoryReplay,FlowReader,LevelEventDetector,LiquidityMap}.test.js` (CI workflow `.github/workflows/engine18-rithmic-paper-step-a.yml`). 54 pass on the probe branch as of Nov 26.

## Render service
- `frye-engine18-rithmic-test-probe` — **srv-dbue1kgjo6nc739qfkq0**, tracks the probe branch. autoDeploy **off**; changing an env var triggers a deploy of the branch head.
- Mode per process: CONNECT=YES + HISTORY=YES → history replay; CONNECT=YES + DBO=YES → Step B (PR #400 branch only); CONNECT=YES alone → Step A.

### Run a history replay safely
1. Owner OK; R Trader Pro closed.
2. Set env: `RITHMIC_PAPER_HISTORY_START` / `_END` (Unix seconds, UTC), `RITHMIC_PAPER_HISTORY_BAR=MINUTE` (or SECOND; span ≤ 9,900 bars), optional `RITHMIC_PAPER_HISTORY_LEVEL` (tick price), then `RITHMIC_PAPER_HISTORY_ENABLED=YES` and `RITHMIC_PAPER_CONNECT_ENABLED=YES`.
3. Wait ~2–3 min; read logs `RITHMIC_PAPER_HISTORY_MAP`, `_SWEEPS`, `_FLOWREADS`, `_RESULT`, `_MINUTES`.
4. **Immediately set both flags back to `NO`.**
Example: Nov 25 06:30–14:00 MST = `1795613400`–`1795640400`.

## Liquidity Map rules (locked; master plan §6d)
- Fixed anchor price + persistent ID; later evidence within 2 pts attaches, never moves it.
- Drawn only with **≥ 2 distinct current source types**: BOOK, PROFILE, REFERENCE, PROVEN, OWNER_ZONE.
- Nothing within **8 pts** of price. **Max 2 BUY + 2 SELL**; zero is valid.
- Stale sources stop counting (BOOK 60 s, PROFILE 300 s / refreshed each checkpoint; others whole session).
- **Sweep and reclaim = PROVEN** (state SWEPT_AND_HELD). **Broken (accepted beyond) = `markBroken`**: never strengthens; earlier proof stops counting.
- **Side-aware proof:** support proof counts only while price is above; resistance proof only while below. Otherwise state **FLIPPED** + `flippedFrom`; must be re-proven.
- Ties: swept-and-held outranks. Owner zone **edges** are OWNER_ZONE evidence; containing zone is context only.
- Air pockets = volume-profile thin runs between price and a line.
- Why: old MBP-10 lines saw only ±2.5 pts and "followed price". Must never return.

## Case Study 001 — Nov 25, 2026, ESZ6 7,000
Broke 7,000 at 07:43:12 MST, low 6,982.50 at 07:45:10, held reclaim 07:46:24; higher lows 6,996.5 / 7,001.5 / 7,004.5; run 09:53 → 7,159 at 10:55. Delta +1,441 during penetration, −769 during reclaim (resting orders drove price). Flow reader: NO_DEFENSE 07:31–07:43; quiet accumulation 09:06–09:11 and 09:27–09:59. Map replay (Nov 26 fixes): BUY 7,000 held all day; SELL 7,200 / 7,211 inside owner zones 7165–7264 / NEG 7190.25–7234.75.

## Locked owner decisions
- **Break rule (Nov 30, owner):** a level/zone BREAK = a **completed 5-minute full-body close** beyond it (open and close beyond), matching Engine 3. A completed **1-minute full-body close** beyond = **DEFENSE_FAILING** early warning: it may block new entries but does **not** call a break. Code: `engine18BreakRule.js` (#472).
- **Map lines stay through their test (Nov 30):** the 8-pt rule only blocks *new* lines near price; a line under test is locked (never bumped by a newer level) until the test resolves (#472).
- **Zone-edge-free strength (Nov 30):** every line carries `independentSourceTypes` (excludes OWNER_ZONE) and `strengthExOwnerZone`, so Engine 3 doesn't count Engine 26 zones twice (#472).
- **Engine 6 vote (Nov 30):** each map line and watched level carries `vote` = DEFENDED / UNDEFENDED / BROKEN with `voteWarnings` (DEFENSE_FAILING, NO_DEFENSE_READ), `asOf` and evidence; snapshot `votes[]` lists them (schema `engine18.live.v2`, #472). Confirmation only.
- **Per-minute level record (Nov 30, owner):** levels/states/votes/times only (derived, no raw data), stored **on the server disk, never in GitHub**: `/var/data/replay/engine18/levels/YYYY-MM-DD.jsonl` (UTC date of snapshot `t`, 120-day retention) on `frye-market-backend-1`. Read-only `GET /api/v1/engine18/level-record?date=YYYY-MM-DD` or `?from&to` (unix s, max 7 days), `/api/v1/engine18/level-record/status`. Collector flag `ENGINE18_LEVEL_RECORD_ENABLED=YES` (#473).
- **Data source: Rithmic only (Nov 26).** Ironbeam is retired for Engine 18. No new Ironbeam work; the Ironbeam recorder source and research service stay as history only. New recording uses Rithmic.
- Confirmation only; warning + confirmation.
- Recording **approved** (Nov 25) — starts only after PR #400 passes acceptance.
- Detect "act three" quiet absorption live; real-time Engine 18 panel (separate panel, no LIVE chart change).
- Liquidity Map design + build order (§6d) and the rules above.

## Build order / status
1. Volume profile overlay — Frye-Dashboard PR #240, awaiting owner preview.
2. Level registry — done (#407).
3. Sweep events + owner zones + side-aware proof — done (#408, #409).
4. **Next: live worker + real-time panel v1** (Rithmic trades/BBO → 1-min bars → detectors → read-only endpoint → panel with level cards). Offline tests first; live trial needs owner OK.
5. Big resting orders — after PR #400 acceptance.
6. Learning loop (+10/+30/+60 outcomes) — after recording starts.
Also pending: Engine 18D re-audit of #400 → live Step A (NYC Area, 120 s) and Step B (180 s).

## Open owner items
- **Rithmic Paper login expires Mon Nov 30, 2026, 3:29:59 pm** — extend (support email drafted).
- Contract roll ESZ6 → ESH7 around Dec 18.
- Second market-data session; Rithmic data-retention terms.
- Research range ±75 pts; break margin / stop distance for labels.
- Databento one-day Nov 25 MBO decision.

## Recording & history storage (Gate 1 recorder) — built Nov 10–17, Ironbeam era

**Purpose:** capture the raw order-book feed exactly as received, store it durably and privately, and replay it byte-for-byte later. This is the base for the learning loop. Capture comes before interpretation.

**What was built** (all on the isolated Engine 18 branches, **not main**):
- **Raw recorder** (`gate1RawRecorder.js`):
  - Append-only gzip JSONL. Schema `engine18.raw.v2` stores the exact received bytes (`raw`, utf8 or base64).
  - Envelope fields: `localSeq` (global order), `runId`, `receivedWallNs`/`receivedMonoNs`/`writtenMonoNs`, stream generation, message class and status.
  - RECORDER_START/STOP events, and a GAP event after an unclean stop. It never fabricates data.
- **Hourly files:** rotated by provider/contract/CME trade date/UTC hour. Each closed hour gets a SHA-256 manifest (counts, sequence range, times).
- **Crash safety:** crash recovery, a durable high-watermark checkpoint, and a writer lock.
- **Buffered, isolated ingest:** `engine18BufferedRecorder.js`, an IPC worker bridge, bounded queues and backpressure. The feed is never blocked by disk writes. Bounded recovery and exact replay.
- **Backup:** `engine18S3PrivateStore.js`, an S3-compatible client for a private R2 bucket.
  - AES-256-GCM encryption with a versioned key ID.
  - Immutable conditional PUTs and no-delete keys.
  - Hash-linked encrypted inventory with an externally pinned high-watermark (`engine18Phase5S3Coordinator.js`).
  - Continuous closed-hour backup (`engine18ContinuousBackup.js`).
- **Clocks:** receipt clock (`engine18ReceiptClock.js`). A ≤5 ms verified clock gate (Chrony) is required for any timing claims; otherwise clocks are labeled UNVERIFIED.
- **Live source + gates:**
  - `engine18IronbeamLiveRecorderSource.js` and `ironbeamV2RecorderAdapter.js`: read-only Ironbeam v2 quotes/depths/trades.
  - `engine18ControlledLiveWorker.js`, plus the fail-closed readiness checks `engine18ControlledTrialReadiness.js` and `engine18ControlledTrialVerifier.js` (restore + replay SHA equality).
- **Raw-only diagnostic** (`engine18RawOnlyDiagnosticWorker.js` / `...Entrypoint.js`): a manual, 1–5 minute, ESZ6-only first trial with explicit approval flags. Variable names are in `docs/engine18b/RAW_ONLY_DIAGNOSTIC_ACTIVATION_CHECKLIST_2026-11-16.md`.
- **Daily session readiness** (`engine18DailyRawSessionReadiness.js`): contract/roll, CME calendar, disk ≥ max(25%, 10 GB) free, queue and backup gates. Recording stays OFF.
- **HAND-zone history** (`engine18HandZoneR2History.js`): encrypted, immutable owner-zone history stored in the same private R2 bucket under its own prefix. No market frames are stored there.

**PRs (all merged into the isolated foundation/standby branches, not main):**

| PR | What it added |
|---|---|
| #291 | Synthetic recorder |
| #292 | Phase 2 |
| #293 | Phase 3 |
| #295 | Phase 4 bounded recovery + mock encrypted backup |
| #298 | Phase 5 S3/IPC/clocks |
| #301 | Issue #300 final acceptance (SigV4/MinIO) |
| #302 | Inventory cache, synthetic rehearsal |
| #303 | Controlled live Ironbeam source + worker |
| #320 | Raw-only diagnostic |
| #326 | Real vs synthetic R2 inventory isolation |
| #332 | HAND-zone watcher + R2 history |
| #334 | Daily raw-session readiness |

Docs: `docs/engine18/RECORDER_ARCHITECTURE_DECISIONS.md`, `GATE1_SPEC_AND_ACCEPTANCE.md`, `DAILY_RAW_ES_RECORDING_READINESS_20261117.md`, `docs/engine18b/*` (on branch `engine18b-private-recorder-standby-20261111`).

**What actually ran, vs. only built:**
- **Ran:** one operator-run real **1-minute RAW_FRAMES_ONLY** Ironbeam ES capture, around Nov 16–17 (verify the exact date).
  - 492 ordered records (483 vendor frames), 0 recorder GAPs, clocks UNVERIFIED.
  - Backed up and restored from the private R2 bucket (`engine18/raw-only/v1` prefix, pinned `lastSeq=492`).
- **Ran:** CI across every phase (synthetic data only). Separately, a synthetic backup history exists under its own prefix; leave it untouched.
- **Not run:** daily or sustained recording, five-session acceptance, verified-clock trials.
- **Standby:** private Render worker `frye-engine18-private-recorder-standby-t6l7`, running standby only (no vendor socket), with a dedicated 50 GB disk at `/var/data/engine18-recorder`. The last logs (Nov 17) showed capture, connection and uploads all inactive. Re-check before any use.
- **Never touch** the main backend's 100 GB `/var/data/replay` disk.

**Where data lives:**
- The private R2 bucket. Names and keys exist only in protected env vars and are never written here.
- The dedicated recorder disk.

**Current status:**
- Built for Ironbeam MBP-10 and **not wired to Rithmic**.
- The owner **approved Rithmic recording on Nov 25**, to start only after PR #400 (DBO book) passes acceptance and Engine 18D re-audits it.
- Still to confirm first: Rithmic retention terms, the session-limit conflict with R Trader Pro, the login expiry (Nov 30), and the cost estimate.

**Rithmic plug-in path (planned):**
1. Write a Rithmic recorder source alongside the Ironbeam source. It feeds raw R|Protocol frames (DBO 116/118/160, LastTrade 150, BBO 151), stamped before decoding, into the same buffered recorder with provider `RITHMIC`.
2. Reuse the hourly gzip + manifest, the encrypted R2 backup and inventory pin, the restore verifier and the readiness gates unchanged. Use a new R2 prefix, separate from the Ironbeam data.
3. Replay recorded sessions through the PR #400 book and the Liquidity Map for the learning loop (+10/+30/+60 outcomes).

## Known gaps
- Level detector tracks one event per level (no re-arm after an event closes) — verify before live use.
- Live worker/panel not built; nothing runs continuously yet.

## Chart color legend (owner-locked 2026-12-03)
- **Blue** = buy liquidity (lines and the MAJOR BUY band)
- **Red** = sell liquidity (lines and the MAJOR SELL band)
- **Green** = owner zones only (institutional zones; zone top / mid / bottom lines)
- **Purple** = Engine 22 levels (watched levels such as B / A)
- **Yellow** = POC
- Also: grey = minor levels (no text), light grey = WATCH lines (untested zone edges), amber = Zone Finder AI proposals (shadow, toggle off by default).
Never use green for Engine 18 liquidity.

## Zone feed + two-stage siren (owner GO, Dec 3 2026)
- Worker `engine18ZoneFeed.js` (probe branch, PR #556) → main `engine18ZoneRead.js` (PR #557). Engine 3: `confluence.context.liquidity.engine18ZoneRead` (engine18.zoneRead.v1, ~2 min stale = fail closed). Engine 4: `GET /api/v1/engine18/zone-feed?symbol=ES&sinceSeq=`.
- Per owner NEG zone: midline + both edges, e3 (10m) and e4 (5m) status side by side, flow, events with stable `eventId` / `seq`.
- Siren, path SWEEP_RECLAIM: 🟡 FORMING = sweep of an edge/midline + absorption + completed 5m reclaim on vol ≥1.5×; 🔴 GO = midline defended (10m hold) + 2nd 10m candle; 🔴🔴 A++ = GO + Engine 22 Submicro wave end at the zone.
- **SHADOW (Dec 3 case, PR #560):** path MIDLINE_REJECTION (5m touch within 1 pt of the midline from inside, close ≥3 pts back against the attacker on vol ≥1.0× with absorption or a defender bar ≥1.5×; GO = next 5m close beyond at/beyond the FORMING close); `ZONE_EXIT` (REJECTED / THROUGH); midline absorption wall line (`MIDLINE_ABSORPTION`, 2+ tests in 48 h); `midlineFirst` for Engine 22 (untested midline before a fib target is tested first). Edge BROKEN no longer fires on the approach side before price closed inside.
- Phone: Pushover when `ENGINE18_SIREN_PUSH_ENABLED=YES` (main), sirens only (owner: alerts only at his SMZ zones; ZONE_EXIT is feed-only). Fresh events only (≤10 min). Shadow alerts start with SHADOW.
- Case 003 (Dec 3, NEG 7420.25-7445.25, midline 7432.75): high 7432.25 at 10:50, buyers ~53% yet price fell; synthetic replay → FORMING 10:55, GO 11:00, exit 11:15; low 7402.5 by 11:20. One example — validate on more visits before Engines 3/4 rely on it.

## Confluence scorecard (owner GO, Dec 3 2026 — live from tonight)
- `engine18Confluence.js` runs inside the level-record collector (main). Flag `ENGINE18_CONFLUENCE_ENABLED` (default on; `NO` = off). Files `/var/data/replay/engine18/confluence/*.jsonl`. API `GET /api/v1/engine18/confluence?days=14`.
- Cluster = ≥3 source types within 8 pts: Engine 18 line (strength ≥2), Engine 22 watched level, **Engine 22 live fib** (`services/core/data/engine22-live-fibs.json`, re-read from GitHub main every 5 min — Engine 22 updates it when the count changes), owner SMZ zone edge/midline, profile POC/VAH/VAL. Frozen when first formed (point-in-time).
- Outcome on 1m closes: REACHED (±1 pt), HELD (≥10 pts back), BROKE (5 closes ≥2 pts through, or one ≥10 through), EXPIRED (24 h), UNRESOLVED (6 h). Counts are descriptive until ~30+ decided cases per bucket and an out-of-sample check.
- Owner-recorded cases (`services/core/data/engine18-confluence-owner-cases.json`) show as `ownerCases`, not counted. First: Dec 3 7432.75 midline seller wall, high 7432.25, HELD (~30 pts).
- Phone (Dec 3): 🟣 CONFLUENCE approaching (1m close within 5 pts) and reached, once each, only clusters with ≥4 types incl. an owner SMZ zone, live only, labelled SHADOW. Off: `ENGINE18_CONFLUENCE_PUSH_ENABLED=NO`.
- Engine 22 agreements (Dec 3): a C tag and its retracement = one source; watched levels labelled by real name (7374.50 = E22_MICRO_W2_B, an older Micro level, not the current Submicro B 7422.50); clusters store Engine 22 wave context (degree, wave, leg, expectedRole, role incl. KILL/CAP/LIMIT) when the fibs source provides it. Next: Engine 22 live-fibs endpoint replaces the file (file = backup); combined phone alert with "(2) complete"; outcomes into the Engine 22 ledger.
- First live target: 7374.50–7382 (E18 BUY 7382/7378.5, E22 fib 0.5 = 7375, E22 B 7374.50, zone top 7378.50, VAL 7380).

## inZone minute read (owner GO Dec 3; contract agreed with Engine 3 Lead and Engine 4 Lead)
- Worker `engine18InZone.js` → `zoneFeed.inZone` (engine18.inZone.v1) → main `GET /api/v1/engine18/zone-feed?symbol=ES&sinceSeq=&sinceMs=&limit=` (`inZone`; limit default 60, max 400) and Engine 3's in-process `engine18ZoneRead.inZone`.
- Per completed 1m bar in a visit: tag DEFENSE_IN_PROGRESS / DEFENSE_FAILING / NEUTRAL (level named; no buy/sell/long/short words), absorption flag + raw numbers, session and time-of-day pace (CME date, 10 sessions, needs 5), Rithmic aggressor split with LIVE/HISTORY, tests (1m/5m/10m), currentHolder (3 held 5m/10m tests in 60 min), bars5, barSoFar (display only), SHADOW_EARLY_FORMING / SHADOW_EARLY_FAILING events (never pushed). Decisions unchanged: Engine 3 / Engine 4 decide on completed bars.
- Aligned to Engine 3: approach side from completed 10m closes (UNKNOWN = no buffer); buffer max(15% width, 2); midline band ±15% of full width; visit end after 2 completed 1m closes outside zone + buffer; midline vote BROKEN only with a held 10m close beyond the band (5m full body alone = FAILING); edges BROKEN on 5m full-body.
- visitId: Engine 26 id via Engine 4 v8 (`visit-map.json`). Engine 3 wants its own v7 id, but its guard test forbids reading `engine3V7` outside v7 — open question to Engine 3 (publish the id somewhere neutral).
- Engine 4's buy/sell is estimated from bar shape; Engine 18's is real aggressor data — both published side by side via `bars5`.

## Zone history for Engine 1 (owner GO Dec 4; Engine 1 Manager requests (a) + (b))
- Worker (#595): `zoneFeed.zoneProfiles` (current-session 1-pt bins over zone ± max(15% width, 2), in-zone POC, POC vs midline, edge drop-off < 30% of POC volume) and `zones[].turns` (closed 5m/10m: WICK_REJECTION per level, MIDLINE_TEST held, BODY_CLOSE_BEYOND_TOP/BOTTOM). Zones within ±150 pts.
- Main: `engine18ZoneHistory.js` writes one record per zone per closed 10m bar to `/var/data/replay/engine18/zones/<CME date>.jsonl` (profile, turns + events since last record, size class, votes, e3/e4, visit, inZone counters/holder/tests). Flag `ENGINE18_ZONE_HISTORY_ENABLED` (default on; `NO` = off). Kept 365 days.
- API `GET /api/v1/engine18/zone-history` (index) and `?zoneId=|stableId=&from=&to=&limit=` → records + `profile5d` (last record of each of the last 5 CME sessions, bins summed).
- Stable IDs: `stableId` from Engine 1's registry `services/core/data/engine1-zone-registry.json` (Engine 1 owns it; read tolerantly: `zones[{stableId, zoneId?, low, high}]`) when present.
- Owner approved one bounded read-only Rithmic history test (depth of minute history). Not run yet.

## Free structural levels in the confluence scorecard (owner GO Dec 4)
- `engine18Structural.js` (main): ROUND_100 / ROUND_50 (±120 pts), PRIOR_SETTLE (proxy: close of the 13:59 AZ 1m bar), PRIOR_HIGH / PRIOR_LOW, ON_HIGH / ON_LOW (session start → 07:30 AZ; developing before), WEEK_OPEN / MONTH_OPEN (1h bars), session VWAP. Polygon front-month bars, completed only. Refresh 1m every 5 min, 1h every 30 min. Off: `ENGINE18_STRUCTURAL_LEVELS_ENABLED=NO`.
- One source type STRUCTURAL in clusters (several kinds at one price never inflate); buckets: with round 00 / prior-day / overnight / VWAP / week-month open.
- Not yet: CME ES options OI by strike (free Daily Bulletin PDFs, sections 47/48 — needs a parser); FlashAlpha ES levels are Growth tier ($299) — free tier can only test SPX levels via the basis.

## Liquidity Story, step 1: liquidity map + sweep states (owner GO Dec 23, rule sheet approved Dec 24 2026, "Yes to all")
Shadow / research only, confirmation only. Code: `services/core/logic/engine18/engine18LiquidityMap.js`. Rule sheet: project doc `claude/ENGINE18_LIQUIDITY_MAP_RULE_SHEET_DRAFT_2026-12-23.md` (approved).
- **Levels:** PDH/PDL, ONH/ONL (fixed at the 7:30 open), ORH/ORL (7:30–7:35), 5m swing highs/lows, rejected pokes (wick ≥ 2 pts), equal highs/lows (within 1 pt), unfilled 5m FVGs, owner zone top/bottom/midline (read-only), external levels (Engine 22, later).
- **States:** UNTAKEN → TESTED (within 1 pt, counted) → TAKEN (beyond by any amount) → judged on finished 5m closes:
  - **REJECTED:** a 5m close back inside within 3 candles (15 min).
  - **ACCEPTED:** 2 finished 5m closes in a row beyond.
  - **UNRESOLVED:** neither within 6 candles.
  - **FAILED_BREAK** (owner Dec 24): ACCEPTED, then a 5m close back inside within 30 min. That's the late trap.
  - REJECTED and FAILED_BREAK levels are back in play and can be RETAKEN.
- **Noise filter** (owner Dec 24):
  - FVGs only if ≥ 2 pts wide; swings only if ≥ 3 pts from the window's opposite extreme.
  - Price levels within 1 pt merge into one cluster under the strongest name (PDH/PDL > ONH/ONL > ORH/ORL > equal > poke > swing > FVG).
  - Owner zones and external levels are never merged or removed.
- **Measures per take:** points beyond, contracts in minutes fully beyond, and buyers/sellers from Engine 18 flow when `flowValid` (#835/#836). Missing = null, never zero.
- **Point in time:** a level is never used before its `createdT`; bars must be strictly increasing; `t` = minute close.
- **Next steps:** flow proof (after #835/#836 pass 18D) → story tracker → AI reader (new cost, owner OK) → grader. The Engine 22 AI wave bot reads the story read-only (owner Dec 23).
