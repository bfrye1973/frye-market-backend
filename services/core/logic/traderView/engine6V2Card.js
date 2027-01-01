// Trader View card for Engine 6 v2 (docs/engines/ENGINE6.md). Display only: reads Engine 6 v2's own record
// (confluence.context.reaction.engine6V2), the final permission (permission.paper), Engine 3 v8 and Engine 4 v8, and
// never changes any decision. Owner Dec 21 2026 08:46 AZ: "update engine 6 tradview so i can look at and see
// everthing going so i dont have to ask u what engine 6 is saying". Same style as the Engine 3 v8 card:
//   one plain call · the checklist Engine 6 runs (✓ / ✗, in order) · Engine 3 · Engine 4 (now or memory) · same visit
//   · price vs entry area → order type · one trade per GO · safety · switches · folded details (codes, versions, time).
// Preview: ?engine6=v2, or TRADER_VIEW_ENGINE6=v2 on the server (after the owner approves the preview).

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const pts = (x) => (num(x) === null ? "—" : Number(x).toFixed(2));
const azT = (ms) => (Number.isFinite(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : null);
const tms = (x) => { if (typeof x === "number") return Number.isFinite(x) ? x : null; const t = Date.parse(String(x ?? "")); return Number.isFinite(t) ? t : null; };
const want4 = (side) => (side === "LONG" ? "BUYERS" : side === "SHORT" ? "SELLERS" : null);
const who = (s) => (s === "BUYERS" ? "buyers" : s === "SELLERS" ? "sellers" : "no side");

/** True when the Trader View should show the Engine 6 v2 card (?engine6=v2, or TRADER_VIEW_ENGINE6=v2). */
export function showEngine6V2Card({ env = process.env, query = {} } = {}) {
  return String(query?.engine6 ?? env?.TRADER_VIEW_ENGINE6 ?? "").trim().toLowerCase() === "v2";
}

// Engine 6 v2 reason codes in plain words (decideEngine6V2 / engine6V2Permission / the #959 evaluator).
const WORDS = {
  ENGINE3_V8_MISSING: "Engine 3 v8 published nothing this cycle",
  ENGINE3_NO_ACTIVE_GO: "Engine 3 has no GO",
  ENGINE3_NO_ELIGIBLE_GO: "Engine 3's GO is not eligible (no GO, or entry not allowed right now)",
  ENGINE3_ENGINE4_DIRECTION_MISMATCH: "Engine 4's volume is on the other side",
  ENGINE4_NOT_CONFIRMED: "Engine 4 has not confirmed volume",
  ENGINE4_V8_MISSING: "Engine 4 v8 published nothing this cycle",
  ENGINE4_COMPLETED_BAR_EVIDENCE_INVALID: "Engine 4 has no two completed 5m bars on that side yet",
  ENGINE4_UNCOMPLETED_OR_FUTURE_EVIDENCE: "Engine 4's volume is not confirmed on completed bars",
  OPEN_TRADE: "a Strategy 1 trade is already open",
  GO_ALREADY_TRADED: "this GO already had its one trade",
  TRADE_HISTORY_UNAVAILABLE: "the trade journal could not be read (no entry without it)",
  PRICE_PAST_ENTRY_AREA_LIMIT_NOT_ENABLED: "price already ran past the entry area (a limit at the edge comes later from Engine 8)",
  PRICE_MOVED_AGAINST_NO_ORDER: "price moved against the trade, out of the entry area",
  LIVE_PRICE_OR_ENTRY_AREA_UNKNOWN: "live price or the entry area is unknown",
  OPPOSES_RUNNING_ACTIVE_MOVE: "the market is running against the trade (Engine 29 Active Move)",
  ENGINE8_KILL_SWITCH_ACTIVE: "the Engine 8 kill switch is ON",
  ENGINE26A_CANDIDATE_MISSING: "Engine 26 has no candidate",
  ENGINE26_CANDIDATE_NOT_ENGINE3_CANDIDATE: "Engine 26's candidate is not Engine 3's",
  ENGINE26_CANDIDATE_TERMINAL_OR_INVALID: "the Engine 26 candidate ended or was invalidated",
  ENGINE6_V2_RECORD_MISSING: "Engine 6 v2 published no record",
  ENGINE6_V2_ERROR: "Engine 6 v2 hit an error (fails closed)",
  ENGINE6_V2_REQUIRES_GO_LIMIT_MACHINERY: "old Engine 6 code: needs the limit backup",
  ENGINE6_V2_RECORD_NOT_THIS_CYCLE: "the final check saw a record from another cycle",
  ENGINE6_V2_RECORD_STALE_OR_FUTURE: "the Engine 6 record is too old",
  ENGINE6_V2_GO_CHANGED: "Engine 3's GO changed before the final check",
  ENGINE6_V2_FINAL_CANDIDATE_NOT_QUALIFIED_CANDIDATE: "the final candidate is not the one Engine 6 checked",
  ENGINE6_V2_FINAL_CANDIDATE_TERMINAL_OR_INVALID: "the candidate ended before the final check",
  ENGINE6_V2_INVALIDATION_TRUTH_UNAVAILABLE: "Engine 6 cannot confirm the zone / candidate is still valid",
  COUNT_UNCERTAIN: "the count check is not OK",
  CANDIDATE_INVALIDATED: "the candidate was invalidated",
  LOCATION_INVALIDATED: "the location was invalidated",
};
export function plainE6(code) {
  const c = String(code ?? "");
  if (WORDS[c]) return WORDS[c];
  if (/^ENGINE4_MEMORY_/.test(c)) return `Engine 4 memory not usable (${c.replace(/^ENGINE4_MEMORY_/, "").replace(/_/g, " ").toLowerCase()})`;
  if (/^ENGINE4_.*_NOT_ENGINE3$/.test(c)) return "Engine 4 is on a different visit / candidate / zone than Engine 3";
  if (/^ENGINE3_/.test(c)) return `Engine 3 record problem (${c.replace(/^ENGINE3_/, "").replace(/_/g, " ").toLowerCase()})`;
  if (/^ENGINE6_V2_.*_CHANGED$/.test(c)) return `${c.replace(/^ENGINE6_V2_|_CHANGED$/g, "").toLowerCase()} changed before the final check`;
  if (/KILL_SWITCH/.test(c)) return "a kill switch is ON";
  if (/BLACKOUT/.test(c)) return "event blackout";
  return c.replace(/_/g, " ").toLowerCase();
}
const SKIP = new Set(["ENGINE6_V2_LIVE_ENABLED", "ENGINE6_V2_STAND_DOWN", "ENGINE6_V2_MARKET_ALLOW", "PAPER_ONLY_NO_REAL_EXECUTION",
  "REQUIRES_ENGINE8_PAPER", "REQUIRES_ENGINE10_JOURNAL", "MARKET_ABSTAINS_NO_RUNNING_VETO", "NO_RUNNING_MOVE", "ACTIVE_MOVE_UNAVAILABLE"]);

export function buildPermissionV2({ node, section, nowMs }) {
  const path = "strategies.intraday_scalp@10m.confluence.context.reaction.engine6V2 + permission.paper";
  const rec = node?.confluence?.context?.reaction?.engine6V2 ?? null;
  const paper = node?.permission?.paper ?? {};
  const v8 = node?.confluence?.context?.reaction?.engine3V8 ?? null;
  const e4 = node?.confluence?.context?.volume?.engine4V8 ?? null;
  const allowed = paper.allowed === true && (paper.engine6V2?.approved === true || paper.permissionState === "ENGINE6_V2_MARKET_ALLOW");
  if (!rec || typeof rec !== "object") {
    return { allowed: false, decision: "PAPER_STAND_DOWN", sec: section({ key: "permission", sourceEngine: "Engine 6 v2", sourcePath: path, nowMs, status: "BLOCKED",
      state: "MISSING", label: "Stand down", plainEnglish: "Engine 6 v2 published no decision this cycle: no trade.", facts: [{ label: "Decision", value: "Stand down" }], details: {} }) };
  }

  // ---- the facts Engine 6 looked at ----
  const go = v8?.go?.active ? v8.go : null;
  const side = rec.side ?? go?.side ?? null;
  const need = want4(side);
  const e4Side = e4?.side ?? null;
  const e4Now = need && e4Side === need && String(e4?.state ?? "") === `${need}_CONFIRMED`;
  const e4Src = rec.engine4Source ?? (e4Now ? "CURRENT" : null);
  const memAt = num(rec.engine4MemoryAtMs);
  const e4Line = !need ? (e4?.read ? `${String(e4.read).toLowerCase().replace(/_/g, " ")} (no GO to match)` : "—")
    : e4Src === "MEMORY" ? `✓ ${who(need)} confirmed at ${azT(memAt) ?? "?"} AZ (memory, ${Number.isFinite(memAt) && Number.isFinite(nowMs) ? Math.round((nowMs - memAt) / 60000) : "?"} min ago)`
    : e4Now ? `✓ ${who(need)} confirmed now (2 completed 5m bars)`
    : `✗ needs ${who(need)} · now: ${String(e4?.read ?? e4?.state ?? "no read").toLowerCase().replace(/_/g, " ")}`;
  const sameVisit = Boolean(e4?.visitId && v8?.identity?.visitId && e4.visitId === v8.identity.visitId);
  const ea = rec.entryArea ?? v8?.entryArea ?? null;
  const price = num(rec.livePrice);
  // Engine 6 checks price only after Engine 3/4 pass; the card still shows where price is (display only).
  const pvCalc = (() => { const lo = num(ea?.low), hi = num(ea?.high); if (price === null || lo === null || hi === null || !side) return null;
    if (price >= lo && price <= hi) return "INSIDE"; return (side === "LONG" ? price > hi : price < lo) ? "BEYOND_FAVORABLE" : "BEYOND_AGAINST"; })();
  const pv = rec.priceVsEntryArea ?? pvCalc;
  const pvChecked = Boolean(rec.priceVsEntryArea);
  const pvWords = { INSIDE: "inside → MARKET order", BEYOND_FAVORABLE: "past the area → no order (limit later, Engine 8)", BEYOND_AGAINST: "moved against → no order", UNKNOWN: "unknown → no order" };
  const priceLine = ea ? `${pts(price)} vs entry area ${pts(ea.low)}–${pts(ea.high)}${pv ? ` · ${pvWords[pv] ?? pv}` : ""}` : "no entry area (no GO)";
  const codes = [...new Set([...(rec.reasons ?? []), ...(allowed ? [] : paper.blockers ?? [])])].filter((c) => c && !SKIP.has(c));
  const reasons = codes.map((c) => ({ code: c, text: plainE6(c) }));
  const has = (re) => codes.some((c) => re.test(c));

  // ---- the checklist Engine 6 runs, in order (✓ pass · ✗ fails · — not reached) ----
  const steps = [];
  const add = (label, ok, note = null) => steps.push({ label, mark: ok === null ? "—" : ok ? "✓" : "✗", note });
  const reached = { e3: true };
  add("Engine 3 v8 GO", go ? true : false, go ? `GO ${go.side} since ${azT(go.startMs) ?? "?"} AZ` : v8?.go?.lastEnded ? `last ${v8.go.lastEnded.side} GO ended: ${String(v8.go.lastEnded.reason ?? "").replace(/_/g, " ").toLowerCase()}` : "no GO");
  reached.e4 = Boolean(go);
  add("Engine 3 entry allowed now", go ? v8?.entryOk === true : null, go ? (v8?.entryOk ? "entry OK" : "cage: not now") : null);
  add("Engine 4 volume, same side", go ? Boolean(e4Now || e4Src === "MEMORY") : null, go ? e4Line.replace(/^[✓✗] /, "") : null);
  add("Same zone visit (Engine 3 = Engine 4)", go ? sameVisit : null, go ? (sameVisit ? "same visit" : `E3 ${v8?.identity?.visitId ?? "?"} · E4 ${e4?.visitId ?? "?"}`) : null);
  add("Price inside the entry area", go && pv ? pv === "INSIDE" : null, go && pv ? `${pvWords[pv]}${pvChecked ? "" : " (now; Engine 6 checks it after Engine 4)"}` : null);
  add("One trade per GO, no open trade", go ? !has(/GO_ALREADY_TRADED|OPEN_TRADE|TRADE_HISTORY_UNAVAILABLE/) : null, has(/GO_ALREADY_TRADED/) ? "this GO already traded" : has(/OPEN_TRADE/) ? "a trade is open" : null);
  add("Safety (kill switch, candidate, count, risk)", !has(/KILL_SWITCH|ENGINE26|CANDIDATE|LOCATION_INVALIDATED|COUNT_UNCERTAIN|RISK_LIMIT|OPERATOR|BLACKOUT|INVALIDATION/), null);
  if (rec.activeMoveVeto === true) add("Not against a running move (Engine 29)", !has(/OPPOSES_RUNNING_ACTIVE_MOVE/), rec.activeMove?.state ? `${rec.activeMove.state} ${rec.activeMove.phase ?? ""}`.trim() : null);
  add("Final check (same cycle, same GO, live candidate)", allowed ? true : has(/^ENGINE6_V2_.*(CHANGED|NOT_THIS_CYCLE|STALE|FINAL_|NOT_FINAL)/) ? false : null, null);
  const firstFail = steps.find((s) => s.mark === "✗");

  // ---- the call ----
  const closed = (v8?.health ?? []).some((h) => h === "NO_10M_CANDLES" || h === "STALE_10M_CANDLES");
  // WAITING = nothing is wrong, Engine 6 is waiting on Engine 3 (GO), Engine 4 (volume) or price.
  // BLOCKED = a real block: safety, trade already taken, price moved against, final check failed.
  const safetyFail = steps.some((st) => st.label.startsWith("Safety") && st.mark === "✗");
  const waitOnly = !safetyFail && (!go || ["Engine 3 entry allowed now", "Engine 4 volume, same side", "Price inside the entry area"].includes(firstFail?.label) && pv !== "BEYOND_AGAINST");
  const status = allowed ? "READY" : closed ? "INFO" : waitOnly ? "WAITING" : "BLOCKED";
  const label = allowed ? `Paper trade allowed — ${side} · MARKET` : "Stand down";
  const main = !go ? `no Engine 3 GO${firstFail?.note && firstFail.note !== "no GO" ? ` (${firstFail.note})` : ""}`
    : firstFail ? `${firstFail.label}: ${firstFail.note ?? "no"}` : reasons[0]?.text ?? "the setup is not complete";
  const plain = allowed
    ? `Paper trade allowed — ${side}, market order at ${pts(price)} (inside ${pts(ea?.low)}–${pts(ea?.high)}). Engine 3 GO + Engine 4 ${who(need)}${e4Src === "MEMORY" ? " (memory)" : ""}, same visit, safety clear.`
    : closed ? "Stand down — market closed or candles late; Engine 3 has no live read." : `Stand down — ${main}.`;
  const waitingFor = allowed ? null : !go ? "Engine 3 to give a GO (a side takes the midline and holds it on a 10m close)."
    : firstFail?.label?.startsWith("Engine 4") ? `Engine 4: two completed 5m bars of ${who(need)} at this zone visit.`
    : firstFail?.label?.startsWith("Price") ? `Price inside the entry area ${pts(ea?.low)}–${pts(ea?.high)} while the GO lasts.`
    : firstFail ? `${firstFail.label}.` : null;

  const switches = `running-move rule ${rec.activeMoveVeto === true ? "ON" : "OFF"} · Engine 4 memory ${rec.e4Memory === true ? "ON" : "OFF"} · orders: market only`;
  const facts = [
    { label: "Decision", value: allowed ? `Allowed · ${side} · MARKET` : "Stand down" },
    { label: "Engine 3", value: go ? `GO ${go.side} · since ${azT(go.startMs) ?? "?"} AZ · entry ${v8?.entryOk ? "OK" : "not now"}` : "No GO" },
    { label: "Engine 4", value: need ? e4Line : (e4?.read ? `${String(e4.read).toLowerCase().replace(/_/g, " ")} (no GO to match yet)` : "Not confirmed") },
    { label: "Price vs entry area", value: priceLine },
    // The checklist Engine 6 runs, one box per check, in order (✓ pass · ✗ fails · — not reached yet).
    ...steps.map((st, i) => ({ label: `${i + 1}. ${st.label}`, value: `${st.mark === "✓" ? "✓ yes" : st.mark === "✗" ? "✗ no" : "— not reached"}${st.note ? ` · ${st.note}` : ""}` })),
    { label: "Switches", value: switches, wide: true },
    reasons.length && !allowed ? { label: "Why not (all reasons)", value: reasons.map((r) => r.text).join("; "), wide: true } : null,
  ].filter(Boolean);

  return {
    allowed,
    decision: allowed ? "FAST_INTRADAY_PAPER_ALLOW" : "PAPER_STAND_DOWN",
    sec: section({
      key: "permission", sourceEngine: "Engine 6 v2", sourcePath: path, nowMs, status, state: allowed ? "PAPER_ALLOWED" : "STAND_DOWN",
      label, plainEnglish: plain, waitingFor, facts, sourceTimestamp: rec.evaluatedAt ?? null,
      details: {
        version: rec.version ?? null,
        checkedAt: Number.isFinite(num(rec.evaluatedAtMs)) ? `${azT(num(rec.evaluatedAtMs))} AZ` : null,
        action: rec.action ?? null,
        goKey: rec.goKey ?? null,
        checkId: rec.checkId ?? null,
        identity: rec.identity ? `${rec.identity.contract ?? "?"} · candidate ${rec.identity.candidateId ?? "?"} · zone ${rec.identity.zoneId ?? "?"} · visit ${rec.identity.visitId ?? "?"}` : null,
        engine4Source: e4Src ?? "—",
        reasonCodes: codes,
        finalPermission: paper.permissionState ?? null,
        engine3Source: paper.engine3Source ?? null,
      },
      extra: { chipText: allowed ? `ALLOWED · ${side}` : null, engine6Checklist: steps, engine6Reasons: reasons },
    }),
  };
}
