# Engine 3 PICTURES — what the Chart Reader sees (rebuild step 1, rulebook §0 / §0b)

Owner, Dec 10 2026:
- "Engine 3 needs to be able to read candles plus take a pic so it can understand what is going on in last hour."
- "It needs to understand the macro side of it too."

Describes only. Never calls LONG / SHORT, never says GO, never changes a decision. Switch `ENGINE3_PICTURE_ENABLED`
(default OFF).

## What is made at every completed 10m candle
1. **Every candle, 1m to daily** (`logic/engine3/picture/candles.js`).
   - Completed only. The forming candle is separate and labelled.
   - Named by start time. 4h and daily candles line up on the CME session (17:00 Chicago).
2. **Market context** (`context.js`, in exact numbers, Arizona time):
   - the last 30 / 60 / 120 min;
   - 5m swings and their structure (down staircase, ...), with bounce and drop sizes (shrinking or growing);
   - prices tried several times and turned back;
   - today's session (open, high, low, where price sits);
   - 1h / 4h candles;
   - every owner zone traded today and how: sliced through, held then broke, rejected back, or a wick test that held;
   - speed.
3. **Command-center numbers** (`market.js`), passed through exactly, never read off a picture:
   - market health, breadth, stock volume, distribution, sectors, net new highs/lows, and the ES master meter;
   - from Engine 25 + the market meter.
4. **Three pictures** (`chartModel.js` → `renderPng.js` / `renderSvg.js`, plain JavaScript, no new packages):
   - `closeup5m`: 5m candles, last 2 hours.
   - `dashboard10m`: 10m candles, about 1.5 days (Brian's dashboard view).
   - `macro1h`: 1h candles, last 5 days.
   - Each shows owner zones (TOP / MID / BOTTOM, buffers), Engine 18 levels labelled like the dashboard, POC, the volume profile, volume bars, EMAs in the dashboard colours (10 amber, 20 blue, 50 green, 200 purple), the code reader's events (TOP SWEPT, SELLERS TAKE MID, ...) and the current price.

## No lookahead
- A picture of time T uses only bars that had closed by T.
- The provider's 1h bar for a past hour holds the whole hour, so the forming hourly candle is built only from completed 1m bars.
- Test: `NO LOOKAHEAD` in `tests/engine3Picture.test.js` adds future bars and checks nothing changes.

## Where it lives
- **Job and routes:** `routes/engine3Picture.js`.
  - Built about 45 s after each 10m close, for that exact close time.
  - Saved to the server disk, never the repo: `/var/data/replay/engine3/pictures/YYYY-MM-DD/HHMM*.png|json`.
  - Kept 7 days (about 13 MB a day).
- **Endpoints under `/api/v1`:**
  - `engine3/picture/latest`: JSON with the stories and links.
  - `engine3/picture/latest/<view>.png|.svg`
  - `engine3/picture/saved?date=`
  - `engine3/picture/saved/<date>/<file>`
  - `engine3/picture/at?at=ISO[&view=&format=]`: any past moment in the last 3 days.
- **Research script, for any moment** (golden set, Chart Reader tests):
  `node scripts/research/engine3Picture/pictureAt.mjs --at <ISO> --zones 7082-7130,7186-7226 --out /tmp/pic`
- **Speed:** about 1 s per moment on 5,000 1m bars.

## Known gaps (step 2, no change now)
- Engine 22 levels and the Engine 18 zone status ("BIG · FAILING") are not drawn yet.
- Engine 25 numbers are the session-so-far values. The cockpit tiles use a 1h window (e.g. breadth 23% vs the tile's 39%). Match the tiles exactly.
- Engine 25 keeps no history, so pictures of past moments have no command-center numbers. The job saves them with every live picture from now on.
- All "GUESS" numbers in `pictureConfig.js` get checked against Brian's chart.

## Chart Reader (AI) — reads these pictures (rulebook §0b; playbook docs/engine3/CHART_READER.md from #742)
- The owner approved the cost on Dec 10 at 11:50 AZ ("I'm okay with $60 a month for the AI").
- Code: `logic/engine3/chartReader/` (instructions, read checks) and `routes/engine3ChartReader.js` (Claude call, daily caps, saving, routes). It runs after each picture build and never blocks it. SHADOW: it changes nothing in trading.
- **Every read is checked:**
  - The five answers must be present (JSON).
  - Trade-call wording → REJECTED.
  - The word "chop" is flagged.
  - Numbers not in the facts or on the pictures are flagged.
  - Its control is compared with the code reader's midline holder → CONFLICT flag.
- **Saved:** next to the pictures (`HHMM_read.json`). Endpoints `/api/v1/engine3/chart-reader/latest|saved`.
- **Caps:** 150 reads and $3.50 per day (env overrides). Model `claude-sonnet-5-5`. The API key lives only in the Render secret `ANTHROPIC_API_KEY`.
- **To turn on:**
  - Set `ANTHROPIC_API_KEY`, `ENGINE3_PICTURE_ENABLED=yes` and `ENGINE3_CHART_READER_ENABLED=yes`.
  - Also set a monthly spend limit in the Anthropic console.
