# Engine 22 Wave Rulebook (Part B)

Source: "Engine 22 — AI Team & Wave Rulebook", Part B, December 2, 2026 (owner: Brian). Rewritten as principles P1–P13 on 2026-12-08 (Count Engine v2 design, PR #682, owner approved 12/08 07:30 AZ "perfect lets go"). P14 (A-B-C before wave 1) added 12/08 15:03 AZ (owner: "lock this rule in"). Nothing was dropped: `RULEBOOK_COVERAGE.md` maps every old rule and lesson to the principle that now holds it.
**Every bot reads this first. Every new owner rule is added here first, then to the code.**
Research only: Engine 22 never says buy or sell and never gives Engine 6 permission. Nothing goes live without Brian.

**The live count is not in this file.** The live count comes from `services/core/data/engine22/owner-anchors.json` / wave-read-inputs (`ownerAnchors`, `fibLevels`), never from this file. Past counts (old sections 8, 8b, 8c, 8d) are kept word for word in `docs/engine22/COUNT_HISTORY.md`. Alert settings (env vars, test alert, Pushover switches, wave-end alert mechanics) are in `docs/engines/ENGINE22.md` → "Alerts".

**How to use it:** principles apply to every degree, every wave, up or down. Cite them by ID (P1–P17) in reads, proposals, code comments and lessons. P13 (pending) stays the last section; P14–P17 sit before it. Each principle has the rule, a short "Why", and a "Source" (old section, lesson number or owner decision date). Old section numbers still used in older code comments map as in the table at the end.

## 1. Authority

| Who | Decides |
|---|---|
| Brian (owner) | Every wave label and count change, every merge, setting, alert and cost. Nothing auto-confirms. |
| Navigator (Engine 22 lead) | Logs owner calls, writes assignments, gets reviews, asks to merge. Never changes a label alone, and never moves a count to another degree (P15). |
| Wave Analyst / scanner | Proposes only: "needs owner confirm". |

---

## E. System principles (owner 12/15 11:29 AZ: "yes i approve get this done") — these sit above every P-rule

Long-term rules for the whole of Engine 22: every degree, every bot, every contract roll. A P-rule or setting that conflicts with them is wrong and gets fixed. Owner: "I do not want you just to band-aid fix these rules. I want these long-term fix rules for the macro look."

**E1. Count health is its own signal, separate from trade permission.** Every card always carries a health state: **ALIVE**, **AT RISK** (price within the card's buffer of its hard limit / must hold, or a wave-end proposal is open) or **DEAD** (hard limit / R1–R6 broken on a 10m close, A-B-C void, "owner to recount"). Owner contact (E6) is driven by health, never by the count gate. The gate (P10) stays a separate trade-permission switch; an owner-removed stop line never silences a DEAD card.

**E2. One price frame for every rule check.** Cards show the prices the owner set (his chart numbers; owner 12/15 08:57). Every point keeps the contract it was set on. Every rule check (R1 wave 2 below wave 1 start, must hold, hard limit, kill, touch) compares prices in ONE contract, the live bar contract, using the gap Engine 11 recorded once in the roll ledger for that roll. No engine compares two contracts directly. A roll is one data event (Engine 11), never a relabel.

**E3. Every look ends in an action.** Each bot look produces exactly one of: (a) "on track — watching <up> / <down>", (b) a ready-to-apply fix (exact points, the six fib boxes, must hold, hard limit, kill, all rule-checked) for the owner's yes/no, or (c) an E6 alarm. While a card is AT RISK or DEAD, (a) is not allowed.

**E4. Two counts: the owner's and the bots'.** Every card has the owner count (drives the gate; for the degrees in `ENGINE22_BOT_DRIVES_CARDS` the bot's count drives it instead, E8) and the **Bot Count** (the bots change it on their own: recounts, new points, fib boxes, kill lines; no owner yes needed; no effect on trading). Both are scored on one scoreboard (wave ends called and who was first, right / early / late / wrong). The Bot Count becomes the live count only on the owner's say-so after it earns it (proposed bar: 2 weeks, wave ends called before the owner >= 60%; owner sets the final bar). Owner corrections always override and become lessons.

**E5. Learning never waits.** Code grades every bot call about 30 min after it is made (and again at the end of the session); results are written at once to the server's disk and shown on the dashboard, never held behind a PR or a merge. The daily Learner does the deep review, keeps the knowledge base and turns a miss repeated 3+ times into a proposed rule (owner yes/no). Bot Count misses the owner corrects become lessons the same day.

**E6. One contact ladder, plain English, until answered.**
1. **Status, every 30 min** in the regular session (07:30–14:00 AZ winter / 06:30–13:00 summer): price, owner count and Bot Count per live degree, health, what the AI reader thinks (agree / disagree and why), the levels it is watching, the score.
2. **Decision needed:** one yes/no question with the fix already built (E3 b).
3. **DEAD alarm, all hours:** a loud phone alarm that repeats every 2 min until the owner taps Acknowledge, then a reminder every 30 min until the owner answers (a recount, or "hold"). Every alarm says what broke (line, 10m close, rule), why, and the ranked recount candidates (P16 rule 6). The answer is written to OWNER_DECISIONS; only then do the alarms stop. The lead engineer (Claude) also raises it first in the owner's chat until it is settled.
4. An open item stays open and keeps escalating until the owner answers. No buy/sell wording, ever.
6. **Every owner chart goes to the bots (owner 12/15 12:50 AZ: "Every chart I send you goes to the bots. Do not forget and lock this in.").** Every chart picture the owner sends the lead engineer (Claude) is, the same turn: (a) handed to every Engine 22 bot working on that question, as the answer key to study first; (b) logged in `knowledge/IMAGES.md` and stored on the server's knowledge images folder (owner key) so every bot reads it on every run; (c) tied to a lesson / example when it teaches one. No bot is asked to learn a move without the owner's chart of it.
5. **Pictures, not paragraphs (owner 12/15 12:46 AZ: "I want him to send me pictures, not explain to me in text").** Every status, decision and alarm message is a chart image (Pushover attachment): 10m candles with the owner zones and midlines, the labels (owner count and Bot Count) at the real bar highs / lows, the six fib boxes of the active wave, and the watched wave end circled; text is at most one short line. The bot reads the candles (pictures + bars) to label swings; every price on the picture is a real bar high / low or a box computed from those labels.

**E7. Cards are an interface: no change without the readers and the owner (owner 12/16 10:21 AZ: "fix the cards then lock the rule and create rule").** Engine 3 v7, Engine 29, Engine 6 (advisory) and Engine 27 read the Engine 22 cards. Before any change to a card (a field, a wave name, a stage, wording a reader parses, or the price frame):
1. List every engine that reads that card.
2. Their tests and the card-readers guard (`services/core/tests/engine22CardReadersGuard.test.js`) pass. The guard fails the PR when any card from a decision on or after 12/16 is not readable by Engine 3 v7 or Engine 29.
3. Tell the owner in one line what changes and who reads it, and wait for his OK.
4. Only the change he asked for. Nothing extra.
5. Wave names stay W1–W5 or A–C, direction UP or DOWN.
6. **Only the Engine 22 Recorder changes cards (owner 12/16 12:41 AZ: "the recorder only updates cards").** Every other Engine 22 bot or session (Manager, Wave Reader / Wave Reader AI, Wave Analyst, Coach, Learner, Zone bots) only PROPOSES a card change: it writes the owner's exact words and time, the numbers, and the rule checks, and hands it to the Recorder (Agent `engine22-recorder`, or the Engine 22 Manager when the bot cannot reach it). The Recorder builds the change with the card checklist in `.claude/agents/engine22-recorder.md`, the guard test passes, the independent `engine22-reviewer` checks the exact head SHA, and the owner says "merge".
7. **The guard enforces the card checklist** for every card from an owner decision on or after 12/16: readable by Engine 3 v7 and Engine 29; wave name W1–W5 / A–C and UP / DOWN; a publish time; at most six levels (NEXT rows too); Micro / Submicro / Subminute ratios never above 1.618.

**E8. The bot drives the Submicro card (owner 12/22 12:21–12:22 AZ: "yes he should kill line and stops"; 12:22 "I want the bot to run the Submicro card on its own, on closed 10-minute candles, and recount by itself when a count breaks. Grade every call after the close, turn repeated misses into lessons, and send me one short daily note. Micro and above stay mine for now. My word still wins any time.").** Replaces E4's "the owner count drives the gate" for the degrees in the switch `ENGINE22_BOT_DRIVES_CARDS` (today: **Submicro only**; OFF until the owner sets it in Render). For those degrees: (1) the published card is the bot's count, started at the latest owner decision for that degree; a newer owner decision wins from its publish time and becomes the bot's new start; (2) the bot's kill line (only a true rule break: P1, or a close back past the count's start; normal progress — a C below the A end, a wave extending — never kills) is the card's `killRule` and feeds the C1 gate (P10); (3) when it breaks, the gate is KILLED until the next closed 10m bar, when the bot publishes its own recount (P16 rule 6 candidates, leading = A from the last swing extreme, P14) and the gate reads the new count; (4) every bot call is logged on the server disk, graded after the close (right / early / late / wrong), a miss on 3+ days becomes a proposed lesson (E5), one short daily note to the owner. E7 rule 6 (only the Recorder changes cards) does not apply to the bot's own count on these degrees; owner decisions still go through the Recorder. Strategy 1 PAPER entries are mirrored to Ironbeam, so a bot kill stops new live trades too. Micro, Minute and above stay owner-driven (E4). Rule sheet: `docs/engine22/BOT_DRIVES_CARDS_RULE_SHEET.md`.

**Why (12/16):** PR #917 gave the Submicro card a made-up wave name (LEG1_PULLBACK). The shared reader returned SUBMICRO_CARD_SHAPE_UNKNOWN, and Engine 29 / Engine 3 v7 showed "Submicro: not available" from 08:46 AZ until the fix. Nobody checked the readers, and #917 also changed cards the owner had not asked about.

**Why (12/15):** the Minute and Micro counts were DEAD from about 09:00 AZ; the gate said OK (stop line owner-removed), so P16 reminders never fired; the AI reader sent 7 coded CONFLICT pushes the owner did not notice; the Learner's 12/14 grading sat in an unmerged PR; the 63.75 contract gap made a broken count look alive on the owner's chart. Owner: "It's an absolute waste of time if they're just looking at the engine 22 and doing nothing."

## P1. Core rules (never broken) and degrees

**Rules**
1. W2 never goes beyond the start of W1.
2. W3 is never the shortest of W1, W3, W5. If W3 is shorter than W1, W5 must be shorter than W3 (the "shrinking-waves cap" on W5).
3. W4 never closes into W1 territory (below the W1 high in an up move). A close there = count invalid or a diagonal.
4. Zigzag: B stays inside A (never past the start of A). Flat: B may pass the start of A; expanded-flat B is normally 123.6–138.2% of A, up to 161.8% (beyond that the flat is unlikely).
5. A rule break = the owner recounts. No rescue count.
6. A **diagonal** is allowed only when every diagonal check passes (wedge shape, zigzag legs, contracting, 3 < 1, 5 < 3) **and** the owner confirms it.
7. **Owner-accepted overlap:** when the owner accepts a W4 that already went into W1 territory, the rule check shows `ACCEPTED_BY_OWNER` (flagged, not blocking), and the W4 **floor / kill = the C low**: a 10m close below it = count dead, owner recounts. Retrace rows below the floor show "below the C low: count dead", not WATCH; C targets below the floor are "not valid" and are never offered as next levels.
8. Inside a W3, an overlap of wave ① by a later inner wave = recount (see P8.3).

**Degrees**
- Ladder (owner): Primary > Intermediate > Minor > Minute > **Subminute** > Micro > Submicro. Subminute stays in the ladder between Minute and Micro, unused until the owner labels it (owner 12/08 decision 5).
- Degrees nest: five waves of one degree make one wave of the next degree up (five Submicro waves = one Micro wave).
- **Owner-locked: Minute (i) ends when Submicro 1–5 ends (owner 12/19 13:14 AZ: "minute 1 will end when submicro 1-5 end").** While the Submicro 1–5 is running, the Minute card shows (i) UP developing with the (i) wave (5) boxes (P3) and no (ii) boxes; the (i) end = the Submicro W5 end (same anchor). It is confirmed only when the Submicro end-confirm line is met (10m close below the Submicro W4); then the Minute (ii) DOWN boxes (retrace of the (i) start → that end) switch on. If the Submicro W5 is still extending, the end is not taken until the Submicro W5 end is updated.
- Chart colours (owner, 12/03): Primary black (large circled), Intermediate blue (parentheses), Minor cyan (1-5), Minute red (i-v), Micro black (small circled), Submicro lime. Subminute: sky blue `#38bdf8` (frontend #293: "close to Minor cyan; owner to choose"). On the dark chart, black degrees use stand-ins: Primary white, Micro silver.

**Why:** these are the Elliott rules that make a count a count. When one breaks, the count is wrong, not stretched.
**Source:** old §2 (all bullets); old §4a (W4 hard limit / accepted overlap, owner 12/06 15:19 AZ); old 8b (ladder, colours; "Subminute not in the ladder" replaced by owner 12/08 decision 5); old 8c (R2 overlap "owner accepted, flagged, not blocking"); Lesson #3 (rule break = recount; diagonal only with all checks + owner); Lesson #10 (overlap of ① = recount); design §3 P1.

---

## P2. Structure: every corrective leg subdivides

**Rules** (owner rule, Dec 2 2026). Applies to every W2 and W4, at every degree, and to all three legs: A, B and C. Impulses subdivide into 5.

| Leg | Rule |
|---|---|
| Structure | Zigzag: A = 5 waves, B = a-b-c, C = 5 waves. Flat: A = a-b-c, B = a-b-c, C = 5 waves (owner also reads an inner a-b-c inside C). |
| Inside A | A bounce partway down A is A's inner b. A is not finished until its inner c (or wave 5) completes. |
| Inside B | A dip partway up B is B's inner b — not the start of C. B is not finished until its inner c completes. |
| Inside C | A sharp drop out of B, then a strong bounce back toward the B high, is C's inner b — not "correction over", not W3/W5 starting. C's inner b stays below the B high; while price is under B, C is still in progress. |
| Complete when | That leg's inner pattern is done. For the whole correction, C must also reach about 1.0 × A or more (P7). |
| Always project | Inner c of the active leg = inner a × 1.0 / 1.272 / 1.618 from the inner b. Show where it clusters with the bigger-leg targets. |

- **Who waits for the inner pattern (owner 12/08 decision 6):** any "leg complete", "W2/W4 complete", a CONFIRMED W3-end / W4-end, or other **CONFIRMED / complete** proposal waits until the leg's inner pattern is done (A18). **Candidates** (APPROACH and REACTION, P6, and the automatic A14 "W3 END PROPOSED", P6) never wait for A18, at any degree; they are never auto-confirmed.
- In the code (A18): `services/core/logic/engine22/legs/buildCorrectionInnerLegsV1.js` publishes `legs.{A,B,C}.inner` on the W2/W4 card and blocks any "leg complete" / "W2/W4 complete" proposal until the rule is met. Method: `WAVE_READ_PLAYBOOK.md`, "Inner legs (A18)".

**Example — lesson, Dec 2:** after W4 B 7438.25, the drop to 7393.00 (07:40 AZ) was C's inner a and the bounce to 7437.25 (10:50 AZ, below B) was inner b. Engine 22 wrongly leaned "W4 done, W5 up". That mistake is the reason for this rule.

**Why:** a correction looks finished halfway through; the inner a-b-c is what tells the halfway bounce from the real end.
**Source:** old §3 (all rows, lesson, A18 line); old §6 bullet 3 ("A W3-end or W4-end proposal is never made until the leg's inner pattern is complete"); owner 12/08 decision 6; design §3 P2.

---

## P3. One Fibonacci method (every degree)

**Ratios and how each map is measured**

| Map | How it is measured | Ratios |
|---|---|---|
| W2 retracement (locked once W2 ends) | W1 high back toward the W1 origin | 0.236 · 0.382 · 0.5 · 0.618 · 0.786 |
| W3 extension (provisional) | W2 low + W1 length × ratio | 0.382 · 0.5 · 0.618 · 1.0 · 1.272 · 1.618 · 2.0 · **2.618** |
| W4 retracement | W3 high back toward the W3 start | 0.236 · 0.382 (primary), 0.5 (secondary); nothing past the W1 high |
| W5 projections | W4 low + length × ratio | W1 × 0.618 · W1 × 1.0 · (W1 start → W3 end) × 0.618 · W3 × 0.618 · W3 × 1.0; inside the shrinking-waves cap (P1.2: if W3 < W1, W5 < W3) |
| C targets | B ± A length × ratio | **0.618** · 1.0 · 1.272 · 1.618 · 2.0 · **2.618** |
| Inner c | Inner b ± inner a length × ratio | 1.0 · 1.272 · 1.618 |

- C × 0.618 / 2.618 and W3 × 2.618 are standard (owner 12/08 decision 7). 2.618 uses the same rule as every other ratio (low + length × ratio, rounded to 0.25).
- Same ratios at every degree. Round every level to 0.25: `round(value / 0.25) × 0.25`.
- Fast degrees: Submicro primary 0.236 / 0.382 / 0.5; Micro primary 0.382 / 0.5 / 0.618.

**Touches**
- A level turns green (TOUCHED) only when a closed bar reaches it; levels already passed during W2 stay green.
- `touchedAt` = the close of the first closed bar that reached it (`touchBarStartUtc` = its start). A stored closed-bar touch is visible only from its bar close, never from the bar start (Sentinel #662).

**One list for every correction** (owner standard, Dec 3 2026 16:29 AZ). Applies always, at every degree, to every W2 and W4 (cards and `fibLevels` from 2026-12-03T23:29Z; earlier views unchanged).
- Other engines read **one list**: the retracement of the prior impulse wave (W1 for a W2, W3 for a W4) at 0.236 / 0.382 / 0.5 / 0.618 / 0.786, plus the **hard limit** (W2: the W1 start; W4: the W4 floor).
- **W4 hard limit = the W1 TOP** (owner, Dec 6 2026 15:19 AZ), never the W3 start. Accepted overlap → floor / kill = the C low (P1.7).
- **Card consistency** (owner 12/11 07:08 AZ: "tell your agents when updating cards to be consistent. why did he only leave 3 fib extensions. he needs to leave 6 fib extensions like the rest of them."): every degree's retracement card (W2, W4, a P14 C retest, any correction) shows the **full standard ladder** — 0.236 / 0.382 / 0.5 / 0.618 / 0.786 plus the 1.0 = hard limit / must hold — from the one shared ladder function (`retraceStandardLevelsV1`), same layout on every card. Never hand-pick a subset; a test fails if a live retracement card publishes other than these 6 entries after the switch. **Six visible boxes** (owner 12/11; like the owner's other cards, e.g. the Intermediate card), from the one switch time in the anchors file (decision `card-ladder-six-box-20261211`, effectiveFromUtc 2026-12-11T16:30:00Z, set at/after deploy): the 1.000 is a sixth entry in `levels` (`retraceSixBoxLevelsV1` / `retraceOneLevelV1`), labelled "1.000 — hard limit / must hold" where it equals the hard limit; `hardLimit` stays. The hard-limit row is **display only** (`displayOnly`, `isHardLimit`): never a target or wave end for any reader. When the hard limit is shallower than the 1.000 (W4: the W1 top), the sixth box is capped at the hard limit — never a box beyond it. Engine 3 / 4 readers keep their earlier level set through `readerRatios` (P14 card: 0.5 / 0.618 / 0.786); the card shows all six. **Every degree that has a live correction shows its six boxes** (owner 07:21 AZ "where are the minute 2 down new fibs too"): the Minute (ii) card shows the retrace of (i) with each row's status from closed 10m bars (TOUCHED / BROKEN_ON_CLOSE), the (ii) candidate end + depth, and one NEXT row with no invented numbers until the owner's next wave starts. Earlier published views keep what they showed (Replay = LIVE).
- **Plain cards, same layout as the MINOR card** (owner 12/21 20:23–20:24 AZ: "Why did you make these cards so confusing? It's confusing Engine 3's AI bot." / "Rewrite the submicro card like the rest so its easy to read and not confusing bots"): a card's title is the plain facts only (degree, wave, direction, from where, what confirms the end) — no rule essays, no "still extending" / "end candidate" prose; then PARENT, NEXT (one line), one levels box titled "<DEGREE> <WAVE> <DIR> — <what the boxes are> <from → to>", box labels plain ("W1 × 0.618"), and ONE structural line. No extra lines a rule does not need: a W5 ceiling exists only when P1.2 applies (W3 < W1); the 1.618 box is the last intraday box (cap), not a line. Submicro/Micro W5 cards: all six boxes on one ruler, W1 from W4 (0.382 / 0.618 / 1.000 / 1.272 / 1.382 / 1.618), owner 12/21 20:44. Submicro W5 card from decision `submicro-card-simple-20261221`.
- C targets are **not a second list**. Once B is in force, each C target only tags the nearest retracement level within **3.00 pts**: "C confirms (1.272 × A at 7372.50)". In `fibLevels` every level carries `cConfirms: {ratio, price}` or `null`.

*Example (old §4a), Submicro (2) of (1) 7318.00 → 7432.00, A 7392.75, B 7422.50:*

| Retrace | Level | |
|---|---|---|
| 0.236 | 7405.00 | |
| 0.382 | 7388.50 | |
| 0.5 | 7375.00 | C confirms (1.272 × A at 7372.50) |
| 0.618 | 7361.50 | C confirms (1.618 × A at 7359.00) |
| 0.786 | 7342.50 | C confirms (2.0 × A at 7344.00) — by the 3.00-pt rule; the owner's example left this row blank (owner to confirm) |

Hard limit 7318.00.

**A wave in motion shows only its own fibs** (owner, Dec 8). The card for a moving wave lists only that wave's own map (e.g. its retracement + hard limit). The wave after it is **one "NEXT" row** (e.g. "NEXT: wave 3 up = wave 2 low + wave 1 × 1.0 / 1.272 / 1.618 / 2.0 / 2.618, recomputed from the running low; must exceed the wave 1 end").

**W5 inner retrace** (owner, Dec 3 2026). Inside an active W5, the next inner wave's retracement is published once the inner leg has a point: inner 2 = retracement of inner 1 (0.236 / 0.382 / 0.5 / 0.618 / 0.786, same Fib method and rounding), hard limit = the W5 kill line; inner 4 = retracement of inner 3, hard limit = the inner-1 high (**DIAGONAL: the inner-2 low**). Owner inner-wave anchors override the engine's AUTO pivot. Levels turn TOUCHED on a closed 10m wick, BROKEN on a closed 10m close through. Statuses: RETRACE_ZONE_ACTIVE (closed bar into 0.382-0.618), COMPLETE_PROPOSED (inner a-b-c done + reversal test met; owner decides). After inner 2: inner-3 targets = inner-2 low + inner-1 length × 1.0 / 1.618 / 2.0 / 2.618. Research only; never buy/sell wording, never Engine 6 permission. (Since 12/03 22:44Z it no longer publishes for Submicro; module kept.)

**Intraday ruler: every degree measures its OWN swings (owner 12/22 10:50–10:51 AZ: "Whoever did the micro fibs did not do the intraday fibs. They did the long-term fibs." / "who ever is in charge of doing fibs, tell him right now and create a rule so he never forgets that again").** A card's boxes are measured only from swings of **that degree** (or the one directly below it, for a wave in progress), never from a bigger degree's wave. (1) **Micro** boxes come from Micro / Submicro swings (intraday, typically tens of points), **never** from the Minute wave; **Submicro** boxes from Submicro swings only. (2) **Nesting:** a Micro wave is built from Submicro 1–5 (or a-b-c); Submicro labels the waves **inside** the Micro wave, never the same leg with the same name. Two degrees never show the same wave from the same point with two different rulers. (3) **No copying:** a card never repeats the box prices of the degree above (12/22: the Micro A card copied the Minute (ii) retrace 7313.50 → 6922.25 of the 512.25-pt Minute (i) — none reachable intraday). (4) **Check before publishing (Recorder, Wave Reader, Wave Reader AI, reviewer):** write the ruler on the card ("measured from <start> → <end>, <length> pts, degree <D>"); the ruler must be a swing of that degree; for Micro / Submicro the ruler leg must be smaller than the parent degree's active wave; if two cards share prices, stop and recheck. A reviewer FAILs a card that breaks this.

**Intraday degrees stay tight** (from 2026-12-11; earlier Replay views are not breaches) (owner, Dec 11 2026 10:56 AZ: "for submicro and micro need to be very tight. They can't be large gaps because they're intraday moves, not daily moves"). On **Submicro and Micro** cards, extension / projection boxes never go past **1.618**: no 2.000 or 2.618 rows. The c-up box set for an intraday zigzag is **0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618 × a** (from b). A bot never adds bigger ratios just to fill six boxes. Larger extensions (2.000 / 2.618) are for Minute and above only. Retracement ladders (0.236 → 1.000) are unchanged.

**Why:** one method means every bot, card and engine gets the same number for the same wave, at any degree.
**Source:** old §4 (table + 3 bullets); old §4a (all bullets + example); old 6b "Touches" (#662); old 8a (W5 inner retrace, whole); old 8b (W5 cap, ③ < ① → ⑤ < ③; ⑤ targets ③ × 0.618 / ③ × 1.0 / ① × 0.618); old 8c ((v) projections (i) × 0.618 / (i) start → (iii) end × 0.618 / (i) × 1.0); old 8d (own fibs + NEXT row, 2.618 rule); owner 12/08 decision 7; design §3 P3.

---

## P4. Lifecycle: nothing auto-confirms, bear case first

- Every wave point is **RUNNING → CANDIDATE → CONFIRMED** (owner only) **or KILLED**. Nothing auto-confirms. A retired point is RETIRED (P12).
- A wave end the engine or a bot sees is a CANDIDATE until the owner confirms it.
- The **bear case is stated first** in every read, with its own confirm and kill prices.

**Why:** most wave-end misses were calls made too early and taken as fact.
**Source:** old §1 ("Nothing auto-confirms"); old §6 bullet 2; Lessons #2/#4 (CANDIDATE label), #8 (bear case first, CANDIDATE until confirmed); design §3 P4.

---

## P5. Completion levels: every wave end, every degree (owner 12/08)

For a wave end **E** at degree **D**:

1. **First move away** = wave 1 (or A) of the **child degree** that starts at E. Its end is known when (a) the owner marks it, or (b) a confirmed swing on **closed 10m bars** (V3 swing / reversal test on 10m, not the 5m scanner pivots) has pulled back at least **0.236 of that move** (default; owner may change; the Learner calibrates). Until then the levels are `PROVISIONAL` and move with the running extreme. **After a low, check P14 first:** the first move away from a correction low is P14's B bounce, never wave 1. P5 levels for E = A use that B bounce as the first move; P5 levels for wave 1 are measured from C (P14 h).
2. **Levels** (mirrored for tops):
   - **must hold** = E's extreme;
   - **best confirmation zone** = 0.5–0.618 retrace of the first move;
   - **deepest still OK** = 0.786;
   - **break that crosses** = the end of the first move.
3. **Statuses:** WATCH · HOLDING · TOUCHED · DEEP (between 0.786 and 1.0, still allowed) · **BREACHED_BY_WICK** (wick past must hold, close not) · **BROKEN** (10m close past must hold) · CROSSED (break level crossed on a 10m close). "Crossed" is never "confirmed": confirmation stays with P7 and the owner, and the owner's confirm line (for example 5 up + close > 7319.75) is shown separately.
4. **How hard "must hold" is, by case:**

| E is the end of | Next leg | Must hold is |
|---|---|---|
| a correction (W2, W4, or C of a larger wave) | impulse wave 1 | a **hard rule** for the child: the child impulse cannot exist past it (its W2 never goes past its W1 start). BROKEN = the child count started there is wrong **and** the parent correction is not done (see 5 and 6) |
| an impulse (W1, W3, W5) | correction A, then B | a hard rule only for a zigzag B; in a flat B may exceed it (up to 161.8% of A), so BROKEN = **warning**, owner decides |
| a correction leg **A** | leg B | **warning** only: an expanded-flat B may pass the A start |
| a correction leg **B** | leg C | **warning** only: a running flat / expanded B can be passed by C's path before C completes; the owner decides |

5. **Wick vs close at must hold** (one rule for parent and child cards; closed 10m bars that start at or after the wave-end bar close; each event shown only from its bar close, stored, never reverts):
   - **Wick past, close not past:** flag "hard limit breached by wick" on both cards (`BREACHED_BY_WICK`); the child's NEXT targets are hidden; the parent's next-wave targets stay, flagged.
   - **10m close past:** `BROKEN` with the bar close time. Parent: "<wave> NOT DONE — still running (extreme so far X)", its next-wave targets not valid until a new extreme (moved to `invalidLevels`). Child: "<child wave 1> BROKEN — <parent wave> not done", fired time recorded, no NEXT targets.
   - **What a broken must hold means (one definition):** a 10m close past a correction end's must hold = the child count started there is wrong (e.g. Submicro 1 broken) **and** the parent wave is NOT done (its wave end goes back to DEVELOPING, e.g. "C still running"). It is not by itself the parent's kill, but it **does stop new trades under Rule C1** until the owner fixes the count (owner 12/08 07:58 AZ: "stop new trades until wave count is fixed"). A wick past (close not past) is a flag only and does not stop trading.
6. **Nesting:** a BROKEN must hold at the child (e.g. Submicro 1 broken) sets the parent's wave end back to DEVELOPING ("C not done").
7. **Which card owns them:** the parent degree's card (the wave that ended) publishes the completion levels; the child card shows the same object by reference, so the numbers exist once.
8. **Every read reports completion levels for every live degree** (with status), from the card when published; if not published, say so.

*Test fixture (12/08):* E = Minute (ii) end 7209.50; first move = Submicro 1 to 7273.25 → must hold 7209.50, best zone 7241.50–7233.75, deepest 7223.25, break 7273.25. This reproduces the 12/08 cards (COUNT_HISTORY, 12/08 entry) exactly. Under P14 (owner 12/08 15:03 AZ) this first move is the **B bounce** of an A-B-C, not wave 1: the numbers stay valid as a test fixture, the label does not. After a low, the first move away is checked against P14 before it is called wave 1.

**Why:** after a wave ends, the first pullback decides whether the end was real; one standard set of levels lets every degree be judged the same way.
**Source:** owner 12/08 07:30 AZ decision 2 (design §5.3); owner 12/08 07:58 AZ (a broken must hold stops new trades until the count is fixed; replaces decision 4); old 8d (wick-vs-close rule for 7209.50, Sentinel #681; nesting "Submicro 1 broken → (ii) C not done"; Minute kill line and C1 unchanged); Lesson #14 (C low must hold; a 10m close below = C not done); Sentinel #684 (one must-hold definition).

---

## P6. Wave-end states: APPROACH and REACTION (both CANDIDATE)

- **(a) APPROACH** (today's wave-end siren): the running extreme is within **3.00 pts** of a target level of the degree **and** the minimum ratio is met:
  - C end: C ≥ 1.0 × A;
  - W2 / W4 end: the P7 minimum depth;
  - W3 end: a P3 extension rung ≥ 1.0 × W1;
  - W5 end: a P3 W5 projection (inside the shrinking-waves cap).
- **(b) REACTION** (owner 12/08): APPROACH **plus** price left the zone with a strong reaction. Defaults (owner approved; Learner calibrates):
  - target zone reached: running extreme within 3.00 pts of a retrace level, a C tag or an extension rung of the degree;
  - zone: the active **Engine 26** zone (built from the owner zones, which stay read-only). With no zone available, REACTION is not evaluated and the card says so (`zoneConfluence: null`, shape `{zoneId, low, high, midline, distanceToMid}` when a zone is passed); APPROACH still works;
  - strong reaction: a 10m close back through the zone edge, then at least one confirmed higher low (bottom) / lower high (top) at the child degree, within 12 closed 10m bars (2 hours) of the extreme.
- Both are **CANDIDATE, never CONFIRMED**. They are sirens, not "wave complete" calls. They never wait for A18 (owner 12/08 decision 6); any CONFIRMED proposal does (P2, P7).
- **Running extreme:** the owner point, then every closed 10m bar after the owner bar that prints a new extreme. A step exists only from its bar close (never backdated); steps persist.
- **Candidate mechanics:** publish time = the close of the bar that made it true. A new extreme in the same band updates price and publish time; a new rung updates the level; an extreme more than 3.00 pts from every level = DEVELOPING (last candidate kept). A kill = KILLED (stored, never reverts).
- **Phone:** one alert when a candidate first appears and one per new rung; a re-anchored leg alerts again; relabelling the same leg keeps the same leg id, so it never re-alerts. Settings: ENGINE22.md "Alerts".
- **Phone, every degree (owner 12/08 18:55 AZ "start phone alerts"; no band-aids):** one alert path for every live published degree: a status change between two settled closed 10m bars of any wave end (CANDIDATE / CONFIRMED / KILLED / NOT_DONE / DEVELOPING, new rung, new leg), level (reached), P5 completion status, must hold (wick = info, 10m close = broken), count void / C extending, or P14 confirm line (10m close above B). One bar = one message, most serious first. Nothing on first load (seeded), nothing for an unchanged status, a provisional (not closed-bar) flicker or a replaced card; what the count gate phoned (P10) is not repeated. **Limit:** a low named only later by an owner recount cannot alert at the moment it printed; alerts start once its card publishes. Settings: ENGINE22.md "Alerts".
- **Built today:** APPROACH mechanics only on the Minute (ii) C card (scope `MINUTE_W2_C`, from 2026-12-07T20:03Z; full mechanics in ENGINE22.md "Alerts"); the phone alert covers every degree's published wave end (12/08). Other degrees' APPROACH and REACTION come with Count Engine v2.

**Example — Lesson #14 (12/08), word for word:** "a C is POSSIBLY DONE (CANDIDATE) when all three are true: (1) the C low reaches its C end zone (C targets 1.618×A ↔ the W2 0.5 retrace) with C ≥ 1.0×A; (2) the low is inside an active owner zone; (3) price leaves the zone with a strong reaction (10m close back above the zone top, higher lows). The C low is the level that must HOLD; a 10m close below it = C not done. W2 CONFIRMED only on 5 up + the confirm line, owner confirms."

**Automatic W3-end proposal (A14)** ("W3 END PROPOSED <price> — W4 DOWN (needs owner confirm)") is a **CANDIDATE** proposal: it never waits for A18 (owner 12/08 decision 6) and is still never auto-confirmed. This refines old §6.3 ("A W3-end or W4-end proposal is never made until the leg's inner pattern is complete") for candidates; a CONFIRMED W3/W4 end still waits (P2).

**Why:** the owner wants to know when a wave is near its end and when price has actually reacted there, without the engine claiming the wave is done.
**Source:** old §6b (CANDIDATE, running low, touches, KILLED, zone, phone); owner 12/08 decisions 3 and 6; design §5.4; Lesson #14 (quoted); old 8d (same leg id → no second alert); old §6.3 + ENGINE22.md A14 (automatic W3-end proposal = candidate).

---

## P7. Confirming a wave end

- The APPROACH siren needs C ≥ 1.0 × A (P6). That is a different, earlier step from confirmation.
- **Correction end confirmation checklist** (Lessons #2/#4, approved with fixes 12/06). A correction end stays **CANDIDATE** (it cannot be CONFIRMED) until all of these are true:
  - C ≥ **0.618 × A** at minimum (ideally ≥ 1.0; a **complete** correction needs C ≥ about **1.0 × A**, old §3);
  - C has its own **a-b-c** (P2);
  - a **10m close beyond B**;
  - then the **owner confirms**.
- **W2 is CONFIRMED only on 5 waves up + the confirm line, owner confirms** (Lesson #14).
- **Minimum depth** (Lesson #6): W2 ≥ **0.382** of W1; W4 ≥ **0.236** of W3 (main target 0.382). It is a minimum, used as in P6.
- **Impulse end:** confirmed only when price breaks its own wave 4 (P8.4).
- Confirmation is always the owner's (P4). The engine shows each check as PASS / NOT YET.

**Why:** too-early calls were the most common miss (Learner Runs 1, 2, 6). Learner Run 2: "close beyond B" can come at the very top on a short ⑤, so pair it with the P8 shrinking-waves test.
**Source:** Lessons #2/#4 (CANDIDATE until C ≥ 0.618 × A, ideally 1.0; C own a-b-c; 10m close beyond B), #6 (depth), the 12/06 approval fixes (the #2/#4 fix is a confirmation checklist; W4 main 0.382), old §3 "Complete when"; old 8b ("complete only when C's inner a-b-c is done and C ≥ ~1.0 × A, owner confirms"); Lesson #11 (break of 4); Lesson #14 (W2 confirmed on 5 up + confirm line).

---

## P8. Higher degree leads

1. **Check the next degree up first:** before calling a new extreme B, check whether it completes 5 waves of the next degree (Lesson #1). Trust the bigger-degree map over a bottom-up 10m count (#8, #9 note).
2. **Failed retest:** a failed retest of the prior high at a zone midline is probably B (#5).
3. **Inside W3:** test a clear dip + new high as ④/⑤ (#10). An overlap of ① = recount (P1.8).
4. **Shrinking waves:** if 3 < 1, expect a small 5 (P1.2). A new high, then a break of wave 4, ends the impulse (#11).

**Why:** most misses were one wave behind because the count was built bottom-up on 10m bars; the errors were all in the small degrees (#9).
**Source:** Lessons #1, #5, #8, #9 (note: trust bigger-degree map), #10, #11.

---

## P9. Kill, confirm, alternate

- Every live count, at every degree, has an armed **kill line** (a 10-minute close past a level), a **confirm condition** and a **pre-set alternate**. An optional early-warning line may be shown; it is not a kill.
- When a kill fires, the card shows **"ALTERNATE PROPOSED, needs owner confirm"**; Brian confirms or rejects. Nothing auto-confirms.
- Kills are stored and never revert. Kill rules on retired or replaced counts never count.
- **Owner invalidation override** (owner 12/08 08:41 AZ, "lets make the invalidation zone 7190 not 7209"): an owner value replaces a rule-based must-hold / hard-limit line as data, on every card that watches that line (same fields, so the C1 gate reads it). **Supported today: only `minute.w2.invalidation`** (Minute (iii) must hold + Submicro 2 hard limit / kill; `lineType` INVALIDATION_10M_CLOSE_BELOW); a general per-degree form is Count Engine v2 design P2/P3. The new line is **watched from the owner time** (12/08: 15:41Z; card `armedFromUtc` / must hold watch time), so no break of it is dated before the owner set it. The rule-based line stays on the card as reference. Wick vs close is unchanged (P5.5, P12). Price between the two lines with no 10m close past the owner line = not broken: the wave extends (new extreme so far); a child count started at the old end is **void** (its wave 2 would be beyond its wave 1 start: no live levels, no next targets, Engines 3/4 expectation cancelled) until the owner sets the new start. A new line = a new count key: a break of the old line before the override no longer counts after it; the same kill bar never alerts twice (alert episode carried by degree + bar close).
- **Alerts:** phone alerts stay off until Brian turns them on in Render. A count-broken alert lists the degree's kill line, hard limit and levels (C tags on their level), or "none published". Env vars, priority and the test alert: ENGINE22.md "Alerts".

**Why:** a count without a kill line can never be proven wrong.
**Source:** old §6 bullets 1, 2, 4, 5 (rule meaning); old 8b (early warning); old §6a item 1 (retired counts).

---

## P10. RULE C1: Count Uncertain = No New Trades (owner, Dec 7 2026, 08:10 AZ)

1. If any live owner count, at any degree, has a 10m close past its kill line, the Engine 22 status is **KILLED**. "Wave extending" kills count too. Kill rules on retired or replaced counts never count.
2. If Engine 22 data is missing or stale, the status is **UNKNOWN**.
3. While the status is KILLED or UNKNOWN, **no new trades are opened, long or short**. Scale-ins count as new trades. Open trades keep their own stops, targets, breakeven and profit lock.
4. The status goes back to **OK** only when the owner confirms a new count, with its kill line, for every dead degree. There is no timer. When the block starts, a phone alert says "NO NEW TRADES – recount needed", and reminders follow.
5. Engine 22 can take permission away. It never gives permission. If its data is missing or stale, the answer is to stand down.
6. Every skipped trade is logged with the result it would have had. The weekly report shows the win rate with the gate and without it, using every approval. Goal: above 75%, on paper trades for now.
7. Phase 2: an outside shock (a hard Bitcoin move, confirmed by VIX or NQ) means **everything stands down**. The threshold comes from the Engine 28 Bitcoin-vs-broken-count study.
8. Contract roll: the block holds until the owner re-registers the count in the new contract's prices, **or** the owner approves the roll coefficient and switch (then, from the recorded feed switch, Engine 22 compares its levels with the new contract's bars minus the coefficient; a live feed must be named by the env override, otherwise the block holds). ESZ6 → ESH7: +63.75, approved 12/13; this wording owner-approved 12/14 08:26 AZ ("yes", PR #850).
- **What stops new trades** (owner 12/08 07:58 AZ, replaces the 07:30 "warning only" decision 4): any 10m close that makes any live count wrong, at any degree — a degree's kill line **or** a broken must hold (P5, e.g. a 10m close below the Submicro 7209.50 line) — means no new trades until the owner fixes the count. A wick alone never stops trading.
- **Exception (P14(d), owner 12/11 06:43 AZ):** when the owner sets the stop line at the parent hard limit, a 10m close past a P14 A must hold voids the child A-B-C only (alert, no stop); the parent hard limit is the line that stops new trades.
- Why: a dead count means we don't know the count, and not knowing is never a reason to trade ("let the market commit to you"). Case: on 12/06 the kill fired at 18:00 AZ, and at 21:35 a paper SHORT opened at 7279, aimed into the C-end zone (Lessons Learned #13).
- Design (agreed with Engine 28 / Atlas): Engine 22 publishes one status (OK / KILLED / UNKNOWN), with the reason, degree, kill line and kill time. Engine 6 adds a final COUNT_UNCERTAIN check with an off switch; with the switch off, the output is byte-identical. The check does not go in Engine 8 or 7B. Building it needs the owner's "build the count gate".

**Status contract (Engine 22 half built, owner "build count gate" 12/07 16:56 AZ; PR #672).** `engine22WaveStrategy.countGate` (in-process, the same object Engines 3/4 read; also `countGate` on `/api/engine22/wave-read-inputs`). Code: `services/core/logic/engine22/gate/countGateV1.js`. Phone alert and store: ENGINE22.md "Alerts".
- Shape: `{schema: "engine22.countGate.v1", rule: "C1", status: "OK" | "KILLED" | "UNKNOWN", reasons[], label, degreesChecked[{degree, scope, live, killLine, killRule, killType, watchFromUtc, state (OK / KILLED / KILL_LINE_MISSING / NOT_LIVE), killedAtUtc, killBarStartUtc, killBarCloseUtc, killClose, killSource, killKind (KILL_LINE / MUST_HOLD), firedLine, countKey, mustHold?{price, type, watchFromUtc, state (HOLDING / BREACHED_BY_WICK / BROKEN / UNREADABLE), brokenAtUtc, brokenClose}}], publishedAtUtc, statusSinceUtc, dataAgeSec, lastClosed10mBarCloseUtc, staleAfterSec: 1200, session {open, openedAtUtc}, alert?}`.
- **Reader rule:** anything but `OK`, or no gate at all, = no new trades (long or short). Engine 22 only removes permission.
- **Degrees checked:** the owner cards Minor / Minute / Micro / Submicro. A card is a live count when it has an active wave and its stage is not an explicit finished stage (`W5_COMPLETE_*`; `W2_DOWN_DEVELOPING_NOT_COMPLETE` is live). Lines watched on each live card: its **kill line** (`killRule` or `kill`: price, 10m, CLOSE_BELOW / CLOSE_ABOVE) and, when the card has one, its **must hold** (`mustHold`, P5). Watch start = the earliest time on the card (cautious): kill line `armedFromUtc`, else `proposedFromUtc` (before the owner OK time), else the card's recount / publish time; must hold its own time, else the card's recount / publish time.
- **KILLED:** the first closed 10m bar that **closes** after the watch time (also one that started before it) with its close past the kill line **or past the must hold**, from that bar's close (never earlier). Also counts, under the same watch-time check (so a replaced count's kill never counts): the card's `waveEnd` KILLED (#662; ignored when the gate's own closed bars contradict it, i.e. the same bar not closing past the waveEnd kill line; trusted once that bar has left the window), an A11 kill-rule transition on a live degree, an owner-confirmed COUNT_INVALID; and the card's `mustHold.status` BROKEN (#681, its own close below the line). The card's BROKEN uses the **P5.5 window** (closed 10m bars from the wave-end bar close, e.g. the 7209.50 C-low bar), not the card's publish time, so `killedAtUtc` can be earlier than the card's publish time; the gate ignores it when its own closed bars contradict it (same bar, close not past the line = a revised bar). A wick past a must hold (`BREACHED_BY_WICK`) or a kill line, with the close not past, never stops trading. A broken must hold does not change the degree's kill line (the Minute kill stays 6982.50). **Finalisation:** KILLED from the close, but a kill from the bars, the card's must hold or the card's waveEnd KILLED is final (stored permanently, phoned) only **60 s** after the close (`killFinal`), because a bar can still be revised just after it closes; the card stores its must-hold close (BROKEN) and its waveEnd kill under the same 60 s rule. A close revised back inside the line within that minute leaves no kill behind. Stored per line (key = degree + line + direction + watch time; kill line and must hold have separate keys). Stays KILLED when price comes back; clears only when the owner sets a new count (new line or later effective time) for **every** dead degree.
- **12/08 cards (from 13:12Z):** Minute (iii) UP candidate: kill 10m close < 6982.50 (from 12/07 15:32Z) + MUST HOLD 10m close < 7209.50 (from 13:12Z); Submicro 2: kill 10m close < 7209.50 (from 13:12Z). So a 10m close below 7209.50 = KILLED on both degrees; a wick below 7209.50 = OK. Micro / Minor not live. **From 15:41Z (owner 08:41 AZ, owner override):** the 12/08 line is **7190.00** (Minute MUST HOLD 10m close < 7190.00 and Submicro 2 kill 10m close < 7190.00, both watched from 15:41Z); 7209.50 before 15:41Z. 10m close below 7190.00 = KILLED on both degrees; a wick below 7190.00, or a close between 7190.00 and 7209.50, = OK.
- **UNKNOWN:** no closed 10m bar for more than **20 min** during the Globex session (Sun 17:00 CT – Fri 16:00 CT, daily halt 16:00–17:00 CT; at a session open the 20 min count from the open). The 20 min run from the last closed bar ever seen (snapshot bars or the gate store, `lastClosed10mBarSource`), so one failed bar fetch is not UNKNOWN. CME equity holidays and early closes count as closed (shared calendar `logic/calendar/cmeEquityFuturesCalendarV1.js`, Sentinel #744 follow-up); a holiday missing from the calendar still reads as open, so after 20 min without bars the gate is UNKNOWN (stand down). Also UNKNOWN: a count-gate store that exists but cannot be read or has another schema (`COUNT_GATE_STORE_UNREADABLE`; never overwritten), owner cards missing, owner anchors on the built-in fallback, contract mismatch (kill rules paused, item 8), a live degree without a readable 10m kill line (`KILL_LINE_MISSING:<degree>`) or with an unreadable must hold (`MUST_HOLD_UNREADABLE:<degree>`), Engine 22 build failure. The endpoint also shows UNKNOWN (`SNAPSHOT_STALE`) when the cached gate is older than 20 min. KILLED wins over UNKNOWN in `status`; both reasons are listed.
- Readers check freshness themselves too: Engine 6 (#668 / #673) treats a gate older than its own limit as stand down. The endpoint view does the same at 20 min.
- Point in time: Replay uses only bars closed by the evaluation time and the cards in force then (never the live store's last bar or episode). Example: 12/06 Minute (iv) kill 7278.75 fired on the 17:50 AZ bar (close 18:00 AZ) → KILLED at 21:35 AZ.

**Source:** old §6a (copied whole); Lesson #13; owner 12/08 07:58 AZ ("stop new trades until wave count is fixed", replaces decision 4); PR #672 (status contract, must hold in the gate).

---

## P11. Confluence (owner, Dec 1 2026)

When a wave Fib level sits within **3.00 points** of an active **Engine 26** zone midline, and price comes within 3.00 points of that cluster, flag **HIGH CONFLUENCE**: the wave is likely to finish near there. Logged every time so the Scorer can measure the hit rate. Not a probability until calibrated.

*Example:* Submicro W3 0.618 at 7430.75 vs zone midline 7432.75; W3 topped at 7428.25.

**Why:** a wave level that lines up with a real zone is where waves tend to end; the Scorer checks whether that holds.
**Source:** old §7.

---

## P12. Data and timing

- Pivots use **wick extremes** at every degree.
- Touches, kill rules, confirms and transitions use **closed 10-minute bars** only. No lookahead. The forming bar never decides anything.
- A **wick** past a line is a flag; a **close** past it is the break (P5.5).
- **Point in time:** a new count shows only from its publish time; Replay of earlier times never changes. Each event is shown only from its bar close, stored, never reverts. A retired count's wording is not shown after its retire time (kept as history).
- If neither the bars nor the touch store hold an owner wave-end bar, the owner anchor is used for that bar, labelled `OWNER_C_LOW_ANCHOR` (never as a completed bar) and not written to the store.
- **Contract:** anchors carry their contract; never mix contracts without an owner-approved adjustment. Contract roll ESZ6 → ESH7 (Dec 11–18): the contract guard pauses touches and kill rules on a mismatch; with the owner-approved coefficient (+63.75) the bars after the feed switch are shifted back instead (P10.8).
- Arizona times (AZ, fixed −07:00, no DST) on every record.
- **Chart = current cards only (owner 12/22 08:18–08:24 AZ):** the chart draws a degree only from its current strategy card (nodes = the card's wave points, fib lines = the card's levels); never a November research model, a superseded or past card, or a blank card. A Node Reader flags each node against its closed 10m bar (wick high for tops, low for bottoms): ON_CANDLE / OFF_CANDLE (gap + reason) / NO_BAR, flag only. Rule sheet: `docs/engine22/CHART_NODES_RULE_SHEET.md`.

**Why:** a read must give the same answer later in Replay as it gave live.
**Source:** old §5 (all bullets); old 6b (steps from bar close, never backdated); old 8d (event shown from bar close; `OWNER_C_LOW_ANCHOR`; wick vs close); old §8 ("no (iv)/(v) wording from 15:32Z"); design §3 P12.

---

## P14. After a low, label A-B-C before wave 1 (for tops, mirror it)

**(a) Rule:** After any correction or crash low, the first low is **A**, the first bounce high is **B** and the retest low is **C**. **Wave 1 of the new trend starts at C, never at A.** The bigger-degree wave (the correction that just ended) ends at the first low A (owner 12/08: Primary ④ at 6898/6899 in Nov; Minute (ii) at 7209.50 in Dec).
- **Applies at every degree.** Default: the first bounce after a low is B. If the bounce is a clean 5 waves (P8.1) or price closes above B with no retest, the owner decides; the bot shows "P14 unclear – owner".
- The A-B-C is labelled **one degree below** the wave that ended (Dec: Subminute under Minute); its place in the parent count is the owner's.

**(b) Why:** the first bounce is a fast 3-wave move that gives back most of itself; counting it as wave 1 puts the count one wave early and every level in the wrong place.

**(c) Real-time tells:**
1. **MAIN TELL:** the first bounce off the low is a sharp 3-wave move (often a spike that reverses near the cash open).
2. A retest follows and makes a **HIGHER low** (C above A).
3. C is about **0.65–1.05 × A** (3 cases with a known (0)); the retest is **0.55–0.95 of the bounce** (deeper than 0.786 in 3 of 4 cases).
4. C lands on a level: A's low, a zone edge, a trendline or a fib level.

B can be 74%–130% of A: B % and depth tell the **TYPE** (zigzag / running / regular / expanded flat), not whether this rule applies. Type by B % of A (P1.4): under about 90% = zigzag; about 90–105% = regular flat; past the A start = running flat, or expanded flat when B is about 123.6–138.2%. In P14, C always stays above A's end, so 'expanded' is judged by B % only. The table's type column is the owner's label.

**(d) How to label:** A = end of the last leg down (from the owner's (0)); B = first bounce high; C = retest low; wave 1 starts at C. **Must hold for wave 1 = C** (once C is fixed; the parent end at A keeps its own must hold, see Two lines).
- **Prices vs legs:** A, B and C name **prices** (wick extremes, P12). The **legs** are: leg A = (0) → A, leg B = A → B, leg C = B → C. "B % of A" = leg B / leg A; "C × A" = leg C / leg A; "depth" = leg C / leg B.
- **Two lines:**
  1. **Parent end at A:** must hold = A low (P5). A 10m close below A = pattern dead, larger correction not done, owner recounts (P5.5, C1).
  2. **Until (e), C is a running low:** a new low above A moves C (C extending, not broken). After the owner marks C, or after (e), must hold for wave 1 = C (P5 levels in (h)). Whether a 10m close between A and C stops new trades before (e) is part of the pending C1 item (P13).
- **Stop line at the parent hard limit (owner choice):** the owner may set the stop-new-trades line at the parent wave's hard limit instead of the P14 A low. Then a 10m close below A voids only the A-B-C (the parent wave 2 is still running — watch for a new low; parent end NOT_DONE; alert, no stand-down, readers drop their expectation), and only a 10m close below the parent hard limit stops new trades, marks the count dead and starts P16. The line is one owner anchor, watched from B's bar close (a card already past it when published is dead). Source: owner 12/11 06:43 AZ ("Yes1  6982.50 is correct").
- An owner invalidation override (P9) replaces the A line as data. For Dec 2026 the line is **7190.00** (owner 08:41 AZ; confirmed owner 12/08 16:43 AZ "use 7190 current line"): a 10m close below 7190.00 kills the A-B-C and stops new trades. C stays the wave-1 must hold for display and P5; a 10m close below C (above 7190.00) = C extending, child count void, owner sets the new C — not a kill.

**(e) What confirms it:** 5 waves up from C + a 10m close above B; owner confirms. (e) is separate from any card confirm line of the parent wave (e.g. Dec: the Minute (ii) confirm, 5 up + 10m close above 7319.75, stays on its card as before).

**(f) What not to do:** don't label A as wave 1; don't call the bounce wave 1 or wave 3; don't project wave-3 targets from the bounce; don't treat the trend as started before (e).

**(g) Risk note:** the first bounce is the most tempting move and the least reliable; in 3 of 4 cases C took back 80–95% of it before the real trend started.

**(h) Status and links:** A, B, C are **CANDIDATE**; C becomes **CONFIRMED** only through (e). P14's C is not a P6/P7 correction end; its candidate and confirm rules are (c) and (e) only. Completion levels (P5) for C: must hold C; best zone 0.5–0.618 of the first move from C; deepest 0.786; break = end of that first move; A shown as the line where the pattern dies. Rule C1 (P10): whether the "1-2 or B-C" period (from B until (e)) counts as count-uncertain = **PENDING** owner decision (see P13).

**(i) Cases:**

| Case | Data | A: (0) → low | B, % of A | C (× A) | C above A's low | depth if counted 1-2 | type (owner label) | crossed B after C |
|---|---|---|---|---|---|---|---|---|
| Apr 2025 | 4h image, back-adjusted | 5494.75 → 4832.00 | 5324.25, 74% | 4868.50 (0.69) | 36.50 | 0.93 | A-B-C, not a flat (B 74%: zigzag-type) | ~same day |
| Spring 2026 | 4h image, back-adjusted | 6612.00 → 6347.75 | 6654.00, ~116% | 6483.25 (0.65) | 135.50 | 0.56 | running flat | ~3 trading days |
| Nov 2026 | 10m bars (C on 1h) | 7216.75 → 6898.00 | 7313.25, 130% | 6982.50 (1.04) | 84.50 | 0.80 | expanded flat (B 130%) | ~1.5 days |
| Dec 2026 | 10m bars, gaps | Minute (ii) low 7209.50 (12/07 12:50 AZ); owner's Subminute A 7212.25 (12/07 17:00 AZ) | 7273.25 (12/08 02:00 AZ) | 7212.75 (12/08 09:00 AZ) | 3.25 (vs 7209.50) / 0.50 (vs 7212.25) | 0.95 (from 7209.50); 0.99 from 7212.25 | flat (owner 12/08 15:03 AZ chart) | not yet: needs a 10m close above B 7273.25 (highest since C: 7272.25) |

**Source:** owner 12/08 13:33, 13:37, 13:41, 13:46, 15:03 AZ (charts; 15:03 "make sure we never miss this again. lock this rule in"); Engine 22 wave analyst case study; replaces P13 pending item "wave 1 starts at the end of the last finished correction / move labels up a degree first" (now covered by P14 + P8).

---

## P16. Stand down, but never go quiet (owner 12/10 11:13 AZ)

**Rules**
1. When the count gate is KILLED or UNKNOWN, or any live card says "owner to recount", Engine 22 **stands down** (no new trades, P10) **and keeps getting the owner's attention** until the owner sets a new count.
2. **Reminders:** a phone reminder at a fixed interval (default every 30 min in the regular session, every 60 min overnight) saying: stand down since when and why, price now, the high and low since then, the nearest lines above and below, and "recount needed".
3. **Keep tracking:** the dead card keeps publishing a map instead of going blank: the bear-case / alternate levels from the rulebook (P4) and the structural lines that still apply (the parent wave's retrace levels, its hard limit, prior wave starts). Every touch or 10m close through one of these lines alerts like any other level (#708).
4. **New extremes alert:** a new low (or high) beyond the last alerted extreme by a set step alerts, so a big move is never silent.
5. Reminders stop only when the owner sets a new count (or says to pause them). **Owner 12/15: they are driven by card health (E1), not by the gate, and follow the E6 alarm ladder (repeat every 2 min until acknowledged, then every 30 min until answered, all hours).**
6. **Emergency recount, not off.** The moment a count is invalidated, the bots switch to EMERGENCY mode and work the problem every run until the owner recounts: (a) say exactly what broke (which line, which 10m close, which rule) and **why the count was wrong** (wrong degree, wrong wave length, first bounce counted as wave 1, diagonal rescue, ignored higher degree, …); (b) recount from the higher degree down with the **proper wave lengths** (measured ratios, P3 fib method, R1–R6, P14), and give 2–3 ranked candidate counts with their must-hold, kill and confirm lines; (c) propose them to the owner (yes/no) and log them; (d) feed the miss to the Learner so the same mistake is not repeated.

**Why:** 12/09 13:30 the gate killed the count; the cards went blank and nothing alerted while price fell from ~7208 to 7074.50 on 12/10, through the bear-case targets 7080.00 / 7073.25. Owner: "i like how it said stand but it need to keep getting my attention it can never be down this long."
**Source:** owner 12/10 11:13 AZ; rule 6 owner 12/10 11:16 AZ ("once a price is invalidated it needs to start working in emergency zone trying to figure what is wrong and figure out the proper wave length what went wrong … not just turn off").

---

## P15. The degree is the owner's: never move a count to another degree (owner 12/09 10:06 AZ)

**Rules**
1. **Only the owner's own words move a count between degrees.** The owner must name both degrees ("move this to Subminute", "this is Micro, not Submicro"). A chart label, a wave name, a colour, an ambiguous chat message or an agent's reading is never enough.
2. **No agent retires, supersedes or blanks a degree card on its own.** When a count is relabelled, every card keeps its degree; a card goes neutral only on the owner's words naming that card.
3. **If the degree is unclear, ask first** ("Which degree: Submicro or Subminute?"), record the answer in `OWNER_DECISIONS.md` with the owner's exact words, then change data. Until answered, keep the count on the degree it was on.
4. **Every degree change records** the owner's verbatim quote and time in `OWNER_DECISIONS.md` and in the owner-anchor entry (`source.ownerQuote`). An entry that moves a degree without a quote is wrong and must be raised with the owner.
5. A degree with no owner count shows **(0) / not started**, never someone else's count.

**Why:** on 12/08 15:03 the Navigator moved the Submicro count to a new Subminute card and set Submicro "superseded". The owner never said to move it. The Submicro card went blank, the count stopped rolling, and the 12/09 wave (3) end at the zone midline was never published or alerted. Owner: "i never said to move to subminute. subminute should be 0 right now. make sure that does not happen again. it should of been submicro."
**Source:** owner 12/09 10:06 AZ.

---

## P17. Two lanes on the Micro and Submicro cards (owner 12/22 ~10:00 AZ: "update these strategy cards every 10 minutes with 2 different lanes"; 09:53 "We are making this live right now"; 09:54 "Let's just do submicro and micro right now")

- **OWNER lane** = the card as the owner set it (authoritative, always wins). **BOT lane** = code only, labelled BOT — UNVERIFIED, recomputed on every closed 10m bar from the owner's last point (closed 10m wicks, no lookahead): leading wave + direction, RUNNING / NEAR_END (P6a) / CANDIDATE_END (0.236 pullback, P5; P6b when a box is also within 3.00), expected next wave, six boxes on one ruler (P3, Micro / Submicro never past 1.618), wrong-if line. Degrees: one list (`TWO_LANE_DEGREES`), Micro + Submicro now.
- **Freshness:** last bar checked (AZ), age, agrees with owner (yes / no / none). No check for 20 min in the Globex session = UNKNOWN for every reader (as P10).
- **Disagreement = flag only** ("BOT DISAGREES: ..."; one phone line per new disagreement on the existing Engine 22 alert path): it never makes the card UNKNOWN and never touches the count gate. Readers (Engine 3 too) take only `lanes.reader` (expected next, status, wrong-if, age) as EVIDENCE, no veto (Engine 3 veto = open, needs its own owner rule).
- The bot lane never writes the owner anchors, never changes an owner label or card field, never creates or removes trade permission (E4: it gets weight only after the scorecard earns it and the owner approves).

**Why:** the owner lane lagged hours behind the market; a second, code-only lane checked every 10m bar shows where the count stands without touching the owner's count.
**Source:** owner 12/22 09:53–10:00 AZ; rule sheet `docs/engine22/TWO_LANE_CARDS_RULE_SHEET.md`.

---

## P13. Pending (not yet rules; each waits for the owner)

Listed so nothing is lost. Bots may mention them as "pending", never apply them as rules.
- **#7 risk-off flag** (= C1 phase 2, P10 item 7): needs its own design and cost OK; pending build.
- **#12 degree size/time test** before locking a degree (Learner proposal; e.g. a Minute (i) bigger than the Minor 1 it sits in is a flag): pending owner.
- **Rule C1 during the "1-2 or B-C" period** (P14 h): from the B high until P14 (e) confirms, does the count count as uncertain (no new trades, P10)? Pending owner.
- Resolved (no longer pending): **which line kills the Dec 2026 A-B-C** — owner 12/08 16:43 AZ: "use 7190 current line" = the owner override 7190.00 (P9, P14 d). A close between A 7212.25 / C 7212.75 and 7190.00 is not a gate stop (C extending, count void).
- Resolved (no longer pending): Learner Run 9 "wave 1 starts at the end of the last finished correction" and "move labels up a degree / recount at the higher degree first" are now P14 (+ P8) (owner 12/08 15:03 AZ); the Run 9 idea "a higher low in 3 waves = wave 2, wave 1 started at the true low" is replaced: that higher low is C, and wave 1 starts at C.

**Source:** Lessons #7, #12; P14 (h) (C1 during B → confirm); P14 (d) / Sentinel #699 (Dec kill line); `LEARNING_LOG.md` Run 9 (12/07 08:30 AZ) and Run 10 "Waiting for Brian"; child-kill / C1 question: HANDOFF_LOG 12/08 (Wave Reader, #681) and Sentinel #684.

---

## Lessons are evidence, not instructions
The Master Sheet "Lessons Learned" tab stays as evidence (what happened, why). Each row is linked to the principle it changed (see `RULEBOOK_COVERAGE.md`). A new lesson either changes a principle (owner approves the wording) or is a case study. Bots read the principles, never the lesson list.

## 9. Records
- Master Google Sheet History tabs are append-only; every owner call gets a row.
- Repo: `docs/engine22/WAVE_RULES.md` (this rulebook), `COUNT_HISTORY.md` (past counts), `RULEBOOK_COVERAGE.md` (old rule → principle), `OWNER_DECISIONS.md`, `STATE.md`, `WAVE_READ_PLAYBOOK.md`.
- No secrets, account data or raw market data on GitHub.

## Old section numbers → principles
| Old | Now |
|---|---|
| §1 Authority | §1 (kept) |
| §2 Core rules | P1 |
| §3 Every corrective leg subdivides (A18) | P2 (completion threshold also P7) |
| §4 One Fibonacci method, §4a One list | P3 (W4 floor / accepted overlap also P1) |
| §5 Data and timing | P12 |
| §6 Kill rules and transitions | P9 (inner-pattern line P2; alert settings → ENGINE22.md "Alerts") |
| §6a Rule C1 | P10 |
| §6b Wave-end CANDIDATE + alert | P6 (mechanics and phone settings → ENGINE22.md "Alerts") |
| §7 Confluence | P11 |
| §8, 8b, 8c, 8d counts | `COUNT_HISTORY.md` (rules inside them → P1, P3, P5, P12) |
| §8a W5 inner retrace | P3 |
| §9 Records | §9 (kept) |
| P13 Run 9 items (wave 1 start / up a degree) | P14 (+ P8) |
