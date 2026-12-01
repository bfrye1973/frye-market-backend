/**
 * One-time repair: Strategy 1 PAPER trades valued at $1/pt -> MES $5/pt.
 * Points are not changed. Dry run by default; --execute writes the journal
 * after saving a dated backup copy next to it.
 *
 * The engine cycle also writes the journal (no shared lock). Run --execute
 * right after a 3-minute cycle finishes, and not while an open Strategy 1
 * trade is near a target or stop. Re-running is safe (idempotent).
 *
 * Render Shell:
 *   node services/core/scripts/repairStrategy1PaperDollars.js [--execute]
 */
import fs from "fs";
import { repairStrategy1PaperDollarsInJournal, strategy1PaperJournalFile } from "../logic/journal/tradeJournalStore.js";

const execute = process.argv.includes("--execute");
if (execute) {
  const file = strategy1PaperJournalFile();
  const backup = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  fs.copyFileSync(file, backup);
  console.log(`Backup written: ${backup}`);
}
const out = repairStrategy1PaperDollarsInJournal({ execute });
console.log(JSON.stringify(out, null, 2));
if (!execute) console.log("\nDry run only. Add --execute to write the journal.");
