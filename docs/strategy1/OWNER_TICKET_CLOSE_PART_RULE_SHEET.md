# Owner ticket: Close part of a position + one stop per contract — rule sheet

Owner, Dec 21 2026, 13:25–13:26 AZ: "change engine 8 so I can sell one independently, not sell them all at the same time" + "i need to be able to change stops on each contract independently".

## Two buttons. Both show only when 2 or more contracts are open.
- **Close N (market):** the owner types how many to close, from 1 up to one less than he holds (to close everything, use CLOSE POSITION).
- **Split stop: 1 per contract:** every contract gets its own 1-contract stop. Each one then has its own **Move** in the order list.

Both ask for a confirm first. Nothing is sent without it.

## Steps
1. **Checks. If any fails, nothing changes.**
   - The ticket is on.
   - Engine 8's Strategy 1 mirror has no open trade on that account.
   - There is exactly one MES position, and its side is known.
   - N is a whole number from 1 to (size − 1).
   - No entry order is waiting.
   - The position has at least one live stop.
   - The current price is known, and every stop is still on the losing side of it.
2. **Cancel the position's stop and target orders.** Then wait until Ironbeam shows every one of them gone: not live and not still cancelling. If any stays, nothing is bought or sold, no new stop is placed, and a loud "CHECK STOPS NOW" alert is sent.
3. **Re-read the position.** If it changed (for example, a stop filled while cancelling), **no market order is sent**. Only what is really there gets protected.
4. **Close N at market** (Close only).
5. **Re-read the position, then put back one 1-contract stop per contract left.**
   - Stops keep their old prices. When the prices differ, the tightest ones are kept for the contracts that stay.
   - **Never more stops than should be left.** If the market order went through, or its result is unclear (timeout, 5xx, exception), the stops are capped at size − N. Ironbeam showing the old size for a while doesn't change this. Too few stops gets a loud alert and the owner tops up with **Protect position**. Too many could flip the position.
   - Only a clear refusal from Ironbeam (4xx, not sent) puts stops back on the full position.
6. **Any contract left without a stop** sends a loud "N CONTRACT(S) WITH NO STOP" alert, and the page says to use Protect position.

## Rules
- **The target is not put back** in this version. A target with no link to the stops could fill and leave stops that open a new trade. The page says "Target removed".
- **Allowed while the kill switch is on.** It only reduces risk.
- **For a few seconds between steps 2 and 5 there is no stop.** This is the same as CLOSE POSITION.
- **One owner action at a time**, using the same lock as the rest of the ticket.
- **Owner click only.** No engine or agent may call it.
- **"Move all stops" still moves every stop to one price.** To move one contract's stop, use that stop's own Move.

## One bracket per contract on every new order (owner Dec 22 2026, 07:34 AZ)
"if I buy 3, it'll buy 3, but I also need to be able to manipulate all 3 independently."
- An order for **N contracts is sent as N separate 1-contract orders**. Each one has the same entry, stop and target, and Ironbeam links each stop to its own target (a native bracket). Each contract's stop and target then have their own **Move** in the order list, and closing one leaves the others' brackets untouched.
- Orders go out one at a time. The first refused or unclear answer stops the rest. The ones already sent stay, and each is protected. The page says "PARTLY_SENT" with how many went out, or "may have been sent".
- The 3-contract cap counts every 1-contract order, including any not yet confirmed.
- **A target can't be added to a position that's already open** through the API. Ironbeam only links a target to a stop at entry. For those positions, set the target in Ironbeam's own platform, or close by hand.

## Today box pairs trades the same way as the Journal (owner Dec 23 2026, 07:56 AZ)
- Fills are paired across **all saved fills**, not just today's. So a trade opened yesterday and closed today is one trade, with its real entry, its real exit and its full P/L.
- Before this fix, last night's stop-out and this morning's new short were joined into a fake "LONG" trade.
- **Today shows:**
  - trades **closed** in today's session (4:00 PM yesterday to 3:00 PM today);
  - trades still open;
  - today's fills.
- A trade that opened and closed before today's session is not shown.
