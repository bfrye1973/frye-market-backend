# Engine 22 — Count Engine v2 and bot redesign (DESIGN, for owner approval)

**Status:** DESIGN ONLY. Nothing here is built. Sentinel reviews it, the owner approves it, then it is built in phases.
**Owner:** Brian · **Author:** Navigator (Engine 22 lead) · **Date:** 2026-12-08
**Why (owner, 12/08 07:00 AZ):** "you just keep giving band-aid fix rules over and over, which is not the true long-term fix to really help these bots learn efficiently and understand the system."

Research only. Engine 22 never says buy or sell and never gives Engine 6 permission. Every wave label stays the owner's call.

---

## 1. The problem, with evidence

The owner is right: we fix symptoms one at a time. The same pattern shows up in four places.

| Where | What happens today | Evidence (Nov 28 – Dec 8) |
|---|---|---|
| **Card code** | Every owner recount gets its own hand-written builder, its own stage names and its own anchor roles. | `buildOwnerNov29LowerDegreeResearchV1.js` alone has 28 stage constants, plus count-specific builders for each recount (RC-1203, RC-1206 `buildMinuteW4Recount1206V1`, RC-1207 `buildMinuteW2Recount1207V1`, 12/08 `minuteIiiSubmicro2V1.js`). 37 commits to Engine 22 logic in 10 days. |
| **Anchor roles** | Role names are invented per count, so the same idea has several names. | 33 card roles in `owner-anchors.json`, e.g. `submicro.w1.high` and `submicro.s1.high`, `minute.w2.low` and `minute.w2.c.low`. |
| **Bot prompts** | Each of the 3 wave bots carries hand-typed counts, prices, retired counts and lessons. I rewrite all 3 by hand after every recount. | 8+ prompt rewrites. Prompts went stale (C low 7241.25 kept after price went lower). Lessons are a growing list (14 so far). |
| **Rules** | Rules are spread across the rulebook, the playbook, the prompts, the Learner Handbook and the Sheet. The rulebook also holds the current count (section 8), so it changes every day. | WAVE_RULES.md sections 8, 8a, 8b, 8c are counts, not rules. Lessons #2/#4/#6 and the 12/08 lesson are the same idea ("when is a wave complete") written four different ways. |

**Result:** the bots, the cards and the rulebook can disagree; a lesson only helps the one wave it was written for; and every recount costs a new PR, a new review and a new prompt edit.

## 2. The idea in one line

**Rules are written once as general principles. The count is data. One engine applies the rules to the count for every degree. Bots and cards only read what that engine publishes.**

```
 OWNER                     RULES (docs)              COUNT (data)
   │ labels waves            WAVE_RULES.md             count tree (owner-anchors v2)
   │ approves rules          general principles        every degree, every wave point
   ▼                         no counts, no prices      versioned, point in time
 ┌──────────────────────────────────────────────────────────────┐
 │  COUNT ENGINE v2 (one generic module, code)                   │
 │  for every degree, on every closed 10m bar:                   │
 │  active wave · fib map · hard limit · completion levels ·     │
 │  kill/confirm lines + status · running extreme · touches ·    │
 │  wave-end CANDIDATE · count-gate status                       │
 └──────────────────────────────────────────────────────────────┘
        │ one published object per degree (engine22.degreeCard.v2)
        ├── Strategy cards (dashboard)
        ├── wave-read-inputs (bots)
        ├── Count gate (Rule C1) → Engine 6
        ├── Phone alerts
        └── Engines 3 / 4 shared reader
```

## 3. Layer 1 — Rules: principles only

WAVE_RULES.md is rewritten as a short set of general principles that apply to **every degree, every wave, up or down**. It holds no current count and no prices (the count moves to data, section 4). Each principle has an ID that bots, the Learner and the code cite.

