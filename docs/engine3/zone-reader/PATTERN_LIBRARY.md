# Engine 3 Zone Reader: Pattern Library

Maintained by **Reader** (Engine 3 Zone Reader, `.claude/agents/engine3-zone-reader.md`) for the Claude Engine 3 Lead. Umbrella issue: #446.

## How this library works
- **Purpose:** learn how price behaves at the owner's negotiated zones, one zone visit at a time.
- **The owner is the authority on his zones and his reads.** When Reader's data disagrees with the owner, Reader asks him (#446) and records his answer here. Reader never overrides him.
- **Cases** record one zone visit: context (Engine 22 wave first), zone memory, zone state, arrival, reaction, outcome, what Engine 3 said vs. what it should have said.
- **Patterns** are named, repeatable behaviors. Each has a plain-language description, recognition rules on **completed bars only**, every example (case links), outcomes, and a running count.
- **Counts are descriptive, not probabilities**, until validated out of sample.
- **No lookahead:** recognition uses only bars completed by the time of the read. Outcomes are scored afterwards and kept in their own section.
- **Sanitized only:** times (AZ), zone, a few rounded prices, outcomes. Never bar dumps, Replay snapshots or other licensed data.
- **Verification status** on every case: `OWNER READ` (from the owner, not yet checked against data), `DATA VERIFIED` (times and prices confirmed from Replay / Daily Trade Review after the close), or `OWNER CORRECTED`.
- Spec rule numbers refer to the Engine 3 Rebuild Spec / requirements ledger (Project doc `claude/ENGINE3_CODE_AUDIT_2026-12-02.md`, section 3).

## Index
| Pattern | Name | Direction seen | Count | Cases |
|---|---|---|---|---|
| P1 | Defended midline + wave end = A++ (sirens) | SHORT | 1 | 001 |
| P2 | Second-chance retest of a defended level | SHORT | 1 | 001 |

| Case | Date | Zone | Status |
|---|---|---|---|
| 001 | 2026-12-02 | NEG 7,420.25–7,445.25 | OWNER READ (data check after 15:00 AZ) |

---

## Patterns

### P1: Defended midline + wave end = A++ (sirens)
**Plain language:** one side keeps rejecting the zone midline (three or more wicks into it that fail), and at the same time the Engine 22 count says a corrective wave is ending at this zone. The defenders are showing their hand; the wave count says the counter-move is done. That is an A++ in the defenders' direction.

