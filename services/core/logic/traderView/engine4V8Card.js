// Trader View card for Engine 4 v8, new layout (owner Dec 19 2026: "build a preview"). Display only: reads
// confluence.context.volume.engine4V8 and Engine 3 v8's GO, and never changes any decision.
// Same style as the Engine 3 v8 card: one plain call, a few facts, a ✓ / ✗ checklist, one "waiting for" line.
//   - market closed / feed late → grey MARKET CLOSED (not "not usable this cycle")
//   - the bar to beat: 1.0× normal in regular hours, 1.3× after hours (owner Dec 18, #971)
//   - the last 2 completed 5m bars, each vs normal, ✓ / ✗
//   - matches Engine 3's GO (Engine 6 needs Engine 4's "yes" on the same side: owner Dec 19, issue #446)
//   - no Submicro box (that is Engine 22's card) and no "Show old Engine 4"
// Preview: ?engine4=new, or TRADER_VIEW_ENGINE4=new on the server.

import { segmentAt } from "../engine4/v8/marketClock.js";
import { minRelVolFor } from "../engine4/v8/volumeRead.js";
import { ENGINE4_V8_CONFIG } from "../engine4/v8/engine4V8Config.js";

const FIVE = 5 * 60000;
const STALE_MS = 15 * 60000;
const num = (x) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const azT = (ms) => (Number.isFinite(ms) ? new Date(ms - 7 * 3600e3).toISOString().slice(11, 16) : "?");
const x2 = (v) => (num(v) === null ? "n/a" : `${Number(v).toFixed(2)}×`);
const floorTxt = (v) => `${Number(v).toFixed(1)}×`;
const who = (side) => (side === "BUYERS" ? "Buyers" : side === "SELLERS" ? "Sellers" : "No side");
const lower = (s) => String(s ?? "").toLowerCase();
const AFTER = new Set(["SUNDAY_OPEN", "OVERNIGHT", "PREMARKET", "POST_CLOSE"]);

/** True when the Trader View should show the new Engine 4 card (?engine4=new, or TRADER_VIEW_ENGINE4=new). */
export function showEngine4NewCard({ env = process.env, query = {} } = {}) {
  return String(query?.engine4 ?? env?.TRADER_VIEW_ENGINE4 ?? "").trim().toLowerCase() === "new";
}

/** Engine 3 v8's GO side as Engine 4 words, or null. (Old Engine 3 v7 is not read here.) */
function engine3Go(node) {
  const go = node?.confluence?.context?.reaction?.engine3V8?.go;
  const side = go?.active ? go.side ?? null : null;
  return { name: "Engine 3", side, want: side === "LONG" ? "BUYERS" : side === "SHORT" ? "SELLERS" : null };
}

