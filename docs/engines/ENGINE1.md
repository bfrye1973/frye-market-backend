# Engine 1 — owner-style zones (find, grade, tune)

**Manager:** Claude Engine 1 Manager (own chat; owner decision Dec 4 2026). **Developers:** Surveyor (zone finder), Grader (zone health), Tuner (later). **Reviewer:** Sentinel. **Data partner:** Engine 18 (zone feed + zone history).
Project doc with the full evidence: `claude/ENGINE1_ZONE_METHOD_AND_TUNER_PLAN.md`.

## Purpose
Find and maintain negotiated zones the way the owner draws them. The automated system trades zone to zone, so a missing or misplaced zone = a wrong target. Engine 1 is **confirmation/research only**: it proposes, grades and (rule 13) maintains the owner zones file; it never trades.

The old Engine 1 / SMZ code (`services/core/logic/engine1/`, `services/core/logic/smz*.js`) is the owner's earlier attempt — a hint only, not ground truth (owner, Dec 1).

## Owner method (locked Dec 4 2026)

### Owner-locked rules (Dec 4 2026)
Owner, Dec 4 23:49 AZ: "lock these rules in now and change code so you don't forget". The numbers below live in code in `scripts/research/engine1Surveyor/engine1Rules.js` (one frozen object); `engine1Rules.test.js` fails if this section and the code disagree. Change a number only with the owner, in both places, in one PR.

1. **MIDLINE FIRST.** Engine 1's #1 job is dead-on midlines. Engines 3 and 4 decide trades off the midline while reading price action and volume inside the zone, so a wrong midline = a wrong trade signal.
2. **Midline error is Engine 1's main score.** Per zone visit: the distance (pts) between the owner midline and where the fight actually happened. **Primary measure (owner, Dec 5 00:18 AZ): whole-zone** — `fightPriceZone` = where defended closed 10m closes and heavy-volume (relVol ≥ 1.0) completed 5m turns land anywhere inside the zone (low–high), weighted by relative volume (bar volume ÷ its own timeframe's prior-20-session average; a 10m bar without volume uses the median baseline volume); a visit with no defense at the owner midline but a fight elsewhere in the zone counts as a miss with that error; a visit with no fight anywhere in the zone (price passes straight through) is **NO_FIGHT** and unscored. The Engine 3/4 band measures below stay as matched evidence. Band measure (Engine 3), measured on closed 10m candles (closes, not wicks): A **defense** = a closed 10m candle whose close is inside the midline band (midline ± 0.15 × full zone width) and holds: it closes within ± 0.5 pt of the midline or on the defender's side (above the midline when price came down into the zone, below when it came up), and the next closed 10m close holds it (no further than 0.5 pt beyond it in the approach direction). Two fight measures per visit, completed bars only: **`fightPrice10m`** (Engine 3 method) = the median of the visit's defended 10m closes; **`fightPriceVolW`** (Engine 4 method) = the volume-weighted price of completed 5m bars with relVol ≥ 1.0 that turn at or cross the midline (touch = within max(0.25, 0.1 × 5m ATR14) pts). All three errors are reported; the primary `midlineErrorPts` = the whole-zone error only (NO_FIGHT when there is none; the band measures never stand in for it). A "turn" is a 5m pivot (low/high over ± 1 bar); a "touch" is price within the touch tolerance; relVol and ATR use a baseline of the prior 20 sessions of the same timeframe (Engine 4 Lead may refine). Completed bars only (`closed === true`). The Engine 18 in-zone POC and the order-book wall price (once Plan B exists) are secondary evidence fields only (Engine 3 and Engine 4 Leads, Dec 4 23:53 AZ). Target: average error ≤ 3 pts (owner: 2–3).
3. **Nudge rule.** Only when the fight lands on the same side by ≥ 5 pts on ≥ 3 separate visits does the Tuner suggest an amber midline. The owner approves; engines never use it before approval; never during an open trade; closed candles only; the stable zone ID never changes. **A midline never changes during a visit:** an approved change applies only when price is outside the zone plus the approach buffer, max(0.15 × width, 2 pts) (`applyWhen: OUTSIDE_ZONE`). On an approved change, Engines 3 and 4 are notified (notice record).
4. **Midline confidence tag on every zone:** CONFIRMED (average error ≤ 3 over ≥ 3 visits, and each measure present within 3), UNCERTAIN (average error > 5, or a consistent one-side miss), NEW (< 3 visits). Shown as context to Engines 3/4.
5. **Owner corrections join the answer key** (approve/reject a nudge, move/add a zone). Every code change must keep or lower midline error on the answer key, or it doesn't merge.
6. **Zones are never retired** (owner, Dec 4 23:30 AZ): once formed they stay; only the owner removes one from his file. Departure zones are tracked on each return, never auto-dropped.
7. **Geometry:** width ≥ 35 (max 40 by default, MAJOR up to 50+); edge to edge ≥ 40; tighten → shift → merge last; MINOR zones are kept; tiers are labels.
8. **Round numbers are accounted for:** a 100 within 10 pts of an edge extends that edge if the rules still hold; midline candidates within 5 pts of a 100 get a bonus. **Every 100-level must sit inside a zone (owner, Dec 5 15:46 AZ)** — at least 8 pts from both edges (rule 12); a 100 left between zones is a mistake to fix (shift the nearest zone), not a WATCH line. A WATCH line is only a temporary flag for the owner when no zone can take the 100 within the rules (e.g. 7300 on Dec 5 → zone moved 7251–7289 → 7268–7308).
9. **Look left months–years;** strength = repeated defenses over time.
10. **Confirmation only;** owner zones file read-only except as rule 13 allows; no lookahead; Sentinel reviews; the owner merges.
11. **Midline from the LEFT, width from the RIGHT (owner, Dec 5 12:14 AZ — "lock in those rules").**
    - **Midline = look left:** the center of ALL the price action in the area across older visits — the price the candle bodies cross back and forth the most, counted over every visit from either side (not the volume peak, not a box top/bottom, not one sideways patch). Volume only confirms.
    - **Width = look right:** sized from where recent price turns around that midline, built **evenly** around it (35–40, MAJOR up to 50+).
    - **Midline always dead center** of the zone. Spikes and wicks past the edges never move the edges or the midline (Engine 3 reads them as price action).
    - **Same zone works from both sides:** a ceiling first and a floor after; fights from above and from below both count.
    - **Every new visit is checked** (midline fight + turns near the edges); changes are only suggested and the owner approves.
    - **Keeping it centered (replaces older volume-peak wording below):** tighten = both edges evenly; shift = the whole zone (edges and midline together) moves ≤ 10 pts; merge last; a 100 is added only by widening evenly within the width limits, else it is a WATCH line; an approved nudge moves the whole zone. If the volume peak or fight price sits > 5 pts off the midline, the zone is tagged UNCERTAIN (warning only, no move).
