// The Gatekeeper (owner Dec 21 2026) — rule sheet: docs/GATEKEEPER.md.
// One independent reviewer for every PR to main. It never writes code or merges: it reads the PR, asks Claude for a
// verdict against Brian's no-band-aid rules, posts ONE comment (updated in place) and sets the commit status `gatekeeper`.
// Runs from the BASE branch (pull_request_target), so a PR can never change the gatekeeper that reviews it.
// Node 20+, no dependencies. Pure helpers are exported for tests.

const MARKER = "<!-- gatekeeper -->";
const OWNER_LOGIN = "bfrye1973";
const GATEKEEPER_FILES = [/^scripts\/gatekeeper\//, /^\.github\/workflows\/gatekeeper\.yml$/, /^docs\/GATEKEEPER\.md$/];

// ---------- pure helpers ----------

/** What kind of change this is, from the file list. */
export function classifyFiles(files) {
  const names = (files ?? []).map((f) => String(f?.filename ?? f));
  const isDoc = (n) => /\.(md|txt)$/i.test(n) || n.startsWith("docs/");
  const isData = (n) => /(^|\/)data\//.test(n) || /\.(json|jsonl|csv)$/i.test(n);
  const isCode = (n) => /\.(m?js|cjs|ts|tsx|jsx|py)$/i.test(n) && !/(^|\/)tests?\//.test(n) && !/\.test\.m?js$/.test(n);
  return {
    count: names.length,
    docsOnly: names.length > 0 && names.every(isDoc),
    dataOnly: names.length > 0 && names.every((n) => isData(n) || isDoc(n)) && names.some(isData),
    codeFiles: names.filter(isCode),
    engineRuleDocs: names.filter((n) => /^docs\/engines\/ENGINE[\w-]*\.md$/i.test(n) || /^docs\/engine\d+\//i.test(n)),
    testFiles: names.filter((n) => /(^|\/)tests?\//.test(n) || /\.test\.m?js$/.test(n)),
    touchesGatekeeper: names.some((n) => GATEKEEPER_FILES.some((re) => re.test(n))),
  };
}

/** Brian's OVERRIDE: a comment from his own account, starting with "OVERRIDE:", made after the latest commit. */
export function findOverride(comments, headCommitDateIso, owner = OWNER_LOGIN) {
  const after = Date.parse(headCommitDateIso ?? "");
  return (comments ?? []).filter((c) => c?.user?.login === owner && /^\s*OVERRIDE:/i.test(String(c?.body ?? ""))
    && (!Number.isFinite(after) || Date.parse(c.created_at) > after)).at(-1) ?? null;
}

/** Spend recorded in gatekeeper comments (marker "gatekeeper-cost=0.42") since the start of the given day. */
export function spendSince(comments, sinceMs) {
  let usd = 0;
  for (const c of comments ?? []) {
    const body = String(c?.body ?? "");
    if (!body.includes(MARKER)) continue;
    for (const m of body.matchAll(/gatekeeper-cost=([\d.]+)@(\d+)/g)) if (Number(m[2]) >= sinceMs) usd += Number(m[1]);
  }
  return Math.round(usd * 100) / 100;
}

/** The first JSON object in the model's answer, checked for the fields we need. */
export function parseVerdict(text) {
  const s = String(text ?? "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const verdict = String(j.verdict ?? "").toUpperCase();
  if (verdict !== "PASS" && verdict !== "FAIL") return null;
  const t = (x) => String(x ?? "").trim() || "—";
  return { owner_rule: t(j.owner_rule), added_by_bot: t(j.added_by_bot), removed: t(j.removed), patch_or_rebuild: t(j.patch_or_rebuild), verdict, fix: t(j.fix) };
}

/** Commit status for a verdict in a mode. In REPORT ONLY the status is always green (marked). */
export function statusFor(kind, mode, verdict = null) {
  const blocking = mode === "blocking";
  if (kind === "override") return { state: "success", description: "OVERRIDE by Brian" };
  if (kind === "automation") return { state: "success", description: "automation PR — not reviewed" };
  if (kind === "unavailable") return blocking ? { state: "pending", description: "gatekeeper unavailable — PR waits (Brian can OVERRIDE)" } : { state: "success", description: "REPORT ONLY — gatekeeper unavailable" };
  const pass = verdict?.verdict === "PASS";
  if (!blocking) return { state: "success", description: `REPORT ONLY — ${pass ? "PASS" : "FAIL"}` };
  return pass ? { state: "success", description: "PASS" } : { state: "failure", description: `FAIL — ${String(verdict?.fix ?? "").slice(0, 110)}` };
}

/** The comment Brian reads. */
export function formatComment({ verdict, sha, mode, costUsd = 0, atMs = Date.now(), note = null, priorCosts = [] }) {
  const head = `${MARKER}\n### Gatekeeper — ${verdict ? (verdict.verdict === "PASS" ? "✅ PASS" : "❌ FAIL") : "⚠️ " + (note ?? "no verdict")}${mode === "blocking" ? "" : " (report only)"}`;
  const lines = verdict ? [
    `1. **Brian's rule, in his words:** ${verdict.owner_rule}`,
    `2. **Added by the bot:** ${verdict.added_by_bot}`,
    `3. **Removed:** ${verdict.removed}`,
    `4. **Patch or rebuild:** ${verdict.patch_or_rebuild}`,
    `5. **${verdict.verdict}**${verdict.verdict === "FAIL" ? ` — to fix: ${verdict.fix}` : ""}`,
  ] : [note ?? ""];
  // every earlier review's cost stays in the comment, so the daily cap counts them all
  const costs = [...priorCosts, ...(costUsd > 0 ? [`gatekeeper-cost=${costUsd.toFixed(2)}@${atMs}`] : [])];
  return [head, "", ...lines, "", `<sub>commit ${String(sha).slice(0, 8)} · rule sheet docs/GATEKEEPER.md</sub>`, `<!-- ${costs.join(" ")} -->`].join("\n");
}

/** Cost from the API's token usage. Prices per million tokens come from settings (conservative defaults). */
export function costOf(usage, inPerM = 15, outPerM = 75) {
  const i = Number(usage?.input_tokens ?? 0) + Number(usage?.cache_creation_input_tokens ?? 0) + Number(usage?.cache_read_input_tokens ?? 0);
  const o = Number(usage?.output_tokens ?? 0);
  return Math.round(((i * inPerM + o * outPerM) / 1e6) * 100) / 100;
}

export const SYSTEM_PROMPT = `You are the Gatekeeper for Brian's automated ES futures trading system (repo frye-market-backend).
Brian is the owner, a trader, not a programmer. Bots keep making band-aid fixes (patches) and telling him "done right".
You are independent. You did not write this code. Your job is to catch patches and rules Brian never said.
You never write code. You judge one pull request and answer ONLY with one JSON object.

Brian's rules for every change (CLAUDE.md + docs/ENGINE_RULEBOOK_FOR_ALL_BOTS.md + docs/GATEKEEPER.md):
- No band-aid fixes. A change must REPLACE the old rule, not add new logic on top of an old rule that does the same job.
  Special cases for one trade or one day, wrappers around old logic, extra conditions bolted onto an old path = PATCH.
- Two strikes: a second fix to the same rule must be a redesign, not fix #2.
- Rule sheet before code: when trading logic changes, the engine's rule file (docs/engines/ENGINExx.md or the engine's rule doc)
  must change in the same PR and say the rule in plain words.
- Brian's written words are the only source of truth. Anything the bot added that Brian did not say must be named.
- The PR's first line must be DESIGN or HOTFIX. HOTFIX (crash, wrong data, wrong order) may pass if small and it names the
  redesign that follows.
- Proof: tests for the new rule; for trading logic also a replay or chart result.
- No secrets, keys, passwords or raw licensed market data in the change.
- Docs-only or data-only changes: light check (no secrets, no hidden logic, nothing claiming Brian decided what he didn't).

How to judge:
- Read the PR description (it should hold: Brian's words with times, the rule-sheet section, what was Removed, the proof)
  and the diff. Trust the diff over the description.
- "removed": name the old code/rule the diff actually deletes. If the description claims a removal the diff doesn't show, FAIL.
- If new logic sits beside an old path that still does the same job, FAIL as a patch.
- If you are unsure whether something is Brian's rule, say so in added_by_bot (quote the line); don't assume.
- Be fair: a clean rebuild with its rule sheet, removals and tests is a PASS even if large. Don't invent problems.

Answer with exactly this JSON (plain words, short, for Brian):
{"owner_rule": "Brian's quoted words the change rests on, or 'none given'",
 "added_by_bot": "rules/behaviour in the change Brian did not say, or 'nothing'",
 "removed": "the old code or rule this replaces (as the diff shows), or why nothing needed removing",
 "patch_or_rebuild": "PATCH / REBUILD / NEW / HOTFIX / DOCS — one sentence why",
 "verdict": "PASS or FAIL",
 "fix": "if FAIL, the one thing to fix; if PASS, 'none'"}`;

// ---------- GitHub + Anthropic I/O ----------

async function gh(path, { method = "GET", body = null, accept = "application/vnd.github+json", raw = false } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path} -> ${res.status} ${(await res.text()).slice(0, 200)}`);
  return raw ? res.text() : res.json();
}

async function ghAll(path, max = 10) {
  const out = [];
  for (let p = 1; p <= max; p++) {
    const page = await gh(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${p}`);
    out.push(...page);
    if (page.length < 100) break;
  }
  return out;
}

async function askClaude({ key, model, user }) {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: 1500, system: SYSTEM_PROMPT, messages: [{ role: "user", content: user }] }),
    });
    if (res.ok) return res.json();
    last = `${res.status} ${(await res.text()).slice(0, 300)}`;
    if (![429, 500, 502, 503, 529].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  throw new Error(`Anthropic API: ${last}`);
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const prNumber = Number(process.env.PR_NUMBER);
  const mode = String(process.env.GATEKEEPER_MODE || "report").toLowerCase() === "blocking" ? "blocking" : "report";
  const model = process.env.GATEKEEPER_MODEL || "claude-opus-5-5";
  const capUsd = Number(process.env.GATEKEEPER_DAILY_CAP_USD || 10);
  const maxDiff = Number(process.env.GATEKEEPER_MAX_DIFF_CHARS || 150000);
  const key = process.env.ANTHROPIC_GATEKEEPER_KEY || "";
  if (!repo || !Number.isFinite(prNumber)) throw new Error("GITHUB_REPOSITORY / PR_NUMBER missing");

  const pr = await gh(`/repos/${repo}/pulls/${prNumber}`);
  if (pr.state !== "open") return console.log(`PR #${prNumber} is ${pr.state}; nothing to do`);
  const sha = pr.head.sha;
  const setStatus = (s, url) => gh(`/repos/${repo}/statuses/${sha}`, { method: "POST", body: { state: s.state, context: "gatekeeper", description: s.description.slice(0, 140), ...(url ? { target_url: url } : {}) } });
  const comments = await ghAll(`/repos/${repo}/issues/${prNumber}/comments`);
  const mine = comments.filter((c) => String(c.body ?? "").includes(MARKER) && c.user?.type === "Bot").at(-1) ?? null;
  const priorCosts = mine ? [...String(mine.body).matchAll(/gatekeeper-cost=[\d.]+@\d+/g)].map((m) => m[0]) : [];
  const upsert = async (body) => (mine
    ? gh(`/repos/${repo}/issues/comments/${mine.id}`, { method: "PATCH", body: { body } })
    : gh(`/repos/${repo}/issues/${prNumber}/comments`, { method: "POST", body: { body } }));

  if (pr.user?.type === "Bot") { await setStatus(statusFor("automation", mode)); return console.log("automation PR: not reviewed"); }

  const headCommit = await gh(`/repos/${repo}/commits/${sha}`);
  const override = findOverride(comments, headCommit?.commit?.committer?.date);
  if (override) {
    const c = await upsert(formatComment({ verdict: null, sha, mode, priorCosts, note: `OVERRIDE by Brian: ${String(override.body).replace(/^\s*OVERRIDE:\s*/i, "").slice(0, 300)}` }));
    await setStatus(statusFor("override", mode), c.html_url);
    return console.log("override by owner");
  }

  const files = await ghAll(`/repos/${repo}/pulls/${prNumber}/files`, 30);
  const kind = classifyFiles(files);
  if (kind.touchesGatekeeper) {
    const v = { owner_rule: "—", added_by_bot: "—", removed: "—", patch_or_rebuild: "This PR changes the gatekeeper itself.", verdict: "FAIL", fix: "Only Brian can approve a change to the gatekeeper: comment OVERRIDE: <reason>." };
    const c = await upsert(formatComment({ verdict: v, sha, mode, priorCosts }));
    await setStatus(statusFor("verdict", mode, v), c.html_url);
    return console.log("gatekeeper files touched -> owner OVERRIDE needed");
  }

  const unavailable = async (why) => {
    const c = await upsert(formatComment({ verdict: null, sha, mode, priorCosts, note: `gatekeeper unavailable — ${why}. The PR waits; Brian can comment OVERRIDE: <reason>.` }));
    await setStatus(statusFor("unavailable", mode), c.html_url);
    console.log(`unavailable: ${why}`);
  };
  if (!key) return unavailable("no API key (secret ANTHROPIC_GATEKEEPER_KEY)");
  const az = new Date(Date.now() - 7 * 3600e3); const dayStartMs = Date.UTC(az.getUTCFullYear(), az.getUTCMonth(), az.getUTCDate()) + 7 * 3600e3;
  const todays = await ghAll(`/repos/${repo}/issues/comments?since=${new Date(dayStartMs).toISOString()}`, 5);
  const spent = spendSince(todays, dayStartMs);
  if (spent >= capUsd) return unavailable(`daily cap $${capUsd} reached ($${spent} spent today)`);

  let diff = await gh(`/repos/${repo}/pulls/${prNumber}`, { accept: "application/vnd.github.diff", raw: true }).catch(() => "");
  const cut = diff.length > maxDiff;
  if (cut) diff = diff.slice(0, maxDiff);
  const user = [
    `PR #${prNumber}: ${pr.title}`,
    `Author: ${pr.user?.login} · base ${pr.base.ref} · head ${pr.head.ref} @ ${sha}`,
    `Files (${kind.count}): code ${kind.codeFiles.length}, tests ${kind.testFiles.length}, engine rule docs changed: ${kind.engineRuleDocs.join(", ") || "none"}${kind.docsOnly ? " · DOCS ONLY" : kind.dataOnly ? " · DATA ONLY" : ""}`,
    files.map((f) => `- ${f.status} ${f.filename} (+${f.additions} -${f.deletions})`).slice(0, 300).join("\n"),
    "", "PR description:", String(pr.body ?? "(empty)").slice(0, 20000),
    "", `Diff${cut ? ` (CUT to the first ${maxDiff} characters — judge only what you see and say so)` : ""}:`, diff,
  ].join("\n");

  let ans;
  try { ans = await askClaude({ key, model, user }); } catch (e) { return unavailable(String(e.message).slice(0, 200)); }
  const cost = costOf(ans.usage, Number(process.env.GATEKEEPER_PRICE_IN_PER_M || 15), Number(process.env.GATEKEEPER_PRICE_OUT_PER_M || 75));
  const text = (ans.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
  const verdict = parseVerdict(text);
  if (!verdict) {
    const c = await upsert(formatComment({ verdict: null, sha, mode, costUsd: cost, priorCosts, note: "gatekeeper unavailable — the answer could not be read. The PR waits; Brian can OVERRIDE." }));
    await setStatus(statusFor("unavailable", mode), c.html_url);
    return console.log("unreadable answer:", text.slice(0, 500));
  }
  const c = await upsert(formatComment({ verdict, sha, mode, costUsd: cost, priorCosts }));
  await setStatus(statusFor("verdict", mode, verdict), c.html_url);
  console.log(`PR #${prNumber} ${verdict.verdict} (${mode}) cost $${cost}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error("[gatekeeper]", e?.message || e); process.exit(1); });
}
