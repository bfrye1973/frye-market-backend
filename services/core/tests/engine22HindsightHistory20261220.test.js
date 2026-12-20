// Engine 22 hindsight history (#986) — synthetic wave points and bars only (no market data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildHindsightHistoryV1, toJsonl, validateOwnerDoc, narrowPoints, azToUtcMs, round025, HINDSIGHT_SOURCE, HINDSIGHT_LABEL,
} from "../logic/engine22/backtest/buildHindsightHistoryV1.js";
import { runHindsightJob, DEFAULT_POINTS } from "../jobs/buildEngine22HindsightHistory.js";

const T0 = Date.parse("2026-10-19T07:00:00Z") / 1000; // 00:00 AZ
const PATH = [[0, 4950], [10, 5000], [60, 4800], [100, 4900], [130, 4800], [150, 4860], [185, 4560], [193, 4620], [200, 4500], [260, 4650], [330, 4400], [400, 4600]];
const N = 401;

// Bars that follow PATH; every waypoint bar's wick is the waypoint price and its close is pulled back 1 pt.
function makeBars(path = PATH) {
  const v = [];
  for (let s = 0; s < path.length - 1; s++) {
    const [i0, p0] = path[s], [i1, p1] = path[s + 1];
    for (let i = i0; i < i1; i++) v[i] = round025(p0 + ((p1 - p0) * (i - i0)) / (i1 - i0));
  }
  v[path[path.length - 1][0]] = path[path.length - 1][1];
  const way = new Map(path.map(([i, p], s) => [i, { p, dir: s + 1 < path.length ? Math.sign(path[s + 1][1] - p) : 0 }]));
  const bars = [];
  let prev = v[0];
  for (let i = 0; i < N; i++) {
    const w = way.get(i);
    const close = w && w.dir ? w.p + w.dir * 1 : v[i];
    const ext = w ? w.p : null;
    const high = Math.max(prev, close, ext ?? -Infinity), low = Math.min(prev, close, ext ?? Infinity);
    bars.push({ time: T0 + i * 600, open: prev, high, low, close });
    prev = close;
  }
  return bars;
}
const azOf = (i) => { const d = new Date((T0 + i * 600) * 1000 - 7 * 3600e3).toISOString(); return { dateAz: d.slice(0, 10), timeAz: d.slice(11, 16) }; };
const pt = (id, degree, label, hl, i, price, ends, starts, extra = {}) => ({ id, degree, label, hl, ...azOf(i), price, ends, starts, ...extra });

function makeDoc() {
  const MI = "MINOR-DOWN", MU = "MINOR-UP", MD = "MINUTE-DOWN", MA = "MINUTE-ABC";
  return {
    schema: "engine22.ownerBacktestWavePoints.v1",
    window: { fromAz: "2026-10-19", toAz: "2026-10-21" },
    confirmation: { ratio: 0.236, minPts: { MINUTE: 10, MINOR: 25 } },
    narrowing: { searchHours: 3 },
    counts: {
      [MI]: { degree: "MINOR", pattern: "IMPULSE", direction: "DOWN" }, [MU]: { degree: "MINOR", pattern: "IMPULSE", direction: "UP" },
      [MD]: { degree: "MINUTE", pattern: "IMPULSE", direction: "DOWN" }, [MA]: { degree: "MINUTE", pattern: "ZIGZAG", direction: "UP" },
    },
    points: [
      pt("n0", "MINOR", "0", "HIGH", 10, 5000, null, { count: MI, wave: "W1" }),
      pt("n1", "MINOR", "1", "LOW", 60, 4800, { count: MI, wave: "W1" }, { count: MI, wave: "W2" }),
      pt("n2", "MINOR", "2", "HIGH", 100, 4900, { count: MI, wave: "W2" }, { count: MI, wave: "W3" }),
      pt("n3", "MINOR", "3", "LOW", 200, 4500, { count: MI, wave: "W3" }, { count: MI, wave: "W4" }),
      pt("n4", "MINOR", "4", "HIGH", 260, 4650, { count: MI, wave: "W4" }, { count: MI, wave: "W5" }),
      pt("n5", "MINOR", "5", "LOW", 330, 4400, { count: MI, wave: "W5" }, { count: MU, wave: "W1" }),
      pt("m0", "MINUTE", "(0)", "HIGH", 100, 4900, null, { count: MD, wave: "W1" }),
      pt("m1", "MINUTE", "(i)", "LOW", 130, 4800, { count: MD, wave: "W1" }, { count: MD, wave: "W2" }),
      pt("m2", "MINUTE", "(ii)", "HIGH", 150, 4860, { count: MD, wave: "W2" }, { count: MD, wave: "W3" }),
      pt("m3", "MINUTE", "(iii)", "LOW", 185, 4560, { count: MD, wave: "W3" }, { count: MD, wave: "W4" }),
      pt("m4", "MINUTE", "(iv)", "HIGH", 193, 4620, { count: MD, wave: "W4" }, { count: MD, wave: "W5" }),
      pt("m5", "MINUTE", "(v)", "LOW", 200, 4500, { count: MD, wave: "W5" }, { count: MA, wave: "A" }),
    ],
  };
}

