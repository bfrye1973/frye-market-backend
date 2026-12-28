# Strategy 1 — Combined: ES Master line + Engines 3 & 4 at the zone

**RULE SHEET v3 — Dec 27 2026, 18:05 AZ. Written by Atlas (Engine 28) for Brian; read by the Engine 3 Lead (5 fixes taken in v3); checked by Sentinel (independent reviewer).**
**Status:** not approved yet. **No code until Brian approves.** Items marked **OPEN** are Brian's decisions; the default shown is only what a replay uses until he decides.

All times are **Arizona time**. Shorts are written out; **longs are the exact mirror** (green instead of red, above instead of below, high instead of low).

---

## Part 1 — Words used in this sheet

| Word | Exactly what it means |
|---|---|
| **10m candle** | A 10-minute ES candle. It starts at :00, :10, :20 … and closes 10 minutes later. |
| **30m candle** | A 30-minute ES candle. It starts at :00 or :30 and closes 30 minutes later (a candle that starts at 9:00 closes at 9:30). |
| **30m close** | The moment a 30m candle closes (every :00 and :30), and its closing price. |
| **10 EMA** | The 10-period EMA of 30m closing prices. **Its value is the one from the last 30m candle that has closed.** The candle still forming is never used. |
| **ES Master reading** | The ES Master score, one reading every 10 minutes (the same numbers as the ES Master history on the chart). |
| **Line colour** | Worked out from every reading in time order, with the 2-point buffer: from yellow it turns **green at 60.00 or more** and **red under 48.00**; from green it goes back to yellow only **under 58.00**; from red it goes back to yellow only at **52.00 or more**. Green can drop straight to red (reading under 48) and red can jump straight to green (reading 60 or more). |
| **Colour at a 30m close** | The colour of the last reading taken at or before that 30m close. |
| **Zone** | An owner zone from Engine 1's zone file (low price to high price). |
| **Midline** | The middle of a zone: (low + high) ÷ 2. |
| **Price is in a zone** | The 30m close is between the zone's low and high, both included. |
| **Far edge** | For a short: the zone's high. For a long: the zone's low. |
| **Trade ended** | All 3 contracts are out. |

---

## Part 2 — Direction

**Rule 1. Line colour decides the side.**
- Red → only shorts may start. Green → only longs. Yellow → no new trade.
- Example: at the 7:00 AM 30m close on Nov 19 the colour is red → shorts only.

**Rule 2. Price must be on the right side of the 10 EMA.**
- A short may start only if the 30m close is **below** the 10 EMA (the value from that same 30m candle).
- Example: 30m close 7,201.75, 10 EMA 7,219.01 → below → a short is allowed.

---

## Part 3 — Way in A: at a zone (the old Strategy 1)

A short starts at a 30m close when **all five** are true at that close:

**Rule 3. Midline cross down.**
- Price is in a zone, and the 30m close is **below that zone's midline** (strictly below; a close exactly on the midline does not count).
- And since the last trade ended there has been **at least one 30m close above that same midline**.
- Example (Nov 20): the trade before ended at 3:00 AM. The 3:30 AM close (7,231.50) was above the midline 7,206 → the cross is "armed". The 5:30 AM close (7,198) is below 7,206 → rule 3 is true at 5:30 AM.

**Rule 4. Colour is red** at that 30m close (rule 1).

**Rule 5. Below the 10 EMA** at that 30m close (rule 2).

**Rule 6. Engine 3 allows a short entry now:** at that 30m close, Engine 3's `call` = SHORT **and** `entryOk` = true. (A GO can still be active while a lock blocks a new entry right now, e.g. price too close to the far edge — then `entryOk` = false and there is no trade.) Engine 3's own locks apply here, including at least 10 pts to the far edge and Brian's Dec 23 rule "shorts only after the top has ended".

**Rule 7. Engine 4 confirms sellers** at that 30m close, under Engine 4's own rules.

