// Engine Learning page: synthetic fixtures only (no market data). Read-only behaviour.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";

import { LEARNING_ENGINES, LEARNING_GROUPS } from "../logic/learning/learningRegistry.js";
import { createLearningService, createDocReader, splitEntries, STATUS } from "../logic/learning/learningEngines.js";
import { makeLearningEnginesRouter } from "../routes/learningEngines.js";

const NOW = Date.parse("2099-03-05T12:00:00Z");

function tmpRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "learn-"));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

function fakeFetch(map, calls = []) {
  return async (url) => {
    calls.push(url);
    const key = Object.keys(map).find((k) => url.endsWith("/" + k));
    if (!key) return { ok: false, status: 404, text: async () => "" };
    const v = map[key];
    if (v instanceof Error) throw v;
    return { ok: true, status: 200, text: async () => v };
  };
}

const E1_LOG = `# Engine 1 — daily learning log\n\nNewest first.\n\n## 2099-03-04\n- Zones visited: 2\n- Midline error 1.5\n\n## 2099-03-03\n- Zones visited: 1\n`;
const E1_LESSONS = `# lessons\nLesson 1 (owner)\nLesson 2 (owner)\n\n## Auto lessons (Learner)\nLesson A1 [AUTO 2099-03-04, pending owner review] — edge sits too far (evidence: x)\n`;
const E3_LIB = `# Library\n\n## Index\n| (candidate) | Chop | — | 1 | Study |\n\n## Patterns\n\n### P1: Defended midline\ntext\n\n### Case 002: 2099-03-02, zone\nmore\n`;

function service({ files = {}, gh = {}, dataFiles = {}, events = null, env = {}, calls } = {}) {
  const repoRoot = tmpRepo(files);
  const dataDir = tmpRepo(dataFiles);
  const confDir = env.ENGINE18_CONFLUENCE_DIR || path.join(dataDir, "no-such-dir");
  return createLearningService({
    fetchImpl: fakeFetch(gh, calls),
    now: () => NOW,
    env: { ENGINE18_CONFLUENCE_DIR: confDir, ...env },
    repoRoot,
    dataDir,
    readConfluenceEvents: events ? () => events : () => [],
  });
}

const N = 27;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");

test("registry: 27 engines, unique ids, every entry has a source type", () => {
  assert.equal(LEARNING_ENGINES.length, N);
  assert.equal(new Set(LEARNING_ENGINES.map((e) => e.id)).size, N);
  for (const e of LEARNING_ENGINES) assert.ok(["githubDoc", "jsonLog", "engine18Confluence", "gearCoach", "none"].includes(e.source.type), e.id);
});

test("list never fails: missing sources give NO DATA YET / NOT LEARNING YET with a reason", async () => {
  const svc = service();
  const out = await svc.list();
  assert.equal(out.engines.length, N);
  for (const e of out.engines) {
    assert.ok([STATUS.NO_DATA, STATUS.NOT_LEARNING].includes(e.status), `${e.id} ${e.status}`);
    assert.ok(e.reason && e.reason.length > 5, e.id);
  }
  assert.equal(out.engines.find((e) => e.id === "engine28-coach").status, STATUS.NOT_LEARNING);
  assert.equal(out.engines.find((e) => e.id === "engine6-permission").status, STATUS.NOT_LEARNING);
  assert.match(out.engines.find((e) => e.id === "engine22-trade-learning").reason, /not on this server/);
});

test("Engine 1: GitHub main wins, newest entry first, auto lessons pending counted, owner lessons as a fact", async () => {
  const svc = service({
    files: { "docs/engine1/LEARNING_LOG.md": "# old deployed copy\n" },
    gh: { "docs/engine1/LEARNING_LOG.md": E1_LOG, "docs/engine1/LESSONS.md": E1_LESSONS },
  });
  const { engine } = await svc.detail("engine1-learner");
  assert.equal(engine.status, STATUS.OK);
  assert.equal(engine.lastRunAt, "2099-03-04");
  assert.equal(engine.latest.title, "2099-03-04");
  assert.match(engine.latest.markdown, /Midline error 1\.5/);
  assert.equal(engine.recent.length, 1);
  assert.equal(engine.source.from, "github-main");
  assert.equal(engine.proposals.items.length, 1);
  assert.match(engine.proposals.items[0], /Lesson A1/);
  assert.deepEqual(engine.facts[0], { label: "Owner lessons on file", value: 2 });
  const list = await svc.list();
  assert.equal(list.engines.find((e) => e.id === "engine1-learner").openProposals, 1);
});

