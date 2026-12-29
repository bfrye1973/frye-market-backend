# Engine 22: 30-minute Wave Read playbook

**Read `docs/engine22/WAVE_RULES.md` first** (the rulebook, principles P1–P14: every corrective leg subdivides (P2), one Fib method (P3), completion levels (P5), kill rules (P9)). Cite principles by ID. The live count comes from `owner-anchors.json` / wave-read-inputs, never from the rulebook. This playbook only says how to apply it in a read.

How the Engine 22 Wave Analyst reads Micro/Submicro ES every 30 minutes. Taught from the owner's live session on 2026-11-30. **Research only. A wave read never creates trade permission** (Engine 3 reaction, Engine 4 volume, Engine 6 permission are unchanged).

## Inputs (read, never guess)
1. **Owner anchors:** `services/core/data/engine22/owner-anchors.json` and the Master Sheet History tabs (latest row wins).
2. **Scanner counts:** `currentWavelength.scannerShadow`, all valid counts with their invalidation.
3. **Fib levels and touches:** `currentWavelength.ownerNov29LowerDegree.*.levels` (TOUCHED = green).
4. **Engine 18 liquidity:** lines on the wave anchors (APPROACHING / PENETRATED / RECLAIMED / SWEPT_AND_HELD / ACCEPTED_BEYOND), sweep count, sweep high/low, volume vs normal, buy/sell share, delta, "absorbed". Map lines (e.g. BUY 7348 swept & held 14×).
5. **Volume profile:** POC / HVN / LVN / air pockets, preferably anchored at the last wave point.
6. **Closed bars only** (10m/30m/1h). The forming bar never decides anything.
7. **Price action (#520):** `priceAction` (swing sequence, wick rejection, close location, zone position, distances) and `engine18Levels` (Engine 18 level states) from wave-read-inputs, plus the chart below.

## Draw the chart every run, then look at it (#520)
The analyst cannot see the owner's chart images, so it draws its own from the same inputs. **Every run, before writing the read:**
1. Save the wave-read-inputs response to a file, e.g. `/tmp/wri.json`.
2. Run `MPLCONFIGDIR=$(mktemp -d) python3 -I services/core/scripts/engine22DrawWaveReadChart.py /tmp/wri.json /tmp/wave-read.png` (needs matplotlib; `-I` = isolated mode; `MPLCONFIGDIR` = a fresh empty matplotlib config/cache folder; run it from the repo, not from a data folder).
3. Open `/tmp/wave-read.png` with the **Read tool** and look at it: 10m and 1h candles, the Engine 26 zone band and midline, Fib levels (green = TOUCHED), owner anchors with labels, B high / hard floor / invalidation lines, Engine 18 levels (dotted purple) and the swing labels (HH / LH / HL / LL).
4. Write the read only after looking. Say in one line what the picture shows (e.g. "higher lows into the midline, 1h lower wicks bought"). If the script fails, say "chart unavailable" and lower confidence; never invent what the chart would show.

## The read: 6 steps, in this order
1. **Where are we in the count?** Name the leading count and the live alternative, each with its hard invalidation price. Wick extremes; Arizona time. Then **weigh the price action against the owner's count** (`priceAction.swings`, wick ratios, zone position, Engine 18 flips). When the evidence leans away from the owner's count, say so plainly ("price action leans away from the owner count: …"), but **never change the count**: the owner decides (see the 12/02 lesson below).
2. **Measure the current leg** against its wave. Example: B as % of A (expanded flat normal 123.6–138.2%, stretched to 161.8%, beyond that the flat is unlikely).
3. **Read liquidity at the active level.** Was it swept? How many times? Was it reclaimed (rejected back) or accepted beyond? Was the sweep **absorbed** (heavy volume, sellers ≈ half, price didn't fall), or did it get **no defense**?
   - Rejected and not absorbed → the level holds. Favors the reversal count.
   - **Absorbed, with repeated tests** (3rd push) → the level is weakening. A break becomes more likely. Downgrade the reversal count.
4. **Find confluence.** Where do Fib levels, Engine 18 proven lines and volume nodes line up? Those are the next decision prices.
5. **State the decision table:** for each count, the exact closed-bar condition that confirms it and its targets (0.25 rounded). Plus the "chop" case where nothing is decided.
6. **Say what changed since the last read.** If nothing changed, say "no change" in one line.

Every read after a low checks **P14**: is this the A-B-C or wave 1? Name A, B and C (CANDIDATE), the line where the pattern dies and the P14 (e) confirm; never call the first bounce wave 1 or wave 3. If unclear, say "P14 unclear – owner".

Every read also reports the **completion levels for every live degree** (must hold / best zone 0.5–0.618 / deepest 0.786 / break, each with its status; rulebook P5), from the card when published; if not published, say so.

## Output format (short; plain language)
```
WAVE READ <date> <time AZ>: price <x>
Leading: <count> (invalid <price>) | Alternative: <count> (confirms <condition>)
Liquidity: <level> <swept N× / reclaimed / absorbed / accepted beyond> — <meaning>
Decision table:
  If <closed-bar condition> → <count> → targets <a> / <b> / <c>
  If <condition> → <count> → targets …
  If chop between <x> and <y> → undecided
Changed since last read: <one line>
Research only — no trade permission.
```

## Worked example (owner-confirmed "dead on", 2026-11-30 ~13:46 AZ)
- **Count:** Submicro/Micro W2 expanded flat. A 7223.50; B 7374.50; B extended to 7379.50 (133% of A, still normal).
- **Liquidity:** Engine 18 showed B swept 2× (10:55, 11:18–11:23), high 7379.50, vol 1.43× normal, sellers 51%, Δ −626, **absorbed**. Below price: BUY 7348 (swept & held 14×) and BUY 7318 held.
- **Read:** "Sellers hit B hard but buyers soaked it up, and price didn't drop. A third push into an absorbed level often breaks. The flat (C down) is still alive but weaker."
- **Decision table:**
  - 10m close above 7379.50 and the pullback holds → W2 ended at A → W3 up: 7558.75 / 7650.00 (flat dead above ~7413).
  - Rejection at 7375–7380 plus a break of 7348 and 7318 → C down: 7262.50 / 7230.75 / 7190.25.
  - Chop 7348–7380 → undecided.
- **Then (30m chart):** price made a 3rd test (Engine 18: swept 3×, swept & held) exactly as the read said.

## Worked example 2: price action vs the count (2026-12-02 lesson)
- **Count (owner):** Submicro W4 expanded flat, C down. A 7428.25 → 7380.50; **B 7438.25**.
- **What price did after B:** higher lows 7393.00 → 7396.00 → 7403.00; lower highs capped at the Engine 26 zone midline 7432.75; 1h lower wicks were bought; Engine 18 flipped 7428.25 from SELL to BUY.
- **The trap:** all of that seemed to lean toward "W4 done, W5 up". It was not. The drop to 7393.00 (07:40 AZ) was C's inner a and the bounce to 7437.25 (10:50 AZ, below B) was C's inner b. Engine 22 leaned "W4 done" and was wrong.
- **Why:** the rule **every corrective leg subdivides** (owner rule 2026-12-02, Engine 22 rulebook P2) overrides that lean. While price is under the B high, C is still in progress; a sharp drop out of B and a strong bounce back toward B is C's inner b.
- **Rule for every read:** always weigh price action against the owner's count, and **say when the evidence leans away from it, without changing the count**. Example line: "Price action leans away from C down (higher lows 7393 → 7396 → 7403, Engine 18 7428.25 flipped to BUY), but the bounce stays under B 7438.25, so by the subdivide rule this is C's inner b. Owner count unchanged; inner c 7392.00 / 7379.75 / 7364.00."

## Fib method for a developing W3 (owner 2026-12-01, A12)
While a W3 develops, read **both** maps. This is the established Engine 22 method (`services/core/logic/engine22/microV2/buildMicroW2W3TransitionFibs.js`), and the same ratios apply to every degree:
1. **W2 retracement (locked).** W1 high − W1 length × 0.236 / 0.382 / 0.5 / 0.618 / 0.786. These are support levels.
   - Every level at or above the owner W2 low is TOUCHED by W2 itself (`touchEvidenceType: OWNER_W2_LOW_ANCHOR`, phase `W2`), visible from the W2 low's publish time. The live 120-bar window never holds the W2 bars.
   - Otherwise a level is TOUCHED when a closed 10m bar's LOW reaches it, or the live quote does (`ES_CURRENT_PRICE`, labeled `LIVE_PRICE`), counting from the W1 high on.
   - A hit after the W2-low bar is a W3 pullback (`touchPhase: W3_PULLBACK`), not a W2 touch.
   - A level below the W2 low reached after the W2 low is `BELOW_W2_LOW`: a count break, not green.
2. **W3 extension (provisional).** W2 low + W1 length × 0.382 / 0.5 / 0.618 / 1.000 / 1.272 / 1.618 / 2.000. These are resistance levels. A level is TOUCHED when a closed 10m bar's HIGH reaches it (`CLOSED_BAR`), or the live quote does (`ES_CURRENT_PRICE`, labeled `LIVE_PRICE`), counting from the W2 low on.

Round every level with `Math.round(v / 0.25) * 0.25`. The **near levels 0.382 / 0.5 / 0.618 are the intraday levels the owner trades**.

In wave-read-inputs, `fibLevels.<degree>.retracementLevels` is map 1 and `fibLevels.<degree>.levels` is map 2.

Worked example (12/01 counts):
- **Micro** (W1 6899 → 7314.25 = 415.25, W2 6982.75):
  - Retracement: 7216.25 / 7155.50 / 7106.75 / 7057.75 / 6987.75
  - Extension: 7141.50 / 7190.50 / 7239.25 / 7398.00 / 7511.00 / 7654.50 / 7813.25
- **Submicro** (W1 7005.25 → 7340.50 = 335.25, W2 7223.50):
  - Retracement: 7261.50 / 7212.50 / 7173.00 / 7133.25 / 7077.00
  - Extension: 7351.50 / 7391.25 / 7430.75 / 7558.75 / 7650.00 / 7766.00 / 7894.00

In the read, name the nearest level above and below price, and say which near level (0.382 / 0.5 / 0.618) price is testing.

## W4 after an owner W3 high (owner 2026-12-01, A14)
When the owner marks a W3 high (anchor card role `<degree>.w3.high`, from its `publishFromUtc`), the card switches to **W4 DOWN developing** (`stage: W4_DOWN_DEVELOPING`), headline e.g. "SUBMICRO W4 DOWN — W3 COMPLETE AT 7428.25 (OWNER 12/01)".
- **W4 retracement** of W2 low → W3 high, same Fib engine and rounding: 0.236 / 0.382 (primary), 0.5 (secondary), 0.618 (reference). Submicro: **7380.00 / 7350.00 / 7326.00 / 7301.75**. TOUCHED only when a **closed** 10m bar's LOW reaches it, counting from the W3-high time (no live quote).
- **Overlap line = W1 high** (Submicro 7340.50), the hard floor: "W1 high: W4 must not close below". Every level at or below it is tagged "BELOW W1 HIGH: COUNT BREAK ZONE" (Submicro 7326.00, 7301.75).
- Early warning (Submicro 7359.25) is inside the normal W4 zone.
- If W3 < W1, W5 must be shorter than W3 (Submicro: shorter than 204.75).
- W5 targets come after the owner confirms the W4 low ("W5 projection after W4 low confirmed").
- The W3 map (extension + locked W2 retracement) stays on the card as collapsed history (`w3History`) with its touches.
- Kill rules (KILL RULE ARMED, from 2026-12-02T00:00Z): 10m close below 7340.50 → alternate COUNT_INVALID "W4 overlapped W1: 5-wave count invalid, possible diagonal"; 10m close above 7428.25 → alternate W3_EXTENDING "W3 not complete: extending" (next 7430.75 / 7558.75). They replace the old 7223.50 rule.

## W4 dual scenario from an owner W4 first low (owner 2026-12-02, A15)
When the owner confirms a first W4 low as a price but leaves the wave label open (anchor card role `<degree>.w4.first.low`, `labelStatus: DUAL_SCENARIO_OWNER_TO_DECIDE`, from its `publishFromUtc`; Submicro 7380.50 at 12/02 00:10 AZ, from 11:55Z), the W4 card keeps the A14 view (stage, headline, W4 retracement, overlap floor, kill rules) and adds `scenarios` with both maps. Labels: SCENARIO / owner-confirmed point; never trade permission; not probabilities. The engine never picks a scenario.
- **Scenario 1, W4 ABC building** (low = W4 wave A; A = W3 high − low = 47.75). B-up = low + A × 0.382 / 0.5 / 0.618 / 0.786 / 0.9 = **7398.75 / 7404.50 / 7410.00 / 7418.00 / 7423.50**; 1.0 = W3 high 7428.25 (B cannot exceed it; W3_EXTENDING kill rule unchanged). B high = highest confirmed wick swing high (2 closed 10m bars each side) after the low bar and below the W3 high; locked at the first 10m close below the low. C targets only after it: B high − A × 0.618 / 1.0 / 1.272 / 1.618; levels at or below the W1 high 7340.50 are COUNT BREAK ZONE.
- **Scenario 2, W4 done, W5 up** (low = W4 low). W5 = low + W3 204.75 × 0.382 / 0.5 / 0.618 = **7458.75 / 7483.00 / 7507.00** and + W1 335.25 × 0.382 / 0.5 = **7508.50 / 7548.25**. Cap: W5 shorter than W3 (below 7585.25; levels at or above dropped). Minimum: above 7428.25 (truncation). W5 wave 2 must hold above 7380.50.
- **Touches:** closed 10m bars only that start after the owner low's bar (no live quote). B-up and W5 on highs, C on lows from bars after the B-high bar.
- **Decider** (closed 10m closes, visible from the bar close, persisted in the touch store): close below the low → `SCENARIO_1_C_LEG` (scenario 2 broken); close above the W3 high → `SCENARIO_1_BROKEN_OWNER_TO_DECIDE` (W5 minimum met); both → `BOTH_BROKEN_OWNER_TO_RECOUNT`. An ABC down that holds above the low and turns up is scenario 2, but only the owner decides it.
- Rounding `Math.round(v/0.25)*0.25`. Published in wave-read-inputs as `fibLevels.<degree>.scenarios`.

**W4 wave B and the owner's choice (A16).** When the owner marks a W4 wave B high (card role `<degree>.w4.b.high`, with `correctionType`), the chosen scenario replaces the dual view. B rule (generic): ZIGZAG B below the A start; FLAT B up to 1.618 × A above the A low; EXPANDED_FLAT B above the A start and up to 1.618 × A. C-down Fibs from B (flat: 1.0 / 1.272 / 1.618 / 2.0 × A), TOUCHED on closed 10m lows after the B bar. Submicro 12/02: A 7428.25 → 7380.50, B 7438.25 (121%), C 7390.50 / 7377.50 / 7361.00 / 7342.75; flat invalid on a 10m close above 7457.75; overlap floor 7340.50. Next: W5 projection after the owner confirms the C low.

**Automatic W3-end proposal (A14).** While a Micro/Submicro card is still W3 UP (no owner W3 high), each snapshot runs the W3-end test on closed bars: (a) a close at or below high − 10% of W1 within 3 closed bars of the high (5m when available), or (b) a 10m close below the latest confirmed swing low after the high, followed by a confirmed lower swing high. When it passes, the card shows "W3 END PROPOSED <price> — W4 DOWN (needs owner confirm)" as a PROPOSED alternate (A11 path, Pushover behind the same flag, owner confirm/reject Action). It is never auto-confirmed. Micro W3 is not proposed while a Submicro sequence subdivides it (nesting). Armed from 2026-12-02T00:00Z.

## Inner legs (owner rule 2026-12-02, A18)
Every W2/W4 leg (A, B, C) has an inner a-b-c (WAVE_RULES.md P2). The card and wave-read-inputs carry `legs.{A,B,C}` and `correctionEnd`.
- **Read the active leg's inner a / inner b / inner c targets** and name the clusters. Submicro 12/02: C inner a 7393.00 (07:40 AZ), inner b 7437.25 (10:50 AZ, below B 7438.25); inner c 7392.00 / 7379.75 / 7364.00 cluster with C 7390.50 (1.50) / 7377.50 (2.25) / 7361.00 (3.00).
- **Method (engine):** zigzag on closed 10m wicks from the leg start; a swing counts when price reverses from it by max(0.382 × that swing, minSwing), minSwing = 0.236 × A length (0.236 × 0.236 × the parent impulse before A is known). Inner b = most counter-extreme swing until a swing passes inner a (= inner c). Leg COMPLETE_PENDING_OWNER when inner c passes inner a and is itself confirmed. A bar that makes a new extreme never confirms a reversal in the same bar. When the snapshot's bars no longer reach the leg start, the leg resumes from its stored checkpoints (`coverage: STORE_RESUMED`); with no store it is not read (coverage INCOMPLETE, fail closed).
- **Never say "W2/W4 done" or "C started" early.** `correctionEnd.status` is BLOCKED until A and B are complete, C's inner pattern is complete, C's inner b stayed inside the B extreme, and C ≥ 1.0 × A. A turn-up alone (close above a swing high + higher low) is not enough.
- **Proposal only:** `PROPOSED_NEEDS_OWNER_CONFIRM` is shown on the card; the owner confirms by marking the C low. Never auto-confirmed.

## Rules
- List every valid count; never pick silently. Never label from screenshots alone if feed data exists.
- Scores are not probabilities until calibrated (`NOT CALIBRATED`).
- Every read is logged (Master Sheet + ledger) so the Scorer can grade it later. Never edit a past read.
- Owner labels win. The analyst proposes; the owner decides.

## Usage: the inputs endpoint (A10, issue #469)
`GET /api/engine22/wave-read-inputs?symbol=ES&cursor=<token>` (first read: `&since=<ISO with Z>`). Read-only JSON, ES only, served from the latest cached strategy snapshot. It makes no provider calls, stays under 100 KB and never throws. Research only (`noExecution: true`, `noPermissionCreated: true`).
- **Sections:** `ownerAnchors` (owner-anchors.json; each anchor has `flags`: basisVerified, timeKnown, timeApprox, timeConflict, priceToConfirm; plus a `digest`; only the anchors in use are listed, `anchorsLeftOut` counts the retired and older ones). `scannerShadow` (all valid counts with invalidation and targets, pivots, `priceInvalidated`). `fibLevels.micro/submicro/intermediate` (TOUCHED/WATCH from A8). `engine18` (status `UNAVAILABLE` until Engine 18 is on main). `engine26Zone` (owner 2026-12-01): the live Engine 26 location zone (`low` / `high` / `midline`, `contract`, `active`, `candidateStatus`). `confluence` lists every Fib level (both maps) within **3 points** of the midline, and those levels carry `confluence: HIGH_CONFLUENCE` in `fibLevels`. Name a HIGH CONFLUENCE level in the read. It is a flag only, not a trade signal. `bars.tenMinute` / `bars.thirtyMinute` (closed bars only, high/low/close; 30m bars are built from the closed 10m bars). `contract`: the bar basis is `FRONT_CONTRACT_UNVERIFIED`; `zoneContractCrossRef` is Engine 26's zone contract; `rollWindow.inRollWindow` is true Dec 11–18 2026. Roll (#525): `barContract.code` (contract of the bars), `anchorContract.code` (owner levels), `contractGuard.status` (`OK` or `CONTRACT_MISMATCH`: touches and kill rules paused, say so in the read and never compare levels with bars of the other contract), `roll` (coefficient only once the owner approved it). Also `asOf` and `snapshotAgeSec`.
- **`amdCycle` (Strategies S1, research only, NOT CALIBRATED):** AMD cycle states (accumulation range, sweep, FVG, targets) from the snapshot's closed 10m bars. See `docs/strategies/AMD_CYCLE.md`. It is not part of the 6-step read until the owner approves (phase 4, through the Engine 22 manager). Events: AMD_ACCUMULATION, AMD_SWEEP, AMD_SWEEP_EXTENDED, AMD_FVG, AMD_RETEST, AMD_TARGET_HIT, AMD_INVALIDATED, each at the close of the bar that caused it.
- **Eyes for the analyst (#520).** All from closed bars at the snapshot time (point in time); event ids and the cursor are unchanged.
  - `bars.oneHour`: closed 1h bars built from the closed 10m bars (`o` = the hour's first 10m open when present; `incomplete` when fewer than six 10m bars; the forming hour is never shown).
  - `priceAction.swings.tenMinute` / `.oneHour`: confirmed wick swings (2 closed 10m bars each side; 1 closed 1h bar each side, full hours only), labelled HH / LH / EH and HL / LL / EL against the previous swing of the same type; `sequence` is the trailing run in words (e.g. "lower highs 7437.25 → 7432.75; higher lows 7393.00 → 7396.00 → 7403.00").
  - `priceAction.bars`: per 10m and 1h bar, `upperWickRatio` / `lowerWickRatio` (wick / range) and `closeLocation` ((close − low) / range, 0 = low, 1 = high). Null when the bar has no open.
  - `priceAction.engine26Zone`: `position` 0 (bottom) to 1 (top) inside the zone, otherwise `relation` ABOVE / BELOW with `outsideBy`; distance to the midline.
  - `priceAction.fib`: nearest live Engine 22 Fib level above / below the last closed 10m close (`distance` = level − price). `priceAction.keyLines`: W3 high, W4 A low, B high, hard floor, early warning and invalidation prices with distances.
  - `engine18Levels`: Engine 18 level states, read-only from the Engine 18 level record on the server disk (latest record at or before the snapshot time, at most 10 min old): `level`, `side`, `state`, `flipped` (+ `flippedFrom`), `sweptCount`, `pokeCount`, `defendedCount` (null: level record v1 does not carry defense touches), `vote`, and a `text` line such as "BUY 7428.25 · flipped (was SELL) · swept 1×". UNAVAILABLE with a reason when there is no fresh record. Engine 22 never writes Engine 18 data.
  - When the response must shrink, these shrink first (AMD detail still goes first when the response would be trimmed without them), then become `{status: "TRIMMED"}` stubs, then are removed before any other section is trimmed (`trimmed` lists `eyesStub` / `eyesRemoved`). Engine 18 levels keep the 10 nearest price.
- **Events:** each has a stable `id`, a `type`, and a `time` = when it became **observable**:
  - NEW_CONFIRMED_PIVOT: the close of the confirming bar.
  - FIB_LEVEL_TOUCHED: the bar close, labeled `source: CLOSED_BAR`. For an intrabar snapshot price it is the snapshot time, labeled `LIVE_PRICE`.
  - SCANNER_COUNT_INVALIDATED: the close of the scanner's 5m bar that traded through the price.
  - ENGINE18_SWEEP, ENGINE18_RECLAIM, ENGINE18_ACCEPT_BEYOND on a wave anchor.
  - OWNER_ANCHOR_CHANGED: `timeIsFirstSeen: true`.
- **Cursor loop:** always pass back `cursor.nextCursor` as `cursor`. Each event is then delivered exactly once, including events that show up late (for example through feed lag).
  - The first read, with no cursor, uses `since`. It must be strict ISO with Z or an offset, and impossible dates such as 2026-02-31 are rejected; if it is missing or invalid, it defaults to asOf − 30 min (see `cursor.notes`).
  - On the first read, owner anchors and other untimed items are taken as the baseline.
  - If `cursor.moreAvailable` is true, call again right away with the new cursor.
  - The token remembers delivered ids even when a section is missing from a snapshot (for example scanner UNAVAILABLE), for up to 48 h. They are not re-delivered when the section comes back.
  - The token is capped at 4,096 characters. On overflow the oldest ids are dropped, and `cursor.floor` rises to cover them: an unseen event at or before the floor is never delivered again.
  - If even the trimmed response is too big, events come in smaller pages (`cursor.pageLimit`, `moreAvailable`).
- **Overnight rule:** if `events` is empty (`cursor.changed: false`), write "no change" or skip the AI read. Check `snapshotAgeSec` and `stale` first: a stale snapshot means the read waits.
- **If `status` is `UNAVAILABLE`:** read `reason`. `cursor.nextCursor` / `nextSince` echo what you sent, so retry later with the same values.