**Rule 8. Then: short 3 contracts** at that 30m close price.
- If rules 3, 4 and 5 are true but Engine 3 or 4 is not → **no trade**. Check again at the next 30m close.
- **Zone trades will be rare, on purpose.** Rule 3 (a 30m close across the midline) and Engine 3 (its own midline read on 10m take + hold, plus its locks) must **both** agree. That is the extra confirmation Brian asked for in sideways markets. Nobody may "fix" this later by dropping one of them without Brian's OK.

---

## Part 4 — Way in B: the flip (fast moves)

**Rule 9. Flip to short.** At a 30m close, both are true:
- (a) the colour **changed to red** since the previous 30m close, and
- (b) the 30m close is **below the 10 EMA**.
- → short 3 contracts at that close, **inside or outside a zone**. Engines 3 and 4 are not needed (**OPEN Q2, Q3**).
- **OPEN Q6:** does yellow → red count, or only green → red? Default: **only green → red** (and red → green for longs), so a wobble around 48–52 or 58–60 does not fire it.

**Rule 10. A flip turns an open trade around.**
- If a long is open when rule 9 fires, **all its contracts close at that 30m close price, the runner included**, and the short starts at the same price.

**Rule 11. A stop-out does not block a flip.**
- If the old trade was stopped during that same 30m candle, rule 9 still starts the new trade at the close.
- Example: Dec 16, the short is stopped at 7,045 during the 11:30–12:00 candle; the 12:00 close (7,046.75) is green and above the 10 EMA → long 3 at 7,046.75.

**Rule 12. Colour alone never turns a trade around.**
- A long stays long when the line turns red, as long as 30m closes stay above the 10 EMA.
- Example: Dec 16, 5:00 PM the line turns red; the close (7,043) is above the 10 EMA (7,037.84) → stay long.

**Rule 13. If rules 8 and 9 are true at the same close**, it is one trade, recorded as a zone trade (rule 8), and the zone stop (rule 14) is used.

---

## Part 5 — Stop

**Rule 14. Zone trade stop:** 11 points above the zone's high (short). Same formula as today's Strategy 1 (`logic/strategy1/strategy1Stop.js`).

**Rule 15. Flip stop:**
- If the flip close is in a zone → 11 points past that zone's far edge.
- If not → use the nearest zone **above the close** (short) and put the stop 11 points above its high. If there is no zone above → **no trade**.
- **OPEN Q1:** a flip stop can be far (Dec 16: 69.75 pts).

**Rule 16. How the stop is hit:**
- Checked on **every 10m candle**, not only at 30m closes. For a short: the candle's high reaches the stop → all open contracts are out **at the stop price**.
- If a 10m candle **opens beyond the stop** (a gap), they are out **at that open price**.
- If the stop and a profit target are both reached in the same 10m candle, **the stop counts** (the cautious choice).

---

## Part 6 — Size

**Rule 17. OPEN Q1 — 3 contracts always, or the 40-point rule?**
- Today's live rule (Engine 9 R9, owner Dec 19): risk over 40 points → 1 contract (P1 only); 40 or less → 3. Max loss $600 with 3 MES.
- Default for the replay: **3 contracts** (owner Dec 27: "take 3 contracts"), with the trades that would have been 1 contract marked.

---

## Part 7 — Getting out

**Rule 18. "Running".**
- The trade is running once a 30m candle that closes **after the entry** closes **at least 0.5% of the 10 EMA's value** below the 10 EMA (short). At 7,200 that is about 36 points.
- (0.5% is Atlas's number, not the owner's — **OPEN Q7**.)
- Example: short at 7,480.75 (Nov 19, 7:00 AM). The 8:30 AM close is 7,407.25, the 10 EMA is about 7,467 → 0.80% → running.

