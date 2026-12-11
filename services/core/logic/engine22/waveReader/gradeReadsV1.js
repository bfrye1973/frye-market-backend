// Engine 22 WAVE COACH — grading helper for logged Wave Reader reads. PURE, no lookahead: a read is graded at +10 / +30 / +60 min
// only with closed 10m bars that CLOSE inside (read time, read time + horizon]. Descriptive counts, not probabilities.
//   changeMyMind   each price in the read's "change my mind" line: traded through (10m high >= p >= low) or not
//   waveEnd        each REACTION view: the code's published wave-end price for that degree held (no 10m close beyond it) or broke
//   recount        EMERGENCY recount #1: confirm reached before a 10m close through its kill = RIGHT; kill first = WRONG; else OPEN
// Repeats: the same mistake kind on 3+ separate days -> a root-cause proposal for the owner (never a one-off patch).

import { factPrices } from "./parseRead.js";

export const HORIZONS_MIN = Object.freeze([10, 30, 60]);
const BAR = 10 * 60000;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const num = (x) => (fin(x) ? x : fin(Number(x)) && String(x).trim() !== "" ? Number(x) : null);

/** Closed 10m bars {t (start ms), h, l, c} that close in (fromMs, toMs]. */
export const barsIn = (bars, fromMs, toMs) => arr(bars).filter((b) => fin(b.t) && b.t + BAR > fromMs && b.t + BAR <= toMs).sort((a, b) => a.t - b.t);

export function gradeReadV1(rec, bars10m, { nowMs = Date.now() } = {}) {
  const t0 = rec?.asOfMs, px = rec?.price;
  const out = { id: rec?.id ?? null, asOf: rec?.asOf ?? null, status: rec?.status ?? null, kinds: arr(rec?.kinds), horizons: {} };
  if (!fin(t0) || !rec?.read) return { ...out, gradable: false, reason: rec?.read ? "NO_TIME" : "NO_READ" };
  const levels = [...new Set(factPrices(rec.read.changeMyMind))];
  const top = arr(rec.read.emergency?.recounts)[0] ?? null;
  for (const h of HORIZONS_MIN) {
    const end = t0 + h * 60000;
    if (end > nowMs) { out.horizons[h] = { status: "NOT_YET" }; continue; }
    const bs = barsIn(bars10m, t0, end);
    if (!bs.length) { out.horizons[h] = { status: "NO_BARS" }; continue; }
    const g = { status: "GRADED", bars: bs.length };
    g.changeMyMind = levels.map((p) => ({ price: p, hit: bs.some((b) => b.l <= p && b.h >= p) }));
    g.waveEnds = arr(rec.read.waveEnds).filter((w) => w?.view === "REACTION").map((w) => {
      const we = rec.codeWaveEnds?.[w.degree];
      if (!we || !fin(we.price)) return { degree: w.degree, result: "NO_CODE_WAVE_END" };
      const low = fin(px) ? we.price <= px : true; // a wave end below price is a low
      const broke = bs.some((b) => (low ? b.c < we.price : b.c > we.price));
      return { degree: w.degree, price: we.price, result: broke ? "BROKE" : "HELD" };
    });
    if (top) {
      const kill = num(top.kill), confirm = num(top.confirm);
      let result = "OPEN";
      if (kill === null && confirm === null) result = "NO_LINES";
      else for (const b of bs) {
        const killHit = kill !== null && (fin(px) && kill > px ? b.c > kill : b.c < kill);
        const confHit = confirm !== null && b.l <= confirm && b.h >= confirm;
        if (confHit && !killHit) { result = "RIGHT"; break; }
        if (killHit) { result = "WRONG"; break; }
      }
      g.recount = { label: top.label ?? null, kill, confirm, result };
    }
    out.horizons[h] = g;
  }
  return { ...out, gradable: true };
}

/** Mistake kinds of one graded read (for the repeat rule). */
export function mistakeKindsV1(rec, grade) {
  const k = [];
  for (const r of arr(rec?.reasons)) if (/^(NUMBER_NOT_IN_FACTS|ROLL_NOT_FROM_NEXT_ROW|EMERGENCY_NOT_ANSWERED|TRADE_CALL_WORDING|NO_ANSWER)/.test(r)) k.push(r.split(":")[0]);
  const g60 = grade?.horizons?.[60];
  if (g60?.status === "GRADED") {
    if (arr(g60.waveEnds).some((w) => w.result === "BROKE")) k.push("REACTION_WAVE_END_BROKE");
    if (g60.recount?.result === "WRONG") k.push(`RECOUNT_WRONG:${rec?.read?.emergency?.whyWrong ?? "?"}`);
  }
  return [...new Set(k)];
}

/** Repeat rule: kinds seen on >= minDays separate AZ days -> root-cause proposal candidates. */
export function repeatsV1(items, { minDays = 3 } = {}) {
  const days = new Map();
  for (const { rec, kinds } of arr(items)) {
    const d = fin(rec?.asOfMs) ? new Date(rec.asOfMs - 7 * 3600e3).toISOString().slice(0, 10) : "?";
    for (const k of arr(kinds)) { if (!days.has(k)) days.set(k, new Set()); days.get(k).add(d); }
  }
  return [...days.entries()].filter(([, s]) => s.size >= minDays).map(([kind, s]) => ({ kind, days: [...s].sort(), proposal: "ROOT_CAUSE_PROPOSAL_NEEDED (owner yes/no; never a one-off patch)" }));
}

/** SCORECARD.md body from graded items. */
export function scorecardMarkdownV1(items, { title = "Engine 22 Wave Reader — scorecard (Wave Coach)" } = {}) {
  const graded = arr(items).filter((x) => x.grade?.gradable);
  const tally = (pick) => { const c = {}; for (const x of graded) for (const v of pick(x)) c[v] = (c[v] || 0) + 1; return c; };
  const cmm = tally((x) => arr(x.grade.horizons[60]?.changeMyMind).map((l) => (l.hit ? "hit" : "not hit")));
  const we = tally((x) => arr(x.grade.horizons[60]?.waveEnds).map((w) => w.result));
  const rc = tally((x) => (x.grade.horizons[60]?.recount ? [x.grade.horizons[60].recount.result] : []));
  const kinds = tally((x) => x.kinds);
  const fmt = (o) => (Object.keys(o).length ? Object.entries(o).map(([k, v]) => `${k} ${v}`).join(" · ") : "none");
  const reps = repeatsV1(graded.map((x) => ({ rec: x.rec, kinds: x.kinds })));
  return [
    `# ${title}`, "",
    "Descriptive counts at +60 min (closed 10m bars only, no lookahead). Not probabilities; NOT CALIBRATED.", "",
    `- Reads graded: ${graded.length} (of ${arr(items).length})`,
    `- Alert kinds: ${fmt(tally((x) => arr(x.rec?.kinds)))}`,
    `- "Change my mind" levels: ${fmt(cmm)}`,
    `- REACTION wave ends: ${fmt(we)}`,
    `- EMERGENCY recount #1: ${fmt(rc)}`,
    `- Mistake kinds: ${fmt(kinds)}`,
    "", "## Repeats (3+ separate days → root-cause proposal, owner yes/no)",
    ...(reps.length ? reps.map((r) => `- ${r.kind}: ${r.days.join(", ")} — ${r.proposal}`) : ["- none"]), "",
  ].join("\n");
}
