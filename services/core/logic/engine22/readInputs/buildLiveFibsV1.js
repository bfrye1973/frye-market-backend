// Engine 22 LIVE FIBS (owner-approved 12/03 19:09 AZ): GET /api/v1/engine22/live-fibs?symbol=ES.
// Replaces the hand-edited services/core/data/engine22-live-fibs.json for the Engine 18 confluence scorecard.
// Built at request time from the wave-read state (`fibLevels` of the latest cached snapshot; closed 10m bars only).
// Rules:
//   - One list per map. A C target never becomes its own level: it is merged into the label of the retracement level it
//     confirms ("0.5 · C confirms 1.272×A 7372.50"). Two items at the same price are one level.
//   - Only levels in force at asOf: the maps the cards publish at the snapshot time (point-in-time anchor slices). History
//     maps, proposals waiting for the owner and levels that are invalid by rule (below the W2 low, broken, above the cap)
//     are left out.
//   - Roles: RETRACE (W2/W4 retracement), EXTENSION (W3/W5 extensions and end levels), CAP, KILL (kill lines), LIMIT
//     (hard limits). expectedRole: SUPPORT / RESISTANCE, from the direction of the wave.
//   - structure = the most active leg (lowest degree with an active wave). innerComplete = correctionEnd PROPOSED (impulse:
//     inner 5 confirmed). waveEndLikely = innerComplete AND the last closed 10m close within 3.00 pts of a published level
//     (RETRACE / EXTENSION / CAP, or a merged C tag) of that leg's map.
//   - No usable snapshot (UNAVAILABLE, last-good fallback, stale, contract mismatch, no maps) -> HTTP 503 with a reason.
// Research only: never a buy/sell instruction, never Engine 6 permission.
export const LIVE_FIBS_SCHEMA = "engine22.liveFibs.v1";
export const WAVE_END_POINTS = 3;
export const DEFAULT_LIVE_FIBS_MAX_AGE_MS = 15 * 60000;
const SAFETY = Object.freeze({ researchOnly: true, noExecution: true, noPermissionCreated: true });
const DEGREE_NAME = { submicro: "Submicro", micro: "Micro", minute: "Minute", minor: "Minor", intermediate: "Intermediate" };
const STRUCTURE_ORDER = ["submicro", "micro", "minute", "minor", "intermediate"];
const MAP_ORDER = ["intermediate", "minor", "minute", "micro", "submicro"];
const INVALID_STATUS = new Set(["BELOW_W2_LOW", "LIVE_BELOW_W2_LOW", "BROKEN"]);
const arr = x => (Array.isArray(x) ? x : []);
const fin = x => typeof x === "number" && Number.isFinite(x);
const tick = v => Math.round(v / 0.25) * 0.25;
const p2 = v => tick(v).toFixed(2);
const ratioText = r => (fin(r) ? (Number.isInteger(r) ? r.toFixed(1) : String(r)) : null);

export function liveFibsUnavailable(reason, extra = {}) {
  return { status: 503, body: { schema: LIVE_FIBS_SCHEMA, status: "UNAVAILABLE", reason: String(reason || "UNAVAILABLE").slice(0, 200),
    asOf: extra.asOf ?? null, contract: null, maps: [], structure: null, ...SAFETY } };
}

// Direction of the wave the card is in: "UP" / "DOWN" (from the stage, then the card direction).
function waveDirection(card) {
  const st = String(card?.stage ?? "");
  if (/_UP_|_UP$/.test(st)) return "UP";
  if (/_DOWN_|_DOWN$/.test(st)) return "DOWN";
  return card?.direction === "UP" || card?.direction === "DOWN" ? card.direction : null;
}
const isCorrection = w => w === "W2" || w === "W4";
// A falling correction / falling wave meets support below; a rising one meets resistance above.
const expectedFor = dir => (dir === "DOWN" ? "SUPPORT" : dir === "UP" ? "RESISTANCE" : null);
const killExpected = card => (waveDirection(card) === "DOWN" ? (isCorrection(card?.activeWave) ? "SUPPORT" : "RESISTANCE") : isCorrection(card?.activeWave) ? "RESISTANCE" : "SUPPORT");

// One list: same price (to the tick) = one level; the stronger role wins (KILL > LIMIT > CAP > RETRACE/EXTENSION),
// labels are joined with " · ".
const ROLE_RANK = { KILL: 5, LIMIT: 4, CAP: 3, RETRACE: 2, EXTENSION: 2 };
function addLevel(list, lv) {
  if (!fin(lv.price)) return;
  const price = tick(lv.price);
  const same = list.find(x => x.price === price);
  if (!same) { list.push({ ratio: lv.ratio ?? null, price, label: lv.label, role: lv.role, expectedRole: lv.expectedRole ?? null, ...(lv._tags ? { _tags: lv._tags } : {}) }); return; }
  if (!same.label.includes(lv.label)) same.label = `${same.label} · ${lv.label}`;
  if ((ROLE_RANK[lv.role] ?? 0) > (ROLE_RANK[same.role] ?? 0)) { same.role = lv.role; same.expectedRole = lv.expectedRole ?? same.expectedRole; }
  if (same.ratio === null && lv.ratio !== null && lv.ratio !== undefined) same.ratio = lv.ratio;
  if (lv._tags) same._tags = [...(same._tags ?? []), ...lv._tags];
}
const cTag = c => (c && fin(c.price) ? `C confirms ${fin(c.ratio) ? `${ratioText(c.ratio)}×A` : "C"} ${p2(c.price)}` : null);

