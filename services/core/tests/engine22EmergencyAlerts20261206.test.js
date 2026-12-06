// Engine 22 phone alerts (owner-approved 12/06 10:25 AZ): Pushover Emergency (priority 2, retry/expire, receipt) opt-in,
// ENGINE22_ALERT_PRIORITY / _RETRY_SEC / _EXPIRE_SEC, one log line per send attempt (no secrets), the COUNT_INVALID body
// lists the degree's levels, and the boot TEST alert is sent once per day. Stubbed https only; synthetic values.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import querystring from "node:querystring";
import {EventEmitter} from "node:events";
import {sendPushover} from "../logic/alerts/pushover.js";
import {dispatchTransitionAlertsV1, resetTransitionAlertsForTests, buildTransitionAlert, cardLevelsText, engine22AlertPriorityConfig,
  sendEngine22TestAlertOnce, TEST_ONCE_TITLE, TEST_ONCE_MESSAGE} from "../logic/engine22/transition/transitionAlertsV1.js";
import {loadOwnerAnchors} from "../logic/engine22/anchors/readOwnerAnchorsV1.js";
import {buildOwnerNov29LowerDegreeResearchV1} from "../logic/engine22/wave/buildOwnerNov29LowerDegreeResearchV1.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e22-emergency-"));
const TOKEN = "tokSECRETabc123", USER = "usrSECRETxyz789";
// Stubbed https.request: records the request, answers with `reply`.
function stub(reply = {statusCode: 200, body: '{"status":1,"request":"req-1"}'}) {
  const calls = [];
  const request = (options, cb) => {
    const req = new EventEmitter();
    let body = "";
    req.write = chunk => { body += chunk; };
    req.end = () => {
      calls.push({options, body, form: querystring.parse(body)});
      const res = new EventEmitter();
      res.statusCode = reply.statusCode;
      cb(res);
      res.emit("data", reply.body);
      res.emit("end");
    };
    req.destroy = () => {};
    return req;
  };
  return {request, calls};
}
async function withEnv(vars, fn) {
  const keys = ["PUSHOVER_ENABLED", "PUSHOVER_APP_TOKEN", "PUSHOVER_USER_KEY", "PUSHOVER_PRIORITY", "PUSHOVER_SOUND"];
  const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, vars);
  try { return await fn(); } finally { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}
const ON = {PUSHOVER_ENABLED: "1", PUSHOVER_APP_TOKEN: TOKEN, PUSHOVER_USER_KEY: USER};
// The payload rule before this change (reference for "existing callers unchanged").
const legacyForm = ({title, message, url, priority}, cfgPriority = 0) => ({token: TOKEN, user: USER, title: title || "GO Alert", message: message || "",
  priority: String(Number.isInteger(priority) && priority >= -2 && priority <= 1 ? priority : cfgPriority ?? 0), ...(url ? {url} : {})});

test("pushover: priority 2 with retry / expire is sent as Emergency (limits clamped) and returns the receipt", async () => {
  await withEnv(ON, async () => {
    const s = stub({statusCode: 200, body: '{"status":1,"request":"req-2","receipt":"rcpt123"}'});
    const r = await sendPushover({title: "t", message: "m", priority: 2, retry: 60, expire: 3600}, {request: s.request});
    assert.deepEqual(r, {ok: true, status: 200, receipt: "rcpt123"});
    assert.deepEqual([s.calls[0].form.priority, s.calls[0].form.retry, s.calls[0].form.expire], ["2", "60", "3600"]);
    assert.equal(s.calls[0].options.hostname, "api.pushover.net");
    await sendPushover({title: "t", message: "m", priority: 2, retry: 5, expire: 99999}, {request: s.request});
    assert.deepEqual([s.calls[1].form.retry, s.calls[1].form.expire], ["30", "10800"]);
  });
});

