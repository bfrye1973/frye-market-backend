// Engine 22 status-change phone alerts (owner 12/08 18:55 AZ "start phone alerts"; WAVE_RULES.md P5, P6, P10, P14).
// One data-driven path: walk the published wave-read-inputs `fibLevels` object (every live degree card, whatever its name), find every
// element that carries a P5 / P6 / P14 status, and alert when a status CHANGES between consecutive settled closed 10m bars. No degree
// or scope names in this file: a new card or degree alerts with zero code change. Cards published with `live: false` (replaced /
// superseded) never alert. All changes of one bar = ONE phone message, most serious first. Anything the count gate already phoned
// (its own degreesChecked record) is left out. Last-seen state per element id is persisted; the first-ever load, a brand-new degree,
// a corrupt state file (one alert) and a long gap (one catch-up line) reseed silently. Never throws. Research only: never buy / sell.
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";

export const STATUS_CHANGE_KIND = "STATUS_CHANGE";
export const STATUS_STATE_SCHEMA = "engine22.statusChangeAlerts.v2";
export const BAR_MS = 10 * 60000;
export const SETTLE_MS = 60000; // a 10m close is final 60 s after the bar close (P10 finalisation): never read a bar earlier
export const NORMAL_TTL_MS = 2 * 3600000; // a queued normal-priority alert older than this is dropped (logged); high is never dropped by age
export const MAX_PENDING = 50;
export const MAX_MISSED_BARS = 3; // more missed bars than this = reseed + one catch-up line
export const MAX_QUEUED_BARS = 3; // a queued change older than this many closed bars is stale (e.g. Pushover was off): expired, never sent late
const MAX_DEPTH = 7;
const MSG_MAX = 900; // Pushover message limit is 1024

// Status vocabulary (P5 statuses, P6 wave-end states, P14 confirm, count-dead words). A status outside it is not tracked.
const LEVEL_REACHED = new Set(["TOUCHED", "HOLDING", "DEEP", "BROKEN_ON_CLOSE"]); // BROKEN_ON_CLOSE (#765): a retrace row closed through = level news, normal priority
const WICK = new Set(["BREACHED_BY_WICK"]);
const BROKEN = new Set(["BROKEN", "CROSSED", "COUNT_DEAD", "C_EXTENDING", "COUNT_VOID", "DEAD", "BELOW_W2_LOW", "LIVE_BELOW_W2_LOW", "BELOW_FLOOR", "KILLED"]);
const CONFIRM = new Set(["CLOSE_ABOVE_B_SEEN", "CONFIRMED"]);
const QUIET = new Set(["WATCH", "WATCHING", "NOT_YET", "CANDIDATE"]);
const WAVE_END = new Set(["CANDIDATE", "CONFIRMED", "KILLED", "NOT_DONE", "DEVELOPING"]);
// History copies of levels (kept for display) are not live elements.
const SKIP_KEY = /history|voided|invalid|hidden|^previous/i;
const TIME_KEYS = ["touchBarCloseUtc", "statusChangedAtUtc", "brokenAtUtc", "since", "fromAtUtc", "touchedAt", "observedAtUtc", "closeAboveUtc", "publishedAtUtc"];
// Only a completed 10m bar or the owner counts as closed evidence; every other source (live quote, snapshot range, previous
// snapshot, ...) is provisional and must still be there at the next settled bar.
const CLOSED_EVIDENCE = new Set(["ES_10M_COMPLETED_OHLC"]);

const num = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const p2 = x => (num(x) === null ? "?" : x.toFixed(2));
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
const hash = s => createHash("sha256").update(String(s)).digest("hex").slice(0, 12);
const barTag = ms => new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 13) + "Z";