const build = (doc = makeDoc(), bars = makeBars(), options = {}) => buildHindsightHistoryV1({ ownerDoc: doc, bars, options });
const barIdx = (iso) => (Date.parse(iso) / 1000 - T0) / 600;

test("narrowing finds the exact 10m bar; a point on no bar fails loudly naming it", () => {
  const doc = makeDoc();
  const bars = makeBars();
  const got = narrowPoints({ points: doc.points, bars, searchHours: 3, windowFromMs: azToUtcMs("2026-10-19", "00:00") });
  assert.equal(got.find((p) => p.id === "n3").barIndex, 200);
  const d2 = makeDoc(); Object.assign(d2.points[3], azOf(212)); // owner hour 2 h off: still found
  assert.equal(narrowPoints({ points: d2.points, bars, searchHours: 3, windowFromMs: 0 }).find((p) => p.id === "n3").barIndex, 200);
  const d3 = makeDoc(); d3.points[3].price = 4499.75;
  assert.throws(() => build(d3), (e) => e.code === "OWNER_POINT_NOT_ON_A_10M_BAR" && /n3 MINOR 3 LOW 4499.75/.test(e.message));
  const d4 = makeDoc(); Object.assign(d4.points[3], azOf(230)); // 5 h away
  assert.throws(() => build(d4), /OWNER_POINT_NOT_ON_A_10M_BAR/);
});