12. **100-levels sit inside the zone (owner, Dec 5 14:41 AZ — PROVISIONAL, "lock in for now until we test next few weeks"; re-check ~Dec 26 2026 with live trades).** Any zone (all tiers) with a 100-level inside it keeps the 100 at least 8 pts inside BOTH edges (e.g. 7600 → top ≥ 7608, bottom ≤ 7592), so a stop raid past the 100 lands inside the zone where Engines 3 and 4 can read it. Fix order: (1) widen both edges evenly, midline fixed, within the width limits; (2) else shift the whole zone ≤ 5 pts; (3) else flag for the owner. This is the owner's judgment call, not a proven edge: on ES 10m 2020–2026 (raw contract prices) turns overshoot 100-levels no more than 25/50/75-levels (typical overshoot ~8–10 pts at every level); the 15% zone buffer stays the main overshoot protection. Supersedes rule 8's edge-extension for a 100 already inside a zone.

13. **Engine 1 edits the owner zones file (owner, Dec 5 14:50–14:51 AZ: "if the bot needs to change the level it just edits this file"; "edits can be made during trading"; "edits can not be made when a trade is active").** Engine 1 (the Engine 1 Manager or its scheduled maintenance task; Surveyor and Grader still only propose) may change `services/core/data/es-smz-manual-zones.txt` directly, at any time of day, **except while any trade is active — then the whole file is frozen** until the trade closes. **Trade-active check:** read `GET /api/v1/trader-view?symbol=ES` (the dashboard's **Trade View panel**) right before the edit and again right before saving; `verdict.state === "IN_TRADE"` (the Trade View panel shows green "TRADE TAKEN") = frozen; if the endpoint can't be read, treat it as frozen. Before every edit: the engines' own parser (`buildEsManualStructuresFromTxt.js`) must read it cleanly and the locked rules (7, 11, 12) must pass, else no edit and the owner is told. After every edit: a one-line note to the owner (old → new, reason); the git history is the change log; the owner can revert with one word. **No edit to the zone price is in (owner, Dec 5 14:55 AZ, "for right now"):** a zone cannot be changed while price is inside it or its approach buffer, max(0.15 × width, 2 pts); other zones may still change. Rule 3 (a midline never changes during a visit) still applies. No other agent edits the file.
14. **Learner adds lessons automatically (owner, Dec 5 15:19 AZ: "automatic add it then we go over them daily or weekly").** Once a day after the close the Learner grades zone visits, trades at zones and Analyst calls, writes `docs/engine1/LEARNING_LOG.md`, and appends a new lesson to `docs/engine1/LESSONS.md` when the same miss repeats on 3 or more visits/days, tagged [AUTO, pending owner review]. The Analyst applies auto lessons at once; owner lessons and locked rules win any conflict (a conflicting finding is noted for the owner, never added). The owner reviews auto lessons daily or weekly and keeps, rewords or removes them. The Learner never edits the zones file, engine code or owner lessons; trade-management findings go to Coach.
15. **Never shift owner zones on a contract roll (owner, Dec 15 2026).** The zones file always equals the owner's TradingView numbers. On the ESZ6→ESH7 roll the file was shifted +63.75 (#831, Dec 13); on Dec 15, with both charts on ESH7, price respected the unshifted levels (high 7126 at the 7130 edge, fight ~7100 vs midline 7106, sell-off stopped at 7014.75 inside 6988–7034), the shift had pushed 7000/7100/7200 out of the zones (breaking rule 12), and the shifted zones caused a wrong trade. #892 restored the file. Round numbers and the prices traders watch do not roll. `ES_MANUAL_ZONE_ROLL_ADJUSTMENT` stays 0. A roll checklist (Engine 11 / 22) must never include shifting this file.
Locked numbers (machine-checked against `engine1Rules.js`):

| key | value | rule |
|---|---|---|
| midlineTargetErr | 3 | 2 |
| nudgeMinPts | 5 | 3 |
| nudgeMinVisits | 3 | 3, 4 |
| confirmedMaxErr | 3 | 4 |
| uncertainErr | 5 | 4 |
| neverRetire | true | 6 |
| minWidth | 35 | 7 |
| maxWidth | 40 | 7 |
| majorMaxWidth | 50 | 7 |
| minEdgeGap | 40 | 7 |
| roundExtendPts | 10 | 8 |
| roundBonusPts | 5 | 8 |
| errorTf | 10m | 2 |
| midlineBandPctOfWidth | 0.15 | 2 |
| holdTolPts | 0.5 | 2 |
| applyOnlyOutsideZone | true | 3 |
| approachBufferPctOfWidth | 0.15 | 3 |
| approachBufferMinPts | 2 | 3 |
| wholeZoneMeasure | true | 2 |
| baselineSessions | 20 | 2 |
| turnPivotBars | 1 | 2 |
| volWTf | 5m | 2 |
| minRelVol | 1 | 2 |
| touchMinPts | 0.25 | 2 |
| touchAtrMult | 0.1 | 2 |
| atrPeriod | 14 | 2 |
| midlineDeadCenter | true | 11 |
| midlineSource | bodyCrossAllVisits | 11 |
| widthSource | recentTurns | 11 |
| maxShiftPts | 10 | 11 |
| roundInsidePts | 8 | 12 |
| roundShiftMaxPts | 5 | 12 |
| roundRuleProvisional | true | 12 |
| zoneFileEditAllowed | true | 13 |
| zoneFileFrozenDuringActiveTrade | true | 13 |
| noEditZonePriceIsIn | true | 13 |
| autoLessonMinRepeats | 3 | 14 |
| shiftZonesOnRoll | false | 15 |

**Delivery (Engine 3 Lead, Dec 4 23:53 AZ):** the midline confidence tag and the midline-change notice will be delivered on Engine 26's zone object and Engine 18's zone record, keyed by the E1Z `stableId`. Engines 3 and 4 record and show them only; no gating on them without the owner's approval. Record per zone (Engine 4 Lead): `zoneId` (E1Z stableId), `midlineConfidence` (CONFIRMED / UNCERTAIN / NEW), `midlineErrorPts`, `suggestedMidline` { price, status: NONE | SUGGESTED | OWNER_APPROVED | OWNER_REJECTED }.

### Method detail
1. **Midline first (look left):** the negotiated price — the center of all the price action in the area, where candle bodies cross most across older visits (locked rule 11).
2. **Then width (look right):** sized from where recent price turns around the midline, built evenly; the volume profile only confirms the area is a real block (it no longer sets the edges — superseded Dec 5 by rule 11).
3. **Two zone types:**
   - **TIME** — price spent time there → volume-profile peak.
   - **REJECTION** — repeated big wicks rejecting one price within days, then a fast move away (e.g. 7002.75–7040).
4. **Spacing (midline to midline):** average ~81 pts. **40–60 only with heavy price action; 60–85 normal; > 85 only through sparse volume** (an **AIR POCKET** — price moves fast; good for zone-to-zone targets).
5. **Why:** small zones → high hit rate; ~81 pts × $5/MES pt ≈ the owner's ~$400 per contract target.
6. **Always look left (owner, Dec 4 11:29 AZ):** a real institutional level is a negotiated price that shows up again and again across months/years. Recurrence across time is a core score, not a bonus. Old data needs no volume (time at price + candle bodies crossing, OHLC only). Every input series carries its contract basis; contracts are never mixed unadjusted.
7. **The longer you go back, the more powerful the midline (owner, Dec 4 11:37 AZ):** strength grows with (a) how far back the first recurrence is (span, months → years) and (b) the number of separate sessions/episodes — a level seen in 2021, 2023 and now outranks one seen 5 times this month. Surveyor v1: score = log2(1 + span months) × log2(1 + episodes), span = first → last episode (repeated defenses, not age alone); fewer than 2 episodes = 0; reported with span and episode/session counts; unscored when the contract offset is unknown.
8. **Zone geometry (OWNER-LOCKED Dec 4 2026, 17:04 AZ):**
   - **Zone width (top line to bottom line): minimum 35 pts.** Preferred up to ~40 where the volume edges support it (owner may raise the minimum to 40 after testing; Grader compares 35 vs 40 on hit rate, stop-outs and +10/+30/+60 results once history is rebuilt).
   - **Edge to edge (top of one zone → bottom of the next): minimum 40 pts** — the open room the zone-to-zone trade earns in.
   - Together these put midlines ≥ ~75 pts apart (owner average ~81).
   - When a pair fails the 40-pt gap: (1) tighten both edges evenly, midline stays centered (never below 35 wide); (2) shift the whole zone apart, edges and midline together, ≤ 10 pts (item 9); (3) merge and keep the stronger zone only as the last step, when tightening and shifting cannot reach 40.
   - Wider zones are preferred over thinner ones because they give Engines 3 and 4 room to read price action at the midline and edges (owner, Dec 4).
9. **Zone decisions (owner, Dec 4 22:12–22:19 AZ):**
   - **Three windows:** candidates come from a recent window (~last 20 CME sessions), a medium window (~6 months) and all history — TIME nodes, REJECTION clusters and departure bases (tight 1–5 bar base, then a move away ≥ 3× the base height). Union them; within 10 pts = the same level. A zone exists if ANY window shows a real node that meets the owner rules. The midline comes from the look-left windows (medium + all history, recent only if nothing older); width comes from recent turns, built evenly (rule 11).
   - **Never delete a rule-passing zone because of the big picture** — the automated trading needs zone-to-zone targets every ~80 pts. MINOR zones are kept.
   - **Tiers are labels only:** MAJOR = node on the medium/all-history profile + look-left score ≥ a parameter; MINOR = recent-structure zone (often inside a big-profile air pocket, e.g. 7247–7280 and 7159–7206 inside the 7000–7325 daily air pocket). Big-profile air pockets are reported separately; air-pocket / missing-zone labels between zones use the recent window.
   - **Shift before merge:** when edge to edge < 40, tighten evenly, then slide the facing zones apart as whole zones (edges and midline move together, ≤ 10 pts, each zone ≥ 35 wide); merge (keep the stronger) only if that is impossible. Every shift is logged.
   - **Width:** minimum 35 (locked); maximum 40 by default; a MAJOR zone may go to 50 or more when its volume edges need it. Both are parameters; any zone > 40 is logged with the reason.
   - **Round numbers:** if extending a zone to a 100 would break the 40-pt gap, the 100 is a WATCH line (e.g. 7300 on Dec 4).
   - **Answer key:** the owner's current chart zones are the golden test (`scoreAgainstOwner`: midline within 10 + overlap). Every Surveyor change must keep or improve this score on real data (real-data run outside the repo).
10. **Round numbers (owner, Dec 4):** every 100-level (7,000, 7,100 … 7,400 …) must be accounted for — inside/touching a zone or flagged as a round-number level; a 100-level within ~10 pts of a zone edge is included by widening the zone evenly (midline stays centered) when the width limits allow, else it is a WATCH line; midline candidates near a 100 get a bonus. Evidence: on 2 yrs of ES 1h (raw prices) day-size swing turns land within ±2.5 pts of a 100 8.0% vs 5% random (n=336); small 1h turns show no effect. Case: Dec 4 high 7,396–7,398 stalled under 7,400 while the owner zone started at 7,411.
11. **Scope now:** owner zones within **±150 pts of current price**, analyzed every closed 10m bar. When price nears the window edge (~1 spacing away) or passes the last zone, Surveyor proposes zones for the next 150 pts.

## Evidence (Dec 4, ES 1h bars, approximate)
- Volume peak vs owner midline: 7,345 vs 7,344.75; 7,181 vs 7,182.50; 7,414 vs 7,427 (−13). Hours in zone vs volume per point: r = 0.94.
- Missing zone found at ~7,231–7,256 (peak 7,245); owner confirmed his 7253.25–7279 zone should move to ~7,246 (owner adds it to the file himself).
- Best midline signal so far: the price most crossed by candle bodies ("fought over"); swing highs/lows sit at the edges.

## Team
| Name | Agent file | Job | Never |
|---|---|---|---|
| Engine 1 Manager | (own chat) | Owns the method + plan; assignments; registry; agrees design with the owner | Merges, deploys, edits owner zones |
| Surveyor | `.claude/agents/engine1-surveyor.md` | Proposes zones in SHADOW (TIME + REJECTION + spacing rules). Takes over the proposer/scoring logic of `engine2ZoneFinderLive` / `engine2-zone-finder` (#484, #487). Engine 18 keeps the worker plumbing and the amber toggle. | Writes owner zones; LIVE chart without owner OK |
| Grader | `.claude/agents/engine1-grader.md` | Health card per in-window owner zone every closed 10m bar; scores Surveyor proposals vs owner zones | Changes behavior |
| Analyst | `.claude/agents/engine1-analyst.md` | Zone keeper: analyzes every owner zone within ±150 of price on a schedule (candle charts from the live backend + `docs/engine1/LESSONS.md`), KEEP / ADJUST / NEW ZONE NEEDED, edits the zones file under rule 13, reports to the owner | Edits during an active trade or the zone price is in; deletes zones; commits charts/bars |
| Learner | `.claude/agents/engine1-learner.md` | Daily after the close: grades zone visits, trades at zones and Analyst calls; writes LEARNING_LOG.md; auto-adds lessons when a miss repeats 3+ times (rule 14) | Edits the zones file, engine code or owner lessons; learns trade rules (Coach's job) |
| Tuner | later | Display-only midline/edge nudges while price is inside a zone | See Tuner rules |
| Sentinel | `.claude/agents/engine28-reviewer.md` | Reviews the exact head SHA of every PR | Fixes or merges |

## Tuner rules (agreed Dec 4 with the owner and Engine 28)
Display-only amber line; small moves only (bigger = new zone the owner draws); every change logged (time + reason) and scored; engines use owner lines only — tuned lines only after owner approval; **an open trade's zone is locked at entry**; closed 5m/10m candles only; **stable zone ID never changes**; midline is the priority.

## Stable zone IDs — registry
`services/core/data/engine1-zone-registry.json` (owner approved the location, Dec 4). Format and matching rules: `docs/engine1/ZONE_REGISTRY.md`. Engine 1 owns it; the owner zones file stays read-only and unchanged. Engine 18 stamps every zone record with both `stableId` and the price-based id (`NEG_<low>_<high>`).

## Engine 18 feed (Engine 18 builds; Engine 1 reads) — agreed Dec 4
a) Daily zone-history file `/var/data/replay/engine18/zones/YYYY-MM-DD.jsonl` + `GET /api/v1/engine18/zone-history?zoneId=&from=&to=` (in-zone 1-pt profile + POC + edge drop-off; closed 5m/10m candle turns; absorption; sweeps/reclaims; ZONE_EXIT; full closed-5m bars per visit with aggressor split). b) Rolling 5-day in-zone profile. c) `stableId` stamping. d) Resting size after Engine 18D audit + owner OK (`restingSize: null`, labelled, until then).
Owner approved one bounded read-only Rithmic history test to find how far back ES bars with real volume go (backend 1h bars start Sep 7 2026).

