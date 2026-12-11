# Engine 22 Learner — Handbook v1

**Owner:** Brian · **Written by:** Navigator (Engine 22 lead) · **Date:** 2026-12-06 (updated 12/08 15:03; 12/11 P14 live case; 12/11 lesson #16) · **Status:** owner-reviewed draft.
**Home:** `docs/engine22/knowledge/HANDBOOK.md` (moved from the project doc `claude/ENGINE22_LEARNER_HANDBOOK.md` on 12/11; that doc is now a pointer). Part of the Engine 22 Knowledge Base — every Engine 22 bot reads it.

Every Engine 22 bot reads this handbook first, every run. It has six parts:
1. The rules: these can never be broken.
2. Wave lengths: how Elliott waves are proportioned.
3. Intraday vs macro: how ES behaves at each degree.
4. The owner's rules: Brian's standing decisions.
5. How to judge a call: candidate vs confirmed, and the checklist.
6. Mindset.

**Sources:**
- *Elliott Wave Principle* (Frost & Prechter).
- *Visual Guide to Elliott Wave Trading* (Gorman & Kennedy), chapters 1–5. This is Brian's private copy; it is not stored in the repo.
- Brian's charts and decisions in the Master Sheet, `EXAMPLES.md` and `IMAGES.md`.
- The repo rulebook `docs/engine22/WAVE_RULES.md` (principles P1–P16) is the source of truth; this handbook explains and gives cases.

Everything below is written in our own words. No passages are copied from the books.

---

## Part 1 — Rules (a break means the count is WRONG)

| # | Rule |
|---|---|
| R1 | Wave 2 never retraces more than 100% of wave 1. |
| R2 | Wave 4 never enters wave 1's price territory, except in a diagonal. |
| R3 | Wave 3 is never the shortest of waves 1, 3 and 5. |
| R4 | Impulses subdivide 5-3-5-3-5. Zigzags subdivide 5-3-5. Flats subdivide 3-3-5. Triangles are 3-3-3-3-3. |
| R5 | Triangles only appear as wave 4, B, X or Y. They come right before the final move of the sequence. |
| R6 | A diagonal only appears as wave 5, wave C, or (leading) wave 1 or A. In a contracting diagonal, 3 < 1 and 5 < 3. Its subwaves are zigzags. |

**Most important lesson (owner, Dec 2026):** when a count breaks a rule, the count is wrong. Do a recount at the higher degree. Never rescue a count by calling it a diagonal. A diagonal is allowed only if it passes every diagonal check (a wedge shape, zigzag legs, each leg shorter than the last) AND the owner confirms it (Lesson #3, approved 12/06). Diagonals are rare, and novices "see" them far too often (*Visual Guide*, ch. 5). We made this exact mistake twice this week; see Lesson #3.

---

## Part 2 — How wave lengths are designed (guidelines, not rules)

### Impulse waves
| Wave | Most common | Range / notes |
|---|---|---|
| Wave 2 | 0.5–0.618 of wave 1 | 0.382–0.786. Often sharp (a zigzag). |
| Wave 3 | **1.618 × wave 1** | Next most common is 2.618. In stock indexes such as ES, wave 3 is usually the extended wave. |
| Wave 4 | **0.382 of wave 3** | 0.236–0.5. Tends to end within the span of the previous wave 4 of one degree lower, often near where that wave ended. |
| Wave 5 | = wave 1 (when 3 is extended), or 0.618 × wave 1 | Also 0.618 × the net run from the wave 1 start to the wave 3 end. Wave 4 often divides the whole impulse at 0.382 / 0.618 (the Golden Section). |

- **Extension:** one of waves 1, 3 or 5 extends. In indexes it is usually 3; in commodities it is more often 5. When 3 extends, 5 tends to equal 1.
- **Alternation:** if wave 2 is sharp (a zigzag, with no new extreme), expect wave 4 to be sideways (a flat or triangle), and the other way round.
- **Channel:** draw a line through the ends of waves 2 and 4, and a parallel line through the end of wave 3. Wave 5 often ends at that upper line, or slightly past it (a "throw-over").

### Corrective waves
| Pattern | Shape | Length guide |
|---|---|---|
| Zigzag (sharp) | 5-3-5. B stays well inside A. | C = A (most common), 0.618 × A, or 1.618 × A. A shallower C slope means momentum is fading and the trend is about to resume. |
| Double zigzag | W-X-Y | Y = W is common. X never goes past the start of W. |
| Regular flat | 3-3-5. B is about 90–105% of A. | C is about equal to A. |
| Expanded flat | B is 105–138% of A, a new extreme beyond A's start. | **C = 1.618 × A is common**, with a range of 1.272–1.618. |
| Running flat | B goes past A's start, C stops well short of A's end. | C often about 0.6 × A, landing on a zone or trendline. |
| Triangle | a-b-c-d-e, contracting | Alternate legs are about 0.618 of each other. The thrust after the triangle is about the triangle's widest part. |
| Correction depth | — | 0.382 / 0.5 / 0.618 of the prior wave. A correction after a completed 5-wave move tends to reach the prior wave 4 of one degree lower. |

---

## Part 3 — Intraday vs macro

| | Macro (Primary, Intermediate, Minor) | Swing (Minute) | Intraday (Micro, Submicro) |
|---|---|---|---|
| Duration | weeks to months | days | minutes to hours |
| Read on | weekly / daily closes | 4h / 1h | 30m / 10m |
| Proportions | close to the textbook | mostly textbook | looser: more truncations, and corrections that are deeper and sharper |
| Driven by | economy and big trends | news cycle, positioning | liquidity, sessions, sweeps, zones, cross-market moves |

**Timeframes (*Visual Guide*):** use the higher timeframe for the trend, the middle one for the pattern, and the lowest only to time the entry. For us: the 4h/daily chart decides the Minute picture, and the 10m chart is only for timing. **The higher degree leads.** If a 10m count fights the Minute/4h count, the 10m count is wrong.

**Intraday specifics to tag on every call:**
- **Session:** OVERNIGHT, OPEN (07:30 AZ), MIDDAY or CLOSE.
- **News window:** e.g. CPI or jobs at 06:30 AZ, and Fed days.
- **Location:** is price at an owner zone edge or midline, at Engine 18 liquidity, or at a round number?
- **Wick vs close:** intraday wicks fake out. Pivots use wicks, but every confirmation uses 10m closes.
- **Cross-market:** a risk-off move in Bitcoin and NQ makes ES corrections reach the deeper levels.
- **News lags the trend** (*Visual Guide*, ch. 2). Trade the pattern, not the headline.

**Measured on ES:** the table lives in `MEASURED_RATIOS.md` (kept up to date by the Learner).

---

## Part 4 — The owner's standing rules (Brian)

1. **Degree ladder and colors:** Primary (black, large circled) > Intermediate (blue) > Minor (cyan) > Minute (red i–v) > Subminute > Micro (black, small circled) > Submicro (lime). Five waves of one degree make one wave of the next degree up. **The degree is the owner's (P15).**
2. **Every corrective leg subdivides.** A, B and C each have inner waves. A correction is never CONFIRMED until C's inner a-b-c is done. It can still be a CANDIDATE earlier (Lesson #14).
3. **One-list format for W2/W4.** Report one retracement table (0.236 / 0.382 / 0.5 / 0.618 / 0.786) plus the hard limit — **all six rows on every card, the same layout everywhere** (owner 12/11 07:08). A C target only tags the nearest level within 3.00 points ("C confirms 1.272 × A at X"). Never show a second list.
4. **Confluence:** a Fib level within 3.00 of a zone midline, an edge or an Engine 18 liquidity level is a high-probability end. Midline-first: an untested owner midline between price and the target is the first decision point.
5. **Wick extremes** for pivots. Owner values win over feed values; record both.
6. **Research only.** Never say buy or sell, never create Engine 6 permission, never change a label on your own.
7. **Candidate until confirmed** (owner, Dec 6). See Part 5.
8. **A wave in motion shows only its own fibs** (owner, 12/07): e.g. while Minute (ii) moves, the card shows only the (ii) retrace list.
9. **After a low, label A-B-C before wave 1** (owner, 12/08 15:03, "lock this rule in"): rulebook P14, Part 5 below.
10. **Stand down, never go quiet (P16):** when a count dies, keep alerting and recount (emergency mode) until the owner sets a new count.
11. **A finished smaller a-b-c may be only (A) of the next degree up** (owner, 12/11 10:15, "teach both bots this lesson right now"): Lesson #16, Part 5 below.

---

## Part 5 — How to judge a wave call

**Book principle:** "let the market commit to you before you commit to the market." Every wave end is a **CANDIDATE** until price confirms it.

**A correction (W2/W4/B) becomes CONFIRMED only when ALL of these hold:**
1. **Depth:** it reached at least the normal minimum for its type. W4 ≥ 0.236 of W3, with 0.382 as the main target; W2 ≥ 0.382 of W1. It also has C ≥ 0.618 × A, ideally 1.0 × A. *(Owner-approved 12/06, Lessons #2/#4/#6.)*
2. **Structure:** C's inner a-b-c is complete. The book's zigzag confirmation is a break of the B extreme, or of the extreme of wave (iv) of C.
3. **Price proof:** a 10m close beyond the correction's B high (for a down correction), or the first move off the low unfolds in 5 waves.
4. **Higher degree agrees:** the parent degree's picture allows the correction to be over.
5. **No rule broken** (Part 1).

**An impulse end becomes CONFIRMED only when** price breaks the extreme of its own wave 4 (the book's entry rule for a finished impulse).

**Other approved rules (12/06):**
- **#1** Before calling a new extreme B, check whether it completes 5 waves of the next degree up. Look at the 4h chart first.
- **#5** A failed retest of the prior high at a zone midline is probably B. Treat it as corrective until it breaks the high.
- **#8** The higher degree leads. Give the bear case before recording any wave end.
- **#10** Inside any wave 3, if there's a clear dip and a new high, test whether they are ④ and ⑤ before calling the move unfinished.
- **#7** Risk-off flag (Bitcoin + NQ): approved as an idea, not built yet.

**RULE C1: Count Uncertain = No New Trades (owner, 12/07):** if any live count at any degree is invalidated (a 10m close past its kill line or a broken must hold, owner 12/08 07:58), or Engine 22 data is missing, no new trades are opened until the owner confirms a new count. When grading:
- treat every trade opened while a count was dead as a C1 violation;
- report the skipped trades and the win rate with and without the gate (goal: above 75%).
- Also, a wave 4's hard limit is the wave 1 top, never the wave 3 start (owner, 12/06).
- Owner exception (12/11 06:43): the owner may set the stop line at the parent hard limit; then a close below the P14 A only voids the A-B-C (alert, no stand-down).

**Shrinking-waves rule (owner-approved 12/06, Lesson #11):** if wave 3 is shorter than wave 1, expect a SMALL wave 5, often just a marginal new high. Once wave 5 makes any new high and price then breaks wave 4, the impulse is over. Expect the bigger-degree correction, not more upside.
- Case: Micro ① 357.75 → ③ 204.75 → ⑤ ~57 (7437, only 9 points above ③).
- The break of ④ at 7380.50 (7376 on 12/02) started Minute (iv).

**Lesson #14 — When a C is POSSIBLY DONE (owner, 12/08):** don't wait for a perfect inner a-b-c before raising the flag. Call "C possibly done (CANDIDATE)" when all three are true:
1. **Target:** the C low reaches its C end zone (the C targets 1.618 × A down to the W2 0.5 retrace), with C at least 1.0 × A.
2. **Location:** the low is inside an active owner zone.
3. **Reaction:** price leaves the zone with a strong reaction: a 10m close back above the zone top, higher lows, and the first upside triggers firing.

- **What must hold:** the C low. A 10m close below it means C is not done.
- **CONFIRMED** still needs 5 waves up plus the confirm line, and the owner confirms.
- **Then:** apply P14 below before numbering any new wave 1.
- **Case (12/07–12/08):** Minute (ii) C low 7209.50 on the (ii) 0.5 (7210.50), inside zone 7186–7226, between C 1.618 (7235) and 2.0 (7188). Double bottom 7209.75 / 7209.50, close above 7226, then 7273.25 by 12/08 02:00 (+63.75). **Graded 12/09: FAILED** — 10m close 7180.50 < 7190 (12/09 13:30); Minute (ii) kept running to 6990.50 (12/11).

**P14 / Lesson #15 — After a low, label A-B-C before wave 1 (owner, 12/08 15:03 AZ, "make sure we never miss this again"):**
- **Rule:** after any correction or crash low, the first low is **A**, the first bounce high is **B**, the retest low is **C**. **Wave 1 of the new trend starts at C, never at A.** The bigger-degree wave that just ended ends at the first low A. Mirror it for tops.
- **Why:** the first bounce is a fast 3-wave move that gives back most of itself. Counting it as wave 1 puts the count one wave early and every level in the wrong place.
- **Real-time tells:** (1) **main tell:** the first bounce is a sharp 3-wave move, often a spike that reverses near the cash open; (2) a retest makes a **higher low** (C above A); (3) C is about 0.65–1.05 × A, the retest 0.55–0.95 of the bounce; (4) C lands on a level (A's low, a zone edge, a trendline, a fib). B can be 74–130% of A: that only tells the type (zigzag / running / regular / expanded flat).
- **How to label:** A = end of the last leg down; B = first bounce high; C = retest low; wave 1 starts at C. **Must hold = C.** The pattern dies on a 10m close below A.
- **Confirmed by:** 5 waves up from C plus a 10m close above B; the owner confirms.
- **Never:** label A as wave 1; call the bounce wave 1 or wave 3; project wave-3 targets from the bounce; treat the trend as started before confirmation.
- **Risk:** the first bounce is the most tempting move and the least reliable. In 3 of 4 cases C took back 80–95% of it (November: 330.75 points).
- **Pending owner decision:** does the "1-2 or B-C" period (from B until confirmation) count as count-uncertain under Rule C1?

| Case | Data | A: (0) → low | B, % of A | C (× A) | C above A | Depth if counted 1-2 | Type | Crossed B after C |
|---|---|---|---|---|---|---|---|---|
| Apr 2025 | 4h image, back-adjusted | 5494.75 → 4832.00 | 5324.25, 74% | 4868.50 (0.69) | 36.50 | 0.93 | A-B-C, not a flat | ~same day |
| Spring 2026 | 4h image, back-adjusted | 6612.00 → 6347.75 | 6654.00, ~116% | 6483.25 (0.65) | 135.50 | 0.56 | running flat | ~3 trading days |
| Nov 2026 | 10m bars (C on 1h) | 7216.75 → 6898.00 | 7313.25, 130% | 6982.50 (1.04) | 84.50 | 0.80 | expanded flat | ~1.5 days |
| Dec 2026 | 10m bars, gaps | Minute (ii) low 7209.50 (12/07 12:50); owner's Subminute A 7212.25 (12/07 17:00) | 7273.25 (12/08 02:00) | 7212.75 (12/08 09:00) | — | 0.95 | flat (owner chart 15:03) | **FAILED** — kill 12/09 13:30 (close 7180.50 < 7190); inside a still-running Minute (ii) |
| **Dec 11 2026 (LIVE)** | 10m bars | 7273.75 (12/10 07:40) → **6990.50** (12/11 01:20) | **7083.25** (12/11 04:50), **33%** | pending | — | — | — | pending (B 7083.25) |

**P14 live case — 12/11 (owner 12/11 06:05 / 07:10 AZ: "this one should be very similar to those four — teach the two bots what could happen"). CANDIDATE, nothing auto-confirms.**
- **Labels:** A = **6990.50** (12/11 01:20 AZ) = candidate Minute (ii) end · B = **7083.25** (04:50 AZ, stopped at the 7082 zone bottom) · C = retest in progress.
- **What the 4 cases say should happen next (projection):** retest depth 0.55–0.95 of the bounce (92.75) → C zone **7032.25 → 6995.25**; most likely (3 of 4 took back 80–95%) **7009.00 → 6995.25**, around the 0.786 (7010.25). C must stay **above A 6990.50**. Then wave 1 starts at C; confirmed by 5 waves up + a 10m close above **B 7083.25**; the owner confirms.
- **One difference from the 4 cases:** this bounce is small (B ≈ **33%** of the A leg vs **74–130%**). Two ways it can resolve: (1) **B not finished** — the bounce extends higher before C comes; (2) **small-B case** — C comes now in 7009–6995. **Owner's read 12/11 10:06 (Lesson #16):** the rise to 7126.50 was a small a-b-c = red (A) of a bigger B; next red (B) back to ~7008.25 (the C zone), then red (C) ~7164 (EXAMPLES #10).
- **Lines:** 10m close below **A 6990.50** = A-B-C void, Minute (ii) still running (alert, trades allowed — owner 12/11 06:43). 10m close below **6982.50** = count dead, no new trades, P16 stand-down.

**Lesson #16 — A finished smaller a-b-c may be only (A) of a bigger move (owner, 12/11 10:06–10:15 AZ, "teach both bots this lesson right now"):**
- **Rule (every degree):** when a smaller-degree a-b-c finishes, check the degree above before calling the move done.
  1. Does the bigger pattern still need more? (e.g. the P14 C has not come yet; the bounce is too small vs the P14 cases.)
  2. If yes, that a-b-c is only leg **(A)** of the next degree up: expect **(B)** (often back to the P14 C zone / 0.618–0.786 of (A)), then **(C)** (often (C) = (A) or a key fib of the bigger leg).
  3. Report both: "a-b-c done = (A) of a bigger move", with the (B) zone and (C) targets. CANDIDATE; owner confirms.
- **Case (12/11):** (0) 6990.50 → blue a-b-c 7083.25 / 7031.75 / 7126.50 (feed 7128.75) = red (A); red (B) ~7008.25 (P14 C zone 7009–6995); red (C) ~7164 (≈ 0.618 of 7273.75 → 6990.50 = 7165.50). Full write-up: `EXAMPLES.md` #10, `LESSONS.md`.
- **Mistake it fixes:** both bots found or half-found the small zigzag and called it the END (or wave 1). Neither checked that the degree above (the P14 C) was still unfinished.

**Checklist for every call:**
- [ ] What degree is this, and what does the next degree up say?
- [ ] Do the five-wave and three-wave counts pass R1–R6?
- [ ] Is the depth or length in normal proportion (Part 2, and `MEASURED_RATIOS.md`)?
- [ ] Session, news, location and cross-market tags.
- [ ] What would make it wrong? Name the exact kill level.
- [ ] **The bear case:** the best other count, and what would confirm it.
- [ ] Status: CANDIDATE or CONFIRMED, and exactly what price needs to do next.
- [ ] At a C end zone inside an owner zone: does lesson #14 apply? Name the low that must hold.
- [ ] **After any low: P14 — is this the A-B-C or really wave 1? Name A, B, C, the must hold (C) and the line where the pattern dies (A).**
- [ ] **Compare with the 4 P14 cases:** B % of A, retest depth vs 0.55–0.95, and say where C most likely lands.
- [ ] **After any a-b-c completes (Lesson #16): is the degree above finished? If not, this a-b-c is (A) — name the (B) zone and the (C) targets.**

---

## Part 6 — Mindset (from *Visual Guide*, ch. 1 and 4)

- **Analysis and trading are different skills.** Analysis is mastering observation; trading is mastering yourself.
- **Emotion is the enemy.** Owner calls and engine calls get the same scrutiny.
- **Patience:** only a few high-quality setups appear per timeframe each week. Do not force a count.
- **Always carry an alternate count.** Often both counts point the same way. Price action is the only thing that confirms a count.
- **The first bounce after a low is a test, not a trend** (P14). **A finished small a-b-c is not the end until the degree above says so** (Lesson #16).
