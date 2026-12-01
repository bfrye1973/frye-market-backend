// Engine 2 Zone Finder — point-in-time owner-zone dataset (pure, read-only).
//
// Input: versions of services/core/data/es-smz-manual-zones.txt taken from git
// history, each {sha, time (ISO), text}. Nothing here reads or writes the owner
// zones file itself; the job passes text it got from `git show`.
//
// Output: one record per zone the owner drew, with kind (NEG / PARENT), edges,
// midline, first-seen time (commit time), removed time, and price basis.
//
// Price basis is RECORDED, never guessed:
// - Owner statement (issue #484, 2026-12-01): zones are drawn on MESZ26, the
//   same price scale as ESZ6 outright (not back-adjusted continuous). That
//   applies to the current era only: versions after the last detected basis
//   shift.
// - Earlier eras are labeled UNCONFIRMED. A basis shift is detected when many
//   zones move by the same number of points in one commit with unchanged widths
//   (e.g. +67.50 on a contract roll).
// - Versions with prices below ES scale (e.g. SPY ~690) are NON_ES_SCALE.

export const TICK = 0.25;
export const MIN_ES_PRICE = 2000;
export const CURRENT_BASIS = "MESZ26_OUTRIGHT_OWNER_STATED";

const r4 = (x) => Math.round(x / TICK) * TICK;

// Accepts "7325.25-7378.50", reversed ranges, and the "7535.50.7576.00" typo.
const RANGE_RE = /(\d{3,5}(?:\.\d{1,2})?)\s*[-.]\s*(\d{3,5}(?:\.\d{1,2})?)/;

export function parseRange(s) {
  const m = String(s || "").match(RANGE_RE);
  if (!m) return null;
  const a = r4(Number(m[1]));
  const b = r4(Number(m[2]));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (!(hi > lo)) return null;
  return { lo, hi, mid: (lo + hi) / 2, width: hi - lo };
}

export const zoneKey = (z) => `${z.kind}|${z.lo.toFixed(2)}|${z.hi.toFixed(2)}`;

// Parse one version of the zones file. Duplicate zones in a version are kept once
// (owner note: line 2 and line 7 are the same zone).
export function parseZonesText(text) {
  const zones = new Map();
  const skipped = [];
  const duplicates = [];
  const lines = String(text || "").split(/\r?\n/);
  lines.forEach((raw, i) => {
    const hash = raw.indexOf("#");
    const comment = hash >= 0 ? raw.slice(hash + 1).trim() : "";
    const body = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
    if (!body) return;
    const parts = body.split("|").map((p) => p.trim());
    let parentPart = "";
    let negPart = "";
    if (parts.length === 1) {
      if (/^NEG\b/i.test(parts[0])) negPart = parts[0];
      else parentPart = parts[0];
    } else {
      parentPart = parts[0];
      negPart = parts.slice(1).find((p) => /^NEG\b/i.test(p)) || "";
    }
    const parent = parentPart ? parseRange(parentPart) : null;
    const neg = negPart ? parseRange(negPart) : null;
    if (!parent && !neg) {
      skipped.push({ line: i + 1, reason: "NO_RANGE" });
      return;
    }
    const add = (z) => {
      const k = zoneKey(z);
      if (zones.has(k)) duplicates.push({ line: i + 1, key: k });
      else zones.set(k, z);
    };
    if (parent) add({ kind: "PARENT", ...parent, comment: neg ? "" : comment, line: i + 1 });
    if (neg)
      add({
        kind: "NEG",
        ...neg,
        parent: parent ? { lo: parent.lo, hi: parent.hi } : null,
        comment,
        line: i + 1,
      });
  });
  const list = [...zones.values()];
  const nonEsScale = list.length > 0 && list.every((z) => z.lo < MIN_ES_PRICE);
  return { zones: list, skipped, duplicates, nonEsScale };
}

// Find a uniform shift between removed and added zones (same kind, same width).
export function detectBasisShift(removed, added, { minPairs = 3, minShare = 0.5 } = {}) {
  const counts = new Map();
  for (const a of added)
    for (const r of removed) {
      if (a.kind !== r.kind || Math.abs(a.width - r.width) > 1e-9) continue;
      const d = a.lo - r.lo;
      if (d === 0) continue;
      counts.set(d, (counts.get(d) || 0) + 1);
    }
  let best = null;
  for (const [d, c] of counts) if (!best || c > best.count) best = { shift: d, count: c };
  if (!best || best.count < minPairs) return null;
  if (best.count < minShare * Math.max(1, removed.length)) return null;
  const pairs = [];
  const usedAdded = new Set();
  for (const r of removed) {
    const a = added.find(
      (x) => !usedAdded.has(x) && x.kind === r.kind && Math.abs(x.width - r.width) < 1e-9 && x.lo - r.lo === best.shift
    );
    if (a) {
      usedAdded.add(a);
      pairs.push({ from: r, to: a });
    }
  }
  return { shift: best.shift, pairs };
}

