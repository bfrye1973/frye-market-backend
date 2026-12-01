/**
 * One-time repair: Strategy 1 PAPER trades valued at $1/pt -> MES $5/pt.
 * Points are not changed. Dry run by default; --execute writes the journal.
 * Run in the Render Shell:
 *   node services/core/scripts/repairStrategy1PaperDollars.js [--execute]
 */
import { repairStrategy1PaperDollarsInJournal } from "../logic/journal/tradeJournalStore.js";
const execute = process.argv.includes("--execute");
const out = repairStrategy1PaperDollarsInJournal({ execute });
console.log(JSON.stringify(out, null, 2));
if (!execute) console.log("\nDry run only. Add --execute to write the journal.");
