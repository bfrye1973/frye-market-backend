// Engine 3 v8 — the cage + the strict code caller (docs/engines/ENGINE3.md §00). Locked owner cases first.
// Synthetic candles only (no market data in the repo). `live()` replays candle by candle like the server: one call per
// completed 10m candle, keeping the GO ledger between calls.
import test from "node:test";
import assert from "node:assert/strict";
import { decideV8 as decideRaw, cage as cageRaw, entryArea, engine22Status, readActiveMove, nextZone, trendLine, norm10m, strongBreak } from "../logic/engine3/v8/decide.js";
import { V8_CONFIG } from "../logic/engine3/v8/config.js";
import { strategy1Stop as strategy1StopOf } from "../logic/engine3/v8/decide.js";

const MIN = 60000, TEN = 10 * MIN, T0 = Date.UTC(2026, 11, 1, 0, 0);
// Engine 22 count OK unless a test says otherwise (missing Engine 22 data blocks: owner Dec 7)
const E22_OK = { countKilled: false };
const decideV8 = (p, cfg) => decideRaw({ engine22: E22_OK, ...p }, cfg);
const cage = (p, cfg) => cageRaw({ engine22: E22_OK, ...p }, cfg);

/** 10m candles from closes: open = previous close, 1-pt wicks; per-bar overrides { i: {...} }. */
function candles(closes, over = {}, t0 = T0) {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { startMs: t0 + i * TEN, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 100, ...(over[i] ?? {}) };
  });
}
const path = (points, n = 4) => {
  const out = [points[0]];
  for (let k = 1; k < points.length; k++) for (let j = 1; j <= n; j++) out.push(Math.round((points[k - 1] + (points[k] - points[k - 1]) * j / n) * 4) / 4);
  return out;
};
const closeOf = (b) => b.startMs + TEN + MIN;
/** Run like the server: one decision per completed candle from `from`, ledger carried between calls. */
function live(bars, input, from = bars.length - 1) {
  let ledger = [], r = null;
  const all = [];
  for (let i = from; i < bars.length; i++) {
    r = decideV8({ ...input, bars10m: bars.slice(0, i + 1), now: closeOf(bars[i]), ledger });
    ledger = [...ledger, ...r.ledgerUpdates];
    all.push(r);
  }
  return { r, ledger, all };
}
const UP_RUNNING = { value: "UP", phase: "RUNNING" };
const UP_FADING = { value: "UP", phase: "FADING" };
const DOWN_RUNNING = { value: "DOWN", phase: "RUNNING" };

const Z_TOP = { low: 7268, high: 7308, midline: 7288 };
const Z_LOW = { low: 7186, high: 7226, midline: 7206 };
const Z_DEC16 = { low: 7082, high: 7130, midline: 7106 };
const ZONES = [Z_LOW, Z_TOP, Z_DEC16];
// ~13 hours of a steady up move below the zones (gives the 30m EMA10 its history), then each scenario
const UP_BASE = path([6880, 6920, 6905, 6950, 6935, 6980, 6965, 7010, 7000, 7040, 7030, 7060, 7050, 7070], 6);

// ---------- the locked owner cases ----------

test("Case 001 (Dec 16 23:05 / Dec 17 00:05): up from BELOW the zone, never reaching the midline -> WAIT; the cage allows nothing below the zone", () => {
  const closes = [...UP_BASE, 7066, 7072, 7076, 7079, 7078, 7077, 7075.5, 7076.5];
  const bars = candles(closes, { [closes.length - 4]: { high: 7083.75 }, [closes.length - 1]: { high: 7083.5 } });
  const { r, all } = live(bars, { zone: Z_DEC16, zones: ZONES, activeMove: UP_RUNNING }, UP_BASE.length);
  assert.equal(r.call, "WAIT");
  assert.ok(all.every((x) => x.call === "WAIT"), "WAIT at every candle");
  assert.deepEqual(r.allowedCalls, ["WAIT"], "below the zone: LOCATION blocks both sides; above the 30m EMA10 blocks SHORT");
  const short = r.cage.locks.filter((l) => l.side === "SHORT" && !l.pass).map((l) => l.name);
  assert.ok(short.includes("LOCATION") && short.includes("NOT_AGAINST_30M_EMA"));
  assert.ok(!short.includes("NOT_AGAINST_RUNNING_ACTIVE_MOVE")); // removed by the owner Dec 20 15:18; Case 001 is still blocked by LOCATION + 30m EMA10
  // with the Engine 29 feed stale, the 30m EMA10 lock still blocks the SHORT
  const stale = live(bars, { zone: Z_DEC16, zones: ZONES, activeMove: { value: "UNKNOWN", reason: "FEED_STALE" } }).r;
  assert.equal(stale.cage.locks.find((l) => l.side === "SHORT" && l.name === "NOT_AGAINST_30M_EMA").pass, false);
});