export function buildParticipationV8New({ node, section, nowMs, config = ENGINE4_V8_CONFIG }) {
  const v8 = node?.confluence?.context?.volume?.engine4V8 ?? null;
  const path = "strategies.intraday_scalp@10m.confluence.context.volume.engine4V8";
  const seg = segmentAt(nowMs);
  const after = AFTER.has(seg);
  const floorNow = after ? config.afterHoursMinRelVol ?? config.minRelVol : config.minRelVol;
  const extra = { engine4Version: "v8", engine4Card: "new", oldEngine4: null, cageTitle: "Engine 4 checks" };
  if (!v8 || typeof v8 !== "object") {
    return section({ key: "participation", sourceEngine: "Engine 4 v8", sourcePath: path, nowMs, status: "BLOCKED", state: "V8_MISSING",
      label: "No Engine 4 read", plainEnglish: "Engine 4 published no read this cycle: volume can't confirm, so no trade.",
      facts: [{ label: "Engine 4", value: "read missing" }], details: {}, extra });
  }

  const state = String(v8.state ?? "UNKNOWN").toUpperCase();
  const side = v8.side ?? null;
  const devSide = v8.developingSide ?? null;
  const recent = Array.isArray(v8.recentBars) ? v8.recentBars : [];
  const last2 = recent.slice(-2);
  const newestClose = num(last2.at(-1)?.closeTimeMs);
  const closed = seg === "CLOSED" || seg === "HALT"
    || (typeof v8.reason === "string" && v8.reason.includes("[not usable"))
    || (state !== "OFF" && newestClose !== null && nowMs - newestClose > STALE_MS);
  const unhealthy = v8.ok !== true || v8.health?.ok === false;
  const e3 = engine3Go(node);

  // Each bar vs the floor for ITS time (a bar from before a session change keeps its own floor).
  const barRow = (b, label) => {
    const f = minRelVolFor(b.startMs, config);
    const ok = b.qualifies === true;
    const sideTxt = b.side ? lower(b.side) : b.how === "CONFLICT" ? "buyers and sellers tied" : b.how === "SMALL_RANGE" || b.how === "TOO_SMALL" ? "bar too small" : "no side";
    const why = ok ? `above ${floorTxt(f)}` : !b.side ? "no side" : `needs ${floorTxt(f)}`;
    return { lock: `${label} (${azT(b.startMs)}): ${sideTxt}, ${x2(b.relVol)} normal`, mark: ok ? "✓" : "✗", blocks: why };
  };
  // Confirmed: show the two bars that confirmed it. Otherwise: the last two completed bars.
  const pair = side && v8.bar1 && v8.bar2 ? [{ ...v8.bar1, qualifies: true }, { ...v8.bar2, qualifies: true }] : last2;
  const pairLabel = side && v8.bar1 && v8.bar2 ? ["Confirming bar 1", "Confirming bar 2"] : ["Bar 1", "Bar 2"];
  const bars = pair.map((b, i) => barRow(b, pair.length === 2 ? pairLabel[i] : "Bar 1"));
  const sameSide = pair.length === 2 && pair[0].qualifies && pair[1].qualifies && pair[0].side === pair[1].side && pair[1].startMs === pair[0].startMs + FIVE;
  if (bars.length === 2) bars.push({ lock: "Both bars on the same side, back to back", mark: sameSide ? "✓" : "✗", blocks: sameSide ? who(pair[0].side).toLowerCase() : "not yet" });
  if (side && last2.length) bars.push(barRow(last2.at(-1), "Latest bar"));

  const matchRow = !e3.want
    ? { lock: "Same side as Engine 3's GO", mark: "½", blocks: "no GO yet" }
    : side === e3.want ? { lock: `Same side as Engine 3's GO ${e3.side}`, mark: "✓", blocks: "matches" }
    : { lock: `Same side as Engine 3's GO ${e3.side}`, mark: "✗", blocks: side ? `Engine 4 says ${lower(side)}: blocks` : "no volume yet: blocks" };
  const tested = v8.beingTestedBy ?? null;
  const takeoverRow = side
    ? { lock: "Other side hasn't taken over", mark: tested ? "½" : "✓", blocks: tested ? `${lower(tested)} testing (1 bar)` : "ok" }
    : null;
  const lastDay = newestClose !== null ? new Date(newestClose - 7 * 3600e3).toUTCString().slice(0, 3) : null;
  const cage = closed ? bars.slice(0, 2) : [...bars, matchRow, takeoverRow].filter(Boolean);
  if (closed && cage.length) extra.cageTitle = `Last 2 bars (${lastDay ?? "last session"} ${azT(newestClose - FIVE)}, market closed)`;
  const lastState = String(v8.state ?? "");
  const lastRead = /^(BUYERS|SELLERS)_CONFIRMED$/.test(lastState) ? `${who(lastState.split("_")[0])} confirmed`
    : /^(BUYERS|SELLERS)_DEVELOPING$/.test(lastState) ? `${who(lastState.split("_")[0])} 1 of 2` : lastState === "OFF" ? "not at a zone" : lower(lastState).replace(/_/g, " ") || "none";

  let status, label, plain, chipText = null, waitingFor = null;
  if (unhealthy) { status = "BLOCKED"; label = "Engine 4 health problem"; plain = "Engine 4's health check failed: volume can't confirm, so no trade."; }
  else if (closed) { status = "INFO"; chipText = "MARKET CLOSED"; label = "No live bars (market closed or feed late)"; plain = "WAIT: no new 5m bars to read."; }
  else if (state === "OFF") { status = "WAITING"; label = "Not at a zone"; plain = "Engine 4 reads volume only when price is at a zone."; waitingFor = "Price to reach a zone."; }
  else if (side) {
    status = "READY"; label = `${who(side)} confirmed`;
    plain = `${who(side)}' volume is above the bar on 2 completed 5m bars in a row.${e3.want ? (side === e3.want ? ` Matches Engine 3's GO ${e3.side}.` : ` Engine 3's GO is ${e3.side}: Engine 6 blocks it.`) : ""}`;
  } else if (state.endsWith("_DEVELOPING") && devSide) {
    status = "WAITING"; label = `${who(devSide)}: 1 of 2 bars`;
    plain = `One ${lower(devSide)} bar above the bar. Needs one more right after it.`;
    waitingFor = `1 more ${lower(devSide)} 5m bar at ${floorTxt(floorNow)} normal or more.`;
  } else if (state === "TWO_SIDED") {
    status = "WAITING"; label = "Two-sided volume"; plain = "Heavy volume on both sides: no side yet.";
    waitingFor = `One side to win 2 bars in a row, each at ${floorTxt(floorNow)} normal or more.`;
  } else {
    status = "WAITING"; label = state === "FADED" ? "Volume faded" : "No volume side yet";
    plain = state === "FADED" ? "Volume went quiet after confirming: no side now." : "At the zone: no side has heavy volume right now.";
    waitingFor = `2 bars in a row on one side, each at ${floorTxt(floorNow)} normal or more.`;
  }
  if (e3.want && !closed && side !== e3.want) status = status === "READY" ? "BLOCKED" : status;

  const facts = [
    { label: "Volume side", value: side ? `${who(side)} · confirmed` : devSide ? `${who(devSide)} · 1 of 2` : state === "TWO_SIDED" ? "Two-sided" : "None" },
    closed
      ? { label: "Last read", value: newestClose !== null ? `${lastRead} (${lastDay} ${azT(newestClose)})` : lastRead }
      : { label: "Bar to beat", value: `${floorTxt(floorNow)} normal (${after ? "after hours" : "regular hours"})` },
    { label: "Engine 3", value: e3.side ? `GO ${e3.side} → ${side === e3.want ? "Engine 4 agrees" : "Engine 4 not with it: no trade"}` : "no GO" },
  ];

  // Owner Dec 21: the checklist goes in the facts boxes too (like Engine 6's card), so it shows on every dashboard copy.
  const checkFacts = cage.map((r) => {
    const m = r.lock.match(/^(.*?\)):\s*(.*)$/); // "Bar 1 (12:25): buyers, 0.42× normal" -> label "Bar 1 (12:25)"
    return m ? { label: `${r.mark} ${m[1]}`, value: `${m[2]} · ${r.blocks}` } : { label: `${r.mark} ${r.lock}`, value: r.blocks };
  });
  const by = v8.lastConfirmedBySide ?? {};
  const memTxt = ["BUYERS", "SELLERS"].map((k) => (by[k]?.confirmedAtBarCloseMs ? `${who(k).toLowerCase()} ${azT(by[k].confirmedAtBarCloseMs)}` : null)).filter(Boolean).join(" · ");
  if (!closed && state !== "OFF") checkFacts.push({ label: "Memory (this visit)", value: memTxt ? `last confirmed: ${memTxt}` : "none yet" });
  return section({
    key: "participation", sourceEngine: "Engine 4 v8", sourcePath: path, nowMs,
    status, state: v8.read ?? state, label, plainEnglish: plain, waitingFor, facts: [...facts, ...checkFacts],
    sourceTimestamp: v8.evaluatedAt ?? null,
    details: {
      "last read": typeof v8.reason === "string" ? v8.reason.replace(/\s*\[not usable[^\]]*\]/, "").replace(/\[[A-Z_]+\]/g, "").replace(/\s+/g, " ").trim() : null,
      "market now": lower(seg).replace(/_/g, " "),
      bars: recent.map((b) => `${azT(b.startMs)} ${b.side ? lower(b.side) : "no side"} ${x2(b.relVol)}${b.qualifies ? " counts" : ""}`).join(" · ") || "—",
      visit: v8.visitId ?? null,
    },
    extra: { ...extra, chipText, cage },
  });
}
