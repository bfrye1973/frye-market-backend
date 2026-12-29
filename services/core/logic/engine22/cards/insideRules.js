// Engine 22 wave cards: the smaller waves a BOT shows inside a wave (`lastMove`, `shown`) must follow the same locked rules as a count of their own.
// Without this a bot could rest a wave on five smaller waves whose wave 4 closed inside wave 1. Prices in one contract. Wicks mark the points; only a
// 10-minute close breaks a line. Brian's own counts do not come here.
import {CORRECTIONS, endFindings, FLAT_B_LEAST, TRIANGLE} from "./shapeRules.js";
import {FLAT_B_LIMIT, legProblem, shortestProblem, wavesOf} from "./waveRules.js";
import {money, waveText} from "./waveNames.js";

/** points: [{price, t}], every turn from start to end. candles: finished ones [{t, close}]. [] = these smaller waves are good. */
export function insideProblems({pattern, points, candles}) {
  const p = points.map(x => x.price), up = p[0] < p.at(-1), dir = up ? 1 : -1, shape = wavesOf({pattern, direction: p[1] > p[0] ? "UP" : "DOWN", points}), size = i => Math.abs(p[i + 1] - p[i]), out = [];
  const bad = legProblem(shape) ?? shortestProblem(shape);
  if (bad) return [[bad.text.replace(/^Problem: /, ""), bad.detail].filter(Boolean).join(", ")];
  const closed = (i, line, what) => { // a close against the move, during the wave that runs from point i to the next one
    const c = candles.find(x => x.t > points[i].t && x.t <= points[i + 1].t && (x.close - line) * dir < 0);
    if (c) out.push(`${what} (10-minute close ${money(c.close)} past ${money(line)})`);
  };
  if (pattern === "1-5") { closed(1, p[0], "wave 2 went past the start of wave 1"); closed(3, p[1], "wave 4 closed inside wave 1"); }
  if (pattern.startsWith("W-X-Y")) {
    closed(1, p[0], "wave X went past the start of wave W");
    if (pattern === "W-X-Y-X-Z") closed(3, p[2], "the second wave X went past the start of wave Y");
    out.push(...endFindings({pattern, direction: up ? "UP" : "DOWN", points}, shape).filter(f => !f.warnOnly).map(f => f.text));
  }
  if (pattern === "A-B-C") {
    const back = size(1) / size(0), past = (p[2] - p[0]) * dir < 0, fits = Object.entries(CORRECTIONS).filter(([k]) => k !== "FLAT").some(([k, t]) => (t.flat ? back >= FLAT_B_LEAST && back <= FLAT_B_LIMIT && Boolean(t.bPasses) === past : !past)
      && !endFindings({pattern, correction: k, direction: up ? "UP" : "DOWN", points}, shape).some(f => !f.warnOnly));
    if (!fits) out.push(`${waveText("A")}, B and C fit no type: B came back ${(back * 100).toFixed(1)}% of A`);
  }
  if (pattern === TRIANGLE) {
    const l = [0, 1, 2, 3, 4].map(size), smaller = l.slice(2).every((x, i) => x < l[i + 1]) && l[2] < l[1], bigger = l.slice(1).every((x, i) => x > l[i]);
    if (!smaller && !bigger) out.push("the legs neither shrink nor grow each time, so it is no triangle");
  }
  return out;
}
