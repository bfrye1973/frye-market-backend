// Engine 29 Step 0 (#792) — read-only Replay cohort extraction (rev 2: ChatGPT F01–F04).
//
// Reads recorded engine29.downstreamContext.v1 objects (never recomputes them)
// and reports what Engine 29 actually published, per ES Globex session day.
//
// Coverage (F01): the expected ES Globex minutes for every session day in the
// requested range are computed from the weekly CME calendar (Sun 18:00 ET –
// Fri 17:00 ET, daily break 17:00–18:00 ET; exchange holidays are NOT modelled
// and are labelled so). Gaps are measured in OPEN-session minutes across the
// whole series (so they span UTC midnight, the daily break and the weekend),
// including the leading gap after the session opens and the trailing gap before
// it closes. Statuses:
//   VERIFIED_COMPLETE_AT_CADENCE  every open-session gap <= tolerance, edges covered,
//                                 observations >= 90% of the expected count
//   PARTIAL                       some observations, coverage not verified
//   MISSING                       session day expected, zero accepted observations
//   SAMPLED_UNVERIFIED            sampled HTTP mode; coverage cannot be judged
//   NO_GLOBEX_SESSION             no open minutes in that day (weekend)
// A day is never called complete just because observed points have no gaps.
//
// Safety (F02): the receipt reader accepts only YYYY-MM-DD directories and the
// exact receipt filename pattern, refuses symlinks / non-regular files /
// paths that resolve outside the root / files over 4 MiB, opens with
// O_NOFOLLOW and re-checks with fstat. Rejected entries are counted by reason;
// their contents are never read or echoed. Resource bounds: --max-files.
//
// Read-only (F03): with --receipts the tool writes nothing. --out is refused
// in receipts mode and refused anywhere under /var/data.
// Default stdout is aggregated counts only; --detail adds per-day transition
// lists (labels and timestamps only, no prices).
//
// Provenance (F04): source type, range, cadence, stride, per-day files seen /
// accepted / rejected-by-reason, missing days, HTTP status counts. Sampled
// transition lists are lower bounds with inexact times. Days with no data are
// reported as MISSING / NO_DATA, never as "zero events".
//
// Session days vs source dates (F05): --from/--to are ES Globex SESSION days
// (ET close dates). A session opens the previous evening (18:00 ET =
// 22:00/23:00Z, 15:00/16:00 AZ), so the source folders/dates that must be read
// are derived from the session calendar: UTC dates for receipt folders, AZ
// dates for ES Replay. Observations are then kept only if their own session
// day is inside the requested range. Source provenance is reported per source
// date; coverage per session day.
//
// Usage (offline QA):
//   node extractReplayCohorts.js --es-replay <apiBase> --from D [--to D] [--stride N] [--out file]
// --from/--to are ES session days (ET close dates) in both modes.
// Usage (production disk, one-time, owner-authorized only; see STEP0_BASELINE.md):
//   node extractReplayCohorts.js --receipts /var/data/replay/engine29 --from D --to D [--detail]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isEsGlobexSessionOpen } from "../../logic/engine29/isEsGlobexSessionOpen.js";

const __filename = fileURLToPath(import.meta.url);
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

