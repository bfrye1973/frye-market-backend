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
- **Entry and R convention (owner rule, Dec 2):** entry at the **open of the 2nd candle in the trade direction** ("the 2nd candle down" for a short), counting from the bar that made the high (low for a long). If that bar is itself a candle in the trade direction, it counts as the 1st. R = distance from that entry to the stop. Case 001 examples: Short 1, B-high bar 06:30 green, 1st down 06:40, 2nd down **07:00** (owner Q6). Short 2, high bar 07:50 red (= 1st), 2nd down **08:00** (owner Q7).
- **Sanitized only:** times (AZ), zone, a few rounded prices, outcomes. Never bar dumps (no per-bar OHLC), Replay snapshots or other licensed data.
- **Verification status** on every case: `OWNER READ` (from the owner, not yet checked against data), `DATA VERIFIED` (times and prices confirmed from Replay / Daily Trade Review after the close), or `OWNER CORRECTED`.
- Spec rule numbers refer to the Engine 3 Rebuild Spec / requirements ledger (claude.ai Project doc `claude/ENGINE3_CODE_AUDIT_2026-12-02.md`, section 3). That doc is not in this repo; rule 19 = fast approach + violent midline rejection (reversal). Glosses for 13/15/23/24 will be added when Reader can quote the doc.
- Once there are about 5 cases they move to `docs/engine3/zone-reader/cases/NNN.md`.

## Index
| Pattern | Name | Direction seen | Count | Cases |
|---|---|---|---|---|
| P1 | Defended midline + wave end = A++ (sirens) | SHORT | 1 | 001 |
| P2 | Second-chance retest of a defended level | SHORT | 1 | 001 |
| (candidate) | Midday balance in the bottom half under a defended midline | none yet | 1 | 002 |

Candidates are watched, not yet patterns: they get recognition rules once a second example with a clear outcome shows up.

| Case | Date | Zone | Status |
|---|---|---|---|
| 001 | 2026-12-02 | NEG 7,420.25–7,445.25 | OWNER READ, owner answers Q1–Q7 recorded (data check after 15:00 AZ) |
| 002 | 2026-12-02 | NEG 7,420.25–7,445.25 | OWNER READ (chart through 12:49 AZ), outcome open (data check after 15:00 AZ) |

---

## Patterns

### P1: Defended midline + wave end = A++ (sirens)
**Plain language:** one side keeps rejecting the zone midline (three or more wicks into it that fail), and at the same time the Engine 22 count says a corrective wave is ending at this zone. The defenders are showing their hand; the wave count says the counter-move is done. That is an A++ in the defenders' direction (owner rule, Case 001 example).

