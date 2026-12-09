// Engine 22 status-change phone alerts (owner 12/08 18:55 AZ "start phone alerts"; WAVE_RULES.md P5, P6, P10, P14).
// One data-driven path: walk the published wave-read-inputs `fibLevels` object (every degree card, whatever its name), find every
// element that carries a P5 / P6 / P14 status, and alert when a status CHANGES between consecutive closed 10m bars. No degree or scope
// names in this file: a new card or degree alerts with zero code change. Last-seen state per element id (degree + path + level key)
// is persisted; the first-ever load and a brand-new degree are seeded silently. The count gate (P10) keeps its own alert path.
// Pure + a small state file. Never throws. Research only: never buy / sell, no execution, no permission.
import fs from "node:fs";
import path from "node:path";

export const STATUS_CHANGE_KIND = "STATUS_CHANGE";
export const STATUS_STATE_SCHEMA = "engine22.statusChangeAlerts.v1";
export const BAR_MS = 10 * 60000;
export const SETTLE_MS = 60000; // a 10m close is final 60 s after the bar close (P10 finalisation): never read a bar earlier
export const PENDING_TTL_MS = 2 * 3600000;
export const MAX_PENDING = 50;
const MAX_DEPTH = 7;
const MSG_MAX = 900; // Pushover message limit is 1024

// Status vocabulary (P5 statuses, P6 wave-end states, P14 confirm, count-dead words). A status outside it is not tracked.
const LEVEL_REACHED = new Set(["TOUCHED", "HOLDING", "DEEP"]);
const WICK = new Set(["BREACHED_BY_WICK"]);
const BROKEN = new Set(["BROKEN", "CROSSED", "COUNT_DEAD", "C_EXTENDING", "COUNT_VOID", "DEAD", "BELOW_W2_LOW", "LIVE_BELOW_W2_LOW", "BELOW_FLOOR", "KILLED"]);
const CONFIRM = new Set(["CLOSE_ABOVE_B_SEEN", "CONFIRMED"]);
const QUIET = new Set(["WATCH", "WATCHING", "NOT_YET", "CANDIDATE"]);
const WAVE_END = new Set(["CANDIDATE", "CONFIRMED", "KILLED", "NOT_DONE", "DEVELOPING"]);
// History copies of levels (kept for display) are not live elements.
const SKIP_KEY = /history|voided|invalid|hidden|^previous/i;
const TIME_KEYS = ["statusChangedAtUtc", "brokenAtUtc", "since", "fromAtUtc", "touchedAt", "observedAtUtc", "closeAboveUtc", "publishedAtUtc"];

const num = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const p2 = x => (num(x) === null ? "?" : x.toFixed(2));
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);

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
const HIGH = new Set(["WAVE_END", "CONFIRM", "BROKEN"]);

// Every status element of one published degree object. id = degree + path (+ level key for list items).
export function collectStatusElementsV1(fibLevels) {
  const out = [];
  if (!isObj(fibLevels)) return out;
  const walk = (node, degree, pathParts, key, depth) => {
    if (depth > MAX_DEPTH || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((x, i) => {
        if (!isObj(x)) return;
        const k = x.key ?? (num(x.ratio) !== null ? `r${x.ratio}` : i);
        walk(x, degree, [...pathParts, `[${k}]`], key, depth + 1);
      });
      return;
    }
    const cls = statusClass(key, node.status);
    if (cls) {
      const time = TIME_KEYS.map(k => node[k]).find(v => typeof v === "string" && Number.isFinite(Date.parse(v))) ?? null;
      // Wave ends: the rung (level) and the leg identity are part of the state (a new rung / a re-anchored leg alerts again, P6).
      const sig = [node.status, cls === "WAVE_END" || node.level !== undefined ? node.level ?? "" : "", node.legId ?? ""].join("|");
      out.push({id: `${degree}:${pathParts.join(".")}`, degree, path: pathParts.join("."), key, status: node.status, cls, sig, time, node});
    }
    for (const [k, v] of Object.entries(node)) {
      if (SKIP_KEY.test(k) || v === null || typeof v !== "object") continue;
      walk(v, degree, [...pathParts, k], Array.isArray(v) ? k : k, depth + 1);
    }
  };
  for (const [degree, card] of Object.entries(fibLevels)) if (isObj(card)) walk(card, degree, [], degree, 0);
  return out;
}