test("NO PEEKING: a point appears only from the close of its confirmation bar; before that the previous wave is in progress", () => {
  const { meta, lines } = build();
  const bars = makeBars();
  const doc = makeDoc();
  for (const p of meta.points) {
    const conf = Date.parse(p.confirmedAtUtc);
    const pBar = barIdx(p.barUtc);
    const ci = barIdx(new Date(conf - 600e3).toISOString());
    assert.ok(ci > pBar, `${p.id} confirmed after its own bar`);
    const away = (c) => (p.hl === "HIGH" ? p.price - c : c - p.price);
    if (p.confirmedVia === "CLOSE_AWAY") {
      assert.ok(away(bars[ci].close) >= p.threshold, `${p.id} confirm close`);
      for (let j = pBar + 1; j < ci; j++) assert.ok(away(bars[j].close) < p.threshold, `${p.id} earlier close ${j}`);
    }
    const mine = lines.filter((l) => l.degree === p.degree && l.lastPoint?.id === p.id);
    if (!mine.length) {
      // only when the next point confirmed on the same close (e.g. a small W4 that never moved 23.6% away from W3)
      const nxt = meta.points[meta.points.indexOf(p) + 1];
      assert.equal(p.confirmedVia, "NEXT_POINT", `${p.id} appears`);
      assert.equal(nxt.confirmedAtUtc, p.confirmedAtUtc);
      continue;
    }
    for (const l of mine) assert.ok(Date.parse(l.barCloseUtc) >= conf, `${p.id} visible at ${l.barCloseUtc} before ${p.confirmedAtUtc}`);
    assert.equal(mine[0].barCloseUtc, p.confirmedAtUtc);
    const src = doc.points.find((q) => q.id === p.id);
    const before = lines.find((l) => l.degree === p.degree && Date.parse(l.barCloseUtc) === conf - 600e3);
    if (before && src.ends) {
      // the bar before still shows a wave started by an EARLIER point (normally the wave this point ends)
      assert.ok(before.read === false || doc.points.findIndex((q) => q.id === before.lastPoint.id) < doc.points.indexOf(src), `${p.id}: shown early`);
      const sameClose = meta.points.filter((q) => q.degree === p.degree && q.confirmedAtUtc === p.confirmedAtUtc).length;
      if (sameClose === 1) assert.equal(before.wave, src.ends.wave, `${p.id}: bar before confirmation still shows ${src.ends.wave}`);
    }
  }
  // Minor 3 low 4500 @ bar 200; threshold 0.236 x 400 = 94.4 -> needs a close >= 4594.40
  const n3 = meta.points.find((p) => p.id === "n3");
  assert.equal(n3.threshold, 94.4);
  const ci = barIdx(n3.confirmedAtUtc) - 1;
  assert.ok(bars[ci].close >= 4594.4 && bars[ci - 1].close < 4594.4);
});

test("NO PEEKING: reads up to bar t are identical when every bar and point after t is removed", () => {
  const full = build().lines;
  const bars = makeBars();
  for (const t of [120, 199, 200, 201, 225, 240, 262, 300, 331, 350]) {
    const doc = makeDoc();
    doc.points = doc.points.filter((p) => azToUtcMs(p.dateAz, p.timeAz) <= (T0 + t * 600) * 1000);
    const cut = build(doc, bars.slice(0, t + 1)).lines;
    assert.deepEqual(cut, full.filter((l) => barIdx(l.barUtc) <= t), `cut at bar ${t}`);
  }
});

test("same input -> same output (byte for byte)", () => {
  const a = build(), b = build();
  assert.deepEqual(a, b);
  assert.equal(toJsonl(a.lines), toJsonl(b.lines));
});

test("one line per completed bar per degree in the window; fields named like the Submicro card read", () => {
  const { lines } = build();
  assert.equal(lines.filter((l) => l.degree === "MINOR").length, N);
  assert.equal(lines.filter((l) => l.degree === "MINUTE").length, N);
  for (const l of lines) {
    assert.equal(l.source, HINDSIGHT_SOURCE); assert.equal(l.label, HINDSIGHT_LABEL);
    assert.equal(l.noExecution, true); assert.equal(l.noPermissionCreated, true);
    for (const k of ["degree", "wave", "direction", "complete", "lastPoint", "nextLevel", "levels", "invalidation", "countKilled", "confirmedAtUtc", "barUtc"]) assert.ok(k in l, k);
    assert.ok(l.levels.length <= 6);
  }
  const l50 = lines.filter((l) => barIdx(l.barUtc) === 50);
  assert.equal(l50.find((l) => l.degree === "MINUTE").wave, "NO_COUNT");
  assert.equal(l50.find((l) => l.degree === "MINUTE").read, false);
  assert.equal(l50.find((l) => l.degree === "MINOR").wave, "W1");
});

