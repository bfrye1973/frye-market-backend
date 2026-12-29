// Engine 22 Wave Reader V2: the phone texts Brian keeps (his picks of 12/25): 1 the count broke, 2 the count data is missing, 6 a line broke on a
// 10-minute close, 9 the AI bot has an emergency, 12 the daily spending limit. Nothing else is ever sent from here.
// OFF unless ENGINE22_WAVE_READER_V2_TEXTS is "on": the old texts still run, and he must not get everything twice.
// - A broken count IS a line that broke on a 10-minute close, so 1 and 6 are one text here, never two.
// - Written by code from the cards. The bot's own words never go to the phone.
// - Counts that break on the same candle go together in one text.
// - One text per thing (the key), remembered on disk before the next look, tried 3 times, never sent when it is more than 30 minutes late.
// - The very first look only remembers what is there. After a gap (a restart, an outage) it tells what came since the last look, and nothing older.
import fs from "node:fs";
import path from "node:path";
import {azText} from "../cards/countFile.js";
import {DEGREE_NAMES, INTRADAY} from "../cards/waveNames.js";
import {writeFile} from "./trialStore.js";

export const TEXTS_SWITCH = "ENGINE22_WAVE_READER_V2_TEXTS";
export const textsOn = (env = process.env) => String(env?.[TEXTS_SWITCH] ?? "").trim().toLowerCase() === "on";
const LATE_MS = 30 * 60000, TRIES = 3, KEEP_MS = 14 * 86400000, MISSING_MS = 5 * 60000, MISSING_LOOKS = 2;
export const textsFile = dir => path.join(dir, "texts.json");

function read(dir, io) {
  try { const s = JSON.parse(io.readFileSync(textsFile(dir), "utf8")); return s && typeof s.done === "object" && Array.isArray(s.waiting) ? s : null; } catch (err) { return err?.code === "ENOENT" ? {done: {}, waiting: [], seenMs: null, missing: null} : null; }
}
const save = (dir, s, io) => { try { io.mkdirSync(dir, {recursive: true}); writeFile(textsFile(dir), JSON.stringify(s), io); return true; } catch { return false; } };

