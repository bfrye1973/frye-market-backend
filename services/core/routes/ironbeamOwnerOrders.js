// Owner order ticket routes (owner Dec 10, 2026). Every call needs header X-Owner-Order-Key
// matching OWNER_ORDER_KEY in Render. Engines never call these.
import express from "express";
import { ownerKeyOk, ownerStatus, ownerPlaceOrder, ownerMoveStop, ownerCancelAll, ownerCancelGroup, ownerClosePosition, ownerProtectPosition, ownerClosePart, ownerSplitStops, ownerCloseOne, ownerEditOrder, ownerDismissSent, ownerFills, ownerAccount, ownerJournal, ownerDashboard, ownerSetDeposits } from "../logic/trading/ironbeam/ownerOrders.js";

const router = express.Router();

function requireOwner(req, res, next) {
  if (!ownerKeyOk(req.get("x-owner-order-key"))) return res.status(401).json({ ok: false, error: "OWNER_KEY_REQUIRED" });
  res.setHeader("Cache-Control", "no-store");
  return next();
}
const send = (res, out) => res.status(out?.ok ? 200 : 400).json(out);

router.get("/status", requireOwner, async (req, res) => send(res, await ownerStatus({ account: req.query.account, contract: req.query.contract })));
// Today's trades (#921): read-only. Always 200 with ok:true unless the account is wrong.
router.get("/fills", requireOwner, async (req, res) => {
  try { return send(res, await ownerFills({ account: req.query.account })); } catch { return res.status(200).json({ ok: true, account: String(req.query.account || "").toUpperCase(), source: "RECORDED_ONLY", reason: "ROUTE_EXCEPTION", fills: [], trades: [], summary: null, warnings: [] }); }
});
// Ironbeam page (owner Dec 16): read-only dashboard, account, journal; deposits = owner's number.
router.get("/dashboard", requireOwner, async (req, res) => send(res, await ownerDashboard({ account: req.query.account })));
router.get("/account", requireOwner, async (req, res) => send(res, await ownerAccount({ account: req.query.account })));
router.get("/journal", requireOwner, async (req, res) => send(res, await ownerJournal({ account: req.query.account })));
router.post("/deposits", requireOwner, async (req, res) => send(res, await ownerSetDeposits(req.body || {})));
router.post("/order", requireOwner, async (req, res) => send(res, await ownerPlaceOrder(req.body || {})));
router.post("/dismiss-sent", requireOwner, async (req, res) => send(res, await ownerDismissSent(req.body || {})));
router.post("/edit-order", requireOwner, async (req, res) => send(res, await ownerEditOrder(req.body || {})));
router.post("/move-stop", requireOwner, async (req, res) => send(res, await ownerMoveStop(req.body || {})));
router.post("/protect-position", requireOwner, async (req, res) => send(res, await ownerProtectPosition(req.body || {})));
router.post("/close-one", requireOwner, async (req, res) => send(res, await ownerCloseOne(req.body || {})));
router.post("/close-part", requireOwner, async (req, res) => send(res, await ownerClosePart(req.body || {})));
router.post("/split-stops", requireOwner, async (req, res) => send(res, await ownerSplitStops(req.body || {})));
router.post("/close-position", requireOwner, async (req, res) => send(res, await ownerClosePosition(req.body || {})));
router.post("/cancel-order", requireOwner, async (req, res) => send(res, await ownerCancelGroup(req.body || {})));
router.post("/cancel-all", requireOwner, async (req, res) => send(res, await ownerCancelAll(req.body || {})));

export default router;
