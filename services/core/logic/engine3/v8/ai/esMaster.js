// Engine 3 v8 AI caller — ES Master as facts (owner Dec 21 19:39: "keep an eye on the ES master ... that will tell him if market is
// strong, getting heavy, consolidating or getting weak"). Pure. Numbers only: the AI names the state (LESSONS.md), nothing here
// blocks, votes or changes a trade (owner Dec 18: the 50–61 rule stays on hold).
// rows = GET /api/v1/futures/es-master-history: [{ time (seconds), master }] every 10 minutes.
const H = 3600;
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
export const ES_MASTER_MAX_AGE_MIN = 30;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The ES session a time belongs to: named by the day it ends. The day turns at 15:00 AZ;
 *  the 15:00 reading itself is the last one of the session that just ended. */
const sessionOf = (t) => { const d = new Date((t - 1 - 7 * H + 9 * H) * 1000); return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };

/** The facts at `nowMs`, only from readings up to then; null when there is no fresh reading. */
export function esMasterFacts(rows, nowMs) {
  const now = nowMs / 1000;
  const a = (Array.isArray(rows) ? rows : []).filter((r) => fin(r?.time) && fin(r?.master) && r.time <= now).sort((x, y) => x.time - y.time);
  const last = a.at(-1);
  if (!last || now - last.time > ES_MASTER_MAX_AGE_MIN * 60) return null;
  const by = new Map();
  for (const r of a) { const k = sessionOf(r.time); by.set(k, [...(by.get(k) ?? []), r.master]); }
  const sessions = [...by].slice(-4).map(([session, m]) => ({ session, high: Math.max(...m), low: Math.min(...m), last: m.at(-1) }));
  // a look back counts only when there is a reading at that time (within 20 min): across the halt or the weekend it is n/a
  const back = (h) => { const t = last.time - h * H, r = a.filter((x) => x.time <= t).at(-1); return r && t - r.time <= 20 * 60 ? r.master : null; };
  const six = a.filter((r) => r.time > last.time - 6 * H);
  return { now: last.master, atMs: last.time * 1000, hourAgo: back(1), sixHoursAgo: back(6), sessions, shareIn50to61Last6h: Math.round(100 * six.filter((r) => r.master >= 50 && r.master < 62).length / six.length) };
}

export function esMasterLines(f) {
  if (!f) return ["ES Master: not read right now."];
  const p = (x) => (fin(x) ? r1(x) : "n/a");
  return [`ES Master ${p(f.now)}; 1 hour ago ${p(f.hourAgo)}, 6 hours ago ${p(f.sixHoursAgo)} (n/a = the market was closed then). Last 6 hours: ${f.shareIn50to61Last6h}% of the readings between 50 and 61.`,
    `By session (oldest first): ${f.sessions.map((s, i) => `${s.session} high ${p(s.high)}, low ${p(s.low)}, ${i === f.sessions.length - 1 ? "now" : "ended"} ${p(s.last)}`).join("; ")}.`];
}