test("Case 001 cage: sellers take and hold the midline inside the zone in an up move -> the GO is born dead (cage), never comes back", () => {
  const closes = [...UP_BASE, 7080, 7095, 7112, 7114, 7100, 7098, 7097, 7099];
  const bars = candles(closes);
  const { r, all, ledger } = live(bars, { zone: Z_DEC16, zones: ZONES, activeMove: UP_RUNNING }, UP_BASE.length);
  assert.ok(all.every((x) => x.call !== "SHORT"), "never SHORT (buyers' LONG at 7114 is with the move and allowed)");
  assert.equal(r.call, "WAIT");
  assert.ok(r.facts.events.some((e) => e.type === "GO_DEAD" && e.side === "SHORT" && e.reason.startsWith("BLOCKED_BY_CAGE")));
  // finding P2: later the move fades — the old SHORT stays dead (no late entry)
  const r2 = decideV8({ zone: Z_DEC16, zones: ZONES, bars10m: bars, now: closeOf(bars.at(-1)) + 2 * MIN, activeMove: UP_FADING, ledger });
  assert.equal(r2.call, "WAIT");
});

test("Case 002 (Dec 17 tap): up move stalls under the TOP zone midline -> no SHORT up top", () => {
  const closes = [...UP_BASE, ...path([7070, 7130, 7118, 7180, 7168, 7230, 7218, 7262, 7250], 4), 7258, 7266, 7272, 7270, 7262, 7257];
  const bars = candles(closes, { [closes.length - 4]: { high: 7276.75 } });
  const { r, all } = live(bars, { zone: Z_TOP, zones: ZONES, activeMove: UP_RUNNING }, closes.length - 7);
  assert.ok(all.every((x) => x.call === "WAIT"));
  assert.equal(r.facts.zoneRead.owner, null, "nobody took the 7288 midline");
  assert.equal(r.cage.allowed.SHORT, false);
});

test("Case 003 (Dec 17 night): price holds just above the TOP of the zone, never reaching the midline -> code WAITs; the AI exception is open", () => {
  const hold = [7228.75, 7233, 7228.25, 7231, 7230.5, 7229.5, 7230.25, 7231.25, 7230.75];
  const closes = [...UP_BASE, ...path([7070, 7130, 7118, 7180, 7168, 7232], 4), 7236, ...hold];
  const bars = candles(closes, { [closes.length - 5]: { low: 7224.5 } });
  const { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, closes.length - hold.length);
  assert.equal(r.call, "WAIT");
  // owner Dec 21 (§00 4b): buyers took and held the midline on the way up and price came back within 2 h -> buyers still
  // own the zone; the code still WAITs because the close is outside the drawn zone
  assert.equal(r.facts.zoneRead.owner, "LONG");
  assert.ok(r.reasons.some((x) => /LONG not yet: INSIDE_DRAWN_ZONE/.test(x)), r.reasons.join(" | "));
  assert.deepEqual(r.cage.aiExceptionCalls, ["LONG_HOLDING_ABOVE_ZONE"], "with the move, holding just above the zone top: only the AI may call it");
  assert.ok(!r.allowedCalls.includes("LONG"), "the code caller itself stays inside the drawn zone");
});

test("Case 004 (Dec 18 red 30m candle at the top): price far above the 30m EMA10 -> no SHORT", () => {
  const closes = [...UP_BASE, ...path([7070, 7200, 7190, 7300, 7290, 7385], 4), 7360, 7350, 7356, 7362];
  const z = { low: 7335.25, high: 7373.25 };
  const bars = candles(closes);
  const { r } = live(bars, { zone: z, zones: [...ZONES, z], activeMove: UP_RUNNING });
  assert.equal(r.cage.allowed.SHORT, false);
  assert.equal(r.cage.locks.find((l) => l.side === "SHORT" && l.name === "NOT_AGAINST_30M_EMA").pass, false);
});

// ---------- the strict code caller ----------

// Steady up move into Z_LOW from below: buyers take 7206 and hold, price above the 30m EMA10 (with the move).
const INTO_LOW = [...UP_BASE, ...path([7070, 7120, 7110, 7160, 7150, 7196], 4), 7199, 7200, 7203];