test("GitHub down -> deployed file fallback; header-only log -> NO DATA YET", async () => {
  const svc = service({
    files: { "docs/engine22/LEARNING_LOG.md": "# Engine 22 log\n\nfirst run 2026-12-06, see owner's project log\n" },
    gh: { "docs/engine22/LEARNING_LOG.md": new Error("network") },
  });
  const { engine } = await svc.detail("engine22-learner");
  assert.equal(engine.status, STATUS.NO_DATA);
  assert.equal(engine.source.from, "deployed-file");
  assert.match(engine.reason, /No entries/);
  assert.match(engine.about, /first run 2026-12-06/);
});

test("stale when the latest entry is older than staleAfterDays", async () => {
  const old = E1_LOG.replace(/2099-03-04/g, "2099-02-20");
  const svc = service({ gh: { "docs/engine1/LEARNING_LOG.md": old } });
  const { engine } = await svc.detail("engine1-learner");
  assert.equal(engine.status, STATUS.STALE);
});

test("Engine 3: oldest-first doc, latest = last ### section, candidates as proposals", async () => {
  const svc = service({ gh: { "docs/engine3/zone-reader/PATTERN_LIBRARY.md": E3_LIB } });
  const { engine } = await svc.detail("engine3-zone-reader");
  assert.match(engine.latest.title, /^Case 002/);
  assert.equal(engine.lastRunAt, "2099-03-02");
  assert.equal(engine.proposals.items.length, 1);
});

test("doc cache: one GitHub fetch per path within 5 minutes", async () => {
  const calls = [];
  let t = NOW;
  const reader = createDocReader({ fetchImpl: fakeFetch({ "a.md": "x" }, calls), now: () => t, repoRoot: tmpRepo({}) });
  await reader.read("a.md");
  await reader.read("a.md");
  assert.equal(calls.length, 1);
  t += 5 * 60 * 1000 + 1;
  await reader.read("a.md");
  assert.equal(calls.length, 2);
});

test("Engine 22 trade learning: JSON log newest first, PENDING_REVIEW counted; bad JSON -> ERROR", async () => {
  const log = [
    { timestamp: "2099-03-01T15:00:00Z", symbol: "SPY", strategyId: "s@10m", decision: "WAIT", reviewStatus: "REVIEWED" },
    { timestamp: "2099-03-04T15:00:00Z", symbol: "SPY", strategyId: "s@10m", decision: "PAPER_LONG", direction: "LONG", grade: "A", price: 100, reviewStatus: "PENDING_REVIEW", outcomePending: true },
  ];
  const svc = service({ dataFiles: { "engine22-trade-learning-log.json": JSON.stringify(log) } });
  const { engine } = await svc.detail("engine22-trade-learning");
  assert.equal(engine.status, STATUS.OK);
  assert.equal(engine.lastRunAt, "2099-03-04T15:00:00Z");
  assert.match(engine.latest.markdown, /PAPER_LONG/);
  assert.equal(engine.proposals.items.length, 1);
  const bad = service({ dataFiles: { "engine22-trade-learning-log.json": "{oops" } });
  assert.equal((await bad.detail("engine22-trade-learning")).engine.status, STATUS.ERROR);
});

test("Engine 18: confluence events -> scorecard + latest resolved cluster", async () => {
  const dir = tmpRepo({ "x.txt": "" });
  const t = Math.floor(NOW / 1000) - 3600;
  const cluster = { id: "E18C:1000:1", formedT: t - 600, formedPrice: 1015, lo: 998, hi: 1002, center: 1000, approach: "FROM_ABOVE", expected: "SUPPORT", types: ["E18_LINE", "OWNER_ZONE", "PROFILE"], typeCount: 3, hasFib: false, hasOwnerZone: true, structuralKinds: [], mae: 1, mfe: 12 };
  const events = [
    { schema: "engine18.confluence.v1", kind: "FORMED", t: t - 600, price: 1015, id: cluster.id, cluster },
    { schema: "engine18.confluence.v1", kind: "RESOLVED", t, price: 1012, id: cluster.id, cluster: { ...cluster, outcome: "HELD", resolvedT: t, resolvedPrice: 1012 } },
  ];
  const svc = service({ events, env: { ENGINE18_CONFLUENCE_DIR: dir } });
  const { engine } = await svc.detail("engine18-confluence");
  assert.equal(engine.status, STATUS.OK);
  assert.match(engine.latest.markdown, /1 held/);
  assert.match(engine.latest.markdown, /HELD/);
});

