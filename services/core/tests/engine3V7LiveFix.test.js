// Engine 3 v7 live fixes (first real snapshot, Dec 2 12:46 AZ): as-of price and
// cold-start zone memory. SYNTHETIC bars only, in the real snapshot's input shape.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as F from "./engine3V7.fixtures.js";
import { buildEngine3V7, runEngine3V7Cycle, resetEngine3V7LogLimiter } from "../logic/engine3/v7/runEngine3V7.js";
import { readLocation, zoneGeometry } from "../logic/engine3/v7/location.js";
import { trackVisit } from "../logic/engine3/v7/visit.js";
import { updateZoneState } from "../logic/engine3/v7/zoneState.js";

const { az, M } = F;
const t0of = () => F.case001();
// The snapshot passes 1m/5m diagnostic bars WITHOUT a forming bar, and the price
// only at top level (currentPrice), as on the live snapshot.
function liveArgs(b1, now, extra = {}) {
  const done1 = b1.filter((b) => b.time * 1000 + M <= now);
  const b5 = F.to5m(b1).filter((b) => b.time * 1000 + 5 * M <= now);
  const b10 = to10m(b1).filter((b) => b.time * 1000 <= now); // marketMeter 10m layer incl. its forming bar
  return { engine26LocationCandidate: F.candidate(F.DEC2), engine26ReactionHandoff: F.handoff(), bars1m: done1.slice(-120), bars5m: b5.slice(-120), bars10m: b10.slice(-120), evaluationTimeMs: now, ...extra };
}
function to10m(b1) {
  const map = new Map();
  for (const b of b1) { const k = Math.floor(b.time / 600) * 600; const a = map.get(k);
    if (!a) map.set(k, { time: k, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, _l: b.time });
    else { a.high = Math.max(a.high, b.high); a.low = Math.min(a.low, b.low); a.volume += b.volume; if (b.time > a._l) { a.close = b.close; a._l = b.time; } } }
  return [...map.values()].map(({ _l, ...x }) => x);
}

test("live fix 1: price only at top level (no forming 1m bar) is used; relation/position known; no false 'outside'", () => {
  const { b1 } = t0of();
  const now = az("2026-12-02", "07:20") + 30000;
  const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M).close;
  const r = buildEngine3V7(liveArgs(b1, now, { currentPrice: price }));
  assert.equal(r.output.location.price, price);
  assert.equal(r.output.location.priceSource, "CURRENT_PRICE");
  assert.notEqual(r.output.location.relation, "UNKNOWN");
  assert.notEqual(r.output.location.position, "UNKNOWN");
  assert.deepEqual(r.output.warnings, []);
});

test("live fix 1: without a top-level price, the last completed 1m close (<= 2 min old) is the fallback", () => {
  const { b1 } = t0of();
  const now = az("2026-12-02", "07:05") + 30000;
  const r = buildEngine3V7(liveArgs(b1, now));
  const last = b1.filter((b) => b.time * 1000 + M <= now).at(-1);
  assert.equal(r.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE");
  assert.equal(r.output.location.price, last.close);
});

test("live fix 1: no price at all = WAIT with a health warning, unscoreable; never 'outside the band', a held call is not cleared", () => {
  resetEngine3V7LogLimiter();
  const { b1, t0 } = t0of();
  // Build up to a held SHORT (07:01-07:03) with prices, then lose the price.
  let state = null;
  for (let k = Math.round((az("2026-12-02", "05:50") - t0) / M); k <= Math.round((az("2026-12-02", "07:03") - t0) / M); k++) {
    const now = t0 + k * M + 30000;
    const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M).close;
    state = buildEngine3V7({ ...liveArgs(b1, now, { currentPrice: price }), priorState: state }).nextState;
  }
  assert.equal(state.lastOutput.direction, "SHORT");
  const now = az("2026-12-02", "07:08") + 30000; // last completed 1m bar > 2 min old: no fallback
  const args = { ...liveArgs(b1.filter((b) => b.time * 1000 < az("2026-12-02", "07:04")), now) };
  const lines = [];
  const r = runEngine3V7Cycle({ args, load: () => ({ found: true, state, reasonCode: "STATE_LOADED" }), save: () => ({ saved: true, reasonCode: "STATE_SAVED" }), logger: (l) => lines.push(l), nowMs: now });
  const o = r.output;
  assert.equal(o.location.price, null); assert.equal(o.location.priceSource, "UNAVAILABLE");
  assert.equal(o.location.priceInZoneOrBand, null, "unknown, not outside");
  assert.equal(o.direction, "WAIT");
  assert.match(o.reason, /no as-of price/);
  assert.doesNotMatch(o.reason, /outside the zone/);
  assert.deepEqual(o.warnings, ["NO_AS_OF_PRICE"]);
  assert.deepEqual(r.health.warnings, ["NO_AS_OF_PRICE"]);
  assert.equal(o.zoneLab.scoreable, false);
  assert.ok(lines.some((l) => /NO_AS_OF_PRICE/.test(l)), "logged");
  assert.ok(!o.reasonCodes.includes("CALL_CLEARED_LEFT_ZONE_AND_BAND_RULE2"));
});