test("GO LONG: buyers take the midline and hold, with the move -> GO forms on that candle, written LIVE to the ledger", () => {
  const bars = candles([...INTO_LOW, 7209, 7211]);
  const { r, ledger } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length - 3);
  assert.equal(r.call, "LONG");
  assert.equal(r.entryOk, true);
  assert.equal(ledger.filter((e) => e.status === "LIVE").length, 1);
});

test("Confirmation: one 10m close across the midline is not enough", () => {
  const bars = candles([...INTO_LOW, 7209]);
  const { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT");
  assert.ok(r.reasons.some((x) => x.startsWith("WAITING_FOR_HOLD: LONG")));
});

test("Finding P1: no GO on a candle that closes on the OTHER side of the midline", () => {
  // buyers take at 7212, own at 7220 (too far past: 25% of 40 = 10 -> max 7216), next close 7200 is below the midline
  const bars = candles([...INTO_LOW, 7212, 7220, 7200]);
  const { all } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.ok(all.every((x) => x.call !== "LONG"), "never GO LONG on the 7200 close");
});

test("Location: hold candle more than 25% past the midline -> WAIT; a later retest near the midline on the owner's side -> GO", () => {
  const bars = candles([...INTO_LOW, 7210, 7219, 7213]);
  const { all } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.equal(all.at(-2).call, "WAIT");
  assert.equal(all.at(-1).call, "LONG");
});

test("A GO not seen live when it formed (e.g. after a restart with no ledger) stays dead", () => {
  const bars = candles([...INTO_LOW, 7209, 7211, 7212, 7213]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: closeOf(bars.at(-1)), activeMove: UP_RUNNING, ledger: [] });
  assert.equal(r.call, "WAIT");
  assert.ok(r.facts.events.some((e) => e.type === "GO_DEAD" && e.reason === "NOT_SEEN_LIVE_WHEN_IT_FORMED"));
});

test("Negotiation: closes switching sides of the midline -> NEUTRAL + alert; a strong break candle out of it -> GO on that close", () => {
  const neg = [7209, 7203, 7208, 7202];
  let bars = candles([...INTO_LOW, ...neg]);
  let { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.equal(r.facts.zoneRead.negotiating, true);
  assert.ok(r.reasons.some((x) => x.startsWith("NEGOTIATING")));
  assert.ok(r.facts.events.some((e) => e.type === "NEGOTIATING"));
  // strong break: full green body closing 8 pts (>= 15% of 40 = 6) past the midline, inside 25% (7216)
  bars = candles([...INTO_LOW, ...neg, 7214], { [INTO_LOW.length + 4]: { open: 7202.5, high: 7214.5, low: 7202, close: 7214 } });
  ({ r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length));
  assert.equal(r.call, "LONG");
  assert.equal(r.facts.events.find((e) => e.type === "OWNS_MIDLINE" && e.side === "LONG").how, "STRONG_BREAK_OUT_OF_NEGOTIATION");
});

test("A weak break out of a negotiation still needs one more close holding", () => {
  const bars = candles([...INTO_LOW, 7209, 7203, 7208, 7202, 7207.5]);
  const { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.equal(r.call, "WAIT");
  assert.ok(r.reasons.some((x) => x.startsWith("WAITING_FOR_HOLD: LONG")));
});

test("GO ends when price reaches the next zone", () => {
  const bars = candles([...INTO_LOW, 7209, 7211, 7230, 7250, 7262, 7270]);
  const { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.equal(r.call, "WAIT");
  assert.equal(r.go.lastEnded.reason, "REACHED_NEXT_ZONE");
});

test("GO stays on when price leaves the zone in its direction (no new entry outside); ends after 60 min with no fill of THIS GO", () => {
  const head = [...INTO_LOW, 7209, 7211, 7228, 7234];
  let bars = candles(head);
  let { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.equal(r.call, "LONG");
  assert.equal(r.entryOk, false, "outside the zone: no new entry");
  bars = candles([...head, 7232, 7233, 7231, 7232]);
  ({ r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING, fill: { goStartMs: 123, filled: true } }, INTO_LOW.length));
  assert.equal(r.call, "WAIT", "a fill of another GO does not count");
  assert.equal(r.go.lastEnded.reason, "NO_FILL_60_MIN");
});

test("GO ends only when the other side takes AND holds the midline (one close against is not enough)", () => {
  const head = [...INTO_LOW, 7209, 7211];
  let bars = candles([...head, 7203]);
  let { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  assert.equal(r.call, "LONG");
  bars = candles([...head, 7203, 7201]);
  ({ r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length));
  assert.equal(r.go.lastEnded?.reason, "OTHER_SIDE_TOOK_AND_HELD_MIDLINE");
  assert.notEqual(r.call, "SHORT", "the cage keeps a SHORT out in an up move");
});

test("Finding F03: Engine 22 kill ends the GO and it never comes back when the count is OK again", () => {
  const bars = candles([...INTO_LOW, 7209, 7211, 7212]);
  const first = live(bars.slice(0, -1), { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  const killed = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars.slice(0, -1), now: closeOf(bars.at(-2)) + 2 * MIN, activeMove: UP_RUNNING, engine22: { countKilled: true }, ledger: first.ledger });
  assert.equal(killed.go.lastEnded.reason, "ENGINE22_COUNT_KILLED");
  const ledger = [...first.ledger, ...killed.ledgerUpdates];
  const after = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: closeOf(bars.at(-1)), activeMove: UP_RUNNING, engine22: { countKilled: false }, ledger });
  assert.equal(after.call, "WAIT");
});

// ---------- the cage ----------

test("Fresh data: stale candles, no zone, a visit that started before the window, not enough 30m history -> WAIT, nothing allowed", () => {
  const bars = candles([...INTO_LOW, 7209, 7211]);
  let r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: closeOf(bars.at(-1)) + 30 * MIN, activeMove: UP_RUNNING });
  assert.ok(r.health.includes("STALE_10M_CANDLES"));
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
  r = decideV8({ zone: null, bars10m: bars, now: closeOf(bars.at(-1)), activeMove: UP_RUNNING });
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
  r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars.slice(-3), now: closeOf(bars.at(-1)), activeMove: UP_RUNNING });
  assert.ok(r.health.includes("VISIT_START_NOT_IN_WINDOW"));
  assert.equal(r.call, "WAIT");
  const short = candles([7180, 7190, 7199, 7203, 7209, 7211]);
  r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: short, now: closeOf(short.at(-1)), activeMove: UP_RUNNING });
  assert.equal(r.cage.locks.find((l) => l.name === "TREND_LINE_READY").pass, false);
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
});