**Recognize it (completed 5m/10m bars, that session):**
1. Engine 22 Submicro: a corrective wave (e.g. wave B of an ABC) is ending at or inside the zone.
2. Zone memory: **3+ wick rejections at the midline by the same side** (wick to or through the midline, body closes back on the defenders' side).
3. Zone state: intact (no full-body completed 5m close beyond the defended edge).
4. Price holds on the defenders' side of the midline.

**Then:** A++ in the defenders' direction once price holds on the defenders' side of the midline. Stop beyond the wave end / defended extreme.

**Siren:** raise it **before** the call, as soon as 1 + 2 are true (watch at 2 rejections, siren at 3).

**What Engine 3 should say:** WATCH (2 rejections + wave ending) → SIREN (3+ rejections) → A++ in the defenders' direction on the hold.

**Related spec rules:** 13, 15, 19, 23, 24.

**Examples:**
| Case | Date | Time (AZ) | Zone / midline | Defenders | Entry area | Stop | Outcome (owner read) |
|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | ~07:00–07:10 | 7,420.25–7,445.25 / 7,432.75 | Sellers (4 rejected 10m midline wicks) | below midline after B high 7,438 | above 7,440 | Fell to ~7,397 by 07:30 (~35 pts). MFE/MAE in R: pending data check |

**Count:** 1 (SHORT 1, LONG 0). Engine 3 matched: 0 of 1 (see Case 001; partial, see note there).

### P2: Second-chance retest of a defended level
**Plain language:** after a P1 move, price runs back fast to the same level (the wave-B high or the defended midline), pokes into it, and gets thrown out again. A fast run back into a level that already rejected price is not strength; it is the retest. The second rejection by the same sellers at the same level is **more** confirmation than the first, not less.

**Recognize it (completed bars):**
1. A P1 move has already happened from this level this session.
2. Price returns **fast** (large same-direction bar(s)) to the same level: the wave end or the defended midline.
3. A completed bar **wicks into the level and closes back on the defenders' side** (for a short: body closes back below the midline).
4. The level is not broken (no full-body completed 5m close beyond it; for Case 001, no close above the B high).

**Then:** a second entry in the same direction as P1, stop just beyond the level. **Higher confidence than the first touch.**

**What Engine 3 should say:** WATCH as price runs back toward the defended level → second SHORT (mirror: LONG) on the completed rejection bar. Never read the fast return as a with-move "midline wick" signal in the other direction.

**Related spec rules:** 19 (fast approach + violent midline rejection = reversal), plus 13, 15, 23, 24.

**Examples:**
| Case | Date | Time (AZ) | Level | Return | Rejection bar | Stop | Outcome (owner read) |
|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | 07:40 / 07:50 | B high 7,438 + midline 7,432.75 | one large green 10m bar ~7,397 → ~7,428 (07:40) | 07:50 10m wicks to 7,438, body closes below the midline | above 7,440 | Fell to ~7,398 by 08:20 (~30 pts). MFE/MAE in R: pending data check |

**Count:** 1 (SHORT 1, LONG 0). Engine 3 matched: 0 of 1 (it called LONG).

---

## Cases

### Case 001: 2026-12-02, NEG 7,420.25–7,445.25 (midline 7,432.75)
**Status:** OWNER READ. Data check (Daily Trade Review + Replay) after 15:00 AZ.
**Source:** owner's read through the Engine 3 Lead, Dec 2 10:16 AZ; #446.
**Patterns:** P1, P2.

**Context (Engine 22 first):**
- Submicro: wave (4) correcting as an ABC.
- Wave A low near 7,378, overnight, near the top of the lower NEG zone (7,325.25–7,378.50). (Engine 22 owner anchor `submicro-w4-first-low` is 7,380.50 at 00:10 AZ; see open question 1.)
- Wave B rallied into this zone and **ended at 7,438** ("dead nuts on", owner).
- Engine 18: SELL 7,428.25 "defended 3x", just below the midline. The midline 7,432.75 is the big undefended liquidity level above it.

**Zone memory before 07:10:** four 10m candles wicked up to or through the 7,432.75 midline; every wick was rejected. Sellers defending the midline hard.

**Zone state:** intact through the morning (no close above the B high).

**Step by step:**
| Time (AZ) | What price did | Should have said | Engine 3 live said |
|---|---|---|---|
| before ~07:00 | 4 rejected 10m midline wicks; wave B pushing into the zone | WATCH → SIREN (P1 forming) | not yet reviewed (data check) |
| ~07:00–07:10 | B high 7,438 in; price holds below the midline | **SHORT A++** (P1), stop above 7,440 | SHORT around 07:16 (#446, 15:23Z); no approval. Timing vs. the entry: data check |
| 07:10–07:30 | Wave C down to ~7,397 | hold the view | not yet reviewed |
| 07:40 | one large green 10m bar ~7,397 → ~7,428, fast back to the defended level | WATCH (P2 forming); not strength | not yet reviewed |
| 07:50 | 10m wick to 7,438 (B high, midline-rejection area), rejected fast, body closes below the midline | **second SHORT** (P2), stop above 7,440, higher confidence | **LONG ~07:52** as a "midline wick" long: the opposite of correct |
| 07:57 / 08:13 | price heads back down | stay SHORT | NEUTRAL 07:57, SHORT 08:13 |
| by 08:20 | ~7,398 | — | — |

Engine 3 flipped **6 times** that morning. Engine 4 never confirmed, so no approval (no trade either way).

**Outcomes (scored afterwards; owner read, data check pending):**
| Entry | Time | Approx. entry | Stop | Low after | Move | MFE / MAE (pts, R) | P1 target hit? |
|---|---|---|---|---|---|---|---|
| Short 1 (P1) | ~07:00–07:10 | below midline, under 7,432.75 | above 7,440 | ~7,397 by 07:30 | ~35 pts from the B high | pending | pending |
| Short 2 (P2) | 07:50 bar close | below midline, under 7,432.75 | above 7,440 | ~7,398 by 08:20 | ~30 pts from the 7,428 run-up | pending | pending |
| +10 / +30 / +60 min for both | | | | | | pending | |

**Lesson (owner):** "We missed the first trade short; we'd better not miss the 2nd chance."
- The second touch of a level that already rejected price (B high + defended midline) is a **stronger** signal than the first.
- A fast run back into a defended level is not strength; it is the setup for the retest short.

**Sirens that should have gone off:** P1 siren once the 3rd rejected midline wick completed with wave B pushing into the zone (before ~07:00); P2 watch at the 07:40 bar close.

**Open questions for the owner (asked on #446, not overriding his read):**
1. Wave A low: the owner says "near 7,378"; the Engine 22 anchor is 7,380.50 (00:10 AZ). Same low, rounded? (Also Case Study 002 sweep 7,380.50.)
2. The 15:23Z owner post (midline wick rule) describes the return to the midline at 07:52–07:55 (7,430–7,432). This read puts the rejection on the 07:50 10m bar wicking to 7,438 and closing below the midline. Reader takes the 07:50 bar as the P2 trigger and the 07:52 LONG as a misread of a bearish wick; the owner's midline wick rule applies here in its SHORT mirror. Confirm.
3. Engine 3 called SHORT around 07:16 (#446). Does the owner count that as "Engine 3 had the first short but too late / not approved", or as missed?
4. Entry price convention for R: enter at the completed rejection bar's close, or at the midline? (Needed for MFE/MAE in R.)

**Verification after 15:00 AZ (one request at a time):** B high time and price, the 4 midline wick times and highs, both entry bars, lows at 07:30 and 08:20, MFE/MAE in points and R with stop 7,440.25 (one tick above 7,440), Engine 3 live and shadow calls per step, Engine 4 states.
