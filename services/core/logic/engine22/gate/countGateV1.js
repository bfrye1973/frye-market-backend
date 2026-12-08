// Engine 22: RULE C1 count gate (owner 2026-12-07 08:10 AZ; "build count gate" 16:56 AZ). WAVE_RULES.md section 6a.
// One published status for other engines: engine22WaveStrategy.countGate = {status: OK | KILLED | UNKNOWN, ...}.
//   KILLED : a live owner count, at any degree, has a CLOSED 10m bar past its kill line (from that bar's close; never
//            backdated). Stored per count; stays KILLED until the owner sets a new count (new count = new kill line or a
//            later effective time). Price coming back never resets it.
//   UNKNOWN: Engine 22 data missing or stale (no closed 10m bar for COUNT_GATE_STALE_SEC during the Globex session),
//            owner cards missing, owner anchors on the built-in fallback, contract mismatch (kill rules paused), or a
//            live degree without a readable kill line.
//   OK     : none of the above.
// Engine 22 only removes permission (Rule C1.5): every status but OK means "no new trades" to a reader, and a missing
// gate must be read as UNKNOWN. It never creates permission and never says buy or sell. Pure apart from the optional
// store file (applyCountGateV1). Never throws.
import fs from "node:fs";
import path from "node:path";

export const COUNT_GATE_SCHEMA = "engine22.countGate.v1";
export const COUNT_GATE_STORE_SCHEMA = "engine22.countGateStore.v1";
export const COUNT_GATE_STALE_SEC = 20 * 60; // 2 missed 10m closes
export const COUNT_GATE_DEGREES = Object.freeze(["minor", "minute", "micro", "submicro"]);
export const COUNT_GATE_ALERT_KIND = "COUNT_GATE";
export const COUNT_GATE_READ_PATH = "strategies[<strategyId>].engine22WaveStrategy.countGate.status";
export const COUNT_GATE_LIVE_WINDOW_MS = 30 * 60000;
const BAR = 600000;
const NON_KILL_KINDS = new Set(["NESTING", "W3_END", "INNER_RETRACE", "WAVE_END_CANDIDATE"]);
const fin = x => (typeof x === "number" && Number.isFinite(x) ? x : null);
const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
const f2 = x => (fin(x) === null ? "?" : x.toFixed(2));
const azHm = ms => new Date(ms - 7 * 3600000).toISOString().slice(11, 16);
const barMs = b => {
  const raw = b?.time ?? b?.timestamp ?? b?.t;
  const p = typeof raw === "string" && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(p) ? (p < 1e11 ? p * 1000 : p) : NaN;
};
const closedBars = (bars, now) => (Array.isArray(bars) ? bars : [])
  .map(b => ({t: barMs(b), c: fin(Number(b?.close ?? b?.c))}))
  .filter(b => Number.isFinite(b.t) && b.c !== null && b.t + BAR <= now).sort((x, y) => x.t - y.t);