// Owner-anchor touches are not market events (the owner already knows them); live-quote-only states are transient.
const ownerMade = e => typeof e.node?.touchEvidenceType === "string" && /^OWNER/.test(e.node.touchEvidenceType);
const liveOnly = e => /^LIVE/.test(String(e.node?.touchEvidenceType ?? "")) || /^LIVE_/.test(e.status);
// A line the count gate watches (stopsNewTrades) is phoned by the gate's own alert when it breaks: do not double-send.
const gatePhones = e => e.cls === "BROKEN" && e.node?.stopsNewTrades === true;

// Changes between the last-seen state and now. Returns {events: [{degree, changes}], next: state}.
export function diffStatusV1({prev = null, elements = [], barCloseMs}) {
  const now = Object.fromEntries(elements.map(e => [e.id, e.sig]));
  const degrees = [...new Set(elements.map(e => e.degree))].sort();
  const next = {schema: STATUS_STATE_SCHEMA, lastBarCloseUtc: new Date(barCloseMs).toISOString(), degrees, elements: now};
  if (!prev || prev.schema !== STATUS_STATE_SCHEMA || !isObj(prev.elements)) return {seeded: true, events: [], next};
  const prevBar = Date.parse(prev.lastBarCloseUtc ?? "");
  const known = new Set(Array.isArray(prev.degrees) ? prev.degrees : []);
  const byDegree = new Map();
  const provisional = {}, prevProv = isObj(prev.provisional) ? prev.provisional : {};
  for (const e of elements) {
    if (e.cls === "QUIET" || ownerMade(e) || gatePhones(e)) continue;
    const before = prev.elements[e.id];
    if (before === e.sig) continue;
    // A status seen only on the live quote is provisional: it alerts only if it is still there at the next settled bar (no flicker).
    if (liveOnly(e) && prevProv[e.id] !== e.sig) {
      provisional[e.id] = e.sig;
      if (typeof before === "string") next.elements[e.id] = before; else delete next.elements[e.id];
      continue;
    }
    let from;
    if (typeof before === "string") {
      if (before === e.sig) continue;
      from = before.split("|")[0];
    } else {
      // New element: a brand-new degree is seeded silently; on a known degree it alerts only if its own event time is after the
      // last processed bar (e.g. countVoid appearing on a close), never for elements published with an older or no time.
      if (!known.has(e.degree)) continue;
      if (!(Date.parse(e.time ?? "") > prevBar)) continue;
      from = null;
    }
    if (!byDegree.has(e.degree)) byDegree.set(e.degree, []);
    byDegree.get(e.degree).push({...e, from});
  }
  const events = [...byDegree.entries()].map(([degree, changes]) => ({degree, changes}));
  if (Object.keys(provisional).length) next.provisional = provisional;
  return {seeded: false, events, next};
}

