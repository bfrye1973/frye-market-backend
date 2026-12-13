// Trader View — Engine 3 v7 / Engine 4 v8 / Engine 6 v7-gate cards (display only).
//
// Used only while Engine 3 v7 is LIVE (ENGINE3_V7_LIVE_ENABLED=yes: Engine 6 published
// permission.paper.engine3Source "v7", or the v7 live gate is on the snapshot).
// Every value is read from what the engines already published:
//   confluence.context.reaction.engine3V7        Engine 3 v7 record
//   confluence.context.reaction.engine3V7LiveGate  Engine 6 v7 gate
//   confluence.context.volume.engine4V8          Engine 4 v8 record
//   permission.paper (engine3V7Live, blockers)   Engine 6 PAPER decision
// Nothing here evaluates a rule, decides, or creates permission. Codes are only
// translated into trader words; the raw codes stay under "Show details".

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null));
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
const pts = (v) => (v == null ? "—" : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const up = (v) => (typeof v === "string" ? v.toUpperCase() : null);
const isDir = (d) => d === "LONG" || d === "SHORT";
const lower = (s) => String(s ?? "").toLowerCase();
const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : s);
// Arizona has no daylight saving: UTC-7 all year.
const hhmmAz = (msOrIso) => {
  const t = typeof msOrIso === "number" ? msOrIso : Date.parse(msOrIso ?? "");
  if (!Number.isFinite(t)) return null;
  const d = new Date(t - 7 * 3600e3);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
const relX = (v) => (num(v) == null ? null : `${Math.round(num(v) * 10) / 10}× normal`);

// ---------- which Engine 3 is live ----------
/** "Engine 3 (new)" while the new Engine 3 drives Engine 6 (Dec 11), else "Engine 3 v7". Display only. */
const e3Name = (node) => (node?.permission?.paper?.engine3Source === "next" || node?.confluence?.context?.reaction?.engine3V7LiveGate?.engine3Source === "next" ? "Engine 3 (new)" : "Engine 3 v7");

export function isEngine3V7Live(node) {
  const paper = node?.permission?.paper;
  if (paper?.engine3Source === "v7" && paper?.engine3V7Live && typeof paper.engine3V7Live === "object") return true;
  const gate = node?.confluence?.context?.reaction?.engine3V7LiveGate;
  return Boolean(gate && typeof gate === "object" && gate.engine3Source === "v7");
}

// ---------- blocker codes -> trader words ----------
// Order = which reason is "the main one" (first match wins).
export const BLOCKER_WORDS = [
  ["ENGINE3_V7_PRICE_FEED_MISMATCH", "price feed mismatch (snapshot price disagrees with the 1-minute bars)"],
  ["ENGINE3_V7_PRICE_FEED_UNCHECKED", "price not checked (no fresh 1-minute bar)"],
  ["ENGINE3_V7_NO_AS_OF_PRICE", "no current price"],
  ["ENGINE3_V7_MISSING", "Engine 3 has no read this cycle"],
  ["ENGINE3_V7_ERROR", "Engine 3 error"],
  ["ENGINE3_V7_UNHEALTHY", "Engine 3 health check failed"],
  ["ENGINE3_V7_STALE", "Engine 3 read is old"],
  ["ENGINE3_V7_LIVE_GATE_MISSING", "Engine 6 gate missing"],
  ["ENGINE3_V7_LIVE_GATE_ERROR", "Engine 6 gate error"],
  ["ENGINE3_V7_LIVE_PERMISSION_ERROR", "Engine 6 gate error"],
  ["ENGINE3_V7_PRICE_NOT_IN_ZONE_OR_BAND", "price not in zone"],
  ["ENGINE3_V7_NO_DIRECTION", "Engine 3 has no LONG/SHORT call"],
  ["ENGINE3_V7_HELD_LESS_THAN_2_CYCLES", "call not held 2 cycles yet"],
  ["ENGINE3_V7_ENTRY_NOT_OK", "Engine 3 entry not OK"],
  ["ENGINE4_V8_OPPOSITE_CONFIRMED", "volume confirms the other side"],
  ["ENGINE4_DIRECTION_NOT_V7_DIRECTION", "volume side does not match Engine 3"],
  ["ENGINE4_V8_MISSING", "Engine 4 has no read"],
  ["ENGINE4_V8_UNHEALTHY", "Engine 4 health check failed"],
  ["ENGINE4_V8_STALE", "Engine 4 read is old"],
  ["ENGINE4_V8_CONFIRM_ERROR", "Engine 4 error"],
  ["ENGINE4_V8_VISIT_NOT_V7_VISIT", "Engine 4 and Engine 3 are on different zone visits"],
  ["ENGINE4_V8_NOT_CONFIRMED", "Engine 4 not confirmed"],
  ["ENGINE4_V7_LIVE_NOT_CONFIRMED", "Engine 4 not confirmed"],
  ["ENGINE4_V2_ADVERSE_SINCE_V7_CALL_INTERIM", "volume pushed against the call since it was made"],
  ["ENGINE4_ADVERSE_SCAN_NO_CALL_EVIDENCE", "volume check since the call not possible"],
  ["ENGINE4_ADVERSE_SCAN_INCOMPLETE", "volume check since the call incomplete (missing bars)"],
  ["ENGINE26_NOT_AUTHORIZING_ENGINE3", "Engine 26 is not authorizing this zone"],
  ["ENGINE3_V7_ZONE_NOT_ENGINE26_ZONE", "Engine 3 zone is not Engine 26's zone"],
  ["ENGINE3_V7_CANDIDATE_NOT_ENGINE26_CANDIDATE", "Engine 26 setup changed"],
  ["ENGINE3_V7_CALL_MADE_UNDER_OTHER_CANDIDATE", "call was made on an earlier Engine 26 setup"],
  ["ENGINE26A_CANDIDATE_MISSING", "no Engine 26 setup"],
  ["SETUP_CLASS_MISMATCH", "not a Strategy 1 zone setup"],
  ["IDENTITY_SETUP_KEY_MISMATCH", "not a Strategy 1 zone setup"],
  ["CANDIDATE_IDENTITY_VERSION_INCOMPATIBLE", "Engine 26 setup is an old version"],
  ["CANDIDATE_INVALIDATED", "setup invalidated"],
  ["LOCATION_INVALIDATED", "zone invalidated"],
  ["PAPER_TARGET_PATH_MISSING_OR_TOO_SMALL", "target under 8 points"],
  ["ENGINE6_NOT_STRATEGY1_FAST_LANE", "not the Strategy 1 lane"],
];
const WORDS = new Map(BLOCKER_WORDS);
const RANK = new Map(BLOCKER_WORDS.map(([c], i) => [c, i]));

export function blockerWord(code) {
  const c = String(code ?? "");
  if (WORDS.has(c)) return WORDS.get(c);
  return lower(c.replace(/^ENGINE(\d+)_V\d+_/, "Engine $1 ").replace(/_/g, " "));
}

/** Translate + de-duplicate + order: [{code, text}], main reason first. */
export function plainBlockers(codes) {
  const list = (Array.isArray(codes) ? codes : []).map(String).filter(Boolean);
  const sorted = [...new Set(list)].sort((a, b) => (RANK.get(a) ?? 999) - (RANK.get(b) ?? 999));
  const seen = new Set();
  const out = [];
  for (const code of sorted) {
    const text = blockerWord(code);
    if (seen.has(text)) continue;
    seen.add(text);
    out.push({ code, text });
  }
  return out;
}

// ---------- Engine 3 v7 helpers ----------
const SUBTYPE_WORDS = {
  MIDLINE_HOLD: "midline hold",
  MIDLINE_10M_BREAK_HELD: "held 10m break of the midline",
  SWEEP_MIDLINE_HOLD: "sweep, then midline hold",
  MIDLINE_BIAS_DEFENSE: "midline defended by the same side",
  EDGE_HOLD: "zone edge hold",
  REPEATED_DEFENSE: "repeated defense of a level",
  WAVE_END_REJECTION: "wave-end rejection",
  FIB_BAND_RECLAIM: "fib band reclaim",
};
export const pathLabel = (v7) => {
  if (!v7?.path) return null;
  const w = SUBTYPE_WORDS[v7.subtype] ?? (v7.subtype ? lower(String(v7.subtype).replace(/_/g, " ")) : null);
  return `Path ${v7.path}${w ? ` — ${w}` : ""}`;
};

/** Who holds the midline, from v7's published midline evidence and session zone memory. */
export function midlineHolder(v7) {
  const m = v7?.evidence?.midline ?? null;
  const mem = v7?.zone?.memory?.["10m|MIDLINE"] ?? null;
  const owner = m?.owner ?? {};
  if (owner.LONG || owner.SHORT) {
    const o = owner.LONG ?? owner.SHORT;
    const who = owner.LONG ? "Buyers" : "Sellers";
    const how = o.source === "HELD_10M_BREAK" ? "held 10m break" : o.heldPullbacks ? `${o.heldPullbacks} held pullbacks` : "holding";
    return { side: owner.LONG ? "BUYERS" : "SELLERS", text: `${who} own the midline (${how})`, short: `${who} (${how})` };
  }
  if (m?.bias?.side) {
    const who = m.bias.side === "SELLERS" ? "Sellers" : "Buyers";
    const n = num(m.bias.tests) ?? (m.bias.side === "SELLERS" ? num(mem?.defendedBySellers) : num(mem?.defendedByBuyers));
    const times = n ? `${n} 10m defense${n === 1 ? "" : "s"}` : "10m defenses";
    return { side: m.bias.side, text: `${who} hold the midline (${times})`, short: `${who} (${times})` };
  }
  if (m?.contested || m?.chop5m) return { side: null, text: "Midline contested — two-way trade", short: "Contested (two-way)" };
  if (mem && (num(mem.defendedBySellers) || num(mem.defendedByBuyers))) {
    const s = num(mem.defendedBySellers) ?? 0, b = num(mem.defendedByBuyers) ?? 0;
    return { side: null, text: `No side owns the midline yet (sellers ${s}, buyers ${b} defenses)`, short: `No owner (S ${s} / B ${b})` };
  }
  return { side: null, text: null, short: "No owner yet" };
}

/** Distance numbers in points (positive = price above). */
export function zoneDistances(price, zone) {
  const p = num(price), lo = num(zone?.low), hi = num(zone?.high), mid = num(zone?.midline) ?? (lo != null && hi != null ? (lo + hi) / 2 : null);
  if (p == null || lo == null || hi == null) return null;
  const toMid = r2(p - mid);
  let where, edgeText;
  if (p > hi) { where = "ABOVE"; edgeText = `${pts(r2(p - hi))} pts above the top`; }
  else if (p < lo) { where = "BELOW"; edgeText = `${pts(r2(lo - p))} pts below the bottom`; }
  else { where = "INSIDE"; edgeText = `${pts(r2(hi - p))} to top · ${pts(r2(p - lo))} to bottom`; }
  const midText = toMid === 0 ? "at the midline" : `${pts(Math.abs(toMid))} pts ${toMid > 0 ? "above" : "below"}`;
  return { where, toMid, midText, edgeText, midline: r2(mid) };
}

const submicroLineV7 = (e22) => {
  if (!e22) return null;
  if (!e22.available) return `Not read (${lower(String(e22.reason ?? "unavailable").replace(/_/g, " "))})`;
  const parts = [e22.wave ? `wave ${e22.wave}` : null, e22.phase ? lower(e22.phase) : null, e22.trendDirection ? `trend ${lower(e22.trendDirection)}` : null,
    num(e22.waveEnd?.price) != null ? `wave end ${pts(num(e22.waveEnd.price))}` : null].filter(Boolean);
  return parts.length ? cap(parts.join(", ")) : "Read, no wave detail";
};
// R5/R6: when v7 publishes its read order (`context`), the Submicro box shows what v7 actually read first: the
// Engine 22 card summary when Engine 22 publishes one, else v7's own line 1 ("Submicro W2 DOWN developing from ...").
const submicroLineContext = (v7) => {
  const src = Array.isArray(v7?.context?.sources) ? v7.context.sources.find((x) => x?.source === "ENGINE22_SUBMICRO") : null;
  if (!src) return null;
  if (!src.read) return `Not read (${lower(String(src.reasonIfNot ?? "unavailable").replace(/_/g, " "))})`;
  const summary = v7.engine22?.submicroCard?.summary;
  return typeof summary === "string" && summary.trim() ? summary.trim() : src.text ?? null;
};
const submicroLineV8 = (s) => {
  if (!s) return null;
  if (!s.available) return `Not read (${lower(String(s.reason ?? "unavailable").replace(/_/g, " "))})`;
  const parts = [s.wave ? `wave ${s.wave}` : null, s.phase ? lower(s.phase) : null,
    s.waveEndNearZone ? `wave end at this zone${num(s.waveEndPrice) != null ? ` (${pts(num(s.waveEndPrice))})` : ""}` : null,
    s.expectedNextSide ? `next: ${lower(s.expectedNextSide)}` : null].filter(Boolean);
  return parts.length ? cap(parts.join(", ")) : "Read, no wave detail";
};

function priceNotes(v7) {
  const out = [];
  const w = Array.isArray(v7?.warnings) ? v7.warnings : [];
  const n = Array.isArray(v7?.priceNotes) ? v7.priceNotes : [];
  if (w.includes("NO_AS_OF_PRICE") || (v7 && num(v7.location?.price) == null)) out.push({ code: "NO_AS_OF_PRICE", text: "No current price — Engine 3 cannot read the zone." });
  if (w.includes("PRICE_FEED_MISMATCH") || v7?.location?.priceFeedMismatch) out.push({ code: "PRICE_FEED_MISMATCH", text: "Price feed mismatch: the snapshot price disagreed with the 1-minute bars; Engine 3 used the bar price. No trade on this price." });
  if (n.includes("PRICE_FEED_UNCHECKED")) out.push({ code: "PRICE_FEED_UNCHECKED", text: "Price not checked: no fresh 1-minute bar to check it against. No trade on this price." });
  return out;
}

/** The Engine 3 plan levels when there is a call (info only; Engine 6 decides, Engines 8/9 manage). */
function planOf(v7) {
  if (!isDir(v7?.direction)) return null;
  const e = v7.entry ?? {};
  const entry = num(e.ownerRuleEntry?.entryPrice) ?? num(e.scoring?.entryPrice);
  const stop = num(e.stop);
  const target = num(v7.firstTarget) ?? num(e.room?.target);
  if (entry == null && stop == null && target == null) return null;
  return { entry, stop, firstTarget: target, entryRule: e.ownerRuleEntry?.status ?? null,
    text: `Entry ${pts(entry)} · stop ${pts(stop)} · 1st target ${pts(target)}` };
}

/** Rule 17 room (owner Dec 7 2026, Engine 3 PR #671): both R values and the room check mode (info; null when no R is known).
 *  Records without `entry.room.midlineToMidline` (before #671) show only the current-price R. */
const ROOM_MODE_WORDS = { CURRENT: "room check from price", MIDLINE: "room check midline to midline", OFF: "room check off (zone to zone)" };
function roomLineOf(v7) {
  const r = v7?.entry?.room;
  const cur = num(r?.roomR), mid = num(r?.midlineToMidline?.roomR);
  if (cur == null && mid == null) return null;
  const f = (x) => (x == null ? "—" : `${Math.round(x * 100) / 100}R`);
  const mode = r?.midlineToMidline?.mode;
  const parts = [`${f(cur)} from price`];
  if (r?.midlineToMidline && typeof r.midlineToMidline === "object") parts.push(`${f(mid)} midline→midline`);
  if (ROOM_MODE_WORDS[mode]) parts.push(ROOM_MODE_WORDS[mode]);
  return parts.join(" · ");
}

/**
 * Engine 3 v7 card. `section` is the Trader View section factory from buildTraderView.
 * `oldEngine3` is the v5 card (kept behind "Show old Engine 3").
 */
export function buildReactionV7({ node, section, nowMs, oldEngine3 = null }) {
  const reaction = node?.confluence?.context?.reaction ?? {};
  const v7 = reaction.engine3V7 ?? null;
  const live = node?.permission?.paper?.engine3V7Live ?? null;
  const path = "strategies.intraday_scalp@10m.confluence.context.reaction.engine3V7";
  const old = oldEngine3 ? { label: oldEngine3.label, plainEnglish: oldEngine3.plainEnglish, facts: oldEngine3.facts, status: oldEngine3.status,
    state: oldEngine3.state, note: "Engine 3 v5 — no longer used for trades while v7 is live. Shown for comparison only." } : null;
  if (!v7 || typeof v7 !== "object") {
    return section({
      key: "reaction", sourceEngine: "Engine 3 v7", sourcePath: path, nowMs,
      status: "BLOCKED", state: "V7_MISSING", label: "No Engine 3 read",
      plainEnglish: "Engine 3 v7 is live but published no read this cycle — no trade can be approved.",
      facts: [{ label: "Engine 3", value: "v7 (live) — read missing" }],
      details: { engine3Source: "v7", live },
      extra: { engine3Version: "v7", oldEngine3: old, explain: oldEngine3?.explain ?? null },
    });
  }
  const dir = up(v7.direction) || "WAIT";
  const call = isDir(dir);
  const grade = v7.grade && v7.grade !== "none" ? v7.grade : null;
  const entryOk = v7.entryOk === "yes";
  const loc = v7.location ?? {};
  const price = num(loc.price);
  const zone = loc.zone ?? null;
  const dist = zoneDistances(price, zone);
  const mh = midlineHolder(v7);
  const notes = priceNotes(v7);
  const entryBlockers = Array.isArray(v7.entry?.blockers) ? v7.entry.blockers : [];
  const mainEntryBlock = entryBlockers[0]?.text ?? null;
  const watch = v7.watch && v7.watch.state && v7.watch.state !== "NONE" ? v7.watch : null;
  const siren = watch ? `${watch.strength === "SIREN" ? "Siren" : "Watch"}: ${watch.text ?? `${watch.side} forming`}` : null;
  const held = num(v7.heldCycles) ?? 0;
  const plan = entryOk || call ? planOf(v7) : null;
  const pl = pathLabel(v7);
  const roomLine = roomLineOf(v7);
  const unhealthy = v7.ok !== true || v7.error || v7.health?.ok === false;

  let status, label, plain;
  if (notes.length || unhealthy) {
    status = "BLOCKED";
    label = call ? `${dir}${grade ? ` · ${grade}` : ""} — price problem` : "Price problem";
    plain = unhealthy && !notes.length ? "Engine 3 health check failed — no trade on this read." : notes[0].text;
  } else if (call && entryOk) {
    status = "READY";
    label = `${dir}${grade ? ` · grade ${grade}` : ""} · entry OK`;
    const v8 = node?.confluence?.context?.volume?.engine4V8;
    const volOk = v8?.side && v8.side === (dir === "LONG" ? "BUYERS" : "SELLERS");
    plain = `${mh.text ? `${mh.text} — ` : ""}${dir}, grade ${grade ?? "—"}, entry OK${volOk ? ", volume backs it" : ", waiting for volume"}.`;
  } else if (call) {
    status = "WAITING";
    label = `${dir}${grade ? ` · grade ${grade}` : ""} · no entry yet`;
    plain = `${mh.text ? `${mh.text} — ` : ""}${dir}, grade ${grade ?? "—"}, no entry yet: ${mainEntryBlock ?? "entry checks not met"}.`;
  } else if (watch) {
    status = "WAITING";
    label = `No call · ${watch.side ?? ""} forming`.trim();
    plain = `No call yet. ${siren}.`;
  } else {
    status = "WAITING";
    label = dir === "NEUTRAL" ? "Neutral — no call" : "Waiting — no call";
    const why = typeof v7.reason === "string" ? v7.reason.replace(/^[A-Za-z ]+:\s*/, "") : null;
    plain = `No call. ${mh.text ? `${mh.text}. ` : ""}${why ? cap(why) : ""}`.trim();
  }
  if (!/[.!]$/.test(plain)) plain += ".";

  const facts = [
    { label: "Entry OK", value: entryOk ? "Yes" : `No${mainEntryBlock && call ? ` — ${mainEntryBlock}` : ""}` },
    { label: "Price", value: price == null ? "—" : pts(price) },
    zone && { label: "Zone", value: `${pts(num(zone.low))}–${pts(num(zone.high))} · mid ${pts(num(zone.midline))}` },
    dist && { label: "To midline", value: dist.midText },
    dist && { label: "To zone edge", value: dist.edgeText },
    { label: "Midline", value: mh.short },
    siren && call && { label: "Siren", value: siren.replace(/^(Siren|Watch): /, "") },
    plan && { label: "Plan (info)", value: plan.text },
    call && roomLine && { label: "Room", value: roomLine },
    call && { label: "Held", value: `${held} cycle${held === 1 ? "" : "s"}` },
    pl && { label: "Path", value: pl },
    { label: "Submicro", value: submicroLineContext(v7) ?? submicroLineV7(v7.engine22) ?? "—" },
  ];
  // R5/R6: "What Engine 3 looked at" (the 5 read-order lines, in order), shown on the card.
  const lookedAt = Array.isArray(v7.context?.lookedAt) ? v7.context.lookedAt.filter((x) => typeof x === "string").slice(0, 5) : null;

  return section({
    key: "reaction", sourceEngine: "Engine 3 v7", sourcePath: path, nowMs,
    status, state: dir, label, plainEnglish: plain,
    waitingFor: status === "READY" ? null : call ? (mainEntryBlock ? cap(mainEntryBlock) + "." : null) : null,
    facts,
    sourceTimestamp: v7.evaluatedAt ?? null,
    details: {
      engine3Source: "v7 (live)",
      reason: v7.reason ?? null,
      decidedBy: v7.decidedBy ?? null,
      version: v7.version ?? null,
      revision: v7.revision ?? null,
      bufferSide: v7.visit?.bufferSide ?? null,
      approachSide: v7.visit?.approachSide ?? loc.approachSide ?? null,
      priceInZoneOrBand: loc.priceInZoneOrBand ?? null,
      priceSource: loc.priceSource ?? null,
      priceFeedCheck: loc.priceFeedCheck ?? null,
      priceNotes: notes.map((x) => x.code),
      zoneId: loc.zoneId ?? null,
      visitId: v7.visit?.visitId ?? null,
      subtype: v7.subtype ?? null,
      entryBlockers: entryBlockers.map((b) => ({ code: b.code, text: b.text, rule: b.rule ?? null })),
      watch: watch ? { state: watch.state, strength: watch.strength, level: watch.level, levelPrice: watch.levelPrice, tests: watch.tests, text: watch.text } : null,
      // R5 (owner §11): "What Engine 3 looked at", in the owner's read order (backend field only; Frontend later, preview first).
      ...(v7.context && Array.isArray(v7.context.sources) ? { lookedAt: v7.context.sources.map((x) => ({ step: x.step, source: x.source, read: x.read === true,
        text: x.text ?? null, reasonIfNot: x.reasonIfNot ?? null })), confluence: v7.context.confluence?.text ?? null, confluenceState: v7.context.confluence?.state ?? null } : {}),
      midline: { holder: mh.text, bias: v7.evidence?.midline?.bias ?? null, contested: v7.evidence?.midline?.contested ?? null, chop5m: v7.evidence?.midline?.chop5m ?? null },
      plan,
      ...(roomLine ? { room: { text: roomLine, roomR: v7.entry?.room?.roomR ?? null, midlineToMidline: v7.entry?.room?.midlineToMidline ?? null,
        rule17Basis: v7.entry?.room?.rule17Basis ?? null } } : {}),
      engine22: v7.engine22 ?? null,
      warnings: v7.warnings ?? [],
    },
    extra: {
      engine3Version: "v7",
      v7: { direction: dir, grade, entryOk, heldCycles: held, path: v7.path ?? null, pathLabel: pl, siren, midline: mh, price, zone,
        bufferSide: v7.visit?.bufferSide ?? null, distances: dist, plan, priceNotes: notes, entryBlockers: entryBlockers.slice(0, 3).map((b) => b.text) },
      ...(lookedAt && lookedAt.length ? { lookedAt } : {}),
      oldEngine3: old,
      explain: oldEngine3?.explain ?? null,
    },
  });
}

// ---------- Engine 4 v8 ----------
const READ_WORDS = (read) => {
  const r = String(read ?? "");
  let m;
  if ((m = r.match(/^TRAP_FOR_(BUYERS|SELLERS)$/))) return `Trap → ${lower(m[1])}`;
  if ((m = r.match(/^ABSORPTION_(BUYERS|SELLERS)$/))) return `Absorption for ${lower(m[1])}`;
  if ((m = r.match(/^NOT_AGAINST_(BUYERS|SELLERS)$/))) return `Not against ${lower(m[1])}`;
  if ((m = r.match(/^(BUYERS|SELLERS)_(CONFIRMED|DEVELOPING)$/))) return `${cap(lower(m[1]))} ${lower(m[2])}`;
  if (r === "TWO_SIDED") return "Two-sided";
  if (r === "FADED") return "Faded";
  if (r === "WATCHING") return "Watching";
  if (r === "OFF") return "Off (not at a zone)";
  return r ? cap(lower(r.replace(/_/g, " "))) : "—";
};
const barText = (b) => (b ? `${hhmmAz(b.startMs) ?? "?"} ${lower(b.side ?? "")} ${relX(b.relVol ?? b.relVol20) ?? "relVol n/a"}`.replace(/\s+/g, " ").trim() : null);

export function buildParticipationV8({ node, section, nowMs, legacy = null }) {
  const v8 = node?.confluence?.context?.volume?.engine4V8 ?? null;
  const v7 = node?.confluence?.context?.reaction?.engine3V7 ?? null;
  const path = "strategies.intraday_scalp@10m.confluence.context.volume.engine4V8";
  const legacyView = legacy ? { label: legacy.label, plainEnglish: legacy.plainEnglish, facts: legacy.facts, note: `Old Engine 4 — not used for trades while ${e3Name(node)} is live.` } : null;
  if (!v8 || typeof v8 !== "object") {
    return section({ key: "participation", sourceEngine: "Engine 4 v8", sourcePath: path, nowMs,
      status: "BLOCKED", state: "V8_MISSING", label: "No Engine 4 read",
      plainEnglish: "Engine 4 v8 published no read this cycle — volume cannot confirm, so no trade.",
      facts: [{ label: "Engine 4", value: "v8 — read missing" }], extra: { engine4Version: "v8", oldEngine4: legacyView } });
  }
  const state = up(v8.state) || "UNKNOWN";
  const side = v8.side ?? null;                // CONFIRMED side only
  const devSide = v8.developingSide ?? null;
  const v7Dir = up(v7?.direction);
  const v7Side = v7Dir === "LONG" ? "BUYERS" : v7Dir === "SHORT" ? "SELLERS" : null;
  const b1 = barText(v8.bar1), b2 = barText(v8.bar2);
  const named = v8.named ?? {};
  const flags = [named.weakBreak && "Weak break", named.climax && "Climax"].filter(Boolean);
  const readWord = READ_WORDS(v8.read);
  const notUsable = typeof v8.reason === "string" && v8.reason.includes("[not usable");
  const unhealthy = v8.ok !== true || v8.health?.ok === false;

  let status, label, plain;
  if (unhealthy) { status = "BLOCKED"; label = "Engine 4 health problem"; plain = "Engine 4 health check failed — volume cannot confirm."; }
  else if (side) {
    // Engine 4's own GO: volume only. Engine 3 is shown in its own fact row, never part of this read.
    status = "READY";
    label = `${cap(lower(side))} confirmed`;
    plain = `${cap(lower(side))}' volume confirmed on 2 completed 5m bars in a row (${[relX(v8.bar1?.relVol ?? v8.bar1?.relVol20), relX(v8.bar2?.relVol ?? v8.bar2?.relVol20)].filter(Boolean).join(", ") || "relVol n/a"}).`;
  } else if (state.endsWith("_DEVELOPING")) {
    status = "WAITING";
    label = `${cap(lower(devSide))} developing`;
    plain = `${cap(lower(devSide))}' volume on 1 bar (${relX(v8.bar1?.relVol ?? v8.bar1?.relVol20) ?? "relVol n/a"}) — waiting for the next completed 5m bar.`;
  } else if (state === "TWO_SIDED") { status = "WAITING"; label = "Two-sided volume"; plain = "Heavy volume on both sides — no side yet."; }
  else if (state === "FADED") { status = "WAITING"; label = "Volume faded"; plain = "Volume went quiet after confirming — no side now."; }
  else if (state === "OFF") { status = "WAITING"; label = "Not at a zone"; plain = "Engine 4 reads volume only at an Engine 26 zone."; }
  else { status = "WAITING"; label = "No volume side yet"; plain = "At the zone — no side has a heavy-volume 5m bar building right now."; }
  if (!side && /^(TRAP|ABSORPTION|NOT_AGAINST)/.test(String(v8.read ?? ""))) plain += ` Early read: ${readWord}.`;
  if (notUsable) { status = "BLOCKED"; plain += " Not usable this cycle (old bars or no price)."; }

  // Owner Dec 11: show the volume reads bar by bar and how far each side is from Engine 4's GO.
  const recent = Array.isArray(v8.recentBars) ? v8.recentBars : [];
  const howWords = (b) => (b.side ? "" : b.how === "CONFLICT" ? " (buyers and sellers tied)" : b.how === "SMALL_RANGE" ? " (bar too small)" : "");
  const barLine = (b) => `${b.side ? cap(lower(b.side)) : "No side"} · ${relX(b.relVol) ?? "volume n/a"}${howWords(b)} · ${b.qualifies ? "counts" : b.side ? "too light, doesn't count" : "doesn't count"}`;
  const runOf = (sideName) => {                    // completed qualifying bars in a row for this side, newest back
    let n = 0;
    for (let i = recent.length - 1; i >= 0; i--) {
      const b = recent.at(i), prev = recent.at(i + 1);
      if (!(b.qualifies && b.side === sideName)) break;
      if (prev && prev.startMs !== b.startMs + 300000) break;
      n++;
    }
    return Math.min(n, 2);
  };
  const progress = `Buyers ${runOf("BUYERS")}/2 · Sellers ${runOf("SELLERS")}/2`;
  // Engine 4's own GO only (volume, either side); Engine 3 stays in its own "vs Engine 3" row.
  const goLine = `Engine 4 GO = 2 completed 5m bars in a row on one side, each at normal volume or more. Now: ${progress}.`;
  const facts = [
    { label: "Volume side", value: side ? `${cap(lower(side))} · confirmed` : devSide ? `${cap(lower(devSide))} · developing` : READ_WORDS(state) },
    recent.length && { label: "Toward GO", value: progress },
    ...recent.slice(-4).reverse().map((b) => ({ label: `${hhmmAz(b.startMs) ?? "?"} bar`, value: barLine(b) })),
    { label: "Read", value: readWord + (flags.length ? ` · ${flags.join(", ")}` : "") },
    b1 && { label: "Bar 1", value: b1 },
    b2 && { label: "Bar 2", value: b2 },
    v7Side && { label: "vs Engine 3", value: side ? (side === v7Side ? `Matches ${v7Dir}` : `Against ${v7Dir}`) : `Waiting (${v7Dir})` },
    { label: "Submicro", value: submicroLineV8(v8.submicroContext) ?? "—" },
  ];
  return section({
    key: "participation", sourceEngine: "Engine 4 v8", sourcePath: path, nowMs,
    status, state: v8.read ?? state, label, plainEnglish: plain,
    waitingFor: status === "READY" || side ? null
      : state === "OFF" ? "Price to reach an Engine 26 zone."
      : state.endsWith("_DEVELOPING") ? `One more completed 5m bar on the ${lower(devSide)}' side at normal volume or more. ${goLine}`
      : state === "TWO_SIDED" ? `Sides are alternating bar by bar — the first side to win two bars in a row confirms. ${goLine}`
      : goLine,
    facts,
    sourceTimestamp: v8.evaluatedAt ?? null,
    details: {
      engine4Source: "v8 (live)",
      reason: v8.reason ?? null,
      state: v8.state ?? null, read: v8.read ?? null, readSide: v8.readSide ?? null,
      bar1: v8.bar1 ?? null, bar2: v8.bar2 ?? null, recentBars: recent,
      namedReads: Object.fromEntries(Object.entries(named).filter(([, v]) => v).map(([k, v]) => [k, v.text ?? null])),
      early: v8.early ?? null,
      visitId: v8.visitId ?? null,
      submicroContext: v8.submicroContext ?? null,
      warnings: v8.warnings ?? [],
    },
    extra: { engine4Version: "v8", v8: { state, side, developingSide: devSide, read: v8.read ?? null, readWords: readWord, bar1: v8.bar1 ?? null, bar2: v8.bar2 ?? null }, oldEngine4: legacyView },
  });
}

// ---------- Engine 6 under the v7 gate ----------
export function buildPermissionV7({ node, section, nowMs }) {
  const p = node?.permission ?? {};
  const paper = p.paper ?? {};
  const live = paper.engine3V7Live ?? null;
  const gate = node?.confluence?.context?.reaction?.engine3V7LiveGate ?? null;
  const path = "strategies.intraday_scalp@10m.permission.paper (engine3Source v7)";
  const codes = Array.isArray(paper.blockers) && paper.blockers.length ? paper.blockers : Array.isArray(gate?.blockers) ? gate.blockers : [];
  const approved = (live ? live.approved === true : gate?.approved === true) && paper.allowed !== false && codes.length === 0;
  const reasons = plainBlockers(codes);
  const dir = live?.direction ?? gate?.direction ?? null;
  const e4 = live?.engine4 ?? gate?.engine4 ?? null;
  const main = reasons[0]?.text ?? null;
  const plain = approved
    ? `Paper trade allowed — ${dir}. ${e3Name(node)} and Engine 4 v8 agree.`
    : `Stand down — ${main ?? "the setup is not complete"}.`;
  return {
    allowed: approved,
    decision: approved ? "FAST_INTRADAY_PAPER_ALLOW" : "PAPER_STAND_DOWN",
    sec: section({
      key: "permission", sourceEngine: e3Name(node) === "Engine 3 v7" ? "Engine 6 (v7 gate)" : "Engine 6", sourcePath: path, nowMs,
      status: approved ? "READY" : "BLOCKED", state: approved ? "PAPER_ALLOWED" : "STAND_DOWN",
      label: approved ? "Paper trade allowed" : "Stand down",
      plainEnglish: plain,
      waitingFor: approved ? null : reasons.length > 1 ? `${cap(reasons.slice(1, 4).map((r) => r.text).join("; "))}${reasons.length > 4 ? ` (+${reasons.length - 4} more in details)` : ""}.` : null,
      facts: [
        { label: "Decision", value: approved ? `Allowed · ${dir}` : "Stand down" },
        { label: "Engine 3", value: dir && isDir(up(dir)) ? `${up(dir)}${live?.grade ?? gate?.grade ? ` · ${live?.grade ?? gate?.grade}` : ""} · entry ${(live?.entryOk ?? gate?.entryOk) === "yes" ? "OK" : "not OK"}` : "No call" },
        { label: "Engine 4", value: e4?.confirmed ? `Confirmed · ${lower(e4.side ?? "")}`.trim() : e4?.side ? `${cap(lower(e4.side))} (not matching)` : "Not confirmed" },
      ],
      sourceTimestamp: p.asOf ?? null,
      details: {
        engine3Source: "v7",
        blockersInWords: reasons.map((r) => `${r.text} [${r.code}]`),
        blockerCodes: codes,
        healthWarnings: live?.healthWarnings ?? gate?.healthWarnings ?? [],
        gateVersion: live?.version ?? gate?.version ?? null,
        v5Diagnostic: live?.engine3V5Diagnostic ?? null,
      },
      extra: { gate: { approved, direction: dir, blockers: reasons } },
    }),
  };
}

/** Checklist steps 1-4 while v7 is live. */
export function checklistV7({ node, reactionSec, participationSec }) {
  const v7 = node?.confluence?.context?.reaction?.engine3V7 ?? null;
  const z = v7?.location?.zone ?? null;
  const zoneTxt = z && num(z.low) != null && num(z.high) != null ? `${pts(num(z.low))}–${pts(num(z.high))}` : null;
  const dir = up(v7?.direction);
  const E3 = e3Name(node);
  return [
    { step: 1, label: zoneTxt ? `Zone found (${zoneTxt})` : "Zone found", done: Boolean(zoneTxt), source: `Engine 26 → ${E3}` },
    { step: 2, label: "Price reaches the zone (or its buffer)", done: v7?.location?.priceInZoneOrBand === true, source: E3 },
    { step: 3, label: `Reaction confirms: ${E3}${isDir(dir) ? ` (${dir}${v7.grade && v7.grade !== "none" ? ` ${v7.grade}` : ""}, entry ${v7.entryOk === "yes" ? "OK" : "not OK"})` : ""}`, done: reactionSec?.status === "READY", source: E3 },
    // Step 4 is the agreement check Engine 6 makes: Engine 4's own GO on the same side as Engine 3's call.
    { step: 4, label: `Volume confirms the same side on 2 completed bars: Engine 4 v8${participationSec?.v8?.side ? ` (${lower(participationSec.v8.side)} confirmed)` : ""}`,
      done: participationSec?.status === "READY" && isDir(dir) && participationSec?.v8?.side === (dir === "LONG" ? "BUYERS" : "SELLERS"), source: "Engine 4 v8" },
  ];
}