**Rule 19. Sell 2 at the 10 EMA.** While running, check every 10m candle:
- If the candle's high reaches the 10 EMA (the value from the last closed 30m candle) **and** that 10 EMA is **below the entry** (a profit) → sell 2 contracts at the 10 EMA price. If the candle opens above it (a gap), sell at the open.
- If the 10 EMA is not below the entry yet, do nothing and keep checking the next candles.
- **OPEN Q5:** sell 2 and keep a runner, or close all 3 here? Default: sell 2, keep 1.
- Example: Nov 19, 8:50 PM, a 10m candle reaches the 10 EMA (7,250.25) → 2 out at 7,250.25 (+230.50 each).

**Rule 20. The runner.**
- After the 2 are sold, the last contract's target is **the first zone midline below the price where the 2 were sold** (short). A midline of the zone that price is in counts if it is below that price.
- If there is no zone midline below → no target; the runner ends only by its stop or a flip.
- Its stop stays where it was (**OPEN Q8**).
- Example: 2 sold at 7,250.25 → next midline below is 7,206 → runner out at 7,206 at 3:00 AM Nov 20 (+274.75).

**Rule 21. Before running** (rule 18 not reached yet), only the stop (rule 16) or a flip (rule 10) ends the trade.

**Rule 22. OPEN Q4 — do these exits replace today's Strategy 1 exits** (P1 at the next zone, P2/P3 at the midline, breakeven at halfway, 50% lock after P1) for these trades? Default: **yes, replace** (the replay uses only rules 16–21).

---

## Part 8 — After a trade, timing, missing data

**Rule 23. One trade at a time.** When the trade has ended, look for the next one at the next 30m close with Parts 3 and 4.

**Rule 24. The order at each 30m close.** Stops, sell-2 and runner targets (rules 16, 19, 20) are checked on **every 10m candle** all the time. This rule only sets the order when a 30m close happens:
1. the stop and the targets on the 10m candle that just closed (rules 16, 19, 20);
2. a flip (rules 9–11);
3. "running" (rule 18);
4. if no trade is open: a zone entry (Part 3).

**Rule 25. After a halt or the weekend**, the first candles count like any others. A gap past the stop → out at the open (rule 16); a gap past the 10 EMA → sell 2 at the open (rule 19).

**Rule 26. Missing data:**
- ES Master reading or the 10 EMA missing or stale at a 30m close → **no new trade of either kind** at that close.
- Engine 3 or Engine 4 missing or stale → **no zone entry** (Part 3) at that close. Flips (Part 4) do not use Engines 3/4, so they are not blocked by this — unless Brian answers Q2 = (a).
- An open trade always keeps its stop and exits.