// Class of an element's status: WAVE_END / CONFIRM / BROKEN / WICK / LEVEL / QUIET, or null (not tracked).
export function statusClass(key, status) {
  if (typeof status !== "string") return null;
  if (/^waveEnd$/i.test(key)) return WAVE_END.has(status) ? "WAVE_END" : null;
  if (CONFIRM.has(status)) return "CONFIRM";
  if (BROKEN.has(status)) return "BROKEN";
  if (WICK.has(status)) return "WICK";
  if (LEVEL_REACHED.has(status)) return "LEVEL";
  if (QUIET.has(status)) return "QUIET";
  return null;
}
// Seriousness (0 = most serious): line broken / count dead > wave end KILLED / NOT_DONE > confirm > wave end CANDIDATE / DEVELOPING >
// level reached > wick. High priority (ENGINE22_ALERT_PRIORITY): ranks 0-2 and any move into a wave-end CANDIDATE; a wave end going
// back to DEVELOPING (CANDIDATE -> DEVELOPING) is normal priority.
export function changeRank(c) {
  if (c.cls === "BROKEN") return 0;
  if (c.cls === "WAVE_END") return ["KILLED", "NOT_DONE"].includes(c.status) ? 1 : c.status === "CONFIRMED" ? 2 : 3;
  if (c.cls === "CONFIRM") return 2;
  return c.cls === "LEVEL" ? 4 : 5;
}
export function changeIsHigh(c) {
  const r = changeRank(c);
  if (r <= 2) return true;
  // Owner (via Navigator, 12/08): any move INTO CANDIDATE buzzes (from DEVELOPING, WATCH, NOT_DONE, a new rung / leg, or first
  // appearance on a live card); only CANDIDATE -> DEVELOPING (the low extends again) is normal priority.
  if (r === 3) return c.status === "CANDIDATE";
  return false;
}

// Stable id of a list item: key, ratio, price (+ a hash of its label / wave / mark, so two items at one price never collide), else a hash
// of its label + price (+ wave / mark names). Never its position.
const itemNames = x => [x.label ?? null, x.wave ?? null, x.mark ?? null];
const itemId = x => x.key != null ? String(x.key) : num(x.ratio) !== null ? `r${x.ratio}`
  : num(x.price) !== null ? `p${x.price}${itemNames(x).some(v => v !== null) ? `-${hash(JSON.stringify(itemNames(x)))}` : ""}`
  : `h${hash(JSON.stringify([x.label ?? null, x.price ?? null, x.wave ?? null, x.mark ?? null]))}`;
const closeTimeOf = n => {
  const s = Date.parse(n?.touchBarStartUtc ?? "");
  if (Number.isFinite(s)) return new Date(s + BAR_MS).toISOString(); // closed-bar touch: the bar CLOSE, never its start
  // A completed-10m-bar touch without its bar start: touchedAt is the bar start, so its close is touchedAt + 10 min.
  const tt = Date.parse(n?.touchedAt ?? "");
  if (n?.touchEvidenceType === "ES_10M_COMPLETED_OHLC" && Number.isFinite(tt)) return new Date(tt + BAR_MS).toISOString();
  return TIME_KEYS.map(k => n?.[k]).find(v => typeof v === "string" && Number.isFinite(Date.parse(v))) ?? null;
};

// Every status element of the live published degree cards. id = degree + path (+ stable item id for list items).
export function collectStatusElementsV1(fibLevels) {
  const out = [];
  if (!isObj(fibLevels)) return out;
  const walk = (node, degree, pathParts, key, depth) => {
    if (depth > MAX_DEPTH || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const x of node) if (isObj(x)) walk(x, degree, [...pathParts, `[${itemId(x)}]`], key, depth + 1);
      return;
    }
    const cls = statusClass(key, node.status);
    if (cls) {
      // Wave ends: the rung (level) and the leg identity are part of the state (a new rung / a re-anchored leg alerts again, P6).
      const sig = [node.status, cls === "WAVE_END" || node.level !== undefined ? node.level ?? "" : "", node.legId ?? ""].join("|");
      out.push({id: `${degree}:${pathParts.join(".")}`, degree, path: pathParts.join("."), key, status: node.status, cls, sig, time: closeTimeOf(node), node});
    }
    for (const [k, v] of Object.entries(node)) {
      if (SKIP_KEY.test(k) || v === null || typeof v !== "object") continue;
      walk(v, degree, [...pathParts, k], k, depth + 1);
    }
  };
  for (const [degree, card] of Object.entries(fibLevels)) if (isObj(card) && card.live !== false) walk(card, degree, [], degree, 0);
  return out;
}