test("Engine 26 says not at the zone -> no GO forms and no entry", () => {
  const bars = candles([...INTO_LOW, 7209, 7211]);
  const { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING, atZone: false }, INTO_LOW.length);
  assert.equal(r.call, "WAIT");
  assert.equal(r.entryOk, false);
});

test("Only completed 10m candles count; malformed candles are dropped", () => {
  const bars = candles([...INTO_LOW, 7209, 7211]);
  const r = decideV8({ zone: Z_LOW, zones: ZONES, bars10m: bars, now: bars.at(-1).startMs + 5 * MIN, activeMove: UP_RUNNING });
  assert.equal(r.call, "WAIT", "the hold candle has not closed yet");
  const bad = norm10m([{ startMs: T0, open: 1, high: 0, low: 2, close: 1 }, { startMs: T0 + 5 * MIN, open: 1, high: 2, low: 0, close: 1 }], T0 + 60 * MIN);
  assert.equal(bad.length, 0);
});

test("Active Move reading: running / not running / unknown / too old", () => {
  assert.equal(readActiveMove(UP_RUNNING).state, "RUNNING_UP");
  assert.equal(readActiveMove(DOWN_RUNNING).state, "RUNNING_DOWN");
  for (const phase of ["FADING", "STALLED_IN_RANGE", "INSIDE_RANGE"]) assert.equal(readActiveMove({ value: "UP", phase }).state, "NOT_RUNNING");
  assert.equal(readActiveMove({ value: "UP" }).state, "RUNNING_UP", "missing phase counts as running");
  assert.equal(readActiveMove({ value: "NONE" }).state, "NOT_RUNNING");
  assert.equal(readActiveMove({ value: "UNKNOWN" }).state, "UNKNOWN");
  const now = Date.UTC(2026, 11, 18, 18, 0);
  assert.equal(readActiveMove({ ...UP_RUNNING, candleCloseUtc: new Date(now - 60 * MIN).toISOString() }, now).state, "UNKNOWN");
});