// The maps of one degree card in force at the snapshot time.
function cardMaps(degree, card) {
  if (!card || card.status !== "OK" || !card.activeWave || String(card.stage ?? "").startsWith("COUNT_INVALID")) return [];
  const D = DEGREE_NAME[degree] ?? degree, wave = card.activeWave, dir = waveDirection(card);
  const leg = card.legs?.activeLeg ?? (card.innerWaves?.activeInnerWave != null ? String(card.innerWaves.activeInnerWave) : null);
  const corr = isCorrection(wave);
  const role = corr ? "RETRACE" : "EXTENSION";
  // A correction's levels are where it may end (support in an up trend); an impulse's levels are where it may end too
  // (resistance for an up wave). Intermediate W1: retracement of the prior correction, resistance on the way up.
  const expected = expectedFor(dir);
  const levels = [];
  const ladderRole = card.levels?.[0]?.levelType === "UP_PRIOR_CORRECTION_RETRACEMENT" ? "RETRACE" : role;
  for (const l of arr(card.levels)) {
    if (!fin(l?.price) || INVALID_STATUS.has(l?.status) || l?.capFlag === "ABOVE_CAP") continue;
    const tag = cTag(l.cConfirms);
    const atCap = l.capFlag === "AT_CAP";
    addLevel(levels, { ratio: fin(l.ratio) ? l.ratio : null, price: l.price,
      label: [ratioText(l.ratio) ?? l.key ?? "level", ...(tag ? [tag] : []), ...(atCap ? [`cap: ${wave} below ${p2(card.cap?.below ?? l.price)}`] : [])].join(" · "),
      role: atCap ? "CAP" : ladderRole, expectedRole: atCap ? "RESISTANCE" : expected,
      ...(tag ? { _tags: [tick(l.cConfirms.price)] } : {}) });
  }
  if (card.cap && fin(card.cap.below)) addLevel(levels, { ratio: null, price: card.cap.below, label: `cap: ${wave} below ${p2(card.cap.below)}`, role: "CAP", expectedRole: "RESISTANCE" });
  if (card.hardLimit && fin(card.hardLimit.price)) addLevel(levels, { ratio: null, price: card.hardLimit.price, label: `hard limit ${p2(card.hardLimit.price)}`, role: "LIMIT", expectedRole: corr ? expectedFor(dir) : killExpected(card) });
  if (card.hardFloor && fin(card.hardFloor.price)) addLevel(levels, { ratio: null, price: card.hardFloor.price, label: `hard limit ${p2(card.hardFloor.price)}`, role: "LIMIT", expectedRole: "SUPPORT" });
  if (card.killRule && fin(card.killRule.price)) addLevel(levels, { ratio: null, price: card.killRule.price, label: `kill: ${card.killRule.rule ?? `10m close through ${p2(card.killRule.price)}`}`, role: "KILL", expectedRole: killExpected(card) });
  const out = [];
  if (levels.length) out.push({ id: `${degree.toUpperCase()}_${wave}_${corr ? "RETRACE" : stageMapName(card)}`, degree: D, wave, leg, expectedRole: expected, levels });
  // W5 inner retrace (inner 2 / inner 4): its own published list (support for an up W5), with its hard limit.
  const ir = card.innerRetrace;
  if (ir && arr(ir.levels).length) {
    const il = [];
    const irExp = expectedFor(dir === "UP" ? "DOWN" : dir === "DOWN" ? "UP" : null);
    for (const l of arr(ir.levels)) if (fin(l?.price) && !INVALID_STATUS.has(l?.status)) addLevel(il, { ratio: fin(l.ratio) ? l.ratio : null, price: l.price, label: ratioText(l.ratio) ?? l.key ?? "level", role: "RETRACE", expectedRole: irExp });
    if (ir.hardLimit && fin(ir.hardLimit.price) && !ir.hardLimit.brokenAt) addLevel(il, { ratio: null, price: ir.hardLimit.price, label: `hard limit ${p2(ir.hardLimit.price)}`, role: "LIMIT", expectedRole: irExp });
    if (il.length) out.push({ id: `${degree.toUpperCase()}_${wave}_INNER${ir.innerWave ?? ""}_RETRACE`, degree: D, wave, leg: ir.innerWave != null ? `inner ${ir.innerWave}` : null, expectedRole: irExp, levels: il });
  }
  return out;
}
function stageMapName(card) {
  const st = String(card?.stage ?? "");
  if (st === "W5_UP_END_ZONE") return "END_ZONE";
  if (card.levels?.[0]?.levelType === "UP_PRIOR_CORRECTION_RETRACEMENT") return "PRIOR_CORRECTION_RETRACE";
  return "EXTENSION";
}

