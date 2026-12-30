// Trader View card for Engine 3 v8 (docs/engines/ENGINE3.md §00 "the cage and the AI"). Display only: reads
// confluence.context.reaction.engine3V8 (+ the latest AI call when given) and never changes any decision.
// Owner Dec 18 14:01 AZ: "build the preview with the 8 items" —
//   1 source = v8 · 2 the call and why in one line · 3 Engine 22 Submicro first · 4 the zone (owner of the midline,
//   took / waiting for a hold, NEGOTIATING) · 5 the cage as a checklist (which side each lock blocks) · 6 the GO box
//   (side, how, start, age, entry area) · 7 the AI next to the code (agree / disagree, its reason) · 8 folded details.

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const pts = (x) => (num(x) === null ? "—" : Number(x).toFixed(2));
const azT = (ms) => (Number.isFinite(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : null);
const HOW = { CONFIRMATION_10M_EMA: "confirmed: 10m turn past the 10 EMA + the next 5m candle" };
const LOCK_WORDS = {
  ENGINE22_COUNT_OK: "Engine 22 count OK", NOT_AT_END_OF_WAVE5: "Not at the end of wave 5", AT_THE_ZONE: "At the zone", FRESH_DATA: "Fresh data", TREND_LINE_READY: "1h line ready",
  NOT_AGAINST_1H_EMA: "Not against the 1h EMA10 run", RIGHT_SIDE_OF_10M_EMA: "Right side of the 10m EMA10", RIGHT_SIDE_OF_MIDLINE: "Right side of the midline (short below, long above)", WAVE5_NEEDS_1H_TURN: "Wave 5 almost done: 1h turn first", LOCATION: "Inside the zone, with room",
  MIDLINE_AFTER_CLOSED_TRADE: "After a closed trade: midline first",
};
const REASON_WORDS = {
  NO_SIDE_HAS_TAKEN_THE_MIDLINE: "nobody has taken the midline yet", NOT_AT_THE_ZONE: "price is not at a zone", NO_ZONE: "no zone from Engine 26",
  NO_10M_CANDLES: "no 10m candles yet", STALE_10M_CANDLES: "the 10m candles are late", VISIT_START_NOT_IN_WINDOW: "not enough candles to see the whole visit",
};
const plainReason = (s) => {
  const x = String(s || "");
  if (REASON_WORDS[x]) return REASON_WORDS[x];
  if (x.startsWith("WAITING_FOR_HOLD:")) return x.replace(/^WAITING_FOR_HOLD:\s*/, "").replace(/^(LONG|SHORT)/, (m) => (m === "LONG" ? "buyers" : "sellers"));
  if (x.startsWith("WAITING_FOR_5M:") || x.startsWith("NO_CONFIRMATION:")) return x.replace(/^[A-Z0-9_]+:\s*/, "");
  if (x.startsWith("AFTER_CLOSED_TRADE:")) return x.replace(/^[A-Z_]+:\s*/, "");
  if (x.startsWith("NEGOTIATING")) return "negotiating at the midline — neutral, big move likely soon";
  return x.replace(/_/g, " ").toLowerCase();
};

/** True when the Trader View should show v8 (owner switch TRADER_VIEW_ENGINE3=v8, or ?engine3=v8 for the preview). */
export function showEngine3V8({ env = process.env, query = {} } = {}) {
  return String(query?.engine3 ?? env?.TRADER_VIEW_ENGINE3 ?? "").trim().toLowerCase() === "v8";
}

export function buildReactionV8({ node, section, nowMs, oldEngine3 = null, aiCall = null }) {
  const r = node?.confluence?.context?.reaction?.engine3V8 ?? null;
  const path = "strategies.intraday_scalp@10m.confluence.context.reaction.engine3V8";
  const old = oldEngine3 ? { label: oldEngine3.label, plainEnglish: oldEngine3.plainEnglish, facts: oldEngine3.facts, status: oldEngine3.status,
    state: oldEngine3.state, note: "Old Engine 3: not used. Shown for comparison only." } : null;
  const extra = { engine3Version: "v8", shadow: r?.shadow === true, oldEngine3: old };
  if (!r || typeof r !== "object") {
    return section({ key: "reaction", sourceEngine: "Engine 3 (v8)", sourcePath: path, nowMs, status: "BLOCKED", state: "MISSING",
      label: "No Engine 3 read", plainEnglish: "Engine 3 v8 published no read this cycle: no trade.", facts: [{ label: "Engine 3", value: "v8: read missing" }], details: {}, extra });
  }

  const z = r.zone ?? null;
  const f = r.facts ?? {};
  const zr = f.zoneRead ?? {};
  const price = num(f.price);
  const mid = num(z?.midline);
  const vsMid = price !== null && mid !== null ? `${pts(Math.abs(price - mid))} pts ${price >= mid ? "above" : "below"} the midline ${pts(mid)}` : null;
  const go = r.go?.active ? r.go : null;
  const locks = Array.isArray(r.cage?.locks) ? r.cage.locks : [];

  // 2) the call and why, in one line
  const whyWait = (r.reasons ?? []).map(plainReason).filter(Boolean)[0] ?? "no GO yet";
  let status, label, plain;
  if (r.healthy !== true) {
    const h = r.health ?? [];
    const closed = h.includes("NO_10M_CANDLES") || h.includes("STALE_10M_CANDLES");
    status = closed ? "INFO" : "BLOCKED"; label = closed ? "No live candles (market closed or feed late)" : h.includes("NO_ZONE") ? "Not at a zone" : "Data problem: no trade";
    plain = `WAIT — ${h.map(plainReason).join("; ") || whyWait}.`;
  }
  else if (go) {
    status = r.entryOk ? "READY" : "WAITING"; label = `GO ${go.side} · entry ${r.entryOk ? "OK" : "not now"}`;
    plain = `GO ${go.side} — ${go.side === "LONG" ? "buyers" : "sellers"} ${HOW[go.how] ?? "confirmed"} at ${azT(go.startMs) ?? "?"} AZ (${pts(go.startPrice)}).${r.entryOk ? " Entry OK; Engine 4 and Engine 6 still have to approve." : ` No new entry now: ${locks.filter((l) => !l.pass && (!l.side || l.side === go.side)).map((l) => LOCK_WORDS[l.name] ?? l.name).join(", ").toLowerCase()}.`}`;
  } else { status = "WAITING"; label = zr.negotiating ? "Neutral: negotiating at the midline" : "WAIT"; plain = `WAIT — ${whyWait}${vsMid ? `; price ${vsMid}` : ""}.`; }

  // 3) Engine 22 first
  const e22 = f.engine22?.submicro ?? null;
  const e22Line = e22 ? `Submicro ${e22.wave ?? "?"} ${String(e22.direction ?? "").toLowerCase()}${e22.complete ? " (complete)" : ""}${e22.nextLevel?.price != null ? `, next fib ${pts(e22.nextLevel.price)}${price !== null ? ` (${pts(Math.abs(e22.nextLevel.price - price))} pts away)` : ""}` : ""}${e22.invalidation?.price != null ? `, kill line ${pts(e22.invalidation.price)}` : ""}`
    : `not read${f.engine22?.reason ? ` (${String(f.engine22.reason).replace(/_/g, " ").toLowerCase()})` : ""}`;
  const killed = r.cage?.engine22?.state === "KILLED";

  // 4) the zone
  const owner = zr.owner === "LONG" ? "buyers own the midline" : zr.owner === "SHORT" ? "sellers own the midline" : "nobody owns the midline";
  const zoneLine = `${owner}${zr.pending ? `; ${zr.pending.side === "LONG" ? "buyers" : "sellers"} took it — waiting for one more 10m close` : ""}${zr.negotiating ? "; NEGOTIATING (back and forth) — big move likely soon" : ""}`;

  // 5) the cage checklist (which side each lock blocks)
  const byName = new Map();
  for (const l of locks) { const e = byName.get(l.name) ?? { name: l.name, sides: {}, pass: true, detail: l.detail }; if (l.side) e.sides[l.side] = l.pass; else e.pass = l.pass; e.detail = l.detail; byName.set(l.name, e); }
  const cage = [...byName.values()].map((e) => {
    const s = Object.keys(e.sides);
    const mark = s.length ? (s.every((k) => e.sides[k]) ? "✓" : s.every((k) => !e.sides[k]) ? "✗" : "½") : e.pass ? "✓" : "✗";
    const blocks = s.filter((k) => !e.sides[k]);
    return { lock: LOCK_WORDS[e.name] ?? e.name, mark, blocks: s.length ? (blocks.length ? `blocks ${blocks.join(" + ")}` : "ok") : e.pass ? "ok" : "blocks all", detail: e.detail };
  });

  // 6) the GO box
  const ea = r.entryArea ?? null;
  const goBox = go ? `${go.side} · ${HOW[go.how] ?? go.how ?? "?"} · since ${azT(go.startMs) ?? "?"} AZ @ ${pts(go.startPrice)} · ${go.ageMin ?? "?"} min old${ea ? ` · entry area ${pts(ea.low)}–${pts(ea.high)}` : ""}`
    : r.go?.lastEnded ? `none (last ${r.go.lastEnded.side} ended: ${String(r.go.lastEnded.reason).replace(/_/g, " ").toLowerCase()})` : "none";

  // 7) the AI next to the code
  const ai = aiCall && aiCall.schema ? aiCall : null;
  const aiFresh = ai && Number.isFinite(ai.asOfMs) && Number.isFinite(nowMs) ? nowMs - ai.asOfMs <= 30 * 60000 : false;
  const aiLine = !ai ? "no AI call yet (it calls at zones, every 10m close)"
    : `AI: ${ai.aiCall}${ai.aiException ? ` (${ai.aiException.toLowerCase().replace(/_/g, " ")})` : ""} · code: ${ai.codeCall} · ${ai.agree ? "agree" : "DISAGREE"}${ai.read?.confidence ? ` · ${ai.read.confidence.toLowerCase()} confidence` : ""}${aiFresh ? "" : ` · from ${azT(ai.asOfMs) ?? "?"} AZ`}`;

  const facts = [
    { label: "Call", value: go ? `GO ${go.side}` : "WAIT" },
    { label: "Engine 22", value: killed ? `KILLED — ${e22Line}` : e22Line },
    { label: "Zone", value: zoneLine },
    vsMid && { label: "Price vs midline", value: vsMid },
    { label: "GO", value: goBox },
    { label: "AI vs code", value: aiLine },
    ai?.read?.reason && { label: "AI says", value: ai.read.reason, wide: true },
  ].filter(Boolean);
  const noCandles = (r.health ?? []).some((x) => x === "NO_10M_CANDLES" || x === "STALE_10M_CANDLES");
  const chipText = r.healthy !== true ? (noCandles ? "MARKET CLOSED" : null) : go ? `GO ${go.side} · ${r.entryOk ? "entry OK" : "entry not now"}` : zr.negotiating ? "Negotiating" : null;
  const am = f.activeMove ?? {};
  return section({
    key: "reaction", sourceEngine: "Engine 3 (v8)", sourcePath: path, nowMs, status, state: go ? `GO_${go.side}` : zr.owner ?? "NEUTRAL",
    label, plainEnglish: plain, waitingFor: go ? null : ["WAITING", "WATCHING"].includes(f.afterTrade?.state) ? (f.afterTrade.state === "WAITING" ? "Price to hit the midline (a trade just closed)." : "One side to win the midline (a trade just closed).") : zr.lastChecks?.waiting5m ? "The next 5m candle to follow through." : zr.pending ? "One more 10m close holding the midline." : "A 10m turn candle on the right side of the midline and the 10 EMA (short below, long above), confirmed by the next 5m candle.",
    facts, sourceTimestamp: r.asOf ?? null,
    details: {
      zone: z ? `${pts(z.low)}–${pts(z.high)}, midline ${pts(z.midline)}` : null,
      price: price === null ? null : pts(price),
      allowedCalls: (r.allowedCalls ?? []).join(", ") || "WAIT",
      aiExceptionCalls: (r.cage?.aiExceptionCalls ?? []).join(", ") || "—",
      activeMove: `${am.value ?? "?"}${am.phase ? " " + am.phase : ""}`,
      trend1h: f.trend?.ok ? `EMA${f.trend.len} ${pts(f.trend.ema)} — last 1h close ${pts(f.trend.last1hClose)} ${String(f.trend.side).toLowerCase()}` : "not ready",
      visit: r.identity?.visitId ?? null, visitStart: azT(num(zr.visitStartMs)) ? `${azT(num(zr.visitStartMs))} AZ` : null,
      contract: r.identity?.contract ?? null, dataTime: r.lastCompleted10mCloseUtc ?? null,
      events: (f.events ?? []).slice(-6).map((e) => `${azT(e.atMs) ?? "?"} ${String(e.type).toLowerCase().replace(/_/g, " ")}${e.side ? " " + e.side : ""}${e.close != null ? " @" + pts(e.close) : ""}`).join(" · ") || "—",
      health: r.healthy === true ? "ok" : (r.health ?? []).join(", "),
    },
    extra: { ...extra, chipText, cage, ai: ai ? { call: ai.aiCall, exception: ai.aiException ?? null, code: ai.codeCall, agree: ai.agree, confidence: ai.read?.confidence ?? null, reason: ai.read?.reason ?? null, asOf: ai.asOf ?? null } : null },
  });
}

/** Checklist steps 1-4 from the v8 record (owner Dec 19: the top checklist said "Engine 3 v7"). */
export function checklistV8({ v8, participationSec }) {
  const z = v8?.zone ?? null;
  const zoneTxt = z && num(z.low) !== null && num(z.high) !== null ? `${pts(z.low)}–${pts(z.high)}` : null;
  const at = (v8?.cage?.locks ?? []).find((l) => l.name === "AT_THE_ZONE");
  const go = v8?.go?.active ? v8.go : null;
  const want = go ? (go.side === "LONG" ? "BUYERS" : "SELLERS") : null;
  return [
    { step: 1, label: zoneTxt ? `Zone found (${zoneTxt})` : "Zone found", done: Boolean(zoneTxt), source: "Engine 26 → Engine 3 v8" },
    { step: 2, label: "Price reaches the zone (or its buffer)", done: at?.pass === true, source: "Engine 3 v8" },
    { step: 3, label: `Reaction confirms: Engine 3 v8${go ? ` (GO ${go.side}, entry ${v8.entryOk ? "OK" : "not now"})` : ""}`, done: Boolean(go && v8.entryOk), source: "Engine 3 v8" },
    { step: 4, label: `Volume confirms the same side on 2 completed bars: Engine 4 v8${participationSec?.v8?.side ? ` (${String(participationSec.v8.side).toLowerCase()} confirmed)` : ""}`,
      done: Boolean(want && participationSec?.status === "READY" && participationSec?.v8?.side === want), source: "Engine 4 v8" },
  ];
}

/** Engine 6 card names while v8 drives it: "Engine 6 v2" (when its record is on the snapshot) and Engine 3's call from v8. Display only. */
export function relabelPermissionForV8(sec, v8, e6v2) {
  if (e6v2) sec.sourceEngine = "Engine 6 v2";
  else if (sec.sourceEngine === "Engine 6 (v7 gate)") sec.sourceEngine = "Engine 6";
  const fix = (t) => (typeof t === "string" ? t.replace(/Engine 3 \(new\)|Engine 3 v7/g, "Engine 3 v8") : t);
  sec.plainEnglish = fix(sec.plainEnglish);
  sec.waitingFor = fix(sec.waitingFor);
  const go = v8?.go?.active ? v8.go : null;
  const f = (sec.facts ?? []).find((x) => x.label === "Engine 3");
  if (f) f.value = go ? `GO ${go.side} · entry ${v8.entryOk ? "OK" : "not now"}` : "No GO";
  return sec;
}
