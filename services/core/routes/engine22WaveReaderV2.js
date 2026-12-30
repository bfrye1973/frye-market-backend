// Engine 22 Wave Reader V2: read-only pages, and the chat, under /api/v1. Off = one line that says so. Trial only; nothing here trades or changes a card.
//   GET /engine22/wave-reader-v2/latest        his newest record, his two cards in words, status and spending
//   GET /engine22/wave-reader-v2/saved?date=   the list of one Arizona day; /saved/:date/:id one record (?shape=old for the old reader's form)
//   GET /engine22/wave-reader-v2/diary         what was settled, right or wrong
//   GET /engine22/wave-reader-v2/scorecard     his score, in counts
//   GET /engine22/wave-reader-v2/chat          the chat, newest last, and whether he is thinking
//   POST /engine22/wave-reader-v2/chat         {from: "BRIAN" | "MANAGER", text}: one message to him. No PIN (Brian, 12/30 14:56), so it can only talk:
//                                              it writes the chat file and nothing else (waveReaderV2/chat.js)
import express from "express";
import {oldRecord} from "../logic/engine22/waveReaderV2/grade.js";
import {readRecords} from "../logic/engine22/waveReaderV2/readOnce.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/, dayRecords = (dir, date) => readRecords(dir, Date.parse(`${date}T23:59:59.999-07:00`), {days: 1});
export function makeEngine22WaveReaderV2Router({reader}) {
  const router = express.Router(), base = "/engine22/wave-reader-v2";
  const page = fn => (req, res) => {
    const r = typeof reader === "function" ? reader() : reader;
    if (!r?.status().enabled) return res.json({ok: true, enabled: false, note: "Engine 22 Wave Reader V2 is off (ENGINE22_WAVE_READER_V2)."});
    try { return fn(r, req, res); } catch { return res.status(500).json({ok: false, error: "READ_FAILED"}); }
  };
  const safe = {ok: true, enabled: true, shadow: true, noEffectOnTrading: true};
  router.get(`${base}/latest`, page((r, req, res) => { const record = r.latest(); res.json({...safe, status: r.status(), hisCards: record?.hisCards ?? null, minuteIdeas: record?.minuteIdeas ?? [], aiWaveRead: r.latestOldShape(), record}); }));
  router.get(`${base}/saved`, page((r, req, res) => {
    const date = String(req.query.date ?? new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10));
    if (!DATE.test(date)) return res.status(400).json({ok: false, error: "date must be YYYY-MM-DD"});
    return res.json({...safe, date, reads: dayRecords(r.dir, date).map(({id, triggers, status, usd, price}) => ({id, triggers, status, usd, price}))});
  }));
  router.get(`${base}/saved/:date/:id`, page((r, req, res) => {
    const record = DATE.test(req.params.date) ? dayRecords(r.dir, req.params.date).find(x => x.id === req.params.id) : null;
    return record ? res.json(req.query.shape === "old" ? oldRecord(record) : record) : res.status(404).json({ok: false, error: "NOT_FOUND"});
  }));
  router.get(`${base}/diary`, page((r, req, res) => res.json({...safe, entries: r.diary()})));
  router.get(`${base}/scorecard`, page((r, req, res) => res.json({...safe, scorecard: r.scorecard()})));
  router.get(`${base}/chat`, page((r, req, res) => { res.set("Cache-Control", "no-store"); return res.json({ok: true, enabled: true, ...r.chatLog()}); }));
  router.post(`${base}/chat`, page((r, req, res) => { const a = r.say({from: req.body?.from, text: req.body?.text}); return res.status(a.ok ? 202 : 400).json(a); }));
  return router;
}
