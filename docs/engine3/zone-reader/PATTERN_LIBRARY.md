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
- **Entry and R convention (owner rule, Dec 2):** entry at the **open of the second candle in the trade direction after the rejection bar** ("the 2nd candle down" for a short). R = distance from that entry to the stop.
- **Sanitized only:** times (AZ), zone, a few rounded prices, outcomes. Never bar dumps (no per-bar OHLC), Replay snapshots or other licensed data.
- **Verification status** on every case: `OWNER READ` (from the owner, not yet checked against data), `DATA VERIFIED` (times and prices confirmed from Replay / Daily Trade Review after the close), or `OWNER CORRECTED`.
- Spec rule numbers refer to the Engine 3 Rebuild Spec / requirements ledger (claude.ai Project doc `claude/ENGINE3_CODE_AUDIT_2026-12-02.md`, section 3). That doc is not in this repo; rule 19 = fast approach + violent midline rejection (reversal). Glosses for 13/15/23/24 will be added when Reader can quote the doc.
- Once there are about 5 cases they move to `docs/engine3/zone-reader/cases/NNN.md`.

## Index
| Pattern | Name | Direction seen | Count | Cases |
|---|---|---|---|---|
| P1 | Defended midline + wave end = A++ (sirens) | SHORT | 1 | 001 |
| P2 | Second-chance retest of a defended level | SHORT | 1 | 001 |

| Case | Date | Zone | Status |
|---|---|---|---|
| 001 | 2026-12-02 | NEG 7,420.25–7,445.25 | OWNER READ, owner answers recorded (data check after 15:00 AZ) |

---

## Patterns

### P1: Defended midline + wave end = A++ (sirens)
**Plain language:** one side keeps rejecting the zone midline (three or more wicks into it that fail), and at the same time the Engine 22 count says a corrective wave is ending at this zone. The defenders are showing their hand; the wave count says the counter-move is done. That is an A++ in the defenders' direction (owner rule, Case 001 example).

