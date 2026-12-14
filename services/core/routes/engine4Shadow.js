// Engine 4 shadow (who is taking over) — read-only endpoint bodies, served by routes/live.js. SHADOW ONLY.
//   GET /live/engine4-shadow                      last logged read + today's GO / FLIP / VISIT_END events
//   GET /live/engine4-shadow/history?date=YYYY-MM-DD  every logged line of one Arizona day
// Reads the shadow's own files only; never writes; never throws.

import { engine4ShadowEnabled } from "../logic/engine4/shadow/config.js";
import { shadowDir, readState, readDay, azDate } from "../logic/engine4/shadow/store.js";

const eventsOf = (lines) => lines.flatMap((l) => (Array.isArray(l.events) ? l.events : []));

export function currentBody({ env = process.env, nowMs = Date.now() } = {}) {
  const dir = shadowDir(env);
  const state = readState(dir);
  const today = readDay(dir, azDate(nowMs));
  return {
    ok: true, shadowOnly: true, evidenceOnly: true, noVote: true,
    switchOn: engine4ShadowEnabled(env),
    updatedAt: state?.updatedAt ?? null,
    last: state?.lastRecord ?? null,
    today: { date: azDate(nowMs), lines: today.lines.length, events: eventsOf(today.lines) },
  };
}

export function historyBody({ env = process.env, date } = {}) {
  const day = readDay(shadowDir(env), date);
  if (!day.ok) return { code: day.reason === "BAD_DATE" ? 400 : 200, body: { ok: false, reason: day.reason, date: date ?? null } };
  return { code: 200, body: { ok: true, shadowOnly: true, date: day.date, badLines: day.badLines, events: eventsOf(day.lines), lines: day.lines } };
}
