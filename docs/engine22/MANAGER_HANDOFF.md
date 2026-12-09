# Engine 22 Manager Handoff — read this first

**From:** Navigator (Engine 22 lead, Nov 29 – Dec 9 2026) · **To:** the next Engine 22 manager · **Written:** 2026-12-09 09:05 AZ
**Owner:** Brian (ES futures, Arizona time, final authority).

This file is the **index and the current state**. The rules and the teaching live in the files it points to. Those files are the source of truth, and this file never copies them. If this file and a source file disagree, the source file wins.

---

## 0. How to not lose anything (the method)

1. **Nothing important lives only in chat.** Every owner ruling goes into a file the same day:
   - a new rule → `WAVE_RULES.md`;
   - a decision or a price → `OWNER_DECISIONS.md` (dated, never deleted);
   - a count → the owner-anchor file plus the Master Sheet;
   - a lesson → the Learner Handbook.
   When the owner says "lock this in", that means "write it into the file now".
2. **Live numbers come from the live data, not from docs.** Docs go stale; the endpoint doesn't. Before you quote any level, fetch:
   - `https://frye-market-backend-1.onrender.com/api/engine22/wave-read-inputs` (fields `fibLevels.<degree>`, `countGate`, `ownerAnchors`)
   - and compare it with the owner's latest chart.
3. **Start ritual (do it every session, in this order):**
   1. This file.
   2. `docs/engine22/WAVE_RULES.md`: principles P1–P14, P13 pending.
   3. Project doc `claude/ENGINE22_LEARNER_HANDBOOK.md`: how Brian reads waves, with every case.
   4. `docs/engine22/OWNER_DECISIONS.md`: the last 15 entries.
   5. `docs/engine22/DESIGN_COUNT_ENGINE_V2.md`: the approved plan.
   6. `docs/engines/ENGINE22.md`: team, alerts, locked items.
   7. The last 5 entries of `docs/HANDOFF_LOG.md`.
4. **Prove it before you build.** In your first message to Brian, state back in 5 lines:
   - the live count;
   - the must-hold and kill lines;
   - P14;
   - the no-band-aid rule;
   - what you will do next.
   He corrects it once, and you write the correction down.
5. **End of every session:** append a short entry to `docs/HANDOFF_LOG.md`, and update section 4 of this file if the state changed.
6. **Long chats lose detail.** When a chat has been compacted more than twice, write a handoff and start fresh. This file exists because this chat ran too long.

---

## 1. How Brian wants to work (non-negotiable)

- **Short, plain answers.** Lead with the answer and the numbers, with no walls of text. If he says "too long" or "too confusing", cut it in half and drop the question.
- **No band-aid fixes** (owner, 12/08, said many times). Never hand-patch a bot prompt or add a one-off rule for one wave. A rule is written once as a general principle in `WAVE_RULES.md`, numbers are computed in code, and bots read the published data. If a fix names one specific wave, it is the wrong fix. Look at the code and find the root cause.
- **Merges:** only on his exact words "merge N". Never treat anything else as approval.
- **He must be notified.** He was angry that a wave end at 09:00 on 12/08 did not reach his phone, and again on 12/09 when wave (3) hit its extension. Alerts are the top priority (§4).
- **He is usually right about the count.** When his chart and the engine disagree, his values win (P9). Write them down, then let price confirm.
- **Research only.** Never say buy or sell. Engine 22 can only take away trade permission, never create it.

---

## 2. How Brian reads Elliott waves (summary; full text in the sources)

