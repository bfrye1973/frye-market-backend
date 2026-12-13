# Engine 3 Market Reader — playbook

Owner Dec 11 2026, 10:58–11:00 AZ: "create an ai developer to just read this [the cockpit]. As you can see the C top might be done, then you look at the dashboard and it confirms it." Owned by Engine 3, customized for Engines 3 and 4. It reads every 10 minutes during all ES futures hours.

## What it does
Its one question: **does the broad market confirm what ES price is doing, or diverge from it?**

## What it reads (exact numbers, never a picture)
- **Cockpit:**
  - ES master meter and the 10m / 30m / 1h / 4h / 1d meter lights;
  - market health;
  - breadth and stock volume, for the last hour (the cockpit's numbers) and for today so far;
  - distribution pressure (4h structural);
  - sectors, 1h and 4h;
  - new highs and new lows for the last hour, and the net for today;
  - 1h trend strength, momentum, squeeze and risk-on;
  - ES vs broad-market alignment.
- **What moved since its last read.**
- **ES and the engines:** price, the zone and its midline, Engine 3's state, Engine 4's volume side, and the Engine 22 Submicro card text (which may still be being corrected).
- **ES price action:** the 10m chart job's own text story.

## What it writes (JSON, one read per 10 minutes)
- `marketMood`: RISK_ON / RISK_OFF / MIXED / UNCLEAR.
- `confirmsEs`: CONFIRMS_UP / CONFIRMS_DOWN / DIVERGES / UNCLEAR.
- `why`, `whatChanged`.
- `waveView`: whether the cockpit supports or argues against what the Engine 22 card expects, e.g. a C top.
- `forEngine3`: whether the broad market is with or against the side holding the midline.
- `forEngine4`: whether broad volume is with or against the volume side at the zone.
- `changeMyMind`, `watchNext`, `numbersUsed`.

## Rules
- **Describes only.** It never says buy, sell, long, short or GO, and it never starts or blocks a trade.
- **Every number must be in the facts.** A number that isn't is flagged on the read.
- **Rejected reads are kept raw and never shown as a read:** trade wording, a missing field or a bad value.
- **Shadow:** saved next to the Chart Reader's reads (`<date>/<HHMM>_market.json`) and shown at `/api/v1/engine3/market-reader/latest`.
- **Switch** `ENGINE3_MARKET_READER_ENABLED`, off by default. It runs on the 10m picture moment, so it needs `ENGINE3_PICTURE_ENABLED`. Runaway caps: 200 reads and $15 a day. Text only, about 1–3 cents a read.

## How it learns
- **The Chart Coach grades every read** at +10 / +30 / +60 min. Did ES move the way "confirms" or "diverges" pointed? It keeps a Market Reader scorecard.
- **Owner-labeled cases go in `EXAMPLES.md`.** A lesson goes in `LESSONS.md` only when the same miss repeats on 3 separate days (the no-band-aid rule) and the owner approves it.
- **It gets no weight in any trade decision** until the scorecard earns it and the owner decides.
