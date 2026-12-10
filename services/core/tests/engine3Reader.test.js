// Engine 3 READER (rebuild plan step 1): describes only, completed bars only, midline holder from 10m closes of the
// zone episode only. Synthetic bars (no licensed data).
import test from "node:test";
import assert from "node:assert/strict";
import { readZone, midlineHolder, episodeOf, completed } from "../logic/engine3/reader/readZone.js";

const MIN = 60000;
const T0 = Date.UTC(2026, 11, 9, 18, 0); // 11:00 AZ
const zone = { low: 7186, high: 7226 }; // midline 7206, buffer 8
// 10m bar from [open, high, low, close], i-th bar after T0.
const bar = (i, o, h, l, c) => ({ startMs: T0 + i * 10 * MIN, closeTimeMs: T0 + (i + 1) * 10 * MIN, open: o, high: h, low: l, close: c, volume: 100 });

test("never calls a direction or a GO", () => {
  const b = [bar(0, 7250, 7252, 7230, 7232), bar(1, 7232, 7234, 7215, 7218), bar(2, 7218, 7222, 7208, 7212)];
  const r = readZone({ zone, bars10m: b, now: T0 + 30 * MIN });
  assert.equal(r.ok, true);
  assert.equal(r.neverCalls, true);
  for (const k of ["direction", "go", "entryOk", "call", "grade"]) assert.equal(k in r, false, `no ${k}`);
});

test("held break: a close below the midline held by the next close -> sellers hold it", () => {
  const b = [bar(0, 7240, 7242, 7228, 7230), bar(1, 7230, 7232, 7210, 7212), bar(2, 7212, 7214, 7198, 7200), bar(3, 7200, 7204, 7195, 7197)];
  const r = readZone({ zone, bars10m: b, now: T0 + 40 * MIN });
  assert.equal(r.midline.holder?.side, "SELLERS");
  assert.equal(r.midline.holder?.how, "HELD_BREAK");
});

test("failed break: one close below, next close back above -> nobody holds it (Dec 9 18:40 shape)", () => {
  const b = [bar(0, 7240, 7242, 7228, 7230), bar(1, 7230, 7232, 7210, 7212), bar(2, 7212, 7213, 7190, 7195), bar(3, 7195, 7215, 7194, 7212)];
  const r = readZone({ zone, bars10m: b, now: T0 + 40 * MIN });
  assert.equal(r.midline.holder, null);
  assert.equal(r.midline.events.at(-1).kind, "BREAK_FAILED");
});

test("one close below with the next not closed yet -> pending, not a holder", () => {
  const b = [bar(0, 7240, 7242, 7228, 7230), bar(1, 7230, 7232, 7210, 7212), bar(2, 7212, 7213, 7190, 7195), bar(3, 7195, 7200, 7185, 7190)];
  const r = readZone({ zone, bars10m: b, now: T0 + 35 * MIN }); // bar 3 is still forming
  assert.equal(r.midline.holder, null);
  assert.equal(r.midline.pendingBreak?.side, "SELLERS");
});

test("acceptance counts only closes made at the zone, never on the way in (Dec 9 14:56 flaw)", () => {
  // 6 closes below the midline while price was still BELOW the zone (not touching zone + buffer), then 1 inside.
  const way = [0, 1, 2, 3, 4, 5].map((i) => bar(i, 7150 + i, 7160 + i, 7140 + i, 7155 + i));
  const b = [...way, bar(6, 7160, 7192, 7158, 7190)];
  const r = readZone({ zone, bars10m: b, now: T0 + 70 * MIN });
  assert.equal(r.episode.closes10m, 1);
  assert.equal(r.midline.holder, null);
});

test("6 closes on one side inside the zone -> acceptance", () => {
  const b = [0, 1, 2, 3, 4, 5].map((i) => bar(i, 7215, 7220, 7210, 7214));
  const r = readZone({ zone, bars10m: b, now: T0 + 60 * MIN });
  assert.equal(r.midline.holder?.side, "BUYERS");
  assert.equal(r.midline.holder?.how, "ACCEPTANCE");
});

