# The Gatekeeper — rule sheet (owner Dec 21 2026)

Owner (12:55–13:00 AZ): bots keep doing band-aid fixes and saying "done right"; "There is no way I can ask every bot to do this. So give me a better way" → one automatic checker on every PR; "Perfect. I love it. Let's get this done." · "i will pay for if its easy on my".

## What it is
- One automatic reviewer for **every PR to `main`**, from every engine. It never writes code, merges or changes anything. It only reads and gives a verdict.
- It runs on every new version of a PR (the exact head commit) and posts one verdict comment, updated in place.
- It sets the commit status **`gatekeeper`** on the head commit. Once Brian turns on branch protection, the merge needs that status to be green.

## The verdict (5 plain lines, for Brian)
1. **Brian's rule, in his words:** the quote(s) the change rests on.
2. **Added by the bot:** anything in the change Brian didn't say (or "nothing").
3. **Removed:** the old code or rule this replaces (or why nothing needed removing).
4. **Patch or rebuild:** one sentence why.
5. **PASS or FAIL**, plus the one thing to fix if it's a FAIL.

## FAIL when
- **Patch:**
  - new logic stacked on top of an old rule that does the same job, without removing it;
  - a special case for one trade or one day;
  - a wrapper around old logic.
- **Trading logic changed, but the engine's rule file** (`docs/engines/ENGINExx.md` or the engine's own rule doc) **didn't change in the same PR.**
- **A rule Brian didn't say** is presented as his.
- **The PR's "Removed" claim doesn't match the diff.**
- **No proof:** no tests for a new rule; for trading logic, no replay or chart result either.
- **The first line isn't `DESIGN` or `HOTFIX`.**
- **Secrets or raw licensed market data** are in the change.

## Special cases
- **HOTFIX** (a crash, wrong data, a wrong order): can PASS if it's small and names the redesign that will follow.
- **Docs-only and data-only PRs:** light check (no secrets, no hidden logic).
- **PRs opened by automation** (a bot account): not reviewed; the status is green ("automation").
- **A PR that changes the gatekeeper itself** (`scripts/gatekeeper/`, `.github/workflows/gatekeeper.yml`, this file) always FAILs until Brian OVERRIDEs it, so no bot can weaken it. The gatekeeper always runs from `main`, never from the PR under review.
- **Brian's OVERRIDE:** a PR comment from **his own GitHub account (`bfrye1973`)**, starting with `OVERRIDE:` plus a reason, made after the latest commit → green for that commit. Nobody else can override.

## If it can't run
- If the key is missing, the wallet is empty, the AI is down, or the daily cap is reached, it does **not** pass anything. The status says "gatekeeper unavailable" and the PR waits. Brian's OVERRIDE still works.

## Modes
- **REPORT ONLY** (start, 2–3 days): it posts the verdict, but the status stays green, marked "report only". This is so Brian can see it's fair.
- **BLOCKING:** the repo variable `GATEKEEPER_MODE=blocking` + Brian ticks "require status check `gatekeeper`" on `main`. A FAIL or "unavailable" turns the status red.

## Cost
- Its own Claude API key, the GitHub secret `ANTHROPIC_GATEKEEPER_KEY` (made by Brian Dec 21).
- About a few cents to ~$1 per PR review.
- **Daily cap $10**, counted from its own comments. When the cap is reached it stops and the PR waits.
- The model is set by the repo variable `GATEKEEPER_MODEL` (default `claude-opus-5-5`).
