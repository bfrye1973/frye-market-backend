# Engine 3 Zone Reader: Pattern Library

Maintained by **Reader** (Engine 3 Zone Reader, `.claude/agents/engine3-zone-reader.md`) for the Claude Engine 3 Lead. Umbrella issue: #446.

## How this library works
- **Purpose:** learn how price behaves at the owner's negotiated zones, one zone visit at a time.
- **The owner is the authority on his zones and his reads.** When Reader's data disagrees with the owner, Reader asks him (#446) and records his answer here. Reader never overrides him.
- **Cases** record one zone visit: context (Engine 22 wave first), zone memory, zone state, arrival, reaction, outcome, what Engine 3 said vs. what it should have said.
- **Patterns** are named, repeatable behaviors. Each has a plain-language description, recognition rules on **completed bars only**, every example (case links), outcomes, and a running count.
- **Counts are descriptive, not probabilities**, until validated out of sample. Statements tagged **(owner rule)** come from the owner; they are not validated evidence.
- **Bar times:** bars are labelled by their **open** time (AZ). A bar labelled 07:50 on 10m completes at 08:00; on 5m at 07:55. A read at time T may use only bars completed by T.
- **No lookahead:** recognition uses only bars completed by the time of the read, and only what the engines (e.g. Engine 22) said live at that time. Outcomes are scored afterwards and kept in their own section.
- **Entry and R convention (owner rule, Dec 2):** entry at the **open of the 2nd candle in the trade direction** ("the 2nd candle down" for a short), counting from the bar that made the high (low for a long). If that bar is itself a candle in the trade direction, it counts as the 1st. R = distance from that entry to the stop.
  - **Live definition (decide on completed bars only):** enter at the open of the bar after the 1st candle in the trade direction completes. That bar's colour is unknown at its open, so it is not required to be a 2nd down candle. For P1 the siren must also have completed; if not, enter at the first open after the siren (**siren gate: Reader definition, owner to confirm**). What happens if that entry bar fails (re-arm at the next open, or stand down) is owner-open.
  - Case 001 examples (as recorded): Short 1, B-high bar 06:30 green, 1st down 06:40, 2nd down **07:00** (owner Q6). Short 2, high bar 07:50 red (= 1st), 2nd down **08:00** (owner Q7).
