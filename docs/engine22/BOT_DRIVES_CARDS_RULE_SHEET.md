# Engine 22 — the bot drives the Submicro card (rule sheet)

**Status:** DESIGN. Switch `ENGINE22_BOT_DRIVES_CARDS` **OFF by default**. The owner turns it on in Render after the merge (owner approves
every env change). Engine 3 tests against this sheet before the switch goes on (Engine 3 Manager, 12/22).
WAVE_RULES **E8** (replaces E4's "the owner count drives the gate" for the degrees in the switch). Code:
`services/core/logic/engine22/lanes/botDrivesCardsV1.js` (count, card, store, log, alerts, daily grading).

## 0. Owner words (Brian, 12/22/2026, Arizona time)
- 12:18 "he doesn't need me to say yes. He knows what he's doing."
- 12:21 "Let's run the second lane, but I think we can make this second lane work really quick. Yes, the bot should update submicro and
  micro on its own. And minute. Yes, the bot should update the count for engine 3. yes he should kill line and stops"
- **12:22 (newest; this is the scope):** "I can't approve waves every 10 minutes. I want the bot to run the Submicro card on its own, on
  closed 10-minute candles, and recount by itself when a count breaks. Grade every call after the close, turn repeated misses into
  lessons, and send me one short daily note. Micro and above stay mine for now. My word still wins any time."

## 1. Scope
- **Submicro only.** Micro, Minute, Minor and above stay owner-driven (owner 12:22). The switch is a per-degree list so a degree can be
  added later when the bot earns it by its score: `off` (or empty) = today's behaviour, byte-identical; `submicro` = the bot drives the
  Submicro card. Any other name in the list is ignored and reported (`ignoredDegrees`) until this sheet allows it.
- **Live trading:** Strategy 1 PAPER entries are mirrored to Ironbeam (CLAUDE.md, owner exception Dec 5 2026). With the switch on, the
  bot's Submicro kill line feeds the C1 count gate (P10), so **a bot kill stops new trades, including the Ironbeam mirror**, for as long as
  the gate says KILLED. Engine 22 still only removes permission; it never gives it, never says buy or sell, never routes an order.

## 2. Where the count starts (owner first)
- The bot starts at the **latest owner decision for Submicro**: the start of the owner card's active wave (owner price + AZ time), with the
  owner's wave name and direction (e.g. A DOWN from 7434.50 ESH7).
- **Owner override:** a newer owner decision for Submicro wins from its publish time and becomes the bot's new starting point (the bot's
  old count, recounts and stored state for the old owner card are ignored from then on).
- Owner lines are watched from the owner card's publish time (P9): a close before the owner published the card never breaks it.

## 3. How the bot counts (closed 10m bars only; P12, no lookahead)
- Bars: closed 10m bars only (start + 10 min <= now), wick highs / lows, in the owner levels' contract (E2, one price frame).
- Leg by leg, in order: the running wave moves to every new extreme. The **next wave is labelled** when a later closed bar has pulled back
  **>= 0.382** of the wave and >= **6.00 pts** (Submicro; P7 minimum depth). From then on the earlier wave is fixed: a later new extreme
  belongs to the later wave (so a C below the A end is C, never "A extending").
- A wave end is a **CANDIDATE** when a later closed bar pulled back >= 0.236 of it and >= 6.00 pts (P5 first move).
- A running wave passed by its own start (before the next wave is labelled) was inside the wave before: the earlier wave extends
  (merged back). Merging is normal progress, never a kill.
- A pullback seen only on the extreme bar itself is not counted (bar order inside a bar is unknown).
- Names W1–W5 / A–C, UP / DOWN (E7.5), in order from the start (A → B → C → W1 → … → W5 → A).
- **Status** of the leading wave: `RUNNING`; `NEAR_END` (P6a: running extreme within 3.00 of one of its boxes, minimum ratio met);
  `CANDIDATE_END` (0.236 pullback). Never CONFIRMED (P4: only the owner confirms). A CANDIDATE_END whose 0.382 pullback then prints
  **becomes the next wave on that bar close** (the card moves on by itself: A → B → C, W1 → … → W5).
- **Six boxes, one ruler** (P3; Submicro never past 1.618; one shared six-box function): the owner's starting wave keeps the owner card's
  own boxes. A later W2 / W4 / A / B = the six-box retrace of the wave before it (1.000 display only; W4 capped at the W1 top).
  C / W3 = start ± A / W1 × 0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618. W5 = W4 end + W1 × 0.382 / 0.618 / 1.000 / 1.272 / 1.382 /
  1.618. Boxes come only from Submicro swings (P3 intraday ruler); they never repeat the Micro or Minute boxes (guard test).
- **Expected next:** one NEXT row (next wave + direction, provisional zone from the running extreme).

## 4. Kill line (the stop) — only a true rule break, never normal progress
One kill line on the card at a time (`killRule`, 10m close, watched from `armedFromUtc`). Lines by leading wave:

| Leading wave | Kill line (10m close past it) | Why |
|---|---|---|
| The starting wave and its A / B / C (count started at S) | back past **S** (A DOWN from S: close above S) | the count's own start broken (P10: "wave extending kills count too") |
| C (extra line, checked by the bot) | beyond B ∓ **1.618 × A** | past the last Submicro box (P3 intraday cap): the A-B-C read is wrong |
| W1 after a C | the same C cap line | C may still extend (merge); only past the cap is wrong |
| W2, W3 | the **W1 start** | P1.1 W2 never beyond the W1 start |
| W4, W5 | the **W1 end** | P1.3 W4 never closes into W1 territory |
| W5 (extra, only when W3 < W1) | W4 end ± W3 length | P1.2 W3 never the shortest |
| A after a W5 | the W1 start of that impulse | the whole impulse retraced (1.000 = hard limit) |

- **Not kills:** on a B UP a close below the A end (C under way or A extending); on a W1 a close below the C end (C extending); a W2 / W4 /
  B passing its own start (the wave before extends). A wick past any line is a flag, never a kill (P12).
- Owner override of P5.5 for this card (owner 12/22 12:21 example "on a B UP, a close below the A end = C under way, NOT a kill"): a
  close past a child wave's start is a merge, not a stop.

## 5. Self-recount (owner 12:22 "recount by itself when a count breaks")
- **Break:** the first closed 10m bar (closing after the line's armed time) whose close is past the kill line (or the C / W5 extra line).
- **Break window:** from that bar's close until the **next closed 10m bar**: the card shows the fired line as `killRule`, `countVoid`
  ("count broken — the bot recounts on the next closed 10m bar") and status `COUNT_BROKEN_RECOUNT_NEXT_BAR`. The C1 gate is **KILLED**
  for that window (no new trades). Phone: one alert.
- **Recount (next closed bar), P16 rule 6 style:** the bot lists ranked candidates and publishes the leading one:
  1. **A in the break direction from the last swing extreme before the break** (P14: the first move after a turn is A; label A-B-C
     before wave 1) — **leading**;
  2. W1 in the break direction from the same point;
  3. the owner's prior wave still extending (only when the owner's start was broken).
  The new count's kill line = a 10m close back past its own start, armed from the recount publish time (the next bar close). The gate
  sees a new count (new line, new watch time) and goes back to **OK** unless that line is also broken. Recounts chain (cap 50 a run).
- Every break and recount is logged with the line, the close, the rule, the candidates and why (append-only, §7).
- The recount origin is stored on the server disk per owner card (`engine22-bot-cards/state-<degree>.json`), so a break that has left the
  loaded bar window is never re-read as the old count (which would re-fire a stored gate kill).

## 6. Freshness
- Fresh = closed 10m bars. No closed bar for **20 min** in the Globex session = the card's status `UNKNOWN` (bot block `stale: true`);
  the gate is UNKNOWN by its own check (P10). Contract guard not OK = no bars = the owner card stays (gate UNKNOWN already).

## 7. Log, alerts, grading (owner 12:22 "Grade every call after the close … one short daily note")
- **Log (append-only, server disk):** `<dir of the transition store>/engine22-bot-cards/calls-YYYY-MM-DD.jsonl` (or
  `ENGINE22_BOT_CARDS_DIR`), one line per bot call: NEW_WAVE, MERGED, WAVE_END_CANDIDATE, BREAK, RECOUNT (ids are stable; a call is
  written once). Live evaluations only, from the first live run with the switch on (the history the first run replays is not logged).
- **Alerts:** each bot change of a wave or of the kill line (NEW_WAVE, MERGED, BREAK, RECOUNT) = one phone line through the existing
  Engine 22 alert path (`ENGINE22_TRANSITION_ALERTS_ENABLED`, Pushover, deduped on disk). Only calls from the last 20 min alert
  (nothing old on the first run). The gate's own KILLED alert is unchanged.
- **Grading (after the close, code):** once a day at or after 14:15 AZ the server grades every call made since the last grading (so the
  overnight session is included; at most 4 days back) on closed 10m bars and writes `grades-<degree>-YYYY-MM-DD.json` (once). Per call: **RIGHT / EARLY / LATE / WRONG / OPEN**
  - NEW_WAVE / RECOUNT: WRONG = a 10m close past its kill line before the wave moved >= 6.00 pts its way; RIGHT = it moved >= 6.00 pts its
    way first; LATE = right, but labelled more than 60 min after the wave's start bar.
  - WAVE_END_CANDIDATE: RIGHT = the next wave was labelled (0.382 pullback) before price went > 3.00 past the candidate; EARLY = price went
    > 3.00 past it first, then reversed; WRONG = went past and never reversed by the close; LATE = right, but called more than 30 min
    after the extreme bar closed.
  - A miss kind (`<call>:<grade>`) on **3+ separate AZ days** = a proposed lesson (owner yes / no; P/E5), listed in the grades file and the
    note. The Learner / Recorder write the permanent record from these files.