**Recognize it (completed 5m/10m bars, that session):**
1. Engine 22 Submicro, **live at the time of the read**: a corrective wave (e.g. wave B of an ABC) is ending at or inside the zone.
2. Zone memory: **3+ wick rejections at the midline by the same side** (wick to or through the midline, body closes back on the defenders' side).
3. Zone state: the **wave end (the corrective-wave extreme, e.g. the B high)** has not been broken: no full-body completed 5m close beyond it. (For Case 001: no close above 7,438; the upper zone edge 7,445.25 is further out.)
4. Price holds on the defenders' side of the midline.

**Then:** A++ in the defenders' direction once price holds on the defenders' side of the midline. Stop one tick beyond the round level just above the wave end (Case 001: 7,440.25). Entry per the library convention (2nd candle in the trade direction after the rejection).

**Siren:** raise it **before** the call, as soon as 1 + 2 are true (watch at 2 rejections, siren at 3).

**What Engine 3 should say:** WATCH (2 rejections + wave ending) → SIREN (3+ rejections) → A++ in the defenders' direction on the hold.

**Related spec rules:** 13, 15, 19, 23, 24.

**Examples:**
| Case | Date | Time (AZ) | Zone / midline | Defenders | Entry | Stop | Outcome (owner read) |
|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | ~07:00–07:10 | 7,420.25–7,445.25 / 7,432.75 | Sellers (4 rejected 10m midline wicks) | open of 2nd red candle after the rejection (time/price: data check) | 7,440.25 | Fell to ~7,397 by 07:30: ~41 pts from the B high 7,438. Points/R from entry: data check |

**Count:** 1 (SHORT 1, LONG 0). Engine 3 matched: **late** (owner, Q3): live SHORT ~07:16, no approval. Whether Engine 22 was calling wave B ending live at 07:00–07:10 is **unknown until the data check** (see Case 001, hindsight note).

### P2: Second-chance retest of a defended level
**Plain language:** after a P1 move, price runs back fast to the same level (the wave-B high or the defended midline), pokes into it, and gets thrown out again. A fast run back into a level that already rejected price is not strength; it is the retest (owner rule, Case 001 example). The second rejection by the same sellers at the same level is more confirmation than the first, not less (owner rule, Case 001 example; n=1, not validated).

**Recognize it (completed bars):**
1. A P1 move has already happened from this level this session.
2. Price returns **fast** (large same-direction bar(s)) to the same level: the wave end or the defended midline.
3. A completed bar **wicks into the level and closes back on the defenders' side** (for a short: body closes back below the midline).
4. The wave end is not broken (no full-body completed 5m close beyond it; for Case 001, no close above the B high 7,438).

**Then:** a second entry in the same direction as P1, stop just beyond the level. Higher confidence than the first touch (owner rule, Case 001 example).

**What Engine 3 should say:** WATCH while price runs back toward the defended level and while the rejection bar is still forming → second SHORT (mirror: LONG) when the rejection bar **completes**. Never read the fast return as a with-move "midline wick" signal in the other direction.

**Related spec rules:** 19 (fast approach + violent midline rejection = reversal), plus 13, 15, 23, 24.

**Examples:**
| Case | Date | Bar (open, AZ) / completes | Level | Return | Rejection bar | Entry | Stop | Outcome (owner read) |
|---|---|---|---|---|---|---|---|---|
| 001 | 2026-12-02 | 07:40 / 07:50 (return); 07:50 / 08:00 (rejection) | B high 7,438 + midline 7,432.75 | one large green 10m bar ~7,397 → ~7,428 | 10m bar wicks to 7,438, body closes below the midline | open of 2nd red candle after the 08:00 completion (time/price: data check) | 7,440.25 | Fell to ~7,398 by 08:20: ~40 pts from the 7,438 wick, ~30 pts from the ~7,428 run-up. Points/R from entry: data check |

**Count:** 1 (SHORT 1, LONG 0). Engine 3 matched: 0 of 1 (WATCH-time LONG at ~07:52; see Case 001).

---

## Cases

### Case 001: 2026-12-02, NEG 7,420.25–7,445.25 (midline 7,432.75)
**Status:** OWNER READ, with the owner's answers (Dec 2, 10:28 AZ) recorded. Data check (Daily Trade Review + Replay) after 15:00 AZ.
**Source:** owner's read through the Engine 3 Lead, Dec 2 10:16 AZ; #446. Sentinel review of PR #509 folded in.
**Patterns:** P1, P2.

**Context (Engine 22 first):**
- Submicro: wave (4) correcting as an ABC.
- Wave A low **7,380.50** at 00:10 AZ, overnight, near the top of the lower NEG zone (7,325.25–7,378.50). Owner confirmed this is the Engine 22 anchor `submicro-w4-first-low` (Q1).
- Wave B rallied into this zone and **ended at 7,438** ("dead nuts on", owner).
- Engine 18: SELL 7,428.25 "defended 3x", just below the midline. The midline 7,432.75 is the big undefended liquidity level above it.
- **Hindsight note:** 7,438 is known as *the* B high only once later bars confirm it. Whether Engine 22 Submicro was **live** calling wave B ending at 07:00–07:10 is **UNKNOWN until the data check**. If it was not, the P1 recognition moves to the first bar at which Engine 22 did call it, and the P1 count notes that.

**Zone memory before ~07:00:** four 10m candles wicked up to or through the 7,432.75 midline; every wick was rejected. Sellers defending the midline hard. (Exact times: data check.)

**Zone state:** intact through the morning (no close above the B high 7,438).

**Step by step (bar labels = open time):**
| Time (AZ) | What price did (completed bars only) | Should have said | Engine 3 live said | Engine 22 live |
|---|---|---|---|---|
| before ~07:00 | 4 rejected 10m midline wicks; wave B pushing into the zone | WATCH → SIREN (P1 forming) | data check | data check |
| ~07:00–07:10 | 7,438 high in; price holds below the midline | **SHORT A++** (P1), entry 2nd red candle after the rejection, stop 7,440.25 (only if Engine 22 was calling B ending; see hindsight note) | SHORT ~07:16 (#446, 15:23Z); no approval. Owner: **late** (Q3) | data check |
| 07:10–07:30 | Wave C down to ~7,397 | hold the view | data check | data check |
| 07:50 (07:40 bar completes) | one large green 10m bar ~7,397 → ~7,428, fast back to the defended level | WATCH (P2 forming); not strength | data check | data check |
| 07:52 (07:50 bar still forming) | wick to 7,438 (B high, midline-rejection area), being rejected | **WATCH / siren, not LONG** | **LONG ~07:52** as a "midline wick" long: wrong either way | data check |
| 07:57 | — | WATCH | NEUTRAL | data check |
| 08:00 (07:50 bar completes) | body closes below the midline: rejection confirmed | **second SHORT** (P2); entry at the open of the 2nd red candle after it, stop 7,440.25 | NEUTRAL (SHORT again at 08:13) | data check |
| by 08:20 | ~7,398 | — | — | — |

Engine 3 flipped **6 times** that morning. Engine 4 never confirmed, so no approval (no trade either way).

**Outcomes (scored afterwards; owner read, data check pending):**
| Entry | Rejection | Entry (owner rule) | Stop | Low after | Move | MFE / MAE (pts, R) | +10 / +30 / +60 min |
|---|---|---|---|---|---|---|---|
| Short 1 (P1) | 7,438 B high, ~07:00–07:10 | open of 2nd red candle after the rejection | 7,440.25 | ~7,397 by 07:30 | ~41 pts from the B high 7,438 | data check | data check |
| Short 2 (P2) | 07:50 bar, completes 08:00 | open of 2nd red candle after 08:00 | 7,440.25 | ~7,398 by 08:20 | ~40 pts from the 7,438 wick | data check | data check |

**Lesson (owner):** "We missed the first trade short; we'd better not miss the 2nd chance." The first short was **late**; the pullback gave a second chance with more confirmation, an A++ setup (owner, Q3).
- The second touch of a level that already rejected price (B high + defended midline) is a stronger signal than the first (owner rule, Case 001 example).
- A fast run back into a defended level is not strength; it is the setup for the retest short (owner rule, Case 001 example).

**Sirens that should have gone off:** P1 siren once the 3rd rejected midline wick completed with wave B pushing into the zone (before ~07:00), subject to the Engine 22 hindsight check; P2 watch at 07:50 (07:40 bar complete) and at 07:52 while the rejection bar formed.

**Owner answers (Dec 2, 10:28 AZ, via the Engine 3 Lead):**
1. Wave A low = the Engine 22 anchor 7,380.50 (same low).
2. The 07:50 10m bar (wick to 7,438, close below the midline) is the second-short trigger. Owner's midline wick rule, SHORT mirror.
3. Trade 1 = **late**, not missed. The pullback gave a second chance with more confirmation: an A++ setup.
4. Entry = the 2nd candle down: score R from the **open of the second red candle after the rejection**, stop 7,440.25.

**Data check after 15:00 AZ (one request at a time, sanitized):** Engine 22 Submicro live state at 07:00–07:10 and at 07:50–08:00; B high time; the 4 midline wicks (times, rounded highs, in prose); both entry candles (time, rounded open); lows at 07:30 and 08:20; MFE/MAE in points and R; +10/+30/+60 min; Engine 3 live and shadow calls per step; Engine 4 states. Open: timeframe of "2nd red candle" (5m or 10m) to be read from the data and confirmed with the owner if unclear.
