// services/core/tests/engine25DataStatusAsOf.test.js
// Synthetic timestamps only. Session date comes from the data's own as-of
// (last finished equity candle), not from the job run time.
import assert from "node:assert/strict";
import { buildEngine25ParticipationArtifact } from "../logic/engine25/buildParticipationArtifact.js";

function run(name, fn) {
  try { fn(); console.log(`PASS ${name}`); } catch (e) { console.error(`FAIL ${name}`); throw e; }
}

function sh({ updatedAt, dataAsOfUtc, volume = true, ok = true }) {
  const src = { ok, updatedAt, sectorCardsCount: 11 };
  if (dataAsOfUtc !== undefined) src.dataAsOfUtc = dataAsOfUtc;
  return {
    ok,
    sources: { intraday: src, eod: { ok: true, updatedAt: "2026-12-11T21:00:00Z", sectorCardsCount: 11 } },
    intradaySummary: { count: 11, cards: [] },
    eodSummary: { count: 11, cards: [] },
    breadthParticipation: { score: 50, label: "X" },
    distributionPressure: { score: 50, label: "Y", inputs: { volumeEvidence: { intraday: { available: volume }, eod: { available: true } } } },
  };
}
const st = (health, now) => buildEngine25ParticipationArtifact({ sectorHealth: health, now: Date.parse(now) }).freshness;

// Mon Dec 14 2026 session close 16:00 ET = 21:00Z
const LAST_BAR_MON = "2026-12-14T21:00:00Z";

run("pre-market Tue (job ran today, data from Mon close) => LAST_VALID_EQUITY_READ", () => {
  const f = st(sh({ updatedAt: "2026-12-15T13:42:00Z", dataAsOfUtc: LAST_BAR_MON }), "2026-12-15T13:50:00Z");
  assert.equal(f.intraday.state, "LAST_VALID_EQUITY_READ");
  assert.equal(f.intraday.sessionDateBasis, "DATA_AS_OF");
  assert.equal(f.intraday.sourceSessionDate, "2026-12-14");
  assert.equal(f.usableForTrapConfirmation, false);
});
run("overnight after midnight ET => LAST_VALID_EQUITY_READ", () => {
  const f = st(sh({ updatedAt: "2026-12-15T07:10:00Z", dataAsOfUtc: LAST_BAR_MON }), "2026-12-15T07:15:00Z");
  assert.equal(f.intraday.state, "LAST_VALID_EQUITY_READ");
});
run("weekend (Sat, data from Fri close, job ran Sat) => LAST_VALID_EQUITY_READ", () => {
  const f = st(sh({ updatedAt: "2026-12-12T15:00:00Z", dataAsOfUtc: "2026-12-11T21:00:00Z" }), "2026-12-12T15:05:00Z");
  assert.equal(f.intraday.state, "LAST_VALID_EQUITY_READ");
});
run("in-session unchanged: fresh => FRESH, old => STALE", () => {
  const now = "2026-12-15T18:00:00Z";
  assert.equal(st(sh({ updatedAt: "2026-12-15T17:55:00Z", dataAsOfUtc: "2026-12-15T17:50:00Z" }), now).intraday.state, "FRESH");
  assert.equal(st(sh({ updatedAt: "2026-12-15T17:30:00Z", dataAsOfUtc: "2026-12-15T17:20:00Z" }), now).intraday.state, "STALE_INTRADAY_SOURCE");
});
run("genuinely stale: data from 2 sessions ago stays UNAVAILABLE even if job ran today", () => {
  const f = st(sh({ updatedAt: "2026-12-15T13:42:00Z", dataAsOfUtc: "2026-12-11T21:00:00Z" }), "2026-12-15T13:50:00Z");
  assert.equal(f.intraday.state, "UNAVAILABLE");
  assert.equal(f.intraday.reason, "NO_VALID_LAST_EQUITY_OBSERVATION");
});
run("after close same day (Mon 17:00 ET), data from today => LAST_VALID_EQUITY_READ; yesterday's data => UNAVAILABLE", () => {
  const now = "2026-12-14T22:00:00Z";
  assert.equal(st(sh({ updatedAt: "2026-12-14T21:55:00Z", dataAsOfUtc: LAST_BAR_MON }), now).intraday.state, "LAST_VALID_EQUITY_READ");
  assert.equal(st(sh({ updatedAt: "2026-12-14T21:55:00Z", dataAsOfUtc: "2026-12-11T21:00:00Z" }), now).intraday.state, "UNAVAILABLE");
});
run("missing as-of falls back to legacy job-timestamp behavior", () => {
  const legacyOk = st(sh({ updatedAt: "2026-12-14T20:59:00Z" }), "2026-12-15T13:50:00Z");
  assert.equal(legacyOk.intraday.state, "LAST_VALID_EQUITY_READ");
  assert.equal(legacyOk.intraday.sessionDateBasis, "JOB_TIMESTAMP");
  const legacyBug = st(sh({ updatedAt: "2026-12-15T13:42:00Z", dataAsOfUtc: null }), "2026-12-15T13:50:00Z");
  assert.equal(legacyBug.intraday.state, "UNAVAILABLE");
});
run("future as-of (lookahead) is ignored", () => {
  const f = st(sh({ updatedAt: "2026-12-15T13:42:00Z", dataAsOfUtc: "2026-12-16T21:00:00Z" }), "2026-12-15T13:50:00Z");
  assert.equal(f.intraday.sessionDateBasis, "JOB_TIMESTAMP");
  assert.equal(f.intraday.state, "UNAVAILABLE");
});
run("unhealthy source stays UNAVAILABLE", () => {
  const f = st(sh({ updatedAt: "2026-12-15T13:42:00Z", dataAsOfUtc: LAST_BAR_MON, ok: false }), "2026-12-15T13:50:00Z");
  assert.equal(f.intraday.state, "UNAVAILABLE");
});
