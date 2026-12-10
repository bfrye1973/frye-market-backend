# Engine 3 READER — rebuild plan step 1 (rulebook `docs/engines/ENGINE3.md` §0)

**What it is:** one module that **describes** what price is doing at Brian's zone. It **never calls LONG / SHORT and never says GO.** Decisions come later (step 3), on top of this reading.
**Code:** `services/core/logic/engine3/reader/` (`readZone.js`, `readerConfig.js`), about 330 lines. Tests: `services/core/tests/engine3Reader.test.js`.
**Switch:** `ENGINE3_READER_ENABLED` (default OFF). When ON, the v7 record carries a `reader` field. It's added after every v7 field and changes none of them.

## One way of reading, everywhere
- **Completed bars only.** The forming 10m candle is shown separately and labeled "not completed".
- **Who holds the midline:** read only from **completed 10m closes**, counted only **from the moment price reached the zone** (zone + buffer). Closes made on the way to the zone never count. Owner §10.1 and §10.8, in time order:
  - **held break:** a close beyond the midline (past the ±0.5 hold band) held by the next close. This is the only way the holder changes.
  - **acceptance:** 6 closes in a row on one side, if nobody holds it yet.
  - **defense:** 3 defended 10m tests by one side, if nobody holds it yet.
- **5m bars add detail** (tests, sweeps). They never decide who holds the midline.
- **Stateless:** every read is rebuilt from the bars, so a restart can't change what it says.
- **Candles are named by their start time,** like TradingView ("the 18:30 10m candle").
- **Engine 22 and Engine 18 levels** are shown where they sit in the zone. They're context, never a call.

## What it reads
| Part | What it says | Timeframe |
|---|---|---|
| Location | where price is: above, buffer, top half, at the midline, bottom half, below | live price |
| Episode | when price reached the zone, and from which side | 10m |
| Arrival | fast or normal, points moved on the way in | 1m |
| Midline holder | buyers / sellers / nobody, how (held break / acceptance / defense), since which candle; the current run; a pending break; failed breaks | 10m |
| Midline tests | each test: from which side, pierced or not, defended or lost, bounce size; the bounce trend (growing / shrinking) | 10m (5m as detail) |
| Edges | sweeps (wick beyond, close back inside, and who defended) and held edge breaks | 10m + 5m |
| Candles | the last 6 completed 10m candles, the color streak, the forming candle (move so far) | 10m, 1m |
| Base | building or not (recent 10m bars overlapping inside the zone) | 10m |
| Negotiated price | nobody holds the midline yet and price is going back and forth around it, or building a base: buyers and sellers battling, or an institution quietly buying / selling. Price may move fast once it's done | 10m |
| Levels | Engine 22 Submicro levels in the zone (touched, at top / midline / bottom); Engine 18 levels (state, defender, protects) | — |
| Story | the same facts in plain English | — |

Numbers: `readerConfig.js`. Each is labeled OWNER (Brian's written rule) or GUESS (to be checked in step 2).

## Inventory: the v7 reading pieces and what happened to each
| v7 piece (file) | What it detected | Reader |
|---|---|---|
| zone memory: midline / edge tests, defense count, bias (`zoneState.js`) | tests on 5m / 10m, who defended, quality | **rewritten:** `midlineTests` + `midlineHolder` (10m decides, 5m detail) |
| midline acceptance (`midlineAcceptance.js`) | 6 closes on one side | **rewritten:** counted only after price reached the zone |
| 10m held break (`midlineR4.js` rule 1) | close beyond + next holds | **rewritten:** the one way the holder changes |
| sweep (zone memory `lastSweep`, R4 rule 7) | wick beyond an edge, close back inside | **rewritten:** `edgeEvents` (10m + 5m), described only |
| visit / approach side (`visit.js`, `location.js`) | when price entered, from where | **rewritten:** stateless episode from 10m bars |
| arrival speed (`evidence.js` rule 21) | fast arrival | **rewritten:** simple fast / normal (GUESS) |
| two-way trade at the midline (`evidence.js` rule 10, `chopNegotiation.js`) | back-and-forth, used to stop reading | **rewritten as "negotiated price"** (owner Dec 10: never "chop"): buyers and sellers battling, or an institution quietly buying / selling in the zone. Price may move fast once it's done. Described, never a reason to stop reading |
| Path A normal development, Path B momentum, exceptional 1m, edge hold, fast reversal, fib-band reclaim (`evidence.js`, `midlineR4.js`) | short-timeframe momentum calls | **not in the reader:** these were calls, not readings (root cause 1 of the audit) |
| 1m / 5m structure ladder (`structure.js`) | HH / HL, overlap, control score | **not carried over** for now; step 2 decides if anything is missing |
| Engine 22 card / Engine 18 levels (`context.js`) | levels, defender | **reused as input:** shown at their place in the zone |

## Step 2 (next): does the reader see what Brian sees?
`node scripts/research/engine3Reader/readAt.mjs --low <zone low> --high <zone high> --at <time>` prints the reader's story at any past time. Compare it with Brian's chart on the golden cases and live. Anything it misreads is fixed in the reader before step 3.

First run on the Dec 4–10 cases:
- **Dec 4 LONG:** "sellers hold it by held break, 25 closes below".
- **Dec 7 SHORT:** "sellers hold it by held break; buyers' bounces shrinking 5.25 → 2.75 → 0".
- **Dec 9 LONG:** "buyers hold it by acceptance".
- **Dec 9 18:46 SHORT:** "nobody holds it; forming candle red −17".
- **Dec 10 08:04 LONG:** "buyers hold it, but the last 2 candles are red and the forming candle is −32.5".
