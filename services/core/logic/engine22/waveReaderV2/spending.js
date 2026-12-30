// Engine 22 Wave Reader V2: one daily limit for both wave readers together, old and new. Counted from their record files, so a restart forgets nothing.
// The old reader does not know about this one and keeps its own limit; this one stops first, because it counts both.
import {azDate, spentToday, waveReaderDir} from "../waveReader/waveReaderV1.js";
import {waveReaderSettings} from "../waveReader/switches.js";
import {chatToday} from "./chat.js";

/** {usd, reads, limitUsd, limitReads, stop, oldUsd, newUsd} of this Arizona day. */
export function spending({dir, nowMs, env = process.env, extraUsd = 0}) {
  const s = waveReaderSettings(env), old = spentToday(waveReaderDir(env), nowMs), mine = spentToday(dir, nowMs), chat = chatToday(dir, nowMs).usd, usd = old.usd + mine.usd + chat + extraUsd, reads = old.reads + mine.reads;
  return {day: azDate(nowMs), usd, reads, oldUsd: old.usd, newUsd: mine.usd + chat + extraUsd, chatUsd: chat, limitUsd: s.maxUsdPerDay, limitReads: s.maxPerDay, stop: usd >= s.maxUsdPerDay || reads >= s.maxPerDay};
}