test("pushover: existing callers are unchanged (same payload, same result; 2 without retry/expire is not Emergency)", async () => {
  for (const cfg of [{}, {PUSHOVER_PRIORITY: "1"}, {PUSHOVER_PRIORITY: "-1", PUSHOVER_SOUND: "siren"}]) {
    await withEnv({...ON, ...cfg}, async () => {
      for (const args of [{title: "a", message: "b"}, {title: "a", message: "b", priority: 1}, {title: "a", message: "b", priority: -2, url: "https://x"},
        {title: "a", message: "b", priority: 5}, {title: "a", message: "b", priority: 2}, {title: "a", message: "b", priority: 2, retry: 60}, {message: ""}]) {
        const s = stub();
        const r = await sendPushover(args, {request: s.request});
        const want = {...legacyForm(args, Number(cfg.PUSHOVER_PRIORITY ?? 0))};
        if (cfg.PUSHOVER_SOUND) want.sound = cfg.PUSHOVER_SOUND;
        assert.deepEqual(r, {ok: true, status: 200}, JSON.stringify(args));
        assert.deepEqual({...s.calls[0].form}, want, JSON.stringify(args));
        assert.equal("retry" in s.calls[0].form || "expire" in s.calls[0].form, false);
      }
    });
  }
  // Disabled / missing keys / HTTP error: same answers as before.
  await withEnv({}, async () => assert.deepEqual(await sendPushover({title: "a"}, {request: stub().request}), {ok: true, skipped: "disabled"}));
  await withEnv({PUSHOVER_ENABLED: "1"}, async () => assert.deepEqual(await sendPushover({title: "a"}), {ok: false, error: "Missing PUSHOVER_APP_TOKEN or PUSHOVER_USER_KEY"}));
  await withEnv(ON, async () => assert.deepEqual(await sendPushover({title: "a"}, {request: stub({statusCode: 400, body: '{"errors":["bad"]}'}).request}),
    {ok: false, status: 400, error: '{"errors":["bad"]}'}));
});

const KILL = {id: "submicro-w2-below-7318-20261203@2026-12-04T01:00:00.000Z", ruleId: "submicro-w2-below-7318-20261203", kind: "COUNT", transitionState: "PROPOSED_PENDING_OWNER",
  degrees: ["submicro"], invalidation: {rule: "10m close below 7318.00", barStartAz: "18:00", closePrice: 7310, observedAtUtc: "2026-12-04T01:10:00.000Z"},
  alternate: {label: "Submicro (2) broke the (1) start: owner recounts", structuralReference: 7318}};
const T = Date.parse("2026-12-04T01:10:00Z");
const submicroCard = () => {
  const c = buildOwnerNov29LowerDegreeResearchV1({symbol: "ES", evaluationTimeMs: Date.parse("2026-12-03T23:40:00Z"), ownerAnchors: loadOwnerAnchors()}).submicro;
  return {...c, proposedAlternate: {alternateType: "COUNT_INVALID", label: "count invalid: owner recounts", levels: []}};
};

test("message body: COUNT_INVALID lists the kill line, the hard limit and the one-list levels with C tags (never n/a)", () => {
  const m = buildTransitionAlert(KILL, {submicro: submicroCard()});
  assert.doesNotMatch(m.message, /n\/a/);
  assert.match(m.message, /Submicro levels: kill 10m close below 7318\.00 · hard limit 7318\.00 · 0\.236 7405\.00 \/ 0\.382 7388\.50 \/ 0\.5 7375\.00 \(C confirms 1\.272×A 7372\.50\) \/ 0\.618 7361\.50 \(C confirms 1\.618×A 7359\.00\) \/ 0\.786 7342\.50 \(C confirms 2\.0×A 7344\.00\)/);
  // Nothing published for the degree: says so.
  assert.match(buildTransitionAlert(KILL, {submicro: {proposedAlternate: {alternateType: "COUNT_INVALID", levels: []}, levels: []}}).message, /Submicro levels: none published/);
  assert.match(buildTransitionAlert(KILL, {}).message, /Submicro W3 targets: none published/); // no card at all
  // Levels invalid by rule are left out; the cap is marked.
  assert.equal(cardLevelsText({levels: [{ratio: 0.618, price: 7450.75}, {ratio: 1, price: 7532.75, capFlag: "AT_CAP"}, {ratio: 0.618, price: 7539, capFlag: "ABOVE_CAP"},
    {ratio: 0.5, price: 7300, status: "BELOW_W2_LOW"}], killRule: {rule: "10m close below 7315.50", price: 7315.5}}),
    "kill 10m close below 7315.50 · 0.618 7450.75 / 1.0 7532.75 (cap)");
  // A transition with alternate levels keeps its old line.
  const alt = buildTransitionAlert({...KILL}, {submicro: {proposedAlternate: {alternateType: "W2_EXTENDING", levels: [{price: 7300}, {price: 7280.25}]}}});
  assert.match(alt.message, /Submicro W2 support watch: 7300\.00 \/ 7280\.25/);
  assert.doesNotMatch(m.message, /\b(buy|sell)\b/i);
});

