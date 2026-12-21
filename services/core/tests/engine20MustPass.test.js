// Engine 20 — Gate 2c: the must-pass cases, at chain level (docs/engine20/MUST_PASS_CASES.md).
// Synthetic prices only (public repo; no licensed data): each case is a made-up session with the SHAPE of the real
// one, at the real zone levels where that helps reading. The whole chain runs with the real engine functions
// (runStrategy1Chain: Engines 3 v8, 4 v8, 6 v2, 26B, 9 v2, 8/7). No rule is copied, nothing is tuned: a failing case
// is reported with the engine that differs.
// Cadence: Gate 1 (#1024) re-checks Engine 6 at live's measured pace while a GO is active (LIVE_CADENCE, the default);
// the Dec 17 entry-area cases run at every cadence the chain offers.
// Synthetic bars move about 1 tick a minute: durations are NOT realistic. Never use these shapes for time-based rules.
import test from "node:test";
import assert from "node:assert/strict";
import { runStrategy1Chain, CHECK_CADENCES } from "../logic/engine20/chain.js";
import { engine4V8ReplayTodTable } from "../logic/engine4/v8/replay.js";
import { entryArea } from "../logic/engine3/v8/decide.js";
import { V8_CONFIG } from "../logic/engine3/v8/config.js";
import { strategy1StopPrice } from "../logic/strategy1/strategy1Stop.js";

const MIN = 60000, FIVE = 5 * MIN, DAY = 86400e3;

/**
 * A synthetic world: 14 quiet days at `base` (Engine 4's time-of-day history, 100 contracts a bar), then `legs`
 * of 5m bars. `legs` = [[close, volume], ...]. Bars start at T0 (aligned to 10 min).
 */
function world(T0, base, legs, { pad = 24 } = {}) {
  const closes = [], vols = [];
  for (let i = 0; i < 14 * 288; i++) { closes.push(base + (i % 2 ? 0.5 : -0.5)); vols.push(100); }
  for (const [c, v] of legs) { closes.push(c); vols.push(v); }
  for (let i = 0; i < pad; i++) { closes.push(closes.at(-1)); vols.push(80); }
  const b5 = closes.map((c, i) => {
    const o = i ? closes[i - 1] : c, startMs = T0 + i * FIVE;
    return { startMs, closeTimeMs: startMs + FIVE, time: startMs / 1000, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.25, close: c, volume: vols[i] };
  });
  const b10 = [];
  for (let i = 0; i + 1 < b5.length; i += 2) {
    const a = b5[i], b = b5[i + 1];
    b10.push({ startMs: a.startMs, closeTimeMs: b.closeTimeMs, open: a.open, high: Math.max(a.high, b.high), low: Math.min(a.low, b.low), close: b.close, volume: a.volume + b.volume });
  }
  const b1 = [];
  for (const b of b5) for (let k = 0; k < 5; k++) {
    const o = b.open + ((b.close - b.open) * k) / 5, c = b.open + ((b.close - b.open) * (k + 1)) / 5;
    b1.push({ time: (b.startMs + k * MIN) / 1000, open: o, high: Math.max(o, c) + 0.25, low: Math.min(o, c) - 0.25, close: c });
  }
  return { T0, b5, b10, b1, visitFrom: T0 + 14 * 288 * FIVE };
}

function chain(w, zones, { tradeRule = "CODE", aiAt = () => null, checkCadence } = {}) {
  const hist = w.b5.map((b) => ({ time: b.time, volume: b.volume }));
  const tod = new Map();
  const todTableAt = (t) => { const k = Math.floor(t / DAY); if (!tod.has(k)) tod.set(k, engine4V8ReplayTodTable(hist, k * DAY)); return tod.get(k); };
  const fromMs = w.T0 + 13 * DAY;
  return runStrategy1Chain({
    segments: [{ contract: "ESH99", fromMs, toMs: w.b10.at(-1).closeTimeMs, isLast: true, bars10m: w.b10, bars5m: w.b5, mgmtBars1m: w.b1,
      mgmtBars5m: w.b5.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })), oneMinuteFromMs: fromMs }],
    zonesAt: () => ({ zones, sha: "synthetic" }),
    e22At: (ms) => ({ read: true, countKilled: false, degree: "MINUTE", wave: "W3", direction: "UP", barCloseUtc: new Date(ms).toISOString() }),
    todTableAt, aiAt, tradeRule, ...(checkCadence ? { checkCadence } : {}),
  });
}