test("levels: W3 extension / W4 and W2 retrace, rounded to 0.25; next = first untouched; touch at the bar close", () => {
  const { lines, meta } = build();
  const at = (deg, i) => lines.find((l) => l.degree === deg && barIdx(l.barUtc) === i);
  // MINOR W3 from 4900, W1 = 200: 0.618 / 1.0 / 1.618
  const w3 = at("MINOR", 180);
  assert.equal(w3.wave, "W3"); assert.equal(w3.direction, "DOWN");
  assert.deepEqual(w3.levels.map((x) => x.price), [4776.5, 4700, 4576.5]);
  assert.equal(w3.invalidation.price, 4900); assert.equal(w3.invalidation.when, "CLOSE_ABOVE");
  assert.ok(w3.levels[0].touched && w3.levels[1].touched && !w3.levels[2].touched);
  assert.deepEqual(w3.nextLevel, { ratio: 1.618, price: 4576.5 });
  const bars = makeBars();
  const j = bars.findIndex((b, i) => i > 100 && b.low <= 4776.5);
  assert.equal(w3.levels[0].touchedAtUtc, new Date((bars[j].time + 600) * 1000).toISOString());
  // MINOR W4: retrace of W3 4900 -> 4500, nothing at/past the W1 end 4800 (kill, close above)
  const n3 = meta.points.find((p) => p.id === "n3");
  const w4 = at("MINOR", barIdx(n3.confirmedAtUtc) - 1);
  assert.equal(w4.wave, "W4"); assert.equal(w4.direction, "UP");
  assert.deepEqual(w4.levels.map((x) => x.price), [4652.75, 4700, 4747.25]);
  assert.equal(w4.invalidation.price, 4800); assert.equal(w4.invalidation.rule, "P1.3_W4_INTO_W1_TERRITORY");
  // MINUTE W2: retrace of (i) 4900 -> 4800, kill above the W1 start 4900
  const m1 = meta.points.find((p) => p.id === "m1");
  const w2 = at("MINUTE", barIdx(m1.confirmedAtUtc) - 1);
  assert.equal(w2.wave, "W2"); assert.deepEqual(w2.levels.map((x) => x.price), [4838.25, 4850, 4861.75, 4878.5]);
  assert.equal(w2.invalidation.price, 4900); assert.equal(w2.invalidation.when, "CLOSE_ABOVE");
  assert.equal(w2.expectedNext.wave, "W3");
});

// Synthetic W4 overlap: Minute (iv) 4820 above (i) 4800.
const OVERLAP_PATH = PATH.map(([i, p]) => [i, i === 193 ? 4820 : p]);
function overlapDoc() { const d = makeDoc(); d.points.find((p) => p.id === "m4").price = 4820; return d; }

test("countKilled: true from the first 10m close past the kill line, before the wave completes; resets on the next wave", () => {
  const doc = overlapDoc();
  const bars = makeBars(OVERLAP_PATH);
  for (const policy of ["RULEBOOK", "OWNER_ACCEPTED"]) {
    const { lines, meta } = build(doc, bars, { w4OverlapPolicy: policy });
    assert.ok(meta.ownerRuleFlags.some((f) => f.rule === "P1.3_W4_IN_W1_TERRITORY" && f.point === "m4"));
    const w4 = lines.filter((l) => l.degree === "MINUTE" && l.wave === "W4");
    // while the W4 runs the line is the rulebook W1 end, whatever the policy (no peeking at the W4 point)
    assert.ok(w4.every((l) => l.invalidation.price === 4800 && l.invalidation.rule === "P1.3_W4_INTO_W1_TERRITORY" && l.countRevived === null));
    const killed = w4.filter((l) => l.countKilled);
    assert.ok(killed.length > 0, policy);
    const ki = barIdx(killed[0].killedAtUtc) - 1;
    assert.ok(bars[ki].close > 4800 && bars[ki - 1].close <= 4800);
    assert.ok(w4.filter((l) => barIdx(l.barUtc) < ki).every((l) => !l.countKilled));
    // revived from the W4 point's confirmation close, never before
    const m4 = meta.points.find((p) => p.id === "m4");
    const w5 = lines.filter((l) => l.degree === "MINUTE" && l.wave === "W5");
    assert.ok(w5.every((l) => !l.countKilled));
    assert.equal(w5[0].barCloseUtc, m4.confirmedAtUtc);
    assert.equal(w5[0].countRevivedAtUtc, m4.confirmedAtUtc);
    assert.equal(w5[0].countRevived.killedAtUtc, killed[0].killedAtUtc);
    assert.equal(w5[0].countRevived.rule, policy === "OWNER_ACCEPTED" ? "W4_OVERLAP_OWNER_ACCEPTED_AFTER_CONFIRM" : "OWNER_LABEL_CONFIRMED_AFTER_KILL");
    if (policy === "OWNER_ACCEPTED") assert.equal(w5[0].countRevived.ownerAcceptedKillLine, 4860);
    assert.ok(lines.filter((l) => Date.parse(l.barCloseUtc) < Date.parse(m4.confirmedAtUtc)).every((l) => l.countRevived === null));
  }
  // the owner file's policy is the build default
  assert.deepEqual(build({ ...doc, w4Overlap: { policy: "OWNER_ACCEPTED" } }, bars).lines, build(doc, bars, { w4OverlapPolicy: "OWNER_ACCEPTED" }).lines);
});