// ES Globex session in Chicago time (DST follows CME): Sun 17:00 -> Fri 16:00, daily halt 16:00-17:00. Exchange
// holidays are not modelled (a holiday reads as open: no bars -> UNKNOWN, i.e. stand down).
const CT = new Intl.DateTimeFormat("en-US", {timeZone: "America/Chicago", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
export function globexOpenAtV1(ms) {
  const p = Object.fromEntries(CT.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), min = Number(p.hour) * 60 + Number(p.minute);
  if (day === 6) return false;
  if (day === 0) return min >= 17 * 60;
  if (day === 5) return min < 16 * 60;
  return min < 16 * 60 || min >= 17 * 60;
}
// {open, openedAtMs}: openedAtMs = start of the current session segment (10-min steps back, at most 3 days).
export function globexSessionV1(ms) {
  if (!Number.isFinite(ms) || !globexOpenAtV1(ms)) return {open: false, openedAtMs: null};
  let t = Math.floor(ms / BAR) * BAR;
  for (let i = 0; i < 432 && globexOpenAtV1(t - BAR); i++) t -= BAR;
  return {open: true, openedAtMs: t};
}

// Kill line of one owner card: {price, type, timeframe, rule, watchFromUtc} or {missing: reason}.
export function cardKillLineV1(card) {
  const kr = card?.killRule && typeof card.killRule === "object" ? card.killRule : card?.kill && typeof card.kill === "object" ? card.kill : null;
  if (!kr) return {missing: "NO_KILL_RULE_ON_CARD"};
  const price = fin(kr.price) ?? fin(card?.kill?.price);
  if (price === null) return {missing: "KILL_PRICE_MISSING"};
  const text = String(kr.rule ?? card?.kill?.rule ?? "");
  const type = ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(kr.type) ? kr.type : ["CLOSE_BELOW", "CLOSE_ABOVE"].includes(card?.kill?.type) ? card.kill.type
    : /close below/i.test(text) ? "CLOSE_BELOW" : /close above/i.test(text) ? "CLOSE_ABOVE" : null;
  if (!type) return {missing: "KILL_DIRECTION_UNREADABLE"};
  const timeframe = kr.timeframe ?? card?.kill?.timeframe ?? (/\b10m\b/i.test(text) ? "10m" : null);
  if (timeframe !== "10m") return {missing: "KILL_TIMEFRAME_NOT_10M"};
  const from = [kr.armedFromUtc, kr.proposedFromUtc, card?.recountFromUtc, card?.publishFromUtc].find(x => Number.isFinite(Date.parse(x ?? "")));
  if (!from) return {missing: "KILL_WATCH_FROM_MISSING"};
  return {price, type, timeframe, rule: text || `10m close ${type === "CLOSE_BELOW" ? "below" : "above"} ${f2(price)}`, watchFromUtc: iso(Date.parse(from))};
}
// A card is a live owner count when it has an active wave and is not a finished (history) count.
export const cardIsLiveV1 = card => Boolean(card && typeof card === "object" && card.activeWave && !/COMPLETE/i.test(String(card.stage ?? "")));
// Count identity: a new owner count (new line, direction or effective time) is a new key; the old kill no longer applies.
export const countKeyV1 = (degree, line) => JSON.stringify(["e22CountGate", degree, line.price, line.type, line.watchFromUtc]);
const past = (close, line) => (line.type === "CLOSE_BELOW" ? close < line.price : close > line.price);

function unknownGate(reasons, now, extra = {}) {
  return finish({status: "UNKNOWN", reasons, degreesChecked: [], now, dataAgeSec: null, ...extra});
}
function finish({status, reasons, degreesChecked, now, dataAgeSec, lastBarCloseMs = null, session = null, sinceUtc = null, alert = null}) {
  const killed = degreesChecked.filter(d => d.state === "KILLED");
  const label = status === "OK" ? "Count gate OK: every live owner count is inside its kill line"
    : status === "KILLED" ? `Count gate KILLED: ${killed.map(d => `${d.degree} 10m close ${f2(d.killClose)} past ${f2(d.killLine)}`).join("; ")} — no new trades until the owner sets a new count`
    : `Count gate UNKNOWN: ${reasons.join(", ")} — no new trades until Engine 22 data is back`;
  return {
    schema: COUNT_GATE_SCHEMA, rule: "C1", status, reasons, label, degreesChecked,
    publishedAtUtc: Number.isFinite(now) ? iso(now) : null, statusSinceUtc: sinceUtc,
    dataAgeSec, lastClosed10mBarCloseUtc: lastBarCloseMs !== null ? iso(lastBarCloseMs) : null, staleAfterSec: COUNT_GATE_STALE_SEC,
    session: session ? {open: session.open, openedAtUtc: session.openedAtMs !== null ? iso(session.openedAtMs) : null} : null,
    resetRule: "KILLED clears only when the owner sets a new count (new kill line / later effective time) for every dead degree; never on price",
    readAs: "anything but OK, or a missing gate = no new trades (long or short); open trades keep their own management",
    readPath: COUNT_GATE_READ_PATH,
    ...(alert ? {alert} : {}),
    removesPermissionOnly: true, noExecution: true, noPermissionCreated: true,
  };
}

// Pure evaluation. stored = {kills: {<countKey>: kill}, last: {status, sinceUtc, episodeId}} (or null).
// Returns {gate, store}; store.kills keeps the earliest kill per count; store.last is the caller's to keep (live only).
export function evaluateCountGateV1({cards = null, ownerTransitions = null, contractGuard = null, bars10m = [], freshnessBars10m = null,
  evaluationTimeMs = null, stored = null, staleSec = COUNT_GATE_STALE_SEC, session = globexSessionV1} = {}) {
  const now = evaluationTimeMs;
  const kills = stored?.kills && typeof stored.kills === "object" && !Array.isArray(stored.kills) ? {...stored.kills} : {};
  try {
    if (!Number.isFinite(now)) return {gate: unknownGate(["NO_EVALUATION_TIME"], now), store: {kills}};
    const fresh = closedBars(freshnessBars10m ?? bars10m, now), owned = closedBars(bars10m, now);
    const lastBarCloseMs = fresh.length ? fresh[fresh.length - 1].t + BAR : null;
    const dataAgeSec = lastBarCloseMs !== null ? Math.max(0, Math.round((now - lastBarCloseMs) / 1000)) : null;
    const sess = typeof session === "function" ? session(now) : {open: true, openedAtMs: null};
    const unknown = [];
    if (sess.open) {
      const ref = Math.max(lastBarCloseMs ?? -Infinity, sess.openedAtMs ?? -Infinity);
      if (!(now - ref <= staleSec * 1000)) unknown.push(lastBarCloseMs === null ? "NO_CLOSED_10M_BARS" : "ENGINE22_10M_BARS_STALE");
    }
    if (!cards || typeof cards !== "object") unknown.push("ENGINE22_OWNER_CARDS_MISSING");
    else if (cards.anchorSource && cards.anchorSource !== "OWNER_ANCHORS_FILE") unknown.push("OWNER_ANCHORS_FALLBACK_BUILT_IN");
    if (contractGuard && contractGuard.status && contractGuard.status !== "OK") unknown.push("CONTRACT_MISMATCH_KILL_RULES_PAUSED");
    const a11 = (Array.isArray(ownerTransitions?.transitions) ? ownerTransitions.transitions : [])
      .filter(t => t && !NON_KILL_KINDS.has(t.kind) && t.transitionState === "PROPOSED_PENDING_OWNER" && Date.parse(t.invalidation?.observedAtUtc ?? "") <= now);
    const degreesChecked = [];
    for (const degree of COUNT_GATE_DEGREES) {
      const card = cards?.[degree];
      if (!card) continue;
      const scope = card.waveEnd?.scope ?? card.stage ?? null;
      if (!cardIsLiveV1(card)) { degreesChecked.push({degree, scope, live: false, killLine: null, killRule: null, state: "NOT_LIVE", killedAtUtc: null, killBarCloseUtc: null}); continue; }
      const line = cardKillLineV1(card);
      if (line.missing) {
        degreesChecked.push({degree, scope, live: true, killLine: null, killRule: null, state: "KILL_LINE_MISSING", missingReason: line.missing, killedAtUtc: null, killBarCloseUtc: null});
        unknown.push(`KILL_LINE_MISSING:${degree}`);
        continue;
      }
      const key = countKeyV1(degree, line), from = Date.parse(line.watchFromUtc);
      const cands = [];
      const hit = owned.find(b => b.t >= from && past(b.c, line));
      if (hit) cands.push({barStartMs: hit.t, closeMs: hit.t + BAR, close: hit.c, source: "ES_10M_COMPLETED_OHLC"});
      const st = kills[key];
      if (st && Date.parse(st.killBarStartUtc) >= from && Date.parse(st.killBarCloseUtc) === Date.parse(st.killBarStartUtc) + BAR && fin(st.killClose) !== null && past(st.killClose, line))
        cands.push({barStartMs: Date.parse(st.killBarStartUtc), closeMs: Date.parse(st.killBarCloseUtc), close: st.killClose, source: st.killSource ?? "STORED"});
      const we = card.waveEnd;
      if (we?.status === "KILLED" && Number.isFinite(Date.parse(we.statusChangedAtUtc ?? "")) && Date.parse(we.statusBar?.startUtc ?? "") >= from)
        cands.push({barStartMs: Date.parse(we.statusBar.startUtc), closeMs: Date.parse(we.statusChangedAtUtc), close: fin(we.statusBar?.close), source: "CARD_WAVE_END_KILLED"});
      for (const t of a11) if (Array.isArray(t.degrees) && t.degrees.includes(degree))
        cands.push({barStartMs: Date.parse(t.invalidation.barStartUtc), closeMs: Date.parse(t.invalidation.observedAtUtc), close: fin(t.invalidation.closePrice),
          source: `A11_KILL_RULE:${t.ruleId ?? t.id}`, a11Rule: t.invalidation.rule ?? null});
      if (card.ownerCountStatus === "INVALIDATED_CONFIRMED") cands.push({barStartMs: NaN, closeMs: NaN, close: null, source: "OWNER_CONFIRMED_COUNT_INVALID"});
      // Point in time: a kill exists only from its bar close; the earliest visible one wins.
      const vis = cands.filter(c => c.source === "OWNER_CONFIRMED_COUNT_INVALID" || (Number.isFinite(c.closeMs) && c.closeMs <= now))
        .sort((x, y) => (Number.isFinite(x.closeMs) ? x.closeMs : Infinity) - (Number.isFinite(y.closeMs) ? y.closeMs : Infinity));
      const k = vis[0] ?? null;
      if (k && k.source === "ES_10M_COMPLETED_OHLC" && !(st && Date.parse(st.killBarStartUtc) <= k.barStartMs))
        kills[key] = {degree, scope, killLine: line.price, killType: line.type, watchFromUtc: line.watchFromUtc, killBarStartUtc: iso(k.barStartMs),
          killBarCloseUtc: iso(k.closeMs), killClose: k.close, killSource: k.source};
      degreesChecked.push({degree, scope, live: true, killLine: line.price, killRule: line.rule, killType: line.type, watchFromUtc: line.watchFromUtc,
        state: k ? "KILLED" : "OK",
        killedAtUtc: k && Number.isFinite(k.closeMs) ? iso(k.closeMs) : null,
        killBarStartUtc: k && Number.isFinite(k.barStartMs) ? iso(k.barStartMs) : null,
        killBarCloseUtc: k && Number.isFinite(k.closeMs) ? iso(k.closeMs) : null,
        killClose: k?.close ?? null, killSource: k?.source ?? null, countKey: key});
    }
    const killed = degreesChecked.filter(d => d.state === "KILLED");
    const status = killed.length ? "KILLED" : unknown.length ? "UNKNOWN" : "OK";
    const reasons = [...killed.map(d => `KILLED:${d.degree}`), ...unknown];
    // Status episode: KILLED since its earliest kill close (stable for Replay); UNKNOWN / OK since the first evaluation
    // that saw it (kept by the live caller in store.last).
    const prev = stored?.last && typeof stored.last === "object" ? stored.last : null;
    const killedSince = killed.map(d => Date.parse(d.killedAtUtc ?? "")).filter(Number.isFinite).sort((x, y) => x - y)[0];
    const sinceUtc = status === "KILLED" ? (Number.isFinite(killedSince) ? iso(killedSince) : prev?.status === "KILLED" ? prev.sinceUtc : iso(now))
      : prev?.status === status && Date.parse(prev.sinceUtc ?? "") <= now ? prev.sinceUtc : iso(now);
    const episodeId = status === "KILLED" ? `${COUNT_GATE_ALERT_KIND}:KILLED:${killed.map(d => `${d.degree}@${f2(d.killLine)}@${d.watchFromUtc}`).sort().join("+")}`
      : status === "UNKNOWN" ? `${COUNT_GATE_ALERT_KIND}:UNKNOWN:${sinceUtc}` : null;
    const alert = episodeId ? {id: episodeId, kind: COUNT_GATE_ALERT_KIND, status, sinceUtc, fromStatus: prev?.status ?? null,
      transitionState: "PROPOSED_PENDING_OWNER", noExecution: true, noPermissionCreated: true} : null;
    const gate = finish({status, reasons, degreesChecked, now, dataAgeSec, lastBarCloseMs, session: sess, sinceUtc, alert});
    return {gate, store: {kills, last: {status, sinceUtc, episodeId}}};
  } catch (err) {
    return {gate: unknownGate([`GATE_ERROR: ${String(err?.message || err).slice(0, 120)}`], now), store: {kills}};
  }
}

// Gate used when Engine 22 could not build its cards (snapshot fallbacks, other symbols). Always UNKNOWN.
export function countGateUnavailableV1(reason, evaluationTimeMs = null) {
  return unknownGate([String(reason || "ENGINE22_UNAVAILABLE")], Number.isFinite(evaluationTimeMs) ? evaluationTimeMs : NaN);
}

// Reader view (e.g. the wave-read-inputs endpoint serving a cached snapshot): a gate older than COUNT_GATE_STALE_SEC is
// UNKNOWN (SNAPSHOT_STALE); a missing gate is UNKNOWN. The published status is kept in publishedStatus. Never mutates.
export function countGateViewV1(gate, nowMs) {
  if (!gate || typeof gate !== "object" || gate.schema !== COUNT_GATE_SCHEMA) return countGateUnavailableV1("COUNT_GATE_NOT_IN_SNAPSHOT", nowMs);
  const at = Date.parse(gate.publishedAtUtc ?? "");
  const ageSec = Number.isFinite(at) && Number.isFinite(nowMs) ? Math.max(0, Math.round((nowMs - at) / 1000)) : null;
  if (ageSec !== null && ageSec <= COUNT_GATE_STALE_SEC) return {...gate, snapshotAgeSec: ageSec};
  const reasons = [...(Array.isArray(gate.reasons) ? gate.reasons : []), "SNAPSHOT_STALE"];
  return {...gate, status: gate.status === "KILLED" ? "KILLED" : "UNKNOWN", publishedStatus: gate.status, reasons, snapshotAgeSec: ageSec,
    label: gate.status === "KILLED" ? gate.label : `Count gate UNKNOWN: ${reasons.join(", ")} — no new trades until Engine 22 data is back`};
}

function readGateStore(p) {
  try {
    const d = JSON.parse(fs.readFileSync(p, "utf8"));
    return d?.schema === COUNT_GATE_STORE_SCHEMA && d.kills && typeof d.kills === "object" ? {kills: d.kills, last: d.last ?? null} : null;
  } catch (err) {
    if (err?.code !== "ENOENT") console.warn(`[engine22 countGate] store unreadable: ${err?.message || err}`);
    return null;
  }
}
function writeGateStore(p, doc) {
  try {
    fs.mkdirSync(path.dirname(p), {recursive: true});
    const temp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({schema: COUNT_GATE_STORE_SCHEMA, ...doc}));
    fs.renameSync(temp, p);
  } catch (err) { console.warn(`[engine22 countGate] store write failed: ${err?.message || err}`); }
}
export const defaultCountGateStorePath = transitionStorePath =>
  typeof transitionStorePath === "string" && path.isAbsolute(transitionStorePath) ? transitionStorePath.replace(/\.json$/, "") + "-count-gate.json" : null;

// Snapshot layer: reads the store, evaluates, writes kills (always: earliest per count) and the status episode (live
// evaluations only, so Replay never moves the live episode). Never throws.
export function applyCountGateV1({currentWavelength = null, bars10m = [], freshnessBars10m = null, evaluationTimeMs = null, storePath = null,
  nowMs = Date.now(), contractGuard = undefined, staleSec = COUNT_GATE_STALE_SEC, session = globexSessionV1} = {}) {
  try {
    const persist = typeof storePath === "string" && path.isAbsolute(storePath);
    const disk = persist ? readGateStore(storePath) : null;
    const memory = persist ? null : applyCountGateV1.memory;
    const stored = disk ?? memory ?? null;
    const live = Number.isFinite(evaluationTimeMs) && Math.abs(nowMs - evaluationTimeMs) <= COUNT_GATE_LIVE_WINDOW_MS;
    const {gate, store} = evaluateCountGateV1({cards: currentWavelength?.ownerNov29LowerDegree ?? null, ownerTransitions: currentWavelength?.ownerTransitions ?? null,
      contractGuard: contractGuard === undefined ? currentWavelength?.ownerContractGuard ?? null : contractGuard,
      bars10m, freshnessBars10m, evaluationTimeMs, stored: live ? stored : stored ? {kills: stored.kills} : null, staleSec, session});
    const next = {kills: store.kills, last: live ? store.last : stored?.last ?? null};
    const changed = JSON.stringify(next.kills) !== JSON.stringify(stored?.kills ?? {}) || (live && JSON.stringify(next.last) !== JSON.stringify(stored?.last ?? null));
    if (persist && changed) writeGateStore(storePath, next);
    if (!persist) applyCountGateV1.memory = next;
    return gate;
  } catch (err) {
    return countGateUnavailableV1(`GATE_ERROR: ${String(err?.message || err).slice(0, 120)}`, evaluationTimeMs);
  }
}
applyCountGateV1.memory = null;
export function resetCountGateMemoryForTests() { applyCountGateV1.memory = null; }

// Alert text (Rule C1.4). No buy / sell wording.
export function buildCountGateAlert(ev) {
  const g = ev?.gate ?? {};
  if (ev?.status === "KILLED") {
    const k = (Array.isArray(g.degreesChecked) ? g.degreesChecked : []).filter(d => d.state === "KILLED")
      .map(d => `${d.degree.charAt(0).toUpperCase() + d.degree.slice(1)}: 10m close ${f2(d.killClose)} past kill ${f2(d.killLine)}${Number.isFinite(Date.parse(d.killBarCloseUtc ?? "")) ? ` (bar closed ${azHm(Date.parse(d.killBarCloseUtc))} AZ)` : ""}`);
    return {title: "Engine 22: NO NEW TRADES – recount needed",
      message: [`ES Engine 22 count gate KILLED.`, ...k, "NO NEW TRADES (long or short) until the owner sets a new count with its kill line.",
        "Open trades keep their own management. Engine 22 removes permission only."].join("\n"),
      url: "https://github.com/bfrye1973/frye-market-backend/issues"};
  }
  return {title: "Engine 22: NO NEW TRADES – count data unknown",
    message: [`ES Engine 22 count gate UNKNOWN: ${(Array.isArray(g.reasons) ? g.reasons : []).join(", ") || "data missing"}.`,
      "NO NEW TRADES (long or short) until Engine 22 data is back.", "Open trades keep their own management. Engine 22 removes permission only."].join("\n"),
    url: "https://github.com/bfrye1973/frye-market-backend/issues"};
}
// Alert event for the transition-alert path: one per status episode (OK -> KILLED / -> UNKNOWN), never for OK.
export function countGateEvents(gate) {
  try {
    const a = gate?.alert;
    if (!a || typeof a.id !== "string" || !["KILLED", "UNKNOWN"].includes(gate.status)) return [];
    return [{...a, ruleId: a.id, gate: {reasons: gate.reasons, degreesChecked: gate.degreesChecked}, publishedAtUtc: gate.publishedAtUtc}];
  } catch { return []; }
}
