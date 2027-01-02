// Frozen Ironbeam price guard (owner Dec 22 2026). Synthetic prices only.
import test from "node:test";
import assert from "node:assert/strict";
import { frozenCheck, frozenCheckFor } from "../logic/trading/ironbeam/ownerOrders.js";

const now = Date.UTC(2099, 0, 5, 15, 0, 30);
const bars = (closes) => closes.map((c, i) => ({ time: Math.floor(now / 1000) - 60 * (closes.length - 1 - i) - 30, open: c, high: c + 1, low: c - 1, close: c }));

test("Ironbeam price stuck far above live range -> frozen, use our feed", () => {
  const r = frozenCheck(2088.25, bars([2073, 2068, 2069]), now);
  assert.equal(r.frozen, true);
  assert.equal(r.feedLast, 2069);
});
test("Ironbeam price inside the range (±1) -> trusted", () => {
  assert.equal(frozenCheck(2070.5, bars([2073, 2068, 2069]), now).frozen, false);
  assert.equal(frozenCheck(2066.5, bars([2073, 2068, 2069]), now).frozen, false);
});
test("our feed old -> never overrides Ironbeam", () => {
  assert.equal(frozenCheck(2088, bars([2073, 2068, 2069]), now + 10 * 60_000).frozen, false);
});
test("no feed -> never overrides", () => {
  assert.equal(frozenCheck(2088, [], now).frozen, false);
  assert.equal(frozenCheck(2088, null, now).frozen, false);
});
test("Ironbeam gives no price but feed is fresh -> show feed", () => {
  const r = frozenCheck(null, bars([2073, 2068, 2069]), now);
  assert.equal(r.frozen, true);
  assert.equal(r.feedLast, 2069);
});

test("review: only checks a position in the feed's contract month (roll week safe)", () => {
  const feed = { contract: "ESH9", bars: bars([2073, 2068, 2069]) };
  assert.equal(frozenCheckFor("XCME:MES.H99", 2088, feed, now).frozen, true);
  assert.equal(frozenCheckFor("XCME:MES.Z98", 2130, feed, now).frozen, false);
  assert.equal(frozenCheckFor("XCME:MES.H99", 2088, { contract: null, bars: feed.bars }, now).frozen, false);
});
