// Trader View card for the NEW Engine 3 (rulebook ENGINE3.md §0c), shown when it drives Engine 6 (ENGINE3_NEXT_LIVE_ENABLED).
// Display only: reads confluence.context.reaction.engine3Next (the full record) and never changes any decision.
// Owner Dec 11 07:20: the Engine 3 card must show the engine that trades, in plain words: who is winning the midline,
// GO and why, entry OK or what it waits for, and the negotiation / Engine 22 alerts. The old v5 read stays under
// "Show old Engine 3".

const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const pts = (x) => (x === null ? "—" : Number(x).toFixed(2));
const azT = (ms) => (Number.isFinite(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : null);
const SIG = { SIDE_WINNING: "holding the midline", EMA10_RIDE: "riding the 10m EMA10" };
const SIDE_WORDS = { LONG: "Buyers (LONG)", SHORT: "Sellers (SHORT)", NEUTRAL: "Nobody (NEUTRAL)" };
const END_WORDS = { CHOP: "chop at the midline", OTHER_SIDE_WINNING: "the other side took the midline", NEXT_ZONE_REACHED: "the next zone was reached",
  EMA10_CROSS: "a 10m close crossed the EMA10" };
const REASON_WORDS = { NO_ENGINE26_ZONE: "price is not at a zone", NOT_AT_ZONE: "price is not at a zone" };

/** True when Engine 6's permission came from the new Engine 3 (same test as buildEngine3NextView). */
export function isEngine3NextLive(node) {
  return node?.permission?.paper?.engine3Source === "next" || node?.confluence?.context?.reaction?.engine3V7LiveGate?.engine3Source === "next";
}

export function buildReactionNext({ node, section, nowMs, oldEngine3 = null }) {
  const r = node?.confluence?.context?.reaction?.engine3Next ?? null;
  const path = "strategies.intraday_scalp@10m.confluence.context.reaction.engine3Next";
  const old = oldEngine3 ? { label: oldEngine3.label, plainEnglish: oldEngine3.plainEnglish, facts: oldEngine3.facts, status: oldEngine3.status,
    state: oldEngine3.state, note: "Old Engine 3 (v5): not used for trades. Shown for comparison only." } : null;
  const extra = { engine3Version: "next", oldEngine3: old, explain: oldEngine3?.explain ?? null };
  if (!r || typeof r !== "object") {
    return section({ key: "reaction", sourceEngine: "Engine 3 (new)", sourcePath: path, nowMs, status: "BLOCKED", state: "MISSING",
      label: "No Engine 3 read", plainEnglish: "The new Engine 3 is live but published no read this cycle: no trade can be approved.",
      facts: [{ label: "Engine 3", value: "new (live): read missing" }], details: {}, extra });
  }

  const zone = r.zone ?? r.location?.zone ?? null;
  const mid = num(zone?.midline) ?? (zone ? (num(zone.low) + num(zone.high)) / 2 : null);
  const price = num(r.price);
  const winning = String(r.winning ?? "NEUTRAL").toUpperCase();
  const go = r.go ?? null;
  const entryOk = r.entryOk === "yes";
  const inZone = r.priceInZoneOrBand === true;
  const warnings = Array.isArray(r.health?.warnings) ? r.health.warnings : [];
  const unhealthy = r.ok !== true || r.health?.ok === false;
  const neg = r.alerts?.negotiation?.active ? r.alerts.negotiation.text : null;
  const warn = r.alerts?.warning?.active ? r.alerts.warning.text : null;
  const e22 = r.alerts?.engine22?.active ? r.alerts.engine22 : null;
  const e22Text = e22 ? `${e22.ratio ?? "fib"} at ${pts(num(e22.price))}, ${pts(num(e22.distancePts))} pts from the midline` : null;
  const vsMid = price !== null && mid !== null ? `${pts(Math.abs(price - mid))} pts ${price >= mid ? "above" : "below"} the midline ${pts(mid)}` : null;
  const entryWait = !go ? null : entryOk ? "OK" : !inZone ? "no: price is outside the zone and its buffer"
    : r.entry?.ok ? "no: not in this visit or data not healthy"
    : `waiting: ${r.entry?.candlesInDirection ?? 0} of ${r.entry?.needed ?? 2} candles in a row`;
  const why = REASON_WORDS[r.reason] ?? null;

  let status, label, plain, waitingFor = null;
  if (unhealthy) {
    status = "BLOCKED"; label = "Data problem: no trade";
    plain = `Engine 3's data check failed${warnings.length ? ` (${warnings.join(", ").toLowerCase().replace(/_/g, " ")})` : ""}. No trade on this read.`;
  } else if (go && entryOk) {
    status = "READY"; label = `GO ${go.side} · entry OK`;
    plain = `GO ${go.side}: ${SIG[go.signal] ?? go.signal} since ${azT(go.startMs) ?? "?"} AZ. Entry OK; Engine 4 and Engine 6 still have to approve.`;
  } else if (go) {
    status = "WAITING"; label = `GO ${go.side} · entry ${entryOk ? "OK" : "not yet"}`;
    plain = `GO ${go.side}: ${SIG[go.signal] ?? go.signal} since ${azT(go.startMs) ?? "?"} AZ. Entry ${entryWait}.`;
    waitingFor = inZone ? "The entry candles (two in a row in the trade direction)." : "Price back inside the zone or its buffer.";
  } else if (!zone || why) {
    status = "WAITING"; label = "Waiting: not at a zone";
    plain = `No zone to read: ${why ?? "price is not at a zone"}.`;
    waitingFor = "Price to reach a zone (or its buffer).";
  } else if (neg) {
    status = "WAITING"; label = "Neutral: negotiation at the midline";
    plain = `${neg}${vsMid ? ` Price is ${vsMid}.` : ""}`;
    waitingFor = "The last 10m close and the 5m close after it on the same side of the midline.";
  } else {
    status = "WAITING"; label = winning === "LONG" || winning === "SHORT" ? `${winning} winning · no GO yet` : "Neutral: no GO";
    const who = winning === "LONG" ? "Buyers hold the midline" : winning === "SHORT" ? "Sellers hold the midline" : "Neither side holds the midline yet";
    plain = `${who}${vsMid ? `; price is ${vsMid}` : ""}. No GO yet.`;
    waitingFor = !inZone ? "Price inside the zone or its buffer." : "A GO: the 10m close and the 5m close after it holding one side of the midline, or an EMA10 ride reaching the midline.";
  }
  if (!/[.!]$/.test(plain)) plain += ".";

  const facts = [
    { label: "Who is winning", value: SIDE_WORDS[winning] ?? winning },
    { label: "GO", value: go ? `${go.side} · ${SIG[go.signal] ?? go.signal} · since ${azT(go.startMs) ?? "?"} AZ` : "None" },
    { label: "Entry", value: go ? (entryOk ? "OK" : entryWait) : "—" },
    vsMid && { label: "Price vs midline", value: vsMid },
    neg && { label: "Alert", value: "Negotiation at the midline: a big move is likely soon" },
    e22Text && { label: "Engine 22", value: e22Text },
    warn && { label: "Warning", value: warn },
  ].filter(Boolean);

  const lastGo = r.lastGo ? `${r.lastGo.side} ${SIG[r.lastGo.signal] ?? r.lastGo.signal}, ended ${azT(r.lastGo.endMs) ?? "?"} AZ: ${END_WORDS[r.lastGo.endReason] ?? r.lastGo.endReason}` : null;
  // Chip words (owner Dec 11 12:19: "make it say that so I know what is going on"): a GO shows its side on the chip.
  const chipText = unhealthy ? null : go ? `GO ${go.side} · ${entryOk ? "entry OK" : "entry waits"}` : null;
  return section({
    key: "reaction", sourceEngine: "Engine 3 (new)", sourcePath: path, nowMs, status, state: go ? `GO_${go.side}` : winning,
    label, plainEnglish: plain, waitingFor, facts, sourceTimestamp: r.evaluatedAt ?? null,
    details: {
      zone: zone ? `${pts(num(zone.low))}–${pts(num(zone.high))}, midline ${pts(mid)}, buffer ${pts(num(zone.buffer))} (${r.approachSide ?? "?"} side)` : null,
      price: price === null ? null : pts(price), inZoneOrBuffer: inZone,
      visitStart: azT(num(r.visitStartMs)) ? `${azT(num(r.visitStartMs))} AZ` : null,
      lastGo, ride: r.ride?.active ? `${r.ride.side} ride, EMA10 at start ${pts(num(r.ride.emaAtStart))}` : null,
      negotiation: neg, engine22Alert: e22?.text ?? null, warning: warn,
      health: unhealthy ? `not healthy${warnings.length ? `: ${warnings.join(", ")}` : ""}` : "ok",
    },
    extra: { ...extra, chipText },
  });
}
