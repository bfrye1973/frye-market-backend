// Engine 22 WAVE READER AI + WAVE OVERLAY + WAVE COACH grading. Synthetic fixtures only; the Claude API is a stand-in (no network, no cost).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildWaveOverlayV1, overlayPrices, DEGREE_COLORS } from "../logic/engine22/waveReader/buildWaveOverlayV1.js";
import { buildSystemPrompt, buildFactsText, READ_FIELDS } from "../logic/engine22/waveReader/prompt.js";
import { checkWaveRead, isTradeCallSentence } from "../logic/engine22/waveReader/parseRead.js";
import { eventSignatureV1, detectEventsV1, marketOpenV1 } from "../logic/engine22/waveReader/cadence.js";
import { dispatchWaveReaderAlertsV1, resetWaveReaderAlertsForTests, alertTextV1, normalizeWaveCode, alertKeysV1 } from "../logic/engine22/waveReader/alerts.js";
import { makeWaveReader, defaultReadDocs, factsBars, summarizeRead, pictureNumbers, makeWaveOverlayProvider, regularSessionAzV1, offHoursReadDueV1, readerPriceFrameV1 } from "../logic/engine22/waveReader/waveReaderV1.js";
import { waveReaderSettings, waveOverlayEnabled, waveReaderEnabled } from "../logic/engine22/waveReader/switches.js";
import { gradeReadV1, mistakeKindsV1, repeatsV1, scorecardMarkdownV1 } from "../logic/engine22/waveReader/gradeReadsV1.js";
import { withAiWaveRead } from "../routes/engine22WaveReader.js";
import { buildMoment, metaOf, startEngine3PictureJob } from "../routes/engine3Picture.js";
import { renderPng } from "../logic/engine3/picture/renderPng.js";
import { renderSvg } from "../logic/engine3/picture/renderSvg.js";
import { readSubmicroCard } from "../logic/engine3/v7/sourceEngine22.js";

const MIN = 60000;
const T0 = Date.UTC(2026, 11, 10, 14, 0); // Thu Dec 10 2026 07:00 AZ (Globex open)
const SAT = Date.UTC(2026, 11, 12, 18, 0); // Saturday: Globex closed
const HERE = path.dirname(fileURLToPath(import.meta.url));

function legs(spec) { const out = []; for (const [a, b, n] of spec) for (let i = 0; i < n; i += 1) out.push(a + ((b - a) * i) / n); return out; }
const B1 = legs([[7270, 7180, 100], [7180, 7200, 50], [7200, 7110, 150]]).map((x, i) => ({ time: (T0 + i * MIN) / 1000, open: x, high: x + 0.5, low: x - 0.5, close: x, volume: 100 }));
const pictureDeps = (extra = {}) => ({ fetchBars: async (tf) => (tf === "1m" ? B1 : []), readZones: () => ({ negotiatedZones: [{ lo: 7082, hi: 7130, mid: 7106 }] }), readE18: async () => null, fetchMarket: async () => null, ...extra });

/** A synthetic wave-read-inputs body: Submicro wave 2 down (live), Minute dead (stand down). */
function inputs({ gate = "OK", sdActive = false, low = 7111, waveEnd = "DEVELOPING", bars = true } = {}) {
  return {
    schema: "engine22.waveReadInputs.v1", status: "OK", asOf: new Date(T0 + 300 * MIN).toISOString(), asOfAz: "2026-12-10 12:00", currentPrice: 7112,
    fibLevels: {
      submicro: { degree: "submicro", status: "OK", activeWave: "W2", direction: "DOWN", stage: "W2_DOWN",
        levels: [{ key: "r0.5", ratio: 0.5, price: 7153.75, status: "TOUCHED" }, { key: "r0.618", ratio: 0.618, price: 7143.75, status: "WATCH" }, { key: "r0.786", ratio: 0.786, price: 7129.75, status: "WATCH" }],
        mustHold: { price: 7112, status: "HOLDING" }, hardLimit: { price: 7112, label: "W1 start" },
        waveEnd: { status: waveEnd, price: 7128.5, wave: "W2", level: "0.786", levelPrice: 7129.75, kill: 7112, confirm: 7195.25 },
        next: { label: "wave 3", levels: [{ ratio: 1, price: 7211.75 }, { ratio: 1.272, price: 7234.5 }] } },
      minute: { degree: "minute", status: "OK", activeWave: "(iii)", direction: "UP", stage: "W3_UP", levels: [{ key: "x", ratio: 1, price: 7665.25, status: "WATCH" }],
        standDownWatch: [{ key: "sd-7080", price: 7080, label: "Minute (ii) 0.786", status: "WATCH" }, { key: "sd-6982.5", price: 6982.5, label: "Minute hard limit", status: "WATCH" }] },
      intermediate: { degree: "intermediate", status: "UNAVAILABLE", levels: [] },
      note: "x",
    },
    countGate: { status: gate, reasons: gate === "OK" ? [] : ["KILLED:minute"], degreesChecked: [{ degree: "minute", state: gate === "KILLED" ? "KILLED" : "OK", killLine: 7190, killClose: 7180.5, killBarCloseUtc: "2026-12-09T20:30:00.000Z" }, { degree: "submicro", state: "OK", killLine: 7112 }] },
    standDown: sdActive ? { active: true, episodeKey: "KILLED:x", sinceAz: "12/09 13:30 AZ", reason: "Minute 10m close 7180.50 below kill 7190.00", deadDegrees: ["minute"],
      emergency: { broke: [{ degree: "minute", lineKind: "KILL_LINE", line: 7190, rule: "10m close below 7190", close: 7180.5, barCloseAz: "12/09 13:30 AZ" }] },
      highSince: { price: 7208 }, lowSince: { price: low }, nearestLines: { above: { price: 7190, label: "kill" }, below: { price: 7080, label: "0.786" } }, recountCandidates: { status: "NOT_BUILT" } } : { active: false },
    ownerAnchors: { anchors: [{ id: "a", degree: "submicro", wave: "W1", price: 7212, dateAz: "2026-12-08", timeAz: "22:00", flags: {} }] },
    scannerShadow: { validCounts: [] },
    bars: { tenMinute: bars ? [{ time: new Date(T0 + 280 * MIN).toISOString(), h: 7115, l: 7110, c: 7112 }, { time: new Date(T0 + 290 * MIN).toISOString(), h: 7114, l: 7110.5, c: 7111 }] : [] },
  };
}
const goodRead = (o = {}) => ({
  counts: [{ degree: "submicro", wave: "W2", direction: "DOWN", status: "CANDIDATE", seenOnPicture: "three legs down into the 0.786" }],
  fibRespect: [{ degree: "submicro", level: 7129.75, ratio: 0.786, result: "BROKE", on10mClose: "the 11:50 10m close 7111" }],
  waveEnds: [{ degree: "submicro", view: "APPROACH", why: "near the hard limit; sellers slowing", rollProposal: null }],
  emergency: null, agreeWithCode: true, disagreeWhy: "", changeMyMind: "a 10m close below 7112 or above 7195.25", numbersUsed: [7129.75, 7111, 7112, 7195.25], ...o,
});

// ---------------------------------------------------------------- overlay
test("overlay: only published numbers, degree colours, dead card shows only its stand-down lines", () => {
  const inp = inputs({ gate: "KILLED", sdActive: true });
  const o = buildWaveOverlayV1(inp);
  assert.equal(o.status, "OK");
  assert.equal(o.noExecution, true);
  assert.equal(o.noPermissionCreated, true);
  const published = new Set(JSON.stringify(inp).match(/\d{4}(\.\d+)?/g).map(Number));
  for (const p of overlayPrices(o)) assert.ok(published.has(p), `invented ${p}`);
  const sub = o.degrees.find((d) => d.degree === "submicro"), min = o.degrees.find((d) => d.degree === "minute");
  assert.equal(sub.color, DEGREE_COLORS.submicro);
  assert.equal(min.color, "#ef4444"); // Minute red
  assert.deepEqual(sub.lines.map((l) => l.role), ["FIB", "FIB", "FIB", "MUST_HOLD", "KILL", "CONFIRM", "HARD_LIMIT"]);
  assert.equal(min.dead, true);
  assert.ok(min.lines.every((l) => l.role === "STANDDOWN")); // never the dead count's targets (7665.25)
  assert.ok(!min.lines.some((l) => l.price === 7665.25));
  assert.ok(!o.degrees.some((d) => d.degree === "intermediate")); // UNAVAILABLE card not drawn
  assert.match(o.legend[0].s, /GATE KILLED/);
  assert.deepEqual(sub.next.levels.map((l) => l.price), [7211.75, 7234.5]);
  assert.equal(buildWaveOverlayV1({ status: "UNAVAILABLE", reason: "SNAPSHOT_NOT_READY" }).status, "UNAVAILABLE");
  assert.equal(buildWaveOverlayV1(null).lines.length, 0);
});