const ownerMade = e => typeof e.node?.touchEvidenceType === "string" && /^OWNER/.test(e.node.touchEvidenceType);
const provisionalOnly = e => /^LIVE_/.test(e.status) ||
  (typeof e.node?.touchEvidenceType === "string" && !CLOSED_EVIDENCE.has(e.node.touchEvidenceType) && !ownerMade(e));
// What the count gate already phoned, from the gate's own record: per degree, the lines it fired (kill line / must hold, KILLED or a
// BROKEN must hold) and whether it killed the degree (covers a waveEnd KILLED). A change on one of those is left out of the message.
export function gatePhonedV1(countGate) {
  const out = new Map();
  for (const d of Array.isArray(countGate?.degreesChecked) ? countGate.degreesChecked : []) {
    if (!d || typeof d.degree !== "string") continue;
    const lines = new Set();
    if (d.state === "KILLED") [d.firedLine, d.killLine].forEach(x => { if (num(x) !== null) lines.add(x); });
    if (d.mustHold?.state === "BROKEN" && num(d.mustHold.price) !== null) lines.add(d.mustHold.price);
    if (lines.size || d.state === "KILLED") out.set(d.degree, {lines, killed: d.state === "KILLED"});
  }
  return out;
}
const isGatePhoned = (e, phoned) => {
  // P16 stand-down lines are watched only after the gate fired: a break of one (e.g. a reclaim of the fired line) is new news.
  if (e.node?.levelType === "STANDDOWN_WATCH") return false;
  const g = phoned.get(e.degree);
  if (!g) return false;
  if (e.cls === "WAVE_END" && e.status === "KILLED" && g.killed) return true;
  return e.cls === "BROKEN" && g.lines.has(num(e.node?.price) ?? num(e.node?.mustHold) ?? NaN);
};

// Changes between the last-seen state and now (one bar). Returns {changes, next}.
export function diffStatusV1({prev = null, elements = [], barCloseMs, countGate = null}) {
  const now = Object.fromEntries(elements.map(e => [e.id, e.sig]));
  const degrees = [...new Set(elements.map(e => e.degree))].sort();
  const next = {schema: STATUS_STATE_SCHEMA, lastBarCloseUtc: new Date(barCloseMs).toISOString(), degrees, elements: now};
  if (!prev || prev.schema !== STATUS_STATE_SCHEMA || !isObj(prev.elements)) return {seeded: true, changes: [], next};
  const prevBar = Date.parse(prev.lastBarCloseUtc ?? "");
  const known = new Set(Array.isArray(prev.degrees) ? prev.degrees : []);
  const phoned = gatePhonedV1(countGate);
  const provisional = {}, prevProv = isObj(prev.provisional) ? prev.provisional : {};
  const changes = [];
  for (const e of elements) {
    if (e.cls === "QUIET" || ownerMade(e) || isGatePhoned(e, phoned)) continue;
    const before = prev.elements[e.id];
    if (before === e.sig) continue;
    if (provisionalOnly(e) && prevProv[e.id] !== e.sig) {
      provisional[e.id] = e.sig;
      if (typeof before === "string") next.elements[e.id] = before; else delete next.elements[e.id];
      continue;
    }
    // #765: a row that turns BROKEN_ON_CLOSE on an older close (e.g. the six-box switch / deploy reading history) is seeded silently;
    // only a close after the last processed bar alerts.
    if (e.status === "BROKEN_ON_CLOSE" && !(Date.parse(e.node?.brokenOnClose?.closeUtc ?? e.node?.brokenAtUtc ?? "") > prevBar)) continue;
    let from;
    if (typeof before === "string") from = before.split("|")[0];
    else {
      // New element: a brand-new degree is seeded silently; on a known degree it alerts only if its own event time is after the
      // last processed bar (e.g. countVoid appearing on a close), never for elements published with an older or no time.
      if (!known.has(e.degree) || !(Date.parse(e.time ?? "") > prevBar)) continue;
      from = null;
    }
    changes.push({...e, from});
  }
  if (Object.keys(provisional).length) next.provisional = provisional;
  return {seeded: false, changes, next};
}