test("dispatch: no ENGINE22_ALERT_PRIORITY -> the message is sent exactly as before; 2 -> Emergency; one log line per attempt", async () => {
  const run = async (extraEnv, reply) => {
    resetTransitionAlertsForTests();
    const sent = [], logs = [];
    const out = await dispatchTransitionAlertsV1({ownerTransitions: {transitions: [KILL]}, cards: {submicro: submicroCard()}, evaluationTimeMs: T, nowMs: T,
      env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ...extraEnv}, send: async m => { sent.push(m); return reply; }, log: l => logs.push(l)});
    return {out, sent, logs};
  };
  const base = await run({}, {ok: true, status: 200});
  assert.deepEqual(Object.keys(base.sent[0]).sort(), ["message", "title", "url"]);
  assert.deepEqual(base.sent[0], buildTransitionAlert(KILL, {submicro: submicroCard()}));
  assert.deepEqual(base.logs, [`[engine22 alert] SENT ${KILL.id} priority=default receipt=none`]);
  const em = await run({ENGINE22_ALERT_PRIORITY: "2"}, {ok: true, status: 200, receipt: "rcpt9"});
  assert.deepEqual([em.sent[0].priority, em.sent[0].retry, em.sent[0].expire], [2, 60, 3600]);
  assert.deepEqual(em.logs, [`[engine22 alert] SENT ${KILL.id} priority=2 receipt=rcpt9`]);
  const em2 = await run({ENGINE22_ALERT_PRIORITY: "2", ENGINE22_ALERT_RETRY_SEC: "45", ENGINE22_ALERT_EXPIRE_SEC: "1800"}, {ok: false, error: "x"});
  assert.deepEqual([em2.sent[0].retry, em2.sent[0].expire, em2.out.failed], [45, 1800, [KILL.id]]);
  assert.match(em2.logs[0], /^\[engine22 alert\] FAILED .* priority=2 receipt=none$/);
  const one = await run({ENGINE22_ALERT_PRIORITY: "1"}, {ok: true, skipped: "disabled"});
  assert.deepEqual([one.sent[0].priority, "retry" in one.sent[0]], [1, false]);
  assert.match(one.logs[0], /^\[engine22 alert\] SKIPPED .* priority=1 receipt=none$/);
  assert.deepEqual(engine22AlertPriorityConfig({}), {set: false, priority: 0, retrySec: 60, expireSec: 3600});
  // Inner-retrace proposals ride the same path (same priority).
  resetTransitionAlertsForTests();
  const sent = [];
  const ev = {id: "micro-w5-inner2-complete@7400.00@x", kind: "INNER_RETRACE", degree: "micro", innerWave: 2, status: "INNER2_COMPLETE_PROPOSED", label: "MICRO W5 INNER 2 COMPLETE PROPOSED 7400.00", measuredLeg: "a -> b", nextTargets: []};
  await dispatchTransitionAlertsV1({ownerTransitions: {innerRetraceEvents: [ev]}, evaluationTimeMs: T, nowMs: T, env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ENGINE22_ALERT_PRIORITY: "2"},
    send: async m => { sent.push(m); return {ok: true}; }, log: () => {}});
  assert.deepEqual([sent[0].title, sent[0].priority, sent[0].retry, sent[0].expire], ["Engine 22: Micro W5 inner 2 complete proposed", 2, 60, 3600]);
});

test("secrets never appear in logs (real sendPushover through the stub, Emergency, failure and success)", async () => {
  const logs = [];
  const orig = {log: console.log, warn: console.warn, error: console.error};
  console.log = (...a) => logs.push(a.join(" ")); console.warn = console.log; console.error = console.log;
  try {
    await withEnv(ON, async () => {
      for (const reply of [{statusCode: 200, body: '{"status":1,"receipt":"r1"}'}, {statusCode: 500, body: `token ${TOKEN} invalid`}]) {
        resetTransitionAlertsForTests();
        const s = stub(reply);
        await dispatchTransitionAlertsV1({ownerTransitions: {transitions: [KILL]}, cards: {submicro: submicroCard()}, evaluationTimeMs: T, nowMs: T,
          env: {ENGINE22_TRANSITION_ALERTS_ENABLED: "1", ENGINE22_ALERT_PRIORITY: "2"}, send: m => sendPushover(m, {request: s.request})});
        assert.ok(s.calls[0].form.token === TOKEN); // the token goes to Pushover only
      }
      await sendEngine22TestAlertOnce({env: {...ON, ENGINE22_ALERT_TEST_ONCE: "YES", ENGINE22_ALERT_PRIORITY: "2"}, stateDir: fs.mkdtempSync(path.join(tmp, "sec-")),
        send: m => sendPushover(m, {request: stub({statusCode: 200, body: '{"receipt":"r2"}'}).request})});
    });
  } finally { Object.assign(console, orig); }
  assert.ok(logs.some(l => l.startsWith("[engine22 alert] SENT")) && logs.some(l => l.startsWith("[engine22 alert] FAILED")));
  assert.ok(logs.some(l => l === "[engine22 alert] SENT TEST_ONCE priority=2 receipt=r2"));
  for (const l of logs) { assert.ok(!l.includes(TOKEN), l); assert.ok(!l.includes(USER), l); }
});

