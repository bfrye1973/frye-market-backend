// services/core/logic/learning/learningEngines.js
// Engine Learning page: builds the list and detail views from the registry (learningRegistry.js).
// READ-ONLY. Reads markdown docs from GitHub main (5-min cache; deployed file as fallback), a JSON log
// file in the deployed data folder, and the Engine 18 confluence files. Never writes anything.
// A missing or unavailable source gives that engine "NO DATA YET" with the reason; it never fails the list.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LEARNING_ENGINES, LEARNING_GROUPS, findLearningEngine } from "./learningRegistry.js";
import { confluenceDir, readEvents, confluenceApi } from "../engine18/engine18Confluence.js";
import { gearCoachFile, readGearCoachLog } from "../engine28GearCoach/gearCoachStore.js";
import { summarize as summarizeGearCoach } from "../engine28GearCoach/gearCoachCore.js";
import { KNOWN_BAD_FILL } from "../engine28WhatIf/whatIfCore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../../../..");
export const DATA_DIR = path.resolve(__dirname, "../../data");
export const RAW_BASE = "https://raw.githubusercontent.com/bfrye1973/frye-market-backend/main";
export const CACHE_MS = 5 * 60 * 1000;
export const FETCH_TIMEOUT_MS = 5000;
export const RECENT_LIMIT = 10;

export const STATUS = Object.freeze({
  OK: "OK",
  STALE: "STALE",
  NO_DATA: "NO DATA YET",
  NOT_LEARNING: "NOT LEARNING YET",
  ERROR: "ERROR",
});

