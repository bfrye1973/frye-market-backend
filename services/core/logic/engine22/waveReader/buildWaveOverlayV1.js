// Engine 22 WAVE OVERLAY (owner 12/10): the wave layer drawn on Engine 3's shared pictures, built from the published
// wave-read-inputs body. PURE. Only numbers Engine 22 already published are used (never computed here, never invented).
// Per live degree: current wave + direction + stage, the active wave's fib list, must hold / kill / confirm / hard limit,
// the NEXT row (data only, for the Wave Reader), and the P16 stand-down lines when the card is dead.
// Display / research only: noExecution, noPermissionCreated; it never changes a label or an anchor.

export const WAVE_OVERLAY_SCHEMA = "engine22.waveOverlay.v1";
// Ladder (WAVE_RULES.md P1), higher degree first.
export const DEGREE_ORDER = Object.freeze(["primary", "intermediate", "minor", "minute", "subminute", "micro", "submicro"]);
// Owner chart colours (P1, 12/03). Black degrees use the rulebook's stand-ins on the dark chart: Primary white, Micro silver.
export const DEGREE_COLORS = Object.freeze({
  primary: "#ffffff", intermediate: "#3b82f6", minor: "#22d3ee", minute: "#ef4444",
  subminute: "#38bdf8", micro: "#c0c0c0", submicro: "#84cc16",
});
export const MAX_FIB_PER_DEGREE = 8;
export const MAX_STANDDOWN_LINES = 8;

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const num = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const first = (...xs) => xs.map(num).find((x) => x !== null) ?? null;
const fmt = (x) => (x % 1 === 0 ? String(x) : String(x));

/** Lines of one degree card (only published numbers). */
function degreeLines(degree, card, gateDegree) {
  const out = [];
  const add = (role, price, label) => { const p = num(price); if (p !== null && p > 0) out.push({ role, price: p, label }); };
  // Active wave's fib list (the card's own `levels`; W3 cards also publish the locked W2 retracement map).
  const fibs = arr(card.levels).filter((l) => num(l?.price) !== null).slice(0, MAX_FIB_PER_DEGREE);
  for (const l of fibs) add("FIB", l.price, `${num(l.ratio) !== null ? l.ratio : l.key ?? "fib"}${l.status && l.status !== "WATCH" ? ` ${String(l.status).toLowerCase().replace(/_/g, " ")}` : ""}`);
  add("MUST_HOLD", first(card.mustHold?.price, card.completionLevels?.mustHold), "must hold");
  add("KILL", first(card.killRule?.price, card.waveEnd?.kill, gateDegree?.killLine), "kill");
  add("CONFIRM", first(card.waveEnd?.confirm, card.completionLevels?.confirmLine, card.abcStatus?.confirm?.price, card.confirmRule?.price), "confirm");
  add("HARD_LIMIT", first(card.hardLimit?.price, card.hardFloor?.price, card.floor?.price), "hard limit");
  return out;
}

/**
 * @param {object} inputs  wave-read-inputs body (engine22.waveReadInputs.v1)
 * @returns {object} overlay data {schema, status, gate, degrees[], lines[], legend[]}
 */
