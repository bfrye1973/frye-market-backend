> **ARCHIVE. Nothing here is a live rule.** Replaced on Dec 30 2026 by `docs/engines/ENGINE3.md` (Brian's 5 rules). Kept only to look up why something was once done. Section numbers cited in older notes point here.

# Engine 3 — Rulebook (price action at the negotiated zones)

**Owner:** Brian · **Lead:** Claude Engine 3 Lead · **Independent review:** Sentinel · **Auditor:** ChatGPT Engine 3 · Umbrella issue **#446** (label `engine3`).
**This file is the single source of Engine 3's rules.** Bots read it; they never carry their own copy of a rule or a number. History, the v5 audit, the R1–R6 build log and case evidence: `docs/engines/ENGINE3_HISTORY.md`. Owner wording of every rule: claude.ai Project doc `claude/STRATEGY1_OWNER_TRADING_RULES.md` (cited as §n). If this file and the owner doc disagree, the owner doc wins and this file is corrected.

Last rewrite: Dec 8 2026 (owner: "rebuild for the long run"). **§0 rebuild plan owner-locked Dec 10 2026.** **§00 (the cage and the AI) owner-locked Dec 18 2026 — read it first.**

---

## 00. HOW ENGINE 3 WORKS NOW: THE CAGE AND THE AI (OWNER-LOCKED Dec 18 2026 10:53 AZ)
Owner: "Lock this in so you don't forget these rules. I like this a lot." · "we can't make the code too strict for the AI bot. The AI bot needs to have some reasoning behind these moves." (10:52) · Engine 3 starts reading when price gets into a zone; the AI bot reads the charts every 10 minutes (10:51).
**This section wins over anything below it that disagrees** (§0c "who is winning" = 10m close + next 5m close, the old 5m entry candles, the buffer counting as "in the zone", and the Dec 16 "Engine 3 does not read Engine 29" note are replaced). Why: the Dec 16 23:05 short (Case 001) — claude.ai Project docs `claude/ENGINE3_MANAGER_PASSOVER_2026-12-17.md`, `claude/ENGINE3_ENGINE6_REBUILD_DECISIONS_2026-12-17.md`, `claude/ENGINE3_LOCKED_CASE_TESTS.md`.

**Layer 1 — the cage: hard locks in code. The AI can never break them.**
1. Price is at the zone (Engine 26 woke Engines 3 and 4). Engine 3 never picks its own zone.
2. ~~No trade against a running ES Active Move~~ **REMOVED by the owner Dec 20 15:18** (Engine 6 removed its backstop too). The Active Move (Engine 29) is still read: shown to the AI as a fact and used by the AI-only hold-outside exception (item 5). Case 001 stays blocked by the location lock (nothing outside the zone).
2b. **End of wave 5 (owner Dec 21 07:44, 14:14, 14:17):** an Engine 22 Submicro wave 5 that has reached its 1.0 target (or is marked complete) blocks new trades in its direction, also while it extends ("the longs are blocked because submicro 5 is almost done"). Against it: **stay out completely until a 1h candle closes across the 1h EMA10** ("B. if not u will get chopped out like last 15 hours"); **one such close after the target was reached is enough: the block is finished and does not come back when price closes back on the wave's side** (owner 18:42: "if Price dropped below their 10 EMA on a one hour candle, the one hour candle thing should not come up again"). The target time is Engine 22's own first touch of a 1.0-or-higher level; if the card gives no time, the latest 1h close decides. Data limit: Engine 3 sees about 50 hours. Then a trade still needs 4c.
3. Fresh data only: missing or stale 10m candles or zone → WAIT (never a guess). A stale / unknown Active Move = no vote (owner Dec 17) — open question to Brian whether it should be WAIT instead.
4. Stops and size: Strategy 1 / Engine 8 rules. **Stop shown with every GO (`go.stopShown`) = 11 points past the far edge of the zone** (owner Dec 21 11:29–11:33; 6 months of pokes outside the owner's zones: 11 pts survives ~90%; the old 0.25% (~18.5 pts) pushed almost every trade to 1 contract). With `STRATEGY1_RISK40_SIZING_ENABLED=1` the trade takes this stop (logic/strategy1/engine3StopForTrade.js).
4b. **Who owns the zone: the whole visit, no clock (owner Dec 21 12:13–12:23: "There should be no time ... If price sits in the zone, Engine 3 and 4 should always be reading in the zone"; replaces the 2-hour re-entry of #1025, which is deleted):**
   - A side **owns** the zone once it takes the midline and holds it (one more 10m close), or breaks out strong from a negotiation.
   - It keeps owning it **for the whole visit, with no time limit**. It loses it only when: the other side takes AND holds the midline · price reaches the next zone · price stays **away from the zone for more than 2 hours**.
   - **Price leaves the zone and comes back (owner Dec 21 12:30–12:33: "When price comes back in the zone, you keep looking back the last hour or two on what price was doing in that zone. You don't start over." · "It needs to understand who's been owning the zone"):** if price was away for 2 hours or less, Engine 3 keeps reading the same zone story: whoever owned the zone still owns it. It remembers **who owns the zone, never an old GO**: every GO must still form fresh on a new candle inside the zone. Away more than 2 hours = a new story. Data limit, not a rule: Engine 3 is handed about 50 hours of 10m candles; if price has been at the zone without a break for longer than that, it says WAIT (it cannot see the start of the visit). (Replaces the Nov 30 "reset all signals when price leaves the zone" for ownership; old GOs still never carry over.)
   - A GO that ends with no fill (60 min), or a GO blocked by a lock, does **not** take ownership away.
   - Ownership no longer starts a GO (4c does). It is shown, it ends an open GO when the other side takes and holds after the GO started, and the AI reads it.
   - Every GO passes the same checks: 4c, the cage; Engine 4 volume in Engine 6.
   - **No GO and no entry while NEGOTIATING (owner Dec 21 12:37: "When price is going up and down, it's negotiating. Why would it give a go? ... There's no confirmation."):** while the closes are going back and forth across the midline, every GO waits, and an open GO is not "entry OK". The negotiation ends only by a strong break candle or a side taking and holding the midline (as before).
   - **Engine 22 kill (owner Dec 21 13:15: "If engine 22 kills a count, that means we can't take a trade. It doesn't matter what side we're on.")**: no new GO on either side while the count is killed (cage item 7). Every open GO ends and never comes back, also when price is away from its zone at that moment, even if the kill clears (owner Dec 18 11:26, kept in the GO ledger). The kill does not change who owns the zone.
   - The reason line says who owns the zone, since when, and what the next GO needs.
4c. **CONFIRMATION = the GO (owner Dec 21 14:11–14:27; replaces the midline GO: take + hold, first / later GO, 25% past the midline).** Owner: "when price gets back in the zone, it does not need to hit midline to light up engine 3" (14:11) · "1 closed 10-minute full candle and 1 closed 5-minute candle" (14:11) · "if it's going short, price has to be below the 10 EMA" (14:22) · "Let's just put in that 10-minute rule right now. 10-minute, 10 EMA, and see how it works" (14:27). SHORT (LONG is the mirror):
   0. **MIDLINE SIDE (owner Dec 30 2026 13:10: "Only take shorts under the midline, and only take longs above the midline"; 12:41: "I never told you to take a short above the midline and to take a long below the midline"):** the 10m candle closes **below the midline** for a SHORT, **above** it for a LONG. A close exactly on the midline is neither. This replaces "anywhere in the zone" (v8.5, Dec 21), which was the Manager's wrong reading of "does not need to hit midline to light up engine 3": price does not have to touch the midline, but it has to be on the trade's side of it. Binds the code, the AI and the live entry price (`entryArea`);
   1. the 10m candle closes below the 10m EMA10;
   2. it closes below the previous 10m candle's low, with a full body (at least 60% of the candle);
   3. the next 5m candle closes lower still. The GO forms at that 5m close. The 10m picks the side, the 5m only confirms.
   - Inside the drawn zone, with room to the far edge: 10 points (at most half of a thin zone). The 10 is the Engine 3 Manager's start number (told to the owner 14:20), not the owner's.
   - A new entry on an open GO needs the latest 10m close still on the right side of the 10m EMA10 **and of the midline**.
   - Side effect of 0 with the 10-point room: a zone 20 points wide or less has no place left to trade.
   - An opposite GO that forms ends the open one, in any zone.
   - The previous 10m candle must be the one right before: after a missing candle or the daily halt, the first candle cannot confirm. The confirming 5m candle must close inside the zone.
5. **Location (owner Dec 18 11:30 "yes"):** nothing outside the zone. The 25% limit is gone (Dec 21); the midline side is 4c item 0 (Dec 30). Binds the AI too. **One exception (owner 11:32 "yes"):** with a running move, the AI may call LONG while price holds just ABOVE the zone top inside the approach buffer (mirror SHORT just below the bottom in a down move), stop **past the far edge of the zone, like every Strategy 1 trade (11 points from Dec 21)** (owner Dec 20 13:17: the midline stop came before the 40-point rule; the 40-point rule sizes it) — Case 003.
6. **1h EMA10 (owner Dec 21 13:53 "Take out that 30 minute 10 EMA", 18:44 "Make it 10 ... closes in a row" (was 6, 13:57); replaces the 30m EMA10 lock):** after 10 straight 1h closes above the 1h EMA10 = **no SHORT**; below it = **no LONG**. Off on the first 1h close on the other side (a wick does not count), until a new run of 10. **Only a fast move counts (owner 18:48: "You need to start seeing price gapping out on 10 ema, if the one 1 hour is barely gapping out on price that's not considered price is moving fast"):** the last 10 closes must also be on average at least 20 points away from the 1h EMA10 (20 = the Manager's start value, `trendMinAvgGapPts`). It is meant for a fast move that runs for a long time; once a 1h close ends it, it does not come back in the consolidation after it (owner 18:42). Computed by Engine 3 from its own completed candles.
7. **Engine 22 count OK (owner Dec 7, put in the cage Dec 18 from the v8.1 reviews):** a killed Engine 22 count, or no Engine 22 read, stops every new GO and call (an open GO ends on a kill).
8. **After a trade closes: the midline first (owner Dec 22 09:36; v8.7).** Owner: "When we close out of a short or a long, before we get into another call, price has to hit the midline and see how price reacts around the midline before we can make another move." One lock, `MIDLINE_AFTER_CLOSED_TRADE` (`afterClose.js`); every other rule is unchanged.
   - The whole Strategy 1 PAPER trade is closed, long or short, win or loss -> **no call, either side**, until price trades at or through the midline of the zone price is at. A touch before the close, or coming close, does not count. A trade closed at the midline counts as the hit, if price really traded there when it closed.
   - Then **a side has to win the midline**; only that side can get a GO, and 4c and every lock still apply. The other side can win it later. In another zone, or once the zone story ends (4b), normal rules are back. Coming back to the first zone inside the same story (away 2 hours or less) it is still only the side that won it last. The next closed trade starts the rule again. If price moves to another zone before any reaction, it is that zone's midline that has to be hit.
   - **"Win" = a 10m close past the midline after the hit and the next 5m close on the same side. MANAGER'S START RULE, not the owner's:** he is still watching what the reaction should be ("That is the question of the day").
   - A GO from before the close ends with the trade (`TRADE_CLOSED`). No clock; kept in the GO ledger through restarts. Trades that cannot be read = no call; the card says so, and it stays that way until the paper trade journal is restored (an empty list `[]` also clears it). The AI bot is bound by it too. It does not see the owner's own live trades. The 4c line "the midline is not required" still holds when no closed trade is waiting.
   - Replays: applied only when the replay passes its own trades (`lastTrade`); each record says whether it was (`replay.afterClosedTrade`). Engine 20 does not pass them yet.

**Layer 2 — the AI's reasoning inside the cage.** Learned from Brian's labelled charts, not hard-coded. Every call says LONG / SHORT / WAIT with the reason in plain words.
- **FIRST READ, the AI bot (owner Dec 22 08:05 AZ: "I want your bot to start looking at micro and submicro. Tell them micro is a bigger picture ... Submicro are the 3 sublevels for micro"): Engine 22 MICRO for the bigger picture, then SUBMICRO for the smaller legs inside it.** For the bot only: the cage and the GO read the Submicro card. A dead or missing Micro count = Submicro alone. **SECOND LANE (owner Dec 22 12:10: "teach Engine 3 AI bot about the second lane"):** the bot also gets Engine 22's own 10-minute count of the Submicro wave: how far it went, what could come next, the price that proves it wrong. Brian's card always wins; the second lane is a caution, never a veto or a GO; old or missing = Brian's cards alone. The code never reads it (`ai/secondLane.js`).
- **FIRST READ: Engine 22 Submicro (owner-locked Dec 18 11:25 AZ: "yes lock that in righ now").** Every 10m the facts packet carries the Submicro card: current wave and direction (up / down), the current fib target and how close price is to it, the kill line. Read order: 1) Engine 22 Submicro → 2) the zone → 3) the 10m candles at the midline. Wave down + price near its fib at a zone = the wave is likely ending, watch for buyers (mirror for shorts); wave still running far from its fib = don't fight it. Brian: "engine 22 is going to be very accurate i have made a lot changes." Reasoning, not a lock (count killed = GO ends, no new trades, stays the hard rule). More power only on Brian's call as the Engine 22 Zone Learner scorecard proves it. The card is read on the same price basis as the zones (the old +63.75 translated read is not reused).
- Did a side take the midline (cross it from the other side) and hold it on 10m closes?
- Are buyers/sellers holding the zone — e.g. holding the top of the zone in an up move without ever reaching the midline (Case 003, Dec 17 night) — with a trigger like a 10m close above the recent small high?
- Pullback to buy vs a real reversal; the bigger trend (the AI chart reader reads the whole chart every 10 minutes).
- Is it a range? (AI Range Judge test approved, ~$30, after the code.)

**The AI caller (owner Dec 18 13:12 "i agree with a lets do that"):** at every zone (v8 healthy, Engine 26 at the zone), once per 10m picture moment, the AI makes the full call (LONG / SHORT / WAIT, or the hold-just-outside exception) from v8's facts (Engine 22 Submicro first) + the chart pictures, choosing only from the cage's choices (anything else = WAIT). SHADOW: saved next to the code's call (agree / disagree), changes nothing. Brian's labelled examples: `docs/engine3/v8ai/EXAMPLES.md`; owner-approved lessons: `docs/engine3/v8ai/LESSONS.md`. Cost approved ~$1–3/day (caps: 150 calls, $10/day). Switch `ENGINE3_V8_AI_ENABLED`. Routes `/api/v1/engine3/v8/ai/{latest,day}`.
**Until the AI earns the job (shadow first, scored, Brian switches):** the code's own strict caller runs as the live version, inside the cage:
- the GO is a confirmation (4c);
- entry = market at the GO only while price is still inside the entry area; 40-pt size rule from the real fill (Engine 8);
- the GO ends on: the other side taking and holding the midline · price reaching the next zone · Engine 22's count killed · an opposite GO forming · the trade closing (Layer 1 item 8) · 60 min with no fill. One wick or one 10m close against does not end it.
The AI runs beside it on the same cases: it must stay out of **Case 001** (Dec 16 short from below the zone) and should catch **Case 003** (Dec 17 hold at the zone top).
**Engine 6** is the second lock: reads the v8 record (its Active Move backstop removed by the owner Dec 20 15:18), can only block, never starts or flips a trade. Owner clarification (#960, Dec 18 11:05–11:08): no running move → qualified trades allowed; ES Master 50–61 deferred; no range-day / Live 10m lock by default; the AI belongs to Engine 3.
**Negotiation (owner Dec 18 11:27–11:29):** inside the zone, the last 4 completed 10m closes switched sides of the midline 2+ times → NEGOTIATING: NEUTRAL + alert "big move likely soon". A strong break out of it (full body ≥ 60% of the candle, closing ≥ 15% of the width past the midline) ends it at once (that side owns the zone); a weak break still needs one more 10m close holding. A take + hold or a strong break ends it the same way for either side, also the side that already owned the zone; crossings are counted again from there. A GO still needs 4c. Every GO still needs Engine 4 volume (Engine 6); the record says how each GO formed (`go.how`).
**A GO counts only at the moment it forms (owner Dec 18 11:26):** blocked then, not seen live, or ended = that GO is dead. The side that owns the zone keeps it (4b); its next GO needs the next confirmation (4c). Every formed GO and every end, whatever the reason, is kept in the GO ledger on the server disk.
**Entry:** judged on the last completed 10m close; v8 publishes `entryArea` (drawn zone, with room to the far edge) and Engine 6 / 8 must check LIVE price inside it before any fill (Dec 17 filled 30.5 pts from plan).
**Decided Dec 20 (owner 13:17):** the hold-just-outside setup uses the normal far-edge stop (no midline stop). **AI caller in the backtest (owner 13:17):** yes, run it on the past days, answers saved for reruns. **Still open (Brian):** entry method (test sheet); 3 vs 1 contracts (parked); close or tighten an open trade when Engine 3 flips. ES Master 50–61 deferred (#960).

---

## 0. REBUILD PLAN — OWNER-LOCKED Dec 10 2026 (09:36 AZ: "i agree with this game plan lock this in")

**Why:** root-cause audit (claude.ai Project doc `claude/ENGINE3_ROOT_CAUSE_AUDIT_2026-12-10.md`):
- Too many ways to say GO, most not the owner's rules (old 1m/5m momentum paths).
- Decisions made every minute, in the middle of candles.
- Patches stacked on patches.
- Same diagnosis as the Dec 2 audit, which failed because old logic was carried in and the process was never enforced.

**Owner's first priority (Dec 10 09:32):** Engine 3 must **read and understand price action in the zone**, not just count 10m closes.

**FREEZE (now):** no Engine 3 logic changes except this rebuild. New bad trades and misses go into the case list (golden set), never into code. Hotfix only for a crash or wrong data (labeled HOTFIX).

**The order (each step proven before the next):**
1. **Reader first (foundation).** Take the price-action reading code out of today's engine and make it a reader that only DESCRIBES what price is doing in the zone, on every timeframe. It never says GO.
   - What it describes: edge sweeps that close back inside, midline tests and who defends them (shrinking or growing bounces), speed of arrival / base / fast drop, absorption, failed and held breaks, 10m closes vs the midline, and what Engine 22 / Engine 18 show at the same levels.
   - First deliverable: a list of every reading piece in today's code (what it detects, timeframe, owner rule or not). The owner marks each one keep / change / drop.
2. **Check that the reader sees what the owner sees.** Run it on the past cases and live, next to the owner's chart. It's right only when its description matches his. No decisions yet.
3. **Add the decision on top.** The owner's rules turn the reading into LONG / SHORT / wait. One reading piece alone (one 5m wick, a few momentum bars) can light a siren, never a GO. The GO comes when the reading adds up to who controls the midline on completed candles (§10).
4. **Add the rest, one piece at a time:** entry timing (§10.5, 2nd candle), Engine 22 / Engine 18 grades, the GO window.

**Golden set:** every case from Nov 24 on (wins, losses, misses, bad GOs), each labeled by the owner with what Engine 3 should have done. The new engine must pass all of them. Afterwards they become a required GitHub test: a change that breaks one cannot merge.

**Rules for the build:**
- Start from the owner's rules. Nothing is carried over from old code "because it fits."
- Build beside today's engine, in shadow. Today's engine stays live until the owner switches.
- Delete what is replaced, in the same plan.
- Every PR: owner rule, root cause, history, replay (merge gate). Independent review on the exact commit. Owner "merge ###" / "go".

## 0b. CHART READER (AI that looks at the chart) — OWNER-LOCKED Dec 10 2026 (10:52 AZ: "i want you to lock this right now and create a bot with an assistant ... so we don't forget")

Full playbook: `docs/engine3/CHART_READER.md`. Part of rebuild step 1 (reading), proven in step 2.
- **Pictures + all candles:** Engine 3 reads every timeframe (1m to daily, completed only) and makes chart pictures at each
  10m close (last 2 h of 5m, last 8 h of 10m, owner zones drawn on), plus the last 30 / 60 / 120 min and the day's
  bigger picture in exact numbers.
- **Two halves:** the code reader is the measuring tape (exact, repeatable); the **Chart Reader** AI is the trader's eye
  (looks at the pictures + code facts, writes the same five answers every 10m: control, last hour, bigger picture,
  agree with the code or not, what would change its mind). It describes only; it never says buy / sell / GO.
- **Combine:** agree = strong read; disagree = CONFLICT flag. **The AI can only make the system more careful**: once
  promoted it may block or downgrade a GO, never create one. AI down or slow → code alone, never wait.
- **Rollout:** pictures + facts → Chart Reader in shadow (no effect on trades) → block power only after it passes the
  golden set and the owner says go. The live AI costs money (Claude API, ~$60/month estimate) → **owner OK first**.
- **Learning loop:** the **Chart Coach** (its assistant) grades every read, keeps owner-labeled examples and
  owner-approved lessons, turns a mistake repeated 3 times into a root-cause proposal, publishes a weekly scorecard,
  and re-tests any new model on the golden set before a swap. Files: `docs/engine3/chart/`.
- **Engine 22 at the zones — Engine 22 Zone Learner (AI bot) + Engine 22 Zone Developer (AI developer)** (owner Dec 10
  13:26 AZ: "write an AI bot that actually is able to learn this to be able to teach our new bot, so we don't forget";
  13:36 AZ: an AI bot **and** an AI developer that only learn Engine 22; 13:39 AZ: the Learner reads **every hour for right now**). A Submicro fib level at / near a midline = the likely turn (price often
  grabs the liquidity there and snaps back); a poke through is often the grab, only a held 10m break or Engine 22's kill ends
  it; price action always wins. Trust ladder: **now context + grade only** (never starts or blocks a trade) → act faster at
  its level → help start a GO, each step only with the owner's OK and the Zone Learner's scorecard
  (`docs/engine3/chart/ENGINE22_AT_ZONES.md`, `ENGINE22_SCORECARD.md`).

## 0d. MARKET READER (AI that reads the cockpit) — owner Dec 11 2026 10:58–11:00 AZ
- Owner: "create an ai developer to just read this … C top might be done then u look at dashboard and confirms it"; Engine 3 owns it, customized for Engines 3 and 4; **every 10 minutes, all ES futures hours**.
- It reads the cockpit numbers (ES meter, market health, breadth, stock volume, distribution, sectors, new highs/lows, the 1h feed, alignment) plus Engine 3 / 4 / 22. It says whether the broad market **confirms or diverges** from ES, and what that means for Engine 3's midline side and Engine 4's volume side.
- **Describes only, shadow, never a trade input.** The Chart Coach grades it. Playbook: `docs/engine3/market/MARKET_READER.md`. Switch `ENGINE3_MARKET_READER_ENABLED` (off by default).

## 0c. NEW ENGINE 3 — WHAT IT DOES (owner talk-through Dec 10 2026 13:43–14:33 AZ; owner 14:33: "lets do this")
Built beside v7 in shadow (switch OFF), from these rules only. v7 code is deleted only after the owner switches.
Items confirmed by the owner Dec 10 14:39–14:44 AZ; simplified 18:31–18:37 AZ (who is winning, chop). Items marked OPEN wait on the owner.

**Timing**
- 1m never decides. 10m decides who owns the zone. Two 5m closes in a row decide when to act.
- The engine decides at each completed 5m close, never every minute (owner 14:44: "start with the 5 minute and see how it
  goes"). Data safety checks may still run every minute. Completed candles only.
- Late entries are fixed by how we get in, not how often Engine 3 decides: the replay also measures a limit order near the
  zone edge / midline placed when the GO fires (Engine 6/8 working limit), next to the 2nd-candle entry. Owner picks.
- After the daily halt or the weekend it reads the candles from before the close: windows count candles, not clock time.

**Who is winning (owner Dec 10 18:31–18:37 AZ — "make it very simple": above the midline longs are winning, below
the midline shorts are winning).** One rule, read on completed candles: the last 10m close **and** the 5m close right after it.
- Both above the midline → **longs winning**. Both below → **shorts winning**.
- On different sides → **chop = negotiation at the midline → NEUTRAL**, with the alert **"Negotiation at the midline: a big
  move is likely soon"** (owner 18:35–18:37). The alert wakes the Chart Reader for an extra read; Engine 3 keeps deciding at
  every 5m close so it calls the side as soon as one side holds.
- A close within the 0.5-pt hold band counts for the side already winning (§10.1); with nobody winning it is NEUTRAL.
- This one rule replaces the old held break, the 3 defended tests and acceptance (6 × 10m) as GO signals.

**CHANGED — owner Dec 15 2026 07:54 AZ: the ride never gives a GO by itself.** "If price is below the 10 EMA going down
hard, yes, you start looking for a short, but you don't give it a short go right away … keep our rules on who is controlling
the midline." The ride is now a **watch alert only** (`alerts.rideWatch`: "watch for a SHORT/LONG, no GO until sellers/buyers
win the midline"). The GO comes only from **who is winning the midline** (10m close + the next 5m close past it). The midline
rule reads the whole visit, also during a ride. Switch `rideGivesGo` (default **false**); the old ride GO below stays in code
for replay only. Cause: Dec 15 07:40 ride GO SHORT while price was still above the midline; price swept under the midline to
~7058 (Engine 18: midline no owner, bottom 7051.75 untested) and came straight back.

*(Old rule, replay only:)* **Riding into a zone on the EMA10 (owner Dec 10 18:54–19:00 AZ).** "If price is moving into the zone and it's above the
10 EMA, as long as price holds the 10 EMA it's gonna stay in that direction; once it crosses down it starts into neutral. It
starts reading price action." / "Of course you can start a new trade. I wouldn't want to miss a new trade if price is screaming up."
- Price arrives in a zone moving up (came up into it) and the last completed 10m close before the visit is **above the 10m
  EMA10** → riding LONG. Mirror: came down into it, below the EMA10 → riding SHORT.
- **When to GO (owner 19:03–19:06, 20:04):** a completed 5m candle **reaches the midline and closes holding past it** on
  the ride's side (a wick to the midline that is rejected does not count, owner 20:04 "A yes"), and the gap between the
  midline and the 10m EMA10 is **big (≥ 1× the 10m ATR frozen at the visit start: "a lot of momentum behind us")** →
  **GO**; a new trade is allowed. A **small gap** → no ride GO; the midline rule reads it from that moment (fresh).
  1× ATR is a starting number; the daily reviews say if it should be higher or lower.
- **A ride GO starts only ON a midline candle (owner Dec 10 20:52 "yes", re-audit N04):** if that candle is blocked (e.g.
  rule 16, too close to the far edge), the GO does **not** start later away from the midline; it waits for price to come
  back to the midline and hold it again (another hit, gap still big). The first hit still decides big / small gap.
- **Ride entry: MARKET at the GO for now (owner Dec 10 21:14: "let's hold off on that limit order stuff so we can get
  this thing up and running", then "2").** A ride GO enters like the other GOs: a market order at the GO, only with price
  in the zone or its approach buffer, same Engine 26 visit, healthy data; Engine 4 + Engine 6 still gate it.
  *On hold (owner 20:04–20:05, not built):* a limit at the midline; if unfilled within 5 minutes of actually placing it,
  a market order only inside the zone; else no trade. `rideEntryPlan()` is kept in code but not published; the replay
  keeps it as the reference mode `RIDE_LIMIT_PLAN` (idealized: limit placed at the GO).
- **Engine 4 still confirms the ride** (owner 20:16: "you have to wait for Engine 4 volume before Engine 6 approves it"):
  Engine 6 approves a ride GO only after Engine 4 v8 confirms the same side in the same visit, like every other GO.
- The ride holds while completed 10m closes stay on that side of the EMA10. During the ride the midline rule is not used
  (rules 15 and 16b are midline rules and do not apply to the ride; rule 16, no LONG into the top from below, still applies).
- The **first 10m close across the EMA10 ends the ride (and a ride GO) → NEUTRAL**; then Engine 3 reads the midline (who is
  winning) using only what happens after that close.
- **One red 10m candle during a LONG = a warning** ("sellers may be stepping in"), still LONG; mirror for a SHORT.
- This is also how a GO carries into the next zone: the old zone's GO ends at the next zone (hand-off) and the ride carries
  the direction there. An open trade always runs until Engine 8/9 sell everything (Engine 3 never closes a trade).

**A GO needs:** price at the owner zone Engine 26 gives (Engine 3 never picks its own), price in the zone or its approach-side
buffer, and either **the ride** (above) or **one side winning** (the midline rule) — a GO in that direction. Those are the only GO signals: the edge sweep and the
liquidity grab (rule 19) are dropped (owner 18:47) because the rule covers them (a sweep or a grab that then holds the midline
is that side winning). Engine 3's decision no longer depends on Engine 4 (§2 stands).

**Never a GO when:**
- Rule 15 half-zone: a SHORT in the top half or a LONG in the bottom half before a 10m close across the midline.
- Rule 16: LONG into the top from below, SHORT into the bottom from above.
- Rule 16b: the midline did not hold on the last 10m close plus the 5m close after it (owner 14:40: "i like this one").
- Data safety: price feed does not match the 1m bars; **stale data: the last completed 5m candle is more than 10 minutes old**
  (owner 19:40: "you decide"; no new GO and Engine 6 sees the record as unhealthy); Engine 26 zone mismatch.
  Same "you decide" data rule, re-audits #2/#3 (Dec 10 evening), all fail closed (no new GO, entry "no", record unhealthy):
  **no snapshot price** (the 1m close is shown for context only); **5m history that does not reach back to the visit
  start** (the GO cannot be rebuilt in full); **the frozen ATR needs a full 14 10m true ranges** before the visit, else no
  ride GO. Entry OK on the dashboard is "no" whenever the data is not healthy (re-audit N10).

**Entry:** the 2nd of **two candles in a row** in the trade direction after the GO (owner 20:04 "two green candles in a row"). Setting `entryCandle` = 5m or 10m; the replay decides
(owner 14:28: we get in late at the edges and the stop gets too big). Stop: Strategy 1, 0.25% beyond the far edge (owner-locked, Engine 8).

**A GO stays on (no flicker) and ends on** (owner 18:32–18:37): the other side winning (the rule above → a GO the other way);
**chop at the midline → the GO turns off, NEUTRAL + the negotiation alert** ("we don't know which direction it's gonna go").
Leaving the zone does **not** end a GO (owner 18:32: "until it breaks the midline, that's when we change").
**Price reaches the next zone → this zone's GO ends** (owner 18:44) and the ride carries the direction into the next zone
(owner 18:54–19:00). **No time limit** (owner 18:44: "go does not end after 60 minutes
no fill"). A wick through and back never counts.

**Kept as context / alerts (never start or block a GO):**
- Engine 22: **alert only** when a Submicro fib level is very close to a midline ("watch this level"); closeness = the zone
  buffer max(15% width, 2 pts) (owner 14:41;
  15% per owner 17:31: "i like this this alert will wake up your bot"). No grade bump, no Engine 22 kill. The Engine 22 Zone Learner tracks it.
  When the alert fires (owner 14:42, "both"): the Chart Reader takes an extra read right away and the Engine 22 Zone Learner
  looks right away. (The rule 19 "on watch" is gone with the liquidity grab, owner 18:47.)
- **Engine 6 rule C1 is separate and stays (owner Dec 10 19:37):** when Engine 22's count is invalidated (KILLED / UNKNOWN /
  stale), Engine 6 vetoes every new trade until the count is OK again ("we're not on the right track for Elliott wave").
  Engine 3 still treats Engine 22 as alert only; C1 lives in Engine 6 (PR #673, switch OFF, waits on Engine 22's countGate).
- **Engine 6's 8-point target check is dropped** (owner Dec 10 19:39: "we're trading zone to zone so that doesn't matter");
  Engine 6 Manager makes that change (asked on PR #763).
- Engine 18 levels shown (context only; "defender must match" deleted, owner 19:40). EMA10 travel kept (market direction, shown).
- Shared Engine 22 card reader and the near-zone buffer file stay as they are (Engine 4 / Engine 26 / Engine 6 use them).

**Grades:** none (owner 19:15: "drop the grades"). Zone Lab learns how to grade from scored GOs (`docs/engine3/GRADING.md`) and
proposes a grade after 20+ GOs; Brian decides.

**Memory:** no state file. Visit (zone + start), who is winning, frozen ATR (at visit start), last decision
and the GO are rebuilt from the saved candles at every decision, so a restart can never keep an old GO alive.

**Deleted (owner Dec 10):** paths A and B, the point score and their 4 guards; 1m chop / two-way bar / overlap; MIDLINE_HOLD;
EDGE_HOLD; 2-cycle hold; 5m/1m cancels, anchor, box, opposing control; 5m weakening gates; R3 first-rejection cancel;
acceptance counting closes outside the zone; the inside-zone check switched off by stable GO; stable GO ignoring warnings;
Rule B + chop-negotiation holder machinery; defense quality score; 2 shadow copies of the engine; the state file;
the fib reclaim GO; the Engine 22 wave-end grade bump and kill; the chase guard (for now); rule 14 (until Engine 18 is efficient);
held break, 3 defended tests and acceptance as GO signals (18:31); the edge sweep and the liquidity grab (18:47); the 60-min GO time limit (18:44);
the "no call on the first bar back" wait (19:15: the rules already wait for completed closes); the WATCH / SIREN sirens (19:43);
Engine 18 "defender must match" (19:40).

## 1. Engine 3's one job
Engine 26 says **where** (the owner's zones). **Engine 3 says what price is doing there**: is buyer or seller control developing at this zone, right now — LONG, SHORT or NEUTRAL, with a grade and whether entry is OK now.
- Engine 3 never creates permission or orders. Engine 4 (volume) is independent. Engine 6 decides permission and needs Engine 3 **and** Engine 4. PAPER only. No lookahead.
- Engine 3 does **not** set stops or targets (Engine 26B / Engine 8, §3, §12).

## 2. Read order — every cycle, before any decision (§11, owner-locked)
1. **Engine 22 Submicro card** (wave, direction, levels touched/next, invalidation, wave-end state, expected next).
2. **Engine 26 location** (zone, midline, visit, buffer side).
3. **Engine 18 liquidity** (size and defended state at the midline and edges).
4. **Price action** (who holds the midline, tests, sweeps, breaks).
5. **Engine 4 volume** — shown with the read only; Engine 3's decision never depends on it.
- Each source reports what it says or "not read"; never a guess. One module reads other engines (`v7/context.js`). New sources are added there, never as special branches.

## 3. Principles (general; they apply to every zone, wave and session)
**P1 — Location first.** Engine 3 only reads price action during a zone visit given by Engine 26. No visit = WAIT.

**P2 — The visit is one story.** Evidence counts only from inside the current visit (no rolling windows reaching back before it). Leaving the zone resets signals (§7.1); a return is a new visit. *(When the reading area is on, P2 uses the reading area — see P10.)* The daily halt / weekend ends the visit, except with the pre-open brief on (`ENGINE3_V7_PREOPEN_BRIEF_ENABLED`, #647): the close's visit continues at the reopen only if the first completed bars are in the same zone + buffer and the carried call re-passes every check (current Engine 22 kill not broken, no held 10m break against it, price on its side of the midline, price-feed guard, entry checks); else a fresh visit.

**P3 — Who holds the midline owns the zone (§10).** The midline is the decision line. A side owns it by:
- **defense** — repeated tests (wicks into/through, completed closes back on its side), or
- **acceptance** — holding: N completed 10m closes in a row on its side (a close in the hold band counts for the holder).
The other side takes ownership **only** on a held 10m break: a completed 10m close beyond the midline band **and** the next 10m bar also beyond.

**P4 — Don't fight the owner.** While a side owns the midline, Engine 3 does not call the other direction (NEUTRAL instead, with the reason). Far-edge rejections, negotiated price on smaller bars (P12), speed of arrival lower the owner's grade; they never flip it or block it.

**P5 — Momentum into an untested midline** may be followed; the first completed rejection there → NEUTRAL; repeated rejections by the other side → that side.

**P6 — Edge sweep = set-up, midline defense = trigger (§10.4).** A wick through an edge that closes back inside sets up the opposite side ("forming"); the call comes when price reclaims and defends the midline.

**P7 — Waves give context and grade, never the call alone (§10.3, §11).** A corrective wave ending (Engine 22 wave-end CANDIDATE or CONFIRMED, level touched, invalidation not broken) at the zone raises the grade toward A++ for the side Engine 22 expects next. Price must still confirm. Engine 22's invalidation broken = the wave support is withdrawn. Engine 22 alone never calls. With `ENGINE3_V7_WAVE_END_STATE_ENABLED` (#647) the CANDIDATE / CONFIRMED / KILLED state is read from Engine 22's published wave end (known-at <= now); KILLED, or a completed 10m close beyond the wave-end kill, withdraws the support at once (and is a P14 (b) end). Off: as before, CONFIRMED only; the state is shadow.

**P8 — Confluence is generic.** When 2+ independent sources agree on the level price is testing, the siren turns on for the side Engine 22 expects. More agreeing sources = higher grade. No source-specific special cases.

**P9 — Entries only where the owner's zones worked.** New entries only **inside the drawn zone or within the approach-side near-zone buffer** (§8, value in code; the buffer counts as the zone). No entry on the far side beyond the edge. P9 is the same for every path, **acceptance included**: the #680 rule "an acceptance call needs price inside the drawn zone" (`acceptance.callNeedsPriceInsideZone`) contradicted §8 and is removed when the stable GO switch (P14) is on. Until that switch is on, live keeps the #680 rule.

**P10 — Watch wider than you trade.** When the reading area is on (Engine 26 `midlineZones`), Engine 3 keeps its visit, call and memory across the whole reading area, but entry is still governed by P9. Watching never widens where Engine 3 enters.

**P11 — No chasing.** A GO must start legitimately: no start once price has run away from where the call was made (chase guard, rule 22) or outside the zone + buffer (P9); no long into the top of a zone from below and no short into the bottom from above (§2C, rule 16). With the stable GO (P14) these are checked **once, when the GO starts**, not every minute. (Switch off: as before, re-checked every minute.)

**P12 — Negotiated price at the midline (owner Dec 8 2026 17:51–17:52 AZ; wording Dec 10 10:03 AZ: never call it "chop").** Back-and-forth at the midline is **negotiated price**: buyers and sellers are battling, or a big institution is quietly buying (or selling) in this zone, which means price may move fast once it's done. *"All you need to know is if price is holding above or below the midline. All chop is, is price at a negotiated line, meaning somebody is buying a bunch of options."*
- Engine 3 keeps asking one question: **which side of the midline is price holding on completed 10m closes?** The side that holds owns the zone (P3: defense or acceptance; or, until then, the side of the current run of completed 10m closes, `chopNegotiation.minRunCloses10m` in code). Ownership still changes only on a held 10m break (P3).
- **Small back-and-forth never blocks a side that is holding.** Overlapping candles, 5m closes crossing the midline, a contested midline, a 1m poke across: for the holder they lower the grade at most one step (`chopNegotiation.chopGradeSteps`, counted once), never block or neutralize the call or the entry.
- **Engine 3 waits (NEUTRAL) only when neither side is holding** (true 50/50: no owner by defense or acceptance and no current run) while price negotiates at the midline — reason "negotiation at the midline: neither side holding yet".
- Conflicting LONG + SHORT evidence while one side holds = the holder's side; with no holder it waits. One move is never counted twice.
- Switch `ENGINE3_V7_CHOP_NEGOTIATION_ENABLED` (§6; the old code name keeps the word). Off = the old rules (rule 10 blocks; R4 / R2 rules) plus a shadow `chopNegotiationShadow`.

**P14 — A GO is stable (owner Dec 8 2026 11:31–11:37 AZ).** Once Engine 3 gives a GO (call + entry OK), it stays on; it is not re-decided every minute. A GO ends **only** on:
- (a) a **held 10m break against it** — LONG: a completed 10m close below the midline hold band and the next completed 10m close also below (P3 shape); SHORT mirror;
- (b) **Engine 22's count invalidated** — a completed 10m close beyond the card's invalidation / kill level, or Engine 22 marks the count invalid (the same read Engine 3 uses for P7), against the GO's side or with no known side;
- (c) an **opposite call** from Engine 3;
- (d) a **time limit with no fill** — `go.maxMinutes` (code; PRE_REGISTERED 60).
- (e) **the daily halt / weekend** — only with the pre-open brief on (#647): a GO never crosses a halt and none starts inside one. At the reopen a new GO starts only legitimately: a carried call that passed all its pre-open re-checks and this cycle's entry checks (or a fresh call); its time limit (d) runs from the new start. Pre-open brief off: no (e); a GO still cannot reach the reopen without a fill while (d) is 60 min (the halt is 60 min), but with a fill or with no time limit it can.
- (f) **price reaches the next zone** — only with `ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED` (owner Dec 8 19:35 AZ: "make the go signal end ... when it hits the next zone"): price inside a *different* Engine 26 zone or its approach-side buffer. A GO belongs to its own zone. Whatever Engine 3 says at the next zone (a SHORT off it, or a new LONG) starts fresh and must pass that zone's own start checks (P9, P11). Off: shadow `go.nextZoneShadow`. *(Sentinel Dec 8: without (f), a GO from one zone gave "entry OK" at the next zone without that zone's chase / rule 16 checks.)*
- (g) **the setup failed, on 10m** — only with `ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED` (owner Dec 8 20:10 AZ: "use 10m for both starting and ending"): a GO started by a fib-band reclaim ends when a completed 10m bar after the start closes back through the reclaimed line. 5m closes never end a GO (they move the siren and the grade only).
Price moving out of the zone / buffer **in the GO's direction does not end it** ("if price is long and price leaves the buffer going up it should stay on; the only time it should not be long is if price drops below the midline"). Not an end either: a single 10m close or wick against it, 1–2 pt pokes, grade changes (the grade may change while the GO is on), room, weakening, and the per-minute rules 15 / 16 / 22. Those are start checks (P9, P11).
- **Order side (Engine 28 team / Engines 6 and 8).** While a GO is on Engine 3 publishes `go.entryArea {low, high}` (zone + approach-side buffer), `go.limitPrice` (top of the entry area for a LONG, bottom for a SHORT) and `go.priceVsEntryArea` (`INSIDE` / `BEYOND_FAVORABLE` / `BEYOND_AGAINST`). Engine 3 never places or changes orders. For the order side to use it: market entry when `INSIDE`; a pullback limit at `go.limitPrice` when `BEYOND_FAVORABLE`; no new entry when `BEYOND_AGAINST`; cancel the limit when the GO ends (`go.active` false, `go.endReason`).
- Switch `ENGINE3_V7_STABLE_GO_ENABLED` (§6). Off = the live record is unchanged plus a shadow `goShadow`.

**P13 — Fast moves.** A fast impulse into a zone is not by itself a reason to call with it (rule 21). *Open owner proposal (Dec 8):* after a fast move into a zone, the counter-move needs a base first. **Not a rule yet** — to be checked against rule 21 and the weakening rule as one principle before anything is built (§8 of this file).

## 4. Grades
- **A++** = midline defense/acceptance **plus** a confirmed Engine 22 wave end at the zone (real publish time).
- **A** = repeated midline defense or acceptance, or a reclaim at the midline.
- **B** = edge holds, momentum path, or A with a conflict / weakening.
- Grade cuts come from P4/P12 conflicts; caps and order are in code (`decision.js`).

## 5. Where numbers live (never typed into bot instructions)
- All thresholds: `services/core/logic/engine3/v7/engine3V7Config.js`. Every value is labelled **OWNER_LOCKED** (owner decided), **PRE_REGISTERED** (set before testing; tests decide) or **OWNER_OPEN** (waiting on the owner).
- Near-zone buffer (§8): one shared constant `ZONE_BUFFER_PCT_OF_WIDTH` in `v7/zoneBuffer.js` (Engine 26 reads the same constant).
- Levels and prices come only from the published records of Engines 22, 26, 18 and 4. Bots read them; nobody types them.

## 6. Switches (Render env vars on `frye-market-backend-1`)
Owner OK for every change. "Live" = value as last set by the Lead on the owner's word.

| Switch | Does | Live | PR |
|---|---|---|---|
| `ENGINE3_V7_LIVE_ENABLED` | v7 + Engine 4 v8 drive Engine 6 PAPER approvals | **yes** (Dec 3 07:55) | #515/#518 |
| `ENGINE3_V7_SHADOW_ENABLED` | kill switch for v7 (`no` = off) | on (default) | #513 |
| `ENGINE3_V7_READ_ORDER_ENABLED` | read order §2 + confluence P8 | **yes** (Dec 3 20:44) | #581 |
| `ENGINE3_V7_ROOM_CHECK_MODE` | rule 17: `CURRENT` / `MIDLINE` / `OFF` | **OFF** (Dec 7 ~17:54, owner) | #671 |
| `ENGINE3_V7_ACCEPTANCE_ENABLED` | P3 acceptance + P4 | **yes** (Dec 7 20:53, owner) | #680 |
| `ENGINE3_V7_PREOPEN_BRIEF_ENABLED` | carry the close's visit across the daily halt / weekend (P2); a GO never crosses a halt (P14 e) | **yes (Dec 8, owner: "make all your changes today go live")** | #647 |
| `ENGINE3_V7_WAVE_END_STATE_ENABLED` | read Engine 22 wave-end CANDIDATE / CONFIRMED / KILLED (P7; KILLED also ends a GO, P14 b) | **yes (Dec 8, owner)** | #647 |
| follows `ENGINE26_MIDLINE_ZONES` | reading area ±30 watch-only, entries per P9 (P10) | **off on purpose** (owner Dec 8: mixed replay); not merged; Engine 26 switch off | #677 (draft) |
| `ENGINE3_V7_CHOP_NEGOTIATION_ENABLED` | P12 negotiated price: the side holding the midline on 10m closes is never blocked by back-and-forth at the midline (grade one step at most); 50/50 = NEUTRAL "negotiation" | **yes (Dec 8 18:43, owner)** | #706 |
| ~~`ENGINE3_V7_R6_ENABLED`~~ | **removed Dec 8: superseded by P12 / P3** (was Engine 18 inZone read + chop modes A/B/C; never on live) | — | #590 |
| `ENGINE3_V7_STABLE_GO_ENABLED` | P14 stable GO (`go` record, order-side fields; acceptance follows P9; `go.maxMinutes` 60) | **yes (Dec 8 16:59, owner)** | #696 |
| `ENGINE3_V7_GO_NEXT_ZONE_END_ENABLED` | P14 (f): a GO ends when price reaches a different zone (+ its buffer); off = shadow `go.nextZoneShadow` | off (owner OK to switch) | #709 |
| `ENGINE3_V7_FIB_RECLAIM_10M_ENABLED` | R4 rule 5 fib-band reclaim needs a completed **10m** bar (dip into the band, close back beyond the zone edge); fails on a 10m close back inside. A 5m reclaim = siren only | off (owner OK to switch) | #709 |
| `ENGINE3_V7_GO_END_ON_FAILED_SETUP_ENABLED` | P14 (g): a reclaim GO ends on a completed 10m close back through its line | off (owner OK to switch) | #709 |
| `ENGINE3_V7_E18_DEFENDER_MATCH_ENABLED` | Engine 18 level supports only the side its defender protects (Dec 8 bug: sellers at 7,226 counted for a LONG) | off (owner OK to switch) | #709 (was #711) |
| `ENGINE3_V7_HELD_MIDLINE_ENTRY_ENABLED` | Rule 16b (owner Dec 10, §10.1): no entry unless the last 2 completed 10m closes are on the call's side of the midline (±0.5 pt counts); every path, fast flip included | off (owner OK to switch) | this PR |
| `ENGINE3_READER_ENABLED` | Rebuild step 1: publish the READER (`reader` field; describes only, never calls; `docs/engine3/READER.md`) | off (owner OK to switch) | this PR |
| `ENGINE3_PICTURE_ENABLED` | Rebuild step 1 / §0b: every candle 1m–daily, market context (last 30/60/120 min, swings, tries, session, 1h/4h, zones today), command-center numbers, and three chart pictures at each 10m close for the Chart Reader (`docs/engine3/PICTURES.md`). Describes only | off (owner OK to switch) | engine3-picture PR |
| `ENGINE3_CHART_READER_ENABLED` | §0b Chart Reader AI in SHADOW: reads the three pictures + facts at each 10m close (needs `ENGINE3_PICTURE_ENABLED` and the `ANTHROPIC_API_KEY` Render secret). Runaway caps only `ENGINE3_CHART_READER_MAX_PER_DAY` (300), `..._MAX_USD_PER_DAY` (50) — owner Dec 10: no limits while training; model `ENGINE3_CHART_READER_MODEL` (claude-sonnet-5-5), effort `ENGINE3_CHART_READER_EFFORT` (high). Changes nothing in trading | off (owner approved cost Dec 10; OK to switch) | engine3-chart-reader PR |
| `ENGINE3_NEXT_ENABLED` | **New Engine 3 (§0c)** in SHADOW: runs every snapshot cycle after Engine 4 v8, publishes `engine3Next`, writes the day log (`/api/v1/engine3/next/day`), shows the "New Engine 3 (shadow)" line on the Trader View, and an Engine 22 alert wakes the Chart Reader + writes a wake for the Engine 22 Zone Learner. Nothing reads it for permission | off (owner OK to switch) | #757 |
| `ENGINE3_NEXT_LIVE_ENABLED` | **New Engine 3 drives Engine 6**: the live gate, the GO limit and the Trader View read the new engine (v7 record shape, `engine3Source: "next"`); v7's record moves to `engine3V7Legacy`. Needs `ENGINE3_NEXT_ENABLED` and `ENGINE3_V7_LIVE_ENABLED`. Engine 6 still needs Engine 4 v8 to confirm (§7.6). **Engine 4's `ENGINE4_V8_ENGINE26_VISIT_ENABLED` (#764) must go on before or with this switch, or Engine 6 blocks every trade (visit IDs differ).** Rollback = switch off | off (owner flips after the shadow session) | #757 |
| (constant) `ZONE_BUFFER_PCT_OF_WIDTH` | §8 near-zone buffer = 15% of zone width, min 2 pts, approach side only (owner Dec 10 17:31: back to 15%; was 20% Dec 8 #691) | **15%** (merged Dec 10 ~18:00) | #762 |

## 7. Team and how Engine 3 learns
| Bot | Job | Never |
|---|---|---|
| **Lead** (Claude) | design, assignments, keeps this rulebook | merges or changes live without the owner |
| **Builder** | builds changes behind switches, with tests and replays | switches anything on, merges |
| **Zone Lab** | scores every Engine 3 call and zone visit (replay + live) | changes trading behavior |
| **Reader** | pattern library from zone visits | changes code |
| **Sentinel** | independent review of the exact SHA | fixes or merges |
| **Chart Reader** (AI) | looks at the chart pictures + code facts every 10m close; five-answer read (§0b) | says buy / sell / GO; creates a GO; merges |
| **Chart Coach** | Chart Reader's assistant: grades every read, keeps examples / lessons / scorecard, proposes lessons on 3 repeats | changes code or the reader's instructions without the owner |
| **Engine 22 Zone Learner** (AI bot) | every hour in the session: reads the pictures + Engine 22 card, hourly note; after the close: records every fib-at-midline moment, keeps the Engine 22 at-the-zones scorecard, teaches the Chart Reader, proposes trust steps | lets Engine 22 start or block a trade; re-counts waves; changes code |
| **Engine 22 Zone Developer** (AI developer) | builds the Learner's research tools (point-in-time Engine 22 history, fib-at-midline finder, outcome labeler, scorecard) with tests | anything on the live path; merges |

**Learners propose, the owner decides.** A miss that repeats becomes a written proposal to change a principle (with the evidence: dates, outcomes, which principle), never a direct patch.
- **Daily learner = Zone Lab.** After each ES close it grades every Engine 3 call and zone visit, writes one note to `docs/engine3/LEARNING_LOG.md`, and turns a miss seen on 3+ separate days into a proposal in `docs/engine3/PROPOSALS.md` (pending owner review). It runs automatically every trading day after the close (scheduled task) and merges its own docs-only log/proposal PRs (owner Dec 8 2026; those two files only — anything else waits for the owner). Shown on the dashboard Learning tab (Price action group).

## 8. How Engine 3 is changed (owner's bot standard, Dec 8)
1. **Find the real cause** in the code and the rules, not just the bad output. Ask where else it could happen.
2. **Fix it where it belongs, once:** a principle in this rulebook, a number in config/code. Never a one-case rule, never a number in a bot prompt.
3. **Keep bot instructions short:** read this rulebook, read the published data, look at the chart, report.
4. **Think a month ahead:** if a fix adds a special case, it's a band-aid — ask the owner first.
5. **Design → independent review → build → replay → owner OK → switch.** Every change ships OFF by default, with a shadow record.
6. **Before adding a switch, check the open ones (§6)** for overlap; prefer extending a principle to adding a new path.

## 9. Code map (short)
- v7: `services/core/logic/engine3/v7/` — `context.js` (reads other engines), `location.js` / `visit.js` / `zoneBuffer.js` (P1, P2, P9), `zoneState.js` / `midlineAcceptance.js` / `midlineR4.js` (P3–P6), `evidence.js` (paths A/B/C), `confluence.js` (P8), `decision.js` (calls, grades), `entryChecks.js` (P9, P11, rules 15–22), `stableGo.js` (P14), `chopNegotiation.js` (P12), `preOpenBrief.js` (P2 across the halt, P14 e), `waveEndState.js` (P7 wave-end state), `engine3V7Config.js` (numbers), `runEngine3V7.js` (cycle, switches). Rule-to-file map and build notes: `v7/README.md`.
- Output: `confluence.context.reaction.engine3V7`. Gate into Engine 6: `services/core/logic/engine6/engine3V7LiveGate.js`.
- Replay (read-only): `/api/v1/replay/es/times`, `/api/v1/replay/es/snapshot`. Never commit snapshots or bars.
- Spec: `docs/engines/ENGINE3_REBUILD_SPEC.md`. History: `docs/engines/ENGINE3_HISTORY.md`.

## Guardrails
PAPER only · engines confirmation-only · no lookahead · no raw market data or secrets in the repo · owner OK for every merge, switch, cost and rule change · owner zones read-only (Engine 1 excepted) · do not edit Engine 4/6/8/9/18/22/26 code.