**Rule 27. Line turns yellow while in a trade:** nothing happens (**OPEN Q9**: Brian's Dec 25 idea "yellow exit = yellow plus a close through the 20 EMA").

**Rule 28. Weekend: OPEN Q10** — hold, or close everything at Friday's 3:00 PM close. Default: hold.

---

## Part 9 — Safety (unchanged)

**Rule 29.** Engine 6 is the final permission for every trade; the kill switches and all CLAUDE.md guardrails stay. Only Engine 8 places PAPER trades; the Ironbeam mirror stays as the owner approved it (LIVE max 2 MES today). Engines stay confirmation-only.

**Rule 30.** Known gap: the **FOMC/CPI blackout** was decided but is **not built** (ENGINE6.md). This strategy cannot rely on it until it is.

---

## Part 10 — OPEN questions for Brian (the code must not guess these)

| # | Question | Default until he decides |
|---|---|---|
| Q1 | Size: always 3, or the 40-point rule (stop > 40 → 1 contract)? Flip stops can be ~70 pts (≈ $1,050 with 3 MES, over the $600 max loss). Engine 3 Lead: keep the 40-point rule | 3, marked |
| Q2 | (Engine 3 Lead: Q2/Q3 are the big ones — flips without Engines 3/4 and their locks can make the same kind of unconfirmed entry outside a zone that hurt on Dec 16.) Engine 6 only allows trades with an Engine 3 GO + Engine 4 volume, and nothing may override it. Flips have neither. (a) flips also need Engines 3 and 4, or (b) the Engine 6 team builds a separate permission path for flips | replay: no Engine 6 check, marked |
| Q3 | Do Engine 3's locks also stop flips: Engine 22 kill (owner-locked), end of wave 5, 1h 10 EMA run? | no, marked |
| Q4 | Do these exits replace today's Strategy 1 exits for these trades? | yes |
| Q5 | At the 10 EMA touch: sell 2 and keep a runner, or close all 3? | sell 2 |
| Q6 | Does yellow → red / yellow → green count as a flip? | no, only green ↔ red |
| Q7 | "Running" = 0.5% past the 10 EMA (Atlas's number). Keep or change? | 0.5% |
| Q8 | Runner's stop after the 2 are sold: stays / breakeven / where the 2 were sold | stays |
| Q9 | Yellow while in a trade: nothing, or exit on yellow + a close through the 20 EMA? | nothing |
| Q10 | Weekend: hold or close Friday 3:00 PM? | hold |
| Q11 | "Reload" (buy 2 again while the runner is open)? | no |
| Q12 | Extra sideways guard on zone entries (two strikes per zone, daily brake)? | none |

---

## Part 11 — Worked example (Nov 19–22, shorts)

| When | What happens | Rule |
|---|---|---|
| Thu 7:00 AM | Red, close 7,480.75 below midline 7,490 of zone 7,470–7,510 after a close above it, below the 10 EMA (+ Engine 3 GO and Engine 4 in the live version) → **short 3 at 7,480.75**, stop 7,521 | 3–8, 14 |
| Thu 8:30 AM | Close 0.80% below the 10 EMA → running | 18 |
| Thu 8:50 PM | 10m candle reaches the 10 EMA 7,250.25 → **2 out, +230.50 each** | 19 |
| Fri 3:00 AM | Runner reaches midline 7,206 → **1 out, +274.75** | 20 |
| Fri 3:30 AM | Close 7,231.50 above midline 7,206 → cross armed | 3 |
| Fri 5:30 AM | Red, close 7,198 below 7,206, below the 10 EMA → **short 3 at 7,198**, stop 7,237 | 3–8, 14 |
| Fri 7:40 AM | Market-open spike reaches 7,237 → **3 out, −39 each** | 16 |
| Fri 7:30 / 8:00 AM | Closes above 7,206 → armed again | 3 |
| Fri 8:30 AM | Close 7,201.75 below 7,206 → **short 3 at 7,201.75**, stop 7,237 | 3–8, 14 |
| Sun 4:00 PM | Market opens 7,086.75, above the 10 EMA (~7,062) → **2 out at the open, +115 each** | 19, 25 |
| (runner) | Target midline 7,011 not reached; stopped at 7,237 Mon 7:00 AM → **−35.25** after the 2 sold made +115 each. Q8 decides this. | 20 |

## Part 12 — How it is built and checked
1. Brian answers Part 10 and approves this sheet (the Engine 3 Lead reads it too).
2. Atlas codes only these rules; every line of code carries its rule number.
3. Atlas checks Nov 19–22, Dec 9–10 and Dec 16–18 trade by trade against this sheet, with chart pictures.
4. Sentinel (independent, did not write it) checks the script and every trade against this sheet. Nothing goes to the chart until it passes.
5. Replay limits, written on every replayed trade:
   - Engines 3 v8 and 4 v8 have records only from Dec 21. Before that, Engine 3 is approximated and Engine 4 is missing.
   - The ES Master history is a **rebuild**, not the readings the live dashboard showed at the time. They can differ (Engine 3 Lead's check: Dec 16, 6:00 AM — live 28.05, rebuilt 42.94). The live shadow uses the real live readings.
6. Brian checks the chart; then live shadow next to PAPER with the real Engines 3 and 4.