| ID | Principle (summary; full text in the rewritten rulebook) |
|---|---|
| P1 | **Core rules** (never broken): W2 never past the W1 start; W3 never the shortest; W4 never closes into W1; zigzag/flat B limits; five waves of one degree = one wave of the next. A break = owner recounts; never "diagonal" without every diagonal check plus the owner. |
| P2 | **Structure:** impulses subdivide 5; every corrective leg (A, B, C) subdivides. |
| P3 | **One Fibonacci method** for all degrees: corrections = one retrace list of the prior impulse (0.236–0.786) + hard limit; impulses = extension of wave 1 from the end of wave 2; C targets only tag a retrace level within 3.00 pts. Round to 0.25. |
| P4 | **Wave lifecycle:** every wave end is CANDIDATE → CONFIRMED (owner) or KILLED. Nothing auto-confirms. The bear case is always stated first. |
| P5 | **Completion levels** (owner, 12/08). For **any** wave that may have ended, publish four levels: (1) **must hold** = the ended wave's extreme; (2) **best confirmation zone** = 0.5–0.618 retrace of the first move away from it; (3) **deepest still OK** = 0.786; (4) **break that confirms** = the extreme of that first move. Why: the first move away is wave 1 (or A) of the next leg, the pullback is wave 2 (or B), and wave 2 can never pass the start of wave 1. Full confirmation = that degree's confirm line, owner confirms. |
| P6 | **When a wave end is POSSIBLY DONE (CANDIDATE):** price reached its target zone (P3) at an owner zone, then left the zone with a strong reaction (10m close back through the zone edge, then higher lows / lower highs). Replaces lessons #2, #4, #6 and 12/08 #14 with one rule. |
| P7 | **Minimum depth:** W2 ≥ 0.382 of W1; W4 ≥ 0.236 of W3 (main 0.382); C ≥ 1.0 × A for a complete correction. |
| P8 | **Higher degree leads.** Hard limits: W2 = W1 start; W4 = W1 top. Shrinking waves (3 < 1) mean a small 5; a new high then a break of 4 ends the impulse. |
| P9 | **Kill and confirm lines:** every live count at every degree has one kill line (10m close) and one confirm condition. |
| P10 | **Rule C1:** a killed count or missing/stale data = no new trades until the owner recounts. Engine 22 only removes permission. |
| P11 | **Confluence:** a fib level within 3.00 of a zone midline, with price within 3.00, = HIGH CONFLUENCE (flag, not calibrated). |
| P12 | **Data and timing:** wick extremes for pivots; closed 10m bars for every touch, kill and confirm; point in time; no lookahead; contract guard. |

**Lessons stop being instructions.** The Lessons Learned tab stays as evidence (what happened, why). Each lesson is linked to the principle it changed. A new lesson either changes a principle (owner approves the wording) or is a case study. Bots read principles, never the lesson list.

## 4. Layer 2 — The count is data (count tree)

`owner-anchors.json` keeps its point-in-time slices (`publishFromUtc`, `supersededFromUtc`) but gets one generic shape instead of invented roles:

```json
{ "degree": "minute", "wave": "2", "leg": "C", "end": "low",
  "price": 7209.50, "dateAz": "2026-12-07", "timeAz": "12:50",
  "status": "CANDIDATE", "publishFromUtc": "2026-12-08T13:12:00Z" }
```

- **Generic address** `<degree>.<wave>[.<leg>].<end>`: waves `0–5` for impulses, legs `A/B/C` (and `W/X/Y`) for corrections. Examples: `minute.1.high`, `minute.2.C.low`, `submicro.1.high`, `submicro.2.low`. No more `s1` vs `w1`.
- **Parent link:** each degree's count points to the wave of the parent degree it sits inside (Submicro 1-2-3 sits inside Minute (iii)). The engine checks nesting (P1: five waves = one wave up).
- **Status per point:** RUNNING (extreme still moving), CANDIDATE, CONFIRMED, KILLED, RETIRED.
- **Owner overrides only where the owner gave one:** a kill line, a confirm line or a level the owner typed wins over the computed one, and is shown as an owner value.
- **A recount is a data edit**, done by the Recorder from the owner's words, reviewed, and appended to the Sheet. No new code, no new stage names.
- **Migration:** a converter maps every existing role to the generic address (one table, tested), so history and Replay keep working.

## 5. Layer 3 — Count Engine v2 (one generic module)

One module, `services/core/logic/engine22/countEngine/`, replaces the per-count builders. Input: the count tree as of time T, closed 10m bars up to T, the active owner zone (passed in), and the touch store. Output: one object per degree, `engine22.degreeCard.v2`.

**What it computes for every degree, by rule (no per-count code):**

