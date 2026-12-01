#!/usr/bin/env node
// Engine 2 Zone Finder v1 — SHADOW run (research only).
//
//   node scripts/research/engine2ZoneFinder/runZoneFinder.mjs \
//     --contract ESZ6 --bars1h /path/esz6_1h.json [--bars30m ...] [--bars5m ...] \
//     --out /path/outside/repo
//
// - Owner zones come from the git history of services/core/data/es-smz-manual-zones.txt
//   via `git show` (read-only). The owner zones file is never written.
// - Bars are licensed data: they are read from local files the caller supplies and
//   must never be committed. --out must be outside the repository.
// - Outputs are SHADOW only (never the LIVE chart).

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { buildOwnerZoneDataset, activeAt, CURRENT_BASIS } from "./ownerZoneHistory.core.js";
import { engine1Proposals, engine1Checklist, aggregateBars, CHECKLIST } from "./engine1Method.core.js";
import {
  proposeZones,
  enforceMidlineGap,
  ownerSpacingPairs,
  mergeProposals,
  scoreSnapshot,
  bestMatch,
  iou,
  firstTouchReaction,
  summarizeReactions,
} from "./zoneFinder.core.js";

const ZONES_FILE = "services/core/data/es-smz-manual-zones.txt";
// Owner statement (issue #484): MESZ26 is on the ESZ6 outright price scale.
const CONTRACTS_ON_CURRENT_BASIS = new Set(["ESZ6", "ESZ26", "MESZ6", "MESZ26"]);

function args() {
  const a = {};
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) if (v[i].startsWith("--")) a[v[i].slice(2)] = v[i + 1]?.startsWith("--") ? true : v[++i];
  return a;
}

const git = (repo, a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 });

export function loadOwnerVersions(repo) {
  const log = git(repo, ["log", "--all", "--full-history", "--format=%H %cI %P", "--", ZONES_FILE])
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [sha, time, ...parents] = l.split(" ");
      return { sha, time, root: parents.filter(Boolean).length === 0 };
    })
    .sort((x, y) => Date.parse(x.time) - Date.parse(y.time));
  const out = [];
  for (const c of log) {
    let text;
    try {
      text = git(repo, ["show", `${c.sha}:${ZONES_FILE}`]);
    } catch {
      continue; // deleted in this commit
    }
    if (out.length && out.at(-1).text === text) continue;
    out.push({
      sha: c.sha,
      time: c.time,
      text,
      // A root commit after earlier versions means history was re-rooted: the
      // zones it adds were drawn somewhere in the gap.
      historyGap: c.root && out.length ? "ROOT_COMMIT_REROOTED_HISTORY" : null,
    });
  }
  return out;
}

const readBars = (p) => (p ? JSON.parse(fs.readFileSync(p, "utf8")).filter((b) => Number.isFinite(b.time)) : null);
const iso = (ms) => new Date(ms).toISOString();
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);