// ---------- message ----------
const firstClause = s => String(s).split(" — ")[0].trim();
const lineOf = (card, ...paths) => {
  for (const p of paths) {
    const v = p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), card);
    const n = num(v) ?? num(v?.price);
    if (n !== null) return n;
  }
  return null;
};
export function changeText(c) {
  const n = c.node, st = c.status;
  const listName = (c.path.match(/(?:^|\.)([A-Za-z]+)\.\[[^\]]*\]$/) ?? [])[1] ?? "";
  // P16 stand-down map (dead card): wick = flag, 10m close = break. Not a wave end.
  if (n?.levelType === "STANDDOWN_WATCH" && num(n.price) !== null) {
    // touchDir = direction of the event (after a break the line re-arms on the other side: a reclaim is a new break).
    const dir = n.touchDir === "above" || (!n.touchDir && n.side === "ABOVE") ? "above" : "below";
    const again = num(n.crossings) !== null && n.crossings >= 2 ? `, reclaim / cross #${n.crossings}` : "";
    if (st === "BROKEN") return `stand-down line ${n.label ?? ""} ${p2(n.price)}: 10m close ${num(n.touchClose) !== null ? `${p2(n.touchClose)} ` : ""}${dir} (break${again}, not a wave end)`.replace(/  +/g, " ");
    if (st === "BREACHED_BY_WICK") return `stand-down line ${n.label ?? ""} ${p2(n.price)} touched by wick (${dir === "above" ? "high" : "low"} ${p2(num(n.touchExtreme))}), close held (flag)`.replace(/  +/g, " ");
  }
  if (c.cls === "WAVE_END") {
    if (typeof n.label === "string" && n.label.trim()) return firstClause(n.label);
    const lv = n.level ? ` at ${n.level}${num(n.levelPrice) !== null ? ` (${p2(n.levelPrice)})` : ""}` : "";
    return `${n.wave ?? "wave"} end ${st}${num(n.price) !== null ? ` ${p2(n.price)}` : ""}${lv}`;
  }
  if (/\[[^\]]*\]$/.test(c.path) && num(n.price) !== null) {
    const what = `${listName && listName !== "levels" ? `${listName} ` : ""}${n.ratio ?? n.key ?? "level"} ${p2(n.price)}`;
    if (st === "BROKEN_ON_CLOSE") return `level ${what} broken on a 10m close${num(n.brokenOnClose?.close) !== null ? ` (${p2(n.brokenOnClose.close)})` : ""}`;
    return c.cls === "LEVEL" ? `level ${what} reached` : `level ${what} ${st.replace(/_/g, " ")} (count break)`;
  }
  if (/completionLevels$/.test(c.path)) {
    const lo = num(n.runningLow) !== null ? ` (low so far ${p2(n.runningLow)})` : "";
    const bz = n.bestZone ? `${p2(n.bestZone.high)}-${p2(n.bestZone.low)}` : "?";
    return {HOLDING: `holding above the best zone${lo}`, TOUCHED: `in the best zone ${bz}${lo}`, DEEP: `deep: below the best zone, still OK above must hold${lo}`,
      BREACHED_BY_WICK: `must hold ${p2(num(n.mustHold))} breached by wick, close held`, BROKEN: `10m close past must hold ${p2(num(n.mustHold))}: BROKEN`,
      CROSSED: `break level ${p2(num(n.break))} crossed on a 10m close (not a confirm)`}[st] ?? `completion ${st}`;
  }
  if (/mustHold$/i.test(c.key)) {
    if (st === "BREACHED_BY_WICK") return `must hold ${p2(n.price)} breached by wick${num(n.wickLow) !== null ? ` (low ${p2(n.wickLow)})` : ""}, close held`;
    if (st === "BROKEN") return `must hold ${p2(n.price)} BROKEN${num(n.brokenClose) !== null ? ` (10m close ${p2(n.brokenClose)})` : ""}`;
  }
  if (st === "CONFIRMED") return `${c.key} ${num(n.price) !== null ? `${p2(n.price)} ` : ""}CONFIRMED`;
  if (c.cls === "CONFIRM" && num(n.price) !== null)
    return `10m close${num(n.closeAboveClose) !== null ? ` ${p2(n.closeAboveClose)}` : ""} above ${p2(n.price)} (${c.key} line; owner confirms)`;
  if (/^abc/i.test(c.key) && st === "DEAD") return "A-B-C pattern DEAD (owner recounts)";
  if (typeof n.label === "string" && n.label.trim()) return firstClause(n.label);
  return `${c.path.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()} ${c.from ?? "new"} -> ${st}`;
}
const ctxText = card => {
  const must = lineOf(card, "completionLevels.mustHold", "w1MustHold", "mustHold");
  const kill = lineOf(card, "killRule", "kill", "hardLimit");
  const conf = lineOf(card, "completionLevels.confirmLine", "abcStatus.confirm", "confirmRule", "waveEnd.confirm");
  return [must !== null ? `must hold ${p2(must)}` : null, kill !== null ? `kill line ${p2(kill)}` : null,
    conf !== null ? `confirms on 10m close >${p2(conf)}` : null].filter(Boolean).join("; ");
};
// Compact, storable form of the changes (the queue keeps these so an older queued message can be rebuilt without the cards).
export function packChanges(changes, fibLevels = {}) {
  // The completion block repeats its must hold's wick / break: say it once (from the must-hold line itself, same degree).
  const mhDeg = new Set(changes.filter(c => /mustHold$/i.test(c.key) && (c.cls === "WICK" || c.cls === "BROKEN")).map(c => c.degree));
  const kept = changes.filter(c => !(mhDeg.has(c.degree) && /completionLevels$/.test(c.path) && ["BREACHED_BY_WICK", "BROKEN"].includes(c.status)))
    // The same point published twice (e.g. abc.c and abcStatus.c): one phrase, from the copy that carries a price.
    .filter((c, i, all) => !all.some((o, j) => j !== i && o.degree === c.degree && o.id.split(".").pop() === c.id.split(".").pop() && o.status === c.status
      && (num(o.node?.price) !== null && num(c.node?.price) === null || (num(o.node?.price) !== null) === (num(c.node?.price) !== null) && j < i)));
  return kept.map(c => ({id: c.id, degree: c.degree, cls: c.cls, from: c.from ?? null, to: c.status, rank: changeRank(c), high: changeIsHigh(c),
    text: changeText(c), ctx: ctxText(fibLevels?.[c.degree])}));
}
const HEAD = ["line broken", "wave end", "confirm line", "wave end", "level reached", "wick past a line"];
// One message for one bar: every degree's changes, most serious first, the top degree's lines at the end.
export function composeStatusAlert(packed) {
  const order = [...new Set(packed.map(c => c.degree))];
  const list = [...packed].sort((a, b) => a.rank - b.rank || order.indexOf(a.degree) - order.indexOf(b.degree));
  const top = list[0];
  let body = "ES Engine 22:", last = null;
  list.forEach((c, i) => { body += `${i ? ";" : ""} ${c.degree !== last ? `${cap(c.degree)} ` : ""}${c.text}`; last = c.degree; });
  body += ".";
  const many = order.length > 1;
  const ctx = top?.ctx ? ` ${many ? `${cap(top.degree)}: ${top.ctx}` : `${top.ctx.charAt(0).toUpperCase()}${top.ctx.slice(1)}`}.` : "";
  const tail = `${ctx} Research only.`;
  if (body.length + tail.length > MSG_MAX) body = `${body.slice(0, MSG_MAX - tail.length - 1)}…`;
  return {title: `Engine 22: ${cap(top?.degree ?? "")} ${HEAD[top?.rank] ?? "status change"}${many ? ` (+${order.length - 1} more)` : ""}`,
    message: `${body}${tail}`.replace(/\b(buy|sell)\b/gi, "-")};
}

