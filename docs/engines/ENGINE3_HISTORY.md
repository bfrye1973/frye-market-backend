# Engine 3 — history and case log (moved from ENGINE3.md, Dec 8 2026)

This file keeps the original Nov 30 passover, the v5 audit, the R1–R6 build log and the case evidence **unchanged, for reference only**. The rules Engine 3 follows live in `docs/engines/ENGINE3.md` (the rulebook). If this file and the rulebook disagree, the rulebook wins.

---

# Engine 3 — Price action at the negotiated zones (passover, Nov 30 2026)

**Owner:** Brian · **Lead:** Claude Engine 3 Lead (own chat) · **Auditor/reviewer:** ChatGPT Engine 3 · **Independent code review:** Sentinel (`.claude/agents/engine28-reviewer.md`) · **Coordinator:** Atlas (Engine 28 Manager).
Umbrella issue: **#446** (label `engine3`). Status of all Engine 28 work: `docs/engine28/STATE.md`.

## 1. Engine 3's one job
Engine 26 says **where** (the owner's negotiated zones). **Engine 3 says what price is doing there**: is buyer or seller control developing at this zone, right now? Engine 3 never creates permission or orders. Engine 4 judges volume independently. Engine 6 decides permission. Engines are confirmation-only; PAPER only.

## 2. The problem (owner, Nov 30): Engine 3 is not reading price action the way it was designed
Evidence from production Replay, Nov 30 (Arizona time, zone 7295.75–7334.50, midline 7315.125):

| Time | Price | What Engine 3 did | Should have done |
|---|---|---|---|
| 04:00:55 | 7352 (17.5 pts **above** the zone) | Held an old LONG ("SIGNAL_HELD"; "local control cannot withdraw held canonical signal"). Engine 4 confirmed it for one cycle at 0.63 relative volume, and Engine 6 approved. | Nothing: price had left the zone (no chasing) |
| 05:01 | 7332.5 (3 min after touching the zone top) | Called **SHORT, good**. Engine 4 confirmed SHORT at 0.68 and Engine 6 approved; only Engine 8's duplicate guard stopped it. | Nothing: top half of the zone, no time in the zone, with-trend is LONG |
| 05:04–05:22 | Pullback to 7319.75, about 5 pts above the midline, then bounce | "Waiting, mixed" the whole time; said LONG at 05:28, after price had left | **A++ LONG**: midline pullback that held |
| 07:13–07:28 | 7332–7334.75 at the zone top | LONG → LONG → SHORT → SHORT → LONG, each called "good" | Neutral: no time in the zone, no midline story |

The same pattern shows on Nov 25 08:01 (LONG approved 23.5 pts outside the zone) and Nov 27.

## 3. Audit of the v5 source (ChatGPT Engine 3, Nov 30), with Atlas's corrections
**The price-action intelligence exists in v5 and should be kept:**
- higher highs/lows and lower highs/lows
- higher/lower closes
- range expansion and contraction
- compression and overlap
- wick rejection
- midline interaction
- sweeps
- failed breakouts and breakdowns
- reclaims and follow-through
- buyer/seller scoring

(Atlas had said earlier that midline, sweeps and retests were not read. That was wrong: they exist. The problem is how they are combined and timed.)

**What is wrong:**
1. **1-minute evidence has zero directional authority**, so explosive moves are missed. Direction is set only from completed 5-minute candles. 10m can't set direction.
2. **Rolling candle windows instead of tracking the zone episode.** Momentum looks back 5 candles (5m, ~25 min) and contact looks back 8 (~40 min), so behavior from before the current zone visit leaks in.
3. **Pre-departure reset is too loose.** Losing same-side 5m control can release the direction and set the opposite one in the same evaluation, which causes the flip-flopping.
4. **Held direction and entry eligibility are tied together.** After a 10m departure, EMA10 "travel" keeps the direction alive, and the Strategy 1 handoff does not require price to still be in the zone. That caused the 04:00 LONG.
5. **Overlapping evidence is counted more than once.** Reaction, reaction bias, follow-through, contact, momentum and approach can all come from the same move, which inflates "good/strong" conviction.

**Current settings (algorithm internals, not owner-approved rules):**
- control score ≥ 55
- strong ≥ 75
- advantage over the other side ≥ 15
- close progression 67% of candle pairs
- structure progression 50%
- range expansion/contraction ±15%

## 4. Owner rules Engine 3 must serve
Full text: claude.ai Project doc `claude/STRATEGY1_OWNER_TRADING_RULES.md` (§2 entries, §2C filters, §7 zone timing, locked Nov 23 / Nov 30).
- **A++ = pullback to the midline** that holds; inside the zone = A; edge only = B. Don't chase impulses through a zone.
- **Sweep vs. break:** a wick beyond the edge that closes back inside = sweep (the zone holds); a real break needs a full-body close beyond; a close back inside cancels the break; break-retest of the broken edge from the other side = entry.
- **Filters:** with the trend; no chasing after price leaves the zone; room to target ≥ ~1.5R; no longs into the top of a zone from below (mirror for shorts); a capitulation spike ends entries in that direction.
- **§7 timing (Nov 30):**
  - Reset all signals when price leaves the zone.
  - Engine 26A wakes Engines 3 and 4 on re-entry.
  - LONG = midline pullback that holds at or above it.
  - SHORT = time in the zone + a 10m close below the midline; no shorts in the top half (mirror for longs).
  - A reaction holds 2 cycles.
  - Engine 4 needs relative volume ≥ 1.0 for 2 cycles.
- **§8 near-zone buffer (LOCKED Dec 2 22:05 AZ):** buffer = max(15% of zone width, 2.0 pts), approach side only, every negotiated zone. Far side stays at the real zone line; stops and targets keep the real zone lines. One helper computes it everywhere: `zoneBufferPoints()` in `services/core/logic/engine3/v7/zoneBuffer.js`. v7 applies it with `inZoneOrApproachBand()` (same file): approach side from the active visit (fixed for the visit), else completed 10m closes beyond zone + buffer (B1 rule); UNKNOWN = no buffer. Price beyond the far edge is outside; a visit still ends only on live price outside + 2 completed 1m closes outside.
- **Open owner decision:** the audit challenges a *universal* 20-minute wait (it would kill fast institutional moves). Atlas's suggestion: keep 20 min for shorts in the top half and counter-trend; let a momentum path be faster with stronger proof. **Backtesting decides; the owner approves.**

## 5. Target design (agreed direction; details to be finalized with the owner)
- **Track the zone episode:** from entry into the zone to exit, as one story, instead of rolling windows.
- **Separate direction from entry eligibility:** Engine 3 can hold a view, but "OK to enter now" expires when price leaves the zone or the setup is stale.
- **Three recognition paths, bullish and bearish:**
  - **A, normal development:** weakening sellers, higher lows, structural control.
  - **B, strong momentum:** displacement, range expansion and sustained progression before price escapes the zone. Faster, but with stronger proof. 1-minute evidence gets a defined role here.
  - **C, pullback/retest:** midline defense, broken-edge retest.
- **Adaptive responsiveness:** exceptional momentum is faster; normal is moderate; weak is slower; chop stays NEUTRAL; conflicting evidence waits; real invalidation withdraws promptly. Two evaluations of the same unchanged candle never count as two confirmations.
- **De-duplicate evidence** so one move is not scored several times.
- No path bypasses Engine 4 or Engine 6.

## 6. Team
| Name | Role | Does | Never |
|---|---|---|---|
| **Claude Engine 3 Lead** | Owns Engine 3 code and design | Agrees the design with the owner and the ChatGPT auditor; writes assignments; keeps this file current | Merges, deploys or changes live behavior without the owner's OK |
| **Zone Lab** | Continuous tester (developer) | Replays every interaction with the owner's zones (saved Replay plus live, daily). For every Engine 3 call it scores direction correct at +10/+30/+60 min, MFE/MAE, flip-flops, late calls outside the zone, missed A++. It publishes a **daily Engine 3 scorecard** (live vs. shadow). | Changes trading behavior |
| **Builder** | Developer | Builds the improved Engine 3 **in shadow mode** next to live (logs calls, touches no trades) | Switches shadow to live |
| **Sentinel** | Independent reviewer | Reviews the exact head SHA of every PR | Fixes or merges |
| **ChatGPT Engine 3** | Auditor | Design review, audit of results | — |

**Promotion rule:** the shadow Engine 3 goes live only after Zone Lab shows it beats live Engine 3 on the scorecard across several weeks and market conditions (not just Nov 30), Sentinel passes the exact SHA, and **the owner approves**.

## 7. What already exists to reuse
- **PR #445 (Gatekeeper, #444):** owner §7 timing rules as a gate in front of Engine 6, behind `STRATEGY1_ZONE_RULES_V1` (off). Its replay showed the gate blocks the bad trades (Nov 30 04:00 / 05:01, Nov 25 08:01), but it also blocks the Nov 25 11:31 +401 winner (relative volume < 1.0). It **cannot create the missed A++, because Engine 3 never saw it.** **Parked** until the Engine 3 design is agreed. Reuse its zone-episode state (`services/core/logic/strategy1/zoneRules/*`), its single config, and its replay harness design (snapshot-ordered, no lookahead).
- **Replay API (read-only):** `GET https://frye-market-backend-1.onrender.com/api/v1/replay/es/times?date=YYYY-MM-DD` and `/api/v1/replay/es/snapshot?date=YYYY-MM-DD&time=HHMM`. Snapshots are kept ~14 days; the Nov 24–27 evidence is preserved by `services/core/scripts/preserveIssue412Evidence.js` once the owner runs it. Bars: `/api/v1/futures/ohlc?symbol=ES&tf=5m`. **Never commit snapshots or bars** (licensed data); tests use synthetic fixtures.
- **Engine 28:** Backtester (#435), Coach (#438) for learning from every trade, Watchdog alerts.

## 8. Code map
- **Engine 3 v7 shadow (Builder, #511):** `services/core/logic/engine3/v7/` (see `v7/README.md`), output `confluence.context.reaction.engine3V7`.
- Shadow Engine 3 (Builder, #465): `services/core/logic/engine3/v6/buildEngine3Shadow.js` (entry), `trackEngine3ZoneEpisode.js`, `engine3ShadowConfig.js` (all thresholds), `engine3ShadowStore.js`, `runEngine3ShadowCycle.js` (load/build/save + `health`, `[E3 SHADOW ERROR]` log max 1/min, kill switch `ENGINE3_SHADOW_ENABLED`=no/false/off/0); reuses the #389 v6 modules. Rule (Lead, PR #466): leaving the band (as-of price or completed 1m close) ends the visit; a return is a new visit that starts NEUTRAL. 5m bars that start before the visit are not in-visit evidence. Far edge (N1, Lead): an as-of wick beyond the far edge blocks entry at once but keeps the visit and its approach side (fixed at visit start); only a completed 1m close beyond the far edge ends it; the old call needs a direction established after the breach. Leaving beyond the approach-side tolerance still ends the visit at once. Pending owner confirmation: B1 misses fast touch-and-go moves until B2 adds 1-minute Path B evidence. Output: `confluence.context.reaction.engine3Shadow` (read-only; Zone Lab scores `engine3Shadow.zoneLab.e3`).
- Engine 3 v5: `services/core/logic/engine3/v5/`
  - `state/directionStateMachine.js`: the ONLY direction authority
  - `state/departureState.js`, `state/ema10TravelState.js`, `state/engine3CanonicalStateStore.js`
  - `priceAction/buildPriceActionControl.js`
  - `control/resolveBuyerSellerControl.js`, `control/resolveReactionQuality.js`
  - `evidence/*`: candle facts, wick behavior, sequence momentum
  - `zone/*`: approach, contact, reaction, follow-through, zoneRelation
  - `timeframe/build1mEvidence.js`, `build5mReaction.js`, `build10mContext.js`
  - `buildEngine3Strategy1Handoff.js`: what Strategy 1 consumes
  - `canonical/buildCanonicalEngine3.js`
- Engine 4 fast lane: `services/core/jobs/buildStrategySnapshot.js` → `buildEngine4FastImbalanceParticipation`. It takes Engine 3's direction; it confirms on one candle with any volume pickup and has no relative-volume floor.
- Engine 6 Strategy 1 contract: `services/core/logic/engine6/strategy1PermissionContract.js` (NEUTRAL participation counted as a match).
- Engine 26A location candidate: `engine26LocationCandidate` in the strategy snapshot (`location.distancePoints`, `directionalBoundaries`).
- **v7 read order (R5):** `v7/context.js` (the only reader of other engines), `v7/sourceEngine22.js` (Submicro card, legacy Engine 22 normalizers), `v7/sourceEngine18.js` (Engine 18 liquidity, legacy level-record input), `v7/confluence.js` (generic level confluence). See §10.
- Do not edit Engine 8 files (Claude Engine 8 teammate, #425) or owner zone files.

## 9. First steps for the Lead
1. Read this file, the Project doc `claude/STRATEGY1_OWNER_TRADING_RULES.md`, PR #445 and its replay results, and `docs/engine28/STATE.md`.
2. Go through the rules with the owner. Settle the open decisions: universal vs. scoped 20-minute wait, relative-volume floor, trend source, a short-side A++ (pullback up to the midline that holds below it), and 1-minute authority in the momentum path.
3. Start **Zone Lab** first. You need the scorecard before changing anything, so improvements are measured, not guessed.
4. Then **Builder** for the shadow Engine 3, using paths A/B/C and the episode tracking.
5. Report through GitHub (label `engine3`) and update `docs/engine28/STATE.md`; the owner does not relay messages.

**Status Dec 2 — Engine 3 v7 rebuild (Builder, #511, draft PR #513, SHADOW):** `services/core/logic/engine3/v7/` implements `docs/engines/ENGINE3_REBUILD_SPEC.md` in six parts (location, visit, zoneState, evidence, decision, entryChecks) + `engine3V7Config.js` + `runEngine3V7.js`; rule-to-file map in `v7/README.md`. Publishes `confluence.context.reaction.engine3V7` (spec §5 record with `reason` naming the deciding part); kill switch `ENGINE3_V7_SHADOW_ENABLED=no`; own state file; nothing consumes it; B1 shadow still runs. No runtime import of v5/v6. Engine 26: reads the #506 `locationAlarm` when present, else adapts from the current candidate + 15% band. Engine 22 Submicro: read from the in-process wave strategy (interface + TODO for the Engine 22 Manager to confirm the card reading). Engine 18: not in-process (interface + TODO). Every spec §7 row is a synthetic test (`tests/engine3V7.test.js`). Interpretations to confirm are listed in `v7/README.md`. Next: Sentinel on the exact SHA, ChatGPT Engine 3 audit, Zone Lab replay of saved days, owner decisions §9.

**Dec 2 — v7 go-live switch (Builder, owner request 13:12 AZ, PR #515, branch `engine3-v7-golive-20261202`):** Render env var `ENGINE3_V7_LIVE_ENABLED` (default OFF; ON only for `yes`/`true`/`on`/`1`), read every cycle (on Render an env change restarts the service; the first cycle after that uses it). OFF = Engine 6 permission byte-for-byte as before. ON = Engine 6 (Strategy 1 PAPER) approves only when v7 is LONG/SHORT, `entryOk` yes, held ≥ 2 cycles, price in the zone or 15% band, v7's zone and candidate = the Engine 26 candidate, the call was made under that same candidate (`engine3V7.call.candidateId`, frozen at the call), and Engine 4 confirms (relVol ≥ 1.0 on 2 completed 5m bars, both in v7's direction, Engine 4 v2 read; owner §7.6/§7.7). v5 and the old Engine 4 fast lane cannot approve while ON (v5 kept as a diagnostic). v7 missing / error / unhealthy / no as-of price / stale = no approval + health warning (`[E3 V7 LIVE WARNING]`, max 1/min; fail closed, no v5 fallback). Engine 8/9 untouched (open trades keep their stop/targets/exits). Snapshot: `confluence.context.reaction.engine3V7LiveGate` and `permission.paper.engine3Source = "v7"` + `engine3V7Live` (ON only). Code: `services/core/logic/engine6/engine3V7LiveGate.js` (all values in `ENGINE3_V7_LIVE_CONFIG`, labelled); tests `tests/engine3V7Live.test.js`. Trader View display (`engine3Source`, v7 reason) is a separate PR (branch `engine3-v7-traderview-20261202`). Rollback: set the env var to `no` (or delete it).
- **Gate blockers added by #518 (Sentinel #515 HOLD), flag ON only:** `ENGINE26_NOT_AUTHORIZING_ENGINE3` (v7 `location.engine26Authorized` must be true); `SETUP_CLASS_MISMATCH`, `IDENTITY_SETUP_KEY_MISMATCH`, `CANDIDATE_IDENTITY_VERSION_INCOMPATIBLE` (Engine 26 candidate must be `NEGOTIATED_ZONE_ROTATION`, identity `engine26.strategy1.v2*`); `ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM` (Engine 4 v2 ADVERSE against v7's direction on any completed 5m bar from the one containing v7's call-evidence close, max 24 bars), `ENGINE4_ADVERSE_SCAN_NO_CALL_EVIDENCE` and `ENGINE4_ADVERSE_SCAN_INCOMPLETE` (a missing bar = not verified, health warning).
- **INTERIM, pending the owner's OK:** the Engine 4 adverse veto is interim until the independent Engine 4 (BUYERS/SELLERS/NONE) replaces it. Owner rules say Engine 4 v2 warnings are not gates, so the owner must approve keeping it (or `engine4AdverseVetoInterim: false`) before the flag is flipped. Record the decision here.
- **OWNER-OPEN, Engine 4 "2 cycles":** `engine4Mode` = `LAST_TWO_COMPLETED_5M` (default: the 2 newest completed 5m bars at evaluation) or `REACTION_BAR_PLUS_NEXT_5M` (spec §6: v7's evidence bar, frozen at the call, its second 5m half for a 10m bar, plus the next completed 5m bar). Synthetic results: Case 001 short 1 = default approves 07:10-07:14, spec never (the rejection bar's 5m half is green); short 2 = never under either; Nov 25 +401 LONG = both approve (default from 11:17, spec from 11:20).

**Dec 2 — v7 R1 (final revision, Builder, branch `engine3-v7-r1-20261202`, SHADOW):** Path B without a pivot (5m + 2 new 1m bars or an exceptional 1m run; fast arrival lifts once control holds), Engine 22 grade only (rule 17 trend = Engine 22 Submicro), the v5 ladder in `v7/structure.js` with a coverage map in `v7/README.md`, rule 7 weakening vs invalidation, near-midline A++ by % of width, rule 3 defense quality (research), EMA10 out of entry checks, fib + zone siren (`v7/fibSiren.js`), two-sided-midline siren filter. Details and open interpretations: `v7/README.md` "R1".

**Dec 2 — v7 R2 (owner order, Builder, branch `engine3-v7-r2-20261202`, SHADOW):** zone-broken concept removed (no intact/swept/broken, rule 5, BREAK_RETEST, rejected-push block, zone-break cancels; sweep = evidence only); midline memory decides direction (10m, 3+ defences = bias, opposite side forbidden until a held 10m flip); ±0.5 pt hold band; contested only after a 10m flip; arrival per approach (30 min); visit ends on live price (2 completed 1m closes outside); capitulation block removed; rule 10 midline chop blocks new paths and entries. Spec rules 2/4/5/7/10/12/17/19/20/23 rewritten in `ENGINE3_REBUILD_SPEC.md`; details and Builder interpretations in `v7/README.md` "R2". Live v5 / Engines 4/6/8 unchanged.

**Dec 2 — v7 R3 (owner rules, Builder, branch `engine3-v7-r3-20261202`, SHADOW):** momentum into an untested midline is allowed and drops to NEUTRAL on the first completed-bar rejection there; A++ GO = Engine 22 corrective-wave end at the midline + a confirmed rejection (first one, no 3 defences); without the wave end repeated defense = A. Spec rows 7b/7c; details in `v7/README.md` "R3".

**Dec 3 — v7 R4 (owner midline rules §4 / §10, Builder, branch `engine3-v7-r4-20261203`).** Owner turned `ENGINE3_V7_LIVE_ENABLED` ON (PAPER) at 07:55 AZ Dec 3, so v7 now drives Engine 6 PAPER approvals; R4 merges only after Sentinel + Zone Lab replay + owner OK. Seven rules, each with a switch in `engine3V7Config.js` (`r4`): (1) held 10m midline break = call, (2) while it stands only a 10m close back across cancels, (3) midline-chop count restarts after it, (4) no anchor cancel inside a fib SIREN band (floor cancel only), (5) fib-band reclaim GO, (6) midline owner beats the far-edge defense, (7) sweep -> first held midline pullback -> 2nd candle. Fixes Dec 3 04:50 SHORT (1-3), Dec 2 C-low LONG (4-5), Dec 3 07:00 LONG (6-7). Details and open interpretations: `v7/README.md` "R4".

## 10. Read order — always first (owner §11, OWNER-LOCKED Dec 3 19:49 AZ; standing design from R5)
Owner: "the first thing your engine needs to understand is Engine 22 Submicro" / "no band-aid fixes, this needs to be a long-term fix."
Every Engine 3 cycle reads its sources in this fixed order before any decision, through ONE module (`v7/context.js`), and publishes what it read (`engine3V7.context`):
1. **Engine 22 Submicro card** — the same object the owner's dashboard card is drawn from (`strategies["intraday_scalp@10m"].engine22WaveStrategy.currentWavelength.ownerNov29LowerDegree.submicro`, built by `logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js`, touches from `applyOwnerPriceTouchesV1.js`; drawn by Frontend `Engine22MarketStructureCard.jsx`). Wave, direction, developing/complete, origin, levels touched/next, invalidation, expected next wave, publish times. Reader: `v7/sourceEngine22.js : readSubmicroCard`.
2. **Engine 26 location** — zone, midline, buffer side (`v7/location.js`).
3. **Engine 18 liquidity** — size class at the midline (Zone Watcher, e.g. "mid · BIG · UNDEFENDED"), defended state per level (DEFENDED / UNDEFENDED / FAILING / BROKEN, count), sirens. Source: the zone-feed file the snapshot reads each cycle (`logic/engine18/engine18ZoneRead.js`), max 150 s old. Reader: `v7/sourceEngine18.js : readEngine18Liquidity`.
4. **Price action** — who holds the midline, tests, sweeps (§10; `zoneState.js`, `evidence.js`).
5. **Engine 4 v8** — record / panel only; Engine 3's decision never depends on it (independence). In the snapshot Engine 4 v8 runs after Engine 3, so it is normally "not read" here.
Rules: each source has one shape `{ read, reasonIfNot, ageMs, data }`; missing or stale = "<source> not read", never guessed. No other v7 file reads another engine. **Confluence is generic** (`v7/confluence.js`): one level list from all sources; when ≥ 2 independent sources agree within the zone buffer (and one is a Submicro level) at the level price is testing, the siren turns on for the side the Submicro card expects (the turn after its corrective wave). Price still confirms (§10.3); the grade rises one step only with a real Engine 22 publish time; a 10m close beyond the card's invalidation, or Engine 18 FAILING/BROKEN at that level, cancels the expectation. Switch: `ENGINE3_V7_READ_ORDER_ENABLED` (default OFF = R4 record unchanged). Details: `v7/README.md` "R5".
Every future Engine 3 change keeps this order: add a source to `context.js`, add its levels to `confluence.js : levelList`; no special branches for one night's case.
**R6 (draft, switch `ENGINE3_V7_R6_ENABLED`, default OFF):** step 3 reads the Engine 18 inZone minute read first (zone card = fallback; fails closed on stale / other zone / other contract / health); its liquidity-map levels join the confluence list; the 1m tag is WATCH / AT RISK evidence only. Owner §10 core principle applied generically: midline chop lowers the grade one step instead of blocking entry while the midline is defended for the call's side; only failure proof (held 10m break against, Engine 18 midline BROKEN, sustained DEFENSE_FAILING) keeps the block. Engine 22 wave end CANDIDATE = siren only, CONFIRMED with a publish time by the confirming bar = A++ eligible. Neutral visit id at `confluence.context.visit`. Details: `v7/README.md` "R6".

**Rule 17 room check mode (owner Dec 7 2026; Builder, branch `engine3-room-midline-20261207`, draft PR #671, switch `ENGINE3_V7_ROOM_CHECK_MODE`, default `CURRENT`; config `entry.roomCheckMode`, OWNER_LOCKED):** `CURRENT` = today's rule 17 (room from the current price, block < 1.5R; blockers identical to main). `MIDLINE` = reward this zone's midline -> the next zone's midline, risk this zone's midline -> the same Strategy 1 stop, block < 1.5R. `OFF` = rule 17 never blocks (owner 17:35 AZ: "remove the room block, I am just trading zone to zone"). Alias `ENGINE3_V7_ROOM_MIDLINE_ENABLED=yes` = `MIDLINE` (the mode var wins). Every mode records both R values (`entry.room.roomR`, `entry.room.midlineToMidline`) and Trader View PR #676 (display only) shows a "Room" line. In `MIDLINE` / `OFF`, rule 22 keeps the chase guard itself (`TOO_LATE` once price has run >= 1.0R from the call price, vs the Strategy 1 stop). Rule 16, the leave-the-zone reset, stop and targets (§12) unchanged. Details: `v7/README.md` "Rule 17 room check mode".

**Midline acceptance (owner Dec 7 2026 19:22 AZ "yes change that now"; Builder, branch `engine3-midline-acceptance-20261207`, switch `ENGINE3_V7_ACCEPTANCE_ENABLED`, default OFF; config `acceptance.enabled` OWNER_LOCKED, `acceptance.acceptanceBars10m` 6 PRE_REGISTERED):** Rule A: 6 consecutive completed 10m closes on one side of the midline (0.5 pt hold band counts for the holding side) inside the zone episode = that side owns the midline by acceptance (path C `MIDLINE_ACCEPTANCE`, grade A; A++ only with the existing Engine 22 wave-end support); a defended-test bias stays the owner when it exists; only a held 10m break (2 closes beyond the band) hands it to the other side. Rule B: while a side owns the midline (acceptance or bias), the opposite direction is NEUTRAL with the reason ("SHORT suppressed: buyers own the midline (acceptance)"); far-edge rejections and small-bar chop lower the owner's grade, never flip it. **Owner Dec 7 19:56 AZ (Sentinel #680 finding 3):** a new acceptance call and an acceptance entry only while price is inside the drawn zone (low <= price <= high; `acceptance.callNeedsPriceInsideZone`, OWNER_LOCKED); in the buffer or beyond, ownership / memory / Rule B stay, no call, no entry OK ("acceptance call needs price inside the zone"). Entry checks, Engine 4, room mode, stop / targets unchanged. OFF = live unchanged + shadow `evidence.midline.acceptanceShadow`. Details: `v7/README.md` "Midline acceptance".

## Guardrails
PAPER only · engines confirmation-only · no lookahead · no raw market data or secrets in the repo (it is public) · owner OK for every merge to `main` (auto-deploys), setting, cost and trading-rule change · owner zones read-only.

## PR #647 — pre-open brief + Engine 22 wave-end state (moved here from the rulebook, Dec 8 rebase on #696)

**Dec 6 — v7 pre-open brief (owner "go" 16:49 AZ, Builder, branch `engine3-preopen-brief-20261206`, switch `ENGINE3_V7_PREOPEN_BRIEF_ENABLED`, default OFF):**
v7 forgot the session across the daily halt / weekend (Dec 6 16:00 AZ reopen: fresh visit, LONG only at the zone top, missed).
At 15:45 AZ v7 builds `engine3V7.preOpenBrief.v1` from its last pre-halt view (zone, midline owner, defended 10m tests, bias, held
breaks, last call, candle action into the close, Submicro card, Engine 18 votes, source times; completed bars at or before the
halt start only). At the reopen, a first completed bar in the same zone or its approach buffer continues the visit: the carried
call must re-pass (price-feed guard, kill not broken, no held 10m break against, price on its side of the midline, entry checks
re-run) on the first completed bars, else it is dropped; a gap / other zone = fresh visit with the brief as context; a stale brief
is ignored and logged. OFF = brief + `preOpenBriefShadow` logged, decisions unchanged. Persisted in the v7 state file (persistent
disk). Code `v7/preOpenBrief.js`, details `v7/README.md` "Pre-open brief". Turning it ON needs the owner's OK.
Fix Dec 7 (owner "go" 14:30 AZ; Zone Lab real Dec 4 -> 6 replay): at the reopen the kill / wave context of the carry come from the
CURRENT Engine 22 card read that cycle, never from the brief's saved card (context only). Not read / cancelled / killed / recount
before the reopen = carry on price rules only (said so). Real replay: old head dropped the carry (Friday's stale W2 kill 7,318);
fixed = LONG A++ entry OK 16:02 AZ @ 7,291.

**Dec 7 — Engine 22 wave-end state (owner "go" 14:30 AZ, Builder, same PR #647, switch `ENGINE3_V7_WAVE_END_STATE_ENABLED`, default OFF):**
the shared Submicro reader adds `waveEndState` (CANDIDATE / DEVELOPING / CONFIRMED / KILLED, level, kill, confirm, status change,
known-at <= now) only for callers that ask (Engine 4 unchanged). ON: CANDIDATE with its level touched and the kill not broken, or
CONFIRMED, fills the wave-end slot the R3 A++ path / rule 13 raise / R5-R6 confluence raise already read, for the side after the
wave; KILLED drops it; price proof still required. Shown in the Submicro line of "What Engine 3 looked at". OFF: live unchanged,
a parallel shadow logs `waveEndStateShadow`. Code `v7/waveEndState.js`, details `v7/README.md` "Engine 22 wave-end state".

---

# R6 build notes (moved from v7/README.md; R6 removed Dec 8 2026, superseded by rulebook P12 / P3)

### R6 (Dec 3 evening; draft PR, switch `ENGINE3_V7_R6_ENABLED`, default OFF, needs R5)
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