function main() {
  const a = args();
  const repo = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
  if (!a.out || !a.bars1h || !a.contract) throw Error("USAGE: --contract ESZ6 --bars1h FILE --out DIR [--bars30m FILE] [--bars5m FILE]");
  const out = path.resolve(a.out);
  if (out === repo || out.startsWith(repo + path.sep)) throw Error("OUT_DIR_MUST_BE_OUTSIDE_REPO (licensed-data derived outputs)");
  if (!CONTRACTS_ON_CURRENT_BASIS.has(String(a.contract).toUpperCase()))
    throw Error("CONTRACT_NOT_ON_OWNER_STATED_BASIS: only ESZ6/MESZ26 bars are scored in v1");
  fs.mkdirSync(out, { recursive: true });

  // 1. Point-in-time owner-zone dataset
  const versions = loadOwnerVersions(repo);
  const ds = buildOwnerZoneDataset(versions);
  fs.writeFileSync(path.join(out, "owner-zone-dataset.json"), JSON.stringify({ ...ds, versions: ds.versions }, null, 1));
  const cur = ds.records.filter((r) => r.priceBasis === CURRENT_BASIS);

  // 2. Bars
  const b1h = readBars(a.bars1h);
  const b30 = readBars(a.bars30m);
  const b5 = readBars(a.bars5m);
  const barsStart = b1h[0].time * 1000;
  const barsEnd = (b1h.at(-1).time + 3600) * 1000;
  const warmMs = 7 * 864e5; // need ~a week of bars before the first proposal

  // 3. Snapshot times: daily 21:00 UTC + every owner change time in the current era
  const snapTimes = new Set();
  for (let t = Math.ceil((barsStart + warmMs) / 864e5) * 864e5 + 21 * 3600e3; t <= barsEnd; t += 864e5) snapTimes.add(t);
  const ownerTimes = [...new Set(cur.flatMap((r) => [r.firstSeenAt, r.removedAt]).filter(Boolean).map((t) => Date.parse(t)))]
    .filter((t) => t >= barsStart + warmMs && t <= barsEnd)
    .sort((x, y) => x - y);
  for (const t of ownerTimes) snapTimes.add(t);
  const times = [...snapTimes].sort((x, y) => x - y);
  const b10 = b5 ? aggregateBars(b5, 600) : null;

  const proposers = {
    VOLUME_PROFILE: (t) => proposeZones(b1h, t, { tfSec: 3600 }),
    ENGINE1: (t) => enforceMidlineGap(engine1Proposals(t, { bars30m: b30 || [], bars1h: b1h })),
  };
  const sections = {};
  const snapsBy = {};
  for (const [name, fn] of Object.entries(proposers)) {
    const snaps = times.map((t) => ({ t, proposals: fn(t) }));
    snapsBy[name] = snaps;
    sections[name] = evaluate({ snaps, cur, ownerTimes, barsStart, warmMs, b5, b30 });
  }
  // Union of both baselines
  const unionSnaps = times.map((t, i) => ({ t, proposals: enforceMidlineGap(mergeProposals([...snapsBy.VOLUME_PROFILE[i].proposals, ...snapsBy.ENGINE1[i].proposals])) }));
  sections.VP_PLUS_ENGINE1 = evaluate({ snaps: unionSnaps, cur, ownerTimes, barsStart, warmMs, b5, b30 });

  // 4. Engine 1 checklist rules as CANDIDATE features (owner: old code, not ground truth).
  // Each rule is scored by whether it separates the owner's zones from volume-profile
  // zones he did NOT draw, at the time he drew his. Ground truth = his zones file.
  const featOwner = [];
  const featNotOwner = [];
  for (const z of sections.VOLUME_PROFILE.perZone) {
    const asOf = Date.parse(z.asOf);
    const f = engine1Checklist(z, { bars1h: b1h, bars10m: b10, asOfMs: asOf });
    if (f) featOwner.push(f);
    const act = activeAt(cur, asOf + 1);
    const s = snapAt(snapsBy.VOLUME_PROFILE, asOf - 1);
    for (const p of (s?.proposals || []).filter((p) => p.kind === z.kind)) {
      if (act.some((o) => o.kind === p.kind && iou(o, p) >= 0.25)) continue;
      const g = engine1Checklist(p, { bars1h: b1h, bars10m: b10, asOfMs: asOf });
      if (g) featNotOwner.push(g);
    }
  }
  const rate = (fs_, key) => {
    const v = fs_.map((f) => f.checks[key]).filter((x) => x != null);
    return { n: v.length, pct: v.length ? pct(v.filter(Boolean).length, v.length) : null };
  };
  const medScore = (fs_) => {
    const v = fs_.map((f) => f.scorePct).filter((x) => x != null).sort((x, y) => x - y);
    return v.length ? v[Math.floor(v.length / 2)] : null;
  };
  const engine1Rules = CHECKLIST.map((k) => {
    const o = rate(featOwner, k.key);
    const x = rate(featNotOwner, k.key);
    const lift = o.pct != null && x.pct != null ? r2(o.pct - x.pct) : null;
    let verdict = "TOO_FEW";
    if (o.n >= 8 && x.n >= 8) verdict = lift >= 15 ? "HELPS" : lift <= -15 ? "POINTS_AWAY" : "NO_SIGNAL";
    return { rule: k.key, label: k.label, ownerPassPct: o.pct, ownerN: o.n, notOwnerPassPct: x.pct, notOwnerN: x.n, liftPts: lift, verdict };
  });
  const engine1Features = {
    note: "Engine 1 is old owner code: rules are hypotheses, scored against the owner's current zones.",
    ownerZones: { n: featOwner.length, medianScorePct: medScore(featOwner) },
    vpProposals: { n: featNotOwner.length, medianScorePct: medScore(featNotOwner), which: "volume-profile zones the owner did not draw" },
    rules: engine1Rules,
  };

  // 5. Latest snapshot (volume profile): what the finder sees that the owner has not drawn
  const last = snapsBy.VOLUME_PROFILE.at(-1);
  const activeNow = activeAt(cur, last.t);
  const extraNeg = last.proposals.filter((p) => p.kind === "NEG" && !activeNow.some((o) => o.kind === "NEG" && iou(o, p) >= 0.25));
  const missedNeg = activeNow.filter((o) => o.kind === "NEG" && !last.proposals.some((p) => p.kind === "NEG" && iou(o, p) >= 0.25));

  const scorecard = {
    schema: "engine2.zoneFinder.scorecard.v1",
    generatedAt: new Date().toISOString(),
    shadowOnly: true,
    spacingRule: { minMidlineGapPts: 40, ownerPairsTooClose: ownerSpacingPairs(activeNow) },
    contract: String(a.contract).toUpperCase(),
    priceBasis: CURRENT_BASIS,
    barsCoverage1h: `${iso(barsStart)}..${iso(barsEnd)}`,
    dataset: {
      versions: ds.versions.length,
      records: ds.records.length,
      currentBasisRecords: cur.length,
      byKind: Object.fromEntries(["NEG", "PARENT"].map((k) => [k, ds.records.filter((r) => r.kind === k).length])),
      events: ds.events.map((e) => ({ type: e.type, time: e.time, shiftPts: e.shiftPts ?? null, gapStart: e.gapStart ?? null })),
    },
    snapshots: times.length,
    ownerChangeSnapshots: ownerTimes.length,
    matchRule: "same kind, IoU >= 0.25; precision only inside owner price span +/- 50 pts",
    proposers: Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, { pooled: v.pooled, atDrawTime: v.atDrawTime, bySource: v.bySource, reaction: v.reaction }])),
    engine1Features,
    latest: { asOf: iso(last.t), ownerActive: activeNow.length, finderOnlyNeg: extraNeg.length, ownerOnlyNeg: missedNeg.length },
  };
  fs.writeFileSync(path.join(out, "scorecard.json"), JSON.stringify(scorecard, null, 1));
  fs.writeFileSync(path.join(out, "per-zone.json"), JSON.stringify(Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v.perZone])), null, 1));
  fs.writeFileSync(path.join(out, "proposals-latest.json"), JSON.stringify({ asOf: iso(last.t), shadowOnly: true, volumeProfile: last.proposals, engine1: snapsBy.ENGINE1.at(-1).proposals, extraNeg, missedNeg }, null, 1));
  fs.writeFileSync(path.join(out, "scorecard.txt"), plainLanguage(scorecard));
  process.stdout.write(plainLanguage(scorecard));
}