**Recognize it (completed 5m/10m bars, that session):**
1. Engine 22 Submicro, **live at the time of the read**: a corrective wave (e.g. wave B of an ABC) is ending at or inside the zone.
2. Zone memory: **3+ wick rejections at the midline by the same side** (wick to or through the midline, body closes back on the defenders' side).
3. Zone state: the **wave end (the corrective-wave extreme, e.g. the B high)** has not been broken: no full-body completed 5m close beyond it. (For Case 001: no close above 7,438; the upper zone edge 7,445.25 is further out.)
4. Price holds on the defenders' side of the midline.

**Recognition details seen on the owner's charts (Reader observation, Case 001 only, not an owner rule):**
- The midline wicks came on **light volume**; bodies stalled around the midline instead of closing above it.
- An Engine 18 defended level sat just under the midline (SELL 7,428.25, defended 3x). The defense ended with a completed 10m body closing back below that level (the 07:00 bar, completes 07:10).
- The flush that followed came on the **heaviest volume of the morning**, in the defenders' direction.

**Then:** A++ in the defenders' direction once price holds on the defenders' side of the midline. Stop one tick beyond the round level just above the wave end (Case 001: 7,440.25). Entry per the library convention (2nd candle in the trade direction).

**Siren:** raise it **before** the call, as soon as 1 + 2 are true (watch at 2 rejections, siren at 3).

**What Engine 3 should say:** WATCH (2 rejections + wave ending) → SIREN (3+ rejections) → A++ in the defenders' direction on the hold.

**Related spec rules:** 13, 15, 19, 23, 24.

**Examples:**
| Case | Date | Time (AZ) | Zone / midline | Defenders | Entry | Stop | Outcome (owner read) |
|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | B high 06:30 bar; entry 07:00 bar open | 7,420.25–7,445.25 / 7,432.75 | Sellers (4 rejected 10m midline wicks, 06:30–07:00 bars) | open of the 07:00 10m bar (2nd candle down, owner Q6); price: data check | 7,440.25 | Fell to ~7,395–7,397 by the 07:30 bar: ~41 pts from the B high 7,438. Points/R from entry: data check |

**Count:** 1 (SHORT 1, LONG 0). Engine 3 matched: **late** (owner, Q3): live SHORT ~07:16, no approval. Whether Engine 22 was calling wave B ending live by the 07:00 entry is **unknown until the data check** (see Case 001, hindsight note).

### P2: Second-chance retest of a defended level
**Plain language:** after a P1 move, price runs back fast to the same level (the wave-B high or the defended midline), pokes into it, and gets thrown out again. A fast run back into a level that already rejected price is not strength; it is the retest (owner rule, Case 001 example). The second rejection by the same sellers at the same level is more confirmation than the first, not less (owner rule, Case 001 example; n=1, not validated).

**Recognize it (completed bars):**
1. A P1 move has already happened from this level this session.
2. Price returns **fast** (large same-direction bar(s)) to the same level: the wave end or the defended midline.
3. A completed bar **wicks into the level and closes back on the defenders' side** (for a short: body closes back below the midline).
4. The wave end is not broken (no full-body completed 5m close beyond it; for Case 001, no close above the B high 7,438).

**Recognition details seen on the owner's charts (Reader observation, Case 001 only, not an owner rule):**
- The return was **one bar**: the largest-range bar of the visit (~30 pts), right after the heavy-volume flush. Its close (~7,428) stopped at the Engine 18 SELL level, under the midline.
- The rejection bar wicked ~10 pts above its body to the old high. Its **whole body sat below the midline and below the Engine 18 SELL level**.
- The next bars were red, each with a lower high. Wave C's low (~7,396) held near the Engine 18 BUY 7,400 (defended 5x).

**Then:** a second entry in the same direction as P1, stop just beyond the level. Higher confidence than the first touch (owner rule, Case 001 example).

**What Engine 3 should say:** WATCH while price runs back toward the defended level and while the rejection bar is still forming → second SHORT (mirror: LONG) when the rejection bar **completes**. Never read the fast return as a with-move "midline wick" signal in the other direction.

**Related spec rules:** 19 (fast approach + violent midline rejection = reversal), plus 13, 15, 23, 24.

**Examples:**
| Case | Date | Bar (open, AZ) / completes | Level | Return | Rejection bar | Entry | Stop | Outcome (owner read) |
|---|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | 07:40 / 07:50 (return); 07:50 / 08:00 (rejection) | B high 7,438 + midline 7,432.75 | one large green 10m bar ~7,397 → ~7,428 | 10m bar wicks to 7,438, body closes below the midline | open of the 08:00 10m bar (2nd candle down, owner Q7), ~7,424.5; price: data check | 7,440.25 | Fell to ~7,398 by 08:20: ~40 pts from the 7,438 wick, ~30 pts from the ~7,428 run-up. Points/R from entry: data check |

**Count:** 1 (SHORT 1, LONG 0). Engine 3 matched: 0 of 1 (WATCH-time LONG at ~07:52; see Case 001).

---

## Cases

### Case 001: 2026-12-02, NEG 7,420.25–7,445.25 (midline 7,432.75)
**Status:** OWNER READ, with the owner's answers (Dec 2, 10:28, 10:51 and 10:58 AZ) recorded. Data check (Daily Trade Review + Replay) after 15:00 AZ.
**Source:** owner's read through the Engine 3 Lead, Dec 2 10:16 AZ; #446. Sentinel review of PR #509 folded in.
**Patterns:** P1, P2.

**Context (Engine 22 first):**
- Submicro: wave (4) correcting as an ABC.
- Wave A low **7,380.50** at 00:10 AZ, overnight, near the top of the lower NEG zone (7,325.25–7,378.50). Owner confirmed this is the Engine 22 anchor `submicro-w4-first-low` (Q1).
- Wave B rallied into this zone and **ended at 7,438 on the 06:30 10m bar** ("dead nuts on", owner Q5). C started from there; the 07:50 spike is the P2 retest of the B high, not the B end.
- Engine 18: SELL 7,428.25 "defended 3x", just below the midline. The midline 7,432.75 is the big undefended liquidity level above it.
- **Hindsight note:** 7,438 is known as *the* B high only once later bars confirm it. Whether Engine 22 Submicro was **live** calling wave B ending by the 07:00 entry (B high bar 06:30 completes 06:40) is **UNKNOWN until the data check**. If it was not, the P1 recognition moves to the first bar at which Engine 22 did call it, and the P1 count notes that. Note: Engine 22 A16 (#510, merged midday Dec 2) records the Submicro W4 as an **expanded flat with B 7,438.25**. That label was added after the fact, so it does not show what Engine 22 said live at 07:00.

**Owner charts (5 screenshots, Dec 2; viewed only, not stored in the repo; Reader's description, rounded prices):**
- **1h, owner wave labels:** (4) correcting as A-B-C. A is the overnight low above the lower NEG zone. B pushed into the upper NEG zone near its top. C is projected down into the lower NEG zone (7,325.25–7,378.50), roughly its upper half.
- **TradingView 10m:** A marked at ~7,378, chart low ~7,380.50 (the owner confirmed A = the 7,380.50 anchor, Q1). B marked at ~7,440 with chart high ~7,438.25, plus the owner's C projection line. The B marker sits on the later spike (07:50); both spikes reach about 7,438. **Owner (Q5): B ended on the 06:30 bar**; the marker placement is not the wave end.
- **Dashboard 10m (Engine 18 overlay):** the 06:30, 06:40, 06:50 and 07:00 bars wick to or through the midline (highs ~7,434–7,438; the 06:30 bar is the B high) on light volume. Bodies sit around 7,429–7,433. The 07:00 bar opens near the midline (~7,432) and closes red near ~7,424, back under the SELL 7,428.25. Flush: 07:10, 07:20 and 07:30 red, down to ~7,397; the 07:30 bar has the heaviest volume of the morning. The 07:40 bar is one large green bar, ~7,397 to ~7,428. The 07:50 bar wicks to ~7,438 and its body sits ~7,428–7,422, fully below the midline. Then 08:00, 08:10 and 08:20 are red with lower highs, down to ~7,396–7,398 near the Engine 18 BUY 7,400 (defended 5x) and BUY 7,408. Volume-profile POC ~7,410.
- **Clean 10m view, 06:20–09:20 AZ, bar times labelled (owner, snapshot 10:51 AZ). Bar sequence checked against it (rounded):**
  - 06:30 green, wick to ~7,438: **B high** (owner Q5). 06:40 red, wick ~7,436. 06:50 green, wick ~7,434. 07:00 red, wick ~7,434.5. All four wick to or through the midline 7,432.75 and are rejected. Closes: 06:30 ~7,432, 06:40 ~7,429, 06:50 ~7,432 (all above 7,428.25).
  - 07:00 bar: opens ~7,432, closes ~7,424. This is the **Short 1 entry bar** (owner Q6).
  - 07:10 / 07:20 / 07:30 red: ~7,424 to ~7,416 to ~7,405 to ~7,396. The 07:30 bar has the low ~7,395 and the tallest volume bar of the morning.
  - 07:40 green: ~7,397 to ~7,428.5 (body about 32 pts), wick to ~7,430.
  - 07:50 red: wick to ~7,438. Body opens ~7,428 and closes ~7,424.5, under the midline and at or just under SELL 7,428.25.
  - 08:00 red: opens ~7,424.5, closes ~7,420, high ~7,430. 08:10 red: opens ~7,420, closes ~7,408, high ~7,427. 08:20 red: ~7,408 to ~7,398, low ~7,396.
  - After that: small bars around 7,396–7,400 at 08:30, then a recovery to ~7,420 by 09:00 and ~7,412 at 09:20.
  - Session profile on the panel: VAH ~7,426, POC ~7,412, VAL ~7,400.
  - Matches the owner's read on every step he named. Times and prices are still to be confirmed from data after 15:00 AZ.
- **Dashboard at 10:12:** after 08:20, price chops ~7,400–7,425 under the zone bottom 7,420.25 and around the POC; last ~7,415.
- **Dashboard wide view:** the Dec 1 Submicro W3 high 7,428.25 equals the Engine 18 SELL level. Overnight decline to ~7,380 (wave A), then a steady stair-step rally from ~02:00 to the 06:30 bar into the zone (wave B, a slow climb, not one impulse). The fast approach is the 07:40 bar (spec rule 19 / P2).

**Engine 22 conflict to check (data check, not an owner question):** on the dashboard, the 06:30–06:50 10m bodies appear to **close above 7,428.25**. Under the A14/A15 kill rules (#504), a close above 7,428.25 means "W3 extending / scenario 1 broken". So live Engine 22 may have been calling W3 extending at the 07:00 entry, not wave B ending. An expanded-flat B above the W3 high was already flagged as a gap in the A15 handoff. If that is what happened, it is an Engine 22 finding for the Engine 22 Manager, and it limits what Engine 3 could have known live.

**Engine 22 panel at 10:51 AZ (seen on the owner's screenshot; flagged to the Engine 22 Manager; NOT verified, not a fact for this library):** the Trade Context showed "Possible Minor W5 up complete, watch pullback entry zones". The Minute W3 levels shown (~7,576 / ~7,591 / ~7,906) look off-scale against ES at ~7,412. Unrelated to the Case 001 read until the Engine 22 Manager explains it.

**Zone memory before 07:10:** four 10m candles (06:30, 06:40, 06:50, 07:00 bars) wicked up to or through the 7,432.75 midline; every wick was rejected. Sellers defending the midline hard. (Times from the owner's chart; data check confirms.)

**Zone state:** intact through the morning (no close above the B high 7,438).

**Step by step (bar labels = open time):**
| Time (AZ) | What price did (completed bars only) | Should have said | Engine 3 live said | Engine 22 live |
|---|---|---|---|---|
| 06:40–07:00 (06:30–06:50 bars complete) | B high 7,438 on the 06:30 bar; midline wicks rejected on light volume | WATCH → SIREN (P1 forming) | data check | data check |
| 07:00 (07:00 bar opens) | 2nd candle down after the B high; price holding below the midline | **SHORT A++** (P1), entry at the 07:00 bar open, stop 7,440.25 (Engine 22 live state: see hindsight note) | SHORT ~07:16 (#446, 15:23Z); no approval. Owner: **late** (Q3) | data check |
| 07:10–07:30 | Wave C down to ~7,397 | hold the view | data check | data check |
| 07:50 (07:40 bar completes) | one large green 10m bar ~7,397 → ~7,428, fast back to the defended level | WATCH (P2 forming); not strength | data check | data check |
| 07:52 (07:50 bar still forming) | wick to 7,438 (B high, midline-rejection area), being rejected | **WATCH / siren, not LONG** | **LONG ~07:52** as a "midline wick" long: wrong either way | data check |
| 07:57 | — | WATCH | NEUTRAL | data check |
| 08:00 (07:50 bar completes) | body closes below the midline: rejection confirmed | **second SHORT** (P2); entry at the 08:00 bar open (~7,424.5), stop 7,440.25 | NEUTRAL (SHORT again at 08:13) | data check |
| by 08:20 | ~7,398 | — | — | — |

Engine 3 flipped **6 times** that morning. Engine 4 never confirmed, so no approval (no trade either way).

**Outcomes (scored afterwards; owner read, data check pending):**
| Entry | Rejection | Entry (owner rule) | Stop | Low after | Move | MFE / MAE (pts, R) | +10 / +30 / +60 min |
|---|---|---|---|---|---|---|---|
| Short 1 (P1) | 7,438 B high, 06:30 bar | open of the 07:00 10m bar (owner Q6) | 7,440.25 | ~7,397 by 07:30 | ~41 pts from the B high 7,438 | data check | data check |
| Short 2 (P2) | 07:50 bar, completes 08:00 | open of the 08:00 10m bar, ~7,424.5 (owner Q7) | 7,440.25 | ~7,398 by 08:20 | ~40 pts from the 7,438 wick | data check | data check |

**Lesson (owner):** "We missed the first trade short; we'd better not miss the 2nd chance." The first short (07:00) was the main trade and Engine 3 was **late** (~07:16, no approval); the pullback gave a second chance with more confirmation, an A++ setup (owner, Q3).
- The second touch of a level that already rejected price (B high + defended midline) is a stronger signal than the first (owner rule, Case 001 example).
- A fast run back into a defended level is not strength; it is the setup for the retest short (owner rule, Case 001 example).

**Sirens that should have gone off:** P1 siren once the 3rd rejected midline wick completed with wave B pushing into the zone (by 07:00, when the 06:50 bar completed), subject to the Engine 22 hindsight check; P2 watch at 07:50 (07:40 bar complete) and at 07:52 while the rejection bar formed.

**Owner answers (Dec 2, 10:28 AZ, via the Engine 3 Lead):**
1. Wave A low = the Engine 22 anchor 7,380.50 (same low).
2. The 07:50 10m bar (wick to 7,438, close below the midline) is the second-short trigger. Owner's midline wick rule, SHORT mirror.
3. Trade 1 = **late**, not missed. The pullback gave a second chance with more confirmation: an A++ setup.
4. Entry = the 2nd candle down: score R from the **open of the second red candle after the rejection**, stop 7,440.25.

**Owner answers (Dec 2, 10:51 AZ):**
5. Wave B ended on the **06:30 10m bar at 7,438**, not at the 07:50 spike. P1 = the 07:00 short is the main trade (Engine 3 late); 07:50 = the P2 second chance retesting the B high.
6. Short 1 entry = the 2nd candle down = the **07:00 10m bar** (07:00–07:10): enter at its open, stop 7,440.25.

**Owner answer (Dec 2, 10:58 AZ):**
7. Short 2 enters at the **08:00 10m bar** (open ~7,424.5), stop 7,440.25. The 07:50 high bar is red, so it counts as the 1st candle down.

**Chart estimates only, from the clean 10m view (data check decides):**
- Short 1: 07:00 open ~7,432.25, stop 7,440.25, so R is about 8 pts. MAE about 2 pts (07:00 high ~7,434.5). Low ~7,395 by the 07:30 bar gives MFE about 37 pts, about 4.6R.
- Short 2 (08:00 entry, owner Q7): open ~7,424.5, R about 16 pts, MAE about 6 pts (high ~7,430), MFE to ~7,396 about 28 pts, about 1.8R.
- No stop touch on either short.

**Data check after 15:00 AZ (one request at a time, sanitized):** Engine 22 Submicro live state from the 06:30 bar completion to the 07:00 entry and at 07:50–08:00 (including whether the close-above-7,428.25 kill rule fired); B high time (06:30 bar); the 4 midline wicks (times, rounded highs, in prose); both entry candles (time, rounded open); lows at 07:30 and 08:20; MFE/MAE in points and R; +10/+30/+60 min; Engine 3 live and shadow calls per step; Engine 4 states. Entries are on 10m bars (owner Q6, Q7).

---

### Case 002: 2026-12-02, NEG 7,420.25–7,445.25 (midline 7,432.75), midday balance
**Status:** OWNER READ (owner chart through 12:49 AZ, viewed only, not stored). Outcome open: data check after 15:00 AZ.
**Source:** owner chart via the Engine 3 Lead, Dec 2; #446.
**Patterns:** candidate "midday balance in the bottom half under a defended midline" (count 1). Related memory: Case 001 (P1/P2, same sellers at the same midline that morning).

**Context:**
- After Case 001, wave C held near the Engine 18 BUY 7,400 (~7,395–7,396) and price came back up.
- Engine 22 now records the W4 as an expanded flat with B 7,438.25 (A16, #510). Whether the return into the zone fits C as still in progress or C as done is an owner question (8).

**Zone memory at entry (from Case 001, same session):**
- 4 rejected midline wicks (06:30–07:00 bars).
- The B high 7,438 retested and rejected at 07:50.
- Sellers defending the midline.
- The bottom edge 7,420.25 was crossed both ways during the morning flush and return.

**Zone state:** intact (re-entered from below).

**Arrival:** around 10:30 AZ, one green bar from about 7,422 to about 7,433, from below, after a slow climb from the ~7,400 area (Engine 18 BUY 7,408 and 7,400 below).

**Reaction (owner read; Reader chart reading, rounded):**
- About 2 hours inside the zone, mostly 7,420–7,433: the bottom half, under the midline.
- **Sellers capped the midline again.** Wicks to about 7,435–7,437 around 10:45–11:15 were rejected, with bodies closing back under the midline.
- **The bottom edge 7,420.25 held.** A dip to about 7,420 around 11:45 recovered to about 7,430. Whether any body closed below 7,420.25 is for the data check.
- After that, small bars around 7,424–7,430. Last seen at about 7,427 (12:49).
- Session profile: POC ~7,425, VAH ~7,432 (near the midline), VAL ~7,405.
- Volume much lighter than the morning flush.

**Reader reading (not an owner rule):** this is balance: buyers defend the bottom edge, sellers defend the midline. Value is building inside the bottom half. By the zone rules, a midline pullback-and-hold long has not happened (the midline never held as support). A short needs time in the zone plus a 10m close below the midline (§7); the bodies are already below the midline, but no break of the bottom edge followed.

**What Engine 3 said:**
- Live: data check.
- **v7 shadow missed the visit** (coordinator, Dec 2): at 12:46 it read "outside the zone" because its price input was null and its memory was empty after the deploy. A fix is in progress.
- Zone Lab should score this visit as a v7 data-input miss, not a reading miss.

**Should have said:** the zone memory was carried in from Case 001. With price inside the zone, Engine 3 should have reported "IN ZONE, bottom half, sellers capping the midline, bottom edge holding: NEUTRAL / balance, WATCH both edges". No direction until the bottom edge breaks (full-body 5m close below 7,420.25), or the midline is reclaimed and holds (pullback that holds above 7,432.75).

**Outcome (after the fact):** open. How the balance resolved after 12:49, +10/+30/+60 min from the edge tests, and the session close: data check.

**Questions for the owner:**
8. After C held near 7,395–7,400 and price came back into the zone, is wave C still in progress (target the lower zone) or done?
9. In a midday balance like this, do you want Engine 3 to stay NEUTRAL until an edge breaks or the midline is reclaimed, or is there a trade you'd take inside it (e.g. a short off the midline cap, given the morning sellers)?

**Data check after 15:00 AZ:** 10:30 re-entry bar; midline wick times and highs (prose, rounded); bottom-edge tests and whether any 5m body closed below 7,420.25; how and when price left the zone; Engine 3 live and v7 shadow calls through the visit; Engine 4 states; Engine 22 Submicro state.

