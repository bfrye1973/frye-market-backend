// Trader View card for Engine 3 (docs/engines/ENGINE3.md). Display only: reads
// confluence.context.reaction.engine3V8 (+ the latest AI call when given) and never changes any decision.
// Owner Dec 18 14:01 AZ: "build the preview with the 8 items" —
//   1 source = v8 · 2 the call and why in one line · 3 Engine 22 Submicro first · 4 the zone (owner of the midline,
//   took / waiting for a hold, NEGOTIATING) · 5 the cage as a checklist (which side each lock blocks) · 6 the GO box
//   (side, how, start, age, entry area) · 7 the AI next to the code (agree / disagree, its reason) · 8 folded details.

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const pts = (x) => (num(x) === null ? "—" : Number(x).toFixed(2));
const azT = (ms) => (Number.isFinite(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : null);
const LOCK_WORDS = {
  ES_MASTER_YELLOW: "ES Master line is yellow (30-minute)", AT_THE_ZONE: "Inside the zone", RIGHT_SIDE_OF_MIDLINE: "Right side of the midline (short below, long above)",
  RIGHT_SIDE_OF_10M_EMA: "Right side of the 10-minute 10 EMA", WITH_SUBMICRO: "Going the same way as Submicro", ENGINE22_COUNT_OK: "Engine 22 count is alive",
  INDEXES_AGREE: "Enough indexes agree (5 of 8 by day, 3 of 5 at night)", NOT_AT_END_OF_WAVE_5_OR_C: "Wave 5 or wave C is not almost done", NOT_BACK_AND_FORTH: "Not going back and forth", NOT_AGAINST_FAST_1H_MOVE: "Not against a fast 1-hour move",
  MIDLINE_AFTER_CLOSED_TRADE: "After a closed trade: back near the midline first", FRESH_DATA: "Fresh data",
};
const HEALTH_WORDS = { NO_ZONE: "not at a zone", NO_10M_CANDLES: "no 10-minute candles yet", STALE_10M_CANDLES: "the 10-minute candles are late" };
const plainReason = (s) => {
  const x = String(s || ""), name = x.split(":")[0];
  return HEALTH_WORDS[x] ?? (LOCK_WORDS[name] ? x.slice(name.length + 1).trim() : x);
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
  const extra = { engine3Version: "v8", oldEngine3: old };
  if (!r || typeof r !== "object") {
    return section({ key: "reaction", sourceEngine: "Engine 3 (v8)", sourcePath: path, nowMs, status: "BLOCKED", state: "MISSING",
      label: "No Engine 3 read", plainEnglish: "Engine 3 v8 published no read this cycle: no trade.", facts: [{ label: "Engine 3", value: "v8: read missing" }], details: {}, extra });
  }

  const z = r.zone ?? null;
  const f = r.facts ?? {};
  const price = num(f.price);
  const mid = num(z?.midline);
  const vsMid = price !== null && mid !== null ? `${pts(Math.abs(price - mid))} pts ${price >= mid ? "above" : "below"} the midline ${pts(mid)}` : null;
  const go = r.go?.active ? r.go : null;
  const locks = Array.isArray(r.cage?.locks) ? r.cage.locks : [];

  // 2) the call and why, in one line
  const line = f.esMasterLine ?? null;
  const strategy2 = line?.ok === true && line.color !== "YELLOW";
  let status, label, plain;
  if (r.healthy !== true) {
    const h = r.health ?? [], closed = h.includes("NO_10M_CANDLES") || h.includes("STALE_10M_CANDLES");
    status = closed || h.includes("NO_ZONE") ? "INFO" : "BLOCKED"; label = closed ? "No live candles (market closed or feed late)" : h.includes("NO_ZONE") ? "Not at a zone" : "Data problem: no trade";
    plain = `WAIT — ${h.map(plainReason).join("; ") || "data problem"}.`;
  } else if (go) {
    status = r.entryOk ? "READY" : "WAITING"; label = `GO ${go.side} · entry ${r.entryOk ? "OK" : "not now"}`;
    plain = `GO ${go.side} since ${azT(go.startMs) ?? "?"} AZ at ${pts(go.startPrice)}.${r.entryOk ? " Entry OK; Engine 4 and Engine 6 still have to approve." : ` No new entry now: ${(r.reasons ?? []).slice(2).map(plainReason).join("; ")}.`}`;
  } else {
    status = "WAITING"; label = strategy2 ? `Strategy 2's turn (line is ${line.color.toLowerCase()})` : f.negotiating ? "Neutral: going back and forth" : "WAIT";
    const why = (r.reasons ?? []).filter((x) => !/^no (LONG|SHORT) yet$/.test(x)).map(plainReason);
    plain = `WAIT — ${strategy2 ? `the 30-minute ES Master line is ${line.color.toLowerCase()}, so it is Strategy 2's turn` : why.slice(0, 3).join("; ") || "no call yet"}${vsMid ? `. Price ${vsMid}` : ""}.`;
  }

  // 3) Engine 22 first
  const e22 = f.engine22?.submicro ?? null;
  const e22Line = e22 ? `Submicro ${e22.wave ?? "?"} ${String(e22.direction ?? "").toLowerCase()}${e22.complete ? " (complete)" : ""}${e22.nextLevel?.price != null ? `, next fib ${pts(e22.nextLevel.price)}${price !== null ? ` (${pts(Math.abs(e22.nextLevel.price - price))} pts away)` : ""}` : ""}${e22.invalidation?.price != null ? `, kill line ${pts(e22.invalidation.price)}` : ""}`
    : `not read${f.engine22?.reason ? ` (${String(f.engine22.reason).replace(/_/g, " ").toLowerCase()})` : ""}`;
  const killed = r.cage?.engine22?.state === "KILLED";

  // 4) the zone
  const zoneLine = f.negotiating ? "going back and forth across the midline: no trade" : f.half === "BELOW_MIDLINE" ? "price is below the midline: shorts only" : f.half === "ABOVE_MIDLINE" ? "price is above the midline: longs only" : "price is on the midline";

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
  const goBox = go ? `${go.side} · since ${azT(go.startMs) ?? "?"} AZ @ ${pts(go.startPrice)} · ${go.ageMin ?? "?"} of 60 min · stop ${pts(go.stopShown)}${ea ? ` · entry area ${pts(ea.low)}–${pts(ea.high)}` : ""}`
    : r.go?.lastEnded ? `none (last ${r.go.lastEnded.side} ended: ${String(r.go.lastEnded.reason).replace(/_/g, " ").toLowerCase()})` : "none";

  // 7) the AI next to the code
  const ai = aiCall && aiCall.schema ? aiCall : null;
  const aiFresh = ai && Number.isFinite(ai.asOfMs) && Number.isFinite(nowMs) ? nowMs - ai.asOfMs <= 30 * 60000 : false;
  const aiLine = !ai ? "no AI call yet (it calls at zones, every 10m close)"
    : `AI: ${ai.aiCall} · code: ${ai.codeCall} · ${ai.agree ? "agree" : "DISAGREE"}${ai.read?.confidence ? ` · ${ai.read.confidence.toLowerCase()} confidence` : ""}${aiFresh ? "" : ` · from ${azT(ai.asOfMs) ?? "?"} AZ`}`;

  const facts = [
    { label: "Call", value: go ? `GO ${go.side}` : "WAIT" },
    { label: "ES Master line (30m)", value: line?.ok ? `${line.color} (${pts(line.reading)}) — ${strategy2 ? "Strategy 2" : "Strategy 1"}` : "not known yet: no new trade" },
    { label: "Indexes (30m)", value: f.indexes?.ok ? `${f.indexes.bull} bullish · ${f.indexes.bear} bearish of ${f.indexes.total} (${f.indexes.need} would agree; written down, does not block)` : "not known yet (does not block)" },
    { label: "Engine 22", value: killed ? `KILLED — ${e22Line}` : e22Line },
    { label: "Zone", value: zoneLine },
    vsMid && { label: "Price vs midline", value: vsMid },
    { label: "GO", value: goBox },
    { label: "AI vs code", value: aiLine },
    ai?.read?.reason && { label: "AI says", value: ai.read.reason, wide: true },
  ].filter(Boolean);
  const noCandles = (r.health ?? []).some((x) => x === "NO_10M_CANDLES" || x === "STALE_10M_CANDLES");
  const chipText = r.healthy !== true ? (noCandles ? "MARKET CLOSED" : null) : go ? `GO ${go.side} · ${r.entryOk ? "entry OK" : "entry not now"}` : strategy2 ? "Strategy 2's turn" : f.negotiating ? "Back and forth" : null;
  return section({
    key: "reaction", sourceEngine: "Engine 3 (v8)", sourcePath: path, nowMs, status, state: go ? `GO_${go.side}` : "NEUTRAL",
    label, plainEnglish: plain, waitingFor: go || r.healthy !== true ? null : strategy2 ? "The 30-minute ES Master line to turn yellow." : f.afterTrade?.state === "WAITING" ? "Price to come within 10 points of the midline (a trade just closed)." : "A 10-minute close on the right side of the midline and the 10 EMA, the way Submicro is going.",
    facts, sourceTimestamp: r.asOf ?? null,
    details: {
      zone: z ? `${pts(z.low)}–${pts(z.high)}, midline ${pts(z.midline)}` : null,
      price: price === null ? null : pts(price),
      allowedCalls: (r.allowedCalls ?? []).join(", ") || "WAIT",
      trend1h: f.trend?.ok ? `EMA${f.trend.len} ${pts(f.trend.ema)} — last 1h close ${pts(f.trend.last1hClose)} ${String(f.trend.side).toLowerCase()}` : "not ready",
      visit: r.identity?.visitId ?? null, setupStart: f.setupStart ? `${azT(Date.parse(f.setupStart))} AZ` : null,
      contract: r.identity?.contract ?? null, dataTime: r.lastCompleted10mCloseUtc ?? null,
      health: r.healthy === true ? "ok" : (r.health ?? []).join(", "),
    },
    extra: { ...extra, chipText, cage, ai: ai ? { call: ai.aiCall, code: ai.codeCall, agree: ai.agree, confidence: ai.read?.confidence ?? null, reason: ai.read?.reason ?? null, asOf: ai.asOf ?? null } : null },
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
    { step: 2, label: "The last 10-minute candle closed inside the zone", done: at?.pass === true, source: "Engine 3 v8" },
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