/** The texts this look asks for: [{key, title, message, high}]. */
export function textsWanted({pack = null, spend = null, missing = null, enough = false, seen}) {
  const out = [];
  // Counts that broke on one and the same candle are one text.
  const together = new Map(), names = l => l.map(b => DEGREE_NAMES[b.degree]).join(" and ");
  for (const b of pack?.brokenCounts ?? []) if (!seen.done?.[b.key]) together.set(b.closeAtUtc, [...(together.get(b.closeAtUtc) ?? []), b]);
  for (const [at, l] of together) {
    const small = l.some(b => INTRADAY.includes(b.degree)), minute = l.some(b => b.degree === "minute");
    out.push({key: l[0].key, also: l.slice(1).map(b => b.key), atUtc: at, title: `Engine 22: ${names(l)} count broke`, message: [...l.map(b => b.text), `That candle closed ${azText(Date.parse(at)).slice(5)} Arizona time.`, ...(small ? ["The bot is working out new ideas."] : ["Your Submicro and Micro cards keep going."]), ...(minute ? ["Minute ideas follow before the open."] : [])].join(" "), high: true});
  }
  const dead = INTRADAY.filter(d => pack?.cards?.[d]?.ideas?.allDead);
  if (dead.length) out.push({key: `emergency:${dead.map(d => pack.cards[d].ideas.setId ?? d).join("+")}`, title: "Engine 22 AI bot: emergency", message: `${dead.map(d => DEGREE_NAMES[d]).join(" and ")}: no good count. The count broke and every idea of the bot is dead.`, high: true});
  for (const a of pack?.alertsNeeded ?? []) if (a.kind !== "ALL_IDEAS_DEAD") out.push({key: `problem:${a.key}`, title: "Engine 22: count data problem", message: a.text, high: true});
  if (missing) {
    seen.missing = seen.missing?.why === missing.kind ? {...seen.missing, looks: seen.missing.looks + 1} : {why: missing.kind, sinceMs: missing.nowMs, looks: 1};
    if (seen.missing.looks >= MISSING_LOOKS && missing.nowMs - seen.missing.sinceMs >= MISSING_MS) out.push({key: `missing:${missing.kind}:${seen.missing.sinceMs}`, title: "Engine 22: count data missing", message: `The count data is missing: ${missing.text}.`, high: true});
  } else if (pack && !(seen.missing?.why === "HISTORY" && !enough)) seen.missing = null; // a look at the cards alone does not say that the history is long enough
  if (spend?.stop) out.push({key: `limit:${spend.day}`, title: "Engine 22 AI bot: daily limit", message: `The AI bot stopped for today: $${spend.usd.toFixed(2)} of $${spend.limitUsd} spent, ${spend.reads} reads. He starts again tomorrow. The cards keep running.`, high: false});
  return out;
}
/** One look. Never throws. {sent: [key], waiting, note}. */
export async function sendTexts({dir, nowMs, pack = null, spend = null, missing = null, enough = false, env = process.env, send, io = fs, log = () => {}}) {
  try {
    if (!textsOn(env)) return {sent: [], waiting: 0, note: "off"};
    const s = read(dir, io);
    if (!s) { log("[wave-reader-v2] the list of sent texts cannot be read; nothing is sent"); return {sent: [], waiting: 0, note: "the list of sent texts cannot be read"}; }
    const wanted = textsWanted({pack, spend, missing, enough, seen: s}), before = s.seenMs;
    s.seenMs = nowMs;
    for (const t of wanted) if (!s.done[t.key] && !s.waiting.some(w => w.key === t.key)) {
      // The very first look: only a count that broke in the last half hour, and the limit of today. Later: everything that was never told, also after a gap.
      const news = before !== null || t.key.startsWith("limit:") || (t.atUtc && nowMs - Date.parse(t.atUtc) <= LATE_MS);
      if (news) s.waiting.push({...t, sinceMs: nowMs, tries: 0}); else for (const k of [t.key, ...(t.also ?? [])]) s.done[k] = {atMs: nowMs, how: "SEEN_AT_START"};
    }
    for (const k of [...wanted.map(t => t.key), ...(pack?.brokenCounts ?? []).map(b => b.key)]) if (s.done[k]) s.done[k].atMs = nowMs; // still true: do not forget it was told
    for (const [k, v] of Object.entries(s.done)) if (nowMs - v.atMs > KEEP_MS) delete s.done[k];
    if (!save(dir, s, io)) { log("[wave-reader-v2] the list of sent texts cannot be saved; nothing is sent"); return {sent: [], waiting: s.waiting.length, note: "the list of sent texts cannot be saved"}; }
    const sent = [];
    for (const t of [...s.waiting]) {
      const drop = how => { s.waiting = s.waiting.filter(w => w !== t); for (const k of [t.key, ...(t.also ?? [])]) s.done[k] = {atMs: nowMs, how}; };
      if (nowMs - t.sinceMs > LATE_MS) { drop("TOO_LATE"); log(`[wave-reader-v2] text too late, not sent: ${t.key}`); continue; }
      t.tries++;
      let r;
      try { r = await send({title: t.title, message: t.message, priority: t.high ? 1 : 0}); } catch (err) { r = {ok: false, error: String(err?.message ?? err)}; }
      if (r?.ok) { drop(r.skipped ? "PHONE_OFF" : "SENT"); if (!r.skipped) sent.push(t.key); } else if (t.tries >= TRIES) { drop("GAVE_UP"); log(`[wave-reader-v2] text failed ${TRIES} times: ${t.key}`); }
      save(dir, s, io);
    }
    return {sent, waiting: s.waiting.length, note: null};
  } catch (err) { log(`[wave-reader-v2] texts: ${String(err?.message ?? err).slice(0, 160)}`); return {sent: [], waiting: 0, note: "error"}; }
}