test("live fix 2: cold start mid-session seeds zone memory from the session's completed 10m bars (no lookahead)", () => {
  const { b1 } = t0of();
  const now = az("2026-12-02", "07:52") + 30000;
  const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M).close;
  // Production-like cold start at 07:52: 5m window of only the last 12 bars (1 h), 10m layer covers the session.
  const args = liveArgs(b1, now, { currentPrice: price });
  args.bars5m = args.bars5m.slice(-12);
  const r = buildEngine3V7(args);
  const mem = r.output.zone.memory["10m|MIDLINE"];
  assert.ok(mem && mem.defendedBySellers >= 4, JSON.stringify(r.output.zone.memory));
  assert.equal(mem.price, 7432.75);
  assert.equal(r.output.watch.state, "SHORT_FORMING");
  assert.ok(r.output.watch.tests >= 4);
  // No lookahead: the 10m layer's forming bar (07:50) and anything later are not used.
  assert.ok(new Date(mem.lastTestAt).getTime() < az("2026-12-02", "07:50"));
  const future = buildEngine3V7({ ...args, bars10m: to10m(b1) });
  assert.deepEqual(future.output.zone.memory, r.output.zone.memory);
});

test("live fix 2: a loaded state with an empty zone still seeds memory from the 10m layer", () => {
  const { b1 } = t0of();
  const now = az("2026-12-02", "07:52") + 30000;
  const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M).close;
  const first = buildEngine3V7({ ...liveArgs(b1, now - 60000, { currentPrice: price }), bars10m: [], bars5m: [] });
  const r = buildEngine3V7({ ...liveArgs(b1, now, { currentPrice: price }), priorState: first.nextState });
  assert.ok(r.output.zone.memory["10m|MIDLINE"]?.defendedBySellers >= 4, JSON.stringify(r.output.zone.memory));
});

test("live fix 2: a state saved from a short window is back-filled from the session open when the 10m layer arrives", () => {
  const { b1 } = t0of();
  const now = az("2026-12-02", "07:52") + 30000;
  const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M).close;
  // As live before this fix: only a short 5m window, no 10m layer -> memory starts late.
  const late = liveArgs(b1, now - 60000, { currentPrice: price }); late.bars5m = late.bars5m.slice(-6); late.bars10m = [];
  const first = buildEngine3V7(late);
  assert.ok(!(first.output.zone.memory["10m|MIDLINE"]?.defendedBySellers >= 4));
  const r = buildEngine3V7({ ...liveArgs(b1, now, { currentPrice: price }), priorState: first.nextState });
  assert.ok(r.output.zone.memory["10m|MIDLINE"]?.defendedBySellers >= 4, JSON.stringify(r.output.zone.memory));
  const again = buildEngine3V7({ ...liveArgs(b1, now + 60000, { currentPrice: price }), priorState: r.nextState });
  assert.equal(again.output.zone.memory["10m|MIDLINE"].tests, r.output.zone.memory["10m|MIDLINE"].tests, "no double counting");
});

