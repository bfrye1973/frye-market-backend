# Engine 22 count history (past owner counts)

Moved word for word from `WAVE_RULES.md` old sections 8d, 8, 8c and 8b on 2026-12-08 (rulebook rewrite to principles P1–P13, Count Engine v2 P1). Newest first. **History only:** the live count comes from `services/core/data/engine22/owner-anchors.json` / wave-read-inputs, never from this file. The rules that sat inside these sections are now principles in `WAVE_RULES.md` (see `RULEBOOK_COVERAGE.md`). "Section N" / "8a" etc. below mean the old rulebook numbering; see the "Old section numbers → principles" table at the end of `WAVE_RULES.md`. New entries go on top.

## 8e. Count (Dec 8, 2026, 15:03 AZ — owner chart: "update strategy cards subminute")

On the cards from 2026-12-08T22:03Z; earlier views unchanged. All CANDIDATE; the owner confirms. Rule: P14 "label A-B-C before wave 1" (WAVE_RULES, parallel docs PR). The live count is in owner-anchors.json / wave-read-inputs.

| Degree | Count | Key levels |
|---|---|---|
| Minute | **(ii) ends at the first low 7209.50** (12/07 12:50 AZ) → **(iii) UP CANDIDATE** (unchanged) | (iii) targets from 7209.50 (7665.25 / 7789.25 / 7947.00 / 8121.00 / 8402.75); MUST HOLD = owner invalidation 7190.00; kill 10m close < 6982.50 |
| Subminute | **(A) 7212.25** (12/07 17:00 AZ) · **(B) 7273.25** (12/08 02:00 AZ) · **(C) 7212.75** (12/08 09:00 AZ), all CANDIDATE; **(1) UP** 7212.75 → 7272.25 (12/08 13:00 AZ, 59.50, candidate); **(2) DOWN in motion** (low so far 7250.50 @ 14:30 AZ, then closed 10m bars) | (2) retrace of (1): 0.236 7258.25 / 0.382 7249.50 / 0.5 7242.50 / 0.618 7235.50 / 0.786 7225.50; hard limit 7212.75. Owner drew (2) ≈ 7228 (note). NEXT (3) up = (2) low + 59.50 × 1.0 / 1.272 / 1.618 / 2.0 / 2.618 (from 7250.50: 7310.00 / 7326.25 / 7346.75 / 7369.50 / 7406.25), must exceed 7272.25; owner drew (3) ≈ 7331, (4) ≈ 7303. Completion (P5) for (C): must hold 7212.75, best zone 7242.50–7235.50, deepest 7225.50, break 7272.25; P14 confirm 5 up + 10m close > (B) 7273.25 (owner confirms); pattern dies on a 10m close < 7190.00 (owner 16:43 AZ). Gate: kill 10m close < 7190.00 only (owner invalidation; owner 16:43 AZ), watched from 22:03Z. (C) 7212.75 = display must hold: close below = count void, not a kill. |
| Submicro | **Superseded** by the Subminute A-B-C: "Submicro waves inside Subminute (2) not labelled" | No levels, no kill line (not live for the gate). The Minute (ii) C wave end of #662 rides along unchanged (same leg id). Engines 3/4 shared reader reads the Subminute (2) card instead (`readerRedirect`). |

**Owner 12/08 16:43 AZ "use 7190 current line":** the only line that kills this A-B-C / stops new trades is 10m close < 7190.00. A 10m close below (C) 7212.75 (above 7190.00) = C extending, Subminute count void, owner to set the new (C): not a gate kill (display / P5 must hold only). **INTERIM DEFAULT pending owner** (Sentinel #701): Engines 3/4 LONG expectation at the Subminute (2) levels during the "1-2 or B-C" period.

In code: roles `subminute.a.low`, `subminute.b.high`, `subminute.c.low`, `subminute.w1.high`, `subminute.w2.low` (`runningPoint`, `ownerDrawn`); `submicro.s1.high` / `submicro.s2.low` superseded from 22:03Z. Stages `W2_DOWN_AFTER_W1_UP_AFTER_ABC_CANDIDATE` (Subminute), `SUPERSEDED_BY_SUBMINUTE_ABC` (Submicro).

## 8d. Previous count (Dec 8, 2026 — owner 06:12 AZ: "put next levels to look for in minute 3 up and submicro 1 up in strategy card")

**Owner override 12/08 08:41 AZ (cards from 15:41Z):** "lets make the invalidation zone 7190 not 7209". The 7209.50 line below (Minute MUST HOLD = Submicro 2 hard limit / kill) becomes the **owner invalidation 7190.00**; 7209.50 stays on the cards as the C low (rule-based wave-2 limit). 10m close < 7190.00 = Minute (ii) C not done / count wrong, owner to recount; wick = flag only; 7190.00–7209.50 = C extending (running C low; Submicro 1 / 2 count void until the owner sets the new Submicro 1 start; (iii) targets provisional, measured from 7209.50). Minute kill 6982.50 unchanged.

> Note (2026-12-08 rewrite): "Current" as written at the time; this entry is history now. The live count is in owner-anchors.json / wave-read-inputs.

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

