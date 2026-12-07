// Engine 28 Backtester — opposite-side evidence veto (#446, Dec 6 2026). RESEARCH ONLY.
// Snapshot -> compact check record. Pure: no network, no files. Nothing in the app imports this.
//
// Keeps only what the backtest needs from ONE Replay snapshot (as published at that time; no lookahead):
//   price, Engine 3 v7 shadow call (else v5 handoff), zone, Engine 18 edge votes,
//   Engine 4 v8 absorption / read, Engine 22 Submicro card (side table only).

const num = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

function e18Levels(v7, ctx) {
  // Primary: the Engine 18 read Engine 3 v7 used. Fallback: Engine 18 zone read published in the context.
  const liq = v7?.engine18?.liquidity;
  const out = { read: false, src: null, zone: null, top: null, bottom: null };
  if (liq?.read && liq.data?.levels) {
    out.read = true;
    out.src = "v7.engine18";
    out.zone = liq.data.zoneId || null;
    for (const l of liq.data.levels) {
      const k = l.level === "TOP" ? "top" : l.level === "BOTTOM" ? "bottom" : null;
      if (k) out[k] = { price: num(l.price), state: l.state || l.vote || null, defender: l.defender || null };
    }
    return out;
  }
  const zr = ctx?.liquidity?.engine18ZoneRead;
  if (zr?.edges && zr.health?.ok !== false) {
    out.read = true;
    out.src = "engine18ZoneRead";
    out.zone = zr.zone?.id || null;
    for (const k of ["top", "bottom"]) {
      const e = zr.edges[k];
      if (e) out[k] = { price: num(e.price), state: e.state || null, defender: e.defender || null };
    }
  }
  return out.read ? out : { read: false };
}

function e4Read(ctx) {
  const v = ctx?.volume?.engine4V8;
  if (!v || v.ok === false) return { read: false };
  const ab = v.named?.absorption || null;
  // relVol of the absorption bar: from lastReads (same bar), else parse "4.23x normal".
  let rv = null;
  if (ab) {
    const lr = (v.lastReads || []).find((r) => r.closeTimeMs === ab.atBarCloseMs);
    rv = num(lr?.relVolTod ?? lr?.relVol);
    if (rv == null) {
      const m = /([0-9]+(?:\.[0-9]+)?)x normal/.exec(ab.text || "");
      rv = m ? Number(m[1]) : null;
    }
  }
  return {
    read: true,
    absorption: ab ? { side: ab.side || null, atMs: num(ab.atBarCloseMs), relVol: rv } : null,
    readName: v.read || null,
    state: v.state || null,
  };
}

function e22Card(v7) {
  const c = v7?.engine22?.submicroCard;
  if (!c || !c.read) return null;
  return {
    wave: c.wave || null,
    dir: c.direction || null,
    corrective: !!c.corrective,
    complete: !!c.complete,
    status: c.status || null,
    stage: c.stage || null,
    levels: (c.levels || []).map((l) => ({ ratio: num(l.ratio), price: num(l.price), touched: !!l.touched })),
    kill: c.invalidation ? { price: num(c.invalidation.price), when: c.invalidation.when || null, brokenAt: c.invalidation.brokenAt || null } : null,
    next: c.expectedNext?.direction || null,
    expState: c.expectation?.state || null,
    cEnd: num(c.legs?.c?.end),
    aLen: num(c.legs?.a?.length),
    bPrice: num(c.legs?.b?.price),
    publishedAt: c.publishedAt || null,
    publishTimeKnown: !!c.publishTimeKnown,
  };
}

export function extractWaveVetoCheck(snap) {
  const st = snap?.strategies?.["intraday_scalp@10m"] || {};
  const ctx = st?.confluence?.context || {};
  const r = ctx.reaction || {};
  const h = r.engine3Strategy1Handoff || {};
  const hz = h.zone || {};
  const v7 = r.engine3V7 || null;
  const z7 = r.engine3V7LiveGate?.zone || null;
  return {
    utc: snap?.snapshotTime || snap?.generatedAtUtc || null,
    price: num(snap?.currentPrice ?? snap?.price),
    v5: { dir: h.direction || null, active: !!h.active, zone: hz.lo != null ? { lo: num(hz.lo), hi: num(hz.hi) } : null },
    v7: v7
      ? {
          dir: v7.direction || null,
          held: Number(v7.heldCycles || 0),
          grade: v7.grade || null,
          zone: z7 ? { lo: num(z7.low), hi: num(z7.high) } : null,
        }
      : null,
    e18: e18Levels(v7, ctx),
    e4: e4Read(ctx),
    e22: e22Card(v7),
  };
}
