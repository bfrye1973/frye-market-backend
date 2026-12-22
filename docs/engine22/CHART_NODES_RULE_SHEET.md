# Engine 22 chart nodes + Node Reader — rule sheet

**Owner orders (Brian, 12/22/2026 08:18–08:24 AZ):** "we need to create a node elliot wave reader to make sure nodes line up on chart for
example submicro and micro extensions i want to see on chart" and "before you fix this, we need to only draw the current strategy cards,
not past strategy cards. That needs to be fixed."
**Status:** DESIGN, waits on owner OK. Display / research only (`noExecution`, `noPermissionCreated`). Cards are not changed.

## 1. One source: the current strategy card
- The chart draws a degree **only from its current strategy card**: the same card object the Strategies tab shows at that time
  (`currentWavelength.ownerNov29LowerDegree.<degree>`, built from `owner-anchors.json`).
- A card is **current** when: it has a status that is not `NO_OWNER_COUNT` and is not marked `live: false`, it has a publish time
  (`publishFromUtc`) at or before now, and `ownerCountStatus` is missing or `CURRENT`. Anything else = **NO_CURRENT_CARD**: that degree draws **nothing** (no nodes, no fib lines).
- **Never drawn:** November research models (`ownerSubmicroW3Nov9InternalResearch`, `ownerMicroAbcDownNov16Research`, ...),
  `historicalAnchors`, superseded cards, proposed alternates, a past card after its replacement's publish time, or a blank card
  (e.g. Micro `NO_OWNER_COUNT` before 12/22).
- Packet: `engine22WaveStrategy.currentCardChart` (schema `engine22.currentCardChart.v1`). The older `workingWaveNodes` packet is left
  in place for other readers until the owner switches; the chart stops using it for every degree switched here.

## 2. Nodes = the card's wave points
- Each wave in the card (`waves[]`) gives its end point (`to`), and the first wave also its start (`from`). A point needs a price,
  a date and a time (owner AZ time = the 10m bar start). No time = no node (never invented).
- Plus the running extreme of the active wave (`lowSoFar` on a DOWN wave, `highSoFar` on an UP wave), marked "so far".
- Same price + time twice (wave 5 end = wave A start) = one node.
- Price shown = the owner's price in the bar contract (`displayPrice`, ESH7 = stored ESZ6 + 63.75). Label = degree + wave + price,
  e.g. "Submicro (5) 7434.50".
- Top or bottom: a wave end above its start is a top, below is a bottom; the first start is the opposite of its wave; a developing
  wave's start follows the card direction (DOWN = top).

## 3. Node Reader (each node against the real candle)
- Bars: closed 10m bars of the live feed (`ES_10M_COMPLETED_OHLC`, one contract, ESH7). A bar is closed when start + 10 min <= now.
- The bar = the 10m bar that starts at the node time. Tops are checked against the bar **high**, bottoms against the bar **low**
  (wick extremes, owner 11/29).
- **ON_CANDLE**: node price within 0.25 (one tick) of that wick.
- **OFF_CANDLE**: further away. Gap = node price − wick (points). Likely reason, first match wins:
  1. `TIMEFRAME` — the owner time is not a 10m bar start (e.g. 07:35).
  2. `CONTRACT` — the gap is 63.75 (± one tick): the price is in the other contract.
  3. `TIME` — the same wick is on a closed 10m bar within one hour (± 6 bars): names that bar and the minutes off.
  4. `INSIDE_CANDLE` — the price is inside the bar but not at its wick.
  5. `UNKNOWN`.
- **NO_BAR**: no closed 10m bar at that time in the loaded window (too old, still open, or missing), or the contract guard is not OK.
  Never counted as on or off.
- **Owner rule: FLAG ONLY.** The dot stays at the owner's price at the owner's time. The reader never moves a node, never changes a card.
- Panel line per degree: all checked on candle = "Submicro 6/6 on candle ✓"; otherwise it names each node that is off and by how much
  (and the reason); nodes without a bar are counted as "not checked".
- The chart repeats the same check on the 10m candles it has loaded for nodes the backend could not check (its 10m window is ~20 h);
  same rule, labelled "chart 10m bars".

## 4. Fib lines = the card's levels
- Each degree's fib lines are exactly the current card's `levels`: same prices (`displayPrice`), same count, same labels
  (`displayLabel` such as "1.000 — hard limit / must hold", else the ratio), same touched / watch status.
- When the card changes, the lines change on the next snapshot. No other fib source is drawn for a switched degree.

## 5. Scope of this change
- Switched now: **Submicro** and **Micro** (nodes + fib lines).
- Built in the packet but not yet switched on the chart (owner to decide): Minute, Minor, Subminute.

## 6. Tests (synthetic bars only)
- A November model is never drawn; a past card is not drawn after its replacement's publish time; a blank card draws nothing.
- Nodes match the card's points; node ON_CANDLE / OFF_CANDLE (gap + reason) / NO_BAR.
- Fib lines equal the card levels (prices, count, labels).