test("NO PEEKING with a W4 overlap: reads up to bar t are byte-identical when every bar and point after t is removed", () => {
  const bars = makeBars(OVERLAP_PATH);
  for (const policy of ["RULEBOOK", "OWNER_ACCEPTED"]) {
    const full = build(overlapDoc(), bars, { w4OverlapPolicy: policy }).lines;
    for (let t = 186; t <= 260; t += 2) {
      const doc = overlapDoc();
      doc.points = doc.points.filter((p) => azToUtcMs(p.dateAz, p.timeAz) <= (T0 + t * 600) * 1000);
      const cut = build(doc, bars.slice(0, t + 1), { w4OverlapPolicy: policy }).lines;
      assert.equal(toJsonl(cut), toJsonl(full.filter((l) => barIdx(l.barUtc) <= t)), `${policy} cut at bar ${t}`);
    }
  }
});

test("anchorOnly points (before the window) are known from the start; inside the window they are refused", () => {
  const doc = makeDoc();
  doc.window.fromAz = "2026-10-20";
  Object.assign(doc.points[0], { anchorOnly: true, dateAz: "2026-10-18", timeAz: "05:00" });
  const { meta } = build(doc);
  assert.equal(meta.points.find((p) => p.id === "n0").confirmedAtUtc, "BEFORE_HISTORY");
  const bad = makeDoc(); bad.points[2].anchorOnly = true;
  assert.throws(() => build(bad), /anchorOnly is allowed only before the window/);
});

test("owner file shape is checked (alternation, chain)", () => {
  const d = makeDoc(); d.points[2].hl = "LOW";
  assert.throws(() => validateOwnerDoc(d), /OWNER_POINTS_INVALID/);
  const e = makeDoc(); e.points[3].ends = { count: "MINOR-DOWN", wave: "W4" };
  assert.throws(() => validateOwnerDoc(e), /must end the wave/);
});

test("the repo owner file (owner labels, no bars) is valid and matches the sheet / #986 list", () => {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_POINTS, "utf8"));
  assert.equal(validateOwnerDoc(doc), true);
  assert.equal(doc.source, "OWNER_LABELS_HINDSIGHT");
  const by = (d) => doc.points.filter((p) => p.degree === d).map((p) => p.price);
  assert.deepEqual(by("MINOR"), [7977.25, 7670, 7975.5, 6964.25, 7508, 6922.25]);
  assert.deepEqual(by("MINUTE"), [7964.25, 7724, 7899.75, 7393.5, 7749, 6964.25, 7383.25, 7047.75, 7508, 7385, 7501.75, 7052.5, 7193.25, 6922.25]);
  assert.equal(doc.confirmation.status, "OWNER_APPROVED");
  assert.equal(doc.confirmation.ownerApproval.words, "Let's do that 23.6 rule to start with");
  assert.equal(doc.w4Overlap.policy, "OWNER_ACCEPTED");
  const iv = doc.points.find((p) => p.id === "minute-iv-1211");
  assert.deepEqual([iv.price, iv.timeAz, iv.ownerHandPrice, iv.ownerHandTimeAz], [7193.25, "09:30", 7191.5, "09:15"]);
  assert.ok(!("bars" in doc));
});