// ---------- message ----------
const ORDER = {BROKEN: 0, WAVE_END: 1, CONFIRM: 2, WICK: 3, LEVEL: 4};
const firstClause = s => String(s).split(" — ")[0].trim();
const lineOf = (card, ...paths) => {
  for (const p of paths) {
    const v = p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), card);
    const n = num(v) ?? num(v?.price);
    if (n !== null) return n;
  }
  return null;
};
function changeText(c, card) {
  const n = c.node, st = c.status;
  const listName = (c.path.match(/(?:^|\.)([A-Za-z]+)\.\[[^\]]*\]$/) ?? [])[1] ?? "";
  if (c.cls === "WAVE_END") {
    if (typeof n.label === "string" && n.label.trim()) return firstClause(n.label);
    const lv = n.level ? ` at ${n.level}${num(n.levelPrice) !== null ? ` (${p2(n.levelPrice)})` : ""}` : "";
    return `${n.wave ?? "wave"} end ${st}${num(n.price) !== null ? ` ${p2(n.price)}` : ""}${lv}`;
  }
  if (/\[[^\]]*\]$/.test(c.path) && num(n.price) !== null) {
    const what = `${listName && listName !== "levels" ? `${listName} ` : ""}${n.ratio ?? n.key ?? "level"} ${p2(n.price)}`;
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
export function buildStatusChangeAlert(ev, card = {}) {
  const D = cap(ev.degree);
  // The completion block repeats its must hold's wick / break: say it once (from the must-hold line itself).
  const hasMh = ev.changes.some(c => /mustHold$/i.test(c.key) && (c.cls === "WICK" || c.cls === "BROKEN"));
  const changes = ev.changes.filter(c => !(hasMh && /completionLevels$/.test(c.path) && ["BREACHED_BY_WICK", "BROKEN"].includes(c.status)))
    .sort((a, b) => (ORDER[a.cls] ?? 9) - (ORDER[b.cls] ?? 9))
    // The same point published twice (e.g. abc.c and abcStatus.c): one phrase, from the copy that carries a price.
    .filter((c, i, all) => !all.some((o, j) => j !== i && o.id.split(".").pop() === c.id.split(".").pop() && o.status === c.status
      && (num(o.node?.price) !== null && num(c.node?.price) === null || (num(o.node?.price) !== null) === (num(c.node?.price) !== null) && j < i)));
  const head = {BROKEN: "line broken", WAVE_END: "wave end", CONFIRM: "confirm line", WICK: "wick past a line", LEVEL: "level reached"}[changes[0]?.cls] ?? "status change";
  const must = lineOf(card, "completionLevels.mustHold", "w1MustHold", "mustHold");
  const stop = lineOf(card, "killRule", "kill", "hardLimit");
  const conf = lineOf(card, "completionLevels.confirmLine", "abcStatus.confirm", "confirmRule", "waveEnd.confirm");
  const ctx = [must !== null ? `Must hold ${p2(must)}` : null, stop !== null ? `stop line ${p2(stop)}` : null,
    conf !== null ? `confirms on 10m close >${p2(conf)}` : null].filter(Boolean).join("; ");
  let body = `ES Engine 22: ${D} ${changes.map(c => changeText(c, card)).join("; ")}.`;
  const tail = `${ctx ? ` ${ctx.charAt(0).toUpperCase()}${ctx.slice(1)}.` : ""} Research only.`;
  if (body.length + tail.length > MSG_MAX) body = `${body.slice(0, MSG_MAX - tail.length - 1)}…`;
  return {title: `Engine 22: ${D} ${head}`, message: `${body}${tail}`.replace(/\b(buy|sell)\b/gi, "-")};
}

// ---------- state ----------
const memoryState = new Map();
export function resetStatusChangeStateForTests() { memoryState.clear(); }
function readState(p) {
  if (typeof p !== "string" || !path.isAbsolute(p)) return memoryState.get("state") ?? null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")); }
  catch (err) { if (err?.code !== "ENOENT") console.warn(`[engine22 status alerts] state unreadable, reseeding: ${err?.message || err}`); return null; }
}
function writeState(p, st) {
  if (typeof p !== "string" || !path.isAbsolute(p)) { memoryState.set("state", st); return true; }
  try {
    fs.mkdirSync(path.dirname(p), {recursive: true});
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(st));
    fs.renameSync(tmp, p);
    return true;
  } catch (err) { console.warn(`[engine22 status alerts] state write failed: ${err?.message || err}`); return false; }
}

// One step per snapshot (synchronous, so concurrent snapshot builds in one process never diff the same bar twice): process the latest
// settled closed 10m bar once, queue its alerts, return every pending alert (sent ones are skipped by the dispatcher's sent store).
export function statusChangeEventsV1({fibLevels, evaluationTimeMs, statePath = null, nowMs = Date.now()}) {
  try {
    const fl = typeof fibLevels === "function" ? fibLevels() : fibLevels;
    const barCloseMs = Math.floor((evaluationTimeMs - SETTLE_MS) / BAR_MS) * BAR_MS;
    const prev = readState(statePath);
    let state = prev && prev.schema === STATUS_STATE_SCHEMA ? prev : null;
    const pending = (Array.isArray(state?.pending) ? state.pending : []).filter(p => nowMs - Date.parse(p.createdAtUtc ?? "") < PENDING_TTL_MS);
    if (isObj(fl) && Number.isFinite(barCloseMs) && !(Date.parse(state?.lastBarCloseUtc ?? "") >= barCloseMs)) {
      const d = diffStatusV1({prev: state, elements: collectStatusElementsV1(fl), barCloseMs});
      const bar = new Date(barCloseMs).toISOString();
      for (const ev of d.events) {
        const alert = buildStatusChangeAlert(ev, fl[ev.degree]);
        const high = ev.changes.some(c => HIGH.has(c.cls));
        const id = `${STATUS_CHANGE_KIND}:${ev.degree}:${bar.replace(/[-:]/g, "").slice(0, 13)}Z`;
        pending.push({id, kind: STATUS_CHANGE_KIND, degree: ev.degree, barCloseUtc: bar, high, alert, createdAtUtc: new Date(nowMs).toISOString(),
          changes: ev.changes.map(c => ({id: c.id, from: c.from, to: c.status, cls: c.cls}))});
      }
      state = {...d.next, pending: pending.slice(-MAX_PENDING)};
      writeState(statePath, state);
      return state.pending;
    }
    if (state && pending.length !== (state.pending ?? []).length) writeState(statePath, {...state, pending});
    return pending;
  } catch (err) {
    console.warn(`[engine22 status alerts] skipped: ${err?.message || err}`);
    return [];
  }
}