## Status (Dec 4)
- Grader v0 (manual, 1h/30m bars): 7411–7443 held 10/11 visits, volume peak 7,414 (−13 vs midline); 7325.25–7364.25 held 14/16, peak 7,345 (+0.2); proposed 7233–7258 held 7/11, in-zone volume only 1.1× surroundings.
- Waiting: Engine 18 (a); owner adds the ~7,246 zone; owner answers on the 7,427 midline and the 7490–7525 "main buy fill" zones.

## Chart indicator — Engine 1 zones (SHADOW; owner request Dec 5 09:44 AZ)
"Make an indicator in the chart section. I can turn these on and off so I can test them."
- **Backend** (`services/core/logic/engine1Zones/`, `routes/engine1Zones.js`), off unless `ENGINE1_ZONES_ENABLED=true`:
  - Low-priority child job (512 MB heap cap). Bars: Engine 11 history v2 1h pages on the persistent disk (hash-checked) + this server's own `/api/v1/futures/ohlc` 1h bars after the pages. Roll offsets from the Engine 11 Massive receipts already on the disk (same method as the Engine 11 export: new close − old close on the last 5m bar both contracts traded before the switch). No new access path, no new cost.
  - `current.json` every hour (:03 UTC) on closed 1h bars, on the LIVE chart's contract prices, matched against the registry (read-only).
  - `replay/YYYY-MM.json` for 2021-01 → 2026-11 (PR #609 method: survey at the first bar of the month's first CME session, 1h bars closed before it, in that month's traded contract prices, zones overlapping price ± 150; `offsetToCurrent` given). Built once; rebuilt only when the Surveyor code or the dataset changes. Checked on the real export (outside the repo): all 71 months identical to the #609 replay log, ~46 s total.
  - Output = derived levels only (zones, WATCH lines, air pockets). No bars. Files under `/var/data/replay/engine1/zones` (`ENGINE1_ZONES_ROOT`).
  - `GET /api/v1/engine1/zones`, `GET /api/v1/engine1/zones/replay/months`, `GET /api/v1/engine1/zones/replay?month=YYYY-MM`.
- **Frontend** (Indicators panel, "Engine 1 — Zone Finder (shadow)", all default OFF): E1 zones (current), E1 replay month + month picker, E1 round-number WATCH lines, E1 air pockets. Orange dashed bands (mid solid), grey WATCH lines, faint grey air-pocket shading.
- Display only. Engines never read these levels. Owner zones and the registry are unchanged.

## Guardrails
PAPER only; confirmation only, no buy/sell wording. Owner zones read-only. No lookahead. No secrets or licensed data in the repo (synthetic test fixtures only). One branch, one PR per assignment; Sentinel reviews; owner says "merge ###". No new paid data or infrastructure without owner OK.