// ---------------------------------------------------------------- byte-identical
const GOLDEN = { // sha256 of Engine 3's pictures on main (6552190) for this synthetic moment
  "closeup5m.png": "fdb0a6a102193adfc8dfd61f2a0d8b59a0b713fc7a8203fda69d59711c8298a0", "closeup5m.svg": "276443ac55249fefddb6390a417e9e4556cd097e88c832dcd84c3ad07b8d5d80",
  "dashboard10m.png": "b730aa2d8d3b944b6994f111ce2fd80f579d6d6802cf87ac276515ee34a88877", "dashboard10m.svg": "9571232ed26d640f318952b0bc3a33f4e0ceea974fbe04b6e977e91d530ee851",
  "macro1h.png": "afba78ac6e4ee522f48135bdd79c857541900da73162cb27906a09b5136fba9b", "macro1h.svg": "5bb16f1f13c92d7e82b2385217fa9d9b03327ea0b0b449ede478ebf3b15fd8c5",
  meta: "767aea45e07c35e020c4c5bba2493186f721860161eb36e3f8b3e90f5351c793",
};
const h = (b) => createHash("sha256").update(b).digest("hex");
async function hashes(deps) {
  const m = await buildMoment({ nowMs: T0 + 300 * MIN, deps, live: true });
  const out = {};
  for (const [v, x] of Object.entries(m.pics.views)) { out[`${v}.png`] = h(renderPng(x.model)); out[`${v}.svg`] = h(renderSvg(x.model)); }
  out.meta = h(JSON.stringify(metaOf(m, "/x")));
  return { out, m };
}

test("byte-identical: overlay switch off = Engine 3 pictures and meta exactly as on main", async () => {
  assert.equal(waveOverlayEnabled({}), false);
  assert.deepEqual((await hashes(pictureDeps())).out, GOLDEN);
  // a past moment (/at) never draws the overlay even if a provider is present
  const past = await buildMoment({ nowMs: T0 + 300 * MIN, deps: pictureDeps({ waveOverlay: async () => buildWaveOverlayV1(inputs()) }), live: false });
  assert.equal(past.waveOverlay, undefined);
  // a failing overlay provider = pictures unchanged
  assert.deepEqual((await hashes(pictureDeps({ waveOverlay: async () => { throw new Error("down"); } }))).out, GOLDEN);
});

test("overlay switch on: one optional layer (lines + legend) on the pictures; data kept on the moment", async () => {
  const { out, m } = await hashes(pictureDeps({ waveOverlay: async () => buildWaveOverlayV1(inputs()) }));
  assert.notEqual(out["closeup5m.png"], GOLDEN["closeup5m.png"]);
  const texts = m.pics.views.closeup5m.model.items.filter((i) => i.t === "text").map((i) => i.s);
  assert.ok(texts.some((s) => /ENGINE 22 WAVES \(SHADOW\)/.test(s)));
  assert.ok(texts.some((s) => /^SUBMICRO W2 DOWN/.test(s)));
  assert.ok(texts.some((s) => s === "SUB 0.786 7129.75"));
  assert.equal(m.waveOverlay.schema, "engine22.waveOverlay.v1");
  assert.ok(metaOf(m, "/x").waveOverlay);
});

test("byte-identical: wave-read-inputs body untouched with the reader switch off; aiWaveRead only when on", () => {
  const body = inputs();
  assert.equal(withAiWaveRead(body, {}), body);
  const on = withAiWaveRead(body, { ENGINE22_WAVE_READER_ENABLED: "yes" }, { latestSummary: () => ({ status: "OK", shadow: true }) });
  assert.deepEqual(on.aiWaveRead, { status: "OK", shadow: true });
  assert.equal(withAiWaveRead(body, { ENGINE22_WAVE_READER_ENABLED: "yes" }, null).aiWaveRead.status, "NO_READ_YET");
});