test("30m EMA10 lock both ways; unknown Active Move = no vote (the EMA lock still applies)", () => {
  const trendUp = { ok: true, ema: 7100, len: 10, last30mClose: 7110, side: "ABOVE" };
  const trendDn = { ok: true, ema: 7120, len: 10, last30mClose: 7110, side: "BELOW" };
  const z = { low: 7090, high: 7130, midline: 7110, width: 40, id: "z" };
  let c = cage({ z, price: 7110, atZone: true, healthy: true, activeMove: { value: "UNKNOWN" }, trend: trendUp });
  assert.deepEqual(c.allowed, { LONG: true, SHORT: false });
  c = cage({ z, price: 7110, atZone: true, healthy: true, activeMove: { value: "UNKNOWN" }, trend: trendDn });
  assert.deepEqual(c.allowed, { LONG: false, SHORT: true });
  // Owner Dec 20 15:18: no Active Move lock any more — a running DOWN move no longer blocks the LONG the 30m line allows.
  c = cage({ z, price: 7110, atZone: true, healthy: true, activeMove: DOWN_RUNNING, trend: trendUp });
  assert.deepEqual(c.allowed, { LONG: true, SHORT: false });
  assert.ok(!c.locks.some((l) => l.name === "NOT_AGAINST_RUNNING_ACTIVE_MOVE"));
});

test("Location lock binds both sides: inside the zone and no more than 25% past the midline", () => {
  const trend = { ok: true, ema: 7000, len: 10, last30mClose: 7100, side: "ON" };
  const z = { low: 7090, high: 7130, midline: 7110, width: 40, id: "z" };
  const at = (price) => cage({ z, price, atZone: true, healthy: true, activeMove: { value: "NONE" }, trend }).allowed;
  assert.deepEqual(at(7110), { LONG: true, SHORT: true });
  assert.deepEqual(at(7121), { LONG: false, SHORT: true }, "11 pts above the midline: too far for a LONG");
  assert.deepEqual(at(7099), { LONG: true, SHORT: false });
  assert.deepEqual(at(7085), { LONG: false, SHORT: false }, "outside the zone");
});

test("trendLine needs 20 complete 30m candles; strongBreak needs a full body in its direction", () => {
  assert.equal(trendLine(norm10m(candles(path([7000, 7050], 70)), Date.UTC(2027, 0, 1))).ok, true);
  assert.equal(trendLine(norm10m(candles([7000, 7001, 7002]), Date.UTC(2027, 0, 1))).ok, false);
  const z = { low: 7186, high: 7226, midline: 7206, width: 40 };
  assert.equal(strongBreak("LONG", { open: 7202, high: 7215, low: 7201, close: 7214 }, z), true);
  assert.equal(strongBreak("LONG", { open: 7202, high: 7215, low: 7195, close: 7209 }, z), false);
  assert.equal(V8_CONFIG.trendEmaLen, 10);
});

test("nextZone picks the nearest owner zone in the trade's direction", () => {
  assert.equal(nextZone("LONG", Z_LOW, ZONES).low, 7268);
  assert.equal(nextZone("SHORT", Z_LOW, ZONES).high, 7130);
});

// ---------- v8.2: review fixes (Engine 6 + ChatGPT Engine 3 reviews of v8.1) ----------

test("Engine 22 in the cage: a killed count or no Engine 22 read blocks every new GO and call (owner Dec 7)", () => {
  const bars = candles([...INTO_LOW, 7209, 7211]);
  let { r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING, engine22: { countKilled: true, reason: "ENGINE22_COUNT_INVALID_CONFIRMED" } }, INTO_LOW.length);
  assert.equal(r.call, "WAIT");
  assert.deepEqual(r.allowedCalls, ["WAIT"]);
  assert.equal(r.cage.locks.find((l) => l.name === "ENGINE22_COUNT_OK").pass, false);
  ({ r } = live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING, engine22: null }, INTO_LOW.length));
  assert.deepEqual(r.allowedCalls, ["WAIT"], "no Engine 22 read: no new trading");
  assert.equal(engine22Status({ countKilled: false }).ok, true);
  assert.equal(engine22Status(null, { ...V8_CONFIG, engine22MissingBlocks: false }).ok, true);
});

test("AI exception only WITH a running move: a fading move or a missing Active Move closes it", () => {
  const z = { low: 7186, high: 7226, midline: 7206, width: 40, id: "z" };
  const trend = { ok: true, ema: 7200, len: 10, last30mClose: 7230, side: "ABOVE" };
  const ex = (am) => cage({ z, price: 7230, atZone: true, healthy: true, activeMove: am, trend }).aiExceptionCalls;
  assert.deepEqual(ex(UP_RUNNING), ["LONG_HOLDING_ABOVE_ZONE"]);
  assert.deepEqual(ex(UP_FADING), []);
  assert.deepEqual(ex({ value: "UNKNOWN" }), []);
});

