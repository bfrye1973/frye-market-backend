// node --test scripts/gatekeeper/gatekeeper.test.mjs  (synthetic data only)
import test from "node:test";
import assert from "node:assert/strict";
import { classifyFiles, findOverride, spendSince, parseVerdict, statusFor, formatComment, costOf } from "./gatekeeper.mjs";

test("classify: engine code + rule doc + tests; docs-only; data-only; gatekeeper files", () => {
  const k = classifyFiles(["services/core/logic/engine3/v8/decide.js", "docs/engines/ENGINE3.md", "services/core/tests/engine3V8.test.js"]);
  assert.deepEqual(k.codeFiles, ["services/core/logic/engine3/v8/decide.js"]);
  assert.deepEqual(k.engineRuleDocs, ["docs/engines/ENGINE3.md"]);
  assert.equal(k.testFiles.length, 1); assert.equal(k.docsOnly, false); assert.equal(k.touchesGatekeeper, false);
  assert.equal(classifyFiles(["docs/HANDOFF_LOG.md"]).docsOnly, true);
  assert.equal(classifyFiles(["services/core/data/x.json", "docs/a.md"]).dataOnly, true);
  assert.equal(classifyFiles([".github/workflows/gatekeeper.yml"]).touchesGatekeeper, true);
  assert.equal(classifyFiles(["scripts/gatekeeper/gatekeeper.mjs"]).touchesGatekeeper, true);
  assert.equal(classifyFiles(["docs/GATEKEEPER.md"]).touchesGatekeeper, true);
});

test("override: only Brian, only 'OVERRIDE:', only after the latest commit", () => {
  const head = "2026-12-21T20:00:00Z";
  const c = (login, body, at) => ({ user: { login }, body, created_at: at });
  assert.equal(findOverride([c("bfrye1973", "OVERRIDE: ok", "2026-12-21T19:00:00Z")], head), null, "before the latest commit");
  assert.equal(findOverride([c("some-bot", "OVERRIDE: ok", "2026-12-21T21:00:00Z")], head), null, "not Brian");
  assert.equal(findOverride([c("bfrye1973", "looks fine, override later", "2026-12-21T21:00:00Z")], head), null, "no prefix");
  assert.ok(findOverride([c("bfrye1973", "OVERRIDE: urgent fix", "2026-12-21T21:00:00Z")], head));
});

test("daily spend counts every cost kept in gatekeeper comments since the day start", () => {
  const day = Date.UTC(2026, 11, 21, 7);
  const body = (s) => `<!-- gatekeeper -->\n...\n<!-- ${s} -->`;
  const comments = [{ body: body(`gatekeeper-cost=0.40@${day - 1000} gatekeeper-cost=0.50@${day + 1000}`) }, { body: body(`gatekeeper-cost=1.25@${day + 5000}`) }, { body: "gatekeeper-cost=9@" + (day + 1) }];
  assert.equal(spendSince(comments, day), 1.75);
});

test("verdict parsing: JSON inside text; bad answers -> null", () => {
  const v = parseVerdict('Here: {"owner_rule":"x","added_by_bot":"nothing","removed":"old wipe","patch_or_rebuild":"REBUILD","verdict":"pass","fix":"none"}');
  assert.equal(v.verdict, "PASS");
  assert.equal(parseVerdict("no json"), null);
  assert.equal(parseVerdict('{"verdict":"MAYBE"}'), null);
});

test("status: report-only is always green but says the verdict; blocking turns FAIL red and unavailable pending", () => {
  const fail = { verdict: "FAIL", fix: "remove the old path" };
  assert.deepEqual(statusFor("verdict", "report", fail), { state: "success", description: "REPORT ONLY — FAIL" });
  assert.equal(statusFor("verdict", "blocking", fail).state, "failure");
  assert.equal(statusFor("verdict", "blocking", { verdict: "PASS" }).state, "success");
  assert.equal(statusFor("unavailable", "blocking").state, "pending");
  assert.equal(statusFor("unavailable", "report").state, "success");
  assert.equal(statusFor("override", "blocking").state, "success");
});

test("comment: 5 lines, marker, costs carried forward", () => {
  const v = { owner_rule: '"no clock"', added_by_bot: "nothing", removed: "ownership wipe", patch_or_rebuild: "REBUILD", verdict: "FAIL", fix: "add tests" };
  const s = formatComment({ verdict: v, sha: "abcdef1234", mode: "report", costUsd: 0.42, atMs: 5, priorCosts: ["gatekeeper-cost=0.30@1"] });
  assert.ok(s.startsWith("<!-- gatekeeper -->"));
  assert.match(s, /1\. \*\*Brian's rule, in his words:\*\* "no clock"/);
  assert.match(s, /5\. \*\*FAIL\*\* — to fix: add tests/);
  assert.match(s, /gatekeeper-cost=0\.30@1 gatekeeper-cost=0\.42@5/);
  assert.match(s, /report only/);
});

test("cost from token usage", () => {
  assert.equal(costOf({ input_tokens: 40000, output_tokens: 600 }), 0.65);
});
