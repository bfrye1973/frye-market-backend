/**
 * Owner adjustment exit for an open Strategy 1 PAPER trade.
 * Dry run by default. Add --execute to post it. Run in the Render Shell
 * (needs ENGINE8_ADMIN_SECRET, which lives only in Render).
 *
 *   node services/core/scripts/ownerPaperExit.js --trade-id=TRD-... --block=BLOCK_1 \
 *     --qty=1 --price=7420 --observed-at=2026-12-01T08:56:00-07:00 \
 *     --note="P1 at new 7420 zone (zone added late)" [--execute]
 */
import { getTradeById } from "../logic/journal/tradeJournalStore.js";
import { buildOwnerExit } from "../logic/ownerExit/ownerPaperExit.js";

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? true] : [a, true];
}));
const base = `http://127.0.0.1:${process.env.PORT || 10000}`;

async function minuteBars() {
  const r = await fetch(`${base}/api/v1/futures/ohlc?symbol=ES&timeframe=1m&limit=1500`, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`ohlc ${r.status}`);
  const j = await r.json();
  const rows = Array.isArray(j) ? j : j.bars || [];
  return rows.map((b) => { let t = Number(b.time ?? b.t); if (t < 1e12) t *= 1000; return { timeMs: t, high: Number(b.high), low: Number(b.low) }; });
}

async function main() {
  const got = await getTradeById(String(args["trade-id"] || ""));
  const trade = got?.ok ? got.trade : null;
  const out = buildOwnerExit({
    trade, blockId: args.block || null, quantity: args.qty, price: args.price,
    observedAt: args["observed-at"], bars: await minuteBars(), note: args.note || "",
  });
  console.log(JSON.stringify({ dryRun: !args.execute, ...out }, null, 2));
  if (!out.ok) process.exit(1);
  const bars = await minuteBars();
  const last = bars[bars.length - 1];
  const lock = out.summary.lockStopPreview;
  if (lock != null && last) {
    const crossed = trade.direction === "SHORT" ? last.high >= lock : last.low <= lock;
    console.log(`\n50% lock stop on the remaining contracts after this exit: ${lock}. Last 1m bar high/low: ${last.high}/${last.low}.`);
    if (crossed) {
      console.log("WARNING: price is already at/through that lock stop. The next lifecycle cycle would close the remaining contracts.");
      if (args.execute && !args["accept-lock-exit"]) { console.error("Refusing to execute. Re-run with --accept-lock-exit if that is what you want."); process.exit(1); }
    }
  }
  if (!args.execute) { console.log("\nDry run only. Add --execute to record it."); return; }
  const secret = process.env.ENGINE8_ADMIN_SECRET;
  if (!secret) { console.error("ENGINE8_ADMIN_SECRET not set (run in the Render Shell)."); process.exit(1); }
  const r = await fetch(`${base}/api/trading/paper/execute-lifecycle`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "x-engine8-admin-secret": secret },
    body: JSON.stringify(out.request),
  });
  const text = await r.text();
  console.log(`\nEngine 8 lifecycle route: HTTP ${r.status}\n${text.slice(0, 2000)}`);
  if (!r.ok) process.exit(1);
}
main().catch((e) => { console.error(e?.stack || e); process.exit(1); });
