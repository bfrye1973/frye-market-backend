# Engine 11 — ES candles (history + live contract)

**Lead:** Claude (Engine 11 lead). **Independent review:** ChatGPT Engine 11 Manager. **Owner:** Brian (final authority).
**Coordination:** GitHub Issue #600. **Status:** production history DOWN since 2026-12-02 (expired GitHub artifact); rebuild in progress.

Engine 11 is research and data only. It never gives trade permission, and it never edits owner nodes or zones.

## 🔒 LOCKED — owner decisions

### Dec 4 2026: ESZ2026 → ESH2027 roll
- **One switch instant for everything:** **Sun Dec 13 2026, 17:00 CT = 16:00 Phoenix = 2026-12-13T23:00:00Z.** That's the Globex reopen, with the market closed all weekend.
  - It's the same calendar rule the history uses for every roll since 2020: the Sunday 17:00 CT before the Monday that comes 4 days before the third Friday.
  - Rejected: switching early (Dec 6), on Saturday (Dec 12), or on the CME Thursday roll (Dec 10), because each would make history and live disagree.
- **Schedule:**
  - **By Dec 6:** owner decisions D1–D5 (`claude/ENGINE11_DEC2026_ROLLOVER_PROPOSAL.md`).
  - **Dec 7–9:** roll code. A roll-table entry; `futuresOhlcProvider.js` honors `ES_CONTRACT_OVERRIDE`; an expired override fails closed; the history chain includes ESH7.
  - **Fri Dec 11, after 15:00 AZ:** compute the ESZ6→ESH7 close coefficient (last shared session before the Dec 14 label). The owner approves it.
  - **Sat Dec 12:** deploy, with owner OK.
  - **Sun Dec 13, 16:00 AZ:** `ES_CONTRACT_OVERRIDE` ESZ6 → ESH7 (core and streamer). Then the verification checklist. **Engine 6 PAPER holds until it passes.**
  - **Dec 18:** ESZ6 expires. Nothing should reference it.
- **Next rolls, same rule:**
  - **Sun Mar 14 2027, 17:00 CDT = 15:00 Phoenix = 2027-03-14T22:00:00Z.** DST starts that day, so this is 15:00 AZ, not 16:00.
  - **Sun Jun 13 2027, 17:00 CDT = 15:00 Phoenix = 2027-06-13T22:00:00Z.**

### Dec 4 2026: acceptance rule
- Every difference between a rebuild and the reference must be found and explained (zero tolerance for unexplained differences).
- Small differences explained as provider-side revisions are accepted. Owner: "it can't be perfect … there can be a little deviance."

### Dec 4 2026, 22:52 AZ: ZIP differences approved
- Owner approved all 21 differences between the recovered ZIP and the v2 rebuild (listed item by item on #600):
  - 17 small: 0–4 pts, volume-only, 2 newly served daily bars, and 3 four-hour bars no longer served.
  - 4 large, each replacing a candle that was incomplete in the ZIP: 1d Oct 12, 1w Oct 11, 1mo Oct 2026, 1w Mar 22.
- v2 (`research-dataset:8fdd3630…`) is a new versioned dataset, approved to replace the lost one as the displayed research history. The ZIP stays unchanged as the reference.

## Current state (Dec 4 2026)
- **Recovered reference:** owner's `engine2c-windows-real-history-test.zip`.
  - SHA-256 `4f306d7c…c47b19d`; 480/480 page hashes OK.
  - continuousRaw and continuousAdjustedClose: 226,950 rows each (2024-10-13 → 2026-10-13).
- **Massive download (owner-approved, private only):** Phase A ESZ4–ESH7 (314 requests) and Phase B ESH0–ESU4 (669 requests). 0 failures.
- **Rebuild with the original builders** (`45a351f` series.js; acquisition-branch pre-2024 scripts):
  - **vs ZIP:** 226,931 of 226,950 identical in both views. The 19 differences, plus 2 extra rows, are provider revisions:
    - capture-edge bars from Oct 11–13 2026
    - the Mar 27 2026 daily bar now present, and its weekly bar
    - 3 ESU6/ESZ6 4h bars no longer served
  - **Roll offsets:** identical to the ZIP (ESZ24 470.50 … ESZ26 0).
  - **19-transition roll audit:** 0 flags.
  - **Pre-seam 2020-03 → 2024-10-12:** 524,395 rows, exactly the original pre-seam total (757,479 − 233,084).
  - **Modern section to the Oct 31 asOf:** 233,082 rows (original 233,084: 4h −3, 1d +1, same provider revisions).
  - **Seam:** ESZ2024 on both sides, no overlap.
- **Backups:** owner PC `C:\Users\brian\Engine 11\backup-2026-12-04` (receipts, rebuilt rows, scripts; checksums verified). Licensed data: never on GitHub.

## History v2 (Dec 4 evening) — fix for the outage, awaiting review
- **PRs:** backend #603 (history v2) and frontend Frye-Dashboard #284 (pins). Runbook: `docs/engine11/HISTORY_V2_RUNBOOK.md`.
- **Storage:** the 2020+ history is rebuilt from Massive on Backend-1 and kept on the persistent disk `/var/data/replay/engine11`. A boot reuses it in about 2 s. No GitHub artifact is involved.
- **Builder equivalence:** the new streaming builder (about 340 MB peak) gives 757,477 / 757,477 rows identical to the original builders.
- **Pinned dataset:** `research-dataset:8fdd3630…`, asOf 2026-12-05T00:00Z, 768,364 rows / 772 pages. A second independent rebuild reproduced it byte for byte.
- **Install, owner OK:**
  1. Merge #603 and #284.
  2. Set `ENGINE11_HISTORY_REBUILD=yes` during the weekend close (Sun Dec 6, before 16:00 AZ).
  3. Wait for `ENGINE11_V2_HISTORY_READY`.
  4. Set it back to `no`.
- **Owner node check (read-only):** private project doc `ENGINE11_NODE_CHECK_2026-12-04.md`, summary on #600. 12 of 15 approved owner nodes are exact on raw candles. The old Nov 8 tabs are on a back-adjusted (ESU2026) basis.
- **Roll code:** the backend provider already honors the override and fails closed on an expired one (merged Dec 3). The chart's ESH7 acceptance waits for D1–D5.

## Next
1. Review of #603 / #284 (ChatGPT Engine 11 Manager), then owner merge and the Sunday install.
2. Chart roll acceptance (ESH7 after Dec 13 23:00Z) and roll marker, after D1–D5 and a preview the owner approves.
3. History v3 after the roll: new asOf including ESH2027, a new dataset version, owner approval.
4. Adjusted research view on the persistent disk, if wanted (D2).
