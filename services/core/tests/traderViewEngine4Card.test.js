import test from "node:test";
import assert from "node:assert/strict";
import { buildParticipationV8New, showEngine4NewCard } from "../logic/traderView/engine4V8Card.js";

const section = (o) => ({ ...o, ...(o.extra || {}) });
const T = Date.parse("2026-12-17T17:00:00Z"); // 10:00 AZ, regular hours
const bar = (min, side, relVol, qualifies) => ({ startMs: T - min * 60000, closeTimeMs: T - (min - 5) * 60000, side, relVol, qualifies });
const node = (v8, go) => ({ confluence: { context: { volume: { engine4V8: v8 }, reaction: { engine3V8: { go: go ? { active: true, side: go } : { active: false } } } } } });

test("switch: only ?engine4=new or TRADER_VIEW_ENGINE4=new", () => {
  assert.equal(showEngine4NewCard({ env: {}, query: {} }), false);
  assert.equal(showEngine4NewCard({ env: {}, query: { engine4: "new" } }), true);
  assert.equal(showEngine4NewCard({ env: { TRADER_VIEW_ENGINE4: "new" }, query: {} }), true);
});

test("buyers confirmed and matching Engine 3's GO LONG: READY, checklist all ✓, no Submicro, no old Engine 4", () => {
  const v8 = { ok: true, state: "CONFIRMED", side: "BUYERS", recentBars: [bar(10, "BUYERS", 1.4, true), bar(5, "BUYERS", 1.1, true)] };
  const s = buildParticipationV8New({ node: node(v8, "LONG"), section, nowMs: T });
  assert.equal(s.status, "READY");
  assert.equal(s.label, "Buyers confirmed");
  assert.ok(s.cage.every((r) => r.mark === "✓"), JSON.stringify(s.cage));
  assert.ok(!s.facts.some((f) => f.label === "Submicro"));
  assert.equal(s.oldEngine4, null);
  assert.match(s.facts.find((f) => f.label === "Bar to beat").value, /1\.0× normal \(regular hours\)/);
});

test("Engine 3 GO SHORT but no seller volume: blocked row says so", () => {
  const v8 = { ok: true, state: "WATCHING", recentBars: [bar(10, "BUYERS", 0.82, false), bar(5, "SELLERS", 0.78, false)] };
  const s = buildParticipationV8New({ node: node(v8, "SHORT"), section, nowMs: T });
  const row = s.cage.find((r) => r.lock.startsWith("Same side as Engine 3"));
  assert.equal(row.mark, "✗");
  assert.match(s.waitingFor, /2 bars in a row on one side, each at 1\.0× normal/);
  assert.match(s.cage[0].blocks, /needs 1\.0×/);
});

test("after hours the bar to beat is 1.3×", () => {
  const night = Date.parse("2026-12-17T07:00:00Z"); // 00:00 AZ
  const v8 = { ok: true, state: "SELLERS_DEVELOPING", developingSide: "SELLERS",
    recentBars: [{ startMs: night - 600000, closeTimeMs: night - 300000, side: "SELLERS", relVol: 1.11, qualifies: false }, { startMs: night - 300000, closeTimeMs: night, side: "SELLERS", relVol: 1.62, qualifies: true }] };
  const s = buildParticipationV8New({ node: node(v8, null), section, nowMs: night });
  assert.match(s.facts.find((f) => f.label === "Bar to beat").value, /1\.3× normal \(after hours\)/);
  assert.equal(s.cage[0].blocks, "needs 1.3×");
  assert.match(s.waitingFor, /1 more sellers 5m bar at 1\.3×/);
});

test("old bars = grey MARKET CLOSED, no checklist", () => {
  const v8 = { ok: true, state: "WATCHING", recentBars: [bar(400, "BUYERS", 1.2, true), bar(395, null, 0.4, false)] };
  const s = buildParticipationV8New({ node: node(v8, null), section, nowMs: T });
  assert.equal(s.chipText, "MARKET CLOSED");
  assert.equal(s.status, "INFO");
  assert.equal(s.cage.length, 2);
});

test("market closed keeps the last 2 bars and the last read, no 'Bar to beat (closed)'", () => {
  const v8 = { ok: true, state: "BUYERS_CONFIRMED", side: null, reason: "BUYERS_CONFIRMED: 13:50 AZ BUYERS 1.29× [TWO_OF_THREE] [not usable: STALE_5M_BARS]",
    recentBars: [bar(400, "SELLERS", 1.28, true), bar(395, null, 0.74, false)] };
  const s = buildParticipationV8New({ node: node(v8, null), section, nowMs: T });
  assert.equal(s.chipText, "MARKET CLOSED");
  assert.equal(s.cage.length, 2);
  assert.match(s.cageTitle, /^Last 2 bars \(.+, market closed\)$/);
  assert.match(s.facts.find((f) => f.label === "Last read").value, /^Buyers confirmed/);
  assert.ok(!s.facts.some((f) => f.label === "Bar to beat"));
  assert.ok(!/not usable|\[/.test(s.details["last read"]));
});

test("owner Dec 21: the checks are also in the facts boxes; confirmed shows the confirming pair; no-side bar says 'no side'", () => {
  const b1 = bar(20, "BUYERS", 1.4, true), b2 = bar(15, "BUYERS", 1.1, true);
  const v8 = { ok: true, state: "BUYERS_CONFIRMED", side: "BUYERS", bar1: b1, bar2: b2,
    lastConfirmedBySide: { BUYERS: { confirmedAtBarCloseMs: b2.closeTimeMs }, SELLERS: null },
    recentBars: [b1, b2, bar(10, null, 1.06, false), bar(5, "SELLERS", 0.73, false)] };
  const s = buildParticipationV8New({ node: node(v8, null), section, nowMs: T });
  const labels = s.facts.map((f) => f.label);
  assert.ok(labels.some((l) => l.startsWith("✓ Confirming bar 1")), labels.join(" | "));
  assert.ok(labels.some((l) => l.startsWith("✓ Confirming bar 2")));
  assert.ok(labels.some((l) => l.startsWith("✗ Latest bar")));
  assert.ok(labels.includes("Memory (this visit)"));
  const quiet = buildParticipationV8New({ node: node({ ok: true, state: "WATCHING", recentBars: [bar(10, null, 1.06, false), bar(5, "SELLERS", 0.73, false)] }, null), section, nowMs: T });
  assert.equal(quiet.cage[0].blocks, "no side");
  assert.equal(quiet.cage[1].blocks, "needs 1.0×");
});
