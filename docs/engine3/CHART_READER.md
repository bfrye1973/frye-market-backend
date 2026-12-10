# Engine 3 Chart Reader — playbook (OWNER-LOCKED Dec 10 2026, 10:52 AZ: "i want you to lock this right now")

The Chart Reader is an AI that **looks at the chart** every 10 minutes and reads it the way Brian does, on top of the
code reader. The Chart Coach is its assistant: it grades every read and makes the reader better over time.
Rulebook home: `docs/engines/ENGINE3.md` §0b. Agent files: `.claude/agents/engine3-chart-reader.md`,
`.claude/agents/engine3-chart-coach.md`.

## 1. Why (owner, Dec 10)
- "It needs to understand price action and what is price actually doing the last 30 minutes to an hour. It can't
  just read based on candles. It needs to understand the macro side of it too."
- "Engine 3 needs to be able to read candles plus take a pic so it can understand what is going on in last hour."
- "Putting a live AI bot that understands how to read the charts, not just by what the code we wrote."
- Case that started it: Dec 10 09:52 v7 said LONG B GO while price was making a 165-pt down staircase, three red
  10m candles, three rejections at 7,136. The code reader alone said "buyers hold by acceptance".

## 2. The two halves
| | Code reader (measuring tape) | Chart Reader AI (trader's eye) |
|---|---|---|
| Runs | every minute | every completed 10m candle |
| Gives | exact facts: prices, closes, who holds the midline, tries at a level, zones broken today, last 30/60/120 min, session and 1h/4h | the judgment a trader makes looking at the picture |
| Strength | exact, the same every time, never invents a number | sees the whole picture: staircases, weakening bounces, no buyers |
| Weakness | misses the big picture | can be wrong and sound sure; wording varies |

Code: `services/core/logic/engine3/reader/` (zone reading) and `services/core/logic/engine3/picture/` (all candles,
market context, chart pictures).

## 3. Inputs to every read (no lookahead — only what was known at that minute)
1. **Pictures**, made at each 10m close: last 2 hours of 5m candles, and the last 8 hours of 10m candles. Owner zones,
   midlines, buffers, Engine 18 levels, Engine 22 levels and the code reader's events (sweeps, held / failed breaks)
   are drawn on them.
2. **Code facts**: the reader story and the market context story (exact numbers).
3. **The examples and lessons** in `docs/engine3/chart/EXAMPLES.md` and `docs/engine3/chart/LESSONS.md`.

## 4. The read — same five answers every time
1. **Control:** BUYERS / SELLERS / NEGOTIATED (buyers and sellers battling at the midline, or an institution quietly
   buying or selling; price can move fast once it's done) / UNCLEAR.
2. **Last hour:** what price did, in plain words.
3. **Bigger picture today:** the day's move, zones broken and how, 1h / 4h.
4. **Agree with the code reader?** YES / NO, and why if not.
5. **What would change my mind:** a price or a candle close, stated exactly.
Plus: what to watch on the next 10m candle. Every number must come from the code facts or be clearly readable on the
picture. Never invent a number. Never say buy, sell, long, short or GO.

## 5. How the two combine (owner-locked)
- **Agree** → strong read, shown with confidence.
- **Disagree** → CONFLICT flag on the dashboard: be careful.
- **The AI can only make the system more careful.** Once promoted (step 3 below), it may block or downgrade an
  Engine 3 GO; it can **never create** a GO. A GO still comes only from the code rules + Engine 4 + Engine 6.
- **Fails safe:** AI down, slow or out of budget → the system runs on code alone and never waits for the AI.

## 6. Rollout (each step proven before the next)
1. **Pictures + code facts** (Engine 3 picture module, switch OFF by default).
2. **Chart Reader in shadow:** reads every 10m close, logged and shown on the dashboard, **no effect on trades**.
   Every read graded by the Chart Coach.
3. **Block power:** only after it passes the owner's golden set and the Coach's scorecard shows it helps; owner says go.
- The live AI read uses a Claude API key and costs money (estimate Dec 10: ~2¢ per read, ~$60/month every 10 min
  all day on Sonnet 5.5). **Needs the owner's OK before it is turned on.** The key lives only in a protected Render
  env var, never on GitHub. Model choice (Sonnet vs Haiku) decided by a side-by-side test on past trades.

## 7. How it learns (the AI itself does not learn — the loop does)
- **Graded reads:** every read is saved and scored against what price did next (+10 / +30 / +60 min: did control
  hold, was the "change my mind" level hit).
- **Examples:** cases the owner labeled ("this is sellers in control", "this is negotiated price") go into
  `docs/engine3/chart/EXAMPLES.md` and into the reader's instructions, so it reads Brian's way.
- **Lessons:** the same mistake 3 times → a root-cause proposal (owner's bot rulebook process: investigate → root
  cause → history → one design → owner decides). Once the owner approves, it becomes a line in
  `docs/engine3/chart/LESSONS.md`. Never a patch for one case.
- **Scorecard:** weekly accuracy in `docs/engine3/chart/SCORECARD.md`, so improvement is measured, not guessed.
- **Better models:** a new model is swapped in only after it scores at least as well on the same golden set.
- The owner is the final judge of what counts as a correct read.
