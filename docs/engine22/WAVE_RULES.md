# Engine 22 Wave Rulebook (Part B)

Source: "Engine 22 — AI Team & Wave Rulebook", Part B, December 2, 2026 (owner: Brian).
**Every bot reads this first. Every new owner rule is added here first, then to the code.**
Research only: Engine 22 never says buy or sell and never gives Engine 6 permission. Nothing goes live without Brian.

## 1. Authority

| Who | Decides |
|---|---|
| Brian (owner) | Every wave label and count change, every merge, setting, alert and cost. Nothing auto-confirms. |
| Navigator (Engine 22 lead) | Logs owner calls, writes assignments, gets reviews, asks to merge. Never changes a label alone. |
| Wave Analyst / scanner | Proposes only: "needs owner confirm". |

## 2. Core Elliott rules (never broken)
- W2 never goes beyond the start of W1.
- W3 is never the shortest of W1, W3, W5. If W3 is shorter than W1, W5 must be shorter than W3.
- W4 never closes into W1 territory (below the W1 high in an up move). A close there = count invalid or a diagonal.
- Zigzag: B stays inside A (never past the start of A). Flat: B may pass the start of A; expanded-flat B is normally 123.6–138.2% of A, up to 161.8%.
- Degrees nest: five waves of one degree make one wave of the next degree up (five Submicro waves = one Micro wave).

## 3. Every corrective leg subdivides (owner rule, Dec 2 2026)
Applies to every W2 and W4, at every degree, and to all three legs: A, B and C.

| Leg | Rule |
|---|---|
| Structure | Zigzag: A = 5 waves, B = a-b-c, C = 5 waves. Flat: A = a-b-c, B = a-b-c, C = 5 waves (owner also reads an inner a-b-c inside C). |
| Inside A | A bounce partway down A is A's inner b. A is not finished until its inner c (or wave 5) completes. |
| Inside B | A dip partway up B is B's inner b — not the start of C. B is not finished until its inner c completes. |
| Inside C | A sharp drop out of B, then a strong bounce back toward the B high, is C's inner b — not "correction over", not W3/W5 starting. C's inner b stays below the B high; while price is under B, C is still in progress. |
| Complete when | That leg's inner pattern is done. For the whole correction, C must also reach about 1.0 × A or more. |
| Always project | Inner c of the active leg = inner a × 1.0 / 1.272 / 1.618 from the inner b. Show where it clusters with the bigger-leg targets. |

**Lesson, Dec 2:** after W4 B 7438.25, the drop to 7393.00 (07:40 AZ) was C's inner a and the bounce to 7437.25 (10:50 AZ, below B) was inner b. Engine 22 wrongly leaned "W4 done, W5 up". That mistake is the reason for this rule.

In the code (A18): `services/core/logic/engine22/legs/buildCorrectionInnerLegsV1.js` publishes `legs.{A,B,C}.inner` on the W2/W4 card and blocks any "leg complete" / "W2/W4 complete" proposal until the rule is met. Method: `WAVE_READ_PLAYBOOK.md`, "Inner legs (A18)".

## 4. One Fibonacci method

| Map | How it is measured | Ratios |
|---|---|---|
| W2 retracement (locked once W2 ends) | W1 high back toward the W1 origin | 0.236 · 0.382 · 0.5 · 0.618 · 0.786 |
| W3 extension (provisional) | W2 low + W1 length × ratio | 0.382 · 0.5 · 0.618 · 1.0 · 1.272 · 1.618 · 2.0 |
| W4 retracement | W3 high back toward the W3 start | 0.236 · 0.382 (primary), 0.5 (secondary); nothing past the W1 high |
| C targets | B ± A length × ratio | 1.0 · 1.272 · 1.618 · 2.0 |
| Inner c | Inner b ± inner a length × ratio | 1.0 · 1.272 · 1.618 |

- Same ratios at every degree. Round every level to 0.25: `round(value / 0.25) × 0.25`.
- Fast degrees: Submicro primary 0.236 / 0.382 / 0.5; Micro primary 0.382 / 0.5 / 0.618.
- A level turns green (TOUCHED) only when a closed bar reaches it; levels already passed during W2 stay green.