function snapAt(snaps, t) {
  let s = null;
  for (const x of snaps) if (x.t <= t) s = x;
  return s;
}

export function evaluate({ snaps, cur, ownerTimes, barsStart, warmMs, b5, b30 }) {
  const snapScores = ownerTimes.map((t) => {
    const s = snapAt(snaps, t);
    return scoreSnapshot(activeAt(cur, t + 1), s ? s.proposals : []);
  });
  const agg = { NEG: { owner: 0, rh: 0, prop: 0, ph: 0 }, PARENT: { owner: 0, rh: 0, prop: 0, ph: 0 } };
  for (const s of snapScores)
    for (const k of ["NEG", "PARENT"]) {
      const b = s.byKind[k];
      if (!b) continue;
      agg[k].owner += b.owner;
      agg[k].rh += b.recallHits;
      agg[k].prop += b.proposals;
      agg[k].ph += b.precisionHits;
    }

  // Per-source precision (which detector produced zones that match the owner's)
  const bySource = {};
  for (const t of ownerTimes) {
    const s = snapAt(snaps, t);
    const act = activeAt(cur, t + 1);
    if (!s || !act.length) continue;
    const lo = Math.min(...act.map((z) => z.lo)) - 50;
    const hi = Math.max(...act.map((z) => z.hi)) + 50;
    for (const p of s.proposals) {
      if (p.hi < lo || p.lo > hi) continue;
      const hit = act.some((o) => o.kind === p.kind && iou(o, p) >= 0.25);
      for (const src of p.sources || []) {
        const key = `${p.kind}:${src.replace(/^\d+D:/, "")}`;
        bySource[key] ??= { proposals: 0, matched: 0 };
        bySource[key].proposals++;
        if (hit) bySource[key].matched++;
      }
    }
  }
  for (const v of Object.values(bySource)) v.precisionPct = pct(v.matched, v.proposals);

  const perZone = [];
  for (const r of cur) {
    if (r.link?.type === "BASIS_SHIFT") continue; // drawn on the earlier contract; timing not comparable
    const gap = r.firstSeenPrecision === "UPPER_BOUND_HISTORY_GAP";
    // After a history gap the only safe "before the owner" time is the gap start.
    const drawnMs = Date.parse(gap ? r.possiblyDrawnAfter : r.firstSeenAt);
    if (drawnMs < barsStart + warmMs) continue;
    const s = snapAt(snaps, drawnMs - 1);
    const sameKind = s ? s.proposals.filter((p) => p.kind === r.kind) : [];
    const m = sameKind.length ? bestMatch(r, sameKind) : null;
    let earliest = null;
    for (const x of snaps) {
      if (x.t >= drawnMs || x.t < drawnMs - 20 * 864e5) continue;
      if (x.proposals.some((p) => p.kind === r.kind && iou(r, p) >= 0.25)) {
        earliest = x.t;
        break;
      }
    }
    perZone.push({
      zoneId: r.zoneId,
      kind: r.kind,
      lo: r.lo,
      hi: r.hi,
      mid: r.mid,
      width: r.width,
      asOf: iso(drawnMs),
      firstSeenPrecision: r.firstSeenPrecision,
      bestIou: r2(m?.iou ?? 0),
      midlineDist: r2(m?.midDist ?? null),
      foundBeforeOwner: Boolean(m && m.iou >= 0.25),
      firstMatchWithin20dDaysBefore: earliest != null ? r2((drawnMs - earliest) / 864e5) : null,
    });
  }
  const scored = perZone.filter((z) => z.firstSeenPrecision === "COMMIT_TIME");
  const found = scored.filter((z) => z.foundBeforeOwner).length;
  const med = (v) => {
    const x = v.filter((y) => y != null).sort((p, q) => p - q);
    return x.length ? x[Math.floor(x.length / 2)] : null;
  };

  const uniqProps = [];
  for (const s of snaps)
    for (const p of s.proposals) {
      if (p.kind !== "NEG") continue;
      if (uniqProps.some((u) => iou(u, p) >= 0.8)) continue;
      uniqProps.push({ ...p, availableMs: s.t });
    }
  const reaction = {};
  for (const [label, bars, tf] of [
    ["5m", b5, 300],
    ["30m", b30, 1800],
  ]) {
    if (!bars?.length) continue;
    const ownerR = cur.filter((r) => r.kind === "NEG").map((r) => firstTouchReaction(r, bars, Date.parse(r.firstSeenAt), { tfSec: tf }));
    const propR = uniqProps.map((p) => firstTouchReaction(p, bars, p.availableMs, { tfSec: tf }));
    const unm = uniqProps.filter((p) => !cur.some((r) => r.kind === "NEG" && iou(r, p) >= 0.25));
    reaction[label] = {
      coverage: `${iso(bars[0].time * 1000)}..${iso((bars.at(-1).time + tf) * 1000)}`,
      ownerNeg: summarizeReactions(ownerR),
      proposedNeg: summarizeReactions(propR),
      proposedNegNotOwner: summarizeReactions(unm.map((p) => firstTouchReaction(p, bars, p.availableMs, { tfSec: tf }))),
    };
  }
  return {
    perZone,
    bySource,
    pooled: Object.fromEntries(
      Object.entries(agg).map(([k, v]) => [k, { recallPct: pct(v.rh, v.owner), precisionPct: pct(v.ph, v.prop), ownerZoneObs: v.owner, proposalObs: v.prop }])
    ),
    atDrawTime: {
      zonesScored: scored.length,
      foundBeforeOwner: found,
      foundBeforeOwnerPct: pct(found, scored.length),
      medianMidlineDist: med(scored.map((z) => z.midlineDist)),
      medianBestIou: med(scored.map((z) => z.bestIou)),
      gapZonesCheckedAtGapStart: perZone.length - scored.length,
      gapZonesFound: perZone.filter((z) => z.firstSeenPrecision !== "COMMIT_TIME" && z.foundBeforeOwner).length,
    },
    reaction,
  };
}