test("running rows (Minor 1 up, Minute (i) up high so far 7383.75) are never wave points: the wave after 6922.25 stays in progress", () => {
  const doc = JSON.parse(fs.readFileSync(DEFAULT_POINTS, "utf8"));
  assert.ok(!doc.points.some((p) => p.price === 7383.75));
  assert.ok(doc.notPoints.some((p) => p.price === 7383.75 && p.status === "RUNNING_HIGH_SO_FAR"));
  for (const d of ["MINOR", "MINUTE"]) {
    const last = doc.points.filter((p) => p.degree === d).at(-1);
    assert.equal(last.price, 6922.25); assert.equal(last.starts.wave, "W1");
  }
  const a = makeDoc(); const b = makeDoc();
  b.notPoints = [{ degree: "MINUTE", label: "(i) up", hl: "HIGH", ...azOf(390), price: 4590, status: "RUNNING_HIGH_SO_FAR" }];
  assert.deepEqual(build(a).lines, build(b).lines);
  const tail = build(a).lines.filter((l) => l.degree === "MINOR").at(-1);
  assert.equal(tail.wave, "W1"); assert.equal(tail.direction, "UP"); assert.equal(tail.lastPoint.id, "n5"); assert.equal(tail.complete, false);
});

test("confirmation rule is config (owner approved 12/20 11:34 AZ): 0.236 / 10 / 25, overridable", () => {
  const def = build().meta;
  assert.deepEqual(def.confirmation.minPts, { MINUTE: 10, MINOR: 25 }); assert.equal(def.confirmation.ratio, 0.236);
  const strict = build(makeDoc(), makeBars(), { confirmRatio: 0.382 }).meta;
  const t = (m, id) => Date.parse(m.points.find((p) => p.id === id).confirmedAtUtc);
  assert.ok(t(strict, "n3") > t(def, "n3"));
  const doc = makeDoc(); doc.confirmation.minPts = { MINUTE: 10, MINOR: 120 };
  assert.equal(build(doc).meta.points.find((p) => p.id === "n3").threshold, 120);
});

test("job: writes the JSONL + meta from a bars file, dry run writes nothing, output env-configurable", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e22h-"));
  const pf = path.join(dir, "points.json"), bf = path.join(dir, "bars.json"), out = path.join(dir, "out", "h.jsonl");
  fs.writeFileSync(pf, JSON.stringify(makeDoc())); fs.writeFileSync(bf, JSON.stringify(makeBars()));
  const quiet = () => {};
  await runHindsightJob({ argv: ["--points", pf, "--bars-file", bf, "--dry-run"], env: { ENGINE22_HINDSIGHT_OUT: out }, log: quiet });
  assert.equal(fs.existsSync(out), false);
  const r = await runHindsightJob({ argv: ["--points", pf, "--bars-file", bf], env: { ENGINE22_HINDSIGHT_OUT: out }, log: quiet });
  assert.equal(fs.readFileSync(out, "utf8").trim().split("\n").length, 2 * N);
  const meta = JSON.parse(fs.readFileSync(out.replace(/\.jsonl$/, ".meta.json"), "utf8"));
  assert.equal(meta.label, "hindsight labels"); assert.equal(meta.outputSha256, r.meta.outputSha256);
  const r2 = await runHindsightJob({ argv: ["--points", pf, "--out", out], env: {}, log: quiet, loadBars: async () => ({ contract: "SYNTH", bars: makeBars() }) });
  assert.equal(r2.meta.outputSha256, meta.outputSha256);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("contract check: ESH7 and ESH2027 are the same contract; a different contract still fails (server run 12/20)", async () => {
  const { sameContract } = await import("../jobs/buildEngine22HindsightHistory.js");
  assert.equal(sameContract("ESH7", "ESH2027"), true);
  assert.equal(sameContract("ESH2027", "ESH7"), true);
  assert.equal(sameContract("ESZ6", "ESH2027"), false);
});