test("Entry area is published for Engine 6 / 8 to check LIVE price; GO says how it formed; identity is passed through", () => {
  const bars = candles([...INTO_LOW, 7209, 7211]);
  const identity = { contract: "ESH7", contractSource: "PRICE_FEED_ES_CONTRACT_OVERRIDE", candidateId: "c1", zoneId: "z-7186", visitId: "E26V-1" };
  const { r } = live(bars, { zone: { ...Z_LOW, id: "z-7186" }, zones: ZONES, activeMove: UP_RUNNING, identity }, INTO_LOW.length);
  assert.equal(r.call, "LONG");
  assert.deepEqual(r.entryArea, { low: 7186, high: 7216 });
  assert.deepEqual(entryArea("SHORT", { low: 7186, high: 7226, midline: 7206, width: 40 }), { low: 7196, high: 7226 });
  assert.equal(r.go.how, "TAKE_AND_HOLD");
  assert.deepEqual(r.identity, identity);
  assert.ok(r.go.key.startsWith("z-7186|LONG|"));
  assert.ok(r.lastCompleted10mCloseUtc);
});

test("Fill timing: a fill of this GO counts only inside its 60 minutes", () => {
  const head = [...INTO_LOW, 7209, 7211];
  const bars = candles([...head, 7212, 7213, 7212, 7213, 7212, 7213, 7212]);
  const first = live(candles(head), { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING }, INTO_LOW.length);
  const goStartMs = first.r.go.startMs;
  const run = (filledAtMs) => live(bars, { zone: Z_LOW, zones: ZONES, activeMove: UP_RUNNING, fill: { goStartMs, filled: true, filledAtMs } }, INTO_LOW.length).r;
  assert.equal(run(goStartMs + 5 * MIN).call, "LONG", "filled inside the window: the GO stays");
  assert.equal(run(goStartMs + 65 * MIN).go.lastEnded.reason, "NO_FILL_60_MIN", "a late fill cannot save an expired GO");
  assert.equal(run(undefined).go.lastEnded.reason, "NO_FILL_60_MIN", "a fill with no time cannot prove it");
});

test("Engine 29 feed marked STALE -> Active Move unknown (no vote); the 30m EMA10 lock still applies", () => {
  assert.equal(readActiveMove({ ...UP_RUNNING, feedStatus: "STALE" }).state, "UNKNOWN");
});

test("end of wave 5 lock (owner Dec 21 07:44): W5 UP with its 1.0 target touched blocks new LONGs only", async () => {
  const { cage: cg, wave5AtTarget } = await import("../logic/engine3/v8/decide.js");
  const trend = { ok: true, ema: 7406, len: 10, last30mClose: 7412.5, side: "ABOVE" };
  const z = { low: 7390, high: 7428, midline: 7409, width: 38, id: "z" };
  const e22 = (lv, complete = false, dir = "UP") => ({ countKilled: false, submicro: { wave: "W5", direction: dir, complete, levels: lv } });
  const touched1 = [{ ratio: 0.618, price: 7381.75, touched: true }, { ratio: 1, price: 7403.5, touched: true }, { ratio: 0.618, price: 7423.5, touched: false }];
  let c = cg({ z, price: 7412.5, atZone: true, healthy: true, trend, engine22: e22(touched1) });
  assert.equal(c.allowed.LONG, false);
  assert.ok(c.locks.find((l) => l.name === "NOT_AT_END_OF_WAVE5" && l.side === "LONG" && !l.pass));
  c = cg({ z, price: 7412.5, atZone: true, healthy: true, trend, engine22: e22(touched1.slice(0, 1)) });
  assert.equal(c.allowed.LONG, true, "only the 0.618 touched: wave 5 not at its end");
  assert.equal(wave5AtTarget(e22([], true, "DOWN")).side, "SHORT");
  assert.equal(wave5AtTarget({ submicro: { wave: "W3", direction: "UP" } }).atTarget, false);
});

// ---- Owner Dec 21: re-entry after a no-fill expiry (rule A, 2-hour window) + stop 11 pts past the edge ----
const Z_DEC21 = { low: 7390, high: 7428, midline: 7409 };
// down-sloping base ABOVE the zone (30m closes end below the 30m EMA10 -> SHORT allowed), then into the zone
const DEC21_BASE = path([7600, 7560, 7520, 7490, 7460, 7440, 7433], 12);
// arrive above the midline, sellers take (7404) + hold (7403) -> GO SHORT; drift down 60 min with no fill (GO expires),
// bounce (7403, 7406) without retaking the midline, then a close below the midline AND below the previous low (7400)
const DEC21_VISIT = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7394, 7396, 7399, 7403, 7406, 7400];