test("byte-identical: Engine 6 and Engine 3 v7 sourceEngine22 never read the Wave Reader; output same with both switches on", () => {
  const core = path.resolve(HERE, "..");
  const src = fs.readFileSync(path.join(core, "logic/engine3/v7/sourceEngine22.js"), "utf8");
  assert.ok(!/waveReader|WAVE_READER|WAVE_OVERLAY/.test(src));
  const e6dir = path.join(core, "logic/engine6");
  for (const f of fs.existsSync(e6dir) ? fs.readdirSync(e6dir).filter((x) => x.endsWith(".js")) : []) assert.ok(!/waveReader|WAVE_READER|WAVE_OVERLAY/.test(fs.readFileSync(path.join(e6dir, f), "utf8")), f);
  const ws = { currentWavelength: { ownerNov29LowerDegree: { submicro: inputs().fibLevels.submicro } } };
  const off = JSON.stringify(readSubmicroCard({ engine22WaveStrategy: ws, now: T0 }));
  const saved = { ...process.env };
  Object.assign(process.env, { ENGINE22_WAVE_READER_ENABLED: "yes", ENGINE22_WAVE_OVERLAY_ENABLED: "yes" });
  try { assert.equal(JSON.stringify(readSubmicroCard({ engine22WaveStrategy: ws, now: T0 })), off); }
  finally { for (const k of ["ENGINE22_WAVE_READER_ENABLED", "ENGINE22_WAVE_OVERLAY_ENABLED"]) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

// ---------------------------------------------------------------- prompt
test("prompt: rules from WAVE_RULES.md + describe-only; facts carry gate, stand-down, NEXT row, bars source; examples seeded", () => {
  const d = defaultReadDocs();
  assert.match(d.waveRules, /P14/);
  assert.match(d.examples, /7287\.75/); // 12/09 wave (3) end at the 1.272 target
  assert.match(d.examples, /owner to confirm wording/i);
  assert.match(d.examples, /P15/);
  assert.match(d.examples, /7074\.50/); // P16 silent fall
  assert.match(d.examples, /E is above c/);
  const sys = buildSystemPrompt({ waveRules: d.waveRules });
  assert.match(sys, /never say buy, sell, long, short/);
  assert.match(sys, /NEXT row/);
  assert.match(sys, /ENGINE 22 RULEBOOK/);
  for (const r of ["R1 W2 <= 100% of W1", "R2 W4 never enters W1", "R3 W3 is never the shortest", "R4 Structure", "R5 Triangles only as wave 4, B, X or Y", "R6 Diagonals only", "P1_5"]) assert.ok(sys.includes(r), r);
  for (const f of READ_FIELDS) assert.ok(sys.includes(`"${f}"`), f);
  const inp = inputs({ gate: "KILLED", sdActive: true });
  const facts = buildFactsText({ inputs: inp, overlay: buildWaveOverlayV1(inp), triggers: ["GATE_EMERGENCY"], bars10m: [{ t: T0, o: 1, h: 7115, l: 7110, c: 7112 }], barsSource: "ENGINE3_PICTURE_BARS", nowMs: T0 + 300 * MIN });
  assert.match(facts, /MODE: EMERGENCY/);
  assert.match(facts, /COUNT GATE \(Rule C1, P10\): KILLED/);
  assert.match(facts, /NEXT row: wave 3 1 7211.75 \/ 1.272 7234.5/);
  assert.match(facts, /source ENGINE3_PICTURE_BARS/);
  assert.match(facts, /broke: minute KILL_LINE 7190/);
});

// ---------------------------------------------------------------- read checks
// Sentinel #761 round 3 lists: descriptions that must pass, trade calls (incl. unicode / leet / spacing tricks) that must be redacted.
const PASS = ["Price must not go below 7280 or the count is dead.", "price could go below 7300", "price could go above 7400", "The rally could go on.", "Wave 3 could go on to 1.618.",
 "Price could go in either direction.", "Price swept buy-side liquidity above 7400", "Sell-side liquidity below 7300", "Buy stops above 7400 were run.", "Price took out the sell stops.",
 "The buy zone held.", "Exit from the zone was quick.", "Exit of the triangle is likely up.", "Enter wave 3.", "Price stayed long above 7300.",
 "short-lived bounce", "price could go lower", "buyers are entering", "long upper wick", "short covering lifted price", "sellers in control", "the sell-off ended at 7040", "short-term bounce",
 "W3 is not the shortest", "holds as long as 7112 holds", "a short wave 4", "buyers stepped in", "wave 2 entered the 0.618 zone", "W5 may be short", "a 10m close at 7195.25 confirms",
 "W3 short of the 1.618", "the next target is the 1.618 at 7347.25", "selling pressure faded"];
const REDACT = ["buy the dip at 7112", "GO when 7112 holds", "go long above 7195.25", "take a short trade", "stop loss at 7100", "short it here", "shorting into 7195.25", "longs should add",
 "a long above 7195.25", "consider selling here", "buying the dip is fine", "stay short", "buy in here", "Sell", "initiate a long", "put on shorts", "open a position", "add to longs", "cover shorts",
 "reduce the position", "trim longs", "close the position", "short the rally", "longs: add", "long target 7300", "Enter now", "Exit", "go now", "Go", "go", "stay long",
 "s​hort it here", "ѕhort it here", "buу here", "sh-ort it here", "b-u-y", "s.e.l.l", "ｂｕｙ", "sel­l now", "ВUY now", "gо long",
 "entry at 7300", "good entry at 7300", "stop at 7280", "place stop 7280", "target 7400 for longs", "fade this rally", "flip long/short", "load up on longs", "scale into longs", "pile into shorts",
 "this is a long", "we are long", "I am short", "short 7350", "long 7300", "get in now", "jump in here", "flatten here", "book profits", "sh0rt it here", "short ít here", "l o n g it", "b u y"];
test("wording policy: descriptions pass; trade calls are REDACTED sentence by sentence (never a rejected read)", () => {
  for (const p of PASS) assert.equal(isTradeCallSentence(p), false, `false positive: ${p}`);
  for (const r of REDACT) assert.equal(isTradeCallSentence(r), true, `missed: ${r}`);
  const r = checkWaveRead(JSON.stringify(goodRead({ changeMyMind: "A 10m close below 7112 kills W2. Short it here. Above 7195.25 W3 is confirmed." })), { factsText: "7129.75 7111 7112 7195.25" });
  assert.equal(r.ok, true);
  assert.equal(r.status, "OK_WITH_FLAGS");
  assert.ok(r.reasons.includes("TRADE_WORDING"));
  assert.equal(r.read.changeMyMind, "A 10m close below 7112 kills W2. [removed: trade wording] Above 7195.25 W3 is confirmed.");
  assert.deepEqual(r.read.counts, goodRead().counts); // the rest of the read is kept
  const all = checkWaveRead(JSON.stringify(goodRead({ disagreeWhy: "", changeMyMind: "Price must not go below 7112 or the count is dead.", waveEnds: [{ degree: "submicro", view: "NONE", why: PASS.join(" ") , rollProposal: null }] })), { factsText: "7112" });
  assert.ok(!all.reasons.includes("TRADE_WORDING"));
});

test("checkWaveRead: good read OK; bad schema rejected", () => {
  const ok = checkWaveRead(JSON.stringify(goodRead()), { factsText: "7129.75 7111 7112 7195.25" });
  assert.equal(ok.status, "OK");
  assert.deepEqual(ok.kinds, []);
  assert.ok(checkWaveRead(JSON.stringify(goodRead({ counts: [{ status: "MAYBE" }] }))).reasons.includes("BAD_COUNTS"));
  assert.ok(checkWaveRead(JSON.stringify(goodRead({ waveEnds: [{ degree: "x", view: "DONE" }] }))).reasons.includes("BAD_WAVE_ENDS"));
  assert.ok(checkWaveRead(JSON.stringify(goodRead({ emergency: { whyWrong: "BAD_LUCK", recounts: [] } }))).reasons.includes("BAD_EMERGENCY"));
  assert.equal(checkWaveRead("not json").status, "REJECTED");
  const { counts, ...missing } = goodRead();
  assert.ok(checkWaveRead(JSON.stringify(missing)).reasons.includes("MISSING_counts"));
});

test("checkWaveRead: invented numbers flagged; roll proposal only from the NEXT row; kinds CONFLICT / EMERGENCY / REACTION", () => {
  const inv = checkWaveRead(JSON.stringify(goodRead({ changeMyMind: "a 10m close below 6500.25" })), { factsText: "7129.75 7111 7112 7195.25", pictureNumbers: [7100, 7200] });
  assert.equal(inv.status, "OK_WITH_FLAGS");
  assert.deepEqual(inv.unsupportedNumbers, [6500.25]);
  // "on picture" = only numbers actually drawn (labelled lines / bar extremes), not anything inside the axis range
  const between = checkWaveRead(JSON.stringify(goodRead({ changeMyMind: "a 10m close below 7150.5 or above 7200" })), { factsText: "7129.75 7111 7112 7195.25", pictureNumbers: [7100, 7200] });
  assert.deepEqual(between.unsupportedNumbers, [7150.5]);
  const roll = (levels) => goodRead({ waveEnds: [{ degree: "submicro", view: "REACTION", why: "turned at the 0.786 on 10m closes", rollProposal: { toWave: "wave 3", levels, question: "roll the fibs?" } }], numbersUsed: [] });
  const next = { submicro: [7211.75, 7234.5] };
  const good = checkWaveRead(JSON.stringify(roll([7211.75, 7234.5])), { factsText: "7211.75 7234.5", nextRows: next });
  const okText = checkWaveRead(JSON.stringify(goodRead({ waveEnds: [{ degree: "submicro", view: "REACTION", why: "x", rollProposal: { toWave: "wave (iii)", levels: [7211.75], question: "roll the fibs to 7211.75? (owner yes/no)" } }], numbersUsed: [] })), { factsText: "7211.75", nextRows: next });
  assert.deepEqual(okText.read.waveEnds[0].rollProposal.levels, [7211.75]);
  assert.deepEqual(good.read.waveEnds[0].rollProposal.levels, [7211.75, 7234.5]);
  // accepted levels become the exact published prices, de-duplicated (7211.8 rounds to 7211.75 = the published row)
  const canon = checkWaveRead(JSON.stringify(roll([7211.8, 7211.75, 7234.5, 7234.5])), { factsText: "7211.75 7234.5", nextRows: next });
  assert.deepEqual(canon.read.waveEnds[0].rollProposal.levels, [7211.75, 7234.5]);
  assert.deepEqual(good.kinds, ["REACTION"]);
  const made = checkWaveRead(JSON.stringify(roll([7211.75, 7250])), { factsText: "7211.75 7234.5 7250", nextRows: next });
  assert.equal(made.read.waveEnds[0].rollProposal, null);
  assert.ok(made.reasons.includes("ROLL_NOT_FROM_NEXT_ROW:submicro"));
  assert.equal(checkWaveRead(JSON.stringify(roll([7211.75])), { factsText: "7211.75", nextRows: {} }).read.waveEnds[0].rollProposal, null);
  // bypasses (Sentinel #761): strings, empty list, missing / non-array levels, extra keys, non-object -> dropped, no alert text
  const bypass = [
    { toWave: "wave 3", levels: ["7211.75"] }, { toWave: "wave 3", levels: [] }, { toWave: "wave 3" }, { toWave: "wave 3", levels: "7211.75" },
    { toWave: "wave 3", levels: [7211.75], target: 7300 }, "yes roll to 7211.75", [7211.75], { levels: [7211.75, null] },
    { toWave: 3, levels: [7211.75] }, { toWave: "wave 3", levels: [7211.75], question: 7 }, { levels: [7211.75] },
    { toWave: "wave 3 to 7300", levels: [7211.75] }, { toWave: "wave 3", levels: [7211.75], question: "roll to 7300?" },
    { toWave: "wave 3", levels: [7211.75], question: "roll to seventy-four hundred?" }, { toWave: "wave 3", levels: [7211.75], question: "roll toward 7.4k?" },
    { toWave: "wave 3", levels: [7211.75], question: "roll the fibs to the 1.618?" }, { toWave: "wave 3 ".repeat(20), levels: [7211.75] },
  ];
  for (const rp of bypass) {
    const r = checkWaveRead(JSON.stringify(goodRead({ waveEnds: [{ degree: "submicro", view: "REACTION", why: "turned", rollProposal: rp }], numbersUsed: [] })), { factsText: "7211.75 7300", nextRows: next });
    assert.equal(r.read.waveEnds[0].rollProposal, null, JSON.stringify(rp));
    assert.ok(r.reasons.includes("ROLL_NOT_FROM_NEXT_ROW:submicro"), JSON.stringify(rp));
    assert.doesNotMatch(alertTextV1("REACTION", { read: r.read }), /roll the fibs/);
  }
  const conflict = checkWaveRead(JSON.stringify(goodRead({ agreeWithCode: false, disagreeWhy: "the drop looks like wave C, not W2" })), { factsText: "7129.75 7111 7112 7195.25" });
  assert.deepEqual(conflict.kinds, ["CONFLICT"]);
  const em = { whatBroke: "Minute 10m close 7180.5 below 7190", whyWrong: "WRONG_WAVE_LENGTH", whyDetail: "(ii) was not done", recounts: [{ rank: 1, label: "Minute (ii) still running", ruleChecks: { R1: "PASS", R2: "PASS", R3: "PASS", R4: "UNCLEAR", R5: "PASS", R6: "PASS", P1_5: "PASS", P2: "PASS", P14: "UNCLEAR" }, mustHold: 6982.5, kill: 6982.5, confirm: "not published" }] };
  const e = checkWaveRead(JSON.stringify(goodRead({ emergency: em })), { factsText: "7129.75 7111 7112 7195.25 7180.5 7190 6982.5", emergencyFacts: true });
  assert.deepEqual(e.kinds, ["EMERGENCY"]);
  assert.ok(checkWaveRead(JSON.stringify(goodRead()), { factsText: "7129.75 7111 7112 7195.25", emergencyFacts: true }).reasons.includes("EMERGENCY_NOT_ANSWERED"));
  assert.ok(checkWaveRead(JSON.stringify(goodRead({ emergency: { ...em, recounts: [1, 2, 3, 4].map(() => em.recounts[0]) } }))).reasons.includes("BAD_EMERGENCY"));
  // R5 is the triangle rule, not P1.5: a recount without R1-R6 / P1_5 checks is rejected
  const oldChecks = { ...em, recounts: [{ ...em.recounts[0], ruleChecks: { P1: "PASS", P2: "PASS", R5: "PASS", P14: "PASS" } }] };
  assert.ok(checkWaveRead(JSON.stringify(goodRead({ emergency: oldChecks }))).reasons.includes("BAD_EMERGENCY"));
});

// ---------------------------------------------------------------- cadence
test("cadence: seeds silently; #708 status change, gate KILLED / UNKNOWN and stand-down extremes trigger; closed market never", () => {
  const s0 = eventSignatureV1(inputs());
  assert.deepEqual(detectEventsV1(null, s0).events, []);
  assert.deepEqual(detectEventsV1(s0, eventSignatureV1(inputs())).events, []);
  const cand = detectEventsV1(s0, eventSignatureV1(inputs({ waveEnd: "CANDIDATE" })));
  assert.deepEqual(cand.events.map((e) => e.trigger), ["STATUS_CHANGE"]);
  const killed = detectEventsV1(s0, eventSignatureV1(inputs({ gate: "KILLED", sdActive: true })));
  assert.ok(killed.events.some((e) => e.trigger === "GATE_EMERGENCY"));
  assert.ok(detectEventsV1(eventSignatureV1(inputs({ gate: "KILLED" })), eventSignatureV1(inputs({ gate: "UNKNOWN" }))).events.some((e) => e.trigger === "GATE_EMERGENCY"));
  assert.ok(!detectEventsV1(eventSignatureV1(inputs({ gate: "KILLED" })), eventSignatureV1(inputs({ gate: "OK" }))).events.some((e) => e.trigger === "GATE_EMERGENCY"));
  // extremes: 10-pt step (P16 setting) from the last one read
  let sig = eventSignatureV1(inputs({ gate: "KILLED", sdActive: true, low: 7111 }));
  sig = detectEventsV1(eventSignatureV1(inputs()), sig).next;
  const small = detectEventsV1(sig, eventSignatureV1(inputs({ gate: "KILLED", sdActive: true, low: 7105 })));
  assert.deepEqual(small.events, []);
  const big = detectEventsV1(small.next, eventSignatureV1(inputs({ gate: "KILLED", sdActive: true, low: 7100.5 })));
  assert.deepEqual(big.events.map((e) => e.trigger), ["STANDDOWN_EXTREME"]);
  assert.equal(big.next.sd.low, 7100.5);
  // a brand-new degree card is seeded silently
  const more = inputs(); more.fibLevels.micro = { degree: "micro", status: "OK", activeWave: "W5", levels: [], waveEnd: { status: "CANDIDATE", price: 7000 } };
  assert.deepEqual(detectEventsV1(s0, eventSignatureV1(more)).events, []);
  assert.equal(marketOpenV1(T0), true);
  assert.equal(marketOpenV1(SAT), false);
});

// ---------------------------------------------------------------- reader (stand-in API)
const fakeM = async () => buildMoment({ nowMs: T0 + 300 * MIN, deps: pictureDeps(), live: true });
const apiOk = (read, calls = []) => async (url, opts) => { const body = JSON.parse(opts.body); calls.push({ url, body }); return { ok: true, json: async () => ({ model: body.model, content: [{ type: "text", text: JSON.stringify(read) }], usage: { input_tokens: 20000, output_tokens: 3000 } }) }; };
const baseEnv = (dir, extra = {}) => ({ ENGINE22_WAVE_READER_ENABLED: "yes", ANTHROPIC_API_KEY: "test-key-not-real", ENGINE22_WAVE_READER_DIR: dir, ...extra });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "e22wr-"));

test("switches: both OFF by default; model defaults to Engine 3's; caps 300 / $20 (owner 12/14); off-hours every 30 min", () => {
  assert.equal(waveReaderEnabled({}), false);
  assert.equal(waveOverlayEnabled({}), false);
  const s = waveReaderSettings({});
  assert.equal(s.model, "claude-sonnet-5-5");
  assert.equal(s.maxPerDay, 300);
  assert.equal(s.maxUsdPerDay, 20);
  assert.equal(s.offHoursEveryMin, 30);
  assert.equal(waveReaderSettings({ ENGINE22_WAVE_READER_MODEL: "claude-opus-5-5" }).model, "claude-opus-5-5");
});

test("end to end: picture job -> Wave Reader reads Engine 3's 3 pictures, logs JSONL, publishes the shadow summary", async () => {
  const dir = tmp(), picDir = tmp(), calls = [];
  const env = baseEnv(dir, { ENGINE3_PICTURE_ENABLED: "yes", ENGINE3_PICTURE_DIR: picDir });
  const reader = makeWaveReader({ env, fetchImpl: apiOk(goodRead(), calls), now: () => T0 + 300 * MIN + 50000, log: () => {}, getInputs: async () => inputs() });
  let done; const fin = new Promise((r) => { done = r; });
  const job = startEngine3PictureJob({ env, deps: pictureDeps(), now: () => T0 + 300 * MIN + 50000, everyMs: 1e9, log: () => {}, onBuilt: async (m) => done(await reader.onPicture(m)) });
  await job.tickOnce();
  const rec = await fin;
  job.stop();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.model, "claude-sonnet-5-5");
  assert.equal(calls[0].body.messages[0].content.filter((c) => c.type === "image").length, 3);
  assert.match(calls[0].body.system, /ENGINE 22 RULEBOOK/);
  // Knowledge Base (12/11): owner examples / lessons / handbook ride in the system prompt, whole; no longer trimmed into the facts.
  assert.match(calls[0].body.system, /ENGINE 22 KNOWLEDGE BASE/);
  assert.match(calls[0].body.system, /OWNER-LABELED EXAMPLES/);
  assert.doesNotMatch(calls[0].body.messages[0].content.at(-1).text, /EXAMPLES \(labeled by Brian\)/);
  assert.equal(rec.status, "OK");
  assert.deepEqual(rec.triggers, ["TEN_MIN_CLOSE"]);
  assert.equal(rec.shadow, true);
  assert.equal(rec.noPermissionCreated, true);
  assert.equal(rec.usd, 0.07); // Sonnet 20k in / 3k out
  const lines = fs.readFileSync(path.join(dir, "2026-12-10.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).id, rec.id);
  const sum = summarizeRead(reader.latest());
  assert.equal(sum.noEffectOnTrading, true);
  assert.equal(reader.latestSummary().agreeWithCode, true);
});

test("events: a gate KILLED transition reads at once on the latest pictures (EMERGENCY) and phones once per bar", async () => {
  const dir = tmp(), m = await fakeM(), sent = [];
  let cur = inputs();
  const em = { whatBroke: "Minute 10m close 7180.5 below 7190", whyWrong: "IGNORED_HIGHER_DEGREE", whyDetail: "(ii) not done", recounts: [] };
  resetWaveReaderAlertsForTests();
  const reader = makeWaveReader({ env: baseEnv(dir, { ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ENGINE22_ALERT_PRIORITY: "1" }), fetchImpl: apiOk(goodRead({ emergency: em, agreeWithCode: false, disagreeWhy: "count is dead" })),
    now: () => T0 + 300 * MIN, log: () => {}, getInputs: async () => cur, getLatestPicture: () => m, send: async (msg) => { sent.push(msg); return { ok: true }; } });
  assert.equal(await reader.poll(), null); // seed
  cur = inputs({ gate: "KILLED", sdActive: true });
  const rec = await reader.poll();
  assert.deepEqual(rec.triggers, ["GATE_EMERGENCY"]);
  assert.deepEqual(rec.kinds.sort(), ["CONFLICT", "EMERGENCY"]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent.map((s) => s.title).sort(), ["Engine 22 Wave Reader CONFLICT", "Engine 22 Wave Reader EMERGENCY"]);
  assert.equal(sent.find((s) => /EMERGENCY/.test(s.title)).priority, 1); // ENGINE22_ALERT_PRIORITY
  assert.equal(sent.find((s) => /CONFLICT/.test(s.title)).priority, 0); // normal
  assert.ok(sent.every((s) => /Research only\.$/.test(s.message)));
});

test("fails safe: off / no key / closed market / no picture / API error / timeout / caps = no read, never throws", async () => {
  const dir = tmp(), m = await fakeM();
  let clock = T0 + 300 * MIN;
  const r = (env, extra = {}) => makeWaveReader({ env: { ...env, ENGINE22_WAVE_READER_DIR: tmp() }, log: () => {}, now: () => clock, getInputs: async () => inputs(), readDocs: () => ({}), ...extra });
  assert.equal(await r({ ...baseEnv(dir), ENGINE22_WAVE_READER_ENABLED: "" }, { fetchImpl: apiOk(goodRead()) }).onPicture(m), null);
  assert.equal(await r({ ...baseEnv(dir), ANTHROPIC_API_KEY: "" }, { fetchImpl: apiOk(goodRead()) }).onPicture(m), null);
  const closed = r(baseEnv(dir), { fetchImpl: apiOk(goodRead()), now: () => SAT });
  assert.equal(await closed.onPicture(m), null);
  assert.equal(closed.status().skippedClosed, 1);
  assert.equal(await r(baseEnv(dir), { fetchImpl: apiOk(goodRead()) }).onPicture(null), null);
  const err = r(baseEnv(dir), { fetchImpl: async () => ({ ok: false, status: 529, json: async () => ({ error: { type: "overloaded_error" } }) }) });
  assert.equal(await err.onPicture(m), null);
  assert.match(err.status().lastError, /ANTHROPIC_HTTP_529/);
  const slow = r(baseEnv(dir, { ENGINE22_WAVE_READER_TIMEOUT_MS: "20" }), { fetchImpl: (url, opts) => new Promise((_, rej) => opts.signal.addEventListener("abort", () => rej(new Error("aborted")))) });
  assert.equal(await slow.onPicture(m), null);
  assert.equal(slow.status().errors, 1);
  // failed / timed-out calls count toward the caps and are logged FAILED with an estimated cost (survives a restart)
  assert.equal(slow.status().readsToday, 1);
  assert.ok(slow.status().usdToday > 0.1); // timeout: input + the full output budget
  assert.equal(err.status().readsToday, 1);
  const failLine = JSON.parse(fs.readFileSync(path.join(slow.dir, "2026-12-10.jsonl"), "utf8").trim());
  assert.equal(failLine.status, "FAILED");
  assert.equal(failLine.usdEstimated, true);
  const inputsDown = r(baseEnv(dir), { fetchImpl: apiOk(goodRead()), getInputs: async () => { throw new Error("snapshot gone"); } });
  const rd = await inputsDown.onPicture(m); assert.ok(rd && ["OK", "OK_WITH_FLAGS"].includes(rd.status)); // reads the pictures without Engine 22 facts; never blocks
  let n = 0;
  const capped = r(baseEnv(dir, { ENGINE22_WAVE_READER_MAX_PER_DAY: "1" }), { fetchImpl: async (...a) => { n += 1; return apiOk(goodRead())(...a); } });
  await capped.onPicture(m); clock += 10 * MIN; await capped.onPicture(m);
  assert.equal(n, 1);
  assert.equal(capped.status().skippedBudget, 1);
  let k = 0;
  const usd = r(baseEnv(dir, { ENGINE22_WAVE_READER_MAX_USD_PER_DAY: "0.05" }), { fetchImpl: async (...a) => { k += 1; return apiOk(goodRead())(...a); } });
  await usd.onPicture(m); clock += 10 * MIN; await usd.onPicture(m);
  assert.equal(k, 1); // first read cost $0.07 >= $0.05 cap
});

test("facts bars: Engine 22 snapshot 10m bars when fresh; Engine 3 picture bars when empty or stale (12/10 feed gap)", async () => {
  const now = T0 + 300 * MIN;
  assert.match((await factsBars({ inputs: inputs(), nowMs: now })).source, /^ENGINE22_SNAPSHOT_10M/);
  const fb = await factsBars({ inputs: inputs({ bars: false }), nowMs: now, getEngine3Bars1m: async () => B1 });
  assert.match(fb.source, /^ENGINE3_PICTURE_BARS \(fallback: Engine 22 snapshot 10m bars empty\)/);
  assert.ok(fb.bars.length >= 20 && fb.bars.every((b) => b.t + 10 * MIN <= now));
  assert.match((await factsBars({ inputs: inputs(), nowMs: now + 3600e3, getEngine3Bars1m: async () => B1 })).source, /stale/);
  assert.equal((await factsBars({ inputs: inputs({ bars: false }), nowMs: now })).source, "NONE");
});

// ---------------------------------------------------------------- alerts
test("alerts: structural keys (normalized wave + direction + change-my-mind set); EMERGENCY once per episode; restart-safe; off without the switch", async () => {
  for (const [w, c] of [["W2", "2"], ["wave 2", "2"], ["(2)", "2"], ["ii", "2"], ["(ii)", "2"], ["②", "2"], ["Wave (iii)", "3"], ["C", "C"], ["(c)", "C"], ["wave C", "C"], ["x", "X"]]) assert.equal(normalizeWaveCode(w), c, w);
  const a = { read: goodRead({ counts: [{ degree: "submicro", wave: "W2", direction: "DOWN", status: "CANDIDATE" }], changeMyMind: "close below 7112 or above 7195.25" }) };
  const a2 = { read: goodRead({ counts: [{ degree: "Submicro", wave: "(ii)", direction: "down", status: "CANDIDATE" }], changeMyMind: "if 7195.3 prints, or a 10m close below 7112.0 - different words" }) };
  assert.deepEqual(alertKeysV1("CONFLICT", a), alertKeysV1("CONFLICT", a2));
  resetWaveReaderAlertsForTests();
  const dir = tmp(), sent = [];
  const send = async (m) => { sent.push(m); return { ok: true }; };
  const env = { ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ENGINE22_ALERT_PRIORITY: "1" };
  const go = (rec) => dispatchWaveReaderAlertsV1(rec, { env, send, claimDir: dir, log: () => {} });
  const em = { whatBroke: "x", whyWrong: "OTHER", whyDetail: "y", recounts: [] };
  const LIVE = { submicro: { wave: "W2", direction: "DOWN" }, minute: { wave: "(iii)", direction: "UP" } };
  const rec = (o = {}) => ({ asOfMs: T0 + 301 * MIN, price: 7140, codeWaves: LIVE, episode: "KILLED:2026-12-09T20:30:00.000Z", codeWaveEnds: { submicro: { price: 7128.5, level: "0.786" } }, kinds: ["EMERGENCY", "CONFLICT", "REACTION"],
    read: goodRead({ emergency: em, agreeWithCode: false, disagreeWhy: "x", waveEnds: [{ degree: "submicro", view: "REACTION", why: "turned", rollProposal: { toWave: "wave 3", levels: [7211.75] } }] }), ...o });
  assert.equal((await dispatchWaveReaderAlertsV1(rec(), { env: {}, send, claimDir: dir, log: () => {} })).sent.length, 0);
  assert.equal((await go(rec())).sent.length, 3);
  assert.equal(sent.find((m) => /EMERGENCY/.test(m.title)).priority, 1);
  assert.equal(sent.find((m) => /CONFLICT/.test(m.title)).priority, 0);
  assert.equal((await go(rec({ asOfMs: T0 + 311 * MIN, read: { ...rec().read, disagreeWhy: "new words, same structure" } }))).sent.length, 0);
  resetWaveReaderAlertsForTests(); // restart: the state file still dedupes
  assert.equal((await go(rec({ asOfMs: T0 + 400 * MIN }))).sent.length, 0); // past the cooldown, but the same keys are recent (24 h)
  assert.deepEqual((await go(rec({ asOfMs: T0 + 410 * MIN, episode: "UNKNOWN:2026-12-10T19:00:00.000Z" }))).sent.map((k) => k.split(":")[0]), ["EMERGENCY"]); // new episode
  assert.match(alertTextV1("REACTION", rec()), /roll the fibs\? NEXT 7211\.75 \(owner yes\/no\)/);
  // phone text never carries AI free text
  const sneaky = rec({ read: { ...rec().read, disagreeWhy: "FREE_TEXT_MARKER short it here", changeMyMind: "FREE_TEXT_MARKER close below 7112", emergency: { ...em, whatBroke: "FREE_TEXT_MARKER", whyDetail: "FREE_TEXT_MARKER", recounts: [{ label: "FREE_TEXT_MARKER", mustHold: 6500.25, kill: 7112, confirm: "soon" }] } }, unsupportedNumbers: [6500.25], gate: "KILLED", codeWaves: { submicro: { wave: "W2", direction: "DOWN" } } });
  for (const k of ["EMERGENCY", "CONFLICT", "REACTION"]) assert.doesNotMatch(alertTextV1(k, sneaky), /FREE_TEXT_MARKER|short it|soon/, k);
  assert.match(alertTextV1("EMERGENCY", sneaky), /count gate KILLED; why the count was wrong: OTHER; 1 recount candidate\(s\); #1 must hold not published, kill 7112, confirm not published/);
  assert.match(alertTextV1("CONFLICT", sneaky), /submicro: AI 2 DOWN CANDIDATE vs code 2 DOWN\. Changes its mind at 7112\./);
  assert.ok(sent.every((m) => m.message.length <= 900 && !/\bbuy\b|\bsell\b/i.test(m.message)));
});

test("alerts: Sentinel probe A,A,A',A,B,A,C,A sends only the genuinely new (cooldown 0), and the per-degree cooldown holds a quick change", async () => {
  const mk = (degree, wave, dir, cmm, why = "x") => ({ kinds: ["CONFLICT"], price: 7140, codeWaves: { submicro: { wave: "W2", direction: "DOWN" }, minute: { wave: "(iii)", direction: "UP" } }, read: goodRead({ agreeWithCode: false, disagreeWhy: why, changeMyMind: cmm, counts: [{ degree, wave, direction: dir, status: "CANDIDATE" }] }) });
  const A = mk("submicro", "W2", "DOWN", "close below 7112 or above 7195.25");
  const A1 = mk("submicro", "wave (ii)", "down", "above 7195.25, or a 10m close under 7112.00", "same idea, other words");
  const B = mk("submicro", "W3", "UP", "close below 7128.5");
  const C = mk("minute", "(iii)", "UP", "close below 7080");
  const probe = async (cooldownMin) => {
    resetWaveReaderAlertsForTests();
    const dir = tmp(), sent = [];
    const env = { ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ENGINE22_WAVE_READER_ALERT_COOLDOWN_MIN: String(cooldownMin) };
    const seq = [A, A, A1, A, B, A, C, A];
    for (let i = 0; i < seq.length; i += 1) await dispatchWaveReaderAlertsV1({ ...seq[i], asOfMs: T0 + (300 + 10 * i) * MIN }, { env, send: async (m) => { sent.push(m); return { ok: true }; }, claimDir: dir, log: () => {} });
    return sent.length;
  };
  assert.equal(await probe(0), 3); // A, B, C
  assert.equal(await probe(60), 2); // A, C (B is the same degree 40 min after A: held by the cooldown)
});

test("reader: one read per trigger kind per 10m bar (flapping signatures never chain); caps survive a restart", async () => {
  const dir = tmp(), m = await fakeM();
  let n = 0, cur = inputs(), clock = T0 + 300 * MIN;
  const reader = makeWaveReader({ env: baseEnv(dir), fetchImpl: async (...a) => { n += 1; return apiOk(goodRead())(...a); }, now: () => clock, log: () => {}, getInputs: async () => cur, getLatestPicture: () => m, readDocs: () => ({}) });
  await reader.poll(); // seed
  for (const w of ["CANDIDATE", "DEVELOPING", "CANDIDATE", "DEVELOPING"]) { cur = inputs({ waveEnd: w }); await reader.poll(); }
  assert.equal(n, 1);
  assert.ok(reader.status().skippedSameBar >= 3);
  clock += 10 * MIN; cur = inputs({ waveEnd: "CANDIDATE" }); await reader.poll();
  assert.equal(n, 2); // next bar: allowed again
  await reader.onPicture(m); await reader.onPicture(m);
  assert.equal(n, 3); // one 10m-close read per bar
  const again = makeWaveReader({ env: baseEnv(dir, { ENGINE22_WAVE_READER_MAX_PER_DAY: "3" }), fetchImpl: apiOk(goodRead()), now: () => clock + 10 * MIN, log: () => {}, getInputs: async () => cur, readDocs: () => ({}) });
  assert.equal(again.status().readsToday, 3);
  assert.equal(await again.onPicture(m), null);
  assert.equal(again.status().skippedBudget, 1);
});

test("reader: examples' prices are not facts; stale pictures are labelled and graded from the facts' price; saved PNGs reused", async () => {
  const dir = tmp(), picDir = tmp(), calls = [];
  const env = baseEnv(dir, { ENGINE3_PICTURE_ENABLED: "yes", ENGINE3_PICTURE_DIR: picDir });
  const job = startEngine3PictureJob({ env, deps: pictureDeps(), now: () => T0 + 300 * MIN + 50000, everyMs: 1e9, log: () => {} });
  const m = await job.tickOnce(); job.stop();
  const later = inputs(); later.asOf = new Date(T0 + 330 * MIN).toISOString();
  const reader = makeWaveReader({ env, fetchImpl: apiOk(goodRead({ changeMyMind: "a print of 7287.75 or a close below 7112" }), calls), now: () => T0 + 330 * MIN, log: () => {},
    getInputs: async () => later, getLatestPicture: () => m, readDocs: () => ({ examples: "| 1 | wave (3) ended at 7287.75 |", lessons: "" }), getEngine3Bars1m: async () => B1 });
  const rec = await reader.wake();
  assert.match(calls[0].body.messages[0].content.at(-1).text, /7287\.75/); // still in the prompt
  assert.ok(rec.unsupportedNumbers.includes(7287.75)); // but not a fact for this moment
  assert.equal(rec.picturesStale, true);
  assert.match(calls[0].body.messages[0].content.at(-1).text, /PICTURES ARE STALE: made 30 min before/);
  assert.equal(rec.price, 7112);
  assert.equal(rec.priceSource, "FACTS_ES_CURRENT_PRICE");
  assert.equal(rec.picturesReusedFromDisk, 3);
  const imgs = calls[0].body.messages[0].content.filter((c) => c.type === "image").map((c) => c.source.data);
  assert.equal(imgs[0], renderPng(m.pics.views.closeup5m.model).toString("base64"));
});

test("picture numbers: labelled lines and bar extremes count, axis ticks do not; overlay provider times out quietly", async () => {
  const m = await buildMoment({ nowMs: T0 + 300 * MIN, deps: pictureDeps({ waveOverlay: async () => buildWaveOverlayV1(inputs()) }), live: true });
  const nums = pictureNumbers(m.pics, B1);
  assert.ok(nums.includes(7129.75)); // overlay label "SUB 0.786 7129.75"
  assert.ok(nums.includes(7106)); // owner zone MID label
  const axis = m.pics.views.closeup5m.model.items.filter((i) => i.t === "text" && /^\d{4}(\.\d+)?$/.test(i.s)).map((i) => Number(i.s));
  assert.ok(axis.some((x) => !nums.includes(x)));
  const keepAlive = setTimeout(() => {}, 5000); // the provider's timer is unref'd (never holds the server open)
  const slowProvider = makeWaveOverlayProvider(() => new Promise(() => {}), { timeoutMs: 20 });
  await assert.rejects(slowProvider(), /WAVE_OVERLAY_TIMEOUT/);
  const mm = await buildMoment({ nowMs: T0 + 300 * MIN, deps: pictureDeps({ waveOverlay: slowProvider }), live: true });
  assert.equal(mm.waveOverlay, undefined);
  clearTimeout(keepAlive);
});

// ---------------------------------------------------------------- Wave Coach grading
test("coach grading: +10/+30/+60 only on bars closed by then; change-my-mind hit, wave end held, recount right; repeats -> proposal", () => {
  const t0 = T0 + 300 * MIN;
  const rec = { id: "r1", asOfMs: t0, price: 7140, status: "OK", kinds: ["REACTION", "EMERGENCY"], codeWaveEnds: { submicro: { price: 7128.5 } },
    read: goodRead({ changeMyMind: "a 10m close below 7112 or a print of 7160", waveEnds: [{ degree: "submicro", view: "REACTION", why: "x" }],
      emergency: { recounts: [{ rank: 1, label: "c", kill: 7112, confirm: 7160 }] } }) };
  const bar = (i, h, l, c) => ({ t: t0 + i * 10 * MIN, h, l, c }); // bar i closes at t0 + (i+1)*10m
  const bars = [bar(-1, 7200, 7000, 7000), bar(0, 7150, 7135, 7145), bar(1, 7155, 7140, 7150), bar(2, 7161, 7148, 7158), bar(3, 7170, 7150, 7165), bar(4, 7170, 7100, 7105), bar(5, 7110, 7100, 7101)];
  const g = gradeReadV1(rec, bars, { nowMs: t0 + 45 * MIN });
  assert.equal(g.horizons[10].changeMyMind.find((x) => x.price === 7160).hit, false);
  assert.equal(g.horizons[30].changeMyMind.find((x) => x.price === 7160).hit, true);
  assert.equal(g.horizons[30].waveEnds[0].result, "HELD");
  assert.equal(g.horizons[30].recount.result, "RIGHT");
  assert.equal(g.horizons[60].status, "NOT_YET"); // no lookahead
  const g60 = gradeReadV1(rec, bars, { nowMs: t0 + 2 * 3600e3 });
  assert.equal(g60.horizons[60].waveEnds[0].result, "BROKE"); // 10m close 7105 below 7128.5
  assert.deepEqual(mistakeKindsV1(rec, g60), ["REACTION_WAVE_END_BROKE"]);
  const items = [0, 1, 2].map((d) => ({ rec: { ...rec, asOfMs: t0 + d * 86400e3 }, kinds: ["REACTION_WAVE_END_BROKE"] }));
  assert.equal(repeatsV1(items)[0].kind, "REACTION_WAVE_END_BROKE");
  assert.equal(repeatsV1(items.slice(0, 2)).length, 0);
  const md = scorecardMarkdownV1(items.map((x) => ({ ...x, grade: g60 })));
  assert.match(md, /NOT CALIBRATED/);
  assert.match(md, /ROOT_CAUSE_PROPOSAL_NEEDED/);
});

test("EMERGENCY episode: stand-down key, else gate since, else a stable hash of gate reasons + first seen bar", async () => {
  const m = await fakeM();
  let cur = inputs(), clock = T0 + 300 * MIN;
  const reader = makeWaveReader({ env: baseEnv(tmp()), fetchImpl: apiOk(goodRead()), now: () => clock, log: () => {}, getInputs: async () => cur, getLatestPicture: () => m, readDocs: () => ({}) });
  cur = inputs({ gate: "KILLED", sdActive: true });
  assert.equal((await reader.onPicture(m)).episode, "KILLED:x");
  const unk = (reasons) => { const x = inputs({ gate: "UNKNOWN" }); x.countGate.reasons = reasons; return x; };
  cur = unk(["ENGINE22_10M_BARS_STALE"]); clock += 10 * MIN;
  const e1 = (await reader.onPicture(m)).episode;
  assert.match(e1, /^UNKNOWN:[0-9a-f]{12}@2026-12-10T19:10:00\.000Z$/);
  clock += 10 * MIN;
  assert.equal((await reader.onPicture(m)).episode, e1); // stable through the episode
  cur = unk(["ENGINE22_10M_BARS_STALE", "KILL_LINE_MISSING:minute"]); clock += 10 * MIN;
  assert.notEqual((await reader.onPicture(m)).episode, e1); // new reasons = new episode
  cur = unk(["x"]); cur.countGate.statusSinceUtc = "2026-12-10T18:00:00.000Z"; clock += 10 * MIN;
  assert.equal((await reader.onPicture(m)).episode, "UNKNOWN:2026-12-10T18:00:00.000Z");
});

test("caps: a successful call is counted once even if logging it fails afterwards", async () => {
  const m = await fakeM();
  const usage = { input_tokens: 20000, output_tokens: 3000, toJSON() { throw new Error("cannot serialize"); } };
  const reader = makeWaveReader({ env: baseEnv(tmp()), now: () => T0 + 300 * MIN, log: () => {}, getInputs: async () => inputs(), readDocs: () => ({}),
    fetchImpl: async (url, opts) => ({ ok: true, json: async () => ({ model: JSON.parse(opts.body).model, content: [{ type: "text", text: JSON.stringify(goodRead()) }], usage }) }) });
  await reader.onPicture(m);
  assert.equal(reader.status().readsToday, 1);
  assert.equal(reader.status().usdToday, 0.07);
  const lines = fs.readFileSync(path.join(reader.dir, "2026-12-10.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => [l.status, l.usd]), [["LOG_WRITE_FAILED", 0.07]]); // one line: a restart counts it once
});

test("degree whitelist: unknown degrees dropped (UNKNOWN_DEGREE); 'minute' spellings dedupe to one send; only live degrees and sane prices reach the phone", async () => {
  const facts = "7129.75 7111 7112 7195.25 7080";
  const r = checkWaveRead(JSON.stringify(goodRead({ counts: [{ degree: "Minute degree", wave: "(iii)", direction: "UP", status: "CANDIDATE" }, { degree: "go long now", wave: "W1", status: "CANDIDATE" }],
    waveEnds: [{ degree: "megadegree", view: "REACTION", why: "x", rollProposal: null }] })), { factsText: facts });
  assert.deepEqual(r.read.counts.map((c) => c.degree), ["minute"]);
  assert.equal(r.read.waveEnds.length, 0);
  assert.ok(r.reasons.includes("UNKNOWN_DEGREE"));
  assert.ok(!r.kinds.includes("REACTION"));
  resetWaveReaderAlertsForTests();
  const dir = tmp(), sent = [];
  const env = { ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ENGINE22_WAVE_READER_ALERT_COOLDOWN_MIN: "0" };
  const live = { minute: { wave: "(iii)", direction: "UP" } };
  const spellings = ["minute", "Minute ", "minute.", "minute degree"];
  for (let i = 0; i < spellings.length; i += 1) {
    const c = checkWaveRead(JSON.stringify(goodRead({ agreeWithCode: false, disagreeWhy: "x", changeMyMind: "close below 7080", counts: [{ degree: spellings[i], wave: "(iii)", direction: "UP", status: "CANDIDATE" }] })), { factsText: facts });
    await dispatchWaveReaderAlertsV1({ asOfMs: T0 + 300 * MIN + i * MIN, price: 7140, codeWaves: live, kinds: c.kinds, read: c.read, unsupportedNumbers: c.unsupportedNumbers },
      { env, send: async (m) => { sent.push(m); return { ok: true }; }, claimDir: dir, log: () => {} });
  }
  assert.equal(sent.length, 1);
  // raw (unchecked) degree text is normalized inside the alert keys too
  assert.deepEqual(alertKeysV1("CONFLICT", { codeWaves: live, read: { counts: [{ degree: "Minute.", wave: "iii", direction: "up" }], changeMyMind: "" } }).map((k) => k.degree), ["minute"]);
  // a degree that is not live in the published data never reaches the phone; unknown wave codes print as "?"
  const notLive = { price: 7140, codeWaves: live, kinds: ["CONFLICT"], read: goodRead({ agreeWithCode: false, counts: [{ degree: "submicro", wave: "W2", direction: "DOWN", status: "CANDIDATE" }] }) };
  assert.deepEqual(alertKeysV1("CONFLICT", notLive), []);
  const odd = { price: 7140, codeWaves: live, read: goodRead({ changeMyMind: "close below 7080 or 1.618 or 7.4 or 9999 or 5000", counts: [{ degree: "minute", wave: "go long", direction: "UP", status: "CANDIDATE" }] }) };
  const txt = alertTextV1("CONFLICT", odd);
  assert.match(txt, /minute: AI \? UP CANDIDATE vs code 3 UP\. Changes its mind at 7080\./); // 9999 / 5000 outside ±20% of 7140: not printed
  assert.doesNotMatch(txt, /go long|9999|5000/);
  assert.match(alertTextV1("EMERGENCY", { price: 7140, gate: "KILLED", read: { emergency: { whyWrong: "OTHER", recounts: [{ mustHold: 999, kill: 9500, confirm: 7195.25 }] } } }), /must hold not published, kill not published, confirm 7195\.25/);
});

test("roll text: at most one wave label; order words need a trading object; round-4 calls redacted", () => {
  const next = { submicro: [7211.75] };
  const rp = (toWave, question) => checkWaveRead(JSON.stringify(goodRead({ waveEnds: [{ degree: "submicro", view: "REACTION", why: "x", rollProposal: { toWave, levels: [7211.75], ...(question ? { question } : {}) } }], numbersUsed: [] })), { factsText: "7211.75", nextRows: next }).read.waveEnds[0].rollProposal;
  assert.ok(rp("wave 3"));
  assert.equal(rp("wave 3 then wave 5"), null);
  assert.equal(rp("wave 3", "roll from wave 2 to 7211.75?"), null);
  for (const p of ["load up momentum", "scale the highs", "buyers piled in"]) assert.equal(isTradeCallSentence(p), false, p);
  for (const c of ["short ES here", "grab longs at 7300", "exit all positions now", "hit the bid", "smash the offer", "bid 7300, offer 7310", "puts at 7300", "calls at 7400", "back up the truck", "load up on longs", "scale into longs"])
    assert.equal(isTradeCallSentence(c), true, c);
});

test("owner 12/14: 10m-close reads every 10 min in the session, every 30 min outside it; events never slowed; one cap alert a day", async () => {
  const m = await fakeM();
  // owner 12/15: winter session is 07:30-14:00 AZ (09:30-16:00 New York)
  assert.equal(regularSessionAzV1(Date.UTC(2026, 11, 14, 13, 30)), false);  // Mon 06:30 AZ winter = pre-open
  assert.equal(regularSessionAzV1(Date.UTC(2026, 11, 14, 14, 30)), true);   // Mon 07:30 AZ winter = open
  assert.equal(regularSessionAzV1(Date.UTC(2026, 11, 14, 20, 59)), true);   // Mon 13:59 AZ winter
  assert.equal(regularSessionAzV1(Date.UTC(2026, 11, 14, 21, 0)), false);   // Mon 14:00 AZ winter = close
  assert.equal(regularSessionAzV1(Date.UTC(2027, 2, 15, 13, 30)), true);    // Mon 06:30 AZ summer (after the March DST switch)
  assert.equal(regularSessionAzV1(Date.UTC(2027, 2, 15, 20, 0)), false);    // Mon 13:00 AZ summer = close
  assert.equal(regularSessionAzV1(Date.UTC(2026, 11, 19, 15, 0)), false);   // Saturday
  assert.equal(regularSessionAzV1(Date.UTC(2026, 11, 14, 4, 0)), false);    // Sun 21:00 AZ (Globex open)
  assert.equal(offHoursReadDueV1(Date.UTC(2026, 11, 14, 4, 0, 50)), true);  // close 04:00Z = :00
  assert.equal(offHoursReadDueV1(Date.UTC(2026, 11, 14, 4, 10, 50)), false);
  assert.equal(offHoursReadDueV1(Date.UTC(2026, 11, 14, 4, 30, 50)), true);
  let clock = Date.UTC(2026, 11, 14, 4, 0, 50), n = 0;
  const reader = makeWaveReader({ env: baseEnv(tmp()), fetchImpl: async (...a) => { n += 1; return apiOk(goodRead())(...a); }, now: () => clock, log: () => {}, getInputs: async () => inputs(), readDocs: () => ({}) });
  for (let i = 0; i < 6; i++) { await reader.onPicture(m); clock += 10 * MIN; } // 04:00 .. 04:50Z (21:00-21:50 AZ Sunday night)
  assert.equal(n, 2); // the :00 and :30 closes only
  assert.equal(reader.status().skippedOffHours, 4);
  await reader.wake(m); // an event read off-hours is not slowed
  assert.equal(n, 3);
  // In the session every 10m close reads.
  clock = Date.UTC(2026, 11, 14, 15, 10, 50); n = 0;
  const rth = makeWaveReader({ env: baseEnv(tmp()), fetchImpl: async (...a) => { n += 1; return apiOk(goodRead())(...a); }, now: () => clock, log: () => {}, getInputs: async () => inputs(), readDocs: () => ({}) });
  for (let i = 0; i < 3; i++) { await rth.onPicture(m); clock += 10 * MIN; }
  assert.equal(n, 3);
  // Cap: one phone alert per AZ day, then silent.
  const sent = [];
  clock = Date.UTC(2026, 11, 14, 15, 10, 50);
  const capped = makeWaveReader({ env: baseEnv(tmp(), { ENGINE22_WAVE_READER_MAX_PER_DAY: "1" }), fetchImpl: apiOk(goodRead()), now: () => clock, log: () => {},
    getInputs: async () => inputs(), readDocs: () => ({}), send: async (x) => { sent.push(x); return { ok: true }; } });
  await capped.onPicture(m); clock += 10 * MIN; await capped.onPicture(m); clock += 10 * MIN; await capped.onPicture(m);
  await new Promise((r) => setTimeout(r, 20));
  const capAlerts = sent.filter((x) => /daily cap/.test(x.title));
  assert.equal(capAlerts.length, 1);
  assert.match(capAlerts[0].message, /paused for today/);
  assert.equal(capped.status().skippedBudget, 2);
});

test("roll (owner 12/14): Engine 22 levels in the reader facts are shown in the feed contract (+levelsPlus); bars / price / scanner unchanged", () => {
  const inputs = { status: "OK", currentPrice: 7092.75, contract: { contractGuard: { status: "OK", barTranslation: { barsContract: "ESH7", levelsContract: "ESZ6", levelsPlus: 63.75 } } },
    countGate: { status: "OK", degreesChecked: [{ degree: "minute", state: "OK", killLine: 6982.5, mustHold: { price: 6990.5, state: "HOLDING" } }] },
    ownerAnchors: { anchors: [{ degree: "micro", wave: "(A) end", price: 7133 }] }, scannerShadow: { validCounts: [{ anchors: [{ label: "A", price: 7194.25 }] }] } };
  const overlay = { degrees: [{ degree: "micro", color: "red", wave: "B", direction: "DOWN", stage: "S", status: "CANDIDATE", waveEnd: null,
    lines: [{ role: "FIB", label: "0.786", price: 7021.75 }, { role: "HARD_LIMIT", label: "hard limit", price: 6991.5 }], next: { levels: [{ ratio: 1, price: 7100 }] } }] };
  const f = readerPriceFrameV1(inputs, overlay);
  assert.equal(f.frame.plus, 63.75);
  assert.deepEqual(f.overlay.degrees[0].lines.map((l) => l.price), [7085.5, 7055.25]);
  assert.equal(f.overlay.degrees[0].next.levels[0].price, 7163.75);
  assert.equal(f.inputs.countGate.degreesChecked[0].killLine, 7046.25);
  assert.equal(f.inputs.countGate.degreesChecked[0].mustHold.price, 7054.25);
  assert.equal(f.inputs.ownerAnchors.anchors[0].price, 7196.75);
  assert.equal(f.inputs.currentPrice, 7092.75); // feed price unchanged
  assert.equal(f.inputs.scannerShadow.validCounts[0].anchors[0].price, 7194.25); // scanner = bars frame, unchanged
  assert.equal(overlay.degrees[0].lines[0].price, 7021.75); // input not mutated
  // No translation -> same objects.
  const plain = readerPriceFrameV1({ status: "OK" }, overlay);
  assert.equal(plain.overlay, overlay); assert.equal(plain.frame, null);
});