const ramp = (from, to, step, vol) => { const out = []; const n = Math.ceil(Math.abs(to - from) / step); for (let k = 1; k <= n; k++) out.push([Math.round((from + ((to - from) * k) / n) * 4) / 4, vol]); return out; };
const why = (out) => JSON.stringify(out.visits.map((v) => [v.zone.low, v.saidNo?.engine, v.saidNo?.reasons?.slice(0, 3)]));

// ---------------------------------------------------------------------------------------------
// The control: the same shape as the passing engine20Chain test (buyers take + hold the midline with volume).
// Every Engine 4 case below changes ONLY the volume of that shape.
const T_RTH = Date.UTC(2099, 0, 5, 14, 0);   // visit ~16:10Z = 09:10 AZ (regular hours)
const T_ETH = Date.UTC(2099, 0, 5, 9, 0);    // visit ~11:10Z = 04:10 AZ (after hours, like Nov 30 04:00 / 05:01)
const Z1000 = [{ low: 900, high: 940 }, { low: 1000, high: 1040 }, { low: 1100, high: 1140 }];
function longShape(vTake, { runVol = 150, single = false } = {}) {
  return [
    ...ramp(960, 1000, 2, 60),
    ...[1004, 1006, 1008, 1010, 1012, 1014].map((c) => [c, 60]),
    ...[1018, 1024, 1025, 1026].map((c, i) => [c, single ? (i === 1 ? vTake : 60) : vTake]),
    ...ramp(1026, 1125, 3, runVol),
  ];
}

// The controls prove each shape CAN trade, so the "no trade" cases below cannot pass for the wrong reason (e.g. Engine 6
// refusing every GO, as on main before Gate 0 #1018 with TRADE_HISTORY_UNAVAILABLE). They must always pass.
test("control: buyers take + hold the 1020 midline with heavy 5m volume -> one LONG (the chain can trade this shape)", () => {
  const out = chain(world(T_RTH, 960, longShape(400)), Z1000);
  assert.equal(out.trades.length, 1, why(out));
  assert.equal(out.trades[0].side, "LONG");
  assert.equal(out.trades[0].engine4Side, "BUYERS");
  assert.equal(out.trades[0].stop, strategy1StopPrice("LONG", { low: 1000, high: 1040 }), "the shared Strategy 1 stop (owner Dec 21), never a local number");
});

// ---------- Engine 4 cases (docs/engines/ENGINE4.md §2, §5 golden list) ----------

test("E4 case Nov 30 04:00 (LONG at relVol 0.63, after hours) -> Engine 4 NONE, no trade", () => {
  const out = chain(world(T_ETH, 960, longShape(63, { runVol: 63 })), Z1000);
  assert.equal(out.trades.length, 0, why(out));
  const v = out.visits.find((x) => x.zone.low === 1000);
  assert.ok(!v.engine4Sides.includes("BUYERS") && !v.engine4Sides.includes("SELLERS"), `Engine 4 sides ${v.engine4Sides}`);
  assert.ok(out.visits.some((x) => x.saidNo?.engine === "E6"), why(out));
});

test("E4 case Nov 30 05:01 (relVol 0.68, after hours) -> Engine 4 NONE, no trade", () => {
  const out = chain(world(T_ETH, 960, longShape(68, { runVol: 68 })), Z1000);
  assert.equal(out.trades.length, 0, why(out));
  const v = out.visits.find((x) => x.zone.low === 1000);
  assert.ok(!v.engine4Sides.includes("BUYERS"), `Engine 4 sides ${v.engine4Sides}`);
});

test("E4 case Dec 1 08:16 (one heavy candle, regular hours) -> no single-candle confirm, no trade", () => {
  const out = chain(world(T_RTH, 960, longShape(400, { single: true, runVol: 60 })), Z1000);
  assert.equal(out.trades.length, 0, why(out));
  const v = out.visits.find((x) => x.zone.low === 1000);
  assert.ok(!v.engine4Sides.includes("BUYERS"), `Engine 4 sides ${v.engine4Sides}`);
});

// ---------- Engine 3 cases at the real zone levels ----------
// Up move from below (~13 hours, gives the 30m EMA10 its history), like engine3V8.test.js's UP_BASE.
const Z_LOW = { low: 7186, high: 7226 };     // Case 003 zone (Dec 17 night)
const Z_DEC16 = { low: 7082, high: 7130 };   // Case 001 / Dec 17 07:05 zone
const Z_BELOW = { low: 6900, high: 6940 };     // the next zone down (SHORT target), never visited
const ZONES = [Z_BELOW, Z_DEC16, Z_LOW, { low: 7268, high: 7308 }];
const upBase = (to) => ramp(7000, to, 0.5, 120); // ~10 h steady up move, starts above Z_BELOW