test("stop is 11 points past the far edge of the zone (owner Dec 21)", () => {
  assert.equal(strategy1StopOf("SHORT", Z_DEC21), 7439);
  assert.equal(strategy1StopOf("LONG", Z_DEC21), 7379);
});

test("owner keeps the zone (owner Dec 21, §00 4b): GO SHORT expires with no fill, bounce never retakes the midline, close below midline + previous low -> GO again", () => {
  const bars = candles([...DEC21_BASE, ...DEC21_VISIT]);
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  assert.equal(all[3].call, "SHORT"); assert.equal(all[3].go.how, "TAKE_AND_HOLD");
  const expired = all.findIndex((r, k) => k > 3 && r.call === "WAIT");
  assert.ok(expired > 3);
  // sellers still own the zone, and the record says what the next GO needs (never "nobody has taken the midline")
  assert.equal(all[expired].facts.zoneRead.owner, "SHORT");
  assert.ok(all[expired].reasons.some((x) => /^Sellers own the zone since .*next GO SHORT on a 10m close below the midline 7409/.test(x)), all[expired].reasons.join(" | "));
  assert.ok(!all[expired].reasons.includes("NO_SIDE_HAS_TAKEN_THE_MIDLINE"));
  // the bounce candles (7403, 7406) do not trigger; 7400 (below the 7406 candle's low) does
  assert.equal(all.at(-2).call, "WAIT");
  assert.equal(all.at(-1).call, "SHORT", all.at(-1).reasons.join(" | "));
  assert.equal(all.at(-1).go.how, "OWNER_STILL_HOLDS_ZONE");
  assert.equal(all.at(-1).go.stopShown, 7439);
});

test("no clock (owner Dec 21 12:14): the zone is still the sellers' hours later -> GO SHORT on the next turn-down candle", () => {
  // after the expiry, price drifts under the midline for 4+ hours without buyers ever taking it back
  const drift = Array.from({ length: 26 }, (_, k) => 7402 + (k % 2 ? 1 : 0)); // 4h20m flat at 7402-7403: never retakes 7409
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7394, 7396, ...drift, 7406, 7401];
  const bars = candles([...DEC21_BASE, ...visit]);
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  assert.equal(all.at(-1).call, "SHORT", all.at(-1).reasons.join(" | "));
  assert.equal(all.at(-1).go.how, "OWNER_STILL_HOLDS_ZONE");
});

test("the zone changes hands only when the other side takes AND holds the midline", () => {
  // buyers take (7412) and hold (7413) -> buyers own; one close back below (7406) that does not hold is not a GO SHORT
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7396, 7400, 7405, 7412, 7413, 7406, 7411];
  const bars = candles([...DEC21_BASE, ...visit]);
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  const handover = all.findIndex((r) => r.facts?.zoneRead?.owner === "LONG");
  assert.ok(handover > 0);
  assert.ok(all.slice(handover).every((r) => r.call !== "SHORT"));
  assert.equal(all.at(-1).facts.zoneRead.owner, "LONG");
});

test("a buyers' bounce that does not hold (one close above, next close back below) does not take the zone from sellers", () => {
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7396, 7400, 7405, 7411, 7404, 7399];
  const bars = candles([...DEC21_BASE, ...visit]);
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  assert.equal(all.at(-1).facts.zoneRead.owner, "SHORT");
});

test("a later GO blocked by location says so (more than 25% of the width past the midline)", () => {
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7394, 7396, 7398, 7394];
  const bars = candles([...DEC21_BASE, ...visit]);
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  assert.equal(all.at(-1).call, "WAIT");
  assert.ok(all.at(-1).reasons.some((x) => /SHORT not yet: NEAR_MIDLINE/.test(x)), all.at(-1).reasons.join(" | "));
});

