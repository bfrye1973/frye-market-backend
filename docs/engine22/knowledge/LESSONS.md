# Engine 22 — owner-approved lessons (every Engine 22 bot reads this)

Part of the Engine 22 Knowledge Base (`docs/engine22/knowledge/README.md`). Only lessons the owner approved. Each lesson is written
once, as a general principle for every degree — never a patch for one wave. Lessons #1–#15 are in `HANDBOOK.md` (Parts 1, 4, 5)
and the rulebook `../WAVE_RULES.md`; this file adds every new lesson the same day the owner rules.

| # | Date | Lesson (short) | Full text |
|---|---|---|---|
| 1 | 12/06 | Before calling a new extreme B, check whether it completes 5 waves of the next degree up (4h first) | Handbook Part 5 |
| 2 / 4 / 6 | 12/06 | Correction depth minimums; C ≥ 0.618 × A, ideally 1.0 × A | Handbook Part 5 |
| 3 | 12/06 | A broken rule means the count is wrong; never rescue it as a diagonal | Handbook Part 1 |
| 5 | 12/06 | A failed retest of the prior high at a zone midline is probably B | Handbook Part 5 |
| 8 | 12/06 | The higher degree leads; give the bear case first | Handbook Part 5 |
| 10 | 12/06 | Inside a wave 3, test a dip + new high as ④ and ⑤ | Handbook Part 5 |
| 11 | 12/06 | Shrinking waves: W3 < W1 → small W5 | Handbook Part 5 |
| 14 | 12/08 | "C possibly done" CANDIDATE: target + owner zone + reaction | Handbook Part 5 |
| 15 / P14 | 12/08 | After a low, label A-B-C before wave 1 | Handbook Part 5, WAVE_RULES P14 |
| **16** | **12/11** | **A finished smaller a-b-c may be only leg (A) of the next degree up** | below |
| **17** | **12/15** | **A fib box at a zone edge = the wave end; say it the moment price gets there** | below |
| **18** | **12/15** | **Count the a-b-c yourself from the candles; never wait for the owner or for published levels** | below |
| **19** | **12/15** | **After a contract roll, compare every price in the live contract** | below |
| **20** | **12/15** | **Talk to the owner in pictures, every 30 min** | below |
| **21** | **12/22** | **Intraday ruler: each degree measures its own swings; Micro never uses the Minute wave** | below |

---

## Lesson #16 — A finished a-b-c may be only (A) of a bigger move (owner 12/11 10:06–10:15 AZ)

Owner 10:15 AZ: "i want you to teach both bots this lesson right now."

**Rule (every degree, every direction):** when a smaller-degree a-b-c finishes, check the degree above before calling the move done.
1. **Does the bigger pattern still need more?** For example: the P14 C has not come yet, or the bounce is too small compared with
   the P14 cases (B well under the 74–130% of the A leg those cases had).
2. **If yes, that a-b-c is only leg (A) of the next degree up.** Expect **(B)** next (often back into the P14 C zone, or the
   0.618–0.786 retrace of the new (A)), then **(C)** (often (C) = (A), or a key fib of the bigger leg, such as its 0.618).
3. **Report both:** "a-b-c done = (A) of a bigger move", with the (B) zone and the (C) targets. Status stays CANDIDATE; the owner confirms.

