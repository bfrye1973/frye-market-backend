// Trader View — the Engine 3 card shows the NEW Engine 3 while it drives Engine 6 (owner Dec 11 07:20). Display only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildTraderView } from "../logic/traderView/buildTraderView.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const input = JSON.parse(fs.readFileSync(path.join(here, "fixtures/traderView/live-2026-11-24T0018Z.input.json"), "utf8"));
const NODE = "intraday_scalp@10m";
const NOW = input.nowMs;
const iso = (ms) => new Date(ms).toISOString();
const ZONE = { low: 7360, high: 7400, midline: 7380, width: 40, buffer: 6 };

function nextRecord(over = {}) {
  return { schema: "engine3.next.record.v1", ok: true, health: { ok: true, warnings: [] }, evaluatedAt: iso(NOW - 20_000), state: "WAIT",
    reason: null, price: 7384.5, zone: ZONE, approachSide: "ABOVE", priceInZoneOrBand: true, visitStartMs: NOW - 30 * 60_000,
    winning: "NEUTRAL", negotiating: false, go: null, lastGo: null, entry: null, entryOk: "no", alerts: {}, ride: null, ...over };
}
function build(rec, { source = "next" } = {}) {
  const i = JSON.parse(JSON.stringify(input));
  const node = i.snapshot.strategies[NODE];
  node.confluence.context.reaction.engine3Next = rec;
  node.confluence.context.reaction.engine3V7 = { ok: true, engine3Source: "next", direction: rec.go?.side ?? "WAIT", entryOk: rec.entryOk,
    location: { price: rec.price, zone: rec.zone, priceInZoneOrBand: rec.priceInZoneOrBand } };
  node.confluence.context.reaction.engine3V7LiveGate = { engine3Source: source, approved: false, blockers: [], healthWarnings: [] };
  node.permission = { ...node.permission, paper: { engine3Source: source, allowed: false, blockers: ["ENGINE4_V7_LIVE_NOT_CONFIRMED"],
    engine3V7Live: { approved: false, direction: rec.go?.side ?? null, entryOk: rec.entryOk, healthWarnings: [] } } };
  return buildTraderView({ ...i, nowMs: NOW });
}

test("new Engine 3 live: the Engine 3 card is the new engine, old v5 kept for comparison, names say new", () => {
  const tv = build(nextRecord({ winning: "LONG" }));
  const r = tv.sections.reaction;
  assert.equal(r.sourceEngine, "Engine 3 (new)");
  assert.equal(r.engine3Version, "next");
  assert.ok(r.oldEngine3, "old v5 read kept under Show old Engine 3");
  assert.equal(r.label, "LONG winning · no GO yet");
  assert.equal(r.facts.find((f) => f.label === "Who is winning").value, "Buyers (LONG)");
  assert.match(r.facts.find((f) => f.label === "Price vs midline").value, /4\.50 pts above the midline 7380\.00/);
  assert.equal(tv.sections.permission.sourceEngine, "Engine 6");
  assert.equal(tv.engine3Source, "next");
  assert.ok(!JSON.stringify(tv).includes("Engine 3 v7"), "no v7 names anywhere while the new engine is live (incl. the Right now text)");
});

test("GO with entry OK, GO waiting for candles, negotiation alert, Engine 22 alert, data problem", () => {
  const go = { side: "SHORT", signal: "SIDE_WINNING", startMs: NOW - 10 * 60_000 };
  let r = build(nextRecord({ go, entryOk: "yes", winning: "SHORT" })).sections.reaction;
  assert.equal([r.status, r.label].join("|"), "READY|GO SHORT · entry OK");
  r = build(nextRecord({ go, entry: { ok: false, candlesInDirection: 1, needed: 2 }, winning: "SHORT" })).sections.reaction;
  assert.equal(r.facts.find((f) => f.label === "Entry").value, "waiting: 1 of 2 candles in a row");
  r = build(nextRecord({ negotiating: true, alerts: { negotiation: { active: true, text: "Negotiation at the midline: a big move is likely soon." },
    engine22: { active: true, ratio: 0.786, price: 7380.75, distancePts: 0.75, text: "x" } } })).sections.reaction;
  assert.equal(r.label, "Neutral: negotiation at the midline");
  assert.match(r.facts.find((f) => f.label === "Engine 22").value, /^0\.786 at 7380\.75, 0\.75 pts from the midline$/);
  r = build(nextRecord({ go, entryOk: "yes", health: { ok: false, warnings: ["STALE_DATA"] } })).sections.reaction;
  assert.equal([r.status, r.label].join("|"), "BLOCKED|Data problem: no trade");
});

test("v7 still live: unchanged v7 card", () => {
  const tv = build(nextRecord(), { source: "v7" });
  assert.notEqual(tv.sections.reaction.sourceEngine, "Engine 3 (new)");
});

test("owner 12:19: a GO shows its side on the Engine 3 chip (card and step 2); no GO = plain status", () => {
  const go = { side: "SHORT", signal: "SIDE_WINNING", startMs: NOW - 10 * 60_000 };
  let tv = build(nextRecord({ go, entry: { ok: false, candlesInDirection: 0, needed: 2 }, winning: "SHORT" }));
  assert.equal(tv.sections.reaction.chipText, "GO SHORT · entry waits");
  assert.equal(tv.pipeline.find((p) => p.key === "reaction").chipText, "GO SHORT · entry waits");
  tv = build(nextRecord({ go, entryOk: "yes", winning: "SHORT" }));
  assert.equal(tv.sections.reaction.chipText, "GO SHORT · entry OK");
  tv = build(nextRecord({ winning: "NEUTRAL" }));
  assert.equal(tv.sections.reaction.chipText ?? null, null);
  assert.equal(tv.pipeline.find((p) => p.key === "reaction").chipText, undefined);
});