test("splitEntries ignores headings inside code fences", () => {
  const { entries } = splitEntries("# t\n## 2099-01-01\n```\n## not\n```\n", /^##\s/);
  assert.equal(entries.length, 1);
});

test("router: list, detail, 404; GET only", async () => {
  const app = express();
  app.use("/api/v1", makeLearningEnginesRouter({ service: service() }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/v1/learning/engines`;
  try {
    const list = await (await fetch(base)).json();
    assert.equal(list.engines.length, N);
    const det = await fetch(`${base}/engine28-coach`);
    assert.equal(det.status, 200);
    assert.equal((await det.json()).engine.status, STATUS.NOT_LEARNING);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    assert.equal((await fetch(base, { method: "POST" })).status, 404);
  } finally {
    server.close();
  }
});

test("every learning bot is listed, grouped by area, with role, doing and links", () => {
  const ids = new Set(LEARNING_ENGINES.map((e) => e.id));
  for (const id of ["engine1-analyst", "engine1-grader", "engine1-surveyor", "engine2-zone-finder", "engine3-zone-lab", "engine4-learner",
    "engine4-session-clock", "engine18-zone-watcher", "engine22-wave-analyst", "engine22-scorer", "amd-strategy", "strategies-agent",
    "engine28-backtester", "engine28-what-if", "engine28-watchdog", "engine28-verifier", "engine28-pipeline-doctor", "engine28-daily-trade-review"]) {
    assert.ok(ids.has(id), id);
  }
  const groupIds = LEARNING_GROUPS.map((g) => g.id);
  assert.deepEqual(groupIds, ["zones", "priceAction", "volume", "waves", "strategy"]);
  for (const e of LEARNING_ENGINES) {
    assert.ok(groupIds.includes(e.group), `${e.id} group`);
    assert.ok(e.role && e.doing, `${e.id} role/doing`);
    assert.ok(Array.isArray(e.links) && e.links.length, `${e.id} links`);
    if (e.source.type === "none") assert.ok(e.source.reason && e.source.reason.length > 10, `${e.id} reason`);
  }
  // until PR #660 merges the What-If Log is honest "none"
  assert.equal(LEARNING_ENGINES.find((e) => e.id === "engine28-what-if").source.type, "none");
});

test("githubDoc sources point at files that exist in the repo (no invented outputs)", () => {
  for (const e of LEARNING_ENGINES.filter((x) => x.source.type === "githubDoc")) {
    assert.ok(fs.existsSync(path.join(REPO, e.source.path)), `${e.id}: ${e.source.path}`);
  }
});

test("list carries group headings and each engine's group", async () => {
  const out = await service().list();
  assert.deepEqual(out.groups.map((g) => g.id), LEARNING_GROUPS.map((g) => g.id));
  for (const e of out.engines) assert.ok(e.group, e.id);
  assert.equal(out.engines.find((e) => e.id === "engine28-backtester").group, "strategy");
  assert.equal(out.engines.find((e) => e.id === "engine1-analyst").group, "zones");
});

test("Backtester card reads the backtests index: one entry per row, newest first", async () => {
  const text = fs.readFileSync(path.join(REPO, "docs/engine28/backtests/README.md"), "utf8");
  const svc = service({ gh: { "docs/engine28/backtests/README.md": text } });
  const d = (await svc.detail("engine28-backtester")).engine;
  assert.equal(d.entryCount, 6);
  assert.ok(d.latest.markdown.includes("| #659 |"));
  assert.equal(d.lastRunAt, "2026-12-07");
  for (const pr of ["#594", "#648", "#649", "#651", "#656", "#659"]) assert.ok(text.includes(`| ${pr} |`), pr);
});