test("price leaves the zone and comes back within 2 h: the sellers still own it (owner Dec 21 12:30-12:33)", () => {
  // sellers own (GO at 7403, expires); a drop BELOW the zone for 50 min (whole 10m candles under 7390), back in, turn-down candle
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7392, 7385, 7383, 7382, 7384, 7383, 7395, 7401, 7404, 7399.75];
  const bars = candles([...DEC21_BASE, ...visit], { 9: {}, });
  for (let k = 9; k <= 13; k++) { const b = bars[DEC21_BASE.length + k]; b.high = Math.min(b.high, 7389); b.low = Math.min(b.low, b.close - 1); }
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  const back = all[14];
  assert.equal(back.facts.zoneRead.owner, "SHORT", back.reasons.join(" | "));
  assert.ok(!back.reasons.includes("NO_SIDE_HAS_TAKEN_THE_MIDLINE"));
  assert.equal(all.at(-1).call, "SHORT", all.at(-1).reasons.join(" | "));
  assert.equal(all.at(-1).go.how, "OWNER_STILL_HOLDS_ZONE");
});

test("price away from the zone for more than 2 h: a new story (nobody owns it until a side takes and holds the midline)", () => {
  const away = Array.from({ length: 14 }, () => 7383); // 140 min fully below the zone
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7392, ...away, 7395, 7401, 7404, 7400];
  const bars = candles([...DEC21_BASE, ...visit]);
  for (let k = 9; k < 9 + away.length; k++) { const b = bars[DEC21_BASE.length + k]; b.high = 7386; b.low = 7380; b.open = 7383; }
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  assert.equal(all.at(-1).facts.zoneRead.owner, null);
  assert.equal(all.at(-1).call, "WAIT");
});

// ---- reviewer findings on #1029 (owner Dec 21 12:37) ----
function stepLive(bars, input, from, killAt = new Set()) {
  // like live(), but Engine 22 reports a kill on the candles in killAt (index inside the visit)
  let ledger = []; const all = [];
  for (let i = from; i < bars.length; i++) {
    const k = i - from;
    const r = decideRaw({ ...input, engine22: { countKilled: killAt.has(k) }, bars10m: bars.slice(0, i + 1), now: closeOf(bars[i]), ledger });
    ledger = [...ledger, ...r.ledgerUpdates]; all.push(r);
  }
  return { all, ledger };
}

test("an Engine 22 kill with no GO live takes the zone away, and it stays away after the kill clears", () => {
  // sellers own (GO 7403, expires), kill on the candle after the expiry, then a turn-down candle that would be a later GO
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7394, 7396, 7399, 7403, 7406, 7400];
  const bars = candles([...DEC21_BASE, ...visit]);
  const { all } = stepLive(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length, new Set([10]));
  assert.equal(all[10].facts.zoneRead.owner, null);
  assert.equal(all.at(-1).facts.zoneRead.owner, null, all.at(-1).reasons.join(" | "));
  assert.equal(all.at(-1).call, "WAIT");
});

test("a GO ended by an Engine 22 kill never comes back, even when the kill clears a minute later", () => {
  const visit = [7420, 7414, 7404, 7403];
  const bars = candles([...DEC21_BASE, ...visit]);
  const input = { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null };
  const n = DEC21_BASE.length;
  let ledger = [];
  for (let i = n; i < bars.length; i++) { const r = decideRaw({ ...input, engine22: E22_OK, bars10m: bars.slice(0, i + 1), now: closeOf(bars[i]), ledger }); ledger = [...ledger, ...r.ledgerUpdates]; }
  const t = closeOf(bars.at(-1));
  const killed = decideRaw({ ...input, engine22: { countKilled: true }, bars10m: bars, now: t + MIN, ledger });
  ledger = [...ledger, ...killed.ledgerUpdates];
  assert.equal(killed.call, "WAIT");
  const cleared = decideRaw({ ...input, engine22: E22_OK, bars10m: bars, now: t + 2 * MIN, ledger });
  assert.equal(cleared.call, "WAIT", cleared.reasons.join(" | "));
  assert.equal(cleared.go.active, false);
  assert.equal(cleared.facts.zoneRead.owner, null);
});

test("no later GO while NEGOTIATING (owner Dec 21 12:37: no confirmation)", () => {
  // sellers own; then the closes go back and forth across the midline: 7406 -> 7412 (buyers take, fails) -> 7404
  const visit = [7420, 7414, 7404, 7403, 7400, 7397, 7395, 7393, 7396, 7400, 7406, 7412, 7404];
  const bars = candles([...DEC21_BASE, ...visit]);
  const { all } = live(bars, { zone: Z_DEC21, zones: [Z_DEC21], activeMove: null }, DEC21_BASE.length);
  const r = all.at(-1);
  assert.equal(r.facts.zoneRead.negotiating, true, r.reasons.join(" | "));
  assert.equal(r.call, "WAIT");
});
