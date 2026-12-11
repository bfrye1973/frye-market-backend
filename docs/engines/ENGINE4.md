# Engine 4 — Volume participation at the negotiated zones (passover, Dec 2 2026)

**Owner:** Brian · **Lead:** Claude Engine 4 Lead (own chat) · **Auditor/reviewer:** ChatGPT Engine 4 (Engine 4 Manager) · **Independent code review:** Sentinel (`.claude/agents/engine28-reviewer.md`) · **Developers:** Volume Lab (`engine4-volume-lab`), Builder (`engine4-builder`), Session Clock (`engine4-session-clock`), Learner (`engine4-learner`, daily after the close).
Umbrella issue: **#365** (label `engine4`). Coordinate with Engine 3 on **#446**. Status of all work: `docs/engine28/STATE.md`.

## 0. New Engine 4 — who controls the market (DRAFT, owner Dec 11 2026, waiting for owner approval)
Owner, Dec 11 13:14 AZ: "Now we are talking … I agree 1,000%." Not built. Nothing changes live until the owner approves this text, then tests, PR, merge, switch.

**Why.** The 11-day zone-edge replay (Nov 26 – Dec 10, 104 fresh edge touches) found that ES bar volume at the edge did not tell a turn from a break (heavy: 23 turned / 27 broke; light in: 2 / 5; heavy rejection candle: 6 / 7; descriptive counts, small sample). When old Engine 4 confirmed a turn, the median was 20 min after the touch, and in 9 of 19 it came after the move was done. On Dec 11 the owner knew the short was coming from Engine 22 ((A) done, (B) down next) and the front end (weak breadth, stock volume, market health), not from ES bar volume.

**One job.** Say who controls the market — **BUYERS / SELLERS / MIXED** — from the whole market, **before** price reaches the zone edge, so a trade at the top or bottom of a zone does not wait for two volume bars.

**Inputs (all already on the dashboard):**
1. **Engine 22 Submicro** — the side it expects next, through the one shared reader (the same one Engine 3 uses). Count broken = no wave vote.
2. **Breadth 1h %** (Engine 25 `tactical1h.advancingBreadthPct`).
3. **Stock volume 1h %** (Engine 25 `tactical1h.advancingVolumeSharePct`).
4. **Market health** (Engine 25 `headline.score`) with the **ES meter** (`master.score`) as one vote.

**How Engine 22 is used (owner, Dec 11 13:45 AZ):** Engine 22 is the map, not a vote of its own. It tells where price is headed and when price may be getting heavy for a turn (a wave end / fib near the zone). Engine 3 and Engine 4 both read the same map through the one shared reader, so they can never disagree on the wave. Engine 3 uses it only as an alert at the midline; its GO comes from price. Engine 4 uses it to know which side to watch and when a turn is near; its BUYERS / SELLERS comes from the market votes below. Neither engine's answer comes from Engine 22 alone.

**Votes (numbers PROPOSED, to be tested before approval):** breadth, stock volume and health/meter each vote BUYERS at 55 or more, SELLERS at 45 or less, otherwise no vote.

**Verdict:**
- **SELLERS** = Engine 22 expects down **and** at least 2 of the 3 market votes say sellers. **BUYERS** is the mirror.
- Engine 22 count broken or missing = all 3 market votes must agree.
- Anything else = **MIXED**.
- Updates on every completed 10m bar and whenever the Engine 22 card changes. Completed data only, no lookahead.

**With Engine 3 and Engine 6 (owner to decide):** Engine 3 GO + Engine 4 on the same side = confirmed. Engine 4 on the other side = blocked. Engine 4 MIXED = owner decision.

**ES bar volume** stays on the card as a note only (not a vote) until a replay shows it helps.

**Next:** owner approves or changes this text → replay the rule on saved days → build behind a switch (OFF) with tests → Sentinel → owner merge → shadow → owner switch.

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
- **End:** a confirmation stays on until the other side confirms with two adjacent bars of its own, volume fades (2 bars < 0.7x), the visit ends, or 60 min pass since the last same-side qualifying bar (refreshable) (`confirmHold: TWO_TO_END`). One opposite bar = "being tested" (display only, never an Engine 6 input).
- Same principle as Engine 3's stable GO (P14). Replay Dec 3-8: median confirmation 25 min (was 15), one-bar flickers 9 (was 11 of 31 / 18 of 51), hit rate per confirmation unchanged (~51%). Combined Engine 3 + 4 + 6 trade replay to follow.
