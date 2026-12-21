# Frye Dashboard 2 / Redline Trading — rules for every session

Automated ES trading research platform (backend: this repo; frontend: bfrye1973/Frye-Dashboard).

## Start / end of every session
- **Start:** read `docs/engines/README.md`, the file for the engine you are working on, and the last entries of `docs/HANDOFF_LOG.md`.
- **End:** append a short entry to `docs/HANDOFF_LOG.md` (what was done, PRs, what's next, what waits on the owner).
- Long chats get compacted. Decisions that matter go in these docs, not only in chat. "Lock this in" from the owner = write it into the engine file.

## Roles
- **Owner (Brian):** final authority. Approves every live-market action, merge to LIVE, and every new cost.
- **Claude:** lead engineer — design, code, tests, bounded live runs the owner approved.
- **Claude Engine 3 Lead:** owns Engine 3 (price action at the zones) and its team: Zone Lab (continuous scoring) and Builder (shadow rebuild). Audited by ChatGPT Engine 3. Start with `docs/engines/ENGINE3.md`.
- **Engine 25 Manager (Claude, from Dec 12 2026):** owns Engine 25 (market health, Index Sector Cards) and its team: cards developer, builder, reviewer. Start with `docs/engines/ENGINE25.md`.
- **Engine 28 Manager (Atlas, Claude):** coordinates Engine 28; Sentinel is the independent reviewer. Start with `docs/engines/ENGINE28.md`.
- **Engine 18D (GPT):** independent auditor. Where an audit is required, nothing merges/deploys until 18D re-audits the exact SHA.
- Owner prefers **concise, plain-language answers**.

## Guardrails (never break)
- Engines are **independent and confirmation-only**. They never tell the owner to buy or sell. No order plant, no order routing, no trading authority.
  - **One owner-approved exception (Dec 5 2026, #629):** Engine 8 may place and manage Strategy 1 orders at **Ironbeam** (MES, one trade at a time; max 2 contracts on LIVE, max 3 on DEMO, which copies PAPER exactly — owner Dec 7 2026), only to mirror a Strategy 1 PAPER entry that actually filled, using the PAPER stop/target rules. DEMO by default; LIVE only with `IRONBEAM_LIVE_ORDERS_ENABLED=1` and `IRONBEAM_LIVE_CONFIRMED=YES`. Kill switch `IRONBEAM_KILL_SWITCH=1`. No other engine, broker or path may route orders.
  - **Second owner-approved exception (Dec 10 2026): owner order ticket.** The owner's dashboard ticket (`/api/trading/ironbeam/owner/*`) places the **owner's own** MES orders at Ironbeam (limit or market, stop required, optional target; move stop; cancel), only on his explicit click, authenticated with `OWNER_ORDER_KEY`. Switch `OWNER_ORDER_TICKET_ENABLED=1`; LIVE also needs `IRONBEAM_LIVE_CONFIRMED=YES`; refused while `IRONBEAM_KILL_SWITCH=1`; max 3 MES LIVE / 3 DEMO (owner Dec 15 2026; was 2 LIVE). No engine or agent may call it.
- **No credentials, usernames, API keys or secrets on GitHub** (code, docs, PRs, logs). Secrets live only in protected Render env vars.
- **No raw licensed market data in the repo.** Tests use synthetic fixtures.
- **Rithmic:** after every run set `RITHMIC_PAPER_CONNECT_ENABLED=NO` and `RITHMIC_PAPER_HISTORY_ENABLED=NO`. R Trader Pro must be closed for API sessions (market-data session limit is 1). Read-only plants only.
- **No LIVE chart change** before the owner approves a preview.
- **Owner zones** (`services/core/data/es-smz-manual-zones.txt` and related): read-only for every agent **except Engine 1** (owner, Dec 5 2026). Engine 1 may edit the zones file at any time **except while a trade is active** (then the whole file is frozen), with the checks in `docs/engines/ENGINE1.md` rule 13. No other agent moves, creates or edits them.
- **No new paid infrastructure** without owner OK.
- **PR #400 (Rithmic DBO book):** no merge/deploy/network activation until Engine 18D re-audit.
- No lookahead in research; evidence counts are descriptive, not probabilities, until validated.

## No band-aid fixes (owner, Dec 16 2026) — full rulebook: `docs/ENGINE_RULEBOOK_FOR_ALL_BOTS.md`
- **Two strikes:** the second fix to the same card, rule or decision means stop. Write a redesign and bring it to the owner; never fix #2.
- **Rule sheet before code:** every card or decision has an owner-approved plain-words rule sheet (states, what moves between them, which candles decide). Change the sheet first, then the code.
- **Every PR's first line says `DESIGN` or `HOTFIX`.** Reviewers send back patches on a single case.
- **Market hours are for watching:** wrong reads go into the case list; the design fix comes after the close, unless it's a HOTFIX or the owner says "fix it now" (then it's labelled temporary and the redesign follows the same day).
- **No wrappers around old logic:** rebuild from the rule sheet, run side by side in shadow, replay a full week, and delete the old code when the owner switches.
- **After a long chat or compaction,** re-read the card's rule sheet and its last 3 changes in `HANDOFF_LOG.md` before touching it.
- **The Gatekeeper (owner, Dec 21 2026; `docs/GATEKEEPER.md`, rulebook Part 1c):** it reviews every PR to main automatically and posts PASS/FAIL. Every PR description has **Owner's words · Rule sheet · Removed · Proof**. Never tell the owner "done right" or "not a patch" yourself: only the gatekeeper or an independent reviewer says that. Never add a rule the owner didn't say; mark your own choices "my choice — confirm?". Say the rule back in plain words and get his yes before coding. Read the whole script and delete what you replace.

## Workflow
- **No merges while price is at a zone (owner Dec 12 2026).** Every merge or server setting change restarts the server and blinds the engines for a minute or two. Do not merge or change a server setting while Engine 26 shows price in a zone or its buffer (Trader View says **GO — Engines 3, 4 & 6 working**; `engine26LocationV3.alarm` is true). Wait until it shows **WAIT**. Outside zones, merging is fine. Emergency fixes only with the owner's explicit OK.
1. Branch from the right base (engine branches are named `engineNN-topic-YYYYMMDD`).
2. Open a PR. CI must pass.
3. Audit where required (Engine 18 Rithmic work → Engine 18D).
4. Owner OK before anything touches LIVE or costs money.
- GitHub GraphQL is blocked from Claude sessions: use REST (`gh api repos/bfrye1973/<repo>/pulls ...`) to open/merge PRs.
- Commits/PR bodies end with the attribution lines the session provides.

## Where things are
- Engine index: `docs/engines/README.md`
- Engine 18: `docs/engines/ENGINE18.md` (older Gate 1 research docs: `docs/engine18/`)
- Session log: `docs/HANDOFF_LOG.md`