export function iou(a, b) {
  const inter = Math.max(0, Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo));
  const uni = Math.max(a.hi, b.hi) - Math.min(a.lo, b.lo);
  return uni > 0 ? inter / uni : 0;
}

// Build the point-in-time dataset. versions must be sorted oldest first.
export function buildOwnerZoneDataset(versions, opts = {}) {
  const revisionIou = opts.revisionIou ?? 0.5;
  const records = [];
  const events = [];
  let active = new Map(); // key -> record
  let era = 0;
  const versionNotes = [];
  let prevTime = null;

  for (const v of versions) {
    const parsed = parseZonesText(v.text);
    versionNotes.push({
      sha: v.sha,
      time: v.time,
      zones: parsed.zones.length,
      duplicates: parsed.duplicates.length,
      skipped: parsed.skipped.length,
      nonEsScale: parsed.nonEsScale,
    });
    if (parsed.nonEsScale) {
      events.push({ type: "NON_ES_SCALE_VERSION_SKIPPED", sha: v.sha, time: v.time, zones: parsed.zones.length });
      continue;
    }
    if (v.historyGap)
      events.push({ type: "HISTORY_GAP", sha: v.sha, time: v.time, gapStart: prevTime, reason: v.historyGap });
    const next = new Map(parsed.zones.map((z) => [zoneKey(z), z]));
    const removed = [...active.keys()].filter((k) => !next.has(k)).map((k) => active.get(k));
    const added = [...next.keys()].filter((k) => !active.has(k)).map((k) => next.get(k));

    const shift = removed.length && added.length ? detectBasisShift(removed, added, opts) : null;
    const lineage = new Map(); // added zone -> {prior, type, shift}
    if (shift) {
      era += 1;
      events.push({ type: "BASIS_SHIFT", sha: v.sha, time: v.time, shiftPts: shift.shift, pairs: shift.pairs.length, newEra: era });
      for (const p of shift.pairs) lineage.set(p.to, { prior: p.from, type: "BASIS_SHIFT", shift: shift.shift });
    }
    // Revisions: an edited zone (same kind, strong overlap) in the same commit.
    const pairedRemoved = new Set([...lineage.values()].map((l) => l.prior));
    for (const a of added) {
      if (lineage.has(a)) continue;
      let best = null;
      for (const r of removed) {
        if (pairedRemoved.has(r) || r.kind !== a.kind) continue;
        const o = iou(a, r);
        if (o >= revisionIou && (!best || o > best.o)) best = { r, o };
      }
      if (best) {
        pairedRemoved.add(best.r);
        lineage.set(a, { prior: best.r, type: "REVISION", iou: best.o });
      }
    }

    for (const r of removed) {
      r.removedAt = v.time;
      r.removedSha = v.sha;
    }
    const nextActive = new Map();
    for (const [k, z] of next) {
      if (active.has(k)) {
        const rec = active.get(k);
        rec.lastSeenSha = v.sha;
        nextActive.set(k, rec);
        continue;
      }
      const lin = lineage.get(z);
      const prior = lin ? lin.prior : null;
      const rec = {
        zoneId: `${zoneKey(z)}@${String(v.sha).slice(0, 9)}`,
        kind: z.kind,
        lo: z.lo,
        hi: z.hi,
        mid: z.mid,
        width: z.width,
        parent: z.parent || null,
        comment: z.comment || "",
        era,
        firstSeenAt: v.time,
        firstSeenSha: v.sha,
        // Commit time is when the owner saved the file to GitHub. After a history gap
        // (e.g. main re-rooted) it is only an upper bound: drawn after gapStart.
        firstSeenPrecision: v.historyGap ? "UPPER_BOUND_HISTORY_GAP" : "COMMIT_TIME",
        possiblyDrawnAfter: v.historyGap ? prevTime : null,
        lastSeenSha: v.sha,
        removedAt: null,
        removedSha: null,
        link: lin ? { type: lin.type, priorZoneId: prior.zoneId, shiftPts: lin.shift ?? null, iou: lin.iou ?? null } : null,
        lineageFirstSeenAt: prior ? prior.lineageFirstSeenAt : v.time,
        lineageRootZoneId: prior ? prior.lineageRootZoneId : null,
      };
      if (!rec.lineageRootZoneId) rec.lineageRootZoneId = rec.zoneId;
      records.push(rec);
      nextActive.set(k, rec);
    }
    active = nextActive;
    prevTime = v.time;
  }

  const finalEra = era;
  for (const r of records)
    r.priceBasis = r.era === finalEra && finalEra > 0 ? CURRENT_BASIS : `UNCONFIRMED_ERA_${r.era}`;
  // If no shift was ever seen, everything is the current era by owner statement only
  // for versions on the current contract; we cannot tell, so stay UNCONFIRMED.
  return { records, events, versions: versionNotes, finalEra };
}

// Owner zones active at time t (ISO or ms).
export function activeAt(records, t) {
  const ms = typeof t === "number" ? t : Date.parse(t);
  return records.filter(
    (r) => Date.parse(r.firstSeenAt) <= ms && (!r.removedAt || Date.parse(r.removedAt) > ms)
  );
}
