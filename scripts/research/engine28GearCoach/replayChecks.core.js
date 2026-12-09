// Gear Coach — compact Replay check records and Engine 3 held calls. RESEARCH ONLY (pure, no I/O).
// extractCheck() is copied from the Engine 28 Backtester buffer-stop test (PR #697,
// scripts/research/engine28BufferStop/bufferStop.core.js) so both caches share one record shape.

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const DIRS = new Set(["LONG", "SHORT"]);

/** Replay snapshot (strategyId=intraday_scalp@10m) -> compact check record, as published at that time. */
export function extractCheck(snap) {
  const st = snap?.strategies?.["intraday_scalp@10m"] || {};
  const ctx = st?.confluence?.context || {};
  const r = ctx.reaction || {};
  const h = r.engine3Strategy1Handoff || {};
  const hz = h.zone || {};
  const v7 = r.engine3V7 || null;
  const gate = r.engine3V7LiveGate || null;
  const e4a = ctx.volume?.engine4AuthorizedReactionParticipation || null;
  const z7 = gate?.zone || null;
  return {
    utc: snap?.snapshotTime || snap?.generatedAtUtc || null,
    price: num(snap?.currentPrice ?? snap?.price),
    v5: {
      dir: h.direction || null,
      qualified: !!h.engine3Strategy1QualifiedForEngine6,
      zone: num(hz.lo ?? hz.low) != null ? { lo: num(hz.lo ?? hz.low), hi: num(hz.hi ?? hz.high) } : null,
    },
    e4v5: e4a
      ? { confirmed: e4a.participationConfirmed === true, dir: e4a.intendedDirection || e4a.direction || null, hardBlocked: e4a.hardBlocked === true }
      : null,
    v7: v7 ? { dir: v7.direction || null, held: num(v7.heldCycles) || 0, entryOk: v7.entryOk || null } : null,
    gate: gate
      ? {
          approved: !!gate.approved,
          zone: z7 ? { lo: num(z7.low), hi: num(z7.high) } : null,
          e4confirmed: gate.engine4?.confirmed === true,
          e4dir: gate.engine4?.direction || null,
        }
      : null,
  };
}

/** A cached record that does not carry a real Engine 3 read (must be fetched again). */
export function needsRefetch(rec) {
  return !rec || rec.missing === true || rec.farFromZones === true;
}

/**
 * Engine 3 calls held 2+ checks (no Engine 4 condition), one per call episode, first qualifying check.
 *   v7: direction LONG/SHORT and heldCycles >= 2.
 *   v5: handoff LONG/SHORT and qualified on this check and the previous check.
 * An episode ends when that engine's direction changes or goes non-directional.
 * The same direction from v5 and v7 within `dedupeMin` minutes counts once (earliest kept).
 * `checks` ascending by time; each has `sec` (epoch seconds). Returns [{ sec, price, direction, engine }].
 */
export function findHeldCalls(checks, { dedupeMin = 30 } = {}) {
  const raw = [];
  let prev = null;
  let epV7 = null;
  let epV5 = null;
  for (const c of checks) {
    if (!c || c.missing) { prev = null; epV7 = null; epV5 = null; continue; }
    const v7dir = DIRS.has(c.v7?.dir) ? c.v7.dir : null;
    if (epV7 && v7dir !== epV7) epV7 = null;
    if (v7dir && !epV7 && (c.v7.held || 0) >= 2) { raw.push({ sec: c.sec, price: c.price, direction: v7dir, engine: "v7" }); epV7 = v7dir; }
    const v5q = DIRS.has(c.v5?.dir) && c.v5.qualified ? c.v5.dir : null;
    if (epV5 && v5q !== epV5) epV5 = null;
    const prevV5 = prev && DIRS.has(prev.v5?.dir) && prev.v5.qualified ? prev.v5.dir : null;
    if (v5q && !epV5 && prevV5 === v5q) { raw.push({ sec: c.sec, price: c.price, direction: v5q, engine: "v5" }); epV5 = v5q; }
    prev = c;
  }
  raw.sort((a, b) => a.sec - b.sec);
  const out = [];
  for (const c of raw) {
    const dup = out.find((o) => o.direction === c.direction && o.engine !== c.engine && Math.abs(c.sec - o.sec) <= dedupeMin * 60);
    if (dup) { dup.engine = dup.engine.includes(c.engine) ? dup.engine : `${dup.engine}+${c.engine}`; continue; }
    if (c.price == null) continue;
    out.push({ ...c });
  }
  return out;
}
