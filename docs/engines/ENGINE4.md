# Engine 4 — Volume participation at the negotiated zones (passover, Dec 2 2026)

**Owner:** Brian · **Lead:** Claude Engine 4 Lead (own chat) · **Auditor/reviewer:** ChatGPT Engine 4 (Engine 4 Manager) · **Independent code review:** Sentinel (`.claude/agents/engine28-reviewer.md`) · **Developers:** Volume Lab (`engine4-volume-lab`), Builder (`engine4-builder`), Session Clock (`engine4-session-clock`), Learner (`engine4-learner`, daily after the close).
Umbrella issue: **#365** (label `engine4`). Coordinate with Engine 3 on **#446**. Status of all work: `docs/engine28/STATE.md`.

## 1. Engine 4's one job
Engine 26 says **where** (the owner's negotiated zones). Engine 3 says **what price is doing** there (LONG / SHORT / NEUTRAL). **Engine 4 says who is participating, from volume, on its own: BUYERS / SELLERS / NONE.** Engine 4 never reads Engine 3's direction and never creates permission or orders. Engine 6 approves only when the two agree in the same zone visit. Engines are confirmation-only; PAPER only.

## 2. The problem (owner, Nov 30 – Dec 2)
- Engine 4 confirmed too easily: Nov 30 04:00 LONG at relVol 0.63 and 05:01 SHORT at 0.68 were approved; Dec 1 08:16 SHORT confirmed on one candle.
- …and too late: v1 waits for Engine 3 and reads the forming 5m bar as "current", so it confirms only in the short window after a 5m close. Dec 2's two shorts were missed (the 07:50 rejection bar was green).
- Four stacked layers, about 7,000 lines. Full audit: claude.ai Project doc `claude/ENGINE4_CODE_AUDIT_2026-12-02.md`.

## 3. Code map (today)
| Layer | Where | Live? |
|---|---|---|
| 0. ES volume service (10m) | `logic/esVolumeBehaviorEngine.js`, `/api/v1/es-volume-behavior` | Yes (feeds the fast lane and v1's 10m veto) |
| A. Fast lane | `jobs/buildStrategySnapshot.js`: `buildEngine4FastImbalanceParticipation`, `buildEngine4CurrentScalpParticipation`, `buildPaperScalpParticipation`, `buildEngine22LifecycleParticipation` | Yes; read by Engines 26 / 27 / 15ES |
| B. v1 canonical | `logic/engine4/buildAuthorizedReactionParticipation.js` + subfolders | Yes: what Engine 6 reads when the v7 flag is OFF |
| C. v2 | `logic/engine4/v2/` | Shadow; rerun as a stand-in by `logic/engine6/engine3V7LiveGate.js` when `ENGINE3_V7_LIVE_ENABLED` is ON |
| Dead | `logic/engine4/authorizedReactionParticipation.js` (imported nowhere) | No |

## 4. Owner rules (Dec 2) — the v8 design
Full spec: claude.ai Project doc `claude/ENGINE4_REBUILD_SPEC.md` (owner-approved for **shadow research only**).
- Same Engine 26 alarm and visit as Engine 3 (15% band of zone width on the side price is on); visit unknown = UNKNOWN.
- **Path A (default, owner-locked):** two distinct completed 5m bars in the same visit, both relVol ≥ 1.0, same side, no qualifying contradictory bar. The rejection bar counts as bar #1 whatever its colour. Never one candle. Repeated snapshots never count twice.
- Relative volume = same 5m slot over 10 valid sessions (holidays, half days, roll days excluded); the 20-bar median is always published for comparison.
- Side needs two of three agreeing pieces of evidence (close location, rejection wick, close-to-close progress), or a zone-edge defense on heavy volume. Candle colour is never used. Labelled "inferred from OHLCV" until Engine 18 order flow is validated.
- Faster options (5m follow-through, scale-in 1-of-3 MES, 1m path) are **research only**; Engine 6 never reads them.
- Engine 6 (later, separate owner approval): LONG + BUYERS_CONFIRMED or SHORT + SELLERS_CONFIRMED, same `visitId`, both standing at the same evaluation, either first.

## 5. Test cases
Nov 24 bullish setup; Nov 25 11:31 (+401); Nov 30 04:00 and 05:01 (must be NONE); Nov 30 P3 longs 05:00 / 06:30 / 08:30; Nov 30 07:13–07:28 chop (TWO_SIDED); Dec 1 07:30 after the 7,400 sweep (no BUYERS); Dec 1 08:16 (no single-candle confirm); Dec 1–2 overnight 7,382; Dec 2 short 1 (06:30–07:30) and short 2 (green 07:50 bar); Dec 2 13:50 zone-bottom break.

## 6. Process (same as Engine 3)
Audit → freeze live Engine 4 (no band-aid patches; a bad trade becomes a test case) → one spec → Volume Lab measures → Builder builds v8 in shadow → ChatGPT Engine 4 audits → Sentinel reviews the exact SHA → owner says "merge ###" → Volume Lab scorecard over weeks → owner approves any live switch → delete the fast lane, v1, the dead file, `engine45` and stale tests in one plan.

## 7. Guardrails
PAPER only; confirmation only. Completed bars only; no lookahead. No secrets or licensed market data in the repo. Owner zones read-only; don't edit Engine 3 or Engine 8 files. Merging to main auto-deploys, so merge off-hours and only on the owner's word. Be gentle with the production backend when pulling Replay (one request at a time).


## Volume baseline: same time of day (owner, Dec 6 2026)
- Volume is always compared with the **same time of day in the same part of the day** (`volumeRule: TOD_PRIMARY`), never with the last 20 bars. Cause: the Dec 6 Sunday-open miss (Sunday bars at 1.3-2.0x normal for the time read 0.2-0.3x against Friday's day session).
- Parts of the day (`marketClock.js`, New York clock so daylight saving is automatic): Sunday open (Sun 18:00 NY = 16:00 AZ), overnight / after hours (18:00-08:00 NY), pre-market (08:00-09:30 NY), regular (09:30-16:00 NY = 07:30-14:00 AZ winter, 06:30-13:00 AZ summer), post-close (16:00-17:00 NY), halt (17:00-18:00 NY), weekend closed.
- Normal = median of the same 5m slot over the last 10 valid sessions (>= 5 needed). Sunday open vs past Sunday opens (>= 3 needed; until then the same slot on weeknights, labelled). No history yet: median of the prior bars of the same session and part of the day (>= 6), never across a break.
- A bar passes at >= 1.0x of its own normal. Side still from bar shape (close location, wick, close-to-close), never colour.
- Session Clock (`engine4-session-clock`) watches the clock, tracks volume per part of the day and keeps the baselines healthy. Holidays and early closes are not modelled in code yet.

## Two bars to start, two bars to end (owner, Dec 8 2026 — LIVE)
- **Start:** two adjacent completed 5m bars on the same side, each >= 1.0x normal for that time, after the other side's last qualifying bar = CONFIRMED. No waiting for old bars to leave a 3-bar window (`twoSidedMode: ALTERNATING`). TWO_SIDED only when the sides alternate bar by bar; the newest bar stays bar 1 of its side.
- **End:** a confirmation stays on until the other side confirms with two adjacent bars of its own, volume fades (2 bars < 1.0x normal; was 0.7x until #712, Dec 8), the visit ends, or 60 min pass since the last same-side qualifying bar (refreshable) (`confirmHold: TWO_TO_END`). One opposite bar = "being tested" (display only, never an Engine 6 input).
- Same principle as Engine 3's stable GO (P14). Replay Dec 3-8: median confirmation 25 min (was 15), one-bar flickers 9 (was 11 of 31 / 18 of 51), hit rate per confirmation unchanged (~51%). Combined Engine 3 + 4 + 6 trade replay to follow.

## Volume Turn add-on (owner direction approved Dec 11 2026)
- A shadow add-on next to Engine 25 to help Engine 4 read volume turns earlier (closer to the zone midline): 10m volume/breadth, 1H rolling over, speed of turn, divergence vs QQQ/RSP/MDY/VIX, agreement, position in zone. Evidence only; **Engine 4 owns the vote (D2)**. Engine 4 uses it only after scoring and owner approval. Plan: [VOLUME_TURN_ADDON.md](./VOLUME_TURN_ADDON.md).

## Inputs from Engine 25 and Engine 29 (owner LOCKED Dec 14 2026)
Why: Engine 4's GO comes late, usually at the zone edge (Dec 4-10 paper fills: 4 of 5 shorts/longs filled near the bottom/top, not the midline; Dec 11 12:10 short never confirmed). Owner goal: know who is taking over **while price is still near the midline**. Engines 25 and 29 built shadow evidence for this. **Engine 4 owns the BUYERS / SELLERS / MIXED vote (D2). These inputs have no vote and grant nothing.**

**A. Engine 25 Volume Turn (live shadow, merged Dec 14; first readings Tue Dec 15 07:40 AZ)**
- Read: `GET /live/engine25-volume-turn` (latest), `/live/engine25-volume-turn/history?date=YYYY-MM-DD`. Updates each Engine 25 live refresh (~5 min); each finished 10m candle counted once; first published value only (no lookahead).
- Fields: `oneHourWeakening {active, direction, sinceCandleUtc, pointsTowards50}` (1h moves >= 10 pts toward 50 over 2 h while ES makes a new extreme); `tenMinBurst {active, candleUtc, unusualVolumeX, flipDirection}` (>= 2x the larger of the prior-6 median or 5, flip within 2 candles); `sequence {NONE | WEAKENING | BURST_AFTER_WEAKENING, wrongOrder}`; markers `WEAKENING_START`, `BURST`, `SEQUENCE_COMPLETE`; plus `TURNING_TO_BUYERS / TURNING_TO_SELLERS / NONE`.
- Stock session only (07:30-14:00 AZ). Overnight turns are not covered.

**B. Engine 29 summary for Engine 4 (proposed Dec 14; Engine 29 builds it, read-only, shadow)**
- Content, in Engine 4's order of use: (1) CONFIRMED in-zone traps at the midline / edges and `LONG_RISK` / `SHORT_RISK`; (2) squeeze AT RISK / FAILED; (3) Active Move + Live 10m read (with or against the move); (4) 1H control (last: 1h reads lagged the turn by up to an hour on Dec 11).
- Shape: `latest` (every 5 min, with `asOf`, `freshness`, `contract`) and `zoneVisitEvents[]` keyed by Engine 26 `visitId` (E26V-...). Each event: stage POSSIBLE -> CONFIRMED / CANCELLED, level and level type, price, candle time, **first published time**. Traps are two-stage since PR #870 (5m POSSIBLE, 10m close CONFIRMED or CANCELLED; key levels only, break >= 2 pts, 30-min cooldown). Only CONFIRMED is scored.

**Rules for both**
1. **Shadow log only.** The new Engine 4 shadow logs them every 10 min next to v8's own read, Engine 3's state and price position in the zone (points from the midline). No Engine 4, Engine 6 or trading decision changes.
2. `STALE`, `V2_UNAVAILABLE`, `UNAVAILABLE`, `SESSION_CLOSED`, missing or old = **unknown**, never "no turn" / "no trap". No fallback to older data.
3. Event days (FOMC / CPI windows) are marked and left out of the score.
4. **Scorecard after 1-2 weeks (Volume Lab):** per zone visit and part of the day: where each signal came (points from the midline), minutes before v8's GO, result at +10 / +30 / +60 min, false signals, and late / false GOs with vs without each input.
5. **Use only after:** scorecard to the owner -> owner decides whether and how -> Sentinel review (and ChatGPT review for a big change) -> owner "merge ###". A trap that would block a GO needs its right / wrong count first (example: Dec 14 10:30 sellers trapped at midline 7074.75 while Engine 3 said GO SHORT; price bounced ~15 pts).
6. Engine 22 is the map, not a vote (owner + Engine 3 Lead, Dec 11): which side to watch and when a turn is near, via the shared `readSubmicroCard` (roll-translated since Dec 14).

## Shadow GO: who is taking over (owner Dec 14 2026 — SHADOW, built)
Owner: "build it right", start using it within days, not weeks. Code: `services/core/logic/engine4/shadow/`. Switch **`ENGINE4_SHADOW_ENABLED=yes`** (default OFF). Logs what Engine 4 *would* say; nothing reads it for permission; no Engine 6 / trading change.

**Rule** (every cycle while price is in an Engine 26 zone; config `shadow/config.js`):
1. **Market control** = BUYERS / SELLERS when >= 2 of 3 votes agree: breadth 1h, stock volume 1h (Engine 25 `participation.distributionPressure.tactical1h`, the cockpit numbers; Engine 25's own available / fresh flags), and health + ES meter together (cockpit health = Engine 25 composite headline, <= 75 min old; ES meter master <= 20 min old; one vote only when both agree). Vote lines 55 / 45. Distribution is logged, not a vote. Fewer than 2 usable inputs = UNKNOWN.
2. **Map** (Engine 22, shared `readSubmicroCard`): side of the wave in progress (expected next once complete). A map pointing the other way refuses the GO; an unread map does not block (logged).
3. **Trigger** toward that side, any one: Engine 25 Volume Turn `BURST_AFTER_WEAKENING` (burst candle <= 30 min old), Engine 29 CONFIRMED trap of the other side at the zone midline / edge (first published <= 30 min ago), or v8 `<SIDE>_CONFIRMED`.
4. **Blockers** (Engine 29): in-zone risk against the side; squeeze ACTIVE against it or AT_RISK / FAILED in its own direction.
5. All pass = **shadow GO**, logged with time, price, points from the midline and triggers. It holds for the visit; flips only when the other side passes the same test.
- **Own visit per zone**: Engine 26's visitId switched between two ids for one zone on Dec 11 (8:30 and 12:30 starts), so the shadow keys visits by zone and ends one after 10 min out of the zone or on a new zone. Engine 26's id is logged.
- Missing / stale / unavailable = UNKNOWN, never a vote or "no signal". No fallback to older data.

**Files / endpoints:** `$REPLAY_DATA_DIR/replay/engine4-shadow/` (`state.json`, `YYYY-MM-DD.jsonl`: one line per 5 min in a visit + every GO / FLIP / VISIT_END). `GET /live/engine4-shadow`, `GET /live/engine4-shadow/history?date=`. Published in the snapshot at `confluence.context.volume.engine4Shadow` (display only).

**Tools:** `scripts/engine4ShadowReport.mjs --date` (daily scorecard: where each GO came, minutes vs v8, +10/+30/+60, RIGHT = +4 before -4 within 60 min); `scripts/engine4ShadowReplay.mjs` (same code over saved snapshots; saved snapshots lack the cockpit health, Volume Turn and Engine 29 summary, so replays show market + map only).

**Replays (Dec 14):** Dec 11 short: market + map agreed SELLERS at 12:14 at 7097.25 (8.75 below mid); v8 never confirmed; no trigger data existed then. Dec 14: market + map SELLERS from 10:40 (breadth 15%, stock volume 18%); v8 confirmed BUYERS at 10:45 -> shadow kept WAITING (market against).

**Found while building (Dec 14):** Engine 6's live gate (`engine3V7LiveGate.js`, NEXT block) requires `v8.state === "CONFIRMED"`, but v8 publishes `BUYERS_CONFIRMED` / `SELLERS_CONFIRMED`, so every valid v8 confirmation is blocked as `ENGINE4_V8_COMPLETED_BAR_EVIDENCE_INVALID` (proof: Dec 14 10:45 snapshot). Reported to the owner; the fix belongs to the gate owner.

### After-hours volume floor (owner Dec 18 2026: "lets move to 1.3")
- After hours (Sunday open, overnight, pre-market, post-close) a bar needs **≥ 1.3× normal** for its time slot to count. Regular session stays **1.0×**.
- Why: the Dec 17 00:05 short confirmed on a 1.11× bar. Dec 6–18 big overnight moves started at a median 2.2× (12 of 16 at ≥ 1.5×), so they still pass.
- Dec 16–17 night check: 2-bar confirmations 23 → 15; the 00:05 sellers read is gone; the 02:30–02:40 buyers run is kept.

### Engine 4 at Engine 3 v8's GO (owner-approved Dec 19 2026, via the Engine 3 Manager, issue #446)
- **Volume is required on every GO.** LONG needs Engine 4 = BUYERS confirmed, SHORT needs SELLERS. NONE = no trade; opposite side = no trade. Engine 6 needs Engine 4's "yes", not just "no objection" (owner: "you have to have engine 4 with volume").
- **Match:** zone + side, with Engine 26's visit ID as backup. GO candle close = `go.startMs`; why a GO ended = `go.lastEnded.reason`.
- **No 20-minute freshness rule.** It was proposed Dec 18 and dropped: in the Dec 11–18 replay it blocked 0 of 7 confirmed GOs. Same visit + same side, GO ends after 60 min with no fill, and Engine 6 uses only a GO record ≤ 3 min old already keep it fresh.
- **Blocked-GO case list:** every GO that volume blocked is logged in `docs/engine4/BLOCKED_GO_CASES.md` (time, zone, side, Engine 4's read with both bars vs normal, price +30 / +60 min). If winners keep piling up there, a narrow change is tested on replay first and the owner decides. No change before that.

### PROPOSED (owner OK needed): Engine 4 "memory" at Engine 3's GO (Dec 20 2026, from Engine 20)
Rule sheet. Code is behind `ENGINE6_E4_MEMORY_ENABLED` (default OFF). With the switch off nothing changes.

**Problem.** The volume usually comes first, and Engine 3's GO comes 10–40 minutes later, after price takes and holds the midline. By then the volume has eased, Engine 4 is back to NONE, and Engine 6 stands down. Example: Dec 17, zone 7082–7130, GO LONG 03:20 AZ, no trade; price went to 7375.

**Rule (plain words).**
1. Engine 6 may use Engine 4's **last confirmed read of this visit** in place of its current read when **all** of these hold:
   - same side as the GO: BUYERS for LONG, SELLERS for SHORT;
   - same zone and same visit as Engine 3's GO;
   - Engine 4 last said that side (on a completed 5m bar) **no more than 60 minutes** before now;
   - the read came from 2 real completed 5m bars inside the visit, as for a normal confirmation;
   - Engine 4 is not confirming the **other** side right now.
2. **The other side cancels it.** If the other side confirms (2 bars) after the read, the memory is gone for that visit. One opposite bar alone does not cancel it. (The backtest did not cancel; Engine 20 to re-run with this.)
3. A new visit starts with no memory.
4. Everything else is unchanged: Engine 3's GO, entry area and cage; Engine 6's other checks; Engine 26B, 7, 8, 9.

**Who owns what.**
- **Engine 4 owns the memory (the fact).** It already keeps a state per visit with the two bars. It publishes `lastConfirmed: { side, bar1, bar2, confirmedAtBarCloseMs, lastSaidAtBarCloseMs, visitId }`, the most recent confirmed side in this visit (a new confirmation of the other side replaces it). It never decides a trade.
- **Engine 6 owns the window and the decision** (60 min, switch, reason code `ENGINE4_FROM_MEMORY`). It does not keep its own copy of Engine 4's history.

**Window: 60 minutes**, as Engine 20 tested (30 min was also tried). Owner to confirm 60.

**Evidence (Engine 20, Oct 20 – Dec 18, FOMC/CPI out, 5m management):** 24 trades / +346.25 pts / PF 1.49 → 31 trades / +668.5 pts / PF 1.89. Same losers (10) and max drawdown (268). 31 trades is an early read. Re-run after #1009 (1m management) and with the cancel rule (2).