### 4a. One list for every correction (owner standard, Dec 3 2026 16:29 AZ)
Applies always, at every degree, to every W2 and W4 (cards and `fibLevels` from 2026-12-03T23:29Z; earlier views unchanged).
- Other engines read **one list**: the retracement of the prior impulse wave (W1 for a W2, W3 for a W4) at 0.236 / 0.382 / 0.5 / 0.618 / 0.786, plus the **hard limit** (W2: the W1 start; W4: the W4 floor).
- **W4 hard limit = the W1 TOP** (owner, Dec 6 2026 15:19 AZ), never the W3 start. When the owner accepts an overlap that already went below the W1 top, the W4 **floor / kill = the C low**: a 10m close below it = count dead, owner recounts. Retrace rows below the floor are shown as "below the C low: count dead", not WATCH; C targets below the floor are "not valid" and are never offered as next levels.
- C targets (B − A × 1.0 / 1.272 / 1.618 / 2.0) are **not a second list**. Once B is in force, each C target only tags the nearest retracement level within **3.00 pts**: "C confirms (1.272 × A at 7372.50)". In `fibLevels` every level carries `cConfirms: {ratio, price}` or `null`.
- Example, Submicro (2) of (1) 7318.00 → 7432.00, A 7392.75, B 7422.50:

| Retrace | Level | |
|---|---|---|
| 0.236 | 7405.00 | |
| 0.382 | 7388.50 | |
| 0.5 | 7375.00 | C confirms (1.272 × A at 7372.50) |
| 0.618 | 7361.50 | C confirms (1.618 × A at 7359.00) |
| 0.786 | 7342.50 | C confirms (2.0 × A at 7344.00) — by the 3.00-pt rule; the owner's example left this row blank (owner to confirm) |

Hard limit 7318.00.

## 5. Data and timing
- Pivots use wick extremes at every degree.
- Touches, kill rules and transitions use closed 10-minute bars only. No lookahead.
- Point in time: a new count shows only from its publish time; Replay of earlier times never changes.
- Contract roll ESZ6 → ESH7 (Dec 11–18): anchors carry their contract; never mix contracts without an adjustment.

## 6. Kill rules and transitions
- Every live count has an armed kill rule (a 10-minute close past a level) and a pre-set alternate.
- When a kill rule fires, the card shows "ALTERNATE PROPOSED, needs owner confirm"; Brian confirms or rejects. Nothing auto-confirms.
- A W3-end or W4-end proposal is never made until the leg's inner pattern is complete (section 3).
- Pushover alerts stay off until Brian turns them on in Render.
- Phone priority (owner, Dec 6 2026): ENGINE22_ALERT_PRIORITY (unset = Pushover default, as before; 2 = Emergency, repeats every ENGINE22_ALERT_RETRY_SEC (60, min 30) until acknowledged or ENGINE22_ALERT_EXPIRE_SEC (3600, max 10800)). One log line per send: `[engine22 alert] SENT|FAILED|SKIPPED <id> priority=<p> receipt=<r>`. A count-broken alert lists the degree's kill line, hard limit and levels (C tags on their level), or "none published". ENGINE22_ALERT_TEST_ONCE=YES sends one TEST alert on boot, once per AZ day.

