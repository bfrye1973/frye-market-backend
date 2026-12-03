# Engine 22 Master Sheet sync (A7, issue #450)

The Master Google Sheet (`1oLsBV4Hbzg-6jApd2k960XU_CTxmCQwAxFcot4yQKJc`) History tabs are filled from
`services/core/data/engine22/owner-anchors.json`. The script plans the rows; a Claude scheduled task
(Navigator) reads the Sheet and appends them through the Google Sheets connector. Append only: an
existing row is never edited, moved or deleted. No credential lives in the repo or in GitHub.

## What gets a row
| Source in owner-anchors.json | Tab | Column A | Column F starts | Dedupe token (end of F) |
|---|---|---|---|---|
| `anchors[]` | `<Degree> History` from `degree` | `<decisionDate> OWNER DECISION` (or RESEARCH / SUPERSEDED / SCANNER label) | `UNVERIFIED / <STATUS> ·` | `anchor <id>` (+ same point / near-point match for hand rows) |
| `policyDecisions[]` | each degree named in its `degrees`, or the degree words in its id; no degree (team/process decisions) -> `Start Here` | `<decisionDate> OWNER DECISION` | `UNVERIFIED / OWNER_APPROVED ·` | `decision <id>` |
| `transitionRules[]` (rule change) | each of its `degrees` | `<event date> OWNER RULE CHANGE` | `UNVERIFIED / <STATUS> · RULE <PHASE> ·` | `rule <id> <PHASE>` |

Rule phases: `ARMED` (CURRENT, watched; OWNER_APPROVED), `REPLACED` (CURRENT with `replacedFromUtc`;
SUPERSEDED), `CONFIRMED` (OWNER_APPROVED), `REJECTED` (REJECTED). Each new phase is one new row; an
old phase is never repeated. Decisions with no degree (team/process decisions) go to the `Start Here`
tab (owner 2026-12-03), appended below its existing rows in the same A:F layout. A rule with no
degree is listed in `unrouted` and gets no row. Appends are RAW text (owner confirmed 2026-12-03).

Rows written by hand before A7 carry no token. `services/core/data/engine22/sheet-sync-ledger.json`
lists them; such a row counts only if it is in the read and its column A starts with the event date.
New hand rows need no ledger entry if they end with the token.

## Dry run
```
node services/core/scripts/engine22SheetRowsFromAnchors.js --dry-run --existing /tmp/e22-sheet-rows.json
```
`--existing` is required. It is a JSON object keyed by tab name; each value is either the Sheets
connector `get_values` response as-is (`{"range": "'Micro History'!A1:F500", "values": [...]}`) or
`{"startRow": 1, "rows": [...]}`. Read every History tab from row 1 (A1:F500).

A tab is used only if it is a real read of that tab: a `values`/`rows` array, a `range` naming the
same tab, starting at row 1, not empty (every tab the sync writes has title/header rows, so an empty
read is `EMPTY_READ`), and fewer rows than the read cap (500, or the range's last row; a full read
may be cut off). Otherwise the tab is listed in `tabsRejected` and its rows go to `withheld`.
`--since` never passes an undated decision or rule.

Options: `--since YYYY-MM-DD` (only items dated on or after), `--file` (anchor file), `--ledger`.

Output (stable, no clock): `ok`, `appendCount`, `append[]` (`tab`, `range`, `expectedRow`, `kind`,
`id`, `phase`, `values` A..F, in append order), `withheld[]` and `tabsRejected[]` (rows for a tab that was not
read or failed the checks; never append those), `mismatches[]`, `skipped[]`, `unrouted[]`. Exit 1 with `ok: false` and no rows if the
anchor file is invalid or the Sheet read is missing, empty or unreadable.

## Scheduled task (Navigator)
Schedule (owner 2026-11-30, America/Chicago): `37 17-23/2 * * 0` · `37 1-23/2 * * 1-4` ·
`37 1-15/2 * * 5` · `7 16 * * 1-5`. The live task (Navigator, 2026-12-03) runs every 2 h at :47 Chicago. Prompt:

> Engine 22 Master Sheet sync (A7). Research only; never edit or delete a Sheet row; never change any
> file in the repo; never give buy/sell advice.
> 1. Clone bfrye1973/frye-market-backend at main (read only).
> 2. With the Google Sheets connector, read `A1:F500` of each tab: Primary History, Intermediate
>    History, Minor History, Minute History, Subminute History, Micro History, Submicro History and
>    Start Here of spreadsheet 1oLsBV4Hbzg-6jApd2k960XU_CTxmCQwAxFcot4yQKJc. Save the successful
>    responses unchanged as one JSON object keyed by tab name to /tmp/e22-sheet-rows.json. If any
>    tab's read (including Start Here) fails or returns no `values`, leave that tab OUT of the file;
>    never substitute empty values. If every read fails, stop and comment on issue #450.
> 3. Run `node services/core/scripts/engine22SheetRowsFromAnchors.js --dry-run --existing /tmp/e22-sheet-rows.json`.
> 4. If `ok` is false, stop and comment the errors on issue #450. If `appendCount` is 0, stop (no comment).
> 5. Otherwise, for each tab in `append` order, call append_values with range `'<Tab>'!A:F`,
>    valueInputOption RAW, insertDataOption INSERT_ROWS, values = that tab's `values` arrays in order.
>    Append nothing from `withheld`. After each append, check that the rows in the response's
>    `updatedRange` are exactly that tab's `expectedRow` values (first to last). On any mismatch, stop
>    before the next tab and comment on issue #450 (tab, expected rows, `updatedRange`).
> 6. Read back each appended row (`'<Tab>'!A<expectedRow>:F<expectedRow>`) and compare with the plan.
> 7. Comment once on issue #450: rows written (tab, row, kind, id), any read-back difference, and any
>    `tabsRejected`, `withheld` or `mismatches` entries (mismatches need Navigator/owner review; do not act on them).

## Alternative (not built): GitHub Action
A scheduled Action could append with the Google Sheets API using a Google service account shared on
the sheet as editor. It needs a new credential stored as a GitHub secret, so it is not built without
the owner's OK.