test("3 defended 10m midline tests from above -> buyers hold it by defense", () => {
  const b = [bar(0, 7230, 7232, 7214, 7216), bar(1, 7216, 7220, 7205, 7212), bar(2, 7212, 7218, 7204.5, 7213), bar(3, 7213, 7219, 7205.75, 7214)];
  const r = readZone({ zone, bars10m: b, now: T0 + 40 * MIN });
  assert.equal(r.midline.defendedTests10m.BUYERS, 3);
  assert.equal(r.midline.holder?.side, "BUYERS");
  assert.equal(r.midline.holder?.how, "DEFENSE");
});

test("bottom sweep: wick below the zone, close back inside -> buyers defended the floor", () => {
  const b = [bar(0, 7200, 7202, 7190, 7192), bar(1, 7192, 7196, 7180, 7194)];
  const r = readZone({ zone, bars10m: b, now: T0 + 20 * MIN });
  const s = r.edges.find((e) => e.kind === "SWEEP");
  assert.equal(s?.edge, "BOTTOM");
  assert.equal(s?.defenders, "BUYERS");
});

test("completed bars only: a bar that closes after now is ignored", () => {
  const b = [bar(0, 7240, 7242, 7228, 7230), bar(1, 7230, 7232, 7210, 7212)];
  assert.equal(completed(b, "10m", T0 + 15 * MIN).length, 1);
});

test("forming 10m candle is shown, labelled as not completed", () => {
  const b10 = [bar(0, 7240, 7242, 7228, 7230)];
  const b1 = [0, 1, 2].map((m) => ({ startMs: T0 + 10 * MIN + m * MIN, closeTimeMs: T0 + 11 * MIN + m * MIN, open: 7230 - m * 5, high: 7231 - m * 5, low: 7224 - m * 5, close: 7225 - m * 5, volume: 10 }));
  const r = readZone({ zone, bars10m: b10, bars1m: b1, now: T0 + 13 * MIN + 1 });
  assert.equal(r.candles10m.forming.formingNotCompleted, true);
  assert.equal(r.candles10m.forming.color, "RED");
  assert.equal(r.candles10m.forming.movePts, -15);
});

test("not at a zone -> nothing to read", () => {
  const b = [bar(0, 7300, 7302, 7290, 7295)];
  const r = readZone({ zone, bars10m: b, now: T0 + 10 * MIN });
  assert.equal(r.episode.startMs, null);
  assert.match(r.story.join(" "), /Not at a zone/);
});

test("episode starts at the latest unbroken run of bars touching the zone + buffer", () => {
  const b = [bar(0, 7210, 7212, 7200, 7205), bar(1, 7260, 7270, 7255, 7265), bar(2, 7240, 7242, 7230, 7232)];
  const z = { low: 7186, high: 7226, midline: 7206, width: 40, buffer: 8 };
  assert.equal(episodeOf(b, z).startMs, b[2].startMs);
  assert.equal(episodeOf(b, z).approachSide, "ABOVE");
  assert.equal(midlineHolder([], z, "ABOVE", []).holder, null);
});

test("negotiated price (never 'chop'): nobody holds it, closes on both sides -> described, reading never stops", () => {
  const b = [bar(0, 7215, 7218, 7203, 7210), bar(1, 7210, 7212, 7199, 7202), bar(2, 7202, 7212, 7200, 7209), bar(3, 7209, 7211, 7200, 7203)];
  const r = readZone({ zone, bars10m: b, now: T0 + 40 * MIN });
  assert.equal(r.midline.holder, null);
  assert.equal(r.negotiation.active, true);
  assert.match(r.story.join(" "), /Negotiated price/);
  assert.doesNotMatch(JSON.stringify(r), /chop/i);
});
