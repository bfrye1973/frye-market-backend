// Handler for POST /api/trading/paper/execute-retest-limit-fill (admin-protected, registered in routes/trading.js).
// Books the PAPER fill of a GO retest limit that the bridge job saw trade through on a completed 1m bar.
// The body carries only { goKey }; everything else comes from the working-order store (the order frozen when it was
// placed and the fill bar). Runs the normal Engine 8 gateway + executor (same checks, same duplicate guard, same
// journal and lifecycle) with fill price = the limit and fill time = that bar's close. Never writes the store.
// Flag OFF: refuses, no execution attempted.
import { goLimitEnabled, goLimitFile, ENTRY_TYPE_RETEST_LIMIT } from "./goLimitConfig.js";
import { readWorkingOrderStore } from "./workingOrderStore.js";

export const RETEST_LIMIT_FILL_SOURCE = "CANONICAL_RETEST_LIMIT_FILL_ROUTE";

const refuse = (status, reason) => ({ status, body: { ok: false, rejected: true, reason, reasonCodes: [reason, "NO_EXECUTION_ATTEMPTED"] } });

export async function executeRetestLimitFill({ goKey, env = process.env, readStore = readWorkingOrderStore, runGateway, statusOf = () => 200 } = {}) {
  if (!goLimitEnabled(env)) return refuse(409, "ENGINE6_GO_LIMIT_BACKUP_DISABLED");
  const key = String(goKey ?? "").trim();
  if (!key) return refuse(400, "MISSING_GO_KEY");
  const read = readStore(goLimitFile(env));
  if (read.status !== "OK") return refuse(503, `GO_LIMIT_STORE_${read.status}`);
  const order = read.store.orders?.[key];
  if (!order) return refuse(404, "WORKING_ORDER_NOT_FOUND");
  if (order.status !== "FILL_PENDING") return refuse(409, `WORKING_ORDER_STATUS_${order.status}`);
  const fill = order.fill;
  if (!fill || !Number.isFinite(Number(fill.price)) || Number(fill.price) !== Number(order.limitPrice) || !fill.barCloseTime) return refuse(409, "FILL_NOT_AT_LIMIT");
  if (!order.frozenOrder || typeof order.frozenOrder !== "object") return refuse(409, "FROZEN_ORDER_MISSING");
  const engine8PaperOrder = {
    ...order.frozenOrder,
    entryType: ENTRY_TYPE_RETEST_LIMIT,
    goKey: key,
    limitPrice: order.limitPrice,
    limitFill: { price: Number(fill.price), barOpenTime: fill.barOpenTime, barCloseTime: fill.barCloseTime, goKey: key },
  };
  const out = await runGateway({ engine8PaperOrder, source: RETEST_LIMIT_FILL_SOURCE });
  return { status: statusOf(out), body: out };
}