- **Daily note:** one short phone line after grading: "Submicro bot 12/22: 9 calls — 5 right, 1 early, 1 late, 1 wrong, 1 open. Learned:
  …". Same alert path and switch.
- CLI for the Learner: `node services/core/scripts/engine22BotCardsScorecard.js --dir <log dir> --bars <bars.json>`.

## 8. What readers see (E7) — same card shape
`currentWavelength.ownerNov29LowerDegree.submicro` keeps the card fields readers use: `degree`, `activeWave` (W1–W5 / A–C), `direction`,
`stage` (`SUBMICRO_BOT_<wave>_<dir>`), `status`, `headline`, `waves` (owner waves before the start + the bot's legs, with AZ times),
`lowSoFar` / `highSoFar`, six `levels` (TOUCHED from closed bars, `touchedAtUtc`), `killRule` + `readerInvalidation` (the same line),
`expectedNext`, `next` (one row), `publishFromUtc` / `publishedAtUtc` (the bot's last change), `contractRoll`, `ownerDecision` (the owner
start), and `displayPrice` on every price object. New: `botDriven` (start, legs, rule checks, breaks, candidates, freshness).
Dropped (owner-count fields the bot does not own): the owner card's mustHold / invalidation / parent lines / scalars. Readers:
Engine 3 v7 `readSubmicroCard`, Engine 29 `readSubmicroLevels`, Engine 3 v8 (via the shared reader), Engine 6 advisory, the count gate, count health, stand-down, the two-lane reader block (its bot side = this count; no disagreement flag on a bot-driven
degree), the chart current-card nodes. The card-readers guard covers bot-driven cards. Engine 27 does not read this card (§10.4).

## 9. Checks removed, bypassed or weakened (switch ON only; each needs the owner's yes by itself)
1. **P10.4 "OK only when the owner confirms a new count"** — for Submicro the gate goes back to OK after the bot's own recount (one closed
   10m bar after the break), not after an owner recount (owner 12:22 "recount by itself when a count breaks").
2. **P5.5 child-start break** — a 10m close past the start of the bot's next wave (e.g. below the C end while W1 runs, below the A end
   while B runs) merges the waves; it does not stop trades (owner 12:21 example "on a B UP, a close below the A end = C under way").
3. **E7 rule 6 "only the Recorder changes cards"** — the bot changes the Submicro card itself.
4. **The owner card's own Submicro lines are not on the published card:** its `mustHold` / `invalidation` / `readerInvalidation` (today a
   10m close above 7434.50 ESH7, "alert; not a stop"), `parentMustHold` (6922.25) and its owner-removed stop line. The bot's kill line
   takes their place. (The owner line is the bot's first kill line while the owner's own wave is the leading wave.)
5. **Engine 3's reader line** (`readerInvalidation`) becomes the bot's kill line, which moves as the bot's count moves (tighter or looser
   than the owner's).
6. **P4 bear case first / owner confirm** — unchanged: the bot never confirms a wave end; it only labels the next wave on the 0.382 rule.
Added blocks (not removals): the bot's kill line is a real stop (today the owner's Submicro stop line is removed, `ownerRemoved`), and
a bot break kills the gate for at least one bar.

## 10. Open questions for the owner (asked, not assumed)
1. A flat B that closes past the A start (P1.4 allows it up to 161.8 %) is a **kill + recount** here (the count's own start broken). Keep?
2. Recount leading candidate = A in the break direction (P14). Should a break of the owner's own start rank "the owner's prior wave
   still extending" first instead?
3. Replay 12/15–12/22 (closed 10m bars, synthetic store): 3–6 bot breaks a day, gate KILLED 10–50 min a day by the bot (today: 0 min,
   the owner removed the stop line). Is that cost OK before the switch goes on?
4. Engine 27 reads `currentWavelength.degrees.submicro.ownerSubmicroCDown` (`logic/engine27/v2/buildWorkingSevenDegrees.js:22`), not this
   card, so it does not see the bot-driven count. Hand to the Engine 27 lead? (This PR does not touch Engine 27 code.)
5. The A11 owner transition rules (`applyOwnerTransitionsV1`) still run on the owner cards; a pending A11 kill naming Submicro would
   also count against the bot's card in the gate (`countGateV1.js`, A11 block). Keep, or should the bot's degree ignore A11 rules?

6. **E6 alarm on every bot break.** In the break window the card says count void (`countVoid`) and the gate is KILLED, so the existing
   E1 health (DEAD), the P16 stand-down and its E6 emergency reminder ("COUNT DEAD — your answer needed, tap Acknowledge") fire as for any
   dead count, until the recount one bar later ends the episode. This PR does not change that (no safeguard removed). Replay: 0–6 times a
   day. Keep, or should a bot break be AT RISK (no emergency alarm) because the bot answers it itself?

## 11. Never
- Never writes `owner-anchors.json`; never changes Micro / Minute / Minor; never confirms a wave end; never says buy or sell.
- The switch off = the server output is byte-identical to today (test).