| Field | Rule | Principle |
|---|---|---|
| `activeWave`, `direction`, `pattern` | from the last points in the count tree | P2 |
| `fibMap` | correction → one retrace list + hard limit (+ C tags); impulse → extension of wave 1 from the wave 2 end; wave 5 → its own projections and cap | P3, P8 |
| `runningExtreme` | the extreme of a RUNNING point, stepped by closed 10m bars (as #662 does today for one card) | P12 |
| `touches` | a level is TOUCHED at the close of the first closed bar that reached it | P12 |
| `completionLevels` | for the latest wave end at this degree: must hold / best zone / deepest OK / break that confirms, each with a status (WATCH, HOLDING, TOUCHED, BROKEN, CONFIRMED) | P5 |
| `waveEnd` | DEVELOPING / CANDIDATE (P6 test) / CONFIRMED (owner only) / KILLED | P4, P6 |
| `minimumDepth` | met / not met | P7 |
| `killLine`, `confirmLine` + status | computed from the rules unless the owner set one | P9 |
| `ruleChecks` | each core rule PASS/FAIL with the prices; any FAIL = "owner to recount" | P1 |
| `confluence` | fib levels within 3.00 of the zone midline | P11 |
| `bearCase` | the best alternate count and its confirm/kill prices, from the scanner | P4 |
| `countGate` | OK / KILLED / UNKNOWN for the whole tree (the #672 contract, now fed by this module) | P10 |

**Guarantees:** point in time (an older T always returns the older answer); closed bars only; results persisted so a restart never re-alerts; one schema for every degree; fails closed (missing data → UNKNOWN, never a guess).

**Everything reads the same object:**
- Dashboard cards: one generic card layout renders any degree card (no layout per stage).
- `wave-read-inputs`: carries every degree card in full; this is the bots' only source of numbers.
- Count gate (#672) and Engine 6 check (#673): read `countGate` from it.
- Alerts: fire on status changes in it (must hold BROKEN, break that confirms CONFIRMED, waveEnd CANDIDATE, kill fired). One alert id per change, persisted.
- Engines 3/4 shared reader: reads the degree card; Engine 6 output stays byte-identical.

## 6. Layer 4 — Bots that read, not remember

**Wave bots (RTH :07, RTH :37, overnight).** One fixed prompt, about 30 lines, that never contains a count, a price or a lesson:
1. Read WAVE_RULES.md (principles P1–P12).
2. Fetch wave-read-inputs; read every degree card.
3. Draw and look at the chart.
4. Write the read in the template: for each live degree, the active wave, the fib map touched/watch, the **completion levels and their status**, kill/confirm, the bear case first, and what changed. Every claim cites a field or a principle ID.
5. Never compute a level that the engine publishes; if a field is missing, say so.

When the owner recounts, the bots need **no edit**: the next read already uses the new count.

**Learner.** Grades each wave-end call against the engine's published completion levels (held / broken / confirmed, and when). When the same miss repeats, it proposes a **change to a principle** with the evidence; the owner says yes or no. It never adds lines to bot prompts.

**All managers (BOT_STANDARD.md).** A one-page standard, linked from CLAUDE.md, so every engine team builds bots the same way: rules in one rulebook as principles; numbers computed in code and published; short fixed prompts; learners propose principle changes. "If you are about to hand-edit a bot prompt to add a rule or a count, stop: change the rulebook or the code."

## 7. Build plan (each phase: own PR, CI, Sentinel, owner merge)

| Phase | What | Changes live behaviour? |
|---|---|---|
| P0 | This design: Sentinel review, owner approval | No |
| P1 | Rulebook rewrite to principles P1–P12; counts move out of WAVE_RULES.md into the count file and the Sheet; BOT_STANDARD.md + one line in CLAUDE.md | No (docs) |
| P2 | Count tree schema + converter from today's anchors; parity test that every current card still gets the same points | No |
| P3 | Count Engine v2 in **shadow**: publishes `degreeCard.v2` next to today's cards; parity report against today's cards for the live count and Replays of the 12/03, 12/06, 12/07 and 12/08 counts | No (shadow) |
| P4 | Switch consumers to v2: generic dashboard card, wave-read-inputs, count gate, alerts, Engines 3/4 reader. Engine 6 byte-identical. **Chart preview to the owner first.** | Yes — owner merge + chart preview |
| P5 | Replace the 3 wave-bot prompts and the Learner prompt with the fixed versions | Yes — owner OK |
| P6 | Retire the per-count builders and old roles after two weeks of clean parity | Cleanup |

Until P4/P5 are live, the current bots and cards stay as they are, and no new one-off rules or prompt patches are added. Owner recounts in the meantime are recorded as data (count file + Sheet) the way they are today.

## 8. Decisions for the owner

1. **Approve the 12 principles** (section 3) as the complete rule set, with lessons kept as evidence only.
2. **Completion levels (P5):** confirm best zone = 0.5–0.618, deepest = 0.786, and "break that confirms" = the extreme of the first move away. Who marks the end of that first move: the engine proposes it from confirmed swings on closed 10m bars, and an owner point always wins. OK?
3. **Count gate and must-hold lines:** which lines stop new trades (Rule C1)? Proposal: only each degree's **kill line** stops trading; a broken **must hold** is a warning plus an alert, not a stop.
4. **Subminute:** in the degree ladder or not?
5. **Order:** build P1 → P6 in that order, with no new count-specific code meanwhile.

## 9. What this fixes

| Problem today | After v2 |
|---|---|
| New code for every recount | A recount is a data edit |
| Bots carry stale counts and prices | Bots carry no counts; they read the engine |
| A lesson helps only one wave | A lesson changes a principle that applies to every degree |
| Cards, bots and rulebook disagree | One published object feeds all of them |
| Alerts are wired per card | Alerts fire from status changes on any degree |
| Each manager builds bots differently | One bot standard for every engine |
