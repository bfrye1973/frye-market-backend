// Engine 8 GO limit working-order store: one JSON file on the persistent disk (goLimitFile()).
// Atomic temp-file rename, mode 0600. A missing file = empty store; an unreadable file is never overwritten
// (fails closed: CORRUPT blocks new working orders and the market path until someone looks).
import fs from "node:fs";
import path from "node:path";
import { goLimitFile } from "./goLimitConfig.js";
import { emptyStore, WORKING_ORDER_SCHEMA } from "./workingOrder.js";

/** { status: "OK" | "MISSING" | "CORRUPT", store } */
export function readWorkingOrderStore(file = goLimitFile()) {
  try {
    if (!fs.existsSync(file)) return { status: "MISSING", store: emptyStore() };
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!v || typeof v !== "object" || v.schema !== WORKING_ORDER_SCHEMA || !v.orders || typeof v.orders !== "object") return { status: "CORRUPT", store: null };
    return { status: "OK", store: v };
  } catch {
    return { status: "CORRUPT", store: null };
  }
}

export function writeWorkingOrderStore(store, file = goLimitFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}