## 6a. RULE C1: Count Uncertain = No New Trades (owner, Dec 7 2026, 08:10 AZ)
1. If any live owner count, at any degree, has a 10m close past its kill line, the Engine 22 status is **KILLED**. "Wave extending" kills count too. Kill rules on retired or replaced counts never count.
2. If Engine 22 data is missing or stale, the status is **UNKNOWN**.
3. While the status is KILLED or UNKNOWN, **no new trades are opened, long or short**. Scale-ins count as new trades. Open trades keep their own stops, targets, breakeven and profit lock.
4. The status goes back to **OK** only when the owner confirms a new count, with its kill line, for every dead degree. There is no timer. When the block starts, a phone alert says "NO NEW TRADES – recount needed", and reminders follow.
5. Engine 22 can take permission away. It never gives permission. If its data is missing or stale, the answer is to stand down.
6. Every skipped trade is logged with the result it would have had. The weekly report shows the win rate with the gate and without it, using every approval. Goal: above 75%, on paper trades for now.
7. Phase 2: an outside shock (a hard Bitcoin move, confirmed by VIX or NQ) means **everything stands down**. The threshold comes from the Engine 28 Bitcoin-vs-broken-count study.
8. Contract roll: the block holds until the owner re-registers the count in the new contract's prices.
- Why: a dead count means we don't know the count, and not knowing is never a reason to trade ("let the market commit to you"). Case: on 12/06 the kill fired at 18:00 AZ, and at 21:35 a paper SHORT opened at 7279, aimed into the C-end zone (Lessons Learned #13).
- Design (agreed with Engine 28 / Atlas): Engine 22 publishes one status (OK / KILLED / UNKNOWN), with the reason, degree, kill line and kill time. Engine 6 adds a final COUNT_UNCERTAIN check with an off switch; with the switch off, the output is byte-identical. The check does not go in Engine 8 or 7B. Building it needs the owner's "build the count gate".

