# Owner ticket: Close part of a position — rule sheet (owner Dec 21 2026, 13:25 AZ)

Owner ask: "change engine 8 so I can sell one independently, not sell them all at the same time."

## What it does
The owner picks **how many contracts to close** (1 up to one less than the open position) and clicks **Close N**.
The ticket asks "Close N of your SHORT/LONG M at market?" first. Nothing is sent without that confirm.

## Steps (in this order)
1. **Check before touching anything.** Each failure here changes nothing:
   - ticket enabled;
   - exactly one MES position, with a known side;
   - N is a whole number, ≥ 1 and < the position size (to close everything, use CLOSE POSITION);
   - no entry order is waiting;
   - the position has at least one live stop, and all its stops share one price;
   - the current price is known, and that stop price is still on the losing side of it.
2. **Cancel the position's stop and target orders.** This uses the same cancel-and-recheck as CLOSE POSITION.
3. **Buy back (short) or sell (long) N at market.**
4. **Re-read the position from Ironbeam** and place **one new stop at the same stop price** for whatever is really left. The stop size always comes from Ironbeam's position, never from a guess. If step 3 failed, the full position gets its stop back.
5. Pushover alert with the result.

## Rules
- **The target is not put back** in this version. A separate target with no link to the stop could fill and leave a stop that opens a new trade. The page says "target removed, stop kept at X". The owner can add a target later in Ironbeam.
- **Allowed while the kill switch is on.** It only reduces risk, like CLOSE POSITION.
- **For a few seconds between steps 2 and 4 there is no stop.** This is the same as CLOSE POSITION. If step 4 fails, a "POSITION MAY HAVE NO STOP" alert goes out.
- **One owner action at a time**, using the same lock as the other ticket actions.
- **Owner click only.** No engine or agent may call it.