**Why:** a complete-looking zigzag is tempting to call the end. If the higher degree is unfinished, the zigzag is only the first
leg, and calling it the end puts every next level in the wrong place — the same family of mistake as counting the first bounce as
wave 1 (P14), and the higher degree leads (P8 / lesson #8).

**Checklist line (add to every read):** after any a-b-c completes, ask "is the degree above finished? If not, this is (A) — name
the (B) zone and the (C) targets."

**Worked example:** `EXAMPLES.md` #10 (12/11, rise from 6990.50).

**Baseline before teaching (12/11 10:06):** the Learner found the small zigzag (7083.25 / 7031.75 / 7128.75, C = 1.05 × A) but
treated it as the END (ranked #2; its #1 was "P14 wave 1 done at 7128.75"); it never said "this is only (A)". The Wave Reader AI
leaned "C done at 7031.75, wave 1 starting" and did not see the zigzag.


---

## Lesson #17 — A fib box at a zone edge = the wave end (owner 12/15 12:35–12:45 AZ)

Owner 12/15: "abc up to top at 7126 where bot should of started looking … because it top of zone. price would of closed at midline."

**Rule (every degree, both directions):** when an a-b-c (or a 5th wave) reaches one of its fib boxes **within 3 pts of an owner zone edge or midline**, that is a wave-end APPROACH (P6a) at once; a 10m close back through the box = REACTION (P6b). The first reaction target is the **zone midline**, then the zone's other edge. Say it in the same 10m bar, not hours later.
- 12/15 00:20 AZ: Submicro c up topped at **7126.00** = Micro (C) 0.618 box **7126.25**, c = 1.27–1.38 × a, owner zone top **7130**. The next bars went straight to the midline **7106**.
- 12/15 10:50 / 11:50 AZ: Submicro C down = **2.618 × A (6990.75)**; lows **6992.25** (1.5 pts away) then **6984.50**, at the owner zone bottom **6988**. Bounce to the zone midline 7011 and above.
- Missed both times: the bot's only alert on the top came 2 h 12 min later, in code words.

## Lesson #18 — Count it yourself from the candles (owner 12/15 12:45–12:46 AZ)

Owner: "this is why i want bot to be able to do this on its own its not hard at all" … "him looking at these charts to see actual candle action makes it easier for him."

**Rule:** read the swings off the real 10m candles (highs and lows that printed) and label every a-b-c / 1-5 yourself, at every live degree, then compute its boxes (C = 1.000 / 1.272 / 1.382 / 1.618 / 2.618 × A; retraces 0.236–0.786). A card that says "NOT STARTED — owner confirms", a dead card, or a missing NEXT row is **never** a reason to stop labelling: that is exactly when the owner needs the bot's own count (Bot Count, WAVE_RULES E4). Every price used must be a printed bar high / low or a box computed from those.
- 12/15: owner labels on the 10m — up: (B) 7038.75 → a 7089 → b 7058.75 → c 7126.00; down: A 7126.00 → 7077.25, B 7118.50 (0.85 of A), C 6984.50 (2.75 × A). Neither move was labelled by a bot.

## Lesson #19 — One contract after a roll (12/15)

**Rule:** after a contract roll, compare every price in the **live** contract (WAVE_RULES E2). The owner's continuous chart keeps old-contract candles, so a lower low can look like a higher low there. 12/15: the (B) candle shows **6977** on the owner's chart (December contract) = **7038.75** in March prices; the 12/15 low 6984.50 was **54.25 pts below** (B), not above it. Show the owner's numbers on the cards, but check every rule (wave 2 below wave 1 start, must hold, hard limit) in one contract.

## Lesson #20 — Pictures, every 30 min (owner 12/15 12:46 AZ)

Owner: "I want him to send me pictures, not explain to me in text on what's going on." **Rule:** every status, decision and alarm is an annotated 10m chart (owner zones + midlines, labels at the real highs / lows, the six boxes, the watched wave end circled) with at most one line of text (WAVE_RULES E6 rule 5). Every 30 min in the regular session; at once on a wave end or a dead count.

## Lesson #21 — Intraday ruler (owner 12/22 10:50 AZ)

Owner: "Whoever did the micro fibs did not do the intraday fibs. They did the long-term fibs." 12/22: Submicro A and Micro A both started at 7434.50; Submicro A was measured on W5 (87.75 pts) and five of six boxes were hit, while Micro A was measured on the whole Minute (i) (512.25 pts) and copied the Minute (ii) boxes (7313.50 → 6922.25), none hit. **Rule:** WAVE_RULES P3 "Intraday ruler" — each degree measures its own swings; Micro is built from Submicro 1–5; write the ruler on the card; never copy the parent's boxes.