test("wiring passes the in-process price chain and the marketMeter 10m bars", () => {
  const src = fs.readFileSync(new URL("../jobs/buildStrategySnapshot.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf("Engine 3 v7 SHADOW (Builder"), src.indexOf("[E3 V7 SHADOW ERROR]"));
  assert.ok(block.includes("bars10m: marketMeter?.layers?.emaPosture?.tenMinute?.bars"));
  assert.ok(block.includes("currentPrice: (() => {"));
  assert.ok(block.includes("engine26LocationCandidate?.currentPrice"));
  assert.ok(block.includes("fallbackPrice: {") && block.includes("LAST_COMPLETED_10M_CLOSE"));
  assert.ok(!/formingNow \? fb\?\.close : null\][^;]*tenMinute\?\.close/.test(block), "the 10m close is not in the main chain");
});

test("Sentinel #514-1: no price + only a band-touching 10m bar = alarm UNKNOWN; the visit is kept, never 'outside'", () => {
  const z = F.candidate({ low: 7000, high: 7040 });
  const last10m = { high: 7045, low: 7041 }; // wholly in the band above the zone. Price came down: approach side ABOVE (owner §8, buffer above only).
  assert.equal(readLocation({ engine26LocationCandidate: z, price: 7043, last10m, approachSide: "ABOVE" }).alarm, "NEAR_ZONE");
  const loc = readLocation({ engine26LocationCandidate: z, price: null, last10m, approachSide: "ABOVE" });
  assert.equal(loc.alarm, "UNKNOWN"); assert.equal(loc.priceInZoneOrBand, null);
  const T = Date.parse("2026-11-03T15:00:00Z");
  const bars = Array.from({ length: 5 }, (_, i) => ({ startMs: T + i * M, closeTimeMs: T + (i + 1) * M, open: 7043, high: 7044, low: 7042, close: 7043 }));
  const open = trackVisit({ location: readLocation({ engine26LocationCandidate: z, price: 7043, last10m, approachSide: "ABOVE" }), bars1m: bars.slice(0, 3), now: T + 3 * M + 30000 });
  assert.equal(open.view.active, true);
  const kept = trackVisit({ prior: open.state, location: loc, bars1m: bars, now: T + 5 * M + 30000 });
  assert.equal(kept.view.active, true, "UNKNOWN never ends the visit");
  assert.ok(!kept.view.reasonCodes.includes("VISIT_ENDED_LEFT_ZONE_AND_BAND"));
  // End to end: a cold start with no price says "no as-of price", not "outside".
  const r = buildEngine3V7({ engine26LocationCandidate: z, evaluationTimeMs: T + 5 * M + 30000 });
  assert.match(r.output.reason, /no as-of price/); assert.doesNotMatch(r.output.reason, /outside/);
});

test("Sentinel #514-2: a midline test closing exactly AT the midline is a sellers' hold, and the next bar is still a test (real 06:30 shape)", () => {
  const zone = zoneGeometry(F.DEC2);
  const t = Date.parse("2026-12-02T13:20:00Z");
  const b10 = (i, o, h, l, c) => ({ startMs: t + i * 10 * M, closeTimeMs: t + (i + 1) * 10 * M, open: o, high: h, low: l, close: c, volume: 100 });
  const bars = [b10(0, 7422.5, 7429, 7422, 7428), b10(1, 7428, 7438, 7427, 7432.75), b10(2, 7432.75, 7436, 7427.5, 7429), b10(3, 7429, 7434, 7428.5, 7432), b10(4, 7432, 7434.5, 7423.5, 7424)];
  const r = updateZoneState({ zone, bars5m: [], bars10m: bars, now: t + 50 * M });
  const mid = r.view.tests.filter((x) => x.tf === "10m" && x.level === "MIDLINE");
  assert.equal(mid.length, 4); assert.ok(mid.every((x) => x.defended && x.winner === "SELLERS"));
  assert.equal(r.view.defense["10m|MIDLINE"].count, 4);
  // A bar that only opens at the level and drifts away (no poke) is not a new test.
  const drift = updateZoneState({ zone, bars5m: [], bars10m: [b10(0, 7420, 7425, 7419, 7424), b10(1, 7424, 7434, 7423, 7432.75), b10(2, 7432.75, 7433, 7428, 7429)], now: t + 30 * M });
  assert.equal(drift.view.tests.filter((x) => x.level === "MIDLINE").length, 1);
});

test("Sentinel #514-3: a state saved by #513 (no first10mMs) is back-filled on the FIRST cycle", () => {
  const { b1 } = t0of();
  const now = az("2026-12-02", "07:52") + 30000;
  const price = b1.find((b) => b.time * 1000 <= now && now < b.time * 1000 + M).close;
  const late = liveArgs(b1, now - 60000, { currentPrice: price }); late.bars5m = late.bars5m.slice(-6); late.bars10m = [];
  const first = buildEngine3V7(late);
  const st = structuredClone(first.nextState);
  for (const z of Object.values(st.zoneState.zones)) delete z.first10mMs; // as #513 saved it
  const r = buildEngine3V7({ ...liveArgs(b1, now, { currentPrice: price }), priorState: st });
  assert.ok(r.output.zone.memory["10m|MIDLINE"]?.defendedBySellers >= 4, JSON.stringify(r.output.zone.memory));
});

test("Sentinel #514-4: price order = in-process price, forming 1m, completed 1m (<= 2 min), then the last 10m close only if as fresh", () => {
  const T = Date.parse("2026-11-03T15:00:00Z");
  const z = F.candidate({ low: 7000, high: 7040 });
  const one = (startMs, c) => ({ time: startMs / 1000, open: c, high: c + 0.25, low: c - 0.25, close: c });
  const now = T + 10 * M + 30000;
  const fresh1m = [one(T + 9 * M, 7021)];
  const stale10 = { price: 7030, atMs: now - 9 * M, source: "LAST_COMPLETED_10M_CLOSE" };
  let r = buildEngine3V7({ engine26LocationCandidate: z, bars1m: fresh1m, fallbackPrice: stale10, evaluationTimeMs: now });
  assert.equal(r.output.location.priceSource, "LAST_COMPLETED_1M_CLOSE"); assert.equal(r.output.location.price, 7021);
  r = buildEngine3V7({ engine26LocationCandidate: z, bars1m: [], fallbackPrice: stale10, evaluationTimeMs: now });
  assert.equal(r.output.location.priceSource, "UNAVAILABLE", "a 9-min-old 10m close is too stale");
  r = buildEngine3V7({ engine26LocationCandidate: z, bars1m: [], fallbackPrice: { ...stale10, atMs: now - 60000 }, evaluationTimeMs: now });
  assert.equal(r.output.location.priceSource, "LAST_COMPLETED_10M_CLOSE");
  // Within the Dec 3 feed guard (<= 3.0 pts from the fresh 1m close) the in-process price still wins.
  r = buildEngine3V7({ engine26LocationCandidate: z, bars1m: fresh1m, currentPrice: 7023, evaluationTimeMs: now });
  assert.equal(r.output.location.priceSource, "CURRENT_PRICE");
});