test("test-once on boot: ENGINE22_ALERT_TEST_ONCE=YES + PUSHOVER_ENABLED=1 sends exactly one alert per AZ day", async () => {
  const dir = fs.mkdtempSync(path.join(tmp, "once-"));
  const env = {ENGINE22_ALERT_TEST_ONCE: "YES", PUSHOVER_ENABLED: "1", ENGINE22_ALERT_PRIORITY: "2"};
  const sent = [], logs = [];
  const boot = (nowMs, e = env, stateDir = dir) => sendEngine22TestAlertOnce({env: e, stateDir, nowMs, log: l => logs.push(l),
    send: async m => { sent.push(m); return {ok: true, receipt: "rcptT"}; }});
  const day1 = Date.parse("2026-12-06T17:30:00Z"); // 10:30 AZ
  assert.deepEqual(await boot(day1), {sent: true, result: "SENT", receipt: "rcptT", marker: path.join(dir, "engine22-alert-test-once-2026-12-06.marker")});
  assert.deepEqual(sent[0], {title: TEST_ONCE_TITLE, message: TEST_ONCE_MESSAGE, priority: 2, retry: 60, expire: 3600});
  assert.equal(TEST_ONCE_MESSAGE, "Tap Acknowledge to stop. Research only.");
  // Restarts the same AZ day (also just before AZ midnight = 06:59Z next day UTC): no re-send.
  assert.equal((await boot(day1 + 3600000)).reason, "ALREADY_SENT_TODAY");
  assert.equal((await boot(Date.parse("2026-12-07T06:59:00Z"))).reason, "ALREADY_SENT_TODAY");
  assert.equal(sent.length, 1);
  assert.deepEqual(logs, ["[engine22 alert] SENT TEST_ONCE priority=2 receipt=rcptT", "[engine22 alert] SKIPPED TEST_ONCE priority=2 receipt=none reason=ALREADY_SENT_TODAY",
    "[engine22 alert] SKIPPED TEST_ONCE priority=2 receipt=none reason=ALREADY_SENT_TODAY"]);
  // Off unless both flags are set; a marker that cannot be written sends nothing.
  assert.equal((await boot(day1, {...env, ENGINE22_ALERT_TEST_ONCE: "NO"})).reason, "TEST_ONCE_OFF");
  assert.equal((await boot(day1, {...env, PUSHOVER_ENABLED: "0"}, fs.mkdtempSync(path.join(tmp, "off-")))).reason, "PUSHOVER_DISABLED");
  const notDir = path.join(tmp, "plain-file"); fs.writeFileSync(notDir, "x");
  assert.equal((await boot(day1, env, notDir)).reason, "MARKER_UNWRITABLE");
  assert.equal(sent.length, 1);
  // The next AZ day: one more.
  assert.equal((await boot(Date.parse("2026-12-07T07:01:00Z"))).sent, true);
  assert.equal(sent.length, 2);
  // Default priority when ENGINE22_ALERT_PRIORITY is not set: no priority fields.
  const plain = [];
  await sendEngine22TestAlertOnce({env: {ENGINE22_ALERT_TEST_ONCE: "YES", PUSHOVER_ENABLED: "1"}, stateDir: fs.mkdtempSync(path.join(tmp, "p-")), nowMs: day1, log: () => {},
    send: async m => { plain.push(m); return {ok: true}; }});
  assert.deepEqual(plain[0], {title: TEST_ONCE_TITLE, message: TEST_ONCE_MESSAGE});
});
