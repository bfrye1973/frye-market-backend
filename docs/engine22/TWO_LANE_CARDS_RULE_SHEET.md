# Engine 22 two-lane strategy cards — rule sheet

**Owner orders (Brian, 12/22/2026):** ~10:00 AZ "I agree with you 100% ... Let's lock this rule in. I want you to be able to update these
strategy cards every 10 minutes with 2 different lanes." · 09:53 AZ "We are making this live right now. That's the best way to test it."
(the owner waives the replayed shadow week; owner is final authority) · 09:54 AZ "Let's just do submicro and micro right now to get it
dialed down."
**Source:** project doc `ENGINE22_TWO_LANE_CARDS_RULE_SHEET_2026-12-22.md` (owner rule `ENGINE22_TWO_LANE_CARDS_OWNER_RULE_2026-12-22.md`);
this file is the repo copy the code follows. WAVE_RULES **P17**.
**Status:** DESIGN. Display / evidence only (`noExecution`, `noPermissionCreated`). The bot lane never changes a card, a label or the gate.

## 1. Which cards
- **Micro and Submicro only** for now (owner 09:54 AZ). The list is one constant (`TWO_LANE_DEGREES` in
  `logic/engine22/lanes/buildTwoLaneCardsV1.js`); Minor and Minute are added there later and nothing else changes.

## 2. Two lanes on every laned card
- **OWNER lane** = the card exactly as published today (every existing field, unchanged, E7). Authoritative. Always wins.
  The lane block reads from it: active wave + direction, status (RUNNING / CANDIDATE_END / CONFIRMED_END), expected next wave (the card's
  next wave, e.g. "B UP"), wrong-if (the card's must hold, else its kill rule), the card's boxes, and its age (minutes since `publishFromUtc`).
- **BOT lane** = code only (no AI call, no new cost), labelled **BOT — UNVERIFIED**, recomputed on every snapshot from the closed 10m bars
  (so on every closed 10m bar):
  1. **Start:** the owner lane's last point = the start of the owner's active wave (owner price + AZ time).
  2. **Bars:** closed 10m bars only (start + 10 min <= now; P12, no lookahead), wick highs / lows, in the owner levels' contract
     (the bars the touch layer uses, `ownerLayerInputsV1`; E2 one price frame). Contract guard not OK = no bars = `NO_BARS`.
  3. **Owner's wave:** runs to the furthest extreme since the owner point. Swings inside it are inner waves of that degree and are not
     relabelled (P15: the degree is the owner's). A **10m close** back past the owner point = `WRONG_IF_FIRED` (prior wave extending).
  4. **Wave end CANDIDATE:** a later closed bar pulled back >= **0.236** of the wave and >= the degree's minimum points (P5 first move).
  5. **Next wave labelled:** a pullback >= **0.382** of the wave and >= the minimum points (P7 minimum depth). Same rule leg by leg. A
     running leg passed by its own start before the next leg is labelled was inside the leg before (merged back). A pullback that only the
     extreme bar itself shows is not counted (bar order inside a bar is unknown).
  6. **Minimum points:** Submicro 6.00, Micro 15.00 (one setting per degree; Learner may calibrate).
  7. **Names:** W1–W5 / A–C, UP / DOWN (E7.5), in order from the owner's wave (A → B → C, W1 → W2 → ...).
  8. **Hard rules (P1)** on the bot's labels: W2 never past the W1 start, W4 never in W1 territory, W3 never the shortest. A FAIL =
     `COUNT_INVALID`. B past the A start = warning (a flat B may pass it).
  9. **Status of the leading (last) wave:** `RUNNING`; `NEAR_END` = P6a APPROACH (running extreme within **3.00** of one of its boxes,
     minimum ratio met: C >= 1.0 × A, W2 / B >= 0.382, W4 >= 0.236, W3 >= 1.0 × W1); `CANDIDATE_END` = rule 4 (`endBasis` says
     "P6b REACTION" when a box is also within 3.00, else "P5 first move"). Never CONFIRMED: only the owner confirms (P4).
  10. **Six boxes, one ruler (P3):** the owner's wave uses the owner card's own boxes. A later W2 / W4 / B / A = the shared six-box retrace
      of the wave before it (`retraceSixBoxLevelsV1`, 1.000 display only; W4 capped at the W1 top). C / W3 = start ± A / W1 ×
      0.618 / 0.786 / 1.000 / 1.272 / 1.382 / 1.618. W5 = W4 end + W1 × 0.382 / 0.618 / 1.000 / 1.272 / 1.382 / 1.618. Never past 1.618
      on Micro / Submicro. Rounded to 0.25.
  11. **Expected next:** next wave + direction (e.g. "B UP") and a provisional zone from the running extreme: a retrace-type next wave =
      0.382–0.618 of the leading wave (mid 0.5); C = ∓ A × 1.0–1.272; W3 = W1 × 1.0–1.618; W5 = W1 × 0.618–1.0.
  12. **Wrong-if** `{price, rule, displayPrice, displayRule}`: RUNNING / NEAR_END = a 10m close back past the leading wave's start;
      CANDIDATE_END = a 10m close past the next box beyond the extreme (where the wave would be "not done"), else past the extreme.
  13. **AI beside, never instead:** when the latest Wave Reader AI read (`aiWaveRead`, only when its switch is on) is at most 20 min old
      and has a count for the degree, it is shown as `bot.aiRead` next to the code's count. It never overwrites it.

## 3. Freshness stamp (every laned card)
- `lastBarCheckedAz`, `ageMin` (minutes since that bar closed), `agreesWithOwner` (yes / no / none).
- **Stale** = no closed 10m bar checked for **20 min** in the Globex session (`globexSessionV1`): the card's status **for every reader** is
  **UNKNOWN** (same idea as P10). wave-read-inputs recomputes ages and staleness at read time (it is served from a cached snapshot).

## 4. Agreement (Manager default; owner did not answer)
- yes = the bot's leading wave and direction equal the owner's active wave; no = anything else; none = no current owner count.
- **Disagreement = FLAG ONLY:** the card shows "BOT DISAGREES: <bot count>". It does **not** make the card UNKNOWN and does **not**
  touch the C1 count gate.
- One phone line per **new** disagreement through the existing Engine 22 alert path (`ENGINE22_TRANSITION_ALERTS_ENABLED`, Pushover,
  normal priority, deduped on the server disk by the disagreement). Nothing new is turned on. No line while the card is stale.

## 5. Reader block (fixed fields)
- `lanes.reader` = `{owner: {expectedNext, status, wrongIf, ageMin}, bot: {expectedNext, status, wrongIf, ageMin}, agreesWithOwner}`
  (+ `stale`, `readerStatus`, `lastBarCheckedAz`).
- Published on the card (`currentWavelength.ownerNov29LowerDegree.<degree>.lanes`) and on `/api/engine22/wave-read-inputs` as
  `twoLaneCards.degrees.<degree>.reader` (+ the disagreement line). `fibLevels` is unchanged.
- **Engine 3 (Manager default; owner did not answer): EVIDENCE only, no veto.** "B up expected, so no short here" is an OPEN item that
  needs its own owner rule sheet (Engine 3 / Engine 6).

## 6. Never
- The bot lane never writes `owner-anchors.json`, never changes an owner label or a card field, never touches `countGate`, the count
  health, the stand-down or any trade permission. It does no file I/O.
- It gets weight only after the Wave Coach scorecard earns it and the owner approves (E4).
- Owner yes / no answers on wave ends go to the Recorder, which writes the owner mark (E7.6).