export function plainLanguage(s) {
  const L = [];
  const f = (x) => (x == null ? "n/a" : Number(x).toFixed(1));
  L.push(`Zone Finder v1 scorecard (SHADOW, research only) - ${s.generatedAt.slice(0, 10)}`);
  L.push(`Your zones: ${s.dataset.records} zones across ${s.dataset.versions} file versions; ${s.dataset.currentBasisRecords} on the current ${s.contract} price scale (scored).`);
  const sp = s.spacingRule?.ownerPairsTooClose || [];
  L.push(`Spacing rule: proposals keep NEG midlines >= ${s.spacingRule?.minMidlineGapPts ?? 40} pts apart. Your zones closer than that: ${sp.length ? sp.map((p) => `${p.a} / ${p.b} (${p.gapPts} pts)`).join("; ") : "none"}.`);
  const names = { VOLUME_PROFILE: "Volume profile", ENGINE1: "Engine 1 method", VP_PLUS_ENGINE1: "Both combined" };
  for (const [k, v] of Object.entries(s.proposers)) {
    const n = v.pooled.NEG;
    const d = v.atDrawTime;
    L.push(
      `${names[k] || k}: had ${f(n.recallPct)}% of your active NEG zones; ${f(n.precisionPct)}% of its NEG zones near your area matched yours. ` +
        `Before you drew them: ${d.foundBeforeOwner} of ${d.zonesScored} (${f(d.foundBeforeOwnerPct)}%), typical midline gap ${f(d.medianMidlineDist)} pts. Parent zones matched: ${f(v.pooled.PARENT.recallPct)}%.`
    );
  }
  const e = s.engine1Features;
  L.push(`Engine 1 checklist (old code, tested as hints): your zones median ${f(e.ownerZones.medianScorePct)}/100 (n=${e.ownerZones.n}); volume-profile zones you did not draw ${f(e.vpProposals.medianScorePct)}/100 (n=${e.vpProposals.n}).`);
  if (e.rules) {
    const by = (v) => e.rules.filter((r) => r.verdict === v).map((r) => r.label).join("; ") || "none";
    L.push(`Engine 1 rules that matched your zones better: ${by("HELPS")}.`);
    L.push(`Rules with no signal: ${by("NO_SIGNAL")}. Pointing away from your zones: ${by("POINTS_AWAY")}. Too little data: ${by("TOO_FEW")}.`);
  }
  const vp = s.proposers.VOLUME_PROFILE.reaction;
  for (const [tf, r] of Object.entries(vp))
    L.push(
      `First touch (${tf} bars): your NEG zones n=${r.ownerNeg.touches}, median +30m ${f(r.ownerNeg.medianMove["+30m"])} pts away, MFE ${f(r.ownerNeg.medianMfe)}, MAE ${f(r.ownerNeg.medianMae)}; volume-profile NEG zones n=${r.proposedNeg.touches}, +30m ${f(r.proposedNeg.medianMove["+30m"])}, MFE ${f(r.proposedNeg.medianMfe)}, MAE ${f(r.proposedNeg.medianMae)}.`
    );
  L.push(`Now (${s.latest.asOf.slice(0, 16)}Z): ${s.latest.ownerActive} of your zones active; volume profile shows ${s.latest.finderOnlyNeg} NEG zones you have not drawn and misses ${s.latest.ownerOnlyNeg} of yours.`);
  L.push("Small samples. Counts are descriptive, not probabilities. Nothing here is a trade signal.");
  return L.join("\n") + "\n";
}

if (import.meta.url === `file://${process.argv[1]}`) main();