export const SCHEMA = "engine29.downstreamContext.v1";
export const DEFAULTS = Object.freeze({
  cadenceMinutes: 3,          // Render cron "Engine29 Live Refresh" */3
  gapToleranceMinutes: 7,     // > 2 cadences + build time = a missed build
  edgeToleranceMinutes: 7,    // first/last observation vs session open/close
  completeShare: 0.9,         // observed / expected count needed for VERIFIED
  maxFiles: 50000,
  maxReceiptBytes: 4 * 1024 * 1024,
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RECEIPT_RE = /^(\d{4}-\d{2}-\d{2})T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/i;

const get = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const iso = (ms) => new Date(ms).toISOString();

// ---------- ES Globex session calendar ----------

const etDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const azTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/Phoenix", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// A Globex session is named by the ET calendar date on which it closes
// (17:00 ET). Shifting by +6h maps 18:00 ET (open) to 00:00 of the next day.
export function sessionDayOf(ms) {
  return etDate.format(new Date(ms + 6 * 60 * MIN));
}

export function buildSessionCalendar(fromDay, toDay) {
  // Minute grid from 00:00 UTC the day before `fromDay` to 24:00 UTC the day
  // after `toDay`; enough to cover the ET session that closes on each day.
  const start = Date.parse(`${fromDay}T00:00:00Z`) - DAY;
  const end = Date.parse(`${toDay}T00:00:00Z`) + 2 * DAY;
  const minutes = Math.round((end - start) / MIN);
  const prefix = new Uint32Array(minutes + 1);
  const days = new Map();
  for (let i = 0; i < minutes; i += 1) {
    const ms = start + i * MIN;
    const isOpen = isEsGlobexSessionOpen(ms).open ? 1 : 0;
    prefix[i + 1] = prefix[i] + isOpen;
    if (isOpen) {
      const d = sessionDayOf(ms);
      if (d >= fromDay && d <= toDay) {
        const cur = days.get(d) || { openMs: ms, closeMs: ms + MIN, openMinutes: 0 };
        cur.closeMs = ms + MIN;
        cur.openMinutes += 1;
        days.set(d, cur);
      }
    }
  }
  const idx = (ms) => Math.max(0, Math.min(minutes, Math.floor((ms - start) / MIN)));
  return {
    start,
    end,
    days,
    // open-session minutes in [a, b)
    openMinutesBetween: (a, b) => (b <= a ? 0 : prefix[idx(b)] - prefix[idx(a)]),
  };
}

function eachDay(fromDay, toDay) {
  const out = [];
  for (let t = Date.parse(`${fromDay}T00:00:00Z`); t <= Date.parse(`${toDay}T00:00:00Z`); t += DAY) out.push(iso(t).slice(0, 10));
  return out;
}

const dateIn = (timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
const utcDate = dateIn("UTC");
const azDate = dateIn("America/Phoenix");

// Minimal source-date range (in `timeZone`) that holds every minute of the
// requested session days. Weekend-only ranges fall back to the session dates.
export function sourceDateRange(fromSession, toSession, timeZone = "UTC") {
  const fmt = timeZone === "UTC" ? utcDate : timeZone === "America/Phoenix" ? azDate : dateIn(timeZone);
  const cal = buildSessionCalendar(fromSession, toSession);
  const sessions = [...cal.days.values()];
  if (!sessions.length) return { from: fromSession, to: toSession, timeZone };
  const openMs = Math.min(...sessions.map((s) => s.openMs));
  const lastMinuteMs = Math.max(...sessions.map((s) => s.closeMs)) - MIN;
  return { from: fmt.format(new Date(openMs)), to: fmt.format(new Date(lastMinuteMs)), timeZone };
}

// ---------- cohort extraction ----------

function transitions(rows, pick) {
  const out = [];
  let prev;
  for (const r of rows) {
    const v = pick(r.ctx);
    const key = JSON.stringify(v);
    if (key !== prev) {
      out.push({ at: r.ctx.timestamp, sessionDay: r.sessionDay, ...v });
      prev = key;
    }
  }
  return out;
}

function share(rows, test) {
  if (!rows.length) return null;
  return Math.round((rows.filter((r) => test(r.ctx)).length / rows.length) * 1000) / 1000;
}

const counts = (rows, f) => rows.reduce((acc, r) => { const k = f(r.ctx) ?? "NULL"; acc[k] = (acc[k] || 0) + 1; return acc; }, {});

export function extractCohorts(contexts = [], {
  from = null,
  to = null,
  sampleStride = 1,
  cadenceMinutes = DEFAULTS.cadenceMinutes,
  gapToleranceMinutes = DEFAULTS.gapToleranceMinutes,
  edgeToleranceMinutes = DEFAULTS.edgeToleranceMinutes,
  completeShare = DEFAULTS.completeShare,
  provenance = {},
} = {}) {
  const sampled = Number(sampleStride) > 1;
  const rejectedByReason = {};
  const rows = [];
  for (const c of contexts) {
    const ms = Date.parse(c?.timestamp ?? "");
    let reason = null;
    if (!c || typeof c !== "object") reason = "NULL_OR_UNREADABLE";
    else if (c.schema !== SCHEMA) reason = "BAD_SCHEMA";
    else if (!Number.isFinite(ms)) reason = "BAD_TIMESTAMP";
    if (reason) { rejectedByReason[reason] = (rejectedByReason[reason] || 0) + 1; continue; }
    rows.push({ ctx: c, ms, sessionDay: sessionDayOf(ms) });
  }
  rows.sort((a, b) => a.ms - b.ms);

  // Keep only observations whose own session day is in the requested range (F05).
  let outsideRequestedSessions = 0;
  if (from || to) {
    const lo = from || "0000-00-00";
    const hi = to || from || "9999-99-99";
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (rows[i].sessionDay < lo || rows[i].sessionDay > hi) { rows.splice(i, 1); outsideRequestedSessions += 1; }
    }
  }

  // Duplicate timestamps (e.g. overlapping builds) are kept but counted.
  let duplicateTimestamps = 0;
  for (let i = 1; i < rows.length; i += 1) if (rows[i].ms === rows[i - 1].ms) duplicateTimestamps += 1;

  const fromDay = from || rows[0]?.sessionDay || null;
  const toDay = to || rows.at(-1)?.sessionDay || fromDay;
  const calendar = fromDay ? buildSessionCalendar(fromDay, toDay) : null;

  // Series-wide transitions: never reset at UTC midnight or session boundaries.
  const parentAll = transitions(rows, (c) => ({
    state: get(c, "lanes.parentMove.state") ?? null,
    direction: get(c, "lanes.parentMove.direction") ?? null,
    reason: get(c, "lanes.parentMove.parent.reason") ?? null,
  })).filter((t, i, a) => i === 0 || t.state !== a[i - 1].state || t.direction !== a[i - 1].direction);
  const liveAll = transitions(rows, (c) => ({
    state: get(c, "lanes.liveTenMinute.state") ?? null,
    direction: get(c, "lanes.liveTenMinute.direction") ?? null,
  }));
  const squeezeAll = transitions(rows, (c) => ({
    state: get(c, "lanes.squeeze.campaign.state") ?? null,
    direction: get(c, "lanes.squeeze.campaign.direction") ?? null,
    counterToParent: get(c, "lanes.squeeze.campaign.counterToParent") ?? null,
  }));
  const trapAll = transitions(rows, (c) => ({
    liquidity: get(c, "lanes.liquidity.state") ?? null,
    trap: get(c, "lanes.trap.state") ?? null,
    side: get(c, "lanes.trap.side") ?? null,
    zoneId: c.engine26ZoneId ?? null,
  }));
  // Live direction flips across the whole series, attributed to the flip's session day.
  const flipsByDay = {};
  let lastDir = null;
  for (const t of liveAll) {
    if (t.direction === "UP" || t.direction === "DOWN") {
      if (lastDir && t.direction !== lastDir) flipsByDay[t.sessionDay] = (flipsByDay[t.sessionDay] || 0) + 1;
      lastDir = t.direction;
    }
  }

  const rowsByDay = new Map();
  for (const r of rows) {
    if (!rowsByDay.has(r.sessionDay)) rowsByDay.set(r.sessionDay, []);
    rowsByDay.get(r.sessionDay).push(r);
  }

  const dayList = fromDay ? eachDay(fromDay, toDay) : [];
  for (const d of rowsByDay.keys()) if (!dayList.includes(d)) dayList.push(d);
  dayList.sort();

  const laneNames = ["parentMove", "oneHour", "thirtyMinute", "liveTenMinute", "squeeze", "liquidity", "trap", "engine25Participation", "ratesDuration"];
  const byDay = (list, d) => list.filter((t) => t.sessionDay === d);

  const days = dayList.map((day) => {
    const dayRows = rowsByDay.get(day) || [];
    const session = calendar?.days.get(day) || null;

    // ----- coverage -----
    let coverage;
    if (!session || session.openMinutes === 0) {
      coverage = { status: "NO_GLOBEX_SESSION", observations: dayRows.length };
    } else {
      const expected = Math.floor(session.openMinutes / cadenceMinutes);
      const inSession = dayRows.filter((r) => r.ms >= session.openMs && r.ms < session.closeMs);
      const gaps = [];
      if (inSession.length === 0) {
        gaps.push({ from: iso(session.openMs), to: iso(session.closeMs), openSessionMinutes: session.openMinutes, kind: "WHOLE_SESSION" });
      } else {
        // Leading edge, interior gaps (in open-session minutes), trailing edge.
        const points = [session.openMs, ...inSession.map((r) => r.ms), session.closeMs];
        for (let i = 1; i < points.length; i += 1) {
          const openMin = calendar.openMinutesBetween(points[i - 1], points[i]);
          const isEdge = i === 1 || i === points.length - 1;
          if (openMin > (isEdge ? edgeToleranceMinutes : gapToleranceMinutes)) {
            gaps.push({ from: iso(points[i - 1]), to: iso(points[i]), openSessionMinutes: openMin,
              kind: i === 1 ? "LEADING" : i === points.length - 1 ? "TRAILING" : "INTERIOR" });
          }
        }
      }
      let status;
      if (sampled) status = "SAMPLED_UNVERIFIED";
      else if (inSession.length === 0) status = "MISSING";
      else if (gaps.length === 0 && inSession.length >= completeShare * expected) status = "VERIFIED_COMPLETE_AT_CADENCE";
      else status = "PARTIAL";
      coverage = {
        status,
        holidaysModelled: false,
        sessionOpenUtc: iso(session.openMs),
        sessionCloseUtc: iso(session.closeMs),
        sessionOpenAz: azTime.format(new Date(session.openMs)),
        sessionCloseAz: azTime.format(new Date(session.closeMs)),
        openSessionMinutes: session.openMinutes,
        cadenceMinutes,
        expectedObservations: expected,
        observations: inSession.length,
        observationShare: expected ? Math.round((inSession.length / expected) * 1000) / 1000 : null,
        firstObservation: inSession[0]?.ctx.timestamp ?? null,
        lastObservation: inSession.at(-1)?.ctx.timestamp ?? null,
        gapsOverTolerance: sampled ? null : gaps,
      };
    }

    const hasData = dayRows.length > 0;
    return {
      sessionDay: day,
      coverage,
      // Without data a day reports null, never zero.
      parentTransitions: hasData ? byDay(parentAll, day) : null,
      live: hasData ? {
        stateChanges: byDay(liveAll, day).length,
        directionFlips: flipsByDay[day] || 0,
        directionFlipsPerSessionHour: coverage.openSessionMinutes
          ? Math.round(((flipsByDay[day] || 0) / (coverage.openSessionMinutes / 60)) * 100) / 100 : null,
        notMaterialShare: share(dayRows, (c) => (get(c, "lanes.liveTenMinute.reasonCodes") || []).includes("ES_10M_MOVE_NOT_MATERIAL")),
        stateCounts: counts(dayRows, (c) => get(c, "lanes.liveTenMinute.state")),
      } : null,
      squeezeTransitions: hasData ? byDay(squeezeAll, day) : null,
      trapTransitions: hasData ? byDay(trapAll, day) : null,
      health: hasData ? {
        globalDataDegradedShare: share(dayRows, (c) => c.dataDegraded === true),
        degradedGroups: dayRows.reduce((acc, r) => { for (const g of r.ctx.degradedGroups || []) acc[g] = (acc[g] || 0) + 1; return acc; }, {}),
        laneDegradedShare: Object.fromEntries(laneNames.map((n) => [n, share(dayRows, (c) => get(c, `lanes.${n}.dataDegraded`) === true)])),
      } : null,
      evidence: hasData ? (sampled ? "SAMPLED_LOWER_BOUND_INEXACT_TIMES" : "SERIES_AS_RECORDED") : "NO_DATA",
    };
  });

  return {
    schema: "engine29.step0.replayCohorts.v2",
    sourceSchema: SCHEMA,
    source: { ...(provenance.source || {}), sampleStride: Number(sampleStride) || 1 },
    range: { fromSessionDay: fromDay, toSessionDay: toDay, sessionDayDefinition: "ET date on which the Globex session closes (17:00 ET)" },
    thresholds: { cadenceMinutes, gapToleranceMinutes, edgeToleranceMinutes, completeShare, holidaysModelled: false },
    transitionTimesExact: !sampled,
    contextsRead: contexts.length,
    contextsAccepted: rows.length,
    outsideRequestedSessions,
    contextsRejectedByReason: rejectedByReason,
    duplicateTimestamps,
    // Source provenance is per SOURCE date (UTC receipt folder / AZ replay date), never per session day.
    sourceDates: provenance.sourceDates || null,
    perSourceDate: provenance.perDay || null,
    readerRejections: provenance.rejections || null,
    http: provenance.http || null,
    truncated: provenance.truncated === true,
    days,
  };
}

// ---------- sources (read-only) ----------

function below(child, root) {
  return child === root || child.startsWith(root + path.sep);
}

// Safe, bounded, read-only receipt reader (F02). Never echoes rejected content.
// `from` / `to` here are UTC receipt-FOLDER dates (use sourceDateRange to map
// session days to folders); provenance is keyed by folder date.
export function readReceiptDir(root, { from = null, to = null, maxFiles = DEFAULTS.maxFiles, maxBytes = DEFAULTS.maxReceiptBytes } = {}) {
  const out = [];
  const perDay = {};
  const rejections = {};
  const dayEntry = (day) => (perDay[day] = perDay[day] || { directoryPresent: false, filesSeen: 0, accepted: 0, rejectedByReason: {} });
  const reject = (day, reason) => {
    rejections[reason] = (rejections[reason] || 0) + 1;
    if (day) { const e = dayEntry(day); e.rejectedByReason[reason] = (e.rejectedByReason[reason] || 0) + 1; }
  };
  let truncated = false;

  let rootInfo;
  try { rootInfo = fs.lstatSync(root); } catch { return { contexts: out, perDay, rejections: { ROOT_MISSING: 1 }, truncated }; }
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) return { contexts: out, perDay, rejections: { ROOT_UNSAFE: 1 }, truncated };
  const realRoot = fs.realpathSync(root);

  // Range days with no directory are reported explicitly.
  if (from) for (const d of eachDay(from, to || from)) dayEntry(d);

  let filesRead = 0;
  for (const day of fs.readdirSync(root).sort()) {
    if (!DATE_RE.test(day)) { reject(null, "BAD_DAY_NAME"); continue; }
    if ((from && day < from) || (to && day > to)) continue;
    const dir = path.join(root, day);
    const info = fs.lstatSync(dir);
    if (info.isSymbolicLink() || !info.isDirectory() || !below(fs.realpathSync(dir), realRoot)) { reject(day, "UNSAFE_DAY_DIRECTORY"); continue; }
    dayEntry(day).directoryPresent = true;
    for (const name of fs.readdirSync(dir).sort()) {
      dayEntry(day).filesSeen += 1;
      const m = RECEIPT_RE.exec(name);
      if (!m || m[1] !== day) { reject(day, "BAD_FILE_NAME"); continue; }
      if (filesRead >= maxFiles) { truncated = true; reject(day, "NOT_READ_MAX_FILES"); continue; }
      const file = path.join(dir, name);
      try {
        const st = fs.lstatSync(file);
        if (st.isSymbolicLink() || !st.isFile()) { reject(day, "NON_REGULAR_FILE"); continue; }
        if (st.size > maxBytes) { reject(day, "FILE_TOO_LARGE"); continue; }
        if (!below(fs.realpathSync(file), realRoot)) { reject(day, "OUTSIDE_ROOT"); continue; }
        const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
        let text = null;
        try {
          const actual = fs.fstatSync(fd);
          if (actual.isFile() && actual.size <= maxBytes && actual.ino === st.ino && actual.dev === st.dev) text = fs.readFileSync(fd, "utf8");
        } finally { fs.closeSync(fd); }
        if (text === null) { reject(day, "NON_REGULAR_FILE"); continue; }
        filesRead += 1;
        let parsed;
        try { parsed = JSON.parse(text); } catch { reject(day, "PARSE_ERROR"); continue; }
        dayEntry(day).accepted += 1;
        out.push(parsed);
      } catch (error) {
        reject(day, error?.code === "ELOOP" ? "NON_REGULAR_FILE" : "READ_ERROR");
      }
    }
  }
  return { contexts: out, perDay, rejections, truncated };
}

// `from` / `to` are ES Replay (Arizona) dates; use sourceDateRange(..., "America/Phoenix").
export async function readEsReplay(base, { from, to, stride = 10, fetchImpl = fetch }) {
  const out = [];
  const http = { timesRequests: 0, snapshotRequests: 0, statusCounts: {}, noContext: 0, perDay: {} };
  const bump = (s) => { http.statusCounts[s] = (http.statusCounts[s] || 0) + 1; };
  for (const date of eachDay(from, to)) {
    http.timesRequests += 1;
    let times = [];
    try {
      const r = await fetchImpl(`${base}/replay/es/times?date=${date}`);
      bump(r.status);
      times = r.ok ? ((await r.json())?.times || []) : [];
    } catch { bump("FETCH_ERROR"); }
    http.perDay[date] = { snapshotTimes: times.length, requested: 0 };
    for (let i = 0; i < times.length; i += Math.max(1, stride)) {
      http.snapshotRequests += 1;
      http.perDay[date].requested += 1;
      try {
        const r = await fetchImpl(`${base}/replay/es/snapshot?date=${date}&time=${times[i]}`);
        bump(r.status);
        const ctx = r.ok ? (await r.json())?.engine29DownstreamContext ?? null : null;
        if (!ctx) http.noContext += 1;
        out.push(ctx);
      } catch { bump("FETCH_ERROR"); out.push(null); }
    }
  }
  return { contexts: out, http };
}

// --out safety (F03): never in receipts mode, never under /var/data.
export function validateOutPath(out, { receiptsRoot = null } = {}) {
  if (!out) return { ok: true };
  if (receiptsRoot) return { ok: false, reason: "OUT_REFUSED_IN_RECEIPTS_MODE" };
  if (below(path.resolve(out), "/var/data")) return { ok: false, reason: "OUT_REFUSED_UNDER_VAR_DATA" };
  return { ok: true };
}

export function summaryLine(d) {
  const c = d.coverage;
  return `${d.sessionDay} ${c.status} obs=${c.observations ?? 0}/${c.expectedObservations ?? "-"}` +
    (d.live ? ` parent=${d.parentTransitions.length} flips/h=${d.live.directionFlipsPerSessionHour} notMaterial=${d.live.notMaterialShare}` +
      ` squeeze=${d.squeezeTransitions.length} trap=${d.trapTransitions.length} globalDegraded=${d.health.globalDataDegradedShare}` : " NO_DATA");
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const from = arg("--from");
  const to = arg("--to") || from;
  const receipts = arg("--receipts");
  const esReplay = arg("--es-replay");
  const out = arg("--out");
  if (!from || !DATE_RE.test(from) || !DATE_RE.test(to) || (!receipts && !esReplay)) {
    console.error("usage: --receipts <dir> --from YYYY-MM-DD --to YYYY-MM-DD [--detail] [--max-files N]\n" +
      "       --es-replay <apiBase> --from YYYY-MM-DD [--to] [--stride N] [--out file]");
    process.exit(2);
  }
  const outCheck = validateOutPath(out, { receiptsRoot: receipts });
  if (!outCheck.ok) { console.error(outCheck.reason); process.exit(2); }

  let report;
  if (receipts) {
    const src = sourceDateRange(from, to, "UTC");
    const read = readReceiptDir(receipts, { from: src.from, to: src.to, maxFiles: Number(arg("--max-files") || DEFAULTS.maxFiles) });
    report = extractCohorts(read.contexts, { from, to, provenance: {
      source: { type: "ENGINE29_RECEIPTS", root: receipts, readOnly: true, generatedAt: iso(Date.now()) },
      sourceDates: src, perDay: read.perDay, rejections: read.rejections, truncated: read.truncated } });
  } else {
    const stride = Number(arg("--stride") || 10);
    const src = sourceDateRange(from, to, "America/Phoenix"); // ES Replay dates/times are Arizona
    const read = await readEsReplay(esReplay, { from: src.from, to: src.to, stride });
    report = extractCohorts(read.contexts, { from, to, sampleStride: stride, provenance: {
      source: { type: "ES_REPLAY_HTTP", base: esReplay, generatedAt: iso(Date.now()) },
      sourceDates: src, perDay: read.http.perDay, http: read.http } });
  }

  for (const d of report.days) console.log(summaryLine(d));
  console.log(`sessions=${from}..${to} sourceDates=${report.sourceDates?.from}..${report.sourceDates?.to} (${report.sourceDates?.timeZone}) ` +
    `outsideRequestedSessions=${report.outsideRequestedSessions}`);
  console.log(`read=${report.contextsRead} accepted=${report.contextsAccepted} rejected=${JSON.stringify(report.contextsRejectedByReason)} ` +
    `readerRejections=${JSON.stringify(report.readerRejections)} truncated=${report.truncated} exactTimes=${report.transitionTimesExact}`);
  if (process.argv.includes("--detail")) console.log(JSON.stringify(report.days, null, 1));
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
}