// ---------- state ----------
const memoryState = new Map();
export function resetStatusChangeStateForTests() { memoryState.clear(); }
function readState(p) {
  if (typeof p !== "string" || !path.isAbsolute(p)) return {state: memoryState.get("state") ?? null};
  let raw;
  try { raw = fs.readFileSync(p, "utf8"); }
  catch (err) {
    if (err?.code === "ENOENT") return {state: null};
    let fp; try { const st = fs.statSync(p); fp = hash(`${st.mtimeMs}:${st.size}`); } catch { fp = "unreadable"; }
    return {state: null, corrupt: true, fingerprint: fp};
  }
  try {
    const doc = JSON.parse(raw);
    if (isObj(doc) && doc.schema === STATUS_STATE_SCHEMA && isObj(doc.elements)) return {state: doc};
  } catch {}
  return {state: null, corrupt: true, fingerprint: hash(raw)};
}
function writeState(p, st, say) {
  if (typeof p !== "string" || !path.isAbsolute(p)) { memoryState.set("state", st); return true; }
  try {
    fs.mkdirSync(path.dirname(p), {recursive: true});
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(st));
    fs.renameSync(tmp, p);
    return true;
  } catch (err) { say(`[engine22 status alerts] state write failed: ${err?.message || err}`); return false; }
}
const notice = (id, message, nowMs, bar) => ({id, kind: STATUS_CHANGE_KIND, barCloseUtc: bar, high: false, createdAtUtc: new Date(nowMs).toISOString(),
  changes: [], alert: {title: "Engine 22: alerts", message}});