Full sources: `WAVE_RULES.md` (P1–P14) and the Learner Handbook (Parts 1–6, measured ES table, lessons #1–#15). The summary below is a reminder, not a replacement.

**Hard rules (a break means the count is wrong, so recount at the higher degree; never "rescue" a count by calling it a diagonal):**
- W2 never goes past the W1 start.
- W4 never enters W1 territory. **The W4 hard limit is the W1 top**, never the W3 start.
- W3 is never the shortest wave.
- Impulse subdivides 5-3-5-3-5. Zigzag is 5-3-5, flat 3-3-5, triangle 3-3-3-3-3.
- Diagonals are rare: only with every diagonal check passed **and** the owner's OK.

**Degree ladder (big to small):**
1. Primary (black)
2. Intermediate (blue)
3. Minor (cyan)
4. Minute (red i–v)
5. Subminute
6. Micro (black, small circles)
7. Submicro (lime)

Five waves of one degree make one wave of the next degree up. **The higher degree leads:** if a 10m count fights the 4h/Minute count, the 10m count is wrong.

**Fibonacci: one method, every degree** (P3):
- **W2 retrace** 0.236 / 0.382 / 0.5 / 0.618 / 0.786 of W1. Hard limit: the W1 start.
- **W3** = W2 low + W1 × 1.0 / 1.272 / 1.618 / 2.0 / 2.618 (1.618 most common; in ES, W3 usually extends).
- **W4 retrace** of W3: 0.236 / 0.382 primary, 0.5 secondary. Hard limit: the W1 top.
- **W5** = W1 × 0.618 or 1.0, etc. **Shrinking waves:** if W3 < W1, then W5 < W3.
- **C targets** = B ± A × 0.618 / 1.0 / 1.272 / 1.618 / 2.0 / 2.618.
- Round every level to 0.25.
- **One list per correction:** the retrace list plus the hard limit. A C target only tags a retrace level within 3.00 points ("C confirms 1.272 × A at X"). Never show a second list.
- **A wave in motion shows only its own fibs**, plus one "NEXT" row.

**Pivots and confirmation:**
- Pivots use **wick** extremes. Confirmation uses **10m closes**.
- A wick past a line is a flag only. A 10m close past it is a break.

**Every corrective leg subdivides** (P2): A, B and C each have inner a-b-c. A correction is CONFIRMED only when:
- C's inner pattern is done,
- C ≥ 0.618 × A (ideally ≥ 1.0 × A),
- there is a 10m close beyond B,
- and Brian confirms.

It can be a **CANDIDATE** earlier (lesson #14).

**Candidate before confirmed** (P4, P6, P7). Every wave end is a CANDIDATE until price proves it. Nothing auto-confirms. Give the bear case first.

**Lesson #14: "C possibly done" (raise the flag, don't wait for perfection):**
1. The C low reaches the C end zone with C ≥ 1.0 × A.
2. The low is inside an owner zone.
3. A strong reaction follows: a 10m close back above the zone, then higher lows.

The C low must hold.

**P5 completion levels:** after any wave end E, the first move away gives four levels:
- **must hold** = E's extreme;
- **best zone** = the 0.5–0.618 retrace of the first move;
- **deepest OK** = 0.786;
- **break** = the end of the first move.

Statuses: WATCH / HOLDING / TOUCHED / DEEP / BREACHED_BY_WICK / BROKEN / CROSSED.

**P14 (locked 12/08 15:03, "make sure we never miss this again"):** after any correction or crash low, label **A-B-C before wave 1**.
- First low = **A** (the bigger wave ends here). First bounce high = **B**. Higher retest low = **C**.
- **Wave 1 starts at C, never at A.**
- Must hold = C. The pattern dies below A.
- Confirmed by 5 waves up from C plus a 10m close above B.
- Evidence (4 of 4 cases):

| Case | A | B | C |
|---|---|---|---|
| Apr 2025 | 4832 | 5324.25 | 4868.50 |
| Spring 2026 | 6347.75 | 6654 | 6483.25 |
| Nov 2026 | 6898 | 7313.25 | 6982.50 |
| Dec 2026 | 7209.50 / 7212.25 | 7273.25 | 7212.75 |

- The first bounce is the most tempting move and the least reliable: C took back 80–95% of it in 3 of 4 cases.

**Rule C1 / P10: count uncertain = no new trades.** A 10m close past any live kill line or broken must hold, at any degree, means no new trades until Brian fixes the count. A wick never stops trading. Missing or stale data = UNKNOWN.

**Confluence (P11):** a fib within 3.00 points of an owner zone midline or edge, or of Engine 18 liquidity, is a high-probability end. Midline first.

**Mindset:**
- Always carry an alternate count.
- Let the market commit to you first.
- Patience.
- The first bounce after a low is a test, not a trend.

---

## 3. The live count (as of 12/09 09:00 AZ — re-check against live data and Brian's chart)

| Item | Value | Source / status |
|---|---|---|
| Minute (i) | 6982.50 → 7438.25 | owner, on cards |
| Minute (ii) end | 7209.50 (12/07 12:50 AZ) = the P14 first low A | owner, on cards |
| Subminute A / B / C | 7212.25 (12/07 17:00) / 7273.25 (12/08 02:00) / 7212.75 (12/08 09:00) | owner 12/08 15:03, on cards (#701) |
| Subminute wave (1) | 7212.75 → 7272.25 (12/08 13:00) | owner, on cards |
| Subminute wave (2) low | **7212.00** (12/09 overnight; owner chart 12/09 08:56) | **NOT on cards yet.** Owner to confirm. It is 0.75 below C 7212.75, and the owner's chart labels (0) near 7210.75 |
| Subminute wave (3) high | **7295.75** (12/09 morning, hit its extension) | **NOT on cards yet.** Owner chart |
| Wave (4) down, now | 0.236 = 7276.00 (owner drew (4) ~7274) · 0.382 = 7263.75 · 0.5 = 7254.00 | from (2) 7212.00 → (3) 7295.75; recompute if the owner changes (2) |
| Wave (4) hard limit | wave (1) top **7272.25** (owner chart shows (1) ~7276; confirm) | P1 rule: W4 never enters W1 |
| Wave (5) target | owner drew ~7336 | owner chart |
| Kill line / stop new trades | **10m close below 7190.00** | owner 12/08 16:43 "use 7190 current line" |
| Minute (iii) targets | 7665.25 / 7789.25 / 7947 / 8121 / 8402.75; Minute kill 6982.50 | on cards |

**First job:** put the (2) and (3) pivots and the wave (4) map on the cards, as one data change under existing rules (owner-anchor file plus the card builder). Not a new rule.

---

## 4. Open work, in priority order

1. **PR #708: status-change phone alerts for every degree. MERGED 12/09 09:45 AZ** (owner "merge 708"; rebased on main, code identical to Sentinel-approved `f8f672f`, merge commit `82fee77`, deployed to Render). Render switches already set (`ENGINE22_TRANSITION_ALERTS_ENABLED`, `PUSHOVER_ENABLED`, `ENGINE22_ALERT_PRIORITY`=2). Watch the first live alerts and fix anything noisy at the root.
   - Buzz until acknowledged: wave end found, line broken, count killed, confirm.
   - Normal ping: a level reached, a wick past a line, a low extending again.
   - One message per 10m bar. Replaced cards stay silent.
2. **Root-cause fix: the engine finds the pivots itself** (design phases P2 → P3 → P4). **This is the real cure** for "the system is always one wave behind":
   - Today every pivot reaches the cards only when Brian tells us and we update them by hand.
   - P2: an address field and a converter on every anchor.
   - P3: Count Engine v2 in shadow (V3 extended), rolling the count forward on closed 10m bars.
   - P4: wire the consumers behind one switch, Engine 6 byte-identical, then one owner flip.
   - Start P2 immediately after the §3 card update.
3. **Today's card update** (§3): (2) 7212.00, (3) 7295.75, the wave (4) map, the 7272.25 limit. Get the owner's confirmation first.
4. **PR #673** (Engine 28 branch): the Engine 6 COUNT_UNCERTAIN gate (switch off). Waiting on the Engine 6 Manager re-check, then the owner merge, then a replay test before the switch goes on.
5. **BOT_STANDARD.md plus one line in CLAUDE.md:** "no band-aid fixes" guidance for every engine manager. A blurb is drafted (design §6); the PR is not opened.
6. **P7 (LOCKED):** teach the bots to take pictures of Brian's TradingView charts each run. Screenshots are never committed.
7. **Smaller items:**
   - the contract roll ESZ6 → ESH7, Dec 11–18 (`contractRollV1.js`, display switch 2026-12-13T23:00Z, coefficient owner-pending);
   - Subminute History tab rows on the Master Sheet (not written);
   - whether C1 should also gate the manual Engine 26 hard-signal route (owner question);
   - the running-low 60 s rule ticket;
   - #669 / #670.
8. **Stale PRs to close or rebase (ask Brian before closing):** #588, #579, #567 (12/03), FE #280; the October/November Engine 22 PRs #266, #255, #241, #240, #239, #214, #212, #211, #210, #209; FE #222, #205, #181, #62.
9. **`docs/engine22/STATE.md` is stale** (last real update 12/01–12/08 rows). Refresh it, or point it at this file.

**Owner question dropped by Brian (12/08 17:47, "too confusing, skip"):** whether new trades stop between the B high and the confirm. The current behaviour stays: trades are allowed, and only a 10m close below 7190 stops them. Don't raise it again unless he does.

---

## 4b. TRAINING GOAL — the bot knows when a wave is near its end or finished, and asks to roll the fibs (owner 12/09 09:31, "start today")

**What I had trouble with (be honest with yourself about this):**
- The bots could read levels, but they **could not tell when a wave was nearly done or done**. They waited for perfect proof ("inner a-b-c not complete") while Brian could see the end. Missed calls:
  - Minute (ii) C at 7209.50 on 12/07;
  - Subminute C at 7212.75 on 12/08 09:00;
  - wave (3) hitting its extension at 7295.75 on 12/09.
- Each time, the cards kept showing the **old wave's fibs** until Brian told us and we hand-edited them. The bots never said "this wave looks finished; should I switch to the next wave's fibs?"
- My fixes kept being **one wave at a time**: a rule for "this C", or a scope for "Minute (ii) C". Brian rejected that: "quit saying this C level, it's for every level." The skill has to be **general**, at every degree, for every wave type.
- Root cause: the count is hand-fed. Nothing in the system rolls the count forward on its own (§4.2).

**What Brian wants the bot to learn (general, every degree):**
1. **Near the end (APPROACH, P6a):** the running extreme is within 3.00 points of the wave's target rung, and the minimum ratio is met:
   - W3 ≥ 1.0 × W1 at an extension rung;
   - C ≥ 1.0 × A at a C target;
   - W2/W4 at their retrace zone;
   - W5 inside its cap.
2. **Finished candidate (REACTION, P6b + lesson #14):** APPROACH plus a strong reaction: a 10m close back through the level or zone, then a higher low or lower high at the child degree, within about 2 hours.
3. **Then ask to roll the fibs.** "Submicro/Subminute (3) end CANDIDATE 7295.75 at the 1.0 rung. Switch the card to wave (4) fibs 7276.00 / 7263.75 / 7254.00, limit 7272.25? Must hold 7295.75 for the end." **Brian answers yes or no.** Nothing auto-confirms.
4. **Learn from the answer.** Every proposal and Brian's answer is recorded. The Learner grades them daily (right, early, late, wrong) and tunes the defaults: the 3.00-point band, the reaction window, which rungs end waves on ES at each degree.

**Plan, starting today (no band-aids):**
- **Today:**
  - Add a **Wave-End Proposals** tab to the Master Sheet: time, degree, wave, price, rung, APPROACH/REACTION, proposed next map, owner answer, outcome.
  - Add one **general** step to the fixed bot prompt, written once and naming no wave: *"For every live degree, compare the running extreme to the published target rungs and P6 rules; if APPROACH or REACTION, write a proposal row and ask the owner whether to roll to the next wave's map (the engine's NEXT row)."*
  - Bots use only published numbers, and say "missing" if a number isn't published.
- **This week:** the Learner grades the proposal rows daily and reports a hit rate per degree and per wave type. When a miss repeats, it proposes a **principle** change (not a prompt line). Brian says yes or no.
- **Build:**
  - #708 (once Brian merges it) turns a proposal into a phone buzz.
  - Count Engine v2 (P2 → P3 → P4) computes APPROACH/REACTION and the next map in code at every degree. Then a "yes" from Brian rolls the card by itself, with no hand edit.
  - This is the end state Brian asked for: "the bot changes the Submicro fibs on its own".
- **Measure:** Brian will judge this on whether the bot calls wave ends **before he has to tell us**. Report that number weekly.

**Done 12/09 (morning):** Master Sheet tab **Wave-End Proposals** (A–L: time, run type, degree, wave, direction, extreme, rung, status, evidence, proposed next map, owner answer, outcome). Step **3b** (APPROACH / REACTION / RULE BREAK, every degree, no wave named) added to the three wave-read scheduled tasks (RTH :37, RTH :07, overnight). Learner step **4b** grades every proposal row right / early / late / wrong, counts missed wave ends, reports the weekly score.

### 4c. TRAINING GAME PLAN — LOCKED (owner 12/09 09:54 AZ: "i love this game plan great job lock this in")

**Principle:** reliable wave-end calls come from **engine code**, not from more lines in bot prompts (an LLM read varies run to run). The engine computes; the bots read and explain; Brian answers; the Learner tunes a few settings from graded results.

1. **Score the past first (this week).** Replay every owner-confirmed wave end since 11/20 (History tabs + `/api/v1/es-bar-archive`) through the APPROACH / REACTION check, point in time. Report when it would have flagged vs when Brian told us: a baseline hit rate, and whether the 3.00-pt band and ~2 h window are right. Research only; no bars committed.
2. **Put the check in the engine (1–2 weeks).** Engine 22 computes APPROACH / CANDIDATE / RULE BREAK for every degree on every closed 10m bar and publishes it in wave-read-inputs, in SHADOW, Engine 6 byte-identical. #708 already buzzes any move into CANDIDATE, so Brian's phone gets the call without waiting for a bot read. Bots stop computing and only read / explain.
3. **Brian's "yes" rolls the card (after step 2).** The recorder applies the new fib map from the engine's NEXT row; no hand edits. This is Count Engine v2 P2 → P3 (the engine finds the pivots itself).
4. **Tune from the answers (ongoing).** The Learner grades every proposal; when a miss repeats it proposes ONE setting change (the band, the window, which rungs end waves per degree). Brian says yes or no. Never a rule for one wave.

**Measure (weekly):** % of wave ends called before Brian told us; right / early / late / wrong; false alarms per day (keep the phone quiet).

**How Brian answers proposals: yes or no in chat** (owner 12/09 09:54). The manager records each answer in column K of the Wave-End Proposals row and in OWNER_DECISIONS when it changes a card.

---

## 5. Team and tools

**Agents** (spawn with the Agent tool; each uses its own git worktree, never `/home/claude/frye-market-backend`):

| Agent | Job |
|---|---|
| `engine22-wave-reader` | developer: builds code, one PR per assignment, cannot merge |
| `engine22-recorder` | developer: owner anchors, cards, Master Sheet sync |
| `engine22-scorer` | developer: scoring and calibration |
| `engine22-reviewer` (Sentinel) | independent review of an exact head SHA before every owner merge |
| `engine22-wave-analyst` | the wave read |
| `engine22-manager` | planning helper |

**Scheduled tasks** (count-free fixed prompts since 12/08; they read `fibLevels`, `ownerAnchors`, `scannerShadow` and the rulebook):

| Task | Schedule |
|---|---|
| `trig_01XF8uMkVdbE72gMJ2mJdAHi` | wave read, RTH :37 |
| `trig_01CginC4mXSBCtbbskv5SP4o` | wave read, RTH :07 |
| `trig_01LRkPqChRv4E1uUjuc9XmhE` | wave read, overnight |
| `trig_01LiGop5HTcaLmR8Jrqth6p3` | Learner, daily |

**Master Sheet:** ID `1oLsBV4Hbzg-6jApd2k960XU_CTxmCQwAxFcot4yQKJc`. The History tabs are append-only.

**Live services:**
- Backend `srv-d2ds5nodl3ps73b7i2og` (https://frye-market-backend-1.onrender.com).
- Frontend static site `srv-d2dnhbmr433s73ek7flg`.
- The Render cron posts `run-all-engines` every 3 minutes.

**Endpoints:**
- `/api/engine22/wave-read-inputs`
- `/api/v1/dashboard-snapshot?symbol=ES`
- `/api/v1/es-bar-archive?tf=10m&from=YYYY-MM-DD&to=YYYY-MM-DD`

**Key code** (`services/core/logic/engine22/`):

| Path | What |
|---|---|
| `wave/buildEngine22WaveStrategy.js` | main builder; alert wiring ~L2043 |
| `wave/applyOwnerPriceTouchesV1.js` | touches, must hold, P5 statuses |
| `wave/minuteIiiSubmicro2V1.js` | 12/08 cards |
| `wave/buildOwnerNov29LowerDegreeResearchV1.js` | lower-degree cards |
| `anchors/readOwnerAnchorsV1.js` + `services/core/data/engine22/owner-anchors.json` | owner anchors (roles incl. `minute.w2.invalidation` 7190) |
| `gate/countGateV1.js` | Rule C1 gate |
| `transition/transitionAlertsV1.js` (+ `statusChangeAlertsV1.js` after #708) | phone alerts |
| `readInputs/buildWaveReadInputsV1.js` | what the bots read |
| `roll/contractRollV1.js` | contract roll |
| `v3/` | the base for Count Engine v2 |

**Shared reader:** `services/core/logic/engine3/v7/sourceEngine22.js` (`readSubmicroCard`) feeds Engine 3 v7 (LIVE) → Engine 6 PAPER. Any change to its output needs the **Engine 3 Lead's OK** first.

**Merge helper:** `/home/claude/rulebook/mergepr.sh <pr> <reviewed_sha>`. For the frontend, prefix with `R=bfrye1973/Frye-Dashboard`. Use REST `gh api` (GraphQL is blocked).

---

## 6. Guardrails (from CLAUDE.md; never break)

- **Research only.** No buy or sell wording, no order routing.
- **Engine 6 output stays byte-identical** unless the owner approves otherwise.
- **No secrets on GitHub, ever.** Never log the Pushover token or user key.
- **No raw licensed market data or chart images in the repo.** Tests use synthetic fixtures.
- **Owner zones file:** read-only for everyone except Engine 1.
- **Owner approval:**
  - every merge (only on "merge N");
  - every live change;
  - every new cost;
  - every LIVE chart change, after a preview.
- **Rithmic:** set both flags to NO after every run.
- **Don't copy copyrighted book text.** Write it in our own words.
- **Commit and PR attribution:** use the lines the session provides.

---

## 7. What went wrong (so you don't repeat it)

1. **Count drift.** Bots and cards carried hard-coded counts, so every recount needed hand edits. Fixed for the bots (count-free prompts, 12/08). The cards still need hand updates until Count Engine v2 (§4.2).
2. **Band-aid rules.** One rule per wave piled up and confused the bots. Fixed by the principles rewrite (P1–P14). Keep it that way.
3. **Missed alerts.** The wave-end alert was hard-coded to one wave (Minute (ii) C), so the Subminute C at 09:00 on 12/08 never buzzed. Fixed generally in #708 (pending merge).
4. **Counting the first bounce as wave 1.** That put the count one wave early. Fixed by P14.
5. **"Inner a-b-c not complete" made us miss real C ends.** Fixed by lesson #14: raise the CANDIDATE flag earlier.
6. **Wrong degree (12/08 15:03).** The Navigator moved the Submicro count to a new Subminute card and blanked Submicro; the owner never said that. The count stopped rolling and the 12/09 wave (3) end at the zone midline (1.272 = 7287.75 vs midline 7288.00) was never published or alerted. Fixed by P15: the degree is the owner's; ask when unclear. Second cause: a card hid its next targets after a wick past the must hold (a wick is a flag, never a break) — fix in training plan step 2.
7. **A chat too long.** Detail got lost through repeated compaction. Fixed by this method (§0).