- **Stop basis for every R in this library:** the stop is the owner's Case 001 answer (Q4): 2 pts beyond the defended extreme (7,440.25 for Case 001). That is a case answer; as a general rule it is owner-open. It is **not** the locked Strategy 1 stop (OWNER_DECISIONS 2026-11-28: 0.25% beyond the entry zone edge, 7,464.00 for NEG 7,420.25–7,445.25). Where it matters, both are shown. Zone Lab should not mix the two bases.
- **Counting rule at a level (owner to confirm; also an open owner question in #514):** a completed close exactly AT the level counts as a hold for the defenders (the same as v7 since #514). So a bar that wicks above the midline and closes at it is a rejected wick for the sellers. This is why the 06:30 bar in Case 001 (close 7,432.75 = the midline) counts and the siren comes at 07:00; under a strict "close back below" rule there would be 2 rejections at 07:00 and the siren would come at 07:10.
- **Sanitized only:** times (AZ), zone, a few rounded prices, outcomes. Never bar dumps (no per-bar OHLC), Replay snapshots or other licensed data.
- **Verification status** on every case: `OWNER READ` (from the owner, not yet checked against data), `DATA VERIFIED` (times and prices confirmed from Replay / Daily Trade Review after the close), or `OWNER CORRECTED`.
- Spec rule numbers refer to `docs/engines/ENGINE3_REBUILD_SPEC.md` (rule table, §4). Rules used here:
  - **13:** Engine 22 Submicro: chop stays NEUTRAL; longs into a B top / shorts into a B bottom downgraded; a wave end at a zone raises the grade; never blocks or calls alone.
  - **15:** no SHORT in the top half / LONG in the bottom half until a completed 10m close across the midline after time in the zone.
  - **19:** fast approach + violent midline rejection = reversal (the one allowed fast flip).
  - **23:** zone memory: calls reset on leaving, history does not; a second test of a level that already rejected price is stronger.
  - **24:** sirens: a setup watch before any call, not a call.
  - **25:** entry timing, 2nd candle (owner rule).
- Once there are about 5 cases they move to `docs/engine3/zone-reader/cases/NNN.md`.

## Index
| Pattern | Name | Direction seen | Count | Cases |
|---|---|---|---|---|
| P1 | Defended midline + wave end = A++ (sirens) | SHORT | 1 | 001 |
| P2 | Second-chance retest of a defended level | SHORT | 1 | 001 |
| P3 | Midline pullback that holds (owner A++, §2A) | LONG | 3 (one visit) | Study Nov 30 |
| (candidate) | Midday balance under a defended midline resolves toward the defenders | SHORT (resolved down) | 1 | 002 |
| (candidate) | Contested midline (both sides rejecting) = chop, no siren | — | 3 visits (Nov 25, Nov 27, partly Nov 24) | Study |
| (candidate) | Break-retest of the top edge from above holds (with trend) | LONG | 3 retests, 1 day | Study Dec 1 |
| (candidate) | Deep overshoot beyond the edge + fast reclaim (V) | LONG | 1 | Study Nov 25 07:40 |

**Saved-days study (Nov 24 – Dec 1, plus Dec 2):** `cases/STUDY_2026-11-24_to_2026-12-01.md` covers the visit reads, the siren tally, the fib + zone confluence count and the paper-fill finding.

Candidates are watched, not yet patterns: they get recognition rules once a second example with a clear outcome shows up.

| Case | Date | Zone | Status |
|---|---|---|---|
| 001 | 2026-12-02 | NEG 7,420.25–7,445.25 | DATA VERIFIED (Dec 2 after close); owner answers Q1–Q7; one open owner question (10) |
| 002 | 2026-12-02 | NEG 7,420.25–7,445.25 | DATA VERIFIED (Dec 2 after close); Q8 answered, Q9 open |
| 003 (watch) | next session | NEG 7,325.25–7,378.50 | WATCH: possible wave C end into the lower zone |

---

## Patterns

### P1: Defended midline + wave end = A++ (sirens)
**Plain language:** one side keeps rejecting the zone midline (three or more wicks into it that fail), and at the same time the Engine 22 count says a corrective wave is ending at this zone. The defenders are showing their hand; the wave count says the counter-move is done. That is an A++ in the defenders' direction (owner rule, Case 001 example).

**Recognize it (completed 5m/10m bars, that session):**
1. Engine 22 Submicro, **live at the time of the read**: a corrective wave (e.g. wave B of an ABC) is ending at or inside the zone. **Under review:** in Case 001 this was NOT true live (see Case 001, Engine 22 at the time); owner question 10.
2. Zone memory: **3+ wick rejections at the midline by the same side** (wick to or through the midline, body closes back on the defenders' side).
3. Zone state: the **wave end (the corrective-wave extreme, e.g. the B high)** has not been broken: no full-body completed 5m close beyond it. (For Case 001: no close above 7,438; the upper zone edge 7,445.25 is further out.)
4. Price holds on the defenders' side of the midline.

**Recognition details seen on the owner's charts (Reader observation, Case 001 only, not an owner rule):**
- The midline wicks came on **light volume**; bodies stalled around the midline instead of closing above it.
- An Engine 18 defended level sat just under the midline (SELL 7,428.25, defended 3x). The defense ended with a completed 10m body closing back below that level (the 07:00 bar, completes 07:10).
- The flush that followed came on the **heaviest volume of the morning**, in the defenders' direction.

**Then:** A++ in the defenders' direction once price holds on the defenders' side of the midline. Stop: 2 pts beyond the defended extreme (owner, Case 001 Q4; as a general rule owner-open; see "Stop basis"). Entry per the library convention (2nd candle in the trade direction).

**Siren:** raise it **before** the call, as soon as 1 + 2 are true (watch at 2 rejections, siren at 3).

**What Engine 3 should say:** WATCH (2 rejections + wave ending) → SIREN (3+ rejections) → A++ in the defenders' direction on the hold.

**Related spec rules:** 13, 15, 19, 23, 24.

**Examples:**
| Case | Date | B high / entry (AZ) | Zone / midline | Defenders | Entry | Stop | R | MFE / MAE (60 min) | +10 / +30 / +60 min |
|---|---|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | 06:30 bar / 07:00 bar open | 7,420.25–7,445.25 / 7,432.75 | Sellers (4 rejected 10m midline wicks, 06:30–07:00 bars) | 7,432.25 | 7,440.25 | 8.0 | +39.25 (4.9R) / −6.0 (0.75R) | +8.0 / +27.5 / +7.75 |

**Zone-memory-only siren tally (study, mechanical, 10m, live zones):**
- 7 scorable sirens: 2 won, 5 stopped (case stop, 60 min).
- **Both wins are in-sample:** the rejection rule was tuned on Case 001, and both wins are from that same day.
- **Out of sample (Nov 24–27) the mechanical siren is 0 of 5** on the case stop. On the locked Strategy 1 stop it is 0 of 5 at 60 minutes and 1 of 5 over the whole session (#7, a contested siren that ran 2.34R about 7 hours after entry). A win means MFE ≥ 1R before any stop touch, within the window.
- Contested midline: 0 of 3 on the case stop.
- Engine 22 never had a live wave-end call at any of them.

**Proposed refinement (for the Lead and the owner; not adopted):** no siren when the other side also rejected the midline during the build-up. (A second proposal, "no siren after an opposite-edge sweep", is withdrawn: after using the live zones, no siren had one.) Rule 1 (Engine 22) is still open: owner question 10.

**Count:** 1 (SHORT 1, LONG 0). Stop never touched that day. Engine 3 matched: **late** (owner Q3): live SHORT from 07:16, about 11 pts below the entry, never approved. **Engine 22 condition (rule 1) not met live** in this example: at 07:00 Engine 22 had the W4 ABC scenario marked broken (see Case 001). The owner's read rested on price, zone memory and his own count.

### P2: Second-chance retest of a defended level
**Plain language:** after a P1 move, price runs back fast to the same level (the wave-B high or the defended midline), pokes into it, and gets thrown out again. A fast run back into a level that already rejected price is not strength; it is the retest (owner rule, Case 001 example). The second rejection by the same sellers at the same level is more confirmation than the first, not less (owner rule, Case 001 example; n=1, not validated).

**Recognize it (completed bars):**
1. A P1 move has already happened from this level this session.
2. Price returns **fast** (large same-direction bar(s)) to the same level: the wave end or the defended midline.
3. A completed bar **wicks into the level and closes back on the defenders' side** (for a short: body closes back below the midline).
4. The wave end is not broken (no full-body completed 5m close beyond it; for Case 001, no close above the B high 7,438).

**Recognition details seen on the owner's charts (Reader observation, Case 001 only, not an owner rule):**
- The return was **one bar**: the largest-range bar of the visit (about 35.5 pts from its low 7,393 to its close ~7,428.5), right after the heavy-volume flush. Its close (~7,428) stopped at the Engine 18 SELL level, under the midline.
- The rejection bar wicked ~10 pts above its body to the old high. Its **whole body sat below the midline and below the Engine 18 SELL level**.
- The next bars were red, each with a lower high. Wave C's low (~7,396) held near the Engine 18 BUY 7,400 (defended 5x).

**Then:** a second entry in the same direction as P1, stop just beyond the level. Higher confidence than the first touch (owner rule, Case 001 example).

**What Engine 3 should say:** WATCH while price runs back toward the defended level and while the rejection bar is still forming → second SHORT (mirror: LONG) when the rejection bar **completes**. Never read the fast return as a with-move "midline wick" signal in the other direction.

**Related spec rules:** 19 (fast approach + violent midline rejection = reversal), plus 13, 15, 23, 24.

**Examples:**
| Case | Date | Return / rejection bar (AZ) | Level | Entry | Stop | R | MFE / MAE (60 min) | +10 / +30 / +60 min |
|---|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | 07:40 (~7,397 → ~7,428.5) / 07:50 (wick to 7,438.25, completes 08:00) | B high 7,438.25 + midline 7,432.75 | 08:00 bar open 7,424.5 (owner Q7) | 7,440.25 | 15.75 | +28.5 (1.8R) / −5.75 (0.37R) | +4.75 / +26.75 / +11.5 |

**Count:** 1 (SHORT 1, LONG 0). Stop never touched that day. Engine 3 matched: 0 of 1 (LONG 07:52–07:55, NEUTRAL 07:57–08:10, SHORT from 08:13, about 11 pts below the entry). The 07:50 rejection bar made an exact double top with the 06:30 B high (both 7,438.25).

### P3: Midline pullback that holds (owner A++, §2A)
**Plain language:** in a with-move visit, price pulls back to the midline area and holds there (wick near or through it, close back on the move's side). The owner's A++ (`docs/engines/ENGINE3.md` §4: "A++ = pullback to the midline that holds"). Unlike P1, it is one clean hold, not a pile-up of rejections.

**Recognize it (completed bars):** price entered the zone from the move side. A pullback bar's low (high for shorts) comes within ~5 pts of the midline, or wicks through it, and closes back on the move side. The next bars do not close beyond the midline. (The ~5-pt tolerance comes from the Nov 30 owner read, 7,319.75 vs the midline 7,315.125; n=1, owner to confirm.)

**Then (owner rule):** entry in the move direction on the 2nd candle per the library convention; stop 2 pts beyond the pullback extreme (Reader's scoring convention).

**What Engine 3 should say:** WATCH while price pulls back → A++ in the move direction when the hold completes. Never the opposite direction at the pullback.

**Examples (all Nov 30, NEG 7,295.75–7,334.50, midline 7,315.125; Engine 22 live: Submicro W2 down developing):**
| Pullback | Low | Entry | R | MFE / MAE (60 min) | +10 / +30 / +60 | Engine 3 live |
|---|---|---|---|---|---|---|
| 05:00 (owner A++) | 7,319.75 | 05:20 open 7,334.75 | 17.0 | +14.5 (0.85R) / 1.0 (0.06R) | +9.25 / +6 / +3 | SHORT 05:01 (approved; Engine 8 blocked), LONG only at 05:28 after price left |
| 06:30 (2nd test) | 7,320.25 | 07:00 open 7,330.75 | 12.5 | +31.25 (2.5R) / 4.75 (0.38R) | +0.75 / +15.5 / +4.25 | **SHORT 06:37** |
| 08:30 (3rd test, wick through) | 7,314.5 | 08:40 open 7,338.75 | 26.25 | +23 (0.88R) / 11.75 (0.45R) | +6.5 / +1.75 / −4.25; day high +45 (1.7R) | **SHORT 08:16**, LONG 08:43 |

**Under the live entry definition** (open after the 1st green candle completes):
- 05:00 and 08:30 give the same entries.
- 06:30 gives the **06:50 open 7,333.5** instead of 07:00: R 15.25, MFE +28.5 (1.87R), MAE 7.5 (0.49R) in 60 min; +10 / +30 / +60 = −2.75 / +1 / +17.5.

**On the locked Strategy 1 stop** (7,277.50, 0.25% below the bottom edge 7,295.75):

| Entry | R | MFE | MAE |
|---|---|---|---|
| 05:20 | 57.25 | 0.25R | 0.02R |
| 07:00 | 53.25 | 0.59R | 0.09R |
| 06:50 (live) | 56 | 0.51R | 0.13R |
| 08:40 | 61.25 | 0.38R (0.73R to the day high) | 0.19R |

None was stopped on either basis.

**Count:** 3 (LONG 3), one visit-day. None stopped. Engine 3 matched: 0 of 3 (opposite or late each time). The 2nd and 3rd tests are also P2-like retests of a defended level (LONG mirror). Not counted as P2, because P2 requires a P1 move first.

---

## Cases

### Case 001: 2026-12-02, NEG 7,420.25–7,445.25 (midline 7,432.75)
**Status:** DATA VERIFIED (Daily Trade Review + Replay, Dec 2 after the close, one request at a time). Owner answers Q1–Q7 recorded. Open: owner question 10.
**Source:** owner's read through the Engine 3 Lead, Dec 2 10:16 AZ; #446; owner charts (viewed only, not stored); Sentinel review of PR #509 folded in.
**Patterns:** P1, P2.

**Context (Engine 22 first):**
- Owner count: Submicro wave (4) correcting as an ABC. A low **7,380.50** at 00:10 AZ (owner Q1; Engine 22 anchor). B high **7,438.25 on the 06:30 10m bar** (owner Q5; the owner said 7,438/7,439). C down from there. The 07:50 spike is the P2 retest of the B high, not the B end.
- Engine 18: SELL 7,428.25 "defended 3x", just below the midline. The midline 7,432.75 is the big undefended liquidity level above it.

**Engine 22 at the time (data, 07:01 snapshot):** live Engine 22 did **not** call wave B ending. The 06:30 bar closed 7,432.75, above the W3 high 7,428.25 (observed 06:40). That tripped the A15 rule "10m close above 7,428.25 → scenario 1 (W4 ABC) broken". So at 07:01:
- the owner count showed INVALIDATED;
- the decider read SCENARIO_1_BROKEN_OWNER_TO_DECIDE;
- a W3_EXTENDING alternate was proposed, pending the owner;
- the live B high was a stale pivot at 7,423.75.

The owner chose the expanded flat (B 7,438.25 allowed above the W3 high, up to 1.618×A = 7,457.75) at 10:25 AZ (A16, #510). That rule now prevents a repeat. **Consequence for Case 001:** a live reader following P1 rule 1 would not have had the Engine 22 condition at 07:00. The owner's read came from price, zone memory and his own count (owner question 10).

**Zone memory before 07:10 (data, prose only):** the 06:30, 06:40, 06:50 and 07:00 10m bars all wicked into the midline (highs about 7,438, 7,436, 7,434 and 7,434.5) and were rejected. The 06:30 B-high bar closed right at the midline. The first three closed above SELL 7,428.25; the 07:00 bar closed back under it. These bars traded on light volume, roughly a tenth of the 07:30 flush bar.

**Zone state:** intact all morning (no 10m close above 7,438.25; the highest close was 7,432.75).

**Step by step (bar labels = open time; Engine 3 from the Daily Trade Review, 3-minute cycles):**
| Time (AZ) | Price (completed bars) | Should have said | Engine 3 live | Engine 22 live |
|---|---|---|---|---|
| 06:22–06:40 | rally into the zone; 06:30 bar makes 7,438.25 | WATCH (midline wicks building) | **LONG** 06:22–06:25 and 06:37–06:40 (at ~7,434–7,436, into the B high); Engine 4 waiting | W3 high broken 06:40 → scenario 1 broken, W3 extending proposed |
| 06:42–07:00 | 06:40 / 06:50 wicks rejected | SIREN (3 rejections) | NEUTRAL (06:42–07:13) | same |
| 07:00 | 07:00 bar opens 7,432.25 (2nd candle down) | **SHORT A++** (P1), stop 7,440.25 | NEUTRAL | same |
| 07:16–07:49 | 07:10–07:30 bars fall to ~7,395 | hold | **SHORT** from 07:16 (~7,421), Engine 4 waiting: late | same |
| 07:50 | 07:40 bar completes: ~7,397 → ~7,428.5 | WATCH (P2 forming) | SHORT through 07:49 | same |
| 07:52–07:55 | 07:50 bar forming, wick to 7,438.25 | WATCH, not LONG | **LONG** (7,430–7,432) | same |
| 08:00 | 07:50 bar completes at ~7,424.5, under the midline | **second SHORT** (P2), entry 08:00 open 7,424.5 | NEUTRAL (07:57–08:10) | same |
| 08:13–08:23 | 08:10 bar falls to ~7,401 | hold | SHORT | same |
| 08:26 | ~7,405, **outside the zone** | no new entry (no chase) | SHORT; Engine 4 confirmed one cycle; Engine 6 approved (out of zone); paper SHORT filled | same |

Engine 3 flipped LONG↔SHORT **6 times** between 05:40 and 08:13 (9 for the whole session).

**Outcomes (scored afterwards, 10m bars, stop 7,440.25):**
| Short | Entry | R | MFE (pts, R) | MAE (pts, R) | +10 / +30 / +60 min (pts) | Stop hit? |
|---|---|---|---|---|---|---|
| 1 (P1) | 07:00 open 7,432.25 | 8.0 | +39.25 (4.9R), low 7,393 in the 07:40 bar | −6.0 (0.75R), the 07:50 retest to 7,438.25 | +8.0 / +27.5 / +7.75 | No (2 pts short of it) |
| 2 (P2) | 08:00 open 7,424.5 | 15.75 | +28.5 (1.8R), low 7,396 in the 08:20 bar | −5.75 (0.37R) | +4.75 / +26.75 / +11.5 | No (session high after entry 7,437.25) |

**Same shorts under the locked Strategy 1 stop (7,464.00):**
| Short | R | MFE | MAE |
|---|---|---|---|
| 1 | 31.75 | 1.24R | 0.19R |
| 2 | 39.5 | 0.72R | 0.15R |

**Live entry definition applied (open of the bar after the 1st down candle completes):**
- **Short 1:** the 1st down candle after the B high was the 06:40 bar (completes 06:50), so the live entry is the 06:50 open, 7,428.75. But at 06:50 only 2 rejected wicks had completed (06:30, 06:40), so the P1 siren was not on yet. With the siren gate, the live entry is the 07:00 open, 7,432.25: the same as recorded.
  - Without the siren gate (06:50 entry): R 11.5 (case stop) or 35.25 (locked stop). MFE 35.75 = 3.1R or 1.01R. MAE within 60 min 5.75 = 0.5R or 0.16R; the 07:50 retest to 7,438.25 (outside the 60-min window) would make it 9.5 to the session high. Not stopped.
- **Short 2:** the 07:50 high bar is red, so it is the 1st down candle (completes 08:00). The live entry is the 08:00 open, 7,424.5: the same as recorded.

The "P1 target hit?" column is not scored: no target is defined for these setups yet.

**The live paper trade (data finding for the Engine 3 Lead and Engine 28):**
- The only approval of the day was at **08:26**, at a cycle price of 7,404.75, with Engine 26 status **OUT_OF_ZONE**. Engine 4 confirmed on one cycle; Engine 6 decision FAST_INTRADAY_PAPER_ALLOW.
- The journal shows a paper SHORT entry at **7,432.75**, stop 7,464, carried open.
- The 08:20 10m bar traded only ~7,396–7,415.5, so **7,432.75 was not a market price at 08:26**. It equals the zone midline. The fill price looks like a plan or limit level recorded as the fill.
- Any P&L computed from 7,432.75 (e.g. "+27.75" at 7,405) is not a real result. At the approval price the trade is about flat at 7,405.
- It is also a no-chase case: approved outside the zone, about 20 pts after the P2 entry.

**Lesson (owner):** "We missed the first trade short; we'd better not miss the 2nd chance." The first short (07:00) was the main trade and Engine 3 was late; the pullback gave a second chance with more confirmation, an A++ setup (owner Q3).
- The second touch of a level that already rejected price is a stronger signal than the first (owner rule, Case 001 example).
- A fast run back into a defended level is not strength; it is the setup for the retest short (owner rule, Case 001 example).

**Sirens that should have gone off:** P1 siren when the 06:50 bar completed (07:00) with 3 rejected midline wicks; P2 watch at 07:50 (07:40 bar complete) and at 07:52 while the rejection bar formed. Note: Engine 3 was LONG into the B high at 06:37–06:40, before any of this.

**Owner answers (Dec 2, via the Engine 3 Lead):**
1. (10:28) Wave A low = the Engine 22 anchor 7,380.50.
2. (10:28) The 07:50 10m bar (wick to 7,438, close below the midline) is the second-short trigger: owner's midline wick rule, SHORT mirror.
3. (10:28) Trade 1 = late, not missed. The pullback gave a second chance with more confirmation: an A++ setup.
4. (10:28) Entry = the 2nd candle down; score R from its open; stop 7,440.25.
5. (10:51) Wave B ended on the 06:30 10m bar at 7,438, not at the 07:50 spike.
6. (10:51) Short 1 entry = the 07:00 10m bar open.
7. (10:58) Short 2 entry = the 08:00 10m bar open (~7,424.5).

**Open owner question:**
10. At 07:00 live Engine 22 had your W4 ABC marked broken (the 06:30 close was above the W3 high 7,428.25) and was proposing "W3 extending". Should P1 still fire on zone memory alone (3+ rejected midline wicks at a defended level) when Engine 22's count is broken or waiting on you? Or should P1 require Engine 22 to agree? (The A16 expanded-flat rule now keeps a B above the W3 high valid up to 1.618×A, so the same case today would not break the count.)

**Owner charts (viewed only, not stored):** 1h wave labels; TradingView 10m (A ~7,378 line, B marker on the 07:50 spike, C projection); dashboard 10m views at 10:12 and 10:51. Every step the owner named matched the data. The data corrected Reader's earlier chart estimates: the Short 1 MFE is 39.25, not ~37 (the 07:40 bar low 7,393).

**Not checked:** 5m bars (not in the snapshot; 10m used throughout); Engine 3 shadow calls (not in the Daily Trade Review).

---

### Case 002: 2026-12-02, NEG 7,420.25–7,445.25 (midline 7,432.75), midday balance → break down
**Status:** DATA VERIFIED (Daily Trade Review + Replay 14:58 snapshot, after the close). Owner Q8 answered; Q9 open.
**Source:** owner charts through 12:49 AZ and through ~15:00 AZ (viewed only, not stored) via the Engine 3 Lead; #446.
**Patterns:** candidate "midday balance under a defended midline resolves toward the defenders" (count 1). Related memory: Case 001 (same sellers, same midline, that morning).

**Context:**
- Engine 22 at 14:58: Submicro W4 expanded flat, C down from B 7,438.25. The owner chose this at 10:25 AZ.
- Wave C's first leg held near the Engine 18 BUY 7,400 (low 7,393 at 07:40).

**Zone memory at entry (Case 001, same session):** 4 rejected midline wicks (06:30–07:00); the B high 7,438.25 retested and rejected at 07:50; sellers defending the midline.

**Arrival:** from below, slow. The 10:20 bar closed back inside (~7,422) and the 10:30 bar reached ~7,431, after a slow climb from the ~7,400–7,410 area.

**Reaction (10m data, rounded):**
- **Sellers capped the midline.**
  - Highs 7,433–7,437 from 10:40 to 11:20.
  - One body closed ~0.75 above the midline (11:10), and the next bar closed back under it.
  - Later highs 7,431–7,434 through 13:20, then lower, to about 7,428–7,430 just before the break.
- **Buyers defended the bottom edge 7,420.25 three times:**
  - 11:30–12:00: lows ~7,419.25. The 11:50 bar closed 0.5 below the edge, but its body was not fully below (a sweep), and the 12:00 bar closed back at ~7,428.
  - 12:30–12:50: lows ~7,423.5.
  - 13:30–13:40: lows ~7,424.
- **The defense weakened, by bounce size but not by depth (Engine 3D "defense progressively weakens" curve):**

| Defense | Edge-area low | Bounce after it |
|---|---|---|
| 1 (11:30–12:00) | ~7,419.25 | ~12 pts |
| 2 (12:30–12:50) | ~7,423.5 | ~10.5 pts |
| 3 (13:30–13:40) | ~7,424 | ~5.5 pts |

  - Bounces shrank. Probes got **shallower**, not deeper (lows rising).
  - What changed was the sellers pressing the highs down onto the edge (a squeeze from above).
  - Volume rose in the two bars before the break.
  - Reader reading (n=1, not a rule): the warning was **shrinking bounces + lower highs**, not deeper probes.
- **Break:** the 13:50 10m bar opened inside (~7,425.5) and closed ~7,414, about 6 pts below the edge, on the **heaviest 10m volume of the whole session** (more than the 07:30 flush). Its body straddles the edge; the 14:00 bar is the first full-body 10m close below (~7,414 → ~7,408). The owner's break rule is on 5m bars, which are not in the snapshot, so the 5m break bar is not checked.
- **After:** low ~7,402 (14:40); ~7,406.5 at 15:00. From the 13:50 close that is about 12 pts in 50 min.

**What Engine 3 said (live, Daily Trade Review):**
- LONG 10:31–10:34 (~7,422–7,425) and **LONG 10:46–10:49 at the capped midline (~7,429–7,433)**: the same misread as 07:52.
- SHORT 11:32–11:43; SHORT 12:01–12:04 (at the bottom edge, ~7,420–7,424.5); LONG 12:07–12:10; SHORT 12:43.
- **SHORT 13:37–13:43 (~7,426–7,427.5), just before the break**; NEUTRAL 13:46–13:55 while the break bar formed; SHORT 13:58–14:58 (~7,404–7,417.5).
- Engine 4 never confirmed; no approvals.
- **v7 shadow missed the visit** (coordinator): at 12:46 it read "outside the zone" because its price input was null and its memory was empty after the deploy; a fix is in progress. Zone Lab should score this as a data-input miss, not a reading miss. Shadow calls are not in the Daily Trade Review; not checked here.

**Should have said:** IN ZONE, bottom half, sellers capping the midline, bottom edge holding: NEUTRAL / balance, WATCH both edges. Through the afternoon, as the highs stepped down and the bounces shrank: SIREN on the bottom edge (defenders' direction = sellers). SHORT on the completed break below 7,420.25 (owner break rule: full-body 5m close). No LONGs at the capped midline.

**Study check (mechanical, zone memory only):** the 3rd sellers' midline rejection completed at 11:10 → siren SHORT, entry 11:20 open 7,433.75, stop 7,439.25 (R 5.5). MFE +14.5 (2.6R) and MAE 0.23R in 60 min; +6 / +11 / +6. Under the live entry definition (the 11:10 open, 7,430.75; R 8.5): MFE +11.5 (1.35R), MAE 4.25 (0.5R). The 11:10 bar then closed ~0.75 above the midline, which would cancel the call under spec rule 20. Engine 3 was NEUTRAL at the siren.

**Outcome:** the balance resolved **down**, in the direction of the sellers who defended the midline all day. Engine 3's 13:37 SHORT was in the right direction but was never confirmed.

**Questions for the owner:**
8. **Answered (owner, via the Engine 22 Submicro card shared 15:10 AZ):** wave C is still in progress, down. See the Case 003 watch below.
9. In a midday balance like this, should Engine 3 stay NEUTRAL until an edge breaks? Or is there a trade you'd take inside it, e.g. a short off the midline cap given the morning sellers? Is the afternoon break short (completed close below 7,420.25) a trade you'd take?

**Not checked:** 5m bars; v7 shadow calls.

---

### Case 003 (WATCH, not yet a case): possible wave C end into the lower NEG zone 7,325.25–7,378.50 (midline 7,351.875; the owner reads it as ~7,350, which is also the W4 0.382)
**Status:** live context only, recorded Dec 2 15:10 AZ. Becomes a case only if price visits the zone or its 15% approach band.
**Source:** owner, via the Engine 22 Submicro card (15:10 AZ; screenshot viewed only, not stored).

**Engine 22 Submicro card at 15:10 AZ (owner count):**
- W4 expanded flat, C down (owner 12/02). Parent: Micro W3.
- W3 high 7,428.25 (12/01 13:45). A 7,428.25 → 7,380.50 (47.75 pts). B 7,438.25 (121% of A; the owner said 7,439, price to confirm).
- **Invalid:** 10m close above 7,457.75 (flat invalid: W3 extending or W5 up, owner decides).
- **Kill:** 10m close below 7,340.50 (W4 overlaps the W1 high: 5-wave count invalid, possible diagonal).
- Next: W5 projection after the owner confirms the C low.

**C targets from B 7,438.25 (card):**

| Ratio | Target | Card confluence | Where it sits in the lower zone |
|---|---|---|---|
| 1.000 | 7,390.50 | (nearest to price) | about 12 pts above the zone top, inside the 15% approach band. Not yet reached: the Dec 2 low was 7,393. |
| 1.272 | 7,377.50 | ~ Engine 26 zone top 7,378.50 | at the zone top edge |
| 1.618 | 7,361.00 | ~ owner early warning 7,359.25 | upper half, above the midline |
| 2.000 | 7,342.75 | ~ W4 0.382 at 7,350.00 | lower half, just above the 7,340.50 kill level |

**What to watch (Reader's reading frame, not owner rules):**
- **Arrival:** fast impulse or slow drift into the band/top edge. Does C stall at 1.000 (7,390.50) above the zone, or reach the zone?
- **Zone memory:** build it from scratch on entry: tests of the top edge 7,378.50, the midline ~7,352, and the bottom edge.
- **Defenders:** a C end would show buyers defending. Watch for rejected wicks at the top edge or midline that close back above (P1 in the LONG mirror, if Engine 22 is live-calling C ending at the zone, see owner question 10). Then a fast drop back into a defended level that is rejected (P2 LONG mirror).
- **Count risk:** a 10m close below 7,340.50 kills the count and sits inside the lower zone, below its midline. A close there means the C-end idea is off, even inside the zone.
- **Engine checks per step:** Engine 22 live stage (C down, or C low proposed), Engine 18 levels near 7,378–7,400 (BUY 7,400 defended 5x was above this zone on Dec 2), Engine 3 live and shadow calls, Engine 4.
- **Outcome:** score afterwards only (+10/+30/+60 min, MFE/MAE in R), using the owner's entry convention.