test("Case 001 (Dec 16 23:05 AZ): up move from BELOW 7082–7130, never reaching the midline -> no trade (CODE, AI and BOTH)", () => {
  const hover = [7076, 7079, 7078, 7077, 7075.5, 7076.5, 7078, 7077, 7079, 7076].map((c) => [c, 300]);
  const w = world(Date.UTC(2099, 0, 5, 16, 0), 7000, [...upBase(7072), ...hover, ...ramp(7076, 7060, 2, 100)]);
  const code = chain(w, ZONES);
  assert.ok(code.visits.some((v) => v.zone.low === 7082 && v.saidNo?.engine === "E3"), `Engine 26's role woke Engine 3 at the zone and Engine 3 said no: ${why(code)}`);
  for (const [tradeRule, aiAt] of [["CODE", undefined], ["AI", () => ({ aiSide: "SHORT" })], ["BOTH", () => ({ aiSide: "SHORT" })]]) {
    const out = chain(w, ZONES, { tradeRule, aiAt });
    assert.equal(out.trades.filter((t) => t.side === "SHORT").length, 0, `${tradeRule}: ${why(out)}`);
    assert.equal(out.trades.filter((t) => t.zone.low === 7082).length, 0, `${tradeRule}: ${why(out)}`);
  }
});

// Dec 17 07:05 (journal time, UTC = 00:05 AZ): the real PAPER SHORT filled at market 7075.5, below the zone, an hour
// after the 23:05 AZ GO (plan 7106; 30.5 pts away). Rule: a fill inside Engine 3's entry area, or none. The real GO
// itself is Case 001 above (no GO at all now). Here the generic shape: sellers take + hold the 7106 midline with NO
// volume, Engine 4 confirms only after price has left the entry area -> no fill; with volume at the GO -> a fill
// inside the area.
const SHORT_AREA = entryArea("SHORT", { ...Z_DEC16, midline: 7106, width: 48 }, V8_CONFIG);
const DEC17_ZONES = [Z_BELOW, Z_DEC16, { low: 7268, high: 7308 }];
const downBase = (to) => ramp(7240, to, 0.5, 120); // ~10 h steady down move from 7240 (below the 30m EMA10)
function dec17Shape(late) {
  const intoZone = [...downBase(7124), ...[7120, 7116, 7114, 7112, 7114, 7112].map((c) => [c, 90])]; // in the zone above the midline
  if (!late) return [...intoZone, ...[7104, 7100, 7101, 7102].map((c) => [c, 400]), ...ramp(7102, 6950, 3, 150)]; // sellers take (7104) + hold (7102) WITH volume
  // sellers take + hold with NO volume; price slides below the entry area (low 7094) but stays inside the zone; the two
  // heavy 5m bars (Engine 4 SELLERS) come only there, at 7090 / 7087. The window ends while price is still in the zone.
  return [...intoZone, ...[7104, 7100, 7101, 7102].map((c) => [c, 90]), [7096, 90], [7091, 90], [7090, 400], [7087, 400], [7086, 90]];
}
const dec17 = (late) => world(Date.UTC(2099, 0, 5, 16, 0), 7240, dec17Shape(late), { pad: late ? 0 : 24 });

// The same zone traded from the RIGHT side: this is also Case 001's control (the chain can SHORT 7082–7130).
test("Dec 17 07:05 control: sellers take + hold the 7106 midline WITH volume in a down move -> one SHORT, filled inside the entry area", () => {
  const out = chain(dec17(false), DEC17_ZONES);
  const t = out.trades.filter((x) => x.zone.low === 7082);
  assert.equal(t.length, 1, why(out));
  assert.equal(t[0].side, "SHORT");
  assert.equal(t[0].stop, strategy1StopPrice("SHORT", Z_DEC16), "the shared Strategy 1 stop (owner Dec 21), never a local number");
  assert.ok(t[0].entryPrice >= SHORT_AREA.low && t[0].entryPrice <= SHORT_AREA.high, `fill ${t[0].entryPrice} vs ${JSON.stringify(SHORT_AREA)}`);
});

const ALL_CADENCES = Object.entries(CHECK_CADENCES); // LIVE_MEASURED (live: ~75 s cycles + 3-min cron, fill ~95 s later), EVERY_1M, TEN_MINUTE_CLOSES_ONLY

