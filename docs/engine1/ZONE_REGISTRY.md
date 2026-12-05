# Engine 1 zone registry — stable zone IDs

File: `services/core/data/engine1-zone-registry.json` (owner approved the location, Dec 4 2026). Owned by Engine 1. **The owner zones file `services/core/data/es-smz-manual-zones.txt` stays the source of truth and is never edited** — the registry only gives each owner zone a permanent ID and records how it changed.

## Why
Zone IDs used today are built from prices (`NEG_<low>_<high>`). When the owner moves a zone (or the Tuner nudges a line) the ID changes and history, Grader replays and Engine 26 visit IDs lose the link. A `stableId` never changes.

## Format
```json
{
  "schema": "engine1.zoneRegistry.v1",
  "updatedAt": "ISO-8601 UTC",
  "sourceFile": "services/core/data/es-smz-manual-zones.txt",
  "sourceFileSha256": "hash of the zones file this registry matches",
  "zones": [
    {
      "stableId": "E1Z-0001",
      "kind": "NEG | PARENT",
      "parentStableId": "E1Z-00xx | null",
      "status": "ACTIVE | RETIRED",
      "low": 7325.25, "high": 7364.25, "mid": 7344.75,
      "priceBasis": "ESZ6",
      "priceId": "NEG_7325.25_7364.25",
      "fileLine": "exact owner line text",
      "note": "owner comment from the file, if any",
      "history": [
        { "at": "ISO-8601 UTC", "event": "ADDED | MOVED | RESIZED | RETIRED", "low": 0, "high": 0, "by": "owner-file", "detail": "" }
      ]
    }
  ]
}
```
- `stableId`: `E1Z-` + 4 digits, assigned once, never reused.
- Tuner nudges are **not** stored here (they are shadow suggestions with their own log); only owner-file changes move a zone.

## Matching rules (when the owner zones file changes)
For each line in the new file, in order:
1. Same `low`/`high` as an ACTIVE zone → same `stableId`, no event.
2. Same kind, midlines within **10 pts** and overlap ≥ **50%** of the smaller zone → same `stableId`, event `MOVED` / `RESIZED`.
3. More than one candidate, or a candidate that is borderline (midline 10–20 pts or overlap 30–50%) → **ask the owner**; until answered, the line gets a new `stableId` flagged `needsOwnerMatch`.
4. Otherwise → new `stableId`, event `ADDED`.
ACTIVE zones with no matching line → `RETIRED` (kept, never deleted).

## Who updates it
Engine 1 Manager, by PR (Sentinel review, owner merge) whenever the owner changes the zones file. Later: an automatic job that proposes the update as a PR. Engine 18 reads it every 5 min alongside the zones file and stamps `stableId` + `priceId` on every zone record.

## Contract basis
Prices are on the ESZ6 basis (owner draws on the MESZ26 chart). At the Dec 13 2026 roll the owner redraws or confirms zones on ESH7; matching then uses rule 3 (owner confirms) for every zone.