export function buildWaveOverlayV1(inputs) {
  const base = { schema: WAVE_OVERLAY_SCHEMA, researchOnly: true, noExecution: true, noPermissionCreated: true, onlyPublishedNumbers: true };
  try {
    if (!isObj(inputs) || inputs.status !== "OK" || !isObj(inputs.fibLevels)) {
      return { ...base, status: "UNAVAILABLE", reason: inputs?.reason ?? "WAVE_READ_INPUTS_UNAVAILABLE", gate: inputs?.countGate?.status ?? "UNKNOWN", degrees: [], lines: [], legend: [] };
    }
    const gate = isObj(inputs.countGate) ? inputs.countGate : null;
    const gateBy = new Map(arr(gate?.degreesChecked).filter((d) => d?.degree).map((d) => [d.degree, d]));
    const sd = isObj(inputs.standDown) && inputs.standDown.active === true ? inputs.standDown : null;
    const deadSet = new Set(arr(sd?.deadDegrees));
    const price = num(inputs.currentPrice?.price ?? inputs.currentPrice);
    const degrees = [];
    for (const degree of DEGREE_ORDER) {
      const card = inputs.fibLevels[degree];
      if (!isObj(card) || card.status !== "OK" || card.live === false) continue;
      const g = gateBy.get(degree) ?? null;
      const dead = deadSet.has(degree) || g?.state === "KILLED" || card.stage === "COUNT_INVALID_RECOUNT_PENDING";
      const lines = dead ? [] : degreeLines(degree, card, g);
      // P16: a dead card shows its stand-down map (nearest to price first), never the dead count's targets.
      const sdLines = arr(card.standDownWatch).filter((l) => num(l?.price) !== null)
        .map((l) => ({ role: "STANDDOWN", price: num(l.price), label: `${l.label ?? "line"}${l.status && l.status !== "WATCH" ? ` ${String(l.status).toLowerCase().replace(/_/g, " ")}` : ""}` }))
        .sort((a, b) => (price === null ? 0 : Math.abs(a.price - price) - Math.abs(b.price - price))).slice(0, MAX_STANDDOWN_LINES);
      if (dead) lines.push(...sdLines);
      const we = isObj(card.waveEnd) ? { status: card.waveEnd.status ?? null, price: num(card.waveEnd.price), wave: card.waveEnd.wave ?? null, level: card.waveEnd.level ?? null, levelPrice: num(card.waveEnd.levelPrice) } : null;
      const next = isObj(card.next) ? { label: card.next.label ?? null, levels: arr(card.next.levels).filter((l) => num(l?.price) !== null).map((l) => ({ ratio: num(l.ratio), price: num(l.price) })) } : null;
      degrees.push({
        degree, color: DEGREE_COLORS[degree] ?? "#9ca3af",
        wave: card.activeWave ?? null, direction: card.direction ?? null, stage: card.stage ?? null,
        status: dead ? "DEAD_STAND_DOWN" : we?.status === "CONFIRMED" ? "CONFIRMED" : "CANDIDATE",
        waveEnd: we, next, gateState: g?.state ?? null, dead, lines,
      });
    }
    const gateStatus = gate?.status ?? "UNKNOWN";
    const head = `ENGINE 22 WAVES (SHADOW) · GATE ${gateStatus}${sd ? ` · STAND DOWN SINCE ${sd.sinceAz ?? "?"}` : ""}`;
    const legend = [{ s: head, c: gateStatus === "OK" ? "#e5e7eb" : "#facc15" }];
    for (const d of degrees) {
      const wave = d.wave ? String(d.wave) : "-";
      const dir = d.direction ? ` ${d.direction}` : "";
      const tail = d.dead ? " · DEAD (RECOUNT)" : d.waveEnd?.status ? ` · END ${d.waveEnd.status}${d.waveEnd.price !== null ? ` ${fmt(d.waveEnd.price)}` : ""}` : ` · ${d.status}`;
      legend.push({ s: `${d.degree.toUpperCase()} ${wave}${dir}${tail}`, c: d.color });
    }
    const lines = [];
    for (const d of degrees) for (const l of d.lines) {
      lines.push({ price: l.price, color: d.color, role: l.role, degree: d.degree,
        dash: l.role === "FIB" ? [3, 5] : l.role === "STANDDOWN" ? [2, 3] : l.role === "KILL" || l.role === "HARD_LIMIT" ? null : [10, 4],
        width: l.role === "KILL" || l.role === "HARD_LIMIT" ? 2 : 1.25,
        label: `${d.degree.slice(0, 3).toUpperCase()} ${l.label} ${fmt(l.price)}` });
    }
    return { ...base, status: "OK", asOf: inputs.asOf ?? null, gate: gateStatus, standDown: sd ? { sinceAz: sd.sinceAz ?? null, reason: sd.reason ?? null } : null, degrees, lines, legend };
  } catch (err) {
    return { ...base, status: "UNAVAILABLE", reason: `OVERLAY_ERROR: ${String(err?.message || err).slice(0, 120)}`, gate: "UNKNOWN", degrees: [], lines: [], legend: [] };
  }
}

/** Every price the overlay shows (for the "no invented numbers" check). */
export function overlayPrices(overlay) {
  const out = [];
  for (const l of arr(overlay?.lines)) if (fin(l.price)) out.push(l.price);
  for (const d of arr(overlay?.degrees)) { if (fin(d.waveEnd?.price)) out.push(d.waveEnd.price); for (const l of arr(d.next?.levels)) if (fin(l.price)) out.push(l.price); }
  return out;
}