## 6b. Wave-end CANDIDATE + phone alert (owner, Dec 7 2026, 13:03 AZ: "build the wave end alert")
Applies to the Minute (ii) C card (Submicro card, `waveEnd.scope` `MINUTE_W2_C`), from 2026-12-07T20:03Z; earlier views unchanged.
- **Running C low:** the owner C-low point, then every closed 10m bar after the owner bar that prints a lower low. A step exists only from its bar close (never backdated); steps persist in the touch store.
- **Touches:** a C-ladder or Minute (ii) retrace level the running low reached is TOUCHED, `touchedAt` = the close of the first bar that reached it (`touchBarStartUtc` = its start). A stored closed-bar touch (every A8 ladder) is visible only from its bar close, never from the bar start (Sentinel #662).
- **CANDIDATE:** the running low is within 3.00 pts of a C-ladder or Minute (ii) retrace level, and C >= 1.0 x A. Publish time = the close of the bar that made it true (never before 20:03Z). A lower low in the same band updates price and publish time; a new rung updates the level; a low more than 3.00 pts from every level = DEVELOPING (last candidate kept). It is a siren, not a "(ii) complete" call: the inner a-b-c is not checked and the owner confirms. Never CONFIRMED automatically.
- **KILLED:** a 10m close below 6982.50 (stored, never reverts).
- **Zone:** Engine 26 / owner zones are not reachable where the card is built, so `zoneConfluence` is null (shape `{zoneId, low, high, midline, distanceToMid}` when a caller passes zones).
- **Phone:** one Pushover `WAVE_END_CANDIDATE` alert when the candidate first appears and one per new rung (dedupe per level), at most one per `PUSHOVER_MIN_INTERVAL_SEC`, behind `ENGINE22_TRANSITION_ALERTS_ENABLED`. Dedupe key = scope + C-leg identity (B + owner C-low point) + level, so a re-anchored leg alerts again. A rung that is skipped by the minimum interval and then passed by a lower rung before the next snapshot is not sent (acceptable for a siren; the card always shows the current rung). Priority follows `ENGINE22_ALERT_PRIORITY` like every Engine 22 alert (owner question pending). Text: "ES Engine 22: Minute (ii) C end CANDIDATE 7209.50 at (ii) 0.5 (7210.50), zone not checked. Confirm >7319.75 (5 waves up), kill <6982.50. Owner confirms. Research only."

## 7. Confluence rule (owner, Dec 1 2026)
When a wave Fib level sits within 3.00 points of an active Engine 26 zone midline, and price comes within 3.00 points of that cluster, flag HIGH CONFLUENCE: the wave is likely to finish near there. Logged every time so the Scorer can measure the hit rate. Not a probability until calibrated. Example: Submicro W3 0.618 at 7430.75 vs zone midline 7432.75; W3 topped at 7428.25.

## 8d. Current count (Dec 8, 2026 — owner 06:12 AZ: "put next levels to look for in minute 3 up and submicro 1 up in strategy card")

On the cards from 2026-12-08T13:12Z; earlier views unchanged. All CANDIDATE; the owner confirms. Section 8 (Dec 7) stays the history of the (ii) DOWN view.
- **Owner rule (Dec 8): a wave in motion shows only its own fibs.** The Submicro card lists only the Submicro 2 retracement + its hard limit; the next wave's targets are one "NEXT" row.

| Degree | Count | Key levels |
|---|---|---|
| Minute | **(ii) C end CANDIDATE 7209.50** (12/07 12:50 AZ; (ii) 0.5 = 7210.50) → **(iii) UP CANDIDATE** | Main list = (iii) targets from 7209.50 = (i) 455.75 × 1.0 7665.25 / 1.272 7789.25 / 1.618 7947.00 / 2.0 8121.00 / 2.618 8402.75. Hurdles: 7319.75 (confirm (ii) done: 5 up + 10m close above), 7433.50 (B), 7438.25 ((i) top, (iii) must exceed). **MUST HOLD 7209.50**: a 10m close below = C not done → 7188.00 (C 2.0) / 7156.50 ((ii) 0.618); not a kill. **Kill** 10m close < 6982.50 (owner recounts). (ii) retrace 7330.75 / 7264.25 / 7210.50 / 7156.50 / 7080.00 only as a small backstop line, hard limit 6982.50. |
| Submicro | **Submicro 1 UP (candidate)** 7209.50 → 7273.25 (12/08 02:00 AZ, 63.75); **Submicro 2 DOWN in motion** | Submicro 2 retrace: 0.236 7258.25 / 0.382 7249.00 / 0.5 7241.50 / 0.618 7233.75 / 0.786 7223.25; **HARD LIMIT 7209.50** (10m close below = Submicro 1 broken, (ii) C not done → 7188.00 / 7156.50). Low so far 7244.75 (03:50 AZ, owner point), stepped down by closed 10m bars after it (touchedAt = bar close, never backdated). **NEXT: Submicro 3 up** = Submicro 2 low + 63.75 × 1.0 / 1.272 / 1.618 / 2.0 / 2.618 (from 7244.75: 7308.50 / 7325.75 / 7348.00 / 7372.25 / 7411.75), recomputed from the running low; must exceed 7273.25. Bounce overlaps: could be an a-b-c. |

**The 7209.50 line (Minute MUST HOLD = Submicro 2 hard limit), one rule for both cards** (Sentinel #681; closed 10m bars that start at or after the C-low bar close; each event shown only from its bar close, stored, never reverts):
- **Wick below, close at or above:** flag "hard limit breached by wick" on both cards (Submicro status `HARD_LIMIT_BREACHED_BY_WICK`, Minute status `CANDIDATE_HARD_LIMIT_BREACHED_BY_WICK`, `mustHold.status` `BREACHED_BY_WICK`); the Submicro 3 targets are hidden. The (iii) targets stay, flagged.
- **10m close below:** Minute (ii) C not done: `mustHold.status` `BROKEN` with the bar close time, headline "MINUTE (ii) C NOT DONE — C running (low so far X)", (iii) targets not valid until a new C low (moved to `invalidLevels`). Submicro: headline "SUBMICRO 1 BROKEN — Minute (ii) C not done (low so far X)", `killRule.firedAtUtc`, no Submicro 3 targets.
- The Minute kill line (10m close < 6982.50) and the Rule C1 gate reading are unchanged.
- If neither the bars nor the touch store hold the 12:50 AZ bar, the (ii) C wave end uses the owner anchor 7209.50 for that bar, labelled `OWNER_C_LOW_ANCHOR` (never as a completed bar) and not written to the store.

The Minute (ii) C wave end of section 6b stays as published (scope `MINUTE_W2_C`, CANDIDATE 7209.50, same leg id, so no second phone alert). In code: roles `minute.w2.c.low`, `submicro.s1.high`, `submicro.s2.low` (`runningPoint`); stages `W3_UP_CANDIDATE_AFTER_W2_C_END` (Minute), `W2_DOWN_AFTER_W1_UP_CANDIDATE` (Submicro); 2.618 uses the same rule as the Fib engine (low + length × ratio, rounded to 0.25).

## 8. Previous count (Dec 7, 2026 — owner degree shift, 08:18–08:34 AZ; lines approved 08:46 AZ)

On the cards from 2026-12-07T15:32Z; earlier views unchanged. Master Sheet Minute History rows 34-36. The Minute (iv) count (8c) was killed 12/06 18:00 AZ and is retired (no "(iv)" / "(v)" wording from 15:32Z). All CANDIDATE unless stated.

| Degree | Count | Key levels |
|---|---|---|
| Minor | **Minor 1** 6899 → 7314.25 (11/23 08:30), **Minor 2** 6982.50 (11/25 07:00, wick; 6983.75 until 16:04Z) = the old Minute (i)/(ii) moved up a degree (names = Navigator default 08:46 AZ; owner may rename) | Owner 09:04 AZ: everything uses 6982.50 (= Minute (0) = (ii) hard limit) |
| Minute | **(i)** 6982.50 (11/25 07:00, wick) → 7438.25 (12/02 10:00) = 455.75; **(ii) DOWN — CANDIDATE**: A 7315.50 (12/03 05:30), B 7433.50 (12/03 10:30, 96% of A, pattern not named), C falling (low so far 7241.25 @ 12/07 07:30, owner point, not a wave end) | One list (retrace of (i)): 0.236 7330.75 (touched by A) / 0.382 7264.25 (touched by C) / 0.5 7210.50 / 0.618 7156.50 / 0.786 7080.00; no C tag within 3.00 pts. **HARD LIMIT 6982.50** (wave 2 never below the wave 1 start). PROPOSED from 15:32Z, owner-approved from 15:46Z (08:46 AZ): **kill** 10m close < 6982.50 (count dead, owner recounts); **confirm** 5 waves up + 10m close > 7319.75. On the cards only; not in the A11 transition engine. |
| Micro (inside Minute (i)) | ① 7340.50, ② 7223.50, ③ 7428.25, ④ 7380.50, ⑤ **7438.25** @ 12/02 10:00 = Minute (i) end | ① start 6982.50 from 16:04Z (owner 09:04 AZ; 6983.75 before): ① 358.00; ③ 204.75 < ① 358.00, so ⑤ < ③ (⑤ 57.75) holds |
| Submicro card | = **every C fib of Minute (ii) C** (owner: "keep same ABC levels, put ALL the fib levels for C down"): B 7433.50 − A 122.75 × 0.618 7357.75 / 1.0 7310.75 / 1.272 7277.25 (passed) / **1.618 7235.00 (next)** / 2.0 7188.00 / 2.618 7112.25; all live | waveEnd DEVELOPING until 20:03Z; from then CANDIDATE when the running C low is within 3.00 pts of a C-ladder / (ii) retrace level (section 6b; owner confirms); hard limit 6982.50. Engines 3/4 may read a LONG setup at the C end zone (7235 / 7210): owner OK 08:46 AZ. |

In code: roles `minute.w2.a.low`, `minute.w2.b.high` (optional `correctionType`; `legLowSoFar`), `minor.w1.high`, `minor.w2.low`; stages `W2_DOWN_CANDIDATE` (Minute), `W5_COMPLETE_PARENT_W1_END` (Micro), `PARENT_W2_C_TARGETS` (Submicro), `MINOR_1_2_DEGREE_SHIFT` (Minor).

## 8c. Previous count (Dec 6, 2026 — owner recount, 13:26 / 14:01 AZ; killed 12/06 18:00 AZ, retired from 2026-12-07T15:32Z, history)

On the cards from 2026-12-06T21:01Z; earlier views unchanged. **Owner corrections 15:39 AZ (cards from 22:39Z; Minute History rows 25-27): (0) 6899 @ 11/20 14:00; (ii) 6983.75 @ 11/25 07:00 (= Micro ① start); (iii) = Micro ⑤ 7437.25 @ 12/02 10:00 → (iii) 453.50; (iv) table 0.236 7330.25 (touched) / 0.382 7264.00 / 0.5 7210.50 / 0.618 7157.00 / 0.786 7080.75 (below the C low: count dead); A 121.75; C targets 7311.75 / 7278.75 (C confirms 1.272 × A at the C low) / 7236.50 / 7190.00 (last two not valid); (v) 7535.25 / 7611.50 / 7694.00; bear-case line 6983.75. The numbers in the table below are the 21:01Z values.** Master Sheet: Minute History rows 19-23, Micro History rows 33-38. All CANDIDATE unless stated.

| Degree | Count | Key levels |
|---|---|---|
| Minor | 1 up in progress from 6899 (= Minute i–v); now inside Minute (iv) | — |
| Minute | (i) 6899 → 7314.25 (11/23 08:30); (ii) 6982.75 (11/25 07:30); (iii) 6982.75 → **7437** (12/02 06:30; feed 7438.25; owner time 06:30 vs 10:30 **pending**); **(iv) DOWN = regular flat**: A 7315.50 (12/03 05:30), B 7433.50 (12/03 10:30, 97% of A), C 7278.75 (12/04 13:00; feed 7278.25 @ 13:20) = **(iv) end CANDIDATE** (C = 1.27 × A); next **(v) UP** | (iv) one list (retrace of (iii), 454.25): 0.236 7329.75 / 0.382 7263.50 / 0.5 7210.00 / 0.618 7156.25 / 0.786 7080.00 (no C tags within 3.00 pts); ~~hard limit 6982.75~~ (wrong; owner 15:19 AZ). From 22:19Z: hard limit = (i) top 7314.25, already passed by 35.50 (owner-accepted overlap) → **floor / kill = C low 7278.75: a 10m close below = count dead, owner recounts**. 0.382-0.786 are below the C low (count dead). Confirms on a 10m close > 7433.50. 7210 / 6982.75 only as bear-case confirm levels. R2 overlap with the (i) high 7314.25: owner accepted, flagged, not blocking. (v) from 7278.75 (provisional): 7535.25 ((i) × 0.618) / 7611.25 ((i) start → (iii) end × 0.618) / 7694.00 ((i) × 1.0). |
| Micro (inside Minute iii, red = what happened) | ① 7340.50 (11/27 ~01:50), ② 7223.50 (11/27 08:00), ③ 7428.25 (12/01 13:45), ④ 7380.50 (12/02 00:10, above the ① high), ⑤ 7437 (12/02 06:30) = Minute (iii) end | ③ 204.75 < ① 357.75, ⑤ 56.50 < ③. Micro waves inside (iv) not labelled by the owner. |
| Submicro card | = the **C TARGETS** of Minute (iv)'s C leg (owner 14:01 AZ): B 7433.50 − A 121.50 × 1.0 7312.00 / 1.272 7279.00 (**HIT**: C low 7278.75) / 1.618 7237.00 / 2.0 7190.50 | From 22:19Z: 1.618 / 2.0 below the floor (not valid); floor / kill 7278.75 = count dead; confirm as Minute (iv). |

Retired from 21:01Z (kept as history): black Micro ③ 7438.25 / ④ 7318 / ⑤ UP from 7318 (cap 7532.75, end zone 7508.25-7532.75, kill 7315.50); Submicro (1) 7318 → 7432, (2) 7394.25 and the (2) zigzag ABC A 7392.75 / B 7422.50 (kill 7318). In code: anchor roles `minute.w3.high`, `minute.w4.a.low`, `minute.w4.b.high`, `minute.w4.c.low`, `micro.w5.high`; `retiredRoles` ends `submicro.w1.low/high`. The Minute (iv) kill / confirm lines are on the cards, not yet in the A11 transition engine (it watches Micro / Submicro only).

## 8b. Previous count (Dec 3, 2026, 15:44 AZ — owner degree recount; retired from 2026-12-06T21:01Z, history)

Degree ladder (owner): Primary > Intermediate > Minor > Minute > Micro > Submicro. Five waves of one degree make one wave of the next. Chart colours: Primary black (large circled), Intermediate blue (parentheses), Minor cyan (1-5), Minute red (i-v), Micro black (small circled), Submicro lime. Subminute is not in the ladder (owner to confirm). On the cards from 2026-12-03T22:44Z; earlier views unchanged.

| Degree | Count | Key levels |
|---|---|---|
| Primary | W4 6899 done, W5 up | unchanged |
| Intermediate | (1) up from 6899 | unchanged |
| Minor | 1 up in progress from 6899 (= Minute i–v) | — |
| Minute | (i) 6899 → 7314.25 (11/23 08:30); (ii) 6982.75 (11/25 07:30); (iii) up | (iii) ends where Micro ⑤ ends |
| Micro (inside Minute iii) | ① 7340.50 (11/27 ~01:50), ② 7223.50 (11/27 08:00), ③ 7438.25 (12/02 06:30), ④ 7318.00 (12/03 05:15; feed wick 7315.50 @ 05:50; dipped below the ① high 7340.50), ⑤ up | ③ 214.75 < ① 357.75 → ⑤ shorter than ③: cap below 7532.75. Where ⑤ ends (from 7318, Fib engine): ③ × 0.618 7450.75 / ③ × 1.0 7532.75 (= cap) / ① × 0.618 7539.00 (above the cap). Likely end zone: Submicro (3) 1.0 7508.25 up to the cap (as built from (2) 7394.25; re-measured once Submicro (3) starts). Kill: 10m close below 7315.50. |
| Submicro (inside Micro ⑤) | (1) 7318.00 → 7432.00 (12/03 11:00); **(2) DOWN — zigzag ABC, C in progress** (owner 16:19 AZ, cards from 23:19Z): A 7432.00 → 7392.75 (12:30; feed 10m low 7394.25 @ 12:40), B 7422.50 (14:00; feed 7422.25 @ 14:20) | C = B − A (39.25) × 1.0 7383.25 / 1.272 7372.50 / 1.618 7359.00 / 2.0 7344.00; (2) retracement of (1): 0.382 7388.50 / 0.5 7375.00 / 0.618 7361.50. (2) must hold above 7318.00 (kill: 10m close below 7318.00 → owner recount); early warning: 10m close below 7359.00. (2) complete only when C's inner a-b-c is done and C ≥ ~1.0 × A (owner confirms); then (3) = C low + 114.00 × 0.382 … 2.0, flagged at/above 7532.75. 22:44Z–23:19Z the card showed (3) from (2) 7394.25 (history). |

Retired from 22:44Z (kept as history): the Submicro W1-W5 / DIAGONAL / W5 inner count (its pivots are Micro ①-④), Micro W1 6899 → 7314.25 / W2 6982.75 and Minor W1/W2 (now Minute (i)/(ii)). The 8a inner retrace no longer publishes for Submicro (module kept).

## 8a. W5 inner retrace (owner, Dec 3 2026)
Inside an active W5, the next inner wave's retracement is published once the inner leg has a point: inner 2 = retracement of inner 1 (0.236 / 0.382 / 0.5 / 0.618 / 0.786, same Fib method and rounding), hard limit = the W5 kill line; inner 4 = retracement of inner 3, hard limit = the inner-1 high (DIAGONAL: the inner-2 low). Owner inner-wave anchors override the engine's AUTO pivot. Levels turn TOUCHED on a closed 10m wick, BROKEN on a closed 10m close through. Statuses: RETRACE_ZONE_ACTIVE (closed bar into 0.382-0.618), COMPLETE_PROPOSED (inner a-b-c done + reversal test met; owner decides). After inner 2: inner-3 targets = inner-2 low + inner-1 length × 1.0 / 1.618 / 2.0 / 2.618. Research only; never buy/sell wording, never Engine 6 permission.

## 9. Records
- Master Google Sheet History tabs are append-only; every owner call gets a row.
- Repo: `docs/engine22/WAVE_RULES.md` (this rulebook), `OWNER_DECISIONS.md`, `STATE.md`, `WAVE_READ_PLAYBOOK.md`.
- No secrets, account data or raw market data on GitHub.