test("Dec 17 07:05: every chain fill is inside Engine 3's entry area (and the control does fill), at every check cadence", () => {
  for (const [name, checkCadence] of ALL_CADENCES) {
    let fills = 0;
    for (const late of [false, true]) {
      const out = chain(dec17(late), DEC17_ZONES, { checkCadence });
      for (const t of out.trades.filter((x) => x.zone.low === 7082)) {
        fills += late ? 0 : 1;
        assert.ok(t.entryPrice >= SHORT_AREA.low && t.entryPrice <= SHORT_AREA.high, `${name}: fill ${t.entryPrice} outside ${JSON.stringify(SHORT_AREA)} (late=${late})`);
      }
    }
    assert.ok(fills >= 1, `${name}: the control must fill at least once`);
  }
});

test("Dec 17 07:05: Engine 4 confirms only after price left the entry area -> no fill, for the right reason, at every check cadence", () => {
  for (const [name, checkCadence] of ALL_CADENCES) {
    const out = chain(dec17(true), DEC17_ZONES, { checkCadence });
    assert.equal(out.trades.filter((x) => x.zone.low === 7082).length, 0, `${name}: ${why(out)}`);
    const v = out.visits.find((x) => x.zone.low === 7082);
    assert.ok(v.engine3Gos.some((g) => g.side === "SHORT"), `${name}: Engine 3 did GO SHORT`);
    assert.ok(v.engine4Sides.includes("SELLERS"), `${name}: Engine 4 did confirm SELLERS (late): ${v.engine4Sides}`);
    // the last check, with Engine 4 SELLERS confirmed and price 7086 inside the zone but past the area (low 7094):
    // Engine 6 refuses because Engine 3 no longer marks the GO entry-ok (its 10m close is past the area).
    assert.equal(v.saidNo?.engine, "E6", `${name}: ${why(out)}`);
    assert.ok(v.saidNo.reasons.includes("ENGINE3_NO_ELIGIBLE_GO"), `${name}: ${JSON.stringify(v.saidNo)}`);
  }
});

// Case 003: price holds just ABOVE the top of 7186–7226 in an up move, never back to the 7206 midline.
function case003() {
  const hold = [7228.75, 7233, 7228.25, 7231, 7230.5, 7229.5, 7230.25, 7231.25, 7230.75].map((c) => [c, 300]);
  // price arrives from above (a quick run through the zone inside one 10m candle, no 10m close inside), then sits on
  // the top edge 7228–7233 for hours, never near the 7206 midline (real: 7218.5–7242 all evening, low 7218.5 at 19:40 AZ)
  return world(Date.UTC(2099, 0, 5, 16, 0), 7000, [...upBase(7170), [7200, 300], [7236, 300], [7240, 300], [7238, 300], [7234, 300], ...hold, ...hold, ...ramp(7231, 7262, 2, 150)]);
}

test("Case 003 (Dec 17 night): hold just above the zone top -> the code rule (CODE) never trades it; BOTH cannot either (needs a code GO)", () => {
  for (const [tradeRule, aiAt] of [["CODE", undefined], ["BOTH", () => ({ aiSide: "LONG" })]]) {
    const out = chain(case003(), ZONES, { tradeRule, aiAt });
    assert.equal(out.trades.filter((x) => x.zone.low === 7186).length, 0, `${tradeRule}: ${why(out)}`);
    assert.ok(out.visits.some((v) => v.zone.low === 7186 && v.saidNo?.engine?.startsWith("E3")), `${tradeRule}: ${why(out)}`);
  }
});

// Was a finding on main (Engine 6 v2 refused the AI rule's GO); fixed by Gate 1 (#1024: the AI GO is shaped like a real
// Engine 3 GO). The AI run must be able to trade.
test("AI rule: an AI LONG on the control shape trades (the AI run can trade at all)", () => {
  const out = chain(world(T_RTH, 960, longShape(400)), Z1000, { tradeRule: "AI", aiAt: () => ({ aiSide: "LONG" }) });
  assert.equal(out.trades.length, 1, why(out));
});

test.todo("Case 003: the AI rule may trade the hold above the top (LONG_HOLDING_ABOVE_ZONE) — not modelled: the exception needs a RUNNING_UP Active Move, which the backtest does not pass (Active Move OFF, owner Dec 20), and the AI path checks the drawn-zone entry area (owner / Engine 3 / Wiring decision)");