// One step per snapshot (synchronous, so concurrent snapshot builds in one process never diff the same bar twice): process the latest
// settled closed 10m bar once, queue its one message, return the queue (high first). isDone(id) -> "SENT" | "GAVE_UP" | null.
export function statusChangeEventsV1({fibLevels, countGate = null, evaluationTimeMs, statePath = null, nowMs = Date.now(), isDone = () => null, log = console.warn}) {
  const say = m => { try { log(m); } catch {} };
  try {
    const barCloseMs = Math.floor((evaluationTimeMs - SETTLE_MS) / BAR_MS) * BAR_MS;
    const read = readState(statePath);
    let state = read.state;
    const before = Array.isArray(state?.pending) ? state.pending : [];
    // Queue upkeep: sent ones leave; given-up and too-old normal ones are dropped with a log line (no secrets).
    let expired = 0;
    let pending = before.filter(p => {
      const done = isDone(p.id);
      if (done === "SENT") return false;
      if (done === "GAVE_UP") { say(`[engine22 status alerts] dropped ${p.id} (send attempts exhausted)`); return false; }
      // A change still queued more than MAX_QUEUED_BARS closed bars after its bar (alerts were off / Pushover disabled) is stale: never
      // phone it hours late; one normal "expired" line says how many.
      if (Array.isArray(p.changes) && p.changes.length && Number.isFinite(barCloseMs) && barCloseMs - Date.parse(p.barCloseUtc ?? "") > MAX_QUEUED_BARS * BAR_MS) {
        say(`[engine22 status alerts] dropped ${p.id} (${p.high ? "high" : "normal"} priority, more than ${MAX_QUEUED_BARS} bars old, not sent)`);
        expired += 1;
        return false;
      }
      if (!p.high && nowMs - Date.parse(p.createdAtUtc ?? "") >= NORMAL_TTL_MS) { say(`[engine22 status alerts] dropped ${p.id} (normal priority, older than 2 h)`); return false; }
      return true;
    });
    if (expired) {
      const i = pending.findIndex(p => p.notice === "EXPIRED");
      const n = expired + (i >= 0 ? pending[i].count : 0);
      const item = {...notice(i >= 0 ? pending[i].id : `${STATUS_CHANGE_KIND}:EXPIRED:${barTag(barCloseMs)}`,
        `ES Engine 22: ${n} status alert${n === 1 ? "" : "s"} expired while alerts were off (not sent late). Research only.`, nowMs,
        new Date(barCloseMs).toISOString()), notice: "EXPIRED", count: n};
      if (i >= 0) pending[i] = item; else pending.push(item);
    }
    const newBar = Number.isFinite(barCloseMs) && (read.corrupt || !(Date.parse(state?.lastBarCloseUtc ?? "") >= barCloseMs));
    const fl = newBar ? (typeof fibLevels === "function" ? fibLevels() : fibLevels) : null;
    if (newBar && isObj(fl)) {
      const bar = new Date(barCloseMs).toISOString();
      const elements = collectStatusElementsV1(fl);
      const prevBar = Date.parse(state?.lastBarCloseUtc ?? "");
      const missed = Number.isFinite(prevBar) ? Math.round((barCloseMs - prevBar) / BAR_MS) - 1 : 0;
      let d;
      if (read.corrupt) {
        say(`[engine22 status alerts] state file unreadable (fingerprint ${read.fingerprint}): reseeding, one alert`);
        d = diffStatusV1({elements, barCloseMs});
        pending = [notice(`${STATUS_CHANGE_KIND}:STORE_UNREADABLE:${read.fingerprint}`,
          "ES Engine 22: status-alert memory was unreadable; statuses re-read now without alerts (changes before this were not phoned). Research only.", nowMs, bar)];
      } else if (state && missed > MAX_MISSED_BARS) {
        d = diffStatusV1({elements, barCloseMs});
        pending.push(notice(`${STATUS_CHANGE_KIND}:RESUMED:${barTag(barCloseMs)}`,
          `ES Engine 22: alerts resumed, ${missed} closed 10m bars missed; statuses re-read now without alerts. Research only.`, nowMs, bar));
      } else {
        d = diffStatusV1({prev: state, elements, barCloseMs, countGate});
        const packed = packChanges(d.changes, fl);
        if (packed.length) {
          // A newer bar replaces an older queued (unsent) item for the same element.
          const ids = new Set(packed.map(c => c.id));
          pending = pending.flatMap(p => {
            if (!Array.isArray(p.changes) || !p.changes.some(c => ids.has(c.id))) return [p];
            const rest = p.changes.filter(c => !ids.has(c.id));
            if (!rest.length) { say(`[engine22 status alerts] replaced ${p.id} by the ${bar} bar`); return []; }
            return [{...p, changes: rest, high: rest.some(c => c.high), alert: composeStatusAlert(rest)}];
          });
          pending.push({id: `${STATUS_CHANGE_KIND}:${barTag(barCloseMs)}`, kind: STATUS_CHANGE_KIND, barCloseUtc: bar, high: packed.some(c => c.high),
            createdAtUtc: new Date(nowMs).toISOString(), changes: packed, alert: composeStatusAlert(packed)});
        }
      }
      // Cap: oldest normal-priority items go first (logged); high-priority items are never dropped for room (only as stale, above).
      while (pending.length > MAX_PENDING) {
        const i = pending.findIndex(p => !p.high);
        if (i < 0) { say(`[engine22 status alerts] queue holds ${pending.length} high-priority items (over ${MAX_PENDING}); keeping all`); break; }
        say(`[engine22 status alerts] dropped ${pending[i].id} (queue full)`);
        pending.splice(i, 1);
      }
      state = {...d.next, pending};
      writeState(statePath, state, say);
    } else if (state && (pending.length !== before.length || expired)) writeState(statePath, {...state, pending}, say);
    return [...pending].sort((a, b) => Number(b.high) - Number(a.high) || String(a.barCloseUtc).localeCompare(String(b.barCloseUtc)));
  } catch (err) {
    say(`[engine22 status alerts] skipped: ${err?.message || err}`);
    return [];
  }
}
