#!/usr/bin/env node
// NEW Engine 3 — daily review (owner Dec 10 15:09: "each day we can read ... what trades it takes, and make it better").
// Research only, read-only. Prints every GO of the day with its end, entry, the nearest saved chart picture and the Chart
// Reader's read, plus the Engine 22 alerts — the list the owner and the Engine 3 Lead go through after the close.
//   node scripts/research/engine3Next/dailyReview.mjs [--date YYYY-MM-DD]
const BACKEND = process.env.BACKEND || "https://frye-market-backend-1.onrender.com";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const date = arg("--date") || new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
const az = (ms) => new Date(ms - 7 * 3600e3).toISOString().slice(11, 16);
const get = async (p) => (await fetch(`${BACKEND}/api/v1${p}`)).json();
const day = await get(`/engine3/next/day?date=${date}`);
const saved = await get(`/engine3/picture/saved?date=${date}`).catch(() => ({ moments: [] }));
const moments = saved.moments || [];
const nearestPic = (ms) => { const hhmm = az(Math.floor(ms / 600000) * 600000).replace(":", ""); return moments.includes(hhmm) ? hhmm : moments.filter((m) => m <= hhmm).at(-1) ?? null; };
const s = day.summary || { events: [] };
console.log(`# New Engine 3 — daily review ${date}\n`);
console.log(`GOs: ${s.gos} (LONG ${s.long}, SHORT ${s.short}) · by signal ${JSON.stringify(s.bySignal)} · entry OK ${s.entryOk} · Engine 22 alerts ${s.engine22Alerts} · ends ${JSON.stringify(s.ends)}\n`);
for (const e of s.events) {
  if (e.type === "GO_START") {
    const pic = nearestPic(e.startMs);
    let read = null;
    if (pic) read = await get(`/engine3/picture/saved/${date}/${pic}_read.json`).catch(() => null);
    console.log(`- ${az(e.startMs)} GO ${e.side} (${e.signal}) at ${e.price}, stop ${e.stop}, zone ${e.zone?.low}-${e.zone?.high}`);
    if (pic) console.log(`  picture: ${BACKEND}/api/v1/engine3/picture/saved/${date}/${pic}_dashboard10m.png`);
    if (read?.read) console.log(`  Chart Reader: ${read.read.control ?? ""} ${read.conflict ? `· CONFLICT ${JSON.stringify(read.conflict)}` : ""}`);
  } else if (e.type === "GO_END") console.log(`  ${az(e.loggedAtMs)} GO ended: ${e.endReason}`);
  else if (e.type === "ENTRY_OK") console.log(`  ${az(e.loggedAtMs)} entry OK at ${e.price}`);
  else if (e.type === "ENGINE22_ALERT") console.log(`- ${az(e.loggedAtMs)} Engine 22 alert: ${e.text}`);
}
console.log("\nOwner marks each GO right / wrong. A change needs the same mistake on 3 separate days (rulebook §0c, no band-aids).");