// Most active leg: the lowest degree with an active wave.
function structureOf(fib, maps, lastClose) {
  for (const degree of STRUCTURE_ORDER) {
    const card = fib?.[degree];
    if (!card || card.status !== "OK" || !card.activeWave || String(card.stage ?? "").startsWith("COUNT_INVALID")) continue;
    const corr = isCorrection(card.activeWave);
    let innerComplete = false, completeProposedAt = null;
    if (corr) {
      innerComplete = card.correctionEnd?.status === "PROPOSED_NEEDS_OWNER_CONFIRM";
      completeProposedAt = innerComplete ? (card.correctionEnd?.proposedAtUtc ?? null) : null;
    } else {
      const w5 = arr(card.innerWaves?.waves).find(w => w?.wave === 5);
      innerComplete = w5?.confirmed === true || card.w5End?.status === "PROPOSED_NEEDS_OWNER_CONFIRM";
    }
    const D = DEGREE_NAME[degree] ?? degree;
    const legMap = maps.find(m => m.degree === D && m.wave === card.activeWave && !/_INNER\d*_RETRACE$/.test(m.id));
    const prices = legMap ? legMap.levels.filter(l => ["RETRACE", "EXTENSION", "CAP"].includes(l.role)).flatMap(l => [l.price, ...(l._tags ?? [])]) : [];
    const near = fin(lastClose) ? prices.filter(p => Math.abs(p - lastClose) <= WAVE_END_POINTS + 1e-9).sort((a, b) => Math.abs(a - lastClose) - Math.abs(b - lastClose)) : [];
    return { degree: D, wave: card.activeWave, leg: legMap?.leg ?? card.legs?.activeLeg ?? null, innerComplete, completeProposedAt,
      waveEndLikely: innerComplete && near.length > 0,
      lastClosed10mClose: fin(lastClose) ? lastClose : null, nearestLevel: near.length ? near[0] : null, waveEndPoints: WAVE_END_POINTS };
  }
  return null;
}

// state = extractWaveReadState(...) output (cached by the wave-read handler). Returns {status, body}.
export function buildLiveFibsV1(state, { stale = null, nowMs = Date.now(), maxAgeMs = DEFAULT_LIVE_FIBS_MAX_AGE_MS } = {}) {
  try {
    if (!state || state.status !== "OK") return liveFibsUnavailable(state?.reason || "STATE_UNAVAILABLE", { asOf: state?.asOf ?? null });
    if (stale) return liveFibsUnavailable(`STALE: ${stale}`, { asOf: state.asOf });
    if (fin(nowMs) && fin(maxAgeMs) && nowMs - state.asOfMs > maxAgeMs) return liveFibsUnavailable("SNAPSHOT_STALE", { asOf: state.asOf });
    const guard = state.contract?.contractGuard?.status;
    if (guard && guard !== "OK") return liveFibsUnavailable(`CONTRACT_GUARD_${guard}`, { asOf: state.asOf });
    const fib = state.fibLevels;
    if (!fib || fib.status === "UNAVAILABLE") return liveFibsUnavailable(fib?.reason || "FIB_LEVELS_UNAVAILABLE", { asOf: state.asOf });
    const maps = MAP_ORDER.flatMap(d => cardMaps(d, fib[d]));
    if (!maps.length) return liveFibsUnavailable("NO_PUBLISHED_MAPS", { asOf: state.asOf });
    const ten = arr(state.bars?.tenMinute);
    const lastClose = ten.length && fin(ten[ten.length - 1]?.c) ? ten[ten.length - 1].c : null;
    const structure = structureOf(fib, maps, lastClose);
    const contract = state.contract?.anchorContract?.code ?? state.contract?.barContract?.code ?? null;
    return { status: 200, body: {
      schema: LIVE_FIBS_SCHEMA, status: "OK", asOf: state.asOf, contract,
      maps: maps.map(m => ({ ...m, levels: m.levels.map(({ _tags, ...l }) => l) })),
      structure,
      rules: { oneList: "one list per map; a C target is a tag on the retracement level it confirms (within 3.00 pts), never a separate level",
        inForce: "maps published at asOf only (point-in-time anchors); history, owner-pending proposals, below-W2-low / broken / above-cap levels left out",
        waveEndLikely: `innerComplete AND last closed 10m close within ${WAVE_END_POINTS.toFixed(2)} pts of a RETRACE / EXTENSION / CAP level (or C tag) of the structure's map`,
        source: "wave-read state (latest cached snapshot; closed 10m bars only)" },
      ...SAFETY,
    } };
  } catch (err) {
    return liveFibsUnavailable(`LIVE_FIBS_ERROR: ${err?.message || err}`);
  }
}