// ---------- doc reader (GitHub main, cached; deployed file fallback) ----------
export function createDocReader({ fetchImpl = globalThis.fetch, now = () => Date.now(), repoRoot = REPO_ROOT, rawBase = RAW_BASE, cacheMs = CACHE_MS } = {}) {
  const cache = new Map(); // path -> { at, value }
  const inflight = new Map();

  async function fromGithub(rel) {
    if (typeof fetchImpl !== "function") throw new Error("fetch unavailable");
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
    try {
      const res = await fetchImpl(`${rawBase}/${rel}`, { signal: ctrl?.signal, headers: { "cache-control": "no-cache" } });
      if (res.status === 404) return { ok: false, missing: true, why: "not on GitHub main" };
      if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
      return { ok: true, text: await res.text(), from: "github-main" };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function fromDisk(rel) {
    try {
      return { ok: true, text: fs.readFileSync(path.join(repoRoot, rel), "utf8"), from: "deployed-file" };
    } catch {
      return { ok: false, missing: true, why: "not in the deployed files" };
    }
  }

  async function load(rel) {
    let gh;
    try {
      gh = await fromGithub(rel);
    } catch (e) {
      gh = { ok: false, why: `GitHub unavailable (${String(e?.message || e).slice(0, 80)})` };
    }
    if (gh.ok) return gh;
    const disk = fromDisk(rel);
    if (disk.ok) return { ...disk, note: gh.why };
    return { ok: false, reason: `${rel}: ${gh.why}; ${disk.why}` };
  }

  async function read(rel) {
    const hit = cache.get(rel);
    if (hit && now() - hit.at < cacheMs) return hit.value;
    if (inflight.has(rel)) return inflight.get(rel);
    const p = load(rel)
      .then((value) => {
        cache.set(rel, { at: now(), value });
        return value;
      })
      .finally(() => inflight.delete(rel));
    inflight.set(rel, p);
    return p;
  }

  return { read, clear: () => cache.clear() };
}

// ---------- markdown helpers ----------
const DATE_RE = /\b(20\d{2}-\d{2}-\d{2})\b/;

export function splitEntries(text, entryStart) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const intro = [];
  const entries = [];
  let cur = null;
  let inFence = false;
  for (const line of lines) {
    if (/^```/.test(line)) inFence = !inFence;
    if (!inFence && entryStart.test(line)) {
      cur = [line];
      entries.push(cur);
    } else if (cur) cur.push(line);
    else intro.push(line);
  }
  return {
    intro: intro.join("\n").trim(),
    entries: entries.map((l) => l.join("\n").trim()).filter(Boolean),
  };
}

export function entryTitle(md) {
  const first = String(md).split("\n")[0] || "";
  return first.replace(/^#+\s*/, "").replace(/^[-*]\s+/, "").replace(/\*\*/g, "").trim().slice(0, 160);
}

export function entryDate(md) {
  const m = String(md).split("\n").slice(0, 2).join(" ").match(DATE_RE);
  return m ? m[1] : null;
}

export function maxDateIn(text) {
  const all = String(text || "").match(/\b20\d{2}-\d{2}-\d{2}\b/g) || [];
  return all.length ? [...all].sort().at(-1) : null;
}

function matchLines(text, pattern) {
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
  return (String(text || "").match(re) || []).map((s) => s.trim());
}

function statusFromDate(dateIso, staleAfterDays, nowMs) {
  if (!dateIso || !staleAfterDays) return STATUS.OK;
  const t = Date.parse(dateIso.length === 10 ? `${dateIso}T23:59:59Z` : dateIso);
  if (!Number.isFinite(t)) return STATUS.OK;
  return nowMs - t > staleAfterDays * 86400e3 ? STATUS.STALE : STATUS.OK;
}

// ---------- per-source readers -> common shape ----------
// { status, reason, lastRunAt, lastRunBasis, latest: {title, date, markdown}|null, recent: [...], proposals: {label, items}, facts, sourceInfo }

async function readGithubDoc(engine, deps) {
  const src = engine.source;
  const doc = await deps.docs.read(src.path);
  if (!doc.ok) return { status: STATUS.NO_DATA, reason: doc.reason, sourceInfo: { path: src.path } };
  const { intro, entries } = splitEntries(doc.text, src.entryStart);
  const ordered = src.order === "oldestFirst" ? [...entries].reverse() : entries;
  const items = ordered.map((md) => ({ title: entryTitle(md), date: entryDate(md), markdown: md }));
  const sourceInfo = { path: src.path, from: doc.from, ...(doc.note ? { note: doc.note } : {}) };
  if (!items.length) {
    return {
      status: STATUS.NO_DATA,
      reason: `No entries in ${src.path} yet.${src.emptyNote ? " " + src.emptyNote : ""}`,
      about: intro,
      sourceInfo,
    };
  }
  const latest = items[0];
  const lastRunAt = latest.date || maxDateIn(doc.text);
  return {
    status: statusFromDate(lastRunAt, engine.staleAfterDays, deps.now()),
    reason: null,
    lastRunAt,
    lastRunBasis: latest.date ? "date of the latest entry" : "latest date mentioned in the file",
    about: intro,
    latest,
    recent: items.slice(1, 1 + RECENT_LIMIT),
    entryCount: items.length,
    sourceInfo,
  };
}

function summarizeTradeLearning(e) {
  const bits = [e.decision, e.direction, e.setupType, e.grade ? `grade ${e.grade}` : null, e.price != null ? `@ ${e.price}` : null].filter(Boolean);
  const md = [
    `**${e.timestamp || "—"}** · ${e.symbol || "—"} · ${e.strategyId || "—"}`,
    "",
    `- Decision: ${bits.join(" · ") || "—"}`,
    `- Review: ${e.reviewStatus || "—"}${e.outcomePending ? " (outcome pending)" : ""}`,
    ...(e.notes ? [`- Notes: ${String(e.notes).slice(0, 400)}`] : []),
  ].join("\n");
  return { title: `${e.symbol || ""} ${e.decision || "decision"}`.trim(), date: e.timestamp || null, markdown: md };
}

async function readJsonLog(engine, deps) {
  const src = engine.source;
  const file = path.join(deps.dataDir, src.file);
  const rel = `services/core/data/${src.file}`;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return {
      status: STATUS.NO_DATA,
      reason: `${rel} is not on this server (no run since the last deploy).${src.emptyNote ? " " + src.emptyNote : ""}`,
      sourceInfo: { path: rel, from: "server-file" },
    };
  }
  let log;
  try {
    log = text.trim() ? JSON.parse(text) : [];
  } catch (e) {
    return { status: STATUS.ERROR, reason: `${rel} could not be read as JSON (${String(e?.message || e).slice(0, 80)}).`, sourceInfo: { path: rel, from: "server-file" } };
  }
  if (!Array.isArray(log) || !log.length) {
    return { status: STATUS.NO_DATA, reason: `${rel} has no entries.`, sourceInfo: { path: rel, from: "server-file" } };
  }
  const newestFirst = [...log].reverse();
  const items = newestFirst.map(summarizeTradeLearning);
  const p = engine.proposals;
  const pending = p ? newestFirst.filter((e) => e?.[p.field] === p.value).map((e) => summarizeTradeLearning(e).markdown.split("\n")[0]) : [];
  const lastRunAt = newestFirst[0]?.timestamp || null;
  return {
    status: statusFromDate(lastRunAt, engine.staleAfterDays, deps.now()),
    reason: null,
    lastRunAt,
    lastRunBasis: "timestamp of the latest entry",
    latest: items[0],
    recent: items.slice(1, 1 + RECENT_LIMIT),
    entryCount: items.length,
    proposalsOverride: p ? { label: p.label, items: pending } : null,
    sourceInfo: { path: rel, from: "server-file" },
  };
}

function clusterMarkdown(c) {
  const when = c.resolvedT ? new Date(c.resolvedT * 1000).toISOString() : null;
  return [
    `**${c.lo}–${c.hi}** (${c.expected || "—"}, ${c.typeCount} source types: ${(c.types || []).join(", ")})`,
    "",
    `- Outcome: **${c.outcome || "OPEN"}**${when ? ` at ${when}` : ""}`,
    `- Formed ${c.formedT ? new Date(c.formedT * 1000).toISOString() : "—"} at ${c.formedPrice ?? "—"}; best move ${c.mfe ?? "—"} pts, worst through ${c.mae ?? "—"} pts`,
  ].join("\n");
}

async function readEngine18Confluence(engine, deps) {
  const dir = confluenceDir(deps.env);
  if (!fs.existsSync(dir)) {
    return { status: STATUS.NO_DATA, reason: `No confluence folder on this server (${dir}). The level-record collector may be off here.`, sourceInfo: { path: dir, from: "server-disk" } };
  }
  const events = deps.readConfluenceEvents(dir, { days: engine.source.days || 14, nowMs: deps.now() });
  if (!events.length) {
    return { status: STATUS.NO_DATA, reason: `No confluence events in the last ${engine.source.days || 14} days.`, sourceInfo: { path: dir, from: "server-disk" } };
  }
  const api = confluenceApi(events);
  const lastT = Math.max(...events.map((e) => Number(e.t) || 0));
  const lastRunAt = lastT ? new Date(lastT * 1000).toISOString() : null;
  const resolved = [...(api.recentResolved || [])].reverse();
  const all = (api.summary || []).find((b) => b.bucket === "ALL");
  const scoreMd = all
    ? `**Scorecard (last ${engine.source.days || 14} days):** ${all.formed} formed, ${all.reached} reached, ${all.held} held, ${all.broke} broke, ${all.unresolved} unresolved. ${all.note}.`
    : "No resolved clusters yet.";
  const items = resolved.map((c) => ({ title: `${c.lo}–${c.hi} ${c.outcome}`, date: c.resolvedT ? new Date(c.resolvedT * 1000).toISOString() : null, markdown: clusterMarkdown(c) }));
  const latest = items[0]
    ? { ...items[0], markdown: `${scoreMd}\n\n${items[0].markdown}` }
    : { title: "Scorecard", date: lastRunAt, markdown: `${scoreMd}\n\nOpen clusters: ${(api.open || []).length}.` };
  return {
    status: statusFromDate(lastRunAt, engine.staleAfterDays, deps.now()),
    reason: null,
    lastRunAt,
    lastRunBasis: "time of the latest confluence event",
    latest,
    recent: items.slice(1, 1 + RECENT_LIMIT),
    entryCount: items.length,
    facts: [
      { label: "Open clusters", value: (api.open || []).length },
      { label: "Owner-recorded cases (not counted)", value: (api.ownerCases || []).length },
    ],
    sourceInfo: { path: dir, from: "server-disk" },
  };
}

// Engine 28 Gear Coach: the same log GET /api/v1/engine28/gear-coach serves (server disk), read-only.
function gearCoachMarkdown(trades, summary) {
  const rows = trades.slice(-15).reverse().map((t) => {
    const src = [t.entry?.source, ...(t.exits || []).map((x) => x.source)].filter(Boolean);
    const label = src.includes("APPROX") ? "APPROX" : src.includes("REBUILT") ? "REBUILT" : src.length ? "LIVE" : "—";
    return `| ${String(t.entryTime || "").slice(0, 16).replace("T", " ")} | ${t.side || "—"} | ${t.gearAtEntry ?? "—"} (${t.entry?.masterScore ?? "—"}) | ${t.gearAtExit ?? (t.status === "OPEN" ? "open" : "—")} | ${t.result || "—"} | ${t.dollars ?? "—"} | ${label} |`;
  });
  const gearRows = Object.entries(summary.byGearAtEntry || {}).map(([g, s]) =>
    `| ${g} | ${s.LONG.trades} / ${s.LONG.winRatePct ?? "—"}% / $${s.LONG.dollars} | ${s.SHORT.trades} / ${s.SHORT.winRatePct ?? "—"}% / $${s.SHORT.dollars} |`);
  return [
    "| Entry (UTC) | Side | Gear at entry (master) | Gear at exit | Result | $ | Source |",
    "|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "**Win rate by gear at entry** (trades / win % / $):",
    "",
    "| Gear | LONG | SHORT |",
    "|---|---|---|",
    ...gearRows,
    "",
    `Average gear change entry to exit: ${summary.avgGearChangeSteps ?? "—"} steps (with the trade: ${summary.avgGearChangeWithTradeSteps ?? "—"}). Opened against the gear: ${summary.openedAgainstGear?.count ?? 0}.`,
  ].join("\n");
}

async function readGearCoach(engine, deps) {
  const file = gearCoachFile(deps.env);
  const endpoint = engine.source.endpoint;
  const { status, log } = readGearCoachLog(file);
  if (status === "MISSING") return { status: STATUS.NO_DATA, reason: `Not run yet on this server (flag ENGINE28_GEAR_COACH_ENABLED is off or the first run has not finished). Output: ${endpoint}.`, sourceInfo: { endpoint, from: "server-disk" } };
  if (status !== "OK") return { status: STATUS.ERROR, reason: "The Gear Coach log could not be read.", sourceInfo: { endpoint, from: "server-disk" } };
  const { trades, summary } = summarizeGearCoach(log.records, log.trades || [], { exclude: KNOWN_BAD_FILL });
  if (!trades.length) return { status: STATUS.NO_DATA, reason: "No Strategy 1 PAPER trades recorded yet.", sourceInfo: { endpoint, from: "server-disk" } };
  const lastRunAt = log.generatedAt || null;
  return {
    status: statusFromDate(lastRunAt, engine.staleAfterDays, deps.now()),
    reason: null,
    lastRunAt,
    lastRunBasis: "time of the latest Gear Coach run",
    latest: { title: `Gear at entry and exit — ${trades.length} trades`, date: lastRunAt, markdown: gearCoachMarkdown(trades, summary) },
    recent: [],
    entryCount: Object.keys(log.records || {}).length,
    facts: [
      { label: "Records by source", value: Object.entries(summary.recordsBySource || {}).map(([k, v]) => `${k} ${v}`).join(", ") || "—" },
      { label: "Opened against the gear", value: summary.openedAgainstGear?.count ?? 0 },
    ],
    sourceInfo: { endpoint, from: "server-disk" },
  };
}

const READERS = {
  githubDoc: readGithubDoc,
  jsonLog: readJsonLog,
  engine18Confluence: readEngine18Confluence,
  gearCoach: readGearCoach,
  none: async (engine) => ({ status: STATUS.NOT_LEARNING, reason: engine.source.reason }),
};

async function readProposals(engine, deps) {
  const p = engine.proposals;
  if (!p || !p.path) return null;
  const doc = await deps.docs.read(p.path);
  if (!doc.ok) return { label: p.label, items: [], unavailable: doc.reason };
  return { label: p.label, items: matchLines(doc.text, p.pattern) };
}

async function readFacts(engine, deps) {
  const out = [];
  for (const f of engine.facts || []) {
    const doc = await deps.docs.read(f.path);
    out.push({ label: f.label, value: doc.ok ? matchLines(doc.text, f.pattern).length : null });
  }
  return out;
}

export async function buildEngineView(engine, deps) {
  let r;
  try {
    r = await (READERS[engine.source?.type] || READERS.none)(engine, deps);
  } catch (e) {
    r = { status: STATUS.NO_DATA, reason: `Source unavailable (${String(e?.message || e).slice(0, 120)}).` };
  }
  let proposals = r.proposalsOverride || null;
  let facts = r.facts || [];
  try {
    if (!proposals) proposals = await readProposals(engine, deps);
    facts = [...(await readFacts(engine, deps)), ...facts];
  } catch {
    /* proposals/facts are extras; never fail the engine */
  }
  return {
    id: engine.id,
    group: engine.group || null,
    name: engine.name,
    role: engine.role,
    doing: engine.doing,
    status: r.status,
    reason: r.reason || null,
    lastRunAt: r.lastRunAt || null,
    lastRunBasis: r.lastRunBasis || null,
    about: r.about || null,
    latest: r.latest || null,
    recent: r.recent || [],
    entryCount: r.entryCount || 0,
    proposals: proposals || { label: "Waiting for owner review", items: [] },
    facts,
    source: { type: engine.source?.type || "none", ...(r.sourceInfo || {}) },
    links: engine.links || [],
  };
}

export function toListItem(v) {
  return {
    id: v.id,
    group: v.group || null,
    name: v.name,
    role: v.role,
    status: v.status,
    reason: v.reason,
    lastRunAt: v.lastRunAt,
    latestSummary: v.latest ? v.latest.title : v.reason,
    openProposals: v.proposals?.items?.length || 0,
  };
}

export function createLearningService({
  registry = LEARNING_ENGINES,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  env = process.env,
  repoRoot = REPO_ROOT,
  dataDir = DATA_DIR,
  readConfluenceEvents = readEvents,
} = {}) {
  const deps = { docs: createDocReader({ fetchImpl, now, repoRoot }), now, env, dataDir, readConfluenceEvents };
  return {
    async list() {
      const views = await Promise.all(registry.map((e) => buildEngineView(e, deps)));
      return { schema: "learning.engines.v1", generatedAt: new Date(now()).toISOString(), groups: LEARNING_GROUPS, engines: views.map(toListItem) };
    },
    async detail(id) {
      const engine = findLearningEngine(id, registry);
      if (!engine) return null;
      return { schema: "learning.engine.v1", generatedAt: new Date(now()).toISOString(), engine: await buildEngineView(engine, deps) };
    },
  };
}
